import * as THREE from 'three';
import { atmUniforms, ATM_GLSL } from './atmosphere.js';
import { makeSimplex } from './noise.js';
import { STYLE_GLSL } from './style.js';

// Ground cover: patches of long grass (tufts) and clover near the traveler. Instances are chosen on
// the CPU from the baked masks and only rebuilt as you move, so the GPU draws just what exists and the
// vertex shader stays cheap (no texture lookups except the trample map).

function tuftGeometry(blades = 16, segs = 2, wide = 1) {
  const pos = [], uv = [], seed = [], idx = [];
  let v = 0;
  for (let b = 0; b < blades; b++) {
    const a = b * 2.39996, r = 0.04 + 0.32 * Math.sqrt((b + 0.5) / blades);
    const ox = Math.cos(a) * r, oz = Math.sin(a) * r;
    const h = 0.55 + 0.45 * ((b * 0.618) % 1);
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, w = 0.75 * wide * (1 - t * 0.85);
      for (const side of [-1, 1]) { if (s === segs && side === 1) continue; pos.push(ox, t, oz); uv.push(side * w, t); seed.push(a * 1.3, h, (b % 7) / 7); v++; }
    }
    const base = v - (segs * 2 + 1);
    for (let s = 0; s < segs; s++) { const a0 = base + s * 2; if (s === segs - 1) idx.push(a0, a0 + 1, a0 + 2); else idx.push(a0, a0 + 1, a0 + 2, a0 + 1, a0 + 3, a0 + 2); }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('bseed', new THREE.Float32BufferAttribute(seed, 3));
  g.setIndex(idx);
  return g;
}

// a clump of clovers: trifoliate leaves on short stems, the odd white flower
function cloverGeometry() {
  const pos = [], nrm = [], col = [], idx = [];
  let seedR = 3;
  const rnd = () => ((seedR = (seedR * 16807) % 2147483647) / 2147483647);
  const leaf = (cx, cy, cz, ang, size, tilt, shade) => {
    // heart-ish leaflet: a fan of 3 triangles
    const base = pos.length / 3;
    pos.push(cx, cy, cz); nrm.push(0, 1, 0); col.push(shade * 0.8, shade * 0.8, shade * 0.8);
    for (let k = 0; k <= 3; k++) {
      const t = (k / 3) * Math.PI * 1.25 - Math.PI * 0.625;
      const r = size * (0.75 + 0.35 * Math.cos(t * 2.2));
      const lx = Math.cos(ang + t) * r, lz = Math.sin(ang + t) * r;
      pos.push(cx + lx, cy + tilt * r, cz + lz); nrm.push(-lx * 0.4, 1, -lz * 0.4); col.push(shade, shade, shade);
    }
    for (let k = 0; k < 3; k++) idx.push(base, base + k + 2, base + k + 1);
  };
  for (let c = 0; c < 5; c++) {
    const a = c * 2.4, r = 0.04 + 0.14 * Math.sqrt((c + 0.5) / 5);
    const cx = Math.cos(a) * r, cz = Math.sin(a) * r, cy = 0.04 + rnd() * 0.05;
    const rot = rnd() * 6.28, size = 0.022 + rnd() * 0.012, shade = 0.75 + rnd() * 0.35;
    for (let l = 0; l < 3; l++) leaf(cx, cy, cz, rot + (l / 3) * Math.PI * 2, size, 0.25 + rnd() * 0.3, shade);
  }
  // a white flower head on a stem in some clumps (separated by a marker colour > 1.5)
  {
    const base = pos.length / 3, cx = 0.05, cz = -0.04, cy = 0.11;
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; pos.push(cx + Math.cos(a) * 0.012, cy + 0.008 * ((k % 2) * 2 - 1), cz + Math.sin(a) * 0.012); nrm.push(Math.cos(a), 0.5, Math.sin(a)); col.push(2, 2, 2); }
    pos.push(cx, cy + 0.016, cz); nrm.push(0, 1, 0); col.push(2, 2, 2);
    for (let k = 0; k < 8; k++) idx.push(base + 8, base + ((k + 1) % 8), base + k);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

// a flower spike (lupine-like): a slim stem, a rosette of palmate leaves at its foot, and a tapering column of
// florets spiralling up the top half. Colour attribute: < 1.5 = green parts (shaded by the ground's grass colour),
// >= 1.5 = floret (the instance picks the flower colour); .g carries the height along the spike for the taper.
function spikeGeometry() {
  const pos = [], nrm = [], col = [], idx = [];
  const quad = (a, b, c, d, n, cl) => { const i = pos.length / 3; pos.push(...a, ...b, ...c, ...d); for (let k = 0; k < 4; k++) { nrm.push(...n); col.push(...cl); } idx.push(i, i + 1, i + 2, i, i + 2, i + 3); };
  // stem: two crossed thin quads
  for (const r of [0, Math.PI / 2]) { const c = Math.cos(r) * 0.008, s = Math.sin(r) * 0.008; quad([-c, 0, -s], [c, 0, s], [c, 0.8, s], [-c, 0.8, -s], [s, 0.3, -c], [0.8, 0.8, 0.8]); }
  // leaves: seven fingers fanning out low down
  for (let k = 0; k < 7; k++) {
    const a = k * 0.9, dx = Math.cos(a), dz = Math.sin(a), px = -dz * 0.018, pz = dx * 0.018, L = 0.13 + 0.03 * (k % 3), y = 0.05 + 0.02 * (k % 2);
    const i = pos.length / 3;
    pos.push(0, y, 0, dx * L * 0.5 + px, y + 0.03, dz * L * 0.5 + pz, dx * L, y - 0.01, dz * L, dx * L * 0.5 - px, y + 0.03, dz * L * 0.5 - pz);
    for (let q = 0; q < 4; q++) { nrm.push(dx * 0.3, 1, dz * 0.3); col.push(1.0, 1.0, 1.0); }
    idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  // florets: little diamonds on a spiral, big at the bottom of the spike, small at the tip
  const N = 40;
  for (let k = 0; k < N; k++) {
    const t = k / (N - 1), y = 0.36 + t * 0.46, a = k * 2.39996, rr = 0.05 * (1 - t * 0.7), sz = 0.05 * (1 - t * 0.55);
    const cx = Math.cos(a) * rr, cz = Math.sin(a) * rr, ox = Math.cos(a), oz = Math.sin(a);
    quad([cx - oz * sz * 0.6, y, cz + ox * sz * 0.6], [cx + ox * sz, y - sz * 0.55, cz + oz * sz], [cx + oz * sz * 0.6, y, cz - ox * sz * 0.6], [cx - ox * sz * 0.2, y + sz * 0.7, cz - oz * sz * 0.2],
      [ox, 0.6, oz], [2.0, t, 0.0]);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

const COMMON_VS = /* glsl */ `
${STYLE_GLSL}
uniform vec3 uCamPos; uniform float uTime; uniform vec3 uPlayer;
uniform sampler2D uPrints; uniform vec4 uPrintsXform; uniform float uRange;
attribute vec4 iPos;    // x, y, z, scale
attribute vec4 iInfo;   // nx, nz, shade/ao, kind (0 meadow tuft, 1 dune tuft, 2 clover w/o flower, 3 clover with flower)
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float tramp(vec2 p) {
  vec2 puv = (p - uPrintsXform.xy) * uPrintsXform.z;
  return texture2D(uPrints, puv).g * (1.0 - smoothstep(40.0, 55.0, length(p - uPlayer.xz)));
}
`;

const TUFT_VS = /* glsl */ `
${COMMON_VS}
attribute vec3 bseed;
varying vec2 vUv; varying vec3 vW; varying vec3 vCol; varying float vAO; varying vec3 vN; varying float vShadow;
void main() {
  vec2 root = iPos.xz;
  float dist = length(root - uCamPos.xz);
  float fade = 1.0 - smoothstep(uRange * 0.55, uRange, dist);
  float dune = step(0.5, iInfo.w);
  float height = iPos.w * bseed.y * fade;
  float t = position.y;
  float ang = bseed.x + h21(root) * 6.283;
  vec2 dir = vec2(cos(ang), sin(ang));
  vec3 side = vec3(-dir.y, 0.0, dir.x);
  vec2 wdir = normalize(vec2(1.0, 0.35));
  float gust = vn(root * 0.04 - wdir * uTime * 0.9) * 0.8 + vn(root * 0.15 - wdir * uTime * 2.1) * 0.3;
  float flutter = sin(uTime * 3.0 + root.x * 1.7 + root.y * 1.3 + bseed.z * 6.0) * 0.07;
  // waves of wind rolling across the meadow: broad bands that bend the grass and light its tips as they pass
  float wave = sin(dot(root, wdir) * 0.085 - uTime * 1.55 + vn(root * 0.012) * 6.0);
  wave = smoothstep(0.35, 1.0, wave) * (0.6 + 0.4 * vn(root * 0.03 + uTime * 0.05));
  vec2 push = wdir * (0.2 + gust * 0.55 + wave * 0.9 + flutter) * (dune > 0.5 ? 1.3 : 1.0);
  vec2 away = root + position.xz - uPlayer.xz; float pd = length(away);
  float pk = (1.0 - smoothstep(0.2, 0.9, pd)) * (1.0 - smoothstep(0.5, 2.0, abs(uPlayer.y - iPos.y)));
  push += away / max(pd, 1e-3) * pk * 1.8;
  float tr = tramp(root);
  float lean = clamp(length(push), 0.0, 1.4) + tr * 1.2;
  vec2 pdir = normalize(push + dir * 0.25 + 1e-4);
  vec3 p = vec3(root.x + position.x * iPos.w, iPos.y - 0.03, root.y + position.z * iPos.w);
  p += side * uv.x * 0.07 * (dune > 0.5 ? 0.6 : 1.0);
  p.y += t * height * cos(lean * t);
  p.xz += pdir * sin(lean * t) * height * t;
  vW = p; vUv = uv;
  // painterly: a dark blue-green base into lighter tips, broad drifts of gold, and the wind's sheen
  // lightening the grass where a gust bends it
  // the blade grows out of ground of its own colour (style.js) and lightens to a warm tip
  vec3 baseC = styGrassGround(root) * 0.9;
  vec3 tipC = styGrassTip(root);
  vec3 midC = mix(baseC, tipC, 0.35);
  if (dune > 0.5) { baseC = vec3(0.17, 0.16, 0.09); midC = baseC * 1.6; tipC = vec3(0.64, 0.60, 0.40); }
  vCol = mix(mix(baseC, midC, smoothstep(0.0, 0.45, t)), tipC, smoothstep(0.35, 1.0, t)) * (0.96 + 0.08 * h21(root + 1.3));
  vCol *= 1.0 + gust * 0.22 * t;
  vCol = mix(vCol, vCol * 1.25 + vec3(0.10, 0.10, 0.04), wave * smoothstep(0.3, 1.0, t));      // the wave's sheen
  // wildflowers: here and there a blade's tip is a flower (in drifts: white, butter-yellow, a little violet)
  float fl = step(0.86, bseed.z + 0.25 * vn(root * 0.05)) * step(0.5, iInfo.w * -1.0 + 1.0) * smoothstep(0.82, 0.97, t);
  vec3 flc = h21(root * 3.1) < 0.45 ? vec3(0.95, 0.93, 0.82) : (h21(root * 5.7) < 0.7 ? vec3(0.98, 0.82, 0.30) : vec3(0.62, 0.48, 0.86));
  vCol = mix(vCol, flc, fl * (1.0 - dune));
  vAO = mix(0.62, 1.0, t) * iInfo.z;
  vShadow = fract(iInfo.z * 1000.0);
  vN = normalize(vec3(iInfo.x, 1.0, iInfo.y) + vec3(pdir.x, 0.0, pdir.y) * 0.25);   // soft: mostly the ground's normal
  if (height < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const CLOVER_VS = /* glsl */ `
${COMMON_VS}
attribute vec3 color;
varying vec2 vUv; varying vec3 vW; varying vec3 vCol; varying float vAO; varying vec3 vN; varying float vShadow;
void main() {
  vec2 root = iPos.xz;
  float dist = length(root - uCamPos.xz);
  float fade = 1.0 - smoothstep(uRange * 0.65, uRange, dist);
  float isFlower = step(1.5, color.r);
  if (isFlower > 0.5 && iInfo.w < 2.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float ang = h21(root) * 6.283; float c = cos(ang), s = sin(ang);
  vec3 lp = vec3(c * position.x - s * position.z, position.y, s * position.x + c * position.z) * iPos.w;
  float tr = tramp(root);
  vec2 away = root - uPlayer.xz; float pd = length(away);
  float pk = (1.0 - smoothstep(0.15, 0.6, pd)) * (1.0 - smoothstep(0.5, 2.0, abs(uPlayer.y - iPos.y)));
  lp.y *= fade * (1.0 - 0.7 * max(tr, pk));
  lp.xz += sin(uTime * 2.4 + root.x * 3.0 + position.x * 20.0) * 0.006 * lp.y * 10.0;
  vec3 p = vec3(root.x, iPos.y - 0.01, root.y) + lp;
  vW = p; vUv = vec2(0.0, clamp(position.y * 8.0, 0.0, 1.0));
  vec3 leafC = styGrassGround(root) * mix(1.15, 1.45, h21(root + 5.0)) * min(color, vec3(1.3));
  vCol = isFlower > 0.5 ? vec3(0.85, 0.84, 0.78) : leafC;
  vAO = iInfo.z * mix(0.55, 1.0, clamp(position.y * 9.0, 0.0, 1.0));
  vShadow = fract(iInfo.z * 1000.0);
  vec3 n = vec3(c * normal.x - s * normal.z, normal.y, s * normal.x + c * normal.z);
  vN = normalize(n + vec3(iInfo.x, 0.0, iInfo.y));
  if (fade < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const SPIKE_VS = /* glsl */ `
${COMMON_VS}
attribute vec3 color;
varying vec2 vUv; varying vec3 vW; varying vec3 vCol; varying float vAO; varying vec3 vN; varying float vShadow;
void main() {
  vec2 root = iPos.xz;
  float dist = length(root - uCamPos.xz);
  float fade = 1.0 - smoothstep(uRange * 0.6, uRange, dist);
  float ang = h21(root) * 6.283; float c = cos(ang), s = sin(ang);
  vec3 lp = vec3(c * position.x - s * position.z, position.y, s * position.x + c * position.z) * iPos.w;
  // the wind bends the spike over from its foot; walking through flattens it
  vec2 wdir = normalize(vec2(1.0, 0.35));
  float gust = vn(root * 0.04 - wdir * uTime * 0.9) * 0.8 + sin(uTime * 2.2 + root.x * 1.3 + root.y) * 0.15;
  vec2 away = root - uPlayer.xz; float pd = length(away);
  float pk = (1.0 - smoothstep(0.2, 0.8, pd)) * (1.0 - smoothstep(0.5, 2.0, abs(uPlayer.y - iPos.y)));
  float tr = tramp(root);
  float hk = position.y / 0.78;
  lp.xz += (wdir * (0.05 + gust * 0.09) + away / max(pd, 1e-3) * pk * 0.5) * hk * hk * iPos.w;
  lp.y *= fade * (1.0 - 0.6 * max(tr, pk));
  vec3 p = vec3(root.x, iPos.y - 0.02, root.y) + lp;
  vW = p; vUv = vec2(0.0, hk);
  float isFl = step(1.5, color.r);
  // flower colours in drifts: violet, rose, white, a soft blue
  float pick = h21(floor(root / 7.0) + 0.37) * 0.7 + h21(root) * 0.3;
  vec3 fc = pick < 0.4 ? vec3(0.42, 0.26, 0.72) : pick < 0.65 ? vec3(0.85, 0.40, 0.60) : pick < 0.82 ? vec3(0.95, 0.92, 0.86) : vec3(0.36, 0.48, 0.86);
  fc *= 0.82 + 0.3 * color.g;                               // lighter towards the tip
  vec3 leaf = styGrassGround(root) * 1.35;
  vCol = isFl > 0.5 ? fc : leaf;
  vAO = iInfo.z * mix(0.6, 1.0, hk);
  vShadow = fract(iInfo.z * 1000.0);
  vec3 n = vec3(c * normal.x - s * normal.z, normal.y, s * normal.x + c * normal.z);
  vN = normalize(n + vec3(iInfo.x, 0.4, iInfo.y));
  if (fade < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const FLORA_FS = /* glsl */ `
${ATM_GLSL}
uniform vec3 uPlayer; uniform float uTrans;
varying vec2 vUv; varying vec3 vW; varying vec3 vCol; varying float vAO; varying vec3 vN; varying float vShadow;
void main() {
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N * vec3(1.0, -1.0, 1.0) * -1.0;
  vec3 V = normalize(uCamPos - vW);
  float ndl = max(dot(N, uSunDir), 0.0) * 0.55 + 0.45;
  float trans = pow(max(dot(-V, uSunDir), 0.0), 3.0) * uTrans;
  vec2 sp = uPlayer.xz - uSunDir.xz / max(uSunDir.y, 0.2) * max(vW.y - uPlayer.y + 0.9, 0.0) * 0.6;
  float cs = 1.0 - (1.0 - smoothstep(0.15, 0.55, length(vW.xz - sp))) * 0.55;
  float sh = bakeSh(vShadow) * cs;
  // the warm fill is daylight bounced off the ground: it goes with the sun, and moonlit grass is a cool grey-green
  vec3 amb = skyColor(vec3(0.0, 1.0, 0.0)) * 0.55 + vec3(0.11, 0.09, 0.05) * (1.0 - 0.92 * uNight) + vec3(0.010, 0.016, 0.026) * uNight;
  vec3 col = vCol * (uSunColor * (ndl + trans * vUv.y) * sh * 0.32 + amb * vAO);
  gl_FragColor = vec4(applyAtmos(col, vW), 1.0);
}`;

export function makeFlora(D, extra, quality = 1) {
  const u = atmUniforms();
  const n2 = makeSimplex(901), n3 = makeSimplex(902);
  const shared = { uPlayer: { value: new THREE.Vector3() }, ...extra };
  const mk = (geo, vs, range, trans, cap) => {
    const attrs = { iPos: new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), iInfo: new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4) };
    attrs.iPos.setUsage(THREE.DynamicDrawUsage); attrs.iInfo.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', attrs.iPos); geo.setAttribute('iInfo', attrs.iInfo); geo.instanceCount = 0;
    const m = new THREE.ShaderMaterial({ uniforms: { ...u, ...shared, uRange: { value: range }, uTrans: { value: trans } }, vertexShader: vs, fragmentShader: FLORA_FS, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false;
    return { mesh, attrs, cap, geo, range };
  };
  // two rings of tufts: full ones (12 blades, 3 segments) near the traveler, and out past 30 m cheap ones (5 blades,
  // one segment) - from there you cannot tell, and it is a fifth of the triangles
  const tufts = mk(tuftGeometry(10, 3, 1.25), TUFT_VS, 120, 1.6, 12000); tufts.fillR = 24;
  const tuftsFar = mk(tuftGeometry(5, 1, 2.0), TUFT_VS, 120, 1.6, 16000); tuftsFar.minD = 21;
  const clover = mk(cloverGeometry(), CLOVER_VS, 17, 0.4, 4500);
  const spikes = mk(spikeGeometry(), SPIKE_VS, 48, 0.8, 3000); spikes.fillR = 40;
  const group = new THREE.Group(); group.add(tufts.mesh, tuftsFar.mesh, clover.mesh, spikes.mesh);
  const hash = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
  const slope = (x, z) => { const e = 1.0; const dx = D.h(x + e, z) - D.h(x - e, z), dz = D.h(x, z + e) - D.h(x, z - e); return [dx / (2 * e), dz / (2 * e)]; };
  // density(d): 1 near the traveler, thinning with distance (fewer but fuller tufts far off, so the meadow
  // still reads as one field and never ends at a hard edge)
  const fill = (L, cell, center, pick, near = Infinity) => {
    const r = L.fillR || L.range, n0 = Math.floor((center.x - r) / cell), n1 = Math.ceil((center.x + r) / cell);
    const m0 = Math.floor((center.z - r) / cell), m1 = Math.ceil((center.z + r) / cell);
    let k = 0; const P = L.attrs.iPos.array, I = L.attrs.iInfo.array;
    for (let j = m0; j <= m1 && k < L.cap; j++) for (let i = n0; i <= n1 && k < L.cap; i++) {
      const x = (i + hash(i, j)) * cell, z = (j + hash(j + 7.7, i)) * cell;
      const dd = Math.hypot(x - center.x, z - center.z);
      if (dd > r || dd < (L.minD || 0)) continue;
      const keep = dd < near ? 1 : Math.pow(near / dd, 1.6);
      if (keep < 1 && hash(i * 1.7 + 0.3, j * 2.9 + 0.7) > keep) continue;
      const res = pick(x, z, i, j); if (!res) continue;
      if (keep < 1) res.scale *= 1 + 0.6 * (1 - keep);
      const h = D.h(x, z), [sx, sz] = slope(x, z);
      const ao = Math.max(0.05, D.b(x, z, 0)), sh = Math.min(0.999, D.b(x, z, 1));
      P[k * 4] = x; P[k * 4 + 1] = h; P[k * 4 + 2] = z; P[k * 4 + 3] = res.scale;
      I[k * 4] = -sx; I[k * 4 + 1] = -sz; I[k * 4 + 2] = Math.floor(ao * 999) / 1000 + sh / 1000; I[k * 4 + 3] = res.kind;
      k++;
    }
    L.geo.instanceCount = k; L.attrs.iPos.needsUpdate = true; L.attrs.iInfo.needsUpdate = true;
    L.attrs.iPos.clearUpdateRanges?.(); L.attrs.iInfo.clearUpdateRanges?.();
    L.center = center.clone(); L.count = k;
  };
  const q = Math.sqrt(quality);
  const pickTuft = (x, z) => {
    const h = D.h(x, z); if (h < 1.5) return null;
    if (D.blockGrass?.(x, z)) return null;     // paved squares, under houses
    if ((D.soft?.(x, z) || 0) > 0.25 || (D.mask2 && D.m2?.(x, z, 1) > 0.3)) return null;   // under the snow
    const g = D.m(x, z, 1), s = D.m(x, z, 0), [sx, sz] = slope(x, z), sl = sx * sx + sz * sz;
    if (sl > 0.9) return null;
    const steep = Math.max(0, 1 - Math.max(0, sl - 0.2) * 1.2);     // shorter grass on the slopes, none on cliffs
    const patch = 0.5 + 0.5 * n2(x * 0.03, z * 0.03) * 0.7 + 0.15 * n3(x * 0.11, z * 0.11);
    const r = hash(x * 3.1, z * 1.7);
    // meadow: patches of taller and shorter grass, even within a patch (a soft field, not a jumble)
    if (g > 0.45 && r < 0.97) { const tall = 0.5 + 0.5 * n2(x * 0.012 + 3, z * 0.012); return { kind: 0, scale: (0.55 + 0.6 * tall * tall) * (0.92 + 0.16 * r) * (0.45 + 0.55 * steep) }; }
    // dune grass: on the island's dunes; in the deep wastes almost nothing grows, only near the coast
    const waste = 1;
    if (sl > 0.35) return null;
    if (s > 0.6 && h > 3.5 && patch > 0.62 && r < 0.45 * waste) return { kind: 1, scale: 0.75 + 0.4 * r };
    return null;
  };
  const pickClover = (x, z) => {
    const h = D.h(x, z); if (h < 2) return null;
    if (D.blockGrass?.(x, z)) return null;     // paved squares, under houses
    const g = D.m(x, z, 1); if (g < 0.55 || (D.soft?.(x, z) || 0) > 0.25) return null;
    const [sx, sz] = slope(x, z); if (sx * sx + sz * sz > 0.4) return null;
    const p = 0.5 + 0.5 * n3(x * 0.08 + 9, z * 0.08);
    if (p < 0.42 || hash(x * 5.3, z * 2.9) > 0.85) return null;
    return { kind: hash(x, z * 3.3) < 0.12 ? 3 : 2, scale: 0.8 + 0.6 * hash(z, x) };
  };
  // flower spikes: drifts of them in the meadows, thicker along streams and the pond's edge
  const pickSpike = (x, z) => {
    const h = D.h(x, z); if (h < 2) return null;
    if (D.blockGrass?.(x, z)) return null;
    const g = D.m(x, z, 1); if (g < 0.5 || (D.soft?.(x, z) || 0) > 0.25) return null;
    const [sx, sz] = slope(x, z); if (sx * sx + sz * sz > 0.3) return null;
    const drift = 0.5 + 0.5 * n2(x * 0.018 + 41, z * 0.018 - 7);
    const wet = Math.min(1, (D.river?.(x, z) || 0) * 3 + Math.max(0, 1 - Math.abs(D.sd?.(x, z) ?? -99) / 25) * 0.6);
    if (drift + wet * 0.5 < 0.72) return null;
    if (hash(x * 7.1, z * 3.7) > 0.35 + wet * 0.4) return null;
    return { kind: 4, scale: 1.05 + 0.55 * hash(z * 1.3, x * 2.1) };
  };
  return {
    group, shared,
    update(player) {
      shared.uPlayer.value.copy(player);
      if (!tufts.center || tufts.center.distanceTo(player) > 3) fill(tufts, 0.44 / q, player, pickTuft, 24);
      if (!tuftsFar.center || tuftsFar.center.distanceTo(player) > 9) fill(tuftsFar, 0.62 / q, player, pickTuft, 30);
      if (!clover.center || clover.center.distanceTo(player) > 3) fill(clover, 0.3 / q, player, pickClover);
      if (!spikes.center || spikes.center.distanceTo(player) > 6) fill(spikes, 0.9 / q, player, pickSpike);
    },
    stats() { return { tufts: tufts.count + tuftsFar.count, clover: clover.count, spikes: spikes.count }; },
    // after the ground is edited: re-place everything
    refresh() { tufts.center = null; tuftsFar.center = null; clover.center = null; spikes.center = null; },
  };
}
