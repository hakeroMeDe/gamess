/**
 * Image pipeline: scene → camera motion blur → bloom → filmic grade → tone mapping → FXAA → vignette and grain.
 */
import { Matrix4, RenderPipeline } from 'three/webgpu';
import { Fn, Loop, all, dot, float, fract, getViewPosition, interleavedGradientNoise, length, mix, pass, renderOutput, screenCoordinate, screenUV, select, sin, smoothstep, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { clock } from './env.js';

const SAMPLES = 9;
/** Above the brightest lamp core (14). */
const PEAK = 24;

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

  constructor(renderer, scene, camera, { blur = true } = {}) {
    this.camera = camera;
    const view = pass(scene, camera), color = view.getTextureNode(), depth = view.getTextureNode('depth');
    const smear = Fn(() => {
      const uv = screenUV, here = getViewPosition(uv, depth.sample(uv).r, this.#inverse), before = this.#previous.mul(this.#world.mul(vec4(here, 1)));
      const old = before.xy.div(before.w).mul(vec2(0.5, -0.5)).add(0.5);
      const far = smoothstep(this.focus.add(1), this.focus.add(6), here.z.negate()), v = uv.sub(old).mul(this.shutter).mul(far).toVar(), len = length(v);
      v.mulAssign(float(0.055).div(len.max(0.055)));
      const jitter = interleavedGradientNoise(screenCoordinate.xy).sub(0.5), sum = vec3(0).toVar();
      Loop(SAMPLES, ({ i }) => { sum.addAssign(sane(color.sample(uv.sub(v.mul(float(i).add(jitter).div(SAMPLES - 1).sub(0.5)))).rgb)); });
      return sum.div(SAMPLES);
    });
    const glow = bloom(vec4(sane(color.rgb), 1), 0.42, 0.75, 0.55);
    const graded = Fn(() => {
      const c = (blur ? smear() : sane(color.rgb)).add(glow.rgb).toVar(), l = dot(c, vec3(0.25, 0.6, 0.15));
      // Teal shadows, neutral highlights, a touch more separation.
      c.assign(mix(c.mul(vec3(0.86, 1.0, 1.16)), c, smoothstep(0.02, 0.5, l)));
      return vec4(mix(vec3(l), c, 1.1).max(0), 1);
    })();
    const image = fxaa(renderOutput(graded));
    this.pipeline = new RenderPipeline(renderer);
    this.pipeline.outputColorTransform = false;
    this.pipeline.outputNode = Fn(() => {
      const uv = screenUV.sub(0.5), vignette = smoothstep(0.95, 0.25, length(uv.mul(vec2(1.05, 0.95)))).mul(0.42).add(0.58);
      const grain = fract(sin(dot(screenCoordinate.xy.add(fract(clock).mul(311)), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5).mul(0.016);
      return vec4(image.rgb.mul(vignette).add(grain), 1);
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
