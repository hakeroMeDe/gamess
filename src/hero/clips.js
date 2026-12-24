/**
 * Motion-capture moves built by tools/build_clips.py: runs, somersaults, a roll, a leap and a swing on a bar.
 * A frame is a pose vector (see poses.js), the body's rotation as a quaternion and its drop in metres.
 */
import { Quaternion } from 'three/webgpu';
import { SIZE, accumulate } from './poses.js';
import data from './clips.json';

const other = new Quaternion(), frame = new Float32Array(SIZE + 5);

/** Seconds a clip lasts at natural speed. */
export const seconds = (name) => data[name].seconds;
/** Ground covered by one cycle of a run, metres. */
export const metres = (name) => data[name].metres;

/**
 * Adds `weight` × the clip at `u` (0..1, wraps when `loop`) to the pose vector `out`.
 * @returns {number} drop of the body in metres; `turn`, if given, receives the body's rotation
 */
export function play(name, u, out, weight, { swap = false, loop = false, turn } = {}) {
  const { frames } = data[name], n = loop ? frames.length : frames.length - 1, at = loop ? (((u % 1) + 1) % 1) * n : Math.min(1, Math.max(0, u)) * n;
  const i = Math.min(Math.floor(at), frames.length - 1), a = frames[i], b = frames[loop ? (i + 1) % n : Math.min(i + 1, n)], k = at - i;
  for (let j = 0; j < frame.length; j++) frame[j] = a[j] + (b[j] - a[j]) * k;
  accumulate(out, frame, weight, swap);
  if (turn) {
    turn.fromArray(a, SIZE).slerp(other.fromArray(b, SIZE), k);
    if (swap) { turn.y *= -1; turn.z *= -1; }
  }
  return frame[SIZE + 4];
}
