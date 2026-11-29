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

vec3 skyColor(vec3 d) {
  d = normalize(d);
  float y = d.y;
  float mu = dot(d, uSunDir);
  float sunSide = clamp(0.5 + 0.5 * dot(normalize(vec2(d.x, d.z) + 1e-5), normalize(uSunDir.xz)), 0.0, 1.0);
  vec3 zenith = vec3(0.055, 0.15, 0.38);
  vec3 horizonCool = vec3(0.42, 0.55, 0.70);
  vec3 horizonWarm = vec3(0.98, 0.70, 0.46);
  vec3 horizon = mix(horizonCool, horizonWarm, pow(sunSide, 2.2));
  float t = pow(clamp(1.0 - max(y, 0.0), 0.0, 1.0), 6.0);
  vec3 col = mix(zenith, horizon, t);
  // below the horizon: a hazy sea-colored band
  if (y < 0.0) col = mix(horizon, vec3(0.20, 0.30, 0.36), clamp(-y * 3.0, 0.0, 1.0));
  // sun glow (mie) and halo
  float g = 0.78;
  float mie = (1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * mu, 1e-4), 1.5);
  col += vec3(1.0, 0.72, 0.42) * mie * 0.045 * (0.4 + 0.6 * t);
  col += vec3(1.0, 0.8, 0.55) * pow(max(mu, 0.0), 6.0) * 0.35 * t;
  return col * 1.15;
}
vec3 sunDisc(vec3 d) {
  float mu = dot(normalize(d), uSunDir);
  return uSunColor * 30.0 * smoothstep(0.99955, 0.99975, mu);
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
      void main() { vec3 d = normalize(vDir); gl_FragColor = vec4(skyColor(d) + sunDisc(d), 1.0); }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), m);
  mesh.frustumCulled = false; mesh.renderOrder = -1000;
  mesh.onBeforeRender = (r, s, cam) => { mesh.position.copy(cam.position); mesh.scale.setScalar(cam.far * 0.9); mesh.updateMatrixWorld(); };
  return mesh;
}

// Environment map for PBR materials, rendered from the same sky (plus a warm ground bounce)
export function makeEnvMap(renderer) {
  const scene = new THREE.Scene();
  const u = atmUniforms();
  const m = new THREE.ShaderMaterial({
    uniforms: u, side: THREE.BackSide, depthWrite: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `${ATM_GLSL}
      varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir);
        vec3 c = skyColor(vec3(d.x, max(d.y, 0.02), d.z));
        if (d.y < 0.0) c = mix(c, vec3(0.32, 0.27, 0.20) * (0.5 + 0.5 * max(uSunDir.y, 0.0)), smoothstep(0.0, -0.25, d.y));
        gl_FragColor = vec4(c, 1.0); }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), m));
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(scene, 0.0, 0.1, 100);
  pm.dispose();
  return rt.texture;
}

// Patch a three.js built-in material: baked terrain sun-shadow on direct light, and our aerial
// perspective instead of three's fog. Needs the world bake texture.
export function patchMaterial(mat, bakeTex, worldHalf, opts = {}) {
  const u = atmUniforms();
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uBake: { value: bakeTex }, uWorldHalf: { value: worldHalf } });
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
      .replace('#include <common>', `#include <common>\nvarying vec3 vFwWorld;\nuniform sampler2D uBake;\nuniform float uWorldHalf;\n${ATM_GLSL}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          vec2 buv = (vFwWorld.xz + uWorldHalf) / (2.0 * uWorldHalf);
          float bsh = texture2D(uBake, buv).g;
          float bao = mix(1.0, texture2D(uBake, buv).r, ${opts.aoStrength ?? '0.5'});
          reflectedLight.directDiffuse *= bsh;
          reflectedLight.directSpecular *= bsh;
          reflectedLight.indirectDiffuse *= bao;
        }`)
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = applyAtmos(gl_FragColor.rgb, vFwWorld);');
    opts.onShader?.(sh);
  };
  mat.customProgramCacheKey = () => 'fw-' + (opts.key || '') + mat.type;
  return mat;
}
