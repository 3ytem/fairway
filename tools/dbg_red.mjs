import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errs.push(m.text()); });
await p.goto('http://localhost:5173/?scale=1', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
const [x, z, yaw, pitch, d] = JSON.parse(process.argv[2]);
const variants = process.argv[3].split(',');
for (const v of variants) {
  await p.evaluate(([x, z, yaw, pitch, d, v]) => { const f = window.__fw; const w = f.world;
    w.fx.forEach((o) => (o.visible = v !== 'nofx')); w.fresh.visible = v !== 'nofresh'; w.ocean.group.visible = v !== 'noocean'; f.flags.clouds = v !== 'noclouds'; if (f.world.airship) f.world.airship.ship.visible = v !== 'noship';
    f.ctl.spawn(x, z, w, 0); f.cam.yaw = yaw; f.cam.pitch = pitch; f.cam.distT = d; f.cam.dist = d; f.cam.focus.copy(f.ctl.pos); }, [x, z, yaw, pitch, d, v]);
  await new Promise((r) => setTimeout(r, 2500));
  await p.screenshot({ path: `tools/out/red_${v}.png` });
  console.log(v, await p.evaluate(() => { const c = window.__fw.ctl.pos; return [c.x, c.y, c.z].map((a) => a.toFixed(1)).join(','); }));
}
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
