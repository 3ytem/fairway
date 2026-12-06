// Combat: a scorpion comes, tells its blow (ember glow, claws rearing), the traveler dashes through it, turns and
// cuts (soft lock, the step closes the gap), the struck scorpion flashes and recoils; a few blows and it bursts.
// node tools/combat.mjs [tag] [hour]
import puppeteer from 'puppeteer-core';
const TAG = process.argv[2] || 'combat', HOUR = +(process.argv[3] || 15);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 300000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 1000, height: 620 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(`http://localhost:5173/?fresh&scale=1&hour=${HOUR}`, { waitUntil: 'load', timeout: 180000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 300000 });
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
const W = (ms) => new Promise((r) => setTimeout(r, ms));
await p.evaluate(() => {
  const f = window.__fw, n = f.world.meta2?.nests?.[0] || f.world.meta.nests?.[0] || f.world.meta.zones.dunes;
  f.ctl.spawn(n[0] + 25, n[1] + 25, f.world, 0); f.cam.focus.copy(f.ctl.pos);
  if (f.weapons.held !== 'Sword_Moon') f.weapons.take('Sword_Moon');
  f.weapons.drawn = true; f.weapons.place?.();
  f.world.scorpions.bring(f.ctl.pos);
  f.life && (f.life.hp = 999);
});
const st = () => p.evaluate(() => { const f = window.__fw, P = f.ctl.pos; let best = null, bd = 1e9; for (const s of f.world.scorpions.list) { const d = Math.hypot(s.pos.x - P.x, s.pos.z - P.z); if (d < bd) { bd = d; best = s; } } return { d: +bd.toFixed(1), mode: best.mode, atk: best.atk, tell: +(best.tell || 0).toFixed(2), hp: best.hp }; });
const shot = async (n) => { await p.screenshot({ path: `tools/out/${TAG}_${n}.png` }); console.log(n, JSON.stringify(await st())); };
const view = () => p.evaluate(() => { const f = window.__fw, P = f.ctl.pos; let best = null, bd = 1e9; for (const s of f.world.scorpions.list) { const d = Math.hypot(s.pos.x - P.x, s.pos.z - P.z); if (d < bd) { bd = d; best = s; } } const a = Math.atan2(best.pos.x - P.x, best.pos.z - P.z); f.cam.yaw = a + Math.PI + 0.5; f.cam.pitch = 0.18; f.cam.distT = f.cam.dist = 6; f.cam.idleT = -1e9; });
// wait for it to come and start a blow
for (let i = 0; i < 60; i++) { await view(); const s = await st(); if (s.mode === 'attack' && s.tell > 0.4) break; await W(100); }
await shot('0_tell');
await p.keyboard.down('KeyA'); await p.keyboard.press('KeyQ'); await W(160); await p.keyboard.up('KeyA'); await view(); await shot('1_dodge');
await W(300);
for (let i = 0; i < 3; i++) { await p.evaluate(() => window.__fw.weapons.attack()); await W(230); await view(); await shot(`2_cut${i}`); await W(200); }
for (let i = 0; i < 8; i++) { await p.evaluate(() => window.__fw.weapons.attack()); await W(420); const s = await st(); if (s.mode === 'dead') { await view(); await shot('3_dead'); break; } }
await W(300); await view(); await shot('4_after');
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
