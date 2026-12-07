import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// The Veiled (docs/LORE.md): every person in Fairway hides their face - a colossus never forgets one. So people are
// figures in long robes (no legs to animate: they glide with a small bob and sway), hoods, wide hats or tall veils,
// and a painted wooden mask. They live in the settlements: wander between places, stop and look about, sit on a step,
// stand in twos; at night many carry a lantern. When you come close they turn to you and bow a little.
// Each figure is one merged mesh with vertex colours (cheap), built from a few shapes and a palette per settlement.
const V3 = THREE.Vector3;
const TINTS = [[1, 1, 1], [0.62, 0.78, 1.15], [1.08, 0.92, 0.62], [0.72, 1.0, 0.74], [1.1, 0.8, 0.9], [0.82, 0.82, 0.86], [0.95, 0.7, 0.55], [0.6, 0.9, 0.95]];
const PALETTES = {
  hearth: { robe: ['#7a2e24', '#2f4a63', '#5a5038', '#8a6a3a', '#3f5a3a', '#6b3a5a'], trim: ['#d6a446', '#e8dcc0', '#2a2420'], mask: ['#ece2cc', '#e8d9b0', '#c9b48a', '#2a2420', '#a8261c'] },
  shell: { robe: ['#2f5a5a', '#3f6a4a', '#5a7a6a', '#2a4a5a', '#7a8a6a'], trim: ['#d8cfa8', '#c79a4a', '#1f2a2a'], mask: ['#ece2cc', '#9ab8a8', '#2a3a3a', '#d8cfa8'] },
  dune: { robe: ['#c79a5a', '#a8724a', '#e0c890', '#8a5a3a', '#d8b878'], trim: ['#5a2a1a', '#e8dcc0', '#2a5a6a'], mask: ['#ece2cc', '#5a2a1a', '#d8b070', '#2a2420'] },
};
const col = (h) => new THREE.Color(h);
const paint = (g, c) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g.index ? g.toNonIndexed() : g; };

function figure(rnd, pal) {
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const robe = col(pick(pal.robe)), trim = col(pick(pal.trim)), mask = col(pick(pal.mask)), dark = col('#16110e');
  const tall = 0.92 + rnd() * 0.16, wide = 0.9 + rnd() * 0.25;
  const parts = [];
  // the robe: a bell from the shoulders to the ground, a band of trim at the hem
  const prof = [[0.36 * wide, 0], [0.33 * wide, 0.25], [0.27 * wide, 0.8], [0.22 * wide, 1.28], [0.17, 1.42], [0.09, 1.5]].map(([r, y]) => new THREE.Vector2(r, y * tall));
  parts.push(paint(new THREE.LatheGeometry(prof, 12), robe));
  const hem = new THREE.CylinderGeometry(0.365 * wide, 0.37 * wide, 0.08, 12, 1, true); hem.translate(0, 0.05, 0); parts.push(paint(hem, trim));
  // a shoulder cape
  const cape = new THREE.ConeGeometry(0.3 * wide, 0.42, 12, 1, true); cape.translate(0, 1.27 * tall, 0); parts.push(paint(cape, rnd() < 0.5 ? trim : robe.clone().multiplyScalar(0.7)));
  // sleeves hanging, hands hidden in them, folded in front for some
  const folded = rnd() < 0.4;
  for (const s of [-1, 1]) {
    const sl = new THREE.CylinderGeometry(0.07, 0.11, 0.62, 8); sl.translate(0, -0.31, 0);
    sl.rotateZ(s * (folded ? 0.9 : 0.12)); if (folded) sl.rotateY(s * 0.9);
    sl.translate(s * 0.2 * wide, 1.36 * tall, folded ? 0.06 : 0);
    parts.push(paint(sl, robe.clone().multiplyScalar(0.85)));
  }
  // the head: a hood, then a hat or veil
  const head = new THREE.SphereGeometry(0.13, 10, 8); head.scale(1, 1.15, 1); head.translate(0, 1.62 * tall, -0.01); parts.push(paint(head, dark));
  const hood = new THREE.SphereGeometry(0.165, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62); hood.scale(1, 1.2, 1.1); hood.translate(0, 1.6 * tall, -0.03); parts.push(paint(hood, robe.clone().multiplyScalar(0.8)));
  const hat = rnd();
  if (hat < 0.3) { const k = new THREE.ConeGeometry(0.42, 0.18, 14); k.translate(0, 1.86 * tall, 0); parts.push(paint(k, col('#c8a860'))); }          // wide straw hat
  else if (hat < 0.55) { const k = new THREE.ConeGeometry(0.13, 0.5, 10); k.translate(0, 2.0 * tall, -0.02); parts.push(paint(k, trim)); }            // tall pointed veil-hat
  else if (hat < 0.75) { const k = new THREE.CylinderGeometry(0.17, 0.2, 0.22, 12); k.translate(0, 1.84 * tall, -0.01); parts.push(paint(k, trim)); }  // a wrapped headcloth
  // the mask: a curved oval of painted wood, eye slits, sometimes a mark
  const mk = new THREE.SphereGeometry(0.135, 12, 8, -0.75, 1.5, 0.45, 1.6); mk.scale(1, 1.25, 0.65); mk.rotateY(Math.PI / 2); mk.translate(0, 1.6 * tall, 0.075);
  parts.push(paint(mk, mask));
  for (const s of [-1, 1]) { const e = new THREE.BoxGeometry(0.05, 0.012, 0.02); e.rotateZ(s * 0.25); e.translate(s * 0.045, 1.64 * tall, 0.155); parts.push(paint(e, dark)); }
  if (rnd() < 0.5) { const m = new THREE.BoxGeometry(0.018, 0.12, 0.012); m.translate(0, 1.55 * tall, 0.158); parts.push(paint(m, col(pick(['#a8261c', '#2a2420', '#d6a446'])))); }
  const g = mergeGeometries(parts.map((p) => { const q = p.clone(); q.deleteAttribute('uv'); if (!q.attributes.normal) q.computeVertexNormals(); return q; }));
  g.computeVertexNormals();
  return g;
}

export function makePeople(scene, world, opts = {}) {
  const GEN = ['villager_hat', 'villager_veil', 'villager_hood'].map((n) => world.gen?.[n]).filter(Boolean);
  let seed = 9173; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xffe0a0, emissive: 0xffa040, emissiveIntensity: 2.0 });
  const lampGeo = new THREE.SphereGeometry(0.07, 8, 6);
  const people = [];
  // homes: settlements and how many live there (homes on a moving thing carry its parent)
  const add = (home, n, pal, parent = null, radius = 22) => {
    for (let k = 0; k < n; k++) {
      // a generated figure (three kinds, a little taller or shorter) when they exist, else the built one
      let mesh;
      if (GEN.length) {
        const T = GEN[Math.floor(rnd() * GEN.length)];
        // each their own cloth: a mild tint over the painted colours (indigo, ochre, moss, rose, ash...), so a crowd
        // is not one colour
        const m = T.mat.clone(); m.onBeforeCompile = T.mat.onBeforeCompile; m.customProgramCacheKey = T.mat.customProgramCacheKey; m.color.setRGB(...TINTS[Math.floor(rnd() * TINTS.length)]);
        mesh = new THREE.Mesh(T.geo, m); mesh.scale.setScalar((1.72 + rnd() * 0.2) / T.H);
      }
      else mesh = new THREE.Mesh(figure(rnd, PALETTES[pal]), mat);
      mesh.castShadow = true;
      const lamp = rnd() < 0.55 ? new THREE.Mesh(lampGeo, lampMat) : null;
      if (lamp) { lamp.position.set(0.32, 1.02, 0.18); mesh.add(lamp); }
      (parent || scene).add(mesh);
      const p = { mesh, lamp, home: new V3(home[0], 0, home[1]), parent, radius, pos: new V3(home[0] + (rnd() - 0.5) * radius, 0, home[1] + (rnd() - 0.5) * radius), target: null, wait: rnd() * 6, yaw: rnd() * 6.28, speed: 0.7 + rnd() * 0.5, ph: rnd() * 10, mood: rnd() < 0.2 ? 'sit' : rnd() < 0.35 ? 'pair' : 'walk', bow: 0 };
      people.push(p);
    }
  };
  const Z = world.meta.zones || {};
  if (Z.village) add(Z.village, 18, 'hearth', null, 40);
  if (Z.spawn) add(Z.spawn, 5, 'hearth', null, 30);
  if (Z.outpost) add(Z.outpost, 6, 'hearth', null, 26);
  if (Z.berth) add(Z.berth, 3, 'hearth', null, 8);         // the shipwrights at the landing stage
  if (Z.dunes) add([Z.dunes[0] - 260, Z.dunes[1] + 120], 5, 'dune', null, 24);
  if (opts.ommoth) add([0, 6], 30, 'shell', opts.ommoth.root, 120);
  if (Z.hoarfast) add(Z.hoarfast, 6, 'hearth', null, 40);
  if (Z.mothcroft) add(Z.mothcroft, 6, 'hearth', null, 45);
  if (Z.dusk) add(Z.dusk, 8, 'dune', null, 30);
  if (Z.frostholm) add(Z.frostholm, 4, 'shell', null, 10);
  // the ground under a person (in their parent's frame for Ommoth)
  const ground = (p) => {
    if (p.parent) { const w = p.pos.clone().applyMatrix4(p.parent.matrixWorld); const y = opts.ommoth.heightAt(w.x, w.z); return y === null ? null : new V3(w.x, y, w.z).applyMatrix4(opts.ommoth.inv).y; }
    return world.groundHeight(p.pos.x, p.pos.z);
  };
  const blocked = (p, x, z) => {
    if (p.parent) return opts.ommoth.heightAt(...(() => { const w = new V3(x, 0, z).applyMatrix4(p.parent.matrixWorld); return [w.x, w.z]; })()) === null;
    const h = world.groundHeight(x, z); if (h < 0.6) return true;
    const q = new V3(x, h, z); world.town?.collide?.(q, 0.4); return Math.abs(q.x - x) + Math.abs(q.z - z) > 1e-3;
  };
  const _w = new V3();
  return {
    people,
    update(dt, player, night = 0) {
      const t = performance.now() * 0.001;
      for (const p of people) {
        // how near the traveler is (in world space)
        if (p.parent) _w.copy(p.pos).applyMatrix4(p.parent.matrixWorld); else _w.copy(p.pos);
        const dp = Math.hypot(_w.x - player.x, _w.z - player.z);
        if (dp > 260) { p.mesh.visible = false; continue; }
        p.mesh.visible = true;
        let moving = false;
        if (dp < 3.2) {
          // turn to you, bow a little
          const lp = p.parent ? player.clone().applyMatrix4(opts.ommoth.inv) : player;
          const want = Math.atan2(lp.x - p.pos.x, lp.z - p.pos.z);
          let d = want - p.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); p.yaw += d * Math.min(1, dt * 3);
          p.bow += (0.22 - p.bow) * Math.min(1, dt * 2.5);
          p.target = null; p.wait = Math.max(p.wait, 2);
        } else {
          p.bow += (0 - p.bow) * Math.min(1, dt * 2);
          if (p.mood === 'sit') { /* stays */ }
          else if (!p.target) {
            p.wait -= dt;
            if (p.wait <= 0) {
              for (let tries = 0; tries < 6; tries++) {
                const a = rnd() * 6.28, r = rnd() * p.radius;
                const x = p.home.x + Math.cos(a) * r, z = p.home.z + Math.sin(a) * r;
                if (!blocked(p, x, z)) { p.target = new V3(x, 0, z); break; }
              }
              p.wait = 2 + rnd() * 7;
            }
          } else {
            const dx = p.target.x - p.pos.x, dz = p.target.z - p.pos.z, d = Math.hypot(dx, dz);
            if (d < 0.4) p.target = null;
            else {
              const want = Math.atan2(dx, dz); let dy = want - p.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); p.yaw += dy * Math.min(1, dt * 2.2);
              const step = p.speed * dt * Math.max(0, Math.cos(dy));
              const nx = p.pos.x + Math.sin(p.yaw) * step, nz = p.pos.z + Math.cos(p.yaw) * step;
              if (blocked(p, nx, nz)) p.target = null; else { p.pos.x = nx; p.pos.z = nz; moving = true; }
            }
          }
        }
        const g = ground(p); if (g !== null) p.pos.y = g;
        // a glide: small bob and sway when walking, breathing when still; seated ones sink low
        p.ph += dt * (moving ? p.speed * 5.2 : 1.1);
        const bob = moving ? Math.abs(Math.sin(p.ph)) * 0.035 : Math.sin(p.ph) * 0.006;
        p.mesh.position.set(p.pos.x, p.pos.y + bob - (p.mood === 'sit' ? 0.22 : 0), p.pos.z);
        p.mesh.rotation.set(p.bow + (moving ? 0.05 : 0), p.yaw + (moving ? Math.sin(p.ph) * 0.06 : 0), moving ? Math.sin(p.ph) * 0.035 : 0, 'YXZ');
        if (p.lamp) { p.lamp.visible = night > 0.3; p.lamp.position.y = 1.02 + (moving ? Math.sin(p.ph * 2) * 0.03 : 0); }
      }
    },
    // nothing walks through them
    collide(pos, r) {
      for (const p of people) {
        if (!p.mesh.visible) continue;
        p.mesh.getWorldPosition(_w);
        const dx = pos.x - _w.x, dz = pos.z - _w.z, d = Math.hypot(dx, dz), m = 0.38 + r;
        if (d < m && d > 1e-4 && Math.abs(pos.y - _w.y) < 1.6) { pos.x = _w.x + dx / d * m; pos.z = _w.z + dz / d * m; }
      }
    },
  };
}
