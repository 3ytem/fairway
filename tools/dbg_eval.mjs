// run an expression in the loaded game: node tools/dbg_eval.mjs "<js returning JSON-able>"
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 640, height: 360 });
await p.goto('http://localhost:5173/?scale=0.5', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
console.log(JSON.stringify(await p.evaluate(new Function(`return (${process.argv[2]})`)), null, 0));
await b.close();
