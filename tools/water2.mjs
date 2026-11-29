// River mouth + waterfalls -> tools/out/w2_<i>.png
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errs.push(m.text()); });
await p.goto('http://localhost:5173/?scale=1', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
const only = process.argv[2] ? process.argv[2].split(',').map(Number) : null;
const shots = await p.evaluate(() => {
  const m = window.__fw.world.meta; const out = [];
  for (const [si, st] of m.streams.entries()) {
    const s = st.pts, n = s.length;
    for (const k of [6, 14, 24]) { const a = s[n - 1 - k], c = s[n - 1 - k - 6]; out.push([`stream ${si} mouth -${k}`, a[0], a[1], Math.atan2(a[0] - c[0], a[1] - c[1]) + Math.PI, 0.35, 14]); }
  }
  for (const f of window.__fw.world.fallInfo) { const e = f.end; out.push([`fall ${f.name} base`, e.x + 30, e.z + 30, Math.atan2(30, 30), -0.05, 10]); out.push([`fall ${f.name} side`, e.x - 35, e.z + 10, Math.atan2(-35, 10), -0.1, 10]); }
  return out;
});
for (let i = 0; i < shots.length; i++) {
  if (only && !only.includes(i)) continue;
  const [name, x, z, yaw, pitch, d] = shots[i];
  await p.evaluate(([x, z, yaw, pitch, d]) => { const f = window.__fw; f.ctl.spawn(x, z, f.world, 0); f.cam.yaw = yaw; f.cam.pitch = pitch; f.cam.distT = d; f.cam.dist = d; f.cam.focus.copy(f.ctl.pos); }, [x, z, yaw, pitch, d]);
  await new Promise((r) => setTimeout(r, 2600));
  await p.screenshot({ path: `tools/out/w2_${i}.png` });
  console.log(i, name, x.toFixed(0), z.toFixed(0));
}
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
