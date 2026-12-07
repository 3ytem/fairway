// The debug panel: open it, a few tabs, a search; screenshots and any page errors. node tools/debugpanel.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 300000, args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 800 });
const errs = []; p.on('pageerror', (e) => errs.push(e.stack || e.message));
await p.goto('http://localhost:5173/?scale=0.5&hour=15&fresh', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 300000 });
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
const W = (ms) => new Promise((r) => setTimeout(r, ms));
await p.keyboard.press('F3'); await W(1200);
const tab = (t) => p.evaluate((t) => [...document.querySelectorAll('#dbg .tab')].find((e) => e.textContent === t)?.click(), t);
let n = 0;
for (const t of ['Player', 'Go to', 'Colossi', 'Render']) { await tab(t); await W(500); await p.screenshot({ path: `tools/out/dbg_${tag}_${n++}.png` }); }
await tab('Perf'); await p.evaluate(() => [...document.querySelectorAll('#dbg button.b')].find((e) => e.textContent === 'Measure now')?.click()); await W(800); await p.screenshot({ path: `tools/out/dbg_${tag}_${n++}.png` });
await p.focus('#dbg .search'); await p.keyboard.type('worm'); await W(400); await p.screenshot({ path: `tools/out/dbg_${tag}_${n++}.png` });
// press a few controls
await p.evaluate(() => { document.querySelector('#dbg .search').value = ''; document.querySelector('#dbg .search').dispatchEvent(new Event('input')); });
for (const label of ['Night', 'Surface beside me', 'Onto its back', 'Launch: glide from 250 m', 'Bring a horse to me']) { await p.evaluate((l) => [...document.querySelectorAll('#dbg button.b')].find((e) => e.textContent === l)?.click(), label); await W(700); }
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
