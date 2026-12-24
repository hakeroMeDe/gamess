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
  stand: pose({ hips: [0, 0.15, 0], chest: [0, -0.12, 0], handL: [0.24, -0.93, 0.02], handR: [0.2, -0.88, 0.2], footL: [0.16, -0.97, 0.1], footR: [0.16, -0.98, -0.1] }),
  perch: pose({ lift: -0.53, hips: [0.55, 0, 0], spine: [0.35, 0.1, 0], chest: [0.2, 0.15, 0], head: [-0.75, -0.2, 0], handL: [-0.12, -0.72, 0.42], handR: [0.4, -0.45, 0.62], elbowL: [0.9, 0.1, -0.3], elbowR: [1, 0.2, 0], footL: [0.36, -0.42, 0.2], footR: [0.3, -0.42, -0.04], kneeL: [0.95, 0.5, 1], kneeR: [0.95, 0.5, 1], gripL: 0.15, gripR: 0.6 }),
  land: pose({ lift: -0.5, hips: [0.62, 0.2, 0], spine: [0.42, 0.1, 0], chest: [0.2, 0.25, 0], head: [-0.65, -0.3, 0], handL: [0.8, 0.25, -0.5], handR: [0.1, -0.88, 0.42], elbowL: [0.2, -0.6, -1], footL: [0.26, -0.46, 0.34], footR: [0.42, -0.56, -0.42], kneeR: [0.7, -0.3, 1], toeR: 0.3, gripL: 0, gripR: 0.1 }),
  // Thrown upwards: chest out, one knee driven up, the other leg left behind.
  leap: [
    pose({ hips: [0.12, 0.25, 0.1], spine: [-0.22, -0.1, 0], chest: [-0.3, -0.25, 0], head: [-0.2, 0.05, 0], handL: [0.42, 0.86, 0.22], handR: [0.62, -0.4, -0.6], elbowL: [0.8, -0.2, -0.5], elbowR: [0.3, 0.3, -1], footL: [0.1, -0.86, -0.46], footR: [0.12, -0.38, 0.5], kneeR: [0.3, 0.5, 1], toeL: 0.95, toeR: 0.5, gripL: 0, gripR: 0.2 }),
    pose({ hips: [0, -0.15, -0.15], spine: [-0.3, 0.1, 0], chest: [-0.38, 0.1, 0], head: [-0.25, 0, 0], handL: [0.72, -0.12, -0.66], handR: [0.8, 0.2, -0.52], elbowL: [0.2, 0.4, -1], elbowR: [0.2, 0.3, -1], footL: [0.12, -0.58, -0.5], footR: [0.1, -0.95, -0.22], kneeL: [0.5, -0.2, 1], toeL: 0.9, toeR: 0.95, gripL: 0, gripR: 0 }),
  ],
  // Floating at the top and starting to fall: open, uneven limbs.
  drop: [
    pose({ hips: [0.1, 0.2, 0.18], spine: [0.05, -0.15, -0.1], chest: [-0.12, -0.2, -0.1], head: [0.05, 0.1, 0], handL: [0.8, 0.56, 0.02], handR: [0.95, -0.02, -0.2], elbowL: [0, -1, -0.5], elbowR: [0, -0.5, -1], footL: [0.42, -0.42, 0.36], footR: [0.16, -0.86, -0.34], kneeL: [0.9, 0.3, 1], kneeR: [0.4, 0, 1], toeL: 0.6, toeR: 0.9, gripL: -0.05, gripR: -0.05 }),
    pose({ hips: [0.25, 0, 0], spine: [0.12, 0, 0.1], chest: [0, 0.15, 0.1], head: [0.12, -0.1, 0], handL: [0.72, 0.66, -0.1], handR: [0.7, 0.62, 0.12], elbowL: [0.2, -1, -0.3], elbowR: [0.2, -1, -0.3], footL: [0.44, -0.4, 0.3], footR: [0.4, -0.52, 0.12], kneeL: [1, 0.3, 0.8], kneeR: [1, 0.2, 0.8], toeL: 0.8, toeR: 0.8, gripL: -0.05, gripR: -0.05 }),
  ],
  // Long flight, belly down.
  spread: [
    pose({ hips: [-0.12, 0.1, 0.12], spine: [-0.26, 0, 0], chest: [-0.3, -0.12, -0.12], head: [-0.5, 0.1, 0], handL: [0.88, 0.44, 0.02], handR: [0.92, -0.12, -0.3], elbowL: [0, -0.4, -1], elbowR: [0, 0, -1], footL: [0.22, -0.92, -0.3], footR: [0.42, -0.42, -0.16], kneeR: [1, -0.1, 0.5], toeL: 0.9, toeR: 0.8, gripL: -0.08, gripR: -0.08 }),
    pose({ hips: [-0.1, 0, 0], spine: [-0.3, 0, 0], chest: [-0.34, 0, 0], head: [-0.5, 0, 0], handL: [0.96, 0.08, -0.22], handR: [0.94, 0.2, -0.2], elbowL: [0, -0.3, -1], elbowR: [0, -0.3, -1], footL: [0.34, -0.66, -0.48], footR: [0.3, -0.8, -0.42], kneeL: [0.5, -0.4, 1], kneeR: [0.5, -0.4, 1], toeL: 0.9, toeR: 0.9, gripL: -0.05, gripR: -0.05 }),
  ],
  dive: pose({ spine: [-0.1, 0, 0], chest: [-0.12, 0, 0], head: [-0.4, 0, 0], handL: [0.3, -0.88, -0.32], handR: [0.26, -0.9, -0.3], elbowL: [0.4, 0.4, -1], elbowR: [0.4, 0.4, -1], footL: [0.02, -0.99, -0.06], footR: [0.05, -0.82, -0.3], toeL: 0.95, toeR: 0.95, gripL: 0.05, gripR: 0.05 }),
  // Somersaults: tight ball, open layout, folded pike with a twist.
  flip: [
    pose({ hips: [0.2, 0, 0], spine: [0.6, 0, 0], chest: [0.42, 0, 0], head: [0.4, 0, 0], handL: [0.02, -0.72, 0.5], handR: [0.02, -0.72, 0.5], elbowL: [1, 0, -0.2], elbowR: [1, 0, -0.2], footL: [0.1, -0.36, 0.32], footR: [0.12, -0.44, 0.24], kneeL: [0.2, 0.6, 1], kneeR: [0.2, 0.6, 1], toeL: 0.7, toeR: 0.7, gripL: 0.6, gripR: 0.6 }),
    pose({ hips: [-0.2, 0, 0], spine: [-0.42, 0, 0], chest: [-0.4, 0, 0], head: [-0.45, 0, 0], handL: [0.8, 0.5, -0.1], handR: [0.88, 0.3, -0.2], footL: [0.1, -0.82, -0.5], footR: [0.12, -0.5, -0.42], kneeR: [0.4, -0.2, 1], toeL: 0.95, toeR: 0.9, gripL: 0, gripR: 0 }),
    pose({ hips: [0.35, 0, 0], spine: [0.5, 0.2, 0], chest: [0.35, 0.3, 0], head: [0.2, 0.2, 0], handL: [0.12, -0.5, 0.82], handR: [0.8, 0.3, -0.2], footL: [0.1, -0.5, 0.82], footR: [0.12, -0.42, 0.42], kneeR: [0.4, 0.6, 1], toeL: 0.95, toeR: 0.7, gripL: 0.1, gripR: 0 }),
  ],
  // The rope hand is overridden by the rope itself in all swing poses. `trail` on the way down, `arch` through the bottom, `kick` on the way up.
  shoot: pose({ hips: [0.05, 0.35, 0], spine: [-0.12, 0.2, 0], chest: [-0.15, 0.35, 0], head: [-0.2, -0.3, 0], handL: [0.6, -0.3, -0.62], handR: [0.4, 0.7, 0.6], elbowL: [0.2, 0.3, -1], footL: [0.16, -0.5, 0.36], footR: [0.12, -0.9, -0.36], kneeL: [0.4, 0.4, 1], toeL: 0.6, toeR: 0.9, gripL: 0.2, gripR: 0 }),
  trail: pose({ hips: [-0.1, 0.2, 0.08], spine: [-0.2, 0, 0], chest: [-0.2, 0.15, 0], head: [-0.05, -0.15, 0], handL: [0.82, 0.05, -0.52], handR: [0.72, -0.35, -0.42], elbowL: [0, -0.4, -1], footL: [0.18, -0.5, -0.34], footR: [0.06, -0.96, -0.26], kneeL: [0.5, 0.1, 1], toeL: 0.85, toeR: 0.95, gripL: 0, gripR: 0.1 }),
  arch: pose({ hips: [-0.22, 0.1, 0], spine: [-0.32, 0, 0], chest: [-0.25, 0.1, 0], head: [0.1, -0.1, 0], handL: [0.66, -0.52, -0.52], handR: [0.72, -0.35, -0.42], elbowL: [0.2, 0.2, -1], footL: [0.05, -0.93, -0.34], footR: [0.1, -0.84, -0.5], kneeL: [0.2, -0.2, 1], kneeR: [0.3, -0.2, 1], toeL: 0.95, toeR: 0.95, gripL: 0, gripR: 0.1 }),
  kick: pose({ hips: [-0.3, -0.15, 0], spine: [0.24, 0, 0], chest: [0.1, 0.15, 0], head: [0.15, 0, 0], handL: [0.82, 0.12, -0.35], handR: [0.62, -0.1, 0.55], elbowL: [0, -0.6, -1], footL: [0.12, -0.6, 0.76], footR: [0.2, -0.38, 0.42], kneeR: [0.6, 0.7, 1], toeL: 0.8, toeR: 0.4, gripL: 0, gripR: 0.1 }),
  climb: pose({ hips: [0.1, 0, 0], spine: [0.1, 0, 0], chest: [-0.05, 0, 0], head: [-0.35, 0, 0], footL: [0.12, -0.52, 0.42], footR: [0.12, -0.66, 0.2], kneeL: [0.4, 0.6, 1], kneeR: [0.4, 0.6, 1], toeL: 0.6, toeR: 0.6 }),
  hang: pose({ hips: [0, 0.2, 0], spine: [-0.06, 0, 0], footL: [0.05, -0.97, 0.05], footR: [0.12, -0.62, 0.2], kneeR: [0.5, 0.4, 1], toeL: 0.8, toeR: 0.7, handL: [0.4, -0.86, 0.02], handR: [0.25, -0.9, 0.05] }),
  swim: pose({ spine: [0.1, 0, 0], head: [-0.2, 0, 0], handL: [0.75, -0.35, 0.4], handR: [0.75, -0.35, 0.4], footL: [0.15, -0.85, 0.2], footR: [0.15, -0.8, -0.25], toeL: 0.6, toeR: 0.6, gripL: 0, gripR: 0 }),
};

/** The same pose with left and right exchanged. */
export const mirror = (p) => Object.fromEntries(Object.entries(p).map(([k, v]) => {
  const twin = k.replace(/[LR]$/, (s) => (s === 'L' ? 'R' : 'L'));
  return [k, twin === k ? (v.length ? [v[0], -v[1], -v[2]] : v) : p[twin]];
}));

/** One stride of a run at `phase` (radians); `k` 0..1 scales the reach from jog to sprint. */
export function stride(phase, k) {
  const leg = (a) => { const s = Math.sin(a), c = Math.cos(a), lift = Math.max(0, c); return { foot: [0.05, -0.97 + lift * (0.3 + 0.18 * k), s * (0.32 + 0.3 * k) - lift * 0.08], toe: Math.max(0, -s) * 0.8 }; };
  const l = leg(phase), r = leg(phase + Math.PI), s = Math.sin(phase) * (0.6 + 0.4 * k);
  return {
    ...base, lift: -0.05 - 0.035 * Math.cos(phase * 2), hips: [0.08 + 0.16 * k, s * 0.2, 0], spine: [0.1 + 0.1 * k, -s * 0.16, 0], chest: [0.05, -s * 0.3, 0], head: [-0.12 - 0.1 * k, s * 0.12, 0],
    handL: [0.12, -0.6 + Math.max(0, -s) * 0.2, 0.18 - s * 0.68], handR: [0.12, -0.6 + Math.max(0, s) * 0.2, 0.18 + s * 0.68], elbowL: [0.35, -0.3, -1], elbowR: [0.35, -0.3, -1],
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
