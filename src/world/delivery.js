import * as THREE from 'three';
import { FX_LAYER } from '../render/post.js';

// Parcels. Waystones stand in the places of the land, each carved with its own glyph and with a basket of
// parcels at its foot. At one, F takes a parcel; its tag carries the glyph of the waystone it is for, and far off a
// pillar of light rises from that one (as the mountain's light does in Journey). Carry it there in your arms -
// weapons stowed, no casting - and F sets it in that basket. A scorpion's blow knocks it out of your arms; F at it
// picks it up again. Each parcel delivered makes the scarf burn a little brighter and the staff's well of mana
// a little deeper.
const V3 = THREE.Vector3;
// waystone glyphs: strokes in a unit square (y down)
const GLYPHS = [
  [[[0.5, 0.1], [0.5, 0.9]], [[0.2, 0.35], [0.8, 0.35]], [[0.3, 0.7], [0.5, 0.55], [0.7, 0.7]]],
  [[[0.2, 0.2], [0.8, 0.2], [0.5, 0.85], [0.2, 0.2]], [[0.5, 0.4], [0.5, 0.6]]],
  [[[0.25, 0.15], [0.25, 0.85]], [[0.75, 0.15], [0.75, 0.85]], [[0.25, 0.5], [0.75, 0.5]]],
  [[[0.5, 0.12], [0.85, 0.5], [0.5, 0.88], [0.15, 0.5], [0.5, 0.12]], [[0.5, 0.35], [0.5, 0.65]]],
  [[[0.2, 0.8], [0.5, 0.2], [0.8, 0.8]], [[0.35, 0.55], [0.65, 0.55]], [[0.5, 0.2], [0.5, 0.08]]],
  [[[0.15, 0.5], [0.85, 0.5]], [[0.3, 0.25], [0.5, 0.5], [0.3, 0.75]], [[0.7, 0.25], [0.5, 0.5], [0.7, 0.75]]],
  [[[0.5, 0.1], [0.5, 0.9]], [[0.5, 0.3], [0.8, 0.15]], [[0.5, 0.3], [0.2, 0.15]], [[0.5, 0.65], [0.75, 0.8]], [[0.5, 0.65], [0.25, 0.8]]],
  [[[0.2, 0.3], [0.5, 0.15], [0.8, 0.3], [0.8, 0.7], [0.5, 0.85], [0.2, 0.7], [0.2, 0.3]], [[0.5, 0.35], [0.5, 0.65]], [[0.35, 0.5], [0.65, 0.5]]],
];
function glyphTex(k, color = '#ffe2a6', size = 128, bg = null) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, size, size); }
  g.strokeStyle = color; g.lineCap = 'round'; g.lineJoin = 'round'; g.shadowColor = color;
  for (const [w, blur, a] of [[0.1, 0.12, 0.4], [0.055, 0.04, 1]]) {
    g.globalAlpha = a; g.lineWidth = size * w; g.shadowBlur = size * blur;
    for (const st of GLYPHS[k % GLYPHS.length]) { g.beginPath(); st.forEach(([x, y], i) => (i ? g.lineTo(x * size, y * size) : g.moveTo(x * size, y * size))); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function makeDelivery(scene, world, hero, { audio, score, fx } = {}) {
  const G = (x, z) => world.groundHeight(x, z);
  const zs = world.meta.zones || {};
  // ---- where the waystones stand: near each place, on level ground, clear of houses and water
  const want = [['village', 'the town'], ['outpost', 'the outpost'], ['berth', 'the berth'], ['beach', 'the beach'], ['pond', 'the pond'], ['forest', 'the forest'], ['mountain', 'the mountain'], ['props', 'the yard']];
  const flat = (x, z) => { const e = 1.5; return Math.hypot(G(x + e, z) - G(x - e, z), G(x, z + e) - G(x, z - e)) / (2 * e); };
  const clear = (x, z) => { if (G(x, z) < 1.2) return false; const p = new V3(x, 0, z); world.town?.collide?.(p, 1.6); world.props?.collide?.(p, 1.2); return Math.hypot(p.x - x, p.z - z) < 1e-3; };
  const spot = (cx, cz, toward) => {
    for (let r = 6; r < 220; r += 4) for (let k = 0; k < 16; k++) {
      const a = Math.atan2(toward[1] - cz, toward[0] - cx) + (k % 2 ? 1 : -1) * Math.floor((k + 1) / 2) * 0.39;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (flat(x, z) < 0.12 && clear(x, z)) return [x, z];
    }
    return [cx, cz];
  };
  const spawn = zs.spawn || [0, 14];
  // ---- shared pieces
  const stoneM = new THREE.MeshStandardMaterial({ color: 0xb9a07c, roughness: 0.92, flatShading: true });
  const capM = new THREE.MeshStandardMaterial({ color: 0x8f2a1f, roughness: 0.9, flatShading: true });
  const goldM = new THREE.MeshStandardMaterial({ color: 0xd7a646, roughness: 0.5, metalness: 0.3 });
  const wickerM = new THREE.MeshStandardMaterial({ color: 0x8a6237, roughness: 0.95 });
  const clothM = new THREE.MeshStandardMaterial({ color: 0xcdb38a, roughness: 0.95 });
  const twineM = new THREE.MeshStandardMaterial({ color: 0x6e4b2a, roughness: 0.9 });
  const pillarG = new THREE.CylinderGeometry(0.26, 0.38, 2.7, 6); pillarG.translate(0, 1.35, 0);
  const capG = new THREE.ConeGeometry(0.42, 0.6, 6); capG.translate(0, 2.98, 0);
  const ringG = new THREE.CylinderGeometry(0.3, 0.3, 0.08, 6); ringG.translate(0, 2.62, 0);
  const basketG = new THREE.CylinderGeometry(0.42, 0.34, 0.38, 12, 1, true); basketG.translate(0, 0.19, 0);
  const boxG = new THREE.BoxGeometry(0.46, 0.32, 0.36);
  const twineG1 = new THREE.BoxGeometry(0.47, 0.33, 0.03), twineG2 = new THREE.BoxGeometry(0.03, 0.33, 0.37);
  const makeParcel = (dest) => {
    const p = new THREE.Group();
    const b = new THREE.Mesh(boxG, clothM); b.castShadow = true; p.add(b);
    p.add(new THREE.Mesh(twineG1, twineM), new THREE.Mesh(twineG2, twineM));
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), new THREE.MeshStandardMaterial({ map: posts[dest].tagTex, emissiveMap: posts[dest].tagTex, emissive: 0xffd89a, emissiveIntensity: 0.6, transparent: true, roughness: 0.8 }));
    tag.position.set(0, 0.025, 0.187); p.add(tag);
    const tag2 = tag.clone(); tag2.position.set(0, 0.025, -0.187); tag2.rotation.y = Math.PI; p.add(tag2);
    p.userData.dest = dest;
    return p;
  };
  // ---- the beacon: a tall shaft of light over the waystone a carried parcel is for
  const beamM = new THREE.ShaderMaterial({
    uniforms: { uCol: { value: new THREE.Color(2.4, 1.8, 0.95) }, uA: { value: 0 }, uT: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform vec3 uCol; uniform float uA; uniform float uT; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ float f = abs(dot(normalize(vN), normalize(vV))); float core = pow(f, 3.0); float h = vUv.y; float a = core * (1.0 - h) * (1.0 - h) * smoothstep(0.0, 0.02, h) * (0.85 + 0.15 * sin(uT * 2.0 + h * 40.0)); gl_FragColor = vec4(uCol * a * uA, 1.0); }',
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 600, 16, 1, true).translate(0, 300, 0), beamM);
  beam.layers.set(FX_LAYER); beam.frustumCulled = false; beam.visible = false; beam.renderOrder = 27; scene.add(beam);
  // ---- the waystones
  const posts = [];
  want.forEach(([key, name], k) => {
    const z = zs[key]; if (!z) return;
    let c = z;
    if (key === 'mountain') { const d = Math.hypot(spawn[0] - z[0], spawn[1] - z[1]); c = [z[0] + (spawn[0] - z[0]) / d * 150, z[1] + (spawn[1] - z[1]) / d * 150]; }
    const [x, zz] = spot(c[0], c[1], spawn);
    const y = G(x, zz);
    const g = new THREE.Group(); g.position.set(x, y - 0.05, zz); g.rotation.y = Math.atan2(spawn[0] - x, spawn[1] - zz);
    const pillar = new THREE.Mesh(pillarG, stoneM), cap = new THREE.Mesh(capG, capM), ring = new THREE.Mesh(ringG, goldM);
    for (const m of [pillar, cap, ring]) { m.castShadow = true; m.receiveShadow = true; g.add(m); }
    const tex = glyphTex(k), tagTex = glyphTex(k, '#6e1f16', 128, '#e8d7b4');
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffc070, emissiveIntensity: 0.9, transparent: true, depthWrite: false, roughness: 0.8 }));
    plate.position.set(0, 1.85, 0.31); plate.rotation.x = -0.12; g.add(plate);
    const basket = new THREE.Mesh(basketG, wickerM); basket.position.set(0.75, 0, 0.35); basket.castShadow = true; g.add(basket);
    const pile = new THREE.Group(); pile.position.set(0.75, 0.34, 0.35); g.add(pile);
    // a strip of red cloth with a gold edge, hanging from the ring and stirring in the wind
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 1.1, 1, 6).translate(0, -0.55, 0), new THREE.MeshStandardMaterial({ color: 0x9a2b1f, roughness: 0.9, side: THREE.DoubleSide }));
    flag.position.set(-0.3, 2.6, 0); g.add(flag);
    scene.add(g);
    posts.push({ key, name, x, z: zz, y, g, plate, pile, flag, tex, tagTex, glyph: k, front: new V3(x, y, zz).add(new V3(Math.sin(g.rotation.y), 0, Math.cos(g.rotation.y)).multiplyScalar(1.4)) });
  });
  // a few parcels waiting in every basket
  const stock = (P) => { while (P.pile.children.length) P.pile.remove(P.pile.children[0]); for (let i = 0; i < 3; i++) { let d; do d = Math.floor(Math.random() * posts.length); while (posts[d] === P); const p = makeParcel(d); p.position.set((i - 1) * 0.12, i * 0.2, (i % 2) * 0.05); p.rotation.y = i * 0.7; p.scale.setScalar(0.75); P.pile.add(p); } };
  for (const P of posts) stock(P);

  const D = {
    posts, carrying: null, dropped: null, count: +(localStorage.getItem('fairway.deliveries') || 0), flash: 0,
    // what F would do here
    near(pos) {
      if (this.dropped && pos.distanceTo(this.dropped.position) < 1.6) return { kind: 'pickup' };
      for (const P of posts) {
        const d = Math.hypot(pos.x - P.x, pos.z - P.z);
        if (d > 2.6) continue;
        if (this.carrying && this.carrying.userData.dest === posts.indexOf(P)) return { kind: 'give', post: P };
        if (!this.carrying && !this.dropped) return { kind: 'take', post: P };
      }
      return null;
    },
    take(P) {
      const top = P.pile.children[P.pile.children.length - 1];
      const dest = top ? top.userData.dest : (posts.indexOf(P) + 1) % posts.length;
      if (top) P.pile.remove(top);
      if (!P.pile.children.length) stock(P);
      this.hold(makeParcel(dest));
      audio?.shot('cloth', { vol: 0.6, rate: 0.9 });
      return posts[dest];
    },
    hold(p) {
      this.carrying = p; p.position.set(0, 1.0, 0.34); p.rotation.set(0, 0, 0); p.scale.setScalar(1);
      hero.root.add(p);
    },
    give(P) {
      const p = this.carrying; if (!p) return;
      hero.root.remove(p); this.carrying = null;
      p.position.set(0, 0.25 + P.pile.children.length * 0.2, 0); p.scale.setScalar(0.75); P.pile.add(p);
      this.count++; localStorage.setItem('fairway.deliveries', String(this.count));
      this.flash = 1.5;
      // light pours out of the waystone; the score swells
      if (fx) {
        const c = new V3(P.x, P.y + 1.9, P.z);
        fx.ring(new V3(P.x, P.y + 0.1, P.z), 7, [2.4, 1.8, 0.8], 1.0); fx.flash(c, [1, 0.8, 0.5], 60, 0.8); fx.wave(c, 0.02, 1.0);
        for (let i = 0; i < 120; i++) { const a = Math.random() * 6.283, s = 1 + Math.random() * 4; fx.glowP({ p: c.clone(), v: new V3(Math.cos(a) * s, 1 + Math.random() * 5, Math.sin(a) * s), life: 1 + Math.random() * 1.5, size: [0.12, 0.02], col: [3, 2.2, 1, 1], col1: [1.5, 0.8, 0.2, 0], drag: 1.2 }); }
      }
      score?.wonder?.(); audio?.shot('cloth', { vol: 0.5, rate: 1.2 });
      this.onDeliver?.(this.count);
    },
    // knocked out of his arms: it tumbles to the ground in front of him
    drop(ctl) {
      const p = this.carrying; if (!p) return;
      hero.root.remove(p); this.carrying = null;
      const f = new V3(Math.sin(ctl.yaw), 0, Math.cos(ctl.yaw));
      p.position.copy(ctl.pos).add(new V3(0, 1.0, 0)).addScaledVector(f, 0.4);
      p.userData.v = new V3(f.x * 2.5 + (Math.random() - 0.5) * 2, 3, f.z * 2.5 + (Math.random() - 0.5) * 2);
      p.userData.spin = new V3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 8);
      scene.add(p); this.dropped = p;
      audio?.shot('gear', { vol: 0.5, rate: 0.7 });
    },
    pickUp() { const p = this.dropped; if (!p) return; scene.remove(p); this.dropped = null; this.hold(p); audio?.shot('cloth', { vol: 0.5 }); },
    update(dt, ctl, camera) {
      // carried: both hands on its sides
      if (this.carrying) {
        hero.handIK.L = { local: [0.25, 1.0, 0.3], w: 1, poleLocal: [0.8, 0.7, -0.4], parcel: true };
        hero.handIK.R = { local: [-0.25, 1.0, 0.3], w: 1, poleLocal: [-0.8, 0.7, -0.4], parcel: true };
        const b = Math.sin(performance.now() * 0.009) * 0.012 * Math.min(1, ctl.speed / 3);
        this.carrying.position.y = 1.0 + b;
      } else {
        if (hero.handIK.L?.parcel) hero.handIK.L = null;
        if (hero.handIK.R?.parcel) hero.handIK.R = null;
      }
      // dropped: falls, bounces, comes to rest on the ground
      const p = this.dropped;
      if (p && p.userData.v) {
        const v = p.userData.v; v.y -= 9.81 * dt;
        p.position.addScaledVector(v, dt);
        p.rotation.x += p.userData.spin.x * dt; p.rotation.y += p.userData.spin.y * dt; p.rotation.z += p.userData.spin.z * dt;
        const g = G(p.position.x, p.position.z) + 0.16;
        if (p.position.y < g) {
          p.position.y = g;
          if (Math.abs(v.y) < 1.2) { p.userData.v = null; p.rotation.x = Math.round(p.rotation.x / (Math.PI / 2)) * Math.PI / 2; p.rotation.z = Math.round(p.rotation.z / (Math.PI / 2)) * Math.PI / 2; }
          else { v.y = -v.y * 0.35; v.x *= 0.6; v.z *= 0.6; p.userData.spin.multiplyScalar(0.5); }
        }
      }
      // the beacon over the waystone the parcel is for (seen from afar; fades as you come close)
      const parcel = this.carrying || this.dropped;
      const dest = parcel ? posts[parcel.userData.dest] : null;
      beamM.uniforms.uT.value += dt;
      if (dest) {
        beam.visible = true; beam.position.set(dest.x, dest.y, dest.z);
        const d = Math.hypot(ctl.pos.x - dest.x, ctl.pos.z - dest.z);
        const want = THREE.MathUtils.smoothstep(d, 12, 60);
        const k = Math.max(1, d / 45); beam.scale.set(k, 1, k);      // as wide on the screen near or far
        beamM.uniforms.uA.value += (want - beamM.uniforms.uA.value) * Math.min(1, dt * 2);
      } else { beamM.uniforms.uA.value = Math.max(0, beamM.uniforms.uA.value - dt); beam.visible = beamM.uniforms.uA.value > 0.01; }
      // the waystones: the glyph breathes (the one you carry for burns), the cloth stirs
      const t = performance.now() * 0.001;
      for (const P of posts) {
        const on = dest === P;
        P.plate.material.emissiveIntensity = (on ? 2.2 : 0.7) + 0.25 * Math.sin(t * 1.3 + P.glyph);
        P.flag.rotation.z = 0.08 * Math.sin(t * 1.7 + P.glyph) + 0.05 * Math.sin(t * 3.1 + P.glyph * 2);
        P.flag.rotation.x = 0.1 * Math.sin(t * 1.2 + P.glyph * 0.7);
      }
      this.flash = Math.max(0, this.flash - dt);
    },
  };
  return D;
}
