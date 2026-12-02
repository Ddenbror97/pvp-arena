"""Weapon skins (2026-12-01): bake "M4 | Galaxy Rift" into the repacked skin atlas.

An original nebula (domain-warped 3D noise), evaluated in the gun's model space per texel,
so it flows continuously over seams and never repeats. Galaxy panels sit on the
handguard, the receiver sides, the stock and the magazine (with a spiral galaxy on the
magazine); everything else is black anodised metal with violet/cyan accent lines.
The game adds the moving, parallaxed star layers on top in the shader (mask R).

Outputs (WebP):
  <out>-color.webp  base colour (sRGB) - the nebula, baked stars
  <out>-nrm.webp    R,G tangent normal, B roughness, A metalness
  <out>-mask.webp   R = galaxy panel (depth stars show here), G = self-lit nebula/stars,
                    B = accent lines (violet -> cyan)

usage: python3 -I bake_m4a1.py <dump.json> <uv2.npz> <size> <out prefix>
"""
import sys

import numpy as np

import gunmesh
from skinlib import MM, Side, edge_curvature, fbm, hash_noise, nebula_field, ramp, seg_dist, smoothstep, spiral, stars, write

# ---------------------------------------------------------------- design (m4-side.png pixels)
HANDGUARD_PX = (566, 818)
RECEIVER_PX = (852, 1160)
RECEIVER_Y_PX = (112, 290)
GRIP_CUT_PX = (1072, 258)       # texels behind x and below y belong to the pistol grip
STOCK_PX = (1182, 1444)
BARREL_AXIS_Y = 0.0067

# Accent outlines on the galaxy were removed at the owner's request (2026-12-01): the nebula
# runs uninterrupted over the whole gun. Accent (mask B) stays only on the violet tips and
# the suppressor rings.
ACCENTS = []
# The skin takes the M4's built-in suppressor off (owner's call, 2026-12-01). It only comes back
# when a battle royale player fits the Silencer attachment, so it keeps a matching look.
HIDDEN = ("Silencer__low001_Silencer001_0001", "Silencer__low001_Silencer001_0001_1")
SUPPRESSOR_RINGS_PX = (100, 118, 236, 262)
SPIRAL_PX = (895, 372)          # magazine spiral galaxy centre
ACCENT_HALF = 1.1 * MM


NEBULA = [
    (0.00, (0.004, 0.004, 0.014)),
    (0.30, (0.012, 0.016, 0.070)),
    (0.48, (0.080, 0.025, 0.220)),
    (0.62, (0.300, 0.050, 0.420)),
    (0.76, (0.560, 0.120, 0.560)),
    (0.88, (0.250, 0.450, 0.900)),
    (1.00, (0.800, 0.900, 1.000)),
]


BLUE = [
    (0.00, (0.003, 0.004, 0.016)),
    (0.30, (0.008, 0.020, 0.090)),
    (0.48, (0.030, 0.070, 0.300)),
    (0.62, (0.060, 0.200, 0.600)),
    (0.76, (0.200, 0.450, 0.850)),
    (0.88, (0.550, 0.300, 0.850)),
    (1.00, (0.850, 0.950, 1.000)),
]


def main():
    dump, uvpath, size, out = sys.argv[1:5]
    size = int(size)
    parts = gunmesh.load(dump)
    z = np.load(uvpath)
    for i, p in enumerate(parts):
        p.uv2 = z[f"p{i}"]
    side = Side(parts)
    g = gunmesh.gbuffer(parts, "uv2", size)
    idx = np.nonzero(g["part"] >= 0)
    P = g["pos"][idx].astype(np.float64)
    N = g["nor"][idx].astype(np.float64)
    texel = g["texel"][idx].astype(np.float64)
    pname = np.array([p.name for p in parts])[g["part"][idx]]
    n = len(P)

    def is_(*nm):
        return np.isin(pname, nm)

    def zx(px):
        return side.zy([(px, 0)])[0, 0]

    def yx(py):
        return side.zy([(0, py)])[0, 1]

    outward = N[:, 0] * np.sign(P[:, 0] + 1e-9) > 0.45
    recv = is_("ReceiverGeometry")
    zz, yy = P[:, 2], P[:, 1]

    # ---- galaxy panel regions
    radial = np.hypot(P[:, 0], yy - BARREL_AXIS_Y)
    hg = recv & (zz > zx(HANDGUARD_PX[0])) & (zz < zx(HANDGUARD_PX[1])) & (radial > 0.02)
    grip = (zz > zx(GRIP_CUT_PX[0])) & (yy < yx(GRIP_CUT_PX[1]))
    body = recv & outward & (zz > zx(RECEIVER_PX[0])) & (zz < zx(RECEIVER_PX[1])) \
        & (yy < yx(RECEIVER_Y_PX[0])) & (yy > yx(RECEIVER_Y_PX[1])) & ~grip
    stock = recv & outward & (zz > zx(STOCK_PX[0])) & (zz < zx(STOCK_PX[1]))
    mag = is_("MagazineGeometry")
    # the whole gun is galaxy (owner's call, 2026-12-01); the regions above only steer details
    panel = (~is_(*HIDDEN)).astype(float)
    del hg, body, stock

    # ---- nebula: domain-warped fbm in model space
    t, glow, _ = nebula_field(P)
    neb = ramp(t, NEBULA)
    # large-scale hue drift: some clouds lean blue/cyan, others magenta
    hue = smoothstep(0.38, 0.62, fbm(P, 0.16, 2, 131))
    neb = neb * (1 - hue[:, None]) + ramp(t, BLUE) * hue[:, None]

    # spiral galaxy on the magazine sides
    sp, r = spiral(zz, yy, side.zy([SPIRAL_PX])[0], P=P)
    sp = np.where(mag & (r < 0.08), sp, 0)
    spc = ramp(np.clip(sp, 0, 1.2) / 1.2, [(0, (0, 0, 0)), (0.25, (0.25, 0.06, 0.55)), (0.55, (0.75, 0.25, 0.75)),
                                           (0.8, (0.85, 0.75, 1.0)), (1, (1, 0.95, 0.9))])
    neb = neb + spc * 0.9
    glow = np.maximum(glow, np.clip(sp, 0, 1))

    star = stars(P, texel)
    neb = neb + star[:, None] * np.array([0.9, 0.9, 1.0])
    glow = np.maximum(glow, star)

    # ---- base materials
    base = np.zeros((n, 3)) + 0.028
    rough = np.full(n, 0.48)
    metal = np.full(n, 0.55)
    height = np.zeros(n)
    an = hash_noise(P, 0.0015, 5)
    base *= (0.9 + 0.2 * an[:, None])

    # galaxy panels: glossy clear-coated paint over the nebula
    pm = panel > 0
    base[pm] = neb[pm]
    rough[pm] = 0.2
    metal[pm] = 0.05

    # polished edges on the black metal
    curv = edge_curvature(g, size)[idx]
    edge = smoothstep(250, 600, curv) * 0.6
    base = base * (1 - edge[:, None]) + np.array([0.22, 0.16, 0.34]) * edge[:, None]
    rough = rough * (1 - edge) + 0.2 * edge
    metal = np.maximum(metal, edge)

    # suppressor (only seen with the BR Silencer attachment): dark violet gunmetal, violet end cap
    sup = is_(HIDDEN[0])
    base[sup] = np.array([0.035, 0.03, 0.05]) * (0.9 + 0.2 * an[sup, None])
    rough[sup] = 0.4
    metal[sup] = 0.8
    # end cap and charging handle tip: anodised violet accent
    vio = is_(HIDDEN[1], "ChargingHandleGeometry_2")
    base[vio] = [0.16, 0.04, 0.34]
    rough[vio] = 0.3
    metal[vio] = 0.9

    # ---- accent lines (violet -> cyan, static colour gradient in the shader)
    accent = np.zeros(n)

    def add_line(dist, sel, half=ACCENT_HALF):
        core = 1 - smoothstep(half - texel[sel] * 0.7, half + texel[sel] * 0.7, dist)
        halo = 0.45 * np.exp(-np.maximum(dist - half, 0) / 0.9e-3) * (dist < half + 2.2 * MM)
        accent[sel] = np.maximum(accent[sel], np.maximum(core, halo))
        gr = 1 - smoothstep(half + 1.0 * MM - texel[sel], half + 1.0 * MM + texel[sel], dist)
        height[sel] -= gr * 0.25 * MM

    zy = P[:, [2, 1]]
    for pn, pts, closed in ACCENTS:
        sel = is_(*pn) & (outward | is_("CarryHandleGeometry"))
        d, _ = seg_dist(zy[sel], side.zy(pts), closed)
        add_line(d, sel)
    for px in SUPPRESSOR_RINGS_PX:
        add_line(np.abs(P[sup, 2] - zx(px)) * 1.2, sup)
    accent[vio] = np.maximum(accent[vio], 0.35 + 0.4 * smoothstep(0.3, 0.8, hash_noise(P[vio], 0.004, 8)))

    lines = accent > 0.5
    base[lines] = [0.6, 0.55, 0.7]
    rough[lines] = 0.35
    metal[lines] = 0.0

    # mask: R panel (soft), G self-lit nebula + stars, B accent; flow phase unused here
    write(out, size, g, idx, base, rough, metal, height, panel, glow * panel, accent, texel)


if __name__ == "__main__":
    main()
