#!/usr/bin/env python3
"""Textures for La Shopping's mall and garage (original work, procedural, 2026-11-29; owner: "the
shopping malls garage have same texture as forgotten ruins? please use other new realistic
texture"). The kit's `concrete` is a weathered, peeling render, and its `tiles` a crazed glaze:
right for a prison and the ruins, wrong for a new mall. These replace them there:

 - deck: a parking deck's power-floated slab: smooth grey, the trowel's soft mottling, pores,
   tyre scuffs and a few oil drips, no cracks (6 m tile);
 - castconcrete: fair-faced concrete cast against plywood forms: panel seams every 1.2 m up and
   2.4 m along, the form ties' plugged holes, bug holes and faint rain streaks (2.4 m tile);
 - polished: the mall street's floor, large polished porcelain tiles in a pale marble, 0.9 m,
   soft veins running across each tile its own way, a fine grout line (3.6 m tile).

The colour comes mostly from the tint each part keeps (the kit multiplies it in): these are pale
and near-neutral. All tile seamlessly (periodic noise and layouts). Written next to the textured
kit's set (art/br/blackwater/tex).

    python3 art/blender/br/make_mall_textures.py
"""
import numpy as np
from PIL import Image, ImageFilter

OUT = "art/br/blackwater/tex"
N = 512


def pnoise(size, seed, n=N):
    """Periodic smooth noise in [0, 1]: white noise low-passed in frequency space."""
    r = np.random.default_rng(seed).standard_normal((n, n))
    f = np.fft.fft2(r)
    k = np.fft.fftfreq(n)[:, None] ** 2 + np.fft.fftfreq(n)[None, :] ** 2
    f *= np.exp(-k * (n / size) ** 2 * 4)
    v = np.real(np.fft.ifft2(f))
    return (v - v.min()) / (v.max() - v.min())


def stretched(sx, sy, seed, n=N):
    """Periodic noise smoothed sx along x and sy along y (the larger one the streaks' length)."""
    r = np.random.default_rng(seed).standard_normal((n, n))
    f = np.fft.fft2(r)
    ky = np.fft.fftfreq(n)[:, None] ** 2
    kx = np.fft.fftfreq(n)[None, :] ** 2
    f *= np.exp(-(kx * sx**2 + ky * sy**2) * 4)
    v = np.real(np.fft.ifft2(f))
    return (v - v.min()) / (v.max() - v.min())


def fbm(seed, sizes=(160, 60, 22, 8, 3), weights=(0.38, 0.27, 0.17, 0.11, 0.07)):
    return sum(w * pnoise(s, seed + i) for i, (s, w) in enumerate(zip(sizes, weights)))


def dots(seed, count, r0, r1):
    """Soft round marks (0 … 1) at random places, radius r0 … r1 px, wrapped at the edges."""
    rng = np.random.default_rng(seed)
    out = np.zeros((N, N))
    yy, xx = np.mgrid[0:N, 0:N]
    for _ in range(count):
        cx, cy = rng.uniform(0, N, 2)
        r = rng.uniform(r0, r1)
        dx = np.abs(xx - cx)
        dy = np.abs(yy - cy)
        d = np.hypot(np.minimum(dx, N - dx), np.minimum(dy, N - dy))
        out = np.maximum(out, np.clip(1.0 - d / r, 0, 1))
    return out


def save(rgb, name, blur=0.35):
    img = Image.fromarray(np.clip(rgb * 255, 0, 255).astype(np.uint8))
    img.filter(ImageFilter.GaussianBlur(blur)).save(f"{OUT}/{name}.jpg", quality=88)


yy, xx = np.mgrid[0:N, 0:N]

# ---------------------------------------------------------------- deck (6 m: 1.17 cm a pixel)
mott = fbm(41, (220, 90, 35), (0.5, 0.32, 0.18))
fine = pnoise(2.5, 44)
pores = np.clip((np.random.default_rng(45).random((N, N)) - 0.985) * 70, 0, 1)
GREY = np.array([0.80, 0.80, 0.78])
v = 0.9 + 0.22 * (mott - 0.5) + 0.05 * (fine - 0.5) - 0.18 * pores
rgb = GREY[None, None, :] * v[:, :, None]
# Tyre scuffs: soft dark bands along y, wobbling, broken up.
wob = (pnoise(120, 46)[:, 0] - 0.5) * 30
for c, s in ((0.22, 47), (0.3, 48), (0.68, 49), (0.76, 50)):
    d = np.abs(xx - (c * N + wob[yy])) % N
    d = np.minimum(d, N - d)
    rgb *= (1 - 0.07 * np.clip(1 - d / 11, 0, 1) * np.clip(pnoise(40, s) * 1.6 - 0.3, 0, 1))[:, :, None]
# Oil drips: a few small dark blots, browner at their edge.
oil = dots(51, 7, 6, 16) * np.clip(pnoise(6, 52) * 1.4, 0, 1)
rgb = rgb * (1 - 0.3 * oil[:, :, None]) + np.array([-0.02, -0.02, -0.04]) * oil[:, :, None]
save(rgb, "deck")

# ---------------------------------------------------------------- castconcrete (2.4 m: 4.7 mm a pixel)
mott = fbm(61, (200, 80, 30, 10), (0.42, 0.3, 0.18, 0.1))
streak = stretched(3, 60, 62)
GREY = np.array([0.86, 0.86, 0.84])
v = 0.92 + 0.12 * (mott - 0.5) - 0.06 * np.clip((streak - 0.55) * 3, 0, 1)
# Each plywood panel (2.4 m × 1.2 m: the tile's width, half its height) a shade of its own.
panel = (yy // (N // 2))
v *= np.array([1.0, 0.965])[panel]
# Panel seams: a dark hairline with a pale lip under it (the forms' joints).
sy = np.minimum(yy % (N // 2), (N // 2) - yy % (N // 2))
sx = np.minimum(xx % N, N - xx % N)
seam = np.clip(1.5 - np.minimum(sy, sx), 0, 1)
lip = np.clip(1.5 - np.abs(yy % (N // 2) - 2), 0, 1) * (sx > 2)
v = v * (1 - 0.28 * seam) + 0.04 * lip
# Form-tie holes: plugged, darker discs on a 0.6 m grid, 0.3 m in from the seams.
ties = np.zeros((N, N))
step = N // 4
for i in range(4):
    for j in range(2):
        cx, cy = step / 2 + i * step, (N // 4) + j * (N // 2)
        d = np.hypot(xx - cx, yy - cy)
        ties = np.maximum(ties, np.clip(1.0 - (d - 4.0) / 1.5, 0, 1))
v *= 1 - 0.25 * ties
# Bug holes: tiny air voids.
bugs = np.clip((np.random.default_rng(63).random((N, N)) - 0.993) * 140, 0, 1)
v *= 1 - 0.35 * bugs
save(GREY[None, None, :] * v[:, :, None], "castconcrete")

# ---------------------------------------------------------------- polished (3.6 m: 4 × 4 tiles)
T = N // 4
tile = (yy // T) * 4 + (xx // T)
rng = np.random.default_rng(71)
shade = rng.uniform(0.975, 1.02, 16)[tile]
angle = rng.uniform(0, np.pi, 16)[tile]
# Veins: a ridged noise read along each tile's own direction (soft, grey-warm).
u = xx * np.cos(angle) + yy * np.sin(angle)
w = -xx * np.sin(angle) + yy * np.cos(angle)
warp = (pnoise(60, 72) - 0.5) * 70
band = np.sin((u + warp) / 26.0 + rng.uniform(0, 6, 16)[tile]) * 0.5 + 0.5
vein = np.clip((np.abs(band - 0.5) < 0.03) * 1.0 * (pnoise(30, 73) > 0.45), 0, 1)
vein = np.array(Image.fromarray((vein * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))) / 255
cloud = fbm(74, (120, 45, 15), (0.5, 0.3, 0.2))
MARBLE = np.array([0.95, 0.94, 0.91])
v = shade * (0.97 + 0.05 * (cloud - 0.5)) - 0.1 * vein
rgb = MARBLE[None, None, :] * v[:, :, None] + np.array([0.0, -0.004, -0.012]) * vein[:, :, None]
# Grout: a fine line, a little darker and warmer.
gx = np.minimum(xx % T, T - xx % T)
gy = np.minimum(yy % T, T - yy % T)
grout = np.clip(1.6 - np.minimum(gx, gy), 0, 1)
rgb = rgb * (1 - 0.16 * grout[:, :, None]) + np.array([0.0, -0.005, -0.012]) * grout[:, :, None]
save(rgb, "polished", blur=0.3)
print("ok")
