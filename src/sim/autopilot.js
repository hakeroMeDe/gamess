/**
 * Plays the game through the same input the human uses. Drives the title-screen flight, the
 * recordings and the "is swinging any good" test.
 */
import { Vector3 } from 'three';

export class Autopilot {
  look = new Vector3(0, -0.05, -1);
  #input = { move: { x: 0, y: 1 }, look: this.look, rope: false, jump: false, dive: false, reel: false };
  #wait = 0;
  #held = 0;
  #stuck = 0;
  #i = 1;
  #dive = 0;
  #rest = 4;

  /** @param {Vector3[]} route horizontal waypoints visited in order, then repeated */
  constructor(route) { this.route = route; }

  /** Point on the current route leg ahead of the hero, so the path hugs the street centreline. */
  #pursue(pos) {
    const n = this.route.length, a = this.route[(this.#i + n - 1) % n], b = this.route[this.#i];
    const leg = b.clone().sub(a).setY(0), len = leg.length();
    leg.divideScalar(len);
    const along = (pos.x - a.x) * leg.x + (pos.z - a.z) * leg.z;
    if (along > len - 22) this.#i = (this.#i + 1) % n;
    return a.clone().addScaledVector(leg, Math.max(0, along) + 32);
  }

  update(player, dt) {
    const input = this.#input, { pos, vel } = player;
    const goal = this.#pursue(pos);
    const yaw = Math.atan2(goal.x - pos.x, goal.z - pos.z), cur = Math.atan2(this.look.x, this.look.z);
    const turn = Math.atan2(Math.sin(yaw - cur), Math.cos(yaw - cur)), next = cur + Math.max(-1.6 * dt, Math.min(1.6 * dt, turn * 3 * dt));
    // The view leans into climbs and falls, as a player's would.
    this.look.set(Math.sin(next), this.look.y + (Math.max(-0.62, Math.min(0.12, vel.y / 34 - 0.1)) - this.look.y) * Math.min(1, dt * 2.2), Math.cos(next)).normalize();

    input.jump = input.dive = false;
    this.#rest -= dt;
    this.#wait -= dt;
    const forward = vel.x * this.look.x + vel.z * this.look.z;
    if (player.state === 'swing') {
      this.#held += dt;
      const flat = Math.hypot(vel.x, vel.z), late = vel.y > 0 && vel.y > flat * 0.75, over = vel.y > -1 && player.pos.y > player.rope.pivot.y - 3;
      this.#stuck = player.speed < 6 ? this.#stuck + dt : 0;
      if ((this.#held > 0.5 && (late || over)) || this.#stuck > 1.5 || this.#held > 7) { input.rope = false; this.#wait = 0.45; this.#stuck = 0; if (forward < 12) input.jump = true; }
      input.reel = vel.y > 2 && player.rope.free > 12;
    } else {
      this.#held = 0;
      input.reel = false;
      if (player.state !== 'air') { input.rope = false; if (player.stateTime > (player.state === 'wall' ? 0.7 : 0.5)) input.jump = true; this.#wait = 0.35; }
      // With enough air below, fold up and dive before the next shot.
      else if (this.#dive > 0) {
        this.#dive -= dt;
        input.dive = true;
        this.look.y = Math.max(-0.9, this.look.y - 1.5 * dt);
        if (pos.y < 46 || this.#dive <= 0) { this.#dive = 0; this.#rest = 6; this.#wait = 0; }
      } else if (this.#rest <= 0 && !input.rope && vel.y < 2 && pos.y > 78) this.#dive = 1.5;
      else if (this.#wait <= 0) {
        // Retry the shot every few ticks until something is in reach.
        if (!input.rope) input.rope = vel.y < 1;
        else if (!player.shot) { input.rope = false; this.#wait = 0.08; }
      }
    }
    return input;
  }
}
