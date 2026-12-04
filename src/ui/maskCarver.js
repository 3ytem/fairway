import { MASK_COLORS, PAINT_COLORS, GLOW_COLORS, SHAPES, EYES, PAINTS } from '../player/mask.js';
import { RUNES, drawGlyph } from '../player/runes.js';

// The mask carver (K): the view comes in close on the mask and the choices lie round it as marks - the shape,
// the eyes, its colour, the paint and its colour, up to three runes and their glow, the eyes' glow, a rim of gold
// or silver, and a crown, a gem, tassels. One line tells what a mark is. K or Escape puts it away.
const CSS = `
.mc{position:fixed;inset:0;z-index:60;display:none;pointer-events:none;font-family:Georgia,serif;color:#f1e6cf;user-select:none}
.mc.on{display:block}
.mc-side{position:absolute;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:14px;pointer-events:auto}
.mc-l{left:4vw}.mc-r{right:4vw;align-items:flex-end}
.mc-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;max-width:330px}
.mc-r .mc-row{justify-content:flex-end}
.mc-lab{font-size:10px;letter-spacing:.32em;opacity:.45;width:100%;margin-bottom:-4px}
.mc-r .mc-lab{text-align:right}
.mc-o{cursor:pointer;opacity:.45;transition:opacity .2s,transform .2s}.mc-o:hover{opacity:.85;transform:translateY(-1px)}.mc-o.on{opacity:1;filter:drop-shadow(0 0 6px rgba(255,230,180,.6))}
.mc-o canvas{width:34px;height:34px;display:block}
.mc-dot{width:16px;height:16px;border-radius:50%;box-shadow:0 0 0 1px rgba(0,0,0,.4)}
.mc-o.on .mc-dot{box-shadow:0 0 0 2px #f1e6cf}
.mc-w{font-size:12px;letter-spacing:.18em}
.mc-tip{position:absolute;left:0;right:0;bottom:6vh;text-align:center;font-size:13px;font-style:italic;opacity:.7;letter-spacing:.05em;pointer-events:none;text-shadow:0 1px 6px #000}
`;
function outlinePreview(shape, size = 68) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d');
  g.strokeStyle = '#f1e6cf'; g.lineWidth = 2.2; g.beginPath();
  for (let j = 0; j <= 48; j++) {
    const a = (j / 48) * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a); let X = cs * 0.074, Y = sn * 0.094;
    if (shape === 'long') { X = cs * 0.064; Y = sn * (sn < 0 ? 0.13 : 0.1); } else if (shape === 'round') { X = cs * 0.085; Y = sn * 0.088; }
    else if (shape === 'heart') { if (Y < 0) X *= 1 + (Y / 0.094) * 0.55; if (Y > 0) Y -= 0.026 * Math.exp(-((X / 0.018) ** 2)); }
    else if (shape === 'crescent') { if (Y > 0) Y = Math.max(0.03, 0.03 + 0.085 * (Math.abs(X) / 0.074) ** 2.2) * Math.min(1, sn * 3); }
    else if (shape === 'half') { if (Y < -0.012) Y = -0.012 - 0.006 * cs * cs; X = cs * 0.08; }
    else if (shape === 'fox') { if (Y < 0) X *= 1 + (Y / 0.094) * 0.75; }
    const x = size / 2 + X * size * 3.2, y = size / 2 - Y * size * 2.6; j ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.stroke();
  if (shape === 'beak') { g.beginPath(); g.moveTo(size / 2 - 5, size / 2 + 4); g.lineTo(size / 2, size / 2 + 24); g.lineTo(size / 2 + 5, size / 2 + 4); g.stroke(); }
  if (shape === 'fox') { for (const s of [1, -1]) { g.beginPath(); g.moveTo(size / 2 + s * 10, size / 2 - 22); g.lineTo(size / 2 + s * 16, size / 2 - 33); g.lineTo(size / 2 + s * 20, size / 2 - 16); g.stroke(); } }
  if (shape === 'horned') { for (const s of [1, -1]) { g.beginPath(); g.moveTo(size / 2 + s * 12, size / 2 - 20); g.quadraticCurveTo(size / 2 + s * 34, size / 2 - 34, size / 2 + s * 30, size / 2 - 12); g.stroke(); } }
  return c;
}
function eyePreview(e, size = 68) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); g.fillStyle = '#f1e6cf';
  const one = (x, y) => { g.beginPath(); if (e === 'round') g.arc(x, y, 6, 0, 7); else if (e === 'slits') g.ellipse(x, y, 10, 2.2, 0, 0, 7); else if (e === 'almond') g.ellipse(x, y, 10, 4.5, 0, 0, 7); else if (e === 'crescent') { g.arc(x, y + 2, 8, Math.PI * 1.05, Math.PI * 1.95); g.arc(x, y + 7, 7, Math.PI * 1.9, Math.PI * 1.1, true); } g.fill(); };
  if (e === 'one') { g.beginPath(); g.arc(size / 2, size / 2, 8, 0, 7); g.fill(); } else if (e === 'visor') g.fillRect(10, size / 2 - 3, size - 20, 6); else { one(size / 2 - 15, size / 2); one(size / 2 + 15, size / 2); }
  return c;
}
function markPreview(m, size = 68) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); g.strokeStyle = '#f1e6cf'; g.fillStyle = '#f1e6cf'; g.lineWidth = 2.5; g.lineCap = 'round';
  const L = (p) => { g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
  const s = size;
  if (m === 'none') { g.globalAlpha = 0.4; g.beginPath(); g.arc(s / 2, s / 2, 14, 0, 7); g.stroke(); }
  if (m === 'tears') { L([[s * 0.35, s * 0.3], [s * 0.36, s * 0.7]]); L([[s * 0.65, s * 0.3], [s * 0.64, s * 0.7]]); }
  if (m === 'split') L([[s / 2, s * 0.15], [s / 2, s * 0.85]]);
  if (m === 'bands') { L([[s * 0.15, s * 0.42], [s * 0.85, s * 0.42]]); g.lineWidth = 1.5; L([[s * 0.15, s * 0.58], [s * 0.85, s * 0.58]]); }
  if (m === 'dots') for (let i = 0; i < 4; i++) for (const sd of [-1, 1]) { g.beginPath(); g.arc(s / 2 + sd * (8 + i * 4), s * 0.35 + i * 7, 2.4, 0, 7); g.fill(); }
  if (m === 'spirals') for (const sd of [-1, 1]) { g.beginPath(); for (let t = 0; t < 12; t += 0.3) { const r = 1 + t * 0.9; const x = s / 2 + sd * 14 + Math.cos(t) * r, y = s / 2 + Math.sin(t) * r; t ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
  if (m === 'crack') { g.strokeStyle = '#e2b04a'; L([[s * 0.4, s * 0.12], [s * 0.45, s * 0.3], [s * 0.4, s * 0.42], [s * 0.6, s * 0.6], [s * 0.56, s * 0.72], [s * 0.66, s * 0.88]]); }
  if (m === 'sun') for (let i = 0; i < 7; i++) { const a = -Math.PI / 2 + (i - 3) * 0.32; L([[s / 2 + Math.cos(a) * 9, s * 0.6 + Math.sin(a) * 9], [s / 2 + Math.cos(a) * 22, s * 0.6 + Math.sin(a) * 22]]); }
  return c;
}
export class MaskCarver {
  constructor(mask) {
    this.mask = mask; this.open = false;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.el = document.createElement('div'); this.el.className = 'mc';
    this.el.innerHTML = '<div class="mc-side mc-l"></div><div class="mc-side mc-r"></div><div class="mc-tip"></div>';
    document.body.appendChild(this.el);
    this.el.addEventListener('mousedown', (e) => e.stopPropagation());
  }
  tip(t) { this.el.querySelector('.mc-tip').textContent = t; }
  show() { this.open = true; this.el.classList.add('on'); this.render(); this.tip('carve your mask'); this.onOpen?.(); }
  close() { if (!this.open) return; this.open = false; this.el.classList.remove('on'); this.onClose?.(); }
  toggle() { if (this.open) this.close(); else this.show(); }
  render() {
    const P = this.mask.p, L = this.el.querySelector('.mc-l'), R = this.el.querySelector('.mc-r'); L.innerHTML = ''; R.innerHTML = '';
    const row = (side, label) => { const lab = document.createElement('div'); lab.className = 'mc-lab'; lab.textContent = label; side.appendChild(lab); const r = document.createElement('div'); r.className = 'mc-row'; side.appendChild(r); return r; };
    const opt = (r, on, content, tip, click) => { const d = document.createElement('div'); d.className = 'mc-o' + (on ? ' on' : ''); d.appendChild(content); d.onmouseenter = () => this.tip(tip); d.onclick = () => { click(); this.render(); this.onPick?.(); }; r.appendChild(d); };
    const dot = (hex) => { const d = document.createElement('div'); d.className = 'mc-dot'; d.style.background = hex; return d; };
    const word = (w) => { const d = document.createElement('div'); d.className = 'mc-w'; d.textContent = w; return d; };
    const set = (k, v) => this.mask.set(k, v);
    let r = row(L, 'shape'); for (const s of SHAPES) opt(r, P.shape === s, outlinePreview(s), s, () => set('shape', s));
    r = row(L, 'eyes'); for (const e of EYES) opt(r, P.eyes === e, eyePreview(e), e === 'one' ? 'one eye' : e, () => set('eyes', e));
    r = row(L, 'colour'); for (const [n, h] of Object.entries(MASK_COLORS)) opt(r, P.color === n, dot(h), n, () => set('color', n));
    r = row(L, 'trim'); for (const t of ['none', 'gold', 'silver']) opt(r, P.trim === t, word(t), t === 'none' ? 'no rim' : `a ${t} rim`, () => set('trim', t));
    r = row(R, 'paint'); for (const m of PAINTS) opt(r, P.marking === m, markPreview(m), m === 'crack' ? 'a crack mended in gold' : m === 'sun' ? 'sun lines' : m, () => set('marking', m));
    r = row(R, 'paint colour'); for (const [n, h] of Object.entries(PAINT_COLORS)) opt(r, P.paint === n, dot(h), n, () => set('paint', n));
    r = row(R, 'runes (up to three)');
    for (const [id, rn] of Object.entries(RUNES)) { const c = drawGlyph(id, 64, rn.color); opt(r, (P.runes || []).includes(id), c, `${rn.name} — carved on the ${['brow', 'left cheek', 'right cheek'][Math.min(2, (P.runes || []).length)]}`, () => { const a = [...(P.runes || [])], i = a.indexOf(id); if (i >= 0) a.splice(i, 1); else { a.push(id); if (a.length > 3) a.shift(); } set('runes', a); }); }
    r = row(R, 'rune glow'); for (const [n, h] of Object.entries(GLOW_COLORS)) opt(r, P.runeGlow === n, dot(h), n, () => set('runeGlow', n));
    r = row(R, 'eye glow'); for (const [n, h] of Object.entries(GLOW_COLORS)) opt(r, P.glow === n, dot(h), n, () => set('glow', n));
    r = row(R, 'adorn'); for (const k of ['crown', 'gem', 'tassels']) opt(r, !!P[k], word(k), k === 'crown' ? 'a crown of rays' : k === 'gem' ? 'a gem on the brow' : 'beaded tassels at the temples', () => set(k, !P[k]));
  }
}
