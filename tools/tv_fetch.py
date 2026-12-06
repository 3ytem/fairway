#!/usr/bin/env python3
"""Fairway - fetch a ready Triverse export, check it, and bring it into the game.

  python3 tools/tv_fetch.py <name> <signed url> <sha256> [--no-ingest]

The signed URL comes from the Triverse MCP get_export (it expires after ~5 minutes). The file goes to
_sources/triverse/<name>/model.glb (git-ignored); its SHA-256 must match, then tools/gen_ingest.py <name> runs.
"""
import hashlib, os, subprocess, sys, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
name, url, sha = sys.argv[1], sys.argv[2], sys.argv[3].lower()
d = os.path.join(ROOT, '_sources', 'triverse', name); os.makedirs(d, exist_ok=True)
out = os.path.join(d, 'model.glb'); tmp = out + '.part'
with urllib.request.urlopen(url, timeout=120) as r, open(tmp, 'wb') as f:
    while True:
        b = r.read(1 << 20)
        if not b: break
        f.write(b)
h = hashlib.sha256(open(tmp, 'rb').read()).hexdigest()
if h != sha:
    os.remove(tmp); sys.exit(f'sha256 mismatch: {h} != {sha}')
os.replace(tmp, out)
print('fetched', name, os.path.getsize(out) // 1024, 'KB, sha256 ok')
if '--no-ingest' not in sys.argv:
    subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'gen_ingest.py'), name], check=True)
