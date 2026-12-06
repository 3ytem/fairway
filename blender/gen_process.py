"""
Fairway - turn a Triverse-generated model into a game asset in the wanderer's style.

A generated model is one dense textured shell (up to 1.5 M polygons, a 2-4k photo-ish texture). The wanderer is a
low-poly sculpt with a handful of FLAT painted colours, so every generated asset goes through the same steps:

  1. import, join, stand it on z = 0 centred on the origin, scale it to a real size (height or longest side);
  2. decimate to a game budget (a few thousand triangles);
  3. paint: each face takes the texture's colour under it (averaged over the face), then all face colours are
     clustered into a few flat paints (k-means, area weighted) and lone specks are voted away by their neighbours;
     a gentle saturation/value grade pulls the paints toward the game's muted palette;
  4. export a GLB with face-corner colours only (no texture, no UVs): one cheap vertex-colour material in three.js.

  Blender -b --factory-startup -P blender/gen_process.py -- SRC.glb OUT.glb [--tris 4000] [--height 12 | --size 3]
           [--paints 9] [--sat 0.9] [--val 1.0] [--yaw 0] [--preview out.png] [--keep-uv]

Conventions as in traveler.py: Z up, the asset's front faces -Y (use --yaw degrees to turn it there).
"""
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Vector as V, Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
SRC, OUT = argv[0], argv[1]
def opt(name, default, cast=float):
    if name in argv: return cast(argv[argv.index(name) + 1])
    return default
TRIS = opt('--tris', 4000, int)
HEIGHT = opt('--height', 0)
SIZE = opt('--size', 0)
PAINTS = opt('--paints', 9, int)
SAT = opt('--sat', 0.9)
SATFLOOR = opt('--satfloor', 0.0)
SATMAX = opt('--satmax', 1.0)
TINT = opt('--tint', '', str)
TRUNK = opt('--trunk', '', str)     # 'hex,zfrac': faces below zfrac of the height take this flat colour (a trunk)
TINTHUE = [float(x) for x in opt('--tinthue', '', str).split(',') if x]   # tint only paints with a hue in [h0, h1] degrees       # multiply every paint by this colour (sRGB hex), e.g. ochre for desert rock
VAL = opt('--val', 1.0)
YAW = opt('--yaw', 0)
PREVIEW = opt('--preview', '', str)
KEEP_UV = '--keep-uv' in argv
SMOOTH = opt('--smooth', 2, int)          # neighbour-vote passes
LODS = [int(x) for x in opt('--lods', '', str).split(',') if x]   # extra, coarser levels: objects NAME_L1, NAME_L2 ...
NAME = opt('--name', os.path.splitext(os.path.basename(OUT))[0], str)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
assert meshes, 'no mesh in ' + SRC

# ---- the texture: the base colour image of the first material that has one
img = None
for o in meshes:
    for slot in o.material_slots:
        m = slot.material
        if not (m and m.use_nodes): continue
        for n in m.node_tree.nodes:
            if n.type == 'TEX_IMAGE' and n.image:
                # prefer the one feeding Base Color
                if any(l.to_socket.name == 'Base Color' for l in n.outputs[0].links) or img is None: img = n.image
print('TEXTURE', img and img.name, img and tuple(img.size))

# ---- join into one object, apply transforms
bpy.ops.object.select_all(action='DESELECT')
for o in meshes: o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1: bpy.ops.object.join()
ob = bpy.context.view_layer.objects.active
for o in list(bpy.data.objects):
    if o != ob: bpy.data.objects.remove(o, do_unlink=True)
ob.parent = None
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me = ob.data
print('SOURCE tris', sum(len(p.vertices) - 2 for p in me.polygons))

# ---- decimate
bm = bmesh.new(); bm.from_mesh(me)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
bmesh.ops.triangulate(bm, faces=bm.faces)
bm.to_mesh(me); bm.free()
# colours are read from the FULL-detail mesh: after decimation a big face's UVs stretch over many unrelated atlas
# charts and its colour averages to grey. Every hi-res face's colour (texture at its centroid) + a BVH of them.
from mathutils.bvhtree import BVHTree
def tex_px():
    W, H = img.size
    px = np.empty(W * H * 4, np.float32); img.pixels.foreach_get(px); return W, H, px.reshape(H, W, 4)[:, :, :3]
hi_fc = None
if img is not None and me.uv_layers.active is not None:
    W_, H_, PX = tex_px()
    T0 = len(me.polygons)
    uv = np.empty(len(me.loops) * 2, np.float32); me.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    ls = np.empty(T0, np.int64); me.polygons.foreach_get('loop_start', ls)
    c = (uv[ls] + uv[ls + 1] + uv[ls + 2]) / 3
    hi_fc = PX[np.clip(((c[:, 1] % 1) * (H_ - 1)).astype(np.int64), 0, H_ - 1), np.clip(((c[:, 0] % 1) * (W_ - 1)).astype(np.int64), 0, W_ - 1)]
    hi_bvh = BVHTree.FromObject(ob, bpy.context.evaluated_depsgraph_get())
    print('HI-RES colours', T0)
n = len(me.polygons)
if n > TRIS:
    mod = ob.modifiers.new('dec', 'DECIMATE'); mod.decimate_type = 'COLLAPSE'; mod.ratio = TRIS / n
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
# drop crumbs: loose pieces with very few faces
bm = bmesh.new(); bm.from_mesh(me)
seen, crumbs = set(), []
for f in bm.faces:
    if f.index in seen: continue
    stack, isl = [f], []
    seen.add(f.index)
    while stack:
        g = stack.pop(); isl.append(g)
        for e in g.edges:
            for h in e.link_faces:
                if h.index not in seen: seen.add(h.index); stack.append(h)
    if len(isl) < 12: crumbs += isl
if crumbs: bmesh.ops.delete(bm, geom=list(set(crumbs)), context='FACES')
bm.to_mesh(me); bm.free()
fc_final = None
if hi_fc is not None:
    Tn = len(me.polygons)
    vco = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', vco); vco = vco.reshape(-1, 3)
    vi = np.empty(Tn * 3, np.int64); me.polygons.foreach_get('vertices', vi); tri = vco[vi.reshape(-1, 3)]
    bary = np.array([[1/3, 1/3, 1/3], [4/6, 1/6, 1/6], [1/6, 4/6, 1/6], [1/6, 1/6, 4/6], [0.5, 0.25, 0.25], [0.25, 0.5, 0.25], [0.25, 0.25, 0.5]], np.float32)
    pts = np.einsum('sk,tkd->tsd', bary, tri)
    fc_final = np.zeros((Tn, 3), np.float32)
    for i in range(Tn):
        acc = np.zeros(3, np.float32); k = 0
        for q in pts[i]:
            hit = hi_bvh.find_nearest(V(q.tolist()))
            if hit[2] is not None: acc += hi_fc[hit[2]]; k += 1
        fc_final[i] = acc / max(k, 1)
    del hi_bvh

# ---- orient, place and size
if YAW: ob.data.transform(Matrix.Rotation(math.radians(YAW), 4, 'Z'))
co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
lo, hi = co.min(0), co.max(0)
s = 1.0
if HEIGHT: s = HEIGHT / max(1e-6, hi[2] - lo[2])
elif SIZE: s = SIZE / max(1e-6, (hi - lo).max())
off = np.array([-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]], np.float32)
co = (co + off) * s
me.vertices.foreach_set('co', co.ravel()); me.update()
lo, hi = co.min(0), co.max(0)
print('SIZE', [round(float(x), 2) for x in (hi - lo)])

# ---- paint: texture colour per face -> k-means paints -> neighbour vote
tris = len(me.polygons)
uvl = me.uv_layers.active
if fc_final is not None:
    fc = fc_final
elif img is not None and uvl is not None:
    W, H = img.size
    px = np.empty(W * H * 4, np.float32); img.pixels.foreach_get(px); px = px.reshape(H, W, 4)[:, :, :3]
    # image pixels are linear floats if the image is non-colour, sRGB-decoded otherwise; Blender gives linear for sRGB
    uv = np.empty(len(me.loops) * 2, np.float32); uvl.data.foreach_get('uv', uv); uv = uv.reshape(-1, 3 if False else 2)
    ls = np.empty(tris, np.int64); me.polygons.foreach_get('loop_start', ls)
    tri_uv = np.stack([uv[ls], uv[ls + 1], uv[ls + 2]], 1)          # (T, 3, 2)
    bary = np.array([[1/3, 1/3, 1/3], [4/6, 1/6, 1/6], [1/6, 4/6, 1/6], [1/6, 1/6, 4/6], [0.5, 0.25, 0.25], [0.25, 0.5, 0.25], [0.25, 0.25, 0.5]], np.float32)
    samp = np.einsum('sk,tkd->tsd', bary, tri_uv)                     # (T, S, 2)
    sx = np.clip((samp[..., 0] % 1.0) * (W - 1), 0, W - 1).astype(np.int64)
    sy = np.clip((samp[..., 1] % 1.0) * (H - 1), 0, H - 1).astype(np.int64)
    fc = px[sy, sx].mean(1)                                            # (T, 3) linear
else:
    print('WARNING: no texture/UVs - grey')
    fc = np.full((tris, 3), 0.4, np.float32)

area = np.empty(tris, np.float32); me.polygons.foreach_get('area', area)
# k-means in a perceptual-ish space (sRGB)
srgb = np.where(fc <= 0.0031308, fc * 12.92, 1.055 * np.power(np.maximum(fc, 1e-9), 1 / 2.4) - 0.055)
rng = np.random.default_rng(7)
K = min(PAINTS, tris)
# k-means++ seeding
cent = [srgb[rng.choice(tris, p=area / area.sum())]]
for _ in range(K - 1):
    d = np.min(((srgb[:, None, :] - np.array(cent)[None]) ** 2).sum(-1), 1) * area
    cent.append(srgb[rng.choice(tris, p=d / d.sum())] if d.sum() > 0 else srgb[rng.integers(tris)])
cent = np.array(cent)
for it in range(25):
    lab = np.argmin(((srgb[:, None, :] - cent[None]) ** 2).sum(-1), 1)
    for k in range(K):
        w = area[lab == k]
        if w.sum() > 0: cent[k] = (srgb[lab == k] * w[:, None]).sum(0) / w.sum()
# neighbour vote: a face takes the label most of its edge-neighbours (weighted by area) carry, if itself is the minority
if SMOOTH:
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    nb = [[h.index for e in f.edges for h in e.link_faces if h.index != f.index] for f in bm.faces]
    bm.free()
    for _ in range(SMOOTH):
        new = lab.copy()
        for i, ns in enumerate(nb):
            if not ns: continue
            votes = {}
            for j in ns: votes[lab[j]] = votes.get(lab[j], 0) + area[j]
            best = max(votes, key=votes.get)
            if best != lab[i] and votes[best] > 1.5 * votes.get(lab[i], 0): new[i] = best
        lab = new
# grade the paints: saturation and value, toward the game's muted palette
import colorsys
paints = []
for c in cent:
    h, l, sat = colorsys.rgb_to_hls(*np.clip(c, 0, 1))
    # generated albedos are muted (the lighting makes the colour in their previews): keep each paint's hue and
    # lift its saturation to a floor, so the flat paints read like the wanderer's (madder red, teal, linen, umber)
    sat2 = min(SATMAX, SATFLOOR + sat * SAT) if sat > 0.012 else sat
    r, g, b = colorsys.hls_to_rgb(h, min(1, l * VAL), sat2)
    paints.append((r, g, b))
paints = np.array(paints)
if TINT:
    tc = np.array([int(TINT.lstrip('#')[i:i + 2], 16) / 255 for i in (0, 2, 4)])
    for i_, pc in enumerate(paints):
        hue = colorsys.rgb_to_hls(*pc)[0] * 360
        if not TINTHUE or TINTHUE[0] <= hue <= TINTHUE[1]: paints[i_] = np.clip(pc * tc, 0, 1)
print('PAINTS', ['#%02x%02x%02x' % tuple(int(round(x * 255)) for x in p) for p in paints],
      'share', [round(float(area[lab == k].sum() / area.sum()), 3) for k in range(K)])
lin = np.where(paints <= 0.04045, paints / 12.92, np.power((paints + 0.055) / 1.055, 2.4))
if TRUNK:
    th, zf = TRUNK.split(','); tc_ = np.array([int(th.lstrip('#')[i:i + 2], 16) / 255 for i in (0, 2, 4)])
    tl = np.where(tc_ <= 0.04045, tc_ / 12.92, np.power((tc_ + 0.055) / 1.055, 2.4))
    lin = np.vstack([lin, tl]); TI = len(lin) - 1
    cz = np.empty(tris * 3, np.float32); me.polygons.foreach_get('center', cz); cz = cz.reshape(-1, 3)[:, 2]
    lab = np.where(cz < float(zf) * float(hi[2] - lo[2]) + float(lo[2]), TI, lab)
face_lin = lin[lab]

# write as a face-corner colour (flat per face)
for a in list(me.color_attributes): me.color_attributes.remove(a)
ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
corner = np.repeat(np.concatenate([face_lin, np.ones((tris, 1))], 1), 3, 0).astype(np.float32)
ca.data.foreach_set('color', corner.ravel())
me.color_attributes.active_color = ca
for p in me.polygons: p.use_smooth = False

# one material that uses the colour attribute
for m in list(me.materials): pass
me.materials.clear()
mat = bpy.data.materials.new('M_Gen'); mat.use_nodes = True
nt = mat.node_tree
bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
attr = nt.nodes.new('ShaderNodeVertexColor'); attr.layer_name = 'Col'
nt.links.new(attr.outputs[0], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = 0.9
me.materials.append(mat)
if not KEEP_UV:
    while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
for im in list(bpy.data.images): bpy.data.images.remove(im)
print('FINAL tris', len(me.polygons))
ob.name = NAME + ('_L0' if LODS else ''); me.name = ob.name

# ---- coarser levels: decimate a copy, then give each face the paint of the nearest L0 face (stays flat)
from mathutils.bvhtree import BVHTree
lod_obs = [ob]
if LODS:
    bvh = BVHTree.FromObject(ob, bpy.context.evaluated_depsgraph_get())
    for li, tgt in enumerate(LODS, 1):
        prev = lod_obs[-1]
        cp = prev.copy(); cp.data = prev.data.copy(); bpy.context.collection.objects.link(cp)
        cp.name = cp.data.name = f'{NAME}_L{li}'
        bpy.ops.object.select_all(action='DESELECT'); cp.select_set(True); bpy.context.view_layer.objects.active = cp
        if li >= 2:
            # the far level: one closed voxel shell first (keeps thin trunks the collapse would eat), then reduce
            vs = float((hi - lo).max()) / 44
            so = cp.modifiers.new('sol', 'SOLIDIFY'); so.thickness = vs * 2.2; so.offset = 0.0   # thin sheets (branch tiers) survive the voxels
            bpy.ops.object.modifier_apply(modifier=so.name)
            rm = cp.modifiers.new('rem', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = vs
            bpy.ops.object.modifier_apply(modifier=rm.name)
        m2 = cp.modifiers.new('dec', 'DECIMATE'); m2.decimate_type = 'COLLAPSE'; m2.ratio = min(1, tgt / sum(len(p.vertices) - 2 for p in cp.data.polygons)); m2.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=m2.name)
        cm = cp.data; T2 = len(cm.polygons)
        cen = np.empty(T2 * 3, np.float32); cm.polygons.foreach_get('center', cen); cen = cen.reshape(-1, 3)
        nrm = np.empty(T2 * 3, np.float32); cm.polygons.foreach_get('normal', nrm); nrm = nrm.reshape(-1, 3)
        lab2 = np.zeros(T2, np.int64)
        for i in range(T2):
            # look a little inward along the normal so thin shells pick their own side
            hit = bvh.find_nearest(V(cen[i] - nrm[i] * 0.01))
            if hit[2] is not None: lab2[i] = lab[hit[2]]
        for a in list(cm.color_attributes): cm.color_attributes.remove(a)
        ca2 = cm.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
        c2 = np.repeat(np.concatenate([lin[lab2], np.ones((T2, 1))], 1), 3, 0).astype(np.float32)
        ca2.data.foreach_set('color', c2.ravel()); cm.color_attributes.active_color = ca2
        for p in cm.polygons: p.use_smooth = False
        print(f'LOD{li} tris', T2)
        lod_obs.append(cp)

# ---- export
bpy.ops.object.select_all(action='DESELECT')
for o in lod_obs: o.select_set(True)
os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
kw = dict(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=True)
for kk, vv in {'export_materials': 'EXPORT', 'export_normals': True, 'export_texcoords': KEEP_UV,
               'export_vertex_color': 'ACTIVE', 'export_all_vertex_colors': False, 'export_colors': True}.items():
    if kk in props: kw[kk] = vv
bpy.ops.export_scene.gltf(**kw)
print('EXPORTED', OUT, round(os.path.getsize(OUT) / 1e3), 'KB')

# ---- preview (workbench, flat, the paints as they are)
if PREVIEW:
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sh = sc.display.shading
    sh.light = 'STUDIO'; sh.color_type = 'VERTEX'
    try: sh.show_shadows = True
    except Exception: pass
    sc.render.resolution_x, sc.render.resolution_y = 900, 900
    sc.world = bpy.data.worlds.new('w') if not sc.world else sc.world
    for i, o in enumerate(lod_obs): o.location.x = i * float(hi[0] - lo[0]) * 1.25
    sz = float((hi - lo).max()) * (1 + 0.6 * (len(lod_obs) - 1))
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.lens = 50
    ctr = V(((len(lod_obs) - 1) * float(hi[0] - lo[0]) * 0.625, 0, float(hi[2]) * 0.5))
    d = sz * 2.2
    cam.location = ctr + V((d * 0.62, -d * 0.78, d * 0.32))
    cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
    # and from the front
    cam.location = ctr + V((0, -d, d * 0.15))
    cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = PREVIEW.replace('.png', '_front.png')
    bpy.ops.render.render(write_still=True)
    print('PREVIEW', PREVIEW)
