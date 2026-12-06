"""
Fairway - the Fairaway wanderer: regions and flat colours.

The sculpt (blender/src/fairawaycharacter.glb) is one shell with no UVs and no materials. Here every face is given a
region (mask, hood, cowl, tunic, sleeve, wraps, hand, trousers, boots ...) from where it sits on the body, and each
region a flat, painted colour. Used by blender/fairaway.py; run on its own to preview the regions:

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/fairaway_paint.py -- preview

Conventions as in traveler.py: Z up, the figure faces -Y, its left is +X, feet at z = 0, scaled to the traveler.
"""
import bpy, bmesh, math, os, sys
from mathutils import Vector as V
from mathutils.bvhtree import BVHTree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'blender', 'src', 'fairawaycharacter.glb')
SCALE = 0.92            # the sculpt is ~1.98 m to the hood's tip; this sets its joints on the traveler's skeleton

def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)

# flat, painted colours (sRGB hex) and roughness
PALETTE = {
    'M_FwMask':     ('#ece3d0', 0.55),   # bone-white beak mask
    'M_FwMaskDark': ('#1b1716', 0.6),    # the eyes, the dark under the beak
    'M_FwMaskRed':  ('#b2382a', 0.6),    # a red stroke down the beak
    'M_FwHood':     ('#2f4560', 0.9),    # deep indigo-blue hood
    'M_FwHoodIn':   ('#1e2a3a', 0.95),   # the hood's lining, in shadow
    'M_FwCowl':     ('#b2402e', 0.9),    # madder-red cowl scarf
    'M_FwTunic':    ('#e0cfa6', 0.92),   # sand-cream tunic
    'M_FwTunicHem': ('#c79a4a', 0.85),   # an ochre band along the hem
    'M_FwUnder':    ('#3f5a6e', 0.92),   # the under-shirt sleeves (slate blue)
    'M_FwWrap':     ('#d8ccb0', 0.95),   # linen wraps (forearms, shins)
    'M_FwSkin':     ('#b98463', 0.7),
    'M_FwTrousers': ('#6b4a36', 0.95),   # warm umber trousers
    'M_FwCuff':     ('#3a2a22', 0.9),    # dark ties at the trouser cuffs
    'M_FwBoot':     ('#4a3428', 0.75),
    'M_FwSole':     ('#231912', 0.8),
}

def load_sculpt():
    """import the sculpt, scale it, stand it on z = 0; returns the mesh object"""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=SRC)
    ob = next(o for o in bpy.data.objects if o not in before and o.type == 'MESH')
    for o in list(bpy.data.objects):
        if o not in before and o is not ob: bpy.data.objects.remove(o)
    ob.parent = None
    me = ob.data
    me.transform(ob.matrix_world); ob.matrix_world.identity()
    mnz = min(v.co.z for v in me.vertices)
    for v in me.vertices: v.co = V((v.co.x * SCALE, v.co.y * SCALE, (v.co.z - mnz) * SCALE))
    me.materials.clear()
    for p in me.polygons: p.use_smooth = True
    ob.name = me.name = 'Fairaway'
    return ob

def smooth(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)

# the arm's line (left side; mirrored for the right): shoulder, elbow, wrist, fingertips
ARM_LINE = [V((0.19, 0.03, 1.42)), V((0.262, 0.04, 1.13)), V((0.274, -0.005, 0.935)), V((0.272, -0.01, 0.77))]

def seg_dist(p, a, b):
    ab = b - a; t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
    return (p - (a + ab * t)).length

def rule(c, n, occluded):
    """first guess at a face's region from where it sits"""
    x, y, z = c; ax = abs(x)
    q = V((ax, y, z))
    d_hand = seg_dist(q, ARM_LINE[2], ARM_LINE[3])
    d_fore = seg_dist(q, ARM_LINE[1], ARM_LINE[2])
    # ---- head: the mask inside the hood's opening, the hood round it
    if z > 1.585:
        # the mask is the face plate inside the hood's opening; the hood's rim runs from its peak down behind the beak
        y_rim = -0.015 - 0.06 * smooth(1.60, 1.80, z)
        if y < y_rim and ax < 0.022 + 0.046 * smooth(1.6, 1.68, z) and z < 1.785:
            return 'mask' if not occluded(V((0, -1, 0)), 0.3) else 'hoodin'
        return 'hood'
    # ---- the cowl round the neck: its lower edge dips at the front
    if z > 1.465 + min(1.0, ax / 0.125) * 0.045 and ax < 0.15:
        return 'cowl'
    # ---- arms (the sleeves above the elbow are the tunic's own)
    if z < 0.955 and (d_hand < 0.05 or (ax > 0.258 and z > 0.74)): return 'skin'
    if 0.955 <= z < 1.12 and d_fore < 0.06: return 'wrap'
    if 1.12 <= z < 1.175 and d_fore < 0.085: return 'under'
    # ---- the tunic to its hem; the front flap falls lowest toward the left knee
    hem = 0.96
    if y < 0.02:
        t = smooth(-0.14, 0.17, x)
        hem = 0.955 - 0.17 * t if x < 0.175 else min(0.955, 0.79 + (x - 0.175) * 4)
    if hem - 0.07 < z < hem + 0.05 and ax < 0.26:
        # along the hem the tunic overhangs the trousers: under it, the trousers; its rolled edge, the tunic
        if n.z < -0.3: return 'tunic'
        if y < 0.05 and n.y < 0.3 and occluded(V((0, -1, 0)), 0.08): return 'trousers'   # behind the flap
        return 'trousers' if occluded(V((0, 0, 1)), 0.1) else 'tunic'
    if z > hem: return 'tunic'
    if z > 0.40: return 'trousers'
    if z > 0.355: return 'cuff'
    if z > 0.165: return 'wrap'
    if z > 0.028: return 'boot'
    return 'sole'

def classify(ob, band=4, crease_k=40.0):
    """region name per face: the rule's guess, then every border is let settle into the nearest fold of the cloth
    (a geodesic flood from the faces well inside each region, where crossing a crease costs a lot)"""
    import heapq
    me = ob.data
    bm = bmesh.new(); bm.from_mesh(me); bm.normal_update()
    tree = BVHTree.FromBMesh(bm)
    bm.faces.ensure_lookup_table()
    C = [f.calc_center_median() for f in bm.faces]; N = [f.normal.copy() for f in bm.faces]
    R = []
    for f in bm.faces:
        c = C[f.index]
        def occluded(d, dist, c=c):
            return tree.ray_cast(c + d * 0.004, d, dist)[0] is not None
        R.append(rule(c, f.normal, occluded))
    nb = [[g.index for e in f.edges for g in e.link_faces if g is not f] for f in bm.faces]
    bm.free()
    # faces near a border are uncertain
    dist = [None] * len(R)
    front = [i for i in range(len(R)) if any(R[j] != R[i] for j in nb[i])]
    for i in front: dist[i] = 0
    for k in range(1, band + 1):
        nxt = []
        for i in front:
            for j in nb[i]:
                if dist[j] is None: dist[j] = k; nxt.append(j)
        front = nxt
    # flood from the certain faces; a crease is expensive to cross
    best = [math.inf] * len(R); lab = list(R); h = []
    for i in range(len(R)):
        if dist[i] is None: best[i] = 0.0; h.append((0.0, i))
    heapq.heapify(h)
    while h:
        d, i = heapq.heappop(h)
        if d > best[i]: continue
        for j in nb[i]:
            if dist[j] is None: continue
            w = (C[i] - C[j]).length * (1 + crease_k * max(0.0, 1 - N[i].dot(N[j])))
            if d + w < best[j]: best[j] = d + w; lab[j] = lab[i]; heapq.heappush(h, (d + w, j))
    # tidy: a face whose neighbours mostly agree on another region joins them
    for _ in range(2):
        out = list(lab)
        for i in range(len(lab)):
            cnt = {}
            for j in nb[i]: cnt[lab[j]] = cnt.get(lab[j], 0) + 1
            if cnt:
                m = max(cnt, key=cnt.get)
                if m != lab[i] and cnt[m] >= 2 and cnt.get(lab[i], 0) == 0: out[i] = m
        lab = out
    return lab

REGION_MAT = {'mask': 'M_FwMask', 'maskdark': 'M_FwMaskDark', 'maskred': 'M_FwMaskRed', 'hood': 'M_FwHood', 'hoodin': 'M_FwHoodIn',
              'cowl': 'M_FwCowl', 'tunic': 'M_FwTunic', 'hem': 'M_FwTunicHem', 'under': 'M_FwUnder', 'wrap': 'M_FwWrap',
              'skin': 'M_FwSkin', 'trousers': 'M_FwTrousers', 'cuff': 'M_FwCuff', 'boot': 'M_FwBoot', 'sole': 'M_FwSole'}

def make_mats():
    mats = {}
    for name, (hexc, rough) in PALETTE.items():
        m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
        m.use_nodes = True
        b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        b.inputs['Base Color'].default_value = (*srgb(hexc), 1)
        b.inputs['Roughness'].default_value = rough
        mats[name] = m
    return mats

def cut_regions(ob, labels, iters=5):
    """clean borders: each region's share of the faces round a vertex is smoothed over the mesh, and the faces are
    cut along the curve where one region's share overtakes the others', so a colour ends on a smooth line instead of
    on the sculpt's ragged triangle edges. Returns the new labels per face."""
    import numpy as np
    names = sorted(set(labels)); RN = len(names); ri = {n: i for i, n in enumerate(names)}
    me = ob.data
    bm = bmesh.new(); bm.from_mesh(me)
    bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    nv = len(bm.verts)
    F = np.zeros((nv, RN))
    for f, l in zip(bm.faces, labels):
        a = f.calc_area()
        for v in f.verts: F[v.index, ri[l]] += a
    F /= np.maximum(F.sum(1, keepdims=True), 1e-12)
    nbr = [[e.other_vert(v).index for e in v.link_edges] for v in bm.verts]
    for _ in range(iters):
        G = np.array([F[n].mean(0) if n else F[i] for i, n in enumerate(nbr)])
        F = 0.5 * F + 0.5 * G
    lay = [bm.verts.layers.float.new(f'r{i}') for i in range(RN)]
    for v in bm.verts:
        for i in range(RN): v[lay[i]] = float(F[v.index, i])
    def field(v): return [v[l] for l in lay]
    for r in range(RN):
        def g(v):
            f = field(v); o = max(f[:r] + f[r + 1:]) if RN > 1 else 0.0
            d = f[r] - o
            return d if abs(d) > 1e-6 else 1e-6
        gv = {v: g(v) for v in bm.verts}
        cross = [e for e in bm.edges if (gv[e.verts[0]] > 0) != (gv[e.verts[1]] > 0)]
        newv = set()
        for e in cross:
            a, b = e.verts; ga, gb = gv[a], gv[b]
            t = ga / (ga - gb)
            fa, fb = field(a), field(b)
            _, nvx = bmesh.utils.edge_split(e, a, t)
            for i in range(RN): nvx[lay[i]] = fa[i] + (fb[i] - fa[i]) * t
            gv[nvx] = 0.0; newv.add(nvx)
        faces = {f for v in newv for f in v.link_faces}
        for f in faces:
            vs = [v for v in f.verts if v in newv]
            if len(vs) == 2 and not any(e.other_vert(vs[0]) is vs[1] for e in vs[0].link_edges):
                bmesh.ops.connect_verts(bm, verts=vs)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    out = []
    for f in bm.faces:
        acc = [0.0] * RN
        for v in f.verts:
            for i, x in enumerate(field(v)): acc[i] += x
        out.append(names[max(range(RN), key=lambda i: acc[i])])
    for l in lay: bm.verts.layers.float.remove(l)
    bm.to_mesh(me); bm.free()
    if hasattr(me, 'free_normals_split'): me.free_normals_split()
    try: bpy.context.view_layer.objects.active = ob; bpy.ops.mesh.customdata_custom_splitnormals_clear()
    except Exception: pass
    for p in me.polygons: p.use_smooth = True
    return out

def detail(ob, labels):
    """small painted details: the eye holes of the mask dark"""
    me = ob.data
    bm = bmesh.new(); bm.from_mesh(me); bm.normal_update(); tree = BVHTree.FromBMesh(bm); bm.faces.ensure_lookup_table()
    out = list(labels)
    for f in bm.faces:
        if labels[f.index] != 'mask': continue
        c = f.calc_center_median(); n = f.normal
        # inside an eye hole: open sky is hard to see from the bottom of the pocket
        hits = 0
        for d in (n, (n + V((0.5, 0, 0))).normalized(), (n + V((-0.5, 0, 0))).normalized(), (n + V((0, 0, 0.5))).normalized(), (n + V((0, 0, -0.5))).normalized()):
            if tree.ray_cast(c + n * 0.002, d, 0.045)[0] is not None: hits += 1
        if hits >= 3: out[f.index] = 'maskdark'
    bm.free()
    return out

def paint(ob, regions=None, clean=True):
    regions = regions or classify(ob)
    if clean: regions = cut_regions(ob, regions)
    regions = detail(ob, regions)
    mats = make_mats()
    me = ob.data
    order = list(PALETTE.keys())
    me.materials.clear()
    for k in order: me.materials.append(mats[k])
    idx = {k: i for i, k in enumerate(order)}
    for p, r in zip(me.polygons, regions): p.material_index = idx[REGION_MAT[r]]
    return regions

# ---------------------------------------------------------------- preview
def preview(ob, out, size=(600, 900)):
    sc = bpy.context.scene
    for e in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
        try: sc.render.engine = e; break
        except TypeError: pass
    sc.render.resolution_x, sc.render.resolution_y = size
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (0.55, 0.6, 0.68, 1); bg.inputs[1].default_value = 1.0
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
    sun.rotation_euler = (0.8, 0.15, 0.5); sun.data.energy = 3
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 2.0
    shots = []
    for name, ang, h in (('front', 0, 0), ('side', 90, 0), ('back', 180, 0), ('threeq', -40, 0.4)):
        a = math.radians(ang)
        d = V((math.sin(a), -math.cos(a), h)).normalized()
        cam.location = V((0, 0, 0.92)) + d * 5
        cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        fp = f'{out}_{name}.png'; sc.render.filepath = fp; bpy.ops.render.render(write_still=True); shots.append(fp)
    return shots

if __name__ == '__main__' and 'preview' in sys.argv:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ob = load_sculpt()
    paint(ob)
    out = sys.argv[sys.argv.index('preview') + 1] if len(sys.argv) > sys.argv.index('preview') + 1 else os.path.join(ROOT, 'blender', 'preview', 'fair_regions')
    preview(ob, out)
