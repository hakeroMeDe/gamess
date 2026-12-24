/**
 * The hero's body: a capsule integrated at a fixed 120 Hz.
 *
 * `Player.step(input)` advances one tick; `events` lists what happened during it (jump, attach,
 * release, land, wall, splash) for the camera, animation and audio. While the rope is taut the body
 * moves along the exact arc of the pendulum, so swinging neither gains nor loses energy except
 * through drag, reeling and the player's own effort.
 */
import { Vector3 } from 'three';
import { findAnchor } from './anchor.js';
import { Rope } from './rope.js';

export const STEP = 1 / 120;
/** Arcade-scaled gravity: 1.7 g keeps pendulum periods close to the reference pacing. */
export const GRAVITY = 16.7;
export const RADIUS = 0.4;
/** Half length of the capsule's inner segment; feet are at `pos.y - FOOT`. */
export const HALF = 0.55;
export const FOOT = HALF + RADIUS;
export const WATER = 0;

const ROPE_SPEED = 260;
const REEL_SPEED = 11;
const MIN_ROPE = 8;
const CLEARANCE = 3.5;
const RUN = 11;
/** Player effort while swinging and the cap of the sideways alignment assist, m/s². */
const PUMP = 9;
const ALIGN = 13;
const TERMINAL = { spread: 66, fall: 56, dive: 96, swing: 120 };
/** Extra speed, m/s, that a well-timed release on the way up throws the hero forward with. */
const THROW = 7;
const UP = new Vector3(0, 1, 0);

const boxes = [], accel = new Vector3(), radial = new Vector3(), tangent = new Vector3(), prev = new Vector3(), tmp = new Vector3();

export class Player {
  pos = new Vector3();
  vel = new Vector3();
  /** 'air' | 'swing' | 'ground' | 'wall' | 'water' */
  state = 'air';
  rope = null;
  /** Rope in flight: { target, normal, t } where t is the travelled distance. */
  shot = null;
  /** Rope tension in g, 0 when slack. */
  tension = 0;
  wallNormal = new Vector3();
  floor = null;
  diving = false;
  /** Sideways flight assist; off leaves the bare pendulum. */
  assist = true;
  reeling = false;
  airTime = 0;
  stateTime = 0;
  events = [];
  /** Horizontal normal of the wall touched this tick, zero if none. */
  wallTouch = new Vector3();
  /** Strongest closing speed absorbed by a collision this tick. */
  impact = 0;
  #wallStamina = 1;
  #wallCooldown = 0;
  #launch = 0;
  #held = { rope: false, jump: false };

  constructor(world, spawn) {
    this.world = world;
    this.pos.copy(spawn);
  }

  get speed() { return this.vel.length(); }

  /**
   * @param {{move: {x: number, y: number}, look: Vector3, rope: boolean, jump: boolean, dive: boolean, reel: boolean}} input
   *   `move` is camera-relative (y forward), `look` the unit camera direction.
   */
  step(input) {
    this.events.length = 0;
    const jump = input.jump && !this.#held.jump, shoot = input.rope && !this.#held.rope;
    this.#held.rope = input.rope;
    this.#held.jump = input.jump;
    this.diving = input.dive && this.state === 'air';
    this.stateTime += STEP;
    this.#wallCooldown -= STEP;
    this.#launch -= STEP;

    if (shoot) this.#fire(input);
    if (!input.rope) this.#release();
    if (this.shot && (this.shot.t += ROPE_SPEED * STEP) >= this.shot.target.distanceTo(this.pos)) this.#attach();
    if (jump) this.#jump();

    const wish = this.#wish(input);
    if (this.state === 'ground') this.#ground(wish);
    else if (this.state === 'wall') this.#wall(wish, input);
    else this.#air(wish, input);

    const n = Math.max(1, Math.ceil((this.speed * STEP) / (RADIUS * 0.5)));
    this.floor = null;
    this.wallTouch.set(0, 0, 0);
    this.impact = 0;
    for (let i = 0; i < n; i++) this.#move(STEP / n);
    this.#transition(wish);
    this.airTime = this.state === 'air' || this.state === 'swing' ? this.airTime + STEP : 0;
  }

  #set(state) {
    if (this.state === state) return;
    this.state = state;
    this.stateTime = 0;
  }

  /** Camera-relative stick to a horizontal world vector of length ≤ 1. */
  #wish({ move, look }) {
    const f = new Vector3(look.x, 0, look.z).normalize();
    return new Vector3(f.x * move.y - f.z * move.x, 0, f.z * move.y + f.x * move.x).clampLength(0, 1);
  }

  #fire({ look }) {
    const found = findAnchor(this.world, this.pos, this.vel, look);
    if (!found) return this.events.push({ type: 'miss' });
    this.shot = { target: found.point, normal: found.normal, t: 0 };
    this.events.push({ type: 'shoot', point: found.point });
  }

  #attach() {
    const { target } = this.shot;
    this.shot = null;
    if (!this.world.clear(target, this.pos)) return this.events.push({ type: 'miss' });
    this.rope = new Rope(target, this.pos);
    if (this.state !== 'air') {
      // Off the ground the legs push and the winch pulls until there is room to swing.
      this.vel.y = Math.max(this.vel.y, 10);
      this.#launch = 1.1;
    }
    this.#set('swing');
    this.events.push({ type: 'attach', point: target });
  }

  #release() {
    this.shot = null;
    if (!this.rope) return;
    this.rope = null;
    this.tension = 0;
    if (this.state === 'swing') {
      const flat = Math.hypot(this.vel.x, this.vel.z), k = Math.min(1, Math.max(0, this.vel.y / 8)) * Math.min(1, flat / 14) * Math.max(0, 1 - this.speed / 58);
      if (k) { this.vel.x += (this.vel.x / flat) * THROW * k; this.vel.z += (this.vel.z / flat) * THROW * k; this.vel.y += THROW * 0.35 * k; }
      this.#set('air');
    }
    this.events.push({ type: 'release', speed: this.speed });
  }

  #jump() {
    if (this.state === 'ground') this.vel.y = 9.5 + 0.12 * Math.hypot(this.vel.x, this.vel.z);
    else if (this.state === 'water') this.vel.y = 9;
    else if (this.state === 'wall') this.vel.addScaledVector(this.wallNormal, 10).add(tmp.set(0, 7, 0));
    else if (this.state === 'swing') { this.#release(); this.vel.y += 4.5; }
    else return;
    this.#wallCooldown = 0.35;
    this.#set('air');
    this.events.push({ type: 'jump' });
  }

  #ground(wish) {
    const k = 1 - Math.exp(-(wish.lengthSq() ? 9 : 12) * STEP);
    this.vel.x += (wish.x * RUN - this.vel.x) * k;
    this.vel.z += (wish.z * RUN - this.vel.z) * k;
    this.vel.y -= GRAVITY * STEP;
    this.#wallStamina = 1;
  }

  #wall(wish, { look }) {
    const n = this.wallNormal;
    this.#wallStamina = Math.max(0, this.#wallStamina - STEP / 2.6);
    const into = -wish.dot(n), side = wish.clone().addScaledVector(n, into);
    const target = side.multiplyScalar(RUN + 3).addScaledVector(UP, Math.max(into, wish.lengthSq() * 0.35) * (12 + 4 * look.y) * this.#wallStamina);
    target.y -= (1 - this.#wallStamina) * 9;
    const k = 1 - Math.exp(-5 * STEP);
    this.vel.lerp(target, k).addScaledVector(n, -2.5 * STEP * 60 * k);
  }

  #air(wish, input) {
    const { vel, rope } = this;
    accel.set(0, -GRAVITY, 0);
    const speed = vel.length();
    const terminal = this.state === 'swing' ? TERMINAL.swing : this.diving ? TERMINAL.dive : wish.lengthSq() ? TERMINAL.spread : TERMINAL.fall;
    accel.addScaledVector(vel, (-GRAVITY * speed) / terminal ** 2);
    // In a dive the body works as a lifting surface: it bends the path towards the view without thrust.
    if (this.diving && speed > 1) {
      tmp.copy(vel).divideScalar(speed);
      accel.addScaledVector(tmp.multiplyScalar(-input.look.dot(tmp)).add(input.look), Math.min(speed * 0.35, 14));
    }
    this.reeling = false;
    if (rope) {
      // Pumping: the hero kicks along the arc, never against it.
      radial.subVectors(this.pos, rope.pivot).normalize();
      tangent.copy(wish).addScaledVector(radial, -wish.dot(radial));
      accel.addScaledVector(tangent, PUMP);
      if (this.assist) this.#align(tmp.copy(wish.lengthSq() ? wish : input.look).setY(0).normalize());
      const ground = this.#groundBelow(rope.pivot);
      const tooLong = rope.pivot.y - rope.free < ground + CLEARANCE && rope.free > MIN_ROPE;
      this.reeling = input.reel || tooLong || this.#launch > 0;
    } else {
      // Steering in free flight redirects momentum instead of adding speed out of nothing.
      const flat = Math.hypot(vel.x, vel.z);
      accel.addScaledVector(wish, flat < 14 ? 11 : 6);
      if (flat > 14) {
        const along = (wish.x * vel.x + wish.z * vel.z) / flat;
        if (this.assist && wish.lengthSq()) this.#align(tmp.copy(wish).normalize(), 8);
        if (along > 0) accel.x -= (vel.x / flat) * along * 6, accel.z -= (vel.z / flat) * along * 6;
      }
    }
  }

  /** Alignment assist: a bounded sideways force that holds the flight plane the player asked for. */
  #align(f, cap = ALIGN) {
    const drift = this.vel.z * f.x - this.vel.x * f.z;
    const hold = Math.max(-cap, Math.min(cap, -drift * 3 - this.#wallAvoid(f)));
    accel.x -= f.z * hold;
    accel.z += f.x * hold;
  }

  /** Signed push away from a wall closer than 5 m on either side of the heading `f`. */
  #wallAvoid(f) {
    let push = 0;
    for (const s of [-1, 1]) {
      const hit = this.world.raycast(this.pos, radial.set(-f.z * s, 0, f.x * s), 5);
      if (hit) push += s * (5 - hit.t) * 4;
    }
    return push;
  }

  #groundBelow(p) {
    const hit = this.world.raycast(tmp.set(this.pos.x * 0.5 + p.x * 0.5, this.pos.y, this.pos.z * 0.5 + p.z * 0.5), UP.clone().negate(), 200);
    return Math.max(WATER, hit ? hit.point.y : WATER);
  }

  /** One collision-safe substep: moves less than half a radius, so nothing can be skipped. */
  #move(dt) {
    const { pos, vel, rope } = this, airborne = this.state === 'air' || this.state === 'swing';
    prev.copy(pos);
    if (airborne) vel.addScaledVector(accel, dt / 2);
    this.tension = 0;
    if (rope) this.#swing(rope, dt);
    else pos.addScaledVector(vel, dt);
    if (airborne) vel.addScaledVector(accel, dt / 2);
    if (rope && this.tension) this.#dropRadial(rope, 0);
    this.#collide();
    if (rope) rope.update(this.world, prev, pos);
  }

  #dropRadial(rope, rate) {
    radial.subVectors(this.pos, rope.pivot).normalize();
    const out = this.vel.dot(radial);
    if (out > rate) this.vel.addScaledVector(radial, rate - out);
  }

  /** Pendulum arc while taut, ballistic while slack; the winch always takes up slack. */
  #swing(rope, dt) {
    const { pos, vel } = this, pivot = rope.pivot;
    radial.subVectors(pos, pivot);
    const dist = radial.length();
    radial.divideScalar(dist);
    rope.free = Math.max(MIN_ROPE, Math.min(rope.free, dist));
    const rate = this.reeling && rope.free > MIN_ROPE ? -REEL_SPEED : 0;
    const out = vel.dot(radial);
    tangent.copy(vel).addScaledVector(radial, -out);
    const speed = tangent.length(), pull = (speed * speed) / dist + accel.dot(radial);
    if (dist < rope.free - 1e-4 || out < rate - 1e-3 || (pull < 0 && !rate)) {
      pos.addScaledVector(vel, dt);
      return;
    }
    this.tension = Math.max(pull / GRAVITY, 1e-3);
    const next = Math.max(MIN_ROPE, rope.free + rate * dt);
    if (speed > 1e-6) tangent.divideScalar(speed);
    const angle = (speed * dt) / ((dist + next) / 2), c = Math.cos(angle), s = Math.sin(angle);
    // Shortening the rope conserves angular momentum, so speed scales with the length ratio.
    const spun = speed * Math.min(dist / next, 1.05);
    vel.copy(radial).multiplyScalar(-s * spun).addScaledVector(tangent, c * spun);
    radial.multiplyScalar(c).addScaledVector(tangent, s);
    vel.addScaledVector(radial, rate);
    pos.copy(pivot).addScaledVector(radial, next);
    rope.free = next;
  }

  #collide() {
    const { pos, vel } = this;
    this.world.near(pos, 2, boxes);
    for (const b of boxes) {
      const y = Math.min(Math.max(pos.y, b.min.y - HALF), b.max.y + HALF);
      tmp.set(pos.x - Math.min(Math.max(pos.x, b.min.x), b.max.x), pos.y - y, pos.z - Math.min(Math.max(pos.z, b.min.z), b.max.z));
      const d = tmp.length();
      if (d >= RADIUS) continue;
      if (d > 1e-6) {
        tmp.divideScalar(d);
        pos.addScaledVector(tmp, RADIUS - d);
      } else {
        const push = [b.min.x - pos.x, b.max.x - pos.x, b.min.y - HALF - pos.y, b.max.y + HALF - pos.y, b.min.z - pos.z, b.max.z - pos.z];
        const k = push.reduce((m, v, i) => (Math.abs(v) < Math.abs(push[m]) ? i : m), 0);
        tmp.set(0, 0, 0).setComponent(k >> 1, Math.sign(push[k]) || 1);
        pos.addScaledVector(tmp, Math.abs(push[k]) + RADIUS);
      }
      const into = vel.dot(tmp);
      if (into < 0) vel.addScaledVector(tmp, -into);
      if (tmp.y > 0.6) this.floor = b;
      else if (Math.abs(tmp.y) < 0.35) this.wallTouch.copy(tmp).setY(0).normalize();
      this.impact = Math.max(this.impact, -into);
    }
  }

  #transition(wish) {
    const { pos, vel, impact, wallTouch: wall } = this;
    if (pos.y - FOOT < WATER - 0.5) {
      if (this.state !== 'water') this.events.push({ type: 'splash', speed: this.speed });
      if (!this.rope) this.#set('water');
      vel.multiplyScalar(Math.exp(-(this.rope ? 0.8 : 2.2) * STEP));
      const depth = Math.min(1, WATER - pos.y + 0.6);
      vel.y += (GRAVITY * 1.6 * Math.max(0, depth) + (this.state === 'water' ? -GRAVITY * 0.2 : 0)) * STEP;
      if (this.state === 'water') vel.addScaledVector(wish, 14 * STEP);
      return;
    }
    // A fast swing may graze a roof without breaking; otherwise touching down ends the swing.
    if (this.floor && !(this.rope && (vel.y > 1 || this.speed > RUN + 3))) {
      if (this.state !== 'ground') this.events.push({ type: 'land', impact });
      if (this.rope) this.#release();
      this.#set('ground');
      return;
    }
    if (this.state === 'ground') {
      const hit = this.world.raycast(pos, UP.clone().negate(), FOOT + 0.35);
      if (hit && vel.y <= 1) { pos.y = hit.point.y + FOOT; vel.y = 0; this.floor = hit.box; return; }
      this.#set('air');
    }
    if (this.state === 'wall') {
      const probe = this.world.raycast(pos, tmp.copy(this.wallNormal).negate(), RADIUS + 0.5);
      if (probe) { if (this.#wallStamina <= 0 && !wish.lengthSq()) this.#set('air'); return; }
      if (vel.y > 1 && wish.dot(this.wallNormal) < 0) vel.addScaledVector(this.wallNormal, -5).setY(Math.max(vel.y, 6));
      this.#set('air');
      this.#wallCooldown = 0.3;
      return;
    }
    if (this.state === 'water') this.#set('air');
    if (wall.lengthSq() && !this.rope && this.#wallCooldown <= 0 && wish.lengthSq() && wish.dot(wall) < 0.3) {
      this.wallNormal.copy(wall);
      // Part of the head-on speed carries the hero up the wall.
      vel.y = Math.min(14, Math.max(vel.y, 0) + impact * 0.5);
      this.#wallStamina = 1;
      this.#set('wall');
      this.events.push({ type: 'wall', impact });
    }
  }
}
