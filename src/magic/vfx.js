import * as THREE from 'three';
import { FX_LAYER } from '../render/post.js';
import { ATM_GLSL, atmUniforms } from '../world/atmosphere.js';

// The effects engine for magic (and anything else that wants it). Everything is drawn on FX_LAYER, after the
// clouds, in HDR: values above 1 bloom in the post pass.
//   particles  two pools of camera-facing quads simulated on the CPU: additive light (glows, sparks stretched
//              along their motion, shards) and alpha-blended matter (smoke, dust, the dark of the void)
//   bolts      jagged lightning (and straight beams) as glowing ribbons, re-forked every few frames
//   rings      shockwaves running out over the ground
//   orbs       energy spheres: a fresnel shell with a bright core and a churning noise (fireballs, wards, the void)
//   spikes     ice spikes bursting out of the ground and melting away
//   light      one point light for flashes (always in the scene: a light coming and going recompiles shaders)
//   waves      screen-space shockwaves (a ripple distorting the image, in the post pass)
const V3 = THREE.Vector3;
const rnd = (a, b) => a + Math.random() * (b - a);

const PART_VS = /* glsl */ `
attribute vec4 iPos;   // xyz, size
attribute vec4 iCol;   // rgb (HDR), alpha
attribute vec4 iVel;   // velocity xyz, kind (0 glow, 1 spark, 2 shard, 3 smoke, 4 ring)
attribute vec2 iRot;   // rotation, seed
varying vec2 vUv; varying vec4 vCol; varying float vKind; varying float vSeed; varying vec3 vW;
void main() {
  vUv = position.xy; vCol = iCol; vKind = iVel.w; vSeed = iRot.y;
  vec3 c = iPos.xyz;
  vec4 cv = viewMatrix * vec4(c, 1.0);
  vec2 q = position.xy * iPos.w;
  if (iVel.w > 0.5 && iVel.w < 1.5) {
    // a spark: stretched along its motion on screen
    vec3 vv = (viewMatrix * vec4(iVel.xyz, 0.0)).xyz;
    vec2 d = vv.xy; float l = length(d);
    vec2 dir = l > 1e-4 ? d / l : vec2(1.0, 0.0);
    vec2 side = vec2(-dir.y, dir.x);
    float stretch = 1.0 + clamp(l * 0.06, 0.0, 9.0);
    q = dir * position.x * iPos.w * stretch + side * position.y * iPos.w * 0.35;
  } else {
    float cs = cos(iRot.x), sn = sin(iRot.x);
    q = vec2(cs * q.x - sn * q.y, sn * q.x + cs * q.y);
  }
  cv.xy += q;
  vW = c;
  gl_Position = projectionMatrix * cv;
}`;
const PART_FS = /* glsl */ `
${ATM_GLSL}
varying vec2 vUv; varying vec4 vCol; varying float vKind; varying float vSeed; varying vec3 vW;
uniform float uAlphaPass;
float sqr(float x) { return x * x; }
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
void main() {
  float r = length(vUv);
  float a;
  if (vKind < 0.5) a = exp(-r * r * 5.0) + exp(-r * r * 40.0) * 1.5;                 // glow with a hot core
  else if (vKind < 1.5) a = exp(-r * r * 4.0) * (1.0 - smoothstep(0.7, 1.0, r));     // spark
  else if (vKind < 2.5) { vec2 p = abs(vUv); a = 1.0 - smoothstep(0.85, 1.0, p.x * 1.6 + p.y); a *= 0.6 + 0.6 * (1.0 - p.y); }   // shard (a diamond)
  else if (vKind < 3.5) {                                                             // smoke / dust: billowing, torn edges
    float n = vn(vUv * 2.3 + vSeed * 17.0) * 0.6 + vn(vUv * 5.1 - vSeed * 9.0) * 0.4;
    a = smoothstep(1.0, 0.25, r + (n - 0.5) * 0.7);
  } else { a = exp(-sqr((r - 0.8) / 0.12)); }                                   // a ring
  if (r > 1.0) discard;
  if (uAlphaPass > 0.5) {
    // matter is lit by the sky and the sun a little, and fades into the haze
    vec3 col = vCol.rgb * (0.55 + 0.45 * uSunColor * 0.3) ;
    gl_FragColor = vec4(applyAtmos(col, vW), a * vCol.a);
  } else gl_FragColor = vec4(vCol.rgb * a * vCol.a, 1.0);
}`;

class Particles {
  constructor(scene, cap, additive) {
    this.cap = cap; this.n = 0;
    this.P = new Float32Array(cap * 3); this.Vv = new Float32Array(cap * 3);
    this.life = new Float32Array(cap); this.age = new Float32Array(cap);
    this.s0 = new Float32Array(cap); this.s1 = new Float32Array(cap);
    this.c0 = new Float32Array(cap * 4); this.c1 = new Float32Array(cap * 4);
    this.drag = new Float32Array(cap); this.grav = new Float32Array(cap); this.kind = new Float32Array(cap);
    this.rot = new Float32Array(cap); this.spin = new Float32Array(cap); this.seed = new Float32Array(cap);
    this.pull = new Float32Array(cap * 4);      // attractor xyz, strength (the void's pull, a charge spiralling in)
    this.floor = new Uint8Array(cap);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.iPos = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.iCol = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.iVel = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.iRot = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.iPos); g.setAttribute('iCol', this.iCol); g.setAttribute('iVel', this.iVel); g.setAttribute('iRot', this.iRot);
    g.instanceCount = 0;
    this.geo = g;
    const m = new THREE.ShaderMaterial({
      uniforms: { ...atmUniforms(), uAlphaPass: { value: additive ? 0 : 1 } }, vertexShader: PART_VS, fragmentShader: PART_FS,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.layers.set(FX_LAYER);
    this.mesh.renderOrder = additive ? 31 : 30;
    scene.add(this.mesh);
  }
  // o: { p, v, life, size: [s0, s1], col: [r,g,b,a] start, col1 end, drag, grav, kind, spin, pull: [x,y,z,k], floor }
  emit(o) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    this.P.set([o.p.x, o.p.y, o.p.z], i * 3); this.Vv.set(o.v ? [o.v.x, o.v.y, o.v.z] : [0, 0, 0], i * 3);
    this.life[i] = o.life ?? 1; this.age[i] = 0;
    const sz = o.size ?? [0.3, 0.1]; this.s0[i] = sz[0]; this.s1[i] = sz[1];
    const c0 = o.col ?? [1, 1, 1, 1], c1 = o.col1 ?? [c0[0], c0[1], c0[2], 0];
    this.c0.set(c0, i * 4); this.c1.set(c1, i * 4);
    this.drag[i] = o.drag ?? 1; this.grav[i] = o.grav ?? 0; this.kind[i] = o.kind ?? 0;
    this.rot[i] = Math.random() * 6.283; this.spin[i] = o.spin ?? 0; this.seed[i] = Math.random();
    this.pull.set(o.pull ?? [0, 0, 0, 0], i * 4); this.floor[i] = o.floor ? 1 : 0;
  }
  update(dt, ground) {
    let j = 0;
    const { P, Vv } = this;
    for (let i = 0; i < this.n; i++) {
      const age = this.age[i] + dt;
      if (age >= this.life[i]) continue;
      // keep i at j (compact the pool as we go)
      if (i !== j) this.move(i, j);
      this.age[j] = age;
      const k3 = j * 3, dr = Math.exp(-dt * this.drag[j]);
      if (this.pull[j * 4 + 3]) {
        const px = this.pull[j * 4] - P[k3], py = this.pull[j * 4 + 1] - P[k3 + 1], pz = this.pull[j * 4 + 2] - P[k3 + 2], d = Math.hypot(px, py, pz) + 0.3, s = this.pull[j * 4 + 3] * dt / d;
        Vv[k3] += px * s; Vv[k3 + 1] += py * s; Vv[k3 + 2] += pz * s;
      }
      Vv[k3] *= dr; Vv[k3 + 1] = Vv[k3 + 1] * dr - 9.81 * this.grav[j] * dt; Vv[k3 + 2] *= dr;
      P[k3] += Vv[k3] * dt; P[k3 + 1] += Vv[k3 + 1] * dt; P[k3 + 2] += Vv[k3 + 2] * dt;
      if (this.floor[j] && ground) { const g = ground(P[k3], P[k3 + 2]) + 0.05; if (P[k3 + 1] < g) { P[k3 + 1] = g; Vv[k3 + 1] = Math.abs(Vv[k3 + 1]) * 0.25; Vv[k3] *= 0.6; Vv[k3 + 2] *= 0.6; } }
      this.rot[j] += this.spin[j] * dt;
      j++;
    }
    this.n = j;
    const ip = this.iPos.array, ic = this.iCol.array, iv = this.iVel.array, ir = this.iRot.array;
    for (let i = 0; i < this.n; i++) {
      const u = this.age[i] / this.life[i], e = u * u * (3 - 2 * u);
      ip[i * 4] = P[i * 3]; ip[i * 4 + 1] = P[i * 3 + 1]; ip[i * 4 + 2] = P[i * 3 + 2]; ip[i * 4 + 3] = this.s0[i] + (this.s1[i] - this.s0[i]) * e;
      for (let c = 0; c < 4; c++) ic[i * 4 + c] = this.c0[i * 4 + c] + (this.c1[i * 4 + c] - this.c0[i * 4 + c]) * (c === 3 ? u : e);
      iv[i * 4] = Vv[i * 3]; iv[i * 4 + 1] = Vv[i * 3 + 1]; iv[i * 4 + 2] = Vv[i * 3 + 2]; iv[i * 4 + 3] = this.kind[i];
      ir[i * 2] = this.rot[i]; ir[i * 2 + 1] = this.seed[i];
    }
    this.geo.instanceCount = this.n;
    for (const a of [this.iPos, this.iCol, this.iVel, this.iRot]) { a.clearUpdateRanges?.(); a.addUpdateRange?.(0, this.n * a.itemSize); a.needsUpdate = true; }
    this.mesh.visible = this.n > 0;
  }
  move(i, j) {
    for (const [a, w] of [[this.P, 3], [this.Vv, 3], [this.c0, 4], [this.c1, 4], [this.pull, 4]]) a.copyWithin(j * w, i * w, i * w + w);
    for (const a of [this.life, this.age, this.s0, this.s1, this.drag, this.grav, this.kind, this.rot, this.spin, this.seed, this.floor]) a[j] = a[i];
  }
}

// ---- lightning and beams: ribbons facing the camera, in one dynamic mesh
const BOLT_VS = /* glsl */ `attribute vec4 aCol; attribute float aV; varying vec4 vCol; varying float vV;
  void main(){ vCol = aCol; vV = aV; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const BOLT_FS = /* glsl */ `varying vec4 vCol; varying float vV;
  void main(){ float x = abs(vV); float a = exp(-x * x * 9.0) * 0.55 + exp(-x * x * 90.0) * 1.6; gl_FragColor = vec4(vCol.rgb * a * vCol.a, 1.0); }`;
class Bolts {
  constructor(scene, cap = 3000) {
    this.cap = cap; this.list = [];
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(cap * 4 * 3); this.col = new Float32Array(cap * 4 * 4); this.v = new Float32Array(cap * 4);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aV', new THREE.BufferAttribute(this.v, 1).setUsage(THREE.DynamicDrawUsage));
    const idx = new Uint32Array(cap * 6); for (let i = 0; i < cap; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.geo = g;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: BOLT_VS, fragmentShader: BOLT_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.layers.set(FX_LAYER); this.mesh.renderOrder = 32;
    scene.add(this.mesh);
  }
  // a: from, b: to; o: { col: [r,g,b], width, life, jag (0 = a straight beam), forks, flicker }
  add(a, b, o = {}) { const L = { a: a.clone(), b: b.clone(), t: 0, life: o.life ?? 0.25, col: o.col ?? [2, 2.4, 4], width: o.width ?? 0.35, jag: o.jag ?? 1, forks: o.forks ?? 3, flicker: o.flicker ?? 0.05, pts: null, ft: 0, fade: o.fade ?? true }; this.list.push(L); return L; }
  fork(a, b, jag, depth, out) {
    // midpoint displacement, with branches
    const pts = [a.clone(), b.clone()], len = a.distanceTo(b);
    let off = len * 0.16 * jag;
    for (let it = 0; it < 6 && jag > 0; it++) {
      for (let i = pts.length - 1; i > 0; i--) {
        const m = pts[i - 1].clone().lerp(pts[i], 0.5).add(new V3(rnd(-off, off), rnd(-off, off), rnd(-off, off)));
        pts.splice(i, 0, m);
      }
      off *= 0.55;
    }
    out.push({ pts, w: depth === 0 ? 1 : 0.45 });
    if (depth === 0) for (let k = 0; k < this.curForks; k++) {
      const i = Math.floor(rnd(0.2, 0.8) * pts.length), s = pts[i], dir = b.clone().sub(a).normalize();
      const e = s.clone().addScaledVector(dir, len * rnd(0.15, 0.35)).add(new V3(rnd(-1, 1), rnd(-1, 0.3), rnd(-1, 1)).multiplyScalar(len * 0.18));
      this.fork(s, e, jag, 1, out);
    }
  }
  update(dt, camPos) {
    let q = 0;
    const put = (p0, p1, w0, w1, c, a) => {
      if (q >= this.cap) return;
      const d = p1.clone().sub(p0), mid = p0.clone().lerp(p1, 0.5), v = camPos.clone().sub(mid);
      const side = new V3().crossVectors(d, v).normalize();
      const o = q * 4;
      const set = (k, p, s, w, vv) => { this.pos.set([p.x + side.x * s * w, p.y + side.y * s * w, p.z + side.z * s * w], (o + k) * 3); this.col.set([c[0], c[1], c[2], a], (o + k) * 4); this.v[o + k] = vv; };
      set(0, p0, -1, w0, -1); set(1, p1, -1, w1, -1); set(2, p1, 1, w1, 1); set(3, p0, 1, w0, 1);
      q++;
    };
    for (let i = this.list.length - 1; i >= 0; i--) {
      // (age after drawing: a beam re-laid every frame lives one frame, however long the frame)
      const L = this.list[i];
      if (L.t > L.life) { this.list.splice(i, 1); continue; }
      L.t += dt; L.ft -= dt;
      if (!L.pts || (L.jag > 0 && L.ft <= 0)) { L.ft = L.flicker; const out = []; this.curForks = L.forks; this.fork(L.a, L.b, L.jag, 0, out); L.pts = out; }
      const a = L.fade ? Math.pow(Math.max(0, 1 - L.t / L.life), 1.5) * (L.jag > 0 ? 0.7 + 0.6 * Math.random() : 1) : 1;
      for (const br of L.pts) for (let k = 0; k < br.pts.length - 1; k++) put(br.pts[k], br.pts[k + 1], L.width * br.w, L.width * br.w, L.col, a);
    }
    this.geo.setDrawRange(0, q * 6);
    for (const k of ['position', 'aCol', 'aV']) { const at = this.geo.attributes[k]; at.clearUpdateRanges?.(); at.addUpdateRange?.(0, q * 4 * at.itemSize); at.needsUpdate = true; }
    this.mesh.visible = q > 0;
  }
}

// ---- shock rings over the ground, energy orbs, ice spikes: small pools of meshes
const RING_FS = /* glsl */ `uniform vec3 uCol; uniform float uK; varying vec2 vUv;
  float sqr(float x) { return x * x; }
  float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p), an = atan(p.y, p.x);
    float edge = 0.9 + 0.06 * sin(an * 13.0 + uK * 20.0) + 0.04 * sin(an * 31.0 - uK * 9.0);
    float a = exp(-sqr((r - edge) / (0.05 + 0.1 * uK))) + exp(-sqr((r - edge * 0.8) / 0.03)) * 0.4;
    a *= (1.0 - uK) * (1.0 - uK);
    gl_FragColor = vec4(uCol * a, 1.0); }`;
const ORB_VS = /* glsl */ `varying vec3 vN; varying vec3 vV; varying vec3 vP;
  void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vP = position; vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`;
const ORB_FS = /* glsl */ `uniform vec3 uCol; uniform vec3 uCore; uniform float uT; uniform float uA; uniform float uHex; varying vec3 vN; varying vec3 vV; varying vec3 vP;
  float h31(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float vn3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
  void main(){
    float f = clamp(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0);
    vec3 p = normalize(vP);
    float n = vn3(p * 3.0 + vec3(0.0, uT * 1.7, uT * 0.9)) * 0.6 + vn3(p * 7.0 - vec3(uT * 2.3, 0.0, 0.0)) * 0.4;
    float rim = pow(f, 2.5);
    float core = pow(1.0 - f, 3.0);
    // a ward shows a lattice of hexes that flickers where the noise runs high
    float hex = 0.0;
    if (uHex > 0.5) { vec2 q = vec2(atan(p.z, p.x) * 6.0, p.y * 7.0); vec2 g = abs(fract(q) - 0.5); hex = smoothstep(0.42, 0.48, max(g.x, g.y)) * smoothstep(0.45, 0.8, n); }
    vec3 c = uCol * (rim * 1.6 + n * 0.35 + hex * 1.4) + uCore * core * (0.6 + 0.8 * n);
    gl_FragColor = vec4(c * uA, 1.0); }`;

export class VFX {
  constructor(scene, renderer) {
    this.scene = scene;
    this.glow = new Particles(scene, 6000, true);
    this.matter = new Particles(scene, 2500, false);
    this.bolts = new Bolts(scene);
    this.rings = []; this.orbs = []; this.spikes = [];
    const ringGeo = new THREE.PlaneGeometry(2, 2); ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(ringGeo, new THREE.ShaderMaterial({ uniforms: { uCol: { value: new THREE.Color() }, uK: { value: 0 } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: RING_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      m.visible = false; m.layers.set(FX_LAYER); m.frustumCulled = false; m.renderOrder = 29; scene.add(m);
      this.rings.push({ m, t: 1, life: 1, r: 1 });
    }
    const orbGeo = new THREE.IcosahedronGeometry(1, 4);
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(orbGeo, new THREE.ShaderMaterial({ uniforms: { uCol: { value: new THREE.Color() }, uCore: { value: new THREE.Color() }, uT: { value: 0 }, uA: { value: 1 }, uHex: { value: 0 } }, vertexShader: ORB_VS, fragmentShader: ORB_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.visible = false; m.layers.set(FX_LAYER); m.renderOrder = 33; scene.add(m);
      this.orbs.push({ m, busy: false });
    }
    // ice spikes: a faceted cone, pale and glassy, lit by the scene
    const spikeGeo = new THREE.ConeGeometry(0.5, 1, 6, 1); spikeGeo.translate(0, 0.5, 0);
    const spikeMat = new THREE.MeshStandardMaterial({ color: 0xbfe8ff, emissive: 0x3aa8ff, emissiveIntensity: 0.6, roughness: 0.15, metalness: 0, flatShading: true, transparent: true, opacity: 0.88 });
    this.spikeMesh = new THREE.InstancedMesh(spikeGeo, spikeMat, 160); this.spikeMesh.count = 0; this.spikeMesh.frustumCulled = false;
    this.spikeMesh.castShadow = true; scene.add(this.spikeMesh);
    this.light = new THREE.PointLight(0xffffff, 0, 40, 1.6); scene.add(this.light);
    this.flashT = 0; this.flashI = 0; this.flashCol = new THREE.Color();
    this.waves = [];
    this.shake = 0; this.time = 0;
  }
  // ---- emitters
  spark(o) { this.glow.emit({ kind: 1, ...o }); }
  glowP(o) { this.glow.emit({ kind: 0, ...o }); }
  shard(o) { this.glow.emit({ kind: 2, ...o }); }
  smoke(o) { this.matter.emit({ kind: 3, ...o }); }
  bolt(a, b, o) { return this.bolts.add(a, b, o); }
  ring(p, radius, col, life = 0.7) {
    const R = this.rings.find((r) => r.t >= r.life) || this.rings[0];
    R.t = 0; R.life = life; R.r = radius; R.m.position.copy(p); R.m.material.uniforms.uCol.value.setRGB(...col); R.m.visible = true;
  }
  orb(o) {
    const O = this.orbs.find((x) => !x.busy); if (!O) return null;
    O.busy = true; O.m.visible = true; O.m.scale.setScalar(o.r ?? 1); O.m.position.copy(o.p);
    const u = O.m.material.uniforms; u.uCol.value.setRGB(...o.col); u.uCore.value.setRGB(...(o.core ?? o.col)); u.uA.value = 1; u.uHex.value = o.hex ? 1 : 0;
    O.free = () => { O.busy = false; O.m.visible = false; };
    return O;
  }
  spikesAt(p, n, radius, height, ground) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * radius, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      const h = height * rnd(0.45, 1.1) * (1 - 0.5 * r / radius);
      const tilt = new V3(x - p.x, radius * 1.4, z - p.z).normalize();
      this.spikes.push({ x, y: ground(x, z) - 0.2, z, h, w: h * rnd(0.16, 0.26), tilt, t: 0, life: rnd(4.5, 6.5), grow: rnd(0.08, 0.22) });
    }
    if (this.spikes.length > 160) this.spikes.splice(0, this.spikes.length - 160);
  }
  flash(p, col, intensity, life = 0.35) { this.light.position.copy(p); this.flashCol.setRGB(...col); this.flashI = intensity; this.flashT = life; this.flashLife = life; }
  // a ripple across the screen from world point p
  wave(p, strength = 0.03, speed = 1.2) { this.waves.push({ p: p.clone(), t: 0, strength, speed }); if (this.waves.length > 4) this.waves.shift(); }
  quake(k) { this.shake = Math.max(this.shake, k); }

  update(dt, camera, ground, post) {
    this.time += dt;
    this.glow.update(dt, ground); this.matter.update(dt, ground);
    this.bolts.update(dt, camera.position);
    for (const R of this.rings) {
      if (R.t >= R.life) { R.m.visible = false; continue; }
      R.t += dt; const k = Math.min(1, R.t / R.life), e = 1 - Math.pow(1 - k, 3);
      R.m.scale.setScalar(R.r * (0.1 + 0.9 * e)); R.m.material.uniforms.uK.value = k;
    }
    for (const O of this.orbs) if (O.busy) O.m.material.uniforms.uT.value = this.time;
    // spikes: burst up, stand, melt down into the ground
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new V3(0, 1, 0);
    let n = 0;
    for (let i = this.spikes.length - 1; i >= 0; i--) {
      const s = this.spikes[i]; s.t += dt;
      if (s.t > s.life) { this.spikes.splice(i, 1); continue; }
      const g = Math.min(1, s.t / s.grow), out = 1 - Math.pow(1 - g, 3), melt = 1 - THREE.MathUtils.smoothstep(s.t, s.life - 1.2, s.life);
      q.setFromUnitVectors(up, s.tilt);
      M.compose(new V3(s.x, s.y - (1 - melt) * s.h * 0.6, s.z), q, new V3(s.w * melt, s.h * out, s.w * melt));
      this.spikeMesh.setMatrixAt(n++, M);
    }
    this.spikeMesh.count = n; this.spikeMesh.instanceMatrix.needsUpdate = true;
    // the flash
    if (this.flashT > 0) { this.flashT -= dt; const k = Math.max(0, this.flashT / this.flashLife); this.light.color.copy(this.flashCol); this.light.intensity = this.flashI * k * k; } else this.light.intensity = 0;
    // screen waves -> the post pass
    const W = post?.final.uniforms.uWaves?.value;
    if (W) {
      for (let i = 0; i < 4; i++) W[i].set(0, 0, 0, 0);
      let k = 0;
      for (let i = this.waves.length - 1; i >= 0; i--) {
        const w = this.waves[i]; w.t += dt;
        if (w.t > 1.1) { this.waves.splice(i, 1); continue; }
        const s = w.p.clone().project(camera);
        if (s.z > 1 || s.z < -1) continue;
        const dist = camera.position.distanceTo(w.p), fall = Math.min(1, 40 / Math.max(dist, 1));
        W[k++].set(s.x * 0.5 + 0.5, s.y * 0.5 + 0.5, w.t * w.speed * (0.6 + 0.4 * fall), w.strength * fall * Math.pow(1 - w.t / 1.1, 2));
        if (k >= 4) break;
      }
    }
    this.shake *= Math.exp(-dt * 6);
  }
}
export { rnd };
