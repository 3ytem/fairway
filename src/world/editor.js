import * as THREE from 'three';
import { saveMap } from './mapstore.js';

// In-game terrain editor (debug panel -> Terrain editor). The mouse is free while it is on:
//   left drag   apply the brush          right drag  turn the camera        wheel  zoom
//   [ / ]       brush size               Ctrl+Z      undo the last stroke
// Tools: raise, lower, smooth, flatten (to the height where the stroke began), noise, and paint any material.
// Every stroke saves the map in the browser; export / import a .fwmap file from the panel.
export const TOOLS = ['raise', 'lower', 'smooth', 'flatten', 'noise', 'paint'];
export const MATERIALS = ['sand', 'grass', 'dirt', 'forest', 'rock', 'snow'];
const TILE = 32;

export class TerrainEditor {
  constructor({ world, camera, scene, cam, canvas }) {
    this.world = world; this.camera = camera; this.cam = cam; this.canvas = canvas;
    this.on = false; this.tool = 'raise'; this.material = 'sand'; this.radius = 8; this.strength = 0.5;
    this.mouse = new THREE.Vector2(); this.hit = null; this.down = false; this.rot = false;
    this.undo = [];
    // the brush ring, draped over the ground
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(65 * 3), 3));
    this.ringMat = new THREE.LineBasicMaterial({ color: 0xffe27a, depthTest: false, transparent: true, opacity: 0.9 });
    this.ring = new THREE.Line(g, this.ringMat); this.ring.frustumCulled = false; this.ring.renderOrder = 999; this.ring.visible = false;
    const g2 = g.clone(); g2.setAttribute('position', new THREE.BufferAttribute(new Float32Array(65 * 3), 3));
    this.inner = new THREE.Line(g2, new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.35 }));
    this.inner.frustumCulled = false; this.inner.renderOrder = 999; this.inner.visible = false;
    scene.add(this.ring, this.inner);
    canvas.addEventListener('pointermove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      if (this.on && this.rot) { cam.yaw -= e.movementX * 0.005; cam.pitch = THREE.MathUtils.clamp(cam.pitch + e.movementY * 0.004, -0.6, 1.3); }
    });
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.on) return;
      if (e.button === 2) { this.rot = true; return; }
      if (e.button === 0 && this.hit) this.beginStroke();
    });
    addEventListener('pointerup', (e) => { if (e.button === 2) this.rot = false; if (e.button === 0 && this.down) this.endStroke(); });
    canvas.addEventListener('contextmenu', (e) => { if (this.on) e.preventDefault(); });
    canvas.addEventListener('wheel', (e) => { if (this.on) cam.distT = THREE.MathUtils.clamp(cam.distT * (e.deltaY > 0 ? 1.12 : 0.9), 2, 220); }, { passive: true });
    addEventListener('keydown', (e) => {
      if (!this.on) return;
      if (e.code === 'BracketLeft') this.radius = Math.max(1, this.radius / 1.2);
      if (e.code === 'BracketRight') this.radius = Math.min(80, this.radius * 1.2);
      if (e.code === 'KeyZ' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.undoLast(); }
    });
  }
  setOn(v) {
    this.on = v; this.ring.visible = this.inner.visible = v;
    if (v) document.exitPointerLock?.();
    this.onChange?.();
  }

  // where the mouse ray meets the ground
  pick() {
    const D = this.world.D, ray = new THREE.Raycaster(); ray.setFromCamera(this.mouse, this.camera);
    const o = ray.ray.origin, d = ray.ray.direction;
    let t0 = 0, prev = o.y - D.h(o.x, o.z);
    for (let t = 0.5; t < 1500; t += Math.max(0.5, t * 0.01)) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t, f = y - D.h(x, z);
      if (f < 0 && prev >= 0) {
        let a = t0, b = t;
        for (let k = 0; k < 18; k++) { const m = (a + b) / 2; const yy = o.y + d.y * m, xx = o.x + d.x * m, zz = o.z + d.z * m; if (yy - D.h(xx, zz) > 0) a = m; else b = m; }
        return new THREE.Vector3(o.x + d.x * b, o.y + d.y * b, o.z + d.z * b);
      }
      prev = f; t0 = t;
    }
    return null;
  }

  update(dt) {
    if (!this.on) return;
    this.hit = this.pick();
    const D = this.world.D;
    if (this.hit) {
      const col = this.tool === 'paint' ? { sand: 0xe8cf8a, grass: 0x7dcf55, dirt: 0xb07a46, forest: 0x4f7a37, rock: 0xb0b0b8, snow: 0xffffff }[this.material] : { raise: 0xffe27a, lower: 0x7ab8ff, smooth: 0xb9ff8a, flatten: 0xff9a5a, noise: 0xd08aff }[this.tool];
      this.ringMat.color.setHex(col);
      for (const [line, r] of [[this.ring, this.radius], [this.inner, this.radius * 0.5]]) {
        const a = line.geometry.attributes.position.array;
        for (let k = 0; k <= 64; k++) { const t = (k / 64) * Math.PI * 2, x = this.hit.x + Math.cos(t) * r, z = this.hit.z + Math.sin(t) * r; a[k * 3] = x; a[k * 3 + 1] = D.h(x, z) + 0.15; a[k * 3 + 2] = z; }
        line.geometry.attributes.position.needsUpdate = true;
      }
    }
    this.ring.visible = this.inner.visible = !!this.hit;
    if (this.down && this.hit) this.apply(dt);
  }

  beginStroke() {
    this.down = true; this.stroke = new Map(); this.flatY = this.hit.y;
  }
  endStroke() {
    this.down = false;
    if (!this.stroke || !this.stroke.size) return;
    this.undo.push(this.stroke); if (this.undo.length > 30) this.undo.shift();
    this.stroke = null;
    this.commit(true);
  }
  // remember a tile before the stroke first changes it (for undo)
  keep(ti, tj) {
    const key = tj * 1000 + ti; if (this.stroke.has(key)) return;
    const D = this.world.D, N = D.N, i0 = ti * TILE, j0 = tj * TILE, i1 = Math.min(N, i0 + TILE), j1 = Math.min(N, j0 + TILE);
    const h = [], m = [], m2 = [];
    for (let j = j0; j < j1; j++) { h.push(D.H.slice(j * N + i0, j * N + i1)); m.push(D.mask.slice((j * N + i0) * 4, (j * N + i1) * 4)); m2.push(D.mask2.slice((j * N + i0) * 4, (j * N + i1) * 4)); }
    this.stroke.set(key, { i0, j0, i1, j1, h, m, m2 });
  }
  undoLast() {
    const s = this.undo.pop(); if (!s) return;
    const D = this.world.D, N = D.N;
    for (const t of s.values()) for (let j = t.j0; j < t.j1; j++) {
      D.H.set(t.h[j - t.j0], j * N + t.i0); D.mask.set(t.m[j - t.j0], (j * N + t.i0) * 4); D.mask2.set(t.m2[j - t.j0], (j * N + t.i0) * 4);
    }
    this.commit(true);
  }

  apply(dt) {
    const D = this.world.D, N = D.N, cell = D.cell, half = D.half, H = D.H;
    const c = this.hit, r = this.radius, st = this.strength;
    const i0 = Math.max(1, Math.floor((c.x - r + half) / cell)), i1 = Math.min(N - 2, Math.ceil((c.x + r + half) / cell));
    const j0 = Math.max(1, Math.floor((c.z - r + half) / cell)), j1 = Math.min(N - 2, Math.ceil((c.z + r + half) / cell));
    if (i1 < i0 || j1 < j0) return;
    for (let tj = Math.floor(j0 / TILE); tj <= Math.floor(j1 / TILE); tj++) for (let ti = Math.floor(i0 / TILE); ti <= Math.floor(i1 / TILE); ti++) this.keep(ti, tj);
    const src = this.tool === 'smooth' ? H.slice() : null;
    const mi = MATERIALS.indexOf(this.material);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = -half + i * cell, z = -half + j * cell, d = Math.hypot(x - c.x, z - c.z) / r;
      if (d >= 1) continue;
      const w = (1 - d * d) * (1 - d * d) * st * Math.min(dt, 0.05) * 20, k = j * N + i;
      switch (this.tool) {
        case 'raise': H[k] += w * 0.12; break;
        case 'lower': H[k] -= w * 0.12; break;
        case 'smooth': { const a = (src[k - 1] + src[k + 1] + src[k - N] + src[k + N] + src[k - N - 1] + src[k - N + 1] + src[k + N - 1] + src[k + N + 1]) / 8; H[k] += (a - H[k]) * Math.min(1, w * 0.5); break; }
        case 'flatten': H[k] += (this.flatY - H[k]) * Math.min(1, w * 0.4); break;
        case 'noise': H[k] += (Math.sin(x * 0.9 + z * 0.3) * Math.sin(z * 1.1 - x * 0.4) + (Math.random() - 0.5) * 0.6) * w * 0.05; break;
        case 'paint': {
          const a = Math.min(1, w * 0.25);
          if (mi < 4) {
            // ground materials share the first mask (they sum to one); painting one also clears rock / snow paint
            for (let q = 0; q < 4; q++) D.mask[k * 4 + q] += ((q === mi ? 255 : 0) - D.mask[k * 4 + q]) * a;
            D.mask2[k * 4] -= D.mask2[k * 4] * a; D.mask2[k * 4 + 1] -= D.mask2[k * 4 + 1] * a;
          } else {
            const q = mi - 4;
            D.mask2[k * 4 + q] += (255 - D.mask2[k * 4 + q]) * a; D.mask2[k * 4 + 1 - q] -= D.mask2[k * 4 + 1 - q] * a;
          }
          break;
        }
      }
    }
    // the GPU picks up the heights / paint now; shading data and the shore follow at the end of the stroke
    this.commit(false);
  }
  commit(final) {
    const D = this.world.D;
    D.textures.height.needsUpdate = true; D.textures.mask.needsUpdate = true; D.textures.mask2.needsUpdate = true;
    if (!final) return;
    D.refresh({ height: true, mask: true });
    this.world.flora?.refresh?.();
    this.world.props?.settle?.();
    clearTimeout(this._save);
    this._save = setTimeout(() => saveMap(D.map).then(() => this.onSaved?.()).catch((e) => console.warn('save map', e)), 600);
  }
}
