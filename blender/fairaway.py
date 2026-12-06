"""
Fairway - the Fairaway wanderer: the sculpt (blender/src/fairawaycharacter.glb) painted in flat colours, rigged on the
traveler's skeleton (same bones, same clips, so the game drives it exactly like the traveler) and given the
traveler's backpack (frame, bag, bedroll, map tube, cup, lantern, shoulder straps).

Run headless:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/fairaway.py -- [export] [render] [poses] [save]

-> public/models/fairaway.glb, previews blender/preview/fair_*.png
Regions and colours live in blender/fairaway_paint.py.
"""
import bpy, bmesh, math, os, sys
from mathutils import Vector as V

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['export', 'render']

# ---------------------------------------------------------------- the traveler: skeleton, pack builder, clips, exporter
sys.argv = [sys.argv[0], '--']                     # build only, no export or renders
ns = {'__file__': os.path.join(HERE, 'traveler.py'), '__name__': 'traveler'}
exec(compile(open(ns['__file__']).read(), ns['__file__'], 'exec'), ns)
import fairaway_paint as FP

arm = ns['arm']
CLOAK_KEYS = ('capelet', 'cloak', 'mantle', 'grand')
cloaks = {k: ns['cloak_meshes'][k] for k in CLOAK_KEYS}
for k, ob in [('body', ns['body'])] + [(k, o) for k, o in ns['cloak_meshes'].items() if k not in CLOAK_KEYS]:
    bpy.data.objects.remove(ob, do_unlink=True)
for ob in list(bpy.data.objects):
    if ob.type == 'MESH' and ob.parent is None and ob.name not in ('ground',) and ob not in cloaks.values(): bpy.data.objects.remove(ob, do_unlink=True)

# ---------------------------------------------------------------- the skeleton fitted to the sculpt
# the sculpt stands wider and its boots are taller: knees, ankles and feet move out to where its legs are; the arms
# only settle a touch (the traveler's were already where its sleeves are)
FIT = {}
for s, L in ((1, 'L'), (-1, 'R')):
    FIT[f'thigh.{L}'] = ((s * 0.096, 0.0, 0.93), (s * 0.138, 0.0, 0.50))
    FIT[f'shin.{L}'] = ((s * 0.138, 0.0, 0.50), (s * 0.172, 0.035, 0.112))
    FIT[f'foot.{L}'] = ((s * 0.172, 0.035, 0.112), (s * 0.18, -0.085, 0.035))
    FIT[f'toe.{L}'] = ((s * 0.18, -0.085, 0.035), (s * 0.185, -0.16, 0.03))
    FIT[f'upper_arm.{L}'] = ((s * 0.188, 0.02, 1.428), (s * 0.262, 0.04, 1.13))
    FIT[f'forearm.{L}'] = ((s * 0.262, 0.04, 1.13), (s * 0.274, -0.005, 0.935))
    FIT[f'hand.{L}'] = ((s * 0.274, -0.005, 0.935), (s * 0.272, -0.01, 0.77))
# the pack sits closer: the sculpt's back is flatter than the coat and capelet were
PACK_DY = -0.025
for n in ('pack', 'lantern'):
    h, t = ns['B'][n][0], ns['B'][n][1]
    FIT[n] = (tuple(h + V((0, PACK_DY, 0))), tuple(t + V((0, PACK_DY, 0))))

bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for n, (h, t) in FIT.items():
    eb = arm.data.edit_bones[n]
    eb.head, eb.tail = V(h), V(t)
    d = (eb.tail - eb.head).normalized()
    eb.align_roll(V((0, -1, 0)) if abs(d.z) > 0.6 or abs(d.x) > 0.6 else V((0, 0, 1)))
# fingers: one curl bone for the four fingers (knuckles to tips) and one for the thumb, per hand
for s_, L in ((1, 'L'), (-1, 'R')):
    hb = arm.data.edit_bones[f'hand.{L}']
    for n, h, t in ((f'fingers.{L}', (s_ * 0.273, -0.008, 0.862), (s_ * 0.272, -0.01, 0.77)),
                    (f'thumb.{L}', (s_ * 0.262, -0.03, 0.905), (s_ * 0.255, -0.07, 0.86))):
        eb = arm.data.edit_bones.new(n); eb.head, eb.tail = V(h), V(t); eb.parent = hb; eb.use_deform = True
        eb.align_roll(V((0, -1, 0)))
bpy.ops.object.mode_set(mode='OBJECT')
BH = {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in arm.data.bones}

# ---------------------------------------------------------------- the body
body = FP.load_sculpt()
regions = FP.paint(body)
print('FAIRAWAY regions', {r: regions.count(r) for r in sorted(set(regions))})

# ---------------------------------------------------------------- the traveler's cloaks, fitted over the sculpt
# (the collar goes: the cowl is there; whatever lies under the cowl stays hidden under it; the back comes in with the
# pack; everything else is lifted just clear of the clothes)
body_bvh0 = ns['bvh_of'](body)
for k, ob in cloaks.items():
    me_c = ob.data
    bm = bmesh.new(); bm.from_mesh(me_c)
    collar = [v for v in bm.verts if v.co.z > 1.462 and math.hypot(v.co.x, v.co.y - 0.006) < 0.118]
    bmesh.ops.delete(bm, geom=collar, context='VERTS')
    for v in bm.verts:
        p = v.co
        if p.y > 0.06: p.y += PACK_DY * FP.smooth(0.06, 0.18, p.y)
        if p.z > 1.45: continue
        loc, nor, _, _ = body_bvh0.find_nearest(p)
        if loc is None: continue
        d = (p - loc).dot(nor)
        gap = 0.016
        if d < gap: v.co = loc + nor * gap
    bm.to_mesh(me_c); bm.free()
    for poly in me_c.polygons: poly.use_smooth = True
    ob.name = f'Cloak_{k}'

# ---------------------------------------------------------------- the pack (the traveler's own builder, straps laid on the sculpt)
n0 = len(ns['PARTS'])
ns['CAPE'] = body
ns['build_pack']()
pack_parts = ns['PARTS'][n0:]
from mathutils import Matrix
# the shoulder straps: over the cowl and down the chest, ending under the arms (the traveler's ran to his belt)
for i, (ob, rule) in enumerate(list(pack_parts)):
    if ob.name.startswith('ShoulderStrap'):
        bpy.data.objects.remove(ob, do_unlink=True); pack_parts[i] = None
pack_parts = [pr for pr in pack_parts if pr]
body_bvh = ns['bvh_of'](body, cloaks['capelet'])
for s_ in (1, -1):
    path = [V((s_ * 0.095, 0.16, 1.5)), V((s_ * 0.11, 0.06, 1.55)), V((s_ * 0.12, -0.06, 1.5)), V((s_ * 0.125, -0.12, 1.4)),
            V((s_ * 0.135, -0.125, 1.3)), V((s_ * 0.165, -0.11, 1.23))]
    st = ns['new_obj'](f'ShoulderStrap.{ns["S"][s_]}', ns['ribbon_on'](body_bvh, path, 0.042, 0.007, 0.004), 'M_Leather', ('rigid', 'chest'))
    pack_parts.append((st, ('rigid', 'chest')))
strap_bvh = ns['bvh_of'](*[ob for ob, _ in pack_parts if ob.name.startswith('ShoulderStrap')])
for ob, rule in pack_parts:
    if ob.name.startswith('StrapBuckle'):
        # the buckle onto its strap
        c = sum((v.co for v in ob.data.vertices), V()) / len(ob.data.vertices)
        loc, nor, _, _ = strap_bvh.find_nearest(c)
        ob.data.transform(Matrix.Translation(loc + nor * 0.004 - c))
    elif not ob.name.startswith('ShoulderStrap'):
        ob.data.transform(Matrix.Translation((0, PACK_DY, 0)))

# ---------------------------------------------------------------- skin weights
def seg_d(p, a, b):
    ab = b - a; t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9)))
    return (p - (a + ab * t)).length

def chain(p, names, bias=None):
    ws = []
    for n in names:
        d = seg_d(p, *BH[n]) * (bias.get(n, 1.0) if bias else 1.0)
        ws.append((n, 1.0 / (d ** 6 + 1e-12)))
    ws.sort(key=lambda x: -x[1]); ws = ws[:3]
    tot = sum(w for _, w in ws)
    return {n: w / tot for n, w in ws}

def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)

def blend(*parts):
    out = {}
    for k, d in parts:
        for n, w in d.items(): out[n] = out.get(n, 0) + w * k
    return out

me = body.data
vreg = [None] * len(me.vertices)
cnt = [dict() for _ in me.vertices]
for p, r in zip(me.polygons, regions):
    for vi in p.vertices: cnt[vi][r] = cnt[vi].get(r, 0) + 1
for i, c in enumerate(cnt): vreg[i] = max(c, key=c.get) if c else 'tunic'

HEAD = {'mask', 'maskdark', 'maskred', 'hood', 'hoodin'}
LEG = {'trousers', 'cuff', 'boot', 'sole'}
def weights(p, r):
    x, y, z = p; ax = abs(x); L = 'L' if x > 0 else 'R'
    if r in HEAD:
        k = smoothstep(1.57, 1.64, z)
        return blend((k, {'head': 1.0}), (1 - k, {'neck': 1.0}))
    if r == 'cowl':
        k = smoothstep(1.47, 1.6, z)
        return blend((k, {'neck': 1.0}), (1 - k, {'chest': 1.0}))
    if r == 'skin' and z < 0.94:
        # the hand: the palm on the hand bone, the fingers (past the knuckles) on the finger bone, the thumb on its own
        w = chain(p, [f'forearm.{L}', f'hand.{L}'])
        hx, hy = 0.273 * (1 if x > 0 else -1), -0.008
        thumb = smoothstep(-0.018, -0.032, y - hy) * smoothstep(0.83, 0.85, z) * smoothstep(0.93, 0.9, z)
        fing = smoothstep(0.872, 0.852, z) * (1 - thumb)
        return blend((1 - fing - thumb, w), (fing, {f'fingers.{L}': 1.0}), (thumb, {f'thumb.{L}': 1.0}))
    if r in ('skin', 'under') or (r == 'wrap' and z > 0.7):
        return chain(p, [f'upper_arm.{L}', f'forearm.{L}', f'hand.{L}'])
    if r in LEG or r == 'wrap':
        return chain(p, ['hips', 'thigh.L', 'thigh.R', 'shin.L', 'shin.R', 'foot.L', 'foot.R', 'toe.L', 'toe.R'], {'hips': 1.6})
    # the tunic: torso down the spine, the wide sleeves on the arms, the skirt below the hips on its own bones
    w = chain(p, ['hips', 'spine', 'chest', f'shoulder.{L}', f'upper_arm.{L}'], {f'upper_arm.{L}': 1.0 if ax > 0.2 else 1.6, f'shoulder.{L}': 1.3})
    k = smoothstep(1.0, 0.86, z)
    if k > 0:
        if y < 0.02:
            sk = {'skirt_F.L': smoothstep(-0.08, 0.08, x), 'skirt_F.R': 1 - smoothstep(-0.08, 0.08, x)}
        else:
            sk = {'skirt_B': 1.0}
        w = blend((1 - k, w), (k * 0.65, sk), (k * 0.35, {'hips': 1.0}))
    return w

# the sculpt is one skin: the hands and forearms touch the trousers and the tunic's sides. Those touching faces would
# stretch into a web when an arm swings away, so they are cut, and weights never blend across the cut
def limb(i):
    r, v = vreg[i], me.vertices[i].co
    if r in ('skin', 'under') or (r == 'wrap' and v.z > 0.7): return 'armL' if v.x > 0 else 'armR'
    return 'body'
cls = [limb(i) for i in range(len(me.vertices))]
bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
bridge = [f for f in bm.faces if len({cls[v.index] for v in f.verts}) > 1 and max(v.co.z for v in f.verts) < 1.12]
print('FAIRAWAY bridging faces cut:', len(bridge))
bmesh.ops.delete(bm, geom=bridge, context='FACES_ONLY')
bm.to_mesh(me); bm.free()

W = [weights(v.co, vreg[v.index]) for v in me.vertices]
# smooth over the surface so region borders bend together (not across the cut)
nbr = [[] for _ in me.vertices]
for e in me.edges:
    a, b = e.vertices
    if cls[a] != cls[b] and max(me.vertices[a].co.z, me.vertices[b].co.z) < 1.12: continue
    nbr[a].append(b); nbr[b].append(a)
for _ in range(3):
    W2 = []
    for i, w in enumerate(W):
        acc = {n: v * 0.5 for n, v in w.items()}
        nn = nbr[i] or [i]
        for j in nn:
            for n, v in W[j].items(): acc[n] = acc.get(n, 0) + v * 0.5 / len(nn)
        W2.append(acc)
    W = W2
groups = {}
for i, w in enumerate(W):
    top = sorted(w.items(), key=lambda kv: -kv[1])[:4]
    tot = sum(v for _, v in top) or 1
    for n, v in top:
        if v / tot < 0.01: continue
        if n not in groups: groups[n] = body.vertex_groups.new(name=n)
        groups[n].add([i], v / tot, 'REPLACE')

for ob, rule in pack_parts:
    gs = {}
    for v in ob.data.vertices:
        for n, w in ns['weights_for'](ob.matrix_world @ v.co, rule):
            if n not in gs: gs[n] = ob.vertex_groups.new(name=n)
            gs[n].add([v.index], w, 'REPLACE')

# ---------------------------------------------------------------- one mesh, AO and dust in the vertex colours
bm = bmesh.new(); bm.from_mesh(me)
bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces], context='EDGES')
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
bm.to_mesh(me); bm.free()
body = ns['join_named']([body] + [ob for ob, _ in pack_parts], 'Fairaway')
ao = ns['bake_vertex_ao'](body, rays=16, dist=0.3)
col = body.data.color_attributes.new('Col', 'BYTE_COLOR', 'POINT')
for v in body.data.vertices:
    a = 0.35 + 0.65 * ao[v.index]          # softer than the traveler's: flat colour, gentle shade
    dust = smoothstep(0.55, 0.02, v.co.z) * 0.3
    col.data[v.index].color = (a * (1 - dust) + dust * 0.85, a * (1 - dust) + dust * 0.74, a * (1 - dust) + dust * 0.58, 1.0)
body.data.color_attributes.active_color = col
mod = body.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
body.parent = arm
print('FAIRAWAY tris:', sum(len(p.vertices) - 2 for p in body.data.polygons), 'verts:', len(body.data.vertices), 'materials:', len(body.data.materials))

# ---------------------------------------------------------------- export, previews (the traveler's own)
ns['body'] = body; ns['cloak_meshes'] = dict(cloaks)
ns['OUT_GLB'] = os.path.join(ROOT, 'public', 'models', 'fairaway.glb')
if 'export' in ARGS: ns['export_glb']()
def wear(k):
    for kk, o in cloaks.items(): o.hide_render = kk != k
if 'render' in ARGS:
    ns['setup_render']()
    wear('capelet'); ns['render_views']('fair_rest')
    for k in ('cloak', 'mantle', 'grand'):
        wear(k); ns['render_views'](f'fair_{k}')
    wear('capelet')
if 'poses' in ARGS:
    if not bpy.context.scene.camera: ns['setup_render']()
    wear('cloak')
    for name, act, nf in ns['ACTIONS']:
        if name in ('walk', 'run', 'climb', 'swim', 'jump'):
            ns['render_pose_strip'](name, [1 + round(nf * k / 4) for k in range(4)], 'fair_' + name)
if 'close' in ARGS:
    # arms up (the climb) and mid-stride (the run), close
    cam = bpy.context.scene.camera or ns['setup_render']()
    sc = bpy.context.scene; sc.render.resolution_x = 700; sc.render.resolution_y = 800
    arm.data.pose_position = 'POSE'
    for act, fr, eye in (('climb', 9, V((-1.6, -2.2, 1.6))), ('run', 6, V((-2.2, -1.8, 1.2))), ('walk', 1, V((0.3, -2.6, 1.3)))):
        arm.animation_data.action = bpy.data.actions[act]; sc.frame_set(fr)
        ns['look_at'](cam, eye, V((0, 0, 1.0)))
        sc.render.filepath = os.path.join(ns['PREV'], f'fair_close_{act}.png'); bpy.ops.render.render(write_still=True)
if 'save' in ARGS:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'blender', 'out', 'fairaway.blend'))
print('FAIRAWAY DONE')
