import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { patchMaterial, atmUniforms } from './atmosphere.js';

// Giant scorpions (human sized) on the rocky edges of the wastes. They wander near their nests; a
// traveler on foot within ~30 m is noticed: a hiss, the tail goes up, the claws open, and it comes,
// fast on the sand but a little slower than a running traveler. Caught, you are thrown by a claw or
// the sting. Animation is procedural on the model's joints (blender/scorpion.py).
const TAU = Math.PI * 2;
const TELL = new THREE.Color(1.0, 0.22, 0.05), FLASH = new THREE.Color(1, 0.95, 0.9);
// the sting's tip in the sting part's own frame (blender/scorpion.py: telson curve end, Blender (x, y, z) -> three (x, z, -y))
const STING_TIP = new THREE.Vector3(-0.37, -0.234, 0);
// big now (about twice a man's length): reach and spacing scale with it
// the wastes are the deadliest place in Fairway: they see you from far, and come in numbers
const NOTICE = 48, GIVE_UP = 80, CHASE = 4.7, WANDER = 1.1, REACH = 3.6;
const CLAW_HIT = 0.55, CLAW_T = 0.95, STING_HIT = 0.78, STING_T = 1.3;   // wind-ups you can read

export async function makeScorpions(asset, scene, world, audio) {
  const nests = world.meta2?.nests || [];
  if (!nests.length) return null;
  const gltf = await new GLTFLoader().loadAsync(asset('models/scorpion.glb'));
  gltf.scene.traverse((c) => {
    if (!c.isMesh) return; c.castShadow = true; c.receiveShadow = true;
    const m = c.material; if (m.isMeshStandardMaterial && !m.userData.fw) { m.userData.fw = true; if (/chitin/i.test(m.name)) { m.roughness = 0.24; m.envMapIntensity = 1.0; m.color.setRGB(0.022, 0.018, 0.016); } if (/venom|eye/i.test(m.name)) m.emissiveIntensity = /venom/i.test(m.name) ? 2.2 : 1.6; patchMaterial(m, world.D.textures.bake, world.D.half, { key: 'scorp', aoStrength: '0.3' }); }
  });
  const list = [];
  const G = (x, z) => world.groundHeight(x, z);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (const [nx, nz] of nests) for (let k = 0; k < 4; k++) {
    const root = gltf.scene.clone(true);
    const J = (n) => root.getObjectByName(n);
    const s = {
      root, nest: [nx, nz], pos: new THREE.Vector3(nx + (rnd() - 0.5) * 30, 0, nz + (rnd() - 0.5) * 30), yaw: rnd() * TAU,
      speed: 0, mode: 'wander', t: rnd() * 10, target: null, gait: rnd(), alert: 0, atk: 0, atkT: 0, cool: 0, hissT: 0, chaseT: 0,
      tail: [1, 2, 3, 4, 5].map((i) => J(`Scorp_Tail_${i}`)).concat([J('Scorp_Sting')]),
      arms: ['L', 'R'].map((L) => ({ a1: J(`Scorp_Arm_${L}_1`), a2: J(`Scorp_Arm_${L}_2`), claw: J(`Scorp_Arm_${L}_Claw`), fing: J(`Scorp_Arm_${L}_Finger`), side: L === 'L' ? 1 : -1 })),
      legs: [],
      scale: 1.65 + rnd() * 0.45,
    };
    for (const L of ['L', 'R']) for (let i = 1; i <= 4; i++) s.legs.push({ f: J(`Scorp_Leg_${L}${i}_1`), t: J(`Scorp_Leg_${L}${i}_2`), side: L === 'L' ? 1 : -1, i, ph: ((i + (L === 'L' ? 0 : 1)) % 2) * 0.5 });
    root.scale.setScalar(s.scale);
    // its own materials, so it can glow on its own: ember-red while it gathers for a blow, white when struck
    s.mats = [];
    root.traverse((c) => { if (c.isMesh && c.material?.isMeshStandardMaterial) { c.material = c.material.clone(); s.mats.push({ m: c.material, e: c.material.emissive.clone().multiplyScalar(c.material.emissiveIntensity || 1) }); c.material.emissiveIntensity = 1; } });
    s.flash = 0; s.squash = 0; s.tell = 0;
    s.pos.y = G(s.pos.x, s.pos.z);
    scene.add(root); root.visible = false;
    list.push(s);
  }
  const tmpN = new THREE.Vector3();
  const api = {
    list,
    // player: Controller; returns a hit {dir, force} when one connects
    paused: false,
    // the scorpion a swing should turn to: nearest alive within maxD and within maxAng of the facing
    nearest(P, maxD, yaw, maxAng) {
      let best = null, bd = maxD;
      for (const s of list) {
        if (!s.root.visible || s.mode === 'dead') continue;
        const dx = s.pos.x - P.x, dz = s.pos.z - P.z, d = Math.hypot(dx, dz) - s.scale * 0.6;
        if (d > bd) continue;
        let da = Math.atan2(dx, dz) - yaw; da = Math.atan2(Math.sin(da), Math.cos(da));
        if (Math.abs(da) > maxAng) continue;
        bd = d; best = { s, dx, dz, d };
      }
      return best;
    },
    // debug: bring the nearest scorpion to a spot near the traveler
    bring(P) {
      let best = null, bd = 1e18; for (const s of list) { const d = s.pos.distanceToSquared(P); if (d < bd) { bd = d; best = s; } }
      if (!best) return; const a = Math.random() * 6.28;
      best.pos.set(P.x + Math.cos(a) * 14, 0, P.z + Math.sin(a) * 14); best.pos.y = G(best.pos.x, best.pos.z); best.nest = [best.pos.x, best.pos.z]; best.mode = 'wander';
    },
    // a blow from the traveler: every scorpion within reach in front of them (within the arc) is knocked back
    // and stunned; three good blows (fewer with a heavy one) and it is dead, sinking into the sand. Returns hits.
    strike(P, dir, reach = 2.4, arc = 0.2, power = 1) {
      let n = 0;
      for (const s of list) {
        if (!s.root.visible || s.mode === 'dead') continue;
        const dx = s.pos.x - P.x, dz = s.pos.z - P.z, d = Math.hypot(dx, dz);
        if (d > reach + s.scale * 0.8 || (dx * dir.x + dz * dir.z) / Math.max(d, 1e-3) < arc) continue;
        n++; s.hp = (s.hp ?? 3) - power;
        s.kb = { x: dx / Math.max(d, 1e-3) * 7 * power, z: dz / Math.max(d, 1e-3) * 7 * power };
        s.mode = s.hp <= 0 ? 'dead' : 'stunned'; s.t = 0; s.atkT = 0; s.flash = 1; s.squash = 1; s.tell = 0;
        if (s.mode === 'dead') api.onKill?.(s);
        audio?.shot('scorp_snap', { vol: 0.9, rate: 0.6 }); audio?.shot('scorp_hiss', { vol: 0.8, rate: 1.4 });
      }
      return n;
    },
    update(dt, ctl, onFoot) {
      if (this.paused) return null;
      const P = ctl.pos;
      let hit = null;
      for (const s of list) {
        const dx = P.x - s.pos.x, dz = P.z - s.pos.z, d = Math.hypot(dx, dz);
        const near = d < 350;
        s.root.visible = near && !(s.mode === 'dead' && s.t > 3.5);
        if (!near) continue;
        s.t += dt; s.cool -= dt;
        const toP = Math.atan2(dx, dz);
        // ---- struck: knocked back, stunned a moment, or dying (it sinks into the sand and comes back later)
        if (s.kb) { s.pos.x += s.kb.x * dt; s.pos.z += s.kb.z * dt; s.kb.x *= Math.exp(-dt * 6); s.kb.z *= Math.exp(-dt * 6); if (Math.hypot(s.kb.x, s.kb.z) < 0.1) s.kb = null; }
        if (s.mode === 'stunned') { if (s.t > 0.7) { s.mode = 'chase'; s.t = 0; } }
        else if (s.mode === 'dead') {
          s.root.rotation.z = Math.min(Math.PI * 0.9, s.t * 4);
          s.root.position.set(s.pos.x, G(s.pos.x, s.pos.z) - Math.max(0, s.t - 1.2) * 0.8 + 0.3 * Math.min(1, s.t * 3), s.pos.z);
          if (s.t > 3.5) { s.root.visible = false; }
          if (s.t > 45) { s.mode = 'wander'; s.hp = 3; s.root.rotation.z = 0; s.pos.set(s.nest[0], 0, s.nest[1]); s.pos.y = G(s.pos.x, s.pos.z); }
          continue;
        }
        // ---- mind
        if (s.mode === 'wander') {
          if (!s.target || Math.hypot(s.target[0] - s.pos.x, s.target[1] - s.pos.z) < 2 || s.t > 9) {
            const a = rnd() * TAU, r = 6 + rnd() * 28; s.target = [s.nest[0] + Math.cos(a) * r, s.nest[1] + Math.sin(a) * r]; s.t = 0;
          }
          if (onFoot && d < NOTICE && Math.abs(P.y - s.pos.y) < 9) { s.mode = 'alert'; s.t = 0; s.chaseT = 0; audio?.shot('scorp_hiss', { vol: 0.9 * (1 - d / 60), rate: 0.9 + rnd() * 0.25 }); }
        } else if (s.mode === 'alert') {
          if (s.t > 0.8) { s.mode = 'chase'; s.t = 0; }
        } else if (s.mode === 'chase') {
          s.chaseT += dt;
          if (!onFoot || d > GIVE_UP || s.chaseT > 26 || Math.hypot(s.pos.x - s.nest[0], s.pos.z - s.nest[1]) > 160) { s.mode = 'wander'; s.target = null; }
          else if (d < REACH && s.cool <= 0) { s.mode = 'attack'; s.atk = rnd() < 0.55 ? 'claw' : 'sting'; s.atkT = 0; s.hitDone = false; }
          s.hissT -= dt; if (s.hissT <= 0) { s.hissT = 3 + rnd() * 4; audio?.shot('scorp_hiss', { vol: 0.5 * (1 - d / 60), rate: 1.0 + rnd() * 0.3 }); }
        } else if (s.mode === 'attack') {
          s.atkT += dt;
          // the blow is told before it comes: the claws rear back / the tail draws up, and it glows ember-red as it
          // gathers - long enough to see it and dash out of the way
          const hitAt = s.atk === 'claw' ? CLAW_HIT : STING_HIT;
          s.tell = THREE.MathUtils.smoothstep(s.atkT, 0.05, hitAt) * (s.atkT < hitAt + 0.05 ? 1 : 0);
          if (!s.hitDone && s.atkT > hitAt) {
            s.hitDone = true;
            // the claw catches you if you are within reach; the sting only if its tip actually gets to you
            const landed = s.atk === 'sting' ? (s.tipDist ?? 9) < 0.75 : d < REACH + 0.8;
            if (landed && onFoot) hit = { dir: new THREE.Vector3(dx, 0, dz).normalize(), force: s.atk === 'sting' ? 1.0 : 0.75, sting: s.atk === 'sting' };
            audio?.shot('scorp_snap', { vol: 0.8, rate: s.atk === 'sting' ? 0.8 : 1.1 });
          }
          if (s.atkT > (s.atk === 'claw' ? CLAW_T : STING_T)) { s.mode = 'chase'; s.cool = 1.4 + rnd(); s.tell = 0; }
        }
        // ---- body: turn and walk
        let wantYaw = s.yaw, wantSpeed = 0;
        if (s.mode === 'wander') { wantYaw = Math.atan2(s.target[0] - s.pos.x, s.target[1] - s.pos.z); wantSpeed = WANDER * (Math.sin(s.t * 0.7) > -0.3 ? 1 : 0); }
        else if (s.mode === 'alert' || s.mode === 'attack') { wantYaw = toP; wantSpeed = 0; }
        else if (s.mode === 'chase') {
          // it comes in twitches: a scuttling dash, a dead stop, another dash
          s.burst = (s.burst ?? 0) - dt; if (s.burst < -0.35 - rnd() * 0.4) s.burst = 0.5 + rnd() * 0.7;
          wantYaw = toP; wantSpeed = d > REACH * 0.9 ? (s.burst > 0 ? CHASE * 1.45 : 0) : 0;
        }
        let dy = wantYaw - s.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        s.yaw += THREE.MathUtils.clamp(dy, -4 * dt, 4 * dt);
        s.speed += (wantSpeed * (Math.abs(dy) < 1.2 ? 1 : 0.3) - s.speed) * Math.min(1, dt * (s.mode === 'chase' ? 12 : 5));
        s.pos.x += Math.sin(s.yaw) * s.speed * dt; s.pos.z += Math.cos(s.yaw) * s.speed * dt;
        // keep apart from the others and out of the traveler
        for (const o of list) { if (o === s || !o.root.visible) continue; const ox = s.pos.x - o.pos.x, oz = s.pos.z - o.pos.z, od = Math.hypot(ox, oz); if (od < 4.2 && od > 1e-3) { s.pos.x += ox / od * (4.2 - od) * 0.5; s.pos.z += oz / od * (4.2 - od) * 0.5; } }
        // a sting is a lunge: it closes in over its claws during the wind-up, so the tail can reach you
        const lunging = s.mode === 'attack' && s.atk === 'sting' && s.atkT < 0.5;
        if (lunging && d > 1.35) { const step = Math.min(d - 1.35, (d - 1.2) * dt / Math.max(0.08, 0.5 - s.atkT)); s.pos.x += dx / d * step; s.pos.z += dz / d * step; }
        const keep = s.mode === 'attack' && s.atk === 'sting' ? 1.2 : 2.3;
        if (d < keep && d > 1e-3) { s.pos.x -= dx / d * (keep - d); s.pos.z -= dz / d * (keep - d); }
        s.pos.y = G(s.pos.x, s.pos.z);
        // ---- pose: stand on the slope, gait, tail and claws
        world.groundNormal(s.pos.x, s.pos.z, tmpN);
        const fwd = new THREE.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw));
        const pitch = Math.atan2(-tmpN.dot(fwd), tmpN.y), roll = Math.atan2(tmpN.dot(new THREE.Vector3(fwd.z, 0, -fwd.x)), tmpN.y);
        s.gait += dt * s.speed * 1.35;
        const moving = Math.min(1, s.speed / 1.0);
        s.root.position.set(s.pos.x, s.pos.y + Math.abs(Math.sin(s.gait * TAU)) * 0.02 * moving, s.pos.z);
        // model forward is +X: yaw so +X points along the heading
        s.root.rotation.set(roll * 0.8, s.yaw - Math.PI / 2, pitch * 0.8, 'YXZ');
        // struck: a squash and a white flash; gathering: an ember glow
        s.flash *= Math.exp(-dt * 14); s.squash *= Math.exp(-dt * 10);
        const sq = s.squash * Math.sin(s.squash * 9);
        s.root.scale.set(s.scale * (1 + 0.12 * sq), s.scale * (1 - 0.14 * sq), s.scale * (1 + 0.12 * sq));
        const nk = 1 - 0.8 * atmUniforms().uNight.value;      // (night opens the exposure up: the glow would blaze)
        for (const M of s.mats) M.m.emissive.copy(M.e).add(TELL.clone().multiplyScalar(s.tell * 0.32 * nk * (0.7 + 0.3 * Math.sin(s.atkT * 40)))).add(FLASH.clone().multiplyScalar(s.flash * 0.55 * nk));
        for (const L of s.legs) {
          const ph = (s.gait + L.ph) * TAU;
          const swing = Math.sin(ph) * 0.38 * moving, lift = Math.max(0, Math.cos(ph)) * 0.45 * moving;
          L.f.rotation.set(L.side * lift, swing * (L.i <= 2 ? 1 : 0.8), 0);
          L.t.rotation.set(-L.side * lift * 0.6, 0, 0);
        }
        s.alert += ((s.mode === 'wander' ? 0 : 1) - s.alert) * Math.min(1, dt * 4);
        const breathe = Math.sin(s.t * 1.7) * 0.04;
        // the tail: carried low and curled when calm, high and coiled over the back when roused; the sting lashes forward to strike
        let strike = 0;
        if (s.mode === 'attack' && s.atk === 'sting') { const u = s.atkT / STING_T; strike = THREE.MathUtils.smoothstep(u, 0.1, 0.45) * (1 - THREE.MathUtils.smoothstep(u, 0.62, 1.0)); }
        s.tail.forEach((seg, k) => {
          const curl = THREE.MathUtils.lerp(0.22, 0.7, s.alert) + breathe + Math.sin(s.t * 2.3 + k) * 0.03 + (s.alert > 0.5 ? Math.sin(s.t * 13 + k) * 0.015 : 0);
          seg.rotation.set(0, Math.sin(s.t * 0.9 + k * 0.6) * 0.06 * (1 - s.alert * 0.5), -(k === 0 ? curl * 0.8 : curl));
        });
        // the strike: bend the tail (CCD, in its own plane, the base turning toward you) so the sting's tip
        // drives at the traveler's chest, blended in and out with the strike
        s.root.updateMatrixWorld(true);
        const chest = new THREE.Vector3(P.x, P.y + 1.15, P.z);
        const tipW = () => STING_TIP.clone().applyMatrix4(s.tail[s.tail.length - 1].matrixWorld);
        if (strike > 0.001) {
          const base = s.tail.map((g) => g.rotation.z), baseY = s.tail[0].rotation.y;
          for (let it = 0; it < 14; it++) for (let k = s.tail.length - 1; k >= 0; k--) {
            const g = s.tail[k]; g.updateMatrixWorld(true);
            const j = new THREE.Vector3().setFromMatrixPosition(g.matrixWorld);
            const ax = new THREE.Vector3(0, 0, 1).transformDirection(g.matrixWorld);
            const a = tipW().sub(j), b = chest.clone().sub(j);
            a.addScaledVector(ax, -a.dot(ax)); b.addScaledVector(ax, -b.dot(ax));
            if (a.lengthSq() < 1e-6 || b.lengthSq() < 1e-6) continue;
            let ang = a.angleTo(b); if (new THREE.Vector3().crossVectors(a, b).dot(ax) < 0) ang = -ang;
            g.rotation.z += THREE.MathUtils.clamp(ang, -1.0, 1.0);
            if (k === 0) { // the tail's root also swings sideways toward the target
              const up = new THREE.Vector3(0, 1, 0).transformDirection(g.matrixWorld);
              const a2 = tipW().sub(j), b2 = chest.clone().sub(j); a2.addScaledVector(up, -a2.dot(up)); b2.addScaledVector(up, -b2.dot(up));
              if (a2.lengthSq() > 1e-6 && b2.lengthSq() > 1e-6) { let y2 = a2.angleTo(b2); if (new THREE.Vector3().crossVectors(a2, b2).dot(up) < 0) y2 = -y2; g.rotation.y += THREE.MathUtils.clamp(y2, -0.3, 0.3); }
            }
          }
          s.tail.forEach((g, k) => { g.rotation.z = THREE.MathUtils.lerp(base[k], g.rotation.z, strike); if (k === 0) g.rotation.y = THREE.MathUtils.lerp(baseY, g.rotation.y, strike); });
          s.root.updateMatrixWorld(true);
        }
        s.tipDist = tipW().distanceTo(chest);
        // claws: held forward, opening when roused, snapping on a claw attack
        let snap = 0;
        if (s.mode === 'attack' && s.atk === 'claw') { const u = s.atkT / CLAW_T; snap = u < CLAW_HIT / CLAW_T ? -0.6 * Math.sin(Math.min(1, u / (CLAW_HIT / CLAW_T)) * Math.PI * 0.5) : Math.sin(Math.min(1, (u - CLAW_HIT / CLAW_T) * 4) * Math.PI); }
        for (const A of s.arms) {
          A.a1.rotation.set(0, A.side * (0.15 - 0.35 * snap), -0.1 * s.alert);
          A.a2.rotation.set(0, A.side * (-0.25 + 0.4 * snap) + Math.sin(s.t * 1.3 + A.side) * 0.05, 0.05 * s.alert);
          A.fing.rotation.set(0, A.side * (0.45 * s.alert * (1 - snap) + 0.05), 0);
        }
      }
      return hit;
    },
  };
  return api;
}
