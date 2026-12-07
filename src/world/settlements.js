import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { genInstances } from './genmodels.js';

// The settlements outside Vaelhaven, each built the way its region builds (docs/LORE.md):
//   Hoarfast (the Pale Teeth)    turf-roofed stone longhouses half sunk in the snow, masks hung over the doors
//   Mothcroft (Wyrdwood)         houses on stilts among the trees, rope walks between them, moth-lanterns
//   Dusk-of-Sails (the wastes)   tents and low domed huts round a tall mast of sails, cloth awnings
//   Redhollow (the Ochre Steps)  doors, windows and ledges cut into the cliff faces, ladders between them
//   Frostholm                    a bell tower and a walled cloister on the snow
//   the Drift                    huts on the tops of the sea stacks, chained down
// Everything is flat-shaded simple shapes in a few colours per place, merged into one mesh per settlement (and one
// for its glowing windows and lanterns). Each settlement is also a hearth (rest, wake) and has a few of the Veiled.
const V3 = THREE.Vector3, TAU = Math.PI * 2;
const col = (h) => new THREE.Color(h);
function paint(g, c) {
  const n = g.attributes.position.count, a = new Float32Array(n * 3), cc = col(c);
  for (let i = 0; i < n; i++) a.set([cc.r, cc.g, cc.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); if (q.attributes.normal) q.deleteAttribute('normal'); return q;
}
// a placed piece: geometry moved by (x, y, z) and turned by yaw (about the building's own origin first)
const put = (g, x, y, z, yaw = 0, rx = 0, rz = 0) => { if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); if (yaw) g.rotateY(yaw); g.translate(x, y, z); return g; };
const box = (w, h, d, c) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0); return paint(g, c); };
const prism = (w, h, d, c) => {   // a gable: triangle profile along z
  const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, h); s.lineTo(-w / 2, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); g.translate(0, 0, -d / 2); return paint(g, c);
};
const cyl = (r0, r1, h, c, seg = 8) => { const g = new THREE.CylinderGeometry(r0, r1, h, seg); g.translate(0, h / 2, 0); return paint(g, c); };
const cone = (r, h, c, seg = 8) => { const g = new THREE.ConeGeometry(r, h, seg); g.translate(0, h / 2, 0); return paint(g, c); };
const dome = (r, c, seg = 10) => paint(new THREE.SphereGeometry(r, seg, 6, 0, TAU, 0, Math.PI / 2), c);
const rope = (a, b, sag, r, c) => { const pts = []; for (let k = 0; k <= 10; k++) { const u = k / 10; pts.push(a.clone().lerp(b, u).add(new V3(0, -sag * 4 * u * (1 - u), 0))); } return paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, r, 4), c); };

export function makeSettlements(scene, world, gen = {}) {
  const G = (x, z) => world.groundHeight(x, z), D = world.D;
  const slopeAt = (x, z) => { const e = 2; return Math.hypot(G(x + e, z) - G(x - e, z), G(x, z + e) - G(x, z - e)) / (2 * e); };
  let seed = 77; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const out = [];
  const flatNear = (cx, cz, r, test = () => true) => {
    for (let k = 0; k < 400; k++) { const a = rnd() * TAU, d = Math.sqrt(rnd()) * r, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d; if (G(x, z) > 2 && slopeAt(x, z) < 0.22 && test(x, z)) return [x, z]; }
    return null;
  };
  const build = (name, center, makeFn) => {
    const geos = [], glow = [], solids = [], models = {};
    makeFn(geos, glow, solids, models);
    const gm = Object.entries(models).map(([n, list]) => genInstances(gen[n], list)).filter(Boolean);
    if (!geos.length && !gm.length) return;
    let m = null;
    if (geos.length) { m = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, flatShading: true })); m.castShadow = m.receiveShadow = true; scene.add(m); }
    for (const g of gm) scene.add(g);
    let lm = null;
    if (glow.length) { lm = new THREE.Mesh(mergeGeometries(glow), new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffa548, emissiveIntensity: 1.2, flatShading: true })); scene.add(lm); }
    out.push({ name, x: center[0], z: center[1], mesh: m, lamps: lm, solids });
  };
  const Z = world.meta.zones || {};
  // a generated model placed at (x, y, z), turned to yaw and scaled to a height (or a footprint length)
  const place = (models, name, x, y, z, yaw, { h, len } = {}) => {
    const T = gen[name]; if (!T) return false;
    const s = h ? h / T.H : len ? len / Math.max(T.size[0], T.size[1]) : 1;
    (models[name] || (models[name] = [])).push([x, y, z, yaw, s]); return s;
  };
  const lampAt = (glow, x, y, z, s = 0.22) => glow.push(paint(put(new THREE.OctahedronGeometry(s), x, y, z), '#ffffff'));
  const win = (glow, x, y, z, yaw, w = 0.5, h = 0.6) => glow.push(paint(put(new THREE.BoxGeometry(w, h, 0.06), x, y, z, yaw), '#ffffff'));

  // ---- Hoarfast: longhouses on the snow
  if (Z.north) {
    const c = flatNear(Z.north[0], Z.north[1], 500, (x, z) => (D.soft?.(x, z) || 0) > 0.5) || Z.north;
    build('Hoarfast', c, (geos, glow, solids, models) => {
      for (let k = 0; k < 7; k++) {
        const p = flatNear(c[0], c[1], 55); if (!p) continue;
        const yaw = rnd() * TAU, L = 12 + rnd() * 6, Wd = 6, y = G(...p) - 0.6;          // half sunk in the drifts
        if (place(models, 'longhouse', p[0], y - 0.3, p[1], yaw, { len: L + 1 })) {
          const f = new V3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(L / 2 + 0.6);
          lampAt(glow, p[0] + f.x + Math.cos(yaw) * 1.3, y + 2.2, p[1] + f.z - Math.sin(yaw) * 1.3);
          solids.push({ x: p[0], z: p[1], r: Math.max(Wd, L) * 0.45 });
          continue;
        }
        geos.push(put(box(Wd, 2.4, L, '#7d7468'), p[0], y, p[1], yaw));                 // dry-stone walls
        geos.push(put(prism(Wd + 1.6, 3.4, L + 1, '#5d6a3a'), p[0], y + 2.4, p[1], yaw)); // turf roof
        geos.push(put(prism(Wd + 1.7, 0.9, L + 1.1, '#eef2f6'), p[0], y + 2.4 + 2.55, p[1], yaw));   // snow on its ridge
        const f = new V3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(L / 2 + 0.02), dp = new V3(p[0], 0, p[1]).add(f);
        geos.push(put(box(1.3, 1.9, 0.12, '#3a2618'), dp.x, y + 0.5, dp.z, yaw));       // the door
        for (let m = 0; m < 3; m++) geos.push(put(box(0.32, 0.42, 0.06, ['#ece2cc', '#a8261c', '#2a2420'][m]), dp.x + Math.cos(yaw) * (m - 1) * 0.5, y + 2.7, dp.z - Math.sin(yaw) * (m - 1) * 0.5, yaw));   // masks hung over it
        lampAt(glow, dp.x + Math.cos(yaw) * 1.1, y + 2.1, dp.z - Math.sin(yaw) * 1.1);
        geos.push(put(cyl(0.35, 0.45, 1.4, '#4a4a48'), p[0], y + 5.2, p[1]));            // smoke hole
        solids.push({ x: p[0], z: p[1], r: Math.max(Wd, L) * 0.45 });
      }
    });
  }
  // ---- Mothcroft: houses on stilts, rope walks, moth-lanterns
  if (Z.forest) {
    const c = Z.forest;
    build('Mothcroft', c, (geos, glow, solids, models) => {
      const tops = [];
      for (let k = 0; k < 8; k++) {
        const p = flatNear(c[0], c[1], 60); if (!p) continue;
        const g = G(...p), H = 4 + rnd() * 3, yaw = rnd() * TAU, top = g + H;
        if (place(models, 'stilt_house', p[0], g - 0.3, p[1], yaw, { h: H + 6 })) {
          for (let m = 0; m < 3; m++) lampAt(glow, p[0] + Math.cos(m * 2.1) * 2.6, top - 0.6 - rnd(), p[1] + Math.sin(m * 2.1) * 2.6, 0.16);
          tops.push(new V3(p[0], top + 0.3, p[1]));
          solids.push({ x: p[0], z: p[1], r: 2.4 });
          continue;
        }
        for (const [dx, dz] of [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]]) geos.push(put(cyl(0.16, 0.22, H + 0.4, '#4a3420', 6), p[0] + dx, g - 0.4, p[1] + dz));
        geos.push(put(box(5, 0.3, 5, '#6b4a2c'), p[0], top, p[1], yaw));                 // the platform
        geos.push(put(box(3.4, 2.6, 3.4, '#8a6a46'), p[0], top + 0.3, p[1], yaw));       // the cabin
        geos.push(put(cone(3.2, 2.8, '#3e5a2a', 4), p[0], top + 2.9, p[1], yaw + Math.PI / 4));   // a steep shingle roof, mossed
        win(glow, p[0] + Math.sin(yaw) * 1.72, top + 1.7, p[1] + Math.cos(yaw) * 1.72, yaw);
        for (let m = 0; m < 3; m++) lampAt(glow, p[0] + Math.cos(m * 2.1) * 2.6, top - 0.6 - rnd(), p[1] + Math.sin(m * 2.1) * 2.6, 0.16);
        // a ladder up
        const lx = p[0] + Math.sin(yaw + 0.8) * 2.6, lz = p[1] + Math.cos(yaw + 0.8) * 2.6;
        geos.push(put(box(0.6, H + 0.3, 0.1, '#5a3c24'), lx, g, lz, yaw + 0.8, -0.18));
        tops.push(new V3(p[0], top + 0.3, p[1]));
        solids.push({ x: p[0], z: p[1], r: 2.4 });
      }
      for (let k = 0; k + 1 < tops.length; k++) if (tops[k].distanceTo(tops[k + 1]) < 40) { geos.push(rope(tops[k], tops[k + 1], 1.6, 0.06, '#8a7048')); geos.push(rope(tops[k].clone().add(new V3(0, 1, 0)), tops[k + 1].clone().add(new V3(0, 1, 0)), 1.4, 0.03, '#8a7048')); }
    });
  }
  // ---- Dusk-of-Sails: tents and domed huts round a mast of sails, at the edge of the wastes
  if (Z.desert) {
    const c = flatNear(Z.desert[0] - 240, Z.desert[1] + 140, 200) || Z.desert;
    build('Dusk-of-Sails', c, (geos, glow, solids, models) => {
      const g0 = G(...c);
      geos.push(put(cyl(0.3, 0.45, 22, '#6b4a2c', 6), c[0], g0, c[1]));                // the mast
      for (let k = 0; k < 4; k++) geos.push(put(paint(new THREE.PlaneGeometry(5 - k * 0.8, 3.2), ['#e8d9b0', '#b5552a', '#e8d9b0', '#2c5f63'][k]), c[0], g0 + 6 + k * 3.8, c[1] + 0.3, k * 0.3));
      lampAt(glow, c[0], g0 + 22.5, c[1], 0.4);
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * TAU + rnd() * 0.3, r = 14 + rnd() * 18, x = c[0] + Math.cos(a) * r, z = c[1] + Math.sin(a) * r, y = G(x, z);
        if (k % 3 === 0 && place(models, 'dome_hut', x, y - 0.1, z, -a - Math.PI / 2, { len: 7 })) { solids.push({ x, z, r: 3.4 }); continue; }
        if (k % 3 !== 0 && place(models, 'tent', x, y - 0.05, z, -a, { len: 5.5 })) { lampAt(glow, x + Math.cos(-a) * 2.6, y + 1.2, z - Math.sin(-a) * 2.6, 0.14); solids.push({ x, z, r: 2.4 }); continue; }
        if (k % 3 === 0) {
          geos.push(put(cyl(3.2, 3.4, 2.2, '#d8b878', 10), x, y, z)); geos.push(put(dome(3.2, '#e0c890'), x, y + 2.2, z));   // a domed hut
          geos.push(put(box(1.2, 1.7, 0.2, '#5a2a1a'), x + Math.cos(a + Math.PI) * 3.2, y, z + Math.sin(a + Math.PI) * 3.2, -a + Math.PI / 2));
          win(glow, x + Math.cos(a + Math.PI + 0.6) * 3.25, y + 1.4, z + Math.sin(a + Math.PI + 0.6) * 3.25, -a - 0.6 + Math.PI / 2, 0.4, 0.4);
          solids.push({ x, z, r: 3.4 });
        } else {
          const yaw = -a, cl = ['#b5552a', '#e8d9b0', '#c79a5a', '#2c5f63', '#8a2a1e'][k % 5];
          geos.push(put(prism(4.2, 2.8, 5, cl), x, y, z, yaw));                           // a ridge tent
          geos.push(put(rope(new V3(0, 2.8, -2.5), new V3(0, 0, -4.2), 0.05, 0.03, '#6b5a42'), x, y, z, yaw));
          lampAt(glow, x + Math.cos(yaw) * 2.6, y + 1.2, z - Math.sin(yaw) * 2.6, 0.14);
          solids.push({ x, z, r: 2.4 });
        }
      }
      for (let k = 0; k < 4; k++) { const a = rnd() * TAU, x = c[0] + Math.cos(a) * 8, z = c[1] + Math.sin(a) * 8, y = G(x, z); geos.push(put(paint(new THREE.PlaneGeometry(5, 4), ['#b5552a', '#e8d9b0'][k % 2]), x, y + 2.6, z, a, -Math.PI / 2 + 0.1)); for (const s of [-1, 1]) geos.push(put(cyl(0.06, 0.06, 2.6, '#5a3c24', 5), x + s * 2.4 * Math.cos(a), y, z - s * 2.4 * Math.sin(a))); }
    });
  }
  // ---- Redhollow: homes cut into the cliffs of the Ochre Steps
  if (Z.plateau) {
    const c = Z.plateau;
    build('Redhollow', c, (geos, glow, solids) => {
      let n = 0;
      for (let k = 0; k < 900 && n < 16; k++) {
        const a = rnd() * TAU, r = rnd() * 280, x = c[0] + Math.cos(a) * r, z = c[1] + Math.sin(a) * r;
        const e = 2, gx = G(x + e, z) - G(x - e, z), gz = G(x, z + e) - G(x, z - e), sl = Math.hypot(gx, gz) / (2 * e);
        if (sl < 1.3 || G(x, z) < 8) continue;
        // facing out of the cliff (downhill)
        const yaw = Math.atan2(-gx, -gz), y = G(x, z);
        const fx = Math.sin(yaw), fz = Math.cos(yaw);
        geos.push(put(box(2.6, 3.0, 0.5, '#8a5a3a'), x + fx * 0.3, y - 1.2, z + fz * 0.3, yaw));     // a frame round the doorway
        geos.push(put(box(1.4, 2.2, 0.2, '#1a120c'), x + fx * 0.55, y - 1.0, z + fz * 0.55, yaw));   // the dark doorway
        geos.push(put(box(3.4, 0.25, 1.6, '#6b4a2c'), x + fx * 1.1, y - 1.3, z + fz * 1.1, yaw));    // a ledge
        win(glow, x + fx * 0.56 + Math.cos(yaw) * 1.8, y + 0.4, z + fz * 0.56 - Math.sin(yaw) * 1.8, yaw, 0.6, 0.7);
        geos.push(put(paint(new THREE.PlaneGeometry(1.8, 1.0), ['#b5552a', '#d6a446', '#2f5a8a'][n % 3]), x + fx * 0.75, y + 1.4, z + fz * 0.75, yaw));   // a hung cloth
        if (n % 2) geos.push(put(box(0.5, 5, 0.1, '#5a3c24'), x + fx * 1.8, y - 6.1, z + fz * 1.8, yaw, 0.12));          // a ladder down
        n++;
      }
    });
  }
  // ---- Frostholm: the bell monastery
  {
    const p = flatNear(-795, 1008, 160);
    if (p) build('Frostholm', p, (geos, glow, solids, models) => {
      const y = G(...p);
      if (!place(models, 'bell_tower', p[0], y - 0.3, p[1], 0, { h: 20 })) {
      geos.push(put(box(5, 16, 5, '#8a8580'), p[0], y, p[1])); geos.push(put(cone(4.2, 5, '#5a2a2a', 4), p[0], y + 16, p[1], Math.PI / 4));
      geos.push(put(box(5.4, 0.5, 5.4, '#6b6560'), p[0], y + 12, p[1]));
      geos.push(put(cyl(0.9, 1.3, 1.6, '#c99a4a', 10), p[0], y + 12.6, p[1]));            // the bell
      }
      for (let s = 0; s < 4 && !models.bell_tower; s++) win(glow, p[0] + Math.sin(s * Math.PI / 2) * 2.52, y + 9, p[1] + Math.cos(s * Math.PI / 2) * 2.52, s * Math.PI / 2, 0.6, 1.4);
      // the cloister walls round a yard
      for (let s = 0; s < 4; s++) { const a = s * Math.PI / 2; geos.push(put(box(18, 3.5, 1, '#9a948c'), p[0] + Math.sin(a) * 12, y - 0.3, p[1] + Math.cos(a) * 12, a)); }
      solids.push({ x: p[0], z: p[1], r: 3.6 });
    });
  }
  // ---- the Drift: huts on the tops of the sea stacks
  if (Z.floating) {
    const c = Z.floating;
    build('the Drift', c, (geos, glow, solids, models) => {
      const found = [];
      for (let k = 0; k < 3000 && found.length < 9; k++) {
        const x = c[0] + (rnd() - 0.5) * 900, z = c[1] + (rnd() - 0.5) * 700, h = G(x, z);
        if (h < 50 || slopeAt(x, z) > 0.2 || found.some((f) => Math.hypot(f[0] - x, f[1] - z) < 40)) continue;
        found.push([x, z, h]);
      }
      for (const [x, z, h] of found) {
        const yaw = rnd() * TAU;
        if (place(models, 'dome_hut', x, h - 0.1, z, yaw, { len: 5.5 })) { lampAt(glow, x + Math.sin(yaw) * 2.9, h + 1.6, z + Math.cos(yaw) * 2.9, 0.18); }
        else {
        geos.push(put(box(3.6, 2.4, 3.2, '#7a6a5a'), x, h, z, yaw)); geos.push(put(prism(4.4, 1.8, 3.8, '#2f4a63'), x, h + 2.4, z, yaw));
        win(glow, x + Math.sin(yaw) * 1.62, h + 1.4, z + Math.cos(yaw) * 1.62, yaw);
        }
        for (const s of [-1, 1]) geos.push(rope(new V3(x + s * 1.8, h + 2, z), new V3(x + s * 7, h - 12, z + 2), 0.5, 0.05, '#3a3a3e'));   // chained down
        solids.push({ x, z, r: 2.4 });
      }
    });
  }
  return {
    list: out,
    update(night) { for (const s of out) if (s.lamps) s.lamps.material.emissiveIntensity = 0.5 + 2.2 * night; },
    collide(pos, r) {
      for (const s of out) {
        if (Math.abs(pos.x - s.x) > 400 || Math.abs(pos.z - s.z) > 400) continue;
        for (const o of s.solids) { const dx = pos.x - o.x, dz = pos.z - o.z, d = Math.hypot(dx, dz), m = o.r + r; if (d < m && d > 1e-4) { pos.x = o.x + dx / d * m; pos.z = o.z + dz / d * m; } }
      }
    },
    hearths() { return out.map((s) => ({ x: s.x, z: s.z, name: s.name })); },
  };
}
