import * as THREE from 'three';
import { TERRAIN_SAMPLE_GLSL, WAVES_GLSL } from './waves.js';
import { atmUniforms, ATM_GLSL } from './atmosphere.js';
import { mulberry32 } from './noise.js';

// The sea: a camera-following clipmap out to the horizon. Swell with Gerstner chop, shore waves that
// steepen and break, swash that runs up the sand and drains back leaving bubbly foam, colour from real
// depth (the sand shows through in the shallows), sky reflections, sun glitter, light through crests.
const K = 128;
const LEVELS = [0.5, 1, 2, 4, 8, 16, 32, 64, 128];

function periodicNormalTex(size, seed, nWaves, kmax) {
  const rnd = mulberry32(seed);
  const waves = [];
  for (let i = 0; i < nWaves; i++) {
    let kx = Math.round((rnd() * 2 - 1) * kmax), ky = Math.round((rnd() * 2 - 1) * kmax);
    if (!kx && !ky) kx = 1;
    const k = Math.hypot(kx, ky);
    waves.push([kx, ky, (0.6 / Math.pow(k, 1.25)), rnd() * Math.PI * 2]);
  }
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 0;
    for (const [kx, ky, a, p] of waves) v += a * Math.sin((2 * Math.PI * (kx * x + ky * y)) / size + p);
    h[y * size + x] = v;
  }
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = h[y * size + ((x + 1) % size)] - h[y * size + ((x - 1 + size) % size)];
    const dy = h[((y + 1) % size) * size + x] - h[((y - 1 + size) % size) * size + x];
    let nx = -dx * 3, ny = -dy * 3, nz = 1; const l = Math.hypot(nx, ny, nz);
    const o = (y * size + x) * 4;
    d[o] = (nx / l * 0.5 + 0.5) * 255; d[o + 1] = (ny / l * 0.5 + 0.5) * 255; d[o + 2] = (nz / l * 0.5 + 0.5) * 255; d[o + 3] = 255;
  }
  const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

// tileable bubbly foam: several layers of periodic Worley cells (bubble rims + filled clusters)
function foamTex(size = 512) {
  const rnd = mulberry32(99);
  const out = new Float32Array(size * size);
  const layer = (cells, w, rim) => {
    const pts = [];
    for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) pts.push([(i + rnd()) / cells, (j + rnd()) / cells, 0.5 + rnd() * 0.8]);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const ci = Math.floor(u * cells), cj = Math.floor(v * cells);
      let f1 = 9, f2 = 9, s1 = 1;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = (ci + di + cells) % cells, jj = (cj + dj + cells) % cells;
        const p = pts[jj * cells + ii];
        let dx = p[0] - u, dy = p[1] - v;
        dx -= Math.round(dx); dy -= Math.round(dy);
        const d = Math.hypot(dx, dy) * cells / p[2];
        if (d < f1) { f2 = f1; f1 = d; s1 = p[2]; } else if (d < f2) f2 = d;
      }
      const edge = f2 - f1;                       // thin walls between bubbles
      const v1 = rim ? Math.exp(-edge * 9) : Math.max(0, 1 - f1 * 1.15);
      out[y * size + x] += v1 * w;
    }
  };
  layer(14, 0.55, true); layer(30, 0.35, true); layer(64, 0.25, true); layer(8, 0.35, false);
  const d = new Uint8Array(size * size * 4);
  for (let k = 0; k < size * size; k++) { const v = Math.min(1, out[k]); d[k * 4] = d[k * 4 + 1] = d[k * 4 + 2] = v * 255; d[k * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

function levelGeometry(L) {
  const pos = [], idx = [], n = K + 1;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pos.push(i - K / 2, 0, j - K / 2);
  const hole = L === 0 ? -1 : K / 4 - 2;
  for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) {
    const ci = i - K / 2 + 0.5, cj = j - K / 2 + 0.5;
    if (Math.abs(ci) < hole && Math.abs(cj) < hole) continue;
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    if ((i + j) % 2) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return g;
}
function skirtGeometry(r0, r1) {
  const pos = [], idx = [], seg = 64, rings = [r0, r0 * 1.6, r0 * 3, r1];
  for (const r of rings) for (let k = 0; k <= seg; k++) { const a = (k / seg) * Math.PI * 2; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r); }
  for (let j = 0; j < rings.length - 1; j++) for (let k = 0; k < seg; k++) {
    const a = j * (seg + 1) + k, b = a + 1, c = a + seg + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return g;
}

const VERT = /* glsl */ `
${TERRAIN_SAMPLE_GLSL}
uniform vec3 uCamPos; uniform float uTime;
uniform vec2 uLevelCenter; uniform float uLevelS; uniform float uLevelHalf; uniform float uSkirt;
${WAVES_GLSL}
varying vec3 vW; varying float vBreak; varying float vSwell; varying vec3 vN; varying vec2 vFlow; varying float vSd;
void main() {
  vec2 wp;
  if (uSkirt > 0.5) { wp = position.xz + uCamPos.xz; }
  else {
    wp = position.xz * uLevelS + uLevelCenter;
    vec2 dd = abs(wp - uCamPos.xz); float rr = max(dd.x, dd.y);
    float morph = smoothstep(uLevelHalf * 0.55, uLevelHalf - 3.0 * uLevelS, rr);
    wp -= (fract(wp / uLevelS * 0.5) * 2.0) * uLevelS * morph;
  }
  float h = terrainH(wp), sd = shoreSD(wp);
  float depth = max(0.0, -h);
  float dist = length(wp - uCamPos.xz);
  float att = smoothstep(0.6, 9.0, depth) * smoothstep(-2.0, 40.0, sd) * (1.0 - smoothstep(3000.0, 9000.0, dist));
  vec3 disp = swellDisp(wp, uTime, att);
  vec2 sw = shoreWave(wp, uTime, sd, depth);
  float y = disp.y + sw.x;
  if (sd < 45.0) {
    float R = swash(wp, uTime).x;
    y = max(y * smoothstep(-4.0, 25.0, sd), R * (1.0 - smoothstep(10.0, 45.0, sd)) + y * smoothstep(10.0, 45.0, sd));
  }
  vec3 P = vec3(wp.x + disp.x, y, wp.y + disp.z);
  vW = P; vBreak = sw.y; vSwell = disp.y; vSd = sd;
  // normals: swell analytically, shore waves from the slope along the shore distance field
  vec3 n = swellNormal(wp, uTime, att);
  float ex = 3.0;
  vec2 gsd = vec2(shoreSD(wp + vec2(ex, 0.0)) - sd, shoreSD(wp + vec2(0.0, ex)) - sd) / ex;
  float sl = shoreWaveSlope(wp, uTime, sd, depth);
  n.xz -= gsd * sl;
  if (sd < 45.0) n = mix(n, vec3(0.0, 1.0, 0.0), (1.0 - smoothstep(-4.0, 25.0, sd)) * 0.7);
  vN = n;
  vFlow = normalize(gsd + 1e-5);
  gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0);
}`;

const FRAG = /* glsl */ `
${TERRAIN_SAMPLE_GLSL}
${ATM_GLSL}
${WAVES_GLSL}
uniform sampler2D uDetailA; uniform sampler2D uDetailB; uniform sampler2D uFoam;
uniform sampler2D uRipple; uniform vec4 uRippleXform;  // origin xz, 1/size, radius
uniform vec3 uInner;
varying vec3 vW; varying float vBreak; varying float vSwell; varying vec3 vN; varying vec2 vFlow; varying float vSd;
void main() {
  vec3 P = vW;
  if (uInner.z > 0.0 && all(lessThan(abs(P.xz - uInner.xy), vec2(uInner.z - 0.02)))) discard;
  float hT = terrainH(P.xz);
  float th = P.y - hT;                 // water thickness above the ground
  if (th < 0.0) discard;
  float sd = vSd;
  vec3 toCam = uCamPos - P; float dist = length(toCam); vec3 V = toCam / dist;
  // ---- normal: wave field by finite differences + two scrolling detail layers + player ripples
  vec3 N = normalize(vN);
  float dfade = 1.0 - smoothstep(60.0, 900.0, dist);
  vec2 da = texture2D(uDetailA, P.xz / 9.0 + uTime * vec2(0.021, -0.034)).xy * 2.0 - 1.0;
  vec2 db = texture2D(uDetailB, P.xz / 3.1 + uTime * vec2(-0.045, 0.03)).xy * 2.0 - 1.0;
  vec2 dc = texture2D(uDetailA, P.xz / 41.0 + uTime * vec2(0.006, 0.011)).xy * 2.0 - 1.0;
  vec2 det = (da * 0.5 + db * 0.35 * dfade) * (0.35 + 0.65 * dfade) + dc * 0.4;
  // ripples the traveler makes
  vec2 ruv = (P.xz - uRippleXform.xy) * uRippleXform.z;
  float rk = 1.0 - smoothstep(uRippleXform.w * 0.6, uRippleXform.w, length(P.xz - uCamPos.xz));
  vec2 tx = vec2(1.0 / 256.0, 0.0);
  vec4 rp = texture2D(uRipple, ruv);
  vec2 rg = vec2(texture2D(uRipple, ruv - tx).r - texture2D(uRipple, ruv + tx).r, texture2D(uRipple, ruv - tx.yx).r - texture2D(uRipple, ruv + tx.yx).r) * 6.0 * rk;
  N = normalize(N + vec3(det.x, 0.0, det.y) * 0.22 + vec3(rg.x, 0.0, rg.y) * 1.6);
  float NdV = max(dot(N, V), 0.0);
  float F = 0.02 + 0.98 * pow(clamp(1.0 - NdV, 0.0, 1.0), 5.0);
  vec2 wuv = worldUV(P.xz);
  float shadow = texture2D(uBakeTex, wuv).g;
  // ---- reflection: the sky (same model as the dome), with a horizon lift
  vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.02;
  vec3 refl = skyColor(R) * 0.85;
  // ---- sun: tight highlight + broad glitter
  vec3 Hh = normalize(uSunDir + V);
  float nh = max(dot(N, Hh), 0.0);
  vec3 spec = uSunColor * (pow(nh, 900.0) * 9.0 + pow(nh, 140.0) * 0.6) * shadow;
  // ---- body colour from depth: deep ink-blue, shallow turquoise over pale sand
  float depth = max(th, 0.0);
  vec3 deepC = vec3(0.010, 0.050, 0.068);
  vec3 midC = vec3(0.020, 0.135, 0.150);
  vec3 shalC = vec3(0.06, 0.28, 0.26);
  vec3 body = mix(shalC, midC, smoothstep(0.3, 4.0, depth));
  body = mix(body, deepC, smoothstep(4.0, 26.0, depth));
  float sunAmt = max(uSunDir.y, 0.0) * 0.8 + 0.25;
  body *= (0.45 + 0.55 * shadow) * sunAmt * 1.6;
  // light through the wave crests
  float crest = clamp(vSwell * 1.2 + 0.2, 0.0, 1.0);
  float back = pow(max(dot(V, -uSunDir) * 0.5 + 0.5, 0.0), 4.0);
  body += vec3(0.04, 0.24, 0.20) * crest * (0.35 + back * 1.6) * shadow * (1.0 - smoothstep(2.0, 30.0, depth) * 0.3);
  // transparency over the seabed (thin water is clear)
  float trans = exp(-depth * 0.38);
  trans *= 1.0 - F;
  // ---- foam
  vec2 flow = vec2(0.0);
  flow = vFlow; // points out to sea
  vec3 swv = swash(P.xz, uTime);
  float tau = swv.y;
  float onBeach = 1.0 - smoothstep(4.0, 22.0, sd);
  float f1 = texture2D(uFoam, P.xz / 4.2 + flow * uTime * 0.05).r;
  float f2 = texture2D(uFoam, P.xz / 1.7 - flow * uTime * 0.11 + 0.37).r;
  float bubbles = f1 * 0.65 + f2 * 0.55;
  float big = texture2D(uFoam, P.xz / 11.0 + flow * uTime * 0.03 + 0.71).r;
  // a) breaking crests
  float foam = vBreak * smoothstep(0.15, 0.65, bubbles + big * 0.3 + 0.25) * 1.6;
  // b) swash front: dense where the sheet is thin, strongest while running up
  float edge = 1.0 - smoothstep(0.0, 0.10 + 0.22 * (1.0 - tau), th);
  float runUp = 1.0 - smoothstep(0.15, 0.45, tau);
  foam += onBeach * edge * smoothstep(0.1, 0.55, bubbles * 0.8 + big * 0.5 + runUp * 0.5) * (0.8 + 0.6 * runUp);
  // c) lace left on the sheet as it drains
  foam += onBeach * smoothstep(0.35, 0.8, bubbles * 0.7 + big * 0.5) * smoothstep(0.05, 0.4, tau) * (1.0 - smoothstep(0.65, 0.98, tau)) * (1.0 - smoothstep(0.0, 0.6, th)) * 1.1;
  // d) churned water in the surf zone
  float surf = (1.0 - smoothstep(0.3, 2.2, depth)) * smoothstep(-2.0, 25.0, sd) * (1.0 - smoothstep(40.0, 70.0, sd));
  foam += surf * smoothstep(0.45, 0.85, bubbles * 0.7 + big * 0.45) * 0.65;
  // e) contact foam at rocks / cliffs where there is no beach
  foam += (1.0 - smoothstep(0.0, 0.35, th)) * smoothstep(0.4, 0.8, bubbles) * 0.6 * (1.0 - onBeach * 0.5);
  // f) whitecaps on steep swell
  foam += smoothstep(0.62, 0.9, vSwell) * smoothstep(0.6, 0.9, f1) * 0.35;
  // g) churn around the traveler
  foam += rp.b * rk * smoothstep(0.2, 0.7, bubbles) * 1.4;
  foam = clamp(foam, 0.0, 1.0) * (1.0 - smoothstep(300.0, 1500.0, dist) * 0.7);
  vec3 foamC = vec3(0.92, 0.95, 0.95) * (uSunColor * max(dot(N, uSunDir), 0.0) * 0.32 * shadow + skyColor(vec3(0.0, 1.0, 0.0)) * 0.75);
  // ---- compose (premultiplied: dst * (1 - a) + src)
  vec3 col = body * (1.0 - trans) + refl * F + spec;
  float a = 1.0 - trans;
  col = mix(col, foamC, foam);
  a = max(a, foam);
  // swash sheet fades out at its very edge
  a *= smoothstep(0.0, 0.012, th);
  col *= smoothstep(0.0, 0.012, th);
  col = applyAtmos(col, P) * (a > 0.0 ? 1.0 : 0.0);
  // fog needs to be applied to the full colour, then premultiply by alpha-ish coverage
  gl_FragColor = vec4(col, a);
}`;

export function makeOcean(D, uniformsExtra) {
  const u = atmUniforms();
  const detailA = periodicNormalTex(256, 3, 70, 9), detailB = periodicNormalTex(256, 17, 60, 14), foam = foamTex(512);
  const shared = {
    uHeightTex: { value: D.textures.height }, uShoreTex: { value: D.textures.shore },
    uMaskTex: { value: D.textures.mask }, uBakeTex: { value: D.textures.bake },
    uWorldHalf: { value: D.half }, uHN: { value: D.N }, uSN: { value: D.MN },
    uDetailA: { value: detailA }, uDetailB: { value: detailB }, uFoam: { value: foam },
    ...uniformsExtra,
  };
  const group = new THREE.Group();
  const levels = [];
  const mk = (geo, lu) => {
    const m = new THREE.ShaderMaterial({
      uniforms: { ...u, ...shared, ...lu }, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    const mesh = new THREE.Mesh(geo, m);
    mesh.frustumCulled = false; mesh.renderOrder = 10;
    group.add(mesh);
    return mesh;
  };
  LEVELS.forEach((s, L) => {
    const lu = { uLevelCenter: { value: new THREE.Vector2() }, uLevelS: { value: s }, uLevelHalf: { value: (K / 2) * s }, uSkirt: { value: 0 }, uInner: { value: new THREE.Vector3(0, 0, -1) } };
    mk(levelGeometry(L), lu);
    levels.push({ s, lu });
  });
  const outer = (K / 2) * LEVELS[LEVELS.length - 1] - 2 * LEVELS[LEVELS.length - 1];
  const skirtU = { uLevelCenter: { value: new THREE.Vector2() }, uLevelS: { value: 1 }, uLevelHalf: { value: 1 }, uSkirt: { value: 1 }, uInner: { value: new THREE.Vector3(0, 0, -1) } };
  mk(skirtGeometry(outer, 80000), skirtU);
  return {
    group, foamTex: foam, detailTex: detailA,
    update(cam) {
      levels.forEach(({ s, lu }, L) => {
        lu.uLevelCenter.value.set(Math.round(cam.x / (2 * s)) * 2 * s, Math.round(cam.z / (2 * s)) * 2 * s);
        if (L > 0) { const i = levels[L - 1]; lu.uInner.value.set(i.lu.uLevelCenter.value.x, i.lu.uLevelCenter.value.y, (K / 2) * i.s); }
      });
      const last = levels[levels.length - 1];
      skirtU.uInner.value.set(last.lu.uLevelCenter.value.x, last.lu.uLevelCenter.value.y, (K / 2) * last.s);
    },
  };
}
