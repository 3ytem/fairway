// The worm swimming shallow: the ridge of sand it heaves up rolling across the dunes and under the traveler (who
// rides it), then a breach with the collars of sand round the body: node tools/worm4.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.goto('http://localhost:5173/?scale=1&hour=16&fresh', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
const W = (ms) => new Promise((r) => setTimeout(r, ms));
await p.evaluate(() => {
  document.getElementById('overlay').classList.add('hidden'); const f = window.__fw, z = f.world.meta.zones.dunes, w = f.world.worms;
  f.world.scorpions && (f.world.scorpions.paused = true);
  f.ctl.spawn(z[0], z[1], f.world, 0); f.cam.focus.copy(f.ctl.pos);
  // the worm 220 m off to the east, coming straight at the traveler, shallow, not allowed to breach
  w.summon(z[0] + 130, z[1]); w.W.cool = 999; w.W.heading = Math.PI; w.W.depth = 31;
  f.cam.yaw = -Math.PI / 2 + 0.5; f.cam.pitch = 0.22; f.cam.distT = f.cam.dist = 11; f.cam.idleT = -1e9;
});
let n = 0;
for (let i = 0; i < 14; i++) {
  await W(1000);
  const st = await p.evaluate(() => { const f = window.__fw, w = f.world.worms.W; f.cam.idleT = -1e9; return { d: Math.round(w.near), mound: w.mound.z.toFixed(2), lift: (f.world.groundHeight(f.ctl.pos.x, f.ctl.pos.z) - f.world.D.h(f.ctl.pos.x, f.ctl.pos.z)).toFixed(2), py: (f.ctl.pos.y - f.world.D.h(f.ctl.pos.x, f.ctl.pos.z)).toFixed(2), mode: w.mode }; });
  console.log(i, JSON.stringify(st));
  if (i % 2 === 0) await p.screenshot({ path: `tools/out/worm4_${tag}_${n++}.png` });
}
// then a breach, close, seen from a little way off
await p.evaluate(() => { const f = window.__fw, w = f.world.worms; w.W.cool = 999; w.breachAt(f.ctl.pos.x, f.ctl.pos.z, false); f.cam.pitch = 0.18; f.cam.distT = f.cam.dist = 14; });
for (let i = 0; i < 8; i++) { await W(1300); await p.evaluate(() => { window.__fw.cam.idleT = -1e9; }); await p.screenshot({ path: `tools/out/worm4_${tag}_${n++}.png` }); }
// from above: the craters and collars
await p.evaluate(() => { const f = window.__fw; f.cam.pitch = 1.1; f.cam.distT = f.cam.dist = 11; });
await W(800); await p.screenshot({ path: `tools/out/worm4_${tag}_${n++}.png` });
console.log(errs.slice(0, 4).join('\n') || 'no errors');
await b.close();
