// the village and the outpost: node tools/village.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://localhost:5173/?scale=1&hour=16&fresh', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw; f.world.worms && (f.world.worms.paused = true); f.world.scorpions && (f.world.scorpions.paused = true); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
for (const [x, z, yaw, pitch, dist] of [[130, 160, Math.PI, 0.35, 28], [130, 186, 2.5, 0.12, 6], [118, 200, 0.6, 0.18, 10], [150, -190, -0.5, 0.25, 22]]) {
  await p.evaluate(([x, z, yaw, pitch, dist]) => { const f = window.__fw; f.ctl.spawn(x, z, f.world, yaw); f.cam.yaw = yaw + Math.PI; f.cam.pitch = pitch; f.cam.distT = f.cam.dist = dist; f.cam.focus.copy(f.ctl.pos); }, [x, z, yaw, pitch, dist]);
  await wait(1500); await p.screenshot({ path: `tools/out/village_${tag}_${n++}.png` });
}
// walk into a house wall: does it stop him?
console.log(await p.evaluate(async () => { const f = window.__fw, v = f.world.villages.placed[1]; f.ctl.spawn(v.x, v.z - v.hz - 3, f.world, 0); return `start ${f.ctl.pos.z.toFixed(1)} wall at ${(v.z - v.hz).toFixed(1)}`; }));
await p.keyboard.down('KeyW'); await p.evaluate(() => { const f = window.__fw; f.cam.yaw = Math.PI; }); await wait(2500); await p.keyboard.up('KeyW');
console.log(await p.evaluate(() => `after walking: z ${window.__fw.ctl.pos.z.toFixed(2)}`));
console.log(errs.slice(0, 3).join('\n') || 'no errors');
await b.close();
