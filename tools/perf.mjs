// Measures fps with each system disabled in turn (fixed 100% scale).
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
await p.goto('http://localhost:5173/?scale=1', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw; f.ctl.spawn(-62, 345, f.world, 0); f.cam.yaw = Math.PI * 0.85; f.cam.pitch = 0.12; });
const measure = async () => { await new Promise((r) => setTimeout(r, 1500)); return p.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else res(Math.round(n / ((performance.now() - t0) / 1000))); }; requestAnimationFrame(f); })); };
console.log('all on:', await measure());
const tests = {
  'no clouds': 'f.flags.clouds=false', 'no grass': 'f.world.grass.group.visible=false', 'no ocean': 'f.world.ocean.group.visible=false',
  'no terrain': 'f.world.terrain.group.visible=false', 'no far': 'f.world.far.mesh.visible=false', 'no shadows': 'f.renderer.shadowMap.enabled=false',
};
for (const [k, js] of Object.entries(tests)) {
  await p.evaluate(`(()=>{const f=window.__fw; ${js}})()`);
  console.log(k + ':', await measure());
  await p.evaluate(`(()=>{const f=window.__fw; f.flags.clouds=true; f.world.grass.group.visible=true; f.world.ocean.group.visible=true; f.world.terrain.group.visible=true; f.world.far.mesh.visible=true; f.renderer.shadowMap.enabled=true;})()`);
}
await p.evaluate(`(()=>{const f=window.__fw; f.flags.clouds=false; f.world.grass.group.visible=false; f.world.ocean.group.visible=false; f.world.terrain.group.visible=false; f.world.far.mesh.visible=false;})()`);
console.log('only post+char+sky:', await measure());
await b.close();
