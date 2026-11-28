import * as THREE from 'three';
import { loadWorldData } from './data.js';
import { makeTerrain } from './terrain.js';
import { makeOcean } from './ocean.js';
import { makeSky, atmUniforms } from './atmosphere.js';
import { seaHeight } from './waves.js';
import { polyDist } from './gen.js';
import { Interaction } from './interact.js';

// The first region: the island, its sea and sky. Also answers the traveler's questions about the ground.
export class World {
  static async create(renderer, scene, asset, onProgress) {
    const w = new World();
    w.D = await loadWorldData(asset, onProgress);
    w.meta = w.D.meta;
    w.interact = new Interaction(renderer);
    onProgress?.(0.7, 'Laying the sand');
    w.ocean = makeOcean(w.D, w.interact.uniforms);
    onProgress?.(0.85, 'Laying the sand');
    w.terrain = await makeTerrain(w.D, asset, { ...w.interact.uniforms, uFoam: { value: w.ocean.foamTex } });
    w.sky = makeSky();
    scene.add(w.sky, w.terrain.group, w.ocean.group);
    w.time = 0;
    w.waterfalls = w.meta.waterfalls.map((f) => ({ pos: [(f.top[0] + f.bottom[0]) / 2, (f.top[1] + f.bottom[1]) / 2, (f.top[2] + f.bottom[2]) / 2], size: Math.min(2.5, (f.top[1] - f.bottom[1]) / 80) }));
    w.seaLevel = 0;
    return w;
  }

  update(dt, camPos) {
    this.time += dt;
    const u = atmUniforms();
    u.uTime.value = this.time;
    u.uCamPos.value.copy(camPos);
    this.terrain.update(camPos);
    this.ocean.update(camPos);
  }

  groundHeight(x, z) { return this.D.h(x, z); }
  groundNormal(x, z, out) {
    const e = 0.8, D = this.D;
    return out.set(D.h(x - e, z) - D.h(x + e, z), 2 * e, D.h(x, z - e) - D.h(x, z + e)).normalize();
  }
  // fresh water (pool + streams) surface, or -Infinity
  freshWater(x, z) {
    const p = this.meta.pool;
    if (Math.hypot(x - p.x, (z - p.z) * 1.1) < p.r) return p.level;
    for (const s of this.meta.streams) {
      const r = polyDist(s.pts, x, z);
      if (r.d < s.width * 0.5) { const a = s.surf[r.k], b = s.surf[Math.min(r.k + 1, s.surf.length - 1)]; return a + (b - a) * r.t; }
    }
    return -Infinity;
  }
  waterSurface(x, z) {
    const h = this.D.h(x, z), sd = this.D.sd(x, z);
    const sea = sd > -60 ? seaHeight(x, z, this.time, h, sd) : -Infinity;
    return Math.max(sea, this.freshWater(x, z));
  }
  isSea(x, z) { return this.D.h(x, z) < 0.2 && this.D.sd(x, z) > -20; }
  surfaceAt(x, z) {
    const D = this.D, h = D.h(x, z);
    const n = this.groundNormal(x, z, new THREE.Vector3());
    if (n.y < 0.78) return 'stone';
    const sand = D.m(x, z, 0), grass = D.m(x, z, 1), peb = D.m(x, z, 2);
    if (peb > 0.45) return 'gravel';
    if (sand > grass) return h < 1.4 ? 'wetsand' : 'sand';
    return grass > 0.3 ? 'grass' : 'stone';
  }
  around(x, z, c, r = 18) {
    let s = 0;
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; s += this.D.m(x + Math.cos(a) * r, z + Math.sin(a) * r, c); }
    return (s / 8) * 0.6 + this.D.m(x, z, c) * 0.4;
  }
  grassAround(x, z) { return this.around(x, z, 1); }
  forestAround(x, z) { return Math.min(1, this.around(x, z, 3, 25) * 1.6); }
  rockyShore(x, z) { return Math.min(1, this.around(x, z, 2, 30) * 1.5 + (this.D.h(x, z) > 6 ? 0.3 : 0)); }
  shadowAt(x, z) { return this.D.b(x, z, 1); }
}
