// numeric check of the ladder IK: how far each wrist / ankle is from its target, per sample
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 480, height: 270 });
await p.goto('http://localhost:5173/?scale=0.5', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw, a = f.world.airship, V = f.camera.position.constructor; const o = a.toWorld(new V(3.6, 0, -3.25)); f.ctl.spawn(o.x, o.z, f.world, a.faceToward(new V(-0.4, 0, 1)) + 0.6); });
await new Promise((r) => setTimeout(r, 1200));
await p.evaluate(() => { window.__fw.dbg.timeScale = 0.4; });
await p.keyboard.press('KeyF');
for (let i = 0; i < 40; i++) {
  await new Promise((r) => setTimeout(r, 300));
  console.log(await p.evaluate(() => {
    const f = window.__fw, L = f.ladder(), h = f.hero, a = f.world.airship; if (!L?.st) return f.mode();
    const V = f.camera.position.constructor, out = [`${L.st.phase} k=${L.st.k.toFixed(2)} f=${L.st.f.toFixed(2)}`];
    for (const s of ['L', 'R']) {
      const t = h.handIK[s]; if (t && t.w > 0.5) { const w = new V(); h.bone(`hand.${s}`).getWorldPosition(w); out.push(`h${s} ${(w.distanceTo(t.p) * 100).toFixed(1)}cm`); }
      const ft = h.drive?.feet?.[s]; if (ft && ft.w > 0.5) { const w = new V(); h.bone(`foot.${s}`).getWorldPosition(w); const l = a.toLocal(w.clone()); out.push(`f${s} ${(w.distanceTo(ft.p) * 100).toFixed(1)}cm z${l.z.toFixed(2)}`); }
    }
    const hip = new V(); h.bone('hips').getWorldPosition(hip); out.push(`hipZ ${a.toLocal(hip).z.toFixed(2)}`);
    return out.join('  ');
  }));
}
await b.close();
