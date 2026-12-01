"""
Fairway - the sandworm's head, third build, after docs/reference/sandworm_reference.png.

One solid, continuous mesh (no separate jaw shells): a bulky ringed skull that runs forward into a plated,
slightly flattened snout under two heavy brow ridges with sunken eyes, ending in thick rolled lips that
meet in a wide slit. The lips roll inward into a cavernous throat with deep lengthwise folds and rings of
teeth going back into the dark. Two rows of great curved fangs along both lips.

The mouth opens by shape keys (exported as glTF morph targets), so the skin of the cheeks stretches at the
corners of the mouth the way the reference does instead of two shells coming apart:
  'Half'  jaws half open    'Open'  jaws fully open (upper jaw up 42 deg, lower down 32 deg about the hinge)
The game blends 0 -> Half -> Open (two steps keep the arc round). Vertex colours carry the paint (crevices,
plate crests, sand caked on top, flesh lips, the throat going dark).

Origin at the jaw hinge, mouth toward +X, +Z up; the back of the skull is a round tube of radius 11 from
x = -14, where the game's body tube (worm.js) takes over at x = -12.
Run: /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/sandworm3.py -- export render
"""
import bpy, bmesh, math, os, sys, random
from mathutils import Vector as V, Matrix, noise

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['export', 'render']
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'models', 'sandworm_head.glb')
PREV = os.path.join(ROOT, 'blender', 'preview')
TAU = math.tau
random.seed(11)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def sm(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
def lerp(a, b, t): return a + (b - a) * t

def vc_mat(name, rough, spec=0.3):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'
    nt.links.new(a.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = rough
    return m
M_HIDE = vc_mat('Worm Hide', 0.72)
M_FANG = vc_mat('Worm Fang', 0.38)
M_EYE = bpy.data.materials.new('Worm Eye'); M_EYE.use_nodes = True
_b = next(n for n in M_EYE.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
_b.inputs['Base Color'].default_value = (0.05, 0.025, 0.01, 1); _b.inputs['Roughness'].default_value = 0.08

# ---------------------------------------------------------------- the meridian: one line from the back of the
# skull, forward over the snout, round the lip and back down the throat (x, radius, part)
CTRL = [(-14.0, 11.0, 'o'), (-11.0, 11.3, 'o'), (-7.5, 11.9, 'o'), (-4.0, 12.0, 'o'), (-0.5, 11.7, 'o'), (2.8, 11.2, 'o'),
        (6.5, 10.6, 'o'), (10.0, 9.8, 'o'), (12.4, 9.0, 'l'), (13.9, 8.1, 'l'), (14.2, 7.2, 'l'), (13.6, 6.6, 'l'), (12.3, 6.5, 'i'),
        (9.5, 7.1, 't'), (5.5, 7.7, 't'), (2.0, 7.8, 't'), (-0.5, 7.4, 't'), (-4.5, 6.6, 't'), (-8.5, 5.6, 't'), (-12.5, 4.6, 't'), (-16.5, 3.8, 't'), (-20.0, 3.2, 't')]
def catmull(P, n_out):
    """resample a polyline through P (list of (x, r)) to n_out points evenly by arc length (Catmull-Rom)"""
    dense = []
    for i in range(len(P) - 1):
        p0, p1, p2, p3 = P[max(0, i - 1)], P[i], P[i + 1], P[min(len(P) - 1, i + 2)]
        for k in range(24):
            t = k / 24; t2, t3 = t * t, t * t * t
            dense.append(tuple(0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3) for j in range(2)))
    dense.append(P[-1])
    L = [0.0]
    for i in range(1, len(dense)): L.append(L[-1] + math.dist(dense[i], dense[i - 1]))
    out, j = [], 0
    for k in range(n_out):
        s = L[-1] * k / (n_out - 1)
        while j < len(L) - 2 and L[j + 1] < s: j += 1
        f = (s - L[j]) / max(1e-9, L[j + 1] - L[j])
        out.append((lerp(dense[j][0], dense[j + 1][0], f), lerp(dense[j][1], dense[j + 1][1], f), s / L[-1]))
    return out
NU, NV = 260, 176
MER = catmull([(c[0], c[1]) for c in CTRL], NU + 1)
# arc-length position of the lip's front and of the inner lip edge (where the teeth stand)
def s_at(idx):
    L = [0.0]
    for i in range(1, len(CTRL)): L.append(L[-1] + math.dist(CTRL[i][:2], CTRL[i - 1][:2]))
    return L[idx] / L[-1]
S_LIPO, S_LIPF, S_LIPI, S_THR = s_at(8), s_at(10), s_at(11), s_at(13)

def shape(x, s):
    """(lateral scale, vertical scale) of the cross-section at meridian position s, x"""
    if s < S_LIPO:          # outside: the snout flattens a little and widens
        return lerp(1.0, 1.07, sm(-6, 9, x)), lerp(1.0, 0.8, sm(-6, 11, x))
    if s < S_LIPI:          # the lip rolls round and in, closing to a slit
        k = sm(S_LIPO, S_LIPI, s)
        return 1.07, lerp(0.8, 0.13, k * k)
    k = sm(S_LIPI, S_LIPI + 0.12, s)   # the throat opens back out to round
    return lerp(1.07, 1.0, k), lerp(0.13, 0.95, sm(12.0, 3.0, x))

def detail(x, r, th, s, p):
    """displacement along the normal-ish radial (m), and paint factors (cavity, crest, lipness)"""
    d, cav, crest = 0.0, 0.0, 0.0
    up = math.sin(th)
    if s < S_LIPO:
        # rings round the skull, fading out onto the snout
        ring = (0.5 + 0.5 * math.cos(TAU * x / 1.7)) ** 4 * (1 - sm(-3, 3, x))
        ring2 = (0.5 + 0.5 * math.cos(TAU * x / 5.0)) ** 2 * (1 - sm(-1, 4, x))
        d += 0.16 * ring + 0.3 * ring2; crest += ring * 0.6
        # plates over the snout: a cell pattern, crests between the seams
        dist, _ = noise.voronoi(V((x * 1.05, p.y * 0.8, p.z * 0.8)))
        seam = sm(0.0, 0.16, dist[1] - dist[0])
        pk = sm(-6, 1, x) * (1 - 0.6 * sm(10, 12.5, x))
        d += pk * (0.16 * seam - 0.1); cav += pk * (1 - seam) * 0.9; crest += pk * seam * 0.4
        # heavy brows over the eyes, and the eye pits
        for side in (-1, 1):
            tb = math.pi / 2 - side * 0.62
            dt = math.atan2(math.sin(th - tb), math.cos(th - tb))
            d += 1.9 * math.exp(-((x - 5.0) / 3.6) ** 2 - ((dt + side * 0.03 * (x - 5)) / 0.26) ** 2)
            crest += 0.5 * math.exp(-((x - 5.0) / 3.6) ** 2 - (dt / 0.2) ** 2)
            te = math.pi / 2 - side * 0.98
            de = math.atan2(math.sin(th - te), math.cos(th - te))
            pit = math.exp(-((x - 6.0) / 1.3) ** 2 - (de / 0.16) ** 2)
            d -= 1.0 * pit; cav += pit * 1.4
        # wrinkles running up from the lips
        d += 0.13 * math.sin(th * 54 + x * 0.6) * sm(7, 11.5, x)
        cav += 0.35 * max(0, -math.sin(th * 54 + x * 0.6)) * sm(7, 11.5, x)
    elif s < S_LIPI + 0.01:
        # the lip: thick, wrinkled across
        w = math.sin(th * 70)
        d += 0.16 * w; cav += 0.4 * max(0, -w)
    else:
        # the throat: deep lengthwise folds and rings
        f = (0.5 + 0.5 * math.sin(th * 24 + x * 0.15)) ** 2
        d -= 0.55 * f; cav += 0.5 * (1 - f)
        d -= 0.18 * (0.5 + 0.5 * math.cos(TAU * x / 1.6)) ** 3
    d += 0.09 * noise.noise(p * 0.55) + 0.04 * noise.noise(p * 2.1)
    return d, cav, crest

# ---------------------------------------------------------------- build the hide
bm = bmesh.new()
col_l = bm.loops.layers.color.new('Col')
rows, paint = [], []
for i, (x, r, s) in enumerate(MER):
    row = []
    for j in range(NV):
        th = TAU * j / NV
        fy, fz = shape(x, s)
        base = V((x, math.cos(th) * r * fy, math.sin(th) * r * fz))
        d, cav, crest = detail(x, r, th, s, base)
        inward = -1.0 if s > S_LIPI else 1.0
        rad = V((0, math.cos(th) * fy, math.sin(th) * fz)).normalized()
        # on the lip roll the surface faces forward: push along x too
        if S_LIPO <= s <= S_LIPI: rad = (rad + V((sm(S_LIPO, S_LIPF, s) * 1.2, 0, 0))).normalized()
        p = base + rad * d * inward
        row.append(bm.verts.new(p))
        # paint
        hide = V((0.42, 0.26, 0.14)).lerp(V((0.53, 0.35, 0.19)), 0.5 + 0.5 * noise.noise(p * 0.3))
        c = hide * (1 - 0.45 * min(1, cav)) + V((0.1, 0.07, 0.04)) * min(1, crest)
        sand = sm(0.45, 0.95, math.sin(th)) * (0.55 + 0.45 * noise.noise(p * 0.4 + V((3, 1, 2)))) * (1 if s < S_LIPO else 0)
        c = c.lerp(V((0.70, 0.53, 0.34)), max(0, min(0.7, sand)))
        if s >= S_LIPO:
            flesh = V((0.38, 0.14, 0.10)) * (1 - 0.35 * min(1, cav))
            c = c.lerp(flesh, sm(S_LIPF - 0.005, S_LIPI, s))
        if s > S_LIPI:
            c = c.lerp(V((0.03, 0.01, 0.01)), sm(6, -14, x))
        paint.append((p, c))
    rows.append(row)
cols = [[paint[i * NV + j][1] for j in range(NV)] for i in range(len(MER))]
for i in range(len(rows) - 1):
    for j in range(NV):
        j1 = (j + 1) % NV
        f = bm.faces.new((rows[i][j], rows[i + 1][j], rows[i + 1][j1], rows[i][j1]))
        for lp in f.loops:
            ii = i if lp.vert in (rows[i][j], rows[i][j1]) else i + 1
            jj = j if lp.vert in (rows[i][j], rows[i + 1][j]) else j1
            c = cols[ii][jj]; lp[col_l] = (c.x, c.y, c.z, 1.0)
# a dark cap deep in the throat (nothing to see past it)
cap = bm.faces.new(list(reversed(rows[-1])))
for lp in cap.loops: lp[col_l] = (0.01, 0.005, 0.005, 1)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
me = bpy.data.meshes.new('Worm_Head'); bm.to_mesh(me); bm.free()
me.materials.append(M_HIDE)
for p in me.polygons: p.use_smooth = True
head = bpy.data.objects.new('Worm_Head', me); scene.collection.objects.link(head)

# ---------------------------------------------------------------- fangs and teeth
def lip_point(s_target, th):
    """the point on the hide at meridian position s, angle th (before detail), and its inward direction"""
    for i in range(len(MER) - 1):
        if MER[i + 1][2] >= s_target: break
    x, r, s = MER[i]
    fy, fz = shape(x, s)
    return V((x, math.cos(th) * r * fy, math.sin(th) * r * fz)), V((0, -math.cos(th), -math.sin(th)))
teeth = []
def fang(base, d, back, length, r0, seg=7, sides=7):
    bm = bmesh.new(); col = bm.loops.layers.color.new('Col'); rings = []
    p = V(base); dd = V(d).normalized(); bk = V(back).normalized()
    pts = []
    for k in range(seg + 1):
        t = k / seg
        pts.append(p + dd * length * t + bk * length * 0.38 * t * t)
    for k, c in enumerate(pts):
        t = k / seg
        tg = (pts[min(k + 1, seg)] - pts[max(k - 1, 0)]).normalized()
        a = tg.orthogonal().normalized(); b = tg.cross(a)
        rr = r0 * (1 - t) ** 0.9 + 0.006
        rings.append([bm.verts.new(c + (a * math.cos(q / sides * TAU) + b * math.sin(q / sides * TAU)) * rr) for q in range(sides)])
    tip = bm.verts.new(pts[-1] + (pts[-1] - pts[-2]).normalized() * r0 * 0.4)
    for k in range(seg):
        for q in range(sides):
            f = bm.faces.new((rings[k][q], rings[k][(q + 1) % sides], rings[k + 1][(q + 1) % sides], rings[k + 1][q]))
            for lp in f.loops:
                t = k / seg; c = V((0.25, 0.14, 0.08)).lerp(V((0.86, 0.80, 0.66)), sm(0.0, 0.45, t))
                lp[col] = (c.x, c.y, c.z, 1)
    for q in range(sides):
        f = bm.faces.new((rings[seg][q], rings[seg][(q + 1) % sides], tip))
        for lp in f.loops: lp[col] = (0.9, 0.86, 0.74, 1)
    me = bpy.data.meshes.new('Fang'); bm.to_mesh(me); bm.free(); me.materials.append(M_FANG)
    for pg in me.polygons: pg.use_smooth = True
    o = bpy.data.objects.new('Fang', me); scene.collection.objects.link(o); o['root'] = list(base); teeth.append(o)
N_FANG = 34
for row, (sv, lmul, rmul) in enumerate(((S_LIPI - 0.004, 1.0, 1.0), (S_LIPI + 0.02, 0.5, 0.7))):
    for k in range(N_FANG):
        if row == 1 and k % 2: continue
        th = TAU * (k + 0.5 * row + random.uniform(-0.15, 0.15)) / N_FANG
        up = math.sin(th)
        if abs(up) < 0.3: continue                      # none in the corners of the mouth
        base, inward = lip_point(sv, th)
        base += inward * 0.05
        front = 0.65 + 0.35 * abs(up) ** 2
        big = 1.5 if random.random() < 0.18 else 1.0
        L = (1.3 + 1.1 * front + random.uniform(-0.3, 0.3)) * lmul * big
        d = (inward * 1.0 + V((0.55, 0, 0))).normalized()
        fang(base, d, V((-1, 0, 0)) + inward * 0.35, L, (0.4 + 0.16 * front) * rmul * (1.15 if big > 1 else 1))
# rings of teeth down the throat
for xr, n, L in ((7.5, 30, 0.9), (3.0, 34, 0.75), (-1.5, 34, 0.6), (-6.0, 30, 0.5)):
    for k in range(n):
        th = TAU * (k + random.random() * 0.4) / n
        i = min(range(len(MER)), key=lambda i: abs(MER[i][0] - xr) + (0 if MER[i][2] > S_THR else 99))
        x, r, s = MER[i]; fy, fz = shape(x, s)
        base = V((x, math.cos(th) * r * fy * 0.93, math.sin(th) * r * fz * 0.93))
        inward = V((0, -math.cos(th), -math.sin(th)))
        fang(base, (inward + V((-0.7, 0, 0))).normalized(), V((-1, 0, 0)), L * random.uniform(0.8, 1.2), 0.11, seg=4, sides=5)
# the eyes: dull glossy amber beads sunk under the brows
for side in (-1, 1):
    te = math.pi / 2 - side * 0.98
    for i in range(len(MER)):
        if MER[i][0] > 6.0 and MER[i][2] < S_LIPO: break
    x, r, s = MER[i]; fy, fz = shape(x, s)
    c = V((6.0, math.cos(te) * r * fy * 0.975, math.sin(te) * r * fz * 0.985))
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=8, radius=0.5)
    for v in bm.verts: v.co = V((v.co.x * 1.6, v.co.y * 0.8, v.co.z * 0.55)) + c
    em = bpy.data.meshes.new('Eye'); bm.to_mesh(em); bm.free(); em.materials.append(M_EYE)
    for pg in em.polygons: pg.use_smooth = True
    eo = bpy.data.objects.new('Eye', em); scene.collection.objects.link(eo); eo['root'] = list(c); teeth.append(eo)

# ---------------------------------------------------------------- the open mouth, as shape keys
HINGE = V((-4.0, 0.0, 0.0))
def weights(p):
    k = sm(-8.0, -1.0, p.x)                            # nothing moves behind the hinge
    if k <= 0: return 0.0, 0.0
    zr = p.z / max(2.0, math.hypot(p.y, p.z) * 0.55)  # how far up / down the head this is
    return sm(-0.05, 0.45, zr) * k, sm(0.05, -0.45, zr) * k
def jaw_open(p, wu, wl, a_up, a_lo):
    q = p - HINGE
    if wu > 0: q = Matrix.Rotation(-a_up * wu, 3, 'Y') @ q
    if wl > 0: q = Matrix.Rotation(a_lo * wl, 3, 'Y') @ q
    return q + HINGE
for o in [head] + teeth:
    o.shape_key_add(name='Basis')
    root = V(o['root']) if 'root' in o else None
    rw = weights(root) if root is not None else None    # teeth and eyes move rigidly with their root
    for name, f in (('Half', 0.5), ('Open', 1.0)):
        sk = o.shape_key_add(name=name, from_mix=False)
        for v in o.data.vertices:
            wu, wl = rw if rw else weights(v.co)
            sk.data[v.index].co = jaw_open(v.co, wu, wl, math.radians(42) * f, math.radians(32) * f)
# join the teeth and eyes into the hide (shape keys merge by name)
bpy.ops.object.select_all(action='DESELECT')
for o in teeth: o.select_set(True)
head.select_set(True); bpy.context.view_layer.objects.active = head
bpy.ops.object.join()
head = bpy.context.view_layer.objects.active; head.name = 'Worm_Head'
ca = head.data.color_attributes
print('COLOR ATTRS', [(a.name, a.domain, a.data_type) for a in ca])
for a in [a for a in ca if a.name != 'Col']: ca.remove(a)
ca.active_color = ca['Col']; ca.render_color_index = ca.active_color_index
print('WORM verts', len(head.data.vertices), 'faces', len(head.data.polygons))

if 'render' in ARGS:
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'CYCLES'):
        try: scene.render.engine = eng; break
        except TypeError: continue
    scene.render.resolution_x, scene.render.resolution_y = 1400, 900
    wd = bpy.data.worlds.new('W'); scene.world = wd; wd.use_nodes = True
    next(n for n in wd.node_tree.nodes if n.type == 'BACKGROUND').inputs['Color'].default_value = (0.85, 0.72, 0.55, 1)
    ld = bpy.data.lights.new('Sun', 'SUN'); ld.energy = 4.5
    so = bpy.data.objects.new('Sun', ld); scene.collection.objects.link(so); so.rotation_euler = (math.radians(40), math.radians(10), math.radians(150))
    cd = bpy.data.cameras.new('C'); cd.lens = 40; cam = bpy.data.objects.new('C', cd); scene.collection.objects.link(cam); scene.camera = cam
    keys = head.data.shape_keys.key_blocks
    for nm, eye, tgt, open_ in (('worm3_open', (42, -26, 6), (2, 0, 1), 1.0), ('worm3_front', (46, 4, 3), (0, 0, 0), 1.0),
                                ('worm3_closed', (30, -36, 10), (-2, 0, 0), 0.0), ('worm3_side', (4, -48, 4), (-1, 0, 1), 0.6)):
        keys['Half'].value = min(1, open_ * 2) if open_ <= 0.5 else 2 - open_ * 2
        keys['Open'].value = max(0, open_ * 2 - 1)
        cam.location = V(eye); cam.rotation_euler = (V(tgt) - V(eye)).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(PREV, f'{nm}.png'); bpy.ops.render.render(write_still=True)
    keys['Half'].value = 0; keys['Open'].value = 0
if 'export' in ARGS:
    bpy.ops.object.select_all(action='DESELECT'); head.select_set(True)
    kw = dict(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=False, export_animations=False, export_morph=True)
    try: bpy.ops.export_scene.gltf(**kw, export_vertex_color='ACTIVE')
    except TypeError: bpy.ops.export_scene.gltf(**kw, export_colors=True)
    print('EXPORTED', OUT, round(os.path.getsize(OUT) / 1e6, 2), 'MB')
