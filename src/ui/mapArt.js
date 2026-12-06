// The traveler's map: painted once from the world itself in the manner of an old hand-drawn chart.
// Parchment, inked coasts with ripple lines out to sea, hatched mountains with snow on the high teeth,
// dune crescents across the wastes, little trees, rivers, the floating isles with their shadows, sea
// serpents, a compass rose, a cartouche and the names of things.
// landscape, the shape of a screen: the whole test ground and the sea round it (z0 = north, the top)
export const MAP_BOUNDS = { x0: -996, x1: 996, z0: -560, z1: 560 };
export const MAP_W = 3200, MAP_H = 1800;

import { strokeGlyph } from '../world/glyphs.js';
const INK = '#3a2817', INK_SOFT = 'rgba(58,40,23,0.55)', RED = '#8e2414';
function hash(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, o = 5) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += vnoise(x * f, y * f) * a; a *= 0.5; f *= 2.03; } return s; }

export function toMap(x, z) {
  const B = MAP_BOUNDS;
  return [((x - B.x0) / (B.x1 - B.x0)) * MAP_W, ((z - B.z0) / (B.z1 - B.z0)) * MAP_H];
}
function toWorld(px, py) {
  const B = MAP_BOUNDS;
  return [B.x0 + (px / MAP_W) * (B.x1 - B.x0), B.z0 + (py / MAP_H) * (B.z1 - B.z0)];
}

// the world's own chart: the painting the islands were raised from (public/ui/worldmap.jpg, the user's map),
// with the names of the lands lettered over it
const PAINTED = typeof Image !== 'undefined' ? new Image() : null;
if (PAINTED) PAINTED.src = `${import.meta.env?.BASE_URL ?? '/'}ui/worldmap.jpg`;
export const REGION_NAMES = [
  ['Hearthmere', 'mountain', 0, 160, 34], ['Mount Vael', 'mountain', 0, -40, 22], ['The Pale Teeth', 'north', 0, -60, 34],
  ['Wyrdwood', 'forest', 60, 120, 32], ['The Sunscar Wastes', 'desert', 0, 260, 30], ['The Maw', 'crater', 0, 0, 20],
  ['The Ochre Steps', 'plateau', 0, -160, 24], ['Frostholm', null, -1150, 1010, 22], ['The Drift', 'floating', 0, 140, 30],
];
function paintPainted(world) {
  const cv = document.createElement('canvas'); cv.width = MAP_W; cv.height = MAP_H;
  const g = cv.getContext('2d');
  g.fillStyle = '#1f1c1a'; g.fillRect(0, 0, MAP_W, MAP_H);
  const half = world.meta.size / 2, hz = half * (PAINTED.height / PAINTED.width);
  const [ax, ay] = toMap(-half, -hz), [bx, by] = toMap(half, hz);
  g.drawImage(PAINTED, ax, ay, bx - ax, by - ay);
  // names, lettered in pale ink with a dark halo so they read on the dark sea
  const Z = world.meta.zones || {};
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const [nm, zone, dx, dz, size] of REGION_NAMES) {
    const at = zone ? Z[zone] : [0, 0]; if (zone && !at) continue;
    const [mx, my] = toMap(at[0] + dx, at[1] + dz);
    g.font = `italic ${size * 1.6}px Georgia, 'Times New Roman', serif`;
    if ('letterSpacing' in g) g.letterSpacing = `${size * 0.12}px`;
    g.lineJoin = 'round'; g.lineWidth = 7; g.strokeStyle = 'rgba(20,16,12,0.75)'; g.strokeText(nm, mx, my);
    g.fillStyle = 'rgba(236,222,190,0.92)'; g.fillText(nm, mx, my);
  }
  if ('letterSpacing' in g) g.letterSpacing = '0px';
  return cv;
}

export function paintMap(world) {
  if (world.meta?.kind === 'fairway') {
    // the chart covers the whole sea: 16:9 round the 4 km world
    const half = world.meta.size / 2 * 1.055;
    Object.assign(MAP_BOUNDS, { x0: -half, x1: half, z0: -half * 9 / 16, z1: half * 9 / 16 });
    if (PAINTED?.complete && PAINTED.naturalWidth) return paintPainted(world);
  }
  const cv = document.createElement('canvas'); cv.width = MAP_W; cv.height = MAP_H;
  const g = cv.getContext('2d');
  const D = world.D, H = (x, z) => D.h(x, z), M = (x, z, c) => D.m(x, z, c);
  // ---------------------------------------------------------------- parchment + land tint + coastal shading (per pixel)
  const S = 2;   // sample every other pixel, then upscale smoothly
  const w2 = MAP_W / S, h2 = MAP_H / S;
  const img = g.createImageData(w2, h2);
  const hs = new Float32Array(w2 * h2);
  for (let j = 0; j < h2; j++) for (let i = 0; i < w2; i++) { const [x, z] = toWorld(i * S + 1, j * S + 1); hs[j * w2 + i] = H(x, z); }
  for (let j = 0; j < h2; j++) for (let i = 0; i < w2; i++) {
    const k = j * w2 + i, h = hs[k];
    const nx = i / w2, ny = j / h2;
    // parchment: warm, blotched, darker toward the edges, with fibres
    const stain = fbm(nx * 6, ny * 8) * 0.6 + fbm(nx * 30, ny * 30, 3) * 0.25;
    const edge = Math.min(nx, ny, 1 - nx, 1 - ny);
    const burn = 1 - Math.exp(-edge * 14);
    let r = 226 - 40 * stain, gg = 206 - 42 * stain, b = 160 - 40 * stain;
    r *= 0.72 + 0.28 * burn; gg *= 0.68 + 0.32 * burn; b *= 0.6 + 0.4 * burn;
    const fibre = (hash(i * 0.7, j * 3.1) - 0.5) * 8;
    r += fibre; gg += fibre; b += fibre * 0.8;
    if (h > 0) {
      // land: a touch deeper and warmer; relief shaded from the north-west like an engraving's wash
      const hx = (hs[k + (i < w2 - 1 ? 1 : 0)] - hs[k - (i > 0 ? 1 : 0)]), hz = (hs[k + (j < h2 - 1 ? w2 : 0)] - hs[k - (j > 0 ? w2 : 0)]);
      const shade = Math.max(-1, Math.min(1, (-hx * 0.7 - hz * 0.7) / 40));
      const [x, z] = toWorld(i * S + 1, j * S + 1);
      const sand = M(x, z, 0), forest = M(x, z, 3), grass = M(x, z, 1);
      r -= 12; gg -= 16; b -= 26;
      // watercolour washes by ground: meadow a soft sage, woods a deep green, sand ochre, bare dirt umber
      const dirt = M(x, z, 2);
      r += sand * 18 - forest * 52 - grass * 26 - dirt * 6; gg += sand * 6 - forest * 22 - grass * 4 - dirt * 14; b -= sand * 24 + forest * 38 + grass * 34 + dirt * 26;
      // a soft bleed at the wash's edge, like pigment pooling
      const bleed = fbm(x * 0.02 + 5, z * 0.02, 3); r -= bleed * 10; gg -= bleed * 8; b -= bleed * 6;
      r += shade * 26; gg += shade * 24; b += shade * 20;
      if (h > 60) { const sn = Math.min(1, (h - 60) / 30); r += (240 - r) * sn * 0.7; gg += (236 - gg) * sn * 0.7; b += (222 - b) * sn * 0.7; }
    } else {
      // sea: paler, a faint cool wash in the deep
      const deep = Math.min(1, -h / 60);
      r -= 6 + 10 * deep; gg -= 2 + 4 * deep; b += 2 - 4 * deep;
    }
    const o = k * 4; img.data[o] = r; img.data[o + 1] = gg; img.data[o + 2] = b; img.data[o + 3] = 255;
  }
  const tmp = document.createElement('canvas'); tmp.width = w2; tmp.height = h2; tmp.getContext('2d').putImageData(img, 0, 0);
  g.imageSmoothingEnabled = true; g.drawImage(tmp, 0, 0, MAP_W, MAP_H);
  // ---------------------------------------------------------------- engraved ripple lines along the coasts, and the coastline itself
  const st = 3, GW = Math.ceil(MAP_W / st) + 1, GH = Math.ceil(MAP_H / st) + 1, SDG = new Float32Array(GW * GH);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) { const [x, z] = toWorld(i * st, j * st); SDG[j * GW + i] = D.sd(x, z); }
  const sdAt = (px, py) => SDG[Math.min(GH - 1, Math.round(py / st)) * GW + Math.min(GW - 1, Math.round(px / st))];
  const contour = (level, width, color, alpha) => {
    g.strokeStyle = color; g.lineWidth = width; g.globalAlpha = alpha;
    g.beginPath();
    for (let py = 0; py < MAP_H - st; py += st) for (let px = 0; px < MAP_W - st; px += st) {
      // marching squares (one segment per cell is enough at this size)
      const a = sdAt(px, py) - level, b2 = sdAt(px + st, py) - level, c = sdAt(px + st, py + st) - level, d = sdAt(px, py + st) - level;
      const pts = [];
      const e = (v0, v1, x0, y0, x1, y1) => { const t = v0 / (v0 - v1); pts.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]); };
      if ((a > 0) !== (b2 > 0)) e(a, b2, px, py, px + st, py);
      if ((b2 > 0) !== (c > 0)) e(b2, c, px + st, py, px + st, py + st);
      if ((c > 0) !== (d > 0)) e(c, d, px + st, py + st, px, py + st);
      if ((d > 0) !== (a > 0)) e(d, a, px, py + st, px, py);
      if (pts.length >= 2) { g.moveTo(pts[0][0], pts[0][1]); g.lineTo(pts[1][0], pts[1][1]); if (pts.length === 4) { g.moveTo(pts[2][0], pts[2][1]); g.lineTo(pts[3][0], pts[3][1]); } }
    }
    g.stroke(); g.globalAlpha = 1;
  };
  for (let k = 1; k <= 6; k++) contour(k * 34, 1.1, INK, 0.42 - k * 0.055);
  contour(4, 5, 'rgba(58,40,23,0.18)', 1);          // a soft shadow along the inside of the coast
  contour(0, 2.6, INK, 0.95);
  // ---------------------------------------------------------------- glyphs on a jittered grid
  const slope = (x, z) => { const e = 8; return Math.hypot(H(x + e, z) - H(x - e, z), H(x, z + e) - H(x, z - e)) / (2 * e); };
  g.lineCap = 'round'; g.lineJoin = 'round';
  const mountain = (px, py, s, snow) => {
    const w = s * 1.25, hgt = s * (1.2 + hash(px, py) * 0.6);
    g.fillStyle = 'rgba(232,214,170,0.92)';
    g.beginPath(); g.moveTo(px - w, py); g.lineTo(px - w * 0.1, py - hgt); g.lineTo(px + w, py); g.closePath(); g.fill();
    g.strokeStyle = INK; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(px - w, py); g.lineTo(px - w * 0.1, py - hgt); g.lineTo(px + w, py); g.stroke();
    // shaded east face: hatching
    g.lineWidth = 0.9; g.strokeStyle = INK_SOFT;
    for (let k = 1; k < 6; k++) { const t = k / 6; g.beginPath(); g.moveTo(px - w * 0.1 + w * 1.1 * t * 0.15, py - hgt * (1 - t)); g.lineTo(px + w * t * 0.8, py); g.stroke(); }
    if (snow) { g.fillStyle = '#f4efe2'; g.beginPath(); g.moveTo(px - w * 0.1, py - hgt); g.lineTo(px - w * 0.42, py - hgt * 0.62); g.lineTo(px - w * 0.15, py - hgt * 0.7); g.lineTo(px + w * 0.05, py - hgt * 0.58); g.lineTo(px + w * 0.26, py - hgt * 0.68); g.closePath(); g.fill(); g.strokeStyle = INK; g.lineWidth = 1; g.stroke(); }
  };
  const tree = (px, py, s) => {
    g.fillStyle = 'rgba(70,82,40,0.55)'; g.strokeStyle = INK; g.lineWidth = 1;
    g.beginPath(); g.arc(px, py - s, s, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(px, py); g.lineTo(px, py - s * 0.2); g.stroke();
  };
  const dune = (px, py, s) => {
    g.strokeStyle = 'rgba(100,62,30,0.75)'; g.lineWidth = 1.2;
    g.beginPath(); g.arc(px, py + s * 0.8, s, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
    g.fillStyle = 'rgba(100,62,30,0.35)'; for (let k = 0; k < 3; k++) { g.fillRect(px - s * 0.5 + k * s * 0.5 + (hash(px + k, py) - 0.5) * 3, py + s * 0.2, 1.2, 1.2); }
  };
  const glyphs = [];
  for (let py = 20; py < MAP_H - 20; py += 15) for (let px = 20; px < MAP_W - 20; px += 15) {
    const jx = px + (hash(px, py) - 0.5) * 12, jy = py + (hash(py, px) - 0.5) * 12;
    const [x, z] = toWorld(jx, jy);
    const h = H(x, z); if (h < 2) continue;
    const sl = slope(x, z), sand = M(x, z, 0), fo = M(x, z, 3);
    if (h > 22 && sl > 0.25 && hash(jx * 3, jy) < 0.7) glyphs.push(['m', jx, jy, 9 + Math.min(12, h / 8), h > 60]);
    else if (fo > 0.5 && hash(jx, jy * 5) < 0.7) glyphs.push(['t', jx, jy, 3.5 + hash(jx, jy) * 1.5]);
    else if (sand > 0.7 && h > 4 && hash(jx * 7, jy * 2) < 0.4) glyphs.push(['d', jx, jy, 8 + hash(jx, jy) * 5]);
  }
  glyphs.sort((a, b) => a[2] - b[2]);     // paint from the top down so lower glyphs overlap
  for (const q of glyphs) { if (q[0] === 'm') mountain(q[1], q[2], q[3], q[4]); else if (q[0] === 't') tree(q[1], q[2], q[3]); else dune(q[1], q[2], q[3]); }
  // ---------------------------------------------------------------- rivers and waterfalls
  g.strokeStyle = 'rgba(52,72,92,0.85)'; g.lineWidth = 1.8;
  for (const st of world.meta.streams) { g.beginPath(); st.pts.forEach(([x, z], i) => { const [px, py] = toMap(x, z); if (i) g.lineTo(px, py); else g.moveTo(px, py); }); g.stroke(); }
  for (const f of world.fallInfo || []) { const [px, py] = toMap(f.pts[0].x, f.pts[0].z); g.fillStyle = 'rgba(52,72,92,0.9)'; for (let k = 0; k < 3; k++) g.fillRect(px - 2 + k * 2, py, 1, 7); }
  // ---------------------------------------------------------------- floating isles: their shadow on the land, the isle above it
  for (const [x, , z, r] of world.meta2?.floaters || []) {
    const [px, py] = toMap(x, z), pr = (r / (MAP_BOUNDS.x1 - MAP_BOUNDS.x0)) * MAP_W;
    g.setLineDash([2, 3]); g.strokeStyle = INK_SOFT; g.lineWidth = 1; g.beginPath(); g.ellipse(px + pr * 0.8, py + pr * 1.6, pr * 0.9, pr * 0.45, 0, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    g.fillStyle = 'rgba(205,190,150,0.95)'; g.strokeStyle = INK; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(px - pr, py); g.quadraticCurveTo(px - pr * 0.4, py + pr * 1.8, px, py + pr * 2.2); g.quadraticCurveTo(px + pr * 0.4, py + pr * 1.8, px + pr, py); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = 'rgba(110,120,60,0.8)'; g.beginPath(); g.ellipse(px, py, pr, pr * 0.42, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    for (let k = -2; k <= 2; k++) { g.strokeStyle = 'rgba(60,80,30,0.7)'; g.beginPath(); g.moveTo(px + k * pr * 0.35, py + pr * 0.3); g.lineTo(px + k * pr * 0.35 + 1, py + pr * (0.9 + 0.3 * hash(k, px))); g.stroke(); }
  }
  // ---------------------------------------------------------------- warnings: worms and scorpions
  const worm = (px, py, s) => {
    g.strokeStyle = INK; g.lineWidth = 2.2; g.fillStyle = 'rgba(150,90,50,0.35)';
    g.beginPath(); g.moveTo(px - s * 2, py + s * 0.3); g.bezierCurveTo(px - s * 1.2, py - s * 2.2, px - s * 0.2, py - s * 2.4, px + s * 0.4, py - s * 0.8); g.stroke();
    g.beginPath(); g.ellipse(px + s * 0.5, py - s * 0.7, s * 0.55, s * 0.4, -0.6, 0, Math.PI * 2); g.fill(); g.stroke();
    for (let k = 0; k < 7; k++) { const a = -0.6 + (k / 6) * 2.4; g.beginPath(); g.moveTo(px + s * 0.5 + Math.cos(a) * s * 0.4, py - s * 0.7 + Math.sin(a) * s * 0.3); g.lineTo(px + s * 0.5 + Math.cos(a) * s * 0.62, py - s * 0.7 + Math.sin(a) * s * 0.46); g.lineWidth = 1.1; g.stroke(); }
    g.lineWidth = 1.2; for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(px - s * 2 + k * s * 0.5, py + s * 0.5, s * 0.25, Math.PI, 0); g.stroke(); }
  };
  const ws = world.meta2?.wormGrounds || [];
  ws.slice(0, 3).forEach(([x, z], i) => { const [px, py] = toMap(x, z); worm(px, py, 11 + i * 2); });
  const scorp = (px, py, s) => {
    g.strokeStyle = INK; g.lineWidth = 1.3; g.fillStyle = INK_SOFT;
    g.beginPath(); g.ellipse(px, py, s, s * 0.45, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(px - s, py); g.quadraticCurveTo(px - s * 2.2, py - s * 0.4, px - s * 1.6, py - s * 1.6); g.stroke();
    for (const sy of [-1, 1]) { g.beginPath(); g.moveTo(px + s, py + sy * s * 0.2); g.lineTo(px + s * 1.8, py + sy * s * 0.6); g.stroke(); for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(px - s * 0.5 + k * s * 0.5, py + sy * s * 0.4); g.lineTo(px - s * 0.6 + k * s * 0.5, py + sy * s * 1.1); g.stroke(); } }
  };
  (world.meta2?.nests || []).forEach(([x, z], i) => { if (i % 2) return; const [px, py] = toMap(x, z); scorp(px, py, 4); });
  // ---------------------------------------------------------------- the airship's berth
  { const mo = world.meta.moor || { x: 0, z: 0 }; const [px, py] = toMap(mo.x, mo.z); g.strokeStyle = INK; g.fillStyle = 'rgba(226,206,160,0.95)'; g.lineWidth = 1.3;
    g.beginPath(); g.ellipse(px, py - 12, 14, 5.5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(px - 7, py - 2); g.lineTo(px + 7, py - 2); g.lineTo(px + 5, py + 2); g.lineTo(px - 5, py + 2); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(px - 6, py - 8); g.lineTo(px - 5, py - 2); g.moveTo(px + 6, py - 8); g.lineTo(px + 5, py - 2); g.stroke(); }
  // ---------------------------------------------------------------- sea serpents and a ship in the open water
  const serpent = (px, py, s, flip) => {
    g.save(); g.translate(px, py); g.scale(flip ? -1 : 1, 1);
    g.strokeStyle = INK; g.lineWidth = 2; g.fillStyle = 'rgba(80,96,80,0.35)';
    for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(-s * 1.6 + k * s * 1.3, 0, s * 0.55, Math.PI, 0); g.fill(); g.stroke(); }
    g.beginPath(); g.moveTo(s * 1.9, 0); g.quadraticCurveTo(s * 2.1, -s * 1.6, s * 2.8, -s * 1.4); g.quadraticCurveTo(s * 3.1, -s * 1.1, s * 2.7, -s * 0.9); g.stroke();
    g.lineWidth = 1; for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(-s * 2.4 + k * s * 1.1, s * 0.15); g.quadraticCurveTo(-s * 2.0 + k * s * 1.1, s * 0.35, -s * 1.6 + k * s * 1.1, s * 0.15); g.stroke(); }
    g.restore();
  };
  serpent(...toMap(760, -420), 16, false); serpent(...toMap(-780, 380), 14, true); serpent(...toMap(700, 470), 12, true);
  // ---------------------------------------------------------------- names
  const label = (text, x, z, size, opts = {}) => {
    const [px, py] = toMap(x, z);
    g.save(); g.translate(px, py); g.rotate(opts.rot || 0);
    g.font = `${opts.italic === false ? '' : 'italic '}${size}px "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const spaced = opts.spaced ? text.split('').join(String.fromCharCode(8202)) : text;
    g.fillStyle = 'rgba(232,214,170,0.55)'; g.fillText(spaced, 1.5, 1.5);
    g.fillStyle = opts.color || INK; g.fillText(spaced, 0, 0);
    g.restore();
  };
  const Z = world.meta.zones || {};
  const at = (k, dz = 0) => (Z[k] ? [Z[k][0], Z[k][1] + dz] : null);
  label('THE TEST GROUNDS', 0, -160, 44, { spaced: true });
  if (Z.swatches) label('the Swatches', ...at('swatches', -26), 22);
  if (Z.ramps) label('the Ramps', ...at('ramps', 62), 22, { rot: -0.1 });
  if (Z.mountain) label('the Mountain', ...at('mountain', 175), 26);
  if (Z.dunes) label('THE DUNES', ...at('dunes', -40), 34, { spaced: true, rot: -0.06 });
  if (Z.dunes) label('here the earth swallows', ...at('dunes', 0), 18);
  if (Z.pond) label('the Pond', ...at('pond', 50), 20);
  if (Z.forest) label('the Wood', ...at('forest', 0), 22);
  if (Z.props) label('the Yard', ...at('props', 26), 18);
  if (Z.beach) label('the Long Beach', ...at('beach', -10), 22);
  label('THE PALE SEA', -760, 470, 34, { spaced: true, rot: -0.05 });
  { const mo = world.meta.moor; if (mo) label('the Mooring', mo.x, mo.z + 34, 16); }
  // ---------------------------------------------------------------- compass rose
  const rose = (px, py, R) => {
    g.save(); g.translate(px, py);
    g.strokeStyle = INK; g.lineWidth = 1;
    g.beginPath(); g.arc(0, 0, R * 1.05, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(0, 0, R * 0.98, 0, Math.PI * 2); g.stroke();
    for (let k = 0; k < 32; k++) { const a = (k / 32) * Math.PI * 2; g.beginPath(); g.moveTo(Math.cos(a) * R * 0.98, Math.sin(a) * R * 0.98); g.lineTo(Math.cos(a) * R * (k % 4 ? 0.92 : 0.86), Math.sin(a) * R * (k % 4 ? 0.92 : 0.86)); g.stroke(); }
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 - Math.PI / 2, L = k % 2 ? R * 0.55 : R * 0.9, w = k % 2 ? R * 0.08 : R * 0.13;
      const ca = Math.cos(a), sa = Math.sin(a), cp = Math.cos(a + Math.PI / 2), sp = Math.sin(a + Math.PI / 2);
      for (const side of [1, -1]) { g.beginPath(); g.moveTo(0, 0); g.lineTo(ca * L, sa * L); g.lineTo(cp * w * side, sp * w * side); g.closePath(); g.fillStyle = side > 0 ? INK : 'rgba(232,214,170,0.95)'; g.fill(); g.stroke(); }
    }
    g.font = 'bold 22px "Palatino Linotype", Palatino, Georgia, serif'; g.fillStyle = RED; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('N', 0, -R * 1.22);
    g.restore();
  };
  rose(...toMap(820, -400), 90);
  // ---------------------------------------------------------------- cartouche with the title, and a scale
  {
    const cx = MAP_W * 0.2, cy = MAP_H * 0.92;
    g.fillStyle = 'rgba(230,212,166,0.95)'; g.strokeStyle = INK; g.lineWidth = 2;
    g.beginPath(); g.moveTo(cx - 200, cy - 34); g.lineTo(cx + 200, cy - 34); g.quadraticCurveTo(cx + 240, cy, cx + 200, cy + 34); g.lineTo(cx - 200, cy + 34); g.quadraticCurveTo(cx - 240, cy, cx - 200, cy - 34); g.closePath(); g.fill(); g.stroke();
    for (const sx of [-1, 1]) { g.beginPath(); g.moveTo(cx + sx * 200, cy - 34); g.quadraticCurveTo(cx + sx * 260, cy - 50, cx + sx * 250, cy - 10); g.quadraticCurveTo(cx + sx * 245, cy + 10, cx + sx * 225, cy); g.stroke(); }
    g.font = '40px "Palatino Linotype", Palatino, Georgia, serif'; g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('F A I R W A Y', cx, cy - 4);
    g.font = 'italic 15px "Palatino Linotype", Palatino, Georgia, serif'; g.fillText('a chart of the test grounds', cx, cy + 22);
    // scale bar: two leagues
    const [ax] = toMap(0, 0), [bx] = toMap(200, 0), L = bx - ax;
    const sx0 = MAP_W * 0.72, sy0 = MAP_H * 0.93;
    g.lineWidth = 1.5; g.strokeRect(sx0, sy0, L, 8);
    for (let k = 0; k < 4; k++) if (k % 2 === 0) g.fillRect(sx0 + (k * L) / 4, sy0, L / 4, 8);
    g.font = 'italic 14px "Palatino Linotype", Palatino, Georgia, serif'; g.fillText('two hundred paces', sx0 + L / 2, sy0 + 22);
  }
  // ---------------------------------------------------------------- a faint graticule, as on a surveyor's chart
  g.save(); g.strokeStyle = 'rgba(58,40,23,0.13)'; g.lineWidth = 1; g.setLineDash([2, 6]);
  for (let wx = -800; wx <= 800; wx += 200) { const [px] = toMap(wx, 0); g.beginPath(); g.moveTo(px, 40); g.lineTo(px, MAP_H - 40); g.stroke(); }
  for (let wz = -400; wz <= 400; wz += 200) { const [, py] = toMap(0, wz); g.beginPath(); g.moveTo(40, py); g.lineTo(MAP_W - 40, py); g.stroke(); }
  g.restore();
  // ---------------------------------------------------------------- corner ornaments
  const corner = (cx, cy, sx, sy) => {
    g.save(); g.translate(cx, cy); g.scale(sx, sy); g.strokeStyle = INK; g.lineWidth = 2; g.fillStyle = 'rgba(142,36,20,0.85)';
    g.beginPath(); g.moveTo(0, 70); g.quadraticCurveTo(0, 0, 70, 0); g.stroke();
    g.beginPath(); g.moveTo(14, 70); g.quadraticCurveTo(14, 14, 70, 14); g.stroke();
    g.beginPath(); g.arc(22, 22, 9, 0, Math.PI * 2); g.fill(); g.stroke();
    for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(40 + k * 14, 7, 3, 0, Math.PI * 2); g.fill(); g.beginPath(); g.arc(7, 40 + k * 14, 3, 0, Math.PI * 2); g.fill(); }
    g.restore();
  };
  corner(40, 40, 1, 1); corner(MAP_W - 40, 40, -1, 1); corner(40, MAP_H - 40, 1, -1); corner(MAP_W - 40, MAP_H - 40, -1, -1);
  // ---------------------------------------------------------------- border
  g.strokeStyle = INK; g.lineWidth = 3; g.strokeRect(22, 22, MAP_W - 44, MAP_H - 44);
  g.lineWidth = 1; g.strokeRect(32, 32, MAP_W - 64, MAP_H - 64);
  for (let k = 0; k < 140; k++) { const t = k / 140; for (const [x0, y0, x1, y1] of [[32, 32, MAP_W - 32, 32], [32, MAP_H - 32, MAP_W - 32, MAP_H - 32]]) { const x = x0 + (x1 - x0) * t; g.beginPath(); g.moveTo(x, y0 - 5); g.lineTo(x + 4, y0 - 5); g.stroke(); } }
  return cv;
}

// what the sheet shows: a window onto the painted map (centre cx, cy in map pixels; zoom 1 = all of it),
// the traveler's mark, and the pins they have placed. Out is the sheet's canvas (16:9).
export const SHEET_PX = [1600, 900];
export function viewRect(view) {
  const w = MAP_W / view.zoom, h = MAP_H / view.zoom;
  return [view.cx - w / 2, view.cy - h / 2, w, h];
}
export function clampView(view) {
  view.zoom = Math.max(1, Math.min(6, view.zoom));
  const w = MAP_W / view.zoom / 2, h = MAP_H / view.zoom / 2;
  view.cx = Math.max(w, Math.min(MAP_W - w, view.cx)); view.cy = Math.max(h, Math.min(MAP_H - h, view.cy));
  return view;
}
// sheet uv (0..1, v up) -> map pixel, and back
export function uvToMap(view, u, v) { const [x0, y0, w, h] = viewRect(view); return [x0 + u * w, y0 + (1 - v) * h]; }
export function mapToWorld(px, py) { return toWorld(px, py); }
// the clouds over the places not yet seen: a bank of painted cloud (made once, in map space) cut by where the
// traveler has been (src/world/explore.js), with soft lit edges
let CLOUD = null, fogC = null, fogV = -1, fogTmp = null;
function cloudTex() {
  if (CLOUD) return CLOUD;
  // a sea of painted cumulus in the chart's dusky tones: banks of merged puffs with flat bellies, drawn row by
  // row back to front, a flat body tone, a lit crown and a shadowed underside (no gloss: painted, not shiny)
  const w = 1200, h = 675; CLOUD = document.createElement('canvas'); CLOUD.width = w; CLOUD.height = h;
  const g = CLOUD.getContext('2d');
  g.fillStyle = '#4d463f'; g.fillRect(0, 0, w, h);
  let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const rows = 17;
  for (let row = -1; row < rows + 1; row++) {
    const y0 = (row / rows) * h, depth = row / rows;
    const body = `rgb(${132 + 40 * depth | 0},${121 + 37 * depth | 0},${106 + 32 * depth | 0})`;
    const lit = `rgba(${226},${214},${190},${0.5 + 0.3 * depth})`;
    for (let k = 0; k < 9; k++) {
      const cx = (k / 9) * w + rnd() * 120 - 30 + (row % 2) * 60, cy = y0 + rnd() * 16, W = 110 + rnd() * 150, n = 4 + Math.floor(rnd() * 4);
      const puffs = [];
      for (let i = 0; i < n; i++) { const t = i / (n - 1) - 0.5; puffs.push([cx + t * W, cy - (1 - Math.abs(t) * 2) * 14 - rnd() * 8, 16 + (1 - Math.abs(t) * 1.6) * 22 + rnd() * 8]); }
      // underside shadow, body (puffs + a flat belly), lit crowns
      g.fillStyle = 'rgba(38,32,27,0.45)';
      g.beginPath(); g.ellipse(cx + 6, cy + 12, W * 0.62, 12, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = body; g.beginPath();
      for (const [x, y, r] of puffs) { g.moveTo(x + r, y); g.arc(x, y, r, 0, Math.PI * 2); }
      g.rect(cx - W * 0.55, cy - 4, W * 1.1, 12); g.fill();
      g.strokeStyle = lit; g.lineWidth = 3; g.lineCap = 'round';
      for (const [x, y, r] of puffs) { g.beginPath(); g.arc(x, y, r - 2.5, Math.PI * 1.15, Math.PI * 1.7); g.stroke(); }
      g.strokeStyle = 'rgba(34,28,22,0.5)'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(cx - W * 0.55, cy + 8); g.lineTo(cx + W * 0.55, cy + 8); g.stroke();
    }
  }
  return CLOUD;
}
function fogCanvas(explore) {
  const fw = 800, fh = 450;
  if (!fogC) { fogC = document.createElement('canvas'); fogC.width = fw; fogC.height = fh; }
  if (fogV === explore.version) return fogC;
  fogV = explore.version;
  const n = explore.n, m = document.createElement('canvas'); m.width = m.height = n;
  const mg = m.getContext('2d'), id = mg.createImageData(n, n);
  for (let k = 0; k < n * n; k++) id.data[k * 4 + 3] = 255 - explore.grid[k];
  mg.putImageData(id, 0, 0);
  const g = fogC.getContext('2d');
  g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, fw, fh);
  g.fillStyle = '#000'; g.fillRect(0, 0, fw, fh);
  const [ax, ay] = toMap(-explore.half, -explore.half), [bx, by] = toMap(explore.half, explore.half);
  const sx = fw / MAP_W, sy = fh / MAP_H;
  g.clearRect(ax * sx, ay * sy, (bx - ax) * sx, (by - ay) * sy);
  g.imageSmoothingEnabled = true; g.drawImage(m, ax * sx, ay * sy, (bx - ax) * sx, (by - ay) * sy);
  return fogC;
}
function drawFog(g, explore, x0, y0, w, h) {
  const [SX, SY] = SHEET_PX;
  if (!fogTmp) { fogTmp = document.createElement('canvas'); fogTmp.width = SX; fogTmp.height = SY; }
  const t = fogTmp.getContext('2d'), C = cloudTex(), F = fogCanvas(explore);
  t.globalCompositeOperation = 'source-over'; t.clearRect(0, 0, SX, SY);
  const cx = C.width / MAP_W, cy = C.height / MAP_H;
  t.drawImage(C, x0 * cx, y0 * cy, w * cx, h * cy, 0, 0, SX, SY);
  t.globalCompositeOperation = 'destination-in';
  t.filter = 'blur(10px)';
  const fx = F.width / MAP_W, fy = F.height / MAP_H;
  t.drawImage(F, x0 * fx, y0 * fy, w * fx, h * fy, 0, 0, SX, SY);
  t.filter = 'none'; t.globalCompositeOperation = 'source-over';
  g.save(); g.shadowColor = 'rgba(20,14,8,0.6)'; g.shadowBlur = 22; g.drawImage(fogTmp, 0, 0); g.restore();
}
export function composeMap(base, view, px, pz, yaw, pins, out, hover, marks = [], explore = null) {
  out = out || document.createElement('canvas'); out.width = SHEET_PX[0]; out.height = SHEET_PX[1];
  const g = out.getContext('2d');
  const [x0, y0, w, h] = viewRect(view), sx = SHEET_PX[0] / w, sy = SHEET_PX[1] / h;
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(base, x0, y0, w, h, 0, 0, SHEET_PX[0], SHEET_PX[1]);
  const T = (wx, wz) => { const [mx, my] = toMap(wx, wz); return [(mx - x0) * sx, (my - y0) * sy]; };
  // the waystones: each its glyph inked in a ring, its name under it (a parcel's tag bears one of these glyphs)
  const zk = Math.min(1.6, 0.75 + view.zoom * 0.2);
  for (const m of marks) {
    const [mx, my] = T(m.x, m.z); if (mx < -60 || my < -60 || mx > SHEET_PX[0] + 60 || my > SHEET_PX[1] + 60) continue;
    g.save(); g.translate(mx, my); g.scale(zk, zk);
    g.fillStyle = 'rgba(240,222,180,0.85)'; g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 21, 0, Math.PI * 2); g.fill(); g.stroke();
    g.lineWidth = 0.8; g.beginPath(); g.arc(0, 0, 25, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = RED; strokeGlyph(g, m.glyph, 0, 0, 30, 0.09);
    g.fillStyle = INK; g.font = 'italic 15px Georgia, serif'; g.textAlign = 'center'; g.fillText(m.name, 0, 44);
    g.restore();
  }
  if (explore) drawFog(g, explore, x0, y0, w, h);
  // where they stand, and which way they face
  const [x, y] = T(px, pz);
  g.save(); g.translate(x, y);
  g.strokeStyle = RED; g.lineWidth = 4; g.lineCap = 'round';
  g.beginPath(); g.moveTo(-10, -10); g.lineTo(10, 10); g.moveTo(10, -10); g.lineTo(-10, 10); g.stroke();
  g.beginPath(); g.arc(0, 0, 18, 0, Math.PI * 2); g.lineWidth = 1.6; g.stroke();
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  g.beginPath(); g.moveTo(fx * 20, fz * 20); g.lineTo(fx * 36, fz * 36); g.lineWidth = 2.6; g.stroke();
  g.restore();
  // pins: a red-headed pin stuck in the chart, with its shadow
  for (const p of pins) {
    const [qx, qy] = T(p.x, p.z), big = p === hover ? 1.25 : 1;
    g.save(); g.translate(qx, qy); g.scale(big, big);
    g.strokeStyle = 'rgba(40,25,10,0.35)'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 0); g.lineTo(10, -4); g.stroke();
    g.strokeStyle = '#5a5248'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(0, 0); g.lineTo(-6, -22); g.stroke();
    g.fillStyle = RED; g.strokeStyle = INK; g.lineWidth = 1.2; g.beginPath(); g.arc(-7, -25, 7, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = 'rgba(255,230,200,0.7)'; g.beginPath(); g.arc(-9, -27, 2.2, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  return out;
}
