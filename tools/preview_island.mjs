// Renders a shaded relief map of the generated island: node tools/preview_island.mjs
import { generate, N, MN, SIZE, HALF, SUN_DIR } from '../src/world/gen.js';
import zlib from 'zlib'; import fs from 'fs';
const t0 = Date.now();
const g = generate(7, (p, m) => {});
console.log('generated in', Date.now() - t0, 'ms; trees', g.trees.length / 6, 'bushes', g.bushes.length / 6, 'rocks', g.rocks.length / 6, 'stacks', g.stacks.length / 6);
console.log('spawn', g.spawn.map((v) => v.toFixed(1)).join(','), 'pool', JSON.stringify(g.pool), 'falls', JSON.stringify(g.waterfalls.map((w) => [w.name, w.top.map(Math.round), w.bottom.map(Math.round)])));
const R = 1024, img = Buffer.alloc(R * R * 3);
const C = SIZE / (N - 1);
const H = (i, j) => g.height[Math.min(N - 1, j) * N + Math.min(N - 1, i)];
for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) {
  const i = Math.floor((x / R) * N), j = Math.floor((y / R) * N);
  const h = H(i, j);
  const dx = (H(i + 2, j) - H(Math.max(0, i - 2), j)) / (4 * C), dz = (H(i, j + 2) - H(i, Math.max(0, j - 2))) / (4 * C);
  const nl = Math.hypot(-dx, 1, -dz); const nx = -dx / nl, ny = 1 / nl, nz = -dz / nl;
  let lit = Math.max(0, nx * SUN_DIR[0] + ny * SUN_DIR[1] + nz * SUN_DIR[2]);
  const mi = Math.floor((x / R) * MN), mj = Math.floor((y / R) * MN), mo = (mj * MN + mi) * 4;
  const sh = g.bake[mo + 1] / 255, ao = g.bake[mo] / 255;
  lit = lit * (0.25 + 0.75 * sh) * 1.2 + 0.25 * ao;
  let c;
  if (h < 0) { const d = Math.min(1, -h / 30); c = [40 + 60 * (1 - d), 90 + 70 * (1 - d), 120 + 50 * (1 - d)]; lit = 0.8 + 0.2 * lit; }
  else {
    const s = g.mask[mo] / 255, gr = g.mask[mo + 1] / 255, pb = g.mask[mo + 2] / 255, fo = g.mask[mo + 3] / 255;
    c = [200, 185, 150].map((v, k) => v * s + [70, 110, 50][k] * gr * (1 - fo) + [40, 70, 35][k] * fo + [120, 115, 105][k] * pb + [130, 120, 110][k] * Math.max(0, 1 - s - gr - pb));
    if (g.bake[mo + 2] > 120) c = [60, 120, 150];
  }
  const o = (y * R + x) * 3;
  img[o] = Math.min(255, c[0] * lit); img[o + 1] = Math.min(255, c[1] * lit); img[o + 2] = Math.min(255, c[2] * lit);
}
const mark = (wx, wz, col) => { const x = Math.round(((wx + HALF) / SIZE) * R), y = Math.round(((wz + HALF) / SIZE) * R); for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { const o = ((y + a) * R + x + b) * 3; if (o >= 0 && o < img.length) { img[o] = col[0]; img[o + 1] = col[1]; img[o + 2] = col[2]; } } };
mark(g.spawn[0], g.spawn[2], [255, 0, 0]);
for (const w of g.waterfalls) { mark(w.top[0], w.top[2], [0, 255, 255]); }
// PNG encode
const raw = Buffer.alloc((R * 3 + 1) * R);
for (let y = 0; y < R; y++) { raw[y * (R * 3 + 1)] = 0; img.copy(raw, y * (R * 3 + 1) + 1, y * R * 3, (y + 1) * R * 3); }
const crc = (b) => { let c, crcT = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; } let x = 0xffffffff; for (const v of b) x = crcT[(x ^ v) & 255] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(R, 0); ihdr.writeUInt32BE(R, 4); ihdr[8] = 8; ihdr[9] = 2;
fs.writeFileSync('tools/out/island.png', Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log('wrote tools/out/island.png');
