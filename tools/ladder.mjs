// Rope ladder climb, frame by frame: node tools/ladder.mjs [view] [slow] -> tools/out/ladder_<n>.png
//   view: side (along the hull) | back (behind the climber) | close (hands/feet on the rungs)
import puppeteer from 'puppeteer-core';
const view = process.argv[2] || 'side', slow = +(process.argv[3] || 0.5), down = process.argv[4] === 'down', cloak = process.env.CLOAK;
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 720, height: 720 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errs.push(m.text()); });
await p.goto('http://localhost:5173/?scale=1&hour=11', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
if (cloak) await p.evaluate((c) => window.__fw.hero.setCloak(c), cloak);
// a camera that tracks the climber at a fixed angle to the ship
await p.evaluate((view) => {
  const f = window.__fw, a = f.world.airship;
  if (a.dock) a.dock.visible = false; f.cam.collideHook = null;
  f.__track = () => {
    const V = f.camera.position.constructor, l = a.toLocal(f.ctl.pos.clone());
    const yOff = { close: 1.1, hands: 1.65, feet: 0.25 }[view] ?? 0.95;
    const foc = a.toWorld(new V(3.0, l.y + yOff, -2.2));
    // camera direction in ship space (x along the hull, -z out from the port side)
    const set = { side: [4.2, 0.08, -1, -0.75], back: [4.2, 0.12, 0.3, -1], close: [2.0, 0.05, -1, -0.2], prof: [2.6, 0.05, 1, -0.12], hands: [1.0, 0.0, 1, -0.45], feet: [1.2, 0.2, 0.7, -1], low: [3.2, -0.25, 0.9, -0.9] }[view];
    const d = new V(set[2], 0, set[3]).applyAxisAngle(new V(0, 1, 0), a.S.yaw);
    f.cam.override = { dist: set[0], height: 0, target: foc }; f.cam.distT = f.cam.dist = set[0]; f.cam.pitch = set[1]; f.cam.yaw = Math.atan2(d.x, d.z); f.cam.focus.copy(foc);
  };
  f.__trackOn = setInterval(f.__track, 16);
}, view);
if (down) {
  await p.evaluate(() => { const f = window.__fw, a = f.world.airship; const q = a.ladderTopDeck(); f.ctl.pos.copy(q); f.ctl.vel.set(0, 0, 0); f.ctl.grounded = true; });
} else {
  await p.evaluate(() => { const f = window.__fw, a = f.world.airship, V = f.camera.position.constructor; const o = a.toWorld(new V(3.6, 0, -3.25)); f.ctl.spawn(o.x, o.z, f.world, a.faceToward(new V(-0.4, 0, 1)) + 0.6); });
}
await wait(1500);
await p.screenshot({ path: 'tools/out/ladder_0.png' });
await p.evaluate((s) => { window.__fw.dbg.timeScale = s; }, slow);
await p.keyboard.press('KeyF');
const N = +(process.argv[5] || 15), every = +(process.argv[6] || 450);
for (let i = 1; i <= N; i++) {
  await wait(every);
  const info = await p.evaluate(() => { const f = window.__fw, L = f.ladder(); return L?.st ? `${L.st.phase} k=${L.st.k.toFixed(2)} f=${L.st.f.toFixed(2)}` : f.mode(); });
  await p.screenshot({ path: `tools/out/ladder_${i}.png` });
  console.log(i, info);
}
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
