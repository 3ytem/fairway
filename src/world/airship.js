import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { patchMaterial } from './atmosphere.js';

// The airship (blender/airship.py) cruising a slow loop around the island: propeller turning,
// gondola swaying under the envelope, lanterns swinging on their chains.
export async function makeAirship(url, scene, bakeTex, half) {
  const gltf = await new GLTFLoader().loadAsync(url);
  const root = gltf.scene;
  const find = (n) => { let o = null; root.traverse((c) => { if (!o && c.name === n) o = c; }); return o; };
  const prop = find('Propeller'), gondola = find('Gondola_Pivot');
  const lanterns = []; root.traverse((c) => { if (/^Lantern_[A-Za-z]+$/.test(c.name)) lanterns.push({ o: c, a: 0, v: 0 }); });
  root.traverse((c) => {
    if (c.isMesh) {
      c.castShadow = false; c.receiveShadow = false;
      const m = c.material;
      if (m && m.isMeshStandardMaterial) {
        if (/glass|window/i.test(m.name)) { m.emissiveIntensity = 2.2; m.toneMapped = false; }
        patchMaterial(m, bakeTex, half, { key: 'airship', aoStrength: '0.0' });
      }
    }
  });
  const ship = new THREE.Group(); ship.add(root);
  scene.add(ship);
  const st = { t: 0.15, R: 1350, cx: 0, cz: -150, alt: 145, speed: 7.5 };
  const prev = new THREE.Vector3();
  return {
    ship, st,
    update(dt) {
      st.t += (st.speed / (Math.PI * 2 * st.R)) * dt * Math.PI * 2 / (Math.PI * 2) * 1;
      const a = st.t;
      const x = st.cx + Math.cos(a) * st.R, z = st.cz + Math.sin(a) * st.R * 0.8;
      const y = st.alt + Math.sin(a * 3.1) * 12;
      prev.copy(ship.position);
      ship.position.set(x, y, z);
      // bow is +X in the model: face along the direction of travel, bank gently into the turn
      const dx = -Math.sin(a) * st.R, dz = Math.cos(a) * st.R * 0.8;
      ship.rotation.set(0, Math.atan2(-dz, dx), 0);
      root.rotation.x = Math.sin(a * 2.0) * 0.02 - 0.04;
      if (prop) prop.rotation.x += dt * 9;
      if (gondola) { gondola.rotation.x = Math.sin(st.t * 40) * 0.025; gondola.rotation.z = Math.sin(st.t * 31 + 1) * 0.015; }
      for (const L of lanterns) { L.v += (-L.a * 9 - L.v * 0.6) * dt + Math.sin(st.t * 60 + L.o.id) * dt * 0.3; L.a += L.v * dt; L.o.rotation.x = L.a; }
    },
  };
}
