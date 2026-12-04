import * as THREE from 'three';

// One sky model shared by everything: the sky dome, sea reflections, aerial perspective on land,
// and the environment map that lights the traveler. Late-afternoon sun, low in the west-south-west.
export const ATM = {
  sunDir: new THREE.Vector3(-0.80, 0.29, 0.52).normalize(),
  sunColor: new THREE.Color(1.0, 0.84, 0.64),
  sunIntensity: 3.4,
  uniforms: null,
};

export function atmUniforms() {
  if (ATM.uniforms) return ATM.uniforms;
  ATM.uniforms = {
    uSunDir: { value: ATM.sunDir },
    uSunColor: { value: new THREE.Vector3(ATM.sunColor.r, ATM.sunColor.g, ATM.sunColor.b).multiplyScalar(ATM.sunIntensity) },
    uCamPos: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uFogDensity: { value: 1 / 5200 },
    uFogFalloff: { value: 1 / 850 },
    // day/night (src/world/daynight.js drives these). uSunDir/uSunColor are the key light: the sun by day,
    // the moon by night. uSunTrue is always the real sun, for the sky's twilight glow.
    uSunTrue: { value: ATM.sunDir.clone() },
    uMoonDir: { value: new THREE.Vector3(0.5, 0.5, -0.5).normalize() },
    uZenith: { value: new THREE.Vector3(0.055, 0.15, 0.38) },
    uHorizCool: { value: new THREE.Vector3(0.42, 0.55, 0.70) },
    uHorizWarm: { value: new THREE.Vector3(0.98, 0.70, 0.46) },
    uGlow: { value: new THREE.Vector3(1.0, 0.72, 0.42) },
    uDusk: { value: 0 }, uNight: { value: 0 }, uSunVis: { value: 1 },
    uBakeShK: { value: 1 },
  };
  return ATM.uniforms;
}

// GLSL: sky radiance in a direction, aerial perspective. Values are linear HDR.
export const ATM_GLSL = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uCamPos;
uniform float uTime;
uniform float uFogDensity;
uniform float uFogFalloff;
uniform vec3 uSunTrue; uniform vec3 uMoonDir;
uniform vec3 uZenith; uniform vec3 uHorizCool; uniform vec3 uHorizWarm; uniform vec3 uGlow;
uniform float uDusk; uniform float uNight; uniform float uSunVis; uniform float uBakeShK;

// baked terrain sun shadow, only trusted while the sun is near the angle it was baked for
float bakeSh(float g) { return mix(1.0, g, uBakeShK); }
// how much light is about (1 by day, ~0.05 by moonlight): scales colours that are not otherwise lit
float dayLight() { return clamp(dot(uSunColor, vec3(0.3333)) / 2.8, 0.0, 1.0) * 0.8 + clamp(length(uZenith) / 0.41, 0.0, 1.0) * 0.2; }

vec3 skyColor(vec3 d) {
  d = normalize(d);
  float y = d.y;
  float mu = dot(d, uSunTrue);
  float sunSide = clamp(0.5 + 0.5 * dot(normalize(vec2(d.x, d.z) + 1e-5), normalize(uSunTrue.xz + 1e-5)), 0.0, 1.0);
  // at dusk the warm band spreads round the sky and climbs higher
  vec3 horizon = mix(uHorizCool, uHorizWarm, pow(sunSide, mix(2.2, 1.1, uDusk)));
  float t = pow(clamp(1.0 - max(y, 0.0), 0.0, 1.0), mix(6.0, 3.2, uDusk));
  vec3 col = mix(uZenith, horizon, t);
  // the belt of Venus: a rose band low in the sky opposite the setting sun, the earth's shadow beneath it
  float anti = 1.0 - sunSide;
  col += vec3(0.42, 0.20, 0.28) * uDusk * anti * exp(-max(y, 0.0) * 9.0) * smoothstep(-0.02, 0.06, y) * 0.55;
  col = mix(col, col * vec3(0.55, 0.6, 0.85), uDusk * anti * (1.0 - smoothstep(0.0, 0.05, y)) * 0.5);
  // below the horizon: a hazy sea-colored band
  if (y < 0.0) col = mix(horizon, mix(vec3(0.20, 0.30, 0.36), uHorizCool * 0.5, uDusk * 0.6 + uNight * 0.9), clamp(-y * 3.0, 0.0, 1.0));
  // sun glow (mie) and halo, reddening and widening as it sets
  float g = mix(0.78, 0.68, uDusk);
  float mie = (1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * mu, 1e-4), 1.5);
  col += uGlow * mie * mix(0.045, 0.08, uDusk) * (0.4 + 0.6 * t) * uSunVis;
  col += uGlow * vec3(1.0, 1.1, 1.25) * pow(max(mu, 0.0), 6.0) * 0.35 * t * uSunVis;
  // moonlit haze at night
  float mm = max(dot(d, uMoonDir), 0.0);
  col += vec3(0.05, 0.07, 0.11) * (pow(mm, 12.0) * 0.6 + pow(mm, 3.0) * 0.08) * uNight;
  return col * 1.15;
}
vec3 sunDisc(vec3 d) {
  float mu = dot(normalize(d), uSunTrue);
  // a bigger, flattened, deep-red disc right at the horizon
  return uGlow * 30.0 * uSunVis * smoothstep(mix(0.99955, 0.99935, uDusk), mix(0.99975, 0.9996, uDusk), mu);
}
// exponential height fog toward the sky color of that direction (aerial perspective)
vec3 applyAtmos(vec3 col, vec3 wp) {
  vec3 v = wp - uCamPos;
  float dist = length(v);
  vec3 d = v / max(dist, 1e-3);
  float h0 = max(uCamPos.y, 0.0);
  float k = uFogFalloff;
  float dy = d.y;
  float fogAmt;
  if (abs(dy) > 1e-4) fogAmt = uFogDensity * exp(-h0 * k) * (1.0 - exp(-dist * dy * k)) / (dy * k);
  else fogAmt = uFogDensity * exp(-h0 * k) * dist;
  float tr = exp(-fogAmt);
  vec3 fogCol = skyColor(vec3(d.x, max(d.y, 0.0) * 0.6 + 0.02, d.z));
  // sun-lit haze
  float mu = max(dot(d, uSunDir), 0.0);
  fogCol += vec3(1.0, 0.75, 0.48) * pow(mu, 8.0) * 0.6;
  return mix(fogCol, col, tr);
}
`;

// Sky dome (drawn first, at infinity)
export function makeSky() {
  const u = atmUniforms();
  const m = new THREE.ShaderMaterial({
    uniforms: u, depthWrite: false, depthTest: false, side: THREE.BackSide,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */ `
      ${ATM_GLSL}
      varying vec3 vDir;
      float h31(vec3 p) { p = fract(p * vec3(443.897, 441.423, 437.195)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
      float vn3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
      vec3 stars(vec3 d) {
        vec3 c = vec3(0.0);
        for (int k = 0; k < 2; k++) {
          float sc = k == 0 ? 180.0 : 420.0;
          vec3 p = d * sc, cell = floor(p);
          float h = h31(cell + float(k) * 17.0);
          if (h > (k == 0 ? 0.985 : 0.97)) {
            vec3 ctr = cell + 0.5 + (vec3(h31(cell + 3.1), h31(cell + 5.7), h31(cell + 9.3)) - 0.5) * 0.6;
            float r = length(p - ctr);
            float tw = 0.75 + 0.25 * sin(uTime * (2.0 + h * 5.0) + h * 40.0);
            float b = exp(-r * r * (k == 0 ? 60.0 : 140.0)) * tw * (k == 0 ? 2.4 : 0.9) * (h - 0.96) * 30.0;
            vec3 tint = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.85, 0.7), h31(cell + 7.7));
            c += tint * b;
          }
        }
        // the milky band across the sky
        vec3 bandN = normalize(vec3(0.35, 0.25, 0.9));
        float band = exp(-pow(dot(d, bandN) * 4.2, 2.0));
        float dust = vn3(d * 9.0) * 0.6 + vn3(d * 23.0) * 0.4;
        c += vec3(0.55, 0.6, 0.8) * band * smoothstep(0.35, 0.85, dust) * 0.06;
        c *= 0.25;
        return c * smoothstep(-0.02, 0.15, d.y);
      }
      vec3 moon(vec3 d) {
        float mu = dot(d, uMoonDir);
        float R = 0.9997;
        if (mu < R) return vec3(0.0);
        // a lit sphere: shade by the direction to the (real) sun for its phase
        vec3 T = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0))), B = cross(T, uMoonDir);
        vec2 q = vec2(dot(d, T), dot(d, B)) / sqrt(1.0 - R * R);
        float z = sqrt(max(0.0, 1.0 - dot(q, q)));
        vec3 n = normalize(T * q.x + B * q.y - uMoonDir * z);   // the face turned toward us
        float lit = clamp(dot(n, uSunTrue) * 3.0 + 0.15, 0.0, 1.0);
        float maria = 0.75 + 0.25 * smoothstep(0.35, 0.7, vn3(n * 6.0)) - 0.12 * smoothstep(0.55, 0.8, vn3(n * 17.0));
        float edge = smoothstep(1.0, 0.92, length(q));
        return vec3(0.95, 0.96, 1.0) * 3.2 * maria * mix(0.03, 1.0, lit) * edge;
      }
      void main() {
        vec3 d = normalize(vDir);
        vec3 c = skyColor(d) + sunDisc(d);
        if (uNight > 0.001) c += (stars(d) + moon(d)) * uNight;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), m);
  mesh.frustumCulled = false; mesh.renderOrder = -1000;
  mesh.onBeforeRender = (r, s, cam) => { mesh.position.copy(cam.position); mesh.scale.setScalar(cam.far * 0.9); mesh.updateMatrixWorld(); };
  return mesh;
}

// Environment map for PBR materials, rendered from the same sky (plus a warm ground bounce)
let envCache = null;
export function makeEnvMap(renderer) {
  // The sky is drawn into one cube target by a cube camera, then pre-filtered into one PMREM target, both kept
  // and reused every time the light changes. (PMREMGenerator.fromScene makes and throws away a background
  // material on every call, and recompiling it froze the game for half a second every few seconds.)
  if (!envCache) {
    const scene = new THREE.Scene();
    const u = atmUniforms();
    const m = new THREE.ShaderMaterial({
      uniforms: u, side: THREE.BackSide, depthWrite: false, depthTest: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `${ATM_GLSL}
        varying vec3 vDir;
        void main(){ vec3 d = normalize(vDir);
          vec3 c = skyColor(vec3(d.x, max(d.y, 0.02), d.z));
          if (d.y < 0.0) c = mix(c, vec3(0.32, 0.27, 0.20) * (0.5 + 0.5 * max(uSunDir.y, 0.0)), smoothstep(0.0, -0.25, d.y));
          gl_FragColor = vec4(c, 1.0); }`,
    });
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), m));
    const cubeRT = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType, generateMipmaps: false, depthBuffer: false });
    const cubeCam = new THREE.CubeCamera(0.1, 100, cubeRT);
    const pm = new THREE.PMREMGenerator(renderer);
    envCache = { pm, scene, cubeRT, cubeCam, rt: null };
  }
  const E = envCache, prev = renderer.getRenderTarget();
  E.cubeCam.update(renderer, E.scene);
  E.rt = E.pm.fromCubemap(E.cubeRT.texture, E.rt);   // same target every time: materials keep their programs
  renderer.setRenderTarget(prev);
  return E.rt.texture;
}

// Patch a three.js built-in material: baked terrain sun-shadow on direct light, and our aerial
// perspective instead of three's fog. Needs the world bake texture.
export function patchMaterial(mat, bakeTex, worldHalf, opts = {}) {
  const u = atmUniforms();
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uBake: { value: bakeTex }, uWorldHalf: { value: worldHalf },
      uBake2: ATM.map2?.bake ?? { value: bakeTex }, uMap2b: ATM.map2?.map ?? { value: new THREE.Vector4() } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFwWorld;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 fwwp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          fwwp = instanceMatrix * fwwp;
        #endif
        #ifdef USE_SKINNING
          fwwp = vec4((modelMatrix * vec4(transformed, 1.0)).xyz, 1.0);
          vFwWorld = fwwp.xyz;
        #else
          vFwWorld = (modelMatrix * fwwp).xyz;
        #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vFwWorld;\nuniform sampler2D uBake;\nuniform float uWorldHalf;\nuniform sampler2D uBake2;\nuniform vec4 uMap2b;\n${ATM_GLSL}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          vec4 bkv = vec4(1.0);
          #ifndef FW_NOBAKE
          if (abs(vFwWorld.x) < uWorldHalf && abs(vFwWorld.z) < uWorldHalf) bkv = texture2D(uBake, (vFwWorld.xz + uWorldHalf) / (2.0 * uWorldHalf));
          else if (uMap2b.w > 0.0 && abs(vFwWorld.x - uMap2b.x) < uMap2b.z && abs(vFwWorld.z - uMap2b.y) < uMap2b.z) bkv = texture2D(uBake2, (vFwWorld.xz - uMap2b.xy + uMap2b.z) / (2.0 * uMap2b.z));
          #endif
          float bsh = bakeSh(bkv.g);
          float bao = mix(1.0, bkv.r, ${opts.aoStrength ?? '0.5'});
          reflectedLight.directDiffuse *= bsh;
          reflectedLight.directSpecular *= bsh;
          reflectedLight.indirectDiffuse *= bao;
        }`)
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = applyAtmos(gl_FragColor.rgb, vFwWorld);');
    if (opts.noBake) sh.fragmentShader = '#define FW_NOBAKE\n' + sh.fragmentShader;
    opts.onShader?.(sh);
  };
  mat.customProgramCacheKey = () => 'fw-' + (opts.key || '') + mat.type;
  return mat;
}
