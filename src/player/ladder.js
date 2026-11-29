import * as THREE from 'three';

// Climbing the airship's rope ladder, rung by rung.
//
// Everything is a function of one number, the climb coordinate k (in rungs, counted from the first rung you
// can step onto). Each whole step of k the body rises one rung: the hand on the lower hold reaches two rungs
// up first, then the opposite foot leaves its rung and steps two up, and the planted leg pushes the body up.
// Hands and feet sit on the real rungs (and on the hook and the grab irons at the top) with IK, so they
// grip and stand where the wood is. Climbing down is the same motion run backwards.
//
//   approach  walk to the foot of the ladder and face it
//   rungs     k in [-3, 0): mount (reach up, left foot onto the first rung, pull up, right foot on, hands up)
//             k in [0, top]: climb
//   over      f in [0, 1]: haul over the gunwale onto the deck ('climb_top' clip, hands on the grab irons)
const V3 = THREE.Vector3;
const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const SEC_MOUNT = 0.55, SEC_RUNG = 0.42, SEC_OVER = 1.6;   // seconds per mount unit, per rung, for the climb-over
const CLIMB_T = 0.275;                                     // frozen 'climb' clip time: an even, bent-limbed base pose
const TOP_RUNG = 14;                                       // feet on 14/15 when the climb-over starts
const SIDE = { L: 1, R: -1 };                              // character's left is ship-local +x (facing the hull, +z)
const HAND_X = 0.17, FOOT_X = 0.11;

// the mount, as moves per limb in k: [k0, k1, from, to] ('free' = the clip's own hand, 'ground' = standing)
const MOUNT = {
  R: [[-3.0, -2.45, 'free', 3], [-1.25, -0.85, 3, 5]],
  L: [[-2.75, -2.2, 'free', 4], [-0.85, -0.45, 4, 6]],
  fL: [[-2.2, -1.45, 'ground', 0]],
  fR: [[-1.4, -0.6, 'ground', 1]],
};

export class Ladder {
  constructor(ship, hero, world) { this.ship = ship; this.hero = hero; this.world = world; this.L = ship.ladder; this.st = null; }
  get active() { return !!this.st; }

  // start from the ground (dir +1) or from the deck (dir -1)
  begin(dir, ctl) {
    const L = this.L;
    // ground under the foot of the ladder, in ship space, and the first rung worth stepping onto
    const spot = this.ship.toWorld(new V3(L.x, 0, L.standZ - 0.03));
    spot.y = this.world.groundHeight(spot.x, spot.z);
    const g = this.ship.toLocal(spot).y;
    let i0 = 0; while (i0 < L.n - 4 && L.rungY(i0) < g + 0.3) i0++;
    this.st = { dir, g, i0, kTop: TOP_RUNG - i0, phase: dir > 0 ? 'approach' : 'over', k: dir > 0 ? -3 : TOP_RUNG - i0, f: dir > 0 ? 0 : 1, turn: ctl.yaw, planted: {} };
    this.hero.lookEnabled = false;
  }
  end() {
    this.st = null; const h = this.hero;
    h.drive = null; h.handIK.L = h.handIK.R = null; h.lookEnabled = true; h.skirtPlanes = [];
  }

  // world positions / directions of ship-space ones
  W(p) { return this.ship.toWorld(p); }
  Wd(d) { return this.ship.toWorld(d.clone()).sub(this.ship.toWorld(new V3())).normalize(); }
  rungTop(i) { return this.L.rungY(i) + this.L.r; }

  // a hand hold: grip point + finger and palm directions (ship space)
  handHold(s, i) {
    const L = this.L;
    if (i <= L.n - 1) return { g: new V3(L.x + SIDE[s] * HAND_X, L.rungY(i), L.z), D: new V3(0, 0.94, 0.34), N: new V3(0, -0.34, 0.94) };
    if (i === L.n) return { g: new V3(L.x + SIDE[s] * (L.halfW - 0.02), L.hookY, L.z + 0.01), D: new V3(0, 0.9, 0.44), N: new V3(0, -0.44, 0.9) };
    const ir = L.irons[s];
    return { g: new V3(ir.x, clamp(L.rungY(i), ir.y0, ir.y1), ir.z - 0.02), D: new V3(SIDE[s] * 0.92, 0.2, 0.34), N: new V3(-SIDE[s] * 0.25, 0, 0.97) };
  }
  // an ankle position for a foot on rung i, or standing on the ground
  footHold(s, i) {
    const L = this.L;
    if (i === 'ground') return this.st.ground?.[s]?.clone() ?? new V3(L.x + SIDE[s] * 0.104, this.st.g + 0.088, L.standZ - 0.03 - 0.028);
    return new V3(L.x + SIDE[s] * FOOT_X, this.rungTop(i) + 0.088, L.z - 0.095);
  }

  // which hold a limb is on at k, and where it is going: {from, to, e} (e = 0..1 along the move)
  limb(name, k) {
    const i0 = this.st.i0;
    if (k < 0) {
      const mv = MOUNT[name]; let cur = { from: mv[0][2], to: mv[0][2], e: 0 };
      for (const [k0, k1, a, b] of mv) {
        if (k >= k1) cur = { from: b, to: b, e: 1 };
        else if (k >= k0) { cur = { from: a, to: b, e: smooth(k0, k1, k) }; break; }
        else break;
      }
      const off = (h) => (typeof h === 'number' ? h + i0 : h);
      return { from: off(cur.from), to: off(cur.to), e: cur.e };
    }
    const j = Math.floor(k), u = k - j, even = (j & 1) === 0;
    // hands: the right one moves on even steps, the left on odd; feet: left on even, right on odd
    const hand = { R: even, L: !even }, foot = { fL: even, fR: !even };
    if (name in hand) {
      return hand[name] ? { from: i0 + j + 5, to: i0 + j + 7, e: smooth(0.0, 0.5, u) } : { from: i0 + j + 6, to: i0 + j + 6, e: 1 };
    }
    return foot[name] ? { from: i0 + j, to: i0 + j + 2, e: smooth(0.22, 0.85, u) } : { from: i0 + j + 1, to: i0 + j + 1, e: 1 };
  }
  // the root's height (ship space) at k
  bodyY(k) {
    const st = this.st, h0 = this.rungTop(st.i0);
    if (k < 0) return st.g + (h0 - st.g) * (0.6 * smooth(-1.35, -0.8, k) + 0.4 * smooth(-0.85, -0.05, k));
    const j = Math.floor(k), u = k - j;
    return this.rungTop(st.i0 + j) + this.L.sp * smooth(0.15, 1.0, u);
  }

  // drive the traveler for this frame. Returns 'deck' or 'ground' when the climb is over.
  update(dt, ctl) {
    const st = this.st, L = this.L, hero = this.hero, ship = this.ship;
    const faceHull = ship.faceToward(new V3(0, 0, 1));
    const turnTo = (yaw, rate) => { let d = yaw - ctl.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); ctl.yaw += d * Math.min(1, dt * rate); return Math.abs(d); };
    ctl.vel.set(0, 0, 0); ctl.speed = 0; ctl.grounded = true; ctl.events.length = 0;
    this.ctx = { force: null };

    if (st.phase === 'approach') {
      // walk to the foot of the ladder (the walk clip plays from the controller's speed), then face it
      const spot = this.W(new V3(L.x, 0, L.standZ - 0.03));
      const dx = spot.x - ctl.pos.x, dz = spot.z - ctl.pos.z, d = Math.hypot(dx, dz);
      if (d > 0.05) {
        const v = Math.min(1.3, 0.35 + d * 2.5), step = Math.min(d, v * dt);
        ctl.pos.x += dx / d * step; ctl.pos.z += dz / d * step;
        ctl.vel.set(dx / d * v, 0, dz / d * v); ctl.speed = v;
        turnTo(d > 0.45 ? Math.atan2(dx, dz) : faceHull, 9);
      } else if (turnTo(faceHull, 7) < 0.04) {
        // the feet stay exactly where the walk left them until they step up
        st.phase = 'rungs'; st.k = -3; st.ground = {};
        for (const s of ['L', 'R']) { const a = new V3(); hero.bone(`foot.${s}`).getWorldPosition(a); st.ground[s] = ship.toLocal(a); st.ground[s].y = st.g + 0.088; }
      }
      ctl.pos.y = this.world.groundHeight(ctl.pos.x, ctl.pos.z);
      hero.drive = null;
      return null;
    }

    if (st.phase === 'rungs') {
      const rate = st.k < 0 ? 1 / SEC_MOUNT : 1 / SEC_RUNG;
      st.k = clamp(st.k + st.dir * dt * rate, -3, st.kTop);
      turnTo(faceHull, 8);
      this.pose(st.k, 0, ctl);
      if (st.dir > 0 && st.k >= st.kTop) { st.phase = 'over'; st.f = 0; }
      if (st.dir < 0 && st.k <= -3) {
        // standing at the foot of the ladder again
        ctl.pos.copy(this.W(new V3(L.x, st.g, L.standZ - 0.03))); ctl.pos.y = this.world.groundHeight(ctl.pos.x, ctl.pos.z);
        this.end(); return 'ground';
      }
      return null;
    }

    // over the gunwale: the clip carries the body, hands stay on the irons, feet leave the rungs
    st.f = clamp(st.f + st.dir * dt / SEC_OVER, 0, 1);
    turnTo(faceHull, 7);
    this.pose(st.kTop, st.f, ctl);
    if (st.dir > 0 && st.f >= 1) { ctl.pos.copy(ship.ladderTopDeck()); this.end(); return 'deck'; }
    if (st.dir < 0 && st.f <= 0) { st.phase = 'rungs'; }
    return null;
  }

  // set the root, the clip and every limb target for climb coordinate k (and climb-over fraction f)
  pose(k, f, ctl) {
    const st = this.st, L = this.L, hero = this.hero;
    const over = f > 0 || st.phase === 'over';
    // root: on the ladder line; during the climb-over it follows the haul up and in over the rail
    let y = this.bodyY(k), z = L.standZ;
    if (k < 0) z = THREE.MathUtils.lerp(L.standZ - 0.03, L.standZ - 0.07, smooth(-2.4, -1.6, k)) + 0.07 * smooth(-0.8, 0, k);
    if (over) {
      const up = smooth(0.0, 0.62, f), inn = smooth(0.22, 0.92, f);
      y = THREE.MathUtils.lerp(y, L.deckY, up); z = THREE.MathUtils.lerp(z, L.top.z, inn);
    }
    ctl.pos.copy(this.W(new V3(L.x, y, z)));

    // the clip underneath: idle while standing at the bottom, the even climbing pose on the ladder, the
    // climb-over clip scrubbed along the haul
    if (over) this.ctx = { force: 'climb_top', forceTime: f * SEC_OVER * 0.999 };
    else if (k < -2.1) this.ctx = { force: 'idle' };
    else this.ctx = { force: 'climb', forceTime: CLIMB_T };

    // body motion: hips sway over the planted foot, the chest turns into the reaching arm, head up to the hands
    const j = Math.floor(Math.max(k, 0)), u = Math.max(k, 0) - j, onLadder = smooth(-1.6, -0.6, k) * (1 - smooth(0.0, 0.5, f));
    const right = this.Wd(new V3(-1, 0, 0)), fwd = this.Wd(new V3(0, 0, 1)), left = right.clone().negate();
    const sway = (k >= 0 ? -Math.sin(Math.PI * k) : 0) * 0.035 * onLadder;     // + = toward the left foot
    const pull = (k >= 0 ? Math.sin(Math.PI * u) : smooth(-1.6, -0.9, k) * (1 - smooth(-0.9, 0, k))) * onLadder;
    const lean = k < 0 ? smooth(-3, -2.4, k) * 0.09 * (1 - smooth(-1.8, -1.0, k)) : 0;  // lean in to reach the first rungs
    const drive = {
      hips: left.clone().multiplyScalar(sway).addScaledVector(fwd, (0.03 * pull + 0.03) * onLadder).add(new V3(0, -0.09 * onLadder, 0)),
      rot: [
        ['spine', left, 0.03 * pull + lean],
        ['chest', new V3(0, 1, 0), (k >= 0 ? Math.sin(Math.PI * k) : 0) * 0.07 * onLadder],
        ['chest', fwd, -sway * 1.4],
        ['head', left, over ? 0 : -(0.12 * onLadder + 0.2 * smooth(-3, -2.6, k) * (1 - onLadder))],
      ],
      feet: {},
    };

    // feet: on their rungs (or the ground), lifted out and up in an arc when they move, toe down mid-swing
    const feetW = 1 - smooth(0.0, 0.3, f);
    for (const s of ['L', 'R']) {
      const m = this.limb('f' + s, k);
      const a = this.footHold(s, m.from), b = this.footHold(s, m.to);
      const p = a.clone().lerp(b, m.e);
      const arc = Math.sin(Math.PI * m.e) * (m.from !== m.to ? 1 : 0);
      p.z -= 0.13 * arc; p.y += 0.06 * arc;
      const pw = this.W(p);
      drive.feet[s] = { p: pw, w: feetW, pitch: 0.45 * arc };
      // a foot arriving on a rung: a soft wooden knock
      const id = `f${s}`, landed = m.e >= 1 && m.to !== 'ground';
      if (landed && st.planted[id] !== undefined && st.planted[id] !== m.to) this.onPlant?.(s, pw);
      st.planted[id] = landed ? m.to : null;
    }

    // hands: closed round their rung / hook / iron, arcing out and over between holds
    const handW = 1 - smooth(0.55, 0.85, f);
    for (const s of ['L', 'R']) {
      const m = this.limb(s, k);
      let w = handW, H;
      if (m.from === 'free' && m.to === 'free') { hero.handIK[s] = null; continue; }
      if (m.from === 'free') { H = this.handHold(s, m.to); w *= m.e; }
      else {
        const a = this.handHold(s, m.from), b = this.handHold(s, m.to);
        H = { g: a.g.clone().lerp(b.g, m.e), D: a.D.clone().lerp(b.D, m.e).normalize(), N: a.N.clone().lerp(b.N, m.e).normalize() };
        const arc = Math.sin(Math.PI * m.e) * (m.from !== m.to ? 1 : 0);
        H.g.z -= 0.12 * arc; H.g.y += 0.05 * arc;
        if (m.to === 'free') w *= 1 - m.e;
      }
      const D = this.Wd(H.D), N = this.Wd(H.N), g = this.W(H.g);
      hero.handIK[s] = { p: hero.wristFor(g, D, N), w, pole: null, poleLocal: [SIDE[s] * 0.75, 0.85, -0.15], q: hero.handQ(s, D, N), qw: w };
    }
    hero.drive = drive;
    // the coat's front must stay out of the ladder and the hull behind it
    const pp = this.W(new V3(L.x, y, L.z - 0.02)), nn = this.Wd(new V3(0, 0, -1));
    hero.skirtPlanes = over ? [] : [{ p: pp, n: nn }];
  }
}
