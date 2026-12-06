import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { patchMaterial, atmUniforms, ATM_GLSL } from './atmosphere.js';

// The airship: a ship you can board by its rope ladder or from its landing stage, walk around on while it
// flies, and pilot from the wheel. Built from separate models (blender/airship.py -> public/models/airship/):
// the body, and the parts that move on it - door (hinged), wheel (turns with the helm), propeller (spins),
// lanterns (swing on their chains). The landing stage is blender/dock.py; cargo is the shared props library.
//
// Ship-local frame (three.js): +x = bow, +y = up, +z = starboard (port is -z).
const DECK_Y = 8.85, KEEL_Y = 5.9;
// the hulls the shipwright builds
export const HULLS = {
  wren: { name: 'Wren', line: 'Your first ship. Small, honest, slow.', scale: 1.0, speed: 1.0, price: 0 },
  heron: { name: 'Heron', line: 'A fifth bigger, white and blue, gold-banded; a quick and willing ship.', scale: 1.2, speed: 1.35, price: 450, env: '#b8cfe8', trim: '#2f5a8a', sail: '#dfe6ec' },
  leviathan: { name: 'Leviathan', line: 'Crimson and gold, two fifths bigger; lifts anything, crosses the sea in a day.', scale: 1.4, speed: 1.2, price: 1400, env: '#8a2a1e', trim: '#d6a446', sail: '#e8d9b0' },
};
const HULL_X0 = -6.8, HULL_X1 = 7.8;
const HULL_W = [[0, 0.62], [0.04, 0.88], [0.10, 1.12], [0.18, 1.38], [0.28, 1.63], [0.40, 1.81], [0.52, 1.90], [0.62, 1.90], [0.72, 1.82], [0.80, 1.66], [0.87, 1.42], [0.92, 1.14], [0.96, 0.78], [0.99, 0.34], [1, 0.02]];
const CAB = { x0: -6.15, x1: -1.45, z: 1.30, doorZ0: -0.875, doorZ1: 0.075 };
const WHEEL = new THREE.Vector3(0.1, DECK_Y, 0);
const HELM = new THREE.Vector3(-0.52, DECK_Y, 0);
const LADDER_TOP = new THREE.Vector3(3.0, DECK_Y, -1.25);       // where you stand on deck after climbing over
const LADDER_X = 3.0, LADDER_Z = -2.02;                        // rope plane of the ladder, outside the port gunwale
const LADDER_Y0 = DECK_Y - 4.25, LADDER_Y1 = DECK_Y - 0.9;     // the climber's feet: bottom rung .. top of the climb
const CLIMBER_Z = LADDER_Z - 0.27;
const LADDER_POSTS = [3.45, 2.53];                             // rail posts with grab irons (left hand, right hand)
// the rope ladder as built by blender/airship.py: 17 turned rungs from just under the gunwale down past the keel
const RUNG_TOP = DECK_Y + 0.02 - 0.28, RUNG_BOT = DECK_Y - 5.15 + 0.12, RUNGS = 17;
const LADDER = {
  x: LADDER_X, z: LADDER_Z, halfW: 0.25, n: RUNGS, r: 0.025, standZ: CLIMBER_Z, deckY: DECK_Y,
  sp: (RUNG_TOP - RUNG_BOT) / (RUNGS - 1),
  rungY: (i) => RUNG_BOT + i * ((RUNG_TOP - RUNG_BOT) / (RUNGS - 1)),   // i = 0 is the bottom rung
  hookY: DECK_Y + 0.03,                                                // top of the side ropes, where the iron hooks go over
  // grab irons: vertical bars on the rail posts either side (left hand, right hand)
  irons: { L: { x: LADDER_POSTS[0], y0: DECK_Y + 0.33, y1: DECK_Y + 0.82 }, R: { x: LADDER_POSTS[1], y0: DECK_Y + 0.33, y1: DECK_Y + 0.82 } },
  top: LADDER_TOP,
};
const GATE = { x0: 0.0, x1: 1.4 };                             // opening in the port rail for the gangplank
const DOCK_AT = new THREE.Vector3(0.7, DECK_Y, -1.92);         // the landing stage's ship-side edge, ship-local, at the berth
const STACKS = [new THREE.Vector3(-14.35, 17.4 + 2.97, -1.18), new THREE.Vector3(-14.35, 17.4 + 2.97, 1.18)];
// the deck is kept clear; the cargo (shared props library) is stowed in the hold: prop, x, z, scale, yaw
const CARGO = [
  ['Prop_Barrel', -4.1, 0.42, 1.0, 0.3], ['Prop_Barrel', -4.05, -0.4, 1.0, 1.2], ['Prop_Keg', -3.5, 0.75, 1.0, 2.0],
  ['Prop_Sack', -3.35, -0.85, 1.0, 0.7], ['Prop_Crate', -1.85, -0.95, 0.8, 0.1], ['Prop_Chest', -0.85, 1.08, 0.85, 0.05],
  ['Prop_Crate_Small', 0.35, -1.15, 0.9, 0.5], ['Prop_RopeCoil', 4.85, 0.55, 1.0, 0.4], ['Prop_Bucket', 4.9, -0.45, 1.0, 0.2],
];
export function hullHalfWidth(x) {
  const u = (x - HULL_X0) / (HULL_X1 - HULL_X0);
  if (u <= 0 || u >= 1) return 0;
  for (let i = 0; i < HULL_W.length - 1; i++) {
    const [u0, w0] = HULL_W[i], [u1, w1] = HULL_W[i + 1];
    if (u >= u0 && u <= u1) return w0 + (w1 - w0) * ((u - u0) / (u1 - u0));
  }
  return 0;
}
for (const s of ['L', 'R']) LADDER.irons[s].z = -(hullHalfWidth(LADDER.irons[s].x) - 0.06);
const smooth = (a, b, x) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// push point (x, z) out of segment a-b by radius r; returns the corrected [x, z] or null
function pushSeg(x, z, ax, az, bx, bz, r) {
  const abx = bx - ax, abz = bz - az; const t = THREE.MathUtils.clamp(((x - ax) * abx + (z - az) * abz) / (abx * abx + abz * abz), 0, 1);
  const cx = ax + abx * t, cz = az + abz * t; const dx = x - cx, dz = z - cz; const d = Math.hypot(dx, dz);
  if (d < r && d > 1e-5) return [cx + dx / d * r, cz + dz / d * r];
  return null;
}

export async function makeAirship(asset, scene, world, audio) {
  const loader = new GLTFLoader();
  const M = (n) => asset(`models/airship/${n}`);
  const [body, doorG, wheelG, propG, lanternG, props, dockG, parts, levTG, levLG] = await Promise.all([
    loader.loadAsync(M('body.glb')), loader.loadAsync(M('door.glb')), loader.loadAsync(M('wheel.glb')), loader.loadAsync(M('propeller.glb')),
    loader.loadAsync(M('lantern.glb')), loader.loadAsync(asset('models/props.glb')), loader.loadAsync(asset('models/dock.glb')),
    fetch(M('parts.json')).then((r) => r.json()), loader.loadAsync(M('lever_throttle.glb')), loader.loadAsync(M('lever_lift.glb')),
  ]);
  const bake = world.D.textures.bake, half = world.D.half;
  // the small parts ship without textures; they share the body's materials (matched by name)
  const shared = new Map(), lampMats = new Set(), flameMats = new Set();
  body.scene.traverse((c) => { if (c.isMesh) for (const m of [].concat(c.material)) shared.set(m.name, m); });
  const fix = (root, key, share = false) => root.traverse((c) => {
    if (!c.isMesh) return;
    c.castShadow = true; c.receiveShadow = true;
    if (share && shared.has(c.material.name)) { c.material = shared.get(c.material.name); return; }
    const m = c.material;
    if (m && m.isMeshStandardMaterial && !m.userData.fw) {
      m.userData.fw = true;
      // stylized glass: tinted, glossy, see-through; by day it only catches the sky, at night the candles light it
      if (/window/i.test(m.name)) { m.transparent = true; m.opacity = 0.3; m.depthWrite = false; m.roughness = 0.05; m.metalness = 0; m.color.setRGB(0.62, 0.78, 0.78); m.envMapIntensity = 1.4; }
      else if (/glass/i.test(m.name)) { m.transparent = true; m.opacity = 0.42; m.depthWrite = false; m.roughness = 0.06; m.metalness = 0; m.color.setRGB(0.95, 0.72, 0.42); m.envMapIntensity = 1.3; m.emissive = new THREE.Color(1.0, 0.62, 0.28); m.emissiveIntensity = 0.0; lampMats.add(m); }
      else if (/flame/i.test(m.name)) { m.color.setRGB(1, 0.8, 0.45); m.emissive = new THREE.Color(1.0, 0.6, 0.2); m.emissiveIntensity = 0; m.toneMapped = false; flameMats.add(m); }
      patchMaterial(m, bake, half, { key, aoStrength: '0.0' });
    }
  });
  fix(body.scene, 'airship');
  const ship = new THREE.Group(); ship.name = 'AirshipRoot';
  // which hull you own (bought from the shipwright): the same ship built bigger, finer and faster
  const hull = HULLS[localStorage.getItem('fairway.hull')] || HULLS.wren;
  ship.scale.setScalar(hull.scale);
  body.scene.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (m.name === 'Canvas Envelope' && hull.env) { m.color.set(hull.env); }
      if (m.name === 'Red Trim' && hull.trim) { m.color.set(hull.trim); }
      if (m.name === 'Sail Canvas' && hull.sail) { m.color.set(hull.sail); }
    }
  });
  const tilt = new THREE.Group(); ship.add(tilt); tilt.add(body.scene);
  const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
  const place = (gltf, at) => { const o = gltf.scene; fix(o, 'airship', true); o.position.copy(at); tilt.add(o); return o; };
  const door = place(doorG, v3(parts.door));
  const wheel = place(wheelG, v3(parts.wheel));
  const prop = place(propG, v3(parts.propeller));
  // the helm's levers: throttle (starboard, right hand) and the burner / vent (port, left hand)
  const levT = place(levTG, v3(parts.leverThrottle)), levL = place(levLG, v3(parts.leverLift));
  const KNOB = new THREE.Vector3(0, 0.46, 0);
  // lanterns: a pivot at the chain's eye, the chain scaled to length, the lamp hung at its end
  const lanternSrc = lanternG.scene; fix(lanternSrc, 'airship', true);
  const chainSrc = lanternSrc.getObjectByName('Lantern_Chain'), lampSrc = lanternSrc.getObjectByName('Lantern_Body');
  const makeLantern = (eye, L) => {
    const pivot = new THREE.Group(); pivot.position.copy(eye);
    const ch = chainSrc.clone(); ch.position.set(0, 0, 0); ch.scale.set(1, Math.max(0.01, L - 0.2), 1); pivot.add(ch);
    const lamp = lampSrc.clone(); lamp.position.set(0, -L, 0); pivot.add(lamp);
    return { o: pivot, L, ax: 0, az: 0, vx: 0, vz: 0, seed: Math.random() * 100 };
  };
  const lanterns = parts.lanterns.map((l) => { const L = makeLantern(v3(l.eye), l.chain); tilt.add(L.o); return L; });
  // ---- the hold (lower deck): floor, stair, hatch, posts (from airship.py via parts.json)
  const HOLD = parts.hold;
  const tableAt = (T, x) => { if (x <= T[0][0]) return T[0][1]; for (let i = 1; i < T.length; i++) if (x <= T[i][0]) { const [x0, a] = T[i - 1], [x1, b] = T[i]; return a + (b - a) * (x - x0) / (x1 - x0); } return T[T.length - 1][1]; };
  const holdW = (x) => tableAt(HOLD.hw, x), holdWMid = (x) => tableAt(HOLD.hwMid, x);
  const [HX0, HX1, HY] = HOLD.hatch, [STX0, STX1] = HOLD.stair;
  const stairY = (x) => DECK_Y - THREE.MathUtils.clamp((x - STX0) / (STX1 - STX0), 0, 1) * (DECK_Y - HOLD.floorY);
  const inHatch = (l) => l.x > HX0 && l.x < HX1 && Math.abs(l.z) < HY;
  // a warm lamp glow down there (the hold lanterns are the visible source)
  const holdLight = new THREE.PointLight(0xffb070, 4, 8, 2);
  holdLight.position.set(0.6, DECK_Y - 1.35, 0); tilt.add(holdLight);
  // cargo from the shared props library
  const colliders = [];
  const findIn = (root, n) => { let o = null; root.traverse((c) => { if (!o && c.name === n) o = c; }); return o; };
  for (const [name, x, z, s, yaw] of CARGO) {
    const src = findIn(props.scene, name); if (!src) continue;
    const o = src.clone(true); fix(o, 'prop');
    o.scale.setScalar(s); o.rotation.y = yaw; o.position.set(x, HOLD.floorY, z);
    tilt.add(o);
    const bb = new THREE.Box3().setFromObject(o);
    colliders.push({ x, z, r: Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) * 0.42 + 0.05 });
  }
  // a rope across the rail gate whenever the ship is not alongside its landing stage
  const ropeMat = shared.get('Hemp Rope') || new THREE.MeshStandardMaterial({ color: 0x8a7350 });
  const gateRope = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, GATE.x1 - GATE.x0, 6), ropeMat);
  gateRope.rotation.z = Math.PI / 2; gateRope.position.set((GATE.x0 + GATE.x1) / 2, DECK_Y + 0.82, -(hullHalfWidth(0.7) - 0.16));
  tilt.add(gateRope);
  scene.add(ship);
  let doorOpen = 0, wheelAngle = 0, wheelV = 0;
  const helmHold = { L: { k: null, t: 1, from: new THREE.Vector3() }, R: { k: null, t: 1, from: new THREE.Vector3() } };

  // ---------------------------------------------------------------- smoke from the stacks (world-space puffs)
  const SMOKE_N = 90;
  const sg = new THREE.InstancedBufferGeometry(); const quad = new THREE.PlaneGeometry(2, 2);
  sg.index = quad.index; sg.setAttribute('position', quad.getAttribute('position'));
  const sData = new Float32Array(SMOKE_N * 4), sAge = new Float32Array(SMOKE_N);
  const sAttr = new THREE.InstancedBufferAttribute(sData, 4); sAttr.setUsage(THREE.DynamicDrawUsage);
  sg.setAttribute('aP', sAttr); sg.instanceCount = SMOKE_N;
  const smokeMat = new THREE.ShaderMaterial({
    uniforms: { ...atmUniforms() }, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `attribute vec4 aP; varying vec2 vUv; varying float vA; varying vec3 vW;
      void main(){ float age = aP.w; float size = 0.6 + age * 2.6;
        vec3 r = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), u = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 p = aP.xyz + (r * position.x + u * position.y) * size; vUv = position.xy; vA = age < 0.0 ? 0.0 : (1.0 - age) * smoothstep(0.0, 0.08, age); vW = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `${ATM_GLSL}
      varying vec2 vUv; varying float vA; varying vec3 vW;
      void main(){ float d = length(vUv); float a = (1.0 - smoothstep(0.1, 1.0, d)) * vA * 0.32; if (a < 0.003) discard;
        vec3 c = mix(vec3(0.16, 0.15, 0.14), vec3(0.55, 0.53, 0.5), vA) * (uSunColor * 0.2 + skyColor(vec3(0, 1, 0)) * 0.7);
        gl_FragColor = vec4(applyAtmos(c, vW) * a, a); }`,
  });
  const smoke = new THREE.Mesh(sg, smokeMat); smoke.frustumCulled = false; smoke.renderOrder = 30;
  scene.add(smoke);
  for (let i = 0; i < SMOKE_N; i++) { sAge[i] = -1; sData[i * 4 + 3] = -1; }
  let smokeT = 0, smokeI = 0;
  const sVel = new Float32Array(SMOKE_N * 3);

  // ---------------------------------------------------------------- state + physics
  const S = {
    pos: new THREE.Vector3(), yaw: 0, vel: new THREE.Vector3(), yawRate: 0, vy: 0,
    throttle: 0, roll: 0, pitch: 0, piloted: false, t: 0,
    heat: 0.5, liftLever: 0, handT: 0, handL: 0,   // envelope heat (0.5 = hovers), the burner lever (-1 vent .. 1 burn), hands on the levers
  };
  const prevMatrix = new THREE.Matrix4(), invMatrix = new THREE.Matrix4(), prevVel = new THREE.Vector3(), accW = new THREE.Vector3();
  const groundUnder = (x, z, yaw) => {
    let g = -1e9; const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const lx0 of [-6, -3, 0, 3, 6.5]) for (const lz0 of [-1.6, 0, 1.6]) {
      const lx = lx0 * hull.scale, lz = lz0 * hull.scale;
      const wx = x + lx * c + lz * s, wz = z - lx * s + lz * c;
      g = Math.max(g, world.groundHeight(wx, wz));
    }
    return g;
  };
  // the berth: just off the beach west of the start, alongside its landing stage
  const moor = world.meta.moor || { x: 0, z: 0, yaw: 0 };
  S.yaw = moor.yaw;
  S.pos.set(moor.x, groundUnder(moor.x, moor.z, moor.yaw) + 1.25 - KEEL_Y * hull.scale, moor.z);
  const berth = { pos: S.pos.clone(), yaw: moor.yaw };
  let berthed = true, plankK = 1;

  // ---------------------------------------------------------------- the landing stage (static, in the world)
  const dock = new THREE.Group(); dock.name = 'LandingStage';
  fix(dockG.scene, 'dock');
  const dPlat = dockG.scene.getObjectByName('Dock_Platform'), dStairs = dockG.scene.getObjectByName('Dock_Stairs');
  const dPlank = dockG.scene.getObjectByName('Dock_Plank'), dEye = dockG.scene.getObjectByName('Dock_LampEye');
  dock.add(dockG.scene);
  ship.position.copy(S.pos); ship.rotation.set(0, S.yaw, 0); ship.updateMatrixWorld(true);
  dock.position.copy(DOCK_AT).applyMatrix4(ship.matrixWorld); dock.rotation.y = S.yaw;
  dock.updateMatrixWorld(true);
  const dockInv = dock.matrixWorld.clone().invert();
  const D_TOP = 0.10, D_X = 1.1, D_Z0 = -0.2, D_Z1 = -2.8, ST_W = 0.55, ST_H = 4.2, ST_RUN = 6.0;
  // fit the stairs to the sand at their foot
  let stK = 1;
  for (let i = 0; i < 4; i++) {
    const foot = new THREE.Vector3(0, 0, D_Z1 - ST_RUN * stK).applyMatrix4(dock.matrixWorld);
    const drop = dock.position.y + D_TOP - world.groundHeight(foot.x, foot.z);
    stK = THREE.MathUtils.clamp(drop / ST_H, 0.15, 2.5);
  }
  dStairs.scale.set(1, stK, stK);
  const plankHome = dPlank.position.clone();
  const dockLamp = makeLantern(new THREE.Vector3(0, 0, 0), 0.35); dEye.add(dockLamp.o);
  scene.add(dock);
  const dockLocal = (p) => p.clone().applyMatrix4(dockInv);
  // walking surface of the stage (world y) at (x, z), or null
  const dockHeightAt = (x, z, py) => {
    const l = dockLocal(new THREE.Vector3(x, py ?? dock.position.y, z));
    let y = null;
    if (Math.abs(l.x) <= D_X && l.z <= D_Z0 + 0.02 && l.z >= D_Z1) y = D_TOP;
    else if (Math.abs(l.x) <= 0.47 && l.z > D_Z0 && l.z < D_Z0 + 0.95 * plankK) y = D_TOP;              // the gangplank
    else if (Math.abs(l.x) <= ST_W + 0.02 && l.z < D_Z1 && l.z > D_Z1 - ST_RUN * stK) y = D_TOP - (D_Z1 - l.z) * (ST_H / ST_RUN);
    if (y === null) return null;
    if (py !== undefined && l.y < y - 1.3) return null;      // underneath it
    return dock.position.y + y;
  };
  const dockCollide = (pos, r) => {
    const l = dockLocal(pos);
    const onPlat = l.y > D_TOP - 0.7 && l.y < D_TOP + 2.2;
    const segs = [];
    if (onPlat) segs.push([-D_X, D_Z0, -D_X, D_Z1], [D_X, D_Z0, D_X, D_Z1], [-D_X, D_Z1, -0.62, D_Z1], [0.62, D_Z1, D_X, D_Z1],
      [-D_X, D_Z0, -0.5, D_Z0], [0.5, D_Z0, D_X, D_Z0]);
    if (l.z < D_Z1 + 0.3 && l.z > D_Z1 - ST_RUN * stK - 0.3) {
      const sy = D_TOP - (D_Z1 - l.z) * (ST_H / ST_RUN);
      if (l.y > sy - 0.7 && l.y < sy + 2.2) for (const sx of [-1, 1]) segs.push([sx * (ST_W + 0.06), D_Z1, sx * (ST_W + 0.06), D_Z1 - ST_RUN * stK]);
    }
    // posts (under the stage too), bollard, lamp post
    const circles = [[-1.08, -0.3, 0.13], [1.08, -0.3, 0.13], [-1.08, -2.7, 0.13], [1.08, -2.7, 0.13]];
    if (onPlat) circles.push([0.8, -0.65, 0.16]);
    let moved = false;
    for (const [ax, az, bx, bz] of segs) { const q = pushSeg(l.x, l.z, ax, az, bx, bz, r + 0.05); if (q) { [l.x, l.z] = q; moved = true; } }
    for (const [cx, cz, cr] of circles) { const dx = l.x - cx, dz = l.z - cz, d = Math.hypot(dx, dz), m = cr + r; if (d < m && d > 1e-5) { l.x = cx + dx / d * m; l.z = cz + dz / d * m; moved = true; } }
    if (moved) pos.copy(l.applyMatrix4(dock.matrixWorld));
  };

  const api = {
    ship, S, DECK_Y, dock, lanterns, ladder: LADDER,
    get matrix() { return ship.matrixWorld; },
    hull,
    get berthed() { return berthed; },
    toLocal(p, out = new THREE.Vector3()) { return out.copy(p).applyMatrix4(invMatrix); },
    toWorld(p, out = new THREE.Vector3()) { return out.copy(p).applyMatrix4(ship.matrixWorld); },
    deckWorldY() { return this.toWorld(new THREE.Vector3(0, DECK_Y, 0)).y; },
    // deck surface under (x, z), or null when off the deck / far below it
    deckHeightAt(x, z, py) {
      const l = this.toLocal(new THREE.Vector3(x, py ?? this.deckWorldY(), z));
      const Y = (y) => this.toWorld(new THREE.Vector3(l.x, y, l.z)).y;
      if (l.x < HULL_X0 + 0.25 || l.x > HULL_X1 - 0.35) return null;
      const below = py !== undefined && l.y < DECK_Y - 0.7;
      // the stair down through the hatch (a ramp under the treads); under its top end, the hold floor
      if (inHatch(l) && !(below && stairY(l.x) > l.y + 0.7)) return Y(stairY(l.x));
      if (below) {
        if (l.y < HOLD.floorY - 1.0) return null;
        return l.x > HOLD.x0 + 0.08 && l.x < HOLD.x1 - 0.08 && Math.abs(l.z) < holdW(l.x) ? Y(HOLD.floorY) : null;
      }
      if (Math.abs(l.z) > hullHalfWidth(l.x) - 0.12) return null;
      return Y(DECK_Y);
    },
    onDeck(p) { const h = this.deckHeightAt(p.x, p.z, p.y); return h !== null && Math.abs(p.y - h) < 0.6; },
    inHold(p) { const l = this.toLocal(p.clone()); return l.y < DECK_Y - 0.7 && l.y > HOLD.floorY - 0.5 && l.x > HOLD.x0 && l.x < HOLD.x1 && Math.abs(l.z) < holdWMid(l.x); },
    // the landing stage
    dockHeightAt,
    onDock(p) { const h = dockHeightAt(p.x, p.z, p.y); return h !== null && Math.abs(p.y - h) < 0.6; },
    // push a walker (world position, radius) out of the cabin walls, the rails, the wheel, the cargo, the hull
    collide(pos, r) {
      dockCollide(pos, r);
      const l = this.toLocal(pos);
      const dy = l.y - DECK_Y;
      if (Math.abs(l.x) > 30 || Math.abs(l.z) > 20) return;
      if (dy > -0.4 && dy < 2.4) {
        // rails keep you aboard unless you jump over them; the port gate is open when the gangplank is out
        if (dy < 0.9) {
          const hw = hullHalfWidth(THREE.MathUtils.clamp(l.x, HULL_X0 + 0.3, HULL_X1 - 0.4)) - 0.32;
          const gate = plankK > 0.9 && l.z < 0 && l.x > GATE.x0 + 0.2 && l.x < GATE.x1 - 0.2;
          if (Math.abs(l.z) > hw && hw > 0 && !gate && Math.abs(l.z) < hw + 0.6) l.z = Math.sign(l.z) * hw;
          if (Math.abs(l.z) < hw + 0.6) l.x = THREE.MathUtils.clamp(l.x, HULL_X0 + 0.45, HULL_X1 - 0.9);
        }
        // cabin walls as segments (door gap in the forward wall; the door leaf itself when shut or open)
        const segs = [
          [CAB.x0, -CAB.z, CAB.x1, -CAB.z], [CAB.x0, CAB.z, CAB.x1, CAB.z], [CAB.x0, -CAB.z, CAB.x0, CAB.z],
          [CAB.x1, -CAB.z, CAB.x1, CAB.doorZ0], [CAB.x1, CAB.doorZ1, CAB.x1, CAB.z],
        ];
        if (doorOpen < 0.6) segs.push([CAB.x1, CAB.doorZ0, CAB.x1, CAB.doorZ1]);
        else segs.push([CAB.x1, CAB.doorZ1, CAB.x1 - 0.9, CAB.doorZ1]);
        for (const [ax, az, bx, bz] of segs) { const q = pushSeg(l.x, l.z, ax, az, bx, bz, r + 0.06); if (q) [l.x, l.z] = q; }
        // the hatch: rails down both sides and across the fore end; the aft end is the way down
        if (dy > -0.3) for (const [ax, az, bx, bz] of [[HX0, -HY - 0.05, HX1, -HY - 0.05], [HX0, HY + 0.05, HX1, HY + 0.05], [HX1, -HY - 0.05, HX1, HY + 0.05]]) { const q = pushSeg(l.x, l.z, ax, az, bx, bz, r + 0.04); if (q) [l.x, l.z] = q; }
        for (const c of [{ x: WHEEL.x, z: WHEEL.z, r: 0.3 }, { x: parts.leverThrottle[0], z: parts.leverThrottle[2], r: 0.1 }, { x: parts.leverLift[0], z: parts.leverLift[2], r: 0.1 }]) {
          const dx = l.x - c.x, dz = l.z - c.z, d = Math.hypot(dx, dz), m = c.r + r;
          if (d < m && d > 1e-5) { l.x = c.x + dx / d * m; l.z = c.z + dz / d * m; }
        }
      }
      if (inHatch(l) && dy < -0.25 && dy > -2.4) {
        // in the stairwell: between its sides
        l.z = THREE.MathUtils.clamp(l.z, -HY + r * 0.6, HY - r * 0.6);
      } else if (dy <= -0.6 && l.y > HOLD.floorY - 0.5 && l.x > HOLD.x0 - 0.3 && l.x < HOLD.x1 + 0.3 && Math.abs(l.z) < holdWMid(l.x) + 0.3) {
        // in the hold: the hull's sides, the bulkheads, the posts, the cargo, and the space under the stair
        l.x = THREE.MathUtils.clamp(l.x, HOLD.x0 + r + 0.05, HOLD.x1 - r - 0.05);
        const hw = holdW(l.x) + 0.12 - r;
        if (Math.abs(l.z) > hw) l.z = Math.sign(l.z) * hw;
        for (const c of [...colliders, ...HOLD.posts.map(([x, z]) => ({ x, z, r: 0.12 }))]) {
          const dx = l.x - c.x, dz = l.z - c.z, d = Math.hypot(dx, dz), m = c.r + r;
          if (d < m && d > 1e-5) { l.x = c.x + dx / d * m; l.z = c.z + dz / d * m; }
        }
        if (l.x > HX0 - r && l.x < STX1 - 0.55 && Math.abs(l.z) < HY + r && stairY(l.x) > l.y + 0.7) {
          const out = HY + r; l.z = Math.sign(l.z || 1) * out;
        }
      } else if (dy <= -0.4 && l.y > KEEL_Y - 2.0) {
        // under the deck: the hull is solid, push sideways out of it
        const hw = hullHalfWidth(l.x) + r;
        if (l.x > HULL_X0 - r && l.x < HULL_X1 + r && Math.abs(l.z) < hw) l.z = Math.sign(l.z || 1) * hw;
      }
      pos.copy(this.toWorld(l));
    },
    // keep the camera out of the cabin walls; inside the cabin it stays inside
    cameraClip(focusW, camW) {
      const f = this.toLocal(focusW), c = this.toLocal(camW);
      const B = { x0: CAB.x0 - 0.12, x1: CAB.x1 + 0.12, y0: DECK_Y - 0.2, y1: DECK_Y + 2.55, z0: -CAB.z - 0.12, z1: CAB.z + 0.12 };
      const inside = f.x > CAB.x0 && f.x < CAB.x1 && Math.abs(f.z) < CAB.z && f.y > DECK_Y && f.y < DECK_Y + 2.4;
      if (f.y < DECK_Y - 0.3 && f.y > HOLD.floorY - 0.3 && f.x > HOLD.x0 && f.x < HOLD.x1 && Math.abs(f.z) < holdWMid(f.x)) {
        // in the hold: the camera stays in the hold
        c.x = THREE.MathUtils.clamp(c.x, HOLD.x0 + 0.25, HOLD.x1 - 0.25);
        const w = holdWMid(c.x) - 0.25; c.z = THREE.MathUtils.clamp(c.z, -w, w);
        c.y = THREE.MathUtils.clamp(c.y, HOLD.floorY + 0.4, DECK_Y - 0.25);
        camW.copy(this.toWorld(c)); return;
      }
      if (inside) {
        c.x = THREE.MathUtils.clamp(c.x, CAB.x0 + 0.25, CAB.x1 - 0.2); c.z = THREE.MathUtils.clamp(c.z, -CAB.z + 0.22, CAB.z - 0.22);
        c.y = THREE.MathUtils.clamp(c.y, DECK_Y + 0.5, DECK_Y + 2.15);
      } else {
        // slab test along focus -> camera
        const d = c.clone().sub(f); let t0 = 0, t1 = 1;
        for (const [o, dd, lo, hi] of [[f.x, d.x, B.x0, B.x1], [f.y, d.y, B.y0, B.y1], [f.z, d.z, B.z0, B.z1]]) {
          if (Math.abs(dd) < 1e-6) { if (o < lo || o > hi) { t0 = 2; break; } continue; }
          let a = (lo - o) / dd, b = (hi - o) / dd; if (a > b) [a, b] = [b, a];
          t0 = Math.max(t0, a); t1 = Math.min(t1, b);
        }
        if (t0 <= t1 && t0 > 0 && t0 < 1) c.copy(f).addScaledVector(d, Math.max(0.05, t0 - 0.04));
      }
      camW.copy(this.toWorld(c));
    },
    // interaction points (world positions)
    ladderBottom() { return this.toWorld(new THREE.Vector3(LADDER_X, LADDER_Y0 + 0.2, LADDER_Z)); },
    ladderTopDeck() { return this.toWorld(LADDER_TOP.clone()); },
    // the wheel: where each hand holds it. Hands keep their grip as it turns and change grips hand over hand
    helmGrips(dt) {
      wheel.updateMatrixWorld(true);
      const gripW = (k) => { const a = (k / 8) * Math.PI * 2 + Math.PI / 8; return wheel.localToWorld(new THREE.Vector3(-0.07, Math.sin(a) * 0.5, -Math.cos(a) * 0.5)); };
      const out = {};
      for (const [s, side] of [['L', -1], ['R', 1]]) {
        const home = this.toWorld(new THREE.Vector3(WHEEL.x - 0.12 - 0.07, parts.wheel[1] + 0.28, side * 0.40));
        const G = helmHold[s];
        let best = 0, bd = 1e9;
        for (let k = 0; k < 8; k++) { const d = gripW(k).distanceTo(home); if (d < bd) { bd = d; best = k; } }
        if (G.k === null) { G.k = best; G.t = 1; }
        else if (gripW(G.k).distanceTo(home) > 0.36 && best !== G.k) { G.from.copy(gripW(G.k)); G.k = best; G.t = 0; }
        G.t = Math.min(1, G.t + dt / 0.22);
        const p = gripW(G.k);
        if (G.t < 1) {   // let go, reach round, take the next grip: a little arc back toward the helmsman
          const lift = Math.sin(Math.PI * G.t);
          p.lerpVectors(G.from, p.clone(), smooth(0, 1, G.t)).add(new THREE.Vector3(-0.12 * lift, 0.05 * lift, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), S.yaw));
        }
        out[s] = p;
      }
      // a hand leaves the wheel for its lever while that lever is worked
      levT.updateMatrixWorld(true); levL.updateMatrixWorld(true);
      out.R = out.R.clone().lerp(levT.localToWorld(KNOB.clone()), smooth(0, 1, S.handT));
      out.L = out.L.clone().lerp(levL.localToWorld(KNOB.clone()), smooth(0, 1, S.handL));
      return out;
    },
    // lantern glass glow (0 by day, 1 at night)
    setLampGlow(k) {
      for (const m of lampMats) m.emissiveIntensity = 0.9 * k;
      // the candles are lit from dusk; the flame flickers a little
      const fl = 0.85 + 0.15 * Math.sin(performance.now() * 0.017) * Math.sin(performance.now() * 0.0063);
      for (const m of flameMats) { m.emissiveIntensity = 5.0 * k * fl; m.visible = k > 0.04; }
    },
    faceToward(localDir) { const d = localDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), S.yaw); return Math.atan2(d.x, d.z); },
    helmWorld() { return this.toWorld(HELM.clone()); },
    wheelWorld() { return this.toWorld(WHEEL.clone()); },
    centerWorld() { return this.toWorld(new THREE.Vector3(0, 12.5, 0)); },
    dockTopWorld() { return new THREE.Vector3(0, D_TOP, -1.5).applyMatrix4(dock.matrixWorld); },
    // carry a passenger from the old ship pose to the new one
    carry(p) { const l = p.clone().applyMatrix4(new THREE.Matrix4().copy(prevMatrix).invert()); p.copy(l.applyMatrix4(ship.matrixWorld)); },
    yawDelta: 0,

    update(dt, input) {
      S.t += dt;
      prevMatrix.copy(ship.matrixWorld);
      prevVel.copy(S.vel);
      const prevYaw = S.yaw;
      const fwd = new THREE.Vector3(Math.cos(S.yaw), 0, -Math.sin(S.yaw));
      let steer = 0, climb = 0, acc = 0;
      // ---- coming home: let go of the wheel near the landing stage and the ship eases into its berth
      const toB = berth.pos.clone().sub(S.pos), dB = Math.hypot(toB.x, toB.z);
      let yawErr = berth.yaw - S.yaw; yawErr = Math.atan2(Math.sin(yawErr), Math.cos(yawErr));
      // she only noses into her berth if you leave her near it with the way off her (slow, throttle back)
      if (S.piloted) S.homeOk = false;
      if (!S.piloted && dB < 70 && Math.hypot(S.vel.x, S.vel.z) < 2.5 && Math.abs(S.throttle) < 0.25) S.homeOk = true;
      const homing = !S.piloted && S.homeOk && dB < 70 && Math.abs(toB.y) < 60;
      if (S.piloted) berthed = false;
      if (homing) {
        const want = toB.clone().multiplyScalar(0.35); if (want.length() > 4) want.setLength(4);
        S.vel.lerp(new THREE.Vector3(want.x, 0, want.z), Math.min(1, dt * 0.9));
        S.vy += (THREE.MathUtils.clamp(toB.y * 0.4, -2, 2) - S.vy) * Math.min(1, dt * 0.9);
        S.yawRate += (THREE.MathUtils.clamp(yawErr * 0.4, -0.2, 0.2) - S.yawRate) * Math.min(1, dt * 1.2);
        S.throttle *= Math.exp(-dt * 0.8);
        if (dB < 0.06 && Math.abs(toB.y) < 0.05 && Math.abs(yawErr) < 0.004) { berthed = true; }
        if (berthed) { S.pos.copy(berth.pos); S.yaw = berth.yaw; S.vel.set(0, 0, 0); S.vy = 0; S.yawRate = 0; }
      } else {
        // ---- controls (only while someone holds the wheel)
        let useT = false;
        if (S.piloted && input) {
          if (input.down('KeyW')) S.throttle = Math.min(1, S.throttle + dt * 0.45);
          if (input.down('KeyS')) S.throttle = Math.max(-0.35, S.throttle - dt * 0.45);
          useT = input.down('KeyW') || input.down('KeyS');
          steer = (input.down('KeyA') ? 1 : 0) - (input.down('KeyD') ? 1 : 0);
          climb = (input.down('KeyE') ? 1 : 0) - (input.down('KeyQ') ? 1 : 0);   // burner lever forward / back
        }
        // nobody at the wheel: she keeps her way (the throttle stays where it was set) and her height
        S.handT += ((useT ? 1 : 0) - S.handT) * Math.min(1, dt * (useT ? 7 : 3));
        S.handL += ((climb ? 1 : 0) - S.handL) * Math.min(1, dt * (climb ? 7 : 3));
        // nobody may fly off while the gangplank is still out
        if (plankK > 0.05) { S.throttle = 0; climb = 0; steer = 0; }
        const speed = S.vel.dot(fwd);
        acc = THREE.MathUtils.clamp(S.throttle * 17 * hull.speed - speed, -1.4, 1.1 * hull.speed);
        S.vel.addScaledVector(fwd, acc * dt);
        // drift: sideways velocity bleeds away, but not instantly
        const side = new THREE.Vector3(fwd.z, 0, -fwd.x);
        S.vel.addScaledVector(side, -S.vel.dot(side) * Math.min(1, dt * 0.8));
        S.vel.multiplyScalar(Math.exp(-dt * 0.04));
        // turning: heavy, needs a little way on to bite
        const yawTarget = steer * 0.24 * (0.35 + 0.65 * Math.min(1, Math.abs(speed) / 6));
        S.yawRate += (yawTarget - S.yawRate) * Math.min(1, dt * 0.9);
      }
      // lift: the burner heats the envelope, the vent lets the heat out; she rises or sinks with that heat and
      // her own inertia, and with the burner idle the heat slowly settles back toward a hover
      S.liftLever += ((homing ? 0 : climb) - S.liftLever) * Math.min(1, dt * 5);
      S.heat += (0.11 * Math.max(S.liftLever, 0) - 0.16 * Math.max(-S.liftLever, 0)) * dt;
      S.heat += (0.5 - S.heat) * Math.min(1, dt * (homing ? 0.6 : 0.025));
      S.heat = THREE.MathUtils.clamp(S.heat, 0.08, 0.92);
      if (!homing) S.vy += ((S.heat - 0.5) * 6.5 - S.vy * 0.45) * dt;
      // the levers follow
      levT.rotation.z = -0.6 * S.throttle;
      levL.rotation.z = -0.5 * S.liftLever;
      if (!berthed) {
        S.yaw += S.yawRate * dt;
        S.pos.addScaledVector(S.vel, dt);
        S.pos.y += S.vy * dt;
        // keep the keel off the ground and the sea, and below the ceiling
        const floor = Math.max(groundUnder(S.pos.x, S.pos.z, S.yaw), 0) + 1.1 - KEEL_Y * hull.scale;
        if (S.pos.y < floor) { S.pos.y += (floor - S.pos.y) * Math.min(1, dt * 6); S.vy = Math.max(S.vy, 0); }
        S.pos.y = Math.min(S.pos.y, 1100);
      }
      // the gangplank runs out once she is tied up, and is drawn in before she leaves
      plankK = THREE.MathUtils.clamp(plankK + (berthed && !S.piloted ? 1 : -1) * dt * 1.2, 0, 1);
      if (S.piloted && plankK > 0) berthed = false;
      dPlank.position.copy(plankHome); dPlank.position.z -= 0.95 * (1 - plankK); dPlank.position.y += 0.05 * (1 - plankK);
      gateRope.visible = plankK < 0.5;
      // gentle bob when hanging free (none when tied up alongside)
      const free = 1 - plankK;
      const bob = (Math.sin(S.t * 0.6) * 0.06 + Math.sin(S.t * 0.23) * 0.05) * free;
      const speed = S.vel.dot(fwd);
      S.roll += ((-S.yawRate * Math.max(speed, 2) * 0.05) * free - S.roll) * Math.min(1, dt * 1.5);
      S.pitch += ((S.vy * 0.012 + acc * 0.01) * free - S.pitch) * Math.min(1, dt * 1.2);
      ship.position.set(S.pos.x, S.pos.y + bob, S.pos.z);
      ship.rotation.set(0, S.yaw, 0);
      tilt.rotation.set(THREE.MathUtils.clamp(S.roll, -0.12, 0.12), 0, THREE.MathUtils.clamp(S.pitch, -0.06, 0.06), 'YXZ');
      ship.updateMatrixWorld(true);
      invMatrix.copy(ship.matrixWorld).invert();
      api.yawDelta = S.yaw - prevYaw;
      // ---- moving parts
      prop.rotation.x += dt * (1.2 + 26 * Math.abs(S.throttle));
      wheelV += ((steer * 2.6 - wheelAngle) * 6 - wheelV * 4) * dt; wheelAngle += wheelV * dt;   // the wheel turns with the helm and comes back
      wheel.rotation.x = -wheelAngle;
      if (api.walker) {
        const l = api.toLocal(api.walker);
        const near = Math.hypot(l.x - CAB.x1, l.z - (CAB.doorZ0 + CAB.doorZ1) / 2) < 2.0 && Math.abs(l.y - DECK_Y) < 1.5;
        doorOpen += ((near ? 1 : 0) - doorOpen) * Math.min(1, dt * 3.5);
        door.rotation.y = 1.6 * doorOpen * doorOpen * (3 - 2 * doorOpen);    // swings in, about its hinge
      }
      // lanterns: pendulums. The ship's acceleration (in its own frame) and its tilt push them; a breeze keeps them alive
      accW.copy(S.vel).sub(prevVel).divideScalar(Math.max(dt, 1e-3));
      const aL = accW.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -S.yaw);
      const swingOne = (L, tx, tz, wind) => {
        const g = 9.81 / L.L;
        const n1 = Math.sin(S.t * 0.83 + L.seed) + Math.sin(S.t * 1.91 + L.seed * 2.3) * 0.5, n2 = Math.sin(S.t * 0.67 + L.seed * 1.7) + Math.sin(S.t * 1.37 + L.seed) * 0.5;
        L.vz += (g * (-tz - L.az) - aL.x / L.L - L.vz * 0.45 + n1 * wind) * dt;
        L.vx += (g * (-tx - L.ax) + aL.z / L.L - L.vx * 0.45 + n2 * wind) * dt;
        L.az = THREE.MathUtils.clamp(L.az + L.vz * dt, -0.7, 0.7); L.ax = THREE.MathUtils.clamp(L.ax + L.vx * dt, -0.7, 0.7);
        L.o.rotation.set(L.ax, 0, L.az);
      };
      const wind = 0.6 + 0.6 * Math.min(1, S.vel.length() / 12);
      for (const L of lanterns) swingOne(L, tilt.rotation.x, tilt.rotation.z, wind * Math.min(1, 1.3 / L.L));
      swingOne(dockLamp, 0, 0, 0.3);
      // smoke puffs
      smokeT -= dt;
      if (smokeT <= 0) {
        smokeT = 0.18 - 0.12 * Math.abs(S.throttle);
        for (const st of STACKS) {
          const w = api.toWorld(st.clone());
          sData.set([w.x, w.y, w.z, 0], smokeI * 4); sAge[smokeI] = 0;
          sVel.set([S.vel.x * 0.3 + (Math.random() - 0.5) * 0.4, 1.2 + Math.random() * 0.5, S.vel.z * 0.3 + (Math.random() - 0.5) * 0.4], smokeI * 3);
          smokeI = (smokeI + 1) % SMOKE_N;
        }
      }
      for (let i = 0; i < SMOKE_N; i++) {
        if (sAge[i] < 0) continue;
        sAge[i] += dt / 6.5;
        if (sAge[i] >= 1) { sAge[i] = -1; sData[i * 4 + 3] = -1; continue; }
        sData[i * 4] += (sVel[i * 3] + 1.6) * dt; sData[i * 4 + 1] += sVel[i * 3 + 1] * dt; sData[i * 4 + 2] += (sVel[i * 3 + 2] + 0.5) * dt;
        sVel[i * 3 + 1] *= Math.exp(-dt * 0.3);
        sData[i * 4 + 3] = sAge[i];
      }
      sAttr.needsUpdate = true;
    },
  };
  ship.position.copy(S.pos); ship.rotation.set(0, S.yaw, 0); ship.updateMatrixWorld(true);
  invMatrix.copy(ship.matrixWorld).invert(); prevMatrix.copy(ship.matrixWorld);
  return api;
}
