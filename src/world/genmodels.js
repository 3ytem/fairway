import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { patchMaterial } from './atmosphere.js';

// Generated models (Triverse -> blender/gen_process.py -> models/gen/<name>.glb, listed in gen.json): flat painted
// face colours, standing on y = 0, front toward +z (Blender -y). loadGen() fetches the ones asked for that exist and
// returns { name: { geo, lods: [geo...], H, size, mat } }; missing ones are simply absent, so callers fall back.
let manifestP = null;
const MAT = {};
export function genMaterial(world, key = 'gen') {
  if (MAT[key]) return MAT[key];
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9, metalness: 0 });
  patchMaterial(m, world.D.textures.bake, world.D.half, { key: 'gen-' + key, aoStrength: '0.3' });
  return (MAT[key] = m);
}
export async function loadGen(asset, world, names) {
  manifestP = manifestP || fetch(asset('models/gen/gen.json')).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  const man = await manifestP, out = {};
  const loader = new GLTFLoader();
  await Promise.all(names.filter((n) => man[n]).map(async (n) => {
    try {
      const g = await loader.loadAsync(asset(`models/gen/${n}.glb`));
      const lods = [];
      for (let i = 0; i < 3; i++) { const o = g.scene.getObjectByName(`${n}_L${i}`); const m = o?.isMesh ? o : o?.getObjectByProperty('isMesh', true); if (m) lods.push(m.geometry); }
      if (!lods.length) { const m = g.scene.getObjectByProperty('isMesh', true); if (m) lods.push(m.geometry); }
      if (!lods.length) return;
      const s = man[n].size || [1, 1, man[n].height || 1];
      out[n] = { geo: lods[0], lods, H: man[n].height || s[2], size: s, mat: genMaterial(world) };
    } catch (e) { console.warn('gen model', n, e); }
  }));
  return out;
}
// one InstancedMesh for a list of placements [[x, y, z, yaw, scale], ...]
export function genInstances(T, list) {
  if (!T || !list.length) return null;
  const m = new THREE.InstancedMesh(T.geo, T.mat, list.length);
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  list.forEach(([x, y, z, yaw, s], i) => { Q.setFromAxisAngle(UP, yaw); P.set(x, y, z); S.setScalar(s); M4.compose(P, Q, S); m.setMatrixAt(i, M4); });
  m.castShadow = m.receiveShadow = true; m.computeBoundingSphere();
  return m;
}
