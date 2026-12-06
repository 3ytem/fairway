import * as THREE from 'three';

// The world remembers the traveler: footprints pressed into sand, grass trampled flat, and ripples on
// the water. Both are small GPU textures, so they cost almost nothing.
//  - prints: world-locked, wrapping every PRINT_SIZE metres. R = boot print depth, G = trampled grass.
//    A slow fade pass lets old prints soften and the grass stand back up.
//  - ripples: a wave-equation simulation around the traveler (R height, G previous, B churned foam).
const PRINT_SIZE = 64, PRINT_RES = 2048;   // 3 cm per texel: a boot print is ~5 x 11 texels
const RIP_SIZE = 48, RIP_RES = 256;

const quadVS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export class Interaction {
  constructor(renderer) {
    this.r = renderer;
    const rtOpt = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.prints = new THREE.WebGLRenderTarget(PRINT_RES, PRINT_RES, { ...rtOpt, type: THREE.UnsignedByteType });
    this.prints.texture.wrapS = this.prints.texture.wrapT = THREE.RepeatWrapping;
    this.rip = [0, 1].map(() => { const t = new THREE.WebGLRenderTarget(RIP_RES, RIP_RES, rtOpt); t.texture.wrapS = t.texture.wrapT = THREE.RepeatWrapping; return t; });
    this.ripI = 0;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.scene = new THREE.Scene(); this.scene.add(this.quad);
    // stamp: an oriented boot print (sole + heel) or a soft round brush
    this.stampMat = new THREE.ShaderMaterial({
      uniforms: { uC: { value: new THREE.Vector2() }, uS: { value: new THREE.Vector2(0.14, 0.32) }, uRot: { value: 0 }, uK: { value: new THREE.Vector4(1, 0.5, 0, 0) }, uShape: { value: 0 } },
      vertexShader: `uniform vec2 uC; uniform vec2 uS; uniform float uRot; varying vec2 vUv;
        void main(){ vUv = uv; vec2 p = (uv - 0.5) * uS * 2.0; float c = cos(uRot), s = sin(uRot);
          p = vec2(c * p.x + s * p.y, -s * p.x + c * p.y); gl_Position = vec4(uC + p, 0.0, 1.0); }`,
      fragmentShader: `uniform vec4 uK; uniform float uShape; varying vec2 vUv;
        void main(){ vec2 q = vUv * 2.0 - 1.0; float v;
          if (uShape < 0.5) {
            float sole = 1.0 - smoothstep(0.55, 0.95, length(vec2(q.x * 1.25, (q.y - 0.28) * 1.35)));
            float heel = 1.0 - smoothstep(0.45, 0.85, length(vec2(q.x * 1.35, (q.y + 0.62) * 2.6)));
            v = max(sole, heel);
          } else v = 1.0 - smoothstep(0.2, 1.0, length(q));
          gl_FragColor = vec4(uK.x * v, uK.y * (1.0 - smoothstep(0.0, 1.0, length(q))), uK.z * (1.0 - smoothstep(0.45, 1.0, length(q))), 1.0); }`,
      transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    this.stampMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.stampMat);
    this.stampScene = new THREE.Scene(); this.stampScene.add(this.stampMesh);
    this.fadeMat = new THREE.ShaderMaterial({
      uniforms: { uK: { value: new THREE.Vector3(1 / 255, 3 / 255, 1 / 255) } }, vertexShader: quadVS,
      fragmentShader: `uniform vec3 uK; void main(){ gl_FragColor = vec4(uK.x, uK.y, uK.z, 0.0); }`,
      transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.ReverseSubtractEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    this.simMat = new THREE.ShaderMaterial({
      uniforms: { uPrev: { value: null }, uTex: { value: 1 / RIP_RES }, uImp: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) }, uN: { value: 0 }, uFocus: { value: new THREE.Vector2() } },
      vertexShader: quadVS,
      fragmentShader: `uniform sampler2D uPrev; uniform float uTex; uniform vec4 uImp[8]; uniform int uN; uniform vec2 uFocus; varying vec2 vUv;
        void main(){
          vec4 c = texture2D(uPrev, vUv);
          float l = texture2D(uPrev, vUv + vec2(-uTex, 0.0)).r, r = texture2D(uPrev, vUv + vec2(uTex, 0.0)).r;
          float d = texture2D(uPrev, vUv + vec2(0.0, -uTex)).r, u = texture2D(uPrev, vUv + vec2(0.0, uTex)).r;
          // rings spread a few metres and die out: well damped, and absorbed past ~5 m from the traveler so
          // nothing travels round the wrapping texture and comes back
          vec2 fd = vUv - uFocus; fd -= floor(fd + 0.5);
          float far = smoothstep(${(4.5 / RIP_SIZE).toFixed(4)}, ${(9 / RIP_SIZE).toFixed(4)}, length(fd));
          float h = (2.0 * c.r - c.g + 0.40 * (l + r + d + u - 4.0 * c.r)) * mix(0.955, 0.80, far);
          float foam = c.b * mix(0.93, 0.6, far);
          for (int i = 0; i < 8; i++) { if (i >= uN) break; vec2 dd = vUv - uImp[i].xy; dd -= floor(dd + 0.5);
            float k = exp(-dot(dd, dd) / (uImp[i].z * uImp[i].z)); h += uImp[i].w * k; foam = max(foam, k * min(0.45, abs(uImp[i].w) * 2.0)); }
          gl_FragColor = vec4(clamp(h, -1.0, 1.0), c.r, foam, 1.0); }`,
      depthTest: false, depthWrite: false,
    });
    this.imps = [];
    this.fadeT = 0;
    for (const t of [this.prints, ...this.rip]) { renderer.setRenderTarget(t); renderer.setClearColor(0x000000, 0); renderer.clear(); }
    renderer.setRenderTarget(null);
    this.uniforms = {
      uPrints: { value: this.prints.texture }, uPrintsXform: { value: new THREE.Vector4(0, 0, 1 / PRINT_SIZE, 55) },
      uRipple: { value: this.rip[0].texture }, uRippleXform: { value: new THREE.Vector4(0, 0, 1 / RIP_SIZE, RIP_SIZE * 0.45) },
    };
  }
  // world position -> clip coords of the wrapping print texture
  printClip(x, z) {
    const u = ((x / PRINT_SIZE) % 1 + 1) % 1, v = ((z / PRINT_SIZE) % 1 + 1) % 1;
    return new THREE.Vector2(u * 2 - 1, v * 2 - 1);
  }
  footprint(x, z, yaw, depth = 1, grass = 1) {
    const m = this.stampMat.uniforms;
    m.uS.value.set((0.085 / PRINT_SIZE) * 2, (0.17 / PRINT_SIZE) * 2);
    m.uRot.value = yaw; m.uK.value.set(depth, 0, 0, 0); m.uShape.value = 0;
    this.draw(this.prints, this.stampScene, this.printClip(x, z));
    // trample a wider patch of grass
    m.uS.value.set((0.35 / PRINT_SIZE) * 2, (0.45 / PRINT_SIZE) * 2); m.uK.value.set(0, grass, 0, 0); m.uShape.value = 1;
    this.draw(this.prints, this.stampScene, this.printClip(x, z));
  }
  // the snow (or soft sand) pushed aside where he wades: a round trench of radius r metres
  trench(x, z, r = 0.5) {
    const m = this.stampMat.uniforms;
    m.uS.value.set((r / PRINT_SIZE) * 2, (r / PRINT_SIZE) * 2); m.uRot.value = 0; m.uK.value.set(0, 0, 1, 0); m.uShape.value = 1;
    this.draw(this.prints, this.stampScene, this.printClip(x, z));
  }
  draw(target, scene, c) {
    this.stampMat.uniforms.uC.value.copy(c);
    const r = this.r, prev = r.getRenderTarget(), auto = r.autoClear;
    r.autoClear = false; r.setRenderTarget(target); r.render(scene, this.cam); r.setRenderTarget(prev); r.autoClear = auto;
  }
  // a disturbance on the water: radius in metres, strength (+ pushes up, - down)
  splash(x, z, radius, strength) {
    if (this.imps.length >= 8) return;
    const u = ((x / RIP_SIZE) % 1 + 1) % 1, v = ((z / RIP_SIZE) % 1 + 1) % 1;
    this.imps.push(new THREE.Vector4(u, v, radius / RIP_SIZE, strength));
  }
  update(dt, focus) {
    const r = this.r, prev = r.getRenderTarget(), auto = r.autoClear;
    r.autoClear = false;
    // slow fade of prints/trampling
    this.fadeT += dt;
    if (this.fadeT > 0.5) {
      this.fadeT = 0; this.quad.material = this.fadeMat;
      r.setRenderTarget(this.prints); r.render(this.scene, this.cam);
    }
    // two ripple steps per frame
    this.quad.material = this.simMat;
    for (let s = 0; s < 2; s++) {
      const src = this.rip[this.ripI], dst = this.rip[1 - this.ripI];
      this.simMat.uniforms.uPrev.value = src.texture;
      const n = s === 0 ? this.imps.length : 0;
      this.imps.forEach((v, i) => this.simMat.uniforms.uImp.value[i].copy(v));
      this.simMat.uniforms.uN.value = n;
      this.simMat.uniforms.uFocus.value.set(((focus.x / RIP_SIZE) % 1 + 1) % 1, ((focus.z / RIP_SIZE) % 1 + 1) % 1);
      r.setRenderTarget(dst); r.render(this.scene, this.cam);
      this.ripI = 1 - this.ripI;
    }
    this.imps.length = 0;
    this.uniforms.uRipple.value = this.rip[this.ripI].texture;
    r.setRenderTarget(prev); r.autoClear = auto;
  }
}
