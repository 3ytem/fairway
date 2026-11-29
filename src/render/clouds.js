import * as THREE from 'three';
import { atmUniforms, ATM_GLSL } from '../world/atmosphere.js';
import { mulberry32 } from '../world/noise.js';

// Volumetric clouds: raymarched at reduced resolution through tiling 3D noise, lit by the sun with
// self-shadowing (Beer + powder), a two-lobe phase function for silver linings, and sky ambient.
// The march stops at the scene depth, so land and mountains cut into the clouds correctly.

function noise3D(size, seed, worleyCells) {
  const rnd = mulberry32(seed);
  const data = new Uint8Array(size * size * size * 4);
  // periodic worley at several frequencies (packed in RGBA)
  const layers = worleyCells.map((c) => {
    const pts = new Float32Array(c * c * c * 3);
    for (let i = 0; i < c * c * c; i++) { pts[i * 3] = rnd(); pts[i * 3 + 1] = rnd(); pts[i * 3 + 2] = rnd(); }
    return { c, pts };
  });
  // periodic value-noise "perlin-ish" base for channel 0
  const P = 8, grid = new Float32Array(P * P * P).map(() => rnd());
  const vnoise = (x, y, z, f) => {
    x *= f; y *= f; z *= f;
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = x - xi, yf = y - yi, zf = z - zi;
    const s = (t) => t * t * (3 - 2 * t);
    const g = (a, b, c) => grid[((((a % f) + f) % f) % P) + P * ((((b % f) + f) % f) % P) + P * P * ((((c % f) + f) % f) % P)];
    const u = s(xf), v = s(yf), w = s(zf);
    const l = (a, b, t) => a + (b - a) * t;
    return l(l(l(g(xi, yi, zi), g(xi + 1, yi, zi), u), l(g(xi, yi + 1, zi), g(xi + 1, yi + 1, zi), u), v),
             l(l(g(xi, yi, zi + 1), g(xi + 1, yi, zi + 1), u), l(g(xi, yi + 1, zi + 1), g(xi + 1, yi + 1, zi + 1), u), v), w);
  };
  for (let z = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, w = z / size;
    const o = (x + y * size + z * size * size) * 4;
    const wor = layers.map(({ c, pts }) => {
      const cx = Math.floor(u * c), cy = Math.floor(v * c), cz = Math.floor(w * c);
      let d = 9;
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const ix = (cx + dx + c) % c, iy = (cy + dy + c) % c, iz = (cz + dz + c) % c;
        const k = (ix + iy * c + iz * c * c) * 3;
        let px = (cx + dx + pts[k]) / c - u, py = (cy + dy + pts[k + 1]) / c - v, pz = (cz + dz + pts[k + 2]) / c - w;
        const dd = px * px + py * py + pz * pz;
        if (dd < d) d = dd;
      }
      return 1 - Math.min(1, Math.sqrt(d) * c);
    });
    const perlin = vnoise(u, v, w, 4) * 0.5 + vnoise(u, v, w, 8) * 0.3 + vnoise(u + 0.3, v, w, 8) * 0.2;
    // perlin-worley for the base shape
    const pw = Math.min(1, Math.max(0, perlin * 0.6 + wor[0] * 0.55 - 0.08));
    data[o] = pw * 255; data[o + 1] = wor[0] * 255; data[o + 2] = (wor[1] ?? wor[0]) * 255; data[o + 3] = (wor[2] ?? wor[0]) * 255;
  }
  const t = new THREE.Data3DTexture(data, size, size, size);
  t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
}

const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const MARCH = /* glsl */ `
${ATM_GLSL}
uniform sampler3D uShape; uniform sampler3D uDetail;
uniform sampler2D uDepth;
uniform mat4 uInvProj; uniform mat4 uInvView;
uniform float uNear; uniform float uFar;
uniform vec2 uRes; uniform float uFrame; uniform float uSteps;
varying vec2 vUv;
const float BASE = 700.0, TOP = 3600.0;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float remap(float v, float a, float b, float c, float d) { return c + (v - a) / (b - a) * (d - c); }
// where clouds are, and how tall they grow
vec2 weather(vec2 p) {
  vec2 q = p / 9000.0 + vec2(0.0, uTime * 0.0012);
  float cov = vn2(q) * 0.55 + vn2(q * 2.3 + 4.0) * 0.3 + vn2(q * 5.1 + 9.0) * 0.15;
  cov = smoothstep(0.30, 0.66, cov);
  // keep the zenith over the island clearer so the sun lights the land; more cloud out over the sea
  float d = length(p - vec2(0.0, -200.0));
  cov *= 0.72 + 0.28 * smoothstep(1500.0, 7000.0, d);
  // colossal towers far to the north, over the snowy range
  float tower = smoothstep(0.55, 0.85, vn2(p / 6000.0 + 2.0)) * smoothstep(-9000.0, -16000.0, p.y);
  cov = max(cov, tower * 0.9);
  float tallness = 0.5 + 0.8 * vn2(p / 5000.0 + 7.0) + tower * 1.8;
  return vec2(cov, tallness);
}
float density(vec3 p, bool cheap) {
  vec2 w = weather(p.xz);
  if (w.x < 0.01) return 0.0;
  float top = BASE + (TOP - BASE) * min(w.y, 2.6) * 0.6;
  float hf = (p.y - BASE) / max(top - BASE, 1.0);
  if (hf < 0.0 || hf > 1.0) return 0.0;
  // cumulus profile: flat base, rounded top
  float prof = smoothstep(0.0, 0.08, hf) * smoothstep(1.0, 0.55, hf);
  vec3 wind = vec3(uTime * 6.0, 0.0, uTime * 2.0);
  vec4 sh = texture(uShape, (p + wind) / 4200.0);
  float base = remap(sh.r, -(1.0 - sh.g * 0.6), 1.0, 0.0, 1.0);
  float d = remap(base * prof, 1.0 - w.x, 1.0, 0.0, 1.0);
  if (d <= 0.0) return 0.0;
  if (!cheap) {
    vec4 de = texture(uDetail, (p + wind * 1.6) / 700.0);
    float dn = de.r * 0.6 + de.g * 0.3 + de.b * 0.1;
    d = remap(d, dn * 0.38 * mix(1.0, 0.6, hf), 1.0, 0.0, 1.0);
  }
  return clamp(d, 0.0, 1.0) * 0.022;
}
float hg(float c, float g) { return (1.0 - g * g) / (4.0 * 3.14159 * pow(max(1.0 + g * g - 2.0 * g * c, 1e-4), 1.5)); }
float linDepth(float z) { float ndc = z * 2.0 - 1.0; return (2.0 * uNear * uFar) / (uFar + uNear - ndc * (uFar - uNear)); }

void main() {
  vec4 clip = vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec4 vp = uInvProj * clip; vp /= vp.w;
  vec3 dirV = normalize(vp.xyz);
  vec3 rd = normalize((uInvView * vec4(dirV, 0.0)).xyz);
  vec3 ro = uCamPos;
  // scene distance along the ray
  float z = texture2D(uDepth, vUv).r;
  float sceneDist = z >= 0.99999 ? 1e9 : linDepth(z) / max(dot(dirV, vec3(0, 0, -1)), 1e-3);
  // intersect the cloud slab
  float t0, t1;
  float topMax = BASE + (TOP - BASE) * 2.6 * 0.6;
  if (abs(rd.y) < 1e-4) { gl_FragColor = vec4(0, 0, 0, 1); return; }
  float ta = (BASE - ro.y) / rd.y, tb = (topMax - ro.y) / rd.y;
  t0 = max(min(ta, tb), 0.0); t1 = max(ta, tb);
  t1 = min(t1, min(sceneDist, 60000.0));
  if (t1 <= t0) { gl_FragColor = vec4(0, 0, 0, 1); return; }
  float steps = uSteps;
  float span = t1 - t0;
  float dt = span / steps;
  dt = clamp(dt, 40.0, 900.0);
  float jitter = fract(h21(gl_FragCoord.xy + uFrame * 0.6180339) + uFrame * 0.6180339);
  float t = t0 + dt * jitter;
  float T = 1.0; vec3 L = vec3(0.0);
  float mu = dot(rd, uSunDir);
  float phase = mix(hg(mu, 0.6), hg(mu, -0.25), 0.3) * 4.0 * 3.14159;
  vec3 sunC = uSunColor * 0.9;
  float distWeighted = 0.0, wsum = 0.0;
  for (int i = 0; i < 96; i++) {
    if (float(i) >= steps * 1.6 || t > t1 || T < 0.02) break;
    vec3 p = ro + rd * t;
    float d = density(p, t > 12000.0);
    if (d > 0.0) {
      // light march toward the sun
      float ld = 0.0;
      float ls = 90.0;
      vec3 lp = p;
      for (int j = 0; j < 4; j++) { lp += uSunDir * ls; ld += density(lp, true) * ls; ls *= 2.0; }
      float beer = exp(-ld * 1.1);
      float powder = 1.0 - exp(-d * 2.0 * 90.0);
      float hf = clamp((p.y - BASE) / (TOP - BASE), 0.0, 1.0);
      vec3 amb0 = vec3(0.20, 0.25, 0.32) * clamp(length(uZenith) / 0.41, 0.015, 1.0) + uHorizWarm * 0.22 * uDusk;
      vec3 amb = mix(amb0, skyColor(vec3(0.0, 1.0, 0.0)) * 0.9, hf) * 0.9;
      vec3 S = sunC * beer * mix(1.0, powder, 0.55) * phase + amb;
      float a = exp(-d * dt);
      L += T * S * (1.0 - a);
      distWeighted += t * T * (1.0 - a); wsum += T * (1.0 - a);
      T *= a;
      t += dt * 0.65;
    } else t += dt * 1.25;
  }
  // aerial perspective on the clouds themselves: distant clouds melt into the haze
  float cover = 1.0 - T;
  if (cover > 0.001) {
    float cd = distWeighted / max(wsum, 1e-5);
    vec3 C = L / cover;
    C = applyAtmos(C, ro + rd * cd);
    L = C * cover;
  }
  if (any(isnan(L)) || isnan(T)) { L = vec3(0.0); T = 1.0; }
  gl_FragColor = vec4(L, T);
}`;

export class Clouds {
  constructor(renderer, scale = 0.5) {
    this.r = renderer; this.scale = scale; this.frame = 0;
    const shape = noise3D(64, 11, [4, 8, 16]);
    const detail = noise3D(32, 23, [4, 8, 16]);
    const u = atmUniforms();
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...u, uShape: { value: shape }, uDetail: { value: detail }, uDepth: { value: null },
        uInvProj: { value: new THREE.Matrix4() }, uInvView: { value: new THREE.Matrix4() }, uNear: { value: 0.1 }, uFar: { value: 1000 },
        uRes: { value: new THREE.Vector2() }, uFrame: { value: 0 }, uSteps: { value: 34 } },
      vertexShader: VS, fragmentShader: MARCH, depthTest: false, depthWrite: false,
    });
    this.comp = new THREE.ShaderMaterial({
      uniforms: { uClouds: { value: null }, uPrev: { value: null }, uTex: { value: new THREE.Vector2() } }, vertexShader: VS,
      fragmentShader: `uniform sampler2D uClouds; uniform vec2 uTex; varying vec2 vUv;
        void main(){ // soft 9-tap upsample to hide the dither
          vec4 c = texture2D(uClouds, vUv) * 0.25;
          c += (texture2D(uClouds, vUv + vec2(uTex.x, 0)) + texture2D(uClouds, vUv - vec2(uTex.x, 0)) + texture2D(uClouds, vUv + vec2(0, uTex.y)) + texture2D(uClouds, vUv - vec2(0, uTex.y))) * 0.125;
          c += (texture2D(uClouds, vUv + uTex) + texture2D(uClouds, vUv - uTex) + texture2D(uClouds, vUv + vec2(uTex.x, -uTex.y)) + texture2D(uClouds, vUv + vec2(-uTex.x, uTex.y))) * 0.0625;
          gl_FragColor = vec4(c.rgb, 1.0 - c.a); }`,
      depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.qs = new THREE.Scene(); this.qs.add(this.quad);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }
  resize(W, H) {
    this.rt?.dispose();
    this.rt = new THREE.WebGLRenderTarget(Math.max(1, W * this.scale | 0), Math.max(1, H * this.scale | 0), { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  }
  render(mainRT, camera) {
    if (!this.rt || this.rt.width !== Math.max(1, mainRT.width * this.scale | 0)) this.resize(mainRT.width, mainRT.height);
    const m = this.mat.uniforms;
    m.uDepth.value = mainRT.depthTexture;
    m.uInvProj.value.copy(camera.projectionMatrixInverse); m.uInvView.value.copy(camera.matrixWorld);
    m.uNear.value = camera.near; m.uFar.value = camera.far; m.uFrame.value = (this.frame++ % 64);
    m.uRes.value.set(this.rt.width, this.rt.height);
    const r = this.r;
    this.quad.material = this.mat; r.setRenderTarget(this.rt); r.render(this.qs, this.cam);
    this.comp.uniforms.uClouds.value = this.rt.texture; this.comp.uniforms.uTex.value.set(1 / this.rt.width, 1 / this.rt.height);
    const ac = r.autoClear; r.autoClear = false;
    this.quad.material = this.comp; r.setRenderTarget(mainRT); r.render(this.qs, this.cam);
    r.autoClear = ac;
  }
}
