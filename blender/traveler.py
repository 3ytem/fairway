"""
Fairway - the Traveler.

Builds the player character in Blender from code: model, materials, rig, skin weights,
authored animation clips, and exports public/models/traveler.glb for Three.js.

Run headless:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/traveler.py -- [export] [render] [poses]

Conventions (Blender, Z up): the character faces -Y, its left side is +X, 1 unit = 1 m.
glTF export turns this into Y up with the character facing +Z.
"""
import bpy, bmesh, math, sys, os, random
from mathutils import Vector, Matrix, Euler, Quaternion, noise
from mathutils.bvhtree import BVHTree

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['export', 'render']
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_GLB = os.path.join(ROOT, 'public', 'models', 'traveler.glb')
PREV = os.path.join(ROOT, 'blender', 'preview')
os.makedirs(PREV, exist_ok=True)
random.seed(7)
V = Vector
TAU = math.tau

# ---------------------------------------------------------------- scene reset
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30

# ---------------------------------------------------------------- materials
MATS = {}
def mat(name, color, rough=0.8, metal=0.0, emit=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if emit:
        for key in ('Emission Color', 'Emission'):
            if key in bsdf.inputs:
                bsdf.inputs[key].default_value = (*emit, 1)
                break
        if 'Emission Strength' in bsdf.inputs:
            bsdf.inputs['Emission Strength'].default_value = 1.0
    MATS[name] = m
    return m

def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)

mat('M_Coat',      srgb('#34505a'), 0.92)   # deep teal-indigo wool
mat('M_Cape',      srgb('#3b5a63'), 0.92)
mat('M_Scarf',     srgb('#8e3a25'), 0.95)   # madder red
mat('M_Leather',   srgb('#6a442a'), 0.62)
mat('M_LeatherDk', srgb('#3a271a'), 0.55)
mat('M_Trousers',  srgb('#4b4838'), 0.95)
mat('M_Felt',      srgb('#6f604c'), 0.95)
mat('M_Skin',      srgb('#b07c5c'), 0.62)
mat('M_Eye',       srgb('#4a3624'), 0.2)
mat('M_EyeWhite',  srgb('#d9d0c2'), 0.25)
mat('M_Pupil',     srgb('#0b0806'), 0.1)
mat('M_Hair',      srgb('#3b291c'), 0.85)
mat('M_Canvas',    srgb('#a99a77'), 0.95)
mat('M_Blanket',   srgb('#8a7458'), 0.97)
mat('M_Wood',      srgb('#6e4c2f'), 0.7)
mat('M_Brass',     srgb('#b48c48'), 0.35, 1.0)
mat('M_Lens',      srgb('#1d2a2c'), 0.05, 0.3)
mat('M_Glass',     srgb('#f3c983'), 0.1, 0.0, emit=srgb('#ffb45a'))
mat('M_Sole',      srgb('#241a13'), 0.8)
mat('M_CloakRed',  srgb('#8a2a1e'), 0.95)   # the long traveller's cloak
mat('M_CloakOchre', srgb('#b78a42'), 0.95)  # the mantle
mat('M_CloakBand', srgb('#d6a446'), 0.6)    # woven band along a hem
mat('M_CloakGrand', srgb('#e9e2d6'), 0.95)  # the grand cloak: pale undyed wool (the game dyes it)

# ---------------------------------------------------------------- skeleton (rest pose)
S = {+1: 'L', -1: 'R'}
B = {}  # name -> (head, tail, parent, deform)
def bone(n, h, t, p=None, deform=True): B[n] = (V(h), V(t), p, deform)

bone('root', (0, 0, 0), (0, 0.25, 0), None, False)
bone('hips', (0, 0.0, 0.975), (0, 0.0, 1.06), 'root')
bone('spine', (0, 0.0, 1.06), (0, 0.005, 1.24), 'hips')
bone('chest', (0, 0.005, 1.24), (0, 0.01, 1.445), 'spine')
bone('neck', (0, 0.012, 1.465), (0, 0.004, 1.585), 'chest')
bone('head', (0, 0.004, 1.585), (0, 0.0, 1.80), 'neck')
for s, L in S.items():
    bone(f'shoulder.{L}', (s * 0.03, 0.0, 1.425), (s * 0.172, 0.012, 1.44), 'chest')
    bone(f'upper_arm.{L}', (s * 0.184, 0.012, 1.428), (s * 0.243, 0.03, 1.148), f'shoulder.{L}')
    bone(f'forearm.{L}', (s * 0.243, 0.03, 1.148), (s * 0.268, 0.0, 0.905), f'upper_arm.{L}')
    bone(f'hand.{L}', (s * 0.268, 0.0, 0.905), (s * 0.276, -0.012, 0.735), f'forearm.{L}')
    bone(f'thigh.{L}', (s * 0.094, 0.0, 0.93), (s * 0.1, -0.015, 0.505), 'hips')
    bone(f'shin.{L}', (s * 0.1, -0.015, 0.505), (s * 0.104, 0.028, 0.088), f'thigh.{L}')
    bone(f'foot.{L}', (s * 0.104, 0.028, 0.088), (s * 0.108, -0.098, 0.026), f'shin.{L}')
    bone(f'toe.{L}', (s * 0.108, -0.098, 0.026), (s * 0.11, -0.172, 0.022), f'foot.{L}')
bone('skirt_B', (0, 0.13, 0.98), (0, 0.205, 0.48), 'hips')
# the coat skirt's front panels hang from their own bones: the game makes them follow the thighs only partway and
# keeps them out of whatever is in front (a ladder, a wall) instead of dragging the cloth through it
for s_, L_ in ((1, 'L'), (-1, 'R')):
    bone(f'skirt_F.{L_}', (s_ * 0.085, -0.10, 0.98), (s_ * 0.11, -0.17, 0.48), 'hips')
# cloak physics: a chain down the back below the pack, and a panel at each side (springs in the game)
bone('cloak_1', (0, 0.19, 0.98), (0, 0.21, 0.70), 'hips')
bone('cloak_2', (0, 0.21, 0.70), (0, 0.23, 0.42), 'cloak_1')
for s_, L_ in ((1, 'L'), (-1, 'R')):
    bone(f'cloak_S.{L_}', (s_ * 0.24, 0.03, 1.0), (s_ * 0.30, 0.05, 0.45), 'hips')
bone('pack', (0, 0.27, 1.12), (0, 0.27, 1.42), 'chest')
bone('lantern', (0.232, 0.265, 1.335), (0.232, 0.265, 1.215), 'pack')
# scarf tail chain: from the back of the neck, over the pack top, down behind it
SCARF_PATH = [V((0.0, 0.085, 1.555)), V((0.0, 0.22, 1.565)), V((0.0, 0.40, 1.52)),
              V((0.0, 0.455, 1.36)), V((0.0, 0.465, 1.16))]
for i in range(4):
    bone(f'scarf_{i + 1}', SCARF_PATH[i], SCARF_PATH[i + 1], 'neck' if i == 0 else f'scarf_{i}')

def bhead(n): return B[n][0]
def btail(n): return B[n][1]

# ---------------------------------------------------------------- geometry helpers
PARTS = []  # (object, weight_rule)

def new_obj(name, bm, material, rule, mods=()):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    me.materials.append(MATS[material])
    for p in me.polygons:
        p.use_smooth = True
    for m in mods:
        kind = m[0]
        if kind == 'sub':
            md = ob.modifiers.new('sub', 'SUBSURF'); md.levels = m[1]; md.render_levels = m[1]
        elif kind == 'solid':
            md = ob.modifiers.new('solid', 'SOLIDIFY'); md.thickness = m[1]; md.offset = m[2] if len(m) > 2 else -1
            md.use_even_offset = True
        elif kind == 'bevel':
            md = ob.modifiers.new('bevel', 'BEVEL'); md.width = m[1]; md.segments = m[2]
    apply_mods(ob)
    PARTS.append((ob, rule))
    return ob

def apply_mods(ob):
    bpy.context.view_layer.objects.active = ob
    for md in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=md.name)

def ring_pts(c, ax, ay, rx, ry, n, a0=0.0, a1=TAU, closed=True, e=2.0, rfun=None):
    pts = []
    cnt = n if closed else n + 1
    for j in range(cnt):
        a = a0 + (a1 - a0) * j / n
        ca, sa = math.cos(a), math.sin(a)
        if e != 2.0:
            ca = math.copysign(abs(ca) ** (2 / e), ca)
            sa = math.copysign(abs(sa) ** (2 / e), sa)
        k = rfun(a) if rfun else 1.0
        pts.append(c + ax * (rx * ca * k) + ay * (ry * sa * k))
    return pts

def loft(rings, closed=True, cap0=False, cap1=False, uvs=(1.0, 1.0), flip_check=None):
    """rings: list of point lists (same count). Returns bmesh with UVs (u around, v along)."""
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('UVMap')
    n = len(rings[0])
    vs = [[bm.verts.new(p) for p in r] for r in rings]
    seg = n if closed else n - 1
    # cumulative length for v
    vlen = [0.0]
    for i in range(1, len(rings)):
        d = sum((rings[i][j] - rings[i - 1][j]).length for j in range(n)) / n
        vlen.append(vlen[-1] + d)
    for i in range(len(rings) - 1):
        for j in range(seg):
            j2 = (j + 1) % n
            f = bm.faces.new((vs[i][j], vs[i][j2], vs[i + 1][j2], vs[i + 1][j]))
            uvq = [(j / seg, vlen[i]), ((j + 1) / seg, vlen[i]), ((j + 1) / seg, vlen[i + 1]), (j / seg, vlen[i + 1])]
            for lp, uv in zip(f.loops, uvq):
                lp[uvl].uv = (uv[0] * uvs[0], uv[1] * uvs[1])
    for cap, idx in ((cap0, 0), (cap1, len(rings) - 1)):
        if cap:
            c = sum(rings[idx], V()) / n
            cv = bm.verts.new(c)
            for j in range(seg):
                j2 = (j + 1) % n
                f = bm.faces.new((vs[idx][j], vs[idx][j2], cv))
                for lp in f.loops:
                    lp[uvl].uv = (0.5, 0.5)
    bm.normal_update()
    orient_outward(bm, rings)
    return bm

def orient_outward(bm, rings):
    """Flip all faces if most normals point toward their ring's centre."""
    centers = [sum(r, V()) / len(r) for r in rings]
    allc = sum(centers, V()) / len(centers)
    score = 0.0
    for f in bm.faces:
        fc = f.calc_center_median()
        # nearest ring centre (axis point)
        c = min(centers, key=lambda q: (q - fc).length)
        score += f.normal.dot(fc - c)
    if score < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    bm.normal_update()

def perp_frame(d, hint=V((0, -1, 0))):
    d = d.normalized()
    a = hint - d * hint.dot(d)
    if a.length < 1e-4:
        a = V((1, 0, 0)) - d * d.x
    a.normalize()
    b = d.cross(a)
    return a, b  # a ~ hint direction, b sideways

def tube(path, radii, n=12, hint=V((0, -1, 0)), cap0=False, cap1=False, ry_scale=1.0, rfun=None, e=2.0):
    """Tube along polyline path. radii: list (per point) or float. Parallel-transported frames."""
    if not isinstance(radii, (list, tuple)):
        radii = [radii] * len(path)
    rings = []
    a_prev = None
    for i, p in enumerate(path):
        if i == 0: d = path[1] - path[0]
        elif i == len(path) - 1: d = path[-1] - path[-2]
        else: d = (path[i + 1] - path[i - 1])
        d.normalize()
        if a_prev is None:
            a, b = perp_frame(d, hint)
        else:
            a = a_prev - d * a_prev.dot(d); a.normalize(); b = d.cross(a)
        a_prev = a
        rf = (lambda ang, i=i: rfun(ang, i / (len(path) - 1))) if rfun else None
        rings.append(ring_pts(p, b, a, radii[i], radii[i] * ry_scale, n, rfun=rf, e=e))
    return loft(rings, True, cap0, cap1)

def lathe(profile, center, n=16, rfun=None):
    """profile: list of (r, z) bottom->top; ring around Z axis at center."""
    rings = []
    for r, z in profile:
        rings.append(ring_pts(center + V((0, 0, z)), V((1, 0, 0)), V((0, 1, 0)), max(r, 1e-4), max(r, 1e-4), n, rfun=rfun))
    return loft(rings, True, False, False)

def rbox(center, size, rot=Matrix.Identity(3)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    uvl = bm.loops.layers.uv.new('UVMap')
    for v in bm.verts:
        v.co = center + rot @ V((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    for f in bm.faces:
        n = f.normal
        for lp in f.loops:
            p = lp.vert.co
            if abs(n.z) > 0.5: lp[uvl].uv = (p.x * 3, p.y * 3)
            elif abs(n.x) > 0.5: lp[uvl].uv = (p.y * 3, p.z * 3)
            else: lp[uvl].uv = (p.x * 3, p.z * 3)
    bm.normal_update()
    return bm

def sphere(c, r, seg=12, rings=8, scale=(1, 1, 1)):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r)
    bm.loops.layers.uv.new('UVMap')
    for v in bm.verts:
        v.co = c + V((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2]))
    bm.normal_update()
    return bm

def ribbon_on(bvh, path, width, thick, offset=0.006, n_up=None):
    """Flat strap lying on a surface. path points are snapped to the surface (bvh) + offset."""
    pts, nors = [], []
    for p in path:
        loc, nor, _, _ = bvh.find_nearest(p)
        if loc is None:
            loc, nor = p, (n_up or V((0, 0, 1)))
        pts.append(loc + nor * (offset + thick * 0.5)); nors.append(nor)
    rings = []
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        nr = nors[i]
        w = d.cross(nr).normalized()
        nr = w.cross(d).normalized()
        hw, ht = width / 2, thick / 2
        rings.append([p + w * hw + nr * ht, p - w * hw + nr * ht, p - w * hw - nr * ht, p + w * hw - nr * ht])
    return loft(rings, True, True, True)

def bvh_of(*objs):
    bm = bmesh.new()
    for ob in objs:
        tmp = bmesh.new(); tmp.from_mesh(ob.data); tmp.transform(ob.matrix_world)
        me = bpy.data.meshes.new('tmp'); tmp.to_mesh(me); tmp.free()
        bm.from_mesh(me); bpy.data.meshes.remove(me)
    t = BVHTree.FromBMesh(bm)
    bm.free()
    return t

def clamp(x, a=0.0, b=1.0): return max(a, min(b, x))
def smooth(a, b, x):
    t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t)
def mix(a, b, t): return a + (b - a) * t

# ---------------------------------------------------------------- body: head, eyes, hair
def head_rf(z):
    # (rx, ry_front, ry_back) per height
    table = [(1.535, .050, .054, .058), (1.575, .053, .060, .062), (1.605, .060, .080, .072), (1.635, .067, .090, .086),
             (1.665, .072, .093, .094), (1.695, .075, .090, .099), (1.725, .077, .094, .102), (1.755, .076, .090, .100),
             (1.782, .067, .078, .088), (1.802, .048, .056, .064), (1.815, .022, .026, .030)]
    for i in range(len(table) - 1):
        if table[i][0] <= z <= table[i + 1][0]:
            t = (z - table[i][0]) / (table[i + 1][0] - table[i][0])
            return [mix(table[i][k], table[i + 1][k], t) for k in (1, 2, 3)]
    return table[-1][1:]

EYE = {s: V((s * 0.0315, -0.0805, 1.700)) for s in (1, -1)}
HC = V((0, 0.006, 1.676))           # centre of the skull
def gz(x, z, x0, z0, sx, sz): return math.exp(-((x - x0) / sx) ** 2 - ((z - z0) / sz) ** 2)
FRONT = [(1.545, 0.030), (1.562, 0.058), (1.578, 0.074), (1.600, 0.079), (1.625, 0.084), (1.66, 0.088), (1.70, 0.090), (1.735, 0.089), (1.77, 0.082), (1.80, 0.062)]
def front_at(z):
    if z <= FRONT[0][0]: return FRONT[0][1]
    for i in range(len(FRONT) - 1):
        if FRONT[i][0] <= z <= FRONT[i + 1][0]:
            t = (z - FRONT[i][0]) / (FRONT[i + 1][0] - FRONT[i][0]); t = t * t * (3 - 2 * t)
            return mix(FRONT[i][1], FRONT[i + 1][1], t)
    return FRONT[-1][1]
def head_point(dx, dy, dz):
    """the sculpted head: a skull with a face built on its front - brow, sockets, cheekbones, a real nose, lips,
    chin and jaw - as the surface point in direction (dx, dy, dz) from the centre"""
    ax = 0.0745; ay = 0.090 if dy < 0 else 0.101; az = 0.140 if dz > 0 else 0.122
    p = V((HC.x + dx * ax, HC.y + dy * ay, HC.z + dz * az))
    zr = p.z - HC.z
    if dy > 0: p.y = HC.y + (p.y - HC.y) * (1 - 0.32 * smooth(-0.02, -0.11, zr))
    p.x *= 1 - 0.26 * smooth(-0.015, -0.115, zr) * smooth(0.25, -0.6, dy)
    fr = smooth(0.15, -0.55, dy)
    if fr > 0:
        wx = max(0.0, 1 - (abs(p.x) / (0.074 - 0.012 * smooth(1.64, 1.56, p.z))) ** 3) ** (1 / 3)
        target = HC.y - front_at(p.z) * wx
        if p.y > target: p.y = mix(p.y, target, fr)
    if dy < 0.2:
        x, z, f = p.x, p.z, smooth(0.2, -0.3, dy)
        d = 0.0
        for s in (1, -1):
            d -= 0.0055 * gz(x, z, s * 0.031, 1.722, 0.026, 0.0075)
            d += 0.0075 * gz(x, z, s * 0.0315, 1.700, 0.0135, 0.0105)
            d -= 0.0045 * gz(x, z, s * 0.052, 1.668, 0.016, 0.014)
            d += 0.0035 * gz(x, z, s * 0.046, 1.632, 0.016, 0.014)
            d += 0.004 * gz(x, z, s * 0.064, 1.725, 0.012, 0.02)
            d -= 0.0085 * gz(x, z, s * 0.0145, 1.645, 0.0068, 0.0062)
            d += 0.003 * gz(x, z, s * 0.0245, 1.611, 0.004, 0.004)          # the corners of the mouth
            d -= 0.0018 * gz(x, z, s * 0.03, 1.625, 0.006, 0.02)
        if 1.636 < z < 1.712:
            zt = (1.712 - z) / (1.712 - 1.652)
            prof = 0.0075 + 0.023 * min(1.0, zt) ** 1.5 if z > 1.652 else 0.0305 * smooth(1.636, 1.652, z) ** 0.8
            wid = 0.0066 + 0.006 * min(1.0, zt)
            d -= prof * math.exp(-(x / wid) ** 4)
            d += 0.004 * gz(x, z, 0.0, 1.640, 0.012, 0.0035)
        d += 0.0016 * gz(x, z, 0.0, 1.630, 0.0035, 0.007)
        d -= 0.0088 * gz(x, z, 0.0, 1.6195, 0.020, 0.0052)
        d -= 0.0092 * gz(x, z, 0.0, 1.6035, 0.018, 0.0058)
        d += 0.0058 * gz(x, z, 0.0, 1.6115, 0.023, 0.0016)
        d += 0.0045 * gz(x, z, 0.0, 1.591, 0.018, 0.0045)
        d -= 0.008 * gz(x, z, 0.0, 1.575, 0.017, 0.010)
        d += 0.006 * smooth(1.74, 1.80, z)
        p.y += d * f
    for s in (1, -1):
        if p.x * s > 0:
            p.x += s * (0.0062 * gz(p.y, p.z, -0.05, 1.672, 0.025, 0.014) + 0.004 * gz(p.y, p.z, 0.0, 1.598, 0.03, 0.014))
    return p
def head_rings(nr=44, nc=56, off=None):
    rings = []
    for i in range(nr + 1):
        lat = math.pi * (0.02 + 0.96 * i / nr)
        ring = []
        for j in range(nc):
            lon = TAU * j / nc
            dx, dy, dz = math.sin(lat) * math.cos(lon), math.sin(lat) * math.sin(lon), math.cos(lat)
            q = head_point(dx, dy, dz)
            if off: q = q + (q - HC).normalized() * off(q, dx, dy, dz)
            ring.append(q)
        rings.append(ring)
    return rings
def head_rf(z):
    """(rx, ry_front, ry_back) of the head at height z - for the parts built round it"""
    lat = math.acos(max(-1, min(1, (z - HC.z) / (0.14 if z > HC.z else 0.122))))
    side = head_point(math.sin(lat), 0, math.cos(lat)); fr = head_point(0, -math.sin(lat), math.cos(lat)); bk = head_point(0, math.sin(lat), math.cos(lat))
    return [abs(side.x), abs(fr.y - HC.y), abs(bk.y - HC.y)]

def build_head():
    bm = loft(head_rings(), True, True, True)
    new_obj('Head', bm, 'M_Skin', ('rigid', 'head'), [('sub', 1)])
    rings = []
    for k, z in enumerate((1.45, 1.50, 1.55, 1.60, 1.64)):
        rings.append([V((0.05 * math.cos(a), 0.016 + (0.05 if math.sin(a) > 0 else 0.046) * math.sin(a) - 0.008 * smooth(1.55, 1.62, z), z)) for a in [TAU * j / 20 for j in range(20)]])
    def nrule(p):
        k = smooth(1.52, 1.6, p.z)
        return [('head', k), ('neck', 1 - k)]
    new_obj('Neck', loft(rings, True), 'M_Skin', ('func', nrule), [('sub', 1)])
    for s, e in EYE.items():
        c = e + V((0, 0.0085, 0))
        new_obj(f'Eye.{S[s]}', sphere(c, 0.0108, 12, 9), 'M_EyeWhite', ('rigid', 'head'))
        # iris and pupil sit on the front of the eyeball, looking slightly down the road ahead
        fwd = V((s * -0.12, -1, -0.08)).normalized()
        iris = c + fwd * 0.0096
        new_obj(f'Iris.{S[s]}', sphere(iris, 0.0052, 10, 6, (1, 0.35, 1)), 'M_Eye', ('rigid', 'head'))
        new_obj(f'Pupil.{S[s]}', sphere(iris + fwd * 0.0018, 0.0024, 8, 5, (1, 0.3, 1)), 'M_Pupil', ('rigid', 'head'))
        # upper eyelid: a skin hood over the top of the eye, a little squint
        lid = []
        for k in range(7):
            u = k / 6
            ang = math.radians(-70 + 140 * u)
            lid.append(c + V((math.sin(ang) * 0.0125, -math.cos(ang) * 0.0125 - 0.001, 0.0045 + 0.0035 * math.cos(ang * 0.8))))
        new_obj(f'Lid.{S[s]}', tube(lid, [0.0026, 0.0034, 0.0038, 0.0038, 0.0038, 0.0034, 0.0026], n=6, hint=V((0, 0, 1)), cap0=True, cap1=True), 'M_Skin', ('rigid', 'head'))
        lower = [c + V((s * -0.011, -0.006, -0.008)), c + V((0, -0.0095, -0.0105)), c + V((s * 0.011, -0.006, -0.0075))]
        new_obj(f'LowLid.{S[s]}', tube(lower, [0.0016, 0.0022, 0.0016], n=5, cap0=True, cap1=True), 'M_Skin', ('rigid', 'head'))
        brow = [e + V((s * -0.016, -0.007, 0.0145)), e + V((s * -0.004, -0.0105, 0.0195)), e + V((s * 0.009, -0.0095, 0.0205)), e + V((s * 0.019, -0.004, 0.0165))]
        new_obj(f'Brow.{S[s]}', tube(brow, [0.0032, 0.0042, 0.0038, 0.0022], n=6, cap0=True, cap1=True, ry_scale=0.55), 'M_Hair', ('rigid', 'head'))
    for s_ in (1, -1):
        # an ear: a shell with a rolled rim (helix) round the top and back, a lobe, the bowl in the middle
        c = V((s_ * 0.0735, 0.014, 1.684)); out = V((s_ * 0.95, 0.3, 0.0)).normalized(); up = V((0, 0.18, 1)).normalized(); fw = up.cross(out).normalized() * s_
        def ep(a, k):
            r = (0.0155 if math.sin(a) > -0.2 else 0.0125) * k; h = 0.031 * k
            return c + fw * (math.cos(a) * r) + up * (math.sin(a) * h)
        rings = [[ep(TAU * j / 20, k) + out * (0.006 * (1 - k)) for j in range(20)] for k in (1.0, 0.75, 0.45)]
        bm = loft(rings, True, False, True)
        new_obj(f'Ear.{S[s_]}', bm, 'M_Skin', ('rigid', 'head'), [('sub', 1), ('solid', 0.004, 1)])
        rim = [ep(a, 1.0) + out * 0.004 for a in [math.radians(x) for x in range(-160, 100, 20)]]
        new_obj(f'EarRim.{S[s_]}', tube(rim, [0.0028, 0.0034, 0.004, 0.0042, 0.0042, 0.004, 0.0038, 0.0036, 0.0034, 0.0032, 0.003, 0.0028, 0.0024], n=6, cap0=True, cap1=True), 'M_Skin', ('rigid', 'head'))
        new_obj(f'EarLobe.{S[s_]}', sphere(c + fw * 0.003 - up * 0.025 + out * 0.003, 0.0065, 8, 6, (1, 1, 1.2)), 'M_Skin', ('rigid', 'head'))
    # hair over the scalp: back from a hairline over the forehead and temples, down to the nape, clumped
    def hair_mask(q, dx, dy, dz):
        front = smooth(-0.2, -0.75, dy)
        line = 1.772 + 0.04 * abs(dx) - 0.004
        side_line = 1.665
        lo = mix(side_line, line, front) if dy < 0.1 else mix(1.6, side_line, smooth(0.7, 0.1, dy))
        return q.z > lo
    hr = head_rings(36, 48, off=lambda q, dx, dy, dz: 0.0075 + 0.003 * noise.noise(V((dx * 9, dy * 9, dz * 14))) + 0.002 * math.sin(math.atan2(dy, dx) * 14 + dz * 6))
    hm = head_rings(36, 48)
    bmh = bmesh.new(); vs = [[bmh.verts.new(p) for p in r] for r in hr]
    for i in range(len(hr) - 1):
        for j in range(48):
            j2 = (j + 1) % 48
            lat = math.pi * (0.02 + 0.96 * (i + 0.5) / 36); lon = TAU * (j + 0.5) / 48
            dx, dy, dz = math.sin(lat) * math.cos(lon), math.sin(lat) * math.sin(lon), math.cos(lat)
            if hair_mask(hm[i][j], dx, dy, dz): bmh.faces.new((vs[i][j], vs[i][j2], vs[i + 1][j2], vs[i + 1][j]))
    top = bmh.verts.new(HC + V((0, 0.0, 0.148)))
    for j in range(48): bmh.faces.new((vs[0][(j + 1) % 48], vs[0][j], top))
    bmesh.ops.delete(bmh, geom=[v for v in bmh.verts if not v.link_faces], context='VERTS')
    bmh.normal_update(); bmesh.ops.recalc_face_normals(bmh, faces=bmh.faces)
    new_obj('HairCap', bmh, 'M_Hair', ('rigid', 'head'), [('sub', 1), ('solid', 0.004, 1)])
    # shaggy band at the back/sides under the hat brim
    rings = []
    for k, z in enumerate([1.6, 1.64, 1.685, 1.73, 1.765]):
        rx, ryf, ryb = head_rf(z)
        pts = []
        for j in range(19):
            a = math.radians(-22 + 224 * j / 18)  # sides and back, temples left bare
            ca, sa = math.cos(a), math.sin(a)
            off = 0.009 + 0.005 * noise.noise(V((ca * 4, sa * 4, z * 30))) + 0.004 * max(0.0, -sa)
            p = V(((rx + off) * ca, HC.y + (ryb + off) * sa, z))
            if k == 0:  # ragged lower edge
                p.z += 0.012 * noise.noise(V((j * 0.9, 0, 3)))
            pts.append(p)
        rings.append(pts)
    bm = loft(rings, False)
    new_obj('Hair', bm, 'M_Hair', ('rigid', 'head'), [('sub', 1), ('solid', 0.006, 1)])
build_head()

# ---------------------------------------------------------------- hat
def build_hat():
    base_z = 1.748
    def crown_rf(a, t):
        # front pinch crease toward the top
        f = max(0.0, -math.sin(a)) ** 3
        return 1.0 - 0.13 * f * t
    prof = []
    for i in range(8):
        t = i / 7
        prof.append((t, base_z + 0.115 * math.sin(t * math.pi / 2) ** 0.9, (1 - 0.18 * t ** 2.2)))
    rings = []
    for t, z, k in prof:
        rings.append(ring_pts(V((0, 0.006, z)), V((1, 0, 0)), V((0, 1, 0)), 0.104 * k, 0.122 * k, 28,
                              rfun=lambda a, t=t: crown_rf(a, t)))
    # top dent
    top = ring_pts(V((0, 0.012, base_z + 0.103)), V((1, 0, 0)), V((0, 1, 0)), 0.05, 0.065, 28)
    rings.append(top)
    bm = loft(rings, True, False, True)
    new_obj('HatCrown', bm, 'M_Felt', ('rigid', 'head'), [('sub', 1), ('solid', 0.006, -1)])
    # band
    rings = [ring_pts(V((0, 0.006, base_z + dz)), V((1, 0, 0)), V((0, 1, 0)), 0.1075 - dz * 0.05, 0.1255 - dz * 0.05, 28) for dz in (0.002, 0.03)]
    bm = loft(rings, True)
    new_obj('HatBand', bm, 'M_Leather', ('rigid', 'head'), [('solid', 0.004, 1)])
    # brass goggles pushed up onto the hat band, front-left
    for k, dx in enumerate((-0.036, 0.036)):
        cx = 0.018 + dx
        ang = math.atan2(cx, 0.125)
        cpos = V((math.sin(ang) * 0.111, -math.cos(ang) * 0.121 + 0.006, base_z + 0.05))
        nrm = V((math.sin(ang), -math.cos(ang), 0.12)).normalized()
        a1, b1 = perp_frame(nrm, V((0, 0, 1)))
        rim = [cpos - nrm * 0.004, cpos + nrm * 0.012]
        new_obj(f'GoggleRim{k}', tube(rim, [0.022, 0.022], n=14, hint=V((0, 0, 1)), cap0=False, cap1=False), 'M_Brass', ('rigid', 'head'), [('solid', 0.003, 1)])
        new_obj(f'GoggleLens{k}', sphere(cpos + nrm * 0.01, 0.0195, 12, 6, (1, 1, 0.6)), 'M_Lens', ('rigid', 'head'))
    bridge = [V((-0.0, -0.128, base_z + 0.052)), V((0.018, -0.132, base_z + 0.055)), V((0.036, -0.128, base_z + 0.052))]
    new_obj('GoggleBridge', tube(bridge, 0.0035, n=6), 'M_Brass', ('rigid', 'head'))
    # brim: droops front and back, slightly rolled up at the sides, with a soft wave
    rings = []
    for i, rr in enumerate([0.0, 0.25, 0.5, 0.75, 1.0]):
        pts = []
        for j in range(40):
            a = TAU * j / 40
            ca, sa = math.cos(a), math.sin(a)
            rx = mix(0.103, 0.295, rr); ry = mix(0.121, 0.31, rr)
            z = base_z + 0.006 - rr ** 1.6 * ((0.03 if sa > 0 else 0.016) * sa * sa - 0.014 * ca * ca) - 0.006 * rr * math.sin(5 * a + 1.3) * rr
            pts.append(V((rx * ca, 0.006 + ry * sa, z)))
        rings.append(pts)
    bm = loft(rings, True)
    new_obj('HatBrim', bm, 'M_Felt', ('rigid', 'head'), [('sub', 1), ('solid', 0.009, 0)])
build_hat()
HAT_NAMES = {'HatCrown', 'HatBand', 'HatBrim', 'GoggleRim0', 'GoggleRim1', 'GoggleLens0', 'GoggleLens1', 'GoggleBridge'}

# ---------------------------------------------------------------- scarf (neck wrap + mask)
def build_scarf():
    rings = []
    nr = 9
    for i in range(nr):
        t = i / (nr - 1)
        pts = []
        for j in range(32):
            a = TAU * j / 32
            ca, sa = math.cos(a), math.sin(a)
            front = max(0.0, -sa) ** 1.4
            z = mix(1.47, 1.545, t) + 0.012 * t * front - 0.02 * (1 - t) * max(0, sa)
            rx = 0.098 + 0.014 * math.sin(t * math.pi) + 0.006 * noise.noise(V((ca * 3, sa * 3, t * 5)))
            ry = 0.104 + 0.016 * math.sin(t * math.pi) + 0.006 * noise.noise(V((ca * 3 + 9, sa * 3, t * 5)))
            # wrap bands
            band = 0.006 * math.sin(t * math.pi * 3.0 + a * 0.5)
            rx += band; ry += band
            rx *= 0.86 + 0.06 * t; ry *= 0.84 + 0.06 * t
            pts.append(V(((rx) * ca, 0.002 + ry * sa, z)))
        rings.append(pts)
    bm = loft(rings, True)
    def rule(p):
        hz = smooth(1.58, 1.65, p.z)
        return [('head', 0.25 + 0.75 * hz), ('neck', (1 - hz) * 0.8), ('chest', (1 - hz) * 0.2)]
    new_obj('ScarfWrap', bm, 'M_Scarf', ('func', rule), [('sub', 1), ('solid', 0.016, 1)])
    # knot bulge at the back-left where the tail leaves
    new_obj('ScarfKnot', sphere(V((0.03, 0.098, 1.52)), 0.045, 12, 8, (1.2, 0.8, 0.9)), 'M_Scarf', ('rigid', 'neck'), [('sub', 1)])
    # tail: a flat, slightly twisting ribbon following the scarf chain, frayed at the end
    pts = []
    for i in range(len(SCARF_PATH) - 1):
        for k in range(4):
            pts.append(SCARF_PATH[i].lerp(SCARF_PATH[i + 1], k / 4))
    pts.append(SCARF_PATH[-1])
    # smooth corners
    sm = [pts[0]] + [(pts[i - 1] + pts[i] * 2 + pts[i + 1]) / 4 for i in range(1, len(pts) - 1)] + [pts[-1]]
    sm[0] = sm[0] + V((0.0, -0.01, 0))
    rings = []
    for i, p in enumerate(sm):
        t = i / (len(sm) - 1)
        d = (sm[min(i + 1, len(sm) - 1)] - sm[max(i - 1, 0)]).normalized()
        side = V((1, 0, 0))
        up = d.cross(side).normalized()
        tw = 0.25 * math.sin(t * 3.0)
        side = (side * math.cos(tw) + up * math.sin(tw)).normalized()
        up = d.cross(side).normalized()
        w = mix(0.085, 0.13, smooth(0.0, 0.25, t))
        pr = []
        for j in range(7):
            u = j / 6 - 0.5
            q = p + side * (u * w) + up * (0.008 * math.cos(u * math.pi) + 0.006 * math.sin(u * 9 + t * 7))
            if i == len(sm) - 1:
                q += d * (0.035 * (j % 2))  # fringe
            pr.append(q)
        rings.append(pr)
    bm = loft(rings, False)
    new_obj('ScarfTail', bm, 'M_Scarf', ('chain', ['neck', 'scarf_1', 'scarf_2', 'scarf_3', 'scarf_4']), [('sub', 1), ('solid', 0.012, 0)])
build_scarf()
# no head: he is an empty coat with a mask where the face would be (the game builds the mask, src/player/mask.js);
# the hat rides above where the head was. The skull, face, ears, hair and neck are not built.
_HEADLESS = ('Head', 'Neck', 'Eye', 'Iris', 'Pupil', 'Lid', 'LowLid', 'Brow', 'Ear', 'EarRim', 'EarLobe', 'HairCap', 'Hair')
for ob, _r in list(PARTS):
    if ob.name.split('.')[0] in _HEADLESS:
        PARTS.remove((ob, _r)); bpy.data.objects.remove(ob)

# ---------------------------------------------------------------- coat body + skirt
def coat_dims(z):
    table = [(1.43, .178, .118, .122), (1.36, .182, .122, .128), (1.28, .176, .126, .126), (1.17, .164, .118, .118),
             (1.06, .152, .112, .114), (0.97, .168, .118, .122), (0.86, .192, .132, .142), (0.72, .222, .152, .168),
             (0.58, .252, .172, .192), (0.47, .275, .186, .212)]
    for i in range(len(table) - 1):
        z0, z1 = table[i][0], table[i + 1][0]
        if z1 <= z <= z0:
            t = (z0 - z) / (z0 - z1)
            return [mix(table[i][k], table[i + 1][k], t) for k in (1, 2, 3)]
    return table[0][1:] if z > table[0][0] else table[-1][1:]

COAT_TOP, WAIST, HEM = 1.43, 0.985, 0.47
def build_coat():
    # upper body (closed tube)
    zs = [COAT_TOP - (COAT_TOP - WAIST) * i / 8 for i in range(9)]
    n = 32
    rings = []
    for z in zs:
        w, df, db = coat_dims(z)
        pts = []
        for j in range(n):
            a = TAU * j / n
            ca, sa = math.cos(a), math.sin(a)
            d = df if sa < 0 else db
            r = 1.0 + 0.004 * noise.noise(V((ca * 3, sa * 3, z * 9)))
            pts.append(V((w * ca * r, 0.004 + d * sa * r, z)))
        rings.append(pts)
    bm = loft(rings, True)
    def upper_rule(p):
        t = smooth(1.02, 1.30, p.z)
        sh = smooth(1.30, 1.42, p.z) * smooth(0.10, 0.17, abs(p.x))
        side = 'L' if p.x > 0 else 'R'
        return [('chest', t * (1 - sh)), ('spine', (1 - t) * 0.75), ('hips', (1 - t) * 0.25), (f'shoulder.{side}', t * sh)]
    new_obj('CoatUpper', bm, 'M_Coat', ('func', upper_rule), [('sub', 1)])

    # skirt: open at the front (gap widens toward hem), back vent splits below VENT
    VENT = 0.63
    rows = 10
    cols = 34  # even: column cols//2 is the back centre
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
    grid = []
    for i in range(rows + 1):
        z = WAIST + 0.015 - (WAIST + 0.015 - HEM) * i / rows
        t = clamp((WAIST - z) / (WAIST - HEM))
        w, df, db = coat_dims(z)
        gapF = math.radians(2 + 16 * clamp(t) ** 1.2)
        gapB = math.radians(4.0 * smooth(VENT, VENT - 0.08, z))
        row = []
        for j in range(cols + 1):
            u = j / cols
            a0, a1 = -math.pi / 2 + gapF, 3 * math.pi / 2 - gapF
            a = mix(a0, a1, u)
            ca, sa = math.cos(a), math.sin(a)
            d = df if sa < 0 else db
            folds = 1.0 + (0.035 * math.sin(a * 9 + 0.7) + 0.02 * math.sin(a * 17 + 2.1)) * t ** 1.3
            folds += 0.01 * noise.noise(V((ca * 2, sa * 2, z * 4)))
            p = V((w * ca * folds, 0.004 + d * sa * folds, z))
            if i == rows:
                p.z += 0.012 * math.sin(a * 5 + 0.4)  # uneven hem
            row.append(p)
        # back vent: duplicate the centre vertex below the vent
        grid.append(row)
    verts = []
    mid = cols // 2
    for i, row in enumerate(grid):
        z = row[0].z
        split = z < VENT
        vr = []
        for j, p in enumerate(row):
            vr.append(bm.verts.new(p))
        extra = None
        if split:
            q = row[mid].copy()
            extra = bm.verts.new(q)
            # pull the two vent edges apart a little
            vr[mid].co.x += 0.006
            extra.co.x -= 0.006
        verts.append((vr, extra))
    for i in range(rows):
        for j in range(cols):
            (r0, e0), (r1, e1) = verts[i], verts[i + 1]
            def pick(r, e, k):
                if k == mid and e is not None and j >= mid:  # right half uses the duplicate
                    return e
                return r[k]
            a = pick(r0, e0, j); b = pick(r0, e0, j + 1); c = pick(r1, e1, j + 1); d = pick(r1, e1, j)
            if len({a, b, c, d}) < 4: continue
            f = bm.faces.new((a, b, c, d))
            for lp, uv in zip(f.loops, [(j / cols, i / rows), ((j + 1) / cols, i / rows), ((j + 1) / cols, (i + 1) / rows), (j / cols, (i + 1) / rows)]):
                lp[uvl].uv = (uv[0] * 3, uv[1] * 2)
    bm.normal_update()
    # make normals point outward
    sc = sum(f.normal.dot(V((f.calc_center_median().x, f.calc_center_median().y, 0))) for f in bm.faces)
    if sc < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    def skirt_rule(p):
        t = clamp((WAIST - p.z) / (WAIST - HEM))
        back = smooth(-0.02, 0.12, p.y)
        side = clamp(0.5 + p.x / 0.22)
        legk = t ** 1.2 * mix(0.85, 0.35, back)
        wl, wr = legk * side, legk * (1 - side)
        wb = t * back * 0.5
        wh = max(0.0, 1 - wl - wr - wb)
        return [('hips', wh), ('skirt_F.L', wl), ('skirt_F.R', wr), ('skirt_B', wb)]
    new_obj('CoatSkirt', bm, 'M_Coat', ('func', skirt_rule), [('sub', 1), ('solid', 0.011, 1)])
    # front facing strip (lapels / button placket on the upper body)
    for s in (1, -1):
        pts = [V((s * 0.012, -0.124, 1.40)), V((s * 0.014, -0.128, 1.26)), V((s * 0.012, -0.118, 1.10)), V((s * 0.01, -0.114, 1.0))]
        bm = tube(pts, 0.0035, n=6, cap0=True, cap1=True)
        new_obj(f'Placket.{S[s]}', bm, 'M_LeatherDk', ('func', upper_rule))
    # buttons
    for k, z in enumerate((1.36, 1.27, 1.18, 1.09)):
        w, df, db = coat_dims(z)
        new_obj(f'Button{k}', sphere(V((-0.035, -df - 0.006, z)), 0.009, 8, 6, (1, 0.5, 1)), 'M_Brass', ('func', upper_rule))
build_coat()

# ---------------------------------------------------------------- cape (shoulder capelet)
def build_cape():
    rows = 9
    rings = []
    for i in range(rows):
        t = i / (rows - 1)
        z = mix(1.50, 1.09, t)
        pts = []
        for j in range(40):
            a = TAU * j / 40
            ca, sa = math.cos(a), math.sin(a)
            # follows the shoulder slope from the collar to the shoulder point, then drapes
            sh = smooth(1.50, 1.395, z)
            rx = 0.104 + 0.150 * sh + 0.032 * smooth(1.395, 1.09, z)
            ryf = 0.098 + 0.066 * smooth(1.50, 1.38, z) + 0.022 * smooth(1.38, 1.09, z)
            ryb = 0.104 + 0.072 * smooth(1.50, 1.38, z) + 0.024 * smooth(1.38, 1.09, z)
            ry = ryf if sa < 0 else ryb
            folds = 1 + (0.03 * math.sin(a * 11 + 1.0) + 0.018 * math.sin(a * 6 + 0.3)) * t ** 1.5
            zz = z
            if i == rows - 1:
                zz += 0.012 * math.sin(a * 7 + 0.9)
            # the sides hang a touch lower over the arms
            zz -= 0.018 * (abs(ca) ** 2) * smooth(0.25, 1.0, t)
            pts.append(V((rx * ca * folds, 0.006 + ry * sa * folds, zz)))
        rings.append(pts)
    bm = loft(rings, True)
    def rule(p):
        t = smooth(1.42, 1.15, p.z)
        side = 'L' if p.x > 0 else 'R'
        sidek = smooth(0.12, 0.26, abs(p.x)) * t * 0.55
        return [('chest', 1 - sidek), (f'upper_arm.{side}', sidek * 0.8), (f'shoulder.{side}', sidek * 0.2)]
    ob = new_obj('Cape', bm, 'M_Cape', ('func', rule), [('sub', 1), ('solid', 0.012, 1)])
    # stand-up collar under the scarf
    rings = [ring_pts(V((0, 0.006, z)), V((1, 0, 0)), V((0, 1, 0)), r, r * 1.08, 24) for z, r in ((1.47, 0.1), (1.535, 0.102))]
    new_obj('Collar', loft(rings, True), 'M_Cape', ('rigid', 'chest'), [('solid', 0.01, 1)])
    return ob
CAPE = build_cape()

# ---------------------------------------------------------------- cloak variants (the game swaps them; the capelet is the default)
def build_cloak(name, z_hem, mat, band_mat, flare=1.0, wrap=False, hood=False):
    """A cloak from the collar down to z_hem. wrap=False: it covers the shoulders and hangs down the back behind
    the arms (between the body and the pack); wrap=True: it goes all the way round, open only in a slit at the
    front, its sides riding on the arms. Rounded shoulders (an ease-out curve from the collar, no corner).
    Spring bones swing the back (cloak_1, cloak_2) and the sides (cloak_S.L/R); a woven band runs along the hem."""
    rows, cols = 18, 48
    grid = []
    for i in range(rows + 1):
        t = i / rows
        z = mix(1.52, z_hem, t)
        if wrap: cover = math.radians(mix(168, 160, smooth(1.4, z_hem, z)) - 8 * smooth(1.0, z_hem, z))
        else: cover = math.radians(mix(165, 84, smooth(1.47, 1.28, z)) + 12 * smooth(1.0, z_hem, z) * flare)
        u = clamp((1.52 - z) / 0.17); sh = 1 - (1 - u) ** 2.2          # rounded shoulder: ease-out from the collar
        if z > 1.30:
            rx = 0.11 + 0.165 * sh; ryb = 0.11 + 0.08 * sh; ryf = 0.10 + 0.07 * sh
        else:
            w, df, db = coat_dims(max(z, HEM))
            k = smooth(1.30, z_hem, z)
            rx = mix(0.275, (0.32 if wrap else 0.30) + 0.06 * flare, k)
            if wrap: rx = max(rx, 0.345 + 0.03 * smooth(1.2, 0.9, z))   # room for the hands hanging at the sides
            else: rx = max(rx, (0.335 + 0.03 * smooth(1.15, 0.9, z)) * smooth(1.32, 1.18, z) + rx * (1 - smooth(1.32, 1.18, z)))
            ryb = mix(0.17, 0.19 + 0.06 * flare, k) if z < 0.95 else max(db + 0.045, 0.165)
            ryf = mix(0.17, 0.22 + 0.04 * flare, k) if wrap else 0.12
        row = []
        for j in range(cols + 1):
            a = math.pi / 2 + mix(-cover, cover, j / cols)
            ca, sa = math.cos(a), math.sin(a)
            folds = 1 + (0.035 * math.sin(a * 9 + 0.5) + 0.02 * math.sin(a * 15 + 1.7)) * t ** 1.2
            ry = ryb if sa > 0 else ryf
            zz = z + (0.012 * math.sin(a * 6 + 0.8) if i == rows else 0) - 0.02 * abs(ca) * t
            row.append(V((rx * ca * folds, 0.006 + ry * sa * folds, zz)))
        grid.append(row)
    def mesh(r0, r1, off=0.0):
        bm = bmesh.new()
        vs = [[bm.verts.new(p + V((p.x, p.y - 0.006, 0)).normalized() * off) for p in row] for row in grid[r0:r1 + 1]]
        for i in range(len(vs) - 1):
            for j in range(cols):
                bm.faces.new((vs[i][j], vs[i][j + 1], vs[i + 1][j + 1], vs[i + 1][j]))
        bm.normal_update()
        sc = sum(f.normal.dot(V((f.calc_center_median().x, f.calc_center_median().y - 0.006, 0))) for f in bm.faces)
        if sc < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
        return bm
    def rule(p):
        side = 'L' if p.x > 0 else 'R'
        top = 1 - smooth(1.36, 1.05, p.z)
        sidek = smooth(0.12, 0.27, abs(p.x)) * smooth(1.46, 1.25, p.z) * 0.5 * top
        back = smooth(0.0, 0.12, p.y)
        front = smooth(0.0, -0.1, p.y)
        lat = smooth(0.14, 0.27, abs(p.x)) * (1 - back) * (1 - front * 0.7)
        # the back: down the spring chain below the pack
        wc1 = back * smooth(1.02, 0.78, p.z) * (1 - smooth(0.74, 0.52, p.z)) * 0.85
        wc2 = back * smooth(0.74, 0.46, p.z) * 0.9
        # the sides swing on their own; on a wrapping cloak they also ride on the arms higher up
        ws = lat * smooth(1.05, 0.55, p.z) * 0.8
        # the sides ride on the arms (a swinging arm carries the cloth with it instead of going through it)
        warm = lat * smooth(1.42, 1.3, p.z) * (1 - smooth(0.95, 0.8, p.z)) * (0.55 if wrap else 0.4)
        # the front of a wrapping cloak: over the knees, like the coat skirt
        wf = (front * smooth(1.0, 0.55, p.z) * 0.8) if wrap else 0.0
        wch = top ** 1.5 * (1 - sidek)
        wh = max(0.0, 1 - wch - sidek - wc1 - wc2 - ws - warm - wf)
        return [('chest', wch), (f'upper_arm.{side}', sidek * 0.8 + warm), (f'shoulder.{side}', sidek * 0.2), ('hips', wh),
                ('cloak_1', wc1), ('cloak_2', wc2), (f'cloak_S.{side}', ws), (f'skirt_F.{side}', wf)]
    names = [new_obj(name, mesh(0, rows), mat, ('func', rule), [('sub', 1), ('solid', 0.012, 1)]).name,
             new_obj(name + '_Band', mesh(rows - 2, rows, 0.004), band_mat, ('func', rule), [('sub', 1), ('solid', 0.006, 1)]).name]
    own = list(names)
    if hood:
        # the hood, down: a soft roll behind the neck falling to a point between the shoulder blades
        HOODS[name] = {'down': [], 'up': build_hood_up(name, mat, band_mat)}
        names = HOODS[name]['down']
        path = [V((0.13 * math.cos(a), 0.02 + 0.17 * math.sin(a), 1.47 + 0.03 * math.sin(a))) for a in [0.05 + (math.pi - 0.1) * k / 11 for k in range(12)]]
        names.append(new_obj(name + '_HoodRoll', tube(path, [0.035, 0.05, 0.062, 0.07, 0.074, 0.076, 0.076, 0.074, 0.07, 0.062, 0.05, 0.035], n=12), mat, ('rigid', 'chest'), [('sub', 1)]).name)
        tail = [V((0, 0.19, 1.47)), V((0, 0.205, 1.40)), V((0, 0.21, 1.33)), V((0, 0.205, 1.27))]
        names.append(new_obj(name + '_HoodPoint', tube(tail, [0.075, 0.06, 0.035, 0.008], n=12, cap1=True, ry_scale=0.45, hint=V((1, 0, 0))), mat, ('rigid', 'chest'), [('sub', 1)]).name)
        return own
    return names

HOODS = {}
def build_hood_up(name, mat, band_mat):
    """the hood, up: a deep cowl round the head (room for the hair and ears inside), open in front round the
    face, drawn back to a soft point at the top behind, falling over the shoulders into the collar, with a rolled
    hem round the opening. The hat comes off when it goes up (the game hides it)."""
    zs = [1.43, 1.47, 1.51, 1.55, 1.59, 1.63, 1.67, 1.70, 1.73, 1.76, 1.785, 1.81, 1.83, 1.845, 1.856, 1.862]
    def open_half(z):     # half-angle of the face opening at the front
        return math.radians(mix(22, 64, smooth(1.5, 1.6, z)) * (1 - smooth(1.72, 1.835, z)) + 1)
    def dome(z, r):       # rounded over the top of the head
        return r * math.sqrt(max(0.0, 1 - ((z - 1.70) / 0.163) ** 2)) if z > 1.70 else r
    def radii(z):
        rx = dome(z, mix(0.17, 0.114, smooth(1.43, 1.58, z)) + 0.004 * smooth(1.6, 1.7, z)) + 0.004
        ryb = dome(z, mix(0.16, 0.132, smooth(1.43, 1.58, z))) + 0.004
        ryf = dome(z, mix(0.15, 0.114, smooth(1.43, 1.58, z))) + 0.004
        return rx, ryf, ryb
    rings, nc = [], 40
    for z in zs:
        o = open_half(z); rx, ryf, ryb = radii(z)
        ring = []
        for j in range(nc + 1):
            a = -math.pi / 2 + o + (TAU - 2 * o) * j / nc
            ca, sa = math.cos(a), math.sin(a)
            ry = ryf if sa < 0 else ryb
            fold = 1 + 0.025 * math.sin(a * 7 + z * 40) * smooth(1.6, 1.45, z)
            # the hood's point, falling at the back of the head
            pk = 0.04 * smooth(1.66, 1.78, z) * (1 - smooth(1.8, 1.86, z)) * max(0.0, sa) ** 6
            ring.append(V((rx * ca * fold, HC.y + ry * sa * fold + pk, z - 0.03 * max(0.0, sa) ** 6 * smooth(1.76, 1.84, z))))
        rings.append(ring)
    bm = loft(rings, False, False, False)
    def rule(p):
        k = smooth(1.53, 1.62, p.z)
        return [('head', k), ('neck', (1 - k) * 0.6), ('chest', (1 - k) * 0.4)]
    up = [new_obj(name + '_HoodUp', bm, mat, ('func', rule), [('sub', 1), ('solid', 0.012, 1)]).name]
    edge = [r[0] for r in rings[2:]] [::-1] + [r[-1] for r in rings[2:]]
    edge = [p + V((0, -0.004, 0)) for p in edge]
    up.append(new_obj(name + '_HoodHem', tube(edge, 0.011, n=7), band_mat, ('func', rule), [('sub', 1)]).name)
    return up

CLOAKS = {
    'capelet': ['Cape', 'Collar'],
    'cloak': build_cloak('Cloak_Long', 0.40, 'M_CloakRed', 'M_CloakBand', 1.0, hood=True) + ['Collar'],
    'mantle': build_cloak('Cloak_Mantle', 0.96, 'M_CloakOchre', 'M_LeatherDk', 0.4) + ['Collar'],
    'grand': build_cloak('Cloak_Grand', 0.34, 'M_CloakGrand', 'M_CloakBand', 1.2, wrap=True, hood=True) + ['Collar'],
}

# ---------------------------------------------------------------- sleeves, gloves
def arm_path(s, a, b, k):
    return bhead(a).lerp(btail(a), k) if b is None else None

def build_arms():
    for s, L in S.items():
        sh = bhead(f'upper_arm.{L}') + V((-s * 0.028, 0, -0.012))
        el = bhead(f'forearm.{L}')
        wr = bhead(f'hand.{L}')
        path = [sh, sh.lerp(el, 0.33), sh.lerp(el, 0.66), el, el.lerp(wr, 0.33), el.lerp(wr, 0.66), wr + (wr - el).normalized() * -0.01]
        radii = [0.062, 0.062, 0.059, 0.056, 0.053, 0.052, 0.056]
        def rf(a, t):
            return 1 + 0.025 * math.sin(a * 5 + t * 9) * (1 - abs(t - 0.5) * 2) + 0.01 * noise.noise(V((math.cos(a), math.sin(a), t * 6)))
        bm = tube(path, radii, n=16, hint=V((-s, 0, 0)), rfun=rf)
        chain = ('chain', [f'shoulder.{L}', f'upper_arm.{L}', f'forearm.{L}'])
        new_obj(f'Sleeve.{L}', bm, 'M_Coat', chain, [('sub', 1)])
        # turned-back cuff
        d = (wr - el).normalized()
        cpath = [wr - d * 0.085, wr - d * 0.03, wr + d * 0.005]
        bm = tube(cpath, [0.061, 0.066, 0.068], n=16, hint=V((-s, 0, 0)))
        new_obj(f'Cuff.{L}', bm, 'M_Coat', ('chain', [f'forearm.{L}', f'hand.{L}']), [('sub', 1), ('solid', 0.007, 1)])
        build_glove(s, L)

def build_glove(s, L):
    W = bhead(f'hand.{L}')
    D = (btail(f'hand.{L}') - W).normalized()
    N = V((-s, 0, 0)); N = (N - D * N.dot(D)).normalized()          # palm faces the leg
    T = V((0, -1, 0)); T = (T - D * T.dot(D) - N * T.dot(N)).normalized()   # thumb side (forward)
    curl_axis = D.cross(N).normalized()                               # rotating D about this bends toward the palm
    rule = ('rigid', f'hand.{L}')
    # gauntlet: flared leather cuff over the sleeve
    g = [W - D * 0.085, W - D * 0.045, W - D * 0.012, W + D * 0.015]
    bm = tube(g, [0.064, 0.058, 0.046, 0.037], n=16, hint=N, rfun=lambda a, t: 1 + 0.03 * math.sin(a * 3 + 1) * (1 - t))
    new_obj(f'Gauntlet.{L}', bm, 'M_Leather', ('chain', [f'forearm.{L}', f'hand.{L}']), [('sub', 1), ('solid', 0.0045, 1)])
    # palm: slightly cupped, wider at the knuckles, thinner toward the fingers
    rings = []
    for dd, wd, th in [(0.0, 0.031, 0.02), (0.025, 0.039, 0.022), (0.055, 0.044, 0.021), (0.083, 0.045, 0.018), (0.098, 0.043, 0.014)]:
        c = W + D * (0.012 + dd)
        rings.append(ring_pts(c, T, N, wd, th, 16, e=2.6,
                              rfun=lambda a: 1.0 - 0.12 * max(0.0, math.sin(a)) ** 2))  # cup the palm side
    new_obj(f'Palm.{L}', loft(rings, True, True, True), 'M_Leather', rule, [('sub', 1)])
    # fingers: index..pinky; lengths per phalanx, relaxed curl cascading toward the pinky
    base = W + D * 0.104
    fingers = [  # side offset, widths, phalanx lengths, curl per joint (deg)
        (0.027, 0.0108, (0.038, 0.024, 0.019), (16, 34, 24)),
        (0.009, 0.0112, (0.042, 0.026, 0.02), (20, 40, 26)),
        (-0.009, 0.0106, (0.039, 0.024, 0.019), (24, 44, 28)),
        (-0.026, 0.0094, (0.031, 0.019, 0.016), (28, 48, 30)),
    ]
    for fi, (off, wdt, lens, curls) in enumerate(fingers):
        d = (D + T * off * 0.6).normalized()   # fingers converge slightly
        p0 = base + T * off - N * 0.002
        pts = [p0 - D * 0.016, p0]
        for ln, cu in zip(lens, curls):
            d = (Matrix.Rotation(math.radians(cu), 3, curl_axis) @ d).normalized()
            pts.append(pts[-1] + d * ln)
        rad = [wdt * 1.05, wdt, wdt * 0.96, wdt * 0.9, wdt * 0.8]
        new_obj(f'Finger{fi}.{L}', tube(pts, rad, n=8, hint=N, cap1=True, ry_scale=0.88), 'M_Leather', rule, [('sub', 1)])
        # knuckle on the back of the hand
        new_obj(f'Knuckle{fi}.{L}', sphere(p0 - N * 0.0055 - D * 0.006, wdt * 0.85, 8, 6, (1.0, 0.7, 0.7)), 'M_Leather', rule, [('sub', 1)])
    # thumb: from the heel of the palm, pointing along the index, two joints
    t0 = W + D * 0.03 + T * 0.026 + N * 0.01
    d = (D * 0.82 + T * 0.3 + N * 0.36).normalized()
    pts = [t0 - d * 0.01, t0]
    for ln, cu in ((0.03, 8), (0.026, 18), (0.021, 22)):
        d = (Matrix.Rotation(math.radians(cu), 3, curl_axis) @ d).normalized()
        d = (d - T * 0.08).normalized()
        pts.append(pts[-1] + d * ln)
    new_obj(f'Thumb.{L}', tube(pts, [0.0135, 0.013, 0.0118, 0.0106, 0.009], n=8, hint=N, cap1=True), 'M_Leather', rule, [('sub', 1)])
build_arms()

# ---------------------------------------------------------------- legs, boots
def build_legs():
    for s, L in S.items():
        hip, knee, ank = bhead(f'thigh.{L}'), bhead(f'shin.{L}'), bhead(f'foot.{L}')
        path = [hip + V((0, 0, 0.08)), hip, hip.lerp(knee, 0.5), knee, knee.lerp(ank, 0.3), knee.lerp(ank, 0.58)]
        radii = [0.11, 0.092, 0.077, 0.063, 0.062, 0.066]
        def rf(a, t):
            return 1 + 0.03 * math.sin(a * 4 + t * 12) * t + 0.012 * noise.noise(V((math.cos(a) * 2, math.sin(a) * 2, t * 5)))
        bm = tube(path, radii, n=16, hint=V((0, -1, 0)), rfun=rf)
        new_obj(f'Trouser.{L}', bm, 'M_Trousers', ('chain', ['hips', f'thigh.{L}', f'shin.{L}']), [('sub', 1)])
        # boot shaft with folded cuff
        top = knee.lerp(ank, 0.36)
        path = [top + V((0, 0, 0.012)), knee.lerp(ank, 0.55), knee.lerp(ank, 0.8), ank + V((0, 0.004, 0.012)), ank + V((0, 0.0, -0.03))]
        bm = tube(path, [0.066, 0.06, 0.054, 0.05, 0.052], n=16, hint=V((0, -1, 0)))
        new_obj(f'BootShaft.{L}', bm, 'M_LeatherDk', ('chain', [f'shin.{L}', f'foot.{L}']), [('sub', 1)])
        cuff = [top + V((0, 0, -0.035)), top + V((0, 0, 0.004)), top + V((0, 0, 0.022))]
        bm = tube(cuff, [0.07, 0.074, 0.071], n=16, hint=V((0, -1, 0)), rfun=lambda a, t: 1 + 0.02 * math.sin(a * 3))
        new_obj(f'BootCuff.{L}', bm, 'M_Leather', ('rigid', f'shin.{L}'), [('sub', 1), ('solid', 0.006, 1)])
        # foot: heel -> toe, cross-sections are rounded rectangles
        x = ank.x
        secs = [(0.068, 0.04, 0.05, 0.072), (0.05, 0.046, 0.055, 0.085), (0.0, 0.05, 0.05, 0.08), (-0.05, 0.05, 0.04, 0.06),
                (-0.1, 0.047, 0.033, 0.045), (-0.14, 0.042, 0.027, 0.035), (-0.175, 0.03, 0.02, 0.026), (-0.188, 0.012, 0.012, 0.022)]
        rings = []
        for y, hw, hh, cz in secs:
            c = V((x + s * 0.002, y, 0.018 + cz * 0.5))
            rings.append(ring_pts(c, V((1, 0, 0)), V((0, 0, 1)), hw, max(hh, cz * 0.5), 16, e=2.6))
        bm = loft(rings, True, True, True)
        def frule(p, L=L):
            t = smooth(-0.07, -0.11, p.y)
            up = smooth(0.09, 0.13, p.z)
            return [(f'foot.{L}', (1 - t) * (1 - up)), (f'toe.{L}', t * (1 - up)), (f'shin.{L}', up)]
        new_obj(f'Foot.{L}', bm, 'M_LeatherDk', ('func', frule), [('sub', 1)])
        # sole + heel block
        rings = []
        for y, hw in [(0.075, 0.038), (0.04, 0.046), (-0.02, 0.05), (-0.08, 0.05), (-0.14, 0.043), (-0.18, 0.03), (-0.196, 0.012)]:
            rings.append([V((x - hw - 0.004, y, 0.0)), V((x + hw + 0.004, y, 0.0)), V((x + hw + 0.004, y, 0.02)), V((x - hw - 0.004, y, 0.02))])
        new_obj(f'Sole.{L}', loft(rings, True, True, True), 'M_Sole', ('func', frule), [('bevel', 0.004, 1)])
        new_obj(f'Heel.{L}', rbox(V((x, 0.052, 0.012)), (0.044, 0.036, 0.013)), 'M_Sole', ('rigid', f'foot.{L}'), [('bevel', 0.004, 1)])
build_legs()

# ---------------------------------------------------------------- belt, satchel
def build_belt():
    coat = bpy.data.objects['CoatUpper']
    skirt = bpy.data.objects['CoatSkirt']
    bvh = bvh_of(coat, skirt)
    pts = []
    for j in range(41):
        a = TAU * j / 40
        w, df, db = coat_dims(1.0)
        pts.append(V((w * 1.3 * math.cos(a), (df if math.sin(a) < 0 else db) * 1.3 * math.sin(a), 1.0)))
    bm = ribbon_on(bvh, pts, 0.045, 0.008, 0.002)
    new_obj('Belt', bm, 'M_Leather', ('func', lambda p: [('hips', 0.6), ('spine', 0.4)]))
    w, df, db = coat_dims(1.0)
    bk = bmesh.new()
    new_obj('Buckle', rbox(V((0.0, -df - 0.016, 1.0)), (0.026, 0.006, 0.03)), 'M_Brass', ('rigid', 'hips'), [('bevel', 0.003, 1)])
    # satchel on the right hip, hanging from the belt
    c = V((-0.2, -0.03, 0.86))
    rot = Matrix.Rotation(math.radians(-14), 3, 'Y') @ Matrix.Rotation(math.radians(-8), 3, 'Z')
    new_obj('Satchel', rbox(c, (0.03, 0.09, 0.085), rot), 'M_Leather', ('func', lambda p: [('hips', 0.7), ('thigh.R', 0.3)]), [('bevel', 0.012, 2), ('sub', 1)])
    new_obj('SatchelFlap', rbox(c + rot @ V((-0.032, 0, 0.03)), (0.006, 0.092, 0.06), rot), 'M_LeatherDk', ('func', lambda p: [('hips', 0.7), ('thigh.R', 0.3)]), [('bevel', 0.004, 1)])
    hang = [V((-0.17, -0.06, 1.0)), V((-0.19, -0.06, 0.94))]
    new_obj('SatchelStrap', tube(hang, 0.006, n=6), 'M_LeatherDk', ('rigid', 'hips'))
    # small pouch at the front-left
    new_obj('Pouch', rbox(V((0.12, -0.115, 0.95)), (0.032, 0.022, 0.04), Matrix.Rotation(math.radians(30), 3, 'Z')), 'M_Leather', ('rigid', 'hips'), [('bevel', 0.008, 2)])
build_belt()

# ---------------------------------------------------------------- backpack: wooden frame, canvas bag, bedroll, map tube, lantern
def build_pack():
    rule = ('rigid', 'pack')
    # frame rails
    for s in (1, -1):
        rail = [V((s * 0.135, 0.205, 0.93)), V((s * 0.14, 0.2, 1.15)), V((s * 0.13, 0.205, 1.40)), V((s * 0.115, 0.22, 1.565))]
        new_obj(f'Rail{s}', tube(rail, 0.014, n=6, hint=V((0, 1, 0)), cap0=True, cap1=True), 'M_Wood', rule, [('sub', 1)])
        new_obj(f'Finial{s}', sphere(rail[-1] + V((0, 0, 0.012)), 0.018, 8, 6), 'M_Wood', rule)
    for z in (0.98, 1.24, 1.5):
        bar = [V((-0.14, 0.205, z)), V((0.14, 0.205, z))]
        new_obj(f'Bar{z}', tube(bar, 0.011, n=6, cap0=True, cap1=True), 'M_Wood', rule)
    # canvas bag: rounded box with bulging sides
    rings = []
    for i, z in enumerate([1.075, 1.1, 1.18, 1.28, 1.38, 1.455, 1.48]):
        t = i / 6
        bulge = math.sin(t * math.pi) ** 0.6
        hw = 0.135 + 0.025 * bulge; hd = 0.075 + 0.03 * bulge
        if i in (0, 6): hw -= 0.02; hd -= 0.02
        rings.append(ring_pts(V((0, 0.305, z)), V((1, 0, 0)), V((0, 1, 0)), hw, hd, 24, e=3.2,
                              rfun=lambda a, z=z: 1 + 0.015 * noise.noise(V((math.cos(a) * 3, math.sin(a) * 3, z * 8)))))
    new_obj('PackBag', loft(rings, True, True, True), 'M_Canvas', rule, [('sub', 1)])
    # flap
    rings = []
    for k, (y, z) in enumerate([(0.215, 1.488), (0.30, 1.505), (0.39, 1.49), (0.415, 1.42), (0.42, 1.34)]):
        rings.append([V((x, y + 0.004 * math.sin(x * 20), z)) for x in [-0.16 + 0.32 * j / 8 for j in range(9)]])
    new_obj('PackFlap', loft(rings, False), 'M_Leather', rule, [('sub', 1), ('solid', 0.008, 1)])
    for s in (1, -1):
        strap = [V((s * 0.07, 0.3, 1.51)), V((s * 0.07, 0.41, 1.47)), V((s * 0.07, 0.425, 1.32)), V((s * 0.07, 0.4, 1.2))]
        new_obj(f'PackStrap{s}', tube(strap, 0.0055, n=6, ry_scale=3.5, hint=V((1, 0, 0))), 'M_LeatherDk', rule)
        new_obj(f'PackBuckle{s}', rbox(V((s * 0.07, 0.43, 1.33)), (0.016, 0.004, 0.012)), 'M_Brass', rule)
        # side pocket
        new_obj(f'Pocket{s}', rbox(V((s * 0.175, 0.31, 1.2)), (0.025, 0.06, 0.07)), 'M_Canvas', rule, [('bevel', 0.015, 2), ('sub', 1)])
    # bedroll under the bag
    rings = []
    for k in range(9):
        x = -0.235 + 0.47 * k / 8
        r = 0.072 + (0.004 if k in (0, 8) else 0) - (0.012 if k in (2, 6) else 0)
        rings.append(ring_pts(V((x, 0.30, 1.0)), V((0, 1, 0)), V((0, 0, 1)), r, r * 0.95, 16))
    new_obj('Bedroll', loft(rings, True, True, True), 'M_Blanket', rule, [('sub', 1)])
    for x in (-0.14, 0.14):
        rings = [ring_pts(V((x + dx, 0.30, 1.0)), V((0, 1, 0)), V((0, 0, 1)), 0.064, 0.061, 16) for dx in (-0.012, 0.012)]
        new_obj(f'BedStrap{x}', loft(rings, True), 'M_LeatherDk', rule, [('solid', 0.006, 1)])
    # map tube on the right side, diagonal
    a, b = V((-0.205, 0.36, 1.05)), V((-0.17, 0.27, 1.6))
    new_obj('MapTube', tube([a, b], 0.034, n=14, cap0=True, cap1=True), 'M_Leather', rule)
    for p in (a, b):
        new_obj(f'TubeCap{p.z}', tube([p - (b - a).normalized() * 0.02, p + (b - a).normalized() * 0.012], 0.037, n=14, cap0=True, cap1=True), 'M_Brass', rule)
    # tin cup on the left side
    new_obj('Cup', lathe([(0.025, 0.0), (0.028, 0.05), (0.03, 0.055)], V((0.19, 0.33, 1.06)), 12), 'M_Brass', rule, [('solid', 0.002, 1)])
    # shoulder straps lying on the cape
    bvh = bvh_of(CAPE)
    for s in (1, -1):
        path = [V((s * 0.095, 0.2, 1.52)), V((s * 0.11, 0.08, 1.53)), V((s * 0.12, -0.06, 1.47)), V((s * 0.12, -0.15, 1.36)),
                V((s * 0.13, -0.17, 1.25)), V((s * 0.18, -0.12, 1.16))]
        bm = ribbon_on(bvh, path, 0.042, 0.007, 0.002)
        new_obj(f'ShoulderStrap.{S[s]}', bm, 'M_Leather', ('rigid', 'chest'))
        new_obj(f'StrapBuckle.{S[s]}', rbox(V((s * 0.125, -0.165, 1.3)) + V((0, -0.01, 0)), (0.02, 0.004, 0.016)), 'M_Brass', ('rigid', 'chest'))
    # lantern (own bone so it can swing)
    hook = bhead('lantern')
    lr = ('rigid', 'lantern')
    new_obj('LanternArm', tube([V((0.14, 0.22, 1.35)), V((0.2, 0.24, 1.36)), hook + V((0, 0, 0.004))], 0.005, n=6, cap0=True, cap1=True), 'M_Brass', ('rigid', 'pack'))
    new_obj('LanternRing', tube([hook + V((0, -0.012, 0)), hook + V((0, 0, 0.01)), hook + V((0, 0.012, 0))], 0.003, n=6), 'M_Brass', lr)
    c = hook - V((0, 0, 0.075))
    new_obj('LanternTop', lathe([(0.032, 0.0), (0.03, 0.012), (0.016, 0.03), (0.006, 0.05)], c + V((0, 0, 0.025)), 12), 'M_Brass', lr)
    new_obj('LanternGlass', lathe([(0.024, 0.0), (0.027, 0.03), (0.024, 0.055)], c - V((0, 0, 0.032)), 12), 'M_Glass', lr)
    new_obj('LanternBase', lathe([(0.02, 0.0), (0.032, 0.006), (0.032, 0.018), (0.028, 0.02)], c - V((0, 0, 0.052)), 12), 'M_Brass', lr)
    for k in range(4):
        a = TAU * k / 4 + 0.4
        q = V((math.cos(a) * 0.029, math.sin(a) * 0.029, 0))
        new_obj(f'LanternBar{k}', tube([c - V((0, 0, 0.034)) + q, c + V((0, 0, 0.026)) + q], 0.0025, n=5), 'M_Brass', lr)
build_pack()

# ---------------------------------------------------------------- armature
arm_data = bpy.data.armatures.new('TravelerRig')
arm = bpy.data.objects.new('TravelerRig', arm_data)
bpy.context.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for n, (h, t, p, d) in B.items():
    eb = arm_data.edit_bones.new(n)
    eb.head, eb.tail = h, t
    eb.use_deform = d
    dirv = (t - h).normalized()
    if abs(dirv.z) > 0.6 or abs(dirv.x) > 0.6:
        eb.align_roll(V((0, -1, 0)))   # Z axis forward for vertical and sideways bones
    else:
        eb.align_roll(V((0, 0, 1)))    # Z up for forward-pointing bones (feet, toes, scarf)
for n, (h, t, p, d) in B.items():
    if p:
        arm_data.edit_bones[n].parent = arm_data.edit_bones[p]
bpy.ops.object.mode_set(mode='OBJECT')

# ---------------------------------------------------------------- skin weights
def seg_dist(p, a, b):
    ab = b - a
    t = clamp((p - a).dot(ab) / max(ab.length_squared, 1e-9))
    return (p - (a + ab * t)).length

def weights_for(p, rule):
    kind = rule[0]
    if kind == 'rigid':
        return [(rule[1], 1.0)]
    if kind == 'func':
        return [(n, w) for n, w in rule[1](p) if w > 1e-4]
    if kind == 'chain':
        ws = []
        for n in rule[1]:
            d = seg_dist(p, bhead(n), btail(n))
            ws.append((n, 1.0 / (d ** 6 + 1e-12)))
        ws.sort(key=lambda x: -x[1])
        ws = ws[:3]
        tot = sum(w for _, w in ws)
        return [(n, w / tot) for n, w in ws if w / tot > 0.01]
    raise ValueError(kind)

for ob, rule in PARTS:
    groups = {}
    for v in ob.data.vertices:
        ws = weights_for(ob.matrix_world @ v.co, rule)
        tot = sum(w for _, w in ws) or 1.0
        for n, w in ws:
            if n not in groups:
                groups[n] = ob.vertex_groups.new(name=n)
            groups[n].add([v.index], w / tot, 'REPLACE')

# ---------------------------------------------------------------- join into one mesh
cloak_names = {n for v in CLOAKS.values() for n in v}
def join_named(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objs: ob.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = name; ob.data.name = name
    return ob
# the collar is shared: give each cloak its own copy before joining
for k in CLOAKS:
    if 'Collar' in CLOAKS[k] and k != 'capelet':
        src = bpy.data.objects['Collar']; cp = src.copy(); cp.data = src.data.copy(); cp.name = f'Collar_{k}'
        for md in src.modifiers: pass
        bpy.context.collection.objects.link(cp); CLOAKS[k] = [n if n != 'Collar' else cp.name for n in CLOAKS[k]]
hood_names = {n for h in HOODS.values() for n in h['down'] + h['up']}
body = join_named([ob for ob, _ in PARTS if ob.name not in cloak_names and ob.name not in HAT_NAMES and ob.name not in hood_names], 'Traveler')
cloak_meshes = {k: join_named([bpy.data.objects[n] for n in v], f'Cloak_{k}') for k, v in CLOAKS.items()}
cloak_meshes['__hat'] = join_named([bpy.data.objects[n] for n in HAT_NAMES], 'Hat')
HOOD_KEY = {'Cloak_Long': 'cloak', 'Cloak_Grand': 'grand'}
for nm, h in HOODS.items():
    k = HOOD_KEY[nm]
    cloak_meshes[f'__hd_{k}'] = join_named([bpy.data.objects[n] for n in h['down']], f'HoodDown_{k}')
    cloak_meshes[f'__hu_{k}'] = join_named([bpy.data.objects[n] for n in h['up']], f'HoodUp_{k}')

# vertex colour: baked ambient occlusion x dust toward the hem / boots
def bake_vertex_ao(ob, rays=20, dist=0.35):
    me = ob.data
    bm = bmesh.new(); bm.from_mesh(me); bm.normal_update()
    tree = BVHTree.FromBMesh(bm)
    dirs = []
    for k in range(rays):  # fibonacci hemisphere directions in tangent space
        z = 1 - (k + 0.5) / rays
        r = math.sqrt(max(0, 1 - z * z)); a = k * 2.399963
        dirs.append(V((r * math.cos(a), r * math.sin(a), z)))
    ao = [1.0] * len(bm.verts)
    for v in bm.verts:
        n = v.normal
        if n.length < 0.5: continue
        t1 = n.orthogonal().normalized(); t2 = n.cross(t1)
        hit = 0.0
        o = v.co + n * 0.002
        for d in dirs:
            w = (t1 * d.x + t2 * d.y + n * d.z)
            loc, _, _, dd = tree.ray_cast(o, w, dist)
            if loc is not None:
                hit += (1 - dd / dist) * d.z * 2
        ao[v.index] = clamp(1 - hit / rays * 1.6, 0.25, 1)
    bm.free()
    return ao

ao = bake_vertex_ao(body)
col = body.data.color_attributes.new('Col', 'BYTE_COLOR', 'POINT')
skin_i = [i for i, m in enumerate(body.data.materials) if m and m.name == 'M_Skin']
skin_v = set()
for pg in body.data.polygons:
    if pg.material_index in skin_i and pg.center.z > 1.45: skin_v.update(pg.vertices)
def face_tint(p):
    """the colour in a face: lips, flushed cheeks and nose, shadowed sockets, a day's stubble round the jaw"""
    t = V((1, 1, 1))
    def mul(c, k): return V((mix(1, c[0], k), mix(1, c[1], k), mix(1, c[2], k)))
    front = smooth(-0.02, -0.06, p.y)
    lips = (gz(p.x, p.z, 0, 1.6195, 0.019, 0.005) + gz(p.x, p.z, 0, 1.6035, 0.017, 0.0055)) * front
    t = mul((1.18, 0.78, 0.8), min(1, lips))
    for s_ in (1, -1):
        t = V((a * b for a, b in zip(t, mul((1.08, 0.92, 0.9), gz(p.x, p.z, s_ * 0.045, 1.655, 0.018, 0.016) * front))))
        t = V((a * b for a, b in zip(t, mul((0.86, 0.84, 0.88), gz(p.x, p.z, s_ * 0.0315, 1.703, 0.016, 0.012) * front))))
        t = V((a * b for a, b in zip(t, mul((1.06, 0.95, 0.95), gz(p.y, p.z, 0.014, 1.684, 0.02, 0.03) * smooth(0.068, 0.08, abs(p.x))))))
    t = V((a * b for a, b in zip(t, mul((1.08, 0.94, 0.93), gz(p.x, p.z, 0, 1.652, 0.011, 0.012) * front))))
    stub = smooth(1.64, 1.6, p.z) * (1 - min(1, lips * 2)) * smooth(-0.0, -0.05, p.y) * 0.8
    t = V((a * b for a, b in zip(t, mul((0.84, 0.84, 0.86), stub))))
    return t
for v in body.data.vertices:
    z = v.co.z
    dust = smooth(0.75, 0.05, z) * 0.35
    a = ao[v.index]
    c = (a * (1 - dust) + dust * 0.82, a * (1 - dust) + dust * 0.72, a * (1 - dust) + dust * 0.55)
    if v.index in skin_v: tt = face_tint(v.co); c = (c[0] * tt.x, c[1] * tt.y, c[2] * tt.z)
    col.data[v.index].color = (*c, 1.0)
body.data.color_attributes.active_color = col

for ob in [body, *cloak_meshes.values()]:
    if ob is not body:
        ao2 = bake_vertex_ao(ob)
        c2 = ob.data.color_attributes.new('Col', 'BYTE_COLOR', 'POINT')
        for v in ob.data.vertices: a = ao2[v.index]; c2.data[v.index].color = (a, a, a, 1.0)
        ob.data.color_attributes.active_color = c2
    mod = ob.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm
    ob.parent = arm

# ---------------------------------------------------------------- animation
FPS = 30
def keys_interp(keys, ph):
    """Catmull-Rom through (phase, value) keys over a looping [0,1) phase."""
    ph %= 1.0
    ks = keys
    for i in range(len(ks) - 1):
        if ks[i][0] <= ph <= ks[i + 1][0]:
            p1, p2 = ks[i], ks[i + 1]
            p0 = ks[i - 1] if i > 0 else (ks[-2][0] - 1, ks[-2][1])
            p3 = ks[i + 2] if i + 2 < len(ks) else (ks[1][0] + 1, ks[1][1])
            t = (ph - p1[0]) / (p2[0] - p1[0])
            v0, v1, v2, v3 = p0[1], p1[1], p2[1], p3[1]
            return 0.5 * ((2 * v1) + (-v0 + v2) * t + (2 * v0 - 5 * v1 + 4 * v2 - v3) * t * t + (-v0 + 3 * v1 - 3 * v2 + v3) * t ** 3)
    return ks[-1][1]

def leg_pose(ph, TH, KN, GR, TOE=None):
    th = keys_interp(TH, ph); kn = keys_interp(KN, ph); gr = keys_interp(GR, ph)
    ft = -(th + kn) + gr
    toe = max(0.0, -gr - 8) * 0.8 if TOE is None else keys_interp(TOE, ph)
    return th, kn, ft, toe

WALK = dict(
    TH=[(0, 25), (0.12, 19), (0.35, 2), (0.55, -14), (0.63, -15), (0.76, 2), (0.9, 27), (1.0, 25)],
    KN=[(0, -3), (0.1, -17), (0.28, -7), (0.48, -10), (0.6, -38), (0.72, -62), (0.86, -24), (0.96, -4), (1.0, -3)],
    GR=[(0, 18), (0.07, 0), (0.42, 0), (0.56, -22), (0.65, -46), (0.78, -12), (0.9, 9), (1.0, 18)])
RUN = dict(   # an athletic stride: the knee driven forward and up, the heel folding under, a short flight
    TH=[(0, 30), (0.16, 8), (0.33, -24), (0.46, -16), (0.62, 24), (0.78, 50), (0.9, 40), (1.0, 30)],
    KN=[(0, -16), (0.11, -34), (0.27, -14), (0.4, -38), (0.53, -86), (0.66, -100), (0.8, -62), (0.93, -22), (1.0, -16)],
    GR=[(0, 8), (0.07, 0), (0.22, 0), (0.35, -42), (0.48, -52), (0.68, -20), (0.86, 6), (1.0, 8)])

def pose_walk(t, T, P=WALK, run=False):
    """Locomotion with weight and follow-through: the body sinks just after each heel strike and rises over the
    standing leg, the pelvis shifts over it and drops on the free side, hips and chest twist against each other,
    the shoulders lead the arms, forearms and hands trail a beat behind, the head stays level and looks ahead."""
    p = t / T
    out = {}
    for s, L in S.items():
        ph = p + (0.0 if s == 1 else 0.5)
        th, kn, ft, toe = leg_pose(ph, P['TH'], P['KN'], P['GR'])
        out[f'thigh.{L}'] = (th, s * (3 if not run else 4) * math.sin(TAU * ph), s * (1.5 if not run else 1.0))
        out[f'shin.{L}'] = (kn, 0, 0)
        out[f'foot.{L}'] = (ft, 0, s * -2 * math.sin(TAU * ph))
        out[f'toe.{L}'] = (toe, 0, 0)
    c = math.cos(TAU * p); sn = math.sin(TAU * p)
    c2l = math.cos(2 * TAU * (p - 0.07))          # the bob, lowest just after each strike
    if not run:
        bob = -0.024 * c2l - 0.012
        side = 0.02 * math.sin(TAU * (p + 0.04))  # over the standing foot
        out['hips'] = (2.0, -8.0 * c, 4.2 * sn)
        out['spine'] = (2.5 + 0.8 * c2l, 4.0 * c, -2.2 * sn)
        out['chest'] = (1.5 + 1.0 * c2l, 6.0 * math.cos(TAU * (p - 0.04)), -1.6 * sn)
        out['neck'] = (-1.5 - 0.6 * c2l, -3.5 * c, 0.9 * sn)
        out['head'] = (-2.5 - 1.0 * c2l, -2.8 * c, 1.0 * sn)
        AMP, FA0, FAK, LAG, ABD = 22, 16, 22, 0.09, 6
    else:
        bob = -0.045 * math.cos(2 * TAU * (p - 0.13)) - 0.045
        side = 0.012 * math.sin(TAU * (p + 0.05))
        out['hips'] = (9, -10 * c, 4.0 * sn)
        out['spine'] = (6 + 1.5 * math.cos(2 * TAU * (p - 0.1)), 6.0 * c, -2.4 * sn)
        out['chest'] = (4 + 2.2 * math.cos(2 * TAU * (p - 0.06)), 11 * math.cos(TAU * (p - 0.03)), -2.0 * sn)
        out['neck'] = (-7 + 1.4 * c2l, -4.5 * c, 0)
        out['head'] = (-8 - 1.4 * c2l, -3.5 * c, 0)
        AMP, FA0, FAK, LAG, ABD = 40, 76, 16, 0.05, 10
    for s, L in S.items():
        swing = -s * math.cos(TAU * (p - LAG))                 # +1 = arm forward
        swing2 = -s * math.cos(TAU * (p - LAG - 0.09))         # the forearm follows a beat later
        out[f'shoulder.{L}'] = (swing * (4 if not run else 8), 0, s * (-1.5 if run else 0) + s * 1.2 * math.cos(2 * TAU * p))
        out[f'upper_arm.{L}'] = (AMP * swing + (3 if not run else 10), -s * (5 if not run else 9) * swing, s * -ABD)
        out[f'forearm.{L}'] = (FA0 + FAK * max(0.0, swing2) - (5 if run else 3) * max(0.0, -swing2), s * (-3 if not run else -8), 0)
        out[f'hand.{L}'] = (6 + 7 * swing2 * (0.6 if not run else 0.3), 0, s * (4 if not run else 8))
    out['_loc'] = V((side, bob, 0))
    out['skirt_B'] = (0, 0, 0)
    return out

def pose_idle(t, T):
    """Relaxed contrapposto: weight on the left leg, hip dropped on the free side, slow breathing,
    small weight shifts and the odd look around."""
    b = math.sin(TAU * t / T)              # breath (one per clip)
    b2 = math.sin(TAU * t / T * 2 + 0.3)   # second breath
    w = 0.5 + 0.5 * math.sin(TAU * t / T + 0.6)   # weight shift 0..1
    look = math.sin(TAU * t / T + 1.0)
    br = 0.5 * (b + b2)
    out = {'hips': (1.0, 1.5 * w, 2.8 + 0.8 * w), 'spine': (1.2 + 0.7 * br, -1.0 * w, -2.0 - 0.5 * w),
           'chest': (1.6 * br, -1.5 * w, -0.8), 'neck': (-1.2, 3.0 * look, 0.6), 'head': (-2.0 + 0.9 * br, 6.0 * look, 1.2 + 0.4 * w),
           'skirt_B': (0, 0, 0)}
    # left = standing leg (straight), right = relaxed leg (knee bent, foot turned out)
    out['thigh.L'] = (1.0, 0, 2.0 + 0.6 * w); out['shin.L'] = (-1.5, 0, 0); out['foot.L'] = (0.5, 0, -2.0)
    out['thigh.R'] = (6.0 + 1.5 * w, -6, -3.0); out['shin.R'] = (-11.0 - 2.0 * w, 0, 0); out['foot.R'] = (5.0 + 0.5 * w, 0, 4.0)
    out['toe.L'] = (0, 0, 0); out['toe.R'] = (2, 0, 0)
    for s, L in S.items():
        out[f'shoulder.{L}'] = (0.5, 0, s * (0.8 * br - 0.6))
        out[f'upper_arm.{L}'] = (4 + 0.8 * br + (1.5 if s == -1 else 0), s * 3, s * -4.5)
        out[f'forearm.{L}'] = (12 + 1.2 * br + (5 if s == -1 else 0), s * -4, 0)
        out[f'hand.{L}'] = (6, 0, s * 4)
    out['_loc'] = V((0.012 * (1 - w) + 0.006, -0.012 + 0.002 * br, 0))
    return out

def lerp_pose(a, b, t):
    out = {}
    for k in set(a) | set(b):
        va, vb = a.get(k), b.get(k)
        if va is None: out[k] = vb; continue
        if vb is None: out[k] = va; continue
        if k == '_loc': out[k] = va.lerp(vb, t)
        else: out[k] = tuple(x + (y - x) * t for x, y in zip(va, vb))
    return out

# ---------------------------------------------------------------- leg IK (keyframe-coach audit fixes, 2026-12-06)
# The legs of the walk and wade are driven from a planned FOOT PATH instead of keyed angles: in stance the part of
# the foot on the ground (heel at the strike, the whole sole, then the ball at the push-off) slides back at exactly
# the ground speed the game plays the clip at, so in-place feet never skate; in swing the ankle travels forward on an
# arc. The thigh and knee angles come from a numeric 2-bone IK on the rig's own rest matrices (no sign guessing),
# then the foot is turned so its pitch is the planned roll. One-shots (jump, land, land_run) use the same solver to
# keep the soles on the floor.
_FK_CHAIN = {}
def _rest(n): return arm.data.bones[n].matrix_local
def _basis(pose, n):
    r = pose.get(n, (0, 0, 0))
    m = Euler([math.radians(x) for x in r], 'XYZ').to_matrix().to_4x4()
    if n == 'hips' and '_loc' in pose: m = Matrix.Translation(pose['_loc']) @ m
    return m
def fk_leg(pose, L):
    """armature-space pose matrices of hips, thigh, shin, foot for side L"""
    Mh = _rest('root') @ (_rest('root').inverted() @ _rest('hips')) @ _basis(pose, 'hips')
    out = {'hips': Mh}; par, pm = 'hips', Mh
    for n in (f'thigh.{L}', f'shin.{L}', f'foot.{L}'):
        m = pm @ (_rest(par).inverted() @ _rest(n)) @ _basis(pose, n)
        out[n] = m; par, pm = n, m
    return out
def _pitch(m):
    d = m.to_3x3() @ V((0, 1, 0))
    return math.degrees(math.atan2(d.z, -d.y))   # angle of the foot bone above the forward horizontal (+ toe up)
_FOOT_REST = {}
def foot_geom(L):
    """rest ankle, heel and ball contact points (armature space) and the foot's rest pitch"""
    if L not in _FOOT_REST:
        A = _rest(f'foot.{L}').translation.copy()
        ball = _rest(f'toe.{L}').translation.copy(); ball.z = 0.0
        heel = V((A.x, A.y + 0.045, 0.0))
        _FOOT_REST[L] = (A, heel, ball, _pitch(_rest(f'foot.{L}')))
    return _FOOT_REST[L]
def _rot_sag(v, deg):
    """rotate (y, z) of v by deg in the sagittal plane, + = toe up (forward is -y)"""
    a = math.radians(deg); c, s = math.cos(a), math.sin(a)
    return V((v.x, v.y * c + v.z * s, -v.y * s + v.z * c))
def ik_leg(pose, L, target, pitch_deg=None, iters=12):
    """set thigh/shin X so the ankle reaches target (y, z), then foot X so the foot's pitch over rest = pitch_deg"""
    th = list(pose.get(f'thigh.{L}', (0, 0, 0))); kn = list(pose.get(f'shin.{L}', (0, 0, 0)))
    def err(a, b):
        p = dict(pose); p[f'thigh.{L}'] = (a, th[1], th[2]); p[f'shin.{L}'] = (b, kn[1], kn[2])
        A = fk_leg(p, L)[f'foot.{L}'].translation
        return (A.y - target.y, A.z - target.z)
    a, b = th[0], min(kn[0], -2.0)
    for _ in range(iters):
        e = err(a, b)
        if abs(e[0]) + abs(e[1]) < 2e-4: break
        h = 0.4
        ea, eb = err(a + h, b), err(a, b + h)
        J = ((ea[0] - e[0]) / h, (eb[0] - e[0]) / h, (ea[1] - e[1]) / h, (eb[1] - e[1]) / h)
        det = J[0] * J[3] - J[1] * J[2]
        if abs(det) < 1e-9: break
        da = (J[3] * e[0] - J[1] * e[1]) / det; db = (-J[2] * e[0] + J[0] * e[1]) / det
        lim = 12.0; da = max(-lim, min(lim, da)); db = max(-lim, min(lim, db))
        a -= da; b -= db
        b = min(b, -1.0)                      # never bend the knee backwards
    pose[f'thigh.{L}'] = (a, th[1], th[2]); pose[f'shin.{L}'] = (b, kn[1], kn[2])
    if pitch_deg is not None:
        ft = list(pose.get(f'foot.{L}', (0, 0, 0)))
        rest_p = foot_geom(L)[3]
        def fp(x):
            p = dict(pose); p[f'foot.{L}'] = (x, ft[1], ft[2]); return _pitch(fk_leg(p, L)[f'foot.{L}']) - rest_p
        f0, f1 = fp(0.0), fp(10.0); k = (f1 - f0) / 10.0 if abs(f1 - f0) > 1e-6 else 1.0
        pose[f'foot.{L}'] = ((pitch_deg - f0) / k, ft[1], ft[2])
    e = err(a, b)
    return math.hypot(*e)

def sole_low(pose, L):
    """lowest of the heel and ball points of a posed foot (armature z)"""
    A, heel, ball, _ = foot_geom(L)
    M = fk_leg(pose, L)[f'foot.{L}'] @ _rest(f'foot.{L}').inverted()
    return min((M @ heel).z, (M @ ball).z)

def floor_fix(pose, lock=None, w=1.0):
    """keep both soles on or above the floor; lock = {L: (y, pitch)} holds that foot flat at that y (planted)"""
    for s, L in S.items():
        if w <= 0: break
        f = fk_leg(pose, L)[f'foot.{L}']
        A = f.translation.copy()
        low = sole_low(pose, L)
        if lock and L in lock:
            y, pitch = lock[L]
            A0, heel, ball, _ = foot_geom(L)
            tgt = V((A.x, A.y + (y - A.y) * w, A.z + (A0.z - A.z) * w))
            ik_leg(pose, L, tgt, pitch)
        elif low < 0.0:
            ik_leg(pose, L, V((A.x, A.y, A.z - low)), None)
    return pose

def foot_path(ph, T, v, P):
    """planned ankle target and foot pitch for leg phase ph (heel strike at 0) of an in-place cycle of T seconds at
    ground speed v; P: duty, heel-rock end, heel-off start, strike pitch, push-off pitch, lift, y offset"""
    D, a1, a2 = P['duty'], P['rock'], P['heeloff']
    Ls = v * T * D                                    # how far the planted foot travels back in one stance
    L = P['side']; A, heel, ball, _ = foot_geom(L)
    y_strike = P['y0'] - Ls * P['front']              # heel position at the strike (forward is -y)
    def stance(q):                                    # q in [0, D]
        g = y_strike + v * T * q                      # the contact moves back at exactly v
        if q < a1:                                    # heel down, toe coming down
            phi = P['strike'] * (1 - smooth(0.0, a1, q))
            return V((A.x, g, 0)) + _rot_sag(A - heel, phi) * 1.0 + V((0, 0, 0)), phi, 0.0
        if q < a2:
            return V((A.x, g + (A.y - heel.y), A.z)), 0.0, 0.0
        phi = -P['push'] * smooth(a2, D, q)            # heel lifting, rolling over the ball
        gb = g + (ball.y - heel.y)                    # the ball's ground point keeps the same speed
        return V((A.x, gb, 0)) + _rot_sag(A - ball, phi), phi, -phi * 0.85
    ph %= 1.0
    if ph < D:
        tgt, phi, toe = stance(ph)
        return tgt, phi, max(0.0, toe)
    # swing: Hermite in y from the push-off to the next strike, matching the stance speed at both ends a little
    u = (ph - D) / (1 - D)
    p0, phi0, _ = stance(D - 1e-6); p1, phi1, _ = stance(0.0)
    sw = (1 - D) * T
    v0 = v * sw * P['vk']; v1 = v * sw * P['vk'] * 0.5
    h00, h10, h01, h11 = 2*u**3 - 3*u**2 + 1, u**3 - 2*u**2 + u, -2*u**3 + 3*u**2, u**3 - u**2
    y = h00 * p0.y + h10 * v0 + h01 * p1.y + h11 * v1
    lift = P['lift'] * math.sin(math.pi * min(1.0, u / 0.92)) ** 1.3 * (1 + 0.4 * math.sin(math.pi * u) * (1 - u))
    z = p0.z + (p1.z - p0.z) * smooth(0.0, 1.0, u) + lift
    phi = phi0 + (phi1 - phi0) * smooth(0.05, 0.95, u)
    toe = max(0.0, -phi0 * 0.85) * (1 - smooth(0.0, 0.4, u))
    return V((p0.x, y, z)), phi, toe

WALK_IK = dict(duty=0.6, rock=0.09, heeloff=0.32, strike=20, push=50, lift=0.075, vk=0.25, front=0.52, y0=0.0)
WADE_IK = dict(duty=0.62, rock=0.08, heeloff=0.36, strike=12, push=40, lift=0.2, vk=0.2, front=0.5, y0=0.0)
WALK_V, WADE_V = 1.5, 1.15                         # = CLIP_SPEED in src/player/character.js

def pose_walk_ik(t, T, v=WALK_V, P=WALK_IK, base=None):
    o = base(t, T) if base else pose_walk(t, T, WALK, False)
    p = t / T
    # weight: the body is lowest at each double support (the strikes) and rides up over the standing leg
    c2 = math.cos(2 * TAU * (p - 0.05))
    loc = o['_loc']; o['_loc'] = V((loc.x, -0.012 - 0.012 * c2, loc.z))
    tg = {}
    for s, L in S.items():
        ph = p + (0.0 if s == 1 else 0.5)
        tg[L] = foot_path(ph, T, v, dict(P, side=L))
    # if a target is out of reach, the body sinks just enough (deepest at the long double-support strides)
    if 'Lmax' not in _FK_CHAIN:
        _FK_CHAIN['Lmax'] = arm.data.bones['thigh.L'].length + arm.data.bones['shin.L'].length
    Lr = _FK_CHAIN['Lmax'] * 0.985
    drop = 0.0
    for L, (tgt, _, _) in tg.items():
        hj = fk_leg(o, L)[f'thigh.{L}'].translation
        dy, dz = tgt.y - hj.y, hj.z - tgt.z
        if dy * dy < Lr * Lr: drop = max(drop, dz - math.sqrt(Lr * Lr - dy * dy))
    if drop > 0: loc = o['_loc']; o['_loc'] = V((loc.x, loc.y - drop, loc.z))
    worst = 0.0
    for L, (tgt, phi, toe) in tg.items():
        worst = max(worst, ik_leg(o, L, tgt, phi))
        o[f'toe.{L}'] = (toe, 0, 0)
    key = 'worst_' + ('wade' if base else 'walk')
    _FK_CHAIN[key] = max(_FK_CHAIN.get(key, 0), worst)
    _FK_CHAIN['drop_' + key[6:]] = max(_FK_CHAIN.get('drop_' + key[6:], 0), drop)
    return o

def P_air(tuck=0.0, arms=0.0, wob=0.0):
    out = {'hips': (4 - 6 * tuck, 0, 0), 'spine': (6 * tuck, 0, 0), 'chest': (4 * tuck - 3 * arms, 0, 0),
           'neck': (-3, 0, 0), 'head': (-4 - 4 * tuck, 0, 0), 'skirt_B': (0, 0, 0)}
    for s, L in S.items():
        lead = 1 if s == 1 else 0.45
        out[f'thigh.{L}'] = (18 + 30 * tuck * lead + 4 * wob * s, 0, s * 4)
        out[f'shin.{L}'] = (-30 - 50 * tuck * lead, 0, 0)
        out[f'foot.{L}'] = (-8 + 8 * tuck, 0, 0)
        out[f'toe.{L}'] = (0, 0, 0)
        out[f'shoulder.{L}'] = (0, 0, s * -6 * arms)
        out[f'upper_arm.{L}'] = (20 * arms + 8 * wob * -s, 0, s * -(10 + 30 * arms))
        out[f'forearm.{L}'] = (25 + 20 * arms, 0, 0)
        out[f'hand.{L}'] = (6, 0, 0)
    out['_loc'] = V((0, 0, 0))
    return out

def pose_jump(t, T):
    k = t / T
    crouch = math.sin(clamp(k / 0.25) * math.pi * 0.5) * (1 - smooth(0.25, 0.6, k))
    a = lerp_pose(pose_idle(0, 4), P_air(0.9, 0.7), smooth(0.15, 0.7, k))
    a['_loc'] = V((0, -0.07 * crouch, 0))
    return a

def pose_fall(t, T):
    w = math.sin(TAU * t / T)
    return P_air(0.25 + 0.08 * w, 0.55 + 0.15 * w, w)

def pose_land(t, T):
    k = t / T
    imp = math.sin(clamp(k / 0.3) * math.pi * 0.5) * (1 - smooth(0.3, 1.0, k))
    base = lerp_pose(P_air(0.3, 0.5), pose_idle(0, 4), smooth(0.0, 0.35, k))
    for s, L in S.items():
        th = base[f'thigh.{L}']; base[f'thigh.{L}'] = (th[0] + 32 * imp, th[1], th[2])
        sh = base[f'shin.{L}']; base[f'shin.{L}'] = (sh[0] - 62 * imp, sh[1], sh[2])
        ft = base[f'foot.{L}']; base[f'foot.{L}'] = (ft[0] + 30 * imp, ft[1], ft[2])
        ua = base[f'upper_arm.{L}']; base[f'upper_arm.{L}'] = (ua[0] + 14 * imp, ua[1], ua[2] - s * 10 * imp)
    sp = base['spine']; base['spine'] = (sp[0] + 14 * imp, 0, 0)
    base['head'] = (base['head'][0] - 8 * imp, 0, 0)
    base['_loc'] = V((0, -0.13 * imp - 0.008 * (1 - imp), 0.02 * imp))
    return base

def pose_swim(t, T):
    """Breaststroke at the surface. The body is pitched forward from the hips."""
    p = t / T
    out = {'hips': (68, 0, 0), 'spine': (4, 0, 0), 'chest': (2, 0, 0), 'neck': (-38, 0, 0), 'head': (-28, 0, 0), 'skirt_B': (-30, 0, 0)}
    # arms: reach forward -> sweep out -> pull in under the chest
    reach = keys_interp([(0, 1.0), (0.25, 0.85), (0.45, 0.35), (0.6, 0.1), (0.8, 0.6), (1.0, 1.0)], p)
    spread = keys_interp([(0, 0.15), (0.25, 0.7), (0.45, 0.8), (0.6, 0.3), (0.8, 0.1), (1.0, 0.15)], p)
    for s, L in S.items():
        out[f'shoulder.{L}'] = (0, 0, s * -4)
        out[f'upper_arm.{L}'] = (40 + 105 * reach, 0, s * -(10 + 55 * spread))
        out[f'forearm.{L}'] = (12 + 70 * (1 - reach), 0, 0)
        out[f'hand.{L}'] = (-10, 0, 0)
        kick = keys_interp([(0, 0.0), (0.35, 0.2), (0.55, 1.0), (0.7, 0.4), (0.85, 0.0), (1.0, 0.0)], p)
        out[f'thigh.{L}'] = (-10 + 55 * kick, 0, s * (4 + 18 * kick))
        out[f'shin.{L}'] = (-15 - 85 * kick, 0, 0)
        out[f'foot.{L}'] = (-40 + 20 * kick, 0, 0)
        out[f'toe.{L}'] = (0, 0, 0)
    out['_loc'] = V((0, 0.0, 0.0))
    return out

def pose_swim_idle(t, T):
    """Treading water: upright, slow alternating bicycle kicks, arms sculling out to the sides,
    chin up above the surface."""
    p = t / T
    ph = TAU * p
    out = {'hips': (14 + 2 * math.sin(ph * 2), 0, 1.5 * math.sin(ph)), 'spine': (4, 0, -1.0 * math.sin(ph)), 'chest': (3 + 1.5 * math.sin(ph * 2), 0, 0),
           'neck': (-10, 3 * math.sin(ph * 0.5), 0), 'head': (-12, 4 * math.sin(ph * 0.5), 0), 'skirt_B': (-20, 0, 0)}
    for s, L in S.items():
        k = math.sin(ph + (0 if s == 1 else math.pi))
        out[f'thigh.{L}'] = (38 + 18 * k, 0, s * 8)
        out[f'shin.{L}'] = (-72 - 22 * math.sin(ph + 0.6 + (0 if s == 1 else math.pi)), 0, 0)
        out[f'foot.{L}'] = (-25 + 12 * k, 0, 0)
        out[f'toe.{L}'] = (0, 0, 0)
        scull = math.sin(ph * 2 + (0 if s == 1 else 0.4))
        out[f'shoulder.{L}'] = (2, 0, s * 4)
        out[f'upper_arm.{L}'] = (22 + 6 * scull, -s * 10 * scull, s * 42)
        out[f'forearm.{L}'] = (55 + 8 * scull, s * 28 * scull, 0)
        out[f'hand.{L}'] = (-8, 0, s * -10 * scull)
    out['_loc'] = V((0, 0.0, 0.0))
    return out

def pose_climb(t, T):
    """Climbing a rope ladder: hands reach alternately overhead, the opposite knee lifts to the next rung."""
    p = t / T
    out = {'hips': (4, 0, 0), 'spine': (6, 0, 0), 'chest': (4, 0, 0), 'neck': (-14, 0, 0), 'head': (-18, 0, 0), 'skirt_B': (0, 0, 0)}
    for s, L in S.items():
        ph = p + (0.0 if s == 1 else 0.5)
        reach = 0.5 + 0.5 * math.cos(TAU * ph)          # 1 = this hand is high
        lift = 0.5 + 0.5 * math.cos(TAU * (ph + 0.5))   # opposite knee high
        out[f'shoulder.{L}'] = (6 * reach, 0, s * 4 * reach)
        out[f'upper_arm.{L}'] = (60 + 95 * reach, 0, s * -6)
        out[f'forearm.{L}'] = (70 - 45 * reach, 0, 0)
        out[f'hand.{L}'] = (10, 0, 0)
        out[f'thigh.{L}'] = (25 + 55 * lift, 0, s * 4)
        out[f'shin.{L}'] = (-30 - 70 * lift, 0, 0)
        out[f'foot.{L}'] = (10 + 15 * lift, 0, 0)
        out[f'toe.{L}'] = (0, 0, 0)
    out['_loc'] = V((0, 0.04 * math.sin(TAU * p * 2), 0.0))
    return out

def pose_wade(t, T):
    o = pose_walk(t, T)
    for s, L in S.items():  # lift the knees more, arms held out for balance
        th = o[f'thigh.{L}']; o[f'thigh.{L}'] = (th[0] * 1.2 + 6, th[1], th[2])
        sh = o[f'shin.{L}']; o[f'shin.{L}'] = (sh[0] * 1.25 - 4, sh[1], sh[2])
        ua = o[f'upper_arm.{L}']; o[f'upper_arm.{L}'] = (ua[0] * 0.6 + 6, ua[1], ua[2] - s * 16)
        fa = o[f'forearm.{L}']; o[f'forearm.{L}'] = (fa[0] + 16, 0, 0)
    o['spine'] = (o['spine'][0] + 6, o['spine'][1], o['spine'][2])
    return o

def pose_jump_run(t, T):
    """Running leap: drive the lead knee up, trail leg extends, arms counter-swing."""
    k = smooth(0.0, 0.55, t / T)
    start = pose_walk(0.36 * 0.72, 0.72, RUN, True)
    leap = {'hips': (8, -6, 0), 'spine': (8, 4, 0), 'chest': (4, 6, 0), 'neck': (-6, 0, 0), 'head': (-10, -2, 0), 'skirt_B': (0, 0, 0),
            'thigh.L': (52, 0, 2), 'shin.L': (-72, 0, 0), 'foot.L': (12, 0, 0), 'toe.L': (0, 0, 0),
            'thigh.R': (-28, 0, -2), 'shin.R': (-46, 0, 0), 'foot.R': (-24, 0, 0), 'toe.R': (0, 0, 0),
            'shoulder.L': (-5, 0, 2), 'upper_arm.L': (-34, 0, -14), 'forearm.L': (44, 0, 0), 'hand.L': (6, 0, 0),
            'shoulder.R': (6, 0, -3), 'upper_arm.R': (48, 0, 16), 'forearm.R': (62, 0, 0), 'hand.R': (8, 0, 0),
            '_loc': V((0, -0.02, 0))}
    return lerp_pose(start, leap, k)

def pose_land_run(t, T):
    """Landing at speed: the lead leg catches, the body folds forward over it, arms fling out for balance,
    then it rises back toward the run's mid-stance."""
    k = t / T
    absorb = math.sin(clamp(k / 0.28) * math.pi * 0.5) * (1 - smooth(0.28, 1.0, k))
    catch = {'hips': (14, -4, 0), 'spine': (14, 3, 0), 'chest': (8, 4, 0), 'neck': (-10, 0, 0), 'head': (-14, 0, 0), 'skirt_B': (0, 0, 0),
             'thigh.L': (40, 0, 3), 'shin.L': (-58, 0, 0), 'foot.L': (20, 0, 0), 'toe.L': (0, 0, 0),
             'thigh.R': (-22, 0, -3), 'shin.R': (-70, 0, 0), 'foot.R': (-10, 0, 0), 'toe.R': (18, 0, 0),
             'shoulder.L': (6, 0, 6), 'upper_arm.L': (28, 0, -34), 'forearm.L': (40, 0, 0), 'hand.L': (4, 0, 0),
             'shoulder.R': (6, 0, -6), 'upper_arm.R': (36, 0, 30), 'forearm.R': (46, 0, 0), 'hand.R': (4, 0, 0),
             '_loc': V((0, -0.16, 0.03))}
    stride = pose_walk(0.12 * 0.72, 0.72, RUN, True)
    return lerp_pose(stride, catch, absorb)

def pose_run_stop(t, T):
    """Skid to a stop from a run: plant the lead foot, lean back against the momentum,
    a small forward overshoot as the body settles, then stand."""
    k = t / T
    brake = smooth(0.0, 0.25, k) * (1 - smooth(0.45, 0.75, k))
    over = math.sin(clamp((k - 0.4) / 0.35) * math.pi) * (1 - smooth(0.75, 1.0, k))
    settle = smooth(0.6, 1.0, k)
    run0 = pose_walk(0.0, 0.72, RUN, True)
    plant = {'hips': (-4, 0, 0), 'spine': (-8, 0, 0), 'chest': (-6, 0, 0), 'neck': (2, 0, 0), 'head': (4, 0, 0), 'skirt_B': (0, 0, 0),
             'thigh.L': (30, 0, 3), 'shin.L': (-22, 0, 0), 'foot.L': (-8, 0, 0), 'toe.L': (0, 0, 0),
             'thigh.R': (-12, 0, -3), 'shin.R': (-42, 0, 0), 'foot.R': (24, 0, 0), 'toe.R': (14, 0, 0),
             'shoulder.L': (8, 0, 3), 'upper_arm.L': (30, 0, -12), 'forearm.L': (36, 0, 0), 'hand.L': (6, 0, 0),
             'shoulder.R': (8, 0, -3), 'upper_arm.R': (26, 0, 12), 'forearm.R': (34, 0, 0), 'hand.R': (6, 0, 0),
             '_loc': V((0, -0.09, 0))}
    lean_fwd = lerp_pose(plant, pose_idle(0, 4), 0.5)
    for n in ('spine', 'chest', 'hips'):
        x, y, z = lean_fwd[n]; lean_fwd[n] = (x + 10, y, z)
    a = lerp_pose(run0, plant, smooth(0.0, 0.22, k))
    a = lerp_pose(a, lean_fwd, over * 0.8)
    return lerp_pose(a, pose_idle(0, 4), settle)

def pose_climb_top(t, T):
    """Hauling up off the top of a rope ladder onto a deck: hands on the rail posts, pull, right knee up
    onto the deck edge, push up over it, bring the left foot through and stand. The game moves the root
    along the matching path (up then forward) and puts the hands on the posts with IK."""
    def P(sp, hp, nk, thL, shL, ftL, thR, shR, ftR, ua, fa):
        o = {'hips': (hp, 0, 0), 'spine': (sp, 0, 0), 'chest': (sp * 0.5, 0, 0), 'neck': (nk, 0, 0), 'head': (nk * 0.8, 0, 0), 'skirt_B': (0, 0, 0)}
        for (L, th, sh, ft) in (('L', thL, shL, ftL), ('R', thR, shR, ftR)):
            o[f'thigh.{L}'] = (th, 0, 0); o[f'shin.{L}'] = (sh, 0, 0); o[f'foot.{L}'] = (ft, 0, 0); o[f'toe.{L}'] = (0, 0, 0)
        for s2, L in S.items():
            o[f'shoulder.{L}'] = (4, 0, 0); o[f'upper_arm.{L}'] = (ua, 0, s2 * -6); o[f'forearm.{L}'] = (fa, 0, 0); o[f'hand.{L}'] = (8, 0, 0)
        return o
    K = [
        (0.00, P(6, 4, -14, 45, -60, 12, 35, -45, 10, 150, 30)),     # on the ladder, hands high
        (0.30, P(18, 10, -6, 22, -45, 10, 98, -118, 18, 85, 95)),     # pulling up, right knee high onto the deck
        (0.58, P(30, 22, 4, -12, -72, 22, 72, -92, 18, 30, 65)),      # weight over the right foot, left trailing
        (0.80, P(14, 8, 0, 52, -84, 22, 24, -30, 6, 14, 25)),         # left foot coming through
        (1.00, P(2, 1, -1, 2, -3, 1, 2, -3, 1, 5, 12)),               # standing
    ]
    f = t / T
    for i in range(len(K) - 1):
        (f0, a), (f1, b) = K[i], K[i + 1]
        if f <= f1 or i == len(K) - 2:
            u = max(0.0, min(1.0, (f - f0) / (f1 - f0))); u = u * u * (3 - 2 * u)
            return lerp_pose(a, b, u)

CLIPS = [  # name, duration (s), pose fn, loop
    ('idle', 4.0, pose_idle, True),
    ('walk', 0.88, lambda t, T: pose_walk_ik(t, T), True),
    ('run', 0.72, lambda t, T: pose_walk(t, T, RUN, True), True),
    ('wade', 1.12, lambda t, T: pose_walk_ik(t, T, WADE_V, WADE_IK, base=pose_wade), True),
    ('jump', 0.42, lambda t, T: floor_fix(pose_jump(t, T), {'L': (foot_geom('L')[0].y, 0.0), 'R': (foot_geom('R')[0].y, 0.0)}, 1 - smooth(0.3, 0.5, t / T)), False),
    ('fall', 0.9, pose_fall, True),
    ('land', 0.5, lambda t, T: floor_fix(pose_land(t, T), {'L': (foot_geom('L')[0].y, 0.0), 'R': (foot_geom('R')[0].y, 0.0)}, smooth(0.0, 0.12, t / T)), False),
    ('swim', 1.7, pose_swim, True),
    ('swim_idle', 2.2, pose_swim_idle, True),
    ('climb', 1.1, pose_climb, True),
    ('climb_top', 1.6, pose_climb_top, False),
    ('jump_run', 0.4, pose_jump_run, False),
    ('land_run', 0.55, lambda t, T: floor_fix(pose_land_run(t, T)), False),
    ('run_stop', 0.7, pose_run_stop, False),
]

def apply_pose(pose):
    for pb in arm.pose.bones:
        pb.rotation_mode = 'XYZ'
        r = pose.get(pb.name, (0, 0, 0))
        pb.rotation_euler = Euler([math.radians(x) for x in r], 'XYZ')
        pb.location = V((0, 0, 0))
    if '_loc' in pose:
        arm.pose.bones['hips'].location = pose['_loc']

arm.animation_data_create()
ACTIONS = []
for name, dur, fn, loop in CLIPS:
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data.action = act
    nf = max(2, round(dur * FPS))
    for f in range(nf + 1):
        t = dur * f / nf
        if loop and f == nf: t = 0.0  # exact loop
        apply_pose(fn(t, dur))
        for pb in arm.pose.bones:
            if pb.name == 'root': continue
            pb.keyframe_insert('rotation_euler', frame=f + 1, group=pb.name)
            if pb.name == 'hips':
                pb.keyframe_insert('location', frame=f + 1, group=pb.name)
    ACTIONS.append((name, act, nf))
    # push to NLA so the exporter keeps every clip
    tr = arm.animation_data.nla_tracks.new(); tr.name = name
    st = tr.strips.new(name, 1, act); tr.mute = True
arm.animation_data.action = None
apply_pose({})
print('LEG IK', {k: round(v, 4) for k, v in _FK_CHAIN.items()})

def tri_count(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)
print('TRAVELER tris:', tri_count(body), 'verts:', len(body.data.vertices), 'materials:', len(body.data.materials))

# ---------------------------------------------------------------- export
def export_glb():
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True); body.select_set(True)
    for ob in cloak_meshes.values(): ob.select_set(True)
    props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    kw = dict(filepath=OUT_GLB, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
              export_animations=True, export_skins=True, export_morph=False)
    opt = {'export_animation_mode': 'ACTIONS', 'export_force_sampling': True, 'export_frame_step': 1,
           'export_nla_strips': True, 'export_def_bones': False, 'export_vertex_color': 'ACTIVE',
           'export_all_vertex_colors': False, 'export_active_vertex_color_when_no_material': True,
           'export_colors': True, 'export_image_format': 'NONE', 'export_texcoords': True, 'export_normals': True,
           'export_tangents': False, 'export_optimize_animation_size': True, 'export_anim_single_armature': True,
           'export_reset_pose_bones': True, 'export_bake_animation': False}
    for k, v in opt.items():
        if k in props: kw[k] = v
    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    bpy.ops.export_scene.gltf(**kw)
    print('EXPORTED', OUT_GLB, os.path.getsize(OUT_GLB))

# ---------------------------------------------------------------- preview renders
def setup_render():
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'CYCLES'):
        try:
            scene.render.engine = eng; break
        except TypeError:
            continue
    scene.render.resolution_x = 720; scene.render.resolution_y = 900
    scene.render.film_transparent = False
    w = bpy.data.worlds.new('W'); scene.world = w; w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value = (0.55, 0.62, 0.7, 1); bg.inputs[1].default_value = 0.9
    sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN'))
    sun.data.energy = 4.0; sun.rotation_euler = Euler((math.radians(50), 0, math.radians(35)))
    bpy.context.collection.objects.link(sun)
    fill = bpy.data.objects.new('Fill', bpy.data.lights.new('Fill', 'SUN'))
    fill.data.energy = 1.2; fill.rotation_euler = Euler((math.radians(70), 0, math.radians(200))); fill.data.color = (0.7, 0.8, 1.0)
    bpy.context.collection.objects.link(fill)
    gm = bpy.data.meshes.new('ground'); gb = bmesh.new(); bmesh.ops.create_grid(gb, x_segments=1, y_segments=1, size=4); gb.to_mesh(gm)
    g = bpy.data.objects.new('ground', gm); bpy.context.collection.objects.link(g)
    gmat = bpy.data.materials.new('ground'); gmat.use_nodes = True
    next(n for n in gmat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'].default_value = (0.6, 0.52, 0.4, 1)
    gm.materials.append(gmat)
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam')); bpy.context.collection.objects.link(cam)
    cam.data.lens = 60
    scene.camera = cam
    return cam

def look_at(cam, eye, target):
    cam.location = eye
    d = (target - eye).normalized()
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()

def render_views(tag='views', action=None, frame=1):
    cam = scene.camera or setup_render()
    arm.data.pose_position = 'POSE' if action else 'REST'
    if action:
        arm.animation_data.action = bpy.data.actions[action]
        scene.frame_set(frame)
    tgt = V((0, 0, 1.0))
    shots = {'front': V((0.0, -4.2, 1.35)), 'side': V((4.2, 0.0, 1.3)), 'back': V((0.4, 4.2, 1.6)), 'threeq': V((-2.8, -3.0, 1.6))}
    out = []
    for k, e in shots.items():
        look_at(cam, e, tgt)
        fp = os.path.join(PREV, f'{tag}_{k}.png')
        scene.render.filepath = fp
        bpy.ops.render.render(write_still=True)
        out.append(fp)
    return out

def render_pose_strip(action, frames, tag):
    cam = scene.camera or setup_render()
    arm.data.pose_position = 'POSE'
    arm.animation_data.action = bpy.data.actions[action]
    scene.render.resolution_x = 420; scene.render.resolution_y = 600
    for i, f in enumerate(frames):
        scene.frame_set(f)
        look_at(cam, V((4.0, -0.6, 1.1)), V((0, 0, 0.9)))
        scene.render.filepath = os.path.join(PREV, f'pose_{tag}_{i}.png')
        bpy.ops.render.render(write_still=True)

if 'export' in ARGS:
    export_glb()
if 'render' in ARGS:
    setup_render()
    render_views('rest')
if 'poses' in ARGS:
    if not scene.camera: setup_render()
    for name, act, nf in ACTIONS:
        if name in ('walk', 'run', 'swim', 'land', 'jump'):
            render_pose_strip(name, [1 + round(nf * k / 4) for k in range(4)], name)
if 'save' in ARGS:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'blender', 'out', 'traveler.blend'))
print('DONE')

if 'closeup' in ARGS:
    if not scene.camera: setup_render()
    arm.data.pose_position = 'REST'
    for o in bpy.data.objects:
        if o.name.startswith(('HoodUp_', 'HoodDown_', 'Cloak_')) and o.name != 'Cloak_capelet': o.hide_render = True
    for m in ('M_Skin',):
        mt = MATS[m]; nt = mt.node_tree; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'; mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'
        mx.inputs['Factor'].default_value = 1.0; mx.inputs['A'].default_value = b.inputs['Base Color'].default_value
        nt.links.new(vc.outputs['Color'], mx.inputs['B']); nt.links.new(mx.outputs['Result'], b.inputs['Base Color'])
    cam = scene.camera
    scene.render.resolution_x = 640; scene.render.resolution_y = 640
    for tag, eye, tgt, lens in [('face', V((0.25, -0.75, 1.72)), V((0, 0, 1.67)), 70),
                                ('face_side', V((0.75, -0.25, 1.70)), V((0, 0, 1.67)), 70),
                                ('hand', V((0.75, -0.55, 0.85)), V((0.27, 0, 0.82)), 85),
                                ('hand_back', V((0.75, 0.45, 0.85)), V((0.27, 0, 0.82)), 85),
                                ('face_front', V((0.0, -0.8, 1.69)), V((0, 0, 1.675)), 85)]:
        cam.data.lens = lens
        look_at(cam, eye, tgt)
        scene.render.filepath = os.path.join(PREV, f'close_{tag}.png')
        bpy.ops.render.render(write_still=True)
    # the hood up: the hat off, the grand cloak's hood raised
    for o in bpy.data.objects:
        if o.name in ('Hat', 'HoodUp_grand', 'Cloak_grand'): o.hide_render = o.name == 'Hat'
        if o.name == 'Cloak_capelet': o.hide_render = True
    for tag, eye in (('hood', V((0.35, -0.8, 1.72))), ('hood_side', V((0.85, -0.1, 1.72)))):
        cam.data.lens = 60; look_at(cam, eye, V((0, 0.02, 1.68)))
        scene.render.filepath = os.path.join(PREV, f'close_{tag}.png'); bpy.ops.render.render(write_still=True)
