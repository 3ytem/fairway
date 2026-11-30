// a scorpion comes for you: node tools/scorp.mjs [tag] -> frames + sting tip distances
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 900, height: 600 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://localhost:5173/?scale=1&hour=16', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => {
  document.getElementById('overlay').classList.add('hidden');
  const f = window.__fw; f.world.worms && (f.world.worms.paused = true);
  const z = f.world.meta.zones.dunes; f.ctl.spawn(z[0] - 60, z[1], f.world, -Math.PI / 2); f.cam.focus.copy(f.ctl.pos);
  f.world.scorpions.bring(f.ctl.pos);
  window.__stings = []; window.__hits = 0;
  const sc = f.world.scorpions, up = sc.update.bind(sc);
  sc.update = (dt, ctl, onFoot) => { const h = up(dt, ctl, onFoot); for (const s of sc.list) if (s.mode === 'attack' && s.atk === 'sting') { const r = window.__stings; const last = r[r.length - 1]; if (!last || last.s !== s || s.atkT < last.t) r.push({ s, t: s.atkT, min: 9 }); r[r.length - 1].min = Math.min(r[r.length - 1].min, s.tipDist); if (s.tipDist <= r[r.length-1].min) { r[r.length-1].d = s.pos.distanceTo(ctl.pos); r[r.length-1].at = s.atkT; r[r.length-1].tip = (()=>{ const T = window.__fw.world.scorpions.list[0]; return null; })(); } r[r.length - 1].t = s.atkT; } if (h) window.__hits++; if (h) { ctl.vel.set(0, 0, 0); } return h; };
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
for (let i = 0; i < 16; i++) {
  await wait(700);
  // camera from the side of the pair
  await p.evaluate(() => { const f = window.__fw, s = f.world.scorpions.list.reduce((a, c) => (c.pos.distanceTo(f.ctl.pos) < a.pos.distanceTo(f.ctl.pos) ? c : a)); const mid = s.pos.clone().add(f.ctl.pos).multiplyScalar(0.5); const dx = s.pos.x - f.ctl.pos.x, dz = s.pos.z - f.ctl.pos.z; f.cam.override = { dist: 9, height: 0, target: mid.setY(mid.y + 1) }; f.cam.distT = f.cam.dist = 9; f.cam.yaw = Math.atan2(dx, dz) + Math.PI / 2; f.cam.pitch = 0.18; f.ctl.spawn(f.ctl.pos.x, f.ctl.pos.z, f.world, Math.atan2(dx, dz)); });
  await p.screenshot({ path: `tools/out/scorp_${tag}_${n++}.png` });
}
console.log(await p.evaluate(() => JSON.stringify({ hits: window.__hits, stings: window.__stings.map((r) => [+r.min.toFixed(2), +(r.d||0).toFixed(2), +(r.at||0).toFixed(2)]) })));
console.log(errs.slice(0, 3).join('\n') || 'no errors');
await b.close();
