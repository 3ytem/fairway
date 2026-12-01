// triangles drawn (all passes) by each top-level object in the scene, at a spot: node tools/tris.mjs [x z yaw]
import puppeteer from 'puppeteer-core';
const [X, Z, YAW] = (process.argv.slice(2).length ? process.argv.slice(2) : ['0', '14', '3.14']).map(Number);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
await p.goto('http://localhost:5173/?scale=1&fresh', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(([x, z, yaw]) => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw; f.ctl.spawn(x, z, f.world, yaw); f.cam.yaw = yaw + Math.PI; f.cam.focus.copy(f.ctl.pos); }, [X, Z, YAW]);
await new Promise((r) => setTimeout(r, 4000));
console.log(await p.evaluate(async () => {
  const f = window.__fw, s = f.scene, frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  await frame(); const all = f.renderer.info.render.triangles, calls = f.renderer.info.render.calls;
  const out = [`all: ${(all / 1000).toFixed(0)}k tris, ${calls} calls`];
  const rows = [], W = f.world, label = new Map([[W.flora?.group, 'flora (grass)'], [W.town?.group, 'town'], [W.terrain?.group, 'terrain'], [f.hero.root, 'hero'], [W.worms?.body, 'worm body'], [W.worms?.head, 'worm head'], [W.ocean?.group, 'ocean'], [W.props?.group, 'props'], [W.scorpions?.group, 'scorpions'], [W.far?.mesh, 'far'], [W.grass?.group, 'grass']]);
  for (const o of [...s.children]) {
    if (!o.visible) continue;
    o.visible = false; await frame(); const t = f.renderer.info.render.triangles, c = f.renderer.info.render.calls; o.visible = true;
    rows.push([all - t, calls - c, label.get(o) || o.name || o.type + (o.isMesh ? ':' + (o.material?.type || '') : '') + ` (${o.children.length} ch)`]);
  }
  rows.sort((a, b) => b[0] - a[0]);
  for (const [t, c, n] of rows.slice(0, 14)) out.push(`${(t / 1000).toFixed(0).padStart(6)}k ${String(c).padStart(4)} calls  ${n}`);
  return out.join('\n');
}));
await b.close();
