// the meadow: node tools/grass.mjs [tag] [hour]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a', hour = process.argv[3] || '10';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(`http://localhost:5173/?scale=1&hour=${hour}`, { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
for (const [x, z, yaw, pitch, dist] of [[40, 40, 0.6, 0.12, 5], [40, 40, 2.4, 0.05, 3], [120, -150, 1.2, 0.2, 8]]) {
  await p.evaluate(([x, z, yaw, pitch, dist]) => { const f = window.__fw; f.ctl.spawn(x, z, f.world, yaw); f.cam.yaw = yaw + Math.PI; f.cam.pitch = pitch; f.cam.distT = f.cam.dist = dist; f.cam.focus.copy(f.ctl.pos); }, [x, z, yaw, pitch, dist]);
  await wait(1600); await p.screenshot({ path: `tools/out/grass_${tag}_${n++}.png` });
}
console.log(JSON.stringify(await p.evaluate(() => window.__fw.world.flora.stats())), errs.join('\n') || 'no errors');
await b.close();
