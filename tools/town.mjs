// the town: views of the square, then through a door into the room and back out: node tools/town.mjs [tag] [hour]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a', hour = process.argv[3] || '16';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (/warn|error/i.test(m.type())) errs.push(m.text()); });
await p.goto(`http://localhost:5173/?scale=1&hour=${hour}&fresh`, { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw; f.world.worms && (f.world.worms.paused = true); f.world.scorpions && (f.world.scorpions.paused = true); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const shot = async (l) => { await p.screenshot({ path: `tools/out/town_${tag}_${n++}.png` }); console.log(n - 1, l, await p.evaluate(() => { const f = window.__fw; return `pos ${f.ctl.pos.x.toFixed(1)},${f.ctl.pos.y.toFixed(1)},${f.ctl.pos.z.toFixed(1)} inside=${f.world.town?.inside?.name || '-'}`; })); };
const view = async (x, z, yaw, pitch, dist) => {
  await p.evaluate(([x, z, yaw, pitch, dist]) => { const f = window.__fw; f.ctl.spawn(x, z, f.world, yaw); f.cam.yaw = yaw + Math.PI; f.cam.pitch = pitch; f.cam.distT = f.cam.dist = dist; f.cam.focus.copy(f.ctl.pos); }, [x, z, yaw, pitch, dist]);
  await wait(1600);
};
await view(52, 190, Math.PI / 2, 0.05, 9); await shot('the gate from the road');
await view(80, 192, Math.PI / 2, 0.06, 7); await shot('down the main street');
await view(122, 192, 2.6, 0.04, 6); await shot('the square');
await view(140, 182, -0.6, 0.3, 14); await shot('tavern and east row');
await view(150, 152, -1.2, 0.05, 5); await shot('a lane');
await p.evaluate(() => { const f = window.__fw; f.dbg.fly = true; f.ctl.pos.set(40, 95, 280); f.cam.yaw = Math.atan2(-(130 - 40), -(190 - 280)); f.cam.pitch = 0.55; f.cam.distT = f.cam.dist = 8; f.cam.focus.copy(f.ctl.pos); });
await wait(2500); await shot('from the air');
await p.evaluate(() => { const f = window.__fw; f.dbg.fly = false; });
// the tavern door: stand near it, F
const at = await p.evaluate(() => { const f = window.__fw, t = f.world.town, h = t.houses.find((h) => h.name === 'Town_Tavern'); const d = h.S.door; const x = h.x + d[0] * h.cos + (d[1] + 1.2) * h.sin, z = h.z - d[0] * h.sin + (d[1] + 1.2) * h.cos; f.ctl.spawn(x, z, f.world, h.yaw + Math.PI); f.cam.yaw = h.yaw; f.cam.pitch = 0.15; f.cam.distT = f.cam.dist = 4.5; f.cam.focus.copy(f.ctl.pos); return [x, z]; });
await wait(1200); await shot('at the tavern door');
await p.keyboard.press('KeyF'); await wait(700); await shot('takes the ring'); await wait(500); await shot('door open'); await wait(500); await shot('into the doorway');
await wait(2000); await shot('inside the tavern');
await p.evaluate(() => { const f = window.__fw; f.cam.yaw += 2.4; f.cam.pitch = 0.25; }); await wait(1200); await shot('looking round the tavern');
// walk forward into the room for a bit
await p.keyboard.down('KeyW'); await wait(1500); await p.keyboard.up('KeyW'); await wait(500); await shot('walked in');
// back to the door and out
await p.evaluate(() => { const f = window.__fw, r = f.world.town.inside, e = r.R.exit; f.ctl.pos.set(r.x + e[0], r.y, r.z + e[2] - 0.5); f.cam.focus.copy(f.ctl.pos); });
await wait(500); await p.keyboard.press('KeyF'); await wait(1300); await shot('stepping out'); await wait(1600); await shot('door shut behind');
// a house
await wait(1500);
await p.evaluate(() => { const f = window.__fw, t = f.world.town, h = t.houses.find((h) => h.name === 'Town_House'); const d = h.S.door; const x = h.x + d[0] * h.cos + (d[1] + 1.0) * h.sin, z = h.z - d[0] * h.sin + (d[1] + 1.0) * h.cos; f.ctl.spawn(x, z, f.world, h.yaw + Math.PI); f.cam.yaw = h.yaw; f.cam.focus.copy(f.ctl.pos); });
await wait(800); await p.keyboard.press('KeyF'); await wait(3500); await shot('inside a house');
await p.evaluate(() => { const f = window.__fw; f.cam.yaw += 2.8; f.cam.pitch = 0.2; }); await wait(1200); await shot('house, the other way');
console.log(errs.slice(0, 6).join('\n') || 'no errors');
await b.close();
