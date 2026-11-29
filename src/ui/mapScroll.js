import * as THREE from 'three';
import { paintMap, composeMap, MAP_W, MAP_H } from './mapArt.js';

// Press M: the traveler reaches over the right shoulder to the map case, draws out the rolled chart,
// takes it in both hands and lets it fall open like a hanging scroll; the view moves in until the map
// fills the eyes. Mouse looks over it, the wheel brings it closer, M (or moving) puts it away.
// All in the traveler's own frame: +x left, +y up, +z forward (character.local()).
const T_REACH = 0.55, T_DRAW = 1.15, T_GRIP = 1.45, T_OPEN = 2.15, T_READ = 2.95;
const SHEET_W = 0.58, SHEET_H = 0.84;
const sm = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const path = (pts, t) => { const n = pts.length - 1, f = Math.min(n - 1e-6, Math.max(0, t * n)), i = Math.floor(f); return lerp3(pts[i], pts[i + 1], sm(0, 1, f - i)); };

export class MapScroll {
  constructor(hero, world) {
    this.hero = hero; this.world = world;
    this.t = 0; this.dir = 0; this.open = false;
    this.lookX = 0; this.lookY = 0; this.zoom = 0;
    this.canvas = null; this.base = null;
    // the scroll: top roller, the sheet hanging from it, a weighted bottom roller
    this.group = new THREE.Group(); this.group.visible = false;
    const wood = new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.7 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xb08a3e, roughness: 0.35, metalness: 1 });
    const roller = (r) => {
      const g = new THREE.Group();
      const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, SHEET_W + 0.06, 14), wood); c.rotation.z = Math.PI / 2; g.add(c);
      for (const s of [-1, 1]) { const k = new THREE.Mesh(new THREE.SphereGeometry(r * 1.45, 12, 8), brass); k.position.x = s * (SHEET_W / 2 + 0.045); g.add(k); }
      return g;
    };
    this.top = roller(0.022); this.bot = roller(0.018);
    this.paper = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, SHEET_W, 16), new THREE.MeshStandardMaterial({ color: 0xd9c49a, roughness: 0.9 }));
    this.paper.rotation.z = Math.PI / 2;
    this.top.add(this.paper);
    this.tex = new THREE.CanvasTexture(document.createElement('canvas'));
    this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
    // the sheet: a gently curved plane whose top edge sits on the roller; it unrolls downward
    const sg = new THREE.PlaneGeometry(SHEET_W, SHEET_H, 16, 24);
    sg.translate(0, -SHEET_H / 2, 0);
    const p = sg.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, -0.025 * Math.cos((x / SHEET_W) * Math.PI) - 0.012 * Math.sin((-y / SHEET_H) * Math.PI)); }
    sg.computeVertexNormals();
    this.sheetMat = new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.92, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: this.tex, emissiveIntensity: 0.04 });
    this.sheet = new THREE.Mesh(sg, this.sheetMat);
    this.sheet.rotation.y = Math.PI;      // the drawn side faces the traveler
    this.group.add(this.top, this.sheet, this.bot);
    hero.root.add(this.group);
  }
  ensureArt() {
    if (!this.base) this.base = paintMap(this.world);
  }
  toggle(ctl) {
    if (this.dir > 0 || (this.open && this.dir === 0)) { this.dir = -1; return; }
    this.ensureArt();
    this.canvas = composeMap(this.base, ctl.pos.x, ctl.pos.z, ctl.yaw, this.canvas);
    this.tex.image = this.canvas; this.tex.needsUpdate = true;
    this.dir = 1; this.lookX = this.lookY = 0; this.zoom = 0;
  }
  get busy() { return this.t > 0; }
  // returns true while the map has the traveler's attention (no walking)
  update(dt, input, cam) {
    if (this.dir === 0 && this.t <= 0) { this.group.visible = false; return false; }
    this.t = THREE.MathUtils.clamp(this.t + dt * this.dir * (this.dir < 0 ? 1.5 : 1), 0, T_READ);
    if (this.t >= T_READ && this.dir > 0) { this.dir = 0; this.open = true; }
    if (this.t <= 0 && this.dir < 0) { this.dir = 0; this.open = false; this.hero.handIK.L = this.hero.handIK.R = null; this.group.visible = false; cam.manual = null; this.hero.model.visible = true; return false; }
    const t = this.t, H = this.hero;
    // ---- hands
    const tubeTop = [-0.17, 1.66, -0.25], over = [-0.24, 1.82, -0.04], front = [-0.12, 1.32, 0.40];
    const gripR = [-0.33, 1.32, 0.40], gripL = [0.33, 1.32, 0.40];
    const readR = [-0.32, 1.52, 0.46], readL = [0.32, 1.52, 0.46];
    let R, L = null, wR = 1, wL = 0;
    if (t < T_REACH) { R = path([[-0.27, 1.0, 0.05], [-0.3, 1.55, -0.12], tubeTop], t / T_REACH); wR = sm(0, 0.25, t); }
    else if (t < T_DRAW) R = path([tubeTop, over, front], (t - T_REACH) / (T_DRAW - T_REACH));
    else if (t < T_GRIP) { const k = sm(T_DRAW, T_GRIP, t); R = lerp3(front, gripR, k); L = lerp3([0.27, 1.0, 0.1], gripL, k); wL = k; }
    else { const k = sm(T_GRIP, T_OPEN, t); R = lerp3(gripR, readR, k); L = lerp3(gripL, readL, k); wL = 1; }
    H.handIK.R = { local: R, w: wR, poleLocal: [-0.7, 0.9, -0.3] };
    H.handIK.L = L ? { local: L, w: wL, poleLocal: [0.7, 0.9, -0.3] } : null;
    // ---- the scroll in the hands
    this.group.visible = t > T_REACH;
    const open = sm(T_GRIP, T_OPEN, t);
    if (t < T_DRAW) {
      // drawn out of the case along its axis, then swung round to lie across the hands
      const k = sm(T_REACH, T_DRAW, t);
      const c = R; this.group.position.set(c[0] + 0.1 * k, c[1], c[2]);
      this.group.rotation.set(0, 0, (1 - k) * 1.35);
    } else {
      const c = t < T_GRIP ? lerp3(lerp3(front, [-0.12, 1.32, 0.40], 1), [0, 1.32, 0.40], sm(T_DRAW, T_GRIP, t)) : lerp3([0, 1.32, 0.40], [0, 1.52, 0.46], open);
      this.group.position.set(c[0], c[1], c[2]);
      this.group.rotation.set(-0.12 * open, 0, 0);
    }
    this.paper.scale.set(1, 1, 1); this.paper.visible = open < 0.98;
    const pr = 0.04 * (1 - open) + 0.012; this.paper.scale.set(pr / 0.04, 1, pr / 0.04);
    // the sheet falls open from the top roller; the bottom roller rides its lower edge
    const L0 = Math.max(0.001, open);
    this.sheet.visible = open > 0.01;
    this.sheet.scale.set(1, L0, 1);
    this.tex.repeat.set(1, L0); this.tex.offset.set(0, 1 - L0);
    this.bot.position.set(0, -SHEET_H * L0, 0.005);
    this.bot.visible = open > 0.01;
    // ---- the view: moves in front of the traveler's eyes until the map fills it
    const read = sm(T_OPEN - 0.25, T_READ, t);
    if (this.open || this.dir !== 0) {
      if (this.open) {
        this.lookX = THREE.MathUtils.clamp(this.lookX - input.mouseDX * 0.0006, -0.2, 0.2);
        this.lookY = THREE.MathUtils.clamp(this.lookY - input.mouseDY * 0.0006, -0.28, 0.28);
        if (input.wheel) this.zoom = THREE.MathUtils.clamp(this.zoom - input.wheel * 0.12, 0, 0.75);
      }
      H.root.updateMatrixWorld(true);
      const centre = [this.lookX * 0.4, 1.52 - SHEET_H * 0.5 + this.lookY * 0.4, 0.43];
      const d = 0.80 * (1 - this.zoom * 0.62);
      const eye = H.local(centre[0] + this.lookX * 0.5, centre[1] + this.lookY * 0.5 + 0.02, centre[2] - d);
      const look = H.local(centre[0], centre[1], centre[2]);
      cam.manual = { pos: eye, look, k: read, fov: 50 };
      this.sheetMat.emissiveIntensity = 0.02 + 0.05 * (this.world.dayNight?.night ?? 0);   // the lantern does the rest
      H.model.visible = read < 0.55;           // the view passes through the traveler's head
    }
    return true;
  }
}
