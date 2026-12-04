// What each system costs: frame time (vsync off, fixed render scale) with each one switched off in turn.
// node tools/ablate.mjs [x z yaw] — W/H viewport, SCALE render scale (default 1), RUN=1 to run forward
import puppeteer from 'puppeteer-core';
const [X, Z, YAW] = (process.argv.slice(2).length ? process.argv.slice(2) : ['0', '14', '3.14']).map(Number);
const W = +(process.env.W || 1280), H = +(process.env.H || 720);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const p = await b.newPage(); await p.setViewport({ width: W, height: H });
p.on('pageerror', (e) => console.log('page error:', e.message));
await p.goto(`http://localhost:5173/?fresh&scale=${process.env.SCALE || 1}`, { waitUntil: 'load', timeout: 120000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(([x, z, yaw]) => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw; f.ctl.spawn(x, z, f.world, yaw); f.cam.yaw = yaw + Math.PI; f.cam.pitch = 0.1; f.cam.focus.copy(f.ctl.pos); }, [X, Z, YAW]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(4000);
if (process.env.RUN) { await p.keyboard.down('ShiftLeft'); await p.keyboard.down('KeyW'); }
// mean frame interval over 2 s (ms), and calls / tris of the last frame
const measure = () => p.evaluate(() => new Promise((res) => {
  const iv = []; let last = performance.now(); const t0 = last;
  const step = () => { const t = performance.now(); iv.push(t - last); last = t; if (t - t0 < 2000) requestAnimationFrame(step); else {
    iv.shift(); iv.sort((a, b) => a - b); const m = iv.slice(0, Math.floor(iv.length * 0.9)); const i = window.__fw.renderer.info.render;
    res({ ms: m.reduce((a, b) => a + b, 0) / m.length, calls: i.calls, tris: i.triangles }); } };
  requestAnimationFrame(step);
}));
const base = await measure();
console.log(`base: ${base.ms.toFixed(2)} ms (${Math.round(1000 / base.ms)} fps)  ${base.calls} calls  ${(base.tris / 1000).toFixed(0)}k tris`);
const T = {
  'shadows': ['f.renderer.shadowMap.autoUpdate=false; f.renderer.shadowMap.needsUpdate=false', 'f.renderer.shadowMap.autoUpdate=true'],
  'reflection pass': ['f.flags.reflections=false', 'f.flags.reflections=true'],
  'clouds': ['f.flags.clouds=false', 'f.flags.clouds=true'],
  'water pass': ['f.__ws=f.world.waterScene; f.world.waterScene=null', 'f.world.waterScene=f.__ws'],
  'grass/flora': ['f.world.flora.group.visible=false', 'f.world.flora.group.visible=true'],
  'terrain': ['f.world.terrain.group.visible=false', 'f.world.terrain.group.visible=true'],
  'sky': ['f.world.sky.visible=false', 'f.world.sky.visible=true'],
  'town': ['f.world.town && (f.world.town.group.visible=false)', 'f.world.town && (f.world.town.group.visible=true)'],
  'hero': ['f.hero.root.visible=false', 'f.hero.root.visible=true'],
  'airship': ['f.world.airship && (f.world.airship.group||f.world.airship.root) && ((f.world.airship.group||f.world.airship.root).visible=false)', 'f.world.airship && (f.world.airship.group||f.world.airship.root) && ((f.world.airship.group||f.world.airship.root).visible=true)'],
  'props': ['f.world.props && (f.world.props.group.visible=false)', 'f.world.props && (f.world.props.group.visible=true)'],
  'fft update': ['f.__fu=f.world.fft.update; f.world.fft.update=()=>{}', 'f.world.fft.update=f.__fu'],
  'interact update': ['f.__iu=f.world.interact.update; f.world.interact.update=()=>{}', 'f.world.interact.update=f.__iu'],
};
for (const [k, [off, on]] of Object.entries(T)) {
  try { await p.evaluate(`(()=>{const f=window.__fw; ${off}})()`); } catch (e) { console.log(k, 'n/a', e.message.split('\n')[0]); continue; }
  await wait(600);
  const m = await measure();
  console.log(`${k.padEnd(18)} saves ${(base.ms - m.ms).toFixed(2).padStart(6)} ms  -> ${m.ms.toFixed(2)} ms  (${m.calls} calls ${(m.tris / 1000).toFixed(0)}k)`);
  await p.evaluate(`(()=>{const f=window.__fw; ${on}})()`);
  await wait(400);
}
// all post off: just the scene to the screen
await p.evaluate(() => { const f = window.__fw; f.__pr = f.post.render; f.post.render = function (s, c) { this.r.setRenderTarget(null); this.r.render(s, c); }; });
await wait(600); const m = await measure();
console.log(`${'post (all)'.padEnd(18)} saves ${(base.ms - m.ms).toFixed(2).padStart(6)} ms  -> ${m.ms.toFixed(2)} ms`);
await b.close();
