"""Weapon skins (2026-12-01): bake the second set of skins (owner's references, 2026-12-01).

Presets (patterns evaluated in model space per texel, as for the AK and the M4):
  iridescent  AWP "Prism Venom", Desert Eagle "Holo Fade": polished chrome whose colour is a
              thin-film sheen worked out in the shader from the view angle and a baked swirl
              (mask G); the Desert Eagle's grip panels carry a glowing swirl (mask B).
  marble      SPAS-12 "Cosmic Marble": blue/violet swirled marble with veins and stars,
              self-lit like the M4's galaxy (mask G), depth stars on the higher tiers (mask R).
  crystal     MP5 "Crystal Chrome": liquid chrome with bands of faceted blue/violet crystal
              (Voronoi cells in 3D); each crystal glows in its own shade (mask R amount, mask
              G the cell's shade, slowly shimmering in the shader).

Outputs as the other bakers: <out>-color.webp, <out>-nrm.webp, <out>-mask.webp.

usage: python3 bake_generic.py <preset> <dump.json> <uv2.npz> <size> <out prefix>
"""
import sys

import numpy as np

import gunmesh
from skinlib import MM, Side, edge_curvature, fbm, hash_noise, ramp, smoothstep, stars, write


def cell_hash(ci, k):
    h = (ci[:, 0].astype(np.int64) * 73856093) ^ (ci[:, 1].astype(np.int64) * 19349663) ^ \
        (ci[:, 2].astype(np.int64) * 83492791)
    h = (h * (k * 2654435761 + 1)) & 0xFFFFFFFF
    return ((h >> 7) & 0xFFFF) / 65535.0


def voronoi(P, cell):
    """Nearest and second-nearest jittered feature point over the 27 neighbouring cells.
    Returns (d1, d2, id of the nearest cell (N,3), vector to the nearest point)."""
    base = np.floor(P / cell)
    d1 = np.full(len(P), np.inf)
    d2 = np.full(len(P), np.inf)
    best = np.zeros_like(base)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                ci = base + [dx, dy, dz]
                feat = (ci + 0.15 + 0.7 * np.stack([cell_hash(ci, 1), cell_hash(ci, 2), cell_hash(ci, 3)], -1)) * cell
                d = np.linalg.norm(P - feat, axis=1)
                closer = d < d1
                d2 = np.where(closer, d1, np.minimum(d2, d))
                best[closer] = ci[closer]
                d1 = np.where(closer, d, d1)
    return d1, d2, best


def iridescent(P, N, pname, texel, opts):
    """Glossy chrome; mask G is a smooth colour flow along the gun bent by large, gentle swirls
    (reference: long clean gradients, not blotches). The shader adds a little view-angle shift."""
    n = len(P)
    zmin, zmax = P[:, 2].min(), P[:, 2].max()
    along = (P[:, 2] - zmin) / max(zmax - zmin, 1e-6)
    warp = np.stack([fbm(P, 0.3, 2, s) for s in (5, 9, 13)], -1) - 0.5
    swirl = fbm(P + warp * 0.15, 0.25, 2, 21) - 0.5
    phase = np.clip(along * 0.75 + swirl * 0.5 + 0.12, 0, 1)
    base = np.zeros((n, 3)) + 0.6
    rough = 0.08 + 0.05 * hash_noise(P, 0.03, 4)
    metal = np.ones(n)
    height = np.zeros(n)
    strength = np.ones(n)
    glow = np.zeros(n)
    grip = np.isin(pname, opts.get("grip", ())) & (P[:, 1] < opts.get("grip_below", 9.0)) & (
        P[:, 2] > opts.get("grip_behind", -9.0)
    )
    if grip.any():
        # engraved flowing swirls on the grip panels (relief), their grooves glowing softly
        g = fbm(P[grip] + warp[grip] * 0.05, 0.05, 3, 33)
        lines = 1 - np.abs(np.sin(g * 14))
        groove = smoothstep(0.82, 0.97, lines)
        height[grip] = -groove * 0.25 * MM
        glow[grip] = groove * 0.35
    return base, rough, metal, height, strength, phase, glow


MARBLE = [
    (0.00, (0.010, 0.012, 0.070)),
    (0.30, (0.030, 0.050, 0.300)),
    (0.50, (0.080, 0.140, 0.750)),
    (0.68, (0.330, 0.200, 0.900)),
    (0.82, (0.750, 0.400, 0.950)),
    (1.00, (0.980, 0.880, 1.000)),
]


def marble(P, N, pname, texel, opts):
    """Galaxy marble whose swirls stream along the gun (reference: long flowing streaks)."""
    n = len(P)
    S = P * [1.0, 1.0, 0.3]                       # stretched along the barrel
    warp = np.stack([fbm(S, 0.05, 4, s) for s in (41, 43, 47)], -1) - 0.5
    Q = S + warp * 0.06
    swirl = fbm(Q, 0.045, 5, 51)
    veins = 1 - np.abs(np.sin(Q[:, 1] * 60 + swirl * 14))
    veins = smoothstep(0.9, 0.995, veins)
    clouds = smoothstep(0.32, 0.72, swirl)
    t = 0.24 + clouds * 0.42 + veins * 0.28
    base = ramp(t, MARBLE)
    s = stars(P, texel, cell=0.0028, density=0.08)
    base = base + s[:, None] * 0.9
    glow = np.clip(t * 1.15 - 0.2, 0, 1)
    glow = np.maximum(glow, s)
    rough = np.full(n, 0.15)
    metal = np.full(n, 0.05)
    return base, rough, metal, np.zeros(n), np.ones(n), glow, np.zeros(n)


GEMS = [
    (0.00, (0.10, 0.20, 1.00)),
    (0.35, (0.45, 0.25, 1.00)),
    (0.65, (0.15, 0.75, 1.00)),
    (1.00, (0.70, 0.30, 1.00)),
]


def crystal(P, N, pname, texel, opts):
    n = len(P)
    # liquid chrome tinted all over (owner, 2026-12-01: "all weapons should have color on the
    # entire weapon"): cobalt to lilac, with soft darker smudges
    smudge = fbm(P, 0.05, 4, 61)
    tint = smoothstep(0.3, 0.7, fbm(P, 0.12, 2, 63))
    cobalt, lilac = np.array([0.3, 0.45, 1.0]), np.array([0.62, 0.42, 1.0])
    base = cobalt * (1 - tint[:, None]) + lilac * tint[:, None]
    base *= (0.7 + 0.35 * smoothstep(0.3, 0.7, smudge))[:, None]
    rough = 0.06 + 0.1 * (1 - smoothstep(0.3, 0.7, smudge))
    metal = np.ones(n)
    height = np.zeros(n)
    # crystal bands winding round the gun (a slanted plane wave, warped a little)
    d = np.array([0.0, 0.55, 1.0])
    d /= np.linalg.norm(d)
    u = P @ d + (fbm(P, 0.08, 2, 65) - 0.5) * 0.05 + P[:, 0] * 0.6
    period = opts.get("band_period", 0.26)
    f = np.abs(np.mod(u / period, 1.0) - 0.5) * period            # distance to band centre (m)
    half = opts.get("band_half", 0.03)
    band = 1 - smoothstep(half - texel, half + texel, f)
    d1, d2, cid = voronoi(P, 0.009)
    edge = smoothstep(0.0005, 0.0014, d2 - d1)                     # 0 on the grout lines
    shade = cell_hash(cid, 7)
    bright = 0.55 + 0.45 * cell_hash(cid, 9)
    # each crystal a facet: a tilted plane in height
    g = np.stack([cell_hash(cid, 11), cell_hash(cid, 12), cell_hash(cid, 13)], -1) - 0.5
    facet = np.sum((P - (cid + 0.5) * 0.009) * g, 1)
    inb = band > 0
    base[inb] = base[inb] * (1 - band[inb, None]) + (np.array([0.02, 0.02, 0.06]) * band[inb, None])
    rough[inb] = rough[inb] * (1 - band[inb]) + 0.08 * band[inb]
    metal[inb] = metal[inb] * (1 - band[inb]) + 0.2 * band[inb]
    height = height + band * (facet * 0.08 - (1 - edge) * 0.25 * MM)
    glow = band * edge * bright
    # a thin bright rim where the crystal band meets the chrome
    rim = smoothstep(half - 2 * texel - 0.0015, half - texel, f) * (f < half + texel)
    base = base + (rim * 0.15)[:, None]
    return base, rough, metal, height, glow, shade, np.zeros(n)


PRESETS = {"iridescent": iridescent, "marble": marble, "crystal": crystal}
OPTIONS = {
    "awp": {},
    # (engraved grip swirls tried and dropped: they read as cracks; the grip is clean chrome)
    "deagle": {},
    "spas12": {},
    "mp5": {},
}


def main():
    preset, gun, dump, uvpath, size, out = sys.argv[1:7]
    size = int(size)
    parts = gunmesh.load(dump)
    z = np.load(uvpath, allow_pickle=False)
    names = [str(x) for x in z["names"]]
    keep = [p for p in parts if p.name in names]
    for p in keep:
        p.uv2 = z[f"p{names.index(p.name)}"]
    Side(keep)
    g = gunmesh.gbuffer(keep, "uv2", size)
    idx = np.nonzero(g["part"] >= 0)
    P = g["pos"][idx].astype(np.float64)
    N = g["nor"][idx].astype(np.float64)
    texel = g["texel"][idx].astype(np.float64)
    pname = np.array([p.name for p in keep])[g["part"][idx]]
    base, rough, metal, height, r, gch, b = PRESETS[preset](P, N, pname, texel, OPTIONS.get(gun, {}))
    # dark rims on bevels keep the shapes readable on bright finishes
    curv = edge_curvature(g, size)[idx]
    edge = smoothstep(300, 700, curv) * 0.35
    base = base * (1 - edge[:, None] * 0.5)
    write(out, size, g, idx, base, rough, metal, height, r, gch, b, texel)


if __name__ == "__main__":
    main()
