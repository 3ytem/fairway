import { clothDetail } from './clothTextures.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// The traveler: Blender-built skinned mesh (public/models/traveler.glb) with authored clips, driven by
//  1. a locomotion base layer (idle / walk / run / wade / swim / air) synced to ground speed,
//  2. one-shot reactions that flow out of the previous motion (catching footing after a running jump,
//     skidding to a stop, absorbing a drop),
//  3. procedural layers: spring-driven lean from acceleration and turning, landing compression,
//     head look toward where the player looks, breathing that deepens after running, foot IK on slopes,
//  4. spring bones: scarf tail, lantern, coat tail.
const CLIP_SPEED = { walk: 1.5, run: 4.6, wade: 1.15 };
const BASE = ['idle', 'walk', 'run', 'wade', 'swim', 'swim_idle', 'fall', 'jump', 'jump_run', 'climb', 'climb_top'];
const ONESHOT = ['land', 'land_run', 'run_stop'];
const V3 = THREE.Vector3, Q = THREE.Quaternion;
// cloak dyes (sRGB) and which material each cloak's cloth uses
export const DYES = { undyed: null, crimson: '#8a2a1e', ember: '#b5552a', ochre: '#b78a42', forest: '#2f5a34', teal: '#2c5f63', indigo: '#2e3a6e', plum: '#5a2e4f', ash: '#6b6a66', midnight: '#1d2230', snow: '#e6e1d6' };
const CLOAK_MAT = { capelet: 'M_Cape', cloak: 'M_CloakRed', mantle: 'M_CloakOchre', grand: 'M_CloakGrand' };
const world_y = (ctl, p) => ctl.pos.y; // feet are measured against the root's ground height
const _q = new Q(), _q2 = new Q(), _v = new V3(), _v2 = new V3(), _v3 = new V3();

class Spring { // critically-damped-ish 1D spring with overshoot control
  constructor(k = 60, d = 11) { this.k = k; this.d = d; this.x = 0; this.v = 0; }
  step(target, dt) { const a = (target - this.x) * this.k - this.v * this.d; this.v += a * dt; this.x += this.v * dt; return this.x; }
}

export class Character {
  async load(url, opts = {}) {
    this.cloakKey = opts.cloakKey || 'fairway.cloak';
    const gltf = await new GLTFLoader().loadAsync(url);
    this.root = new THREE.Group();
    this.model = gltf.scene;
    this.root.add(this.model);
    this.bones = {};
    this.model.traverse((o) => {
      if (o.isBone) this.bones[o.name.replace(/\./g, '')] = o;   // three strips dots from node names
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
        o.material = this.upgradeMaterial(o.material);
      }
    });
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    for (const clip of gltf.animations) {
      const a = this.mixer.clipAction(clip);
      a.enabled = true; a.setEffectiveWeight(0); a.play();
      if (['jump', 'jump_run', 'climb_top', ...ONESHOT].includes(clip.name)) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; }
      this.actions[clip.name] = a;
    }
    this.w = Object.fromEntries(BASE.map((n) => [n, n === 'idle' ? 1 : 0]));
    this.one = null;                 // active one-shot {name, t, dur, k}
    this.airClip = 'jump';
    this.lean = { pitch: new Spring(55, 10), roll: new Spring(55, 10), drop: new Spring(140, 16) };
    this.look = { yaw: 0, pitch: 0 };
    this.fatigue = 0; this.breathT = 0;
    this.prevVel = new V3(); this.acc = new V3();
    this.speedHist = 0;
    this.footState = { L: false, R: false };
    this.onFoot = null; this.onStroke = null;
    this.springs = this.makeSprings();
    this.handIK = { L: null, R: null };   // {p: world target, w: 0..1, pole: world point the elbow aims at, q: world hand rotation}
    this.drive = null;                    // an outside driver (the ladder): {hips, rot, feet: {L: {p, w, q}}, ...}, applied after the clips
    // cloaks: separate skinned meshes on the same skeleton (blender/traveler.py CLOAKS); one is worn at a time
    this.cloakMeshes = {};
    for (const k of ['capelet', 'cloak', 'mantle', 'grand']) { const o = this.model.getObjectByName(`Cloak_${k}`); if (o) this.cloakMeshes[k] = o; }
    this.cloaks = [...Object.keys(this.cloakMeshes), 'none'];
    // the hat (comes off when a hood goes up) and the hoods, down on the back or up over the head
    this.hat = this.model.getObjectByName('Hat');
    this.robeHood = this.model.getObjectByName('HoodRobe');
    this.hoods = {};
    for (const k of ['cloak', 'grand']) { const d = this.model.getObjectByName(`HoodDown_${k}`), u = this.model.getObjectByName(`HoodUp_${k}`); if (d && u) this.hoods[k] = { d, u }; }
    this.hood = localStorage.getItem('fairway.hood') === '1';
    this.hoodAnim = null; this.headHidden = false;
    this.dyes = JSON.parse(localStorage.getItem('fairway.dyes') || '{}');
    this.setCloak(localStorage.getItem(this.cloakKey) || opts.cloak || 'capelet');
    for (const k of Object.keys(this.cloakMeshes)) if (this.dyes[k]) this.setDye(this.dyes[k], k);
    // the coat skirt's front panels: rest direction in the hips' frame, length
    this.skirtF = {};
    for (const s of ['L', 'R']) {
      const b = this.bone(`skirt_F.${s}`); if (!b) continue;
      const hips = this.bone('hips');
      const h = b.getWorldPosition(new V3()), tipLocal = new V3(0, 1, 0).applyQuaternion(b.getWorldQuaternion(new Q()));
      this.skirtF[s] = { b, restDirHips: tipLocal.applyQuaternion(hips.getWorldQuaternion(new Q()).invert()), len: 0.5, dir: null, vel: new V3() };
    }
    this.skirtPlanes = [];                // obstacles the skirt must stay in front of: {p: world point, n: world normal toward us}
    // rest orientations (the root is still at the origin, unrotated): lets drivers ask for "the foot flat and
    // pointing forward" or "the palm facing that way, fingers this way" in world terms
    this.model.updateMatrixWorld(true);
    this.restQ = {}; this.handAxes = {};
    for (const n of ['foot.L', 'foot.R', 'hand.L', 'hand.R']) this.restQ[n] = this.bone(n).getWorldQuaternion(new Q());
    for (const [s, sx] of [['L', 1], ['R', -1]]) {
      // the glove: fingers run along the bone's +Y; the palm faces the leg (-x for the left hand)
      const D = new V3(0, 1, 0);
      const N = new V3(-sx, 0, 0).applyQuaternion(this.restQ[`hand.${s}`].clone().invert()); N.addScaledVector(D, -N.dot(D)).normalize();
      this.handAxes[s] = { D, N };
    }
    this.legLen = {};
    for (const s of ['L', 'R']) {
      const t = this.bone(`thigh.${s}`), sh = this.bone(`shin.${s}`);
      this.legLen[s] = [sh.position.length(), this.bone(`foot.${s}`).position.length()];
    }
    return this;
  }

  bone(n) { return this.bones[n.replace(/\./g, '')]; }
  // fade a material (the hat, when the camera looks past it); 1 = solid
  fadeMaterial(name, a) {
    for (const m of this.matsByName?.[name] || []) {
      const t = a < 0.99;
      if (m.transparent !== t) { m.transparent = t; m.depthWrite = !t; m.needsUpdate = true; }
      m.opacity = a;
    }
  }
  // dye a cloak (the worn one by default); 'undyed' brings its own colour back
  setDye(dye, cloak = this.cloak) {
    const mat = CLOAK_MAT[cloak]; if (!mat) return;
    for (const m of this.matsByName?.[mat] || []) {
      m.userData.orig ||= m.color.clone();
      if (dye === 'undyed' || !DYES[dye]) m.color.copy(m.userData.orig);
      else m.color.setStyle(DYES[dye]);
    }
    this.dyes[cloak] = dye; localStorage.setItem('fairway.dyes', JSON.stringify(this.dyes));
  }
  setCloak(name) {
    if (!this.cloaks.includes(name)) name = this.cloaks[0];
    this.cloak = name; localStorage.setItem(this.cloakKey || 'fairway.cloak', name);
    for (const [k, o] of Object.entries(this.cloakMeshes)) o.visible = k === name;
    this.showHood();
    this.runes?.refresh();
    this.wardrobe?.apply();
  }
  get hasHood() { return !!this.hoods[this.cloak]; }
  // the hood's state shown: up or down on the worn cloak (none on the others), the hat off while it is up
  showHood(up = this.hood && this.hasHood) {
    for (const [k, h] of Object.entries(this.hoods)) { h.d.visible = k === this.cloak && !up; h.u.visible = k === this.cloak && up && !this.headHidden; h.u.scale.setScalar(1); }
    if (this.hat) this.hat.visible = !up && !this.headHidden;
    if (this.robeHood) this.robeHood.visible = !up && !this.headHidden;
    this.mask?.setHidden?.(this.headHidden);
  }
  // H: the hand goes up behind the head, takes the hood and draws it up over (the hat comes off), or pushes it back
  toggleHood() {
    if (!this.hasHood || this.hoodAnim) return false;
    this.hoodAnim = { t: 0, up: !this.hood, swapped: false };
    return true;
  }
  // first-person (the map): the head and whatever is on it go
  hideHead(on) { if (on !== this.headHidden) { this.headHidden = on; this.showHood(); } }
  // the coat skirt's front panels follow the thighs (fully when the knee comes forward, so the cloth lies over
  // it; partly when the leg swings back), lag a little, and are pushed back out of any obstacle plane
  updateSkirt(dt) {
    const hipsQ = this.bone('hips').getWorldQuaternion(new Q());
    for (const s of ['L', 'R']) {
      const S = this.skirtF[s]; if (!S) continue;
      const th = this.bone(`thigh.${s}`), sh = this.bone(`shin.${s}`);
      th.updateMatrixWorld(true);
      const hip = th.getWorldPosition(new V3()), knee = sh.getWorldPosition(new V3());
      const thighDir = knee.sub(hip).normalize();
      const rest = S.restDirHips.clone().applyQuaternion(hipsQ);
      // forward of the rest line = knee lifting: follow it fully (plus a touch in front); behind: follow less
      const fwd = new V3(0, 0, 1).applyQuaternion(this.root.getWorldQuaternion(new Q()));
      const ahead = thighDir.dot(fwd) - rest.dot(fwd);
      const follow = ahead > 0 ? 0.95 : 0.4;
      let want = rest.clone().lerp(thighDir, follow).normalize();
      if (ahead > 0) want.addScaledVector(fwd, 0.08).normalize();
      // a little lag so it swings
      if (!S.dir) S.dir = want.clone();
      const acc = want.clone().sub(S.dir).multiplyScalar(260).addScaledVector(S.vel, -24);
      S.vel.addScaledVector(acc, Math.min(dt, 1 / 30)); S.dir.addScaledVector(S.vel, Math.min(dt, 1 / 30)).normalize();
      // obstacles: keep the hem (and its middle) on our side of each plane
      const head = S.b.getWorldPosition(new V3());
      for (const P of this.skirtPlanes) {
        for (const f of [1.0, 0.6]) {
          const tip = head.clone().addScaledVector(S.dir, S.len * f);
          const d = tip.clone().sub(P.p).dot(P.n) - 0.03;
          if (d < 0) { tip.addScaledVector(P.n, -d); S.dir.copy(tip.sub(head).normalize()); S.vel.multiplyScalar(0.5); }
        }
      }
      // aim the bone (its +Y) along dir
      const cur = new V3(0, 1, 0).applyQuaternion(S.b.getWorldQuaternion(new Q()));
      _q.setFromUnitVectors(cur, S.dir);
      const ang = 2 * Math.acos(Math.min(1, Math.abs(_q.w)));
      if (ang > 1e-4) this.rotWorld(`skirt_F.${s}`, new V3(_q.x, _q.y, _q.z).normalize().multiplyScalar(Math.sign(_q.w) || 1), ang);
    }
  }

  upgradeMaterial(m) {
    const name = m.name || '';
    const cloth = { M_Coat: 'wool', M_Cape: 'wool', M_Scarf: 'knit', M_Trousers: 'wool', M_Felt: 'felt', M_Canvas: 'canvas', M_Blanket: 'knit' };
    const leather = ['M_Leather', 'M_LeatherDk', 'M_Sole'];
    const nm = new THREE.MeshStandardMaterial({ name, color: m.color.clone(), roughness: m.roughness ?? 0.8, metalness: m.metalness ?? 0, vertexColors: true, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide });
    if (cloth[name]) { const t = clothDetail(cloth[name]); nm.normalMap = t.normal; nm.normalScale.set(0.6, 0.6); nm.roughnessMap = t.rough; nm.roughness = 1; }
    if (leather.includes(name)) { const t = clothDetail('leather'); nm.normalMap = t.normal; nm.normalScale.set(0.45, 0.45); nm.roughnessMap = t.rough; nm.roughness = 0.95; }
    if (name === 'M_EyeGlow') { nm.emissive = new THREE.Color(1.0, 0.9, 0.68); nm.emissiveIntensity = 3.0; nm.toneMapped = false; this.eyeMat = nm; }
    if (name === 'M_RobeBand' || name === 'M_Scarf') nm.roughness = 0.6;
    if (name === 'M_MaskGold') { nm.metalness = 1; nm.roughness = 0.28; }
    if (name === 'M_MaskGem') { nm.emissive = new THREE.Color(0.35, 0.85, 1.0); nm.emissiveIntensity = 2.2; nm.roughness = 0.1; this.maskGemMat = nm; }
    if (name === 'M_MaskGlyph') { nm.emissive = new THREE.Color(1.0, 0.72, 0.36); nm.emissiveIntensity = 1.2; this.maskGlyphMat = nm; }
    if (name === 'M_Skin') nm.roughness = 0.62;
    if (name === 'M_Brass') { nm.metalness = 1; nm.roughness = 0.38; }
    if (name === 'M_Glass') { nm.emissive = new THREE.Color(1.0, 0.80, 0.52); nm.emissiveIntensity = 0.45; nm.roughness = 0.1; this.lanternMat = nm; }
    if (name === 'M_Eye') nm.roughness = 0.12;
    this.onMaterial?.(nm);
    ((this.matsByName ||= {})[name] ||= []).push(nm);
    return nm;
  }

  makeSprings() {
    const s = [];
    const add = (name, stiff, damp, len, opts = {}) => {
      const b = this.bone(name); if (!b) return;
      s.push({ b, stiff, damp, tip: null, vel: new V3(), len, ...opts });
    };
    add('scarf_1', 60, 6, 0.14, {});
    add('scarf_2', 28, 4.0, 0.18, { behindPack: true });
    add('scarf_3', 18, 3.2, 0.17, { behindPack: true });
    add('scarf_4', 12, 2.6, 0.2, { behindPack: true });
    add('scarf_5', 8, 2.1, 0.22, { behindPack: true });
    add('scarf_6', 6, 1.9, 0.24, { behindPack: true });
    add('lantern', 22, 2.2, 0.12, {});
    add('skirt_B', 70, 9, 0.5, { limit: 0.55 });
    // the cloak: a chain down the back and a panel at each side, kept out of the legs and the body
    add('cloak_1', 42, 6, 0.28, { collide: true, back: true, limit: 0.9 });
    add('cloak_2', 24, 3.6, 0.28, { collide: true, back: true, limit: 1.0 });
    add('cloak_S.L', 34, 4.5, 0.55, { collide: true, limit: 0.8 });
    add('cloak_S.R', 34, 4.5, 0.55, { collide: true, limit: 0.8 });
    return s;
  }

  playOne(name, k = 1, dur) {
    const a = this.actions[name]; if (!a) return;
    a.reset(); a.play();
    this.one = { name, t: 0, dur: dur ?? a.getClip().duration, k: Math.min(1, k), fin: name === 'run_stop' ? 0.22 : 0.16 };
  }

  // ctl: Controller, ctx: { dt, world, camYaw, camPitch, wind }
  update(dt, ctl, ctx) {
    const sp = ctl.speed;
    const air = !ctl.grounded && !ctl.swimming;
    const wade = !ctl.swimming && ctl.wadeDepth > 0.35;
    const ev = ctl.events;

    // ---------------------------------------------------------- reactions to events
    if (ev.includes('jump')) {
      this.airClip = sp > 2.8 ? 'jump_run' : 'jump';
      const a = this.actions[this.airClip]; a.reset(); a.play();
      if (this.one) this.one = null;
    }
    if (ev.includes('land')) {
      const k = ctl.landImpact;
      if (sp > 2.6) {
        this.playOne('land_run', 0.55 + 0.6 * k);
        // (the run keeps its stride: setting its phase here made the legs jump)
      } else this.playOne('land', 0.35 + 0.9 * k);
      this.lean.drop.v -= 1.2 + 3.5 * k;            // compress through the knees
      this.lean.pitch.v += 1.5 * k * (0.5 + sp / 5); // body pitches forward with the momentum
    }
    // skid to a stop when a run is released
    this.speedHist += (sp - this.speedHist) * (1 - Math.exp(-dt * 6));
    if (ctl.grounded && !wade && !ctl.swimming && this.speedHist > 3.6 && ctl.wantMag < 0.1 && (!this.one || this.one.name !== 'run_stop')) {
      this.playOne('run_stop', Math.min(1, (this.speedHist - 2.5) / 2));
    }
    if (this.one && this.one.name === 'run_stop' && ctl.wantMag > 0.3) this.one.t = Math.max(this.one.t, this.one.dur - 0.18); // moving again cancels the stop

    // ---------------------------------------------------------- base layer targets
    const T = Object.fromEntries(BASE.map((n) => [n, 0]));
    if (ctx.force && this.actions[ctx.force]) { T[ctx.force] = 1; this.one = null; }
    else if (ctl.swimming) { const k = THREE.MathUtils.smoothstep(sp, 0.25, 1.0); T.swim = k; T.swim_idle = 1 - k; }
    else if (air) {
      const held = this.airClip === 'jump_run' ? 0.7 : 0.45;
      if (ctl.vel.y > -2.5 && ctl.airT < held) T[this.airClip] = 1; else T.fall = 1;
    } else if (wade && sp > 0.2) T.wade = 1;
    else {
      const wk = THREE.MathUtils.smoothstep(sp, 0.08, 0.9);
      const rk = THREE.MathUtils.smoothstep(sp, 2.3, 4.3);
      T.idle = 1 - wk; T.walk = wk * (1 - rk); T.run = wk * rk;
    }
    const rate = air ? 11 : 8;
    for (const n of BASE) this.w[n] += (T[n] - this.w[n]) * (1 - Math.exp(-dt * rate));

    // one-shot envelope
    let oneW = 0;
    if (this.one) {
      const o = this.one; o.t += dt;
      const fin = THREE.MathUtils.smoothstep(o.t, 0, o.fin), fout = 1 - THREE.MathUtils.smoothstep(o.t, o.dur * 0.5, o.dur);
      oneW = Math.max(0, fin * fout * o.k);
      if (air || ctl.swimming) oneW = 0;
      if (o.t >= o.dur || (air && o.t > 0.1)) this.one = null;
    }
    let tot = 0; for (const n of BASE) tot += this.w[n];
    for (const n of BASE) { const a = this.actions[n]; if (a) a.setEffectiveWeight((this.w[n] / Math.max(tot, 1e-4)) * (1 - oneW)); }
    for (const n of ONESHOT) { const a = this.actions[n]; if (a) a.setEffectiveWeight(this.one && this.one.name === n ? oneW : 0); }

    // locomotion playback synced to ground speed; walk and run share one phase
    const spd = Math.max(sp, 0.25);
    for (const n of ['walk', 'run', 'wade']) { const a = this.actions[n]; if (a) a.timeScale = spd / CLIP_SPEED[n]; }
    const lead = this.w.run > this.w.walk ? 'run' : 'walk', other = lead === 'run' ? 'walk' : 'run';
    const la = this.actions[lead], oa = this.actions[other];
    if (la && oa) oa.time = (la.time / la.getClip().duration) * oa.getClip().duration;
    const sw = this.actions.swim;
    if (sw) {
      sw.timeScale = ctl.swimming ? THREE.MathUtils.lerp(0.55, 1.25, Math.min(1, sp / 2.2)) : 1;
      const ph = (sw.time / sw.getClip().duration) % 1;
      if (ctl.swimming && this._swPh !== undefined && this._swPh < 0.5 && ph >= 0.5) this.onStroke?.();
      this._swPh = ph;
    }

    // a forced clip can be scrubbed by the caller (e.g. climbing over the rail follows the root path)
    if (ctx.force && ctx.forceTime !== undefined && this.actions[ctx.force]) { const a = this.actions[ctx.force]; a.paused = false; a.timeScale = 0; a.time = ctx.forceTime; }
    this.mixer.update(dt);

    // ---------------------------------------------------------- root transform
    this.root.position.copy(ctl.pos);
    this.root.rotation.set(0, ctl.yaw, 0);
    this.root.updateMatrixWorld(true);

    // ---------------------------------------------------------- procedural layers
    // acceleration in the body frame (smoothed): forward -> lean in, sideways (turning) -> bank
    _v.copy(ctl.vel).sub(this.prevVel).divideScalar(Math.max(dt, 1e-4)); _v.y = 0;
    this.prevVel.copy(ctl.vel);
    this.acc.lerp(_v, 1 - Math.exp(-dt * 10));
    const fwd = _v2.set(Math.sin(ctl.yaw), 0, Math.cos(ctl.yaw));
    const right = _v3.set(Math.cos(ctl.yaw), 0, -Math.sin(ctl.yaw));
    const aF = this.acc.dot(fwd), aR = this.acc.dot(right);
    const ground = ctl.grounded && !ctl.swimming;
    // (upright, like a traveller in Journey: speed barely tips him; a hard start or stop does)
    const pitchT = ground ? THREE.MathUtils.clamp(aF * 0.024 + sp * 0.006, -0.22, 0.18) : air ? 0.04 : 0;
    const rollT = ground ? THREE.MathUtils.clamp(-aR * 0.034, -0.26, 0.26) : 0;     // bank into turns
    const pitch = this.lean.pitch.step(pitchT, dt);
    const roll = this.lean.roll.step(rollT, dt);
    const drop = this.lean.drop.step(0, dt);
    const fwdW = fwd.clone();
    // note: the character faces +Z; its right-hand side is -X in model space. Lean forward = rotate about the
    // left->right axis so the head goes toward +fwd.
    const leanAxis = new V3().crossVectors(new V3(0, 1, 0), fwdW).normalize(); // points to the character's left... sign handled below
    this.rotWorld('hips', leanAxis, pitch * 0.35);
    this.rotWorld('spine', leanAxis, pitch * 0.4);
    this.rotWorld('chest', leanAxis, pitch * 0.25);
    this.rotWorld('spine', fwdW, roll * 0.5);
    this.rotWorld('chest', fwdW, roll * 0.4);
    if (Math.abs(drop) > 1e-4) this.moveWorld('hips', new V3(0, THREE.MathUtils.clamp(drop * 0.25, -0.22, 0.05), 0));

    // breathing: deeper after running, settles over ~10 s
    this.fatigue = THREE.MathUtils.clamp(this.fatigue + dt * (sp > 3.5 ? 0.09 : -0.05), 0, 1);
    this.breathT += dt * (0.32 + 0.35 * this.fatigue);
    const br = Math.sin(this.breathT * Math.PI * 2) * (0.012 + 0.035 * this.fatigue) * (1 - Math.min(1, sp / 3));
    this.rotWorld('chest', leanAxis, br);

    // head looks where the camera looks (strongest when standing)
    if (ctx.camYaw !== undefined && this.lookEnabled !== false) {
      const camFwdYaw = ctx.camYaw + Math.PI;  // camera looks opposite its offset direction
      let rel = Math.atan2(Math.sin(camFwdYaw - ctl.yaw), Math.cos(camFwdYaw - ctl.yaw));
      const wLook = ctl.swimming || air ? 0 : THREE.MathUtils.lerp(1, 0.25, Math.min(1, sp / 4));
      const yawT = THREE.MathUtils.clamp(rel, -1.0, 1.0) * wLook * (1 - THREE.MathUtils.smoothstep(Math.abs(rel), 1.7, 2.6));
      const pitchLook = THREE.MathUtils.clamp((ctx.camPitch ?? 0) * 0.6 - 0.05, -0.35, 0.4) * wLook;
      this.look.yaw += (yawT - this.look.yaw) * (1 - Math.exp(-dt * 3));
      this.look.pitch += (pitchLook - this.look.pitch) * (1 - Math.exp(-dt * 3));
      const up = new V3(0, 1, 0);
      this.rotWorld('chest', up, this.look.yaw * 0.2);
      this.rotWorld('neck', up, this.look.yaw * 0.35);
      this.rotWorld('head', up, this.look.yaw * 0.45);
      const side = new V3().crossVectors(up, new V3(Math.sin(ctl.yaw + this.look.yaw), 0, Math.cos(ctl.yaw + this.look.yaw))).normalize();
      this.rotWorld('neck', side, this.look.pitch * 0.4);
      this.rotWorld('head', side, this.look.pitch * 0.6);
    }

    // smooth every change of pose: the clips' blend, a one-shot cutting in, a procedural layer switching - each bone
    // eases toward its new rotation (a ~50 ms time constant), before the IK layers, so hands and feet still land
    // exactly where IK puts them
    this.smoothPose(dt, ctx.force ? 40 : 20);
    if (this.drive) this.applyDrive(this.drive);
    if ((ctl.crouchK || 0) > 0.01 && !ctx.force) this.crouch(ctl.crouchK, sp);

    // foot IK: plant feet on slopes and steps
    if (!ctx.force && ctx.world && this.ikEnabled !== false && (ground || ctl.wadeDepth > 0)) this.footIK(ctl, ctx.world, sp, dt);

    // the hood going up or down: the right hand reaches up behind the head, takes it, draws it over (or back)
    if (this.hoodAnim) {
      const A = this.hoodAnim; A.t += dt;
      const sm = THREE.MathUtils.smoothstep, k = sm(A.t, 0, 0.32) * (1 - sm(A.t, 0.55, 0.85));
      const pull = sm(A.t, 0.3, 0.52);
      const back = A.up ? [-0.06, 1.8, -0.15] : [-0.05, 1.86, -0.02], over = A.up ? [-0.05, 1.86, -0.0] : [-0.06, 1.78, -0.17];
      this.handIK.R = { local: back.map((v, i) => v + (over[i] - v) * pull), w: k, poleLocal: [-0.6, 1.4, -0.4] };
      if (!A.swapped && A.t > 0.38) { A.swapped = true; this.hood = A.up; localStorage.setItem('fairway.hood', A.up ? '1' : '0'); this.showHood(); }
      // the hood settles onto the head as it comes up (a quick ease rather than a pop)
      const h = this.hoods[this.cloak];
      if (h && A.swapped && A.up) h.u.scale.setScalar(0.9 + 0.1 * sm(A.t, 0.38, 0.6));
      if (A.t > 0.85) { this.hoodAnim = null; this.handIK.R = null; this.showHood(); }
    }
    // hands onto things (the wheel, the rail posts, the map) with arm IK
    this.root.updateMatrixWorld(true);
    for (const s of ['L', 'R']) {
      const h = this.handIK[s]; if (!h || !(h.w > 0.001)) continue;
      const p = h.local ? this.local(...h.local) : h.p, pole = h.poleLocal ? this.local(...h.poleLocal) : h.pole;
      this.solveArm(s, p, pole, h.w);
      if (h.q) this.setWorldQuat(`hand.${s}`, h.q, h.qw ?? h.w);
    }
    this.afterIK?.();          // e.g. the sword turns the hand so the blade points along the cut
    // fingers (the wanderer has finger and thumb bones): relaxed and a little curled; closed round whatever the hand
    // is holding (a weapon, the reins, a rung, the map's rods)
    this.grip ||= { L: 0.2, R: 0.2 };
    for (const s of ['L', 'R']) {
      const f = this.bone(`fingers.${s}`); if (!f) continue;
      const want = this.holding?.[s] ? 1.0 : (this.handIK[s]?.w ?? 0) > 0.3 ? 0.85 : 0.2;
      this.grip[s] += (want - this.grip[s]) * Math.min(1, dt * 10);
      f.rotation.set(this.grip[s] * 1.3, 0, 0);
      const th = this.bone(`thumb.${s}`); if (th) th.rotation.set(this.grip[s] * 0.7, 0, 0);
    }

    this.updateSkirt(dt);
    this.updateSprings(dt, ctl, ctx.wind);
    this._world = ctx.world;
    if (!ctx.force) this.detectFootsteps(ctl);
    if (this.maskGemMat) { const t = performance.now() * 0.001, mg = this.magicGlow || 0; this.maskGemMat.emissiveIntensity = 1.6 + 0.6 * Math.sin(t * 1.7) + 4 * mg; if (this.maskGlyphMat) this.maskGlyphMat.emissiveIntensity = 0.6 + 0.4 * Math.sin(t * 1.1 + 1) + 3 * mg; }
    if (this.lanternMat) { const t = performance.now(); this.lanternMat.emissiveIntensity = (0.38 + 0.06 * Math.sin(t * 0.013) * Math.sin(t * 0.0071)) * (this.lampK ?? 1); }
  }

  // crouch: hips down, knees folded with the leg IK so the feet stay where the clip puts them, the back bent
  // forward, the head up to look ahead, the arms brought in front for balance
  crouch(k, sp) {
    const d = 0.38 * k;
    const fq = {}, ap = {};
    for (const s of ['L', 'R']) { const f = this.bone(`foot.${s}`); fq[s] = f.getWorldQuaternion(new Q()); ap[s] = f.getWorldPosition(new V3()); }
    const fwd = new V3(0, 0, 1).applyQuaternion(this.root.getWorldQuaternion(new Q()));
    const left = new V3().crossVectors(new V3(0, 1, 0), fwd).normalize();
    this.moveWorld('hips', new V3(0, -d, 0).addScaledVector(fwd, -0.05 * k));
    this.rotWorld('spine', left, 0.32 * k + 0.04 * Math.min(1, sp));
    this.rotWorld('chest', left, 0.16 * k);
    this.rotWorld('neck', left, -0.22 * k);
    this.rotWorld('head', left, -0.18 * k);
    for (const s of ['L', 'R']) this.rotWorld(`upper_arm.${s}`, left, 0.35 * k);
    for (const s of ['L', 'R']) {
      const a = new V3(); this.bone(`foot.${s}`).getWorldPosition(a);
      // knees out a little as they fold
      this.solveLeg(s, ap[s].clone().sub(a).addScaledVector(left, (s === 'L' ? 0.05 : -0.05) * k));
      this.setWorldQuat(`foot.${s}`, fq[s], 1);
    }
  }
  // driver layer: move the hips, turn bones, then put the feet where the driver wants them (ankle target +
  // world foot rotation), all blended by weight
  applyDrive(d) {
    if (d.hips) this.moveWorld('hips', d.hips);
    if (d.rot) for (const [n, ax, a] of d.rot) this.rotWorld(n, ax, a);
    if (d.feet) for (const s of ['L', 'R']) {
      const f = d.feet[s]; if (!f || !(f.w > 0.001)) continue;
      const a = new V3(); this.bone(`foot.${s}`).getWorldPosition(a);
      this.solveLeg(s, f.p.clone().sub(a).multiplyScalar(f.w));
      const q = f.q || (f.pitch !== undefined ? this.footFlatQ(s, f.pitch) : null);
      if (q) this.setWorldQuat(`foot.${s}`, q, f.w);
    }
  }
  // the world rotation of a foot standing flat, pointing the way the body faces, pitched toe-down by `pitch`
  footFlatQ(s, pitch = 0) {
    const q = this.root.getWorldQuaternion(new Q()).multiply(this.restQ[`foot.${s}`]);
    if (pitch) { const left = new V3(1, 0, 0).applyQuaternion(this.root.getWorldQuaternion(new Q())); q.premultiply(new Q().setFromAxisAngle(left, pitch)); }
    return q;
  }
  // the world rotation that points hand s's fingers along D and turns its palm toward N (world unit vectors)
  handQ(s, D, N) {
    const A = this.handAxes[s];
    const m0 = new THREE.Matrix4().makeBasis(A.D, A.N, new V3().crossVectors(A.D, A.N));
    const n = N.clone().addScaledVector(D, -N.dot(D)).normalize();
    const m1 = new THREE.Matrix4().makeBasis(D, n, new V3().crossVectors(D, n));
    return new Q().setFromRotationMatrix(m1.multiply(m0.transpose()));
  }
  // where the wrist goes so that a hand with fingers D and palm N closes round point g
  wristFor(g, D, N) { return g.clone().addScaledVector(D, -0.088).addScaledVector(N, -0.032); }
  setWorldQuat(name, q, w = 1) {
    const b = this.bone(name); if (!b || !(w > 0.001)) return;
    b.updateMatrixWorld(true);
    const cur = b.getWorldQuaternion(new Q()), pq = b.parent.getWorldQuaternion(new Q());
    if (cur.dot(q) < 0) cur.set(-cur.x, -cur.y, -cur.z, -cur.w);
    cur.slerp(q, Math.min(1, w));
    b.quaternion.copy(pq.invert().multiply(cur));
    b.updateMatrixWorld(true);
  }

  rotWorld(name, axisW, angle) {
    const b = this.bone(name); if (!b || Math.abs(angle) < 1e-5) return;
    b.updateMatrixWorld(true);
    b.getWorldQuaternion(_q2);
    _q.setFromAxisAngle(axisW, angle);
    const pq = new Q(); b.parent.getWorldQuaternion(pq);
    b.quaternion.copy(pq.invert().multiply(_q).multiply(_q2));
    b.updateMatrixWorld(true);
  }
  moveWorld(name, dW) {
    const b = this.bone(name); if (!b) return;
    const pm = new THREE.Matrix4().copy(b.parent.matrixWorld).invert();
    const p = new V3(); b.getWorldPosition(p); p.add(dW).applyMatrix4(pm);
    b.position.copy(p); b.updateMatrixWorld(true);
  }

  smoothPose(dt, rate) {
    const k = 1 - Math.exp(-dt * rate);
    if (!this._sp || this._spReset) { this._sp = new Map(); this._spReset = false; }
    for (const b of Object.values(this.bones)) {
      if (/^(scarf|cloak|lantern|skirt)/.test(b.name)) continue;       // (springs: they move on their own)
      let st = this._sp.get(b);
      if (!st) { this._sp.set(b, { q: b.quaternion.clone(), p: b.position.clone() }); continue; }
      if (st.q.dot(b.quaternion) < 0) st.q.set(-st.q.x, -st.q.y, -st.q.z, -st.q.w);
      st.q.slerp(b.quaternion, k); b.quaternion.copy(st.q);
      if (b.name === 'hips') { st.p.lerp(b.position, k); b.position.copy(st.p); }
    }
  }
  footIK(ctl, world, sp, dt) {
    const k = ctl.grounded ? THREE.MathUtils.lerp(1, 0.45, Math.min(1, sp / 4.5)) : 0.5;
    const res = {};
    for (const s of ['L', 'R']) {
      const foot = this.bone(`foot.${s}`), toe = this.bone(`toe.${s}`);
      const a = new V3(); foot.getWorldPosition(a);
      const t = new V3(); (toe || foot).getWorldPosition(t);
      const mid = a.clone().lerp(t, 0.5);                 // the middle of the sole: the heel and the toe both on the ground
      const lift = a.y - ctl.pos.y;                       // how high the clip holds the ankle
      const g = world.groundHeight(mid.x, mid.z);
      const plant = 1 - THREE.MathUtils.smoothstep(lift, 0.1, 0.22);
      res[s] = { a, mid, dy: THREE.MathUtils.clamp(g - ctl.pos.y, -0.35, 0.35) * k * plant, lift, plant };
    }
    // lower the hips so the lower foot can reach; keep the body from floating on slopes
    const hipDrop = THREE.MathUtils.clamp(Math.min(res.L.dy, res.R.dy, 0), -0.4, 0);
    this.ikHip = (this.ikHip ?? 0) + (hipDrop - (this.ikHip ?? 0)) * (1 - Math.exp(-dt * 12));
    if (Math.abs(this.ikHip) > 1e-4) this.moveWorld('hips', new V3(0, this.ikHip, 0));
    this.ikLeg = this.ikLeg || { L: 0, R: 0 };
    for (const s of ['L', 'R']) {
      const want = res[s].dy - this.ikHip;
      this.ikLeg[s] += (want - this.ikLeg[s]) * (1 - Math.exp(-dt * 16));
      if (Math.abs(this.ikLeg[s]) < 0.002) continue;    // (a threshold of 2 cm used to make the foot pop on and off)
      this.solveLeg(s, new V3(0, THREE.MathUtils.clamp(this.ikLeg[s], -0.25, 0.4), 0));
    }
    // tilt the feet to the ground slope
    // (each foot to the slope under it, only as much as it is planted - a swinging foot keeps its own angle)
    if (ctl.grounded) for (const s of ['L', 'R']) {
      const n = world.groundNormal(res[s].mid.x, res[s].mid.z, new V3());
      _q.setFromUnitVectors(new V3(0, 1, 0), n);
      const ang = 2 * Math.acos(Math.min(1, Math.abs(_q.w)));
      if (ang > 0.01) { const ax = new V3(_q.x, _q.y, _q.z).normalize(); this.rotWorld(`foot.${s}`, ax, ang * 0.7 * k * res[s].plant); }
    }
  }

  // Analytic two-bone IK: put the end of upper->lower->end at T, with the middle joint (knee, elbow) bending toward
  // the pole side of the root-to-target line. The joint's side is decided from the pole, never by trial, so a
  // limb that is nearly straight cannot fold the wrong way (knees backward, elbows inward).
  twoBone(upper, lower, end, T, pole) {
    const u = this.bone(upper), l = this.bone(lower), e = this.bone(end);
    if (!u || !l || !e) return;
    const R = new V3(), M = new V3(), E = new V3();
    u.getWorldPosition(R); l.getWorldPosition(M); e.getWorldPosition(E);
    const a = R.distanceTo(M), b = M.distanceTo(E);
    const dir = T.clone().sub(R); let d = dir.length(); if (d < 1e-5) return;
    dir.divideScalar(d);
    d = THREE.MathUtils.clamp(d, Math.abs(a - b) + 0.01, (a + b) * 0.999);
    // the bend side: the pole, made perpendicular to the root-target line
    const side = pole.clone().sub(R); side.addScaledVector(dir, -side.dot(dir));
    if (side.lengthSq() < 1e-8) { side.copy(M).sub(R); side.addScaledVector(dir, -side.dot(dir)); }
    if (side.lengthSq() < 1e-8) return;
    side.normalize();
    const along = (a * a - b * b + d * d) / (2 * d), up = Math.sqrt(Math.max(0, a * a - along * along));
    const Mw = R.clone().addScaledVector(dir, along).addScaledVector(side, up);     // where the joint goes
    const Tw = R.clone().addScaledVector(dir, d);
    // upper bone: aim root->joint at the new joint
    _q.setFromUnitVectors(M.clone().sub(R).normalize(), Mw.clone().sub(R).normalize());
    let ang = 2 * Math.acos(Math.min(1, Math.abs(_q.w)));
    if (ang > 1e-5) this.rotWorld(upper, new V3(_q.x, _q.y, _q.z).normalize().multiplyScalar(Math.sign(_q.w) || 1), ang);
    // lower bone: aim joint->end at the target
    l.getWorldPosition(M); e.getWorldPosition(E);
    _q.setFromUnitVectors(E.clone().sub(M).normalize(), Tw.clone().sub(M).normalize());
    ang = 2 * Math.acos(Math.min(1, Math.abs(_q.w)));
    if (ang > 1e-5) this.rotWorld(lower, new V3(_q.x, _q.y, _q.z).normalize().multiplyScalar(Math.sign(_q.w) || 1), ang);
  }

  // move the ankle of leg s by deltaW (world); the knee always bends forward (toward where he faces), a little out
  solveLeg(s, deltaW) {
    const ft = this.bone(`foot.${s}`); if (!ft) return;
    const A = ft.getWorldPosition(new V3()), H = this.bone(`thigh.${s}`).getWorldPosition(new V3());
    const pole = H.clone().add(this.local(s === 'L' ? 0.25 : -0.25, 0, 2).sub(this.local(0, 0, 0)));
    pole.y -= 0.3;
    this.twoBone(`thigh.${s}`, `shin.${s}`, `foot.${s}`, A.add(deltaW), pole);
  }

  // put the hand of arm s at world point target (blended by w), the elbow toward pole (default: down, back and out)
  solveArm(s, target, pole, w = 1) {
    const hd = this.bone(`hand.${s}`), ua = this.bone(`upper_arm.${s}`); if (!hd || !ua) return;
    const Hn = hd.getWorldPosition(new V3()), S0 = ua.getWorldPosition(new V3());
    const T = Hn.clone().lerp(target, THREE.MathUtils.clamp(w, 0, 1));
    if (!pole) { const o = this.local(0, 0, 0); pole = S0.clone().add(this.local(s === 'L' ? 0.6 : -0.6, -0.8, -0.5).sub(o)); }
    this.twoBone(`upper_arm.${s}`, `forearm.${s}`, `hand.${s}`, T, pole);
  }
  // a point in the character's own frame (x left, y up, z forward) -> world
  local(x, y, z) { return new V3(x, y, z).applyMatrix4(this.root.matrixWorld); }

  // keep a cloak bone's tip (and its middle) out of the legs (thigh and shin capsules), behind the body (for the
  // back chain), and in front of any obstacle plane (the ladder)
  cloakCollide(s, head) {
    if (!this._legCaps || this._capsFrame !== this._frame) {
      this._capsFrame = this._frame; this._legCaps = [];
      for (const L of ['L', 'R']) {
        const h = this.bone(`thigh.${L}`).getWorldPosition(new V3()), k = this.bone(`shin.${L}`).getWorldPosition(new V3()), a = this.bone(`foot.${L}`).getWorldPosition(new V3());
        this._legCaps.push([h, k, 0.12], [k, a, 0.1]);
      }
      this._hipsP = this.bone('hips').getWorldPosition(new V3());
      this._fwd = new V3(0, 0, 1).applyQuaternion(this.root.getWorldQuaternion(new Q()));
    }
    for (let it = 0; it < 2; it++) {
      for (const [a, b, r] of this._legCaps) {
        const ab = b.clone().sub(a), t = THREE.MathUtils.clamp(s.tip.clone().sub(a).dot(ab) / Math.max(ab.lengthSq(), 1e-6), 0, 1);
        const c = a.clone().addScaledVector(ab, t), d = s.tip.clone().sub(c), dl = d.length();
        if (dl < r) s.tip.copy(c).addScaledVector(dl > 1e-5 ? d.divideScalar(dl) : this._fwd.clone().negate(), r);
      }
      if (s.back) { const f = s.tip.clone().sub(this._hipsP).dot(this._fwd) + 0.12; if (f > 0) s.tip.addScaledVector(this._fwd, -f); }
      for (const P of this.skirtPlanes) { const d = s.tip.clone().sub(P.p).dot(P.n) - 0.03; if (d < 0) s.tip.addScaledVector(P.n, -d); }
      s.tip.sub(head).setLength(s.len).add(head);
    }
    s.vel.multiplyScalar(0.98);
  }
  // after a teleport (through a door): the spring tips start again from the pose, rather than flying after it
  resetSprings() { for (const s of this.springs) { s.tip = null; s.vel.set(0, 0, 0); } }

  updateSprings(dt, ctl, wind) {
    this._frame = (this._frame || 0) + 1;
    const tmpH = new V3(), tmpT = new V3(), q = new Q(), pq = new Q();
    const inv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    const sdt = Math.min(dt, 1 / 30);
    for (const s of this.springs) {
      const b = s.b;
      b.updateMatrixWorld(true);
      b.getWorldPosition(tmpH);
      const animTip = new V3(0, s.len, 0).applyMatrix4(b.matrixWorld);
      if (!s.tip) { s.tip = animTip.clone(); continue; }
      const f = animTip.clone().sub(s.tip).multiplyScalar(s.stiff);
      if (b.name.startsWith('scarf')) {
        // the scarf rides the air: the wind and the air of his own going, and a ripple running down its length
        // (stronger the faster he goes), so it streams and flutters instead of swinging like a rod
        const k = +b.name.slice(6), sp = Math.hypot(ctl.vel.x, ctl.vel.z), t = performance.now() * 0.001;
        if (wind) f.addScaledVector(wind, 1.0);
        f.x -= ctl.vel.x * 0.9; f.z -= ctl.vel.z * 0.9; f.y -= Math.min(0, ctl.vel.y) * 0.5;
        const side = new V3(Math.cos(ctl.yaw), 0, -Math.sin(ctl.yaw));
        const wave = Math.sin(t * (5 + sp * 0.9) - k * 1.15), wave2 = Math.sin(t * (3.1 + sp * 0.5) - k * 0.8 + 1.3);
        f.addScaledVector(side, wave * (0.8 + sp * 1.1) * k * 0.35);
        f.y += wave2 * (0.5 + sp * 0.7) * k * 0.25;
      }
      f.y -= b.name === 'lantern' ? 3 : 1.5;
      s.vel.addScaledVector(f, sdt);
      s.vel.multiplyScalar(Math.exp(-s.damp * sdt));
      s.tip.addScaledVector(s.vel, sdt);
      tmpT.copy(s.tip).sub(tmpH).setLength(s.len); s.tip.copy(tmpH).add(tmpT);
      // gliding on the cloak: the side panels swing out and up into wings (and stretch), the back streams behind
      const spread = this.cloakSpread || 0;
      if (spread > 0.001 && b.name.startsWith('cloak')) {
        const rq = this.root.getWorldQuaternion(new Q());
        const lw = new V3(1, 0, 0).applyQuaternion(rq), fw = new V3(0, 0, 1).applyQuaternion(rq);
        const side = /^cloak_S\.?L$/.test(b.name) ? 1 : /^cloak_S\.?R$/.test(b.name) ? -1 : 0;   // (three drops the dot: cloak_SL)
        const dir = side ? lw.clone().multiplyScalar(side).addScaledVector(fw, -0.25).add(new V3(0, 0.12, 0)).normalize()
          : fw.clone().negate().add(new V3(0, b.name === 'cloak_2' ? -0.05 : 0.08, 0)).normalize();
        s.tip.lerp(tmpH.clone().addScaledVector(dir, s.len), Math.min(1, spread * 1.2)); s.vel.multiplyScalar(1 - spread * 0.5);
        b.scale.setScalar(1); b.scale.y = 1 + (side ? 0.9 : 0.35) * spread;
      } else if (b.name.startsWith('cloak') && b.scale.y !== 1) b.scale.set(1, 1, 1);
      if (s.collide && spread < 0.5) this.cloakCollide(s, tmpH);
      if (s.behindPack) {
        const local = s.tip.clone().applyMatrix4(inv);
        if (local.y < 1.56 && local.z > -0.47) { local.z = -0.47; s.tip.copy(local.applyMatrix4(this.root.matrixWorld)); }
      }
      const from = animTip.clone().sub(tmpH).normalize();
      const to = s.tip.clone().sub(tmpH).normalize();
      const ang = from.angleTo(to);
      if (s.limit && ang > s.limit && !((this.cloakSpread || 0) > 0.3 && b.name.startsWith('cloak'))) to.lerp(from, 1 - s.limit / ang).normalize();
      q.setFromUnitVectors(from, to);
      b.getWorldQuaternion(pq);
      const newWorld = q.multiply(pq);
      const parentQ = new Q(); b.parent.getWorldQuaternion(parentQ);
      b.quaternion.copy(parentQ.invert().multiply(newWorld));
      b.updateMatrixWorld(true);
    }
  }

  // Footsteps come from the stride itself: in the walk/run/wade clips the left heel strikes at phase 0.0
  // and the right at 0.5; the foot is flat on the ground a little later. Sounds fire on the strike, prints
  // are stamped when the foot is flat, at that foot's real position and heading.
  detectFootsteps(ctl) {
    const loco = ['walk', 'run', 'wade'];
    let lead = null, lw = 0;
    for (const n of loco) if ((this.w[n] || 0) > lw) { lw = this.w[n]; lead = n; }
    if (!lead || lw < 0.25 || !ctl.grounded || ctl.speed < 0.25 || this.one) { this._ph = undefined; return; }
    const a = this.actions[lead];
    const ph = (a.time / a.getClip().duration) % 1;
    const prev = this._ph;
    this._ph = ph;
    if (prev === undefined) return;
    const crossed = (x) => (prev <= ph ? prev < x && ph >= x : prev < x || ph >= x);
    const flat = lead === 'run' ? 0.09 : 0.1;
    for (const [side, strike] of [['L', 0.0], ['R', 0.5]]) {
      if (crossed(strike === 0 ? 1e-6 : strike)) this.onFoot?.(side, this.footPoint(side), ctl, 'strike');
      if (crossed(strike + flat)) this.onFoot?.(side, this.footPoint(side), ctl, 'plant');
    }
  }
  // centre of the sole on the ground, and the direction the foot points
  footPoint(side) {
    const an = new V3(), ball = new V3();
    this.bone(`foot.${side}`).getWorldPosition(an);
    this.bone(`toe.${side}`).getWorldPosition(ball);
    const dir = ball.clone().sub(an); dir.y = 0;
    const len = dir.length() || 1; dir.divideScalar(len);
    const c = an.clone().addScaledVector(dir, 0.05);
    c.yaw = Math.atan2(dir.x, dir.z);
    return c;
  }
}
