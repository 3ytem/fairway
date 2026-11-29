import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 900, height: 600 });
await p.goto('http://localhost:5173/?scale=1', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw; f.ctl.spawn(-40, 330, f.world, Math.PI * 0.5); f.cam.yaw = Math.PI * 0.5 + Math.PI * 0.75; f.cam.pitch = 1.05; f.cam.distT = 3.2; f.dbg.timeScale = 0.25; });
await new Promise((r) => setTimeout(r, 800));
await p.keyboard.down('KeyW');
for (let i = 0; i < 6; i++) { await new Promise((r) => setTimeout(r, 700)); await p.screenshot({ path: `tools/out/feet${i}.png` }); }
await p.keyboard.up('KeyW');
await b.close();
