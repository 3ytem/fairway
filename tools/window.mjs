// close looks at the town's windows (the room drawn behind the frosted glass): node tools/window.mjs [tag] [hour]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a', hour = process.argv[3] || '16';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 400)); });
await p.goto(`http://localhost:5173/?scale=1&hour=${hour}&fresh`, { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw; f.world.worms && (f.world.worms.paused = true); f.world.scorpions && (f.world.scorpions.paused = true); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
for (const [name, dx, dz, yawOff, pitch, dist] of [['Town_Tavern', -3.6, 2.6, 0.35, -0.05, 2.2], ['Town_Tavern', 1.0, 3.2, -0.5, -0.35, 3.0], ['Town_House', 1.5, 2.8, 0.25, -0.3, 2.5]]) {
  await p.evaluate(([name, dx, dz, yawOff, pitch, dist]) => { const f = window.__fw, h = f.world.town.houses.find((h) => h.name === name); const x = h.x + dx * h.cos + (h.S.half[1] + dz) * h.sin, z = h.z - dx * h.sin + (h.S.half[1] + dz) * h.cos; f.ctl.spawn(x, z, f.world, h.yaw + Math.PI); f.cam.yaw = h.yaw + yawOff; f.cam.pitch = pitch; f.cam.distT = f.cam.dist = dist; f.cam.focus.copy(f.ctl.pos); }, [name, dx, dz, yawOff, pitch, dist]);
  await wait(1500); await p.screenshot({ path: `tools/out/window_${tag}_${n++}.png` });
}
console.log(errs.slice(0, 4).join('\n') || 'no errors');
await b.close();
