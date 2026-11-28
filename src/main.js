import * as THREE from 'three';
import { Input } from './core/input.js';
import { OrbitCam } from './player/camera.js';
import { Controller } from './player/controller.js';
import { Character } from './player/character.js';
import { Sandbox } from './world/sandbox.js';

const canvas = document.getElementById('game');
const overlay = document.getElementById('overlay');
const status = document.getElementById('status');
const hud = document.getElementById('hud');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fb8c8);
scene.fog = new THREE.Fog(0x9fb8c8, 40, 380);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 5000);

const sun = new THREE.DirectionalLight(0xffe2b8, 3.2);
sun.position.set(-40, 30, 25);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 150 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(0xbfd6ea, 0x8a7558, 1.1));

const input = new Input(canvas);
const cam = new OrbitCam(camera);
const ctl = new Controller();
const world = new Sandbox(scene);
const hero = new Character();

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
});
overlay.addEventListener('click', () => input.lock());
canvas.addEventListener('click', () => { if (!input.locked) input.lock(); });
input.onLockChange = (l) => overlay.classList.toggle('hidden', l);

async function start() {
  status.textContent = 'Loading the traveler…';
  await hero.load(import.meta.env.BASE_URL + 'models/traveler.glb');
  scene.add(hero.root);
  ctl.spawn(0, 0, world, Math.PI);
  cam.focus.copy(ctl.pos);
  status.textContent = 'Click to begin';
  let last = performance.now(), fpsT = 0, frames = 0, fps = 0;
  const wind = new THREE.Vector3(1.2, 0, 0.6);
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    ctl.update(dt, input, cam, world);
    hero.update(dt, ctl, wind);
    cam.update(dt, input, ctl, world);
    sun.position.copy(ctl.pos).add(new THREE.Vector3(-40, 30, 25));
    sun.target.position.copy(ctl.pos);
    input.endFrame();
    renderer.render(scene, camera);
    frames++; fpsT += dt;
    if (fpsT > 0.5) { fps = Math.round(frames / fpsT); frames = 0; fpsT = 0; }
    hud.textContent = `${fps} fps · speed ${ctl.speed.toFixed(1)} m/s${ctl.swimming ? ' · swimming' : ctl.wadeDepth > 0.2 ? ' · wading' : ''}`;
  });
}
start().catch((e) => { console.error(e); status.textContent = 'Failed to load: ' + e.message; });
