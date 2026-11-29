// look at the trail of prints behind the traveler: node tools/trail.mjs [island|dunes] [tag]
import puppeteer from 'puppeteer-core';
const where = process.argv[2] || 'dunes', tag = process.argv[3] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
await p.goto('http://localhost:5173/?scale=1&hour=9', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate((where) => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw; f.world.worms = null; f.world.scorpions = null;
  const s = where === 'dunes' ? [f.world.meta2.wormGrounds[0][0] + 40, f.world.meta2.wormGrounds[0][1] + 30] : [f.world.meta.spawn[0], f.world.meta.spawn[2]];
  f.ctl.spawn(s[0], s[1], f.world, where === 'dunes' ? 1.2 : Math.PI * 0.95); f.cam.focus.copy(f.ctl.pos); }, where);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(1000);
await p.keyboard.down('KeyW'); await wait(1800);
// mid-stride, from the side and low: the kicked sand
await p.evaluate(() => { const f = window.__fw, V = f.camera.position.constructor; const t = f.ctl.pos.clone().add(new V(0, 0.4, 0)); f.cam.override = { dist: 2.2, height: 0, target: t }; f.cam.yaw = f.ctl.yaw + 1.5; f.cam.pitch = 0.08; f.cam.distT = f.cam.dist = 2.2; f.__t = setInterval(() => { f.cam.override.target.copy(f.ctl.pos).add(new V(0, 0.4, 0)); }, 16); });
await wait(250); await p.screenshot({ path: `tools/out/trail_${tag}_0.png` }); await wait(180); await p.screenshot({ path: `tools/out/trail_${tag}_1.png` });
await p.keyboard.up('KeyW'); await wait(600);
// the trail behind
await p.evaluate(() => { const f = window.__fw, V = f.camera.position.constructor; clearInterval(f.__t); const back = new V(-Math.sin(f.ctl.yaw), 0, -Math.cos(f.ctl.yaw)); const t = f.ctl.pos.clone().addScaledVector(back, 1.8); f.cam.override = { dist: 3.2, height: 0, target: t }; f.cam.yaw = f.ctl.yaw + 0.9; f.cam.pitch = 0.75; f.cam.distT = f.cam.dist = 3.2; });
await wait(500); await p.screenshot({ path: `tools/out/trail_${tag}_2.png` });
await p.evaluate(() => { const f = window.__fw; f.cam.override.dist = f.cam.distT = f.cam.dist = 1.4; f.cam.pitch = 1.0; });
await wait(400); await p.screenshot({ path: `tools/out/trail_${tag}_3.png` });
await b.close();
