/**
 * ВАНТ: entry point. Builds the scene, runs physics at a fixed 120 Hz and renders interpolated frames.
 *
 * URL switches: `?q=low` skips the river mirror and motion blur; `?bench` flies a fixed route for 30 s and
 * reports frame times; `?capture` stops the clock and exposes `vant.advance(dt)` for frame-exact recording.
 */
import { BackSide, DirectionalLight, HemisphereLight, Mesh, MeshBasicNodeMaterial, PerspectiveCamera, Scene, SphereGeometry, Vector3, WebGPURenderer, ACESFilmicToneMapping } from 'three/webgpu';
import { cameraPosition, normalize, positionWorld } from 'three/tsl';
import { Audio } from './audio.js';
import { ChaseCamera } from './camera.js';
import { Hero } from './hero/hero.js';
import { Input } from './input.js';
import { buildBridge, bridgeLamps } from './render/bridge.js';
import { buildCity } from './render/city.js';
import { PLANET, clock, sky } from './render/env.js';
import { buildGlints } from './render/glints.js';
import { Post } from './render/post.js';
import { RopeView } from './render/ropeView.js';
import { buildWater } from './render/water.js';
import { findAnchor } from './sim/anchor.js';
import { Autopilot } from './sim/autopilot.js';
import { Player, STEP } from './sim/player.js';
import { World } from './sim/world.js';
import { SPIRE, addColliders, buildLayout } from './world/layout.js';

const query = new URLSearchParams(location.search), low = query.get('q') === 'low', capture = query.has('capture'), bench = query.has('bench');
const $ = (id) => document.getElementById(id);
const at = (x, z) => new Vector3(x, 0, z);
const DEMO = { start: new Vector3(24, 60, 640), route: [at(24, 640), at(24, 300), at(24, -56), at(100, -56), at(100, -896), at(300, -896), at(300, -96), at(24, -96)] };
/** The run starts on the parapet of the far tower, city and planet ahead. */
const SPAWN = new Vector3(16.5, 98.96, 529);

async function start() {
  const renderer = new WebGPURenderer({ antialias: false, powerPreference: 'high-performance' });
  await renderer.init();
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.35;
  document.body.prepend(renderer.domElement);
  const canvas = renderer.domElement, scene = new Scene(), camera = new PerspectiveCamera(64, 1, 0.12, 6000);

  const layout = buildLayout(), world = new World();
  addColliders(world, layout);
  const skyMaterial = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false });
  skyMaterial.colorNode = sky(normalize(positionWorld.sub(cameraPosition)));
  const dome = new Mesh(new SphereGeometry(4000, 48, 24), skyMaterial);
  dome.frustumCulled = false;
  dome.renderOrder = -1;
  const moon = new DirectionalLight(0x6f8fe0, 1.5), hero = await Hero.load(), rope = new RopeView();
  moon.position.copy(PLANET);
  const beacons = layout.masts.filter((m) => m.light).map((m) => ({ p: [m.x, m.y + m.h + 0.5, m.z], color: m.beacon ? [0.75, 0.85, 1] : [1, 0.1, 0.05], size: m.beacon ? 1.6 : 0.5, streak: 0.2 }));
  scene.add(dome, moon, new HemisphereLight(0x46609f, 0x1a1512, 1), hero.group, hero.sash.mesh, rope.mesh, buildCity(layout), ...layout.bridges.map(buildBridge), buildWater({ mirror: !low }), buildGlints([...layout.bridges.flatMap(bridgeLamps), ...beacons]));
  const post = new Post(renderer, scene, camera, { blur: !low });

  const input = new Input(canvas), audio = new Audio(), chase = new ChaseCamera(camera, world);
  let player, bot, playing = false, scale = 1;
  const pos = new Vector3(), prev = new Vector3();
  const spawn = (point) => { player = new Player(world, point); prev.copy(point); chase.cut(point); post.cut(); };
  const demo = () => { bot = new Autopilot(DEMO.route); spawn(DEMO.start); };
  const reset = () => { bot = null; spawn(SPAWN); input.yaw = 0.16; input.pitch = -0.05; };
  demo();
  input.onReset = reset;

  const resize = () => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2) * scale);
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    post.cut();
  };
  addEventListener('resize', resize);
  resize();

  let acc = 0, aimTimer = 0;
  const aim = $('aim'), v = new Vector3();
  /** Marks the point the rope would take right now. */
  const hint = (dt) => {
    aim.hidden = !playing || !!player.rope;
    if (aim.hidden || (aimTimer -= dt) > 0) return;
    aimTimer = 0.07;
    const found = findAnchor(world, player.pos, player.vel, chase.look);
    aim.classList.toggle('off', !found);
    if (!found) return void (aim.style.transform = `translate(${innerWidth / 2}px, ${innerHeight / 2}px)`);
    v.copy(found.point).project(camera);
    aim.style.transform = `translate(${(v.x * 0.5 + 0.5) * innerWidth}px, ${(0.5 - v.y * 0.5) * innerHeight}px)`;
  };

  /** Advances the game by `dt` seconds without drawing. */
  const tick = (dt) => {
    const live = input.update(dt);
    acc = Math.min(acc + dt, 0.1);
    while (acc >= STEP - 1e-9) {
      acc -= STEP;
      prev.copy(player.pos);
      player.step(bot ? bot.update(player, STEP) : live);
      for (const e of player.events) {
        hero.on(e, player);
        if (playing) audio.on(e);
        if (e.type === 'land' || e.type === 'wall') chase.kick(e.impact / 30);
        if (e.type === 'attach') chase.kick(0.12);
      }
    }
    pos.lerpVectors(prev, player.pos, acc / STEP);
    if (bot) chase.look.lerp(v.set(bot.look.x, bot.look.y + 0.02, bot.look.z).normalize(), 1 - Math.exp(-dt * 3)).normalize();
    else chase.look.copy(live.look);
    clock.value += dt;
    hero.update(player, pos, dt);
    chase.update(player, pos, dt);
    rope.update(player, hero.grip, camera);
    dome.position.copy(camera.position);
    post.focus.value = chase.distance;
    post.shutter.value = Math.min(1, 0.011 / Math.max(dt, 1e-3));
    audio.update(playing ? player.speed : 0);
    hint(dt);
    $('speed').textContent = Math.round(player.speed * 3.6);
    $('height').textContent = Math.max(0, Math.round(player.pos.y - 0.95));
  };
  const frame = (dt) => { tick(dt); post.render(); };

  // Resolution follows the frame time: a few coarse steps, never more often than every 1.5 s.
  let slow = 0, settle = 0;
  const adapt = (dt) => {
    slow += (dt - slow) * 0.04;
    if ((settle += dt) < 1.5) return;
    const next = slow > 1 / 52 ? Math.max(0.5, scale - 0.125) : slow < 1 / 75 ? Math.min(1, scale + 0.125) : scale;
    if (next !== scale) { scale = next; resize(); }
    settle = 0;
  };

  const menu = $('menu'), play = $('play');
  const show = (on) => { playing = !on; document.body.classList.toggle('playing', playing); if (on) input.clear(); };
  play.disabled = false;
  play.textContent = 'Лететь';
  let started = false;
  const go = () => { audio.start(); if (!started) reset(); started = true; play.textContent = 'Продолжить'; show(false); };
  play.onclick = () => canvas.requestPointerLock();
  canvas.onclick = () => started && !input.active && canvas.requestPointerLock();
  document.addEventListener('pointerlockchange', () => (document.pointerLockElement ? go() : show(true)));
  $('sens').oninput = (e) => { input.sensitivity = +e.target.value; };
  if (matchMedia('(pointer: coarse)').matches) $('touch').hidden = false;
  menu.hidden = false;

  globalThis.vant = { scene, post, get player() { return player; }, input, chase, camera, renderer, world, SPIRE, reset, spawn, tick, play: go, async advance(dt) { frame(dt); await renderer.backend.device?.queue.onSubmittedWorkDone(); } };
  if (capture) return;

  const samples = [];
  let last = performance.now(), time = 0;
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.1, Math.max(0.001, (now - last) / 1000));
    last = now;
    if (!playing && !bot && started) return frame(0.0001);
    if (input.pad && !playing) go();
    frame(dt);
    if (!bench) return adapt(dt);
    time += dt;
    if (time > 3) samples.push(dt * 1000);
    if (time > 33 && samples.length) {
      samples.sort((x, y) => x - y);
      const mean = samples.reduce((x, y) => x + y) / samples.length, p99 = samples[Math.floor(samples.length * 0.99)];
      $('bench').textContent = `${innerWidth * devicePixelRatio}×${innerHeight * devicePixelRatio}: ${(1000 / mean).toFixed(1)} FPS в среднем, 1% худших кадров — ${(1000 / p99).toFixed(1)} FPS`;
      $('bench').hidden = false;
      samples.length = 0;
      time = -1e9;
    }
  });
}

start().catch((e) => {
  console.error(e);
  $('play').textContent = 'Не запустилось';
  $('error').textContent = `Нужен браузер с WebGPU, например свежий Chrome или Edge. ${e.message}`;
  $('error').hidden = false;
});
