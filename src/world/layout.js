/**
 * The city as pure data: where every building mass, prop, tree, lamp and bridge part stands.
 *
 * `buildLayout()` is deterministic and has no rendering dependencies. Meshes (`city.js`, `bridge.js`,
 * `signs.js`) and colliders (`addColliders`) are both derived from it, so what you see is what you hit.
 * Units are metres; the river runs along x between `SHORE` and `FAR_SHORE`, the metropolis lies at z < 0.
 */

export const GROUND = 4;
export const CURB = 0.16;
/** Street grid pitch. Traffic timing in `city.js` relies on it being uniform. */
export const PITCH = { x: 100, z: 80 };
export const ROAD = { x: 16, z: 12 };
export const ORIGIN_Z = -16;
export const SHORE = 0;
export const FAR_SHORE = 690;
export const CITY = { x0: -1000, x1: 1000, z0: ORIGIN_Z - 17 * PITCH.z, z1: SHORE };
export const FAR = { x0: -1000, x1: 1000, z0: FAR_SHORE, z1: FAR_SHORE + 14 + 5 * PITCH.z };
export const SPIRE = { x: 250, z: -936 };

/** Facade families; `city.js` draws each one with its own window layout and relief. */
export const STYLE = { brick: 0, stone: 1, glass: 2, deco: 3, ribbon: 4, blank: 5, panel: 6 };
/** Elevated railway along the waterfront street. */
export const RAIL = { z: ORIGIN_Z, y: 13, half: 4.6 };
/** Sign atlas cells drawn by `signs.js`. */
export const TILES = { mural: 4, wide: 4, tall: 8, giant: 2 };

/** sRGB hex to a linear [r, g, b]. */
const rgb = (hex) => [16, 8, 0].map((s) => { const c = ((hex >> s) & 255) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const paints = (...list) => list.map(rgb);
const PAINT = {
  brick: paints(0xb23a2c, 0x96303a, 0xb0502f, 0x6f2f4a, 0x9a4a3c, 0xb93a30, 0x8a5a4a),
  stone: paints(0xe8c79a, 0xd6a478, 0xc98f78, 0xa8a4c8, 0xe0c0a0, 0x9a8cb4, 0xb9774f, 0x8c98c0),
  glass: paints(0x2f62b4, 0x3d4cae, 0x2a86a6, 0x5e55b8),
  panel: paints(0x3a2f74, 0x54306e, 0x27418a, 0x6e2f5c),
  trim: paints(0xf0d4ac, 0xdcb088, 0xc99a88), copper: paints(0x58b8a4, 0x3f9c9c), dark: paints(0x2c2658, 0x3a2a54), gold: paints(0xb0603c, 0xa8583c), slate: paints(0x3f4a94, 0x5a4a8c),
  neon: paints(0x19e6ff, 0xff2fa0, 0xff5a3c, 0x8a5bff), crane: rgb(0xf5b51e), iron: rgb(0x4a3f78), wood: rgb(0x9a5236), roof: rgb(0x6a5a86),
};

/** Mulberry32: small seeded generator returning floats in [0, 1). */
export function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Suspension bridge profile, shared by meshes, colliders and traffic. */
export class Bridge {
  constructor({ x, stone }) {
    Object.assign(this, { x, stone });
    this.mid = (SHORE + FAR_SHORE) / 2;
    this.towers = [this.mid - 190, this.mid + 190];
    this.half = 13;
    this.top = stone ? 98 : 104;
    this.cables = stone ? [-14.2, -1.6, 1.6, 14.2] : [-14.2, 14.2];
    this.end = this.mid + 320 + 345;
  }

  /** Road surface height at `z`: cambered over the river, then a straight ramp to street level. */
  deck(z) {
    const d = Math.abs(z - this.mid);
    return d < 345 ? 36 + 5 * (1 - (d / 345) ** 2) : Math.max(GROUND + 0.02, 36 - ((d - 345) / 320) * (36 - GROUND));
  }

  /** Main cable height at `z`; cables end at the anchorages on both shores. */
  cable(z) {
    const d = Math.abs(z - this.mid), top = this.top - 2;
    if (d <= 190) return 47 + (top - 47) * (d / 190) ** 2;
    const t = (d - 190) / 155;
    return top + (37.5 - top) * t - 26 * t * (1 - t);
  }
}

const inBridgeCorridor = (x0, x1) => x0 < 24 && x1 > -24;

/** Tower-height potential: two downtown clusters behind a lower waterfront. */
function density(x, z) {
  const peak = (px, pz, r) => Math.exp(-((x - px) ** 2 + (z - pz) ** 2) / r ** 2);
  return Math.min(1, 0.2 + 0.85 * peak(-330, -520, 300) + 0.95 * peak(240, -840, 360) + 0.5 * peak(620, -420, 240) + 0.4 * peak(-760, -900, 300));
}

export function buildLayout(seed = 20) {
  const rnd = random(seed), pick = (a) => a[Math.floor(rnd() * a.length)], range = (a, b) => a + (b - a) * rnd();
  const masses = [], trims = [], solids = [], tanks = [], trees = [], lamps = [], blocks = [], signs = [];

  const mass = (x0, y0, z0, x1, y1, z1, look, more) => masses.push({ x0, y0, z0, x1, y1, z1, ...look, seed: rnd(), ...more });
  const trim = (x0, y0, z0, x1, y1, z1, color, glow = 0) => trims.push({ x0, y0, z0, x1, y1, z1, color, glow });
  /** A shape from `SHAPES` in city.js standing on (x, y, z) and filling w × h × d. */
  const solid = (shape, x, y, z, w, h, d, color, more) => solids.push({ shape, x, y, z, w, h, d, color, glow: 0, axis: 'y', ...more });
  const mast = (x, y, z, h, r = 0.2) => { solid('pole', x, y, z, r * 3.4, h * 0.3, r * 3.4, PAINT.iron); solid('pole', x, y + h * 0.3, z, r * 1.6, h * 0.7, r * 1.6, PAINT.iron); solid('ball', x, y + h, z, 0.7, 0.7, 0.7, rgb(0xff3a3a), { glow: 6 }); };

  /** A ring around a box, standing out by `out`: parapets, cornices, belts. */
  const ring = (x0, z0, x1, z1, y0, y1, color, out = 0.3, t = 0.4, glow = 0) => {
    trim(x0 - out, y0, z0 - out, x1 + out, y1, z0 + t, color, glow);
    trim(x0 - out, y0, z1 - t, x1 + out, y1, z1 + out, color, glow);
    trim(x0 - out, y0, z0 + t, x0 + t, y1, z1 - t, color, glow);
    trim(x1 - t, y0, z0 + t, x1 + out, y1, z1 - t, color, glow);
  };
  const cornice = (x0, z0, x1, z1, y, color, k = 1) => {
    ring(x0, z0, x1, z1, y - 0.9 * k, y - 0.35 * k, color, 0.35 * k);
    ring(x0, z0, x1, z1, y - 0.35 * k, y + 0.95, color, 0.8 * k, 0.45);
  };

  /** What accumulates on a flat roof: a stair house, a tank on legs, air units, ducts, skylights, a dish. */
  const roof = (x0, z0, x1, z1, y, look, old) => {
    const w = x1 - x0, d = z1 - z0;
    if (w < 9 || d < 9) return;
    const spot = (r) => [range(x0 + r, x1 - r), range(z0 + r, z1 - r)];
    const bw = range(3.5, Math.min(9, w * 0.42)), bd = range(3.5, Math.min(8, d * 0.42)), bx = range(x0 + 1.5, x1 - bw - 1.5), bz = range(z0 + 1.5, z1 - bd - 1.5), bh = range(2.8, 5);
    mass(bx, y, bz, bx + bw, y + bh, bz + bd, { ...look, style: STYLE.blank, bay: 3, floor: 3, lit: 0 });
    trim(bx - 0.25, y + bh, bz - 0.25, bx + bw + 0.25, y + bh + 0.3, bz + bd + 0.25, look.trim);
    if (rnd() < (old ? 0.65 : 0.12)) { const [x, z] = spot(3), s = range(0.9, 1.35); tanks.push({ x, y, z, s }); }
    for (let i = 0, n = 2 + Math.floor((w * d) / 170); i < n; i++) {
      const [x, z] = spot(2), k = rnd(), color = pick([PAINT.trim[2], PAINT.roof, PAINT.copper[0], PAINT.stone[3]]);
      if (k < 0.55) { const sx = range(1.3, 3.6), sy = range(0.9, 1.9), sz = range(1.2, 2.8); solid('box', x, y, z, sx, sy, sz, color); solid('pole', x, y + sy, z, sx * 0.55, 0.2, sx * 0.55, PAINT.dark[0]); }
      else if (k < 0.75) solid('box', x, y, z, range(3, 7), 0.7, 0.8, color);
      else if (k < 0.9) solid('prism', x, y, z, range(2.5, 5), 1.6, range(2, 3.4), rgb(0x9fd8f0), { glow: 0.25 });
      else solid('pole', x, y, z, 0.7, range(1.8, 3.4), 0.7, color);
    }
  };

  /** Fire escape on a street face: a landing per floor with a ladder between them. */
  const escape = (x, z, y0, y1, floor, out) => {
    for (let y = y0 + floor * 2; y < y1 - 2; y += floor) {
      trim(Math.min(x, x + out * 1.3), y, z - 2.6, Math.max(x, x + out * 1.3), y + 0.12, z + 2.6, PAINT.dark[1]);
      trim(x + out * 1.24 - 0.05, y + 0.9, z - 2.6, x + out * 1.24 + 0.05, y + 1, z + 2.6, PAINT.dark[1]);
      solid('ladder', x + out * 0.8, y - floor + 0.1, z, 0.5, floor, 3.6, PAINT.dark[1], { flip: Math.round(y / floor) % 2 });
    }
  };

  const panelSign = (x0, x1, z, dir, y, h, kind) => signs.push({ x0, x1, z0: z, z1: z + dir * 0.35, y0: y, y1: y + h, axis: 'z', dir, tile: [kind, Math.floor(rnd() * TILES[kind])], color: pick(PAINT.neon) });
  const sideSign = (z0, z1, x, dir, y, h, kind) => signs.push({ x0: x, x1: x + dir * 0.35, z0, z1, y0: y, y1: y + h, axis: 'x', dir, tile: [kind, Math.floor(rnd() * TILES[kind])], color: pick(PAINT.neon) });
  /** Neon on the street faces of one flat wall block from `y0` to `y1`: blade signs low down, murals and tubes on bigger walls. */
  const advertise = (x0, z0, x1, z1, y0, y1, faces, neon) => {
    const h = y1 - y0;
    for (const [axis, dir] of faces) {
      const x = dir > 0 ? x1 : x0, z = dir > 0 ? z1 : z0, w = axis === 'x' ? z1 - z0 : x1 - x0, c = axis === 'x' ? (z0 + z1) / 2 : (x0 + x1) / 2;
      if (y0 < 1 && rnd() < 0.3 + neon * 0.6) {
        const y = GROUND + range(7, 13), k = c + range(-0.35, 0.35) * w, tile = ['tall', Math.floor(rnd() * TILES.tall)], color = pick(PAINT.neon), sh = range(9, 13), sw = sh / 4;
        if (y + sh < y1) signs.push(axis === 'x' ? { x0: x + dir * 0.4, x1: x + dir * (0.4 + sw), z0: k - 0.2, z1: k + 0.2, y0: y, y1: y + sh, axis: 'z', dir: 0, tile, color } : { z0: z + dir * 0.4, z1: z + dir * (0.4 + sw), x0: k - 0.2, x1: k + 0.2, y0: y, y1: y + sh, axis: 'x', dir: 0, tile, color });
      }
      const side = Math.min(w * 0.8, 30);
      if (h > side * 1.35 + 14 && side > 11 && rnd() < 0.05 + neon * 0.55) {
        const y = Math.max(y0 + 2, GROUND + range(12, Math.max(13, Math.min(y1 - side - 6, 70))));
        (axis === 'x' ? sideSign : panelSign)(c - side / 2, c + side / 2, axis === 'x' ? x : z, dir, y, side, 'mural');
      }
      if (rnd() < neon * 0.7) {
        const color = pick(PAINT.neon), a = Math.max(GROUND + 6, y0 + 0.6), b = y1 - 1;
        for (const s of [-1, 1]) { const k = c + s * (w / 2 - 0.6); trim(...(axis === 'x' ? [Math.min(x, x + dir * 0.3), a, k - 0.08, Math.max(x, x + dir * 0.3), b, k + 0.08] : [k - 0.08, a, Math.min(z, z + dir * 0.3), k + 0.08, b, Math.max(z, z + dir * 0.3)]), color, 3.4); }
      }
    }
  };

  /** Tower tops that make the skyline readable. */
  const crown = (x0, z0, x1, z1, y, look) => {
    const x = (x0 + x1) / 2, z = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0, s = Math.min(w, d), k = rnd(), metal = pick([...PAINT.copper, ...PAINT.copper, PAINT.gold[0], PAINT.slate[0], PAINT.slate[1]]);
    if (k < 0.34) { const h = s * range(0.7, 1.5); solid('pyramid', x, y, z, w * 0.94, h, d * 0.94, metal); mast(x, y + h - 1, z, range(8, 18)); }
    else if (k < 0.55) { mass(x - s * 0.4, y, z - s * 0.4, x + s * 0.4, y + 7, z + s * 0.4, { ...look, floor: 3.5 }, { round: true }); solid('dome', x, y + 7, z, s * 0.84, s * 0.46, s * 0.84, metal); mast(x, y + 6.6 + s * 0.46, z, range(5, 12)); }
    else if (k < 0.75) {
      let [a, h] = [s * 0.68, y];
      for (let i = 0; i < 3; i++) { const t = range(4, 7); mass(x - a / 2, h, z - a / 2, x + a / 2, h + t, z + a / 2, { ...look, style: STYLE.deco, floor: t }); ring(x - a / 2, z - a / 2, x + a / 2, z + a / 2, h + t - 0.5, h + t + 0.5, look.trim); h += t; a *= 0.66; }
      solid('spire', x, h, z, a * 0.9, s * 1.3, a * 0.9, metal);
    } else roof(x0, z0, x1, z1, y, look, true);
  };

  const building = (x0, z0, x1, z1, faces) => {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0, y = GROUND + CURB;
    const far = cz > 0, k = far ? 0.12 : density(cx, cz), shore = !far && cz > -110, neon = far ? 0 : Math.exp(-(((cx + 150) / 170) ** 2) - ((cz + 520) / 330) ** 2);
    let h = 18 + 42 * rnd() + 170 * k * k * range(0.5, 1.3) + 60 * k * rnd() + (rnd() < 0.16 ? 45 : 0);
    if (shore) h = Math.min(h, range(20, 52));
    if (far) h = range(16, 58) + (rnd() < 0.15 ? 50 : 0);
    const kind = h < 52 ? pick(['brick', 'brick', 'brick', 'stone', 'panel', 'brick']) : h < 105 ? pick(['brick', 'stone', 'stone', 'deco', 'ribbon', 'glass', 'panel']) : pick(['stone', 'deco', 'deco', 'glass', 'glass', 'ribbon']);
    const floor = { brick: 3.5, stone: 3.6, glass: 3.5, deco: 3.7, ribbon: 3.7, panel: 3.9 }[kind], bay = { brick: range(2.7, 3.4), stone: range(2.8, 3.6), glass: range(1.35, 1.8), deco: range(2.5, 3.1), ribbon: range(3.4, 4.6), panel: range(3.6, 4.8) }[kind];
    const wall = pick(PAINT[{ deco: 'stone', ribbon: 'stone' }[kind] ?? kind]), tint = range(0.82, 1.12);
    const look = { style: STYLE[kind], wall: wall.map((c) => c * tint), trim: kind === 'glass' || kind === 'panel' ? pick([...PAINT.trim, PAINT.stone[3], PAINT.dark[0]]) : pick(PAINT.trim), bay, floor, lit: Math.min(0.75, range(0.05, 0.22) + neon * 0.35) };
    const floors = Math.max(4, Math.round(h / floor)), top = y + floors * floor;
    h = floors * floor;

    if (kind === 'deco' || (kind === 'stone' && h > 80 && rnd() < 0.6)) {
      const tiers = h > 120 ? 4 : 3;
      let [a, b, c, e] = [x0, z0, x1, z1], y0 = y;
      for (let i = 0; i < tiers; i++) {
        const y1 = i === tiers - 1 ? top : y + Math.round((h * [0.4, 0.68, 0.87][i]) / floor) * floor;
        mass(a, y0, b, c, y1, e, look);
        cornice(a, b, c, e, y1, look.trim, 0.8);
        if (!i) advertise(a, b, c, e, y0, y1, faces, neon);
        for (const [px, pz] of [[a, b], [c, b], [a, e], [c, e]]) trim(px - 0.35, y0, pz - 0.35, px + 0.35, y1 + 1.6, pz + 0.35, look.trim);
        const inset = Math.min(c - a, e - b) * 0.12;
        if (i === tiers - 1) crown(a, b, c, e, y1, look);
        a += inset; b += inset; c -= inset; e -= inset; y0 = y1;
      }
      return;
    }
    if (kind === 'ribbon' && Math.min(w, d) > 18 && rnd() < 0.55) {
      const r = Math.min(w, d) / 2, base = y + 3 * floor;
      mass(x0, y, z0, x1, base, z1, { ...look, style: STYLE.stone });
      cornice(x0, z0, x1, z1, base, look.trim, 0.6);
      advertise(x0, z0, x1, z1, y, base, faces, neon);
      mass(cx - r, base, cz - r, cx + r, top, cz + r, look, { round: true });
      solid('disc', cx, top, cz, r * 2 + 1.6, 1.4, r * 2 + 1.6, look.trim);
      mass(cx - r * 0.6, top + 1.4, cz - r * 0.6, cx + r * 0.6, top + 7, cz + r * 0.6, look, { round: true });
      for (let i = 0; i < 9; i++) { const t = i * 0.698 + 0.2, s = range(1.4, 2.6); solid('box', cx + Math.cos(t) * r * 0.8, top + 1.4, cz + Math.sin(t) * r * 0.8, s, range(1, 2.2), s, pick([PAINT.trim[2], PAINT.roof, PAINT.stone[3]])); }
      solid('dome', cx, top + 7, cz, r * 1.25, r * 0.4, r * 1.25, pick(PAINT.copper));
      mast(cx, top + 6.5 + r * 0.4, cz, range(6, 16));
      return;
    }
    if (h > 66 && w > 22) {
      const base = y + 4 * floor, i = range(1.5, 5), [a, b, c, e] = [x0 + i, z0 + i, x1 - i, z1 - i];
      mass(x0, y, z0, x1, base, z1, { ...look, style: kind === 'glass' ? STYLE.stone : look.style });
      cornice(x0, z0, x1, z1, base, look.trim, 0.7);
      mass(a, base, b, c, top, e, look);
      advertise(a, b, c, e, base, top, faces, neon);
      if (kind === 'glass') {
        ring(a, b, c, e, top - 0.4, top + 3.2, look.trim, 0.12, 0.3);
        const s = rnd();
        if (s < 0.4) solid('wedge', (a + c) / 2, top, (b + e) / 2, c - a - 1, range(8, 20), e - b - 1, look.wall.map((v) => v * 1.4), { flip: rnd() < 0.5 });
        else if (s < 0.7) { const n = 5, sw = (c - a - 4) / n; for (let j = 0; j < n; j++) mass(a + 2 + sw * j, top, b + 2, a + 2 + sw * (j + 1), top + 3 + 3.4 * j, e - 2, { ...look, style: STYLE.blank }); }
        else { roof(a, b, c, e, top, look, false); mast((a + c) / 2, top, (b + e) / 2, range(14, 34), 0.35); }
      } else {
        cornice(a, b, c, e, top, look.trim, 0.9);
        for (let f = 8; f < floors - 6; f += 8) ring(a, b, c, e, y + f * floor - 0.25, y + f * floor + 0.3, look.trim, 0.28);
        (h > 100 ? crown : roof)(a, b, c, e, top, look, true);
      }
      return;
    }
    advertise(x0, z0, x1, z1, y, top, faces, neon);
    // Walk-ups and lofts, some with a rear light-court notch.
    const parts = kind === 'brick' && w > 20 && d > 24 && rnd() < 0.5 ? [[x0, z0 + d * 0.55, x1, z1], [x0, z0, x1 - w * range(0.25, 0.4), z0 + d * 0.55]] : [[x0, z0, x1, z1]];
    for (const [a, b, c, e] of parts) {
      mass(a, y, b, c, top, e, look);
      cornice(a, b, c, e, top, look.trim, kind === 'brick' ? 1.1 : 0.6);
      ring(a, b, c, e, y + floor * 1.35, y + floor * 1.35 + 0.45, look.trim, 0.3);
    }
    const [a, b, c, e] = parts[0];
    if (rnd() < 0.14) { solid('hip', (a + c) / 2, top + 0.6, (b + e) / 2, c - a - 0.6, 6, e - b - 0.6, pick(PAINT.copper)); }
    else roof(a, b, c, e, top, look, kind !== 'panel');
    if (kind === 'brick' && h < 60) for (const [axis, dir] of faces) if (axis === 'x' && rnd() < 0.55) escape(dir > 0 ? x1 : x0, range(z0 + d * 0.62, z1 - 4), y, top, floor, dir);
    if (w > 16 && h < 90 && rnd() < 0.13) {
      const sw = Math.min(16, w * 0.7), sh = sw / 4, z = z1 - 2;
      for (const s of [-1, 0, 1]) trim(cx + s * sw * 0.42 - 0.12, top, z - 0.45, cx + s * sw * 0.42 + 0.12, top + 3 + sh, z - 0.2, PAINT.iron);
      panelSign(cx - sw / 2, cx + sw / 2, z, 1, top + 3, sh, 'wide');
    }
  };

  const landmark = () => {
    const { x, z } = SPIRE, look = { style: STYLE.deco, wall: PAINT.stone[0], trim: PAINT.gold[0], bay: 2.6, floor: 4, lit: 0.45 };
    let y = GROUND + CURB;
    for (const [half, h] of [[31, 28], [24, 140], [20, 88], [16, 60], [11, 28]]) {
      mass(x - half, y, z - half, x + half, y + h, z + half, look);
      cornice(x - half, z - half, x + half, z + half, y + h, look.trim, 1.2);
      for (const a of [-half, half]) for (const b of [-half, half]) trim(x + a - 0.8, y, z + b - 0.8, x + a + 0.8, y + h + 4, z + b + 0.8, look.trim);
      y += h;
    }
    solid('spire', x, y, z, 15, 80, 15, PAINT.gold[1]);
    solid('ball', x, y + 80, z, 2.4, 2.4, 2.4, rgb(0xffe6a0), { glow: 8 });
  };

  /** Tower crane over a half-built frame. */
  const site = (x0, z0, x1, z1) => {
    const y = GROUND + CURB, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, n = 6 + Math.floor(rnd() * 7), color = PAINT.crane;
    for (let i = 0; i <= n; i++) trim(x0 + 2, y + i * 4, z0 + 2, x1 - 2, y + i * 4 + 0.5, z1 - 2, PAINT.stone[3]);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) { const x = x0 + 3 + ((x1 - x0 - 6) * i) / 4, z = z0 + 3 + ((z1 - z0 - 6) * j) / 3; trim(x - 0.35, y, z - 0.35, x + 0.35, y + n * 4 + (i % 2 ? 3 : 0), z + 0.35, PAINT.brick[2]); }
    const h = n * 4 + range(26, 48), dir = cx > 0 ? -1 : 1;
    for (let t = 0; t < h; t += 4) solid('truss', cx, y + t, cz, 2.2, 4, 2.2, color);
    for (let t = -4; t < 13; t++) solid('truss', cx + dir * t * 4, y + h + 1, cz, 1.7, 4, 1.7, color, { axis: 'x' });
    solid('box', cx + dir * 1.8, y + h - 2.6, cz, 2, 2.6, 2, color);
    solid('box', cx - dir * 14, y + h - 1.4, cz, 4, 2.6, 2.2, PAINT.stone[3]);
    solid('spire', cx, y + h + 1.8, cz, 2.4, 8, 2.4, color);
    solid('pole', cx + dir * 34, y + h - 22, cz, 0.1, 22, 0.1, PAINT.dark[0]);
  };

  const block = (x0, z0, x1, z1) => {
    const corridor = inBridgeCorridor(x0, x1);
    blocks.push({ x0, z0, x1, z1 });
    const s = 4.5, west = corridor && x0 > 0 ? 14 : s, east = corridor && x1 < 0 ? 14 : s;
    const [a, b, c, e] = [x0 + west, z0 + s, x1 - east, z1 - s];
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    if (Math.abs(cx - SPIRE.x) < 40 && Math.abs(cz - SPIRE.z) < 40) return landmark();
    const special = rnd();
    if (special < 0.06) {
      for (let i = 0; i < 30; i++) trees.push({ x: range(a, c), z: range(b, e), s: range(0.8, 1.6), hue: rnd() });
      return;
    }
    if (special < 0.09) return site(a, b, c, e);
    const cols = pick([2, 2, 3, 3, 4]), rows = pick([1, 2, 2]);
    const xs = [a], zs = [b];
    for (let i = 1; i < cols; i++) xs.push(a + ((c - a) * (i + range(-0.15, 0.15))) / cols);
    for (let i = 1; i < rows; i++) zs.push(b + ((e - b) * (i + range(-0.12, 0.12))) / rows);
    xs.push(c); zs.push(e);
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const gap = rnd() < 0.3 ? range(2, 5) : 0.05, faces = [];
      if (i === 0) faces.push(['x', -1]);
      if (i === cols - 1) faces.push(['x', 1]);
      if (j === 0) faces.push(['z', -1]);
      if (j === rows - 1) faces.push(['z', 1]);
      building(xs[i], zs[j], xs[i + 1] - (i < cols - 1 ? gap : 0), zs[j + 1] - (j < rows - 1 ? 0.05 : 0), faces);
    }
  };

  const district = (area, firstRow, rows) => {
    for (let j = 0; j < rows; j++) for (let x = area.x0; x < area.x1; x += PITCH.x) {
      const z = firstRow + j * PITCH.z, x0 = x + ROAD.x / 2, x1 = x + PITCH.x - ROAD.x / 2, z0 = z + ROAD.z / 2, z1 = z + PITCH.z - ROAD.z / 2;
      block(x0, z0, x1, z1);
      for (const lx of [x0 + 1, x1 - 1]) for (const f of [0.2, 0.5, 0.8]) {
        lamps.push({ x: lx, z: z0 + (z1 - z0) * f, dx: lx === x0 + 1 ? -1 : 1 });
        if (rnd() < 0.7) trees.push({ x: lx, z: z0 + (z1 - z0) * (f + 0.13), s: range(0.75, 1.15), hue: rnd() });
      }
    }
  };
  district(CITY, CITY.z0, 17);
  district(FAR, FAR_SHORE + 14, 5);
  for (let x = CITY.x0 + 12; x < CITY.x1; x += 14) {
    if (Math.abs(x) < 20) continue;
    trees.push({ x: x + range(-3, 3), z: -4.5, s: range(0.9, 1.4), hue: rnd() });
    if (Math.round(x) % 2) lamps.push({ x, z: -1.6, dx: 0 });
  }

  // A few giant screens on towers that face the river, each on the best free wall near a chosen spot.
  const taken = new Set();
  for (const [i, [x, z]] of [[-70, -150], [130, -230], [-150, -330], [60, -480], [-60, -640], [240, -400], [-330, -420], [330, -700]].entries()) {
    let best, score = 160;
    for (const m of masses) {
      const w = m.x1 - m.x0, h = m.y1 - m.y0, far = Math.hypot((m.x0 + m.x1) / 2 - x, m.z1 - z) - Math.min(w, 40) * 2;
      if (m.round || m.style === STYLE.blank || taken.has(m) || w < 19 || h < w * 1.1 || far > score) continue;
      const y = m.y1 - w * 0.95 - 3;
      if (masses.some((o) => o !== m && o.z0 >= m.z1 - 1 && o.z0 < m.z1 + 34 && o.x0 < m.x1 - 2 && o.x1 > m.x0 + 2 && o.y1 > y + 4)) continue;
      best = m; score = far;
    }
    if (!best) continue;
    taken.add(best);
    const w = (best.x1 - best.x0) * 0.9, c = (best.x0 + best.x1) / 2, y = best.y1 - w - 2.5;
    signs.push({ x0: c - w / 2, x1: c + w / 2, z0: best.z1 + 0.5, z1: best.z1 + 1.1, y0: y, y1: y + w, axis: 'z', dir: 1, tile: ['giant', i % TILES.giant], color: PAINT.neon[i % 2] });
  }

  // The city goes on beyond the playable grid: plain towers, thinning out towards the horizon.
  const outskirts = (x, z) => {
    const w = range(26, 60), d = range(26, 52), h = 24 + 60 * rnd() ** 2 + (rnd() < 0.2 ? range(40, 170) : 0), kind = pick(['brick', 'stone', 'stone', 'deco', 'glass', 'ribbon', 'panel']), trimColor = pick(PAINT.trim);
    const look = { style: STYLE[kind], wall: pick(PAINT[{ deco: 'stone', ribbon: 'stone' }[kind] ?? kind]), trim: trimColor, bay: 3.4, floor: 3.8, lit: range(0.2, 0.45) };
    mass(x - w / 2, GROUND, z - d / 2, x + w / 2, GROUND + h * 0.7, z + d / 2, look);
    mass(x - w * 0.34, GROUND + h * 0.7, z - d * 0.34, x + w * 0.34, GROUND + h, z + d * 0.34, look);
    if (h > 90 && rnd() < 0.5) solid(pick(['pyramid', 'spire', 'dome']), x, GROUND + h, z, w * 0.5, w * range(0.4, 1.1), w * 0.5, pick(PAINT.copper));
  };
  for (let x = -2900; x < 2900; x += 66) for (let z = -3300; z < 3000; z += 62) {
    const inCity = Math.abs(x) < 1035 && z > CITY.z0 - 40 && z < FAR.z1 + 40, inRiver = z > -44 && z < FAR_SHORE + 44, d = Math.hypot(x, z + 300);
    if (!inCity && !inRiver && d < 2900 && rnd() < 0.82) outskirts(x + range(-9, 9), z + range(-8, 8));
  }

  const rails = [];
  for (let x = CITY.x0; x < CITY.x1; x += 20) if (Math.abs(x) > 24) rails.push(x);
  const bridges = [new Bridge({ x: 0, stone: true }), new Bridge({ x: 600, stone: false })];
  const boats = Array.from({ length: 34 }, () => ({ x: range(-900, 900), z: range(50, 640), r: range(0, 6.28), s: range(0.8, 1.7), kind: rnd() < 0.55 ? 0 : 1 }))
    .filter((b) => bridges.every((g) => Math.abs(b.x - g.x) > 40));
  return { masses, trims, solids, tanks, trees, lamps, blocks, signs, bridges, boats, rails };
}

function bridgeColliders(world, g) {
  const { x, half } = g, start = 2 * g.mid - g.end;
  const slab = (z0, z1, thick) => { const y = Math.max(g.deck(z0), g.deck(z1)); world.add(x - half, y - thick, z0, x + half, y, z1); };
  for (let z = SHORE; z < FAR_SHORE; z += 7.5) {
    const z1 = Math.min(z + 7.5, FAR_SHORE), y = g.deck((z + z1) / 2);
    slab(z, z1, 1.3);
    for (const s of [-1, 1]) world.add(x + s * half - 0.35, y - 4.6, z, x + s * half + 0.35, y + 2.2, z1);
  }
  for (let z = start; z < SHORE; z += 2.5) slab(z, z + 2.5, 1.6);
  for (let z = FAR_SHORE; z < g.end; z += 2.5) slab(z, z + 2.5, 1.6);
  for (const c of g.cables) for (let z = SHORE; z < FAR_SHORE; z += 1) {
    const a = g.cable(z), b = g.cable(z + 1), y = Math.max(a, b);
    world.add(x + c - 0.32, Math.min(a, b) - 0.3, z, x + c + 0.32, y + 0.3, z + 1);
  }
  for (const z of g.towers) {
    const box = (x0, y0, x1, y1, d = 7) => world.add(x + x0, y0, z - d, x + x1, y1, z + d);
    if (g.stone) {
      box(-19, -12, 19, 6, 9);
      box(-17.5, 6, 17.5, g.deck(z) - 1.3);
      for (const [a, b] of [[-17.5, -12.4], [-3, 3], [12.4, 17.5]]) box(a, 6, b, g.top - 4);
      for (const s of [-1, 1]) ARCH.forEach(([w, y0, y1]) => {
        const [a, b] = [7.7 - w, 7.7 + w];
        box(Math.min(s * 3, s * a), y0, Math.max(s * 3, s * a), y1);
        box(Math.min(s * b, s * 12.4), y0, Math.max(s * b, s * 12.4), y1);
      });
      box(-17.5, 84, 17.5, g.top - 4);
      box(-18.6, g.top - 4, 18.6, g.top, 8);
    } else {
      box(-17, -12, 17, 5, 7);
      for (const s of [-1, 1]) box(s * 14.2 - 1.8, 5, s * 14.2 + 1.8, g.top, 2.4);
      for (const y of [26, 62, 82, g.top - 4]) box(-14, y, 14, y + 3.5, 1.6);
    }
  }
}

/** Pointed-arch opening as stacked slices: [half width, y0, y1]. Shared with the tower mesh. */
export const ARCH = [[4.4, 68, 72], [3.7, 72, 75.5], [2.8, 75.5, 79], [1.6, 79, 82], [0.6, 82, 84]];

/** Stand-ins for curved and sloped shapes: stacked boxes as [half width, from, to] shares of the shape. */
const STACK = {
  dome: [[0.46, 0, 0.45], [0.36, 0.45, 0.75], [0.18, 0.75, 1]], pyramid: [[0.42, 0, 0.3], [0.28, 0.3, 0.6], [0.12, 0.6, 1]], spire: [[0.36, 0, 0.3], [0.2, 0.3, 0.65], [0.07, 0.65, 1]],
  hip: [[0.45, 0, 0.35], [0.36, 0.35, 0.75], [0.3, 0.75, 1]], prism: [[0.42, 0, 0.5], [0.2, 0.5, 1]], wedge: [[0.5, 0, 0.4]], ladder: [],
};

export function addColliders(world, layout) {
  for (const a of [CITY, FAR]) world.add(-3000, -30, a === CITY ? -3300 : a.z0, 3000, GROUND, a === CITY ? a.z1 : 3000);
  for (const b of layout.blocks) world.add(b.x0, GROUND, b.z0, b.x1, GROUND + CURB, b.z1);
  for (const m of layout.masses) {
    if (!m.round) { world.add(m.x0, m.y0, m.z0, m.x1, m.y1, m.z1); continue; }
    const x = (m.x0 + m.x1) / 2, z = (m.z0 + m.z1) / 2, r = (m.x1 - m.x0) / 2;
    for (const [a, b] of [[0.97, 0.3], [0.71, 0.71], [0.88, 0.5], [0.5, 0.88], [0.3, 0.97]]) world.add(x - r * a, m.y0, z - r * b, x + r * a, m.y1, z + r * b);
  }
  for (const m of layout.trims) world.add(m.x0, m.y0, m.z0, m.x1, m.y1, m.z1);
  for (const s of layout.solids) {
    if (s.axis === 'x') world.add(s.x - s.h / 2, s.y - s.w / 2, s.z - s.d / 2, s.x + s.h / 2, s.y + s.w / 2, s.z + s.d / 2);
    else for (const [k, a, b] of STACK[s.shape] ?? [[0.5, 0, 1]]) world.add(s.x - s.w * k, s.y + s.h * a, s.z - s.d * k, s.x + s.w * k, s.y + s.h * b, s.z + s.d * k);
  }
  for (const t of layout.tanks) world.add(t.x - 1.9 * t.s, t.y, t.z - 1.9 * t.s, t.x + 1.9 * t.s, t.y + 7 * t.s, t.z + 1.9 * t.s);
  for (const s of layout.signs) world.add(Math.min(s.x0, s.x1), s.y0, Math.min(s.z0, s.z1), Math.max(s.x0, s.x1), s.y1, Math.max(s.z0, s.z1));
  world.add(CITY.x0, RAIL.y - 1.4, RAIL.z - RAIL.half, CITY.x1, RAIL.y, RAIL.z + RAIL.half);
  for (const x of layout.rails) for (const s of [-1, 1]) world.add(x - 0.5, GROUND, RAIL.z + s * 3.6 - 0.5, x + 0.5, RAIL.y - 1.4, RAIL.z + s * 3.6 + 0.5);
  for (const g of layout.bridges) bridgeColliders(world, g);
}
