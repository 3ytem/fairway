// Journeys and death: the title's lanterns, choosing a mode, a lit lantern, dying (Wayfarer: the bundle stays
// behind with its light), walking back to it. node tools/journey.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 1200, height: 750 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const ready = () => p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 240000 });
await p.goto('http://localhost:5173/?scale=1&hour=15', { waitUntil: 'load', timeout: 120000 });
await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('fairway.slot') || k === 'fairway.state') localStorage.removeItem(k); });
await p.reload({ waitUntil: 'load' }); await ready(); await W(3000);
await p.screenshot({ path: `tools/out/journey_${tag}_0_title.png` });
await p.click('#title .slot[data-i="0"]'); await W(600);
await p.hover('#title .m[data-k="wayfarer"]'); await W(400);
await p.screenshot({ path: `tools/out/journey_${tag}_1_modes.png` });
await Promise.all([p.waitForNavigation({ waitUntil: 'load' }), p.click('#title .m[data-k="wayfarer"]')]);
await ready(); await W(3000);
await p.screenshot({ path: `tools/out/journey_${tag}_2_lit.png` });
await p.click('#title .slot[data-i="0"]'); await W(2500);
const st0 = await p.evaluate(() => { const L = window.__fw_life; return { mode: L.mode, hp: L.hp, gold: L.gold }; });
console.log('started', JSON.stringify(st0));
// take a staff, get hurt, then die
await p.evaluate(() => { const f = window.__fw; if (f.weapons.held !== 'Staff_Wanderer') f.weapons.take('Staff_Wanderer'); window.__fw_life.hurt(60); });
await W(600); await p.screenshot({ path: `tools/out/journey_${tag}_3_hurt.png` });
const before = await p.evaluate(() => { const c = window.__fw.ctl.pos; return [c.x, c.z]; });
await p.evaluate(() => { const f = window.__fw; f.ctl.spawn(f.ctl.pos.x + 30, f.ctl.pos.z, f.world, 0); window.__fw_life.hurt(999); });
await W(4500);
const st1 = await p.evaluate(() => { const L = window.__fw_life, c = window.__fw.ctl.pos; return { hp: L.hp, bundle: L.s.bundle, held: window.__fw.weapons.held, pos: [c.x, c.z], deaths: L.s.deaths }; });
console.log('after death', JSON.stringify(st1));
await p.evaluate(() => { const f = window.__fw, B = window.__fw_life.s.bundle; f.ctl.spawn(B.x + 6, B.z, f.world, -Math.PI / 2); f.cam.focus.copy(f.ctl.pos); f.cam.yaw = f.ctl.yaw + Math.PI; f.cam.pitch = 0.15; });
await W(1500); await p.screenshot({ path: `tools/out/journey_${tag}_4_bundle.png` });
await p.evaluate(() => { const f = window.__fw, B = window.__fw_life.s.bundle; f.ctl.spawn(B.x, B.z, f.world, 0); });
await W(800);
const st2 = await p.evaluate(() => ({ bundle: window.__fw_life.s.bundle, held: window.__fw.weapons.held }));
console.log('recovered', JSON.stringify(st2));
console.log(errs.slice(0, 6).join('\n') || 'no errors');
await b.close();
