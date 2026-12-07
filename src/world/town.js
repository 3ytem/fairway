import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchMaterial, atmUniforms, ATM_GLSL } from './atmosphere.js';

// The town (blender/town.py -> models/town.glb + town.json): German half-timbered houses round a paved square
// with a fountain, and a few at the desert outpost. The houses are closed from outside (their windows are
// fogged glass, warm at dusk); their doors lead into interiors that stand somewhere else entirely, high above
// the town, so they can carry far more detail than a room seen through a wall. Going through a door is a fade
// to black (main.js); this module says where the doors are, puts you in the room or back on the doorstep,
// and holds the room's floor, walls, furniture, camera and lights while you are in it.
const INT_Y = 600;     // the interiors hang this high over the town (nothing else is up there)

// The fogged windows: no room is modelled behind them, the glass itself draws one. A ray from the eye through
// each pixel of the pane runs on into a box of a room behind it (back wall 3 m in, rooms 2.6 m wide, storeys 3 m
// high, all in the house's own frame) and the shader paints whatever it hits - plaster walls with a panelled
// dado and a timber post, a plank floor, a beamed ceiling, a shelf, a hanging lamp - then lays the frost over
// it. By day the rooms are dim behind the bright glass; at dusk some of them light up warm.
const WIN_VS = /* glsl */ `
varying vec3 vP; varying vec3 vN; varying vec3 vCamO; varying vec3 vW; varying float vSeed;
void main() {
  mat4 M = modelMatrix;
  #ifdef USE_INSTANCING
    M = modelMatrix * instanceMatrix;
  #endif
  vP = position; vN = normal;
  vCamO = (inverse(M) * vec4(cameraPosition, 1.0)).xyz;
  vec4 w = M * vec4(position, 1.0); vW = w.xyz;
  vSeed = fract(M[3].x * 0.1371 + M[3].z * 0.0713);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const WIN_FS = /* glsl */ `
${ATM_GLSL}
uniform float uLit;
varying vec3 vP; varying vec3 vN; varying vec3 vCamO; varying vec3 vW; varying float vSeed;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec3 n = normalize(vN), d = normalize(vP - vCamO);
  if (dot(d, n) > 0.0) n = -n;
  vec3 u = normalize(cross(vec3(0.0, 1.0, 0.0), n));
  const float DEP = 3.0, WC = 2.6, HC = 3.0, Y0 = 0.35;
  float dn = max(dot(d, -n), 1e-3), tb = DEP / dn;
  float a = dot(vP, u) + 0.37, da = dot(d, u), ca = floor(a / WC);
  float ts = da > 0.0 ? ((ca + 1.0) * WC - a) / max(da, 1e-4) : (a - ca * WC) / max(-da, 1e-4);
  float yy = vP.y - Y0, cy = floor(yy / HC);
  float tf = d.y > 0.0 ? ((cy + 1.0) * HC - yy) / max(d.y, 1e-4) : (yy - cy * HC) / max(-d.y, 1e-4);
  float t = min(tb, min(ts, tf));
  vec3 h = vP + d * t;
  float ru = dot(h, u) + 0.37 - ca * WC, ry = h.y - Y0 - cy * HC, rd = (t * dn);   // across, up, in
  float room = h21(vec2(ca + vSeed * 91.0, cy * 7.3 + dot(vP, n) * 3.1));
  vec3 plaster = mix(vec3(0.80, 0.72, 0.58), vec3(0.72, 0.62, 0.48), room);
  vec3 wood = vec3(0.36, 0.23, 0.13), dark = vec3(0.20, 0.13, 0.08);
  vec3 col; float fl = 1.0;
  if (t == tb) {
    col = plaster;
    if (ry < 0.95) col = mix(wood, wood * 0.8, step(0.5, fract(ru * 2.2)));                // panelled dado
    if (abs(ry - 0.95) < 0.04) col = dark;
    if (ry > HC - 0.3) col = dark;                                                           // the head beam
    if (abs(ru - WC * (0.25 + 0.5 * room)) < 0.09) col = dark;                              // a post
    if (room > 0.45 && abs(ry - 1.75) < 0.03 && abs(ru - WC * 0.5) < 0.6) col = wood;          // a shelf
    if (room > 0.45 && ry > 1.78 && ry < 1.98 && abs(ru - WC * 0.5) < 0.55 && fract(ru * 6.0) < 0.6) col = mix(vec3(0.75, 0.7, 0.6), vec3(0.3, 0.38, 0.5), step(0.5, h21(vec2(floor(ru * 6.0), room))));   // jugs on it
  } else if (t == ts) {
    col = plaster * 0.82;
    if (ry < 0.95) col = wood * 0.8;
    if (ry > HC - 0.3) col = dark;
    fl = 0.85;
  } else if (d.y < 0.0) {
    col = mix(wood, wood * 0.75, step(0.5, fract(ru * 3.0 + floor(rd * 0.8) * 0.5)));            // planks
    col = mix(col, vec3(0.45, 0.16, 0.12), step(room, 0.5) * step(abs(ru - WC * 0.5), 0.7) * step(abs(rd - 1.6), 0.9));   // a rug
  } else {
    col = mix(wood * 0.7, dark, step(0.6, fract(rd * 1.4)));                                  // ceiling boards and beams
  }
  // light: dim daylight through the glass, falling off into the room; at night a lamp in some rooms
  float lit = step(0.35, room) * uLit;
  vec3 lampP = vec3(WC * 0.5, HC - 0.7, 1.4);
  vec3 hp = vec3(ru, ry, rd);
  float ld = length(hp - lampP);
  vec3 amb = uSunColor * 0.16 + skyColor(vec3(0.0, 1.0, 0.0)) * 0.55;          // the light outside, in the scene's own units
  vec3 day = amb * (0.45 + 0.55 * exp(-rd * 0.35)) * (1.0 - uLit * 0.8);
  vec3 lamp = vec3(1.0, 0.62, 0.30) * lit * (0.5 + 3.0 / (1.0 + ld * ld * 0.9));
  col *= (day + lamp) * fl;
  // the lamp itself, hanging in the room
  { vec3 dl = lampP - vec3(dot(vP, u) + 0.37 - ca * WC, vP.y - Y0 - cy * HC, 0.0);
    float tl = dot(dl, vec3(da, d.y, dn)); vec3 cl = vec3(da, d.y, dn) * tl - dl;
    if (tl > 0.0 && tl < t) col += vec3(1.0, 0.7, 0.35) * (lit * 6.0 + 0.3) * smoothstep(0.12, 0.0, length(cl)) * step(0.35, room); }
  // the frost: milky, uneven, brightest where the light behind it is
  float fr = vn(vP.xz * 3.0 + vP.y * 2.5) * 0.6 + vn(vec2(dot(vP, u), vP.y) * 11.0) * 0.4;
  vec3 frost = mix(vec3(0.60, 0.64, 0.66), vec3(0.74, 0.78, 0.78), fr) * amb * 0.45 * (1.0 - uLit * 0.8);
  frost += vec3(1.0, 0.62, 0.3) * lit * 0.45;
  col = mix(col, frost, 0.2 + 0.1 * fr);
  // and a little of the sky on the glass, more at a glance
  float fres = pow(1.0 - dn, 4.0);
  col = mix(col, skyColor(reflect(normalize(vW - uCamPos), normalize((modelMatrix_n(n))))) * 0.6, 0.03 + 0.35 * fres);
  gl_FragColor = vec4(applyAtmos(col, vW), 1.0);
}`;
function makeWindowMaterial() {
  const fs = WIN_FS.replace('modelMatrix_n(n)', 'n');   // (reflection in house space is near enough)
  return new THREE.ShaderMaterial({ uniforms: { ...atmUniforms(), uLit: { value: 0 } }, vertexShader: WIN_VS, fragmentShader: fs });
}

export async function makeTown(asset, scene, world) {
  const [gltf, spec] = await Promise.all([
    new GLTFLoader().loadAsync(asset('models/town.glb')),
    fetch(asset('models/town.json')).then((r) => r.json()),
  ]);
  const src = {}; for (const o of gltf.scene.children) src[o.name] = o;
  const done = new Set(), fireMats = [], lampMats = [], winIn = [];
  const winMat = makeWindowMaterial();
  gltf.scene.traverse((c) => {
    if (!c.isMesh) return; c.castShadow = true; c.receiveShadow = true;
    if (/window fog/i.test(c.material?.name || '')) { c.material = winMat; return; }
    for (const m of [].concat(c.material)) if (m.isMeshStandardMaterial && !done.has(m)) {
      done.add(m);
      if (/fire/i.test(m.name)) { m.emissive = new THREE.Color(1.0, 0.55, 0.18); m.emissiveIntensity = 3; m.toneMapped = false; fireMats.push(m); }
      if (/lamp glass/i.test(m.name)) { m.emissive = new THREE.Color(1.0, 0.7, 0.35); lampMats.push(m); }
      if (/window day/i.test(m.name)) { m.emissive = new THREE.Color(0.86, 0.92, 1.0); m.emissiveIntensity = 1; winIn.push(m); }
      if (/water/i.test(m.name)) { m.roughness = 0.08; m.metalness = 0.1; }
      patchMaterial(m, world.D.textures.bake, world.D.half, { key: 'house', aoStrength: '0.0' });
    }
  });
  gltf.scene.updateMatrixWorld(true);
  const D = world.D, H = spec.houses, I = spec.interiors;
  const group = new THREE.Group(); group.name = 'town'; scene.add(group);
  const inner = new THREE.Group(); inner.name = 'interiors'; scene.add(inner);
  // level the ground over a (rotated) rectangle to height y, blended out over a margin
  const level = (x, z, yaw, hx, hz, y, margin = 4) => {
    const N = D.N, half = D.half, cell = D.cell, c = Math.cos(yaw), s = Math.sin(yaw), R = Math.hypot(hx, hz) + margin;
    const i0 = Math.max(0, Math.floor((x - R + half) / cell)), i1 = Math.min(N - 1, Math.ceil((x + R + half) / cell));
    const j0 = Math.max(0, Math.floor((z - R + half) / cell)), j1 = Math.min(N - 1, Math.ceil((z + R + half) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const wx = -half + i * cell - x, wz = -half + j * cell - z;
      const lx = Math.abs(wx * c - wz * s), lz = Math.abs(wx * s + wz * c);
      const k = 1 - THREE.MathUtils.smoothstep(Math.max(lx - hx, lz - hz, 0), 0, margin);
      if (k > 0) D.H[j * N + i] += (y - D.H[j * N + i]) * k;
    }
  };
  const meanGround = (x, z, hx, hz) => {
    let s = 0, n = 0;
    for (let a = -1; a <= 1; a += 0.5) for (let b = -1; b <= 1; b += 0.5) { s += world.groundHeight(x + a * hx, z + b * hz); n++; }
    return s / n;
  };
  // ---- the layout. Every building is drawn instanced (one draw per part per kind), so a walled town of
  // sixty houses costs little more than one; yaw 0 = the front (and door) faces +z
  const things = [];
  const place = (name, x, z, yaw, y, sc = 1) => {
    const S = H[name]; if (!S || !src[name]) return null;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(sc, 1, sc));
    const t = { name, x, y, z, yaw, S, m, cos: Math.cos(yaw), sin: Math.sin(yaw), open: 0, want: 0 };
    things.push(t); return t;
  };
  const Z = world.meta.zones || {};
  const [cx, cz] = Z.village || [130, 190];
  // ---- Vaelhaven: a square in the middle; five winding cobbled streets out from it, lined both sides with houses
  // facing the street, each house on its own levelled ground (the town follows the hills); a ring of walls with
  // towers and a gate where the main street leaves; the outpost's few houses on their own
  const TAU = Math.PI * 2, PI = Math.PI;
  let rs = 1234; const rnd = () => { rs = (rs * 16807) % 2147483647; return rs / 2147483647; };
  const RW = 150, SQ = 19;
  const W = (S) => (H[S]?.half[0] || 3.1);
  const G = (x, z) => world.groundHeight(x, z);
  const slope = (x, z) => { const e = 2; return Math.hypot(G(x + e, z) - G(x - e, z), G(x, z + e) - G(x, z - e)) / (2 * e); };
  const occupied = [];
  const free = (x, z, r) => G(x, z) > 1.7 && slope(x, z) < 0.42 && occupied.every((o) => Math.hypot(o.x - x, o.z - z) > o.r + r);
  const y0 = meanGround(cx, cz, SQ, SQ);
  level(cx, cz, 0, SQ, SQ, y0, 10);
  occupied.push({ x: cx, z: cz, r: SQ + 2 });
  place('Town_Paving', cx, cz, 0, y0, (SQ + 2) / 60);
  // warm sandstone cobbles (the kit's grey ones read cold and wet)
  src['Town_Paving']?.traverse((c) => { if (c.isMesh) for (const m of [].concat(c.material)) { m.color?.set(0xe2cfa8); if ('roughness' in m) m.roughness = 0.95; } });
  // the square's furniture
  place('Town_Fountain', cx, cz, 0, y0); place('Town_Well', cx - 10, cz + 7, 0.3, y0);
  for (const [dx, dz, yaw, nm] of [[-6, -8.5, 0, 'Town_Stall'], [6, -8.5, 0, 'Town_Stall_G'], [-6, 9, PI, 'Town_Stall_G'], [8, 9, PI, 'Town_Stall']]) place(nm, cx + dx, cz + dz, yaw, y0);
  for (const [dx, dz] of [[-14, -12], [14, -12], [-14, 12], [14, 12]]) place('Town_LampPost', cx + dx, cz + dz, dz < 0 ? 0 : PI, y0);
  // the streets: from the square's edge, wandering outward until the ground drops to the sea or the wall
  const streets = [];
  const a0 = rnd() * TAU;
  for (let k = 0; k < 5; k++) {
    let a = a0 + (k * TAU) / 5 + (rnd() - 0.5) * 0.4;
    let x = cx + Math.cos(a) * (SQ + 1), z = cz + Math.sin(a) * (SQ + 1);
    const pts = [[x, z]];
    for (let st = 0; st < 18; st++) {
      a += (rnd() - 0.5) * 0.3;
      const nx = x + Math.cos(a) * 8, nz = z + Math.sin(a) * 8;
      if (G(nx, nz) < 1.9 || slope(nx, nz) > 0.4 || Math.hypot(nx - cx, nz - cz) > RW - 14) break;
      x = nx; z = nz; pts.push([x, z]);
    }
    if (pts.length > 2) streets.push(pts);
  }
  // the buildings round the square: the tavern, the bakery, the turret, the clock tower, facing in
  const round = ['Town_Tavern', 'Town_Bakery', 'Town_Turret', 'Town_Clock', 'Town_House3_B', 'Town_House_C'];
  round.forEach((nm, i) => {
    const a = a0 + TAU / 10 + (i * TAU) / round.length, d = SQ + 2 + (H[nm]?.half[1] || 4);
    const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    if (!free(x, z, 4)) return;
    const yaw = Math.atan2(cx - x, cz - z), y = meanGround(x, z, W(nm), 4);
    level(x, z, yaw, W(nm) + 0.6, (H[nm]?.half[1] || 4) + 0.6, y, 3); place(nm, x, z, yaw, y); occupied.push({ x, z, r: 5 });
  });
  // houses along both sides of every street, fronts to the street
  const KINDS = ['Town_House', 'Town_House_B', 'Town_House_C', 'Town_House3', 'Town_House3_B', 'Town_House', 'Town_Bakery', 'Town_House_B'];
  const along = (pts) => {           // resampled every 1 m: [x, z, tx, tz]
    const out = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], L = Math.hypot(x1 - x0, z1 - z0);
      for (let d = 0; d < L; d += 1) out.push([x0 + (x1 - x0) * d / L, z0 + (z1 - z0) * d / L, (x1 - x0) / L, (z1 - z0) / L]);
    }
    return out;
  };
  for (const pts of streets) {
    const P = along(pts);
    for (const side of [-1, 1]) {
      let d = 3 + rnd() * 3;
      while (d < P.length - 4) {
        const nm = KINDS[Math.floor(rnd() * KINDS.length)], w = W(nm), hz = H[nm]?.half[1] || 4.1;
        const [px, pz, tx, tz] = P[Math.min(P.length - 1, Math.floor(d + w))];
        const nx = -tz * side, nz = tx * side, off = 3.4 + hz;
        const x = px + nx * off, z = pz + nz * off;
        if (free(x, z, Math.max(w, hz) * 0.85)) {
          const yaw = Math.atan2(-nx, -nz), y = meanGround(x, z, w, hz);
          level(x, z, yaw, w + 0.5, hz + 0.5, y, 3); place(nm, x, z, yaw, y); occupied.push({ x, z, r: Math.max(w, hz) * 0.85 });
          if (rnd() < 0.15) { const lx = px + nx * 3.1, lz = pz + nz * 3.1; place('Town_LampPost', lx, lz, Math.atan2(-nx, -nz), G(lx, lz)); }
        }
        d += 2 * w + 0.4 + rnd() * 1.6;
      }
    }
  }
  // the wall: a ring of segments and towers on the hills round the town, the gate where the first street leaves
  const gateA = streets.length ? Math.atan2(streets[0][streets[0].length - 1][1] - cz, streets[0][streets[0].length - 1][0] - cx) : 0;
  const segA = (2 * 6.3) / RW;
  let k = 0;
  for (let a = 0; a < TAU - segA * 0.5; a += segA, k++) {
    const x = cx + Math.cos(a) * RW, z = cz + Math.sin(a) * RW;
    if (G(x, z) < 1.2) continue;                       // the sea is the wall on that side
    const dg = Math.abs(Math.atan2(Math.sin(a - gateA), Math.cos(a - gateA)));
    const yaw = -a + PI / 2, y = G(x, z);
    if (dg < segA * 0.6) { place('Town_Gate', x, z, yaw, y); continue; }
    place(k % 4 === 0 ? 'Town_WallTower' : 'Town_WallSeg', x, z, k % 4 === 0 ? 0 : yaw, y);
  }
  place('Town_Cart', cx + Math.cos(gateA) * (RW - 18), cz + Math.sin(gateA) * (RW - 18), gateA, G(cx + Math.cos(gateA) * (RW - 18), cz + Math.sin(gateA) * (RW - 18)));
  // the desert outpost: two houses and a well, each on its own levelled ground
  const o = Z.outpost || [160, -170];
  for (const [nm, dx, dz, yaw, hx, hz] of [['Town_House_B', 0, 0, 0.4, 3.1, 4.1], ['Town_House', 12, 7, -0.9, 3.1, 4.1], ['Town_Well', 5, 4, 0, 1.2, 1.2]]) {
    const y = meanGround(o[0] + dx, o[1] + dz, hx, hz);
    level(o[0] + dx, o[1] + dz, yaw, hx + 0.8, hz + 0.8, y);
    place(nm, o[0] + dx, o[1] + dz, yaw, y);
  }
  D.refresh({ height: true, mask: false });
  // the streets themselves: cobbled ribbons laid over the ground
  {
    const cob = src['Town_Paving'] ? (() => { let m = null; src['Town_Paving'].traverse((c) => { if (c.isMesh && !m) m = c.material; }); return m; })() : null;
    const smat = new THREE.MeshStandardMaterial({ map: cob?.map || null, color: 0xe2cfa8, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const pts of streets) {
      const P = along([[cx + (pts[0][0] - cx) * 0.6, cz + (pts[0][1] - cz) * 0.6], ...pts]), pos = [], uv = [], idx = [];
      P.forEach(([x, z, tx, tz], i) => {
        for (const s of [-1, 1]) { const px = x - tz * s * 3.0, pz = z + tx * s * 3.0; pos.push(px, G(px, pz) + 0.05, pz); uv.push(s * 1.5, i * 0.5); }
        if (i) { const b = (i - 1) * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
      });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      const m = new THREE.Mesh(g, smat); m.receiveShadow = true; group.add(m);
    }
  }
  // no grass on the square, the streets, under the houses and the wall
  const streetPts = streets.flatMap((pts) => along(pts));
  D.blockGrass = (x, z) => {
    const dx = x - cx, dz = z - cz, r = Math.hypot(dx, dz);
    if (r < SQ + 3) return true;
    if (Math.abs(r - RW) < 5) return true;
    if (r < RW + 10) for (const [px, pz] of streetPts) if (Math.abs(px - x) < 3.6 && Math.abs(pz - z) < 3.6) return true;
    for (const t of things) {
      if (t.S.flat || Math.abs(x - t.x) > 9 || Math.abs(z - t.z) > 9) continue;
      const ex = x - t.x, ez = z - t.z;
      if (Math.abs(ex * t.cos - ez * t.sin) < t.S.half[0] + 1.2 && Math.abs(ex * t.sin + ez * t.cos) < t.S.half[1] + 1.2) return true;
    }
    return false;
  };
  world.flora?.refresh?.();
  // ---- instanced drawing: one InstancedMesh per part of each kind; doors are their own instanced parts
  const kinds = new Map();
  for (const t of things) { if (!kinds.has(t.name)) kinds.set(t.name, []); kinds.get(t.name).push(t); }
  const instance = (srcObj, list, matFor) => {
    const out = [];
    srcObj.traverse((c) => {
      if (!c.isMesh) return;
      const im = new THREE.InstancedMesh(c.geometry, c.material, list.length);
      im.castShadow = true; im.receiveShadow = true;
      const local = c.matrixWorld.clone();
      list.forEach((t, i) => im.setMatrixAt(i, matFor(t).clone().multiply(local)));
      im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere();
      group.add(im); out.push({ im, local });
    });
    return out;
  };
  // the buildings do not move: everything but the windows (whose shader works in each house's own frame) is
  // baked into one mesh per material for each cluster (the town, the outpost) - a few dozen draws in all
  const merged = new Map();     // cluster:material -> geometries
  const clusterOf = (t) => (Math.hypot(t.x - cx, t.z - cz) < 175 ? 'town' : 'outpost');
  const winKinds = new Map();
  for (const [name, list] of kinds) {
    src[name].traverse((c) => {
      if (!c.isMesh) return;
      if (c.material === winMat) { if (!winKinds.has(name)) winKinds.set(name, true); return; }
      for (const t of list) {
        const g = c.geometry.clone().applyMatrix4(t.m.clone().multiply(c.matrixWorld));
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
        if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        if (!g.index) { const ix = new Uint32Array(g.attributes.position.count); for (let i = 0; i < ix.length; i++) ix[i] = i; g.setIndex(new THREE.BufferAttribute(ix, 1)); }
        g.morphAttributes = {};
        const key = clusterOf(t) + ':' + c.material.uuid;
        if (!merged.has(key)) merged.set(key, { mat: c.material, geos: [] });
        merged.get(key).geos.push(g);
      }
    });
  }
  for (const { mat, geos } of merged.values()) {
    const g = mergeGeometries(geos, false); if (!g) continue;
    for (const x of geos) x.dispose();
    const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; group.add(m);
  }
  // the windows, instanced per kind (just their glass)
  for (const [name, list] of kinds) {
    if (!winKinds.has(name)) continue;
    instance({ traverse: (f) => { src[name].traverse((o) => { if (o.isMesh && o.material === winMat) f(o); }); } }, list, (t) => t.m);
  }
  const doors = new Map();       // leaf name -> { parts, list }
  for (const t of things) if (t.S.leaf && src[t.S.leaf]) {
    if (!doors.has(t.S.leaf)) doors.set(t.S.leaf, { list: [] });
    const d = doors.get(t.S.leaf); t.doorIdx = d.list.length; d.list.push(t);
    t.hingeM = t.m.clone().multiply(new THREE.Matrix4().makeTranslation(...t.S.hinge));
  }
  for (const [leaf, d] of doors) d.parts = instance(src[leaf], d.list, (t) => t.hingeM);
  const _r = new THREE.Matrix4(), _m = new THREE.Matrix4();
  const setDoor = (t) => {
    const d = doors.get(t.S.leaf); if (!d) return;
    _r.makeRotationY(1.75 * THREE.MathUtils.smootherstep(t.open, 0, 1));
    for (const p of d.parts) { _m.copy(t.hingeM).multiply(_r).multiply(p.local); p.im.setMatrixAt(t.doorIdx, _m); p.im.instanceMatrix.needsUpdate = true; }
  };
  // ---- bunting strung across the main street and the square
  {
    const strings = [];
    strings.push([new THREE.Vector3(cx - 15, y0 + 8.5, cz - 15.3), new THREE.Vector3(cx + 15, y0 + 8.5, cz + 15.3)]);
    strings.push([new THREE.Vector3(cx + 15, y0 + 8.2, cz - 15.3), new THREE.Vector3(cx - 15, y0 + 8.2, cz + 15.3)]);
    const flags = [], ropes = [];
    const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-0.22, 0, 0, 0.22, 0, 0, 0, -0.42, 0], 3)); tri.computeVertexNormals();
    const cols = ['#b8322a', '#e3b23c', '#3e5a74', '#e6d6b4', '#4f7a4a'];
    for (const [a, b] of strings) {
      const L = a.distanceTo(b), n = Math.floor(L / 0.7), pts = [];
      for (let k = 0; k <= 24; k++) { const t = k / 24; pts.push(a.clone().lerp(b, t).add(new THREE.Vector3(0, -1.4 * 4 * t * (1 - t), 0))); }
      const curve = new THREE.CatmullRomCurve3(pts); ropes.push(new THREE.TubeGeometry(curve, 24, 0.015, 4));
      const dir = b.clone().sub(a).setY(0).normalize();
      for (let k = 1; k < n; k++) flags.push({ p: curve.getPoint(k / n), yaw: Math.atan2(dir.x, dir.z) - PI / 2, c: cols[k % cols.length] });
    }
    const fm = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.9 });
    patchMaterial(fm, D.textures.bake, D.half, { key: 'house', aoStrength: '0.0' });
    const fi = new THREE.InstancedMesh(tri, fm, flags.length);
    flags.forEach((f, i) => { fi.setMatrixAt(i, new THREE.Matrix4().compose(f.p, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.yaw), new THREE.Vector3(1, 1, 1))); fi.setColorAt(i, new THREE.Color(f.c)); });
    fi.computeBoundingSphere(); group.add(fi);
    for (const g of ropes) group.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 1 })));
  }
  // ---- sunbeams (interiors): shaft and floor-pool materials shared by every window, dimmed by night
  const beamU = { uK: { value: 1 }, uT: { value: 0 } };
  const shaftMat = new THREE.ShaderMaterial({
    uniforms: beamU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'attribute vec2 aE; varying vec2 vE; varying float vLen; varying vec3 vW; void main(){ vE = aE; vLen = uv.y; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float uK; uniform float uT; varying vec2 vE; varying float vLen; varying vec3 vW;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main(){
        float edge = smoothstep(0.0, 0.35, vE.x) * smoothstep(1.0, 0.65, vE.x) * smoothstep(0.0, 0.3, vE.y) * smoothstep(1.0, 0.7, vE.y);
        float along = smoothstep(0.0, 0.08, vLen) * (1.0 - vLen * 0.55);
        float shimmer = 0.85 + 0.15 * sin(uT * 0.7 + vW.x * 1.3 + vW.z * 0.9);
        gl_FragColor = vec4(vec3(1.0, 0.82, 0.55) * 0.16 * edge * along * shimmer * uK, 1.0); }`,
  });
  // the pool: soft-edged, crossed by the shadows of the glazing bars (two by three panes)
  const poolMat = new THREE.ShaderMaterial({
    uniforms: beamU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uK; varying vec2 vUv;
      void main(){ vec2 q = abs(vUv - 0.5) * 2.0; float soft = (1.0 - smoothstep(0.55, 1.0, q.x)) * (1.0 - smoothstep(0.5, 1.0, q.y));
        vec2 g = abs(fract(vec2(vUv.x * 2.0, vUv.y * 3.0)) - 0.5); float bars = smoothstep(0.42, 0.47, max(g.x, g.y) * 1.0);
        gl_FragColor = vec4(vec3(1.0, 0.78, 0.5) * 0.32 * soft * (1.0 - 0.75 * bars) * uK, 1.0); }`,
  });
  const moteMat = new THREE.ShaderMaterial({
    uniforms: beamU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float uT; attribute float aSeed; varying float vA;
      void main(){ vec3 p = position + vec3(sin(uT * 0.21 + aSeed * 7.0) * 0.18, sin(uT * 0.13 + aSeed * 3.0) * 0.25, cos(uT * 0.17 + aSeed * 5.0) * 0.18);
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = 3.0 * (2.5 / max(-mv.z, 0.5));
        vA = 0.5 + 0.5 * sin(uT * (0.6 + aSeed) + aSeed * 30.0); }`,
    fragmentShader: 'uniform float uK; varying float vA; void main(){ vec2 q = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.0, length(q)); gl_FragColor = vec4(vec3(1.0, 0.86, 0.6) * a * vA * 0.9 * uK, 1.0); }',
  });
  function addSunbeam(ob, W) {
    const c = new THREE.Vector3(W[0], W[1], W[2]), n = new THREE.Vector3(W[3], W[4], W[5]).normalize(), ww = W[6], hh = W[7];
    const side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), n).normalize();
    const dir = n.clone().multiplyScalar(0.62).add(new THREE.Vector3(0, -0.72, 0)).addScaledVector(side, 0.22).normalize();
    const L = (c.y + hh * 0.5) / -dir.y;
    // the window's rectangle, and the same pushed along the light to the floor: four faces
    const corner = (u, v) => c.clone().addScaledVector(side, (u - 0.5) * ww).add(new THREE.Vector3(0, (v - 0.5) * hh, 0)).addScaledVector(n, 0.03);
    const pos = [], uv = [], e = [], idx = [];
    const ring = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (let f = 0; f < 4; f++) {
      const [u0, v0] = ring[f], [u1, v1] = ring[(f + 1) % 4], base = pos.length / 3;
      for (const [u, v, t] of [[u0, v0, 0], [u1, v1, 0], [u1, v1, 1], [u0, v0, 1]]) {
        const p = corner(u, v).addScaledVector(dir, L * t);
        if (t === 1) p.y = Math.max(p.y, 0.02);
        pos.push(p.x, p.y, p.z); uv.push(0, t); e.push(u, v);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aE', new THREE.Float32BufferAttribute(e, 2)); g.setIndex(idx);
    const shaft = new THREE.Mesh(g, shaftMat); shaft.renderOrder = 26; shaft.frustumCulled = false; ob.add(shaft);
    // the pool of light where it lands
    const end = c.clone().addScaledVector(dir, (c.y) / -dir.y); end.y = 0.025;
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(ww * 1.05, hh * 1.25 / Math.max(0.5, -dir.y) * 0.75), poolMat);
    pool.rotation.x = -Math.PI / 2; pool.rotation.z = Math.atan2(side.x, side.z); pool.position.copy(end); ob.add(pool);
    // dust motes, drifting in the shaft
    const N = 70, mp = new Float32Array(N * 3), sd = new Float32Array(N);
    for (let i = 0; i < N; i++) { const p = corner(Math.random(), Math.random()).addScaledVector(dir, L * Math.random() * 0.9); mp.set([p.x, p.y, p.z], i * 3); sd[i] = Math.random(); }
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.BufferAttribute(mp, 3)); mg.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));
    const motes = new THREE.Points(mg, moteMat); motes.frustumCulled = false; motes.renderOrder = 27; ob.add(motes);
  }
  // ---- the interiors, side by side up in the sky over the town
  const rooms = {};
  let ix = cx - 30;
  for (const nm of Object.keys(I)) {
    const R = I[nm], s0 = src[nm]; if (!s0) continue;
    const ob = s0.clone(true); ob.position.set(ix + R.half[0], INT_Y, cz); inner.add(ob);
    rooms[nm] = { name: nm, R, ob, x: ix + R.half[0], y: INT_Y, z: cz };
    // generated furniture (blender/town.py leaves the built piece out where one exists): slots in room-local Blender
    // axes [name, x, y, yaw, 'h'|'len', size] -> three (x, 0, -y)
    for (const [gn, sx, sy, yaw, how, size] of R.gen || []) {
      const T = world.gen?.[gn]; if (!T) continue;
      const m = new THREE.Mesh(T.geo, T.mat);
      m.scale.setScalar(how === 'h' ? size / T.H : size / Math.max(T.size[0], T.size[1]));
      m.position.set(sx, 0.02, -sy); m.rotation.y = yaw; m.castShadow = m.receiveShadow = true; ob.add(m);
    }
    ix += R.half[0] * 2 + 12;
    // sunlight through each window: a slanting shaft of warm light, a pool of it on the floor, dust drifting in it
    for (const W of R.windows || []) addSunbeam(ob, W);
  }
  inner.visible = false;
  const lamp = new THREE.PointLight(0xffb36b, 0, 11, 2), hearth = new THREE.PointLight(0xff7a2a, 0, 8, 2);
  // the room lights live in the scene itself and are never hidden (dark when no room is open): three.js builds every
  // lit shader for the number of lights it can see, so a light coming or going recompiles them all (a long freeze)
  lamp.position.set(0, -500, 0); hearth.position.set(0, -500, 0);
  scene.add(lamp, hearth);

  const local = (h, p) => { const dx = p.x - h.x, dz = p.z - h.z; return { x: dx * h.cos - dz * h.sin, z: dx * h.sin + dz * h.cos }; };
  const toWorld = (h, lx, lz) => ({ x: h.x + lx * h.cos + lz * h.sin, z: h.z - lx * h.sin + lz * h.cos });
  const pushBox = (l, ox, oz, hx, hz, r) => {
    const px = l.x - ox, pz = l.z - oz, ex = hx + r - Math.abs(px), ez = hz + r - Math.abs(pz);
    if (ex <= 0 || ez <= 0) return false;
    if (ex < ez) l.x = ox + Math.sign(px || 1) * (hx + r); else l.z = oz + Math.sign(pz || 1) * (hz + r);
    return true;
  };
  const boxesOf = (S) => S.boxes || [[0, 0, S.half[0], S.half[1]]];
  let room = null, from = null, passing = null;
  // the spot in front of a door, facing it; the ring on the door's face; a spot inside the vestibule
  const doorSpot = (h) => { const d = h.S.door; const w = toWorld(h, d[0], d[1] + 0.25); return { x: w.x, y: h.y, z: w.z, yaw: h.yaw + PI }; };
  const doorRing = (h) => {
    const hg = h.S.hinge, wd = Math.abs(h.S.door[0] - hg[0]) * 2, a = 1.75 * THREE.MathUtils.smootherstep(h.open, 0, 1);
    const lx = hg[0] + Math.cos(a) * wd * 0.78, lz = hg[2] - Math.sin(a) * wd * 0.78 + 0.1;
    const w = toWorld(h, lx, lz); return new THREE.Vector3(w.x, h.y + 1.05, w.z);
  };
  const inDoor = (h, d) => { const w = toWorld(h, h.S.door[0], h.S.hinge[2] - d); return { x: w.x, y: h.y + 0.06, z: w.z }; };
  const inRoom = (r, x, z, py) => Math.abs(x - r.x) < r.R.half[0] + 0.6 && Math.abs(z - r.z) < r.R.half[1] + 0.6 && py > r.y - 4 && py < r.y + 8;

  return {
    group, inner, houses: things, rooms, INT_Y, center: [cx, cz], y0,
    // a piece of the kit, to stand somewhere else (the tailor's stall by the cloak stands)
    kit: (name) => src[name]?.clone(true),
    get inside() { return room; },
    get from() { return from; },
    // while the traveler walks through a doorway the house does not push them back out
    set passing(h) { passing = h; }, get passing() { return passing; },
    near(p) {
      if (room) {
        const e = room.R.exit, dx = p.x - (room.x + e[0]), dz = p.z - (room.z + e[2]);
        return Math.hypot(dx, dz) < 1.3 ? { kind: 'exit' } : null;
      }
      for (const h of things) {
        if (!h.S.interior || !rooms[h.S.interior] || Math.abs(p.x - h.x) > 12 || Math.abs(p.z - h.z) > 12) continue;
        const s = doorSpot(h);
        if (Math.hypot(p.x - s.x, p.z - s.z) < 1.4 && Math.abs(p.y - h.y) < 1.5) return { kind: 'enter', house: h, spot: s };
      }
      return null;
    },
    doorSpot, doorRing, inDoor,
    // swing a house's door (0 shut .. 1 open); it eases there in update()
    setDoor(h, k, now = false) { h.want = k; if (now) { h.open = k; setDoor(h); } },
    enter(h) {
      const r = rooms[h.S.interior]; room = r; from = h; inner.visible = true;
      const R = r.R, L = R.lights;
      const lp = L.find((l) => l[4] !== 'fire') || L[0], fp = L.find((l) => l[4] === 'fire');
      lamp.position.set(r.x + lp[0], r.y + lp[1], r.z + lp[2]);
      if (fp) hearth.position.set(r.x + fp[0], r.y + fp[1], r.z + fp[2]);
      h.want = 0; h.open = 0; setDoor(h);
      // in at the door, facing into the room
      const e = R.exit;
      return { x: r.x + e[0], y: r.y, z: r.z + e[2] - 0.3, yaw: R.spawnYaw, walk: [r.x + R.spawn[0], r.z + R.spawn[2]] };
    },
    leave() {
      const h = from; room = null; inner.visible = false;
      h.open = 1; h.want = 1; setDoor(h);
      const p = inDoor(h, 0.9), s = doorSpot(h);
      return { x: p.x, y: h.y, z: p.z, yaw: h.yaw, walk: [s.x + Math.sin(h.yaw) * 1.0, s.z + Math.cos(h.yaw) * 1.0], house: h };
    },
    floorAt(x, z, py) {
      if (room && inRoom(room, x, z, py ?? room.y)) return room.y;
      const dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz < (SQ + 2) * (SQ + 2) && (py ?? y0) < y0 + 3) return y0 + 0.06;
      return null;
    },
    collide(pos, r) {
      if (room) {
        const R = room.R, l = { x: pos.x - room.x, z: pos.z - room.z };
        const hx = R.half[0] - 0.2 - r, hz = R.half[1] - 0.2 - r;
        l.x = THREE.MathUtils.clamp(l.x, -hx, hx); l.z = THREE.MathUtils.clamp(l.z, -hz, hz);
        for (const [fx, fz, fr] of R.furn) {
          const dx = l.x - fx, dz = l.z - fz, d = Math.hypot(dx, dz), m = fr + r;
          if (d < m && d > 1e-5) { l.x = fx + dx / d * m; l.z = fz + dz / d * m; }
        }
        pos.x = room.x + l.x; pos.z = room.z + l.z;
        return;
      }
      for (const h of things) {
        const S = h.S; if (S.flat || h === passing || Math.abs(pos.x - h.x) > 16 || Math.abs(pos.z - h.z) > 16 || pos.y > h.y + (S.top || 6)) continue;
        const l = local(h, pos);
        let moved = false;
        if (S.round) {
          const d = Math.hypot(l.x, l.z), m = S.round + r;
          if (d < m && d > 1e-5) { l.x *= m / d; l.z *= m / d; moved = true; }
        } else for (const [ox, oz, hx, hz] of boxesOf(S)) moved = pushBox(l, ox, oz, hx, hz, r) || moved;
        if (moved) { const w = toWorld(h, l.x, l.z); pos.x = w.x; pos.z = w.z; }
      }
    },
    // the camera stays in the room; outside, it is kept out of the buildings (it comes in front of the wall)
    cameraClip(f, cam) {
      if (room) {
        const R = room.R, m = 0.3;
        cam.x = THREE.MathUtils.clamp(cam.x, room.x - R.half[0] + m, room.x + R.half[0] - m);
        cam.z = THREE.MathUtils.clamp(cam.z, room.z - R.half[1] + m, room.z + R.half[1] - m);
        cam.y = THREE.MathUtils.clamp(cam.y, room.y + 0.5, room.y + R.ceil - 0.45);
        return;
      }
      for (const h of things) {
        const S = h.S; if (S.flat || !S.top || S.top < 4 || Math.abs(cam.x - h.x) > 20 || Math.abs(cam.z - h.z) > 20 || cam.y > h.y + S.top) continue;
        for (const [ox, oz, bx, bz] of boxesOf(S)) {
          const hx = bx + 0.15, hz = bz + (cam.y > h.y + 3.2 && !S.boxes ? 0.75 : 0.15);
          const lc = local(h, cam); lc.x -= ox; lc.z -= oz; if (Math.abs(lc.x) > hx || Math.abs(lc.z) > hz) continue;
          const lf = local(h, f); lf.x -= ox; lf.z -= oz; if (Math.abs(lf.x) < hx && Math.abs(lf.z) < hz) continue;
          let t = 1;
          const dx = lc.x - lf.x, dz = lc.z - lf.z;
          for (const [p, d, e, isX] of [[lf.x, dx, hx, true], [lf.z, dz, hz, false]]) {
            if (Math.abs(d) < 1e-6) continue;
            const tt = ((d > 0 ? -e : e) - p) / d;
            if (tt > 0 && tt < t) { const q = isX ? lf.z + dz * tt : lf.x + dx * tt, qe = isX ? hz : hx; if (Math.abs(q) <= qe + 1e-3) t = tt; }
          }
          t = Math.max(0, t - 0.04);
          cam.x = f.x + (cam.x - f.x) * t; cam.y = f.y + (cam.y - f.y) * t; cam.z = f.z + (cam.z - f.z) * t;
        }
      }
    },
    update(dt, player, glow = 0) {
      // out of sight of the town and the outpost: none of it is drawn
      const near = (x, z, r) => (player.x - x) ** 2 + (player.z - z) ** 2 < r * r;
      group.visible = !room && (near(cx, cz, 420) || near(o[0], o[1], 300));
      const t = performance.now() * 0.001;
      const fl = 0.8 + 0.2 * Math.sin(t * 9.1) * Math.sin(t * 4.3) + 0.08 * Math.sin(t * 17);
      for (const m of fireMats) m.emissiveIntensity = 3.2 * fl;
      winMat.uniforms.uLit.value = glow;
      for (const m of winIn) m.emissiveIntensity = 0.15 + 1.0 * (1 - glow);
      for (const m of lampMats) m.emissiveIntensity = room ? 1.8 : 0.15 + 2.2 * glow;
      lamp.intensity = room ? 16 : 0;
      // the sunbeams: by day full, at dusk fading, none at night
      beamU.uT.value = t; beamU.uK.value = 1 - glow;
      hearth.intensity = room ? 10 * fl : 0;
      // doors ease toward where they are wanted (opening quick, closing slower)
      for (const h of things) if (h.S.leaf && Math.abs(h.want - h.open) > 1e-3) {
        h.open += Math.sign(h.want - h.open) * Math.min(Math.abs(h.want - h.open), dt * (h.want > h.open ? 1.5 : 0.9));
        setDoor(h);
      }
    },
  };
}
