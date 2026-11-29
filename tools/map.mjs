// Press M on the beach: the map comes out -> tools/out/map_<i>.png, and the chart itself -> tools/out/map_art.png
import puppeteer from 'puppeteer-core';
import fs from 'fs';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('404')) errs.push(m.text().slice(0, 300)); });
await p.goto('http://localhost:5173/?scale=1&hour=' + (process.argv[2] || '15'), { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 240000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); window.__fw.dayNight.speed = 0; });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await p.evaluate(() => { const f = window.__fw; f.cam.yaw = f.ctl.yaw + Math.PI + 0.7; f.cam.pitch = 0.15; f.cam.distT = f.cam.dist = 3.2; });
await wait(1500);
await p.keyboard.press('KeyM');
const times = [350, 400, 400, 450, 500, 700, 1200];
for (let i = 0; i < times.length; i++) { await wait(times[i]); await p.screenshot({ path: `tools/out/map_${i}.png` }); }
await p.mouse.wheel({ deltaY: -100 }); await wait(400); await p.mouse.wheel({ deltaY: -100 }); await wait(700); await p.screenshot({ path: 'tools/out/map_7.png' });
const art = await p.evaluate(() => window.__fw.mapCanvas?.()?.toDataURL('image/png'));
if (art) fs.writeFileSync('tools/out/map_art.png', Buffer.from(art.split(',')[1], 'base64'));
console.log(errs.slice(0, 6).join('\n') || 'no errors');
await b.close();
