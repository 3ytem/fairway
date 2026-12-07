// Riding up close: the rider's legs round the barrel (feet in the stirrups), the reins (W trot, Shift gallop, A/D
// turn, S brake, Space jump). node tools/ride2.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 300000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 1000, height: 620 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://localhost:5173/?scale=1&hour=15&fresh', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 300000 });
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const view = (y, pi, d) => p.evaluate(([y, pi, d]) => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + y; f.cam.pitch = pi; f.cam.distT = f.cam.dist = d; f.cam.idleT = -1e9; }, [y, pi, d]);
const st = () => p.evaluate(() => { const f = window.__fw, M = f.world.mounts.riding; if (!M) return null; const H = f.hero, V = f.camera.position.constructor, g = (n) => { const v = new V(); H.bone(n).getWorldPosition(v); return v; };
  const L = g('foot.L'), R = g('foot.R'), c = M.root.position, side = new V(Math.cos(M.yaw), 0, -Math.sin(M.yaw));
  return { speed: +M.speed.toFixed(1), turn: +(M.turn || 0).toFixed(2), air: !!M.air, footOutL: +L.clone().sub(c).dot(side).toFixed(2), footOutR: +R.clone().sub(c).dot(side).toFixed(2), footY: +(L.y - c.y).toFixed(2) }; });
let n = 0; const shot = async (l) => { await p.screenshot({ path: `tools/out/ride2_${tag}_${n}.png` }); console.log(n++, l, JSON.stringify(await st())); };
await p.evaluate(() => { const f = window.__fw; window.__fw_life?.addGold?.(500); const h = f.world.mounts.horses.reduce((a, c) => (c.pos.distanceTo(f.ctl.pos) < a.pos.distanceTo(f.ctl.pos) ? c : a)); f.ctl.spawn(h.pos.x + 1.4, h.pos.z, f.world, -Math.PI / 2); f.cam.focus.copy(f.ctl.pos); });
await W(1200); await p.keyboard.press('KeyF'); await W(1500);
await view(Math.PI / 2, 0.08, 3.6); await W(600); await shot('mounted side');
await view(Math.PI, 0.15, 4); await W(400); await shot('mounted back');
await p.keyboard.down('KeyW'); await W(2200); await view(Math.PI / 2, 0.08, 5); await W(250); await shot('trot');
await p.keyboard.down('ShiftLeft'); await W(2500); await shot('gallop');
await p.keyboard.down('KeyA'); await W(900); await view(Math.PI, 0.2, 7); await W(200); await shot('gallop turning'); await p.keyboard.up('KeyA');
await p.keyboard.press('Space'); await W(250); await view(Math.PI / 2, 0.1, 7); await W(100); await shot('jump');
await p.keyboard.up('ShiftLeft'); await p.keyboard.up('KeyW'); await p.keyboard.down('KeyS'); await W(1200); await shot('brake'); await p.keyboard.up('KeyS');
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
