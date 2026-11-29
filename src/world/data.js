import * as THREE from 'three';

// Loads the baked island (tools/bake_world.mjs) and exposes it as GPU textures + CPU queries.
async function fetchGz(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  // decompress ourselves unless the server already did (gzip magic 1f 8b)
  if (buf[0] !== 0x1f || buf[1] !== 0x8b) return buf;
  const ds = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(ds).arrayBuffer());
}

export async function loadWorldData(asset, onProgress = () => {}) {
  const meta = await (await fetch(asset('world/meta.json'))).json();
  onProgress(0.1, 'Reading the land');
  const [hb, mb, bb, sb] = await Promise.all([
    fetchGz(asset('world/height.fwz')), fetchGz(asset('world/mask.fwz')),
    fetchGz(asset('world/bake.fwz')), fetchGz(asset('world/shore.fwz')),
  ]);
  onProgress(0.6, 'Shaping the shore');
  const N = meta.n, MN = meta.mn;
  const hq = new Uint16Array(hb.buffer, hb.byteOffset, N * N);
  const height = new Float32Array(N * N);
  for (let k = 0; k < N * N; k++) height[k] = hq[k] / 100 - 100;
  const sq = new Int16Array(sb.buffer, sb.byteOffset, MN * MN);
  const shore = new Float32Array(MN * MN);
  for (let k = 0; k < MN * MN; k++) shore[k] = sq[k] / 10;

  const tex = (data, n, format, type, filter) => {
    const t = new THREE.DataTexture(data, n, n, format, type);
    t.minFilter = t.magFilter = filter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.generateMipmaps = false; t.needsUpdate = true; return t;
  };
  const textures = {
    height: tex(height, N, THREE.RedFormat, THREE.FloatType, THREE.NearestFilter),    // bilinear done by hand in GLSL
    mask: tex(mb, MN, THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter),
    bake: tex(bb, MN, THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter),
    shore: tex(shore, MN, THREE.RedFormat, THREE.FloatType, THREE.NearestFilter),
  };
  const river = riverField(meta, MN);
  textures.river = tex(river, MN, THREE.RedFormat, THREE.FloatType, THREE.NearestFilter);
  const D = new WorldData(meta, height, mb, bb, shore, textures);
  D.riverMap = river;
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
    this.cell = meta.size / (meta.n - 1); this.mcell = meta.size / (meta.mn - 1);
  }
  h(x, z) { // terrain height, bilinear (matches the GPU exactly)
    const N = this.N, u = (x + this.half) / this.cell, v = (z + this.half) / this.cell;
    if (u < 0 || v < 0 || u > N - 1 || v > N - 1) return -80;
    const i = Math.min(N - 2, u | 0), j = Math.min(N - 2, v | 0), fu = u - i, fv = v - j, H = this.H;
    const a = H[j * N + i], b = H[j * N + i + 1], c = H[(j + 1) * N + i], d = H[(j + 1) * N + i + 1];
    return (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv;
  }
  m(x, z, c) { // mask channel 0..1 (0 sand, 1 grass, 2 pebbles, 3 forest)
    const MN = this.MN, u = (x + this.half) / this.mcell, v = (z + this.half) / this.mcell;
    if (u < 0 || v < 0 || u > MN - 1 || v > MN - 1) return 0;
    const i = Math.min(MN - 2, u | 0), j = Math.min(MN - 2, v | 0), fu = u - i, fv = v - j, A = this.mask;
    const g = (ii, jj) => A[(jj * MN + ii) * 4 + c];
    return ((g(i, j) * (1 - fu) + g(i + 1, j) * fu) * (1 - fv) + (g(i, j + 1) * (1 - fu) + g(i + 1, j + 1) * fu) * fv) / 255;
  }
  b(x, z, c) { // bake channel (0 ao, 1 sun shadow, 2 stream wetness)
    const MN = this.MN, i = Math.round((x + this.half) / this.mcell), j = Math.round((z + this.half) / this.mcell);
    if (i < 0 || j < 0 || i >= MN || j >= MN) return c === 1 ? 1 : 0;
    return this.bake[(j * MN + i) * 4 + c] / 255;
  }
  river(x, z) { // 0..1, see riverField
    const MN = this.MN, u = (x + this.half) / this.mcell, v = (z + this.half) / this.mcell;
    if (u < 0 || v < 0 || u > MN - 1 || v > MN - 1 || !this.riverMap) return 0;
    const i = Math.min(MN - 2, u | 0), j = Math.min(MN - 2, v | 0), fu = u - i, fv = v - j, S = this.riverMap;
    return (S[j * MN + i] * (1 - fu) + S[j * MN + i + 1] * fu) * (1 - fv) + (S[(j + 1) * MN + i] * (1 - fu) + S[(j + 1) * MN + i + 1] * fu) * fv;
  }
  sd(x, z) { // signed distance to the shoreline in metres (+ out to sea)
    const MN = this.MN, u = (x + this.half) / this.mcell, v = (z + this.half) / this.mcell;
    if (u < 0 || v < 0 || u > MN - 1 || v > MN - 1) return 400;
    const i = Math.min(MN - 2, u | 0), j = Math.min(MN - 2, v | 0), fu = u - i, fv = v - j, S = this.shore;
    return (S[j * MN + i] * (1 - fu) + S[j * MN + i + 1] * fu) * (1 - fv) + (S[(j + 1) * MN + i] * (1 - fu) + S[(j + 1) * MN + i + 1] * fu) * fv;
  }
}
