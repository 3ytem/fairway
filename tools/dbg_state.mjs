import puppeteer from 'puppeteer-core';
const [x = -62, z = 354] = process.argv.slice(2).map(Number);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 640, height: 360 });
await p.goto('http://localhost:5173/?scale=1', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(([x, z]) => { const f = window.__fw; f.ctl.spawn(x, z, f.world, 0); }, [x, z]);
for (let i = 0; i < 10; i++) {
  await new Promise((r) => setTimeout(r, 300));
  console.log(JSON.stringify(await p.evaluate(() => {
    const f = window.__fw, c = f.ctl, h = f.hero;
    const w = Object.fromEntries(Object.entries(h.w).filter(([k, v]) => v > 0.02).map(([k, v]) => [k, +v.toFixed(2)]));
    return { g: c.grounded, sw: c.swimming, wade: +c.wadeDepth.toFixed(2), vy: +c.vel.y.toFixed(2), y: +c.pos.y.toFixed(2), gh: +f.world.groundHeight(c.pos.x, c.pos.z).toFixed(2), ws: +f.world.waterSurface(c.pos.x, c.pos.z).toFixed(2), sp: +c.speed.toFixed(2), w, one: h.one?.name, ik: +(h.ikHip ?? 0).toFixed(3) };
  })));
}
await b.close();
