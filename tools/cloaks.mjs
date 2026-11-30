// each cloak from behind and the side, and mid-climb: node tools/cloaks.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 720, height: 720 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errs.push(m.text()); });
await p.goto('http://localhost:5173/?scale=1&hour=11', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const cloaks = await p.evaluate(() => window.__fw.hero.cloaks);
console.log(cloaks);
// the stands
await p.evaluate(() => { const f = window.__fw, z = f.world.meta.zones.cloaks; f.ctl.spawn(z[0], z[1] + 6, f.world, Math.PI); f.cam.yaw = 0; f.cam.pitch = 0.15; f.cam.distT = f.cam.dist = 5; f.cam.focus.copy(f.ctl.pos); });
await wait(1500); await p.screenshot({ path: `tools/out/cloak_${tag}_${n++}.png` });
await p.evaluate(() => window.__fw.hero.setDye('indigo', 'grand'));
for (const c of cloaks) {
  for (const [yo, run] of [[0.3, false], [1.6, true]]) {
    await p.evaluate(([c, yo]) => { const f = window.__fw; f.hero.setCloak(c); f.ctl.spawn(20, 30, f.world, 0); f.cam.yaw = Math.PI + yo; f.cam.pitch = 0.1; f.cam.distT = f.cam.dist = 3.2; f.cam.focus.copy(f.ctl.pos); }, [c, yo]);
    if (run) { await p.keyboard.down('KeyW'); await p.keyboard.down('ShiftLeft'); await wait(900); await p.evaluate(() => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + Math.PI + 1.6; }); await wait(150); }
    else await wait(900);
    await p.screenshot({ path: `tools/out/cloak_${tag}_${n++}.png` });
    if (run) { await p.keyboard.up('ShiftLeft'); await p.keyboard.up('KeyW'); }
  }
}
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
