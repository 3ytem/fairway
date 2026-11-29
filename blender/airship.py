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

def bake_texture(name, size, fn, normal_strength=2.4, jpeg=True):
    col, hgt, rough = fn(size)
    base = save_img(name + '_base', col, True, jpeg)
    nrm = save_img(name + '_nrm', normal_from_height(hgt, normal_strength), False, False)
    rgh = save_img(name + '_rgh', np.repeat(rough[..., None], 3, axis=2), False, False)
    return base, nrm, rgh

def tex_canvas(size):
    y, x = np.mgrid[0:size, 0:size] / size
    n = fbm(size, size, 3, 6, 3)
    weave = 0.5 + 0.5 * np.sin(x * TAU * 62) * np.sin(y * TAU * 62)
    stain = smoothstep(fbm(size, size, 2, 5, 9), 0.52, 0.88) * 0.85
    streak = smoothstep(fbm(size, size, 9, 3, 12) * (0.6 + 0.4 * np.abs(np.sin(x * TAU * 23))), 0.55, 0.75)
    patch = ((np.floor(x * 7) + np.floor(y * 5) * 3) % 11 == 0) & (fbm(size, size, 7, 2, 15) > 0.45)
    col = rgb('#b59c72') * (0.82 + 0.24 * n[..., None])
    col *= (0.965 + 0.05 * weave[..., None])
    col = col * (1 - stain[..., None] * 0.45) + rgb('#5a4126') * stain[..., None] * 0.34
    col = col * (1 - streak[..., None] * 0.12)
    col = np.where(patch[..., None], col * 0.82 + rgb('#7d6a4a') * 0.12, col)
    col *= (0.97 + 0.03 * np.sin(y * TAU * 3)[..., None])
    hgt = 0.55 * n + 0.45 * weave
    rough = 0.78 + 0.12 * n - 0.05 * stain
    return col, hgt, rough

def tex_sail(size):
    col, hgt, rough = tex_canvas(size)
    col = col * 0.94 + rgb('#8f6a42') * 0.10
    return col, hgt, rough

def wood_fn(size, base_hex, dark_hex, planks, seed, weather=0.25):
    y, x = np.mgrid[0:size, 0:size] / size
    grain = fbm(size, size, 2, 6, seed)
    fine = fbm(size, size, 12, 4, seed + 5)
    rings = 0.5 + 0.5 * np.sin((y * 5.5 + grain * 1.15 + x * 0.45) * TAU)
    col = rgb(base_hex) * (0.86 + 0.20 * rings[..., None] + 0.14 * fine[..., None])
    col = col * (1 - weather * 0.5) + rgb(dark_hex) * (weather * 0.5)
    if planks:
        p = (y * planks) % 1.0
        gap = smoothstep(np.abs(p - 0.5), 0.455, 0.5)
        col *= (1 - gap[..., None] * 0.72)
        edge = smoothstep(np.abs(p - 0.5), 0.42, 0.47)
        col *= (1 - edge[..., None] * 0.10)
    hgt = 0.55 * rings + 0.45 * fine
    if planks:
        hgt = hgt * (1 - gap * 0.9)
    rough = 0.72 + 0.12 * fine
    return col, hgt, rough

def tex_iron(size):
    y, x = np.mgrid[0:size, 0:size] / size
    n = fbm(size, size, 4, 6, 21)
    rust = smoothstep(fbm(size, size, 3, 4, 33), 0.58, 0.86)
    col = rgb('#232528') * (0.78 + 0.42 * n[..., None])
    col = col * (1 - rust[..., None] * 0.55) + rgb('#6d4127') * rust[..., None] * 0.55
    scratch = smoothstep(fbm(size, size, 22, 2, 44), 0.72, 0.80)
    col += scratch[..., None] * 0.06
    hgt = 0.6 * n + 0.4 * rust
    rough = 0.48 + 0.22 * n + 0.18 * rust
    return col, hgt, rough

def tex_brass(size):
    y, x = np.mgrid[0:size, 0:size] / size
    n = fbm(size, size, 4, 5, 55)
    tarnish = smoothstep(fbm(size, size, 2, 4, 66), 0.55, 0.85)
    col = rgb('#96743a') * (0.80 + 0.32 * n[..., None])
    col = col * (1 - tarnish[..., None] * 0.42) + rgb('#5e5636') * tarnish[..., None] * 0.42
    streak = 0.5 + 0.5 * np.sin((y * 40 + n * 5) * TAU)
    col *= (0.96 + 0.06 * streak[..., None])
    hgt = 0.7 * n + 0.3 * streak
    rough = 0.30 + 0.20 * tarnish
    return col, hgt, rough

def tex_rope(size):
    y, x = np.mgrid[0:size, 0:size] / size
    n = fbm(size, size, 6, 4, 77)
    twist = 0.5 + 0.5 * np.sin((x * 7 + y * 34) * TAU)
    col = rgb('#8a7448') * (0.76 + 0.32 * twist[..., None] + 0.12 * n[..., None])
    col *= (0.94 + 0.08 * np.sin(y * TAU * 2)[..., None])
    hgt = 0.7 * twist + 0.3 * n
    rough = 0.88 + 0.08 * n
    return col, hgt, rough

def tex_deck(size):
    return wood_fn(size, '#63513a', '#2b2116', 7, 88, 0.38)

def tex_hull(size):
    return wood_fn(size, '#5a4128', '#1d130c', 9, 91, 0.30)

def tex_cabin(size):
    return wood_fn(size, '#5e4529', '#251a0f', 5, 94, 0.24)

def tex_cargo(size):
    return wood_fn(size, '#63482c', '#2a1c11', 6, 97, 0.30)

print('BAKING TEXTURES')
TX = {}
for name, size, fn, strength in [
    ('canvas', 1024, tex_canvas, 1.6), ('sail', 1024, tex_sail, 1.6),
    ('iron', 512, tex_iron, 3.0), ('brass', 512, tex_brass, 2.2),
    ('rope', 512, tex_rope, 2.0), ('deck', 1024, tex_deck, 2.6),
    ('hull', 1024, tex_hull, 2.6), ('cabin', 1024, tex_cabin, 2.6),
    ('cargo', 512, tex_cargo, 2.6)]:
    TX[name] = bake_texture(name, size, fn, strength)
WOOD = os.path.join(ROOT, 'blender', 'tex_wood')
def load_set(pid):
    imgs = []
    for suf, srgb in (('Diffuse', True), ('nor_gl', False), ('Rough', False)):
        im = bpy.data.images.load(os.path.join(WOOD, f'{pid}_{suf}.jpg')); im.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'; im.pack(); imgs.append(im)
    return tuple(imgs)
TX['hull'] = load_set('weathered_brown_planks')
TX['deck'] = load_set('planks_brown_10')
TX['cabin'] = load_set('wood_planks_dirt')
print('TEXTURES DONE')

# ---------------------------------------------------------------- materials
def mat_pbr(name, tex, metallic=0.0, rough_mul=1.0, tint=None, emit=None, emit_strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    base, nrm, rgh = TX[tex]
    tb = nt.nodes.new('ShaderNodeTexImage'); tb.image = base; tb.location = (-620, 300)
    tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = nrm; tn.location = (-620, 20)
    tr = nt.nodes.new('ShaderNodeTexImage'); tr.image = rgh; tr.location = (-620, -260)
    nm = nt.nodes.new('ShaderNodeNormalMap'); nm.location = (-330, 20)
    nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    nt.links.new(tb.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(tr.outputs['Color'], bsdf.inputs['Roughness'])
    if tint:
        mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
        mix.inputs['Factor'].default_value = tint[3]
        mix.inputs[7].default_value = (*tint[:3], 1)
        nt.links.new(tb.outputs['Color'], mix.inputs[6])
        nt.links.new(mix.outputs[2], bsdf.inputs['Base Color'])
    bsdf.inputs['Metallic'].default_value = metallic
    if emit:
        for k in ('Emission Color', 'Emission'):
            if k in bsdf.inputs:
                bsdf.inputs[k].default_value = (*emit, 1); break
        if 'Emission Strength' in bsdf.inputs:
            bsdf.inputs['Emission Strength'].default_value = emit_strength
    return m

M = {}
M['canvas'] = mat_pbr('Canvas Envelope', 'canvas')
M['sail'] = mat_pbr('Sail Canvas', 'sail')
M['iron'] = mat_pbr('Forged Iron', 'iron', 0.35, tint=(0.62, 0.60, 0.58, 1.0))
M['iron_dark'] = mat_pbr('Dark Iron', 'iron', 0.30, tint=(0.42, 0.40, 0.38, 1.0))
M['brass'] = mat_pbr('Brass', 'brass', 0.55)
M['rope'] = mat_pbr('Hemp Rope', 'rope')
M['deck'] = mat_pbr('Deck Wood', 'deck')
M['hull'] = mat_pbr('Hull Wood', 'hull')
M['cabin'] = mat_pbr('Cabin Wood', 'cabin')
M['cargo'] = mat_pbr('Cargo Wood', 'cargo')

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

M['glass'] = mat_plain('Lantern Glass', (1.0, 0.78, 0.45), 0.25, emit=(1.0, 0.66, 0.30), es=3.2)
M['window'] = mat_plain('Cabin Window', (0.10, 0.13, 0.14), 0.04)   # plain glass (the game makes it see-through)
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
add_tube('Keel', keel_pts, 0.075, M['hull'], coll('Gondola'), sides=6)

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
        add_tube(f'Strake_{f}_{sy}', pts, 0.032, M['hull'], coll('Gondola'), sides=5)

# gunwale cap and rub rail
for sy in (-1, 1):
    pts = []
    for i in range(40):
        u = 0.01 + 0.98 * i / 39
        y, z = hull_yz(u, sy * 1.0, 0.0)
        pts.append(V((hull_x(u), y, z)))
    add_tube(f'Gunwale_{sy}', pts, 0.095, M['hull'], coll('Gondola'), sides=8)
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
for bx in (-5.6, -3.6, -1.4, 0.8, 3.0, 5.2, 6.8):
    w = hull_w((bx - HULL_X0) / (HULL_X1 - HULL_X0)) - 0.05
    box(f'Deck_Beam_{bx}', (bx, 0, DECK_Z - 0.045), (0.14, 2 * w, 0.10), M['hull'], 0.01, coll('Gondola'))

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
    rail_posts.append(cyl(f'Rail_Post_{i}', (x, y, DECK_Z + 0.48), 0.038, 0.96, M['hull'], 'Z', 8, coll('Gondola')))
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
                add_tube(f'Rail_{zz}_{sy}_{ri}', pts, rr, M['hull'], coll('Gondola'), sides=6)
# bow rail across the point
bow_pts = []
for k in range(9):
    a = -1 + 2 * k / 8
    u = 0.965
    w = hull_w(u) - 0.16
    bow_pts.append(V((hull_x(u) - abs(a) * 0.5, a * w, DECK_Z + 0.96)))
add_tube('Rail_Bow', bow_pts, 0.045, M['hull'], coll('Gondola'), sides=6)

# ship's wheel on the foredeck: a pedestal, and the wheel itself facing aft toward the helmsman
# (axle fore-aft) with eight spokes that run out past the rim into turned hand grips
WHEEL_C = V((-0.62, 0.0, DECK_Z + 1.08))
box('Wheel_Pedestal', (-0.40, 0, DECK_Z + 0.52), (0.20, 0.24, 1.04), M['hull'], 0.02, coll('Gondola'))
box('Wheel_Pedestal_Foot', (-0.40, 0, DECK_Z + 0.05), (0.42, 0.44, 0.10), M['hull'], 0.02, coll('Gondola'))
box('Wheel_Pedestal_Cap', (-0.40, 0, DECK_Z + 1.08), (0.26, 0.30, 0.16), M['hull'], 0.02, coll('Gondola'))
cyl('Wheel_Axle', (-0.50, 0, WHEEL_C.z), 0.035, 0.22, M['iron'], 'X', 10, coll('Gondola'))
wparts = []
RIM_R = 0.40
ring_pts = []
for k in range(33):
    a = k / 32 * TAU
    ring_pts.append(V((WHEEL_C.x, WHEEL_C.y + math.cos(a) * RIM_R, WHEEL_C.z + math.sin(a) * RIM_R)))
wparts.append(add_tube('Wheel_Rim', ring_pts, 0.042, M['hull'], coll('Gondola'), sides=8))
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
    wparts.append(lathe(f'Wheel_Spoke_{k}', d, WHEEL_C, [(0.06, 0.020), (0.10, 0.026), (RIM_R - 0.02, 0.022), (RIM_R + 0.03, 0.024)], M['hull']))
    wparts.append(lathe(f'Wheel_Grip_{k}', d, WHEEL_C, [(RIM_R + 0.03, 0.022), (RIM_R + 0.06, 0.030), (RIM_R + 0.09, 0.034), (RIM_R + 0.13, 0.028),
                                                        (RIM_R + 0.16, 0.032), (RIM_R + 0.19, 0.026), (RIM_R + 0.205, 0.012)], M['deck']))
wparts.append(cyl('Wheel_Hub', WHEEL_C, 0.085, 0.14, M['brass'], 'X', 12, coll('Gondola')))
wparts.append(cyl('Wheel_Hub_Cap', WHEEL_C + V((-0.075, 0, 0)), 0.05, 0.03, M['brass'], 'X', 10, coll('Gondola')))
wheel = join(wparts, 'Ship_Wheel')
wheel.data.transform(Matrix.Translation(-WHEEL_C)); wheel.location = WHEEL_C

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
add_tube('Hull_Bowsprit', [V((HULL_X1 - 1.4, 0, DECK_Z + 0.75)), V((HULL_X1 + 2.9, 0, DECK_Z + 1.55))], 0.12, M['hull'], coll('Gondola'), sides=8)
cyl('Bowsprit_Cap', (HULL_X1 + 2.92, 0, DECK_Z + 1.56), 0.15, 0.12, M['iron_dark'], 'X', 10, coll('Gondola'))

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

# window frames on the outside
for sy in (-1, 1):
    for i, cx in enumerate(WIN_X):
        yy = sy * (CY + 0.01)
        box(f'WinFrame_T_{sy}_{i}', (cx, yy, WIN_Z1), (WIN_W + 0.12, 0.05, 0.06), M['cabin'], 0.008, coll('Cabin'))
        box(f'WinFrame_B_{sy}_{i}', (cx, yy, WIN_Z0), (WIN_W + 0.12, 0.05, 0.06), M['cabin'], 0.008, coll('Cabin'))
        box(f'WinFrame_L_{sy}_{i}', (cx - WIN_W / 2, yy, (WIN_Z0 + WIN_Z1) / 2), (0.06, 0.05, WIN_Z1 - WIN_Z0), M['cabin'], 0.008, coll('Cabin'))
        box(f'WinFrame_R_{sy}_{i}', (cx + WIN_W / 2, yy, (WIN_Z0 + WIN_Z1) / 2), (0.06, 0.05, WIN_Z1 - WIN_Z0), M['cabin'], 0.008, coll('Cabin'))
        box(f'WinMull_{sy}_{i}', (cx, yy, (WIN_Z0 + WIN_Z1) / 2), (0.045, 0.04, WIN_Z1 - WIN_Z0), M['cabin'], 0.005, coll('Cabin'))

# door frame and the open door
box('DoorFrame_L', (CX1 + 0.01, DOOR_Y0, CZ0 + DOOR_H / 2), (0.08, 0.07, DOOR_H + 0.06), M['cabin'], 0.01, coll('Cabin'))
box('DoorFrame_R', (CX1 + 0.01, DOOR_Y1, CZ0 + DOOR_H / 2), (0.08, 0.07, DOOR_H + 0.06), M['cabin'], 0.01, coll('Cabin'))
box('DoorFrame_T', (CX1 + 0.01, (DOOR_Y0 + DOOR_Y1) / 2, CZ0 + DOOR_H), (0.08, DOOR_Y1 - DOOR_Y0 + 0.14, 0.08), M['cabin'], 0.01, coll('Cabin'))
door_parts = []
door_parts.append(box('Door_Leaf', (CX1 + 0.05, DOOR_Y0 + 0.46, CZ0 + 1.0), (0.05, 0.90, 1.96), M['cabin'], 0.012, coll('Cabin')))
for zz in (0.25, 0.75, 1.25, 1.72):
    door_parts.append(box(f'Door_Batten_{zz}', (CX1 + 0.08, DOOR_Y0 + 0.46, CZ0 + zz), (0.02, 0.84, 0.10), M['hull'], 0.006, coll('Cabin')))
door_parts.append(box('Door_Window', (CX1 + 0.08, DOOR_Y0 + 0.46, CZ0 + 1.58), (0.02, 0.50, 0.34), M['window'], 0, coll('Cabin')))
door_parts.append(cyl('Door_Handle', (CX1 + 0.11, DOOR_Y0 + 0.80, CZ0 + 1.02), 0.035, 0.09, M['brass'], 'X', 8, coll('Cabin')))
door_parts.append(cyl('Door_Handle_In', (CX1 - 0.01, DOOR_Y0 + 0.80, CZ0 + 1.02), 0.035, 0.07, M['brass'], 'X', 8, coll('Cabin')))
for zz in (0.35, 1.65):   # strap hinges on the hinge edge
    door_parts.append(box(f'Door_Hinge_{zz}', (CX1 + 0.085, DOOR_Y0 + 0.17, CZ0 + zz), (0.012, 0.30, 0.05), M['iron_dark'], 0.003, coll('Cabin')))
door = join(door_parts, 'Cabin_Door')
# origin on the hinge line (the doorway's starboard jamb), so it swings about its edge, not its middle
HINGE = V((CX1 + 0.05, DOOR_Y0, CZ0 + 1.0))
door.data.transform(Matrix.Translation(-HINGE))
door.location = HINGE
door.rotation_euler = (0, 0, 0)

# roof, ceiling, beams
box('Cabin_Roof', ((CX0 + CX1) / 2, 0, CZ1 + 0.08), (CX1 - CX0 + 0.42, 2 * CY + 0.32, 0.16), M['cabin'], 0.02, coll('Cabin'))
box('Cabin_Ceiling', ((CX0 + CX1) / 2, 0, CZ1 - 0.02), (CX1 - CX0 - 0.06, 2 * CY - 0.08, 0.04), M['cabin'], 0, coll('Cabin'))
for bx in (-5.9, -4.5, -3.1, -1.7):
    box(f'Roof_Beam_{bx}', (bx, 0, CZ1 + 0.19), (0.12, 2 * CY + 0.30, 0.09), M['hull'], 0.01, coll('Cabin'))

# railed walk on the cabin roof (the stern castle)
for i, xr in enumerate([-6.25 + k * 0.8 for k in range(7)]):
    for sy in (-1, 1):
        cyl(f'Roof_Rail_Post_{i}_{sy}', (xr, sy * (CY + 0.08), CZ1 + 0.55), 0.035, 0.78, M['hull'], 'Z', 8, coll('Cabin'))
for sy in (-1, 1):
    add_tube(f'Roof_Rail_{sy}', [V((-6.3, sy * (CY + 0.08), CZ1 + 0.92)), V((-1.35, sy * (CY + 0.08), CZ1 + 0.92))], 0.04, M['hull'], coll('Cabin'), sides=6)
add_tube('Roof_Rail_Aft', [V((-6.3, -(CY + 0.08), CZ1 + 0.92)), V((-6.3, CY + 0.08, CZ1 + 0.92))], 0.04, M['hull'], coll('Cabin'), sides=6)

# a plain roof hatch (the glazed skylight was removed)
box('Roof_Hatch', (-4.05, 0, CZ1 + 0.22), (1.1, 0.95, 0.14), M['cabin'], 0.02, coll('Cabin'))
box('Roof_Hatch_Lid', (-4.05, 0, CZ1 + 0.31), (1.0, 0.85, 0.05), M['hull'], 0.01, coll('Cabin'))
cyl('Roof_Hatch_Ring', (-4.05, -0.3, CZ1 + 0.35), 0.06, 0.03, M['iron_dark'], 'Z', 10, coll('Cabin'))

# ---------------------------------------------------------------- interior
print('BUILDING INTERIOR')
INT = coll('Interior')
# table
box('Int_Table_Top', (-3.55, 0.55, 9.56), (1.05, 0.66, 0.06), M['cabin'], 0.012, INT)
for dx in (-0.44, 0.44):
    for dy in (-0.24, 0.24):
        box(f'Int_Table_Leg_{dx}_{dy}', (-3.55 + dx, 0.55 + dy, 9.27), (0.06, 0.06, 0.56), M['hull'], 0.006, INT)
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
        box(f'Int_Bench_Leg_{sy}_{dx}', (-3.55 + dx, y, 9.13), (0.08, 0.36, 0.36), M['hull'], 0.006, INT)

# bunk in the stern
box('Int_Bunk_Frame', (-5.45, -0.35, 9.32), (1.30, 1.02, 0.12), M['cabin'], 0.012, INT)
for dx in (-0.58, 0.58):
    for dy in (-0.44, 0.44):
        box(f'Int_Bunk_Leg_{dx}_{dy}', (-5.45 + dx, -0.35 + dy, 9.15), (0.09, 0.09, 0.26), M['hull'], 0.006, INT)
box('Int_Mattress', (-5.45, -0.35, 9.45), (1.22, 0.94, 0.16), M['linen'], 0.03, INT)
box('Int_Blanket', (-5.30, -0.35, 9.55), (0.90, 0.96, 0.06), M['cloth'], 0.02, INT)
box('Int_Pillow', (-5.92, -0.35, 9.56), (0.34, 0.70, 0.14), M['linen'], 0.05, INT)

# stove and flue
cyl('Int_Stove', (-5.55, 0.95, 9.24), 0.27, 0.72, M['iron'], 'Z', 14, INT)
cyl('Int_Stove_Top', (-5.55, 0.95, 9.62), 0.28, 0.05, M['iron_dark'], 'Z', 14, INT)
box('Int_Stove_Door', (-5.55, 0.95 - 0.27, 9.20), (0.20, 0.03, 0.24), M['dark'], 0, INT)
cyl('Int_Stove_Pipe', (-5.55, 0.95, 10.45), 0.085, 1.65, M['iron'], 'Z', 10, INT)
cyl('Int_Stove_Pipe_Cap', (-5.55, 0.95, 11.10), 0.14, 0.08, M['iron_dark'], 'Z', 10, INT)
box('Int_Coal_Box', (-5.75, 0.35, DECK_Z + 0.18), (0.38, 0.34, 0.36), M['hull'], 0.01, INT)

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
box('Int_Chest', (-2.05, -0.92, DECK_Z + 0.23), (0.72, 0.46, 0.46), M['hull'], 0.012, INT)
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
            parts.append(box(f'{name}_RailX_{dz}_{dy}', (0, dy * (s / 2 - b / 2), dz), (s + 0.01, b, b), M['hull'], 0.004, PROP))
        for dx in (-1, 1):
            parts.append(box(f'{name}_RailY_{dz}_{dx}', (dx * (s / 2 - b / 2), 0, dz), (b, s + 0.01, b), M['hull'], 0.004, PROP))
    for dz in (s * 0.28, s * 0.72):
        parts.append(box(f'{name}_Brace_{dz}', (0, -s / 2 - 0.005, dz), (s * 0.92, 0.02, 0.075), M['hull'], 0.003, PROP))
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
def lantern(name, loc, chain_len, parent=None):
    LANTERNS.append((name, V(loc), chain_len))
    parts = []
    top = -chain_len
    parts.append(add_tube(name + '_Chain', [(0, 0, 0), (0, 0, top + 0.20)], 0.014, M['iron'], COLL, sides=5))
    parts.append(cyl(name + '_Ring', (0, 0, top + 0.24), 0.065, 0.03, M['brass'], 'Z', 10, COLL))
    parts.append(cyl(name + '_Cap', (0, 0, top + 0.17), 0.27, 0.09, M['iron'], 'Z', 8, COLL, r2=0.11))
    parts.append(cyl(name + '_CapTop', (0, 0, top + 0.18), 0.055, 0.06, M['iron'], 'Z', 8, COLL))
    h = 0.46; w = 0.195
    for dx in (-w, w):
        for dy in (-w, w):
            parts.append(box(f'{name}_Post_{dx}_{dy}', (dx, dy, top - h / 2), (0.035, 0.035, h), M['iron'], 0.004, COLL))
    parts.append(box(name + '_Glass', (0, 0, top - h / 2), (2 * w - 0.03, 2 * w - 0.03, h - 0.03), M['glass'], 0, COLL))
    parts.append(cyl(name + '_Base', (0, 0, top - h - 0.02), 0.25, 0.07, M['iron'], 'Z', 8, COLL, r2=0.19))
    parts.append(cyl(name + '_Foot', (0, 0, top - h - 0.08), 0.11, 0.05, M['iron'], 'Z', 8, COLL))
    ob = join(parts, name)
    ob.location = loc
    if parent: ob.parent = parent
    return ob

# bow lantern on a bridle from the nose spike
# bow lantern on a hook under the bowsprit's iron cap
BOW_EYE = V((HULL_X1 + 2.80, 0, DECK_Z + 1.40))
cyl('Bow_Lamp_Hook', BOW_EYE + V((0, 0, 0.06)), 0.018, 0.12, M['iron'], 'Z', 6, coll('Gondola'))
lantern('Lantern_Bow', BOW_EYE, 0.55)

# outriggers and their lanterns
OUTRIG = []
for sy, side in ((-1, 'Starboard'), (1, 'Port')):
    y0 = sy * 1.86
    y1 = sy * 3.45
    add_tube(f'Outrigger_{side}_Beam', [(-2.55, y0, 8.42), (-2.55, y1, 8.42)], 0.075, M['hull'], coll('Details'), sides=8)
    add_tube(f'Outrigger_{side}_Brace', [(-1.25, y0 * 0.98, 9.10), (-2.50, y1 * 0.92, 8.45)], 0.045, M['hull'], coll('Details'), sides=6)
    add_tube(f'Outrigger_{side}_Brace2', [(-3.75, y0 * 0.98, 9.10), (-2.62, y1 * 0.92, 8.45)], 0.045, M['hull'], coll('Details'), sides=6)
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
MOVING = ['Cabin_Door', 'Ship_Wheel', 'Propeller']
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
        export([o], os.path.join(OUT_DIR, {'Cabin_Door': 'door', 'Ship_Wheel': 'wheel', 'Propeller': 'propeller'}[n] + '.glb'), images=False)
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
        'lanterns': [{'name': n, 'eye': to3(e), 'chain': round(c, 3)} for n, e, c in LANTERNS],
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
    shot(cam, 'cabin', (-1.9, 0.05, 10.35), (-5.4, 0.15, 9.85), 22, (1200, 800))
    shot(cam, 'front', (70, 0, 15), (0, 0, 13.2), 70)
    shot(cam, 'back', (-74, 4, 16), (0, 0, 13.4), 70)
    shot(cam, 'deck', (6.2, 0.0, 10.15), (-2.6, 0.15, 9.55), 26, (1200, 800))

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
