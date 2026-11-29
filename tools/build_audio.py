#!/usr/bin/env python3
"""Build Fairway's game audio from the licensed source recordings in _sources/.

Decodes with macOS afconvert, cuts a good stretch, makes seamless loops (equal-power crossfade),
levels loudness, and writes small AAC .m4a files into public/audio/. See docs/AUDIO_CREDITS.md.
Run: python3 tools/build_audio.py
"""
import os, subprocess, wave, tempfile, glob, json
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, '_sources')
OUT_SFX = os.path.join(ROOT, 'public', 'audio', 'sfx')
OUT_MUS = os.path.join(ROOT, 'public', 'audio', 'music')
os.makedirs(OUT_SFX, exist_ok=True); os.makedirs(OUT_MUS, exist_ok=True)
SR = 44100
TMP = tempfile.mkdtemp()

def decode(path, ch):
    out = os.path.join(TMP, 'dec.wav')
    cmd = ['afconvert', '-f', 'WAVE', '-d', f'LEI16@{SR}', '-c', str(ch), '--mix', path, out]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        cmd.remove('--mix'); subprocess.run(cmd, check=True, capture_output=True)
    with wave.open(out) as w:
        n = w.getnframes(); c = w.getnchannels()
        a = np.frombuffer(w.readframes(n), dtype=np.int16).astype(np.float32) / 32768
    return a.reshape(-1, c)

def encode(a, name, kbps, outdir=OUT_SFX):
    a = np.clip(a, -1, 1)
    tmp = os.path.join(TMP, 'enc.wav')
    with wave.open(tmp, 'wb') as w:
        w.setnchannels(a.shape[1]); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((a * 32767).astype(np.int16).tobytes())
    dst = os.path.join(outdir, name + '.m4a')
    subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', '-b', str(kbps * 1000), tmp, dst], check=True)
    print(f'  {name}.m4a  {a.shape[0] / SR:.1f}s  {os.path.getsize(dst) // 1024} KB')

def rms(a): return float(np.sqrt(np.mean(a ** 2)) + 1e-9)

def window_rms(a, win_s=4.0):
    w = int(win_s * SR)
    return np.array([rms(a[i:i + w]) for i in range(0, len(a) - w, w)])

def pick(a, length_s, mode='steady', avoid_start=2.0):
    """Choose a segment: 'steady' = lowest loudness variance, 'quiet'/'loud' by mean loudness."""
    L = int(length_s * SR); step = SR
    best, bi = None, int(avoid_start * SR)
    for i in range(int(avoid_start * SR), max(int(avoid_start * SR) + 1, len(a) - L - int(4 * SR)), step):
        seg = a[i:i + L]
        wr = window_rms(seg, 3.0)
        if mode == 'steady': score = np.std(20 * np.log10(wr))
        elif mode == 'quiet': score = np.mean(wr) + np.std(wr) * 0.5
        else: score = -np.mean(wr) + np.std(wr) * 0.5
        if best is None or score < best: best, bi = score, i
    return bi

def loop(a, start, length_s, xf_s=4.0):
    L = int(length_s * SR); X = int(xf_s * SR)
    seg = a[start:start + L + X].copy()
    t = np.linspace(0, 1, X)[:, None]
    head = seg[:X] * np.sqrt(t) + seg[L:L + X] * np.sqrt(1 - t)
    out = seg[:L].copy(); out[:X] = head
    return out

def level(a, target_db, peak_db=-1.0):
    g = 10 ** (target_db / 20) / rms(a)
    a = a * g
    pk = np.max(np.abs(a)) + 1e-9
    lim = 10 ** (peak_db / 20)
    if pk > lim:  # soft limit
        a = np.tanh(a / lim) * lim
    return a

def oneshot(a, peak_db=-3.0, thresh=0.02, pre=0.01, tail_fade=0.06, max_s=1.6):
    env = np.max(np.abs(a), axis=1)
    idx = np.where(env > thresh * env.max())[0]
    s = max(0, idx[0] - int(pre * SR)); e = min(len(a), idx[-1] + int(0.05 * SR), s + int(max_s * SR))
    a = a[s:e].copy()
    f = int(tail_fade * SR); a[-f:] *= np.linspace(1, 0, f)[:, None]
    a[:int(0.003 * SR)] *= np.linspace(0, 1, int(0.003 * SR))[:, None]
    return a / (np.max(np.abs(a)) + 1e-9) * 10 ** (peak_db / 20)

def split_hits(a, min_gap=0.25, thresh=0.12, max_n=12):
    """Split a recording of separate hits (steps/splashes) into individual one-shots."""
    env = np.max(np.abs(a), axis=1)
    k = int(0.01 * SR)
    sm = np.convolve(env, np.ones(k) / k, mode='same')
    on = sm > thresh * sm.max()
    hits, i = [], 0
    while i < len(on) and len(hits) < max_n:
        if on[i]:
            j = i
            while j < len(on) and (on[j] or (j - i) < int(0.12 * SR) or np.any(on[j:j + int(min_gap * SR)])):
                j += 1
                if j - i > int(0.9 * SR): break
            hits.append((max(0, i - int(0.015 * SR)), min(len(a), j + int(0.04 * SR))))
            i = j + int(min_gap * SR)
        else:
            i += 1
    return [a[s:e] for s, e in hits]

def F(*p):
    g = glob.glob(os.path.join(SRC, *p))
    assert g, p
    return g[0]

manifest = {'loops': {}, 'shots': {}, 'music': []}
print('Ambient beds')
beds = [
    # name, source, length, mode, target dB
    ('ocean_beach', F('sonniss', 'part3', '*Rocky Coast*', '*Pebble Beach*'), 72, 'steady', -19),
    ('ocean_cliffs', F('sonniss', 'part3', '*Rocky Coast*', '*Soft Waves Cliffs*'), 80, 'steady', -20),
    ('water_lap', F('sonniss', 'part2', '*Storms Lakes*', 'WATRLap*'), 48, 'steady', -22),
    ('rock_lap', F('sonniss', 'part3', '*Highlands*', 'WATRLap*'), 50, 'steady', -22),
    ('meadow', F('sonniss', 'part3', '*Highlands*', 'AMBSwmp*'), 60, 'steady', -24),
    ('forest', F('sonniss', 'part1', '*East Coast*', '*Forest Crickets*'), 44, 'steady', -24),
    ('wind_soft', F('sonniss', 'part1', '*Extreme Winds*', 'WINDDsgn_EXT*'), 50, 'quiet', -24),
    ('wind_strong', F('sonniss', 'part1', '*Extreme Winds*', 'WINDDsgn_EXT*'), 40, 'loud', -20),
    ('waterfall_far', F('commons', 'waterfall_far.flac'), 60, 'steady', -20),
    ('waterfall_near', F('commons', 'waterfall_birds.wav'), 34, 'steady', -18),
    ('airship_engine', F('sonniss', 'part5', '*Ship Repair*', 'MACHInd_Crane*'), 30, 'steady', -20),
]
for name, src, L, mode, db in beds:
    a = decode(src, 2)
    st = pick(a, L + 4, mode)
    out = level(loop(a, st, L, 4.0), db)
    encode(out, name, 128)
    manifest['loops'][name] = f'sfx/{name}.m4a'

print('Footsteps')
fz = os.path.join(SRC, 'oga', 'fantozzi', 'Fantozzi-footsteps', 'flac')
for surf, key in (('sand', 'Sand'), ('stone', 'Stone')):
    names = []
    for f in sorted(glob.glob(os.path.join(fz, f'Fantozzi-{key}*.flac'))):
        a = oneshot(decode(f, 1), -4.0, max_s=0.6)
        n = f'step_{surf}_{len(names) + 1}'; encode(a, n, 64); names.append(f'sfx/{n}.m4a')
    manifest['shots'][f'step_{surf}'] = names
names = []
for f in sorted(glob.glob(os.path.join(SRC, 'oga', 'gravel', '*', '*gravel_0*.flac')))[:4]:
    for h in split_hits(decode(f, 1), max_n=3):
        if len(h) < 0.08 * SR: continue
        a = oneshot(h, -4.0, max_s=0.55)
        n = f'step_gravel_{len(names) + 1}'; encode(a, n, 64); names.append(f'sfx/{n}.m4a')
        if len(names) >= 8: break
    if len(names) >= 8: break
manifest['shots']['step_gravel'] = names

print('Water')
def lowpass(a, hz):
    k = 1 - np.exp(-2 * np.pi * hz / SR); out = np.zeros_like(a); acc = np.zeros(a.shape[1])
    for i in range(len(a)): acc += (a[i] - acc) * k; out[i] = acc
    return out
def repitch(a, rate):
    idx = np.arange(0, len(a) - 1, rate); i0 = idx.astype(int); f = (idx - i0)[:, None]
    return a[i0] * (1 - f) + a[i0 + 1] * f
names, wades = [], []
for f in sorted(glob.glob(os.path.join(SRC, 'oga', 'splash1', '*', '*.flac'))):
    raw = decode(f, 1)
    a = oneshot(lowpass(raw, 5000), -4.0, max_s=1.2)
    n = f'splash_{len(names) + 1}'; encode(a, n, 64); names.append(f'sfx/{n}.m4a')
    # a short low slosh: only the impact, darker and deeper, quick decay (wading steps, strokes)
    w = oneshot(raw, -6.0, max_s=0.32)
    w = repitch(lowpass(w, 1800), 0.8)
    env = np.exp(-np.arange(len(w)) / (0.09 * SR))[:, None]; w = w * env
    w[:int(0.004 * SR)] *= np.linspace(0, 1, int(0.004 * SR))[:, None]
    w = w / (np.max(np.abs(w)) + 1e-9) * 10 ** (-6 / 20)
    n = f'wade_{len(wades) + 1}'; encode(w, n, 64); wades.append(f'sfx/{n}.m4a')
manifest['shots']['splash'] = names
manifest['shots']['wade'] = wades
names = []
for f in sorted(glob.glob(os.path.join(SRC, 'oga', 'wave_0*.flac'))):
    a = decode(f, 2); a = level(a, -18); a[-int(0.5 * SR):] *= np.linspace(1, 0, int(0.5 * SR))[:, None]
    n = f'wavecrash_{len(names) + 1}'; encode(a, n, 96); names.append(f'sfx/{n}.m4a')
manifest['shots']['wavecrash'] = names

print('Cloth / gear')
names = []
for f in sorted(glob.glob(os.path.join(SRC, 'sonniss', 'part3', '*T-Shirt*', '*.wav'))) + sorted(glob.glob(os.path.join(SRC, 'sonniss', 'part2', '*Fantasy Game 2*', 'CLOTH*.wav'))):
    a = oneshot(decode(f, 1), -6.0, max_s=1.2)
    n = f'cloth_{len(names) + 1}'; encode(a, n, 64); names.append(f'sfx/{n}.m4a')
manifest['shots']['cloth'] = names
names = []
for f in sorted(glob.glob(os.path.join(SRC, 'sonniss', 'part1', '*Climbing Gear*', '*.wav'))):
    for h in split_hits(decode(f, 1), max_n=3):
        if len(h) < 0.05 * SR: continue
        a = oneshot(h, -10.0, max_s=0.5)
        n = f'gear_{len(names) + 1}'; encode(a, n, 64); names.append(f'sfx/{n}.m4a')
manifest['shots']['gear'] = names

print('Music')
TITLES = {
    'Mendelssohn - Hebrides': ('hebrides', 'Felix Mendelssohn — The Hebrides (Fingal\'s Cave), Op. 26'),
    'Brahms - Symphony No. 3': ('brahms3', 'Johannes Brahms — Symphony No. 3, III. Poco allegretto'),
    'Grieg - Peer Gynt': ('aase', 'Edvard Grieg — Peer Gynt Suite No. 1, II. The Death of Åse'),
    "Mendelssohn - Symphony No. 3": ('scottish', 'Felix Mendelssohn — Symphony No. 3 "Scottish", III. Adagio'),
    'Brahms - Symphony No. 1': ('brahms1', 'Johannes Brahms — Symphony No. 1, II. Andante sostenuto'),
}
for f in sorted(glob.glob(os.path.join(SRC, 'music', '*.flac'))):
    base = os.path.basename(f)
    key = next(k for k in TITLES if base.startswith(k))
    n, title = TITLES[key]
    dst = os.path.join(OUT_MUS, n + '.m4a')
    if not os.path.exists(dst):
        subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', '-b', '144000', f, dst], check=True)
    print(f'  {n}.m4a  {os.path.getsize(dst) // 1024} KB')
    manifest['music'].append({'id': n, 'src': f'music/{n}.m4a', 'title': title, 'performer': 'Musopen Symphony Orchestra'})

with open(os.path.join(ROOT, 'public', 'audio', 'manifest.json'), 'w') as fp:
    json.dump(manifest, fp, indent=1)
print('manifest written')
