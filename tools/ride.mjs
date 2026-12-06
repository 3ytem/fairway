// Horses and sleds: buy and mount a horse by the spawn, walk, trot, gallop (side views); sit in a sled on the
// high snow and let it run. node tools/ride.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 1000, height: 650 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' || m.text().includes('mounts')) errs.push(m.text().slice(0, 200)); });
await p.goto('http://localhost:5173/?scale=1&hour=15&fresh', { waitUntil: 'load', timeout: 120000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 240000 });
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
const W = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const shot = async (l) => { await p.screenshot({ path: `tools/out/ride_${tag}_${String(n).padStart(2, '0')}.png` }); console.log(n++, l); };
const view = (y, pi, d) => p.evaluate(([y, pi, d]) => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + y; f.cam.pitch = pi; f.cam.distT = f.cam.dist = d; f.cam.idleT = -1e9; }, [y, pi, d]);
// the horse nearest the spawn
await p.evaluate(() => { const f = window.__fw; window.__fw_life.addGold(500); const h = f.world.mounts.horses.reduce((a, c) => (c.pos.distanceTo(f.ctl.pos) < a.pos.distanceTo(f.ctl.pos) ? c : a)); f.ctl.spawn(h.pos.x + 1.4, h.pos.z, f.world, -Math.PI / 2); f.cam.focus.copy(f.ctl.pos); window.__h = h; });
await W(1500); await view(2.2, 0.15, 5); await W(800); await shot('the horse');
await p.keyboard.press('KeyF'); await W(1500);
console.log('riding', await p.evaluate(() => !!window.__fw.world.mounts.riding));
await view(1.4, 0.12, 6); await W(800); await shot('mounted');
await p.keyboard.down('KeyW'); await W(2500); await view(Math.PI / 2, 0.1, 7); await W(300); await shot('trot');
await p.keyboard.down('ShiftLeft'); await W(2500); await view(Math.PI / 2, 0.1, 8);
for (let i = 0; i < 3; i++) { await W(160); await shot('gallop ' + i); }
await p.keyboard.up('ShiftLeft'); await p.keyboard.up('KeyW'); await W(2000);
await p.keyboard.press('KeyF'); await W(1200); await view(2.4, 0.15, 5); await W(600); await shot('down again');
// a sled
const ok = await p.evaluate(() => { const f = window.__fw, s = f.world.mounts.sleds[0]; if (!s) return false; f.ctl.spawn(s.pos.x + 1.2, s.pos.z, f.world, 0); f.ctl.pos.y = f.world.groundHeight(s.pos.x + 1.2, s.pos.z); f.cam.focus.copy(f.ctl.pos); return true; });
if (ok) {
  await W(1500); await p.keyboard.press('KeyF'); await W(400);
  for (let i = 0; i < 4; i++) { await W(900); await view(2.6, 0.2, 6); await W(200); await shot('sled ' + i + ' ' + (await p.evaluate(() => window.__fw.world.mounts.speedOf(window.__fw.world.mounts.riding)?.toFixed(1)))); }
}
console.log(errs.slice(0, 6).join('\n') || 'no errors');
await b.close();
