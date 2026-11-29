import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
await p.goto('http://localhost:5173/?scale=1', { waitUntil: 'load' });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
console.log(JSON.stringify(await p.evaluate(() => {
  const f = window.__fw, s = f.world.meta.streams[1];
  const rows = [];
  for (const i of [0, 10, 20, 30, 40, 60, 80, 100, s.pts.length - 1]) {
    const [x, z] = s.pts[i];
    rows.push([i, x, z, s.surf[i], +f.world.D.h(x, z).toFixed(2), f.world.freshWater(x, z)]);
  }
  const g = f.world.fresh.geometry; const pos = g.attributes.position;
  return { n: s.pts.length, rows, verts: pos.count, idx: g.index.count };
})));
await b.close();
