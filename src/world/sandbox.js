import * as THREE from 'three';
import { makeSimplex, makeFbm } from './noise.js';

// TEMPORARY test ground used until the island is in: gentle dunes sloping into shallow water.
export class Sandbox {
  constructor(scene) {
    const n = makeSimplex(3), F = makeFbm(n);
    this.h = (x, z) => 1.2 * F.fbm(x * 0.02, z * 0.02, 4) + 0.35 * F.fbm(x * 0.08, z * 0.08, 3) - Math.max(0, z - 25) * 0.09 + 0.6;
    const g = new THREE.PlaneGeometry(400, 400, 200, 200); g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, this.h(p.getX(i), p.getZ(i)));
    g.computeVertexNormals();
    const ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xcdb48c, roughness: 0.95 }));
    ground.receiveShadow = true; scene.add(ground);
    const w = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x2c6472, roughness: 0.08, metalness: 0.0, transparent: true, opacity: 0.82 }));
    w.position.y = 0; scene.add(w);
    this.water = w;
  }
  groundHeight(x, z) { return this.h(x, z); }
  get seaLevel() { return 0; }
  isSea() { return true; }
  rockyShore() { return 0; }
  grassAround() { return 0; }
  forestAround() { return 0; }
  surfaceAt(x, z) { return this.h(x, z) < 0.6 ? 'wetsand' : 'sand'; }
  waterSurface() { return 0; }
  groundNormal(x, z, out) {
    const e = 0.5;
    const dx = this.h(x + e, z) - this.h(x - e, z), dz = this.h(x, z + e) - this.h(x, z - e);
    return out.set(-dx, 2 * e, -dz).normalize();
  }
}
