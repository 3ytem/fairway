// The meadow and the snow up close: a grassy spot near the spawn (found from the masks), a snowy one in the Pale
// Teeth; low and medium views, walking through. node tools/meadow.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 1100, height: 700 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.goto('http://localhost:5173/?scale=1&hour=' + (process.env.HOUR || 16) + '&fresh', { waitUntil: 'load', timeout: 120000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 240000 });
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const find = (kind) => p.evaluate((kind) => {
  const f = window.__fw, D = f.world.D, z = f.world.meta.zones, c = kind === 'snow' ? z.north : z.spawn;
  let best = null;
  for (let r = 20; r < 900 && !best; r += 20) for (let a = 0; a < 6.28; a += 0.25) {
    const x = c[0] + Math.cos(a) * r, zz = c[1] + Math.sin(a) * r, h = D.h(x, zz);
    if (kind === 'snow' ? D.soft(x, zz) > 0.85 && h > 15 && Math.hypot(D.h(x + 2, zz) - D.h(x - 2, zz), D.h(x, zz + 2) - D.h(x, zz - 2)) < 1.2 : D.m(x, zz, 1) > 0.85 && h > 4) { best = [x, zz]; break; }
  }
  return best;
}, kind);
for (const kind of ['grass', 'snow']) {
  const at = await find(kind); if (!at) { console.log('no', kind); continue; }
  await p.evaluate((at) => { const f = window.__fw; f.ctl.spawn(at[0], at[1], f.world, 0.4); f.cam.focus.copy(f.ctl.pos); f.cam.idleT = -1e9; }, at);
  for (const [i, [yaw, pitch, dist]] of [[2.6, 0.05, 3.4], [1.2, 0.22, 9], [0.2, 0.02, 2.2]].entries()) {
    await p.evaluate(([y, pi, d]) => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + y; f.cam.pitch = pi; f.cam.distT = f.cam.dist = d; }, [yaw, pitch, dist]);
    await W(1500); await p.screenshot({ path: `tools/out/meadow_${tag}_${kind}_${i}.png` });
  }
  await p.keyboard.down('KeyW'); await W(2600);
  await p.evaluate(() => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + 2.4; f.cam.pitch = 0.25; f.cam.distT = f.cam.dist = 4.5; });
  await W(700); await p.screenshot({ path: `tools/out/meadow_${tag}_${kind}_walk.png` }); await p.keyboard.up('KeyW');
}
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
