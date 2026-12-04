// Where a frame's time goes: CPU time of the game loop and hitches (frames over 40 ms); GPU=1 adds timer
// queries per pass (unreliable on ANGLE/Metal — use tools/ablate.mjs for GPU costs).
// plus hitches (frames over 40 ms). node tools/frame.mjs [x z yaw] — W=1280 H=720 SCALE=1 RUN=1 SECS=4
import puppeteer from 'puppeteer-core';
const [X, Z, YAW] = (process.argv.slice(2).length ? process.argv.slice(2) : ['0', '14', '3.14']).map(Number);
const W = +(process.env.W || 1280), H = +(process.env.H || 720), SECS = +(process.env.SECS || 4);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit', '--enable-webgl-draft-extensions'] });
const p = await b.newPage(); await p.setViewport({ width: W, height: H });
p.on('console', (m) => { if (m.type() === 'error') console.log('page error:', m.text()); });
// time every rAF callback (the whole game loop runs in one)
await p.evaluateOnNewDocument(() => {
  const raf = window.requestAnimationFrame.bind(window);
  window.__cpu = [];
  window.requestAnimationFrame = (cb) => raf((t) => { const t0 = performance.now(); cb(t); window.__cpu.push(performance.now() - t0); });
});
await p.goto(`http://localhost:5173/?fresh${process.env.SCALE ? '&scale=' + process.env.SCALE : ''}`, { waitUntil: 'load', timeout: 120000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(([x, z, yaw]) => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw; f.ctl.spawn(x, z, f.world, yaw); f.cam.yaw = yaw + Math.PI; f.cam.pitch = 0.1; f.cam.focus.copy(f.ctl.pos); }, [X, Z, YAW]);
await new Promise((r) => setTimeout(r, +(process.env.WAIT || 4000)));
if (process.env.RUN) { await p.keyboard.down('ShiftLeft'); await p.keyboard.down('KeyW'); }
const out = await p.evaluate((secs, process_env_GPU) => new Promise((res) => {
  const f = window.__fw, r = f.renderer, gl = r.getContext(), ext = process_env_GPU ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
  const gpu = new Map(), pending = [];
  const label = (scene, cam) => {
    const t = r.getRenderTarget();
    if (scene === f.post.qs) return 'post:' + (f.post.quad.material === f.post.final ? 'final' : f.post.quad.material === f.post.copy ? 'copy(refr)' : 'bloom');
    if (scene === f.world.waterScene) return 'water';
    if (t === f.post.main) return scene === f.scene ? 'scene(main)' : 'clouds/other→main';
    if (t && f.clouds?.rt && t === f.clouds.rt) return 'clouds';
    if (t && t.texture && f.world && t === f.reflection?.rt) return 'reflection';
    return (scene.name || scene.type) + '→' + (t ? t.width + 'x' + t.height : 'screen');
  };
  if (ext) {
    const orig = r.render.bind(r); let depth = 0;
    r.render = (scene, cam) => {
      if (depth) return orig(scene, cam);
      const q = gl.createQuery(), k = label(scene, cam); depth++;
      gl.beginQuery(ext.TIME_ELAPSED_EXT, q); orig(scene, cam); gl.endQuery(ext.TIME_ELAPSED_EXT); depth--;
      pending.push([q, k]);
    };
  }
  window.__cpu.length = 0;
  const iv = []; let last = performance.now(); const t0 = last, hitches = [];
  const step = () => {
    const t = performance.now(); iv.push(t - last); if (t - last > 40) hitches.push(Math.round(t - last)); last = t;
    for (let i = pending.length - 1; i >= 0; i--) {
      const [q, k] = pending[i];
      if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) { const ns = gl.getQueryParameter(q, gl.QUERY_RESULT); const g = gpu.get(k) || [0, 0]; g[0] += ns / 1e6; g[1]++; gpu.set(k, g); gl.deleteQuery(q); pending.splice(i, 1); }
    }
    if (t - t0 < secs * 1000) requestAnimationFrame(step);
    else {
      const n = iv.length, cpu = window.__cpu.slice().sort((a, b) => a - b), s = iv.slice().sort((a, b) => a - b), i = r.info.render;
      const lines = [`frames ${n}  fps ${Math.round(1000 * n / (t - t0))}  frame p50 ${s[n >> 1].toFixed(1)} p95 ${s[Math.floor(n * .95)].toFixed(1)} ms  |  game loop CPU p50 ${cpu[cpu.length >> 1].toFixed(1)} p95 ${cpu[Math.floor(cpu.length * .95)].toFixed(1)} ms  |  ${i.calls} calls ${(i.triangles / 1000).toFixed(0)}k tris  |  canvas ${r.domElement.width}x${r.domElement.height} main ${f.post.W}x${f.post.H}`];
      lines.push("hitches >40ms: " + (hitches.join(" ") || "none"));
      if (ext) {
        const rows = [...gpu].map(([k, [ms, c]]) => [k, ms / c * (c / n)]).sort((a, b) => b[1] - a[1]);
        lines.push('GPU ms/frame: total ' + rows.reduce((a, x) => a + x[1], 0).toFixed(2));
        for (const [k, ms] of rows) lines.push(`  ${ms.toFixed(2).padStart(6)}  ${k}`);
      }
      res(lines.join('\n'));
    }
  };
  requestAnimationFrame(step);
}), SECS, !!process.env.GPU);
console.log(out);
await b.close();
