"""
Fairway - shared stylized ("hand-painted") textures and materials for the Blender build scripts.

The game is stylized like Journey, not photoreal: surfaces are clean colour - a flat tone per plank or
panel, soft seams, a gentle light-to-shade across each board - with no photo textures, grain noise,
normal maps or roughness maps. Import from a build script with:
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import paint
"""
import bpy, math, os
import numpy as np

TAU = math.tau

def rgb(hx):
    h = hx.lstrip('#'); return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])

def lin(hx):
    """hex sRGB -> linear tuple, for Principled base colours"""
    return tuple(float(c) ** 2.2 for c in rgb(hx))

def smoothstep(x, a, b):
    t = np.clip((x - a) / max(b - a, 1e-6), 0, 1); return t * t * (3 - 2 * t)

def vnoise(h, w, cells, seed):
    rng = np.random.default_rng(seed); cells = max(2, int(cells)); g = rng.random((cells, cells))
    ys = np.arange(h) * cells / h; xs = np.arange(w) * cells / w
    y0 = np.floor(ys).astype(int) % cells; y1 = (y0 + 1) % cells; x0 = np.floor(xs).astype(int) % cells; x1 = (x0 + 1) % cells
    fy = ys - np.floor(ys); fx = xs - np.floor(xs)
    fy = (fy * fy * (3 - 2 * fy))[:, None]; fx = (fx * fx * (3 - 2 * fx))[None, :]
    a = g[np.ix_(y0, x0)]; b = g[np.ix_(y0, x1)]; c = g[np.ix_(y1, x0)]; d = g[np.ix_(y1, x1)]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy

def planks(size, n, base, var, seam, seed, vertical=False, butts=2, seam_w=0.035):
    """boards across the image (or down it if vertical): a flat tone per board length, soft seams, butt joints"""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:size, 0:size] / size
    if vertical: x, y = y, x
    row = np.floor(y * n).astype(int) % n; p = (y * n) % 1.0
    offs = rng.random((n, butts + 1))
    seg = np.zeros_like(x, dtype=int)
    for k in range(butts): seg += (x > ((k + offs[row, k] * 0.6 + 0.2) / butts)).astype(int)
    tone = rng.uniform(-1, 1, (n, butts + 2))
    col = rgb(base)[None, None, :] * (1 + var * tone[row, seg][..., None])
    col *= (1 + 0.06 * (1 - smoothstep(p, 0.0, 0.35)) - 0.07 * smoothstep(p, 0.65, 1.0))[..., None]
    gap = 1 - smoothstep(np.minimum(p, 1 - p), 0.0, seam_w)
    bx = np.ones_like(x)
    for k in range(butts): bx = np.minimum(bx, np.abs(x - (k + offs[row, k] * 0.6 + 0.2) / butts) * n * 3)
    gap = np.maximum(gap, 1 - smoothstep(bx, 0.0, 0.06))
    col = col * (1 - gap[..., None]) + rgb(seam)[None, None, :] * gap[..., None]
    col *= (0.97 + 0.06 * vnoise(size, size, 3, seed + 7))[..., None]
    return col

def cloth(size, base, seam, seed, panels=(4, 3)):
    """canvas / burlap: soft panels with stitched seams"""
    y, x = np.mgrid[0:size, 0:size] / size
    rng = np.random.default_rng(seed)
    col = rgb(base)[None, None, :] * (0.985 + 0.03 * vnoise(size, size, 3, seed))[..., None]
    pid = (np.floor(x * panels[0]) * 7 + np.floor(y * panels[1]) * 3).astype(int) % 13
    col *= (1 + 0.025 * rng.uniform(-1, 1, 13)[pid])[..., None]
    for k, f in ((0, panels[0]), (1, panels[1])):
        q = ((x if k == 0 else y) * f) % 1.0
        line = 1 - smoothstep(np.minimum(q, 1 - q), 0.0, 0.012)
        stitch = line * (np.sin(((y if k == 0 else x) * 220) * TAU) > 0)
        col = col * (1 - 0.5 * line[..., None]) + rgb(seam)[None, None, :] * 0.5 * line[..., None]
        col *= (1 - 0.06 * stitch)[..., None]
    return col

def rope(size, a='#a8875a', b='#ccb07a'):
    y, x = np.mgrid[0:size, 0:size] / size
    band = smoothstep(np.sin((x * 6 + y * 30) * TAU) * 0.5 + 0.5, 0.35, 0.65)
    return rgb(a)[None, None, :] * (1 - band[..., None]) + rgb(b)[None, None, :] * band[..., None]

def save(name, arr, texdir):
    h, w = arr.shape[:2]
    rgba = np.ones((h, w, 4), np.float32); rgba[..., :3] = np.clip(arr, 0, 1)
    img = bpy.data.images.new(name, w, h, alpha=False); img.colorspace_settings.name = 'sRGB'
    img.pixels.foreach_set(rgba.ravel())
    os.makedirs(texdir, exist_ok=True)
    img.filepath_raw = os.path.join(texdir, name + '.png'); img.file_format = 'PNG'; img.save(); img.pack()
    return img

def textured(name, image, rough=0.8, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    tb = nt.nodes.new('ShaderNodeTexImage'); tb.image = image
    nt.links.new(tb.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    return m

def plain(name, hexcol, rough=0.8, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*lin(hexcol), 1)
    b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    return m

# the shared palette (warm painted wood, cream canvas, slate iron, brass, red accent)
PAL = {'iron': '#4a4a4f', 'iron_dark': '#34343a', 'brass': '#d4a24e', 'trim': '#a8402f', 'timber': '#8f5a36'}
