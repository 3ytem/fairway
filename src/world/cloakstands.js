import * as THREE from 'three';

// Cloak stands in the test grounds: a wooden stand per cloak with a swatch of its cloth hanging from the
// crossbar. Walk up to one and press F to wear that cloak (the character swaps it; the choice is saved).
const LOOK = { capelet: [0x3b5a63, 0x3b5a63], cloak: [0x8a2a1e, 0xd6a446], mantle: [0xb78a42, 0x3a2a1a], none: [0x8a8070, 0x8a8070] };

export function makeCloakStands(scene, world, names) {
  const at = world.meta.zones?.cloaks; if (!at) return null;
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.8 });
  const group = new THREE.Group(); scene.add(group);
  const stands = names.map((name, i) => {
    const x = at[0] - (names.length - 1) * 1.6 + i * 3.2, z = at[1], y = world.groundHeight(x, z);
    const g = new THREE.Group(); g.position.set(x, y, z); group.add(g);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.9, 8), wood); post.position.y = 0.95; g.add(post);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.08, 10), wood); foot.position.y = 0.04; g.add(foot);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 8), wood); bar.rotation.z = Math.PI / 2; bar.position.y = 1.78; g.add(bar);
    // the cloth: a hanging swatch with a band at the hem, gently curved
    const [c, band] = LOOK[name] || LOOK.none;
    const len = name === 'cloak' ? 1.4 : name === 'mantle' ? 0.8 : name === 'capelet' ? 0.6 : 0.0;
    if (len > 0) {
      const geo = new THREE.PlaneGeometry(0.8, len, 8, 6); geo.translate(0, -len / 2, 0);
      const p = geo.attributes.position; for (let k = 0; k < p.count; k++) p.setZ(k, 0.05 * Math.sin((p.getX(k) / 0.8 + 0.5) * Math.PI * 3) * (-p.getY(k) / len));
      geo.computeVertexNormals();
      const cloth = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, side: THREE.DoubleSide })); cloth.position.y = 1.76; g.add(cloth);
      const bg = new THREE.PlaneGeometry(0.8, 0.08, 8, 1); bg.translate(0, -len + 0.06, 0.003);
      const bm = new THREE.Mesh(bg, new THREE.MeshStandardMaterial({ color: band, roughness: 0.7, side: THREE.DoubleSide })); bm.position.y = 1.76; g.add(bm);
    }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return { name, pos: new THREE.Vector3(x, y, z) };
  });
  return {
    group, stands,
    // the stand within reach, if any
    near(p) { let best = null, bd = 1.6; for (const s of stands) { const d = Math.hypot(s.pos.x - p.x, s.pos.z - p.z); if (d < bd) { bd = d; best = s; } } return best; },
    collide(pos, r) { for (const s of stands) { const dx = pos.x - s.pos.x, dz = pos.z - s.pos.z, d = Math.hypot(dx, dz), m = 0.3 + r; if (d < m && d > 1e-5) { pos.x = s.pos.x + dx / d * m; pos.z = s.pos.z + dz / d * m; } } },
  };
}
