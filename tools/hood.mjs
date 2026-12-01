// the face, the hood going up and down, and walking in each cloak (hands vs cloak): node tools/hood.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await p.goto('http://localhost:5173/?scale=1&hour=10&fresh', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); localStorage.setItem('fairway.hood', '0'); const f = window.__fw; f.world.worms && (f.world.worms.paused = true); f.world.scorpions && (f.world.scorpions.paused = true); f.ctl.spawn(0, 20, f.world, 0); f.hero.hood = false; f.hero.setCloak('grand'); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const shot = async (l) => { await p.screenshot({ path: `tools/out/hood_${tag}_${n++}.png` }); console.log(n - 1, l); };
const look = (yawOff, pitch, dist) => p.evaluate(([a, pi, d]) => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + a; f.cam.pitch = pi; f.cam.distT = f.cam.dist = d; f.cam.focus.copy(f.ctl.pos); }, [yawOff, pitch, dist]);
await look(0, 0.05, 1.3); await wait(1500); await shot('face, hat on');
await look(-0.9, 0.05, 1.4); await wait(600); await shot('face, three quarter');
await p.keyboard.press('KeyH'); await wait(250); await shot('hood: reaching'); await wait(300); await shot('hood: drawing up'); await wait(800); await shot('hood up');
await look(-1.5, 0.1, 1.6); await wait(600); await shot('hood up, side');
await look(Math.PI, 0.25, 2.2); await wait(600); await shot('hood up, back');
await p.keyboard.press('KeyH'); await wait(1100); await shot('hood down again');
for (const cl of ['cloak', 'grand', 'mantle']) {
  await p.evaluate((c) => { const f = window.__fw; f.hero.setCloak(c); f.cam.yaw = 0; f.cam.pitch = 0.05; f.cam.distT = f.cam.dist = 2.6; f.__hold = setInterval(() => { f.cam.yaw = 0; }, 16); }, cl);
  await p.keyboard.down('KeyD'); await wait(1000);
  for (let k = 0; k < 4; k++) { await wait(170); await shot(`walking in ${cl} ${k}`); }
  await p.keyboard.up('KeyD'); await p.evaluate(() => clearInterval(window.__fw.__hold)); await wait(400);
}
console.log(errs.slice(0, 4).join('\n') || 'no errors');
await b.close();
