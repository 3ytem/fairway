// wading and swimming ripples: node tools/wade.mjs [tag] -> tools/out/wade_<tag>_<n>.png
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://localhost:5173/?scale=1&hour=10', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// find shallow water (0.5 m) and deeper water (2 m) near the spawn, walking out to sea
const spots = await p.evaluate(() => {
  const f = window.__fw, w = f.world, s = f.ctl.pos.clone(), out = {};
  for (let r = 5; r < 900 && !(out.wade && out.swim); r += 3) for (let a = 0; a < 6.28; a += 0.1) {
    const x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r, d = w.seaLevel - w.groundHeight(x, z);
    if (!out.wade && d > 0.45 && d < 0.6) out.wade = [x, z, a];
    if (!out.swim && d > 2.5 && d < 4) out.swim = [x, z, a];
  }
  return out;
});
console.log(JSON.stringify(spots));
let n = 0;
for (const k of ['wade', 'swim']) {
  const [x, z] = spots[k];
  await p.evaluate(([x, z]) => { const f = window.__fw; f.ctl.spawn(x, z, f.world, 0); f.cam.yaw = Math.PI * 0.75; f.cam.pitch = 0.32; f.cam.focus.copy(f.ctl.pos); }, [x, z]);
  await wait(1500);
  await p.keyboard.down('KeyW'); await wait(2200);
  await p.screenshot({ path: `tools/out/wade_${tag}_${n++}.png` });
  await p.keyboard.up('KeyW'); await wait(900);
  await p.screenshot({ path: `tools/out/wade_${tag}_${n++}.png` });
}
console.log(errs.slice(0, 3).join('\n') || 'no errors');
await b.close();
