// Ommoth, the Wandering Isle: from afar (the whole turtle swimming), from the water by its head, and standing in
// Shellhold on its back while it carries you. node tools/ommoth.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 1200, height: 700 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' || m.text().includes('ommoth')) errs.push(m.text().slice(0, 200)); });
await p.goto('http://localhost:5173/?scale=1&hour=15&fresh', { waitUntil: 'load', timeout: 120000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 240000 });
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const look = (fn, args) => p.evaluate(fn, args);
// stand on its back
await look(() => { const f = window.__fw, o = f.world.ommoth, v = new f.camera.position.constructor(18, 0, -30).applyMatrix4(o.root.matrixWorld); f.ctl.spawn(v.x, v.z, f.world, o.root.rotation.y); f.ctl.pos.y = o.heightAt(v.x, v.z) + 0.3; f.cam.focus.copy(f.ctl.pos); });
await W(2500);
for (const [i, [yaw, pitch, dist]] of [[2.5, 0.12, 6], [0.4, 0.35, 60], [3.4, 0.25, 260], [1.6, 0.05, 420]].entries()) {
  await look(([y, pi, d]) => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + y; f.cam.pitch = pi; f.cam.distT = f.cam.dist = d; f.cam.idleT = -1e9; }, [yaw, pitch, dist]);
  await W(2200); await p.screenshot({ path: `tools/out/ommoth_${tag}_${i}.png` });
}
const drift = await look(() => { const f = window.__fw, o = f.world.ommoth; return { onIt: o.on(f.ctl.pos), y: f.ctl.pos.y.toFixed(1), ground: o.heightAt(f.ctl.pos.x, f.ctl.pos.z)?.toFixed(1) }; });
console.log('riding', JSON.stringify(drift));
console.log(errs.slice(0, 6).join('\n') || 'no errors');
await b.close();
