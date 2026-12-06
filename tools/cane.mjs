// The staff as a cane: drawn (reached for over the shoulder), walking with it planted stride by stride, standing,
// running, then M with it in hand (put away first, then the map). node tools/cane.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 800, height: 800 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.goto('http://localhost:5173/?scale=1&hour=14&fresh', { waitUntil: 'load', timeout: 120000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 240000 });
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
const W = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const shot = async (l) => { await p.screenshot({ path: `tools/out/cane_${tag}_${String(n).padStart(2, '0')}.png` }); console.log(n++, l); };
const cam = (a, pi, d) => p.evaluate(([a, pi, d]) => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + a; f.cam.pitch = pi; f.cam.distT = f.cam.dist = d; f.cam.idleT = -1e9; }, [a, pi, d]);
const freeze = (on) => p.evaluate((on) => { window.__fw.dbg.timeScale = on ? 0 : 1; }, on);
await p.evaluate(() => { const f = window.__fw, z = f.world.meta.zones.spawn; f.ctl.spawn(z[0], z[1], f.world, 0); f.cam.focus.copy(f.ctl.pos); f.world.flora.group.visible = false; if (f.weapons.held !== 'Staff_Wanderer') f.weapons.take('Staff_Wanderer'); });
await cam(-Math.PI / 2 - 0.5, 0.1, 3.4); await W(1500);
await p.evaluate(() => window.__fw.weapons.toggleDraw());
for (let i = 0; i < 6; i++) { await W(90); await freeze(true); await W(120); await shot('drawing ' + i); await freeze(false); }
await W(800); await shot('standing with it');
// walk: side-on frames
await p.keyboard.down('KeyW'); await W(1500);
for (let i = 0; i < 8; i++) { await freeze(true); await p.evaluate(() => { window.__fw.__yaw = window.__fw.cam.yaw; }); await cam(-Math.PI / 2, 0.08, 3.4); await W(250); await shot('walking ' + i); await p.evaluate(() => { window.__fw.cam.yaw = window.__fw.__yaw; }); await freeze(false); await W(120); }
await p.keyboard.down('ShiftLeft'); await W(1500);
for (let i = 0; i < 2; i++) { await freeze(true); await p.evaluate(() => { window.__fw.__yaw = window.__fw.cam.yaw; }); await cam(-Math.PI / 2, 0.08, 3.6); await W(250); await shot('running ' + i); await p.evaluate(() => { window.__fw.cam.yaw = window.__fw.__yaw; }); await freeze(false); await W(150); }
await p.keyboard.up('ShiftLeft'); await p.keyboard.up('KeyW'); await W(1600);
// the map with the staff in hand
await p.keyboard.press('KeyM');
for (let i = 0; i < 9; i++) { await W(450); await shot('map ' + i + ' busy=' + (await p.evaluate(() => window.__fw.mapScroll.busy))); }
console.log(errs.slice(0, 6).join('\n') || 'no errors');
await b.close();
