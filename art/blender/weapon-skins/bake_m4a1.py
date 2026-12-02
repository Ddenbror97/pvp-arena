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
from skinlib import MM, Side, edge_curvature, hash_noise, seg_dist, smoothstep, write

# ---------------------------------------------------------------- design (m4-side.png pixels)
HANDGUARD_PX = (566, 818)
RECEIVER_PX = (852, 1160)
RECEIVER_Y_PX = (112, 290)
GRIP_CUT_PX = (1072, 258)       # texels behind x and below y belong to the pistol grip
STOCK_PX = (1182, 1444)
BARREL_AXIS_Y = 0.0067

ACCENTS = [
    # handguard: lines along the top and bottom of the galaxy band
    (("ReceiverGeometry",), [(570, 126), (814, 126)], False),
    (("ReceiverGeometry",), [(570, 194), (814, 194)], False),
    # upper receiver: frame around the panel, stepping down to the magazine well
    (("ReceiverGeometry",), [(858, 120), (1156, 120), (1156, 205), (1060, 205), (1040, 230),
                             (970, 230), (955, 284), (858, 284)], True),
    # stock: top line and the angled lower edge
    (("ReceiverGeometry",), [(1188, 152), (1438, 150)], False),
    (("ReceiverGeometry",), [(1245, 245), (1350, 262), (1420, 320)], False),
    # carry handle: one line along the top
    (("CarryHandleGeometry",), [(896, 62), (1118, 62)], False),
    # magazine: edge line down the front
    (("MagazineGeometry",), [(872, 282), (860, 350), (846, 430)], False),
]
SUPPRESSOR_RINGS_PX = (100, 118, 236, 262)
SPIRAL_PX = (895, 372)          # magazine spiral galaxy centre
ACCENT_HALF = 1.1 * MM


def fbm(P, scale, octaves, seed):
    out = 0.0
    amp = 0.5
    tot = 0.0
    for o in range(octaves):
        out = out + amp * hash_noise(P, scale / (2.03 ** o), seed + o * 7)
        tot += amp
        amp *= 0.5
    return out / tot


def ramp(t, stops):
    t = np.clip(t, 0, 1)
    xs = np.array([s[0] for s in stops])
    cs = np.array([s[1] for s in stops])
    return np.stack([np.interp(t, xs, cs[:, c]) for c in range(3)], -1)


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
    panel = (hg | body | stock | mag).astype(float)

    # ---- nebula: domain-warped fbm in model space
    warp = np.stack([fbm(P, 0.05, 3, s) for s in (11, 23, 37)], -1) - 0.5
    Q = P + warp * 0.05
    dens = fbm(Q, 0.07, 5, 3)
    dens = smoothstep(0.36, 0.74, dens)
    lanes = smoothstep(0.42, 0.62, fbm(Q * [1, 1, 0.6], 0.025, 4, 51))      # dark dust lanes
    hot = smoothstep(0.62, 0.85, fbm(Q, 0.03, 4, 77)) * dens               # bright cores
    t = dens * (0.55 + 0.45 * lanes) * 0.86 + hot * 0.25
    neb = ramp(t, NEBULA)
    # large-scale hue drift: some clouds lean blue/cyan, others magenta
    hue = smoothstep(0.38, 0.62, fbm(P, 0.16, 2, 131))
    blue = ramp(t, BLUE)
    neb = neb * (1 - hue[:, None]) + blue * hue[:, None]
    glow = np.clip(t * 1.2 - 0.25, 0, 1)

    # spiral galaxy on the magazine sides
    c = side.zy([SPIRAL_PX])[0]
    dz, dy = zz - c[0], yy - c[1]
    th = np.deg2rad(32)
    a, b = np.cos(th) * dz - np.sin(th) * dy, (np.sin(th) * dz + np.cos(th) * dy) * 1.55
    r = np.hypot(a, b)
    ang = np.arctan2(b, a)
    arms = (0.5 + 0.5 * np.cos(2 * (ang - np.log(np.maximum(r, 1e-4) / 0.004) * 2.4))) ** 3
    sp = arms * np.exp(-r / 0.04) * (0.6 + 0.6 * fbm(P, 0.01, 3, 91)) + np.exp(-(r / 0.009) ** 2) * 1.4
    sp = np.where(mag & (r < 0.08), sp, 0)
    spc = ramp(np.clip(sp, 0, 1.2) / 1.2, [(0, (0, 0, 0)), (0.25, (0.25, 0.06, 0.55)), (0.55, (0.75, 0.25, 0.75)),
                                           (0.8, (0.85, 0.75, 1.0)), (1, (1, 0.95, 0.9))])
    neb = neb + spc * 0.9
    glow = np.maximum(glow, np.clip(sp, 0, 1))

    # baked stars: one jittered point per 2.6 mm cell, ~18 % of cells lit
    cell = 0.0026
    ci = np.floor(P / cell)
    hsh = (ci[:, 0].astype(np.int64) * 73856093) ^ (ci[:, 1].astype(np.int64) * 19349663) ^ \
          (ci[:, 2].astype(np.int64) * 83492791)
    rnd = lambda k: (((hsh * (k * 2654435761 + 1)) >> 7) & 0xFFFF) / 65535.0  # noqa: E731
    centre = (ci + 0.3 + 0.4 * np.stack([rnd(1), rnd(2), rnd(3)], -1)) * cell
    lit = rnd(4) < 0.07
    mag_s = rnd(5) ** 6
    rad = (0.35 + 0.75 * mag_s) * MM
    dstar = np.linalg.norm(P - centre, axis=1)
    star = np.where(lit, np.clip(1 - smoothstep(rad * 0.3, rad + texel * 0.5, dstar), 0, 1) * (0.4 + 0.6 * mag_s), 0)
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
    edge = smoothstep(250, 600, curv) * (~pm)
    base = base * (1 - edge[:, None]) + np.array([0.30, 0.28, 0.36]) * edge[:, None]
    rough = rough * (1 - edge) + 0.22 * edge
    metal = np.maximum(metal, edge)

    # suppressor: dark violet-tinted gunmetal, end cap and charging handle tip anodised violet
    sup = is_("Silencer__low001_Silencer001_0001")
    base[sup] = np.array([0.035, 0.03, 0.05]) * (0.9 + 0.2 * an[sup, None])
    rough[sup] = 0.4
    metal[sup] = 0.8
    vio = is_("Silencer__low001_Silencer001_0001_1", "ChargingHandleGeometry_2")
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
        sel = sup
        add_line(np.abs(P[sel, 2] - zx(px)) * 1.2, sel)
    accent[vio] = np.maximum(accent[vio], 0.35 + 0.4 * smoothstep(0.3, 0.8, hash_noise(P[vio], 0.004, 8)))

    lines = accent > 0.5
    base[lines] = [0.6, 0.55, 0.7]
    rough[lines] = 0.35
    metal[lines] = 0.0

    # mask: R panel (soft), G self-lit nebula + stars, B accent; flow phase unused here
    write(out, size, g, idx, base, rough, metal, height, panel, glow * panel, accent, texel)


if __name__ == "__main__":
    main()
