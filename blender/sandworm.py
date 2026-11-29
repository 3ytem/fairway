"""
Fairway - the sandworm's head (the body is drawn by the game as a ringed tube along its path).

A vast armoured head ~21 m across: a ridged collar of plates with a heavy brow and deep-set eyes,
two jaws shaped like a reptile's snout that meet in a long lipless slit and open up and down into a
ringed throat; long curved fangs along both lips with a second row behind, and rings of teeth going
down the throat into the dark.

Separate objects (one hierarchy):
  Worm_Head        - collar, brow, eyes, throat; origin on the jaw hinge line (x = 0), facing +X
  Worm_Jaw_Upper   - child of the head, origin on the hinge; the game rotates it (+ = opens)
  Worm_Jaw_Lower   - child of the head, origin on the hinge
The body joins the back of the collar at x = -12 (radius 11).

Run: /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/sandworm.py -- export render
Blender frame: mouth toward +X, +Z up. 1 unit = 1 m.
"""
import bpy, bmesh, math, os, sys, random
from mathutils import Vector as V, Matrix, noise

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['export']
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'models', 'sandworm_head.glb')
PREV = os.path.join(ROOT, 'blender', 'preview')
TAU = math.tau
random.seed(5)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
COLL = bpy.data.collections.new('Worm'); scene.collection.children.link(COLL)

R = 11.0            # body radius
A_F, B_J, C_U, C_L = 9.0, 11.2, 10.6, 9.8   # jaw ellipsoid: forward reach, half width, upper height, lower depth
BACK = -12.0        # where the body tube joins

def mat(name, col, rough, metal=0.0, emit=None, es=0.0, vcol=False):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if vcol:
        a = m.node_tree.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'
        mx = m.node_tree.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs['Factor'].default_value = 1.0
        mx.inputs[7].default_value = (*col, 1)
        m.node_tree.links.new(a.outputs['Color'], mx.inputs[6]); m.node_tree.links.new(mx.outputs[2], b.inputs['Base Color'])
    if emit:
        for k in ('Emission Color', 'Emission'):
            if k in b.inputs: b.inputs[k].default_value = (*emit, 1); break
        if 'Emission Strength' in b.inputs: b.inputs['Emission Strength'].default_value = es
    return m
M = {
    'skin': mat('Worm Skin', (1, 1, 1), 0.82, vcol=True),
    'gum': mat('Worm Gum', (0.24, 0.10, 0.08), 0.45),
    'throat': mat('Worm Throat', (1, 1, 1), 0.35, vcol=True),
    'tooth': mat('Worm Tooth', (0.78, 0.70, 0.55), 0.38),
    'eye': mat('Worm Eye', (0.03, 0.025, 0.02), 0.08, emit=(0.35, 0.18, 0.04), es=0.4),
}

def mesh_obj(name, verts, faces, m, cols=None, smooth=True, parent=None):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], faces); me.validate(verbose=False); me.update()
    me.materials.append(m)
    for p in me.polygons: p.use_smooth = smooth
    if cols is not None:
        ca = me.color_attributes.new('Col', 'BYTE_COLOR', 'POINT')
        for i, c in enumerate(cols): ca.data[i].color = (*c, 1.0)
    ob = bpy.data.objects.new(name, me); COLL.objects.link(ob)
    if parent: ob.parent = parent
    return ob

def grid_faces(nu, nv, wrap_v=False, flip=False):
    f = []
    vv = nv if wrap_v else nv - 1
    for i in range(nu - 1):
        for j in range(vv):
            a = i * nv + j; b = i * nv + (j + 1) % nv; c = (i + 1) * nv + j; d = (i + 1) * nv + (j + 1) % nv
            f.append((a, c, d, b) if not flip else (a, b, d, c))
    return f

def scales(u, v, k1=1.0):
    # overlapping scales: rows offset every other line, each scale a raised rounded plate with a lip
    rv = v * k1; row = math.floor(rv); fu = (u * k1 + 0.5 * (row % 2)) % 1.0; fv = rv - row
    return (1 - fv) ** 0.6 * math.sin(math.pi * fu) ** 0.5

def skin_col(x, y, z, groove, dust):
    n = noise.noise(V((x * 0.15, y * 0.15, z * 0.15)))
    base = V((0.41, 0.25, 0.13)) * (0.85 + 0.25 * n)
    base = base.lerp(V((0.22, 0.13, 0.08)), groove)          # dark in the grooves
    base = base.lerp(V((0.62, 0.45, 0.28)), dust)            # sand caked on top
    return (base.x, base.y, base.z)

# ---------------------------------------------------------------- collar (back of the head): plates, brow, eyes
NX, NA = 90, 128
verts, cols = [], []
for i in range(NX):
    t = i / (NX - 1); x = BACK + (0.0 - BACK) * t
    for j in range(NA):
        a = j / NA * TAU; ca, sa = math.cos(a), math.sin(a)
        # cross-section blends from the round body to the jaws' ellipse at the hinge
        ry = R + (B_J + 0.25 - R) * t ** 1.5
        rz = R + ((C_U if sa > 0 else C_L) + 0.25 - R) * t ** 1.5
        ring = 0.5 + 0.5 * math.cos(TAU * x / 1.9)                 # annular plates
        ridge = 0.45 * ring ** 3
        sc = 0.10 * scales(a / TAU * 90, x / 0.8)
        brow = 1.6 * max(0.0, sa) ** 3 * math.exp(-((x + 5.0) / 3.0) ** 2)    # heavy brow behind the jaw
        front = 1.0 - min(1.0, max(0.0, (x + 1.8) / 1.8)) ** 2        # everything settles flush with the jaws at the hinge
        off = (ridge + sc + brow + 0.25 * noise.noise(V((x * 0.3, ca * 3, sa * 3)))) * front + 0.12
        verts.append(V((x, ca * (ry + off), sa * (rz + off))))
        groove = (1 - ring) ** 4 * 0.8 + (1 - sc / 0.10) * 0.15
        cols.append(skin_col(x, ca * ry, sa * rz, min(1, groove), max(0, sa) ** 2 * 0.35 * (0.6 + 0.4 * noise.noise(V((x * 0.2, a * 3, 1))))))
collar = mesh_obj('Worm_Head', verts, grid_faces(NX, NA, True), M['skin'], cols)
head = collar
# eyes: deep-set, glossy, under the brow just behind the hinge
for s in (-1, 1):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.95, location=(-2.6, s * (B_J - 0.1), 3.1), segments=24, ring_count=12)
    e = bpy.context.active_object; e.name = f'Worm_Eye_{s}'; e.scale = (1.0, 0.55, 0.8)
    e.data.materials.append(M['eye']); [setattr(p, 'use_smooth', True) for p in e.data.polygons]
    bpy.context.view_layer.objects.active = e; bpy.ops.object.transform_apply(scale=True)
    e.users_collection[0].objects.unlink(e); COLL.objects.link(e)
    # a ring of hard scales around each eye
    vv, cc = [], []
    for k in range(3):
        for j in range(24):
            a = j / 24 * TAU; rr = 1.1 + 0.35 * k
            vv.append(V((-2.6 + math.cos(a) * rr, s * (B_J - 0.1 + 0.25 + 0.12 * (2 - k)), 3.1 + math.sin(a) * rr * 0.8)))
            cc.append(skin_col(0, 0, 0, 0.6 - 0.2 * k, 0))
    ro = mesh_obj(f'Worm_EyeRing_{s}', vv, grid_faces(3, 24, True, flip=s < 0), M['skin'], cc)
    e.parent = head; ro.parent = head

# throat: a ringed tunnel going back into the dark from just inside the hinge
NT, NTA = 60, 64
tv, tcol = [], []
for i in range(NT):
    t = i / (NT - 1); x = 0.5 - 40.0 * t
    rr = 9.6 * (1 - 0.68 * t ** 0.8)
    for j in range(NTA):
        a = j / NTA * TAU
        ring = 0.5 + 0.5 * math.cos(TAU * x / 1.6)
        r2 = rr - 0.5 * ring ** 2 + 0.15 * noise.noise(V((x * 0.4, a * 2, 0)))
        tv.append(V((x, math.cos(a) * r2 * 1.05, math.sin(a) * r2)))
        k = (1 - t) ** 1.6 * (0.75 + 0.25 * ring)
        tcol.append((0.20 * k + 0.01, 0.07 * k + 0.005, 0.05 * k + 0.004))
tv.append(V((0.5 - 40.0, 0, 0))); tcol.append((0.005, 0.003, 0.002))
tf = grid_faces(NT, NTA, True, flip=True)
endc = len(tv) - 1
for j in range(NTA): tf.append(((NT - 1) * NTA + j, endc, (NT - 1) * NTA + (j + 1) % NTA))
throat = mesh_obj('Worm_Throat', tv, tf, M['throat'], tcol, parent=head)
# lip ring closing the gap between the collar's edge and the throat
lv = []
for k, (rr, xx) in enumerate(((1.0, 0.0), (0.93, 0.3), (0.88, 0.5))):
    for j in range(NA):
        a = j / NA * TAU; sa = math.sin(a)
        lv.append(V((xx, math.cos(a) * (B_J + 0.25) * rr, sa * ((C_U if sa > 0 else C_L) + 0.25) * rr)))
mesh_obj('Worm_InnerLip', lv, grid_faces(3, NA, True), M['gum'], parent=head)

def tooth(name, base, direction, length, radius, curl, parent, back=V((-1, 0, 0))):
    """A long curved fang: a cone swept along an arc that bends toward `back`."""
    d = direction.normalized(); bk = (back - d * back.dot(d)).normalized() if (back - d * back.dot(d)).length > 1e-4 else d.orthogonal().normalized()
    side = d.cross(bk).normalized()
    rings = []; NS, NR = 10, 9
    for k in range(NS + 1):
        t = k / NS
        c = base + d * length * t + bk * curl * length * t * t
        tan = (d + bk * 2 * curl * t).normalized()
        a1 = tan.orthogonal().normalized(); a2 = tan.cross(a1)
        rr = radius * (1 - t) ** 0.85 + 0.01
        rings.append([c + (a1 * math.cos(q / NR * TAU) + a2 * math.sin(q / NR * TAU) * 0.8) * rr for q in range(NR)])
    vv = [p for r in rings for p in r] + [base + d * length + bk * curl * length]
    ff = grid_faces(NS + 1, NR, True)
    tipi = len(vv) - 1
    for q in range(NR): ff.append(((NS) * NR + q, (NS) * NR + (q + 1) % NR, tipi))
    return mesh_obj(name, vv, ff, M['tooth'], parent=parent)

# ---------------------------------------------------------------- jaws
def build_jaw(name, up):
    s = 1 if up else -1
    Cj = C_U if up else C_L
    NB, NAl = 48, 72
    outer, inner, cc = [], [], []
    TH = 1.1
    for i in range(NB):
        bt = -0.32 + i / (NB - 1) * (math.pi / 2 * 0.985 + 0.32)   # starts inside the collar so there is no seam
        for j in range(NAl):
            al = j / (NAl - 1) * math.pi
            cb, sb = math.cos(bt), math.sin(bt)
            x = A_F * sb if sb > 0 else 3.0 * sb; y = B_J * cb * math.cos(al); z = s * Cj * cb * math.sin(al)
            nrm = V((x / A_F ** 2, y / B_J ** 2, z / Cj ** 2)).normalized()
            sc = 0.38 * scales(al / math.pi * 34, x / 1.1 + 3)
            ridge = 0.6 * (0.5 + 0.5 * math.cos(TAU * x / 2.6)) ** 4 * (1 - max(sb, 0) * 0.6) + 0.5 * math.sin(al) ** 8 * (1 - max(sb, 0))   # crest down the middle
            p = V((x, y, z)) + nrm * (sc + ridge + 0.12 * noise.noise(V((x * 0.5, y * 0.5, z * 0.5))))
            outer.append(p); inner.append(V((x, y, z)) - nrm * TH)
            lip = math.exp(-(math.sin(al) * cb / 0.12) ** 2)
            cc.append(skin_col(x, y, z, min(1, 0.15 + 0.6 * lip + (1 - sc / 0.38) * 0.45), 0.25 * math.sin(al) ** 2 * (1 if up else 0.2)))
    F = grid_faces(NB, NAl, False, flip=not up)
    jo = mesh_obj(name, outer, F, M['skin'], cc, parent=head)
    mesh_obj(name + '_Gum', inner, grid_faces(NB, NAl, False, flip=up), M['gum'], parent=jo)
    # the lip edge: a band joining outer and inner shells along both sides of the slit
    for j_edge in (0, NAl - 1):
        vv = []
        for i in range(NB):
            vv += [outer[i * NAl + j_edge], inner[i * NAl + j_edge]]
        ff = [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) if (j_edge == 0) == up else (2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(NB - 1)]
        mesh_obj(f'{name}_Lip_{j_edge}', vv, ff, M['gum'], parent=jo)
    # fangs along both lips, a second smaller row behind, all pointing across the mouth and raked back
    for side in (-1, 1):
        for row, (cnt, L0, L1, inset) in enumerate(((15, 2.0, 4.2, 0.0), (12, 1.0, 2.2, 0.9))):
            for k in range(cnt):
                f = (k + 0.5) / cnt
                bt = f * (math.pi / 2) * 0.93
                cb, sb = math.cos(bt), math.sin(bt)
                al = 0.0 if side > 0 else math.pi
                base = V((A_F * sb, B_J * cb * math.cos(al), 0.0))
                inward = V((-base.x / A_F, -base.y / B_J, 0)).normalized()
                base += inward * (0.5 + inset) + V((0, 0, s * (0.15 + inset * 0.4)))
                L = L0 + (L1 - L0) * math.sin(math.pi * min(1, f * 1.3)) * (0.75 + 0.5 * random.random())
                d = V((0, 0, -s)) * 1.0 + inward * 0.35
                tooth(f'{name}_Fang_{side}_{row}_{k}', base, d, L, 0.20 + 0.10 * L / L1, 0.30, jo, back=V((-1, 0, 0)))
    return jo
upper = build_jaw('Worm_Jaw_Upper', True)
lower = build_jaw('Worm_Jaw_Lower', False)

# rings of teeth down the throat, pointing in and back (whatever goes in does not come out)
for ri, xr in enumerate((-3.5, -8.0, -14.0, -21.0)):
    t = (0.5 - xr) / 40.0
    rr = 9.6 * (1 - 0.68 * t ** 0.8) - 0.3
    cnt = 26 - ri * 3
    for k in range(cnt):
        a = (k + 0.5 * (ri % 2)) / cnt * TAU
        base = V((xr, math.cos(a) * rr * 1.05, math.sin(a) * rr))
        d = (V((0, -math.cos(a), -math.sin(a))) + V((-0.55, 0, 0))).normalized()
        tooth(f'Worm_ThroatTooth_{ri}_{k}', base, d, (2.2 - ri * 0.3) * (0.8 + 0.4 * random.random()), 0.22, 0.25, head, back=V((-1, 0, 0)))

# join each part's pieces so the export is a handful of meshes
def join_children(parent, name, keep=()):
    kids = [c for c in parent.children if c.type == 'MESH' and c.name not in keep]
    if not kids: return
    bpy.ops.object.select_all(action='DESELECT')
    for c in kids: c.select_set(True)
    parent.select_set(True); bpy.context.view_layer.objects.active = parent
    bpy.ops.object.join()
join_children(upper, 'Worm_Jaw_Upper')
join_children(lower, 'Worm_Jaw_Lower')
join_children(head, 'Worm_Head', keep=('Worm_Jaw_Upper', 'Worm_Jaw_Lower'))
print('PARTS', [o.name for o in COLL.objects], 'faces', sum(len(o.data.polygons) for o in COLL.objects if o.type == 'MESH'))

def pose(open_k):
    upper.rotation_euler = (0, -math.radians(52) * open_k, 0)
    lower.rotation_euler = (0, math.radians(40) * open_k, 0)

if 'render' in ARGS:
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'CYCLES'):
        try: scene.render.engine = eng; break
        except TypeError: continue
    scene.render.resolution_x, scene.render.resolution_y = 1400, 800
    w = bpy.data.worlds.new('W'); scene.world = w; w.use_nodes = True
    next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND').inputs['Color'].default_value = (0.85, 0.62, 0.38, 1)
    ld = bpy.data.lights.new('Sun', 'SUN'); ld.energy = 4.0; ld.color = (1.0, 0.85, 0.65)
    so = bpy.data.objects.new('Sun', ld); scene.collection.objects.link(so); so.rotation_euler = (math.radians(40), math.radians(-30), math.radians(60))
    cd = bpy.data.cameras.new('C'); cd.lens = 35; cam = bpy.data.objects.new('C', cd); scene.collection.objects.link(cam); scene.camera = cam
    for nm, k, eye in (('open', 1.0, (42, -26, 8)), ('closed', 0.0, (36, 30, 14)), ('mouth', 1.0, (30, 0, 2))):
        pose(k)
        cam.location = V(eye); cam.rotation_euler = (V((-4, 0, 0)) - V(eye)).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(PREV, f'worm_{nm}.png'); bpy.ops.render.render(write_still=True); print('RENDER', scene.render.filepath)
    pose(0)
if 'export' in ARGS:
    pose(0)
    bpy.ops.object.select_all(action='DESELECT')
    for o in COLL.objects: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
                              export_animations=False, export_lights=False, export_cameras=False)
    print('EXPORTED', OUT, round(os.path.getsize(OUT) / 1e6, 2), 'MB')
