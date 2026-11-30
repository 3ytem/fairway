// crouching still and moving: node tools/crouch.mjs
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 720, height: 720 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://localhost:5173/?scale=1&hour=11', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw; f.world.flora.group.visible = false; f.ctl.spawn(0, -80, f.world, 0); f.cam.focus.copy(f.ctl.pos); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const side = () => p.evaluate(() => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + Math.PI / 2; f.cam.pitch = 0.05; f.cam.distT = f.cam.dist = 3.2; });
await side(); await wait(1000); await p.screenshot({ path: 'tools/out/crouch_0.png' });
await p.keyboard.down('KeyC'); await wait(900); await side(); await wait(300); await p.screenshot({ path: 'tools/out/crouch_1.png' });
await p.keyboard.down('KeyW'); await wait(1200); await side(); await wait(200); await p.screenshot({ path: 'tools/out/crouch_2.png' });
await wait(330); await p.screenshot({ path: 'tools/out/crouch_3.png' });
console.log(await p.evaluate(() => `speed ${window.__fw.ctl.speed.toFixed(2)} crouchK ${window.__fw.ctl.crouchK.toFixed(2)}`));
await p.keyboard.up('KeyW'); await p.keyboard.up('KeyC'); await wait(800); await p.screenshot({ path: 'tools/out/crouch_4.png' });
console.log(errs.join('\n') || 'no errors');
await b.close();
