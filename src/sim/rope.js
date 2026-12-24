/**
 * Inextensible rope that bends around box edges.
 *
 * `points[0]` is the anchor; later points are bends, and the last one is the pivot the body swings
 * around. `free` is the length between the pivot and the body, so total length is `free` plus the
 * bends. Used by `Player`; drawn by `render/ropeView.js`.
 */
import { Vector3 } from 'three';

const SKIN = 0.04;
const EDGES = [0, 1, 2].flatMap((axis) => [0, 1, 2, 3].map((k) => ({ axis, u: k & 1, v: k >> 1 })));

const ab = new Vector3(), ac = new Vector3(), n = new Vector3(), q = new Vector3();

/** Intersects the edge `e0→e1` with triangle abc; returns the edge parameter or -1. */
function edgeInTriangle(e0, axis, len, a, b, c) {
  ab.subVectors(b, a); ac.subVectors(c, a); n.crossVectors(ab, ac);
  const denom = n.getComponent(axis);
  if (Math.abs(denom) < 1e-9) return -1;
  const t = (n.dot(a) - n.dot(e0)) / denom;
  if (t < 0 || t > len) return -1;
  q.copy(e0).setComponent(axis, e0.getComponent(axis) + t).sub(a);
  const nn = n.lengthSq(), eps = 1e-6 * nn;
  const v = -ac.clone().cross(q).dot(n), w = ab.clone().cross(q).dot(n);
  return v >= -eps && w >= -eps && v + w <= nn + eps ? t : -1;
}

export class Rope {
  points = [];
  #sides = [];
  free = 0;

  constructor(anchor, body) {
    this.points.push(anchor.clone());
    this.free = anchor.distanceTo(body);
  }

  get pivot() { return this.points.at(-1); }

  get length() {
    return this.points.reduce((sum, p, i) => sum + (i ? p.distanceTo(this.points[i - 1]) : 0), this.free);
  }

  /** Adds and removes bends after the body moved from `from` to `to`. */
  update(world, from, to) {
    while (this.points.length > 1) {
      const pivot = this.pivot, prev = this.points.at(-2);
      const turn = new Vector3().subVectors(pivot, prev).cross(ac.subVectors(to, pivot)).dot(this.#sides.at(-1));
      if (turn > 0 || !world.clear(prev, to)) break;
      this.free += pivot.distanceTo(prev);
      this.points.pop();
      this.#sides.pop();
    }
    for (let guard = 0; guard < 4 && !world.clear(this.pivot, to); guard++) if (!this.#wrap(world, from, to)) break;
  }

  #wrap(world, from, to) {
    const pivot = this.pivot, dir = to.clone().sub(pivot), len = dir.length();
    const hit = world.raycast(pivot.clone().addScaledVector(dir, SKIN / len), dir.divideScalar(len), len);
    if (!hit) return false;
    const { min, max } = hit.box, e0 = new Vector3();
    let best = null, bestAngle = Infinity;
    for (const { axis, u, v } of EDGES) {
      const au = (axis + 1) % 3, av = (axis + 2) % 3;
      e0.setComponent(axis, min.getComponent(axis));
      e0.setComponent(au, (u ? max : min).getComponent(au));
      e0.setComponent(av, (v ? max : min).getComponent(av));
      const t = edgeInTriangle(e0, axis, max.getComponent(axis) - min.getComponent(axis), pivot, from, to);
      if (t < 0) continue;
      const p = e0.clone();
      p.setComponent(axis, p.getComponent(axis) + t);
      p.setComponent(au, p.getComponent(au) + (u ? SKIN : -SKIN));
      p.setComponent(av, p.getComponent(av) + (v ? SKIN : -SKIN));
      if (p.distanceToSquared(pivot) < 0.01) continue;
      const angle = p.clone().sub(pivot).angleTo(ac.subVectors(from, pivot));
      if (angle < bestAngle) { bestAngle = angle; best = p; }
    }
    if (!best) return false;
    const side = new Vector3().subVectors(from, pivot).cross(ac.subVectors(to, pivot)).normalize();
    this.free = Math.max(this.free - best.distanceTo(pivot), 0.5);
    this.points.push(best);
    this.#sides.push(side);
    return true;
  }
}
