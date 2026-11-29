// Works out what the traveler should hear from the world around them: how close the sea is and in
// which direction, whether the coast is beach or cliff, grass and forest nearby, height (wind),
// waterfalls, and being in the water. Feeds AudioEngine.setMix().
export class Ambience {
  constructor() { this.t = 0; this.mix = {}; }

  update(dt, ctl, cam, world, audio) {
    this.t -= dt;
    if (this.t > 0) { audio.setMix(this.mix, dt); return; }
    this.t = 0.25;
    const p = ctl.pos;
    const camLook = cam.yaw + Math.PI; // direction the camera faces
    // ---- sea: sample rings around the player
    let near = 1e9, sx = 0, sz = 0, wsum = 0, cliffy = 0, cn = 0;
    const R = [6, 16, 35, 70, 130, 220];
    for (const r of R) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r;
        const d = world.waterSurface(x, z) - world.groundHeight(x, z);
        if (d > 0.4 && world.isSea(x, z)) {
          if (r < near) near = r;
          const w = 1 / r; sx += Math.sin(a) * w; sz += Math.cos(a) * w; wsum += w;
        } else if (r <= 70) { const g = world.groundHeight(x, z); if (g > 8) { cliffy += 1; } cn++; }
      }
    }
    const alt = Math.max(0, p.y - Math.max(0, world.seaLevel ?? 0));
    const shoreK = near < 1e8 ? 1 - smooth(8, 260, near + alt * 1.5) : 0;
    const dirYaw = wsum > 0 ? Math.atan2(sx, sz) : 0;
    const pan = wsum > 0 ? Math.sin(dirYaw - camLook) * -0.6 : 0;
    const beachy = 1 - smooth(4, 30, alt);
    const ocean_beach = shoreK * (0.35 + 0.65 * beachy);
    const ocean_cliffs = shoreK * (0.25 + 0.75 * (1 - beachy)) * 0.85 + (near < 1e8 ? 0.12 : 0);
    // ---- in the water
    const wade = ctl.wadeDepth;
    const water_lap = 0;   // the lake-dock trickle sounded wrong on the traveler; the sea beds carry it
    const rock_lap = Math.max(shoreK * world.rockyShore(p.x, p.z) * 0.8, ctl.swimming ? 0.55 : smooth(0.05, 0.6, wade) * 0.4);
    // ---- land beds
    const grass = world.grassAround(p.x, p.z);
    const forest = world.forestAround(p.x, p.z);
    const meadow = grass * (1 - forest * 0.6) * (1 - smooth(60, 200, alt)) * 0.85;
    const wood = forest * 0.9;
    // ---- wind: always a little, more with height and speed
    const wind_soft = 0.35 + 0.35 * smooth(10, 120, alt) + 0.15 * smooth(2, 5, ctl.speed);
    const wind_strong = smooth(70, 220, alt) * 0.8 + (ctl.grounded ? 0 : 0.1);
    // ---- waterfalls
    let wf_near = 0, wf_far = 0, wfPan = 0;
    for (const w of world.waterfalls || []) {
      const dx = w.pos[0] - p.x, dz = w.pos[2] - p.z, dy = w.pos[1] - p.y;
      const d = Math.hypot(dx, dz, dy * 0.4);
      const s = w.size || 1;
      const n = (1 - smooth(20 * s, 260 * s, d)) * 1.0;
      const f = (1 - smooth(150 * s, 1600 * s, d)) * 0.8;
      if (n + f > wf_near + wf_far) wfPan = Math.sin(Math.atan2(dx, dz) - camLook) * -0.7;
      wf_near = Math.max(wf_near, n); wf_far = Math.max(wf_far, f);
    }
    let engine = 0, engPan = 0;
    if (world.airship) {
      const c = world.airship.centerWorld(); const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz, (c.y - p.y) * 0.7);
      engine = (0.35 + 0.65 * Math.abs(world.airship.S.throttle)) * (1 - smooth(10, 380, d));
      engPan = Math.sin(Math.atan2(dx, dz) - camLook) * -0.6 * smooth(8, 30, d);
    }
    // near the falls the sea fades so the roar reads
    const duck = 1 - 0.5 * wf_near;
    this.mix = {
      ocean_beach: { v: ocean_beach * duck, pan, lp: 1200 + 16000 * (1 - smooth(20, 220, near)) },
      ocean_cliffs: { v: ocean_cliffs * duck, pan, lp: 900 + 9000 * shoreK },
      water_lap: { v: water_lap },
      rock_lap: { v: rock_lap * duck, pan },
      meadow: { v: meadow },
      forest: { v: wood },
      wind_soft: { v: wind_soft * (1 - 0.3 * wf_near) },
      wind_strong: { v: wind_strong },
      waterfall_near: { v: wf_near * 1.1, pan: wfPan },
      waterfall_far: { v: wf_far * (1 - wf_near * 0.4), pan: wfPan * 0.6, lp: 600 + 4000 * wf_far },
      airship_engine: { v: engine * 0.9, pan: engPan, lp: 900 + 9000 * engine },
      worm_rumble: { v: (world.worms?.W.rumble ?? 0) * 1.2, lp: 300 + 900 * (world.worms?.W.rumble ?? 0) },
    };
    audio.setMix(this.mix, dt);
  }
}
function smooth(a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
