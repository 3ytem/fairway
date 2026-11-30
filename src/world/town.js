import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { patchMaterial } from './atmosphere.js';

// The town (blender/town.py -> models/town.glb + town.json): German half-timbered houses round a paved square
// with a fountain, and a few at the desert outpost. The houses are closed from outside (their windows are
// fogged glass, warm at dusk); their doors lead into interiors that stand somewhere else entirely, high above
// the town, so they can carry far more detail than a room seen through a wall. Going through a door is a fade
// to black (main.js); this module says where the doors are, puts you in the room or back on the doorstep,
// and holds the room's floor, walls, furniture, camera and lights while you are in it.
const INT_Y = 600;     // the interiors hang this high over the town (nothing else is up there)

export async function makeTown(asset, scene, world) {
  const [gltf, spec] = await Promise.all([
    new GLTFLoader().loadAsync(asset('models/town.glb')),
    fetch(asset('models/town.json')).then((r) => r.json()),
  ]);
  const src = {}; for (const o of gltf.scene.children) src[o.name] = o;
  const done = new Set(), fireMats = [], lampMats = [], winOut = [], winIn = [];
  gltf.scene.traverse((c) => {
    if (!c.isMesh) return; c.castShadow = true; c.receiveShadow = true;
    for (const m of [].concat(c.material)) if (m.isMeshStandardMaterial && !done.has(m)) {
      done.add(m);
      if (/fire/i.test(m.name)) { m.emissive = new THREE.Color(1.0, 0.55, 0.18); m.emissiveIntensity = 3; m.toneMapped = false; fireMats.push(m); }
      if (/lamp glass/i.test(m.name)) { m.emissive = new THREE.Color(1.0, 0.7, 0.35); lampMats.push(m); }
      if (/window fog/i.test(m.name)) { m.emissive = new THREE.Color(1.0, 0.68, 0.32); m.emissiveIntensity = 0; winOut.push(m); }
      if (/window day/i.test(m.name)) { m.emissive = new THREE.Color(0.86, 0.92, 1.0); m.emissiveIntensity = 1; winIn.push(m); }
      if (/water/i.test(m.name)) { m.roughness = 0.08; m.metalness = 0.1; }
      patchMaterial(m, world.D.textures.bake, world.D.half, { key: 'house', aoStrength: '0.0' });
    }
  });
  const D = world.D, H = spec.houses, I = spec.interiors;
  const group = new THREE.Group(); group.name = 'town'; scene.add(group);
  const inner = new THREE.Group(); inner.name = 'interiors'; scene.add(inner);
  // level the ground over a (rotated) rectangle to height y, blended out over a margin
  const level = (x, z, yaw, hx, hz, y, margin = 4) => {
    const N = D.N, half = D.half, cell = D.cell, c = Math.cos(yaw), s = Math.sin(yaw), R = Math.hypot(hx, hz) + margin;
    const i0 = Math.max(0, Math.floor((x - R + half) / cell)), i1 = Math.min(N - 1, Math.ceil((x + R + half) / cell));
    const j0 = Math.max(0, Math.floor((z - R + half) / cell)), j1 = Math.min(N - 1, Math.ceil((z + R + half) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const wx = -half + i * cell - x, wz = -half + j * cell - z;
      const lx = Math.abs(wx * c - wz * s), lz = Math.abs(wx * s + wz * c);
      const k = 1 - THREE.MathUtils.smoothstep(Math.max(lx - hx, lz - hz, 0), 0, margin);
      if (k > 0) D.H[j * N + i] += (y - D.H[j * N + i]) * k;
    }
  };
  const meanGround = (x, z, hx, hz) => {
    let s = 0, n = 0;
    for (let a = -1; a <= 1; a += 0.5) for (let b = -1; b <= 1; b += 0.5) { s += world.groundHeight(x + a * hx, z + b * hz); n++; }
    return s / n;
  };
  const things = [];
  // yaw 0: the front (and the door) faces +z
  const place = (name, x, z, yaw, y) => {
    const S = H[name], s0 = src[name]; if (!S || !s0) return null;
    const root = new THREE.Group(); root.position.set(x, y, z); root.rotation.y = yaw; group.add(root);
    root.add(s0.clone(true));
    const t = { name, x, y, z, yaw, S, root, cos: Math.cos(yaw), sin: Math.sin(yaw) };
    things.push(t); return t;
  };
  const Z = world.meta.zones || {};
  const [cx, cz] = Z.village || [130, 190];
  // the square: levelled and paved, the houses shoulder to shoulder round three sides, open to the west
  const y0 = meanGround(cx, cz, 18, 16);
  level(cx, cz, 0, 28, 25, y0, 8);
  const sq = place('Town_Square', cx, cz, 0, y0);
  const N0 = cz - 15 - 4.1, S0 = cz + 15 + 4.1, E0 = cx + 18 + 4.1;
  for (const [nm, dx] of [['Town_Turret', -13.5], ['Town_House', -6.8], ['Town_Tavern', 2.4], ['Town_House_B', 11.6]]) place(nm, cx + dx, N0 + (nm === 'Town_Turret' ? 0.5 : 0), 0, y0);
  for (const [nm, dx] of [['Town_House_C', -10], ['Town_House_B', -3.8], ['Town_House', 2.4], ['Town_House_C', 8.6]]) place(nm, cx + dx, S0, Math.PI, y0);
  for (const [nm, dz] of [['Town_House', -9.4], ['Town_House_C', -3.2], ['Town_House_B', 6.0]]) place(nm, E0, cz + dz, -Math.PI / 2, y0);
  place('Town_Fountain', cx, cz, 0, y0); place('Town_Well', cx - 12, cz + 8, 0.3, y0);
  // the desert outpost: two houses and a well, each on its own levelled ground
  const o = Z.outpost || [160, -170];
  for (const [nm, dx, dz, yaw, hx, hz] of [['Town_House_B', 0, 0, 0.4, 3.1, 4.1], ['Town_House', 12, 7, -0.9, 3.1, 4.1], ['Town_Well', 5, 4, 0, 1.2, 1.2]]) {
    const y = meanGround(o[0] + dx, o[1] + dz, hx, hz);
    level(o[0] + dx, o[1] + dz, yaw, hx + 0.8, hz + 0.8, y);
    place(nm, o[0] + dx, o[1] + dz, yaw, y);
  }
  D.refresh({ height: true, mask: false });
  world.flora?.refresh?.();
  // the interiors, side by side up in the sky over the town
  const rooms = {};
  let ix = cx - 30;
  for (const nm of Object.keys(I)) {
    const R = I[nm], s0 = src[nm]; if (!s0) continue;
    const ob = s0.clone(true); ob.position.set(ix + R.half[0], INT_Y, cz); inner.add(ob);
    rooms[nm] = { name: nm, R, ob, x: ix + R.half[0], y: INT_Y, z: cz };
    ix += R.half[0] * 2 + 12;
  }
  inner.visible = false;
  // two lights, hung in whichever room the traveler is in: the lamp over the table, and the hearth's glow
  const lamp = new THREE.PointLight(0xffb36b, 0, 11, 2), hearth = new THREE.PointLight(0xff7a2a, 0, 8, 2);
  lamp.castShadow = false; hearth.castShadow = false;
  inner.add(lamp, hearth);

  const local = (h, p) => { const dx = p.x - h.x, dz = p.z - h.z; return { x: dx * h.cos - dz * h.sin, z: dx * h.sin + dz * h.cos }; };
  const toWorld = (h, lx, lz) => ({ x: h.x + lx * h.cos + lz * h.sin, z: h.z - lx * h.sin + lz * h.cos });
  const pushBox = (l, hx, hz, r) => {
    const ex = hx + r - Math.abs(l.x), ez = hz + r - Math.abs(l.z);
    if (ex <= 0 || ez <= 0) return false;
    if (ex < ez) l.x = Math.sign(l.x || 1) * (hx + r); else l.z = Math.sign(l.z || 1) * (hz + r);
    return true;
  };
  let room = null, from = null;           // the room you are in, and the house you came in by
  const doorSpot = (h) => { const d = h.S.door; const w = toWorld(h, d[0], d[1] + 0.25); return { x: w.x, y: h.y, z: w.z, yaw: h.yaw + Math.PI }; };
  const inRoom = (r, x, z, py) => Math.abs(x - r.x) < r.R.half[0] + 0.6 && Math.abs(z - r.z) < r.R.half[1] + 0.6 && py > r.y - 4 && py < r.y + 8;

  return {
    group, inner, houses: things, rooms, INT_Y,
    get inside() { return room; },
    get from() { return from; },
    // what F would do here: go in at a door, or out of the room you are in
    near(p) {
      if (room) {
        const e = room.R.exit, dx = p.x - (room.x + e[0]), dz = p.z - (room.z + e[2]);
        return Math.hypot(dx, dz) < 1.3 ? { kind: 'exit' } : null;
      }
      for (const h of things) {
        if (!h.S.interior || !rooms[h.S.interior] || Math.abs(p.x - h.x) > 12 || Math.abs(p.z - h.z) > 12) continue;
        const s = doorSpot(h);
        if (Math.hypot(p.x - s.x, p.z - s.z) < 1.4 && Math.abs(p.y - h.y) < 1.5) return { kind: 'enter', house: h, spot: s };
      }
      return null;
    },
    // through the door: the spot (and facing) to put the traveler at, on the other side
    enter(h) {
      const r = rooms[h.S.interior]; room = r; from = h; inner.visible = true;
      const R = r.R, L = R.lights;
      const lp = L.find((l) => l[4] !== 'fire') || L[0], fp = L.find((l) => l[4] === 'fire');
      lamp.position.set(r.x + lp[0], r.y + lp[1], r.z + lp[2]);
      if (fp) hearth.position.set(r.x + fp[0], r.y + fp[1], r.z + fp[2]);
      return { x: r.x + R.spawn[0], y: r.y, z: r.z + R.spawn[2], yaw: R.spawnYaw };
    },
    leave() {
      const h = from; room = null; inner.visible = false;
      const s = doorSpot(h);
      // a step out from the door, facing the street
      return { x: s.x + Math.sin(h.yaw) * 1.2, y: h.y, z: s.z + Math.cos(h.yaw) * 1.2, yaw: h.yaw };
    },
    floorAt(x, z, py) {
      if (room && inRoom(room, x, z, py ?? room.y)) return room.y;
      if (Math.abs(x - sq.x) < 21 && Math.abs(z - sq.z) < 19 && (py ?? sq.y) < sq.y + 3) return sq.y + 0.05;
      return null;
    },
    collide(pos, r) {
      if (room) {
        const R = room.R, l = { x: pos.x - room.x, z: pos.z - room.z };
        const hx = R.half[0] - 0.2 - r, hz = R.half[1] - 0.2 - r;
        l.x = THREE.MathUtils.clamp(l.x, -hx, hx); l.z = THREE.MathUtils.clamp(l.z, -hz, hz);
        for (const [fx, fz, fr] of R.furn) {
          const dx = l.x - fx, dz = l.z - fz, d = Math.hypot(dx, dz), m = fr + r;
          if (d < m && d > 1e-5) { l.x = fx + dx / d * m; l.z = fz + dz / d * m; }
        }
        pos.x = room.x + l.x; pos.z = room.z + l.z;
        return;
      }
      for (const h of things) {
        const S = h.S; if (S.flat || Math.abs(pos.x - h.x) > 16 || Math.abs(pos.z - h.z) > 16 || pos.y > h.y + 6) continue;
        const l = local(h, pos);
        let moved = false;
        if (S.round) {
          const d = Math.hypot(l.x, l.z), m = S.round + r;
          if (d < m && d > 1e-5) { l.x *= m / d; l.z *= m / d; moved = true; }
        } else moved = pushBox(l, S.half[0], S.half[1], r);
        if (moved) { const w = toWorld(h, l.x, l.z); pos.x = w.x; pos.z = w.z; }
      }
    },
    // the camera stays in the room; outside, it is kept out of the houses (it comes in front of the wall)
    cameraClip(f, cam) {
      if (room) {
        const R = room.R, m = 0.3;
        cam.x = THREE.MathUtils.clamp(cam.x, room.x - R.half[0] + m, room.x + R.half[0] - m);
        cam.z = THREE.MathUtils.clamp(cam.z, room.z - R.half[1] + m, room.z + R.half[1] - m);
        cam.y = THREE.MathUtils.clamp(cam.y, room.y + 0.5, room.y + R.ceil - 0.45);
        return;
      }
      for (const h of things) {
        const S = h.S; if (S.flat || S.round || Math.abs(cam.x - h.x) > 16 || Math.abs(cam.z - h.z) > 16 || cam.y > h.y + S.top) continue;
        const hx = S.half[0] + 0.15, hz = S.half[1] + (cam.y > h.y + 3.2 ? 0.75 : 0.15);   // the jettied storeys reach out over the street
        const lc = local(h, cam); if (Math.abs(lc.x) > hx || Math.abs(lc.z) > hz) continue;
        const lf = local(h, f); if (Math.abs(lf.x) < hx && Math.abs(lf.z) < hz) continue;
        // where the line from the traveler to the camera enters the box
        let t = 1;
        const dx = lc.x - lf.x, dz = lc.z - lf.z;
        for (const [p, d, e] of [[lf.x, dx, hx], [lf.z, dz, hz]]) {
          if (Math.abs(d) < 1e-6) continue;
          const tt = ((d > 0 ? -e : e) - p) / d;
          if (tt > 0 && tt < t) {
            const q = (p === lf.x ? lf.z + dz * tt : lf.x + dx * tt), qe = (p === lf.x ? hz : hx);
            if (Math.abs(q) <= qe + 1e-3) t = tt;
          }
        }
        t = Math.max(0, t - 0.04);
        cam.x = f.x + (cam.x - f.x) * t; cam.y = f.y + (cam.y - f.y) * t; cam.z = f.z + (cam.z - f.z) * t;
      }
    },
    update(dt, player, glow = 0) {
      const t = performance.now() * 0.001;
      const fl = 0.8 + 0.2 * Math.sin(t * 9.1) * Math.sin(t * 4.3) + 0.08 * Math.sin(t * 17);
      for (const m of fireMats) m.emissiveIntensity = 3.2 * fl;
      for (const m of winOut) m.emissiveIntensity = 1.7 * glow;
      for (const m of winIn) m.emissiveIntensity = 0.15 + 1.0 * (1 - glow);
      for (const m of lampMats) m.emissiveIntensity = room ? 1.8 : 0.15 + 1.8 * glow;
      lamp.intensity = room ? 16 : 0;
      hearth.intensity = room ? 10 * fl : 0;
    },
  };
}
