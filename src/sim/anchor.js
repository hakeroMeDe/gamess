/**
 * Picks where the rope attaches. Every candidate is a point on a real surface with a clear line of
 * sight; when none qualifies the shot simply does not happen.
 */
import { Vector3 } from 'three';

export const RANGE = 120;
const MIN_RANGE = 7;
const UP = new Vector3(0, 1, 0);
/** Aim-assist fan: [yaw, pitch] offsets in radians around the travel direction, and preferred reach. */
const FAN = [[0, 0.85, 1], [0.3, 0.8, 1], [-0.3, 0.8, 1], [0.7, 0.75, 0.8], [-0.7, 0.75, 0.8], [0.25, 1, 0.7], [-0.25, 1, 0.7], [0.15, 0.55, 1.6], [-0.15, 0.55, 1.6]];

const boxes = [];

/**
 * @param {import('./world.js').World} world
 * @param {Vector3} pos body position
 * @param {Vector3} vel body velocity
 * @param {Vector3} look unit camera direction
 * @returns {{point: Vector3, normal: Vector3}|null}
 */
export function findAnchor(world, pos, vel, look) {
  const speed = vel.length();
  const forward = new Vector3(look.x, 0, look.z).normalize().multiplyScalar(14).add(new Vector3(vel.x, 0, vel.z)).normalize();
  const reach = 30 + Math.min(speed, 60) * 0.35;
  world.near(pos, RANGE, boxes);

  let best = null, bestScore = 0.12;
  const consider = (point, aimed) => {
    const d = point.clone().sub(pos), dist = d.length();
    if (dist < MIN_RANGE || dist > RANGE || d.y < (aimed ? 1 : 4)) return;
    d.divideScalar(dist);
    const flat = Math.hypot(d.x, d.z) || 1e-6, ahead = (d.x * forward.x + d.z * forward.z) / flat;
    if (!aimed && ahead < -0.1) return;
    const lateral = Math.abs(d.x * forward.z - d.z * forward.x) * dist;
    let score = Math.exp(-(((d.y - 0.72) / 0.35) ** 2)) * (0.2 + 0.8 * ahead) * Math.exp(-(((dist - reach) / 45) ** 2));
    score *= lateral < 2.5 && !aimed ? 0.55 : 1 / (1 + (lateral / 22) ** 2);
    score *= 0.6 + 0.4 * Math.max(0, d.dot(look));
    if (aimed) score = 0.4 + score;
    if (score <= bestScore) return;
    const hit = world.raycast(pos, d, dist + 0.2);
    if (!hit || hit.t < dist - 0.2) return;
    bestScore = score;
    best = { point: hit.point.addScaledVector(hit.normal, 0.03), normal: hit.normal };
  };

  const aim = world.raycast(pos, look, RANGE);
  if (aim) consider(aim.point, true);

  const targets = FAN.map(([yaw, pitch, r]) =>
    forward.clone().applyAxisAngle(UP, yaw).multiplyScalar(Math.cos(pitch)).setY(Math.sin(pitch)).multiplyScalar(reach * r).add(pos));
  for (const b of boxes) {
    if (b.max.y < pos.y + 4) continue;
    for (const t of targets) consider(t.clone().clamp(b.min, b.max), false);
  }
  return best;
}
