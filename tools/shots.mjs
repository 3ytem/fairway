// Screenshots from anywhere at any hour, in the normal follow camera, with the renderer's counts.
//   node tools/shots.mjs <tag> '<views json>'
// views: [{ zone: 'spawn' | x, z, hour: 21, yaw: 0, pitch: 0.12, dist: 4.5, wait: 2500, hide: ['flora'] }, ...]
// zone + dx/dz picks a place from world.meta.zones; hour sets the clock (the env map relights first).
// Writes tools/out/<tag>_<i>.png and prints calls / triangles / programs per view.
import puppeteer from 'puppeteer-core';
const TAG = process.argv[2] || 'shot';
const VIEWS = JSON.parse(process.argv[3] || '[{"zone":"spawn","hour":21}]');
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 300000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: +(process.env.W || 1100), height: +(process.env.H || 680) });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') errs.push(m.text()); });
await p.goto('http://localhost:5173/?fresh&scale=1&hour=' + (VIEWS[0].hour ?? 14), { waitUntil: 'load', timeout: 180000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 300000 });
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
const W = (ms) => new Promise((r) => setTimeout(r, ms));
for (const [i, v] of VIEWS.entries()) {
  const info = await p.evaluate((v) => {
    const f = window.__fw, Z = f.world.meta.zones;
    let x = v.x, z = v.z;
    if (v.zone) { x = Z[v.zone][0] + (v.dx || 0); z = Z[v.zone][1] + (v.dz || 0); }
    if (v.on === 'ommoth' && f.world.ommoth) { const r = f.world.ommoth.root.position; x = r.x + (v.dx || 0); z = r.z + (v.dz || 0); }
    if (v.hour !== undefined && f.dayNight) { f.dayNight.hour = v.hour; f.dayNight.envT = 0; }
    f.ctl.spawn(x, z, f.world, v.face ?? 0);
    if (v.onFloat && f.world.floating) { const h = f.world.floating.heightAt(x, z, 1e4); if (h != null) { f.ctl.pos.y = h; f.ctl.grounded = true; } }
    if (v.y !== undefined) f.ctl.pos.y = v.y;
    f.cam.focus.copy(f.ctl.pos);
    f.cam.yaw = (v.face ?? 0) + (v.yaw ?? Math.PI); f.cam.pitch = v.pitch ?? 0.12; f.cam.distT = f.cam.dist = v.dist ?? 4.5; f.cam.idleT = -1e9;
    for (const k of v.hide || []) if (f.world[k]?.group) f.world[k].group.visible = false;
    return { x: +x.toFixed(1), z: +z.toFixed(1) };
  }, v);
  await W(v.wait ?? 2800);
  await p.screenshot({ path: `tools/out/${TAG}_${i}.png` });
  const r = await p.evaluate(() => { const i = window.__fw.renderer.info; return { calls: i.render.calls, tris: i.render.triangles, programs: i.programs?.length, geos: i.memory.geometries, tex: i.memory.textures, scatter: window.__fw.world.scatter?.stats?.() }; });
  console.log(`${TAG}_${i}`, JSON.stringify({ ...info, hour: v.hour, ...r }));
}
console.log(errs.slice(0, 6).join('\n') || 'no errors');
await b.close();
