// the weapon rack, carrying, drawing and striking: node tools/weapons.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 1000, height: 560 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warn' && /weapons/.test(m.text()))) errs.push(m.text().slice(0, 300)); });
await p.goto('http://localhost:5173/?scale=1&hour=11&fresh', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); localStorage.removeItem('fairway.weapon'); const f = window.__fw; f.world.scorpions && (f.world.scorpions.paused = true); f.hero.setCloak('cloak'); f.ctl.spawn(-18, -27, f.world, Math.PI); f.cam.yaw = 0; f.cam.pitch = 0.15; f.cam.distT = f.cam.dist = 4; f.cam.focus.copy(f.ctl.pos); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const shot = async (l) => { await p.screenshot({ path: `tools/out/weapons_${tag}_${n++}.png` }); console.log(n - 1, l); };
const cam = (yawOff, pitch, dist) => p.evaluate(([a, pi, d]) => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + a; f.cam.pitch = pi; f.cam.distT = f.cam.dist = d; }, [yawOff, pitch, dist]);
await wait(1500); await shot('the rack');
for (const [name, k] of [['Sword_Wayfarer', 0], ['Staff_Sun', 4]]) {
  if (!(await p.evaluate(() => !!window.__fw.weapons))) { console.log(errs.join('\n')); process.exit(1); }
  await p.evaluate((name) => { const f = window.__fw; f.weapons.take(name); }, name);
  await cam(-2.2, 0.1, 2.6); await wait(800); await shot(name + ' carried');
  await p.evaluate(() => window.__fw.weapons.toggleDraw()); await cam(-1.3, 0.1, 2.8); await wait(700); await shot(name + ' drawn');
  for (let c = 0; c < 3; c++) { await p.evaluate(() => window.__fw.weapons.attack()); await wait(c === 0 ? 260 : 120); await shot(name + ' strike ' + c); await wait(520); }
  await p.evaluate(() => window.__fw.weapons.toggleDraw()); await wait(400);
}
console.log(errs.slice(0, 4).join('\n') || 'no errors');
await b.close();
