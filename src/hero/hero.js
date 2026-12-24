/**
 * The hero: chooses poses from the physics state, springs between them, aligns the body with the rope or
 * the flight path and keeps the hand on the rope. Reads `Player`, never writes to it.
 */
import { Group, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FOOT } from '../sim/player.js';
import { dress } from './look.js';
import { POSES, SIZE, accumulate, mirror, stride, unpack } from './poses.js';
import { Rig } from './rig.js';
import { Sash } from './sash.js';

const UP = new Vector3(0, 1, 0), m = new Matrix4(), a = new Vector3(), b = new Vector3(), c = new Vector3();
const smooth = (lo, hi, x) => { const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo))); return t * t * (3 - 2 * t); };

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
  #phase = 0;
  #hold = { L: 0, R: 0 };
  #side = 'R';
  #flip = null;
  #landed = 1;
  #flips = 0;
  /** Counts flights and swings, so that successive ones pick different poses. */
  #take = 0;
  #shot = 9;
  #time = 0;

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

  /** Feeds one-off physics events; call once per tick. */
  on(event, player) {
    if (event.type === 'shoot') { this.#side = this.#side === 'R' ? 'L' : 'R'; this.#shot = 0; }
    if (event.type === 'release' || event.type === 'jump') this.#take++;
    if ((event.type === 'release' || event.type === 'jump') && !this.#flip && player.vel.y > 5 && player.speed > 17) {
      const kind = this.#flips++ % 3;
      this.#flip = { t: 0, kind, span: kind === 1 ? 1.1 : 0.95, turns: kind === 1 ? -1 : 1, twist: kind === 2 ? 1 : 0 };
    }
    if (event.type === 'attach' || event.type === 'land' || event.type === 'wall') this.#flip = null;
    if (event.type === 'land') this.#landed = Math.min(0.2, 0.35 - event.impact / 60);
  }

  #blend(p, player, pos, dt) {
    const { vel, state } = player, flat = Math.hypot(vel.x, vel.z), goal = this.#goal.fill(0), swap = this.#side === 'L';
    // Poses are drawn for a right-handed hold; `take` picks a variant when there are several.
    const add = (x, w) => { if (w > 1e-3) { const p = Array.isArray(x) ? x[this.#take % x.length] : x; accumulate(goal, swap ? mirror(p) : p, w); } };
    const flip = this.#flip ? Math.sin(Math.PI * Math.min(1, this.#flip.t / this.#flip.span)) ** 0.6 : 0;
    this.#landed += dt;
    this.#shot += dt;
    this.#time += dt;
    if (state === 'ground' || state === 'wall') {
      const speed = state === 'wall' ? vel.length() : flat, run = smooth(0.8, 4, speed);
      this.#phase += (speed * 1.15 + 2) * dt;
      const crouch = state === 'ground' ? 1 - smooth(0.25, 0.7, this.#landed) : 0, perched = state === 'ground' && pos.y > 24 ? smooth(0.5, 0.9, player.stateTime) : 0;
      accumulate(goal, stride(this.#phase, smooth(3, 11, speed)), run * (1 - crouch));
      add(POSES.land, crouch);
      add(POSES.perch, (1 - run) * (1 - crouch) * perched);
      add(POSES.stand, (1 - run) * (1 - crouch) * (1 - perched));
    } else if (state === 'water') add(POSES.swim, 1);
    else if (state === 'swing') {
      const pace = smooth(5, 16, player.speed), slope = vel.y / Math.max(player.speed, 4), up = smooth(0.08, 0.6, slope), down = smooth(-0.02, -0.55, slope), climb = player.reeling ? 0.7 : 0;
      add(POSES.climb, climb);
      add(POSES.hang, (1 - pace) * (1 - climb));
      add(POSES.trail, pace * down * (1 - climb));
      add(POSES.arch, pace * (1 - up) * (1 - down) * (1 - climb));
      add(POSES.kick, pace * up * (1 - climb));
    } else {
      const dive = player.diving ? smooth(0, 0.18, player.stateTime) : 0, fall = smooth(-3, -15, vel.y), rise = smooth(-4, 6, vel.y), aim = smooth(0.42, 0.22, this.#shot) * (1 - flip), rest = (1 - dive) * (1 - flip) * (1 - aim);
      add(POSES.shoot, aim * (1 - dive));
      if (flip) add(POSES.flip[this.#flip.kind], flip * (1 - dive));
      add(POSES.dive, dive);
      add(POSES.spread, rest * fall);
      add(POSES.leap, rest * (1 - fall) * rise);
      add(POSES.drop, rest * (1 - fall) * (1 - rise));
    }
    // Limbs tremble in the wind.
    if (state === 'air' || state === 'swing') for (let i = 0, k = 0.0011 * Math.min(player.speed, 45); i < SIZE; i++) goal[i] += Math.sin(this.#time * (9 + i % 5) + i * 2.4) * k;
    // Springs give every transition weight; in the air they are loose enough to overshoot.
    const grounded = state === 'ground' || state === 'wall', w = grounded ? 26 : this.#shot < 0.3 ? 19 : 13, damping = grounded ? 2 : 1.45;
    for (let i = 0, n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n; i < n; i++) for (let k = 0; k < SIZE; k++) {
      this.#rate[k] += ((goal[k] - this.#flat[k]) * w * w - damping * w * this.#rate[k]) * h;
      this.#flat[k] += this.#rate[k] * h;
    }
    return unpack(this.#flat, p);
  }

  #orient(player, pos, dt) {
    const { vel, state, rope } = player, speed = player.speed, up = new Vector3().copy(UP), front = new Vector3();
    if (Math.hypot(vel.x, vel.z) > 1.2) this.#yaw.set(vel.x, 0, vel.z).normalize();
    front.copy(this.#yaw);
    if (state === 'swing' && rope) {
      up.subVectors(rope.pivot, pos).normalize();
      // Near the top of the arc the body lags the rope slightly, legs first.
      up.addScaledVector(vel, 0.006).normalize();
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
    this.group.quaternion.copy(this.#aim);
    if (this.#flip) {
      const f = this.#flip;
      f.t += dt;
      const k = smooth(0, 1, f.t / f.span);
      this.group.quaternion.multiply(new Quaternion().setFromAxisAngle(a.set(1, 0, 0), k * Math.PI * 2 * f.turns)).multiply(new Quaternion().setFromAxisAngle(a.set(0, 1, 0), k * Math.PI * 2 * f.twist));
      if (f.t >= f.span) this.#flip = null;
    }
  }

  #pose = unpack(new Float32Array(SIZE));

  /** @param {Vector3} pos interpolated body centre */
  update(player, pos, dt) {
    const { group, rig } = this, { rope, shot } = player;
    this.#orient(player, pos, dt);
    group.position.copy(pos);
    group.updateMatrixWorld();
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
