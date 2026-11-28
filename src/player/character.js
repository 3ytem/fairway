import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clothDetail } from './clothTextures.js';

// The traveler: Blender-built skinned mesh (public/models/traveler.glb) with authored clips.
// Clip playback rates are synced to ground speed so the feet do not slide; spring bones give
// the scarf, lantern and coat tail some inertia.
const CLIP_SPEED = { walk: 1.5, run: 4.6, wade: 1.15 };

export class Character {
  async load(url) {
    const gltf = await new GLTFLoader().loadAsync(url);
    this.root = new THREE.Group();
    this.model = gltf.scene;
    this.root.add(this.model);
    this.bones = {};
    this.model.traverse((o) => {
      if (o.isBone) this.bones[o.name] = o;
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
      this.actions[clip.name] = a;
    }
    for (const n of ['jump', 'land']) if (this.actions[n]) { this.actions[n].setLoop(THREE.LoopOnce); this.actions[n].clampWhenFinished = true; }
    this.w = { idle: 1, walk: 0, run: 0, wade: 0, fall: 0, jump: 0, land: 0, swim: 0 };
    this.phase = 0;
    this.lean = 0; this.pitchLean = 0;
    this.footState = { L: false, R: false };
    this.onFoot = null;
    this.springs = this.makeSprings();
    return this;
  }

  upgradeMaterial(m) {
    const name = m.name || '';
    const cloth = { M_Coat: 'wool', M_Cape: 'wool', M_Scarf: 'knit', M_Trousers: 'wool', M_Felt: 'felt', M_Canvas: 'canvas', M_Blanket: 'knit' };
    const leather = ['M_Leather', 'M_LeatherDk', 'M_Sole'];
    const nm = new THREE.MeshStandardMaterial({
      name, color: m.color.clone(), roughness: m.roughness ?? 0.8, metalness: m.metalness ?? 0,
      vertexColors: true,
    });
    if (cloth[name]) { const t = clothDetail(cloth[name]); nm.normalMap = t.normal; nm.normalScale.set(0.6, 0.6); nm.roughnessMap = t.rough; nm.roughness = 1; }
    if (leather.includes(name)) { const t = clothDetail('leather'); nm.normalMap = t.normal; nm.normalScale.set(0.45, 0.45); nm.roughnessMap = t.rough; nm.roughness = 0.95; }
    if (name === 'M_Skin') { nm.roughness = 0.62; }
    if (name === 'M_Brass') { nm.metalness = 1; nm.roughness = 0.38; }
    if (name === 'M_Glass') {
      nm.emissive = new THREE.Color(1.0, 0.62, 0.28); nm.emissiveIntensity = 0.6; nm.roughness = 0.1;
      this.lanternMat = nm;
    }
    if (name === 'M_Eye') { nm.roughness = 0.12; }
    return nm;
  }

  makeSprings() {
    const s = [];
    const add = (name, stiff, damp, len, opts = {}) => {
      const b = this.bones[name];
      if (!b) return;
      s.push({ b, stiff, damp, tip: null, vel: new THREE.Vector3(), len, ...opts });
    };
    add('scarf_1', 60, 6, 0.14, { behindPack: false });
    add('scarf_2', 28, 4.0, 0.18, { behindPack: true });
    add('scarf_3', 18, 3.2, 0.17, { behindPack: true });
    add('scarf_4', 12, 2.6, 0.2, { behindPack: true });
    add('lantern', 22, 2.2, 0.12, {});
    add('skirt_B', 70, 9, 0.5, { limit: 0.5 });
    return s;
  }

  // ctl: Controller, dt seconds
  update(dt, ctl, wind) {
    const sp = ctl.speed;
    const air = !ctl.grounded && !ctl.swimming;
    const wade = !ctl.swimming && ctl.wadeDepth > 0.35;
    // target weights
    const T = { idle: 0, walk: 0, run: 0, wade: 0, fall: 0, jump: 0, land: 0, swim: 0 };
    if (ctl.swimming) T.swim = 1;
    else if (air) { if (ctl.vel.y > 1.0 && ctl.airT < 0.45) T.jump = 1; else T.fall = 1; }
    else if (wade && sp > 0.2) T.wade = 1;
    else {
      const wk = THREE.MathUtils.smoothstep(sp, 0.08, 0.9);
      const rk = THREE.MathUtils.smoothstep(sp, 2.2, 4.2);
      T.idle = 1 - wk; T.walk = wk * (1 - rk); T.run = wk * rk;
    }
    if (ctl.events.includes('land')) { this.landT = 0; this.landK = ctl.landImpact; }
    if (this.landT !== undefined && !air) {
      this.landT += dt;
      const k = Math.max(0, 1 - this.landT / 0.45) * THREE.MathUtils.clamp(this.landK * 1.6 + 0.25, 0, 1) * (1 - THREE.MathUtils.smoothstep(sp, 1.0, 4.0) * 0.6);
      if (k <= 0) this.landT = undefined;
      else {
        for (const n in T) T[n] *= 1 - k;
        T.land = k;
        if (this.landT < dt * 1.5) { const a = this.actions.land; a.reset(); a.play(); }
      }
    }
    if (ctl.events.includes('jump')) { const a = this.actions.jump; a.reset(); a.play(); }
    const rate = air ? 10 : 7;
    let tot = 0;
    for (const n in this.w) { this.w[n] += (T[n] - this.w[n]) * (1 - Math.exp(-dt * rate)); tot += this.w[n]; }
    for (const n in this.w) {
      const a = this.actions[n]; if (!a) continue;
      a.setEffectiveWeight(this.w[n] / Math.max(tot, 1e-3));
    }
    // locomotion clips share one phase so walk/run blends stay in step
    const cyc = this.w.run > this.w.walk ? this.actions.run : this.actions.walk;
    const spd = Math.max(sp, 0.2);
    for (const n of ['walk', 'run', 'wade']) {
      const a = this.actions[n]; if (!a) continue;
      a.timeScale = spd / CLIP_SPEED[n];
    }
    const lead = this.w.run > this.w.walk ? 'run' : 'walk';
    const other = lead === 'run' ? 'walk' : 'run';
    const la = this.actions[lead], oa = this.actions[other];
    if (la && oa) oa.time = (la.time / la.getClip().duration) * oa.getClip().duration;
    if (this.actions.swim) this.actions.swim.timeScale = ctl.swimming ? THREE.MathUtils.lerp(0.55, 1.25, Math.min(1, sp / 2.2)) : 1;

    this.mixer.update(dt);

    // body lean into turns and acceleration
    const leanT = THREE.MathUtils.clamp(-(ctl.turnRate || 0) * sp * 0.025, -0.22, 0.22);
    this.lean += (leanT - this.lean) * (1 - Math.exp(-dt * 6));
    this.root.position.copy(ctl.pos);
    this.root.rotation.set(0, ctl.yaw, 0);
    this.model.rotation.set(0, 0, this.lean);

    this.root.updateMatrixWorld(true);
    this.updateSprings(dt, ctl, wind);
    this.detectFootsteps(ctl);
    if (this.lanternMat) this.lanternMat.emissiveIntensity = 0.55 + 0.08 * Math.sin(performance.now() * 0.013) * Math.sin(performance.now() * 0.0071);
  }

  updateSprings(dt, ctl, wind) {
    const tmpH = new THREE.Vector3(), tmpT = new THREE.Vector3(), q = new THREE.Quaternion(), pq = new THREE.Quaternion();
    const inv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    const sdt = Math.min(dt, 1 / 30);
    for (const s of this.springs) {
      const b = s.b;
      b.updateMatrixWorld(true);
      b.getWorldPosition(tmpH);
      // animated tip: bone points along its local +Y
      const animTip = new THREE.Vector3(0, s.len, 0).applyMatrix4(b.matrixWorld);
      if (!s.tip) { s.tip = animTip.clone(); continue; }
      const f = animTip.clone().sub(s.tip).multiplyScalar(s.stiff);
      if (wind && s.b.name.startsWith('scarf')) f.addScaledVector(wind, 1.0);
      f.y -= s.b.name === 'lantern' ? 3 : 1.5;
      s.vel.addScaledVector(f, sdt);
      s.vel.multiplyScalar(Math.exp(-s.damp * sdt));
      s.tip.addScaledVector(s.vel, sdt);
      // keep length
      tmpT.copy(s.tip).sub(tmpH).setLength(s.len); s.tip.copy(tmpH).add(tmpT);
      // keep the scarf behind the pack
      if (s.behindPack) {
        const local = s.tip.clone().applyMatrix4(inv);
        if (local.y < 1.56 && local.z > -0.47) { local.z = -0.47; s.tip.copy(local.applyMatrix4(this.root.matrixWorld)); }
      }
      // rotate the bone so it points at the simulated tip
      const from = animTip.clone().sub(tmpH).normalize();
      const to = s.tip.clone().sub(tmpH).normalize();
      let ang = from.angleTo(to);
      if (s.limit && ang > s.limit) { to.lerp(from, 1 - s.limit / ang).normalize(); }
      q.setFromUnitVectors(from, to);
      b.getWorldQuaternion(pq);
      const newWorld = q.multiply(pq);
      const parentQ = new THREE.Quaternion();
      b.parent.getWorldQuaternion(parentQ);
      b.quaternion.copy(parentQ.invert().multiply(newWorld));
      b.updateMatrixWorld(true);
    }
  }

  detectFootsteps(ctl) {
    if (!ctl.grounded || ctl.speed < 0.3) { this.footState.L = this.footState.R = false; return; }
    for (const side of ['L', 'R']) {
      const toe = this.bones[`foot.${side}`];
      if (!toe) continue;
      const p = new THREE.Vector3(); toe.getWorldPosition(p);
      const h = p.y - ctl.pos.y;
      const down = h < 0.105;
      if (down && !this.footState[side]) this.onFoot?.(side, p, ctl);
      this.footState[side] = down;
    }
  }
}
