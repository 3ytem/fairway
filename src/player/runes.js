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
const GLYPH = {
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

export class Runes {
  constructor(hero) {
    this.hero = hero;
    this.sewn = JSON.parse(localStorage.getItem('fairway.runes') || '{}');   // cloak -> { slot: rune }
    this.sigils = []; this.tex = {}; this.glow = {};
    this.mods = {};
    this.warnT = 0;
  }
  on(cloak = this.hero.cloak) { return this.sewn[cloak] || {}; }
  has(id) { return Object.values(this.on()).includes(id); }
  sew(slot, rune, cloak = this.hero.cloak) {
    const s = (this.sewn[cloak] ||= {});
    if (rune) s[slot] = rune; else delete s[slot];
    localStorage.setItem('fairway.runes', JSON.stringify(this.sewn));
    this.refresh();
  }
  texture(id) {
    if (!this.tex[id]) { this.tex[id] = new THREE.CanvasTexture(drawGlyph(id, 128)); this.tex[id].colorSpace = THREE.SRGBColorSpace; }
    return this.tex[id];
  }
  // put the sigils on the cloth: a ray from outside onto the worn cloak finds the spot, the sigil is laid on it
  // facing out and handed to the bone that moves that part of the cloak
  refresh() {
    for (const s of this.sigils) s.removeFromParent();
    this.sigils = [];
    const H = this.hero, cloak = H.cloak, mesh = H.cloakMeshes?.[cloak];
    const on = this.on(cloak);
    this.mods = this.computeMods();
    if (!mesh) return;
    H.root.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    for (const slot of slotsFor(cloak)) {
      const id = on[slot.id]; if (!id) continue;
      const o = H.local(...slot.from), t = H.local(0, slot.from[1], 0);
      ray.set(o, t.clone().sub(o).normalize()); ray.far = 1.2;
      const hits = []; mesh.traverse((m) => { if (m.isMesh) hits.push(...ray.intersectObject(m, false)); });
      hits.sort((a, b) => a.distance - b.distance);
      const p = hits[0]?.point || t.clone().addScaledVector(o.clone().sub(t).normalize(), 0.2);
      const n = o.clone().sub(t).normalize();
      const mat = new THREE.MeshBasicMaterial({ map: this.texture(id), color: new THREE.Color(RUNES[id].color), transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 });
      const sg = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.13), mat);
      sg.position.copy(p).addScaledVector(n, 0.01);
      sg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
      sg.userData = { id, base: new THREE.Color(RUNES[id].color) };
      const patch = new THREE.Mesh(new THREE.CircleGeometry(0.085, 20), new THREE.MeshBasicMaterial({ color: 0x1c140e, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
      patch.position.z = -0.002; patch.renderOrder = -1; sg.add(patch);
      (H.bone(slot.bone) || H.bone('hips')).attach(sg);
      this.sigils.push(sg);
    }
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
    for (const s of this.sigils) {
      const id = s.userData.id, k = (this.glow[id] = THREE.MathUtils.lerp(this.glow[id] || 0, busy[id] ? 1 : 0, Math.min(1, dt * 4)));
      const pulse = id === 'warn' && busy.warn ? 0.6 + 0.4 * Math.sin(t * 9) : 1;
      s.material.color.copy(s.userData.base).multiplyScalar((0.8 + 2.2 * k) * pulse);
    }
    if (m.warn && ctx.hunted) { this.warnT -= dt; if (this.warnT <= 0) { this.warnT = 2.2; this.onWarn?.(); } } else this.warnT = 0;
  }
}
