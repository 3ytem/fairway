// Walk up to a scorpion nest and get chased -> tools/out/scorp_<i>.png
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('404')) errs.push(m.text().slice(0, 300)); });
await p.goto('http://localhost:5173/?scale=1&hour=15.5', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 240000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); window.__fw.dayNight.speed = 0; window.__fw.world.worms.W.cool = 1e9; });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const st = () => p.evaluate(() => { const f = window.__fw, S = f.world.scorpions.list; let best = null; for (const s of S) { const d = Math.hypot(s.pos.x - f.ctl.pos.x, s.pos.z - f.ctl.pos.z); if (!best || d < best.d) best = { d: +d.toFixed(1), mode: s.mode }; } return best; });
// stand 22 m from the first nest's first scorpion, facing it
await p.evaluate(() => { const f = window.__fw, s = f.world.scorpions.list[0]; f.ctl.spawn(s.pos.x + 20, s.pos.z + 8, f.world, 0); f.cam.focus.copy(f.ctl.pos); });
await wait(600);
const look = (d = 5.5, off = 0.5) => p.evaluate(([d, off]) => { const f = window.__fw, s = f.world.scorpions.list[0]; const dx = s.pos.x - f.ctl.pos.x, dz = s.pos.z - f.ctl.pos.z; f.cam.yaw = Math.atan2(-dx, -dz) + off; f.cam.pitch = 0.18; f.cam.distT = f.cam.dist = d; }, [d, off]);
for (let i = 0; i < 7; i++) { await look(i < 3 ? 7 : 4.5, 0.6); await wait(700); await p.screenshot({ path: `tools/out/scorp_${i}.png` }); console.log(i, JSON.stringify(await st())); }
console.log(errs.slice(0, 6).join('\n') || 'no errors');
await b.close();
