/** The two loose tails of the scarf: verlet ribbons driven by airflow and gravity. */
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, Vector3 } from 'three/webgpu';
import { ribbon } from './look.js';

const NODES = 14, LINK = 0.075, STEP = 1 / 90;
const wind = new Vector3(), side = new Vector3(), along = new Vector3(), v = new Vector3();

export class Sash {
  #tails = [];
  #time = 0;
  #acc = 0;

  constructor() {
    const geometry = new BufferGeometry(), index = [];
    this.position = new BufferAttribute(new Float32Array(2 * NODES * 2 * 3), 3).setUsage(DynamicDrawUsage);
    for (let t = 0; t < 2; t++) for (let i = 0; i < NODES - 1; i++) { const a = (t * NODES + i) * 2; index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    geometry.setIndex(index).setAttribute('position', this.position).setAttribute('along', new BufferAttribute(Float32Array.from({ length: 4 * NODES }, (_, i) => (i >> 1) % NODES / (NODES - 1)), 1));
    this.mesh = new Mesh(geometry, ribbon());
    this.mesh.frustumCulled = false;
  }

  /** @param {Vector3[]} roots attachment points  @param {Vector3} right hero's side axis  @param {Vector3} vel body velocity */
  update(roots, right, vel, dt) {
    if (!this.#tails.length || this.#tails[0].p[0].distanceTo(roots[0]) > 8) this.#tails = roots.map((r) => { const p = Array.from({ length: NODES }, (_, i) => r.clone().setY(r.y - i * LINK)); return { p, old: p.map((x) => x.clone()) }; });
    this.#acc = Math.min(this.#acc + dt, 0.1);
    for (; this.#acc >= STEP; this.#acc -= STEP) { this.#time += STEP; this.#tails.forEach((t, k) => this.#step(t, roots[k], right, vel, k)); }
    this.#tails.forEach(({ p }, k) => {
      p[0].copy(roots[k]);
      p.forEach((x, i) => {
        along.subVectors(p[Math.min(i + 1, NODES - 1)], p[Math.max(i - 1, 0)]).normalize();
        side.copy(right).addScaledVector(along, -right.dot(along)).normalize().multiplyScalar(0.05 * Math.sin(Math.PI * (0.22 + 0.74 * i / NODES)) + 0.004);
        const j = (k * NODES + i) * 2;
        this.position.setXYZ(j, x.x - side.x, x.y - side.y, x.z - side.z).setXYZ(j + 1, x.x + side.x, x.y + side.y, x.z + side.z);
      });
    });
    this.position.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }

  #step({ p, old }, root, right, vel, k) {
    // The tails stream to one side: straight back they would hide the head from the chase camera.
    const speed = vel.length(), flutter = 5 + speed * 1.3, drift = speed * (1.15 - k * 0.35);
    // The chain lives in world space; carrying part of the body's motion keeps it from lagging metres behind.
    v.subVectors(root, p[0]);
    for (let i = 0; i < NODES; i++) { p[i].addScaledVector(v, 0.97); old[i].addScaledVector(v, 0.97); }
    for (let i = 1; i < NODES; i++) {
      const f = this.#time * 11 - i * 0.75 + k * 2.1;
      wind.copy(vel).multiplyScalar(-1.1).addScaledVector(right, drift).add(v.set(Math.sin(f), Math.sin(f * 1.31 + 1), Math.cos(f * 0.83)).multiplyScalar(flutter));
      wind.y += speed * 0.4 - 13;
      v.subVectors(p[i], old[i]).multiplyScalar(0.94);
      old[i].copy(p[i]);
      p[i].add(v).addScaledVector(wind, STEP * STEP);
    }
    for (let n = 0; n < 5; n++) {
      p[0].copy(root);
      for (let i = 1; i < NODES; i++) {
        v.subVectors(p[i], p[i - 1]);
        const e = 1 - LINK / Math.max(v.length(), 1e-5);
        if (i === 1) p[i].addScaledVector(v, -e);
        else { p[i].addScaledVector(v, -e / 2); p[i - 1].addScaledVector(v, e / 2); }
      }
    }
  }
}
