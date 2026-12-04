// The mask carver: the panel, then a range of masks close up, and the whole traveler: node tools/masks.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 1000, height: 640 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await p.goto('http://localhost:5173/?scale=1&hour=15&fresh', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
const W = (ms) => new Promise((r) => setTimeout(r, ms));
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); localStorage.removeItem('fairway.mask'); const f = window.__fw; f.world.flora.group.visible = false; f.ctl.spawn(0, -80, f.world, 0); f.cam.focus.copy(f.ctl.pos); f.dayNight.speed = 0; });
await W(1200);
await p.evaluate(() => window.__fw.carver.show()); await W(1200); await p.screenshot({ path: `tools/out/masks_${tag}_panel.png` });
const looks = [
  { shape: 'oval', eyes: 'almond', color: 'bone', marking: 'tears', paint: 'red', trim: 'gold', runes: [] },
  { shape: 'horned', eyes: 'slits', color: 'ebony', marking: 'crack', paint: 'gold', trim: 'gold', runes: ['ember', 'wind'], runeGlow: 'ember', glow: 'blood', gem: true },
  { shape: 'fox', eyes: 'crescent', color: 'ivory', marking: 'sun', paint: 'red', trim: 'none', runes: ['still'], runeGlow: 'violet', glow: 'violet', tassels: true },
  { shape: 'beak', eyes: 'round', color: 'night', marking: 'dots', paint: 'white', trim: 'silver', runes: ['deep', 'swift', 'stone'], runeGlow: 'ice', glow: 'ice' },
  { shape: 'crescent', eyes: 'one', color: 'gold', marking: 'split', paint: 'black', trim: 'silver', runes: ['warn'], runeGlow: 'blood', glow: 'gold', crown: true },
  { shape: 'heart', eyes: 'visor', color: 'jade', marking: 'spirals', paint: 'gold', trim: 'gold', runes: ['wind'], runeGlow: 'jade', glow: 'jade', crown: true, gem: true },
];
let n = 0;
for (const L of looks) { await p.evaluate((L) => { const M = window.__fw.hero.mask; for (const [k, v] of Object.entries(L)) M.p[k] = v; M.set('shape', L.shape); }, L); await W(500); await p.screenshot({ path: `tools/out/masks_${tag}_${n++}.png` }); }
await p.evaluate(() => window.__fw.carver.close()); await W(300);
await p.evaluate(() => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + Math.PI * 0.82; f.cam.pitch = 0.05; f.cam.distT = f.cam.dist = 3.0; f.cam.idleT = -1e9; });
await W(1500); await p.screenshot({ path: `tools/out/masks_${tag}_whole.png` });
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
