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

def plaster(size, base, seed, var=0.06):
    """lime-washed plaster / adobe: soft mottling, a few hairline cracks, darker toward the bottom edge of the tile"""
    rng = np.random.default_rng(seed)
    col = rgb(base)[None, None, :] * (1 - var + 2 * var * (0.6 * vnoise(size, size, 4, seed) + 0.4 * vnoise(size, size, 11, seed + 3)))[..., None]
    y, x = np.mgrid[0:size, 0:size] / size
    for _ in range(4):
        x0, y0, a = rng.random(), rng.random(), rng.random() * TAU
        d = np.abs((x - x0) * np.sin(a) - (y - y0) * np.cos(a)) + 0.4 * np.abs((x - x0) * np.cos(a) + (y - y0) * np.sin(a)) ** 2
        crack = (1 - smoothstep(d, 0.0, 0.004)) * (np.hypot(x - x0, y - y0) < 0.18)
        col *= (1 - 0.25 * crack)[..., None]
    return col

def stones(size, base, mortar, seed, rows=6):
    """coursed stone: rounded blocks of varied tone in a pale mortar"""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:size, 0:size] / size
    row = np.floor(y * rows).astype(int); off = (row % 2) * 0.5 / 3
    xs = (x * 3 + off) % 1.0; colid = np.floor(x * 3 + off).astype(int)
    p = (y * rows) % 1.0
    tone = rng.uniform(-1, 1, (rows, 5))[row, colid % 5]
    col = rgb(base)[None, None, :] * (1 + 0.12 * tone[..., None])
    edge = np.minimum(np.minimum(p, 1 - p) * 3 / rows * rows, np.minimum(xs, 1 - xs) * 1.0)
    gap = 1 - smoothstep(np.minimum(np.minimum(p, 1 - p) / rows * 3, np.minimum(xs, 1 - xs) / 3 * 3), 0.0, 0.03)
    col = col * (1 - gap[..., None]) + rgb(mortar)[None, None, :] * gap[..., None]
    col *= (0.95 + 0.1 * vnoise(size, size, 8, seed + 1))[..., None]
    return col

def tiles(size, base, seed, rows=10):
    """roof tiles: rows of rounded tiles, each row's lower edge in shadow"""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:size, 0:size] / size
    row = np.floor(y * rows).astype(int); p = (y * rows) % 1.0
    xs = (x * 8 + (row % 2) * 0.5) % 1.0
    tone = rng.uniform(-1, 1, (rows, 9))[row, np.floor(x * 8 + (row % 2) * 0.5).astype(int) % 9]
    col = rgb(base)[None, None, :] * (1 + 0.08 * tone[..., None])
    col *= (0.75 + 0.35 * np.sin(xs * np.pi) ** 0.6)[..., None]          # each tile's round
    col *= (1 - 0.35 * smoothstep(p, 0.75, 1.0))[..., None]               # shade under the next row
    return col

def cobbles(size, base, gap, seed, n=9):
    """round cobbles in a dark joint"""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:size, 0:size] / size
    gx, gy = x * n, y * n
    ix, iy = np.floor(gx).astype(int), np.floor(gy).astype(int)
    jx = rng.uniform(0.3, 0.7, (n + 1, n + 1)); jy = rng.uniform(0.3, 0.7, (n + 1, n + 1))
    best = np.full(x.shape, 9.0); second = np.full(x.shape, 9.0); tone = np.zeros(x.shape)
    tones = rng.uniform(-1, 1, (n + 2, n + 2))
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            # wrap the cells round the tile's edge so the texture repeats without a seam (a dark grid otherwise)
            ux, uy = ix + dx, iy + dy
            cx = ux % n; cy = uy % n
            px = ux + jx[cy, cx]; py = uy + jy[cy, cx]
            dd = np.hypot(gx - px, gy - py)
            m = dd < best
            second = np.where(m, best, np.minimum(second, dd)); tone = np.where(m, tones[cy, cx], tone); best = np.where(m, dd, best)
    edge = smoothstep(second - best, 0.0, 0.12)
    col = rgb(base)[None, None, :] * (1 + 0.12 * tone[..., None]) * (0.85 + 0.15 * (1 - best))[..., None]
    return col * edge[..., None] + rgb(gap)[None, None, :] * (1 - edge[..., None])
