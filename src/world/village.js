import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { patchMaterial } from './atmosphere.js';

// Villages from the house kit (blender/houses.py -> models/houses.glb + houses.json footprints): adobe
// houses, tower houses, cottages, market stalls, wells. Each stands on its plinth at the lowest point of its
// footprint (the plinth hides the slope) and is solid: the traveler is pushed out of its turned footprint.
export async function makeVillages(asset, scene, world) {
  const [gltf, foot] = await Promise.all([
    new GLTFLoader().loadAsync(asset('models/houses.glb')),
    fetch(asset('models/houses.json')).then((r) => r.json()),
  ]);
  const src = {}; for (const o of gltf.scene.children) src[o.name] = o;
  const done = new Set();
  gltf.scene.traverse((c) => {
    if (!c.isMesh) return; c.castShadow = true; c.receiveShadow = true;
    for (const m of [].concat(c.material)) if (m.isMeshStandardMaterial && !done.has(m)) { done.add(m); patchMaterial(m, world.D.textures.bake, world.D.half, { key: 'house', aoStrength: '0.0' }); }
  });
  const group = new THREE.Group(); scene.add(group);
  const placed = [];
  const place = (name, x, z, yaw = 0) => {
    const s = src[name]; if (!s) return;
    const o = s.clone(true), [hx, hz] = foot[name];
    // lowest ground under the footprint's corners and middle
    let g = world.groundHeight(x, z);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const lx = a * hx, lz = b * hz, c = Math.cos(yaw), sn = Math.sin(yaw);
      g = Math.min(g, world.groundHeight(x + lx * c + lz * sn, z - lx * sn + lz * c));
    }
    o.position.set(x, g, z); o.rotation.y = yaw; group.add(o);
    placed.push({ x, z, yaw, hx, hz, top: g + 12 });
  };
  // the village in the meadow: houses round a well, two stalls on the square
  const Z = world.meta.zones || {};
  const v = Z.village || [130, 190];
  const ring = [['House_Cottage', -16, -10, 0.2], ['House_Adobe', 0, -17, 0.0], ['House_Tower', 15, -12, -0.4], ['House_Cottage', 18, 6, -1.6],
    ['House_Adobe', 12, 19, Math.PI + 0.3], ['House_Cottage', -6, 20, Math.PI], ['House_Tower', -20, 10, 1.5], ['House_Adobe', -24, -2, 1.2]];
  for (const [n, dx, dz, yaw] of ring) place(n, v[0] + dx, v[1] + dz, yaw);
  place('Well', v[0], v[1], 0); place('Stall', v[0] + 5, v[1] - 5, 0.6); place('Stall', v[0] - 6, v[1] + 4, Math.PI + 0.3);
  // a desert outpost on the edge of the dunes: two adobe houses and a well
  const o = Z.outpost || [160, -170];
  place('House_Adobe', o[0], o[1], 0.4); place('House_Adobe', o[0] + 11, o[1] + 6, -0.9); place('House_Tower', o[0] - 4, o[1] + 12, 0.2); place('Well', o[0] + 4, o[1] + 4, 0);
  return {
    group, placed,
    // push a walker out of every footprint (a box turned with the house)
    collide(pos, r) {
      for (const p of placed) {
        if (pos.y > p.top) continue;
        const dx = pos.x - p.x, dz = pos.z - p.z, c = Math.cos(p.yaw), s = Math.sin(p.yaw);
        let lx = dx * c - dz * s, lz = dx * s + dz * c;
        const ex = p.hx + r - Math.abs(lx), ez = p.hz + r - Math.abs(lz);
        if (ex <= 0 || ez <= 0) continue;
        if (ex < ez) lx = Math.sign(lx || 1) * (p.hx + r); else lz = Math.sign(lz || 1) * (p.hz + r);
        pos.x = p.x + lx * c + lz * s; pos.z = p.z - lx * s + lz * c;
      }
    },
  };
}
