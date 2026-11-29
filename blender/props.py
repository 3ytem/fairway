"""
Fairway - reusable props: barrels, kegs, crates, sacks, rope coils, buckets, sea chests.

Every prop is its own object, origin at the centre of its base, so the game can place, stack and
reuse them anywhere (airship deck, docks, camps). Exported together to public/models/props.glb.

Run headless:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/props.py -- export render
"""
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Vector as V, Matrix, noise

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['export', 'render']
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'models', 'props.glb')
PREV = os.path.join(ROOT, 'blender', 'preview')
TEXDIR = os.path.join(ROOT, 'blender', 'out', 'tex_props')
os.makedirs(PREV, exist_ok=True); os.makedirs(TEXDIR, exist_ok=True)
TAU = math.tau
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------------------------------------------------------------- textures (tiling, baked to images)
def vnoise(h, w, cells, seed):
    rng = np.random.default_rng(seed); cells = max(2, int(cells)); g = rng.random((cells, cells))
    ys = np.arange(h) * cells / h; xs = np.arange(w) * cells / w
    y0 = np.floor(ys).astype(int) % cells; y1 = (y0 + 1) % cells; x0 = np.floor(xs).astype(int) % cells; x1 = (x0 + 1) % cells
    fy = ys - np.floor(ys); fx = xs - np.floor(xs)
    fy = (fy * fy * (3 - 2 * fy))[:, None]; fx = (fx * fx * (3 - 2 * fx))[None, :]
    a = g[np.ix_(y0, x0)]; b = g[np.ix_(y0, x1)]; c = g[np.ix_(y1, x0)]; d = g[np.ix_(y1, x1)]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
def fbm(h, w, cells, octaves, seed):
    out = np.zeros((h, w)); amp = 1.0; tot = 0.0
    for i in range(octaves): out += amp * vnoise(h, w, cells * 2 ** i, seed + i * 131); tot += amp; amp *= 0.5
    return out / tot
def rgb(hx): h = hx.lstrip('#'); return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])
def sstep(x, a, b): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def nrm_from(hgt, s):
    dx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * s; dy = (np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)) * s
    n = np.dstack([-dx, -dy, np.ones_like(hgt)]); n /= np.linalg.norm(n, axis=2, keepdims=True); return n * 0.5 + 0.5
def save(name, arr, srgb):
    h, w = arr.shape[:2]
    if arr.ndim == 2: arr = np.dstack([arr] * 3)
    rgba = np.ones((h, w, 4), np.float32); rgba[..., :3] = np.clip(arr, 0, 1)
    img = bpy.data.images.new(name, w, h); img.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    img.pixels.foreach_set(rgba.ravel()); img.filepath_raw = os.path.join(TEXDIR, name + '.png'); img.file_format = 'PNG'; img.save(); img.pack()
    return img

def tex_planks(size, base, dark, planks, seed, axis=1, weather=0.3):
    y, x = np.mgrid[0:size, 0:size] / size
    along = x if axis == 1 else y           # grain runs along this axis
    across = y if axis == 1 else x
    grain = fbm(size, size, 3, 6, seed); fine = fbm(size, size, 14, 4, seed + 5)
    rings = 0.5 + 0.5 * np.sin((across * planks * 0.7 + grain * 1.6 + along * 0.25) * TAU)
    col = rgb(base) * (0.82 + 0.22 * rings[..., None] + 0.14 * fine[..., None])
    p = (across * planks) % 1.0
    pid = np.floor(across * planks)
    tone = 0.88 + 0.24 * ((np.sin(pid * 12.9898) * 43758.5453) % 1.0)
    col *= tone[..., None]
    gap = sstep(np.abs(p - 0.5), 0.46, 0.5)
    col = col * (1 - gap[..., None] * 0.75)
    dirt = sstep(fbm(size, size, 2, 4, seed + 9), 0.5, 0.85)
    col = col * (1 - weather * 0.5 * dirt[..., None]) + rgb(dark) * weather * 0.3 * dirt[..., None]
    hgt = 0.5 * rings + 0.5 * fine - gap * 0.9
    rough = 0.74 + 0.14 * fine
    return col, hgt, rough
def tex_iron(size):
    n = fbm(size, size, 4, 6, 21); rust = sstep(fbm(size, size, 3, 4, 33), 0.55, 0.85)
    col = rgb('#2a2b2d') * (0.75 + 0.45 * n[..., None]); col = col * (1 - rust[..., None] * 0.6) + rgb('#6a3f25') * rust[..., None] * 0.6
    return col, 0.6 * n + 0.4 * rust, 0.5 + 0.25 * n + 0.15 * rust
def tex_burlap(size):
    y, x = np.mgrid[0:size, 0:size] / size
    w = (0.5 + 0.5 * np.sin(x * TAU * 90)) * (0.5 + 0.5 * np.sin(y * TAU * 90))
    n = fbm(size, size, 4, 5, 51)
    col = rgb('#9c8458') * (0.78 + 0.3 * n[..., None]) * (0.85 + 0.25 * w[..., None])
    return col, 0.6 * w + 0.4 * n, 0.92 + 0.05 * n
def tex_rope(size):
    y, x = np.mgrid[0:size, 0:size] / size
    tw = 0.5 + 0.5 * np.sin((x * 6 + y * 30) * TAU); n = fbm(size, size, 6, 4, 77)
    col = rgb('#8d7649') * (0.72 + 0.34 * tw[..., None] + 0.12 * n[..., None])
    return col, 0.7 * tw + 0.3 * n, 0.88 + 0.06 * n

TX = {}
for name, fn, s in [('staves', lambda z: tex_planks(z, '#6a4a2b', '#2a1b10', 16, 3, 1, 0.35), 2.6),
                    ('boards', lambda z: tex_planks(z, '#7a5a38', '#2d1f12', 5, 7, 0, 0.3), 2.4),
                    ('lid', lambda z: tex_planks(z, '#6e4f30', '#2a1b10', 6, 11, 0, 0.4), 2.4),
                    ('iron', tex_iron, 3.0), ('burlap', tex_burlap, 2.0), ('rope', tex_rope, 2.0)]:
    col, hgt, rough = fn(512)
    TX[name] = (save(name + '_base', col, True), save(name + '_nrm', nrm_from(hgt, s), False), save(name + '_rgh', np.repeat(rough[..., None], 3, 2), False))

def material(name, tex, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    base, nrm, rgh = TX[tex]
    tb = nt.nodes.new('ShaderNodeTexImage'); tb.image = base
    tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = nrm
    tr = nt.nodes.new('ShaderNodeTexImage'); tr.image = rgh
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(tn.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])
    nt.links.new(tb.outputs['Color'], b.inputs['Base Color']); nt.links.new(tr.outputs['Color'], b.inputs['Roughness'])
    b.inputs['Metallic'].default_value = metal
    return m
M = {'staves': material('Prop Staves', 'staves'), 'boards': material('Prop Boards', 'boards'), 'lid': material('Prop Lid', 'lid'),
     'iron': material('Prop Iron', 'iron', 0.4), 'burlap': material('Prop Burlap', 'burlap'), 'rope': material('Prop Rope', 'rope')}

# ---------------------------------------------------------------- mesh building
class MB:
    """Collects parts (verts, faces, uvs, material) into one object."""
    def __init__(self): self.v = []; self.f = []; self.uv = []; self.mi = []; self.mats = []
    def mat(self, m):
        if m not in self.mats: self.mats.append(m)
        return self.mats.index(m)
    def add(self, verts, faces, uvs, m):
        o = len(self.v); mi = self.mat(m)
        self.v += [tuple(p) for p in verts]
        for f, u in zip(faces, uvs): self.f.append(tuple(i + o for i in f)); self.uv.append(u); self.mi.append(mi)
    def build(self, name, smooth=True, bevel_angle=None):
        me = bpy.data.meshes.new(name); me.from_pydata(self.v, [], self.f); me.validate(); me.update()
        uvl = me.uv_layers.new(name='UVMap')
        for poly, u, mi in zip(me.polygons, self.uv, self.mi):
            poly.material_index = mi; poly.use_smooth = smooth
            for li, c in zip(poly.loop_indices, u): uvl.data[li].uv = c
        for m in self.mats: me.materials.append(m)
        ob = bpy.data.objects.new(name, me); scene.collection.objects.link(ob)
        if hasattr(me, 'set_sharp_from_angle'): me.set_sharp_from_angle(angle=math.radians(40))
        return ob

def lathe(mb, profile, segs, m, uscale=1.0, vscale=1.0, cap_bottom=False, cap_top=False, rfun=None):
    rings = []
    for (r, z) in profile:
        ring = []
        for k in range(segs):
            a = k / segs * TAU
            rr = r * (rfun(a, z) if rfun else 1.0)
            ring.append((math.cos(a) * rr, math.sin(a) * rr, z))
        rings.append(ring)
    verts = [p for r in rings for p in r]; faces = []; uvs = []
    vlen = [0.0]
    for i in range(1, len(profile)): vlen.append(vlen[-1] + math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]))
    for i in range(len(rings) - 1):
        for k in range(segs):
            k2 = (k + 1) % segs; a = i * segs + k; b = i * segs + k2; c = (i + 1) * segs + k2; d = (i + 1) * segs + k
            faces.append((a, b, c, d))
            uvs.append([(k / segs * uscale, vlen[i] * vscale), ((k + 1) / segs * uscale, vlen[i] * vscale), ((k + 1) / segs * uscale, vlen[i + 1] * vscale), (k / segs * uscale, vlen[i + 1] * vscale)])
    if cap_bottom: faces.append(tuple(range(segs - 1, -1, -1))); uvs.append([(0.5 + 0.5 * math.cos(-k / segs * TAU), 0.5 + 0.5 * math.sin(-k / segs * TAU)) for k in range(segs)])
    if cap_top:
        b0 = (len(rings) - 1) * segs; faces.append(tuple(b0 + k for k in range(segs))); uvs.append([(0.5 + 0.5 * math.cos(k / segs * TAU), 0.5 + 0.5 * math.sin(k / segs * TAU)) for k in range(segs)])
    mb.add(verts, faces, uvs, m)

def boxm(mb, c, s, m, uvs_scale=1.0, rot=None):
    hx, hy, hz = s[0] / 2, s[1] / 2, s[2] / 2
    P = [V((-hx, -hy, -hz)), V((hx, -hy, -hz)), V((hx, hy, -hz)), V((-hx, hy, -hz)), V((-hx, -hy, hz)), V((hx, -hy, hz)), V((hx, hy, hz)), V((-hx, hy, hz))]
    if rot is not None: P = [rot @ p for p in P]
    P = [p + V(c) for p in P]
    F = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    dims = [(s[0], s[1]), (s[0], s[1]), (s[0], s[2]), (s[1], s[2]), (s[0], s[2]), (s[1], s[2])]
    U = [[(0, 0), (0, d[1] * uvs_scale), (d[0] * uvs_scale, d[1] * uvs_scale), (d[0] * uvs_scale, 0)] for d in dims]
    mb.add(P, F, U, m)

def hoop(mb, radius_at, z, width, thick, m, segs=28):
    rings = []
    for dz, dr in ((-width / 2, 0), (-width / 2, thick), (width / 2, thick), (width / 2, 0)):
        rr = radius_at(z + dz) + dr + 0.002
        rings.append([(math.cos(k / segs * TAU) * rr, math.sin(k / segs * TAU) * rr, z + dz) for k in range(segs)])
    verts = [p for r in rings for p in r]; faces = []; uvs = []
    for i in range(3):
        for k in range(segs):
            k2 = (k + 1) % segs; faces.append((i * segs + k, i * segs + k2, (i + 1) * segs + k2, (i + 1) * segs + k))
            uvs.append([(k / segs * 4, i / 3), ((k + 1) / segs * 4, i / 3), ((k + 1) / segs * 4, (i + 1) / 3), (k / segs * 4, (i + 1) / 3)])
    mb.add(verts, faces, uvs, m)

def tube(mb, pts, r, m, sides=8):
    pts = [V(p) for p in pts]; rings = []
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        a = t.orthogonal().normalized(); b = t.cross(a)
        rings.append([p + (a * math.cos(k / sides * TAU) + b * math.sin(k / sides * TAU)) * r for k in range(sides)])
    verts = [p for rr in rings for p in rr]; faces = []; uvs = []
    for i in range(len(rings) - 1):
        for k in range(sides):
            k2 = (k + 1) % sides; faces.append((i * sides + k, i * sides + k2, (i + 1) * sides + k2, (i + 1) * sides + k))
            uvs.append([(k / sides, i * 0.3), ((k + 1) / sides, i * 0.3), ((k + 1) / sides, (i + 1) * 0.3), (k / sides, (i + 1) * 0.3)])
    mb.add(verts, faces, uvs, m)

# ---------------------------------------------------------------- props
PROPS = []
def barrel(name, H=0.95, R=0.31, Rend=0.26, hoops=((0.07, 0.05), (0.2, 0.04), (0.8, 0.04), (0.93, 0.05))):
    mb = MB()
    rad = lambda z: Rend + (R - Rend) * math.sin(math.pi * min(max(z / H, 0), 1)) ** 0.85
    prof = [(rad(H * i / 10), H * i / 10) for i in range(11)]
    # slightly uneven staves
    rf = lambda a, z: 1.0 + 0.006 * math.sin(a * 16 + 1.3) * math.sin(math.pi * z / H)
    lathe(mb, prof, 32, M['staves'], 2.0, 1.4, rfun=rf)
    # chime (stave ends stand proud of the head) and recessed heads
    for z0, z1, inward in ((0.0, 0.035, 1), (H - 0.035, H, -1)):
        lathe(mb, [(Rend, z0 if inward > 0 else z1), (Rend - 0.022, z0 if inward > 0 else z1)], 32, M['staves'], 2.0, 1.0)
    for z, top in ((0.035, False), (H - 0.035, True)):
        r = Rend - 0.022
        verts = [(math.cos(k / 24 * TAU) * r, math.sin(k / 24 * TAU) * r, z) for k in range(24)]
        face = tuple(range(24)) if top else tuple(range(23, -1, -1))
        mb.add(verts, [face], [[(0.5 + 0.5 * v[0] / r, 0.5 + 0.5 * v[1] / r) for v in (verts if top else verts[::-1])]], M['lid'])
    for zf, w in hoops: hoop(mb, rad, H * zf, w, 0.009, M['iron'])
    # bung
    c = V((R + 0.004, 0, H * 0.5))
    lathe(mb, [(0.03, 0), (0.028, 0.012), (0.0, 0.016)], 10, M['lid'])
    ob = mb.build(name)
    # move the bung (last lathe) out to the side: simpler as a small separate part merged
    return ob

def bung_fix(ob, H, R):
    # last 21 verts belong to the bung (10*2+... ) -> rotate them onto the barrel's side
    me = ob.data
    n = 30
    for v in me.vertices[-n:]:
        co = v.co.copy(); v.co = V((R + 0.003 + co.z, co.x, H * 0.5 + co.y))

def crate(name, sx, sy, sz, planks=4):
    mb = MB(); T = 0.022; frame = 0.065
    # inner core (dark, slightly inset) so gaps between boards read as depth
    boxm(mb, (0, 0, sz / 2), (sx - 0.03, sy - 0.03, sz - 0.03), M['lid'], 1.0)
    # boards on each face
    def face_boards(axis, sign):
        if axis == 2:   # top/bottom: boards along x
            n = max(3, int(round(sy / 0.17)))
            for i in range(n):
                w = sy / n; y = -sy / 2 + w * (i + 0.5)
                boxm(mb, (0, y, sz / 2 + sign * (sz / 2 - T / 2) if sign > 0 else T / 2), (sx, w - 0.008, T), M['boards'], 1.3)
        else:
            L = sx if axis == 1 else sy
            n = max(3, int(round(sz / 0.17)))
            for i in range(n):
                h = sz / n; z = h * (i + 0.5)
                if axis == 1: boxm(mb, (0, sign * (sy / 2 - T / 2), z), (sx, T, h - 0.008), M['boards'], 1.3)
                else: boxm(mb, (sign * (sx / 2 - T / 2), 0, z), (T, sy, h - 0.008), M['boards'], 1.3)
    for ax in (0, 1):
        for sg in (-1, 1): face_boards(ax, sg)
    face_boards(2, 1); face_boards(2, -1)
    # frame battens on every edge, standing proud of the boards
    e = frame / 2; o = 0.012
    for sx_ in (-1, 1):
        for sy_ in (-1, 1):
            boxm(mb, (sx_ * (sx / 2 - e + o), sy_ * (sy / 2 - e + o), sz / 2), (frame, frame, sz), M['lid'], 1.6)
    for sz_ in (0, 1):
        z = frame / 2 - o if sz_ == 0 else sz - frame / 2 + o
        for sy_ in (-1, 1): boxm(mb, (0, sy_ * (sy / 2 - e + o), z), (sx - 2 * frame + 0.02, frame, frame), M['lid'], 1.6)
        for sx_ in (-1, 1): boxm(mb, (sx_ * (sx / 2 - e + o), 0, z), (frame, sy - 2 * frame + 0.02, frame), M['lid'], 1.6)
    # diagonal brace on the long sides
    for sy_ in (-1, 1):
        L = math.hypot(sx - 2 * frame, sz - 2 * frame); ang = math.atan2(sz - 2 * frame, sx - 2 * frame)
        R = Matrix.Rotation(ang, 3, 'Y')
        boxm(mb, (0, sy_ * (sy / 2 + o * 0.6), sz / 2), (L, 0.02, 0.07), M['lid'], 1.6, rot=R)
    # iron corner brackets
    for sx_ in (-1, 1):
        for sy_ in (-1, 1):
            for z in (0.0 + 0.04, sz - 0.04):
                boxm(mb, (sx_ * (sx / 2 + 0.004), sy_ * (sy / 2 + 0.004), z), (0.075, 0.075, 0.06), M['iron'], 2.0)
    return mb.build(name, smooth=False)

def sack(name):
    mb = MB()
    prof = [(0.0, 0.0), (0.2, 0.01), (0.27, 0.06), (0.29, 0.2), (0.27, 0.38), (0.2, 0.5), (0.1, 0.57), (0.06, 0.6), (0.07, 0.66), (0.09, 0.71), (0.0, 0.72)]
    rf = lambda a, z: 1.0 + 0.07 * noise.noise(V((math.cos(a) * 1.6, math.sin(a) * 1.6, z * 4))) + 0.05 * math.sin(a * 5) * (z > 0.45)
    lathe(mb, prof, 20, M['burlap'], 2.0, 2.0, rfun=rf)
    ob = mb.build(name)
    for v in ob.data.vertices: v.co.x *= 1.15  # a sack slumps wider than it is deep
    # tie
    pts = [(math.cos(k / 12 * TAU) * 0.068 * 1.15, math.sin(k / 12 * TAU) * 0.068, 0.62) for k in range(13)]
    mb2 = MB(); tube(mb2, pts, 0.012, M['rope'], 6); tie = mb2.build(name + '_tie'); tie.parent = ob
    return ob

def rope_coil(name):
    mb = MB(); pts = []
    N = 220
    for k in range(N + 1):
        t = k / N
        if t < 0.62:                      # flat spiral outward
            u = t / 0.62; a = u * 4.0 * TAU; r = 0.09 + 0.135 * u; z = 0.025
        elif t < 0.95:                    # a second layer laid back over the outer turns
            u = (t - 0.62) / 0.33; a = 4.0 * TAU + u * 1.6 * TAU; r = 0.225 - 0.05 * u; z = 0.025 + 0.044 * min(1.0, u * 3)
        else:                             # the loose end trailing off
            u = (t - 0.95) / 0.05; a = 5.6 * TAU + u * 0.25; r = 0.175 + 0.25 * u; z = 0.069 - 0.045 * u
        pts.append((math.cos(a) * r, math.sin(a) * r, z + 0.002 * math.sin(a * 5)))
    tube(mb, pts, 0.023, M['rope'], 7)
    return mb.build(name)

def bucket(name):
    mb = MB(); H = 0.36
    rad = lambda z: 0.13 + 0.035 * z / H
    lathe(mb, [(rad(H * i / 4), H * i / 4) for i in range(5)], 24, M['staves'], 1.5, 1.4, cap_bottom=True)
    lathe(mb, [(rad(H) - 0.015, H), (rad(0.02) - 0.015, 0.02)], 24, M['staves'], 1.5, 1.4)
    for zf in (0.15, 0.82): hoop(mb, rad, H * zf, 0.03, 0.007, M['iron'], 24)
    pts = [(-rad(H) - 0.01, 0, H * 0.85)] + [(math.cos(math.pi * k / 10) * -(rad(H) + 0.01), 0, H * 0.85 + math.sin(math.pi * k / 10) * 0.16) for k in range(1, 11)]
    tube(mb, pts, 0.008, M['rope'], 6)
    return mb.build(name)

def chest(name):
    mb = MB(); sx, sy, sz = 0.9, 0.52, 0.42
    boxm(mb, (0, 0, sz / 2), (sx, sy, sz), M['boards'], 1.3)
    # domed lid
    prof = []
    rings = []
    for i in range(9):
        a = math.pi * i / 8
        rings.append([V((x, -math.cos(a) * sy / 2, sz + math.sin(a) * 0.13)) for x in (-sx / 2, sx / 2)])
    verts = [p for r in rings for p in r]; faces = []; uvs = []
    for i in range(8): faces.append((i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)); uvs.append([(0, i / 8), (1.2, i / 8), (1.2, (i + 1) / 8), (0, (i + 1) / 8)])
    for side in (0, 1):
        idx = [i * 2 + side for i in range(9)]
        faces.append(tuple(idx if side else idx[::-1])); uvs.append([(0.5, 0.5)] * 9)
    mb.add(verts, faces, uvs, M['lid'])
    for x in (-0.3, 0.0, 0.3):
        pts = [(x, -sy / 2 - 0.008, 0.0)] + [(x, -math.cos(math.pi * k / 8) * (sy / 2 + 0.008), sz + math.sin(math.pi * k / 8) * 0.14) for k in range(9)] + [(x, sy / 2 + 0.008, 0.0)]
        tube(mb, pts, 0.016, M['iron'], 4)
    boxm(mb, (0, -sy / 2 - 0.015, sz - 0.04), (0.09, 0.02, 0.11), M['iron'], 2.0)
    return mb.build(name, smooth=False)

objs = []
b = barrel('Prop_Barrel'); bung_fix(b, 0.95, 0.31); objs.append(b)
k = barrel('Prop_Keg', 0.58, 0.21, 0.175, ((0.08, 0.04), (0.92, 0.04))); bung_fix(k, 0.58, 0.21); objs.append(k)
objs.append(crate('Prop_Crate', 0.8, 0.8, 0.8))
objs.append(crate('Prop_Crate_Small', 0.55, 0.5, 0.45))
objs.append(crate('Prop_Crate_Long', 1.3, 0.62, 0.58))
objs.append(sack('Prop_Sack'))
objs.append(rope_coil('Prop_RopeCoil'))
objs.append(bucket('Prop_Bucket'))
objs.append(chest('Prop_Chest'))
for o in objs:
    print('PROP', o.name, 'tris', sum(len(p.vertices) - 2 for p in o.data.polygons))

if 'export' in ARGS:
    bpy.ops.object.select_all(action='SELECT')
    props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    kw = dict(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=True)
    for kk, vv in {'export_image_format': 'AUTO', 'export_materials': 'EXPORT', 'export_texcoords': True, 'export_normals': True}.items():
        if kk in props: kw[kk] = vv
    bpy.ops.export_scene.gltf(**kw)
    print('EXPORTED', OUT, round(os.path.getsize(OUT) / 1e6, 2), 'MB')

if 'render' in ARGS:
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'CYCLES'):
        try: scene.render.engine = eng; break
        except TypeError: continue
    scene.render.resolution_x, scene.render.resolution_y = 1800, 700
    w = bpy.data.worlds.new('W'); scene.world = w; w.use_nodes = True
    next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND').inputs[0].default_value = (0.55, 0.6, 0.68, 1)
    x = 0
    for o in objs:
        dx = max(o.dimensions.x, o.dimensions.y)
        o.location = (x + dx / 2, 0, 0); x += dx + 0.35
    sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN')); sun.data.energy = 4; sun.rotation_euler = (math.radians(50), 0, math.radians(30)); scene.collection.objects.link(sun)
    gm = bpy.data.meshes.new('g'); gb = bmesh.new(); bmesh.ops.create_grid(gb, x_segments=1, y_segments=1, size=30); gb.to_mesh(gm)
    g = bpy.data.objects.new('g', gm); scene.collection.objects.link(g)
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam')); scene.collection.objects.link(cam); scene.camera = cam
    cam.data.lens = 35
    cx = x / 2
    cam.location = (cx, -x * 0.62, x * 0.16)
    d = (V((cx, 0, 0.4)) - cam.location).normalized(); cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(PREV, 'props.png'); bpy.ops.render.render(write_still=True)
print('DONE')
