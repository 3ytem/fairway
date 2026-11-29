// the map: taking it out (seen from the side), reading it, zooming, pinning: node tools/map.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errs.push(m.text()); });
await p.goto('http://localhost:5173/?scale=1&hour=11', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); localStorage.removeItem('fairway.pins.v1'); const f = window.__fw; f.ctl.spawn(10, 20, f.world, 0.4); f.cam.focus.copy(f.ctl.pos); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(1500);
let n = 0; const shot = async (l) => { await p.screenshot({ path: `tools/out/map_${tag}_${n++}.png` }); console.log(n - 1, l || ''); };
// side view while it is taken out: hold the orbit camera off to the right, slow time
await p.evaluate(() => { const f = window.__fw; f.dbg.timeScale = 0.5; f.cam.yaw = f.ctl.yaw + Math.PI - 1.9; f.cam.pitch = 0.15; f.cam.distT = f.cam.dist = 2.6; f.__side = setInterval(() => { f.cam.yaw = f.ctl.yaw + Math.PI - 1.9; }, 16); });
await p.keyboard.press('KeyM');
for (let i = 0; i < 9; i++) { await wait(560); await shot('t=' + (await p.evaluate(() => window.__fw.mapScroll?.t?.toFixed(2)))); }
await p.evaluate(() => { const f = window.__fw; clearInterval(f.__side); f.dbg.timeScale = 1; });
await wait(1500); await shot('reading');
// zoom toward a point, pan, pin
await p.mouse.move(600, 260);
for (let i = 0; i < 4; i++) { await p.mouse.wheel({ deltaY: -120 }); await wait(80); }
await wait(300); await shot('zoomed');
await p.mouse.move(480, 270); await p.mouse.down(); await p.mouse.move(380, 300, { steps: 8 }); await p.mouse.up(); await wait(300); await shot('panned');
await p.mouse.click(500, 250); await wait(300); await shot('pinned');
console.log('pins', await p.evaluate(() => localStorage.getItem('fairway.pins.v1')));
await p.keyboard.press('KeyM'); await wait(900); await shot('closing'); await wait(2500); await shot('closed');
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
