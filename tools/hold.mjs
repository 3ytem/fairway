// walk from the deck down the hatch into the hold: node tools/hold.mjs [tag] -> tools/out/hold_<tag>_<n>.png
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errs.push(m.text()); });
await p.goto('http://localhost:5173/?scale=1&hour=11', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const where = () => p.evaluate(() => { const f = window.__fw, a = f.world.airship, l = a.toLocal(f.ctl.pos.clone()); return `x${l.x.toFixed(2)} y${l.y.toFixed(2)} z${l.z.toFixed(2)} inHold=${a.inHold(f.ctl.pos)}`; });
await p.evaluate(() => { const f = window.__fw, a = f.world.airship, V = f.camera.position.constructor; const q = a.toWorld(new V(0.4, a.DECK_Y, 0)); f.ctl.pos.copy(q); f.ctl.vel.set(0, 0, 0); f.ctl.grounded = true; f.ctl.yaw = a.faceToward(new V(1, 0, 0)); f.cam.yaw = f.ctl.yaw + Math.PI; f.cam.pitch = 0.3; f.cam.focus.copy(q); });
await wait(1200);
let n = 0; const shot = async () => { await p.screenshot({ path: `tools/out/hold_${tag}_${n++}.png` }); console.log(n - 1, await where()); };
await shot();
// keep the camera behind while walking forward (W moves along the camera's forward)
await p.keyboard.down('KeyW');
for (let i = 0; i < 5; i++) { await wait(700); await shot(); }
await p.keyboard.up('KeyW'); await wait(600);
// look around the hold
for (const yo of [0.0, 1.6, 3.14]) { await p.evaluate((yo) => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + Math.PI + yo; f.cam.pitch = 0.15; }, yo); await wait(700); await shot(); }
// walk aft along the hold, then back up the stair
await p.evaluate(() => { const f = window.__fw; f.cam.yaw = f.ctl.yaw; }); await wait(300);
await p.keyboard.down('KeyW'); await wait(1800); await p.keyboard.up('KeyW'); await shot();
console.log(errs.slice(0, 4).join('\n') || 'no errors');
await b.close();
