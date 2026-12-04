import * as THREE from 'three';

// Runes sewn into a cloak. Each cloak has its own slots (the long cloaks three: low on the back and one on each
// side; the short ones two, on the shoulders); the tailor sews them in (src/ui/tailor.js). A sewn rune shows on
// the cloth as a glowing sigil that rides the cloak's bones, brightens when its gift is working, and gives it:
//   wind    jump higher; hold jump while falling and the cloak catches the air (a glide)
//   swift   run faster
//   stone   a scorpion's claw or sting throws you much less far
//   ember   a warm glow about you, and your lantern burns brighter at night
//   deep    swim faster
//   still   walk (or creep) and the sandworms do not feel you; only running draws them
//   warn    the rune burns red, and you hear it, when a sandworm is hunting you
export const RUNES = {
  wind:  { name: 'Wind',  color: '#9fe3ff', desc: 'Jump higher. Hold jump while falling and the cloak catches the air.' },
  swift: { name: 'Swift', color: '#ffe28a', desc: 'Run faster.' },
  stone: { name: 'Stone', color: '#d9c7a6', desc: 'Claws and stings throw you far less.' },
  ember: { name: 'Ember', color: '#ff9a4a', desc: 'A warm glow about you; your lantern burns brighter at night.' },
  deep:  { name: 'Deep',  color: '#5fd0c4', desc: 'Swim faster.' },
  still: { name: 'Still', color: '#c9b8ff', desc: 'Walk or creep and the sandworms do not feel you.' },
  warn:  { name: 'Warning', color: '#ff6a5a', desc: 'Burns and hums when a sandworm is hunting you.' },
};
// strokes of each glyph in a unit square (y down), drawn as glowing lines
export const GLYPH = {
  wind: [[[0.5, 0.1], [0.5, 0.9]], [[0.5, 0.3], [0.78, 0.12]], [[0.5, 0.5], [0.78, 0.32]], [[0.5, 0.72], [0.28, 0.9]]],
  swift: [[[0.62, 0.08], [0.32, 0.5], [0.62, 0.5], [0.36, 0.92]], [[0.36, 0.92], [0.34, 0.74]], [[0.36, 0.92], [0.52, 0.82]]],
  stone: [[[0.5, 0.1], [0.86, 0.5], [0.5, 0.9], [0.14, 0.5], [0.5, 0.1]], [[0.5, 0.1], [0.5, 0.9]], [[0.32, 0.5], [0.68, 0.5]]],
  ember: [[[0.5, 0.92], [0.5, 0.45]], [[0.5, 0.45], [0.3, 0.6], [0.5, 0.1], [0.7, 0.6], [0.5, 0.45]], [[0.36, 0.92], [0.64, 0.92]]],
  deep: [[[0.5, 0.08], [0.5, 0.55]], [[0.14, 0.62], [0.32, 0.55], [0.5, 0.62], [0.68, 0.55], [0.86, 0.62]], [[0.14, 0.8], [0.32, 0.73], [0.5, 0.8], [0.68, 0.73], [0.86, 0.8]]],
  still: [[[0.5, 0.12], [0.78, 0.28], [0.78, 0.72], [0.5, 0.88], [0.22, 0.72], [0.22, 0.28], [0.5, 0.12]], [[0.3, 0.5], [0.7, 0.5]]],
  warn: [[[0.1, 0.5], [0.3, 0.3], [0.5, 0.24], [0.7, 0.3], [0.9, 0.5], [0.7, 0.7], [0.5, 0.76], [0.3, 0.7], [0.1, 0.5]], [[0.5, 0.42], [0.5, 0.58]], [[0.5, 0.06], [0.5, 0.16]], [[0.5, 0.84], [0.5, 0.94]]],
};
export function drawGlyph(id, size = 128, color = '#ffffff', glow = true) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  g.strokeStyle = color; g.lineCap = 'round'; g.lineJoin = 'round';
  const pass = (w, blur, a) => {
    g.globalAlpha = a; g.lineWidth = w; g.shadowColor = color; g.shadowBlur = blur;
    for (const st of GLYPH[id] || []) { g.beginPath(); st.forEach(([x, y], i) => (i ? g.lineTo(x * size, y * size) : g.moveTo(x * size, y * size))); g.stroke(); }
  };
  if (glow) pass(size * 0.09, size * 0.12, 0.35);
  pass(size * 0.05, glow ? size * 0.05 : 0, 1);
  return c;
}
// the slots on each cloak: where on the body (traveler frame: +x left, +y up, +z forward), which bone carries it
const SLOTS_LONG = [
  { id: 'back', label: 'Back', from: [0, 0.78, -1.0], bone: 'cloak_1' },
  { id: 'left', label: 'Left side', from: [1.0, 1.02, -0.05], bone: 'cloak_S.L' },
  { id: 'right', label: 'Right side', from: [-1.0, 1.02, -0.05], bone: 'cloak_S.R' },
];
const SLOTS_SHORT = [
  { id: 'left', label: 'Left shoulder', from: [1.0, 1.36, -0.02], bone: 'chest' },
  { id: 'right', label: 'Right shoulder', from: [-1.0, 1.36, -0.02], bone: 'chest' },
];
export const slotsFor = (cloak) => (cloak === 'cloak' || cloak === 'grand' ? SLOTS_LONG : cloak === 'none' ? [] : SLOTS_SHORT);

// ---- embroidery: the runes are stitched into the cloth itself (a shader on the cloak's own material), not laid
// on top of it. Every cloak vertex gets coordinates measured on the cloth at rest: how far round from the back
// (metres of arc), its height, how far it is from the nearest open edge (the front of a wrapping cloak, the sides
// of the others) and from the hem. The hem band carries a chain of the sewn runes between knotwork, the open edges
// a column of small glyphs inside a stitched line, and each slot a detailed medallion (a double ring, ticks and
// the rune). Thread is gold; a rune's own thread glows in its colour, brighter while its gift is working.
const ATLAS_CELLS = 16, ORNAMENT = 7, FRAME = 8;
const RUNE_IDS = Object.keys(RUNES);
let atlasTex = null;
function runeAtlas() {
  if (atlasTex) return atlasTex;
  const S = 128, c = document.createElement('canvas'); c.width = S * ATLAS_CELLS; c.height = S;
  const g = c.getContext('2d'); g.strokeStyle = g.fillStyle = '#fff'; g.lineCap = 'round'; g.lineJoin = 'round';
  const line = (pts, w, ox) => { g.lineWidth = w; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(ox + x * S, y * S) : g.moveTo(ox + x * S, y * S))); g.stroke(); };
  RUNE_IDS.forEach((id, k) => {
    const ox = k * S;
    // the glyph, inset so the cells never bleed into each other, with a fine second stroke beside the main one
    g.save(); g.translate(ox + S * 0.14, S * 0.14); g.scale(0.72, 0.72);
    for (const st of GLYPH[id]) line(st, S * 0.075, 0);
    g.globalAlpha = 0.55; g.translate(S * 0.035, S * 0.035); for (const st of GLYPH[id]) line(st, S * 0.022, 0);
    g.restore();
    // small dots at the stroke ends (the needle's knots)
    for (const st of GLYPH[id]) for (const [x, y] of [st[0], st[st.length - 1]]) { g.beginPath(); g.arc(ox + S * (0.14 + x * 0.72), S * (0.14 + y * 0.72), S * 0.045, 0, 7); g.fill(); }
  });
  { // knotwork between the runes: a lozenge with an inner cross and four points
    const ox = ORNAMENT * S;
    line([[0.5, 0.12], [0.86, 0.5], [0.5, 0.88], [0.14, 0.5], [0.5, 0.12]], S * 0.07, ox);
    line([[0.5, 0.3], [0.7, 0.5], [0.5, 0.7], [0.3, 0.5], [0.5, 0.3]], S * 0.05, ox);
    for (const [x, y] of [[0.5, 0.5], [0.06, 0.5], [0.94, 0.5]]) { g.beginPath(); g.arc(ox + x * S, y * S, S * 0.05, 0, 7); g.fill(); }
  }
  { // a medallion's frame: two rings, twelve ticks, four little lozenges
    const ox = FRAME * S, cx = ox + S / 2, cy = S / 2;
    g.lineWidth = S * 0.035; g.beginPath(); g.arc(cx, cy, S * 0.46, 0, 7); g.stroke();
    g.lineWidth = S * 0.02; g.beginPath(); g.arc(cx, cy, S * 0.385, 0, 7); g.stroke();
    for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; line([[0.5 + Math.cos(a) * 0.385, 0.5 + Math.sin(a) * 0.385], [0.5 + Math.cos(a) * 0.46, 0.5 + Math.sin(a) * 0.46]], S * 0.02, ox); }
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4, x = 0.5 + Math.cos(a) * 0.42, y = 0.5 + Math.sin(a) * 0.42, r = 0.045;
      g.beginPath(); g.moveTo(ox + (x) * S, (y - r) * S); g.lineTo(ox + (x + r) * S, y * S); g.lineTo(ox + x * S, (y + r) * S); g.lineTo(ox + (x - r) * S, y * S); g.closePath(); g.fill(); }
  }
  atlasTex = new THREE.CanvasTexture(c);
  atlasTex.generateMipmaps = true; atlasTex.minFilter = THREE.LinearMipmapLinearFilter; atlasTex.anisotropy = 8;
  return atlasTex;
}

// per-vertex cloth coordinates (see above); meshes that only share the material get coordinates that switch it off
function clothCoords(geo, main) {
  const P = geo.attributes.position, n = P.count, out = new Float32Array(n * 4);
  if (!main) { for (let i = 0; i < n; i++) out.set([0, -99, 99, 99], i * 4); geo.setAttribute('aRune', new THREE.BufferAttribute(out, 4)); return null; }
  const th = new Float32Array(n), rho = new Float32Array(n), Y = new Float32Array(n);
  let full = false;
  const HB = 0.02, AB = 5 * Math.PI / 180, edges = new Map(), hems = new Map();
  for (let i = 0; i < n; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    th[i] = Math.atan2(x, -z); rho[i] = Math.max(0.05, Math.hypot(x, z)); Y[i] = y;
    const hb = Math.round(y / HB), e = edges.get(hb) || [9, -9]; e[0] = Math.min(e[0], th[i]); e[1] = Math.max(e[1], th[i]); edges.set(hb, e);
    const ab = Math.round(th[i] / AB); hems.set(ab, Math.min(hems.get(ab) ?? 9, y));
  }
  for (const e of edges.values()) if (e[1] - e[0] > 2 * Math.PI - 0.3) full = true;
  for (let i = 0; i < n; i++) {
    const e = edges.get(Math.round(Y[i] / HB));
    const ed = full ? 99 : Math.min(th[i] - e[0], e[1] - th[i]) * rho[i];
    const hem = Y[i] - (hems.get(Math.round(th[i] / AB)) ?? Y[i]);
    out.set([th[i] * rho[i], Y[i], ed, hem], i * 4);
  }
  geo.setAttribute('aRune', new THREE.BufferAttribute(out, 4));
  // to place the medallions: the arc and the angular extent of the cloth at a height
  return {
    at(theta, h) { let best = 1e9, arc = 0; for (let i = 0; i < n; i++) { const d = Math.abs(th[i] - theta) * 0.3 + Math.abs(Y[i] - h); if (d < best) { best = d; arc = th[i] * rho[i]; } } return arc; },
    extent(h) { const e = edges.get(Math.round(h / HB)) || [-Math.PI, Math.PI]; return full ? [-Math.PI, Math.PI] : e; },
  };
}

const EMBROIDER_VS = /* glsl */ `attribute vec4 aRune; varying vec4 vRune;`;
const EMBROIDER_FS = /* glsl */ `
varying vec4 vRune;          // arc from the back (m), height (m), distance to the open edge (m), height above the hem (m)
uniform sampler2D uRuneAtlas;
uniform vec4 uSlot[3];       // arc, height, radius, glyph + 1 (0: empty)
uniform vec4 uSlotCol[3];    // rune colour, glow
uniform vec4 uChain;         // glyph + 1 of up to three sewn runes, how many
uniform vec4 uChainCol[3];
uniform vec4 uBand;          // the chain's band above the hem: from, to (m); the edge column: from, to (m)
uniform float uPart;         // 0 the cloak, 1 its hem band
uniform vec4 uPat;           // a pattern woven over the cloth (src/player/wardrobe.js): which, size (m), strength
uniform vec3 uPatCol;

float rAtlas(float cell, vec2 q) {
  if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) return 0.0;
  return texture2D(uRuneAtlas, vec2((cell + q.x) / ${ATLAS_CELLS}.0, 1.0 - q.y)).r;
}
float patH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float bandOf(float f, float a, float b) { return smoothstep(a, a + 0.03, f) * (1.0 - smoothstep(b - 0.03, b, f)); }
float clothPattern(float arc, float h) {
  int id = int(uPat.x + 0.5); if (id == 0 || uPat.z <= 0.0) return 0.0;
  float s = uPat.y; vec2 q = vec2(arc, h) / s; float m = 0.0;
  if (id == 1) m = bandOf(fract(h / (s * 2.5)), 0.0, 0.16) + bandOf(fract(h / (s * 2.5)), 0.24, 0.29);                  // bands
  else if (id == 2) m = bandOf(fract(q.y + abs(fract(q.x * 0.5) - 0.5) * 1.6), 0.0, 0.22);                              // chevrons
  else if (id == 3) { vec2 g = abs(fract(q) - 0.5); float d = g.x + g.y; m = bandOf(d, 0.28, 0.38) + (1.0 - smoothstep(0.08, 0.11, d)); }   // diamonds
  else if (id == 4) m = bandOf(fract(q.y + 0.2 * sin(q.x * 6.2831)), 0.0, 0.2);                                         // waves
  else if (id == 5) { vec2 c = fract(vec2(q.x + 0.5 * mod(floor(q.y), 2.0), q.y)) - 0.5; float a = atan(c.y, c.x), r = length(c);
    float st = 0.16 + 0.09 * cos(a * 5.0); m = 1.0 - smoothstep(st - 0.02, st, r); }                                 // stars
  else if (id == 6) { vec2 c = fract(vec2(q.x + 0.5 * mod(floor(q.y), 2.0), q.y)) - vec2(0.5, 0.0); float r = length(c); m = bandOf(r, 0.4, 0.5); }   // scales
  else if (id == 7) { vec2 cell = floor(q * 0.7); vec2 f = fract(q * 0.7); float k = patH(cell);
    if (k > 0.45) m = rAtlas(floor(patH(cell + 3.1) * 7.0), (f - 0.5) * 1.35 + 0.5); }                                  // a field of glyphs
  else if (id == 8) { float a = atan(h - 1.5, arc); m = smoothstep(0.82, 0.95, abs(sin(a * 14.0))) * (1.0 - smoothstep(0.3, 1.2, 1.5 - h)) * step(h, 1.48); }   // a sunburst from the shoulders
  return clamp(m, 0.0, 1.0) * uPat.z;
}
// a running stitch along a line: dashes of thread
float stitch(float d, float along) { return (1.0 - smoothstep(0.0012, 0.0026, abs(d))) * step(0.35, fract(along / 0.011)); }
// the thread here: eGold (gold thread), eRune (rune thread, colour eCol, glow eGlow), eDark (the medallion's ground)
float eGold, eRune, eGlow, eDark, ePat; vec3 eCol;
void embroider() {
  float gold = 0.0, rune = 0.0; vec3 rc = vec3(0.0); float glow = 0.0, dark = 0.0;
  float arc = vRune.x, h = vRune.y, ed = vRune.z, hem = vRune.w;
  float n = uChain.w;
  // 1. the chain along the hem: knotwork and the sewn runes in turn, between two running stitches
  float b0 = uBand.x, b1 = uBand.y, cell = b1 - b0;
  if (n > 0.5 || uPart > 0.5) {
    if (hem > b0 - 0.01 && hem < b1 + 0.01) {
      gold += stitch(hem - b0 + 0.004, arc) + stitch(hem - b1 - 0.004, arc);
      float k = floor(arc / cell), slot = mod(k, 2.0);
      vec2 q = vec2(fract(arc / cell), (hem - b0) / cell);
      if (slot < 0.5 || n < 0.5) gold += rAtlas(${ORNAMENT}.0, q);
      else {
        float r = mod(floor(k * 0.5), max(n, 1.0));
        float g = r < 0.5 ? uChain.x : r < 1.5 ? uChain.y : uChain.z;
        vec4 col = r < 0.5 ? uChainCol[0] : r < 1.5 ? uChainCol[1] : uChainCol[2];
        float m = rAtlas(g - 1.0, q); rune += m; rc += col.rgb * m; glow = max(glow, col.a * step(0.01, m));
      }
    }
  }
  // 2. the open edges: a running stitch and a column of small glyphs inside it
  if (uPart < 0.5 && ed < uBand.w + 0.01 && hem > b1 + 0.02) {
    float e0 = uBand.z, e1 = uBand.w, c2 = e1 - e0;
    gold += stitch(ed - e0 + 0.004, h) + stitch(ed - e1 - 0.004, h);
    float k = floor(h / c2);
    vec2 q = vec2((ed - e0) / c2, fract(h / c2));
    if (n < 0.5 || mod(k, 3.0) > 0.5) gold += rAtlas(${ORNAMENT}.0, q) * 0.9;
    else { float r = mod(floor(k / 3.0), max(n, 1.0)); float g = r < 0.5 ? uChain.x : r < 1.5 ? uChain.y : uChain.z; vec4 col = r < 0.5 ? uChainCol[0] : r < 1.5 ? uChainCol[1] : uChainCol[2];
      float m = rAtlas(g - 1.0, q); rune += m; rc += col.rgb * m; glow = max(glow, col.a * step(0.01, m)); }
  }
  // 3. the medallions
  if (uPart < 0.5) for (int i = 0; i < 3; i++) {
    vec4 S = uSlot[i]; if (S.w < 0.5) continue;
    vec2 q = vec2(arc - S.x, h - S.y) / (2.0 * S.z) + 0.5;
    if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) continue;
    gold += rAtlas(${FRAME}.0, q);
    float m = rAtlas(S.w - 1.0, (q - 0.5) * 1.5 + 0.5); rune += m; rc += uSlotCol[i].rgb * m; glow = max(glow, uSlotCol[i].a * step(0.01, m));
    // a dark ground inside the ring, so the rune reads on any dye
    dark = max(dark, 1.0 - smoothstep(0.37, 0.39, length(q - 0.5)));
  }
  ePat = uPart < 0.5 ? clothPattern(arc, h) * (1.0 - clamp(gold + rune + dark, 0.0, 1.0)) : 0.0;
  eGold = clamp(gold, 0.0, 1.0); eRune = clamp(rune, 0.0, 1.0); eCol = rune > 0.0 ? rc / max(rune, 1e-3) : vec3(1.0); eGlow = glow; eDark = dark;
}
`;

export class Runes {
  constructor(hero) {
    this.hero = hero;
    this.sewn = JSON.parse(localStorage.getItem('fairway.runes') || '{}');   // cloak -> { slot: rune }
    this.glow = {};
    this.mods = {};
    this.warnT = 0;
    this.cloth = {};       // cloak -> { U (main uniforms), B (band uniforms), coords }
    this.setupEmbroidery();
  }
  on(cloak = this.hero.cloak) { return this.sewn[cloak] || {}; }
  has(id) { return Object.values(this.on()).includes(id); }
  sew(slot, rune, cloak = this.hero.cloak) {
    const s = (this.sewn[cloak] ||= {});
    if (rune) s[slot] = rune; else delete s[slot];
    localStorage.setItem('fairway.runes', JSON.stringify(this.sewn));
    this.refresh();
  }
  // give each cloak's cloth (and its hem band) the embroidery shader
  setupEmbroidery() {
    const H = this.hero, patched = new Map();
    const uniformsFor = (part) => ({
      uRuneAtlas: { value: runeAtlas() }, uPart: { value: part },
      uSlot: { value: [0, 1, 2].map(() => new THREE.Vector4()) }, uSlotCol: { value: [0, 1, 2].map(() => new THREE.Vector4()) },
      uChain: { value: new THREE.Vector4() }, uChainCol: { value: [0, 1, 2].map(() => new THREE.Vector4()) },
      uBand: { value: new THREE.Vector4(-1, -1, 0.012, 0.062) },
      uPat: { value: new THREE.Vector4(0, 0.12, 0, 0) }, uPatCol: { value: new THREE.Color(0.8, 0.6, 0.25) },
    });
    const patch = (mat, U) => {
      if (patched.has(mat)) return patched.get(mat);
      const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey?.bind(mat);
      mat.onBeforeCompile = (sh, r) => {
        prev?.call(mat, sh, r);
        Object.assign(sh.uniforms, U);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${EMBROIDER_VS}`)
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRune = aRune;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${EMBROIDER_FS}`)
          .replace('#include <color_fragment>', `#include <color_fragment>
            embroider();
            diffuseColor.rgb = mix(diffuseColor.rgb, uPatCol, ePat * 0.92);
            diffuseColor.rgb *= 1.0 - 0.6 * eDark;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.60, 0.42, 0.13), eGold * 0.92);
            diffuseColor.rgb = mix(diffuseColor.rgb, eCol * 0.55, eRune);`)
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += eCol * eRune * eGlow;');
      };
      mat.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '-embroid';
      mat.needsUpdate = true;
      patched.set(mat, U);
      return U;
    };
    for (const [k, obj] of Object.entries(H.cloakMeshes || {})) {
      const parts = []; obj.traverse((m) => { if (m.isMesh) parts.push(m); });
      const main = parts.find((m) => /_1$/.test(m.name)) || parts.find((m) => m.name === `Cloak_${k}`) || parts[0];
      const band = parts.find((m) => /_2$/.test(m.name));
      if (!main) continue;
      const coords = clothCoords(main.geometry, true);
      const U = patch(main.material, uniformsFor(0));
      let B = null;
      if (band) { clothCoords(band.geometry, true); B = patch(band.material, uniformsFor(1)); }
      this.cloth[k] = { U, B, coords, hasBand: !!band };
    }
    // everything else wearing those materials (collar pieces, hoods) gets coordinates that switch the embroidery off
    H.model?.traverse((m) => { if (m.isMesh && patched.has(m.material) && !m.geometry.attributes.aRune) clothCoords(m.geometry, false); });
  }
  // stitch the worn cloak's runes: the chain along the hem (or the band), the edges, the medallions in the slots
  refresh() {
    const H = this.hero, cloak = H.cloak, C = this.cloth[cloak];
    const on = this.on(cloak);
    this.mods = this.computeMods();
    if (!C) return;
    const sewn = slotsFor(cloak).map((sl) => on[sl.id]).filter(Boolean);
    const uniq = [...new Set(sewn)].slice(0, 3);
    for (const U of [C.U, C.B].filter(Boolean)) {
      U.uChain.value.set(...[0, 1, 2].map((i) => (uniq[i] ? RUNE_IDS.indexOf(uniq[i]) + 1 : 0)), uniq.length);
      uniq.forEach((id, i) => { const c = new THREE.Color(RUNES[id].color); U.uChainCol.value[i].set(c.r, c.g, c.b, 0.35); });
    }
    // the hem chain: on the band where there is one (cells as tall as the band leaves room for), else just above the hem
    if (C.B) C.B.uBand.value.set(0.035, 0.115, 0, 0);
    C.U.uBand.value.set(C.hasBand ? -1 : 0.025, C.hasBand ? -1 : 0.075, 0.012, 0.062);
    // medallions
    const long = cloak === 'cloak' || cloak === 'grand';
    slotsFor(cloak).forEach((sl, i) => {
      const id = on[sl.id], S = C.U.uSlot.value[i];
      if (!id) { S.set(0, 0, 0, 0); return; }
      const h = sl.from[1];
      let theta = 0;
      if (sl.id !== 'back') { const e = C.coords.extent(h); theta = (sl.id === 'left' ? 1 : -1) * Math.min(Math.PI / 2, (sl.id === 'left' ? e[1] : -e[0]) - 0.45); }
      S.set(C.coords.at(theta, h), h, sl.id === 'back' ? 0.11 : long ? 0.075 : 0.065, RUNE_IDS.indexOf(id) + 1);
      const c = new THREE.Color(RUNES[id].color); C.U.uSlotCol.value[i].set(c.r, c.g, c.b, 0.35);
    });
    for (let i = slotsFor(cloak).length; i < 3; i++) C.U.uSlot.value[i].set(0, 0, 0, 0);
  }
  computeMods() {
    const n = (id) => Object.values(this.on()).filter((r) => r === id).length;
    return {
      speed: 1 + 0.18 * Math.min(2, n('swift')), jump: 1 + 0.22 * Math.min(2, n('wind')), glide: n('wind') > 0,
      swim: 1 + 0.45 * Math.min(2, n('deep')), stone: Math.min(1, 0.6 * n('stone')), ember: n('ember') > 0,
      still: n('still') > 0, warn: n('warn') > 0,
    };
  }
  // each frame: which gifts are working right now (their sigils flare), and the warning
  update(dt, ctl, ctx = {}) {
    const m = this.mods, t = performance.now() * 0.001;
    const busy = { wind: ctl.gliding || ctl.airT < 0.3 && !ctl.grounded, swift: ctl.run && ctl.speed > 4, deep: ctl.swimming, ember: true, stone: (ctx.hurt || 0) > 0, still: !ctl.run && ctx.inWastes, warn: !!ctx.hunted };
    const C = this.cloth[this.hero.cloak], on = this.on();
    for (const id of new Set(Object.values(on))) {
      const k = (this.glow[id] = THREE.MathUtils.lerp(this.glow[id] || 0, busy[id] ? 1 : 0, Math.min(1, dt * 4)));
      const pulse = id === 'warn' && busy.warn ? 0.6 + 0.4 * Math.sin(t * 9) : 1;
      this.glowNow = this.glowNow || {}; this.glowNow[id] = (0.35 + 2.4 * k) * pulse;
    }
    if (C) {
      for (const U of [C.U, C.B].filter(Boolean)) {
        for (let i = 0; i < 3; i++) { const g = [U.uChain.value.x, U.uChain.value.y, U.uChain.value.z][i]; if (g > 0) U.uChainCol.value[i].w = this.glowNow?.[RUNE_IDS[g - 1]] ?? 0.35; }
        for (let i = 0; i < 3; i++) { const S = U.uSlot.value[i]; if (S.w > 0) U.uSlotCol.value[i].w = this.glowNow?.[RUNE_IDS[S.w - 1]] ?? 0.35; }
      }
    }
    if (m.warn && ctx.hunted) { this.warnT -= dt; if (this.warnT <= 0) { this.warnT = 2.2; this.onWarn?.(); } } else this.warnT = 0;
  }
}
