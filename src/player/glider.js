import * as THREE from 'three';
import { atmUniforms } from '../world/atmosphere.js';

// The glider and the dash (the Wind rune; flight model in controller.js glide()).
// Wings: two cloth sails on a wooden spar, crimson like the hood, the rune's pale-blue lines glowing along them;
// they unfurl when you open them and fold when you land. The traveler lies forward under them, hands on the spar
// (hand IK), legs trailing, the body banking with the turns; streaks run off the wingtips at speed.
// The dash: a burst of wind, a ring and streaks where you left, the view kicks wider for a moment.
const V3 = THREE.Vector3;

function wingGeometry(span = 3.6, chord = 1.15) {
  // a kite: straight leading edge (the spar), a scalloped trailing edge, a little dihedral and camber
  const pos = [], idx = [];
  const N = 8;                                     // ribs per side
  for (let side = -1; side <= 1; side += 2) {
    const base = pos.length / 3;
    for (let i = 0; i <= N; i++) {
      const u = i / N, x = side * u * span / 2;
      const c = chord * (1 - 0.55 * u * u) * (i % 2 === 1 ? 0.9 : 1);     // tapering, ribs scallop the edge
      const dih = u * u * 0.22, camb = 0.07 * (1 - u);
      pos.push(x, dih, 0.05);                                         // on the spar
      pos.push(x, dih + camb, -c * 0.5);                              // the belly of the sail
      pos.push(x, dih - 0.02, -c);                                    // the trailing edge
    }
    for (let i = 0; i < N; i++) {
      const a = base + i * 3, b = a + 3;
      for (let r = 0; r < 2; r++) idx.push(a + r, b + r, a + r + 1, a + r + 1, b + r, b + r + 1);
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function runeLines(span = 3.6, chord = 1.15) {
  // glowing lines along the sail: one along each wing, two chevrons near the middle
  const pts = [];
  const seg = (a, b) => pts.push(...a, ...b);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) { const u0 = 0.08 + i * 0.14, u1 = u0 + 0.12; seg([s * u0 * span / 2, 0.08 * (1 - u0) + u0 * u0 * 0.22 + 0.012, -chord * 0.42], [s * u1 * span / 2, 0.08 * (1 - u1) + u1 * u1 * 0.22 + 0.012, -chord * 0.42 * (1 - 0.3 * u1)]); }
    seg([s * 0.12, 0.085, -0.15], [s * 0.42, 0.07, -0.62]); seg([s * 0.42, 0.07, -0.62], [s * 0.2, 0.075, -0.9]);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return g;
}

export class Glider {
  constructor(scene, hero, fx) {
    this.hero = hero; this.fx = fx;
    this.root = new THREE.Group(); this.root.visible = false; scene.add(this.root);
    const sail = new THREE.Mesh(wingGeometry(), new THREE.MeshStandardMaterial({ color: 0x9a3a2a, roughness: 0.85, side: THREE.DoubleSide, flatShading: true }));
    sail.castShadow = true;
    const lines = new THREE.LineSegments(runeLines(), new THREE.LineBasicMaterial({ color: new THREE.Color(0.62, 0.89, 1.0).multiplyScalar(2.2), transparent: true, opacity: 0.9 }));
    const spar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3.7, 6), new THREE.MeshStandardMaterial({ color: 0x5e4434, roughness: 0.7 }));
    spar.rotation.z = Math.PI / 2; spar.position.z = 0.04;
    this.wing = new THREE.Group(); this.wing.add(sail, lines, spar);       // (kept for reference, not shown: the cloak is the wing)
    this.linesMat = lines.material;
    this.k = 0;            // 0 folded .. 1 open
    this.trailT = 0;
    this._q = new THREE.Quaternion(); this._e = new THREE.Euler();
  }
  // returns a drive for the hero (or null) - main.js applies it when nothing else drives him
  update(dt, ctl, events) {
    const open = !!ctl.gliding;
    this.k += ((open ? 1 : 0) - this.k) * (1 - Math.exp(-dt * (open ? 9 : 12)));
    const k = this.k, H = this.hero;
    for (const e of events) if (e === 'dash') this.dashFx(ctl);
    H.cloakSpread = k;
    if (k < 0.01) { this.root.visible = false; if (this.ownIK) { H.handIK.L = H.handIK.R = null; this.ownIK = false; } return null; }
    this.root.visible = false;
    // where the wing rides: above the chest, along the flight path, banked
    const chest = new V3(); H.bone('chest').getWorldPosition(chest);
    this._e.set(-(ctl.glidePitch || 0) * 0.8 - 0.08, ctl.yaw, -(ctl.glideBank || 0), 'YXZ');
    this.root.quaternion.setFromEuler(this._e);
    const up = new V3(0, 1, 0).applyQuaternion(this.root.quaternion), fwd = new V3(0, 0, 1).applyQuaternion(this.root.quaternion);
    this.root.position.copy(chest).addScaledVector(up, 0.5).addScaledVector(fwd, 0.25);
    this.wing.scale.set(Math.max(0.02, k), 0.4 + 0.6 * k, 0.3 + 0.7 * k);
    this.linesMat.opacity = 0.35 + 0.55 * k + 0.1 * Math.sin(performance.now() * 0.006);
    // arms out wide, holding the cloak's corners (the cloak's side panels spread into wings: character.js springs)
    const right = new V3(1, 0, 0).applyQuaternion(this.root.quaternion);
    const sh = chest.clone().addScaledVector(up, 0.12).addScaledVector(fwd, -0.05);
    H.handIK.L = { p: sh.clone().addScaledVector(right, 0.72).addScaledVector(up, 0.08), w: k, poleLocal: [0.6, 0.6, -0.8] };
    H.handIK.R = { p: sh.clone().addScaledVector(right, -0.72).addScaledVector(up, 0.08), w: k, poleLocal: [-0.6, 0.6, -0.8] };
    this.ownIK = true;
    // streaks off the wingtips at speed
    const sp = ctl.glideV || 0;
    if (this.fx && open && sp > 9) {
      this.trailT -= dt;
      if (this.trailT <= 0) {
        this.trailT = 0.015;
        for (const s of [-1, 1]) {
          const tip = chest.clone().addScaledVector(right, s * 1.05 * k).addScaledVector(fwd, -0.25);
          const nk = 1 - 0.75 * atmUniforms().uNight.value;
          this.fx.glowP({ p: tip, v: fwd.clone().multiplyScalar(-2), life: 0.35, size: [0.05, 0.01], col: [0.8, 0.95, 1.2, 0.35 * nk], col1: [0.6, 0.8, 1.0, 0], drag: 1 });
        }
      }
    }
    // the pose: lying forward under the wing, banking with it, legs trailing, the hood into the wind
    const left = new V3(1, 0, 0).applyAxisAngle(new V3(0, 1, 0), ctl.yaw);      // the body's left (+x when facing +z)
    const ff = new V3(Math.sin(ctl.yaw), 0, Math.cos(ctl.yaw));
    const pitch = 1.15 - (ctl.glidePitch || 0) * 0.6;
    return {
      hips: new V3(0, 0.35 * k, 0),
      rot: [['hips', left, pitch * k], ['hips', ff, (ctl.glideBank || 0) * 0.8 * k],
        ['thigh.L', left, 0.12 * k], ['thigh.R', left, 0.28 * k], ['shin.L', left, 0.25 * k], ['shin.R', left, 0.45 * k],
        ['neck', left, -0.55 * k], ['head', left, -0.45 * k]],
    };
  }
  dashFx(ctl) {
    const fx = this.fx; if (!fx) return;
    const p = ctl.pos.clone(); p.y += 0.9;
    const d = ctl.dashDir || new V3(Math.sin(ctl.yaw), 0, Math.cos(ctl.yaw));
    fx.ring(p.clone().addScaledVector(d, -0.4), 1.4, [0.7, 0.9, 1.2], 0.35);
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2, r = 0.25 + Math.random() * 0.5;
      const side = new V3(Math.cos(a) * r, Math.sin(a) * r * 0.8 + 0.1, 0).applyAxisAngle(new V3(0, 1, 0), ctl.yaw);
      fx.glowP({ p: p.clone().add(side), v: d.clone().multiplyScalar(-6 - Math.random() * 6).add(side.multiplyScalar(2)), life: 0.35 + Math.random() * 0.25, size: [0.16, 0.02], col: [0.85, 0.95, 1.25, 0.7], col1: [0.5, 0.7, 1.0, 0], drag: 3 });
    }
  }
}
