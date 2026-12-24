/**
 * Suspension bridges: stone or steel towers, main cables, hangers, stiffening trusses and deck.
 * Shapes follow the `Bridge` profile from the layout, the same one the colliders use.
 */
import {
  BoxGeometry, CatmullRomCurve3, ExtrudeGeometry, Group, InstancedMesh, Matrix4, MeshBasicNodeMaterial, Path, Quaternion, Shape, TubeGeometry, Vector3,
} from 'three/webgpu';
import { Fn, abs, floor, fract, fwidth, max, mix, normalWorld, positionWorld, select, smoothstep, step, vec2, vec3, vec4 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FAR_SHORE, GROUND, SHORE } from '../world/layout.js';
import { inHaze, ink, shade, sunlight } from './env.js';
import { mesh } from './instancing.js';

const UP = new Vector3(0, 1, 0);
/** Length of one stiffening-truss panel. */
const PANEL = 7.5;

/** Comic surface of one paint, varied by `pattern(p, n)`. */
function surface(pattern) {
  const material = new MeshBasicNodeMaterial();
  material.colorNode = Fn(() => {
    const p = positionWorld, n = normalWorld;
    return vec4(inHaze(shade(pattern(p, n), n, p, sunlight(p, n)), p), 1);
  })();
  return material;
}

/** Collects straight members and draws them as one instanced box. */
class Beams {
  #list = [];
  add(a, b, w, h = w) { this.#list.push([new Vector3(...a), new Vector3(...b), w, h]); }
  build(material) {
    const out = new InstancedMesh(new BoxGeometry(), material, this.#list.length), q = new Quaternion(), t = new Matrix4(), z = new Vector3(0, 0, 1);
    this.#list.forEach(([a, b, w, h], i) => {
      const dir = b.clone().sub(a), len = dir.length();
      if (Math.abs(dir.y / len) > 0.999) q.setFromUnitVectors(z, dir.divideScalar(len));
      else { t.lookAt(b, a, UP); q.setFromRotationMatrix(t); }
      out.setMatrixAt(i, t.compose(a.clone().add(b).multiplyScalar(0.5), q, new Vector3(w, h, len)));
    });
    out.frustumCulled = false;
    return out;
  }
}

const steel = (tone) => surface(() => tone);

/** Coursed granite with light joints. */
const masonry = () => surface((p, n) => {
  const u = select(abs(n.x).greaterThan(0.6), p.z, p.x), w = fwidth(p.y).add(fwidth(u)), row = floor(p.y.div(1.5)), q = vec2(u.div(3.2).add(row.mul(0.5)), p.y.div(1.5));
  const joint = max(step(fract(q.x), 0.04), step(fract(q.y), 0.08)).mul(smoothstep(0.6, 0.1, w));
  const odd = fract(floor(q.x).mul(0.37).add(row.mul(0.61))).mul(0.24).add(0.86);
  return mix(ink(0xc89a86).mul(odd), ink(0x7a4f72), joint.mul(0.6));
});

/** Granite tower with two pointed arches, cornice and pier. */
function tower(g) {
  const shape = new Shape([[-17.5, 0], [17.5, 0], [17, g.top - 4], [-17, g.top - 4]].map(([x, y]) => new Vector3(x, y)));
  const low = g.deck(g.towers[0]) - 1.3;
  for (const c of [-7.7, 7.7]) {
    const hole = new Path().moveTo(c - 4.7, low).lineTo(c - 4.7, 66).bezierCurveTo(c - 4.7, 74, c - 2.6, 80, c, 84).bezierCurveTo(c + 2.6, 80, c + 4.7, 74, c + 4.7, 66).lineTo(c + 4.7, low);
    hole.closePath();
    shape.holes.push(hole);
  }
  const body = new ExtrudeGeometry(shape, { depth: 13, bevelEnabled: true, bevelSize: 0.5, bevelThickness: 0.5, bevelSegments: 1, curveSegments: 10 }).translate(0, 0, -6.5);
  const box = (w, h, d, y, x = 0) => new BoxGeometry(w, h, d).toNonIndexed().translate(x, y, 0);
  const extras = [
    box(38, 18, 18, -3), box(37.2, 1.4, 16.4, g.top - 3.3), box(36, 1.2, 15.4, g.top - 5), box(37.2, 2.6, 16, g.top - 1.3), box(35.5, 0.8, 14.8, 64), box(36, 1.6, 15, low - 0.6),
    ...[-15, 0, 15].map((x) => box(3.4, g.top - 4, 15.4, (g.top - 4) / 2, x)),
  ];
  return mergeGeometries([body, ...extras]);
}

const cableCurve = (g, c, y = 0) => new CatmullRomCurve3(Array.from({ length: 93 }, (_, i) => { const z = SHORE + (i / 92) * (FAR_SHORE - SHORE); return new Vector3(g.x + c, g.cable(z) + y, z); }));

function deck(g) {
  const start = 2 * g.mid - g.end, parts = [];
  for (let z = start; z < g.end; z += 5) {
    const a = g.deck(z), b = g.deck(z + 5), river = z >= SHORE && z < FAR_SHORE, box = new BoxGeometry(g.half * 2, 1.2, 5.01).translate(0, -0.6, 2.5), pos = box.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) + (pos.getZ(i) > 2.5 ? b : a));
    parts.push(box.translate(g.x, 0, z));
    if (!river) for (const s of [-1, 1]) {
      const wall = new BoxGeometry(0.5, 1, 5.01).translate(g.x + s * (g.half - 0.2), 0.5, z + 2.5), q = wall.attributes.position;
      for (let i = 0; i < q.count; i++) q.setY(i, q.getY(i) + (q.getZ(i) > z + 2.5 ? b : a));
      parts.push(wall);
      // Approach piers.
      if (a > GROUND + 6 && Math.round((z - start) / 5) % 6 === 0) parts.push(new BoxGeometry(3, a - GROUND, 2.4).translate(g.x + s * 8, (a + GROUND) / 2 - 0.6, z));
    }
  }
  const material = surface((p, n) => {
    const x = abs(p.x.sub(g.x)), w = fwidth(p.x).add(0.02), line = (c) => smoothstep(w.add(0.08), 0.05, abs(x.sub(c)));
    const paint = max(max(line(2.4), line(12.3)), max(line(5.9), line(9.25)).mul(step(0.5, fract(p.z.div(8)))));
    return mix(ink(0x7a5a78), mix(mix(ink(0x4a4a86), ink(0xb08a90), step(x, 1.9)), ink(0xf6ead8), paint), step(0.7, n.y));
  });
  return mesh(mergeGeometries(parts), material);
}

/** @returns {Group} */
export function buildBridge(g) {
  const group = new Group(), beams = new Beams(), { x, half } = g;
  const rail = steel(g.stone ? ink(0xa87a78) : ink(0xe0503c));
  for (let z = SHORE; z < FAR_SHORE; z += PANEL) {
    const a = g.deck(z), b = g.deck(z + PANEL);
    for (const s of [-1, 1]) {
      const X = x + s * half;
      beams.add([X, a + 2.1, z], [X, b + 2.1, z + PANEL], 0.55, 0.4);
      beams.add([X, a - 4.4, z], [X, b - 4.4, z + PANEL], 0.65, 0.55);
      beams.add([X, a - 1, z], [X, b - 1, z + PANEL], 0.4, 0.3);
      beams.add([X, a - 4.4, z], [X, a + 2.1, z], 0.38);
      beams.add([X, a - 4.4, z], [X, b + 2.1, z + PANEL], 0.24, 0.32);
      beams.add([X, a + 2.1, z], [X, b - 4.4, z + PANEL], 0.24, 0.32);
    }
    beams.add([x - half - 1.2, a - 1.9, z], [x + half + 1.2, a - 1.9, z], 0.45, 1.3);
    beams.add([x - half, a - 4.4, z], [x + half, a - 4.4, z], 0.35, 0.45);
    beams.add([x - half, a - 4.4, z], [x + half, b - 4.4, z + PANEL], 0.2);
    // Hangers: verticals plus, on the stone bridge, the inclined stays that give it its web.
    for (const c of g.cables) {
      const y = g.cable(z), foot = a + 0.2;
      if (y > foot + 1.5) beams.add([x + c, foot, z], [x + c, y, z], 0.09);
    }
  }
  for (const s of [-7.5, 0, 7.5]) for (let z = SHORE; z < FAR_SHORE; z += PANEL * 2) beams.add([x + s, g.deck(z) - 1.6, z], [x + s, g.deck(z + PANEL * 2) - 1.6, z + PANEL * 2], 0.4, 0.9);
  if (g.stone) for (const t of g.towers) for (const dir of [-1, 1]) for (let i = 1; i < 9; i++) for (const c of [g.cables[0], g.cables.at(-1)]) {
    const z = t + dir * i * PANEL * 2;
    beams.add([x + c, g.deck(z) + 1.8, z], [x + c * 0.985, g.top - 6, t + dir * 6.5], 0.07);
  }
  for (const c of g.cables) group.add(mesh(new TubeGeometry(cableCurve(g, c), 260, 0.36, 8), rail));
  if (g.stone) {
    const t = tower(g), material = masonry();
    for (const z of g.towers) { const m = mesh(t, material); m.position.set(x, 0, z); m.updateMatrixWorld(); group.add(m); }
  } else for (const z of g.towers) {
    for (const s of [-1, 1]) for (const [dx, dz] of [[-1.2, -1.8], [1.2, -1.8], [-1.2, 1.8], [1.2, 1.8]]) beams.add([x + s * 14.2 + dx, -6, z + dz], [x + s * 14.2 + dx, g.top, z + dz], 1, 1);
    for (const s of [-1, 1]) for (let y = 6; y < g.top - 6; y += 5) for (const dz of [-1.8, 1.8]) beams.add([x + s * 14.2 - 1.2, y, z + dz], [x + s * 14.2 + 1.2, y + 5, z + dz], 0.3);
    for (const [y0, y1] of [[44, 63], [65, 83], [6, 27]]) for (const s of [-1, 1]) beams.add([x - 13 * s, y0, z], [x + 13 * s, y1, z], 0.9);
    for (const y of [26, 62, 82, g.top - 4]) beams.add([x - 14, y + 1.75, z], [x + 14, y + 1.75, z], 2.6, 3.5);
    beams.add([x - 17, -4, z], [x + 17, -4, z], 14, 18);
  }
  group.add(beams.build(rail), deck(g));
  return group;
}
