/**
 * Draws the layout's buildings, streets, trees, lamps and moving traffic.
 *
 * Everything is instanced and placed in the vertex shader, so the whole metropolis is about a dozen draw
 * calls. Windows, the rooms behind them and wall materials are computed in `facade()`.
 */
import {
  BoxGeometry, BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, IcosahedronGeometry, InstancedBufferAttribute,
  InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Shape,
} from 'three/webgpu';
import {
  Fn, abs, attribute, cameraPosition, clamp, cos, dot, float, floor, fract, fwidth, hash, length, max, min, mix, mod, normalGeometry, normalize, positionGeometry,
  positionWorld, pow, reflect, select, sin, smoothstep, step, texture, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY, CURB, FAR, GROUND, ORIGIN_Z, PITCH, STYLE, random } from '../world/layout.js';
import { LAMP, clock, inHaze, lampPool, load, shade, softSky } from './env.js';

/** Turns a geometry into an instanced one with the given `{name: [itemSize, Float32Array]}` attributes. */
export function instanced(geometry, attributes) {
  const g = new InstancedBufferGeometry();
  g.index = geometry.index;
  for (const name of ['position', 'normal', 'part']) if (geometry.attributes[name]) g.setAttribute(name, geometry.attributes[name]);
  for (const [name, [size, data]] of Object.entries(attributes)) {
    g.setAttribute(name, new InstancedBufferAttribute(data, size));
    g.instanceCount = data.length / size;
  }
  return g;
}

export function mesh(geometry, material) {
  const m = new Mesh(geometry, material);
  m.frustumCulled = false;
  return m;
}

const pack = (list, f) => Float32Array.from(list.flatMap(f));
const unitBox = new BoxGeometry().translate(0.5, 0.5, 0.5);
const brick = load('brick'), concrete = load('concrete'), asphalt = load('asphalt'), asphaltN = load('asphalt_n', false);
const lum = (c) => dot(c, vec3(0.3, 0.6, 0.1));

/** Window opening per style: [side margin, sill, head, wall gloss], as fractions of a bay and a floor. */
const WINDOW = { [STYLE.brick]: [0.29, 0.24, 0.8, 0.15], [STYLE.concrete]: [0.16, 0.25, 0.84, 0.25], [STYLE.glass]: [0.035, 0.07, 0.97, 1], [STYLE.deco]: [0.3, 0.12, 0.86, 0.2], [STYLE.ribbon]: [0.02, 0.32, 0.84, 0.35], [STYLE.blank]: [1, 0, 0, 0.1] };

/** Colour seen through a lit window: a parallax room with back wall, lamp, furniture and curtains. */
const room = Fn(([f, size, view, seed]) => {
  const at = f.mul(size), depth = float(4.2).add(seed.mul(2)), inv = vec3(1).div(vec3(view.x, view.y, max(view.z, 0.05)));
  const tx = select(view.x.greaterThan(0), size.x.sub(at.x), at.x.negate()).mul(inv.x), ty = select(view.y.greaterThan(0), size.y.sub(at.y), at.y.negate()).mul(inv.y), tz = depth.mul(inv.z);
  const t = min(tx, min(ty, tz)), hit = vec3(at, 0).add(view.mul(t)), h = hit.div(vec3(size, depth));
  const back = step(tz, min(tx, ty)), ceiling = step(ty, min(tx, tz)).mul(step(0, view.y)), ground = step(ty, min(tx, tz)).mul(step(view.y, 0));
  const lampAt = vec3(size.x.mul(0.5), size.y.mul(0.93), depth.mul(0.45)), glow = float(1.5).div(length(hit.sub(lampAt)).pow(2).mul(0.5).add(1));
  const wall = mix(vec3(0.75, 0.68, 0.6), vec3(0.45, 0.55, 0.62), step(0.6, fract(seed.mul(13.7))));
  const base = mix(mix(wall, vec3(0.95), ceiling), vec3(0.22, 0.13, 0.08), ground);
  const u = h.x.add(seed.mul(0.4)), shelf = step(h.y, fract(seed.mul(31.3)).mul(0.35).add(0.18)).mul(step(0.25, fract(u.mul(1.7)))).mul(back);
  const picture = back.mul(step(abs(fract(u.mul(2)).sub(0.5)), 0.2)).mul(step(abs(h.y.sub(0.58)), 0.1));
  const lampDisc = ceiling.mul(smoothstep(0.55, 0.3, length(hit.xz.sub(lampAt.xz)))).mul(4);
  return base.mul(glow.add(0.12)).mul(float(1).sub(shelf.mul(0.82))).mul(float(1).sub(picture.mul(0.6))).add(lampDisc);
});

const facade = Fn(() => {
  const aMin = varying(attribute('aMin', 'vec4')), aSize = varying(attribute('aSize', 'vec4')), aCell = varying(attribute('aCell', 'vec4')), aWin = varying(attribute('aWin', 'vec4'));
  const n = varying(normalGeometry), p = positionWorld, q = p.sub(aMin.xyz), seed = aSize.w, tone = aMin.w;
  const alongZ = step(0.5, abs(n.x)), side = step(abs(n.y), 0.5);
  const u = mix(q.x, q.z, alongZ), width = mix(aSize.x, aSize.z, alongZ);
  const bay = width.div(max(floor(width.div(aCell.x).add(0.5)), 1)), size = vec2(bay, aCell.y);
  const uv = vec2(u, q.y).div(size), cell = floor(uv), f = fract(uv), w = max(fwidth(vec2(u, q.y).div(size)), 1e-4);
  const lod = smoothstep(0.35, 1.1, max(w.x, w.y));

  const box = (lo, hi, x, e) => smoothstep(lo.sub(e), lo.add(e), x).mul(smoothstep(hi.add(e), hi.sub(e), x));
  const sharp = box(aWin.x, float(1).sub(aWin.x), f.x, w.x.mul(0.6)).mul(box(aWin.y, aWin.z, f.y, w.y.mul(0.6)));
  const area = max(float(1).sub(aWin.x.mul(2)), 0).mul(max(aWin.z.sub(aWin.y), 0));
  const open = mix(sharp, area, lod).mul(side).toVar();

  // Which rooms are awake, and in what light.
  const id = dot(cell, vec2(7.13, 157.31)).add(seed.mul(9173)).add(n.x.mul(31)).add(n.z.mul(57)), h1 = hash(id), h2 = hash(id.add(71.7)), h3 = hash(id.add(133.1));
  const office = hash(cell.y.mul(3.7).add(seed.mul(777))), street = step(aMin.y, 5).mul(step(cell.y, 0.5));
  const chance = clamp(aCell.z.mul(0.75).add(step(0.9, office).mul(aWin.w).mul(0.55)).add(street.mul(0.45)), 0, 0.95);
  const lit = step(h1, chance);
  const warm = vec3(1, 0.6, 0.28), white = vec3(1, 0.86, 0.68), cool = vec3(0.62, 0.84, 1);
  const cold = fract(seed.mul(17.3)).mul(0.55).add(aWin.w.mul(0.25)), tint = select(h2.lessThan(cold), mix(white, cool, step(0.5, h3)), mix(warm, white, h3.mul(0.7)));
  const power = pow(hash(id.add(211.3)), 1.6).mul(1.15).add(0.22);

  const view = normalize(p.sub(cameraPosition)), t = vec3(mix(float(1), 0, alongZ), 0, mix(float(0), 1, alongZ));
  const local = vec3(dot(view, t), view.y, dot(view, n).negate());
  const inside = room(f, size, local, h2);
  const curtain = smoothstep(0.02, 0.05, abs(f.x.sub(0.5)).sub(h3.mul(0.35).add(0.06))).mul(step(0.35, h2)), blind = step(float(1).sub(h2.mul(0.5)), f.y).mul(step(h3, 0.4));
  const seen = mix(inside, vec3(0.5).mul(sin(f.x.mul(bay).mul(42)).mul(0.12).add(0.88)), clamp(curtain.add(blind), 0, 1).mul(0.85));
  const bars = float(1).sub(smoothstep(0.022, 0.012, abs(fract(f.x.sub(aWin.x).div(float(1).sub(aWin.x.mul(2)).add(1e-4)).mul(2)).sub(0.5)).sub(0.5).abs()).mul(0.85)).mul(float(1).sub(smoothstep(0.03, 0.02, abs(f.y.sub(mix(aWin.y, aWin.z, 0.52)))).mul(step(aWin.w, 0.5)).mul(0.85)));
  const near = smoothstep(0.28, 0.06, max(w.x, w.y)), interior = mix(vec3(0.42), seen.mul(bars), near);
  const windowLight = interior.mul(tint).mul(power).mul(mix(lit, chance, smoothstep(0.7, 1.8, max(w.x, w.y)))).mul(1.5);

  // Walls: masonry texture, floor bands and grime.
  const tuv = vec2(u, q.y), isBrick = step(abs(aCell.w), 0.5);
  const masonry = mix(lum(texture(concrete, tuv.div(6)).rgb).mul(4.2), lum(texture(brick, tuv.div(2.4)).rgb).mul(4), isBrick);
  const clay = mix(vec3(0.2, 0.085, 0.055), vec3(0.24, 0.19, 0.14), tone), stone = mix(vec3(0.12, 0.13, 0.15), vec3(0.3, 0.28, 0.25), tone);
  const band = float(1).add(smoothstep(0.07, 0.05, abs(f.y.sub(0.04))).mul(0.5).mul(float(1).sub(lod)));
  const wall = mix(stone, clay, isBrick).mul(mix(float(1), masonry, 0.75)).mul(band).mul(side.mul(0.65).add(0.35));
  const canyon = smoothstep(-20, 70, p.y).mul(0.85).add(0.15);
  const reveal = smoothstep(0, 0.12, f.y.sub(aWin.y)).mul(0.4).add(0.6);
  const solid = shade(wall, n, aWin.w.mul(0.12), canyon).add(wall.mul(lampPool(p)).mul(0.7));
  const r = reflect(view, n.add(vec3(h2.sub(0.5), h3.sub(0.5), h1.sub(0.5)).mul(0.03)));
  const fres = pow(float(1).sub(clamp(dot(view, n).negate(), 0, 1)), 4).mul(0.85).add(0.1);
  const glass = softSky(vec3(r.x, abs(r.y), r.z)).mul(fres).mul(canyon).mul(aWin.w.mul(0.6).add(0.4)).mul(reveal).add(windowLight);
  return vec4(inHaze(mix(solid, glass, open), p), 1);
});

function buildings(layout) {
  const { masses } = layout;
  const g = instanced(unitBox, {
    aMin: [4, pack(masses, (m) => [m.x0, m.y0, m.z0, m.tone])],
    aSize: [4, pack(masses, (m) => [m.x1 - m.x0, m.y1 - m.y0, m.z1 - m.z0, m.seed])],
    aCell: [4, pack(masses, (m) => [m.bay, m.floor, m.lit, m.style])],
    aWin: [4, pack(masses, (m) => WINDOW[m.style])],
  });
  const material = new MeshBasicNodeMaterial();
  material.positionNode = positionGeometry.mul(attribute('aSize', 'vec4').xyz).add(attribute('aMin', 'vec4').xyz);
  material.colorNode = facade();
  return mesh(g, material);
}

/** Plain boxes: parapets, roof machinery, masts, billboards. `glow` lights them from within. */
function props(layout) {
  const boxes = layout.trims.map((t) => [t.x0, t.y0, t.z0, t.x1, t.y1, t.z1, 0.1 + t.tone * 0.1, 0, 0, 0]);
  for (const u of layout.units) boxes.push([u.x - u.sx / 2, u.y, u.z - u.sz / 2, u.x + u.sx / 2, u.y + u.sy, u.z + u.sz / 2, 0.16, 0, 0, 0]);
  for (const m of layout.masts) {
    boxes.push([m.x - m.r, m.y, m.z - m.r, m.x + m.r, m.y + m.h, m.z + m.r, 0.12, ...(m.beacon ? [1.5, 1.7, 2.4] : [0, 0, 0])]);
    if (m.light) boxes.push([m.x - 0.45, m.y + m.h, m.z - 0.45, m.x + 0.45, m.y + m.h + 0.9, m.z + 0.45, 0.1, 7, 0.35, 0.2]);
  }
  for (const s of layout.signs) boxes.push([s.x - s.w / 2, s.y, s.z - 0.3, s.x + s.w / 2, s.y + s.h, s.z + 0.3, 0.1, ...(s.hue < 0.5 ? [0.1, 0.9, 0.95] : [1.2, 0.35, 0.18])]);
  for (const l of layout.lamps) {
    const y = GROUND + CURB, hx = l.x + l.dx * 1.4;
    boxes.push([l.x - 0.09, y, l.z - 0.09, l.x + 0.09, y + 6.6, l.z + 0.09, 0.05, 0, 0, 0], [Math.min(l.x, hx) - 0.06, y + 6.5, l.z - 0.06, Math.max(l.x, hx) + 0.06, y + 6.62, l.z + 0.06, 0.05, 0, 0, 0]);
    boxes.push([hx - 0.32, y + 6.36, l.z - 0.16, hx + 0.32, y + 6.5, l.z + 0.16, 0.1, LAMP.r * 9, LAMP.g * 9, LAMP.b * 9]);
  }
  const g = instanced(unitBox, {
    aMin: [3, pack(boxes, (b) => b.slice(0, 3))], aSize: [3, pack(boxes, (b) => [b[3] - b[0], b[4] - b[1], b[5] - b[2]])], aGlow: [4, pack(boxes, (b) => [b[7], b[8], b[9], b[6]])],
  });
  const material = new MeshBasicNodeMaterial(), glow = varying(attribute('aGlow', 'vec4'));
  material.positionNode = positionGeometry.mul(attribute('aSize', 'vec3')).add(attribute('aMin', 'vec3'));
  material.colorNode = Fn(() => {
    const p = positionWorld, n = varying(normalGeometry), albedo = vec3(1, 0.96, 0.9).mul(glow.w).mul(lum(texture(concrete, p.xz.add(p.y).div(4)).rgb).mul(2.2).add(0.4));
    return vec4(inHaze(shade(albedo, n, 0.15, smoothstep(-20, 60, p.y).mul(0.8).add(0.2)).add(albedo.mul(lampPool(p))).add(glow.rgb), p), 1);
  })();
  return mesh(g, material);
}

function tanks({ tanks: list }) {
  const legs = [-1, 1].flatMap((x) => [-1, 1].map((z) => new BoxGeometry(0.18, 2.6, 0.18).translate(x * 1.1, 1.3, z * 1.1)));
  const shape = mergeGeometries([new CylinderGeometry(1.8, 1.8, 3.2, 20).translate(0, 4.1, 0), new ConeGeometry(2, 1.3, 20).translate(0, 6.3, 0), ...legs]);
  const material = new MeshBasicNodeMaterial(), at = attribute('aAt', 'vec4');
  material.positionNode = positionGeometry.mul(at.w).add(at.xyz);
  material.colorNode = Fn(() => {
    const g = varying(positionGeometry), planks = step(0.12, fract(float(g.x).div(max(abs(g.z), 0.3)).mul(5))).mul(0.4).add(0.6);
    return vec4(inHaze(shade(vec3(0.13, 0.085, 0.06).mul(planks), normalize(varying(normalGeometry)), 0.05, float(1)), positionWorld), 1);
  })();
  return mesh(instanced(shape, { aAt: [4, pack(list, (t) => [t.x, t.y, t.z, t.s])] }), material);
}

/** Autumn trees: a trunk with branches and a few hundred leaf clusters, swaying in the wind. */
function trees({ trees: list }) {
  const rnd = random(5), leaves = [];
  for (let i = 0; i < 520; i++) {
    const r = Math.cbrt(rnd()) , a = rnd() * 6.283, h = rnd() * 2 - 1, k = Math.sqrt(1 - h * h) * r, s = 0.2 + rnd() * 0.24;
    leaves.push(new PlaneGeometry(s, s * 0.8).rotateX(rnd() * 6).rotateY(rnd() * 6).translate(Math.cos(a) * k * 2.1, 5.2 + h * r * 2.4, Math.sin(a) * k * 2.1));
  }
  const wood = [new CylinderGeometry(0.09, 0.17, 4.4, 7).translate(0, 2.2, 0)];
  for (let i = 0; i < 5; i++) wood.push(new CylinderGeometry(0.03, 0.07, 2.4, 5).translate(0, 1.2, 0).rotateZ(0.65).rotateY(i * 1.26).translate(0, 2.9 + i * 0.25, 0));
  const tag = (g, v) => g.setAttribute('part', new BufferAttribute(new Float32Array(g.attributes.position.count).fill(v), 1));
  const shape = mergeGeometries([...wood.map((g) => tag(g, 0)), ...leaves.map((g) => tag(g, 1))]);
  const material = new MeshBasicNodeMaterial({ side: DoubleSide }), at = attribute('aAt', 'vec4'), leaf = varying(attribute('part', 'float')), hue = varying(at.w.fract());
  const g = positionGeometry, sway = sin(clock.mul(1.7).add(at.x).add(g.y)).mul(0.035).mul(max(g.y.sub(2), 0));
  material.positionNode = g.add(vec3(sway, 0, sway.mul(0.6))).mul(floor(at.w).div(100)).add(vec3(at.x, GROUND + CURB, at.z.mul(1)));
  material.colorNode = Fn(() => {
    const p = positionWorld, k = hash(floor(varying(positionGeometry.x.add(positionGeometry.z)).mul(5)).add(floor(varying(positionGeometry.y).mul(4)).mul(17)));
    const albedo = mix(vec3(0.05, 0.035, 0.025), mix(vec3(0.5, 0.25, 0.035), vec3(0.24, 0.22, 0.045), hue.mul(0.8)).mul(k.mul(0.9).add(0.2)), leaf);
    const inner = smoothstep(3, 7, varying(positionGeometry.y)).mul(0.6).add(0.4);
    return vec4(inHaze(shade(albedo, vec3(0, 1, 0), 0.0, inner).add(albedo.mul(lampPool(p).mul(0.9).add(vec3(0.05, 0.04, 0.025))).mul(inner)), p), 1);
  })();
  return mesh(instanced(shape, { aAt: [4, pack(list, (t) => [t.x, 0, t.z, Math.round(t.s * 100) + t.hue * 0.99])] }), material);
}

/** Wet asphalt with markings; the quay walls are the sides of the same boxes. */
function streets(layout) {
  const ground = [CITY, FAR].map((a) => [a.x0 - 60, -12, a.z0 - 60, a.x1 + 60, GROUND, a.z1 + (a === FAR ? 60 : 0), 0]);
  const list = [...ground, ...layout.blocks.map((b) => [b.x0, GROUND, b.z0, b.x1, GROUND + CURB, b.z1, 1])];
  const g = instanced(unitBox, { aMin: [4, pack(list, (b) => [b[0], b[1], b[2], b[6]])], aSize: [3, pack(list, (b) => [b[3] - b[0], b[4] - b[1], b[5] - b[2]])] });
  const material = new MeshBasicNodeMaterial(), paved = varying(attribute('aMin', 'vec4').w);
  material.positionNode = positionGeometry.mul(attribute('aSize', 'vec3')).add(attribute('aMin', 'vec4').xyz);
  material.colorNode = Fn(() => {
    const p = positionWorld, n = varying(normalGeometry), up = step(0.5, n.y), view = normalize(p.sub(cameraPosition));
    const x = mod(p.x.add(50), 100).sub(50), z = mod(p.z.sub(64 - 40), 80).sub(40), ax = abs(x), az = abs(z), w = fwidth(p.xz).add(0.02);
    const line = (d, half, e) => smoothstep(half + 0.02, half - 0.02, d).mul(smoothstep(0.6, 0.1, e));
    const avenue = step(ax, 8).mul(step(6, az)), cross = step(az, 6).mul(step(8, ax));
    const paint = max(
      avenue.mul(max(line(abs(ax.sub(0.18)), 0.07, w.x), line(abs(ax.sub(3.9)), 0.07, w.x).mul(step(0.55, fract(p.z.div(7)))))),
      max(cross.mul(line(az, 0.08, w.y)), step(ax, 7.4).mul(line(abs(az.sub(8.6)), 1.5, w.y)).mul(step(0.5, fract(p.x.div(1.1))))),
    );
    const road = texture(asphalt, p.xz.div(5)).rgb.mul(0.55), slab = lum(texture(concrete, p.xz.div(5)).rgb).mul(vec3(1.25, 1.2, 1.15)).mul(smoothstep(0.0, 0.03, abs(fract(p.x.div(1.5)).sub(0.5)).mul(-1).add(0.5)).mul(0.4).add(0.6));
    const albedo = mix(mix(road, vec3(0.5, 0.48, 0.42), paint.mul(0.8)), slab, paved).mul(mix(float(0.55), 1, up));
    const bump = texture(asphaltN, p.xz.div(5)).xy.sub(0.5), puddle = smoothstep(0.35, 0.7, sin(p.x.mul(0.31).add(sin(p.z.mul(0.17)))).mul(sin(p.z.mul(0.23).add(p.x.mul(0.05)))).mul(0.5).add(0.5));
    const rough = mix(float(0.55), 0.04, puddle), wetN = normalize(vec3(bump.x.mul(rough), 1, bump.y.mul(rough))), r = reflect(view, wetN);
    const fres = pow(float(1).sub(clamp(dot(view.negate(), wetN), 0, 1)), 4).mul(0.8).add(0.04).mul(mix(float(0.5), 1.3, puddle)).mul(up);
    const pool = lampPool(p), wet = softSky(vec3(r.x, abs(r.y), r.z)).add(pool.mul(0.5)).mul(fres);
    return vec4(inHaze(shade(albedo, n, 0, float(0.2)).add(albedo.mul(pool)).add(wet), p), 1);
  })();
  return mesh(g, material);
}

/** Seconds a green wave needs per block, both ways: avenue and cross traffic use opposite halves of it. */
const BEAT = 7.5;

/** Cars; phases are chosen so that crossing streams never meet at an intersection. */
function traffic(layout) {
  const rnd = random(11), cars = [], rows = 17, cols = 20;
  const slot = (k, i) => (k + [0.04, 0.32][i] + rnd() * 0.1) * BEAT;
  for (let a = 1 - cols / 2; a < cols / 2; a++) if (a !== 0 && a !== 6) for (const dir of [-1, 1]) for (const lane of [2, 5.7]) for (let k = 0; k < rows; k++) for (let i = 0; i < 2; i++) if (rnd() < 0.72) cars.push([0, a * PITCH.x - dir * lane, slot(k, i), dir]);
  for (let j = 0; j < rows; j++) for (const dir of [-1, 1]) for (let k = 0; k < cols; k++) if (rnd() < 0.7) cars.push([1, ORIGIN_Z - j * PITCH.z + dir * 2.7, slot(k + 0.5, 0), dir]);
  const bridgeCars = layout.bridges.flatMap((g, b) => [-1, 1].flatMap((dir) => [4.2, 7.6, 10.9].flatMap((lane) => Array.from({ length: 34 }, (_, k) => [2 + b, g.x - dir * lane, (k + rnd() * 0.6) * 2.35, dir]))));
  const list = [...cars, ...bridgeCars];

  const profile = (points, width, z = 0) => new ExtrudeGeometry(new Shape(points.map(([x, y]) => ({ x, y }))), { depth: width, bevelEnabled: false }).translate(0, 0, -width / 2 + z).rotateY(-Math.PI / 2);
  const parts = [
    [profile([[-2.2, 0.35], [2.2, 0.35], [2.25, 0.75], [1.15, 0.95], [-1.7, 1.0], [-2.25, 0.9]], 1.8), 0],
    [profile([[-1.65, 0.98], [1.1, 0.94], [0.35, 1.42], [-1.1, 1.45]], 1.55), 1],
    ...[-0.62, 0.62].flatMap((x) => [[new BoxGeometry(0.42, 0.13, 0.06).translate(x, 0.7, 2.24), 2], [new BoxGeometry(0.46, 0.13, 0.06).translate(x, 0.82, -2.26), 3]]),
    ...[-0.82, 0.82].flatMap((x) => [-1.4, 1.4].map((z) => [new CylinderGeometry(0.34, 0.34, 0.22, 12).rotateZ(Math.PI / 2).translate(x, 0.34, z), 4])),
    [new PlaneGeometry(4.4, 15).rotateX(-Math.PI / 2).translate(0, 0.06, 10.5), 5],
  ].map(([g, part]) => {
    const flat = g.index ? g.toNonIndexed() : g;
    flat.deleteAttribute('uv');
    return flat.setAttribute('part', new BufferAttribute(new Float32Array(flat.attributes.position.count).fill(part), 1));
  });
  const data = { aCar: [4, pack(list, (c) => c)], aTint: [3, pack(list, () => { const v = rnd(); return v < 0.18 ? [0.62, 0.36, 0.03] : v < 0.5 ? [0.03, 0.03, 0.035] : v < 0.75 ? [0.4, 0.41, 0.43] : [[0.25, 0.03, 0.03], [0.03, 0.06, 0.2]][v < 0.88 ? 0 : 1]; })] };
  const car = attribute('aCar', 'vec4'), kind = car.x, dir = car.w, local = positionGeometry;
  const g0 = layout.bridges[0], span = (g0.end - g0.mid) * 2;
  const place = Fn(() => {
    const along = local.z.mul(dir), across = local.x.mul(dir), t = clock.sub(car.z).add(2000);
    const zAvenue = select(dir.greaterThan(0), mod(t.mul(PITCH.z / BEAT), rows * PITCH.z).add(ORIGIN_Z - rows * PITCH.z), mod(t.mul(PITCH.z / BEAT), rows * PITCH.z).negate().add(ORIGIN_Z));
    const xStreet = mod(t.mul(PITCH.x / BEAT), cols * PITCH.x).sub(1000).mul(dir);
    const zBridge = mod(t.mul(16.6).mul(dir), span).add(2 * g0.mid - g0.end).add(along), d = abs(zBridge.sub(g0.mid));
    const deck = select(d.lessThan(345), float(41).sub(d.div(345).pow(2).mul(5)), max(float(36).sub(d.sub(345).mul((36 - GROUND) / 320)), GROUND + 0.02));
    const avenue = vec3(car.y.add(across), local.y.add(GROUND), zAvenue.add(along)), street = vec3(xStreet.add(along), local.y.add(GROUND), car.y.sub(across)), bridge = vec3(car.y.add(across), local.y.add(deck), zBridge);
    return select(kind.lessThan(0.5), avenue, select(kind.lessThan(1.5), street, bridge));
  });
  const n = varying(select(kind.sub(1).abs().lessThan(0.5), vec3(normalGeometry.z, normalGeometry.y, normalGeometry.x.negate()), normalGeometry).mul(vec3(dir, 1, dir))), part = varying(attribute('part', 'float'));
  const body = new MeshBasicNodeMaterial();
  body.positionNode = place();
  body.colorNode = Fn(() => {
    const p = positionWorld, is = (k) => step(abs(part.sub(k)), 0.4), albedo = mix(varying(attribute('aTint', 'vec3')), vec3(0.01), max(is(1), is(4)));
    const lights = vec3(1, 0.93, 0.8).mul(is(2)).mul(9).add(vec3(1, 0.035, 0.02).mul(is(3)).mul(5));
    return vec4(inHaze(shade(albedo, n, max(is(1), is(0).mul(0.7)), float(0.7)).add(albedo.mul(lampPool(p))).add(lights), p), 1);
  })();
  const beam = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  beam.blending = 2;
  beam.positionNode = place();
  const lp = varying(positionGeometry);
  beam.colorNode = vec4(vec3(1, 0.86, 0.66).mul(smoothstep(2.2, 0.2, abs(lp.x))).mul(smoothstep(18, 4, lp.z)).mul(smoothstep(2.5, 4.5, lp.z)).mul(0.16), 1);
  return [mesh(instanced(mergeGeometries(parts.slice(0, -1)), data), body), mesh(instanced(parts.at(-1), data), beam)];
}

/** Small craft and buoys on the river: dark sails against the glitter, as in the reference. */
function boats({ boats: list }) {
  const sail = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([0, 1.2, -1.6, 0, 1.2, 1.9, 0, 9, -0.9]), 3));
  sail.computeVertexNormals();
  const hull = new IcosahedronGeometry(1, 2).scale(1.1, 0.8, 3.6).translate(0, 0.35, 0);
  hull.deleteAttribute('uv');
  const shape = mergeGeometries([sail, hull, new BoxGeometry(0.1, 9, 0.1).toNonIndexed().translate(0, 4.6, -0.95).deleteAttribute('uv')]);
  const at = attribute('aAt', 'vec4'), material = new MeshBasicNodeMaterial({ side: DoubleSide });
  const heel = sin(clock.mul(0.9).add(at.x)).mul(0.09), g = positionGeometry.mul(at.z), tilted = vec3(g.x.add(g.y.mul(heel)), g.y.add(sin(clock.add(at.y)).mul(0.2)), g.z);
  material.positionNode = vec3(tilted.x.mul(cos(at.w)).add(tilted.z.mul(sin(at.w))).add(at.x), tilted.y, tilted.z.mul(cos(at.w)).sub(tilted.x.mul(sin(at.w))).add(at.y));
  material.colorNode = vec4(inHaze(vec3(0.006, 0.009, 0.018), positionWorld), 1);
  return mesh(instanced(shape, { aAt: [4, pack(list, (b) => [b.x, b.z, b.s, b.r])] }), material);
}

/** @returns {Group} the whole metropolis for a layout from `buildLayout()` */
export function buildCity(layout) {
  return new Group().add(buildings(layout), props(layout), tanks(layout), trees(layout), streets(layout), ...traffic(layout), boats(layout));
}
