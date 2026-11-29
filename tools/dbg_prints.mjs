import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('http://localhost:5173/?scale=1', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw; f.ctl.spawn(-40, 334, f.world, Math.PI * 0.5); f.cam.yaw = Math.PI * 0.5 + 0.6; f.cam.pitch = 1.0; f.cam.distT = 4; });
await new Promise((r) => setTimeout(r, 1000));
const samples = [];
await p.keyboard.down('KeyW');
for (let i = 0; i < 12; i++) {
  await new Promise((r) => setTimeout(r, 120));
  samples.push(await p.evaluate(() => { const f = window.__fw; const v = new f.camera.position.constructor(); const out = {}; for (const s of ['L', 'R']) { f.hero.bone('foot.' + s).getWorldPosition(v); out[s] = +(v.y - f.ctl.pos.y).toFixed(3); } return [out.L, out.R, window.__fw_steps, f.ctl.grounded, +f.ctl.speed.toFixed(2)]; }));
}
await p.keyboard.up('KeyW');
await new Promise((r) => setTimeout(r, 400));
console.log(JSON.stringify(samples));
console.log(JSON.stringify(await p.evaluate(() => {
  const f = window.__fw, r = f.renderer, it = f.world.interact, px = f.ctl.pos;
  const u = ((px.x / 64) % 1 + 1) % 1, v = ((px.z / 64) % 1 + 1) % 1;
  const X = Math.max(0, Math.floor(u * 2048) - 60), Y = Math.max(0, Math.floor(v * 2048) - 60);
  const out = new Uint8Array(120 * 120 * 4); r.readRenderTargetPixels(it.prints, X, Y, 120, 120, out);
  let mx = 0, n = 0; for (let i = 0; i < out.length; i += 4) { if (out[i] > mx) mx = out[i]; if (out[i] > 20) n++; }
  return { maxR: mx, texelsMarked: n, steps: window.__fw_steps, surf: f.world.surfaceAt(px.x, px.z) };
})));
await b.close();
