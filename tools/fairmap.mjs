// The painted map in the game: spawn, then views over each island. node tools/fairmap.mjs [tag]
import puppeteer from 'puppeteer-core';
const TAG = process.argv[2] || 'fairmap';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 1100, height: 700 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); });
await p.goto('http://localhost:5173/?fresh&scale=1&hour=15', { waitUntil: 'load', timeout: 120000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 240000 });
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
const W = (ms) => new Promise((r) => setTimeout(r, ms));
await W(2500);
await p.screenshot({ path: `tools/out/${TAG}_spawn.png` });
const z = await p.evaluate(() => window.__fw.world.meta.zones);
for (const [name, yaw, dist, pitch] of [['spawn', 2.6, 260, 0.18], ['north', 0.3, 420, 0.22], ['floating', 0.8, 380, 0.12], ['desert', 2.4, 300, 0.22], ['forest', 1.0, 200, 0.3], ['village', 0.3, 60, 0.25]]) {
  const at = z[name]; if (!at) continue;
  await p.evaluate(([x, zz, y, d, pi]) => { const f = window.__fw; f.ctl.spawn(x, zz, f.world, 0); f.cam.focus.copy(f.ctl.pos); f.cam.yaw = y; f.cam.pitch = pi; f.cam.distT = f.cam.dist = d; f.cam.idleT = -1e9; }, [at[0], at[1], yaw, dist, pitch]);
  await W(2500);
  await p.screenshot({ path: `tools/out/${TAG}_${name}.png` });
}
console.log(errs.slice(0, 10).join('\n') || 'no errors');
await b.close();
