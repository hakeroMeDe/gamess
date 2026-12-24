/** Neon signs: an atlas of our own words and pictures painted on a canvas, and the glowing boxes that carry it. */
import { CanvasTexture, MeshBasicNodeMaterial, SRGBColorSpace } from 'three/webgpu';
import { Fn, abs, attribute, fract, hash, mix, normalGeometry, positionGeometry, positionWorld, sin, smoothstep, step, texture, varying, vec2, vec3, vec4 } from 'three/tsl';
import { random } from '../world/layout.js';
import { clock, inHaze, ink } from './env.js';
import { instanced, mesh, pack, unitBox } from './instancing.js';

const SIZE = 2048, TALL = ['ОТЕЛЬ', 'ЛАПША', 'КИНО', 'ДЖАЗ', 'КНИГИ', 'ТАНЦЫ', 'АРКАДА', 'КОФЕ'], WIDE = ['КОМЕТА', 'ЛУНА-ПАРК', 'РАДИО 88', 'ОРБИТА'];
const FONT = 'Impact, "Arial Black", "DejaVu Sans", sans-serif';

/** Atlas cell in pixels: murals fill the top half, wide boards the next quarter, tall ones the last. */
const cellOf = ([kind, i]) => (kind === 'mural' ? [i * 512, 0, 512, 512] : kind === 'wide' ? [(i % 2) * 1024, 512 + Math.floor(i / 2) * 256, 1024, 256] : [i * 256, 1024, 256, 1024]);

const MURALS = [
  // Jellyfish under a pink moon.
  (c) => {
    c.fillStyle = '#ff3fa4'; c.beginPath(); c.arc(300, 200, 150, 0, 7); c.fill();
    for (let k = 0; k < 3; k++) {
      const x = [190, 360, 110][k], y = [230, 330, 400][k], r = [110, 70, 44][k];
      c.strokeStyle = '#8ff6ff'; c.lineWidth = r / 12;
      for (let i = -3; i <= 3; i++) { c.beginPath(); c.moveTo(x + i * r * 0.26, y); for (let s = 0; s < 9; s++) c.lineTo(x + i * r * 0.26 + Math.sin(s * 1.3 + i) * r * 0.16, y + s * r * 0.24); c.stroke(); }
      c.fillStyle = '#19d8ff'; c.beginPath(); c.arc(x, y, r, Math.PI, 0); c.quadraticCurveTo(x, y + r * 0.5, x - r, y); c.fill();
      c.fillStyle = '#d8fdff'; c.beginPath(); c.ellipse(x - r * 0.35, y - r * 0.5, r * 0.28, r * 0.13, -0.6, 0, 7); c.fill();
    }
  },
  // Paper crane over a striped sun.
  (c) => {
    for (let i = 0; i < 9; i++) { c.fillStyle = i % 2 ? '#ff6a3c' : '#ffd04a'; c.save(); c.beginPath(); c.arc(256, 270, 190, 0, 7); c.clip(); c.fillRect(0, 80 + i * 44, 512, 30); c.restore(); }
    const tri = (color, ...p) => { c.fillStyle = color; c.beginPath(); p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.fill(); };
    tri('#ffffff', [60, 130], [250, 300], [300, 360]); tri('#8fe8ff', [430, 90], [250, 300], [300, 360]); tri('#c8f4ff', [250, 300], [300, 360], [470, 330]); tri('#ffffff', [250, 300], [300, 360], [130, 410]); tri('#ff3f8e', [130, 410], [100, 360], [160, 385]);
  },
  // Rocket-comet with a tail of bands.
  (c) => {
    ['#ff2f92', '#ff7a3c', '#ffd24a', '#3fe6ff'].forEach((color, i) => { c.strokeStyle = color; c.lineWidth = 34; c.beginPath(); c.moveTo(-20, 380 + i * 40); c.quadraticCurveTo(200, 370 + i * 30, 350 + i * 12, 150 + i * 14); c.stroke(); });
    c.fillStyle = '#ffffff'; c.beginPath(); c.arc(380, 140, 66, 0, 7); c.fill();
    c.fillStyle = '#2a1a6c'; c.beginPath(); c.arc(400, 122, 26, 0, 7); c.fill();
    c.fillStyle = '#ffffff'; for (let i = 0; i < 40; i++) c.fillRect((i * 137) % 512, (i * 89) % 330, 5, 5);
  },
  // A cup of tea with a mountain of steam.
  (c) => {
    c.fillStyle = '#ff9ad0'; for (const [x, y, r] of [[180, 190, 70], [250, 130, 86], [330, 180, 74], [260, 220, 80]]) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
    c.fillStyle = '#20e0d0'; c.beginPath(); c.moveTo(110, 280); c.lineTo(400, 280); c.quadraticCurveTo(390, 450, 255, 460); c.quadraticCurveTo(120, 450, 110, 280); c.fill();
    c.strokeStyle = '#20e0d0'; c.lineWidth = 24; c.beginPath(); c.arc(405, 345, 46, -1.3, 1.7); c.stroke();
    c.fillStyle = '#0c6f88'; c.fillRect(140, 320, 235, 18); c.fillRect(150, 350, 215, 8);
  },
];

function atlas() {
  const canvas = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE }), c = canvas.getContext('2d'), rnd = random(4);
  const cell = (key, paint) => { const [x, y, w, h] = cellOf(key); c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.translate(x, y); paint(w, h); c.restore(); };
  c.textAlign = 'center'; c.textBaseline = 'middle';
  MURALS.forEach((paint, i) => cell(['mural', i], (w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, ['#1a1c9c', '#5c1a9c', '#141452', '#1c1470'][i]); g.addColorStop(1, ['#0c5cc8', '#c81f7c', '#4a1c94', '#7a1c8c'][i]);
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    paint(c);
    c.globalAlpha = 0.16; c.fillStyle = '#fff'; for (let k = 0; k < 26; k++) c.fillRect(rnd() * w, rnd() * h, 40 + rnd() * 160, 3); c.globalAlpha = 1;
    c.strokeStyle = '#aef4ff'; c.lineWidth = 12; c.strokeRect(10, 10, w - 20, h - 20);
  }));
  const letter = (text, x, y, max) => { c.lineWidth = 16; c.strokeStyle = '#000'; c.strokeText(text, x, y, max); c.fillStyle = '#fff'; c.fillText(text, x, y, max); };
  WIDE.forEach((text, i) => cell(['wide', i], (w, h) => { c.fillStyle = '#555'; c.fillRect(0, 0, w, h); c.fillStyle = '#222'; c.fillRect(14, 14, w - 28, h - 28); c.font = `190px ${FONT}`; letter(text, w / 2, h / 2 + 8, w - 90); }));
  TALL.forEach((text, i) => cell(['tall', i], (w, h) => { c.fillStyle = '#888'; c.fillRect(0, 0, w, h); c.fillStyle = '#1a1a1a'; c.fillRect(14, 14, w - 28, h - 28); const step = (h - 70) / text.length; c.font = `${Math.min(230, step * 1.02)}px ${FONT}`; [...text].forEach((ch, k) => letter(ch, w / 2, 35 + step * (k + 0.5) + 6, w - 50)); }));
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** @param {Array} signs from `buildLayout()` */
export function buildSigns(signs) {
  const map = atlas(), material = new MeshBasicNodeMaterial(), at = attribute('aMin', 'vec4'), dim = attribute('aSize', 'vec4');
  const g = instanced(unitBox, {
    aMin: [4, pack(signs, (s) => [Math.min(s.x0, s.x1), s.y0, Math.min(s.z0, s.z1), s.axis === 'x' ? 1 : 0])],
    aSize: [4, pack(signs, (s, i) => [Math.abs(s.x1 - s.x0), s.y1 - s.y0, Math.abs(s.z1 - s.z0), i])],
    aCell: [4, pack(signs, (s) => { const [x, y, w, h] = cellOf(s.tile); return [x / SIZE, 1 - (y + h) / SIZE, w / SIZE, h / SIZE]; })],
    aTint: [4, pack(signs, (s) => [...s.color, s.tile[0] === 'mural' ? 1 : 0])],
  });
  material.positionNode = positionGeometry.mul(dim.xyz).add(at.xyz);
  material.colorNode = Fn(() => {
    const n = varying(normalGeometry), q = varying(positionGeometry), axis = varying(at.w), cell = varying(attribute('aCell', 'vec4')), tint = varying(attribute('aTint', 'vec4')), id = varying(dim.w);
    // The picture reads left to right from whichever side it is seen.
    const u = mix(mix(q.x, q.x.oneMinus(), step(n.z, 0)), mix(q.z.oneMinus(), q.z, step(n.x, 0)), axis), face = mix(abs(n.z), abs(n.x), axis);
    const art = texture(map, cell.xy.add(vec2(u, q.y).mul(cell.zw))).rgb, blink = step(0.06, fract(hash(id).add(clock.mul(0.13)))).mul(0.4).add(0.6).max(step(hash(id.add(3)), 0.8));
    const letters = mix(tint.rgb.mul(art.r).mul(1.4), vec3(1, 0.97, 0.92), smoothstep(0.8, 1, art.r)), scan = sin(q.y.mul(420)).mul(0.05).add(0.95);
    const glow = mix(letters.mul(1.9), art.mul(2.1).mul(scan), tint.w).mul(blink);
    return vec4(inHaze(mix(ink(0x1c1746).add(tint.rgb.mul(0.35)), glow, step(0.5, face)), positionWorld), 1);
  })();
  return mesh(g, material);
}
