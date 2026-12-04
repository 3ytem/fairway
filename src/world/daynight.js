import * as THREE from 'three';
import { atmUniforms, makeEnvMap } from './atmosphere.js';
// the sun direction the old baked shadows were made for (kept as the reference afternoon light)
const SUN_DIR = (() => { const v = [-0.80, 0.29, 0.52]; const l = Math.hypot(...v); return v.map((x) => x / l); })();

// Day and night. The sun crosses from east (+x) to west (-x), arcing through the south (+z); the sky,
// the sunlight and the haze follow its height through golden hour, a long red sunset with the belt of
// Venus, blue hour, and a moonlit night under stars. By night the key light is the moon.
const V = (r, g, b) => new THREE.Vector3(r, g, b);
// keyed by the sun's height (y of its direction)
const KEYS = [
  //  elev   zenith                    horizon (cool side)       horizon (sun side)        sun glow              sunlight (HDR)                dusk
  [-0.30, V(0.0025, 0.0045, 0.012), V(0.010, 0.016, 0.032), V(0.012, 0.016, 0.030), V(0.0, 0.0, 0.0), V(0, 0, 0), 0.0],
  [-0.13, V(0.005, 0.009, 0.026), V(0.028, 0.032, 0.066), V(0.10, 0.055, 0.065), V(0.30, 0.12, 0.10), V(0, 0, 0), 0.30],
  [-0.05, V(0.016, 0.026, 0.080), V(0.11, 0.095, 0.19), V(0.55, 0.18, 0.10), V(0.80, 0.25, 0.12), V(0, 0, 0), 0.85],
  [0.00, V(0.035, 0.050, 0.150), V(0.30, 0.24, 0.38), V(0.98, 0.30, 0.10), V(1.0, 0.34, 0.10), V(1.3, 0.48, 0.17), 1.0],
  [0.05, V(0.045, 0.075, 0.200), V(0.36, 0.34, 0.48), V(1.0, 0.42, 0.14), V(1.0, 0.45, 0.16), V(2.2, 1.10, 0.48), 0.80],
  [0.15, V(0.050, 0.120, 0.320), V(0.40, 0.48, 0.62), V(1.0, 0.60, 0.32), V(1.0, 0.62, 0.30), V(3.0, 2.10, 1.26), 0.25],
  [0.30, V(0.055, 0.150, 0.380), V(0.42, 0.55, 0.70), V(0.98, 0.70, 0.46), V(1.0, 0.72, 0.42), V(3.4, 2.86, 2.18), 0.0],
  [0.65, V(0.050, 0.160, 0.420), V(0.45, 0.60, 0.78), V(0.80, 0.74, 0.62), V(1.0, 0.85, 0.65), V(3.8, 3.65, 3.42), 0.0],
];
const sm = (a, b, x) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const BAKED = new THREE.Vector3(...SUN_DIR);

export class DayNight {
  constructor(hour = 16.0) {
    this.hour = hour;         // 0..24
    this.speed = 1;           // multiplier (debug)
    this.envT = 0; this.env = null;
    this.sunTrue = new THREE.Vector3(); this.moon = new THREE.Vector3();
    this.night = 0; this.elev = 0;
    this.out = { z: V(0, 0, 0), c: V(0, 0, 0), w: V(0, 0, 0), g: V(0, 0, 0), s: V(0, 0, 0), d: 0 };
  }
  // real seconds per game hour: unhurried days, a long sunset, nights that pass a little quicker
  rate(h) {
    const night = h > 21 || h < 4.5;
    return 1 / (night ? 22 : 48);
  }
  static sunDir(hour, out = new THREE.Vector3()) {
    const th = ((hour - 6) / 12) * Math.PI;
    return out.set(Math.cos(th), 0.78 * Math.sin(th), 0.42 * Math.sin(th) + 0.38).normalize();
  }
  sample(e) {
    const o = this.out;
    let i = 0; while (i < KEYS.length - 2 && e > KEYS[i + 1][0]) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    const t = sm(0, 1, (e - a[0]) / (b[0] - a[0]));
    o.z.lerpVectors(a[1], b[1], t); o.c.lerpVectors(a[2], b[2], t); o.w.lerpVectors(a[3], b[3], t); o.g.lerpVectors(a[4], b[4], t); o.s.lerpVectors(a[5], b[5], t);
    o.d = a[6] + (b[6] - a[6]) * t;
    return o;
  }
  update(dt, { light, renderer, scene, post }) {
    this.hour = (this.hour + dt * this.speed * this.rate(this.hour)) % 24;
    const u = atmUniforms();
    DayNight.sunDir(this.hour, this.sunTrue);
    this.moon.copy(this.sunTrue).negate().add(V(0.22, 0.30, -0.25)).normalize();
    const e = this.elev = this.sunTrue.y;
    const k = this.sample(e);
    this.night = sm(-0.04, -0.16, e);
    u.uSunTrue.value.copy(this.sunTrue); u.uMoonDir.value.copy(this.moon);
    u.uZenith.value.copy(k.z); u.uHorizCool.value.copy(k.c); u.uHorizWarm.value.copy(k.w); u.uGlow.value.copy(k.g);
    u.uDusk.value = k.d; u.uNight.value = this.night; u.uSunVis.value = sm(-0.035, 0.0, e);
    u.uBakeShK.value = sm(0.96, 0.995, this.sunTrue.dot(BAKED)) * sm(0.0, 0.1, e);
    // key light: the sun, or after it is gone the moon
    const key = u.uSunDir.value;
    const moonUp = sm(-0.02, 0.12, this.moon.y);
    if (e > -0.035) { key.copy(this.sunTrue); if (key.y < 0.02) key.y = 0.02; key.normalize(); u.uSunColor.value.copy(k.s); }
    else { key.copy(this.moon); if (key.y < 0.05) key.y = 0.05; key.normalize(); u.uSunColor.value.set(0.30, 0.36, 0.52).multiplyScalar(0.55 * this.night * moonUp); }
    if (light) {
      const c = u.uSunColor.value, I = Math.max(c.x, c.y, c.z, 1e-4);
      light.color.setRGB(c.x / I, c.y / I, c.z / I); light.intensity = I;
    }
    // eyes adjust: open up at night (a moonlit world, not a black screen)
    if (post) post.final.uniforms.uExposure.value = 1.0 + 1.35 * this.night + 0.25 * sm(0.1, -0.05, e) * (1 - this.night);
    // relight the environment map now and then
    this.envT -= dt;
    if (renderer && scene && this.envT <= 0) {
      this.envT = 3.0;
      const env = makeEnvMap(renderer);   // re-filtered into the same target
      if (scene.environment !== env) scene.environment = env;
    }
  }
  get label() { const h = Math.floor(this.hour), m = Math.floor((this.hour - h) * 60); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }
}
