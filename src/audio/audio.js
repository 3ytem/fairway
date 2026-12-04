// Fairway audio: real field recordings (Sonniss GDC bundle, CC0/CC BY-SA, see docs/AUDIO_CREDITS.md),
// mixed by where the traveler is, plus a sparse music director playing public-domain recordings.
import { Score } from './score.js';
const BASE = import.meta.env.BASE_URL + 'audio/';

export class AudioEngine {
  constructor() {
    this.ready = false;
    this.buffers = {};
    this.loops = {};
    this.musicOn = true;
    this.lastStep = 0;
  }

  async init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.master = ctx.createGain(); this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.3;
    this.master.connect(comp).connect(ctx.destination);
    this.amb = ctx.createGain(); this.amb.gain.value = 0; this.amb.connect(this.master);
    this.sfx = ctx.createGain(); this.sfx.gain.value = 0.9; this.sfx.connect(this.master);
    this.mus = ctx.createGain(); this.mus.gain.value = 0.68; this.mus.connect(this.master);
    this.amb.gain.setTargetAtTime(1, ctx.currentTime + 0.2, 2.5);   // fade the world in
    this.manifest = await (await fetch(BASE + 'manifest.json')).json();
    // ambient beds load first so the world is audible quickly
    await Promise.all(Object.entries(this.manifest.loops).map(async ([name, url]) => {
      const buf = await this.load(url);
      if (buf) this.startLoop(name, buf);
    }));
    await Promise.all(Object.values(this.manifest.shots).flat().map((u) => this.load(u)));
    this.ready = true;
    // the score (Sonniss beds and stingers, src/audio/score.js); the old classical director only if it is missing
    if (this.manifest.score) { this.score = new Score(this); this.score.init(); } else this.startMusicDirector();
  }

  async load(url) {
    if (this.buffers[url]) return this.buffers[url];
    try {
      const data = await (await fetch(BASE + url)).arrayBuffer();
      return (this.buffers[url] = await this.ctx.decodeAudioData(data));
    } catch (e) { console.warn('audio load failed', url, e); return null; }
  }

  startLoop(name, buf) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 18000;
    const g = ctx.createGain(); g.gain.value = 0;
    const pan = ctx.createStereoPanner();
    src.connect(filt).connect(g).connect(pan).connect(this.amb);
    src.start(ctx.currentTime + Math.random() * 0.1, Math.random() * buf.duration);
    this.loops[name] = { src, g, filt, pan, level: 0 };
  }

  // mix: {name: {v: 0..1, lp: Hz, pan: -1..1}}
  setMix(mix, dt) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const [name, L] of Object.entries(this.loops)) {
      const m = mix[name] || { v: 0 };
      const v = Math.max(0, Math.min(1.2, m.v));
      L.g.gain.setTargetAtTime(v, t, 0.6);
      if (m.lp) L.filt.frequency.setTargetAtTime(m.lp, t, 0.4);
      if (m.pan !== undefined) L.pan.pan.setTargetAtTime(Math.max(-0.85, Math.min(0.85, m.pan)), t, 0.3);
    }
  }

  shot(group, { vol = 1, rate = 1, jitter = 0.08, lp = 0, pan = 0, delay = 0 } = {}) {
    if (!this.ready) return;
    const list = this.manifest.shots[group]; if (!list?.length) return;
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === this['_last' + group]) i = (i + 1) % list.length;
    this['_last' + group] = i;
    const buf = this.buffers[list[i]]; if (!buf) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = buf;
    src.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * jitter);
    const g = ctx.createGain(); g.gain.value = vol * (1 + (Math.random() * 2 - 1) * 0.15);
    let node = src;
    if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; node.connect(f); node = f; }
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    node.connect(g).connect(p).connect(this.sfx);
    src.start(ctx.currentTime + delay);
  }

  // footstep by surface; speed (m/s) scales weight
  step(surface, speed, side, wade) {
    const now = performance.now();
    if (now - this.lastStep < 120) return;
    this.lastStep = now;
    const w = Math.min(1, 0.45 + speed / 6);
    const pan = side === 'L' ? -0.12 : 0.12;
    if (wade > 0.05) {
      this.shot('wade', { vol: (0.22 + 0.45 * Math.min(1, wade * 1.6)) * w, rate: 1.05 - Math.min(0.25, wade * 0.35), pan });
      if (wade < 0.2) this.shot('step_sand', { vol: 0.3 * w, rate: 0.85, lp: 2200, pan });
      return;
    }
    if (surface === 'sand') this.shot('step_sand', { vol: 0.75 * w, rate: 1.0, lp: 7000, pan });
    else if (surface === 'wetsand') this.shot('step_sand', { vol: 0.65 * w, rate: 0.82, lp: 3500, pan });
    else if (surface === 'grass') this.shot('step_sand', { vol: 0.55 * w, rate: 1.18, lp: 3200, pan });
    else if (surface === 'gravel') this.shot('step_gravel', { vol: 0.7 * w, rate: 1.0, pan });
    else if (surface === 'wood') this.shot('step_stone', { vol: 0.55 * w, rate: 0.72, lp: 2600, pan });
    else this.shot('step_stone', { vol: 0.65 * w, rate: 1.0, pan });
    if (speed > 3.5 && Math.random() < 0.35) this.shot('gear', { vol: 0.25, pan: -pan });
  }

  jump() { this.shot('cloth', { vol: 0.55 }); this.shot('gear', { vol: 0.35, delay: 0.05 }); }
  land(k, surface, wade) {
    if (wade > 0.05) this.shot(wade > 0.4 ? 'splash' : 'wade', { vol: 0.45 + 0.45 * k, rate: 0.9 });
    else { this.step(surface, 4 + k * 4, 'L', 0); this.lastStep = 0; this.step(surface, 4 + k * 4, 'R', 0); }
    this.shot('cloth', { vol: 0.35 + 0.4 * k, delay: 0.02 });
    this.shot('gear', { vol: 0.3 + 0.3 * k, delay: 0.06 });
  }
  swimStroke() { this.shot('wade', { vol: 0.42, rate: 0.85 }); }
  enterWater(k) { this.shot('splash', { vol: 0.5 + 0.5 * k, rate: 0.7 }); }

  // ---------------------------------------------------------------- music
  // Journey-like restraint: long silences, a piece now and then, never on top of itself.
  startMusicDirector() {
    if (this.music) return;
    const list = [...this.manifest.music];
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    // the sea overture first, it belongs to the coast
    const hi = list.findIndex((m) => m.id === 'hebrides'); if (hi > 0) list.unshift(list.splice(hi, 1)[0]);
    this.music = { list, i: 0, el: null, next: this.ctx.currentTime + 18 };
    this.musicTimer = setInterval(() => this.musicTick(), 1000);
  }
  musicTick() {
    const M = this.music, t = this.ctx.currentTime;
    if (!this.musicOn) { if (M.el) this.fadeOutMusic(); return; }
    if (!M.el && t >= M.next) {
      const track = M.list[M.i % M.list.length]; M.i++;
      const el = new Audio(BASE + track.src); el.crossOrigin = 'anonymous'; el.preload = 'auto';
      const src = this.ctx.createMediaElementSource(el);
      const g = this.ctx.createGain(); g.gain.value = 0;
      src.connect(g).connect(this.mus);
      el.play().catch(() => {});
      g.gain.setTargetAtTime(1, t, 4.0);
      M.el = el; M.g = g; M.track = track;
      this.onTrack?.(track);
      el.onended = () => { M.el = null; M.next = this.ctx.currentTime + 80 + Math.random() * 100; };
    }
  }
  fadeOutMusic() {
    const M = this.music; if (!M?.el) return;
    const el = M.el, g = M.g;
    g.gain.setTargetAtTime(0, this.ctx.currentTime, 1.5);
    setTimeout(() => el.pause(), 5000);
    M.el = null; M.next = this.ctx.currentTime + 30;
  }
  toggleMusic() {
    this.musicOn = !this.musicOn;
    if (!this.musicOn) this.fadeOutMusic(); else if (this.music) this.music.next = this.ctx.currentTime + 1;
    return this.musicOn;
  }
}
