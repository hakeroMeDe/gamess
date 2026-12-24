/**
 * Chase camera: looks exactly where the player aims, but its body lags behind the hero, banks in turns,
 * widens with speed, tips down over deep streets and never enters a wall.
 */
import { Vector3 } from 'three/webgpu';

const damp = (k, dt) => 1 - Math.exp(-k * dt), DOWN = new Vector3(0, -1, 0);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const v = new Vector3(), right = new Vector3(), dir = new Vector3();

export class ChaseCamera {
  look = new Vector3(0, -0.06, -1).normalize();
  /** Where the camera really points: `look` plus the cinematic tilt. */
  view = new Vector3();
  #focus = new Vector3();
  #vel = new Vector3();
  #accel = new Vector3();
  #dist = 3.7;
  #roll = 0;
  #shake = 0;
  #time = 0;
  #fov = 64;
  /** How far the view is tipped down along the street, radians. */
  #tilt = 0;

  constructor(camera, world) { this.camera = camera; this.world = world; }

  get distance() { return this.#dist; }

  /** Jumps to the hero without any lag. */
  cut(pos) { this.#focus.copy(pos); this.#vel.set(0, 0, 0); this.#roll = 0; }

  kick(amount) { this.#shake = Math.min(1, this.#shake + amount); }

  update(player, pos, dt) {
    const { camera } = this, { vel, rope } = player, speed = player.speed;
    this.#time += dt;
    this.#accel.lerp(v.subVectors(vel, this.#vel).divideScalar(Math.max(dt, 1e-3)).clampLength(0, 60), damp(5, dt));
    this.#vel.copy(vel);
    this.#focus.lerp(pos, damp(9, dt));
    const lag = v.subVectors(this.#focus, pos).clampLength(0, 1.5);
    this.#focus.copy(pos).add(lag);

    right.set(-this.look.z, 0, this.look.x).normalize();
    // Bank into the turn; on the rope lean towards the pivot like a passenger would.
    let bank = -this.#accel.dot(right) * 0.011;
    if (rope) bank -= dir.subVectors(rope.pivot, pos).normalize().dot(right) * 0.42;
    this.#roll += (Math.max(-0.5, Math.min(0.5, bank)) - this.#roll) * damp(3.2, dt);

    const fast = Math.min(1, Math.max(0, (speed - 9) / 42));
    this.#fov += (60 + 21 * fast - this.#fov) * damp(3, dt);
    const want = 2.95 + 0.35 * fast;
    // High over the street in free flight the camera climbs above the hero and looks down past him.
    const drop = this.world.raycast(pos, DOWN, 160)?.t ?? 160, open = smooth(28, 75, drop) * smooth(0.45, 0.05, this.look.y) * smooth(-0.95, -0.5, this.look.y);
    const tilt = player.state === 'air' ? open * (player.diving ? 0.42 : 0.3 * smooth(9, -6, vel.y)) : player.state === 'swing' ? open * 0.12 : 0;
    this.#tilt += (tilt - this.#tilt) * damp(tilt > this.#tilt ? 1.9 : 2.6, dt);
    const eye = v.copy(this.#focus).addScaledVector(right, 0.28).setY(this.#focus.y + 0.62);
    const view = this.view.copy(this.look).applyAxisAngle(right, -this.#tilt);
    dir.copy(view).negate();
    const hit = this.world.raycast(eye, dir, want + 0.4), room = hit ? Math.max(0.6, hit.t - 0.4) : want;
    this.#dist = room < this.#dist ? room : this.#dist + (room - this.#dist) * damp(4, dt);
    camera.position.copy(eye).addScaledVector(dir, this.#dist);
    camera.position.y = Math.max(camera.position.y, 0.45);
    this.#shake *= Math.exp(-dt * 6);
    const rumble = this.#shake * 0.05 + Math.max(0, speed - 40) * 0.00012, t = this.#time * 31;
    camera.up.set(0, 1, 0);
    camera.lookAt(dir.copy(camera.position).add(view));
    camera.rotateZ(this.#roll + Math.sin(t * 1.3) * rumble);
    camera.rotateX(Math.sin(t) * rumble);
    camera.fov = this.#fov;
    camera.updateProjectionMatrix();
  }
}
