// Into each kind of room (the home, the tavern, the parcel house) by its door, and a look round: node tools/interiors.mjs [tag] [hour]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a', hour = process.argv[3] || '10';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 600 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.goto(`http://localhost:5173/?scale=1&hour=${hour}&fresh`, { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
const W = (ms) => new Promise((r) => setTimeout(r, ms));
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw; f.world.scorpions && (f.world.scorpions.paused = true); f.dayNight.speed = 0; });
let n = 0;
for (const [house, label] of [['Town_House', 'home'], ['Town_Tavern', 'tavern'], ['Town_House_C', 'parcel house']]) {
  await p.evaluate((name) => { const f = window.__fw, t = f.world.town, h = t.houses.find((h) => h.name === name); const s = t.doorSpot(h); f.ctl.spawn(s.x, s.z, f.world, s.yaw); f.cam.yaw = s.yaw + Math.PI; f.cam.focus.copy(f.ctl.pos); }, house);
  await W(1200); await p.keyboard.press('KeyF'); await W(4200);
  const inside = await p.evaluate(() => window.__fw.world.town.inside?.name);
  console.log(label, '->', inside);
  for (const [dy, pi, d] of [[0, 0.22, 3.2], [2.6, 0.18, 3.2], [-2.2, 0.3, 3.0]]) {
    await p.evaluate(([dy, pi, d]) => { const f = window.__fw; f.cam.yaw += dy; f.cam.pitch = pi; f.cam.distT = f.cam.dist = d; f.cam.idleT = -1e9; }, [dy, pi, d]);
    await W(900); await p.screenshot({ path: `tools/out/int_${tag}_${n++}.png` });
  }
  await p.evaluate(() => { const f = window.__fw, r = f.world.town.inside; if (!r) return; const e = r.R.exit; f.ctl.pos.set(r.x + e[0], r.y, r.z + e[2] - 0.5); f.cam.focus.copy(f.ctl.pos); });
  await W(400); await p.keyboard.press('KeyF'); await W(3500);
}
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
