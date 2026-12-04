import { FX_LAYER } from '../render/post.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { atmUniforms, ATM_GLSL, patchMaterial } from './atmosphere.js';
import { TERRAIN_SAMPLE_GLSL } from './waves.js';
import { wormGroundJS } from './wormGround.js';

// The sandworms of the wastes. A worm swims under the dunes; when something walks on its sand it comes,
// a mound rolling across the desert toward it, and then it breaches: the head bursts out in a storm of
// sand, rears up a hundred metres with its jaws thrown open, and arcs over, three hundred metres of
// ringed body pouring out of the ground after it, before it dives again.
//
// The head is a Blender model (blender/sandworm3.py); the body is a ringed tube drawn on the GPU along the
// path the head has travelled (a 1 m-spaced trail in a data texture).
const SCALE = 2.3;                                   // the head model is built for an 11 m body: this one is 25 m thick
const BODY_L = 560, BODY_R = 11 * SCALE, TRAIL_N = 1024, HEAD_BACK = 12 * SCALE;   // body starts 12 m behind the jaw hinge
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
  // tapering down the length, then closing to a rounded point over the last few metres (a tail, not a cut tube)
  float r = ${BODY_R.toFixed(2)} * (1.0 - 0.62 * smoothstep(0.3, 1.0, u)) * (1.0 + 0.02 * sin(s * 0.11)) * sqrt(clamp((1.0 - u) / 0.07, 0.0, 1.0));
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
// sand thrown up by the worm, three kinds (iT): 0 dust (soft round puffs that billow, swell and fade, shaded
// as little volumes lit by the sun and melting into the ground where they touch it), 1 clumps (small dense
// lumps that fly and burst where they land), 2 streams (falling sand: streaks stretched along their motion)
const SAND_VS = /* glsl */ `
${TERRAIN_SAMPLE_GLSL}
attribute vec4 iP; attribute vec4 iV; attribute float iT;   // pos, age 0..1 | vel, size | kind
varying vec2 vUv; varying float vA; varying vec3 vW; varying float vKind; varying float vSeed; varying float vAge; varying float vSize; varying float vGround;
void main() {
  float age = iP.w; vKind = iT; vAge = age;
  float size = iV.w * (iT > 0.5 ? 1.0 : 0.45 + age * 1.7);
  vSeed = fract(float(gl_InstanceID) * 0.6180339);
  vec3 r = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), u = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec2 q = position.xy;
  vec3 ax = r, ay = u;
  if (iT > 1.5) {
    // a streak: long along its velocity (as seen), thin across it
    vec3 v = iV.xyz; vec2 vs = vec2(dot(v, r), dot(v, u)); float sp = length(vs);
    vec2 dir = sp > 1e-3 ? vs / sp : vec2(0.0, 1.0);
    ay = r * dir.x + u * dir.y; ax = r * -dir.y + u * dir.x;
    q = vec2(q.x * 0.5, q.y * (1.0 + sp * 0.16));
  } else {
    float rot = vSeed * 6.2831853 + age * (vSeed - 0.5) * 1.5;
    q = mat2(cos(rot), sin(rot), -sin(rot), cos(rot)) * q;
  }
  vec3 p = iP.xyz + (ax * q.x + ay * q.y) * size;
  vUv = position.xy; vSize = size;
  vA = age < 0.0 ? 0.0 : (1.0 - age) * smoothstep(0.0, 0.05, age);
  vW = p; vGround = terrainH(p.xz);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const SAND_FS = /* glsl */ `
${ATM_GLSL}
varying vec2 vUv; varying float vA; varying vec3 vW; varying float vKind; varying float vSeed; varying float vAge; varying float vSize; varying float vGround;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 uv = vUv;
  float n = vn(uv * 2.1 + vSeed * 17.0 + vAge * 0.9) * 0.55 + vn(uv * 4.7 - vSeed * 9.0 - vAge * 1.4) * 0.3 + vn(uv * 11.0 + vSeed * 3.0) * 0.15;
  vec3 sunV = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
  vec3 sandLo = vec3(0.50, 0.34, 0.20), sandHi = vec3(0.86, 0.68, 0.46);
  sandHi *= 0.92 + 0.16 * vSeed;
  float a; vec3 c;
  vec3 sky = skyColor(vec3(0.0, 1.0, 0.0));
  if (vKind < 0.5) {
    // a puff: a soft ball with a torn, churning edge, lit as a volume (bright on the sun side, deep in the core)
    float d = length(uv) + (n - 0.5) * 0.55;
    a = (1.0 - smoothstep(0.2, 1.0, d)) * vA * 0.62;
    vec3 N = normalize(vec3(uv * 1.1 + (n - 0.5) * 0.6, sqrt(max(0.0, 1.0 - dot(uv, uv))) + 0.3));
    float lit = clamp(dot(N, sunV) * 0.5 + 0.5, 0.0, 1.0);
    float core = 1.0 - smoothstep(0.0, 0.8, length(uv));
    c = mix(sandLo, sandHi, lit) * (uSunColor * (0.08 + 0.3 * lit) + sky * (0.55 - 0.2 * core));
    // transmitted sun at the thin edges against the light
    c += sandHi * uSunColor * 0.12 * (1.0 - core) * pow(max(0.0, -dot(sunV, vec3(0.0, 0.0, 1.0))), 2.0);
  } else if (vKind < 1.5) {
    float d = length(uv) + (n - 0.5) * 0.3;
    a = (1.0 - smoothstep(0.5, 0.72, d)) * vA * 0.97;
    vec3 N = normalize(vec3(uv, sqrt(max(0.0, 1.0 - dot(uv, uv)))));
    float lit = clamp(dot(N, sunV), 0.0, 1.0);
    c = mix(vec3(0.24, 0.16, 0.09), vec3(0.62, 0.46, 0.29), lit * 0.8 + n * 0.2) * (uSunColor * 0.35 * lit + sky * 0.45);
  } else {
    // a falling stream: dense down its middle, fraying at the sides, flecked with grains
    float across = abs(uv.x) + (n - 0.5) * 0.35;
    float grains = step(0.82, h21(floor(vec2(uv.x * 6.0, uv.y * 22.0 - vAge * 60.0)) + vSeed));
    a = (1.0 - smoothstep(0.15, 0.75, across)) * (1.0 - smoothstep(0.7, 1.0, abs(uv.y))) * vA * (0.55 + 0.3 * grains);
    float lit = 0.6 + 0.4 * n;
    c = mix(sandLo, sandHi, lit) * (uSunColor * 0.28 + sky * 0.5);
  }
  // melt into the ground rather than cut a hard line where it meets it
  a *= smoothstep(0.0, 0.8 + vSize * 0.25, vW.y - vGround + 0.3);
  if (a < 0.004) discard;
  gl_FragColor = vec4(applyAtmos(c, vW) * a, a);
}`;

export async function makeWorms(asset, scene, world, audio) {
  const grounds = world.meta2?.wormGrounds || [];
  if (!grounds.length) return null;
  const gltf = await new GLTFLoader().loadAsync(asset('models/sandworm_head.glb'));
  // one head mesh (blender/sandworm3.py); the mouth opens by two morph targets, Half and Open
  const morphs = [];
  gltf.scene.traverse((c) => {
    if (!c.isMesh) return;
    c.castShadow = true;
    // culled by a sphere roomy enough for the open jaws
    c.geometry.computeBoundingSphere(); c.geometry.boundingSphere.radius *= 1.6;
    if (c.morphTargetDictionary) morphs.push(c);
    const m = c.material;
    if (m.isMeshStandardMaterial && !m.userData.fw) {
      m.userData.fw = true; m.side = THREE.DoubleSide;
      m.vertexColors = true; m.envMapIntensity = 0.3;
      if (/eye/i.test(m.name)) { m.vertexColors = false; m.roughness = 0.1; m.envMapIntensity = 1; }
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
  const SN = 4200;
  const sg = new THREE.InstancedBufferGeometry(); const quad = new THREE.PlaneGeometry(2, 2);
  sg.index = quad.index; sg.setAttribute('position', quad.getAttribute('position'));
  const sP = new Float32Array(SN * 4), sV = new Float32Array(SN * 4);
  for (let i = 0; i < SN; i++) sP[i * 4 + 3] = -1;
  const sPA = new THREE.InstancedBufferAttribute(sP, 4), sVA = new THREE.InstancedBufferAttribute(sV, 4);
  sPA.setUsage(THREE.DynamicDrawUsage); sVA.setUsage(THREE.DynamicDrawUsage);
  const sT = new Float32Array(SN), sTA = new THREE.InstancedBufferAttribute(sT, 1); sTA.setUsage(THREE.DynamicDrawUsage);
  sg.setAttribute('iP', sPA); sg.setAttribute('iV', sVA); sg.setAttribute('iT', sTA); sg.instanceCount = SN;
  const sand = new THREE.Mesh(sg, new THREE.ShaderMaterial({ uniforms: { ...atmUniforms(), ...world.D.uniforms }, vertexShader: SAND_VS, fragmentShader: SAND_FS, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
  sand.frustumCulled = false; sand.renderOrder = 28; sand.layers.set(FX_LAYER); scene.add(sand);
  let sI = 0; const sLife = new Float32Array(SN), sGrav = new Float32Array(SN), sDrag = new Float32Array(SN);
  // g: how much gravity pulls it (dust 0.1, a spray 0.5, clumps and pouring sand 1), drag: how fast the air slows it
  // size < 0 = a clump; kind 2 = a falling stream
  const emit = (x, y, z, vx, vy, vz, size, life, g = 0.6, drag = 0.6, kind = 0) => { const i = sI; sI = (sI + 1) % SN; sP.set([x, y, z, 0], i * 4); sV.set([vx, vy, vz, Math.abs(size)], i * 4); sT[i] = size < 0 ? 1 : kind; sLife[i] = life; sGrav[i] = g; sDrag[i] = drag; };

  // an eruption of sand at (x, y, z): a wall of dust rolling out along the ground, a column thrown up after the
  // body, sprays, and clumps that arc out and burst where they land
  const blast = (x, y, z, s, dir) => {
    for (let q = 0; q < 260 * s; q++) {
      const an = Math.random() * 6.283, sp = (16 + Math.random() * 34) * s, rr = BODY_R * (0.8 + Math.random() * 0.5);
      emit(x + Math.cos(an) * rr, y + 1 + Math.random() * 4, z + Math.sin(an) * rr, Math.cos(an) * sp, 1 + Math.random() * 7, Math.sin(an) * sp, (9 + Math.random() * 14) * s, 6 + Math.random() * 4, 0.04, 0.55);
    }
    for (let q = 0; q < 220 * s; q++) {
      const an = Math.random() * 6.283, rr = BODY_R * Math.random() * 1.1, up = (30 + Math.random() * 55) * s, out = 3 + Math.random() * 12;
      emit(x + Math.cos(an) * rr, y + 2, z + Math.sin(an) * rr, Math.cos(an) * out + dir.x * 6, up, Math.sin(an) * out + dir.z * 6, (6 + Math.random() * 12) * s, 4 + Math.random() * 4, 0.45, 0.35);
    }
    for (let q = 0; q < 160 * s; q++) {
      const an = Math.random() * 6.283, rr = BODY_R * (0.5 + Math.random() * 0.7), up = 18 + Math.random() * 40, out = 8 + Math.random() * 26;
      emit(x + Math.cos(an) * rr, y + 2, z + Math.sin(an) * rr, Math.cos(an) * out, up, Math.sin(an) * out, -(0.7 + Math.random() * 1.6), 4 + Math.random() * 2, 1.0, 0.05);
    }
  };
  // ---- state
  const G = (x, z) => world.D.h(x, z);              // the bare ground (its own ridge and collars left out)
  const GS = (x, z) => world.groundHeight(x, z);     // the ground as it is now, for sand landing on it
  const TU = world.terrain.uniforms;
  world.dynGround = wormGroundJS(TU);
  const rims = [];                                  // where the body meets the ground, smoothed over time
  const W = {
    home: grounds[0], pos: new THREE.Vector3(), dir: new THREE.Vector3(1, 0, 0), speed: 16,
    mode: 'cruise', depth: 60, breach: null, cool: 12, t: 0, jaw: 0, roared: false,
    trailIdx: 0, lastStored: new THREE.Vector3(), heading: Math.random() * 6.28, mound: new THREE.Vector4(0, 0, 0, 1),
    shake: 0, rumble: 0, swallowed: false, hunting: false, near: 9999, after: 999,
  };
  const resetAt = (x, z) => {
    W.pos.set(x, G(x, z) - 70, z); W.lastStored.copy(W.pos);
    for (let k = 0; k < TRAIL_N; k++) { trailData.set([x - k * W.dir.x, W.pos.y - 10, z - k * W.dir.z, 1], k * 4); }
    W.trailIdx = 0; trailTex.needsUpdate = true;
  };
  resetAt(grounds[0][0], grounds[0][1]);
  // a breach. First the sand gives way: a funnel opens in the dunes and pours in on itself, the ground
  // trembling. Then the head bursts up out of it in an explosion of sand, rears a hundred metres over the
  // traveler with its jaws thrown open, hangs there swaying, and arcs over and dives - past them, or
  // (direct) down onto them - leaving a crater where it came out and another where it went back in.
  const PRE = 1.9;
  const planBreach = (px, pz, direct) => {
    const from = Math.atan2(W.pos.z - pz, W.pos.x - px);
    const dist = direct ? 62 : 82, side = direct ? 0 : (Math.random() < 0.5 ? -1 : 1) * 44;
    const E = new THREE.Vector3(px + Math.cos(from) * dist + Math.cos(from + Math.PI / 2) * side, 0, pz + Math.sin(from) * dist + Math.sin(from + Math.PI / 2) * side);
    E.y = G(E.x, E.z);
    const toP = new THREE.Vector3(px - E.x, 0, pz - E.z).normalize();
    const L = E.clone().addScaledVector(toP, 22); L.y = E.y + 100 + Math.random() * 22;
    const target = direct ? new THREE.Vector3(px, G(px, pz), pz) : new THREE.Vector3(px, G(px, pz), pz).addScaledVector(new THREE.Vector3(-toP.z, 0, toP.x), side * 0.8);
    const D = target.clone().addScaledVector(toP, 120); D.y = G(D.x, D.z) - 85;
    W.pos.set(E.x - toP.x * 34, E.y - 60, E.z - toP.z * 34);
    W.breach = { t: -PRE, E, L, D, target, toP, direct, rise: 3.2, loom: 2.7, dive: 3.6, dug: 0, dug2: 0, dive2: null };
    W.mode = 'breach'; W.roared = false; W.burst = false; W.heading = Math.atan2(toP.z, toP.x);
  };
  // a crater's profile (metres of height to add at distance d), centre depth h, radius R, a rim of sand thrown up round it
  const crater = (R, h, rim) => (d) => { const q = d / R; return (q < 1 ? -h * (1 - q * q) * (1 - q * q) : 0) + rim * Math.exp(-(((q - 1.12) / 0.28) ** 2)); };
  const dig = (x, z, R, f, k) => { if (k > 1e-4) world.D.dig?.(x, z, R * 1.9, (d) => f(d) * k); };
  let trenchLast = null;
  const bez = (a, b, c, t) => a.clone().multiplyScalar((1 - t) * (1 - t)).addScaledVector(b, 2 * t * (1 - t)).addScaledVector(c, t * t);
  const store = (p) => { W.trailIdx = (W.trailIdx + 1) % TRAIL_N; trailData.set([p.x, p.y, p.z, 1], W.trailIdx * 4); };

  const api = {
    W, body, head: headRoot, sand,
    get mound() { return W.mound; },
    paused: false,
    // debug: bring the worm to the ground near (x, z), or make it breach past / straight at the traveler now
    summon(x, z) { resetAt(x + 90, z); W.mode = 'cruise'; W.cool = 0; },
    breachAt(px, pz, direct = false) { const a = Math.random() * Math.PI * 2; W.pos.set(px + Math.cos(a) * 160, G(px, pz) - 60, pz + Math.sin(a) * 160); planBreach(px, pz, direct); },
    // nothing walks through it: the traveler is pushed out of the body and the head (out sideways, the way a
    // wall of moving flesh would shove you)
    collide(pos, r) {
      // (nothing to bump into while it swims deep: only during a breach and while the body pours back in)
      if (!body.visible || W.near > BODY_L + 300 || (W.mode !== 'breach' && W.after > 18)) return false;
      const c = new THREE.Vector3(pos.x, pos.y + 0.9, pos.z);
      let hit = false;
      const push = (a, b, rad) => {
        const ab = b.clone().sub(a), t = THREE.MathUtils.clamp(c.clone().sub(a).dot(ab) / Math.max(ab.lengthSq(), 1e-6), 0, 1);
        const q = a.clone().addScaledVector(ab, t), d = c.clone().sub(q), dh = Math.hypot(d.x, d.z), m = rad + r;
        if (d.length() >= m) return;
        const nx = dh > 1e-3 ? d.x / dh : 1, nz = dh > 1e-3 ? d.z / dh : 0;
        const need = Math.sqrt(Math.max(0, m * m - d.y * d.y));
        if (dh < need) { pos.x = q.x + nx * need; pos.z = q.z + nz * need; c.x = pos.x; c.z = pos.z; hit = true; }
      };
      for (let s2 = 0; s2 < BODY_L; s2 += 4) {
        const a = trailAt(s2 + HEAD_BACK), b = trailAt(s2 + 4 + HEAD_BACK);
        if (Math.max(a.y, b.y) + BODY_R < G(a.x, a.z) - 1 || Math.abs(a.x - c.x) > 80 || Math.abs(a.z - c.z) > 80) continue;
        push(a, b, BODY_R * (1 - 0.62 * THREE.MathUtils.smoothstep(s2 / BODY_L, 0.3, 1)) * Math.sqrt(Math.min(1, Math.max(0, (1 - s2 / BODY_L) / 0.07))) * 1.04);
      }
      // the head: from the collar to the jaws
      const f = new THREE.Vector3(1, 0, 0).applyQuaternion(headRoot.quaternion);
      push(trailAt(HEAD_BACK), W.pos.clone().addScaledVector(f, 12 * SCALE), BODY_R * 1.05);
      return hit;
    },
    update(dt, player, playerOnFoot) {
      if (this.paused) return;
      W.t += dt; W.cool -= dt; W.after = W.mode === 'breach' ? 0 : W.after + dt;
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
        W.depth += ((W.hunting ? 31 : 60) - W.depth) * Math.min(1, dt * 0.3);
        W.pos.x += Math.cos(W.heading) * W.speed * dt; W.pos.z += Math.sin(W.heading) * W.speed * dt;
        W.pos.y += (G(W.pos.x, W.pos.z) - W.depth - W.pos.y) * Math.min(1, dt * 1.5);
        // close enough: breach, passing by the traveler (or straight through them if they stand still in its path)
        if (W.hunting && W.cool <= 0 && dP < 260) {
          planBreach(px, pz, Math.random() < 0.25);
        }
      } else if (W.mode === 'breach') {
        const B = W.breach; B.t += dt;
        const r1 = B.rise, r2 = r1 + B.loom, r3 = r2 + B.dive;
        const start = B.E.clone().addScaledVector(B.toP, -34); start.y = B.E.y - 60;
        if (B.t < 0) {
          // the sand gives way: a funnel sinks into the dunes, sand sliding down its sides into the middle
          const k = THREE.MathUtils.smoothstep(B.t, -PRE, 0);
          const want = 0.45 * k; dig(B.E.x, B.E.z, BODY_R * 1.6, crater(BODY_R * 1.6, 14, 0), want - B.dug); B.dug = want;
          W.pos.copy(start);
          for (let q = 0; q < 5; q++) {
            const an = Math.random() * 6.283, rr = BODY_R * (0.9 + Math.random() * 0.9), x = B.E.x + Math.cos(an) * rr, z = B.E.z + Math.sin(an) * rr;
            emit(x, G(x, z) + 0.5, z, -Math.cos(an) * (4 + 6 * k), -1, -Math.sin(an) * (4 + 6 * k), 3 + Math.random() * 4, 1.6, 0.3, 0.4);
          }
          if (Math.random() < 0.3 * k) emit(B.E.x + (Math.random() - 0.5) * 10, B.E.y + 1, B.E.z + (Math.random() - 0.5) * 10, 0, 3 + 6 * k, 0, 8 + Math.random() * 6, 3, 0.05, 0.6);
        } else if (B.t < r1) {
          // up out of the sand, steeply, leaning toward the traveler
          const k = THREE.MathUtils.smootherstep(B.t / r1, 0, 1);
          W.pos.copy(bez(start, B.E.clone().add(new THREE.Vector3(0, 55, 0)), B.L, k));
          // the funnel blown open into a crater with a rim of thrown sand
          const want = 0.45 + 0.55 * THREE.MathUtils.smoothstep(B.t, 0, 1.2);
          dig(B.E.x, B.E.z, BODY_R * 1.6, crater(BODY_R * 1.6, 14, 0), want - B.dug); B.dug = want;
          const wr = THREE.MathUtils.smoothstep(B.t, 0, 1.0); dig(B.E.x, B.E.z, BODY_R * 1.6, crater(BODY_R * 1.6, 0, 5.5), wr - B.dug2); B.dug2 = wr;
        } else if (B.t < r2) {
          // looming: it hangs over them, swaying, drifting a little closer
          const k = (B.t - r1) / B.loom, sw = Math.sin(B.t * 1.4);
          W.pos.copy(B.L).addScaledVector(B.toP, 8 * k).add(new THREE.Vector3(-B.toP.z * sw * 4, Math.sin(B.t * 1.9) * 2 - 5 * k, B.toP.x * sw * 4));
        } else {
          // the strike: over and down, through where they stand (or beside them), on into the sand
          const k = THREE.MathUtils.smoothstep((B.t - r2) / B.dive, 0, 1);
          const L2 = B.L.clone().addScaledVector(B.toP, 8); L2.y -= 5;
          const mid = B.target.clone().add(new THREE.Vector3(0, 46, 0));
          W.pos.copy(k < 0.55 ? bez(L2, L2.clone().addScaledVector(B.toP, 20).add(new THREE.Vector3(0, 10, 0)), mid, k / 0.55) : bez(mid, B.target.clone().addScaledVector(B.toP, 14), B.D, (k - 0.55) / 0.45));
          // where the head goes back into the ground: an impact, a second crater
          if (!B.dive2 && k > 0.5 && W.pos.y < G(W.pos.x, W.pos.z) + 2) {
            B.dive2 = { x: W.pos.x, z: W.pos.z, t: 0, d: 0 };
            blast(W.pos.x, G(W.pos.x, W.pos.z), W.pos.z, 0.75, B.toP);
            audio?.shot('sand_burst', { vol: Math.max(0.2, 1.1 - dP / 900), rate: 0.8 });
          }
        }
        if (B.dive2) { const C = B.dive2; C.t += dt; const want = THREE.MathUtils.smoothstep(C.t, 0, 1.6); dig(C.x, C.z, BODY_R * 1.4, crater(BODY_R * 1.4, 11, 4), want - C.d); C.d = want; }
        B.u = Math.min(1, Math.max(0, B.t) / r3);
        if (!W.burst && B.t > 0 && W.pos.y > G(W.pos.x, W.pos.z) - 6) {
          W.burst = true; audio?.shot('sand_burst', { vol: Math.max(0.25, 1.2 - dP / 900), pan: 0, rate: 0.85 });
          blast(B.E.x, B.E.y, B.E.z, 1, B.toP);
        }
        if (!W.roared && B.t > r1 - 0.4) { W.roared = true; audio?.shot('worm_roar', { vol: Math.max(0.5, 1.4 - dP / 1200), rate: 0.78 + Math.random() * 0.08 }); }
        // sand pours from its jaws while it hangs there
        if (B.t > r1 * 0.7 && B.t < r2 + 0.5) for (let q = 0; q < 3; q++) {
          const hp = headRoot.localToWorld(new THREE.Vector3((8 + Math.random() * 5) * SCALE, (Math.random() - 0.6) * 5 * SCALE, (Math.random() - 0.5) * 7 * SCALE));
          emit(hp.x, hp.y, hp.z, (Math.random() - 0.5) * 2, -2, (Math.random() - 0.5) * 2, 1.0 + Math.random() * 1.5, 4, 1.0, 0.15, 2);
        }
        if (B.t >= r3) { W.mode = 'cruise'; W.cool = 22 + Math.random() * 25; W.depth = 60; W.speed = 46; }   // and the rest of it pours back into the ground after the head
      }
      // jaws open wide as it rears, snap shut as it turns over
      const Bq = W.breach, jt = W.mode === 'breach' && Bq.t !== undefined ? (Bq.t > Bq.rise * 0.45 && Bq.t < Bq.rise + Bq.loom + Bq.dive * 0.45 ? 1 : 0) : 0;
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
        const w = THREE.MathUtils.smoothstep(B.t, B.rise * 0.6, B.rise) * (1 - THREE.MathUtils.smoothstep(B.t, B.rise + B.loom, B.rise + B.loom + 0.6)) * 0.85;
        fwd.lerp(look, w).normalize();
      }
      headRoot.position.copy(W.pos);
      const upv = Math.abs(fwd.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
      const zx = new THREE.Vector3().crossVectors(fwd, upv).normalize(), yx = new THREE.Vector3().crossVectors(zx, fwd);
      headRoot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(fwd, yx, zx));
      { const k = W.jaw, half = k <= 0.5 ? 2 * k : 2 - 2 * k, open = Math.max(0, 2 * k - 1);
        for (const m of morphs) { const D = m.morphTargetDictionary; m.morphTargetInfluences[D.Half] = half; m.morphTargetInfluences[D.Open] = open; } }
      // ---- the mound that rolls over the dunes when it swims shallow
      const gH = G(W.pos.x, W.pos.z), under = gH - W.pos.y;
      W.mound.set(W.pos.x, W.pos.z, W.mode === 'cruise' ? 4.5 * (1 - THREE.MathUtils.smoothstep(under, 26, 48)) : 0, 17);
      TU.uMound.value.copy(W.mound); TU.uMoundDir.value.set(Math.cos(W.heading), Math.sin(W.heading), 95, 0);
      // ---- sand heaved up round the body wherever it goes into or comes out of the ground
      for (const r of rims) r.seen = false;
      if (body.visible || W.mode === 'breach') for (let s2 = 0; s2 < BODY_L + HEAD_BACK; s2 += 3) {
        const a = trailAt(s2), b = trailAt(s2 + 3), fa = a.y - G(a.x, a.z), fb = b.y - G(b.x, b.z);
        if ((fa > 0) === (fb > 0)) continue;
        const k = fa / (fa - fb), x = a.x + (b.x - a.x) * k, z = a.z + (b.z - a.z) * k;
        const u = Math.max(0, s2 - HEAD_BACK) / BODY_L, rad = BODY_R * (1 - 0.62 * THREE.MathUtils.smoothstep(u, 0.3, 1)) * Math.sqrt(Math.min(1, Math.max(0, (1 - u) / 0.07)));
        if (rad < 1) continue;
        let r = rims.find((q) => Math.hypot(q.x - x, q.z - z) < 20);
        if (!r && rims.length < 4) { r = { x, z, r: rad, w: 0 }; rims.push(r); }
        if (r) { r.x = x; r.z = z; r.r = rad; r.seen = true; }
      }
      for (let i = rims.length - 1; i >= 0; i--) {
        const r = rims[i]; r.w += ((r.seen ? 1 : 0) - r.w) * Math.min(1, dt * (r.seen ? 2.5 : 0.6));
        if (!r.seen && r.w < 0.01) rims.splice(i, 1);
      }
      for (let i = 0; i < 4; i++) { const r = rims[i]; if (r) TU.uWormRim.value[i].set(r.x, r.z, r.r * 1.08, r.w); else TU.uWormRim.value[i].w = 0; }
      // ---- sand: where the body breaks the surface (a churning collar), pouring off its back in streams,
      // and the trench it ploughs when it swims shallow
      if (W.mode === 'breach' || W.after < 18) for (let s2 = 0; s2 < BODY_L + HEAD_BACK; s2 += 3) {
        const a = trailAt(s2), b = trailAt(s2 + 3);
        const fa = a.y - G(a.x, a.z), fb = b.y - G(b.x, b.z);
        if ((fa > 0) !== (fb > 0) && W.mode === 'breach') {
          const k = fa / (fa - fb), x = a.x + (b.x - a.x) * k, z = a.z + (b.z - a.z) * k, y = G(x, z);
          for (let q = 0; q < 9; q++) {
            const an = Math.random() * 6.283, sp = 6 + Math.random() * 16;
            emit(x + Math.cos(an) * BODY_R * 1.05, y + 1, z + Math.sin(an) * BODY_R * 1.05, Math.cos(an) * sp, 8 + Math.random() * 26, Math.sin(an) * sp, 7 + Math.random() * 11, 5 + Math.random() * 4, 0.35, 0.5);
          }
          if (Math.random() < 0.5) { const an = Math.random() * 6.283; emit(x + Math.cos(an) * BODY_R, y + 2, z + Math.sin(an) * BODY_R, Math.cos(an) * 14, 14 + Math.random() * 20, Math.sin(an) * 14, -(0.6 + Math.random()), 3, 1, 0.05); }
        } else if (fa > 8 && Math.random() < 0.22) {
          // streams of sand sliding off the flanks and falling away
          const an = (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 1.2), t2 = b.clone().sub(a).normalize();
          const up = Math.abs(t2.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), bb = new THREE.Vector3().crossVectors(t2, up).normalize(), nn = new THREE.Vector3().crossVectors(bb, t2);
          const p = a.clone().addScaledVector(nn, Math.cos(an) * BODY_R).addScaledVector(bb, Math.sin(an) * BODY_R);
          emit(p.x, p.y, p.z, bb.x * Math.sin(an) * 3, -1, bb.z * Math.sin(an) * 3, 1.2 + Math.random() * 1.6, 3.5, 1.0, 0.2, 2);
        }
      }
      if (W.mode === 'cruise' && W.mound.z > 0.5) {
        if (Math.random() < 0.8) emit(W.pos.x + (Math.random() - 0.5) * 50, gH + 0.5, W.pos.z + (Math.random() - 0.5) * 50, (Math.random() - 0.5) * 4, 2 + Math.random() * 4, (Math.random() - 0.5) * 4, 4 + Math.random() * 6, 3, 0.1, 0.5);
        // the furrow it leaves: a shallow trench with banks of pushed-up sand
        if (!trenchLast || Math.hypot(W.pos.x - trenchLast.x, W.pos.z - trenchLast.z) > 5) {
          const k = W.mound.z / 5;
          trenchLast = { x: W.pos.x, z: W.pos.z };
          if (world.D.m(W.pos.x, W.pos.z, 0) > 0.4) world.D.dig?.(W.pos.x, W.pos.z, 30, (d) => k * (-0.55 * Math.max(0, 1 - (d / 15) ** 2) ** 2 + 0.28 * Math.exp(-((((d / 15) - 1.15) / 0.3) ** 2))));
        }
      }
      let alive = 0;
      for (let i = 0; i < SN; i++) {
        if (sP[i * 4 + 3] < 0) continue;
        alive++;
        sP[i * 4 + 3] += dt / sLife[i];
        if (sP[i * 4 + 3] >= 1) { sP[i * 4 + 3] = -1; continue; }
        const dr = Math.exp(-dt * sDrag[i]);
        sV[i * 4 + 1] -= 9.81 * dt * sGrav[i]; sV[i * 4] *= dr; sV[i * 4 + 2] *= dr; sV[i * 4 + 1] *= Math.exp(-dt * sDrag[i] * 0.6);
        sP[i * 4] += sV[i * 4] * dt; sP[i * 4 + 2] += sV[i * 4 + 2] * dt;
        const gy = GS(sP[i * 4], sP[i * 4 + 2]) + (sT[i] > 0.5 ? 0.3 : 0.3 + 0.15 * sV[i * 4 + 3] * sP[i * 4 + 3]);
        sP[i * 4 + 1] += sV[i * 4 + 1] * dt;
        if (sP[i * 4 + 1] < gy) { sP[i * 4 + 1] = gy; if (sT[i] > 0.5) { sP[i * 4 + 3] = Math.max(sP[i * 4 + 3], 0.9); if (sT[i] === 1 && Math.random() < 0.5) emit(sP[i * 4], gy + 0.5, sP[i * 4 + 2], (Math.random() - 0.5) * 3, 1.5, (Math.random() - 0.5) * 3, 1.5 + sV[i * 4 + 3] * 1.5, 1.6, 0.05, 1.2); } sV[i * 4 + 1] = Math.max(0, sV[i * 4 + 1]); }   // lands (a clump bursts)
      }
      if (alive || W.anyAlive) { sPA.needsUpdate = true; sVA.needsUpdate = true; sTA.needsUpdate = true; }
      W.anyAlive = alive > 0; sand.visible = alive > 0;
      // ---- what the traveler feels: the ground shaking, the rumble, the danger of being in its path
      const headD = W.pos.distanceTo(player);
      W.rumble = (W.mode === 'breach' ? 1 : W.hunting ? 0.7 : 0.25) * (1 - THREE.MathUtils.smoothstep(dP, 60, 1100));
      const pre = W.mode === 'breach' && W.breach.t < 0 ? THREE.MathUtils.smoothstep(W.breach.t, -PRE, 0) : 0;
      W.shake = W.mode === 'breach' ? Math.max(pre * 0.8, (W.breach.t >= 0 ? 1 : 0) * (1 - THREE.MathUtils.smoothstep(headD, 50, 700)) * 1.4) * (1 - THREE.MathUtils.smoothstep(dP, 150, 900)) : W.rumble * 0.25 * (1 - THREE.MathUtils.smoothstep(dP, 30, 300));
      if (W.mode === 'breach' && W.breach.direct && W.breach.t > W.breach.rise + W.breach.loom && headD < 26) W.swallowed = true;
      // only drawn while some of it is above the sand (a breach, and its body pouring back in after)
      const vis = dP < 3000 && (W.mode === 'breach' || W.after < 18 || W.pos.y > G(W.pos.x, W.pos.z) - BODY_R * 1.2);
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
