/**
 * Draws the layout: buildings, roof pieces, streets, trees, the elevated railway, traffic and boats.
 *
 * Everything is instanced and placed in the vertex shader, so the whole metropolis is a few dozen draw
 * calls. Walls and windows are computed in `facade.js`, signs in `signs.js`.
 */
import {
  BoxGeometry, BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, IcosahedronGeometry, MeshBasicNodeMaterial, PlaneGeometry, Shape, SphereGeometry,
} from 'three/webgpu';
import {
  Fn, abs, atan, attribute, cos, dot, float, floor, fract, fwidth, hash, length, max, mix, mod, normalGeometry, normalize, positionGeometry, positionWorld, select, sin, smoothstep, step, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY, CURB, GROUND, ORIGIN_Z, PITCH, RAIL, SHORE, FAR_SHORE, random } from '../world/layout.js';
import { clock, inHaze, ink, lampPool, shade, sunlight } from './env.js';
import { WINDOW, facade } from './facade.js';
import { instanced, mesh, pack, unitBox } from './instancing.js';
import { buildSigns } from './signs.js';

function buildings({ masses }) {
  const drum = new CylinderGeometry(0.5, 0.5, 1, 48).translate(0.5, 0.5, 0.5);
  return [false, true].map((round) => {
    const list = masses.filter((m) => !!m.round === round), material = new MeshBasicNodeMaterial();
    material.positionNode = positionGeometry.mul(attribute('aSize', 'vec4').xyz).add(attribute('aMin', 'vec4').xyz);
    material.colorNode = facade(round);
    return mesh(instanced(round ? drum : unitBox, {
      aMin: [4, pack(list, (m) => [m.x0, m.y0, m.z0, m.seed])], aSize: [4, pack(list, (m) => [m.x1 - m.x0, m.y1 - m.y0, m.z1 - m.z0, m.style])],
      aCell: [3, pack(list, (m) => [m.bay, m.floor, m.lit])], aWin: [4, pack(list, (m) => WINDOW[m.style])], aWall: [3, pack(list, (m) => m.wall)], aTrim: [3, pack(list, (m) => m.trim)],
    }), material);
  });
}

const flat = (g) => { const out = g.index ? g.toNonIndexed() : g; out.computeVertexNormals(); return out; };
const poly = (points, faces) => flat(new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(points.flat()), 3)).setIndex(faces));
const bar = (a, b, r) => { const [dx, dy, dz] = b.map((v, i) => v - a[i]), len = Math.hypot(dx, dy, dz); return new BoxGeometry(r, len, r).rotateX(Math.atan2(Math.hypot(dx, dz), dy)).rotateY(Math.atan2(dx, dz)).translate(...a.map((v, i) => (v + b[i]) / 2)); };

/** Shapes for `solids`, all standing on the origin inside a unit cube; `w`, `h`, `d` stretch them. */
const SHAPES = {
  box: new BoxGeometry().translate(0, 0.5, 0),
  pole: new CylinderGeometry(0.5, 0.5, 1, 12).translate(0, 0.5, 0),
  disc: new CylinderGeometry(0.5, 0.5, 1, 48).translate(0, 0.5, 0),
  ball: new IcosahedronGeometry(0.5, 2),
  dome: flat(new SphereGeometry(0.5, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 2, 1)),
  pyramid: flat(new ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0)),
  spire: flat(mergeGeometries([new CylinderGeometry(0.3, 0.5, 0.3, 8).translate(0, 0.15, 0), new ConeGeometry(0.27, 0.72, 8).translate(0, 0.64, 0)])),
  prism: poly([[-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 0, 0.5], [-0.5, 0, 0.5], [-0.5, 1, 0], [0.5, 1, 0]], [3, 2, 5, 3, 5, 4, 1, 0, 4, 1, 4, 5, 0, 3, 4, 2, 1, 5]),
  hip: poly([[-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 0, 0.5], [-0.5, 0, 0.5], [-0.34, 1, -0.34], [0.34, 1, -0.34], [0.34, 1, 0.34], [-0.34, 1, 0.34]], [3, 2, 6, 3, 6, 7, 1, 0, 4, 1, 4, 5, 0, 3, 7, 0, 7, 4, 2, 1, 5, 2, 5, 6, 7, 6, 5, 7, 5, 4]),
  wedge: poly([[-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 0, 0.5], [-0.5, 0, 0.5], [0.5, 1, -0.5], [0.5, 1, 0.5]], [3, 2, 5, 1, 0, 4, 2, 1, 4, 2, 4, 5, 0, 3, 5, 0, 5, 4]),
  truss: flat(mergeGeometries([[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([a, b], i, all) => { const [c, d] = all[(i + 1) % 4]; return [bar([a * 0.45, 0, b * 0.45], [a * 0.45, 1, b * 0.45], 0.1), bar([a * 0.45, 0, b * 0.45], [c * 0.45, 1, d * 0.45], 0.06), bar([a * 0.45, 0, b * 0.45], [c * 0.45, 0, d * 0.45], 0.06)]; }))),
  ladder: flat(mergeGeometries([bar([-0.4, 0, -0.45], [-0.4, 1, 0.45], 0.06), bar([0.4, 0, -0.45], [0.4, 1, 0.45], 0.06)])),
};

function pieces({ solids, trims, rails }) {
  const list = [...solids, ...trims.map((t) => ({ shape: 'box', x: (t.x0 + t.x1) / 2, y: t.y0, z: (t.z0 + t.z1) / 2, w: t.x1 - t.x0, h: t.y1 - t.y0, d: t.z1 - t.z0, color: t.color, glow: t.glow }))];
  const iron = [0.09, 0.07, 0.22], box = (x, y, z, w, h, d, color = iron) => list.push({ shape: 'box', x, y, z, w, h, d, color, glow: 0 });
  for (const x of rails) {
    for (const s of [-1, 1]) box(x, GROUND, RAIL.z + s * 3.6, 0.8, RAIL.y - 1.4 - GROUND, 0.8);
    box(x, RAIL.y - 2.2, RAIL.z, 0.9, 0.8, 9.2);
  }
  for (let x = CITY.x0; x < CITY.x1; x += 20) for (const s of [-1, 1]) { box(x + 10, RAIL.y - 1.4, RAIL.z + s * 4.3, 20, 1.5, 0.4); box(x + 10, RAIL.y + 0.02, RAIL.z + s * 2.6, 20, 0.16, 0.16, [0.5, 0.42, 0.6]); box(x + 10, RAIL.y + 0.02, RAIL.z + s * 1.2, 20, 0.16, 0.16, [0.5, 0.42, 0.6]); }
  for (let x = CITY.x0; x < CITY.x1; x += 1.4) box(x, RAIL.y - 0.3, RAIL.z, 0.5, 0.3, 8.4, [0.2, 0.11, 0.2]);
  const at = attribute('aAt', 'vec4'), dim = attribute('aDim', 'vec4'), lying = step(0.5, dim.w).mul(step(dim.w, 1.5)), flip = step(1.5, dim.w).mul(-2).add(1), g = positionGeometry.mul(vec3(flip, 1, flip)).mul(dim.xyz), nrm = normalGeometry.mul(vec3(flip, 1, flip)).div(dim.xyz);
  const place = mix(g, vec3(g.y.sub(dim.y.mul(0.5)), g.x, g.z), lying).add(at.xyz), q = varying(positionGeometry), metres = varying(dim.xyz);
  const normal = varying(mix(nrm, vec3(nrm.y, nrm.x, nrm.z), lying)), tint = varying(attribute('aTint', 'vec3')), glow = varying(at.w);
  /** Seams, ribs and slates drawn on a roof of the given shape: a factor for its colour. */
  const relief = (shape) => {
    const line = (v, half) => { const w = fwidth(v).max(1e-4); return smoothstep(half.add(w), half, abs(fract(v).sub(0.5)).sub(0.5).abs()).mul(smoothstep(0.6, 0.2, w)); }, k = (v) => float(v);
    const rise = q.y.mul(metres.y), row = (step, half) => line(rise.div(step), k(half));
    if (shape === 'dome') { const ribs = line(atan(q.z, q.x).div(Math.PI * 2).mul(20), k(0.07)), hoops = line(q.y.mul(5), k(0.045)), lit = step(abs(q.y.sub(0.3)), 0.07).mul(step(abs(fract(atan(q.z, q.x).div(Math.PI * 2).mul(10)).sub(0.5)), 0.16)); return mix(vec3(1), vec3(0.38, 0.42, 0.62), max(ribs, hoops)).add(vec3(5, 2.6, 1.2).mul(lit)); }
    if (shape === 'disc') { const r = length(q.xz).mul(metres.x), up = step(0.5, normal.y); return mix(vec3(1), vec3(0.5, 0.45, 0.68), max(line(atan(q.z, q.x).div(Math.PI * 2).mul(24), k(0.03)), line(r.div(2.6), k(0.04))).mul(up)); }
    if (['pyramid', 'hip', 'prism', 'spire', 'wedge'].includes(shape)) { const along = select(abs(normal.x).greaterThan(abs(normal.z)), q.z.mul(metres.z), q.x.mul(metres.x)); return mix(vec3(1), vec3(0.45, 0.42, 0.66), max(line(along.div(1.5), k(0.06)), row(2.4, 0.045).mul(0.8))); }
    return vec3(1);
  };
  const paint = (shape) => Fn(() => {
    const p = positionWorld, n = normalize(normal);
    return vec4(inHaze(shade(tint.mul(relief(shape)), n, p, sunlight(p, n)).add(tint.mul(glow)), p), 1);
  })();
  return Object.entries(SHAPES).map(([shape, geometry]) => {
    const own = list.filter((s) => s.shape === shape), material = new MeshBasicNodeMaterial({ side: DoubleSide });
    Object.assign(material, { positionNode: place, colorNode: paint(shape) });
    return mesh(instanced(geometry, { aAt: [4, pack(own, (s) => [s.x, s.y, s.z, s.glow])], aDim: [4, pack(own, (s) => [s.w, s.h, s.d, s.axis === 'x' ? 1 : s.flip ? 2 : 0])], aTint: [3, pack(own, (s) => s.color)] }), material);
  });
}

function tanks({ tanks: list }) {
  const legs = [-1, 1].flatMap((x) => [-1, 1].map((z) => new BoxGeometry(0.2, 2.6, 0.2).translate(x * 1.1, 1.3, z * 1.1)));
  const shape = mergeGeometries([new CylinderGeometry(1.8, 1.8, 3.2, 20).translate(0, 4.1, 0), new ConeGeometry(2.1, 1.4, 20).translate(0, 6.35, 0), ...legs, ...[-1, 1].map((s) => bar([-1.1, 0.2, s * 1.1], [1.1, 2.4, s * 1.1], 0.1))]);
  const material = new MeshBasicNodeMaterial(), at = attribute('aAt', 'vec4');
  material.positionNode = positionGeometry.mul(at.w).add(at.xyz);
  material.colorNode = Fn(() => {
    const g = varying(positionGeometry), n = normalize(varying(normalGeometry)), p = positionWorld, planks = step(0.14, fract(g.x.div(max(abs(g.z), 0.3)).mul(4))).mul(0.3).add(0.7), hoop = step(abs(fract(g.y.sub(2.5).div(1.05)).sub(0.5)), 0.05).mul(step(g.y, 5.6)).mul(step(2.5, g.y));
    return vec4(inHaze(shade(mix(mix(ink(0xa85a3a).mul(planks), ink(0x3a2450), hoop), ink(0x4a7f9c), step(5.72, g.y)), n, p, sunlight(p, n)), p), 1);
  })();
  return mesh(instanced(shape, { aAt: [4, pack(list, (t) => [t.x, t.y, t.z, t.s])] }), material);
}

/** Autumn trees: a branching trunk and clumps of big painted leaves, lit as round masses. */
function trees({ trees: list }) {
  const rnd = random(5), leaves = [], clumps = Array.from({ length: 9 }, (_, i) => { const a = i * 2.4, r = i ? 1.35 : 0; return [Math.cos(a) * r, 4.9 + (i % 3) * 0.75, Math.sin(a) * r, 1.05 + rnd() * 0.35]; });
  for (const [cx, cy, cz, cr] of clumps) for (let i = 0; i < 34; i++) {
    const a = rnd() * 6.283, h = rnd() * 2 - 1, k = Math.sqrt(1 - h * h), n = [Math.cos(a) * k, h, Math.sin(a) * k], s = 0.4 + rnd() * 0.42;
    const g = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([-0.5, 0, 0, 0, -0.32, 0, 0.55, 0.06, 0, -0.5, 0, 0, 0.55, 0.06, 0, 0.02, 0.38, 0]), 3)).scale(s, s, s).rotateX(rnd() * 6).rotateY(rnd() * 6).translate(cx + n[0] * cr, cy + n[1] * cr, cz + n[2] * cr);
    leaves.push(g.setAttribute('normal', new BufferAttribute(new Float32Array(Array.from({ length: 6 }, () => [n[0] * 0.7 + cx * 0.35, n[1] * 0.7 + (cy - 5.4) * 0.35, n[2] * 0.7 + cz * 0.35]).flat()), 3)));
  }
  const plain = (g) => { const out = g.toNonIndexed(); out.deleteAttribute('uv'); return out; }, wood = [plain(new CylinderGeometry(0.1, 0.2, 4.4, 7).translate(0, 2.2, 0))];
  for (let i = 0; i < 5; i++) wood.push(plain(new CylinderGeometry(0.04, 0.08, 2.4, 5).translate(0, 1.2, 0).rotateZ(0.65).rotateY(i * 1.26).translate(0, 2.9 + i * 0.25, 0)));
  const tag = (g, v) => g.setAttribute('part', new BufferAttribute(new Float32Array(g.attributes.position.count).fill(v), 1));
  const shape = mergeGeometries([...wood.map((g) => tag(g, 0)), ...leaves.map((g, i) => tag(g, 1 + (i % 17) / 20))]);
  const material = new MeshBasicNodeMaterial({ side: DoubleSide }), at = attribute('aAt', 'vec4'), part = varying(attribute('part', 'float')), hue = varying(fract(at.w));
  const g = positionGeometry, sway = sin(clock.mul(1.7).add(at.x).add(g.y)).mul(0.04).mul(max(g.y.sub(2), 0));
  material.positionNode = g.add(vec3(sway, 0, sway.mul(0.6))).mul(floor(at.w).div(100)).add(vec3(at.x, GROUND + CURB, at.z));
  material.colorNode = Fn(() => {
    const p = positionWorld, leaf = step(0.5, part), k = fract(part), n = normalize(varying(normalGeometry));
    const paint = select(hue.lessThan(0.42), mix(ink(0xff7a1c), ink(0xffb52a), k), select(hue.lessThan(0.75), mix(ink(0xe8322c), ink(0xff6a3a), k), mix(ink(0xf0a81e), ink(0xffd84a), k)));
    const albedo = mix(ink(0x5a3148), paint, leaf), body = shade(albedo, n, p, sunlight(p, vec3(0, 1, 0)).mul(smoothstep(-0.25, 0.1, dot(n, vec3(0.45, 0.5, 0.74)))));
    return vec4(inHaze(body.add(albedo.mul(leaf).mul(lampPool(p).mul(0.4).add(0.16))), p), 1);
  })();
  return mesh(instanced(shape, { aAt: [4, pack(list, (t) => [t.x, 0, t.z, Math.round(t.s * 100) + t.hue * 0.99])] }), material);
}

/** Asphalt with markings and raised pavements; the quay walls are the sides of the same boxes. */
function streets(layout) {
  const list = [[-3000, -12, -3300, 3000, GROUND, SHORE, 0], [-3000, -12, FAR_SHORE, 3000, GROUND, 3000, 0], ...layout.blocks.map((b) => [b.x0, GROUND, b.z0, b.x1, GROUND + CURB, b.z1, 1])];
  const g = instanced(unitBox, { aMin: [4, pack(list, (b) => [b[0], b[1], b[2], b[6]])], aSize: [3, pack(list, (b) => [b[3] - b[0], b[4] - b[1], b[5] - b[2]])] });
  const material = new MeshBasicNodeMaterial(), paved = varying(attribute('aMin', 'vec4').w);
  material.positionNode = positionGeometry.mul(attribute('aSize', 'vec3')).add(attribute('aMin', 'vec4').xyz);
  material.colorNode = Fn(() => {
    const p = positionWorld, n = varying(normalGeometry), up = step(0.5, n.y);
    const x = mod(p.x.add(50), 100).sub(50), z = mod(p.z.sub(64 - 40), 80).sub(40), ax = abs(x), az = abs(z), w = fwidth(p.xz).add(0.02);
    const line = (d, half, e) => smoothstep(half + 0.04, half - 0.02, d).mul(smoothstep(0.9, 0.15, e));
    const avenue = step(ax, 8).mul(step(6, az)), cross = step(az, 6).mul(step(8, ax));
    const zebra = max(step(ax, 7.4).mul(line(abs(az.sub(8.8)), 1.7, w.y)).mul(step(0.45, fract(p.x.div(1.2)))), step(az, 5.4).mul(line(abs(ax.sub(10.8)), 1.7, w.x)).mul(step(0.45, fract(p.z.div(1.2)))));
    const paint = max(max(avenue.mul(max(line(abs(ax.sub(0.2)), 0.09, w.x), line(abs(ax.sub(3.9)), 0.09, w.x).mul(step(0.55, fract(p.z.div(7)))))), cross.mul(line(az, 0.1, w.y))), zebra);
    const slab = max(step(fract(p.x.div(1.5)), 0.04), step(fract(p.z.div(1.5)), 0.04)).mul(smoothstep(0.3, 0.05, w.x)).mul(-0.2).add(1);
    const patch = step(0.86, hash(dot(floor(vec2(p.x.div(4), p.z.div(9))), vec2(3.1, 77.7)))).mul(0.18), road = ink(0x4a4f8c).mul(float(1).sub(patch));
    const albedo = mix(mix(road, ink(0xf0e4f4), paint.mul(0.9)), ink(0x9a86b4).mul(slab), paved).mul(mix(float(0.6), 1, up)), lit = sunlight(p, n);
    return vec4(inHaze(shade(albedo, n, p, lit).add(albedo.mul(lampPool(p))), p), 1);
  })();
  return mesh(g, material);
}

/** Seconds a green wave needs per block, both ways: avenue and cross traffic use opposite halves of it. */
const BEAT = 7.5;

/** Cars; phases are chosen so that crossing streams never meet at an intersection. */
function traffic(layout) {
  const rnd = random(11), cars = [], rows = 17, cols = 20;
  const slot = (k, i) => (k + [0.04, 0.32][i] + rnd() * 0.1) * BEAT;
  for (let a = 1 - cols / 2; a < cols / 2; a++) if (a !== 6) for (const dir of [-1, 1]) for (const lane of [2, 5.7]) for (let k = 0; k < rows; k++) for (let i = 0; i < 2; i++) if (rnd() < 0.86) cars.push([0, a * PITCH.x - dir * lane, slot(k, i), dir]);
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
  const data = { aCar: [4, pack(list, (c) => c)], aTint: [3, pack(list, () => { const v = rnd(); return v < 0.34 ? [0.95, 0.52, 0.03] : v < 0.5 ? [0.05, 0.05, 0.16] : v < 0.7 ? [0.6, 0.55, 0.72] : v < 0.86 ? [0.62, 0.05, 0.09] : [0.05, 0.3, 0.55]; })] };
  const car = attribute('aCar', 'vec4'), kind = car.x, dir = car.w, local = positionGeometry;
  const g0 = layout.bridges[0], span = (g0.end - g0.mid) * 2;
  const place = Fn(() => {
    const along = local.z.mul(dir), across = local.x.mul(dir), t = clock.sub(car.z).add(2000);
    const zAvenue = select(dir.greaterThan(0), mod(t.mul(PITCH.z / BEAT), rows * PITCH.z).add(ORIGIN_Z - rows * PITCH.z), mod(t.mul(PITCH.z / BEAT), rows * PITCH.z).negate().add(ORIGIN_Z));
    const xStreet = mod(t.mul(PITCH.x / BEAT), cols * PITCH.x).sub(1000).mul(dir);
    const zBridge = mod(t.mul(16.6).mul(dir), span).add(2 * g0.mid - g0.end).add(along), d = abs(zBridge.sub(g0.mid));
    const deck = select(d.lessThan(345), float(41).sub(d.div(345).pow(2).mul(5)), max(float(36).sub(d.sub(345).mul((36 - GROUND) / 320)), GROUND + 0.02));
    // The bridge ramp covers the start of the middle avenue; cars there wait underground.
    const ramp = step(abs(car.y), 10).mul(step(2 * g0.mid - g0.end - 12, zAvenue));
    const avenue = vec3(car.y.add(across), local.y.add(GROUND).sub(ramp.mul(40)), zAvenue.add(along)), street = vec3(xStreet.add(along), local.y.add(GROUND), car.y.sub(across)), bridge = vec3(car.y.add(across), local.y.add(deck), zBridge);
    return select(kind.lessThan(0.5), avenue, select(kind.lessThan(1.5), street, bridge));
  });
  const n = varying(select(kind.sub(1).abs().lessThan(0.5), vec3(normalGeometry.z, normalGeometry.y, normalGeometry.x.negate()), normalGeometry).mul(vec3(dir, 1, dir))), part = varying(attribute('part', 'float'));
  const body = new MeshBasicNodeMaterial();
  body.positionNode = place();
  body.colorNode = Fn(() => {
    const p = positionWorld, is = (k) => step(abs(part.sub(k)), 0.4), albedo = mix(varying(attribute('aTint', 'vec3')), mix(ink(0x24306c), ink(0x120e24), is(4)), max(is(1), is(4)));
    const lights = ink(0xfff0c8, 5).mul(is(2)).add(ink(0xff2a48, 3.6).mul(is(3)));
    return vec4(inHaze(shade(albedo, n, p, sunlight(p, n)).add(albedo.mul(0.12)).add(ink(0x9ab0ff).mul(is(1)).mul(0.16)).add(lights), p), 1);
  })();
  const beam = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  beam.blending = 2;
  beam.positionNode = place();
  const lp = varying(positionGeometry);
  beam.colorNode = vec4(ink(0xffd8a0).mul(smoothstep(2.2, 0.2, abs(lp.x))).mul(smoothstep(18, 4, lp.z)).mul(smoothstep(2.5, 4.5, lp.z)).mul(0.2), 1);
  return [mesh(instanced(mergeGeometries(parts.slice(0, -1)), data), body), mesh(instanced(parts.at(-1), data), beam)];
}

/** Commuter trains on the viaduct, running both ways. */
function trains() {
  const list = [-1, 1].flatMap((dir) => [0, 1].flatMap((k) => Array.from({ length: 6 }, (_, i) => [dir, k * 1000 + i * 17.4, i === 0 ? 1 : i === 5 ? 2 : 0]))), material = new MeshBasicNodeMaterial(), at = attribute('aAt', 'vec3');
  const span = CITY.x1 - CITY.x0, x = mod(at.y.negate().add(clock.mul(24)), span).add(CITY.x0).mul(at.x), g = positionGeometry.sub(vec3(0.5, 0, 0.5)).mul(vec3(17, 3.3, 2.7));
  material.positionNode = vec3(x.add(g.x.mul(at.x)), g.y.add(RAIL.y + 0.5), g.z.add(at.x.mul(1.9)).add(RAIL.z));
  const local = varying(positionGeometry), dir = varying(at.x), end = varying(at.z);
  material.colorNode = Fn(() => {
    const p = positionWorld, n = varying(normalGeometry.mul(vec3(at.x, 1, 1))), v = local.y.mul(3.3), u = local.x.mul(17), side = step(0.5, abs(n.z)), window = step(1.4, v).mul(step(v, 2.5)).mul(step(0.18, fract(u.div(1.9)))).mul(side), stripe = step(abs(v.sub(0.95)), 0.16).mul(step(abs(n.y), 0.5));
    const body = shade(mix(ink(0xc9c4e8), ink(0xff5a3c), stripe), n, p, sunlight(p, n)), front = step(0.5, abs(n.x)), nose = front.mul(select(n.x.mul(dir).greaterThan(0), end.sub(1).abs().lessThan(0.5), end.sub(2).abs().lessThan(0.5)).select(1, 0));
    const lamp = nose.mul(step(abs(abs(local.z.sub(0.5)).sub(0.32)), 0.08)).mul(step(abs(v.sub(0.6)), 0.2)).mul(select(n.x.mul(dir).greaterThan(0), ink(0xfff0c0, 8), ink(0xff2a40, 5)));
    return vec4(inHaze(mix(body, ink(0xffcf7a, 1.5), window).add(lamp), p), 1);
  })();
  return mesh(instanced(unitBox, { aAt: [3, pack(list, (c) => c)] }), material);
}

/** Sailing ships and barges on the river. */
function boats({ boats: list }) {
  const colored = (g, part) => { const out = g.index ? g.toNonIndexed() : g; out.deleteAttribute('uv'); out.computeVertexNormals(); return out.setAttribute('part', new BufferAttribute(new Float32Array(out.attributes.position.count).fill(part), 1)); };
  const hull = (l, w, h) => new ExtrudeGeometry(new Shape([[-w, l * 0.35], [0, l * 0.5], [w, l * 0.35], [w * 0.85, -l * 0.5], [-w * 0.85, -l * 0.5]].map(([x, y]) => ({ x, y }))), { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2).scale(1, 1, -1);
  const sail = (z, y0, w, h) => new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([-w / 2, y0, z, w / 2, y0, z, w * 0.42, y0 + h, z + 0.5, -w / 2, y0, z, w * 0.42, y0 + h, z + 0.5, -w * 0.42, y0 + h, z + 0.5]), 3));
  const ship = [colored(hull(26, 3.2, 2.8), 0), ...[-7, 1, 8].flatMap((z, i) => [colored(new BoxGeometry(0.35, 21 - i, 0.35).translate(0, 11, z), 0), colored(sail(z + 0.3, 5, 9, 5.5), 1), colored(sail(z + 0.3, 11, 7.4, 4.6), 1), colored(sail(z + 0.3, 16, 5.2, 3), 1)])];
  const barge = [colored(hull(22, 3.4, 1.8), 2), colored(new BoxGeometry(4, 2.6, 5).translate(0, 3, -6), 1), colored(new BoxGeometry(2.8, 1.8, 3).translate(0, 5.2, -6), 1), colored(new CylinderGeometry(0.5, 0.6, 2, 10).translate(0, 7, -7), 2)];
  return [ship, barge].map((parts, kind) => {
    const at = attribute('aAt', 'vec4'), material = new MeshBasicNodeMaterial({ side: DoubleSide }), heel = sin(clock.mul(0.9).add(at.x)).mul(0.05), g = positionGeometry.mul(at.z), tilted = vec3(g.x.add(g.y.mul(heel)), g.y.add(sin(clock.add(at.y)).mul(0.2)).sub(0.4), g.z);
    const spin = (v) => vec3(v.x.mul(cos(at.w)).add(v.z.mul(sin(at.w))), v.y, v.z.mul(cos(at.w)).sub(v.x.mul(sin(at.w)))), part = varying(attribute('part', 'float')), normal = varying(spin(normalGeometry));
    material.positionNode = spin(tilted).add(vec3(at.x, 0, at.y));
    material.colorNode = Fn(() => {
      const p = positionWorld, n = normalize(normal), albedo = select(part.lessThan(0.5), ink(0x5c2f4a), select(part.lessThan(1.5), ink(0xf6e2d4), ink(0xb0405c)));
      return vec4(inHaze(shade(albedo, n, p, sunlight(p, n).max(step(0.5, part).mul(step(part, 1.5)).mul(0.45))), p), 1);
    })();
    return mesh(instanced(mergeGeometries(parts), { aAt: [4, pack(list.filter((b) => b.kind === kind), (b) => [b.x, b.z, b.s, b.r])] }), material);
  });
}

/** @returns {{group: Group, casters: import('three').Mesh[]}} the metropolis and the parts of it that throw shadows */
export function buildCity(layout) {
  const casters = [...buildings(layout), ...pieces(layout), tanks(layout), trees(layout)];
  return { group: new Group().add(...casters, streets(layout), buildSigns(layout.signs), ...traffic(layout), trains(), ...boats(layout)), casters };
}
