// A breach watched from 200 m off, aimed at where it comes out: the collars of sand round the body, the crater,
// the tail pouring back in: node tools/worm5.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://localhost:5173/?scale=1&hour=16&fresh', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
const W = (ms) => new Promise((r) => setTimeout(r, ms));
await p.evaluate(() => {
  document.getElementById('overlay').classList.add('hidden'); const f = window.__fw, z = f.world.meta.zones.dunes, w = f.world.worms;
  f.world.scorpions && (f.world.scorpions.paused = true);
  f.ctl.spawn(z[0], z[1], f.world, 0); f.cam.focus.copy(f.ctl.pos);
  w.breachAt(f.ctl.pos.x, f.ctl.pos.z, false); w.W.cool = 999;
  const E = w.W.breach.E, T = w.W.breach.target;
  window.__tgt = { x: (E.x + T.x) / 2, y: E.y + 25, z: (E.z + T.z) / 2 };
});
for (let i = 0; i < 9; i++) {
  await p.evaluate((i) => { const f = window.__fw, t = window.__tgt; f.cam.override = { target: { clone: () => new f.camera.position.constructor(t.x, t.y, t.z) } }; f.cam.distT = f.cam.dist = 90; f.cam.pitch = 0.2; f.cam.yaw = 0.9; f.cam.idleT = -1e9; f.dbg.holdCam = true; }, i);
  await W(1200);
  await p.screenshot({ path: `tools/out/worm5_${tag}_${i}.png` });
}
console.log(errs.slice(0, 4).join('\n') || 'no errors');
await b.close();
