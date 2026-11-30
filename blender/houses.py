"""
Fairway - village houses: a small kit in the game's painted style (textures from blender/paint.py), so towns
are built from the same parts again and again.

  House_Adobe     flat-roofed adobe house: parapet, protruding roof beams, shuttered windows, an awning
                  over the door, pots on the roof
  House_Tower     two storeys with a dome, arched windows, an outside stair to the roof
  House_Cottage   stone base, timber-framed plaster, a tiled pitched roof and a chimney
  Stall           a market stall: posts and a striped canopy over a counter
  Well            a round stone well with a little roof and a bucket

Every piece stands on its own origin at ground level (centre of its footprint) on a deep plinth, so it can sit
on uneven ground. Footprints (half sizes, for the game's collisions) go to public/models/houses.json.
Run: /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/houses.py -- export render
Blender frame: +Z up; doors face -Y (the game turns each house as it is placed).
"""
import bpy, bmesh, math, os, sys, json
from mathutils import Vector as V, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import paint

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['export', 'render']
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'models', 'houses.glb')
TEX = os.path.join(ROOT, 'blender', 'out', 'tex_houses')
PREV = os.path.join(ROOT, 'blender', 'preview')
TAU = math.tau
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
COLL = bpy.data.collections.new('Houses'); scene.collection.children.link(COLL)

T = lambda name, arr: paint.save(name, arr, TEX)
M = {
    'adobe': paint.textured('House Adobe', T('adobe', paint.plaster(512, '#d9a877', 11)), 0.95),
    'plaster': paint.textured('House Plaster', T('plaster', paint.plaster(512, '#ece0c8', 12, 0.05)), 0.95),
    'stone': paint.textured('House Stone', T('stone', paint.stones(512, '#9a8a74', '#cfc2a8', 13)), 0.9),
    'tiles': paint.textured('House Tiles', T('tiles', paint.tiles(512, '#a8482c', 14)), 0.8),
    'wood': paint.textured('House Wood', T('wood', paint.planks(256, 5, '#7a4a2a', 0.08, '#3e2412', 15, vertical=True, butts=0)), 0.85),
    'beam': paint.plain('House Beam', '#5a3721', 0.8),
    'door': paint.textured('House Door', T('door', paint.planks(256, 4, '#6e4426', 0.08, '#2e1a0c', 16, vertical=True, butts=0)), 0.8),
    'cloth_a': paint.plain('Cloth Red', '#a8402f', 0.95), 'cloth_b': paint.plain('Cloth Cream', '#e6d6b4', 0.95),
    'cloth_c': paint.plain('Cloth Teal', '#2c5f63', 0.95), 'iron': paint.plain('House Iron', paint.PAL['iron'], 0.6, 0.3),
    'dark': paint.plain('House Dark', '#1a1410', 0.9), 'clay': paint.plain('House Clay', '#a0603a', 0.85),
    'dome': paint.plain('House Dome', '#e9dfcb', 0.9), 'brass': paint.plain('House Brass', paint.PAL['brass'], 0.35, 0.6),
}

def new_obj(name, bm, m):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    me.materials.append(m)
    ob = bpy.data.objects.new(name, me); COLL.objects.link(ob)
    cube_uv(ob, 0.5)
    return ob
def cube_uv(ob, s):
    me = ob.data
    uvl = me.uv_layers.new(name='UVMap') if not me.uv_layers else me.uv_layers[0]
    for p in me.polygons:
        n = p.normal; ax = max(range(3), key=lambda i: abs(n[i]))
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uvl.data[li].uv = [(co.y * s, co.z * s), (co.x * s, co.z * s), (co.x * s, co.y * s)][ax]
def box(name, c, size, m, bevel=0.03, rot=0.0):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = V((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    if bevel > 0: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect='EDGES')
    if rot: bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(rot, 3, 'Z'))
    for v in bm.verts: v.co += V(c)
    return new_obj(name, bm, m)
def cyl(name, c, r, h, m, segs=16, r2=None, axis='Z'):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=h)
    if axis == 'X': bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'))
    if axis == 'Y': bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'))
    for v in bm.verts: v.co += V(c)
    ob = new_obj(name, bm, m)
    for p in ob.data.polygons: p.use_smooth = True
    return ob
def dome(name, c, r, m, squash=1.0):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=r)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -1e-4], context='VERTS')
    for v in bm.verts: v.co = V((v.co.x, v.co.y, v.co.z * squash)) + V(c)
    ob = new_obj(name, bm, m)
    for p in ob.data.polygons: p.use_smooth = True
    return ob
def prism_roof(name, c, w, d, h, over, m):
    """a pitched roof: ridge along X, eaves overhanging"""
    W, D = w / 2 + over, d / 2 + over
    bm = bmesh.new()
    vs = [bm.verts.new(V(c) + V(p)) for p in ((-W, -D, 0), (W, -D, 0), (W, D, 0), (-W, D, 0), (-W, 0, h), (W, 0, h))]
    for f in ((0, 1, 5, 4), (2, 3, 4, 5), (0, 4, 3), (1, 2, 5), (0, 3, 2, 1)): bm.faces.new([vs[i] for i in f])
    ob = new_obj(name, bm, m)
    # tiles run down the slopes
    me = ob.data; uvl = me.uv_layers[0]
    for p in me.polygons:
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uvl.data[li].uv = (co.x * 0.5, (abs(co.y) + (h - co.z)) * 0.6)
    return ob
def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = name; return ob
def window(name, c, w, h, face, frame_m, shutters=True, arch=False):
    """a deep window: dark opening, a frame, shutters folded open (face: 'x+', 'x-', 'y+', 'y-')"""
    ax = {'x+': V((1, 0, 0)), 'x-': V((-1, 0, 0)), 'y+': V((0, 1, 0)), 'y-': V((0, -1, 0))}[face]
    side = V((-ax.y, ax.x, 0))
    sz = lambda a, b, cc: V((abs(side.x) * a + abs(ax.x) * cc, abs(side.y) * a + abs(ax.y) * cc, b))
    ps = [box(name + '_Hole', V(c) + ax * 0.02, sz(w, h, 0.06), M['dark'], 0)]
    ps.append(box(name + '_Sill', V(c) + ax * 0.08 + V((0, 0, -h / 2 - 0.04)), sz(w + 0.2, 0.08, 0.16), frame_m, 0.015))
    ps.append(box(name + '_Lintel', V(c) + ax * 0.06 + V((0, 0, h / 2 + 0.05)), sz(w + 0.25, 0.1, 0.12), frame_m, 0.015))
    if arch: ps.append(cyl(name + '_Arch', V(c) + ax * 0.03 + V((0, 0, h / 2)), w / 2, 0.07, M['dark'], 12, axis='X' if abs(ax.x) > 0.5 else 'Y'))
    if shutters:
        for s in (-1, 1):
            ps.append(box(name + f'_Shutter{s}', V(c) + ax * 0.06 + side * s * (w / 2 + w / 4 + 0.03), sz(w / 2, h, 0.04), M['wood'], 0.01))
    return ps
def door(name, c, w, h, face):
    ax = {'y-': V((0, -1, 0)), 'x+': V((1, 0, 0))}[face]
    side = V((-ax.y, ax.x, 0))
    sz = lambda a, b, cc: V((abs(side.x) * a + abs(ax.x) * cc, abs(side.y) * a + abs(ax.y) * cc, b))
    ps = [box(name + '_Leaf', V(c) + ax * 0.03 + V((0, 0, h / 2)), sz(w, h, 0.06), M['door'], 0.01),
          box(name + '_Frame', V(c) + ax * 0.06 + V((0, 0, h + 0.06)), sz(w + 0.3, 0.12, 0.1), M['beam'], 0.015),
          box(name + '_Step', V(c) + ax * 0.3 + V((0, 0, 0.06)), sz(w + 0.3, 0.12, 0.5), M['stone'], 0.02),
          cyl(name + '_Ring', V(c) + ax * 0.08 + side * (w * 0.3) + V((0, 0, h * 0.5)), 0.05, 0.02, M['iron'], 10, axis='Y' if abs(ax.y) > 0.5 else 'X')]
    return ps

FOOT = {}
def finish(objs, name, half):
    ob = join(objs, name); FOOT[name] = [round(half[0], 2), round(half[1], 2)]
    return ob

# ---------------------------------------------------------------- the adobe house
def adobe():
    w, d, h = 6.0, 5.0, 3.2
    ps = [box('A_Plinth', (0, 0, -0.5), (w + 0.3, d + 0.3, 1.2), M['stone'], 0.05),
          box('A_Walls', (0, 0, h / 2), (w, d, h), M['adobe'], 0.18),
          box('A_Parapet', (0, 0, h + 0.18), (w + 0.08, d + 0.08, 0.36), M['adobe'], 0.12),
          box('A_RoofIn', (0, 0, h + 0.05), (w - 0.4, d - 0.4, 0.2), M['clay'], 0.02)]
    for k in range(6):   # roof beams poking through the walls (vigas)
        x = -w / 2 + 0.6 + k * (w - 1.2) / 5
        ps.append(cyl(f'A_Viga_{k}', (x, -d / 2 - 0.25, h - 0.25), 0.1, 0.6, M['beam'], 8, axis='Y'))
        ps.append(cyl(f'A_VigaB_{k}', (x, d / 2 + 0.25, h - 0.25), 0.1, 0.6, M['beam'], 8, axis='Y'))
    ps += door('A_Door', (-1.0, -d / 2, 0), 1.1, 2.1, 'y-')
    ps += window('A_Win1', (1.4, -d / 2, 1.7), 0.9, 0.8, 'y-', M['beam'])
    ps += window('A_Win2', (w / 2, 0.5, 1.7), 0.8, 0.8, 'x+', M['beam'])
    # an awning over the door on two poles
    ps.append(box('A_Awning', (-1.0, -d / 2 - 0.9, 2.45), (2.2, 1.7, 0.06), M['cloth_a'], 0, rot=0))
    for s in (-1, 1):
        ps.append(cyl(f'A_Pole{s}', (-1.0 + s * 1.0, -d / 2 - 1.7, 1.2), 0.05, 2.4, M['beam'], 8))
    # on the roof: pots, a ladder against the wall
    for k, (x, y) in enumerate(((1.8, 1.2), (2.2, 0.7), (-2.0, 1.4))):
        ps.append(cyl(f'A_Pot_{k}', (x, y, h + 0.45), 0.22, 0.5, M['clay'], 12, r2=0.15))
    for s in (-1, 1): ps.append(box(f'A_LadderRail{s}', (2.4 + s * 0.22, -d / 2 - 0.35, 1.9), (0.06, 0.06, 3.9), M['beam'], 0.01, rot=0))
    for k in range(8): ps.append(box(f'A_Rung_{k}', (2.4, -d / 2 - 0.35, 0.3 + k * 0.45), (0.44, 0.05, 0.05), M['beam'], 0.01))
    return finish(ps, 'House_Adobe', (w / 2 + 0.2, d / 2 + 0.2))

# ---------------------------------------------------------------- the tower house
def tower():
    w, d = 4.4, 4.4
    ps = [box('T_Plinth', (0, 0, -0.5), (w + 0.3, d + 0.3, 1.2), M['stone'], 0.05),
          box('T_Low', (0, 0, 1.6), (w, d, 3.2), M['plaster'], 0.15),
          box('T_Band', (0, 0, 3.25), (w + 0.12, d + 0.12, 0.18), M['stone'], 0.04),
          box('T_High', (0, 0, 4.9), (w - 0.4, d - 0.4, 3.2), M['plaster'], 0.15),
          box('T_Cornice', (0, 0, 6.55), (w - 0.1, d - 0.1, 0.2), M['stone'], 0.04),
          dome('T_Dome', (0, 0, 6.6), 1.7, M['dome'], 0.9),
          cyl('T_Finial', (0, 0, 8.25), 0.06, 0.6, M['brass'], 8), cyl('T_FinialBall', (0, 0, 8.6), 0.12, 0.12, M['brass'], 10)]
    ps += door('T_Door', (0, -d / 2, 0), 1.0, 2.2, 'y-')
    for z, f in ((1.9, 'x+'), (4.9, 'y-'), (4.9, 'x+')):
        c = {'x+': (w / 2 - (0.2 if z > 3 else 0), 0, z), 'y-': (0, -d / 2 + (0.2 if z > 3 else 0), z)}[f]
        ps += window(f'T_Win_{z}_{f}', c, 0.7, 1.0, f, M['stone'], shutters=False, arch=True)
    # an outside stair up the side to the first floor's door
    for k in range(12):
        ps.append(box(f'T_Stair_{k}', (-w / 2 - 0.55, -d / 2 + 0.4 + k * 0.3, 0.15 + k * 0.27), (1.0, 0.32, 0.3 + k * 0.54 * 0), M['stone'], 0.02))
        ps.append(box(f'T_StairFill_{k}', (-w / 2 - 0.55, -d / 2 + 0.4 + k * 0.3, (0.15 + k * 0.27) / 2), (1.0, 0.3, 0.15 + k * 0.27), M['plaster'], 0.0))
    ps += door('T_Door2', (-w / 2 + 0.2, d / 2 - 0.9, 3.4), 0.9, 1.9, 'x+') if False else []
    return finish(ps, 'House_Tower', (w / 2 + 1.1, d / 2 + 0.2))

# ---------------------------------------------------------------- the cottage
def cottage():
    w, d, h = 6.5, 4.6, 2.7
    ps = [box('C_Plinth', (0, 0, -0.5), (w + 0.3, d + 0.3, 1.2), M['stone'], 0.05),
          box('C_Base', (0, 0, 0.6), (w, d, 1.2), M['stone'], 0.08),
          box('C_Upper', (0, 0, 1.2 + (h - 1.2) / 2), (w - 0.1, d - 0.1, h - 1.2), M['plaster'], 0.05)]
    # timber framing on the plaster
    for x in [-w / 2 + 0.05, -w / 6, w / 6, w / 2 - 0.05]:
        for y in (-d / 2 - 0.0, d / 2):
            ps.append(box(f'C_Post_{x:.1f}_{y}', (x, y, 1.2 + (h - 1.2) / 2), (0.16, 0.12, h - 1.2), M['beam'], 0.01))
    for y in (-d / 2, d / 2):
        ps.append(box(f'C_Rail_{y}', (0, y, h - 0.06), (w + 0.1, 0.14, 0.14), M['beam'], 0.01))
        ps.append(box(f'C_Sill_{y}', (0, y, 1.24), (w + 0.1, 0.14, 0.12), M['beam'], 0.01))
    # gables: triangles of plaster under the roof
    for x in (-w / 2, w / 2):
        bm = bmesh.new(); vs = [bm.verts.new(V((x, -d / 2, h))), bm.verts.new(V((x, d / 2, h))), bm.verts.new(V((x, 0, h + 1.8)))]
        bm.faces.new(vs if x > 0 else list(reversed(vs))); ps.append(new_obj(f'C_Gable_{x}', bm, M['plaster']))
    ps.append(prism_roof('C_Roof', (0, 0, h - 0.05), w, d, 1.95, 0.45, M['tiles']))
    ps.append(box('C_Chimney', (w / 2 - 1.0, 0.9, h + 1.6), (0.6, 0.6, 2.4), M['stone'], 0.04))
    ps.append(box('C_ChimneyCap', (w / 2 - 1.0, 0.9, h + 2.85), (0.8, 0.8, 0.1), M['stone'], 0.02))
    ps += door('C_Door', (-0.8, -d / 2, 0), 1.0, 1.95, 'y-')
    ps += window('C_Win1', (1.6, -d / 2, 1.9), 0.8, 0.7, 'y-', M['beam'])
    ps += window('C_Win2', (-w / 2, 0, 1.9), 0.8, 0.7, 'x-', M['beam'])
    # a flower box and a bench by the door
    ps.append(box('C_FlowerBox', (1.6, -d / 2 - 0.18, 1.45), (1.0, 0.24, 0.2), M['wood'], 0.01))
    ps.append(box('C_Bench', (1.4, -d / 2 - 0.45, 0.45), (1.6, 0.4, 0.08), M['wood'], 0.01))
    for s in (-1, 1): ps.append(box(f'C_BenchLeg{s}', (1.4 + s * 0.65, -d / 2 - 0.45, 0.22), (0.1, 0.35, 0.44), M['beam'], 0.01))
    return finish(ps, 'House_Cottage', (w / 2 + 0.2, d / 2 + 0.3))

# ---------------------------------------------------------------- a market stall
def stall():
    ps = []
    for x in (-1.4, 1.4):
        for y in (-0.9, 0.9): ps.append(cyl(f'S_Post_{x}_{y}', (x, y, 1.25), 0.07, 2.5 + (0.3 if y > 0 else 0), M['beam'], 8))
    ps.append(box('S_Counter', (0, -0.6, 0.5), (3.0, 0.7, 1.0), M['wood'], 0.02))
    ps.append(box('S_CounterTop', (0, -0.6, 1.03), (3.1, 0.8, 0.06), M['beam'], 0.01))
    # a striped canopy sloping to the front
    for k in range(6):
        bm = bmesh.new(); x0, x1 = -1.6 + k * 0.533, -1.6 + (k + 1) * 0.533
        vs = [bm.verts.new(V(p)) for p in ((x0, -1.2, 2.45), (x1, -1.2, 2.45), (x1, 1.0, 2.85), (x0, 1.0, 2.85))]
        bm.faces.new(vs); ps.append(new_obj(f'S_Canopy_{k}', bm, M['cloth_a'] if k % 2 else M['cloth_b']))
    for k in range(4): ps.append(cyl(f'S_Jar_{k}', (-1.1 + k * 0.7, -0.6, 1.25), 0.15, 0.36, M['clay'], 10, r2=0.1))
    return finish(ps, 'Stall', (1.6, 1.2))

# ---------------------------------------------------------------- the well
def well():
    ps = [cyl('W_Ring', (0, 0, 0.45), 1.0, 1.4, M['stone'], 20), cyl('W_Water', (0, 0, 1.0), 0.82, 0.05, M['dark'], 20),
          cyl('W_Lip', (0, 0, 1.17), 1.08, 0.08, M['stone'], 20)]
    for s in (-1, 1): ps.append(box(f'W_Post{s}', (s * 0.9, 0, 1.9), (0.14, 0.14, 1.6), M['beam'], 0.01))
    ps.append(cyl('W_Axle', (0, 0, 2.3), 0.07, 2.0, M['beam'], 8, axis='X'))
    ps.append(prism_roof('W_Roof', (0, 0, 2.65), 2.0, 1.2, 0.7, 0.2, M['tiles']))
    ps.append(cyl('W_Bucket', (0.15, 0, 1.55), 0.16, 0.3, M['wood'], 10, r2=0.13))
    ps.append(cyl('W_Rope', (0.15, 0, 1.95), 0.012, 0.7, M['beam'], 6))
    return finish(ps, 'Well', (1.1, 1.1))

for f in (adobe, tower, cottage, stall, well): f()
print('HOUSES', list(FOOT.keys()), 'faces', sum(len(o.data.polygons) for o in COLL.objects))
if 'render' in ARGS:
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'CYCLES'):
        try: scene.render.engine = eng; break
        except TypeError: continue
    scene.render.resolution_x, scene.render.resolution_y = 1600, 700
    w = bpy.data.worlds.new('W'); scene.world = w; w.use_nodes = True
    next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND').inputs['Color'].default_value = (0.7, 0.8, 0.9, 1)
    ld = bpy.data.lights.new('Sun', 'SUN'); ld.energy = 4.0
    so = bpy.data.objects.new('Sun', ld); scene.collection.objects.link(so); so.rotation_euler = (math.radians(50), 0, math.radians(30))
    xs = {'House_Adobe': -15, 'House_Tower': -6, 'House_Cottage': 3, 'Stall': 11, 'Well': 16}
    for n, x in xs.items(): bpy.data.objects[n].location = (x, 0, 0)
    gm = bpy.data.meshes.new('G'); bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=40); bm.to_mesh(gm)
    g = bpy.data.objects.new('Ground', gm); scene.collection.objects.link(g); gm.materials.append(paint.plain('Ground', '#c9a46e'))
    cd = bpy.data.cameras.new('C'); cd.lens = 30; cam = bpy.data.objects.new('C', cd); scene.collection.objects.link(cam); scene.camera = cam
    cam.location = V((0, -26, 9)); cam.rotation_euler = (V((0, 0, 2.5)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(PREV, 'houses.png'); bpy.ops.render.render(write_still=True)
    for n in xs: bpy.data.objects[n].location = (0, 0, 0)
    bpy.data.objects.remove(g)
if 'export' in ARGS:
    bpy.ops.object.select_all(action='DESELECT')
    for o in COLL.objects: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
                              export_animations=False, export_lights=False, export_cameras=False, export_image_format='AUTO')
    with open(OUT.replace('.glb', '.json'), 'w') as f: json.dump(FOOT, f)
    print('EXPORTED', OUT, round(os.path.getsize(OUT) / 1e6, 2), 'MB')
