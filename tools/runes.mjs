// the tailor and the runes: walk up, F, sew runes, see the sigils on the cloak, try the gifts: node tools/runes.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 1100, height: 620 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await p.goto('http://localhost:5173/?scale=1&hour=17&fresh', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); localStorage.removeItem('fairway.runes'); const f = window.__fw; f.world.scorpions && (f.world.scorpions.paused = true); f.hero.runes.sewn = {}; f.hero.setCloak('grand'); f.ctl.spawn(-26, -26, f.world, Math.PI); f.cam.yaw = 0; f.cam.pitch = 0.2; f.cam.distT = f.cam.dist = 5; f.cam.focus.copy(f.ctl.pos); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const shot = async (l) => { await p.screenshot({ path: `tools/out/runes_${tag}_${n++}.png` }); console.log(n - 1, l); };
await wait(1500); await shot('at the tailor');
await p.keyboard.press('KeyF'); await wait(2500); await shot('the tailor table');
// sew: wind on the back, swift left, ember right
for (const [rune, slot] of [['wind', 0], ['swift', 1], ['ember', 2]]) {
  await p.evaluate(([r, k]) => { document.querySelector(`.tl-rune[data-id="${r}"]`).click(); document.querySelectorAll('.tl-slot')[k].click(); }, [rune, slot]);
  await wait(300);
}
await shot('sewn');
await p.evaluate(() => document.querySelector('.tl button').click()); await wait(600);
await p.evaluate(() => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + Math.PI; f.cam.pitch = 0.1; f.cam.distT = f.cam.dist = 2.4; }); await wait(800); await shot('sigils, back');
await p.evaluate(() => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + Math.PI / 2; }); await wait(600); await shot('sigils, side');
await p.evaluate(() => { const f = window.__fw; f.cam.yaw = f.ctl.yaw - Math.PI / 2; }); await wait(600); await shot('sigils, other side');
console.log(await p.evaluate(() => JSON.stringify(window.__fw.hero.runes.mods)));
// a jump with the wind rune: how high
const h = await p.evaluate(async () => { const f = window.__fw; f.ctl.spawn(0, 20, f.world, 0); await new Promise((r) => setTimeout(r, 400)); const y0 = f.ctl.pos.y; let top = y0; const iv = setInterval(() => { top = Math.max(top, f.ctl.pos.y); }, 16); return new Promise((res) => { setTimeout(() => { clearInterval(iv); res((top - y0).toFixed(2)); }, 1300); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })); setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' })), 80); }); });
console.log('jump height', h);
console.log(errs.slice(0, 4).join('\n') || 'no errors');
await b.close();
