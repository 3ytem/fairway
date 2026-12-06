// Vaelhaven from above, from the edge, in the square, in a street. node tools/city.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 1000, height: 620 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://localhost:5173/?scale=1&hour=' + (process.env.HOUR || 16) + '&fresh', { waitUntil: 'load', timeout: 180000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 240000 });
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
const W = (ms) => new Promise((r) => setTimeout(r, ms));
for (const [i, [dx, dz, yaw, pitch, dist]] of [[0, 0, 0.6, 0.9, 140], [0, 60, 0.3, 0.12, 60], [0, 6, 2.2, 0.08, 7], [22, 0, 1.4, 0.1, 6]].entries()) {
  await p.evaluate(([dx, dz, y, pi, d]) => { const f = window.__fw, z = f.world.meta.zones.village; f.ctl.spawn(z[0] + dx, z[1] + dz, f.world, 0); f.cam.focus.copy(f.ctl.pos); f.cam.yaw = y; f.cam.pitch = pi; f.cam.distT = f.cam.dist = d; f.cam.idleT = -1e9; }, [dx, dz, yaw, pitch, dist]);
  await W(2600); await p.screenshot({ path: `tools/out/city_${tag}_${i}.png` });
}
console.log(errs.slice(0, 4).join('\n') || 'no errors');
await b.close();
