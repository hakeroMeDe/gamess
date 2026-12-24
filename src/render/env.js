/**
 * Light and air shared by every material: the night sky with its planet, haze, street-lamp pools and
 * `shade()`, the diffuse + sky-reflection model used by the city, bridges and streets.
 *
 * All colours are linear. `clock` is the shader time in seconds, driven by the main loop.
 */
import { Color, SRGBColorSpace, TextureLoader, RepeatWrapping, Vector3 } from 'three/webgpu';
import {
  Fn, abs, acos, atan, asin, cameraPosition, clamp, cos, dot, exp, float, fract, hash, length, max, min, mix, mod, normalize, positionWorld, pow, reflect,
  select, sin, smoothstep, step, texture, uniform, vec2, vec3,
} from 'three/tsl';

export const clock = uniform(0);

const AZ = 0.6, EL = 0.3;
/** Direction to the planet; it is also the key light of the whole scene. */
export const PLANET = new Vector3(-Math.sin(AZ) * Math.cos(EL), Math.sin(EL), -Math.cos(AZ) * Math.cos(EL));
const RADIUS = 0.47;
export const MOONLIGHT = new Color(0.16, 0.23, 0.5);
export const LAMP = new Color(1, 0.56, 0.24);

const loader = new TextureLoader();

/** Loads a repeating texture from `public/tex`. */
export function load(name, srgb = true) {
  const t = loader.load(`tex/${name}.webp`);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = SRGBColorSpace;
  return t;
}

const planet = vec3(PLANET);

/** Sky without the planet: teal-black overhead, periwinkle haze towards the light. */
export const atmosphere = Fn(([dir]) => {
  const h = max(dir.y, 0), c = dot(dir, planet), toward = clamp(c.mul(0.5).add(0.5), 0, 1);
  const horizon = mix(vec3(0.004, 0.011, 0.026), vec3(0.036, 0.05, 0.15), pow(toward, 5));
  const zenith = mix(vec3(0.0012, 0.0042, 0.0125), vec3(0.006, 0.015, 0.05), pow(toward, 4));
  const rim = exp(max(acos(clamp(c, -1, 1)).sub(RADIUS), 0).mul(-4.2)).mul(vec3(0.03, 0.055, 0.17));
  const city = exp(h.mul(-13)).mul(vec3(0.016, 0.009, 0.02));
  return mix(zenith, horizon, exp(h.mul(-3.4))).add(rim.mul(0.8)).add(city);
});

const earth = load('earth'), clouds = load('clouds', false);

/** Full sky with the textured planet and stars. */
export const sky = Fn(([dir]) => {
  const base = atmosphere(dir).toVar();
  const c = dot(dir, planet), cosR = Math.cos(RADIUS), sinR = Math.sin(RADIUS);
  const cell = dir.mul(210), star = hash(dot(cell.floor(), vec3(1, 157, 113)));
  const spark = smoothstep(0.32, 0.0, length(fract(cell).sub(0.5))).mul(step(0.9975, star)).mul(hash(star.mul(9e4)).mul(0.5));
  base.addAssign(spark.mul(smoothstep(0.03, 0.35, dir.y)).mul(step(c, cosR)));

  const t = c.sub(max(c.mul(c).sub(cosR * cosR), 0).sqrt());
  const n = normalize(dir.mul(t).sub(planet)).toVar();
  // Tilt the globe so that a continent and its coast face the river.
  const a = 0.35, b = n.x.mul(Math.cos(a)).sub(n.y.mul(Math.sin(a))), y = n.x.mul(Math.sin(a)).add(n.y.mul(Math.cos(a)));
  const uv = vec2(atan(n.z, b).div(Math.PI * 2).add(0.02), asin(clamp(y, -1, 1)).div(Math.PI).add(0.5));
  const land = texture(earth, uv).level(0).rgb, cloud = texture(clouds, uv.add(vec2(clock.mul(0.00012), 0))).level(0).r;
  const light = vec3(0.62, 0.52, 0.42), lambert = smoothstep(-0.55, 0.95, dot(n, normalize(light)));
  const facing = max(dot(n, dir.negate()), 0), edge = pow(float(1).sub(facing), 3);
  const surface = mix(land.mul(vec3(0.95, 0.8, 0.82)), vec3(0.62, 0.74, 0.95), cloud.mul(0.92)).mul(lambert.mul(0.62).add(0.045));
  const air = vec3(0.08, 0.3, 0.95).mul(edge).mul(lambert.mul(1.1).add(0.05)).add(vec3(0.5, 0.72, 1).mul(pow(edge, 3)).mul(lambert).mul(0.9));
  const disc = surface.mul(float(1).sub(edge.mul(0.55))).add(air);
  // The lower limb sinks into the haze.
  const clear = float(1).sub(exp(max(dir.y, 0).mul(-9)).mul(0.93));
  const mask = smoothstep(cosR, cosR + 0.0012, c);
  return mix(base, mix(base, disc, clear), mask);
});

/** Cheap stand-in for `sky()` in blurry reflections: the planet is a soft bright disc. */
export const softSky = Fn(([dir]) => {
  const c = dot(dir, planet), disc = smoothstep(Math.cos(RADIUS + 0.12), Math.cos(RADIUS - 0.2), c);
  return atmosphere(dir).add(vec3(0.1, 0.15, 0.27).mul(disc).mul(smoothstep(0.0, 0.3, dir.y)));
});

/** Optical depth of the exponential height fog between the camera and the fragment. */
export const haze = Fn(([p]) => {
  const H = 95, d = p.sub(cameraPosition), y0 = max(cameraPosition.y, 0).div(H), y1 = max(p.y, 0).div(H), dy = y1.sub(y0);
  // (1 - exp(-dy)) / dy with its series near zero: the division blows up at the camera's own height.
  const level = abs(dy).lessThan(1e-3), slope = exp(y0.negate()).mul(select(level, dy.mul(-0.5).add(1), exp(dy.negate()).oneMinus().div(select(level, 1, dy))));
  return float(1).sub(exp(length(d).mul(slope).mul(-0.00165).sub(length(d).mul(0.00022))));
});

/** Blends a surface colour into the haze seen behind it. */
export const inHaze = Fn(([color, p]) => mix(color, atmosphere(normalize(p.sub(cameraPosition)).mul(vec3(1, 0.6, 1))), haze(p)));

/** Light of the street lamps, which stand on a regular grid along the avenues. */
export const lampPool = Fn(([p]) => {
  const ax = abs(mod(p.x.add(50), 100).sub(50)).sub(7.6), z = mod(p.z.sub(70), 80), dz = min(min(abs(z.sub(13.6)), abs(z.sub(34))), abs(z.sub(54.4)));
  const dy = p.y.sub(10.5), d2 = ax.mul(ax).add(dz.mul(dz)).add(dy.mul(dy));
  // Direct pools plus what the street as a whole bounces up the facades.
  return vec3(...LAMP.toArray()).mul(float(1).div(d2.mul(0.06).add(1)).pow(2).mul(8).add(exp(p.y.sub(4).div(-15)).mul(0.055))).mul(step(p.z, 2).add(step(690, p.z)));
});

/**
 * Opaque surface under the night sky.
 * @param albedo linear base colour  @param n world normal  @param gloss 0..1 mirror share  @param ao ambient occlusion
 */
export const shade = Fn(([albedo, n, gloss, ao]) => {
  const v = normalize(positionWorld.sub(cameraPosition)), r = reflect(v, n);
  const key = max(dot(n, planet), 0).mul(ao).mul(vec3(...MOONLIGHT.toArray()));
  const fill = mix(vec3(0.013, 0.015, 0.026), vec3(0.018, 0.027, 0.058), n.y.mul(0.5).add(0.5)).mul(ao.mul(0.75).add(0.25));
  const fresnel = pow(float(1).sub(clamp(dot(v.negate(), n), 0, 1)), 5).mul(0.9).add(0.05);
  return albedo.mul(key.add(fill)).add(softSky(vec3(r.x, abs(r.y), r.z)).mul(fresnel).mul(gloss).mul(ao));
});

/** Two-channel rotation helper for scrolling and tiled lookups. */
export const turn = (v, a) => vec2(v.x.mul(cos(a)).sub(v.y.mul(sin(a))), v.x.mul(sin(a)).add(v.y.mul(cos(a))));
