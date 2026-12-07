// Feet and transitions, measured: every frame the feet and hips (world), through walk, run, a skid stop, a jump and a
// landing, turning; prints the largest frame-to-frame jumps (pops) and how far planted feet slide.
// node tools/feet.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 300000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 640, height: 400 });
await p.goto('http://localhost:5173/?scale=0.5&hour=15&fresh', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 300000 });
await p.evaluate(() => {
  document.getElementById('overlay').classList.add('hidden');
  const f = window.__fw, z = f.world.meta.zones.spawn; f.ctl.spawn(z[0] - 40, z[1] - 60, f.world, 0.4); f.cam.focus.copy(f.ctl.pos);
  window.__rec = [];
  const V = f.camera.position.constructor, H = f.hero, g = (n) => { const v = new V(); H.bone(n).getWorldPosition(v); return v; };
  const step = () => { const c = f.ctl; window.__rec.push({ L: g('foot.L'), R: g('foot.R'), hip: g('hips'), root: c.pos.clone(), sp: c.speed, gr: c.grounded }); window.__raf = requestAnimationFrame(step); };
  step();
});
const W = (ms) => new Promise((r) => setTimeout(r, ms));
await p.keyboard.down('KeyW'); await W(1800);                         // walk
await p.keyboard.down('ShiftLeft'); await W(1800);                    // run
await p.keyboard.up('KeyW'); await W(1200);                           // skid stop
await p.keyboard.down('KeyW'); await W(800); await p.keyboard.press('Space'); await W(1400);   // run jump land
await p.keyboard.down('KeyA'); await W(1200); await p.keyboard.up('KeyA');                    // turning
await p.keyboard.up('ShiftLeft'); await W(900); await p.keyboard.up('KeyW'); await W(1200);   // walk, stop
const r = await p.evaluate(() => {
  cancelAnimationFrame(window.__raf); const R = window.__rec, out = { frames: R.length, popL: 0, popR: 0, popHip: 0, slideL: 0, slideR: 0 };
  for (let i = 2; i < R.length; i++) {
    if (R[i].root.distanceTo(R[i - 1].root) > 1 || R[i - 1].root.distanceTo(R[i - 2].root) > 1 || i < 20) continue;   // (the spawn)
    for (const k of ['L', 'R', 'hip']) {
      // acceleration-like spike relative to the body: second difference of (bone - root)
      const a = R[i][k].clone().sub(R[i].root), b = R[i - 1][k].clone().sub(R[i - 1].root), c = R[i - 2][k].clone().sub(R[i - 2].root);
      const j = a.clone().sub(b).sub(b.clone().sub(c)).length();
      const key = k === 'hip' ? 'popHip' : 'pop' + k; out[key] = Math.max(out[key], j);
    }
    // a planted foot (low) should not move over the ground
    for (const k of ['L', 'R']) if (R[i].gr && R[i][k].y - R[i].root.y < 0.12 && R[i - 1][k].y - R[i - 1].root.y < 0.12) { const d = Math.hypot(R[i][k].x - R[i - 1][k].x, R[i][k].z - R[i - 1][k].z); out['slide' + k] = Math.max(out['slide' + k], d); }
  }
  for (const k in out) if (typeof out[k] === 'number') out[k] = +out[k].toFixed(3);
  return out;
});
console.log(tag, JSON.stringify(r));
await b.close();
