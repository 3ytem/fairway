import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { genMaterial } from './genmodels.js';
// the generated, rigged horse (blender/gen_rig_horse.py): clips walk / trot / gallop / idle, made in place at these
// ground speeds (m/s) - played at speed / clipSpeed so planted hooves keep still on the ground
const RIG_SPEED = { walk: 1.8, trot: 4.2, gallop: 10.5 };
function rigHorse(rig, world) {
  const root = new THREE.Group();
  const m = SkeletonUtils.clone(rig.scene);
  m.traverse((o) => { if (o.isMesh) { o.material = genMaterial(world, 'skin'); o.castShadow = true; o.frustumCulled = false; } });
  root.add(m);
  const mixer = new THREE.AnimationMixer(m), act = {};
  for (const c of rig.animations) { const a = mixer.clipAction(c); a.play(); a.weight = c.name === 'idle' ? 1 : 0; act[c.name] = a; }
  return { root, mixer, act, rigged: true, seatY: rig.seatY };
}

// Mounts and sleds.
//   Horses stand at the stables (the town, the outpost); F to buy one (or to mount your own). Ridden with the
//   walking keys, relative to the camera: a walk, a trot, Shift to gallop. They will not go into deep water or up
//   cliffs, and deep snow tires them. F again to get down. The horse waits where you leave it.
//   Sleds lie on the snow in the Pale Teeth: F to sit in one; it runs downhill on its own, faster the steeper,
//   A / D lean it round, S drags the brake; it stops in flat or soft ground. F to get out.
// Models are built here from simple stylized shapes (flat-shaded, a few colours), legs on hinges for the gait.
const V3 = THREE.Vector3, TAU = Math.PI * 2;
const COATS = [['#6b3f24', '#1e1410'], ['#a77a45', '#3a2a1a'], ['#d8d0c2', '#8a8078'], ['#2a2422', '#141010'], ['#8a5a3a', '#e8dcc8']];
const paint = (g, c) => { const n = g.attributes.position.count, a = new Float32Array(n * 3), cc = new THREE.Color(c); for (let i = 0; i < n; i++) a.set([cc.r, cc.g, cc.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); return q; };
const MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, flatShading: true });

function horseModel(coat, mane, blanket) {
  const root = new THREE.Group();
  const part = (geos, parent = root) => { const m = new THREE.Mesh(mergeGeometries(geos), MAT); m.castShadow = true; parent.add(m); return m; };
  const S = (rx, ry, rz, x, y, z, c, seg = 10) => { const g = new THREE.SphereGeometry(1, seg, Math.round(seg * 0.7)); g.scale(rx, ry, rz); g.translate(x, y, z); return paint(g, c); };
  // body: barrel, chest, rump; a saddle with its blanket
  part([S(0.36, 0.38, 0.78, 0, 1.28, 0, coat), S(0.36, 0.4, 0.34, 0, 1.34, 0.55, coat), S(0.37, 0.4, 0.36, 0, 1.36, -0.52, coat),
    S(0.38, 0.06, 0.34, 0, 1.64, 0.02, blanket), S(0.24, 0.08, 0.26, 0, 1.71, 0.02, '#4a2e1c'), S(0.2, 0.06, 0.06, 0, 1.75, 0.22, '#4a2e1c')]);
  // neck and head (on a hinge for the nod)
  const neck = new THREE.Group(); neck.position.set(0, 1.5, 0.72); root.add(neck);
  const ng = new THREE.CylinderGeometry(0.17, 0.26, 0.85, 8); ng.rotateX(0.75); ng.translate(0, 0.3, 0.25);
  const head = new THREE.Group(); head.position.set(0, 0.62, 0.55); neck.add(head);
  part([paint(ng, coat), S(0.06, 0.38, 0.32, 0, 0.32, 0.1, mane)], neck);
  const hg = new THREE.BoxGeometry(0.22, 0.24, 0.62); hg.translate(0, -0.08, 0.2); hg.rotateX(0.95);
  const ear = (s) => { const e = new THREE.ConeGeometry(0.045, 0.16, 4); e.translate(s * 0.07, 0.2, -0.05); return paint(e, coat); };
  part([paint(hg, coat), ear(1), ear(-1), S(0.03, 0.03, 0.03, 0.1, 0.0, 0.05, '#0c0a09', 6), S(0.03, 0.03, 0.03, -0.1, 0.0, 0.05, '#0c0a09', 6), S(0.08, 0.06, 0.08, 0, -0.38, 0.42, '#2a201a', 8)], head);
  // tail
  const tail = new THREE.Group(); tail.position.set(0, 1.45, -0.85); root.add(tail);
  const tg = new THREE.ConeGeometry(0.11, 0.8, 6); tg.translate(0, -0.4, 0); part([paint(tg, mane)], tail); tail.rotation.x = 0.35;
  // legs: thigh hinge and cannon hinge, hooves
  const legs = [];
  for (const [x, z, front] of [[0.2, 0.55, 1], [-0.2, 0.55, 1], [0.2, -0.55, 0], [-0.2, -0.55, 0]]) {
    const hip = new THREE.Group(); hip.position.set(x, 1.2, z); root.add(hip);
    const ug = new THREE.CylinderGeometry(0.1, 0.075, 0.6, 6); ug.translate(0, -0.3, 0);
    part([paint(ug, coat)], hip);
    const knee = new THREE.Group(); knee.position.set(0, -0.6, 0); hip.add(knee);
    const lg = new THREE.CylinderGeometry(0.055, 0.05, 0.5, 6); lg.translate(0, -0.25, 0);
    const hoof = new THREE.CylinderGeometry(0.07, 0.08, 0.08, 6); hoof.translate(0, -0.54, 0.01);
    part([paint(lg, coat), paint(hoof, '#1c1612')], knee);
    legs.push({ hip, knee, front, side: Math.sign(x) });
  }
  return { root, neck, head, tail, legs };
}

function sledModel() {
  const root = new THREE.Group();
  const wood = '#6b4627', dark = '#3a2617', fur = '#d8cdb8';
  const geos = [];
  for (const s of [-1, 1]) {
    const pts = []; for (let k = 0; k <= 12; k++) { const u = k / 12; pts.push(new V3(s * 0.36, 0.05 + (u > 0.8 ? (u - 0.8) * 2.2 : 0) ** 1.4, -0.9 + u * 1.9)); }
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.03, 5); geos.push(paint(g, dark));
  }
  for (let k = 0; k < 7; k++) { const b = new THREE.BoxGeometry(0.82, 0.04, 0.17); b.translate(0, 0.24, -0.75 + k * 0.22); geos.push(paint(b, wood)); }
  for (const s of [-1, 1]) for (const z of [-0.6, 0.1, 0.6]) { const p = new THREE.BoxGeometry(0.05, 0.2, 0.05); p.translate(s * 0.36, 0.14, z); geos.push(paint(p, dark)); }
  const pelt = new THREE.BoxGeometry(0.7, 0.05, 0.9); pelt.translate(0, 0.28, -0.15); geos.push(paint(pelt, fur));
  const m = new THREE.Mesh(mergeGeometries(geos), MAT); m.castShadow = true; root.add(m);
  return { root };
}

export function makeMounts(scene, world, opts = {}) {
  const Z = world.meta.zones || {};
  let seed = 31; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const horses = [], sleds = [];
  const G = (x, z) => world.groundHeight(x, z);
  const addHorse = (x, z, price) => {
    const [coat, mane] = COATS[Math.floor(rnd() * COATS.length)];
    const m = opts.rig ? rigHorse(opts.rig, world) : horseModel(coat, mane, ['#8a2a1e', '#2f4a63', '#b78a42'][Math.floor(rnd() * 3)]);
    scene.add(m.root);
    const h = { ...m, pos: new V3(x, G(x, z), z), yaw: rnd() * TAU, speed: 0, ph: rnd(), owned: false, price, kind: 'horse', idleT: rnd() * 10 };
    horses.push(h); return h;
  };
  // the stables: a few horses for sale by the town and the outpost
  const near = (c, r) => { for (let k = 0; k < 40; k++) { const a = rnd() * TAU, d = r * (0.6 + rnd() * 0.4), x = c[0] + Math.cos(a) * d, z = c[1] + Math.sin(a) * d; if (G(x, z) > 1.5 && (world.D.soft?.(x, z) || 0) < 0.2) return [x, z]; } return [c[0] + r, c[1]]; };
  if (Z.village) for (let k = 0; k < 3; k++) addHorse(...near(Z.village, 70), 80 + k * 40);
  if (Z.outpost) for (let k = 0; k < 2; k++) addHorse(...near(Z.outpost, 40), 70);
  if (Z.spawn) addHorse(...near(Z.spawn, 18), 60);
  // sleds on the high snow
  if (Z.north) {
    for (let k = 0; k < 4; k++) {
      let best = null;
      for (let t = 0; t < 400 && !best; t++) { const x = Z.north[0] + (rnd() - 0.5) * 1100, z = Z.north[1] + (rnd() - 0.5) * 500; if ((world.D.soft?.(x, z) || 0) > 0.7 && G(x, z) > 60) best = [x, z]; }
      if (!best) continue;
      // the generated sled (models/gen/sled.glb, 1.9 m long) when there is one, else the built one
      const GS = world.gen?.sled;
      const m = GS ? (() => { const root = new THREE.Group(), o = new THREE.Mesh(GS.geo, GS.mat); o.scale.setScalar(1.9 / Math.max(GS.size[0], GS.size[1])); o.castShadow = true; root.add(o); return { root }; })() : sledModel();
      scene.add(m.root);
      sleds.push({ ...m, pos: new V3(best[0], G(...best), best[1]), yaw: rnd() * TAU, vel: new V3(), kind: 'sled' });
    }
  }
  const slope = (x, z) => { const e = 1.2; return new V3(G(x - e, z) - G(x + e, z), 2 * e, G(x, z - e) - G(x, z + e)).normalize(); };
  let rider = null;      // {m: horse|sled}
  const api = {
    horses, sleds,
    get riding() { return rider?.m || null; },
    // F: the nearest mount within reach (and whether it is yours / its price)
    near(p) {
      let best = null, bd = 9;
      for (const m of [...horses, ...sleds]) { const d = m.pos.distanceToSquared(p); if (d < bd) { bd = d; best = m; } }
      return best;
    },
    mount(m) { rider = { m }; m.speed = 0; if (m.vel) m.vel.set(0, 0, 0); },
    dismount() {
      const m = rider?.m; rider = null; if (!m) return null;
      const side = new V3(Math.cos(m.yaw), 0, -Math.sin(m.yaw)).multiplyScalar(1.2);
      const p = m.pos.clone().add(side); p.y = G(p.x, p.z); m.speed = 0; return p;
    },
    // where the rider sits (world), and which way they face
    seat() {
      const m = rider?.m; if (!m) return null;
      const h = m.kind === 'horse' ? (m.seatY || 1.76) : 0.3;
      return { p: new V3(0, h, m.kind === 'horse' ? 0.02 : -0.2).applyMatrix4(m.root.matrixWorld), yaw: m.yaw };
    },
    // ride: input (axis + run) relative to the camera's yaw
    update(dt, input, camYaw, night) {
      for (const h of horses) {
        const ridden = rider?.m === h;
        if (ridden) {
          const ax = input.axis(), mag = Math.min(1, Math.hypot(ax.x, ax.y));
          // reins: W urges on (a trot; with Shift a gallop, with C a walk), let go and it slows to a stand, S checks
          // it hard (and from a stand backs it up); A/D turn - sharp at a walk, wide at a gallop, on the spot when
          // standing; Space jumps when it is moving
          const gallop = input.down('ShiftLeft') || input.down('ShiftRight'), walkK = input.down('KeyC') || input.down('ControlLeft');
          const fwdIn = ax.y > 0.2, back = ax.y < -0.2;
          let top = fwdIn ? (gallop ? 10.5 : walkK ? 1.8 : 4.4) : 0;
          if (back && h.speed < 0.3) top = -1.1;
          const soft = world.D.soft?.(h.pos.x, h.pos.z) || 0; top *= 1 - 0.6 * soft;
          const acc = back ? 9 : top > h.speed ? (h.speed > 4.4 ? 3.2 : 4.5) : 3.5;
          h.speed += THREE.MathUtils.clamp(top - h.speed, -acc * dt, acc * dt);
          const maxTurn = THREE.MathUtils.lerp(2.6, 1.0, THREE.MathUtils.clamp(Math.abs(h.speed) / 10.5, 0, 1));
          const wantTurn = -ax.x * maxTurn;
          h.turn = (h.turn || 0) + THREE.MathUtils.clamp(wantTurn - (h.turn || 0), -7 * dt, 7 * dt);
          h.yaw += h.turn * dt;
          if (input.hit('Space') && !h.air && h.speed > 1.5) { h.vy = 6.2 + h.speed * 0.12; h.air = true; }
        } else { h.speed *= Math.exp(-dt * 3); h.turn = (h.turn || 0) * Math.exp(-dt * 6); }
        const f = new V3(Math.sin(h.yaw), 0, Math.cos(h.yaw));
        let mx = f.x * h.speed * dt, mz = f.z * h.speed * dt;
        // no deep water; too steep and it turns along the slope instead of stopping dead
        const nh = G(h.pos.x + mx, h.pos.z + mz), step = Math.hypot(mx, mz) + 1e-5;
        if (!h.air && (nh - h.pos.y) / step > 1.0) {
          const n = slope(h.pos.x, h.pos.z), into = mx * n.x + mz * n.z;
          if (into < 0) { mx -= n.x * into * 1.05; mz -= n.z * into * 1.05; }
          h.speed *= Math.exp(-dt * 2.5);
        }
        if (G(h.pos.x + mx, h.pos.z + mz) < -0.6) { h.speed *= Math.exp(-dt * 8); mx = mz = 0; }
        h.pos.x += mx; h.pos.z += mz;
        // a jump: up and over, landing with a dip
        if (h.air) {
          h.vy -= 20 * dt; h.pos.y += h.vy * dt;
          if (h.pos.y <= G(h.pos.x, h.pos.z) && h.vy < 0) { h.air = false; h.pos.y = G(h.pos.x, h.pos.z); h.landT = 0.35; }
        } else h.pos.y += (G(h.pos.x, h.pos.z) - h.pos.y) * Math.min(1, dt * 12);
        // gait: walk (four beats), trot (diagonal pairs), gallop (gathered, a moment of suspension)
        const spS = h.speed, sp = Math.abs(spS), gait = sp > 6.5 ? 'gallop' : sp > 2.6 ? 'trot' : 'walk';
        h.ph += dt * (gait === 'gallop' ? 2.3 : gait === 'trot' ? 1.9 : Math.max(0.15, sp * 0.55));
        const off = gait === 'gallop' ? [0.0, 0.1, 0.5, 0.6] : gait === 'trot' ? [0.0, 0.5, 0.5, 0.0] : [0.25, 0.75, 0.0, 0.5];
        const amp = Math.min(1, sp / 1.5) * (gait === 'gallop' ? 1.25 : 1);
        if (h.rigged) {
          // blend the clips by speed: idle -> walk -> trot -> gallop, each at the rate its hooves match the ground
          const w = { idle: 1 - THREE.MathUtils.smoothstep(sp, 0.05, 0.5), walk: 0, trot: 0, gallop: 0 };
          const mv = 1 - w.idle;
          const t1 = THREE.MathUtils.smoothstep(sp, 2.3, 3.0), t2 = THREE.MathUtils.smoothstep(sp, 6.0, 7.2);
          w.walk = mv * (1 - t1); w.trot = mv * t1 * (1 - t2); w.gallop = mv * t2;
          const RS = opts.rig.speeds || RIG_SPEED;
          for (const [n, a] of Object.entries(h.act)) { a.weight = w[n] ?? 0; if (RS[n]) a.timeScale = Math.sign(spS || 1) * Math.max(0.3, sp / RS[n]); }
          h.mixer.update(dt);
          const n = slope(h.pos.x, h.pos.z);
          h.landT = Math.max(0, (h.landT || 0) - dt);
          const dip = h.landT > 0 ? -0.18 * Math.sin((h.landT / 0.35) * Math.PI) : 0;
          h.root.position.set(h.pos.x, h.pos.y + dip, h.pos.z);
          // pitched along the slope (and nose up in a jump), banked into the turn
          const roll = THREE.MathUtils.clamp(-(h.turn || 0) * sp * 0.03, -0.2, 0.2);
          h.root.rotation.set(Math.atan2(-(n.x * f.x + n.z * f.z), n.y) * 0.8 - (h.air ? THREE.MathUtils.clamp(h.vy * 0.04, -0.25, 0.25) : 0), h.yaw, roll, 'YXZ');
          h.root.updateMatrixWorld(true);
          continue;
        }
        h.legs.forEach((L, i) => {
          const a = (h.ph + off[i]) * TAU;
          L.hip.rotation.x = Math.sin(a) * 0.45 * amp;
          L.knee.rotation.x = (L.front ? -1 : 1) * Math.max(0, Math.cos(a)) * 0.9 * amp * (L.front ? 1 : 0.8);
        });
        const bob = gait === 'gallop' ? Math.abs(Math.sin(h.ph * TAU)) * 0.12 : Math.abs(Math.sin(h.ph * TAU * 2)) * 0.04 * amp;
        h.idleT += dt;
        h.neck.rotation.x = (gait === 'gallop' ? Math.sin(h.ph * TAU) * 0.12 : Math.sin(h.ph * TAU * 2) * 0.05) + (sp < 0.2 ? Math.max(0, Math.sin(h.idleT * 0.3)) * 0.7 : 0);   // grazing when idle
        h.tail.rotation.z = Math.sin(h.idleT * 1.3) * 0.15; h.tail.rotation.x = 0.35 + sp * 0.04;
        const n = slope(h.pos.x, h.pos.z);
        h.root.position.set(h.pos.x, h.pos.y + bob, h.pos.z);
        h.root.rotation.set(Math.asin(THREE.MathUtils.clamp(n.z * Math.cos(h.yaw) - 0, -0.4, 0.4)) * -1 * 0 + Math.atan2(-(n.x * f.x + n.z * f.z), n.y) * 0.8, h.yaw, 0, 'YXZ');
        h.root.updateMatrixWorld(true);
      }
      for (const s of sleds) {
        const ridden = rider?.m === s;
        const n = slope(s.pos.x, s.pos.z), soft = world.D.soft?.(s.pos.x, s.pos.z) || 0;
        if (ridden) {
          // gravity down the slope; steer by leaning; brake by dragging a foot; soft deep snow bogs it down
          const down = new V3(n.x, 0, n.z).multiplyScalar(9.8);
          s.vel.add(down.multiplyScalar(dt));
          const ax = input.axis();
          s.yaw -= ax.x * dt * 1.6 * Math.min(1, s.vel.length() / 3 + 0.3);
          const f = new V3(Math.sin(s.yaw), 0, Math.cos(s.yaw));
          const along = s.vel.dot(f); const sideV = s.vel.clone().sub(f.clone().multiplyScalar(along));
          s.vel.copy(f.multiplyScalar(along)).add(sideV.multiplyScalar(Math.exp(-dt * 6)));       // the runners bite sideways
          const fric = 0.04 + (soft > 0.5 ? 0.02 : 0.45) + (ax.y < -0.3 ? 1.8 : 0);
          s.vel.multiplyScalar(Math.exp(-dt * fric));
          if (ax.y > 0.3 && s.vel.length() < 2) s.vel.add(new V3(Math.sin(s.yaw), 0, Math.cos(s.yaw)).multiplyScalar(dt * 2));   // a push with the hands
          const nx = s.pos.x + s.vel.x * dt, nz = s.pos.z + s.vel.z * dt;
          if (G(nx, nz) < -0.3) s.vel.multiplyScalar(-0.2); else { s.pos.x = nx; s.pos.z = nz; }
        } else s.vel.multiplyScalar(Math.exp(-dt * 4));
        s.pos.y = G(s.pos.x, s.pos.z) + 0.55 * soft * 0.92;      // it rides on the snow, not in it
        s.root.position.copy(s.pos);
        const f = new V3(Math.sin(s.yaw), 0, Math.cos(s.yaw)), r = new V3(Math.cos(s.yaw), 0, -Math.sin(s.yaw));
        s.root.rotation.set(Math.atan2(-(n.x * f.x + n.z * f.z), n.y), s.yaw, Math.atan2(n.x * r.x + n.z * r.z, n.y), 'YXZ');
        s.root.updateMatrixWorld(true);
      }
    },
    speedOf(m) { return m?.kind === 'sled' ? m.vel.length() : m?.speed || 0; },
    collide(pos, r) {
      for (const h of horses) {
        if (rider?.m === h) continue;
        const dx = pos.x - h.pos.x, dz = pos.z - h.pos.z, d = Math.hypot(dx, dz), m = 0.55 + r;
        if (d < m && d > 1e-4 && Math.abs(pos.y - h.pos.y) < 2) { pos.x = h.pos.x + dx / d * m; pos.z = h.pos.z + dz / d * m; }
      }
    },
  };
  api.update(0, { axis: () => ({ x: 0, y: 0 }), down: () => false }, 0);
  return api;
}
