import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { patchMaterial } from './atmosphere.js';

// Villages from the house kit (blender/houses.py -> models/houses.glb + houses.json). You can walk into the
// houses: the ground is levelled under each one, its door swings open as you come to it and shut behind
// you, the walls (with their doorway left open) and the furniture are solid, the floor carries you, a warm
// lamp lights the room you are in, the hearth fire flickers, and the camera stays inside with you.
const DOOR_OPEN = 1.75;    // radians the door swings in

export async function makeVillages(asset, scene, world) {
  const [gltf, spec] = await Promise.all([
    new GLTFLoader().loadAsync(asset('models/houses.glb')),
    fetch(asset('models/houses.json')).then((r) => r.json()),
  ]);
  const src = {}; for (const o of gltf.scene.children) src[o.name] = o;
  const done = new Set(), fireMats = [];
  gltf.scene.traverse((c) => {
    if (!c.isMesh) return; c.castShadow = true; c.receiveShadow = true;
    for (const m of [].concat(c.material)) if (m.isMeshStandardMaterial && !done.has(m)) {
      done.add(m);
      if (/fire/i.test(m.name)) { m.emissive = new THREE.Color(1.0, 0.55, 0.18); m.emissiveIntensity = 3; m.toneMapped = false; fireMats.push(m); }
      if (/lamp glass/i.test(m.name)) { m.emissive = new THREE.Color(1.0, 0.7, 0.35); m.emissiveIntensity = 1.2; }
      patchMaterial(m, world.D.textures.bake, world.D.half, { key: 'house', aoStrength: '0.0' });
    }
  });
  const D = world.D;
  const group = new THREE.Group(); scene.add(group);
  const houses = [];
  // level the ground under a footprint (and blend it out over a margin) to height y
  const level = (x, z, yaw, hx, hz, y, margin = 3) => {
    const N = D.N, half = D.half, cell = D.cell, c = Math.cos(yaw), s = Math.sin(yaw), R = Math.hypot(hx, hz) + margin;
    const i0 = Math.max(0, Math.floor((x - R + half) / cell)), i1 = Math.min(N - 1, Math.ceil((x + R + half) / cell));
    const j0 = Math.max(0, Math.floor((z - R + half) / cell)), j1 = Math.min(N - 1, Math.ceil((z + R + half) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const wx = -half + i * cell - x, wz = -half + j * cell - z;
      const lx = Math.abs(wx * c - wz * s), lz = Math.abs(wx * s + wz * c);
      const out = Math.max(lx - hx, lz - hz, 0);
      const k = 1 - THREE.MathUtils.smoothstep(out, 0, margin);
      if (k > 0) D.H[j * N + i] += (y - D.H[j * N + i]) * k;
    }
  };
  const place = (name, x, z, yaw = 0) => {
    const S = spec[name], s0 = src[name]; if (!S || !s0) return;
    const [hx, hz] = S.half;
    // the level: the mean of the ground under the footprint
    let sum = 0, n = 0;
    for (let a = -1; a <= 1; a += 0.5) for (let b = -1; b <= 1; b += 0.5) {
      const lx = a * hx, lz = b * hz; sum += world.groundHeight(x + lx * Math.cos(yaw) + lz * Math.sin(yaw), z - lx * Math.sin(yaw) + lz * Math.cos(yaw)); n++;
    }
    const y = sum / n;
    level(x, z, yaw, hx, hz, y);
    const root = new THREE.Group(); root.position.set(x, y, z); root.rotation.y = yaw; group.add(root);
    root.add(s0.clone(true));
    let door = null;
    if (S.door && src[S.door.name]) {
      door = src[S.door.name].clone(true); door.position.set(...S.door.hinge); root.add(door);
    }
    houses.push({ name, x, y, z, yaw, S, root, door, open: 0, cos: Math.cos(yaw), sin: Math.sin(yaw) });
  };
  // the village in the meadow, and a desert outpost on the edge of the dunes
  const Z = world.meta.zones || {};
  const v = Z.village || [130, 190];
  const ring = [['House_Cottage', -17, -11, 0.2], ['House_Adobe', 0, -18, 0.0], ['House_Tower', 16, -12, -0.4], ['House_Cottage', 19, 7, -1.6],
    ['House_Adobe', 12, 20, Math.PI + 0.3], ['House_Cottage', -6, 21, Math.PI], ['House_Tower', -21, 10, 1.5], ['House_Adobe', -25, -2, 1.2]];
  for (const [nm, dx, dz, yaw] of ring) place(nm, v[0] + dx, v[1] + dz, yaw);
  place('Well', v[0], v[1], 0); place('Stall', v[0] + 6, v[1] - 6, 0.6); place('Stall', v[0] - 7, v[1] + 5, Math.PI + 0.3);
  const o = Z.outpost || [160, -170];
  place('House_Adobe', o[0], o[1], 0.4); place('House_Adobe', o[0] + 12, o[1] + 7, -0.9); place('House_Tower', o[0] - 5, o[1] + 13, 0.2); place('Well', o[0] + 5, o[1] + 4, 0);
  // the levelled ground goes to the GPU, the shading and the shore are worked out again, the grass re-placed
  D.refresh({ height: true, mask: false });
  world.flora?.refresh?.();
  // one warm lamp, hung in whichever house the traveler is in
  const lamp = new THREE.PointLight(0xffb070, 0, 9, 2); scene.add(lamp);
  const local = (h, p) => { const dx = p.x - h.x, dz = p.z - h.z; return { x: dx * h.cos - dz * h.sin, z: dx * h.sin + dz * h.cos }; };
  const toWorld = (h, lx, lz) => ({ x: h.x + lx * h.cos + lz * h.sin, z: h.z - lx * h.sin + lz * h.cos });
  const insideOf = (h, p, m = 0) => { const I = h.S.interior; if (!I) return false; const l = local(h, p); return l.x > I.x0 - m && l.x < I.x1 + m && l.z > I.z0 - m && l.z < I.z1 + m && p.y > h.y - 1 && p.y < h.y + I.ceil; };
  const pushSeg = (l, ax, az, bx, bz, r) => {
    const abx = bx - ax, abz = bz - az, t = THREE.MathUtils.clamp(((l.x - ax) * abx + (l.z - az) * abz) / (abx * abx + abz * abz + 1e-9), 0, 1);
    const cx = ax + abx * t, cz = az + abz * t, dx = l.x - cx, dz = l.z - cz, d = Math.hypot(dx, dz);
    if (d < r && d > 1e-6) { l.x = cx + dx / d * r; l.z = cz + dz / d * r; return true; }
    return false;
  };
  // push a circle (l, radius r) out of a wall slab: the segment a-b thickened by wt each side, square ends
  const pushSlab = (l, ax, az, bx, bz, wt, r) => {
    const ux = bx - ax, uz = bz - az, L = Math.hypot(ux, uz); if (L < 1e-6) return false;
    const tx = ux / L, tz = uz / L, nx = -tz, nz = tx;
    const px = l.x - ax, pz = l.z - az;
    const along = px * tx + pz * tz, across = px * nx + pz * nz;
    // closest point on the rectangle [0, L] x [-wt, wt]
    const ca = THREE.MathUtils.clamp(along, 0, L), cc = THREE.MathUtils.clamp(across, -wt, wt);
    const dx = along - ca, dc = across - cc, d = Math.hypot(dx, dc);
    if (d >= r) return false;
    if (d > 1e-6) { const k = (r - d) / d; const na = along + dx * k, nc = across + dc * k; l.x = ax + tx * na + nx * nc; l.z = az + tz * na + nz * nc; }
    else { const nc = across >= 0 ? wt + r : -wt - r; l.x = ax + tx * along + nx * nc; l.z = az + tz * along + nz * nc; }
    return true;
  };
  let inHouse = null;
  return {
    group, houses,
    get inside() { return inHouse; },
    // the floor under (x, z) when inside a house
    floorAt(x, z, py) {
      for (const h of houses) if (h.S.interior && Math.abs(x - h.x) < 9 && Math.abs(z - h.z) < 9 && insideOf(h, { x, z, y: py ?? h.y }, 0.05)) return h.y + h.S.interior.floor;
      return null;
    },
    collide(pos, r) {
      for (const h of houses) {
        if (Math.abs(pos.x - h.x) > 12 || Math.abs(pos.z - h.z) > 12 || pos.y > h.y + 4) continue;
        const l = local(h, pos), S = h.S, wt = (S.wallT || 0.3) / 2;
        let moved = false;
        // walls are slabs (square ends at the doorways, so the full opening is free to walk through)
        for (const [ax, az, bx, bz] of S.segs) moved = pushSlab(l, ax, az, bx, bz, wt, r) || moved;
        for (const [fx, fz, fr] of S.furn) {
          if (fr <= 0) continue;
          const dx = l.x - fx, dz = l.z - fz, d = Math.hypot(dx, dz), m = fr + r;
          if (d < m && d > 1e-5) { l.x = fx + dx / d * m; l.z = fz + dz / d * m; moved = true; }
        }
        for (const [x0, z0, x1, z1] of [...(S.block || []), ...(S.boxes || [])]) {
          const bx0 = Math.min(x0, x1) - r, bx1 = Math.max(x0, x1) + r, bz0 = Math.min(z0, z1) - r, bz1 = Math.max(z0, z1) + r;
          if (l.x > bx0 && l.x < bx1 && l.z > bz0 && l.z < bz1) {
            const e = [l.x - bx0, bx1 - l.x, l.z - bz0, bz1 - l.z], k = e.indexOf(Math.min(...e));
            if (k === 0) l.x = bx0; else if (k === 1) l.x = bx1; else if (k === 2) l.z = bz0; else l.z = bz1; moved = true;
          }
        }
        if (moved) { const w = toWorld(h, l.x, l.z); pos.x = w.x; pos.z = w.z; }
      }
    },
    // inside a house the camera stays in the room (and below the roof)
    cameraClip(focus, cam) {
      if (!inHouse) return;
      const h = inHouse, I = h.S.interior, l = local(h, cam);
      l.x = THREE.MathUtils.clamp(l.x, I.x0 + 0.25, I.x1 - 0.25); l.z = THREE.MathUtils.clamp(l.z, I.z0 + 0.25, I.z1 - 0.25);
      const w = toWorld(h, l.x, l.z); cam.x = w.x; cam.z = w.z;
      cam.y = THREE.MathUtils.clamp(cam.y, h.y + 0.6, h.y + Math.min(I.ceil, 2.9) - 0.15);
    },
    update(dt, player) {
      inHouse = null;
      for (const h of houses) {
        if (!h.door) continue;
        const hp = h.S.door.hinge, dw = h.S.door.width, w = toWorld(h, hp[0] + dw / 2, hp[2]);
        const near = Math.hypot(player.x - w.x, player.z - w.z) < 2.6 && Math.abs(player.y - h.y) < 2.5;
        h.open += ((near ? 1 : 0) - h.open) * Math.min(1, dt * (near ? 3.5 : 1.8));
        // the door swings inward (toward -z in the house frame)
        h.door.rotation.y = -DOOR_OPEN * THREE.MathUtils.smoothstep(h.open, 0, 1);
        if (insideOf(h, player)) inHouse = h;
      }
      // the lamp: eased up in the room you are in
      const want = inHouse ? 7 : 0;
      if (inHouse) { const I = inHouse.S.interior, c = toWorld(inHouse, (I.x0 + I.x1) / 2, (I.z0 + I.z1) / 2); lamp.position.set(c.x, inHouse.y + 2.1, c.z); }
      lamp.intensity += (want - lamp.intensity) * Math.min(1, dt * 3);
      lamp.visible = lamp.intensity > 0.05;
      const t = performance.now() * 0.001;
      for (const m of fireMats) m.emissiveIntensity = 2.6 + 0.8 * Math.sin(t * 9.1) * Math.sin(t * 4.3) + 0.4 * Math.sin(t * 17);
    },
  };
}
