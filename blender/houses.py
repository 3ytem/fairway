"""
Fairway - village houses you can walk into, in the game's painted style (textures from blender/paint.py).

  House_Cottage   stone footing, timber-framed plaster, a tiled pitched roof with ridge tiles, rafter tails and a
                  chimney; inside: a hearth with a fire, a bed, a table and stools, a dresser with crockery, a rug,
                  a chest, a hanging lantern; rafters overhead
  House_Adobe     thick adobe walls, a stepped parapet, roof beams through the walls, rain spouts; inside:
                  a sleeping mat, a low table and cushions, wall niches, pots, a rug, a lantern; beams overhead
  House_Tower     a domed tower: you enter its ground floor (storage, a table, a ladder to the floor above)
  Stall, Well     the market stall and the well

Walls are real (thickness, door and window openings). Each house's door is its own part
(<House>_Door, origin on the hinge) so the game can swing it. public/models/houses.json holds, per piece,
in the three.js frame (x, y up, z = -Blender y; the door faces +z): the footprint half sizes, the interior
box (floor and ceiling), the wall segments for collisions (door gaps left open), furniture circles,
the door's hinge and width.
Run: /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/houses.py -- export render
"""
import bpy, bmesh, math, os, sys, json, random
from mathutils import Vector as V, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import paint

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['export', 'render']
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'models', 'houses.glb')
TEX = os.path.join(ROOT, 'blender', 'out', 'tex_houses')
PREV = os.path.join(ROOT, 'blender', 'preview')
TAU = math.tau
random.seed(4)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
COLL = bpy.data.collections.new('Houses'); scene.collection.children.link(COLL)

T = lambda name, arr: paint.save(name, arr, TEX)
M = {
    'adobe': paint.textured('House Adobe', T('adobe', paint.plaster(512, '#d9a877', 11)), 0.95),
    'adobe_in': paint.textured('House Adobe Inside', T('adobe_in', paint.plaster(512, '#e6c79c', 21, 0.04)), 0.95),
    'plaster': paint.textured('House Plaster', T('plaster', paint.plaster(512, '#ece0c8', 12, 0.05)), 0.95),
    'stone': paint.textured('House Stone', T('stone', paint.stones(512, '#9a8a74', '#cfc2a8', 13)), 0.9),
    'tiles': paint.textured('House Tiles', T('tiles', paint.tiles(512, '#a8482c', 14)), 0.8),
    'wood': paint.textured('House Wood', T('wood', paint.planks(256, 5, '#7a4a2a', 0.08, '#3e2412', 15, vertical=True, butts=0)), 0.85),
    'floor': paint.textured('House Floor', T('floor', paint.planks(512, 6, '#9a6a40', 0.08, '#4a2c18', 17, butts=1)), 0.8),
    'beam': paint.plain('House Beam', '#5a3721', 0.8),
    'door': paint.textured('House Door', T('door', paint.planks(256, 4, '#6e4426', 0.08, '#2e1a0c', 16, vertical=True, butts=0)), 0.8),
    'cloth_a': paint.plain('Cloth Red', '#a8402f', 0.95), 'cloth_b': paint.plain('Cloth Cream', '#e6d6b4', 0.95),
    'cloth_c': paint.plain('Cloth Teal', '#2c5f63', 0.95), 'cloth_d': paint.plain('Cloth Ochre', '#c08a3a', 0.95),
    'iron': paint.plain('House Iron', paint.PAL['iron'], 0.6, 0.3), 'dark': paint.plain('House Dark', '#1a1410', 0.9),
    'clay': paint.plain('House Clay', '#a0603a', 0.85), 'dome': paint.plain('House Dome', '#e9dfcb', 0.9),
    'brass': paint.plain('House Brass', paint.PAL['brass'], 0.35, 0.6), 'soot': paint.plain('House Soot', '#2a2420', 0.95),
    'leaf': paint.plain('House Leaf', '#3d6a2c', 0.9), 'flower': paint.plain('House Flower', '#d0543a', 0.8),
    'straw': paint.plain('House Straw', '#d9b65e', 0.95), 'crock': paint.plain('House Crock', '#dcd2bc', 0.5),
    'fire': paint.plain('House Fire', '#ffb25a', 0.5),
}
# the fire and the lantern glass glow (the game drives them)
for k, c, s in (('fire', (1.0, 0.55, 0.18), 6.0),):
    b = next(n for n in M[k].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    for nm in ('Emission Color', 'Emission'):
        if nm in b.inputs: b.inputs[nm].default_value = (*c, 1); break
    if 'Emission Strength' in b.inputs: b.inputs['Emission Strength'].default_value = s
M['glass'] = paint.plain('House Lamp Glass', '#f3c37a', 0.2)

# ---------------------------------------------------------------- mesh helpers
def new_obj(name, bm, m, uv=0.5):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    me.materials.append(m)
    ob = bpy.data.objects.new(name, me); COLL.objects.link(ob)
    cube_uv(ob, uv)
    return ob
def cube_uv(ob, s):
    me = ob.data
    uvl = me.uv_layers.new(name='UVMap') if not me.uv_layers else me.uv_layers[0]
    for p in me.polygons:
        n = p.normal; ax = max(range(3), key=lambda i: abs(n[i]))
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uvl.data[li].uv = [(co.y * s, co.z * s), (co.x * s, co.z * s), (co.x * s, co.y * s)][ax]
def box(name, c, size, m, bevel=0.02, rot=0.0, uv=0.5):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = V((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    if bevel > 0: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.45), segments=2, affect='EDGES')
    if rot: bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(rot, 3, 'Z'))
    for v in bm.verts: v.co += V(c)
    return new_obj(name, bm, m, uv)
def cyl(name, c, r, h, m, segs=14, r2=None, axis='Z'):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=h)
    if axis == 'X': bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'))
    if axis == 'Y': bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'))
    for v in bm.verts: v.co += V(c)
    ob = new_obj(name, bm, m)
    for p in ob.data.polygons: p.use_smooth = True
    return ob
def sphere(name, c, r, m, scale=(1, 1, 1), segs=12, rings=8):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=r)
    for v in bm.verts: v.co = V((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2])) + V(c)
    ob = new_obj(name, bm, m)
    for p in ob.data.polygons: p.use_smooth = True
    return ob
def dome(name, c, r, m, squash=1.0, ribs=0):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=r)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -1e-4], context='VERTS')
    for v in bm.verts: v.co = V((v.co.x, v.co.y, v.co.z * squash)) + V(c)
    ob = new_obj(name, bm, m)
    for p in ob.data.polygons: p.use_smooth = True
    return ob
def tube(name, pts, r, m, sides=6):
    bm = bmesh.new(); rings = []
    for i, c in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        a = t.orthogonal().normalized(); b = t.cross(a)
        rings.append([bm.verts.new(c + (a * math.cos(q / sides * TAU) + b * math.sin(q / sides * TAU)) * r) for q in range(sides)])
    for i in range(len(rings) - 1):
        for q in range(sides): bm.faces.new((rings[i][q], rings[i][(q + 1) % sides], rings[i + 1][(q + 1) % sides], rings[i + 1][q]))
    return new_obj(name, bm, m)
def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = name; return ob

# ---------------------------------------------------------------- walls with real openings
def walls(P, w, d, h, t, openings, m):
    """Four walls of thickness t round a w x d room (outer size), height h, with openings
    [(side, centre along the side, width, z0, z1)], side in S (front, -y), N, W, E. Collision segments
    (the wall centre lines, door gaps left open) are collected in walls.segs."""
    objs = []
    for side in 'SNWE':
        along_x = side in 'SN'
        L = w if along_x else d - 2 * t           # S/N run the full width (corners); W/E fit between
        off = {'S': -d / 2 + t / 2, 'N': d / 2 - t / 2, 'W': -w / 2 + t / 2, 'E': w / 2 - t / 2}[side]
        def piece(a0, a1, z0, z1, tag):
            if a1 - a0 < 1e-3 or z1 - z0 < 1e-3: return
            c = (a0 + a1) / 2
            centre = (c, off, (z0 + z1) / 2) if along_x else (off, c, (z0 + z1) / 2)
            size = (a1 - a0, t, z1 - z0) if along_x else (t, a1 - a0, z1 - z0)
            objs.append(box(f'{P}_W{side}_{tag}_{a0:.2f}_{z0:.2f}', centre, size, m, 0.015))
        a = -L / 2; run = [-L / 2]
        for (_, c, ow, z0, z1) in sorted([o for o in openings if o[0] == side], key=lambda o: o[1]):
            piece(a, c - ow / 2, 0, h, 'full')
            piece(c - ow / 2, c + ow / 2, 0, z0, 'below'); piece(c - ow / 2, c + ow / 2, z1, h, 'above')
            if z0 < 0.05: run += [c - ow / 2, c + ow / 2]      # a doorway: a gap in the collision line
            a = c + ow / 2
        piece(a, L / 2, 0, h, 'full')
        run.append(L / 2)
        for k in range(0, len(run), 2):
            s0, s1 = run[k], run[k + 1]
            if s1 - s0 < 1e-3: continue
            walls.segs.append(((s0, off), (s1, off)) if along_x else ((off, s0), (off, s1)))
    return objs
walls.segs = []

def window_trim(P, side, c, ow, z0, z1, w, d, t, frame, shutters=True, box_flowers=False):
    """frame, sill, lintel and shutters folded open on the outside of an opening"""
    out = {'S': V((0, -1, 0)), 'N': V((0, 1, 0)), 'W': V((-1, 0, 0)), 'E': V((1, 0, 0))}[side]
    along = V((1, 0, 0)) if side in 'SN' else V((0, 1, 0))
    face = {'S': -d / 2, 'N': d / 2, 'W': -w / 2, 'E': w / 2}[side]
    base = (V((c, face, 0)) if side in 'SN' else V((face, c, 0)))
    sz = lambda a, b, cc: V((abs(along.x) * a + abs(out.x) * cc, abs(along.y) * a + abs(out.y) * cc, b))
    ps = [box(f'{P}_{side}{c:.1f}_Sill', base + out * 0.06 + V((0, 0, z0 - 0.04)), sz(ow + 0.22, 0.08, 0.2), frame, 0.015),
          box(f'{P}_{side}{c:.1f}_Lintel', base + out * 0.04 + V((0, 0, z1 + 0.06)), sz(ow + 0.3, 0.12, 0.14), frame, 0.015)]
    for s in (-1, 1): ps.append(box(f'{P}_{side}{c:.1f}_Jamb{s}', base + out * 0.03 + along * s * (ow / 2 + 0.03) + V((0, 0, (z0 + z1) / 2)), sz(0.07, z1 - z0, 0.1), frame, 0.01))
    if shutters:
        for s in (-1, 1): ps.append(box(f'{P}_{side}{c:.1f}_Shutter{s}', base + out * 0.06 + along * s * (ow / 2 + ow / 4 + 0.07), sz(ow / 2, z1 - z0, 0.04), M['wood'], 0.01))
    if box_flowers:
        ps.append(box(f'{P}_{side}{c:.1f}_FBox', base + out * 0.2 + V((0, 0, z0 - 0.15)), sz(ow, 0.22, 0.22), M['wood'], 0.01))
        for k in range(5): ps.append(sphere(f'{P}_{side}{c:.1f}_Bloom{k}', base + out * 0.22 + along * (-ow / 2 + 0.1 + k * (ow - 0.2) / 4) + V((0, 0, z0 + 0.02)), 0.09, M['flower'] if k % 2 else M['leaf']))
    return ps

DATA = {}
def door_leaf(P, side_c, w, h, t, d):
    """the door, hinged on its left jamb (seen from outside), origin on the hinge"""
    hinge = V((side_c - w / 2, -d / 2 + t / 2, 0))
    ps = [box(f'{P}_DoorLeaf', hinge + V((w / 2, 0, h / 2)), (w - 0.02, 0.06, h - 0.02), M['door'], 0.01)]
    for zz in (0.3, h - 0.3):
        ps.append(box(f'{P}_DoorStrap{zz}', hinge + V((w * 0.4, -0.04, zz)), (w * 0.8, 0.01, 0.05), M['iron'], 0.004))
    for k in range(6): ps.append(sphere(f'{P}_DoorStud{k}', hinge + V((0.15 + (k % 3) * (w - 0.3) / 2, -0.045, 0.7 + (k // 3) * 0.5)), 0.022, M['iron'], segs=6, rings=4))
    ps.append(tube(f'{P}_DoorRing', [hinge + V((w - 0.18 + 0.05 * math.cos(a), -0.06, 1.0 + 0.05 * math.sin(a))) for a in [q / 10 * TAU for q in range(11)]], 0.008, M['iron']))
    lf = join(ps, f'{P}_Door')
    lf.data.transform(Matrix.Translation(-hinge)); lf.location = hinge
    return lf, hinge

# ---------------------------------------------------------------- furniture kit (Blender coordinates)
def bed(P, c, rot=0.0, w=1.0, l=2.0, frame=True):
    x, y = c; R = Matrix.Rotation(rot, 3, 'Z')
    p = lambda dx, dy, z: V((x, y, 0)) + R @ V((dx, dy, z))
    ps = []
    if frame:
        ps.append(box(f'{P}_BedFrame', p(0, 0, 0.22), (w, l, 0.2), M['wood'], 0.02, rot))
        for sx in (-1, 1):
            for sy in (-1, 1): ps.append(box(f'{P}_BedLeg{sx}{sy}', p(sx * (w / 2 - 0.06), sy * (l / 2 - 0.06), 0.11), (0.1, 0.1, 0.22), M['beam'], 0.01, rot))
        ps.append(box(f'{P}_BedHead', p(0, l / 2 - 0.04, 0.55), (w, 0.08, 0.7), M['wood'], 0.02, rot))
    zb = 0.38 if frame else 0.08
    ps.append(box(f'{P}_Mattress', p(0, 0, zb), (w - 0.06, l - 0.1, 0.16), M['cloth_b'], 0.06, rot))
    ps.append(box(f'{P}_Blanket', p(0, -0.25, zb + 0.07), (w - 0.02, l * 0.62, 0.06), M['cloth_a'], 0.03, rot))
    ps.append(sphere(f'{P}_Pillow', p(0, l / 2 - 0.3, zb + 0.12), 0.18, M['cloth_b'], (1.7, 0.9, 0.45)))
    return ps
def table(P, c, w=1.2, d=0.7, h=0.75, rot=0.0):
    x, y = c; R = Matrix.Rotation(rot, 3, 'Z'); p = lambda dx, dy, z: V((x, y, 0)) + R @ V((dx, dy, z))
    ps = [box(f'{P}_TableTop', p(0, 0, h), (w, d, 0.06), M['wood'], 0.02, rot)]
    for sx in (-1, 1):
        for sy in (-1, 1): ps.append(box(f'{P}_TableLeg{sx}{sy}', p(sx * (w / 2 - 0.08), sy * (d / 2 - 0.08), h / 2), (0.07, 0.07, h), M['beam'], 0.01, rot))
    return ps
def stool(P, c, h=0.45):
    x, y = c
    ps = [cyl(f'{P}_StoolSeat_{x:.1f}', (x, y, h), 0.19, 0.06, M['wood'], 12)]
    for k in range(3):
        a = k / 3 * TAU; ps.append(cyl(f'{P}_StoolLeg_{x:.1f}_{k}', (x + 0.12 * math.cos(a), y + 0.12 * math.sin(a), h / 2), 0.025, h, M['beam'], 6))
    return ps
def shelf(P, c, w, face_rot, items=True):
    x, y, z = c; R = Matrix.Rotation(face_rot, 3, 'Z'); p = lambda dx, dy, dz: V((x, y, z)) + R @ V((dx, dy, dz))
    ps = []
    for k in range(3):
        ps.append(box(f'{P}_Shelf{k}_{x:.1f}', p(0, 0, k * 0.4), (w, 0.3, 0.04), M['wood'], 0.01, face_rot))
        if items:
            for q in range(4):
                if random.random() < 0.75:
                    kind = random.random()
                    pos = p(-w / 2 + 0.15 + q * (w - 0.3) / 3, 0, k * 0.4 + 0.12)
                    ps.append(cyl(f'{P}_Jar{k}{q}_{x:.1f}', pos, 0.07 + 0.03 * kind, 0.2, M['crock'] if kind > 0.5 else M['clay'], 10, r2=0.05))
    for s in (-1, 1): ps.append(box(f'{P}_ShelfSide{s}_{x:.1f}', p(s * w / 2, 0, 0.4), (0.04, 0.3, 0.9), M['beam'], 0.01, face_rot))
    return ps
def rug(P, c, w, l, m, rot=0.0):
    x, y = c
    ps = [box(f'{P}_Rug_{x:.1f}', (x, y, 0.105), (w, l, 0.012), m, 0.0, rot)]
    ps.append(box(f'{P}_RugBand_{x:.1f}', (x, y, 0.112), (w * 0.8, l * 0.8, 0.008), M['cloth_d'], 0.0, rot))
    return ps
def chest(P, c, rot=0.0):
    x, y = c
    return [box(f'{P}_Chest', (x, y, 0.3), (0.9, 0.5, 0.45), M['wood'], 0.03, rot), box(f'{P}_ChestLid', (x, y, 0.56), (0.92, 0.52, 0.1), M['beam'], 0.03, rot),
            box(f'{P}_ChestBand', (x, y, 0.4), (0.94, 0.54, 0.05), M['iron'], 0.01, rot)]
def lantern(P, c, drop=0.5):
    x, y, z = c
    return [cyl(f'{P}_LampChain', (x, y, z - drop / 2), 0.01, drop, M['iron'], 5), cyl(f'{P}_LampCap', (x, y, z - drop - 0.02), 0.13, 0.08, M['iron'], 8, r2=0.05),
            cyl(f'{P}_LampGlass', (x, y, z - drop - 0.2), 0.1, 0.28, M['glass'], 8), cyl(f'{P}_LampBase', (x, y, z - drop - 0.36), 0.12, 0.05, M['iron'], 8),
            sphere(f'{P}_LampFlame', (x, y, z - drop - 0.2), 0.035, M['fire'], (1, 1, 1.8))]

FOOT = {}
def finish(objs, name, half, interior, door, furn, extra=None):
    objs = [o for o in objs if o is not None]
    ob = join(objs, name)
    def b2t(p): return [round(p[0], 3), round(-p[1], 3)]
    FOOT[name] = {'half': [round(half[0], 2), round(half[1], 2)], 'interior': interior,
                  'segs': [[*b2t(a), *b2t(b)] for a, b in walls.segs], 'furn': [[*b2t((f[0], f[1])), f[2]] for f in furn],
                  'door': door, 'wallT': walls.t}
    if extra: FOOT[name].update(extra)
    walls.segs = []
    return ob

# ---------------------------------------------------------------- the cottage
def cottage():
    P = 'C'; w, d, h, t = 7.0, 5.2, 2.9, 0.32
    DW = 1.05
    ops = [('S', -1.3, DW, 0.0, 2.05), ('S', 1.5, 0.9, 1.0, 1.85), ('W', 0.4, 0.85, 1.0, 1.8), ('N', -1.0, 0.85, 1.0, 1.8), ('E', -1.2, 0.7, 1.05, 1.75)]
    walls.t = t
    ps = walls(P, w, d, h, t, ops, M['plaster'])
    # a stone footing all round outside, below the windows (cut at the door)
    for (side, a0, a1) in (('S', -w / 2, -1.3 - DW / 2), ('S', -1.3 + DW / 2, w / 2), ('N', -w / 2, w / 2), ('W', -d / 2, d / 2), ('E', -d / 2, d / 2)):
        L = a1 - a0; c = (a0 + a1) / 2
        if side in 'SN': ps.append(box(f'{P}_Foot{side}{c:.1f}', (c, (-1 if side == 'S' else 1) * (d / 2 + 0.04), 0.45), (L + 0.08, 0.1, 0.9), M['stone'], 0.02))
        else: ps.append(box(f'{P}_Foot{side}', ((-1 if side == 'W' else 1) * (w / 2 + 0.04), c, 0.45), (0.1, L + 0.08, 0.9), M['stone'], 0.02))
    # stone quoins up the corners
    for sx in (-1, 1):
        for sy in (-1, 1):
            for k in range(5): ps.append(box(f'{P}_Quoin{sx}{sy}{k}', (sx * (w / 2 + 0.02), sy * (d / 2 + 0.02), 1.05 + k * 0.38), (0.3 if k % 2 else 0.22, 0.22 if k % 2 else 0.3, 0.32), M['stone'], 0.03))
    # timber framing on the plaster
    for x in (-w / 2 + 1.0, w / 2 - 1.0):
        for y in (-1, 1): ps.append(box(f'{P}_Post_{x:.1f}_{y}', (x, y * (d / 2 + 0.02), 1.9), (0.14, 0.06, 1.95), M['beam'], 0.01))
    for y in (-1, 1): ps.append(box(f'{P}_Rail_{y}', (0, y * (d / 2 + 0.03), h - 0.07), (w + 0.06, 0.08, 0.14), M['beam'], 0.01))
    for (side, c, ow, z0, z1) in ops[1:]: ps += window_trim(P, side, c, ow, z0, z1, w, d, t, M['beam'], True, box_flowers=(side == 'S'))
    # door frame and a step
    ps.append(box(f'{P}_DoorHead', (-1.3, -d / 2 - 0.04, 2.13), (DW + 0.36, 0.14, 0.16), M['beam'], 0.015))
    for s in (-1, 1): ps.append(box(f'{P}_DoorJamb{s}', (-1.3 + s * (DW / 2 + 0.05), -d / 2 - 0.02, 1.03), (0.1, 0.12, 2.06), M['beam'], 0.01))
    ps.append(box(f'{P}_Step', (-1.3, -d / 2 - 0.35, 0.06), (DW + 0.5, 0.6, 0.14), M['stone'], 0.02))
    # floor and gables
    ps.append(box(f'{P}_Floor', (0, 0, 0.05), (w - 2 * t + 0.02, d - 2 * t + 0.02, 0.1), M['floor'], 0.0, uv=0.4))
    RH = 2.1
    for x in (-w / 2 + t / 2, w / 2 - t / 2):
        bm = bmesh.new(); vs = [bm.verts.new(V((x + dx, y, z))) for dx in (-t / 2, t / 2) for (y, z) in ((-d / 2, h), (d / 2, h), (0, h + RH))]
        bm.faces.new(vs[:3]); bm.faces.new(list(reversed(vs[3:])))
        for a, b in ((0, 1), (1, 2), (2, 0)): bm.faces.new((vs[a], vs[b], vs[b + 3], vs[a + 3]))
        ps.append(new_obj(f'{P}_Gable{x:.1f}', bm, M['plaster']))
    # the roof: two tiled slopes with a thickness, ridge tiles, rafter tails under the eaves
    over = 0.5
    for sy in (-1, 1):
        bm = bmesh.new()
        A = [V((-w / 2 - over, sy * (d / 2 + over), h - 0.25)), V((w / 2 + over, sy * (d / 2 + over), h - 0.25)), V((w / 2 + over, 0, h + RH)), V((-w / 2 - over, 0, h + RH))]
        top = [bm.verts.new(p + V((0, 0, 0.14))) for p in A]; bot = [bm.verts.new(p) for p in A]
        bm.faces.new(top if sy > 0 else list(reversed(top))); bm.faces.new(list(reversed(bot)) if sy > 0 else bot)
        for i in range(4): bm.faces.new((top[i], top[(i + 1) % 4], bot[(i + 1) % 4], bot[i]))
        r = new_obj(f'{P}_Roof{sy}', bm, M['tiles'])
        me = r.data; uvl = me.uv_layers[0]
        for p in me.polygons:
            for li in p.loop_indices:
                co = me.vertices[me.loops[li].vertex_index].co; uvl.data[li].uv = (co.x * 0.5, (abs(co.y) + (h + RH - co.z)) * 0.55)
        ps.append(r)
    ps.append(cyl(f'{P}_Ridge', (0, 0, h + RH + 0.12), 0.14, w + 2 * over, M['clay'], 10, axis='X'))
    for k in range(9):
        x = -w / 2 - 0.2 + k * (w + 0.4) / 8
        for sy in (-1, 1):
            ps.append(box(f'{P}_RafterTail{k}{sy}', (x, sy * (d / 2 + over * 0.6), h - 0.18), (0.1, over * 0.9, 0.12), M['beam'], 0.01))
            # rafters inside, under the slopes
            a = V((x, sy * (d / 2 - t), h - 0.05)); b = V((x, 0, h + RH - 0.2))
            ps.append(tube(f'{P}_Rafter{k}{sy}', [a, b], 0.06, M['beam'], 6))
    ps.append(box(f'{P}_TieBeam', (0, 0, h - 0.08), (0.12, d - 2 * t, 0.14), M['beam'], 0.01))
    # the chimney and the hearth inside it, against the east wall
    ps.append(box(f'{P}_Chimney', (w / 2 - 0.55, 1.2, h + 1.5), (0.7, 0.7, 3.4), M['stone'], 0.03))
    ps.append(box(f'{P}_ChimneyCap', (w / 2 - 0.55, 1.2, h + 3.25), (0.9, 0.9, 0.1), M['stone'], 0.02))
    # an open hearth: a sooty back, stone cheeks either side, a stone lintel over the opening
    HX = w / 2 - t
    ps.append(box(f'{P}_HearthBack', (HX - 0.08, 1.2, 0.6), (0.16, 1.5, 1.2), M['soot'], 0.01))
    for s_ in (-1, 1): ps.append(box(f'{P}_HearthCheek{s_}', (HX - 0.38, 1.2 + s_ * 0.62, 0.6), (0.6, 0.26, 1.2), M['stone'], 0.03))
    ps.append(box(f'{P}_HearthLintel', (HX - 0.38, 1.2, 1.08), (0.62, 1.5, 0.26), M['stone'], 0.03))
    ps.append(box(f'{P}_HearthFloor', (HX - 0.4, 1.2, 0.13), (0.7, 1.0, 0.06), M['stone'], 0.01))
    ps.append(box(f'{P}_Mantel', (w / 2 - t - 0.75, 1.2, 1.25), (0.25, 1.7, 0.1), M['beam'], 0.01))
    ps.append(box(f'{P}_HearthHood', (w / 2 - t - 0.3, 1.2, 1.9), (0.6, 1.3, 1.3), M['plaster'], 0.03))
    for k in range(3): ps.append(cyl(f'{P}_Log{k}', (HX - 0.4, 1.0 + k * 0.2, 0.22), 0.07, 0.5, M['beam'], 8, axis='X'))
    ps.append(sphere(f'{P}_Fire', (HX - 0.4, 1.2, 0.4), 0.16, M['fire'], (1.0, 1.5, 1.4)))
    for k in range(3): ps.append(cyl(f'{P}_MantelPot{k}', (w / 2 - t - 0.75, 0.75 + k * 0.45, 1.38), 0.07, 0.16, M['crock' if k != 1 else 'brass'], 10))
    # furniture
    ps += bed(P, (-w / 2 + t + 0.65, d / 2 - t - 1.1), 0.0)
    ps += table(P, (0.8, 0.0)) + stool(P, (0.2, -0.55)) + stool(P, (1.4, 0.55))
    ps.append(cyl(f'{P}_Bowl', (0.7, 0.05, 0.82), 0.14, 0.08, M['crock'], 12, r2=0.09))
    ps.append(cyl(f'{P}_Candle', (1.2, -0.1, 0.86), 0.03, 0.16, M['crock'], 8)); ps.append(sphere(f'{P}_CandleFlame', (1.2, -0.1, 0.97), 0.02, M['fire'], (1, 1, 1.8)))
    ps += shelf(P, (1.45, d / 2 - t - 0.17, 0.95), 1.3, 0.0)
    ps += rug(P, (0.6, -0.2), 2.4, 1.6, M['cloth_c'])
    ps += chest(P, (-w / 2 + t + 0.65, -0.3), 0.0)
    ps += lantern(P, (0.2, 0.3, h + 0.9), 0.9)
    # outside: a woodpile under the eaves and a lantern by the door
    for k in range(9): ps.append(cyl(f'{P}_Wood{k}', (-w / 2 - 0.35, -1.2 + (k % 3) * 0.6, 0.12 + (k // 3) * 0.22), 0.1, 0.55, M['beam'], 8, axis='Y'))
    ps.append(box(f'{P}_LampArm', (-1.3 + DW / 2 + 0.35, -d / 2 - 0.25, 2.25), (0.05, 0.5, 0.05), M['iron'], 0.0))
    ps += lantern(P + 'Out', (-1.3 + DW / 2 + 0.35, -d / 2 - 0.48, 2.25), 0.15)
    leaf, hinge = door_leaf(P, -1.3, DW, 2.05, t, d)
    furn = [(-w / 2 + t + 0.65, d / 2 - t - 1.1, 0.7), (-w / 2 + t + 0.65, d / 2 - t - 0.5, 0.6), (0.8, 0.0, 0.55), (0.2, -0.55, 0.22), (1.4, 0.55, 0.22),
            (w / 2 - t - 0.35, 0.58, 0.25), (w / 2 - t - 0.35, 1.82, 0.25), (-w / 2 + t + 0.65, -0.3, 0.45), (1.45, d / 2 - t - 0.17, 0.3)]
    finish(ps, 'House_Cottage', (w / 2 + 0.3, d / 2 + 0.3),
           {'x0': -w / 2 + t, 'x1': w / 2 - t, 'z0': -(d / 2 - t), 'z1': d / 2 - t, 'floor': 0.1, 'ceil': h + RH - 0.3},
           {'hinge': [round(hinge.x, 3), 0, round(-hinge.y, 3)], 'width': DW, 'name': 'C_Door'}, furn)

# ---------------------------------------------------------------- the adobe house
def adobe():
    P = 'A'; w, d, h, t = 6.6, 5.6, 3.1, 0.45
    DW = 1.1
    ops = [('S', -1.2, DW, 0.0, 2.1), ('S', 1.5, 0.8, 1.15, 1.9), ('E', 0.3, 0.8, 1.15, 1.9), ('N', 0.8, 0.6, 1.4, 1.9), ('W', -0.6, 0.6, 1.3, 1.85)]
    walls.t = t
    ps = walls(P, w, d, h, t, ops, M['adobe'])
    # a stepped parapet round the roof, the roof slab, beams (vigas) through the walls, rain spouts
    ps.append(box(f'{P}_Roof', (0, 0, h + 0.1), (w, d, 0.24), M['adobe'], 0.06))
    for side, L, o in (('S', w, -d / 2), ('N', w, d / 2)):
        ps.append(box(f'{P}_Par{side}', (0, o, h + 0.42), (L + 0.04, 0.3, 0.5), M['adobe'], 0.1))
        for k in range(3): ps.append(box(f'{P}_ParStep{side}{k}', (-w / 2 + 0.8 + k * (w - 1.6) / 2, o, h + 0.78), (0.6, 0.3, 0.26), M['adobe'], 0.08))
    for side, L, o in (('W', d, -w / 2), ('E', d, w / 2)): ps.append(box(f'{P}_Par{side}', (o, 0, h + 0.42), (0.3, L, 0.5), M['adobe'], 0.1))
    for k in range(6):
        x = -w / 2 + 0.7 + k * (w - 1.4) / 5
        ps.append(cyl(f'{P}_Viga{k}', (x, 0, h - 0.2), 0.11, d + 0.8, M['beam'], 8, axis='Y'))
    for k in range(14): ps.append(box(f'{P}_Latilla{k}', (-w / 2 + t + 0.2 + k * (w - 2 * t - 0.4) / 13, 0, h - 0.05), (0.08, d - 2 * t, 0.06), M['straw'], 0.01))
    for x in (-1.6, 1.8): ps.append(box(f'{P}_Spout{x}', (x, -d / 2 - 0.35, h + 0.2), (0.16, 0.7, 0.12), M['wood'], 0.01))
    for (side, c, ow, z0, z1) in ops[1:]: ps += window_trim(P, side, c, ow, z0, z1, w, d, t, M['beam'], side != 'N')
    # door: a heavy frame, an awning on poles, a step
    ps.append(box(f'{P}_DoorHead', (-1.2, -d / 2 - 0.04, 2.2), (DW + 0.4, 0.16, 0.2), M['beam'], 0.015))
    ps.append(box(f'{P}_Awning', (-1.2, -d / 2 - 0.85, 2.55), (2.3, 1.6, 0.05), M['cloth_a'], 0.0))
    for s in (-1, 1): ps.append(cyl(f'{P}_Pole{s}', (-1.2 + s * 1.05, -d / 2 - 1.6, 1.28), 0.05, 2.56, M['beam'], 8))
    ps.append(box(f'{P}_Step', (-1.2, -d / 2 - 0.35, 0.06), (DW + 0.5, 0.6, 0.14), M['stone'], 0.02))
    ps.append(box(f'{P}_Floor', (0, 0, 0.05), (w - 2 * t + 0.02, d - 2 * t + 0.02, 0.1), M['clay'], 0.0))
    # inside: a raised sleeping mat, a low table with cushions, niches in the wall, pots, a rug, a lantern
    ps.append(box(f'{P}_Banco', (-w / 2 + t + 0.5, 0.6, 0.3), (1.0, 2.6, 0.4), M['adobe_in'], 0.08))
    ps += bed(P, (-w / 2 + t + 0.5, 0.6), 0.0, 0.9, 2.2, frame=False)
    for b in ps[-4:]: b.location.z += 0.42
    ps += table(P, (1.1, -0.2), 1.0, 0.8, 0.38)
    for k, (x, y) in enumerate(((0.3, -0.2), (1.9, -0.2), (1.1, 0.55), (1.1, -0.95))): ps.append(box(f'{P}_Cushion{k}', (x, y, 0.16), (0.5, 0.5, 0.12), M['cloth_d' if k % 2 else 'cloth_c'], 0.05))
    for k in range(3): ps.append(box(f'{P}_Niche{k}', (0.6 + k * 0.9, d / 2 - t + 0.08, 1.3), (0.5, 0.18, 0.6), M['soot'], 0.04))
    for k in range(3): ps.append(cyl(f'{P}_NichePot{k}', (0.6 + k * 0.9, d / 2 - t - 0.05, 1.12), 0.12, 0.25, M['clay' if k % 2 else 'crock'], 10, r2=0.08))
    for k, (x, y) in enumerate(((w / 2 - t - 0.35, d / 2 - t - 0.35), (w / 2 - t - 0.8, d / 2 - t - 0.3), (w / 2 - t - 0.35, d / 2 - t - 0.85))):
        ps.append(cyl(f'{P}_Jar{k}', (x, y, 0.4), 0.26, 0.62, M['clay'], 14, r2=0.16))
    ps += rug(P, (1.1, -0.2), 2.6, 2.0, M['cloth_a'])
    ps += lantern(P, (0.6, 0.0, h - 0.1), 0.6)
    # outside: a ladder to the roof, pots on the roof
    for s in (-1, 1): ps.append(box(f'{P}_LadderRail{s}', (2.5 + s * 0.22, -d / 2 - 0.35, 1.95), (0.07, 0.07, 3.95), M['beam'], 0.01))
    for k in range(8): ps.append(box(f'{P}_Rung{k}', (2.5, -d / 2 - 0.35, 0.3 + k * 0.46), (0.44, 0.05, 0.05), M['beam'], 0.01))
    for k, (x, y) in enumerate(((1.8, 1.4), (2.3, 0.8), (-2.2, 1.6))): ps.append(cyl(f'{P}_RoofPot{k}', (x, y, h + 0.5), 0.22, 0.5, M['clay'], 12, r2=0.15))
    leaf, hinge = door_leaf(P, -1.2, DW, 2.1, t, d)
    furn = [(-w / 2 + t + 0.5, 0.6 - 0.7, 0.55), (-w / 2 + t + 0.5, 0.6 + 0.7, 0.55), (1.1, -0.2, 0.5),
            (w / 2 - t - 0.35, d / 2 - t - 0.35, 0.3), (w / 2 - t - 0.8, d / 2 - t - 0.3, 0.3), (w / 2 - t - 0.35, d / 2 - t - 0.85, 0.3), (2.5, -d / 2 - 0.35, 0.3)]
    finish(ps, 'House_Adobe', (w / 2 + 0.1, d / 2 + 0.1),
           {'x0': -w / 2 + t, 'x1': w / 2 - t, 'z0': -(d / 2 - t), 'z1': d / 2 - t, 'floor': 0.1, 'ceil': h - 0.3},
           {'hinge': [round(hinge.x, 3), 0, round(-hinge.y, 3)], 'width': DW, 'name': 'A_Door'}, furn)

# ---------------------------------------------------------------- the tower house
def tower():
    P = 'T'; w, d, h, t = 5.0, 5.0, 3.2, 0.4
    DW = 1.0
    ops = [('S', 0.0, DW, 0.0, 2.2), ('E', 0.0, 0.7, 1.1, 2.1), ('W', 0.6, 0.6, 1.2, 2.0)]
    walls.t = t
    ps = walls(P, w, d, h, t, ops, M['plaster'])
    ps.append(box(f'{P}_Band', (0, 0, h + 0.1), (w + 0.12, d + 0.12, 0.2), M['stone'], 0.04))
    # the upper storey (seen, not entered): solid walls with deep windows, a cornice and a ribbed dome
    ps.append(box(f'{P}_High', (0, 0, h + 1.7), (w - 0.4, d - 0.4, 3.2), M['plaster'], 0.12))
    for (fx, fy) in ((0, -1), (1, 0), (-1, 0), (0, 1)):
        c = V((fx * (w / 2 - 0.2), fy * (d / 2 - 0.2), h + 1.8))
        ps.append(box(f'{P}_HighWin{fx}{fy}', c + V((fx * 0.02, fy * 0.02, 0)), (0.7 if fy else 0.08, 0.08 if fy else 0.7, 1.0), M['dark'], 0))
        ps.append(cyl(f'{P}_HighArch{fx}{fy}', c + V((fx * 0.03, fy * 0.03, 0.5)), 0.35, 0.1, M['dark'], 12, axis='Y' if fy else 'X'))
        ps.append(box(f'{P}_HighSill{fx}{fy}', c + V((fx * 0.1, fy * 0.1, -0.55)), (0.9 if fy else 0.2, 0.2 if fy else 0.9, 0.08), M['stone'], 0.01))
    ps.append(box(f'{P}_Cornice', (0, 0, h + 3.35), (w - 0.1, d - 0.1, 0.2), M['stone'], 0.04))
    ps.append(dome(f'{P}_Dome', (0, 0, h + 3.4), 1.9, M['dome'], 0.95))
    for k in range(8):
        a = k / 8 * TAU
        ps.append(tube(f'{P}_Rib{k}', [V((1.92 * math.cos(a) * math.cos(b), 1.92 * math.sin(a) * math.cos(b), h + 3.4 + 1.8 * math.sin(b))) for b in [q / 8 * math.pi / 2 for q in range(9)]], 0.05, M['stone'], 5))
    ps.append(cyl(f'{P}_Finial', (0, 0, h + 5.4), 0.06, 0.6, M['brass'], 8)); ps.append(sphere(f'{P}_FinialBall', (0, 0, h + 5.75), 0.12, M['brass']))
    for (side, c, ow, z0, z1) in ops[1:]: ps += window_trim(P, side, c, ow, z0, z1, w, d, t, M['stone'], False)
    ps.append(box(f'{P}_DoorArch', (0, -d / 2 - 0.05, 2.32), (DW + 0.5, 0.14, 0.3), M['stone'], 0.04))
    ps.append(box(f'{P}_Step', (0, -d / 2 - 0.35, 0.06), (DW + 0.6, 0.6, 0.14), M['stone'], 0.02))
    ps.append(box(f'{P}_Floor', (0, 0, 0.05), (w - 2 * t + 0.02, d - 2 * t + 0.02, 0.1), M['floor'], 0.0, uv=0.4))
    ps.append(box(f'{P}_Ceiling', (0, 0, h - 0.05), (w - 2 * t, d - 2 * t, 0.1), M['wood'], 0.0))
    for k in range(4): ps.append(box(f'{P}_CeilBeam{k}', (-1.4 + k * 0.95, 0, h - 0.16), (0.14, d - 2 * t, 0.14), M['beam'], 0.01))
    # inside: sacks and barrels, a table, a ladder up through a trapdoor
    for k, (x, y) in enumerate(((-1.4, 1.4), (-0.9, 1.5), (-1.45, 0.85))): ps.append(sphere(f'{P}_Sack{k}', (x, y, 0.4), 0.3, M['straw'], (1, 1, 1.3)))
    for k, (x, y) in enumerate(((1.4, 1.4), (1.4, 0.75))): ps.append(cyl(f'{P}_Barrel{k}', (x, y, 0.5), 0.3, 0.8, M['wood'], 12, r2=0.27))
    ps += table(P, (0.3, -0.6), 1.0, 0.6) + stool(P, (-0.4, -0.6))
    for s in (-1, 1): ps.append(box(f'{P}_LadderRail{s}', (1.5 + s * 0.22, -0.9, 1.6), (0.06, 0.06, 3.1), M['beam'], 0.01, rot=0))
    for k in range(7): ps.append(box(f'{P}_LadderRung{k}', (1.5, -0.9, 0.3 + k * 0.42), (0.44, 0.05, 0.05), M['beam'], 0.01))
    ps.append(box(f'{P}_Trap', (1.5, -0.9, h - 0.04), (0.7, 0.7, 0.12), M['soot'], 0.0))
    ps += lantern(P, (0.0, 0.4, h - 0.1), 0.5)
    # the outside stair up the west side to the roof terrace door (closed)
    for k in range(12):
        z = 0.15 + k * 0.27
        ps.append(box(f'{P}_Stair{k}', (-w / 2 - 0.55, -d / 2 + 0.4 + k * 0.3, z), (1.0, 0.32, 0.1), M['stone'], 0.02))
        ps.append(box(f'{P}_StairFill{k}', (-w / 2 - 0.55, -d / 2 + 0.4 + k * 0.3, z / 2), (1.0, 0.3, z), M['plaster'], 0.0))
    leaf, hinge = door_leaf(P, 0.0, DW, 2.2, t, d)
    furn = [(-1.3, 1.25, 0.6), (1.4, 1.1, 0.65), (0.3, -0.6, 0.45), (-0.4, -0.6, 0.22), (1.5, -0.9, 0.3)]
    finish(ps, 'House_Tower', (w / 2 + 1.1, d / 2 + 0.2),
           {'x0': -w / 2 + t, 'x1': w / 2 - t, 'z0': -(d / 2 - t), 'z1': d / 2 - t, 'floor': 0.1, 'ceil': h - 0.25},
           {'hinge': [round(hinge.x, 3), 0, round(-hinge.y, 3)], 'width': DW, 'name': 'T_Door'}, furn,
           {'block': [[-w / 2 - 1.05, -(d / 2 - 0.25), -w / 2 - 0.05, -(-d / 2 + 0.2)]]})

# ---------------------------------------------------------------- a market stall
def stall():
    ps = []
    for x in (-1.4, 1.4):
        for y in (-0.9, 0.9): ps.append(cyl(f'S_Post_{x}_{y}', (x, y, 1.3 + (0.2 if y > 0 else 0)), 0.07, 2.6 + (0.4 if y > 0 else 0), M['beam'], 8))
    ps.append(box('S_Counter', (0, -0.6, 0.5), (3.0, 0.7, 1.0), M['wood'], 0.02))
    ps.append(box('S_CounterTop', (0, -0.6, 1.03), (3.1, 0.8, 0.06), M['beam'], 0.01))
    for k in range(6):
        bm = bmesh.new(); x0, x1 = -1.6 + k * 0.533, -1.6 + (k + 1) * 0.533
        vs = [bm.verts.new(V(p)) for p in ((x0, -1.25, 2.5), (x1, -1.25, 2.5), (x1, 1.0, 2.95), (x0, 1.0, 2.95))]
        bm.faces.new(vs); ps.append(new_obj(f'S_Canopy_{k}', bm, M['cloth_a'] if k % 2 else M['cloth_b']))
        ps.append(box(f'S_Valance{k}', ((x0 + x1) / 2, -1.27, 2.4), (0.53, 0.02, 0.22), M['cloth_b'] if k % 2 else M['cloth_a'], 0.0))
    for k in range(4): ps.append(cyl(f'S_Jar_{k}', (-1.1 + k * 0.7, -0.6, 1.25), 0.15, 0.36, M['clay'], 10, r2=0.1))
    for k in range(5): ps.append(sphere(f'S_Fruit{k}', (-0.4 + k * 0.18, -0.75, 1.12), 0.08, M['cloth_d'] if k % 2 else M['flower']))
    for k in range(3): ps.append(cyl(f'S_Bolt{k}', (1.0, 0.3 + k * 0.25, 0.25 + k * 0.0), 0.12, 0.9, M[['cloth_a', 'cloth_c', 'cloth_d'][k]], 10, axis='X'))
    FOOT['Stall'] = {'half': [1.6, 1.3], 'segs': [[-1.5, 0.95, 1.5, 0.95]], 'furn': [[0, 0.6, 0.0]], 'boxes': [[-1.55, 0.25, 1.55, 0.95]]}
    join(ps, 'Stall')

# ---------------------------------------------------------------- the well
def well():
    ps = [cyl('W_Ring', (0, 0, 0.45), 1.0, 1.4, M['stone'], 20), cyl('W_Water', (0, 0, 1.0), 0.82, 0.05, M['dark'], 20),
          cyl('W_Lip', (0, 0, 1.17), 1.08, 0.08, M['stone'], 20)]
    for s in (-1, 1): ps.append(box(f'W_Post{s}', (s * 0.9, 0, 1.9), (0.14, 0.14, 1.6), M['beam'], 0.01))
    ps.append(cyl('W_Axle', (0, 0, 2.3), 0.07, 2.0, M['beam'], 8, axis='X'))
    ps.append(cyl('W_Crank', (1.1, 0, 2.3), 0.03, 0.25, M['iron'], 6, axis='X'))
    for sy in (-1, 1):
        bm = bmesh.new(); vs = [bm.verts.new(V(p)) for p in ((-1.2, 0, 3.05), (1.2, 0, 3.05), (1.2, sy * 0.9, 2.55), (-1.2, sy * 0.9, 2.55))]
        bm.faces.new(vs if sy > 0 else list(reversed(vs))); ps.append(new_obj(f'W_Roof{sy}', bm, M['tiles']))
    ps.append(cyl('W_Bucket', (0.15, 0, 1.55), 0.16, 0.3, M['wood'], 10, r2=0.13))
    ps.append(cyl('W_Rope', (0.15, 0, 1.95), 0.012, 0.7, M['beam'], 6))
    FOOT['Well'] = {'half': [1.1, 1.1], 'segs': [], 'furn': [[0, 0, 1.1]]}
    join(ps, 'Well')

for f in (cottage, adobe, tower, stall, well): f()
print('HOUSES', [o.name for o in COLL.objects], 'faces', sum(len(o.data.polygons) for o in COLL.objects))
if 'render' in ARGS:
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'CYCLES'):
        try: scene.render.engine = eng; break
        except TypeError: continue
    scene.render.resolution_x, scene.render.resolution_y = 1600, 800
    wd = bpy.data.worlds.new('W'); scene.world = wd; wd.use_nodes = True
    next(n for n in wd.node_tree.nodes if n.type == 'BACKGROUND').inputs['Color'].default_value = (0.7, 0.8, 0.9, 1)
    ld = bpy.data.lights.new('Sun', 'SUN'); ld.energy = 4.0
    so = bpy.data.objects.new('Sun', ld); scene.collection.objects.link(so); so.rotation_euler = (math.radians(50), 0, math.radians(30))
    xs = {'House_Adobe': -14, 'House_Tower': -5, 'House_Cottage': 4.5, 'Stall': 12, 'Well': 16.5}
    for n, x in xs.items():
        bpy.data.objects[n].location = (x, 0, 0)
        dn = {'House_Cottage': 'C_Door', 'House_Adobe': 'A_Door', 'House_Tower': 'T_Door'}.get(n, '')
        if dn in bpy.data.objects: bpy.data.objects[dn].location.x += x; bpy.data.objects[dn].rotation_euler.z = -1.2
    gm = bpy.data.meshes.new('G'); bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=40); bm.to_mesh(gm)
    g = bpy.data.objects.new('Ground', gm); scene.collection.objects.link(g); gm.materials.append(paint.plain('Ground', '#c9a46e'))
    cd = bpy.data.cameras.new('C'); cd.lens = 30; cam = bpy.data.objects.new('C', cd); scene.collection.objects.link(cam); scene.camera = cam
    cam.location = V((0, -26, 9)); cam.rotation_euler = (V((0, 0, 2.5)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(PREV, 'houses.png'); bpy.ops.render.render(write_still=True)
    # inside the cottage, from the doorway
    cam.location = V((4.5 - 1.3, -2.0, 1.6)); cam.rotation_euler = (V((4.5 + 1.0, 1.0, 1.0)) - cam.location).to_track_quat('-Z', 'Y').to_euler(); cd.lens = 18
    pl = bpy.data.lights.new('Lamp', 'POINT'); pl.energy = 300; plo = bpy.data.objects.new('Lamp', pl); scene.collection.objects.link(plo); plo.location = (4.7, 0.3, 2.2)
    scene.render.filepath = os.path.join(PREV, 'houses_inside.png'); bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(plo)
    for n, x in xs.items():
        bpy.data.objects[n].location = (0, 0, 0)
        dn = {'House_Cottage': 'C_Door', 'House_Adobe': 'A_Door', 'House_Tower': 'T_Door'}.get(n, '')
        if dn in bpy.data.objects: bpy.data.objects[dn].location.x -= x; bpy.data.objects[dn].rotation_euler.z = 0
    bpy.data.objects.remove(g)
if 'export' in ARGS:
    bpy.ops.object.select_all(action='DESELECT')
    for o in COLL.objects: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
                              export_animations=False, export_lights=False, export_cameras=False, export_image_format='AUTO')
    with open(OUT.replace('.glb', '.json'), 'w') as f: json.dump(FOOT, f)
    print('EXPORTED', OUT, round(os.path.getsize(OUT) / 1e6, 2), 'MB')
