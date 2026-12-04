import * as THREE from 'three';
import { GLYPH, RUNES } from './runes.js';

// The traveler has no head: where the face would be there is only a mask, hanging in the dark under the hat. It is
// made here, from a few choices the player carves at will (the mask carver, K):
//   shape    oval, long, round, heart, crescent (its top rises into two horns of its own), half (the upper face),
//            beak (a crow's), fox (pointed ears), horned (an oval with ram's horns)
//   eyes     slits, almond, round, crescent, one eye, visor - holes through to the dark, a glow far inside
//   colours  the mask's colour, the paint's, the eyes' glow, the runes' glow
//   paint    none, tears, split, bands, dots, spirals, a crack mended in gold, sun lines
//   runes    up to three of the cloak runes, carved on the brow and the cheeks, glowing
//   trim     none, gold, silver: a rim round the edge;  extras: a crown of rays, a gem on the brow, tassels
// The shell is a curved surface in its own plane (X across, Y up, Z out of the face), painted by a canvas.
const V3 = THREE.Vector3;
export const MASK_COLORS = { bone: '#e8dfcc', ivory: '#f2ead8', ebony: '#2a2220', gold: '#d6a446', lacquer: '#8a1e1a', jade: '#5f8f78', ash: '#8a8580', frost: '#c9d6e0', copper: '#a45a32', night: '#1d2230' };
export const PAINT_COLORS = { red: '#a8261c', black: '#151210', gold: '#e2b04a', blue: '#2f5fa8', white: '#f4efe4', teal: '#2c8a86', violet: '#6a3a8e' };
export const GLOW_COLORS = { ember: '#ffb45a', gold: '#ffe08a', ice: '#8fe0ff', jade: '#7fffc4', violet: '#c99bff', blood: '#ff5a4a', white: '#ffffff' };
export const SHAPES = ['oval', 'long', 'round', 'heart', 'crescent', 'half', 'beak', 'fox', 'horned'];
export const EYES = ['slits', 'almond', 'round', 'crescent', 'one', 'visor'];
export const PAINTS = ['none', 'tears', 'split', 'bands', 'dots', 'spirals', 'crack', 'sun'];
export const DEFAULT_MASK = { shape: 'oval', eyes: 'almond', color: 'bone', paint: 'red', marking: 'tears', glow: 'ember', runeGlow: 'gold', runes: [], trim: 'gold', crown: false, gem: false, tassels: false };

// the outline in the mask's plane at angle a (0 = right side, pi/2 = top): [X, Y]
function outline(shape, a) {
  const c = Math.cos(a), s = Math.sin(a);
  let rx = 0.074, ry = 0.094, X = c * rx, Y = s * ry;
  if (shape === 'long') { X = c * 0.064; Y = s * (s < 0 ? 0.13 : 0.1); }
  else if (shape === 'round') { X = c * 0.085; Y = s * 0.088; }
  else if (shape === 'heart') { if (Y < 0) X *= 1 + (Y / ry) * 0.55; if (Y > 0) Y -= 0.026 * Math.exp(-((X / 0.018) ** 2)); }
  else if (shape === 'crescent') { if (Y > 0) Y = Math.max(0.03, 0.03 + 0.085 * (Math.abs(X) / rx) ** 2.2) * Math.min(1, s * 3); }
  else if (shape === 'half') { if (Y < -0.012) Y = -0.012 - 0.006 * c * c; X = c * 0.08; }
  else if (shape === 'fox') { if (Y < 0) X *= 1 + (Y / ry) * 0.75; }
  return [X, Y];
}
const depthAt = (X, Y) => -(X * X) * 5.5 - (Y * Y) * 1.6 + 0.011 * Math.exp(-((X / 0.011) ** 2)) * (Y > -0.045 && Y < 0.03 ? 1 : 0) * Math.min(1, (Y + 0.045) / 0.02);
const UVX = (X) => X / 0.26 + 0.5, UVY = (Y) => Y / 0.3 + 0.52;
const EYE_Y = 0.022, EYE_X = 0.03;

export class Mask {
  constructor(hero) {
    this.hero = hero;
    let saved = {}; try { saved = JSON.parse(localStorage.getItem('fairway.mask') || '{}'); } catch { /* fresh */ }
    this.p = { ...DEFAULT_MASK, ...saved };
    this.root = new THREE.Group(); this.root.name = 'Mask';
    this.colorC = document.createElement('canvas'); this.colorC.width = this.colorC.height = 512;
    this.alphaC = document.createElement('canvas'); this.alphaC.width = this.alphaC.height = 512;
    this.glowC = document.createElement('canvas'); this.glowC.width = this.glowC.height = 512;
    this.colorT = new THREE.CanvasTexture(this.colorC); this.colorT.colorSpace = THREE.SRGBColorSpace;
    this.alphaT = new THREE.CanvasTexture(this.alphaC); this.glowT = new THREE.CanvasTexture(this.glowC); this.glowT.colorSpace = THREE.SRGBColorSpace;
    this.front = new THREE.MeshStandardMaterial({ map: this.colorT, alphaMap: this.alphaT, alphaTest: 0.5, emissiveMap: this.glowT, emissive: 0xffffff, emissiveIntensity: 1.5, roughness: 0.5, metalness: 0.05 });
    this.back = new THREE.MeshStandardMaterial({ color: 0x0b0908, alphaMap: this.alphaT, alphaTest: 0.5, roughness: 0.9, side: THREE.BackSide });
    this.rimM = new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 0.8 });
    this.metal = { gold: new THREE.MeshStandardMaterial({ color: 0xe0b04a, metalness: 1, roughness: 0.28 }), silver: new THREE.MeshStandardMaterial({ color: 0xdfe3e8, metalness: 1, roughness: 0.22 }) };
    this.gemM = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 2, roughness: 0.1 });
    this.hornM = new THREE.MeshStandardMaterial({ color: 0x3a2c22, roughness: 0.6 });
    this.cordM = new THREE.MeshStandardMaterial({ color: 0xa8402f, roughness: 0.9 });
    // the eyes' glow, far inside the dark
    const g = document.createElement('canvas'); g.width = g.height = 64; const gx = g.getContext('2d');
    const rg = gx.createRadialGradient(32, 32, 0, 32, 32, 32); rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.25, 'rgba(255,255,255,0.6)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); gx.fillStyle = rg; gx.fillRect(0, 0, 64, 64);
    this.glowSprite = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(g), color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.mountOnHead();
    this.build();
  }
  // put the mask's frame on the head bone where the face would be (worked out from the bind pose)
  mountOnHead() {
    const H = this.hero, head = H.bone('head'); if (!head) return;
    let sk = null; H.model.traverse((o) => { if (!sk && o.isSkinnedMesh) sk = o.skeleton; });
    const i = sk.bones.indexOf(head), m = sk.boneInverses[i].clone().invert(), bp = new V3(), bq = new THREE.Quaternion(); m.decompose(bp, bq, new V3());
    const face = new V3(0, 1.672, 0.092);     // model space (+z forward): where the face was
    this.root.position.copy(face.clone().sub(bp).applyQuaternion(bq.clone().invert()));
    this.root.quaternion.copy(bq.clone().invert());
    head.add(this.root);
  }
  set(k, v) { this.p[k] = v; localStorage.setItem('fairway.mask', JSON.stringify(this.p)); this.build(); }
  setHidden(h) { this.root.visible = !h; }
  build() {
    for (const c of [...this.root.children]) { this.root.remove(c); c.geometry?.dispose(); }
    const P = this.p;
    // ---- the shell: rings out from the centre to the outline, curved back round the cheeks, a nose ridge
    const NS = 14, NA = 72, pos = [], uv = [], idx = [], bpos = [];
    for (let i = 0; i <= NS; i++) for (let j = 0; j < NA; j++) {
      const s = i / NS, [ox, oy] = outline(P.shape, (j / NA) * Math.PI * 2), X = ox * s, Y = oy * s, Z = depthAt(X, Y);
      pos.push(X, Y, Z); bpos.push(X, Y, Z - 0.005); uv.push(UVX(X), UVY(Y));
    }
    for (let i = 0; i < NS; i++) for (let j = 0; j < NA; j++) { const a = i * NA + j, b = i * NA + (j + 1) % NA, c = a + NA, d = b + NA; idx.push(a, d, b, a, c, d); }   // (wound to face out of the face, +Z)
    const mk = (arr) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g; };
    const front = new THREE.Mesh(mk(pos), this.front), back = new THREE.Mesh(mk(bpos), this.back);
    // the rim: a strip joining the two faces round the edge
    const rp = [], ri = [];
    for (let j = 0; j < NA; j++) { const o = (NS * NA + j) * 3; rp.push(pos[o], pos[o + 1], pos[o + 2], bpos[o], bpos[o + 1], bpos[o + 2]); const a = j * 2, b = ((j + 1) % NA) * 2; ri.push(a, a + 1, b, b, a + 1, b + 1); }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setIndex(ri); rg.computeVertexNormals();
    const rim = new THREE.Mesh(rg, this.rimM);
    for (const m of [front, back, rim]) { m.castShadow = true; this.root.add(m); }
    const edge = (a, k = 1) => { const [X, Y] = outline(P.shape, a); return new V3(X * k, Y * k, depthAt(X * k, Y * k)); };
    // ---- the trim: a metal rim round the edge
    if (P.trim !== 'none') {
      const pts = []; for (let j = 0; j < 96; j++) pts.push(edge((j / 96) * Math.PI * 2, 0.995).add(new V3(0, 0, 0.002)));
      this.root.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 160, 0.0028, 6, true), this.metal[P.trim]));
    }
    const M = this.metal[P.trim === 'none' ? 'gold' : P.trim];
    // ---- shapes with parts of their own: horns, a beak, fox ears
    if (P.shape === 'horned') for (const sd of [1, -1]) {
      const b0 = edge(Math.PI / 2 - sd * 0.75), pts = [];
      for (let k = 0; k <= 8; k++) { const t = k / 8; pts.push(b0.clone().add(new V3(sd * (0.02 + 0.07 * t), 0.02 + 0.09 * Math.sin(t * 2.2), -0.03 - 0.06 * t * t))); }
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.012, 8);
      const p2 = g.attributes.position; for (let v = 0; v < p2.count; v++) { const t = Math.floor(v / 9) / 24, c = pts[0].clone().lerp(pts[8], t); const off = new V3(p2.getX(v), p2.getY(v), p2.getZ(v)).sub(new THREE.CatmullRomCurve3(pts).getPoint(t)); p2.setXYZ(v, ...new THREE.CatmullRomCurve3(pts).getPoint(t).add(off.multiplyScalar(1 - 0.85 * t)).toArray()); void c; }
      g.computeVertexNormals(); this.root.add(new THREE.Mesh(g, this.hornM));
    }
    if (P.shape === 'beak') {
      const g = new THREE.ConeGeometry(0.022, 0.09, 4); g.rotateX(Math.PI / 2 + 0.35); g.translate(0, -0.012, depthAt(0, -0.01) + 0.04);
      const beak = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: this.colorT, roughness: 0.5 })); beak.material.color.set(MASK_COLORS[P.color]); this.root.add(beak);
    }
    if (P.shape === 'fox') for (const sd of [1, -1]) {
      const g = new THREE.ConeGeometry(0.022, 0.06, 3); g.translate(0, 0.03, 0);
      const ear = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: MASK_COLORS[P.color], roughness: 0.5, flatShading: true }));
      const b0 = edge(Math.PI / 2 - sd * 0.55, 0.92); ear.position.copy(b0); ear.rotation.z = -sd * 0.35; this.root.add(ear);
    }
    // ---- extras: a crown of rays, a gem on the brow, tassels at the temples
    if (P.crown) for (let k = 0; k < 9; k++) {
      const a = Math.PI / 2 + (k - 4) * 0.13, b0 = edge(a, 0.97), L = k % 2 ? 0.026 : 0.042;
      const g = new THREE.ConeGeometry(0.004, L, 5); g.translate(0, L / 2, 0);
      const ray = new THREE.Mesh(g, M); ray.position.copy(b0); ray.rotation.z = -(k - 4) * 0.16; this.root.add(ray);
    }
    if (P.gem) {
      const gp = new V3(0, 0.062, depthAt(0, 0.062) + 0.004);
      const set = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.0025, 6, 16), M); set.position.copy(gp); this.root.add(set);
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.008), this.gemM); gem.position.copy(gp).add(new V3(0, 0, 0.002)); gem.scale.set(0.8, 1.2, 0.6); this.root.add(gem);
    }
    if (P.tassels) for (const sd of [1, -1]) {
      const b0 = edge(sd > 0 ? 0.15 : Math.PI - 0.15);
      for (let k = 0; k < 4; k++) { const b = new THREE.Mesh(new THREE.SphereGeometry(k === 3 ? 0.006 : 0.0045, 8, 6), k % 2 ? M : this.gemM); b.position.copy(b0).add(new V3(sd * 0.006, -0.02 - k * 0.017, -0.004)); this.root.add(b); }
      const cg = new THREE.CylinderGeometry(0.0012, 0.0012, 0.07, 4); const cord = new THREE.Mesh(cg, this.cordM); cord.position.copy(b0).add(new V3(sd * 0.006, -0.035, -0.006)); this.root.add(cord);
    }
    // behind the mask, where the head would be: dark (seen through the eye holes), the glow hanging in it
    const voidM = this.voidM || (this.voidM = new THREE.MeshBasicMaterial({ color: 0x050405 }));
    const vd = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), voidM); vd.position.set(0, 0.006, -0.062); vd.scale.set(1, 1.15, 0.85); this.root.add(vd);
    // the eyes' glow, a little behind the holes
    const eyes = P.eyes === 'one' ? [[0, EYE_Y + 0.004]] : P.eyes === 'visor' ? [[0.03, EYE_Y], [-0.03, EYE_Y], [0, EYE_Y]] : [[EYE_X, EYE_Y], [-EYE_X, EYE_Y]];
    this.glows = eyes.map(([x, y]) => { const sp = new THREE.Sprite(this.glowSprite); sp.position.set(x, y, depthAt(x, y) - 0.008); sp.scale.setScalar(0.03); this.root.add(sp); return sp; });
    this.glowSprite.color.set(GLOW_COLORS[P.glow]);
    this.gemM.emissive.set(GLOW_COLORS[P.runeGlow]); this.gemM.color.set(GLOW_COLORS[P.runeGlow]);
    this.paint();
  }
  // the canvases: colour (the mask and its paint), alpha (the eye holes), glow (the runes)
  paint() {
    const P = this.p, S = 512, c = this.colorC.getContext('2d'), a = this.alphaC.getContext('2d'), g = this.glowC.getContext('2d');
    const px = (X) => UVX(X) * S, py = (Y) => (1 - UVY(Y)) * S, k = S / 0.26;   // metres -> canvas pixels
    c.fillStyle = MASK_COLORS[P.color]; c.fillRect(0, 0, S, S);
    // a little life in the surface: soft shading toward the edges, faint grain
    const sh = c.createRadialGradient(px(0), py(0.01), 20, px(0), py(0), S * 0.42); sh.addColorStop(0, 'rgba(255,255,255,0.08)'); sh.addColorStop(1, 'rgba(0,0,0,0.22)'); c.fillStyle = sh; c.fillRect(0, 0, S, S);
    a.fillStyle = '#fff'; a.fillRect(0, 0, S, S);
    g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
    const paint = PAINT_COLORS[P.paint], gold = '#e2b04a';
    c.lineCap = 'round'; c.lineJoin = 'round';
    const stroke = (pts, w, col = paint) => { c.strokeStyle = col; c.lineWidth = w * k; c.beginPath(); pts.forEach(([X, Y], i) => (i ? c.lineTo(px(X), py(Y)) : c.moveTo(px(X), py(Y)))); c.stroke(); };
    // ---- markings
    const m = P.marking;
    if (m === 'tears') for (const sd of [1, -1]) { stroke([[sd * 0.031, 0.008], [sd * 0.034, -0.02], [sd * 0.032, -0.042]], 0.006); stroke([[sd * 0.042, 0.004], [sd * 0.045, -0.012]], 0.003); }
    if (m === 'split') { stroke([[0, 0.09], [0, -0.1]], 0.006); stroke([[0.012, 0.09], [0.008, 0.05]], 0.002); }
    if (m === 'bands') { stroke([[-0.09, EYE_Y + 0.016], [0.09, EYE_Y + 0.016]], 0.008); stroke([[-0.09, EYE_Y - 0.016], [0.09, EYE_Y - 0.016]], 0.004); }
    if (m === 'dots') for (const sd of [1, -1]) for (let i = 0; i < 4; i++) { c.fillStyle = paint; c.beginPath(); c.arc(px(sd * (0.028 + i * 0.008)), py(-0.02 - i * 0.012), 0.0035 * k, 0, 7); c.fill(); }
    if (m === 'spirals') for (const sd of [1, -1]) { const pts = []; for (let t = 0; t < 12; t += 0.25) { const r = 0.002 + t * 0.0016; pts.push([sd * 0.046 + Math.cos(t) * r, -0.018 + Math.sin(t) * r]); } stroke(pts, 0.0025); }
    if (m === 'crack') { stroke([[0.012, 0.09], [0.018, 0.06], [0.014, 0.045], [0.026, 0.03], [0.05, 0.0], [0.046, -0.02], [0.062, -0.04], [0.066, -0.07]], 0.0028, gold); stroke([[0.05, 0.0], [0.066, 0.006], [0.074, -0.002]], 0.002, gold); }
    if (m === 'sun') for (const sd of [1, -1]) for (let i = 0; i < 7; i++) { const an = -Math.PI / 2 + (i - 3) * 0.32; stroke([[sd * EYE_X + Math.cos(an) * 0.022, EYE_Y + Math.sin(an) * 0.016], [sd * EYE_X + Math.cos(an) * 0.04, EYE_Y + Math.sin(an) * 0.034]], 0.0022); }
    // ---- runes: carved (in the paint) and glowing (in the glow map); brow, left cheek, right cheek
    const spots = [[0, 0.06, 0.028], [0.046, -0.03, 0.022], [-0.046, -0.03, 0.022]];
    (P.runes || []).slice(0, 3).forEach((id, i) => {
      const [X, Y, sz] = spots[i], st = GLYPH[id]; if (!st) return;
      for (const [ctx, col, w] of [[c, paint, 0.0026], [g, GLOW_COLORS[P.runeGlow], 0.003]]) {
        ctx.strokeStyle = col; ctx.lineWidth = w * k; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (const s of st) { ctx.beginPath(); s.forEach(([u, v], j) => { const x = px(X + (u - 0.5) * sz), y = py(Y - (v - 0.5) * sz); j ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke(); }
      }
    });
    // ---- the eye holes: cut out of the alpha, rimmed with a dark line on the colour
    const hole = (fn) => { for (const ctx of [a, c]) { ctx.save(); ctx.beginPath(); fn(ctx); ctx.restore(); } };
    const shapeEye = (ctx, x, y) => {
      const X = px(x), Y = py(y), e = P.eyes;
      if (e === 'round') ctx.arc(X, Y, 0.011 * k, 0, 7);
      else if (e === 'slits') ctx.ellipse(X, Y, 0.016 * k, 0.0035 * k, (x > 0 ? 0.12 : -0.12), 0, 7);
      else if (e === 'almond') ctx.ellipse(X, Y, 0.017 * k, 0.0075 * k, (x > 0 ? 0.15 : -0.15), 0, 7);
      else if (e === 'crescent') { ctx.arc(X, Y + 0.004 * k, 0.013 * k, Math.PI * 1.05, Math.PI * 1.95); ctx.arc(X, Y + 0.012 * k, 0.012 * k, Math.PI * 1.9, Math.PI * 1.1, true); }
      else if (e === 'one') ctx.ellipse(X, Y, 0.013 * k, 0.013 * k, 0, 0, 7);
      else if (e === 'visor') ctx.rect(px(-0.06), Y - 0.004 * k, 0.12 * k, 0.008 * k);
    };
    const eyePts = P.eyes === 'one' ? [[0, EYE_Y + 0.004]] : P.eyes === 'visor' ? [[0, EYE_Y]] : [[EYE_X, EYE_Y], [-EYE_X, EYE_Y]];
    for (const [x, y] of eyePts) {
      c.save(); c.beginPath(); shapeEye(c, x, y); c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 0.004 * k; c.stroke(); c.restore();
      a.save(); a.beginPath(); shapeEye(a, x, y); a.fillStyle = '#000'; a.fill(); a.restore();
    }
    void hole;
    this.colorT.needsUpdate = true; this.alphaT.needsUpdate = true; this.glowT.needsUpdate = true;
  }
  update(dt) {
    const t = performance.now() * 0.001, mg = this.hero.magicGlow || 0;
    this.front.emissiveIntensity = 1.2 + 0.4 * Math.sin(t * 1.3) + 3 * mg;
    this.gemM.emissiveIntensity = 1.6 + 0.6 * Math.sin(t * 1.7) + 3 * mg;
    for (const s of this.glows || []) s.scale.setScalar(0.03 * (1 + 0.08 * Math.sin(t * 2.3)) * (1 + mg * 0.6));
  }
}
