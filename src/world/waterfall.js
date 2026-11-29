import * as THREE from 'three';
import { TERRAIN_SAMPLE_GLSL } from './waves.js';
import { atmUniforms, ATM_GLSL } from './atmosphere.js';

// Waterfalls (ribbons of fast falling white water + mist), the pool under the meadow falls, and the
// streams. Paths follow the real cliff: a fall leaves the lip, arcs outward and slides down the rock
// where the cliff is not sheer.

const FALL_VS = /* glsl */ `
attribute float aDist; attribute float aAcross; attribute float aSpeed;
varying vec3 vW; varying float vDist; varying float vAcross; varying float vSpeed; varying vec3 vN;
void main(){ vW = (modelMatrix * vec4(position, 1.0)).xyz; vDist = aDist; vAcross = aAcross; vSpeed = aSpeed; vN = normal;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;
const FALL_FS = /* glsl */ `
${ATM_GLSL}
uniform sampler2D uFoam; uniform float uWidth; uniform float uLen; uniform float uFar;
varying vec3 vW; varying float vDist; varying float vAcross; varying float vSpeed; varying vec3 vN;
void main(){
  float t = uTime;
  vec2 uv1 = vec2(vAcross * uWidth / 5.0, vDist / 14.0 - t * vSpeed / 14.0);
  vec2 uv2 = vec2(vAcross * uWidth / 2.2 + 0.37, vDist / 5.0 - t * vSpeed / 4.0);
  vec2 uv3 = vec2(vAcross * uWidth / 9.0 + 0.71, vDist / 30.0 - t * vSpeed / 26.0);
  float s1 = texture2D(uFoam, uv1).r, s2 = texture2D(uFoam, uv2).r, s3 = texture2D(uFoam, uv3).r;
  float streak = s1 * 0.5 + s2 * 0.35 + s3 * 0.45;
  float edge = 1.0 - smoothstep(0.32, 0.5, abs(vAcross - 0.5) + (s3 - 0.5) * 0.18);
  float top = smoothstep(0.0, 4.0, vDist);
  float bottomMist = smoothstep(uLen - 18.0 * (1.0 + uFar * 4.0), uLen, vDist);
  float a = clamp(edge * top * (0.35 + streak * 0.9), 0.0, 1.0) * (1.0 - bottomMist * 0.7);
  if (uFar > 0.5) a *= 1.0 - smoothstep(0.55, 1.0, vDist / uLen) * 0.8;
  vec3 N = normalize(vN);
  float ndl = max(dot(N, uSunDir), 0.0) * 0.6 + 0.4;
  vec3 V = normalize(uCamPos - vW);
  float back = pow(max(dot(-V, uSunDir), 0.0), 3.0);
  vec3 white = vec3(0.86, 0.92, 0.94);
  vec3 thin = vec3(0.30, 0.50, 0.52);
  vec3 col = mix(thin, white, smoothstep(0.35, 0.8, streak));
  col *= uSunColor * ndl * 0.33 + skyColor(vec3(0.0, 1.0, 0.0)) * 0.7;
  col += vec3(0.6, 0.8, 0.8) * back * 0.4 * dayLight();
  col = applyAtmos(col, vW);
  gl_FragColor = vec4(col * a, a);
}`;

const MIST_VS = /* glsl */ `
attribute vec4 aSeed; // x,z offset, phase, size
uniform vec3 uBase; uniform float uRadius; uniform float uTime;
varying vec2 vUv; varying float vA; varying vec3 vW;
void main(){
  float ph = fract(aSeed.z + uTime * 0.045);
  vec3 c = uBase + vec3(aSeed.x, 0.0, aSeed.y) * uRadius * (0.4 + ph * 0.9);
  c.y += ph * uRadius * 1.6;
  float size = aSeed.w * uRadius * (0.6 + ph * 1.2);
  vA = sin(ph * 3.14159) * 0.16;
  vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 p = c + (camR * position.x + camU * position.y) * size;
  vUv = position.xy; vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const MIST_FS = /* glsl */ `
${ATM_GLSL}
varying vec2 vUv; varying float vA; varying vec3 vW;
void main(){
  float d = length(vUv);
  float a = (1.0 - smoothstep(0.2, 1.0, d)) * vA;
  vec3 col = vec3(0.9, 0.93, 0.95) * (uSunColor * 0.25 + skyColor(vec3(0.0, 1.0, 0.0)) * 0.8);
  col = applyAtmos(col, vW);
  gl_FragColor = vec4(col * a, a);
}`;

function premul(m) {
  Object.assign(m, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  return m;
}

// path from the lip: ballistic arc, kept at least `gap` metres off the rock
export function fallPath(top, bottomY, dir, v0, groundH, gap = 1.2) {
  const pts = [];
  const d = new THREE.Vector2(dir[0], dir[1]).normalize();
  let x = top[0], y = top[1], z = top[2], vx = d.x * v0, vz = d.y * v0, vy = 0;
  const dt = 0.06;
  pts.push(new THREE.Vector3(x, y, z));
  for (let i = 0; i < 4000 && y > bottomY; i++) {
    vy -= 9.81 * dt; vy = Math.max(vy, -32);           // terminal-ish speed for aerated water
    x += vx * dt; z += vz * dt; y += vy * dt;
    const g = groundH ? groundH(x, z) : -1e9;
    if (y < g + gap) {
      // slide down the face: push outward along the slope and keep falling
      y = Math.max(y, g + gap); vx *= 0.92; vz *= 0.92; vx += d.x * 0.4; vz += d.y * 0.4;
    }
    const last = pts[pts.length - 1];
    if (Math.hypot(x - last.x, y - last.y, z - last.z) > 2.0) pts.push(new THREE.Vector3(x, y, z));
  }
  pts.push(new THREE.Vector3(x, bottomY, z));
  return pts;
}

export function makeFallMesh(pts, width0, width1, foamTex, far = false) {
  const across = 8;
  const pos = [], nrm = [], dist = [], acr = [], spd = [], idx = [];
  let L = 0;
  const side = new THREE.Vector3();
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (i > 0) L += p.distanceTo(pts[i - 1]);
    const tan = (pts[Math.min(i + 1, pts.length - 1)].clone().sub(pts[Math.max(i - 1, 0)])).normalize();
    side.crossVectors(tan, new THREE.Vector3(0, 1, 0)); if (side.lengthSq() < 1e-6) side.set(1, 0, 0); side.normalize();
    const n = new THREE.Vector3().crossVectors(side, tan).normalize();
    const t = i / (pts.length - 1);
    const w = width0 + (width1 - width0) * t;
    for (let j = 0; j <= across; j++) {
      const a = j / across;
      const bulge = Math.sin(a * Math.PI) * w * 0.08;
      const q = p.clone().addScaledVector(side, (a - 0.5) * w).addScaledVector(n, bulge);
      pos.push(q.x, q.y, q.z); nrm.push(n.x, n.y, n.z); dist.push(L); acr.push(a); spd.push(6 + Math.min(L, 120) * 0.12);
    }
  }
  for (let i = 0; i < pts.length - 1; i++) for (let j = 0; j < across; j++) {
    const a = i * (across + 1) + j, b = a + 1, c = a + across + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('aDist', new THREE.Float32BufferAttribute(dist, 1));
  g.setAttribute('aAcross', new THREE.Float32BufferAttribute(acr, 1));
  g.setAttribute('aSpeed', new THREE.Float32BufferAttribute(spd, 1));
  g.setIndex(idx);
  const m = premul(new THREE.ShaderMaterial({
    uniforms: { ...atmUniforms(), uFoam: { value: foamTex }, uWidth: { value: (width0 + width1) / 2 }, uLen: { value: L }, uFar: { value: far ? 1 : 0 } },
    vertexShader: FALL_VS, fragmentShader: FALL_FS, side: THREE.DoubleSide,
  }));
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 20;
  return { mesh, length: L };
}

export function makeMist(base, radius, count = 24) {
  const quad = new THREE.PlaneGeometry(2, 2);
  const g = new THREE.InstancedBufferGeometry(); g.index = quad.index; g.setAttribute('position', quad.getAttribute('position'));
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) { const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()); seeds.set([Math.cos(a) * r, Math.sin(a) * r, Math.random(), 0.5 + Math.random() * 0.7], i * 4); }
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4)); g.instanceCount = count;
  const m = premul(new THREE.ShaderMaterial({ uniforms: { ...atmUniforms(), uBase: { value: new THREE.Vector3(...base) }, uRadius: { value: radius } }, vertexShader: MIST_VS, fragmentShader: MIST_FS }));
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 25;
  return mesh;
}

// ---------------------------------------------------------------- pool + streams (fresh water)
const FRESH_VS = /* glsl */ `
attribute float aFlow; attribute vec2 aDir; attribute float aFade;
varying vec3 vW; varying float vFlow; varying vec2 vDir; varying float vFade;
void main(){ vW = position; vFlow = aFlow; vDir = aDir; vFade = aFade; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const FRESH_FS = /* glsl */ `
${TERRAIN_SAMPLE_GLSL}
${ATM_GLSL}
uniform sampler2D uDetail; uniform sampler2D uFoam; uniform vec3 uImpact;
uniform sampler2D uRipple; uniform vec4 uRippleXform;
uniform sampler2D uScene; uniform vec2 uRes;
varying vec3 vW; varying float vFlow; varying vec2 vDir; varying float vFade;
void main(){
  float hT = terrainH(vW.xz);
  float th = vW.y - hT;
  if (th < 0.0) discard;
  vec2 fl = vDir * vFlow;
  vec2 d1 = texture2D(uDetail, vW.xz / 4.0 - fl * uTime * 0.25).xy * 2.0 - 1.0;
  vec2 d2 = texture2D(uDetail, vW.xz / 1.6 - fl * uTime * 0.6 + 0.3).xy * 2.0 - 1.0;
  float imp = 1.0 - smoothstep(0.0, uImpact.z, length(vW.xz - uImpact.xy));
  vec2 ruv = (vW.xz - uRippleXform.xy) * uRippleXform.z; vec2 tx = vec2(1.0 / 256.0, 0.0);
  float rk = 1.0 - smoothstep(uRippleXform.w * 0.6, uRippleXform.w, length(vW.xz - uCamPos.xz));
  vec2 rg = vec2(texture2D(uRipple, ruv - tx).r - texture2D(uRipple, ruv + tx).r, texture2D(uRipple, ruv - tx.yx).r - texture2D(uRipple, ruv + tx.yx).r) * 6.0 * rk;
  vec3 N = normalize(vec3(0.0, 1.0, 0.0) + vec3(d1.x + d2.x * 0.6, 0.0, d1.y + d2.y * 0.6) * (0.12 + 0.25 * vFlow + imp * 0.4) + vec3(rg.x, 0, rg.y) * 1.5);
  vec3 V = normalize(uCamPos - vW);
  float F = 0.02 + 0.98 * pow(clamp(1.0 - max(dot(N, V), 0.0), 0.0, 1.0), 5.0);
  vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.02;
  vec3 refl = skyColor(R) * 0.85;
  float shadow = bakeSh(texture2D(uBakeTex, worldUV(vW.xz)).g);
  vec3 H = normalize(uSunDir + V);
  vec3 spec = uSunColor * pow(max(dot(N, H), 0.0), 500.0) * 6.0 * shadow;
  vec3 body = mix(vec3(0.05, 0.22, 0.20), vec3(0.01, 0.06, 0.07), smoothstep(0.3, 3.5, th)) * (0.5 + 0.5 * shadow) * 1.3;
  float trans = exp(-th * 0.7) * (1.0 - F);
  // foam streaks drawn out along the current (not the cellular sea-foam net)
  vec2 fd = normalize(vDir + 1e-4), fp = vec2(-fd.y, fd.x);
  vec2 fuv = vec2(dot(vW.xz, fp) / 1.3, dot(vW.xz, fd) / 7.0 - uTime * (0.25 + vFlow * 0.9));
  float streaks = texture2D(uFoam, fuv).r * 0.6 + texture2D(uFoam, fuv * vec2(2.3, 1.7) + 0.41).r * 0.5;
  float foam = smoothstep(0.75, 1.05, streaks) * vFlow * 0.45;
  foam += smoothstep(0.45, 0.85, texture2D(uFoam, vW.xz / 2.5 - fl * uTime * 0.5).r + imp * 0.6) * imp;
  foam += (1.0 - smoothstep(0.0, 0.12, th)) * 0.3 * smoothstep(0.5, 0.85, texture2D(uFoam, vW.xz / 1.8).r);
  foam += texture2D(uRipple, ruv).b * rk * 0.8;
  foam = clamp(foam, 0.0, 1.0);
  vec2 suv = gl_FragCoord.xy / uRes;
  float dist = length(uCamPos - vW);
  float path = th / max(abs(V.y), 0.15);
  vec3 behind = texture2D(uScene, clamp(suv + N.xz * 0.04 * clamp(th, 0.0, 1.5) / (1.0 + dist * 0.05), 0.001, 0.999)).rgb;
  vec3 straight = texture2D(uScene, suv).rgb;
  vec3 T3 = exp(-vec3(0.55, 0.14, 0.12) * path);
  vec3 scatter = vec3(0.02, 0.08, 0.07) * (0.5 + 0.5 * shadow) * 1.4 * dayLight();
  vec3 col = mix(behind * T3 + scatter * (1.0 - T3), refl, F) + spec * (1.0 - foam);
  vec3 fc = vec3(0.9, 0.94, 0.95) * (uSunColor * 0.3 * shadow + skyColor(vec3(0, 1, 0)) * 0.75);
  col = mix(col, fc, foam);
  col = applyAtmos(col, vW);
  float k = smoothstep(0.0, 0.03, th) * vFade;
  gl_FragColor = vec4(col, k);   // blended: at a river mouth the sea shows through as the stream fades out
}`;

export function makeFreshWater(D, meta, oceanTex, rippleU, impact, postU) {
  const pos = [], flow = [], dirs = [], idx = [], fade = [];
  // pool: a disc slightly larger than the basin (the terrain test trims it)
  const p = meta.pool, segs = 48, rings = 6;
  const base0 = 0;
  pos.push(p.x, p.level, p.z); flow.push(0.1); dirs.push(0, 1); fade.push(1);
  for (let r = 1; r <= rings; r++) for (let s = 0; s < segs; s++) {
    const a = (s / segs) * Math.PI * 2, rr = (r / rings) * (p.r + 10);
    pos.push(p.x + Math.cos(a) * rr, p.level, p.z + Math.sin(a) * rr / 1.1); flow.push(0.1 + 0.2 * (1 - r / rings)); dirs.push(Math.cos(a), Math.sin(a)); fade.push(1);
  }
  for (let s = 0; s < segs; s++) idx.push(base0, base0 + 1 + ((s + 1) % segs), base0 + 1 + s);
  for (let r = 1; r < rings; r++) for (let s = 0; s < segs; s++) {
    const a = base0 + 1 + (r - 1) * segs + s, b = base0 + 1 + (r - 1) * segs + ((s + 1) % segs), c = a + segs, d = b + segs;
    idx.push(a, b, c, b, d, c);
  }
  // streams: ribbons along their paths at the water surface
  for (const st of meta.streams) {
    const start = pos.length / 3;
    const n = st.pts.length;
    for (let i = 0; i < n; i++) {
      const [x, z] = st.pts[i];
      const [x2, z2] = st.pts[Math.min(i + 1, n - 1)], [x0, z0] = st.pts[Math.max(i - 1, 0)];
      let dx = x2 - x0, dz = z2 - z0; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const w = st.width * 0.5 + 1.2;
      const remain = (n - 1 - i) * 4;              // metres left to the end
      const endsAtSea = st.surf[n - 1] < 0.5;
      const ft = Math.max(0, Math.min(1, (remain - 4) / 26)), fd = endsAtSea ? ft * ft * (3 - 2 * ft) : 1;
      const slope = Math.max(0, (st.surf[Math.max(i - 1, 0)] - st.surf[Math.min(i + 1, n - 1)]) / 8);
      for (const s of [-1, 0, 1]) { pos.push(x - dz * w * s, st.surf[i], z + dx * w * s); flow.push(Math.min(1, 0.25 + slope * 6)); dirs.push(dx, dz); fade.push(fd); }
    }
    for (let i = 0; i < n - 1; i++) for (let s = 0; s < 2; s++) {
      const a = start + i * 3 + s, b = a + 1, c = a + 3, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 1));
  g.setAttribute('aDir', new THREE.Float32BufferAttribute(dirs, 2));
  g.setAttribute('aFade', new THREE.Float32BufferAttribute(fade, 1));
  g.setIndex(idx);
  const m = premul(new THREE.ShaderMaterial({
    uniforms: { ...atmUniforms(), ...rippleU, ...postU, uHeightTex: { value: D.textures.height }, uShoreTex: { value: D.textures.shore }, uRiverTex: { value: D.textures.river }, uMaskTex: { value: D.textures.mask }, uBakeTex: { value: D.textures.bake },
      uWorldHalf: { value: D.half }, uHN: { value: D.N }, uSN: { value: D.MN }, uDetail: { value: oceanTex.detail }, uFoam: { value: oceanTex.foam }, uImpact: { value: new THREE.Vector3(...impact) } },
    vertexShader: FRESH_VS, fragmentShader: FRESH_FS, side: THREE.DoubleSide,
  }));
  m.depthWrite = true; m.transparent = false; m.blending = THREE.NormalBlending;
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 11;
  return mesh;
}
