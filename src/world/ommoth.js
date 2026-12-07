import * as THREE from 'three';
import { makeSimplex } from './noise.js';

// Ommoth, the Wandering Isle (docs/LORE.md): a turtle the size of an island that swims a slow circle round the
// archipelago. Its shell is a hill of moss, grass, boulders and trees with the town of Shellhold on top; you can
// walk on it (it carries you as it swims), climb onto it from the water up the low back rim, or land the airship on
// it. Its head rises out of the sea at the front, breathing; four great flippers row it along.
// Built here from simple stylized shapes (flat-shaded, vertex colours), in its own frame: +z forward, y up, the
// sea at y = 0.
const S = 2.6;                                     // (twice and a half the first Ommoth: an island you can get lost on)
const A = 92 * S, B = 120 * S, HS = 40 * S * 0.8, RIM = 1.6;        // shell half-width, half-length, height over the rim, rim height
const TAU = Math.PI * 2;

export function makeOmmoth(scene, world, kit) {
  const n = makeSimplex(4242);
  const root = new THREE.Group(); root.name = 'Ommoth';
  // ---- the shell's top: height over the sea at (x, z) in its own frame, or null off the shell
  const bump = (x, z) => n(x * 0.03, z * 0.03) * 2.2 + n(x * 0.09 + 5, z * 0.09) * 0.7;
  const flatAt = [];           // flattened pads for the houses
  const top = (x, z) => {
    const q = (x / A) ** 2 + (z / B) ** 2;
    if (q > 1) return null;
    let y = RIM + HS * Math.pow(1 - q, 0.62) + bump(x, z) * (1 - q);
    for (const f of flatAt) { const d = Math.hypot(x - f.x, z - f.z); if (d < f.r + 6) y = THREE.MathUtils.lerp(f.y, y, THREE.MathUtils.smoothstep(d, f.r, f.r + 6)); }
    return y;
  };
  // the town: a ring of houses round a little square near the top, a lantern tower at the crown
  const HOUSES = [];
  for (let k = 0; k < 24; k++) {
    const ring = k % 3, a = (k / 24) * TAU + 0.3 + ring * 0.4, r = [62, 98, 138][ring];
    const x = Math.cos(a) * r * 0.85, z = Math.sin(a) * r + 6;
    const q = (x / A) ** 2 + (z / B) ** 2;
    const y = RIM + HS * Math.pow(1 - q, 0.62) + bump(x, z) * (1 - q);
    flatAt.push({ x, z, y, r: 6.5 }); HOUSES.push({ x, z, y, yaw: -a + Math.PI / 2, kind: ['Town_House', 'Town_House_B', 'Town_House_C', 'Town_Bakery', 'Town_House3'][k % 5] });
  }
  flatAt.push({ x: 0, z: 6, y: RIM + HS - 1.5, r: 12 });

  // ---- shell mesh: polar grid from the crown to the rim, then a skirt of plated shell down into the water
  const RINGS = 96, SEG = 240;
  const pos = [], col = [], idx = [];
  const C = (c) => col.push(c[0], c[1], c[2]);
  const moss = [0.26, 0.44, 0.14], grass = [0.42, 0.60, 0.18], dry = [0.66, 0.60, 0.28], plate = [0.32, 0.27, 0.20], plateDk = [0.18, 0.15, 0.12], wet = [0.10, 0.12, 0.10];
  const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  for (let j = 0; j <= RINGS; j++) {
    const t = j / RINGS;
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * TAU, rx = Math.cos(a) * A, rz = Math.sin(a) * B;
      let x, y, z, c;
      if (t <= 0.82) {
        const s = t / 0.82;
        x = rx * s * 0.999; z = rz * s * 0.999; y = top(x, z) ?? RIM;
        const q = s * s;
        // grass on the crown, moss lower down, the scutes showing through where the moss thins at the edge
        const g = 0.5 + 0.5 * n(x * 0.05 + 3, z * 0.05);
        c = mix3(mix3(moss, grass, g), dry, Math.max(0, n(x * 0.02, z * 0.02 + 7)) * 0.4);
        const scute = 1 - Math.min(1, Math.abs(Math.sin(a * 7)) * 6) * 0 ;
        const edge = THREE.MathUtils.smoothstep(q, 0.62, 0.98);
        const hex = Math.abs(Math.sin(a * 9 + Math.sin(s * 6) * 0.5)) < 0.08 || Math.abs(Math.sin(s * 10)) < 0.07;
        c = mix3(c, hex ? plateDk : plate, edge * (0.55 + 0.45 * scute));
      } else {
        // the skirt: the shell's rim curls down past the waterline, marked with growth lines and barnacles
        const s = (t - 0.82) / 0.18;
        const r = 1 + 0.06 * Math.sin(s * Math.PI);
        x = rx * r; z = rz * r; y = RIM - s * 14 * S;
        const lines = Math.abs(Math.sin(y * 1.2)) < 0.15;
        c = mix3(lines ? plateDk : plate, wet, THREE.MathUtils.smoothstep(y, 0.6, -1.5));
        if (n(x * 0.4, y * 0.4) > 0.55) c = [0.62, 0.60, 0.52];      // barnacles
      }
      pos.push(x, y, z); C(c);
    }
  }
  for (let j = 0; j < RINGS; j++) for (let i = 0; i < SEG; i++) {
    const a = j * SEG + i, b = j * SEG + (i + 1) % SEG, c2 = (j + 1) * SEG + i, d = (j + 1) * SEG + (i + 1) % SEG;
    idx.push(a, b, c2, b, d, c2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const shellMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
  const shell = new THREE.Mesh(g, shellMat); shell.castShadow = shell.receiveShadow = true; root.add(shell);
  // (with the generated turtle its own plated rim takes the place of the skirt)
  const skirtHide = () => { const pa = g.attributes.position; for (let j = Math.ceil(RINGS * 0.82) + 1; j <= RINGS; j++) for (let i = 0; i < SEG; i++) { const q = j * SEG + i; pa.setY(q, Math.min(pa.getY(q), RIM - 2)); } pa.needsUpdate = true; g.computeVertexNormals(); };

  // ---- the body: head and neck, four flippers, a stub of tail (flat-shaded, deep sea-green with pale undersides),
  // built at the first Ommoth's size and scaled up with it
  const bodyG = new THREE.Group(); bodyG.scale.setScalar(S); root.add(bodyG);
  const A0 = 92, B0 = 120;
  const skin = new THREE.MeshStandardMaterial({ color: 0x3f5a4a, roughness: 0.85, flatShading: true });
  const skinPale = new THREE.MeshStandardMaterial({ color: 0x8d9a7a, roughness: 0.9, flatShading: true });
  const ell = (rx, ry, rz, mat, segs = 18) => { const m = new THREE.Mesh(new THREE.SphereGeometry(1, segs, Math.round(segs * 0.7)), mat); m.scale.set(rx, ry, rz); m.castShadow = true; return m; };
  let neck = new THREE.Group(); neck.position.set(0, -2, B0 * 0.92); bodyG.add(neck);
  const neckM = ell(15, 12, 32, skin); neckM.position.set(0, 0, 18); neckM.rotation.x = -0.25; neck.add(neckM);
  const head = new THREE.Group(); head.position.set(0, 9, 46); neck.add(head);
  const skull = ell(16, 12, 20, skin); head.add(skull);
  const jaw = ell(13, 5, 17, skinPale); jaw.position.set(0, -6, 4); head.add(jaw);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(7, 12, 8), skin); beak.rotation.x = Math.PI / 2; beak.position.set(0, -2, 22); beak.scale.set(1.3, 1, 0.7); head.add(beak);
  const eyeM = new THREE.MeshStandardMaterial({ color: 0x1a1410, roughness: 0.2, emissive: 0x332200, emissiveIntensity: 0.4 });
  for (const s of [-1, 1]) { const eye = ell(2.6, 2.6, 2.6, eyeM, 10); eye.position.set(s * 12.5, 3, 9); head.add(eye); const lid = ell(3.4, 1.6, 3.6, skin, 10); lid.position.set(s * 12.2, 5, 9); head.add(lid); }
  const flippers = [];
  for (const [fx, fz, L, back] of [[1, 0.45, 74, false], [-1, 0.45, 74, false], [1, -0.62, 44, true], [-1, -0.62, 44, true]]) {
    const pivot = new THREE.Group(); pivot.position.set(fx * A0 * 0.82, -6, fz * B0); bodyG.add(pivot);
    const f = ell(L * 0.5, 3.2, L * 0.17, skin, 14); f.position.set(fx * L * 0.45, 0, -L * 0.08); f.rotation.y = fx * (back ? 0.55 : 0.25); pivot.add(f);
    const under = ell(L * 0.48, 2.2, L * 0.15, skinPale, 14); under.position.set(fx * L * 0.45, -1.4, -L * 0.08); under.rotation.y = f.rotation.y; pivot.add(under);
    flippers.push({ pivot, side: fx, back, ph: back ? Math.PI * 0.6 : 0 });
  }
  const tail = new THREE.Mesh(new THREE.ConeGeometry(9, 30, 10), skin); tail.rotation.x = -Math.PI / 2; tail.position.set(0, -4, -B0 * 1.02); bodyG.add(tail);
  const belly = ell(A0 * 0.98, 14, B0 * 0.98, skinPale, 28); belly.position.y = -14; bodyG.add(belly);

  // ---- the generated turtle (models/gen/turtle.glb) when it exists: sized so its shell's outline matches the
  // walkable shell above, sunk under it (the mossy top you walk on stays; its plated rim shows round the edge), cut
  // by region into the shell, the head and neck, four flippers and the tail, each on a pivot so they row and breathe
  const TG = world.gen?.turtle;
  if (TG) {
    bodyG.visible = false;                              // the old primitive head, flippers, tail and belly
    skirtHide();
    const src = TG.geo.index ? TG.geo.toNonIndexed() : TG.geo;
    const P = src.attributes.position.array, CA = src.attributes.color, nT = P.length / 9;   // (colours via getX: they may be normalized integers)
    // the shell's extent: the box of everything above half height (the dome), not the flippers and head
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 1; i < P.length; i += 3) { y0 = Math.min(y0, P[i]); y1 = Math.max(y1, P[i]); }
    let sx0 = Infinity, sx1 = -Infinity, sz0 = Infinity, sz1 = -Infinity;
    for (let i = 0; i < P.length; i += 3) if (P[i + 1] > y0 + (y1 - y0) * 0.55) { sx0 = Math.min(sx0, P[i]); sx1 = Math.max(sx1, P[i]); sz0 = Math.min(sz0, P[i + 2]); sz1 = Math.max(sz1, P[i + 2]); }
    const cxm = (sx0 + sx1) / 2, czm = (sz0 + sz1) / 2, hw = (sx1 - sx0) / 2, hl = (sz1 - sz0) / 2;
    const kx = (A * 1.07) / hw, kz = (B * 1.07) / hl;
    // (the walkable shell is a low dome: the model is flattened to it - its crown just under the walkable crown,
    // its belly a little under the sea - so the head and flippers come out at the waterline)
    const ky = (HS * 0.92 + 18) / (y1 - y0);
    const lift = RIM + HS * 0.92 - (y1 - y0) * ky;
    const parts = { shell: [], head: [], tail: [], FL: [], FR: [], BL: [], BR: [] };
    const cols = { shell: [], head: [], tail: [], FL: [], FR: [], BL: [], BR: [] };
    for (let t = 0; t < nT; t++) {
      let mx = 0, mz = 0; for (let v = 0; v < 3; v++) { mx += P[t * 9 + v * 3]; mz += P[t * 9 + v * 3 + 2]; }
      const ex = (mx / 3 - cxm) / hw, ez = (mz / 3 - czm) / hl;
      let key = 'shell';
      if (ex * ex + ez * ez > 1.05) key = ez > 0.7 && Math.abs(ex) < 0.6 ? 'head' : ez < -0.75 && Math.abs(ex) < 0.45 ? 'tail' : (ez > -0.1 ? 'F' : 'B') + (ex > 0 ? 'L' : 'R');
      for (let v = 0; v < 3; v++) {
        const o = t * 9 + v * 3;
        parts[key].push((P[o] - cxm) * kx, (P[o + 1] - y0) * ky + lift, (P[o + 2] - czm) * kz);
        if (CA) { const vi = t * 3 + v; cols[key].push(CA.getX(vi), CA.getY(vi), CA.getZ(vi)); }
      }
    }
    const mat = TG.mat;
    const meshOf = (key, pivot) => {
      const pos = parts[key]; if (!pos.length) return null;
      for (let i = 0; i < pos.length; i += 3) { pos[i] -= pivot.x; pos[i + 1] -= pivot.y; pos[i + 2] -= pivot.z; }
      const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      if (cols[key].length) g2.setAttribute('color', new THREE.Float32BufferAttribute(cols[key], 3));
      g2.computeVertexNormals();
      const m = new THREE.Mesh(g2, mat); m.castShadow = m.receiveShadow = true; return m;
    };
    const shellM = meshOf('shell', new THREE.Vector3()); if (shellM) root.add(shellM);
    // pivots where each part meets the shell (its outline in that direction), a little in
    const edge = (ax, az) => { const a = Math.atan2(az, ax); return new THREE.Vector3(Math.cos(a) * A * 0.92, lift + 6, Math.sin(a) * B * 0.92); };
    const np = edge(0, 1); const neckG = new THREE.Group(); neckG.position.copy(np); root.add(neckG);
    const hm = meshOf('head', np); if (hm) neckG.add(hm);
    neck.parent?.remove(neck); neck = neckG;                // the breathing nod now moves the generated head
    const tp = edge(0, -1); const tm = meshOf('tail', tp); if (tm) { tm.position.copy(tp); root.add(tm); }
    flippers.length = 0;
    for (const [key, ax, az, back] of [['FL', 1, 0.45, false], ['FR', -1, 0.45, false], ['BL', 1, -0.62, true], ['BR', -1, -0.62, true]]) {
      const pv = edge(ax, az), piv = new THREE.Group(); piv.position.copy(pv); root.add(piv);
      const fm = meshOf(key, pv); if (fm) piv.add(fm);
      flippers.push({ pivot: piv, side: ax, back, ph: back ? Math.PI * 0.6 : 0 });
    }
  }

  // ---- Shellhold: houses from the town kit, a lantern tower at the crown, trees on the shell
  const houses = [];
  for (const H of HOUSES) {
    const m = kit?.(H.kind); if (!m) continue;
    m.position.set(H.x, H.y, H.z); m.rotation.y = H.yaw; m.scale.setScalar(0.82);
    m.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
    root.add(m); houses.push({ x: H.x, z: H.z, r: 5.2 });
  }
  const wood = new THREE.MeshStandardMaterial({ color: 0x5a3c26, roughness: 0.8, flatShading: true });
  const tower = new THREE.Group(); tower.position.set(0, RIM + HS - 1.5, 6); root.add(tower);
  // the lantern tower at the crown: the generated bell tower when there is one, else a post and a cap
  const BT = world.gen?.bell_tower;
  if (BT) { const t = new THREE.Mesh(BT.geo, BT.mat); t.scale.setScalar(22 / BT.H); t.position.y = -1; t.castShadow = t.receiveShadow = true; tower.add(t); }
  else {
  const post = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.6, 16, 6), wood); post.position.y = 8; tower.add(post);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(3.6, 4, 6), new THREE.MeshStandardMaterial({ color: 0x8a2c1e, roughness: 0.7, flatShading: true })); cap.position.y = 18.5; tower.add(cap);
  }
  const lampM = new THREE.MeshStandardMaterial({ color: 0xffe2a8, emissive: 0xffb050, emissiveIntensity: 2.2 });
  const lamp = new THREE.Mesh(new THREE.OctahedronGeometry(1.4), lampM); lamp.position.y = 15.5; tower.add(lamp);
  houses.push({ x: 0, z: 6, r: BT ? 4.5 : 1.8 });
  const leaves = new THREE.MeshStandardMaterial({ color: 0x3e6a2a, roughness: 0.9, flatShading: true });
  // trees on the shell: the generated trees (models/gen, instanced, two draws) when they exist, else simple ones
  const SC = world.scatter, gen = SC?.has('broadleaf') || SC?.has('pine');
  const treeList = { broadleaf: [], pine: [] };
  for (let k = 0; k < 150; k++) {
    const a = k * 2.39996, r = 30 + ((k * 37) % 190);
    const x = Math.cos(a) * r * 0.85, z = Math.sin(a) * r * 1.05; const y = top(x, z); if (y === null) continue;
    if (houses.some((h) => Math.hypot(h.x - x, h.z - z) < h.r + 4)) continue;
    if (gen) {
      const kind = (k % 3 === 0 && SC.has('pine')) || !SC.has('broadleaf') ? 'pine' : 'broadleaf';
      treeList[kind].push([x, y - 0.4, z, k * 1.7, 0.75 + ((k * 13) % 7) / 14]);
      houses.push({ x, z, r: 0.8 }); continue;
    }
    const t = new THREE.Group(); t.position.set(x, y - 0.3, z);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, 5, 5), wood); trunk.position.y = 2.5; t.add(trunk);
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(3 + (k % 3), 0), leaves); crown.position.y = 6.5; crown.scale.y = 1.2; t.add(crown);
    t.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    root.add(t); houses.push({ x, z, r: 0.8 });
  }
  if (gen) for (const [kind, list] of Object.entries(treeList)) { const m = SC.instanced(kind, list); if (m) root.add(m); }
  scene.add(root);

  // ---- its swim: a slow loop round the whole archipelago, always well out from every shore
  const SPEED = 8;                     // metres per second
  const NR = 72, ring = [];
  for (let k = 0; k < NR; k++) {
    const a = (k / NR) * TAU; let last = 0;
    for (let r = 0; r < 3400; r += 20) if (world.D.h(Math.cos(a) * r, Math.sin(a) * r) > -2) last = r;
    ring.push(last + 300 + B);
  }
  for (let it = 0; it < 3; it++) for (let k = 0; k < NR; k++) ring[k] = Math.max(ring[k], (ring[(k + NR - 1) % NR] + ring[k] * 2 + ring[(k + 1) % NR]) / 4);
  const radius = (a) => { const f = ((a / TAU) % 1 + 1) % 1 * NR, k = Math.floor(f), u = f - k, r0 = ring[k % NR], r1 = ring[(k + 1) % NR]; return r0 + (r1 - r0) * (u * u * (3 - 2 * u)); };
  const around = (a) => new THREE.Vector3(Math.cos(a) * radius(a), 0, Math.sin(a) * radius(a));
  let ang = 1.9;
  const prev = new THREE.Matrix4();
  const api = {
    root, name: 'Ommoth, the Wandering Isle', yawDelta: 0,
    // walking on it: the ground over (x, z) on its back in world space, or null
    heightAt(x, z, py) {
      const l = new THREE.Vector3(x, 0, z).applyMatrix4(api.inv);
      const y = top(l.x, l.z); if (y === null) return null;
      const wy = y + root.position.y;
      if (py !== undefined && py < wy - 3) return null;
      return wy;
    },
    on(p) { const h = api.heightAt(p.x, p.z, p.y); return h !== null && Math.abs(p.y - h) < 0.8; },
    // carry a passenger from the old pose to the new
    carry(p) { const l = p.clone().applyMatrix4(new THREE.Matrix4().copy(prev).invert()); p.copy(l.applyMatrix4(root.matrixWorld)); },
    collide(pos, r) {
      if (Math.abs(pos.x - root.position.x) > B + 40 || Math.abs(pos.z - root.position.z) > B + 40) return;
      const l = pos.clone().applyMatrix4(api.inv);
      for (const h of houses) {
        const dx = l.x - h.x, dz = l.z - h.z, d = Math.hypot(dx, dz), m = h.r + r;
        if (d < m && d > 1e-4) { l.x = h.x + dx / d * m; l.z = h.z + dz / d * m; }
      }
      const w = l.applyMatrix4(root.matrixWorld); pos.x = w.x; pos.z = w.z;
    },
    inv: new THREE.Matrix4(),
    paused: false,
    update(dt, t) {
      if (api.paused) dt = 0;
      prev.copy(root.matrixWorld);
      const oldYaw = root.rotation.y;
      const here = around(ang);
      ang += (SPEED / Math.max(400, radius(ang))) * dt;
      const p = around(ang), ahead = around(ang + 0.02).sub(p);
      root.position.set(p.x, -0.4 + Math.sin(t * 0.35) * 0.5, p.z);
      const want = Math.atan2(ahead.x, ahead.z);
      let dy = want - root.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      root.rotation.y += dy * Math.min(1, dt * 0.5 + (here.x === p.x ? 1 : 0));
      root.rotation.z = Math.sin(t * 0.23) * 0.012;
      root.updateMatrixWorld(true);
      api.yawDelta = root.rotation.y - oldYaw;
      api.inv.copy(root.matrixWorld).invert();
      // the rowing flippers, the breathing head
      for (const F of flippers) {
        const s = Math.sin(t * 0.55 + F.ph);
        F.pivot.rotation.y = F.side * (F.back ? 0.25 : 0.45) * s;
        F.pivot.rotation.z = F.side * (0.18 + 0.12 * Math.cos(t * 0.55 + F.ph));
      }
      neck.rotation.x = -0.05 + Math.sin(t * 0.21) * 0.06;
      neck.rotation.y = Math.sin(t * 0.13) * 0.12;
      head.rotation.x = Math.sin(t * 0.3 + 1) * 0.05;
      jaw.position.y = -6 - Math.max(0, Math.sin(t * 0.09)) * 2.2;
      lampM.emissiveIntensity = 1.2 + 2.5 * (world.dayNight?.night ?? 0);
    },
  };
  api.update(0, 0);
  return api;
}
