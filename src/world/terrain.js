import * as THREE from 'three';
import { TERRAIN_SAMPLE_GLSL, WAVES_GLSL } from './waves.js';
import { atmUniforms, ATM_GLSL } from './atmosphere.js';

// GPU clipmap terrain: concentric grids around the camera that double in spacing, morph into each
// other (no cracks, no popping) and read heights straight from the baked heightmap.
const K = 128;                 // cells per level side
const LEVELS = [1, 2, 4, 8, 16, 32, 64];   // reaches ~4 km: far enough to cross the strait to the mainland

const LAYERS = ['aerial_beach_01', 'damp_beach_sand', 'forrest_ground_01', 'cliff_side', 'rock_face_03', 'ganges_river_pebbles', 'mossy_rock', 'leafy_grass', 'dense_sand', 'snow_02'];

async function loadArray(asset, suffix, size = 1024) {
  const imgs = await Promise.all(LAYERS.map((id) => new Promise((res, rej) => {
    const im = new Image(); im.crossOrigin = 'anonymous';
    im.onload = () => res(im); im.onerror = rej; im.src = asset(`textures/terrain/${id}_${suffix}.jpg`);
  })));
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const data = new Uint8Array(size * size * 4 * LAYERS.length);
  imgs.forEach((im, i) => { cx.drawImage(im, 0, 0, size, size); data.set(cx.getImageData(0, 0, size, size).data, i * size * size * 4); });
  const t = new THREE.DataArrayTexture(data, size, size, LAYERS.length);
  t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8;
  if (suffix === 'd') t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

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
uniform sampler2DArray uAlb;
uniform sampler2DArray uNrm;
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

// sample a layer with anti-tiling: two scales blended by low-frequency noise
vec4 samp(sampler2DArray t, vec2 uv, float layer, float m) {
  vec4 a = texture(t, vec3(uv, layer));
  if (m < 0.02) return a;
  vec2 uv2 = mat2(0.8, -0.6, 0.6, 0.8) * uv * 0.37 + 0.31;
  vec4 b = texture(t, vec3(uv2, layer));
  return mix(a, b, m);
}
vec3 unpackN(vec4 c) { return c.xyz * 2.0 - 1.0; }
`;

export async function makeTerrain(D, asset, extraUniforms) {
  const [alb, nrm] = await Promise.all([loadArray(asset, 'd'), loadArray(asset, 'n')]);
  const u = atmUniforms();
  const shared = {
    ...D.uniforms, uMound: { value: new THREE.Vector4(0, 0, 0, 1) },
    uAlb: { value: alb }, uNrm: { value: nrm },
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
          varying vec3 vFwWorld; varying vec3 vTerrN;`)
        .replace('#include <beginnormal_vertex>', `
          vec2 wp = position.xz * uLevelS + uLevelCenter;
          vec2 dd = abs(wp - uCamPos.xz);
          float rr = max(dd.x, dd.y);
          float morph = smoothstep(uLevelHalf * 0.55, uLevelHalf - 3.0 * uLevelS, rr);
          vec2 gg = wp / uLevelS;
          wp -= (fract(gg * 0.5) * 2.0) * uLevelS * morph;
          float th = terrainH(wp);
          { float md = length(wp - uMound.xy) / uMound.w; th += uMound.z * exp(-md * md * 2.0) * (1.0 - 0.35 * exp(-pow((md - 1.1) * 3.0, 2.0))); }
          float e = max(uLevelS, 1.6);
          vec3 objectNormal = normalize(vec3(terrainH(wp - vec2(e, 0.0)) - terrainH(wp + vec2(e, 0.0)), 2.0 * e,
                                             terrainH(wp - vec2(0.0, e)) - terrainH(wp + vec2(0.0, e))));
          vTerrN = objectNormal;`)
        .replace('#include <begin_vertex>', `vec3 transformed = vec3(wp.x, th, wp.y); vFwWorld = transformed;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          ${TERRAIN_SAMPLE_GLSL}
          ${ATM_GLSL}
          ${WAVES_GLSL}
          ${TERRAIN_FRAG_GLSL}
          uniform vec3 uInner;
          float fwWet; float fwRough; vec3 fwNrm; float fwAO; float fwShadow; float fwGlint; float fwRim;`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          if (uInner.z > 0.0 && all(lessThan(abs(vFwWorld.xz - uInner.xy), vec2(uInner.z - 0.02)))) discard;
          if (length(vFwWorld.xz - uCamPos.xz) > 3900.0) discard;   // beyond: the far mesh (far.js CLIP_R)`)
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
          float m1 = smoothstep(0.35, 0.65, fbm2(P.xz * 0.02 + 3.0)) * (1.0 - smoothstep(250.0, 400.0, camD));
          // ---- layer weights
          float rockW = smoothstep(0.26, 0.42, slope + (macro - 0.5) * 0.12);
          if (inMap2(P.xz)) rockW *= 1.0 - smoothstep(0.15, 0.45, msk.r);   // dunes are sand all over, slip faces too
          float cliffW = rockW * smoothstep(12.0, 30.0, P.y);
          float boulderW = rockW - cliffW;
          float sandW = msk.r * (1.0 - rockW);
          float grassW = msk.g * (1.0 - rockW);
          float pebW = msk.b * (1.0 - rockW) * (1.0 - grassW);
          float mossW = cliffW * smoothstep(0.55, 0.3, slope) * smoothstep(0.45, 0.7, mid) * 0.8;
          cliffW *= 1.0 - mossW;
          // wet sand: below the run-up line of the last waves, underwater, or by the streams
          vec3 sw = swash(P.xz, uTime);
          float sdv = shoreSD(P.xz);
          float fwRk = riverK(P.xz);
          float nearSea = (1.0 - smoothstep(30.0, 60.0, -sdv)) * (1.0 - smoothstep(0.1, 0.6, fwRk));
          float wetLine = max(sw.z, runupMax(floor(uTime / SH_PERIOD + shoreOff(P.xz)) - 1.0, P.xz)) + 0.06;
          float wet = (1.0 - smoothstep(wetLine - 0.45, wetLine + 0.08, P.y)) * nearSea;
          wet = wet * wet * (3.0 - 2.0 * wet);
          wet = max(wet, 1.0 - smoothstep(-0.2, 0.25, P.y));
          wet = max(wet, bk.b * 0.85);
          // fresh sheen right where the backwash has just drained
          float covered = step(P.y, sw.x);
          float shine = (1.0 - covered) * (1.0 - smoothstep(sw.x, sw.x + 0.35, P.y)) * step(0.22, sw.y) * nearSea;
          float leftFoam = shine * smoothstep(0.55, 0.85, texture2D(uFoam, P.xz / 4.2).r * 0.7 + texture2D(uFoam, P.xz / 11.0 + 0.71).r * 0.5) * (1.0 - smoothstep(0.45, 0.9, sw.y));
          fwWet = clamp(wet, 0.0, 1.0);
          float wetSandW = sandW * fwWet; sandW *= 1.0 - fwWet;
          // snow on the high peaks: settles on anything not too steep, drifts down the gullies
          float snowLine = 540.0 + 90.0 * (macro - 0.5) + 30.0 * (mid - 0.5);
          float snowW = smoothstep(snowLine - 40.0, snowLine + 60.0, P.y) * (1.0 - smoothstep(0.42 + 0.15 * smoothstep(snowLine + 150.0, snowLine + 500.0, P.y), 0.75, slope));
          sandW *= 1.0 - snowW; wetSandW *= 1.0 - snowW; grassW *= 1.0 - snowW; pebW *= 1.0 - snowW;
          cliffW *= 1.0 - snowW; boulderW *= 1.0 - snowW; mossW *= 1.0 - snowW;
          float tot = sandW + wetSandW + grassW + pebW + cliffW + boulderW + mossW + snowW + 1e-4;
          // ---- planar UVs (sand, ground) and triplanar (rock)
          vec2 uvS = P.xz / 5.0, uvG = P.xz / 3.5, uvP = P.xz / 2.2;
          vec3 bw = pow(abs(Ng), vec3(4.0)); bw /= dot(bw, vec3(1.0));
          vec3 col = vec3(0.0); vec3 nT = vec3(0.0); float rough = 0.0;
          #define ADDP(LAYER, UV, W, R) if (W > 0.002) { col += samp(uAlb, UV, LAYER, m1).rgb * W; nT += unpackN(samp(uNrm, UV, LAYER, m1)) * W; rough += R * W; }
          // dry sand: fine beach sand by the sea, wind ripples only up on the dunes (and in patches)
          float rippleK = smoothstep(3.5, 7.0, P.y) * smoothstep(0.3, 0.6, fbm2(P.xz * 0.03 + 1.7) + 0.25);
          // stylized dry sand (no photo texture): clean warm colour, soft washes, lighter crests, wind ripples
          vec3 sandCol = vec3(0.0); vec2 sandSlope = vec2(0.0);
          if (sandW + wetSandW > 0.002) {
            bool wastes = inMap2(P.xz);
            vec3 sLo = wastes ? vec3(0.62, 0.30, 0.13) : vec3(0.68, 0.53, 0.33);
            vec3 sHi = wastes ? vec3(0.78, 0.46, 0.22) : vec3(0.82, 0.70, 0.48);
            float wash = smoothstep(0.25, 0.75, macro * 0.7 + mid * 0.3);
            sandCol = mix(sLo, sHi, wash);
            // crests a touch lighter, slip faces (steep) a touch rosier and deeper
            sandCol = mix(sandCol, sandCol * vec3(0.92, 0.78, 0.76), smoothstep(0.12, 0.45, slope));
            float fr = 1.0 - smoothstep(25.0, 70.0, camD), fr2 = 1.0 - smoothstep(120.0, 320.0, camD);
            float rk = mix(0.35, 1.0, rippleK) * (1.0 - smoothstep(0.35, 0.6, slope));   // none on the slip faces
            sandSlope = (sandRipple(P.xz, 0.32, 0.5, 1.3) * 0.075 * fr + sandRipple(P.xz * 0.8 + 11.0, 2.6, 1.0, 4.1) * 0.06 * fr2) * rk;
            col += sandCol * sandW; rough += 0.95 * sandW;
          }
          col += sandCol * vec3(0.62, 0.58, 0.56) * wetSandW; rough += 0.35 * wetSandW;
          float leafyK = smoothstep(0.35, 0.7, fbm2(P.xz * 0.05 + 7.0));
          ADDP(2.0, uvG, grassW * (1.0 - leafyK), 0.92)
          ADDP(7.0, uvG * 0.8, grassW * leafyK, 0.9)
          ADDP(5.0, uvP, pebW, 0.8)
          ADDP(9.0, uvS * 0.6, snowW, 0.55)
          // rock: triplanar, strata run horizontally on the cliff faces
          vec3 rockC = vec3(0.0); vec3 rockN = vec3(0.0);
          if (cliffW + boulderW + mossW > 0.002) {
            float sc = 1.0 / 34.0;
            vec2 ux = vec2(P.z, P.y) * sc, uz = vec2(P.x, P.y) * sc, uy = P.xz * sc;
            float lay = 3.0;
            vec3 cc = samp(uAlb, ux, lay, m1).rgb * bw.x + samp(uAlb, uz, lay, m1).rgb * bw.z + samp(uAlb, uy, 4.0, m1).rgb * bw.y;
            vec3 cn = unpackN(samp(uNrm, ux, lay, m1)) * bw.x + unpackN(samp(uNrm, uz, lay, m1)) * bw.z + unpackN(samp(uNrm, uy, 4.0, m1)) * bw.y;
            vec3 bc = samp(uAlb, uz * 3.0, 4.0, m1).rgb * (bw.z + bw.y) + samp(uAlb, ux * 3.0, 4.0, m1).rgb * bw.x;
            vec3 mc = samp(uAlb, uz * 2.0, 6.0, m1).rgb * (bw.z + bw.y) + samp(uAlb, ux * 2.0, 6.0, m1).rgb * bw.x;
            vec3 ov = samp(uAlb, uz * 4.2, 4.0, m1).rgb * (bw.z + bw.y) + samp(uAlb, ux * 4.2, 4.0, m1).rgb * bw.x;
            cc = mix(cc, ov, 0.45);
            float band = fbm2(vec2(P.y * 0.07, (P.x + P.z) * 0.002));
            cc *= mix(vec3(0.82, 0.78, 0.74), vec3(1.05, 0.94, 0.82), band);
            cc = mix(cc, vec3(dot(cc, vec3(0.33))), 0.55) * vec3(1.02, 0.98, 0.92);
            col += cc * cliffW + bc * boulderW + mc * mossW;
            nT += cn * (cliffW + boulderW + mossW);
            rough += 0.86 * (cliffW + boulderW) + 0.8 * mossW;
          }
          col /= tot; nT /= tot; rough /= tot;
          // ---- color grading per material: warm pale sand, lusher grass, wet darkening
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          vec3 grassC = mix(vec3(0.13, 0.22, 0.05), vec3(0.24, 0.32, 0.09), macro) * (0.6 + lum * 1.5);
          col = mix(col, grassC, grassW / tot * 0.62);
          col = mix(col, col * vec3(0.78, 0.86, 0.72), msk.a * grassW / tot);   // forest floor shade
          col *= 0.88 + 0.24 * macro;
          col *= mix(1.0, 0.66, fwWet * (1.0 - rockW));
          // underwater: seabed tinted, caustics
          float uw = smoothstep(0.1, -0.6, P.y) * (1.0 - smoothstep(0.1, 0.6, fwRk));
          if (uw > 0.0) {
            vec2 cp = P.xz * 0.45 + uTime * vec2(0.08, 0.05);
            float ca = pow(1.0 - abs(sin(cp.x * 2.1 + sin(cp.y * 1.7 + uTime * 0.6) * 1.4) * sin(cp.y * 2.3 + sin(cp.x * 1.3 - uTime * 0.5) * 1.3)), 6.0);
            col += vec3(0.6, 0.75, 0.7) * ca * 0.18 * uw * fwShadow * smoothstep(-8.0, -0.5, P.y);
          }
          // footprints and trampled grass darken and flatten the ground
          vec2 puv = (P.xz - uPrintsXform.xy) * uPrintsXform.z;
          vec4 pr = texture2D(uPrints, puv);
          float pfade = 1.0 - smoothstep(uPrintsXform.w * 0.7, uPrintsXform.w, length(P.xz - uCamPos.xz));
          float printK = pr.r * pfade * (sandW + wetSandW) / tot;
          // a print: a soft cool hollow with a sun-caught rim of pushed-up sand (stylized, reads from afar)
          float prr = texture2D(uPrints, puv + vec2(2.5 / 2048.0, 0.0)).r + texture2D(uPrints, puv - vec2(2.5 / 2048.0, 0.0)).r
                    + texture2D(uPrints, puv + vec2(0.0, 2.5 / 2048.0)).r + texture2D(uPrints, puv - vec2(0.0, 2.5 / 2048.0)).r;
          float rimK = clamp(prr * 0.25 - pr.r, 0.0, 1.0) * pfade * (sandW + wetSandW) / tot;
          col *= 1.0 - printK * 0.32;
          col = mix(col, col * vec3(0.84, 0.8, 0.94), printK);
          col *= 1.0 + rimK * 0.25;
          col = mix(col, col * vec3(0.85, 0.8, 0.65), pr.g * pfade * grassW / tot * 0.5);
          col = mix(col, vec3(0.85, 0.87, 0.86), leftFoam * 0.8);
          diffuseColor = vec4(col, 1.0);
          fwRough = mix(mix(rough, 0.45, fwWet * (sandW + wetSandW) / tot), 0.12, shine * 0.9);
          // detail normal (UDN blend in world space): tangent frame from the terrain normal
          vec3 Tt = normalize(cross(Ng, vec3(0.0, 0.0, 1.0)));
          vec3 Bt = cross(Tt, Ng);
          nT.xy *= mix(1.0, 0.4, fwWet) * (1.0 - printK * 0.9);   // a boot flattens the ripples
          // footprint rims: gradient of the print map
          float e2 = 1.5 / 2048.0;
          float pdx = texture2D(uPrints, puv + vec2(e2, 0.0)).r - texture2D(uPrints, puv - vec2(e2, 0.0)).r;
          float pdz = texture2D(uPrints, puv + vec2(0.0, e2)).r - texture2D(uPrints, puv - vec2(0.0, e2)).r;
          vec2 rs = sandSlope * (sandW + wetSandW * 0.4) / tot * (1.0 - printK);
          vec3 nW = normalize(Ng + Tt * nT.x * 0.9 + Bt * -nT.y * 0.9 - vec3(rs.x, 0.0, rs.y) + vec3(pdx, 0.0, pdz) * 0.9 * pfade * (sandW + wetSandW) / tot);
          fwNrm = nW;
          // sun glints on dry sand grains, twinkling as the view moves
          vec3 Vg = normalize(uCamPos - P);
          float gh = fract(sin(dot(floor(P.xz * 70.0) + floor(Vg.xz * 6.0) * 17.0, vec2(12.9898, 78.233))) * 43758.5453);
          float spec = pow(max(dot(reflect(-Vg, nW), uSunDir), 0.0), 24.0);
          fwGlint = step(0.9955, gh) * spec * sandW / tot * smoothstep(1.5, 4.0, camD) * (1.0 - smoothstep(20.0, 60.0, camD));
          // Journey-like sheen: dune edges seen against the light catch a soft warm rim
          fwRim = pow(1.0 - max(dot(nW, Vg), 0.0), 4.0) * (sandW + wetSandW) / tot;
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
