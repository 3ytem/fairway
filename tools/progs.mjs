// Shader programs compiled while playing (each one is a hitch): node tools/progs.mjs [x z yaw] — RUN=1 SECS=10
import puppeteer from 'puppeteer-core';
const [X, Z, YAW] = (process.argv.slice(2).length ? process.argv.slice(2) : ['0', '14', '3.14']).map(Number);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
await p.goto('http://localhost:5173/?fresh&scale=1', { waitUntil: 'load', timeout: 120000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
const t0 = await p.evaluate(([x, z, yaw]) => {
  document.getElementById('overlay').classList.add('hidden'); const f = window.__fw; f.ctl.spawn(x, z, f.world, yaw); f.cam.yaw = yaw + Math.PI; f.cam.pitch = 0.1; f.cam.focus.copy(f.ctl.pos);
  const seen = new Set(f.renderer.info.programs.map((q) => q.id));
  // shadow casters: log each (object, depth material) pair the first time it is drawn into the shadow map
  window.__newProgs = []; window.__long = []; window.__shadowNew = []; const rbd = f.renderer.renderBufferDirect.bind(f.renderer);
  f.renderer.renderBufferDirect = (cam, sc, g, m, o, grp) => { if (!f.renderer.properties.get(m).currentProgram) { let n = o.name || o.type, q = o.parent; for (let i = 0; i < 4 && q; i++, q = q.parent) n = (q.name || q.type) + '/' + n; window.__shadowNew.push([Math.round(performance.now()), n, m.side, m.type + ' ' + (o.material?.type || '') + ' skinned=' + !!o.isSkinnedMesh + ' morph=' + !!g.morphAttributes?.position + ' visible=' + o.visible + ' cast=' + o.castShadow]); } return rbd(cam, sc, g, m, o, grp); };
  let last = performance.now();
  const tick = () => { const t = performance.now();
    for (const q of f.renderer.info.programs) if (!seen.has(q.id)) { seen.add(q.id); window.__newProgs.push([Math.round(t), q.name, q.cacheKey]); }
    if (t - last > 40) window.__long.push([Math.round(t), Math.round(t - last)]); last = t; requestAnimationFrame(tick); };
  requestAnimationFrame(tick); return performance.now();
}, [X, Z, YAW]);
await new Promise((r) => setTimeout(r, 2500));
if (process.env.RUN) { await p.keyboard.down('ShiftLeft'); await p.keyboard.down('KeyW'); }
await new Promise((r) => setTimeout(r, +(process.env.SECS || 10) * 1000));
const r = await p.evaluate(() => {
  // which objects use each new program
  const f = window.__fw, who = new Map();
  const visit = (root) => root.traverse((o) => { for (const m of [].concat(o.material || [])) { const pr = f.renderer.properties.get(m).currentProgram; if (pr) { const k = pr.id; if (!who.has(k)) who.set(k, new Set()); let n = o.name || o.type, q = o.parent; for (let i = 0; i < 3 && q; i++, q = q.parent) n = (q.name || q.type) + '/' + n; who.get(k).add(n + ' [' + (m.name || m.type) + ']'); } } });
  visit(f.scene); f.world.waterScene && visit(f.world.waterScene);
  const prog = new Map(f.renderer.info.programs.map((q) => [q.cacheKey, q.id]));
  return { progs: window.__newProgs.map(([t, n, k]) => [t, n, k, [...(who.get(prog.get(k)) || [])].slice(0, 4).join(', ')]), long: window.__long, n: f.renderer.info.programs.length };
});
console.log('programs total', r.n);
const deps = await p.evaluate(() => window.__fw.renderer.info.programs.filter((q) => q.cacheKey.startsWith('depth')).map((q) => q.cacheKey));
for (const [t, n, k, w] of r.progs) if (k.startsWith('depth') && t - Math.round(t0) > 1000) { const ks = k.split(','); for (const d of deps) { const ds = d.split(','); const diff = ks.map((x, i) => x !== ds[i] ? i + ':' + ds[i] + '->' + x : null).filter(Boolean); console.log('  vs existing depth prog, diff:', diff.join(' ').slice(0, 300)); } }
for (const [t, n, k, w] of r.progs) console.log(`+${t - Math.round(t0)}ms  NEW ${n} ${k.slice(0, 40)}  used by: ${w || '?'}`);
const sn = await p.evaluate(() => window.__shadowNew); for (const [t, n, side, st] of sn) if (t - t0 > 1000) console.log(`+${t - Math.round(t0)}ms  shadow ${st} ${n} side ${side}`);
for (const [t, d] of r.long) console.log(`+${t - Math.round(t0)}ms  long frame ${d}ms`);
await b.close();
