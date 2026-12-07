"""
Fairway - the town: German half-timbered houses (think the walled towns of Attack on Titan), built from code in
the game's painted style (textures from blender/paint.py), and the interiors you enter them into.

Exteriors (origin: ground, centre of the footprint; the door faces -Y):
  Town_House     narrow, gable to the street: a stone ground floor with an arched door and window, two jettied
                 half-timbered storeys, a steep tiled roof with dormers, carved bargeboards, a chimney, a hanging
                 sign, a wall lantern, flower boxes
  Town_Tavern    wide, eaves to the street: three round arches below (door and two shop windows), two
                 half-timbered storeys, a cross-gable rising out of the roof, dormers, two chimneys, a sign
  Town_Turret    a corner house with a round turret corbelled out from the first floor, a conical roof and
                 a weathervane
  Town_Well, Town_Fountain   a covered well, and a fountain for the square
The windows are fogged glass (the game makes them milky and lights them at dusk): what is inside is not
modelled out here. Doors lead into separate interiors (a fade to black):
  Int_Home       a family room: hearth with a fire and a pot on a chain, long table and benches, a dresser
                 with plates, shelves, stairs to the floor above, barrels, herbs drying from the beams
  Int_Tavern     a tavern: a bar with taps on a barrel rack, shelves of bottles and mugs, tables and stools,
                 a fireplace, a wagon-wheel chandelier, beams and posts
public/models/town.json: footprints, door spots, which interior each house opens into, and per interior its
size, furniture (for collisions), where you appear, the exit, and its lamps (three.js frame: x, y, z = -Blender y).
Run: /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/town.py -- export render
"""
import bpy, bmesh, math, os, sys, json, random
from mathutils import Vector as V, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import paint

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['export', 'render']
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'models', 'town.glb')
# generated furniture (models/gen, from Triverse): where one exists the built pieces are left out and a slot
# [name, x, y, yaw, 'h'|'len', size] (room-local, Blender axes) is written to town.json for the game to place it
_GP = os.path.join(ROOT, 'public', 'models', 'gen', 'gen.json')
GEN = set(json.load(open(_GP)).keys()) if os.path.exists(_GP) else set()
TEX = os.path.join(ROOT, 'blender', 'out', 'tex_town')
PREV = os.path.join(ROOT, 'blender', 'preview')
TAU = math.tau
random.seed(8)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
COLL = bpy.data.collections.new('Town'); scene.collection.children.link(COLL)

T = lambda name, arr: paint.save(name, arr, TEX)
M = {
    'pl_cream': paint.textured('Plaster Cream', T('pl_cream', paint.plaster(512, '#efe5cf', 31, 0.05)), 0.95),
    'pl_ochre': paint.textured('Plaster Ochre', T('pl_ochre', paint.plaster(512, '#e3c48d', 32, 0.05)), 0.95),
    'pl_sage': paint.textured('Plaster Sage', T('pl_sage', paint.plaster(512, '#cdd3b6', 33, 0.05)), 0.95),
    'pl_rose': paint.textured('Plaster Rose', T('pl_rose', paint.plaster(512, '#e7c9b5', 34, 0.05)), 0.95),
    'stone': paint.textured('Town Stone', T('t_stone', paint.stones(512, '#a39886', '#d8cfbd', 35, rows=7)), 0.9),
    'ashlar': paint.textured('Town Ashlar', T('t_ashlar', paint.stones(512, '#bcb19c', '#ddd4c2', 36, rows=4)), 0.9),
    'tiles': paint.textured('Town Tiles', T('t_tiles', paint.tiles(512, '#9c3f2a', 37, rows=12)), 0.8),
    'tiles2': paint.textured('Town Tiles Brown', T('t_tiles2', paint.tiles(512, '#7a4a32', 41, rows=12)), 0.8),
    'slate': paint.textured('Town Slate', T('t_slate', paint.tiles(512, '#4f5966', 42, rows=14)), 0.7),
    'pl_white': paint.textured('Plaster White', T('pl_white', paint.plaster(512, '#f3eee2', 43, 0.05)), 0.95),
    'flags': paint.textured('Town Flagstones', T('t_flags', paint.stones(512, '#b3a895', '#7d7466', 44, rows=5)), 0.9),
    'wall': paint.textured('Town Wall Stone', T('t_wall', paint.stones(512, '#a89c88', '#cfc5b2', 45, rows=9)), 0.92),
    'cobble': paint.textured('Town Cobbles', T('t_cobble', paint.cobbles(512, '#8f8676', '#4a443a', 38)), 0.9),
    'floor': paint.textured('Town Floor', T('t_floor', paint.planks(512, 7, '#8a5c36', 0.09, '#3e2615', 39, butts=2)), 0.8),
    'door': paint.textured('Town Door', T('t_door', paint.planks(256, 5, '#5c3a20', 0.08, '#2a170a', 40, vertical=True, butts=0)), 0.8),
    'timber': paint.plain('Timber Dark', '#3c2618', 0.8), 'timber_lt': paint.plain('Timber', '#6b4428', 0.8),
    'iron': paint.plain('Town Iron', '#2f3034', 0.55, 0.35), 'brass': paint.plain('Town Brass', paint.PAL['brass'], 0.35, 0.6),
    'glass': paint.plain('Town Window Fog', '#dfe7e4', 0.35), 'glass_in': paint.plain('Town Window Day', '#e8eef0', 0.35),
    'sh_green': paint.plain('Shutter Green', '#4a6a48', 0.8), 'sh_red': paint.plain('Shutter Red', '#7c3426', 0.8),
    'sh_blue': paint.plain('Shutter Blue', '#3e5a74', 0.8),
    'flower': paint.plain('Town Flower', '#d1462f', 0.8), 'flower2': paint.plain('Town Flower Yellow', '#e3b23c', 0.8), 'leaf': paint.plain('Town Leaf', '#3c6a2e', 0.9),
    'cloth': paint.plain('Town Cloth', '#a8402f', 0.95), 'cloth2': paint.plain('Town Cloth Cream', '#e6d6b4', 0.95),
    'cloth3': paint.plain('Town Cloth Green', '#4f7a4a', 0.95), 'banner': paint.plain('Town Banner', '#7d2a22', 0.9),
    'dial': paint.plain('Town Clock Face', '#efe6cf', 0.6), 'gold': paint.plain('Town Gilt', '#d2a54a', 0.3, 0.8),
    'fruit': paint.plain('Town Fruit', '#d86a2a', 0.7), 'apple': paint.plain('Town Apple', '#b8322a', 0.6), 'veg': paint.plain('Town Greens', '#6f9a3c', 0.9),
    'clay': paint.plain('Town Clay', '#a0603a', 0.85), 'crock': paint.plain('Town Crock', '#dcd2bc', 0.5),
    'soot': paint.plain('Town Soot', '#221c18', 0.95), 'dark': paint.plain('Town Dark', '#16110d', 0.9),
    'straw': paint.plain('Town Straw', '#cfae5c', 0.95), 'bottle': paint.plain('Town Bottle', '#3d5a3a', 0.2),
    'fire': paint.plain('Town Fire', '#ffb25a', 0.5), 'water': paint.plain('Town Water', '#3d6a78', 0.1),
    'lampglass': paint.plain('Town Lamp Glass', '#f3c37a', 0.2), 'herb': paint.plain('Town Herbs', '#6b7a3a', 0.9),
}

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
def box(name, c, size, m, bevel=0.015, rot=0.0, uv=0.5):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = V((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    # (small parts stay plain boxes: cheaper)
    if bevel > 0 and min(size) > 0.35 and max(size) > 1.0: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.45), segments=1, affect='EDGES')
    if rot: bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(rot, 3, 'Z'))
    for v in bm.verts: v.co += V(c)
    return new_obj(name, bm, m, uv)
def beam(name, p0, p1, w, depth, out, m):
    """a squared timber from p0 to p1, its depth along 'out' (the wall's outward normal)"""
    p0, p1, out = V(p0), V(p1), V(out).normalized()
    d = (p1 - p0); L = d.length; d.normalize()
    s = out.cross(d).normalized()
    bm = bmesh.new(); vs = []
    for a in (0, L):
        for b in (-w / 2, w / 2):
            for c in (0, depth): vs.append(bm.verts.new(p0 + d * a + s * b + out * c))
    for f in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)): bm.faces.new([vs[i] for i in f])
    return new_obj(name, bm, m)
def cyl(name, c, r, h, m, segs=14, r2=None, axis='Z', smooth=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=h)
    if axis == 'X': bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'))
    if axis == 'Y': bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'))
    for v in bm.verts: v.co += V(c)
    ob = new_obj(name, bm, m)
    for p in ob.data.polygons: p.use_smooth = smooth
    return ob
def sphere(name, c, r, m, scale=(1, 1, 1), segs=7, rings=5):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=r)
    for v in bm.verts: v.co = V((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2])) + V(c)
    ob = new_obj(name, bm, m)
    for p in ob.data.polygons: p.use_smooth = True
    return ob
def tube(name, pts, r, m, sides=6):
    bm = bmesh.new(); rings = []
    pts = [V(p) for p in pts]
    for i, c in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        a = t.orthogonal().normalized(); b = t.cross(a)
        rings.append([bm.verts.new(c + (a * math.cos(q / sides * TAU) + b * math.sin(q / sides * TAU)) * r) for q in range(sides)])
    for i in range(len(rings) - 1):
        for q in range(sides): bm.faces.new((rings[i][q], rings[i][(q + 1) % sides], rings[i + 1][(q + 1) % sides], rings[i + 1][q]))
    return new_obj(name, bm, m)
def poly(name, pts, m, thick=0.0, out=None):
    """a flat polygon (optionally given a thickness along 'out')"""
    bm = bmesh.new(); f = [bm.verts.new(V(p)) for p in pts]
    if thick and out is not None:
        b = [bm.verts.new(V(p) - V(out) * thick) for p in pts]
        bm.faces.new(f); bm.faces.new(list(reversed(b)))
        n = len(pts)
        for i in range(n): bm.faces.new((f[i], b[i], b[(i + 1) % n], f[(i + 1) % n]))
    else: bm.faces.new(f)
    return new_obj(name, bm, m)
def join(objs, name):
    objs = [o for o in objs if o is not None]
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = name; return ob

# a wall face: origin o (left end at the bottom), 'along' to the right, 'out' outward
class Face:
    def __init__(self, o, along, out): self.o, self.a, self.n = V(o), V(along).normalized(), V(out).normalized()
    def p(self, a, z, d=0.0): return self.o + self.a * a + V((0, 0, z)) + self.n * d

def window(P, F, a, z, w, h, sh_mat, boxes=False, arch=False, frame=None, mull=True, glass=None):
    """small-paned fogged window at (a: centre along, z: bottom) on face F: timber frame, glazing bars, shutters"""
    fr = frame or M['timber']; ps = []
    c = F.p(a, z + h / 2, 0.0)
    gl = box(f'{P}_Glass_{a:.2f}_{z:.2f}', c + F.n * 0.01, (abs(F.a.x) * w + abs(F.n.x) * 0.02, abs(F.a.y) * w + abs(F.n.y) * 0.02, h), glass or M['glass'], 0)
    ps.append(gl)
    for (p0, p1) in ((F.p(a - w / 2, z, 0), F.p(a + w / 2, z, 0)), (F.p(a - w / 2, z + h, 0), F.p(a + w / 2, z + h, 0)),
                     (F.p(a - w / 2, z, 0), F.p(a - w / 2, z + h, 0)), (F.p(a + w / 2, z, 0), F.p(a + w / 2, z + h, 0))):
        ps.append(beam(f'{P}_WF_{a:.2f}_{z:.2f}_{len(ps)}', p0, p1, 0.09, 0.07, F.n, fr))
    if mull:
        ps.append(beam(f'{P}_WM1_{a:.2f}_{z:.2f}', F.p(a, z, 0), F.p(a, z + h, 0), 0.04, 0.04, F.n, fr))
        for k in (1, 2):
            zz = z + h * k / 3
            ps.append(beam(f'{P}_WM2_{a:.2f}_{z:.2f}_{k}', F.p(a - w / 2, zz, 0), F.p(a + w / 2, zz, 0), 0.035, 0.035, F.n, fr))
    if arch:
        # a round head over the window: stones fanned round it
        for k in range(7):
            t0, t1 = math.pi * k / 7, math.pi * (k + 1) / 7
            r0, r1 = w / 2, w / 2 + 0.22
            q = [F.p(a + math.cos(t) * r, z + h + math.sin(t) * r, 0.02) for (t, r) in ((t0, r0), (t1, r0), (t1, r1), (t0, r1))]
            ps.append(poly(f'{P}_WArch_{a:.2f}_{z:.2f}_{k}', q, M['ashlar'], 0.08, -F.n))
        hb = [F.p(a + math.cos(math.pi * k / 10) * w / 2, z + h + math.sin(math.pi * k / 10) * w / 2, 0.01) for k in range(11)]
        ps.append(poly(f'{P}_WArchGlass_{a:.2f}_{z:.2f}', hb, M['glass']))
    if sh_mat is not None:
        for s in (-1, 1):
            ps.append(box(f'{P}_Sh{s}_{a:.2f}_{z:.2f}', F.p(a + s * (w / 2 + w / 4 + 0.06), z + h / 2, 0.06),
                          (abs(F.a.x) * w / 2 + abs(F.n.x) * 0.04, abs(F.a.y) * w / 2 + abs(F.n.y) * 0.04, h), sh_mat, 0.01))
            for zz in (z + h * 0.25, z + h * 0.75):   # z-battens on the shutter
                ps.append(beam(f'{P}_ShB{s}_{a:.2f}_{z:.2f}_{zz:.2f}', F.p(a + s * (w / 2 + 0.1), zz, 0.085), F.p(a + s * (w + 0.02), zz, 0.085), 0.05, 0.02, F.n, M['timber']))
    if boxes:
        ps.append(box(f'{P}_FBox_{a:.2f}_{z:.2f}', F.p(a, z - 0.12, 0.17), (abs(F.a.x) * (w + 0.1) + abs(F.n.x) * 0.24, abs(F.a.y) * (w + 0.1) + abs(F.n.y) * 0.24, 0.22), M['timber_lt'], 0.01))
        for k in range(4):
            ps.append(sphere(f'{P}_Fl_{a:.2f}_{z:.2f}_{k}', F.p(a - w / 2 + 0.14 + k * (w - 0.28) / 3, z + 0.02, 0.2), 0.1, [M['flower'], M['leaf'], M['flower2']][k % 3], segs=5, rings=4))
        for k in range(2): ps.append(sphere(f'{P}_Ivy_{a:.2f}_{z:.2f}_{k}', F.p(a - w / 2 + 0.2 + k * (w - 0.4), z - 0.24, 0.28), 0.08, M['leaf'], (1, 1, 1.6), 5, 4))
    return ps

def fachwerk(P, F, L, z0, H, wins, sh_mat, plaster, depth=0.2, boxes=False, braces=True):
    """a half-timbered wall on face F, L long and H high from z0: plaster infill, sill and head beams, posts,
    a breast rail, St Andrew's crosses under the rail where there is no window, K braces at the ends, and the
    windows [(a, width, z_from_floor, height)]."""
    ps = []
    c = F.p(L / 2, z0 + H / 2, -depth / 2)
    ps.append(box(f'{P}_Inf_{F.o.x:.1f}_{F.o.y:.1f}_{z0:.1f}', c, (abs(F.a.x) * L + abs(F.n.x) * depth, abs(F.a.y) * L + abs(F.n.y) * depth, H), plaster, 0.01))
    bw = 0.17
    ps.append(beam(f'{P}_Sill_{F.o.x:.1f}_{z0:.1f}', F.p(0, z0 + bw / 2, 0), F.p(L, z0 + bw / 2, 0), bw, 0.06, F.n, M['timber']))
    ps.append(beam(f'{P}_Head_{F.o.x:.1f}_{z0:.1f}', F.p(0, z0 + H - bw / 2, 0), F.p(L, z0 + H - bw / 2, 0), bw, 0.06, F.n, M['timber']))
    rail = z0 + 0.95
    # posts: at the ends, either side of each window, and in between where bays are wide
    xs = {0.0, L}
    for (a, w, zw, hw) in wins: xs |= {a - w / 2 - 0.1, a + w / 2 + 0.1}
    xs = sorted(xs)
    extra = []
    for i in range(len(xs) - 1):
        span = xs[i + 1] - xs[i]
        if span > 1.6:
            n = int(span // 1.2)
            extra += [xs[i] + span * k / (n + 1) for k in range(1, n + 1)]
    xs = sorted(set(xs + extra))
    for x in xs: ps.append(beam(f'{P}_Post_{F.o.x:.1f}_{z0:.1f}_{x:.2f}', F.p(x, z0, 0), F.p(x, z0 + H, 0), 0.16, 0.06, F.n, M['timber']))
    inwin = lambda a0, a1: any(not (a1 <= a - w / 2 - 0.05 or a0 >= a + w / 2 + 0.05) for (a, w, zw, hw) in wins)
    for i in range(len(xs) - 1):
        a0, a1 = xs[i], xs[i + 1]
        if a1 - a0 < 0.3: continue
        if not inwin(a0, a1):
            ps.append(beam(f'{P}_Rail_{F.o.x:.1f}_{z0:.1f}_{a0:.2f}', F.p(a0, rail, 0), F.p(a1, rail, 0), 0.13, 0.05, F.n, M['timber']))
            if braces:
                # St Andrew's cross below the rail, a brace above
                ps.append(beam(f'{P}_X1_{F.o.x:.1f}_{z0:.1f}_{a0:.2f}', F.p(a0 + 0.06, z0 + 0.18, 0), F.p(a1 - 0.06, rail - 0.07, 0), 0.11, 0.05, F.n, M['timber']))
                ps.append(beam(f'{P}_X2_{F.o.x:.1f}_{z0:.1f}_{a0:.2f}', F.p(a1 - 0.06, z0 + 0.18, 0), F.p(a0 + 0.06, rail - 0.07, 0), 0.11, 0.05, F.n, M['timber']))
                if i == 0 or i == len(xs) - 2:
                    up = (a0 + 0.06, rail + 0.07, a1 - 0.06, z0 + H - 0.18) if i == 0 else (a1 - 0.06, rail + 0.07, a0 + 0.06, z0 + H - 0.18)
                    ps.append(beam(f'{P}_K_{F.o.x:.1f}_{z0:.1f}_{a0:.2f}', F.p(up[0], up[1], 0), F.p(up[2], up[3], 0), 0.11, 0.05, F.n, M['timber']))
        else:
            ps.append(beam(f'{P}_RailW_{F.o.x:.1f}_{z0:.1f}_{a0:.2f}', F.p(a0, rail - 0.02, 0), F.p(a1, rail - 0.02, 0), 0.1, 0.05, F.n, M['timber']))
    for (a, w, zw, hw) in wins: ps += window(f'{P}_{F.o.x:.1f}_{z0:.1f}', F, a, z0 + zw, w, hw, sh_mat, boxes)
    return ps

def arch(P, F, a, z, w, h, door=False, glass=False, depth=0.14, leaf=None):
    """a round-headed opening on face F at a (centre), sill z, width w, straight jambs of height h, then the arch:
    fanned voussoirs with a keystone; a studded door or fogged glass inside it"""
    ps = []
    r0, r1 = w / 2, w / 2 + 0.3
    for k in range(9):
        t0, t1 = math.pi * k / 9, math.pi * (k + 1) / 9
        q = [F.p(a + math.cos(t) * r, z + h + math.sin(t) * r, 0.0) for (t, r) in ((t0, r0), (t1, r0), (t1, r1 + (0.1 if k == 4 else 0)), (t0, r1 + (0.1 if k == 4 else 0)))]
        ps.append(poly(f'{P}_Vous_{a:.2f}_{k}', q, M['ashlar'], depth, -F.n))
    for s in (-1, 1):
        for k in range(int(h / 0.45) + 1):
            hh = min(0.45, h - k * 0.45)
            if hh <= 0.02: continue
            wj = 0.3 if k % 2 else 0.22
            ps.append(box(f'{P}_Jamb_{a:.2f}_{s}_{k}', F.p(a + s * (w / 2 + wj / 2), z + k * 0.45 + hh / 2, depth / 2 - 0.02),
                          (abs(F.a.x) * wj + abs(F.n.x) * depth, abs(F.a.y) * wj + abs(F.n.y) * depth, hh - 0.02), M['ashlar'], 0.02))
    inner = [F.p(a + math.cos(math.pi * k / 16) * w / 2, z + h + math.sin(math.pi * k / 16) * w / 2, 0.012) for k in range(17)]
    pts = [F.p(a + w / 2, z, 0.012)] + inner + [F.p(a - w / 2, z, 0.012)]
    # a dark reveal round the fill, so the opening reads as cut into the wall (not round a real doorway)
    if not (door and leaf is not None): ps.append(poly(f'{P}_Reveal_{a:.2f}', [F.p(a + w / 2 + 0.06, z, 0.008)] + [F.p(a + math.cos(math.pi * k / 16) * (w / 2 + 0.06), z + h + math.sin(math.pi * k / 16) * (w / 2 + 0.06), 0.008) for k in range(17)] + [F.p(a - w / 2 - 0.06, z, 0.008)], M['dark']))
    if door:
        L = leaf if leaf is not None else ps
        dd = -0.15 if leaf is not None else 0.012          # a real door stands back in its opening
        lp = [F.p(a + w / 2 - 0.01, z, dd)] + [F.p(a + math.cos(math.pi * k / 16) * (w / 2 - 0.01), z + h + math.sin(math.pi * k / 16) * (w / 2 - 0.01), dd) for k in range(17)] + [F.p(a - w / 2 + 0.01, z, dd)]
        L.append(poly(f'{P}_DoorLeaf_{a:.2f}', lp, M['door'], 0.07, F.n))
        for k in range(3):   # strap hinges and studs
            zz = z + 0.35 + k * (h - 0.2) / 2.4
            L.append(beam(f'{P}_DoorStrap_{a:.2f}_{k}', F.p(a - w / 2 + 0.05, zz, dd + 0.01), F.p(a + w * 0.3, zz, dd + 0.01), 0.06, 0.02, F.n, M['iron']))
        for k in range(10): L.append(sphere(f'{P}_Stud_{a:.2f}_{k}', F.p(a - w / 2 + 0.15 + (k % 5) * (w - 0.3) / 4, z + 0.6 + (k // 5) * 0.9, dd + 0.02), 0.022, M['iron'], segs=4, rings=3))
        L.append(beam(f'{P}_DoorMid_{a:.2f}', F.p(a, z, dd), F.p(a, z + h + w / 2 - 0.05, dd), 0.04, 0.02, F.n, M['timber']))
        L.append(tube(f'{P}_DoorRing_{a:.2f}', [F.p(a + w * 0.28 + 0.06 * math.cos(t), z + 1.05 + 0.06 * math.sin(t), dd + 0.04) for t in [q / 10 * TAU for q in range(11)]], 0.012, M['iron']))
        ps.append(box(f'{P}_Step_{a:.2f}', F.p(a, z - 0.04, 0.35), (abs(F.a.x) * (w + 0.6) + abs(F.n.x) * 0.7, abs(F.a.y) * (w + 0.6) + abs(F.n.y) * 0.7, 0.14), M['ashlar'], 0.02))
    elif glass:
        ps.append(poly(f'{P}_ArchGlass_{a:.2f}', pts, M['glass']))
        for k in range(1, 4): ps.append(beam(f'{P}_ArchBar_{a:.2f}_{k}', F.p(a - w / 2, z + h * k / 4, 0.012), F.p(a + w / 2, z + h * k / 4, 0.012), 0.04, 0.03, F.n, M['timber']))
        ps.append(beam(f'{P}_ArchBarV_{a:.2f}', F.p(a, z, 0.012), F.p(a, z + h + w / 2, 0.012), 0.04, 0.03, F.n, M['timber']))
        ps.append(box(f'{P}_ArchSill_{a:.2f}', F.p(a, z - 0.05, 0.08), (abs(F.a.x) * (w + 0.3) + abs(F.n.x) * 0.25, abs(F.a.y) * (w + 0.3) + abs(F.n.y) * 0.25, 0.1), M['ashlar'], 0.02))
    return ps

def roof_gable(P, x0, x1, y0, y1, zb, pitch_h, over, ridge_axis='Y', mat=None):
    """a pitched roof over the rectangle, slopes with thickness, eaves 'over' past the walls; ridge along
    ridge_axis. Returns parts and the ridge height."""
    m = mat or M['tiles']; ps = []
    if ridge_axis == 'Y':
        cx = (x0 + x1) / 2; ztop = zb + pitch_h
        for s in (-1, 1):
            xe = (x0 - over) if s < 0 else (x1 + over)
            ze = zb - over * pitch_h / ((x1 - x0) / 2)
            A = [V((xe, y0 - over, ze)), V((xe, y1 + over, ze)), V((cx, y1 + over, ztop)), V((cx, y0 - over, ztop))]
            if s > 0: A = [A[1], A[0], A[3], A[2]]
            ob = poly(f'{P}_RoofS{s}', [p + V((0, 0, 0.16)) for p in A], m, 0.16, V((0, 0, 1)))
            me = ob.data; uvl = me.uv_layers[0]
            for pg in me.polygons:
                for li in pg.loop_indices:
                    co = me.vertices[me.loops[li].vertex_index].co; uvl.data[li].uv = (co.y * 0.55, (abs(co.x - cx) * 1.15 + (ztop - co.z)) * 0.5)
            ps.append(ob)
        ps.append(cyl(f'{P}_Ridge', (cx, (y0 + y1) / 2, ztop + 0.2), 0.13, (y1 - y0) + 2 * over, M['clay'], 8, axis='Y'))
    else:
        cy = (y0 + y1) / 2; ztop = zb + pitch_h
        for s in (-1, 1):
            ye = (y0 - over) if s < 0 else (y1 + over)
            ze = zb - over * pitch_h / ((y1 - y0) / 2)
            A = [V((x0 - over, ye, ze)), V((x1 + over, ye, ze)), V((x1 + over, cy, ztop)), V((x0 - over, cy, ztop))]
            if s < 0: A = [A[1], A[0], A[3], A[2]]
            ob = poly(f'{P}_RoofS{s}', [p + V((0, 0, 0.16)) for p in A], m, 0.16, V((0, 0, 1)))
            me = ob.data; uvl = me.uv_layers[0]
            for pg in me.polygons:
                for li in pg.loop_indices:
                    co = me.vertices[me.loops[li].vertex_index].co; uvl.data[li].uv = (co.x * 0.55, (abs(co.y - cy) * 1.15 + (ztop - co.z)) * 0.5)
            ps.append(ob)
        ps.append(cyl(f'{P}_Ridge', ((x0 + x1) / 2, cy, ztop + 0.2), 0.13, (x1 - x0) + 2 * over, M['clay'], 8, axis='X'))
    return ps, zb + pitch_h

def gable_wall(P, F, L, zb, hgt, plaster, win=True):
    """the triangle of a gable end on face F: plaster, a king post, raking braces, a small window, and a
    carved bargeboard following the roof edge"""
    ps = [poly(f'{P}_Gable_{F.o.x:.1f}_{F.o.y:.1f}', [F.p(0, zb, -0.05), F.p(L, zb, -0.05), F.p(L / 2, zb + hgt, -0.05)], plaster, 0.2, F.n)]
    ps.append(beam(f'{P}_GK_{F.o.x:.1f}', F.p(L / 2, zb, 0), F.p(L / 2, zb + hgt - 0.1, 0), 0.16, 0.06, F.n, M['timber']))
    ps.append(beam(f'{P}_GCol_{F.o.x:.1f}', F.p(0.1, zb + 0.08, 0), F.p(L - 0.1, zb + 0.08, 0), 0.17, 0.06, F.n, M['timber']))
    for s in (-1, 1):
        ps.append(beam(f'{P}_GBr{s}_{F.o.x:.1f}', F.p(L / 2 + s * 0.12, zb + hgt * 0.45, 0), F.p(L / 2 + s * L * 0.3, zb + 0.15, 0), 0.12, 0.05, F.n, M['timber']))
        # the bargeboard, with a scalloped lower edge
        p0, p1 = F.p(L / 2, zb + hgt + 0.25, 0.25), F.p(L / 2 + s * (L / 2 + 0.55), zb - 0.25, 0.25)
        ps.append(beam(f'{P}_Barge{s}_{F.o.x:.1f}', p0, p1, 0.26, 0.06, F.n, M['timber_lt']))
        for k in range(1, 6):
            q = p0.lerp(p1, k / 6) + V((0, 0, -0.17))
            ps.append(sphere(f'{P}_Scallop{s}_{F.o.x:.1f}_{k}', q + F.n * 0.03, 0.065, M['timber_lt'], (1, 1, 1), 5, 3))
    ps.append(cyl(f'{P}_Finial_{F.o.x:.1f}', F.p(L / 2, zb + hgt + 0.55, 0.28), 0.05, 0.6, M['timber_lt'], 8))
    if win: ps += window(f'{P}_G_{F.o.x:.1f}', F, L / 2, zb + hgt * 0.22, 0.6, 0.75, None, False)
    return ps

def lantern(P, c, out):
    c, out = V(c), V(out)
    return [beam(f'{P}_LampArm', c, c + out * 0.45, 0.04, 0.04, V((0, 0, 1)), M['iron']),
            cyl(f'{P}_LampCap', c + out * 0.45 + V((0, 0, -0.12)), 0.12, 0.09, M['iron'], 8, r2=0.04),
            cyl(f'{P}_LampGlass', c + out * 0.45 + V((0, 0, -0.32)), 0.09, 0.3, M['lampglass'], 8),
            cyl(f'{P}_LampBase', c + out * 0.45 + V((0, 0, -0.5)), 0.1, 0.05, M['iron'], 8)]
def sign(P, c, out, kind):
    """a wrought-iron bracket with a hanging sign: a pretzel (bakery), a mug (tavern), a key"""
    c, out = V(c), V(out)
    ps = [beam(f'{P}_SignArm', c, c + out * 1.1, 0.05, 0.05, V((0, 0, 1)), M['iron']),
          tube(f'{P}_SignScroll', [c + out * (0.1 + 0.9 * t) + V((0, 0, -0.35 * math.sin(t * math.pi) - 0.05)) for t in [k / 8 for k in range(9)]], 0.02, M['iron'])]
    side = V((-out.y, out.x, 0))
    bc = c + out * 0.7 + V((0, 0, -0.55))
    ps.append(box(f'{P}_SignBoard', bc, (abs(out.x) * 0.7 + abs(side.x) * 0.05, abs(out.y) * 0.7 + abs(side.y) * 0.05, 0.5), M['timber_lt'], 0.03))
    for s in (-1, 1): ps.append(cyl(f'{P}_SignChain{s}', c + out * (0.7 + s * 0.25) + V((0, 0, -0.15)), 0.01, 0.2, M['iron'], 5))
    if kind == 'mug':
        ps.append(cyl(f'{P}_SignMug', bc + side * 0.05, 0.12, 0.26, M['brass'], 10, axis='Z'))
        ps.append(tube(f'{P}_SignHandle', [bc + side * 0.05 + out * (0.12 + 0.08 * math.sin(t)) + V((0, 0, 0.08 * math.cos(t))) for t in [k / 6 * math.pi for k in range(7)]], 0.02, M['brass']))
    elif kind == 'pretzel':
        ps.append(tube(f'{P}_SignPretzel', [bc + side * 0.05 + out * (0.16 * math.sin(t) * (1 + 0.4 * math.cos(2 * t))) + V((0, 0, 0.12 * math.cos(t) * math.cos(t) - 0.03)) for t in [k / 24 * TAU for k in range(25)]], 0.025, M['brass']))
    else:
        ps.append(tube(f'{P}_SignKey', [bc + side * 0.05 + out * (-0.15 + 0.3 * k / 6) for k in range(7)], 0.025, M['brass']))
        ps.append(cyl(f'{P}_SignKeyBow', bc + side * 0.05 + out * (-0.2), 0.07, 0.03, M['brass'], 10, axis='Y'))
    return ps
def chimney(P, c, h):
    c = V(c)
    return [box(f'{P}_Chim_{c.x:.1f}', c + V((0, 0, h / 2)), (0.6, 0.6, h), M['stone'], 0.03),
            box(f'{P}_ChimCap_{c.x:.1f}', c + V((0, 0, h + 0.06)), (0.8, 0.8, 0.12), M['ashlar'], 0.02),
            cyl(f'{P}_ChimPot_{c.x:.1f}', c + V((0, 0, h + 0.28)), 0.12, 0.35, M['clay'], 8)]
def dormer(P, x, y_face, z, w, out_y, roof_dx):
    """a small gabled dormer window standing on a roof slope (its front at y_face, facing out_y)"""
    ps = []
    yb = y_face - out_y * roof_dx
    ps.append(box(f'{P}_DormBox_{x:.1f}_{y_face:.1f}', (x, (y_face + yb) / 2, z + 0.55), (w, abs(y_face - yb), 1.1), M['pl_cream'], 0.02))
    F = Face((x - w / 2, y_face, 0), (1, 0, 0) if out_y < 0 else (-1, 0, 0), (0, out_y, 0))
    if out_y > 0: F = Face((x + w / 2, y_face, 0), (-1, 0, 0), (0, 1, 0))
    ps += window(f'{P}_Dorm_{x:.1f}_{y_face:.1f}', F, w / 2, z + 0.18, w - 0.4, 0.75, None, False)
    rp, _ = roof_gable(f'{P}_DR_{x:.1f}_{y_face:.1f}', x - w / 2, x + w / 2, min(y_face, yb), max(y_face, yb), z + 1.1, 0.7, 0.15, 'Y')
    return ps + rp

def ground_floor(P, w, d, h0, a, dw, dh, t=0.45):
    """the ground storey as walls, the front cut for a round-headed doorway (door at a along the front from the
    left end, width dw, jambs dh); behind the door a small dim vestibule, so an open door shows a way in"""
    xl, xr = -w / 2 + a - dw / 2, -w / 2 + a + dw / 2
    zt = 0.05 + dh + dw / 2; xc = (xl + xr) / 2; y0 = -d / 2
    ps = [box(f'{P}_GBack', (0, d / 2 - t / 2, h0 / 2), (w, t, h0), M['stone'], 0.03),
          box(f'{P}_GLeft', (-w / 2 + t / 2, 0, h0 / 2), (t, d, h0), M['stone'], 0.03),
          box(f'{P}_GRight', (w / 2 - t / 2, 0, h0 / 2), (t, d, h0), M['stone'], 0.03),
          box(f'{P}_GFrontL', ((-w / 2 + xl) / 2, y0 + t / 2, h0 / 2), (xl + w / 2, t, h0), M['stone'], 0.03),
          box(f'{P}_GFrontR', ((xr + w / 2) / 2, y0 + t / 2, h0 / 2), (w / 2 - xr, t, h0), M['stone'], 0.0),
          box(f'{P}_GFrontT', (xc, y0 + t / 2, (zt + h0) / 2), (dw + 0.02, t, h0 - zt), M['stone'], 0.0),
          box(f'{P}_GCeil', (0, 0, h0 - 0.1), (w - 0.1, d - 0.1, 0.2), M['timber'], 0.0)]
    for side in (-1, 1):
        arc = [V((xc + side * math.cos(math.pi * k / 12) * dw / 2, y0, 0.05 + dh + math.sin(math.pi * k / 12) * dw / 2)) for k in range(13)]
        pts = arc + [V((xc + side * dw / 2, y0, zt))]
        if side < 0: pts = list(reversed(pts))
        ps.append(poly(f'{P}_Spandrel{side}', pts, M['stone'], t, V((0, -1, 0))))
    vd = 1.9; vx0, vx1 = xl - 0.4, xr + 0.4; yv = y0 + t
    ps += [box(f'{P}_VFloor', (xc, yv + vd / 2, 0.03), (vx1 - vx0, vd, 0.06), M['floor'], 0.0),
           box(f'{P}_VL', (vx0 - 0.05, yv + vd / 2, zt / 2 + 0.2), (0.1, vd, zt + 0.4), M['pl_cream'], 0.0),
           box(f'{P}_VR', (vx1 + 0.05, yv + vd / 2, zt / 2 + 0.2), (0.1, vd, zt + 0.4), M['pl_cream'], 0.0),
           box(f'{P}_VBack', (xc, yv + vd + 0.05, zt / 2 + 0.2), (vx1 - vx0 + 0.2, 0.1, zt + 0.4), M['dark'], 0.0),
           box(f'{P}_VCeil', (xc, yv + vd / 2, zt + 0.42), (vx1 - vx0 + 0.2, vd, 0.06), M['timber'], 0.0),
           box(f'{P}_VBeam', (xc, yv + vd * 0.6, zt + 0.3), (vx1 - vx0, 0.18, 0.2), M['timber'], 0.0)]
    hinge = V((xl, y0 + 0.15, 0.05))
    return ps, hinge
def door_object(P, parts, hinge):
    """join the door's parts into <P>_Door with its mesh about the hinge (the game swings it)"""
    ob = join(parts, f'{P}_Door')
    for v in ob.data.vertices: v.co -= hinge
    return [round(hinge.x, 3), round(hinge.z, 3), round(-hinge.y, 3)]

FOOT = {}
def finish(objs, name, half, door, interior, extra=None):
    ob = join(objs, name)
    top = max((ob.matrix_world @ V(c)).z for c in ob.bound_box)
    FOOT[name] = {'half': [round(half[0], 2), round(half[1], 2)], 'door': [round(door[0], 3), round(-door[1], 3)], 'interior': interior, 'top': round(top, 2)}
    if extra: FOOT[name].update(extra)
    return ob

# ================================================================ the narrow townhouse (gable to the street)
def townhouse(name, plaster, sh, signkind, storeys=2, roof=None, bakery=False):
    P = name; w, d = 6.0, 8.0; h0 = 3.3; hs = [2.85, 2.7, 2.6][:storeys]; jet = 0.32
    ps = [box(f'{P}_Plinth', (0, 0, -0.4), (w + 0.2, d + 0.2, 0.9), M['ashlar'], 0.03)]
    gp, hinge = ground_floor(P, w, d, h0, w / 2 - 1.2, 1.25, 1.95); ps += gp
    front = Face((-w / 2, -d / 2, 0), (1, 0, 0), (0, -1, 0))
    leaf = []
    ps += arch(P, front, w / 2 - 1.2, 0.05, 1.25, 1.95, door=True, leaf=leaf)
    dl = door_object(P, leaf, hinge)
    if bakery: ps += awning(P, front, w / 2 + 1.55, 2.95, 1.9)
    ps += arch(P, front, w / 2 + 1.55, 0.95, 1.1, 1.2, glass=True)
    for side, F in (('W', Face((-w / 2, d / 2, 0), (0, -1, 0), (-1, 0, 0))), ('E', Face((w / 2, -d / 2, 0), (0, 1, 0), (1, 0, 0)))):
        ps += window(f'{P}_G{side}', F, d * 0.62, 1.2, 0.7, 1.0, None, False)
    # joist ends under each jetty, and the jettied storeys
    z = h0; yf, yb = -d / 2, d / 2
    for i, hh in enumerate(hs):
        yf -= jet; yb += jet
        for k in range(9):
            x = -w / 2 + 0.25 + k * (w - 0.5) / 8
            for (yy, s) in ((yf + jet, -1), (yb - jet, 1)):
                ps.append(box(f'{P}_Joist_{i}_{k}_{s}', (x, yy + s * jet / 2, z + 0.1), (0.14, jet + 0.06, 0.18), M['timber'], 0.01))
        D = yb - yf
        fF = Face((-w / 2, yf, 0), (1, 0, 0), (0, -1, 0)); bF = Face((w / 2, yb, 0), (-1, 0, 0), (0, 1, 0))
        wF = Face((-w / 2, yb, 0), (0, -1, 0), (-1, 0, 0)); eF = Face((w / 2, yf, 0), (0, 1, 0), (1, 0, 0))
        ps += fachwerk(P, fF, w, z + 0.2, hh, [(1.4, 0.9, 0.9, 1.15), (4.6, 0.9, 0.9, 1.15)], sh, plaster, boxes=True)
        ps += fachwerk(P, bF, w, z + 0.2, hh, [(3.0, 0.9, 0.9, 1.1)], sh, plaster)
        ps += fachwerk(P, wF, D, z + 0.2, hh, [(D * 0.3, 0.8, 0.9, 1.05)], None, plaster)
        ps += fachwerk(P, eF, D, z + 0.2, hh, [(D * 0.7, 0.8, 0.9, 1.05)], None, plaster)
        ps.append(box(f'{P}_FloorSlab_{i}', (0, (yf + yb) / 2, z + 0.1), (w + 0.1, D, 0.2), M['timber'], 0.01))
        z += hh + 0.2
    # the gable to the street and the back, the roof, dormers, the chimney
    pitch = 4.6
    for F in (Face((-w / 2, yf, 0), (1, 0, 0), (0, -1, 0)), Face((w / 2, yb, 0), (-1, 0, 0), (0, 1, 0))):
        ps += gable_wall(P, F, w, z, pitch, plaster)
    rp, ztop = roof_gable(P, -w / 2, w / 2, yf, yb, z, pitch, 0.5, 'Y', mat=roof)
    ps += rp
    ps += chimney(P, (w / 4, (yf + yb) / 2 + 1.2, z + 1.5), pitch + 0.6)
    # signs and lamps on the street front
    ps += sign(P, (-w / 2 + 0.3, yf - 0.02, h0 + 0.9), (0, -1, 0), signkind)
    ps += lantern(P, (0.1, -d / 2 - 0.04, 2.6), (0, -1, 0))
    # a bench and a downpipe
    ps.append(box(f'{P}_Bench', (1.6, -d / 2 - 0.4, 0.45), (1.6, 0.4, 0.07), M['timber_lt'], 0.01))
    for s in (-1, 1): ps.append(box(f'{P}_BenchLeg{s}', (1.6 + s * 0.65, -d / 2 - 0.4, 0.22), (0.08, 0.35, 0.44), M['timber'], 0.01))
    ps.append(cyl(f'{P}_Downpipe', (w / 2 + 0.05, -d / 2 + 0.1, z / 2), 0.05, z, M['iron'], 6))
    return finish(ps, name, (w / 2 + 0.1, d / 2 + 0.1), (-1.2, -d / 2 - 0.6), 'Int_Home', {'leaf': f'{P}_Door', 'hinge': dl})

# ================================================================ the tavern (eaves to the street, a cross-gable)
def tavern(name, plaster, sh):
    P = name; w, d = 12.0, 8.0; h0 = 3.6; hs = [2.9, 2.8]; jet = 0.3
    ps = [box(f'{P}_Plinth', (0, 0, -0.4), (w + 0.2, d + 0.2, 0.9), M['ashlar'], 0.03)]
    gp, hinge = ground_floor(P, w, d, h0, w / 2, 1.7, 2.15); ps += gp
    front = Face((-w / 2, -d / 2, 0), (1, 0, 0), (0, -1, 0))
    leaf = []
    ps += arch(P, front, w / 2, 0.05, 1.7, 2.15, door=True, leaf=leaf)
    dl = door_object(P, leaf, hinge)
    for a in (-3.6, 3.6): ps += arch(P, front, w / 2 + a, 0.7, 1.7, 1.55, glass=True)
    # stone quoins and a string course
    for sx in (-1, 1):
        for k in range(7): ps.append(box(f'{P}_Quoin{sx}{k}', (sx * (w / 2 + 0.02), -d / 2 - 0.02, 0.25 + k * 0.5), (0.4 if k % 2 else 0.28, 0.12, 0.44), M['ashlar'], 0.03))
    ps.append(box(f'{P}_String', (0, -d / 2 - 0.08, h0 - 0.1), (w + 0.2, 0.18, 0.18), M['ashlar'], 0.03))
    z = h0; yf, yb = -d / 2, d / 2
    for i, hh in enumerate(hs):
        yf -= jet; yb += jet
        D = yb - yf
        for k in range(17):
            x = -w / 2 + 0.25 + k * (w - 0.5) / 16
            ps.append(box(f'{P}_Joist_{i}_{k}', (x, yf + jet / 2, z + 0.1), (0.14, jet + 0.06, 0.18), M['timber'], 0.01))
        fF = Face((-w / 2, yf, 0), (1, 0, 0), (0, -1, 0)); bF = Face((w / 2, yb, 0), (-1, 0, 0), (0, 1, 0))
        wF = Face((-w / 2, yb, 0), (0, -1, 0), (-1, 0, 0)); eF = Face((w / 2, yf, 0), (0, 1, 0), (1, 0, 0))
        wins = [(1.4, 0.9, 0.9, 1.15), (3.6, 0.9, 0.9, 1.15), (8.4, 0.9, 0.9, 1.15), (10.6, 0.9, 0.9, 1.15)]
        if i == 0: wins.insert(2, (6.0, 1.2, 0.8, 1.3))
        ps += fachwerk(P, fF, w, z + 0.2, hh, wins, sh, plaster, boxes=(i == 0))
        ps += fachwerk(P, bF, w, z + 0.2, hh, [(3.0, 0.9, 0.9, 1.1), (9.0, 0.9, 0.9, 1.1)], sh, plaster)
        ps += fachwerk(P, wF, D, z + 0.2, hh, [(D / 2, 0.8, 0.9, 1.05)], None, plaster)
        ps += fachwerk(P, eF, D, z + 0.2, hh, [(D / 2, 0.8, 0.9, 1.05)], None, plaster)
        ps.append(box(f'{P}_FloorSlab_{i}', (0, (yf + yb) / 2, z + 0.1), (w + 0.1, D, 0.2), M['timber'], 0.01))
        z += hh + 0.2
    # the roof (ridge along the street), hipped ends filled with small gables, the cross-gable
    pitch = 4.2
    for F in (Face((-w / 2, yb, 0), (0, -1, 0), (-1, 0, 0)), Face((w / 2, yf, 0), (0, 1, 0), (1, 0, 0))):
        ps += gable_wall(P, F, yb - yf, z, pitch, plaster)
    rp, ztop = roof_gable(P, -w / 2, w / 2, yf, yb, z, pitch, 0.5, 'X')
    ps += rp
    # the cross-gable (Zwerchhaus): the facade rises into the roof under its own gable
    cw = 4.0
    cF = Face((-cw / 2, yf, 0), (1, 0, 0), (0, -1, 0))
    ps += fachwerk(P + 'X', cF, cw, z, 2.2, [(cw / 2, 1.0, 0.7, 1.1)], sh, plaster, boxes=True)
    ps.append(box(f'{P}_XSide', (0, yf + 1.3, z + 1.1), (cw, 2.6, 2.2), plaster, 0.02))
    ps += gable_wall(P + 'X', cF, cw, z + 2.2, 2.2, plaster, win=True)
    xr, _ = roof_gable(P + 'XR', -cw / 2, cw / 2, yf, yf + 3.5, z + 2.2, 2.2, 0.35, 'Y')
    ps += xr
    for x in (-3.8, 3.8): ps += dormer(P, x, (yf + (yb - yf) / 2) - 1.4, z + 1.0, 1.4, -1, 1.2)
    for x in (-4.5, 4.5): ps += chimney(P, (x, 1.0, z + 1.2), pitch + 0.8)
    ps += sign(P, (-1.6, yf - 0.02, h0 + 1.0), (0, -1, 0), 'mug')
    for a in (-1.4, 1.4): ps += lantern(P + f'L{a}', (a, -d / 2 - 0.04, 2.9), (0, -1, 0))
    # barrels and a bench outside
    for k, x in enumerate((4.8, 5.4)): ps.append(cyl(f'{P}_Barrel{k}', (x, -d / 2 - 0.6, 0.45), 0.32, 0.9, M['timber_lt'], 12, r2=0.29))
    ps.append(box(f'{P}_Bench', (-3.6, -d / 2 - 0.45, 0.45), (2.0, 0.4, 0.07), M['timber_lt'], 0.01))
    return finish(ps, name, (w / 2 + 0.1, d / 2 + 0.1), (0.0, -d / 2 - 0.6), 'Int_Tavern', {'leaf': f'{P}_Door', 'hinge': dl})

# ================================================================ the turret house
def turret(name, plaster, sh):
    P = name; w, d = 7.0, 7.0; h0 = 3.3; hs = [2.85, 2.7]; jet = 0.3
    ps = [box(f'{P}_Plinth', (0, 0, -0.4), (w + 0.2, d + 0.2, 0.9), M['ashlar'], 0.03)]
    gp, hinge = ground_floor(P, w, d, h0, w / 2 + 0.6, 1.25, 1.95); ps += gp
    front = Face((-w / 2, -d / 2, 0), (1, 0, 0), (0, -1, 0))
    leaf = []
    ps += arch(P, front, w / 2 + 0.6, 0.05, 1.25, 1.95, door=True, leaf=leaf)
    dl = door_object(P, leaf, hinge)
    ps += arch(P, front, w / 2 + 2.6, 1.0, 0.9, 1.1, glass=True)
    z = h0; yf, yb = -d / 2, d / 2
    for i, hh in enumerate(hs):
        yf -= jet; yb += jet; D = yb - yf
        fF = Face((-w / 2, yf, 0), (1, 0, 0), (0, -1, 0)); bF = Face((w / 2, yb, 0), (-1, 0, 0), (0, 1, 0))
        wF = Face((-w / 2, yb, 0), (0, -1, 0), (-1, 0, 0)); eF = Face((w / 2, yf, 0), (0, 1, 0), (1, 0, 0))
        ps += fachwerk(P, fF, w, z + 0.2, hh, [(3.4, 0.9, 0.9, 1.15), (5.6, 0.9, 0.9, 1.15)], sh, plaster, boxes=True)
        ps += fachwerk(P, bF, w, z + 0.2, hh, [(3.5, 0.9, 0.9, 1.1)], sh, plaster)
        ps += fachwerk(P, wF, D, z + 0.2, hh, [(D * 0.4, 0.8, 0.9, 1.05)], None, plaster)
        ps += fachwerk(P, eF, D, z + 0.2, hh, [(D * 0.5, 0.8, 0.9, 1.05)], sh, plaster)
        ps.append(box(f'{P}_FloorSlab_{i}', (0, (yf + yb) / 2, z + 0.1), (w + 0.1, D, 0.2), M['timber'], 0.01))
        z += hh + 0.2
    pitch = 4.4
    for F in (Face((-w / 2, yb, 0), (0, -1, 0), (-1, 0, 0)), Face((w / 2, yf, 0), (0, 1, 0), (1, 0, 0))):
        ps += gable_wall(P, F, yb - yf, z, pitch, plaster)
    rp, ztop = roof_gable(P, -w / 2, w / 2, yf, yb, z, pitch, 0.5, 'X')
    ps += rp
    ps += dormer(P, 1.8, (yf + yb) / 2 - 1.4, z + 0.9, 1.3, -1, 1.2)
    ps += chimney(P, (2.2, 1.2, z + 1.4), pitch)
    # the turret: corbelled out at the front-left corner from the first floor, rising past the eaves
    tc = V((-w / 2 + 0.6, -d / 2 + 0.2, 0)); tr = 1.55
    ps.append(cyl(f'{P}_Corbel', tc + V((0, 0, h0 - 0.35)), tr, 0.9, M['ashlar'], 20, r2=tr * 0.35))
    for k in range(3): ps.append(cyl(f'{P}_CorbelRing{k}', tc + V((0, 0, h0 - 0.04 - k * 0.16)), tr + 0.08 - k * 0.12, 0.12, M['ashlar'], 24))
    th = (z - h0) + 2.4
    ps.append(cyl(f'{P}_TurretBody', tc + V((0, 0, h0 + th / 2)), tr, th, plaster, 24))
    for k in range(12):   # timber studs round the turret and two belts
        a = k / 12 * TAU
        ps.append(beam(f'{P}_TStud{k}', tc + V((math.cos(a) * tr, math.sin(a) * tr, h0)), tc + V((math.cos(a) * tr, math.sin(a) * tr, h0 + th)), 0.12, 0.05, V((math.cos(a), math.sin(a), 0)), M['timber']))
    for zz in (h0 + 0.1, h0 + 1.0, h0 + th - 0.1):
        ps.append(tube(f'{P}_TBelt{zz:.1f}', [tc + V((math.cos(a) * (tr + 0.03), math.sin(a) * (tr + 0.03), zz)) for a in [q / 24 * TAU for q in range(25)]], 0.07, M['timber'], 6))
    for k, a in enumerate((-2.2, -1.1, 0.0)):
        n = V((math.cos(a + math.pi), math.sin(a + math.pi), 0))
        F = Face(tc + n * (tr + 0.02) + V((-n.y, n.x, 0)) * 0.35, (n.y, -n.x, 0), n)
        for zz in (h0 + 1.25, h0 + th - 1.25):
            ps += window(f'{P}_TW{k}_{zz:.1f}', F, 0.35, zz, 0.55, 0.85, None, False)
    ps.append(cyl(f'{P}_TurretRoof', tc + V((0, 0, h0 + th + 1.6)), tr + 0.35, 3.2, M['tiles'], 24, r2=0.05))
    ps.append(cyl(f'{P}_TurretEave', tc + V((0, 0, h0 + th + 0.02)), tr + 0.38, 0.1, M['timber'], 24))
    ps.append(cyl(f'{P}_Spire', tc + V((0, 0, h0 + th + 3.6)), 0.04, 1.0, M['iron'], 6))
    ps.append(sphere(f'{P}_SpireBall', tc + V((0, 0, h0 + th + 3.3)), 0.12, M['brass']))
    ps.append(beam(f'{P}_Vane', tc + V((0, 0, h0 + th + 3.95)), tc + V((0.6, 0, h0 + th + 3.95)), 0.22, 0.02, V((0, 1, 0)), M['iron']))
    ps += sign(P, (w / 2 - 0.3, yf - 0.02, h0 + 0.9), (0, -1, 0), 'key')
    ps += lantern(P, (1.7, -d / 2 - 0.04, 2.9), (0, -1, 0))
    return finish(ps, name, (w / 2 + 0.1, d / 2 + 0.1), (0.6, -d / 2 - 0.6), 'Int_Home', {'leaf': f'{P}_Door', 'hinge': dl})

def awning(P, F, a, z, w):
    """a striped canvas awning over a shop window on face F: sloping out from z, with iron brackets"""
    ps = []
    n = 8; out = 1.3; drop = 0.6
    for k in range(n):
        a0, a1 = a - w / 2 + w * k / n, a - w / 2 + w * (k + 1) / n
        q = [F.p(a0, z, 0.02), F.p(a1, z, 0.02), F.p(a1, z - drop, out), F.p(a0, z - drop, out)]
        ps.append(poly(f'{P}_Awn{k}', q, M['cloth'] if k % 2 else M['cloth2'], 0.02, V((0, 0, 1))))
        # the scalloped valance
        ps.append(poly(f'{P}_AwnV{k}', [F.p(a0, z - drop, out), F.p(a1, z - drop, out), F.p((a0 + a1) / 2, z - drop - 0.22, out)], M['cloth'] if k % 2 else M['cloth2'], 0.02, F.n))
    for s in (-1, 1): ps.append(beam(f'{P}_AwnBr{s}', F.p(a + s * w / 2, z - 0.9, 0.02), F.p(a + s * w / 2, z - drop, out), 0.04, 0.04, V((0, 0, 1)), M['iron']))
    # a shelf of loaves under it
    ps.append(box(f'{P}_Shelf', F.p(a, 0.85, 0.45), (abs(F.a.x) * w + abs(F.n.x) * 0.6, abs(F.a.y) * w + abs(F.n.y) * 0.6, 0.08), M['timber_lt'], 0.01))
    for k in range(7): ps.append(sphere(f'{P}_Loaf{k}', F.p(a - w / 2 + 0.2 + k * (w - 0.4) / 6, 0.97, 0.45 + (k % 2) * 0.12), 0.13, M['straw'], (1.5, 0.9, 0.7)))
    for s in (-1, 1): ps.append(box(f'{P}_ShelfLeg{s}', F.p(a + s * (w / 2 - 0.1), 0.42, 0.55), (0.06, 0.06, 0.84), M['timber'], 0.0))
    return ps
def pyramid(name, c, r, h, m):
    ob = cyl(name, c, r, h, m, 4, r2=0.04, smooth=False)
    for v in ob.data.vertices:
        p = v.co - V(c); v.co = V(c) + Matrix.Rotation(math.pi / 4, 3, 'Z') @ p
    return ob
def clocktower():
    P = 'Town_Clock'; w = 6.0; H1 = 13.0
    ps = [box(f'{P}_Plinth', (0, 0, -0.3), (w + 0.6, w + 0.6, 1.0), M['ashlar'], 0.03), box(f'{P}_Shaft', (0, 0, H1 / 2), (w, w, H1), M['stone'], 0.03, uv=0.4)]
    for sx in (-1, 1):
        for sy in (-1, 1):
            for k in range(int(H1 / 0.6)):
                big = k % 2
                ps.append(box(f'{P}_Q{sx}{sy}{k}', (sx * (w / 2 - (0.25 if big else 0.18) + 0.03), sy * (w / 2 - (0.18 if big else 0.25) + 0.03), 0.3 + k * 0.6), (0.55 if big else 0.4, 0.4 if big else 0.55, 0.56), M['ashlar'], 0.02))
    for zz in (4.0, 8.6, H1): ps.append(box(f'{P}_Band{zz}', (0, 0, zz), (w + 0.3, w + 0.3, 0.3), M['ashlar'], 0.03))
    faces = [Face((-w / 2, -w / 2, 0), (1, 0, 0), (0, -1, 0)), Face((w / 2, w / 2, 0), (-1, 0, 0), (0, 1, 0)),
             Face((-w / 2, w / 2, 0), (0, -1, 0), (-1, 0, 0)), Face((w / 2, -w / 2, 0), (0, 1, 0), (1, 0, 0))]
    for i, F in enumerate(faces):
        ps += window(f'{P}_W{i}', F, w / 2, 5.0, 0.7, 1.6, None, False, arch=True, mull=False)
        if i == 0: ps += arch(P, F, w / 2, 0.05, 1.6, 2.2, door=True)
        # the clock: a dial with hour marks and two hands
        c = F.p(w / 2, 10.9, 0.1)
        ps.append(cyl(f'{P}_Dial{i}', c, 1.45, 0.12, M['dial'], 32, axis='Y' if abs(F.n.y) > 0.5 else 'X'))
        ps.append(tube(f'{P}_DialRing{i}', [F.p(w / 2 + math.cos(t) * 1.5, 10.9 + math.sin(t) * 1.5, 0.15) for t in [q / 32 * TAU for q in range(33)]], 0.07, M['gold']))
        for k in range(12):
            t = k / 12 * TAU
            ps.append(beam(f'{P}_Tick{i}_{k}', F.p(w / 2 + math.cos(t) * 1.15, 10.9 + math.sin(t) * 1.15, 0.17), F.p(w / 2 + math.cos(t) * 1.35, 10.9 + math.sin(t) * 1.35, 0.17), 0.08 if k % 3 else 0.14, 0.02, F.n, M['iron']))
        ps.append(beam(f'{P}_HandH{i}', F.p(w / 2, 10.9, 0.2), F.p(w / 2 + 0.5, 10.9 + 0.55, 0.2), 0.1, 0.03, F.n, M['iron']))
        ps.append(beam(f'{P}_HandM{i}', F.p(w / 2, 10.9, 0.23), F.p(w / 2 - 0.15, 10.9 + 1.1, 0.23), 0.06, 0.03, F.n, M['iron']))
    # the belfry: a jettied timber stage with louvred openings
    z = H1 + 0.15; jet = 0.3; ww = w + 2 * jet
    for k in range(12): ps.append(box(f'{P}_BJ{k}', (-w / 2 + 0.25 + k * (w - 0.5) / 11, -w / 2 - jet / 2, z), (0.16, jet + 0.1, 0.2), M['timber'], 0.01))
    bf = [Face((-ww / 2, -ww / 2, 0), (1, 0, 0), (0, -1, 0)), Face((ww / 2, ww / 2, 0), (-1, 0, 0), (0, 1, 0)),
          Face((-ww / 2, ww / 2, 0), (0, -1, 0), (-1, 0, 0)), Face((ww / 2, -ww / 2, 0), (0, 1, 0), (1, 0, 0))]
    for i, F in enumerate(bf):
        ps += fachwerk(f'{P}B{i}', F, ww, z + 0.1, 4.2, [], None, M['pl_white'], braces=True)
        # the sound openings: arched, with louvre boards
        for a in (ww * 0.3, ww * 0.7):
            ps.append(box(f'{P}_Lv{i}_{a:.1f}', F.p(a, z + 2.6, 0.02), (abs(F.a.x) * 0.9 + abs(F.n.x) * 0.06, abs(F.a.y) * 0.9 + abs(F.n.y) * 0.06, 1.9), M['dark'], 0.0))
            for k in range(6): ps.append(beam(f'{P}_Lb{i}_{a:.1f}_{k}', F.p(a - 0.45, z + 1.8 + k * 0.3, 0.07), F.p(a + 0.45, z + 1.8 + k * 0.3, 0.07), 0.12, 0.03, F.n, M['timber']))
    ztop = z + 4.4
    ps.append(box(f'{P}_Eave', (0, 0, ztop), (ww + 0.6, ww + 0.6, 0.25), M['timber'], 0.02))
    ps.append(pyramid(f'{P}_Roof', (0, 0, ztop + 4.6), (ww / 2 + 0.55) * math.sqrt(2), 9.0, M['slate']))
    ps.append(sphere(f'{P}_Ball', (0, 0, ztop + 9.2), 0.3, M['gold']))
    ps.append(cyl(f'{P}_Spike', (0, 0, ztop + 10.0), 0.05, 1.6, M['iron'], 6))
    ps.append(beam(f'{P}_Vane', (0, 0, ztop + 10.5), (0.9, 0, ztop + 10.5), 0.3, 0.02, V((0, 1, 0)), M['iron']))
    for s in (-1, 1): ps.append(beam(f'{P}_Cross{s}', (-0.5 * s, 0, ztop + 10.1), (0.5 * s, 0, ztop + 10.1), 0.04, 0.04, V((0, 1, 0)), M['iron']))
    ob = join(ps, P); top = max((ob.matrix_world @ V(c)).z for c in ob.bound_box)
    FOOT[P] = {'half': [w / 2 + 0.3, w / 2 + 0.3], 'top': round(top, 2)}

# ---- the town wall (a stretch, a round tower, the gatehouse): built to be set in a ring round the town.
# Their outside faces +Y (Blender), the inside -Y.
WALL_H, WALL_T, SEG_L = 15.0, 4.0, 12.6
def wall_segment():
    P = 'Town_WallSeg'; L = SEG_L
    ps = [box(f'{P}_Core', (0, 0, WALL_H / 2), (L, WALL_T, WALL_H), M['wall'], 0.0, uv=0.3),
          box(f'{P}_Batter', (0, WALL_T / 2 + 0.3, 1.2), (L, 0.8, 2.4), M['wall'], 0.05, uv=0.3)]
    for zz in (5.0, 10.0): ps.append(box(f'{P}_Course{zz}', (0, WALL_T / 2 + 0.06, zz), (L, 0.25, 0.35), M['ashlar'], 0.03))
    # crenellations on the outer side, a low parapet on the inner, the walk between
    for k in range(7):
        x = -L / 2 + 0.6 + k * (L - 1.2) / 6
        ps.append(box(f'{P}_Merlon{k}', (x, WALL_T / 2 - 0.35, WALL_H + 0.9), (1.2, 0.7, 1.8), M['wall'], 0.04, uv=0.3))
        ps.append(box(f'{P}_Slit{k}', (x, WALL_T / 2 + 0.01, 6.5 + (k % 2) * 3.5), (0.18, 0.05, 1.1), M['dark'], 0.0))
    ps.append(box(f'{P}_Parapet', (0, -WALL_T / 2 + 0.25, WALL_H + 0.5), (L, 0.5, 1.0), M['wall'], 0.03, uv=0.3))
    ps.append(box(f'{P}_Walk', (0, 0, WALL_H + 0.02), (L, WALL_T - 1.0, 0.06), M['flags'], 0.0, uv=0.3))
    # buttresses on the inside
    for x in (-L / 2 + 0.8, L / 2 - 0.8):
        ps.append(box(f'{P}_Butt{x:.1f}', (x, -WALL_T / 2 - 0.6, WALL_H * 0.4), (1.4, 1.2, WALL_H * 0.8), M['wall'], 0.04, uv=0.3))
    ob = join(ps, P); FOOT[P] = {'half': [L / 2, WALL_T / 2 + 0.4], 'top': WALL_H + 2}
def wall_tower():
    P = 'Town_WallTower'; r = 4.6; H = WALL_H + 5.0
    ps = [cyl(f'{P}_Body', (0, 0, H / 2), r, H, M['wall'], 28), cyl(f'{P}_Foot', (0, 0, 1.2), r + 0.5, 2.4, M['wall'], 28, r2=r)]
    for zz in (5.0, 10.0, WALL_H): ps.append(cyl(f'{P}_Band{zz}', (0, 0, zz), r + 0.12, 0.35, M['ashlar'], 28))
    ps.append(cyl(f'{P}_Corbel', (0, 0, H - 0.4), r + 0.5, 0.8, M['ashlar'], 28, r2=r))
    for k in range(14):
        a = k / 14 * TAU
        ps.append(box(f'{P}_Merlon{k}', (math.cos(a) * (r + 0.2), math.sin(a) * (r + 0.2), H + 0.6), (0.9, 0.7, 1.2), M['wall'], 0.04, rot=a + math.pi / 2))
    ps.append(cyl(f'{P}_Roof', (0, 0, H + 4.4), r + 0.9, 7.0, M['slate'], 28, r2=0.08))
    ps.append(cyl(f'{P}_RoofEave', (0, 0, H + 1.0), r + 0.95, 0.15, M['timber'], 28))
    ps.append(sphere(f'{P}_Ball', (0, 0, H + 8.0), 0.22, M['gold']))
    ps.append(cyl(f'{P}_Flagpole', (0, 0, H + 9.3), 0.05, 2.6, M['iron'], 6))
    ps.append(poly(f'{P}_Flag', [V((0, 0, H + 10.5)), V((1.8, 0, H + 10.15)), V((0, 0, H + 9.7))], M['banner'], 0.02, V((0, 1, 0))))
    for k in range(4):
        a = k / 4 * TAU + 0.4
        n = V((math.cos(a), math.sin(a), 0))
        ps.append(box(f'{P}_Slit{k}', n * (r + 0.01) + V((0, 0, 8.0)), (0.2, 0.2, 1.3), M['dark'], 0.0, rot=a))
    ob = join(ps, P); FOOT[P] = {'half': [r, r], 'round': r + 0.3, 'top': H + 8}
def gatehouse():
    P = 'Town_Gate'; L = 14.0; D = WALL_T + 3.0; H = WALL_H + 3.0; gw, gh = 6.0, 6.5
    ps = []
    for s in (-1, 1):
        ps.append(box(f'{P}_Side{s}', (s * (gw / 2 + (L - gw) / 4), 0, H / 2), ((L - gw) / 2, D, H), M['wall'], 0.0, uv=0.3))
    ps.append(box(f'{P}_Top', (0, 0, (gh + gw / 2 + H) / 2), (gw + 0.02, D, H - gh - gw / 2), M['wall'], 0.0, uv=0.3))
    for side in (-1, 1):
        for face in (-1, 1):
            arc = [V((side * math.cos(math.pi * k / 14) * gw / 2, face * D / 2, gh + math.sin(math.pi * k / 14) * gw / 2)) for k in range(15)]
            pts = arc + [V((side * gw / 2, face * D / 2, gh + gw / 2))]
            if (side < 0) != (face > 0): pts = list(reversed(pts))
        arc = [V((side * math.cos(math.pi * k / 14) * gw / 2, -D / 2, gh + math.sin(math.pi * k / 14) * gw / 2)) for k in range(15)]
        pts = arc + [V((side * gw / 2, -D / 2, gh + gw / 2))]
        if side < 0: pts = list(reversed(pts))
        ps.append(poly(f'{P}_Spandrel{side}', pts, M['wall'], D, V((0, -1, 0))))
    # the passage: a vault, and dressed voussoirs round both ends
    ps.append(box(f'{P}_Road', (0, 0, 0.03), (gw, D + 2, 0.06), M['flags'], 0.0, uv=0.35))
    for face in (-1, 1):
        F = Face((-L / 2, face * D / 2, 0), (1, 0, 0), (0, face, 0)) if face > 0 else Face((L / 2, -D / 2, 0), (-1, 0, 0), (0, -1, 0))
        for k in range(13):
            t0, t1 = math.pi * k / 13, math.pi * (k + 1) / 13
            q = [V((math.cos(t) * r, face * (D / 2 + 0.02), gh + math.sin(t) * r)) for (t, r) in ((t0, gw / 2), (t1, gw / 2), (t1, gw / 2 + 0.8 + (0.25 if k == 6 else 0)), (t0, gw / 2 + 0.8 + (0.25 if k == 6 else 0)))]
            if face < 0: q = list(reversed(q))
            ps.append(poly(f'{P}_Vous{face}_{k}', q, M['ashlar'], 0.25, V((0, face, 0))))
        # crenellations and a machicolation gallery over the gate
        for k in range(9):
            x = -L / 2 + 0.7 + k * (L - 1.4) / 8
            ps.append(box(f'{P}_Mer{face}_{k}', (x, face * (D / 2 - 0.35), H + 0.9), (1.1, 0.7, 1.8), M['wall'], 0.04, uv=0.3))
        for k in range(10):
            x = -L / 2 + 0.7 + k * (L - 1.4) / 9
            ps.append(box(f'{P}_Mach{face}_{k}', (x, face * (D / 2 + 0.3), H - 1.2), (0.5, 0.6, 0.9), M['ashlar'], 0.03))
        ps.append(box(f'{P}_Gallery{face}', (0, face * (D / 2 + 0.35), H - 0.5), (L, 0.8, 0.6), M['ashlar'], 0.03))
    # the portcullis, raised into the arch
    for k in range(9):
        x = -gw / 2 + 0.35 + k * (gw - 0.7) / 8
        ps.append(box(f'{P}_PortV{k}', (x, D / 2 - 0.8, gh + 1.2), (0.14, 0.14, 3.2), M['iron'], 0.0))
        ps.append(cyl(f'{P}_PortTip{k}', (x, D / 2 - 0.8, gh - 0.55), 0.09, 0.3, M['iron'], 6, r2=0.01))
    for k in range(5): ps.append(box(f'{P}_PortH{k}', (0, D / 2 - 0.8, gh - 0.2 + k * 0.7), (gw - 0.4, 0.12, 0.12), M['iron'], 0.0))
    # banners down the inner face
    for s in (-1, 1):
        x = s * (gw / 2 + 2.1)
        ps.append(cyl(f'{P}_BanRod{s}', (x, -D / 2 - 0.25, H - 2.3), 0.05, 2.2, M['iron'], 6, axis='X'))
        ps.append(poly(f'{P}_Banner{s}', [V((x - 0.9, -D / 2 - 0.22, H - 2.3)), V((x + 0.9, -D / 2 - 0.22, H - 2.3)), V((x + 0.9, -D / 2 - 0.22, H - 8.0)), V((x, -D / 2 - 0.22, H - 8.8)), V((x - 0.9, -D / 2 - 0.22, H - 8.0))], M['banner'], 0.02, V((0, 1, 0))))
        ps.append(cyl(f'{P}_BanSun{s}', (x, -D / 2 - 0.26, H - 4.6), 0.45, 0.03, M['gold'], 16, axis='Y'))
        for k in range(8):
            t = k / 8 * TAU
            ps.append(beam(f'{P}_BanRay{s}_{k}', V((x + math.cos(t) * 0.55, -D / 2 - 0.26, H - 4.6 + math.sin(t) * 0.55)), V((x + math.cos(t) * 0.85, -D / 2 - 0.26, H - 4.6 + math.sin(t) * 0.85)), 0.08, 0.02, V((0, -1, 0)), M['gold']))
    ob = join(ps, P)
    FOOT[P] = {'half': [L / 2, D / 2], 'top': H + 2, 'boxes': [[-(gw / 2 + (L - gw) / 4), 0, (L - gw) / 4, D / 2], [gw / 2 + (L - gw) / 4, 0, (L - gw) / 4, D / 2]]}
def stall(name, cloth):
    P = name; w, d = 3.0, 2.0
    ps = [box(f'{P}_Table', (0, 0, 0.85), (w, d * 0.6, 0.08), M['timber_lt'], 0.01), box(f'{P}_Front', (0, -d * 0.3, 0.45), (w, 0.05, 0.8), M['timber'], 0.0)]
    for sx in (-1, 1):
        for sy in (-1, 1): ps.append(box(f'{P}_Post{sx}{sy}', (sx * (w / 2 - 0.05), sy * (d / 2 - 0.05), 1.2 if sy < 0 else 1.45), (0.09, 0.09, 2.4 if sy < 0 else 2.9), M['timber'], 0.01))
    for k in range(6):
        x0, x1 = -w / 2 - 0.1 + (w + 0.2) * k / 6, -w / 2 - 0.1 + (w + 0.2) * (k + 1) / 6
        ps.append(poly(f'{P}_Awn{k}', [V((x0, -d / 2 - 0.3, 2.35)), V((x1, -d / 2 - 0.3, 2.35)), V((x1, d / 2 + 0.1, 2.9)), V((x0, d / 2 + 0.1, 2.9))], cloth if k % 2 else M['cloth2'], 0.02, V((0, 0, 1))))
        ps.append(poly(f'{P}_AwnV{k}', [V((x0, -d / 2 - 0.3, 2.35)), V((x1, -d / 2 - 0.3, 2.35)), V(((x0 + x1) / 2, -d / 2 - 0.3, 2.1))], cloth if k % 2 else M['cloth2'], 0.02, V((0, -1, 0))))
    # baskets of fruit, greens and loaves, a sack, a crate
    for k, (x, m_) in enumerate(((-1.0, M['apple']), (-0.2, M['fruit']), (0.6, M['veg']), (1.15, M['straw']))):
        ps.append(cyl(f'{P}_Basket{k}', (x, -0.05, 0.98), 0.3, 0.2, M['straw'], 12, r2=0.24))
        for q in range(7): ps.append(sphere(f'{P}_Fr{k}_{q}', (x + 0.15 * math.cos(q * 0.9), -0.05 + 0.15 * math.sin(q * 0.9), 1.1 + (q % 2) * 0.06), 0.08, m_, segs=8, rings=5))
    ps.append(sphere(f'{P}_Sack', (w / 2 + 0.35, 0.2, 0.35), 0.32, M['straw'], (1, 0.9, 1.2)))
    ps.append(box(f'{P}_Crate', (-w / 2 - 0.35, 0.2, 0.3), (0.55, 0.55, 0.55), M['timber_lt'], 0.02))
    ob = join(ps, P); FOOT[P] = {'half': [w / 2 + 0.3, d / 2], 'top': 3}
def tailor():
    """the tailor's stall: a green-and-cream awning over a table of cloth bolts, spools, scissors and a
    pincushion, a dress form wearing a cloak with a glowing rune sewn on, a rail of hanging cloaks, and a
    hanging sign with a needle and thread"""
    P = 'Town_Tailor'; w, d = 3.2, 2.0
    ps = [box(f'{P}_Table', (0, 0, 0.85), (w, d * 0.6, 0.08), M['timber_lt'], 0.01), box(f'{P}_Front', (0, -d * 0.3, 0.45), (w, 0.05, 0.8), M['timber'], 0.0)]
    for sx in (-1, 1):
        for sy in (-1, 1): ps.append(box(f'{P}_Post{sx}{sy}', (sx * (w / 2 - 0.05), sy * (d / 2 - 0.05), 1.2 if sy < 0 else 1.45), (0.09, 0.09, 2.4 if sy < 0 else 2.9), M['timber'], 0.0))
    for k in range(6):
        x0, x1 = -w / 2 - 0.1 + (w + 0.2) * k / 6, -w / 2 - 0.1 + (w + 0.2) * (k + 1) / 6
        ps.append(poly(f'{P}_Awn{k}', [V((x0, -d / 2 - 0.3, 2.35)), V((x1, -d / 2 - 0.3, 2.35)), V((x1, d / 2 + 0.1, 2.9)), V((x0, d / 2 + 0.1, 2.9))], M['cloth3'] if k % 2 else M['cloth2'], 0.02, V((0, 0, 1))))
        ps.append(poly(f'{P}_AwnV{k}', [V((x0, -d / 2 - 0.3, 2.35)), V((x1, -d / 2 - 0.3, 2.35)), V(((x0 + x1) / 2, -d / 2 - 0.3, 2.1))], M['cloth3'] if k % 2 else M['cloth2'], 0.02, V((0, -1, 0))))
    # bolts of cloth lying on the table, spools, scissors, a pincushion
    for k, (x, m_) in enumerate(((-1.2, M['cloth']), (-0.85, M['banner']), (-0.5, M['cloth3']), (-0.15, M['sh_blue']), (0.2, M['cloth2']))):
        ps.append(cyl(f'{P}_Bolt{k}', (x, 0.0, 0.98), 0.12, 0.85, m_, 10, axis='Y'))
    for k in range(5): ps.append(cyl(f'{P}_Spool{k}', (0.6 + (k % 3) * 0.16, -0.15 + (k // 3) * 0.18, 0.95), 0.04, 0.12, [M['flower'], M['flower2'], M['sh_blue'], M['cloth3'], M['cloth2']][k], 8))
    for s_ in (-1, 1): ps.append(beam(f'{P}_Scissor{s_}', (1.1, 0.15, 0.9), (1.1 + 0.22, 0.15 + s_ * 0.05, 0.9), 0.025, 0.01, V((0, 0, 1)), M['iron']))
    ps.append(sphere(f'{P}_Pins', (1.2, -0.15, 0.94), 0.07, M['cloth'], (1, 1, 0.6)))
    # the dress form, wearing a cloak with a rune on it
    fx = w / 2 + 0.7
    ps += [cyl(f'{P}_FormFoot', (fx, -0.2, 0.05), 0.25, 0.08, M['timber'], 10), cyl(f'{P}_FormPole', (fx, -0.2, 0.6), 0.03, 1.1, M['timber'], 6),
           sphere(f'{P}_FormBody', (fx, -0.2, 1.35), 0.2, M['crock'], (1.0, 0.75, 1.5), 10, 7), cyl(f'{P}_FormNeck', (fx, -0.2, 1.68), 0.05, 0.12, M['timber'], 6)]
    ps.append(cyl(f'{P}_FormCloak', (fx, -0.2, 1.15), 0.3, 0.9, M['cloth'], 12, r2=0.18))
    ps.append(cyl(f'{P}_FormRune', (fx, -0.48, 1.2), 0.07, 0.01, M['lampglass'], 10, axis='Y'))
    # a rail of cloaks behind
    ps.append(cyl(f'{P}_Rail', (0, d / 2 + 0.25, 1.9), 0.025, w, M['iron'], 6, axis='X'))
    for k, m_ in enumerate((M['cloth'], M['sh_green'], M['cloth2'], M['banner'], M['sh_blue'])):
        x = -w / 2 + 0.4 + k * (w - 0.8) / 4
        ps.append(poly(f'{P}_Hang{k}', [V((x - 0.22, d / 2 + 0.25, 1.88)), V((x + 0.22, d / 2 + 0.25, 1.88)), V((x + 0.3, d / 2 + 0.27, 0.75)), V((x - 0.3, d / 2 + 0.27, 0.75))], m_, 0.02, V((0, 1, 0))))
    # the sign: a needle and thread on a board
    sx_ = -w / 2 - 0.05
    ps.append(beam(f'{P}_SignArm', (sx_, -d / 2 - 0.05, 2.3), (sx_ - 0.9, -d / 2 - 0.05, 2.3), 0.05, 0.05, V((0, 0, 1)), M['iron']))
    ps.append(box(f'{P}_SignBoard', (sx_ - 0.6, -d / 2 - 0.05, 1.95), (0.6, 0.05, 0.45), M['timber_lt'], 0.0))
    ps.append(beam(f'{P}_Needle', (sx_ - 0.8, -d / 2 - 0.09, 1.8), (sx_ - 0.4, -d / 2 - 0.09, 2.1), 0.03, 0.01, V((0, -1, 0)), M['iron']))
    ps.append(tube(f'{P}_Thread', [V((sx_ - 0.42 - 0.1 * math.sin(t * 6), -d / 2 - 0.1, 2.08 - t * 0.3 + 0.06 * math.cos(t * 9))) for t in [k / 10 for k in range(11)]], 0.008, M['flower']))
    ob = join(ps, P); FOOT[P] = {'half': [w / 2 + 0.2, d / 2 + 0.3], 'top': 3}
def lamppost():
    P = 'Town_LampPost'
    ps = [cyl(f'{P}_Base', (0, 0, 0.2), 0.22, 0.4, M['iron'], 8, r2=0.14), cyl(f'{P}_Post', (0, 0, 2.0), 0.07, 3.6, M['iron'], 8),
          sphere(f'{P}_Knob', (0, 0, 3.85), 0.1, M['iron'])]
    ps.append(tube(f'{P}_Scroll', [V((0, 0, 3.4)), V((0.3, 0, 3.75)), V((0.6, 0, 3.75)), V((0.75, 0, 3.6))], 0.03, M['iron']))
    ps += [cyl(f'{P}_Cap', (0.75, 0, 3.48), 0.17, 0.12, M['iron'], 8, r2=0.05), cyl(f'{P}_Glass', (0.75, 0, 3.22), 0.13, 0.38, M['lampglass'], 8),
           cyl(f'{P}_Bot', (0.75, 0, 3.0), 0.14, 0.06, M['iron'], 8)]
    ob = join(ps, P); FOOT[P] = {'half': [0.2, 0.2], 'round': 0.2, 'lamp': [0.75, 3.22, 0]}
def cart():
    P = 'Town_Cart'
    ps = [box(f'{P}_Bed', (0, 0, 0.75), (2.2, 1.2, 0.08), M['timber_lt'], 0.01)]
    for s in (-1, 1):
        ps.append(box(f'{P}_Side{s}', (0, s * 0.58, 0.95), (2.2, 0.06, 0.35), M['timber_lt'], 0.01))
        ps.append(cyl(f'{P}_Wheel{s}', (-0.2, s * 0.72, 0.55), 0.55, 0.08, M['timber'], 18, axis='Y'))
        ps.append(cyl(f'{P}_Hub{s}', (-0.2, s * 0.78, 0.55), 0.1, 0.12, M['iron'], 8, axis='Y'))
        for k in range(6):
            t = k / 6 * TAU
            ps.append(beam(f'{P}_Spoke{s}{k}', (-0.2, s * 0.74, 0.55), (-0.2 + math.cos(t) * 0.5, s * 0.74, 0.55 + math.sin(t) * 0.5), 0.04, 0.03, V((0, s, 0)), M['timber']))
        ps.append(beam(f'{P}_Shaft{s}', (1.1, s * 0.4, 0.75), (2.4, s * 0.35, 0.3), 0.07, 0.07, V((0, 0, 1)), M['timber']))
    for k in range(3): ps.append(sphere(f'{P}_Sack{k}', (-0.6 + k * 0.6, 0.0, 1.05), 0.3, M['straw'], (1.2, 0.9, 0.8)))
    ob = join(ps, P); FOOT[P] = {'half': [1.6, 0.9], 'top': 2}
def paving(R=60.0):
    P = 'Town_Paving'
    bm = bmesh.new(); bmesh.ops.create_circle(bm, cap_ends=True, segments=72, radius=R)
    for v in bm.verts: v.co.z = 0.03
    ob = new_obj(f'{P}_Disc', bm, M['cobble'], 0.22)
    ps = [ob, box(f'{P}_Square', (0, 0, 0.05), (34, 28, 0.04), M['flags'], 0.0, uv=0.3)]
    for s_ in (-1, 1):
        ps.append(box(f'{P}_KerbX{s_}', (0, s_ * 14, 0.07), (34.4, 0.4, 0.1), M['ashlar'], 0.02, uv=0.6))
        ps.append(box(f'{P}_KerbZ{s_}', (s_ * 17, 0, 0.07), (0.4, 28, 0.1), M['ashlar'], 0.02, uv=0.6))
    ob = join(ps, P); FOOT[P] = {'half': [R, R], 'flat': True, 'disc': R}

# ================================================================ the well and the fountain
def well():
    P = 'Town_Well'
    ps = [cyl(f'{P}_Ring', (0, 0, 0.45), 1.0, 1.0, M['ashlar'], 20), cyl(f'{P}_Water', (0, 0, 0.9), 0.82, 0.05, M['dark'], 20),
          cyl(f'{P}_Lip', (0, 0, 0.97), 1.1, 0.1, M['ashlar'], 20)]
    for s in (-1, 1): ps.append(box(f'{P}_Post{s}', (s * 0.95, 0, 1.75), (0.16, 0.16, 1.6), M['timber'], 0.01))
    ps.append(cyl(f'{P}_Axle', (0, 0, 2.1), 0.08, 2.1, M['timber'], 8, axis='X'))
    ps.append(beam(f'{P}_Crank', (1.15, 0, 2.1), (1.15, -0.35, 1.85), 0.05, 0.05, V((1, 0, 0)), M['iron']))
    rp, _ = roof_gable(P, -1.15, 1.15, -0.75, 0.75, 2.55, 0.85, 0.2, 'X')
    ps += rp
    ps.append(cyl(f'{P}_Bucket', (0.2, 0, 1.4), 0.17, 0.32, M['timber_lt'], 10, r2=0.14))
    ps.append(cyl(f'{P}_Rope', (0.2, 0, 1.85), 0.012, 0.55, M['straw'], 6))
    ob = join(ps, P); FOOT[P] = {'half': [1.15, 1.15], 'round': 1.15}
def fountain():
    P = 'Town_Fountain'
    ps = [cyl(f'{P}_Basin', (0, 0, 0.3), 2.4, 0.6, M['ashlar'], 28), cyl(f'{P}_Water', (0, 0, 0.55), 2.2, 0.05, M['water'], 28),
          cyl(f'{P}_Rim', (0, 0, 0.62), 2.5, 0.12, M['ashlar'], 28), cyl(f'{P}_Column', (0, 0, 1.3), 0.3, 1.6, M['ashlar'], 12),
          cyl(f'{P}_Bowl', (0, 0, 2.15), 0.95, 0.25, M['ashlar'], 20, r2=0.6), cyl(f'{P}_Top', (0, 0, 2.6), 0.15, 0.7, M['ashlar'], 10),
          sphere(f'{P}_Knob', (0, 0, 3.0), 0.2, M['brass'])]
    for k in range(4):
        a = k / 4 * TAU
        ps.append(tube(f'{P}_Spout{k}', [V((math.cos(a) * 0.6, math.sin(a) * 0.6, 2.2)), V((math.cos(a) * 1.0, math.sin(a) * 1.0, 2.0)), V((math.cos(a) * 1.25, math.sin(a) * 1.25, 1.3)), V((math.cos(a) * 1.35, math.sin(a) * 1.35, 0.6))], 0.05, M['water'], 6))
    ob = join(ps, P); FOOT[P] = {'half': [2.5, 2.5], 'round': 2.5}

def square(hx=21.0, hz=19.0):
    P = 'Town_Square'
    ps = [box(f'{P}_Paving', (0, 0, 0.02), (2 * hx, 2 * hz, 0.06), M['cobble'], 0.0, uv=0.22)]
    for s_ in (-1, 1):
        ps.append(box(f'{P}_KerbX{s_}', (0, s_ * hz, 0.04), (2 * hx + 0.4, 0.4, 0.12), M['ashlar'], 0.02, uv=0.6))
        ps.append(box(f'{P}_KerbZ{s_}', (s_ * hx, 0, 0.04), (0.4, 2 * hz, 0.12), M['ashlar'], 0.02, uv=0.6))
    ob = join(ps, P); FOOT[P] = {'half': [hx, hz], 'flat': True}

# ================================================================ interiors
INT = {}
WINS = []   # the last room's windows (game frame: centre x, y, z; inward normal; width, height) - for the sunbeams
def room_shell(P, w, d, h, plaster, floor_mat, windows):
    """a closed room: floor, walls with timber framing and fogged daylight windows, a beamed ceiling"""
    WINS.clear()
    ps = [box(f'{P}_Floor', (0, 0, -0.05), (w + 0.6, d + 0.6, 0.1), floor_mat, 0.0, uv=0.45), box(f'{P}_Ceiling', (0, 0, h + 0.05), (w + 0.6, d + 0.6, 0.1), M['timber_lt'], 0.0)]
    for (side, F, L) in (('S', Face((w / 2, -d / 2, 0), (-1, 0, 0), (0, 1, 0)), w), ('N', Face((-w / 2, d / 2, 0), (1, 0, 0), (0, -1, 0)), w),
                         ('W', Face((-w / 2, -d / 2, 0), (0, 1, 0), (1, 0, 0)), d), ('E', Face((w / 2, d / 2, 0), (0, -1, 0), (-1, 0, 0)), d)):
        # walls face inward (F.n points into the room): plaster with a dado of planks and posts
        ps.append(box(f'{P}_Wall{side}', F.p(L / 2, h / 2, -0.15), (abs(F.a.x) * (L + 0.3) + abs(F.n.x) * 0.3, abs(F.a.y) * (L + 0.3) + abs(F.n.y) * 0.3, h + 0.1), plaster, 0.0))
        ps.append(box(f'{P}_Dado{side}', F.p(L / 2, 0.5, 0.02), (abs(F.a.x) * L + abs(F.n.x) * 0.04, abs(F.a.y) * L + abs(F.n.y) * 0.04, 1.0), M['timber_lt'], 0.0))
        ps.append(beam(f'{P}_DadoRail{side}', F.p(0, 1.0, 0.0), F.p(L, 1.0, 0.0), 0.08, 0.06, F.n, M['timber']))
        n = max(2, int(L / 1.6))
        for k in range(n + 1):
            ps.append(beam(f'{P}_IPost{side}{k}', F.p(L * k / n, 0, 0.0), F.p(L * k / n, h, 0.0), 0.16, 0.08, F.n, M['timber']))
        for (ws, a, z, ww, hh) in windows:
            if ws == side:
                ps += window(f'{P}_IW{side}', F, a, z, ww, hh, None, False, glass=M['glass_in'])
                c = F.p(a, z + hh / 2, 0.0)
                WINS.append([round(c.x, 3), round(c.z, 3), round(-c.y, 3), round(F.n.x, 3), round(F.n.z, 3), round(-F.n.y, 3), ww, hh])
    for k in range(int(w / 1.3) + 1):
        x = -w / 2 + 0.4 + k * (w - 0.8) / int(w / 1.3)
        ps.append(box(f'{P}_CBeam{k}', (x, 0, h - 0.11), (0.2, d, 0.22), M['timber'], 0.01))
    ps.append(box(f'{P}_CBeamLong', (0, 0, h - 0.26), (w, 0.26, 0.28), M['timber'], 0.01))
    return ps
def tbl(P, c, w, d, h=0.78):
    x, y = c
    ps = [box(f'{P}_Top_{x:.1f}_{y:.1f}', (x, y, h), (w, d, 0.07), M['timber_lt'], 0.02)]
    for sx in (-1, 1):
        for sy in (-1, 1): ps.append(box(f'{P}_Leg_{x:.1f}_{y:.1f}_{sx}{sy}', (x + sx * (w / 2 - 0.1), y + sy * (d / 2 - 0.1), h / 2), (0.09, 0.09, h), M['timber'], 0.01))
    return ps
def bench(P, c, L, rot=0.0):
    x, y = c
    return [box(f'{P}_Bench_{x:.1f}_{y:.1f}', (x, y, 0.45), (L, 0.32, 0.06), M['timber_lt'], 0.01, rot)] + \
           [box(f'{P}_BLeg_{x:.1f}_{y:.1f}_{s}', (x + s * (L / 2 - 0.15) * math.cos(rot), y + s * (L / 2 - 0.15) * math.sin(rot), 0.22), (0.08, 0.28, 0.44), M['timber'], 0.01, rot) for s in (-1, 1)]
def stool(P, c):
    x, y = c
    return [cyl(f'{P}_Stool_{x:.1f}_{y:.1f}', (x, y, 0.47), 0.2, 0.06, M['timber_lt'], 12)] + [cyl(f'{P}_SLeg_{x:.1f}_{y:.1f}_{k}', (x + 0.13 * math.cos(k * 2.1), y + 0.13 * math.sin(k * 2.1), 0.23), 0.025, 0.46, M['timber'], 6) for k in range(3)]
def barrel(P, c, r=0.32, h=0.9, lying=False):
    x, y, z = c
    if lying: return [cyl(f'{P}_Barrel_{x:.1f}_{y:.1f}_{z:.1f}', (x, y, z), r, h, M['timber_lt'], 14, axis='Y'),
                      cyl(f'{P}_BarrelHoop_{x:.1f}_{y:.1f}_{z:.1f}', (x, y, z), r + 0.01, h * 0.75, M['iron'], 14, axis='Y')]
    return [cyl(f'{P}_Barrel_{x:.1f}_{y:.1f}', (x, y, z + h / 2), r, h, M['timber_lt'], 14), cyl(f'{P}_BHoop_{x:.1f}_{y:.1f}', (x, y, z + h * 0.25), r + 0.01, 0.05, M['iron'], 14),
            cyl(f'{P}_BHoop2_{x:.1f}_{y:.1f}', (x, y, z + h * 0.75), r + 0.01, 0.05, M['iron'], 14)]
def hearth(P, x, y_wall, w=2.2):
    """a stone fireplace against a wall (its back at y_wall, opening toward -y), with a fire and a pot"""
    ps = [box(f'{P}_HBack', (x, y_wall - 0.15, 0.9), (w, 0.3, 1.8), M['soot'], 0.0),
          box(f'{P}_HHood', (x, y_wall - 0.45, 2.25), (w + 0.2, 0.9, 1.1), M['stone'], 0.04),
          box(f'{P}_HLintel', (x, y_wall - 0.92, 1.55), (w + 0.3, 0.2, 0.3), M['ashlar'], 0.03),
          box(f'{P}_HHearth', (x, y_wall - 0.55, 0.06), (w + 0.4, 1.0, 0.12), M['ashlar'], 0.02)]
    for s in (-1, 1): ps.append(box(f'{P}_HCheek{s}', (x + s * (w / 2 - 0.05), y_wall - 0.5, 0.8), (0.3, 0.8, 1.6), M['stone'], 0.03))
    for k in range(3): ps.append(cyl(f'{P}_HLog{k}', (x - 0.25 + k * 0.25, y_wall - 0.5, 0.2), 0.08, 0.6, M['timber'], 8, axis='Y'))
    for k, (dx, hh) in enumerate(((-0.15, 0.45), (0.0, 0.6), (0.17, 0.4))): ps.append(cyl(f'{P}_HFire{k}', (x + dx, y_wall - 0.5, 0.28 + hh / 2), 0.12, hh, M['fire'], 7, r2=0.01))
    ps.append(cyl(f'{P}_HChain', (x, y_wall - 0.5, 1.3), 0.012, 0.5, M['iron'], 5))
    ps.append(sphere(f'{P}_HPot', (x, y_wall - 0.5, 0.95), 0.17, M['iron'], (1, 1, 0.8)))
    for k in range(4): ps.append(cyl(f'{P}_HMantel{k}', (x - 0.7 + k * 0.45, y_wall - 1.0, 1.82), 0.07, 0.18, M['crock' if k % 2 else 'brass'], 10))
    return ps
def lamp(P, c, drop=0.6):
    x, y, z = c
    return [cyl(f'{P}_LChain_{x:.1f}_{y:.1f}', (x, y, z - drop / 2), 0.01, drop, M['iron'], 5), cyl(f'{P}_LCap_{x:.1f}_{y:.1f}', (x, y, z - drop - 0.03), 0.14, 0.09, M['iron'], 8, r2=0.05),
            cyl(f'{P}_LGlass_{x:.1f}_{y:.1f}', (x, y, z - drop - 0.22), 0.11, 0.3, M['lampglass'], 8), cyl(f'{P}_LBase_{x:.1f}_{y:.1f}', (x, y, z - drop - 0.4), 0.13, 0.05, M['iron'], 8),
            sphere(f'{P}_LFlame_{x:.1f}_{y:.1f}', (x, y, z - drop - 0.22), 0.04, M['fire'], (1, 1, 1.8))]
def stairs(P, x0, y, n, rise=0.22, run=0.28, w=0.9):
    """stairs going up along +x into a hole in the ceiling"""
    ps = []
    for k in range(n):
        ps.append(box(f'{P}_Step{k}', (x0 + k * run, y, (k + 1) * rise - 0.03), (run + 0.02, w, 0.06), M['timber_lt'], 0.01))
        ps.append(box(f'{P}_Riser{k}', (x0 + k * run - run / 2, y, (k + 0.5) * rise), (0.03, w, rise), M['timber'], 0.0))
    for s in (-1, 1): ps.append(beam(f'{P}_Stringer{s}', V((x0 - run, y + s * w / 2, 0)), V((x0 + n * run, y + s * w / 2, n * rise + 0.1)), 0.24, 0.06, V((0, s, 0)), M['timber']))
    ps.append(beam(f'{P}_Rail', V((x0 - run, y - w / 2 - 0.06, 0.95)), V((x0 + n * run, y - w / 2 - 0.06, n * rise + 0.95)), 0.06, 0.06, V((0, -1, 0)), M['timber']))
    return ps

def int_home():
    P = 'Int_Home'; w, d, h = 8.0, 6.5, 3.0
    wins = [('S', 2.5, 1.0, 0.9, 1.2), ('S', 5.8, 1.0, 0.9, 1.2), ('W', 3.3, 1.0, 0.8, 1.1)]
    ps = room_shell(P, w, d, h, M['pl_cream'], M['floor'], wins)
    # the door you came in by (south wall, left)
    D = Face((w / 2, -d / 2, 0), (-1, 0, 0), (0, 1, 0))
    ps.append(box(f'{P}_Door', D.p(6.4, 1.05, 0.03), (1.1, 0.06, 2.1), M['door'], 0.01))
    for s in (-1, 1): ps.append(beam(f'{P}_DoorJ{s}', D.p(6.4 + s * 0.62, 0, 0.0), D.p(6.4 + s * 0.62, 2.2, 0.0), 0.12, 0.1, D.n, M['timber']))
    ps.append(beam(f'{P}_DoorH', D.p(5.7, 2.2, 0.0), D.p(7.1, 2.2, 0.0), 0.14, 0.1, D.n, M['timber']))
    slots = []
    if 'fireplace' in GEN: slots.append(['fireplace', 1.6, d / 2 - 0.55, 0.0, 'h', 2.4])
    else: ps += hearth(P, 1.6, d / 2)
    if 'table_set' in GEN: slots.append(['table_set', -0.6, -0.2, 0.0, 'len', 2.7])
    else: ps += tbl(P, (-0.6, -0.2), 2.4, 0.9) + bench(P, (-0.6, -0.85), 2.2) + bench(P, (-0.6, 0.45), 2.2)
    for k, x in (() if 'table_set' in GEN else enumerate((-1.4, -0.6, 0.2))):
        ps.append(cyl(f'{P}_Plate{k}', (x, -0.35, 0.83), 0.14, 0.02, M['crock'], 14)); ps.append(cyl(f'{P}_Cup{k}', (x + 0.2, -0.05, 0.86), 0.05, 0.12, M['clay'], 8))
    if 'table_set' not in GEN:
        ps.append(sphere(f'{P}_Loaf', (-0.4, 0.05, 0.86), 0.13, M['straw'], (1.4, 0.9, 0.7)))
        ps.append(cyl(f'{P}_Candle', (-0.9, 0.0, 0.9), 0.035, 0.2, M['crock'], 8)); ps.append(sphere(f'{P}_CandleF', (-0.9, 0.0, 1.03), 0.025, M['fire'], (1, 1, 1.8)))
    # a dresser with plates on the west wall
    if 'cupboard' in GEN: slots.append(['cupboard', -w / 2 + 0.45, -1.6, math.pi / 2, 'h', 2.1])
    else:
      ps.append(box(f'{P}_DresserLow', (-w / 2 + 0.35, -1.6, 0.45), (0.55, 1.6, 0.9), M['timber_lt'], 0.02))
      ps.append(box(f'{P}_DresserHigh', (-w / 2 + 0.2, -1.6, 1.6), (0.25, 1.6, 1.4), M['timber_lt'], 0.02))
      for k in range(3): ps.append(box(f'{P}_DShelf{k}', (-w / 2 + 0.3, -1.6, 1.15 + k * 0.42), (0.38, 1.6, 0.04), M['timber'], 0.0))
      for k in range(3):
        for q in range(4): ps.append(cyl(f'{P}_DPlate{k}{q}', (-w / 2 + 0.36, -2.2 + q * 0.4, 1.32 + k * 0.42), 0.15, 0.025, M['crock'] if (k + q) % 2 else M['sh_blue'], 14, axis='X'))
    # shelves with jars, barrels and sacks in the corner, herbs drying from a beam
    for k in range(2): ps.append(box(f'{P}_Shelf{k}', (w / 2 - 0.2, 0.4, 1.3 + k * 0.45), (0.3, 1.6, 0.04), M['timber'], 0.0))
    for k in range(2):
        for q in range(4): ps.append(cyl(f'{P}_Jar{k}{q}', (w / 2 - 0.2, -0.2 + q * 0.4, 1.44 + k * 0.45), 0.08 + 0.02 * (q % 2), 0.22, M['clay'] if (q + k) % 2 else M['crock'], 10, r2=0.06))
    ps += barrel(P, (w / 2 - 0.5, d / 2 - 0.5, 0)) + barrel(P, (w / 2 - 1.15, d / 2 - 0.45, 0))
    for k in range(3): ps.append(sphere(f'{P}_Sack{k}', (w / 2 - 0.45 - k * 0.45, d / 2 - 1.2, 0.26), 0.22, M['straw'], (1, 0.9, 1.25)))
    for k in range(6):
        x = -2.5 + k * 0.55
        ps.append(cyl(f'{P}_HerbString{k}', (x, 0, h - 0.45), 0.008, 0.3, M['straw'], 4)); ps.append(sphere(f'{P}_Herb{k}', (x, 0, h - 0.66), 0.08, M['herb'], (0.7, 0.7, 1.5)))
    ps += stairs(P, -3.45, d / 2 - 0.6, 10)
    ps.append(box(f'{P}_StairHole', (-1.3, d / 2 - 0.6, h + 0.0), (1.6, 1.0, 0.12), M['dark'], 0.0))
    ps.append(box(f'{P}_Rug', (-0.6, -0.2, 0.01), (3.2, 2.2, 0.015), M['cloth'], 0.0))
    ps.append(box(f'{P}_RugIn', (-0.6, -0.2, 0.02), (2.6, 1.6, 0.01), M['cloth2'], 0.0))
    # a rocking chair by the fire
    ps.append(box(f'{P}_ChairSeat', (2.9, 1.4, 0.45), (0.55, 0.5, 0.06), M['timber_lt'], 0.01, 0.4))
    ps.append(box(f'{P}_ChairBack', (3.05, 1.65, 0.85), (0.55, 0.06, 0.8), M['timber_lt'], 0.01, 0.4))
    ps += lamp(P, (-0.6, -0.2, h - 0.2)) + lamp(P, (2.4, -1.5, h - 0.2), 0.5)
    ob = join(ps, P)
    INT[P] = {'half': [w / 2, d / 2], 'ceil': h, 'spawn': [round(w / 2 - 6.4, 3), 0.0, round(d / 2 - 2.2, 3)], 'spawnYaw': math.pi,
              'exit': [round(w / 2 - 6.4, 3), 0, round(d / 2 - 0.3, 3)],
              'furn': [[-0.6, 0.2, 0.9], [0.4, 0.2, 0.9], [-1.6, 0.2, 0.9], [-0.6, 0.85, 0.3], [-0.6, -0.45, 0.3], [1.6, -(d / 2 - 0.6), 1.2],
                       [-w / 2 + 0.35, 1.2, 0.5], [-w / 2 + 0.35, 2.0, 0.5], [w / 2 - 0.6, -(d / 2 - 0.6), 0.6], [w / 2 - 1.3, -(d / 2 - 1.2), 0.6],
                       [2.9, -1.4, 0.35], [-3.1, -(d / 2 - 0.6), 0.5], [-2.2, -(d / 2 - 0.6), 0.5], [-1.3, -(d / 2 - 0.6), 0.5]],
              'lights': [[-0.6, h - 1.0, 0.2, 6], [1.6, 0.6, -(d / 2 - 0.8), 5, 'fire']], 'windows': [list(x) for x in WINS]}
    INT[P]['gen'] = slots

def int_tavern():
    P = 'Int_Tavern'; w, d, h = 11.5, 7.5, 3.4
    wins = [('S', 2.4, 0.9, 1.4, 1.5), ('S', 9.1, 0.9, 1.4, 1.5), ('E', 3.7, 1.1, 0.9, 1.2)]
    ps = room_shell(P, w, d, h, M['pl_ochre'], M['floor'], wins)
    D = Face((w / 2, -d / 2, 0), (-1, 0, 0), (0, 1, 0))
    ps.append(box(f'{P}_Door', D.p(5.75, 1.15, 0.03), (1.6, 0.06, 2.3), M['door'], 0.01))
    for s in (-1, 1): ps.append(beam(f'{P}_DoorJ{s}', D.p(5.75 + s * 0.85, 0, 0.0), D.p(5.75 + s * 0.85, 2.4, 0.0), 0.14, 0.1, D.n, M['timber']))
    ps.append(beam(f'{P}_DoorH', D.p(4.8, 2.4, 0.0), D.p(6.7, 2.4, 0.0), 0.16, 0.1, D.n, M['timber']))
    # the bar along the north wall, a barrel rack with taps behind, shelves of bottles and mugs
    ps.append(box(f'{P}_Bar', (2.2, d / 2 - 1.6, 0.55), (4.2, 0.7, 1.1), M['timber_lt'], 0.03))
    ps.append(box(f'{P}_BarTop', (2.2, d / 2 - 1.6, 1.13), (4.4, 0.85, 0.08), M['timber'], 0.02))
    ps.append(box(f'{P}_BarFoot', (2.2, d / 2 - 2.0, 0.15), (4.2, 0.1, 0.1), M['brass'], 0.01))
    for k in range(3):
        ps += barrel(P, (0.8 + k * 1.2, d / 2 - 0.45, 0.62), 0.38, 1.0, lying=True)
        ps.append(cyl(f'{P}_Tap{k}', (0.8 + k * 1.2, d / 2 - 0.92, 0.6), 0.03, 0.12, M['brass'], 6, axis='Y'))
    ps.append(box(f'{P}_Rack', (2.0, d / 2 - 0.45, 0.2), (3.8, 0.9, 0.12), M['timber'], 0.01))
    for k in range(2):
        ps.append(box(f'{P}_BShelf{k}', (2.0, d / 2 - 0.18, 1.55 + k * 0.5), (3.8, 0.3, 0.04), M['timber'], 0.0))
        for q in range(12):
            x = 0.25 + q * 0.32
            if q % 3 == 0: ps.append(cyl(f'{P}_Mug{k}{q}', (x, d / 2 - 0.18, 1.68 + k * 0.5), 0.07, 0.2, M['crock'], 8))
            else: ps.append(cyl(f'{P}_Bottle{k}{q}', (x, d / 2 - 0.18, 1.72 + k * 0.5), 0.05, 0.3, M['bottle'], 8, r2=0.03))
    for k in range(4): ps.append(cyl(f'{P}_BarMug{k}', (0.8 + k * 0.9, d / 2 - 1.55, 1.25), 0.07, 0.18, M['crock'], 8))
    # round tables with stools, a long table with benches
    slots = []
    for (tx, ty) in ((-3.6, -1.6), (-1.4, -2.0), (-3.6, 1.2)):
        if 'table_set' in GEN: slots.append(['table_set', tx, ty, 0.5 + tx * 0.3, 'len', 2.3]); continue
        ps.append(cyl(f'{P}_RTable_{tx}_{ty}', (tx, ty, 0.78), 0.65, 0.07, M['timber_lt'], 18)); ps.append(cyl(f'{P}_RTLeg_{tx}_{ty}', (tx, ty, 0.39), 0.1, 0.78, M['timber'], 8))
        ps.append(cyl(f'{P}_RTFoot_{tx}_{ty}', (tx, ty, 0.04), 0.35, 0.08, M['timber'], 10))
        for k in range(4): ps += stool(P, (tx + 0.95 * math.cos(k * TAU / 4 + 0.4), ty + 0.95 * math.sin(k * TAU / 4 + 0.4)))
        ps.append(cyl(f'{P}_TMug_{tx}_{ty}', (tx + 0.2, ty, 0.9), 0.07, 0.18, M['crock'], 8))
    ps += tbl(P, (3.2, -1.6), 3.0, 0.9) + bench(P, (3.2, -2.25), 2.8) + bench(P, (3.2, -0.95), 2.8)
    # the fireplace on the west wall
    WF = [box(f'{P}_FBack', (-w / 2 + 0.15, 0.0, 0.9), (0.3, 2.2, 1.8), M['soot'], 0.0), box(f'{P}_FHood', (-w / 2 + 0.45, 0.0, 2.4), (0.9, 2.4, 1.1), M['stone'], 0.04),
          box(f'{P}_FLintel', (-w / 2 + 0.92, 0.0, 1.7), (0.2, 2.5, 0.3), M['ashlar'], 0.03)]
    for s in (-1, 1): WF.append(box(f'{P}_FCheek{s}', (-w / 2 + 0.5, s * 1.05, 0.85), (0.8, 0.3, 1.7), M['stone'], 0.03))
    for k, (dy, hh) in enumerate(((-0.2, 0.5), (0.0, 0.65), (0.22, 0.45))): WF.append(cyl(f'{P}_FFire{k}', (-w / 2 + 0.5, dy, 0.3 + hh / 2), 0.13, hh, M['fire'], 7, r2=0.01))
    for k in range(3): WF.append(cyl(f'{P}_FLog{k}', (-w / 2 + 0.5, -0.3 + k * 0.3, 0.2), 0.08, 0.65, M['timber'], 8, axis='X'))
    if 'fireplace' in GEN: slots.append(['fireplace', -w / 2 + 0.55, 0.0, math.pi / 2, 'h', 2.6])
    else: ps += WF
    # a wagon-wheel chandelier with candles, lanterns, posts
    cc = V((-1.5, -0.3, h - 0.9))
    ps.append(tube(f'{P}_Wheel', [cc + V((math.cos(a) * 0.8, math.sin(a) * 0.8, 0)) for a in [q / 24 * TAU for q in range(25)]], 0.05, M['timber']))
    for k in range(6):
        a = k / 6 * TAU
        ps.append(beam(f'{P}_WSpoke{k}', cc, cc + V((math.cos(a) * 0.8, math.sin(a) * 0.8, 0)), 0.04, 0.04, V((0, 0, 1)), M['timber']))
        ps.append(cyl(f'{P}_WCandle{k}', cc + V((math.cos(a) * 0.8, math.sin(a) * 0.8, 0.12)), 0.03, 0.18, M['crock'], 6))
        ps.append(sphere(f'{P}_WFlame{k}', cc + V((math.cos(a) * 0.8, math.sin(a) * 0.8, 0.25)), 0.025, M['fire'], (1, 1, 1.8)))
        ps.append(cyl(f'{P}_WChain{k}', cc + V((math.cos(a) * 0.4, math.sin(a) * 0.4, 0.45)), 0.008, 0.9, M['iron'], 4))
    for (x, y) in ((-3.5, d / 2 - 0.5), (4.5, -d / 2 + 0.6)): ps += lamp(P, (x, y, h - 0.2), 0.5)
    for (x, y) in ((-2.4, 0.0), (0.4, -0.6)): ps.append(box(f'{P}_Post_{x}', (x, y, h / 2), (0.24, 0.24, h), M['timber'], 0.02))
    # a door through to the kitchen in the north-east corner
    ps.append(box(f'{P}_KDoor', (w / 2 - 0.9, d / 2 - 0.04, 1.05), (1.0, 0.06, 2.1), M['door'], 0.01))
    for s in (-1, 1): ps.append(box(f'{P}_KDoorJ{s}', (w / 2 - 0.9 + s * 0.56, d / 2 - 0.06, 1.1), (0.12, 0.1, 2.2), M['timber'], 0.0))
    ps.append(box(f'{P}_KDoorH', (w / 2 - 0.9, d / 2 - 0.06, 2.2), (1.25, 0.1, 0.14), M['timber'], 0.0))
    ps.append(box(f'{P}_Notice', (w / 2 - 0.05, -0.8, 1.6), (0.04, 1.0, 0.7), M['timber_lt'], 0.01))
    for k in range(4): ps.append(box(f'{P}_Paper{k}', (w / 2 - 0.09, -1.1 + (k % 2) * 0.55, 1.45 + (k // 2) * 0.32), (0.01, 0.35, 0.25), M['crock'], 0.0))
    for k in range(3): ps += barrel(P, (w / 2 - 0.5, 1.2 + k * 0.7, 0))
    ps.append(box(f'{P}_Rug', (-3.6, -0.2, 0.01), (2.8, 4.2, 0.015), M['cloth'], 0.0))
    ob = join(ps, P)
    INT[P] = {'half': [w / 2, d / 2], 'ceil': h, 'spawn': [0.4, 0.0, round(d / 2 - 1.9, 3)], 'spawnYaw': math.pi,
              'exit': [round(w / 2 - 5.75, 3), 0, round(d / 2 - 0.3, 3)],
              'furn': [[2.2 - 2.0 + k * 1.0, -(d / 2 - 1.6), 0.45] for k in range(5)] + [[-3.6, 1.6, 1.2], [-1.4, 2.0, 1.2], [-3.6, -1.2, 1.2]] +
                      [[3.2 + k * 0.9 - 1.35, 1.6, 0.75] for k in range(4)] + [[-w / 2 + 0.5, 0.0, 1.1], [-2.4, 0.0, 0.2], [0.4, 0.6, 0.2]] +
                      [[w / 2 - 0.5, -(1.2 + k * 0.7), 0.35] for k in range(3)],
              'lights': [[-1.5, h - 1.2, 0.3, 7], [3.0, h - 1.0, 1.6, 5], [-w / 2 + 0.6, 0.6, 0.0, 6, 'fire']], 'windows': [list(x) for x in WINS]}
    INT[P]['gen'] = slots

def int_post():
    """the parcel house: a counter with scales and a ledger, a wall of pigeonholes with parcels tagged with the
    waystones' glyphs, sacks and crates waiting to go out, a great map of the land on the wall, lanterns"""
    P = 'Int_Post'; w, d, h = 8.5, 6.5, 3.2
    wins = [('S', 2.2, 0.9, 1.2, 1.4), ('S', 6.4, 0.9, 1.0, 1.3), ('E', 3.2, 1.0, 1.0, 1.3), ('W', 1.6, 1.1, 0.8, 1.1)]
    ps = room_shell(P, w, d, h, M['pl_cream'], M['floor'], wins)
    D = Face((w / 2, -d / 2, 0), (-1, 0, 0), (0, 1, 0))
    ps.append(box(f'{P}_Door', D.p(4.25, 1.05, 0.03), (1.1, 0.06, 2.1), M['door'], 0.01))
    for s_ in (-1, 1): ps.append(beam(f'{P}_DoorJ{s_}', D.p(4.25 + s_ * 0.62, 0, 0.0), D.p(4.25 + s_ * 0.62, 2.2, 0.0), 0.12, 0.1, D.n, M['timber']))
    ps.append(beam(f'{P}_DoorH', D.p(3.55, 2.2, 0.0), D.p(4.95, 2.2, 0.0), 0.14, 0.1, D.n, M['timber']))
    # the counter across the back, a brass scale and a ledger on it
    cy = d / 2 - 1.7
    ps.append(box(f'{P}_Counter', (0.0, cy, 0.52), (5.0, 0.7, 1.04), M['timber_lt'], 0.03))
    ps.append(box(f'{P}_CounterTop', (0.0, cy, 1.08), (5.2, 0.85, 0.08), M['timber'], 0.02))
    for k in range(5): ps.append(box(f'{P}_CPanel{k}', (-2.0 + k, cy - 0.36, 0.52), (0.8, 0.02, 0.8), M['timber'], 0.01))
    ps.append(cyl(f'{P}_ScaleBase', (-1.4, cy, 1.15), 0.12, 0.06, M['brass'], 12)); ps.append(cyl(f'{P}_ScalePost', (-1.4, cy, 1.4), 0.02, 0.5, M['brass'], 6))
    ps.append(box(f'{P}_ScaleBeam', (-1.4, cy, 1.64), (0.6, 0.03, 0.03), M['brass'], 0.0))
    for s_ in (-1, 1): ps.append(cyl(f'{P}_ScalePan{s_}', (-1.4 + s_ * 0.28, cy, 1.38), 0.12, 0.02, M['brass'], 12)); ps.append(cyl(f'{P}_ScaleCord{s_}', (-1.4 + s_ * 0.28, cy, 1.51), 0.006, 0.25, M['iron'], 4))
    ps.append(box(f'{P}_ScaleParcel', (-1.68, cy, 1.48), (0.2, 0.16, 0.18), M['cloth2'], 0.01))
    ps.append(box(f'{P}_Ledger', (0.4, cy, 1.14), (0.5, 0.36, 0.04), M['banner'], 0.005)); ps.append(box(f'{P}_LedgerPg', (0.4, cy, 1.165), (0.46, 0.32, 0.012), M['crock'], 0.0))
    ps.append(cyl(f'{P}_Ink', (0.8, cy + 0.1, 1.17), 0.04, 0.07, M['dark'], 8)); ps.append(cyl(f'{P}_Quill', (0.82, cy + 0.1, 1.28), 0.006, 0.22, M['crock'], 4))
    ps.append(cyl(f'{P}_Bell', (1.6, cy, 1.18), 0.07, 0.08, M['brass'], 10, r2=0.03))
    # the pigeonholes behind the counter: a timber grid, parcels and rolled letters in the cubbies, glyph tags
    gx0, gw, rows, cols = -2.3, 4.6, 5, 8
    ps.append(box(f'{P}_PHBack', (0.0, d / 2 - 0.1, 1.7), (gw + 0.2, 0.06, 2.4), M['timber'], 0.0))
    for r in range(rows + 1): ps.append(box(f'{P}_PHRow{r}', (0.0, d / 2 - 0.32, 0.55 + r * 0.46), (gw + 0.1, 0.5, 0.04), M['timber_lt'], 0.0))
    for c in range(cols + 1): ps.append(box(f'{P}_PHCol{c}', (gx0 + c * gw / cols, d / 2 - 0.32, 1.7), (0.04, 0.5, 2.34), M['timber_lt'], 0.0))
    rnd = random.Random(5)
    for r in range(rows):
        for c in range(cols):
            x = gx0 + (c + 0.5) * gw / cols; z = 0.57 + r * 0.46
            kind = rnd.random()
            if kind < 0.45: ps.append(box(f'{P}_Pc{r}{c}', (x, d / 2 - 0.34, z + 0.12), (0.4, 0.36, 0.22 + 0.1 * rnd.random()), M['cloth2'], 0.01))
            elif kind < 0.75:
                for q in range(3): ps.append(cyl(f'{P}_Scroll{r}{c}{q}', (x - 0.12 + q * 0.12, d / 2 - 0.34, z + 0.06), 0.045, 0.4, M['crock'], 8, axis='Y'))
            if kind < 0.75: ps.append(box(f'{P}_Tag{r}{c}', (x, d / 2 - 0.58, z + 0.1), (0.1, 0.01, 0.1), M['banner'], 0.0))
    # sacks of letters and crates waiting by the door, a handcart
    for k in range(4): ps.append(sphere(f'{P}_Sack{k}', (-w / 2 + 0.6 + (k % 2) * 0.55, -d / 2 + 0.8 + (k // 2) * 0.55, 0.3), 0.28, M['straw'], (1, 0.9, 1.15)))
    for k, (x, y, z, sz) in enumerate(((w / 2 - 0.6, -0.6, 0.3, 0.6), (w / 2 - 0.6, 0.15, 0.3, 0.6), (w / 2 - 0.6, -0.25, 0.85, 0.5), (w / 2 - 1.3, -0.4, 0.25, 0.5))):
        ps.append(box(f'{P}_Crate{k}', (x, y, z), (sz, sz, sz), M['timber_lt'], 0.02))
        ps.append(box(f'{P}_CrateBand{k}', (x, y, z), (sz + 0.01, sz * 0.2, sz + 0.01), M['timber'], 0.0))
    # a map of the land on the west wall
    ps.append(box(f'{P}_MapBoard', (-w / 2 + 0.06, 0.5, 1.75), (0.04, 2.4, 1.5), M['timber'], 0.01))
    ps.append(box(f'{P}_Map', (-w / 2 + 0.09, 0.5, 1.75), (0.02, 2.2, 1.3), M['straw'], 0.0))
    for k in range(7): ps.append(box(f'{P}_MapMark{k}', (-w / 2 + 0.105, -0.4 + rnd.random() * 1.8, 1.25 + rnd.random() * 1.0), (0.01, 0.07, 0.07), M['banner'], 0.0))
    ps.append(tube(f'{P}_MapRoute', [V((-w / 2 + 0.105, -0.3 + k * 0.28, 1.4 + 0.3 * math.sin(k * 1.3))) for k in range(8)], 0.012, M['banner']))
    # a bench under the window, a rug, lamps
    ps += bench(P, (-1.8, -d / 2 + 0.6), 2.0)
    ps.append(box(f'{P}_Rug', (0.0, -0.4, 0.01), (3.4, 2.4, 0.015), M['cloth'], 0.0)); ps.append(box(f'{P}_RugIn', (0.0, -0.4, 0.02), (2.8, 1.8, 0.01), M['cloth2'], 0.0))
    ps += lamp(P, (-1.2, cy - 0.6, h - 0.2), 0.6) + lamp(P, (1.6, -0.8, h - 0.2), 0.5)
    join(ps, P)
    INT[P] = {'half': [w / 2, d / 2], 'ceil': h, 'spawn': [round(w / 2 - 4.25, 3), 0.0, round(d / 2 - 2.0, 3)], 'spawnYaw': math.pi,
              'exit': [round(w / 2 - 4.25, 3), 0, round(d / 2 - 0.3, 3)],
              'furn': [[-2.5 + k * 1.0, -cy, 0.5] for k in range(6)] + [[-w / 2 + 0.6, d / 2 - 0.8, 0.45], [-w / 2 + 1.15, d / 2 - 0.8, 0.45], [-w / 2 + 0.6, d / 2 - 1.35, 0.45],
                       [w / 2 - 0.6, 0.6, 0.4], [w / 2 - 0.6, -0.15, 0.4], [w / 2 - 1.3, 0.4, 0.35], [-1.8, d / 2 - 0.6, 0.3]],
              'lights': [[-1.2, h - 1.2, -(cy - 0.6), 6], [1.6, h - 1.0, 0.8, 5]], 'windows': [list(x) for x in WINS]}

# ---------------------------------------------------------------- build
townhouse('Town_House', M['pl_cream'], M['sh_green'], 'pretzel')
townhouse('Town_House_B', M['pl_sage'], M['sh_red'], 'key', roof=M['tiles2'])
townhouse('Town_House_C', M['pl_rose'], M['sh_blue'], 'pretzel', roof=M['slate'])
townhouse('Town_House3', M['pl_white'], M['sh_red'], 'key', storeys=3)
townhouse('Town_House3_B', M['pl_ochre'], M['sh_green'], 'mug', storeys=3, roof=M['tiles2'])
townhouse('Town_Bakery', M['pl_cream'], M['sh_blue'], 'pretzel', roof=M['tiles'], bakery=True)
clocktower(); wall_segment(); wall_tower(); gatehouse(); stall('Town_Stall', M['cloth']); stall('Town_Stall_G', M['cloth3']); lamppost(); cart(); paving(); tailor()
tavern('Town_Tavern', M['pl_ochre'], M['sh_red'])
turret('Town_Turret', M['pl_cream'], M['sh_blue'])
well(); fountain()
int_home(); int_tavern(); int_post()
print('TOWN', [o.name for o in COLL.objects], 'faces', sum(len(o.data.polygons) for o in COLL.objects))
if 'render' in ARGS:
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'CYCLES'):
        try: scene.render.engine = eng; break
        except TypeError: continue
    scene.render.resolution_x, scene.render.resolution_y = 1600, 900
    wd = bpy.data.worlds.new('W'); scene.world = wd; wd.use_nodes = True
    next(n for n in wd.node_tree.nodes if n.type == 'BACKGROUND').inputs['Color'].default_value = (0.7, 0.8, 0.9, 1)
    ld = bpy.data.lights.new('Sun', 'SUN'); ld.energy = 4.0
    so = bpy.data.objects.new('Sun', ld); scene.collection.objects.link(so); so.rotation_euler = (math.radians(50), 0, math.radians(30))
    hide = {'Int_Home', 'Int_Tavern', 'Town_Paving', 'Town_WallSeg', 'Town_WallTower', 'Town_Gate', 'Town_Cart'} | {o.name for o in bpy.data.objects if o.name.endswith('_Door')}
    for n in hide: bpy.data.objects[n].hide_render = True
    lay = {'Town_House': (-17, 0), 'Town_Tavern': (-4, 0), 'Town_Turret': (9, 0), 'Town_House_B': (18, 0), 'Town_Well': (2, -9), 'Town_Fountain': (-11, -10), 'Town_House_C': (27, 0),
           'Town_House3': (-25, 0), 'Town_Bakery': (36, 0), 'Town_Clock': (-34, 2), 'Town_Stall': (-3, -10), 'Town_LampPost': (5, -6)}
    for n, (x, y) in lay.items(): bpy.data.objects[n].location = (x, y, 0)
    gm = bpy.data.meshes.new('G'); bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=60); bm.to_mesh(gm)
    g = bpy.data.objects.new('Ground', gm); scene.collection.objects.link(g); gm.materials.append(M['cobble']); cube_uv(g, 0.4)
    cd = bpy.data.cameras.new('C'); cd.lens = 28; cam = bpy.data.objects.new('C', cd); scene.collection.objects.link(cam); scene.camera = cam
    for nm, eye, tgt in (('town', (2, -36, 9), (2, 0, 6)), ('town_close', (-6, -15, 3.5), (-4, 0, 4.5)), ('town_turret', (16, -14, 5), (9, 0, 7))):
        cam.location = V(eye); cam.rotation_euler = (V(tgt) - V(eye)).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(PREV, f'{nm}.png'); bpy.ops.render.render(write_still=True)
    for n in lay: bpy.data.objects[n].location = (0, 0, 0)
    for n in hide: bpy.data.objects[n].hide_render = False
    # the interiors, each lit by a lamp
    for o in bpy.data.objects:
        if o.name.startswith('Town_'): o.hide_render = True
    g.hide_render = True
    for n, eye, tgt, lp in (('Int_Home', (3.2, -2.6, 1.7), (-1.0, 1.5, 0.9), (0, 0, 2.2)), ('Int_Tavern', (5.0, -3.2, 1.8), (-2.0, 1.0, 1.0), (-1, 0, 2.6))):
        for o in bpy.data.objects:
            if o.name.startswith('Int_'): o.hide_render = o.name != n
        pl = bpy.data.lights.new('L', 'POINT'); pl.energy = 400; plo = bpy.data.objects.new('L', pl); scene.collection.objects.link(plo); plo.location = lp
        cd.lens = 16; cam.location = V(eye); cam.rotation_euler = (V(tgt) - V(eye)).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(PREV, f'{n.lower()}.png'); bpy.ops.render.render(write_still=True)
        bpy.data.objects.remove(plo)
    for o in bpy.data.objects: o.hide_render = False
    bpy.data.objects.remove(g)
if 'export' in ARGS:
    bpy.ops.object.select_all(action='DESELECT')
    for o in COLL.objects: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
                              export_animations=False, export_lights=False, export_cameras=False, export_image_format='AUTO')
    FOOT['Town_House_C']['interior'] = 'Int_Post'      # the rose house with blue shutters is the parcel house
    with open(OUT.replace('.glb', '.json'), 'w') as f: json.dump({'houses': FOOT, 'interiors': INT}, f)
    print('EXPORTED', OUT, round(os.path.getsize(OUT) / 1e6, 2), 'MB')
