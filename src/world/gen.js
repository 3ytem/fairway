// Fairway island generator. Pure JS (runs in a worker and in Node for previews).
// World axes: x = east, z = south, y = up. Sea level y = 0.
import { makeSimplex, makeFbm, clamp, smoothstep, mix, mulberry32 } from './noise.js';

export const SIZE = 3200;           // metres covered by the heightmap
export const HALF = SIZE / 2;
export const N = 2048;              // heightmap resolution (samples per side)
export const CELL = SIZE / (N - 1); // ~1.56 m
export const MN = 1024;             // mask / bake resolution
// direction TOWARD the sun: low in the west-south-west, late afternoon
export const SUN_DIR = (() => { const v = [-0.80, 0.29, 0.52]; const l = Math.hypot(...v); return v.map((x) => x / l); })();

const TAU = Math.PI * 2;

export function generate(seed = 7, onProgress = () => {}) {
  const nA = makeSimplex(seed), nB = makeSimplex(seed + 11), nC = makeSimplex(seed + 23);
  const A = makeFbm(nA), B = makeFbm(nB), C = makeFbm(nC);

  // ------------------------------------------------------------------ shape fields
  function landE(x, z) {
    const wx = x + 150 * A.fbm(x * 0.0011, z * 0.0011, 4);
    const wz = z + 150 * A.fbm(x * 0.0011 + 5.2, z * 0.0011 - 3.1, 4);
    let e = 1 - Math.hypot(wx / 1180, (wz + 150) / 900);
    e += 0.09 * B.fbm(x * 0.0026, z * 0.0026, 5);
    // the bay on the south coast
    const db = Math.hypot((x - 90) / 480, (z - 520) / 330 + 0.08 * nC(x * 0.004, z * 0.004));
    e -= 0.62 * smoothstep(1.05, 0.28, db);
    // islets in the bay and offshore
    const isl = (cx, cz, rx, rz, k) => k * (1 - Math.hypot((x - cx) / rx, (z - cz) / rz)) - 0.02;
    e = Math.max(e, isl(-150, 585, 60, 46, 0.09) + 0.01 * nC(x * 0.05, z * 0.05));   // sandy islet
    e = Math.max(e, isl(250, 640, 42, 36, 0.14));                                    // rocky islet
    e = Math.max(e, isl(-1170, 1030, 160, 120, 0.18) + 0.03 * B.fbm(x * 0.01, z * 0.01, 3)); // SW island
    e = Math.max(e, isl(1260, 860, 120, 150, 0.16) + 0.03 * B.fbm(x * 0.012, z * 0.012, 3));  // SE island
    // a sandbar from the beach out to the sandy islet (walkable in the shallows)
    const sb = segDist(x, z, -105, 330, -150, 560);
    if (sb < 40) e = Math.max(e, -0.014 + 0.012 * (1 - smoothstep(0, 22, sb)) - 0.2 * smoothstep(22, 40, sb));
    return e;
  }
  function cliffZ(x) { return -225 + 70 * Math.sin(x * 0.0031 + 0.6) + 45 * A.fbm(x * 0.004, 7.7, 3); }
  function headX(z) { return 445 + 45 * Math.sin(z * 0.004 + 1.2) + 30 * A.fbm(3.3, z * 0.005, 3); }

  function plateauH(x, z) {
    let h = 150 + 16 * B.fbm(x * 0.003, z * 0.003, 4) + 6 * C.fbm(x * 0.02, z * 0.02, 3);
    const dm = (x + 260) ** 2 + (z + 730) ** 2;
    h += 250 * Math.exp(-dm / (2 * 330 * 330)) * (0.72 + 0.55 * A.ridged(x * 0.0032, z * 0.0032, 5));
    // headland rises a little toward its sea cliff
    h += 18 * smoothstep(500, 900, x) * smoothstep(700, 0, z);
    return h;
  }

  function lowland(x, z, e) {
    // beach and inland rise
    let h;
    if (e < 0) {
      const d = -e;
      h = -0.6 - 7 * smoothstep(0, 0.08, d) - 18 * smoothstep(0.08, 0.3, d) - 60 * smoothstep(0.3, 0.85, d);
      h += 1.3 * Math.exp(-(((d - 0.05) / 0.013) ** 2)) * (0.7 + 0.3 * nB(x * 0.01, z * 0.01)); // sandbar
      h += 0.6 * nC(x * 0.03, z * 0.03) * smoothstep(0.0, 0.05, d);
    } else {
      h = -0.6 + 2.6 * smoothstep(0, 0.075, e);
      h += 22 * smoothstep(0.07, 0.6, e);
      h += 7 * A.fbm(x * 0.0045, z * 0.0045, 4) * smoothstep(0.08, 0.2, e);
      h += 1.2 * C.fbm(x * 0.03, z * 0.03, 3) * smoothstep(0.02, 0.08, e);
    }
    return h;
  }

  function dunes(x, z, e) {
    const zone = smoothstep(0.035, 0.085, e) * (1 - smoothstep(0.26, 0.36, e)) * smoothstep(-900, -600, x) * (1 - smoothstep(300, 430, x)) * smoothstep(-130, -20, z);
    if (zone <= 0) return 0;
    const th = 0.55; // wind from the west-south-west: crests run roughly north-south
    const u = x * Math.cos(th) + z * Math.sin(th), v = -x * Math.sin(th) + z * Math.cos(th);
    const warp = 18 * nA(u * 0.004, v * 0.004) + 8 * nB(u * 0.012, v * 0.012);
    const s = ((u + warp) / 46) % 1; const sf = s < 0 ? s + 1 : s;
    const prof = smoothstep(0, 0.72, sf) * (1 - smoothstep(0.72, 1.0, sf)); // gentle windward, steep lee
    const amp = 7.5 + 5 * nC(v * 0.006, u * 0.002);
    return zone * (prof * amp + 2.0 * A.fbm(x * 0.01, z * 0.01, 3));
  }

  function rockCoast(x) { return smoothstep(-620, -860, x); }

  function base(x, z) {
    const e = landE(x, z);
    let low = lowland(x, z, e);
    low += dunes(x, z, e);
    // west: low rocky sea cliffs
    const rc = rockCoast(x);
    if (rc > 0) low += rc * (14 + 9 * B.fbm(x * 0.01, z * 0.01, 3)) * smoothstep(-0.002, 0.018, e);
    // plateau with a sheer cliff wall (gentle ramp in the far west so it can be climbed)
    const gull = 9 * nC(x * 0.03, z * 0.022) + 22 * nA(x * 0.011 + 3.0, z * 0.011) + 7 * nB(x * 0.06, z * 0.05);
    const W = mix(240, 42, smoothstep(-780, -560, x));
    const f1 = cliffZ(x) - z + gull;
    const P1 = smoothstep(0, W, f1);
    const f2 = (x - headX(z) + gull) * smoothstep(780, 640, z) * smoothstep(190, 300, Math.hypot(x - 1260, z - 860));
    const P2 = smoothstep(0, 34, f2);
    let P = Math.max(P1, P2) * smoothstep(-0.006, 0.03, e);
    let h = low;
    if (P > 0) {
      const hp = plateauH(x, z);
      h = mix(low, Math.max(low, hp), P);
      // strata ledges on the cliff faces
      const cl = 4 * P * (1 - P);
      h += (Math.round(h / 7.5) * 7.5 - h) * 0.55 * cl;
      h += 4.0 * cl * nA(x * 0.05, z * 0.05);
    }
    return { h, e, P };
  }

  // ------------------------------------------------------------------ heightmap
  const H = new Float32Array(N * N);
  const E = new Float32Array(N * N);
  const PL = new Float32Array(N * N);
  for (let j = 0; j < N; j++) {
    const z = -HALF + j * CELL;
    for (let i = 0; i < N; i++) {
      const x = -HALF + i * CELL;
      const b = base(x, z);
      // edge of the map: deep ocean
      const edge = Math.max(Math.abs(x), Math.abs(z));
      H[j * N + i] = mix(b.h, -80, smoothstep(HALF - 180, HALF - 20, edge));
      E[j * N + i] = b.e; PL[j * N + i] = b.P;
    }
    if (j % 128 === 0) onProgress(0.05 + 0.4 * (j / N), 'Raising the island');
  }
  const hAt = (x, z) => sampleBilinear(H, x, z);

  // ------------------------------------------------------------------ streams + waterfalls
  // Stream A: plateau -> waterfall over the cliff -> pool -> through the meadow -> into the bay
  const pathA = [[-372, -505], [-345, -430], [-322, -365], [-300, -300]];
  // walk south from the last point to find the cliff edge
  let edgeA = null;
  {
    let [x, z] = pathA[pathA.length - 1];
    // the lip is where the ground starts to fall away sharply, not somewhere down the drop
    for (let k = 0; k < 400; k++) {
      if (hAt(x, z + 6) < hAt(x, z) - 12) { edgeA = [x, z]; break; }
      z += 1;
    }
    edgeA = edgeA || [x, z];
  }
  const fallTopA = hAt(edgeA[0], edgeA[1] - 3);
  pathA.push(edgeA);
  // the pool where the falls land
  const pool = { x: edgeA[0] + 6, z: edgeA[1] + 46, r: 34 };
  const poolGround = hAt(pool.x, pool.z + pool.r + 6);
  pool.level = Math.min(poolGround, hAt(pool.x - pool.r, pool.z), hAt(pool.x + pool.r, pool.z)) - 0.7;
  const pathB = [[pool.x, pool.z + pool.r * 0.6], [pool.x + 30, pool.z + 110], [pool.x + 80, pool.z + 210], [pool.x + 150, pool.z + 300], [pool.x + 210, pool.z + 390], [pool.x + 250, pool.z + 470]];
  // extend B until it reaches the sea
  {
    let [x, z] = pathB[pathB.length - 1];
    for (let k = 0; k < 60 && hAt(x, z) > -1.2; k++) { z += 10; x += 3; }
    pathB.push([x, z]);
  }
  // Stream C on the headland, falling straight into the bay (the great sea-facing waterfall)
  let edgeC = null;
  {
    // march west across the headland at the latitude of the bay centre
    let x = 900, z = 470;
    const dx = -1, dz = 0.12;
    let prev = hAt(x, z);
    for (let k = 0; k < 900; k++) {
      const h = hAt(x + dx, z + dz);
      // the lip: high ground with a sheer drop a few metres further on
      if (h > 90 && hAt(x + dx * 10, z + dz * 10) < h - 35) { edgeC = [x, z]; break; }
      prev = h; x += dx; z += dz;
    }
    edgeC = edgeC || [560, 520];
  }
  const fallTopC = hAt(edgeC[0] + 4, edgeC[1]);
  const pathC = [[edgeC[0] + 300, edgeC[1] - 170], [edgeC[0] + 170, edgeC[1] - 80], [edgeC[0] + 70, edgeC[1] - 20], [edgeC[0], edgeC[1]]];

  // carve channels: channel depth follows a monotonic water surface along each path
  const streams = [];
  function carvePath(path, width, depth, startLevel, endLevel, isPlateau) {
    const pts = resample(path, 4);
    const n = pts.length;
    // water surface: follow the smoothed trend of the land, always descending, never stepping
    const g = pts.map(([x, z]) => hAt(x, z));
    const avg = (arr, w) => arr.map((_, k) => { let s = 0, c = 0; for (let q = Math.max(0, k - w); q <= Math.min(arr.length - 1, k + w); q++) { s += arr[q]; c++; } return s / c; });
    let prof = avg(g, 15).map((v) => v - (isPlateau ? 1.0 : 0.85));
    if (startLevel !== undefined) prof = prof.map((v, k) => k < 14 ? startLevel + (v - startLevel) * smoothstep(0, 13, k) : v);
    if (endLevel !== undefined) {
      // spread the descent along the whole river (it cuts a gentle valley instead of plunging at the coast)
      const s0 = prof[0];
      prof = prof.map((v, k) => { const lin = s0 + (endLevel - s0) * Math.pow(k / (n - 1), 1.15); return Math.min(v, v * 0.4 + lin * 0.6); });
      prof = prof.map((v, k) => { const t = smoothstep(n - 22, n - 1, k); return v + (endLevel - v) * t; });
    }
    // never above the land it runs through (no streams on embankments, none floating off a cliff)
    prof = prof.map((v, k) => Math.min(v, Math.max(g[k] - 0.4, endLevel ?? -1e9)));
    const mono = (arr) => { for (let k = 1; k < arr.length; k++) arr[k] = Math.min(arr[k], arr[k - 1] - 0.004); return arr; };
    prof = mono(prof); prof = mono(avg(prof, 4)); prof = mono(avg(prof, 3));
    if (endLevel !== undefined) prof[n - 1] = Math.min(prof[n - 1], endLevel);
    const surf = prof;
    const half = width * 0.5, r = half + 16;
    let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
    for (const [x, z] of pts) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); minz = Math.min(minz, z); maxz = Math.max(maxz, z); }
    const i0 = toIdx(minx - r), i1 = toIdx(maxx + r), j0 = toIdx(minz - r), j1 = toIdx(maxz + r);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = -HALF + i * CELL, z = -HALF + j * CELL;
      const { d, k, t } = polyDist(pts, x, z);
      if (d > r) continue;
      const sv = surf[k] + (surf[Math.min(k + 1, n - 1)] - surf[k]) * t;
      const idx = j * N + i, H0 = H[idx];
      let Hn;
      if (d < half) Hn = Math.min(H0, sv - depth * (1 - (d / half) ** 2) - 0.05);
      else {
        const u = smoothstep(half, half + 5, d);
        const bank = sv + 0.5 * u;                                 // banks always stand above the water
        if (H0 > bank) Hn = bank + (H0 - bank) * smoothstep(half, r, d);   // cut down: a sloping valley side
        else Hn = d < half + 5 ? bank : bank + (H0 - bank) * smoothstep(half + 5, r, d);   // low ground: a gentle levee
      }
      H[idx] = Hn;
    }
    const s = { pts, surf, width };
    streams.push(s);
    return s;
  }
  onProgress(0.47, 'Cutting the streams');
  const sA = carvePath(pathA, 9, 2.2, undefined, undefined, true);
  // pool basin
  {
    const r = pool.r + 14;
    for (let j = toIdx(pool.z - r); j <= toIdx(pool.z + r); j++) for (let i = toIdx(pool.x - r); i <= toIdx(pool.x + r); i++) {
      const x = -HALF + i * CELL, z = -HALF + j * CELL;
      const d = Math.hypot(x - pool.x, (z - pool.z) * 1.1);
      if (d > r) continue;
      const bed = pool.level - 4.2 * (1 - smoothstep(0, pool.r, d)) ** 0.8 - 0.4;
      const k = smoothstep(pool.r - 3, r, d);
      const idx = j * N + i;
      H[idx] = mix(Math.min(H[idx], bed), H[idx], k);
    }
  }
  const sB = carvePath(pathB, 8, 1.4, pool.level, 0.02, false);
  const sC = carvePath(pathC, 8, 2.0, undefined, undefined, true);

  const waterfalls = [
    { name: 'meadow', top: [edgeA[0], sA.surf[sA.surf.length - 1] + 0.4, edgeA[1]], bottom: [pool.x, pool.level, pool.z - pool.r * 0.55], width: 9, dir: [0, 1] },
    { name: 'bay', top: [edgeC[0], sC.surf[sC.surf.length - 1] + 0.4, edgeC[1]], bottom: [edgeC[0] - 16, 0, edgeC[1] + 2], width: 12, dir: [-1, 0.1] },
  ];

  // ------------------------------------------------------------------ masks
  onProgress(0.55, 'Settling sand and grass');
  const mask = new Uint8Array(MN * MN * 4);   // R sand, G grass, B pebbles/rocky shore, A forest floor
  const MC = SIZE / (MN - 1);
  const slopeAt = (x, z) => {
    const e = 2.0;
    const dx = (hAt(x + e, z) - hAt(x - e, z)) / (2 * e), dz = (hAt(x, z + e) - hAt(x, z - e)) / (2 * e);
    return Math.atan(Math.hypot(dx, dz));
  };
  const forestN = (x, z) => 0.5 + 0.5 * B.fbm(x * 0.0035 + 40, z * 0.0035 - 17, 4);
  for (let j = 0; j < MN; j++) {
    const z = -HALF + j * MC;
    for (let i = 0; i < MN; i++) {
      const x = -HALF + i * MC;
      const h = hAt(x, z), e = landE(x, z), sl = slopeAt(x, z);
      const dz = dunes(x, z, e);
      let sand = 1 - smoothstep(2.5, 4.5, h - 0.5 * nC(x * 0.02, z * 0.02) * 2);
      sand = Math.max(sand, smoothstep(0.3, 1.6, dz));
      if (h < -0.3) sand = 1;
      const rc = rockCoast(x);
      let peb = clamp(rc * (1 - smoothstep(1.0, 6.0, h)) * 1.4) * (h > -3 ? 1 : 0.5);
      peb = Math.max(peb, (1 - smoothstep(0.35, 0.6, sl)) * smoothstep(0.25, 0.45, sl) * (1 - smoothstep(-1, 3, h)));
      sand *= 1 - peb * 0.8;
      let grass = (1 - sand) * (1 - smoothstep(0.55, 0.8, sl)) * smoothstep(1.5, 3.5, h);
      const fo = forestN(x, z);
      const forest = grass * smoothstep(0.62, 0.76, fo) * (1 - smoothstep(0.5, 0.75, sl)) * (1 - 0.6 * smoothstep(-60, 120, -z + 0) * 0);
      const o = (j * MN + i) * 4;
      mask[o] = clamp(sand) * 255; mask[o + 1] = clamp(grass) * 255; mask[o + 2] = clamp(peb) * 255; mask[o + 3] = clamp(forest) * 255;
    }
    if (j % 64 === 0) onProgress(0.55 + 0.12 * (j / MN), 'Settling sand and grass');
  }

  // ------------------------------------------------------------------ bakes: soft sun shadow + ambient occlusion
  onProgress(0.68, 'Following the sun');
  const bake = new Uint8Array(MN * MN * 4);  // R ao, G sun shadow, B stream wetness
  const sx = SUN_DIR[0], sy = SUN_DIR[1], sz = SUN_DIR[2];
  const hl = Math.hypot(sx, sz), tanE = sy / hl, dx0 = sx / hl, dz0 = sz / hl;
  for (let j = 0; j < MN; j++) {
    const z = -HALF + j * MC;
    for (let i = 0; i < MN; i++) {
      const x = -HALF + i * MC;
      const h0 = Math.max(hAt(x, z), 0) + 0.6;
      let sh = 1, t = 2.0;
      for (let k = 0; k < 70 && t < 2600; k++) {
        const px = x + dx0 * t, pz = z + dz0 * t;
        if (Math.abs(px) > HALF || Math.abs(pz) > HALF) break;
        const ray = h0 + tanE * t;
        const g = hAt(px, pz);
        if (g > ray) { sh = 0; break; }
        sh = Math.min(sh, (ray - g) / (t * 0.06));
        t *= 1.085; t += 1.2;
      }
      bake[(j * MN + i) * 4 + 1] = clamp(sh) * 255;
    }
    if (j % 64 === 0) onProgress(0.68 + 0.14 * (j / MN), 'Following the sun');
  }
  onProgress(0.83, 'Gathering shade');
  const DIRS = 8;
  for (let j = 0; j < MN; j += 1) {
    const z = -HALF + j * MC;
    for (let i = 0; i < MN; i += 1) {
      const x = -HALF + i * MC;
      const h0 = hAt(x, z);
      let occ = 0;
      for (let d = 0; d < DIRS; d++) {
        const a = (d / DIRS) * TAU + 0.3;
        const ca = Math.cos(a), sa = Math.sin(a);
        let maxS = 0;
        for (let t = 4; t < 160; t *= 1.6) {
          const s = (hAt(x + ca * t, z + sa * t) - h0) / t;
          if (s > maxS) maxS = s;
        }
        occ += maxS / Math.sqrt(1 + maxS * maxS);
      }
      const ao = 1 - occ / DIRS;
      bake[(j * MN + i) * 4] = clamp(ao * 1.05) * 255;
    }
    if (j % 64 === 0) onProgress(0.83 + 0.08 * (j / MN), 'Gathering shade');
  }
  // stream wetness band
  for (const st of streams) {
    for (const [x, z] of st.pts) {
      const r = st.width * 0.5 + 6;
      for (let j = mIdx(z - r); j <= mIdx(z + r); j++) for (let i = mIdx(x - r); i <= mIdx(x + r); i++) {
        const d = Math.hypot(-HALF + i * MC - x, -HALF + j * MC - z);
        const w = (1 - smoothstep(st.width * 0.5, r, d)) * 255;
        const o = (j * MN + i) * 4 + 2;
        if (w > bake[o]) bake[o] = w;
      }
    }
  }
  for (let j = mIdx(pool.z - pool.r - 8); j <= mIdx(pool.z + pool.r + 8); j++) for (let i = mIdx(pool.x - pool.r - 8); i <= mIdx(pool.x + pool.r + 8); i++) {
    const d = Math.hypot(-HALF + i * MC - pool.x, -HALF + j * MC - pool.z);
    const o = (j * MN + i) * 4 + 2;
    bake[o] = Math.max(bake[o], (1 - smoothstep(pool.r, pool.r + 8, d)) * 255);
  }

  // ------------------------------------------------------------------ signed distance to the shore (+ in water)
  onProgress(0.92, 'Measuring the shore');
  const land = new Uint8Array(MN * MN);
  for (let j = 0; j < MN; j++) for (let i = 0; i < MN; i++) land[j * MN + i] = hAt(-HALF + i * MC, -HALF + j * MC) > 0 ? 1 : 0;
  const dIn = edt(land, MN, 1), dOut = edt(land, MN, 0);
  const shore = new Float32Array(MN * MN);
  for (let k = 0; k < MN * MN; k++) shore[k] = (land[k] ? -Math.sqrt(dOut[k]) : Math.sqrt(dIn[k])) * MC;

  // ------------------------------------------------------------------ vegetation + rocks
  onProgress(0.95, 'Planting');
  const rnd = mulberry32(seed * 7 + 3);
  const trees = [], bushes = [], rocks = [];
  const maskAt = (x, z, c) => mask[(mIdx(z) * MN + mIdx(x)) * 4 + c] / 255;
  const nearWater = (x, z) => {
    for (const st of streams) if (polyDist(st.pts, x, z).d < st.width * 0.5 + 4) return true;
    return Math.hypot(x - pool.x, z - pool.z) < pool.r + 5;
  };
  for (let z = -HALF + 40; z < HALF - 40; z += 8) for (let x = -HALF + 40; x < HALF - 40; x += 8) {
    const px = x + (rnd() - 0.5) * 7, pz = z + (rnd() - 0.5) * 7;
    const h = hAt(px, pz); if (h < 3) continue;
    const sl = slopeAt(px, pz); if (sl > 0.55) continue;
    const g = maskAt(px, pz, 1), fo = maskAt(px, pz, 3);
    if (g < 0.5 || nearWater(px, pz)) continue;
    const plateau = h > 120;
    const p = fo * (plateau ? 0.55 : 0.42) + g * 0.012;
    if (rnd() < p) {
      // type: 0 = old broadleaf, 1 = windswept pine, 2 = tall cypress
      let type = plateau ? (rnd() < 0.75 ? 1 : 2) : (rnd() < 0.7 ? 0 : rnd() < 0.5 ? 2 : 1);
      trees.push(px, h - 0.3, pz, rnd() * TAU, 0.75 + rnd() * 0.6, type);
    } else if (rnd() < 0.08 + fo * 0.25) {
      bushes.push(px, h - 0.1, pz, rnd() * TAU, 0.6 + rnd() * 0.8, 0);
    }
  }
  // rocks: boulders at cliff feet and on slopes, rocky west coast, a few on the beach and in shallows
  for (let z = -HALF + 40; z < HALF - 40; z += 6) for (let x = -HALF + 40; x < HALF - 40; x += 6) {
    const px = x + (rnd() - 0.5) * 6, pz = z + (rnd() - 0.5) * 6;
    const h = hAt(px, pz);
    if (h < -6) continue;
    const sl = slopeAt(px, pz);
    const peb = maskAt(px, pz, 2), sand = maskAt(px, pz, 0);
    let p = 0;
    if (sl > 0.5 && sl < 1.1) p += 0.05;
    if (peb > 0.3) p += 0.14 * peb;
    if (h > -2.5 && h < 1.5 && rockCoast(px) > 0.3) p += 0.2;
    if (sand > 0.6 && h > 0.5) p += 0.002;
    if (rnd() < p) {
      const big = rnd() < 0.15;
      rocks.push(px, h - 0.3, pz, rnd() * TAU, big ? 2.5 + rnd() * 3.5 : 0.5 + rnd() * 1.6, (rnd() * 4) | 0);
    }
  }
  // sea stacks along the west coast and around the SW island
  const stacks = [];
  for (let k = 0; k < 3000 && stacks.length < 11 * 6; k++) {
    const z = -600 + rnd() * 1800, x = -1450 + rnd() * 600;
    const h = hAt(x, z);
    if (h < -2.5 && h > -18 && hAt(x + 40, z) > -20) { let ok = true; for (let q = 0; q < stacks.length; q += 6) if (Math.hypot(stacks[q] - x, stacks[q + 2] - z) < 70) ok = false; if (ok) stacks.push(x, h, z, rnd() * TAU, 9 + rnd() * 16, (rnd() * 3) | 0); }
  }

  // ------------------------------------------------------------------ spawn point on the beach
  let spawn = [-60, 0, 300];
  for (let z = 150; z < 420; z += 2) {
    const h = hAt(-60, z);
    if (h < 1.6) { spawn = [-60, hAt(-60, z - 14), z - 14]; break; }
  }

  onProgress(1, 'Done');
  return {
    size: SIZE, n: N, mn: MN, height: H, mask, bake, shore,
    streams: streams.map((s) => ({ pts: s.pts, surf: s.surf, width: s.width })),
    pool, waterfalls, spawn,
    trees: new Float32Array(trees), bushes: new Float32Array(bushes), rocks: new Float32Array(rocks), stacks: new Float32Array(stacks),
  };

  // ------------------------------------------------------------------ helpers
  function sampleBilinear(arr, x, z) {
    const u = (x + HALF) / CELL, v = (z + HALF) / CELL;
    const i = Math.max(0, Math.min(N - 2, Math.floor(u))), j = Math.max(0, Math.min(N - 2, Math.floor(v)));
    const fu = Math.max(0, Math.min(1, u - i)), fv = Math.max(0, Math.min(1, v - j));
    const a = arr[j * N + i], b = arr[j * N + i + 1], c = arr[(j + 1) * N + i], d = arr[(j + 1) * N + i + 1];
    return (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv;
  }
  function toIdx(x) { return Math.max(0, Math.min(N - 1, Math.round((x + HALF) / CELL))); }
  function mIdx(x) { return Math.max(0, Math.min(MN - 1, Math.round((x + HALF) / MC))); }
}

export function segDist(px, pz, ax, az, bx, bz) {
  const abx = bx - ax, abz = bz - az;
  const t = clamp(((px - ax) * abx + (pz - az) * abz) / (abx * abx + abz * abz));
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}
export function polyDist(pts, x, z) {
  let best = 1e9, bk = 0, bt = 0;
  for (let k = 0; k < pts.length - 1; k++) {
    const [ax, az] = pts[k], [bx, bz] = pts[k + 1];
    const abx = bx - ax, abz = bz - az;
    const t = clamp(((x - ax) * abx + (z - az) * abz) / (abx * abx + abz * abz + 1e-9));
    const d = Math.hypot(x - (ax + abx * t), z - (az + abz * t));
    if (d < best) { best = d; bk = k; bt = t; }
  }
  return { d: best, k: bk, t: bt };
}
function resample(path, step) {
  // Catmull-Rom smoothed, evenly spaced points
  const out = [];
  const P = [path[0], ...path, path[path.length - 1]];
  for (let k = 1; k < P.length - 2; k++) {
    const p0 = P[k - 1], p1 = P[k], p2 = P[k + 1], p3 = P[k + 2];
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const n = Math.max(1, Math.ceil(len / step));
    for (let s = 0; s < n; s++) {
      const t = s / n, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(path[path.length - 1]);
  return out;
}
// squared Euclidean distance transform (Felzenszwalb) to the nearest cell whose value === target
export function edt(grid, n, target) {
  const INF = 1e20;
  const f = new Float64Array(n * n);
  for (let k = 0; k < n * n; k++) f[k] = grid[k] === target ? 0 : INF;
  const tmp = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  const pass = (get, set) => {
    for (let q = 0; q < n; q++) tmp[q] = get(q);
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s = ((tmp[q] + q * q) - (tmp[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) { k--; s = ((tmp[q] + q * q) - (tmp[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + tmp[v[k]]; }
    for (let q = 0; q < n; q++) set(q, d[q]);
  };
  for (let x = 0; x < n; x++) pass((q) => f[q * n + x], (q, val) => { f[q * n + x] = val; });
  for (let y = 0; y < n; y++) pass((q) => f[y * n + q], (q, val) => { f[y * n + q] = val; });
  return f;
}
