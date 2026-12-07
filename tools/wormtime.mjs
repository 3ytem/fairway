// A breach as a timeline: every 0.4 s the head's height and speed, the phase, and how many sand particles are
// alive; screenshots from 400 m off at a few moments. node tools/wormtime.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 300000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://localhost:5173/?scale=1&hour=16&fresh', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 300000 });
const W = (ms) => new Promise((r) => setTimeout(r, ms));
await p.evaluate(() => {
  document.getElementById('overlay').classList.add('hidden'); const f = window.__fw, z = f.world.meta.zones.dunes, w = f.world.worms;
  f.world.scorpions && (f.world.scorpions.paused = true);
  f.ctl.spawn(z[0], z[1], f.world, 0); f.cam.focus.copy(f.ctl.pos);
  w.breachAt(f.ctl.pos.x, f.ctl.pos.z, false); w.W.cool = 999;
  const E = w.W.breach.E, T = w.W.breach.D;
  window.__tgt = { x: (E.x + T.x) / 2, y: E.y + 80, z: (E.z + T.z) / 2 };
  window.__last = null;
});
const shots = new Set([3, 8, 12, 18, 24, 30, 36]);
for (let i = 0; i < 44; i++) {
  const s = await p.evaluate(() => {
    const f = window.__fw, t = window.__tgt, w = f.world.worms, B = w.W.breach;
    f.cam.override = { target: { clone: () => new f.camera.position.constructor(t.x, t.y, t.z) } }; f.cam.distT = f.cam.dist = 420; f.cam.pitch = 0.1; f.cam.yaw = 0.9; f.cam.idleT = -1e9;
    const P = w.W.pos, l = window.__last; const v = l ? Math.hypot(P.x - l.x, P.y - l.y, P.z - l.z) / 0.4 : 0; window.__last = { x: P.x, y: P.y, z: P.z };
    return { mode: w.W.mode, t: B ? +(B.t ?? 0).toFixed(2) : null, y: +(P.y - f.world.groundHeight(P.x, P.z)).toFixed(0), v: +v.toFixed(0), alive: w.alive?.() };
  });
  console.log(i, JSON.stringify(s));
  if (shots.has(i)) await p.screenshot({ path: `tools/out/wormtime_${tag}_${i}.png` });
  await W(400);
}
console.log(errs.slice(0, 4).join('\n') || 'no errors');
await b.close();
