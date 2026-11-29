import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { patchMaterial, atmUniforms, ATM_GLSL } from './atmosphere.js';

// The airship: a ship you can board by its rope ladder, walk around on while it flies, and pilot from
// the wheel. Model from blender/airship.py, cargo from the shared props library (blender/props.py).
//
// Ship-local frame (three.js): +x = bow, +y = up, +z = starboard. Numbers below come from airship.py
// (Blender x, y, z -> three x, z, -y).
const DECK_Y = 8.85, KEEL_Y = 5.9;
const HULL_X0 = -6.8, HULL_X1 = 7.8;
const HULL_W = [[0, 0.62], [0.04, 0.88], [0.10, 1.12], [0.18, 1.38], [0.28, 1.63], [0.40, 1.81], [0.52, 1.90], [0.62, 1.90], [0.72, 1.82], [0.80, 1.66], [0.87, 1.42], [0.92, 1.14], [0.96, 0.78], [0.99, 0.34], [1, 0.02]];
const CAB = { x0: -6.15, x1: -1.45, z: 1.30, doorZ0: -0.875, doorZ1: 0.075 };
const WHEEL = new THREE.Vector3(-0.55, DECK_Y, 0);
const HELM = new THREE.Vector3(-1.15, DECK_Y, 0);
const LADDER_TOP = new THREE.Vector3(2.1, DECK_Y, -1.32);       // where you step off the ladder onto the deck
const LADDER_X = 2.1, LADDER_Z = -2.25;                        // the ladder hangs outside the port rail
const LADDER_Y0 = DECK_Y - 4.25, LADDER_Y1 = DECK_Y + 0.4;
const STACKS = [new THREE.Vector3(-14.35, 17.4 + 2.97, -1.18), new THREE.Vector3(-14.35, 17.4 + 2.97, 1.18)];
// cargo on the foredeck (prop name, x, z, scale, yaw)
const CARGO = [
  ['Prop_Barrel', 2.95, 1.28, 1.05, 0.3], ['Prop_Barrel', 3.75, 1.35, 1.0, 1.1], ['Prop_Keg', 3.35, 0.72, 1.0, 2.0],
  ['Prop_Barrel', 4.75, -1.2, 1.05, 2.0], ['Prop_Crate', 0.85, 1.22, 0.85, 0.15], ['Prop_Crate_Small', 0.75, -1.3, 1.0, -0.4],
  ['Prop_Crate_Long', 5.75, 1.05, 0.85, 0.08], ['Prop_Crate_Small', 5.55, -1.12, 1.0, 0.55], ['Prop_Sack', 6.55, -0.55, 1.0, 0.7],
  ['Prop_Sack', 6.2, 0.35, 0.9, 1.9], ['Prop_RopeCoil', 1.55, 1.25, 1.0, 0.4], ['Prop_Bucket', 6.9, 0.95, 1.0, 0.2], ['Prop_Chest', -1.05, 1.0, 0.9, Math.PI / 2],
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

export async function makeAirship(asset, scene, world, audio) {
  const loader = new GLTFLoader();
  const [gltf, props] = await Promise.all([loader.loadAsync(asset('models/airship.glb')), loader.loadAsync(asset('models/props.glb'))]);
  const bake = world.D.textures.bake, half = world.D.half;
  const fix = (root, key) => root.traverse((c) => {
    if (!c.isMesh) return;
    c.castShadow = true; c.receiveShadow = true;
    const m = c.material;
    if (m && m.isMeshStandardMaterial) {
      if (/glass|window/i.test(m.name)) { m.emissive = new THREE.Color(1.0, 0.62, 0.28); m.emissiveIntensity = 2.4; }
      patchMaterial(m, bake, half, { key, aoStrength: '0.0' });
    }
  });
  const model = gltf.scene; fix(model, 'airship');
  // Blender bow is +X, port is +Y -> after glTF: bow +X, up +Y, port -Z. That already matches our frame.
  const ship = new THREE.Group(); ship.name = 'AirshipRoot';
  const tilt = new THREE.Group(); ship.add(tilt); tilt.add(model);
  // shared props on the deck (they move with the gondola)
  const findIn = (root, n) => { let o = null; root.traverse((c) => { if (!o && c.name === n) o = c; }); return o; };
  const gondola = findIn(model, 'Gondola_Pivot');
  const deckParent = gondola || tilt;
  const colliders = [];
  for (const [name, x, z, s, yaw] of CARGO) {
    const src = findIn(props.scene, name); if (!src) continue;
    const o = src.clone(true); fix(o, 'prop');
    o.scale.setScalar(s); o.rotation.y = yaw;
    // props live in the ship's frame; the gondola pivot hangs at the envelope, so convert
    const p = new THREE.Vector3(x, DECK_Y, z);
    if (gondola) { gondola.updateMatrixWorld(true); model.updateMatrixWorld(true); }
    o.position.copy(p);
    if (gondola) { const inv = new THREE.Matrix4().copy(gondola.matrixWorld).invert(); const m = new THREE.Matrix4().makeTranslation(p.x, p.y, p.z); o.position.setFromMatrixPosition(inv.multiply(m)); }
    deckParent.add(o);
    const bb = new THREE.Box3().setFromObject(o);
    colliders.push({ x, z, r: Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) * 0.5 / Math.max(s, 0.01) * s * 0.85 + 0.05 });
  }
  scene.add(ship);
  const prop = findIn(model, 'Propeller');
  const door = findIn(model, 'Cabin_Door');
  let doorOpen = 0;
  const lanterns = []; model.traverse((c) => { if (/^Lantern_[A-Za-z]+$/.test(c.name)) lanterns.push({ o: c, a: 0, v: 0, base: c.rotation.x }); });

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
    throttle: 0, roll: 0, pitch: 0, piloted: false, t: 0, sway: new THREE.Vector2(), swayV: new THREE.Vector2(),
  };
  const prevMatrix = new THREE.Matrix4(), invMatrix = new THREE.Matrix4();
  const groundUnder = (x, z, yaw) => {
    let g = -1e9; const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const lx of [-6, -3, 0, 3, 6.5]) for (const lz of [-1.6, 0, 1.6]) {
      const wx = x + lx * c + lz * s, wz = z - lx * s + lz * c;
      g = Math.max(g, world.groundHeight(wx, wz), world.waterSurface ? Math.max(0, -1e9) : -1e9);
    }
    return g;
  };
  // moor just off the beach, west of the start, the ladder touching the sand
  const moor = { x: -175, z: 292, yaw: 0.12 };
  S.yaw = moor.yaw;
  S.pos.set(moor.x, groundUnder(moor.x, moor.z, moor.yaw) + 1.25 - KEEL_Y, moor.z);

  const api = {
    ship, S, DECK_Y,
    get matrix() { return ship.matrixWorld; },
    toLocal(p, out = new THREE.Vector3()) { return out.copy(p).applyMatrix4(invMatrix); },
    toWorld(p, out = new THREE.Vector3()) { return out.copy(p).applyMatrix4(ship.matrixWorld); },
    deckWorldY() { return this.toWorld(new THREE.Vector3(0, DECK_Y, 0)).y; },
    // deck surface under (x, z), or null when off the deck / far below it
    deckHeightAt(x, z, py) {
      const l = this.toLocal(new THREE.Vector3(x, py ?? this.deckWorldY(), z));
      if (l.x < HULL_X0 + 0.25 || l.x > HULL_X1 - 0.35) return null;
      if (Math.abs(l.z) > hullHalfWidth(l.x) - 0.12) return null;
      if (py !== undefined && py < this.deckWorldY() - 1.2) return null;
      return this.toWorld(new THREE.Vector3(l.x, DECK_Y, l.z)).y;
    },
    onDeck(p) { return this.deckHeightAt(p.x, p.z, p.y) !== null && Math.abs(p.y - this.deckWorldY()) < 0.6; },
    // push a walker (world position, radius) out of the cabin walls, the rails, the wheel, the cargo, the hull
    collide(pos, r) {
      const l = this.toLocal(pos);
      const dy = l.y - DECK_Y;
      if (dy > -0.4 && dy < 2.4) {
        // rails keep you aboard unless you jump over them
        if (dy < 0.9) {
          const hw = hullHalfWidth(THREE.MathUtils.clamp(l.x, HULL_X0 + 0.3, HULL_X1 - 0.4)) - 0.32;
          if (Math.abs(l.z) > hw && hw > 0) l.z = Math.sign(l.z) * hw;
          l.x = THREE.MathUtils.clamp(l.x, HULL_X0 + 0.45, HULL_X1 - 0.9);
        }
        // cabin walls as segments (door gap in the forward wall)
        const segs = [
          [CAB.x0, -CAB.z, CAB.x1, -CAB.z], [CAB.x0, CAB.z, CAB.x1, CAB.z], [CAB.x0, -CAB.z, CAB.x0, CAB.z],
          [CAB.x1, -CAB.z, CAB.x1, CAB.doorZ0], [CAB.x1, CAB.doorZ1, CAB.x1, CAB.z],
        ];
        if (doorOpen < 0.6) segs.push([CAB.x1, CAB.doorZ0, CAB.x1, CAB.doorZ1]);
        for (const [ax, az, bx, bz] of segs) {
          const abx = bx - ax, abz = bz - az; const t = THREE.MathUtils.clamp(((l.x - ax) * abx + (l.z - az) * abz) / (abx * abx + abz * abz), 0, 1);
          const cx = ax + abx * t, cz = az + abz * t; const dx = l.x - cx, dz = l.z - cz; const d = Math.hypot(dx, dz);
          if (d < r + 0.06 && d > 1e-5) { l.x = cx + dx / d * (r + 0.06); l.z = cz + dz / d * (r + 0.06); }
        }
        for (const c of [...colliders, { x: WHEEL.x, z: WHEEL.z, r: 0.28 }]) {
          const dx = l.x - c.x, dz = l.z - c.z, d = Math.hypot(dx, dz), m = c.r + r;
          if (d < m && d > 1e-5) { l.x = c.x + dx / d * m; l.z = c.z + dz / d * m; }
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
    ladderAt(s) { return this.toWorld(new THREE.Vector3(LADDER_X, THREE.MathUtils.lerp(LADDER_Y0, LADDER_Y1, s), LADDER_Z - 0.32)); },
    ladderFacing() { return S.yaw + Math.PI / 2 * 0 + Math.atan2(0, 1) + this.faceToward(new THREE.Vector3(0, 0, 1)); },
    faceToward(localDir) { const d = localDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), S.yaw); return Math.atan2(d.x, d.z); },
    helmWorld() { return this.toWorld(HELM.clone()); },
    wheelWorld() { return this.toWorld(WHEEL.clone()); },
    centerWorld() { return this.toWorld(new THREE.Vector3(0, 12.5, 0)); },
    // carry a passenger from the old ship pose to the new one
    carry(p) { const l = p.clone().applyMatrix4(new THREE.Matrix4().copy(prevMatrix).invert()); p.copy(l.applyMatrix4(ship.matrixWorld)); },
    yawDelta: 0,

    update(dt, input) {
      S.t += dt;
      prevMatrix.copy(ship.matrixWorld);
      const prevYaw = S.yaw;
      // ---- controls (only while someone holds the wheel)
      let steer = 0, climb = 0;
      if (S.piloted && input) {
        if (input.down('KeyW')) S.throttle = Math.min(1, S.throttle + dt * 0.45);
        if (input.down('KeyS')) S.throttle = Math.max(-0.35, S.throttle - dt * 0.45);
        steer = (input.down('KeyA') ? 1 : 0) - (input.down('KeyD') ? 1 : 0);
        climb = (input.down('KeyE') ? 1 : 0) - (input.down('KeyQ') ? 1 : 0);   // more hot air / vent it
      } else S.throttle *= Math.exp(-dt * 0.25);     // nobody at the wheel: the engine idles down
      const fwd = new THREE.Vector3(Math.cos(S.yaw), 0, -Math.sin(S.yaw));
      const speed = S.vel.dot(fwd);
      const target = S.throttle * 17;
      const acc = THREE.MathUtils.clamp(target - speed, -1.4, 1.1);
      S.vel.addScaledVector(fwd, acc * dt);
      // drift: sideways velocity bleeds away, but not instantly
      const side = new THREE.Vector3(fwd.z, 0, -fwd.x);
      S.vel.addScaledVector(side, -S.vel.dot(side) * Math.min(1, dt * 0.8));
      S.vel.multiplyScalar(Math.exp(-dt * 0.04));
      // turning: heavy, needs a little way on to bite
      const yawTarget = steer * 0.24 * (0.35 + 0.65 * Math.min(1, Math.abs(speed) / 6));
      S.yawRate += (yawTarget - S.yawRate) * Math.min(1, dt * 0.9);
      S.yaw += S.yawRate * dt;
      // altitude
      S.vy += ((climb * 4.0) - S.vy) * Math.min(1, dt * 0.7);
      S.pos.addScaledVector(S.vel, dt);
      S.pos.y += S.vy * dt;
      // keep the keel off the ground and the sea, and below the ceiling
      const floor = Math.max(groundUnder(S.pos.x, S.pos.z, S.yaw), 0) + 1.1 - KEEL_Y;
      if (S.pos.y < floor) { S.pos.y += (floor - S.pos.y) * Math.min(1, dt * 6); S.vy = Math.max(S.vy, 0); }
      S.pos.y = Math.min(S.pos.y, 1100);
      // gentle bob when hanging still
      const bob = Math.sin(S.t * 0.6) * 0.06 + Math.sin(S.t * 0.23) * 0.05;
      // bank into turns, nose follows climb and acceleration
      S.roll += ((-S.yawRate * Math.max(speed, 2) * 0.05) - S.roll) * Math.min(1, dt * 1.5);
      S.pitch += ((S.vy * 0.012 + acc * 0.01) - S.pitch) * Math.min(1, dt * 1.2);
      ship.position.set(S.pos.x, S.pos.y + bob, S.pos.z);
      ship.rotation.set(0, S.yaw, 0);
      tilt.rotation.set(THREE.MathUtils.clamp(S.roll, -0.12, 0.12), 0, THREE.MathUtils.clamp(S.pitch, -0.06, 0.06), 'YXZ');
      ship.updateMatrixWorld(true);
      invMatrix.copy(ship.matrixWorld).invert();
      api.yawDelta = S.yaw - prevYaw;
      // the gondola swings under the envelope against acceleration and turns
      if (gondola) {
        const f = new THREE.Vector2(-acc * 0.02 - S.vy * 0.004, S.yawRate * speed * 0.015);
        S.swayV.addScaledVector(f.sub(S.sway).multiplyScalar(3.5), dt); S.swayV.multiplyScalar(Math.exp(-dt * 0.9));
        S.sway.addScaledVector(S.swayV, dt);
        gondola.rotation.z = THREE.MathUtils.clamp(S.sway.x, -0.08, 0.08) + Math.sin(S.t * 0.9) * 0.006;
        gondola.rotation.x = THREE.MathUtils.clamp(S.sway.y, -0.08, 0.08) + Math.sin(S.t * 0.7 + 1) * 0.005;
      }
      if (prop) prop.rotation.x += dt * (2 + 26 * Math.abs(S.throttle));
      // the cabin door swings open when someone comes near and closes behind them
      if (door && api.walker) {
        const l = api.toLocal(api.walker);
        const near = Math.hypot(l.x - CAB.x1, l.z - (CAB.doorZ0 + CAB.doorZ1) / 2) < 2.0 && Math.abs(l.y - DECK_Y) < 1.5;
        doorOpen += ((near ? 1 : 0) - doorOpen) * Math.min(1, dt * 3.5);
        door.rotation.y = -1.75 * doorOpen * doorOpen * (3 - 2 * doorOpen);
      }
      for (const L of lanterns) { L.v += (-(L.a) * 8 - L.v * 0.5 + (S.sway.x - L.a) * 2 + Math.sin(S.t * 1.7 + L.o.id) * 0.2) * dt; L.a += L.v * dt; L.o.rotation.z = L.a; }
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
