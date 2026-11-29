// The mainland north of the island, across a strait: the Sundering Wastes (an ocean of megadunes,
// sandworm country) in the south-west, and the Hollow Teeth (snow-capped peaks) to the east and north,
// with a broken band of mesas and rock spires between them. Floating islands drift over the divide.
// World axes: x = east, z = south, y = up. Sea level y = 0. Same conventions as gen.js.
import { makeSimplex, makeFbm, clamp, smoothstep, mix, mulberry32 } from './noise.js';
import { edt, SUN_DIR } from './gen.js';

export const M2 = { cx: 0, cz: -6600, size: 8192, n: 2048, mn: 1024 };
const HALF = M2.size / 2, N = M2.n, MN = M2.mn, CELL = M2.size / (N - 1), MC = M2.size / (MN - 1);
const TAU = Math.PI * 2;

export function generateMainland(seed = 31, onProgress = () => {}) {
  const nA = makeSimplex(seed), nB = makeSimplex(seed + 5), nC = makeSimplex(seed + 9), nD = makeSimplex(seed + 13);
  const A = makeFbm(nA), B = makeFbm(nB), C = makeFbm(nC), Dn = makeFbm(nD);
  const rnd = mulberry32(seed * 3 + 1);

  // land: a broad landmass with a ragged coast all round (the strait to the island is in the south)
  function landE(x, z) {
    const lx = x - M2.cx, lz = z - M2.cz;
    const wx = lx + 420 * A.fbm(lx * 0.00028, lz * 0.00028, 4), wz = lz + 420 * A.fbm(lx * 0.00028 + 7.1, lz * 0.00028 - 2.3, 4);
    let e = 1 - Math.pow(Math.pow(Math.abs(wx) / 3650, 3.2) + Math.pow(Math.abs(wz) / 3700, 3.2), 1 / 3.2);
    e += 0.05 * B.fbm(x * 0.0012, z * 0.0012, 5);
    // a deep bay in the south coast where the dunes meet the sea
    e -= 0.18 * smoothstep(1.0, 0.2, Math.hypot((x + 1300) / 900, (z + 3100) / 520));
    return e;
  }
  // region weights (domain warped so borders wander)
  function regions(x, z) {
    const wx = x + 700 * B.fbm(x * 0.0004 + 3, z * 0.0004, 3), wz = z + 700 * B.fbm(x * 0.0004, z * 0.0004 + 9, 3);
    // the Hollow Teeth: the east and the north
    const mount = Math.max(smoothstep(-300, 900, wx), smoothstep(-8200, -9300, wz));
    // the wastes: south-west; the mesa band rides the border
    const desert = (1 - mount) * smoothstep(-9400, -8400, wz);
    const border = Math.exp(-Math.pow((mount - 0.5) / 0.22, 2));
    return { mount, desert, border };
  }
  // megadunes: long transverse crests across a west wind, gentle windward slopes, sharp slip faces,
  // with smaller barchanoid dunes riding on them and a few great star dunes
  const WIND = [Math.cos(0.25), Math.sin(0.25)];
  function duneProfile(t, sharp) {
    t -= Math.floor(t);
    const up = 0.78;
    return t < up ? Math.pow(t / up, 1.35) : Math.pow(1 - (t - up) / (1 - up), sharp);
  }
  const STARS = [];
  for (let k = 0; k < 9; k++) STARS.push([-3300 + rnd() * 3600, -8600 + rnd() * 5000, 140 + rnd() * 260, 70 + rnd() * 90]);
  function dunes(x, z) {
    const u0 = (x * WIND[0] + z * WIND[1]);
    const v0 = (-x * WIND[1] + z * WIND[0]);
    const warp = 260 * A.fbm(x * 0.0009, z * 0.0009, 3) + 60 * C.fbm(x * 0.003, z * 0.003, 2);
    const amp1 = 34 + 46 * smoothstep(-0.3, 0.6, Dn.fbm(x * 0.00035, z * 0.00035, 3));
    let h = amp1 * duneProfile((u0 + warp) / 520 + 0.15 * Math.sin(v0 / 900), 1.8);
    // secondary dunes, oblique, smaller
    const u1 = x * Math.cos(0.9) + z * Math.sin(0.9);
    h += (9 + 10 * smoothstep(-0.2, 0.5, C.fbm(x * 0.0012, z * 0.0012, 2))) * duneProfile((u1 + warp * 0.7) / 165, 1.6);
    // ripples of tens of metres
    h += 1.6 * duneProfile((u0 + warp * 0.3) / 38, 1.4);
    // star dunes: arms radiating from a summit
    for (const [cx, cz, r, hh] of STARS) {
      const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
      if (d > r * 2.6) continue;
      const a = Math.atan2(dz, dx);
      const arms = Math.pow(0.5 + 0.5 * Math.cos(5 * a + 0.8 * Math.sin(d / 70)), 3);
      h += hh * Math.exp(-Math.pow(d / r, 2)) * (0.55 + 0.45 * arms) + hh * 0.35 * arms * Math.exp(-Math.pow(d / (r * 1.8), 2));
    }
    return h;
  }
  function mountains(x, z) {
    const wx = x + 380 * A.fbm(x * 0.0006, z * 0.0006, 3), wz = z + 380 * A.fbm(x * 0.0006 + 4, z * 0.0006 - 1, 3);
    const r = A.ridged(wx * 0.00042, wz * 0.00042, 6);
    let h = 1250 * Math.pow(r, 2.1);
    h += 140 * B.fbm(x * 0.0011, z * 0.0011, 5);
    // a few great horns
    h += 380 * Math.pow(Math.max(0, C.ridged(x * 0.00025 + 9, z * 0.00025, 3) - 0.35) / 0.65, 3);
    return Math.max(0, h);
  }
  // mesas and rock spires along the divide
  function mesas(x, z) {
    const n = B.fbm(x * 0.0016 + 20, z * 0.0016, 4);
    const top = 70 + 40 * C.fbm(x * 0.001, z * 0.001, 2);
    let h = top * smoothstep(0.08, 0.16, n);              // flat tops, steep sides
    h += 18 * smoothstep(0.30, 0.34, n);                   // a second step
    return h;
  }
  const SPIRES = [];
  for (let k = 0; k < 70; k++) SPIRES.push([-1500 + rnd() * 3600, -9400 + rnd() * 6200, 10 + rnd() * 20, 60 + rnd() * 140]);

  function heightAt(x, z) {
    const e = landE(x, z);
    const R = regions(x, z);
    if (e < 0) {
      // seabed: shelving out from the coast
      const d = -e;
      return -0.8 - 10 * smoothstep(0, 0.03, d) - 40 * smoothstep(0.03, 0.12, d) - 30 * smoothstep(0.12, 0.3, d);
    }
    const inland = smoothstep(0.0, 0.10, e);
    const desertBase = 6 + 40 * smoothstep(0.03, 0.3, e) + 25 * B.fbm(x * 0.0006, z * 0.0006, 3);
    const desertH = desertBase + dunes(x, z) * smoothstep(0.01, 0.07, e);
    const mountH = 30 + mountains(x, z) * smoothstep(0.02, 0.22, e) + 60 * inland;
    let h = mix(desertH, mountH, R.mount);
    // the broken land between: mesas rise out of the sand
    h = Math.max(h, desertBase + mesas(x, z) * R.border * smoothstep(0.03, 0.12, e));
    for (const [sx, sz, r, sh] of SPIRES) {
      const d = Math.hypot(x - sx, z - sz);
      if (d > r * 3) continue;
      const k = R.border * 0.7 + R.desert * 0.4;
      if (k < 0.05) continue;
      h = Math.max(h, (desertBase + sh * (1 - smoothstep(r * 0.55, r * 1.05, d + 6 * nC(x * 0.05, z * 0.05)))) * Math.min(1, k * 2));
    }
    // beaches and low cliffs at the coast
    const beach = 0.4 + 2.2 * smoothstep(0, 0.02, e);
    h = mix(beach, h, smoothstep(0.004, 0.035 + 0.04 * R.desert, e));
    return h;
  }

  // ------------------------------------------------------------------ heights
  onProgress(0.02, 'Raising the far shore');
  const H = new Float32Array(N * N);
  for (let j = 0; j < N; j++) {
    const z = M2.cz - HALF + j * CELL;
    for (let i = 0; i < N; i++) H[j * N + i] = heightAt(M2.cx - HALF + i * CELL, z);
    if (j % 64 === 0) onProgress(0.02 + 0.45 * (j / N), 'Raising the far shore');
  }
  const hAt = (x, z) => {
    const u = (x - M2.cx + HALF) / CELL, v = (z - M2.cz + HALF) / CELL;
    const i = Math.max(0, Math.min(N - 2, Math.floor(u))), j = Math.max(0, Math.min(N - 2, Math.floor(v)));
    const fu = clamp(u - i), fv = clamp(v - j);
    return (H[j * N + i] * (1 - fu) + H[j * N + i + 1] * fu) * (1 - fv) + (H[(j + 1) * N + i] * (1 - fu) + H[(j + 1) * N + i + 1] * fu) * fv;
  };
  const slopeAt = (x, z) => { const e = 4; return Math.atan(Math.hypot(hAt(x + e, z) - hAt(x - e, z), hAt(x, z + e) - hAt(x, z - e)) / (2 * e)); };

  // ------------------------------------------------------------------ masks: R sand, G grass, B pebbles/scree/salt pans, A pine forest
  onProgress(0.5, 'Laying the sand seas');
  const mask = new Uint8Array(MN * MN * 4);
  for (let j = 0; j < MN; j++) {
    const z = M2.cz - HALF + j * MC;
    for (let i = 0; i < MN; i++) {
      const x = M2.cx - HALF + i * MC;
      const h = hAt(x, z), sl = slopeAt(x, z), R = regions(x, z), e = landE(x, z);
      let sand = clamp(R.desert * 1.4 - R.border * 0.5) * Math.max(1 - smoothstep(0.95, 1.2, sl), smoothstep(0.6, 0.9, R.desert));   // dunes keep their sand right up their slip faces
      if (h < 3.5) sand = Math.max(sand, 1 - smoothstep(2.5, 4.0, h));
      // salt pans in the low hollows between the great dunes
      const pan = R.desert * smoothstep(0.25, 0.6, Dn.fbm(x * 0.002, z * 0.002, 3)) * (1 - smoothstep(0.08, 0.2, sl)) * smoothstep(-0.05, 0.25, -A.fbm(x * 0.0009, z * 0.0009, 3));
      let peb = Math.max(pan * 0.9, R.mount * smoothstep(0.55, 0.8, sl) * 0.6);
      let grass = (1 - sand) * R.mount * (1 - smoothstep(0.5, 0.75, sl)) * (1 - smoothstep(380, 560, h)) * smoothstep(4, 12, h);
      grass = Math.max(grass, R.border * 0.35 * (1 - sand));
      const forest = grass * smoothstep(0.55, 0.72, 0.5 + 0.5 * C.fbm(x * 0.0018, z * 0.0018, 4)) * smoothstep(60, 140, h) * (1 - smoothstep(420, 520, h));
      sand *= 1 - pan * 0.8;
      const o = (j * MN + i) * 4;
      mask[o] = clamp(sand) * 255; mask[o + 1] = clamp(grass) * 255; mask[o + 2] = clamp(peb) * 255; mask[o + 3] = clamp(forest) * 255;
    }
    if (j % 64 === 0) onProgress(0.5 + 0.12 * (j / MN), 'Laying the sand seas');
  }

  // ------------------------------------------------------------------ bakes: R ao, G sun shadow, B unused
  onProgress(0.63, 'Following the sun');
  const bake = new Uint8Array(MN * MN * 4);
  const sx = SUN_DIR[0], sy = SUN_DIR[1], sz = SUN_DIR[2];
  const hl = Math.hypot(sx, sz), tanE = sy / hl, dx0 = sx / hl, dz0 = sz / hl;
  for (let j = 0; j < MN; j++) {
    const z = M2.cz - HALF + j * MC;
    for (let i = 0; i < MN; i++) {
      const x = M2.cx - HALF + i * MC;
      const h0 = Math.max(hAt(x, z), 0) + 1.0;
      let sh = 1, t = 4.0;
      for (let k = 0; k < 80 && t < 6000; k++) {
        const px = x + dx0 * t, pz = z + dz0 * t;
        if (Math.abs(px - M2.cx) > HALF || Math.abs(pz - M2.cz) > HALF) break;
        const ray = h0 + tanE * t, g = hAt(px, pz);
        if (g > ray) { sh = 0; break; }
        sh = Math.min(sh, (ray - g) / (t * 0.06));
        t *= 1.08; t += 2.0;
      }
      bake[(j * MN + i) * 4 + 1] = clamp(sh) * 255;
      let occ = 0;
      const h1 = hAt(x, z);
      for (let d = 0; d < 8; d++) {
        const a = (d / 8) * TAU + 0.3, ca = Math.cos(a), sa = Math.sin(a);
        let maxS = 0;
        for (let t2 = 8; t2 < 400; t2 *= 1.6) { const s = (hAt(x + ca * t2, z + sa * t2) - h1) / t2; if (s > maxS) maxS = s; }
        occ += maxS / Math.sqrt(1 + maxS * maxS);
      }
      bake[(j * MN + i) * 4] = clamp((1 - occ / 8) * 1.05) * 255;
    }
    if (j % 64 === 0) onProgress(0.63 + 0.27 * (j / MN), 'Following the sun');
  }

  // ------------------------------------------------------------------ signed distance to the shore (+ in water)
  onProgress(0.92, 'Measuring the far shore');
  const land = new Uint8Array(MN * MN);
  for (let j = 0; j < MN; j++) for (let i = 0; i < MN; i++) land[j * MN + i] = hAt(M2.cx - HALF + i * MC, M2.cz - HALF + j * MC) > 0 ? 1 : 0;
  const dIn = edt(land, MN, 1), dOut = edt(land, MN, 0);
  const shore = new Float32Array(MN * MN);
  for (let k = 0; k < MN * MN; k++) shore[k] = (land[k] ? -Math.sqrt(dOut[k]) : Math.sqrt(dIn[k])) * MC;

  // ------------------------------------------------------------------ places for the game
  // the worm grounds: deep desert, away from the mesas and the coast
  const wormGrounds = [];
  for (let k = 0; k < 4000 && wormGrounds.length < 6; k++) {
    const x = M2.cx - HALF + 600 + rnd() * (M2.size - 1200), z = M2.cz - HALF + 600 + rnd() * (M2.size - 1200);
    const R = regions(x, z);
    if (R.desert < 0.9 || R.border > 0.15 || landE(x, z) < 0.12) continue;
    if (wormGrounds.some(([wx, wz]) => Math.hypot(wx - x, wz - z) < 1100)) continue;
    wormGrounds.push([Math.round(x), Math.round(z)]);
  }
  // scorpion nests: rocky ground at the desert's edge
  const nests = [];
  for (let k = 0; k < 6000 && nests.length < 12; k++) {
    const x = M2.cx - HALF + 300 + rnd() * (M2.size - 600), z = M2.cz - HALF + 300 + rnd() * (M2.size - 600);
    const R = regions(x, z);
    if (R.desert < 0.5 || landE(x, z) < 0.04 || slopeAt(x, z) > 0.4) continue;
    if (nests.some(([nx, nz]) => Math.hypot(nx - x, nz - z) < 280)) continue;
    nests.push([Math.round(x), Math.round(z)]);
  }
  // floating islands over the divide and the high desert
  const floaters = [];
  for (let k = 0; k < 5000 && floaters.length < 14; k++) {
    const x = M2.cx - HALF + 800 + rnd() * (M2.size - 1600), z = M2.cz - HALF + 800 + rnd() * (M2.size - 1600);
    const R = regions(x, z);
    if (R.border < 0.25 && rnd() > 0.15) continue;
    const r = floaters.length < 3 ? 150 + rnd() * 120 : 40 + rnd() * 110;
    if (floaters.some(([fx, , fz, fr]) => Math.hypot(fx - x, fz - z) < (fr + r) * 1.6)) continue;
    const g = Math.max(0, hAt(x, z));
    floaters.push([Math.round(x), Math.round(g + 260 + rnd() * 420), Math.round(z), Math.round(r), (rnd() * 1e6) | 0]);
  }
  onProgress(1, 'Done');
  return { ...M2, height: H, mask, bake, shore, wormGrounds, nests, floaters };
}
