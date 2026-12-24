/**
 * Pose library. A pose lists where the body wants to be, not joint angles; `rig.js` solves the limbs.
 *
 * Units: hands are in arm lengths from the shoulder and feet in leg lengths from the hip, as
 * [outward, up, forward] in the frame of the chest and pelvis. Torso entries are [pitch, yaw, roll]
 * in radians, positive pitch bends forward. `lift` moves the pelvis in metres.
 */
const base = {
  lift: 0, hips: [0, 0, 0], spine: [0.03, 0, 0], chest: [0.02, 0, 0], head: [0, 0, 0],
  handL: [0.16, -0.95, 0.1], handR: [0.16, -0.95, 0.1], elbowL: [0.5, 0, -1], elbowR: [0.5, 0, -1],
  footL: [0.07, -0.985, 0.0], footR: [0.07, -0.985, 0.0], kneeL: [0.12, 0, 1], kneeR: [0.12, 0, 1], toeL: 0, toeR: 0, gripL: 0.35, gripR: 0.35,
};
const pose = (p) => ({ ...base, ...p });

export const POSES = {
  stand: pose({ footL: [0.12, -0.98, 0.07], footR: [0.12, -0.98, -0.05] }),
  perch: pose({ lift: -0.53, hips: [0.55, 0, 0], spine: [0.35, 0, 0], chest: [0.2, 0, 0], head: [-0.75, 0, 0], handL: [-0.12, -0.72, 0.42], handR: [0.18, -0.6, 0.55], elbowL: [0.9, 0.1, -0.3], elbowR: [1, 0.2, 0], footL: [0.3, -0.42, 0.14], footR: [0.26, -0.42, 0.02], kneeL: [0.85, 0.5, 1], kneeR: [0.85, 0.5, 1], gripL: 0.15, gripR: 0.6 }),
  land: pose({ lift: -0.45, hips: [0.6, 0, 0], spine: [0.35, 0, 0], chest: [0.15, 0, 0], head: [-0.5, 0, 0], handL: [0.75, -0.25, -0.35], handR: [0.1, -0.85, 0.35], footL: [0.22, -0.5, 0.3], footR: [0.25, -0.52, -0.28], kneeR: [0.5, -0.3, 1] }),
  leap: pose({ hips: [0.1, 0, 0], spine: [-0.12, 0, 0], chest: [-0.15, 0, 0], head: [-0.15, 0, 0], handL: [0.65, 0.35, 0.25], handR: [0.55, -0.35, -0.45], footL: [0.08, -0.62, 0.42], footR: [0.07, -0.88, -0.36], toeR: 0.6, gripL: 0, gripR: 0.1 }),
  drop: pose({ spine: [0.15, 0, 0], chest: [0.05, 0, 0], head: [0.05, 0, 0], handL: [0.88, 0.26, -0.1], handR: [0.88, 0.26, -0.1], elbowL: [0, -1, -0.4], elbowR: [0, -1, -0.4], footL: [0.3, -0.5, 0.35], footR: [0.24, -0.55, 0.2], kneeL: [0.7, 0.2, 1], kneeR: [0.7, 0.2, 1], toeL: 0.5, toeR: 0.5, gripL: 0, gripR: 0 }),
  spread: pose({ hips: [-0.08, 0, 0], spine: [-0.2, 0, 0], chest: [-0.24, 0, 0], head: [-0.45, 0, 0], handL: [0.94, 0.22, 0.1], handR: [0.94, 0.22, 0.1], elbowL: [0, -0.3, -1], elbowR: [0, -0.3, -1], footL: [0.36, -0.84, -0.22], footR: [0.36, -0.84, -0.22], toeL: 0.7, toeR: 0.7, gripL: -0.05, gripR: -0.05 }),
  dive: pose({ spine: [-0.06, 0, 0], chest: [-0.08, 0, 0], head: [-0.35, 0, 0], handL: [0.1, -0.96, -0.14], handR: [0.1, -0.96, -0.14], footL: [0.02, -0.99, -0.04], footR: [0.03, -0.96, -0.12], toeL: 0.9, toeR: 0.9, gripL: 0.1, gripR: 0.1 }),
  tuck: pose({ hips: [0.2, 0, 0], spine: [0.55, 0, 0], chest: [0.4, 0, 0], head: [0.35, 0, 0], handL: [0.02, -0.72, 0.5], handR: [0.02, -0.72, 0.5], elbowL: [1, 0, -0.2], elbowR: [1, 0, -0.2], footL: [0.1, -0.42, 0.3], footR: [0.1, -0.46, 0.26], kneeL: [0.2, 0.6, 1], kneeR: [0.2, 0.6, 1], toeL: 0.6, toeR: 0.6, gripL: 0.6, gripR: 0.6 }),
  // Swing: `trail` on the way down, `kick` on the way up. The rope hand is overridden by the rope itself.
  trail: pose({ hips: [-0.12, 0, 0], spine: [-0.14, 0, 0], chest: [-0.12, 0, 0], head: [-0.1, 0, 0], handL: [0.72, -0.35, -0.42], handR: [0.72, -0.35, -0.42], footL: [0.05, -0.93, -0.28], footR: [0.08, -0.66, -0.46], toeL: 0.7, toeR: 0.7, gripL: 0.1, gripR: 0.1 }),
  kick: pose({ hips: [-0.2, 0, 0], spine: [0.22, 0, 0], chest: [0.05, 0, 0], head: [0.1, 0, 0], handL: [0.62, -0.1, 0.55], handR: [0.62, -0.1, 0.55], footL: [0.1, -0.72, 0.6], footR: [0.07, -0.5, 0.45], toeL: 0.5, toeR: 0.3, gripL: 0.1, gripR: 0.1 }),
  hang: pose({ footL: [0.05, -0.97, 0.05], footR: [0.07, -0.8, 0.12], toeL: 0.7, toeR: 0.6, handL: [0.25, -0.9, 0.05], handR: [0.25, -0.9, 0.05] }),
  swim: pose({ spine: [0.1, 0, 0], head: [-0.2, 0, 0], handL: [0.75, -0.35, 0.4], handR: [0.75, -0.35, 0.4], footL: [0.15, -0.85, 0.2], footR: [0.15, -0.8, -0.25], toeL: 0.6, toeR: 0.6, gripL: 0, gripR: 0 }),
};

/** One stride of a run at `phase` (radians); `k` 0..1 scales the reach from jog to sprint. */
export function stride(phase, k) {
  const leg = (a) => { const s = Math.sin(a), c = Math.cos(a), lift = Math.max(0, c); return { foot: [0.05, -0.97 + lift * (0.3 + 0.18 * k), s * (0.3 + 0.24 * k) - lift * 0.08], toe: Math.max(0, -s) * 0.8 }; };
  const l = leg(phase), r = leg(phase + Math.PI), s = Math.sin(phase) * (0.6 + 0.4 * k);
  return {
    ...base, lift: -0.05 - 0.035 * Math.cos(phase * 2), hips: [0.06 + 0.1 * k, s * 0.14, 0], spine: [0.1 + 0.08 * k, -s * 0.12, 0], chest: [0.05, -s * 0.2, 0], head: [-0.12 - 0.1 * k, s * 0.12, 0],
    handL: [0.12, -0.6 + Math.max(0, -s) * 0.2, 0.18 - s * 0.55], handR: [0.12, -0.6 + Math.max(0, s) * 0.2, 0.18 + s * 0.55], elbowL: [0.35, -0.3, -1], elbowR: [0.35, -0.3, -1],
    footL: l.foot, footR: r.foot, toeL: l.toe, toeR: r.toe, gripL: 0.8, gripR: 0.8,
  };
}

const KEYS = Object.keys(base);
export const SIZE = KEYS.reduce((n, k) => n + (base[k].length ?? 1), 0);

/** Adds `weight` × pose to the flat parameter vector `out`. */
export function accumulate(out, p, weight) {
  let i = 0;
  for (const k of KEYS) if (typeof p[k] === 'number') out[i++] += p[k] * weight; else for (const v of p[k]) out[i++] += v * weight;
}

/** Reads the flat vector back into a pose object. */
export function unpack(flat, p = structuredClone(base)) {
  let i = 0;
  for (const k of KEYS) if (typeof p[k] === 'number') p[k] = flat[i++]; else for (let j = 0; j < p[k].length; j++) p[k][j] = flat[i++];
  return p;
}
