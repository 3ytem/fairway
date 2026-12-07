import { FX_LAYER } from '../render/post.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { patchMaterial } from '../world/atmosphere.js';

// Swords and staffs (blender/weapons.py). A rack by the tailor's stall holds one of each: walk up to one and
// press F to take it (the one you carried goes back). A sword rides in its scabbard at the left hip, a staff
// across the back; R draws it or puts it away; the left mouse button strikes. A sword cuts in a chain of three
// (right to left, left to right, then down from overhead), a staff comes down in one heavy blow that throws a
// ring of dust. Blows land on scorpions in front of you. The blade leaves a fading trail through the air.
const V3 = THREE.Vector3, Q = THREE.Quaternion;
let W_hist = null;
const basisQ = (x, y) => { const z = new V3().crossVectors(x, y).normalize(); const yy = new V3().crossVectors(z, x).normalize(); return new Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x.clone().normalize(), yy, z)); };
// guard stances (traveler frame): where the right hand holds it, which way the blade points
const GUARD = {
  sword: { R: [-0.2, 1.0, 0.34], blade: [-0.12, 0.66, 0.74] },
  great: { R: [-0.12, 1.02, 0.32], blade: [0.05, 0.9, 0.42] },
  staff: { R: [-0.26, 1.02, 0.24], blade: [0.05, 1.0, 0.18] },
};
const SWING = {
  // right-hand paths in the traveler's frame (+x left, +y up, +z forward): wind-up, through, follow
  sword: [
    { from: [-0.5, 1.55, 0.1], mid: [-0.15, 1.35, 0.62], to: [0.42, 1.0, 0.35], twist: [-0.45, 0.5], t: [0.14, 0.2, 0.26] },
    { from: [0.35, 1.25, 0.3], mid: [-0.05, 1.3, 0.65], to: [-0.55, 1.05, 0.2], twist: [0.45, -0.45], t: [0.12, 0.2, 0.26] },
    { from: [-0.15, 1.95, -0.05], mid: [-0.05, 1.5, 0.6], to: [0.0, 0.85, 0.55], twist: [-0.15, 0.1], t: [0.2, 0.18, 0.34], heavy: true },
  ],
  staff: [{ from: [-0.25, 1.95, -0.1], mid: [-0.12, 1.65, 0.45], to: [-0.05, 0.95, 0.6], twist: [-0.3, 0.15], t: [0.28, 0.2, 0.4], heavy: true }],
  // a greatsword, in both hands: a wide sweep, a rising cut back, an overhead cleave that shakes the ground
  great: [
    { from: [-0.55, 1.5, -0.1], mid: [-0.1, 1.25, 0.75], to: [0.6, 0.95, 0.25], twist: [-0.7, 0.75], t: [0.3, 0.26, 0.36] },
    { from: [0.5, 0.9, 0.35], mid: [0.0, 1.45, 0.75], to: [-0.5, 1.75, 0.1], twist: [0.6, -0.6], t: [0.22, 0.24, 0.34] },
    { from: [-0.1, 2.05, -0.25], mid: [-0.05, 1.6, 0.6], to: [0.0, 0.7, 0.75], twist: [-0.2, 0.1], t: [0.36, 0.22, 0.48], heavy: true, quake: true },
  ],
  // the end of a sword's chain: a full turn on the heel, the blade out wide all round
  spin: { spin: true, t: [0.1, 0.42, 0.25], heavy: true },
  // a charged thrust: the body behind the point, a dash forward
  thrust: { from: [-0.28, 1.2, -0.15], mid: [-0.16, 1.28, 0.55], to: [-0.1, 1.3, 0.85], twist: [-0.35, 0.1], t: [0.06, 0.16, 0.36], heavy: true, thrust: true },
  // falling on them: blade raised, then driven down into the ground as he lands
  plunge: { from: [-0.1, 1.9, 0.1], mid: [-0.05, 1.5, 0.45], to: [0.0, 0.55, 0.55], twist: [0, 0], t: [0.12, 2.0, 0.4], heavy: true, plunge: true },
};

export async function makeWeapons(asset, scene, world, hero, audio) {
  const [gltf, spec] = await Promise.all([new GLTFLoader().loadAsync(asset('models/weapons.glb')), fetch(asset('models/weapons.json')).then((r) => r.json())]);
  const src = {}; for (const o of gltf.scene.children) src[o.name] = o;
  const done = new Set();
  gltf.scene.traverse((c) => {
    if (!c.isMesh) return; c.castShadow = true;
    const m = c.material; if (!m || done.has(m)) return; done.add(m);
    if (/gem|rune|crystal|orb/i.test(m.name)) m.toneMapped = false;
    patchMaterial(m, world.D.textures.bake, world.D.half, { key: 'weapon', aoStrength: '0.0' });
  });
  const names = ['Sword_Wayfarer', 'Sword_Dune', 'Sword_Warden', 'Sword_Moon', 'Sword_Ember', 'Sword_Glass', 'Staff_Wanderer', 'Staff_Sun'];
  // ---- the rack, beside the tailor's stall
  const zc = world.meta.zones?.cloaks || [-40, -32];
  const rx = zc[0] + 22, rz = zc[1] + 2, ry = world.groundHeight(rx, rz);
  const rack = src.Weapon_Rack.clone(true); rack.position.set(rx, ry, rz); scene.add(rack);
  const onRack = names.map((n, k) => {
    const o = src[n].clone(true), staff = spec[n].kind === 'staff';
    o.position.set(rx - 1.26 + k * 0.36, ry + (staff ? 1.12 : spec[n].kind === 'great' ? 1.42 : 0.72), rz + 0.07);
    if (!staff) o.rotation.z = Math.PI;      // swords hang point down
    scene.add(o); return o;
  });
  // ---- where things ride on the body, worked out from the skeleton's bind pose
  const skinned = []; hero.model.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); });
  const sk = skinned[0].skeleton;
  const bindOf = (name) => { const i = sk.bones.indexOf(hero.bone(name)); const m = sk.boneInverses[i].clone().invert(); const p = new V3(), q = new Q(); m.decompose(p, q, new V3()); return { p, q }; };
  const mount = (bone, posModel, qModel) => {
    const B = bindOf(bone), o = new THREE.Object3D();
    o.quaternion.copy(B.q.clone().invert().multiply(qModel));
    o.position.copy(posModel.clone().sub(B.p).applyQuaternion(B.q.clone().invert()));
    hero.bone(bone).add(o); return o;
  };
  const handB = bindOf('hand.R'), fingers = bindOf('hand.R').p.clone();
  const handTip = new V3(0, 1, 0).applyQuaternion(handB.q);                      // down the fingers, at rest
  const gripP = fingers.clone().addScaledVector(handTip, 0.075).add(new V3(0, 0, 0.012));
  const swordHold = basisQ(new V3(0, 1, 0), new V3(0, 0.25, 1).normalize());       // the blade forward and a little up
  const staffHold = basisQ(new V3(0, 0, 1), new V3(0, 1, 0));                      // the staff upright
  const hand = { sword: mount('hand.R', gripP, swordHold), great: mount('hand.R', gripP, swordHold), staff: mount('hand.R', gripP, staffHold) };
  const hipQ = basisQ(new V3(0, 0, 1), new V3(0.12, 0.85, 0.5).normalize());       // the scabbard's mouth up and forward
  const hip = mount('hips', new V3(0.2, 0.98, 0.06), hipQ);
  const back = mount('chest', new V3(0.0, 1.22, -0.43), basisQ(new V3(0, 0, -1), new V3(-0.55, 0.84, 0).normalize()));
  // ---- the trail behind the blade
  const TN = 22, tPos = new Float32Array(TN * 2 * 3), tA = new Float32Array(TN * 2), tV = new Float32Array(TN * 2);
  for (let i = 0; i < TN; i++) { tV[i * 2] = 0; tV[i * 2 + 1] = 1; }
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(tPos, 3)); tg.setAttribute('a', new THREE.BufferAttribute(tA, 1)); tg.setAttribute('v', new THREE.BufferAttribute(tV, 1));
  const ti = []; for (let i = 0; i < TN - 1; i++) { const a = i * 2; ti.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } tg.setIndex(ti);
  const trailMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uCol: { value: new THREE.Color(1, 0.95, 0.85) } },
    vertexShader: 'attribute float a; attribute float v; varying float vA; varying float vV; void main(){ vA = a; vV = v; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uCol; varying float vA; varying float vV; void main(){ float across = smoothstep(0.0, 0.75, vV) * (1.0 - smoothstep(0.93, 1.0, vV)); float edge = exp(-pow((vV - 0.9) / 0.05, 2.0)); gl_FragColor = vec4(uCol * (vA * vA * 0.3 * across + pow(vA, 3.0) * edge * 1.4), 1.0); }' });
  const trail = new THREE.Mesh(tg, trailMat); trail.frustumCulled = false; trail.visible = false; trail.layers.set(FX_LAYER); scene.add(trail);
  const hist = []; W_hist = hist;
  // ---- the dust ring a staff blow throws
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.0, 40), new THREE.MeshBasicMaterial({ color: 0xd8c09a, transparent: true, depthWrite: false, opacity: 0 }));
  ring.rotation.x = -Math.PI / 2; ring.visible = false; scene.add(ring);
  let ringT = 9;

  const W = {
    held: localStorage.getItem('fairway.weapon') || null, drawn: false, model: null, sheath: null, atk: null, combo: 0, comboT: 0, drawT: 0,
    guardW: 0, castW: 0, castPose: null, aim: null, lunge: 0, hitStop: 0, charge: 0, dash: 0, fx: null, ctl: null, get _hist() { return W_hist; },
    get kind() { return this.held ? spec[this.held].kind : null; },
    spec,
  };
  const place = () => {
    W.model?.removeFromParent(); W.sheath?.removeFromParent(); W.model = W.sheath = null;
    onRack.forEach((o, k) => (o.visible = names[k] !== W.held));
    if (!W.held) return;
    W.model = src[W.held].clone(true);
    if (W.kind === 'sword') {
      const sc = src['Scabbard_' + W.held.split('_')[1]]; W.sheath = sc.clone(true); hip.add(W.sheath);
      if (W.drawn) hand.sword.add(W.model);
      else { W.sheath.add(W.model); W.model.rotation.set(Math.PI, 0, 0); W.model.position.set(0, 0.1, 0); }
    } else (W.drawn ? hand[W.kind] : back).add(W.model);
  };
  place();
  // after the arm is placed: turn the hand so the blade points where it should (along the cut, or up in guard);
  // a staff's other hand takes the shaft above the first
  const _a = new V3(), _b = new V3(), _q = new Q();
  hero.afterIK = () => {
    if (!W.aim || !W.model || !W.drawn || W.aim.w < 0.01) return;
    const rootQ = hero.root.getWorldQuaternion(new Q());
    const want = new V3(...W.aim.dir).normalize().applyQuaternion(rootQ);
    const tipL = new V3(...(spec[W.held].tip || [0, 1, 0])), butt = spec[W.held].butt ?? 0;
    W.model.updateMatrixWorld(true);
    _a.set(0, butt * 0.5, 0).applyMatrix4(W.model.matrixWorld); _b.copy(tipL).applyMatrix4(W.model.matrixWorld);
    const cur = _b.clone().sub(_a).normalize();
    _q.setFromUnitVectors(cur, want);
    const ang = 2 * Math.acos(Math.min(1, Math.abs(_q.w)));
    if (ang > 1e-3) hero.rotWorld('hand.R', new V3(_q.x, _q.y, _q.z).normalize().multiplyScalar(Math.sign(_q.w) || 1), ang * W.aim.w);
    if (W.kind === 'great') {
      // the other hand under the first on the long grip
      W.model.updateMatrixWorld(true);
      const g = new V3(0, -0.13, 0).applyMatrix4(W.model.matrixWorld);
      hero.solveArm('L', g, hero.local(0.75, 0.8, -0.4), Math.max(W.guardW, W.aim.w) * 0.95);
    }
    // the cane: where its foot really came down, against where it was meant to (fed back into the next frame)
    if (W.kind === 'staff' && cane.on && cane.want) {
      W.model.updateMatrixWorld(true);
      const foot = new V3(0, spec[W.held].butt ?? -1.1, 0).applyMatrix4(W.model.matrixWorld);
      hero.root.updateMatrixWorld(true);
      foot.applyMatrix4(hero.root.matrixWorld.clone().invert());
      const e = foot.sub(cane.want);
      cane.err.lerp(e.add(cane.err), 0.35); if (cane.err.length() > 0.25) cane.err.setLength(0.25);
    }
  };
  // ---- reaching for it and putting it back (see toggleDraw): laid over whatever the hand was doing
  const drawOverlay = (dt) => {
    const D = W.drawAnim; if (!D) return;
    D.t += dt;
    const T1 = D.draw ? 0.2 : 0.26, T2 = T1 + (D.draw ? 0.32 : 0.22);
    if (!D.swapped && D.t >= T1) {
      D.swapped = true; W.drawn = D.draw; place();
      audio?.shot('gear', { vol: 0.55, rate: D.draw ? 1.3 : 1.0 });
    }
    const cur = hero.handIK.R?.weapon ? hero.handIK.R : null;
    const L3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    let p, w;
    if (D.t < T1) {
      const k = sm(D.t, 0, T1 * 0.9);
      p = cur ? L3(cur.local, D.take, k) : D.take; w = cur ? Math.max(cur.w, k) : k;
      if (W.aim && !D.draw) W.aim.w *= 1 - k;
    } else {
      const k = sm(D.t, T1, T2);
      if (D.draw && cur) { p = L3(D.take, cur.local, k); w = Math.max(cur.w, 1 - k * 0.1); }
      else { p = D.take; w = 1 - k; }
    }
    hero.handIK.R = { local: p, w, poleLocal: [-0.7, 0.9, -0.6], weapon: true };
    if (D.t >= T2) W.drawAnim = null;
  };
  // ---- the staff as a walking stick, in the right hand alone: its foot is planted with the left foot's stride and
  // stays put while the body passes it, then swings on to the next; standing, it rests beside him; running, he
  // carries it slanting forward off the ground
  const cane = { on: false, want: null, err: new V3(), ph: 0 };
  const sm = THREE.MathUtils.smoothstep, lerp = THREE.MathUtils.lerp;
  const caneUpdate = (dt, ctl, w) => {
    cane.on = true;
    const sp = ctl.speed, mv = sm(sp, 0.15, 0.9), run = sm(sp, 2.7, 4.0);
    const lead = (hero.w?.run || 0) > (hero.w?.walk || 0) ? 'run' : 'walk', a = hero.actions[lead];
    const ph = a ? (a.time / a.getClip().duration) % 1 : 0;
    const stride = (lead === 'run' ? 0.72 * 4.6 : 1.04 * 1.5) * 0.85;
    const PL = 0.58;
    let tz, lift = 0;
    // planted out in front of him, a little to the right of his line
    if (ph < PL) tz = 0.46 + stride * (PL * 0.5 - ph) * 0.8;
    else { const u = (ph - PL) / (1 - PL), e = u * u * (3 - 2 * u); tz = 0.46 + stride * (-PL * 0.5 + PL * e) * 0.8; lift = Math.sin(u * Math.PI) * 0.14; }
    tz = lerp(0.5, tz, mv); lift *= mv;
    // the ground under the staff's foot, in the body's frame
    const tx = -0.17, fw = new V3(Math.sin(ctl.yaw), 0, Math.cos(ctl.yaw)), lf = new V3(Math.cos(ctl.yaw), 0, -Math.sin(ctl.yaw));
    const gx = ctl.pos.x + fw.x * tz + lf.x * tx, gz = ctl.pos.z + fw.z * tz + lf.z * tx;
    const gy = Math.max(-0.3, Math.min(0.4, world.groundHeight(gx, gz) - ctl.pos.y));
    const tip = new V3(tx, gy + lift + 0.01, tz);
    const L = -(spec[W.held].butt ?? -1.1) - 0.02;
    const hx = -0.2, hz = 0.2 + tz * 0.32, dxz = (hx - tx) ** 2 + (hz - tz) ** 2;
    const hand = new V3(hx, tip.y + Math.sqrt(Math.max(0.25, L * L - dxz)), hz).sub(cane.err.clone().multiplyScalar(1 - run));
    const dir = hand.clone().sub(tip).normalize();
    // running: carried, slanting forward
    const handR = new V3(-0.27, 1.0 + 0.02 * Math.sin(ph * Math.PI * 4), 0.14), dirR = new V3(0.05, 0.5, 1).normalize();
    hand.lerp(handR, run); dir.lerp(dirR, run).normalize();
    cane.want = run < 0.5 ? tip : null;
    // a tap as the foot of it comes down
    if (mv > 0.4 && run < 0.5 && cane.ph > 0.8 && ph < 0.2) audio?.step?.('wood', 1.0, 'R', 0);
    cane.ph = ph;
    hero.handIK.R = { local: [hand.x, hand.y, hand.z], w: w * 0.96, poleLocal: [-0.8, 0.7, -0.5], weapon: true };
    W.aim = { dir: [dir.x, dir.y, dir.z], w };
  };
  return Object.assign(W, {
    names,
    // F at the rack: the nearest place on it within reach
    near(p) {
      const lx = p.x - rx, lz = p.z - rz; if (lz < 0.2 || lz > 2.2 || Math.abs(lx) > 1.6) return null;
      const k = Math.max(0, Math.min(names.length - 1, Math.round((lx + 1.26) / 0.36)));
      return { k, name: names[k], spot: new V3(rx - 1.26 + k * 0.36, ry, rz + 1.0) };
    },
    take(name) {
      W.held = W.held === name ? null : name; W.drawn = false; W.atk = null;
      if (W.held) localStorage.setItem('fairway.weapon', W.held); else localStorage.removeItem('fairway.weapon');
      place(); audio?.shot('gear', { vol: 0.5, rate: 0.8 });
    },
    // drawing and putting away are reached for: the hand goes to where it rides (over the right shoulder for a
    // staff or a greatsword, across to the left hip for a sword), takes it there, and brings it round
    toggleDraw() {
      if (!W.held || W.atk || W.drawAnim) return;
      const onBack = W.kind !== 'sword';
      W.drawAnim = { t: 0, draw: !W.drawn, take: onBack ? [-0.17, 1.52, -0.2] : [0.1, 0.98, 0.18], swapped: false };
      W.drawT = 0.35;
      audio?.shot('cloth', { vol: 0.4, rate: 1.6 });
    },
    attack() {
      if (!W.held) return;
      if (!W.drawn) { this.toggleDraw(); return; }
      if (W.atk) { if (!W.atk.sw.plunge && W.atk.t > W.atk.sw.t[0] + W.atk.sw.t[1] * 0.6) W.queued = true; return; }
      const ctl = W.ctl;
      // in the air: a plunging strike, driven down into the ground where he lands
      if (W.kind !== 'staff' && ctl && !ctl.grounded && ctl.pos.y - world.groundHeight(ctl.pos.x, ctl.pos.z) > 1.0) {
        W.atk = { sw: SWING.plunge, t: 0, hit: false }; ctl.vel.y = Math.min(ctl.vel.y, -7); return;
      }
      const set = SWING[W.kind];
      // the end of a sword's chain: a spin
      if (W.kind === 'sword' && W.comboT > 0 && W.combo === set.length - 1) { W.combo = -1; W.atk = { sw: SWING.spin, t: 0, hit: false, yaw0: ctl?.yaw || 0 }; W.lunge = 1.5; return; }
      W.combo = W.comboT > 0 ? (W.combo + 1) % set.length : 0;
      W.atk = { sw: set[W.combo], t: 0, hit: false };
      W.lunge = set[W.combo].heavy ? 4.2 : 2.6;      // a step into the blow
      // soft lock: the swing turns to the nearest foe in front and the step closes the gap to it
      const tg = ctl && W.scorps?.nearest?.(ctl.pos, 6, ctl.yaw, 1.35);
      if (tg) { ctl.yaw = Math.atan2(tg.dx, tg.dz); W.lunge = THREE.MathUtils.clamp((tg.d - 1.4) * 2.4, 1.2, 7); }
    },
    // the attack button held: after a swing (or from guard) the blade is drawn back and gathers; let go to thrust
    hold(down, dt) {
      if (!W.drawn || !W.held || W.kind === 'staff') { W.charge = 0; return; }
      if (down && !W.atk) W.charge += dt;
      else if (!down) {
        if (W.charge > 0.45 && !W.atk) { W.atk = { sw: SWING.thrust, t: 0, hit: false }; W.dash = 0.24; audio?.shot('m_rush', { vol: 0.8, rate: 0.75 }); }
        W.charge = 0;
      }
    },
    // each frame (after the controller, before the character): drive the hand along the swing, the torso
    // round with it, check the blow, draw the trail
    update(dt, ctl, scorpions, onHit) {
      cane.on = false;
      hero.holding = { R: !!(W.drawn && W.model && !W.drawAnim?.draw === false || (W.drawn && W.model)) };
      if (W.suspend) { W.guardW = 0; W.aim = null; return; }      // the hands are busy (the map)
      this.update0(dt, ctl, scorpions, onHit);
      drawOverlay(dt);
    },
    update0(dt, ctl, scorpions, onHit) {
      W.ctl = ctl; W.scorps = scorpions;
      W.comboT -= dt; ringT += dt;
      if (ringT < 0.9) { ring.visible = true; const k = ringT / 0.9; ring.scale.setScalar(0.5 + 5 * k); ring.material.opacity = 0.55 * (1 - k); } else ring.visible = false;
      if (W.hitStop > 0) W.hitStop -= dt / 0.08;      // (main slows time while it lasts; dt is already slowed)
      // guard: a drawn weapon is held ready - a sword low in front, the blade raised toward the eyes; a staff
      // upright in both hands - unless it is swinging
      const want = W.drawn && W.model && !W.atk ? 1 : 0;
      W.guardW += (want - W.guardW) * Math.min(1, dt * (want ? 6 : 10));
      const A = W.atk;
      if (A && W.lunge && ctl.grounded) { const f = new V3(Math.sin(ctl.yaw), 0, Math.cos(ctl.yaw)); ctl.vel.addScaledVector(f, W.lunge); W.lunge = 0; }
      // casting through a staff (src/magic): the spell drives the staff (where the hand holds it, which way it points)
      const CP = W.castPose;
      W.castW += ((CP && W.kind === 'staff' && W.drawn && !A ? CP.w : 0) - W.castW) * Math.min(1, dt * 14);
      if (!A && W.castW > 0.01 && CP) {
        if (hero.drive?.weapon) hero.drive = null;
        trail.visible = false; hist.length = 0;
        hero.handIK.R = { local: CP.R, w: W.castW, poleLocal: [-0.75, 0.75, -0.55], weapon: true };
        W.aim = { dir: CP.dir, w: W.castW };
        return;
      }
      if (!A) {
        if (hero.drive?.weapon) hero.drive = null;
        trail.visible = false; hist.length = 0;
        if (W.charge > 0.12 && W.model) {
          // charging: the blade drawn back level at the hip, point forward, light gathering along it
          const k = Math.min(1, (W.charge - 0.12) / 0.35);
          hero.handIK.R = { local: [-0.3, 1.12, -0.12 + 0.04 * Math.sin(performance.now() * 0.05) * k], w: 0.95, poleLocal: [-0.8, 0.8, -0.6], weapon: true };
          W.aim = { dir: [0.02, 0.12, 1], w: 0.95 };
          if (W.fx && Math.random() < 0.6 * k) { W.model.updateMatrixWorld(true); const tp = new V3(...(spec[W.held].tip || [0, 1, 0])).multiplyScalar(Math.random()).applyMatrix4(W.model.matrixWorld); const c = new THREE.Color(spec[W.held].glow || '#ffe8c0'); W.fx.glowP({ p: tp.clone().add(new V3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5)), v: new V3(), life: 0.3, size: [0.04, 0.09], col: [c.r * 2, c.g * 2, c.b * 2, 0.5], col1: [c.r * 3, c.g * 3, c.b * 3, 1], drag: 0, pull: [tp.x, tp.y, tp.z, 60], kind: 1 }); }
          if (k >= 1 && !W.chargedRung) { W.chargedRung = true; audio?.shot('m_cast', { vol: 0.4, rate: 1.4 }); }
          return;
        }
        W.chargedRung = false;
        if (W.guardW > 0.01 && W.kind === 'staff') { caneUpdate(dt, ctl, W.guardW); return; }
        cane.on = false;
        if (W.guardW > 0.01) {
          const G = GUARD[W.kind] || GUARD.sword, bob = 0.025 * Math.sin(performance.now() * 0.009) * Math.min(1, ctl.speed / 3);
          hero.handIK.R = { local: [G.R[0], G.R[1] + bob, G.R[2]], w: W.guardW * 0.92, poleLocal: [-0.75, 0.75, -0.55], weapon: true };
          W.aim = { dir: G.blade, w: W.guardW };
        } else { if (hero.handIK.R?.weapon) hero.handIK.R = null; W.aim = null; }
        return;
      }
      A.t += dt * (spec[W.held].speed || 1) * (A.sw.plunge || A.sw.thrust ? 1 : 1);
      const [t0, t1, t2] = A.sw.t, T = t0 + t1 + t2;
      const fwd0 = new V3(Math.sin(ctl.yaw), 0, Math.cos(ctl.yaw));
      if (!A.wh && A.t > t0 * 0.8) { A.wh = true; audio?.shot('m_rush', { vol: A.sw.heavy ? 0.6 : 0.4, rate: (W.kind === 'great' ? 0.6 : A.sw.heavy ? 0.8 : 1.15) * (0.95 + Math.random() * 0.1) }); }
      // the thrust carries him forward; the plunge waits in the air until he lands, then drives home
      if (A.sw.thrust && W.dash > 0) { W.dash -= dt; ctl.vel.x = fwd0.x * 13; ctl.vel.z = fwd0.z * 13; }
      if (A.sw.plunge && A.t > t0 && A.t < t0 + t1) { if (ctl.grounded) A.t = t0 + t1 * 0.62; else A.t = Math.min(A.t, t0 + t1 * 0.55); }
      if (A.sw.spin) {
        // the whole body turns once round on the heel, the blade held out wide
        const u = THREE.MathUtils.smoothstep(THREE.MathUtils.clamp((A.t - t0) / t1, 0, 1), 0, 1);
        ctl.yaw = A.yaw0 + u * Math.PI * 2;
      }
      const L = (a) => new V3(...a);
      let p, k;
      if (A.sw.spin) { p = L([-0.62, 1.2, 0.3]); k = 1; }
      else if (A.t < t0) { k = A.t / t0; p = L(A.sw.from); }
      else if (A.t < t0 + t1) { const u = THREE.MathUtils.smoothstep((A.t - t0) / t1, 0, 1); const a = L(A.sw.from), b = L(A.sw.mid), c = L(A.sw.to); p = a.multiplyScalar((1 - u) ** 2).addScaledVector(b, 2 * u * (1 - u)).addScaledVector(c, u * u); k = 1; }
      else { k = 1 - (A.t - t0 - t1) / t2; p = L(A.sw.to); }
      const w = THREE.MathUtils.smoothstep(Math.min(1, A.t / Math.max(0.05, t0 * 0.8)), 0, 1) * Math.min(1, (T - A.t) / (t2 * 0.8));
      hero.handIK.R = { local: [p.x, p.y, p.z], w: Math.max(0, w), poleLocal: [-0.7, 1.0, -0.5], weapon: true };
      if (A.sw.spin) W.aim = { dir: [-1, 0.12, 0.45], w: Math.max(0, w) };
      else { // the swing's direction here (the derivative of its curve), reversed while winding up: the blade is cocked back
        const a2 = L(A.sw.from), b2 = L(A.sw.mid), c2 = L(A.sw.to), u = THREE.MathUtils.clamp((A.t - t0) / t1, 0, 1);
        const tan = b2.clone().sub(a2).multiplyScalar(2 * (1 - u)).addScaledVector(c2.clone().sub(b2), 2 * u).normalize();
        const out = p.clone().sub(new V3(0, 1.35, 0)).normalize();
        const lead = A.t < t0 ? -0.55 : A.t < t0 + t1 ? 0.65 : 0.25;
        W.aim = { dir: out.addScaledVector(tan, lead).normalize().toArray(), w: Math.max(0, w) };
      }
      // the torso turns into the cut
      const tw = A.sw.spin ? 0 : THREE.MathUtils.lerp(A.sw.twist[0], A.sw.twist[1], THREE.MathUtils.clamp((A.t - t0) / t1, 0, 1)) * w;
      const up = new V3(0, 1, 0), left = new V3(1, 0, 0).applyQuaternion(hero.root.getWorldQuaternion(new Q()));
      hero.drive = { rot: [['spine', up, tw * 0.5], ['chest', up, tw * 0.5], ['spine', left, (A.sw.heavy ? 0.25 : 0.1) * w * Math.sin(Math.min(1, A.t / (t0 + t1)) * Math.PI)]], weapon: true };
      // the blow lands two thirds of the way through
      if (!A.hit && A.t > t0 + t1 * (A.sw.spin ? 0.5 : 0.6)) {
        A.hit = true;
        const fwd = new V3(Math.sin(ctl.yaw), 0, Math.cos(ctl.yaw));
        const reach = A.sw.spin ? 2.9 : A.sw.thrust ? 3.4 : A.sw.plunge ? 3.6 : W.kind === 'great' ? 3.2 : W.kind === 'staff' ? 3.2 : 2.5;
        const arc = A.sw.spin || A.sw.plunge ? -1.1 : A.sw.thrust ? 0.45 : W.kind === 'staff' ? -0.2 : W.kind === 'great' ? -0.1 : 0.15;
        const pow = A.sw.plunge || A.sw.thrust ? 2.2 : W.kind === 'great' ? 2 : A.sw.heavy ? 1.6 : 1;
        const n = scorpions?.strike(ctl.pos, fwd, reach, arc, pow) || 0;
        const F = W.fx, glow = new THREE.Color(spec[W.held].glow || '#ffe8c0'), el = spec[W.held].element;
        if (F) {
          const hp = ctl.pos.clone().addScaledVector(fwd, A.sw.plunge ? 0.6 : 1.3).add(new V3(0, A.sw.plunge ? 0.2 : 1.0, 0));
          if (n) {
            // it bites: a spray of sparks, a flash; fire and frost blades burst with their element
            for (let i = 0; i < 26 + n * 12; i++) F.spark({ p: hp.clone(), v: new V3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize().multiplyScalar(6 + Math.random() * 12), life: 0.2 + Math.random() * 0.4, size: [0.06, 0.01], col: [glow.r * 3, glow.g * 3, glow.b * 3, 1], col1: [2, 0.8, 0.2, 0], drag: 2, grav: 0.6, floor: true });
            F.flash(hp, [glow.r, glow.g, glow.b], 30, 0.15);
          }
          if (el === 'fire' && (n || A.sw.heavy)) { for (let i = 0; i < 40; i++) F.glowP({ p: hp.clone(), v: new V3(Math.random() - 0.5, Math.random(), Math.random() - 0.5).multiplyScalar(5), life: 0.5 + Math.random() * 0.5, size: [0.35, 0.05], col: [5, 2, 0.4, 1], col1: [1.5, 0.3, 0, 0], drag: 2 }); F.smoke({ p: hp.clone(), v: new V3(0, 2, 0), life: 1.5, size: [0.5, 1.8], col: [0.15, 0.12, 0.1, 0.6], col1: [0.15, 0.12, 0.1, 0], drag: 1 }); audio?.shot('m_fire', { vol: 0.6, rate: 1.2 }); }
          if (el === 'frost' && n) { for (let i = 0; i < 30; i++) F.shard({ p: hp.clone(), v: new V3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize().multiplyScalar(6 + Math.random() * 8), life: 0.6, size: [0.12, 0.03], col: [2.4, 4, 6, 1], col1: [0.4, 0.8, 1.5, 0], drag: 2, grav: 0.6, spin: 8, floor: true }); audio?.shot('m_ice', { vol: 0.5, rate: 1.4 }); }
          if (A.sw.plunge || A.sw.quake || A.sw.spin) {
            // a blow into the ground: a ring of dust, a ripple, the earth shakes
            const gp = new V3(hp.x, world.groundHeight(hp.x, hp.z) + 0.1, hp.z);
            F.ring(A.sw.spin ? new V3(ctl.pos.x, gp.y, ctl.pos.z) : gp, A.sw.spin ? 5 : 6, [glow.r * 1.5, glow.g * 1.5, glow.b * 1.5], 0.5);
            if (!A.sw.spin) { for (let i = 0; i < 30; i++) { const a = Math.random() * 6.283; F.smoke({ p: gp.clone(), v: new V3(Math.cos(a) * 7, 0.6, Math.sin(a) * 7), life: 1.0, size: [0.4, 1.6], col: [0.62, 0.5, 0.36, 0.7], col1: [0.62, 0.5, 0.36, 0], drag: 2.2 }); } F.wave(gp, 0.02); F.quake(0.6); audio?.shot('sand_burst', { vol: 0.5, rate: 1.3 }); }
          }
        }
        if (n) audio?.shot('m_impact', { vol: 0.5, rate: W.kind === 'great' ? 0.75 : 1.3 });
        if (W.kind === 'staff') { ringT = 0; ring.position.set(ctl.pos.x + fwd.x * 0.9, world.groundHeight(ctl.pos.x + fwd.x * 0.9, ctl.pos.z + fwd.z * 0.9) + 0.06, ctl.pos.z + fwd.z * 0.9); audio?.shot('sand_burst', { vol: 0.35, rate: 1.6 }); }
        if (n) W.hitStop = A.sw.plunge || A.sw.thrust ? 0.17 : A.sw.heavy || A.sw.spin ? 0.13 : 0.08;   // the blow bites: time catches for a moment
        onHit?.(n, A.sw.heavy);
      }
      // the trail: the blade from guard to tip, the last few frames
      const tipL = new V3(...(spec[W.held].tip || [0, 1, 0])), baseL = tipL.clone().multiplyScalar(0.55);
      if (W.model && A.t > t0 * 0.7 && A.t < t0 + t1 + 0.08) {
        W.model.updateMatrixWorld(true);
        hist.unshift([baseL.clone().applyMatrix4(W.model.matrixWorld), tipL.clone().applyMatrix4(W.model.matrixWorld)]);
      } else if (hist.length) hist.pop();
      if (hist.length > TN) hist.length = TN;
      trail.visible = hist.length > 1;
      for (let i = 0; i < TN; i++) {
        const h = hist[Math.min(i, hist.length - 1)] || [new V3(), new V3()];
        tPos.set([h[0].x, h[0].y, h[0].z], i * 6); tPos.set([h[1].x, h[1].y, h[1].z], i * 6 + 3);
        const a = i < hist.length ? (1 - i / TN) : 0; tA[i * 2] = a; tA[i * 2 + 1] = a;
      }
      tg.attributes.position.needsUpdate = true; tg.attributes.a.needsUpdate = true;
      if (spec[W.held].glow) trailMat.uniforms.uCol.value.set(spec[W.held].glow); else trailMat.uniforms.uCol.value.setRGB(1, 0.95, 0.85);
      if (A.t >= T) { W.atk = null; W.comboT = A.sw.spin ? 0 : 0.45; if (W.queued) { W.queued = false; this.attack(); } }
    },
  });
}
