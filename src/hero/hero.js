/**
 * The hero: chooses poses from the physics state, springs between them, aligns the body with the rope or
 * the flight path and keeps the hand on the rope. Reads `Player`, never writes to it.
 */
import { Group, Matrix4, MeshStandardNodeMaterial, Quaternion, TextureLoader, Vector3 } from 'three/webgpu';
import { abs, attribute, cameraPosition, clamp, dot, float, mix, normalWorld, normalize, positionGeometry, positionWorld, pow, smoothstep, step, texture, uv, varying, vec3, bumpMap } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FOOT } from '../sim/player.js';
import { softSky } from '../render/env.js';
import { POSES, SIZE, accumulate, stride, unpack } from './poses.js';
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

function suit() {
  const map = new TextureLoader().load('hero_suit.webp');
  map.flipY = false;
  map.anisotropy = 8;
  const t = texture(map, uv()), kind = varying(attribute('armor', 'float')), plate = step(0.5, kind).mul(step(kind, 1.5)), helmet = step(1.5, kind), g = varying(positionGeometry);
  // Faceplate: a tapering shield of black glass with a fine amber seam; no eyes, no symbols.
  const width = mix(float(0.03), 0.062, smoothstep(1.6, 1.74, g.y)), glass = helmet.mul(step(0.03, g.z)).mul(smoothstep(width.add(0.002), width.sub(0.001), abs(g.x))).mul(smoothstep(1.783, 1.779, g.y));
  const seam = helmet.mul(step(0.03, g.z)).mul(smoothstep(0.0032, 0.0016, abs(abs(g.x).sub(width.add(0.004))))).mul(smoothstep(1.785, 1.78, g.y));
  const cord = t.r.mul(float(1).sub(plate)).mul(float(1).sub(helmet));
  const weave = pow(abs(g.x.add(g.y).mul(900).sin().mul(g.y.sub(g.x).mul(900).sin())), 2).mul(0.12).add(0.94);
  const cloth = mix(vec3(0.045, 0.052, 0.07), vec3(0.014, 0.016, 0.021), t.g).mul(weave);
  const material = new MeshStandardNodeMaterial();
  material.colorNode = mix(mix(mix(cloth, vec3(0.05, 0.052, 0.058), plate), vec3(0.03, 0.033, 0.042), helmet), vec3(0.62, 0.17, 0.025), cord.max(seam)).mul(float(1).sub(glass.mul(0.9)));
  material.roughnessNode = mix(mix(mix(float(0.62), 0.36, plate), 0.42, helmet), 0.06, glass);
  material.metalnessNode = plate.mul(0.55);
  material.normalNode = bumpMap(texture(map, uv()).b.mul(0.05));
  const v = normalize(cameraPosition.sub(positionWorld)), n = normalWorld, ndv = clamp(dot(n, v), 0, 1), r = v.negate().reflect(n);
  // Moonlit rim keeps the silhouette readable; the cords carry a faint glow of their own.
  const rim = pow(float(1).sub(ndv), 3.2).mul(n.y.mul(0.35).add(0.65)), shine = softSky(vec3(r.x, r.y.abs(), r.z));
  material.emissiveNode = vec3(0.12, 0.2, 0.42).mul(rim).mul(1.05).add(shine.mul(mix(rim.mul(0.7).add(plate.max(helmet).mul(0.16)), rim.add(0.25), glass))).add(vec3(1, 0.23, 0.03).mul(cord.mul(0.1).add(seam.mul(0.55))));
  return material;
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

  static async load() {
    const { scene } = await new GLTFLoader().loadAsync('hero.glb');
    return new Hero(scene);
  }

  constructor(model) {
    this.rig = new Rig(model);
    model.traverse((o) => { if (!o.isMesh) return;
      // WGSL forbids the leading underscores glTF requires of custom attributes.
      o.geometry.setAttribute('armor', o.geometry.getAttribute('__armor')).deleteAttribute('__armor');
      o.material = suit();
      o.frustumCulled = false;
     });
    model.position.y = -FOOT;
    this.group.add(model);
    this.sash = new Sash();
    accumulate(this.#flat, POSES.perch, 1);
  }

  /** Feeds one-off physics events; call once per tick. */
  on(event, player) {
    if (event.type === 'shoot') this.#side = this.#side === 'R' ? 'L' : 'R';
    if ((event.type === 'release' || event.type === 'jump') && !this.#flip && player.vel.y > 5 && player.speed > 17) {
      const kind = this.#flips++ % 3;
      this.#flip = { t: 0, span: 0.95, turns: kind === 1 ? -1 : 1, twist: kind === 2 ? 1 : 0 };
    }
    if (event.type === 'attach' || event.type === 'land' || event.type === 'wall') this.#flip = null;
    if (event.type === 'land') this.#landed = Math.min(0.2, 0.35 - event.impact / 60);
  }

  #blend(p, player, pos, dt) {
    const { vel, state } = player, flat = Math.hypot(vel.x, vel.z), goal = this.#goal.fill(0), add = (x, w) => w > 1e-3 && accumulate(goal, x, w);
    const flip = this.#flip ? Math.sin(Math.PI * Math.min(1, this.#flip.t / this.#flip.span)) ** 0.6 : 0;
    this.#landed += dt;
    if (state === 'ground' || state === 'wall') {
      const speed = state === 'wall' ? vel.length() : flat, run = smooth(0.8, 4, speed);
      this.#phase += (speed * 1.15 + 2) * dt;
      const crouch = state === 'ground' ? 1 - smooth(0.25, 0.7, this.#landed) : 0, perched = state === 'ground' && pos.y > 24 ? smooth(0.5, 0.9, player.stateTime) : 0;
      add(stride(this.#phase, smooth(3, 11, speed)), run * (1 - crouch));
      add(POSES.land, crouch);
      add(POSES.perch, (1 - run) * (1 - crouch) * perched);
      add(POSES.stand, (1 - run) * (1 - crouch) * (1 - perched));
    } else if (state === 'water') add(POSES.swim, 1);
    else if (state === 'swing') {
      const pace = smooth(5, 16, player.speed), up = smooth(-0.35, 0.45, vel.y / Math.max(player.speed, 4));
      add(POSES.hang, 1 - pace);
      add(POSES.trail, pace * (1 - up));
      add(POSES.kick, pace * up);
    } else {
      const dive = player.diving ? smooth(0, 0.18, player.stateTime) : 0, fall = smooth(-4, -17, vel.y), rise = smooth(-6, 5, vel.y), rest = (1 - dive) * (1 - flip);
      add(POSES.tuck, flip * (1 - dive));
      add(POSES.dive, dive);
      add(POSES.spread, rest * fall);
      add(POSES.leap, rest * (1 - fall) * rise);
      add(POSES.drop, rest * (1 - fall) * (1 - rise));
    }
    // Critically damped springs give every transition weight without canned blends.
    const w = state === 'ground' || state === 'wall' ? 26 : 13;
    for (let i = 0, n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n; i < n; i++) for (let k = 0; k < SIZE; k++) {
      this.#rate[k] += ((goal[k] - this.#flat[k]) * w * w - 2 * w * this.#rate[k]) * h;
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
        const fall = smooth(-4, -20, vel.y), lean = smooth(4, 30, Math.hypot(vel.x, vel.z)) * 0.35;
        up.addScaledVector(this.#yaw, lean + fall * 3.2).normalize();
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
      const main = target && s === this.#side, second = rope && !main && player.tension > 1.5;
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
    const hips = rig.bones.spine;
    const roots = [0.05, -0.05].map((x) => world(new Vector3(x, 0.015, -0.115).applyQuaternion(hips.delta).add(hips.pos)));
    this.sash.update(roots, c.set(1, 0, 0).applyQuaternion(group.quaternion).clone(), player.vel, dt);
  }
}
