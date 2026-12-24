/** Draws the rope: a braided tube through the anchor, its bends and the hero's hand. */
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, MeshBasicNodeMaterial, Vector3 } from 'three/webgpu';
import { positionWorld, sin, vec3 } from 'three/tsl';

const RINGS = 40, SIDES = 5;
const u = new Vector3(), w = new Vector3(), d = new Vector3();

export class RopeView {
  #points = Array.from({ length: RINGS }, () => new Vector3());

  constructor() {
    const g = new BufferGeometry(), index = [];
    this.position = new BufferAttribute(new Float32Array(RINGS * SIDES * 3), 3).setUsage(DynamicDrawUsage);
    for (let i = 0; i < RINGS - 1; i++) for (let k = 0; k < SIDES; k++) { const a = i * SIDES + k, b = i * SIDES + ((k + 1) % SIDES); index.push(a, b, a + SIDES, b, b + SIDES, a + SIDES); }
    const material = new MeshBasicNodeMaterial();
    material.colorNode = vec3(0.34, 0.3, 0.28).mul(sin(positionWorld.x.add(positionWorld.y).add(positionWorld.z).mul(140)).mul(0.12).add(0.75)).add(vec3(0.03, 0.05, 0.1));
    this.mesh = new Mesh(g.setIndex(index).setAttribute('position', this.position), material);
    this.mesh.frustumCulled = false;
  }

  update(player, hand, camera) {
    const { rope, shot } = player;
    this.mesh.visible = !!(rope || shot);
    if (!this.mesh.visible) return;
    const line = rope ? [...rope.points] : [d.subVectors(shot.target, hand).setLength(Math.min(shot.t, shot.target.distanceTo(hand))).add(hand).clone()];
    line.push(hand);
    const p = this.#points, corners = Math.min(line.length - 1, RINGS - 2), last = line.at(-2), slack = rope && !player.tension ? Math.min(1.5, Math.max(0, rope.free - rope.pivot.distanceTo(player.pos)) * 0.4 + 0.15) : 0;
    for (let i = 0; i < corners; i++) p[i].copy(line[i]);
    for (let i = corners; i < RINGS; i++) {
      const t = (i - corners + 1) / (RINGS - corners);
      p[i].lerpVectors(last, hand, t).y -= Math.sin(Math.PI * t) * slack;
      if (shot) p[i].y += Math.sin(t * 22 + shot.t * 0.25) * 0.35 * (1 - t) * t * 2;
    }
    for (let i = 0; i < RINGS; i++) {
      d.subVectors(p[Math.min(i + 1, RINGS - 1)], p[Math.max(i - 1, 0)]).normalize();
      u.crossVectors(d, Math.abs(d.y) > 0.95 ? w.set(1, 0, 0) : w.set(0, 1, 0)).normalize();
      w.crossVectors(d, u);
      // Never thinner than about a pixel, so a distant anchor stays visible.
      const r = Math.max(0.017, camera.position.distanceTo(p[i]) * 0.00075);
      for (let k = 0; k < SIDES; k++) { const a = (k / SIDES) * 6.2832, x = Math.cos(a) * r, y = Math.sin(a) * r; this.position.setXYZ(i * SIDES + k, p[i].x + u.x * x + w.x * y, p[i].y + u.y * x + w.y * y, p[i].z + u.z * x + w.z * y); }
    }
    this.position.needsUpdate = true;
  }
}
