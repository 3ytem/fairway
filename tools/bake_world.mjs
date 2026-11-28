// Bakes the island once (node tools/bake_world.mjs) into compact files the game streams in.
import { generate, SIZE, N, MN, CELL, SUN_DIR } from '../src/world/gen.js';
import zlib from 'zlib'; import fs from 'fs';
const t0 = Date.now();
const g = generate(7, (p, m) => process.stdout.write(`\r${(p * 100).toFixed(0)}% ${m}          `));
console.log('\ngenerated in', Date.now() - t0, 'ms');
const out = 'public/world/';
const gz = (name, buf) => { const z = zlib.gzipSync(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength), { level: 9 }); fs.writeFileSync(out + name, z); console.log(name, (z.length / 1e6).toFixed(2), 'MB'); };
// height: uint16, centimetres above -100 m
const hq = new Uint16Array(N * N);
for (let k = 0; k < N * N; k++) hq[k] = Math.max(0, Math.min(65535, Math.round((g.height[k] + 100) * 100)));
gz('height.bin.gz', hq);
gz('mask.bin.gz', g.mask);
gz('bake.bin.gz', g.bake);
const sq = new Int16Array(MN * MN);
for (let k = 0; k < MN * MN; k++) sq[k] = Math.max(-32767, Math.min(32767, Math.round(g.shore[k] * 10)));
gz('shore.bin.gz', sq);
const r = (a) => Array.from(a, (v) => Math.round(v * 100) / 100);
fs.writeFileSync(out + 'meta.json', JSON.stringify({
  size: SIZE, n: N, mn: MN, cell: CELL, sun: SUN_DIR, spawn: g.spawn, pool: g.pool, waterfalls: g.waterfalls,
  streams: g.streams.map((s) => ({ width: s.width, pts: s.pts.map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]), surf: r(s.surf) })),
  trees: r(g.trees), bushes: r(g.bushes), rocks: r(g.rocks), stacks: r(g.stacks),
}));
console.log('meta.json', (fs.statSync(out + 'meta.json').size / 1e6).toFixed(2), 'MB');
