import { FX_LAYER } from '../render/post.js';
import * as THREE from 'three';

// Sand that shifts under the traveler's boots: every step on dry sand throws a little spray of grains back
// and up off the toe, which arc, fall and settle; running throws more and further. One pooled Points mesh,
// updated on the CPU (a few hundred grains at most), soft round sprites lit with the sun's colour.
const N = 480;

export class SandKick {
  constructor(scene, uniforms) {
    this.pos = new Float32Array(N * 3); this.vel = new Float32Array(N * 3);
    this.life = new Float32Array(N); this.max = new Float32Array(N); this.size = new Float32Array(N);
    this.next = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.aLife = new THREE.BufferAttribute(new Float32Array(N), 1).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1);
    g.setAttribute('aLife', this.aLife); g.setAttribute('aSize', this.aSize);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uSunColor: uniforms.uSunColor, uCol: { value: new THREE.Color(0.93, 0.76, 0.52) }, uScale: { value: 400 } },
      vertexShader: `attribute float aLife; attribute float aSize; uniform float uScale; varying float vA; varying float vS;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
          vA = aLife; vS = aSize; gl_PointSize = aLife > 0.0 ? aSize * uScale / -mv.z : 0.0; }`,
      fragmentShader: `uniform vec3 uSunColor; uniform vec3 uCol; varying float vA; varying float vS;
        void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float d = dot(q, q); if (d > 1.0) discard;
          vec3 c = uCol * (0.28 + 0.42 * min(uSunColor, vec3(1.2)));
          float puff = smoothstep(0.1, 0.16, vS);
          // grains: small solid dots; puffs: soft, faint, swelling as they fade
          float a = mix(smoothstep(1.0, 0.5, d) * 0.9, (1.0 - d) * (1.0 - d) * 0.18 * vA, puff);
          gl_FragColor = vec4(c, a * clamp(vA * 3.0, 0.0, 1.0)); }`,
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.layers.set(FX_LAYER); scene.add(this.points);
    this.geo = g;
  }
  setColor(wastes) { this.mat.uniforms.uCol.value.setRGB(...(wastes ? [0.92, 0.6, 0.36] : [0.93, 0.78, 0.55])); }
  // a step at p (sole centre), heading yaw, moving at speed
  kick(p, yaw, speed) {
    const n = Math.round(6 + Math.min(speed, 5) * 3.5);
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    for (let k = 0; k < n; k++) {
      const i = this.next; this.next = (this.next + 1) % N;
      const back = -(0.4 + Math.random() * 0.9) * (0.4 + speed * 0.35), side = (Math.random() - 0.5) * (0.6 + speed * 0.15);
      this.pos[i * 3] = p.x + fx * 0.08 + (Math.random() - 0.5) * 0.1;
      this.pos[i * 3 + 1] = p.y + 0.03;
      this.pos[i * 3 + 2] = p.z + fz * 0.08 + (Math.random() - 0.5) * 0.1;
      this.vel[i * 3] = fx * back + fz * side;
      this.vel[i * 3 + 1] = 0.5 + Math.random() * (0.6 + speed * 0.28);
      this.vel[i * 3 + 2] = fz * back - fx * side;
      this.max[i] = this.life[i] = 0.45 + Math.random() * 0.5;
      // mostly grains, a few soft puffs of dust
      const puff = k < 2 + speed * 0.5;
      this.size[i] = puff ? 0.16 + Math.random() * 0.14 : 0.035 + Math.random() * 0.04;
      if (puff) { this.vel[i * 3 + 1] *= 0.35; this.max[i] = this.life[i] = 0.7 + Math.random() * 0.5; }
    }
    this.aSize.needsUpdate = true;
  }
  update(dt, groundAt) {
    const L = this.aLife.array;
    let any = false;
    for (let i = 0; i < N; i++) {
      if (this.life[i] <= 0) { L[i] = 0; continue; }
      any = true;
      this.life[i] -= dt;
      const j = i * 3;
      const puff = this.size[i] > 0.15;
      this.vel[j + 1] -= (puff ? 0.6 : 9.0) * dt;
      const drag = Math.exp(-dt * 2.5); this.vel[j] *= drag; this.vel[j + 2] *= drag;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      // grains land and lie a moment before they vanish into the surface
      const g = groundAt(this.pos[j], this.pos[j + 2]);
      if (!puff && this.pos[j + 1] < g + 0.01) { this.pos[j + 1] = g + 0.01; this.vel[j] = this.vel[j + 1] = this.vel[j + 2] = 0; this.life[i] = Math.min(this.life[i], 0.25); }
      L[i] = this.life[i] / this.max[i];
      if (puff) { this.size[i] += dt * 0.25; this.pos[j + 1] = Math.max(this.pos[j + 1], g + 0.05); }   // dust swells as it drifts
    }
    this.points.visible = any;
    if (any) this.aSize.needsUpdate = true;
    if (any) { this.geo.attributes.position.needsUpdate = true; this.aLife.needsUpdate = true; }
  }
}
