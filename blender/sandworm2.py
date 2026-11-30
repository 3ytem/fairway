"""
Fairway - the sandworm head, after the reference (docs/reference/sandworm_reference.png): a hulking ringed
skull that opens into a vast beast's maw - a heavy upper jaw and a lower jaw, each a thick wrinkled lip
crowded with great curved fangs (two rows), ribbed dark flesh inside, and a ribbed throat lined with rings
of inward-pointing teeth running back into the body.

Three parts, as the game drives them (src/world/worm.js):
  Worm_Head        the skull and throat (static)          origin at the jaw hinge (0, 0, 0)
  Worm_Jaw_Upper   upper jaw, opens by rotating about +Y  origin at the hinge
  Worm_Jaw_Lower   lower jaw, opens the other way         origin at the hinge
The body tube in the game joins at x = -12 with radius 11.
Run: /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/sandworm2.py -- export render
Blender frame: mouth toward +X, +Z up, 1 unit = 1 m.
"""
import bpy, bmesh, math, os, sys, random
from mathutils import Vector as V, Matrix, noise

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['export', 'render']
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'models', 'sandworm_head.glb')
PREV = os.path.join(ROOT, 'blender', 'preview')
TAU = math.tau
random.seed(5)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
COLL = bpy.data.collections.new('Worm'); scene.collection.children.link(COLL)

def mat(name, col, rough, emit=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough
    return m
M = {'skin': mat('Worm Hide', (0.33, 0.19, 0.095), 0.7), 'flesh': mat('Worm Flesh', (0.16, 0.05, 0.035), 0.45),
     'deep': mat('Worm Throat', (0.035, 0.012, 0.01), 0.6), 'tooth': mat('Worm Fang', (0.62, 0.55, 0.42), 0.35),
     'gum': mat('Worm Gum', (0.24, 0.07, 0.05), 0.5)}

def obj(name, bm, m, smooth=True):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    me.materials.append(m)
    for p in me.polygons: p.use_smooth = smooth
    o = bpy.data.objects.new(name, me); COLL.objects.link(o); return o
def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = name; return o
def grid(name, f, nu, nv, m, closed_v=False):
    """a surface from f(u, v) -> point, u in [0,1] (nu+1 rows), v in [0,1] (nv+1 cols)"""
    bm = bmesh.new(); rows = []
    for i in range(nu + 1):
        rows.append([bm.verts.new(f(i / nu, j / nv)) for j in range(nv + (0 if closed_v else 1))])
    for i in range(nu):
        for j in range(nv if closed_v else nv):
            j1 = (j + 1) % nv if closed_v else j + 1
            bm.faces.new((rows[i][j], rows[i][j1], rows[i + 1][j1], rows[i + 1][j]))
    return obj(name, bm, m)
def fang(name, base, d, curl_axis, length, r, m=None, curl=0.9, seg=7):
    """a curved fang from base along d, bending about curl_axis"""
    pts = []; p = V(base); dd = V(d).normalized()
    for k in range(seg + 1):
        pts.append(p.copy())
        p = p + dd * (length / seg)
        dd = (Matrix.Rotation(curl / seg, 3, V(curl_axis)) @ dd).normalized()
    bm = bmesh.new(); rings = []
    for k, c in enumerate(pts):
        t = k / seg; rr = r * (1 - t) ** 0.85 + 0.01
        tt = (pts[min(k + 1, seg)] - pts[max(k - 1, 0)]).normalized()
        a = tt.orthogonal().normalized(); b = tt.cross(a)
        rings.append([bm.verts.new(c + (a * math.cos(q / 8 * TAU) + b * math.sin(q / 8 * TAU) * 0.8) * rr) for q in range(8)])
    for k in range(seg):
        for q in range(8): bm.faces.new((rings[k][q], rings[k][(q + 1) % 8], rings[k + 1][(q + 1) % 8], rings[k + 1][q]))
    bm.faces.new(list(reversed(rings[0])))
    return obj(name, bm, m or M['tooth'])
def wrinkle(p, x, depth=0.28, period=1.15):
    """deep ring folds along the body axis and a wrinkled hide"""
    # strong, smooth concentric ridges (a sharp crest, a broad trough), a slow swell, a little wrinkling
    ph = (x / period) % 1.0
    fold = (1 - abs(ph * 2 - 1)) ** 2.5 * depth
    n = noise.noise(V((p.x * 0.12, p.y * 0.12, p.z * 0.12))) * 0.25 + noise.noise(p * 0.9) * 0.04
    return fold + n

# ---------------------------------------------------------------- the skull: from the body joint to the hinge
R0, X0 = 11.0, -12.0
def skull(u, v):
    x = X0 + (0.0 - X0 + 1.0) * u; a = v * TAU
    r = R0 * (1 + 0.05 * math.sin(u * math.pi)) - wrinkle(V((x, math.cos(a), math.sin(a))) * R0, x, 0.55, 1.4)
    # a heavy brow over the hinge, the sides drawn in a little under the jaws
    r += 0.9 * max(0, math.sin(a)) ** 3 * (u ** 2)
    return V((x, r * math.cos(a), r * math.sin(a)))
parts = [grid('Skull', skull, 40, 72, M['skin'], closed_v=True)]
# the throat: a ribbed dark tunnel back into the body, rings of teeth pointing inward
def throat(u, v):
    x = 1.0 - 11.0 * u; a = v * TAU
    r = 6.8 - 1.4 * u - 0.35 * math.sin(u * 11 * TAU) ** 2
    return V((x, r * math.cos(a), r * math.sin(a)))
th = grid('Throat', throat, 44, 48, M['deep'], closed_v=True)
parts.append(th)
bm = bmesh.new(); ring = [bm.verts.new(V((-9.8, 5.0 * math.cos(q / 48 * TAU), 5.0 * math.sin(q / 48 * TAU)))) for q in range(48)]
bm.faces.new(ring); parts.append(obj('ThroatEnd', bm, M['deep']))
for ring in range(5):
    x = -1.2 - ring * 2.0; rr = 6.6 - ring * 0.3
    for q in range(22):
        a = q / 22 * TAU + ring * 0.15
        base = V((x, rr * math.cos(a), rr * math.sin(a))); inward = -V((0, math.cos(a), math.sin(a)))
        parts.append(fang(f'ThroatTooth_{ring}_{q}', base, inward + V((-0.9, 0, 0)), V((0, -math.sin(a), math.cos(a))), 1.1 - ring * 0.12, 0.2, curl=0.6))
# the annulus joining the skull's front to the throat (the inside of the cheeks)
def cheek(u, v):
    a = v * TAU; r = 6.8 + (R0 * 1.02 - 6.8) * u
    return V((1.0 - 0.6 * math.sin(u * math.pi), r * math.cos(a), r * math.sin(a)))
parts.append(grid('Cheek', cheek, 6, 72, M['flesh'], closed_v=True))
head = join(parts, 'Worm_Head')

# ---------------------------------------------------------------- the jaws
def jaw(name, sign, fangs_n, big):
    """sign +1 upper, -1 lower. A domed half shell from the hinge forward to the lip, wrinkled outside,
    ribbed flesh inside, the lip rolled thick and lined with two rows of fangs."""
    L = 12.5
    def rad(u): return R0 * (1.04 - 0.24 * u ** 1.6)
    def outer(u, v):
        x = 0.4 + L * u; a = math.pi * v          # half circle on this side
        r = rad(u) - wrinkle(V((x, math.cos(a), math.sin(a))) * R0, x, 0.45, 1.25)
        z = sign * r * math.sin(a); y = r * math.cos(a)
        # the snout flattens a little toward the lip
        z *= 1 - 0.18 * u
        return V((x, y, z))
    def inner(u, v):
        x = 0.4 + (L - 0.6) * u; a = math.pi * v
        r = rad(u) - 1.3 - 0.25 * math.sin(u * 14 * TAU) ** 2     # palate ridges
        return V((x, r * math.cos(a), sign * r * math.sin(a) * (1 - 0.18 * u)))
    o = grid(name + '_Out', outer, 30, 48, M['skin'])
    i = grid(name + '_In', inner, 30, 48, M['flesh'])
    # face the inside inward
    bpy.context.view_layer.objects.active = i
    for p in i.data.polygons: p.flip()
    # the lip: a thick rolled tube along the front edge
    lip = []
    for k in range(49):
        a = math.pi * k / 48
        r = rad(1.0) - 0.6
        lip.append(V((0.4 + L, r * math.cos(a), sign * r * math.sin(a) * 0.82)))
    bm = bmesh.new(); rings = []
    for k, c in enumerate(lip):
        t = (lip[min(k + 1, 48)] - lip[max(k - 1, 0)]).normalized()
        a = t.orthogonal().normalized(); b = t.cross(a)
        rr = 0.62 + 0.1 * math.sin(k * 1.7)
        rings.append([bm.verts.new(c + (a * math.cos(q / 10 * TAU) + b * math.sin(q / 10 * TAU)) * rr) for q in range(10)])
    for k in range(48):
        for q in range(10): bm.faces.new((rings[k][q], rings[k][(q + 1) % 10], rings[k + 1][(q + 1) % 10], rings[k + 1][q]))
    lipo = obj(name + '_Lip', bm, M['skin'])
    ps = [o, i, lipo]
    # fangs: an outer row of great ones (largest at the front), and an inner row of smaller ones
    for row, (n, scale, inset) in enumerate(((fangs_n, 1.0, 0.0), (fangs_n + 4, 0.5, 1.3))):
        for k in range(n):
            t = (k + 0.5) / n; a = math.pi * (0.04 + 0.92 * t)
            r = rad(1.0) - 0.9 - inset
            base = V((0.4 + L - 0.3 - inset * 0.6, r * math.cos(a), sign * r * math.sin(a) * 0.82))
            front = math.sin(math.pi * t) ** 1.5
            length = (big * (0.55 + 0.6 * front) + random.uniform(-0.25, 0.25)) * scale
            d = V((0.35, -0.15 * math.cos(a), -sign * 1.0))          # across the mouth
            axis = V((0, math.cos(a), sign * math.sin(a))).cross(d).normalized() if row == 0 else V((0, 1, 0))
            ps.append(fang(f'{name}_Fang_{row}_{k}', base, d, axis, length, 0.75 * scale * (0.7 + 0.5 * front), curl=0.75))
    return join(ps, name)
up = jaw('Worm_Jaw_Upper', 1, 22, 5.2)
lo = jaw('Worm_Jaw_Lower', -1, 18, 4.2)
for o in (head, up, lo): o.location = (0, 0, 0)

print('PARTS', [o.name for o in COLL.objects], 'faces', sum(len(o.data.polygons) for o in COLL.objects))
if 'render' in ARGS:
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'CYCLES'):
        try: scene.render.engine = eng; break
        except TypeError: continue
    scene.render.resolution_x, scene.render.resolution_y = 1400, 900
    w = bpy.data.worlds.new('W'); scene.world = w; w.use_nodes = True
    next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND').inputs['Color'].default_value = (0.85, 0.6, 0.38, 1)
    ld = bpy.data.lights.new('Sun', 'SUN'); ld.energy = 4.5
    so = bpy.data.objects.new('Sun', ld); scene.collection.objects.link(so); so.rotation_euler = (math.radians(40), 0, math.radians(30))
    up.rotation_euler = (0, -math.radians(42), 0); lo.rotation_euler = (0, math.radians(30), 0)
    cd = bpy.data.cameras.new('C'); cd.lens = 32; cam = bpy.data.objects.new('C', cd); scene.collection.objects.link(cam); scene.camera = cam
    for nm, eye, tgt in (('hero', (50, -30, 4), (4, 0, 2)), ('mouth', (42, 0, 2), (2, 0, 1)), ('side', (8, -58, 4), (0, 0, 1))):
        cam.location = V(eye); cam.rotation_euler = (V(tgt) - V(eye)).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(PREV, f'worm2_{nm}.png'); bpy.ops.render.render(write_still=True); print('RENDER', scene.render.filepath)
    up.rotation_euler = (0, 0, 0); lo.rotation_euler = (0, 0, 0)
if 'export' in ARGS:
    bpy.ops.object.select_all(action='DESELECT')
    for o in COLL.objects: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
                              export_animations=False, export_lights=False, export_cameras=False)
    print('EXPORTED', OUT, round(os.path.getsize(OUT) / 1e6, 2), 'MB')
