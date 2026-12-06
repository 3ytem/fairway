import * as THREE from 'three';
import { TERRAIN_SAMPLE_GLSL, WAVES_GLSL } from './waves.js';
import { atmUniforms, ATM_GLSL } from './atmosphere.js';
import { STYLE_GLSL } from './style.js';
import { WORM_GROUND_GLSL } from './wormGround.js';

// GPU clipmap terrain: concentric grids around the camera that double in spacing, morph into each
// other (no cracks, no popping) and read heights straight from the baked heightmap.
const K = 128;                 // cells per level side
const LEVELS = [0.25, 0.5, 1, 2, 4, 8, 16, 32, 64];   // 25 cm under the traveler (trenches in snow, prints), out to ~4 km

function levelGeometry(L) {
  const pos = [], idx = [];
  const n = K + 1;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pos.push(i - K / 2, 0, j - K / 2);
  const hole = L === 0 ? -1 : K / 4 - 2;
  for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) {
    const ci = i - K / 2 + 0.5, cj = j - K / 2 + 0.5;
    if (Math.abs(ci) < hole && Math.abs(cj) < hole) continue;
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    // alternate the diagonal so the mesh is symmetric
    if ((i + j) % 2) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  return g;
}

export const TERRAIN_FRAG_GLSL = /* glsl */ `
uniform sampler2D uMask2Tex;     // R rock, G snow (painted)
uniform float uMatBlend;        // how wide the noisy blend between materials is (0.05 sharp .. 0.6 soft)
uniform float uMatGrid;         // placeholder grid lines on (1) / off (0)
uniform float uSnowLine;        // snow settles above this height
uniform float uRockSlope;       // rock shows on slopes steeper than this (1 - normal.y)
uniform float uSandLook;        // 1: stylized sand (warm, rippled, glittering), 0: the placeholder grid
uniform sampler2D uFoam;
uniform sampler2D uPrints;      // footprints / trampling (world-locked, wrapping)
uniform vec4 uPrintsXform;      // xz origin, 1/size, fade radius
varying vec3 vFwWorld;
varying vec3 vTerrN;

float fwN(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fwN(i), fwN(i + vec2(1, 0)), f.x), mix(fwN(i + vec2(0, 1)), fwN(i + vec2(1, 1)), f.x), f.y); }
float fbm2(vec2 p) { return vnoise(p) * 0.5 + vnoise(p * 2.03 + 7.1) * 0.25 + vnoise(p * 4.1 + 3.3) * 0.125 + vnoise(p * 8.3 + 1.7) * 0.0625; }
// stylized wind ripples: a gentle windward slope up to a sharp crest, then a short steep lee; the lines
// meander. Returns the slope of the ripple surface along the wind (world xz), for the normal.
vec2 sandRipple(vec2 p, float wl, float warp, float seed) {
  vec2 D = normalize(vec2(0.94, 0.34));
  vec2 Q = vec2(-D.y, D.x);
  float ph = (dot(p, D) + warp * (vnoise(p * 0.11 + seed) - 0.5) * 6.0 + sin(dot(p, Q) * 0.35 / wl + seed) * wl * 0.6) / wl;
  float r = fract(ph);
  // height profile h(r): rise over 0..0.78, fall over 0.78..1 -> derivative
  float dh = r < 0.78 ? (1.0 / 0.78) * (1.0 - pow(r / 0.78 * 2.0 - 1.0, 2.0)) * 1.5 : -(1.0 / 0.22) * (1.0 - pow((r - 0.78) / 0.22 * 2.0 - 1.0, 2.0)) * 1.5;
  return D * dh;
}

// placeholder surface: flat colour, a 1 m grid with a bolder line every 4 m and a faint 2 m checker, so
// sizes, slopes and the edges between materials are easy to read while the real look is decided
vec3 placeholder(vec3 base, vec2 p, float camD) {
  vec2 g1 = abs(fract(p) - 0.5), g4 = abs(fract(p * 0.25) - 0.5);
  float fw = max(0.012, camD * 0.0012);
  float l1 = 1.0 - smoothstep(0.5 - fw, 0.5, max(g1.x, g1.y)) ;
  float l4 = 1.0 - smoothstep(0.5 - fw * 0.5, 0.5, max(g4.x, g4.y));
  l1 = 1.0 - l1; l4 = 1.0 - l4;
  float chk = mod(floor(p.x * 0.5) + floor(p.y * 0.5), 2.0);
  vec3 c = base * (0.97 + 0.06 * chk);
  float fade = 1.0 - smoothstep(30.0, 140.0, camD);
  c *= 1.0 - uMatGrid * (l1 * 0.10 * fade + l4 * 0.22 * (1.0 - smoothstep(80.0, 400.0, camD)));
  return c;
}
`;

export async function makeTerrain(D, asset, extraUniforms) {
  const u = atmUniforms();
  const shared = {
    ...D.uniforms, uMound: { value: new THREE.Vector4(0, 0, 0, 1) }, uMoundDir: { value: new THREE.Vector4(1, 0, 0, 0) },
    uWormRim: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 1, 0)) },
    uMatBlend: { value: 0.22 }, uMatGrid: { value: 0 }, uSnowLine: { value: D.meta?.snowLine ?? 55 }, uRockSlope: { value: 0.27 }, uSandLook: { value: 1 },
    ...extraUniforms,
  };
  const group = new THREE.Group();
  const levels = [];
  LEVELS.forEach((s, L) => {
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
    const lu = {
      uLevelCenter: { value: new THREE.Vector2() }, uLevelS: { value: s }, uLevelHalf: { value: (K / 2) * s },
      uInner: { value: new THREE.Vector3(0, 0, -1) }, // xz center, half (negative = none)
    };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u, shared, lu);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          ${TERRAIN_SAMPLE_GLSL}
          uniform vec3 uCamPos;
          uniform vec2 uLevelCenter; uniform float uLevelS; uniform float uLevelHalf;
          uniform vec4 uMound;   // a sandworm swimming shallow: x, z, height, radius
          uniform vec4 uMoundDir;   // its heading (x, z) and the length of the ridge it pushes up behind its head
          uniform vec4 uWormRim[4]; // where its body goes in or out of the ground: x, z, body radius, strength
          ${WORM_GROUND_GLSL}
          varying vec3 vFwWorld; varying vec3 vTerrN;
          uniform sampler2D uMask2Tex; uniform sampler2D uPrints; uniform vec4 uPrintsXform;
          // the soft layer: deep snow (and flour-soft dunes) stands this far over the ground, except where he has
          // waded through it (the prints' blue: a trench, with the snow pushed up into a berm along its sides)
          float softLift(vec2 p) {
            if (!inMap1(p)) return 0.0;
            float s = texture2D(uMask2Tex, worldUV(p)).b; if (s < 0.01) return 0.0;
            float depth = s * 0.55;
            float near = 1.0 - smoothstep(38.0, 52.0, length(p - uCamPos.xz));
            if (near <= 0.0) return depth;
            vec2 puv = (p - uPrintsXform.xy) * uPrintsXform.z; float o = 0.75 * uPrintsXform.z;
            float tr = texture2D(uPrints, puv).b;
            float ring = (texture2D(uPrints, puv + vec2(o, 0.0)).b + texture2D(uPrints, puv - vec2(o, 0.0)).b + texture2D(uPrints, puv + vec2(0.0, o)).b + texture2D(uPrints, puv - vec2(0.0, o)).b) * 0.25;
            float berm = max(0.0, ring - tr) * 0.7;
            return depth * (1.0 - tr * near) + depth * berm * near;
          }`)
        .replace('#include <beginnormal_vertex>', `
          vec2 wp = position.xz * uLevelS + uLevelCenter;
          vec2 dd = abs(wp - uCamPos.xz);
          float rr = max(dd.x, dd.y);
          float morph = smoothstep(uLevelHalf * 0.55, uLevelHalf - 3.0 * uLevelS, rr);
          vec2 gg = wp / uLevelS;
          wp -= (fract(gg * 0.5) * 2.0) * uLevelS * morph;
          float sl0 = softLift(wp);
          float th = terrainH(wp) + wormGround(wp) + sl0;
          float e = max(uLevelS, 1.6);
          vec3 objectNormal = normalize(vec3(terrainH(wp - vec2(e, 0.0)) + wormGround(wp - vec2(e, 0.0)) - terrainH(wp + vec2(e, 0.0)) - wormGround(wp + vec2(e, 0.0)), 2.0 * e,
                                             terrainH(wp - vec2(0.0, e)) + wormGround(wp - vec2(0.0, e)) - terrainH(wp + vec2(0.0, e)) - wormGround(wp + vec2(0.0, e))));
          if (sl0 > 0.0 && uLevelS < 1.5) {
            // the trench's own slopes (fine rings only)
            float es = uLevelS * 1.5;
            vec3 sn = vec3(softLift(wp - vec2(es, 0.0)) - softLift(wp + vec2(es, 0.0)), 2.0 * es, softLift(wp - vec2(0.0, es)) - softLift(wp + vec2(0.0, es)));
            objectNormal = normalize(objectNormal / max(objectNormal.y, 0.2) + vec3(sn.x, 0.0, sn.z) / (2.0 * es));
          }
          vTerrN = objectNormal;`)
        .replace('#include <begin_vertex>', `vec3 transformed = vec3(wp.x, th, wp.y); vFwWorld = transformed;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          ${TERRAIN_SAMPLE_GLSL}
          ${ATM_GLSL}
          ${WAVES_GLSL}
          ${STYLE_GLSL}
          ${TERRAIN_FRAG_GLSL}
          uniform vec3 uInner;
          float fwWet; float fwRough; vec3 fwNrm; float fwAO; float fwShadow; float fwGlint; float fwRim;`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          if (uInner.z > 0.0 && all(lessThan(abs(vFwWorld.xz - uInner.xy), vec2(uInner.z - 0.02)))) discard;
          if (length(vFwWorld.xz - uCamPos.xz) > 3900.0) discard;`)
        .replace('#include <map_fragment>', `
          vec3 P = vFwWorld;
          vec3 Ng = normalize(vTerrN);
          float camD = length(P - uCamPos);
          vec2 wuv = worldUV(P.xz);
          vec4 msk = maskAt(P.xz);
          vec4 bk = bakeAt(P.xz);
          fwAO = bk.r; fwShadow = bakeSh(bk.g);
          float slope = 1.0 - Ng.y;
          float macro = fbm2(P.xz * 0.012);
          float mid = fbm2(P.xz * 0.09);
          // ---- materials: six weights from the painted masks plus rock on steep ground and snow up high,
          // blended by height-blending against a per-material noise so the edges are organic, not smeared
          vec4 msk2 = inMap1(P.xz) ? texture2D(uMask2Tex, worldUV(P.xz)) : vec4(0.0);
          float autoRock = smoothstep(uRockSlope - 0.06, uRockSlope + 0.08, slope + (macro - 0.5) * 0.1);
          float autoSnow = smoothstep(uSnowLine - 6.0, uSnowLine + 10.0, P.y + (macro - 0.5) * 12.0) * (1.0 - smoothstep(0.55, 0.8, slope));
          float wR = max(msk2.r, autoRock), wS = max(msk2.g, autoSnow);
          float base6[6]; base6[0] = msk.r; base6[1] = msk.g; base6[2] = msk.b; base6[3] = msk.a; base6[4] = wR; base6[5] = wS;
          // rock and snow lie on top of the ground materials
          for (int i = 0; i < 4; i++) base6[i] *= (1.0 - wR) * (1.0 - wS);
          base6[4] *= 1.0 - wS;
          float w6[6]; float hmax = -10.0;
          // edge noise only for the materials present here (most pixels have one or two, not six); the fine octave
          // is dropped far off where it is under a pixel anyway
          float nearK = 1.0 - smoothstep(60.0, 120.0, camD);
          for (int i = 0; i < 6; i++) {
            w6[i] = -10.0;
            if (base6[i] > 0.001) {
              float fi = float(i);
              float hn = (fbm2(P.xz * 0.45 + fi * 17.3) - 0.5) * 0.7;
              if (nearK > 0.0) hn += (vnoise(P.xz * 2.3 + fi * 5.1) - 0.5) * 0.25 * nearK;
              w6[i] = base6[i] + hn * uMatBlend * 2.0;
            }
            hmax = max(hmax, w6[i]);
          }
          float tot = 0.0;
          for (int i = 0; i < 6; i++) { w6[i] = max(w6[i] - hmax + uMatBlend, 0.0); tot += w6[i]; }
          tot = max(tot, 1e-4);
          for (int i = 0; i < 6; i++) w6[i] /= tot;
          float sandW = w6[0], grassW = w6[1], dirtW = w6[2], forestW = w6[3], rockW = w6[4], snowW = w6[5];
          // wet ground by the sea and under water
          float sdv = shoreSD(P.xz);
          float fwRk = riverK(P.xz);
          float nearSea = (1.0 - smoothstep(30.0, 60.0, -sdv)) * (1.0 - smoothstep(0.1, 0.6, fwRk));
          float wet = 0.0, shine = 0.0, leftFoam = 0.0;
          if (nearSea > 0.0 && P.y < 3.0) {
            vec3 sw = swash(P.xz, uTime);
            float wetLine = max(sw.z, runupMax(floor(uTime / SH_PERIOD + shoreOff(P.xz)) - 1.0, P.xz)) + 0.06;
            wet = (1.0 - smoothstep(wetLine - 0.45, wetLine + 0.08, P.y)) * nearSea;
            wet = wet * wet * (3.0 - 2.0 * wet);
            float covered = step(P.y, sw.x);
            shine = (1.0 - covered) * (1.0 - smoothstep(sw.x, sw.x + 0.35, P.y)) * step(0.22, sw.y) * nearSea;
            if (shine > 0.0) leftFoam = shine * smoothstep(0.55, 0.85, texture2D(uFoam, P.xz / 4.2).r * 0.7 + texture2D(uFoam, P.xz / 11.0 + 0.71).r * 0.5) * (1.0 - smoothstep(0.45, 0.9, sw.y));
          }
          wet = max(wet, 1.0 - smoothstep(-0.2, 0.25, P.y));
          fwWet = clamp(wet, 0.0, 1.0) * (1.0 - rockW * 0.5);
          // ---- placeholder colours (rock uses a vertical grid on steep faces)
          vec2 gp = mix(P.xz, vec2(P.x + P.z, P.y), smoothstep(0.35, 0.6, slope));
          // (linear albedo: sand, grass, dirt, forest floor, rock, snow)
          // stylized sand: warm gold drifting between paler and deeper tones, soft wind ripples (below)
          float sDrift = smoothstep(0.25, 0.8, macro * 0.65 + mid * 0.35);
          vec3 sandLook = mix(vec3(0.68, 0.32, 0.11), vec3(0.88, 0.55, 0.23), sDrift) * mix(1.0, 0.86, smoothstep(0.1, 0.4, slope));
          // painted materials (linear albedo): sand, meadow, dirt, forest floor, layered rock, snow
          vec3 col = vec3(0.0);
          if (sandW > 0.0) col += mix(placeholder(vec3(0.56, 0.40, 0.20), gp, camD), sandLook, uSandLook) * sandW;
          if (grassW > 0.0) {
            // far off, the ground takes the colour of the lit grass on it (the blades only grow near you), so the
            // meadow does not end in a dark line; higher ground cooler and paler, steep banks a shade darker
            vec3 gG, gT; styGrassBoth(P.xz, gG, gT);
            vec3 gc = mix(gG, mix(gG, gT, 0.55), smoothstep(12.0, 70.0, camD));
            gc *= mix(1.0, 0.8, smoothstep(0.15, 0.35, slope)) * (0.9 + 0.2 * styN(P.xz * 0.21 + 2.0));   // a soft mottle, like brushwork
            gc = mix(gc, gc * vec3(0.82, 0.95, 1.2) + vec3(0.0, 0.012, 0.03), smoothstep(15.0, 70.0, P.y) * 0.7);
            col += gc * grassW;
          }
          if (dirtW > 0.0) col += mix(vec3(0.19, 0.105, 0.05), vec3(0.32, 0.20, 0.10), styDrift(P.xz * 1.7 + 40.0)) * dirtW;
          if (forestW > 0.0) col += mix(vec3(0.075, 0.125, 0.045), vec3(0.17, 0.125, 0.062), smoothstep(0.35, 0.8, styDrift(P.xz * 2.3 + 7.0))) * forestW;   // moss and leaf litter, light enough to read under the canopy
          if (rockW > 0.0) {
            // stone laid down in bands that wander a little, darker and lighter strata; dust settles on its tops
            float band = styN(vec2(P.y * 0.32 + styN(P.xz * 0.025) * 3.0, 0.5)) * 0.7 + styN(vec2(P.y * 1.1 + styN(P.xz * 0.07) * 2.0, 4.5)) * 0.3;
            vec3 rc = mix(vec3(0.17, 0.14, 0.12), vec3(0.36, 0.29, 0.22), smoothstep(0.2, 0.85, band));
            rc = mix(rc, sandLook * 0.85, smoothstep(0.78, 0.93, Ng.y) * 0.55);
            col += rc * rockW;
          }
          if (snowW > 0.0) col += mix(vec3(0.62, 0.72, 0.88), vec3(0.86, 0.89, 0.93), smoothstep(0.55, 0.95, Ng.y)) * snowW;
          if (uMatGrid > 0.5) col = placeholder(col, gp, camD);   // the editor's grid, on demand
          float rough = 0.92 - snowW * 0.3 - sandW * 0.38 * uSandLook;   // sand: a broad sheen on the sunward slopes
          col *= mix(1.0, 0.62, fwWet * (1.0 - snowW));
          // under water: caustics dancing on the bed
          float uw = smoothstep(0.1, -0.6, P.y) * (1.0 - smoothstep(0.1, 0.6, fwRk));
          if (uw > 0.0) {
            vec2 cp = P.xz * 0.45 + uTime * vec2(0.08, 0.05);
            float ca = pow(1.0 - abs(sin(cp.x * 2.1 + sin(cp.y * 1.7 + uTime * 0.6) * 1.4) * sin(cp.y * 2.3 + sin(cp.x * 1.3 - uTime * 0.5) * 1.3)), 6.0);
            col += vec3(0.6, 0.75, 0.7) * ca * 0.18 * uw * fwShadow * smoothstep(-8.0, -0.5, P.y);
          }
          vec3 nT = vec3(0.0);
          float wetSandW = 0.0;
          float pebW = dirtW;
          // footprints and trampled grass darken and flatten the ground
          vec2 puv = (P.xz - uPrintsXform.xy) * uPrintsXform.z;
          float pfade = 1.0 - smoothstep(uPrintsXform.w * 0.7, uPrintsXform.w, length(P.xz - uCamPos.xz));
          float soft = sandW + dirtW * 0.7 + snowW + forestW * 0.4;
          vec4 pr = vec4(0.0); float rimK = 0.0, pdx = 0.0, pdz = 0.0;
          if (pfade > 0.0) {
            pr = texture2D(uPrints, puv);
            // a print: a soft cool hollow with a sun-caught rim of pushed-up sand (stylized, reads from afar)
            float prr = texture2D(uPrints, puv + vec2(2.5 / 2048.0, 0.0)).r + texture2D(uPrints, puv - vec2(2.5 / 2048.0, 0.0)).r
                      + texture2D(uPrints, puv + vec2(0.0, 2.5 / 2048.0)).r + texture2D(uPrints, puv - vec2(0.0, 2.5 / 2048.0)).r;
            rimK = clamp(prr * 0.25 - pr.r, 0.0, 1.0) * pfade * soft;
            // footprint rims: gradient of the print map
            float e2 = 1.5 / 2048.0;
            pdx = texture2D(uPrints, puv + vec2(e2, 0.0)).r - texture2D(uPrints, puv - vec2(e2, 0.0)).r;
            pdz = texture2D(uPrints, puv + vec2(0.0, e2)).r - texture2D(uPrints, puv - vec2(0.0, e2)).r;
          }
          float printK = pr.r * pfade * soft;
          col *= 1.0 - printK * 0.32;
          col = mix(col, col * vec3(0.84, 0.8, 0.94), printK);
          col *= 1.0 + rimK * 0.25;
          col = mix(col, col * vec3(0.78, 0.85, 1.0), pr.b * pfade * snowW * 0.8);
          col = mix(col, col * vec3(0.85, 0.8, 0.65), pr.g * pfade * grassW * 0.5);
          col = mix(col, vec3(0.85, 0.87, 0.86), leftFoam * 0.8);
          diffuseColor = vec4(col, 1.0);
          fwRough = mix(mix(rough, 0.45, fwWet), 0.12, shine * 0.9);
          // detail normal (UDN blend in world space): tangent frame from the terrain normal
          vec3 Tt = normalize(cross(Ng, vec3(0.0, 0.0, 1.0)));
          vec3 Bt = cross(Tt, Ng);
          nT.xy *= mix(1.0, 0.4, fwWet) * (1.0 - printK * 0.9);   // a boot flattens the ripples
          // wind ripples on the sand (each scale only where it is still bigger than a pixel)
          vec2 rip = vec2(0.0);
          float ripK = sandW * uSandLook * (1.0 - smoothstep(0.3, 0.55, slope)) * (1.0 - printK);
          if (ripK > 0.0) {
            if (camD < 60.0) rip += sandRipple(P.xz, 0.45, 0.6, 1.3) * 0.05 * (1.0 - smoothstep(25.0, 60.0, camD));
            if (camD < 260.0) rip += sandRipple(P.xz * 0.8 + 11.0, 3.0, 1.0, 4.1) * 0.035 * (1.0 - smoothstep(90.0, 260.0, camD));
            rip *= ripK;
          }
          vec3 nW = normalize(Ng + Tt * nT.x * 0.9 + Bt * -nT.y * 0.9 - vec3(rip.x, 0.0, rip.y) + vec3(pdx, 0.0, pdz) * 0.9 * pfade * soft);
          fwNrm = nW;
          // sun glints on dry sand grains, twinkling as the view moves
          vec3 Vg = normalize(uCamPos - P);
          fwGlint = 0.0;
          if (camD < 90.0 && sandW + snowW > 0.0) {
            float gh = fract(sin(dot(floor(P.xz * 70.0) + floor(Vg.xz * 6.0) * 17.0, vec2(12.9898, 78.233))) * 43758.5453);
            float spec = pow(max(dot(reflect(-Vg, nW), uSunDir), 0.0), 24.0);
            // glitter: grains catching the sun, crowding toward the sun's reflection, twinkling as you move
            float sunward = pow(max(dot(reflect(-Vg, Ng), uSunDir), 0.0), 6.0);
            float dens = mix(0.9965, 0.982, sunward * sandW * uSandLook);
            fwGlint = step(dens, gh) * max(spec, sunward * 0.6) * (sandW * (1.0 + uSandLook) + snowW) * smoothstep(1.5, 4.0, camD) * (1.0 - smoothstep(30.0, 90.0, camD));
          }
          // Journey-like sheen: dune edges seen against the light catch a soft warm rim
          fwRim = pow(1.0 - max(dot(nW, Vg), 0.0), 4.0) * sandW * 0.5;
        `)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = fwRough;')
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(fwNrm, 0.0)).xyz);')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          reflectedLight.directDiffuse *= fwShadow;
          reflectedLight.directSpecular *= fwShadow;
          reflectedLight.indirectDiffuse *= 0.35 + 0.65 * fwAO;
          reflectedLight.indirectSpecular *= fwAO;
          reflectedLight.directSpecular += uSunColor * fwGlint * 0.9 * fwShadow;
          reflectedLight.directSpecular += (uSunColor * 0.10 + vec3(0.06, 0.045, 0.035)) * fwRim * (0.4 + 0.6 * fwShadow);`)
        .replace('#include <fog_fragment>', 'gl_FragColor.rgb = applyAtmos(gl_FragColor.rgb, vFwWorld);');
    };
    mat.customProgramCacheKey = () => 'fw-terrain';
    const mesh = new THREE.Mesh(levelGeometry(L), mat);
    mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = false;
    group.add(mesh);
    levels.push({ s, mesh, lu });
  });
  return {
    group, uniforms: shared,
    update(cam) {
      for (let L = 0; L < levels.length; L++) {
        const { s, lu } = levels[L];
        lu.uLevelCenter.value.set(Math.round(cam.x / (2 * s)) * 2 * s, Math.round(cam.z / (2 * s)) * 2 * s);
        if (L > 0) {
          const inner = levels[L - 1];
          lu.uInner.value.set(inner.lu.uLevelCenter.value.x, inner.lu.uLevelCenter.value.y, (K / 2) * inner.s);
        }
      }
    },
  };
}
