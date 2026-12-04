// The tailor's colours: the panel, then cloaks made up with each pattern, seen from behind: node tools/wardrobe.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 640 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await p.goto('http://localhost:5173/?scale=1&hour=14&fresh', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
const W = (ms) => new Promise((r) => setTimeout(r, ms));
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); localStorage.setItem('fairway.threads', '60'); const f = window.__fw; f.world.flora.group.visible = false; f.ctl.spawn(0, -80, f.world, 0); f.cam.focus.copy(f.ctl.pos); f.hero.setCloak('cloak'); f.hero.runes.sewn = {}; f.hero.runes.refresh(); });
// the panel
await p.evaluate(() => { const f = window.__fw; f.world.tailor = null; const t = document.querySelector('.tl'); t.classList.add('on'); });
await p.evaluate(() => { document.querySelectorAll('.tl-tabs span[data-m]')[1].click(); }); await W(500);
await p.screenshot({ path: `tools/out/ward_${tag}_panel.png` });
await p.evaluate(() => document.querySelector('.tl').classList.remove('on'));
let n = 0;
for (const [cloak, color, pat, pc, trim] of [['cloak', 'crimson', 'chevrons', 'gold', 'gold'], ['cloak', 'indigo', 'stars', 'sand', 'gold'], ['grand', 'bone', 'sunburst', 'gold', 'crimson'], ['grand', 'midnight', 'glyphs', 'sky', 'sky'], ['cloak', 'forest', 'scales', 'saffron', 'saffron'], ['mantle', 'ochre', 'diamonds', 'midnight', 'midnight']]) {
  await p.evaluate(([cloak, color, pat, pc, trim]) => { const f = window.__fw, Wd = f.hero.wardrobe; f.hero.setCloak(cloak); Wd.unlock(pat); Wd.set(cloak, 'color', color); Wd.set(cloak, 'pattern', pat); Wd.set(cloak, 'patCol', pc); Wd.set(cloak, 'trim', trim); f.cam.yaw = f.ctl.yaw + Math.PI * 0.85; f.cam.pitch = 0.05; f.cam.distT = f.cam.dist = 2.5; f.cam.idleT = -1e9; }, [cloak, color, pat, pc, trim]);
  await W(900); await p.screenshot({ path: `tools/out/ward_${tag}_${n++}.png` });
}
console.log('threads left', await p.evaluate(() => window.__fw.hero.wardrobe.threads()));
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
