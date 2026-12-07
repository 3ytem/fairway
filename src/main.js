import * as THREE from 'three';
// every warning is kept (a part of the world failing to build used to pass unseen): the debug panel shows them
window.__fwWarn = [];
{ const ow = console.warn.bind(console); console.warn = (...a) => { window.__fwWarn.push(a.map((x) => (x instanceof Error ? x.message + ' ' + (x.stack || '').split('\n')[1] : String(x))).join(' ').slice(0, 400)); ow(...a); }; }
addEventListener('error', (e) => window.__fwWarn.push('error: ' + e.message));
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
import { DayNight } from './world/daynight.js';
import { makeWorms } from './world/worm.js';
import { makeScorpions } from './world/scorpion.js';
import { MapScroll } from './ui/mapScroll.js';
import { Ladder } from './player/ladder.js';
import { Runes } from './player/runes.js';
import { Tailor } from './ui/tailor.js';
import { Wardrobe, PALETTE } from './player/wardrobe.js';
import { makeWeapons } from './player/weapons.js';
import { makeMagic } from './magic/magic.js';
import { Spellbook } from './ui/spellbook.js';
import { makeDelivery } from './world/delivery.js';
import { Counter } from './ui/counter.js';
import { Mask } from './player/mask.js';
import { Life } from './core/life.js';
import { Wetness } from './player/wet.js';
import { makeOmmoth } from './world/ommoth.js';
import { makePeople } from './world/people.js';
import { makeMounts } from './world/mounts.js';
import { makeSettlements } from './world/settlements.js';
import { Shipwright } from './ui/shipwright.js';
import { showTitle } from './ui/title.js';
import { readState } from './core/save.js';
import { MaskCarver } from './ui/maskCarver.js';
import { SandKick } from './world/sandkick.js';
import { TerrainEditor } from './world/editor.js';
import { makeProps } from './world/props.js';
import { makeScatter } from './world/scatter.js';
import { loadGen } from './world/genmodels.js';
import { Glider } from './player/glider.js';
import { makeWhale, makeStomach } from './world/whale.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { makeTown } from './world/town.js';
import { makeCloakStands } from './world/cloakstands.js';
import { DYES } from './player/character.js';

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
const dayNight = new DayNight(params.has('hour') ? +params.get('hour') : 16.0);
// the traveler's lantern actually lights the ground around them after dark
const lampLight = new THREE.PointLight(0xffd2a0, 0, 7.5, 2.0);   // a candle in a lantern: a small warm pool, not a bonfire
scene.add(lampLight);

const input = new Input(canvas);
const cam = new OrbitCam(camera);
const ctl = new Controller();
const hero = new Character();
const audio = new AudioEngine();
const amb = new Ambience();
let world, post, clouds, reflection, airship;
let snowLast = null, mapPending = false, walkTo = null, walkT = 0, doorT = null, reflHidden = [], tailor = null, tailorStall = null, warnToldT = 0, tailorShut = 0, weapons = null, magic = null, book = null, delivery = null, counter = null, carver = null;
// inside a room the outside world is not drawn at all (the room is closed, and far away from it)
const hiddenOut = [];
// small things far away are not drawn: every half second, top-level objects under 25 m across that are more than
// 350 m from the camera are hidden (and shown again on the way back). Only what this hid is shown again, so it
// never fights setWorldHidden (indoors).
let farT = 0;
const _fcBox = new THREE.Box3(), _fcS = new THREE.Sphere();
function farCull(dt) {
  if ((farT -= dt) > 0) return; farT = 0.5;
  const cp = camera.position;
  for (const o of scene.children) {
    if (o === hero.root || o.isLight || o.isCamera || o === world.town?.inner) continue;
    let s = o.userData.fcSphere;
    if (s === undefined) {
      if (!o.visible && !o.userData.farCulled) continue;
      // things placed in their shaders or instanced (grass, scatter, water, sky) have no honest bounds: never cull
      let gpuPlaced = false;
      o.traverse((c) => { if ((c.isMesh || c.isPoints) && (c.frustumCulled === false || c.isInstancedMesh || c.geometry?.isInstancedBufferGeometry)) gpuPlaced = true; });
      if (gpuPlaced) { o.userData.fcSphere = null; continue; }
      _fcBox.setFromObject(o); if (_fcBox.isEmpty()) { o.userData.fcSphere = null; continue; }
      _fcBox.getBoundingSphere(_fcS);
      // kept as an offset from the object's position, so things that move (a ridden horse, people) stay right
      s = o.userData.fcSphere = _fcS.radius < 25 ? { off: _fcS.center.clone().sub(o.position), r: _fcS.radius } : null;
    }
    if (!s) continue;
    const far = _fcS.center.copy(o.position).add(s.off).distanceTo(cp) > 350 + s.r;
    if (far && o.visible) { o.visible = false; o.userData.farCulled = true; }
    else if (!far && o.userData.farCulled) { o.visible = true; o.userData.farCulled = false; }
  }
}
function setWorldHidden(on) {
  if (on) {
    for (const o of scene.children) if (o.visible && !o.isLight && o !== hero.root && o !== world.town?.inner && o !== stomach?.group && !o.isCamera) { hiddenOut.push(o); o.visible = false; }
  } else { for (const o of hiddenOut) o.visible = true; hiddenOut.length = 0; }
}
let glider = null, glideDrive = null, glideCamDist = 0;
let stomach = null, inStomach = false, gulp = null;      // inside Ysolde (src/world/whale.js)
// (debug panel hooks)
window.__fwHooks = { toStomach: () => { if (!inStomach && !gulp) gulp = { t: 0, into: true }; }, fromStomach: () => { if (inStomach && !gulp) gulp = { t: 0, into: false }; }, get inStomach() { return inStomach; } };
const indoors = () => !!world.town?.inside || inStomach;
let mode = 'walk', ladder = null, helmW = 0, swallow = null, mapScroll = null;
// an input that presses nothing (the traveler is busy with the map)
const stillInput = { down: () => false, hit: () => false, axis: () => ({ x: 0, y: 0 }), mouseDX: 0, mouseDY: 0, wheel: 0 };
const fadeEl = document.createElement('div');
fadeEl.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:40;transition:none';
document.body.appendChild(fadeEl);
let hurtT = 0, scoreTension = 0, counterShut = 0;
const hurtEl = document.createElement('div');
hurtEl.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:39;opacity:0;background:radial-gradient(ellipse at center, rgba(120,0,0,0) 45%, rgba(140,10,0,0.9) 100%)';
document.body.appendChild(hurtEl);     // walk | climb (rope ladder) | pilot (at the airship's wheel)
// the ground the traveler stands on: the island, or the airship's deck when aboard
const env = {
  groundHeight(x, z) {
    if (inStomach) return stomach.floorAt(x, z) ?? (stomach.group.position.y - 0.25);
    let g = world.groundHeight(x, z);
    const fl = world.floating?.heightAt(x, z, ctl.pos.y); if (fl != null) g = Math.max(g, fl);
    const om = world.ommoth?.heightAt(x, z, ctl.pos.y); if (om != null) g = Math.max(g, om);
    if (airship) { const d = airship.deckHeightAt(x, z, ctl.pos.y), k = airship.dockHeightAt(x, z, ctl.pos.y); if (d !== null) g = Math.max(g, d); if (k !== null) g = Math.max(g, k); }
    const hf = world.town?.floorAt(x, z, ctl.pos.y); if (hf != null) g = world.town.inside ? hf : Math.max(g, hf);
    return g;
  },
  waterSurface(x, z) { if (inStomach) return stomach.waterAt(x, z); return world.town?.inside ? -1e9 : world.waterSurface(x, z); },
  groundNormal(x, z, out) { if (airship && (airship.deckHeightAt(x, z, ctl.pos.y) !== null || airship.dockHeightAt(x, z, ctl.pos.y) !== null)) return out.set(0, 1, 0); if (world.town?.floorAt(x, z, ctl.pos.y) != null) return out.set(0, 1, 0); return world.groundNormal(x, z, out); },
  collide(pos, r) { if (inStomach) { stomach.contain(pos); return; } world.scatter?.collide(pos, r); world.settlements?.collide(pos, r); world.ommoth?.collide(pos, r); world.people?.collide(pos, r); if (mode !== 'ride') world.mounts?.collide(pos, r); airship?.collide(pos, r); world.props?.collide(pos, r); world.cloakStands?.collide(pos, r); world.town?.collide(pos, r); world.worms?.collide(pos, r);
    if (tailorStall) { const T = tailorStall, dx = pos.x - T.x, dz = pos.z - T.z, ex = T.hx + r - Math.abs(dx), ez = T.hz + r - Math.abs(dz); if (ex > 0 && ez > 0) { if (ex < ez) pos.x = T.x + Math.sign(dx || 1) * (T.hx + r); else pos.z = T.z + Math.sign(dz || 1) * (T.hz + r); } } },
  surfaceAt(x, z) { if (onTimber() || world.town?.inside) return 'wood'; return world.surfaceAt(x, z); },
  get seaLevel() { return 0; },
};
// standing on the ship's deck or its landing stage (wooden footsteps, no prints in the sand)
const onTimber = () => !!airship && (airship.onDeck(ctl.pos) || airship.onDock(ctl.pos));
const DEBUG = params.has('debug');
if (!DEBUG) hud.style.display = 'none';
const _camDir = new THREE.Vector3();

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  post?.resize(innerWidth, innerHeight, renderer.getPixelRatio());
});
const begin = () => { input.lock(); audio.init().then(() => applySettings(ui.s)); started = true; };
overlay.addEventListener('click', () => { if (!titleShown) begin(); });
let titleShown = false, life = null;
canvas.addEventListener('click', () => { if (!input.locked && !editor?.on && !dbgRef?.open && !mapScroll?.busy && !book?.open) begin(); });
let started = false;
const ui = new UI((s) => applySettings(s));
document.getElementById('pause').addEventListener('click', () => begin());
let editor = null, dbgRef = null;
input.onLockChange = (l) => { if (l) overlay.classList.add('hidden'); ui.showPause(!l && started && !editor?.on && !dbgRef?.open && !mapScroll?.busy && !book?.open && !tailor?.open); };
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
  world.dayNight = dayNight;
  if (params.has('scale')) { post.scale = +params.get('scale'); post.resize(innerWidth, innerHeight, renderer.getPixelRatio()); }
  clouds = new Clouds(renderer, params.has('cloudscale') ? +params.get('cloudscale') : 0.4);
  status.textContent = 'Waking the traveler…';
  hero.onMaterial = (m) => { m.envMapIntensity = 1.0; patchMaterial(m, world.D.textures.bake, world.D.half, { key: 'hero', aoStrength: '0.0' }); };
  // the hero: the Fairaway wanderer (hooded, beak mask, the traveler's pack) by default; ?hero=traveler brings back the
  // headless traveler with his carved mask, hat and cloaks (the choice is kept)
  if (params.has('hero')) localStorage.setItem('fairway.hero', params.get('hero'));
  const heroKind = localStorage.getItem('fairway.hero') === 'traveler' ? 'traveler' : 'fairaway';
  await hero.load(asset(`models/${heroKind}.glb`), heroKind === 'fairaway' ? { cloakKey: 'fairway.cloak.fw', cloak: 'cloak' } : {});
  hero.kind = heroKind;
  if (heroKind === 'traveler') {
    // no head: a mask, carved as you like (K)
    hero.mask = new Mask(hero);
    carver = new MaskCarver(hero.mask);
    carver.onOpen = () => { document.exitPointerLock?.(); hero.lookEnabled = false; };
    carver.onClose = () => { cam.manual = null; hero.lookEnabled = true; input.lock(); };
    carver.onPick = () => audio.shot('cloth', { vol: 0.3, rate: 1.7 });
  }
  addEventListener('keydown', (e) => {
    if (!carver) return;
    if (e.code === 'KeyK' && started && !tailor?.open && !book?.open && !mapScroll?.busy && !counter?.open) { e.preventDefault(); carver.toggle(); }
    else if (e.code === 'Escape' && carver.open) { e.preventDefault(); carver.close(); }
  });
  status.textContent = 'Watching the sky…';
  airship = await makeAirship(asset, scene, world, audio).catch((e) => { console.warn('airship', e); return null; });
  world.airship = airship;
  if (airship) {
    ladder = new Ladder(airship, hero, world);
    ladder.onPlant = (side, p) => audio.step('wood', 0.6, side, 0);   // boot onto a rung
  }
  status.textContent = 'Listening to the sand…';
  world.worms = await makeWorms(asset, scene, world, audio).catch((e) => { console.warn('worms', e); return null; });
  world.scorpions = await makeScorpions(asset, scene, world, audio).catch((e) => { console.warn('scorpions', e); return null; });
  world.props = await makeProps(asset, scene, world).catch((e) => { console.warn('props', e); return null; });
  world.cloakStands = hero.cloaks.length > 1 ? makeCloakStands(scene, world, hero.cloaks, DYES) : null;
  // runes sewn into the cloaks (and their gifts); the tailor who sews them
  hero.runes = new Runes(hero); hero.runes.refresh();
  hero.wardrobe = new Wardrobe(hero, hero.runes); hero.wardrobe.apply();      // colours, trims and patterns (the tailor)
  hero.runes.onWarn = () => { audio.shot('gear', { vol: 0.35, rate: 0.45 }); if (!warnToldT) { showToast('Your Warning rune burns: something is hunting you.', 4); warnToldT = 20; } };
  tailor = new Tailor(hero, hero.runes);
  tailor.onOpen = () => document.exitPointerLock?.();
  tailor.onClose = () => { input.lock(); tailorShut = performance.now(); };
  tailor.onSew = (r) => audio.shot('cloth', { vol: 0.6, rate: r ? 1.5 : 0.9 });
  addEventListener('keydown', (e) => { if (e.code === 'Escape' && window.__fw_shipwright?.open) window.__fw_shipwright.close(); });
  addEventListener('keydown', (e) => { if ((e.code === 'Escape' || e.code === 'KeyF') && tailor.open) { e.preventDefault(); tailor.close(); } });
  world.gen = await loadGen(asset, world, ['longhouse', 'stilt_house', 'tent', 'dome_hut', 'bell_tower', 'horse', 'villager_hat', 'villager_veil', 'villager_hood', 'turtle', 'whale', 'waystone', 'sled', 'scorpion', 'bed', 'table_set', 'fireplace', 'cupboard']);
  world.town = await makeTown(asset, scene, world).catch((e) => { console.warn('town', e); return null; });
  // the settlements of the other regions, each built its own way; they are places on the map too
  try {
    world.gen = world.gen || {};
    world.settlements = makeSettlements(scene, world, world.gen);
    const key = { Hoarfast: 'hoarfast', Mothcroft: 'mothcroft', 'Dusk-of-Sails': 'dusk', Redhollow: 'redhollow', Frostholm: 'frostholm', 'the Drift': 'drift' };
    for (const st of world.settlements.list) world.meta.zones[key[st.name]] = [st.x, st.z];
  } catch (e) { console.warn('settlements', e); }
  // trees, rocks and sea stacks over the whole map (generated models, models/gen)
  world.scatter = await makeScatter(asset, scene, world).catch((e) => { console.warn('scatter', e); return null; });
  // the colossus Ommoth with Shellhold on its back (houses from the town's kit)
  try { world.ommoth = makeOmmoth(scene, world, (n) => world.town?.kit(n)); } catch (e) { console.warn('ommoth', e); }
  // the Veiled: people in the settlements (and on Ommoth's back)
  try { world.people = makePeople(scene, world, { ommoth: world.ommoth }); } catch (e) { console.warn('people', e); }
  // horses at the stables, sleds on the high snow
  // the generated, rigged horse if it has been made (models/gen/horse_rig.glb), else the built one
  let horseRig = null;
  if (world.gen?.horse) {
    horseRig = await new GLTFLoader().loadAsync(asset('models/gen/horse_rig.glb')).catch(() => null);
    if (horseRig) {
      const bb = new THREE.Box3().setFromObject(horseRig.scene); horseRig.seatY = (bb.max.y - bb.min.y) * 0.66;
      horseRig.speeds = (await fetch(asset('models/gen/horse_rig.json')).then((r) => r.json()).catch(() => ({}))).speeds;
    }
  }
  try { world.mounts = makeMounts(scene, world, { rig: horseRig }); } catch (e) { console.warn('mounts', e); }
  if (world.town) {
    const zc = world.meta.zones?.cloaks || [-40, -32], st = world.town.kit('Town_Tailor');
    if (st) { const y = world.groundHeight(zc[0] + 14, zc[1] + 2); st.position.set(zc[0] + 14, y, zc[1] + 2); st.rotation.y = 0; scene.add(st); tailorStall = { x: zc[0] + 14, y, z: zc[1] + 2, hx: 2.0, hz: 1.4 }; }
  }
  weapons = await makeWeapons(asset, scene, world, hero, audio).catch((e) => { console.warn('weapons', e); return null; });
  // magic: spells you write yourself (src/magic), the spellbook on B
  try {
    magic = makeMagic({ scene, renderer, world, hero, ctl, cam, camera, audio, post, weapons });
    glider = new Glider(scene, hero, magic.fx);
    // Ysolde, the Deep Whale, and the world in its stomach
    stomach = makeStomach(scene, world);
    world.whale = makeWhale(scene, world, { fx: magic.fx, onGulp: () => { if (!gulp && !inStomach) gulp = { t: 0, into: true }; }, onBreath: (p) => { if (ctl.pos.distanceTo(p) < 600) audio.shot('splash', { vol: 0.6, rate: 0.5 }); } });
    // a scorpion's death: it bursts in a plume of sand and a spray of embers
    if (world.scorpions) world.scorpions.onKill = (sc) => {
      const p = sc.pos.clone(); p.y = world.groundHeight(p.x, p.z) + 0.6;
      for (let i = 0; i < 20; i++) { const a = Math.random() * 6.283, r = 3 + Math.random() * 5; magic.fx.smoke({ p: p.clone(), v: new THREE.Vector3(Math.cos(a) * r, 1.2 + Math.random() * 2.5, Math.sin(a) * r), life: 0.8 + Math.random() * 0.4, size: [0.35, 1.3], col: [0.7, 0.56, 0.38, 0.75], col1: [0.7, 0.56, 0.38, 0], drag: 2.2 }); }
      for (let i = 0; i < 30; i++) magic.fx.spark({ p: p.clone(), v: new THREE.Vector3(Math.random() - 0.5, Math.random() * 1.2, Math.random() - 0.5).normalize().multiplyScalar(8 + Math.random() * 8), life: 0.5 + Math.random() * 0.4, size: [0.08, 0.01], col: [5, 2, 0.6, 1], col1: [2, 0.4, 0.1, 0], grav: 9, drag: 1 });
      magic.fx.flash(p, [1, 0.5, 0.2], 25, 0.25); cam.shake = Math.max(cam.shake, 0.8);
    };
    book = new Spellbook(magic);
    book.onOpen = () => document.exitPointerLock?.();
    book.onClose = () => input.lock();
    book.onPick = () => audio.shot('cloth', { vol: 0.3, rate: 1.8 });
    addEventListener('keydown', (e) => {
      if (e.code === 'KeyB' && !tailor?.open && !mapScroll?.busy && started) { e.preventDefault(); book.toggle(); }
      else if (e.code === 'Escape' && book.open) { e.preventDefault(); book.close(); }
    });
  } catch (e) { console.warn('magic', e); }
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // parcels to carry between the waystones (src/world/delivery.js); each one delivered feeds the scarf and the staff
  try {
    delivery = makeDelivery(scene, world, hero, { audio, score: { wonder: () => audio.score?.wonder() }, fx: magic?.fx });
    const reward = (n) => {
      if (magic) magic.maxMana = 100 + Math.min(100, n * 10);
      for (const m of hero.matsByName?.M_Scarf || []) { m.emissive = new THREE.Color(1.0, 0.62, 0.18); m.emissiveIntensity = Math.min(0.7, n * 0.07); }
    };
    delivery.onDeliver = reward; reward(delivery.count);
    if (weapons && magic) weapons.fx = magic.fx;      // sparks, flashes and shockwaves for blows
    world.delivery = delivery;
    delivery.onPaid = (n) => life?.addGold(n * 5);
    counter = new Counter(delivery);
    counter.onOpen = () => document.exitPointerLock?.();
    counter.onClose = () => input.lock();
    addEventListener('keydown', (e) => { if ((e.code === 'Escape' || e.code === 'KeyF') && counter.open) { e.preventDefault(); counter.close(); counterShut = performance.now(); } });
  } catch (e) { console.warn('delivery', e); }
  reflHidden = [...world.noReflect, world.town?.group, world.town?.inner, world.worms?.body, world.worms?.head, world.worms?.sand].filter(Boolean);
  cam.collideHook = (f, p) => { airship?.cameraClip(f, p); world.town?.cameraClip(f, p); world.scatter?.cameraClip(f, p); };
  scene.add(hero.root);
  mapScroll = new MapScroll(hero, world, camera, canvas);
  // (the chart is painted during the warm-up below)
  mapScroll.onSound = (k) => {
    if (k === 'draw' || k === 'stow') { audio.shot('gear', { vol: 0.3, rate: 1.3 }); audio.shot('cloth', { vol: 0.35, rate: 0.8, delay: 0.05 }); }
    else audio.shot('cloth', { vol: 0.5, rate: k === 'open' ? 1.6 : 1.9 });     // the paper
  };
  // reading the map frees the mouse; putting it away (M or Escape, a key press) takes it back
  mapScroll.onOpen = () => document.exitPointerLock?.();
  addEventListener('keydown', (e) => { if ((e.code === 'KeyM' || e.code === 'Escape') && mapScroll.open) { mapScroll.close(); input.lock(); } });

  const sp = world.meta.spawn;
  ctl.spawn(sp[0], sp[2], world, Math.PI * 0.95);
  { const st = readState(); if (st?.pos && !params.has('fresh')) ctl.spawn(st.pos[0], st.pos[2], world, ctl.yaw); }
  if (params.has('x')) ctl.spawn(+params.get('x'), +params.get('z'), world, +(params.get('yaw') || 0));
  cam.yaw = ctl.yaw + Math.PI; cam.pitch = 0.08;
  cam.focus.copy(ctl.pos);
  window.__fw_steps = 0;
  const sandKick = new SandKick(scene, atmUniforms());
  window.__fw_sand = sandKick;
  hero.onFoot = (side, p, c, kind) => {
    window.__fw_steps++;
    const deck = onTimber();
    const surf = deck ? 'wood' : world.surfaceAt(p.x, p.z);
    if (deck && kind !== 'strike') return;
    if (kind === 'strike') {
      audio.step(surf, c.speed, side, c.wadeDepth);
      if (c.wadeDepth > 0.03) world.interact.splash(p.x, p.z, 0.35, 0.05 + c.speed * 0.015);
      return;
    }
    // the foot is flat on the ground now: press its print exactly where it stands
    if (c.wadeDepth > 0.03) return;
    if (surf === 'sand' || surf === 'wetsand') world.interact.footprint(p.x, p.z, p.yaw, surf === 'wetsand' ? 1 : 0.85, 0);
    // dry sand shifts: the boot sinks in and throws a little spray of grains back off the toe
    if (surf === 'sand') { sandKick.setColor(!!world.D.other?.(p.x, p.z)); sandKick.kick(p, p.yaw, c.speed); }
    else if (surf === 'grass') world.interact.footprint(p.x, p.z, p.yaw, 0.1, 1);
  };
  hero.onStroke = () => { audio.swimStroke(); world.interact.splash(ctl.pos.x, ctl.pos.z, 0.7, 0.07); };
  // Compile every shader now, behind the loading screen: a program first used mid-game stalls the frame until the
  // GPU process has built it (up to a second on Metal). Everything is made visible and drawn once through every pass
  // (shadows, reflection, water, clouds, post), then put back the way it was.
  // health, death and the journey (src/core/life.js, by the chosen mode)
  life = new Life({ ctl, hero, world, scene, weapons, delivery, audio, fadeEl, toast: (t, s) => showToast(t, s) });
  window.__fw_life = life;
  const wetness = new Wetness(hero, world, scene); window.__fw_wet = wetness;
  // the shipwright at the landing stage: a new hull is built overnight (the game reloads onto it)
  const shipwright = new Shipwright(life, (H) => { life.save(); fadeEl.style.transition = 'opacity 1.5s'; fadeEl.style.opacity = '1'; showToast(`The shipwrights work through the night on your ${H.name}.`, 5); setTimeout(() => location.reload(), 2600); });
  shipwright.onOpen = () => document.exitPointerLock?.(); shipwright.onClose = () => input.lock();
  window.__fw_shipwright = shipwright;
  status.textContent = 'Warming up…';
  mapScroll.ensureArt();      // paint the chart now, not on the first frames of play
  await (async () => {
    const saved = [];
    // (textures drawn later from a canvas - the chart - are left alone: uploading them now, empty, would fix their size)
    const unready = (o) => [].concat(o.material || []).some((m) => m.map && (!m.map.image || !m.map.image.width));
    const show = (root) => root.traverse((o) => { if (o === mapScroll.group || unready(o)) return; saved.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; });
    show(scene); if (world.waterScene) show(world.waterScene);
    camera.position.set(ctl.pos.x, ctl.pos.y + 2, ctl.pos.z + 4); camera.lookAt(ctl.pos); camera.updateMatrixWorld();
    try { await renderer.compileAsync(scene, camera); if (world.waterScene) await renderer.compileAsync(world.waterScene, camera, scene); } catch (e) { console.warn('compileAsync', e); }
    world.syncCamera(camera);
    reflection.render(scene, camera, post.W, post.H, []);
    post.render(scene, camera, 0, (rt) => clouds.render(rt, camera));
    for (const [o, v, fc] of saved) { o.visible = v; o.frustumCulled = fc; }
    // the little off-screen passes: footprints, their fade, ripples, sand kicked up
    world.interact.footprint(-9999, -9999, 0, 0, 0); world.interact.fadeT = 1; world.interact.update(0.016, ctl.pos);
    renderer.setRenderTarget(null);
  })();
  status.textContent = 'Click';
  titleShown = true;
  showTitle(overlay, begin);
  applySettings(ui.s);
  let last = performance.now(), fpsT = 0, frames = 0, fps = 0;
  let perfT = 0, perfN = 0, perfSum = 0, wakeT = 0, idleT = 0, lookT = 0, whisperNow = null;
  const wind = new THREE.Vector3(1.4, 0, 0.5);
  const flags = { clouds: true, reflections: true };
  renderer.info.autoReset = false;
  window.__fw = { ctl, cam, world, hero, get doorT() { return doorT; }, get weapons() { return weapons; }, get magic() { return magic; }, get book() { return book; }, get delivery() { return delivery; }, get carver() { return carver; }, audio, camera, post, clouds, reflection, renderer, scene, sun, flags, dayNight, mode: () => mode, ladder: () => ladder, mapCanvas: () => mapScroll?.canvas, get mapScroll() { return mapScroll; } };
  editor = new TerrainEditor({ world, camera, scene, cam, canvas });
  const dbg = createDebug({ world, ctl, cam, renderer, post, hero, flags, atm: atmUniforms(), dayNight, editor });
  dbgRef = dbg; window.__fw.editor = editor; window.__fw.dbg = dbg;
  window.__fw.dbg = dbg;
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const rawDt = Math.min(0.05, (now - last) / 1000); last = now;
    renderer.info.reset();
    const dt = rawDt * dbg.timeScale * (weapons?.hitStop > 0 ? 0.08 : 1);   // a blow that bites stops time for a beat
    // whispers: only if the traveler has not moved / looked around for a while after starting
    if (started) {
      idleT = (ctl.speed > 0.3) ? -1e9 : idleT + dt;
      lookT = (Math.abs(input.mouseDX) + Math.abs(input.mouseDY) > 0) ? -1e9 : lookT + dt;
      const want = idleT > 6 ? 'move' : lookT > 14 && idleT < 0 ? 'look' : null;
      if (want !== whisperNow) { ui.whisper(want); whisperNow = want; }
    }
    dayNight.update(dt, { light: sun, renderer, scene, post });
    {
      const glow = THREE.MathUtils.smoothstep(-dayNight.elev, -0.02, 0.09);   // lamps are lit as the sun goes down
      airship?.setLampGlow(glow);
      hero.lampK = 0.15 + 4.0 * glow;
      const lb = hero.bone?.('lantern');
      if (lb) { lb.getWorldPosition(lampLight.position); lampLight.position.y -= 0.12; }
      const ember = hero.runes?.mods.ember;     // the ember rune: a warm glow about you, the lantern brighter
      lampLight.intensity = (ember ? Math.max(0.7, 3.2 * glow) : 1.9 * glow) * (mapScroll?.open ? 0.3 : 1);
      if (ember) hero.lampK = Math.max(hero.lampK, 0.15 + 5.5 * glow);
    }
    world.update(dt, camera.position, camera.getWorldDirection(_camDir), ctl.pos, camera);
    world.scatter?.update(dt, camera.position);
    farCull(dt);
    // Ommoth swims on; standing on its back, you go with it
    if (world.ommoth) {
      const riding = ctl.grounded && world.ommoth.on(ctl.pos);
      world.ommoth.update(dt, world.time ?? performance.now() * 0.001);
      if (riding) { world.ommoth.carry(ctl.pos); ctl.yaw += world.ommoth.yawDelta; world.ommoth.carry(cam.focus); }
    }
    world.D.tickDeform?.(dt);      // craters and trenches the worms dig reach the GPU, and slowly fill in
    // ---- the sandworm
    if (world.worms) {
      const W = world.worms.W;
      // (the still rune: walking or creeping, the worm does not feel you)
      const felt = !(hero.runes?.mods.still && !ctl.run && ctl.speed < 3);
      world.worms.update(dt, ctl.pos, mode === 'walk' && felt && ctl.pos.y - world.groundHeight(ctl.pos.x, ctl.pos.z) < 6);
      cam.quake = W.shake;
      if (W.swallowed) {
        // taken: under it when it came up or went down (death, by the journey's mode)
        W.swallowed = false;
        if (!dbg.fly) life?.die('worm');
      }
    }
    if (world.scorpions) {
      const onFoot = mode === 'walk' && ctl.pos.y - world.groundHeight(ctl.pos.x, ctl.pos.z) < 3;
      const hit = world.scorpions.update(dt, ctl, onFoot);
      if (hit && ctl.dashT > 0) {
        // dashed through it: the blow goes by (a shimmer where it would have landed)
        const p = ctl.pos.clone(); p.y += 1;
        for (let i = 0; i < 14; i++) magic?.fx.glowP({ p: p.clone(), v: new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.6, Math.random() - 0.5).multiplyScalar(5), life: 0.4, size: [0.12, 0.02], col: [0.8, 0.95, 1.3, 0.8], col1: [0.5, 0.7, 1, 0], drag: 3 });
        audio.shot('m_rush', { vol: 0.4, rate: 1.6 });
      } else if (hit && !dbg.fly && !magic?.absorb()) {
        delivery?.drop(ctl);                        // the parcel is knocked out of his arms
        // thrown by a claw or the sting
        const sk = 1 - 0.65 * (hero.runes?.mods.stone || 0);   // the stone rune keeps your feet
        ctl.vel.x += hit.dir.x * 7.5 * hit.force * sk; ctl.vel.z += hit.dir.z * 7.5 * hit.force * sk; ctl.vel.y = 4.2 * hit.force * sk;
        ctl.grounded = false; ctl.airT = 0.2; cam.shake = Math.max(cam.shake, 1.2 * hit.force);
        hurtT = 0.6;
        life?.hurt(hit.sting ? 38 : 22, 'scorpion');
      }
    }
    if (hurtT > 0) { hurtT -= dt; hurtEl.style.opacity = String(Math.max(0, hurtT / 0.6) * 0.45); }
    // the whale: its swim, its breath; the gulp (into its stomach) and the blowhole (back out to sea)
    world.whale?.update(dt, ctl.pos, !inStomach && (ctl.swimming || ctl.wadeDepth > 1.0));
    stomach?.update(dt, performance.now() * 0.001);
    if (inStomach && input.hit('KeyF')) {
      if (stomach.nearExit(ctl.pos) && !gulp) gulp = { t: 0, into: false };
      else if (stomach.nearHearth(ctl.pos) && life?.s) { life.s.hp = 100; audio.shot('cloth', { vol: 0.5, rate: 0.7 }); }
    }
    if (gulp) {
      gulp.t += dt;
      fadeEl.style.transition = 'none';
      fadeEl.style.opacity = String(Math.min(1, gulp.t / 0.6) * (1 - THREE.MathUtils.smoothstep(gulp.t, 1.4, 2.4)));
      if (gulp.t > 0.7 && !gulp.moved) {
        gulp.moved = true;
        if (gulp.into) {
          inStomach = true; setWorldHidden(true); stomach.group.visible = true;
          const S = stomach.group.position; ctl.pos.set(S.x + 3, S.y + 0.2, S.z + 40); ctl.vel.set(0, 0, 0); ctl.yaw = Math.PI; ctl.swimming = false; ctl.wsSmooth = undefined;
          cam.focus.copy(ctl.pos); audio.shot('splash', { vol: 1, rate: 0.4 });
        } else {
          inStomach = false; stomach.group.visible = false; setWorldHidden(false);
          const W = world.whale.root, side = new THREE.Vector3(Math.cos(W.rotation.y), 0, -Math.sin(W.rotation.y)).multiplyScalar(70);
          ctl.pos.set(W.position.x + side.x, 0, W.position.z + side.z); ctl.vel.set(0, 6, 0); ctl.wsSmooth = undefined; ctl.swimming = true;
          cam.focus.copy(ctl.pos); world.whale.surfaceNear?.(ctl.pos); audio.shot('splash', { vol: 1, rate: 0.6 });
        }
      }
      if (gulp.t > 2.5) { gulp = null; fadeEl.style.opacity = '0'; }
    }
    if (swallow) {
      swallow.t += dt;
      fadeEl.style.opacity = String(Math.min(1, swallow.t / 0.5) * (1 - THREE.MathUtils.smoothstep(swallow.t, 3.2, 4.5)));
      if (swallow.t > 0.6 && !swallow.moved) {
        swallow.moved = true;
        let x = ctl.pos.x, z = ctl.pos.z;
        for (let k = 0; k < 400 && world.D.sd(x, z) < -12; k++) z += 15;     // walk south to the coast
        ctl.spawn(x, z - 18, world, ctl.yaw); cam.focus.copy(ctl.pos);
      }
      if (swallow.t > 4.6) { swallow = null; fadeEl.style.opacity = '0'; }
    }
    if (doorT) {
      // through a door. In: he takes the ring, pushes the door open and walks on into the dark of the doorway as
      // the light goes; he is in the room, a step in from its door, walking on in as it comes back. Out: he
      // reaches for the door, the light goes; he is in the open doorway, walking out into the street, and the
      // door swings shut behind him.
      doorT.t += dt;
      const T = doorT.t, town = world.town, sm = THREE.MathUtils.smoothstep;
      const walkTowards = (x, z, v) => {
        const dx = x - ctl.pos.x, dz = z - ctl.pos.z, d = Math.hypot(dx, dz);
        if (d > 0.05) {
          const sp = Math.min(v, 0.4 + d * 2), st = Math.min(d, sp * dt);
          ctl.pos.x += dx / d * st; ctl.pos.z += dz / d * st; ctl.vel.set(dx / d * sp, 0, dz / d * sp); ctl.speed = sp;
          let a = Math.atan2(dx, dz) - ctl.yaw; a = Math.atan2(Math.sin(a), Math.cos(a)); ctl.yaw += a * Math.min(1, dt * 8);
        } else { ctl.vel.set(0, 0, 0); ctl.speed = 0; }
        ctl.pos.y = env.groundHeight(ctl.pos.x, ctl.pos.z); ctl.grounded = true;
      };
      const arrive = (to) => {
        ctl.pos.set(to.x, to.y, to.z); ctl.vel.set(0, 0, 0); ctl.speed = 0; ctl.yaw = to.yaw; ctl.grounded = true; ctl.wsSmooth = undefined;
        // in: from behind him, looking into the room; out: from the street, looking back at him coming out of the door
        cam.yaw = to.yaw + (doorT.kind === 'enter' ? Math.PI : 0.35); cam.pitch = doorT.kind === 'enter' ? 0.3 : 0.12; cam.focus.copy(ctl.pos); cam.ease = null;
        hero.resetSprings?.(); hero.handIK.R = null;
        setWorldHidden(doorT.kind === 'enter');
        if (doorT.kind === 'enter') { cam.townDist = cam.distT; cam.distT = Math.min(cam.distT, 2.6); cam.dist = cam.distT; }
        else if (cam.townDist) { cam.distT = cam.townDist; cam.dist = Math.min(cam.townDist, 3); cam.townDist = 0; }
      };
      let fade = 0;
      if (doorT.kind === 'enter') {
        const h = doorT.house;
        if (!doorT.moved) {
          const reach = sm(T, 0.0, 0.35) * (1 - sm(T, 0.8, 1.05));
          if (T > 0.28) town.setDoor(h, 1);
          hero.handIK.R = reach > 0.01 ? { p: town.doorRing(h), w: reach, poleLocal: [-0.75, 0.7, -0.45] } : null;
          if (T > 0.65) { town.passing = h; const p = town.inDoor(h, 1.5); walkTowards(p.x, p.z, 1.3); }
          else { ctl.vel.set(0, 0, 0); ctl.speed = 0; }
          fade = sm(T, 1.0, 1.45);
          if (T >= 1.5) { doorT.moved = true; town.passing = null; const to = town.enter(h); doorT.walk = to.walk; arrive(to); }
        } else {
          walkTowards(doorT.walk[0], doorT.walk[1], 1.2);
          fade = 1 - sm(T, 1.6, 2.15);
          if (T > 2.7) { doorT = null; ctl.speed = 0; ctl.vel.set(0, 0, 0); }
        }
      } else {
        if (!doorT.moved) {
          const r = town.inside, e = r.R.exit, reach = sm(T, 0.0, 0.4);
          hero.handIK.R = { p: new THREE.Vector3(r.x + e[0], r.y + 1.05, r.z + e[2] + 0.35), w: reach * 0.9, poleLocal: [-0.75, 0.7, -0.45] };
          ctl.vel.set(0, 0, 0); ctl.speed = 0;
          fade = sm(T, 0.3, 0.7);
          if (T >= 0.75) { doorT.moved = true; const to = town.leave(); doorT.walk = to.walk; doorT.house = to.house; town.passing = to.house; arrive(to); }
        } else {
          walkTowards(doorT.walk[0], doorT.walk[1], 1.3);
          fade = 1 - sm(T, 0.85, 1.35);
          if (T > 1.9 && town.passing) { town.passing = null; town.setDoor(doorT.house, 0); }
          if (T > 2.8) { doorT = null; ctl.speed = 0; ctl.vel.set(0, 0, 0); }
        }
      }
      fadeEl.style.opacity = String(fade);
      if (!doorT) fadeEl.style.opacity = '0';
    }
    // ---- the airship moves first; whoever stands on it is carried along
    if (airship) {
      airship.walker = ctl.pos;
      const aboard = mode !== 'walk' || airship.onDeck(ctl.pos);
      airship.update(dt, mode === 'pilot' ? input : null);
      if (aboard) { airship.carry(ctl.pos); ctl.yaw += airship.yawDelta; airship.carry(cam.focus); cam.yaw += airship.yawDelta * (mode === 'pilot' ? 1 : 0); }
    }
    // ---- interactions (E): the ladder, the wheel
    let canDo = null;
    if (airship && mode === 'walk' && ctl.grounded) {
      const onDeck = airship.onDeck(ctl.pos);
      const lb = airship.ladderBottom(), lt = airship.ladderTopDeck(), hw = airship.helmWorld();
      if (!onDeck && !airship.inHold(ctl.pos) && Math.hypot(lb.x - ctl.pos.x, lb.z - ctl.pos.z) < 1.8 && Math.abs(lb.y - ctl.pos.y) < 2.2) canDo = 'climbUp';
      else if (onDeck && Math.hypot(lt.x - ctl.pos.x, lt.z - ctl.pos.z) < 1.0) canDo = 'climbDown';
      else if (onDeck && Math.hypot(hw.x - ctl.pos.x, hw.z - ctl.pos.z) < 1.3) canDo = 'helm';
    } else if (mode === 'pilot') canDo = 'leaveHelm';
    // a cloak stand within reach: F wears that cloak
    // the tailor's stall: F to sit down at the table and sew runes
    if (!canDo && mode === 'walk' && ctl.grounded && tailorStall && !tailor?.open && performance.now() - tailorShut > 600) {
      const T = tailorStall, fz = T.z + T.hz + 0.7;
      if (Math.hypot(ctl.pos.x - T.x, ctl.pos.z - fz) < 2.4) canDo = 'tailor';
    }
    // the weapon rack: F takes the one in front of you (or puts yours back)
    const rackAt = !canDo && mode === 'walk' && ctl.grounded && !tailor?.open ? weapons?.near(ctl.pos) : null;
    if (rackAt) canDo = 'weapon';
    const stand = !canDo && mode === 'walk' && ctl.grounded ? world.cloakStands?.near(ctl.pos) : null;
    if (stand && !stand.dye && stand.name !== hero.cloak) canDo = 'cloak';
    if (stand?.dye && hero.cloak !== 'none' && hero.dyes[hero.cloak] !== stand.name) canDo = 'dye';
    // a door in the town: F goes in (or, inside, back out)
    if (delivery) { const r = world.town?.inside; delivery.counterAt = r?.name === 'Int_Post' ? new THREE.Vector3(r.x, r.y, r.z - 0.65) : null; }
    const dl = !canDo && mode === 'walk' && ctl.grounded && !doorT && !counter?.open && performance.now() - counterShut > 500 ? delivery?.near(ctl.pos) : null;
    if (dl) canDo = 'parcel_' + dl.kind;
    const door = !canDo && mode === 'walk' && ctl.grounded && !doorT ? world.town?.near(ctl.pos) : null;
    if (door) canDo = door.kind;
    if (walkTo || doorT) canDo = null;
    // a horse or a sled within reach: F to buy / mount it; riding: F to get down
    const mountAt = !canDo && mode === 'walk' && ctl.grounded ? world.mounts?.near(ctl.pos) : null;
    if (mountAt) canDo = 'mount';
    // the shipwright, at the foot of the landing stage
    if (!canDo && mode === 'walk' && ctl.grounded && airship && !airship.onDeck(ctl.pos) && !window.__fw_shipwright?.open) { const d = airship.dockTopWorld(); if (Math.hypot(d.x - ctl.pos.x, d.z - ctl.pos.z) < 7 && ctl.pos.y < d.y - 1) canDo = 'shipwright'; }
    if (mode === 'ride') canDo = 'dismount';
    ui.prompt(canDo && mode !== 'climb' && mode !== 'ride' ? canDo : false);
    // trying on a cloak: a dip as it comes off the stand and goes round the shoulders, swapped at the bottom of it
    if (input.hit('KeyF') && canDo === 'dye') { hero.playOne('land', 0.5, 0.7); audio.shot('splash', { vol: 0.25, rate: 1.4 }); const dn = stand.name; setTimeout(() => { if (PALETTE[dn] && hero.wardrobe?.style[hero.cloak]) hero.wardrobe.set(hero.cloak, 'color', dn); else hero.setDye(dn); }, 300); }
    else if (input.hit('KeyF') && canDo === 'cloak') { hero.playOne('land', 0.7, 0.9); audio.shot('cloth', { vol: 0.7 }); const nm = stand.name; setTimeout(() => hero.setCloak(nm), 260); }
    // R draws the weapon or puts it away; the left mouse button strikes
    if (weapons && mode === 'walk' && !mapScroll?.busy && !doorT && !tailor?.open) {
      if (input.hit('KeyR') && !delivery?.carrying) weapons.toggleDraw();
      if (input.hit('Mouse0') && input.locked && !delivery?.carrying) weapons.attack();
    }
    // H: hood up / down (on a cloak that has one)
    if (input.hit('KeyH') && mode === 'walk' && !mapScroll?.busy && !doorT && hero.toggleHood()) audio.shot('cloth', { vol: 0.6, rate: 1.1 });
    else if (input.hit('KeyF') && canDo === 'weapon') { const r = rackAt; walkTo = { at: () => r.spot, yaw: () => Math.PI, done: () => { hero.playOne('land', 0.5, 0.6); weapons.take(r.name); if (weapons.held) showToast(weapons.spec[weapons.held].name + ' - R to draw, click to strike', 4); } }; }
    else if (input.hit('KeyF') && canDo === 'mount') {
      const M = mountAt;
      if (M.kind === 'horse' && !M.owned && !(life?.mode === 'feather')) {
        if ((life?.gold ?? 0) >= M.price) { life.addGold(-M.price); M.owned = true; showToast(`Yours now (${M.price} gold).`, 3); }
        else { showToast(`${M.price} gold`, 2.5); M.refused = true; }
      } else M.owned = true;
      if (M.owned || M.kind === 'sled') { if (weapons?.drawn) weapons.toggleDraw(); world.mounts.mount(M); mode = 'ride'; cam.distT = M.kind === 'horse' ? 6 : 4.5; audio.shot('cloth', { vol: 0.6 }); }
    }
    else if (input.hit('KeyF') && canDo === 'shipwright') { window.__fw_shipwright.show(); }
    else if (input.hit('KeyF') && canDo === 'dismount') {
      const p = world.mounts.dismount(); mode = 'walk'; hero.drive = null; hero.handIK.L = hero.handIK.R = null;
      if (p) { ctl.spawn(p.x, p.z, env, ctl.yaw); cam.focus.copy(ctl.pos); } cam.distT = 3.6;
    }
    else if (input.hit('KeyF') && canDo === 'tailor') { const T = tailorStall; walkTo = { at: () => new THREE.Vector3(T.x, T.y, T.z + T.hz + 0.7), yaw: () => Math.PI, done: () => tailor.show() }; }
    else if (input.hit('KeyF') && canDo === 'parcel_take') { if (weapons?.drawn) weapons.toggleDraw(); hero.playOne('land', 0.4, 0.7); delivery.take(dl.post); }
    else if (input.hit('KeyF') && canDo === 'parcel_counter') { if (weapons?.drawn) weapons.toggleDraw(); counter.show(); }
    else if (input.hit('KeyF') && canDo === 'parcel_pickup') { hero.playOne('land', 0.6, 0.8); delivery.pickUp(); }
    else if (input.hit('KeyF') && canDo === 'parcel_give') { const P = dl.post; walkTo = { at: () => P.front, yaw: () => Math.atan2(P.x - P.front.x, P.z - P.front.z), done: () => { hero.playOne('land', 0.5, 0.7); delivery.give(P); } }; }
    else if (input.hit('KeyF') && (canDo === 'enter' || canDo === 'exit')) {
      const go = () => { doorT = { t: 0, kind: canDo === 'enter' ? 'enter' : 'exit', house: door.house }; audio.shot('gear', { vol: 0.35, rate: 0.6 }); };
      if (canDo === 'enter') { const s = door.spot; walkTo = { at: () => s, yaw: () => s.yaw, done: go }; }
      else go();
    }
    else if (input.hit('KeyF') && canDo) {
      if (canDo === 'climbUp') { mode = 'climb'; ladder.begin(1, ctl); audio.shot('gear', { vol: 0.4 }); }
      // the ladder top and the helm: walk to the spot and turn first, then begin (no snapping)
      else if (canDo === 'climbDown') walkTo = { at: () => airship.ladderTopDeck(), yaw: () => airship.faceToward(new THREE.Vector3(0, 0, -1)), done: () => { mode = 'climb'; ladder.begin(-1, ctl); audio.shot('gear', { vol: 0.5 }); } };
      else if (canDo === 'helm') walkTo = { at: () => airship.helmWorld(), yaw: () => airship.faceToward(new THREE.Vector3(1, 0, 0)), done: () => {
        mode = 'pilot'; airship.S.piloted = true; cam.override = { dist: 46, height: 0, target: airship.centerWorld() }; cam.distT = 46; cam.distRate = 1.4;
        cam.ease = { yaw: Math.atan2(-Math.cos(airship.S.yaw), Math.sin(airship.S.yaw)), pitch: 0.22, rate: 1.6 }; helmW = 0; audio.shot('gear', { vol: 0.6 });
      } };
      else if (canDo === 'leaveHelm') {
        mode = 'walk'; airship.S.piloted = false; cam.override = null; hero.handIK.L = hero.handIK.R = null; helmW = 0; cam.distT = 4.6; cam.distRate = 2.0; ctl.pos.copy(airship.helmWorld());
        // the view comes back in over the open deck (eased), not from inside the cabin wall behind the wheel
        const d = new THREE.Vector3(0.6, 0, -1).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), airship.S.yaw);
        cam.ease = { yaw: Math.atan2(d.x, d.z), pitch: 0.25, rate: 2.0 };
      }
    }
    // walking to an interaction's spot before it begins
    if (walkTo) {
      const T = walkTo.at(), dx = T.x - ctl.pos.x, dz = T.z - ctl.pos.z, d = Math.hypot(dx, dz);
      const turn = (y, r) => { let a = y - ctl.yaw; a = Math.atan2(Math.sin(a), Math.cos(a)); ctl.yaw += a * Math.min(1, dt * r); return Math.abs(a); };
      walkT += dt;
      if (d > 0.06 && walkT < 3) {
        const v = Math.min(1.25, 0.3 + d * 2.4), step = Math.min(d, v * dt);
        ctl.pos.x += dx / d * step; ctl.pos.z += dz / d * step; ctl.vel.set(dx / d * v, 0, dz / d * v); ctl.speed = v;
        turn(d > 0.35 ? Math.atan2(dx, dz) : walkTo.yaw(), 9);
      } else {
        ctl.vel.set(0, 0, 0); ctl.speed = 0;
        if (turn(walkTo.yaw(), 7) < 0.05 || walkT > 3.5) { ctl.pos.x = T.x; ctl.pos.z = T.z; const w = walkTo; walkTo = null; walkT = 0; w.done(); }
      }
      ctl.events.length = 0;
    }
    if (mode === 'ride' && world.mounts?.riding) {
      // in the saddle (or the sled): the mount moves; he sits, legs round it, hands on the reins (or the sled's sides)
      world.mounts.update(dt, input, cam.yaw, world.dayNight?.night ?? 0);
      const M = world.mounts.riding, seat = world.mounts.seat();
      ctl.yaw = seat.yaw; ctl.pos.set(seat.p.x, seat.p.y - 0.93, seat.p.z);
      ctl.vel.set(0, 0, 0); ctl.speed = 0; ctl.grounded = true; ctl.events.length = 0;
      const up = new THREE.Vector3(0, 1, 0), fwd = new THREE.Vector3(Math.sin(ctl.yaw), 0, Math.cos(ctl.yaw)), left = new THREE.Vector3().crossVectors(up, fwd).normalize();
      const sled = M.kind === 'sled', sp = world.mounts.speedOf(M), jolt = sled ? 0 : Math.sin(performance.now() * 0.012) * Math.min(0.08, sp * 0.008);
      // the legs round the barrel: the thighs out over its sides, the feet in the stirrups (IK) - wide enough for
      // the generated horse's body, so nothing goes through it
      const barrel = M.rigged ? 0.47 : 0.36;
      const stir = (s) => seat.p.clone().addScaledVector(left, s * barrel).addScaledVector(up, M.rigged ? -0.78 : -0.7).addScaledVector(fwd, 0.08);
      hero.drive = { rot: [
        ['thigh.L', left, sled ? -1.45 : -1.05], ['thigh.R', left, sled ? -1.45 : -1.05],
        ['thigh.L', fwd, sled ? 0.12 : 0.62], ['thigh.R', fwd, sled ? -0.12 : -0.62],
        ['shin.L', left, sled ? 0.1 : 0.9], ['shin.R', left, sled ? 0.1 : 0.9],
        ['spine', left, (sled ? -0.15 : 0.1 + Math.min(0.25, sp * 0.02)) + jolt],
      ], feet: sled ? null : { L: { p: stir(1), w: 1, pitch: 0.15 }, R: { p: stir(-1), w: 1, pitch: 0.15 } } };
      hero.handIK.L = { local: sled ? [0.32, 0.55, 0.05] : [0.1, 1.08, 0.42], w: 1, poleLocal: [0.7, 0.6, -0.4] };
      hero.handIK.R = { local: sled ? [-0.32, 0.55, 0.05] : [-0.1, 1.08, 0.42], w: 1, poleLocal: [-0.7, 0.6, -0.4] };
    } else if (mode === 'climb') {
      // the rope ladder: hands and feet on the rungs, see player/ladder.js
      const done = ladder.update(dt, ctl);
      if (done === 'deck') mode = 'walk';
      if (done === 'ground') { mode = 'walk'; ctl.grounded = true; }
    } else if (mode === 'pilot') {
      ctl.pos.copy(airship.helmWorld()); ctl.yaw = airship.faceToward(new THREE.Vector3(1, 0, 0));
      ctl.vel.set(0, 0, 0); ctl.speed = 0; ctl.grounded = true; ctl.events.length = 0;
      if (!dbg.holdCam) cam.override.target = airship.centerWorld();
      // both hands on the wheel's grips, turning it hand over hand
      helmW = Math.min(1, helmW + dt * 2.5);
      const g = airship.helmGrips(dt);
      hero.handIK.L = { p: g.L, w: helmW, poleLocal: [0.75, 0.7, -0.45] }; hero.handIK.R = { p: g.R, w: helmW, poleLocal: [-0.75, 0.7, -0.45] };
      // the camera settles in behind the ship when the mouse is left alone
      if (Math.abs(input.mouseDX) + Math.abs(input.mouseDY) === 0 && !dbg.holdCam) {
        const behind = Math.atan2(-Math.cos(airship.S.yaw), Math.sin(airship.S.yaw));
        let d = behind - cam.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        cam.yaw += d * (1 - Math.exp(-dt * 0.5));
      }
    }
    if (dbg.fly) {
      // fly mode: move freely through the world, no physics
      const ax = input.axis(), f = cam.forward(), r = cam.right(), sp = (input.down('ShiftLeft') ? 40 : 10) * rawDt;
      ctl.pos.addScaledVector(f, ax.y * sp).addScaledVector(r, ax.x * sp);
      if (input.down('Space')) ctl.pos.y += sp; if (input.down('KeyC')) ctl.pos.y -= sp;
      ctl.vel.set(0, 0, 0); ctl.speed = 0; ctl.grounded = true; ctl.events.length = 0;
    } else if (mode === 'walk') {
      // the map: M takes it out or puts it away; setting off walking puts it away too
      // (a weapon in hand is put away first, then the map comes out: the hands never fight over it)
      if (mapScroll && input.hit('KeyM') && ctl.grounded && !ctl.swimming && !mapScroll.busy) {
        if (weapons?.drawn || weapons?.drawAnim) mapPending = true;
        else mapScroll.toggle(ctl);
      }
      if (mapPending && !weapons?.drawAnim) {
        if (weapons?.drawn) weapons.toggleDraw();
        else { mapPending = false; if (ctl.grounded && !mapScroll.busy) mapScroll.toggle(ctl); }
      }
      const ax = input.axis();
      if (mapScroll?.open && (Math.abs(ax.x) + Math.abs(ax.y) > 0 || input.hit('Space'))) { mapScroll.close(); input.lock(); }
      if (walkTo || doorT) { if (walkTo) { ctl.pos.y = env.groundHeight(ctl.pos.x, ctl.pos.z); ctl.grounded = true; } }
      else { const cm = delivery?.carryMods(); ctl.mods = cm ? { ...(hero.runes?.mods || {}), ...cm } : hero.runes?.mods;
        // wading through deep snow or flour-soft sand: slow, and the snow is pushed aside into a trench behind him
        const sf = ctl.grounded ? world.D.soft?.(ctl.pos.x, ctl.pos.z) || 0 : 0;
        if (sf > 0.05) {
          ctl.mods = { ...(ctl.mods || {}), carry: ((ctl.mods || {}).carry || 1) * (1 - 0.5 * sf), noRun: sf > 0.7 && !(ctl.mods || {}).speed };
          if (!snowLast || snowLast.distanceToSquared(ctl.pos) > 0.04) { world.interact.trench(ctl.pos.x, ctl.pos.z, 0.42 + 0.12 * sf); (snowLast ||= ctl.pos.clone()).copy(ctl.pos); }
        } ctl.update(dt, mapScroll?.busy || tailor?.open || counter?.open || carver?.open ? stillInput : input, cam, env); }
    }
    mapScroll?.update(dt, input, cam);
    for (const e of ctl.events) {
      if (e === 'jump') audio.jump();
      if (e === 'land') audio.land(ctl.landImpact, onTimber() ? 'wood' : world.surfaceAt(ctl.pos.x, ctl.pos.z), ctl.wadeDepth);
      if (e === 'land' && ctl.wadeDepth > 0.05) world.interact.splash(ctl.pos.x, ctl.pos.z, 0.8, 0.35);
      if (e === 'enterSwim') { audio.enterWater(Math.min(1, Math.abs(ctl.vel.y) / 6)); world.interact.splash(ctl.pos.x, ctl.pos.z, 1.0, 0.4); }
      if (e === 'land' && ctl.landImpact > 0.6) cam.shake = ctl.landImpact;
      if (e === 'land') delivery?.land(ctl.landImpact);
      if (e === 'dash') { audio.shot('cloth', { vol: 0.7, rate: 1.7 }); cam.fovKick = 9; }
      if (e === 'glideOpen') { audio.shot('cloth', { vol: 0.8, rate: 0.75 }); glideCamDist = cam.distT; cam.distT = Math.max(cam.distT, 5.2); }
      if (e === 'glideClose') { audio.shot('cloth', { vol: 0.5, rate: 1.1 }); if (glideCamDist) cam.distT = glideCamDist; glideCamDist = 0; }
    }
    // the glider: wings, pose, trails (it drives the body only when nothing else does)
    if (glider) {
      const gd = glider.update(dt, ctl, ctl.events);
      if (gd && mode === 'walk' && (!hero.drive || hero.drive === glideDrive)) { hero.drive = glideDrive = gd; }
      else if (!gd && hero.drive === glideDrive && glideDrive) { hero.drive = null; glideDrive = null; }
    }
    cam.fovKick = (cam.fovKick || 0) * Math.exp(-dt * 5) + (ctl.gliding ? Math.max(0, (ctl.glideV || 0) - 9) * 0.35 * dt * 5 : 0);
    // body moving through water leaves a wake
    wakeT -= dt;
    if ((ctl.wadeDepth > 0.15 || ctl.swimming) && ctl.speed > 0.4 && wakeT <= 0) {
      wakeT = 0.3;
      const bx = ctl.pos.x - Math.sin(ctl.yaw) * 0.3, bz = ctl.pos.z - Math.cos(ctl.yaw) * 0.3;
      world.interact.splash(bx, bz, 0.5, 0.018 * Math.min(ctl.speed, 3));
    }
    weapons?.hold(input.down('Mouse0') && input.locked && mode === 'walk' && !delivery?.carrying, dt);
    if (weapons) weapons.suspend = !!mapScroll?.busy;
    weapons?.update(dt, ctl, world.scorpions, (n, heavy) => { if (n) { cam.shake = Math.max(cam.shake, heavy ? 1.15 : 0.6); cam.fovKick = Math.max(cam.fovKick || 0, heavy ? 4 : 2); } });
    magic?.update(dt, input, mode === 'walk' && input.locked && !mapScroll?.busy && !tailor?.open && !book?.open && !doorT && !world.town?.inside && !delivery?.carrying);
    delivery?.update(dt, ctl);
    life?.update(dt, cam);
    wetness.update(dt, ctl);
    world.people?.update(dt, ctl.pos, world.dayNight?.night ?? 0);
    world.settlements?.update(world.dayNight?.night ?? 0);
    if (mode !== 'ride') world.mounts?.update(dt, input, cam.yaw, world.dayNight?.night ?? 0);
    if (life && ctl.events.includes('land') && !dbg.fly) life.landed(-(ctl.landV || 0));
    // the map's clouds lift where he goes (further from up high: the airship, a peak)
    if (world.explore) { const up = Math.max(0, ctl.pos.y - world.groundHeight(ctl.pos.x, ctl.pos.z)); world.explore.reveal(ctl.pos.x, ctl.pos.z, Math.min(650, 190 + up * 2.2 + Math.max(0, ctl.pos.y - 60) * 0.8)); world.explore.update(dt); }
    book?.update();
    hero.mask?.update(dt);
    if (carver?.open) {
      // the view close on the mask, a little to one side, while it is carved
      const f = new THREE.Vector3(); hero.mask.root.getWorldPosition(f);
      const fw = new THREE.Vector3(Math.sin(ctl.yaw), 0, Math.cos(ctl.yaw)), side = new THREE.Vector3(Math.cos(ctl.yaw), 0, -Math.sin(ctl.yaw));
      cam.manual = { pos: f.clone().addScaledVector(fw, 0.62).addScaledVector(side, -0.08).add(new THREE.Vector3(0, 0.02, 0)), look: f.clone().add(new THREE.Vector3(0, -0.005, 0)), k: 1, fov: 40 };
    }
    // the score: where you are and what is happening
    if (audio.score) {
      const zs = world.meta.zones || {}, P = ctl.pos, dz = (z) => z ? Math.hypot(P.x - z[0], P.z - z[1]) : 1e9;
      const Wm = world.worms?.W;
      const scorpNear = (world.scorpions?.list || []).some((s) => s.root.visible && (s.mode === 'chase' || s.mode === 'attack') && Math.hypot(s.pos.x - P.x, s.pos.z - P.z) < 30);
      const want = Math.max(Wm?.mode === 'breach' ? 1 : Wm?.hunting ? 0.55 : 0, scorpNear ? 0.7 : 0, magic && (magic.channel || magic.castT > 0) ? 0.35 : 0);
      scoreTension += (want - scoreTension) * Math.min(1, dt * (want > scoreTension ? 1.5 : 0.25));
      const region = world.town?.inside ? 'interior' : (world.D.sd && world.D.sd(P.x, P.z) > -25) || ctl.swimming ? 'sea'
        : world.D.m(P.x, P.z, 0) > 0.5 && dz(zs.dunes) < 450 ? 'desert' : dz(zs.village) < 160 ? 'town' : 'land';
      audio.score.update(dt, { region, night: dayNight.night, tension: scoreTension, breach: Wm?.mode === 'breach' && Wm.breach?.t > -0.4, height: P.y - world.groundHeight(P.x, P.z), townDist: dz(zs.village) });
    }
    hero.runes?.update(dt, ctl, { hurt: hurtT, inWastes: world.worms?.W && world.worms.W.near < 1200, hunted: world.worms?.W.hunting });
    if (warnToldT > 0) warnToldT -= dt;
    hero.update(dt, ctl, { world: env, camYaw: cam.yaw, camPitch: cam.pitch, wind, force: mode === 'climb' ? ladder.ctx.force : mode === 'ride' ? 'idle' : null, forceTime: mode === 'climb' ? ladder.ctx.forceTime : undefined });
    // below decks the camera comes in close (the hold is narrow); it goes back out on deck
    if (airship) {
      const hold = airship.inHold(ctl.pos);
      if (hold && !cam.holdDist) { cam.holdDist = cam.distT; cam.distT = Math.min(cam.distT, 2.3); }
      else if (!hold && cam.holdDist) { cam.distT = cam.holdDist; cam.holdDist = 0; }
    }
    // on the title the view slides so the traveler stands in the right third and the lanterns have the middle
    if (!started) cam.shoulderT = -2.6; else if (cam.shoulderT < 0) cam.shoulderT = 0;
    cam.update(dt, mapScroll?.busy || tailor?.open ? stillInput : input, ctl, env);
    world.interact.update(dt, ctl.pos);
    sandKick.update(dt, (x, z) => world.groundHeight(x, z));
    world.town?.update(dt, ctl.pos, THREE.MathUtils.smoothstep(-dayNight.elev, -0.02, 0.09));
    amb.update(dt, ctl, cam, world, audio);
    // the shadow map follows the traveler, snapped to texels to avoid shimmer
    const sd = ATM.sunDir, c = sun.shadow.camera;
    const snap = (52 / 2048);
    const fx = Math.round(ctl.pos.x / snap) * snap, fz = Math.round(ctl.pos.z / snap) * snap;
    sun.target.position.set(fx, ctl.pos.y, fz);
    sun.position.set(fx + sd.x * 120, ctl.pos.y + sd.y * 120, fz + sd.z * 120);
    world.syncCamera(camera);
    // the sea's reflection: only drawn when the sea is near enough to see it (far inland it is a line on the
    // horizon and the pass would redraw the whole land for nothing); the town and the worms are left out of it
    const seaNear = !world.D.sd || world.D.sd(camera.position.x, camera.position.z) > -150;
    if (flags.reflections && seaNear && !indoors()) reflection.render(scene, camera, post.W, post.H, reflHidden); else reflection.uniforms.uReflOn.value = 0;
    input.endFrame();
    post.waterScene = indoors() ? null : world.waterScene;
    post.render(scene, camera, now / 1000, (rt) => { if (window.__fw.flags.clouds && !indoors()) clouds.render(rt, camera); });
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) toast.classList.remove('on'); }
    frames++; fpsT += rawDt;
    dbg.update(rawDt, fps);
    editor.update(rawDt);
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
