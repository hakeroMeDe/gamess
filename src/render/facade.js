/**
 * The walls of the metropolis, computed per pixel: windows recessed by parallax with sun shadows inside the
 * reveals, sills, piers, shop fronts, lit rooms and the bright drawn lines along every building edge.
 *
 * Every detail fades to its average colour before it gets smaller than a pixel, so the skyline never shimmers.
 */
import {
  Fn, abs, atan, attribute, cameraPosition, clamp, dot, float, floor, fract, fwidth, hash, length, max, min, mix, normalGeometry, normalize, positionWorld, pow, reflect,
  select, sin, smoothstep, step, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { GROUND, STYLE } from '../world/layout.js';
import { ambient, inHaze, ink, shade, softSky, sun, sunlight } from './env.js';

/** Window per style: [side margin, sill, head] as shares of a cell, then panes across + 10 × panes up. */
export const WINDOW = {
  [STYLE.brick]: [0.24, 0.26, 0.8, 22], [STYLE.stone]: [0.2, 0.2, 0.82, 23], [STYLE.glass]: [0.03, 0.16, 0.97, 11], [STYLE.deco]: [0.22, 0.24, 0.92, 22],
  [STYLE.ribbon]: [0.02, 0.34, 0.86, 13], [STYLE.blank]: [0.5, 0.5, 0.5, 11], [STYLE.panel]: [0.09, 0.14, 0.9, 12],
};

/** @param {boolean} round cylinder walls instead of box walls */
export const facade = (round) => Fn(() => {
  const aMin = varying(attribute('aMin', 'vec4')), aSize = varying(attribute('aSize', 'vec4')), aCell = varying(attribute('aCell', 'vec3')), aWin = varying(attribute('aWin', 'vec4'));
  const wallColor = varying(attribute('aWall', 'vec3')), trimColor = varying(attribute('aTrim', 'vec3'));
  const raw = varying(normalGeometry), n = round ? normalize(raw) : raw, p = positionWorld, q = p.sub(aMin.xyz), seed = aMin.w, is = (k) => step(abs(aSize.w.sub(k)), 0.5);
  const side = step(abs(n.y), 0.5), alongZ = step(0.5, abs(n.x)), view = normalize(p.sub(cameraPosition)), dist = length(p.sub(cameraPosition));

  // Facade coordinates in metres: u along the wall, v up.
  const t = round ? normalize(vec3(n.z.negate(), 0.0001, n.x)) : vec3(float(1).sub(alongZ), 0, alongZ);
  const width = round ? aSize.x.mul(Math.PI) : mix(aSize.x, aSize.z, alongZ), u = round ? atan(n.z, n.x).div(Math.PI * 2).add(0.5).mul(width) : mix(q.x, q.z, alongZ), v = q.y;
  const px = round ? min(fwidth(u), length(fwidth(p)).mul(1.5)) : fwidth(u), py = fwidth(v);
  const size = vec2(width.div(max(floor(width.div(aCell.x).add(0.5)), 1)), aCell.y), uv = vec2(u, v).div(size), cell = floor(uv), m = fract(uv).mul(size).toVar();
  const w = max(max(px.div(size.x), py.div(size.y)), 1e-4), lod = smoothstep(0.3, 0.85, w);

  const id = dot(cell, vec2(7.13, 157.31)).add(seed.mul(9173)).add(n.x.sign().mul(31)).add(n.z.sign().mul(57)), h1 = hash(id), h2 = hash(id.add(71.7)), h3 = hash(id.add(133.1)), h4 = hash(id.add(311.9));
  const street = step(aMin.y, GROUND + 1).mul(step(v, 4.5)).mul(side);

  const lo = vec2(aWin.x, aWin.y).mul(size), hi = vec2(float(1).sub(aWin.x), aWin.z).mul(size), column = is(STYLE.deco);
  const rect = (a, tall) => {
    const x = smoothstep(px.negate(), px, a.x.sub(lo.x)).mul(smoothstep(px.negate(), px, hi.x.sub(a.x))), y = smoothstep(py.negate(), py, a.y.sub(lo.y)).mul(smoothstep(py.negate(), py, hi.y.sub(a.y)));
    return x.mul(tall ? max(y, column) : y);
  };
  const depth = is(STYLE.glass).mul(-0.34).add(is(STYLE.deco).mul(0.2)).add(0.55), into = vec3(dot(view, t), view.y, max(dot(view, n).negate(), 0.06)), beam = vec3(dot(sun, t), sun.y, max(dot(sun, n), 0.06));
  const back = m.add(into.xy.div(into.z).mul(depth)), shaded = back.add(beam.xy.div(beam.z).mul(depth));
  const share = max(float(1).sub(aWin.x.mul(2)), 0).mul(max(aWin.z.sub(aWin.y), 0)), front = rect(m, true), glassy = mix(rect(m, false).mul(rect(back, false)), share, lod);
  const recess = mix(front, share, lod).mul(side), behind = mix(rect(back, true), 1, lod), pane = glassy.mul(side).mul(street.oneMinus()).toVar();

  // Panes: rooms that are awake, and the sky in the rest.
  const awake = hash(dot(floor(cell.div(vec2(4, 2))), vec2(17.3, 41.9)).add(seed.mul(2711))), chance = aCell.z.mul(awake.mul(awake).mul(3)).min(0.85), on = mix(step(h1, chance), aCell.z, lod);
  const warm = mix(ink(0xffb35c), ink(0xff7f45), hash(seed.mul(419)).mul(0.7).add(h3.mul(0.3))), odd = select(hash(seed.mul(877)).lessThan(0.6), ink(0x4fd4f0), ink(0xff5fa0));
  const glow = mix(warm, odd, step(0.94, h2).mul(lod.oneMinus())).mul(h4.mul(h4).mul(1.1).add(0.85));
  const rel = back.sub(lo).div(max(hi.sub(lo), 0.01)), deepAt = m.add(into.xy.div(into.z).mul(2.6)), clutter = step(deepAt.y.sub(lo.y), hash(floor(deepAt.x.div(0.7)).add(id)).mul(1.5).sub(0.25)).mul(smoothstep(0.1, 0.03, w));
  const curtain = step(abs(rel.x.sub(0.5)), h3.mul(0.22).add(0.28)).mul(0.45).add(0.55), blind = step(rel.y, float(1).sub(h2.mul(h2).mul(0.7))).mul(0.4).add(0.6);
  const room = glow.mul(rel.y.mul(0.5).add(0.62)).mul(mix(curtain.mul(blind).mul(clutter.mul(0.6).oneMinus()), 0.78, smoothstep(0.08, 0.3, w))).mul(1.15);
  const tilt = vec3(h2.sub(0.5), h3.sub(0.5).mul(1.4), h1.sub(0.5)).mul(0.1), r = reflect(view, normalize(n.add(tilt))), fres = pow(float(1).sub(clamp(dot(view, n).negate(), 0, 1)), 3);
  const streak = smoothstep(0.02, 0, abs(fract(rel.x.mul(0.55).add(rel.y.mul(0.35)).add(h1)).sub(0.3)).sub(0.07)).mul(smoothstep(0.2, 0.06, w));
  const canyon = smoothstep(-6, 85, p.y).mul(0.65).add(0.35), mirror = softSky(vec3(r.x, abs(r.y).add(0.05), r.z)).min(vec3(0.8, 0.62, 0.95)).mul(fres.mul(0.75).add(is(STYLE.glass).mul(0.3)).add(0.16)).mul(canyon);
  // Glass towers mirror a made-up skyline across the street: dark blocks with a few lit rooms against the sky.
  const across = atan(r.x, r.z).mul(5.5).add(p.x.add(p.z).mul(0.012)), tower = hash(floor(across).add(seed.mul(61))), ridge = tower.mul(0.55).add(0.05), below = smoothstep(0.012, -0.012, r.y.sub(ridge)).mul(is(STYLE.glass)).mul(smoothstep(0.12, 0.2, fract(across)));
  const twin = mix(ink(0x1a2470), ink(0xb0604c), step(0.62, tower)).add(ink(0xffb060).mul(step(0.86, hash(floor(vec2(across.mul(7), r.y.mul(42))).dot(vec2(3.3, 57.1))))).mul(0.8));
  const dark = mix(ink(0x141a52), mix(wallColor, ink(0x1c4a9c), 0.5), is(STYLE.glass).mul(0.6)).mul(h2.mul(0.5).add(0.6)).add(mix(mirror, twin.mul(0.55), below)).add(ink(0x7a9cff).mul(streak).mul(0.12));
  const bars = vec2(floor(aWin.w.div(10)), aWin.w.mod(10)), grid = abs(fract(rel.mul(vec2(bars.y, bars.x))).sub(0.5)).sub(0.5).abs().mul(hi.sub(lo)).div(vec2(bars.y, bars.x));
  const frame = max(smoothstep(px.add(0.045), 0.045, grid.x), smoothstep(py.add(0.045), 0.045, grid.y)).mul(smoothstep(0.16, 0.05, w)).mul(is(STYLE.glass).mul(0.4).oneMinus());

  // Walls: brick courses, stone joints, sills and lintels, spandrels between piers.
  const course = floor(v.div(0.24)), brickAt = vec2(u.div(0.62).add(course.mul(0.5)), v.div(0.24)), bh = hash(dot(floor(brickAt), vec2(3.7, 91.3)).add(seed.mul(77))), near = smoothstep(0.1, 0.02, w);
  const joint = max(step(fract(brickAt.x), 0.07), step(fract(brickAt.y), 0.16));
  const bricks = float(1).add(near.mul(is(STYLE.brick)).mul(step(0.72, bh).mul(-0.24).add(step(bh, 0.12).mul(0.3)).sub(joint.mul(0.16))));
  const ashlar = float(1).sub(near.mul(is(STYLE.stone).add(column)).mul(max(step(fract(v.div(0.9)), 0.05), step(fract(u.div(1.8).add(floor(v.div(0.9)).mul(0.5))), 0.03))).mul(0.18));
  const inX = smoothstep(px.negate(), px, m.x.sub(lo.x).add(0.16)).mul(smoothstep(px.negate(), px, hi.x.sub(m.x).add(0.16))), band = (y, h) => smoothstep(py.negate(), py, m.y.sub(y)).mul(smoothstep(py.negate(), py, y.add(h).sub(m.y)));
  const punched = is(STYLE.brick).add(is(STYLE.stone)), stoneTrim = max(band(lo.y.sub(0.22), float(0.22)), band(hi.y, float(0.28))).mul(inX).mul(punched).mul(lod.oneMinus());
  const under = band(lo.y.sub(0.62), float(0.4)).mul(inX).mul(punched).mul(lod.oneMinus()).mul(0.35), floorLine = band(float(0), float(0.16)).mul(is(STYLE.panel).add(is(STYLE.ribbon))).mul(lod.oneMinus());
  const belt = band(float(0), float(0.55)).mul(step(cell.y.mod(6), 0.5)).mul(side).mul(is(STYLE.glass).oneMinus()).mul(is(STYLE.blank).oneMinus());
  const tone = hash(floor(v.div(aCell.y).div(4)).add(seed.mul(31))).mul(0.1).add(0.95);
  const wall = mix(wallColor.mul(bricks).mul(ashlar).mul(tone), trimColor, max(max(stoneTrim, floorLine), belt.mul(lod.oneMinus())).mul(0.85)).mul(under.oneMinus()).toVar();
  const spandrel = mix(wallColor.mul(vec3(0.5, 0.42, 0.62)), ink(0x2a2c78), is(STYLE.glass).mul(0.8));
  const cutLight = mix(rect(shaded, true), 0.5, lod), lit = sunlight(p, n).toVar();
  const reveal = recess.mul(behind.oneMinus()), plate = mix(wall, spandrel, max(recess.mul(behind).mul(column), is(STYLE.glass)).mul(side)).mul(reveal.mul(0.45).oneMinus());
  const roofing = mix(wallColor, ink(0x8d74b0), 0.72).mul(0.62).mul(step(0.03, fract(q.x.div(4.1))).mul(step(0.03, fract(q.z.div(4.1)))).mul(0.16).add(0.84));
  const body = shade(mix(roofing, plate, side), n, p, lit.mul(mix(float(1), cutLight, recess)));
  const inner = mix(dark.add(wallColor.mul(lit).mul(cutLight).mul(0.14)), room, on), framed = mix(inner, trimColor.mul(ambient(p, n).add(ink(0xffc58c, 1.6).mul(lit).mul(cutLight))).mul(is(STYLE.glass).mul(-0.4).add(0.8)), frame);
  const color = mix(body, framed, pane).toVar();

  // Shop fronts along the pavement: warm glass, striped awnings, a lit name board.
  const shop = u.div(6.2), sid = hash(floor(shop).add(seed.mul(513)).add(alongZ.mul(17))), su = fract(shop).mul(6.2), tube = select(sid.lessThan(0.34), ink(0xffb347), select(sid.lessThan(0.6), ink(0xff3d9a), select(sid.lessThan(0.82), ink(0x35d6ff), ink(0xffe08a))));
  const glassFront = step(0.35, su).mul(step(su, 5.85)).mul(step(0.5, v)).mul(step(v, 3)), post = step(fract(su.div(1.83)), 0.05), awning = step(3, v).mul(step(v, 3.7)), board = step(3.75, v).mul(step(v, 4.4)).mul(step(0.7, su)).mul(step(su, 5.5));
  const shopGlass = tube.mul(v.mul(0.22).add(0.35)).mul(hash(floor(su.mul(2.4)).add(sid.mul(91)).add(floor(v.mul(1.6)).mul(7))).mul(0.6).add(0.55)).mul(post.mul(0.8).oneMinus()).mul(1.35);
  const stripes = shade(mix(tube, trimColor, step(0.5, fract(u.div(0.8)))), n, p, lit).mul(1.1);
  const shops = mix(mix(mix(body.mul(0.7), shopGlass, glassFront), stripes, awning), tube.mul(sin(su.mul(9).add(sid.mul(40))).mul(0.4).add(0.9)).mul(1.8), board);
  color.assign(mix(color, shops, street.mul(smoothstep(0.35, 0.1, py.max(px)).mul(0.6).add(0.4)).mul(is(STYLE.blank).oneMinus())));

  // Bracing on glass towers and the drawn highlight along every edge.
  const span = width.div(max(floor(width.div(20).add(0.5)), 1)), a = abs(fract(u.div(span).add(v.div(span.mul(1.5)))).sub(0.5)), b = abs(fract(u.div(span).sub(v.div(span.mul(1.5)))).sub(0.5));
  const braces = smoothstep(px.add(0.46), 0.38, min(a, b).mul(span)).mul(is(STYLE.glass)).mul(step(0.72, fract(seed.mul(7.7)))).mul(side).mul(smoothstep(3, 0.6, px));
  const vertical = round ? float(1e3) : min(u, width.sub(u)), top = aSize.y.sub(v), rim = min(q.x, min(q.z, min(aSize.x.sub(q.x), aSize.z.sub(q.z)))), pen = max(px, py).max(length(fwidth(q.xz))), fine = max(pen.mul(0.7), 0.07);
  const line = max(smoothstep(fine.add(pen), fine, min(vertical, top)).mul(side), round ? 0 : smoothstep(fine.add(pen), fine, rim).mul(side.oneMinus())).mul(smoothstep(900, 260, dist).mul(0.62).add(0.12));
  const chalk = mix(trimColor, ink(0xffc2a8), 0.4).mul(ambient(p, n).mul(2.1).add(ink(0xffc08c, 1.7).mul(lit)).add(0.05));
  color.assign(mix(color, shade(wallColor.mul(0.8).add(0.06), n, p, lit), braces.mul(0.95)));
  color.assign(mix(color, chalk, line));
  return vec4(inHaze(color, p), 1);
})();
