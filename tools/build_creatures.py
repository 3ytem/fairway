#!/usr/bin/env python3
"""Creature sounds for the wastes (sandworm, scorpions), merged into public/audio/manifest.json.
Sources (Sonniss GDC 2026 bundle, royalty-free): see docs/AUDIO_CREDITS.md. Run: python3 tools/build_creatures.py"""
import os, sys, json, glob
import numpy as np
sys.argv = [sys.argv[0]]
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
exec(open(os.path.join(ROOT, 'tools', 'build_audio.py')).read().split("manifest = {'loops'")[0])   # helpers only
def lowpass(a, hz):
    k = 1 - np.exp(-2 * np.pi * hz / SR); out = np.zeros_like(a); acc = np.zeros(a.shape[1])
    for i in range(len(a)): acc += (a[i] - acc) * k; out[i] = acc
    return out
def repitch(a, rate):
    idx = np.arange(0, len(a) - 1, rate); i0 = idx.astype(int); f = (idx - i0)[:, None]
    return a[i0] * (1 - f) + a[i0 + 1] * f
def norm(a, db): return a / (np.max(np.abs(a)) + 1e-9) * 10 ** (db / 20)
def fade(a, i_s=0.02, o_s=0.5):
    a = a.copy(); i, o = int(i_s * SR), int(o_s * SR)
    a[:i] *= np.linspace(0, 1, i)[:, None]; a[-o:] *= np.linspace(1, 0, o)[:, None]; return a
def mix(*parts):
    L = max(len(p) for p in parts); out = np.zeros((L, 2))
    for p in parts: out[:len(p)] += p
    return out
mf = os.path.join(ROOT, 'public', 'audio', 'manifest.json')
manifest = json.load(open(mf))
print('Sandworm')
roar = decode(F('sonniss', 'part1', '*Dinosaurs*', '*Large Herbivore Roar 01*'), 2)
yell = decode(F('sonniss', 'part2', '*Humanoid Creatures Vol 4*', '*Sea Beast Creature Pain Intense Yell Long 04*'), 2)
thun = decode(F('sonniss', 'part3', '*Interior Wind Rain*', '*Thunder Rumble*'), 2)
deb = decode(F('sonniss', 'part2', '*Colossal Impacts*', 'Woosh Debris.wav'), 2)
cut = decode(F('sonniss', 'part2', '*Colossal Impacts*', 'Impact Cut Sweep.wav'), 2)
# the roar: a herbivore's bellow and a sea beast's cry, dropped well over an octave into something vast
r1 = lowpass(repitch(roar, 0.42), 2600); r2 = lowpass(repitch(yell, 0.36), 1900)
sub = lowpass(repitch(roar, 0.22), 300)
r1 = r1[:int(9 * SR)]; sub = sub[:int(9 * SR)]
y0 = pick(r2, 6, 'loud', 0.5); r2 = r2[y0:y0 + int(6 * SR)]
w = fade(norm(mix(norm(r1, -3), np.pad(norm(r2, -6), ((int(0.6 * SR), 0), (0, 0))), norm(sub, -4)), -1.0), 0.05, 2.0)[:int(8.5 * SR)]
w = fade(w, 0.05, 2.0)
encode(w, 'worm_roar', 128); manifest['shots']['worm_roar'] = ['sfx/worm_roar.m4a']
# the rumble under the sand: thunder slowed to a growl of moving ground, looped
t = lowpass(repitch(thun, 0.5), 420)
st = pick(t, 24, 'steady'); lp = level(loop(t, st, 20, 4.0), -16)
encode(lp, 'worm_rumble', 96); manifest['loops']['worm_rumble'] = 'sfx/worm_rumble.m4a'
# sand bursting: debris whoosh and a deep impact under it
b = fade(norm(mix(norm(lowpass(repitch(deb, 0.6), 3500), -2), norm(lowpass(repitch(cut, 0.5), 900), -4)), -1.0), 0.005, 0.8)
encode(b, 'sand_burst', 96); manifest['shots']['sand_burst'] = ['sfx/sand_burst.m4a']
print('Scorpions')
ins = decode(F('sonniss', 'part5', '*Vox Bestiae*', '*Insectoid Creature Tremble Attack Long 1*'), 1)
snap = decode(F('sonniss', 'part2', '*Colossal Impacts*', 'Transition Frantic Shaker Snap.wav'), 1)
h = oneshot(repitch(ins, 0.85), -4.0, max_s=1.6); encode(h, 'scorp_hiss', 64); manifest['shots']['scorp_hiss'] = ['sfx/scorp_hiss.m4a']
names = []
for k, hh in enumerate(split_hits(snap, max_n=4)):
    if len(hh) < 0.03 * SR: continue
    a = oneshot(repitch(hh, 0.8 + 0.1 * k), -6.0, max_s=0.35); n = f'scorp_snap_{len(names) + 1}'; encode(a, n, 64); names.append(f'sfx/{n}.m4a')
if not names:
    a = oneshot(snap, -6.0, max_s=0.35); encode(a, 'scorp_snap_1', 64); names = ['sfx/scorp_snap_1.m4a']
manifest['shots']['scorp_snap'] = names
json.dump(manifest, open(mf, 'w'), indent=1)
print('manifest updated')
