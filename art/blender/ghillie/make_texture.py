"""Paint the Woodland Ghillie atlas (base colour + normal) in the layout of darlak97's suit.

usage: python3 make_texture.py <out-dir> [size=1024] [seed=7]
Writes ghillie-basecolor-<size>.png and ghillie-normal-<size>.png.

Palette (owner's spec): forest #35472B, moss #56663B, olive #6C7548, dried foliage #92855D,
earth #514636, deep shadow #292F22. Woodland blobs from thresholded fractal noise, burlap
fibre streaks along the strips (v direction), a darker netting over the face hexagon, and the
lower patch (under-layers) in a drier mix. All values are muted: no neon, no gloss.
"""
import sys

import numpy as np
from PIL import Image

out = sys.argv[1]
N = int(sys.argv[2]) if len(sys.argv) > 2 else 1024
rng = np.random.default_rng(int(sys.argv[3]) if len(sys.argv) > 3 else 7)

hexc = lambda h: np.array([int(h[i : i + 2], 16) for i in (1, 3, 5)], float) / 255
FOREST, MOSS, OLIVE, DRIED, EARTH, SHADOW = map(
    hexc, ["#35472B", "#56663B", "#6C7548", "#92855D", "#514636", "#292F22"]
)


def noise(scale, octaves=4, aniso=(1.0, 1.0)):
    """Tileable value noise, fractal, in [0, 1]."""
    acc = np.zeros((N, N))
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        cells = max(2, int(scale * 2**o))
        gy, gx = max(2, int(cells * aniso[0])), max(2, int(cells * aniso[1]))
        g = rng.random((gy, gx))
        y = np.linspace(0, gy, N, endpoint=False)
        x = np.linspace(0, gx, N, endpoint=False)
        y0, x0 = np.floor(y).astype(int), np.floor(x).astype(int)
        fy, fx = y - y0, x - x0
        fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
        y1, x1 = (y0 + 1) % gy, (x0 + 1) % gx
        a = g[y0][:, x0] * (1 - fx) + g[y0][:, x1] * fx
        b = g[y1][:, x0] * (1 - fx) + g[y1][:, x1] * fx
        acc += amp * (a * (1 - fy)[:, None] + b * fy[:, None])
        tot += amp
        amp *= 0.5
    return acc / tot


# --- woodland blobs ----------------------------------------------------------------------
col = np.broadcast_to(OLIVE, (N, N, 3)).copy()
layers = [(MOSS, 9.0, 0.50), (FOREST, 10.0, 0.53), (EARTH, 12.0, 0.60), (SHADOW, 14.0, 0.64)]
for c, sc, th in layers:
    n = noise(sc, 5)
    m = np.clip((n - th) / 0.025, 0, 1)[..., None]  # soft-edged blobs
    col = col * (1 - m) + c * m

# --- burlap fibre: streaks running along v (down the strips), fine weave across -----------
fibre = noise(40, 3, aniso=(0.12, 3.0))  # long in y, narrow in x
weave = noise(160, 2)
value = 0.97 + 0.30 * (fibre - 0.5) + 0.10 * (weave - 0.5)
col *= value[..., None]
# a little dried-grass fleck through everything
fleck = np.clip((noise(90, 2) - 0.80) / 0.04, 0, 1)[..., None]
col = col * (1 - 0.45 * fleck) + DRIED * 0.45 * fleck
# depth: darker hollows between the strips (mid-frequency, so no two strips read alike)
col *= (0.86 + 0.26 * noise(22, 3))[..., None]

# --- regions of the source layout (fractions of the atlas, v down) -----------------------
yy, xx = np.mgrid[0:N, 0:N] / N
# face hexagon (top-left): dark netting over shadow
face = ((xx < 0.17) & (yy > 0.03) & (yy < 0.28)).astype(float)
net = ((np.sin(xx * N * 0.9) > 0.55) | (np.sin(yy * N * 0.9) > 0.55)).astype(float)
face_col = SHADOW * 0.85 * (1 - 0.35 * net[..., None]) + EARTH * 0.25 * net[..., None]
col = col * (1 - face[..., None]) + face_col * face[..., None]
# lower patch (under-layers): drier, lighter mix
low = np.clip((yy - 0.70) / 0.02, 0, 1) * ((xx > 0.17) & (xx < 0.84))
dry = DRIED * 0.75 + OLIVE * 0.25
col = col * (1 - 0.55 * low[..., None]) + (dry * value[..., None]) * 0.55 * low[..., None]

# --- team swatches for the armbands (an unused strip above the face hexagon) ---------------
# u 0.01-0.06 Police steel blue, u 0.08-0.13 Terrorist orange; v 0.004-0.026 from the top.
# Blue against orange: the pair colour-blind players tell apart best. Woven tape: the fibre
# value still runs through it, so it is cloth, not paint.
SWATCH = {"police": ((0.01, 0.06), hexc("#4A80B8")), "terrorist": ((0.08, 0.13), hexc("#C2702E"))}
for (u0, u1), c in SWATCH.values():
    m = ((xx >= u0) & (xx < u1) & (yy >= 0.004) & (yy < 0.026))[..., None]
    col = np.where(m, c * (0.9 + 0.2 * (value[..., None] - 0.97)), col)
col = np.clip(col, 0, 1)
Image.fromarray((col ** (1 / 1.0) * 255).astype(np.uint8)).save(f"{out}/ghillie-basecolor-{N}.png")

# --- normal map from the fibre height --------------------------------------------------
h = 0.6 * fibre + 0.25 * weave + 0.15 * noise(12, 3)
gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * N * 0.004
gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * N * 0.004
nz = np.ones_like(h)
nrm = np.stack([-gx, gy, nz], -1)
nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True)
Image.fromarray(((nrm * 0.5 + 0.5) * 255).astype(np.uint8)).save(f"{out}/ghillie-normal-{N}.png")
print("wrote", out, N)
