/**
 * Suspension bridges: stone or steel towers, main cables, hangers, stiffening trusses, deck and lamps.
 * Shapes follow the `Bridge` profile from the layout, the same one the colliders use.
 */
import {
  BoxGeometry, CatmullRomCurve3, ExtrudeGeometry, Group, InstancedMesh, Matrix4, MeshBasicNodeMaterial, Path, Quaternion, Shape, TubeGeometry, Vector3,
} from 'three/webgpu';
import {
  Fn, abs, cross, exp, float, fract, fwidth, max, mix, mod, normalWorld, normalize, positionWorld, smoothstep, step, texture, vec3, vec4,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FAR_SHORE, GROUND, SHORE } from '../world/layout.js';
import { inHaze, load, shade } from './env.js';
import { mesh } from './city.js';

const UP = new Vector3(0, 1, 0);
const stone = load('stone'), stoneN = load('stone_n', false), asphalt = load('asphalt');
/** Lamp spacing along the main cables and truss lights along the deck. */
const LAMPS = 12.5, PANEL = 7.5;

/** Lamp colours: [cable lamps, truss lights]. */
const LIGHT = { warm: [[1, 0.8, 0.56], [1, 0.5, 0.16]], blue: [[0.12, 0.42, 1], [1, 0.45, 0.14]] };

/** World positions and colours of every bridge lamp, for `glints.js`. */
export function bridgeLamps(g) {
  const [cable, truss] = LIGHT[g.lamp], out = [];
  for (const c of [g.cables[0], g.cables.at(-1)]) for (let z = SHORE + 6; z < FAR_SHORE; z += LAMPS) out.push({ p: [g.x + c, g.cable(z) + 0.75, z], color: cable, size: 1, streak: 1 });
  for (const s of [-1, 1]) for (let z = SHORE + PANEL * 1.5; z < FAR_SHORE; z += PANEL * 2) out.push({ p: [g.x + s * g.half, g.deck(z) - 1.2, z], color: truss, size: 0.34, streak: 0.25 });
  return out;
}

/** Light falling on bridge parts from its own lamps. */
const ownLight = (g) => Fn(([p, n]) => {
  const [cable, truss] = LIGHT[g.lamp].map((c) => vec3(...c)), dx = p.x.sub(g.x), d = abs(p.z.sub(g.mid));
  const deck = float(41).sub(d.min(345).div(345).pow(2).mul(5)), dz = mod(p.z.sub(PANEL * 0.5), PANEL * 2).sub(PANEL), side = abs(dx).sub(g.half);
  const r2 = side.mul(side).add(dz.mul(dz)).add(p.y.sub(deck).add(1.2).pow(2));
  const river = smoothstep(-4, 4, p.z).mul(smoothstep(FAR_SHORE + 4, FAR_SHORE - 4, p.z));
  const inside = truss.mul(float(1).div(r2.mul(0.5).add(1))).mul(1.5);
  const wash = truss.mul(exp(abs(p.y.sub(deck).sub(3)).mul(-0.11))).mul(0.11);
  const span = d.sub(190).abs(), near = abs(abs(dx).sub(14.2)), top = float(g.top - 2);
  const high = cable.mul(exp(max(top.sub(p.y), 0).mul(-0.05).sub(span.mul(0.06)).sub(near.mul(0.12)))).mul(0.2).mul(n.y.mul(0.2).add(0.8));
  return inside.add(wash).mul(river).add(high);
});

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

function steel(g, tone) {
  const material = new MeshBasicNodeMaterial(), light = ownLight(g);
  material.colorNode = Fn(() => {
    const p = positionWorld, n = normalWorld, q = p.yz.add(p.x).div(3);
    // Old paint: blotches, rust runs and dirt on the upward faces.
    const paint = texture(stone, q).r.mul(1.5).add(texture(stone, q.mul(3.7)).g.mul(1.2)).add(0.15), rust = smoothstep(0.35, 0.12, texture(stone, p.zy.mul(0.13).add(0.4)).r).mul(0.6);
    const albedo = mix(vec3(...tone), vec3(0.16, 0.075, 0.04), rust).mul(paint).mul(smoothstep(1, 0.2, n.y).mul(0.5).add(0.5));
    return vec4(inHaze(shade(albedo, n, 0.25, float(0.8)).add(albedo.mul(light(p, n)).mul(1.1)), p), 1);
  })();
  return material;
}

function masonry(g) {
  const material = new MeshBasicNodeMaterial(), light = ownLight(g);
  material.colorNode = Fn(() => {
    const p = positionWorld, g0 = normalWorld, a = abs(g0), uv = mix(mix(p.xy, p.zy, step(0.6, a.x)), p.xz, step(0.6, a.y)).div(7);
    const t = texture(stoneN, uv).xyz, tangent = normalize(cross(vec3(0.001, 1, 0.002), g0)), n = normalize(g0.add(tangent.mul(t.x.sub(0.5)).add(cross(g0, tangent).mul(t.y.sub(0.5))).mul(1.7)));
    const grime = smoothstep(6, 40, p.y).mul(0.55).add(0.45);
    const albedo = texture(stone, uv).rgb.mul(vec3(1.05, 0.88, 0.78)).mul(grime);
    return vec4(inHaze(shade(albedo, n, 0.04, float(0.9)).add(albedo.mul(light(p, n)).mul(1.5)), p), 1);
  })();
  return material;
}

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
  const material = new MeshBasicNodeMaterial(), light = ownLight(g);
  material.colorNode = Fn(() => {
    const p = positionWorld, n = normalWorld, up = step(0.7, n.y), x = abs(p.x.sub(g.x)), w = fwidth(p.x).add(0.02);
    const line = (c) => smoothstep(w.add(0.07), 0.05, abs(x.sub(c)));
    const paint = max(max(line(2.4), line(12.3)), max(line(5.9), line(9.25)).mul(step(0.5, fract(p.z.div(8)))));
    const albedo = mix(vec3(0.05), mix(texture(asphalt, p.xz.div(5)).rgb.mul(0.5), vec3(0.5), paint.mul(0.75)), up);
    return vec4(inHaze(shade(albedo, n, 0.1, float(0.8)).add(albedo.mul(light(p, n)).mul(1.3)), p), 1);
  })();
  return mesh(mergeGeometries(parts), material);
}

/** @returns {Group} */
export function buildBridge(g) {
  const group = new Group(), beams = new Beams(), { x, half } = g;
  const rail = steel(g, g.stone ? [0.22, 0.19, 0.16] : [0.1, 0.13, 0.17]);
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
    const t = tower(g), material = masonry(g);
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
