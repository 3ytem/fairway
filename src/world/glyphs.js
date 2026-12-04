// The waystones' glyphs: strokes in a unit square (y down). Carved on the stones, written on parcel tags, inked on
// the map: a parcel's tag is the only thing that tells you where it is going, the map the only thing that shows
// where that glyph stands.
export const GLYPHS = [
  [[[0.5, 0.1], [0.5, 0.9]], [[0.2, 0.35], [0.8, 0.35]], [[0.3, 0.7], [0.5, 0.55], [0.7, 0.7]]],
  [[[0.2, 0.2], [0.8, 0.2], [0.5, 0.85], [0.2, 0.2]], [[0.5, 0.4], [0.5, 0.6]]],
  [[[0.25, 0.15], [0.25, 0.85]], [[0.75, 0.15], [0.75, 0.85]], [[0.25, 0.5], [0.75, 0.5]]],
  [[[0.5, 0.12], [0.85, 0.5], [0.5, 0.88], [0.15, 0.5], [0.5, 0.12]], [[0.5, 0.35], [0.5, 0.65]]],
  [[[0.2, 0.8], [0.5, 0.2], [0.8, 0.8]], [[0.35, 0.55], [0.65, 0.55]], [[0.5, 0.2], [0.5, 0.08]]],
  [[[0.15, 0.5], [0.85, 0.5]], [[0.3, 0.25], [0.5, 0.5], [0.3, 0.75]], [[0.7, 0.25], [0.5, 0.5], [0.7, 0.75]]],
  [[[0.5, 0.1], [0.5, 0.9]], [[0.5, 0.3], [0.8, 0.15]], [[0.5, 0.3], [0.2, 0.15]], [[0.5, 0.65], [0.75, 0.8]], [[0.5, 0.65], [0.25, 0.8]]],
  [[[0.2, 0.3], [0.5, 0.15], [0.8, 0.3], [0.8, 0.7], [0.5, 0.85], [0.2, 0.7], [0.2, 0.3]], [[0.5, 0.35], [0.5, 0.65]], [[0.35, 0.5], [0.65, 0.5]]],
];
// draw glyph k into a 2D context, centred at (x, y), size s
export function strokeGlyph(g, k, x, y, s, width = 0.07) {
  g.save(); g.translate(x - s / 2, y - s / 2); g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = s * width;
  for (const st of GLYPHS[k % GLYPHS.length]) { g.beginPath(); st.forEach(([u, v], i) => (i ? g.lineTo(u * s, v * s) : g.moveTo(u * s, v * s))); g.stroke(); }
  g.restore();
}
export function glyphCanvas(k, size = 128, color = '#ffe2a6', bg = null, glow = true) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, size, size); }
  g.strokeStyle = color; g.shadowColor = color;
  if (glow) { g.globalAlpha = 0.4; g.shadowBlur = size * 0.12; strokeGlyph(g, k, size / 2, size / 2, size, 0.1); }
  g.globalAlpha = 1; g.shadowBlur = glow ? size * 0.04 : 0; strokeGlyph(g, k, size / 2, size / 2, size, 0.055);
  return c;
}
