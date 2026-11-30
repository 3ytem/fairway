// walk into a house: node tools/house.mjs [tag] [index]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a', idx = +(process.argv[3] || 0);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errs.push(m.text()); });
await p.goto('http://localhost:5173/?scale=1&hour=15&fresh', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await p.evaluate((idx) => {
  document.getElementById('overlay').classList.add('hidden');
  const f = window.__fw, h = f.world.villages.houses[idx], D = h.S.door;
  // 4 m out in front of the door, facing it
  const lx = D.hinge[0] + D.width / 2, lz = D.hinge[2] + 4;
  const x = h.x + lx * h.cos + lz * h.sin, z = h.z - lx * h.sin + lz * h.cos;
  f.ctl.spawn(x, z, f.world, h.yaw + Math.PI); f.cam.yaw = f.ctl.yaw + Math.PI; f.cam.pitch = 0.15; f.cam.distT = f.cam.dist = 4; f.cam.focus.copy(f.ctl.pos);
  window.__h = h;
}, idx);
await wait(1200);
let n = 0; const shot = async (l) => { await p.screenshot({ path: `tools/out/house_${tag}_${n++}.png` }); console.log(n - 1, l, await p.evaluate(() => { const f = window.__fw, v = f.world.villages; const h = window.__h, dx = f.ctl.pos.x - h.x, dz = f.ctl.pos.z - h.z; return `inside=${v.inside ? v.inside.name : '-'} y=${(f.ctl.pos.y - h.y).toFixed(2)} open=${h.open.toFixed(2)} local=${(dx * h.cos - dz * h.sin).toFixed(2)},${(dx * h.sin + dz * h.cos).toFixed(2)}`; })); };
await shot('outside');
await p.keyboard.down('KeyW'); await wait(1300); await shot('at the door');
await wait(1500); await p.keyboard.up('KeyW'); await wait(400); await shot('inside');
for (const yo of [1.2, 2.6, -1.4]) { await p.evaluate((yo) => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + Math.PI + yo; f.cam.pitch = 0.1; }, yo); await wait(600); await shot('look ' + yo); }
// walk into the back wall: does it hold?
await p.evaluate(() => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + Math.PI; }); await p.keyboard.down('KeyW'); await wait(3500); await p.keyboard.up('KeyW');
console.log(await p.evaluate(() => { const f = window.__fw, v = f.world.villages; return `after walking at the back wall: inside=${v.inside ? v.inside.name : '-'}`; }));
console.log(errs.slice(0, 4).join('\n') || 'no errors');
await b.close();
