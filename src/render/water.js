/** The river: lilac water with painted ripples, hard-edged sun glitter and a broken reflection of the far shore. */
import { MeshBasicNodeMaterial, PlaneGeometry } from 'three/webgpu';
import { Fn, abs, cameraPosition, clamp, dot, exp, float, length, max, mix, normalize, positionWorld, pow, reflect, smoothstep, step, texture, vec2, vec3, vec4 } from 'three/tsl';
import { FAR_SHORE, SHORE } from '../world/layout.js';
import { atmosphere, brush, clock, inHaze, ink, sun, sunlight, turn } from './env.js';
import { mesh } from './instancing.js';

export function buildWater() {
  const material = new MeshBasicNodeMaterial(), p = positionWorld, q = p.xz, t = clock;
  const layer = (sx, sy, angle, vx, vy, k) => texture(brush, turn(q, angle).div(vec2(sx, sy)).add(vec2(t.mul(vx), t.mul(vy)))).g.sub(0.5).mul(k);
  material.colorNode = Fn(() => {
    const v = p.sub(cameraPosition), d = length(v), dir = normalize(v), flat = smoothstep(1500, 60, d);
    const a = layer(90, 34, 0.35, 0.006, 0.02, 1).add(layer(31, 11, 0.2, -0.013, 0.03, 0.8)), b = layer(47, 17, 0.6, 0.02, -0.013, 1).add(layer(13, 5, 0.1, 0.03, 0.05, 0.7));
    const n = normalize(vec3(a.mul(0.42), 1, b.mul(0.6))), r = reflect(dir, n), up = vec3(r.x, abs(r.y).add(0.02), r.z), fres = pow(clamp(dot(dir, n).negate(), 0, 1).oneMinus(), 3).mul(0.7).add(0.3);
    const strokes = texture(brush, turn(q, 0.3).div(vec2(120, 26)).add(vec2(0, t.mul(0.012)))).r.sub(0.5).mul(flat).mul(0.3);
    const body = mix(ink(0x39358c), ink(0x6a5cb8), smoothstep(-0.12, 0.14, a.add(b))), lit = sunlight(p, vec3(0, 1, 0));
    const color = mix(body, atmosphere(normalize(up)).mul(0.95).add(0.02), fres).mul(strokes.add(1)).mul(lit.mul(0.3).add(0.74)).toVar();
    // Dark waterline under the embankments and foam where waves catch the light.
    const shore = exp(max(q.y.sub(SHORE).min(float(FAR_SHORE).sub(q.y)), 0).div(-14)).mul(0.6);
    color.mulAssign(vec3(1).sub(vec3(0.8, 0.85, 0.5).mul(shore)));
    const glint = pow(max(dot(normalize(up), sun), 0), 60);
    color.addAssign(ink(0xffc890).mul(glint.mul(0.8).add(smoothstep(0.42, 0.56, glint).mul(2.2)).add(smoothstep(0.1, 0.16, glint).mul(0.4))).mul(lit));
    color.addAssign(ink(0xffd8e8).mul(step(0.33, a.sub(b))).mul(flat).mul(0.12));
    return vec4(inHaze(color, p), 1);
  })();
  return mesh(new PlaneGeometry(6000, FAR_SHORE - SHORE + 2).rotateX(-Math.PI / 2).translate(0, 0, (FAR_SHORE + SHORE) / 2), material);
}
