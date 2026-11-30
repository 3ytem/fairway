import * as THREE from 'three';
import { paintMap, composeMap, clampView, uvToMap, mapToWorld, toMap, MAP_W, MAP_H } from './mapArt.js';

// Press M: the traveler reaches back over the right shoulder to the leather map case on the pack, draws the
// rolled chart out of it along the case, brings it round to the front upright in the right hand, takes the
// free edge in the left hand and pulls the sheet open sideways (a landscape chart, the shape of the screen),
// then raises it. The view eases in over the hat until the chart fills the eyes.
// Reading: the mouse is free. Drag to pan, wheel to zoom toward the cursor, click to stick a pin in,
// right-click a pin to pull it out. M, Escape or walking off puts it away (back into the case).
// Positions are in the traveler's own frame: +x left, +y up, +z forward (character.local()).
// overlapping stages: reach, draw out of the case, swing round, the left hand comes in, open, raise; the view follows
const T_REACH = 0.55, T_DRAW = 1.25, T_FRONT = 1.85, T_GRIP = 2.05, T_OPEN = 2.75, T_READ = 3.2;
const SHEET_W = 0.8, SHEET_H = 0.45, ROD = 0.52, ROLL_R = 0.026;
const PINS_KEY = 'fairway.pins.v1';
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
    // the chart's face, unfurled large on screen while he holds it (synced to his hands), so it reads clearly
    // while the world and the traveler stay in view around it
    this.ov = document.createElement('div');
    this.ov.style.cssText = 'position:fixed;left:40%;top:39%;width:min(56vw,94vh);aspect-ratio:16/9;transform:translate(-50%,-50%);z-index:20;pointer-events:none;opacity:0;filter:drop-shadow(0 18px 30px rgba(20,12,4,.55))';
    this.ovClip = document.createElement('div');
    this.ovClip.style.cssText = 'position:absolute;inset:0;overflow:hidden;border-radius:6px;clip-path:inset(0 50% 0 50%)';
    this.ov.appendChild(this.ovClip);
    // two turned rods at the edges of the sheet, riding outward as it opens
    this.rods = [0, 1].map(() => { const r = document.createElement('div'); r.style.cssText = 'position:absolute;top:-4%;height:108%;width:1.6%;border-radius:8px;background:linear-gradient(90deg,#3c2414,#7a5232 45%,#4a2e1a);box-shadow:0 2px 6px rgba(0,0,0,.4)'; this.ov.appendChild(r); return r; });
    document.body.appendChild(this.ov);
    const ev = this.ov;
    const uvAt = (e) => { const r = this.ovClip.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: 1 - (e.clientY - r.top) / r.height }; };
    this.lastUV = null;
    ev.addEventListener('pointermove', (e) => {
      this.lastUV = uvAt(e);
      if (this.drag) {
        const uv = this.lastUV; const [mx, my] = uvToMap(this.view, uv.x, uv.y); this.view.cx += this.drag[0] - mx; this.view.cy += this.drag[1] - my; clampView(this.view); this.dirty = true; this.moved = true;
      } else if (this.open) this.updateHover();
    });
    ev.addEventListener('pointerleave', () => { this.lastUV = null; if (this.hover) { this.hover = null; this.dirty = true; } });
    ev.addEventListener('pointerdown', (e) => {
      if (!this.open) return; const uv = uvAt(e);
      if (e.button === 2) { if (this.hover) { this.pins.splice(this.pins.indexOf(this.hover), 1); this.hover = null; this.savePins(); } return; }
      this.drag = uvToMap(this.view, uv.x, uv.y); this.moved = false; this.ov.style.cursor = 'grabbing';
    });
    addEventListener('pointerup', (e) => {
      if (e.button !== 0 || !this.drag) return;
      if (!this.moved && this.open && this.lastUV) { const [mx, my] = uvToMap(this.view, this.lastUV.x, this.lastUV.y); const [x, z] = mapToWorld(mx, my); this.pins.push({ x, z }); this.savePins(); }
      this.drag = null; this.ov.style.cursor = 'grab';
    });
    ev.addEventListener('contextmenu', (e) => e.preventDefault());
    ev.addEventListener('wheel', (e) => {
      if (!this.open) return; e.preventDefault();
      const uv = uvAt(e); const [mx, my] = uvToMap(this.view, uv.x, uv.y);
      const z0 = this.view.zoom; this.view.zoom = Math.max(1, Math.min(6, z0 * (e.deltaY > 0 ? 0.85 : 1.18)));
      const k = z0 / this.view.zoom; this.view.cx = mx + (this.view.cx - mx) * k; this.view.cy = my + (this.view.cy - my) * k;
      clampView(this.view); this.dirty = true;
    }, { passive: false });
  }
  savePins() { localStorage.setItem(PINS_KEY, JSON.stringify(this.pins.map((p) => ({ x: +p.x.toFixed(1), z: +p.z.toFixed(1) })))); this.dirty = true; }
  // where the mouse points on the sheet (uv, v up), or null
  sheetUV() { return this.lastUV; }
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
      this.dir = 0; this.open = false; this.hero.handIK.L = this.hero.handIK.R = null; this.group.visible = false; cam.manual = null; this.hero.model.visible = true; this.hero.fadeMaterial('M_Felt', 1); return false;
    }
    if (this.dirty && this.ctl) {
      this.canvas = composeMap(this.base, this.view, this.ctl.pos.x, this.ctl.pos.z, this.ctl.yaw, this.pins, this.canvas, this.hover);
      this.tex.image = this.canvas; this.tex.needsUpdate = true; this.dirty = false;
      if (this.canvas.parentNode !== this.ovClip) { this.canvas.style.cssText = 'width:100%;height:100%;display:block'; this.ovClip.appendChild(this.canvas); }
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
    const tilt = 0.75 * raise;                                // the sheet leans back to face the view
    const readC = new V3(0, THREE.MathUtils.lerp(1.24, 1.34, raise), THREE.MathUtils.lerp(0.36, 0.44, raise));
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

    // ---- the view: a medium shot from behind his right shoulder, him holding the chart and the land around;
    // the chart's face unfurls large on screen in step with the sheet in his hands
    const read = sm(T_FRONT - 0.3, T_READ, t);
    const eye = W(-1.05, 1.85, -1.6), look = W(1.75, 1.35, 0.75);    // he stands in the lower right, the chart up and left
    cam.manual = { pos: eye, look, k: read, fov: 55 };
    this.sheetMat.emissiveIntensity = 0.12 + 0.12 * (this.world.dayNight?.night ?? 0);
    H.model.visible = true;
    const ovOpen = sm(T_GRIP - 0.15, T_READ, t) * (this.dir < 0 ? sm(0.6, 1.0, read) : 1);
    this.ov.style.opacity = (sm(0, 0.25, ovOpen)).toFixed(3);
    const half = (50 * (1 - ovOpen)).toFixed(2);
    this.ovClip.style.clipPath = `inset(0 ${half}% 0 ${half}%)`;
    this.rods[0].style.left = `calc(${half}% - 0.8%)`; this.rods[1].style.left = `calc(${(100 - +half).toFixed(2)}% - 0.8%)`;
    this.ov.style.pointerEvents = this.open ? 'auto' : 'none';
    this.ov.style.cursor = this.drag ? 'grabbing' : 'grab';
    return true;
  }
}
