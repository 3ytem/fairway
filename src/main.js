import * as THREE from 'three';
import { Input } from './core/input.js';
import { OrbitCam } from './player/camera.js';
import { Controller } from './player/controller.js';
import { Character } from './player/character.js';
import { World } from './world/world.js';
import { ATM, atmUniforms, makeEnvMap, patchMaterial } from './world/atmosphere.js';
import { Post } from './render/post.js';
import { Clouds } from './render/clouds.js';
import { Reflection } from './render/reflect.js';
import { AudioEngine } from './audio/audio.js';
import { Ambience } from './audio/ambience.js';
import { UI } from './ui.js';
import { createDebug } from './debug.js';
import { makeAirship } from './world/airship.js';

const canvas = document.getElementById('game');
const overlay = document.getElementById('overlay');
const status = document.getElementById('status');
const hud = document.getElementById('hud');
const toast = document.getElementById('toast');
// cache-busting so a refresh always picks up rebuilt assets
const VER = import.meta.env.DEV ? String(Date.now()) : __BUILD__;
const asset = (p) => `${import.meta.env.BASE_URL}${p}?v=${VER}`;
const params = new URLSearchParams(location.search);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.0));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;   // the post pass does tone mapping + gamma
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.15, 90000);
const sun = new THREE.DirectionalLight(ATM.sunColor, ATM.sunIntensity);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 260 });
sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);

const input = new Input(canvas);
const cam = new OrbitCam(camera);
const ctl = new Controller();
const hero = new Character();
const audio = new AudioEngine();
const amb = new Ambience();
let world, post, clouds, reflection, airship;
const DEBUG = params.has('debug');
if (!DEBUG) hud.style.display = 'none';
const _camDir = new THREE.Vector3();

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  post?.resize(innerWidth, innerHeight, renderer.getPixelRatio());
});
const begin = () => { input.lock(); audio.init().then(() => applySettings(ui.s)); started = true; };
overlay.addEventListener('click', begin);
canvas.addEventListener('click', () => { if (!input.locked) begin(); });
let started = false;
const ui = new UI((s) => applySettings(s));
document.getElementById('pause').addEventListener('click', () => begin());
input.onLockChange = (l) => { if (l) overlay.classList.add('hidden'); ui.showPause(!l && started); };
function applySettings(s) {
  if (audio.mus) { audio.mus.gain.value = 0.68 * (s.music / 3); audio.musicOn = s.music > 0; }
  if (audio.amb) audio.amb.gain.value = s.world / 4;
  maxScale = [0.5, 0.6, 0.75, 1.0, 1.0, 1.0][s.detail] ?? 1;
  if (clouds) clouds.mat.uniforms.uSteps.value = [16, 20, 26, 34, 44, 56][s.detail] ?? 34;
  if (renderer) renderer.setPixelRatio(Math.min(devicePixelRatio, s.detail >= 5 ? 1.5 : 1));
}
let maxScale = 1;

let toastT = 0;
function showToast(text, secs = 7) { toast.textContent = text; toast.classList.add('on'); toastT = secs; }
audio.onTrack = (t) => { if (DEBUG) showToast(`${t.title}\n${t.performer}`); };

async function start() {
  status.textContent = 'Reading the land…';
  scene.environment = makeEnvMap(renderer);
  reflection = new Reflection(renderer, 0.33);
  post = new Post(renderer);
  world = await World.create(renderer, scene, asset, (p, m) => { status.textContent = m + '…'; }, reflection.uniforms, post.uniforms);
  post.waterScene = world.waterScene;
  if (params.has('scale')) { post.scale = +params.get('scale'); post.resize(innerWidth, innerHeight, renderer.getPixelRatio()); }
  clouds = new Clouds(renderer, params.has('cloudscale') ? +params.get('cloudscale') : 0.4);
  status.textContent = 'Waking the traveler…';
  hero.onMaterial = (m) => { m.envMapIntensity = 1.0; patchMaterial(m, world.D.textures.bake, world.D.half, { key: 'hero', aoStrength: '0.0' }); };
  await hero.load(asset('models/traveler.glb'));
  status.textContent = 'Watching the sky…';
  airship = await makeAirship(asset('models/airship.glb'), scene, world.D.textures.bake, world.D.half).catch((e) => { console.warn('airship', e); return null; });
  world.airship = airship;
  scene.add(hero.root);
  const sp = world.meta.spawn;
  ctl.spawn(sp[0], sp[2], world, Math.PI * 0.95);
  if (params.has('x')) ctl.spawn(+params.get('x'), +params.get('z'), world, +(params.get('yaw') || 0));
  cam.yaw = ctl.yaw + Math.PI; cam.pitch = 0.08;
  cam.focus.copy(ctl.pos);
  window.__fw_steps = 0;
  hero.onFoot = (side, p, c, kind) => {
    window.__fw_steps++;
    const surf = world.surfaceAt(p.x, p.z);
    if (kind === 'strike') {
      audio.step(surf, c.speed, side, c.wadeDepth);
      if (c.wadeDepth > 0.03) world.interact.splash(p.x, p.z, 0.35, 0.12 + c.speed * 0.03);
      return;
    }
    // the foot is flat on the ground now: press its print exactly where it stands
    if (c.wadeDepth > 0.03) return;
    if (surf === 'sand' || surf === 'wetsand') world.interact.footprint(p.x, p.z, p.yaw, surf === 'wetsand' ? 1 : 0.85, 0);
    else if (surf === 'grass') world.interact.footprint(p.x, p.z, p.yaw, 0.1, 1);
  };
  hero.onStroke = () => { audio.swimStroke(); world.interact.splash(ctl.pos.x, ctl.pos.z, 0.7, 0.16); };
  status.textContent = 'Click';
  applySettings(ui.s);
  let last = performance.now(), fpsT = 0, frames = 0, fps = 0;
  let perfT = 0, perfN = 0, perfSum = 0, wakeT = 0, idleT = 0, lookT = 0, whisperNow = null;
  const wind = new THREE.Vector3(1.4, 0, 0.5);
  const flags = { clouds: true, reflections: true };
  renderer.info.autoReset = false;
  window.__fw = { ctl, cam, world, hero, camera, post, clouds, renderer, scene, sun, flags };
  const dbg = createDebug({ world, ctl, cam, renderer, post, hero, flags, atm: atmUniforms() });
  window.__fw.dbg = dbg;
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const rawDt = Math.min(0.05, (now - last) / 1000); last = now;
    renderer.info.reset();
    const dt = rawDt * dbg.timeScale;
    // whispers: only if the traveler has not moved / looked around for a while after starting
    if (started) {
      idleT = (ctl.speed > 0.3) ? -1e9 : idleT + dt;
      lookT = (Math.abs(input.mouseDX) + Math.abs(input.mouseDY) > 0) ? -1e9 : lookT + dt;
      const want = idleT > 6 ? 'move' : lookT > 14 && idleT < 0 ? 'look' : null;
      if (want !== whisperNow) { ui.whisper(want); whisperNow = want; }
    }
    world.update(dt, camera.position, camera.getWorldDirection(_camDir), ctl.pos, camera);
    if (dbg.fly) {
      // fly mode: move freely through the world, no physics
      const ax = input.axis(), f = cam.forward(), r = cam.right(), sp = (input.down('ShiftLeft') ? 40 : 10) * rawDt;
      ctl.pos.addScaledVector(f, ax.y * sp).addScaledVector(r, ax.x * sp);
      if (input.down('Space')) ctl.pos.y += sp; if (input.down('KeyC')) ctl.pos.y -= sp;
      ctl.vel.set(0, 0, 0); ctl.speed = 0; ctl.grounded = true; ctl.events.length = 0;
    } else ctl.update(dt, input, cam, world);
    for (const e of ctl.events) {
      if (e === 'jump') audio.jump();
      if (e === 'land') audio.land(ctl.landImpact, world.surfaceAt(ctl.pos.x, ctl.pos.z), ctl.wadeDepth);
      if (e === 'land' && ctl.wadeDepth > 0.05) world.interact.splash(ctl.pos.x, ctl.pos.z, 0.8, 0.35);
      if (e === 'enterSwim') { audio.enterWater(Math.min(1, Math.abs(ctl.vel.y) / 6)); world.interact.splash(ctl.pos.x, ctl.pos.z, 1.0, 0.4); }
      if (e === 'land' && ctl.landImpact > 0.6) cam.shake = ctl.landImpact;
    }
    // body moving through water leaves a wake
    wakeT -= dt;
    if ((ctl.wadeDepth > 0.15 || ctl.swimming) && ctl.speed > 0.4 && wakeT <= 0) {
      wakeT = 0.14;
      const bx = ctl.pos.x - Math.sin(ctl.yaw) * 0.3, bz = ctl.pos.z - Math.cos(ctl.yaw) * 0.3;
      world.interact.splash(bx, bz, 0.45, 0.035 * Math.min(ctl.speed, 3));
    }
    hero.update(dt, ctl, { world, camYaw: cam.yaw, camPitch: cam.pitch, wind });
    airship?.update(dt);
    cam.update(dt, input, ctl, world);
    world.interact.update(dt, ctl.pos);
    amb.update(dt, ctl, cam, world, audio);
    // the shadow map follows the traveler, snapped to texels to avoid shimmer
    const sd = ATM.sunDir, c = sun.shadow.camera;
    const snap = (52 / 2048);
    const fx = Math.round(ctl.pos.x / snap) * snap, fz = Math.round(ctl.pos.z / snap) * snap;
    sun.target.position.set(fx, ctl.pos.y, fz);
    sun.position.set(fx + sd.x * 120, ctl.pos.y + sd.y * 120, fz + sd.z * 120);
    world.syncCamera(camera);
    if (flags.reflections) reflection.render(scene, camera, post.W, post.H, world.noReflect); else reflection.uniforms.uReflOn.value = 0;
    input.endFrame();
    post.render(scene, camera, now / 1000, (rt) => { if (window.__fw.flags.clouds) clouds.render(rt, camera); });
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) toast.classList.remove('on'); }
    frames++; fpsT += rawDt;
    dbg.update(rawDt, fps);
    if (fpsT > 0.5) { fps = Math.round(frames / fpsT); frames = 0; fpsT = 0; }
    // dynamic resolution: hold ~60 fps by trading render resolution
    perfSum += rawDt; perfN++; perfT += rawDt;
    if (perfT > 1.5 && !params.has('scale') && !flags.fixedScale) {
      const avg = perfSum / perfN; perfT = perfSum = perfN = 0;
      let sc = post.scale;
      if (avg > 1 / 50 && sc > 0.55) sc = Math.max(0.55, sc - 0.1);
      else if (avg < 1 / 58 && sc < maxScale) sc = Math.min(maxScale, sc + 0.05);
      if (sc > maxScale) sc = maxScale;
      if (sc !== post.scale) { post.scale = sc; post.resize(innerWidth, innerHeight, renderer.getPixelRatio()); }
    }
    hud.textContent = `${fps} fps · ${Math.round(post.scale * 100)}%${ctl.swimming ? ' · swimming' : ctl.wadeDepth > 0.2 ? ' · wading' : ''}${audio.ctx ? '' : ' · click for sound'}`;
  });
}
start().catch((e) => { console.error(e); status.textContent = 'Failed to load: ' + e.message; });
