"""
Fairway - the airship's landing stage.

A timber platform on tall posts beside the airship's berth, a flight of stairs down to the sand, rails,
a mooring bollard with its line, a lamp post, and a gangplank that slides out to the ship's rail gate.

Separate objects (origins placed for the game):
  Dock_Platform  - origin on the ship-side edge of the platform, at the walking surface
  Dock_Stairs    - origin at the top of the flight (scaled in Y/Z by the game to reach the ground)
  Dock_Plank     - the gangplank, origin on the platform edge; the game slides it out along -Y
  Dock_LampEye   - an empty where the game hangs a lantern

Run after blender/airship.py (it reuses that script's generated rope and iron textures):
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/dock.py -- export render

Conventions (Blender, Z up): +X runs along the ship (toward its bow), -Y points at the ship, +Y away from it.
"""
import bpy, bmesh, math, os, sys
from mathutils import Vector as V, Matrix

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['export']
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WOOD = os.path.join(ROOT, 'blender', 'tex_wood')
TEX = os.path.join(ROOT, 'blender', 'out', 'tex')
OUT = os.path.join(ROOT, 'public', 'models', 'dock.glb')
PREV = os.path.join(ROOT, 'blender', 'preview')
os.makedirs(PREV, exist_ok=True)
TAU = math.tau

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
COLL = bpy.data.collections.new('Dock'); scene.collection.children.link(COLL)

# ---------------------------------------------------------------- materials
def img(path, srgb):
    im = bpy.data.images.load(path); im.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'; im.pack(); return im

def mat(name, base, nrm=None, rgh=None, metallic=0.0, rough=0.8, tint=None):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    tb = nt.nodes.new('ShaderNodeTexImage'); tb.image = base
    if tint:
        mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
        mix.inputs['Factor'].default_value = 1.0; mix.inputs[7].default_value = (*tint, 1)
        nt.links.new(tb.outputs['Color'], mix.inputs[6]); nt.links.new(mix.outputs[2], b.inputs['Base Color'])
    else:
        nt.links.new(tb.outputs['Color'], b.inputs['Base Color'])
    if nrm:
        tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = nrm
        nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(tn.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])
    if rgh:
        tr = nt.nodes.new('ShaderNodeTexImage'); tr.image = rgh; nt.links.new(tr.outputs['Color'], b.inputs['Roughness'])
    else:
        b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metallic
    return m

def wood_set(pid):
    return [img(os.path.join(WOOD, f'{pid}_{s}.jpg'), s == 'Diffuse') for s in ('Diffuse', 'nor_gl', 'Rough')]
# stylized: painted textures from blender/paint.py (no photo wood)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import paint
M = {
    'planks': paint.textured('Dock Planks', paint.save('dock_planks_paint', paint.planks(512, 6, '#b07b4a', 0.07, '#5e3c22', 61, butts=1), TEX)),
    'timber': paint.textured('Dock Timber', paint.save('dock_timber_paint', paint.planks(256, 4, '#8f5a36', 0.05, '#5a3520', 62, butts=0, seam_w=0.02), TEX)),
    'iron': paint.plain('Dock Iron', paint.PAL['iron'], 0.55, 0.35),
    'rope': paint.textured('Dock Rope', paint.save('dock_rope_paint', paint.rope(256), TEX), 0.95),
}

# ---------------------------------------------------------------- helpers
def cube_uv(me, scale):
    uvl = me.uv_layers.new(name='UVMap') if not me.uv_layers else me.uv_layers[0]
    for p in me.polygons:
        n = p.normal; ax = max(range(3), key=lambda i: abs(n[i]))
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            u, v = [(co.y, co.z), (co.x, co.z), (co.x, co.y)][ax]
            uvl.data[li].uv = (u * scale, v * scale)

def box(name, center, size, m, rot=None, uv=0.5, bevel=0.012):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = V((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    if bevel > 0: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.3), segments=1, affect='EDGES')
    if rot: bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=rot)
    bmesh.ops.translate(bm, verts=bm.verts, vec=V(center))
    bm.to_mesh(me); bm.free()
    me.materials.append(m); cube_uv(me, uv)
    ob = bpy.data.objects.new(name, me); COLL.objects.link(ob); return ob

def beam(name, a, b, w, h, m, uv=0.5):
    # a square timber from a to b
    a, b = V(a), V(b); d = b - a; L = d.length
    rot = d.normalized().to_track_quat('X', 'Z').to_matrix().to_4x4()
    ob = box(name, (0, 0, 0), (L, w, h), m, None, uv)
    ob.data.transform(rot); ob.data.transform(Matrix.Translation((a + b) / 2)); cube_uv(ob.data, uv)
    return ob

def cyl(name, center, r, depth, m, segs=12, axis='Z', r2=None):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    if axis == 'X': bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'))
    if axis == 'Y': bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'))
    bmesh.ops.translate(bm, verts=bm.verts, vec=V(center))
    bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    me.materials.append(m); cube_uv(me, 0.8)
    ob = bpy.data.objects.new(name, me); COLL.objects.link(ob); return ob

def tube(name, pts, r, m, sides=6, sag=0.0):
    pts = [V(p) for p in pts]
    if sag and len(pts) == 2:
        a, b = pts; pts = [a.lerp(b, t / 10) - V((0, 0, sag * math.sin(math.pi * t / 10))) for t in range(11)]
    verts, faces = [], []
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        n1 = t.orthogonal().normalized(); n2 = t.cross(n1)
        for k in range(sides):
            a = k / sides * TAU; verts.append(p + (n1 * math.cos(a) + n2 * math.sin(a)) * r)
    for i in range(len(pts) - 1):
        for k in range(sides):
            a = i * sides + k; b = i * sides + (k + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], faces); me.update()
    for p in me.polygons: p.use_smooth = True
    uvl = me.uv_layers.new(name='UVMap'); L = 0.0
    for p in me.polygons:
        for li in p.loop_indices:
            vi = me.loops[li].vertex_index; uvl.data[li].uv = ((vi % sides) / sides, (vi // sides) * 0.6)
    me.materials.append(m)
    ob = bpy.data.objects.new(name, me); COLL.objects.link(ob); return ob

def join(objs, name, origin=(0, 0, 0)):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = name; ob.data.name = name + '_mesh'
    ob.data.transform(Matrix.Translation(-V(origin))); ob.location = origin
    return ob

# ---------------------------------------------------------------- platform
X0, X1 = -1.1, 1.1          # along the ship
Y0, Y1 = 0.2, 2.8           # from the ship outward
TOP = 0.10                  # walking surface (deck height + 10 cm, a gangplank's step)
P = []
# deck boards across the joists
nb = 13
for i in range(nb):
    y = Y0 + (Y1 - Y0) * (i + 0.5) / nb
    P.append(box(f'Board_{i}', (0, y, TOP - 0.025), (X1 - X0 + 0.06 * ((i * 7) % 3 - 1), (Y1 - Y0) / nb - 0.012, 0.05), M['planks'], uv=0.45))
# bearers and joists
for x in (X0 + 0.08, 0.0, X1 - 0.08):
    P.append(beam(f'Joist_{x}', (x, Y0 - 0.05, TOP - 0.12), (x, Y1 + 0.05, TOP - 0.12), 0.10, 0.14, M['timber']))
for y in (Y0 + 0.1, Y1 - 0.1):
    P.append(beam(f'Bearer_{y}', (X0 - 0.12, y, TOP - 0.26), (X1 + 0.12, y, TOP - 0.26), 0.18, 0.16, M['timber']))
# posts: tall, so they reach the sand wherever it is (the game buries the rest)
POSTS = [(X0 + 0.02, Y0 + 0.1), (X1 - 0.02, Y0 + 0.1), (X0 + 0.02, Y1 - 0.1), (X1 - 0.02, Y1 - 0.1)]
for i, (x, y) in enumerate(POSTS):
    P.append(box(f'Post_{i}', (x, y, TOP - 7.0), (0.22, 0.22, 14.0), M['timber'], uv=0.35))
    P.append(cyl(f'Post_Bolt_{i}', (x, y, TOP - 0.26), 0.03, 0.26, M['iron'], 8, 'X' if i % 2 else 'Y'))
# diagonal braces between the posts (X pairs on every side), two tiers
for (a, b) in [(0, 1), (2, 3), (0, 2), (1, 3)]:
    pa, pb = V((*POSTS[a], 0)), V((*POSTS[b], 0))
    for z0, z1 in ((-0.45, -2.3), (-2.5, -4.4)):
        P.append(beam(f'Brace_{a}{b}_{z0}', pa + V((0, 0, z0)), pb + V((0, 0, z1)), 0.07, 0.12, M['timber']))
        P.append(beam(f'Brace_{b}{a}_{z0}', pb + V((0, 0, z0)), pa + V((0, 0, z1)), 0.07, 0.12, M['timber']))
# rails: both ends along the ship, and the far side either side of the stairs
RH = 0.98
def rail_run(name, a, b, posts=True):
    a, b = V(a), V(b)
    P.append(beam(name + '_Top', a + V((0, 0, RH)), b + V((0, 0, RH)), 0.08, 0.06, M['timber']))
    P.append(beam(name + '_Mid', a + V((0, 0, RH * 0.5)), b + V((0, 0, RH * 0.5)), 0.05, 0.05, M['timber']))
    if posts:
        n = max(1, int((b - a).length / 0.9))
        for k in range(n + 1):
            p = a.lerp(b, k / n)
            P.append(box(f'{name}_Post_{k}', (p.x, p.y, TOP + RH / 2), (0.08, 0.08, RH), M['timber'], uv=0.5))
rail_run('Rail_W', (X0, Y0, TOP), (X0, Y1, TOP))
rail_run('Rail_E', (X1, Y0, TOP), (X1, Y1, TOP))
rail_run('Rail_FarW', (X0, Y1, TOP), (-0.62, Y1, TOP))
rail_run('Rail_FarE', (0.62, Y1, TOP), (X1, Y1, TOP))
rail_run('Rail_NearW', (X0, Y0, TOP), (-0.58, Y0, TOP))
rail_run('Rail_NearE', (0.58, Y0, TOP), (X1, Y0, TOP))
# mooring bollard with its line coiled at its foot
P.append(cyl('Bollard', (X1 - 0.3, Y0 + 0.45, TOP + 0.22), 0.11, 0.44, M['timber'], 12))
P.append(cyl('Bollard_Cap', (X1 - 0.3, Y0 + 0.45, TOP + 0.46), 0.14, 0.06, M['iron'], 12))
P.append(cyl('Bollard_Band', (X1 - 0.3, Y0 + 0.45, TOP + 0.30), 0.118, 0.05, M['iron'], 12))
coil = []
for k in range(80):
    a = k / 14 * TAU; r = 0.17 + k * 0.0012
    coil.append((X1 - 0.62 + math.cos(a) * r, Y0 + 1.05 + math.sin(a) * r, TOP + 0.03 + (k // 14) * 0.04))
P.append(tube('Line_Coil', coil, 0.022, M['rope']))
P.append(tube('Line_Lead', [(X1 - 0.3, Y0 + 0.45, TOP + 0.32), (X1 - 0.5, Y0 + 0.85, TOP + 0.08), coil[0]], 0.022, M['rope']))
# lamp post at the outer corner, its arm reaching out past the rail
LX, LY = X0 + 0.02, Y1 - 0.1
P.append(box('Lamp_Post', (LX, LY, TOP + 1.25), (0.14, 0.14, 2.5), M['timber'], uv=0.4))
P.append(beam('Lamp_Arm', (LX, LY, TOP + 2.35), (LX - 0.78, LY, TOP + 2.35), 0.09, 0.09, M['timber']))
P.append(beam('Lamp_Strut', (LX, LY, TOP + 1.85), (LX - 0.55, LY, TOP + 2.32), 0.06, 0.06, M['timber']))
P.append(cyl('Lamp_Hook', (LX - 0.72, LY, TOP + 2.27), 0.02, 0.10, M['iron'], 6))
platform = join(P, 'Dock_Platform', (0, 0, 0))
eye = bpy.data.objects.new('Dock_LampEye', None); eye.location = (LX - 0.72, LY, TOP + 2.22); COLL.objects.link(eye)

# ---------------------------------------------------------------- stairs (top at the far edge, descending away from the ship)
S = []
SH, RUN = 4.2, 6.0            # drop and length the model is built for; the game scales Y/Z to fit
NST = 15
SW = 0.55                     # half width
for k in range(NST):
    t0 = k / NST
    y = Y1 + RUN * (k + 0.5) / NST
    z = TOP - SH * (k + 1) / NST
    S.append(box(f'Tread_{k}', (0, y, z + 0.025), (2 * SW, RUN / NST + 0.04, 0.05), M['planks'], uv=0.45))
for sx in (-1, 1):
    S.append(beam(f'Stringer_{sx}', (sx * (SW + 0.04), Y1 - 0.05, TOP - 0.05), (sx * (SW + 0.04), Y1 + RUN + 0.1, TOP - SH - 0.15), 0.07, 0.26, M['timber']))
    # handrail with posts
    S.append(beam(f'Handrail_{sx}', (sx * (SW + 0.05), Y1, TOP + RH), (sx * (SW + 0.05), Y1 + RUN, TOP - SH + RH), 0.07, 0.06, M['timber']))
    for k in range(4):
        f = (k + 0.5) / 4
        y = Y1 + RUN * f; z = TOP - SH * f
        S.append(box(f'Handrail_Post_{sx}_{k}', (sx * (SW + 0.05), y, z + RH / 2), (0.07, 0.07, RH), M['timber'], uv=0.5))
# the stairs' foot rests on a pair of short piles
for sx in (-1, 1):
    S.append(box(f'Foot_Pile_{sx}', (sx * (SW + 0.04), Y1 + RUN - 0.15, TOP - SH - 0.9), (0.16, 0.16, 1.6), M['timber'], uv=0.4))
stairs = join(S, 'Dock_Stairs', (0, Y1, TOP))

# ---------------------------------------------------------------- gangplank (slides out toward the ship)
G = []
PL = 0.95
for i in range(4):
    x = -0.45 + 0.9 * (i + 0.5) / 4
    G.append(box(f'Plank_{i}', (x, Y0 - PL / 2 + 0.15, TOP - 0.02), (0.9 / 4 - 0.01, PL + 0.3, 0.05), M['planks'], uv=0.45))
for y in (Y0 - PL + 0.12, Y0 - 0.25):
    G.append(beam(f'Plank_Cleat_{y}', (-0.46, y, TOP - 0.06), (0.46, y, TOP - 0.06), 0.06, 0.04, M['timber']))
for sx in (-1, 1):
    G.append(tube(f'Plank_Rope_{sx}', [(sx * 0.47, Y0 - PL + 0.15, TOP + 0.02), (sx * 0.47, Y0 + 0.15, TOP + 0.02)], 0.018, M['rope'], 5))
plank = join(G, 'Dock_Plank', (0, Y0, TOP))

print('DOCK BUILT', len(platform.data.polygons), len(stairs.data.polygons), len(plank.data.polygons))

if 'render' in ARGS:
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'CYCLES'):
        try: scene.render.engine = eng; break
        except TypeError: continue
    scene.render.resolution_x, scene.render.resolution_y = 1200, 800
    w = bpy.data.worlds.new('W'); scene.world = w; w.use_nodes = True
    next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND').inputs['Color'].default_value = (0.55, 0.65, 0.8, 1)
    ld = bpy.data.lights.new('Sun', 'SUN'); ld.energy = 3.5; so = bpy.data.objects.new('Sun', ld); scene.collection.objects.link(so)
    so.rotation_euler = (math.radians(50), 0, math.radians(30))
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 4, -4.2))
    cd = bpy.data.cameras.new('C'); cd.lens = 32; cam = bpy.data.objects.new('C', cd); scene.collection.objects.link(cam); scene.camera = cam
    for nm, eyep in (('a', (7, -4, 2.5)), ('b', (-6, 11, 1.0))):
        cam.location = V(eyep); cam.rotation_euler = (V((0, 3, -1.5)) - V(eyep)).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(PREV, f'dock_{nm}.png'); bpy.ops.render.render(write_still=True); print('RENDER', scene.render.filepath)
    bpy.data.objects.remove(bpy.context.view_layer.objects.active)

if 'export' in ARGS:
    bpy.ops.object.select_all(action='DESELECT')
    for o in (platform, stairs, plank, eye): o.select_set(True)
    bpy.context.view_layer.objects.active = platform
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
                              export_animations=False, export_lights=False, export_cameras=False)
    print('EXPORTED', OUT, round(os.path.getsize(OUT) / 1e6, 2), 'MB')
