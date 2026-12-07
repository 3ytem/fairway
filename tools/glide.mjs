// The glider and the dash: sew the Wind rune, stand on a height, jump, open the wings, glide (cruise, dive, flare,
// dash, turn), land. Frames from the follow camera. node tools/glide.mjs [tag] [hour]
import puppeteer from 'puppeteer-core';
const TAG = process.argv[2] || 'glide', HOUR = +(process.argv[3] || 15);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 300000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 1000, height: 620 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(`http://localhost:5173/?fresh&scale=1&hour=${HOUR}`, { waitUntil: 'load', timeout: 180000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 300000 });
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
const W = (ms) => new Promise((r) => setTimeout(r, ms));
await p.evaluate(() => {
  const f = window.__fw; f.hero.runes.sew(0, 'wind');
  const z = f.world.meta.zones.mountain; f.ctl.spawn(z[0] - 160, z[1] + 120, f.world, -0.6); f.cam.focus.copy(f.ctl.pos);
  f.cam.yaw = f.ctl.yaw + Math.PI; f.cam.pitch = 0.15; f.cam.idleT = -1e9;
});
await W(1500);
const state = () => p.evaluate(() => { const c = window.__fw.ctl; return { y: +c.pos.y.toFixed(1), g: +window.__fw.world.groundHeight(c.pos.x, c.pos.z).toFixed(1), v: +(c.glideV || 0).toFixed(1), gliding: !!c.gliding, lift: +(c.lift || 0).toFixed(2), calls: window.__fw.renderer.info.render.calls }; });
const shot = async (n) => { await p.screenshot({ path: `tools/out/${TAG}_${n}.png` }); console.log(n, JSON.stringify(await state())); };
const key = async (k, ms) => { await p.keyboard.down(k); await W(ms); await p.keyboard.up(k); };
await p.keyboard.down('KeyW'); await p.keyboard.down('ShiftLeft'); await W(700);
await key('Space', 120); await W(350);
await key('Space', 100); await W(400); await shot('0_open');                 // wings out
await p.keyboard.up('ShiftLeft'); await p.keyboard.up('KeyW');
await W(1800); await shot('1_cruise');
console.log('DBG', JSON.stringify(await p.evaluate(() => { const H = window.__fw.hero; return { ikL: H.handIK.L && { w: H.handIK.L.w, p: H.handIK.L.p && [H.handIK.L.p.x, H.handIK.L.p.y, H.handIK.L.p.z].map(v => +v.toFixed(1)), local: H.handIK.L.local }, springs: H.springs.map(s => s.b.name), drive: !!H.drive, chest: (() => { const v = new window.__fw.camera.position.constructor(); H.bone('chest').getWorldPosition(v); return [v.x, v.y, v.z].map(x => +x.toFixed(1)); })(), cloakScale: H.bone('cloak_S.L')?.scale.y }; })));
console.log('SPAN', JSON.stringify(await p.evaluate(() => { const H = window.__fw.hero, V = window.__fw.camera.position.constructor; const g = (n, l) => { const b = H.bone(n); const v = new V(0, l, 0); b.updateMatrixWorld(true); return v.applyMatrix4(b.matrixWorld); };
  const L = g('cloak_S.L', 0.55), R = g('cloak_S.R', 0.55), hl = g('hand.L', 0), hr = g('hand.R', 0), c = g('chest', 0);
  return { cloakSpan: +L.distanceTo(R).toFixed(2), handSpan: +hl.distanceTo(hr).toFixed(2), cloakAboveChest: +(((L.y + R.y) / 2) - c.y).toFixed(2), spread: H.cloakSpread?.toFixed(2) }; })));
await p.evaluate(() => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + Math.PI + 1.2; f.cam.pitch = 0.3; f.cam.distT = f.cam.dist = 3.4; }); await W(250); await shot('1b_side');
await p.evaluate(() => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + Math.PI; f.cam.pitch = 0.55; f.cam.distT = f.cam.dist = 3.6; }); await W(250); await shot('1c_above');
await p.evaluate(() => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + Math.PI; f.cam.pitch = 0.15; f.cam.distT = f.cam.dist = 5.2; });
await p.keyboard.down('KeyW'); await W(1600); await shot('2_dive'); await p.keyboard.up('KeyW');
await p.keyboard.down('KeyS'); await W(1200); await shot('3_flare'); await p.keyboard.up('KeyS');
await key('KeyQ', 80); await W(150); await shot('4_dash');
await p.keyboard.down('KeyA'); await W(1500); await shot('5_bank'); await p.keyboard.up('KeyA');
await W(2500); await shot('6_later');
// ground dash
await p.evaluate(() => { const f = window.__fw, z = f.world.meta.zones.spawn; f.ctl.spawn(z[0], z[1], f.world, 0); f.cam.focus.copy(f.ctl.pos); f.cam.yaw = Math.PI * 0.5; });
await W(800); await p.keyboard.down('KeyW'); await W(300); await key('KeyQ', 60); await W(90); await shot('7_grounddash'); await p.keyboard.up('KeyW');
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
