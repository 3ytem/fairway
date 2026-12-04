#!/usr/bin/env python3
"""Fairway's score and magic sounds, from the Sonniss GDC 2026 bundle (royalty-free for games, no attribution;
raw files stay in _sources/, never in git). The bundle has no songs, so the score is built from tonal beds,
drones, bells and music boxes, layered and crossfaded in the game (src/audio/score.js), the way Journey's music
swells and recedes with where you are and what is happening.

Reads   _sources/sonniss/gdc2026/*.wav (extracted from ~/Downloads/Sonniss.com-GDC2026-GameAudioBundle*of5.zip)
Writes  public/audio/score/*.m4a, public/audio/sfx/m_*.m4a, and adds 'score' + magic 'shots' to manifest.json
Run:    python3 tools/build_score.py
"""
import os, subprocess, wave, tempfile, glob, json
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, '_sources', 'sonniss', 'gdc2026')
OUT_SC = os.path.join(ROOT, 'public', 'audio', 'score')
OUT_SFX = os.path.join(ROOT, 'public', 'audio', 'sfx')
os.makedirs(OUT_SC, exist_ok=True)
SR = 44100
TMP = tempfile.mkdtemp()

def find(part):
    m = [f for f in glob.glob(os.path.join(SRC, '*.wav')) if part in os.path.basename(f)]
    assert m, part
    return m[0]

def decode(path, ch=2):
    out = os.path.join(TMP, 'dec.wav')
    subprocess.run(['afconvert', '-f', 'WAVE', '-d', f'LEI16@{SR}', '-c', str(ch), path, out], check=True, capture_output=True)
    with wave.open(out) as w:
        n = w.getnframes(); c = w.getnchannels()
        a = np.frombuffer(w.readframes(n), dtype=np.int16).astype(np.float32) / 32768
    a = a.reshape(-1, c)
    if a.shape[1] == 1 and ch == 2: a = np.repeat(a, 2, axis=1)
    return a

def encode(a, name, kbps, outdir):
    a = np.clip(a, -1, 1)
    tmp = os.path.join(TMP, 'enc.wav')
    with wave.open(tmp, 'wb') as w:
        w.setnchannels(a.shape[1]); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((a * 32767).astype(np.int16).tobytes())
    dst = os.path.join(outdir, name + '.m4a')
    subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', '-b', str(kbps * 1000), tmp, dst], check=True)
    print(f'  {name}.m4a  {a.shape[0] / SR:.1f}s  {os.path.getsize(dst) // 1024} KB')

def rms(a): return float(np.sqrt(np.mean(a ** 2)) + 1e-9)

def level(a, target_db, peak_db=-1.0):
    a = a * (10 ** (target_db / 20) / rms(a))
    lim = 10 ** (peak_db / 20)
    if np.max(np.abs(a)) > lim: a = np.tanh(a / lim) * lim
    return a

def loop(a, length_s=None, xf_s=5.0, start_s=0.5):
    """A seamless loop: the tail crossfaded (equal power) into the head."""
    s = int(start_s * SR); X = int(xf_s * SR)
    L = int(length_s * SR) if length_s else len(a) - s - X
    L = min(L, len(a) - s - X)
    seg = a[s:s + L + X].copy()
    t = np.linspace(0, 1, X)[:, None]
    out = seg[:L].copy(); out[:X] = seg[:X] * np.sqrt(t) + seg[L:L + X] * np.sqrt(1 - t)
    return out

def lowpass(a, hz):
    # one-pole, run twice (gentle, enough to take the edge off a bed)
    k = np.exp(-2 * np.pi * hz / SR)
    for _ in range(2):
        y = np.zeros_like(a); acc = np.zeros(a.shape[1])
        for i in range(len(a)):
            acc = (1 - k) * a[i] + k * acc; y[i] = acc
        a = y
    return a

def lowpass_fast(a, hz):
    # FFT brick-ish lowpass with a soft knee (fast on long files)
    n = len(a); f = np.fft.rfftfreq(n, 1 / SR)
    g = 1 / (1 + (f / hz) ** 4)
    return np.stack([np.fft.irfft(np.fft.rfft(a[:, c]) * g, n) for c in range(a.shape[1])], axis=1).astype(np.float32)

def oneshot(a, peak_db=-3.0, max_s=4.0, fade=0.25):
    env = np.max(np.abs(a), axis=1)
    idx = np.where(env > 0.02 * env.max())[0]
    s = max(0, idx[0] - int(0.01 * SR)); e = min(len(a), idx[-1] + int(0.05 * SR), s + int(max_s * SR))
    a = a[s:e].copy(); f = min(len(a) // 3, int(fade * SR)); a[-f:] *= np.linspace(1, 0, f)[:, None]
    return a / (np.max(np.abs(a)) + 1e-9) * 10 ** (peak_db / 20)

def reverse_swell(a, s):
    """A swell: the sound reversed, fading in, into its own attack (for the 'wonder' stinger)."""
    r = a[::-1].copy(); r *= np.linspace(0, 1, len(r))[:, None] ** 2
    return np.concatenate([r[-int(s * SR):], a])

man_path = os.path.join(ROOT, 'public', 'audio', 'manifest.json')
man = json.load(open(man_path))
score = {}

print('Score beds (seamless loops)')
beds = [
    ('bed_land',    'Mystic Forest Tonal Steady Synth', -27, None, 2600),     # the open land: a warm tonal bed
    ('bed_shimmer', 'MAGShim_Shimmer Loop Small Bell',  -32, None, None),     # a high glitter of bells over it
    ('bed_desert',  'astral travel-015',                -27, None, 3200),     # the wastes: wind-like energy, vast
    ('bed_tension', 'spellbound, evanescence-002',      -26, None, None),     # hunted, fighting, magic in the air
]
for name, part, db, length, lp in beds:
    a = decode(find(part))
    if lp: a = lowpass_fast(a, lp)
    out = level(loop(a, length, 6.0), db)
    encode(out, name, 112, OUT_SC); score[name] = f'score/{name}.m4a'
# night: the land bed slowed and darkened (an octave and a bit down, filtered)
a = decode(find('Mystic Forest Tonal Steady Synth'))
idx = np.arange(0, len(a) - 1, 0.71); i0 = idx.astype(int); fr = (idx - i0)[:, None]
slow = a[i0] * (1 - fr) + a[np.minimum(i0 + 1, len(a) - 1)] * fr
encode(level(loop(lowpass_fast(slow.astype(np.float32), 1400), None, 6.0), -28), 'bed_night', 112, OUT_SC); score['bed_night'] = 'score/bed_night.m4a'

print('Stingers and phrases')
st = {
    'stinger_braam':  (find('Cinematic Horn Braam, Epic, Cinematic, Dark, Instrument, Huge-32'), -2.0, 14.0),
    'stinger_wonder': (find('energy flow, astonishment-001'), -4.0, 12.0),
    'bells_far':      (find('25 Church Bells, Far Distance'), -6.0, 40.0),
}
for name, (f, pk, mx) in st.items():
    a = oneshot(decode(f), pk, mx, 2.5)
    encode(a, name, 112, OUT_SC); score[name] = f'score/{name}.m4a'
boxes = []
for i, part in enumerate(['SBmb_Music Box A 013', 'SBmb_Music Box B 028', 'SBmb_Music Box C 059']):
    a = oneshot(decode(find(part)), -6.0, 6.0, 0.6)
    n = f'musicbox_{i + 1}'; encode(a, n, 96, OUT_SC); boxes.append(f'score/{n}.m4a')
score['musicbox'] = boxes

print('Magic')
magic = {
    'm_fire':   ('FIREWhsh_Whoosh Fire Deep Growl', -2.0, 2.4),
    'm_frost':  ('GLASMvmt_Whoosh Glass Crystal', -3.0, 2.5),
    'm_ice':    ('ice, crack, ice block snapping', -3.0, 2.5),
    'm_icebreak': ('ice, block of ice crushed', -3.0, 2.0),
    'm_storm':  ('ELECMisc_Impact Electric Tonal', -2.0, 3.5),
    'm_void':   ('WATRImpt_Impact Water Deep', -2.0, 2.2),
    'm_light':  ('MAGAngl_Magic Light Spell', -3.0, 4.5),
    'm_sand':   ('Woosh Debris', -2.0, 2.4),
    'm_impact': ('Impact Cut Sweep', -1.5, 2.8),
    'm_rush':   ('WINDDsgn_Wind, Rush, Whoosh', -3.0, 1.0),
    'm_cast':   ('energy flow, astonishment-001', -4.0, 2.2),
}
for name, (part, pk, mx) in magic.items():
    a = oneshot(decode(find(part)), pk, mx, 0.2)
    encode(a, name, 96, OUT_SFX); man['shots'][name] = [f'sfx/{name}.m4a']

man['score'] = score
json.dump(man, open(man_path, 'w'), indent=1)
print('manifest updated: score +', len(score), 'magic +', len(magic))
