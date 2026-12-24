/**
 * Hard sun shadows of the static city: one depth map over everything and a sharp one that follows the
 * hero. Both are redrawn only when he has moved far enough, so they cost nothing on ordinary frames.
 */
import { DepthTexture, LessEqualCompare, LinearFilter, Matrix4, Mesh, MeshBasicNodeMaterial, OrthographicCamera, RenderTarget, Scene, UnsignedByteType, Vector3 } from 'three/webgpu';
import { Fn, abs, max, select, step, texture, uniform, vec2, vec4 } from 'three/tsl';
import { SUN, useShadows } from './env.js';

const MAPS = [{ half: 330, every: 70 }, { half: 1500, every: 500 }];

export class Shadows {
  #scene = new Scene();
  #maps;

  constructor(renderer, size = 4096) {
    this.renderer = renderer;
    const gl = renderer.backend.isWebGLBackend;
    this.#maps = MAPS.map(({ half, every }) => {
      const depthTexture = new DepthTexture(size, size), camera = new OrthographicCamera(-half, half, half, -half, 1, 3600);
      Object.assign(depthTexture, { compareFunction: LessEqualCompare, magFilter: LinearFilter, minFilter: LinearFilter });
      const target = new RenderTarget(size, size, { depthTexture, type: UnsignedByteType, generateMipmaps: false });
      return { half, every, target, camera, matrix: uniform(new Matrix4()), at: new Vector3(1e9, 0, 0) };
    });
    const look = ({ matrix, target }, p) => {
      const c = matrix.mul(vec4(p, 1)).xyz, uv = c.xy.mul(0.5).add(0.5), z = gl ? c.z.mul(0.5).add(0.5) : c.z;
      return { lit: texture(target.depthTexture, vec2(uv.x, uv.y.oneMinus())).compare(z.sub(0.0004)), inside: step(max(abs(c.x), abs(c.y)), 0.98) };
    };
    useShadows(Fn(([p]) => {
      const [near, far] = this.#maps.map((m) => look(m, p));
      return select(near.inside.greaterThan(0.5), near.lit, select(far.inside.greaterThan(0.5), far.lit, 1));
    }));
  }

  /** Registers static meshes as casters; they share geometry and vertex placement with the originals. */
  add(...meshes) {
    for (const m of meshes) {
      const material = new MeshBasicNodeMaterial({ side: m.material.side });
      material.positionNode = m.material.positionNode;
      const copy = m.isInstancedMesh ? m.clone() : new Mesh(m.geometry, material);
      copy.material = material;
      copy.matrixAutoUpdate = false;
      copy.matrix.copy(m.matrixWorld);
      copy.frustumCulled = false;
      this.#scene.add(copy);
    }
  }

  update(focus) {
    for (const m of this.#maps) {
      if (m.at.distanceTo(focus) < m.every) continue;
      m.at.copy(focus);
      m.camera.position.copy(focus).setY(60).addScaledVector(SUN, 1800);
      m.camera.lookAt(focus.x, 60, focus.z);
      m.camera.updateMatrixWorld();
      const old = this.renderer.getRenderTarget();
      this.renderer.setRenderTarget(m.target);
      this.renderer.render(this.#scene, m.camera);
      this.renderer.setRenderTarget(old);
      m.matrix.value.multiplyMatrices(m.camera.projectionMatrix, m.camera.matrixWorldInverse);
    }
  }
}
