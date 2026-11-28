// Captures a time sequence: node tools/seq.mjs "<setup js>" count interval_ms out_prefix
import puppeteer from 'puppeteer-core';
const [setup, count = 6, interval = 1500, prefix = 'tools/out/seq'] = process.argv.slice(2);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://localhost:5173/', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
await new Promise((r) => setTimeout(r, 1500));
console.log('setup:', JSON.stringify(await p.evaluate(setup)));
for (let i = 0; i < +count; i++) { await new Promise((r) => setTimeout(r, +interval)); await p.screenshot({ path: `${prefix}${i}.png` }); }
console.log(errs.filter((e) => !e.includes('404')).slice(0, 5).join('\n') || 'ok');
await b.close();
