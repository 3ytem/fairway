import * as THREE from 'three';
import { paintMap, composeMap, clampView, uvToMap, mapToWorld, toMap, MAP_W, MAP_H } from './mapArt.js';

// Press M: the traveler reaches back over the right shoulder to the leather map case on the pack, draws the
// rolled chart out of it along the case, brings it round to the front upright in the right hand, takes the
// free edge in the left hand and pulls the sheet open sideways (a landscape chart, the shape of the screen),
// then raises it. The view eases in over the hat until the chart fills the eyes.
// Reading: the mouse is free. Drag to pan, wheel to zoom toward the cursor, click to stick a pin in,
// click a pin (or right-click it) to pull it out. M, Escape or walking off puts it away (back into the case).
// Positions are in the traveler's own frame: +x left, +y up, +z forward (character.local()).
// overlapping stages: reach, draw out of the case, swing round, the left hand comes in, open, raise; the view follows
const T_REACH = 0.55, T_DRAW = 1.25, T_FRONT = 1.85, T_GRIP = 2.05, T_OPEN = 2.75, T_READ = 3.3;
const SHEET_W = 0.8, SHEET_H = 0.45, ROD = 0.52, ROLL_R = 0.026;
const PINS_KEY = 'fairway.pins.v1';
const HEAD_MATS = ['M_Felt', 'M_Lens', 'M_Hair', 'M_Skin', 'M_Scarf', 'M_Eye', 'M_EyeWhite', 'M_Pupil', 'M_Brass', 'M_Cape', 'M_Mask', 'M_MaskPaint', 'M_EyeGlow', 'M_MaskGold', 'M_MaskGem', 'M_MaskGlyph', 'M_FwHood', 'M_FwHoodIn', 'M_FwMask', 'M_FwMaskDark', 'M_FwCowl'];
const sm = (a, b, x) => THREE.MathUtils.smootherstep(x, a, b);
const V3 = THREE.Vector3;

export class MapScroll {
  constructor(hero, world, camera, canvas) {
    this.hero = hero; this.world = world; this.camera = camera; this.domCanvas = canvas;
    this.t = 0; this.dir = 0; this.open = false;
    this.view = { cx: MAP_W / 2, cy: MAP_H / 2, zoom: 1 };
    this.pins = JSON.parse(localStorage.getItem(PINS_KEY) || '[]');
    this.canvas = null; this.base = null; this.dirty = true;
    this.mouse = new THREE.Vector2(); this.drag = null; this.hover = null;
    // the chart: a roller (with the rolled paper on it) and a light edge stick, the sheet between them
    this.group = new THREE.Group(); this.group.visible = false;
    const wood = new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.7 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xb08a3e, roughness: 0.35, metalness: 1 });
    const paperM = new THREE.MeshStandardMaterial({ color: 0xd9c49a, roughness: 0.9 });
    const rod = (r) => {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, ROD, 10), wood));
      for (const s of [-1, 1]) { const k = new THREE.Mesh(new THREE.SphereGeometry(r * 1.6, 10, 6), brass); k.position.y = s * ROD / 2; g.add(k); }
      return g;
    };
    this.rodR = rod(0.011); this.rodL = rod(0.008);
    this.roll = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, SHEET_H, 18), paperM);
    this.rodR.add(this.roll);
    this.tex = new THREE.CanvasTexture(document.createElement('canvas'));
    this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
    // the sheet: its right edge sits on the roller (x = 0) and it opens toward +x (the traveler's left)
    const sg = new THREE.PlaneGeometry(SHEET_W, SHEET_H, 24, 8);
    sg.translate(-SHEET_W / 2, 0, 0);      // after the half turn below it runs from the roller (x 0) to +x
    const p = sg.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, 0.018 * Math.sin((-x / SHEET_W) * Math.PI) + 0.006 * Math.cos((y / SHEET_H) * Math.PI)); }
    sg.computeVertexNormals();
    this.sheetBase = Float32Array.from(p.array);
    this.sheetMat = new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.92, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: this.tex, emissiveIntensity: 0.04 });
    this.sheet = new THREE.Mesh(sg, this.sheetMat);
    this.sheet.rotation.y = Math.PI;          // the drawn side faces the traveler; +x of the sheet runs to their left
    this.group.add(this.rodR, this.rodL, this.sheet);
    hero.root.add(this.group);
    // the case on the pack (blender/traveler.py MapTube): its two ends in the pack bone's frame
    const pack = hero.bone('pack');
    hero.root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(pack.matrixWorld).invert().multiply(hero.root.matrixWorld);
    this.caseBot = new V3(-0.205, 1.05, -0.36).applyMatrix4(inv); this.caseTop = new V3(-0.17, 1.6, -0.27).applyMatrix4(inv);
    // the mouse while reading: it points at the chart in his hands (a ray onto the sheet)
    const hitUV = (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      return this.sheetUV();
    };
    canvas.addEventListener('pointermove', (e) => {
      if (!this.open) return;
      const uv = hitUV(e);
      if (this.drag && uv) { const [mx, my] = uvToMap(this.view, uv.x, uv.y); this.view.cx += this.drag[0] - mx; this.view.cy += this.drag[1] - my; clampView(this.view); this.dirty = true; this.moved = true; }
      else this.updateHover();
      canvas.style.cursor = uv ? (this.drag ? 'grabbing' : 'grab') : 'default';
    });
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.open) return; const uv = hitUV(e); if (!uv) return;
      if (e.button === 2) { if (this.hover) { this.pins.splice(this.pins.indexOf(this.hover), 1); this.hover = null; this.savePins(); } return; }
      this.drag = uvToMap(this.view, uv.x, uv.y); this.moved = false;
    });
    addEventListener('pointerup', (e) => {
      if (e.button !== 0 || !this.drag) return;
      const uv = this.sheetUV();
      if (!this.moved && this.open && uv) { if (this.hover) { this.pins.splice(this.pins.indexOf(this.hover), 1); this.hover = null; this.savePins(); return; } const [mx, my] = uvToMap(this.view, uv.x, uv.y); const [x, z] = mapToWorld(mx, my); this.pins.push({ x, z }); this.savePins(); }
      this.drag = null;
    });
    canvas.addEventListener('contextmenu', (e) => { if (this.open) e.preventDefault(); });
    // the wheel zooms in and out about the point under the mouse (the map slides so that point stays put)
    canvas.addEventListener('wheel', (e) => {
      if (!this.open) return; const uv = hitUV(e); if (!uv) return;
      const [mx, my] = uvToMap(this.view, uv.x, uv.y);
      const z0 = this.view.zoom; this.view.zoom = Math.max(1, Math.min(6, z0 * Math.exp(-e.deltaY * 0.0015)));
      const k = z0 / this.view.zoom; this.view.cx = mx + (this.view.cx - mx) * k; this.view.cy = my + (this.view.cy - my) * k;
      clampView(this.view); this.dirty = true;
    }, { passive: true });
  }
  savePins() { localStorage.setItem(PINS_KEY, JSON.stringify(this.pins.map((p) => ({ x: +p.x.toFixed(1), z: +p.z.toFixed(1) })))); this.dirty = true; }
  // where the mouse points on the sheet (uv, v up), or null
  sheetUV() {
    const ray = new THREE.Raycaster(); ray.setFromCamera(this.mouse, this.camera);
    return ray.intersectObject(this.sheet, false)[0]?.uv || null;
  }
  updateHover() {
    const uv = this.sheetUV(); let best = null, bd = 1e9;
    if (uv) {
      const [mx, my] = uvToMap(this.view, uv.x, uv.y);
      for (const p of this.pins) { const [px, py] = toMap(p.x, p.z); const d = Math.hypot(px - mx, py - (my + 18 / this.view.zoom)) * this.view.zoom; if (d < 22 && d < bd) { bd = d; best = p; } }
    }
    if (best !== this.hover) { this.hover = best; this.dirty = true; }
  }
  ensureArt() { if (!this.base) this.base = paintMap(this.world); }
  // paint the chart ahead of time so the first M is instant
  prewarm() { (window.requestIdleCallback || setTimeout)(() => this.ensureArt(), { timeout: 4000 }); }
  toggle(ctl) {
    if (this.dir > 0 || (this.open && this.dir === 0)) { this.close(); return; }
    this.ensureArt();
    this.ctl = ctl;
    // open on where the traveler stands, zoomed in a little
    const [mx, my] = toMap(ctl.pos.x, ctl.pos.z);
    this.view = clampView({ cx: mx, cy: my, zoom: 1.6 }); this.dirty = true;
    this.dir = 1;
  }
  close() { this.dir = -1; this.open = false; this.drag = null; this.onClose?.(); }
  get busy() { return this.t > 0; }

  update(dt, input, cam) {
    if (this.dir === 0 && this.t <= 0) { this.group.visible = false; return false; }
    const t0 = this.t;
    this.t = THREE.MathUtils.clamp(this.t + dt * this.dir * (this.dir < 0 ? 1.5 : 1), 0, T_READ);
    // sounds on the way: the case's leather as it is drawn and stowed, the paper as it opens and rolls up
    const cross = (x) => (t0 < x && this.t >= x) || (t0 > x && this.t <= x);
    if (cross(T_REACH)) this.onSound?.(this.dir > 0 ? 'draw' : 'stow');
    if (cross(T_GRIP + 0.1)) this.onSound?.(this.dir > 0 ? 'open' : 'roll');
    this.age = this.open ? (this.age || 0) + dt : 0;
    if (this.t >= T_READ && this.dir > 0) { this.dir = 0; this.open = true; this.onOpen?.(); }
    if (this.t <= 0 && this.dir < 0) {
      this.dir = 0; this.open = false; this.hero.handIK.L = this.hero.handIK.R = null; this.group.visible = false; cam.manual = null; this.hero.model.visible = true; for (const m of HEAD_MATS) this.hero.fadeMaterial(m, 1); this.hero.hideHead?.(false); this.hero.drive = null; this.hero.lookEnabled = true; this.domCanvas.style.cursor = ''; return false;
    }
    if (this.world.explore && this.fogV !== this.world.explore.version) this.dirty = true;
    if (this.dirty && this.ctl) {
      this.canvas = composeMap(this.base, this.view, this.ctl.pos.x, this.ctl.pos.z, this.ctl.yaw, this.pins, this.canvas, this.hover, (this.world.delivery?.posts || []).map((P) => ({ x: P.x, z: P.z, glyph: P.glyph, name: P.name })), this.world.explore);
      this.fogV = this.world.explore?.version;
      this.tex.image = this.canvas; this.tex.needsUpdate = true; this.dirty = false;
    }
    const t = this.t, H = this.hero;
    H.root.updateMatrixWorld(true);
    const rootQ = H.root.getWorldQuaternion(new THREE.Quaternion());
    const W = (x, y, z) => H.local(x, y, z), Wd = (x, y, z) => new V3(x, y, z).applyQuaternion(rootQ);
    // the case on the pack, in the traveler's frame (it moves with the pack)
    const pack = H.bone('pack'), toLocal = new THREE.Matrix4().copy(H.root.matrixWorld).invert();
    const cTop = this.caseTop.clone().applyMatrix4(pack.matrixWorld).applyMatrix4(toLocal), cBot = this.caseBot.clone().applyMatrix4(pack.matrixWorld).applyMatrix4(toLocal);
    const axis = cTop.clone().sub(cBot).normalize();

    // ---- where the roll is (its middle) and how it is turned, through the motion
    const open = sm(T_GRIP, T_OPEN, t), raise = sm(T_OPEN - 0.2, T_READ - 0.2, t);
    const tilt = 0.32 * raise;                                // the sheet leans back to face the eyes
    const now = performance.now() * 0.001;
    const readC = new V3(0.004 * Math.sin(now * 0.9) * raise, THREE.MathUtils.lerp(1.24, 1.44, raise) + 0.005 * Math.sin(now * 1.55) * raise, THREE.MathUtils.lerp(0.36, 0.47, raise));   // held up before the eyes, rising and falling with his breath
    let rollC, rollUp;                                        // middle of the roll, and its axis (local)
    const pullOut = sm(T_REACH - 0.1, T_DRAW - 0.05, t);      // 0: inside the case, 1: drawn right out
    const inCase = cTop.clone().addScaledVector(axis, -SHEET_H / 2 - 0.02);
    const outOfCase = cTop.clone().addScaledVector(axis, SHEET_H / 2 + 0.04);
    const front = new V3(-0.16, 1.24, 0.36);
    {
      // drawn up out of the case, and (overlapping) swung over the shoulder round to the front on one smooth
      // cubic curve, turning upright as it comes
      const k = sm(T_DRAW - 0.3, T_FRONT, t);
      const p0 = inCase.clone().lerp(outOfCase, pullOut), p1 = outOfCase.clone().add(new V3(-0.05, 0.18, 0.05));
      const p2 = new V3(-0.42, 1.5, 0.22), p3 = front;
      const u = 1 - k;
      rollC = p0.multiplyScalar(u * u * u).add(p1.multiplyScalar(3 * u * u * k)).add(p2.multiplyScalar(3 * u * k * k)).add(p3.clone().multiplyScalar(k * k * k));
      rollUp = axis.clone().lerp(new V3(0, 1, 0), sm(0.2, 0.9, k)).normalize();
    }
    // opening: the roll moves to the right edge, the edge stick to the left, the pair centred on readC
    const halfW = (SHEET_W / 2) * open;
    if (open > 0) {
      const c0 = front.clone().lerp(readC, open);
      rollC = c0.clone().add(new V3(-halfW, 0, 0));
      rollUp = new V3(0, Math.cos(tilt), Math.sin(tilt));
    }
    // ---- place the chart
    this.group.visible = t > T_REACH * 0.6;
    this.group.position.copy(rollC);
    this.group.quaternion.setFromUnitVectors(new V3(0, 1, 0), rollUp);
    this.rodR.position.set(0, 0, 0);
    // the rolled paper thins as the sheet comes off it
    const rr = ROLL_R * (1 - 0.55 * open) + 0.004;
    this.roll.scale.set(rr, 1, rr);
    this.rodL.position.set(SHEET_W * open + rr * (1 - open), 0, 0);
    this.sheet.visible = open > 0.01;
    this.sheet.scale.set(Math.max(0.001, open), 1, 1);
    this.tex.repeat.set(Math.max(0.001, open), 1); this.tex.offset.set(0, 0);   // the part off the roll so far
    {
      // the paper: slack and bellied while it comes off the roll, pulled taut at the end of the opening with a
      // ripple that dies away, then just a breath of wind across it while it is read
      const slack = 0.06 * Math.sin(Math.PI * Math.min(1, open)) * (1 - raise * 0.6);
      const since = t - T_OPEN + 0.25, ripple = since > 0 && this.dir >= 0 ? 0.016 * Math.exp(-since * 5) * Math.sin(since * 26) : 0;
      const ag = this.age || 0, wind = 0.0035 * raise;
      const pa = this.sheet.geometry.attributes.position, B = this.sheetBase;
      for (let i = 0; i < pa.count; i++) {
        const x = B[i * 3], y = B[i * 3 + 1], u = -x / SHEET_W, v = y / SHEET_H + 0.5, belly = Math.sin(Math.PI * u);
        pa.setZ(i, B[i * 3 + 2] + belly * (slack * (0.7 + 0.3 * (1 - v)) + ripple * Math.sin(Math.PI * 2 * u + 0.6))
          + belly * wind * (Math.sin(u * 7 - now * 3.1 + v * 2) + 0.6 * Math.sin(u * 13 + now * 4.7)) * (0.5 + (1 - v)));
      }
      pa.needsUpdate = true;
      if (this.sheet.visible) this.sheet.geometry.computeVertexNormals();
    }

    // ---- hands: the right takes the roll out of the case and holds it; the left takes the edge stick
    this.group.updateMatrixWorld(true);
    const gy = THREE.MathUtils.lerp(-0.04, -0.13, raise);
    const rodRW = new V3(0, gy, 0).applyMatrix4(this.rodR.matrixWorld), rodLW = new V3(0, gy, 0).applyMatrix4(this.rodL.matrixWorld);
    const upW = Wd(rollUp.x, rollUp.y, rollUp.z);
    let R, wR, qR = null, L = null, wL = 0, qL = null;
    if (t < T_REACH) {
      // reach up and back to the top of the case
      const k = sm(0, T_REACH, t), top = W(cTop.x, cTop.y + 0.03, cTop.z);
      const start = W(-0.27, 1.0, 0.05), over = W(-0.32, 1.62, -0.1);
      R = start.clone().lerp(over, Math.min(1, k * 1.6)).lerp(top, sm(0.45, 1, k)); wR = sm(0, 0.3, k);
    } else {
      // the hand holds the top end of the roll as it is drawn, sliding down to its middle as it comes round
      const top = new V3(0, SHEET_H / 2 - 0.04, 0).applyMatrix4(this.rodR.matrixWorld);
      R = top.lerp(rodRW, sm(T_DRAW - 0.2, T_FRONT, t)); wR = 1;
    }
    if (t >= T_FRONT - 0.35) {
      // grip the uprights: palms facing in, fingers round the rod, thumbs up
      const inR = Wd(1, 0, 0), fw = Wd(0, 0, 1);
      qR = H.handQ('R', fw.clone().addScaledVector(upW, -fw.dot(upW)).normalize(), inR);
      const k = sm(T_FRONT - 0.35, T_GRIP, t);
      L = W(0.27, 1.0, 0.1).lerp(rodLW, k); wL = k;
      qL = H.handQ('L', fw.clone().addScaledVector(upW, -fw.dot(upW)).normalize(), inR.clone().negate());
    }
    const wristR = qR ? H.wristFor(R, Wd(0, 0, 1), Wd(1, 0, 0)) : R;
    H.handIK.R = { p: wristR, w: wR, poleLocal: [-0.7, 0.9, -0.3], q: qR, qw: qR ? sm(T_FRONT - 0.35, T_GRIP, t) : 0 };
    H.handIK.L = L ? { p: qL ? H.wristFor(L, Wd(0, 0, 1), Wd(-1, 0, 0)) : L, w: wL, poleLocal: [0.7, 0.9, -0.3], q: qL, qw: wL } : null;

    // ---- the body: he twists and looks back over his shoulder as he reaches, then down at the chart
    const fwdW = Wd(0, 0, 1), leftW = Wd(1, 0, 0), upW0 = new V3(0, 1, 0);
    const reachK = sm(0.0, T_REACH, t) * (1 - sm(T_DRAW - 0.2, T_FRONT, t));
    const lookDown = sm(T_FRONT - 0.3, T_READ, t);
    const sway = Math.sin(performance.now() * 0.0011) * 0.012 * lookDown;
    H.drive = { rot: [
      ['spine', upW0, -0.22 * reachK], ['chest', upW0, -0.2 * reachK],
      ['neck', upW0, -0.35 * reachK], ['head', upW0, -0.3 * reachK],
      ['head', leftW, -0.15 * reachK + 0.12 * lookDown], ['neck', leftW, 0.06 * lookDown],
      ['chest', leftW, 0.06 * lookDown + sway],
    ] };
    H.lookEnabled = false;
    // ---- the view, on one continuous path: from wherever the camera was it swings in behind his right shoulder
    // and up, close, to watch him reach back and draw the chart out of the case; follows it over the shoulder as it
    // comes round to the front; then sinks over his hat and in behind his eyes as he opens it, and the chart fills
    // the view with his hands at its edges. Putting it away runs the same path back out.
    const P = [[-1.2, 2.0, -1.45], [-0.95, 1.98, -1.0], [-0.55, 1.92, -0.5], [-0.16, 1.8, -0.14], [0, 1.69, -0.03]];
    const Lk = [[-0.1, 1.42, -0.15], [-0.12, 1.45, -0.05], [-0.08, 1.3, 0.3], [0, 1.36, 0.42], [readC.x, readC.y - 0.015, readC.z]];
    const TK = [0.35, 1.1, 1.8, 2.6, T_READ];
    let u = 0;
    if (t >= TK[TK.length - 1]) u = TK.length - 1;
    else if (t > TK[0]) for (let i = 0; i < TK.length - 1; i++) if (t < TK[i + 1]) { u = i + (t - TK[i]) / (TK[i + 1] - TK[i]); break; }
    const cr = (K) => {      // Catmull-Rom through the keys
      const i = Math.min(K.length - 2, Math.floor(u)), f = u - i;
      const p0 = K[Math.max(0, i - 1)], p1 = K[i], p2 = K[i + 1], p3 = K[Math.min(K.length - 1, i + 2)];
      const f2 = f * f, f3 = f2 * f;
      return [0, 1, 2].map((j) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * f + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * f2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * f3));
    };
    const cp = cr(P), cl = cr(Lk);
    cam.manual = { pos: W(cp[0], cp[1], cp[2]), look: W(cl[0], cl[1], cl[2]), k: THREE.MathUtils.clamp(t / 0.75, 0, 1), fov: THREE.MathUtils.lerp(52, 62, sm(2.2, T_READ, t)) };
    this.sheetMat.emissiveIntensity = 0.18 + 0.12 * (this.world.dayNight?.night ?? 0);
    H.model.visible = true;
    // the camera ends inside his head: the head (hat, hair, face, scarf, goggles) goes, his arms and hands stay
    const hd = cam.cam.position.distanceTo(W(0, 1.62, 0)), headA = THREE.MathUtils.clamp((hd - 0.3) / 0.25, 0, 1);
    for (const m of HEAD_MATS) H.fadeMaterial(m, headA);
    H.hideHead?.(headA < 0.5);
    return true;
  }
}
