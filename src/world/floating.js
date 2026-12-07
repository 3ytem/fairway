import * as THREE from 'three';
import { makeSimplex, makeFbm, mulberry32, smoothstep } from './noise.js';
import { atmUniforms, ATM_GLSL, patchMaterial } from './atmosphere.js';
import { fallPath, makeFallMesh, makeMist } from './waterfall.js';

// Floating islands over the mainland: grassy tops with old trees, great craggy undersides of layered rock
// hanging in spires, curtains of vines swaying under them, and from the largest, waterfalls that fall
// into the open air and turn to mist before they land. The tops can be walked on.
// spec per island: [x, y, z, radius, seed] (gen2.js -> main.json floaters)
const TAU = Math.PI * 2;

function islandShape(spec) {
  const [cx, cy, cz, r, seed] = spec;
  const n = makeSimplex(seed), F = makeFbm(n), rnd = mulberry32(seed);
  const lobes = 2 + Math.floor(rnd() * 3), lobeP = rnd() * TAU;
  const rim = (a) => r * (0.80 + 0.12 * Math.sin(lobes * a + lobeP) + 0.10 * F.fbm(Math.cos(a) * 1.6 + seed % 7, Math.sin(a) * 1.6, 3));
  const top = (lx, lz) => {
    const a = Math.atan2(lz, lx), R = rim(a), q = Math.hypot(lx, lz) / R;
    if (q > 1) return null;
    let h = r * 0.07 * (1 - q * q) + r * 0.035 * F.fbm(lx / (r * 0.35), lz / (r * 0.35), 4) + 1.2 * n(lx / 9, lz / 9);
    h -= r * 0.05 * smoothstep(0.86, 1.0, q);     // rounded lip
    return h;
  };
  // (deep, but the tip - with its dripping spires, up to ~1.7x the depth - stays 40 m over the sea)
  const depth = Math.min(r * (1.25 + 0.7 * rnd()), Math.max(20, (cy - 0.06 * r - 40) / 1.7));
  return { cx, cy, cz, r, seed, n, F, rnd, rim, top, depth };
}

function buildIsland(S) {
  const { r, n, F, rim, top, depth } = S;
  // (rings and segments grow with the island: the big ones were a few coarse facets, and the walkable heights - the
  // exact top() with its 9 m bumps - parted from the mesh: walls in the ground, trees in the air, shadow streaks)
  const SEG = Math.max(48, Math.min(256, Math.round(r * 0.8))), RT = Math.max(16, Math.round(r / 5)), RB = Math.max(26, Math.round(r / 9));
  const pos = [], col = [], idx = [];
  const C = (a, b, c) => col.push(a, b, c);
  const ringStart = [];
  // top: rings from the centre out to the rim
  for (let j = 0; j <= RT; j++) {
    ringStart.push(pos.length / 3);
    const q = j / RT;
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * TAU, R = rim(a) * Math.max(q, 0.001) * 0.999;
      const x = Math.cos(a) * R, z = Math.sin(a) * R;
      const y = top(x, z) ?? 0;
      pos.push(x, y, z);
      const g = 0.5 + 0.5 * F.fbm(x / 25, z / 25, 3), dirt = smoothstep(0.85, 1.0, q);
      C(0.17 + 0.08 * g + 0.12 * dirt, 0.26 + 0.09 * g - 0.04 * dirt, 0.08 + 0.03 * g + 0.04 * dirt);
    }
  }
  // underside: from the rim down to the tip; strata bands, moss near the top, dripping spires
  for (let j = 1; j <= RB; j++) {
    ringStart.push(pos.length / 3);
    const t = j / RB;
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * TAU, R0 = rim(a);
      const crag = 1 + 0.16 * (F.ridged(a * 2.2 + 3, t * 3.5, 3) - 0.5) + 0.06 * n(a * 9, t * 14);
      const rho = R0 * Math.pow(1 - t, 0.62) * crag;
      const spire = Math.pow(Math.max(0, n(Math.cos(a) * 2.2 + S.seed % 13, Math.sin(a) * 2.2 + t) - 0.35) / 0.65, 2);
      let y = -0.06 * r - depth * Math.pow(t, 1.1) - depth * 0.55 * spire * t * t;
      y += 1.5 * Math.sin(y / 3.1 + n(a * 3, 0.5) * 2);           // ledges
      pos.push(Math.cos(a) * rho, y, Math.sin(a) * rho);
      const band = 0.5 + 0.5 * Math.sin(y / 4.3 + n(a * 2, y / 30) * 1.5);
      const moss = (1 - smoothstep(0.0, 0.25, t)) * smoothstep(0.3, 0.7, 0.5 + 0.5 * n(a * 6, y / 8));
      const rr = 0.27 + 0.10 * band, gg = 0.22 + 0.07 * band, bb = 0.18 + 0.05 * band;
      C(rr * (1 - moss) + 0.16 * moss, gg * (1 - moss) + 0.24 * moss, bb * (1 - moss) + 0.08 * moss);
    }
  }
  const tip = pos.length / 3;
  pos.push(0, -0.06 * r - depth * 1.15, 0); C(0.24, 0.2, 0.17);
  for (let j = 0; j < ringStart.length - 1; j++) for (let i = 0; i < SEG; i++) {
    const a = ringStart[j] + i, b = ringStart[j] + (i + 1) % SEG, c = ringStart[j + 1] + i, d = ringStart[j + 1] + (i + 1) % SEG;
    // (the top rings wind the other way round from the underside: they face up - they were facing down, so from
    // on top you saw through the ground into the island's underside)
    if (j < RT) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
  }
  const last = ringStart[ringStart.length - 1];
  for (let i = 0; i < SEG; i++) idx.push(last + i, tip, last + (i + 1) % SEG);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // the centre: every vertex of the first ring is the same point, their normals all different (a star of shading)
  { const nA = g.attributes.normal; for (let i = 0; i < SEG; i++) nA.setXYZ(i, 0, 1, 0); }
  return g;
}

// old windswept trees on the island tops: a bent trunk and a few lumpy crowns
function buildTrees(S, out) {
  const { r, top, rnd, rim } = S;
  const count = Math.round(2 + r / 18);
  const trunk = new THREE.CylinderGeometry(0.35, 0.7, 1, 7, 4, true), crown = new THREE.IcosahedronGeometry(1, 2);
  for (let k = 0; k < count; k++) {
    const a = rnd() * TAU, q = Math.sqrt(rnd()) * 0.78, R = rim(a) * q;
    const x = Math.cos(a) * R, z = Math.sin(a) * R, y = top(x, z); if (y === null) continue;
    const H = 7 + rnd() * 10 * Math.min(1.6, r / 80), lean = (rnd() - 0.5) * 0.4, la = rnd() * TAU;
    const tg = trunk.clone();
    const tp = tg.attributes.position;
    for (let v = 0; v < tp.count; v++) {
      const yy = tp.getY(v) + 0.5;   // 0..1
      tp.setXYZ(v, tp.getX(v) * (1 - yy * 0.55) + Math.cos(la) * lean * yy * yy * H, yy * H, tp.getZ(v) * (1 - yy * 0.55) + Math.sin(la) * lean * yy * yy * H);
    }
    tg.translate(x, y - 0.4, z);
    out.push({ g: tg, c: [0.22, 0.16, 0.11] });
    for (let c = 0; c < 3; c++) {
      const cg = crown.clone(); const s = H * (0.28 + rnd() * 0.18);
      const cp = cg.attributes.position;
      for (let v = 0; v < cp.count; v++) { const px = cp.getX(v), py = cp.getY(v), pz = cp.getZ(v); const w = 1 + 0.25 * S.n(px * 2 + k, pz * 2 + py + c); cp.setXYZ(v, px * w * s, py * w * s * 0.7, pz * w * s); }
      cg.translate(x + Math.cos(la) * lean * H + (rnd() - 0.5) * s, y + H * (0.85 + c * 0.12), z + Math.sin(la) * lean * H + (rnd() - 0.5) * s);
      out.push({ g: cg, c: [0.10 + rnd() * 0.06, 0.20 + rnd() * 0.07, 0.07] });
    }
  }
}

// vines: cylindrical billboards hanging from the rim and the underside, swaying; leaves cut in the shader
const VINE_VS = /* glsl */ `
attribute vec4 iA;   // world top xyz, length
attribute vec2 iB;   // phase, width
varying vec2 vUv; varying vec3 vW; varying float vLen; varying float vPh;
uniform float uTime;
void main() {
  float s = position.y;              // 0 at the top, 1 at the tip
  float L = iA.w;
  vec3 top = iA.xyz;
  float sway = sin(uTime * 0.55 + iB.x + s * 2.4) * 0.6 + sin(uTime * 1.3 + iB.x * 1.7 + s * 5.0) * 0.25;
  vec3 c = top + vec3(sway * s * s * L * 0.06 + s * s * L * 0.04, -s * L, cos(uTime * 0.47 + iB.x) * s * s * L * 0.04);
  vec3 toCam = normalize(vec3(cameraPosition.x - c.x, 0.0, cameraPosition.z - c.z));
  vec3 side = vec3(toCam.z, 0.0, -toCam.x);
  float w = iB.y * (1.0 - s * 0.55);
  vec3 p = c + side * position.x * w;
  vUv = vec2(position.x, s * L); vW = p; vLen = L; vPh = iB.x;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const VINE_FS = /* glsl */ `
${ATM_GLSL}
varying vec2 vUv; varying vec3 vW; varying float vLen; varying float vPh;
float h1(float x) { return fract(sin(x * 91.7) * 43758.5); }
void main() {
  float v = vUv.y, u = vUv.x;
  // stem down the middle, leaves alternating either side every 0.3 m
  float cell = floor(v / 0.3), f = fract(v / 0.3);
  float sideL = mod(cell, 2.0) < 1.0 ? -1.0 : 1.0;
  vec2 lp = vec2(u * sideL - 0.45, f - 0.5);
  float leaf = 1.0 - smoothstep(0.32, 0.4, length(lp * vec2(1.2, 1.6)));
  float stem = 1.0 - smoothstep(0.08, 0.14, abs(u));
  float tipFade = 1.0 - smoothstep(vLen - 0.8, vLen, v);
  if (max(leaf * step(0.15, h1(cell + vPh * 13.0)), stem) * tipFade < 0.5) discard;
  vec3 base = mix(vec3(0.07, 0.16, 0.05), vec3(0.20, 0.28, 0.08), h1(cell * 1.3 + vPh));
  base = mix(base, vec3(0.16, 0.12, 0.06), stem * (1.0 - leaf));
  float lightK = 0.35 + 0.65 * (1.0 - smoothstep(0.0, 25.0, v)) ;
  vec3 c = base * (uSunColor * 0.32 * lightK + skyColor(vec3(0.0, 1.0, 0.0)) * 0.6);
  gl_FragColor = vec4(applyAtmos(c, vW), 1.0);
}`;

export function makeFloating(specs, foamTex, bake, half) {
  const group = new THREE.Group(); group.name = 'FloatingIslands';
  const shapes = specs.map(islandShape);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  patchMaterial(mat, bake, half, { key: 'floater', aoStrength: '0.0', noBake: true });
  const vines = [];
  const fx = [];
  for (const S of shapes) {
    const g = buildIsland(S);
    const m = new THREE.Mesh(g, mat); m.position.set(S.cx, S.cy, S.cz); m.castShadow = true; m.receiveShadow = true;
    group.add(m);
    const parts = []; buildTrees(S, parts);
    if (parts.length) {
      const geos = parts.map(({ g: pg, c }) => { const n = pg.attributes.position.count; const cc = new Float32Array(n * 3); for (let i = 0; i < n; i++) cc.set(c, i * 3); pg.setAttribute('color', new THREE.BufferAttribute(cc, 3)); pg.deleteAttribute('uv'); return pg.index ? pg.toNonIndexed() : pg; });
      const merged = mergeGeos(geos); merged.computeVertexNormals();
      const tm = new THREE.Mesh(merged, mat); tm.position.copy(m.position); tm.castShadow = true; group.add(tm);
    }
    // vines from the lip and the upper underside
    const nv = Math.round(S.r * 2.2);
    for (let k = 0; k < nv; k++) {
      const a = S.rnd() * TAU, t = S.rnd() < 0.6 ? 0.0 : S.rnd() * 0.35;
      const R = S.rim(a) * Math.pow(1 - t, 0.62) * 0.97;
      const y = t === 0 ? (S.top(Math.cos(a) * R * 0.98, Math.sin(a) * R * 0.98) ?? 0) - 0.3 : -0.06 * S.r - S.depth * Math.pow(t, 1.1);
      const L = (4 + S.rnd() * 22) * Math.min(1.8, 0.6 + S.r / 120);
      vines.push(S.cx + Math.cos(a) * R, S.cy + y, S.cz + Math.sin(a) * R, L, S.rnd() * 100, 0.6 + S.rnd() * 0.5);
    }
    // the biggest islands spill waterfalls over their lip, into the open sky
    if (S.r > 140) {
      const a = S.rnd() * TAU, R = S.rim(a) * 0.98;
      const lip = [S.cx + Math.cos(a) * R, S.cy + (S.top(Math.cos(a) * R * 0.97, Math.sin(a) * R * 0.97) ?? 0) + 0.3, S.cz + Math.sin(a) * R];
      const pts = fallPath(lip, S.cy - S.depth - 260, [Math.cos(a), Math.sin(a)], 4.5, null, 1);
      const fm = makeFallMesh(pts, 7, 30, foamTex, true);
      group.add(fm.mesh); fx.push(fm.mesh);
      const end = pts[pts.length - 1];
      const mist = makeMist([end.x, end.y + 60, end.z], 70, 20); group.add(mist); fx.push(mist);
      S.fall = { lip, end };
    }
  }
  // vine instances
  const NS = 18;
  const strip = new THREE.BufferGeometry();
  const sp = [], si = [];
  for (let j = 0; j <= NS; j++) { const s = j / NS; sp.push(-1, s, 0, 1, s, 0); }
  for (let j = 0; j < NS; j++) { const a = j * 2; si.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const ig = new THREE.InstancedBufferGeometry();
  ig.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); ig.setIndex(si);
  const nV = vines.length / 6, A = new Float32Array(nV * 4), B = new Float32Array(nV * 2);
  for (let k = 0; k < nV; k++) { A.set(vines.slice(k * 6, k * 6 + 4), k * 4); B.set(vines.slice(k * 6 + 4, k * 6 + 6), k * 2); }
  ig.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4)); ig.setAttribute('iB', new THREE.InstancedBufferAttribute(B, 2));
  ig.instanceCount = nV;
  const vm = new THREE.ShaderMaterial({ uniforms: atmUniforms(), vertexShader: VINE_VS, fragmentShader: VINE_FS, side: THREE.DoubleSide });
  const vmesh = new THREE.Mesh(ig, vm); vmesh.frustumCulled = false;
  group.add(vmesh);
  // walkable tops
  const heightAt = (x, z, py) => {
    for (const S of shapes) {
      const lx = x - S.cx, lz = z - S.cz;
      if (lx * lx + lz * lz > S.r * S.r * 1.3) continue;
      const h = S.top(lx, lz);
      if (h === null) continue;
      const y = S.cy + h;
      if (py !== undefined && py < y - 2.5) continue;    // underneath it
      return y;
    }
    return null;
  };
  return { group, heightAt, shapes, fx, vines: vmesh };
}

function mergeGeos(geos) {
  let n = 0; for (const g of geos) n += g.attributes.position.count;
  const P = new Float32Array(n * 3), C = new Float32Array(n * 3);
  let o = 0;
  for (const g of geos) { P.set(g.attributes.position.array, o * 3); C.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; }
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.BufferAttribute(P, 3)); m.setAttribute('color', new THREE.BufferAttribute(C, 3));
  return m;
}
