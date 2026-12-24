/**
 * The river: a wind-driven wave field over a half-resolution planar mirror. Waves tilt the mirror lookup,
 * stretching lamps into columns, and glitter comes from reflecting the sky in the wave normals.
 */
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshBasicNodeMaterial, PlaneGeometry, RepeatWrapping } from 'three/webgpu';
import { Fn, abs, cameraPosition, clamp, dot, float, length, max, mix, normalize, positionWorld, pow, reflect, reflector, smoothstep, texture, vec2, vec3, vec4 } from 'three/tsl';
import { FAR_SHORE, SHORE, random } from '../world/layout.js';
import { clock, inHaze, softSky, turn } from './env.js';
import { mesh } from './city.js';

/** Tileable slope map: a sum of periodic waves with a wind-aligned spectrum. */
function waves(size = 256) {
  const rnd = random(3), h = new Float32Array(size * size), data = new Uint8Array(size * size * 4), list = [];
  for (let i = 0; i < 70; i++) {
    const k = 1.5 + 26 * rnd() ** 1.8, a = 0.5 + (rnd() + rnd() - 1) * 1.25, kx = Math.round(k * Math.cos(a)), ky = Math.round(k * Math.sin(a));
    list.push([kx, ky, rnd() * 6.283, 1 / (1 + Math.hypot(kx, ky)) ** 1.25]);
  }
  const tau = (Math.PI * 2) / size;
  for (const [kx, ky, phase, amp] of list) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] += amp * (1 - 1.6 * Math.abs(Math.sin((kx * x + ky * y) * tau / 2 + phase)));
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4, s = 420 / size;
    data[i] = 127.5 + 127 * Math.tanh((at(x + 1, y) - at(x - 1, y)) * s);
    data[i + 1] = 127.5 + 127 * Math.tanh((at(x, y + 1) - at(x, y - 1)) * s);
    data[i + 2] = 127.5 + 60 * h[y * size + x];
    data[i + 3] = 255;
  }
  const t = new DataTexture(data, size, size);
  Object.assign(t, { wrapS: RepeatWrapping, wrapT: RepeatWrapping, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8, needsUpdate: true });
  return t;
}

/** @param {{mirror: boolean}} options `mirror: false` skips the planar reflection pass */
export function buildWater({ mirror }) {
  const map = waves(), material = new MeshBasicNodeMaterial(), t = clock;
  const p = positionWorld, d = length(p.sub(cameraPosition)), q = p.xz;
  const layer = (scale, angle, vx, vy) => { const s = texture(map, turn(q, angle).div(scale).add(vec2(t.mul(vx), t.mul(vy)))).xy.sub(0.5); return turn(s, -angle); };
  const slope = layer(61, 0.3, 0.021, 0.012).mul(0.8).add(layer(23, -0.5, 0.05, -0.022).mul(0.9)).add(layer(7.3, 1.1, -0.06, 0.09).mul(0.55)).mul(mix(float(0.62), 0.2, smoothstep(20, 900, d))).toVar();
  const water = new PlaneGeometry(4000, FAR_SHORE - SHORE + 2).rotateX(-Math.PI / 2).translate(0, 0, (FAR_SHORE + SHORE) / 2);
  const out = mesh(water, material);
  const plane = mirror && reflector({ resolutionScale: 0.4, bounces: false });
  if (mirror) {
    plane.target.rotateX(-Math.PI / 2);
    plane.uvNode = plane.uvNode.add(slope.mul(vec2(0.1, 0.24)).mul(smoothstep(0, 40, d).mul(0.75).add(0.25)));
    out.add(plane.target);
  }
  material.colorNode = Fn(() => {
    const n = normalize(vec3(slope.x.negate(), 1, slope.y.negate())), v = normalize(p.sub(cameraPosition)), r = reflect(v, n), up = vec3(r.x, abs(r.y).add(0.01), r.z);
    const fres = pow(float(1).sub(clamp(dot(v.negate(), n), 0, 1)), 5).mul(0.95).add(0.03);
    const glitter = softSky(normalize(up)).mul(1.25), body = vec3(0.0006, 0.003, 0.0085).mul(slope.x.add(slope.y).mul(1.6).add(1).max(0.2));
    const refl = mirror ? glitter.mul(0.62).add(plane.rgb.mul(0.8)) : glitter;
    return vec4(inHaze(body.add(refl.mul(fres)), p), 1);
  })();
  return out;
}
