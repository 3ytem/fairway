import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { atmUniforms, ATM_GLSL, patchMaterial } from './atmosphere.js';
import { TERRAIN_SAMPLE_GLSL } from './waves.js';

// The sandworms of the wastes. A worm swims under the dunes; when something walks on its sand it comes,
// a mound rolling across the desert toward it, and then it breaches: the head bursts out in a storm of
// sand, rears up a hundred metres with its jaws thrown open, and arcs over, three hundred metres of
// ringed body pouring out of the ground after it, before it dives again.
//
// The head is a Blender model (blender/sandworm.py); the body is a ringed tube drawn on the GPU along the
// path the head has travelled (a 1 m-spaced trail in a data texture).
const SCALE = 1.3;                                   // the head model is built for an 11 m body
const BODY_L = 430, BODY_R = 11 * SCALE, TRAIL_N = 1024, HEAD_BACK = 12 * SCALE;   // body starts 12 m behind the jaw hinge
const RINGS = BODY_L, SIDES = 44;

const BODY_VS = /* glsl */ `
${TERRAIN_SAMPLE_GLSL}
uniform sampler2D uTrail; uniform float uHeadIdx; uniform float uHeadFrac; uniform vec3 uHead;
attribute float aS; attribute float aA;
varying vec3 vW; varying vec3 vN; varying float vS; varying float vA; varying float vUp; varying float vAbove;
vec3 trailP(float s) {
  float k = s - uHeadFrac;
  if (k < 0.0) return mix(uHead, texelFetch(uTrail, ivec2(int(mod(uHeadIdx, ${TRAIL_N}.0)), 0), 0).xyz, s / max(uHeadFrac, 1e-3));
  float i0 = floor(k), f = k - i0;
  vec3 a = texelFetch(uTrail, ivec2(int(mod(uHeadIdx - i0 + ${TRAIL_N}.0 * 4.0, ${TRAIL_N}.0)), 0), 0).xyz;
  vec3 b = texelFetch(uTrail, ivec2(int(mod(uHeadIdx - i0 - 1.0 + ${TRAIL_N}.0 * 4.0, ${TRAIL_N}.0)), 0), 0).xyz;
  return mix(a, b, f);
}
float radiusAt(float s) {
  float u = s / ${BODY_L.toFixed(1)};
  float r = ${BODY_R.toFixed(2)} * (1.0 - 0.78 * smoothstep(0.45, 1.0, u)) * (1.0 + 0.02 * sin(s * 0.11));
  float seg = 0.5 + 0.5 * cos(6.2831853 * s / 9.0);          // great segments
  float rib = pow(0.5 + 0.5 * cos(6.2831853 * s / 1.6), 3.0);  // deep concentric ridges, sharp crests
  return r * (1.0 + 0.05 * pow(seg, 0.35) + 0.035 * rib);
}
void main() {
  float s = aS + ${HEAD_BACK.toFixed(2)};
  vec3 c = trailP(s);
  vec3 t = normalize(trailP(max(s - 2.0, 0.0)) - trailP(s + 2.0));     // toward the head
  vec3 up = abs(t.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  vec3 b = normalize(cross(t, up)), n = cross(b, t);
  float r = radiusAt(aS);
  float dr = (radiusAt(aS + 0.25) - radiusAt(aS - 0.25)) / 0.5;
  vec3 radial = n * sin(aA) + b * cos(aA);
  vec3 p = c + radial * r;
  vW = p; vN = normalize(radial + t * dr); vS = aS; vA = aA; vUp = dot(radial, vec3(0.0, 1.0, 0.0));
  vAbove = p.y - terrainH(p.xz);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const BODY_FS = /* glsl */ `
${ATM_GLSL}
varying vec3 vW; varying vec3 vN; varying float vS; varying float vA; varying float vUp; varying float vAbove;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
void main() {
  if (vAbove < -1.5) discard;                      // under the sand
  vec3 N = normalize(vN);
  float seg = 0.5 + 0.5 * cos(6.2831853 * vS / 9.0), rib = 0.5 + 0.5 * cos(6.2831853 * vS / 1.5);
  float groove = pow(1.0 - seg, 8.0);              // deep fold between the great segments
  float ribG = pow(1.0 - rib, 4.0) * (1.0 - groove);
  float around = vA / 6.2831853 * 90.0 + floor(vS / 9.0) * 0.5;
  float plate = pow(abs(sin(3.14159 * fract(around))), 0.4);
  float n1 = vn(vec2(vS * 0.03, around * 0.05)), n2 = vn(vec2(vS * 0.4, around * 0.9)), n3 = vn(vec2(vS * 1.7, around * 3.1));
  vec3 base = mix(vec3(0.36, 0.21, 0.11), vec3(0.50, 0.32, 0.17), n1) * (0.85 + 0.22 * n2) * (0.92 + 0.12 * n3);
  base *= 1.0 - 0.55 * groove - 0.18 * ribG - 0.10 * (1.0 - plate);
  // sand caked along the back and wherever it has just come out of the ground; the belly darker
  float caked = smoothstep(0.4, 0.95, vUp) * 0.35 * smoothstep(0.3, 0.7, n2) + (1.0 - smoothstep(0.0, 9.0, vAbove)) * 0.75;
  base = mix(base, vec3(0.66, 0.47, 0.29) * (0.9 + 0.2 * n3), clamp(caked, 0.0, 0.85));
  base *= mix(0.55, 1.0, smoothstep(-0.8, 0.3, vUp));
  float ndl = max(dot(N, uSunDir), 0.0);
  vec3 V = normalize(uCamPos - vW);
  vec3 H = normalize(uSunDir + V);
  float spec = pow(max(dot(N, H), 0.0), 18.0) * 0.06 * (1.0 - groove) * (1.0 - caked);
  vec3 amb = skyColor(vec3(N.x, max(N.y, 0.0) * 0.8 + 0.2, N.z)) * 0.5 * (0.55 + 0.45 * N.y);
  vec3 col = base * (uSunColor * ndl * 0.33 + amb) + uSunColor * spec;
  gl_FragColor = vec4(applyAtmos(col, vW), 1.0);
}`;

// sand thrown up by the worm: big soft billboards that rise, spread and settle
const SAND_VS = /* glsl */ `
attribute vec4 iP; attribute vec4 iV;   // pos, age 0..1 | vel, size
varying vec2 vUv; varying float vA; varying vec3 vW;
void main() {
  float age = iP.w; float size = iV.w * (0.5 + age * 1.6);
  vec3 r = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), u = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 p = iP.xyz + (r * position.x + u * position.y) * size;
  vUv = position.xy; vA = age < 0.0 ? 0.0 : (1.0 - age) * smoothstep(0.0, 0.06, age); vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const SAND_FS = /* glsl */ `
${ATM_GLSL}
varying vec2 vUv; varying float vA; varying vec3 vW;
void main() {
  float d = length(vUv);
  float a = (1.0 - smoothstep(0.15, 1.0, d)) * vA * 0.55; if (a < 0.004) discard;
  vec3 c = vec3(0.72, 0.52, 0.32) * (uSunColor * 0.28 + skyColor(vec3(0.0, 1.0, 0.0)) * 0.75);
  gl_FragColor = vec4(applyAtmos(c, vW) * a, a);
}`;

export async function makeWorms(asset, scene, world, audio) {
  const grounds = world.meta2?.wormGrounds || [];
  if (!grounds.length) return null;
  const gltf = await new GLTFLoader().loadAsync(asset('models/sandworm_head.glb'));
  const head = gltf.scene.getObjectByName('Worm_Head');
  const jawU = gltf.scene.getObjectByName('Worm_Jaw_Upper'), jawL = gltf.scene.getObjectByName('Worm_Jaw_Lower');
  gltf.scene.traverse((c) => {
    if (!c.isMesh) return;
    c.frustumCulled = false; c.castShadow = true;
    const m = c.material;
    if (m.isMeshStandardMaterial && !m.userData.fw) {
      m.userData.fw = true; m.side = THREE.DoubleSide;
      if (/throat|flesh|gum/i.test(m.name)) { m.roughness = 0.85; m.envMapIntensity = 0.15; }
      patchMaterial(m, world.D.textures.bake, world.D.half, { key: 'worm', aoStrength: '0.0', noBake: true });
    }
  });
  const headRoot = new THREE.Group(); headRoot.add(gltf.scene); gltf.scene.scale.setScalar(SCALE); scene.add(headRoot);
  // head model is +X forward, +Y up (glTF from Blender +X forward, +Z up)

  // ---- body
  const pos = [], aS = [], aA = [], idx = [];
  for (let i = 0; i <= RINGS; i++) for (let j = 0; j <= SIDES; j++) { pos.push(0, 0, 0); aS.push(i * (BODY_L / RINGS)); aA.push((j / SIDES) * Math.PI * 2); }
  for (let i = 0; i < RINGS; i++) for (let j = 0; j < SIDES; j++) { const a = i * (SIDES + 1) + j, b = a + 1, c = a + SIDES + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bg.setAttribute('aS', new THREE.Float32BufferAttribute(aS, 1)); bg.setAttribute('aA', new THREE.Float32BufferAttribute(aA, 1));
  bg.setIndex(idx);
  const trailData = new Float32Array(TRAIL_N * 4);
  const trailTex = new THREE.DataTexture(trailData, TRAIL_N, 1, THREE.RGBAFormat, THREE.FloatType);
  trailTex.minFilter = trailTex.magFilter = THREE.NearestFilter; trailTex.needsUpdate = true;
  const bu = { ...atmUniforms(), ...world.D.uniforms, uTrail: { value: trailTex }, uHeadIdx: { value: 0 }, uHeadFrac: { value: 0 }, uHead: { value: new THREE.Vector3() } };
  const body = new THREE.Mesh(bg, new THREE.ShaderMaterial({ uniforms: bu, vertexShader: BODY_VS, fragmentShader: BODY_FS }));
  body.frustumCulled = false; scene.add(body);

  // ---- sand
  const SN = 1400;
  const sg = new THREE.InstancedBufferGeometry(); const quad = new THREE.PlaneGeometry(2, 2);
  sg.index = quad.index; sg.setAttribute('position', quad.getAttribute('position'));
  const sP = new Float32Array(SN * 4), sV = new Float32Array(SN * 4);
  for (let i = 0; i < SN; i++) sP[i * 4 + 3] = -1;
  const sPA = new THREE.InstancedBufferAttribute(sP, 4), sVA = new THREE.InstancedBufferAttribute(sV, 4);
  sPA.setUsage(THREE.DynamicDrawUsage); sVA.setUsage(THREE.DynamicDrawUsage);
  sg.setAttribute('iP', sPA); sg.setAttribute('iV', sVA); sg.instanceCount = SN;
  const sand = new THREE.Mesh(sg, new THREE.ShaderMaterial({ uniforms: atmUniforms(), vertexShader: SAND_VS, fragmentShader: SAND_FS, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
  sand.frustumCulled = false; sand.renderOrder = 28; scene.add(sand);
  let sI = 0; const sLife = new Float32Array(SN);
  const emit = (x, y, z, vx, vy, vz, size, life) => { const i = sI; sI = (sI + 1) % SN; sP.set([x, y, z, 0], i * 4); sV.set([vx, vy, vz, size], i * 4); sLife[i] = life; };

  // ---- state
  const G = (x, z) => world.groundHeight(x, z);
  const W = {
    home: grounds[0], pos: new THREE.Vector3(), dir: new THREE.Vector3(1, 0, 0), speed: 16,
    mode: 'cruise', depth: 34, breach: null, cool: 12, t: 0, jaw: 0, roared: false,
    trailIdx: 0, lastStored: new THREE.Vector3(), heading: Math.random() * 6.28, mound: new THREE.Vector4(0, 0, 0, 1),
    shake: 0, rumble: 0, swallowed: false, hunting: false, near: 9999,
  };
  const resetAt = (x, z) => {
    W.pos.set(x, G(x, z) - 40, z); W.lastStored.copy(W.pos);
    for (let k = 0; k < TRAIL_N; k++) { trailData.set([x - k * W.dir.x, W.pos.y - 5, z - k * W.dir.z, 1], k * 4); }
    W.trailIdx = 0; trailTex.needsUpdate = true;
  };
  resetAt(grounds[0][0], grounds[0][1]);
  // a breach: rise out of the sand a little way off, rear up and loom over the traveler with the jaws thrown
  // open, then arc over and dive - past them, or (direct) down onto them
  const planBreach = (px, pz, direct) => {
    const from = Math.atan2(W.pos.z - pz, W.pos.x - px);
    const dist = direct ? 34 : 46, side = direct ? 0 : (Math.random() < 0.5 ? -1 : 1) * 26;
    const E = new THREE.Vector3(px + Math.cos(from) * dist + Math.cos(from + Math.PI / 2) * side, 0, pz + Math.sin(from) * dist + Math.sin(from + Math.PI / 2) * side);
    E.y = G(E.x, E.z);
    const toP = new THREE.Vector3(px - E.x, 0, pz - E.z).normalize();
    const L = E.clone().addScaledVector(toP, 12); L.y = E.y + 52 + Math.random() * 10;
    const target = direct ? new THREE.Vector3(px, G(px, pz), pz) : new THREE.Vector3(px, G(px, pz), pz).addScaledVector(new THREE.Vector3(-toP.z, 0, toP.x), side * 0.8);
    const D = target.clone().addScaledVector(toP, 70); D.y = G(D.x, D.z) - 45;
    W.pos.set(E.x - toP.x * 18, E.y - 28, E.z - toP.z * 18);
    W.breach = { t: 0, E, L, D, target, toP, direct, rise: 2.4, loom: 2.0, dive: 2.8 };
    W.mode = 'breach'; W.roared = false; W.burst = false; W.heading = Math.atan2(toP.z, toP.x);
  };
  const bez = (a, b, c, t) => a.clone().multiplyScalar((1 - t) * (1 - t)).addScaledVector(b, 2 * t * (1 - t)).addScaledVector(c, t * t);
  const store = (p) => { W.trailIdx = (W.trailIdx + 1) % TRAIL_N; trailData.set([p.x, p.y, p.z, 1], W.trailIdx * 4); };

  const api = {
    W, body, head: headRoot, sand,
    get mound() { return W.mound; },
    paused: false,
    // debug: bring the worm to the ground near (x, z), or make it breach past / straight at the traveler now
    summon(x, z) { resetAt(x + 90, z); W.mode = 'cruise'; W.cool = 0; },
    breachAt(px, pz, direct = false) { const a = Math.random() * Math.PI * 2; W.pos.set(px + Math.cos(a) * 120, G(px, pz) - 30, pz + Math.sin(a) * 120); planBreach(px, pz, direct); },
    update(dt, player, playerOnFoot) {
      if (this.paused) return;
      W.t += dt; W.cool -= dt;
      const px = player.x, pz = player.z;
      // which worm ground is closest to the traveler: the worm lives there
      let best = grounds[0], bd = 1e18;
      for (const g of grounds) { const d = (g[0] - px) ** 2 + (g[1] - pz) ** 2; if (d < bd) { bd = d; best = g; } }
      const inWastes = world.D.m(px, pz, 0) > 0.5 && Math.hypot(best[0] - px, best[1] - pz) < 400;   // on the sand of its ground
      if (best !== W.home && W.mode === 'cruise' && Math.hypot(W.pos.x - px, W.pos.z - pz) > 1800) { W.home = best; resetAt(best[0] + 120, best[1]); }
      const dP = Math.hypot(W.pos.x - px, W.pos.z - pz); W.near = dP;
      W.hunting = inWastes && playerOnFoot && dP < 900;
      if (W.mode === 'cruise') {
        // steer: toward the traveler when hunting, otherwise wander round the home ground
        let want;
        if (W.hunting) want = Math.atan2(pz - W.pos.z, px - W.pos.x) + 0.25 * Math.sin(W.t * 0.3);
        else { const hx = W.home[0] - W.pos.x, hz = W.home[1] - W.pos.z; want = Math.hypot(hx, hz) > 700 ? Math.atan2(hz, hx) : W.heading + Math.sin(W.t * 0.07) * 1.2; }
        let d = want - W.heading; d = Math.atan2(Math.sin(d), Math.cos(d)); W.heading += THREE.MathUtils.clamp(d, -0.35 * dt, 0.35 * dt);
        W.speed += ((W.hunting ? 24 : 14) - W.speed) * Math.min(1, dt * 0.5);
        W.depth += ((W.hunting ? 16 : 38) - W.depth) * Math.min(1, dt * 0.3);
        W.pos.x += Math.cos(W.heading) * W.speed * dt; W.pos.z += Math.sin(W.heading) * W.speed * dt;
        W.pos.y += (G(W.pos.x, W.pos.z) - W.depth - W.pos.y) * Math.min(1, dt * 1.5);
        // close enough: breach, passing by the traveler (or straight through them if they stand still in its path)
        if (W.hunting && W.cool <= 0 && dP < 170) {
          planBreach(px, pz, Math.random() < 0.25);
        }
      } else if (W.mode === 'breach') {
        const B = W.breach; B.t += dt;
        const r1 = B.rise, r2 = r1 + B.loom, r3 = r2 + B.dive;
        if (B.t < r1) {
          // up out of the sand, steeply, leaning toward the traveler
          const k = THREE.MathUtils.smootherstep(B.t / r1, 0, 1);
          const start = B.E.clone().addScaledVector(B.toP, -18); start.y = B.E.y - 28;
          W.pos.copy(bez(start, B.E.clone().add(new THREE.Vector3(0, 30, 0)), B.L, k));
        } else if (B.t < r2) {
          // looming: it hangs over them, swaying, drifting a little closer
          const k = (B.t - r1) / B.loom, sw = Math.sin(B.t * 1.7);
          W.pos.copy(B.L).addScaledVector(B.toP, 5 * k).add(new THREE.Vector3(-B.toP.z * sw * 2.5, Math.sin(B.t * 2.3) * 1.2 - 3 * k, B.toP.x * sw * 2.5));
        } else {
          // the strike: over and down, through where they stand (or beside them), on into the sand
          const k = THREE.MathUtils.smoothstep((B.t - r2) / B.dive, 0, 1);
          const L2 = B.L.clone().addScaledVector(B.toP, 5); L2.y -= 3;
          const mid = B.target.clone().add(new THREE.Vector3(0, 26, 0));
          W.pos.copy(k < 0.55 ? bez(L2, L2.clone().addScaledVector(B.toP, 12).add(new THREE.Vector3(0, 6, 0)), mid, k / 0.55) : bez(mid, B.target.clone().addScaledVector(B.toP, 8), B.D, (k - 0.55) / 0.45));
        }
        B.u = Math.min(1, B.t / r3);
        if (!W.burst && W.pos.y > G(W.pos.x, W.pos.z) - 4) { W.burst = true; audio?.shot('sand_burst', { vol: Math.max(0.15, 1 - dP / 900), pan: 0 }); }
        if (!W.roared && B.t > r1 - 0.3) { W.roared = true; audio?.shot('worm_roar', { vol: Math.max(0.4, 1.3 - dP / 1200), rate: 0.9 + Math.random() * 0.1 }); }
        if (B.t >= r3) { W.mode = 'cruise'; W.cool = 22 + Math.random() * 25; W.depth = 40; }
      }
      // jaws open wide as it rears, snap shut as it turns over
      const Bq = W.breach, jt = W.mode === 'breach' && Bq.t !== undefined ? (Bq.t > Bq.rise * 0.55 && Bq.t < Bq.rise + Bq.loom + Bq.dive * 0.45 ? 1 : 0) : 0;
      W.jaw += (jt - W.jaw) * Math.min(1, dt * (jt ? 1.4 : 4.0));
      // ---- trail: store a point every metre travelled
      let dd = W.pos.distanceTo(W.lastStored);
      while (dd >= 1) {
        const p = W.lastStored.clone().lerp(W.pos, 1 / dd);
        store(p); W.lastStored.copy(p); dd = W.pos.distanceTo(W.lastStored);
      }
      trailTex.needsUpdate = true;
      bu.uHeadIdx.value = W.trailIdx; bu.uHeadFrac.value = dd; bu.uHead.value.copy(W.pos);
      // ---- head: at the front of the trail, facing along it
      const back = trailAt(6), fwd = W.pos.clone().sub(back).normalize();
      if (W.mode === 'breach' && W.breach.t !== undefined) {
        const B = W.breach, look = new THREE.Vector3(player.x, G(player.x, player.z) + 1.5, player.z).sub(W.pos).normalize();
        const w = THREE.MathUtils.smoothstep(B.t, B.rise * 0.6, B.rise) * (1 - THREE.MathUtils.smoothstep(B.t, B.rise + B.loom, B.rise + B.loom + 0.6)) * 0.75;
        fwd.lerp(look, w).normalize();
      }
      headRoot.position.copy(W.pos);
      const upv = Math.abs(fwd.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
      const zx = new THREE.Vector3().crossVectors(fwd, upv).normalize(), yx = new THREE.Vector3().crossVectors(zx, fwd);
      headRoot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(fwd, yx, zx));
      if (jawU) jawU.rotation.z = THREE.MathUtils.degToRad(50) * W.jaw;     // Blender Y hinge -> three -Z
      if (jawL) jawL.rotation.z = -THREE.MathUtils.degToRad(38) * W.jaw;
      // ---- the mound that rolls over the dunes when it swims shallow
      const gH = G(W.pos.x, W.pos.z), under = gH - W.pos.y;
      W.mound.set(W.pos.x, W.pos.z, W.mode === 'cruise' ? 3.5 * (1 - THREE.MathUtils.smoothstep(under, 14, 30)) : 0, 26);
      // ---- sand: where the body breaks the surface, and pouring off it
      for (let s = 0; s < BODY_L + HEAD_BACK; s += 3) {
        const a = trailAt(s), b = trailAt(s + 3);
        const fa = a.y - G(a.x, a.z), fb = b.y - G(b.x, b.z);
        if ((fa > 0) !== (fb > 0) && W.mode === 'breach') {
          const k = fa / (fa - fb), x = a.x + (b.x - a.x) * k, z = a.z + (b.z - a.z) * k, y = G(x, z);
          for (let q = 0; q < 6; q++) {
            const an = Math.random() * 6.283, sp = 4 + Math.random() * 10;
            emit(x + Math.cos(an) * BODY_R, y + 1, z + Math.sin(an) * BODY_R, Math.cos(an) * sp, 6 + Math.random() * 22, Math.sin(an) * sp, 5 + Math.random() * 9, 5 + Math.random() * 4);
          }
        } else if (fa > 6 && Math.random() < 0.08) {
          emit(a.x + (Math.random() - 0.5) * BODY_R, a.y - BODY_R * 0.6, a.z + (Math.random() - 0.5) * BODY_R, 0, -3, 0, 2 + Math.random() * 3, 3);
        }
      }
      if (W.mode === 'cruise' && W.mound.z > 0.5 && Math.random() < 0.6) emit(W.pos.x + (Math.random() - 0.5) * 30, gH + 0.5, W.pos.z + (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 3, 2 + Math.random() * 3, (Math.random() - 0.5) * 3, 3 + Math.random() * 4, 3);
      for (let i = 0; i < SN; i++) {
        if (sP[i * 4 + 3] < 0) continue;
        sP[i * 4 + 3] += dt / sLife[i];
        if (sP[i * 4 + 3] >= 1) { sP[i * 4 + 3] = -1; continue; }
        sV[i * 4 + 1] -= 9.81 * dt * 0.6; sV[i * 4] *= Math.exp(-dt * 0.6); sV[i * 4 + 2] *= Math.exp(-dt * 0.6); sV[i * 4 + 1] *= Math.exp(-dt * 0.4);
        sP[i * 4] += sV[i * 4] * dt; sP[i * 4 + 1] = Math.max(sP[i * 4 + 1] + sV[i * 4 + 1] * dt, G(sP[i * 4], sP[i * 4 + 2]) + 0.5); sP[i * 4 + 2] += sV[i * 4 + 2] * dt;
      }
      sPA.needsUpdate = true; sVA.needsUpdate = true;
      // ---- what the traveler feels: the ground shaking, the rumble, the danger of being in its path
      const headD = W.pos.distanceTo(player);
      W.rumble = (W.mode === 'breach' ? 1 : W.hunting ? 0.7 : 0.25) * (1 - THREE.MathUtils.smoothstep(dP, 60, 1100));
      W.shake = W.mode === 'breach' ? (1 - THREE.MathUtils.smoothstep(headD, 30, 500)) * 1.2 : W.rumble * 0.25 * (1 - THREE.MathUtils.smoothstep(dP, 30, 300));
      if (W.mode === 'breach' && W.breach.direct && W.breach.t > W.breach.rise + W.breach.loom && headD < 14) W.swallowed = true;
      const vis = dP < 3800;
      body.visible = vis; headRoot.visible = vis;
    },
  };
  function trailAt(s) {
    const k = s - bu.uHeadFrac.value;
    const get = (i) => { const o = (((W.trailIdx - i) % TRAIL_N) + TRAIL_N) % TRAIL_N * 4; return new THREE.Vector3(trailData[o], trailData[o + 1], trailData[o + 2]); };
    if (k < 0) return W.pos.clone().lerp(get(0), s / Math.max(bu.uHeadFrac.value, 1e-3));
    const i0 = Math.floor(k), f = k - i0;
    return get(i0).lerp(get(i0 + 1), f);
  }
  return api;
}
