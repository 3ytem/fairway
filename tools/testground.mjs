// tour of the test ground: node tools/testground.mjs [tag] [hour] -> tools/out/tg_<tag>_<n>.png
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a', hour = process.argv[3] || '10';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errs.push(m.text()); });
const t0 = Date.now();
await p.goto(`http://localhost:5173/?scale=1&hour=${hour}&fresh`, { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
console.log('loaded in', ((Date.now() - t0) / 1000).toFixed(1), 's');
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const views = [
  ['spawn', 0, 14, Math.PI, 0.25, 8],
  ['swatches', 0, -40, Math.PI, 0.45, 30],
  ['swatch edge', -52, -70, Math.PI, 0.6, 7],
  ['ramps', -135, -50, -Math.PI / 2, 0.35, 34],
  ['mountain', -300, -120, Math.PI, 0.15, 25],
  ['dunes', 200, 0, -Math.PI / 2, 0.2, 14],
  ['beach', 0, 395, 0, 0.25, 12],
  ['pond', -130, 170, 0, 0.3, 14],
  ['props', 60, 80, Math.PI, 0.35, 10],
  ['berth', -60, 40, 0.5, 0.2, 40],
];
let n = 0;
for (const [name, x, z, yaw, pitch, dist] of views) {
  await p.evaluate(([x, z, yaw, pitch, dist]) => { const f = window.__fw; f.ctl.spawn(x, z, f.world, yaw); f.cam.yaw = yaw + Math.PI; f.cam.pitch = pitch; f.cam.distT = f.cam.dist = dist; f.cam.focus.copy(f.ctl.pos); }, [x, z, yaw, pitch, dist]);
  await wait(1300); await p.screenshot({ path: `tools/out/tg_${tag}_${n++}.png` }); console.log(n - 1, name);
}
console.log(errs.slice(0, 6).join('\n') || 'no errors');
await b.close();
