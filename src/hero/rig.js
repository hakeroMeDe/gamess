/**
 * Drives the hero's skeleton from a pose: torso by forward kinematics, limbs by two-bone IK.
 *
 * For each bone the rig keeps `delta`, its rotation away from the rest pose in model axes (x = hero's left,
 * y = up, z = forward). That makes poses independent of how the bones happen to be oriented.
 */
import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';

const q = new Quaternion(), m = new Matrix4(), X = new Vector3(), Y = new Vector3(), Z = new Vector3();

/** Rotation whose x axis is `dir` and whose y axis is `hinge`, orthogonalised. */
function frame(dir, hinge, out = new Quaternion()) {
  X.copy(dir).normalize();
  Y.copy(hinge).addScaledVector(X, -hinge.dot(X)).normalize();
  return out.setFromRotationMatrix(m.makeBasis(X, Y, Z.crossVectors(X, Y)));
}
const euler = ([pitch, yaw, roll], out) => {
  const cx = Math.cos(pitch / 2), sx = Math.sin(pitch / 2), cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cz = Math.cos(roll / 2), sz = Math.sin(roll / 2);
  return out.set(sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz + sx * sy * cz, cx * cy * cz - sx * sy * sz);
};

export class Rig {
  bones = {};
  #dir = new Vector3();
  #n = new Vector3();
  #v = new Vector3();

  /** @param {import('three').Object3D} root model whose bones are in the rest pose */
  constructor(root) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isBone) return;
      const rest = o.getWorldQuaternion(new Quaternion()), at = o.getWorldPosition(new Vector3());
      this.bones[o.name] = { node: o, rest, at, delta: new Quaternion(), pos: at.clone(), parent: o.parent.isBone ? o.parent.name : null };
    });
    const { bones } = this;
    this.base = root.getWorldQuaternion(new Quaternion()).invert();
    for (const b of Object.values(bones)) b.offset = b.parent ? b.at.clone().sub(bones[b.parent].at) : b.at.clone();
    this.limbs = {};
    for (const s of ['L', 'R']) {
      const side = s === 'L' ? 1 : -1;
      this.limbs[`arm${s}`] = this.#limb(`upperArm${s}`, `foreArm${s}`, `hand${s}`, new Vector3(side * 0.3, 0, -1), side);
      this.limbs[`leg${s}`] = this.#limb(`thigh${s}`, `shin${s}`, `foot${s}`, new Vector3(side * 0.1, 0, 1), side);
      // Finger curl: from the finger direction towards the palm.
      const f = bones[`tips${s}`].at.clone().sub(bones[`fingers${s}`].at).normalize(), thumb = bones[`thumb${s}`].at.clone().sub(bones[`hand${s}`].at);
      const palm = f.clone().cross(thumb.addScaledVector(f, -thumb.dot(f))).multiplyScalar(side).normalize();
      this.limbs[`arm${s}`].curl = f.clone().cross(palm).normalize();
    }
    // Slightly large hands keep gestures readable at a distance.
    for (const s of ['L', 'R']) bones[`hand${s}`].node.scale.setScalar(1.16);
  }

  #limb(a, b, c, pole, side) {
    const [pa, pb, pc] = [a, b, c].map((n) => this.bones[n].at), upper = pb.clone().sub(pa), lower = pc.clone().sub(pb), hinge = upper.clone().cross(pole).normalize();
    return { a, b, c, side, l1: upper.length(), l2: lower.length(), length: upper.length() + lower.length(), upper: frame(upper, hinge).invert(), lower: frame(lower, hinge).invert() };
  }

  /** Sets a bone's model-space rotation as parent × local tweak and places its joint. */
  #turn(name, local) {
    const b = this.bones[name], p = this.bones[b.parent];
    if (p) { b.pos.copy(b.offset).applyQuaternion(p.delta).add(p.pos); b.delta.copy(p.delta); } else b.delta.identity();
    if (local) b.delta.multiply(local);
  }

  /** Two-bone IK in model space: reaches `target`, elbow or knee bends towards `pole`. */
  #reach(limb, target, pole) {
    const a = this.bones[limb.a], b = this.bones[limb.b], c = this.bones[limb.c], { l1, l2 } = limb, dir = this.#dir.subVectors(target, a.pos);
    const d = Math.min(Math.max(dir.length(), Math.abs(l1 - l2) + 0.05), (l1 + l2) * 0.9985);
    dir.normalize();
    const n = this.#n.crossVectors(dir, pole).normalize(), cos = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), sin = Math.sqrt(Math.max(0, 1 - cos * cos));
    const up = this.#v.crossVectors(n, dir);
    const elbow = b.pos.copy(a.pos).addScaledVector(dir, cos * l1).addScaledVector(up, sin * l1);
    c.pos.copy(a.pos).addScaledVector(dir, d);
    a.delta.copy(frame(up.subVectors(elbow, a.pos), n, q)).multiply(limb.upper);
    b.delta.copy(frame(up.subVectors(c.pos, elbow), n, q)).multiply(limb.lower);
  }

  /**
   * @param {object} p pose from `poses.js`
   * @param {{L?: {at: Vector3, weight: number}, R?: {at: Vector3, weight: number}}} holds hand targets in model space, e.g. on the rope
   */
  apply(p, holds = {}) {
    const { bones, limbs } = this, t = new Vector3(), pole = new Vector3(), e = new Quaternion();
    bones.hips.pos.copy(bones.hips.at).setY(bones.hips.at.y + p.lift);
    this.#turn('hips', euler(p.hips, e));
    this.#turn('spine', euler(p.spine, e));
    this.#turn('chest', euler(p.chest, e));
    this.#turn('neck', euler(p.head.map((v) => v * 0.4), e));
    this.#turn('head', euler(p.head.map((v) => v * 0.6), e));
    for (const s of ['L', 'R']) {
      const arm = limbs[`arm${s}`], leg = limbs[`leg${s}`], side = arm.side, hand = p[`hand${s}`], hold = holds[s];
      const chest = bones.chest.delta, pelvis = bones.hips.delta, w = hold?.weight ?? 0;
      // The shoulder girdle follows a raised arm.
      const raise = Math.max(0, hand[1]) * (1 - w) + w;
      this.#turn(`clavicle${s}`, euler([0, side * -0.12 * hand[2], side * 0.42 * raise], e));
      this.#turn(`upperArm${s}`);
      const shoulder = bones[arm.a].pos;
      t.set(side * hand[0], hand[1], hand[2]).multiplyScalar(arm.length).applyQuaternion(chest).add(shoulder);
      if (w > 0) t.lerp(hold.at, w);
      const el = p[`elbow${s}`];
      pole.set(side * el[0], el[1], el[2]).lerp(X.set(side, -0.15, -0.35), w).applyQuaternion(chest);
      this.#reach(arm, t, pole);
      bones[arm.c].delta.copy(bones[arm.b].delta);
      const grip = p[`grip${s}`] * (1 - w) + 1.25 * w;
      this.#turn(`fingers${s}`, e.setFromAxisAngle(arm.curl, grip));
      this.#turn(`tips${s}`, e.setFromAxisAngle(arm.curl, grip * 1.1));
      this.#turn(`thumb${s}`, e.setFromAxisAngle(arm.curl, grip * 0.3));

      this.#turn(leg.a);
      const foot = p[`foot${s}`], knee = p[`knee${s}`];
      t.set(side * foot[0], foot[1], foot[2]).multiplyScalar(leg.length).applyQuaternion(pelvis).add(bones[leg.a].pos);
      this.#reach(leg, t, pole.set(side * knee[0], knee[1], knee[2]).applyQuaternion(pelvis));
      // Feet stay level with the pelvis unless pointed.
      const toe = Math.max(0, Math.min(1, p[`toe${s}`]));
      bones[leg.c].delta.copy(pelvis).multiply(euler([p.lift < -0.2 ? -p.hips[0] : 0, side * 0.12, 0], e)).slerp(bones[leg.b].delta, toe).multiply(e.setFromAxisAngle(X.set(1, 0, 0), toe * 0.55));
      this.#turn(`toes${s}`, e.setFromAxisAngle(X.set(1, 0, 0), -toe * 0.15));
    }
    for (const b of Object.values(bones)) {
      // local = (parent delta · parent rest)⁻¹ · delta · rest
      const n = b.node.quaternion.copy(b.delta).multiply(b.rest);
      if (b.parent) n.premultiply(q.copy(bones[b.parent].delta).multiply(bones[b.parent].rest).invert());
      else { n.premultiply(this.base); b.node.position.copy(b.pos); }
    }
  }
}
