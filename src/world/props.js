import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { patchMaterial } from './atmosphere.js';

// The shared props library (blender/props.py -> models/props.glb: barrels, kegs, crates, sacks, rope coils,
// buckets, chests) scattered about the world as separate models. Each one stands on the ground and pushes
// the traveler out of its footprint. The debug panel drops more of them, or clears them.
export async function makeProps(asset, scene, world) {
  const gltf = await new GLTFLoader().loadAsync(asset('models/props.glb'));
  const src = {};
  for (const o of gltf.scene.children) if (o.name.startsWith('Prop_')) src[o.name] = o;
  const done = new Set();
  gltf.scene.traverse((c) => {
    if (!c.isMesh) return; c.castShadow = true; c.receiveShadow = true;
    for (const m of [].concat(c.material)) if (m.isMeshStandardMaterial && !done.has(m)) { done.add(m); patchMaterial(m, world.D.textures.bake, world.D.half, { key: 'prop', aoStrength: '0.0' }); }
  });
  const group = new THREE.Group(); scene.add(group);
  const placed = [];
  const api = {
    names: Object.keys(src), group, placed,
    place(name, x, z, yaw = 0, s = 1) {
      const o = src[name]?.clone(true); if (!o) return null;
      o.scale.setScalar(s); o.rotation.y = yaw; o.position.set(x, world.groundHeight(x, z), z);
      group.add(o); o.updateMatrixWorld(true);
      const bb = new THREE.Box3().setFromObject(o);
      const p = { o, x, z, r: Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) * 0.42 + 0.04, top: bb.max.y };
      placed.push(p); return p;
    },
    // keep them sitting on the ground after the terrain is edited
    settle() { for (const p of placed) { p.o.position.y = world.groundHeight(p.x, p.z); p.o.updateMatrixWorld(true); p.top = new THREE.Box3().setFromObject(p.o).max.y; } },
    clear() { for (const p of placed) group.remove(p.o); placed.length = 0; },
    collide(pos, r) {
      for (const p of placed) {
        if (pos.y > p.top - 0.15) continue;
        const dx = pos.x - p.x, dz = pos.z - p.z, d = Math.hypot(dx, dz), m = p.r + r;
        if (d < m && d > 1e-5) { pos.x = p.x + dx / d * m; pos.z = p.z + dz / d * m; }
      }
    },
  };
  // the props yard: one of each in a row with labels' worth of room, then a few loose heaps
  const z0 = world.meta.zones?.props;
  if (z0) {
    api.names.forEach((n, i) => api.place(n, z0[0] - 16 + i * 3.6, z0[1] - 6, 0.4 * i, 1));
    let seed = 3; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let k = 0; k < 16; k++) {
      const n = api.names[Math.floor(rnd() * api.names.length)];
      api.place(n, z0[0] - 14 + rnd() * 28, z0[1] + 2 + rnd() * 12, rnd() * 6.28, 0.9 + rnd() * 0.2);
    }
  }
  return api;
}
