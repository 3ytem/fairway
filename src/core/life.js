import * as THREE from 'three';
import { MODES, readState, writeState, saveSlot, activeSlot, eraseSlot } from './save.js';

// Health, death and what it costs, by the journey's mode (src/core/save.js):
//   feather   - you wake where you fell, with everything
//   wayfarer  - you wake at your last hearth; gold and gems stay with you; your weapon, threads and the parcel you
//               carried lie in a bundle where you fell, marked by its lantern, until you walk back for it (die
//               again first and it is gone)
//   ironveil  - the same, and half your gold is lost; wounds close only at a hearth; everything hits harder
//   lastlight - one life: the journey ends
// Hearths are the waystones, the Parcel House and the town square: passing one makes it your waking place;
// standing still at one heals you. The journey is saved every 20 s, at hearths and on every death.
// The only marks on screen: a thin crescent at the bottom that fills with your health (shown only while wounded),
// the edges of the view darkening red as you weaken, and your purse for a moment when it changes.
export class Life {
  constructor({ ctl, hero, world, scene, weapons, delivery, audio, fadeEl, toast }) {
    Object.assign(this, { ctl, hero, world, scene, weapons, delivery, audio, fadeEl, toast });
    this.s = readState() || { mode: new URLSearchParams(location.search).get('mode') || 'wayfarer', hp: 100, gold: 12, gems: 0, deaths: 0, played: 0, pos: null, hearth: null, bundle: null, transient: true };
    if (!MODES[this.s.mode]) this.s.mode = 'wayfarer';
    this.M = MODES[this.s.mode];
    this.calm = 99; this.saveT = 0; this.dying = null; this.restT = 0; this.purseT = 0; this.lastPurse = `${this.s.gold}|${this.s.gems}`;
    // the HUD: a crescent of health and a purse line
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;left:50%;bottom:26px;transform:translateX(-50%);pointer-events:none;z-index:30;opacity:0;transition:opacity 1.2s ease;text-align:center';
    el.innerHTML = `<svg width="140" height="34" viewBox="0 0 140 34" style="display:block;overflow:visible">
      <path d="M8 6 Q70 40 132 6" fill="none" stroke="rgba(20,14,10,0.45)" stroke-width="7" stroke-linecap="round"/>
      <path class="hp" d="M8 6 Q70 40 132 6" fill="none" stroke="#efe2c4" stroke-width="3.2" stroke-linecap="round" pathLength="100" stroke-dasharray="100 100"/>
    </svg>`;
    document.body.appendChild(el); this.hudEl = el; this.hpPath = el.querySelector('.hp');
    const purse = document.createElement('div');
    purse.style.cssText = "position:fixed;right:28px;bottom:24px;color:#f1e6cc;font:italic 15px 'Iowan Old Style',Palatino,Georgia,serif;letter-spacing:.08em;text-shadow:0 1px 8px rgba(0,0,0,.6);opacity:0;transition:opacity 1.2s ease;pointer-events:none;z-index:30";
    document.body.appendChild(purse); this.purseEl = purse;
    const edge = document.createElement('div');
    edge.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:29;opacity:0;background:radial-gradient(ellipse at center, rgba(60,0,0,0) 55%, rgba(70,4,0,0.85) 100%)';
    document.body.appendChild(edge); this.edgeEl = edge;
    // the bundle: a little cairn with your lantern on it, and a thread of light up into the sky to find it by
    this.bundleObj = this.makeBundle(); scene.add(this.bundleObj); this.bundleObj.visible = false;
    this.hearths = () => {
      const z = world.meta.zones || {}, out = [];
      for (const P of delivery?.posts || []) out.push({ x: P.x, z: P.z, name: P.name });
      for (const k of ['village', 'outpost', 'spawn', 'hoarfast', 'mothcroft', 'dusk', 'redhollow', 'frostholm', 'drift']) if (z[k]) out.push({ x: z[k][0], z: z[k][1], name: k });
      return out;
    };
  }
  get mode() { return this.s.mode; }
  get hp() { return this.s.hp; }
  get gold() { return this.s.gold; }
  addGold(n) { this.s.gold = Math.max(0, (this.s.gold | 0) + n); }
  addGems(n) { this.s.gems = Math.max(0, (this.s.gems | 0) + n); }
  // where to start: the saved place (or the map's spawn)
  startPos() { return this.s.pos; }

  makeBundle() {
    const g = new THREE.Group();
    const stone = new THREE.MeshStandardMaterial({ color: 0x8a8174, roughness: 0.95 });
    for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22 - i * 0.04, 0), stone); m.position.set((i % 2) * 0.05, 0.12 + i * 0.16, 0); m.rotation.set(i, i * 2, 0); g.add(m); }
    const glow = new THREE.MeshStandardMaterial({ color: 0xffe0a0, emissive: 0xffb050, emissiveIntensity: 2.5 });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), glow); lamp.position.y = 0.78; g.add(lamp);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.4, 60, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd08a, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    beam.position.y = 30.8; g.add(beam);
    return g;
  }

  hurt(amount, kind = 'blow') {
    if (this.dying || amount <= 0 || window.__fw?.dbg?.god) return;      // (debug: god mode)
    this.s.hp = Math.max(0, this.s.hp - amount * this.M.dmg);
    this.calm = 0;
    if (this.s.hp <= 0) this.die(kind);
  }
  // a fall: hard landings hurt, very hard ones kill (speed of the impact in m/s)
  landed(vy) { const v = -vy; if (v > 13) this.hurt((v - 13) * (v > 24 ? 40 : 9), 'fall'); }

  die(kind) {
    if (this.dying) return;
    this.dying = { t: 0, kind, moved: false };
    this.s.deaths = (this.s.deaths | 0) + 1;
    this.audio?.shot?.('gear', { vol: 0.5, rate: 0.4 });
  }
  respawn() {
    const { ctl, world } = this, mode = this.s.mode, here = ctl.pos.clone();
    if (mode === 'lastlight') {
      const i = activeSlot(); if (i !== null) eraseSlot(i);
      localStorage.removeItem('fairway.state');
      this.toast?.('The light goes out. The journey is over.', 6);
      setTimeout(() => location.reload(), 4200);
      return;
    }
    if (mode !== 'feather') {
      // what falls with you: the weapon in hand, your threads, the parcel (and, in Ironveil, half your gold is gone)
      const b = { x: here.x, y: world.groundHeight(here.x, here.z), z: here.z, weapon: this.weapons?.held || null, threads: +(localStorage.getItem('fairway.threads') || 0) };
      if (this.weapons?.held) this.weapons.take(this.weapons.held);
      if (this.delivery) { this.delivery.drop?.(ctl); this.delivery.threads = 0; }
      localStorage.setItem('fairway.threads', '0');
      if (mode === 'ironveil') this.s.gold = Math.floor((this.s.gold | 0) / 2);
      this.s.bundle = b;
      const h = this.s.hearth || [world.meta.spawn[0], world.meta.spawn[2]];
      ctl.spawn(h[0], h[1], world, ctl.yaw);
    } else {
      // where you fell (out of the sand if it was the worm)
      let x = here.x, z = here.z;
      if (this.dying?.kind === 'worm') for (let k = 0; k < 400 && world.D.sd(x, z) < -12; k++) z += 15;
      ctl.spawn(x, z, world, ctl.yaw);
    }
    this.s.hp = 100; this.calm = 99;
    this.save();
  }

  update(dt, cam) {
    const s = this.s, { ctl } = this;
    s.played = (s.played || 0) + dt;
    this.calm += dt;
    // healing: slowly when out of danger (by mode); at a hearth, standing still, in every mode
    if (!this.dying && this.M.regen > 0 && this.calm > 6) s.hp = Math.min(100, s.hp + this.M.regen * dt);
    const H = this.nearestHearth();
    if (H && H.d < 9) {
      if (!s.hearth || Math.hypot(s.hearth[0] - H.x, s.hearth[1] - H.z) > 1) { s.hearth = [H.x, H.z]; this.save(); }
      if (ctl.speed < 0.3) { this.restT += dt; if (this.restT > 2.5 && s.hp < 100) s.hp = Math.min(100, s.hp + 25 * dt); } else this.restT = 0;
    } else this.restT = 0;
    // the bundle: walk to it to take it all back
    const B = s.bundle;
    this.bundleObj.visible = !!B;
    if (B) {
      this.bundleObj.position.set(B.x, B.y, B.z);
      if (Math.hypot(ctl.pos.x - B.x, ctl.pos.z - B.z) < 1.8 && !this.dying) {
        if (B.weapon && this.weapons && this.weapons.held !== B.weapon) this.weapons.take(B.weapon);
        const t = +(localStorage.getItem('fairway.threads') || 0) + (B.threads | 0); localStorage.setItem('fairway.threads', String(t)); if (this.delivery) this.delivery.threads = t;
        s.bundle = null; this.toast?.('You take back what you lost.', 3); this.audio?.shot?.('cloth', { vol: 0.6 }); this.save();
      }
    }
    // dying: the light fades, you wake (or do not)
    if (this.dying) {
      const D = this.dying; D.t += dt;
      this.fadeEl.style.opacity = String(Math.min(1, D.t / 0.9) * (1 - THREE.MathUtils.smoothstep(D.t, 2.6, 3.8)));
      if (D.t > 1.0 && !D.moved) { D.moved = true; this.respawn(); cam?.focus.copy(ctl.pos); }
      if (D.t > 3.9) { this.dying = null; this.fadeEl.style.opacity = '0'; }
    }
    // the marks on screen
    const k = s.hp / 100;
    this.hpPath.setAttribute('stroke-dasharray', `${(k * 100).toFixed(1)} 100`);
    this.hpPath.setAttribute('stroke', k < 0.3 ? '#e2765c' : '#efe2c4');
    this.hudEl.style.opacity = s.hp < 99.5 || this.dying ? '0.9' : '0';
    this.edgeEl.style.opacity = String(Math.max(0, (0.55 - k) / 0.55) * (0.7 + 0.3 * Math.sin(performance.now() * 0.006 * (1 + (1 - k) * 1.5))));
    const purse = `${s.gold}|${s.gems}`;
    if (purse !== this.lastPurse) { this.lastPurse = purse; this.purseT = 4; }
    this.purseT -= dt;
    this.purseEl.textContent = `${s.gold} gold   ${s.gems} ${s.gems === 1 ? 'gem' : 'gems'}`;
    this.purseEl.style.opacity = this.purseT > 0 || this.showPurse ? '0.9' : '0';
    // keep the journey
    this.saveT += dt;
    if (this.saveT > 20 && !this.dying) this.save();
  }
  nearestHearth() {
    let best = null;
    for (const h of this.hearths()) { const d = Math.hypot(h.x - this.ctl.pos.x, h.z - this.ctl.pos.z); if (!best || d < best.d) best = { ...h, d }; }
    return best;
  }
  save() {
    this.saveT = 0;
    const p = this.ctl.pos;
    this.s.pos = [+p.x.toFixed(1), +p.y.toFixed(1), +p.z.toFixed(1)];
    if (this.s.transient) return;        // (no journey chosen: a test run, nothing kept)
    writeState(this.s);
    this.world.explore?.save();
    saveSlot();
  }
}
