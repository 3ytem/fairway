// a breach seen from the traveler (the game's own look-up), then the craters from above: node tools/worm3.mjs [tag] [direct]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a', direct = process.argv[3] === 'direct';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(`http://localhost:5173/?scale=1&hour=16&fresh`, { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw, z = f.world.meta.zones.dunes; f.world.scorpions.paused = true; f.ctl.spawn(z[0] - 40, z[1], f.world, Math.PI / 2); f.cam.yaw = -Math.PI / 2; f.cam.focus.copy(f.ctl.pos); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(1200);
await p.evaluate((d) => { const f = window.__fw; f.world.worms.breachAt(f.ctl.pos.x, f.ctl.pos.z, d); f.world.worms.W.cool = 999; }, direct);
let n = 0;
const shot = async () => { await p.screenshot({ path: `tools/out/worm3_${tag}_${n++}.png` }); console.log(n - 1, await p.evaluate(() => { const W = window.__fw.world.worms.W; return `t=${W.breach?.t?.toFixed(2)} mode=${W.mode} y=${W.pos.y.toFixed(0)}`; })); };
for (let i = 0; i < 16; i++) {
  await wait(700);
  await p.evaluate(() => { const f = window.__fw, W = f.world.worms.W, B = W.breach, P = B && B.t < 0.3 ? B.E : W.pos; const dx = P.x - f.ctl.pos.x, dz = P.z - f.ctl.pos.z; f.cam.yaw = Math.atan2(-dx, -dz) + 0.25; f.cam.pitch = B && B.t > 0.8 ? -0.3 : 0.05; f.cam.distT = f.cam.dist = 9; });
  await wait(60); await shot();
}
// from above: the craters it left
await wait(6000);
for (const [k, pitch] of [['E', 1.15], ['D', 1.15]]) {
  await p.evaluate(([k, pitch]) => { const f = window.__fw, B = f.world.worms.W.breach, c = k === 'E' ? B.E : (B.dive2 ? { x: B.dive2.x, z: B.dive2.z } : B.D); f.dbg.fly = true; f.ctl.pos.set(c.x - B.toP.x * 70, f.world.groundHeight(c.x, c.z) + 45, c.z - B.toP.z * 70); f.cam.focus.copy(f.ctl.pos); f.cam.yaw = Math.atan2(-B.toP.x, -B.toP.z); f.cam.pitch = pitch * 0.5; f.cam.distT = f.cam.dist = 11; }, [k, pitch]);
  await wait(1800); await shot();
}
console.log(errs.slice(0, 3).join('\n') || 'no errors');
await b.close();
