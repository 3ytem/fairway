// Which system causes the hitches while running: long frames (>40 ms) over a run with each suspect patched out.
// node tools/hitch.mjs [x z yaw] — SECS per case (default 8)
import puppeteer from 'puppeteer-core';
const [X, Z, YAW] = (process.argv.slice(2).length ? process.argv.slice(2) : ['60', '120', '0']).map(Number);
const SECS = +(process.env.SECS || 8);
const cases = JSON.parse(process.env.CASES || 'null') || {
  'baseline': '',
  'no flora update': 'f.world.flora.update=()=>{}',
  'no interact': 'f.world.interact.update=()=>{}; f.world.interact.footprint=()=>{}; f.world.interact.splash=()=>{}',
  'no hero.onFoot': 'f.hero.onFoot=()=>{}',
  'no audio': 'f.__noaudio=1',
};
for (const [name, patch] of Object.entries(cases)) {
  const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000,
    args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
  p.on('pageerror', (e) => console.log('page error:', e.message));
  await p.goto('http://localhost:5173/?fresh&scale=1', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
  await p.evaluate(`(()=>{const f=window.__fw; document.getElementById('overlay').classList.add('hidden'); f.ctl.spawn(${X}, ${Z}, f.world, ${YAW}); f.cam.yaw=${YAW}+Math.PI; f.cam.pitch=0.1; f.cam.focus.copy(f.ctl.pos); ${patch}})()`);
  await new Promise((r) => setTimeout(r, 3000));
  await p.evaluate(() => { window.__long = []; let last = performance.now(); const t = () => { const n = performance.now(); if (n - last > 40) window.__long.push(Math.round(n - last)); last = n; requestAnimationFrame(t); }; requestAnimationFrame(t); });
  await p.keyboard.down('ShiftLeft'); await p.keyboard.down('KeyW');
  await new Promise((r) => setTimeout(r, SECS * 1000));
  const long = await p.evaluate(() => window.__long);
  console.log(name.padEnd(18), long.length, 'long frames:', long.join(' '));
  await b.close();
}
