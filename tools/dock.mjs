// Walk up the landing stage onto the airship, take the helm, fly off, let go, and watch it come home.
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errs.push(m.text()); });
await p.goto('http://localhost:5173/?scale=1', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const only = process.argv[2] || 'all';
const state = () => p.evaluate(() => { const f = window.__fw, a = f.world.airship, c = f.ctl; return { pos: [c.pos.x, c.pos.y, c.pos.z].map((v) => +v.toFixed(2)), deck: +a.deckWorldY().toFixed(2), onDeck: a.onDeck(c.pos), onDock: a.onDock(c.pos), berthed: a.berthed, ship: [a.S.pos.x, a.S.pos.y, a.S.pos.z].map((v) => +v.toFixed(1)), thr: +a.S.throttle.toFixed(2), piloted: a.S.piloted }; });
const dockPt = (x, y, z) => p.evaluate(([x, y, z]) => { const f = window.__fw, a = f.world.airship, V = f.camera.position.constructor; const k = a.dock.getObjectByName('Dock_Stairs').scale.z; const w = a.dock.localToWorld(new V(x, y, z === 'foot' ? -2.8 - 6 * k - 1.2 : z)); return [w.x, w.y, w.z]; }, [x, y, z]);
// walk toward a world point, steering the camera, until close or timeout
async function walkTo(t, ms, stop = 0.4) {
  await p.keyboard.down('KeyW');
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const d = await p.evaluate(([x, z]) => { const f = window.__fw; const dx = x - f.ctl.pos.x, dz = z - f.ctl.pos.z; f.cam.yaw = Math.atan2(-dx, -dz); f.cam.pitch = 0.25; return Math.hypot(dx, dz); }, [t[0], t[2]]);
    if (d < stop) break;
    await wait(120);
  }
  await p.keyboard.up('KeyW'); await wait(300);
}
const shot = async (n, camSet) => { if (camSet) await p.evaluate(camSet); await wait(700); await p.screenshot({ path: `tools/out/dock_${n}.png` }); };
// overview of the berth
await p.evaluate(() => { const f = window.__fw, a = f.world.airship, V = f.camera.position.constructor; const o = a.dock.localToWorld(new V(5, 0, -14)); f.ctl.spawn(o.x, o.z, f.world, 0); });
await wait(1200);
await shot('0_overview', () => { const f = window.__fw, a = f.world.airship; const c = a.dock.position; const dx = c.x - f.ctl.pos.x, dz = c.z - f.ctl.pos.z; f.cam.yaw = Math.atan2(-dx, -dz) + 0.25; f.cam.pitch = 0.12; f.cam.distT = f.cam.dist = 9; });
// the foot of the stairs, then up
const foot = await dockPt(0, 0, 'foot');
await p.evaluate(([x, z]) => { const f = window.__fw; f.ctl.spawn(x, z, f.world, 0); f.cam.focus.copy(f.ctl.pos); f.cam.distT = f.cam.dist = 4.6; }, [foot[0], foot[2]]);
await wait(800); console.log('foot', JSON.stringify(await state()));
const top = await dockPt(0, 0.1, -1.4);
await walkTo(top, 9000, 0.5); console.log('on stage', JSON.stringify(await state()));
await shot('1_stage');
const deckPt = await p.evaluate(() => { const f = window.__fw, a = f.world.airship, V = f.camera.position.constructor; const w = a.toWorld(new V(0.7, a.DECK_Y, 0.2)); return [w.x, w.y, w.z]; });
await walkTo(deckPt, 5000, 0.4); console.log('aboard', JSON.stringify(await state()));
await shot('2_deck', () => { const f = window.__fw; f.cam.yaw += 2.4; f.cam.pitch = 0.2; });
// look at the wheel and the door close up
await p.evaluate(() => { const f = window.__fw, a = f.world.airship, V = f.camera.position.constructor; const w = a.toWorld(new V(0.6, a.DECK_Y, -0.6)); f.ctl.pos.copy(w); f.cam.focus.copy(w); f.cam.yaw = a.faceToward(new V(1, 0, 0.6)); f.cam.pitch = 0.1; f.cam.distT = f.cam.dist = 3.2; });
await shot('3_wheel');
// walk to the door: it should swing in on its hinge
const doorPt = await p.evaluate(() => { const f = window.__fw, a = f.world.airship, V = f.camera.position.constructor; const w = a.toWorld(new V(-1.0, a.DECK_Y, -0.4)); return [w.x, w.y, w.z]; });
await walkTo(doorPt, 3000, 0.3);
await shot('4_door', () => { const f = window.__fw, a = f.world.airship, V = f.camera.position.constructor; f.cam.yaw = a.faceToward(new V(1, 0, -0.5)); f.cam.pitch = 0.15; f.cam.distT = f.cam.dist = 3.0; });
if (only === 'walk') { console.log(errs.slice(0, 5).join('\n') || 'no errors'); await b.close(); process.exit(0); }
// take the helm, fly off
await p.evaluate(() => { const f = window.__fw, a = f.world.airship; f.ctl.pos.copy(a.helmWorld()); });
await wait(300); await p.keyboard.press('KeyF'); await wait(1600); console.log('helm', JSON.stringify(await state()));
await p.keyboard.down('KeyW'); await p.keyboard.down('KeyE'); await wait(5000); await p.keyboard.up('KeyE');
await p.keyboard.down('KeyD'); await wait(3500); await p.keyboard.up('KeyD');
await shot('5_flying'); console.log('flying', JSON.stringify(await state()));
await p.keyboard.up('KeyW');
// close-up of a swinging lantern from the deck
await p.keyboard.press('KeyF'); await wait(600);
await shot('6_lantern', () => { const f = window.__fw, a = f.world.airship, V = f.camera.position.constructor; const w = a.toWorld(new V(-2.0, a.DECK_Y, -0.9)); f.ctl.pos.copy(w); f.cam.focus.copy(w); f.cam.yaw = a.faceToward(new V(-0.3, 0, 1)); f.cam.pitch = -0.15; f.cam.distT = f.cam.dist = 2.4; });
// let go and wait for it to come home
for (let i = 0; i < 12; i++) { await wait(5000); const s = await state(); console.log('homing', JSON.stringify(s)); if (s.berthed) break; }
await wait(1500);
await shot('7_home', () => { const f = window.__fw, a = f.world.airship, V = f.camera.position.constructor; const o = a.dock.localToWorld(new V(6, 0, -12)); f.ctl.spawn(o.x, o.z, f.world, 0); const c = a.dock.position; const dx = c.x - f.ctl.pos.x, dz = c.z - f.ctl.pos.z; f.cam.yaw = Math.atan2(-dx, -dz) + 0.25; f.cam.pitch = 0.12; f.cam.distT = f.cam.dist = 9; f.cam.focus.copy(f.ctl.pos); });
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
