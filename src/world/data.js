import * as THREE from 'three';
import { ATM } from './atmosphere.js';
import { makeTestMap, bakeMap, shoreField } from './testmap.js';
import { loadSavedMap, unpackMap } from './mapstore.js';

// Loads the baked island (tools/bake_world.mjs) and exposes it as GPU textures + CPU queries.
// The world's land data. There is one map: the test ground (testmap.js), or the edited / imported map the
// browser saved last time (mapstore.js). The old island and mainland are gone.
export async function loadWorldData(asset, onProgress = () => {}) {
  onProgress(0.1, 'Laying out the ground');
  // the world is the painted map (tools/import_map.py -> world/fairway.fwz); an edit of it saved in the browser wins;
  // ?test gives the old test ground, ?fresh ignores the saved edit
  const q = new URLSearchParams(location.search);
  if (q.has('test')) return buildWorldData((q.has('fresh') ? null : await loadSavedMap((m) => m.meta.kind === 'test')) || makeTestMap());
  const saved = q.has('fresh') ? null : await loadSavedMap((m) => m.meta.kind === 'fairway');
  const map = saved || (await loadBuiltMap(asset)) || makeTestMap();
  return buildWorldData(map);
}

async function loadBuiltMap(asset) {
  try {
    const r = await fetch(asset('world/fairway.fwz'));
    if (!r.ok) return null;
    const buf = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    return unpackMap(buf);
  } catch (e) { console.warn('world map', e); return null; }
}

export function buildWorldData(map) {
  const { meta, H, mask, mask2 } = map;
  const N = meta.n, MN = meta.mn;
  const bake = new Uint8Array(MN * MN * 4); bakeMap(meta, H, bake);
  const shore = shoreField(meta, H, new Float32Array(MN * MN));
  const tex = (data, n, format, type, filter) => {
    const t = new THREE.DataTexture(data, n, n, format, type);
    t.minFilter = t.magFilter = filter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.generateMipmaps = false; t.needsUpdate = true; return t;
  };
  const textures = {
    height: tex(H, N, THREE.RedFormat, THREE.FloatType, THREE.NearestFilter),    // bilinear done by hand in GLSL
    mask: tex(mask, MN, THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter),
    mask2: tex(mask2, MN, THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter),
    bake: tex(bake, MN, THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter),
    shore: tex(shore, MN, THREE.RedFormat, THREE.FloatType, THREE.NearestFilter),
  };
  const river = riverField(meta, MN);
  textures.river = tex(river, MN, THREE.RedFormat, THREE.FloatType, THREE.NearestFilter);
  const D = new WorldData(meta, H, mask, bake, shore, textures);
  D.mask2 = mask2; D.riverMap = river; D.meta2 = meta;
  // every shader that reads the land gets these (TERRAIN_SAMPLE_GLSL); the second-map slots point at the
  // same textures and uMap2.w = 0 switches them off
  D.uniforms = {
    uHeightTex: { value: textures.height }, uShoreTex: { value: textures.shore }, uRiverTex: { value: textures.river },
    uMaskTex: { value: textures.mask }, uMask2Tex: { value: textures.mask2 }, uBakeTex: { value: textures.bake },
    uWorldHalf: { value: D.half }, uHN: { value: D.N }, uSN: { value: D.MN },
    uHeightTex2: { value: textures.height }, uShoreTex2: { value: textures.shore },
    uMaskTex2: { value: textures.mask }, uBakeTex2: { value: textures.bake },
    uMap2: { value: new THREE.Vector4(0, 0, 0, 0) }, uSN2: { value: 1 },
  };
  ATM.map2 = { bake: D.uniforms.uBakeTex2, map: D.uniforms.uMap2 };
  // after an edit: refresh the derived data and the GPU copies
  D.refresh = (what = { height: true, mask: true }) => {
    if (what.height) { bakeMap(meta, H, bake); shoreField(meta, H, shore); textures.height.needsUpdate = true; textures.bake.needsUpdate = true; textures.shore.needsUpdate = true; }
    if (what.mask) { textures.mask.needsUpdate = true; textures.mask2.needsUpdate = true; }
  };
  // live deformation (the sandworms dig craters and trenches): changes go into H and are remembered in
  // D.scar, so the editor saves the map without them and they slowly fill back in with blown sand
  const scar = new Float32Array(N * N);
  let dirty = null, scarBox = null, flushT = 0, healT = 0;
  const grow = (b, i0, j0, i1, j1) => (b ? [Math.min(b[0], i0), Math.min(b[1], j0), Math.max(b[2], i1), Math.max(b[3], j1)] : [i0, j0, i1, j1]);
  // add f(d) metres of height at distance d (m) from (x, z), out to R
  D.dig = (x, z, R, f, floor = 1.4) => {     // (never dug below floor: the sea would come in)
    const half = D.half, cell = D.cell;
    const i0 = Math.max(0, Math.floor((x - D.cx - R + half) / cell)), i1 = Math.min(N - 1, Math.ceil((x - D.cx + R + half) / cell));
    const j0 = Math.max(0, Math.floor((z - D.cz - R + half) / cell)), j1 = Math.min(N - 1, Math.ceil((z - D.cz + R + half) / cell));
    if (i0 > i1 || j0 > j1) return;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot(-half + i * cell + D.cx - x, -half + j * cell + D.cz - z); if (d > R) continue;
      let v = f(d); if (v === 0) continue;
      const k = j * N + i; if (v < 0) v = Math.min(0, Math.max(v, floor - H[k]));
      H[k] += v; scar[k] += v;
    }
    dirty = grow(dirty, i0, j0, i1, j1); scarBox = grow(scarBox, i0, j0, i1, j1);
  };
  D.scar = scar;
  // send the changes to the GPU (a few times a second at most) and let the scars heal, very slowly
  D.tickDeform = (dt) => {
    flushT -= dt; healT += dt;
    if (healT > 8 && scarBox) {
      healT = 0;
      const [i0, j0, i1, j1] = scarBox; let any = false;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const k = j * N + i, v = scar[k]; if (v === 0) continue;
        const e = Math.abs(v) < 0.03 ? v : v * 0.016; H[k] -= e; scar[k] -= e; any = true;
      }
      if (any) dirty = grow(dirty, i0, j0, i1, j1); else scarBox = null;
    }
    if (dirty && flushT <= 0) {
      flushT = 0.12;
      const R = 7, [i0, j0, i1, j1] = dirty;
      const ja = Math.max(0, j0 - R), jb = Math.min(N - 1, j1 + R);
      bakeMap(meta, H, bake, [Math.max(0, i0 - R), ja, Math.min(N - 1, i1 + R), jb]);
      // only the rows that changed go to the GPU
      for (let j = ja; j <= jb; j++) { textures.height.addUpdateRange(j * N, N); textures.bake.addUpdateRange(j * N * 4, N * 4); }
      textures.height.needsUpdate = true; textures.bake.needsUpdate = true; dirty = null;
    }
  };
  D.map = map; map.scar = scar;
  return D;
}

// How far "up a river" each point is: 0 at sea and on dry land away from the streams, rising to 1 inside a
// channel a few tens of metres in from the mouth. The sea's waves die out over it, so the ocean never
// rolls up a river bed, and the river's own surface takes over.
function riverField(meta, MN) {
  const R = new Float32Array(MN * MN), half = meta.size / 2, cell = meta.size / (MN - 1);
  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (const st of meta.streams) {
    const n = st.pts.length, endsAtSea = st.surf[n - 1] < 0.5;
    const along = [0]; for (let i = 1; i < n; i++) along.push(along[i - 1] + Math.hypot(st.pts[i][0] - st.pts[i - 1][0], st.pts[i][1] - st.pts[i - 1][1]));
    const L = along[n - 1], w = st.width * 0.5, rOut = w + 16;
    for (let i = 0; i < n; i++) {
      const [x, z] = st.pts[i];
      const inland = endsAtSea ? sm(4, 44, L - along[i]) : 1;
      const i0 = Math.max(0, Math.floor((x - rOut + half) / cell)), i1 = Math.min(MN - 1, Math.ceil((x + rOut + half) / cell));
      const j0 = Math.max(0, Math.floor((z - rOut + half) / cell)), j1 = Math.min(MN - 1, Math.ceil((z + rOut + half) / cell));
      for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
        const d = Math.hypot(-half + ii * cell - x, -half + j * cell - z);
        if (d > rOut) continue;
        const v = (1 - sm(w + 3, rOut, d)) * inland, k = j * MN + ii;
        if (v > R[k]) R[k] = v;
      }
    }
  }
  return R;
}

export class WorldData {
  constructor(meta, H, mask, bake, shore, textures) {
    this.meta = meta; this.H = H; this.mask = mask; this.bake = bake; this.shore = shore; this.textures = textures;
    this.N = meta.n; this.MN = meta.mn; this.size = meta.size; this.half = meta.size / 2;
    this.cx = meta.cx ?? 0; this.cz = meta.cz ?? 0;     // centre of this map in the world
    this.cell = meta.size / (meta.n - 1); this.mcell = meta.size / (meta.mn - 1);
  }
  inside(x, z) { return Math.abs(x - this.cx) < this.half && Math.abs(z - this.cz) < this.half; }
  // the other map, when (x, z) is off this one and on it
  other(x, z) { return this.main && !this.inside(x, z) && this.main.inside(x, z) ? this.main : null; }
  h(x, z) { // terrain height, bilinear (matches the GPU exactly)
    const o = this.other(x, z); if (o) return o.h(x, z);
    x -= this.cx; z -= this.cz;
    const N = this.N, u = (x + this.half) / this.cell, v = (z + this.half) / this.cell;
    if (u < 0 || v < 0 || u > N - 1 || v > N - 1) return -80;
    const i = Math.min(N - 2, u | 0), j = Math.min(N - 2, v | 0), fu = u - i, fv = v - j, H = this.H;
    const a = H[j * N + i], b = H[j * N + i + 1], c = H[(j + 1) * N + i], d = H[(j + 1) * N + i + 1];
    return (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv;
  }
  m(x, z, c) { // mask channel 0..1 (0 sand, 1 grass, 2 pebbles, 3 forest)
    const o = this.other(x, z); if (o) return o.m(x, z, c);
    x -= this.cx; z -= this.cz;
    const MN = this.MN, u = (x + this.half) / this.mcell, v = (z + this.half) / this.mcell;
    if (u < 0 || v < 0 || u > MN - 1 || v > MN - 1) return 0;
    const i = Math.min(MN - 2, u | 0), j = Math.min(MN - 2, v | 0), fu = u - i, fv = v - j, A = this.mask;
    const g = (ii, jj) => A[(jj * MN + ii) * 4 + c];
    return ((g(i, j) * (1 - fu) + g(i + 1, j) * fu) * (1 - fv) + (g(i, j + 1) * (1 - fu) + g(i + 1, j + 1) * fu) * fv) / 255;
  }
  m2(x, z, c) { // mask2 channel 0..1 (0 rock, 1 snow, 2 softness)
    if (!this.mask2 || this.other(x, z)) return 0;
    x -= this.cx; z -= this.cz;
    const MN = this.MN, i = Math.round((x + this.half) / this.mcell), j = Math.round((z + this.half) / this.mcell);
    if (i < 0 || j < 0 || i >= MN || j >= MN) return 0;
    return this.mask2[(j * MN + i) * 4 + c] / 255;
  }
  // how soft the ground is (0..1): deep snow 1, flour-soft dunes 0.5 (mask2's blue, tools/import_map.py)
  soft(x, z) {
    if (!this.mask2 || this.other(x, z)) return 0;
    x -= this.cx; z -= this.cz;
    const MN = this.MN, u = (x + this.half) / this.mcell, v = (z + this.half) / this.mcell;
    if (u < 0 || v < 0 || u > MN - 1 || v > MN - 1) return 0;
    const i = Math.min(MN - 2, u | 0), j = Math.min(MN - 2, v | 0), fu = u - i, fv = v - j, A = this.mask2;
    const g = (ii, jj) => A[(jj * MN + ii) * 4 + 2];
    return ((g(i, j) * (1 - fu) + g(i + 1, j) * fu) * (1 - fv) + (g(i, j + 1) * (1 - fu) + g(i + 1, j + 1) * fu) * fv) / 255;
  }
  b(x, z, c) { // bake channel (0 ao, 1 sun shadow, 2 stream wetness)
    const o = this.other(x, z); if (o) return o.b(x, z, c);
    x -= this.cx; z -= this.cz;
    const MN = this.MN, i = Math.round((x + this.half) / this.mcell), j = Math.round((z + this.half) / this.mcell);
    if (i < 0 || j < 0 || i >= MN || j >= MN) return c === 1 ? 1 : 0;
    return this.bake[(j * MN + i) * 4 + c] / 255;
  }
  river(x, z) { // 0..1, see riverField
    if (!this.inside(x, z)) return 0;
    x -= this.cx; z -= this.cz;
    const MN = this.MN, u = (x + this.half) / this.mcell, v = (z + this.half) / this.mcell;
    if (u < 0 || v < 0 || u > MN - 1 || v > MN - 1 || !this.riverMap) return 0;
    const i = Math.min(MN - 2, u | 0), j = Math.min(MN - 2, v | 0), fu = u - i, fv = v - j, S = this.riverMap;
    return (S[j * MN + i] * (1 - fu) + S[j * MN + i + 1] * fu) * (1 - fv) + (S[(j + 1) * MN + i] * (1 - fu) + S[(j + 1) * MN + i + 1] * fu) * fv;
  }
  sd(x, z) { // signed distance to the shoreline in metres (+ out to sea)
    const o = this.other(x, z); if (o) return o.sd(x, z);
    x -= this.cx; z -= this.cz;
    const MN = this.MN, u = (x + this.half) / this.mcell, v = (z + this.half) / this.mcell;
    if (u < 0 || v < 0 || u > MN - 1 || v > MN - 1) return 400;
    const i = Math.min(MN - 2, u | 0), j = Math.min(MN - 2, v | 0), fu = u - i, fv = v - j, S = this.shore;
    return (S[j * MN + i] * (1 - fu) + S[j * MN + i + 1] * fu) * (1 - fv) + (S[(j + 1) * MN + i] * (1 - fu) + S[(j + 1) * MN + i + 1] * fu) * fv;
  }
}
