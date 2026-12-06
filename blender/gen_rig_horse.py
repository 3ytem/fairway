"""
Fairway - rig and animate the generated horse (public/models/gen/horse.glb from gen_process.py).

The skeleton is placed by reading the mesh: the four leg columns (vertices under the belly, split left/right and
fore/hind), the body line, the neck/head (the front top extreme) and the tail (the back extreme). Weights are
computed here (each leg's vertices to its own leg bones, the rest to spine/neck/head/tail by distance), so a
decimated, non-manifold generated mesh skins cleanly.

Clips follow the keyframe-coach gait guide (references/legs.md), at 30 fps, in place:
  walk   LH 0, LF .25, RH .5, RF .75, stance .62, 34 frames   (game speed 1.8 m/s)
  trot   LH+RF 0, RH+LF .5, stance .45, 18 frames               (4.2 m/s)
  gallop hind pair then fore pair, slightly split, stance .3, 13 frames (10.5 m/s)
  idle   weight shifts, head and tail, 90 frames
Each hoof follows a planned path (planted: slides back at exactly the ground speed; swing: a folded arc forward)
solved with IK constraints, then baked to plain keys. Body: two bouncing balls (hips ride the hind legs, chest the
fore legs), head counters the bob in the walk and pumps in the trot and gallop, tail lags the hips.

  Blender -b --factory-startup -P blender/gen_rig_horse.py -- [in.glb] [out.glb] [--preview dir] [--save out.blend]
"""
import bpy, math, os, sys
import numpy as np
from mathutils import Vector as V, Matrix

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
pos = [a for a in argv if not a.startswith('--') and (argv.index(a) == 0 or not argv[argv.index(a) - 1].startswith('--'))]
SRC = pos[0] if len(pos) > 0 else os.path.join(ROOT, 'public', 'models', 'gen', 'horse.glb')
OUT = pos[1] if len(pos) > 1 else os.path.join(ROOT, 'public', 'models', 'gen', 'horse_rig.glb')
def opt(n, d=None): return argv[argv.index(n) + 1] if n in argv else d
PREV = opt('--preview'); SAVE = opt('--save')
FPS = 30
SPEEDS = {'walk': 1.8, 'trot': 4.2, 'gallop': 10.5}     # = mounts.js top speeds (m/s)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; sc.render.fps = FPS
bpy.ops.import_scene.gltf(filepath=SRC)
mesh = next(o for o in bpy.data.objects if o.type == 'MESH')
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o is not mesh: bpy.data.objects.remove(o, do_unlink=True)
mesh.parent = None
bpy.context.view_layer.objects.active = mesh; mesh.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
co = np.array([v.co[:] for v in mesh.data.vertices])
lo, hi = co.min(0), co.max(0); H = hi[2] - lo[2]
# the long axis is the body; make sure it is Y (front = -Y; gen_process turned it with --yaw)
assert (hi[1] - lo[1]) >= (hi[0] - lo[0]) * 0.9, 'horse should be long along Y (set --yaw in gen_ingest)'

# ---- read the body
belly = lo[2] + H * 0.40
low = co[co[:, 2] < belly * 0.85 + lo[2] * 0.15]
# fore / hind split: two clusters along the body (a median is dragged by dense hind legs and the tail)
c0, c1 = np.percentile(low[:, 1], 10), np.percentile(low[:, 1], 90)
for _ in range(20):
    lab = np.abs(low[:, 1] - c0) < np.abs(low[:, 1] - c1)
    c0, c1 = low[lab, 1].mean(), low[~lab, 1].mean()
ymid = (c0 + c1) / 2
print('HORSE fore/hind', round(float(c0), 2), round(float(c1), 2))
legs = {}
for side, sx in (('L', 1), ('R', -1)):
    for end, front in (('F', True), ('H', False)):
        m = (np.sign(low[:, 0] + 1e-6) == sx) & ((low[:, 1] < ymid) == front)
        pts = low[m]
        if len(pts) < 10: raise SystemExit(f'leg {end}{side} not found')
        hoof = pts[pts[:, 2] < lo[2] + H * 0.06].mean(0) if (pts[:, 2] < lo[2] + H * 0.06).sum() > 3 else pts[pts[:, 2].argmin()]
        top = pts[pts[:, 2] > belly * 0.8].mean(0) if (pts[:, 2] > belly * 0.8).sum() > 3 else pts.mean(0)
        legs[end + side] = dict(hoof=V((hoof[0], hoof[1], lo[2] + H * 0.035)), top=V((top[0], top[1], belly)))
body_y0 = min(l['top'].y for l in legs.values()) - H * 0.05      # chest
body_y1 = max(l['top'].y for l in legs.values()) + H * 0.05      # rump
spine_z = lo[2] + H * 0.58
# head: the frontmost points high up
upper = co[co[:, 2] > lo[2] + H * 0.6]
nose = upper[upper[:, 1].argmin()]
poll = upper[(upper[:, 1] < nose[1] + H * 0.25)].mean(0)
tailp = co[co[:, 1] > hi[1] - H * 0.08].mean(0)
print('HORSE size', [round(float(x), 2) for x in (hi - lo)], 'belly', round(float(belly), 2))

# ---- the armature
arm_d = bpy.data.armatures.new('HorseRig'); arm = bpy.data.objects.new('HorseRig', arm_d); sc.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode='EDIT')
E = arm_d.edit_bones
def eb(n, h, t, p=None, roll=0.0):
    b = E.new(n); b.head, b.tail = V(h), V(t); b.roll = roll
    if p: b.parent = E[p];
    return b
root = eb('root', (0, 0, 0), (0, H * 0.2, 0))
hips = eb('hips', (0, body_y1 - H * 0.12, spine_z), (0, (body_y0 + body_y1) / 2, spine_z + H * 0.02), 'root')
chest = eb('chest', hips.tail, (0, body_y0 + H * 0.05, spine_z + H * 0.04), 'hips')
neck_base = V((0, body_y0 + H * 0.02, spine_z + H * 0.12))
head_base = V((0, poll[1] + H * 0.05, poll[2]))
neck = eb('neck', neck_base, head_base, 'chest'); neck.head = chest.tail
head = eb('head', head_base, (0, nose[1], nose[2] - H * 0.04), 'neck')
tail1 = eb('tail_1', (0, body_y1, spine_z + H * 0.06), (0, (body_y1 + tailp[1]) / 2 + H * 0.05, (spine_z + tailp[2]) / 2), 'hips')
tail2 = eb('tail_2', tail1.tail, (0, tailp[1], tailp[2]), 'tail_1')
for k, L in legs.items():
    par = 'chest' if k[0] == 'F' else 'hips'
    top, hoof = L['top'], L['hoof']
    # three segments: upper (to the knee/hock), lower (to the fetlock), hoof; the hind hock points back, the fore knee forward
    knee = top.lerp(hoof, 0.5) + V((0, (-0.04 if k[0] == 'F' else 0.06) * H, 0))
    fet = top.lerp(hoof, 0.88)
    eb(f'leg_up.{k}', top, knee, par)
    eb(f'leg_lo.{k}', knee, fet, f'leg_up.{k}')
    eb(f'hoof.{k}', fet, hoof, f'leg_lo.{k}')
    # IK target and pole (not deform)
    t = eb(f'ik.{k}', fet, hoof, 'root'); t.use_deform = False     # the target sits at the fetlock and holds the hoof's rest attitude
    pl = eb(f'pole.{k}', knee + V((0, (-0.6 if k[0] == 'F' else 0.6) * H, 0)), knee + V((0, (-0.6 if k[0] == 'F' else 0.6) * H, H * 0.05)), 'root'); pl.use_deform = False
bpy.ops.object.mode_set(mode='OBJECT')

# ---- weights (computed: legs to their own leg, the rest to the trunk chain)
def seg_d(p, a, b):
    ab = b - a; t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9))); return (a + ab * t - p).length
bones = {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in arm_d.bones if b.use_deform}
trunk = ['hips', 'chest', 'neck', 'head', 'tail_1', 'tail_2']
vg = {n: mesh.vertex_groups.new(name=n) for n in bones}
for v in mesh.data.vertices:
    p = v.co
    cand = trunk
    k = ('F' if p.y < ymid else 'H') + ('L' if p.x > 0 else 'R')
    lt = legs[k]['top']
    col = math.hypot(p.x - lt.x, p.y - lt.y)          # how far from this leg's column (top view)
    hind_y = max(legs['HL']['top'].y, legs['HR']['top'].y)
    if abs(p.x) < H * 0.07 and p.y > hind_y - H * 0.02 and p.z > lo[2] + H * 0.15:
        cand = ['tail_1', 'tail_2', 'hips']               # the tail hangs between the hocks: it is tail, not leg
    elif p.z < belly + H * 0.02 and (col < H * 0.13 or p.z < belly - H * 0.12):
        legset = [f'leg_up.{k}', f'leg_lo.{k}', f'hoof.{k}']
        cand = legset + (['chest'] if k[0] == 'F' else ['hips']) if p.z > belly - H * 0.1 else legset
    ds = sorted(((seg_d(p, *bones[n]), n) for n in cand))[:2]
    d0, d1 = ds[0][0] + 1e-4, (ds[1][0] + 1e-4) if len(ds) > 1 else 1e9
    w0 = (1 / d0 ** 3) / ((1 / d0 ** 3) + (1 / d1 ** 3)) if len(ds) > 1 else 1.0
    vg[ds[0][1]].add([v.index], w0, 'REPLACE')
    if len(ds) > 1 and 1 - w0 > 0.02: vg[ds[1][1]].add([v.index], 1 - w0, 'REPLACE')
mod = mesh.modifiers.new('Armature', 'ARMATURE'); mod.object = arm; mesh.parent = arm

# ---- IK
bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode='POSE')
P = arm.pose.bones
for pb in P: pb.rotation_mode = 'XYZ'
for k in legs:
    c = P[f'leg_lo.{k}'].constraints.new('IK'); c.target = arm; c.subtarget = f'ik.{k}'; c.chain_count = 2
    cr = P[f'hoof.{k}'].constraints.new('COPY_ROTATION'); cr.target = arm; cr.subtarget = f'ik.{k}'   # the hoof stays level
    c.pole_target = arm; c.pole_subtarget = f'pole.{k}'; c.pole_angle = -math.pi / 2; c.use_tail = True
bpy.ops.object.mode_set(mode='OBJECT')
rest_hoof = {k: arm_d.bones[f'ik.{k}'].head_local.copy() for k in legs}

def smooth(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
GAITS = {
    # frames, plant phase per leg, stance, lift (x H), body bob (x H), head pump (deg)
    # E: how far a planted hoof travels back (m) - what the legs can reach; the clip's ground speed is E / (T * D)
    'walk':   dict(n=32, ph={'HL': 0.0, 'FL': 0.25, 'HR': 0.5, 'FR': 0.75}, D=0.62, E=0.75, lift=0.09, bob=0.012, pump=-3),
    'trot':   dict(n=16, ph={'HL': 0.0, 'FR': 0.0, 'HR': 0.5, 'FL': 0.5}, D=0.45, E=0.8, lift=0.15, bob=0.03, pump=4),
    'gallop': dict(n=12, ph={'HL': 0.0, 'HR': 0.08, 'FL': 0.42, 'FR': 0.5}, D=0.32, E=0.95, lift=0.2, bob=0.05, pump=12),
}
def hoof_path(k, ph, G, v):
    """ankle target offset from rest (y, z) for leg k at leg-phase ph"""
    T = G['n'] / FPS; D = G['D']; Ls = v * T * D
    ph %= 1.0
    if ph < D:
        return V((0, -Ls / 2 + v * T * ph, 0))          # planted: slides back at exactly v
    u = (ph - D) / (1 - D)
    y = Ls / 2 - Ls * (u * u * (3 - 2 * u))
    z = G['lift'] * H * math.sin(math.pi * u) ** 1.2
    return V((0, y, z))
def key_all(f):
    for pb in P:
        pb.keyframe_insert('location', frame=f); pb.keyframe_insert('rotation_euler', frame=f)

arm.animation_data_create()
acts = []
for name, G in GAITS.items():
    act = bpy.data.actions.new(name); act.use_fake_user = True; arm.animation_data.action = act
    v = G['E'] / (G['n'] / FPS * G['D']); SPEEDS[name] = v * H / 2.35   # (H/2.35: the game scales the horse to 2.35 m)
    print('GAIT', name, 'ground speed', round(v, 2), 'm/s')
    for f in range(G['n'] + 1):
        p = f / G['n']
        for pb in P: pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0)
        for k in legs:
            # bone name keys are e.g. 'FL', the gait table is 'FL' / 'HL'
            off = hoof_path(k, p - G['ph'][k[0] + k[1]] if (k[0] + k[1]) in G['ph'] else p, G, v)
            P[f'ik.{k}'].location = V((0, 0, 0))
            # pose-space location of a bone along its own axes: ik bones point -Y, so local (x, y, z) = (x, -y, z)?
            # set in armature space instead through matrix
            mw = arm_d.bones[f'ik.{k}'].matrix_local.copy(); mw.translation = rest_hoof[k] + off
            P[f'ik.{k}'].matrix = mw
        # two bouncing balls: hips low after a hind plant, chest after a fore plant
        hb = -G['bob'] * H * math.cos(2 * math.tau * (p - 0.08)); cb = -G['bob'] * H * math.cos(2 * math.tau * (p - 0.33))
        P['hips'].location = (0, 0, 0); mh = P['hips'].matrix.copy(); mh.translation.z += hb; P['hips'].matrix = mh
        P['chest'].rotation_euler = (math.atan2(cb - hb, H) * 0.6, 0, 0)
        P['neck'].rotation_euler = (math.radians(G['pump'] * math.sin(2 * math.tau * (p - 0.1))), 0, 0)
        P['head'].rotation_euler = (math.radians(-G['pump'] * 0.6 * math.sin(2 * math.tau * (p - 0.18))), 0, 0)
        P['tail_1'].rotation_euler = (math.radians(4 * math.sin(2 * math.tau * (p - 0.2))), 0, math.radians(5 * math.sin(math.tau * (p - 0.25))))
        P['tail_2'].rotation_euler = (math.radians(6 * math.sin(2 * math.tau * (p - 0.3))), 0, math.radians(8 * math.sin(math.tau * (p - 0.35))))
        bpy.context.view_layer.update()
        key_all(f + 1)
    acts.append((name, act, G['n']))
# idle: hooves planted, weight shifts, head and tail
act = bpy.data.actions.new('idle'); act.use_fake_user = True; arm.animation_data.action = act
for f in range(0, 91, 3):
    p = f / 90
    for pb in P: pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0)
    P['neck'].rotation_euler = (math.radians(-4 + 6 * smooth(0.3, 0.5, p) * (1 - smooth(0.7, 0.9, p))), 0, math.radians(5 * math.sin(math.tau * p)))
    P['head'].rotation_euler = (math.radians(3 * math.sin(math.tau * p * 2)), 0, 0)
    P['tail_1'].rotation_euler = (0, 0, math.radians(10 * math.sin(math.tau * p * 3)))
    P['tail_2'].rotation_euler = (0, 0, math.radians(14 * math.sin(math.tau * p * 3 - 0.8)))
    bpy.context.view_layer.update(); key_all(f + 1)
acts.append(('idle', act, 90))

# ---- bake IK to plain keys (engines do not evaluate constraints) and drop the IK bones from the export
for name, act, n in acts:
    arm.animation_data.action = act
    sc.frame_start, sc.frame_end = 1, n + 1
    bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode='POSE')
    bpy.ops.pose.select_all(action='SELECT')
    bpy.ops.nla.bake(frame_start=1, frame_end=n + 1, only_selected=True, visual_keying=True, clear_constraints=False, use_current_action=True, bake_types={'POSE'})
    bpy.ops.object.mode_set(mode='OBJECT')
for pb in P:
    for c in list(pb.constraints): pb.constraints.remove(c)
# seamless loops: each clip's last frame is set to its first (the IK can land a hair apart at the seam)
from bpy_extras import anim_utils
for name, act, n in acts:
    arm.animation_data.action = act
    slot = arm.animation_data.action_slot
    cb = anim_utils.action_get_channelbag_for_slot(act, slot) if slot else None
    for fc in (cb.fcurves if cb else []):
        kp = fc.keyframe_points
        if len(kp) > 2: kp[-1].co.y = kp[0].co.y; kp[-1].handle_left.y = kp[0].handle_left.y; kp[-1].handle_right.y = kp[0].handle_right.y
        fc.update()
for act in bpy.data.actions:
    tr = arm.animation_data.nla_tracks.new(); tr.name = act.name; tr.strips.new(act.name, 1, act); tr.mute = True
arm.animation_data.action = None
print('HORSE clips', [(a.name, tuple(a.frame_range)) for a in bpy.data.actions])
if SAVE: bpy.ops.wm.save_as_mainfile(filepath=SAVE)

# ---- export
bpy.ops.object.select_all(action='DESELECT'); arm.select_set(True); mesh.select_set(True)
props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
kw = dict(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=False)
for kk, vv in {'export_animations': True, 'export_animation_mode': 'NLA_TRACKS', 'export_def_bones': True, 'export_vertex_color': 'ACTIVE',
               'export_skins': True, 'export_force_sampling': True, 'export_frame_step': 1}.items():
    if kk in props: kw[kk] = vv
bpy.ops.export_scene.gltf(**kw)
print('EXPORTED', OUT, round(os.path.getsize(OUT) / 1e3), 'KB')
import json
json.dump({'speeds': {k: round(v, 3) for k, v in SPEEDS.items()}, 'height': float(H)}, open(OUT.replace('.glb', '.json'), 'w'))
