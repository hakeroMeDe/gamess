/**
 * Static collision world: axis-aligned boxes in a uniform 2D grid.
 *
 * Every solid thing (buildings, bridge, streets) is an AABB, which makes ray casts, capsule contacts
 * and rope wrapping exact. Used by `Player`, `Rope`, `findAnchor` and the chase camera.
 */
import { Vector3 } from 'three';

const CELL = 40;
const key = (i, j) => (i + 4096) * 8192 + (j + 4096);

export class Box {
  constructor(x0, y0, z0, x1, y1, z1) {
    this.min = new Vector3(x0, y0, z0);
    this.max = new Vector3(x1, y1, z1);
    this.stamp = 0;
  }
}

export class World {
  boxes = [];
  #cells = new Map();
  #stamp = 0;

  add(x0, y0, z0, x1, y1, z1) {
    const box = new Box(x0, y0, z0, x1, y1, z1);
    this.boxes.push(box);
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const k = key(i, j);
        if (!this.#cells.has(k)) this.#cells.set(k, []);
        this.#cells.get(k).push(box);
      }
    return box;
  }

  /** Collects into `out` every box whose AABB is within `r` of `p`. */
  near(p, r, out = []) {
    out.length = 0;
    const stamp = ++this.#stamp;
    for (let i = Math.floor((p.x - r) / CELL); i <= Math.floor((p.x + r) / CELL); i++)
      for (let j = Math.floor((p.z - r) / CELL); j <= Math.floor((p.z + r) / CELL); j++)
        for (const b of this.#cells.get(key(i, j)) ?? []) {
          if (b.stamp === stamp) continue;
          b.stamp = stamp;
          if (b.min.x < p.x + r && b.max.x > p.x - r && b.min.z < p.z + r && b.max.z > p.z - r && b.min.y < p.y + r && b.max.y > p.y - r)
            out.push(b);
        }
    return out;
  }

  /**
   * First surface hit along the unit vector `d` within `max` metres, or null.
   * Boxes that already contain the origin are ignored.
   */
  raycast(o, d, max) {
    let best = max, hit = null, axis = 0;
    const stamp = ++this.#stamp;
    let i = Math.floor(o.x / CELL), j = Math.floor(o.z / CELL);
    const si = Math.sign(d.x), sj = Math.sign(d.z);
    const di = si ? CELL / Math.abs(d.x) : Infinity, dj = sj ? CELL / Math.abs(d.z) : Infinity;
    let ti = si ? ((i + (si > 0)) * CELL - o.x) / d.x : Infinity;
    let tj = sj ? ((j + (sj > 0)) * CELL - o.z) / d.z : Infinity;
    for (let t = 0; t <= best;) {
      for (const b of this.#cells.get(key(i, j)) ?? []) {
        if (b.stamp === stamp) continue;
        b.stamp = stamp;
        let near = -Infinity, far = Infinity, a = 0;
        for (let k = 0; k < 3; k++) {
          const p = o.getComponent(k), v = d.getComponent(k), lo = b.min.getComponent(k), hi = b.max.getComponent(k);
          if (Math.abs(v) < 1e-12) {
            if (p < lo || p > hi) { near = Infinity; break; }
            continue;
          }
          const t0 = ((v > 0 ? lo : hi) - p) / v, t1 = ((v > 0 ? hi : lo) - p) / v;
          if (t0 > near) { near = t0; a = k; }
          if (t1 < far) far = t1;
        }
        if (near <= far && near >= 0 && near < best) { best = near; hit = b; axis = a; }
      }
      if (ti < tj) { t = ti; ti += di; i += si; } else { t = tj; tj += dj; j += sj; }
    }
    if (!hit) return null;
    return {
      t: best,
      box: hit,
      point: o.clone().addScaledVector(d, best),
      normal: new Vector3().setComponent(axis, -Math.sign(d.getComponent(axis))),
    };
  }

  /** True when nothing solid lies strictly between `a` and `b`. */
  clear(a, b, skin = 0.05) {
    const d = b.clone().sub(a), len = d.length();
    return len <= 2 * skin || !this.raycast(a.clone().addScaledVector(d, skin / len), d.divideScalar(len), len - 2 * skin);
  }
}
