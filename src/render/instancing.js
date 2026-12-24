/** Small helpers for the instanced, vertex-placed geometry that makes up the city. */
import { BoxGeometry, InstancedBufferAttribute, InstancedBufferGeometry, Mesh } from 'three/webgpu';

/** A box from (0, 0, 0) to (1, 1, 1). */
export const unitBox = new BoxGeometry().translate(0.5, 0.5, 0.5);
export const pack = (list, f) => Float32Array.from(list.flatMap(f));

/** Turns a geometry into an instanced one with the given `{name: [itemSize, Float32Array]}` attributes. */
export function instanced(geometry, attributes) {
  const g = new InstancedBufferGeometry();
  g.index = geometry.index;
  for (const name of ['position', 'normal', 'part']) if (geometry.attributes[name]) g.setAttribute(name, geometry.attributes[name]);
  for (const [name, [size, data]] of Object.entries(attributes)) {
    g.setAttribute(name, new InstancedBufferAttribute(data, size));
    g.instanceCount = data.length / size;
  }
  return g;
}

/** A mesh whose vertices are placed by its shader, so its bounds mean nothing. */
export function mesh(geometry, material) {
  const m = new Mesh(geometry, material);
  m.frustumCulled = false;
  return m;
}
