// The same views at different times of day -> tools/out/day_<hour>_<view>.png
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errs.push(m.text()); });
await p.goto('http://localhost:5173/?scale=1', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); window.__fw.dayNight.speed = 0; });
const hours = (process.argv[2] || '9,13,16.5,17.6,18.0,18.4,19.0,23').split(',').map(Number);
const views = [
  ['beach west', -62, 352, Math.PI * 0.5 + 0.3, 0.05, 6],     // toward the sunset
  ['beach east', -62, 352, -Math.PI * 0.5, 0.1, 6],
  ['airship', -160, 270, Math.PI * 0.85, 0.12, 9],
];
for (const h of hours) {
  for (let i = 0; i < views.length; i++) {
    const [name, x, z, yaw, pitch, d] = views[i];
    await p.evaluate(([x, z, yaw, pitch, d, h]) => { const f = window.__fw; f.dayNight.hour = h; f.ctl.spawn(x, z, f.world, 0); f.cam.yaw = yaw; f.cam.pitch = pitch; f.cam.distT = f.cam.dist = d; f.cam.focus.copy(f.ctl.pos); }, [x, z, yaw, pitch, d, h]);
    await new Promise((r) => setTimeout(r, 2200));
    await p.screenshot({ path: `tools/out/day_${h}_${i}.png` });
  }
  console.log('hour', h);
}
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
