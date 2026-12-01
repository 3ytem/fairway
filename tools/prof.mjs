// CPU profile of the game for a few seconds at a spot: the functions with the most self time: node tools/prof.mjs [x z]
import puppeteer from 'puppeteer-core';
const [X, Z] = (process.argv.slice(2).length ? process.argv.slice(2) : ['0', '14']).map(Number);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'], protocolTimeout: 240000 });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
await p.goto('http://localhost:5173/?scale=1&fresh', { waitUntil: 'load', timeout: 120000 });
await p.waitForFunction(() => document.getElementById('status')?.textContent.includes('Click'), { timeout: 180000 });
await p.evaluate(([x, z]) => { document.getElementById('overlay').classList.add('hidden'); const f = window.__fw; f.ctl.spawn(x, z, f.world, 0); f.cam.focus.copy(f.ctl.pos); }, [X, Z]);
await new Promise((r) => setTimeout(r, +(process.env.WAIT || 4000)));
const c = await p.createCDPSession();
if (process.env.RUN) { await p.keyboard.down('ShiftLeft'); await p.keyboard.down('KeyW'); }
await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 200 }); await c.send('Profiler.start');
await new Promise((r) => setTimeout(r, 4000));
const { profile } = await c.send('Profiler.stop');
const self = new Map(), dt = profile.timeDeltas, total = dt.reduce((a, b) => a + b, 0);
const byId = new Map(profile.nodes.map((n) => [n.id, n]));
for (let i = 0; i < profile.samples.length; i++) {
  const n = byId.get(profile.samples[i]), f = n.callFrame;
  const k = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}`;
  self.set(k, (self.get(k) || 0) + (dt[i] || 0));
}
const rows = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 22);
for (const [k, v] of rows) console.log(`${(v / total * 100).toFixed(1).padStart(5)}%  ${k}`);
await b.close();
