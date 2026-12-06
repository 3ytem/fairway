import * as THREE from 'three';
import { makeFloating } from './floating.js';
import { Explore } from './explore.js';
import { loadWorldData } from './data.js';
import { makeTerrain } from './terrain.js';
import { makeOcean } from './ocean.js';
import { makeSky, atmUniforms } from './atmosphere.js';
import { seaHeight } from './waves.js';
import { Interaction } from './interact.js';
import { OceanFFT } from './fft.js';
import { makeFlora } from './flora.js';
import { fallPath, makeFallMesh, makeMist, makeFreshWater } from './waterfall.js';

// The world: the land (the test ground, or the user's edited / imported map), its sea and sky. Also answers
// the traveler's questions about the ground.
// distance from (x, z) to a polyline: { d, k (segment), t (along it) }
function polyDist(pts, x, z) {
  let best = 1e9, bk = 0, bt = 0;
  for (let k = 0; k < pts.length - 1; k++) {
    const [ax, az] = pts[k], [bx, bz] = pts[k + 1];
    const abx = bx - ax, abz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * abx + (z - az) * abz) / (abx * abx + abz * abz + 1e-9)));
    const d = Math.hypot(x - (ax + abx * t), z - (az + abz * t));
    if (d < best) { best = d; bk = k; bt = t; }
  }
  return { d: best, k: bk, t: bt };
}

export class World {
  static async create(renderer, scene, asset, onProgress, reflectU, postU) {
    const w = new World();
    w.D = await loadWorldData(asset, onProgress);
    w.meta = w.D.meta; w.meta2 = w.D.meta2;
    w.explore = new Explore(w.meta);      // where the traveler has been (the map is clouded elsewhere)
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
    // the floating islands (the north-east region): walkable tops, craggy undersides, vines, waterfalls into the sky
    if (w.meta.floaters?.length) {
      w.floating = makeFloating(w.meta.floaters, foam, w.D.textures.bake, w.D.half);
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
    // (only near the sea: inland there are no waves to stand in, and the read-back costs)
    const nearSea = (x, z) => !this.D.sd || this.D.sd(x, z) > -60;
    if (player && this.camera && (nearSea(player.x, player.z) || nearSea(this.camera.position.x, this.camera.position.z))) {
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
  // the ground, with whatever a sandworm is heaving up right now (its ridge, the collars round its body)
  groundHeight(x, z) { return this.D.h(x, z) + (this.dynGround ? this.dynGround(x, z) : 0); }
  groundNormal(x, z, out) {
    const e = 0.8, D = this.D;
    const g = (a, b) => this.groundHeight(a, b);
    return out.set(g(x - e, z) - g(x + e, z), 2 * e, g(x, z - e) - g(x, z + e)).normalize();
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
  // rising warm air (m/s) over open sand and dry ground by day, in round columns about 300 m apart (the glider)
  thermal(x, z) {
    const day = 1 - (this.dayNight?.night ?? 0);
    if (day < 0.1) return 0;
    const C = 300, i = Math.floor(x / C), j = Math.floor(z / C);
    let best = 0;
    for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) {
      const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453, r = h - Math.floor(h);
      const cx = (a + 0.2 + 0.6 * r) * C, cz = (b + 0.2 + 0.6 * ((r * 7.3) % 1)) * C, rad = 40 + 50 * r;
      const d = Math.hypot(x - cx, z - cz); if (d < rad) best = Math.max(best, (1 - d / rad) * (1 - d / rad));
    }
    const sand = this.D.m(x, z, 0) || 0;
    return best * 3.6 * day * (0.35 + 0.65 * sand);
  }
}
