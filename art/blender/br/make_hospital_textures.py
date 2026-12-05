#!/usr/bin/env python3
"""Four textures for the Central Hospital quarter and Skyline Residences' new towers (owner,
2026-12-05: "introduce new textures and color combinations that are not already heavily used across
the map"; original work, procedural). Written beside the textured kit's set (art/br/blackwater/tex):

  limestone  light dressed limestone in courses of 300 mm, blocks of 600-900 mm, fine fossil
             speckle and soft weathering; near white, a building's tint warms or greys it.
  panel      rainscreen facade panels, 1200 x 600 mm on open 12 mm joints, each panel its own
             faint shade and a soft rain streak under its top joint; neutral light grey, so one
             material gives the terracotta, muted green and muted blue panels by tint.
  seam       standing-seam metal cladding, seams every 400 mm, faint vertical streaking and
             oil-canning; neutral mid grey, tinted anthracite, bronze or green.
  slats      weathered timber slats, 90 mm boards on 20 mm shadow gaps, silvered grain; it keeps
             its wood colour (tint it near white).

Each is 512 px and tiles; the patterns are coarse enough not to shimmer once mipped (no detail
under ~4 px at 512, the joints soft-edged), and the per-panel variation is low (the facades are
read from far off as their tint, the far LODs take the average).

    python3 art/blender/br/make_hospital_textures.py

Tiles (textured-kit.mjs MATERIALS): limestone 2.4 m (8 courses), panel 2.4 m (2 x 4 panels), seam
2.0 m (5 pans), slats 1.6 m (silvered boards: 16 of 100 mm).
"""
import numpy as np
from PIL import Image, ImageFilter

OUT = "art/br/blackwater/tex"
N = 512
rng = np.random.default_rng(20261205)


def save(name, rgb):
    img = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), "RGB")
    img.save(f"{OUT}/{name}.jpg", quality=88, optimize=True)


def fbm(scale, octaves=4):
    """Tileable value noise in 0..1 (wrapped, upsampled random grids)."""
    out = np.zeros((N, N))
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        cells = scale * (2**o)
        g = rng.random((cells, cells))
        g = np.concatenate([g, g[:1]], 0)
        g = np.concatenate([g, g[:, :1]], 1)
        img = Image.fromarray((g * 255).astype(np.uint8)).resize((N + N // cells, N + N // cells), Image.BICUBIC)
        a = np.asarray(img, dtype=float)[:N, :N] / 255
        out += a * amp
        tot += amp
        amp *= 0.5
    out /= tot
    return (out - out.min()) / (out.max() - out.min() + 1e-9)


def soft(mask, r=0.8):
    m = Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))
    return np.asarray(m, dtype=float) / 255


Y = np.arange(N)[:, None] * np.ones((1, N))
X = np.arange(N)[None, :] * np.ones((N, 1))

# ------------------------------------------------------------------ limestone
courses = 8
ch = N / courses
row = (Y // ch).astype(int)
# Blocks of 2, 3 or 4 units of 150 mm along each course (a unit is 32 px), staggered.
joints = np.zeros((N, N))
shade = np.zeros((N, N))
for r in range(courses):
    x, cuts = int(rng.integers(0, 4)) * 32, []
    while x < N + 160:
        cuts.append(x % N)
        x += int(rng.choice([64, 96, 128]))
    cuts = sorted(set(cuts))
    y0, y1 = int(r * ch), int((r + 1) * ch)
    for i, c in enumerate(cuts):
        nxt = cuts[(i + 1) % len(cuts)] + (N if i + 1 == len(cuts) else 0)
        span = np.arange(c, nxt) % N
        shade[y0:y1, span] = rng.normal(0, 1)
        joints[y0:y1, c] = 1
    joints[y0, :] = 1
j = soft(joints, 0.9)
speck = (rng.random((N, N)) > 0.985).astype(float)
speck = soft(speck, 0.5)
v = 222 + 5 * shade + (fbm(24, 3) - 0.5) * 16 + (fbm(4, 3) - 0.5) * 12 - speck * 25
v = v * (1 - 0.32 * np.clip(j * 2.2, 0, 1))
img = np.stack([v * 1.0, v * 0.975, v * 0.92], -1)
save("limestone", img)

# ------------------------------------------------------------------ rainscreen panels
pw, ph = N / 2, N / 4
col = (X // pw).astype(int)
row = (Y // ph).astype(int)
tone = rng.normal(0, 1, (4, 2))
fx, fy = (X % pw) / pw, (Y % ph) / ph
gap = ((fx < 0.012) | (fy < 0.024)).astype(float)
g = soft(gap, 0.7)
# A faint streak down from each panel's top joint (the water off the joint), in a few columns.
streak = np.asarray(Image.fromarray((rng.random((4, 64)) * 255).astype(np.uint8)).resize((N, N), Image.BICUBIC), float) / 255
streak = np.clip(streak - 0.55, 0, 1) * np.exp(-fy * 3.0)
v = 206 + 4.5 * tone[row % 4, col % 2] + (fbm(16, 3) - 0.5) * 8 - streak * 26
v = v * (1 - 0.42 * np.clip(g * 1.8, 0, 1))
img = np.stack([v, v * 0.99, v * 0.975], -1)
save("panel", img)

# ------------------------------------------------------------------ standing seam
pans = 5
pw = N / pans
fx = (X % pw) / pw
seam = np.exp(-((fx - 0.0) ** 2) / 0.0006) + np.exp(-((fx - 1.0) ** 2) / 0.0006)
shadow = np.exp(-((fx - 0.035) ** 2) / 0.0012)
can = np.sin(fx * np.pi) * (fbm(3, 2) - 0.5)
vert = np.asarray(Image.fromarray((rng.random((8, N)) * 255).astype(np.uint8)).resize((N, N), Image.BICUBIC), float) / 255
v = 150 + seam * 46 - shadow * 34 + can * 18 + (vert - 0.5) * 10 + (fbm(12, 3) - 0.5) * 6
img = np.stack([v * 0.98, v, v * 1.02], -1)
save("seam", img)

# ------------------------------------------------------------------ weathered slats
boards = 16
bw = N / boards
fx = (X % bw) / bw
b = (X // bw).astype(int) % boards
gapm = soft(((fx > 0.82)).astype(float), 0.6)
grain = fbm(2, 5)
lines = np.sin(Y / 3.1 + grain * 7 + b * 1.7) * 0.5 + 0.5
own = rng.normal(0, 1, boards)[b]
silver = fbm(5, 3)
wood = 150 + own * 10 + lines * 16 + (grain - 0.5) * 30
# Silvered (grey) where the weather took the stain, warm brown elsewhere.
r = wood * (0.95 - 0.12 * silver)
gg = wood * (0.83 - 0.02 * silver)
bb = wood * (0.68 + 0.12 * silver)
img = np.stack([r, gg, bb], -1) * (1 - 0.5 * gapm)[..., None]
save("slats", img)
print("limestone, panel, seam, slats ->", OUT)
