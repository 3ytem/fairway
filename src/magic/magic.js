import * as THREE from 'three';
import { VFX, rnd } from './vfx.js';
import { FORMS, ELEMENTS, MODS, loadBook, saveBook, spellCost, spellName } from './spells.js';

// Casting. The spell in the chosen slot is gathered in the hand (or at a staff's head) for a moment - light and
// matter spiralling into it - and let go toward the point under the middle of the screen. See spells.js for how
// spells are made.
const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);

// ---- sound, synthesised (no recordings for magic): a whoosh, a boom, thunder's crack, a glassy shimmer
function makeSynth(audio) {
  const ctx = () => audio?.ctx, out = () => audio?.sfx;
  let noiseBuf = null;
  const noise = () => {
    const c = ctx(); if (!noiseBuf) { noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const s = c.createBufferSource(); s.buffer = noiseBuf; return s;
  };
  const env = (g, t, a, peak, d) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); };
  return {
    whoosh(vol = 0.5, f0 = 400, f1 = 2400, dur = 0.5) {
      const c = ctx(); if (!c) return; const t = c.currentTime, n = noise(), f = c.createBiquadFilter(), g = c.createGain();
      f.type = 'bandpass'; f.Q.value = 1.2; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
      env(g, t, dur * 0.3, vol, dur * 0.7); n.connect(f).connect(g).connect(out()); n.start(t); n.stop(t + dur + 0.1);
    },
    boom(vol = 0.9, low = 55, dur = 1.4) {
      const c = ctx(); if (!c) return; const t = c.currentTime;
      const o = c.createOscillator(), og = c.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(low * 2.2, t); o.frequency.exponentialRampToValueAtTime(low * 0.5, t + dur);
      env(og, t, 0.01, vol, dur); o.connect(og).connect(out()); o.start(t); o.stop(t + dur + 0.1);
      const n = noise(), f = c.createBiquadFilter(), g = c.createGain(); f.type = 'lowpass'; f.frequency.setValueAtTime(2200, t); f.frequency.exponentialRampToValueAtTime(120, t + dur);
      env(g, t, 0.005, vol * 0.8, dur * 0.9); n.connect(f).connect(g).connect(out()); n.start(t); n.stop(t + dur + 0.1);
    },
    crack(vol = 0.8) {
      const c = ctx(); if (!c) return; const t = c.currentTime;
      for (let k = 0; k < 4; k++) { const n = noise(), f = c.createBiquadFilter(), g = c.createGain(), tk = t + k * rnd(0.02, 0.07); f.type = 'highpass'; f.frequency.value = 900 + k * 300; env(g, tk, 0.002, vol * (1 - k * 0.2), 0.12 + k * 0.05); n.connect(f).connect(g).connect(out()); n.start(tk); n.stop(tk + 0.4); }
      this.boom(vol * 0.7, 40, 2.4);
    },
    shimmer(vol = 0.35, base = 880) {
      const c = ctx(); if (!c) return; const t = c.currentTime;
      for (const m of [1, 1.5, 2.01, 3.02]) { const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = base * m * rnd(0.99, 1.01); env(g, t + rnd(0, 0.05), 0.01, vol / m, 1.2 / Math.sqrt(m)); o.connect(g).connect(out()); o.start(t); o.stop(t + 1.5); }
    },
    hum(vol = 0.25, f = 70, dur = 0.3) {
      const c = ctx(); if (!c) return; const t = c.currentTime, o = c.createOscillator(), g = c.createGain(), fl = c.createBiquadFilter();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * 1.5, t + dur); fl.type = 'lowpass'; fl.frequency.value = 600;
      env(g, t, dur * 0.4, vol, dur * 0.6); o.connect(fl).connect(g).connect(out()); o.start(t); o.stop(t + dur + 0.1);
    },
  };
}

export function makeMagic({ scene, renderer, world, hero, ctl, cam, camera, audio, post, weapons }) {
  const fx = new VFX(scene, renderer);
  const sfx = makeSynth(audio);
  const G = (x, z) => world.groundHeight(x, z);
  const M = {
    fx, book: loadBook(), slot: 0, mana: 100, maxMana: 100, cd: [0, 0, 0, 0], ward: 0, wardOrb: null, wardEl: null,
    charging: null, channel: null, projectiles: [], pending: [], castT: 0, aimDir: new V3(), handW: 0,
    get spell() { return this.book[this.slot]; },
    save() { saveBook(this.book); },
  };
  // ---- aiming: the ground (or a creature) under the middle of the screen
  const aim = () => {
    const o = camera.position.clone(), d = new V3(); camera.getWorldDirection(d);
    let t = 1, hit = null;
    const scorps = world.scorpions?.list.filter((s) => s.root.visible && s.mode !== 'dead') || [];
    for (; t < 220; t += 1.5) {
      const p = o.clone().addScaledVector(d, t);
      for (const s of scorps) if (p.distanceTo(new V3(s.pos.x, s.pos.y + 0.8 * s.scale, s.pos.z)) < 1.6 * s.scale) { hit = p; break; }
      if (hit) break;
      if (p.y < G(p.x, p.z)) { let a = t - 1.5, b = t; for (let k = 0; k < 8; k++) { const m = (a + b) / 2, q = o.clone().addScaledVector(d, m); if (q.y < G(q.x, q.z)) b = m; else a = m; } hit = o.clone().addScaledVector(d, b); break; }
    }
    return hit || o.addScaledVector(d, 220);
  };
  // where a spell leaves from: a drawn staff's head, else the left hand (a little in front of it)
  const origin = () => {
    if (weapons?.drawn && weapons.kind === 'staff' && weapons.model) { weapons.model.updateMatrixWorld(true); return new V3(...(weapons.spec[weapons.held].tip || [0, 0.75, 0])).applyMatrix4(weapons.model.matrixWorld); }
    const h = hero.bone('hand.L'); const p = new V3(); if (h) h.getWorldPosition(p); else p.copy(ctl.pos).add(new V3(0, 1.3, 0));
    return p.addScaledVector(M.aimDir, 0.15);
  };
  // ---- harm: everything within r of p is thrown and hurt (power ~ blows of a sword)
  const hitArea = (p, r, power, pull = false) => {
    let n = 0;
    for (const s of world.scorpions?.list || []) {
      if (!s.root.visible || s.mode === 'dead') continue;
      const dx = s.pos.x - p.x, dz = s.pos.z - p.z, d = Math.hypot(dx, dz);
      if (d > r + s.scale) continue;
      n++; s.hp = (s.hp ?? 3) - power * (1 - 0.5 * d / (r + s.scale));
      const k = (pull ? -5 : 9) * Math.min(2, power) / Math.max(d, 1);
      s.kb = { x: dx * k, z: dz * k };
      s.mode = s.hp <= 0 ? 'dead' : 'stunned'; s.t = 0; s.atkT = 0;
    }
    if (n) audio?.shot('scorp_hiss', { vol: 0.7, rate: 1.3 });
    return n;
  };
  const nearest = (p, r, skip = []) => {
    let best = null, bd = r;
    for (const s of world.scorpions?.list || []) { if (!s.root.visible || s.mode === 'dead' || skip.includes(s)) continue; const d = Math.hypot(s.pos.x - p.x, s.pos.z - p.z); if (d < bd) { bd = d; best = s; } }
    return best;
  };
  const sPos = (s) => new V3(s.pos.x, s.pos.y + 0.7 * s.scale, s.pos.z);

  // ---- what each element does where it lands (k: size)
  function impact(el, p, k = 1, opts = {}) {
    const E = ELEMENTS[el], g = G(p.x, p.z), onGround = p.y - g < 2.5;
    const gp = new V3(p.x, onGround ? g + 0.1 : p.y, p.z);
    const burst = (n, speed, kind = 1, col = E.spark, life = [0.4, 1.1], grav = 0.4, size = [0.18, 0.02]) => {
      for (let i = 0; i < n; i++) {
        const v = new V3(rnd(-1, 1), rnd(-0.2, 1), rnd(-1, 1)).normalize().multiplyScalar(speed * rnd(0.3, 1) * k);
        fx.glow.emit({ p: p.clone(), v, life: rnd(...life), size: size.map((s) => s * Math.sqrt(k)), col: [...col, 1], col1: [col[0] * 0.3, col[1] * 0.3, col[2] * 0.3, 0], drag: 1.4, grav, kind, floor: true });
      }
    };
    const smoke = (n, col, rise = 3, life = [1.2, 2.6], size = [1.2, 3.5]) => {
      for (let i = 0; i < n; i++) fx.smoke({ p: gp.clone().add(new V3(rnd(-1, 1), rnd(0, 1), rnd(-1, 1)).multiplyScalar(1.5 * k)), v: new V3(rnd(-3, 3), rnd(0.5, rise), rnd(-3, 3)).multiplyScalar(k), life: rnd(...life), size: size.map((s) => s * k), col: [...col, 0.7], col1: [...col, 0], drag: 1.2, spin: rnd(-1, 1) });
    };
    const R = 4.5 * k;
    switch (el) {
      case 'fire': {
        const O = fx.orb({ p: p.clone(), r: 0.5, col: E.glow, core: E.core });
        if (O) anims.push({ t: 0, life: 0.55, f: (u) => { O.m.scale.setScalar(0.5 + 3.4 * k * (1 - Math.pow(1 - u, 3))); O.m.material.uniforms.uA.value = 1 - u; }, end: () => O.free() });
        burst(160, 22); burst(40, 9, 0, E.glow, [0.5, 1.4], -0.05, [0.9, 0.2]);
        for (let i = 0; i < 40; i++) fx.glowP({ p: gp.clone().add(new V3(rnd(-R, R) * 0.6, 0, rnd(-R, R) * 0.6)), v: new V3(rnd(-0.5, 0.5), rnd(0.5, 2.5), rnd(-0.5, 0.5)), life: rnd(1.5, 4), size: [0.12, 0.02], col: [...E.spark, 1], col1: [1, 0.2, 0, 0], drag: 0.8, kind: 1 });   // embers
        smoke(26, E.smoke, 5);
        fx.ring(gp, R * 1.6, [3, 1.1, 0.3], 0.6); fx.flash(p, E.light, 80 * k, 0.5); fx.wave(p, 0.035 * k); fx.quake(0.5 * k);
        sfx.boom(0.6, 50, 1.6); audio?.shot('m_fire', { vol: 0.9 }); audio?.shot('m_impact', { vol: 0.6, rate: 0.8 });
        if (onGround && k >= 1.4) world.D.dig?.(p.x, p.z, 4 * k, (d) => -0.9 * k * Math.max(0, 1 - (d / (2.4 * k)) ** 2) ** 2, 0.5);
        hitArea(p, R, 1.6 * k); break;
      }
      case 'frost': {
        for (let i = 0; i < 140; i++) fx.shard({ p: p.clone(), v: new V3(rnd(-1, 1), rnd(0, 1.2), rnd(-1, 1)).normalize().multiplyScalar(rnd(6, 20) * k), life: rnd(0.5, 1.3), size: [0.22, 0.05].map((s) => s * Math.sqrt(k)), col: [...E.spark, 1], col1: [0.4, 0.8, 1.5, 0], drag: 2, grav: 0.6, spin: rnd(-8, 8), floor: true });
        smoke(30, E.smoke, 1.5, [1.5, 3.2]);
        if (onGround) fx.spikesAt(gp, Math.round(16 * k), 3.6 * k, 2.6 * k, G);
        fx.ring(gp, R * 1.5, [0.8, 2, 3.5], 0.8); fx.flash(p, E.light, 50 * k, 0.4); fx.wave(p, 0.025 * k); fx.quake(0.3 * k);
        sfx.shimmer(0.25, 1320); audio?.shot('m_frost', { vol: 0.9 }); audio?.shot('m_ice', { vol: 0.7, delay: 0.1 });
        hitArea(p, R, 1.3 * k); break;
      }
      case 'storm': {
        // a stroke out of the sky onto the spot, and arcs crawling away over the ground
        const top = p.clone().add(new V3(rnd(-6, 6), 70, rnd(-6, 6)));
        fx.bolt(top, p, { col: E.core, width: 0.55 * k, life: 0.45, jag: 1, forks: 5, flicker: 0.04 });
        fx.bolt(top, p, { col: E.glow, width: 2.2 * k, life: 0.3, jag: 1, forks: 0, flicker: 0.04 });
        for (let i = 0; i < 6; i++) { const a = rnd(0, 6.283), r = rnd(3, 8) * k, e = new V3(p.x + Math.cos(a) * r, 0, p.z + Math.sin(a) * r); e.y = G(e.x, e.z) + 0.2; fx.bolt(gp, e, { col: E.spark, width: 0.18 * k, life: rnd(0.2, 0.5), jag: 1.4, forks: 1, flicker: 0.03 }); }
        burst(120, 26, 1, E.spark, [0.2, 0.7], 0.3);
        fx.ring(gp, R * 1.7, [2, 2, 5], 0.5); fx.flash(p, E.light, 220 * k, 0.3); fx.wave(p, 0.04 * k, 1.6); fx.quake(0.7 * k);
        sfx.crack(0.6); audio?.shot('m_storm', { vol: 1.0 });
        hitArea(p, R, 1.8 * k); break;
      }
      case 'sand': {
        if (onGround) world.D.dig?.(p.x, p.z, 6 * k, (d) => { const q = d / (3.2 * k); return (q < 1 ? -1.4 * k * (1 - q * q) ** 2 : 0) + 0.5 * k * Math.exp(-(((q - 1.15) / 0.3) ** 2)); }, 0.5);
        for (let i = 0; i < 60; i++) fx.smoke({ p: gp.clone().add(new V3(rnd(-1.5, 1.5), 0, rnd(-1.5, 1.5)).multiplyScalar(k)), v: new V3(rnd(-4, 4), rnd(6, 22), rnd(-4, 4)).multiplyScalar(Math.sqrt(k)), life: rnd(1.4, 3), size: [1.0 * k, 3.4 * k], col: [...E.smoke, 0.85], col1: [...E.smoke, 0], drag: 1.6, grav: 0.35, spin: rnd(-1, 1) });
        for (let i = 0; i < 50; i++) fx.smoke({ p: gp.clone(), v: new V3(rnd(-1, 1), rnd(0.8, 1.6), rnd(-1, 1)).normalize().multiplyScalar(rnd(8, 18) * k), life: rnd(1, 1.8), size: [0.35 * k, 0.3 * k], col: [0.42, 0.3, 0.18, 1], col1: [0.42, 0.3, 0.18, 0], drag: 0.4, grav: 1, floor: true });
        smoke(30, E.smoke, 1, [2, 4], [2, 6]);
        burst(50, 12, 1, E.spark, [0.4, 1], 0.6);
        fx.ring(gp, R * 1.8, [1.6, 1.1, 0.5], 0.9); fx.flash(p, E.light, 30 * k, 0.4); fx.wave(p, 0.03 * k, 1.0); fx.quake(0.8 * k);
        sfx.boom(0.7, 38, 2.0); audio?.shot('sand_burst', { vol: 0.8, rate: 1.1 }); audio?.shot('m_sand', { vol: 0.9 });
        hitArea(p, R * 1.1, 1.5 * k); break;
      }
      case 'void': {
        // everything near is drawn in for a breath, then thrown out in a ring of violet
        const c = p.clone().add(new V3(0, 1.2 * k, 0));
        for (let i = 0; i < 160; i++) { const a = rnd(0, 6.283), r = rnd(3, 9) * k, q = c.clone().add(new V3(Math.cos(a) * r, rnd(-2, 3) * k, Math.sin(a) * r)); fx.glowP({ p: q, v: new V3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(rnd(4, 9)), life: 0.7, size: [0.16, 0.05], col: [...E.spark, 1], col1: [...E.glow, 0.5], drag: 0.5, pull: [c.x, c.y, c.z, 60], kind: 1 }); }
        for (let i = 0; i < 26; i++) fx.smoke({ p: c.clone().add(new V3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(0.6 * k)), v: new V3(), life: 0.8, size: [1.5 * k, 0.2], col: [...E.smoke, 1], col1: [0, 0, 0, 0.6], drag: 1, spin: rnd(-4, 4) });
        const O = fx.orb({ p: c, r: 1.6 * k, col: E.glow, core: [0.2, 0.0, 0.5] });
        if (O) anims.push({ t: 0, life: 0.75, f: (u) => { O.m.scale.setScalar(1.6 * k * (1 - u * 0.85)); }, end: () => { O.free(); later(0, () => {
          burst(220, 30, 1, E.spark, [0.4, 1.2], 0); fx.ring(gp, R * 2.2, [1.6, 0.3, 3.2], 0.7); fx.flash(c, E.light, 150 * k, 0.4); fx.wave(c, -0.05 * k, 1.4); fx.quake(0.8 * k); sfx.boom(0.7, 30, 2.2); audio?.shot('m_void', { vol: 1.0, rate: 0.7 }); audio?.shot('m_impact', { vol: 0.7, rate: 0.6 }); hitArea(p, R * 1.3, 2.2 * k);
        }); } });
        hitArea(p, R * 2, 0.2, true); sfx.hum(0.4, 45, 0.7); break;
      }
      case 'light': {
        const top = p.clone().add(new V3(0, 90, 0));
        fx.bolt(top, gp, { col: E.core, width: 1.8 * k, life: 0.7, jag: 0 });
        fx.bolt(top, gp, { col: E.glow, width: 6 * k, life: 0.9, jag: 0 });
        for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.283, d = new V3(Math.cos(a), rnd(0.05, 0.5), Math.sin(a)).normalize(); fx.bolt(p, p.clone().addScaledVector(d, rnd(4, 9) * k), { col: E.glow, width: 0.25 * k, life: 0.5, jag: 0 }); }
        burst(140, 18, 1, E.spark, [0.6, 1.5], -0.15);
        for (let i = 0; i < 60; i++) fx.glowP({ p: gp.clone().add(new V3(rnd(-R, R), rnd(0, 2), rnd(-R, R))), v: new V3(0, rnd(1, 4), 0), life: rnd(1.5, 3), size: [0.1, 0.02], col: [...E.spark, 1], col1: [...E.glow, 0], drag: 0.5 });
        fx.ring(gp, R * 1.6, [3, 2.6, 1.2], 0.7); fx.flash(p, E.light, 180 * k, 0.5); fx.wave(p, 0.03 * k); fx.quake(0.4 * k);
        sfx.shimmer(0.3, 660); audio?.shot('m_light', { vol: 0.9 }); audio?.shot('m_impact', { vol: 0.5, rate: 1.2 });
        hitArea(p, R, 1.6 * k); break;
      }
    }
    // chained: arcs leap on to up to three more (creatures first, else the ground about)
    if (opts.chain) {
      const hit = []; let from = p.clone();
      for (let i = 0; i < 3; i++) {
        const s = nearest(from, 18, hit); let to;
        if (s) { hit.push(s); to = sPos(s); } else { const a = rnd(0, 6.283); to = from.clone().add(new V3(Math.cos(a) * 8, 0, Math.sin(a) * 8)); to.y = G(to.x, to.z) + 0.3; }
        const f2 = from.clone(), t2 = to.clone();
        later(0.12 * (i + 1), () => { fx.bolt(f2, t2, { col: E.core, width: 0.25, life: 0.35, jag: 1.1, forks: 1, flicker: 0.03 }); impact(el, t2, k * 0.45, {}); });
        from = to;
      }
    }
  }
  // ---- timers and little animations
  const timers = [], anims = [];
  const later = (dt, f) => timers.push({ t: dt, f });

  // ---- the forms
  function release(spell, k) {
    const E = ELEMENTS[spell.element], mods = spell.mods || [], has = (m) => mods.includes(m);
    const big = has('greater') ? 1.7 : 1, fast = has('swift') ? 1.8 : 1;
    const target = aim(), from = origin();
    const dir = target.clone().sub(from).normalize();
    switch (spell.form) {
      case 'bolt': {
        const fans = has('split') ? [-0.2, 0, 0.2] : [0];
        for (const a of fans) {
          const d = dir.clone().applyAxisAngle(UP, a);
          const orb = fx.orb({ p: from.clone(), r: 0.28 * big, col: E.glow, core: E.core });
          M.projectiles.push({ el: spell.element, p: from.clone(), v: d.multiplyScalar(40 * fast), t: 0, k: big, orb, seek: has('seeking'), chain: has('chain') });
        }
        audio?.shot('m_rush', { vol: 0.6, rate: 0.8 }); break;
      }
      case 'nova': {
        const rings = has('split') ? 3 : 1;
        for (let r = 0; r < rings; r++) later(r * 0.28, () => nova(spell.element, big * (1 + r * 0.25), has('chain')));
        break;
      }
      case 'call': {
        const spots = has('split') ? [0, 1, 2].map((i) => target.clone().add(new V3(Math.cos(i * 2.09) * 7, 0, Math.sin(i * 2.09) * 7))) : [target];
        spots.forEach((s, i) => { s.y = G(s.x, s.z); later(i * 0.3, () => call(spell.element, s, big, fast, has('chain'), has('seeking'))); });
        break;
      }
      case 'ward': {
        M.ward = has('greater') ? 10 : 6; M.wardEl = spell.element;
        M.wardOrb?.free(); M.wardOrb = fx.orb({ p: ctl.pos.clone().add(new V3(0, 1, 0)), r: 1.6, col: E.glow.map((c) => c * 0.5), core: [0, 0, 0], hex: true });
        fx.ring(new V3(ctl.pos.x, G(ctl.pos.x, ctl.pos.z) + 0.1, ctl.pos.z), 4, E.glow, 0.6); fx.wave(ctl.pos.clone().add(new V3(0, 1, 0)), 0.02);
        sfx.shimmer(0.4, 520); sfx.hum(0.3, 60, 0.6); break;
      }
      case 'blink': {
        const flat = new V3(target.x - ctl.pos.x, 0, target.z - ctl.pos.z), d = Math.min(16 * (has('greater') ? 1.5 : 1), flat.length());
        if (d < 1) break;
        flat.normalize();
        const a = ctl.pos.clone(), b = ctl.pos.clone().addScaledVector(flat, d); b.y = G(b.x, b.z);
        // an afterimage of light along the way, a burst at each end
        for (let i = 0; i < 90; i++) { const q = a.clone().lerp(b, Math.random()).add(new V3(rnd(-0.4, 0.4), rnd(0.1, 1.8), rnd(-0.4, 0.4))); fx.glowP({ p: q, v: new V3(rnd(-0.5, 0.5), rnd(0, 1), rnd(-0.5, 0.5)), life: rnd(0.3, 0.9), size: [0.25, 0.05], col: [...E.glow, 1], col1: [...E.glow, 0], drag: 2 }); }
        fx.bolt(a.clone().add(new V3(0, 1, 0)), b.clone().add(new V3(0, 1, 0)), { col: E.core, width: 0.6, life: 0.25, jag: spell.element === 'storm' ? 0.6 : 0 });
        impact(spell.element, a.clone().add(new V3(0, 0.3, 0)), 0.35 * big, {}); later(0.05, () => impact(spell.element, b.clone().add(new V3(0, 0.3, 0)), 0.5 * big, { chain: has('chain') }));
        ctl.pos.copy(b); ctl.vel.set(0, 0, 0); cam.focus.lerp(ctl.pos, 0.5);
        audio?.shot('m_rush', { vol: 0.9, rate: 1.1 }); break;
      }
    }
  }
  function nova(el, k, chain) {
    const E = ELEMENTS[el], p = new V3(ctl.pos.x, G(ctl.pos.x, ctl.pos.z) + 0.15, ctl.pos.z), R = 9 * k;
    fx.ring(p, R * 1.25, E.glow.map((c) => c * 1.3), 0.7); fx.ring(p, R * 0.8, E.core, 0.45);
    for (let i = 0; i < 260; i++) { const a = rnd(0, 6.283), v = new V3(Math.cos(a), rnd(0.02, 0.25), Math.sin(a)).multiplyScalar(rnd(14, 26) * k); fx.glow.emit({ p: p.clone().add(new V3(0, rnd(0, 0.8), 0)), v, life: rnd(0.4, 0.8), size: [0.3, 0.05], col: [...E.spark, 1], col1: [...E.glow, 0], drag: 2.2, kind: 1, floor: true }); }
    for (let i = 0; i < 40; i++) { const a = rnd(0, 6.283); fx.smoke({ p: p.clone().add(new V3(Math.cos(a), 0.3, Math.sin(a))), v: new V3(Math.cos(a), 0.15, Math.sin(a)).multiplyScalar(rnd(9, 16) * k), life: rnd(0.8, 1.6), size: [0.8, 3 * k], col: [...E.smoke, 0.6], col1: [...E.smoke, 0], drag: 2.4 }); }
    if (el === 'frost') for (let i = 0; i < 18 * k; i++) { const a = rnd(0, 6.283); later(0.12, () => fx.spikesAt(new V3(p.x + Math.cos(a) * R * 0.75, 0, p.z + Math.sin(a) * R * 0.75), 1, 0.5, 2.2 * k, G)); }
    if (el === 'storm') for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.283, e = new V3(p.x + Math.cos(a) * R, 0, p.z + Math.sin(a) * R); e.y = G(e.x, e.z) + 0.3; fx.bolt(p.clone().add(new V3(0, 1, 0)), e, { col: E.core, width: 0.25, life: 0.4, jag: 1, forks: 1 }); }
    if (el === 'sand') world.D.dig?.(p.x, p.z, R * 1.3, (d) => 0.6 * k * Math.exp(-((((d / R) - 0.9) / 0.18) ** 2)), 0.5);
    if (el === 'void') hitArea(p, R * 1.6, 0.3, true);
    if (el === 'light') for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; fx.bolt(p.clone().add(new V3(0, 1, 0)), p.clone().add(new V3(Math.cos(a) * R, 8 * k, Math.sin(a) * R)), { col: E.glow, width: 0.3, life: 0.5, jag: 0 }); }
    fx.flash(p.clone().add(new V3(0, 1.5, 0)), E.light, 90 * k, 0.4); fx.wave(p.clone().add(new V3(0, 1, 0)), 0.045 * k, 1.5); fx.quake(0.45 * k);
    sfx.boom(0.8, 60, 1.2); sfx.whoosh(0.5, 2400, 300, 0.6);
    hitArea(p, R, 1.5 * k);
    if (chain) impact(el, p.clone().add(new V3(0, 0.5, 0)), 0.01, { chain: true });
  }
  function call(el, p, k, fast, chain, seek) {
    const E = ELEMENTS[el];
    if (seek) { const s = nearest(p, 20); if (s) p = new V3(s.pos.x, G(s.pos.x, s.pos.z), s.pos.z); }
    // the place is marked first: a ring of the element on the ground, tightening
    const mark = p.clone().add(new V3(0, 0.12, 0)), wait = 0.85 / fast;
    fx.ring(mark, 7 * k, E.glow, wait); later(wait * 0.4, () => fx.ring(mark, 4.5 * k, E.core.map((c) => c * 0.5), wait * 0.6));
    for (let i = 0; i < 40; i++) { const a = rnd(0, 6.283), r = rnd(1, 6) * k; fx.glowP({ p: mark.clone().add(new V3(Math.cos(a) * r, 0, Math.sin(a) * r)), v: new V3(0, rnd(2, 6), 0), life: wait, size: [0.12, 0.03], col: [...E.spark, 1], col1: [...E.glow, 0], drag: 0.6 }); }
    sfx.hum(0.3, 50, wait);
    if (el === 'fire' || el === 'frost') {
      // a rock of it falls out of the sky, trailing fire (or rime), and lands hard
      const from = p.clone().add(new V3(rnd(-30, 30), 110, rnd(-30, 30)));
      later(Math.max(0, wait - 0.45), () => {
        const orb = fx.orb({ p: from.clone(), r: 1.2 * k, col: E.glow, core: E.core });
        M.projectiles.push({ el, p: from.clone(), v: p.clone().sub(from).normalize().multiplyScalar(110 * Math.min(fast, 1.4)), t: 0, k: 2.2 * k, orb, meteor: true, chain, crater: true });
        sfx.whoosh(0.7, 150, 900, 1.0);
      });
    } else if (el === 'storm') {
      for (let i = 0; i < 3; i++) later(wait + i * 0.22, () => impact('storm', p.clone().add(new V3(rnd(-3, 3) * k, 0, rnd(-3, 3) * k)).setY(G(p.x, p.z) + 0.2), 1.3 * k, { chain }));
    } else if (el === 'sand') {
      later(wait, () => { impact('sand', p.clone().setY(G(p.x, p.z) + 0.2), 2 * k, { chain }); later(0.35, () => impact('sand', p.clone().setY(G(p.x, p.z) + 0.2), 1.2 * k, {})); });
    } else if (el === 'void') {
      later(wait, () => {
        // a singularity: a hole in the air that drags in light, dust and creatures, then bursts
        const c = p.clone().add(new V3(0, 3 * k, 0)), E2 = E;
        const O = fx.orb({ p: c, r: 0.1, col: E2.glow, core: [0.05, 0, 0.15] });
        sfx.hum(0.45, 35, 1.8);
        anims.push({ t: 0, life: 1.8, f: (u, dt) => {
          if (O) O.m.scale.setScalar(2.2 * k * Math.min(1, u * 4) * (1 + 0.08 * Math.sin(u * 60)));
          for (let i = 0; i < 8; i++) { const a = rnd(0, 6.283), r = rnd(6, 14) * k, q = c.clone().add(new V3(Math.cos(a) * r, rnd(-3, 4) * k, Math.sin(a) * r)); fx.glowP({ p: q, v: new V3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(rnd(5, 10)), life: 0.9, size: [0.14, 0.04], col: [...E2.spark, 1], col1: [...E2.glow, 0.4], drag: 0.3, pull: [c.x, c.y, c.z, 90], kind: 1 }); }
          if (Math.random() < 0.4) fx.smoke({ p: c.clone().add(new V3(rnd(-8, 8), -2.5 * k, rnd(-8, 8))), v: new V3(), life: 1.2, size: [2, 0.3], col: [0.55, 0.42, 0.28, 0.7], col1: [0.2, 0.1, 0.25, 0], drag: 0.2, pull: [c.x, c.y, c.z, 40] });
          hitArea(c, 14 * k, 0.05 * dt * 60 * 0.15, true); fx.quake(0.25);
        }, end: () => { O?.free(); impact('void', c, 1.6 * k, { chain }); } });
      });
    } else if (el === 'light') {
      later(wait, () => {
        const top = p.clone().add(new V3(0, 120, 0));
        sfx.shimmer(0.6, 440);
        anims.push({ t: 0, life: 1.3, f: (u) => {
          const w = Math.sin(Math.min(1, u * 1.2) * Math.PI);
          fx.bolt(top, p, { col: ELEMENTS.light.core, width: 3.2 * k * w, life: 0.03, jag: 0, fade: false });
          fx.bolt(top, p, { col: ELEMENTS.light.glow.map((c) => c * 0.5), width: 9 * k * w, life: 0.03, jag: 0, fade: false });
          for (let i = 0; i < 6; i++) { const a = rnd(0, 6.283); fx.spark({ p: p.clone().add(new V3(0, 0.3, 0)), v: new V3(Math.cos(a), rnd(0.2, 1.4), Math.sin(a)).multiplyScalar(rnd(6, 16)), life: rnd(0.3, 0.8), size: [0.16, 0.02], col: [...ELEMENTS.light.spark, 1], col1: [2, 1, 0.2, 0], drag: 1.5, grav: 0.4 }); }
          fx.flash(p.clone().add(new V3(0, 3, 0)), [1, 0.9, 0.6], 120 * w, 0.05); fx.quake(0.15);
          hitArea(p, 5 * k, 0.04);
        }, end: () => impact('light', p.clone().add(new V3(0, 0.3, 0)), 1.4 * k, { chain }) });
      });
    }
  }

  // ---- the beam: while the button is held
  function beamTick(dt, spell) {
    const E = ELEMENTS[spell.element], mods = spell.mods || [], big = mods.includes('greater') ? 1.6 : 1;
    const target = aim(), from = origin();
    const ends = mods.includes('split') ? [-0.12, 0, 0.12].map((a) => from.clone().add(target.clone().sub(from).applyAxisAngle(UP, a))) : [target];
    for (const end of ends) {
      const jag = spell.element === 'storm' ? 0.5 : spell.element === 'void' ? 0.12 : 0;
      fx.bolt(from, end, { col: E.core, width: 0.18 * big, life: 0.035, jag, forks: spell.element === 'storm' ? 2 : 0, fade: false });
      fx.bolt(from, end, { col: E.glow.map((c) => c * 0.45), width: 0.9 * big, life: 0.035, jag: jag * 0.5, forks: 0, fade: false });
      // where it bites: sparks, dust, the ground scorched (or frosted, or dug)
      for (let i = 0; i < 5; i++) fx.spark({ p: end.clone(), v: new V3(rnd(-1, 1), rnd(0.3, 1.5), rnd(-1, 1)).multiplyScalar(rnd(4, 12)), life: rnd(0.2, 0.6), size: [0.12, 0.02], col: [...E.spark, 1], col1: [...E.glow, 0], drag: 1.5, grav: 0.5, floor: true });
      if (Math.random() < 0.3) fx.smoke({ p: end.clone(), v: new V3(rnd(-1, 1), rnd(1, 3), rnd(-1, 1)), life: 1.2, size: [0.5, 1.8], col: [...E.smoke, 0.5], col1: [...E.smoke, 0], drag: 1 });
      for (let i = 0; i < 2; i++) { const t = Math.random(); fx.glowP({ p: from.clone().lerp(end, t), v: new V3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)), life: 0.4, size: [0.12, 0.02], col: [...E.spark, 1], col1: [...E.glow, 0], drag: 2 }); }
      if (spell.element === 'sand' && Math.random() < 0.15) world.D.dig?.(end.x, end.z, 2.5, (d) => -0.08 * Math.max(0, 1 - (d / 1.8) ** 2), 0.5);
      if (spell.element === 'frost' && Math.random() < 0.06) fx.spikesAt(end, 1, 0.6, 1.2, G);
      fx.flash(end.clone().add(new V3(0, 0.6, 0)), E.light, 25 * big, 0.06);
      M.beamHit = (M.beamHit || 0) + dt;
      if (M.beamHit > 0.25) { M.beamHit = 0; hitArea(end, 2.2 * big, 0.45 * big); if (mods.includes('chain')) impact(spell.element, end, 0.01, { chain: true }); }
    }
    fx.quake(0.06);
  }

  // ---- each frame
  M.update = (dt, input, canCast) => {
    for (let i = 0; i < 4; i++) M.cd[i] = Math.max(0, M.cd[i] - dt);
    M.mana = Math.min(M.maxMana, M.mana + dt * (M.channel ? 0 : 11));
    // slots
    for (let i = 0; i < 4; i++) if (input.hit('Digit' + (i + 1))) { M.slot = i; M.showT = 3; sfx.shimmer(0.08, 1200 + i * 200); }
    M.showT = Math.max(0, (M.showT || 0) - dt);
    cam.shoulderT = (M.showT > 0 || M.charging || M.channel || M.castT > 0) && (canCast || M.forceAim) ? 1 : 0;   // over the shoulder while casting
    // aim direction (for the hand, the facing, the origin)
    { const t = aim(); M.aimDir.copy(t).sub(ctl.pos.clone().add(new V3(0, 1.3, 0))).normalize(); M.target = t; }
    const sp = M.spell, F = FORMS[sp.form], cost = spellCost(sp);
    // (tests: M.test = { hold: seconds } presses / holds the button without a mouse)
    const tHold = M.test && M.test.hold > 0; if (M.test) { M.test.hold -= dt; if (M.test.hold <= 0 && !M.test.pressedOnce) M.test = null; }
    let held = (canCast && input.down('Mouse2')) || tHold, pressed = (canCast && input.hit('Mouse2')) || (M.test && !M.test.pressedOnce && (M.test.pressedOnce = true));
    // magic goes through a staff: without one nothing happens (a whisper says why); one carried on the back is drawn
    const staff = weapons?.held && weapons.kind === 'staff';
    if ((pressed || held) && !staff) { if (pressed) { M.hint = 'A staff is needed to cast'; M.hintT = 2.5; M.showT = 2.5; } held = pressed = false; }
    else if ((pressed || held) && !weapons.drawn) { weapons.toggleDraw(); M.drawWait = 0.3; }
    if (M.drawWait > 0) { M.drawWait -= dt; held = held && M.drawWait <= 0; if (M.drawWait > 0 && pressed) M.queued = true; pressed = false; }
    if (M.queued && M.drawWait <= 0) { pressed = true; M.queued = false; }
    if (weapons?.atk) held = pressed = false;        // (not in the middle of a blow)
    M.hintT = Math.max(0, (M.hintT || 0) - dt);
    // the beam: channelled while held
    if (F.channel) {
      if (held && M.mana > 1 && M.cd[M.slot] <= 0) {
        if (!M.channel) { M.channel = { t: 0 }; sfx.whoosh(0.4, 200, 1200, 0.4); }
        M.channel.t += dt; M.mana -= cost * dt; M.showT = 2;
        if (M.channel.t > 0.12) beamTick(dt, sp);
        M.handW = Math.min(1, M.handW + dt * 8);
        if (Math.random() < dt * 6) sfx.hum(0.12, 80 + Math.random() * 30, 0.25);
      } else if (M.channel) { M.channel = null; M.cd[M.slot] = F.cd; }
    } else if (pressed && !M.charging) {
      if (M.cd[M.slot] > 0 || M.mana < cost) {
        // fizzle: a few sparks fall from the hand
        const o = origin(); for (let i = 0; i < 12; i++) fx.spark({ p: o.clone(), v: new V3(rnd(-1, 1), rnd(-0.5, 1), rnd(-1, 1)), life: 0.4, size: [0.06, 0.01], col: [1.5, 1.2, 1, 1], col1: [0.4, 0.2, 0.1, 0], drag: 2, grav: 0.4 });
        sfx.whoosh(0.15, 1500, 600, 0.15);
      } else {
        const mods = sp.mods || [];
        M.mana -= cost; M.cd[M.slot] = F.cd * (mods.includes('swift') ? 0.6 : 1); M.showT = 3;
        M.charging = { t: 0, dur: 0.2 * (mods.includes('greater') ? 1.7 : 1) * (mods.includes('swift') ? 0.5 : 1), spell: JSON.parse(JSON.stringify(sp)) };
        audio?.shot('m_cast', { vol: 0.45, rate: 1.0 + Math.random() * 0.2 });
      }
    }
    if (M.charging) {
      const C = M.charging, E = ELEMENTS[C.spell.element], o = origin();
      C.t += dt; M.handW = Math.min(1, M.handW + dt * 10);
      // light and matter spiral into the hand
      for (let i = 0; i < 6; i++) { const a = rnd(0, 6.283), r = rnd(0.8, 1.6), q = o.clone().add(new V3(Math.cos(a) * r, rnd(-0.6, 0.8), Math.sin(a) * r)); fx.glowP({ p: q, v: new V3(-Math.sin(a), 0.2, Math.cos(a)).multiplyScalar(3), life: 0.25, size: [0.08, 0.14], col: [...E.spark, 0.4], col1: [...E.core, 1], drag: 0, pull: [o.x, o.y, o.z, 120], kind: 1 }); }
      fx.glowP({ p: o.clone(), v: new V3(), life: 0.06, size: [0.5 * (0.5 + C.t / C.dur), 0.2], col: [...E.core, 0.9], col1: [...E.glow, 0], drag: 0 });
      if (C.t >= C.dur) {
        M.charging = null; M.lastSpell = C.spell;
        release(C.spell, 1);
        if ((C.spell.mods || []).includes('echo')) later(0.5, () => release(C.spell, 1));
        M.castT = 0.45;
        // the arm thrown forward: a little kick
        cam.shake = Math.max(cam.shake || 0, 0.15);
      }
    }
    M.castT = Math.max(0, M.castT - dt);
    if (!M.charging && !M.channel && M.castT <= 0) M.handW = Math.max(0, M.handW - dt * 4);
    // the staff: where the right hand holds it and which way it points, for each form, gathering and letting go
    {
      const inv = hero.root.getWorldQuaternion(new THREE.Quaternion()).invert();
      const aL = M.aimDir.clone().applyQuaternion(inv).toArray();
      const form = (M.charging?.spell || M.lastSpell || sp).form;
      const g = M.charging ? Math.min(1, M.charging.t / Math.max(0.05, M.charging.dur)) : 1;   // 0..1 while gathering
      const rel = M.castT > 0 ? 1 - M.castT / 0.45 : 1;                                     // 0..1 after letting go
      const mix3 = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
      let R = [-0.16, 1.28, 0.45], dir = aL;
      if (M.charging) {
        if (form === 'call') { R = mix3([-0.2, 1.3, 0.3], [-0.08, 1.98, 0.14], g); dir = mix3([0, 1, 0.3], [0, 1, 0.08], g); }
        else if (form === 'nova') { R = mix3([-0.2, 1.3, 0.3], [-0.12, 1.82, 0.22], g); dir = [0, 1, 0.12]; }
        else if (form === 'ward') { R = [-0.05, 1.22, 0.34]; dir = [0, 1, 0.04]; }
        else { R = mix3([-0.2, 1.2, 0.3], [-0.26, 1.24, 0.02], g); dir = mix3([0, 1, 0.25], [0.1, 0.75, 0.6], g); }   // drawn back to thrust
      } else if (M.channel) { R = [-0.14, 1.3, 0.5]; dir = aL; }
      else if (M.castT > 0) {
        const k = Math.min(1, rel * 3);
        if (form === 'nova') { R = mix3([-0.12, 1.82, 0.22], [-0.08, 0.98, 0.42], k); dir = mix3([0, 1, 0.12], [0, -1, 0.25], k); }   // slammed down
        else if (form === 'ward') { R = [-0.05, 1.22, 0.34]; dir = [0, 1, 0.04]; }
        else if (form === 'blink') { R = [-0.32, 1.2, 0.32]; dir = mix3(aL, [-0.8, 0.3, 0.5], k * 0.6); }
        else { R = mix3([-0.26, 1.24, 0.02], [-0.12, 1.34, 0.58], k); dir = aL; }               // thrust at the target
      }
      const w = M.charging || M.channel ? 1 : M.castT > 0 ? Math.min(1, M.castT / 0.15) : 0;
      if (weapons) weapons.castPose = w > 0 ? { R, dir, w } : null;
      M.handW = w; hero.magicGlow = w;       // the mask's gem and glyphs flare while a spell is gathered
    }
    if (M.handW > 0.2) { const want = Math.atan2(M.aimDir.x, M.aimDir.z); let d = want - ctl.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); ctl.yaw += d * Math.min(1, dt * 12); }
    // projectiles
    for (let i = M.projectiles.length - 1; i >= 0; i--) {
      const P = M.projectiles[i], E = ELEMENTS[P.el]; P.t += dt;
      if (P.seek) { const s = nearest(P.p, 45); if (s) { const want = sPos(s).sub(P.p).normalize().multiplyScalar(P.v.length()); P.v.lerp(want, Math.min(1, dt * 3.5)); } }
      const step = P.v.clone().multiplyScalar(dt), n = Math.max(1, Math.ceil(step.length() / 0.8));
      let hit = null;
      for (let s = 0; s < n && !hit; s++) {
        P.p.addScaledVector(step, 1 / n);
        if (P.p.y < G(P.p.x, P.p.z)) hit = P.p.clone().setY(G(P.p.x, P.p.z) + 0.1);
        else for (const sc of world.scorpions?.list || []) if (sc.root.visible && sc.mode !== 'dead' && P.p.distanceTo(sPos(sc)) < 1.3 * sc.scale) { hit = P.p.clone(); break; }
      }
      if (P.orb) { P.orb.m.position.copy(P.p); P.orb.m.scale.setScalar((P.meteor ? 1.2 : 0.28) * P.k * (1 + 0.15 * Math.sin(P.t * 40))); }
      // its trail: a stream of glowing motes and sparks (and smoke behind a meteor)
      const tr = P.meteor ? 10 : 4;
      for (let k = 0; k < tr; k++) fx.glowP({ p: P.p.clone().add(new V3(rnd(-0.1, 0.1), rnd(-0.1, 0.1), rnd(-0.1, 0.1)).multiplyScalar(P.k * 2)), v: P.v.clone().multiplyScalar(-0.05).add(new V3(rnd(-0.6, 0.6), rnd(-0.6, 0.6), rnd(-0.6, 0.6))), life: rnd(0.2, 0.5), size: [0.35 * P.k * (P.meteor ? 1.6 : 1), 0.02], col: [...E.glow, 1], col1: [...E.glow, 0], drag: 2 });
      if (Math.random() < 0.6) fx.spark({ p: P.p.clone(), v: new V3(rnd(-3, 3), rnd(-3, 3), rnd(-3, 3)), life: 0.4, size: [0.08, 0.01], col: [...E.spark, 1], col1: [...E.glow, 0], drag: 1, grav: 0.2 });
      if (P.meteor) fx.smoke({ p: P.p.clone(), v: new V3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)), life: rnd(1.5, 3), size: [1.5 * P.k * 0.5, 4 * P.k * 0.5], col: [...E.smoke, 0.6], col1: [...E.smoke, 0], drag: 1.5 });
      if (P.el === 'storm' && Math.random() < 0.4) fx.bolt(P.p.clone(), P.p.clone().add(new V3(rnd(-1.5, 1.5), rnd(-1.5, 1.5), rnd(-1.5, 1.5))), { col: E.core, width: 0.06, life: 0.08, jag: 1, forks: 0 });
      if (hit || P.t > 4) {
        P.orb?.free(); M.projectiles.splice(i, 1);
        if (hit) { impact(P.el, hit, P.k * (P.meteor ? 1 : 0.85), { chain: P.chain }); if (P.crater) world.D.dig?.(hit.x, hit.z, 9 * P.k, (d) => { const q = d / (3.6 * P.k); return (q < 1 ? -1.6 * P.k * (1 - q * q) ** 2 : 0) + 0.6 * P.k * Math.exp(-(((q - 1.15) / 0.3) ** 2)); }, 0.5); }
      }
    }
    // the ward
    if (M.ward > 0) {
      M.ward -= dt;
      const E = ELEMENTS[M.wardEl];
      if (M.wardOrb) { M.wardOrb.m.position.copy(ctl.pos).add(new V3(0, 0.95, 0)); M.wardOrb.m.scale.setScalar(1.55 + 0.04 * Math.sin(performance.now() * 0.006)); M.wardOrb.m.material.uniforms.uA.value = Math.min(1, M.ward * 2) * 0.9; }
      if (Math.random() < 0.7) { const a = rnd(0, 6.283), b = rnd(-1, 1); fx.glowP({ p: ctl.pos.clone().add(new V3(Math.cos(a) * 1.55 * Math.sqrt(1 - b * b), 0.95 + b * 1.55, Math.sin(a) * 1.55 * Math.sqrt(1 - b * b))), v: new V3(-Math.sin(a), 0.3, Math.cos(a)).multiplyScalar(1.2), life: 0.8, size: [0.08, 0.02], col: [...E.spark, 1], col1: [...E.glow, 0], drag: 0.5 }); }
      if (M.ward <= 0) { M.wardOrb?.free(); M.wardOrb = null; impact(M.wardEl, ctl.pos.clone().add(new V3(0, 0.5, 0)), 0.7, {}); }
    }
    // timers, little animations
    for (let i = timers.length - 1; i >= 0; i--) { const T = timers[i]; T.t -= dt; if (T.t <= 0) { timers.splice(i, 1); T.f(); } }
    for (let i = anims.length - 1; i >= 0; i--) { const A = anims[i]; A.t += dt; const u = Math.min(1, A.t / A.life); A.f(u, dt); if (u >= 1) { anims.splice(i, 1); A.end?.(); } }
    fx.update(dt, camera, G, post);
    if (fx.shake > 0.02) cam.shake = Math.max(cam.shake || 0, fx.shake);
  };
  // a ward eats a blow (main asks before a scorpion's hit lands)
  M.absorb = () => { if (M.ward <= 0) return false; const E = ELEMENTS[M.wardEl]; fx.ring(ctl.pos.clone().add(new V3(0, 0.1, 0)), 3, E.glow, 0.4); fx.wave(ctl.pos.clone().add(new V3(0, 1, 0)), 0.015); sfx.shimmer(0.2, 700); M.ward = Math.max(0.01, M.ward - 1); return true; };
  M.name = (s) => spellName(s); M.cost = (s) => spellCost(s);
  M.FORMS = FORMS; M.ELEMENTS = ELEMENTS; M.MODS = MODS;
  return M;
}
