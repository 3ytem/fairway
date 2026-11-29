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

// Projected grid: a fixed grid in screen space, each vertex cast onto the sea plane. One continuous mesh,
// dense near the viewer and sparse toward the horizon, never any seams or holes, constant cost.
function gridGeometry(cols, rows) {
  const pos = new Float32Array((cols + 1) * (rows + 1) * 3), idx = [];
  let k = 0;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) { pos[k++] = i / cols; pos[k++] = j / rows; pos[k++] = 0; }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx);
  return g;
}

const VERT = /* glsl */ `
${TERRAIN_SAMPLE_GLSL}
uniform vec3 uCamPos; uniform float uTime;
uniform mat4 uInvProj; uniform mat4 uInvView;
uniform sampler2D uFftDisp; uniform float uFftSize; uniform float uWaveScale;
${WAVES_GLSL}
varying vec3 vW; varying float vBreak; varying float vSwell; varying vec3 vN; varying vec2 vFlow; varying float vSd; varying float vAtt; varying float vPh; varying float vDepth; varying float vRk;
void main() {
  // cast this grid point from the screen onto the sea plane
  vec2 ndc = vec2(mix(-1.45, 1.45, position.x), mix(-2.2, 1.02, position.y));
  vec4 v = uInvProj * vec4(ndc, 1.0, 1.0); v /= v.w;
  vec3 dir = normalize((uInvView * vec4(v.xyz, 0.0)).xyz);
  vec3 ro = uCamPos; ro.y = max(ro.y, 0.4);           // project from just above the swell
  dir.y = min(dir.y, -0.0012);                        // rows above the horizon pile up on it, far away
  float tt = min(ro.y / -dir.y, 70000.0);
  vec2 wp = ro.xz + dir.xz * tt;
  float h = terrainH(wp), sd = shoreSD(wp);
  float depth = max(0.0, -h);
  float dist = length(wp - uCamPos.xz);
  float att = smoothstep(0.6, 9.0, depth) * smoothstep(-2.0, 40.0, sd) * (1.0 - smoothstep(3000.0, 9000.0, dist));
  // sample the waves band-limited to this vertex's spacing so the surface never crawls as the grid moves
  float spacing = tt * 0.0052 / max(-dir.y, 0.015);
  float lod = log2(max(spacing / (uFftSize / 256.0), 1.0));
  vec3 disp = textureLod(uFftDisp, wp / uFftSize, lod).xyz * att * uWaveScale;
  disp.xz *= smoothstep(1.5, 14.0, tt);              // no sideways chop right at the lens (keeps the mesh edge off screen)
  vec2 sw = shoreWave(wp, uTime, sd, depth);
  float y = disp.y + sw.x;
  if (sd < 45.0) {
    float R = swash(wp, uTime).x;
    y = max(y * smoothstep(-4.0, 25.0, sd), R * (1.0 - smoothstep(10.0, 45.0, sd)) + y * smoothstep(10.0, 45.0, sd));
  }
  float rk = riverK(wp);
  y = riverSea(y, rk); disp.xz *= 1.0 - rk; vRk = rk;
  vec3 P = vec3(wp.x + disp.x, y, wp.y + disp.z);
  vW = P; vBreak = sw.y; vSwell = disp.y; vSd = sd; vAtt = att * (1.0 - rk); vDepth = depth;
  { float ph = sd / SH_LAMBDA + uTime / SH_PERIOD + shoreOff(wp); float g = fract(ph); vPh = g > 0.5 ? g - 1.0 : g; }
  // normals: swell analytically, shore waves from the slope along the shore distance field
  vec3 n = vec3(0.0, 1.0, 0.0);
  float ex = 3.0;
  vec2 gsd = vec2(shoreSD(wp + vec2(ex, 0.0)) - sd, shoreSD(wp + vec2(0.0, ex)) - sd) / ex;
  float sl = shoreWaveSlope(wp, uTime, sd, depth);
  n.xz -= gsd * sl;
  if (sd < 45.0) n = mix(n, vec3(0.0, 1.0, 0.0), (1.0 - smoothstep(-4.0, 25.0, sd)) * 0.7);
  n.xz *= 1.0 - rk;
  vN = n;
  vFlow = normalize(gsd + 1e-5);
  gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0);
}`;

const FRAG = /* glsl */ `
${TERRAIN_SAMPLE_GLSL}
${ATM_GLSL}
${WAVES_GLSL}
uniform sampler2D uDetailA; uniform sampler2D uDetailB; uniform sampler2D uFoam; uniform sampler2D uWaterN;
uniform sampler2D uRefl; uniform mat4 uReflMatrix; uniform float uReflOn;
uniform sampler2D uScene; uniform vec2 uRes;
vec3 wn(vec2 uv) { return texture2D(uWaterN, uv).rbg * 2.0 - 1.0; }
uniform sampler2D uRipple; uniform vec4 uRippleXform;  // origin xz, 1/size, radius
uniform vec3 uInner; uniform sampler2D uFftNrm; uniform float uFftSize; uniform float uWaveScale;
varying vec3 vW; varying float vBreak; varying float vSwell; varying vec3 vN; varying vec2 vFlow; varying float vSd; varying float vAtt; varying float vPh; varying float vDepth; varying float vRk;
void main() {
  vec3 P = vW;
  float hT = terrainH(P.xz);
  float th = P.y - hT;                 // water thickness above the ground
  if (th < -0.02 || vRk > 0.85) discard;   // up a river the stream's own surface takes over
  th = max(th, 0.0);
  float sd = vSd;
  vec3 toCam = uCamPos - P; float dist = length(toCam); vec3 V = toCam / dist;
  // ---- normal: wave field by finite differences + two scrolling detail layers + player ripples
  // FFT normal (two scales to hide tiling far away) with the shore-wave tilt from the vertex stage
  vec4 f1n = texture2D(uFftNrm, P.xz / uFftSize);
  vec4 f2n = texture2D(uFftNrm, mat2(0.8, -0.6, 0.6, 0.8) * P.xz / (uFftSize * 2.7) + 0.31);
  float farK = smoothstep(150.0, 900.0, dist);
  vec3 fn = normalize(mix(f1n.xyz, normalize(f1n.xyz + f2n.xyz), farK * 0.6));
  fn = normalize(vec3(fn.x * uWaveScale, fn.y, fn.z * uWaveScale));
  float jac = mix(f1n.w, min(f1n.w, f2n.w + 0.2), farK);
  vec3 N = normalize(mix(vec3(0.0, 1.0, 0.0), fn, vAtt) + vec3(vN.x, 0.0, vN.z));
  float dfade = 1.0 - smoothstep(60.0, 900.0, dist);
  vec3 n1 = wn(P.xz / 31.0 + uTime * vec2(0.010, 0.007));
  vec3 n2 = wn(P.xz / 11.0 + uTime * vec2(-0.016, 0.012));
  vec3 n3 = wn(P.xz / 4.3 + uTime * vec2(0.022, -0.027));
  vec3 n4 = wn(P.xz / 1.7 + uTime * vec2(-0.03, -0.02));
  vec2 det = n1.xz * 0.5 + n2.xz * 0.45 + (n3.xz * 0.35 + n4.xz * 0.2) * dfade;
  // ripples the traveler makes
  vec2 ruv = (P.xz - uRippleXform.xy) * uRippleXform.z;
  float rk = 1.0 - smoothstep(uRippleXform.w * 0.6, uRippleXform.w, length(P.xz - uCamPos.xz));
  vec2 tx = vec2(1.0 / 256.0, 0.0);
  vec4 rp = texture2D(uRipple, ruv);
  vec2 rg = vec2(texture2D(uRipple, ruv - tx).r - texture2D(uRipple, ruv + tx).r, texture2D(uRipple, ruv - tx.yx).r - texture2D(uRipple, ruv + tx.yx).r) * 2.5 * rk;
  N = normalize(N + vec3(det.x, 0.0, det.y) * 0.16 + vec3(rg.x, 0.0, rg.y) * 0.6);
  float NdV = max(dot(N, V), 0.0);
  float F = 0.02 + 0.98 * pow(clamp(1.0 - NdV, 0.0, 1.0), 5.0);
  vec2 wuv = worldUV(P.xz);
  float shadow = bakeSh(texture2D(uBakeTex, wuv).g);
  // ---- reflection: the sky (same model as the dome), with a horizon lift
  vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.02;
  vec3 refl = skyColor(R) * 0.85;
  {
    vec4 rc = uReflMatrix * vec4(P.x, 0.0, P.z, 1.0);
    vec2 rv = rc.xy / rc.w + N.xz * 0.035 * (1.0 - smoothstep(200.0, 2500.0, dist) * 0.7);
    vec3 rt = texture2D(uRefl, clamp(rv, 0.001, 0.999)).rgb * 0.9;
    vec2 eg = smoothstep(vec2(0.0), vec2(0.06), rv) * smoothstep(vec2(1.0), vec2(0.94), rv);
    refl = mix(refl, rt, uReflOn * eg.x * eg.y);
  }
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
  float lightK = dayLight();
  float sunAmt = (max(uSunDir.y, 0.0) * 0.8 + 0.25) * lightK;
  body *= (0.45 + 0.55 * shadow) * sunAmt * 1.6;
  // light through the wave crests
  float crest = clamp(vSwell * 0.9 + 0.3, 0.0, 1.0);
  float back = pow(max(dot(V, -uSunDir) * 0.5 + 0.5, 0.0), 4.0);
  body += vec3(0.04, 0.24, 0.20) * crest * (0.35 + back * 1.6) * shadow * (1.0 - smoothstep(2.0, 30.0, depth) * 0.3) * lightK;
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
  // a2) broken waves: a band of churning white water that rolls toward the beach behind each crest
  float brokenZone = smoothstep(2.4, 0.7, vDepth) * smoothstep(-3.0, 4.0, sd) * (1.0 - smoothstep(55.0, 85.0, sd));
  float bore = brokenZone * smoothstep(-0.05, 0.0, vPh) * (1.0 - smoothstep(0.04, 0.32, vPh));
  foam += bore * smoothstep(0.05, 0.55, bubbles * 0.8 + big * 0.6) * 1.4;
  // b) swash front: dense where the sheet is thin, strongest while running up
  float edge = 1.0 - smoothstep(0.0, 0.10 + 0.22 * (1.0 - tau), th);
  float runUp = 1.0 - smoothstep(0.15, 0.45, tau);
  foam += onBeach * edge * smoothstep(0.05, 0.5, bubbles * 0.8 + big * 0.5 + runUp * 0.6) * (1.0 + 0.6 * runUp);
  // the sheet itself is aerated and milky while it runs up
  foam += onBeach * runUp * (1.0 - smoothstep(0.0, 0.5, th)) * smoothstep(0.25, 0.7, bubbles + big * 0.4) * 0.7;
  // c) lace left on the sheet as it drains
  foam += onBeach * smoothstep(0.35, 0.8, bubbles * 0.7 + big * 0.5) * smoothstep(0.05, 0.4, tau) * (1.0 - smoothstep(0.65, 0.98, tau)) * (1.0 - smoothstep(0.0, 0.6, th)) * 1.1;
  // d) churned water in the surf zone
  float surf = (1.0 - smoothstep(0.3, 2.2, depth)) * smoothstep(-2.0, 25.0, sd) * (1.0 - smoothstep(40.0, 70.0, sd));
  foam += surf * smoothstep(0.75, 0.95, bubbles * 0.7 + big * 0.45) * 0.25;
  // e) contact foam at rocks / cliffs where there is no beach
  foam += (1.0 - smoothstep(0.0, 0.07, th)) * smoothstep(0.35, 0.75, bubbles) * 0.55 * (1.0 - onBeach * 0.6) * (1.0 - smoothstep(3.0, 8.0, sd));
  // f) whitecaps where the FFT surface folds over (Jacobian < 1)
  foam += smoothstep(0.55, 0.15, jac) * vAtt * smoothstep(0.4, 0.8, bubbles + big * 0.35) * 0.8;
  // g) churn around the traveler
  foam += rp.b * rk * smoothstep(0.35, 0.8, bubbles) * 0.8;
  foam = clamp(foam, 0.0, 1.0) * (1.0 - smoothstep(300.0, 1500.0, dist) * 0.7) * (1.0 - smoothstep(0.1, 0.6, vRk));
  vec3 foamC = vec3(0.92, 0.95, 0.95) * (uSunColor * max(dot(N, uSunDir), 0.0) * 0.32 * shadow + skyColor(vec3(0.0, 1.0, 0.0)) * 0.75);
  // ---- compose: look through the surface at what lies beneath, absorbed per colour by the depth travelled
  vec2 suv = gl_FragCoord.xy / uRes;
  float path = th / max(abs(V.y), 0.12);
  vec2 off = N.xz * 0.045 * clamp(th, 0.0, 2.0) / (1.0 + dist * 0.04);
  vec3 behind = texture2D(uScene, clamp(suv + off, 0.001, 0.999)).rgb;
  vec3 straight = texture2D(uScene, suv).rgb;
  vec3 absorb = vec3(0.46, 0.085, 0.06);
  vec3 T3 = exp(-absorb * path);
  vec3 scatter = mix(vec3(0.012, 0.075, 0.085), vec3(0.03, 0.16, 0.15), crest * 0.6) * (0.45 + 0.55 * shadow) * sunAmt * 1.6;
  scatter += vec3(0.04, 0.22, 0.19) * crest * back * 0.8 * shadow * lightK;
  vec3 under = behind * T3 + scatter * (1.0 - T3);
  vec3 col = mix(under, refl, F) + spec * (1.0 - foam);
  col = mix(col, foamC, foam);
  col = applyAtmos(col, P);
  // the thin edge of a swash sheet melts into the sand behind it
  col = mix(straight, col, clamp(smoothstep(0.0, 0.02, th) + smoothstep(8.0, 12.0, sd), 0.0, 1.0));
  float a = 1.0;
  if (!gl_FrontFacing) {
    // seen from below (a crest passing over the camera): the underside of the surface
    vec3 up = vec3(0.02, 0.13, 0.15) * (0.6 + 0.4 * shadow) * 1.4 + foamC * foam * 0.3;
    col = applyAtmos(up, P); a = 0.92;
  }
  gl_FragColor = vec4(col, a);
}`;

export function makeOcean(D, uniformsExtra, waterNormals, fft, postU) {
  const u = atmUniforms();
  const detailA = periodicNormalTex(256, 3, 70, 9), detailB = periodicNormalTex(256, 17, 60, 14), foam = foamTex(512);
  const shared = {
    uHeightTex: { value: D.textures.height }, uShoreTex: { value: D.textures.shore }, uRiverTex: { value: D.textures.river },
    uMaskTex: { value: D.textures.mask }, uBakeTex: { value: D.textures.bake },
    uWorldHalf: { value: D.half }, uHN: { value: D.N }, uSN: { value: D.MN },
    uDetailA: { value: detailA }, uDetailB: { value: detailB }, uFoam: { value: foam }, uWaterN: { value: waterNormals },
    uFftDisp: { value: fft.disp.texture }, uFftNrm: { value: fft.nrm.texture }, uFftSize: { value: fft.size }, uWaveScale: { value: 1 },
    ...postU,
    ...uniformsExtra,
  };
  const group = new THREE.Group();
  const lu = { uInvProj: { value: new THREE.Matrix4() }, uInvView: { value: new THREE.Matrix4() }, uInner: { value: new THREE.Vector3(0, 0, -1) } };
  const m = new THREE.ShaderMaterial({
    uniforms: { ...u, ...shared, ...lu }, vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: true, side: THREE.DoubleSide,
    blending: THREE.NoBlending,
  });
  const mesh = new THREE.Mesh(gridGeometry(384, 288), m);
  mesh.frustumCulled = false; mesh.renderOrder = 10;
  group.add(mesh);
  return {
    group, foamTex: foam, detailTex: detailA, shared,
    update(camera) {
      lu.uInvProj.value.copy(camera.projectionMatrixInverse);
      lu.uInvView.value.copy(camera.matrixWorld);
    },
  };
}
