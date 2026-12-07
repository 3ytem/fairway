import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import * as THREE from 'three';
import { GLYPHS, glyphCanvas, strokeGlyph } from './glyphs.js';

// Parcels. Waystones stand in the places of the land, each carved with its own glyph. A parcel's tag bears the
// glyph of the waystone it is for - and nothing else says where that is: the map (M) shows every waystone's glyph
// where it stands. Find the tag's glyph on the map, and carry it there.
// Parcels come from the waystones' baskets and, better ones, from the counter in the Parcel House in the town,
// where three are offered at a time. They are not all alike:
//   letters    a tied bundle: light, you can run and jump with it
//   parcel     wrapped and tied
//   fragile    a straw-packed crate marked in red: a fall, a drop or a blow cracks it (three cracks and it is broken)
//   heavy      an iron-banded chest: you walk slowly, can neither run nor jump
//   urgent     sealed with red wax: a sand-glass runs (shown by its tag) - deliver it before the sand is out
// Each delivered pays threads (more for the hard ones; less if broken or late), which the tailor sews into cloaks
// (patterns, trims, dyes); and every delivery makes the scarf burn a little brighter and the staff's well deeper.
const V3 = THREE.Vector3;
export const KINDS = {
  letters:  { name: 'Letters', pay: 1, carry: 1.0 },
  parcel:   { name: 'Parcel', pay: 2, carry: 0.95 },
  fragile:  { name: 'Fragile', pay: 4, carry: 0.9, cracks: 3 },
  heavy:    { name: 'Heavy', pay: 4, carry: 0.6, noRun: true, noJump: true },
  urgent:   { name: 'Urgent', pay: 4, carry: 1.0, urgent: true },
};
const KIND_LIST = Object.keys(KINDS);

export function makeDelivery(scene, world, hero, { audio, score, fx } = {}) {
  const G = (x, z) => world.groundHeight(x, z);
  const zs = world.meta.zones || {};
  // ---- where the waystones stand: near each place, on level ground, clear of houses and water
  const want = [['village', 'the town'], ['outpost', 'the outpost'], ['berth', 'the berth'], ['beach', 'the beach'], ['pond', 'the pond'], ['forest', 'the forest'], ['mountain', 'the mountain'], ['props', 'the yard'], ['hoarfast', 'Hoarfast'], ['mothcroft', 'Mothcroft'], ['dusk', 'Dusk-of-Sails'], ['redhollow', 'Redhollow'], ['frostholm', 'Frostholm']];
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
  // ---- materials and shapes
  const M = {
    stone: new THREE.MeshStandardMaterial({ color: 0xb9a07c, roughness: 0.92, flatShading: true }),
    cap: new THREE.MeshStandardMaterial({ color: 0x8f2a1f, roughness: 0.9, flatShading: true }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd7a646, roughness: 0.5, metalness: 0.3 }),
    wicker: new THREE.MeshStandardMaterial({ color: 0x8a6237, roughness: 0.95 }),
    cloth: new THREE.MeshStandardMaterial({ color: 0xcdb38a, roughness: 0.95 }),
    paper: new THREE.MeshStandardMaterial({ color: 0xece0c4, roughness: 0.9 }),
    twine: new THREE.MeshStandardMaterial({ color: 0x6e4b2a, roughness: 0.9 }),
    crate: new THREE.MeshStandardMaterial({ color: 0xb0855a, roughness: 0.85, flatShading: true }),
    straw: new THREE.MeshStandardMaterial({ color: 0xd8b55e, roughness: 1 }),
    red: new THREE.MeshStandardMaterial({ color: 0xa8281c, roughness: 0.8 }),
    wax: new THREE.MeshStandardMaterial({ color: 0x9a1810, roughness: 0.35, metalness: 0.1 }),
    chest: new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.8, flatShading: true }),
    iron: new THREE.MeshStandardMaterial({ color: 0x3a3a3e, roughness: 0.5, metalness: 0.6 }),
  };
  const box = (w, h, d, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; return o; };
  const tagTex = GLYPHS.map((_, k) => { const t = new THREE.CanvasTexture(glyphCanvas(k, 128, '#6e1f16', '#e8d7b4', false)); t.colorSpace = THREE.SRGBColorSpace; return t; });
  const tagMats = tagTex.map((t) => new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 }));
  const tag = (dest, x, y, z, ry = 0, s = 0.15) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(s, s), tagMats[dest]); o.position.set(x, y, z); o.rotation.y = ry; return o; };
  // each kind its own shape (origin: its centre; it is carried at chest height)
  const rbox = (w, h, d, r, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), m); o.position.set(x, y, z); o.castShadow = true; return o; };
  const cyl = (r0, r1, h, m, x = 0, y = 0, z = 0, seg = 12) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), m); o.position.set(x, y, z); o.castShadow = true; return o; };
  const ball = (r, m, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => { const o = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 9), m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.castShadow = true; return o; };
  // each kind its own shape and character (origin: its centre; it is carried at chest height)
  const makeParcel = (dest, kind) => {
    const p = new THREE.Group();
    if (kind === 'letters') {
      // a bundle of envelopes, crossed with ribbon, a wax seal on the knot, a rolled letter tucked on top
      for (let i = 0; i < 5; i++) { const e = rbox(0.3, 0.035, 0.2, 0.008, M.paper, (i % 2) * 0.012 - 0.006, -0.07 + i * 0.034, (i % 3) * 0.008); e.rotation.y = (i - 2) * 0.05; p.add(e); }
      p.add(box(0.31, 0.18, 0.012, M.red, 0, 0, 0), box(0.012, 0.18, 0.21, M.red, 0, 0, 0));
      p.add(cyl(0.03, 0.03, 0.012, M.wax, 0, 0.1, 0, 14));
      const roll = cyl(0.022, 0.022, 0.26, M.paper, 0, 0.125, -0.05); roll.rotation.z = Math.PI / 2; p.add(roll);
      p.add(tag(dest, 0.08, 0.03, 0.106, 0, 0.09));
    } else if (kind === 'heavy') {
      // an iron-banded chest, domed lid, rivets, a padlock
      p.add(rbox(0.6, 0.3, 0.42, 0.02, M.chest, 0, -0.04, 0));
      const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.6, 16, 1, false, 0, Math.PI), M.chest); lid.rotation.z = Math.PI / 2; lid.rotation.y = Math.PI / 2; lid.scale.set(1, 1, 0.45); lid.position.y = 0.11; lid.castShadow = true; p.add(lid);
      for (const x of [-0.2, 0.2]) { p.add(box(0.05, 0.32, 0.44, M.iron, x, -0.04, 0)); const band = new THREE.Mesh(new THREE.TorusGeometry(0.212, 0.012, 6, 16, Math.PI), M.iron); band.rotation.y = Math.PI / 2; band.scale.set(1, 0.45, 1); band.position.set(x, 0.11, 0); p.add(band); }
      for (const x of [-0.27, -0.13, 0.13, 0.27]) for (const y of [-0.15, 0.06]) p.add(ball(0.009, M.gold, x, y, 0.213));
      p.add(rbox(0.07, 0.08, 0.025, 0.01, M.gold, 0, 0.02, 0.222)); const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 6, 12, Math.PI), M.iron); shackle.position.set(0, 0.06, 0.222); p.add(shackle);
      p.add(tag(dest, 0.16, -0.06, 0.216, 0, 0.12));
    } else if (kind === 'fragile') {
      // a slatted crate, straw spilling from the top, a glass painted on the side, rope handles
      for (let i = 0; i < 4; i++) { p.add(box(0.47, 0.075, 0.38, M.crate, 0, -0.135 + i * 0.09, 0)); }
      for (const x of [-0.22, 0.22]) for (const z of [-0.18, 0.18]) p.add(box(0.035, 0.38, 0.035, M.chest, x, 0, z));
      for (let k = 0; k < 14; k++) { const st = box(0.012, 0.1, 0.012, M.straw, (Math.sin(k * 7.3)) * 0.18, 0.2, (Math.cos(k * 3.1)) * 0.14); st.rotation.set(Math.sin(k) * 0.6, k, Math.cos(k * 2) * 0.6); p.add(st); }
      const glass = new THREE.Group(); glass.add(box(0.05, 0.05, 0.004, M.red, 0, 0.04, 0), box(0.008, 0.06, 0.004, M.red, 0, -0.01, 0), box(0.05, 0.008, 0.004, M.red, 0, -0.04, 0)); glass.position.set(-0.1, 0, 0.192); p.add(glass);
      for (const x of [-0.245, 0.245]) { const h = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.008, 6, 12, Math.PI), M.twine); h.rotation.y = Math.PI / 2; h.position.set(x, 0.05, 0); p.add(h); }
      p.add(tag(dest, 0.11, 0.0, 0.196, 0, 0.13)); p.add(tag(dest, 0, 0.0, -0.196, Math.PI, 0.13));
    } else if (kind === 'urgent') {
      // a leather courier's tube with brass caps, a red ribbon and a feather through it
      const t = cyl(0.085, 0.085, 0.5, M.chest, 0, 0, 0, 16); t.rotation.z = Math.PI / 2; p.add(t);
      for (const x of [-0.25, 0.25]) { const c = cyl(0.092, 0.092, 0.04, M.gold, x, 0, 0, 16); c.rotation.z = Math.PI / 2; p.add(c); }
      const rb = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.012, 6, 18), M.red); rb.rotation.y = Math.PI / 2; p.add(rb);
      const fe = ball(0.03, M.paper, 0.05, 0.12, 0.02, 0.6, 3, 0.2); fe.rotation.z = -0.5; p.add(fe);
      p.add(cyl(0.025, 0.025, 0.01, M.wax, 0, 0.09, 0.0, 12));
      p.add(tag(dest, -0.12, 0.0, 0.088, 0, 0.11));
    } else {
      // a soft bundle: cloth wrapped round it and knotted at the top in two ears
      p.add(rbox(0.44, 0.3, 0.34, 0.08, M.cloth));
      p.add(ball(0.05, M.cloth, 0, 0.17, 0, 1, 0.8, 1));
      for (const s of [-1, 1]) { const ear = ball(0.06, M.cloth, s * 0.06, 0.2, 0, 1.4, 0.45, 0.7); ear.rotation.z = s * 0.6; p.add(ear); }
      p.add(box(0.45, 0.31, 0.02, M.twine), box(0.02, 0.31, 0.35, M.twine));
      p.add(tag(dest, 0, 0.0, 0.172, 0, 0.14)); p.add(tag(dest, 0, 0.0, -0.172, Math.PI, 0.14));
    }
    p.userData = { dest, kind, cracks: 0, time: 0, limit: 0, late: false };
    return p;
  };
  // ---- the waystones
  const posts = [];
  want.forEach(([key, name], k) => {
    const z = zs[key]; if (!z) return;
    let c = z;
    if (key === 'mountain') { const d = Math.hypot(spawn[0] - z[0], spawn[1] - z[1]); c = [z[0] + (spawn[0] - z[0]) / d * 150, z[1] + (spawn[1] - z[1]) / d * 150]; }
    const [x, zz] = spot(c[0], c[1], spawn);
    const y = G(x, zz);
    const g = new THREE.Group(); g.position.set(x, y - 0.05, zz); g.rotation.y = Math.atan2(spawn[0] - x, spawn[1] - zz);
    const pillarG = new THREE.CylinderGeometry(0.26, 0.38, 2.7, 6); pillarG.translate(0, 1.35, 0);
    const capG = new THREE.ConeGeometry(0.42, 0.6, 6); capG.translate(0, 2.98, 0);
    const ringG = new THREE.CylinderGeometry(0.3, 0.3, 0.08, 6); ringG.translate(0, 2.62, 0);
    // the generated waystone (models/gen/waystone.glb) when there is one, else the simple pillar
    const WS = world.gen?.waystone;
    if (WS) { const o = new THREE.Mesh(WS.geo, WS.mat); o.scale.setScalar(3.2 / WS.H); o.castShadow = o.receiveShadow = true; g.add(o); }
    else for (const [geo, m] of [[pillarG, M.stone], [capG, M.cap], [ringG, M.gold]]) { const o = new THREE.Mesh(geo, m); o.castShadow = true; o.receiveShadow = true; g.add(o); }
    const tex = new THREE.CanvasTexture(glyphCanvas(k)); tex.colorSpace = THREE.SRGBColorSpace;
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffc070, emissiveIntensity: 0.9, transparent: true, depthWrite: false, roughness: 0.8 }));
    plate.position.set(0, 1.85, WS ? (WS.size[1] / 2) * (3.2 / WS.H) + 0.03 : 0.31); plate.rotation.x = -0.12; g.add(plate);
    const basketG = new THREE.CylinderGeometry(0.42, 0.34, 0.38, 12, 1, true); basketG.translate(0, 0.19, 0);
    const basket = new THREE.Mesh(basketG, M.wicker); basket.position.set(0.75, 0, 0.35); basket.castShadow = true; g.add(basket);
    const pile = new THREE.Group(); pile.position.set(0.75, 0.34, 0.35); g.add(pile);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 1.1, 1, 6).translate(0, -0.55, 0), new THREE.MeshStandardMaterial({ color: 0x9a2b1f, roughness: 0.9, side: THREE.DoubleSide }));
    flag.position.set(-0.3, 2.6, 0); g.add(flag);
    scene.add(g);
    posts.push({ key, name, x, z: zz, y, g, plate, pile, flag, glyph: k, front: new V3(x, y, zz).add(new V3(Math.sin(g.rotation.y), 0, Math.cos(g.rotation.y)).multiplyScalar(1.4)) });
  });
  const otherThan = (P) => { let d; do d = Math.floor(Math.random() * posts.length); while (posts[d] === P && posts.length > 1); return d; };
  const stock = (P) => { while (P.pile.children.length) P.pile.remove(P.pile.children[0]); for (let i = 0; i < 3; i++) { const p = makeParcel(otherThan(P), Math.random() < 0.5 ? 'parcel' : 'letters'); p.position.set((i - 1) * 0.12, i * 0.2, (i % 2) * 0.05); p.rotation.y = i * 0.7; p.scale.setScalar(0.75); P.pile.add(p); } };
  for (const P of posts) stock(P);
  // a fair time for an urgent parcel: the way there at a run, and a little over
  const limitFor = (from, to) => Math.round(Math.hypot(from.x - to.x, from.z - to.z) / 5.2 * 1.35 + 25);

  // ---- the little sign of what you carry: its tag's glyph, low on the screen; cracks; the sand-glass
  const hint = document.createElement('div');
  hint.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:4px;z-index:29;pointer-events:none;opacity:0;transition:opacity .8s;font:12px Georgia,serif;color:#f3ead6;letter-spacing:.14em;text-shadow:0 1px 6px #000';
  const hintC = document.createElement('canvas'); hintC.width = hintC.height = 96; hintC.style.cssText = 'width:48px;height:48px';
  const hintT = document.createElement('div');
  hint.append(hintC, hintT); document.body.appendChild(hint);
  const drawHint = (p, now) => {
    const g = hintC.getContext('2d'); g.clearRect(0, 0, 96, 96);
    const u = p.userData, K = KINDS[u.kind];
    // the ring: a sand-glass running down for an urgent one; three notches for a fragile one
    g.lineCap = 'round';
    if (K.urgent && u.limit) { const left = Math.max(0, 1 - u.time / u.limit); g.strokeStyle = 'rgba(243,234,214,0.25)'; g.lineWidth = 3; g.beginPath(); g.arc(48, 48, 42, 0, 7); g.stroke(); g.strokeStyle = left < 0.2 ? '#ff7a5a' : '#f3ead6'; g.beginPath(); g.arc(48, 48, 42, -Math.PI / 2, -Math.PI / 2 + left * Math.PI * 2); g.stroke(); }
    else { g.strokeStyle = 'rgba(243,234,214,0.35)'; g.lineWidth = 1.5; g.beginPath(); g.arc(48, 48, 42, 0, 7); g.stroke(); }
    if (K.cracks) for (let i = 0; i < K.cracks; i++) { const a = -Math.PI / 2 + (i - 1) * 0.35; g.fillStyle = i < u.cracks ? '#ff7a5a' : 'rgba(243,234,214,0.6)'; g.beginPath(); g.arc(48 + Math.cos(a) * 42, 48 + Math.sin(a) * 42, 4, 0, 7); g.fill(); }
    g.strokeStyle = '#f3ead6'; g.shadowColor = '#ffd89a'; g.shadowBlur = 8; strokeGlyph(g, posts[u.dest].glyph, 48, 48, 50, 0.08); g.shadowBlur = 0;
    hintT.textContent = (u.cracks >= (K.cracks || 99) ? 'broken ' : u.late ? 'late ' : '') + K.name.toLowerCase();
  };

  const D = {
    posts, carrying: null, dropped: null, offer: null, makeParcel,
    count: +(localStorage.getItem('fairway.deliveries') || 0), threads: +(localStorage.getItem('fairway.threads') || 0),
    // the Parcel House counter (set by main from the town's room)
    counterAt: null,
    // what F would do here
    near(pos) {
      if (this.dropped && pos.distanceTo(this.dropped.position) < 1.6) return { kind: 'pickup' };
      if (!this.carrying && !this.dropped && this.counterAt && pos.distanceTo(this.counterAt) < 1.6) return { kind: 'counter' };
      for (const P of posts) {
        const d = Math.hypot(pos.x - P.x, pos.z - P.z);
        if (d > 2.6) continue;
        if (this.carrying && this.carrying.userData.dest === posts.indexOf(P)) return { kind: 'give', post: P };
        if (!this.carrying && !this.dropped) return { kind: 'take', post: P };
      }
      return null;
    },
    // a waystone's basket: an ordinary parcel or letters
    take(P) {
      const top = P.pile.children[P.pile.children.length - 1];
      const dest = top ? top.userData.dest : otherThan(P), kind = top ? top.userData.kind : 'parcel';
      if (top) P.pile.remove(top);
      if (!P.pile.children.length) stock(P);
      this.hold(makeParcel(dest, kind), P);
      audio?.shot('cloth', { vol: 0.6, rate: 0.9 });
    },
    // the counter: three contracts to choose from (the better kinds)
    contracts() {
      const from = this.counterAt || new V3(posts[0].x, 0, posts[0].z);
      if (!this.offer) this.offer = [0, 1, 2].map((i) => { const kind = ['fragile', 'heavy', 'urgent', 'parcel', 'letters'][(Math.floor(Math.random() * 5) + i * 2) % 5]; const dest = Math.floor(Math.random() * posts.length); return { kind, dest, pay: KINDS[kind].pay, limit: KINDS[kind].urgent ? limitFor(from, posts[dest]) : 0 }; });
      return this.offer;
    },
    accept(i) {
      const o = this.contracts()[i]; if (!o) return;
      const p = makeParcel(o.dest, o.kind); p.userData.limit = o.limit;
      this.offer = null;
      this.hold(p, null);
      audio?.shot('cloth', { vol: 0.6, rate: 0.85 });
    },
    hold(p, from) {
      this.carrying = p; p.position.set(0, 1.0, 0.36); p.rotation.set(0, 0, 0); p.scale.setScalar(1);
      if (from && KINDS[p.userData.kind].urgent && !p.userData.limit) p.userData.limit = limitFor(from, posts[p.userData.dest]);
      hero.root.add(p);
    },
    payFor(p) {
      const u = p.userData, K = KINDS[u.kind];
      let pay = K.pay;
      if (K.cracks && u.cracks >= K.cracks) pay = Math.max(1, Math.floor(pay / 4));
      else if (K.cracks && u.cracks) pay = Math.max(1, pay - u.cracks);
      if (u.late) pay = Math.max(1, Math.floor(pay / 2));
      return pay;
    },
    give(P) {
      const p = this.carrying; if (!p) return;
      hero.root.remove(p); this.carrying = null;
      const pay = this.payFor(p);
      p.position.set(0, 0.25 + P.pile.children.length * 0.2, 0); p.scale.setScalar(0.75); P.pile.add(p);
      while (P.pile.children.length > 5) P.pile.remove(P.pile.children[0]);
      this.count++; this.threads += pay; this.onPaid?.(pay);
      localStorage.setItem('fairway.deliveries', String(this.count)); localStorage.setItem('fairway.threads', String(this.threads));
      this.paid = { n: pay, t: 3.5 };
      // light pours out of the waystone (more for a hard one), the score swells
      if (fx) {
        const c = new V3(P.x, P.y + 1.9, P.z), k = 0.6 + pay * 0.15;
        fx.ring(new V3(P.x, P.y + 0.1, P.z), 5 + pay * 1.5, [2.4, 1.8, 0.8], 1.0); fx.flash(c, [1, 0.8, 0.5], 40 * k, 0.8); fx.wave(c, 0.015 * k, 1.0);
        for (let i = 0; i < 60 + pay * 30; i++) { const a = Math.random() * 6.283, s = 1 + Math.random() * 4; fx.glowP({ p: c.clone(), v: new V3(Math.cos(a) * s, 1 + Math.random() * 5, Math.sin(a) * s), life: 1 + Math.random() * 1.5, size: [0.12, 0.02], col: [3, 2.2, 1, 1], col1: [1.5, 0.8, 0.2, 0], drag: 1.2 }); }
      }
      score?.wonder?.(); audio?.shot('cloth', { vol: 0.5, rate: 1.2 });
      this.onDeliver?.(this.count, pay);
    },
    // a crack in a fragile one (a drop, a blow, a hard landing)
    crack() {
      const p = this.carrying || this.dropped; if (!p) return;
      const u = p.userData, K = KINDS[u.kind]; if (!K.cracks || u.cracks >= K.cracks) return;
      u.cracks++; audio?.shot('m_icebreak', { vol: 0.35, rate: 1.6 });
      if (u.cracks >= K.cracks) { p.traverse((o) => { if (o.isMesh && o.material === M.crate) o.material = M.chest; }); audio?.shot('m_ice', { vol: 0.4, rate: 1.3 }); }
    },
    // knocked out of his arms: it tumbles to the ground in front of him
    drop(ctl) {
      const p = this.carrying; if (!p) return;
      hero.root.remove(p); this.carrying = null;
      const f = new V3(Math.sin(ctl.yaw), 0, Math.cos(ctl.yaw));
      p.position.copy(ctl.pos).add(new V3(0, 1.0, 0)).addScaledVector(f, 0.4);
      p.userData.v = new V3(f.x * 2.5 + (Math.random() - 0.5) * 2, 3, f.z * 2.5 + (Math.random() - 0.5) * 2);
      p.userData.spin = new V3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 8);
      scene.add(p); this.dropped = p; this.crack();
      audio?.shot('gear', { vol: 0.5, rate: 0.7 });
    },
    pickUp() { const p = this.dropped; if (!p) return; scene.remove(p); this.dropped = null; this.hold(p, null); audio?.shot('cloth', { vol: 0.5 }); },
    // what carrying does to his going (main gives these to the controller)
    carryMods() { const p = this.carrying; if (!p) return null; const K = KINDS[p.userData.kind]; return { carry: K.carry, noRun: !!K.noRun, noJump: !!K.noJump }; },
    land(impact) { if (impact > 0.75) this.crack(); },
    update(dt, ctl) {
      const p0 = this.carrying;
      if (p0) {
        // carried in both arms (a heavy chest low and close, letters up against the chest)
        const K = p0.userData.kind, low = K === 'heavy' ? 0.88 : K === 'letters' ? 1.08 : 1.0, dz = K === 'heavy' ? 0.38 : 0.34, w = K === 'heavy' ? 0.3 : K === 'letters' ? 0.16 : 0.25;
        hero.handIK.L = { local: [w, low, dz - 0.04], w: 1, poleLocal: [0.8, 0.7, -0.4], parcel: true };
        hero.handIK.R = { local: [-w, low, dz - 0.04], w: 1, poleLocal: [-0.8, 0.7, -0.4], parcel: true };
        const b = Math.sin(performance.now() * 0.009) * 0.012 * Math.min(1, ctl.speed / 3);
        p0.position.set(0, low + b, dz);
        const u = p0.userData;
        if (u.limit) { u.time += dt; if (!u.late && u.time > u.limit) { u.late = true; audio?.shot('gear', { vol: 0.4, rate: 0.5 }); } }
      } else {
        if (hero.handIK.L?.parcel) hero.handIK.L = null;
        if (hero.handIK.R?.parcel) hero.handIK.R = null;
      }
      // dropped: falls, bounces, comes to rest on the ground (an urgent one's sand keeps running)
      const p = this.dropped;
      if (p) {
        if (p.userData.limit) { p.userData.time += dt; if (p.userData.time > p.userData.limit) p.userData.late = true; }
        if (p.userData.v) {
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
      }
      // the sign of what you carry, low on the screen (and what it paid, for a moment after)
      const show = this.carrying || this.dropped;
      if (show) { drawHint(show); hint.style.opacity = '0.9'; }
      else if (this.paid?.t > 0) { this.paid.t -= dt; const g = hintC.getContext('2d'); g.clearRect(0, 0, 96, 96); hintT.textContent = `+${this.paid.n} thread${this.paid.n > 1 ? 's' : ''} · ${this.threads}`; hint.style.opacity = this.paid.t > 0.8 ? '0.9' : '0'; }
      else hint.style.opacity = '0';
      // the waystones: the glyph breathes, the cloth stirs
      const t = performance.now() * 0.001;
      for (const P of posts) {
        P.plate.material.emissiveIntensity = 0.75 + 0.25 * Math.sin(t * 1.3 + P.glyph);
        P.flag.rotation.z = 0.08 * Math.sin(t * 1.7 + P.glyph) + 0.05 * Math.sin(t * 3.1 + P.glyph * 2);
        P.flag.rotation.x = 0.1 * Math.sin(t * 1.2 + P.glyph * 0.7);
      }
    },
  };
  return D;
}
