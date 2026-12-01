// where the time goes: frame interval and the CPU time of each system per frame, at a few spots, with the
// town / worms / scorpions / grass switched off in turn: node tools/lag.mjs
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
await p.goto('http://localhost:5173/?scale=1&fresh', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const measure = () => p.evaluate(() => new Promise((res) => {
  const f = window.__fw, iv = []; let last = performance.now(); const t0 = last, worst = [];
  const step = () => { const t = performance.now(); iv.push(t - last); last = t; if (t - t0 < 2500) requestAnimationFrame(step); else {
    iv.sort((a, b) => a - b); const i = f.renderer.info.render;
    res(`fps ${Math.round(1000 / (iv.reduce((a, b) => a + b, 0) / iv.length))}  p50 ${iv[iv.length >> 1].toFixed(1)}ms  p95 ${iv[Math.floor(iv.length * 0.95)].toFixed(1)}ms  max ${iv[iv.length - 1].toFixed(0)}ms  calls ${i.calls} tris ${(i.triangles / 1000).toFixed(0)}k`); } };
  requestAnimationFrame(step);
}));
for (const [name, x, z, yaw] of [['spawn', 0, 14, Math.PI], ['town square', 125, 192, Math.PI / 2], ['town again', 125, 192, Math.PI / 2], ['outside town', 40, 190, Math.PI / 2], ['dunes', 285, 0, 0]]) {
  await p.evaluate(([x, z, yaw]) => { const f = window.__fw; f.ctl.spawn(x, z, f.world, yaw); f.cam.yaw = yaw + Math.PI; f.cam.pitch = 0.1; f.cam.focus.copy(f.ctl.pos); }, [x, z, yaw]);
  await wait(2500);
  console.log(name.padEnd(14), await measure());
}
// in the square, switch things off in turn
await p.evaluate(() => { const f = window.__fw; f.ctl.spawn(125, 192, f.world, Math.PI / 2); f.cam.yaw = Math.PI / 2 + Math.PI; f.cam.focus.copy(f.ctl.pos); });
await wait(2000);
for (const [k, off, on] of [['no town', 'f.world.town.group.visible=false', 'f.world.town.group.visible=true'], ['worms paused', 'f.world.worms.paused=true; f.world.worms.body.visible=false', 'f.world.worms.paused=false'],
  ['no shadows', 'f.renderer.shadowMap.enabled=false', 'f.renderer.shadowMap.enabled=true'], ['no clouds', 'f.flags.clouds=false', 'f.flags.clouds=true']]) {
  await p.evaluate(`(()=>{const f=window.__fw; ${off}})()`); await wait(800);
  console.log(k.padEnd(14), await measure());
  await p.evaluate(`(()=>{const f=window.__fw; ${on}})()`);
}
// walking across the grass (refills) in the meadow
await p.evaluate(() => { const f = window.__fw; f.ctl.spawn(60, 120, f.world, 0); });
await p.keyboard.down('ShiftLeft'); await p.keyboard.down('KeyW'); await wait(500);
console.log('running', await measure());
await p.keyboard.up('KeyW'); await p.keyboard.up('ShiftLeft');
await b.close();
