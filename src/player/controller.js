import * as THREE from 'three';

// Grounded third-person movement: smooth acceleration/deceleration, slope handling, coyote time,
// jump buffering, wading (slower in shallow water) and swimming in deep water.
const WALK = 1.9, RUN = 5.0, WADE = 1.35, SWIM = 1.6, CROUCH = 1.1;
const GRAV = 21, JUMP_V = 6.6;

export class Controller {
  constructor() {
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;               // facing; 0 = +Z
    this.grounded = true;
    this.coyote = 0; this.jumpBuf = 0;
    this.airT = 0; this.landImpact = 0;
    this.swimming = false; this.wadeDepth = 0;
    this.run = false;
    this.events = [];           // 'jump', 'land', 'enterWater', ...
    this.slope = 0;
    this.groundN = new THREE.Vector3(0, 1, 0);
  }
  spawn(x, z, world, yaw = 0) {
    const g = world.groundHeight(x, z), w = world.waterSurface(x, z);
    this.pos.set(x, isFinite(w) && w - g > 1.4 ? w - 1.3 : g, z);
    this.wsSmooth = undefined;
    this.vel.set(0, 0, 0); this.yaw = yaw;
  }
  update(dt, input, cam, world) {
    this.events.length = 0;
    const ax = input.axis();
    const want = new THREE.Vector3()
      .addScaledVector(cam.forward(), ax.y)
      .addScaledVector(cam.right(), ax.x);
    const mag = Math.min(1, want.length());
    if (mag > 1e-3) want.normalize();
    // crouch: hold C (or Ctrl); low and slow, no running
    const wantCrouch = (input.down('KeyC') || input.down('ControlLeft')) && this.grounded && !this.swimming && (this.wadeDepth || 0) < 0.4;
    this.crouchK = (this.crouchK || 0) + ((wantCrouch ? 1 : 0) - (this.crouchK || 0)) * (1 - Math.exp(-dt * 7));
    this.crouching = wantCrouch;
    this.run = (input.down('ShiftLeft') || input.down('ShiftRight')) && !wantCrouch && !(this.mods || {}).noRun;   // (a heavy parcel: no running)
    this.wantMag = mag;
    this.stumble = Math.max(0, (this.stumble || 0) - dt);

    const gh = world.groundHeight(this.pos.x, this.pos.z);
    const wsRaw = world.waterSurface(this.pos.x, this.pos.z);
    // smooth the water level we react to, so a passing wave does not flip us between walk/wade/swim
    if (this.wsSmooth === undefined || !isFinite(this.wsSmooth)) this.wsSmooth = wsRaw;
    this.wsSmooth = !isFinite(wsRaw) ? wsRaw : !isFinite(this.wsSmooth) ? wsRaw : this.wsSmooth + (wsRaw - this.wsSmooth) * (1 - Math.exp(-dt * 3));
    const ws = wsRaw, wsS = this.wsSmooth;
    const depth = wsS - gh;                         // water depth at the feet (smoothed)
    const wadeT = isFinite(wsS) ? Math.max(0, wsS - this.pos.y) : 0;
    this.wadeDepth += (wadeT - (this.wadeDepth || 0)) * (1 - Math.exp(-dt * 6));
    if (!isFinite(this.wadeDepth)) this.wadeDepth = 0;
    const wasSwim = this.swimming;
    // hysteresis: start swimming in deeper water than we stop
    if (!this.swimming) this.swimming = depth > 1.45;
    else if (depth < 1.05) this.swimming = false;
    if (this.swimming && !wasSwim) this.events.push('enterSwim');

    // target speed
    // runes sewn into the cloak change these (src/player/runes.js): speed, jump, swim, glide
    const md = this.mods || {};
    let top = (this.run ? RUN * (md.speed || 1) : THREE.MathUtils.lerp(WALK, CROUCH, this.crouchK)) * (md.carry || 1);
    if (!this.swimming && this.wadeDepth > 0.25) top = Math.min(top, THREE.MathUtils.lerp(top, WADE, THREE.MathUtils.clamp((this.wadeDepth - 0.25) / 0.6, 0, 1)));
    if (this.swimming) top = (this.run ? SWIM * 1.5 : SWIM) * (md.swim || 1);
    // uphill is slower, steep slopes refuse you
    const n = world.groundNormal(this.pos.x, this.pos.z, this.groundN);
    this.slope = Math.acos(THREE.MathUtils.clamp(n.y, -1, 1));
    const target = want.clone().multiplyScalar(top * mag);
    if (this.grounded && !this.swimming && mag > 0) {
      const uphill = -(n.x * want.x + n.z * want.z);        // >0 when climbing
      const steep = THREE.MathUtils.smoothstep(this.slope, 0.55, 0.85);
      if (uphill > 0) target.multiplyScalar(1 - 0.35 * THREE.MathUtils.clamp(uphill * 2, 0, 1) - 0.65 * steep);
    }

    // accelerate toward target in the horizontal plane
    const hv = new THREE.Vector3(this.vel.x, 0, this.vel.z);
    // grip: accelerate quickly from a stand, brake hard, skid a little out of a run, lose grip while recovering
    let accel = this.swimming ? 3.0 : this.grounded ? (target.lengthSq() > hv.lengthSq() ? 9.5 : (hv.length() > 3.2 ? 8.0 : 12.0)) : 2.2;
    const hvl = hv.length();
    if (this.grounded && hvl > 3.0 && mag > 0.2 && want.dot(hv) / hvl < -0.3) accel = 15;   // pivot: plant and turn back
    if (this.stumble > 0) accel *= 0.45;
    const dv = target.clone().sub(hv);
    const maxDv = accel * dt * Math.max(1, top * 0.55);
    if (dv.length() > maxDv) dv.setLength(maxDv);
    hv.add(dv);
    this.vel.x = hv.x; this.vel.z = hv.z;

    // facing: turn toward velocity, faster when slow (tight turns), smooth when running
    const sp = hv.length();
    if (sp > 0.15 && mag > 0.05) {
      const face = Math.atan2(want.x, want.z);
      let d = face - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      const rate = THREE.MathUtils.lerp(11, 5.5, THREE.MathUtils.clamp(sp / RUN, 0, 1)) * (this.grounded ? 1 : 0.35) * (this.stumble > 0 ? 0.5 : 1);
      this.yaw += d * (1 - Math.exp(-dt * rate));
    }
    this.turnRate = this._lastYaw === undefined ? 0 : Math.atan2(Math.sin(this.yaw - this._lastYaw), Math.cos(this.yaw - this._lastYaw)) / Math.max(dt, 1e-4);
    this._lastYaw = this.yaw;

    // jumping
    this.jumpBuf = input.hit('Space') ? 0.14 : Math.max(0, this.jumpBuf - dt);
    this.coyote = this.grounded ? 0.12 : Math.max(0, this.coyote - dt);
    if (this.jumpBuf > 0 && this.coyote > 0 && !this.swimming && this.wadeDepth < 0.7 && this.crouchK < 0.5 && !md.noJump) {
      this.vel.y = JUMP_V * (md.jump || 1); this.grounded = false; this.coyote = 0; this.jumpBuf = 0;
      this.events.push('jump');
    }

    // vertical
    if (this.swimming) {
      // ride the swell: follow the raw surface gently so the body bobs with the waves
      // treading water sits lower (water at the chin); swimming lies along the surface
      const sub = THREE.MathUtils.lerp(1.42, 1.2, THREE.MathUtils.smoothstep(Math.hypot(this.vel.x, this.vel.z), 0.25, 1.0));
      const floatY = (isFinite(ws) ? ws * 0.6 + wsS * 0.4 : wsS) - sub;
      this.vel.y += (floatY - this.pos.y) * 7 * dt - this.vel.y * 3.5 * dt;
      this.vel.y = THREE.MathUtils.clamp(this.vel.y, -3, 2.5);
      this.grounded = false; this.airT = 0;
    } else if (!this.grounded) {
      const drag = this.wadeDepth > 0.2 ? 3.0 : 0.0;
      this.vel.y -= GRAV * dt; this.vel.y -= this.vel.y * drag * dt;
      // gliding (the wind rune): holding jump while falling, the cloak catches the air
      this.gliding = !!md.glide && this.vel.y < -1.5 && input.down('Space') && this.airT > 0.25;
      if (this.gliding) { this.vel.y = Math.max(this.vel.y, -2.4); this.vel.y += (GRAV * 0.55) * dt; }
      this.airT += dt;
    }
    // horizontal move, with steep-slope blocking (the slope pushes you back)
    const nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt;
    const nh = world.groundHeight(nx, nz);
    const rise = nh - this.pos.y;
    const step = Math.hypot(this.vel.x, this.vel.z) * dt + 1e-5;
    if (this.grounded && rise / step > 1.6 && rise > 0.12) {
      // too steep to walk up: slide along the contour instead
      const nn = world.groundNormal(nx, nz, new THREE.Vector3());
      const into = this.vel.x * nn.x + this.vel.z * nn.z;
      if (into < 0) { this.vel.x -= nn.x * into * 1.05; this.vel.z -= nn.z * into * 1.05; }
      this.pos.x += this.vel.x * dt * 0.5; this.pos.z += this.vel.z * dt * 0.5;
    } else {
      this.pos.x = nx; this.pos.z = nz;
    }
    world.collide?.(this.pos, 0.32);
    this.pos.y += this.vel.y * dt;

    const g = world.groundHeight(this.pos.x, this.pos.z);
    // never under the world: if the ground ever comes up past him (sand heaved up by a worm, a hitch, a rebuilt
    // floor) he is put back on top of it instead of falling forever
    if (!this.swimming && this.pos.y < g - 0.9) { this.pos.y = g; this.vel.y = Math.max(0, this.vel.y); this.grounded = true; this.airT = 0; }
    if (this.grounded) {
      // stick to the ground when walking down slopes, unless it drops away (ledge)
      if (this.pos.y - g < 0.45 && !this.swimming) { this.pos.y = g; this.vel.y = 0; }
      else this.grounded = false;
      // very steep ground slides you down
      if (this.slope > 0.95 && !this.swimming) {
        this.vel.x += this.groundN.x * 9 * dt; this.vel.z += this.groundN.z * 9 * dt;
      }
    } else if (this.pos.y <= g && !this.swimming) {
      this.pos.y = g;
      this.landImpact = THREE.MathUtils.clamp(-this.vel.y / 14, 0, 1); this.landV = -this.vel.y;
      if (this.airT > 0.18 || this.vel.y < -4) {
        this.events.push('land');
        // momentum: a landing at speed bleeds some of it while the traveler catches their footing
        const hs = Math.hypot(this.vel.x, this.vel.z);
        const loss = THREE.MathUtils.clamp(0.06 + 0.32 * this.landImpact, 0, 0.55) * THREE.MathUtils.smoothstep(hs, 1.5, 4.5);
        this.vel.x *= 1 - loss; this.vel.z *= 1 - loss;
        this.stumble = 0.15 + 0.6 * this.landImpact * THREE.MathUtils.smoothstep(hs, 1.0, 4.0);
      }
      this.vel.y = 0; this.grounded = true; this.airT = 0;
    }
    if (this.swimming && this.pos.y < g) this.pos.y = g;
    if (!this.swimming && wasSwim && this.pos.y - g < 0.5) { this.grounded = true; this.pos.y = Math.max(this.pos.y, g); }
    this.speed = Math.hypot(this.vel.x, this.vel.z);
  }
}
