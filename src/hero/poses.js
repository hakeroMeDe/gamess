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
const KEYS = Object.keys(base), flatten = (p) => KEYS.flatMap((k) => p[k]);
/** Length of a flat pose vector. */
export const SIZE = flatten(base).length;
const pose = (p) => flatten({ ...base, ...p });

/** Flat pose vectors by name; an array of several holds variants. */
export const POSES = {
  stand: pose({ hips: [0, 0.15, 0], chest: [0, -0.12, 0], handL: [0.24, -0.93, 0.02], handR: [0.2, -0.88, 0.2], footL: [0.16, -0.97, 0.1], footR: [0.16, -0.98, -0.1] }),
  perch: pose({ lift: -0.53, hips: [0.55, 0, 0], spine: [0.35, 0.1, 0], chest: [0.2, 0.15, 0], head: [-0.75, -0.2, 0], handL: [-0.12, -0.72, 0.42], handR: [0.4, -0.45, 0.62], elbowL: [0.9, 0.1, -0.3], elbowR: [1, 0.2, 0], footL: [0.36, -0.42, 0.2], footR: [0.3, -0.42, -0.04], kneeL: [0.95, 0.5, 1], kneeR: [0.95, 0.5, 1], gripL: 0.15, gripR: 0.6 }),
  land: pose({ lift: -0.5, hips: [0.62, 0.2, 0], spine: [0.42, 0.1, 0], chest: [0.2, 0.25, 0], head: [-0.65, -0.3, 0], handL: [0.8, 0.25, -0.5], handR: [0.1, -0.88, 0.42], elbowL: [0.2, -0.6, -1], footL: [0.26, -0.46, 0.34], footR: [0.42, -0.56, -0.42], kneeR: [0.7, -0.3, 1], toeR: 0.3, gripL: 0, gripR: 0.1 }),
  // Thrown upwards: hips and shoulders wound against each other, one knee driven up.
  leap: [
    pose({ hips: [0.1, 0.5, 0.2], spine: [-0.2, -0.3, -0.1], chest: [-0.3, -0.5, -0.15], head: [-0.2, 0.2, 0], handL: [0.3, 0.93, 0.12], handR: [0.5, -0.62, -0.5], elbowL: [0.8, -0.2, -0.5], elbowR: [0.6, 0.3, -1], footL: [0.1, -0.9, -0.4], footR: [0.3, -0.3, 0.42], kneeR: [0.8, 0.5, 0.8], toeL: 1, toeR: 0.7, gripL: 0, gripR: 0.9 }),
    pose({ hips: [0, -0.45, -0.25], spine: [-0.3, 0.3, 0.12], chest: [-0.35, 0.45, 0.15], head: [-0.2, -0.2, 0], handL: [0.6, -0.5, -0.55], handR: [0.7, 0.66, -0.1], elbowL: [0.4, 0.5, -1], elbowR: [0.2, -0.6, -1], footL: [0.38, -0.36, -0.3], footR: [0.02, -0.97, -0.14], kneeL: [1, -0.3, 0.6], toeL: 0.9, toeR: 1, gripL: 0.9, gripR: 0 }),
  ],
  // Floating at the top and starting to fall: one long leg, one folded, arms at different heights.
  drop: [
    pose({ hips: [0.05, 0.42, 0.28], spine: [0.05, -0.3, -0.2], chest: [-0.1, -0.45, -0.2], head: [0.1, 0.25, 0], handL: [0.62, 0.6, 0.3], handR: [0.55, -0.4, -0.2], elbowL: [0.4, -1, -0.3], elbowR: [1, 0.2, -0.6], footL: [0.46, -0.3, 0.12], footR: [0.02, -0.98, -0.1], kneeL: [1, 0.3, 0.6], kneeR: [0.4, 0, 1], toeL: 0.8, toeR: 1, gripL: -0.05, gripR: 0.8 }),
    pose({ hips: [0.3, -0.35, -0.2], spine: [0.2, 0.25, 0.15], chest: [0.05, 0.4, 0.2], head: [0.05, -0.3, 0], handL: [0.75, 0.05, -0.45], handR: [0.4, 0.78, 0.25], elbowL: [0.2, 0.7, -1], elbowR: [0.7, -0.7, -0.2], footL: [0.16, -0.94, 0.12], footR: [0.42, -0.3, 0.32], kneeL: [0.4, 0.1, 1], kneeR: [1, 0.4, 0.5], toeL: 1, toeR: 0.8, gripL: -0.05, gripR: -0.05 }),
    // Folded low over wide knees, one hand reaching down, the other thrown up behind.
    pose({ hips: [0.5, 0.2, 0.15], spine: [0.4, 0.15, 0.05], chest: [0.15, 0.3, 0.1], head: [-0.7, -0.3, 0], handL: [0.75, 0.35, -0.6], handR: [0.2, -0.75, 0.5], elbowL: [0.1, 0.2, -1], elbowR: [1, 0.1, -0.2], footL: [0.62, -0.34, 0.12], footR: [0.5, -0.4, 0.2], kneeL: [1, 0.55, 0.5], kneeR: [1, 0.55, 0.7], toeL: 0.9, toeR: 0.6, gripL: -0.08, gripR: 0.1 }),
  ],
  // Long flight, belly down: a bow from fingertips to toes.
  spread: [
    pose({ hips: [-0.15, 0.4, 0.25], spine: [-0.3, -0.25, -0.1], chest: [-0.35, -0.4, -0.2], head: [-0.5, 0.25, 0], handL: [0.72, 0.68, 0.02], handR: [0.78, -0.42, -0.3], elbowL: [0, -0.4, -1], elbowR: [0.2, 0.5, -1], footL: [0.12, -0.96, -0.2], footR: [0.46, -0.32, -0.2], kneeR: [1, -0.1, 0.4], toeL: 1, toeR: 0.9, gripL: -0.08, gripR: -0.08 }),
    pose({ hips: [-0.15, -0.2, -0.1], spine: [-0.42, 0.1, 0.05], chest: [-0.45, 0.2, 0.08], head: [-0.5, -0.1, 0], handL: [0.86, 0.02, -0.5], handR: [0.8, 0.34, -0.42], elbowL: [0, 0.3, -1], elbowR: [0, 0.1, -1], footL: [0.36, -0.5, -0.55], footR: [0.12, -0.9, -0.4], kneeL: [0.6, -0.4, 1], kneeR: [0.3, -0.4, 1], toeL: 1, toeR: 1, gripL: -0.05, gripR: -0.05 }),
    pose({ hips: [-0.05, 0.3, 0.45], spine: [-0.25, -0.1, 0.2], chest: [-0.3, -0.35, 0.2], head: [-0.4, 0.4, 0], handL: [0.7, -0.6, -0.4], handR: [0.55, 0.8, 0.15], elbowL: [0.4, 0.4, -1], elbowR: [0.3, -0.5, -1], footL: [0.52, -0.38, 0.16], footR: [0.3, -0.92, -0.25], kneeL: [1, 0.3, 0.7], kneeR: [0.6, 0, 1], toeL: 0.8, toeR: 1, gripL: 0.8, gripR: -0.08 }),
  ],
  // Head first: a needle, arms pressed back; then the skydiver's version with one knee tucked.
  dive: [
    pose({ hips: [-0.05, 0.12, 0], spine: [-0.12, 0, 0], chest: [-0.12, -0.1, 0], head: [-0.45, 0, 0], handL: [0.34, -0.9, -0.28], handR: [0.4, -0.84, -0.36], elbowL: [0.6, 0, -1], elbowR: [0.6, 0, -1], footL: [0.05, -0.985, -0.12], footR: [0.12, -0.78, -0.3], kneeR: [0.4, 0, 1], toeL: 1, toeR: 1, gripL: 0.1, gripR: 0.1 }),
    pose({ hips: [-0.1, -0.3, 0.1], spine: [-0.2, 0.1, 0], chest: [-0.2, 0.2, -0.08], head: [-0.5, 0.1, 0], handL: [0.1, 0.9, 0.38], handR: [0.55, -0.74, -0.32], elbowL: [0.8, 0, -0.4], elbowR: [0.5, 0.2, -1], footL: [0.1, -0.95, -0.26], footR: [0.36, -0.42, 0.24], kneeR: [0.9, 0.4, 0.8], toeL: 1, toeR: 0.9, gripL: -0.05, gripR: 0.2 }),
  ],
  // The rope hand is overridden by the rope itself in all swing poses. `trail` on the way down, `arch` through the bottom, `kick` on the way up.
  shoot: pose({ hips: [0.05, 0.35, 0], spine: [-0.12, 0.2, 0], chest: [-0.15, 0.35, 0], head: [-0.2, -0.3, 0], handL: [0.6, -0.3, -0.62], handR: [0.4, 0.7, 0.6], elbowL: [0.2, 0.3, -1], footL: [0.16, -0.5, 0.36], footR: [0.12, -0.9, -0.36], kneeL: [0.4, 0.4, 1], toeL: 0.6, toeR: 0.9, gripL: 0.2, gripR: 0 }),
  trail: pose({ hips: [-0.15, 0.4, 0.22], spine: [-0.3, -0.15, -0.1], chest: [-0.3, -0.25, -0.12], head: [-0.05, 0.1, 0], handL: [0.88, 0.3, -0.3], handR: [0.72, -0.35, -0.42], elbowL: [0, -0.4, -1], footL: [0.36, -0.36, 0.14], footR: [0.04, -0.95, -0.3], kneeL: [0.9, 0.4, 0.8], toeL: 0.85, toeR: 0.95, gripL: 0, gripR: 0.1 }),
  arch: pose({ hips: [-0.3, -0.3, -0.2], spine: [-0.42, 0.15, 0.1], chest: [-0.4, 0.3, 0.12], head: [0.05, -0.2, 0], handL: [0.8, -0.3, -0.5], handR: [0.72, -0.35, -0.42], elbowL: [0.1, 0.4, -1], footL: [0.06, -0.93, -0.36], footR: [0.42, -0.36, -0.36], kneeL: [0.2, -0.2, 1], kneeR: [1, -0.2, 0.8], toeL: 0.95, toeR: 0.95, gripL: 0, gripR: 0.1 }),
  kick: pose({ hips: [-0.3, -0.15, 0], spine: [0.24, 0, 0], chest: [0.1, 0.15, 0], head: [0.15, 0, 0], handL: [0.82, 0.12, -0.35], handR: [0.62, -0.1, 0.55], elbowL: [0, -0.6, -1], footL: [0.12, -0.6, 0.76], footR: [0.2, -0.38, 0.42], kneeR: [0.6, 0.7, 1], toeL: 0.8, toeR: 0.4, gripL: 0, gripR: 0.1 }),
  climb: pose({ hips: [0.1, 0, 0], spine: [0.1, 0, 0], chest: [-0.05, 0, 0], head: [-0.35, 0, 0], footL: [0.12, -0.52, 0.42], footR: [0.12, -0.66, 0.2], kneeL: [0.4, 0.6, 1], kneeR: [0.4, 0.6, 1], toeL: 0.6, toeR: 0.6 }),
  hang: pose({ hips: [0, 0.2, 0], spine: [-0.06, 0, 0], footL: [0.05, -0.97, 0.05], footR: [0.12, -0.62, 0.2], kneeR: [0.5, 0.4, 1], toeL: 0.8, toeR: 0.7, handL: [0.4, -0.86, 0.02], handR: [0.25, -0.9, 0.05] }),
  swim: pose({ spine: [0.1, 0, 0], head: [-0.2, 0, 0], handL: [0.75, -0.35, 0.4], handR: [0.75, -0.35, 0.4], footL: [0.15, -0.85, 0.2], footR: [0.15, -0.8, -0.25], toeL: 0.6, toeR: 0.6, gripL: 0, gripR: 0 }),
};

/** Where each entry of the vector goes when left and right are exchanged, and whether its sign flips. */
const TWIN = [], SIGN = [];
{
  const start = {};
  let n = 0;
  for (const k of KEYS) { start[k] = n; n += base[k].length ?? 1; }
  for (const k of KEYS) {
    const twin = k.replace(/[LR]$/, (s) => (s === 'L' ? 'R' : 'L'));
    for (let j = 0; j < (base[k].length ?? 1); j++) { TWIN.push(start[twin] + j); SIGN.push(twin === k && j > 0 ? -1 : 1); }
  }
}

/** Adds `weight` × pose to the vector `out`; `swap` exchanges left and right. */
export function accumulate(out, p, weight, swap = false) {
  if (swap) for (let i = 0; i < SIZE; i++) out[TWIN[i]] += p[i] * SIGN[i] * weight;
  else for (let i = 0; i < SIZE; i++) out[i] += p[i] * weight;
}

/** Reads the vector back into the named fields that `rig.js` uses. */
export function unpack(flat, p = structuredClone(base)) {
  let i = 0;
  for (const k of KEYS) if (typeof p[k] === 'number') p[k] = flat[i++]; else for (let j = 0; j < p[k].length; j++) p[k][j] = flat[i++];
  return p;
}
