// The swords: each new blade drawn, the chain of blows ending in the spin, a charged thrust, a plunge from a jump,
// against a scorpion: node tools/swords.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 600 });
const errs = []; p.on('pageerror', (e) => errs.push(e.stack || e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.goto('http://localhost:5173/?scale=1&hour=15&fresh', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
const W = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const shot = async (l) => { await p.screenshot({ path: `tools/out/swords_${tag}_${n++}.png` }); console.log(n - 1, l); };
const cam = (a, pi, d) => p.evaluate(([a, pi, d]) => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + a; f.cam.pitch = pi; f.cam.distT = f.cam.dist = d; f.cam.idleT = -1e9; }, [a, pi, d]);
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); });
for (const name of (process.env.SWORDS || 'Sword_Moon,Sword_Ember,Sword_Glass').split(',')) {
  await p.evaluate((name) => { const f = window.__fw, z = f.world.meta.zones.dunes; f.ctl.spawn(z[0] - 60, z[1], f.world, Math.PI / 2); f.cam.focus.copy(f.ctl.pos); if (f.weapons.held !== name) f.weapons.take(name); if (!f.weapons.drawn) f.weapons.toggleDraw(); f.world.scorpions.bring(f.ctl.pos); const s = f.world.scorpions.list.reduce((a, b) => (a.pos.distanceToSquared(f.ctl.pos) < b.pos.distanceToSquared(f.ctl.pos) ? a : b)); s.pos.set(f.ctl.pos.x + 2.2, s.pos.y, f.ctl.pos.z); s.mode = 'wander'; s.hp = 99; }, name);
  await cam(Math.PI * 0.62, 0.12, 4.2); await W(900); await shot(name + ' in guard');
  for (let i = 0; i < 4; i++) { await p.evaluate(() => window.__fw.weapons.attack()); await W(i === 3 ? 330 : 260); await shot(name + (i === 3 ? ' the spin' : ' blow ' + i)); await W(i === 3 ? 600 : 300); }
  await W(500);
  await p.evaluate(() => { const W = window.__fw.weapons; W.charge = 0.3; }); await W(250); await shot(name + ' charging');
  await p.evaluate(() => { const W = window.__fw.weapons; W.charge = 0.7; W.hold(false, 0.016); }); await W(220); await shot(name + ' the thrust');
  await W(900);
  await p.evaluate(() => { const f = window.__fw; f.ctl.vel.y = 9; f.ctl.grounded = false; }); await W(380);
  await p.evaluate(() => window.__fw.weapons.attack()); await W(250); await shot(name + ' plunging'); await W(400); await shot(name + ' plunge lands');
  await W(1200);
}
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
