// Parcels: take one at a waystone, carry it (the beacon over its waystone), drop it, pick it up, deliver it:
// node tools/delivery.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 600 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.goto('http://localhost:5173/?scale=1&hour=16.5&fresh', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
const W = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const shot = async (l) => { await p.screenshot({ path: `tools/out/delivery_${tag}_${n++}.png` }); console.log(n - 1, l); };
const cam = (a, pi, d) => p.evaluate(([a, pi, d]) => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + a; f.cam.pitch = pi; f.cam.distT = f.cam.dist = d; f.cam.idleT = -1e9; }, [a, pi, d]);
console.log(await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw, D = f.delivery; f.world.scorpions && (f.world.scorpions.paused = true);
  return D.posts.map((P) => `${P.key} (${P.x.toFixed(0)}, ${P.z.toFixed(0)})`).join(', '); }));
// at the first waystone
await p.evaluate(() => { const f = window.__fw, P = f.delivery.posts[0]; f.ctl.spawn(P.front.x, P.front.z, f.world, Math.atan2(P.x - P.front.x, P.z - P.front.z)); f.cam.focus.copy(f.ctl.pos); });
await cam(Math.PI * 0.8, 0.12, 4.5); await W(1500); await shot('a waystone');
const dest = await p.evaluate(() => { const f = window.__fw, D = f.delivery; return D.take(D.posts[0]).key; });
console.log('parcel for', dest);
await cam(Math.PI * 0.75, 0.1, 3.0); await W(1000); await shot('carrying');
// walk off a way and look for the beacon
await p.evaluate(() => { const f = window.__fw, D = f.delivery, P = D.posts[D.carrying.userData.dest]; const dx = P.x - f.ctl.pos.x, dz = P.z - f.ctl.pos.z; f.ctl.yaw = Math.atan2(dx, dz); });
await cam(Math.PI, 0.02, 4.5); await W(1500); await shot('the beacon ahead');
await p.evaluate(() => { const f = window.__fw; f.delivery.drop(f.ctl); }); await W(1500); await cam(Math.PI * 0.7, 0.25, 4); await W(500); await shot('dropped');
await p.evaluate(() => window.__fw.delivery.pickUp());
// at the destination
await p.evaluate(() => { const f = window.__fw, D = f.delivery, P = D.posts[D.carrying.userData.dest]; f.ctl.spawn(P.front.x, P.front.z, f.world, Math.atan2(P.x - P.front.x, P.z - P.front.z)); f.cam.focus.copy(f.ctl.pos); });
await cam(Math.PI * 0.8, 0.12, 5); await W(1500);
console.log(await p.evaluate(() => { const f = window.__fw, D = f.delivery; const r = D.near(f.ctl.pos); if (r?.kind === 'give') { D.give(r.post); return 'delivered, count ' + D.count; } return 'not offered: ' + JSON.stringify(r?.kind); }));
await W(350); await shot('delivered');
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
