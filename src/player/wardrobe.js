import * as THREE from 'three';

// How each cloak (and the robe) is made up: its colour, the colour of its trim (the hem band), and a pattern woven
// over the cloth (drawn by the cloak's own shader, src/player/runes.js, so it folds with it) in a colour of its own.
// The tailor does it (the "colours" side of the table). Plain and bands are free; the other patterns are unlocked
// once, for threads earned delivering parcels.
export const PALETTE = {
  crimson: '#8a2a1e', slate: '#34505a', ember: '#b5552a', rust: '#8e4426', saffron: '#d69a2c', ochre: '#b78a42', sand: '#d8c08e',
  bone: '#e8e0cc', snow: '#e6e1d6', moss: '#5a6a34', forest: '#2f5a34', teal: '#2c5f63', sky: '#5d8fb0',
  indigo: '#2e3a6e', plum: '#5a2e4f', rose: '#b06a72', ash: '#6b6a66', midnight: '#1d2230', gold: '#d6a446',
};
export const PATTERNS = [
  { id: 'plain', n: 0, cost: 0, name: 'Plain' }, { id: 'bands', n: 1, cost: 0, name: 'Bands' },
  { id: 'chevrons', n: 2, cost: 3, name: 'Chevrons' }, { id: 'diamonds', n: 3, cost: 4, name: 'Diamonds' },
  { id: 'waves', n: 4, cost: 4, name: 'Waves' }, { id: 'stars', n: 5, cost: 6, name: 'Stars' },
  { id: 'scales', n: 6, cost: 6, name: 'Scales' }, { id: 'glyphs', n: 7, cost: 9, name: 'Glyphs' },
  { id: 'sunburst', n: 8, cost: 12, name: 'Sunburst' },
];
const CLOAK_MAT = { capelet: 'M_Cape', cloak: 'M_CloakRed', mantle: 'M_CloakOchre', grand: 'M_CloakGrand' };
const TRIM_MAT = { cloak: 'M_CloakBand', mantle: 'M_LeatherDk', grand: 'M_CloakBand' };
const DEFAULTS = {
  capelet: { color: 'slate', trim: 'gold', pattern: 'plain', patCol: 'gold', scale: 0.12 },
  cloak: { color: 'crimson', trim: 'gold', pattern: 'plain', patCol: 'gold', scale: 0.12 },
  mantle: { color: 'ochre', trim: 'midnight', pattern: 'plain', patCol: 'bone', scale: 0.12 },
  grand: { color: 'snow', trim: 'gold', pattern: 'plain', patCol: 'gold', scale: 0.12 },
  robe: { color: 'slate', trim: 'gold' },
};

export class Wardrobe {
  constructor(hero, runes) {
    this.hero = hero; this.runes = runes;
    let saved = {}; try { saved = JSON.parse(localStorage.getItem('fairway.wardrobe') || '{}'); } catch { /* fresh */ }
    this.style = {}; for (const k of Object.keys(DEFAULTS)) this.style[k] = { ...DEFAULTS[k], ...(saved.style?.[k] || {}) };
    this.unlocked = new Set(saved.unlocked || ['plain', 'bands']);
  }
  save() { localStorage.setItem('fairway.wardrobe', JSON.stringify({ style: this.style, unlocked: [...this.unlocked] })); }
  threads() { return +(localStorage.getItem('fairway.threads') || 0); }
  // pay threads for a pattern; false if there are not enough
  unlock(id) {
    const P = PATTERNS.find((p) => p.id === id); if (!P || this.unlocked.has(id)) return true;
    const t = this.threads(); if (t < P.cost) return false;
    localStorage.setItem('fairway.threads', String(t - P.cost)); this.unlocked.add(id); this.save(); return true;
  }
  set(target, key, value) { this.style[target][key] = value; this.save(); this.apply(); }
  // put the styles on the materials: the worn cloak (and its trim and pattern), and the robe
  apply() {
    const H = this.hero, mats = H.matsByName || {};
    const col = (name, hex) => { for (const m of mats[name] || []) m.color.set(hex); };
    const R = this.style.robe;
    col('M_Coat', PALETTE[R.color]); col('M_RobeBand', PALETTE[R.trim]);
    const k = H.cloak, S = this.style[k];
    if (!S) return;
    if (CLOAK_MAT[k]) col(CLOAK_MAT[k], PALETTE[S.color]);
    if (TRIM_MAT[k]) col(TRIM_MAT[k], PALETTE[S.trim]);
    const U = this.runes?.cloth?.[k]?.U;
    if (U) {
      const P = PATTERNS.find((p) => p.id === S.pattern) || PATTERNS[0];
      U.uPat.value.set(P.n, S.scale || 0.12, P.n ? 1 : 0, 0);
      U.uPatCol.value.set(PALETTE[S.patCol]).convertSRGBToLinear();
    }
  }
}

// a little square of a pattern, drawn the way the shader weaves it (for the tailor's table)
export function patternSwatch(id, col = '#d6a446', bg = '#8a2a1e', size = 56) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const cb = new THREE.Color(bg), cp = new THREE.Color(col), n = (PATTERNS.find((p) => p.id === id) || PATTERNS[0]).n;
  const fr = (x) => x - Math.floor(x), band = (f, a, b) => (f > a && f < b ? 1 : 0);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const qx = i / size * 3.2, qy = (size - j) / size * 3.2, h = qy * 0.12 + 0.6, arc = qx * 0.12 - 0.2;
    let m = 0;
    if (n === 1) m = band(fr(qy / 2.5), 0, 0.16) + band(fr(qy / 2.5), 0.24, 0.29);
    else if (n === 2) m = band(fr(qy + Math.abs(fr(qx * 0.5) - 0.5) * 1.6), 0, 0.22);
    else if (n === 3) { const gx = Math.abs(fr(qx) - 0.5), gy = Math.abs(fr(qy) - 0.5), d = gx + gy; m = band(d, 0.28, 0.38) + (d < 0.1 ? 1 : 0); }
    else if (n === 4) m = band(fr(qy + 0.2 * Math.sin(qx * 6.2831)), 0, 0.2);
    else if (n === 5) { const cx = fr(qx + 0.5 * (Math.floor(qy) % 2)) - 0.5, cy = fr(qy) - 0.5, a = Math.atan2(cy, cx), r = Math.hypot(cx, cy); m = r < 0.16 + 0.09 * Math.cos(a * 5) ? 1 : 0; }
    else if (n === 6) { const cx = fr(qx + 0.5 * (Math.floor(qy) % 2)) - 0.5, cy = fr(qy), r = Math.hypot(cx, cy); m = band(r, 0.4, 0.5); }
    else if (n === 7) { const cx = Math.floor(qx * 0.7), cy = Math.floor(qy * 0.7), k = fr(Math.sin(cx * 127.1 + cy * 311.7) * 43758.5); const fx = fr(qx * 0.7) - 0.5, fy = fr(qy * 0.7) - 0.5; m = k > 0.45 && (Math.abs(fx) < 0.05 && Math.abs(fy) < 0.3 || Math.abs(fy - 0.1) < 0.05 && Math.abs(fx) < 0.22) ? 1 : 0; }
    else if (n === 8) { const a = Math.atan2(qy - 3.6, qx - 1.6); m = Math.abs(Math.sin(a * 7)) > 0.85 ? 1 : 0; }
    m = Math.min(1, m) * 0.92;
    const o = (j * size + i) * 4;
    img.data[o] = (cb.r + (cp.r - cb.r) * m) * 255; img.data[o + 1] = (cb.g + (cp.g - cb.g) * m) * 255; img.data[o + 2] = (cb.b + (cp.b - cb.b) * m) * 255; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}
