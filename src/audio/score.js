// The score (built by tools/build_score.py from the Sonniss GDC 2026 bundle). There are no songs: tonal beds,
// drones, bells and music boxes are layered and crossfaded with where you are and what is happening, swelling
// and falling away the way Journey's music does, with long quiet stretches between.
//   bed_land     the open land by day        bed_night    the land after dark
//   bed_desert   the wastes                  bed_shimmer  a high glitter of bells over the land and the sea
//   bed_tension  hunted, fighting, magic in the air
//   stinger_braam  a sandworm breaching      stinger_wonder  arriving, a delivery made, a first sight
//   bells_far    the town's bells, now and then      musicbox  a few notes in town and indoors
const BASE = import.meta.env.BASE_URL + 'audio/';

export class Score {
  constructor(audio) {
    this.a = audio; this.layers = {}; this.t = 0; this.ready = false;
    this.breath = Math.random() * 100;     // the slow rise and fall of the whole score
    this.boxT = 20; this.bellT = 30; this.lastBreach = false; this.wonderT = 0;
  }
  async init() {
    const A = this.a, S = A.manifest.score; if (!S) return;
    const ctx = A.ctx;
    await Promise.all(Object.entries(S).map(async ([k, url]) => { if (Array.isArray(url)) await Promise.all(url.map((u) => A.load(u))); else await A.load(url); }));
    for (const k of ['bed_land', 'bed_night', 'bed_desert', 'bed_shimmer', 'bed_tension']) {
      let buf = A.buffers[S[k]]; if (!buf) continue;
      // folded to mono (a drone loses nothing; decoded audio is big and this machine has little memory to spare)
      if (buf.numberOfChannels > 1) {
        const m = ctx.createBuffer(1, buf.length, buf.sampleRate), o = m.getChannelData(0), l = buf.getChannelData(0), r = buf.getChannelData(1);
        for (let i = 0; i < o.length; i++) o[i] = (l[i] + r[i]) * 0.5;
        A.buffers[S[k]] = buf = m;
      }
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const g = ctx.createGain(); g.gain.value = 0;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 9000;
      src.connect(f).connect(g).connect(A.mus);
      src.start(ctx.currentTime + 0.05, Math.random() * buf.duration);
      this.layers[k] = { g, f, v: 0 };
    }
    this.ready = true;
  }
  // a one-off: the braam, the swell of wonder, the bells, a music box phrase
  play(name, { vol = 1, rate = 1, delay = 0, lp = 0 } = {}) {
    const A = this.a, S = A.manifest.score; if (!this.ready || !S?.[name]) return;
    const list = Array.isArray(S[name]) ? S[name] : [S[name]];
    const buf = A.buffers[list[Math.floor(Math.random() * list.length)]]; if (!buf) return;
    const ctx = A.ctx, src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
    const g = ctx.createGain(); g.gain.value = vol; let node = src;
    if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; node.connect(f); node = f; }
    node.connect(g).connect(A.mus); src.start(ctx.currentTime + delay);
  }
  wonder() { if (this.wonderT > 0) return; this.wonderT = 25; this.play('stinger_wonder', { vol: 0.8 }); }
  // st: { region: land|desert|town|interior|sea, night 0..1, tension 0..1, breach bool, height (above the ground) }
  update(dt, st) {
    if (!this.ready || !this.a.musicOn) { for (const L of Object.values(this.layers)) L.g.gain.setTargetAtTime(0, this.a.ctx.currentTime, 1.5); return; }
    this.t += dt; this.breath += dt; this.wonderT -= dt;
    // the whole score breathes: a long swell, then most of it falls away for a while (minutes)
    const b = 0.5 + 0.5 * Math.sin(this.breath * 0.021) * Math.sin(this.breath * 0.0083 + 1.3);
    const swell = 0.18 + 0.82 * Math.max(0, b) ** 1.4;
    const night = st.night || 0, tension = st.tension || 0, inside = st.region === 'interior';
    const want = {
      bed_land:    (st.region === 'land' || st.region === 'town' ? 1 : st.region === 'sea' ? 0.5 : 0.15) * (1 - night) * swell,
      bed_night:   (st.region === 'desert' ? 0.4 : 0.9) * night * swell,
      bed_desert:  (st.region === 'desert' ? 1 : 0) * (1 - night * 0.4) * (0.35 + 0.65 * swell),
      bed_shimmer: ((st.region === 'sea' ? 0.9 : st.region === 'land' ? 0.45 : 0.2) * (1 - night * 0.5) + (st.height > 15 ? 0.6 : 0)) * swell,
      bed_tension: tension,
    };
    for (const k of Object.keys(want)) want[k] *= (1 - 0.75 * tension * (k === 'bed_tension' ? 0 : 1)) * (inside ? 0.35 : 1);
    const t = this.a.ctx.currentTime;
    for (const [k, L] of Object.entries(this.layers)) {
      const v = Math.min(1, want[k] || 0);
      L.g.gain.setTargetAtTime(v, t, k === 'bed_tension' ? (v > L.v ? 1.2 : 4) : 6);
      L.f.frequency.setTargetAtTime(inside ? 1400 : 9000, t, 1);
      L.v = v;
    }
    // the worm comes up: one great braam
    if (st.breach && !this.lastBreach) this.play('stinger_braam', { vol: 0.9 });
    this.lastBreach = !!st.breach;
    // the town's bells across the fields now and then; a music box indoors and in the square
    this.bellT -= dt;
    if (this.bellT <= 0) { this.bellT = 90 + Math.random() * 120; if ((st.townDist ?? 1e9) < 700 && !inside) this.play('bells_far', { vol: 0.5 * (1 - Math.min(1, (st.townDist || 0) / 700)) + 0.15, lp: 3000 }); }
    this.boxT -= dt;
    if (this.boxT <= 0) {
      this.boxT = 8 + Math.random() * 14;
      if (inside || (st.townDist ?? 1e9) < 60) { const n = 2 + Math.floor(Math.random() * 3); for (let i = 0; i < n; i++) this.play('musicbox', { vol: inside ? 0.55 : 0.35, rate: [1, 1.122, 1.335, 1.498][Math.floor(Math.random() * 4)], delay: i * (0.9 + Math.random() * 0.6) }); }
    }
  }
}
