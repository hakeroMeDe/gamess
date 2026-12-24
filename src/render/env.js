/**
 * Light and air shared by every material: the painted sunset sky, hard sun shadows, haze and `shade()`,
 * the two-tone comic lighting model.
 *
 * All colours are linear. `clock` is the shader time in seconds, driven by the main loop. The sun hangs low
 * over the river, so flying towards the city shows lit facades and flying back shows the sunset.
 */
import { Color, RepeatWrapping, TextureLoader, Vector3 } from 'three/webgpu';
import {
  Fn, abs, cameraPosition, clamp, cos, dot, exp, float, length, max, min, mix, mod, normalize, pow, select, sin, smoothstep, step, texture, uniform, vec2, vec3,
} from 'three/tsl';

export const clock = uniform(0);
/** Hero position, for his own shadow on walls and roofs. */
export const heroAt = uniform(new Vector3(0, -1e3, 0));

const AZ = 0.5, EL = 0.41;
export const SUN = new Vector3(Math.sin(AZ) * Math.cos(EL), Math.sin(EL), Math.cos(AZ) * Math.cos(EL));
export const sun = vec3(SUN.x, SUN.y, SUN.z);

/** sRGB hex as a shader constant, optionally scaled. */
export const ink = (hex, k = 1) => { const c = new Color(hex); return vec3(c.r * k, c.g * k, c.b * k); };
export const lum = (c) => dot(c, vec3(0.3, 0.55, 0.15));

const loader = new TextureLoader();
const load = (name) => {
  const t = loader.load(`tex/${name}.webp`);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  return t;
};
/** Gouache strokes, soft blotches and dry-brush grain; see tools/paint_textures.py. */
export const brush = load('brush');
const clouds = load('clouds');

/** Two-channel rotation helper for scrolling and tiled lookups. */
export const turn = (v, a) => vec2(v.x.mul(cos(a)).sub(v.y.mul(sin(a))), v.x.mul(sin(a)).add(v.y.mul(cos(a))));

/** Sky without clouds: ultramarine overhead, magenta band, peach around the sun. */
export const atmosphere = Fn(([dir]) => {
  const h = clamp(dir.y, 0, 1), c = dot(dir, sun), flat = clamp(dot(normalize(vec3(dir.x, 0.0001, dir.z)), normalize(vec3(SUN.x, 0, SUN.z))).mul(0.5).add(0.5), 0, 1);
  const horizon = mix(ink(0x8c8ae0), mix(ink(0xe070ac), ink(0xffa06a, 1.25), pow(flat, 6)), pow(flat, 1.6));
  const middle = mix(ink(0x3452cc), ink(0x9a48b8), pow(flat, 1.8)), zenith = mix(ink(0x0c38bc), ink(0x2a2f9c), flat);
  const base = mix(mix(horizon, middle, smoothstep(0.02, 0.26, h)), zenith, smoothstep(0.2, 0.62, h));
  return base.add(ink(0xffc07a).mul(pow(max(c, 0), 22).mul(0.55))).add(ink(0xfff0c8).mul(pow(max(c, 0), 260).mul(1.6)));
});

/** One deck of clouds projected onto a plane, so that bands converge at the horizon. */
const deck = (dir, scale, drift) => texture(clouds, turn(dir.xz.div(max(dir.y, 0.012).add(0.1)), 0.5).mul(vec2(0.5, 1)).mul(scale).add(clock.mul(drift)));

/** Full sky with clouds and the sun disc. */
export const sky = Fn(([dir]) => {
  const base = atmosphere(dir).toVar(), c = max(dot(dir, sun), 0), warm = pow(c, 2.2), low = smoothstep(0.0, 0.05, dir.y).mul(smoothstep(-0.75, 0.35, dot(dir, sun)).mul(0.75).add(0.25));
  const a = deck(dir, 0.15, 0.0011), b = deck(dir, 0.27, 0.0019), thin = smoothstep(0.25, 0.6, b.b).mul(smoothstep(0.02, 0.14, dir.y));
  const under = mix(ink(0x4a2f9a), ink(0x8c2f94), warm), body = mix(ink(0x7a48b8), ink(0xd8509c), warm), edge = mix(ink(0xd070c8), ink(0xff7a5c, 1.35), warm.mul(0.8).add(0.2));
  const paint = (t) => mix(mix(under, body, smoothstep(0.35, 0.5, t.g)), edge, smoothstep(0.66, 0.78, t.g));
  base.assign(mix(base, paint(b), smoothstep(0.3, 0.42, b.r).mul(low).mul(0.75)));
  base.assign(mix(base, mix(ink(0xd84a8c), ink(0xff6a50, 1.4), warm), thin.mul(warm.mul(0.75).add(0.12))));
  base.assign(mix(base, paint(a), smoothstep(0.22, 0.34, a.r).mul(low).mul(0.92)));
  return base.add(ink(0xfff2d0, 7).mul(smoothstep(0.99935, 0.9996, dot(dir, sun)))).add(ink(0xffd9a0).mul(pow(c, 90).mul(0.9)));
});

/** Cheap stand-in for `sky()` in reflections. */
export const softSky = Fn(([dir]) => atmosphere(dir).add(ink(0xffb890).mul(pow(max(dot(dir, sun), 0), 40)).mul(1.6)));

/** Optical depth of the exponential height fog between the camera and the fragment. */
export const haze = Fn(([p]) => {
  const H = 130, d = p.sub(cameraPosition), y0 = max(cameraPosition.y, 0).div(H), y1 = max(p.y, 0).div(H), dy = y1.sub(y0);
  // (1 - exp(-dy)) / dy with its series near zero: the division blows up at the camera's own height.
  const level = abs(dy).lessThan(1e-3), slope = exp(y0.negate()).mul(select(level, dy.mul(-0.5).add(1), exp(dy.negate()).oneMinus().div(select(level, 1, dy)))), len = max(length(d).sub(60), 0);
  return float(1).sub(exp(len.mul(slope).mul(-0.0015).sub(len.mul(0.00055))));
});

/** Blends a surface colour into the coloured air in front of it. */
export const inHaze = Fn(([color, p]) => {
  const d = normalize(p.sub(cameraPosition)), air = atmosphere(normalize(vec3(d.x, max(d.y, 0).mul(0.5).add(0.03), d.z)));
  // Air below the skyline is in shadow, so depths go violet rather than bright.
  return mix(color, air.mul(mix(vec3(0.16, 0.27, 0.72), vec3(1), smoothstep(-0.4, 0.04, d.y))), haze(p));
});

/** Sun shadow lookup, installed by `Shadows` before any material compiles. */
let shadowOf = () => float(1);
export const useShadows = (f) => { shadowOf = f; };

const heroShadow = Fn(([p]) => {
  const d = p.sub(heroAt), along = dot(d, sun).negate(), off = d.add(sun.mul(along));
  return float(1).sub(smoothstep(0.75, 0.55, length(off.mul(vec3(1, 0.7, 1)))).mul(step(0.6, along)).mul(smoothstep(60, 30, along)).mul(0.8));
});

/** 1 in sunlight, 0 in the shadow of the city. */
export const sunlight = Fn(([p, n]) => shadowOf(p.add(n.mul(0.22))).mul(smoothstep(0.02, 0.1, dot(n, sun))).mul(heroShadow(p)));

/** Colour of the light in the shadows, by facing: skylight on top, street glow from below. */
export const ambient = Fn(([p, n]) => {
  const side = mix(ink(0x2f46b4), ink(0x6a48b0), clamp(dot(n, vec3(0.75, 0, 0.66)).mul(0.5).add(0.5), 0, 1)), up = ink(0x6a68dc);
  const deep = smoothstep(2, 95, p.y), street = exp(max(p.y.sub(4), 0).div(-11));
  return mix(side, up, max(n.y, 0)).mul(deep.mul(0.34).add(0.42)).add(mix(ink(0xff5aa0), ink(0x28a8ff), smoothstep(-0.4, 0.4, sin(p.x.mul(0.021).add(p.z.mul(0.013))))).mul(street).mul(0.3));
});

/**
 * Matte surface in comic light: one hard step between sun and shadow, painted strokes inside each.
 * @param albedo linear base colour  @param n world normal  @param p world position  @param lit 0..1 sunlight
 */
export const shade = Fn(([albedo, n, p, lit]) => {
  const flat = abs(n), uv = select(flat.y.greaterThan(0.6), p.xz, select(flat.x.greaterThan(0.7), p.zy, p.xy)), far = length(p.sub(cameraPosition));
  const near = texture(brush, uv.div(5)), wide = texture(brush, uv.div(37));
  const strokes = near.r.sub(0.5).mul(smoothstep(110, 20, far)).mul(0.34).add(wide.r.sub(0.5).mul(0.3)).add(wide.g.sub(0.5).mul(0.5));
  const facing = clamp(dot(n, sun), 0, 1), key = ink(0xffb07c, 2.1).mul(smoothstep(0.15, 0.5, facing).mul(0.4).add(0.6)).mul(lit);
  // Strokes also swing the hue: warm paint goes pinker, shadows go bluer.
  const hue = vec3(1).add(vec3(0.5, -0.3, 0.55).mul(strokes));
  return albedo.mul(ambient(p, n).add(key)).mul(strokes.add(1)).mul(hue);
});

/** Light of the street lamps, which stand on a regular grid along the avenues. */
export const lampPool = Fn(([p]) => {
  const ax = abs(mod(p.x.add(50), 100).sub(50)).sub(7.6), z = mod(p.z.sub(70), 80), dz = min(min(abs(z.sub(13.6)), abs(z.sub(34))), abs(z.sub(54.4)));
  const dy = p.y.sub(10.5), d2 = ax.mul(ax).add(dz.mul(dz)).add(dy.mul(dy));
  return ink(0xffb060).mul(float(1).div(d2.mul(0.06).add(1)).pow(2).mul(3)).mul(step(p.z, 2).add(step(690, p.z)));
});
