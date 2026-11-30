// The test ground: a 1 km square of solid land in the sea, laid out to try everything on, in the same data
// shape the terrain, water, flora and creatures already read (heights, material mask, bake, shore distance).
// It replaces the old island and mainland. The user's own map will be imported into the same shape, and the
// in-game editor (editor.js) changes it and saves it to the browser.
//
// Materials: mask   R sand  G grass  B dirt  A forest floor
//            mask2  R rock  G snow   (rock and snow also come by themselves on steep / high ground)
export const MAP_SIZE = 1024, MAP_N = 1025;        // 1 m per sample, heights and materials alike

const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const box = (x, z, cx, cz, hx, hz, soft) => (1 - sm(hx - soft, hx + soft, Math.abs(x - cx))) * (1 - sm(hz - soft, hz + soft, Math.abs(z - cz)));

// zones (centre x, z), used for the layout, the teleports and the map labels
export const ZONES = {
  spawn: [0, 14], plaza: [0, 0], swatches: [0, -80], ramps: [-200, -40], mountain: [-300, -290],
  dunes: [285, 0], beach: [0, 430], pond: [-130, 210], forest: [-280, 200], props: [60, 70], cloaks: [-40, -32],
  berth: [-75, 60], village: [130, 190], outpost: [160, -170],
};
const SWATCH = ['sand', 'grass', 'dirt', 'forest', 'rock', 'snow'];
const RAMP_DEG = [10, 20, 30, 40, 50];

function height(x, z) {
  let h = 3;
  // rolling ground away from the test pads, flat on them
  const flat = Math.max(box(x, z, 0, 0, 60, 60, 12), box(x, z, 0, -80, 120, 26, 8), box(x, z, -75, 60, 30, 26, 8), box(x, z, -40, -32, 18, 12, 6));
  h += (Math.sin(x * 0.021 + 1.3) * Math.sin(z * 0.017 - 0.4) * 1.4 + Math.sin(x * 0.053 - z * 0.041) * 0.5) * (1 - flat);
  // slope ramps to the west: 10..50 degrees, each to a 12 m platform with a sheer drop behind
  RAMP_DEG.forEach((deg, k) => {
    const zc = -100 + k * 24, t = Math.tan((deg * Math.PI) / 180), len = 12 / t;
    const u = -x - 150;                         // 0 at the foot, growing west
    if (Math.abs(z - zc) < 7 && u > 0 && u < len + 10) h = Math.max(h, 3 + Math.min(12, u * t));
  });
  // the mountain (rock on its steep faces, snow on top)
  {
    const dx = x + 300, dz = z + 290, d = Math.hypot(dx, dz), a = Math.atan2(dz, dx);
    const r = 150 * (1 + 0.12 * Math.sin(a * 5) + 0.06 * Math.sin(a * 11 + 1));
    const k = Math.max(0, 1 - d / r);
    h += 85 * Math.pow(k, 1.6) + 14 * k * k * Math.abs(Math.sin(a * 7 + d * 0.05));
  }
  // dune field to the east: transverse dunes, a gentle windward back and a steep slip face
  {
    const f = box(x, z, 285, 0, 125, 300, 40);
    if (f > 0) {
      const ph = (x * 0.032 + Math.sin(z * 0.018) * 1.3 + Math.sin(z * 0.047 + 2) * 0.4) / (Math.PI * 2);
      const r = ph - Math.floor(ph);
      const prof = r < 0.8 ? Math.sin((r / 0.8) * Math.PI * 0.5) : Math.cos(((r - 0.8) / 0.2) * Math.PI * 0.5);
      h += f * (11 * prof * prof * (0.75 + 0.25 * Math.sin(z * 0.011)) + 2);
    }
  }
  // a pond and a little forest hollow
  { const d = Math.hypot(x + 130, (z - 210) * 1.2); h -= 6.5 * (1 - sm(18, 42, d)); }
  // the edges fall to the sea: a long sandy beach to the south, shorter banks elsewhere
  const south = sm(380, 470, z), north = sm(-430, -490, z), west = sm(-430, -490, x), east = sm(440, 495, x);
  const fall = Math.max(south, north, west, east);
  h = h * (1 - fall) + (-8) * fall;
  return h;
}

function materials(x, z, h, mk, mk2, k) {
  // grass everywhere, dirt paths crossing the plaza out to the zones
  let sand = 0, grass = 1, dirt = 0, forest = 0, rock = 0, snow = 0;
  const path = Math.max(1 - sm(1.6, 3.2, Math.abs(z - 0)) , 1 - sm(1.6, 3.2, Math.abs(x - 0))) * (1 - box(x, z, 0, -80, 120, 26, 4)) * (Math.abs(x) < 420 && Math.abs(z) < 420 ? 1 : 0);
  dirt = Math.max(dirt, path * 0.9);
  // the swatch row: six pure squares, 30 m, blending into each other across 5 m gaps
  SWATCH.forEach((m, i) => {
    const w = box(x, z, -87.5 + i * 35, -80, 15, 15, 2.5);
    if (w <= 0) return;
    const set = { sand: [1, 0, 0, 0, 0, 0], grass: [0, 1, 0, 0, 0, 0], dirt: [0, 0, 1, 0, 0, 0], forest: [0, 0, 0, 1, 0, 0], rock: [0, 0, 0, 0, 1, 0], snow: [0, 0, 0, 0, 0, 1] }[m];
    [sand, grass, dirt, forest, rock, snow] = [sand, grass, dirt, forest, rock, snow].map((v, j) => v * (1 - w) + set[j] * w);
  });
  // the village square: trodden earth round the well, fading into the meadow
  const vq = 1 - sm(20, 34, Math.hypot(x - 130, z - 190));
  dirt = Math.max(dirt, vq * 0.85); grass *= 1 - vq * 0.8;
  // ramps: dirt; the forest hollow: forest floor; the dunes and the beaches: sand
  if (x < -150 && x > -270 && z > -110 && z < 0) { dirt = Math.max(dirt, 0.8); grass *= 0.3; }
  const fo = 1 - sm(70, 110, Math.hypot(x + 280, z - 200));
  forest = Math.max(forest, fo); grass *= 1 - fo * 0.6;
  const du = box(x, z, 285, 0, 135, 310, 30);
  const low = 1 - sm(1.0, 2.2, h);
  const pond = 1 - sm(30, 46, Math.hypot(x + 130, (z - 210) * 1.2));
  const s = Math.max(du, low, pond * 0.9);
  sand = Math.max(sand, s); grass *= 1 - s; dirt *= 1 - s; forest *= 1 - s;
  mk[k * 4] = sand * 255; mk[k * 4 + 1] = grass * 255; mk[k * 4 + 2] = dirt * 255; mk[k * 4 + 3] = forest * 255;
  mk2[k * 4] = rock * 255; mk2[k * 4 + 1] = snow * 255;
}

export function makeTestMap() {
  const N = MAP_N, half = MAP_SIZE / 2, cell = MAP_SIZE / (N - 1);
  const H = new Float32Array(N * N), mask = new Uint8Array(N * N * 4), mask2 = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = -half + i * cell, z = -half + j * cell, k = j * N + i;
    const h = height(x, z); H[k] = h;
    materials(x, z, h, mask, mask2, k);
  }
  const meta = {
    kind: 'test', version: 1, n: N, mn: N, size: MAP_SIZE, cx: 0, cz: 0,
    spawn: [ZONES.spawn[0], 3, ZONES.spawn[1]],
    streams: [], waterfalls: [], pool: { x: 0, z: 0, r: 0, level: -1e9 },
    wormGrounds: [ZONES.dunes], nests: [[180, -250], [180, 250]], floaters: [],
    moor: { x: ZONES.berth[0], z: ZONES.berth[1], yaw: 0 },
    zones: ZONES, swatches: SWATCH, ramps: RAMP_DEG,
  };
  return { meta, H, mask, mask2 };
}

// derived data, recomputed after edits: bake (R ambient occlusion, G sun = lit, B wet) and the shore distance
export function bakeMap(meta, H, bake, region) {
  const N = meta.n, [i0, j0, i1, j1] = region || [0, 0, N - 1, N - 1];
  const R = 6;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const k = j * N + i, h = H[k];
    let s = 0, c = 0;
    for (let d = -R; d <= R; d += 3) for (let e = -R; e <= R; e += 3) {
      const ii = Math.min(N - 1, Math.max(0, i + d)), jj = Math.min(N - 1, Math.max(0, j + e));
      s += H[jj * N + ii]; c++;
    }
    const occ = Math.max(0, s / c - h);
    bake[k * 4] = Math.max(90, 255 - occ * 28); bake[k * 4 + 1] = 255; bake[k * 4 + 2] = 0; bake[k * 4 + 3] = 255;
  }
}
// signed distance to the coastline (metres; + out to sea, - inland), two-pass chamfer
export function shoreField(meta, H, out) {
  const N = meta.n, cell = meta.size / (N - 1), INF = 1e9;
  const sea = new Uint8Array(N * N); for (let k = 0; k < N * N; k++) sea[k] = H[k] < 0 ? 1 : 0;
  const pass = (target) => {
    const D = new Float32Array(N * N);
    for (let k = 0; k < N * N; k++) D[k] = sea[k] === target ? 0 : INF;
    const a = cell, b = cell * Math.SQRT2;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i; let v = D[k];
      if (i > 0) v = Math.min(v, D[k - 1] + a);
      if (j > 0) { v = Math.min(v, D[k - N] + a); if (i > 0) v = Math.min(v, D[k - N - 1] + b); if (i < N - 1) v = Math.min(v, D[k - N + 1] + b); }
      D[k] = v;
    }
    for (let j = N - 1; j >= 0; j--) for (let i = N - 1; i >= 0; i--) {
      const k = j * N + i; let v = D[k];
      if (i < N - 1) v = Math.min(v, D[k + 1] + a);
      if (j < N - 1) { v = Math.min(v, D[k + N] + a); if (i < N - 1) v = Math.min(v, D[k + N + 1] + b); if (i > 0) v = Math.min(v, D[k + N - 1] + b); }
      D[k] = v;
    }
    return D;
  };
  const toLand = pass(0), toSea = pass(1);   // distance to the nearest land cell / sea cell
  for (let k = 0; k < N * N; k++) out[k] = Math.max(-3270, Math.min(3270, sea[k] ? toLand[k] : -toSea[k]));
  return out;
}
