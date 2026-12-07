import * as THREE from 'three';
import { patchMaterial } from './atmosphere.js';

// Ysolde, the Deep Whale (docs/LORE.md): the third colossus, a whale nearly four hundred metres long that swims a
// slow loop through the deep water far round the islands, a dark shape under the sea. Every couple of minutes it
// comes up to breathe: its back breaks the surface like a new island and the blowhole throws a column of spray.
// Swim too near its mouth while it is up and it takes you in one gulp.
// Inside it is a world: a ribbed cavern of glowing flesh with a shallow pool of seawater, the wrecks it has
// swallowed over the years, and the Swallowed, people who have made a camp on plank platforms with lanterns and
// a cookfire. The hearth there heals you. Climb to the blowhole (F) and the next breath blows you out to sea.
// The model is generated (models/gen/whale.glb); its swimming - the tail beat, the flukes, the flippers - is done in
// the vertex shader, so it needs no rig.
const L = 380;                       // length, metres
const DEEP = -70, SURF = -14;        // its centre when cruising and when up to breathe
export const STOMACH = { x: 0, y: 1400, z: 0, len: 140, wid: 56, hgt: 40 };

export function makeWhale(scene, world, opts = {}) {
  const T = world.gen?.whale; if (!T) return null;
  const root = new THREE.Group(); root.name = 'Whale'; scene.add(root);
  const time = { value: 0 }, beat = { value: 0 };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.75, metalness: 0 });
  patchMaterial(mat, world.D.textures.bake, world.D.half, { key: 'whale', noBake: true, aoStrength: '0.0', onShader: (sh) => {
    sh.uniforms.uWT = time; sh.uniforms.uBeat = beat;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWT, uBeat;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        // (model space: length along z, nose at +z ~ +0.5, tail at -0.5; up y; flippers out in x)
        float zz = position.z;
        float tailW = smoothstep(0.15, -0.5, zz);                      // the back half bends, the flukes most
        float ph = uWT * 0.9 - zz * 5.0;
        transformed.y += sin(ph) * 0.035 * tailW * tailW * (0.6 + 0.4 * uBeat);
        transformed.y += sin(uWT * 0.6 + abs(position.x) * 6.0) * 0.012 * smoothstep(0.16, 0.32, abs(position.x));   // the flippers
        transformed.x += sin(uWT * 0.45) * 0.004 * tailW;`);
  } });
  const body = new THREE.Mesh(T.geo, mat); body.castShadow = true; body.scale.setScalar(L);
  // (the processed model is nose toward +z already, standing on y = 0: centre it on its middle)
  T.geo.computeBoundingBox(); const bb = T.geo.boundingBox; body.position.set(0, -((bb.min.y + bb.max.y) / 2) * L, -((bb.min.z + bb.max.z) / 2) * L);
  root.add(body);
  // the spout: a column of spray from the blowhole when it breathes
  const spray = [];
  // ---- its route: a loop through deep water, well out from every shore
  const NR = 72, ring = [];
  for (let k = 0; k < NR; k++) {
    const a = (k / NR) * Math.PI * 2; let last = 0;
    for (let r = 0; r < 3800; r += 25) if (world.D.h(Math.cos(a) * r, Math.sin(a) * r) > -6) last = r;
    ring.push(Math.min(last + 500, 2300));
  }
  for (let it = 0; it < 4; it++) for (let k = 0; k < NR; k++) ring[k] = Math.max(ring[k], (ring[(k + NR - 1) % NR] + ring[k] * 2 + ring[(k + 1) % NR]) / 4);
  const rad = (a) => { const f = (((a / (Math.PI * 2)) % 1) + 1) % 1 * NR, k = Math.floor(f), u = f - k; return ring[k % NR] + (ring[(k + 1) % NR] - ring[k % NR]) * (u * u * (3 - 2 * u)); };
  const at = (a) => new THREE.Vector3(Math.cos(a) * rad(a), 0, Math.sin(a) * rad(a));
  let ang = 0.6, breathT = 40, upK = 0;
  const api = {
    root, name: 'Ysolde, the Deep Whale', inside: false, up: 0, paused: false,
    mouth: new THREE.Vector3(),
    update(dt, player, playerInWater) {
      time.value += dt;
      // breathing: every ~2 minutes it rises for ~25 s
      if (api.paused) dt = 0;
      breathT -= dt;
      const want = breathT < 0 && breathT > -25 ? 1 : 0;
      if (breathT < -25) breathT = 90 + Math.random() * 60;
      upK += (want - upK) * (1 - Math.exp(-dt * 0.35));
      api.up = upK;
      const speed = 11 - 6 * upK;
      ang += speed / Math.max(800, rad(ang)) * dt;
      const p = at(ang), ahead = at(ang + 0.01).sub(p);
      root.position.set(p.x, DEEP + (SURF - DEEP) * upK + Math.sin(time.value * 0.2) * 1.5, p.z);
      root.rotation.set(-0.04 * Math.sin(time.value * 0.3) - 0.05 * (want - upK), Math.atan2(ahead.x, ahead.z), 0, 'YXZ');
      beat.value = 1 - upK * 0.6;
      root.updateMatrixWorld(true);
      api.mouth.set(0, 0, L * 0.5).applyMatrix4(root.matrixWorld);
      // the spout, while it is up
      if (upK > 0.8 && opts.fx && Math.random() < dt * 2.2) {
        const bh = new THREE.Vector3(0, L * 0.09, L * 0.3).applyMatrix4(root.matrixWorld);
        for (let i = 0; i < 40; i++) opts.fx.smoke({ p: bh.clone(), v: new THREE.Vector3((Math.random() - 0.5) * 4, 18 + Math.random() * 14, (Math.random() - 0.5) * 4), life: 2.2 + Math.random(), size: [1.2, 6], col: [0.92, 0.96, 1.0, 0.55], col1: [0.9, 0.95, 1, 0], grav: 4, drag: 0.6 });
        opts.onBreath?.(bh);
      }
      // the gulp: in the water, in front of its mouth, while it is up
      if (!api.inside && playerInWater && upK > 0.6 && player.distanceTo(api.mouth) < 60) opts.onGulp?.();
    },
    // (debug) bring it up next to the traveler
    surfaceNear(p) { ang = Math.atan2(p.z, p.x) - 120 / Math.max(800, rad(Math.atan2(p.z, p.x))); breathT = 0; upK = 0.95; },
  };
  return api;
}

// ---- the stomach: a place of its own (built at STOMACH, the world hidden while you are in it)
export function makeStomach(scene, world, opts = {}) {
  const S = STOMACH, g = new THREE.Group(); g.name = 'Stomach'; g.visible = false; scene.add(g);
  const flesh = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0, side: THREE.DoubleSide, flatShading: true, emissive: 0x3a1220, emissiveIntensity: 1 });
  // the cavern: a long ellipsoid, ribs pressing inward every 9 m, glowing spots
  const seg = 64, rings = 72, pos = [], col = [], idx = [];
  for (let j = 0; j <= rings; j++) {
    const u = j / rings, z = (u - 0.5) * S.len, taper = Math.sin(Math.PI * (0.08 + 0.84 * u));
    const rib = 1 - 0.09 * Math.pow(Math.abs(Math.sin(z / 9 * Math.PI)), 6);
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const w = S.wid / 2 * taper * rib * (1 + 0.04 * Math.sin(a * 5 + z * 0.3)), h = S.hgt / 2 * taper * rib;
      const y = s > 0 ? s * h * 1.05 : s * 6;        // a flatter floor
      pos.push(c * w, y + 6, z);
      const spot = Math.max(0, Math.sin(a * 13 + z * 0.7) * Math.sin(z * 0.45 + a * 3)) ** 6;
      const ribC = 1 - rib;
      col.push(0.34 + 0.2 * ribC * 8 + 0.06 * spot, 0.09 + 0.04 * ribC * 6 + 0.5 * spot, 0.13 + 0.04 * ribC + 0.55 * spot);
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const a = j * seg + i, b = j * seg + (i + 1) % seg, c2 = (j + 1) * seg + i, d = (j + 1) * seg + (i + 1) % seg; idx.push(a, c2, b, b, c2, d); }
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); cg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); cg.setIndex(idx); cg.computeVertexNormals();
  { const nA = cg.attributes.normal; for (let i = 0; i < nA.count; i++) nA.setXYZ(i, -nA.getX(i), -nA.getY(i), -nA.getZ(i)); }   // lit from inside
  const cav = new THREE.Mesh(cg, flesh); g.add(cav);
  // the pool: shallow seawater over the floor, a faint teal glow in it
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(S.wid * 0.92, S.len * 0.86, 1, 1), new THREE.MeshStandardMaterial({ color: 0x1c4a52, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.72, emissive: 0x0b3a40, emissiveIntensity: 0.6 }));
  pool.rotation.x = -Math.PI / 2; pool.position.y = 0.35; g.add(pool);
  // the camp of the Swallowed: plank platforms in the middle, wrecks and cargo round them
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.9, flatShading: true });
  const plat = [];
  const deck = (x, z, w, d, y = 0.9) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, d), wood); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m); plat.push({ x, z, w, d, y: y + 0.15 }); for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, y, 6), wood); p.position.set(x + sx * (w / 2 - 0.3), y / 2, z + sz * (d / 2 - 0.3)); g.add(p); } };
  deck(0, 0, 14, 10); deck(-12, 10, 8, 7); deck(11, -11, 9, 7); deck(0, 24, 7, 6, 1.1); deck(-3, -26, 10, 6);
  // walkways between them
  deck(-6, 5, 4, 2.4); deck(6, -6, 2.4, 6); deck(0, 13, 2.4, 6); deck(-1.5, -16, 2.4, 10);
  // a wrecked boat hull on its side, broken crates, the cookfire, lanterns
  const hullG = new THREE.CylinderGeometry(3.2, 3.2, 16, 12, 1, true, 0, Math.PI); hullG.rotateZ(Math.PI / 2);
  const hull = new THREE.Mesh(hullG, new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.9, side: THREE.DoubleSide, flatShading: true })); hull.position.set(16, 1.6, 14); hull.rotation.set(0.4, 0.7, 0.3); g.add(hull);
  const ember = new THREE.MeshStandardMaterial({ color: 0xffb060, emissive: 0xff7a20, emissiveIntensity: 3 });
  const fire = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.1, 7), ember); fire.position.set(0, 1.6, 0); g.add(fire);
  const lampM = new THREE.MeshStandardMaterial({ color: 0xffe2a8, emissive: 0xffb060, emissiveIntensity: 2.5 });
  for (const [x, z, y] of [[-6, -3, 3.2], [6, 3, 3.2], [-12, 12, 3], [11, -9, 3], [0, 25, 3.4], [-3, -24, 3], [3, -14, 3]]) {
    const l = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), lampM); l.position.set(x, y, z); g.add(l);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, y, 5), wood); post.position.set(x, y / 2, z); g.add(post);
  }
  // tents of the Swallowed on the platforms (the generated tent when there is one)
  const TT = world.gen?.tent;
  if (TT) for (const [x, z, yaw] of [[-12, 10, 0.6], [11, -11, -2.2], [0, 24, 3.1], [-3, -26, 0.2]]) { const t = new THREE.Mesh(TT.geo, TT.mat); t.scale.setScalar(5 / Math.max(TT.size[0], TT.size[1])); t.position.set(x, 1.05, z); t.rotation.y = yaw; g.add(t); }
  const light = new THREE.PointLight(0xffb070, 0, 90, 1.2); light.position.set(0, 5, 0); g.add(light);
  // the way out: a ladder of ribs up the front wall to the blowhole
  const exit = new THREE.Vector3(0, 2, -S.len * 0.38);
  for (let k = 0; k < 9; k++) { const r = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.18, 6, 12, Math.PI), new THREE.MeshStandardMaterial({ color: 0xd8c9b0, roughness: 0.6 })); r.position.set(0, 1.5 + k * 2.2, exit.z - 2 - k * 0.6); r.rotation.y = Math.PI / 2; g.add(r); }
  const hole = new THREE.Mesh(new THREE.CircleGeometry(2.2, 18), new THREE.MeshBasicMaterial({ color: 0xbfe6ff, side: THREE.DoubleSide })); hole.position.set(0, 21, exit.z - 7); hole.rotation.x = Math.PI / 2.4; g.add(hole);
  g.position.set(S.x, S.y, S.z);
  const hearth = new THREE.Vector3(0, 0, 0);
  return {
    group: g, light, exit, hearth, pool,
    // the ground in here (local x, z): the decks, else the pool's floor; null outside the cavern
    floorAt(x, z) {
      const lx = x - S.x, lz = z - S.z;
      if ((lx / (S.wid * 0.47)) ** 2 + (lz / (S.len * 0.45)) ** 2 > 1) return null;
      for (const p of plat) if (Math.abs(lx - p.x) < p.w / 2 && Math.abs(lz - p.z) < p.d / 2) return S.y + p.y;
      return S.y - 0.25;
    },
    waterAt(x, z) { return S.y + 0.35; },
    contain(pos) {
      const lx = pos.x - S.x, lz = pos.z - S.z, e = (lx / (S.wid * 0.45)) ** 2 + (lz / (S.len * 0.44)) ** 2;
      if (e > 1) { const k = 1 / Math.sqrt(e); pos.x = S.x + lx * k; pos.z = S.z + lz * k; }
    },
    nearExit(p) { return p.distanceTo(new THREE.Vector3(S.x + exit.x, S.y + exit.y, S.z + exit.z)) < 4; },
    nearHearth(p) { return Math.hypot(p.x - S.x, p.z - S.z) < 4 && Math.abs(p.y - S.y) < 4; },
    update(dt, t) { fire.scale.y = 0.9 + 0.2 * Math.sin(t * 9) * Math.sin(t * 5.3); light.intensity = g.visible ? 40 + Math.sin(t * 7) * 4 : 0; },
  };
}
