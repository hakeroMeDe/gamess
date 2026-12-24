/**
 * Lamp flares: camera-facing additive quads with a soft halo and the horizontal anamorphic streak the
 * reference has on every bridge lamp. One draw call for all lamps.
 */
import { AdditiveBlending, MeshBasicNodeMaterial, PlaneGeometry } from 'three/webgpu';
import { Fn, abs, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, exp, length, max, positionGeometry, screenSize, varying, vec2, vec3, vec4 } from 'three/tsl';
import { haze } from './env.js';
import { instanced, mesh } from './city.js';

/** @param {{p: number[], color: number[], size: number, streak: number}[]} lamps */
export function buildGlints(lamps) {
  const g = instanced(new PlaneGeometry(2, 2), {
    aAt: [4, Float32Array.from(lamps.flatMap((l) => [...l.p, l.size]))], aColor: [4, Float32Array.from(lamps.flatMap((l) => [...l.color, l.streak]))],
  });
  const at = attribute('aAt', 'vec4'), color = varying(attribute('aColor', 'vec4')), corner = positionGeometry.xy, uv = varying(corner);
  const fade = varying(haze(at.xyz).oneMinus());
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending });
  material.vertexNode = Fn(() => {
    const clip = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(at.xyz, 1))).toVar(), w = max(clip.w, 0.1);
    const half = max(at.w.mul(4.2).div(w), at.w.mul(0.011)).min(0.5);
    clip.xy.addAssign(corner.mul(vec2(half.mul(5), half.mul(1.7))).mul(vec2(screenSize.y.div(screenSize.x), 1)).mul(w));
    clip.z.subAssign(w.mul(0.0004));
    return clip;
  })();
  material.colorNode = Fn(() => {
    const q = vec2(uv.x.mul(5), uv.y.mul(1.7)), r = length(q);
    const halo = exp(r.mul(r).mul(-9)).mul(1.4).add(exp(r.mul(-3.4)).mul(0.13)), core = exp(r.mul(r).mul(-90)).mul(9);
    const streak = exp(abs(uv.x).mul(-4.2)).mul(exp(abs(q.y).mul(-34))).mul(0.55).mul(color.w), edge = uv.x.abs().oneMinus().mul(uv.y.abs().oneMinus()).mul(6).min(1);
    return vec4(color.rgb.mul(halo.add(core).add(streak)).mul(edge).mul(fade.pow(1.4)), 1);
  })();
  return mesh(g, material);
}
