// Headless check: loads the game, reports console errors, optional key presses, saves screenshots.
// usage: node tools/shot.mjs [url] [out.png] [keys-json]
import puppeteer from 'puppeteer-core';
const url = process.argv[2] || 'http://localhost:5173/';
const out = process.argv[3] || 'tools/out/shot.png';
const steps = JSON.parse(process.argv[4] || '[]');
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1280,720'] });
const p = await b.newPage();
await p.setViewport({ width: 1280, height: 720 });
const errs = [];
p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errs.push(m.type() + ': ' + m.text()); else if (m.text().startsWith('[FW]')) console.log(m.text()); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
await p.goto(url, { waitUntil: 'load', timeout: 120000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 }).catch(() => errs.push('timeout waiting for ready'));
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
for (const s of steps) {
  if (s.down) await p.keyboard.down(s.down);
  if (s.up) await p.keyboard.up(s.up);
  if (s.wait) await new Promise((r) => setTimeout(r, s.wait));
  if (s.eval) console.log('eval:', JSON.stringify(await p.evaluate(s.eval)));
  if (s.shot) await p.screenshot({ path: s.shot });
}
await new Promise((r) => setTimeout(r, 500));
await p.screenshot({ path: out });
console.log('HUD:', await p.evaluate(() => document.getElementById('hud').textContent));
console.log(errs.slice(0, 20).join('\n') || 'no errors');
await b.close();
