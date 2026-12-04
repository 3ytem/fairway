// The ground a sandworm moves: the same shapes on the GPU (the terrain's vertices) and on the CPU (the traveler's
// feet, the worm's sand), so you ride the sand it pushes up.
//   - the ridge: swimming shallow, it heaves up a long ridge of sand over its back, tallest over the head and
//     sinking away behind, that rolls across the dunes with it
//   - the collars: wherever its body goes into or comes out of the ground, sand is heaved up round it in a ring
//     (the body never just cuts through a flat surface)
export const WORM_GROUND_GLSL = /* glsl */ `
float sqrW(float x) { return x * x; }
float wormGround(vec2 p) {
  float h = 0.0;
  if (uMound.z > 0.01) {
    vec2 d = p - uMound.xy;
    float al = clamp(dot(d, -uMoundDir.xy), 0.0, uMoundDir.z);
    vec2 q = d + uMoundDir.xy * al;
    float md = length(q) / uMound.w, fall = 1.0 - 0.65 * al / max(uMoundDir.z, 1.0);
    float ahead = clamp(dot(d, uMoundDir.xy) / uMound.w, 0.0, 3.0);       // rounded off in front of the head
    h += uMound.z * fall * exp(-md * md * 2.2 - ahead * ahead * 1.6) * (1.0 - 0.3 * exp(-sqrW((md - 1.15) * 3.0)));
  }
  for (int i = 0; i < 4; i++) {
    vec4 R = uWormRim[i]; if (R.w <= 0.001) continue;
    float d = length(p - R.xy) / R.z;
    h += R.w * R.z * (d < 1.0 ? 0.32 : 0.32 * exp(-sqrW((d - 1.0) / 0.55)));
  }
  return h;
}`;
export function wormGroundJS(U) {
  const M = U.uMound.value, Dd = U.uMoundDir.value, rims = U.uWormRim.value;
  return (x, z) => {
    let h = 0;
    if (M.z > 0.01) {
      const dx = x - M.x, dz = z - M.y;
      const al = Math.max(0, Math.min(Dd.z, -(dx * Dd.x + dz * Dd.y)));
      const qx = dx + Dd.x * al, qz = dz + Dd.y * al;
      const md = Math.hypot(qx, qz) / M.w, fall = 1 - 0.65 * al / Math.max(Dd.z, 1);
      const ahead = Math.max(0, Math.min(3, (dx * Dd.x + dz * Dd.y) / M.w));
      h += M.z * fall * Math.exp(-md * md * 2.2 - ahead * ahead * 1.6) * (1 - 0.3 * Math.exp(-(((md - 1.15) * 3) ** 2)));
    }
    for (const R of rims) {
      if (R.w <= 0.001) continue;
      const d = Math.hypot(x - R.x, z - R.y) / R.z;
      h += R.w * R.z * (d < 1 ? 0.32 : 0.32 * Math.exp(-(((d - 1) / 0.55) ** 2)));
    }
    return h;
  };
}
