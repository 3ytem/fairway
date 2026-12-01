import * as THREE from 'three';
import { mulberry32 } from './noise.js';

// FFT ocean (Tessendorf). A Phillips wind-wave spectrum is evolved in time and turned into a tiling
// displacement field with an inverse FFT on the GPU every frame (256 x 256, Stockham butterflies).
// Height and both horizontal (choppy) displacements are packed into one complex transform:
//   rg = (Dx, Dy) via  hX + i*h,   ba = Dz via hZ   (all real-valued after the inverse transform).
// Outputs: `disp` (xyz displacement, metres) and `nrm` (normal xyz + foam from the Jacobian).
// The strongest spectral components are also exported so the CPU can follow the same waves.
const G = 9.81;
const VS = `void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export class OceanFFT {
  constructor(renderer, { N = 256, size = 220, wind = [7.5, -6.5], amp = 1, chop = 1.5, sigma = 0.45, seed = 4 } = {}) {
    this.r = renderer; this.N = N; this.size = size; this.chop = chop;
    const opt = (type) => ({ type, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: false });
    this.ping = new THREE.WebGLRenderTarget(N, N, opt(THREE.FloatType));
    this.pong = new THREE.WebGLRenderTarget(N, N, opt(THREE.FloatType));
    const filt = { ...opt(THREE.HalfFloatType), minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true };
    this.disp = new THREE.WebGLRenderTarget(N, N, filt);
    this.nrm = new THREE.WebGLRenderTarget(N, N, filt);
    for (const t of [this.disp, this.nrm]) { t.texture.wrapS = t.texture.wrapT = THREE.RepeatWrapping; t.texture.anisotropy = 8; }

    // ---- initial spectrum h0(k) on the CPU (Phillips, directional, small waves suppressed)
    const rnd = mulberry32(seed);
    const gauss = () => { let u = 0, v = 0; while (u === 0) u = rnd(); v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
    const ws = Math.hypot(wind[0], wind[1]), wd = [wind[0] / ws, wind[1] / ws];
    const Lw = (ws * ws) / G, lsmall = Lw / 600;
    const data = new Float32Array(N * N * 4);
    const comps = [];
    let energy = 0;
    const kOf = (i) => (i < N / 2 ? i : i - N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const kx = (2 * Math.PI * kOf(i)) / size, kz = (2 * Math.PI * kOf(j)) / size;
      const k = Math.hypot(kx, kz);
      let P = 0;
      if (k > 1e-6) {
        const cosw = (kx * wd[0] + kz * wd[1]) / k;
        P = Math.exp(-1 / (k * k * Lw * Lw)) / (k * k * k * k) * Math.pow(Math.abs(cosw), 2.0) * Math.exp(-k * k * lsmall * lsmall);
        if (cosw < 0) P *= 0.12;                 // waves running against the wind are weak
      }
      const s = Math.sqrt(P / 2);
      const re = gauss() * s, im = gauss() * s;
      const o = (j * N + i) * 4;
      data[o] = re; data[o + 1] = im;
      energy += re * re + im * im;
    }
    // normalise to the requested height standard deviation (Hs ~ 4 sigma)
    const scale = (sigma * amp) / Math.sqrt(Math.max(energy, 1e-12));
    for (let q = 0; q < N * N; q++) { data[q * 4] *= scale; data[q * 4 + 1] *= scale; }
    // strongest components for the CPU mirror
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const o = (j * N + i) * 4, a = Math.hypot(data[o], data[o + 1]);
      if (a > 0) comps.push([a, i, j]);
    }
    comps.sort((a, b) => b[0] - a[0]);
    this.cpuWaves = comps.slice(0, 48).map(([a, i, j]) => {
      const o = (j * N + i) * 4, mi = (N - i) % N, mj = (N - j) % N, om = (mj * N + mi) * 4;
      const kx = (2 * Math.PI * kOf(i)) / size, kz = (2 * Math.PI * kOf(j)) / size;
      return { kx, kz, w: Math.sqrt(G * Math.hypot(kx, kz)), h0r: data[o], h0i: data[o + 1], hmr: data[om], hmi: data[om + 1] };
    });
    this.h0 = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.FloatType);
    this.h0.minFilter = this.h0.magFilter = THREE.NearestFilter; this.h0.needsUpdate = true;

    // ---- passes
    this.specMat = new THREE.ShaderMaterial({
      uniforms: { uH0: { value: this.h0 }, uT: { value: 0 }, uN: { value: N }, uSize: { value: size }, uChop: { value: chop } },
      vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D uH0; uniform float uT, uN, uSize, uChop;
        vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
        vec2 mulI(vec2 a) { return vec2(-a.y, a.x); }
        void main(){
          vec2 c = gl_FragCoord.xy - 0.5;
          vec2 nm = vec2(c.x < uN * 0.5 ? c.x : c.x - uN, c.y < uN * 0.5 ? c.y : c.y - uN);
          vec2 kv = 6.28318530718 * nm / uSize;
          float k = length(kv);
          vec2 h0 = texelFetch(uH0, ivec2(c), 0).rg;
          vec2 h0m = texelFetch(uH0, ivec2(mod(uN - c, uN)), 0).rg; h0m.y = -h0m.y;
          float w = sqrt(9.81 * k);
          float ph = mod(w * uT, 6.28318530718);
          vec2 e = vec2(cos(ph), sin(ph));
          vec2 h = cmul(h0, e) + cmul(h0m, vec2(e.x, -e.y));
          vec2 hX = k > 0.0 ? -mulI(h * (kv.x / k)) * uChop : vec2(0.0);
          vec2 hZ = k > 0.0 ? -mulI(h * (kv.y / k)) * uChop : vec2(0.0);
          if (k == 0.0) h = vec2(0.0);
          gl_FragColor = vec4(hX + mulI(h), hZ);
        }`,
    });
    this.fftMat = new THREE.ShaderMaterial({
      uniforms: { uIn: { value: null }, uN: { value: N }, uSub: { value: 2 }, uHoriz: { value: 1 } },
      vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D uIn; uniform float uN, uSub, uHoriz;
        vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
        void main(){
          vec2 c = gl_FragCoord.xy - 0.5;
          float idx = uHoriz > 0.5 ? c.x : c.y;
          float evenIdx = floor(idx / uSub) * (uSub * 0.5) + mod(idx, uSub * 0.5);
          ivec2 pe = uHoriz > 0.5 ? ivec2(evenIdx, c.y) : ivec2(c.x, evenIdx);
          ivec2 po = uHoriz > 0.5 ? ivec2(evenIdx + uN * 0.5, c.y) : ivec2(c.x, evenIdx + uN * 0.5);
          vec4 ev = texelFetch(uIn, pe, 0), od = texelFetch(uIn, po, 0);
          float a = 6.28318530718 * (idx / uSub);
          vec2 tw = vec2(cos(a), sin(a));
          gl_FragColor = vec4(ev.xy + cmul(tw, od.xy), ev.zw + cmul(tw, od.zw));
        }`,
    });
    this.outMat = new THREE.ShaderMaterial({
      uniforms: { uIn: { value: null }, uN: { value: N } },
      vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: `precision highp float; uniform sampler2D uIn;
        void main(){ vec4 v = texelFetch(uIn, ivec2(gl_FragCoord.xy - 0.5), 0); gl_FragColor = vec4(v.x, v.y, v.z, 1.0); }`,
    });
    this.nrmMat = new THREE.ShaderMaterial({
      uniforms: { uDisp: { value: this.disp.texture }, uN: { value: N }, uSize: { value: size } },
      vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D uDisp; uniform float uN, uSize;
        vec3 D(ivec2 p) { return texelFetch(uDisp, ivec2(mod(vec2(p), uN)), 0).xyz; }
        void main(){
          ivec2 c = ivec2(gl_FragCoord.xy - 0.5);
          float dx = uSize / uN;
          vec3 l = D(c - ivec2(1, 0)), r = D(c + ivec2(1, 0)), b = D(c - ivec2(0, 1)), t = D(c + ivec2(0, 1));
          vec3 tx = vec3(2.0 * dx, 0.0, 0.0) + (r - l), tz = vec3(0.0, 0.0, 2.0 * dx) + (t - b);
          vec3 n = normalize(cross(tz, tx));
          // Jacobian of the horizontal displacement: < 1 where the surface folds -> whitecaps
          float jxx = 1.0 + (r.x - l.x) / (2.0 * dx), jzz = 1.0 + (t.z - b.z) / (2.0 * dx);
          float jxz = (t.x - b.x) / (2.0 * dx), jzx = (r.z - l.z) / (2.0 * dx);
          float J = jxx * jzz - jxz * jzx;
          gl_FragColor = vec4(n, J);
        }`,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.qs = new THREE.Scene(); this.qs.add(this.quad);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }
  // exact surface height at a few world points (GPU readback of a tiny probe target)
  initProbe() {
    this.probeRT = new THREE.WebGLRenderTarget(4, 1, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.probeMat = new THREE.ShaderMaterial({
      uniforms: { uDisp: { value: this.disp.texture }, uPts: { value: [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()] }, uSize: { value: this.size } },
      vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: `precision highp float; uniform sampler2D uDisp; uniform vec2 uPts[4]; uniform float uSize;
        void main(){ int i = int(gl_FragCoord.x); vec2 p = i == 0 ? uPts[0] : i == 1 ? uPts[1] : i == 2 ? uPts[2] : uPts[3];
          // undo the horizontal displacement once so we read the height that ends up above p
          vec3 d = textureLod(uDisp, p / uSize, 0.0).xyz;
          vec3 d2 = textureLod(uDisp, (p - d.xz) / uSize, 0.0).xyz;
          gl_FragColor = vec4(d2, 1.0); }`,
    });
    this.probeOut = new Float32Array(16);
  }
  probe(points) {
    if (!this.probeRT) this.initProbe();
    points.forEach((p, i) => this.probeMat.uniforms.uPts.value[i].set(p[0], p[1]));
    const r = this.r, prev = r.getRenderTarget(), ac = r.autoClear; r.autoClear = false;
    // read back without stalling the GPU: the answer arrives a frame or two later (the waves barely move in that time)
    if (!this.probePending) {
      this.pass(this.probeMat, this.probeRT);
      const buf = new Float32Array(16);
      this.probePending = r.readRenderTargetPixelsAsync(this.probeRT, 0, 0, 4, 1, buf).then(() => { this.probeOut.set(buf); this.probePending = null; }).catch(() => { this.probePending = null; });
    }
    r.setRenderTarget(prev); r.autoClear = ac;
    return [0, 1, 2, 3].map((i) => this.probeOut[i * 4 + 1]);
  }
  pass(mat, target) { this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.qs, this.cam); }
  update(t) {
    const r = this.r, prev = r.getRenderTarget(), ac = r.autoClear; r.autoClear = false;
    this.specMat.uniforms.uT.value = t;
    this.pass(this.specMat, this.ping);
    let src = this.ping, dst = this.pong;
    for (const horiz of [1, 0]) for (let sub = 2; sub <= this.N; sub *= 2) {
      this.fftMat.uniforms.uIn.value = src.texture; this.fftMat.uniforms.uSub.value = sub; this.fftMat.uniforms.uHoriz.value = horiz;
      this.pass(this.fftMat, dst); [src, dst] = [dst, src];
    }
    this.outMat.uniforms.uIn.value = src.texture; this.pass(this.outMat, this.disp);
    this.pass(this.nrmMat, this.nrm);
    r.setRenderTarget(prev); r.autoClear = ac;
  }
  // CPU mirror of the dominant waves (height only)
  height(x, z, t) {
    let y = 0;
    for (const c of this.cpuWaves) {
      const ph = c.kx * x + c.kz * z, cw = Math.cos(c.w * t), sw = Math.sin(c.w * t);
      // h = h0 e^{iwt} + conj(h0(-k)) e^{-iwt};  contribution Re(h e^{ik.x})
      const hr = c.h0r * cw - c.h0i * sw + c.hmr * cw - c.hmi * sw;   // conj(h0m) * e^{-iwt}: (hmr - i hmi)(cw - i sw)
      const hi = c.h0r * sw + c.h0i * cw - c.hmr * sw - c.hmi * cw;
      y += hr * Math.cos(ph) - hi * Math.sin(ph);
    }
    return y;
  }
}
