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
mat('M_Skin',      srgb('#c08d6e'), 0.6)
mat('M_Eye',       srgb('#20140e'), 0.15)
mat('M_Hair',      srgb('#2e2018'), 0.8)
mat('M_Canvas',    srgb('#a99a77'), 0.95)
mat('M_Blanket',   srgb('#8a7458'), 0.97)
mat('M_Wood',      srgb('#6e4c2f'), 0.7)
mat('M_Brass',     srgb('#b48c48'), 0.35, 1.0)
mat('M_Glass',     srgb('#f3c983'), 0.1, 0.0, emit=srgb('#ffb45a'))
mat('M_Sole',      srgb('#241a13'), 0.8)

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
def build_head():
    rings = []
    zs = [1.535 + (1.815 - 1.535) * i / 15 for i in range(16)]
    n = 28
    for z in zs:
        rx, ryf, ryb = head_rf(z)
        pts = []
        for j in range(n):
            a = TAU * j / n
            ca, sa = math.cos(a), math.sin(a)
            ry = ryf if sa < 0 else ryb
            p = V((rx * ca, ry * sa, z))
            # jaw narrowing toward chin, cheekbones
            if sa < 0 and z < 1.65:
                p.x *= 1.0 - 0.18 * (-sa) * smooth(1.65, 1.59, z)
            # brow ridge
            if sa < -0.6:
                p.y -= 0.004 * smooth(1.70, 1.722, z) * smooth(1.745, 1.722, z)
            # eye sockets
            for s, e in EYE.items():
                d = (V((p.x, p.y, p.z)) - e).length
                if d < 0.022 and sa < 0:
                    p += V((0, 1, 0)) * 0.008 * (1 - d / 0.022) ** 2
            pts.append(p)
        rings.append(pts)
    bm = loft(rings, True, False, True)
    new_obj('Head', bm, 'M_Skin', ('rigid', 'head'), [('sub', 1)])
    # nose
    nose = [V((0, -0.089, 1.713)), V((0, -0.101, 1.69)), V((0, -0.1115, 1.668)), V((0, -0.1015, 1.655))]
    bm = tube(nose, [0.006, 0.008, 0.0105, 0.009], n=8, hint=V((1, 0, 0)), cap1=True, ry_scale=0.9)
    new_obj('Nose', bm, 'M_Skin', ('rigid', 'head'), [('sub', 1)])
    for s, e in EYE.items():
        new_obj(f'Eye.{S[s]}', sphere(e + V((0, 0.0015, 0)), 0.0108, 10, 7), 'M_Eye', ('rigid', 'head'))
        brow = [e + V((s * -0.014, -0.005, 0.0155)), e + V((s * 0.0, -0.007, 0.019)), e + V((s * 0.015, -0.002, 0.016))]
        new_obj(f'Brow.{S[s]}', tube(brow, [0.0025, 0.0035, 0.002], n=6, cap0=True, cap1=True, ry_scale=0.6), 'M_Hair', ('rigid', 'head'))
    for s_ in (1, -1):
        new_obj(f'Ear.{S[s_]}', sphere(V((s_ * 0.077, 0.012, 1.688)), 0.02, 10, 7, (0.45, 0.8, 1.25)), 'M_Skin', ('rigid', 'head'), [('sub', 1)])
    # hair: shaggy band at the back/sides under the hat brim
    rings = []
    for k, z in enumerate([1.625, 1.655, 1.695, 1.735, 1.768]):
        rx, ryf, ryb = head_rf(z)
        pts = []
        for j in range(19):
            a = math.radians(28 + 124 * j / 18)  # the back of the head only
            ca, sa = math.cos(a), math.sin(a)
            off = 0.008 + 0.004 * noise.noise(V((ca * 4, sa * 4, z * 30)))
            p = V(((rx + off) * ca, (ryb + off) * sa, z))
            if k == 0:  # ragged lower edge
                p.z += 0.012 * noise.noise(V((j * 0.9, 0, 3)))
            pts.append(p)
        rings.append(pts)
    bm = loft(rings, False)
    new_obj('Hair', bm, 'M_Hair', ('rigid', 'head'), [('sub', 1), ('solid', 0.006, 1)])
build_head()

# ---------------------------------------------------------------- hat
def build_hat():
    base_z = 1.758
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
    # brim: droops front and back, slightly rolled up at the sides, with a soft wave
    rings = []
    for i, rr in enumerate([0.0, 0.25, 0.5, 0.75, 1.0]):
        pts = []
        for j in range(40):
            a = TAU * j / 40
            ca, sa = math.cos(a), math.sin(a)
            rx = mix(0.103, 0.295, rr); ry = mix(0.121, 0.31, rr)
            z = base_z + 0.003 - rr ** 1.6 * (0.042 * sa * sa - 0.012 * ca * ca) - 0.006 * rr * math.sin(5 * a + 1.3) * rr
            if sa < 0: z -= 0.012 * rr ** 2 * (-sa)  # a touch more droop over the eyes
            pts.append(V((rx * ca, 0.006 + ry * sa, z)))
        rings.append(pts)
    bm = loft(rings, True)
    new_obj('HatBrim', bm, 'M_Felt', ('rigid', 'head'), [('sub', 1), ('solid', 0.009, 0)])
build_hat()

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
            z = mix(1.475, 1.585, t) + 0.085 * t * front - 0.02 * (1 - t) * max(0, sa)
            rx = 0.098 + 0.014 * math.sin(t * math.pi) + 0.006 * noise.noise(V((ca * 3, sa * 3, t * 5)))
            ry = 0.104 + 0.016 * math.sin(t * math.pi) + 0.006 * noise.noise(V((ca * 3 + 9, sa * 3, t * 5)))
            # wrap bands
            band = 0.006 * math.sin(t * math.pi * 3.0 + a * 0.5)
            rx += band; ry += band
            if t > 0.75 and sa < 0:  # tuck the top edge in toward the face
                ry -= 0.012 * (t - 0.75) / 0.25 * front
                rx -= 0.008 * (t - 0.75) / 0.25 * front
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
        legk = t ** 1.2 * mix(0.75, 0.35, back)
        wl, wr = legk * side, legk * (1 - side)
        wb = t * back * 0.5
        wh = max(0.0, 1 - wl - wr - wb)
        return [('hips', wh), ('thigh.L', wl), ('thigh.R', wr), ('skirt_B', wb)]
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
        z = mix(1.495, 1.095, t)
        pts = []
        for j in range(40):
            a = TAU * j / 40
            ca, sa = math.cos(a), math.sin(a)
            # spreads over the shoulders then falls; wider at the sides
            rx = mix(0.105, 0.285, smooth(0.0, 0.62, t)) + 0.018 * t
            ryf = mix(0.098, 0.168, smooth(0.0, 0.45, t)) + 0.02 * t
            ryb = mix(0.105, 0.18, smooth(0.0, 0.45, t)) + 0.02 * t
            ry = ryf if sa < 0 else ryb
            folds = 1 + (0.03 * math.sin(a * 11 + 1.0) + 0.018 * math.sin(a * 6 + 0.3)) * t ** 1.5
            zz = z
            if i == rows - 1:
                zz += 0.012 * math.sin(a * 7 + 0.9)
            # shoulders: lift the cape where it sits on the shoulders
            zz -= 0.015 * (abs(ca) ** 2) * smooth(0.0, 0.3, t) * (1 - smooth(0.4, 1.0, t))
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

# ---------------------------------------------------------------- sleeves, gloves
def arm_path(s, a, b, k):
    return bhead(a).lerp(btail(a), k) if b is None else None

def build_arms():
    for s, L in S.items():
        sh = bhead(f'upper_arm.{L}') + V((-s * 0.03, 0, 0.012))
        el = bhead(f'forearm.{L}')
        wr = bhead(f'hand.{L}')
        path = [sh, sh.lerp(el, 0.33), sh.lerp(el, 0.66), el, el.lerp(wr, 0.33), el.lerp(wr, 0.66), wr + (wr - el).normalized() * -0.01]
        radii = [0.072, 0.066, 0.061, 0.057, 0.053, 0.052, 0.056]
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
    T = D.cross(N) * (-s); T = (T - D * T.dot(D)).normalized()       # thumb side (forward)
    if T.y > 0: T = -T
    rule = ('rigid', f'hand.{L}')
    # gauntlet flare
    g = [W - D * 0.075, W - D * 0.02, W + D * 0.012]
    bm = tube(g, [0.062, 0.05, 0.039], n=14, hint=N)
    new_obj(f'Gauntlet.{L}', bm, 'M_Leather', ('chain', [f'forearm.{L}', f'hand.{L}']), [('sub', 1), ('solid', 0.005, 1)])
    # palm
    rings = []
    for k, (dd, wd, th) in enumerate([(0.0, 0.034, 0.022), (0.03, 0.043, 0.024), (0.07, 0.046, 0.022), (0.098, 0.044, 0.017)]):
        c = W + D * (0.012 + dd) + N * (-0.002)
        rings.append(ring_pts(c, T, N, wd, th, 14, e=2.8))
    new_obj(f'Palm.{L}', loft(rings, True, True, True), 'M_Leather', rule, [('sub', 1)])
    base = W + D * 0.105
    for fi, (off, ln) in enumerate([(0.03, 0.95), (0.011, 1.0), (-0.009, 0.95), (-0.028, 0.78)]):
        p0 = base + T * off + N * 0.002
        dirs = []
        d = D.copy()
        pts = [p0 - D * 0.012]
        for seg, (length, curl) in enumerate([(0.042, 18), (0.032, 32), (0.022, 28)]):
            q = Quaternion(T.cross(D).normalized() * (s * 1), 0)  # placeholder
            axis = T  # curl toward palm: rotate D around T
            rot = Matrix.Rotation(math.radians(curl), 3, axis)
            d = (rot @ d).normalized()
            if d.dot(N) < 0 and curl > 0:
                rot = Matrix.Rotation(math.radians(-curl * 2), 3, axis)
                d = (rot @ d).normalized()
            pts.append(pts[-1] + d * length * ln)
        bm = tube(pts, [0.0105, 0.0102, 0.0094, 0.0082], n=8, hint=N, cap1=True)
        new_obj(f'Finger{fi}.{L}', bm, 'M_Leather', rule, [('sub', 1)])
    # thumb
    t0 = W + D * 0.03 + T * 0.03 + N * 0.006
    td = (D * 0.55 + T * 0.55 + N * 0.45).normalized()
    pts = [t0, t0 + td * 0.035]
    td2 = (td + N * 0.35 - T * 0.2).normalized()
    pts.append(pts[-1] + td2 * 0.03)
    pts.append(pts[-1] + (td2 + N * 0.2).normalized() * 0.022)
    new_obj(f'Thumb.{L}', tube(pts, [0.013, 0.0115, 0.0105, 0.0088], n=8, hint=N, cap1=True), 'M_Leather', rule, [('sub', 1)])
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
bpy.ops.object.select_all(action='DESELECT')
objs = [ob for ob, _ in PARTS]
for ob in objs:
    ob.select_set(True)
bpy.context.view_layer.objects.active = objs[0]
bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = 'Traveler'
body.data.name = 'Traveler'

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
for v in body.data.vertices:
    z = v.co.z
    dust = smooth(0.75, 0.05, z) * 0.35
    a = ao[v.index]
    c = (a * (1 - dust) + dust * 0.82, a * (1 - dust) + dust * 0.72, a * (1 - dust) + dust * 0.55)
    col.data[v.index].color = (*c, 1.0)
body.data.color_attributes.active_color = col

mod = body.modifiers.new('Armature', 'ARMATURE')
mod.object = arm
body.parent = arm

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
    TH=[(0, 24), (0.15, 17), (0.35, 3), (0.55, -12), (0.62, -14), (0.75, 1), (0.88, 25), (1.0, 24)],
    KN=[(0, -4), (0.1, -15), (0.3, -6), (0.5, -12), (0.62, -36), (0.72, -58), (0.85, -26), (0.95, -5), (1.0, -4)],
    GR=[(0, 17), (0.08, 0), (0.45, 0), (0.58, -24), (0.66, -42), (0.78, -12), (0.9, 8), (1.0, 17)])
RUN = dict(
    TH=[(0, 30), (0.18, 6), (0.34, -24), (0.48, -14), (0.65, 22), (0.8, 46), (0.92, 38), (1.0, 30)],
    KN=[(0, -16), (0.12, -36), (0.28, -20), (0.4, -34), (0.54, -92), (0.68, -112), (0.82, -70), (0.94, -22), (1.0, -16)],
    GR=[(0, 6), (0.07, 0), (0.24, 0), (0.37, -38), (0.5, -48), (0.7, -18), (0.88, 8), (1.0, 6)])

def pose_walk(t, T, P=WALK, run=False):
    p = t / T
    out = {}
    for s, L in S.items():
        ph = p + (0.0 if s == 1 else 0.5)
        th, kn, ft, toe = leg_pose(ph, P['TH'], P['KN'], P['GR'])
        out[f'thigh.{L}'] = (th, 0, s * (1.5 if not run else 1.0))
        out[f'shin.{L}'] = (kn, 0, 0)
        out[f'foot.{L}'] = (ft, 0, 0)
        out[f'toe.{L}'] = (toe, 0, 0)
    c = math.cos(TAU * p)
    if not run:
        bob = -0.022 * math.cos(2 * TAU * p) - 0.012
        out['hips'] = (2, -5 * c, 2.5 * math.sin(TAU * p))
        out['spine'] = (3, 3 * c, -1.2 * math.sin(TAU * p))
        out['chest'] = (2 + 1.0 * math.cos(2 * TAU * p), 4 * c, -1.0 * math.sin(TAU * p))
        out['neck'] = (-2, -1.5 * c, 0); out['head'] = (-3 - 0.8 * math.cos(2 * TAU * p), -1.0 * c, 0)
        for s, L in S.items():
            sw = -s * 17 * c          # arms opposite to legs
            out[f'shoulder.{L}'] = (0, 0, 0)
            out[f'upper_arm.{L}'] = (sw + 2, 0, s * -5)
            out[f'forearm.{L}'] = (14 + max(0, sw) * 0.7, 0, 0)
            out[f'hand.{L}'] = (4, 0, 0)
    else:
        bob = -0.03 * math.cos(2 * TAU * (p - 0.12)) - 0.045
        out['hips'] = (9, -8 * c, 3 * math.sin(TAU * p))
        out['spine'] = (6, 5 * c, -1.5 * math.sin(TAU * p))
        out['chest'] = (5 + 2 * math.cos(2 * TAU * p), 8 * c, -1.5 * math.sin(TAU * p))
        out['neck'] = (-6, -3 * c, 0); out['head'] = (-8, -2.5 * c, 0)
        for s, L in S.items():
            sw = -s * 34 * c
            out[f'shoulder.{L}'] = (0, 0, s * -2)
            out[f'upper_arm.{L}'] = (sw + 6, 0, s * -8)
            out[f'forearm.{L}'] = (72 + sw * 0.4, 0, 0)
            out[f'hand.{L}'] = (6, 0, 0)
    out['_loc'] = V((0, bob, 0))
    out['skirt_B'] = (0, 0, 0)
    return out

def pose_idle(t, T):
    b = math.sin(TAU * t / T)            # breath
    w = math.sin(TAU * t / T + 0.6)      # slow weight shift
    look = math.sin(TAU * t / T * 0.5 + 1.0)
    out = {'hips': (0, 0, 1.5 * w), 'spine': (1 + 0.6 * b, 0, -0.8 * w), 'chest': (1.4 * b, 0, -0.5 * w),
           'neck': (-1, 2 * look, 0), 'head': (-1.5 + 0.8 * b, 5 * look, 0.8 * w), 'skirt_B': (0, 0, 0)}
    for s, L in S.items():
        out[f'thigh.{L}'] = (1.5, 0, s * 1.0)
        out[f'shin.{L}'] = (-3.5 - (1.5 * w * s), 0, 0)
        out[f'foot.{L}'] = (2 + 1.5 * w * s * 0.5, 0, 0)
        out[f'toe.{L}'] = (0, 0, 0)
        out[f'shoulder.{L}'] = (0, 0, s * 0.6 * b)
        out[f'upper_arm.{L}'] = (3 + 0.8 * b, 0, s * -4)
        out[f'forearm.{L}'] = (10 + 1.5 * b, 0, 0)
        out[f'hand.{L}'] = (5, 0, 0)
    out['_loc'] = V((0.006 * w, -0.008 + 0.002 * b, 0))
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

def pose_wade(t, T):
    o = pose_walk(t, T)
    for s, L in S.items():  # lift the knees more, arms held out for balance
        th = o[f'thigh.{L}']; o[f'thigh.{L}'] = (th[0] * 1.2 + 6, th[1], th[2])
        sh = o[f'shin.{L}']; o[f'shin.{L}'] = (sh[0] * 1.25 - 4, sh[1], sh[2])
        ua = o[f'upper_arm.{L}']; o[f'upper_arm.{L}'] = (ua[0] * 0.6 + 6, ua[1], ua[2] - s * 16)
        fa = o[f'forearm.{L}']; o[f'forearm.{L}'] = (fa[0] + 16, 0, 0)
    o['spine'] = (o['spine'][0] + 6, o['spine'][1], o['spine'][2])
    return o

CLIPS = [  # name, duration (s), pose fn, loop
    ('idle', 4.0, pose_idle, True),
    ('walk', 1.04, lambda t, T: pose_walk(t, T, WALK, False), True),
    ('run', 0.72, lambda t, T: pose_walk(t, T, RUN, True), True),
    ('wade', 1.3, pose_wade, True),
    ('jump', 0.42, pose_jump, False),
    ('fall', 0.9, pose_fall, True),
    ('land', 0.5, pose_land, False),
    ('swim', 1.7, pose_swim, True),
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

def tri_count(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)
print('TRAVELER tris:', tri_count(body), 'verts:', len(body.data.vertices), 'materials:', len(body.data.materials))

# ---------------------------------------------------------------- export
def export_glb():
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True); body.select_set(True)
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
