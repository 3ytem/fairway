// The sea, written twice: GLSL for the GPU and the same maths in JS for the traveler (swimming,
// wading, splashes). Three parts:
//   1. open-ocean swell (Gerstner), damped in shallow water,
//   2. shore waves: crests that follow the shoreline distance field, steepen as the water shoals and
//      break over the sandbar and the shallows,
//   3. swash: each wave runs up the beach as a thin sheet and drains back, leaving foam and wet sand.

export const SWELL = [ // dirX, dirZ, wavelength, amplitude, steepness
  [0.28, -0.96, 74, 0.42, 0.45],
  [-0.22, -0.97, 47, 0.27, 0.5],
  [0.62, -0.78, 29, 0.14, 0.55],
  [0.92, 0.38, 13, 0.055, 0.6],
  [-0.72, -0.69, 8.5, 0.035, 0.6],
  [0.15, 0.99, 5.2, 0.02, 0.55],
];
export const SHORE = { lambda: 32, period: 8.8, amp: 0.68 };

const G = 9.81;
const fract = (x) => x - Math.floor(x);
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (c) => fract(Math.sin(c * 12.9898) * 43758.5453);

// along-shore phase offset (oblique, uneven arrival)
export const shoreOff = (x, z) => 0.18 * Math.sin(x * 0.0041 + z * 0.0023) + 0.12 * Math.sin(x * -0.0017 + z * 0.0052 + 1.3) + 0.05 * Math.sin(x * 0.019 + z * 0.011);

export function runupMax(c, x, z) {
  // sets of waves: every few cycles a bigger one
  const set = 0.55 + 0.45 * Math.sin(c * 0.9);
  return 0.32 + 0.38 * hash(c) * set + 0.12 * Math.sin(x * 0.013 - z * 0.009);
}
export function runup(tau, rmax) {
  if (tau < 0.22) return rmax * Math.sin((tau / 0.22) * Math.PI * 0.5);
  return rmax * Math.exp(-(tau - 0.22) * 3.4) * (1 - smooth(0.7, 1.0, tau)) - 0.12 * smooth(0.6, 0.95, tau);
}

// height of the sea surface at (x,z), given terrain height h and shore distance sd
export function seaHeight(x, z, t, h, sd, swellFn) {
  const depth = Math.max(0, -h);
  // 1. swell, fading in the shallows
  const att = smooth(0.6, 9, depth) * smooth(-2, 40, sd);
  let y = 0;
  if (att > 0) {
    if (swellFn) y += swellFn(x, z, t) * att;
    else for (const [dx, dz, L, A, Q] of SWELL) {
      const k = (2 * Math.PI) / L, w = Math.sqrt(G * k);
      y += A * att * Math.sin(k * (dx * x + dz * z) - w * t);
    }
  }
  // 2. shore waves
  const off = shoreOff(x, z);
  const ph = sd / SHORE.lambda + t / SHORE.period + off;
  let g = fract(ph); if (g > 0.5) g -= 1;
  const prof = g < 0 ? Math.exp(-((g / 0.06) ** 2)) : Math.exp(-((g / 0.22) ** 2));
  let A = SHORE.amp * smooth(260, 110, sd) * (1 + 0.7 * (1 - smooth(0.6, 6, depth)));
  A *= 0.35 + 0.65 * smooth(0.15, 1.5, depth);
  y += A * (prof - 0.18);
  // 3. swash on the beach
  if (sd < 45) {
    const cyc = t / SHORE.period + off;
    const c = Math.floor(cyc), tau = cyc - c;
    const R = runup(tau, runupMax(c, x, z));
    y = Math.max(y * smooth(-4, 25, sd), R * (1 - smooth(10, 45, sd)) + y * smooth(10, 45, sd));
  }
  return y;
}

// GLSL: same functions. Requires uniforms uTime, uHeightTex/uShoreTex + helpers from TERRAIN_SAMPLE_GLSL.
export const WAVES_GLSL = /* glsl */ `
const int NSWELL = ${SWELL.length};
const vec4 SW_DIR_L[NSWELL] = vec4[](${SWELL.map(([dx, dz, L, A, Q]) => `vec4(${dx.toFixed(4)}, ${dz.toFixed(4)}, ${L.toFixed(3)}, ${A.toFixed(4)})`).join(',')});
const float SW_Q[NSWELL] = float[](${SWELL.map((s) => s[4].toFixed(3)).join(',')});
const float SH_LAMBDA = ${SHORE.lambda.toFixed(3)};
const float SH_PERIOD = ${SHORE.period.toFixed(3)};
const float SH_AMP = ${SHORE.amp.toFixed(3)};
float fwHash(float c) { return fract(sin(c * 12.9898) * 43758.5453); }
float shoreOff(vec2 p) { return 0.18 * sin(p.x * 0.0041 + p.y * 0.0023) + 0.12 * sin(p.x * -0.0017 + p.y * 0.0052 + 1.3) + 0.05 * sin(p.x * 0.019 + p.y * 0.011); }
float runupMax(float c, vec2 p) { float set = 0.55 + 0.45 * sin(c * 0.9); return 0.32 + 0.38 * fwHash(c) * set + 0.12 * sin(p.x * 0.013 - p.y * 0.009); }
float runupAt(float tau, float rmax) {
  if (tau < 0.22) return rmax * sin(tau / 0.22 * 1.5707963);
  return rmax * exp(-(tau - 0.22) * 3.4) * (1.0 - smoothstep(0.7, 1.0, tau)) - 0.12 * smoothstep(0.6, 0.95, tau);
}
// swell with Gerstner horizontal displacement (vertex) -> returns offset
vec3 swellDisp(vec2 p, float t, float att) {
  vec3 o = vec3(0.0);
  for (int i = 0; i < NSWELL; i++) {
    vec4 s = SW_DIR_L[i];
    float k = 6.2831853 / s.z, w = sqrt(9.81 * k);
    float ph = k * dot(s.xy, p) - w * t;
    float A = s.w * att;
    o.y += A * sin(ph);
    o.xz -= s.xy * (SW_Q[i] * A * cos(ph));
  }
  return o;
}
// swell normal (Gerstner) at p
vec3 swellNormal(vec2 p, float t, float att) {
  vec3 n = vec3(0.0, 1.0, 0.0);
  for (int i = 0; i < NSWELL; i++) {
    vec4 s = SW_DIR_L[i];
    float k = 6.2831853 / s.z, w = sqrt(9.81 * k);
    float ph = k * dot(s.xy, p) - w * t;
    float A = s.w * att;
    n.xz -= s.xy * (k * A * cos(ph));
    n.y -= SW_Q[i] * k * A * sin(ph);
  }
  return n;
}
// derivative of the shore wave height along increasing sd
float shoreWaveSlope(vec2 p, float t, float sd, float depth) {
  float ph = sd / SH_LAMBDA + t / SH_PERIOD + shoreOff(p);
  float g = fract(ph); if (g > 0.5) g -= 1.0;
  float w = g < 0.0 ? 0.06 : 0.22;
  float dprof = -2.0 * g / (w * w) * exp(-pow(g / w, 2.0));
  float A = SH_AMP * smoothstep(260.0, 110.0, sd) * (1.0 + 0.7 * (1.0 - smoothstep(0.6, 6.0, depth)));
  A *= 0.35 + 0.65 * smoothstep(0.15, 1.5, depth);
  return A * dprof / SH_LAMBDA;
}
// shore wave height part + breaking amount (y)
vec2 shoreWave(vec2 p, float t, float sd, float depth) {
  float ph = sd / SH_LAMBDA + t / SH_PERIOD + shoreOff(p);
  float g = fract(ph); if (g > 0.5) g -= 1.0;
  float prof = g < 0.0 ? exp(-pow(g / 0.06, 2.0)) : exp(-pow(g / 0.22, 2.0));
  float A = SH_AMP * smoothstep(260.0, 110.0, sd) * (1.0 + 0.7 * (1.0 - smoothstep(0.6, 6.0, depth)));
  A *= 0.35 + 0.65 * smoothstep(0.15, 1.5, depth);
  // breaking: steep crest face over shallow water
  float brk = smoothstep(2.6, 0.5, depth) * smoothstep(-0.12, 0.0, g) * (1.0 - smoothstep(0.0, 0.16, g)) * smoothstep(60.0, 20.0, sd);
  return vec2(A * (prof - 0.18), brk);
}
// swash: returns (level, tau, rmax)
vec3 swash(vec2 p, float t) {
  float cyc = t / SH_PERIOD + shoreOff(p);
  float c = floor(cyc), tau = cyc - c;
  float rmax = runupMax(c, p);
  return vec3(runupAt(tau, rmax), tau, rmax);
}
float seaHeight(vec2 p, float t, float h, float sd) {
  float depth = max(0.0, -h);
  float att = smoothstep(0.6, 9.0, depth) * smoothstep(-2.0, 40.0, sd);
  float y = 0.0;
  for (int i = 0; i < NSWELL; i++) { vec4 s = SW_DIR_L[i]; float k = 6.2831853 / s.z, w = sqrt(9.81 * k); y += s.w * att * sin(k * dot(s.xy, p) - w * t); }
  y += shoreWave(p, t, sd, depth).x;
  if (sd < 45.0) {
    float R = swash(p, t).x;
    y = max(y * smoothstep(-4.0, 25.0, sd), R * (1.0 - smoothstep(10.0, 45.0, sd)) + y * smoothstep(10.0, 45.0, sd));
  }
  return y;
}
`;

// GLSL: terrain height/shore sampling (manual bilinear so GPU == CPU)
export const TERRAIN_SAMPLE_GLSL = /* glsl */ `
uniform sampler2D uHeightTex;
uniform sampler2D uShoreTex;
uniform sampler2D uMaskTex;
uniform sampler2D uBakeTex;
uniform sampler2D uRiverTex;
uniform float uWorldHalf;
uniform float uHN;   // heightmap samples per side
uniform float uSN;   // shore map samples per side
// the mainland: a second map off to the north (uMap2 = centre x, centre z, half size, samples per side; w = 0: none)
uniform sampler2D uHeightTex2;
uniform sampler2D uShoreTex2;
uniform sampler2D uMaskTex2;
uniform sampler2D uBakeTex2;
uniform vec4 uMap2;
uniform float uSN2;
float sampleBilAt(sampler2D tex, float n, vec2 lp, float half_, float outside) {
  vec2 uv = (lp + half_) / (2.0 * half_) * (n - 1.0);
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > n - 1.0 || uv.y > n - 1.0) return outside;
  vec2 i = min(floor(uv), vec2(n - 2.0));
  vec2 f = uv - i;
  ivec2 ii = ivec2(i);
  float a = texelFetch(tex, ii, 0).r, b = texelFetch(tex, ii + ivec2(1, 0), 0).r;
  float c = texelFetch(tex, ii + ivec2(0, 1), 0).r, d = texelFetch(tex, ii + ivec2(1, 1), 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float sampleBil(sampler2D tex, float n, vec2 xz, float outside) { return sampleBilAt(tex, n, xz, uWorldHalf, outside); }
bool inMap1(vec2 xz) { return abs(xz.x) < uWorldHalf && abs(xz.y) < uWorldHalf; }
bool inMap2(vec2 xz) { return uMap2.w > 0.0 && !inMap1(xz) && abs(xz.x - uMap2.x) < uMap2.z && abs(xz.y - uMap2.y) < uMap2.z; }
float terrainH(vec2 xz) {
  if (inMap2(xz)) return sampleBilAt(uHeightTex2, uMap2.w, xz - uMap2.xy, uMap2.z, -80.0);
  return sampleBil(uHeightTex, uHN, xz, -80.0);
}
float shoreSD(vec2 xz) {
  if (inMap2(xz)) return sampleBilAt(uShoreTex2, uSN2, xz - uMap2.xy, uMap2.z, 400.0);
  return sampleBil(uShoreTex, uSN, xz, 400.0);
}
float riverK(vec2 xz) { return inMap1(xz) ? sampleBil(uRiverTex, uSN, xz, 0.0) : 0.0; }
// the sea surface inside a river mouth: waves die out and the level sinks under the river's own surface
float riverSea(float y, float rk) { return y * (1.0 - rk) - 0.6 * rk; }
vec2 worldUV(vec2 xz) { return (xz + uWorldHalf) / (2.0 * uWorldHalf); }
vec2 worldUV2(vec2 xz) { return (xz - uMap2.xy + uMap2.z) / (2.0 * uMap2.z); }
// mask (R sand, G grass, B pebbles, A forest) and bake (R ao, G sun shadow, B wet) wherever xz is
vec4 maskAt(vec2 xz) { if (inMap2(xz)) return texture2D(uMaskTex2, worldUV2(xz)); if (!inMap1(xz)) return vec4(0.0); return texture2D(uMaskTex, worldUV(xz)); }
vec4 bakeAt(vec2 xz) { if (inMap2(xz)) return texture2D(uBakeTex2, worldUV2(xz)); if (!inMap1(xz)) return vec4(1.0, 1.0, 0.0, 0.0); return texture2D(uBakeTex, worldUV(xz)); }
`;
