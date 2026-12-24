// Flies the autopilot through the city and prints flight-feel statistics.
import { Vector3 } from 'three';
import { Autopilot } from '../src/sim/autopilot.js';
import { Player, STEP } from '../src/sim/player.js';
import { World } from '../src/sim/world.js';
import { addColliders, buildLayout } from '../src/world/layout.js';

const layout = buildLayout(), world = new World();
addColliders(world, layout);
console.log(Object.fromEntries(Object.entries(layout).map(([k, v]) => [k, v.length])), 'colliders', world.boxes.length);
const v = (x, z) => new Vector3(x, 0, z);
for (const [name, start, route] of [
  ['avenue', new Vector3(-100, 80, -40), [v(-100, -40), v(-100, -496), v(-100, -1216), v(-300, -1216), v(-300, -96), v(-100, -96)]],
  ['bridge', new Vector3(24, 60, 640), [v(24, 640), v(24, 300), v(24, -56), v(100, -56), v(100, -896), v(300,-896), v(300, -96), v(24,-96)]],
]) {
  const p = new Player(world, start), bot = new Autopilot(route), count = {}, time = {};
  let sum = 0, max = 0, hits = 0, ymin = 999, ymax = 0, peakG = 0, ticks = 120 / STEP; const t0 = performance.now(), log = [];
  for (let i = 0; i < ticks; i++) {
    p.step(bot.update(p, STEP));
    for (const e of p.events) { if (e.type === 'wall' && process.argv[2]) console.log('wall', (i*STEP).toFixed(1), p.pos.toArray().map(Math.round).join(), 'n', p.wallNormal.toArray().map(Math.round).join(), 'yaw', bot.look.toArray().map((x) => x.toFixed(1)).join()); count[e.type] = (count[e.type] ?? 0) + 1; }
    time[p.state] = (time[p.state] ?? 0) + STEP;
    if (p.impact > 6) hits++;
    sum += p.speed; max = Math.max(max, p.speed); ymin = Math.min(ymin, p.pos.y); ymax = Math.max(ymax, p.pos.y); peakG = Math.max(peakG, p.tension);
    if (i % 60 === 0 && i < 60 * 44) log.push(`${p.state[0]}${p.pos.x.toFixed(0)},${p.pos.y.toFixed(0)},${p.pos.z.toFixed(0)}@${p.speed.toFixed(0)}`);
  }
  console.log(name, 'avg', (sum / ticks).toFixed(1), 'max', max.toFixed(1), 'y', ymin.toFixed(0), ymax.toFixed(0), 'maxG', peakG.toFixed(1), 'hits', hits, count, Object.fromEntries(Object.entries(time).map(([k, s]) => [k, +s.toFixed(1)])), 'us/tick', ((performance.now() - t0) / ticks * 1000).toFixed(0));
  console.log(log.join(' '));
}
