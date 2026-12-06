import * as THREE from 'three';

// Water and the traveler: cloth soaks dark and a little glossy where the water reached (all of it after a swim,
// up to the waterline when wading), and dries over a minute or so; while wet he drips; going into the water throws
// a splash and spray; swimming leaves a wake of ripples behind him.
export class Wetness {
  constructor(hero, world, scene) {
    this.hero = hero; this.world = world; this.wet = 0; this.line = 0; this.wasIn = false; this.dripT = 0; this.wakeT = 0;
    this.orig = new Map();
    // drops: a little pool of falling points
    const N = 160;
    this.drops = Array.from({ length: N }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0 }));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    this.pts = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xd8ecf4, size: 0.045, transparent: true, opacity: 0.85, depthWrite: false }));
    this.pts.frustumCulled = false; scene.add(this.pts);
    this.k = 0;
  }
  emit(p, v, life) { const d = this.drops[this.k++ % this.drops.length]; d.p.copy(p); d.v.copy(v); d.life = life; }
  update(dt, ctl) {
    const H = this.hero, W = this.world;
    const inWater = ctl.swimming || ctl.wadeDepth > 0.05;
    // how high the water reached on him (0 feet .. 1 over the head), and how soaked
    const reach = ctl.swimming ? 1 : Math.min(1, ctl.wadeDepth / 1.7);
    if (inWater) { this.line = Math.max(this.line, reach); this.wet = Math.min(1, this.wet + dt * 2); }
    else { this.wet = Math.max(0, this.wet - dt / 70); if (this.wet <= 0) this.line = 0; }
    // the cloth: darker and glossier while wet (in proportion to how far up the water came)
    const k = this.wet * (0.35 + 0.65 * this.line);
    for (const [name, mats] of Object.entries(H.matsByName || {})) {
      if (/Glass|Gem|Glow|Brass|Mask|Eye/.test(name)) continue;
      for (const m of mats) {
        let o = this.orig.get(m);
        if (!o) { o = { c: m.color.clone(), r: m.roughness, k: 0, set: null }; this.orig.set(m, o); }
        if (k === 0 && o.k === 0) continue;
        if (o.set && !m.color.equals(o.set)) o.c.copy(m.color).multiplyScalar(1 / Math.max(0.05, 1 - 0.42 * o.k));   // re-dyed while wet
        m.color.copy(o.c).multiplyScalar(1 - 0.42 * k); m.roughness = o.r * (1 - 0.45 * k);
        o.set = m.color.clone(); o.k = k;
      }
    }
    // going in: a splash, a ring of spray
    if (inWater && !this.wasIn && (ctl.swimming || Math.abs(ctl.vel.y) > 2 || ctl.speed > 3)) {
      W.interact?.splash(ctl.pos.x, ctl.pos.z, 1.2, 0.35);
      for (let i = 0; i < 40; i++) { const a = Math.random() * 6.28, s = 1.5 + Math.random() * 3; this.emit(new THREE.Vector3(ctl.pos.x, W.waterSurface?.(ctl.pos.x, ctl.pos.z) ?? 0, ctl.pos.z), new THREE.Vector3(Math.cos(a) * s * 0.4, 2 + Math.random() * 3.5, Math.sin(a) * s * 0.4), 0.9); }
    }
    this.wasIn = inWater;
    // dripping when out of the water and wet
    this.dripT -= dt;
    if (!inWater && this.wet > 0.05 && this.dripT <= 0) {
      this.dripT = 0.05 / this.wet;
      const a = Math.random() * 6.28, r = 0.15 + Math.random() * 0.2;
      this.emit(new THREE.Vector3(ctl.pos.x + Math.cos(a) * r, ctl.pos.y + 0.4 + Math.random() * 0.9 * this.line, ctl.pos.z + Math.sin(a) * r), new THREE.Vector3(0, -0.5, 0), 1.2);
    }
    // swimming: a wake
    this.wakeT -= dt;
    if (ctl.swimming && ctl.speed > 0.4 && this.wakeT <= 0) { this.wakeT = 0.18; const b = new THREE.Vector3(Math.sin(ctl.yaw), 0, Math.cos(ctl.yaw)); W.interact?.splash(ctl.pos.x - b.x * 0.8, ctl.pos.z - b.z * 0.8, 0.5, 0.05 + ctl.speed * 0.02); }
    // the drops fall
    const pa = this.pts.geometry.attributes.position;
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i];
      if (d.life > 0) { d.life -= dt; d.v.y -= 9.8 * dt; d.p.addScaledVector(d.v, dt); const ws = W.waterSurface?.(d.p.x, d.p.z) ?? -1e9, gh = W.groundHeight(d.p.x, d.p.z); if (d.p.y < Math.max(ws, gh)) d.life = 0; }
      pa.setXYZ(i, d.p.x, d.life > 0 ? d.p.y : -9999, d.p.z);
    }
    pa.needsUpdate = true;
  }
}
