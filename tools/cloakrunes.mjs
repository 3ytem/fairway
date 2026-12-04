// The runes stitched into each cloak, full length from the back, side and front: node tools/cloakrunes.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 700, height: 800 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await p.goto('http://localhost:5173/?scale=1&hour=' + (process.env.HOUR || 14) + '&fresh', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
const W = (ms) => new Promise((r) => setTimeout(r, ms));
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw; f.world.flora.group.visible = false; f.ctl.spawn(0, -80, f.world, 0); f.cam.focus.copy(f.ctl.pos); });
for (const cloak of (process.env.CLOAKS || 'cloak,grand,mantle,capelet').split(',')) {
  await p.evaluate((c) => { const f = window.__fw, R = f.hero.runes; R.sewn = {}; f.hero.setCloak(c); const sl = { cloak: ['back', 'left', 'right'], grand: ['back', 'left', 'right'] }[c] || ['left', 'right']; const rs = ['wind', 'swift', 'ember']; sl.forEach((s, i) => R.sew(s, rs[i])); }, cloak);
  for (const [name, a] of [['back', Math.PI], ['side', Math.PI / 2], ['front', 0]]) {
    await p.evaluate((a) => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + a; f.cam.pitch = 0.02; f.cam.distT = f.cam.dist = 2.6; f.cam.idleT = -1e9; }, a);
    await W(900); await p.screenshot({ path: `tools/out/cr_${tag}_${cloak}_${name}.png` });
  }
}
console.log(errs.slice(0, 4).join('\n') || 'no errors');
await b.close();
