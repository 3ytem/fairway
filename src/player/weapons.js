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
  const names = ['Sword_Wayfarer', 'Sword_Dune', 'Sword_Warden', 'Staff_Wanderer', 'Staff_Sun'];
  // ---- the rack, beside the tailor's stall
  const zc = world.meta.zones?.cloaks || [-40, -32];
  const rx = zc[0] + 22, rz = zc[1] + 2, ry = world.groundHeight(rx, rz);
  const rack = src.Weapon_Rack.clone(true); rack.position.set(rx, ry, rz); scene.add(rack);
  const onRack = names.map((n, k) => {
    const o = src[n].clone(true), staff = spec[n].kind === 'staff';
    o.position.set(rx - 0.72 + k * 0.36, ry + (staff ? 1.12 : 0.72), rz + 0.07);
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
  const hand = { sword: mount('hand.R', gripP, swordHold), staff: mount('hand.R', gripP, staffHold) };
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
    guardW: 0, castW: 0, castPose: null, aim: null, lunge: 0, hitStop: 0, get _hist() { return W_hist; },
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
    } else (W.drawn ? hand.staff : back).add(W.model);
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
    const two = Math.max(W.guardW, W.castW);
    if (W.kind === 'staff' && two > 0.01) {
      W.model.updateMatrixWorld(true);
      const g = new V3(0, 0.38, 0).applyMatrix4(W.model.matrixWorld);
      hero.solveArm('L', g, hero.local(0.75, 0.8, -0.4), two * 0.95);
    }
  };
  return Object.assign(W, {
    // F at the rack: the nearest place on it within reach
    near(p) {
      const lx = p.x - rx, lz = p.z - rz; if (lz < 0.2 || lz > 2.2 || Math.abs(lx) > 1.2) return null;
      const k = Math.max(0, Math.min(4, Math.round((lx + 0.72) / 0.36)));
      return { k, name: names[k], spot: new V3(rx - 0.72 + k * 0.36, ry, rz + 1.0) };
    },
    take(name) {
      W.held = W.held === name ? null : name; W.drawn = false; W.atk = null;
      if (W.held) localStorage.setItem('fairway.weapon', W.held); else localStorage.removeItem('fairway.weapon');
      place(); audio?.shot('gear', { vol: 0.5, rate: 0.8 });
    },
    toggleDraw() {
      if (!W.held || W.atk) return;
      W.drawn = !W.drawn; W.drawT = 0.35; place();
      audio?.shot('gear', { vol: 0.55, rate: W.drawn ? 1.3 : 1.0 }); audio?.shot('cloth', { vol: 0.4, rate: 1.6 });
    },
    attack() {
      if (!W.held) return;
      if (!W.drawn) { this.toggleDraw(); return; }
      if (W.atk) { if (W.atk.t > W.atk.sw.t[0] + W.atk.sw.t[1] * 0.6) W.queued = true; return; }
      const set = SWING[W.kind]; W.combo = W.comboT > 0 ? (W.combo + 1) % set.length : 0;
      W.atk = { sw: set[W.combo], t: 0, hit: false };
      W.lunge = set[W.combo].heavy ? 4.2 : 2.6;      // a step into the blow
    },
    // each frame (after the controller, before the character): drive the hand along the swing, the torso
    // round with it, check the blow, draw the trail
    update(dt, ctl, scorpions, onHit) {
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
        if (W.guardW > 0.01) {
          const G = GUARD[W.kind], bob = 0.025 * Math.sin(performance.now() * 0.009) * Math.min(1, ctl.speed / 3);
          hero.handIK.R = { local: [G.R[0], G.R[1] + bob, G.R[2]], w: W.guardW * 0.92, poleLocal: [-0.75, 0.75, -0.55], weapon: true };
          W.aim = { dir: G.blade, w: W.guardW };
        } else { if (hero.handIK.R?.weapon) hero.handIK.R = null; W.aim = null; }
        return;
      }
      A.t += dt;
      const [t0, t1, t2] = A.sw.t, T = t0 + t1 + t2;
      const L = (a) => new V3(...a);
      let p, k;
      if (A.t < t0) { k = A.t / t0; p = L(A.sw.from); }
      else if (A.t < t0 + t1) { const u = THREE.MathUtils.smoothstep((A.t - t0) / t1, 0, 1); const a = L(A.sw.from), b = L(A.sw.mid), c = L(A.sw.to); p = a.multiplyScalar((1 - u) ** 2).addScaledVector(b, 2 * u * (1 - u)).addScaledVector(c, u * u); k = 1; }
      else { k = 1 - (A.t - t0 - t1) / t2; p = L(A.sw.to); }
      const w = THREE.MathUtils.smoothstep(Math.min(1, A.t / Math.max(0.05, t0 * 0.8)), 0, 1) * Math.min(1, (T - A.t) / (t2 * 0.8));
      hero.handIK.R = { local: [p.x, p.y, p.z], w: Math.max(0, w), poleLocal: [-0.7, 1.0, -0.5], weapon: true };
      { // the swing's direction here (the derivative of its curve), reversed while winding up: the blade is cocked back
        const a2 = L(A.sw.from), b2 = L(A.sw.mid), c2 = L(A.sw.to), u = THREE.MathUtils.clamp((A.t - t0) / t1, 0, 1);
        const tan = b2.clone().sub(a2).multiplyScalar(2 * (1 - u)).addScaledVector(c2.clone().sub(b2), 2 * u).normalize();
        const out = p.clone().sub(new V3(0, 1.35, 0)).normalize();
        const lead = A.t < t0 ? -0.55 : A.t < t0 + t1 ? 0.65 : 0.25;
        W.aim = { dir: out.addScaledVector(tan, lead).normalize().toArray(), w: Math.max(0, w) };
      }
      // the torso turns into the cut
      const tw = THREE.MathUtils.lerp(A.sw.twist[0], A.sw.twist[1], THREE.MathUtils.clamp((A.t - t0) / t1, 0, 1)) * w;
      const up = new V3(0, 1, 0), left = new V3(1, 0, 0).applyQuaternion(hero.root.getWorldQuaternion(new Q()));
      hero.drive = { rot: [['spine', up, tw * 0.5], ['chest', up, tw * 0.5], ['spine', left, (A.sw.heavy ? 0.25 : 0.1) * w * Math.sin(Math.min(1, A.t / (t0 + t1)) * Math.PI)]], weapon: true };
      // the blow lands two thirds of the way through
      if (!A.hit && A.t > t0 + t1 * 0.6) {
        A.hit = true;
        const fwd = new V3(Math.sin(ctl.yaw), 0, Math.cos(ctl.yaw));
        const n = scorpions?.strike(ctl.pos, fwd, W.kind === 'staff' ? 3.2 : 2.5, W.kind === 'staff' ? -0.2 : 0.15, A.sw.heavy ? 1.6 : 1) || 0;
        audio?.shot('cloth', { vol: 0.7, rate: W.kind === 'staff' ? 0.7 : 2.0 });
        if (W.kind === 'staff') { ringT = 0; ring.position.set(ctl.pos.x + fwd.x * 0.9, world.groundHeight(ctl.pos.x + fwd.x * 0.9, ctl.pos.z + fwd.z * 0.9) + 0.06, ctl.pos.z + fwd.z * 0.9); audio?.shot('sand_burst', { vol: 0.35, rate: 1.6 }); }
        if (n) W.hitStop = A.sw.heavy ? 0.11 : 0.07;                   // the blow bites: time catches for a moment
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
      if (A.t >= T) { W.atk = null; W.comboT = 0.45; if (W.queued) { W.queued = false; this.attack(); } }
    },
  });
}
