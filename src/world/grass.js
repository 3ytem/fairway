import * as THREE from 'three';
import { TERRAIN_SAMPLE_GLSL } from './waves.js';
import { atmUniforms, ATM_GLSL } from './atmosphere.js';

// Grass, placed entirely on the GPU: a grid of clumps around the camera, locked to world cells so
// nothing swims. Height, density and colour come from the baked masks; blades sway in travelling
// gusts, part around the traveler and stay flattened where they were walked through.
function clumpGeometry(blades, segs, cellR = 1) {
  const pos = [], uvs = [], seed = [], idx = [];
  let v = 0;
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2 + b * 1.7;
    const r = b === 0 ? 0 : 0.04 + 0.26 * Math.sqrt((b * 0.618) % 1);
    const ox = Math.cos(a) * r * cellR, oz = Math.sin(a) * r * cellR;
    const facing = a * 2.3;
    const h = 0.55 + 0.6 * ((b * 0.37) % 1);
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const w = 0.5 * (1 - t * 0.92);
      for (const side of [-1, 1]) {
        if (s === segs && side === 1) continue;
        pos.push(ox, t, oz); uvs.push(side * w, t); seed.push(facing, h, b / blades);
        v++;
      }
    }
    const base = v - (segs * 2 + 1);
    for (let s = 0; s < segs; s++) {
      const a0 = base + s * 2, a1 = a0 + 1, b0 = a0 + 2, b1 = a0 + 3;
      if (s === segs - 1) idx.push(a0, a1, b0); else idx.push(a0, a1, b0, a1, b1, b0);
    }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('bseed', new THREE.Float32BufferAttribute(seed, 3));
  g.setIndex(idx);
  return g;
}

// a grass card: two crossed quads, segmented so they can bend; uv.x in [-0.5,0.5], uv.y 0..1
function cardGeometry(segs = 3) {
  const pos = [], uvs = [], seed = [], idx = [];
  let v = 0;
  for (let q = 0; q < 3; q++) {
    const facing = (q / 3) * Math.PI + 0.3;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      for (const side of [-0.5, 0.5]) { pos.push(0, t, 0); uvs.push(side, t); seed.push(facing, 1, q / 3); v++; }
    }
    const base = v - (segs + 1) * 2;
    for (let s = 0; s < segs; s++) { const a = base + s * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('bseed', new THREE.Float32BufferAttribute(seed, 3));
  g.setIndex(idx);
  return g;
}
// texture of many blades: alpha = coverage, red = per-blade brightness, green = height along blade
function cardTexture() {
  const W = 256, H = 256, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const cx = cv.getContext('2d');
  cx.clearRect(0, 0, W, H);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 70; i++) {
    const x0 = 8 + rnd() * (W - 16), hgt = H * (0.45 + rnd() * 0.55), lean = (rnd() - 0.5) * 60, w = 3 + rnd() * 4;
    const b = Math.floor(120 + rnd() * 135);
    const grd = cx.createLinearGradient(0, H, 0, H - hgt);
    grd.addColorStop(0, `rgb(${b},0,0)`); grd.addColorStop(1, `rgb(${b},255,0)`);
    cx.fillStyle = grd;
    cx.beginPath(); cx.moveTo(x0 - w / 2, H); cx.quadraticCurveTo(x0 + lean * 0.3, H - hgt * 0.6, x0 + lean, H - hgt); cx.quadraticCurveTo(x0 + lean * 0.3 + w * 0.2, H - hgt * 0.6, x0 + w / 2, H); cx.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.wrapS = THREE.ClampToEdgeWrapping; t.anisotropy = 4;
  return t;
}

const VERT = /* glsl */ `
${TERRAIN_SAMPLE_GLSL}
uniform vec3 uCamPos; uniform float uTime;
uniform vec2 uGridCenter; uniform float uSpacing; uniform float uGridN; uniform float uFar; uniform float uRange; uniform float uInnerR; uniform float uCard;
uniform vec3 uPlayer; uniform vec2 uPlayerVel;
uniform sampler2D uPrints; uniform vec4 uPrintsXform;
attribute vec3 bseed;
varying vec2 vUv; varying vec3 vW; varying vec3 vCol; varying float vAO; varying vec3 vN; varying float vShadow; varying float vCard;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
void main() {
  float id = float(gl_InstanceID);
  vec2 cell = vec2(mod(id, uGridN), floor(id / uGridN)) - uGridN * 0.5;
  vec2 wc = uGridCenter + cell * uSpacing;           // world cell (stable)
  vec2 jit = vec2(h21(wc), h21(wc + 17.3)) - 0.5;
  vec2 root = wc + jit * uSpacing * 0.95;
  float dist = length(root - uCamPos.xz);
  float h = terrainH(root);
  vec4 m = texture2D(uMaskTex, worldUV(root));
  vec4 bk = texture2D(uBakeTex, worldUV(root));
  float e = 1.6;
  vec3 gn = normalize(vec3(h - terrainH(root + vec2(e, 0)), e, h - terrainH(root + vec2(0, e))));
  // density: meadow grass, sparse marram tufts on the dunes, nothing on rock, wet sand or underwater
  float patchN = vn(root * 0.11) * 0.6 + vn(root * 0.031) * 0.4;
  float meadow = m.g * smoothstep(0.82, 0.9, gn.y) * smoothstep(1.2, 2.5, h);
  float dune = m.r * smoothstep(3.2, 5.0, h) * smoothstep(0.55, 0.75, patchN) * smoothstep(0.8, 0.9, gn.y) * 0.85;
  float dens = max(meadow * (0.55 + 0.6 * patchN), dune);
  float keep = step(h21(wc + 3.1), dens);
  // fade out at the edge of each ring
  float fade = 1.0 - smoothstep(uRange * 0.75, uRange, dist);
  if (uInnerR > 0.0) fade *= smoothstep(uInnerR * 0.75, uInnerR, dist);
  float isDune = step(meadow * (0.55 + 0.6 * patchN), dune);
  float tall = smoothstep(0.6, 0.85, vn(root * 0.05 + 11.0));
  float height = mix(0.34 + 0.3 * patchN + 0.4 * tall, 0.6 + 0.3 * patchN, isDune) * bseed.y * (uFar > 0.5 ? 0.9 : 1.0);
  height *= keep * fade * (0.6 + 0.4 * smoothstep(0.0, 1.0, m.g + isDune));
  // trampled grass lies down
  vec2 puv = (root - uPrintsXform.xy) * uPrintsXform.z;
  float tramp = texture2D(uPrints, puv).g * (1.0 - smoothstep(40.0, 55.0, length(root - uPlayer.xz)));
  float t = position.y;
  float ang = bseed.x + h21(wc + 9.0) * 6.283;
  vec2 dir = vec2(cos(ang), sin(ang));
  float width = uCard > 0.5 ? max(uSpacing, 0.62) * (isDune > 0.5 ? 1.1 : 1.8) : 0.06 * (isDune > 0.5 ? 0.6 : 1.0);
  if (uCard > 0.5) height *= isDune > 0.5 ? 1.0 : 1.05;
  vec3 side = vec3(-dir.y, 0.0, dir.x);
  // wind: travelling gusts + flutter
  vec2 wdir = normalize(vec2(1.0, 0.35));
  float gust = vn(root * 0.04 - wdir * uTime * 0.9) * 0.8 + vn(root * 0.15 - wdir * uTime * 2.1) * 0.35;
  float flutter = sin(uTime * 3.2 + root.x * 1.7 + root.y * 1.3 + bseed.z * 6.0) * 0.08;
  float bend = (0.18 + gust * 0.55 + flutter) * (isDune > 0.5 ? 1.25 : 1.0);
  vec2 push = wdir * bend;
  // part around the traveler
  vec2 away = root - uPlayer.xz;
  float pd = length(away);
  float pk = (1.0 - smoothstep(0.25, 0.95, pd)) * (1.0 - smoothstep(0.5, 2.5, abs(uPlayer.y - h)));
  push += (away / max(pd, 1e-3)) * pk * 1.6;
  push = mix(push, vec2(dir.x, dir.y) * 0.4 + push * 0.4, tramp);
  float lean = clamp(length(push), 0.0, 1.45) + tramp * 1.1;
  vec2 pdir = normalize(push + dir * 0.15 + 1e-4);
  // curved blade: tip bends over
  float bt = t * t;
  vec3 p = vec3(root.x, h - 0.04, root.y);
  p += side * uv.x * width * (1.0 - tramp * 0.3);
  p.y += t * height * cos(lean * t);
  p.xz += pdir * sin(lean * t) * height * t;
  vW = p; vUv = uv; vCard = uCard;
  // colour: dark base to sunlit tips, with dry golden patches and dune grass paler
  vec3 baseC = mix(vec3(0.05, 0.10, 0.02), vec3(0.10, 0.12, 0.05), patchN);
  vec3 tipC = mix(vec3(0.22, 0.33, 0.08), vec3(0.46, 0.44, 0.18), smoothstep(0.45, 0.85, vn(root * 0.02 + 5.0)));
  tipC = mix(tipC, vec3(0.14, 0.24, 0.07), smoothstep(0.55, 0.9, vn(root * 0.07 + 2.0)) * 0.6);
  tipC = mix(tipC, vec3(0.36, 0.46, 0.12), smoothstep(0.4, 0.9, h21(wc + 4.4)) * 0.4);
  if (isDune > 0.5) { baseC = vec3(0.16, 0.15, 0.08); tipC = vec3(0.62, 0.58, 0.36); }
  vCol = mix(baseC, tipC, t) * (0.85 + 0.3 * h21(wc + 1.3));
  vAO = mix(0.35, 1.0, t) * mix(1.0, bk.r, 0.6);
  vShadow = bk.g;
  vN = normalize(mix(gn, normalize(vec3(pdir.x, 0.6, pdir.y)), 0.5));
  if (height < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const FRAG = /* glsl */ `
${ATM_GLSL}
uniform vec3 uPlayer; uniform sampler2D uCardTex;
varying vec2 vUv; varying vec3 vW; varying vec3 vCol; varying float vAO; varying vec3 vN; varying float vShadow; varying float vCard;
void main() {
  float bright = 1.0;
  if (vCard > 0.5) {
    vec4 ct = texture2D(uCardTex, vec2(vUv.x + 0.5, 1.0 - vUv.y));
    if (ct.a < 0.45) discard;
    bright = 0.62 + 0.4 * ct.r;
  }
  vec3 N = normalize(vN);
  vec3 V = normalize(uCamPos - vW);
  float ndl = max(dot(N, uSunDir), 0.0) * 0.7 + 0.3;
  // light through the blades when looking toward the sun
  float trans = pow(max(dot(-V, uSunDir), 0.0), 3.0) * 0.9;
  // soft contact shadow under the traveler, cast away from the sun
  vec2 sp = uPlayer.xz - uSunDir.xz / max(uSunDir.y, 0.2) * max(vW.y - uPlayer.y + 0.9, 0.0) * 0.6;
  float cs = 1.0 - (1.0 - smoothstep(0.15, 0.55, length(vW.xz - sp))) * 0.55;
  float sh = bakeSh(vShadow) * cs;
  vec3 amb = skyColor(vec3(0.0, 1.0, 0.0)) * 0.55 + vec3(0.12, 0.10, 0.06);
  vec3 col = vCol * bright * (uSunColor * (ndl + trans * vUv.y) * sh * 0.32 + amb * vAO);
  // a little specular sheen on the blade tips
  vec3 H = normalize(uSunDir + V);
  col += uSunColor * pow(max(dot(N, H), 0.0), 24.0) * 0.04 * vUv.y * sh;
  gl_FragColor = vec4(applyAtmos(col, vW), 1.0);
}`;

export function makeGrass(D, extra, quality = 1) {
  const u = atmUniforms();
  const shared = {
    uHeightTex: { value: D.textures.height }, uShoreTex: { value: D.textures.shore }, uRiverTex: { value: D.textures.river }, uMaskTex: { value: D.textures.mask }, uBakeTex: { value: D.textures.bake },
    uWorldHalf: { value: D.half }, uHN: { value: D.N }, uSN: { value: D.MN },
    uPlayer: { value: new THREE.Vector3() }, uPlayerVel: { value: new THREE.Vector2() }, uCardTex: { value: cardTexture() },
    ...extra,
  };
  const rings = [
    { spacing: 0.45 / Math.sqrt(quality), range: 12, inner: 0, blades: 9, segs: 3 },
    { spacing: 0.5 / Math.sqrt(quality), range: 13, inner: 0, card: 1 },
    { spacing: 0.78 / Math.sqrt(quality), range: 46, inner: 10, card: 1 },
    { spacing: 2.4 / Math.sqrt(quality), range: 125, inner: 40, card: 1 },
  ];
  const group = new THREE.Group();
  const meshes = rings.map((r) => {
    const n = Math.ceil((r.range * 2) / r.spacing);
    const g = r.card ? cardGeometry(3) : clumpGeometry(r.blades, r.segs, r.spacing / 0.55); g.instanceCount = n * n;
    const lu = { uGridCenter: { value: new THREE.Vector2() }, uSpacing: { value: r.spacing }, uGridN: { value: n }, uFar: { value: r.card ? 1 : 0 }, uRange: { value: r.range }, uInnerR: { value: r.inner }, uCard: { value: r.card ? 1 : 0 } };
    const m = new THREE.ShaderMaterial({ uniforms: { ...u, ...shared, ...lu }, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
    group.add(mesh);
    return { r, lu, mesh };
  });
  return {
    group, shared,
    update(camPos, camDir, player) {
      shared.uPlayer.value.copy(player);
      for (const { r, lu } of meshes) {
        // push the grid forward so most clumps are in view
        const cx = camPos.x + camDir.x * r.range * 0.45, cz = camPos.z + camDir.z * r.range * 0.45;
        lu.uGridCenter.value.set(Math.round(cx / r.spacing) * r.spacing, Math.round(cz / r.spacing) * r.spacing);
      }
    },
  };
}
