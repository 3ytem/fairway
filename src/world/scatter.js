import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { patchMaterial } from './atmosphere.js';
import { makeSimplex } from './noise.js';

// Trees, rocks and sea stacks over the whole map, from generated models (Triverse -> blender/gen_process.py ->
// models/gen/<name>.glb, each with three levels: <name>_L0 (close), _L1, _L2 (far), flat painted face colours).
// Where they grow is read from the painted map's masks: woods in the forest, pines on the snow and in groves on the
// meadows, boulders on rock and grass, dead trees and spires in the wastes, sea stacks off the rocky coasts. The
// placements are made once (deterministic), bucketed in 64 m cells, and three InstancedMeshes per kind (one per level)
// are refilled from the buckets as the camera moves - so a forest is a handful of draw calls.
// Trees sway a little in the wind (more at the top); trunks and rocks push the traveler out.
const TAU = Math.PI * 2;
const CELL = 64;
// kind: file, base height in metres (the model is exported at its nominal size), scale range, trunk radius (fraction
// of height for collision), sway, the levels' ranges in metres (L0 < r0 < L1 < r1 < L2 < r2)
export const KINDS = {
  pine:      { file: 'tree_pine',      s: [0.7, 1.35], solid: 0.035, sway: 1.0, r: [45, 170, 1100] },
  broadleaf: { file: 'tree_broadleaf', s: [0.75, 1.3], solid: 0.05,  sway: 0.8, r: [45, 170, 1100] },
  dead:      { file: 'tree_dead',      s: [0.7, 1.3],  solid: 0.05,  sway: 0.15, r: [50, 260, 1200] },
  boulder:   { file: 'rock_boulder',   s: [0.5, 1.8],  solid: 0.42,  sway: 0, r: [40, 200, 900], sink: 0.12 },
  spire:     { file: 'rock_tall',      s: [0.7, 1.5],  solid: 0.22,  sway: 0, r: [120, 700, 2200], sink: 0.05 },
  stack:     { file: 'sea_stack',      s: [0.6, 1.4],  solid: 0.2,   sway: 0, r: [160, 900, 2600], sink: 0.0 },
};

export async function makeScatter(asset, scene, world, opts = {}) {
  const D = world.D, S = D.meta.size, half = S / 2;
  const loader = new GLTFLoader();
  let manifest = {};
  try { manifest = await fetch(asset('models/gen/gen.json')).then((r) => r.json()); } catch { /* none yet */ }
  const kinds = Object.entries(KINDS).filter(([k, K]) => manifest[K.file]);
  if (!kinds.length) return null;
  const group = new THREE.Group(); group.name = 'Scatter'; scene.add(group);
  const time = { value: 0 };
  // ---- the models: one material per kind (vertex colours, flat), wind sway in the vertex shader
  const R = {};
  await Promise.all(kinds.map(async ([k, K]) => {
    const g = await loader.loadAsync(asset(`models/gen/${K.file}.glb`));
    const lv = [];
    for (let i = 0; i < 3; i++) {
      const o = g.scene.getObjectByName(`${K.file}_L${i}`) || (i === 0 ? g.scene.getObjectByProperty('isMesh', true) : null);
      lv.push(o?.isMesh ? o : o?.getObjectByProperty('isMesh', true));
    }
    for (let i = 1; i < 3; i++) if (!lv[i]) lv[i] = lv[i - 1];
    const H = manifest[K.file].height || 10;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92, metalness: 0 });
    patchMaterial(mat, D.textures.bake, D.half, { key: 'scatter-' + k, aoStrength: '0.35', onShader: (sh) => {
      sh.uniforms.uSwayT = time; sh.uniforms.uSway = { value: K.sway }; sh.uniforms.uSwayH = { value: H };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uSwayT, uSway, uSwayH;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
          if (uSway > 0.0) {
            vec3 ip = instanceMatrix[3].xyz;
            float hk = clamp(position.y / uSwayH, 0.0, 1.0); hk *= hk;
            float ph = ip.x * 0.071 + ip.z * 0.053;
            float w = sin(uSwayT * 0.9 + ph) * 0.6 + sin(uSwayT * 2.3 + ph * 1.7) * 0.25;
            transformed.x += w * hk * uSway * uSwayH * 0.018;
            transformed.z += cos(uSwayT * 0.7 + ph) * hk * uSway * uSwayH * 0.012;
          }
          #endif`);
      // whatever is right in front of the camera dissolves (a stipple), so a crown never fills the screen
      sh.fragmentShader = sh.fragmentShader.replace('void main() {', `void main() {
        {
          float cd = distance(vFwWorld, uCamPos);
          if (cd < 3.2) {
            vec2 q = floor(gl_FragCoord.xy);
            float th = fract(dot(q, vec2(0.0671, 0.00583)) * 52.98);
            if (th > smoothstep(1.2, 3.2, cd)) discard;
          }
        }`);
    } });
    R[k] = { K, H, mat, geos: lv.map((m) => m.geometry), meshes: [] };
  }));

  // ---- placement (deterministic)
  const nz = makeSimplex(5151), nz2 = makeSimplex(5152);
  const hash = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
  const slope = (x, z) => { const e = 1.5; return Math.hypot(D.h(x + e, z) - D.h(x - e, z), D.h(x, z + e) - D.h(x, z - e)) / (2 * e); };
  const Z = world.meta.zones || {};
  // the town, the landing stage and the outpost keep an open ground round them; the settlements only keep their
  // buildings clear (Mothcroft is meant to stand among its trees)
  const keepOut = [Z.spawn, Z.village, Z.berth, Z.outpost, ...(opts.keepOut || [])].filter(Boolean);
  const bSolids = (world.settlements?.list || []).flatMap((st) => st.solids);
  const clear = (x, z, r) => {
    for (const p of keepOut) if (Math.hypot(x - p[0], z - p[1]) < r) return false;
    for (const o of bSolids) if (Math.abs(x - o.x) < o.r + 4 && Math.abs(z - o.z) < o.r + 4 && Math.hypot(x - o.x, z - o.z) < o.r + 3) return false;
    return true;
  };
  const buckets = {};      // `${kind}` -> Map(cellKey -> [x, y, z, yaw, s] * n)
  const solids = new Map(); // cellKey -> [{x, z, r, top}]
  const put = (k, x, z, sMul = 1, fixed = null) => {
    if (!R[k]) return;
    const K = R[k].K, r = hash(x * 0.37, z * 0.91);
    const s = fixed ? fixed.s : (K.s[0] + (K.s[1] - K.s[0]) * r) * sMul, sy = fixed ? fixed.sy : s;
    const y = fixed ? fixed.y : D.h(x, z) - (K.sink || 0.03) * R[k].H * s;
    const yaw = hash(z * 1.3, x * 0.7) * TAU;
    const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    const B = buckets[k] || (buckets[k] = new Map());
    (B.get(key) || B.set(key, []).get(key)).push(x, y, z, yaw, s, sy);
    const sr = K.solid * R[k].H * s;
    if (sr > 0.15) (solids.get(key) || solids.set(key, []).get(key)).push({ x, z, r: sr, top: y + R[k].H * sy * (k === 'boulder' ? 0.8 : 0.95) });
  };
  let count = 0;
  const step = 7;
  for (let gz = -half + step; gz < half - step; gz += step) {
    for (let gx = -half + step; gx < half - step; gx += step) {
      const x = gx + (hash(gx, gz) - 0.5) * step * 0.9, z = gz + (hash(gz + 3.1, gx) - 0.5) * step * 0.9;
      const h = D.h(x, z);
      if (h < 1.6) continue;
      if (D.river?.(x, z) > 0.15) continue;
      if (D.blockGrass?.(x, z)) continue;
      const roll = hash(x * 1.91 + 0.3, z * 2.17 + 0.7);
      const sl = slope(x, z);
      const forest = D.m(x, z, 3), grass = D.m(x, z, 1), sand = D.m(x, z, 0), rock = D.m2 ? D.m2(x, z, 0) : 0, snow = D.m2 ? D.m2(x, z, 1) : 0;
      const patch = 0.5 + 0.5 * nz(x * 0.006, z * 0.006), grove = 0.5 + 0.5 * nz2(x * 0.02 + 7, z * 0.02);
      const pick = hash(x * 3.3, z * 0.7);
      const near = clear(x, z, 45);
      if (!near) continue;
      if (sl < 0.75 && forest > 0.45) {
        // the woods: dense, broadleaf in the lower and pines in the higher ground, a clearing here and there
        if (roll < 0.46 * Math.min(1, forest * 1.4) * (0.45 + 0.7 * grove)) { put(h > 60 + 40 * patch || pick < 0.3 ? 'pine' : 'broadleaf', x, z); count++; }
        else if (roll > 0.985) { put('boulder', x, z, 0.6); count++; }
        continue;
      }
      if (snow > 0.4) {
        if (sl < 0.7 && roll < 0.05 * grove * grove * 2) { put('pine', x, z, 0.85); count++; }
        else if (roll > 0.993) { put('boulder', x, z); count++; }
        continue;
      }
      if (rock > 0.45 || sl > 0.9) {
        if (roll < 0.022) { put('boulder', x, z, 1.2); count++; }
        continue;
      }
      if (grass > 0.45) {
        // meadows: lone trees and little groves where the grove noise is high, boulders scattered
        const g = Math.max(0, grove - 0.55) * 2.2;
        if (sl < 0.6 && roll < 0.006 + 0.09 * g * g) { put(pick < 0.7 ? 'broadleaf' : 'pine', x, z, 0.9); count++; }
        else if (roll > 0.994) { put('boulder', x, z, 0.8); count++; }
        continue;
      }
      if (sand > 0.5) {
        const inland = !D.sd || D.sd(x, z) < -90;
        if (!inland) continue;
        if (roll < 0.0025 + 0.004 * patch) { put('dead', x, z); count++; }
        else if (roll > 0.9988 - 0.002 * patch) { put('spire', x, z); count++; }
        else if (roll > 0.996 && roll <= 0.9988 - 0.002 * patch) { put('boulder', x, z, 1.1); count++; }
      }
    }
  }
  // the Drift's pillars (raised in the terrain, tools/import_map.py) wear the sea-stack model: scaled to each one's
  // radius and height, its top a little under the terrain's flat top so the huts stand on real ground
  if (R.stack && world.meta.stacks) {
    const T = manifest[KINDS.stack.file], w = Math.max(T.size[0], T.size[1]);
    for (const [x, z, r, h] of world.meta.stacks) {
      const base = Math.min(D.h(x + r * 1.6, z), D.h(x, z + r * 1.6), -6) - 4;
      put('stack', x, z, 1, { y: base, s: (2 * r * 1.6) / w, sy: (D.h(x, z) - 0.4 - base) / T.height });   // (1.6: the model's body is slimmer than its box)
      count++;
    }
  }
  // sea stacks: off the coasts, in clusters, many round the Drift
  if (R.stack && D.sd) {
    for (let gz = -half + 40; gz < half - 40; gz += 36) {
      for (let gx = -half + 40; gx < half - 40; gx += 36) {
        const x = gx + (hash(gx * 0.3, gz) - 0.5) * 30, z = gz + (hash(gz * 0.7, gx) - 0.5) * 30;
        const sd = D.sd(x, z), h = D.h(x, z);
        if (sd < 25 || sd > 320 || h > -2) continue;
        const drift = Z.drift ? Math.max(0, 1 - Math.hypot(x - Z.drift[0], z - Z.drift[1]) / 500) : 0;
        const cl = Math.max(0, nz(x * 0.004 + 11, z * 0.004) - 0.35) * 1.6;
        if (hash(x * 1.7, z * 1.1) < 0.06 * cl + 0.25 * drift) { put('stack', x, z); count++; }
      }
    }
  }

  // ---- drawing: three instanced meshes per kind, refilled from the buckets near the camera
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), SC = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  for (const [k, r] of Object.entries(R)) {
    const B = buckets[k]; let total = 0;
    if (B) for (const a of B.values()) total += a.length / 6;
    if (!total) continue;
    const caps = [Math.min(total, 1500), Math.min(total, 5000), total];
    r.meshes = r.geos.map((g, i) => {
      const m = new THREE.InstancedMesh(g, r.mat, Math.max(1, caps[i]));
      m.count = 0; m.frustumCulled = false; m.castShadow = i < 2; m.receiveShadow = true;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.name = `scatter_${k}_L${i}`; group.add(m); return m;
    });
    r.caps = caps; r.total = total;
    world.noReflect?.push(r.meshes[2]);     // far trees and rocks are not worth a second draw in the water
  }
  let last = null;
  const fill = (cam) => {
    const cx = cam.x, cz = cam.z;
    for (const [k, r] of Object.entries(R)) {
      const B = buckets[k]; if (!B || !r.meshes.length) continue;
      const [r0, r1, r2] = r.K.r, n = [0, 0, 0];
      const c0 = Math.floor((cx - r2) / CELL), c1 = Math.floor((cx + r2) / CELL), d0 = Math.floor((cz - r2) / CELL), d1 = Math.floor((cz + r2) / CELL);
      for (let j = d0; j <= d1; j++) for (let i = c0; i <= c1; i++) {
        const a = B.get(`${i},${j}`); if (!a) continue;
        for (let q = 0; q < a.length; q += 6) {
          const dx = a[q] - cx, dz = a[q + 2] - cz, d = Math.hypot(dx, dz);
          if (d > r2) continue;
          const L = d < r0 ? 0 : d < r1 ? 1 : 2;
          if (n[L] >= r.caps[L]) continue;
          Q.setFromAxisAngle(UP, a[q + 3]); P.set(a[q], a[q + 1], a[q + 2]); SC.set(a[q + 4], a[q + 5], a[q + 4]);
          M4.compose(P, Q, SC); r.meshes[L].setMatrixAt(n[L]++, M4);
        }
      }
      for (let L = 0; L < 3; L++) { r.meshes[L].count = n[L]; r.meshes[L].instanceMatrix.needsUpdate = true; }
    }
  };
  return {
    group, count, kinds: Object.keys(R),
    update(dt, camPos) {
      time.value += dt;
      if (!last || Math.hypot(camPos.x - last.x, camPos.z - last.z) > 12) { fill(camPos); last = { x: camPos.x, z: camPos.z }; }
    },
    refresh() { last = null; },
    collide(pos, r) {
      const i0 = Math.floor(pos.x / CELL), j0 = Math.floor(pos.z / CELL);
      for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
        const a = solids.get(`${i},${j}`); if (!a) continue;
        for (const o of a) {
          if (pos.y > o.top) continue;
          const dx = pos.x - o.x, dz = pos.z - o.z, d = Math.hypot(dx, dz), m = o.r + r;
          if (d < m && d > 1e-5) { pos.x = o.x + dx / d * m; pos.z = o.z + dz / d * m; }
        }
      }
    },
    // the follow camera stays out of trunks and rocks: pulled in toward the traveler along its line
    cameraClip(f, cam) {
      // a trunk or rock between the traveler and the camera: the camera comes in to just in front of it
      const dx = cam.x - f.x, dz = cam.z - f.z, L2 = dx * dx + dz * dz; if (L2 < 1e-6) return;
      const x0 = Math.min(f.x, cam.x) - 8, x1 = Math.max(f.x, cam.x) + 8, z0 = Math.min(f.z, cam.z) - 8, z1 = Math.max(f.z, cam.z) + 8;
      let tMin = 1;
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
        const a = solids.get(`${i},${j}`); if (!a) continue;
        for (const o of a) {
          if (o.x < x0 || o.x > x1 || o.z < z0 || o.z > z1) continue;
          const r = o.r + 0.3, ox = f.x - o.x, oz = f.z - o.z;
          // |f + t d - o|^2 = r^2
          const b = ox * dx + oz * dz, c = ox * ox + oz * oz - r * r;
          if (c < 0) continue;                       // the traveler is (pressed) against it: leave the camera be
          const disc = b * b - L2 * c; if (disc < 0) continue;
          const t = (-b - Math.sqrt(disc)) / L2;
          if (t > 0 && t < tMin) {
            const y = f.y + (cam.y - f.y) * t;
            if (y < o.top) tMin = t;
          }
        }
      }
      if (tMin < 1) { const k = Math.max(0.08, tMin - 0.04); cam.set(f.x + dx * k, f.y + (cam.y - f.y) * k, f.z + dz * k); }
    },
    stats() { const o = {}; for (const [k, r] of Object.entries(R)) o[k] = r.meshes.map((m) => m.count); return o; },
    has(kind) { return !!R[kind]; },
    height(kind) { return R[kind]?.H || 0; },
    // an instanced mesh of one kind for something else to own (trees on Ommoth's shell move with it):
    // list = [[x, y, z, yaw, scale], ...] in the owner's frame; level 0 close up, 1 lighter
    instanced(kind, list, level = 0) {
      const r = R[kind]; if (!r || !list.length) return null;
      const m = new THREE.InstancedMesh(r.geos[Math.min(level, r.geos.length - 1)], r.mat, list.length);
      list.forEach(([x, y, z, yaw, sc], i) => { Q.setFromAxisAngle(UP, yaw); P.set(x, y, z); SC.setScalar(sc); M4.compose(P, Q, SC); m.setMatrixAt(i, M4); });
      m.castShadow = m.receiveShadow = true; m.computeBoundingSphere();
      return m;
    },
  };
}
