// Water from many angles -> tools/out/angles_<i>.png
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errs.push(m.text()); });
await p.goto('http://localhost:5173/?scale=1', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
const shots = [
  ['beach, looking out to sea', -62, 352, Math.PI * 1.1, 0.1, 5],
  ['swimming in deep water', -400, 1300, Math.PI * 1.25, 0.04, 5],
  ['swimming, looking up at the sky', -400, 1300, Math.PI * 0.4, -0.45, 5],
  ['swimming, looking straight down', -400, 1300, Math.PI * 0.4, 1.2, 6],
  ['into the sun', -400, 1300, Math.atan2(0.8, -0.52) , 0.1, 6],
  ['away from the sun', -400, 1300, Math.atan2(-0.8, 0.52), 0.1, 6],
  ['cliff top above the bay', 620, 440, Math.PI * 1.55, 0.35, 8],
  ['wading the shallows', -40, 362, Math.PI * 0.55, 0.3, 5],
];
for (let i = 0; i < shots.length; i++) {
  const [name, x, z, yaw, pitch, d] = shots[i];
  await p.evaluate(([x, z, yaw, pitch, d]) => { const f = window.__fw; f.ctl.spawn(x, z, f.world, 0); f.cam.yaw = yaw; f.cam.pitch = pitch; f.cam.distT = d; f.cam.dist = d; f.cam.focus.copy(f.ctl.pos); }, [x, z, yaw, pitch, d]);
  await new Promise((r) => setTimeout(r, 2600));
  await p.screenshot({ path: `tools/out/angles_${i}.png` });
  console.log(i, name);
}
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
