// a breach beside the traveler, seen from off to the side: node tools/worm2.mjs [tag] [hour]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a', hour = process.argv[3] || '16';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(`http://localhost:5173/?scale=1&hour=${hour}`, { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw, z = f.world.meta.zones.dunes; f.world.scorpions.paused = true; f.ctl.spawn(z[0], z[1], f.world, 0); f.cam.focus.copy(f.ctl.pos); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(1000);
await p.evaluate(() => { const f = window.__fw; f.world.worms.breachAt(f.ctl.pos.x, f.ctl.pos.z, false); f.cam.distT = f.cam.dist = 11; f.cam.pitch = 0.05; });
let n = 0;
for (let i = 0; i < 12; i++) {
  await wait(600);
  await p.evaluate(() => { const f = window.__fw, W = f.world.worms.W; const dx = W.pos.x - f.ctl.pos.x, dz = W.pos.z - f.ctl.pos.z; f.cam.yaw = Math.atan2(-dx, -dz) + 0.3; f.cam.pitch = -0.3; f.cam.distT = f.cam.dist = 9; });
  await p.screenshot({ path: `tools/out/worm2_${tag}_${n++}.png` });
}
console.log(errs.slice(0, 3).join('\n') || 'no errors');
await b.close();
