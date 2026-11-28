import * as THREE from 'three';

// Grounded third-person movement: smooth acceleration/deceleration, slope handling, coyote time,
// jump buffering, wading (slower in shallow water) and swimming in deep water.
const WALK = 1.9, RUN = 5.0, WADE = 1.35, SWIM = 1.6;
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
    this.pos.set(x, world.groundHeight(x, z), z);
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
    this.run = input.down('ShiftLeft') || input.down('ShiftRight');

    const gh = world.groundHeight(this.pos.x, this.pos.z);
    const ws = world.waterSurface(this.pos.x, this.pos.z);
    const depth = ws - gh;                         // water depth at the feet
    this.wadeDepth = Math.max(0, ws - this.pos.y);
    const wasSwim = this.swimming;
    this.swimming = depth > 1.25 && this.pos.y < ws - 0.9 + 0.3;
    if (this.swimming && !wasSwim) this.events.push('enterSwim');

    // target speed
    let top = this.run ? RUN : WALK;
    if (!this.swimming && this.wadeDepth > 0.25) top = Math.min(top, THREE.MathUtils.lerp(top, WADE, THREE.MathUtils.clamp((this.wadeDepth - 0.25) / 0.6, 0, 1)));
    if (this.swimming) top = this.run ? SWIM * 1.5 : SWIM;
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
    const accel = this.swimming ? 3.0 : this.grounded ? (target.lengthSq() > hv.lengthSq() ? 9.0 : 11.0) : 2.2;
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
      const rate = THREE.MathUtils.lerp(11, 6.5, THREE.MathUtils.clamp(sp / RUN, 0, 1)) * (this.grounded ? 1 : 0.35);
      this.yaw += d * (1 - Math.exp(-dt * rate));
    }
    this.turnRate = this._lastYaw === undefined ? 0 : Math.atan2(Math.sin(this.yaw - this._lastYaw), Math.cos(this.yaw - this._lastYaw)) / Math.max(dt, 1e-4);
    this._lastYaw = this.yaw;

    // jumping
    this.jumpBuf = input.hit('Space') ? 0.14 : Math.max(0, this.jumpBuf - dt);
    this.coyote = this.grounded ? 0.12 : Math.max(0, this.coyote - dt);
    if (this.jumpBuf > 0 && this.coyote > 0 && !this.swimming && this.wadeDepth < 0.7) {
      this.vel.y = JUMP_V; this.grounded = false; this.coyote = 0; this.jumpBuf = 0;
      this.events.push('jump');
    }

    // vertical
    if (this.swimming) {
      const floatY = ws - 1.05 + Math.sin(performance.now() * 0.002) * 0.04;
      this.vel.y += (floatY - this.pos.y) * 8 * dt - this.vel.y * 4 * dt;
      this.grounded = false; this.airT = 0;
    } else if (!this.grounded) {
      const drag = this.wadeDepth > 0.2 ? 3.0 : 0.0;
      this.vel.y -= GRAV * dt; this.vel.y -= this.vel.y * drag * dt;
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
      this.landImpact = THREE.MathUtils.clamp(-this.vel.y / 14, 0, 1);
      if (this.airT > 0.18 || this.vel.y < -4) this.events.push('land');
      this.vel.y = 0; this.grounded = true; this.airT = 0;
    }
    if (this.swimming && this.pos.y < g) this.pos.y = g;
    if (!this.swimming && wasSwim && this.pos.y - g < 0.5) { this.grounded = true; this.pos.y = Math.max(this.pos.y, g); }
    this.speed = Math.hypot(this.vel.x, this.vel.z);
  }
}
