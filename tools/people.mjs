// The Veiled in the town square and on Ommoth, by day and by night. node tools/people.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 1200, height: 700 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' || m.text().includes('people')) errs.push(m.text().slice(0, 200)); });
for (const hour of [15, 21]) {
  await p.goto(`http://localhost:5173/?scale=1&hour=${hour}&fresh`, { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 240000 });
  await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
  const W = (ms) => new Promise((r) => setTimeout(r, ms));
  await p.evaluate(() => { const f = window.__fw, z = f.world.meta.zones.village; f.ctl.spawn(z[0], z[1] + 6, f.world, Math.PI); f.cam.focus.copy(f.ctl.pos); f.cam.idleT = -1e9; });
  await W(5000);
  // near one of them, to see the bow
  const near = await p.evaluate(() => { const f = window.__fw, P = f.world.people.people.find((q) => !q.parent && q.mesh.visible); const w = P.pos; f.ctl.spawn(w.x + 1.8, w.z + 1.2, f.world, 0); f.cam.focus.copy(f.ctl.pos); return [w.x, w.z]; });
  await W(2500);
  for (const [i, [yaw, pitch, dist]] of [[0.8, 0.1, 4.5], [2.4, 0.25, 16]].entries()) {
    await p.evaluate(([y, pi, d]) => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + y; f.cam.pitch = pi; f.cam.distT = f.cam.dist = d; }, [yaw, pitch, dist]);
    await W(1500); await p.screenshot({ path: `tools/out/people_${tag}_${hour}_${i}.png` });
  }
}
console.log(errs.slice(0, 6).join('\n') || 'no errors');
await b.close();
