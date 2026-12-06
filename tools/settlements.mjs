// The regional settlements, each from a little way off (by day, and Mothcroft by night). node tools/settlements.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 1000, height: 620 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' || m.text().includes('settlements')) errs.push(m.text().slice(0, 200)); });
await p.goto('http://localhost:5173/?scale=1&hour=' + (process.env.HOUR || 16) + '&fresh', { waitUntil: 'load', timeout: 180000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 240000 });
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const names = await p.evaluate(() => window.__fw.world.settlements.list.map((s) => s.name));
console.log(names.join(', '));
for (const [i, nm] of names.entries()) {
  await p.evaluate((nm) => { const f = window.__fw, s = f.world.settlements.list.find((q) => q.name === nm); f.ctl.spawn(s.x + 30, s.z + 30, f.world, 0); f.cam.focus.copy(f.ctl.pos); f.cam.yaw = Math.PI * 0.25; f.cam.pitch = 0.32; f.cam.distT = f.cam.dist = 55; f.cam.idleT = -1e9; }, nm);
  await W(2600); await p.screenshot({ path: `tools/out/settle_${tag}_${i}.png` });
}
console.log(errs.slice(0, 6).join('\n') || 'no errors');
await b.close();
