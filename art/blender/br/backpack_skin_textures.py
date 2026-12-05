"""
Backpack skins' textures (src/lib/fps/br/backpack-skins.ts, backpack-skin-material.ts).

Every texture tiles: the skins are laid on the packs in their own space (triplanar), not on the
packs' photo-scanned UV atlases, which are cut into hundreds of islands (a pattern drawn on them
would break at every island's edge). One set serves all three levels (each level its own scale
and composition in the shader); the low tier takes the half-size copies.

  bp-molten     R: the magma channels (large and medium cracks: 1 in the crack, falling off
                over its glow), G: the fine cracks, B: the crust's height (plates of cooled rock,
                lumpy), A: where the rock runs hot (slow, large).
  bp-molten-nrm the crust's normal (RG, tangent space of the projection): plates, their broken
                edges, the cracks sunk between them.
  bp-noise      four tiling noise fields (RGBA) the animation flows through: the lava's
                turbulence, the nebula's drift, the RGB coat's waves.
  bp-nebula     the galaxy's clouds in colour (midnight blue, violet, magenta, cyan, a little
                warm pink), dark lanes of dust between; A: a dust field the shader drifts.

Deterministic (fixed seeds). Writes into public/fps/br/backpack-skins/.

  python3 art/blender/br/backpack_skin_textures.py
"""

import os

import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(__file__), "../../../public/fps/br/backpack-skins")
os.makedirs(OUT, exist_ok=True)


def spectral(n, seed, lo, hi, power=1.0):
    """Tiling noise: white noise filtered to frequencies lo..hi (cycles per tile), 0..1."""
    rng = np.random.default_rng(seed)
    w = rng.standard_normal((n, n))
    f = np.fft.fft2(w)
    k = np.fft.fftfreq(n) * n
    kx, ky = np.meshgrid(k, k)
    r = np.sqrt(kx * kx + ky * ky) + 1e-9
    band = np.exp(-((np.log(r / max(lo, 1e-3))) ** 2) / 2.0) if hi is None else (
        (r >= lo) & (r <= hi)
    ).astype(float)
    if hi is not None:
        band = band / r**power
    out = np.real(np.fft.ifft2(f * band))
    out -= out.min()
    return out / out.max()


def fbm(n, seed, base=4, octaves=5, gain=0.55):
    total = np.zeros((n, n))
    amp = 1.0
    norm = 0.0
    for o in range(octaves):
        f = base * 2**o
        total += amp * spectral(n, seed + 17 * o, f * 0.75, f * 1.4, power=0.0)
        norm += amp
        amp *= gain
    total /= norm
    total -= total.min()
    return total / total.max()


def voronoi(n, seed, cells, jitter=0.9):
    """Tiling Voronoi: F1, F2 (in tile units) and the cell index, points on a jittered grid."""
    rng = np.random.default_rng(seed)
    g = cells
    pts = (np.stack(np.meshgrid(np.arange(g), np.arange(g)), -1).reshape(-1, 2) + 0.5
           + (rng.random((g * g, 2)) - 0.5) * jitter) / g
    ys, xs = np.mgrid[0:n, 0:n] / n
    f1 = np.full((n, n), 9.0)
    f2 = np.full((n, n), 9.0)
    idx = np.zeros((n, n), dtype=np.int32)
    for i, (px, py) in enumerate(pts):
        dx = np.abs(xs - px)
        dy = np.abs(ys - py)
        dx = np.minimum(dx, 1 - dx)
        dy = np.minimum(dy, 1 - dy)
        d = np.sqrt(dx * dx + dy * dy)
        closer = d < f1
        f2 = np.where(closer, f1, np.minimum(f2, d))
        idx = np.where(closer, i, idx)
        f1 = np.where(closer, d, f1)
    return f1, f2, idx


def warp(field, dx, dy, amount):
    """Sample `field` (tiling) at positions moved by dx, dy (0..1 fields, centred) × amount."""
    n = field.shape[0]
    ys, xs = np.mgrid[0:n, 0:n].astype(float)
    sx = (xs + (dx - 0.5) * amount * n) % n
    sy = (ys + (dy - 0.5) * amount * n) % n
    x0 = np.floor(sx).astype(int)
    y0 = np.floor(sy).astype(int)
    fx = sx - x0
    fy = sy - y0
    x1 = (x0 + 1) % n
    y1 = (y0 + 1) % n
    a = field[y0, x0] * (1 - fx) + field[y0, x1] * fx
    b = field[y1, x0] * (1 - fx) + field[y1, x1] * fx
    return a * (1 - fy) + b * fy


def save(name, arr, size, quality=90):
    """arr: float 0..1, HxW or HxWxC; written at `size` and at half size (-low)."""
    a = np.clip(arr, 0, 1)
    img = (a * 255 + 0.5).astype(np.uint8)
    mode = {2: "L", 3: "RGB", 4: "RGBA"}[img.ndim if img.ndim == 2 else img.shape[2] + 0]
    if img.ndim == 2:
        mode = "L"
    im = Image.fromarray(img, mode)
    if im.size[0] != size:
        im = im.resize((size, size), Image.LANCZOS)
    im.save(os.path.join(OUT, f"{name}.webp"), quality=quality, method=6, exact=True)
    im.resize((size // 2, size // 2), Image.LANCZOS).save(
        os.path.join(OUT, f"{name}-low.webp"), quality=quality - 2, method=6, exact=True
    )
    print(name, im.size, os.path.getsize(os.path.join(OUT, f"{name}.webp")) // 1024, "KiB")


N = 1024

# ------------------------------------------------------------------ molten
# Cracks bend and branch: the Voronoi edges are drawn through a warped space.
wx = fbm(N, 11, base=3, octaves=4)
wy = fbm(N, 12, base=3, octaves=4)


def edges(cells, seed, amount):
    f1, f2, idx = voronoi(N, seed, cells)
    e = f2 - f1  # 0 on an edge
    return warp(e, wx, wy, amount), warp(f1, wx, wy, amount), idx


eL, f1L, _ = edges(5, 21, 0.10)   # the large magma channels
eM, f1M, idxM = edges(11, 22, 0.07)  # medium branching fractures
eS, _, _ = edges(26, 23, 0.05)   # small secondary cracks
eF, _, _ = edges(55, 24, 0.035)  # fine imperfections

# Channel widths in tile units (the large ones vary along their length).
vary = fbm(N, 31, base=6, octaves=3)
wL = 0.010 + 0.012 * vary
wM = 0.0055 + 0.004 * vary
glowL = np.exp(-np.maximum(eL - wL * 0.5, 0) / (wL * 1.4))
glowM = np.exp(-np.maximum(eM - wM * 0.5, 0) / (wM * 1.3))
# Medium cracks fade out in places (they branch off the channels rather than net everything).
keepM = np.clip((fbm(N, 32, base=5, octaves=3) - 0.30) * 2.4, 0, 1)
R = np.maximum(glowL, glowM * keepM)
wS = 0.0028 + 0.002 * vary
glowS = np.exp(-np.maximum(eS - wS * 0.5, 0) / (wS * 1.2))
keepS = np.clip((fbm(N, 33, base=7, octaves=3) - 0.35) * 2.2, 0, 1)
G = glowS * keepS
# Crust: each plate a slab, its middle raised, broken rock lumps on it.
plate = np.clip(eM / 0.05, 0, 1) ** 0.6 * np.clip(eL / 0.03, 0, 1) ** 0.5
lumps = fbm(N, 41, base=12, octaves=5, gain=0.6)
fine = fbm(N, 42, base=48, octaves=3, gain=0.5)
rng = np.random.default_rng(43)
tilt = rng.random(idxM.max() + 1)[idxM] * 0.25
B = np.clip(0.15 + 0.55 * plate + 0.25 * lumps + 0.08 * fine + tilt * plate - 0.35 * np.clip(eF < 0.004, 0, 1) * 0.3, 0, 1)
A = fbm(N, 51, base=2, octaves=3)
save("bp-molten", np.dstack([R, G, B, A]), 1024)

# The crust's normal: from the height, the cracks sunk in.
h = B * 0.6 - R * 0.35 - G * 0.12
gy, gx = np.gradient(np.pad(h, 1, mode="wrap"))
gx = gx[1:-1, 1:-1] * N / 22.0
gy = gy[1:-1, 1:-1] * N / 22.0
nz = 1.0 / np.sqrt(1 + gx * gx + gy * gy)
# (A normal map compresses less well; at 72 the relief is the same at game distances.)
save("bp-molten-nrm", np.dstack([-gx * nz * 0.5 + 0.5, -gy * nz * 0.5 + 0.5, nz]), 1024, quality=72)

# ------------------------------------------------------------------ noise (animation)
NN = 512
save(
    "bp-noise",
    np.dstack(
        [
            fbm(NN, 61, base=3, octaves=4),
            fbm(NN, 62, base=3, octaves=4),
            fbm(NN, 63, base=2, octaves=3),
            fbm(NN, 64, base=6, octaves=4),
        ]
    ),
    512,
)

# ------------------------------------------------------------------ nebula
c1 = fbm(N, 71, base=2, octaves=6, gain=0.58)
c2 = fbm(N, 72, base=3, octaves=6, gain=0.55)
c3 = fbm(N, 73, base=2, octaves=5, gain=0.6)
ux = fbm(N, 74, base=2, octaves=4)
uy = fbm(N, 75, base=2, octaves=4)
c1 = warp(c1, ux, uy, 0.22)
c2 = warp(c2, uy, ux, 0.18)
dust = warp(fbm(N, 76, base=4, octaves=6, gain=0.62), ux, uy, 0.12)


def ramp(x, lo, hi):
    return np.clip((x - lo) / (hi - lo), 0, 1)


space = np.array([0.012, 0.010, 0.045])
blue = np.array([0.08, 0.16, 0.85])
violet = np.array([0.42, 0.10, 0.95])
magenta = np.array([0.95, 0.15, 0.80])
cyan = np.array([0.15, 0.80, 1.00])
pink = np.array([1.00, 0.45, 0.55])
col = np.ones((N, N, 3)) * space
a1 = ramp(c1, 0.45, 0.85)[..., None]
a2 = ramp(c2, 0.50, 0.88)[..., None]
a3 = ramp(c3, 0.62, 0.92)[..., None]
col = col + violet * a1 * 0.9 + blue * ramp(c1, 0.35, 0.6)[..., None] * 0.5
col = col + magenta * a2 * 0.85
col = col + cyan * (a3 * a1) * 1.2
col = col + pink * ramp(c2 * c3, 0.42, 0.7)[..., None] * 0.5
# bright cores where clouds meet
core = ramp(c1 * c2, 0.42, 0.72)[..., None]
col = col + np.array([1.0, 0.8, 1.0]) * core**2 * 0.6
# dark dust lanes
col = col * (0.35 + 0.65 * ramp(dust, 0.25, 0.6))[..., None]
col = col / (1 + col * 0.35)
# A: drifting dust (the shader moves it across the clouds; one texture read for both).
save("bp-nebula", np.dstack([col, fbm(N, 77, base=3, octaves=4)]), 1024)
