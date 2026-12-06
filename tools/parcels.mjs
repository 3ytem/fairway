// The five kinds of parcel in a row, close up. node tools/parcels.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 1100, height: 600 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://localhost:5173/?scale=1&hour=15&fresh', { waitUntil: 'load', timeout: 120000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 240000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); window.__fw.hero.root.visible = false; });
await new Promise((r) => setTimeout(r, 2500));
await p.evaluate(() => {
  const f = window.__fw, D = f.delivery, cam = f.camera, dir = cam.getWorldDirection(cam.position.clone()), side = dir.clone().cross(cam.up).normalize();
  const c = cam.position.clone().addScaledVector(dir, 2.6);
  ['letters', 'parcel', 'fragile', 'heavy', 'urgent'].forEach((k, i) => { const q = D.makeParcel(i % 5, k); q.position.copy(c).addScaledVector(side, -1.4 + i * 0.7); q.position.y = Math.max(q.position.y - 0.3, f.world.groundHeight(q.position.x, q.position.z) + 0.25); q.lookAt(cam.position.x, q.position.y, cam.position.z); q.rotateY(0.4); f.scene.add(q); });
  f.dbg.timeScale = 0;
});
await new Promise((r) => setTimeout(r, 800));
await p.screenshot({ path: `tools/out/parcels_${tag}.png` });
console.log(errs.slice(0, 4).join('\n') || 'no errors');
await b.close();
