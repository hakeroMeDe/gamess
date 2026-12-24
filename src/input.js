/** Mouse, keyboard and gamepad merged into the input `Player.step()` expects. */
import { Vector3 } from 'three/webgpu';

const dead = (v) => (Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86);

export class Input {
  yaw = 0;
  pitch = -0.08;
  sensitivity = 1;
  /** Called on R / gamepad Back. */
  onReset = () => {};
  #keys = new Set();
  #buttons = new Set();
  #padReset = false;
  state = { move: { x: 0, y: 0 }, look: new Vector3(), rope: false, jump: false, dive: false, reel: false };

  constructor(element) {
    this.element = element;
    addEventListener('keydown', (e) => {
      if (!this.active) return;
      if (e.code === 'KeyR' && !e.repeat) this.onReset();
      if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code)) e.preventDefault();
      this.#keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.#keys.delete(e.code));
    addEventListener('blur', () => this.clear());
    addEventListener('mousedown', (e) => this.active && this.#buttons.add(e.button));
    addEventListener('mouseup', (e) => this.#buttons.delete(e.button));
    addEventListener('contextmenu', (e) => this.active && e.preventDefault());
    addEventListener('mousemove', (e) => this.active && this.turn(e.movementX * 0.0021, e.movementY * 0.0021));
  }

  get active() { return document.pointerLockElement === this.element || this.pad; }

  clear() { this.#keys.clear(); this.#buttons.clear(); }

  turn(dx, dy) {
    this.yaw -= dx * this.sensitivity;
    this.pitch = Math.max(-1.45, Math.min(1.35, this.pitch - dy * this.sensitivity));
  }

  update(dt) {
    const k = (...codes) => codes.some((c) => this.#keys.has(c)), s = this.state;
    const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard'), on = (i) => pad?.buttons[i].value > 0.25;
    s.move.x = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft') + dead(pad?.axes[0] ?? 0);
    s.move.y = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown') - dead(pad?.axes[1] ?? 0);
    if (pad) {
      if (on(9)) this.pad = true;
      const x = dead(pad.axes[2]), y = dead(pad.axes[3]);
      this.turn(x * Math.abs(x) * 3.4 * dt, y * Math.abs(y) * 2.4 * dt);
      if (on(8) && !this.#padReset) this.onReset();
      this.#padReset = on(8);
    }
    s.rope = this.#buttons.has(0) || !!on(7);
    s.reel = this.#buttons.has(2) || k('KeyE') || !!on(5);
    s.jump = k('Space') || !!on(0);
    s.dive = k('ShiftLeft', 'ShiftRight') || !!on(6);
    s.look.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
    return s;
  }
}
