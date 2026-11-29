import * as THREE from 'three';
import { Input } from './core/input.js';
import { OrbitCam } from './player/camera.js';
import { Controller } from './player/controller.js';
import { Character } from './player/character.js';
import { World } from './world/world.js';
import { ATM, atmUniforms, makeEnvMap, patchMaterial } from './world/atmosphere.js';
import { Post } from './render/post.js';
import { Clouds } from './render/clouds.js';
import { AudioEngine } from './audio/audio.js';
import { Ambience } from './audio/ambience.js';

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
let world, post, clouds;
const _camDir = new THREE.Vector3();

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  post?.resize(innerWidth, innerHeight, renderer.getPixelRatio());
});
const begin = () => { input.lock(); audio.init(); };
overlay.addEventListener('click', begin);
canvas.addEventListener('click', () => { if (!input.locked) begin(); });
input.onLockChange = (l) => overlay.classList.toggle('hidden', l);

let toastT = 0;
function showToast(text, secs = 7) { toast.textContent = text; toast.classList.add('on'); toastT = secs; }
audio.onTrack = (t) => showToast(`${t.title}\n${t.performer} · public domain recording`);

async function start() {
  status.textContent = 'Reading the land…';
  scene.environment = makeEnvMap(renderer);
  world = await World.create(renderer, scene, asset, (p, m) => { status.textContent = m + '…'; });
  post = new Post(renderer);
  if (params.has('scale')) { post.scale = +params.get('scale'); post.resize(innerWidth, innerHeight, renderer.getPixelRatio()); }
  clouds = new Clouds(renderer, params.has('cloudscale') ? +params.get('cloudscale') : 0.4);
  status.textContent = 'Waking the traveler…';
  hero.onMaterial = (m) => { m.envMapIntensity = 1.0; patchMaterial(m, world.D.textures.bake, world.D.half, { key: 'hero', aoStrength: '0.0' }); };
  await hero.load(asset('models/traveler.glb'));
  scene.add(hero.root);
  const sp = world.meta.spawn;
  ctl.spawn(sp[0], sp[2], world, Math.PI * 0.95);
  if (params.has('x')) ctl.spawn(+params.get('x'), +params.get('z'), world, +(params.get('yaw') || 0));
  cam.yaw = ctl.yaw + Math.PI; cam.pitch = 0.08;
  cam.focus.copy(ctl.pos);
  hero.onFoot = (side, p, c) => {
    const surf = world.surfaceAt(p.x, p.z);
    audio.step(surf, c.speed, side, c.wadeDepth);
    if (c.wadeDepth > 0.03) world.interact.splash(p.x, p.z, 0.35, 0.25 + c.speed * 0.05);
    else if (surf === 'sand' || surf === 'wetsand') world.interact.footprint(p.x, p.z, -c.yaw, surf === 'wetsand' ? 1 : 0.75, 0);
    else if (surf === 'grass') world.interact.footprint(p.x, p.z, -c.yaw, 0.15, 1);
  };
  hero.onStroke = () => { audio.swimStroke(); world.interact.splash(ctl.pos.x, ctl.pos.z, 0.8, 0.5); };
  status.textContent = 'Click to begin';
  let last = performance.now(), fpsT = 0, frames = 0, fps = 0;
  let perfT = 0, perfN = 0, perfSum = 0;
  const wind = new THREE.Vector3(1.4, 0, 0.5);
  window.__fw = { ctl, cam, world, hero, camera, post, clouds, renderer, scene, sun, flags: { clouds: true } };
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (input.hit('KeyM') && audio.ctx) showToast(audio.toggleMusic() ? 'Music on' : 'Music off', 2);
    world.update(dt, camera.position, camera.getWorldDirection(_camDir), ctl.pos);
    ctl.update(dt, input, cam, world);
    for (const e of ctl.events) {
      if (e === 'jump') audio.jump();
      if (e === 'land') audio.land(ctl.landImpact, world.surfaceAt(ctl.pos.x, ctl.pos.z), ctl.wadeDepth);
      if (e === 'land' && ctl.wadeDepth > 0.05) world.interact.splash(ctl.pos.x, ctl.pos.z, 0.9, 0.9);
      if (e === 'enterSwim') { audio.enterWater(Math.min(1, Math.abs(ctl.vel.y) / 6)); world.interact.splash(ctl.pos.x, ctl.pos.z, 1.2, 1.0); }
      if (e === 'land' && ctl.landImpact > 0.6) cam.shake = ctl.landImpact;
    }
    // body moving through water leaves a wake
    if ((ctl.wadeDepth > 0.15 || ctl.swimming) && ctl.speed > 0.4 && Math.random() < dt * 20) world.interact.splash(ctl.pos.x, ctl.pos.z, 0.5, 0.12 * Math.min(ctl.speed, 3));
    hero.update(dt, ctl, { world, camYaw: cam.yaw, camPitch: cam.pitch, wind });
    cam.update(dt, input, ctl, world);
    world.interact.update(dt, ctl.pos);
    amb.update(dt, ctl, cam, world, audio);
    // the shadow map follows the traveler, snapped to texels to avoid shimmer
    const sd = ATM.sunDir, c = sun.shadow.camera;
    const snap = (52 / 2048);
    const fx = Math.round(ctl.pos.x / snap) * snap, fz = Math.round(ctl.pos.z / snap) * snap;
    sun.target.position.set(fx, ctl.pos.y, fz);
    sun.position.set(fx + sd.x * 120, ctl.pos.y + sd.y * 120, fz + sd.z * 120);
    input.endFrame();
    post.render(scene, camera, now / 1000, (rt) => { if (window.__fw.flags.clouds) clouds.render(rt, camera); });
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) toast.classList.remove('on'); }
    frames++; fpsT += dt;
    if (fpsT > 0.5) { fps = Math.round(frames / fpsT); frames = 0; fpsT = 0; }
    // dynamic resolution: hold ~60 fps by trading render resolution
    perfSum += dt; perfN++; perfT += dt;
    if (perfT > 1.5 && !params.has('scale')) {
      const avg = perfSum / perfN; perfT = perfSum = perfN = 0;
      let sc = post.scale;
      if (avg > 1 / 50 && sc > 0.55) sc = Math.max(0.55, sc - 0.1);
      else if (avg < 1 / 58 && sc < 1) sc = Math.min(1, sc + 0.05);
      if (sc !== post.scale) { post.scale = sc; post.resize(innerWidth, innerHeight, renderer.getPixelRatio()); }
    }
    hud.textContent = `${fps} fps · ${Math.round(post.scale * 100)}%${ctl.swimming ? ' · swimming' : ctl.wadeDepth > 0.2 ? ' · wading' : ''}${audio.ctx ? '' : ' · click for sound'}`;
  });
}
start().catch((e) => { console.error(e); status.textContent = 'Failed to load: ' + e.message; });
