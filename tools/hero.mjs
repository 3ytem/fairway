// Close-ups of the traveler: front / side / back, idle, walking, running, jumping. node tools/hero.mjs [tag]
import puppeteer from 'puppeteer-core';
const TAG = process.argv[2] || 'hero';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 900, height: 900 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://localhost:5173/?fresh&scale=1&hour=14', { waitUntil: 'load', timeout: 120000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const view = (yawOff, pitch, dist) => p.evaluate(([a, pi, d]) => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + a; f.cam.pitch = pi; f.cam.distT = f.cam.dist = d; f.cam.idleT = -1e9; }, [yawOff, pitch, dist]);
// face north, stand on the swatches (no grass in the way)
await p.evaluate(() => { const f = window.__fw; const z = f.world.meta.zones.spawn; f.ctl.spawn(z[0], z[1], f.world, 0); f.cam.focus.copy(f.ctl.pos); f.world.flora.group.visible = false; });
await W(1500);
const shots = [];
for (const [name, a, pi, d] of [['front', 0, 0.1, 2.6], ['side', Math.PI / 2, 0.05, 2.8], ['back', Math.PI, 0.15, 3]]) { await view(a, pi, d); await W(700); const f = `tools/out/${TAG}_idle_${name}.png`; await p.screenshot({ path: f }); shots.push(f); }
// walk and run: a sequence from the side, the camera following
for (const [mode, keys] of [['walk', ['KeyW']], ['run', ['ShiftLeft', 'KeyW']]]) {
  await p.evaluate(() => { const f = window.__fw; const z = f.world.meta.zones.spawn; f.ctl.spawn(z[0], z[1] + 10, f.world, Math.PI); f.cam.focus.copy(f.ctl.pos); });
  await W(600);
  for (const k of keys) await p.keyboard.down(k);
  await W(1200);
  // freeze time, swing the camera round to the side, take the frame, let time run on (controls are camera-relative)
  for (let i = 0; i < 6; i++) {
    await p.evaluate(() => { window.__fw.dbg.timeScale = 0; window.__fw.__yaw = window.__fw.cam.yaw; });
    await view(-Math.PI / 2, 0.05, 3.2); await W(250);
    const f = `tools/out/${TAG}_${mode}_${i}.png`; await p.screenshot({ path: f }); shots.push(f);
    await p.evaluate(() => { const f = window.__fw; f.cam.yaw = f.__yaw; f.dbg.timeScale = 1; });
    await W(mode === 'run' ? 70 : 110);
  }
  for (const k of keys) await p.keyboard.up(k);
}
console.log(errs.join('\n') || 'no errors');
await b.close();
