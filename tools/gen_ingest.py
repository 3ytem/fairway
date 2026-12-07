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
    'tree_pine':      dict(height=14, tris=2000, lods=[700, 150], paints=7, sat=1.25, val=1.05, satmax=0.42, tint='#f2dccc'),
    'tree_broadleaf': dict(height=11, tris=2000, lods=[700, 150], paints=10, tinthue='38,150', trunk='#6e4a2c,0.38', sat=1.25, val=1.05, tint='#a6d290'),
    'tree_dead':      dict(height=7,  tris=1400, lods=[500, 120], paints=5, sat=1.25, val=1.12),
    'rock_boulder':   dict(height=2.6, tris=900, lods=[300, 80], paints=6, sat=1.25, val=1.12, satfloor=0.05, satk=1.6, satmax=0.24),
    'rock_tall':      dict(height=22, tris=2200, lods=[900, 300], paints=6, sat=1.25, val=1.0, tint='#f4d2a4', satfloor=0.05, satk=1.6, satmax=0.24),
    'sea_stack':      dict(height=44, tris=3000, lods=[1200, 400], paints=7, sat=1.25, val=1.15, satfloor=0.05, satk=1.6, satmax=0.24),
    'horse':          dict(height=2.35, tris=6000, lods=[], paints=9, yaw=-90, val=1.0, satk=2.2, satfloor=0.1, satmax=0.55),
    'villager_hat':   dict(height=1.95, tris=3500, lods=[], paints=8, val=0.86, satk=2.4, satfloor=0.12, satmax=0.5),
    'villager_veil':  dict(height=2.2, tris=3500, lods=[], paints=8, val=0.86, satk=2.4, satfloor=0.12, satmax=0.5),
    'villager_hood':  dict(height=1.8, tris=3500, lods=[], paints=8, val=0.86, satk=2.4, satfloor=0.12, satmax=0.5),
    'turtle':         dict(size=1.0, tris=14000, lods=[], paints=10, val=0.9, satk=2.0, satfloor=0.1, satmax=0.45, tint='#a4b49a'),
    'whale':          dict(size=1.0, tris=9000, lods=[2500], paints=8, val=1.0, satk=2.0, satfloor=0.08, satmax=0.4),
    'waystone':       dict(height=1.0, tris=3000, lods=[], paints=8, val=1.0, satk=2.0, satfloor=0.08, satmax=0.4),
    'sled':           dict(size=1.0, tris=3000, lods=[], paints=7, val=1.0, satk=2.0, satfloor=0.1, satmax=0.45),
    'scorpion':       dict(size=3.2, tris=7000, lods=[], paints=8, sat=1.25, val=1.12),
    'longhouse':      dict(size=14, tris=5000, lods=[900], paints=8, val=1.0, satk=2.0, satfloor=0.08, satmax=0.42),
    'stilt_house':    dict(height=11, tris=5000, lods=[900], paints=8, val=1.0, satk=2.0, satfloor=0.08, satmax=0.42),
    'tent':           dict(size=6, tris=2500, lods=[500], paints=7, val=1.0, satk=2.0, satfloor=0.08, satmax=0.42),
    'dome_hut':       dict(size=6, tris=2500, lods=[500], paints=7, val=1.0, satk=2.0, satfloor=0.08, satmax=0.42),
    'bell_tower':     dict(height=16, tris=4500, lods=[800], paints=8, val=1.0, satk=2.0, satfloor=0.08, satmax=0.42),
    'bed':            dict(size=2.1, tris=2500, lods=[], paints=7, val=1.0, satk=2.0, satfloor=0.08, satmax=0.42),
    'table_set':      dict(size=2.2, tris=3000, lods=[], paints=7, val=1.0, satk=2.0, satfloor=0.08, satmax=0.42),
    'fireplace':      dict(height=2.4, tris=3000, lods=[], paints=7, val=1.0, satk=2.0, satfloor=0.08, satmax=0.42),
    'cupboard':       dict(height=2.0, tris=3000, lods=[], paints=8, val=1.0, satk=2.0, satfloor=0.08, satmax=0.42),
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
           '--tris', str(P['tris']), '--paints', str(P['paints']), '--sat', str(P.get('satk', 3.2)), '--satfloor', str(P.get('satfloor', 0.18)), '--satmax', str(P.get('satmax', 0.6)), '--val', str(P.get('val', 1.0)), '--preview', prev]
    if 'height' in P: cmd += ['--height', str(P['height'])]
    if 'size' in P: cmd += ['--size', str(P['size'])]
    if P['lods']: cmd += ['--lods', ','.join(map(str, P['lods'])), '--name', name]
    if 'yaw' in P: cmd += ['--yaw', str(P['yaw'])]
    if 'tint' in P: cmd += ['--tint', P['tint']]
    if 'tinthue' in P: cmd += ['--tinthue', P['tinthue']]
    if 'trunk' in P: cmd += ['--trunk', P['trunk']]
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
