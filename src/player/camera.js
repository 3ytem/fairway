import * as THREE from 'three';

// Third-person orbit camera: mouse orbits, wheel zooms, it lags slightly behind the traveler,
// never dips under the ground or the sea, and drifts gently behind the traveler while walking.
export class OrbitCam {
  constructor(camera) {
    this.cam = camera;
    this.yaw = Math.PI;          // radians, 0 = looking toward -Z
    this.pitch = 0.12;
    this.dist = 4.6; this.distT = 4.6;
    this.focus = new THREE.Vector3();
    this.idleT = 0;
    this.shake = 0;
  }
  update(dt, input, player, world) {
    const sens = 0.0022;
    const moved = Math.abs(input.mouseDX) + Math.abs(input.mouseDY) > 0;
    this.yaw -= input.mouseDX * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch + input.mouseDY * sens, player.swimming ? -0.08 : -0.55, 1.25);
    if (input.wheel) this.distT = THREE.MathUtils.clamp(this.distT * (1 + input.wheel * 0.12), this.override ? 18 : 2.2, this.override ? 90 : 11);
    this.dist += (this.distT - this.dist) * (1 - Math.exp(-dt * (this.distRate ?? 8)));
    if (Math.abs(this.distT - this.dist) < 0.05) this.distRate = undefined;
    // an eased turn toward a new view (set by interactions instead of snapping); the mouse takes over at once
    if (this.ease) {
      if (moved) this.ease = null;
      else {
        const k = 1 - Math.exp(-dt * this.ease.rate);
        let d = this.ease.yaw - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * k;
        if (this.ease.pitch !== undefined) this.pitch += (this.ease.pitch - this.pitch) * k;
        if (Math.abs(d) < 0.01 && (this.ease.pitch === undefined || Math.abs(this.ease.pitch - this.pitch) < 0.01)) this.ease = null;
      }
    }
    // gentle auto-follow when the player moves and has not touched the mouse for a while
    this.idleT = moved ? 0 : this.idleT + dt;
    const sp = Math.hypot(player.vel.x, player.vel.z);
    if (this.idleT > 1.6 && sp > 1.0 && !player.swimming && !this.override) {
      const behind = Math.atan2(-player.vel.x, -player.vel.z);
      let d = behind - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * (1 - Math.exp(-dt * 0.35 * Math.min(1, (this.idleT - 1.6))));
    }
    // focus follows the head with a little lag (vertical lag is stronger to soften jumps)
    const target = this.override?.target ? this.override.target.clone() : player.pos.clone();
    if (!this.override?.target) target.y += player.swimming ? 0.55 : 1.45 - 0.45 * (player.crouchK || 0);
    const k = 1 - Math.exp(-dt * 12), ky = 1 - Math.exp(-dt * 6);
    this.focus.x += (target.x - this.focus.x) * k;
    this.focus.z += (target.z - this.focus.z) * k;
    this.focus.y += (target.y - this.focus.y) * ky;
    if (this.focus.distanceToSquared(target) > (this.override ? 900 : 100)) this.focus.copy(target);

    const cp = Math.cos(this.pitch), sp2 = Math.sin(this.pitch);
    const dir = new THREE.Vector3(Math.sin(this.yaw) * cp, sp2, Math.cos(this.yaw) * cp);
    // pull in toward the player if terrain blocks the view
    let d = this.dist;
    for (let i = 1; i <= 8; i++) {
      const t = (d * i) / 8;
      const px = this.focus.x + dir.x * t, pz = this.focus.z + dir.z * t, py = this.focus.y + dir.y * t;
      const g = world.groundHeight(px, pz) + 0.35;
      if (py < g) { d = Math.max(1.2, t - 0.3); break; }
    }
    const pos = this.focus.clone().addScaledVector(dir, d);
    const wsc = world.waterSurface(pos.x, pos.z);
    if (!isFinite(wsc)) this.camWater = -Infinity;
    else if (this.camWater === undefined || !isFinite(this.camWater)) this.camWater = wsc;
    else this.camWater += (wsc - this.camWater) * (1 - Math.exp(-dt * (wsc > this.camWater ? 14 : 1.5)));
    const floor = Math.max(world.groundHeight(pos.x, pos.z) + 0.35, (isFinite(this.camWater) ? this.camWater : -1e9) + 0.75);
    if (pos.y < floor) pos.y = floor;
    // over the shoulder while aiming a spell: the view slides right and closes in a little, so the middle of the
    // screen (where a spell goes) is past him, not behind his back
    this.shoulderK = (this.shoulderK || 0) + ((this.shoulderT || 0) - (this.shoulderK || 0)) * (1 - Math.exp(-dt * 7));
    const sh = this.right().multiplyScalar(0.85 * this.shoulderK);
    if (this.shoulderK > 0.001) { pos.add(sh); pos.addScaledVector(dir, -0.9 * this.shoulderK); pos.y += 0.1 * this.shoulderK; }
    this.collideHook?.(this.focus, pos);
    this.cam.position.copy(pos);
    // look slightly above the head so the horizon sits higher in frame
    const look = this.focus.clone().add(sh); look.y += 0.25 + Math.max(0, -this.pitch) * 0.6;
    this.cam.lookAt(look);
    // a scripted view (reading the map): blend from the orbit view toward it by manual.k
    if (this.manual && this.manual.k > 0.001) {
      // eased (smootherstep); with a control point the camera arcs round on a curve instead of a straight line
      const k0 = this.manual.k, k = k0 * k0 * k0 * (k0 * (k0 * 6 - 15) + 10);
      if (this.manual.ctrl) {
        const a = this.cam.position.clone(), c = this.manual.ctrl, b = this.manual.pos;
        this.cam.position.copy(a.multiplyScalar((1 - k) * (1 - k))).addScaledVector(c, 2 * k * (1 - k)).addScaledVector(b, k * k);
      } else this.cam.position.lerp(this.manual.pos, k);
      this.cam.lookAt(look.lerp(this.manual.look, k));
      if (this.manual.fov) { this.cam.fov = THREE.MathUtils.lerp(this.baseFov ?? (this.baseFov = this.cam.fov), this.manual.fov, k); this.cam.updateProjectionMatrix(); }
      return;
    }
    if (this.baseFov && this.cam.fov !== this.baseFov) { this.cam.fov = this.baseFov; this.cam.updateProjectionMatrix(); }
    // a kick wider (a dash) or the rush of speed (gliding fast)
    if ((this.fovKick || 0) > 0.05) { this.baseFov = this.baseFov ?? this.cam.fov; this.cam.fov = this.baseFov + this.fovKick; this.cam.updateProjectionMatrix(); }
    if (this.quake > 0.01) {   // the ground itself heaving (a sandworm close by)
      const q = this.quake, t = performance.now() * 0.001;
      this.cam.position.x += (Math.sin(t * 23.1) + Math.sin(t * 37.7)) * 0.09 * q;
      this.cam.position.y += (Math.sin(t * 29.3) + Math.sin(t * 17.9)) * 0.12 * q;
      this.cam.position.z += (Math.sin(t * 31.7) + Math.sin(t * 13.3)) * 0.09 * q;
    }
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 3);
      this.cam.position.y += (Math.random() - 0.5) * 0.03 * this.shake;
    }
  }
  // camera-relative movement basis
  forward() { return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }
  right() { return new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)); }
}
