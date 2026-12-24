import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { findAnchor } from '../src/sim/anchor.js';
import { FOOT, GRAVITY, Player, RADIUS, STEP } from '../src/sim/player.js';
import { Rope } from '../src/sim/rope.js';
import { World } from '../src/sim/world.js';

const v = (x, y, z) => new Vector3(x, y, z);
const idle = { move: { x: 0, y: 0 }, look: v(0, 0, -1), rope: false, jump: false, dive: false, reel: false };
const run = (player, seconds, input = idle, each) => {
  for (let i = 0; i < seconds / STEP; i++) { player.step(typeof input === 'function' ? input(player) : input); each?.(player); }
};
const energy = (p) => 0.5 * p.vel.lengthSq() + GRAVITY * p.pos.y;
const hang = (player, anchor) => { player.assist = false; player.rope = new Rope(anchor, player.pos); player.state = 'swing'; };

describe('World', () => {
  const w = new World();
  w.add(10, 0, -5, 20, 50, 5);
  it('hits the near face with its normal', () => {
    const hit = w.raycast(v(0, 10, 0), v(1, 0, 0), 100);
    expect(hit.t).toBeCloseTo(10);
    expect(hit.normal.toArray()).toEqual([-1, 0, 0]);
  });
  it('misses past max range and beside the box', () => {
    expect(w.raycast(v(0, 10, 0), v(1, 0, 0), 9)).toBeNull();
    expect(w.raycast(v(0, 10, 8), v(1, 0, 0), 100)).toBeNull();
  });
  it('agrees with brute force across grid cells', () => {
    const many = new World();
    let s = 7;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 300; i++) { const x = rnd() * 800 - 400, z = rnd() * 800 - 400; many.add(x, 0, z, x + 5 + rnd() * 60, rnd() * 100, z + 5 + rnd() * 60); }
    const flat = new World();
    for (let i = 0; i < 300; i++) {
      const o = v(rnd() * 800 - 400, 110 * rnd(), rnd() * 800 - 400), d = v(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
      let best = 500;
      for (const b of many.boxes) {
        const one = new World(); one.add(...b.min.toArray(), ...b.max.toArray());
        best = Math.min(best, one.raycast(o, d, 500)?.t ?? 500);
      }
      expect(many.raycast(o, d, 500)?.t ?? 500).toBeCloseTo(best, 6);
    }
    expect(flat.raycast(v(0, 0, 0), v(0, 1, 0), 50)).toBeNull();
  });
});

describe('pendulum', () => {
  it('conserves energy apart from drag', () => {
    const p = new Player(new World(), v(20, 100, 0));
    hang(p, v(0, 120, 0));
    let work = 0, last = energy(p);
    const start = last;
    run(p, 30, { ...idle, rope: true }, () => { work += (GRAVITY * p.speed ** 3) / 120 ** 2 * STEP; last = energy(p); });
    expect(Math.abs(last + work - start) / (GRAVITY * 28)).toBeLessThan(0.02);
  });
  it('keeps the rope inextensible', () => {
    const p = new Player(new World(), v(30, 100, 0));
    p.vel.set(0, 0, 35);
    hang(p, v(0, 130, 0));
    const length = p.rope.length;
    run(p, 20, { ...idle, rope: true }, () => expect(p.pos.distanceTo(v(0, 130, 0))).toBeLessThanOrEqual(length + 1e-3));
  });
  it('keeps full momentum on release and throws the hero onward on the way up', () => {
    const p = new Player(new World(), v(30, 100, 0));
    hang(p, v(0, 130, 0));
    run(p, 1.2, { ...idle, rope: true });
    const before = p.vel.clone();
    p.step(idle);
    expect(p.vel.dot(before) / before.length()).toBeGreaterThan(before.length() - GRAVITY * STEP * 1.5);
    expect(p.vel.distanceTo(before)).toBeLessThan(8);
    expect(p.state).toBe('air');
  });
  it('gains speed when the rope is shortened', () => {
    const fast = [false, true].map((reel) => {
      const p = new Player(new World(), v(0, 60, 0));
      p.vel.set(25, 0, 0);
      hang(p, v(0, 100, 0));
      run(p, 0.6, { ...idle, rope: true, reel });
      return energy(p);
    });
    expect(fast[1]).toBeGreaterThan(fast[0] * 1.05);
  });
});

describe('rope', () => {
  it('wraps a corner, conserves total length and unwraps', () => {
    const w = new World();
    w.add(0, 0, 0, 20, 100, 20);
    const rope = new Rope(v(10, 50, -0.05), v(-10, 50, -10));
    const length = rope.length;
    let body = v(-10, 50, -10);
    const go = (to) => { for (let i = 1, from = body.clone(); i <= 60; i++) { const next = from.clone().lerp(to, i / 60); rope.update(w, body, next); body = next; } };
    go(v(-10, 50, 10));
    expect(rope.points).toHaveLength(2);
    expect(rope.pivot.x).toBeCloseTo(-0.04);
    expect(rope.pivot.z).toBeCloseTo(-0.04);
    expect(rope.length).toBeCloseTo(length, 5);
    go(v(-10, 50, -10));
    expect(rope.points).toHaveLength(1);
    expect(rope.length).toBeCloseTo(length, 5);
  });
  it('never crosses a building while swinging around it', () => {
    const w = new World();
    w.add(-8, 0, -8, 8, 90, 8);
    const p = new Player(w, v(-30, 60, -12));
    p.vel.set(20, 0, 0);
    hang(p, v(-8.05, 88, 0));
    p.rope.points[0].set(-8.05, 88, 0);
    run(p, 12, { ...idle, rope: true }, () => {
      const pts = [...p.rope.points, p.pos];
      for (let i = 1; i < pts.length; i++) expect(w.clear(pts[i - 1], pts[i], 0.12)).toBe(true);
    });
  });
});

describe('collision', () => {
  it('does not tunnel through a thin wall at any speed', () => {
    for (const speed of [30, 90, 250]) {
      const w = new World();
      w.add(-50, 0, -20, 50, 200, -19.7);
      const p = new Player(w, v(0, 100, 0));
      p.vel.set(0, 0, -speed);
      run(p, 1.5, idle, () => expect(p.pos.z).toBeGreaterThan(-19.7 + RADIUS - 0.02));
    }
  });
  it('lands and stands', () => {
    const w = new World();
    w.add(-50, 0, -50, 50, 10, 50);
    const p = new Player(w, v(0, 40, 0));
    run(p, 4);
    expect(p.state).toBe('ground');
    expect(p.pos.y).toBeCloseTo(10 + FOOT, 1);
  });
  it('reaches a higher terminal speed in a dive', () => {
    const [fall, dive] = [false, true].map((d) => { const p = new Player(new World(), v(0, 9000, 0)); run(p, 12, { ...idle, dive: d, look: v(0, -1, 0) }); return p.speed; });
    expect(fall).toBeLessThan(57);
    expect(dive).toBeGreaterThan(75);
  });
  it('runs up a wall and pushes off it', () => {
    const w = new World();
    w.add(-50, 0, -20, 50, 200, -10);
    const p = new Player(w, v(0, 60, 0));
    p.vel.set(0, 0, -20);
    const into = { ...idle, move: { x: 0, y: 1 } };
    run(p, 1.2, into);
    expect(p.state).toBe('wall');
    expect(p.vel.y).toBeGreaterThan(3);
    p.step({ ...into, jump: true });
    expect(p.vel.z).toBeGreaterThan(5);
  });
});

describe('launch', () => {
  it('a rope shot from the ground lifts the hero into a swing', () => {
    const w = new World();
    w.add(-200, -5, -400, 200, 0, 200);
    w.add(8, 0, -400, 60, 70, 200);
    const p = new Player(w, v(0, FOOT, 0)), forward = { ...idle, move: { x: 0, y: 1 } };
    run(p, 0.5, forward);
    expect(p.state).toBe('ground');
    run(p, 1.5, { ...forward, rope: true });
    expect(p.state).toBe('swing');
    expect(p.pos.y).toBeGreaterThan(4);
  });
});

describe('findAnchor', () => {
  it('refuses to shoot into empty sky', () => {
    const w = new World();
    w.add(-200, 0, -200, 200, 10, 200);
    expect(findAnchor(w, v(0, 60, 0), v(0, 0, -20), v(0, 0.5, -0.86))).toBeNull();
  });
  it('returns a visible point on a real surface', () => {
    const w = new World();
    for (let z = 0; z > -400; z -= 60) { w.add(11, 0, z - 50, 60, 90, z); w.add(-60, 0, z - 50, -11, 70, z); }
    for (let z = 0; z > -300; z -= 17) {
      const pos = v(2, 40, z), a = findAnchor(w, pos, v(0, -5, -25), v(0, 0, -1));
      expect(a).not.toBeNull();
      expect(w.near(a.point, 0.05).length).toBeGreaterThan(0);
      expect(w.clear(pos, a.point)).toBe(true);
    }
  });
});
