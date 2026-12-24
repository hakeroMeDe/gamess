/**
 * The comic print: scene → brush smear and ink contours → camera motion blur, bloom and grade → antialiasing →
 * misregistered colour plates, halftone dots, speed lines and vignette.
 */
import { Matrix4, NoToneMapping, RenderPipeline, SRGBColorSpace } from 'three/webgpu';
import {
  Fn, Loop, abs, all, atan, clamp, dot, exp, float, floor, fract, getViewPosition, hash, interleavedGradientNoise, length, max, mix, pass, renderOutput, rtt, screenCoordinate, screenSize, screenUV, select, sin, smoothstep,
  step, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { clock, ink, lum } from './env.js';

const SAMPLES = 11, PEAK = 12;

/**
 * Drops broken pixels: a sliver triangle, such as a leaf seen edge-on, can interpolate to NaN or a huge
 * value, and bloom would spread that one pixel over half the screen.
 */
const sane = Fn(([c]) => select(all(c.greaterThanEqual(0).and(c.lessThan(1e3))), c.min(PEAK), vec3(0)));

export class Post {
  #world = uniform(new Matrix4());
  #inverse = uniform(new Matrix4());
  #previous = uniform(new Matrix4());
  #next = new Matrix4();
  #primed = false;
  /** Distance to the hero; anything nearer stays sharp. */
  focus = uniform(5);
  /** Blur length as a share of the camera movement between frames. */
  shutter = uniform(0.6);
  /** 0..1, how hard the speed lines and the colour split are pushed. */
  rush = uniform(0);

  constructor(renderer, scene, camera, { rich = true } = {}) {
    this.camera = camera;
    const view = pass(scene, camera), color = view.getTextureNode(), depth = view.getTextureNode('depth'), texel = vec2(1).div(screenSize), scale = screenSize.y.div(1080).max(0.6);

    /** Kuwahara filter over 3×3 quadrants: flat patches of paint with crisp borders. */
    const painted = Fn(() => {
      const best = vec4(0, 0, 0, 1e9).toVar(), centre = sane(color.sample(screenUV).rgb), spread = scale.mul(0.8).max(0.75);
      for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const sum = vec3(0).toVar(), sq = float(0).toVar(), l1 = float(0).toVar();
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
          const c = i + j ? sane(color.sample(screenUV.add(vec2(i * sx, j * sy).mul(texel).mul(spread))).rgb) : centre, l = lum(c).min(2);
          sum.addAssign(c); l1.addAssign(l); sq.addAssign(l.mul(l));
        }
        const v = sq.div(9).sub(l1.div(9).pow(2));
        best.assign(select(v.lessThan(best.w), vec4(sum.div(9), v), best));
      }
      return mix(centre, best.rgb, 0.7);
    });
    /** Contours where the depth buffer bends: raw depth is affine across any plane, so its Laplacian is zero there. */
    const contour = Fn(() => {
      const at = (x, y) => depth.sample(screenUV.add(vec2(x, y).mul(texel).mul(scale.max(1)))).r, d = at(0, 0), near = max(d.oneMinus(), 1e-6);
      const bend = max(abs(at(1, 0).add(at(-1, 0)).sub(d.mul(2))), abs(at(0, 1).add(at(0, -1)).sub(d.mul(2)))).div(near);
      return smoothstep(0.03, 0.16, bend).mul(smoothstep(1, 0.9995, d));
    });
    const drawn = rtt(Fn(() => {
      const c = rich ? painted() : sane(color.sample(screenUV).rgb), far = getViewPosition(screenUV, depth.sample(screenUV).r, this.#inverse).z.negate();
      return vec4(mix(c, c.mul(vec3(0.22, 0.14, 0.4)), contour().mul(smoothstep(1100, 60, far)).mul(0.75)), 1);
    })());

    const smear = Fn(() => {
      const uv = screenUV, here = getViewPosition(uv, depth.sample(uv).r, this.#inverse), before = this.#previous.mul(this.#world.mul(vec4(here, 1)));
      const old = before.xy.div(before.w).mul(vec2(0.5, -0.5)).add(0.5), far = smoothstep(this.focus.add(0.9), this.focus.add(4), here.z.negate());
      const v = uv.sub(old).mul(this.shutter).mul(far).toVar(), len = length(v);
      v.mulAssign(float(0.07).div(len.max(0.07)));
      const jitter = interleavedGradientNoise(screenCoordinate.xy).sub(0.5), sum = vec4(0).toVar();
      Loop(SAMPLES, ({ i }) => {
        const s = uv.sub(v.mul(float(i).add(jitter).div(SAMPLES - 1).sub(0.5))), z = getViewPosition(s, depth.sample(s).r, this.#inverse).z.negate();
        // The hero must not leak into the moving background behind him.
        const w = max(step(this.focus.add(1.2), z), step(far, 0.5)).add(1e-3);
        sum.addAssign(vec4(drawn.sample(s).rgb, 1).mul(w));
      });
      return sum.rgb.div(sum.w);
    });
    const glow = bloom(vec4(sane(color.rgb), 1), 0.34, 0.7, 1.05);
    const graded = Fn(() => {
      const c = (rich ? smear() : drawn.sample(screenUV).rgb).add(glow.rgb).toVar();
      c.assign(exp(c.mul(-1.32)).oneMinus());
      const l = lum(c);
      c.assign(mix(vec3(l), c, 1.1).max(0));
      return renderOutput(vec4(mix(c, c.mul(c).mul(c.mul(-2).add(3)), 0.5), 1), NoToneMapping, SRGBColorSpace);
    })();
    const image = rtt(fxaa(graded));

    this.pipeline = new RenderPipeline(renderer);
    this.pipeline.outputColorTransform = false;
    this.pipeline.outputNode = Fn(() => {
      const uv = screenUV, c = uv.sub(0.5), aspect = screenSize.x.div(screenSize.y), r = length(c.mul(vec2(aspect, 1))), split = c.mul(r.mul(r)).mul(this.rush.mul(0.016).add(0.0075));
      const out = vec3(image.sample(uv.sub(split)).r, image.sample(uv).g, image.sample(uv.add(split)).b).toVar(), l = lum(out);
      // Halftone: a 45° screen whose dots swell as the tone gets darker, strongest in the mid shadows.
      const cell = screenCoordinate.xy.div(scale.mul(5.2)), turned = vec2(cell.x.add(cell.y), cell.x.sub(cell.y)).mul(0.7071), dots = length(fract(turned).sub(0.5)), size = clamp(float(0.62).sub(l.mul(0.75)), 0.08, 0.5);
      const screen = smoothstep(size.add(0.1), size.sub(0.1), dots), tone = smoothstep(0.04, 0.2, l).mul(smoothstep(0.78, 0.4, l));
      out.assign(mix(out, out.mul(vec3(0.72, 0.68, 0.9)), screen.mul(tone).mul(0.42)));
      // Speed lines: flickering strokes that reach in from the frame.
      const a = atan(c.y, c.x.mul(aspect)).mul(46), k = floor(a), t = floor(clock.mul(14)), h = hash(k.add(200).add(t.mul(97))), stroke = smoothstep(0.32, 0.05, abs(fract(a).sub(0.5))).mul(step(0.86, h)).mul(smoothstep(h.sub(0.86).mul(-1.6).add(0.72), 1.02, r));
      out.addAssign(ink(0xf4e8ff).mul(stroke).mul(this.rush).mul(0.5));
      const vignette = smoothstep(1.15, 0.42, r).mul(0.36).add(0.64), grain = fract(sin(dot(screenCoordinate.xy.add(fract(clock).mul(311)), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5).mul(0.03);
      return vec4(out.mul(mix(vec3(0.7, 0.62, 1), vec3(1), vignette)).add(grain), 1);
    })();
  }

  render() {
    const { camera } = this;
    camera.updateMatrixWorld();
    this.#world.value.copy(camera.matrixWorld);
    this.#inverse.value.copy(camera.projectionMatrixInverse);
    this.#next.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!this.#primed) { this.#previous.value.copy(this.#next); this.#primed = true; }
    this.pipeline.render();
    this.#previous.value.copy(this.#next);
  }

  /** Call after a camera cut so that the jump is not smeared. */
  cut() { this.#primed = false; }
}
