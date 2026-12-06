"""
Fairway - swords and staffs, built from code, with their scabbards and a rack to take them from.

  Sword_Wayfarer   a longsword: a faceted double-edged blade with a fuller, a crossguard with curled quillons,
                   a leather-wrapped grip, a wheel pommel set with a stone
  Sword_Dune       a desert sabre: a curved single-edged blade that widens toward the tip, a brass guard,
                   a wooden grip with brass bands, a red tassel
  Sword_Warden     a long blade etched with runes that glow, a broad guard with a stone at its heart, a long grip
  Staff_Wanderer   gnarled wood, leather wraps and brass bands, a fork at the head clasping a glowing crystal,
                   beads hanging on a cord
  Staff_Sun        straight dark wood with brass caps, an iron spiral cage at the head holding an amber orb,
                   rings hanging from it
  Scabbard_*       leather scabbards with brass throats and chapes (the game hangs them at the hip)
  Weapon_Rack      a wooden rack with a place for each
Frame: the hand's grip at the origin, blade / staff head along +Z (three: +Y). public/models/weapons.glb + .json
Run: /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/weapons.py -- export render
"""
import bpy, bmesh, math, os, sys, json
from mathutils import Vector as V, Matrix, noise

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['export', 'render']
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'models', 'weapons.glb')
PREV = os.path.join(ROOT, 'blender', 'preview')
TAU = math.tau
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def mat(name, col, rough, metal=0.0, emit=None, strength=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    c = tuple(int(col[i:i + 2], 16) / 255 for i in (1, 3, 5))
    c = tuple(x ** 2.2 for x in c)
    b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if emit:
        e = tuple((int(emit[i:i + 2], 16) / 255) ** 2.2 for i in (1, 3, 5))
        b.inputs['Emission Color'].default_value = (*e, 1); b.inputs['Emission Strength'].default_value = strength
    return m
M = {'steel': mat('Weapon Steel', '#cfd5da', 0.3, 1.0), 'edge': mat('Weapon Edge', '#f6f8fa', 0.07, 1.0), 'fuller': mat('Weapon Fuller', '#8d949b', 0.42, 1.0), 'mark': mat('Weapon Maker Mark', '#b8873a', 0.3, 1.0), 'dark': mat('Weapon Dark Steel', '#4a4f55', 0.35, 0.9),
     'brass': mat('Weapon Brass', '#c99a4a', 0.3, 1.0), 'leather': mat('Weapon Leather', '#5a3420', 0.65), 'leather2': mat('Weapon Leather Dark', '#2e1d13', 0.6),
     'wood': mat('Weapon Wood', '#6b4627', 0.7), 'wood_dk': mat('Weapon Wood Dark', '#3a2617', 0.6), 'cord': mat('Weapon Cord', '#a8402f', 0.9),
     'gem': mat('Weapon Gem', '#6fd3ff', 0.05, 0.0, '#3fb6ff', 3.0), 'rune': mat('Weapon Rune', '#9fe8ff', 0.2, 0.0, '#5fd8ff', 6.0),
     'crystal': mat('Weapon Crystal', '#7ff0dc', 0.05, 0.0, '#3fe0c4', 4.0), 'orb': mat('Weapon Orb', '#ffc46a', 0.1, 0.0, '#ffa63a', 5.0),
     'bead': mat('Weapon Bead', '#d8c9a8', 0.5), 'gem_red': mat('Weapon Gem Red', '#d2412f', 0.08, 0.0, '#b02010', 1.5),
     'hamon': mat('Weapon Hamon', '#f2f4f6', 0.12, 0.85), 'ember': mat('Weapon Ember', '#ff8a3a', 0.3, 0.0, '#ff6a1a', 6.0),
     'glass': mat('Weapon Glass Thorn', '#9ff0ff', 0.04, 0.0, '#4fd0ff', 2.2), 'silver': mat('Weapon Silver', '#dfe3e8', 0.2, 1.0),
     'black': mat('Weapon Blackened Steel', '#26282c', 0.35, 0.85), 'silk': mat('Weapon Silk Wrap', '#2a3a6a', 0.7), 'gold': mat('Weapon Gold', '#e2b24c', 0.25, 1.0)}

PARTS = {}
def obj(name, bm, m, smooth=True):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(m)
    for p in me.polygons: p.use_smooth = smooth
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o); return o
def loft(rings, m, closed=True, cap0=None, cap1=None, smooth=True):
    bm = bmesh.new(); vs = [[bm.verts.new(p) for p in r] for r in rings]; n = len(rings[0])
    for i in range(len(vs) - 1):
        for j in range(n if closed else n - 1):
            j2 = (j + 1) % n; bm.faces.new((vs[i][j], vs[i][j2], vs[i + 1][j2], vs[i + 1][j]))
    for cap, row in ((cap0, vs[0]), (cap1, vs[-1])):
        if cap is None: continue
        if cap == 'flat': bm.faces.new(row)
        else:
            t = bm.verts.new(cap)
            for j in range(n): bm.faces.new((row[j], row[(j + 1) % n], t))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj('part', bm, m, smooth)
def cyl(c, r, h, m, segs=12, r2=None, axis='Z'):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=h)
    if axis == 'X': bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'))
    if axis == 'Y': bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'))
    for v in bm.verts: v.co += V(c)
    return obj('part', bm, m)
def sphere(c, r, m, sc=(1, 1, 1), segs=12, rings=8):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=r)
    for v in bm.verts: v.co = V((v.co.x * sc[0], v.co.y * sc[1], v.co.z * sc[2])) + V(c)
    return obj('part', bm, m)
def tube(pts, r, m, sides=8, rfun=None):
    pts = [V(p) for p in pts]; rings = []
    for i, c in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized(); a = t.orthogonal().normalized(); b = t.cross(a)
        rr = rfun(i / (len(pts) - 1)) if rfun else r
        rings.append([c + (a * math.cos(q / sides * TAU) + b * math.sin(q / sides * TAU)) * rr for q in range(sides)])
    return loft(rings, m, True, 'flat', 'flat')
def torus(c, R, r, m, axis='Z', segs=20, sides=8):
    pts = [V((math.cos(a) * R, math.sin(a) * R, 0)) for a in [k / segs * TAU for k in range(segs + 1)]]
    o = tube(pts, r, m, sides)
    rot = {'Z': Matrix.Identity(3), 'X': Matrix.Rotation(math.pi / 2, 3, 'Y'), 'Y': Matrix.Rotation(math.pi / 2, 3, 'X')}[axis]
    for v in o.data.vertices: v.co = rot @ v.co + V(c)
    return o
def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = name; o.data.name = name; return o

def blade(L, w0, w1, t, fuller=0.0, curve=0.0, single=False, widen=0.0, z0=0.0, tip=0.12, m=None, wave=0.0, edge=None):
    """a faceted blade from z0 up L long: width w0 at the guard to w1 before the point, thickness t; a fuller
    (groove) down the middle; curve bends it (a sabre); single-edged = a thick back; widen = a belly near the tip"""
    rings, n = [], 26
    for k in range(n + 1):
        u = k / n
        zt = z0 + L * u
        w = (w0 + (w1 - w0) * u) * (1 + widen * math.sin(math.pi * min(1, u / 0.85)) * u)
        if u > 1 - tip: w *= max(0.02, (1 - u) / tip) ** 0.85
        if wave: w *= 1 + wave * math.sin(u * 9 * math.pi) * (1 - u) * min(1, u * 6)     # a flamberge's waving edge
        th = t * (1 - 0.65 * u ** 1.2)                       # distal taper: thick at the guard, thin and keen at the point
        f = fuller * (1 if 0.04 < u < 0.7 else 0) * th * 0.55
        off = curve * (u * u) * L            # the sabre's sweep toward its back
        if single:
            pts = [(w / 2, 0), (w * 0.15, th * 0.5), (-w / 2, th * 0.5), (-w / 2, -th * 0.5), (w * 0.15, -th * 0.5)]
        else:
            pts = [(w / 2, 0), (w * 0.22, th / 2), (w * 0.06, th / 2 - f), (-w * 0.06, th / 2 - f), (-w * 0.22, th / 2),
                   (-w / 2, 0), (-w * 0.22, -th / 2), (-w * 0.06, -th / 2 + f), (w * 0.06, -th / 2 + f), (w * 0.22, -th / 2)]
        rings.append([V((x - off, y, zt)) for x, y in pts])
    tipp = rings[-1][0].lerp(rings[-1][len(rings[-1]) // 2], 0.5) + V((0, 0, 0.004))
    out = loft(rings, m or M['steel'], True, 'flat', tipp, smooth=False)
    extra = []
    if fuller and not single:
        # the fuller: a darker satin groove down both faces, and a maker's mark at its foot
        for side in (1, -1):
            fr = []
            for k in range(n + 1):
                u = k / n
                if not (0.05 < u < 0.69): continue
                zt = z0 + L * u; w = (w0 + (w1 - w0) * u); th = t * (1 - 0.65 * u ** 1.2); f = fuller * th * 0.55
                y = side * (th / 2 - f + 0.0003)
                fr.append([V((-w * 0.055, y, zt)), V((w * 0.055, y, zt))])
            if len(fr) > 1: extra.append(loft(fr, M['fuller'], False, None, None, smooth=False))
            extra.append(sphere((0, side * (t * 0.5 - 0.0002), z0 + L * 0.035), w0 * 0.09, M['mark'], (1, 0.15, 1), 8, 5))
    if edge:
        # a polished edge (or a sabre's hamon): a thin strip just proud of the cutting edge's bevel
        er = [[r[0] + V((0, 0, 0)) + V((0.0, 0.0011, 0)), r[0].lerp(r[1], 0.55) + V((0, 0.0011, 0)), r[0].lerp(r[-1], 0.55) + V((0, -0.0011, 0))] for r in rings[:-1]]
        ob = loft(er, edge, True, None, None, smooth=False)
        return [out, ob] + extra
    return [out] + extra if extra else out
def grip_wrap(z0, z1, r, m, turns=7):
    """a grip wrapped in a spiral of leather: a core and the raised wrap"""
    core = cyl((0, 0, (z0 + z1) / 2), r, z1 - z0, M['wood_dk'], 10)
    pts = [V((math.cos(a) * r, math.sin(a) * r, z0 + (z1 - z0) * a / (turns * TAU))) for a in [k / 60 * turns * TAU for k in range(61)]]
    return [core, tube(pts, r * 0.32, m, 6)]

FOOT = {}
def wayfarer():
    ps = blade(0.84, 0.05, 0.04, 0.01, fuller=1.0, z0=0.12, edge=M['edge'])
    ps.append(cyl((0, 0, 0.115), 0.028, 0.03, M['steel'], 8, r2=0.02))                    # the ricasso collar
    # the crossguard, curling down at the ends
    gp = [V((x, 0, 0.1 + 0.012 * (abs(x) / 0.11) ** 2)) for x in [-0.11 + 0.22 * k / 12 for k in range(13)]]
    ps.append(tube(gp, 0.009, M['dark'], 8, rfun=lambda u: 0.007 + 0.007 * math.sin(math.pi * u)))
    for s in (-1, 1):
        ps.append(tube([V((s * (0.11 + 0.018 * math.sin(a)), 0, 0.112 - 0.018 * (1 - math.cos(a)))) for a in [k / 8 * math.pi for k in range(9)]], 0.006, M['dark'], 6))
        ps.append(sphere((s * 0.11, 0, 0.076), 0.009, M['brass'], segs=8, rings=6))
    ps.append(sphere((0, 0, 0.1), 0.018, M['brass'], (1, 0.6, 1.2), 10, 6))
    ps += grip_wrap(-0.08, 0.085, 0.015, M['leather'])
    ps.append(cyl((0, 0, -0.085), 0.019, 0.012, M['brass'], 10))
    # the wheel pommel with its stone
    ps.append(cyl((0, 0, -0.115), 0.028, 0.022, M['dark'], 14, axis='Y'))
    ps.append(torus((0, 0, -0.115), 0.028, 0.006, M['brass'], 'Y', 18, 6))
    for s in (-1, 1): ps.append(sphere((0, s * 0.012, -0.115), 0.011, M['gem_red'], (1, 0.5, 1), 10, 6))
    join(ps, 'Sword_Wayfarer'); FOOT['Sword_Wayfarer'] = {'kind': 'sword', 'len': 0.96, 'name': "Wayfarer's Blade", 'tip': [0, 0.96, 0]}
def dune():
    ps = blade(0.74, 0.04, 0.05, 0.011, curve=0.16, single=True, widen=0.35, z0=0.1, tip=0.2, edge=M['hamon'])
    ps.append(cyl((0, 0, 0.09), 0.03, 0.016, M['brass'], 14, r2=0.026))
    gp = [V((x, 0, 0.085 - 0.02 * x)) for x in [-0.075 + 0.15 * k / 8 for k in range(9)]]
    ps.append(tube(gp, 0.008, M['brass'], 8, rfun=lambda u: 0.006 + 0.006 * math.sin(math.pi * u)))
    for s in (-1, 1): ps.append(sphere((s * 0.075, 0, 0.085 - 0.02 * s * 0.075), 0.011, M['brass'], segs=8, rings=6))
    # the knuckle bow
    ps.append(tube([V((0.07 + 0.02 * math.sin(a), 0, 0.08 - 0.17 * a / math.pi)) for a in [k / 10 * math.pi for k in range(11)]], 0.0055, M['brass'], 6))
    ps.append(cyl((0, 0, 0.0), 0.016, 0.16, M['wood'], 10, r2=0.014))
    for z in (-0.06, 0.0, 0.06): ps.append(torus((0, 0, z), 0.0165, 0.0035, M['brass'], 'Z', 14, 5))
    ps.append(sphere((0, 0, -0.095), 0.022, M['brass'], (1, 1, 1.3), 12, 8))
    ps.append(tube([V((0, 0, -0.11)), V((0.01, 0.005, -0.15)), V((0.0, 0.01, -0.21))], 0.004, M['cord'], 5))
    for k in range(5): ps.append(tube([V((0.0, 0.01, -0.21)), V((0.012 * math.cos(k * 1.3), 0.01 + 0.012 * math.sin(k * 1.3), -0.27))], 0.003, M['cord'], 4))
    join(ps, 'Sword_Dune'); FOOT['Sword_Dune'] = {'kind': 'sword', 'len': 0.84, 'name': 'Dune Sabre', 'tip': [-0.12, 0.84, 0]}
def warden():
    L = 1.02
    ps = blade(L, 0.062, 0.05, 0.012, fuller=1.0, z0=0.16, tip=0.1, edge=M['edge'])
    # runes etched down the fuller, glowing
    for side in (-1, 1):
        for k in range(7):
            z = 0.24 + k * 0.1
            ys = side * 0.0045
            for (a, b) in (((-0.008, 0), (0.008, 0.03)), ((0.008, 0.0), (-0.004, 0.035)), ((-0.006, 0.02), (0.008, 0.02))):
                p0, p1 = V((a[0], ys, z + a[1])), V((b[0], ys, z + b[1]))
                ps.append(tube([p0, p1], 0.0022, M['rune'], 4))
    # the broad guard with a stone at its heart, flared ends
    for s in (-1, 1):
        ps.append(loft([[V((s * x, y, 0.15 + zz)) for (y, zz) in ((-0.014, -0.012), (0.014, -0.012), (0.014, 0.012), (-0.014, 0.012))] for x in (0.0, 0.06, 0.12, 0.15)], M['dark'], True, 'flat', 'flat', smooth=False))
        ps.append(sphere((s * 0.155, 0, 0.15), 0.016, M['brass'], (1, 1, 1.4), 10, 6))
    ps.append(sphere((0, 0, 0.15), 0.026, M['brass'], (1.2, 0.8, 1.3), 12, 8))
    for s in (-1, 1): ps.append(sphere((0, s * 0.018, 0.15), 0.014, M['gem'], (1, 0.5, 1), 10, 6))
    ps += grip_wrap(-0.13, 0.135, 0.017, M['leather2'], 10)
    ps.append(cyl((0, 0, 0.0), 0.0195, 0.03, M['brass'], 12))
    ps.append(sphere((0, 0, -0.16), 0.03, M['dark'], (1, 1, 1.25), 12, 8))
    ps.append(cyl((0, 0, -0.195), 0.012, 0.03, M['brass'], 8, r2=0.004))
    join(ps, 'Sword_Warden'); FOOT['Sword_Warden'] = {'kind': 'sword', 'len': 1.2, 'name': "Warden's Edge", 'tip': [0, 1.18, 0], 'glow': '#5fd8ff'}
def moonfang():
    """a long curved single-edged blade with a pale wave along its edge, a pierced round guard, a silk-wrapped
    grip in diamonds, a gold collar and a tassel"""
    ps = blade(0.82, 0.034, 0.03, 0.009, curve=0.07, single=True, z0=0.11, tip=0.1, edge=M['hamon'])
    ps = ps if isinstance(ps, list) else [ps]
    ps.append(cyl((0, 0, 0.1), 0.017, 0.035, M['gold'], 10, r2=0.015))
    # the tsuba: a round plate with four crescent piercings and a raised rim
    ps.append(cyl((0, 0, 0.078), 0.048, 0.008, M['black'], 24))
    ps.append(torus((0, 0, 0.078), 0.048, 0.003, M['gold'], 'Z', 24, 5))
    for k in range(4):
        a = k / 4 * TAU + 0.4
        ps.append(cyl((math.cos(a) * 0.03, math.sin(a) * 0.03, 0.083), 0.008, 0.004, M['gold'], 8))
    ps.append(cyl((0, 0, -0.03), 0.015, 0.2, M['bead'], 10, r2=0.014))
    # the diamond wrap: two counter-spirals of silk
    for d in (1, -1):
        pts = [V((math.cos(d * a) * 0.0158, math.sin(d * a) * 0.0158, -0.125 + 0.2 * a / (6 * TAU))) for a in [k / 70 * 6 * TAU for k in range(71)]]
        ps.append(tube(pts, 0.0042, M['silk'], 5))
    ps.append(cyl((0, 0, -0.135), 0.017, 0.022, M['gold'], 10))
    ps.append(tube([V((0, 0, -0.145)), V((0.01, 0.004, -0.19)), V((0.004, 0.012, -0.25))], 0.0035, M['cord'], 5))
    for k in range(6): ps.append(tube([V((0.004, 0.012, -0.25)), V((0.012 * math.cos(k), 0.012 + 0.012 * math.sin(k), -0.32))], 0.0028, M['cord'], 4))
    join(ps, 'Sword_Moon'); FOOT['Sword_Moon'] = {'kind': 'sword', 'len': 0.93, 'name': 'Moonfang', 'tip': [-0.06, 0.93, 0], 'speed': 1.25, 'glow': '#dfe8ff'}
def emberbrand():
    """a two-handed greatsword: a long flame-waved blade of blackened steel with a glowing ember inlay down its
    middle, a spiked guard, a long grip, a heavy pommel"""
    L = 1.18
    ps = blade(L, 0.08, 0.06, 0.016, fuller=0.0, z0=0.2, tip=0.09, m=M['black'], wave=0.12, edge=M['steel'])
    ps = ps if isinstance(ps, list) else [ps]
    # the inlay: a glowing seam down the middle with branches like cracks in cooling metal
    for side in (-1, 1):
        ys = side * 0.0072
        pts = [V((0.004 * math.sin(k * 1.7), ys, 0.26 + k * 0.04)) for k in range(24)]
        ps.append(tube(pts, 0.0035, M['ember'], 4))
        for k in range(6):
            z = 0.32 + k * 0.15; d = 1 if k % 2 else -1
            ps.append(tube([V((0.002, ys, z)), V((d * 0.016, ys, z + 0.03)), V((d * 0.022, ys, z + 0.05))], 0.0022, M['ember'], 4))
    # the guard: wings swept toward the blade, spikes, a skull-plate of gold
    for s_ in (-1, 1):
        ps.append(tube([V((s_ * x, 0, 0.19 + 0.06 * (x / 0.16) ** 2)) for x in [0.0, 0.05, 0.1, 0.14, 0.17]], 0.012, M['black'], 8, rfun=lambda u: 0.016 - 0.011 * u))
        ps.append(cyl((s_ * 0.175, 0, 0.26), 0.007, 0.06, M['gold'], 6, r2=0.0005))
    ps.append(sphere((0, 0, 0.19), 0.03, M['gold'], (1.3, 0.7, 1.0), 12, 8))
    ps.append(sphere((0, 0.02, 0.19), 0.012, M['ember'], (1, 0.5, 1), 10, 6)); ps.append(sphere((0, -0.02, 0.19), 0.012, M['ember'], (1, 0.5, 1), 10, 6))
    ps += grip_wrap(-0.2, 0.17, 0.019, M['leather2'], 12)
    for z in (-0.02, 0.06): ps.append(torus((0, 0, z), 0.02, 0.004, M['gold'], 'Z', 14, 5))
    ps.append(sphere((0, 0, -0.24), 0.038, M['black'], (1, 1, 1.2), 12, 8))
    ps.append(cyl((0, 0, -0.285), 0.012, 0.04, M['gold'], 8, r2=0.003))
    join(ps, 'Sword_Ember'); FOOT['Sword_Ember'] = {'kind': 'great', 'len': 1.38, 'name': 'Emberbrand', 'tip': [0, 1.38, 0], 'speed': 0.8, 'glow': '#ff8a3a', 'element': 'fire', 'back': True}
def glassthorn():
    """a blade of clear blue crystal grown from a silver hilt: faceted, narrow, a thorn of glass at the guard"""
    ps = [blade(0.8, 0.038, 0.03, 0.012, z0=0.12, tip=0.22, m=M['glass'])]
    for k in range(5):
        a = k / 5 * TAU
        ps.append(cyl((math.cos(a) * 0.012, math.sin(a) * 0.006, 0.14 + 0.02 * k), 0.006, 0.07, M['glass'], 5, r2=0.0005))
    gp = [V((x, 0, 0.105 + 0.03 * math.sin(abs(x) / 0.09 * math.pi * 0.5))) for x in [-0.09 + 0.18 * k / 12 for k in range(13)]]
    ps.append(tube(gp, 0.006, M['silver'], 8, rfun=lambda u: 0.004 + 0.005 * math.sin(math.pi * u)))
    for s_ in (-1, 1): ps.append(sphere((s_ * 0.09, 0, 0.135), 0.01, M['glass'], (1, 1, 1.6), 8, 6))
    ps.append(sphere((0, 0, 0.105), 0.017, M['silver'], (1.2, 0.7, 1), 10, 6))
    ps += grip_wrap(-0.075, 0.09, 0.0145, M['silver'], 9)
    ps.append(sphere((0, 0, -0.1), 0.022, M['glass'], (1, 1, 1.5), 8, 6))
    join(ps, 'Sword_Glass'); FOOT['Sword_Glass'] = {'kind': 'sword', 'len': 0.92, 'name': 'Glass Thorn', 'tip': [0, 0.92, 0], 'speed': 1.1, 'glow': '#7fe0ff', 'element': 'frost'}
def wanderer():
    # gnarled wood from -1.1 to +0.62, held at the origin
    pts = [V((0.012 * noise.noise(V((0, 0, z * 3))), 0.012 * noise.noise(V((5, 0, z * 3))), z)) for z in [-1.1 + 1.72 * k / 30 for k in range(31)]]
    ps = [tube(pts, 0.02, M['wood'], 9, rfun=lambda u: 0.018 + 0.004 * math.sin(u * 23) ** 2 + 0.006 * u)]
    for z in (-0.05, 0.06):
        ps.append(cyl((0, 0, z), 0.024, 0.07, M['leather'], 10))
    for z in (-1.08, 0.12, 0.45): ps.append(torus((0, 0, z), 0.023, 0.005, M['brass'], 'Z', 14, 5))
    # the fork: three tines curling round the crystal
    top = 0.62
    for k in range(3):
        a = k / 3 * TAU
        ps.append(tube([V((math.cos(a) * r, math.sin(a) * r, top + h)) for (r, h) in ((0.012, 0), (0.04, 0.05), (0.05, 0.11), (0.035, 0.17), (0.012, 0.2))], 0.008, M['wood_dk'], 6, rfun=lambda u: 0.011 - 0.007 * u))
    ps.append(sphere((0, 0, top + 0.11), 0.034, M['crystal'], (1, 1, 1.9), 6, 4))
    # beads on a cord
    cord = [V((0.022, 0, 0.5)), V((0.04, 0.01, 0.42)), V((0.045, 0.012, 0.33))]
    ps.append(tube(cord, 0.0025, M['cord'], 4))
    for k, z in enumerate((0.38, 0.35, 0.32)): ps.append(sphere((0.045, 0.012, z), 0.009, M['bead'] if k != 1 else M['gem_red'], segs=8, rings=5))
    join(ps, 'Staff_Wanderer'); FOOT['Staff_Wanderer'] = {'kind': 'staff', 'len': 0.85, 'name': "Wanderer's Staff", 'tip': [0, 0.75, 0], 'glow': '#3fe0c4', 'butt': -1.1}
def sunrod():
    ps = [cyl((0, 0, -0.24), 0.018, 1.7, M['wood_dk'], 10, r2=0.016)]
    ps.append(cyl((0, 0, -1.09), 0.02, 0.03, M['brass'], 10, r2=0.012))
    for z in (-0.6, -0.05, 0.05, 0.52): ps.append(torus((0, 0, z), 0.019, 0.005, M['brass'], 'Z', 14, 5))
    ps.append(cyl((0, 0, 0.0), 0.022, 0.08, M['leather2'], 10))
    ps.append(cyl((0, 0, 0.6), 0.024, 0.04, M['brass'], 12, r2=0.03))
    # the spiral cage and the orb
    sp = [V((math.cos(a) * (0.045 + 0.015 * math.sin(a * 0.5)), math.sin(a) * (0.045 + 0.015 * math.sin(a * 0.5)), 0.62 + 0.16 * a / (3 * TAU))) for a in [k / 60 * 3 * TAU for k in range(61)]]
    ps.append(tube(sp, 0.005, M['dark'], 6))
    ps.append(sphere((0, 0, 0.71), 0.042, M['orb'], segs=14, rings=10))
    ps.append(cyl((0, 0, 0.8), 0.012, 0.04, M['brass'], 8, r2=0.003))
    for k in range(3):
        a = k / 3 * TAU + 0.5
        ps.append(torus((math.cos(a) * 0.05, math.sin(a) * 0.05, 0.6), 0.018, 0.003, M['brass'], 'X' if k % 2 else 'Y', 14, 4))
    join(ps, 'Staff_Sun'); FOOT['Staff_Sun'] = {'kind': 'staff', 'len': 0.85, 'name': 'Sunrod', 'tip': [0, 0.72, 0], 'glow': '#ffa63a', 'butt': -1.1}
def scabbard(name, L, w, curve=0.0):
    rings = []
    for k in range(13):
        u = k / 12; z = -L * u
        ww = w * (1 - 0.35 * u) + 0.012
        off = -curve * u * u * L
        rings.append([V((off + math.cos(a) * ww / 2, math.sin(a) * 0.014, z)) for a in [q / 10 * TAU for q in range(10)]])
    ps = [loft(rings, M['leather2'], True, 'flat', rings[-1][0].lerp(rings[-1][5], 0.5) + V((0, 0, -0.02)))]
    ps.append(cyl((0, 0, -0.03), w / 2 + 0.014, 0.06, M['brass'], 10))
    ps[-1].scale = (1, 0.45, 1)
    ps.append(cyl((-curve * L, 0, -L + 0.06), w * 0.35 + 0.01, 0.1, M['brass'], 10, r2=0.004))
    ps[-1].scale = (1, 0.5, 1)
    for z in (-0.12, -0.3): ps.append(torus((-curve * (abs(z) / L) ** 2 * L, 0, z), w / 2 + 0.014, 0.004, M['brass'], 'Z', 12, 4))
    for o in ps: bpy.context.view_layer.objects.active = o; o.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    join(ps, name)
def rack():
    ps = [cyl((0, -0.25, 0.04), 0.03, 0.08, M['wood_dk'], 8)]
    for s in (-1, 1):
        ps.append(cyl((s * 1.55, 0, 0.75), 0.04, 1.5, M['wood'], 8))
        ps.append(cyl((s * 1.55, 0, 0.03), 0.12, 0.06, M['wood_dk'], 10))
    for z in (0.35, 1.25):
        bar = cyl((0, 0, z), 0.03, 1.9, M['wood'], 8, axis='X')
    ps.append(cyl((0, 0, 1.45), 0.035, 3.25, M['wood'], 8, axis='X'))
    ps.append(cyl((0, 0, 0.25), 0.03, 3.1, M['wood'], 8, axis='X'))
    for k in range(8):
        x = -1.26 + k * 0.36
        ps.append(cyl((x, 0.06, 1.3), 0.012, 0.12, M['brass'], 6, axis='Y'))
        ps.append(cyl((x, 0.04, 0.3), 0.04, 0.05, M['wood_dk'], 8, axis='Y'))
    ps.append(loft([[V((x, 0.04, 1.55 + z)) for (x, z) in ((-0.3, 0), (0.3, 0), (0.3, 0.14), (-0.3, 0.14))], [V((x, 0.06, 1.55 + z)) for (x, z) in ((-0.3, 0), (0.3, 0), (0.3, 0.14), (-0.3, 0.14))]], M['wood_dk'], True, 'flat', 'flat', smooth=False))
    join(ps, 'Weapon_Rack')

wayfarer(); dune(); warden(); moonfang(); emberbrand(); glassthorn(); wanderer(); sunrod()
scabbard('Scabbard_Wayfarer', 0.86, 0.05); scabbard('Scabbard_Dune', 0.78, 0.055, 0.15); scabbard('Scabbard_Warden', 1.06, 0.064)
scabbard('Scabbard_Moon', 0.86, 0.04, 0.07); scabbard('Scabbard_Glass', 0.84, 0.045)
rack()
for o in list(scene.objects):
    if o.name.startswith('part'): bpy.data.objects.remove(o)
print('WEAPONS', [(o.name, len(o.data.polygons)) for o in scene.objects])
if 'render' in ARGS:
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'CYCLES'):
        try: scene.render.engine = eng; break
        except TypeError: continue
    scene.render.resolution_x, scene.render.resolution_y = 1600, 900
    wd = bpy.data.worlds.new('W'); scene.world = wd; wd.use_nodes = True
    next(n for n in wd.node_tree.nodes if n.type == 'BACKGROUND').inputs['Color'].default_value = (0.25, 0.22, 0.2, 1)
    ld = bpy.data.lights.new('Sun', 'SUN'); ld.energy = 4.0
    so = bpy.data.objects.new('Sun', ld); scene.collection.objects.link(so); so.rotation_euler = (math.radians(40), math.radians(20), math.radians(30))
    xs = {'Sword_Wayfarer': -0.9, 'Sword_Dune': -0.65, 'Sword_Warden': -0.4, 'Sword_Moon': -0.15, 'Sword_Ember': 0.12, 'Sword_Glass': 0.4, 'Staff_Wanderer': 0.62, 'Staff_Sun': 0.82, 'Scabbard_Wayfarer': 1.0, 'Scabbard_Dune': 1.12, 'Scabbard_Warden': 1.24}
    for n, x in xs.items(): bpy.data.objects[n].location = (x, 0, 0.0 if n.startswith(('Staff', 'Scab')) else -0.1)
    bpy.data.objects['Weapon_Rack'].hide_render = True
    cd = bpy.data.cameras.new('C'); cd.lens = 50; cam = bpy.data.objects.new('C', cd); scene.collection.objects.link(cam); scene.camera = cam
    for nm, eye, tgt in (('weapons', (0.1, -3.0, 0.3), (0.1, 0, 0.25)), ('weapons_hilts', (-0.4, -1.1, 0.15), (-0.4, 0, 0.1)), ('weapons_new', (0.12, -1.1, 0.35), (0.12, 0, 0.35))):
        cam.location = V(eye); cam.rotation_euler = (V(tgt) - V(eye)).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(PREV, f'{nm}.png'); bpy.ops.render.render(write_still=True)
    for n in xs: bpy.data.objects[n].location = (0, 0, 0)
    bpy.data.objects['Weapon_Rack'].hide_render = False
if 'export' in ARGS:
    bpy.ops.object.select_all(action='DESELECT')
    for o in scene.objects:
        if o.type == 'MESH': o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=False, export_animations=False)
    with open(OUT.replace('.glb', '.json'), 'w') as f: json.dump(FOOT, f)
    print('EXPORTED', OUT, round(os.path.getsize(OUT) / 1e6, 2), 'MB')
