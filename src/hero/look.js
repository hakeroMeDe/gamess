/**
 * Paint of the hero: cel shading with a hard rim, so that he reads against any background, garment details
 * drawn in rest-pose space (metres; x = his left, y = up, z = forward) and an ink outline.
 */
import { BackSide, DoubleSide, MeshBasicNodeMaterial, SkinnedMesh } from 'three/webgpu';
import {
  Fn, abs, atan, attribute, cameraPosition, clamp, dot, faceDirection, float, fract, fwidth, length, max, mix, normalGeometry, normalLocal, normalWorld, normalize, positionGeometry, positionLocal, positionWorld, sin, smoothstep, step, vec2, vec3, vec4,
} from 'three/tsl';
import { clock, ink, softSky, sun, sunlight } from '../render/env.js';

const YELLOW = ink(0xffb90a), INDIGO = ink(0x2f2a92), DARK = ink(0x1c1a5a), CORAL = ink(0xff3d38), WHITE = ink(0xf6f0ff), CYAN = ink(0x3ce6ff), TEAL = ink(0x12b8ae);
/** Heights of the jacket hem and position of the cuffs in the green vertex channel; see tools/build_hero.py. */
const HEM = 1.093, CUFF = 0.5;

const p = positionGeometry, x = abs(p.x), tint = attribute('color', 'vec4');
/** Antialiased `a < b`. */
const below = (a, b) => { const w = fwidth(a).max(1e-5); return smoothstep(w, w.negate(), a.sub(b)); };
const within = (a, lo, hi) => below(a, hi).mul(below(a, lo).oneMinus());

const jacket = () => {
  // On the back: the fan of cables of a stayed bridge, the hero's own sign.
  const d = float(1.45).sub(p.y), angle = atan(p.x, d), fan = below(abs(fract(angle.mul(5.2).add(0.5)).sub(0.5)), 0.2).mul(within(d, 0.07, 0.235)).mul(below(abs(angle), 0.68));
  const sign = fan.max(within(d, 0.25, 0.272).mul(below(x, 0.215))).max(below(length(vec2(p.x, d.sub(0.04))), 0.022)).mul(step(p.z, -0.02));
  const arm = x.mul(0.75).sub(p.y.mul(0.65)), rings = within(arm, -0.66, -0.625).max(within(arm, -0.605, -0.592)).mul(step(0.2, x)), zip = below(x, 0.007).mul(step(0, p.z));
  const rib = max(below(p.y, HEM).mul(step(x, 0.24)), below(tint.g, CUFF).oneMinus()), knit = sin(p.x.add(p.z).mul(420)).mul(0.12).add(0.95);
  return mix(mix(mix(YELLOW, INDIGO, sign.max(zip)), CORAL, rings), INDIGO.mul(knit), rib);
};
const PAINT = {
  jacket,
  suit: () => mix(INDIGO, CYAN.mul(1.3), below(normalGeometry.x.mul(p.x.sign()), 0.955).oneMinus().mul(step(p.y, 0.98)).mul(step(0.12, x))),
  trim: () => CORAL, skin: () => ink(0xd58a63), glove: () => mix(CORAL, DARK, below(tint.g, 0.93)), gear: () => ink(0x5b5a9c), scarf: () => CORAL,
  shoe: () => mix(WHITE, INDIGO, within(p.y, 0.085, 0.1).max(step(p.z, -0.075).mul(step(p.y, 0.15)))),
  sole: () => mix(CORAL, WHITE, within(p.y, 0.012, 0.022)),
  lens: () => ink(0xffd88a),
  hair: () => mix(mix(ink(0x0c6f86), TEAL, smoothstep(0, 0.3, tint.r)), ink(0x8dfbe0), smoothstep(0.45, 0.95, tint.r)),
};

/** Two flat tones, a warm one in the sun and a violet one out of it, plus a hard rim from the bright sky. */
export const toon = Fn(([albedo, n]) => {
  const q = positionWorld, v = normalize(cameraPosition.sub(q)), ndv = clamp(dot(n, v), 0, 1);
  const lit = sunlight(q, n).mul(smoothstep(0.1, 0.2, dot(n, sun))), form = smoothstep(-0.12, 0.02, dot(n, normalize(vec3(v.x.mul(0.35), 0.9, v.z.mul(0.35))))), soft = n.y.mul(0.12).add(0.9);
  const shadow = albedo.mul(mix(vec3(0.34, 0.28, 0.72), vec3(0.8, 0.7, 1.12), form)).mul(soft), day = albedo.mul(ink(0xffd2a0, 2.1));
  const back = dot(v, sun).negate().mul(0.5).add(0.5), edge = smoothstep(0.56, 0.68, ndv.oneMinus().mul(n.y.mul(0.22).add(0.86)));
  return mix(shadow, day, lit).add(mix(ink(0x9fa8ff, 0.75), ink(0xffb48a, 1.7), back).mul(edge).mul(albedo.mul(0.75).add(0.25)));
});

const sway = () => {
  const a = tint.r, t = clock.mul(17).add(positionGeometry.y.mul(40)).add(positionGeometry.x.mul(55));
  return positionLocal.add(vec3(sin(t), sin(t.mul(1.3)), sin(t.mul(0.8))).mul(a.mul(0.006)));
};

function garment(name) {
  const material = new MeshBasicNodeMaterial(), n = normalWorld;
  material.colorNode = Fn(() => {
    const color = toon((PAINT[name] ?? PAINT.suit)(), n).toVar();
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
const contour = inked(0x140a34, 0.0011), wisp = inked(0x0a3a5c, 0.0004);

/** Paints every garment of the loaded model and adds its outline. */
export function dress(model) {
  const meshes = [];
  model.traverse((o) => o.isSkinnedMesh && meshes.push(o));
  for (const o of meshes) {
    const name = o.material.name.replace(/\.\d+$/, '');
    o.material = garment(name);
    o.frustumCulled = false;
    if (name === 'lens') continue;
    const line = new SkinnedMesh(o.geometry, name === 'hair' ? wisp : contour);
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
