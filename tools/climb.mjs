// Ladder climb-over and hands on the wheel -> tools/out/climb_<n>.png
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errs.push(m.text()); });
await p.goto('http://localhost:5173/?scale=1', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// side-on camera on the ladder, looking along the hull
const sideCam = (off = 0) => p.evaluate((off) => { const f = window.__fw, a = f.world.airship, V = f.camera.position.constructor; const foc = a.toWorld(new V(3.0, a.DECK_Y - 0.3, -1.9)); f.cam.override = { dist: 4.2, height: 0, target: foc }; f.cam.distT = f.cam.dist = 4.2; f.cam.pitch = 0.12; f.cam.yaw = a.S.yaw + off; f.cam.focus.copy(foc); }, off);
await p.evaluate(() => { const f = window.__fw, a = f.world.airship, V = f.camera.position.constructor; const o = a.toWorld(new V(3.0, 0, -2.9)); f.ctl.spawn(o.x, o.z, f.world, a.faceToward(new V(0, 0, 1))); f.cam.focus.copy(f.ctl.pos); });
await wait(1200);
await sideCam(3.6); await wait(500); await p.screenshot({ path: 'tools/out/climb_0.png' });
await p.keyboard.press('KeyF');
await wait(2300); await p.evaluate(() => { window.__fw.dbg.timeScale = 0.35; });
for (let i = 1; i <= 6; i++) { await sideCam(3.3 + (i > 3 ? 0.3 : 0)); await wait(i === 1 ? 900 : 700); await p.screenshot({ path: `tools/out/climb_${i}.png` }); }
await p.evaluate(() => { window.__fw.dbg.timeScale = 1; window.__fw.cam.override = null; });
await wait(2000);
console.log('after climb', await p.evaluate(() => { const f = window.__fw, a = f.world.airship; return JSON.stringify({ onDeck: a.onDeck(f.ctl.pos), pos: [f.ctl.pos.x, f.ctl.pos.y, f.ctl.pos.z].map((v) => +v.toFixed(2)) }); }));
// to the helm
await p.evaluate(() => { const f = window.__fw, a = f.world.airship; f.ctl.pos.copy(a.helmWorld()); });
await wait(400); await p.keyboard.press('KeyF'); await wait(1500); await p.evaluate(() => { window.__fw.dbg.holdCam = true; });
const helmCam = (yaw, d = 2.2) => p.evaluate(([yaw, d]) => { const f = window.__fw, a = f.world.airship, V = f.camera.position.constructor; const foc = a.toWorld(new V(-0.85, a.DECK_Y + 1.2, 0)); f.cam.override = { dist: d, height: 0, target: foc }; f.cam.distT = f.cam.dist = d; f.cam.pitch = 0.25; f.cam.yaw = a.S.yaw + yaw; f.cam.focus.copy(foc); }, [yaw, d]);
await helmCam(0.05, 1.9); await wait(800); await p.screenshot({ path: 'tools/out/climb_7.png' });
await helmCam(Math.PI - 0.05, 1.9); await wait(800); await p.screenshot({ path: 'tools/out/climb_8.png' });
await p.keyboard.down('KeyA'); await wait(700); await helmCam(0.05, 1.9); await wait(300); await p.screenshot({ path: 'tools/out/climb_9.png' }); await wait(800); await p.screenshot({ path: 'tools/out/climb_10.png' }); await p.keyboard.up('KeyA');
await p.keyboard.down('KeyD'); await wait(1500); await p.screenshot({ path: 'tools/out/climb_11.png' }); await p.keyboard.up('KeyD');
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
