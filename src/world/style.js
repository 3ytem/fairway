// The painted look (after Journey): flat, soft colours that drift slowly over the land, no photo texture and no
// noise you can see up close. Shared by the terrain and the grass, so a meadow's blades grow out of ground of
// exactly their own colour and the field reads as one soft surface.
export const STYLE_GLSL = /* glsl */ `
float styH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float styN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(styH(i), styH(i + vec2(1, 0)), f.x), mix(styH(i + vec2(0, 1)), styH(i + vec2(1, 1)), f.x), f.y); }
// broad drifts of tone (tens of metres): 0..1
float styDrift(vec2 p) { return styN(p * 0.011 + 3.7) * 0.65 + styN(p * 0.037 + 9.1) * 0.35; }
// meadow: a cool deep green, drifting into sunlit yellow-green and, here and there, dry gold
vec3 styGrassGround(vec2 p) {
  float d = styDrift(p), gold = smoothstep(0.62, 0.85, styN(p * 0.006 + 1.3));
  vec3 c = mix(vec3(0.030, 0.105, 0.050), vec3(0.120, 0.230, 0.040), smoothstep(0.2, 0.85, d));
  return mix(c, vec3(0.260, 0.240, 0.060), gold * 0.55);
}
// the tips of the grass: the same drift, lighter and warmer
vec3 styGrassTip(vec2 p) {
  float d = styDrift(p), gold = smoothstep(0.62, 0.85, styN(p * 0.006 + 1.3));
  vec3 c = mix(vec3(0.20, 0.40, 0.10), vec3(0.50, 0.62, 0.14), smoothstep(0.2, 0.85, d));
  return mix(c, vec3(0.74, 0.60, 0.20), gold * 0.6);
}
// both at once (the terrain's distant meadow needs the ground and the tips: one set of noise for the two)
void styGrassBoth(vec2 p, out vec3 ground, out vec3 tip) {
  float d = smoothstep(0.2, 0.85, styDrift(p)), gold = smoothstep(0.62, 0.85, styN(p * 0.006 + 1.3));
  ground = mix(mix(vec3(0.030, 0.105, 0.050), vec3(0.120, 0.230, 0.040), d), vec3(0.260, 0.240, 0.060), gold * 0.55);
  tip = mix(mix(vec3(0.20, 0.40, 0.10), vec3(0.50, 0.62, 0.14), d), vec3(0.74, 0.60, 0.20), gold * 0.6);
}
`;
