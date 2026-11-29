// Frame time with systems switched off one by one (headless; relative numbers matter)
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'], protocolTimeout: 600000 });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
await p.goto('http://localhost:5173/?scale=1', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 240000 });
const where = process.argv[2] ? JSON.parse(process.argv[2]) : [-62, 352];
await p.evaluate(([x, z]) => { const f = window.__fw; f.ctl.spawn(x, z, f.world, 0); f.cam.focus.copy(f.ctl.pos); }, where);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await p.evaluate(() => { window.__frames = 0; const t = () => { window.__frames++; requestAnimationFrame(t); }; requestAnimationFrame(t); });
const frames = () => p.evaluate(() => window.__frames);
async function fps(name) { await wait(1500); const a = await frames(), t = Date.now(); await wait(3000); const c = await frames(); console.log(name.padEnd(18), ((c - a) / ((Date.now() - t) / 1000)).toFixed(1), 'fps'); }
const steps = [
  ['all', () => {}],
  ['no env refresh', () => { const f = window.__fw, u = f.dayNight.update.bind(f.dayNight); f.dayNight.update = (dt, o) => { f.dayNight.envT = 1e9; return u(dt, o); }; }],
  ['no worm', () => { const w = window.__fw.world.worms; w.body.visible = w.head.visible = w.sand.visible = false; w.update = () => {}; }],
  ['no scorpions', () => { const s = window.__fw.world.scorpions; s.list.forEach((q) => (q.root.visible = false)); s.update = () => null; }],
  ['no floating', () => { window.__fw.world.floating.group.visible = false; }],
  ['no far', () => { window.__fw.world.far.mesh.visible = false; }],
  ['no clouds', () => { window.__fw.flags.clouds = false; }],
  ['no terrain', () => { window.__fw.world.terrain.group.visible = false; }],
  ['no sea', () => { window.__fw.world.ocean.group.visible = false; }],
];
for (const [n, f] of steps) { await p.evaluate(f); await fps(n); }
await b.close();
