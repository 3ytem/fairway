// Camera-only views around the airship: node tools/look.mjs  -> tools/out/look_<i>.png
// each view: [frame ('ship'|'dock'), local x, y, z (focus), yaw offset (local), pitch, distance, walker local pos or null]
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errs.push(m.text()); });
await p.goto('http://localhost:5173/?scale=1' + (process.env.HOUR ? '&hour=' + process.env.HOUR : ''), { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); });
const views = JSON.parse(process.argv[2]);
for (let i = 0; i < views.length; i++) {
  await p.evaluate((v) => {
    const [frame, x, y, z, yaw, pitch, dist, walker] = v;
    const f = window.__fw, a = f.world.airship, V = f.camera.position.constructor;
    const toW = (q) => frame === 'dock' ? a.dock.localToWorld(q) : a.toWorld(q);
    const foc = toW(new V(x, y, z));
    if (walker) { const w = toW(new V(...walker)); f.ctl.pos.copy(w); f.ctl.vel.set(0, 0, 0); } else { f.ctl.pos.set(foc.x, foc.y - 40, foc.z); }
    f.cam.override = { dist, height: 0, target: foc }; f.cam.distT = f.cam.dist = dist; f.cam.pitch = pitch;
    f.cam.yaw = a.S.yaw + yaw; f.cam.focus.copy(foc); f.dbg.fly = !walker;
  }, views[i]);
  await new Promise((r) => setTimeout(r, 1800));
  await p.screenshot({ path: `tools/out/look_${i}.png` });
}
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
