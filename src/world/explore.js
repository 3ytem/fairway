// Where the traveler has been: a coarse grid over the world, uncovered round them as they go (the map is clouded
// everywhere else). Kept in the save.
export class Explore {
  constructor(meta, n = 256) {
    this.n = n; this.size = meta.size; this.half = meta.size / 2; this.key = `fairway.explored.${meta.kind}.${meta.size}`;
    this.grid = new Uint8Array(n * n);
    try { const s = localStorage.getItem(this.key); if (s) { const b = atob(s); for (let i = 0; i < Math.min(b.length, this.grid.length); i++) this.grid[i] = b.charCodeAt(i); } } catch { /* fresh */ }
    this.version = 0; this.saveT = 0; this.dirty = false;
  }
  cell(x, z) { return [Math.floor(((x + this.half) / this.size) * this.n), Math.floor(((z + this.half) / this.size) * this.n)]; }
  seen(x, z) { const [i, j] = this.cell(x, z); return i >= 0 && j >= 0 && i < this.n && j < this.n && this.grid[j * this.n + i] > 0; }
  // uncover a disc of radius r (m) round (x, z); higher up you see further
  reveal(x, z, r) {
    const c = this.size / this.n, [ci, cj] = this.cell(x, z), R = Math.ceil(r / c);
    let changed = false;
    for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) {
      if (i < 0 || j < 0 || i >= this.n || j >= this.n) continue;
      const d = Math.hypot(i - ci, j - cj) * c; if (d > r) continue;
      const k = j * this.n + i, v = d < r * 0.7 ? 255 : Math.round(255 * (1 - (d - r * 0.7) / (r * 0.3)));
      if (v > this.grid[k]) { this.grid[k] = v; changed = true; }
    }
    if (changed) { this.version++; this.dirty = true; }
    return changed;
  }
  update(dt) {
    this.saveT += dt;
    if (this.dirty && this.saveT > 5) { this.save(); }
  }
  save() {
    this.saveT = 0; this.dirty = false;
    let s = ''; for (let i = 0; i < this.grid.length; i++) s += String.fromCharCode(this.grid[i]);
    try { localStorage.setItem(this.key, btoa(s)); } catch { /* full */ }
  }
  reset() { this.grid.fill(0); this.version++; this.save(); }
  revealAll() { this.grid.fill(255); this.version++; this.save(); }
}
