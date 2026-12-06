// The map with the clouds of the unexplored: open it at the spawn, zoomed in and out. node tools/mapfog.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 1200, height: 750 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.goto('http://localhost:5173/?scale=1&hour=14&fresh', { waitUntil: 'load', timeout: 120000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 240000 });
await p.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); window.__fw.world.explore.reset(); });
const W = (ms) => new Promise((r) => setTimeout(r, ms));
// walk about a little (reveal along a line), then read the map
await p.evaluate(() => { const f = window.__fw, z = f.world.meta.zones; for (const k of ['spawn', 'village', 'mountain', 'berth']) f.world.explore.reveal(z[k][0], z[k][1], 260); });
await W(1500);
await p.evaluate(() => window.__fw.mapScroll.toggle(window.__fw.ctl));
await W(4500);
await p.screenshot({ path: `tools/out/mapfog_${tag}_0.png` });
await p.evaluate(() => { const m = window.__fw.mapScroll; m.view.zoom = 1; m.view.cx = 1600; m.view.cy = 900; m.dirty = true; });
await W(800);
await p.screenshot({ path: `tools/out/mapfog_${tag}_1.png` });
const c = await p.evaluate(() => window.__fw.mapCanvas()?.toDataURL('image/jpeg', 0.85));
if (c) (await import('fs')).writeFileSync(`tools/out/mapfog_${tag}_sheet.jpg`, Buffer.from(c.split(',')[1], 'base64'));
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
