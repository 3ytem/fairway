// Before/after screenshots: the same views from two servers. node tools/compare.mjs <portA> <portB> [tag]
// Views: spawn, hero close, dunes, beach/water, town, map (M) open.
import puppeteer from 'puppeteer-core';
const [A, B, TAG] = [process.argv[2] || '5174', process.argv[3] || '5173', process.argv[4] || 'cmp'];
const views = JSON.parse(process.env.VIEWS || 'null') || [
  ['spawn', 0, 14, 3.14, 0.08, 4.6],
  ['hero', 0, 14, 0.6, 0.05, 2.4],
  ['dunes', 285, 0, 0, 0.12, 5],
  ['beach', 0, 300, 0, 0.1, 5],
  ['map', 0, 14, 3.14, 0.08, 4.6, 'map'],
];
for (const port of (B === '-' ? [A] : [A, B])) {
  const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(`http://localhost:${port}/?fresh&scale=1&hour=15`, { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
  await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
  for (const [name, x, z, yaw, pitch, dist, act] of views) {
    await p.evaluate(([x, z, yaw, pitch, dist]) => { const f = window.__fw; f.ctl.spawn(x, z, f.world, yaw); f.cam.yaw = yaw + Math.PI; f.cam.pitch = pitch; f.cam.distT = f.cam.dist = dist; f.cam.focus.copy(f.ctl.pos); }, [x, z, yaw, pitch, dist]);
    await new Promise((r) => setTimeout(r, 2500));
    if (act === 'map') { await p.keyboard.press('KeyM'); await new Promise((r) => setTimeout(r, 4500)); }
    await p.screenshot({ path: `tools/out/${TAG}_${name}_${port}.png` });
    if (act === 'map') { await p.keyboard.press('KeyM'); await new Promise((r) => setTimeout(r, 2500)); }
  }
  console.log(port, errs.slice(0, 5).join('\n') || 'no errors');
  await b.close();
}
