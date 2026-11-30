"""
Fairway - the Airship.

Builds the sky-barge from code: canvas envelope with riveted iron bands, canvas tail fins,
a stern engine and propeller, a lapstrake boat gondola with a walk-in cabin and lit interior,
hanging lanterns, rope rigging, and separate deck cargo.

Everything is one clean hierarchy under `Airship`, with pivots placed for game physics:
  Gondola_Pivot  - the whole boat hangs here, so it can swing under the envelope
  Propeller      - origin at the hub, spins in game
  Lantern_*      - origin at the chain eye, swings like a pendulum

Run headless:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/airship.py -- export render

Conventions (Blender, Z up): bow is +X, port is +Y, 1 unit = 1 m.
glTF export turns this into Y up, bow still +X.
"""
import bpy, bmesh, math, os, sys, random
import numpy as np
from mathutils import Vector, Matrix, Euler

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['export', 'render']
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_GLB = os.path.join(ROOT, 'public', 'models', 'airship.glb')
OUT_BLEND = os.path.join(ROOT, 'blender', 'out', 'airship.blend')
PREV = os.path.join(ROOT, 'blender', 'preview')
TEXDIR = os.path.join(ROOT, 'blender', 'out', 'tex')
for d in (PREV, TEXDIR, os.path.dirname(OUT_BLEND)):
    os.makedirs(d, exist_ok=True)
random.seed(11)
V = Vector
TAU = math.tau

# ---------------------------------------------------------------- scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30

# ---------------------------------------------------------------- texture generation
def smoothstep(x, a, b):
    t = np.clip((x - a) / max(b - a, 1e-6), 0, 1)
    return t * t * (3 - 2 * t)

def vnoise(h, w, cells, seed):
    rng = np.random.default_rng(seed)
    cells = max(2, int(cells))
    g = rng.random((cells, cells))
    ys = np.arange(h) * cells / h
    xs = np.arange(w) * cells / w
    y0 = np.floor(ys).astype(int) % cells; y1 = (y0 + 1) % cells
    x0 = np.floor(xs).astype(int) % cells; x1 = (x0 + 1) % cells
    fy = ys - np.floor(ys); fx = xs - np.floor(xs)
    fy = (fy * fy * (3 - 2 * fy))[:, None]; fx = (fx * fx * (3 - 2 * fx))[None, :]
    a = g[np.ix_(y0, x0)]; b = g[np.ix_(y0, x1)]
    c = g[np.ix_(y1, x0)]; d = g[np.ix_(y1, x1)]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy

def fbm(h, w, cells, octaves, seed, gain=0.5):
    out = np.zeros((h, w)); amp = 1.0; tot = 0.0
    for i in range(octaves):
        out += amp * vnoise(h, w, cells * 2 ** i, seed + i * 131)
        tot += amp; amp *= gain
    return out / tot

def rgb(hexstr):
    h = hexstr.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])

def normal_from_height(hgt, strength=2.4):
    dx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * strength
    dy = (np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)) * strength
    n = np.dstack([-dx, -dy, np.ones_like(hgt)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return (n * 0.5 + 0.5)

def save_img(name, arr, srgb=True, jpeg=False):
    h, w = arr.shape[:2]
    if arr.ndim == 2:
        arr = np.dstack([arr] * 3)
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(arr, 0, 1)
    img = bpy.data.images.new(name, w, h, alpha=False)
    img.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    img.pixels.foreach_set(rgba.ravel())
    ext = 'jpg' if jpeg else 'png'
    path = os.path.join(TEXDIR, f'{name}.{ext}')
    img.filepath_raw = path
    img.file_format = 'JPEG' if jpeg else 'PNG'
    img.save()
    img.pack()
    return img

# Stylized, hand-painted look (the game is stylized like Journey, not photoreal): every surface is clean
# colour - a flat tone per plank or panel, soft seams, a gentle light-to-shade across each board - with no
# photo textures, grain noise, normal maps or roughness maps.
def painted_planks(size, n, base, var, seam, seed, vertical=False, butts=2, bevel=0.10, seam_w=0.035):
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:size, 0:size] / size
    if vertical: x, y = y, x
    row = np.floor(y * n).astype(int); p = (y * n) % 1.0
    # boards are cut in lengths: butt joints at staggered places along each row
    offs = rng.random((n, butts + 1))
    seg = np.zeros_like(x, dtype=int)
    for k in range(butts):
        seg += (x > ((k + offs[row, k] * 0.6 + 0.2) / butts)).astype(int)
    tone = rng.uniform(-1, 1, (n, butts + 2))
    t = tone[row, seg]
    col = rgb(base)[None, None, :] * (1 + var * t[..., None])
    # each board: a little lighter at its top edge, a little darker at its bottom (a painted bevel)
    col *= (1 + 0.06 * (1 - smoothstep(p, 0.0, 0.35)) - 0.07 * smoothstep(p, 0.65, 1.0))[..., None]
    # seams between boards and butt joints
    gap = 1 - smoothstep(np.minimum(p, 1 - p), 0.0, seam_w)
    bx = np.ones_like(x)
    for k in range(butts):
        jx = (k + offs[row, k] * 0.6 + 0.2) / butts
        bx = np.minimum(bx, np.abs(x - jx) * n * 3)
    gap = np.maximum(gap, 1 - smoothstep(bx, 0.0, 0.06))
    col = col * (1 - gap[..., None]) + rgb(seam)[None, None, :] * gap[..., None]
    # a very soft, large wash so big surfaces aren't dead flat (painterly, not noisy)
    col *= (0.97 + 0.06 * vnoise(size, size, 3, seed + 7))[..., None]
    return col

def painted_canvas(size, base, seam, seed, panels=(6, 4)):
    y, x = np.mgrid[0:size, 0:size] / size
    col = rgb(base)[None, None, :] * (0.985 + 0.03 * vnoise(size, size, 3, seed))[..., None]
    rng = np.random.default_rng(seed)
    # panels: each a hair different in tone, like separate cloths
    pid = (np.floor(x * panels[0]) * 7 + np.floor(y * panels[1]) * 3).astype(int) % 13
    col *= (1 + 0.025 * rng.uniform(-1, 1, 13)[pid])[..., None]
    for k, f in ((0, panels[0]), (1, panels[1])):
        q = ((x if k == 0 else y) * f) % 1.0
        d = np.minimum(q, 1 - q)
        line = 1 - smoothstep(d, 0.0, 0.012)
        stitch = line * (0.5 + 0.5 * (np.sin(((y if k == 0 else x) * 220) * TAU) > 0))
        col = col * (1 - 0.5 * line[..., None]) + rgb(seam)[None, None, :] * 0.5 * line[..., None]
        col *= (1 - 0.06 * stitch)[..., None]
    return col

def painted_rope(size):
    y, x = np.mgrid[0:size, 0:size] / size
    twist = (np.sin((x * 6 + y * 30) * TAU) * 0.5 + 0.5)
    band = smoothstep(twist, 0.35, 0.65)
    return rgb('#a8875a')[None, None, :] * (1 - band[..., None]) + rgb('#ccb07a')[None, None, :] * band[..., None]

print('PAINTING TEXTURES')
TX = {}
for name, fn in [
    ('hull', lambda: painted_planks(512, 12, '#8e5735', 0.07, '#4a2817', 41, butts=2)),
    ('deck', lambda: painted_planks(512, 6, '#b07b4a', 0.07, '#5e3c22', 42, butts=1, seam_w=0.035)),
    ('cabin', lambda: painted_planks(512, 9, '#9c6a40', 0.07, '#4e2e1a', 43, vertical=False, butts=1, seam_w=0.05)),
    ('door', lambda: painted_planks(256, 5, '#8a5a34', 0.08, '#3e2413', 47, vertical=True, butts=0, seam_w=0.05)),
    ('cargo', lambda: painted_planks(256, 5, '#a8703f', 0.07, '#53331c', 44, butts=0)),
    ('canvas', lambda: painted_canvas(1024, '#e6cfa3', '#b8996a', 45, (4, 1))),
    ('sail', lambda: painted_canvas(512, '#ddb985', '#a8844f', 46, (4, 3))),
    ('rope', lambda: painted_rope(256))]:
    TX[name] = save_img(name + '_paint', fn(), True, False)
print('TEXTURES DONE')

# ---------------------------------------------------------------- materials
def mat_pbr(name, tex, metallic=0.0, rough=0.85):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    tb = nt.nodes.new('ShaderNodeTexImage'); tb.image = TX[tex]; tb.location = (-620, 300)
    nt.links.new(tb.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = rough
    return m

M = {}
M['canvas'] = mat_pbr('Canvas Envelope', 'canvas', 0, 0.9)
M['sail'] = mat_pbr('Sail Canvas', 'sail', 0, 0.9)
M['rope'] = mat_pbr('Hemp Rope', 'rope', 0, 0.95)
M['deck'] = mat_pbr('Deck Wood', 'deck', 0, 0.8)
M['hull'] = mat_pbr('Hull Wood', 'hull', 0, 0.8)
M['cabin'] = mat_pbr('Cabin Wood', 'cabin', 0, 0.8)
M['doorwood'] = mat_pbr('Door Wood', 'door', 0, 0.8)
M['cargo'] = mat_pbr('Cargo Wood', 'cargo', 0, 0.8)

def mat_plain(name, color, rough=0.8, metal=0.0, emit=None, es=0.0, alpha=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        for k in ('Emission Color', 'Emission'):
            if k in b.inputs:
                b.inputs[k].default_value = (*emit, 1); break
        if 'Emission Strength' in b.inputs:
            b.inputs['Emission Strength'].default_value = es
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        m.blend_method = 'BLEND'
    return m

def lin(hexstr): return tuple(float(c) ** 2.2 for c in rgb(hexstr))
M['iron'] = mat_plain('Forged Iron', lin('#4a4a4f'), 0.55, 0.35)
M['iron_dark'] = mat_plain('Dark Iron', lin('#34343a'), 0.6, 0.3)
M['brass'] = mat_plain('Brass', lin('#d4a24e'), 0.35, 0.6)
M['trim'] = mat_plain('Red Trim', lin('#a8402f'), 0.7)
M['timber'] = mat_plain('Timber', lin('#8f5a36'), 0.75)
M['frame'] = mat_plain('Dark Timber', lin('#5a3721'), 0.75)                 # the cabin's frame, window and door frames                # posts, rails, beams, spokes: plain painted wood
           # painted accent: gunwale cap, window and door frames
M['glass'] = mat_plain('Lantern Glass', lin('#f2c27a'), 0.08, alpha=0.5)
M['flame'] = mat_plain('Lantern Flame', (1.0, 0.75, 0.35), 0.5, emit=(1.0, 0.62, 0.22), es=6.0)
M['wax'] = mat_plain('Candle Wax', lin('#efe2c4'), 0.6)
M['window'] = mat_plain('Cabin Window', lin('#9fc4c4'), 0.04, alpha=0.35)   # the game makes it see-through
M['dark'] = mat_plain('Soot Black', (0.045, 0.043, 0.040), 0.85)
M['cloth'] = mat_plain('Wool Cloth', (0.36, 0.16, 0.11), 0.95)
M['linen'] = mat_plain('Linen', (0.72, 0.66, 0.54), 0.92)
M['water'] = mat_plain('Bottle Glass', (0.22, 0.30, 0.22), 0.15)

# ---------------------------------------------------------------- mesh helpers
COLL = bpy.data.collections.new('Airship')
scene.collection.children.link(COLL)
COLLS = {}
def coll(name):
    if name not in COLLS:
        c = bpy.data.collections.new(name); COLL.children.link(c); COLLS[name] = c
    return COLLS[name]

def new_obj(name, verts, faces, mat=None, smooth=True, uvs=None, c=None, parent=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.validate(verbose=False)
    me.update()
    if uvs:
        uvl = me.uv_layers.new(name='UVMap')
        for poly, quv in zip(me.polygons, uvs):
            for li, uv in zip(poly.loop_indices, quv):
                uvl.data[li].uv = uv
    ob = bpy.data.objects.new(name, me)
    (c or COLL).objects.link(ob)
    if mat:
        me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = smooth
    if parent:
        ob.parent = parent
        ob.matrix_parent_inverse = parent.matrix_basis.inverted()
    return ob

def loft(rings, closed=True, u_scale=1.0, v_scale=1.0, cap0=False, cap1=False):
    n = len(rings[0]); m = len(rings)
    verts = [p for r in rings for p in r]
    faces = []; uvs = []
    vlen = [0.0]
    for i in range(1, m):
        vlen.append(vlen[-1] + (V(rings[i][0]) - V(rings[i - 1][0])).length)
    total = vlen[-1] or 1.0
    for i in range(m - 1):
        for j in range(n if closed else n - 1):
            j2 = (j + 1) % n
            a = i * n + j; b = i * n + j2; cc = (i + 1) * n + j2; d = (i + 1) * n + j
            faces.append((a, b, cc, d))
            u0 = j / n; u1 = (j + 1) / n
            v0 = vlen[i] / total; v1 = vlen[i + 1] / total
            uvs.append([(u0 * u_scale, v0 * v_scale), (u1 * u_scale, v0 * v_scale),
                        (u1 * u_scale, v1 * v_scale), (u0 * u_scale, v1 * v_scale)])
    if cap0:
        faces.append(tuple(range(n - 1, -1, -1)))
        uvs.append([(0.5, 0.5)] * n)
    if cap1:
        base = (m - 1) * n
        faces.append(tuple(base + k for k in range(n)))
        uvs.append([(0.5, 0.5)] * n)
    return verts, faces, uvs

def tube_mesh(pts, radius, sides=6, caps=True):
    pts = [V(p) for p in pts]
    if len(pts) < 2:
        return [], [], []
    tangents = []
    for i in range(len(pts)):
        if i == 0: t = pts[1] - pts[0]
        elif i == len(pts) - 1: t = pts[-1] - pts[-2]
        else: t = pts[i + 1] - pts[i - 1]
        tangents.append(t.normalized())
    up = V((0, 0, 1))
    if abs(tangents[0].dot(up)) > 0.95:
        up = V((0, 1, 0))
    n1 = tangents[0].cross(up).normalized()
    frames = []
    for i, t in enumerate(tangents):
        if i:
            prev = frames[-1]
            n1 = (prev - t * prev.dot(t))
            if n1.length < 1e-5:
                n1 = t.cross(V((0, 1, 0)))
            n1.normalize()
        n2 = t.cross(n1).normalized()
        frames.append(n1)
        frames[-1] = n1
    rings = []
    for i, p in enumerate(pts):
        t = tangents[i]
        n1 = frames[i]
        n2 = t.cross(n1).normalized()
        ring = []
        for k in range(sides):
            a = k / sides * TAU
            ring.append(p + n1 * (math.cos(a) * radius) + n2 * (math.sin(a) * radius))
        rings.append(ring)
    verts, faces, uvs = loft(rings, closed=True, u_scale=1.0, v_scale=max(1.0, len(pts) / 6))
    if caps:
        n = sides
        faces.append(tuple(range(n - 1, -1, -1))); uvs.append([(0.5, 0.5)] * n)
        base = (len(pts) - 1) * n
        faces.append(tuple(base + k for k in range(n))); uvs.append([(0.5, 0.5)] * n)
    return verts, faces, uvs

def add_tube(name, pts, radius, mat, c=None, sides=6, parent=None, sag=0.0):
    if sag:
        p0, p1 = V(pts[0]), V(pts[-1])
        pts = [p0.lerp(p1, i / 10) - V((0, 0, sag * math.sin(math.pi * i / 10))) for i in range(11)]
    verts, faces, uvs = tube_mesh(pts, radius, sides)
    return new_obj(name, verts, faces, mat, True, uvs, c, parent)

def box(name, center, size, mat, bevel=0.0, c=None, parent=None, rot=None, smooth=False):
    cx, cy, cz = center; sx, sy, sz = size
    hx, hy, hz = sx / 2, sy / 2, sz / 2
    pts = [(-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
           (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)]
    if rot:
        R = Euler(rot).to_matrix()
        pts = [R @ V(p) for p in pts]
    pts = [(p[0] + cx, p[1] + cy, p[2] + cz) for p in pts]
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    uvs = [[(0, 0), (0, 1), (1, 1), (1, 0)] for _ in faces]
    ob = new_obj(name, pts, faces, mat, smooth, uvs, c, parent)
    if bevel > 0:
        bm = bmesh.new(); bm.from_mesh(ob.data)
        bmesh.ops.bevel(bm, geom=list(bm.verts) + list(bm.edges), offset=bevel, segments=1,
                        affect='EDGES', clamp_overlap=True)
        bm.to_mesh(ob.data); bm.free(); ob.data.update()
    return ob

def cyl(name, center, radius, depth, mat, axis='Z', segs=16, c=None, parent=None, smooth=True, r2=None):
    r2 = radius if r2 is None else r2
    if axis == 'X':
        p0 = V(center) - V((depth / 2, 0, 0)); p1 = V(center) + V((depth / 2, 0, 0))
    elif axis == 'Y':
        p0 = V(center) - V((0, depth / 2, 0)); p1 = V(center) + V((0, depth / 2, 0))
    else:
        p0 = V(center) - V((0, 0, depth / 2)); p1 = V(center) + V((0, 0, depth / 2))
    rings = []
    for p, r in ((p0, radius), (p1, r2)):
        ring = []
        for k in range(segs):
            a = k / segs * TAU
            if axis == 'X': ring.append(p + V((0, math.cos(a) * r, math.sin(a) * r)))
            elif axis == 'Y': ring.append(p + V((math.cos(a) * r, 0, math.sin(a) * r)))
            else: ring.append(p + V((math.cos(a) * r, math.sin(a) * r, 0)))
        rings.append(ring)
    verts, faces, uvs = loft(rings, True, 2, 2, True, True)
    return new_obj(name, verts, faces, mat, smooth, uvs, c, parent)

def sphere(name, center, radius, mat, c=None, parent=None, segs=16, rings=8, scale=(1, 1, 1)):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius)
    for v in bm.verts:
        v.co.x = v.co.x * scale[0] + center[0]
        v.co.y = v.co.y * scale[1] + center[1]
        v.co.z = v.co.z * scale[2] + center[2]
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); (c or COLL).objects.link(ob)
    if mat: me.materials.append(mat)
    for p in me.polygons: p.use_smooth = True
    if parent:
        ob.parent = parent
        ob.matrix_parent_inverse = parent.matrix_basis.inverted()
    return ob

def join(objs, name):
    objs = [o for o in objs if o]
    if not objs: return None
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name; ob.data.name = name + '_mesh'
    return ob

def box_uv(ob, scale=0.4):
    me = ob.data
    if not me.uv_layers: me.uv_layers.new(name='UVMap')
    uvl = me.uv_layers[0]
    for poly in me.polygons:
        n = poly.normal
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            if abs(n.x) >= abs(n.y) and abs(n.x) >= abs(n.z): uv = (co.y * scale, co.z * scale)
            elif abs(n.y) >= abs(n.z): uv = (co.x * scale, co.z * scale)
            else: uv = (co.x * scale, co.y * scale)
            uvl.data[li].uv = uv

def panel(name, pts, offset_dir, thickness, mat, c=None, parent=None, smooth=True):
    pts = [V(p) for p in pts]
    n = len(pts)
    off = V(offset_dir).normalized() * (thickness / 2)
    front = [p + off for p in pts]; back = [p - off for p in pts]
    cf = sum(front, V()) / n; cb = sum(back, V()) / n
    verts = front + back + [cf, cb]
    faces = []; uvs = []
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, n * 2)); uvs.append([(0, 0), (1, 0), (0.5, 0.5)])
        faces.append((n + j, n + i, n * 2 + 1)); uvs.append([(0, 0), (1, 0), (0.5, 0.5)])
        faces.append((i, n + i, n + j, j)); uvs.append([(0, 0), (0, 1), (1, 1), (1, 0)])
    return new_obj(name, verts, faces, mat, smooth, uvs, c, parent)

def taper_x(name, x0, x1, r0, r1, mat, z=0.0, y=0.0, segs=14, c=None, parent=None):
    rings = []
    steps = 4
    for i in range(steps + 1):
        u = i / steps
        x = x0 + (x1 - x0) * u
        r = r0 + (r1 - r0) * u
        ring = [V((x, y + math.cos(k / segs * TAU) * r, z + math.sin(k / segs * TAU) * r)) for k in range(segs)]
        rings.append(ring)
    verts, faces, uvs = loft(rings, True, 2, 2, True, True)
    return new_obj(name, verts, faces, mat, True, uvs, c, parent)

# ---------------------------------------------------------------- envelope
L_ENV, R_ENV, Z_ENV = 27.0, 4.16, 17.40
BANDS = [0.125, 0.295, 0.470, 0.645, 0.805]
PROFILE = [(0.000, 0.050), (0.020, 0.190), (0.050, 0.370), (0.090, 0.550), (0.140, 0.715),
           (0.200, 0.830), (0.280, 0.925), (0.380, 0.982), (0.480, 1.000), (0.580, 0.992),
           (0.670, 0.958), (0.750, 0.900), (0.820, 0.812), (0.870, 0.700), (0.905, 0.575),
           (0.940, 0.420), (0.968, 0.262), (0.988, 0.130), (1.000, 0.018)]

def _cr_samples(pts, per=20):
    P = [pts[0]] + list(pts) + [pts[-1]]
    out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = [np.array(P[j], float) for j in (i - 1, i, i + 1, i + 2)]
        for k in range(per):
            t = k / per
            out.append(0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                              + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t))
    out.append(np.array(pts[-1], float))
    return np.array(out)

_CR = _cr_samples(PROFILE)
def prof(t):
    return float(np.interp(t, _CR[:, 0], _CR[:, 1]))

def env_r(t, a=0.0):
    r = R_ENV * prof(t)
    # the canvas pillows between the straps and is pinched under them
    if 'BANDS' in globals() and t < 0.9:
        d = min(abs(t - b) for b in BANDS) * L_ENV
        r *= 1 - 0.016 * math.exp(-(d / 0.75) ** 2)
    r *= 1.0 + 0.0045 * math.cos(9 * a) * math.sin(math.pi * max(0.0, min(1.0, t))) ** 0.5
    return r

def env_p(t, a):
    r = env_r(t, a)
    return V((-L_ENV / 2 + L_ENV * t, r * math.sin(a), Z_ENV + r * math.cos(a) * 0.995))

def env_n(t, a):
    # outward normal of the body of revolution
    return V((0, math.sin(a), math.cos(a) * 0.995)).normalized()

print('BUILDING ENVELOPE')
NT, NA = 84, 96
rings = []
for i in range(NT + 1):
    t = 0.004 + (0.992 - 0.004) * i / NT
    rings.append([env_p(t, k / NA * TAU) for k in range(NA)])
verts, faces, uvs = loft(rings, True, 4.0, 9.0)
envelope = new_obj('Envelope', verts, faces, M['canvas'], True, uvs, coll('Envelope'))
subsurf = envelope.modifiers.new('subsurf', 'SUBSURF'); subsurf.levels = 1; subsurf.render_levels = 1
bpy.context.view_layer.objects.active = envelope
bpy.ops.object.modifier_apply(modifier=subsurf.name)

# riveted iron bands
BANDS = [0.125, 0.295, 0.470, 0.645, 0.805]
band_objs = []; rivet_pos = []
for bi, t in enumerate(BANDS):
    hw, h = 0.30, 0.095
    x = -L_ENV / 2 + L_ENV * t
    br = []
    for k in range(80):
        a = k / 80 * TAU
        r = env_r(t, a) + 0.006
        y = r * math.sin(a); z = Z_ENV + r * math.cos(a) * 0.995
        rad = V((0, math.sin(a), math.cos(a) * 0.995)).normalized()
        p_in = V((x - hw, y, z)); p_out = p_in + rad * h
        br.append([p_in, p_out, V((x + hw, y, z)) + rad * h, V((x + hw, y, z))])
    bv, bf, buv = loft(br, True, 6, 1)
    band_objs.append(new_obj(f'Envelope_Band_{bi+1:02d}', bv, bf, M['iron_dark'], True, buv, coll('Envelope')))
    arc = TAU * env_r(t)
    count = max(18, int(arc / 0.62))
    for k in range(count):
        a = k / count * TAU + (bi % 2) * 0.03
        r = env_r(t, a) + h + 0.004
        for dxr in (-hw + 0.07, hw - 0.07):
            rivet_pos.append(V((x + dxr, r * math.sin(a), Z_ENV + r * math.cos(a) * 0.995)))
bands = join(band_objs, 'Envelope_Bands')

bm = bmesh.new()
for p in rivet_pos:
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.036, matrix=Matrix.Translation(p))
me = bpy.data.meshes.new('Envelope_Rivets'); bm.to_mesh(me); bm.free()
rivets = bpy.data.objects.new('Envelope_Rivets', me); coll('Envelope').objects.link(rivets)
me.materials.append(M['brass'])
for p in me.polygons: p.use_smooth = True
box_uv(rivets, 6.0)

# longitudinal seams between canvas panels
seam_objs = []
for si in range(10):
    a0 = si / 10 * TAU + 0.16
    srings = []
    for i in range(30):
        t = 0.035 + (0.90 - 0.035) * i / 29
        r = env_r(t, a0)
        da = 0.055 / max(r, 0.2)
        p1 = env_p(t, a0 - da); p2 = env_p(t, a0 + da)
        n = env_n(t, a0)
        srings.append([p1 + n * 0.012, p2 + n * 0.012])
    sv, sf, suv = loft(srings, False, 1, 1)
    seam_objs.append(new_obj(f'Envelope_Seam_{si}', sv, sf, M['canvas'], True, suv, coll('Envelope')))
seams = join(seam_objs, 'Envelope_Seams')

# nose cap: dark iron, riveted
nose_rings = []
for i in range(22):
    t = 0.885 + (0.999 - 0.885) * i / 21
    nose_rings.append([env_p(t, k / NA * TAU) + env_n(t, k / NA * TAU) * 0.018 for k in range(NA)])
nv, nf, nuv = loft(nose_rings, True, 3, 3, False, True)
nose = new_obj('Nose_Cap', nv, nf, M['iron_dark'], True, nuv, coll('Envelope'))
nose_rivets = []
for t in (0.892, 0.918, 0.945, 0.968, 0.986):
    x = -L_ENV / 2 + L_ENV * t
    count = max(10, int(TAU * env_r(t) / 0.5))
    for k in range(count):
        a = k / count * TAU
        r = env_r(t, a) + 0.022
        nose_rivets.append(V((x, r * math.sin(a), Z_ENV + r * math.cos(a) * 0.995)))
bm = bmesh.new()
for p in nose_rivets:
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.028, matrix=Matrix.Translation(p))
me = bpy.data.meshes.new('Nose_Rivets'); bm.to_mesh(me); bm.free()
nr = bpy.data.objects.new('Nose_Rivets', me); coll('Envelope').objects.link(nr)
me.materials.append(M['brass'])
box_uv(nr, 6.0)

# plate seams on the nose cone (longitudinal straps between the riveted plates)
seam_parts = []
for k in range(12):
    a = k / 12 * TAU
    pts = [env_p(t, a) + env_n(t, a) * 0.03 for t in [0.888 + (0.995 - 0.888) * i / 11 for i in range(12)]]
    seam_parts.append(add_tube(f'Nose_Plate_Seam_{k}', pts, 0.03, M['iron'], coll('Envelope'), sides=5))
for t in (0.887,):
    ring = []
    x = -L_ENV / 2 + L_ENV * t
    for k in range(80):
        a = k / 80 * TAU
        r = env_r(t, a) + 0.02
        rad = V((0, math.sin(a), math.cos(a) * 0.995)).normalized()
        y = r * math.sin(a); z = Z_ENV + r * math.cos(a) * 0.995
        p_in = V((x - 0.16, y, z)); ring.append([p_in, p_in + rad * 0.09, V((x + 0.16, y, z)) + rad * 0.09, V((x + 0.16, y, z))])
    cv_, cf_, cuv_ = loft(ring, True, 6, 1)
    new_obj('Nose_Collar', cv_, cf_, M['iron_dark'], True, cuv_, coll('Envelope'))

# nose spike and collars
spike = taper_x('Nose_Spike', 13.30, 16.35, 0.115, 0.016, M['iron'], z=Z_ENV, segs=12, c=coll('Envelope'))
cyl('Spike_Collar_A', (13.62, 0, Z_ENV), 0.165, 0.13, M['brass'], 'X', 14, coll('Envelope'))
cyl('Spike_Collar_B', (15.55, 0, Z_ENV), 0.085, 0.10, M['brass'], 'X', 12, coll('Envelope'))
taper_x('Spike_Tip', 16.30, 16.72, 0.030, 0.004, M['brass'], z=Z_ENV, segs=10, c=coll('Envelope'))

# ---------------------------------------------------------------- tail fins
print('BUILDING TAIL')
fin_objs = []
def fin_panel(name, pts, thickness, axis, mat):
    return panel(name, pts, axis, thickness, mat, coll('Details'))

# vertical fin, swept
V_FIN = [(-10.10, 0, Z_ENV + 3.40), (-12.05, 0, Z_ENV + 7.30), (-13.80, 0, Z_ENV + 7.55),
         (-13.42, 0, Z_ENV - 4.40), (-11.80, 0, Z_ENV - 4.10), (-10.62, 0, Z_ENV - 3.10)]
fin_panel('Tail_Fin_Canvas', V_FIN, 0.035, (0, 1, 0), M['sail'])
fin_frame_pts = [V(p) for p in V_FIN]
for i in range(4):
    add_tube(f'Tail_Fin_Edge_{i}', [fin_frame_pts[i], fin_frame_pts[(i + 1) % 4]], 0.045,
             M['iron'], coll('Details'), sides=8)
for u in (0.30, 0.62):
    a = fin_frame_pts[0].lerp(fin_frame_pts[5], u)
    b = fin_frame_pts[1].lerp(fin_frame_pts[4], u)
    for sy in (-1, 1):
        add_tube(f'Tail_Fin_Rib_{u}_{sy}', [a + V((0, sy * 0.035, 0)), b + V((0, sy * 0.035, 0))],
                 0.026, M['iron'], coll('Details'), sides=6)
for k, (z0, z1) in enumerate(((Z_ENV + 3.6, Z_ENV + 4.4), (Z_ENV + 5.4, Z_ENV + 6.2), (Z_ENV - 3.3, Z_ENV - 3.9))):
    zc = (z0 + z1) / 2
    xl = -10.10 - (zc - Z_ENV - 3.4) * 0.5 if zc > Z_ENV else -10.62 - (Z_ENV - 3.1 - zc) * 1.0
    box(f'Fin_Bracket_{k}', (xl - 0.55, 0, zc), (1.4, 0.16, z1 - z0), M['iron_dark'], 0.02, coll('Details'))
# horizontal stabilisers
for side, sy in (('Port', 1), ('Starboard', -1)):
    H = [(-10.45, sy * 1.05, Z_ENV), (-13.42, sy * 1.05, Z_ENV),
         (-13.42, sy * 5.25, Z_ENV + 0.28), (-10.85, sy * 4.75, Z_ENV + 0.28)]
    fin_panel(f'Tail_Fin_H_{side}', H, 0.03, (0, 0, 1), M['sail'])
    for i in range(4):
        add_tube(f'Tail_Fin_H_{side}_Edge_{i}', [H[i], H[(i + 1) % 4]], 0.036,
                 M['iron'], coll('Details'), sides=8)
    add_tube(f'Tail_Fin_H_{side}_Rib', [V(H[0]).lerp(V(H[1]), 0.5), V(H[3]).lerp(V(H[2]), 0.5)],
             0.028, M['iron'], coll('Details'), sides=8)
# root fairings where fins meet the envelope
box('Fin_Root_V', (-10.7, 0, Z_ENV + 2.9), (1.5, 0.30, 1.1), M['iron_dark'], 0.03, coll('Details'))
box('Fin_Root_P', (-10.7, 1.9, Z_ENV), (1.3, 1.4, 0.22), M['iron_dark'], 0.03, coll('Details'))
box('Fin_Root_S', (-10.7, -1.9, Z_ENV), (1.3, 1.4, 0.22), M['iron_dark'], 0.03, coll('Details'))

# ---------------------------------------------------------------- engine
print('BUILDING ENGINE')
EC = V((-14.55, 0, Z_ENV))
cyl('Engine_Housing', EC, 1.46, 2.05, M['iron'], 'X', 24, coll('Details'))
for i, x in enumerate((-13.62, -14.18, -14.78, -15.38)):
    cyl(f'Engine_Ring_{i+1}', (x, 0, Z_ENV), 1.53, 0.10, M['brass'], 'X', 24, coll('Details'))
taper_x('Engine_Tail', -15.58, -16.35, 1.46, 0.78, M['iron_dark'], z=Z_ENV, segs=20, c=coll('Details'))
cyl('Engine_Tail_Cap', (-16.36, 0, Z_ENV), 0.78, 0.06, M['brass'], 'X', 20, coll('Details'))
# exhaust stacks
for sy in (-1, 1):
    pts = [(-14.9, sy * 0.85, Z_ENV + 1.15), (-14.75, sy * 1.0, Z_ENV + 1.85),
           (-14.55, sy * 1.12, Z_ENV + 2.55), (-14.35, sy * 1.18, Z_ENV + 2.95)]
    add_tube(f'Exhaust_Stack_{sy}', pts, 0.115, M['iron'], coll('Details'), sides=8)
    cyl(f'Exhaust_Mouth_{sy}', (-14.35, sy * 1.18, Z_ENV + 2.97), 0.155, 0.16, M['dark'], 'Z', 12, coll('Details'), r2=0.125)
# steam dome
sphere('Steam_Dome', (-14.55, 0, Z_ENV + 1.38), 0.42, M['brass'], coll('Details'), segs=18, rings=8, scale=(1, 1, 0.8))
cyl('Steam_Dome_Cap', (-14.55, 0, Z_ENV + 1.70), 0.16, 0.12, M['brass'], 'Z', 10, coll('Details'))
# feed pipes
for sy in (-1, 1):
    add_tube(f'Feed_Pipe_{sy}', [(-13.5, sy * 1.3, Z_ENV + 0.55), (-12.6, sy * 1.2, Z_ENV + 0.95),
                                 (-12.2, sy * 0.9, Z_ENV + 1.55)], 0.07, M['brass'], coll('Details'), sides=6)

# propeller: origin at the hub so the game can spin it
PROP_PIV = V((-17.72, 0, Z_ENV))
prop_pivot = None
cyl('Prop_Shaft', (-16.95, 0, Z_ENV), 0.115, 1.5, M['iron'], 'X', 12, coll('Details'))
hub = cyl('Prop_Hub', (-17.72, 0, Z_ENV), 0.34, 0.55, M['brass'], 'X', 16, coll('Details'))
cone_rings = []
for i in range(6):
    u = i / 5
    x = -17.98 - 0.42 * u
    r = 0.34 * (1 - u) + 0.01
    cone_rings.append([V((x, math.cos(k / 14 * TAU) * r, Z_ENV + math.sin(k / 14 * TAU) * r)) for k in range(14)])
pv, pf, puv = loft(cone_rings, True, 2, 2, True, True)
prop_cone = new_obj('Prop_Cone', pv, pf, M['brass'], True, puv, coll('Details'))

blade_objs = []
for bi in range(4):
    ang = bi / 4 * TAU
    sections = []
    for u in (0.28, 0.75, 1.25, 1.75, 2.15, 2.45):
        chord = 0.26 + 0.30 * math.sin(math.pi * min(1.0, (u - 0.2) / 2.3))
        twist = 0.38 * (1 - u / 2.6)
        th = 0.055 * (1 - u / 3.0)
        ring = []
        for sx, sz in ((-1, 1), (1, 1), (1, -1), (-1, -1)):
            yy = u; zz = sz * chord / 2; xx = sx * th / 2
            # twist about the blade's long (Y) axis
            xr = xx * math.cos(twist) - zz * math.sin(twist)
            zr = xx * math.sin(twist) + zz * math.cos(twist)
            # rotate whole blade about X
            y2 = yy * math.cos(ang) - zr * math.sin(ang)
            z2 = yy * math.sin(ang) + zr * math.cos(ang)
            ring.append(V((-17.72 + xr, y2, Z_ENV + z2)))
        sections.append(ring)
    bv, bf, buv = loft(sections, True, 1, 1, True, True)
    blade_objs.append(new_obj(f'Prop_Blade_{bi+1}', bv, bf, M['cabin'], True, buv, coll('Details')))
# hub, nose cone and blades are one part whose origin sits on the shaft axis, so it spins in place
propeller = join(blade_objs + [prop_cone, hub], 'Propeller')
propeller.data.transform(Matrix.Translation(-PROP_PIV)); propeller.location = PROP_PIV

# ---------------------------------------------------------------- gondola hull
print('BUILDING GONDOLA')
HULL_X0, HULL_X1 = -6.8, 7.8
DECK_Z = 8.85
W_CTRL = [(0.00, 0.62), (0.04, 0.88), (0.10, 1.12), (0.18, 1.38), (0.28, 1.63), (0.40, 1.81),
          (0.52, 1.90), (0.62, 1.90), (0.72, 1.82), (0.80, 1.66), (0.87, 1.42), (0.92, 1.14),
          (0.96, 0.78), (0.99, 0.34), (1.00, 0.02)]
D_CTRL = [(0.00, 1.85), (0.08, 2.25), (0.20, 2.60), (0.40, 2.85), (0.60, 2.85), (0.80, 2.55),
          (0.90, 2.10), (0.97, 1.40), (1.00, 0.30)]
_CRW = _cr_samples(W_CTRL); _CRD = _cr_samples(D_CTRL)
def hull_w(u): return float(np.interp(u, _CRW[:, 0], _CRW[:, 1]))
def hull_d(u): return float(np.interp(u, _CRD[:, 0], _CRD[:, 1]))
def hull_x(u): return HULL_X0 + (HULL_X1 - HULL_X0) * u

HP = [(1.000, 0.000), (1.000, -0.130), (0.968, -0.320), (0.902, -0.540), (0.795, -0.740),
      (0.630, -0.890), (0.430, -0.975), (0.210, -1.010), (0.000, -1.020), (-0.210, -1.010),
      (-0.430, -0.975), (-0.630, -0.890), (-0.795, -0.740), (-0.902, -0.540), (-0.968, -0.320),
      (-1.000, -0.130), (-1.000, 0.000)]

def sheer(u):
    # a ship's sheer: the gunwale rises toward the bow and the stern
    return 1.45 * ((u - 0.58) / 0.42) ** 2 * (u > 0.58) + 0.95 * ((0.32 - u) / 0.32) ** 2 * (u < 0.32)

def hull_yz(u, py, pz):
    return (hull_w(u) * py, DECK_Z + hull_d(u) * pz + sheer(u) * max(0.0, 1.0 + pz / 1.02) ** 2)

hull_rings = []
NU = 46
for i in range(NU + 1):
    u = i / NU
    ring = []
    for py, pz in HP:
        y, z = hull_yz(u, py, pz)
        ring.append(V((hull_x(u), y, z)))
    hull_rings.append(ring)
hv, hf, huv = loft(hull_rings, False, 2.0, 1.0)
# swap UVs so the grain runs bow-to-stern
uvl = None
hull = new_obj('Hull', hv, hf, M['hull'], True, huv, coll('Gondola'))
uvl = hull.data.uv_layers[0]
for d in uvl.data:
    d.uv = (d.uv[1] * 7.0, d.uv[0] * 2.2)
sub = hull.modifiers.new('sub', 'SUBSURF'); sub.levels = 1; sub.render_levels = 1
bpy.context.view_layer.objects.active = hull
bpy.ops.object.modifier_apply(modifier=sub.name)

# transom
transom_pts = [V((HULL_X0 - 0.02, hull_yz(0, py, pz)[0], hull_yz(0, py, pz)[1])) for py, pz in HP]
transom_pts.append(V((HULL_X0 - 0.02, hull_yz(0, 1, 0)[0], DECK_Z)))
transom_pts.append(V((HULL_X0 - 0.02, hull_yz(0, -1, 0)[0], DECK_Z)))
panel('Transom', transom_pts, (1, 0, 0), 0.07, M['hull'], coll('Gondola'))

# keel and strakes
keel_pts = []
for i in range(30):
    u = 0.02 + 0.96 * i / 29
    y, z = hull_yz(u, 0.0, -1.02)
    keel_pts.append(V((hull_x(u), y, z - 0.02)))
add_tube('Keel', keel_pts, 0.075, M['timber'], coll('Gondola'), sides=6)

def hull_edge_pt(u, f):
    # f: 0 at gunwale, 1 at keel
    tgt = -f * 1.02
    for i in range(len(HP) - 1):
        z0, z1 = HP[i][1], HP[i + 1][1]
        if z1 <= tgt <= z0 and abs(HP[i][0]) < 1.01:
            k = (tgt - z0) / (z1 - z0) if abs(z1 - z0) > 1e-6 else 0.0
            py = HP[i][0] + (HP[i + 1][0] - HP[i][0]) * k
            y, z = hull_yz(u, py, tgt)
            return V((hull_x(u), y, z))
    y, z = hull_yz(u, 0, -1.02)
    return V((hull_x(u), y, z))

for f in (0.16, 0.34, 0.52, 0.70):
    for sy in (-1, 1):
        pts = []
        for i in range(26):
            u = 0.03 + 0.94 * i / 25
            p = hull_edge_pt(u, f)
            pts.append(V((p.x, p.y * sy * 1.005, p.z)))
        add_tube(f'Strake_{f}_{sy}', pts, 0.032, M['timber'], coll('Gondola'), sides=5)

# gunwale cap and rub rail
for sy in (-1, 1):
    pts = []
    for i in range(40):
        u = 0.01 + 0.98 * i / 39
        y, z = hull_yz(u, sy * 1.0, 0.0)
        pts.append(V((hull_x(u), y, z)))
    add_tube(f'Gunwale_{sy}', pts, 0.095, M['trim'], coll('Gondola'), sides=8)
    pts2 = []
    for i in range(30):
        u = 0.05 + 0.90 * i / 29
        p = hull_edge_pt(u, 0.10)
        pts2.append(V((p.x, p.y * sy * 1.012, p.z)))
    add_tube(f'Rub_Rail_{sy}', pts2, 0.055, M['iron_dark'], coll('Gondola'), sides=6)

# deck surface
deck_rings = []
for i in range(42):
    u = 0.012 + 0.976 * i / 41
    w = hull_w(u) - 0.10
    ring = []
    for k in range(11):
        y = -w + 2 * w * k / 10
        ring.append(V((hull_x(u), y, DECK_Z)))
    deck_rings.append(ring)
dv, df, duv = loft(deck_rings, False, 1, 1)
deck = new_obj('Deck', dv, df, M['deck'], False, duv, coll('Gondola'))
for poly in deck.data.polygons:
    for li in poly.loop_indices:
        co = deck.data.vertices[deck.data.loops[li].vertex_index].co
        deck.data.uv_layers[0].data[li].uv = (co.x * 0.22, co.y * 0.55)

# deck beams
# ---------------------------------------------------------------- the hold (lower deck)
# A hatch in the foredeck, a steep ship's stair down, and a hold under the deck from the cabin to the bow.
HX0, HX1, HY = 1.5, 3.7, 0.5             # hatch opening (x fore-aft, y half width)
LOW_Z = DECK_Z - 2.15                     # hold floor
HOLD_X0, HOLD_X1 = -4.6, 5.2
def hull_half_at(u, z):
    """half width of the hull's inside at height z for station u (walk the section profile from the gunwale down)"""
    prev = None
    for py, pz in HP[:9]:
        y, zz = hull_yz(u, py, pz)
        if prev and (prev[1] - z) * (zz - z) <= 0:
            t = (z - prev[1]) / ((zz - prev[1]) or 1e-6); return prev[0] + (y - prev[0]) * t
        prev = (y, zz)
    return 0.0
def hold_w(x, z=LOW_Z): return max(0.0, hull_half_at((x - HULL_X0) / (HULL_X1 - HULL_X0), z) - 0.06)

# cut the hatch out of the deck
bm = bmesh.new(); bm.from_mesh(deck.data)
for co, no in (((HX0, 0, 0), (1, 0, 0)), ((HX1, 0, 0), (1, 0, 0)), ((0, -HY, 0), (0, 1, 0)), ((0, HY, 0), (0, 1, 0))):
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no)
dead = [f for f in bm.faces if HX0 < f.calc_center_median().x < HX1 and abs(f.calc_center_median().y) < HY]
bmesh.ops.delete(bm, geom=dead, context='FACES')
bm.to_mesh(deck.data); bm.free()
uvl = deck.data.uv_layers[0]
for poly in deck.data.polygons:
    for li in poly.loop_indices:
        co = deck.data.vertices[deck.data.loops[li].vertex_index].co
        uvl.data[li].uv = (co.x * 0.22, co.y * 0.55)

# deck beams (the one over the hatch is cut in two, with trimmers either side of the opening)
for bx in (-5.6, -3.6, -1.4, 0.8, 3.0, 5.2, 6.8):
    w = hull_w((bx - HULL_X0) / (HULL_X1 - HULL_X0)) - 0.05
    if HX0 < bx < HX1:
        for sy in (-1, 1):
            box(f'Deck_Beam_{bx}_{sy}', (bx, sy * (HY + w) / 2, DECK_Z - 0.045), (0.14, w - HY, 0.10), M['timber'], 0.01, coll('Gondola'))
    else:
        box(f'Deck_Beam_{bx}', (bx, 0, DECK_Z - 0.045), (0.14, 2 * w, 0.10), M['timber'], 0.01, coll('Gondola'))
for sy in (-1, 1):
    box(f'Hatch_Trimmer_{sy}', ((HX0 + HX1) / 2, sy * (HY + 0.06), DECK_Z - 0.05), (HX1 - HX0 + 0.3, 0.12, 0.1), M['timber'], 0.01, coll('Gondola'))
# coaming: a raised frame on the fore and side edges (the aft edge is the way in), and handrails down each side
box('Hatch_Coaming_F', (HX1 + 0.05, 0, DECK_Z + 0.08), (0.1, 2 * HY + 0.2, 0.16), M['frame'], 0.012, coll('Gondola'))
for sy in (-1, 1):
    box(f'Hatch_Coaming_{sy}', ((HX0 + HX1) / 2, sy * (HY + 0.05), DECK_Z + 0.08), (HX1 - HX0 + 0.1, 0.1, 0.16), M['frame'], 0.012, coll('Gondola'))
    for xp in (HX0 + 0.05, (HX0 + HX1) / 2, HX1):
        cyl(f'Hatch_RailPost_{sy}_{xp:.2f}', (xp, sy * (HY + 0.05), DECK_Z + 0.55), 0.03, 0.8, M['timber'], 'Z', 8, coll('Gondola'))
    add_tube(f'Hatch_Rail_{sy}', [V((HX0 + 0.05, sy * (HY + 0.05), DECK_Z + 0.95)), V((HX1, sy * (HY + 0.05), DECK_Z + 0.95))], 0.035, M['timber'], coll('Gondola'), sides=6)
add_tube('Hatch_Rail_F', [V((HX1, -(HY + 0.05), DECK_Z + 0.95)), V((HX1, HY + 0.05, DECK_Z + 0.95))], 0.035, M['timber'], coll('Gondola'), sides=6)
# the hatch cover, lifted off and leaning against the fore rail
box('Hatch_Cover', (HX1 + 0.75, 0.15, DECK_Z + 0.035), (0.95, 2 * HY + 0.1, 0.06), M['doorwood'], 0.01, coll('Gondola'), rot=(0, 0, 0.12))
# the stair: two stringers and ten treads from the aft edge down toward the bow
ST_X0, ST_X1 = HX0 + 0.05, HX1 - 0.15
rise = DECK_Z - LOW_Z; run = ST_X1 - ST_X0; sl = math.hypot(rise, run); sa = math.atan2(rise, run)
for sy in (-1, 1):
    box(f'Stair_Stringer_{sy}', ((ST_X0 + ST_X1) / 2, sy * (HY - 0.06), (DECK_Z + LOW_Z) / 2 - 0.08), (sl, 0.06, 0.24), M['timber'], 0.01, coll('Gondola'), rot=(0, sa, 0))
for k in range(10):
    f = (k + 0.5) / 10
    box(f'Stair_Tread_{k}', (ST_X0 + run * f, 0, DECK_Z - rise * f - 0.03), (run / 10 + 0.06, 2 * HY - 0.14, 0.05), M['deck'], 0.008, coll('Gondola'))
# the hold floor: planks across the boat between the bulkheads, following the hull's curve
ring_x = np.linspace(HOLD_X0, HOLD_X1, 24)
frings = []
for x in ring_x:
    w = hold_w(x)
    frings.append([V((x, -w + 2 * w * k / 8, LOW_Z)) for k in range(9)])
fv, ff, fu = loft(frings, False, 1, 1)
floor = new_obj('Hold_Floor', fv, ff, M['deck'], False, fu, coll('Gondola'))
for poly in floor.data.polygons:
    for li in poly.loop_indices:
        co = floor.data.vertices[floor.data.loops[li].vertex_index].co
        floor.data.uv_layers[0].data[li].uv = (co.x * 0.22, co.y * 0.55)
# lining along the hull sides (so the inside reads as planking, not the hull's back faces)
for sy in (-1, 1):
    lr = []
    for x in ring_x:
        lr.append([V((x, sy * (hold_w(x, z) - 0.05), z)) for z in np.linspace(LOW_Z, DECK_Z - 0.12, 6)])
    lv, lf, lu = loft(lr, False, 1, 1)
    if sy < 0: lf = [tuple(reversed(f)) for f in lf]
    lob = new_obj(f'Hold_Lining_{sy}', lv, lf, M['cabin'], True, lu, coll('Gondola'))
    for poly in lob.data.polygons:
        for li in poly.loop_indices:
            co = lob.data.vertices[lob.data.loops[li].vertex_index].co
            lob.data.uv_layers[0].data[li].uv = (co.x * 0.4, co.z * 0.75)
    # ribs every metre and a half
    for xr in np.arange(HOLD_X0 + 0.6, HOLD_X1, 1.45):
        pts = [V((xr, sy * (hold_w(xr, z) - 0.11), z)) for z in np.linspace(LOW_Z, DECK_Z - 0.1, 6)]
        add_tube(f'Hold_Rib_{sy}_{xr:.2f}', pts, 0.06, M['timber'], coll('Gondola'), sides=6)
    # portholes: a brass ring and a disc of glass, inside and out
    for xp in (-3.2, -1.2, 0.8, 4.3):
        zp = LOW_Z + 1.35; wy = hull_half_at((xp - HULL_X0) / (HULL_X1 - HULL_X0), zp)
        cyl(f'Porthole_Ring_{sy}_{xp}', (xp, sy * (wy + 0.01), zp), 0.16, 0.05, M['brass'], 'Y', 20, coll('Gondola'))
        cyl(f'Porthole_Glass_{sy}_{xp}', (xp, sy * (wy + 0.012), zp), 0.125, 0.052, M['window'], 'Y', 20, coll('Gondola'))
        cyl(f'Porthole_RingIn_{sy}_{xp}', (xp, sy * (hold_w(xp, zp) - 0.03), zp), 0.15, 0.04, M['brass'], 'Y', 20, coll('Gondola'))
# bulkheads closing the hold fore and aft
for xb in (HOLD_X0, HOLD_X1):
    # a slab cut to the hull's section at this station (so no corner pokes out through the planking)
    zs = list(np.linspace(LOW_Z - 0.02, DECK_Z - 0.06, 10))
    outline = [V((0, hold_w(xb, z) + 0.02, z)) for z in zs] + [V((0, -hold_w(xb, z) - 0.02, z)) for z in reversed(zs)]
    bv, bf, bu = loft([[p + V((xb - 0.04, 0, 0)) for p in outline], [p + V((xb + 0.04, 0, 0)) for p in outline]], True, 1, 1, True, True)
    bk = new_obj(f'Hold_Bulkhead_{xb}', bv, bf, M['cabin'], False, bu, coll('Gondola'))
    for poly in bk.data.polygons:
        for li in poly.loop_indices:
            co = bk.data.vertices[bk.data.loops[li].vertex_index].co
            bk.data.uv_layers[0].data[li].uv = (co.y * 0.6, co.z * 0.9)
# posts holding up the deck
HOLD_POSTS = [(-2.6, 0.0), (0.4, 0.0)]
for (px, py) in HOLD_POSTS:
    box(f'Hold_Post_{px}', (px, py, (LOW_Z + DECK_Z) / 2), (0.16, 0.16, DECK_Z - LOW_Z), M['frame'], 0.015, coll('Gondola'))


# railing around the open foredeck, with a gate in the port rail where the dock's gangplank meets it
GATE_X0, GATE_X1 = 0.0, 1.4
LADGATE_X0, LADGATE_X1 = 2.6, 3.4   # the rope ladder comes up between two rail posts here
post_pos = []
for sy in (-1, 1):
    x = -1.15
    while x < 7.35:
        u = (x - HULL_X0) / (HULL_X1 - HULL_X0)
        w = hull_w(u) - 0.16
        if w > 0.12 and not (sy > 0 and GATE_X0 < x < GATE_X1):
            post_pos.append((x, sy * w))
        x += 0.92
rail_posts = []
for i, (x, y) in enumerate(post_pos):
    rail_posts.append(cyl(f'Rail_Post_{i}', (x, y, DECK_Z + 0.48), 0.038, 0.96, M['timber'], 'Z', 8, coll('Gondola')))
for sy in (-1, 1):
    for zz, rr in ((0.96, 0.045), (0.52, 0.034)):
        xs = [p[0] for p in post_pos if (p[1] > 0) == (sy > 0)]
        runs = [[x for x in xs if x < GATE_X0], [x for x in xs if GATE_X1 < x < LADGATE_X0], [x for x in xs if x > LADGATE_X1]] if sy > 0 else [xs]
        for ri, run in enumerate(runs):
            pts = []
            for x in run:
                u = (x - HULL_X0) / (HULL_X1 - HULL_X0)
                w = hull_w(u) - 0.16
                pts.append(V((x, sy * w, DECK_Z + zz)))
            if len(pts) > 1:
                add_tube(f'Rail_{zz}_{sy}_{ri}', pts, rr, M['timber'], coll('Gondola'), sides=6)
# bow rail across the point
bow_pts = []
for k in range(9):
    a = -1 + 2 * k / 8
    u = 0.965
    w = hull_w(u) - 0.16
    bow_pts.append(V((hull_x(u) - abs(a) * 0.5, a * w, DECK_Z + 0.96)))
add_tube('Rail_Bow', bow_pts, 0.045, M['timber'], coll('Gondola'), sides=6)

# ship's wheel on the foredeck: a pedestal, and the wheel itself facing aft toward the helmsman
# (axle fore-aft) with eight spokes that run out past the rim into turned hand grips
WHEEL_C = V((-0.02, 0.0, DECK_Z + 1.08))   # moved forward off the cabin: room to stand at the helm
box('Wheel_Pedestal', (0.20, 0, DECK_Z + 0.52), (0.20, 0.24, 1.04), M['timber'], 0.02, coll('Gondola'))
box('Wheel_Pedestal_Foot', (0.20, 0, DECK_Z + 0.05), (0.42, 0.44, 0.10), M['timber'], 0.02, coll('Gondola'))
box('Wheel_Pedestal_Cap', (0.20, 0, DECK_Z + 1.08), (0.26, 0.30, 0.16), M['timber'], 0.02, coll('Gondola'))
cyl('Wheel_Axle', (0.10, 0, WHEEL_C.z), 0.035, 0.22, M['iron'], 'X', 10, coll('Gondola'))
wparts = []
RIM_R = 0.40
ring_pts = []
for k in range(33):
    a = k / 32 * TAU
    ring_pts.append(V((WHEEL_C.x, WHEEL_C.y + math.cos(a) * RIM_R, WHEEL_C.z + math.sin(a) * RIM_R)))
wparts.append(add_tube('Wheel_Rim', ring_pts, 0.042, M['timber'], coll('Gondola'), sides=8))
ring2 = [V((WHEEL_C.x, WHEEL_C.y + math.cos(k / 32 * TAU) * 0.17, WHEEL_C.z + math.sin(k / 32 * TAU) * 0.17)) for k in range(33)]
wparts.append(add_tube('Wheel_Inner_Ring', ring2, 0.022, M['brass'], coll('Gondola'), sides=6))
def lathe(name, axis_dir, base, profile, mat, segs=10):
    # a turned part: profile = [(distance along axis, radius)], swept around the axis
    ax = V(axis_dir).normalized()
    t1 = ax.orthogonal().normalized(); t2 = ax.cross(t1)
    rings = []
    for d, r in profile:
        c = base + ax * d
        rings.append([c + (t1 * math.cos(k / segs * TAU) + t2 * math.sin(k / segs * TAU)) * r for k in range(segs)])
    vv, ff, uu = loft(rings, True, 1, 1, True, True)
    return new_obj(name, vv, ff, mat, True, uu, coll('Gondola'))
for k in range(8):
    a = k / 8 * TAU + TAU / 16
    d = V((0, math.cos(a), math.sin(a)))
    # spoke: hub to rim, thickening a little, then a turned grip beyond the rim
    wparts.append(lathe(f'Wheel_Spoke_{k}', d, WHEEL_C, [(0.06, 0.020), (0.10, 0.026), (RIM_R - 0.02, 0.022), (RIM_R + 0.03, 0.024)], M['timber']))
    wparts.append(lathe(f'Wheel_Grip_{k}', d, WHEEL_C, [(RIM_R + 0.03, 0.022), (RIM_R + 0.06, 0.030), (RIM_R + 0.09, 0.034), (RIM_R + 0.13, 0.028),
                                                        (RIM_R + 0.16, 0.032), (RIM_R + 0.19, 0.026), (RIM_R + 0.205, 0.012)], M['deck']))
wparts.append(cyl('Wheel_Hub', WHEEL_C, 0.085, 0.14, M['brass'], 'X', 12, coll('Gondola')))
wparts.append(cyl('Wheel_Hub_Cap', WHEEL_C + V((-0.075, 0, 0)), 0.05, 0.03, M['brass'], 'X', 10, coll('Gondola')))
wheel = join(wparts, 'Ship_Wheel')
wheel.data.transform(Matrix.Translation(-WHEEL_C)); wheel.location = WHEEL_C

# the helm's controls, either side of the helmsman: to starboard the engine's throttle lever on a brass
# quadrant, to port the burner lever (forward: burn, heating the envelope; back: open the vent)
HELM_X = -0.52
def control_lever(name, y, knob_mat, label_mat):
    base = V((HELM_X + 0.05, y, DECK_Z))
    box(f'{name}_Post', base + V((0, 0, 0.42)), (0.12, 0.12, 0.84), M['timber'], 0.015, coll('Gondola'))
    box(f'{name}_Foot', base + V((0, 0, 0.04)), (0.26, 0.26, 0.08), M['timber'], 0.015, coll('Gondola'))
    # the quadrant: a brass arc with notches the lever rides along
    arc = [base + V((0.24 * math.sin(a), 0, 0.86 + 0.24 * math.cos(a) * 0.35)) for a in [k / 12 * 1.6 - 0.8 for k in range(13)]]
    add_tube(f'{name}_Quadrant', arc, 0.018, M['brass'], coll('Gondola'), sides=6)
    for k in range(5): sphere(f'{name}_Notch_{k}', arc[1 + k * 2 + (k > 2)] + V((0, 0, 0.012)), 0.014, M['iron_dark'], coll('Gondola'), segs=6, rings=4)
    box(f'{name}_Plate', base + V((0, 0, 0.86)), (0.08, 0.1, 0.05), label_mat, 0.008, coll('Gondola'))
    # the moving lever: origin on its pivot at the top of the post
    pv = base + V((0, 0, 0.86))
    parts_ = [add_tube(f'{name}_Rod', [pv, pv + V((0, 0, 0.42))], 0.016, M['iron'], coll('Gondola'), sides=8),
              sphere(f'{name}_Knob', pv + V((0, 0, 0.46)), 0.042, knob_mat, coll('Gondola'), segs=12, rings=8),
              cyl(f'{name}_Boss', pv, 0.04, 0.1, M['brass'], 'Y', 10, coll('Gondola'))]
    lv = join(parts_, name)
    lv.data.transform(Matrix.Translation(-pv)); lv.location = pv
    return lv
control_lever('Lever_Throttle', -0.46, M['brass'], M['iron_dark'])
control_lever('Lever_Lift', 0.46, M['trim'], M['brass'])

# iron straps around the hull, gunwale to keel
for u in (0.10, 0.27, 0.45, 0.63, 0.80, 0.92):
    for sy in (-1, 1):
        pts = []
        for i in range(12):
            f = i / 11
            p = hull_edge_pt(u, f)
            pts.append(V((p.x, p.y * sy * 1.012, p.z)))
        add_tube(f'Hull_Strap_{u}_{sy}', pts, 0.048, M['iron_dark'], coll('Gondola'), sides=4)
# bowsprit beam out over the bow
add_tube('Hull_Bowsprit', [V((HULL_X1 - 1.4, 0, DECK_Z + 0.75)), V((HULL_X1 + 2.9, 0, DECK_Z + 1.55))], 0.12, M['timber'], coll('Gondola'), sides=8)
cyl('Bowsprit_Cap', (HULL_X1 + 2.92, 0, DECK_Z + 1.56), 0.15, 0.12, M['iron_dark'], 'X', 10, coll('Gondola'))
# ---------------------------------------------------------------- the prow
G = coll('Gondola')
# stem post: up from the forefoot, over the bow, curling forward into a scroll; an iron cutwater along its face
stem = []
for k in range(28):
    t = k / 27
    if t < 0.62:
        u = t / 0.62; stem.append(V((HULL_X1 - 0.5 + 0.55 * math.sin(u * 1.4), 0, DECK_Z - 1.55 + 3.5 * u)))
    else:
        u = (t - 0.62) / 0.38; ang = u * 4.4
        c = V((HULL_X1 + 0.05, 0, DECK_Z + 1.55)); rr = 0.4 * (1 - 0.6 * u)
        stem.append(c + V((math.sin(ang) * rr, 0, math.cos(ang) * rr)))
add_tube('Prow_Stem', stem, 0.1, M['timber'], G, sides=10)
add_tube('Prow_Cutwater', [p + V((0.09, 0, 0)) for p in stem[:16]], 0.035, M['iron_dark'], G, sides=6)
for k in range(1, 15, 2): sphere(f'Prow_Rivet_{k}', stem[k] + V((0.125, 0, 0)), 0.018, M['brass'], G, segs=6, rings=4)
# the figurehead: a great gilded bird diving from beneath the bowsprit, wings swept back and down the bows
K = 1.6
FH = V((HULL_X1 + 0.7, 0, DECK_Z + 0.42))
sphere('Fig_Body', FH, 0.2 * K, M['brass'], G, segs=16, rings=10, scale=(1.9, 0.72, 0.85))
sphere('Fig_Breast', FH + V((0.24 * K, 0, -0.06 * K)), 0.16 * K, M['brass'], G, segs=12, rings=8, scale=(1.0, 0.8, 1.1))
add_tube('Fig_Neck', [FH + V((0.3 * K, 0, 0.0)), FH + V((0.44 * K, 0, 0.1 * K)), FH + V((0.52 * K, 0, 0.16 * K))], 0.085 * K, M['brass'], G, sides=10)
sphere('Fig_Head', FH + V((0.58 * K, 0, 0.18 * K)), 0.11 * K, M['brass'], G, segs=12, rings=8, scale=(1.35, 0.85, 0.95))
add_tube('Fig_Beak', [FH + V((0.7 * K, 0, 0.18 * K)), FH + V((0.84 * K, 0, 0.14 * K)), FH + V((0.9 * K, 0, 0.06 * K))], 0.035 * K, M['iron_dark'], G, sides=6)
add_tube('Fig_Crest', [FH + V((0.56 * K, 0, 0.27 * K)), FH + V((0.44 * K, 0, 0.29 * K)), FH + V((0.3 * K, 0, 0.24 * K))], 0.022 * K, M['brass'], G, sides=6)
for sy in (-1, 1):
    sphere(f'Fig_Eye_{sy}', FH + V((0.64 * K, sy * 0.075 * K, 0.21 * K)), 0.022 * K, M['dark'], G, segs=8, rings=5)
    # a wing: long feathers sweeping back and down along the bows
    for f in range(7):
        r0 = FH + V((0.05 * K - f * 0.06, sy * 0.12 * K, 0.08 - f * 0.02))
        tip = FH + V((-0.7 - f * 0.26, sy * (0.55 + f * 0.09), -0.05 - f * 0.12))
        mid = r0.lerp(tip, 0.45) + V((0.0, sy * 0.14, 0.12))
        add_tube(f'Fig_Feather_{sy}_{f}', [r0, mid, tip], 0.06 - f * 0.005, M['brass'], G, sides=6)
    # the tail feathers along the keel line
for f in range(3):
    add_tube(f'Fig_Tail_{f}', [FH + V((-0.3 * K, (f - 1) * 0.06, -0.05)), FH + V((-0.55 * K, (f - 1) * 0.12, -0.25))], 0.05, M['brass'], G, sides=6)
# painted eyes on the bows
def hull_side_y(x, z):
    u = (x - HULL_X0) / (HULL_X1 - HULL_X0); prev = None
    for py, pz in HP[:9]:
        y, zz = hull_yz(u, py, pz)
        if prev and (prev[1] - z) * (zz - z) <= 0:
            t = (z - prev[1]) / ((zz - prev[1]) or 1e-6); return prev[0] + (y - prev[0]) * t
        prev = (y, zz)
    return hull_w(u)
for sy in (-1, 1):
    ex, ez = HULL_X1 - 1.35, DECK_Z + 0.35
    ey = hull_side_y(ex, ez)
    for r, m, off in ((0.34, M['trim'], 0.01), (0.27, M['linen'], 0.018), (0.17, M['window'], 0.024), (0.08, M['dark'], 0.03)):
        cyl(f'Oculus_{sy}_{r}', (ex, sy * (ey + off), ez), r, 0.012, m, 'Y', 24, G)
# cathead and anchor on the starboard bow
CH = V((HULL_X1 - 1.9, -(hull_w((HULL_X1 - 1.9 - HULL_X0) / (HULL_X1 - HULL_X0)) + 0.35), DECK_Z + 0.95))
add_tube('Cathead', [CH + V((0, 0.55, -0.05)), CH], 0.08, M['timber'], G, sides=8)
AN = CH + V((0, 0, -0.25))
add_tube('Anchor_Chain', [CH, AN], 0.02, M['iron_dark'], G, sides=5)
add_tube('Anchor_Ring', [AN + V((0.07 * math.cos(a), 0, 0.07 * math.sin(a))) for a in [k / 10 * TAU for k in range(11)]], 0.015, M['iron_dark'], G, sides=5)
add_tube('Anchor_Shank', [AN + V((0, 0, -0.06)), AN + V((0, 0, -1.05))], 0.04, M['iron_dark'], G, sides=8)
add_tube('Anchor_Stock', [AN + V((0, -0.4, -0.16)), AN + V((0, 0.4, -0.16))], 0.035, M['timber'], G, sides=6)
arm = [AN + V((0.42 * math.sin(a), 0, -1.05 + 0.42 * (1 - math.cos(a)) * 0.9)) for a in [k / 10 * 2.2 - 1.1 for k in range(11)]]
add_tube('Anchor_Arms', arm, 0.04, M['iron_dark'], G, sides=8)
for e in (arm[0], arm[-1]):
    sphere(f'Anchor_Fluke_{e.x:.2f}', e + V((0, 0, 0.05)), 0.11, M['iron_dark'], G, segs=8, rings=6, scale=(0.55, 0.25, 1.0))
# iron bands round the bowsprit, and a long red pennant from its tip
for f in (0.25, 0.5, 0.75):
    p = V((HULL_X1 - 1.4, 0, DECK_Z + 0.75)).lerp(V((HULL_X1 + 2.9, 0, DECK_Z + 1.55)), f)
    cyl(f'Bowsprit_Band_{f}', p, 0.135, 0.06, M['iron_dark'], 'X', 12, G)
PT = V((HULL_X1 + 2.98, 0, DECK_Z + 1.62))
pv, pf = [], []
for k in range(9):
    t = k / 8; w = 0.22 * (1 - t) + 0.01
    pv += [PT + V((-0.05 - t * 1.9, 0.06 * math.sin(t * 5.5), -0.02 - t * 0.35)), PT + V((-0.05 - t * 1.9, 0.06 * math.sin(t * 5.5), -0.02 - t * 0.35 - w))]
for k in range(8): pf.append((2 * k, 2 * k + 2, 2 * k + 3, 2 * k + 1))
new_obj('Bow_Pennant', pv, pf, M['trim'], True, None, G)

# ---------------------------------------------------------------- cabin
print('BUILDING CABIN')
CX0, CX1, CY = -6.15, -1.45, 1.30
CZ0, CZ1 = DECK_Z, 11.15
TH = 0.09
cabin_parts = []

def wall(name, x0, x1, y0, y1, z0, z1, mat=M['cabin']):
    if x1 - x0 < 1e-4 or y1 - y0 < 1e-4 or z1 - z0 < 1e-4:
        return None
    ob = box(name, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2),
             (x1 - x0, y1 - y0, z1 - z0), mat, 0.012, coll('Cabin'))
    box_uv(ob, 0.5)
    cabin_parts.append(ob)
    return ob

# forward wall with a doorway
DOOR_Y0, DOOR_Y1 = -0.075, 0.875
DOOR_H = 2.02
wall('Wall_F_L', CX1 - TH, CX1, -CY, DOOR_Y0, CZ0, CZ1)
wall('Wall_F_R', CX1 - TH, CX1, DOOR_Y1, CY, CZ0, CZ1)
wall('Wall_F_Top', CX1 - TH, CX1, DOOR_Y0, DOOR_Y1, CZ0 + DOOR_H, CZ1)
# aft wall
wall('Wall_A', CX0, CX0 + TH, -CY, CY, CZ0, CZ1)
# side walls with three window openings
WIN_X = [-5.30, -3.85, -2.40]
WIN_W, WIN_Z0, WIN_Z1 = 0.95, 9.55, 10.45
for sy in (-1, 1):
    y0, y1 = (CY - TH, CY) if sy > 0 else (-CY, -CY + TH)
    wall(f'Wall_S{sy}_Bottom', CX0, CX1, y0, y1, CZ0, WIN_Z0)
    wall(f'Wall_S{sy}_Top', CX0, CX1, y0, y1, WIN_Z1, CZ1)
    edges = [CX0] + [x for cx in WIN_X for x in (cx - WIN_W / 2, cx + WIN_W / 2)] + [CX1]
    for i in range(0, len(edges), 2):
        wall(f'Wall_S{sy}_Mull_{i}', edges[i], edges[i + 1], y0, y1, WIN_Z0, WIN_Z1)
    for i, cx in enumerate(WIN_X):
        box(f'Window_{sy}_{i}', (cx, (y0 + y1) / 2, (WIN_Z0 + WIN_Z1) / 2),
            (WIN_W, 0.02, WIN_Z1 - WIN_Z0), M['window'], 0, coll('Cabin'))

# window frames on the outside: painted frames, a sill, crossed glazing bars (four panes), shutters folded back
for sy in (-1, 1):
    for i, cx in enumerate(WIN_X):
        yy = sy * (CY + 0.012)
        zc = (WIN_Z0 + WIN_Z1) / 2
        box(f'WinFrame_T_{sy}_{i}', (cx, yy, WIN_Z1 + 0.02), (WIN_W + 0.14, 0.06, 0.08), M['frame'], 0.01, coll('Cabin'))
        box(f'WinFrame_B_{sy}_{i}', (cx, yy, WIN_Z0 - 0.01), (WIN_W + 0.10, 0.06, 0.06), M['frame'], 0.01, coll('Cabin'))
        box(f'WinSill_{sy}_{i}', (cx, sy * (CY + 0.05), WIN_Z0 - 0.055), (WIN_W + 0.22, 0.12, 0.05), M['frame'], 0.012, coll('Cabin'))
        for sx in (-1, 1):
            box(f'WinFrame_{sx}_{sy}_{i}', (cx + sx * WIN_W / 2, yy, zc), (0.07, 0.06, WIN_Z1 - WIN_Z0), M['frame'], 0.01, coll('Cabin'))
        box(f'WinMull_V_{sy}_{i}', (cx, yy, zc), (0.035, 0.035, WIN_Z1 - WIN_Z0), M['frame'], 0.005, coll('Cabin'))
        box(f'WinMull_H_{sy}_{i}', (cx, yy, zc), (WIN_W, 0.035, 0.035), M['frame'], 0.005, coll('Cabin'))
        # little iron latch and two shutter hinges on the frame
        cyl(f'WinLatch_{sy}_{i}', (cx + 0.06, sy * (CY + 0.045), zc - 0.06), 0.012, 0.03, M['iron'], 'Y', 6, coll('Cabin'))

# the cabin's timber frame: corner posts, a sill beam and an eave beam all round
for (px, py) in ((CX0, -CY), (CX0, CY), (CX1, -CY), (CX1, CY)):
    box(f'Cab_Post_{px}_{py}', (px, py, (CZ0 + CZ1) / 2), (0.16, 0.16, CZ1 - CZ0), M['frame'], 0.015, coll('Cabin'))
for zz, hh in ((CZ0 + 0.07, 0.14), (CZ1 - 0.06, 0.14)):
    for sy in (-1, 1):
        box(f'Cab_Beam_S{sy}_{zz:.2f}', ((CX0 + CX1) / 2, sy * (CY + 0.015), zz), (CX1 - CX0, 0.08, hh), M['frame'], 0.012, coll('Cabin'))
    box(f'Cab_Beam_A_{zz:.2f}', (CX0 - 0.015, 0, zz), (0.08, 2 * CY, hh), M['frame'], 0.012, coll('Cabin'))
    if zz > CZ0 + 1:
        box(f'Cab_Beam_F_{zz:.2f}', (CX1 + 0.015, 0, zz), (0.08, 2 * CY, hh), M['frame'], 0.012, coll('Cabin'))
# mid posts between the windows on the sides
for sy in (-1, 1):
    for xm in (-4.575, -3.125):
        box(f'Cab_MidPost_{sy}_{xm}', (xm, sy * (CY + 0.02), (CZ0 + CZ1) / 2), (0.1, 0.06, CZ1 - CZ0), M['frame'], 0.01, coll('Cabin'))

# door frame and the door: vertical boards on a Z-brace, strap hinges, a round porthole and a ring pull
box('DoorFrame_L', (CX1 + 0.02, DOOR_Y0 - 0.02, CZ0 + DOOR_H / 2), (0.1, 0.09, DOOR_H + 0.06), M['frame'], 0.012, coll('Cabin'))
box('DoorFrame_R', (CX1 + 0.02, DOOR_Y1 + 0.02, CZ0 + DOOR_H / 2), (0.1, 0.09, DOOR_H + 0.06), M['frame'], 0.012, coll('Cabin'))
box('DoorFrame_T', (CX1 + 0.02, (DOOR_Y0 + DOOR_Y1) / 2, CZ0 + DOOR_H + 0.03), (0.1, DOOR_Y1 - DOOR_Y0 + 0.22, 0.12), M['frame'], 0.012, coll('Cabin'))
box('DoorStep', (CX1 + 0.12, (DOOR_Y0 + DOOR_Y1) / 2, CZ0 + 0.03), (0.3, DOOR_Y1 - DOOR_Y0 + 0.1, 0.06), M['frame'], 0.01, coll('Cabin'))
door_parts = []
DW = DOOR_Y1 - DOOR_Y0 - 0.05; DC = DOOR_Y0 + 0.025 + DW / 2
dl = box('Door_Leaf', (CX1 + 0.05, DC, CZ0 + 0.99), (0.06, DW, 1.96), M['doorwood'], 0.01, coll('Cabin'))
box_uv(dl, 1.1); door_parts.append(dl)
for zz in (0.32, 1.68):   # ledges
    door_parts.append(box(f'Door_Ledge_{zz}', (CX1 + 0.09, DC, CZ0 + zz), (0.03, DW - 0.08, 0.12), M['frame'], 0.008, coll('Cabin')))
# the brace, rising from the hinge side at the bottom to the latch side at the top
bl = math.hypot(1.36 - 0.0, DW - 0.14); ang = math.atan2(1.36, DW - 0.14)
door_parts.append(box('Door_Brace', (CX1 + 0.09, DC, CZ0 + 1.0), (0.025, bl, 0.1), M['frame'], 0.006, coll('Cabin'), rot=(-ang, 0, 0)))
for zz in (0.32, 1.68):   # long iron strap hinges with round ends
    door_parts.append(box(f'Door_Strap_{zz}', (CX1 + 0.11, DOOR_Y0 + 0.36, CZ0 + zz), (0.012, 0.62, 0.045), M['iron_dark'], 0.004, coll('Cabin')))
    door_parts.append(cyl(f'Door_StrapEnd_{zz}', (CX1 + 0.115, DOOR_Y0 + 0.67, CZ0 + zz), 0.035, 0.014, M['iron_dark'], 'X', 10, coll('Cabin')))
    for k in range(3):
        door_parts.append(sphere(f'Door_Rivet_{zz}_{k}', (CX1 + 0.122, DOOR_Y0 + 0.12 + k * 0.2, CZ0 + zz), 0.011, M['brass'], coll('Cabin'), segs=6, rings=4))
# porthole: brass ring and glass
door_parts.append(cyl('Door_Port_Ring', (CX1 + 0.09, DC, CZ0 + 1.5), 0.15, 0.04, M['brass'], 'X', 20, coll('Cabin')))
door_parts.append(cyl('Door_Window', (CX1 + 0.09, DC, CZ0 + 1.5), 0.115, 0.05, M['window'], 'X', 20, coll('Cabin')))
# ring pull on a round plate, and its twin inside
door_parts.append(cyl('Door_Plate', (CX1 + 0.09, DOOR_Y0 + DW - 0.06, CZ0 + 1.0), 0.05, 0.012, M['iron_dark'], 'X', 12, coll('Cabin')))
ring = [V((CX1 + 0.105, DOOR_Y0 + DW - 0.06 + 0.04 * math.sin(t), CZ0 + 0.96 + 0.04 * math.cos(t))) for t in np.linspace(0, TAU, 13)]
door_parts.append(add_tube('Door_Handle', ring, 0.008, M['brass'], coll('Cabin'), sides=6))
door_parts.append(cyl('Door_Handle_In', (CX1 - 0.01, DOOR_Y0 + DW - 0.06, CZ0 + 1.0), 0.035, 0.07, M['brass'], 'X', 8, coll('Cabin')))
door = join(door_parts, 'Cabin_Door')
# origin on the hinge line (the doorway's starboard jamb), so it swings about its edge, not its middle
HINGE = V((CX1 + 0.05, DOOR_Y0, CZ0 + 1.0))
door.data.transform(Matrix.Translation(-HINGE))
door.location = HINGE
door.rotation_euler = (0, 0, 0)

# roof: a cambered, planked roof with a generous overhang and a dark eave board; ceiling and beams inside
RO = 0.26; RISE = 0.2; RT = 0.09
def roof_ring(x):
    top, bot = [], []
    for k in range(13):
        t = -1 + 2 * k / 12
        y = t * (CY + RO); z = CZ1 + 0.06 + RISE * (1 - t * t)
        top.append(V((x, y, z + RT))); bot.append(V((x, y, z)))
    return top + bot[::-1]
rv, rf, ru = loft([roof_ring(CX0 - RO), roof_ring(CX1 + RO)], True, 1, 1, True, True)
roof = new_obj('Cabin_Roof', rv, rf, M['deck'], False, ru, coll('Cabin'))
for poly in roof.data.polygons:
    for li in poly.loop_indices:
        co = roof.data.vertices[roof.data.loops[li].vertex_index].co
        roof.data.uv_layers[0].data[li].uv = (co.x * 0.3, co.y * 0.9)
for sy in (-1, 1):   # eave boards along both sides
    box(f'Roof_Eave_{sy}', ((CX0 + CX1) / 2, sy * (CY + RO), CZ1 + 0.1), (CX1 - CX0 + 2 * RO, 0.05, 0.12), M['frame'], 0.01, coll('Cabin'))
for xe in (CX0 - RO, CX1 + RO):   # gable boards fore and aft follow the camber
    pts = [V((xe, t * (CY + RO), CZ1 + 0.06 + RISE * (1 - t * t) + RT * 0.5)) for t in np.linspace(-1, 1, 13)]
    add_tube(f'Roof_Gable_{xe}', pts, 0.05, M['frame'], coll('Cabin'), sides=6)
box('Cabin_Ceiling', ((CX0 + CX1) / 2, 0, CZ1 - 0.02), (CX1 - CX0 - 0.06, 2 * CY - 0.08, 0.04), M['cabin'], 0, coll('Cabin'))
for bx in (-5.9, -4.5, -3.1, -1.7):
    box(f'Roof_Beam_{bx}', (bx, 0, CZ1 - 0.08), (0.12, 2 * CY - 0.1, 0.09), M['timber'], 0.01, coll('Cabin'))

# railed walk on the cabin roof (the stern castle)
for i, xr in enumerate([-6.25 + k * 0.8 for k in range(7)]):
    for sy in (-1, 1):
        cyl(f'Roof_Rail_Post_{i}_{sy}', (xr, sy * (CY + 0.08), CZ1 + 0.6), 0.035, 0.78, M['timber'], 'Z', 8, coll('Cabin'))
for sy in (-1, 1):
    add_tube(f'Roof_Rail_{sy}', [V((-6.3, sy * (CY + 0.08), CZ1 + 0.97)), V((-1.35, sy * (CY + 0.08), CZ1 + 0.97))], 0.04, M['timber'], coll('Cabin'), sides=6)
add_tube('Roof_Rail_Aft', [V((-6.3, -(CY + 0.08), CZ1 + 0.97)), V((-6.3, CY + 0.08, CZ1 + 0.97))], 0.04, M['timber'], coll('Cabin'), sides=6)

# a plain roof hatch (the glazed skylight was removed)
box('Roof_Hatch', (-4.05, 0, CZ1 + 0.38), (1.1, 0.95, 0.14), M['frame'], 0.02, coll('Cabin'))
box('Roof_Hatch_Lid', (-4.05, 0, CZ1 + 0.47), (1.0, 0.85, 0.05), M['timber'], 0.01, coll('Cabin'))
cyl('Roof_Hatch_Ring', (-4.05, -0.3, CZ1 + 0.51), 0.06, 0.03, M['iron_dark'], 'Z', 10, coll('Cabin'))

# ---------------------------------------------------------------- interior
print('BUILDING INTERIOR')
INT = coll('Interior')
# table
box('Int_Table_Top', (-3.55, 0.55, 9.56), (1.05, 0.66, 0.06), M['cabin'], 0.012, INT)
for dx in (-0.44, 0.44):
    for dy in (-0.24, 0.24):
        box(f'Int_Table_Leg_{dx}_{dy}', (-3.55 + dx, 0.55 + dy, 9.27), (0.06, 0.06, 0.56), M['timber'], 0.006, INT)
box('Int_Table_Runner', (-3.55, 0.55, 9.50), (0.95, 0.56, 0.02), M['linen'], 0, INT)
cyl('Int_Mug', (-3.30, 0.72, 9.64), 0.055, 0.11, M['linen'], 'Z', 10, INT)
cyl('Int_Bottle', (-3.82, 0.40, 9.72), 0.05, 0.28, M['water'], 'Z', 10, INT)
cyl('Int_Bottle_Neck', (-3.82, 0.40, 9.90), 0.022, 0.10, M['water'], 'Z', 8, INT)

# benches
for sy in (-1, 1):
    y = sy * 1.02
    box(f'Int_Bench_{sy}', (-3.55, y, 9.30), (1.95, 0.44, 0.10), M['cabin'], 0.012, INT)
    box(f'Int_Bench_Back_{sy}', (-3.55, y + sy * 0.19, 9.70), (1.95, 0.08, 0.62), M['cabin'], 0.012, INT)
    for dx in (-0.85, 0.85):
        box(f'Int_Bench_Leg_{sy}_{dx}', (-3.55 + dx, y, 9.13), (0.08, 0.36, 0.36), M['timber'], 0.006, INT)

# bunk in the stern
box('Int_Bunk_Frame', (-5.45, -0.35, 9.32), (1.30, 1.02, 0.12), M['cabin'], 0.012, INT)
for dx in (-0.58, 0.58):
    for dy in (-0.44, 0.44):
        box(f'Int_Bunk_Leg_{dx}_{dy}', (-5.45 + dx, -0.35 + dy, 9.15), (0.09, 0.09, 0.26), M['timber'], 0.006, INT)
box('Int_Mattress', (-5.45, -0.35, 9.45), (1.22, 0.94, 0.16), M['linen'], 0.03, INT)
box('Int_Blanket', (-5.30, -0.35, 9.55), (0.90, 0.96, 0.06), M['cloth'], 0.02, INT)
box('Int_Pillow', (-5.92, -0.35, 9.56), (0.34, 0.70, 0.14), M['linen'], 0.05, INT)

# stove and flue
cyl('Int_Stove', (-5.55, 0.95, 9.24), 0.27, 0.72, M['iron'], 'Z', 14, INT)
cyl('Int_Stove_Top', (-5.55, 0.95, 9.62), 0.28, 0.05, M['iron_dark'], 'Z', 14, INT)
box('Int_Stove_Door', (-5.55, 0.95 - 0.27, 9.20), (0.20, 0.03, 0.24), M['dark'], 0, INT)
cyl('Int_Stove_Pipe', (-5.55, 0.95, 10.45), 0.085, 1.65, M['iron'], 'Z', 10, INT)
cyl('Int_Stove_Pipe_Cap', (-5.55, 0.95, 11.10), 0.14, 0.08, M['iron_dark'], 'Z', 10, INT)
box('Int_Coal_Box', (-5.75, 0.35, DECK_Z + 0.18), (0.38, 0.34, 0.36), M['timber'], 0.01, INT)

# shelf and clutter on the aft wall
box('Int_Shelf', (-6.02, 0.0, 10.35), (0.22, 1.55, 0.05), M['cabin'], 0.008, INT)
for i, (yy, hh) in enumerate([(-0.55, 0.22), (-0.45, 0.18), (-0.30, 0.25), (0.15, 0.16), (0.28, 0.20), (0.42, 0.14)]):
    box(f'Int_Book_{i}', (-6.02, yy, 10.35 + 0.025 + hh / 2), (0.16, 0.07, hh), M['cloth'] if i % 2 else M['cabin'], 0.004, INT)
cyl('Int_Jar', (-6.02, 0.68, 10.46), 0.07, 0.18, M['water'], 'Z', 10, INT)

# hanging oil lamp
add_tube('Int_Lamp_Chain', [(-3.40, 0.15, 11.13), (-3.40, 0.15, 10.78)], 0.012, M['iron'], INT, sides=5)
cyl('Int_Lamp_Body', (-3.40, 0.15, 10.68), 0.10, 0.16, M['glass'], 'Z', 10, INT)
cyl('Int_Lamp_Cap', (-3.40, 0.15, 10.78), 0.06, 0.06, M['iron'], 'Z', 8, INT)
cyl('Int_Lamp_Base', (-3.40, 0.15, 10.58), 0.09, 0.04, M['iron'], 'Z', 8, INT)

# rug, chest, small crate
box('Int_Rug', (-3.45, 0.10, 8.885), (1.70, 1.02, 0.02), M['cloth'], 0, INT)
box('Int_Chest', (-2.05, -0.92, DECK_Z + 0.23), (0.72, 0.46, 0.46), M['timber'], 0.012, INT)
box('Int_Chest_Lid', (-2.05, -0.92, DECK_Z + 0.48), (0.74, 0.48, 0.06), M['cabin'], 0.01, INT)
for dx in (-0.30, 0.30):
    box(f'Int_Chest_Band_{dx}', (-2.05 + dx, -0.92, DECK_Z + 0.26), (0.05, 0.50, 0.52), M['iron_dark'], 0.005, INT)
box('Int_Books_Stack', (-2.10, -0.92, DECK_Z + 0.58), (0.34, 0.26, 0.14), M['cloth'], 0.01, INT)

# interior lights (for the Blender render)
for nm, loc, power, col in [('Cabin_Light', (-3.60, 0.15, 10.60), 18, (1.0, 0.62, 0.32)),
                            ]:
    ld = bpy.data.lights.new(nm, 'POINT'); ld.energy = power; ld.color = col; ld.shadow_soft_size = 0.35
    lo = bpy.data.objects.new(nm, ld); lo.location = loc; coll('Lighting').objects.link(lo)

# ---------------------------------------------------------------- deck cargo (separate objects, origin at base)
print('BUILDING CARGO')
PROPS = []
PROP = coll('Cargo')

def barrel(name, loc, s=1.0, rot=0.0):
    prof_z = [(0.00, 0.250), (0.05, 0.288), (0.12, 0.320), (0.25, 0.345), (0.44, 0.352),
              (0.63, 0.345), (0.76, 0.320), (0.85, 0.285), (0.88, 0.250)]
    rings = []
    for z, r in prof_z:
        rings.append([V((math.cos(k / 18 * TAU) * r * s, math.sin(k / 18 * TAU) * r * s, z * s)) for k in range(18)])
    v, f, uv = loft(rings, True, 3, 2, True, True)
    parts = [new_obj(name + '_Body', v, f, M['cargo'], True, uv, PROP)]
    for z in (0.10, 0.44, 0.78):
        r = np.interp(z, [p[0] for p in prof_z], [p[1] for p in prof_z]) * s + 0.012
        parts.append(cyl(name + f'_Hoop_{z}', (0, 0, z * s), r, 0.045 * s, M['iron_dark'], 'Z', 18, PROP))
    parts.append(cyl(name + '_Lid', (0, 0, 0.88 * s), 0.252 * s, 0.02, M['cargo'], 'Z', 18, PROP))
    ob = join(parts, name)
    ob.location = loc; ob.rotation_euler = (0, 0, rot)
    box_uv(ob, 1.0)
    PROPS.append(ob); return ob

def crate(name, loc, s=0.72, rot=0.0):
    parts = [box(name + '_Body', (0, 0, s / 2), (s, s, s), M['cargo'], 0.012, PROP)]
    b = 0.055
    for dx in (-1, 1):
        for dy in (-1, 1):
            parts.append(box(f'{name}_Post_{dx}_{dy}', (dx * (s / 2 - b / 2), dy * (s / 2 - b / 2), s / 2),
                             (b, b, s + 0.01), M['hull'], 0.004, PROP))
    for dz in (b / 2, s - b / 2):
        for dy in (-1, 1):
            parts.append(box(f'{name}_RailX_{dz}_{dy}', (0, dy * (s / 2 - b / 2), dz), (s + 0.01, b, b), M['timber'], 0.004, PROP))
        for dx in (-1, 1):
            parts.append(box(f'{name}_RailY_{dz}_{dx}', (dx * (s / 2 - b / 2), 0, dz), (b, s + 0.01, b), M['timber'], 0.004, PROP))
    for dz in (s * 0.28, s * 0.72):
        parts.append(box(f'{name}_Brace_{dz}', (0, -s / 2 - 0.005, dz), (s * 0.92, 0.02, 0.075), M['timber'], 0.003, PROP))
    ob = join(parts, name)
    ob.location = loc; ob.rotation_euler = (0, 0, rot)
    box_uv(ob, 1.0)
    PROPS.append(ob); return ob

def sack(name, loc, s=0.9, rot=0.0):
    parts = [sphere(name + '_Body', (0, 0, 0.30 * s), 0.30 * s, M['linen'], PROP, segs=14, rings=8, scale=(1.0, 0.85, 0.95))]
    parts.append(cyl(name + '_Neck', (0, 0, 0.55 * s), 0.08 * s, 0.14 * s, M['linen'], 'Z', 8, PROP))
    parts.append(add_tube(name + '_Tie', [(-0.06, 0, 0.58 * s), (0.06, 0, 0.58 * s)], 0.02, M['rope'], PROP, sides=5))
    ob = join(parts, name)
    ob.location = loc; ob.rotation_euler = (0, 0, rot)
    PROPS.append(ob); return ob

def rope_coil(name, loc, rot=0.0):
    parts = []
    for i, (zz, rr) in enumerate(((0.045, 0.27), (0.105, 0.30), (0.165, 0.25))):
        pts = [V((math.cos(k / 20 * TAU) * rr, math.sin(k / 20 * TAU) * rr, zz)) for k in range(21)]
        parts.append(add_tube(f'{name}_Ring_{i}', pts, 0.042, M['rope'], PROP, sides=6))
    ob = join(parts, name)
    ob.location = loc; ob.rotation_euler = (0, 0, rot)
    PROPS.append(ob); return ob

def bucket(name, loc, rot=0.0):
    rings = []
    for z, r in ((0.0, 0.16), (0.05, 0.18), (0.30, 0.21)):
        rings.append([V((math.cos(k / 14 * TAU) * r, math.sin(k / 14 * TAU) * r, z)) for k in range(14)])
    v, f, uv = loft(rings, True, 2, 2, True, False)
    parts = [new_obj(name + '_Body', v, f, M['hull'], True, uv, PROP)]
    hpts = [V((math.cos(math.pi * k / 12) * 0.22, 0, 0.30 + math.sin(math.pi * k / 12) * 0.22)) for k in range(13)]
    parts.append(add_tube(name + '_Handle', hpts, 0.018, M['iron'], PROP, sides=5))
    ob = join(parts, name)
    ob.location = loc; ob.rotation_euler = (0, 0, rot)
    PROPS.append(ob); return ob

# deck cargo now comes from the shared props library (blender/props.py), placed by the game

# ---------------------------------------------------------------- lanterns
print('BUILDING LANTERNS')
LANTERNS = []   # (name, eye, chain length): the game hangs its own lantern model at each of these
def frustum(name, z0, z1, r0, r1, mat, n=6, rot=0.0, cap=True):
    """an n-sided frustum along Z from (z0, r0) to (z1, r1), flat-shaded: stylized lantern parts"""
    a = [rot + k * TAU / n for k in range(n)]
    verts = [(r0 * math.cos(t), r0 * math.sin(t), z0) for t in a] + [(r1 * math.cos(t), r1 * math.sin(t), z1) for t in a]
    faces = [(k, (k + 1) % n, n + (k + 1) % n, n + k) for k in range(n)]
    if cap: faces += [tuple(reversed(range(n))), tuple(range(n, 2 * n))]
    return new_obj(name, verts, faces, mat, False, None, COLL)

def lantern(name, loc, chain_len, parent=None):
    """A chunky hexagonal ship's lantern: peaked roof with a finial and carry ring, frame posts, wire guards,
    six glass panes, a candle on its dish inside (the flame lights at night)."""
    LANTERNS.append((name, V(loc), chain_len))
    parts = []
    top = -chain_len
    R = 0.19; rot = math.pi / 6
    parts.append(add_tube(name + '_Chain', [(0, 0, 0), (0, 0, top + 0.36)], 0.014, M['iron'], COLL, sides=5))
    ring = [V((0.065 * math.sin(t), 0, top + 0.30 + 0.065 * math.cos(t))) for t in np.linspace(0, TAU, 17)]
    parts.append(add_tube(name + '_Ring', ring, 0.013, M['brass'], COLL, sides=6))
    parts.append(sphere(name + '_Finial', (0, 0, top + 0.225), 0.032, M['brass'], COLL, segs=10, rings=6))
    parts.append(frustum(name + '_Roof', top + 0.045, top + 0.20, R + 0.075, 0.035, M['iron'], 6, rot))
    parts.append(frustum(name + '_Eave', top + 0.015, top + 0.05, R + 0.06, R + 0.085, M['iron'], 6, rot))
    parts.append(frustum(name + '_TopBand', top - 0.03, top + 0.02, R + 0.02, R + 0.02, M['brass'], 6, rot))
    h0, h1 = top - 0.43, top - 0.03
    parts.append(frustum(name + '_Glass', h0, h1, R - 0.012, R - 0.012, M['glass'], 6, rot))
    for k in range(6):
        t = rot + k * TAU / 6
        parts.append(add_tube(f'{name}_Post_{k}', [V((R * math.cos(t), R * math.sin(t), h0)), V((R * math.cos(t), R * math.sin(t), h1))], 0.016, M['iron'], COLL, sides=5))
    for zz in (top - 0.15, top - 0.31):   # wire guards round the glass
        g = [V(((R + 0.025) * math.cos(rot + k * TAU / 6), (R + 0.025) * math.sin(rot + k * TAU / 6), zz)) for k in range(7)]
        parts.append(add_tube(f'{name}_Guard_{zz:.2f}', g, 0.007, M['iron'], COLL, sides=4))
    parts.append(frustum(name + '_BotBand', h0 - 0.03, h0 + 0.01, R + 0.025, R + 0.025, M['brass'], 6, rot))
    parts.append(frustum(name + '_Dish', h0 - 0.10, h0 - 0.03, R - 0.06, R + 0.035, M['iron'], 6, rot))
    parts.append(sphere(name + '_Foot', (0, 0, h0 - 0.115), 0.035, M['iron'], COLL, segs=8, rings=5))
    # the candle and its flame (a soft teardrop)
    parts.append(cyl(name + '_Candle', (0, 0, h0 + 0.075), 0.038, 0.15, M['wax'], 'Z', 10, COLL))
    parts.append(cyl(name + '_Wick', (0, 0, h0 + 0.16), 0.004, 0.03, M['dark'], 'Z', 4, COLL))
    parts.append(sphere(name + '_Flame', (0, 0, h0 + 0.205), 0.022, M['flame'], COLL, segs=10, rings=7, scale=(1, 1, 2.1)))
    ob = join(parts, name)
    ob.location = loc
    if parent: ob.parent = parent
    return ob

# bow lantern on a bridle from the nose spike
# bow lantern on a hook under the bowsprit's iron cap
BOW_EYE = V((HULL_X1 + 2.80, 0, DECK_Z + 1.40))
cyl('Bow_Lamp_Hook', BOW_EYE + V((0, 0, 0.06)), 0.018, 0.12, M['iron'], 'Z', 6, coll('Gondola'))
lantern('Lantern_Bow', BOW_EYE, 0.55)
# lanterns in the hold, hung from the deck beams
for i, (hx, hy) in enumerate(((-1.4, 0.75), (4.6, -0.6))):
    lantern(f'Lantern_Hold_{i}', V((hx, hy, DECK_Z - 0.1)), 0.32)

# outriggers and their lanterns
OUTRIG = []
for sy, side in ((-1, 'Starboard'), (1, 'Port')):
    y0 = sy * 1.86
    y1 = sy * 3.45
    add_tube(f'Outrigger_{side}_Beam', [(-2.55, y0, 8.42), (-2.55, y1, 8.42)], 0.075, M['timber'], coll('Details'), sides=8)
    add_tube(f'Outrigger_{side}_Brace', [(-1.25, y0 * 0.98, 9.10), (-2.50, y1 * 0.92, 8.45)], 0.045, M['timber'], coll('Details'), sides=6)
    add_tube(f'Outrigger_{side}_Brace2', [(-3.75, y0 * 0.98, 9.10), (-2.62, y1 * 0.92, 8.45)], 0.045, M['timber'], coll('Details'), sides=6)
    box(f'Outrigger_{side}_Bracket', (-2.55, sy * 1.78, 8.55), (0.42, 0.24, 0.34), M['iron_dark'], 0.02, coll('Details'))
    cyl(f'Outrigger_{side}_Eye', (-2.55, y1, 8.36), 0.05, 0.10, M['iron'], 'Z', 8, coll('Details'))
    l = lantern(f'Lantern_{side}', (-2.55, y1, 8.34), 1.10)
    OUTRIG.append(l)

# ---------------------------------------------------------------- rigging
print('BUILDING RIGGING')
RIG = coll('Rigging')
rope_specs = []
for ti, t in enumerate((0.17, 0.28, 0.39, 0.50, 0.61, 0.72, 0.83)):
    x = -L_ENV / 2 + L_ENV * t
    u = max(0.03, min(0.97, (x - HULL_X0) / (HULL_X1 - HULL_X0)))
    wy = hull_w(u) - 0.12
    for sy in (-1, 1):
        a = sy * math.radians(122)
        top = env_p(t, a) + env_n(t, a) * 0.02
        bot = V((x, sy * wy, DECK_Z + 0.10))
        rope_specs.append((top, bot, 0.10))
for (top, bot, sag) in rope_specs:
    add_tube('Rig_Main', [top, bot], 0.055, M['rope'], RIG, sides=7, sag=sag * 1.6)
# nose and stern stays
for sy in (-1, 1):
    BS = V((9.6, 0, DECK_Z + 1.345))       # on the bowsprit beam
    box(f'Rig_Nose_Eye_{sy}', BS + V((0, sy * 0.11, 0)), (0.10, 0.05, 0.16), M['iron_dark'], 0.01, coll('Gondola'))
    add_tube('Rig_Nose', [env_p(0.90, math.pi - sy * 0.45) + env_n(0.90, math.pi - sy * 0.45) * 0.01, BS + V((0, sy * 0.12, 0.02))],
             0.032, M['rope'], RIG, sides=6, sag=0.05)
    add_tube('Rig_Stern', [V((-12.9, sy * 0.6, Z_ENV - 1.2)), V((-6.6, sy * 0.62, DECK_Z + 0.4))],
             0.032, M['rope'], RIG, sides=6, sag=0.05)
# cross stays: an X between neighbouring suspension ropes, kept outboard of the cabin
def rope_at(t, sy, f):
    x = -L_ENV / 2 + L_ENV * t
    u = max(0.03, min(0.97, (x - HULL_X0) / (HULL_X1 - HULL_X0)))
    wy = hull_w(u) - 0.12
    a = sy * math.radians(122)
    top = env_p(t, a) + env_n(t, a) * 0.02
    bot = V((x, sy * wy, DECK_Z + 0.10))
    return top.lerp(bot, f)
# eye plates at the gunwale where the ropes land
for (top, bot, sag) in rope_specs:
    box('Rig_Eye', (bot.x, bot.y, bot.z - 0.02), (0.16, 0.10, 0.10), M['iron_dark'], 0.012, coll('Gondola'))

# rope ladder over the port side, hanging flat against the hull from two iron hooks over the gunwale
LAD_X = 3.0          # between two rail posts, clear of the landing stage
LAD_Y = 2.02         # rope plane, just outside the gunwale
LAD_W = 0.25         # half width
LAD_TOP = DECK_Z + 0.02
LAD_BOT = DECK_Z - 5.15
for sx in (-1, 1):
    x = LAD_X + sx * LAD_W
    # hook: up from the rope, over the gunwale cap, down inside
    add_tube(f'Ladder_Hook_{sx}', [V((x, LAD_Y, LAD_TOP - 0.02)), V((x, LAD_Y + 0.01, DECK_Z + 0.12)), V((x, 1.95, DECK_Z + 0.18)),
                                   V((x, 1.84, DECK_Z + 0.17)), V((x, 1.76, DECK_Z + 0.08)), V((x, 1.75, DECK_Z + 0.02))], 0.016, M['iron_dark'], coll('Details'), sides=6)
    box(f'Ladder_Hook_Plate_{sx}', (x, 1.80, DECK_Z + 0.05), (0.07, 0.012, 0.10), M['iron_dark'], 0.004, coll('Details'))
    # side rope, a little slack between rungs
    pts = [V((x, LAD_Y, LAD_TOP))]
    for k in range(1, 40):
        f = k / 39
        pts.append(V((x - sx * 0.008 * math.sin(math.pi * f), LAD_Y + 0.012 * math.sin(math.pi * f), LAD_TOP + (LAD_BOT - LAD_TOP) * f)))
    add_tube(f'Ladder_Side_{sx}', pts, 0.021, M['rope'], coll('Details'), sides=7)
    # whipping where the rope ends
    cyl(f'Ladder_Whip_{sx}', (x, LAD_Y, LAD_BOT - 0.03), 0.026, 0.07, M['iron_dark'], 'Z', 8, coll('Details'))
    cyl(f'Ladder_Tail_{sx}', (x, LAD_Y, LAD_BOT - 0.14), 0.019, 0.16, M['rope'], 'Z', 7, coll('Details'))
NR = 17
for k in range(NR):
    z = LAD_TOP - 0.28 - k * (LAD_TOP - 0.28 - (LAD_BOT + 0.12)) / (NR - 1)
    last = k == NR - 1
    r = 0.030 if last else 0.024
    # turned rung, a touch fatter in the middle
    prof = [(-LAD_W - 0.035, r * 0.75), (-LAD_W, r), (-0.1, r * 1.12), (0.1, r * 1.12), (LAD_W, r), (LAD_W + 0.035, r * 0.75)]
    rings = [[V((LAD_X + d, LAD_Y + math.cos(a / 8 * TAU) * rr, z + math.sin(a / 8 * TAU) * rr)) for a in range(8)] for d, rr in prof]
    rv, rf, ru = loft(rings, True, 1, 1, True, True)
    new_obj(f'Ladder_Rung_{k}', rv, rf, M['deck'], True, ru, coll('Details'))
    for sx in (-1, 1):
        x = LAD_X + sx * LAD_W
        # seizing: lashing wraps where the rung passes through the rope, and a knot underneath
        cyl(f'Ladder_Seize_{k}_{sx}', (x, LAD_Y, z), 0.031, 0.065, M['rope'], 'Z', 8, coll('Details'))
        sphere(f'Ladder_Knot_{k}_{sx}', (x, LAD_Y, z - 0.055), 0.029, M['rope'], coll('Details'), segs=8, rings=5, scale=(1, 1, 0.8))
# grab irons on the two rail posts either side of the ladder
for xr in (2.53, 3.45):
    u = (xr - HULL_X0) / (HULL_X1 - HULL_X0); yy = hull_w(u) - 0.16
    add_tube(f'Ladder_Grab_{xr}', [V((xr, yy + 0.04, DECK_Z + 0.25)), V((xr, yy + 0.10, DECK_Z + 0.30)), V((xr, yy + 0.10, DECK_Z + 0.85)), V((xr, yy + 0.04, DECK_Z + 0.90))],
             0.016, M['iron'], coll('Gondola'), sides=6)

# ---------------------------------------------------------------- separate models
# The ship is exported as separate models, each with its origin on its own pivot:
#   airship/body.glb       everything that never moves relative to the hull (one merged mesh)
#   airship/door.glb       the cabin door, origin on the hinge line
#   airship/wheel.glb      the ship's wheel, origin on the axle
#   airship/propeller.glb  hub + blades, origin on the shaft
#   airship/lantern.glb    one lantern (Lantern_Chain: 1 m of chain, Lantern_Body: origin at its top), reused 3x
#   airship/parts.json     where each part goes on the ship (three.js frame: x bow, y up, z starboard)
print('SEPARATING MODELS')
OUT_DIR = os.path.join(ROOT, 'public', 'models', 'airship')
os.makedirs(OUT_DIR, exist_ok=True)
MOVING = ['Cabin_Door', 'Ship_Wheel', 'Propeller', 'Lever_Throttle', 'Lever_Lift']
LANTERN_NAMES = {n for n, _, _ in LANTERNS}
def to3(v): return [round(v.x, 4), round(v.z, 4), round(-v.y, 4)]

# flatten: no parents, every object in world space
for o in list(bpy.data.objects):
    if o.parent is not None:
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
bpy.context.view_layer.update()
pivots = {n: bpy.data.objects[n].location.copy() for n in MOVING}

def export(objs, path, images=True):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_yup=True,
              export_apply=False, export_animations=False, export_skins=False, export_morph=False)
    opt = {'export_image_format': 'AUTO' if images else 'NONE', 'export_texcoords': True, 'export_normals': True,
           'export_tangents': False, 'export_lights': False, 'export_cameras': False,
           'export_extras': False, 'export_materials': 'EXPORT'}
    for k, v in opt.items():
        if k in props: kw[k] = v
    bpy.ops.export_scene.gltf(**kw)
    print('EXPORTED', os.path.relpath(path, ROOT), round(os.path.getsize(path) / 1e6, 2), 'MB')

def export_all():
    # moving parts: exported at the origin (their pivot), then put back
    for n in MOVING:
        o = bpy.data.objects[n]; loc = o.location.copy(); o.location = (0, 0, 0)
        bpy.context.view_layer.update()
        export([o], os.path.join(OUT_DIR, {'Cabin_Door': 'door', 'Ship_Wheel': 'wheel', 'Propeller': 'propeller', 'Lever_Throttle': 'lever_throttle', 'Lever_Lift': 'lever_lift'}[n] + '.glb'), images=False)
        o.location = loc
    # one canonical lantern
    lc = add_tube('Lantern_Chain', [(0, 0, 0), (0, 0, -1.0)], 0.014, M['iron'], COLL, sides=5)
    body_parts = []
    lantern('Lantern_Tmp', (0, 0, 0), 0.0)
    LANTERNS.pop()
    lb = bpy.data.objects['Lantern_Tmp']
    # drop its zero-length chain: rebuild the body without it by deleting chain-only verts is fiddly, so
    # the chain here is just 0.2 m long and sits inside the ring; harmless
    lb.name = 'Lantern_Body'
    export([lc, lb], os.path.join(OUT_DIR, 'lantern.glb'), images=False)
    bpy.data.objects.remove(lc); bpy.data.objects.remove(lb)
    # the body: every remaining mesh, merged
    body = [o for o in bpy.data.objects if o.type == 'MESH' and o.name not in MOVING and o.name not in LANTERN_NAMES]
    bpy.ops.object.select_all(action='DESELECT')
    for o in body: o.select_set(True)
    bpy.context.view_layer.objects.active = body[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = 'Airship_Body'
    ob.data.transform(ob.matrix_world); ob.matrix_world = Matrix.Identity(4)
    export([ob], os.path.join(OUT_DIR, 'body.glb'), images=True)
    parts = {
        'door': to3(pivots['Cabin_Door']), 'wheel': to3(pivots['Ship_Wheel']), 'propeller': to3(pivots['Propeller']),
        'leverThrottle': to3(pivots['Lever_Throttle']), 'leverLift': to3(pivots['Lever_Lift']),
        'lanterns': [{'name': n, 'eye': to3(e), 'chain': round(c, 3)} for n, e, c in LANTERNS],
        # the hold, in the three.js frame (x bow, y up, z starboard = -blender y)
        'hold': {'floorY': round(LOW_Z, 3), 'x0': HOLD_X0, 'x1': HOLD_X1,
                 'hw': [[round(float(x), 3), round(hold_w(float(x)), 3)] for x in np.linspace(HOLD_X0, HOLD_X1, 25)],
                 'hwMid': [[round(float(x), 3), round(hold_w(float(x), LOW_Z + 1.0), 3)] for x in np.linspace(HOLD_X0, HOLD_X1, 25)],
                 'hatch': [HX0, HX1, HY], 'stair': [ST_X0, ST_X1], 'posts': [[p[0], -p[1]] for p in HOLD_POSTS]},
    }
    import json
    with open(os.path.join(OUT_DIR, 'parts.json'), 'w') as f: json.dump(parts, f, indent=1)
    print('PARTS', parts)

# ---------------------------------------------------------------- preview render
def setup_render():
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'CYCLES'):
        try:
            scene.render.engine = eng; break
        except TypeError:
            continue
    scene.render.resolution_x = 1600; scene.render.resolution_y = 900
    scene.render.film_transparent = False
    try: scene.eevee.taa_render_samples = 64
    except Exception: pass
    w = bpy.data.worlds.new('Evening Sky'); scene.world = w; w.use_nodes = True
    nt = w.node_tree
    bg = next(n for n in nt.nodes if n.type == 'BACKGROUND')
    sky = nt.nodes.new('ShaderNodeTexSky')
    try:
        sky.sky_type = 'NISHITA'
        sky.sun_elevation = math.radians(9)
        sky.sun_rotation = math.radians(200)
        sky.sun_intensity = 0.4
    except Exception:
        pass
    nt.links.new(sky.outputs['Color'], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = 0.34

    def sun(name, direction, energy, color, angle=2.0):
        ld = bpy.data.lights.new(name, 'SUN'); ld.energy = energy; ld.color = color
        ld.angle = math.radians(angle)
        ob = bpy.data.objects.new(name, ld); scene.collection.objects.link(ob)
        d = V(direction).normalized()
        ob.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        return ob
    sun('Sun', (-0.55, -0.78, 0.34), 3.1, (1.0, 0.80, 0.58), 2.5)
    sun('Fill', (0.7, 0.4, 0.25), 1.1, (0.62, 0.75, 1.0), 8.0)

    cam_data = bpy.data.cameras.new('Cam'); cam_data.lens = 85
    cam = bpy.data.objects.new('Cam', cam_data); scene.collection.objects.link(cam)
    scene.camera = cam
    return cam

def look_at(cam, eye, target):
    cam.location = V(eye)
    d = (V(target) - V(eye)).normalized()
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()

def shot(cam, name, eye, target, lens=85, res=(1600, 900)):
    scene.render.resolution_x, scene.render.resolution_y = res
    cam.data.lens = lens
    look_at(cam, eye, target)
    scene.render.filepath = os.path.join(PREV, f'airship_{name}.png')
    bpy.ops.render.render(write_still=True)
    print('RENDER', scene.render.filepath)


if 'save' in ARGS:
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    print('SAVED', OUT_BLEND)
if 'render' in ARGS:
    cam = setup_render()
    shot(cam, 'side', (0, 86, 17.0), (0, 0, 14.2), 85)
    shot(cam, 'threeq', (54, 64, 26), (0, 0, 13.6), 85)
    shot(cam, 'bow', (56, -50, 22), (0, 0, 13.8), 80)
    shot(cam, 'prow', (16, -7, 10.5), (8.2, 0, 9.4), 45, (1200, 800))
    shot(cam, 'cabin', (-1.9, 0.05, 10.35), (-5.4, 0.15, 9.85), 22, (1200, 800))
    shot(cam, 'front', (70, 0, 15), (0, 0, 13.2), 70)
    shot(cam, 'back', (-74, 4, 16), (0, 0, 13.4), 70)
    shot(cam, 'deck', (6.2, 0.0, 10.15), (-2.6, 0.15, 9.55), 26, (1200, 800))
    shot(cam, 'lantern', (12.2, -1.3, 9.9), (10.6, 0, 9.35), 40, (900, 900))
    shot(cam, 'windows', (-3.8, 6.5, 10.2), (-3.8, 1.3, 9.95), 30, (1200, 800))

if 'floatcheck' in ARGS:
    exec(open(ARGS[ARGS.index('floatcheck') + 1]).read())
if 'export' in ARGS:
    export_all()
mesh_objs = [o for o in bpy.data.objects if o.type == 'MESH']
tris = sum(len(o.data.polygons) for o in mesh_objs)
print(f'STATS objects={len(bpy.data.objects)} meshes={len(mesh_objs)} faces={tris} '
      f'verts={sum(len(o.data.vertices) for o in mesh_objs)}')
print('DONE')

if 'check' in ARGS:
    for o in bpy.data.objects:
        if o.type == 'MESH' and max(o.dimensions) > 45:
            print('BIG', o.name, tuple(round(v, 1) for v in o.dimensions))
