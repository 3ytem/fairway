// The UI as a player meets it: the title, the game with its prompts, the map (M), the spellbook (B), the tailor.
// node tools/uitour.mjs [tag]
import puppeteer from 'puppeteer-core';
const tag = process.argv[2] || 'a';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 300000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 800 });
const errs = []; p.on('pageerror', (e) => errs.push(e.stack || e.message));
await p.goto('http://localhost:5173/?scale=0.75&hour=16', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 300000 });
const W = (ms) => new Promise((r) => setTimeout(r, ms));
await W(800); await p.screenshot({ path: `tools/out/ui_${tag}_0_title.png` });
const vis = () => p.evaluate(() => [...document.body.children].filter((e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed').filter((e) => getComputedStyle(e).display !== 'none' && +getComputedStyle(e).opacity > 0.05).map((e) => (e.id || e.className || e.tagName).toString().slice(0, 40)));
console.log('title:', JSON.stringify(await vis()));
await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
await p.evaluate(() => { const f = window.__fw, z = f.world.meta.zones.village; f.ctl.spawn(z[0] + 4, z[1] + 6, f.world, 0); f.cam.focus.copy(f.ctl.pos); });
await W(1500); await p.screenshot({ path: `tools/out/ui_${tag}_1_game.png` });
await p.keyboard.press('KeyM'); await W(3200); await p.screenshot({ path: `tools/out/ui_${tag}_2_map.png` }); await p.keyboard.press('KeyM'); await W(2200);
await p.evaluate(() => window.__fw.book?.toggle?.()); await W(900); await p.screenshot({ path: `tools/out/ui_${tag}_3_book.png` }); await p.evaluate(() => window.__fw.book?.close?.()); await W(500);
await p.evaluate(() => { const L = window.__fw_life; if (L?.s) L.s.hp = 30; L?.hurt?.(1); }); await W(600); await p.screenshot({ path: `tools/out/ui_${tag}_4_hurt.png` });
console.log(errs.slice(0, 4).join('\n') || 'no errors');
await b.close();
