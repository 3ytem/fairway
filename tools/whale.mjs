// Ysolde: the whale surfacing beside a swimming traveler, the gulp, the stomach (camp, pool, lanterns), out through
// the blowhole. node tools/whale.mjs [tag] [hour]
import puppeteer from 'puppeteer-core';
const TAG = process.argv[2] || 'whale', HOUR = +(process.argv[3] || 15);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 300000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 1000, height: 620 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(`http://localhost:5173/?fresh&scale=1&hour=${HOUR}`, { waitUntil: 'load', timeout: 180000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 300000 });
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const st = () => p.evaluate(() => { const f = window.__fw, w = f.world.whale; return { up: +(w?.up || 0).toFixed(2), d: w ? Math.round(f.ctl.pos.distanceTo(w.mouth)) : null, y: +f.ctl.pos.y.toFixed(1), swim: f.ctl.swimming }; });
const shot = async (n) => { await p.screenshot({ path: `tools/out/${TAG}_${n}.png` }); console.log(n, JSON.stringify(await st())); };
// out at sea, the whale surfacing close by
await p.evaluate(() => {
  const f = window.__fw, w = f.world.whale; if (!w) return;
  w.surfaceNear({ x: 1800, z: 1200 }); w.update(0.016, f.ctl.pos, false);
  const r = w.root.position, fwd = w.mouth.clone().sub(r).normalize();
  const side = new f.camera.position.constructor(-fwd.z, 0, fwd.x);
  f.ctl.spawn(r.x + side.x * 260 + fwd.x * 60, r.z + side.z * 260 + fwd.z * 60, f.world, 0); f.cam.focus.copy(f.ctl.pos);
  f.cam.yaw = Math.atan2(r.x - f.ctl.pos.x, r.z - f.ctl.pos.z) + Math.PI; f.cam.pitch = 0.12; f.cam.distT = f.cam.dist = 9; f.cam.idleT = -1e9;
});
await W(3000); await shot('0_surfaced');
// swim into its mouth
await p.evaluate(() => { const f = window.__fw, w = f.world.whale; f.ctl.pos.set(w.mouth.x, f.ctl.pos.y, w.mouth.z); });
await W(3500); await shot('1_inside');
await p.evaluate(() => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + Math.PI + 0.6; f.cam.pitch = 0.25; f.cam.distT = f.cam.dist = 14; });
await W(1500); await shot('2_camp');
await p.evaluate(() => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + 0.3; f.cam.pitch = 0.05; f.cam.distT = f.cam.dist = 6; });
await W(1200); await shot('3_toward_exit');
await p.evaluate(() => { const f = window.__fw, S = { x: 0, y: 1400, z: 0 }; f.ctl.pos.set(S.x, S.y + 2, S.z - 140 * 0.38); });
await W(500); await p.keyboard.press('KeyF'); await W(3500); await shot('4_out');
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
