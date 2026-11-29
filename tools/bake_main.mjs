// Bakes the mainland (src/world/gen2.js) into public/world/main/*.fwz + main.json, and a shaded preview.
import { generateMainland, M2 } from '../src/world/gen2.js';
import zlib from 'zlib'; import fs from 'fs';
const t0 = Date.now();
const g = generateMainland(31, (p, m) => process.stdout.write(`\r${(p * 100).toFixed(0)}% ${m}          `));
console.log('\ngenerated in', Date.now() - t0, 'ms');
const out = 'public/world/main/'; fs.mkdirSync(out, { recursive: true });
const gz = (name, buf) => { const z = zlib.gzipSync(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength), { level: 9 }); fs.writeFileSync(out + name, z); console.log(name, (z.length / 1e6).toFixed(2), 'MB'); };
const N = g.n, MN = g.mn;
// height: uint16, 5 cm steps above -200 m (covers to ~3 km)
const hq = new Uint16Array(N * N);
let hmax = -1e9; for (let k = 0; k < N * N; k++) { hq[k] = Math.max(0, Math.min(65535, Math.round((g.height[k] + 200) * 20))); hmax = Math.max(hmax, g.height[k]); }
gz('height.fwz', hq); gz('mask.fwz', g.mask); gz('bake.fwz', g.bake);
const sq = new Int16Array(MN * MN);
for (let k = 0; k < MN * MN; k++) sq[k] = Math.max(-32767, Math.min(32767, Math.round(g.shore[k] * 10)));
gz('shore.fwz', sq);
fs.writeFileSync(out + 'main.json', JSON.stringify({ cx: g.cx, cz: g.cz, size: g.size, n: N, mn: MN, hScale: 20, hOff: 200, wormGrounds: g.wormGrounds, nests: g.nests, floaters: g.floaters }));
console.log('max height', hmax.toFixed(0), 'worm grounds', g.wormGrounds.length, 'nests', g.nests.length, 'floaters', g.floaters.length);
// preview: hillshade tinted by mask, 1024 px
const P = 1024, img = Buffer.alloc(P * P * 3);
for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) {
  const u = i * (N - 1) / (P - 1), v = j * (N - 1) / (P - 1); const k = (v | 0) * N + (u | 0);
  const h = g.height[k], hx = g.height[Math.min(k + 2, N * N - 1)] - g.height[Math.max(k - 2, 0)], hz = g.height[Math.min(k + 2 * N, N * N - 1)] - g.height[Math.max(k - 2 * N, 0)];
  const nx = -hx / (4 * g.size / N), nz = -hz / (4 * g.size / N), l = Math.hypot(nx, 1, nz);
  const sh = Math.max(0.15, (nx * -0.6 + 1 * 0.55 + nz * 0.4) / l);
  const m = ((j * (MN - 1) / (P - 1) | 0) * MN + (i * (MN - 1) / (P - 1) | 0)) * 4;
  let c = h < 0 ? [40, 80, 110] : [120, 120, 110];
  if (h >= 0) { const s = g.mask[m] / 255, gr = g.mask[m + 1] / 255, pb = g.mask[m + 2] / 255, fo = g.mask[m + 3] / 255;
    c = [120 + 110 * s - 40 * gr - 40 * fo + 60 * pb, 115 + 80 * s + 20 * gr - 20 * fo + 60 * pb, 105 + 30 * s - 50 * gr - 40 * fo + 60 * pb];
    if (h > 560) c = [235, 238, 245]; }
  for (let q = 0; q < 3; q++) img[(j * P + i) * 3 + q] = Math.max(0, Math.min(255, c[q] * (h < 0 ? 1 : sh)));
}
for (const [x, z] of g.wormGrounds) { const i = ((x - g.cx + g.size / 2) / g.size * P) | 0, j = ((z - g.cz + g.size / 2) / g.size * P) | 0; for (let d = -6; d <= 6; d++) for (const [a, b] of [[i + d, j], [i, j + d]]) if (a >= 0 && b >= 0 && a < P && b < P) img.set([255, 40, 30], (b * P + a) * 3); }
for (const [x, , z, r] of g.floaters) { const i = ((x - g.cx + g.size / 2) / g.size * P) | 0, j = ((z - g.cz + g.size / 2) / g.size * P) | 0, rr = r / g.size * P; for (let a = 0; a < 64; a++) { const px = (i + Math.cos(a / 64 * 6.283) * rr) | 0, py = (j + Math.sin(a / 64 * 6.283) * rr) | 0; if (px >= 0 && py >= 0 && px < P && py < P) img.set([60, 255, 120], (py * P + px) * 3); } }
fs.writeFileSync('tools/out/main_preview.rgb', img);
