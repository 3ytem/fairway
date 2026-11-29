import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errs.push(m.text()); });
await p.goto('http://localhost:5173/?scale=1', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const state = () => p.evaluate(() => { const f = window.__fw, a = f.world.airship, c = f.ctl; return { pos: [c.pos.x, c.pos.y, c.pos.z].map((v) => +v.toFixed(1)), deck: +a.deckWorldY().toFixed(1), onDeck: a.onDeck(c.pos), ship: [a.S.pos.x, a.S.pos.y, a.S.pos.z].map((v) => +v.toFixed(1)), thr: +a.S.throttle.toFixed(2), piloted: a.S.piloted, w: Object.entries(f.hero.w).filter(([, v]) => v > 0.1).map(([k, v]) => k + ':' + v.toFixed(2)).join(' ') }; });
// stand at the ladder
await p.evaluate(() => { const f = window.__fw, a = f.world.airship, V = f.camera.position.constructor; const o = a.toWorld(new V(2.1, 0, -2.9)); f.ctl.spawn(o.x, o.z, f.world, a.faceToward(new V(0, 0, 1))); f.cam.yaw = f.ctl.yaw + Math.PI + 0.6; f.cam.pitch = 0.15; f.cam.distT = 5; f.cam.focus.copy(f.ctl.pos); });
await wait(1500); console.log('at ladder', JSON.stringify(await state()));
await p.screenshot({ path: 'tools/out/fly0.png' });
await p.keyboard.press('KeyF'); await wait(1300); await p.screenshot({ path: 'tools/out/fly1.png' }); console.log('climbing', JSON.stringify(await state()));
await wait(2000); console.log('top', JSON.stringify(await state()));
// walk toward the wheel (aft)
await p.evaluate(() => { const f = window.__fw, a = f.world.airship; const h = a.helmWorld(); const dx = h.x - f.ctl.pos.x, dz = h.z - f.ctl.pos.z; f.cam.yaw = Math.atan2(-dx, -dz); f.cam.pitch = 0.3; });
await p.keyboard.down('KeyW'); await wait(1800); await p.keyboard.up('KeyW'); await wait(500);
console.log('walked', JSON.stringify(await state())); await p.screenshot({ path: 'tools/out/fly2.png' });
// teleport to the helm area if the walk did not get there, then take the wheel
await p.evaluate(() => { const f = window.__fw, a = f.world.airship; const h = a.helmWorld(); if (Math.hypot(h.x - f.ctl.pos.x, h.z - f.ctl.pos.z) > 1.2) { f.ctl.pos.copy(h); } });
await wait(300); await p.keyboard.press('KeyF'); await wait(500); console.log('helm', JSON.stringify(await state()));
await p.keyboard.down('KeyE'); await p.keyboard.down('KeyW'); await wait(5000); await p.keyboard.up('KeyE');
await p.keyboard.down('KeyA'); await wait(4000); await p.keyboard.up('KeyA');
await p.screenshot({ path: 'tools/out/fly3.png' }); console.log('flying', JSON.stringify(await state()));
await wait(4000); await p.keyboard.up('KeyW');
await p.screenshot({ path: 'tools/out/fly4.png' }); console.log('flying2', JSON.stringify(await state()));
await p.keyboard.press('KeyF'); await wait(1500); console.log('left helm', JSON.stringify(await state()));
await p.screenshot({ path: 'tools/out/fly5.png' });
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
