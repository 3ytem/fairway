// dune sand look + steps: node tools/dunes.mjs [tag] [hour] -> tools/out/dunes_<tag>_<n>.png
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a', hour = process.argv[3] || '9';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errs.push(m.text()); });
await p.goto(`http://localhost:5173/?scale=1&hour=${hour}`, { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw; f.world.worms = null; f.world.scorpions = null; });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const shot = async () => p.screenshot({ path: `tools/out/dunes_${tag}_${n++}.png` });
const go = (x, z, yaw, camYaw, pitch, dist) => p.evaluate(([x, z, yaw, camYaw, pitch, dist]) => { const f = window.__fw; f.ctl.spawn(x, z, f.world, yaw); f.cam.yaw = yaw + camYaw; f.cam.pitch = pitch; f.cam.distT = f.cam.dist = dist; f.cam.focus.copy(f.ctl.pos); }, [x, z, yaw, camYaw, pitch, dist]);
const wg = await p.evaluate(() => { const f = window.__fw, M = f.world.D.main; return f.world.meta2?.wormGrounds?.[0] || [M.cx - 1800, M.cz + 600]; });
// wide dune views
await go(wg[0], wg[1], 0.3, Math.PI, 0.18, 9); await wait(2500); await shot();
await go(wg[0], wg[1], 2.0, Math.PI + 0.4, 0.05, 6); await wait(1500); await shot();
// walking and running: prints and kicked sand, camera low and to the side
await go(wg[0] + 40, wg[1] + 30, 1.2, Math.PI + 1.3, 0.12, 3.2); await wait(1200);
await p.keyboard.down('KeyW'); await wait(1600); await shot();
await p.evaluate(() => { const f = window.__fw; f.cam.yaw = f.ctl.yaw - 1.4; f.cam.pitch = 0.2; f.cam.distT = f.cam.dist = 2.4; }); await wait(500); await shot();
await p.keyboard.down('ShiftLeft'); await wait(1400); await shot(); await p.keyboard.up('ShiftLeft');
await p.keyboard.up('KeyW'); await wait(500);
await p.evaluate(() => { const f = window.__fw; f.cam.pitch = 0.75; f.cam.distT = f.cam.dist = 2.6; f.cam.yaw = f.ctl.yaw + Math.PI * 0.85; }); await wait(700); await shot();
// the island beach
await p.evaluate(() => { const f = window.__fw, s = f.world.meta.spawn; f.ctl.spawn(s[0], s[2], f.world, Math.PI * 0.95); f.cam.yaw = f.ctl.yaw + Math.PI; f.cam.pitch = 0.2; f.cam.focus.copy(f.ctl.pos); }); await wait(2000);
await p.keyboard.down('KeyW'); await wait(1500); await p.keyboard.up('KeyW'); await wait(400); await shot();
console.log(errs.slice(0, 4).join('\n') || 'no errors');
await b.close();
