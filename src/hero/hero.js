/**
 * The hero: chooses poses from the physics state, springs between them, aligns the body with the rope or
 * the flight path and keeps the hand on the rope. Reads `Player`, never writes to it.
 */
import { Group, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FOOT } from '../sim/player.js';
import { dress } from './look.js';
import { metres, play, seconds } from './clips.js';
import { POSES, SIZE, accumulate, unpack } from './poses.js';
import { Rig } from './rig.js';
import { Sash } from './sash.js';

const UP = new Vector3(0, 1, 0), STILL = new Quaternion(), m = new Matrix4(), a = new Vector3(), b = new Vector3(), c = new Vector3();
const smooth = (lo, hi, x) => { const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo))); return t * t * (3 - 2 * t); };

/** Captured tricks after a release, in the order they are shown. */
const TRICKS = ['front', 'corkscrew', 'side', 'back'];
/** Entries of the pose vector: pelvis height and pitch of the spine. */
const LIFT = 0, SPINE = 4;
/** What a taut rope does to the body: chest forward, head back, free arm and legs flung behind (per second). */
const YANK = new Float32Array(SIZE);
[[1, -5], [4, -6], [7, -6], [10, 5], [14, 3], [15, -7], [27, -6], [30, -9], [29, 3]].forEach(([i, v]) => { YANK[i] = v; });

/** Orientation with the head along `up`, chest facing as close to `front` as possible. */
function facing(up, front, out) {
  const y = a.copy(up).normalize(), z = b.copy(front).addScaledVector(y, -front.dot(y));
  if (z.lengthSq() < 1e-6) return out;
  z.normalize();
  return out.setFromRotationMatrix(m.makeBasis(c.crossVectors(y, z), y, z));
}

export class Hero {
  group = new Group();
  /** Where the rope is held, world space. */
  grip = new Vector3();
  #flat = new Float32Array(SIZE);
  #rate = new Float32Array(SIZE);
  #goal = new Float32Array(SIZE);
  #aim = new Quaternion();
  #yaw = new Vector3(0, 0, -1);
  /** Fraction of the current run cycle. */
  #phase = 0;
  #hold = { L: 0, R: 0 };
  #side = 'R';
  /** Captured move in progress: `{ name, u, rate, swap, turns }`. */
  #move = null;
  #turn = new Quaternion();
  #landed = 1;
  #tricks = 0;
  /** Counts flights and swings, so that successive ones pick different poses. */
  #take = 0;
  /** Seconds of free flight since the last change of pose. */
  #beat = 0;
  #shot = 9;
  #time = 0;
  /** Where the legs are in the swing, 0 trailing behind .. 1 kicked up in front, and how fast they get there. */
  #whip = 0.2;
  #whipRate = 0;

  static async load() {
    const { scene } = await new GLTFLoader().loadAsync('hero.glb');
    return new Hero(scene);
  }

  constructor(model) {
    this.rig = new Rig(model);
    dress(model);
    model.position.y = -FOOT;
    this.group.add(model);
    this.sash = new Sash();
    accumulate(this.#flat, POSES.perch, 1);
  }

  /** Starts a captured move `pace` times faster than it was performed. */
  #perform(name, pace, turns = true) {
    this.#move = { name, u: 0, rate: pace / seconds(name), swap: this.#take % 2 === 1, turns };
  }

  /** Kicks the springs so that the whole body answers a jerk of the rope or the ground. */
  #jolt(pose, k) { accumulate(this.#rate, pose, k, this.#side === 'L'); }

  /** Feeds one-off physics events; call once per tick. */
  on(event, player) {
    const { vel } = player, flat = Math.hypot(vel.x, vel.z);
    if (event.type === 'shoot') { this.#side = this.#side === 'R' ? 'L' : 'R'; this.#shot = 0; }
    if (event.type === 'release' || event.type === 'jump') this.#take++;
    if (event.type === 'release' && !this.#move && vel.y > 5 && player.speed > 17) this.#perform(TRICKS[this.#tricks++ % TRICKS.length], 0.95);
    if (event.type === 'jump' && !this.#move && flat > 4) this.#perform('leap', 0.9, false);
    if (event.type === 'attach') { this.#jolt(YANK, Math.min(1, player.speed / 30)); this.#whip = Math.min(this.#whip, 0.25); }
    if (event.type === 'attach' || event.type === 'land' || event.type === 'wall') this.#move = null;
    if (event.type === 'land') {
      if (flat > 7 && event.impact > 9) this.#perform('roll', 1.15);
      else this.#landed = Math.min(0.2, 0.35 - event.impact / 60);
    }
  }

  /** A long flight never freezes: the pose changes on every beat, and high above the street a fall turns into a trick. */
  #flight({ diving, stateTime, vel, pos }, dt) {
    this.#beat = this.#move || diving || stateTime < 0.3 ? 0 : this.#beat + dt;
    if (this.#beat < 0.75) return;
    this.#beat = 0;
    this.#take++;
    if (vel.y > -26 && pos.y > 30) this.#perform(TRICKS[this.#tricks++ % TRICKS.length], 0.85);
  }

  #blend(p, player, pos, dt) {
    const { vel, state } = player, flat = Math.hypot(vel.x, vel.z), goal = this.#goal.fill(0), swap = this.#side === 'L', grounded = state === 'ground' || state === 'wall';
    this.#landed += dt;
    this.#shot += dt;
    this.#time += dt;
    this.#turn.identity();
    let drop = 0, moving = 0;
    if (this.#move) {
      const m = this.#move;
      m.u += m.rate * dt;
      moving = smooth(0, 0.13, m.u) * smooth(1, 0.8, m.u);
      drop = moving * play(m.name, m.u, goal, moving, { swap: m.swap, turn: m.turns ? this.#turn : undefined });
      this.#turn.slerp(STILL, 1 - moving);
      if (m.u >= 1) this.#move = null;
    }
    // Poses are drawn for a right-handed hold; `take` picks a variant when there are several.
    const rest = 1 - moving, add = (x, w) => { if (w * rest > 1e-3) accumulate(goal, Array.isArray(x[0]) ? x[this.#take % x.length] : x, w * rest, swap); };
    if (grounded) {
      const speed = state === 'wall' ? vel.length() : flat, run = smooth(0.8, 4, speed), sprint = smooth(4, 9, speed);
      this.#phase += speed * dt / (metres('jog') + (metres('sprint') - metres('jog')) * sprint) + (speed < 4 ? 0.4 * dt : 0);
      const crouch = state === 'ground' ? 1 - smooth(0.25, 0.7, this.#landed) : 0, perched = state === 'ground' && pos.y > 24 ? smooth(0.5, 0.9, player.stateTime) : 0;
      const go = run * (1 - crouch) * rest;
      play('jog', this.#phase, goal, go * (1 - sprint), { loop: true });
      play('sprint', this.#phase, goal, go * sprint, { loop: true });
      add(POSES.land, crouch);
      add(POSES.perch, (1 - run) * (1 - crouch) * perched);
      add(POSES.stand, (1 - run) * (1 - crouch) * (1 - perched));
      // Breathing.
      goal[SPINE] += Math.sin(this.#time * 2.1) * 0.025 * (1 - run);
      goal[LIFT] += Math.sin(this.#time * 2.1 + 0.6) * 0.006 * (1 - run);
    } else if (state === 'water') add(POSES.swim, 1);
    else if (state === 'swing') {
      const pace = smooth(5, 16, player.speed), slope = vel.y / Math.max(player.speed, 4), rope = player.rope.pivot, ahead = flat > 1 ? ((pos.x - rope.x) * vel.x + (pos.z - rope.z) * vel.z) / flat / Math.max(pos.distanceTo(rope), 1) : 0, climb = player.reeling ? 0.7 : 0, active = pace * (1 - climb);
      // The legs are a second pendulum: they lag through the bottom of the arc and overshoot at the top.
      this.#whipRate += ((0.42 + slope * 0.6 + ahead * 0.65 - this.#whip) * 90 - this.#whipRate * 9) * dt;
      this.#whip += this.#whipRate * dt;
      const w = this.#whip, up = smooth(0.42, 0.8, w), down = smooth(0.4, 0.12, w);
      add(POSES.climb, climb);
      add(POSES.hang, (1 - pace) * (1 - climb));
      play('swing', w, goal, active * 0.42, { swap });
      add(POSES.trail, active * down * 0.58);
      add(POSES.arch, active * (1 - up) * (1 - down) * 0.58);
      add(POSES.kick, active * up * 0.58);
    } else {
      const dive = player.diving ? smooth(0, 0.18, player.stateTime) : 0, fall = smooth(-3, -15, vel.y), rise = smooth(-4, 6, vel.y), aim = smooth(0.42, 0.22, this.#shot), free = (1 - dive) * (1 - aim);
      this.#flight(player, dt);
      add(POSES.shoot, aim * (1 - dive));
      add(POSES.dive, dive);
      add(POSES.spread, free * fall);
      add(POSES.leap, free * (1 - fall) * rise);
      add(POSES.drop, free * (1 - fall) * (1 - rise));
    }
    // Limbs tremble in the wind.
    if (!grounded) for (let i = 0, k = 0.0011 * Math.min(player.speed, 45) * rest; i < SIZE; i++) goal[i] += Math.sin(this.#time * (9 + i % 5) + i * 2.4) * k;
    // Springs give every transition weight; in the air they are loose enough to overshoot, captured moves are followed closely.
    const loose = grounded ? 26 : this.#shot < 0.3 ? 19 : 13, w = loose + (38 - loose) * Math.max(moving, grounded ? smooth(3, 8, flat) : 0), damping = grounded || moving > 0.5 ? 2 : 1.35;
    for (let i = 0, n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n; i < n; i++) for (let k = 0; k < SIZE; k++) {
      this.#rate[k] += ((goal[k] - this.#flat[k]) * w * w - damping * w * this.#rate[k]) * h;
      this.#flat[k] += this.#rate[k] * h;
    }
    this.group.quaternion.copy(this.#aim).multiply(this.#turn);
    this.group.position.copy(pos).addScaledVector(UP, drop);
    this.group.updateMatrixWorld();
    return unpack(this.#flat, p);
  }

  #orient(player, pos, dt) {
    const { vel, state, rope } = player, speed = player.speed, up = new Vector3().copy(UP), front = new Vector3();
    if (Math.hypot(vel.x, vel.z) > 1.2) this.#yaw.set(vel.x, 0, vel.z).normalize();
    front.copy(this.#yaw);
    if (state === 'swing' && rope) {
      up.subVectors(rope.pivot, pos).normalize();
      // Near the top of the arc the body lags the rope slightly, legs first.
      up.addScaledVector(vel, 0.011).normalize();
    } else if (state === 'wall') {
      up.copy(player.wallNormal).multiplyScalar(0.8).addScaledVector(UP, 0.45).normalize();
      if (speed > 1) front.copy(vel).normalize();
    } else if (state === 'air') {
      if (player.diving && speed > 4) { up.copy(vel).normalize(); front.copy(this.#yaw).addScaledVector(UP, -0.6); if (up.y < -0.75) front.copy(this.#yaw).negate().lerp(this.#yaw, 1 - smooth(0.75, 0.95, -up.y)).setY(-0.1); }
      else {
        const fall = smooth(-4, -20, vel.y), lean = smooth(4, 30, Math.hypot(vel.x, vel.z)) * 0.75;
        up.addScaledVector(this.#yaw, lean + fall * 2.6).normalize();
        front.copy(this.#yaw).addScaledVector(UP, -fall * 2.5);
      }
    }
    const target = facing(up, front, new Quaternion().copy(this.#aim));
    this.#aim.slerp(target, 1 - Math.exp(-dt * (state === 'swing' ? 11 : state === 'air' ? 6.5 : 14)));
  }

  #pose = unpack(new Float32Array(SIZE));

  /** @param {Vector3} pos interpolated body centre */
  update(player, pos, dt) {
    const { group, rig } = this, { rope, shot } = player;
    this.#orient(player, pos, dt);
    const pose = this.#blend(this.#pose, player, pos, dt), holds = {}, inverse = new Matrix4().copy(group.matrixWorld).invert();
    const target = rope?.pivot ?? shot?.target;
    for (const s of ['L', 'R']) {
      const main = target && s === this.#side, second = rope && !main && player.reeling;
      this.#hold[s] += ((main ? 1 : second ? 0.96 : 0) - this.#hold[s]) * (1 - Math.exp(-dt * (main ? 24 : 7)));
      if (this.#hold[s] < 0.01 || !target) { if (!target) this.#hold[s] *= Math.exp(-dt * 10); if (!target) continue; }
      // The point of the rope line that this arm can just reach; the second hand grips lower.
      const arm = rig.limbs[`arm${s}`], shoulder = rig.bones[arm.a].pos.clone();
      shoulder.y -= FOOT;
      const from = new Vector3(), dir = target.clone().applyMatrix4(inverse).sub(from).normalize(), reach = arm.length * (main ? 0.975 : 0.72);
      const rel = from.clone().sub(shoulder), half = rel.dot(dir), t = -half + Math.sqrt(Math.max(0, half * half - rel.lengthSq() + reach * reach));
      const at = from.addScaledVector(dir, t);
      at.y += FOOT;
      holds[s] = { at, weight: this.#hold[s] };
    }
    // Look where the flight goes while hanging on the rope.
    rig.apply(pose, holds);
    group.updateMatrixWorld(true);
    const world = (p) => p.setY(p.y - FOOT).applyMatrix4(group.matrixWorld), hand = rig.bones[`hand${this.#side}`], tip = rig.bones[`fingers${this.#side}`];
    this.grip.copy(world(hand.pos.clone().lerp(tip.pos.copy(tip.offset).applyQuaternion(hand.delta).add(hand.pos), 0.85)));
    const { neck } = rig.bones, roots = [0.035, -0.035].map((x) => world(new Vector3(x, 0.045, -0.115).applyQuaternion(neck.delta).add(neck.pos)));
    this.sash.update(roots, c.set(1, 0, 0).applyQuaternion(group.quaternion).clone(), player.vel, dt);
  }
}
