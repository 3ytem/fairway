#!/usr/bin/env python3
"""Fairway - bring a Triverse-generated model into the game.

  python3 tools/gen_ingest.py <name> [path/to/downloaded.glb]

Copies the download to _sources/triverse/<name>/model.glb (kept out of git), runs blender/gen_process.py with the
preset below (real size, triangle budget, levels of detail, paints), writes public/models/gen/<name>.glb and records
it in public/models/gen/gen.json (what src/world/scatter.js and the other loaders read). Preview renders go to
blender/preview/gen_<name>.png. Run with no path to re-process the stored source.

Generated on the user's Triverse Free plan: public under CC BY 4.0 (credit in docs/ASSET_CREDITS.md).
"""
import json, os, shutil, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BLENDER = '/Applications/Blender.app/Contents/MacOS/Blender'
# name: height (m) or size (longest side, m), tris for L0, coarser levels, paints (flat colours), grade
PRESETS = {
    'tree_pine':      dict(height=14, tris=2400, lods=[500, 90], paints=7, sat=0.85),
    'tree_broadleaf': dict(height=11, tris=2600, lods=[520, 100], paints=7, sat=0.85),
    'tree_dead':      dict(height=7,  tris=1600, lods=[360, 80], paints=5, sat=0.8),
    'rock_boulder':   dict(height=2.6, tris=1400, lods=[320, 70], paints=6, sat=0.8),
    'rock_tall':      dict(height=22, tris=2200, lods=[500, 110], paints=6, sat=0.85),
    'sea_stack':      dict(height=44, tris=3000, lods=[700, 140], paints=7, sat=0.85),
    'horse':          dict(height=2.35, tris=6000, lods=[], paints=9, sat=0.9),
    'villager_hat':   dict(height=1.95, tris=3500, lods=[], paints=8, sat=0.9),
    'villager_veil':  dict(height=2.2, tris=3500, lods=[], paints=8, sat=0.9),
    'villager_hood':  dict(height=1.8, tris=3500, lods=[], paints=8, sat=0.9),
    'turtle':         dict(size=1.0, tris=9000, lods=[], paints=9, sat=0.85),
    'scorpion':       dict(size=3.2, tris=7000, lods=[], paints=8, sat=0.9),
    'longhouse':      dict(size=14, tris=5000, lods=[900], paints=8, sat=0.85),
    'stilt_house':    dict(height=11, tris=5000, lods=[900], paints=8, sat=0.85),
    'tent':           dict(size=6, tris=2500, lods=[500], paints=7, sat=0.85),
    'dome_hut':       dict(size=6, tris=2500, lods=[500], paints=7, sat=0.85),
    'bell_tower':     dict(height=16, tris=4500, lods=[800], paints=8, sat=0.85),
    'bed':            dict(size=2.1, tris=2500, lods=[], paints=7, sat=0.9),
    'table_set':      dict(size=2.2, tris=3000, lods=[], paints=7, sat=0.9),
    'fireplace':      dict(height=2.4, tris=3000, lods=[], paints=7, sat=0.9),
    'cupboard':       dict(height=2.0, tris=3000, lods=[], paints=8, sat=0.9),
}

def main():
    name = sys.argv[1]
    P = PRESETS[name]
    src_dir = os.path.join(ROOT, '_sources', 'triverse', name)
    os.makedirs(src_dir, exist_ok=True)
    src = os.path.join(src_dir, 'model.glb')
    if len(sys.argv) > 2: shutil.copyfile(os.path.expanduser(sys.argv[2]), src)
    out = os.path.join(ROOT, 'public', 'models', 'gen', f'{name}.glb')
    prev = os.path.join(ROOT, 'blender', 'preview', f'gen_{name}.png')
    cmd = [BLENDER, '-b', '--factory-startup', '-P', os.path.join(ROOT, 'blender', 'gen_process.py'), '--', src, out,
           '--tris', str(P['tris']), '--paints', str(P['paints']), '--sat', str(P['sat']), '--preview', prev]
    if 'height' in P: cmd += ['--height', str(P['height'])]
    if 'size' in P: cmd += ['--size', str(P['size'])]
    if P['lods']: cmd += ['--lods', ','.join(map(str, P['lods'])), '--name', name]
    if 'yaw' in P: cmd += ['--yaw', str(P['yaw'])]
    r = subprocess.run(cmd, capture_output=True, text=True)
    log = [l for l in r.stdout.splitlines() if l.split(' ')[0] in ('SOURCE', 'SIZE', 'PAINTS', 'FINAL', 'LOD1', 'LOD2', 'EXPORTED', 'TEXTURE', 'WARNING:')]
    print('\n'.join(log))
    if r.returncode or not os.path.exists(out):
        print(r.stdout[-3000:], r.stderr[-3000:]); sys.exit(1)
    size = next((l for l in log if l.startswith('SIZE')), None)
    dims = json.loads(size.split(' ', 1)[1]) if size else None
    man_p = os.path.join(ROOT, 'public', 'models', 'gen', 'gen.json')
    man = json.load(open(man_p)) if os.path.exists(man_p) else {}
    # Blender is Z up: dims = [x, y, z]; the game's height is z
    man[name] = {'height': dims[2] if dims else P.get('height', 1), 'size': dims, 'lods': 1 + len(P['lods']), 'source': 'Triverse (CC BY 4.0)'}
    json.dump(man, open(man_p, 'w'), indent=1)
    print('manifest', man_p, man[name])

if __name__ == '__main__':
    main()
