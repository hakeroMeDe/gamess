/**
 * The city as pure data: where every building mass, prop, tree, lamp and bridge part stands.
 *
 * `buildLayout()` is deterministic and has no rendering dependencies. Meshes (`city.js`, `bridge.js`,
 * `streets.js`) and colliders (`addColliders`) are both derived from it, so what you see is what you hit.
 * Units are metres; the river runs along x between `SHORE` and `FAR_SHORE`, the metropolis lies at z < 0.
 */

export const GROUND = 4;
export const CURB = 0.16;
/** Street grid pitch. Traffic timing in `traffic.js` relies on it being uniform. */
export const PITCH = { x: 100, z: 80 };
export const ROAD = { x: 16, z: 12 };
export const ORIGIN_Z = -16;
export const SHORE = 0;
export const FAR_SHORE = 690;
export const CITY = { x0: -1000, x1: 1000, z0: ORIGIN_Z - 17 * PITCH.z, z1: SHORE };
export const FAR = { x0: -1000, x1: 1000, z0: FAR_SHORE, z1: FAR_SHORE + 14 + 5 * PITCH.z };
export const SPIRE = { x: 250, z: -936 };

export const STYLE = { brick: 0, concrete: 1, glass: 2, deco: 3, ribbon: 4, blank: 5 };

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
  constructor({ x, stone, lamp }) {
    Object.assign(this, { x, stone, lamp });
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
  return Math.min(1, 0.12 + 0.85 * peak(-330, -470, 260) + 0.95 * peak(240, -840, 330) + 0.45 * peak(620, -420, 220) + 0.4 * peak(-760, -900, 300));
}

export function buildLayout(seed = 20) {
  const rnd = random(seed), pick = (a) => a[Math.floor(rnd() * a.length)], range = (a, b) => a + (b - a) * rnd();
  const masses = [], trims = [], tanks = [], units = [], masts = [], trees = [], lamps = [], blocks = [], signs = [];

  const mass = (x0, y0, z0, x1, y1, z1, style, tone, bay, floor, lit) => masses.push({ x0, y0, z0, x1, y1, z1, style, tone, bay, floor, lit, seed: rnd() });
  const trim = (x0, y0, z0, x1, y1, z1, tone) => trims.push({ x0, y0, z0, x1, y1, z1, tone });

  const parapet = (x0, z0, x1, z1, y, tone, h = 1.1, out = 0.25, t = 0.35) => {
    trim(x0 - out, y - 0.35, z0 - out, x1 + out, y + h, z0 + t, tone);
    trim(x0 - out, y - 0.35, z1 - t, x1 + out, y + h, z1 + out, tone);
    trim(x0 - out, y - 0.35, z0 + t, x0 + t, y + h, z1 - t, tone);
    trim(x1 - t, y - 0.35, z0 + t, x1 + out, y + h, z1 - t, tone);
  };

  const roof = (x0, z0, x1, z1, y, tone, old) => {
    const w = x1 - x0, d = z1 - z0;
    if (w < 9 || d < 9) return;
    const bw = range(3.5, Math.min(8, w * 0.4)), bd = range(3.5, Math.min(7, d * 0.4)), bx = range(x0 + 1.5, x1 - bw - 1.5), bz = range(z0 + 1.5, z1 - bd - 1.5);
    mass(bx, y, bz, bx + bw, y + range(2.8, 5), bz + bd, STYLE.blank, tone, 3, 3, 0);
    if (old && rnd() < 0.6) tanks.push({ x: range(x0 + 3, x1 - 3), y, z: range(z0 + 3, z1 - 3), s: range(0.85, 1.2) });
    for (let i = 0, n = 1 + Math.floor((w * d) / 220); i < n; i++) units.push({ x: range(x0 + 2, x1 - 2), y, z: range(z0 + 2, z1 - 2), sx: range(1.2, 3.4), sy: range(0.9, 1.9), sz: range(1.2, 2.6) });
  };

  const building = (x0, z0, x1, z1) => {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0, y = GROUND + CURB;
    const far = cz > 0, k = far ? 0.1 : density(cx, cz), shore = !far && cz > -120;
    let h = 16 + 34 * rnd() + 190 * k * k * range(0.45, 1.25) + 45 * k * rnd();
    if (shore) h = Math.min(h, range(22, 62));
    if (far) h = range(12, 38);
    const tone = rnd(), lit = range(0.12, 0.42) * (rnd() < 0.12 ? 1.9 : 1);
    const style = h < 58 ? pick([0, 0, 0, 1, 4]) : h < 110 ? pick([0, 1, 1, 3, 4, 2]) : pick([1, 2, 2, 3, 3, 4]);
    const bay = [range(2.6, 3.4), range(2.8, 3.8), range(1.5, 1.9), range(2.4, 3), range(3.2, 4.6)][style];
    const floor = [3.2, 3.3, 3.9, 3.5, 3.6][style];
    const top = y + Math.round(h / floor) * floor;

    if (style === STYLE.deco) {
      const tiers = h > 120 ? 4 : 3;
      let [a, b, c, e] = [x0, z0, x1, z1], y0 = y;
      for (let i = 0; i < tiers; i++) {
        const y1 = i === tiers - 1 ? top : y + Math.round(((top - y) * [0.42, 0.7, 0.87][i]) / floor) * floor;
        mass(a, y0, b, c, y1, e, style, tone, bay, floor, lit);
        parapet(a, b, c, e, y1, tone, 1.3, 0.3);
        const inset = Math.min((c - a) * 0.13, (e - b) * 0.13);
        if (i === tiers - 1) roof(a, b, c, e, y1, tone, true);
        a += inset; b += inset; c -= inset; e -= inset; y0 = y1;
      }
      if (h > 130) masts.push({ x: cx, y: top, z: cz, h: range(16, 34), r: 0.35, light: rnd() < 0.6 });
      return;
    }
    if (h > 70 && w > 26) {
      const base = y + 4 * floor, i = range(2, 6);
      mass(x0, y, z0, x1, base, z1, STYLE.concrete, tone, 3.4, floor, lit);
      parapet(x0, z0, x1, z1, base, tone);
      const [a, b, c, e] = [x0 + i, z0 + i, x1 - i, z1 - i];
      mass(a, base, b, c, top, e, style, tone, bay, floor, lit);
      parapet(a, b, c, e, top, tone, style === STYLE.glass ? 3 : 1.4, 0.1);
      roof(a, b, c, e, top, tone, false);
      if (h > 150) masts.push({ x: range(a + 4, c - 4), y: top, z: range(b + 4, e - 4), h: range(10, 26), r: 0.2, light: true });
      return;
    }
    // Walk-ups and slabs, some with a rear light-court notch.
    if (style === STYLE.brick && w > 20 && d > 24 && rnd() < 0.5) {
      const m = z0 + d * 0.55, n = w * range(0.25, 0.4);
      mass(x0, y, m, x1, top, z1, style, tone, bay, floor, lit);
      mass(x0, y, z0, x1 - n, top, m, style, tone, bay, floor, lit);
      parapet(x0, m, x1, z1, top, tone, 1, 0.35);
      parapet(x0, z0, x1 - n, m, top, tone, 1, 0.35);
      roof(x0, m, x1, z1, top, tone, true);
    } else {
      mass(x0, y, z0, x1, top, z1, style, tone, bay, floor, lit);
      parapet(x0, z0, x1, z1, top, tone, 1, style === STYLE.brick ? 0.45 : 0.15);
      roof(x0, z0, x1, z1, top, tone, style === STYLE.brick);
    }
    if (w > 16 && h > 30 && h < 90 && rnd() < 0.05) signs.push({ x: cx, y: top + 1, z: z1 - 0.6, w: Math.min(14, w * 0.6), h: 5.5, hue: rnd() });
  };

  const landmark = () => {
    const { x, z } = SPIRE;
    let y = GROUND + CURB;
    for (const [half, h, bay] of [[31, 28, 2], [25, 150, 1.8], [21.5, 100, 1.8], [17.5, 62, 1.8], [12, 26, 1.6]]) {
      mass(x - half, y, z - half, x + half, y + h, z + half, STYLE.glass, 0.35, bay, 4, 0.2);
      parapet(x - half, z - half, x + half, z + half, y + h, 0.35, 2, 0.1);
      y += h;
    }
    masts.push({ x, y, z, h: 92, r: 1.5, light: true, beacon: true });
  };

  const block = (x0, z0, x1, z1) => {
    const corridor = inBridgeCorridor(x0, x1);
    blocks.push({ x0, z0, x1, z1 });
    const s = 4.5, west = corridor && x0 > 0 ? 14 : s, east = corridor && x1 < 0 ? 14 : s;
    const [a, b, c, e] = [x0 + west, z0 + s, x1 - east, z1 - s];
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    if (Math.abs(cx - SPIRE.x) < 40 && Math.abs(cz - SPIRE.z) < 40) return landmark();
    if (rnd() < 0.07) {
      for (let i = 0; i < 26; i++) trees.push({ x: range(a, c), z: range(b, e), s: range(0.8, 1.5), hue: rnd() });
      return;
    }
    const cols = pick([1, 2, 2, 3, 3]), rows = pick([1, 1, 2, 2]);
    const xs = [a], zs = [b];
    for (let i = 1; i < cols; i++) xs.push(a + ((c - a) * (i + range(-0.15, 0.15))) / cols);
    for (let i = 1; i < rows; i++) zs.push(b + ((e - b) * (i + range(-0.12, 0.12))) / rows);
    xs.push(c); zs.push(e);
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const gap = rnd() < 0.3 ? range(2, 5) : 0.05;
      building(xs[i], zs[j], xs[i + 1] - (i < cols - 1 ? gap : 0), zs[j + 1] - (j < rows - 1 ? 0.05 : 0));
    }
  };

  const district = (area, firstRow, rows) => {
    for (let j = 0; j < rows; j++) for (let x = area.x0; x < area.x1; x += PITCH.x) {
      const z = firstRow + j * PITCH.z, x0 = x + ROAD.x / 2, x1 = x + PITCH.x - ROAD.x / 2, z0 = z + ROAD.z / 2, z1 = z + PITCH.z - ROAD.z / 2;
      block(x0, z0, x1, z1);
      for (const lx of [x0 + 1, x1 - 1]) for (const f of [0.2, 0.5, 0.8]) {
        lamps.push({ x: lx, z: z0 + (z1 - z0) * f, dx: lx === x0 + 1 ? -1 : 1 });
        if (rnd() < 0.55) trees.push({ x: lx, z: z0 + (z1 - z0) * (f + 0.13), s: range(0.6, 0.95), hue: rnd() });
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

  const bridges = [new Bridge({ x: 0, stone: true, lamp: 'warm' }), new Bridge({ x: 600, stone: false, lamp: 'blue' })];
  const boats = Array.from({ length: 16 }, () => ({ x: range(-700, 560), z: range(60, 630), r: range(0, 6.28), s: range(0.7, 1.3) }))
    .filter((b) => bridges.every((g) => Math.abs(b.x - g.x) > 40));
  return { masses, trims, tanks, units, masts, trees, lamps, blocks, signs, bridges, boats };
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

export function addColliders(world, layout) {
  for (const a of [CITY, FAR]) world.add(a.x0 - 60, -30, a.z0 - 60, a.x1 + 60, GROUND, a.z1 + (a === FAR ? 60 : 0));
  for (const b of layout.blocks) world.add(b.x0, GROUND, b.z0, b.x1, GROUND + CURB, b.z1);
  for (const list of [layout.masses, layout.trims]) for (const m of list) world.add(m.x0, m.y0, m.z0, m.x1, m.y1, m.z1);
  for (const t of layout.tanks) world.add(t.x - 1.9 * t.s, t.y, t.z - 1.9 * t.s, t.x + 1.9 * t.s, t.y + 7 * t.s, t.z + 1.9 * t.s);
  for (const u of layout.units) world.add(u.x - u.sx / 2, u.y, u.z - u.sz / 2, u.x + u.sx / 2, u.y + u.sy, u.z + u.sz / 2);
  for (const m of layout.masts) world.add(m.x - m.r, m.y, m.z - m.r, m.x + m.r, m.y + m.h, m.z + m.r);
  for (const s of layout.signs) world.add(s.x - s.w / 2, s.y, s.z - 0.3, s.x + s.w / 2, s.y + s.h, s.z + 0.3);
  for (const g of layout.bridges) bridgeColliders(world, g);
}
