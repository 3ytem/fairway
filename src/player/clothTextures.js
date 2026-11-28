import * as THREE from 'three';
import { makeSimplex } from '../world/noise.js';

// Small tiling detail maps (normal + roughness) generated once at load: woven wool, knit,
// felt, canvas and leather grain. They give the Blender model's cloth a real surface up close.
const cache = {};
const S = 256;

function heightField(kind) {
  const n = makeSimplex(kind.length * 31 + 7);
  const h = new Float32Array(S * S);
  const TAU = Math.PI * 2;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    let val = 0;
    // tileable noise via 4D torus trick approximated by summing shifted 2D noise
    const tn = (f) => {
      const a = n(Math.cos(u * TAU) * f + 11, Math.sin(u * TAU) * f + Math.cos(v * TAU) * f * 0.7);
      const b = n(Math.sin(v * TAU) * f + 3, Math.cos(v * TAU) * f + Math.sin(u * TAU) * f * 0.7);
      return (a + b) * 0.5;
    };
    if (kind === 'wool' || kind === 'canvas') {
      const k = kind === 'wool' ? 48 : 64;
      const wx = Math.sin(u * TAU * k), wy = Math.sin(v * TAU * k);
      const over = Math.sin(u * TAU * k * 0.5 + (Math.floor(v * k) % 2) * Math.PI);
      val = 0.35 * (wx * wx) * (over > 0 ? 1 : 0.4) + 0.35 * (wy * wy) * (over < 0 ? 1 : 0.4);
      val += 0.25 * tn(6) + (kind === 'wool' ? 0.2 * tn(24) : 0.08 * tn(24));
    } else if (kind === 'knit') {
      const k = 28;
      const cu = (u * k) % 1, row = Math.floor(v * k * 1.4);
      const cv = (v * k * 1.4) % 1;
      const vee = 1 - Math.abs((cu - 0.5) * 2 - (cv - 0.5) * (row % 2 ? 1 : -1) * 0.8);
      val = 0.6 * Math.pow(Math.max(0, vee), 1.5) + 0.2 * tn(30) + 0.2 * tn(5);
    } else if (kind === 'felt') {
      val = 0.5 * tn(5) + 0.3 * tn(18) + 0.2 * tn(60);
    } else if (kind === 'leather') {
      const cell = Math.abs(tn(14));
      val = 0.5 * (1 - Math.pow(cell, 0.35)) + 0.25 * tn(4) + 0.25 * tn(48);
    }
    h[y * S + x] = val;
  }
  return h;
}

export function clothDetail(kind) {
  if (cache[kind]) return cache[kind];
  const h = heightField(kind);
  const nrm = new Uint8Array(S * S * 4), rgh = new Uint8Array(S * S * 4);
  const str = kind === 'felt' ? 2.0 : kind === 'leather' ? 2.5 : 4.0;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const dx = h[y * S + ((x + 1) % S)] - h[y * S + ((x - 1 + S) % S)];
    const dy = h[((y + 1) % S) * S + x] - h[((y - 1 + S) % S) * S + x];
    let nx = -dx * str, ny = -dy * str, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    nrm[i * 4] = (nx * 0.5 + 0.5) * 255; nrm[i * 4 + 1] = (ny * 0.5 + 0.5) * 255; nrm[i * 4 + 2] = (nz * 0.5 + 0.5) * 255; nrm[i * 4 + 3] = 255;
    const base = kind === 'leather' ? 0.55 : kind === 'felt' ? 0.92 : 0.88;
    const r = Math.min(1, Math.max(0, base + (0.5 - h[i]) * (kind === 'leather' ? 0.35 : 0.15)));
    rgh[i * 4] = rgh[i * 4 + 1] = rgh[i * 4 + 2] = r * 255; rgh[i * 4 + 3] = 255;
  }
  const mk = (data, srgb) => {
    const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(kind === 'leather' ? 3 : 6, kind === 'leather' ? 3 : 6);
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4; t.needsUpdate = true;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  cache[kind] = { normal: mk(nrm), rough: mk(rgh) };
  return cache[kind];
}
