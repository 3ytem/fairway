import * as THREE from 'three';
import { Input } from './core/input.js';
import { OrbitCam } from './player/camera.js';
import { Controller } from './player/controller.js';
import { Character } from './player/character.js';
import { Sandbox } from './world/sandbox.js';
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

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fb8c8);
scene.fog = new THREE.Fog(0x9fb8c8, 40, 380);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 5000);
const sun = new THREE.DirectionalLight(0xffe2b8, 3.2);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 150 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target, new THREE.HemisphereLight(0xbfd6ea, 0x8a7558, 1.1));

const input = new Input(canvas);
const cam = new OrbitCam(camera);
const ctl = new Controller();
const world = new Sandbox(scene);
const hero = new Character();
const audio = new AudioEngine();
const amb = new Ambience();

addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
const begin = () => { input.lock(); audio.init(); };
overlay.addEventListener('click', begin);
canvas.addEventListener('click', () => { if (!input.locked) begin(); });
input.onLockChange = (l) => overlay.classList.toggle('hidden', l);

let toastT = 0;
function showToast(text, secs = 7) { toast.textContent = text; toast.classList.add('on'); toastT = secs; }
audio.onTrack = (t) => showToast(`${t.title}\n${t.performer} · public domain recording`);

hero.onFoot = (side, p, c) => audio.step(world.surfaceAt(p.x, p.z), c.speed, side, c.wadeDepth);
hero.onStroke = () => audio.swimStroke();

async function start() {
  status.textContent = 'Loading the traveler…';
  await hero.load(asset('models/traveler.glb'));
  scene.add(hero.root);
  ctl.spawn(0, 0, world, Math.PI);
  cam.focus.copy(ctl.pos);
  status.textContent = 'Click to begin';
  let last = performance.now(), fpsT = 0, frames = 0, fps = 0;
  const wind = new THREE.Vector3(1.2, 0, 0.6);
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (input.hit('KeyM') && audio.ctx) showToast(audio.toggleMusic() ? 'Music on' : 'Music off', 2);
    ctl.update(dt, input, cam, world);
    for (const e of ctl.events) {
      if (e === 'jump') audio.jump();
      if (e === 'land') audio.land(ctl.landImpact, world.surfaceAt(ctl.pos.x, ctl.pos.z), ctl.wadeDepth);
      if (e === 'enterSwim') audio.enterWater(Math.min(1, Math.abs(ctl.vel.y) / 6));
      if (e === 'land' && ctl.landImpact > 0.6) cam.shake = ctl.landImpact;
    }
    hero.update(dt, ctl, { world, camYaw: cam.yaw, camPitch: cam.pitch, wind });
    cam.update(dt, input, ctl, world);
    amb.update(dt, ctl, cam, world, audio);
    sun.position.copy(ctl.pos).add(new THREE.Vector3(-40, 30, 25));
    sun.target.position.copy(ctl.pos);
    input.endFrame();
    renderer.render(scene, camera);
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) toast.classList.remove('on'); }
    frames++; fpsT += dt;
    if (fpsT > 0.5) { fps = Math.round(frames / fpsT); frames = 0; fpsT = 0; }
    hud.textContent = `${fps} fps · ${ctl.speed.toFixed(1)} m/s${ctl.swimming ? ' · swimming' : ctl.wadeDepth > 0.2 ? ' · wading' : ''}${audio.ctx ? '' : ' · click for sound'}`;
  });
}
start().catch((e) => { console.error(e); status.textContent = 'Failed to load: ' + e.message; });
