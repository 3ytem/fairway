import * as THREE from 'three';
import { loadWorldData } from './data.js';
import { makeTerrain } from './terrain.js';
import { makeOcean } from './ocean.js';
import { makeSky, atmUniforms } from './atmosphere.js';
import { seaHeight } from './waves.js';
import { polyDist } from './gen.js';
import { Interaction } from './interact.js';
import { OceanFFT } from './fft.js';
import { makeFlora } from './flora.js';
import { makeFar } from './far.js';
import { fallPath, makeFallMesh, makeMist, makeFreshWater } from './waterfall.js';
import { makeFloating } from './floating.js';

// The first region: the island, its sea and sky. Also answers the traveler's questions about the ground.
export class World {
  static async create(renderer, scene, asset, onProgress, reflectU, postU) {
    const w = new World();
    w.D = await loadWorldData(asset, onProgress);
    w.meta = w.D.meta; w.meta2 = w.D.meta2;
    w.interact = new Interaction(renderer);
    onProgress?.(0.7, 'Laying the sand');
    const wn = await new THREE.TextureLoader().loadAsync(asset('textures/water/waternormals.jpg'));
    wn.wrapS = wn.wrapT = THREE.RepeatWrapping; wn.anisotropy = 8;
    w.fft = new OceanFFT(renderer);
    w.fft.update(0);
    w.ocean = makeOcean(w.D, { ...w.interact.uniforms, ...reflectU }, wn, w.fft, postU);
    onProgress?.(0.85, 'Laying the sand');
    w.terrain = await makeTerrain(w.D, asset, { ...w.interact.uniforms, uFoam: { value: w.ocean.foamTex } });
    w.flora = makeFlora(w.D, w.interact.uniforms, w.quality ?? 1);
    onProgress?.(0.9, 'Raising the far mountains');
    w.far = makeFar(w.D);
    scene.add(w.far.mesh);
    // the island's waterfalls, their mist, the pool and the streams
    const foam = w.ocean.foamTex;
    const H = (x, z) => w.D.h(x, z);
    w.fallInfo = [];
    for (const f of w.meta.waterfalls) {
      const pts = fallPath(f.top, f.bottom[1], f.dir, f.name === 'bay' ? 3.2 : 2.6, H, 1.4);
      const fm = makeFallMesh(pts, f.width, f.width * 1.7, foam);
      const end = pts[pts.length - 1];
      const mist = makeMist([end.x, end.y, end.z], f.width * 1.5, 28);
      scene.add(fm.mesh, mist);
      (w.fx = w.fx || []).push(fm.mesh, mist);
      w.fallInfo.push({ name: f.name, end, pts });
    }
    const meadowEnd = w.fallInfo.find((f) => f.name === 'meadow')?.end;
    w.fresh = makeFreshWater(w.D, w.meta, { detail: w.ocean.detailTex, foam }, w.interact.uniforms, meadowEnd ? [meadowEnd.x, meadowEnd.z, 16] : [0, 0, 1], postU);
    // water renders in its own pass, after everything it can see through
    w.waterScene = new THREE.Scene();
    w.waterScene.add(w.ocean.group, w.fresh);
    w.noReflect = [w.ocean.group, w.flora.group, w.fresh, ...(w.fx || [])];
    // the giant fall off the eastern mesa, 900 m tall, melting into mist before it lands
    {
      const FH = (x, z) => w.far.height(x, z);
      let top = null;
      for (let x = 9200; x < 12000; x += 20) { const h = FH(x, -650); if (h > 1250) { top = [x - 10, h + 2, -650]; break; } }
      if (top) {
        const pts = fallPath(top, FH(top[0] - 300, -650) + 20, [-1, 0.05], 9, FH, 8);
        const fm = makeFallMesh(pts, 70, 160, foam, true);
        const end = pts[pts.length - 1];
        scene.add(fm.mesh, makeMist([end.x, end.y, end.z], 260, 30));
      }
    }
    // floating islands over the mainland
    if (w.meta2?.floaters?.length) {
      w.floating = makeFloating(w.meta2.floaters, foam, w.D.textures.bake, w.D.half);
      scene.add(w.floating.group);
      w.noReflect.push(...w.floating.fx, w.floating.vines);
    }
    w.sky = makeSky();
    scene.add(w.sky, w.terrain.group, w.flora.group);
    w.time = 0;
    w.waterfalls = w.fallInfo.map((f) => ({ pos: [f.end.x, f.end.y + 6, f.end.z], size: f.name === 'bay' ? 2.0 : 1.6 }));
    w.seaLevel = 0;
    w.waveScale = 1;
    return w;
  }

  update(dt, camPos, camDir, player, camera) {
    this.camera = camera;
    this.time += dt;
    const u = atmUniforms();
    u.uTime.value = this.time;
    this.fft.update(this.time);
    // exact wave heights where it matters: under the traveler and under the camera
    if (player && this.camera) {
      const pts = [[player.x, player.z], [this.camera.position.x, this.camera.position.z], [player.x + 1.5, player.z], [player.x, player.z + 1.5]];
      const hs = this.fft.probe(pts);
      this.probes = pts.map((p, i) => ({ x: p[0], z: p[1], h: hs[i] }));
    }
    if (player) this.flora.update(player);
  }

  // call after the camera has moved this frame, right before rendering
  syncCamera(camera) {
    camera.updateMatrixWorld();
    atmUniforms().uCamPos.value.copy(camera.position);
    this.terrain.update(camera.position);
    this.ocean.update(camera);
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
    let sea = sd > -60 ? seaHeight(x, z, this.time, h, sd, this._swell || (this._swell = (a, b, t) => this.swellAt(a, b, t))) : -Infinity;
    const rk = this.D.river(x, z);
    if (rk > 0) sea = rk > 0.85 ? -Infinity : sea * (1 - rk) - 0.6 * rk;   // same as riverSea() on the GPU
    return Math.max(sea, this.freshWater(x, z));
  }
  // FFT swell height: exact (GPU probe) near the probed points, otherwise the CPU approximation
  swellAt(x, z, t) {
    if (this.probes) for (const p of this.probes) if (Math.abs(p.x - x) < 0.35 && Math.abs(p.z - z) < 0.35) return p.h * this.waveScale;
    return this.fft.height(x, z, t) * this.waveScale;
  }
  setWaveScale(v) { this.waveScale = v; this.ocean.shared.uWaveScale.value = v; }
  isSea(x, z) { return this.D.h(x, z) < 0.2 && this.D.sd(x, z) > -20 && this.D.river(x, z) < 0.5; }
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
