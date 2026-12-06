// Water: wade in, swim (wake), come out soaked and dripping. node tools/wet.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 1000, height: 650 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.goto('http://localhost:5173/?scale=1&hour=15&fresh', { waitUntil: 'load', timeout: 120000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 240000 });
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
const W = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const shot = async (l) => { await p.screenshot({ path: `tools/out/wet_${tag}_${n}.png` }); console.log(n++, l, await p.evaluate(() => window.__fw_wet.wet.toFixed(2))); };
const view = (y, pi, d) => p.evaluate(([y, pi, d]) => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + y; f.cam.pitch = pi; f.cam.distT = f.cam.dist = d; f.cam.idleT = -1e9; }, [y, pi, d]);
// at the water's edge, facing the sea (find the nearest sea from the spawn)
await p.evaluate(() => { const f = window.__fw, D = f.world.D, z = f.world.meta.zones.beach; let best = null; for (let a = 0; a < 6.28 && !best; a += 0.1) for (let r = 2; r < 200; r += 2) { const x = z[0] + Math.cos(a) * r, zz = z[1] + Math.sin(a) * r; if (D.h(x, zz) < -2) { best = [x, zz, a]; break; } } const yaw = Math.atan2(Math.cos(best[2]), Math.sin(best[2])); f.ctl.spawn(z[0], z[1], f.world, Math.atan2(best[0] - z[0], best[1] - z[1])); f.cam.focus.copy(f.ctl.pos); });
await W(1200); await view(2.6, 0.1, 4); await W(500); await shot('dry');
await p.keyboard.down('KeyW'); await W(6000); await view(2.4, 0.12, 5); await W(300); await shot('swimming');
await p.keyboard.up('KeyW');
await p.evaluate(() => { const f = window.__fw; f.ctl.yaw += Math.PI; });
await p.keyboard.down('KeyS'); await W(200); await p.keyboard.up('KeyS');
await p.evaluate(() => { const f = window.__fw; f.cam.yaw = f.ctl.yaw; });
await p.keyboard.down('KeyW'); await W(7000); await p.keyboard.up('KeyW'); await W(600);
await view(0.4, 0.08, 3.2); await W(400); await shot('out, soaked');
console.log(errs.slice(0, 6).join('\n') || 'no errors');
await b.close();
