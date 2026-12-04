// Magic: cast each form with each element (or a list) and photograph it: node tools/magic.mjs [tag]
//   SPELLS='bolt:fire:split,call:storm:chain' to choose; VIEW=side|behind
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 300000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 1100, height: 620 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await p.goto('http://localhost:5173/?scale=1&hour=' + (process.env.HOUR || 15.5) + '&fresh', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const spells = (process.env.SPELLS || 'bolt:fire:split,bolt:storm:seeking,nova:frost:greater,call:fire:,call:storm:chain,call:void:,call:light:,call:sand:greater,beam:storm:,beam:fire:split,ward:light:,blink:void:').split(',').map((x) => { const [form, element, ...mods] = x.split(':'); return { form, element, mods: mods.filter(Boolean) }; });
const z = { x: 280, z: 40 };   // the dunes (open ground)
await p.evaluate((z) => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw; f.world.worms && (f.world.worms.paused = true); f.ctl.spawn(z.x, z.z, f.world, Math.PI * 0.5); f.cam.focus.copy(f.ctl.pos); f.flags.reflections = false; if (f.weapons.held !== 'Staff_Sun') f.weapons.take('Staff_Sun'); }, z);
await W(1200);
if (process.env.NOWAVE) await p.evaluate(() => { window.__fw.magic.fx.wave = () => {}; });
const progs0 = await p.evaluate(() => window.__fw.renderer.info.programs.length);
let n = 0;
for (const s of spells) {
  // a few scorpions in front to hit
  await p.evaluate((s) => {
    const f = window.__fw, M = f.magic; M.forceAim = true; M.book[0] = s; M.slot = 0; M.mana = 100; M.cd[0] = 0;
    f.ctl.spawn(280, 40, f.world, Math.PI * 0.5); f.cam.focus.copy(f.ctl.pos);
    f.cam.yaw = Math.PI * 0.5 + Math.PI + 0.35; f.cam.pitch = 0.16; f.cam.distT = f.cam.dist = s.form === 'nova' || s.form === 'ward' || s.form === 'blink' ? 7 : 6; f.cam.idleT = -1e9;
    M.test = { hold: s.form === 'beam' ? 1.6 : 0.05 };
  }, s);
  const delays = s.form === 'call' ? [1100, 300, 500] : s.form === 'beam' ? [700, 500] : s.form === 'bolt' ? [450, 250, 250] : [280, 300];
  for (const d of delays) { await W(d); await p.screenshot({ path: `tools/out/magic_${tag}_${n++}.png` }); }
  console.log(s.form, s.element, s.mods.join('+'), '->', n - 1);
  await W(1800);
}
console.log('shader programs before/after casting:', progs0, await p.evaluate(() => window.__fw.renderer.info.programs.length));
console.log(errs.slice(0, 6).join('\n') || 'no errors');
await b.close();
