import * as THREE from 'three';
import { paintMap, composeMap, clampView, uvToMap, mapToWorld, toMap, MAP_W, MAP_H } from './mapArt.js';

// Press M: the traveler reaches back over the right shoulder to the leather map case on the pack, draws the
// rolled chart out of it along the case, brings it round to the front upright in the right hand, takes the
// free edge in the left hand and pulls the sheet open sideways (a landscape chart, the shape of the screen),
// then raises it. The view eases in over the hat until the chart fills the eyes.
// Reading: the mouse is free. Drag to pan, wheel to zoom toward the cursor, click to stick a pin in,
// right-click a pin to pull it out. M, Escape or walking off puts it away (back into the case).
// Positions are in the traveler's own frame: +x left, +y up, +z forward (character.local()).
const T_REACH = 0.5, T_DRAW = 1.15, T_FRONT = 1.6, T_GRIP = 1.85, T_OPEN = 2.5, T_READ = 3.1;
const SHEET_W = 0.8, SHEET_H = 0.45, ROD = 0.52, ROLL_R = 0.026;
const PINS_KEY = 'fairway.pins.v1';
const sm = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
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
    // the mouse while reading
    canvas.addEventListener('pointermove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      if (this.drag) {
        const uv = this.sheetUV(); if (uv) { const [mx, my] = uvToMap(this.view, uv.x, uv.y); this.view.cx += this.drag[0] - mx; this.view.cy += this.drag[1] - my; clampView(this.view); this.dirty = true; this.moved = true; }
      } else if (this.open) this.updateHover();
    });
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.open) return;
      const uv = this.sheetUV(); if (!uv) return;
      if (e.button === 2) { if (this.hover) { this.pins.splice(this.pins.indexOf(this.hover), 1); this.hover = null; this.savePins(); } return; }
      this.drag = uvToMap(this.view, uv.x, uv.y); this.moved = false;
    });
    addEventListener('pointerup', (e) => {
      if (e.button !== 0 || !this.drag) return;
      if (!this.moved && this.open) {
        const uv = this.sheetUV();
        if (uv) { const [mx, my] = uvToMap(this.view, uv.x, uv.y); const [x, z] = mapToWorld(mx, my); this.pins.push({ x, z }); this.savePins(); }
      }
      this.drag = null;
    });
    canvas.addEventListener('contextmenu', (e) => { if (this.open) e.preventDefault(); });
    canvas.addEventListener('wheel', (e) => {
      if (!this.open) return;
      const uv = this.sheetUV(); if (!uv) return;
      const [mx, my] = uvToMap(this.view, uv.x, uv.y);
      const z0 = this.view.zoom; this.view.zoom = Math.max(1, Math.min(6, z0 * (e.deltaY > 0 ? 0.85 : 1.18)));
      // keep the point under the cursor where it is
      const k = z0 / this.view.zoom; this.view.cx = mx + (this.view.cx - mx) * k; this.view.cy = my + (this.view.cy - my) * k;
      clampView(this.view); this.dirty = true;
    }, { passive: true });
  }
  savePins() { localStorage.setItem(PINS_KEY, JSON.stringify(this.pins.map((p) => ({ x: +p.x.toFixed(1), z: +p.z.toFixed(1) })))); this.dirty = true; }
  // where the mouse points on the sheet (uv, v up), or null
  sheetUV() {
    const ray = new THREE.Raycaster(); ray.setFromCamera(this.mouse, this.camera);
    const hit = ray.intersectObject(this.sheet, false)[0];
    return hit?.uv || null;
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
    this.t = THREE.MathUtils.clamp(this.t + dt * this.dir * (this.dir < 0 ? 1.4 : 1), 0, T_READ);
    if (this.t >= T_READ && this.dir > 0) { this.dir = 0; this.open = true; this.onOpen?.(); }
    if (this.t <= 0 && this.dir < 0) {
      this.dir = 0; this.open = false; this.hero.handIK.L = this.hero.handIK.R = null; this.group.visible = false; cam.manual = null; this.hero.model.visible = true; return false;
    }
    if (this.dirty && this.ctl) {
      this.canvas = composeMap(this.base, this.view, this.ctl.pos.x, this.ctl.pos.z, this.ctl.yaw, this.pins, this.canvas, this.hover);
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
    const tilt = 0.6 * raise;                                 // the sheet leans back to face the eyes
    const readC = new V3(0, THREE.MathUtils.lerp(1.24, 1.34, raise), THREE.MathUtils.lerp(0.36, 0.44, raise));
    let rollC, rollUp;                                        // middle of the roll, and its axis (local)
    const pullOut = sm(T_REACH, T_DRAW - 0.15, t);            // 0: inside the case, 1: drawn right out
    const inCase = cTop.clone().addScaledVector(axis, -SHEET_H / 2 - 0.02);
    const outOfCase = cTop.clone().addScaledVector(axis, SHEET_H / 2 + 0.04);
    const front = new V3(-0.16, 1.24, 0.36);
    if (t < T_DRAW) { rollC = inCase.clone().lerp(outOfCase, pullOut); rollUp = axis.clone(); }
    else {
      // over the shoulder and round to the front, coming upright
      const k = sm(T_DRAW, T_FRONT, t);
      const mid = new V3(-0.36, 1.62, 0.02);
      rollC = outOfCase.clone().multiplyScalar((1 - k) * (1 - k)).add(mid.clone().multiplyScalar(2 * k * (1 - k))).add(front.clone().multiplyScalar(k * k));
      rollUp = axis.clone().lerp(new V3(0, 1, 0), k).normalize();
    }
    // opening: the roll moves to the right edge, the edge stick to the left, the pair centred on readC
    const halfW = (SHEET_W / 2) * open;
    if (t >= T_FRONT) {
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

    // ---- hands: the right takes the roll out of the case and holds it; the left takes the edge stick
    this.group.updateMatrixWorld(true);
    const rodRW = new V3(0, -0.04, 0).applyMatrix4(this.rodR.matrixWorld), rodLW = new V3(0, -0.04, 0).applyMatrix4(this.rodL.matrixWorld);
    const upW = Wd(rollUp.x, rollUp.y, rollUp.z);
    let R, wR, qR = null, L = null, wL = 0, qL = null;
    if (t < T_REACH) {
      // reach up and back to the top of the case
      const k = sm(0, T_REACH, t), top = W(cTop.x, cTop.y + 0.03, cTop.z);
      const start = W(-0.27, 1.0, 0.05), over = W(-0.32, 1.62, -0.1);
      R = start.clone().lerp(over, Math.min(1, k * 1.6)).lerp(top, sm(0.45, 1, k)); wR = sm(0, 0.3, k);
    } else if (t < T_FRONT) {
      // the hand holds the top end of the roll as it is drawn and swung round
      R = new V3(0, SHEET_H / 2 - 0.04, 0).applyMatrix4(this.rodR.matrixWorld); wR = 1;
      if (t > T_DRAW) R = rodRW.clone().lerp(R, 1 - sm(T_DRAW, T_FRONT, t));
    } else { R = rodRW; wR = 1; }
    if (t >= T_FRONT) {
      // grip the uprights: palms facing in, fingers round the rod, thumbs up
      const inR = Wd(1, 0, 0), fw = Wd(0, 0, 1);
      qR = H.handQ('R', fw.clone().addScaledVector(upW, -fw.dot(upW)).normalize(), inR);
      const k = sm(T_FRONT, T_GRIP, t);
      L = W(0.27, 1.0, 0.1).lerp(rodLW, k); wL = k;
      qL = H.handQ('L', fw.clone().addScaledVector(upW, -fw.dot(upW)).normalize(), inR.clone().negate());
    }
    const wristR = qR ? H.wristFor(R, Wd(0, 0, 1), Wd(1, 0, 0)) : R;
    H.handIK.R = { p: wristR, w: wR, poleLocal: [-0.7, 0.9, -0.3], q: qR, qw: qR ? sm(T_FRONT, T_GRIP, t) : 0 };
    H.handIK.L = L ? { p: qL ? H.wristFor(L, Wd(0, 0, 1), Wd(-1, 0, 0)) : L, w: wL, poleLocal: [0.7, 0.9, -0.3], q: qL, qw: wL } : null;

    // ---- the view: eases in over the hat to the eyes, the chart filling it
    const read = sm(T_OPEN - 0.5, T_READ, t);
    const sheetMid = readC.clone().add(new V3(0, 0, 0.0));
    const eyeL = new V3(0, 1.6, 0.06);
    const eye = W(eyeL.x, eyeL.y, eyeL.z), look = W(sheetMid.x, sheetMid.y - 0.01, sheetMid.z);
    // over the head: a control point above and behind the hat for the camera's curve in
    const ctrl = W(0, 3.1, -0.35);
    cam.manual = { pos: eye, look, k: read, fov: 49, ctrl };
    // a chart you read must be legible: the parchment carries a little light of its own
    this.sheetMat.emissiveIntensity = 0.32 + 0.12 * (this.world.dayNight?.night ?? 0);
    // hide the traveler only once the camera is actually at the head
    const head = W(0, 1.62, 0.0);
    H.model.visible = !(cam.cam.position.distanceTo(head) < 0.55 && read > 0.5);
    return true;
  }
}
