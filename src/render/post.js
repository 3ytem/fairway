import * as THREE from 'three';

// HDR pipeline: scene -> half-float target (with depth) -> [clouds] -> bloom -> filmic tone map + grade.
// Soft effects (dust, sand spray, sword trails, magic) live on FX_LAYER and are drawn after the clouds, so the
// clouds never cut a hard edge through a dust cloud in front of the sky.
export const FX_LAYER = 1;
const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export class Post {
  constructor(renderer) {
    this.r = renderer;
    this.scale = 1;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.qs = new THREE.Scene(); this.qs.add(this.quad);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.bright = new THREE.ShaderMaterial({
      uniforms: { uSrc: { value: null }, uTh: { value: 1.2 } }, vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: `uniform sampler2D uSrc; uniform float uTh; varying vec2 vUv;
        void main(){ vec3 c = texture2D(uSrc, vUv).rgb; if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0); c = min(c, vec3(200.0)); float l = max(c.r, max(c.g, c.b));
          gl_FragColor = vec4(c * smoothstep(uTh, uTh * 2.5, l) / max(l, 1e-3) * min(l, 12.0), 1.0); }`,
    });
    this.blur = new THREE.ShaderMaterial({
      uniforms: { uSrc: { value: null }, uDir: { value: new THREE.Vector2() } }, vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: `uniform sampler2D uSrc; uniform vec2 uDir; varying vec2 vUv;
        void main(){ vec3 c = texture2D(uSrc, vUv).rgb * 0.227;
          c += (texture2D(uSrc, vUv + uDir * 1.385).rgb + texture2D(uSrc, vUv - uDir * 1.385).rgb) * 0.316;
          c += (texture2D(uSrc, vUv + uDir * 3.231).rgb + texture2D(uSrc, vUv - uDir * 3.231).rgb) * 0.070;
          gl_FragColor = vec4(c, 1.0); }`,
    });
    this.copy = new THREE.ShaderMaterial({ uniforms: { uSrc: { value: null } }, vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: 'uniform sampler2D uSrc; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(uSrc, vUv).rgb, 1.0); }' });
    this.waterScene = null;
    this.uniforms = { uScene: { value: null }, uRes: { value: new THREE.Vector2(1, 1) } };
    this.final = new THREE.ShaderMaterial({
      uniforms: { uSrc: { value: null }, uB1: { value: null }, uB2: { value: null }, uB3: { value: null }, uRes: { value: new THREE.Vector2() }, uExposure: { value: 1.0 }, uTime: { value: 0 }, uWaves: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) } },
      vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: /* glsl */ `
        uniform sampler2D uSrc, uB1, uB2, uB3; uniform vec2 uRes; uniform float uExposure; uniform float uTime; uniform vec4 uWaves[4]; varying vec2 vUv;
        float sqr(float x) { return x * x; }   // (pow of a negative number is undefined: black pixels on Metal)
        vec3 aces(vec3 x) { x *= 0.6; return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
        float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
        vec3 fetch(vec2 uv) { vec3 c = texture2D(uSrc, uv).rgb; return (any(isnan(c)) || any(isinf(c))) ? vec3(0.2, 0.25, 0.3) : min(c, vec3(200.0)); }
        void main(){
          // shockwaves (magic): a ring running out from a point on the screen bends the image as it passes
          vec2 uv = vUv; float waveK = 0.0;
          for (int i = 0; i < 4; i++) {
            vec4 W = uWaves[i]; if (W.w <= 0.0) continue;
            vec2 d = uv - W.xy; d.x *= uRes.x / uRes.y; float r = length(d);
            float k = W.w * exp(-sqr((r - W.z) / 0.045)) * sign(r - W.z + 0.02);
            uv -= (d / max(r, 1e-4)) * vec2(uRes.y / uRes.x, 1.0) * k; waveK += abs(k);
          }
          // FXAA-lite on the HDR image (edge-aware 5-tap)
          vec2 px = 1.0 / uRes;
          vec3 c = fetch(uv), n = fetch(uv + vec2(0, px.y)), s = fetch(uv - vec2(0, px.y)), e = fetch(uv + vec2(px.x, 0)), w = fetch(uv - vec2(px.x, 0));
          float lc = luma(c), ln = luma(n), ls = luma(s), le = luma(e), lw = luma(w);
          float rng = max(max(ln, ls), max(max(le, lw), lc)) - min(min(ln, ls), min(min(le, lw), lc));
          if (rng > 0.08 * max(lc, 0.2)) {
            vec2 dir = normalize(vec2(-((ln + ls) - (le + lw)), (le + lw) - (ln + ls)) + 1e-5);
            vec3 a = fetch(uv + dir * px * 0.5) + fetch(uv - dir * px * 0.5);
            c = mix(c, a * 0.5, 0.65);
          }
          vec3 bloom = texture2D(uB1, uv).rgb * 0.5 + texture2D(uB2, uv).rgb * 0.35 + texture2D(uB3, uv).rgb * 0.3;
          c += vec3(0.6, 0.8, 1.0) * waveK * 6.0;      // the wavefront catches the light
          c += bloom * 0.18;
          c *= uExposure;
          vec3 col = aces(c);
          col = pow(col, vec3(1.0 / 2.2));
          // grade: lift shadows toward teal, warm highlights, gentle saturation
          float l = luma(col);
          col = mix(col, col * vec3(0.94, 1.0, 1.04), 1.0 - smoothstep(0.0, 0.45, l));
          col = mix(col, col * vec3(1.04, 1.0, 0.94), smoothstep(0.5, 1.0, l));
          col = mix(vec3(l), col, 1.08);
          // vignette + fine grain
          vec2 q = vUv - 0.5; col *= 1.0 - dot(q, q) * 0.38;
          col += (fract(sin(dot(vUv * uRes + uTime * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.012;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.resize(innerWidth, innerHeight, renderer.getPixelRatio());
  }
  resize(w, h, pr) {
    const W = Math.floor(w * pr * this.scale), H = Math.floor(h * pr * this.scale);
    this.W = W; this.H = H;
    this.main?.dispose();
    this.main = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: true, samples: 0 });
    this.main.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
    this.bl = [2, 4, 8].map((d) => [0, 1].map(() => new THREE.WebGLRenderTarget(Math.max(1, W / d | 0), Math.max(1, H / d | 0), { type: THREE.HalfFloatType, depthBuffer: false })));
    this.final.uniforms.uRes.value.set(W, H);
    this.opaque?.dispose();
    this.opaque = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false });
    this.uniforms.uScene.value = this.opaque.texture; this.uniforms.uRes.value.set(W, H);
  }
  pass(mat, target) { this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.qs, this.cam); }
  render(scene, camera, t, extra) {
    const r = this.r;
    const layers = camera.layers.mask;
    camera.layers.set(0);
    r.setRenderTarget(this.main); r.clear(); r.render(scene, camera);
    if (this.waterScene) {
      // water is drawn last and looks through a copy of everything behind it (refraction + absorption)
      this.copy.uniforms.uSrc.value = this.main.texture; this.pass(this.copy, this.opaque);
      const ac = r.autoClear; r.autoClear = false;
      r.setRenderTarget(this.main); r.render(this.waterScene, camera);
      r.autoClear = ac;
    }
    extra?.(this.main);   // e.g. clouds composited into the HDR target
    // the soft effects, over everything (depth-tested against the scene)
    camera.layers.set(FX_LAYER);
    { const ac = r.autoClear; r.autoClear = false; r.setRenderTarget(this.main); r.render(scene, camera); r.autoClear = ac; }
    camera.layers.mask = layers;
    // bloom chain
    this.bright.uniforms.uSrc.value = this.main.texture; this.pass(this.bright, this.bl[0][0]);
    let src = this.bl[0][0].texture;
    this.bl.forEach((pair, i) => {
      if (i > 0) { this.blur.uniforms.uSrc.value = this.bl[i - 1][0].texture; this.blur.uniforms.uDir.value.set(0, 0); this.pass(this.blur, pair[0]); }
      const [a, b] = pair;
      this.blur.uniforms.uSrc.value = a.texture; this.blur.uniforms.uDir.value.set(1 / a.width, 0); this.pass(this.blur, b);
      this.blur.uniforms.uSrc.value = b.texture; this.blur.uniforms.uDir.value.set(0, 1 / a.height); this.pass(this.blur, a);
    });
    const f = this.final.uniforms;
    f.uSrc.value = this.main.texture; f.uB1.value = this.bl[0][0].texture; f.uB2.value = this.bl[1][0].texture; f.uB3.value = this.bl[2][0].texture; f.uTime.value = t;
    this.pass(this.final, null);
  }
}
