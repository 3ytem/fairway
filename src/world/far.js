import * as THREE from 'three';
import { makeSimplex, makeFbm, smoothstep, clamp, mix } from './noise.js';
import { atmUniforms, ATM_GLSL, ATM } from './atmosphere.js';
import { TERRAIN_SAMPLE_GLSL } from './waves.js';

// The world beyond the island: lands you can see but not yet reach. Built once at load as one big
// polar mesh around the island (fine near, coarse far), with baked sun shadows per vertex.
//   north  - a vast snowy range 20-35 km away, peaks to 5.5 km
//   east   - green highlands with a mesa and its giant waterfall
//   west   - a long rocky coast of 300-500 m cliffs
//   south  - small, far islands on the horizon
export function farHeight(F, x, z) {
  const { A, B, C, n } = F;
  let h = -220;
  // north range
  const ridgeZ = -23000 + 3200 * Math.sin(x / 9500 + 0.7) + 1400 * n(x / 4000, 3.3);
  const dr = Math.abs(z - ridgeZ);
  const rangeMask = smoothstep(9000, 1500, dr) * smoothstep(42000, 26000, Math.abs(x));
  if (rangeMask > 0) {
    const r = A.ridged(x / 7000, z / 7000, 6);
    const peaks = 5400 * Math.pow(r, 1.6) * rangeMask + 900 * rangeMask * B.fbm(x / 2500, z / 2500, 4);
    h = Math.max(h, peaks - 300 * (1 - rangeMask));
  }
  // east highlands + mesa
  const de = Math.hypot((x - 13500) / 6500, (z + 1500) / 7500);
  if (de < 1.3) {
    const k = smoothstep(1.25, 0.75, de);
    let hh = 140 + 650 * k * (0.6 + 0.4 * B.fbm(x / 3000, z / 3000, 5)) + 120 * C.fbm(x / 900, z / 900, 3) * k;
    const dm = Math.hypot((x - 12200) / 2600, (z + 600) / 1900);
    const mesa = smoothstep(1.0, 0.86, dm + 0.05 * n(x / 600, z / 600));
    hh = mix(hh, 1350 + 60 * B.fbm(x / 800, z / 800, 3), mesa);
    h = Math.max(h, mix(-220, hh, smoothstep(1.3, 1.0, de)));
  }
  // west rocky coast: long ridge of headlands ending in cliffs
  const coastX = -10500 + 1800 * Math.sin(z / 5200) + 900 * n(z / 2000, 1.1);
  if (x < coastX + 3000) {
    const inland = (coastX - x);
    const cliff = smoothstep(-60, 120, inland + 160 * n(z / 900, x / 900));
    let hh = 380 + 260 * B.fbm(x / 2600, z / 2600, 5) + 700 * smoothstep(1000, 9000, inland) * A.ridged(x / 5000, z / 5000, 4);
    hh *= smoothstep(-28000, -14000, z) * smoothstep(16000, 6000, z) + 0.15;
    h = Math.max(h, mix(-220, hh, cliff) * smoothstep(-36000, -24000, x) + (1 - smoothstep(-36000, -24000, x)) * -220);
  }
  // southern islands
  for (const [cx, cz, r, hh] of [[3500, 9500, 900, 160], [-6200, 15500, 1600, 320], [9800, 17000, 1200, 240], [-1200, 26000, 2600, 520]]) {
    const d = Math.hypot(x - cx, z - cz) / r;
    if (d < 1.2) h = Math.max(h, hh * smoothstep(1.1, 0.2, d + 0.15 * n(x / 400, z / 400)) * (0.8 + 0.4 * C.fbm(x / 700, z / 700, 3)) - 30);
  }
  return h;
}

// D: the baked maps (island + mainland). Inside them the far mesh uses their heights, so the island and the
// mainland are seen from afar; near the camera the detailed clipmap terrain takes over (CLIP_R).
export const CLIP_R = 3900;
export function makeFar(D) {
  const n = makeSimplex(77), A = makeFbm(makeSimplex(78)), B = makeFbm(makeSimplex(79)), C = makeFbm(makeSimplex(80));
  const F = { n, A, B, C };
  const hgt = (x, z) => {
    if (D && D.inside(x, z)) return D.h(x, z);
    if (D?.main && D.main.inside(x, z)) return D.main.h(x, z);
    return farHeight(F, x, z);
  };
  const R0 = 2200, R1 = 52000, rings = 200, segs = 360, inner = 30;
  const NR = inner + rings;
  const pos = new Float32Array((NR + 1) * (segs + 1) * 3);
  const heights = new Float32Array((NR + 1) * (segs + 1));
  let k = 0;
  for (let j = 0; j <= NR; j++) {
    const r = j < inner ? 20 + (R0 - 20) * (j / inner) : R0 * Math.pow(R1 / R0, (j - inner) / rings);
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const h = hgt(x, z);
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z; heights[k] = h; k++;
    }
  }
  const idx = [];
  for (let j = 0; j < NR; j++) for (let i = 0; i < segs; i++) {
    const a = j * (segs + 1) + i, b = a + 1, c = a + segs + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // baked sun shadow per vertex: march toward the sun over the far height function
  const sh = new Float32Array((NR + 1) * (segs + 1));
  const sd = ATM.sunDir, hl = Math.hypot(sd.x, sd.z), tanE = sd.y / hl, dx = sd.x / hl, dz = sd.z / hl;
  for (let v = 0; v < sh.length; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    if (y < 0) { sh[v] = 1; continue; }
    let s = 1, t = 120;
    for (let q = 0; q < 26; q++) {
      const ray = y + 20 + tanE * t;
      const g2 = hgt(x + dx * t, z + dz * t);
      if (g2 > ray) { s = 0; break; }
      s = Math.min(s, (ray - g2) / (t * 0.05));
      t *= 1.32;
    }
    sh[v] = clamp(s, 0, 1);
  }
  g.setAttribute('shadow', new THREE.BufferAttribute(sh, 1));
  const u = atmUniforms();
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...u, ...(D?.uniforms || {}), uClipR: { value: CLIP_R } },
    vertexShader: /* glsl */ `
      attribute float shadow; varying vec3 vW; varying vec3 vN; varying float vSh;
      void main(){ vW = position; vN = normal; vSh = shadow; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      ${ATM_GLSL}
      ${TERRAIN_SAMPLE_GLSL}
      uniform float uClipR;
      varying vec3 vW; varying vec3 vN; varying float vSh;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      void main(){
        if (vW.y < -2.0) discard;          // the sea covers it
        if (length(vW.xz - uCamPos.xz) < uClipR) discard;   // the detailed terrain is drawn here
        vec3 N = normalize(vN);
        float slope = 1.0 - N.y;
        float n1 = vn(vW.xz / 300.0), n2 = vn(vW.xz / 60.0);
        // materials: grass/forest low, rock on steep or high ground, snow above the snow line
        vec3 forest = mix(vec3(0.05, 0.09, 0.04), vec3(0.11, 0.15, 0.06), n1);
        vec3 meadow = mix(vec3(0.16, 0.22, 0.08), vec3(0.26, 0.28, 0.12), n2);
        vec3 rock = mix(vec3(0.24, 0.22, 0.20), vec3(0.36, 0.33, 0.29), n2) * (0.8 + 0.4 * vn(vec2(vW.y / 40.0, n1 * 3.0)));
        vec3 sand = vec3(0.55, 0.48, 0.36);
        float rockW = smoothstep(0.25, 0.45, slope + (n1 - 0.5) * 0.2);
        float snowLine = 1900.0 + 500.0 * n1;
        float snow = smoothstep(snowLine - 150.0, snowLine + 250.0, vW.y) * (1.0 - smoothstep(0.55, 0.8, slope));
        vec3 col = mix(mix(meadow, forest, smoothstep(0.4, 0.7, n2) * smoothstep(1400.0, 200.0, vW.y)), rock, rockW);
        col = mix(col, rock, smoothstep(1100.0, 1700.0, vW.y));
        col = mix(col, sand, smoothstep(12.0, 3.0, vW.y));
        // on the baked maps: their own sand, grass and forest, and the mainland's lower snow line
        vec4 mk = maskAt(vW.xz);
        if (inMap1(vW.xz) || inMap2(vW.xz)) {
          vec3 dsand = inMap2(vW.xz) ? vec3(0.62, 0.42, 0.24) : vec3(0.60, 0.52, 0.38);
          col = mix(col, dsand * (0.85 + 0.3 * n2), mk.r * (1.0 - rockW));
          col = mix(col, meadow, mk.g * (1.0 - rockW) * 0.6);
          col = mix(col, forest, mk.a * (1.0 - rockW));
          snow = smoothstep(500.0, 620.0, vW.y) * (1.0 - smoothstep(0.5, 0.78, slope));
        }
        col = mix(col, vec3(0.92, 0.94, 0.98), snow);
        float ndl = max(dot(N, uSunDir), 0.0);
        vec3 amb = skyColor(vec3(N.x, max(N.y, 0.2), N.z)) * 0.6;
        vec3 c = col * (uSunColor * ndl * bakeSh(vSh) * 0.33 + amb * (0.6 + 0.4 * N.y));
        c += vec3(0.9, 0.95, 1.0) * snow * pow(max(dot(reflect(-normalize(uCamPos - vW), N), uSunDir), 0.0), 16.0) * 0.4 * bakeSh(vSh);
        gl_FragColor = vec4(applyAtmos(c, vW), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false; mesh.renderOrder = -10;
  return { mesh, F, height: (x, z) => hgt(x, z) };
}
