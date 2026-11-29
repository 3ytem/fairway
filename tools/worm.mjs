// Stand in the wastes, let the worm come, capture the breach -> tools/out/worm_<i>.png
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('404')) errs.push(m.text().slice(0, 300)); });
await p.goto('http://localhost:5173/?scale=1&hour=' + (process.argv[2] || '15.5'), { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 240000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); window.__fw.dayNight.speed = 0; });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await p.evaluate(() => {
  const f = window.__fw, w = f.world.worms; const g = f.world.meta2.wormGrounds[0];
  f.ctl.spawn(g[0], g[1], f.world, 0); f.cam.focus.copy(f.ctl.pos);
  w.W.home = g; w.W.cool = 0; w.W.heading = Math.PI;   // coming from the east
  w.W.pos.set(g[0] + 420, f.world.groundHeight(g[0] + 420, g[1]) - 30, g[1]); w.W.lastStored.copy(w.W.pos);
});
const CINE = process.argv[3] === 'cine';
const cam = () => p.evaluate((CINE) => { const f = window.__fw, W = f.world.worms.W;
  if (CINE && W.mode === 'breach') {
    // in front of the head, looking into the mouth
    const h = f.world.worms.head, fw = new f.camera.position.constructor(1, 0, 0).applyQuaternion(h.quaternion);
    const tgt = h.position.clone(); f.cam.override = { dist: 75, height: 0, target: tgt }; f.cam.distT = f.cam.dist = 75;
    f.cam.yaw = Math.atan2(fw.x, fw.z); f.cam.pitch = Math.asin(Math.max(-0.5, Math.min(0.6, fw.y))) * 0.6; f.cam.focus.copy(tgt); return;
  }
  f.cam.override = null;
  const dx = W.pos.x - f.ctl.pos.x, dz = W.pos.z - f.ctl.pos.z; f.cam.yaw = Math.atan2(-dx, -dz); f.cam.pitch = -0.35; f.cam.distT = f.cam.dist = 7; }, CINE);
let shots = 0;
for (let i = 0; i < 90 && shots < 8; i++) {
  await cam();
  await wait(500);
  const s = await p.evaluate(() => { const f = window.__fw, W = f.world.worms.W; return { mode: W.mode, u: W.breach?.u ?? 0, d: Math.round(W.near), y: Math.round(W.pos.y - f.world.groundHeight(W.pos.x, W.pos.z)), hunt: W.hunting }; });
  if (i % 4 === 0 || s.mode === 'breach') console.log(i, JSON.stringify(s));
  if (s.mode === 'breach' && (shots === 0 || s.u > shots * 0.12)) { await p.screenshot({ path: `tools/out/worm_${shots}.png` }); shots++; }
}
console.log(errs.slice(0, 6).join('\n') || 'no errors');
await b.close();
