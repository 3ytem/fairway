"""
Fairway - the world from the painted map (_sources/map/Fairwaymap.png, the user's own map).

The painting is read as a chart: dark water, islands in colour. Every island keeps its outline and its character -
the forested west, the snowy range to the north, the green central island under its white peak, the eastern desert
with its crater, the brown southwestern plateau, the small snowy south island and the scattered islets - and is
given heights and ground materials to match. The paper's edge, the compass rose and the drawn clouds are left out.

  python3 tools/import_map.py [path/to/map.png]      -> public/world/fairway.fwz (+ tools/out/map_*.png previews)

The file is the game's own map format (src/world/mapstore.js: 'FWM1', JSON meta, Float32 heights, RGBA mask,
RGBA mask2; gzip on top), loaded by src/world/data.js as the default world.
"""
import sys, os, json, gzip, struct
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as ndi

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, '_sources', 'map', 'Fairwaymap.png')
OUT = os.path.join(ROOT, 'public', 'world', 'fairway.fwz')   # gzip; not .gz (the dev server would unpack it)
PREV = os.path.join(ROOT, 'tools', 'out')

SIZE, N = 4096, 2049            # metres, samples (2 m): the islands are big
CELL = SIZE / (N - 1)
MPP = SIZE / 1536               # metres per map pixel (the map's width fills the world)
rng = np.random.default_rng(7)

# ---------------------------------------------------------------- read the chart
img = Image.open(SRC).convert('RGB')
W, H_ = img.size
blur = np.asarray(img.filter(ImageFilter.GaussianBlur(2.5))).astype(np.float32)
soft = np.asarray(img.filter(ImageFilter.GaussianBlur(6))).astype(np.float32)
R, G, B = blur[..., 0], blur[..., 1], blur[..., 2]
lum = (R + G + B) / 3
sea = (lum < 64) & (R - B < 13)
land = ~sea
land[300:760, 1458:1470] = False     # the eastern desert runs into the paper's edge: cut it free
# thin joins (a drawn cloud touching an island, the paper's edge touching a cloud) are broken by eroding first;
# what survives is grown back over the land it came from
core = ndi.binary_erosion(land, iterations=4)
lab, nl = ndi.label(core, structure=np.ones((3, 3)))
objs = ndi.find_objects(lab)
area = ndi.sum(np.ones_like(lab), lab, index=np.arange(1, nl + 1))
cent = ndi.center_of_mass(np.ones_like(lab), lab, index=np.arange(1, nl + 1))   # (y, x)

# not land: the paper's edge (anything touching the border), the compass rose, the drawn clouds
SKIP = [(185, 180, 110), (175, 655, 70), (345, 830, 60), (1060, 925, 120), (1395, 245, 70), (1385, 330, 60), (1435, 690, 80), (1280, 230, 1)]
keep = np.zeros(nl + 1, bool)
for i, sl in enumerate(objs, start=1):
    y0, y1, x0, x1 = sl[0].start, sl[0].stop, sl[1].start, sl[1].stop
    if y0 <= 40 or x0 <= 40 or y1 >= H_ - 40 or x1 >= W - 40: continue      # the paper (its burnt rim is dark)
    cy, cx = cent[i - 1]
    if area[i - 1] < 4: continue
    if any((cx - sx) ** 2 + (cy - sy) ** 2 < r * r for sx, sy, r in SKIP if r > 1): continue
    keep[i] = True
landm = ndi.binary_dilation(keep[lab], iterations=6, mask=land)
# fill small holes (paint speckle); larger ones stay as lakes
holes = ndi.binary_fill_holes(landm) & ~landm
hl, nh = ndi.label(holes)
ha = ndi.sum(np.ones_like(hl), hl, index=np.arange(1, nh + 1))
hc = [ndi.mean(blur[..., c], hl, index=np.arange(1, nh + 1)) for c in range(3)]
for i, a in enumerate(ha, start=1):
    bluish = hc[2][i - 1] > hc[0][i - 1] - 1          # painted water is blue-grey; dark woods read as dark too
    if a < 160 or (a < 4000 and not bluish): landm[hl == i] = True
lab2, nl2 = ndi.label(landm, structure=np.ones((3, 3)))
area2 = ndi.sum(np.ones_like(lab2), lab2, index=np.arange(1, nl2 + 1))
cent2 = ndi.center_of_mass(np.ones_like(lab2), lab2, index=np.arange(1, nl2 + 1))

# the named islands (map pixels inside them); every other piece of land is an islet
NAMED = {'north': (800, 270), 'west': (330, 450), 'central': (760, 700), 'east': (1290, 560), 'southwest': (230, 740), 'south': (470, 890)}
island_of = {}
_near = ndi.distance_transform_edt(lab2 == 0, return_distances=False, return_indices=True)
for name, (px, py) in NAMED.items():
    k = lab2[_near[0][py, px], _near[1][py, px]]     # the land nearest the point
    island_of[int(k)] = name
print('islands:', len(area2), {n: int(area2[k - 1]) for k, n in island_of.items()})

# ---------------------------------------------------------------- onto the world grid
xs = np.linspace(-SIZE / 2, SIZE / 2, N)
X, Z = np.meshgrid(xs, xs)                       # Z grows south (the map's down)
PX = X / MPP + W / 2 - 0.5
PY = Z / MPP + H_ / 2 - 0.5
def sample(a, order=1, cval=0.0):
    return ndi.map_coordinates(a, [PY, PX], order=order, mode='constant', cval=cval)
mf = ndi.gaussian_filter(landm.astype(np.float32), 0.9)
# a little sub-pixel wobble in the coastline
wob = ndi.gaussian_filter(rng.standard_normal((N // 8 + 1, N // 8 + 1)), 1.2)
wob = ndi.zoom(wob, N / wob.shape[0], order=1)[:N, :N]
L = sample(mf) + wob * 0.12 > 0.5
isl = sample(lab2.astype(np.float32), order=0).astype(int)
isl = np.where(L, isl, 0)
# islets the wobble made: nearest island label for land that sampled as 0
if (L & (isl == 0)).any():
    idx = ndi.distance_transform_edt(isl == 0, return_distances=False, return_indices=True)
    isl = np.where(L, isl[idx[0], idx[1]], 0)
# the floating region: the islets scattered north-east of the desert float in the sky over a sea of sheer stacks
FLOAT_BOX = (1060, 80, 1400, 400)          # map pixels x0, y0, x1, y1
floaters, stacks = [], []
frng = np.random.default_rng(11)
for k in range(1, nl2 + 1):
    if k in island_of: continue
    cy, cx = cent2[k - 1]
    if not (FLOAT_BOX[0] < cx < FLOAT_BOX[2] and FLOAT_BOX[1] < cy < FLOAT_BOX[3]): continue
    wx, wz = (cx - W / 2) * MPP, (cy - H_ / 2) * MPP
    r = float(np.sqrt(area2[k - 1] / np.pi) * MPP)
    if area2[k - 1] > 250:
        floaters.append([round(wx, 1), round(110 + frng.random() * 150, 1), round(wz, 1), round(min(260, r * 1.05), 1), int(frng.integers(1, 9999))])
        isl[isl == k] = 0
    else:
        stacks.append((wx, wz, max(14, r * 0.8), 90 + frng.random() * 140))
L = isl > 0
for _ in range(34):    # more stacks standing out of the water between them
    px_, py_ = frng.uniform(FLOAT_BOX[0], FLOAT_BOX[2]), frng.uniform(FLOAT_BOX[1], FLOAT_BOX[3])
    if landm[int(py_), int(px_)]: continue
    stacks.append(((px_ - W / 2) * MPP, (py_ - H_ / 2) * MPP, 10 + frng.random() * 26, 60 + frng.random() * 170))
# the islands in the sky are twice as big as painted (and a little higher); where two would now overlap, both are
# shrunk just enough to clear each other
for f in floaters: f[3] = round(min(560.0, f[3] * 2.1), 1); f[1] = round(f[1] * 1.35, 1)
floaters.sort(key=lambda f: -f[3])
for i in range(1, len(floaters)):
    # each smaller island is pushed out from every bigger one it would overlap
    for _ in range(30):
        b = floaters[i]; hit = False
        for j in range(i):
            a = floaters[j]
            dx, dz = b[0] - a[0], b[2] - a[2]; d = float(np.hypot(dx, dz)) or 1.0; need = (a[3] + b[3]) * 1.08
            if d < need: b[0] = round(a[0] + dx / d * need, 1); b[2] = round(a[2] + dz / d * need, 1); hit = True
        if not hit: break
print('floating islands:', len(floaters), [(round(f[0]), round(f[2]), f[3]) for f in floaters], 'stacks:', len(stacks))

din = ndi.distance_transform_edt(L).astype(np.float32) * CELL          # m inland
dout = ndi.distance_transform_edt(~L).astype(np.float32) * CELL        # m out to sea
name = np.full(isl.shape, 'islet', dtype=object)
for k, n in island_of.items(): name[isl == k] = n

def sm(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def fbm(scale, octaves=4, seed=0, sx=1.0):
    r = np.random.default_rng(seed); out = np.zeros((N, N), np.float32); amp = 1.0; tot = 0
    for o in range(octaves):
        n = max(4, int(SIZE / scale * 2 ** o))
        g = ndi.zoom(r.standard_normal((n, max(4, int(n * sx)))).astype(np.float32), (N / n, N / max(4, int(n * sx))), order=3)[:N, :N]
        out += g * amp; tot += amp; amp *= 0.5
    return out / tot
def warp(a, sx, sz, amt):
    """displace a field by two noise fields (folded, wind-carved shapes instead of blobs)"""
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    return ndi.map_coordinates(a, [yy + sz * amt, xx + sx * amt], order=1, mode='nearest')
def ridges(scale, octaves=5, seed=0, sx=1.0, gain=0.55):
    """ridged multifractal: sharp crests, each octave strongest where the last was high (crests stay crisp,
    valleys stay smooth)"""
    r = np.random.default_rng(seed); out = np.zeros((N, N), np.float32); w = np.ones((N, N), np.float32); amp = 1.0; tot = 0
    for o in range(octaves):
        n = max(4, int(SIZE / scale * 2 ** o))
        g = ndi.zoom(r.standard_normal((n, max(4, int(n * sx)))).astype(np.float32), (N / n, N / max(4, int(n * sx))), order=3)[:N, :N]
        v = (1 - np.abs(np.tanh(g * 1.2))) ** 2
        v *= w; w = np.clip(v * 1.6, 0, 1)
        out += v * amp; tot += amp; amp *= gain
    out /= tot
    return np.clip(out / np.percentile(out, 99.5), 0, 1.15)
W1, W2 = fbm(500, 3, 21), fbm(500, 3, 22)

# the painting's own colours, sampled: snow-white, desert tan, dark forest green
Rs, Gs, Bs = [sample(soft[..., c], cval=50) for c in range(3)]
Ls = (Rs + Gs + Bs) / 3
whiteness = sm(95, 140, Ls) * sm(55, 25, Rs - Bs)               # pale and grey: snow, ice, bare rock
sandy = sm(55, 80, Rs - Bs) * sm(95, 130, Ls)                    # warm, light: sand
darkgreen = sm(75, 55, Ls) * sm(4, 12, Gs - Bs)                  # the dark woods

# ---------------------------------------------------------------- heights
mask_of = lambda n: (name == n)
h = np.zeros((N, N), np.float32)
lowland = 1.2 + 16 * sm(0, 220, din) + 10 * sm(120, 520, din)
roll = warp(fbm(420, 4, 1), W1, W2, 30) * 14 * sm(40, 240, din)
h += np.where(L, lowland + roll, 0)
# beaches: a gentle shelf for the first metres inland
h = np.where(L, np.minimum(h, 0.35 + din * 0.08 + 18 * sm(40, 140, din)), h)

def massif(mask, top, scale, seed, sx=1.0, terr=0.0):
    """a mountain mass: warped ridged noise, rising with distance inland, its crests sharp, its flanks gullied,
    a touch of terracing on the rock (stylized strata)"""
    r = warp(ridges(scale, 6, seed, sx), W1, W2, 45)
    m = top * r ** 1.25 * sm(20, 220, din)
    if terr > 0:
        step = top / 14
        m = m * (1 - terr) + (np.floor(m / step) + sm(0.55, 1.0, (m / step) % 1)) * step * terr
    return np.where(mask, m, 0)
# north: a snowy range of long east-west ridges, highest where the painting is whitest
n_ = mask_of('north')
h += massif(n_, 380, 600, 2, sx=0.55, terr=0.0) * (0.7 + 0.6 * whiteness)   # no terracing: it read as hard black bands + n_ * 50 * sm(40, 260, din)
# central: the great white peak, its ridges running down from the summit, green hills round it
c_ = mask_of('central')
PKX, PKZ = (845 - W / 2) * MPP, (585 - H_ / 2) * MPP
dpk = np.hypot(X - PKX, Z - PKZ); apk = np.arctan2(Z - PKZ, X - PKX)
rr = 520 * (1 + 0.14 * np.sin(apk * 5 + 0.7) + 0.06 * np.sin(apk * 11) + 0.1 * W1)
kp = np.clip(1 - dpk / rr, 0, 1)
spokes = (1 - np.abs(np.sin(apk * 6.5 + W1 * 3.5 + W2 * 2 + dpk * 0.006))) ** 3            # ridges radiating from the summit
gul = warp(ridges(260, 5, 3), W1, W2, 30)
peak = 470 * kp ** 1.9 * (0.8 + 0.12 * spokes * kp ** 0.3 + 0.22 * gul)
h += c_ * (peak + 26 * sm(60, 400, din) * (fbm(320, 3, 3) * 0.5 + 0.5))
h += massif(c_ & (kp <= 0), 70, 500, 31) * 0.6
# west: forested hills, rounded, with a few rocky knuckles
w_ = mask_of('west')
h += w_ * sm(40, 240, din) * (30 + 60 * (warp(fbm(400, 4, 4), W1, W2, 30) * 0.5 + 0.5) ** 2 + 26 * darkgreen)
h += massif(w_, 90, 420, 41) * 0.5
# east: the desert - long transverse dunes, a crater, and rock fins standing out of the sand
e_ = mask_of('east')
CRX, CRZ = (1282 - W / 2) * MPP, (493 - H_ / 2) * MPP
dcr = np.hypot(X - CRX, Z - CRZ)
ph = (X * 0.017 + np.sin(Z * 0.009) * 1.6 + W1 * 1.2) / (2 * np.pi); r_ = ph - np.floor(ph)
prof = np.where(r_ < 0.78, np.sin(r_ / 0.78 * np.pi / 2), np.cos((r_ - 0.78) / 0.22 * np.pi / 2))
dunes = 26 * prof ** 2 * (0.6 + 0.4 * (fbm(600, 2, 5) * 0.5 + 0.5)) * sm(60, 220, din) * sm(140, 280, dcr)
rim = 90 * np.exp(-((dcr - 160) / 42) ** 2) - 34 * (1 - sm(80, 160, dcr))
fins = 70 * sm(0.72, 0.86, warp(ridges(300, 3, 6, sx=0.4), W1, W2, 25)) * sm(200, 500, din) * sm(240, 400, dcr)
h += e_ * (dunes + rim * sm(20, 120, din) + fins + 8)
# southwest: a brown plateau with stepped cliffs
s_ = mask_of('southwest')
pl = 110 * sm(40, 140, din) + 18 * fbm(240, 3, 5)
q_ = pl / 16                                    # mesa steps with rounded shoulders (Redhollow keeps its cliffs), not knife edges
h += s_ * ((np.floor(q_) + sm(0.62, 1.0, q_ % 1)) * 16 * 0.7 + pl * 0.3)
# south: a snowy hill
so_ = mask_of('south')
h += massif(so_, 160, 380, 7) + so_ * sm(20, 160, din) * 30
# islets: rocky knolls, steep sides
i_ = mask_of('islet')
h += i_ * (4 + 26 * sm(0, 50, din) * (fbm(160, 3, 6) * 0.5 + 0.8))

# the sea: shelving down from the shore
depth = 0.25 + 3.5 * sm(0, 50, dout) + 30 * sm(40, 500, dout) + 3 * fbm(600, 3, 8) * sm(20, 120, dout)   # no step at the waterline
H = np.where(L, np.maximum(h, 0.3), -np.maximum(depth, 0.2)).astype(np.float32)
# sea stacks in the floating region: sheer pillars of layered rock, flat-topped, grass on top
for (sx_, sz_, sr, sh_) in stacks:
    d = np.hypot(X - sx_, Z - sz_) + 4 * W1
    prof = sh_ * (1 - sm(sr * 0.82, sr, d)) * (1 + 0.04 * W2)
    H = np.maximum(H, np.where(d < sr * 1.05, prof - 6 * sm(sr * 0.9, sr * 1.05, d), H))
for nm_, m_ in (('north', n_), ('central', c_), ('west', w_), ('east', e_), ('sw', s_), ('south', so_)): print('height', nm_, round(float(H[m_].max()), 1), round(float(np.percentile(H[m_], 90)), 1))
H = ndi.gaussian_filter(H, 0.7)          # no steps between samples
H = np.round(H * 100) / 100              # centimetres (smaller file)
L = H > 0.05

# ---------------------------------------------------------------- materials
gx, gz = np.gradient(H, CELL)
slope = np.hypot(gx, gz)                 # rise per metre
sand = np.clip(np.maximum(sm(3.5, 1.2, H) * L, e_ * (1 - sm(1.2, 2.4, slope))), 0, 1)
sand = np.maximum(sand, sandy * 0.6 * L)
forest = L * np.clip((w_ + c_ + i_ * 0.6) * darkgreen * 1.4, 0, 1) * (1 - sand)
dirt = L * np.clip(s_ * 0.85 + (Rs - Gs > 14) * 0.3 * (1 - e_), 0, 1) * (1 - sand)
grass = L * np.clip(1 - sand - forest - dirt, 0, 1)
rock = L * np.clip(sm(0.65, 1.1, slope) + n_ * 0.35 * sm(60, 120, H) + s_ * sm(0.45, 0.8, slope), 0, 1)
snow = L * np.clip(n_ * sm(14, 40, H) * (1 - sm(0.9, 1.3, slope) * 0.7) + c_ * sm(250, 320, H) + so_ * sm(6, 18, H), 0, 1)
# soft ground you wade through: the deep snow, and patches of flour-soft dunes in the wastes
softdune = e_ * sm(0.55, 0.72, fbm(380, 3, 31) * 0.5 + 0.5) * sm(60, 200, din) * (1 - sm(0.5, 0.8, slope))
soft = np.clip(np.maximum(snow * (1 - sm(0.8, 1.2, slope)), softdune * 0.5), 0, 1)
u8 = lambda a: np.clip(a * 255, 0, 255).astype(np.uint8)
mask = np.stack([u8(sand), u8(grass), u8(dirt), u8(forest)], -1)
mask2 = np.stack([u8(rock), u8(snow), u8(soft), np.full_like(u8(rock), 255)], -1)    # B: softness (deep snow 1, soft dunes 0.5)

# ---------------------------------------------------------------- places
def w(px, py): return [round((px - W / 2) * MPP, 1), round((py - H_ / 2) * MPP, 1)]
def onland(p, r=40):
    """nearest flattish land to p"""
    i, j = int(round((p[0] + SIZE / 2) / CELL)), int(round((p[1] + SIZE / 2) / CELL))
    best = None
    for dj in range(-r, r + 1, 2):
        for di in range(-r, r + 1, 2):
            ii, jj = i + di, j + dj
            if 0 <= ii < N and 0 <= jj < N and H[jj, ii] > 2 and slope[jj, ii] < 0.25:
                d = di * di + dj * dj
                if best is None or d < best[0]: best = (d, ii, jj)
    if not best: return p
    return [round(best[1] * CELL - SIZE / 2, 1), round(best[2] * CELL - SIZE / 2, 1)]
# open, gentle ground for the town and the berth: flatten round them later in town.js; here pick spots
ZONES = {
    'spawn': onland(w(690, 770)), 'plaza': onland(w(690, 770)), 'village': onland(w(640, 690), 60), 'outpost': onland(w(330, 470), 60),
    'berth': onland(w(735, 805), 40), 'props': onland(w(705, 760)), 'cloaks': onland(w(680, 780)),
    'mountain': w(845, 585), 'floating': w(1230, 240), 'dunes': w(1300, 610), 'forest': onland(w(300, 420)), 'beach': onland(w(640, 840)),
    'pond': onland(w(250, 520)), 'north': w(800, 270), 'desert': w(1290, 560), 'plateau': w(230, 740), 'crater': w(1282, 493),
    'swatches': onland(w(690, 770)), 'ramps': onland(w(690, 770)),
}
sx, sz = ZONES['spawn']
meta = {
    'kind': 'fairway', 'version': 1, 'n': N, 'mn': N, 'size': SIZE, 'cx': 0, 'cz': 0,
    'spawn': [sx, float(H[int((sz + SIZE / 2) / CELL), int((sx + SIZE / 2) / CELL)]) + 0.5, sz],
    'streams': [], 'waterfalls': [], 'pool': {'x': 0, 'z': 0, 'r': 0, 'level': -1e9},
    'stacks': [[round(float(a), 1), round(float(b), 1), round(float(c), 1), round(float(d), 1)] for (a, b, c, d) in stacks],
    'wormGrounds': [ZONES['dunes']], 'nests': [w(1210, 640), w(1360, 600), w(1180, 520), w(1330, 470)], 'floaters': floaters,
    'moor': {'x': ZONES['berth'][0], 'z': ZONES['berth'][1], 'yaw': 0},
    'zones': ZONES, 'swatches': [], 'ramps': [], 'snowLine': 175, 'source': os.path.basename(SRC),
}

# ---------------------------------------------------------------- write
js = json.dumps(meta).encode()
pad = (4 - (8 + len(js)) % 4) % 4
buf = b'FWM1' + struct.pack('<I', len(js) + pad) + js + b' ' * pad + H.astype('<f4').tobytes() + mask.tobytes() + mask2.tobytes()
os.makedirs(os.path.dirname(OUT), exist_ok=True)
with gzip.open(OUT, 'wb', compresslevel=9) as f: f.write(buf)
print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB; height', float(H.min()), float(H.max()), 'zones', ZONES)

# previews: a shaded relief and the materials
os.makedirs(PREV, exist_ok=True)
sh = np.clip(0.55 + (-gx * 0.7 - gz * 0.7) * 1.2, 0, 1)
col = np.zeros((N, N, 3), np.float32)
col[:] = [0.12, 0.22, 0.32]
for m, c in ((sand, (0.86, 0.74, 0.5)), (grass, (0.42, 0.58, 0.3)), (dirt, (0.5, 0.38, 0.27)), (forest, (0.2, 0.36, 0.2))):
    col += (m[..., None] * (np.array(c) - col)) * L[..., None]
col = col * (1 - rock[..., None] * 0.6) + rock[..., None] * 0.6 * np.array([0.5, 0.48, 0.46])
col = col * (1 - snow[..., None]) + snow[..., None] * np.array([0.95, 0.96, 1.0])
col = np.where(L[..., None], col * sh[..., None], col * (0.7 + 0.3 * np.exp(-dout / 80))[..., None])
Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8)).resize((1024, 1024)).save(os.path.join(PREV, 'map_relief.png'))
