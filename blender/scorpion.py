"""
Fairway - the giant scorpion of the wastes (human sized: ~1.9 m body, tail as long again).

Rigid armour plates on a joint hierarchy (an exoskeleton bends only at its joints, so the game animates
the joints directly - no skinning). Every part's origin is on its joint.
  Scorp_Body                     carapace + 7 tergites; origin on the ground under the body centre
  Scorp_Tail_1..5, Scorp_Sting   tail chain (each a child of the previous); rest pose: straight back
  Scorp_Arm_{L,R}_1, _2, _Claw, _Finger   pedipalps, the finger hinged on the claw
  Scorp_Leg_{L,R}{1..4}_1, _2, _3         legs: femur, tibia, tarsus
Run: /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/scorpion.py -- export render
Blender frame: forward +X, left +Y, up +Z.
"""
import bpy, bmesh, math, os, sys
from mathutils import Vector as V, Matrix, noise

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['export']
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'models', 'scorpion.glb')
PREV = os.path.join(ROOT, 'blender', 'preview')
TAU = math.tau
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
COLL = bpy.data.collections.new('Scorpion'); scene.collection.children.link(COLL)

def mat(name, col, rough, metal=0.0, coat=0.0, emit=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if emit:
        for k in ('Emission Color', 'Emission'):
            if k in b.inputs: b.inputs[k].default_value = (*emit, 1); break
        if 'Emission Strength' in b.inputs: b.inputs['Emission Strength'].default_value = 0.6
    return m
# glossy near-black chitin, dark red-brown joints, a dark amber sting with a bead of glowing venom, red eyes
M = {'shell': mat('Scorp Chitin', (0.020, 0.017, 0.015), 0.2), 'edge': mat('Scorp Joint', (0.42, 0.30, 0.17), 0.55),
     'sting': mat('Scorp Sting', (0.30, 0.03, 0.02), 0.2), 'eye': mat('Scorp Eye', (0.05, 0.0, 0.0), 0.04, emit=(1.0, 0.42, 0.05)),
     'venom': mat('Scorp Venom', (0.5, 0.85, 0.2), 0.1, emit=(0.55, 0.95, 0.2)), 'hair': mat('Scorp Setae', (0.09, 0.06, 0.04), 0.7)}
import random; random.seed(7)
def cone(name, base, tip, r, m, n=6):
    """a thin spike / bristle from base to tip"""
    base, tip = V(base), V(tip); d = (tip - base); t = d.normalized()
    a = t.orthogonal().normalized(); b = t.cross(a)
    bm = bmesh.new(); ring = [bm.verts.new(base + (a * math.cos(k / n * TAU) + b * math.sin(k / n * TAU)) * r) for k in range(n)]
    apex = bm.verts.new(tip)
    for k in range(n): bm.faces.new((ring[k], ring[(k + 1) % n], apex))
    bm.faces.new(list(reversed(ring)))
    return obj_from_bm(name, bm, m)
def bristles(name, a, b, r, count, length, m, out=None):
    """setae along a segment, sticking out (and slightly back)"""
    a, b = V(a), V(b); d = b - a; t = d.normalized(); objs = []
    for q in range(count):
        u = (q + 0.5) / count; c = a + d * u
        ang = random.random() * TAU
        side = t.orthogonal().normalized(); side = (side * math.cos(ang) + t.cross(side) * math.sin(ang)).normalized()
        if out is not None and side.dot(out) < 0: side = -side
        objs.append(cone(f'{name}_{q}', c + side * r * 0.9, c + side * (r + length) - t * length * 0.4, length * 0.09, m, 4))
    return objs

def obj_from_bm(name, bm, m):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    me.materials.append(m)
    for p in me.polygons: p.use_smooth = False      # faceted armour plates (stylized), not smooth capsules
    ob = bpy.data.objects.new(name, me); COLL.objects.link(ob); return ob

def segment(name, a, b, r0, r1, m, flat=0.75, ridge=0.0, n=7, rings=5, cap=True):
    """A chitin segment from a to b: an angular armoured shell (few sides, flat-shaded), a flared lip at its front
    that overlaps the plate before it, a keel along its back."""
    a, b = V(a), V(b); d = b - a; L = d.length; t = d.normalized()
    side = t.cross(V((0, 0, 1))); side = side.normalized() if side.length > 1e-4 else V((0, 1, 0))
    up = side.cross(t).normalized()
    bm = bmesh.new(); rows = []
    for i in range(rings + 1):
        u = i / rings
        rr = (r0 + (r1 - r0) * u) * (0.8 + 0.3 * math.sin(math.pi * u) ** 0.6) * (1.16 if i == 0 else 1.0)
        c = a + d * u
        row = []
        for k in range(n):
            q = k / n * TAU
            ex = 1.0 + (ridge + 0.35) * max(0.0, math.sin(q)) ** 8
            p = c + side * math.cos(q) * rr + up * math.sin(q) * rr * flat * ex
            row.append(bm.verts.new(p))
        rows.append(row)
    for i in range(rings):
        for k in range(n):
            bm.faces.new((rows[i][k], rows[i][(k + 1) % n], rows[i + 1][(k + 1) % n], rows[i + 1][k]))
    if cap:
        bm.faces.new(list(reversed(rows[0]))); bm.faces.new(rows[-1])
    ob = obj_from_bm(name, bm, m)
    return ob

def ellipsoid(name, c, r, m, seg=12, ring=7, f=None):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=ring, radius=1.0)
    for v in bm.verts:
        p = V((v.co.x * r[0], v.co.y * r[1], v.co.z * r[2]))
        if f: p = f(p)
        v.co = p + V(c)
    return obj_from_bm(name, bm, m)

def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = name; return ob

def set_origin(ob, p):
    p = V(p); ob.data.transform(Matrix.Translation(-p)); ob.location = p

def parent(ch, par):
    bpy.context.view_layer.update()
    ch.parent = par; ch.matrix_parent_inverse = par.matrix_world.inverted()

H = 0.52      # height of the belly above the ground when standing
# ---------------------------------------------------------------- body: carapace (prosoma) + 7 tergites
parts = []
def cara(p):
    # a shield, ridged down the middle, lower at the edges, with a notch for the eyes
    x, y, z = p.x, p.y, p.z
    z = z * (1.0 - 0.35 * (y / 0.30) ** 2) + 0.02 * math.exp(-(y / 0.04) ** 2)
    return V((x, y, z))
parts.append(ellipsoid('Cara', (0.48, 0, H + 0.12), (0.34, 0.30, 0.13), M['shell'], f=cara))
for k in range(7):
    x0 = 0.18 - k * 0.15
    w = 0.33 - 0.012 * k - (0.05 * max(0, k - 4)); hgt = 0.12
    parts.append(ellipsoid(f'Tergite_{k}', (x0, 0, H + 0.10 - 0.008 * k), (0.11, w, hgt), M['shell'],
                           f=lambda p: V((p.x, p.y, p.z * (1 - 0.3 * (p.y / 0.35) ** 2) + 0.025 * math.exp(-(p.y / 0.03) ** 2)))))
    parts.append(ellipsoid(f'TergiteEdge_{k}', (x0 - 0.06, 0, H + 0.06), (0.03, w * 0.98, hgt * 0.6), M['edge']))
parts.append(ellipsoid('Belly', (-0.25, 0, H + 0.02), (0.62, 0.27, 0.07), M['edge']))
# granules: a rough, beaded hide on the carapace and down the back
for q in range(70):
    x = random.uniform(-0.85, 0.75); y = random.uniform(-0.26, 0.26)
    if abs(y) > 0.3 - 0.05 * max(0, -x): continue
    zt = H + 0.12 + 0.11 * (1 - (y / 0.32) ** 2)
    parts.append(ellipsoid(f'Gran_{q}', (x, y, zt), (0.012, 0.012, 0.009), M['shell'], seg=6, ring=4))
# keels: two rows of short spines down the back
for k in range(7):
    for s2 in (-1, 1):
        x0 = 0.18 - k * 0.15
        parts.append(cone(f'Keel_{k}_{s2}', (x0, s2 * 0.06, H + 0.2), (x0 - 0.05, s2 * 0.07, H + 0.27), 0.014, M['edge']))
for s in (-1, 1):   # eyes: a pair on the crest, clusters at the front corners
    parts.append(ellipsoid(f'Eye_{s}', (0.56, s * 0.04, H + 0.25), (0.032, 0.03, 0.026), M['eye']))
    for q in range(5): parts.append(ellipsoid(f'EyeS_{s}_{q}', (0.78 - q * 0.025, s * (0.16 + q * 0.018), H + 0.17 - 0.004 * q), (0.014, 0.014, 0.012), M['eye']))
# chelicerae (little front pincers at the mouth)
for s in (-1, 1): parts.append(segment(f'Chel_{s}', (0.78, s * 0.05, H + 0.10), (0.88, s * 0.06, H + 0.07), 0.035, 0.02, M['shell']))
# a serrated rim round the carapace, horns over the eyes
for q in range(16):
    a = -1.2 + q * 0.16
    for s3 in (-1, 1):
        x = 0.48 + 0.32 * math.cos(a); y = s3 * 0.29 * abs(math.sin(a)) + s3 * 0.02
        parts.append(cone(f'Rim_{q}_{s3}', (x, y, H + 0.11), (x + 0.03 * math.cos(a), y + s3 * 0.06, H + 0.13), 0.016, M['edge'], 4))
for s3 in (-1, 1): parts.append(cone(f'Horn_{s3}', (0.62, s3 * 0.08, H + 0.22), (0.74, s3 * 0.12, H + 0.33), 0.03, M['edge'], 5))
body = join(parts, 'Scorp_Body'); set_origin(body, (0, 0, 0))

# ---------------------------------------------------------------- tail: five segments and the sting, straight back at rest
TAIL0 = V((-0.92, 0, H + 0.12))
prev = body; p0 = TAIL0
tails = []
for k in range(5):
    L = 0.27 + 0.02 * k; r = 0.105 - 0.008 * k
    p1 = p0 + V((-L, 0, 0))
    seg = segment(f'Scorp_Tail_{k + 1}', p0, p1, r, r * 0.92, M['shell'], flat=0.85, ridge=0.4)
    knob = ellipsoid(f'TailJ_{k}', p0, (0.05, r * 0.85, r * 0.75), M['edge'])
    spk = [cone(f'TailSpike_{k}_{q}_{s2}', p0 + V((-L * (q + 0.5) / 3, s2 * r * 0.35, r * 0.75)), p0 + V((-L * (q + 0.5) / 3 + 0.03, s2 * r * 0.45, r * 0.75 + 0.05)), 0.012, M['edge'])
           for q in range(3) for s2 in (-1, 1)]
    seg = join([seg, knob] + spk, f'Scorp_Tail_{k + 1}')
    set_origin(seg, p0); parent(seg, prev); tails.append(seg); prev = seg; p0 = p1
# telson: a swollen bulb and the curved sting
bulb = ellipsoid('Bulb', p0 + V((-0.13, 0, -0.02)), (0.15, 0.085, 0.09), M['sting'])
sp = []; c = p0 + V((-0.25, 0, -0.03))
for i in range(9):
    u = i / 8; a = u * 1.5
    sp.append(c + V((-0.12 * math.sin(a), 0, -0.22 * (1 - math.cos(a)))))
bm = bmesh.new(); rows = []
for i, q in enumerate(sp):
    rr = 0.045 * (1 - i / 8) ** 1.2 + 0.002
    rows.append([bm.verts.new(q + V((0, math.cos(k / 8 * TAU) * rr, math.sin(k / 8 * TAU) * rr * 0.9))) for k in range(8)])
for i in range(8):
    for k in range(8): bm.faces.new((rows[i][k], rows[i][(k + 1) % 8], rows[i + 1][(k + 1) % 8], rows[i + 1][k]))
venom = ellipsoid('Venom', sp[-1] + V((0.004, 0, -0.012)), (0.013, 0.013, 0.02), M['venom'], seg=8, ring=6)
sting = join([bulb, obj_from_bm('Barb', bm, M['shell']), venom], 'Scorp_Sting')
set_origin(sting, p0); parent(sting, prev)

# ---------------------------------------------------------------- pedipalps (claws)
for s, L in ((1, 'L'), (-1, 'R')):
    a0 = V((0.76, s * 0.16, H + 0.10)); a1 = a0 + V((0.20, s * 0.30, 0.04)); a2 = a1 + V((0.36, s * 0.02, 0.02))
    arm1 = segment(f'Scorp_Arm_{L}_1', a0, a1, 0.06, 0.055, M['shell']); set_origin(arm1, a0); parent(arm1, body)
    arm2 = segment(f'Scorp_Arm_{L}_2', a1, a2, 0.06, 0.07, M['shell'], ridge=0.2); set_origin(arm2, a1); parent(arm2, arm1)
    # the claw: a great swollen hand with a fixed finger, and a movable finger hinged at its tip
    hand = ellipsoid('Hand', a2 + V((0.17, 0, 0)), (0.27, 0.16, 0.12), M['shell'], f=lambda p: V((p.x, p.y, p.z * (1 + 0.3 * max(0, p.y * s) / 0.1))))
    gran = [cone(f'HandSpike_{q}', a2 + V((0.02 + 0.06 * q, s * 0.13, 0.04)), a2 + V((0.05 + 0.06 * q, s * 0.21, 0.09)), 0.02, M['edge'], 4) for q in range(5)]
    gran += [ellipsoid(f'HandGran_{q}', a2 + V((0.04 + 0.03 * q, s * (0.05 + 0.04 * math.sin(q * 2.3)), 0.07 + 0.02 * math.cos(q * 1.7))), (0.013, 0.013, 0.01), M['edge'], seg=6, ring=4) for q in range(9)]
    fixed = segment('FixedF', a2 + V((0.34, -s * 0.035, 0)), a2 + V((0.66, -s * 0.08, -0.01)), 0.055, 0.01, M['shell'])
    teeth = [cone(f'Tooth_{q}', a2 + V((0.39 + q * 0.035, -s * 0.03, 0)), a2 + V((0.39 + q * 0.035 + 0.01, s * 0.0, 0)), 0.01, M['edge'], 5) for q in range(7)]
    claw = join([hand, fixed] + teeth + gran, f'Scorp_Arm_{L}_Claw'); set_origin(claw, a2); parent(claw, arm2)
    hinge = a2 + V((0.34, s * 0.05, 0))
    fteeth = [cone(f'FTooth_{q}', hinge + V((0.05 + q * 0.035, -s * 0.03, 0)), hinge + V((0.06 + q * 0.035, -s * 0.06, 0)), 0.009, M['edge'], 5) for q in range(6)]
    fing = join([segment(f'Scorp_Arm_{L}_FingerS', hinge, hinge + V((0.32, -s * 0.03, -0.01)), 0.055, 0.01, M['shell'])] + fteeth, f'Scorp_Arm_{L}_Finger')
    set_origin(fing, hinge); parent(fing, claw)

# ---------------------------------------------------------------- legs: four pairs, femur up and out, tibia down, tarsus to the ground
LEG_X = [0.55, 0.38, 0.20, 0.02]
for s, L in ((1, 'L'), (-1, 'R')):
    for i, lx in enumerate(LEG_X):
        sweep = (0.55 - i * 0.40)     # front legs reach forward, back legs back
        out = V((math.sin(sweep) * 0.35, s * math.cos(sweep) * 0.35, 0))
        k0 = V((lx, s * 0.22, H + 0.06)); k1 = k0 + out * 0.95 + V((0, 0, 0.22)); k2 = k1 + out * 0.7 + V((0, 0, -0.38)); k3 = V((k2.x + out.x * 0.35, k2.y + out.y * 0.35, 0.0))
        f = join([segment(f'Scorp_Leg_{L}{i + 1}_1s', k0, k1, 0.058, 0.05, M['shell'], n=10, rings=5)] + bristles(f'Set1_{L}{i}', k0, k1, 0.05, 6, 0.06, M['hair']), f'Scorp_Leg_{L}{i + 1}_1')
        set_origin(f, k0); parent(f, body)
        t = join([segment(f'Scorp_Leg_{L}{i + 1}_2s', k1, k2, 0.05, 0.034, M['shell'], n=10, rings=5)] + bristles(f'Set2_{L}{i}', k1, k2, 0.04, 7, 0.07, M['hair']), f'Scorp_Leg_{L}{i + 1}_2')
        set_origin(t, k1); parent(t, f)
        tr = join([segment(f'Scorp_Leg_{L}{i + 1}_3s', k2, k3, 0.03, 0.006, M['shell'], n=8, rings=4)] + bristles(f'Set3_{L}{i}', k2, k3, 0.025, 4, 0.045, M['hair']), f'Scorp_Leg_{L}{i + 1}_3')
        set_origin(tr, k2); parent(tr, t)

print('PARTS', len(COLL.objects), 'faces', sum(len(o.data.polygons) for o in COLL.objects))
if 'render' in ARGS:
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'CYCLES'):
        try: scene.render.engine = eng; break
        except TypeError: continue
    scene.render.resolution_x, scene.render.resolution_y = 1200, 700
    w = bpy.data.worlds.new('W'); scene.world = w; w.use_nodes = True
    next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND').inputs['Color'].default_value = (0.8, 0.62, 0.42, 1)
    ld = bpy.data.lights.new('Sun', 'SUN'); ld.energy = 4.0
    so = bpy.data.objects.new('Sun', ld); scene.collection.objects.link(so); so.rotation_euler = (math.radians(45), 0, math.radians(40))
    # curl the tail over the back for the picture
    for k, tseg in enumerate(tails): tseg.rotation_euler = (0, math.radians(38 if k else 30), 0)
    sting.rotation_euler = (0, math.radians(30), 0)
    cd = bpy.data.cameras.new('C'); cd.lens = 40; cam = bpy.data.objects.new('C', cd); scene.collection.objects.link(cam); scene.camera = cam
    for nm, eye in (('a', (3.2, -3.0, 1.8)), ('b', (-2.6, 3.4, 2.4))):
        cam.location = V(eye); cam.rotation_euler = (V((0, 0, 0.6)) - V(eye)).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(PREV, f'scorp_{nm}.png'); bpy.ops.render.render(write_still=True); print('RENDER', scene.render.filepath)
    for tseg in tails: tseg.rotation_euler = (0, 0, 0)
    sting.rotation_euler = (0, 0, 0)
if 'export' in ARGS:
    bpy.ops.object.select_all(action='DESELECT')
    for o in COLL.objects: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
                              export_animations=False, export_lights=False, export_cameras=False)
    print('EXPORTED', OUT, round(os.path.getsize(OUT) / 1e6, 2), 'MB')
