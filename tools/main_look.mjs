// The mainland: teleport by debug place name and look around -> tools/out/ml_<i>.png
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('404')) errs.push(m.text().slice(0, 300)); });
await p.goto('http://localhost:5173/?scale=1&hour=' + (process.argv[3] || '15'), { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 240000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); window.__fw.dayNight.speed = 0; });
// views: [x, z, camYaw, pitch, dist]
const views = JSON.parse(process.argv[2]);
for (let i = 0; i < views.length; i++) {
  const [x, z, yaw, pitch, d, onFloat] = views[i];
  await p.evaluate(([x, z, yaw, pitch, d, onFloat]) => { const f = window.__fw; f.ctl.spawn(x, z, f.world, 0); if (onFloat) { const y = f.world.floating.heightAt(x, z); if (y != null) { f.ctl.pos.y = y; f.ctl.vel.set(0, 0, 0); } } f.ctl.grounded = true; f.cam.yaw = yaw; f.cam.pitch = pitch; f.cam.distT = f.cam.dist = d; f.cam.focus.copy(f.ctl.pos); }, [x, z, yaw, pitch, d, onFloat]);
  await new Promise((r) => setTimeout(r, 3500));
  await p.screenshot({ path: `tools/out/ml_${i}.png` });
  console.log(i, await p.evaluate(() => { const f = window.__fw; return [f.ctl.pos.x, f.ctl.pos.y, f.ctl.pos.z].map((v) => v.toFixed(0)).join(',') + ' fps~' + (f.renderer.info.render.calls); }));
}
console.log(errs.slice(0, 8).join('\n') || 'no errors');
await b.close();
