/**
 * Paint of the hero: cel shading with a hard rim, so that he reads against any background, garment details
 * drawn in rest-pose space (metres; x = his left, y = up, z = forward) and an ink outline.
 */
import { BackSide, DoubleSide, MeshBasicNodeMaterial, SkinnedMesh } from 'three/webgpu';
import {
  Fn, abs, atan, attribute, cameraPosition, clamp, dot, faceDirection, float, fract, fwidth, length, max, mix, normalGeometry, normalLocal, normalWorld, normalize, positionGeometry, positionLocal, positionWorld, sin, smoothstep, step, vec2, vec3, vec4,
} from 'three/tsl';
import { clock, ink, softSky, sun, sunlight } from '../render/env.js';

const YELLOW = ink(0xffb90a), INDIGO = ink(0x2f2a92), DARK = ink(0x1c1a5a), CORAL = ink(0xff3d38), WHITE = ink(0xf6f0ff), PALE = ink(0xd4dcff), TEAL = ink(0x22d8c6);
const p = positionGeometry, x = abs(p.x), tint = attribute('color', 'vec4');
/** Antialiased `a < b`. */
const below = (a, b) => { const w = fwidth(a).max(1e-5); return smoothstep(w, w.negate(), a.sub(b)); };
const within = (a, lo, hi) => below(a, hi).mul(below(a, lo).oneMinus());

/** An inked seam `w` metres wide where `a` crosses zero. */
const seam = (a, w = 0.0035) => below(abs(a), w);

const jacket = () => {
  const front = step(0, p.z), arm = x.mul(0.75).sub(p.y.mul(0.65)), sleeve = step(0.2, x);
  // The bright wedge narrows from the shoulders to the belt, over dark flanks.
  const wedge = x.sub(0.052).sub(max(p.y.sub(1.06), 0).pow(1.35).mul(0.95)), flank = below(wedge, 0).oneMinus().mul(sleeve.oneMinus()).mul(below(p.y, 1.4));
  // The hero's own sign: the fan of cables of a stayed bridge, large on the back and small on the chest.
  const sign = (d, k) => { const a = atan(p.x, d); return below(abs(fract(a.mul(5.2).add(0.5)).sub(0.5)), 0.2).mul(within(d, k.mul(0.07), k.mul(0.235))).mul(below(abs(a), 0.68)).max(within(d, k.mul(0.25), k.mul(0.275)).mul(below(x, k.mul(0.215)))).max(below(length(vec2(p.x, d.sub(k.mul(0.04)))), k.mul(0.024))); };
  const mark = mix(sign(float(1.45).sub(p.y), float(0.95)), sign(float(1.395).sub(p.y), float(0.42)), front);
  const under = below(normalGeometry.y, -0.35).mul(sleeve), stripe = within(arm, -0.605, -0.585).mul(sleeve);
  const ribs = flank.mul(below(abs(fract(p.y.sub(x.mul(0.5)).mul(26)).sub(0.5)), 0.12)).mul(below(p.y, 1.3));
  const yoke = seam(arm.add(0.71), 0.028).mul(sleeve);
  const cloth = mix(mix(YELLOW, INDIGO, flank.max(under).max(mark)), CORAL, stripe.max(ribs).max(yoke));
  return mix(cloth, DARK, seam(wedge).mul(sleeve.oneMinus()).mul(below(p.y, 1.4)).max(seam(p.x, 0.0018).mul(mark.oneMinus())));
};
const PAINT = {
  jacket,
  suit: () => {
    const out = normalGeometry.x.mul(p.x.sign()), inner = below(out, -0.45), stripe = below(out, 0.93).oneMinus().mul(step(0.12, x)).mul(step(p.y, 0.96)), shin = p.y.sub(0.5).add(abs(p.z).mul(0.6));
    return mix(mix(mix(PALE, INDIGO, inner.max(below(p.y, 0.9).oneMinus().mul(step(0, p.z).oneMinus())).max(below(shin, 0))), CORAL, stripe), DARK, seam(shin).max(seam(p.y.sub(0.68).add(p.z.mul(0.5)))));
  },
  skin: () => ink(0xd58a63), glove: () => CORAL, gear: () => mix(ink(0x4a489c), CORAL, within(tint.g, 0.46, 0.5).mul(step(0.3, x))), scarf: () => CORAL,
  shoe: () => mix(mix(WHITE, INDIGO, within(p.y, 0.1, 0.125).max(below(p.y, 0.275).oneMinus())), CORAL, within(p.y, 0.255, 0.275).max(below(p.z, 0.16).oneMinus().mul(step(p.y, 0.08))).max(below(p.z, -0.07).mul(within(p.y, 0.125, 0.2)))),
  sole: () => mix(mix(CORAL, WHITE, below(p.y, 0.01).oneMinus()), DARK, step(fract(p.z.mul(38)), 0.22).mul(below(p.y, 0.006))),
  lens: () => ink(0xffd88a),
  hair: () => mix(mix(ink(0x1fb4bd), TEAL, smoothstep(0, 0.3, tint.r)), ink(0x8dfbe0), smoothstep(0.45, 0.95, tint.r)),
};

/** Two flat tones, a warm one in the sun and a violet one out of it, a hard rim from the bright sky and ink in the valleys of `relief`. */
export const toon = Fn(([albedo, n, relief = float(0.5)]) => {
  const bump = relief.sub(0.5), q = positionWorld, v = normalize(cameraPosition.sub(q)), ndv = clamp(dot(n, v), 0, 1);
  const fold = bump.mul(1.1), lit = sunlight(q, n).mul(smoothstep(0.14, 0.2, dot(n, sun).add(fold))), form = smoothstep(-0.03, 0.03, dot(n, normalize(vec3(v.x.mul(0.45), 0.8, v.z.mul(0.45)))).sub(0.52).add(fold)), soft = n.y.mul(0.12).add(0.9);
  const shadow = albedo.mul(mix(vec3(0.34, 0.24, 0.62), vec3(0.95, 0.82, 1.06), form)).mul(soft), day = albedo.mul(ink(0xffd2a0, 2.1));
  const back = dot(v, sun).negate().mul(0.5).add(0.5), edge = smoothstep(0.56, 0.68, ndv.oneMinus().mul(n.y.mul(0.22).add(0.86)));
  const valley = smoothstep(0.38, 0.24, relief).mul(0.7);
  return mix(shadow, day, lit).mul(mix(vec3(1), vec3(0.36, 0.22, 0.5), valley)).add(mix(ink(0x9fa8ff, 0.75), ink(0xffb48a, 1.7), back).mul(edge).mul(albedo.mul(0.75).add(0.25)));
});

const sway = () => {
  const a = tint.r, t = clock.mul(17).add(positionGeometry.y.mul(40)).add(positionGeometry.x.mul(55));
  return positionLocal.add(vec3(sin(t), sin(t.mul(1.3)), sin(t.mul(0.8))).mul(a.mul(0.006)));
};

function garment(name) {
  const material = new MeshBasicNodeMaterial(), n = normalWorld;
  material.colorNode = Fn(() => {
    const color = toon((PAINT[name] ?? PAINT.suit)(), n, tint.b).toVar();
    if (name === 'lens') {
      const v = normalize(positionWorld.sub(cameraPosition));
      color.assign(softSky(v.reflect(n)).mul(0.9).add(ink(0xffc860, 0.7)));
    }
    return vec4(color, 1);
  })();
  if (name === 'hair') material.positionNode = sway();
  return material;
}

const inked = (hex, k) => {
  const material = new MeshBasicNodeMaterial({ side: BackSide });
  material.colorNode = ink(hex);
  material.positionNode = positionLocal.add(normalLocal.normalize().mul(length(cameraPosition.sub(positionWorld)).clamp(1, 14).mul(k)));
  return material;
};
const contour = inked(0x120830, 0.0019);

/** Paints every garment of the loaded model and adds its outline. */
export function dress(model) {
  const meshes = [];
  model.traverse((o) => o.isSkinnedMesh && meshes.push(o));
  for (const o of meshes) {
    const name = o.material.name.replace(/\.\d+$/, '');
    o.material = garment(name);
    o.frustumCulled = false;
    if (name === 'lens' || name === 'hair') continue;
    const line = new SkinnedMesh(o.geometry, contour);
    line.bind(o.skeleton, o.bindMatrix);
    line.frustumCulled = false;
    o.parent.add(line);
  }
}

/** Two-sided cloth of the scarf tails; `v` runs 0..1 to the tip. */
export function ribbon() {
  const material = new MeshBasicNodeMaterial({ side: DoubleSide }), v = attribute('along', 'float');
  material.colorNode = Fn(() => vec4(toon(mix(CORAL, WHITE, within(v, 0.8, 0.86).max(within(v, 0.9, 0.93))), normalWorld.mul(faceDirection)), 1))();
  return material;
}
