"""Weapon skins (2026-12-01): bake the second set of skins (owner's references, 2026-12-01).

Presets (patterns evaluated in model space per texel, as for the AK and the M4):
  cosmos      AWP "Crimson Cosmos"; scarlet: Desert Eagle "Scarlet Nebula" (see each preset).
  iridescent  (first AWP / Desert Eagle drafts, kept as a look): polished chrome whose colour is a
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
    """Polished anodised chrome. Mask G picks the colour from the skin's palette (the shader
    adds a little view-angle shift and a slow drift): parts in opts["solid"] take one colour
    (opts["solid_phase"]); the rest get liquid oil-slick swirls that run through the palette
    and back (a smooth triangle, never wrapping, so filtering leaves no seams)."""
    n = len(P)
    zmin, zmax = P[:, 2].min(), P[:, 2].max()
    along = (P[:, 2] - zmin) / max(zmax - zmin, 1e-6)
    S = P * [1.0, 1.0, 0.6]
    w1 = np.stack([fbm(S, 0.09, 3, s) for s in (5, 9, 13)], -1) - 0.5
    w2 = np.stack([fbm(S + w1 * 0.1, 0.06, 3, s) for s in (15, 17, 19)], -1) - 0.5
    swirl = fbm(S + w2 * 0.12, opts.get("swirl_scale", 0.07), 3, 21)
    k = opts.get("swirl_bands", 9.0)
    wave = 0.5 + 0.5 * np.sin((swirl - 0.5) * k * 2 * np.pi + along * opts.get("along", 3.0))
    # (a power > 1 keeps most of the surface on the first colours, the rest as streaks)
    phase = opts.get("swirl_span", 0.75) * wave ** opts.get("swirl_bias", 1.0)
    phase = phase + opts.get("swirl_offset", 0.0)
    if opts.get("holo"):
        # holographic: each facet its own colour from its orientation, with a soft gradient
        # down the gun (reference: copper, pink, violet and cyan changing face to face)
        d = np.array([0.55, 0.75, -0.35])
        phase = 0.5 + 0.42 * np.sin((N @ d) * 3.2 + along * 2.4 + (swirl - 0.5) * 3.0)
    solid = np.isin(pname, opts.get("solid", ()))
    if "solid_below_z" in opts:
        solid |= np.isin(pname, opts.get("solid_front", ())) & (P[:, 2] < opts["solid_below_z"])
    phase[solid] = opts.get("solid_phase", 0.0) + 0.04 * np.abs(fbm(P[solid], 0.2, 2, 23) - 0.5)
    for name, ph in opts.get("part_phase", {}).items():
        phase[pname == name] = ph
    base = np.zeros((n, 3)) + 0.6
    rough = 0.08 + 0.05 * hash_noise(P, 0.03, 4)
    metal = np.ones(n)
    glow = np.zeros(n)
    grip = np.isin(pname, opts.get("grip", ())) & (P[:, 1] < opts.get("grip_below", 9.0)) & (
        P[:, 2] > opts.get("grip_behind", -9.0)
    )
    if grip.any():
        # the grip panels: a flowing pink/cyan grain that glows a little (reference)
        G = P[grip] * [1.0, 0.35, 1.0]
        wg = np.stack([fbm(G, 0.05, 3, s) for s in (71, 73, 75)], -1) - 0.5
        grain = fbm(G + wg * 0.06, 0.045, 3, 77)
        bands = 0.5 + 0.5 * np.sin((grain - 0.5) * 3 * 2 * np.pi)
        # deep magenta with violet and cyan streams through it
        phase[grip] = 0.22 + 0.3 * bands + 0.3 * bands ** 8
        glow[grip] = 0.08 + 0.22 * bands ** 2
        base[grip] = (0.25 + 0.3 * bands)[:, None]
    return base, rough, metal, np.zeros(n), np.ones(n), np.clip(phase, 0, 1), glow


# (Kept deep: the shader adds the colour again as glow, and ACES tone mapping washes bright,
# saturated colours toward white.)
MARBLE = [
    (0.00, (0.004, 0.006, 0.050)),
    (0.35, (0.012, 0.030, 0.220)),
    (0.60, (0.050, 0.070, 0.420)),
    (0.80, (0.160, 0.080, 0.450)),
    (1.00, (0.300, 0.150, 0.500)),
]


def marble(P, N, pname, texel, opts):
    """SPAS-12 "Cosmic Marble" after the owner's reference: luminous blue/violet ink marbling
    (three levels of domain warping give the flowing swirls), fine bright lilac filaments
    streaming through it, scattered stars. Bright and saturated: it glows (mask G)."""
    n = len(P)
    S = P * [1.0, 1.0, 0.55]
    w1 = np.stack([fbm(S, 0.07, 3, s) for s in (41, 43, 47)], -1) - 0.5
    w2 = np.stack([fbm(S + w1 * 0.12, 0.05, 3, s) for s in (53, 59, 61)], -1) - 0.5
    v = fbm(S + w2 * 0.14, 0.05, 4, 67)
    v = np.clip((v - 0.28) / 0.44, 0, 1)
    fil = 1 - np.abs(np.sin(v * 34 + w2[:, 0] * 6))
    fil = smoothstep(0.88, 0.995, fil) * smoothstep(0.25, 0.6, v)
    base = ramp(v, MARBLE)
    base = base * (1 - fil[:, None] * 0.7) + np.array([0.45, 0.22, 0.6]) * (fil[:, None] * 0.7)
    s = stars(P, texel, cell=0.006, density=0.12)
    base = base + s[:, None] * np.array([0.95, 0.9, 1.0])
    s = s * 0.5
    glow = np.clip(0.35 + 0.35 * v + fil * 0.3, 0, 1)
    glow = np.maximum(glow, s)
    rough = np.full(n, 0.12)
    metal = np.full(n, 0.05)
    return base, rough, metal, np.zeros(n), np.ones(n), glow, np.zeros(n)


def crystal(P, N, pname, texel, opts):
    """MP5 "Crystal Chrome" after the owner's reference: bright liquid chrome (silver with a
    blue-violet cast, darker smoky streaks flowing through it, a magenta-red glint on the
    bevels) wrapped by slanted ribbons of black-set crystal shards in deep blue, violet and
    cyan. Units are the model's (2 per metre)."""
    n = len(P)
    # liquid chrome
    S = P * [1.0, 1.0, 0.45]
    warp = np.stack([fbm(S, 0.08, 3, s) for s in (61, 62, 63)], -1) - 0.5
    flow = fbm(S + warp * 0.12, 0.05, 4, 64)
    flow2 = fbm(S + warp * 0.2, 0.03, 3, 67)
    # dark smoky streaks flowing through the chrome (two layers, as in the reference)
    smoke = np.maximum(
        smoothstep(0.2, 0.02, np.abs(flow - 0.5)) * 0.9, smoothstep(0.1, 0.0, np.abs(flow2 - 0.5)) * 0.7
    )
    cast = smoothstep(0.3, 0.7, fbm(P, 0.2, 2, 65))
    warmth = smoothstep(0.55, 0.8, fbm(P, 0.16, 2, 68))
    silver = np.array([0.86, 0.87, 0.95]) * (1 - cast[:, None]) + np.array([0.62, 0.66, 1.0]) * cast[:, None]
    silver = silver * (1 - warmth[:, None] * 0.6) + np.array([0.8, 0.42, 0.58]) * (warmth[:, None] * 0.6)
    base = silver * (1 - smoke[:, None]) + np.array([0.06, 0.06, 0.12]) * smoke[:, None]
    rough = 0.05 + 0.3 * smoke
    metal = np.ones(n)
    height = np.zeros(n)
    # slanted ribbons (z + 0.8 y = const), wavy, wrapping round the gun
    u = P[:, 2] + 0.8 * P[:, 1] + (fbm(P, 0.15, 2, 66) - 0.5) * 0.08
    period = opts.get("band_period", 0.34)
    half = opts.get("band_half", 0.036)
    f = np.abs(np.mod(u / period + 0.3, 1.0) - 0.5) * period / np.hypot(1, 0.8)
    band = 1 - smoothstep(half - texel, half + texel, f)
    if opts.get("full"):
        # owner, 2026-12-01: "the MP5 should have full color not stripes": crystal everywhere
        band = np.ones(n)
    # shards: 3D Voronoi cells, black grout between them, each its own colour and facet
    d1, d2, cid = voronoi(P, 0.017)
    grout = smoothstep(0.0008, 0.002, d2 - d1)                         # 0 on the grout
    shade = cell_hash(cid, 7)
    # mostly dark shards, a few catching the light (the reference is deep, not pastel)
    bright = 0.15 + 0.85 * cell_hash(cid, 9) ** 1.6
    g = np.stack([cell_hash(cid, 11), cell_hash(cid, 12), cell_hash(cid, 13)], -1) - 0.5
    facet = np.sum((P - (cid + 0.5) * 0.017) * g, 1)
    # a light streak across each shard (its facet catching a highlight)
    bright = bright * (0.7 + 0.6 * smoothstep(-0.004, 0.006, facet))
    inb = band > 0
    k = band[inb, None]
    base[inb] = base[inb] * (1 - k) + np.array([0.012, 0.012, 0.03]) * k
    rough[inb] = rough[inb] * (1 - band[inb]) + 0.3 * band[inb]
    metal[inb] = metal[inb] * (1 - band[inb])
    height = height + band * (facet * 0.06 - (1 - grout) * 0.4 * MM)
    glow = band * grout * bright
    # bevels catch a magenta-red glint (the reference's warm rim)
    return base, rough, metal, height, glow, shade, np.zeros(n)


def cosmos(P, N, pname, texel, opts):
    """AWP "Crimson Cosmos" after the owner's reference: the stock is deep space, a pink-crimson
    nebula glowing at the front of the handguard and fading back into navy, densely sprinkled
    with white, gold and amber stars; the scope tube is a blue starfield.
    (2026-12-03, owner: "the entire awp should be painted with the skin there is some black
    areas like the pipe": the barrel, action, magazine, bolt and the scope's rings and turrets,
    matte black in the first bake, are space too. The nebula runs on down the barrel, easing
    from pink to violet toward the muzzle; the scope's rings and turrets are navy space.)"""
    n = len(P)
    stock = np.isin(pname, ("StockGeometry_1", "StockGeometry_2"))
    scope = np.isin(pname, ("ScopeGeometry_1", "ScopeGeometry_2"))
    # the scope's tube (not its rings and turrets): close to the tube's axis
    axis_y = 0.077
    r = np.hypot(P[:, 0], P[:, 1] - axis_y)
    # (not the turrets on top and the side, which stay black like the rings)
    tube = scope & (r < 0.05) & (P[:, 1] > 0.035) & (P[:, 1] < 0.12) & (np.abs(P[:, 0]) < 0.048)
    trigger = pname == "TriggerGeometry"
    # every part is space (the scope's glass is not skinned at all: build_skins.py SKIP)
    space = np.ones(n, bool)
    if opts.get("all"):
        # a battle royale attachment (bake_attachment.py): all of it is space, pink nebula
        # (opts["pink"]) or the scope tube's blue starfield
        space = np.ones(n, bool)
        tube = space if not opts.get("pink") else np.zeros(n, bool)
    base = np.zeros((n, 3)) + 0.018
    rough = np.full(n, 0.45)
    metal = np.full(n, 0.3)
    glow = np.zeros(n)
    depth = np.zeros(n)
    # nebula: domain-warped clouds, crimson-pink at the front of the stock fading to navy
    w = np.stack([fbm(P, 0.06, 3, s) for s in (81, 83, 85)], -1) - 0.5
    cloud = smoothstep(0.35, 0.75, fbm(P + w * 0.08, 0.05, 5, 87))
    wisp = smoothstep(0.55, 0.8, fbm(P + w * 0.12, 0.02, 4, 89))
    front = smoothstep(-0.45, -0.95, P[:, 2])                      # 1 at the handguard's tip
    # down the barrel the pink eases toward violet-navy, so the muzzle is not a flat pink pipe
    front = front * (1 - 0.45 * smoothstep(-1.0, -1.6, P[:, 2]))
    if opts.get("pink"):
        front = np.full(n, opts["pink"])
    pinkness = np.clip(front * (0.35 + 0.8 * cloud), 0, 1)
    navy = np.array([0.006, 0.010, 0.050]) + np.array([0.02, 0.03, 0.10]) * cloud[:, None]
    pink = np.array([0.10, 0.012, 0.05]) + np.array([0.30, 0.08, 0.17]) * (0.4 * cloud + 0.6 * wisp)[:, None]
    col = navy * (1 - pinkness[:, None]) + pink * pinkness[:, None]
    # the scope tube: a cooler, bluer sky
    col[tube] = (np.array([0.004, 0.012, 0.05]) + np.array([0.012, 0.04, 0.13]) * cloud[tube, None])
    # stars: two sizes, white with some gold and amber ones
    s_small = stars(P, texel, cell=0.007, density=0.85, size=2.2)
    s_mid = stars(P - 0.21, texel, cell=0.015, density=0.5, size=4.0)
    s_big = stars(P + 0.37, texel, cell=0.03, density=0.3, size=7.0)
    hue = hash_noise(P, 0.004, 91)
    tint = np.where((hue > 0.62)[:, None], np.array([1.0, 0.78, 0.45]), np.array([0.95, 0.95, 1.0]))
    tint = np.where((hue > 0.82)[:, None], np.array([1.0, 0.55, 0.3]), tint)
    st = np.clip(s_small * 0.9 + s_mid + s_big * 1.2, 0, 1.2)
    col = col * (1 - np.clip(st, 0, 1)[:, None]) + st[:, None] * tint
    base[space] = col[space]
    rough[space] = 0.25
    metal[space] = 0.05
    glow[space] = np.clip(0.2 + 0.25 * pinkness + 0.15 * cloud, 0, 1)[space]
    glow = np.where(space, np.maximum(glow, np.clip(st, 0, 1)), glow)
    glow[tube] = np.maximum(0.1, np.clip(st[tube], 0, 1))
    depth[space] = 1.0                                            # parallax stars (high tiers)
    # the trigger in pink (as in the reference)
    base[trigger] = [0.55, 0.16, 0.36]
    glow[trigger] = 0.35
    return base, rough, metal, np.zeros(n), depth, glow, np.zeros(n)


def scarlet(P, N, pname, texel, opts):
    """Desert Eagle "Scarlet Nebula" after the owner's reference: the whole pistol is near-black
    space with a violet haze, crimson-red and magenta nebula clouds billowing through it and a
    dense dust of small white stars (finer and denser than the AWP's, no gold)."""
    n = len(P)
    w1 = np.stack([fbm(P, 0.04, 3, s) for s in (101, 103, 107)], -1) - 0.5
    w2 = np.stack([fbm(P + w1 * 0.05, 0.03, 3, s) for s in (109, 113, 127)], -1) - 0.5
    Q = P + w2 * 0.05
    cloud = smoothstep(0.5, 0.82, fbm(Q, 0.035, 5, 131))
    core = smoothstep(0.62, 0.85, fbm(Q, 0.02, 4, 137)) * cloud
    haze = smoothstep(0.3, 0.7, fbm(P, 0.06, 3, 139))
    mag = smoothstep(0.5, 0.75, fbm(P, 0.05, 2, 149))            # mostly crimson, some magenta
    space = np.array([0.006, 0.003, 0.014]) + np.array([0.03, 0.006, 0.045]) * haze[:, None]
    red = np.array([0.32, 0.01, 0.05]) * (1 - mag[:, None]) + np.array([0.26, 0.015, 0.2]) * mag[:, None]
    hot = np.array([0.75, 0.12, 0.3])
    col = space * (1 - cloud[:, None]) + red * cloud[:, None]
    col = col * (1 - core[:, None]) + hot * core[:, None]
    s_dust = stars(P, texel, cell=0.004, density=0.9, size=1.4)
    s_small = stars(P - 0.13, texel, cell=0.008, density=0.5, size=1.7)
    s_big = stars(P + 0.29, texel, cell=0.02, density=0.15, size=3.0)
    st = np.clip(s_dust * 0.7 + s_small + s_big * 1.2, 0, 1.2)
    col = col * (1 - np.clip(st, 0, 1)[:, None]) + st[:, None] * np.array([0.95, 0.93, 1.0])
    glow = np.clip(0.12 + 0.3 * cloud + 0.3 * core, 0, 1)
    glow = np.maximum(glow, np.clip(st, 0, 1))
    rough = np.full(n, 0.28)
    metal = np.full(n, 0.1)
    return col, rough, metal, np.zeros(n), np.ones(n), glow, np.zeros(n)


# Hunting Rifle "Astral Gilt" (owner's reference, 2026-12-02): purple galaxy with constellations
# under ornate gold ribbons that wind round the barrel and the stock, the gold cracked with
# glowing violet veins.
ASTRAL = [
    (0.00, (0.020, 0.004, 0.070)),
    (0.30, (0.080, 0.012, 0.200)),
    (0.55, (0.220, 0.040, 0.420)),
    (0.75, (0.420, 0.110, 0.620)),
    (0.90, (0.620, 0.320, 0.800)),
    (1.00, (0.850, 0.700, 0.950)),
]
GOLD = np.array([0.95, 0.62, 0.16])


def constellations(P, cell, half):
    """Constellations drawn on the side view (z, y; the gun is thin, so both sides share them):
    one anchor star per 2D cell (some empty), lines to the anchors of neighbouring cells.
    Returns (line 0..1, anchor star 0..1)."""
    Q = P[:, [2, 1]]
    base = np.floor(Q / cell)
    line = np.zeros(len(P))
    star = np.zeros(len(P))

    def h(ci, k):
        return cell_hash(np.c_[ci, np.zeros(len(ci))], k)

    def anchor(ci):
        return (ci + 0.15 + 0.7 * np.stack([h(ci, 31), h(ci, 32)], -1)) * cell

    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            ci = base + [dx, dy]
            on = h(ci, 34) < 0.6
            a = anchor(ci)
            d = np.linalg.norm(Q - a, axis=1)
            star = np.maximum(star, np.where(on, 1 - smoothstep(half * 1.5, half * 3.5, d), 0))
            for k, step in ((35, (1, 0)), (36, (0, 1)), (37, (1, 1)), (38, (1, -1))):
                cj = ci + step
                link = on & (h(cj, 34) < 0.6) & (h(ci, k) < 0.38)
                b = anchor(cj)
                ab = b - a
                t = np.clip(np.sum((Q - a) * ab, 1) / np.maximum(np.sum(ab * ab, 1), 1e-12), 0, 1)
                dist = np.linalg.norm(Q - (a + ab * t[:, None]), axis=1)
                line = np.maximum(line, np.where(link, 1 - smoothstep(half * 0.35, half, dist), 0))
    return line, star


def astral(P, N, pname, texel, opts):
    n = len(P)
    # ---- galaxy: violet / magenta nebula, glowing, dusted with stars
    w1 = np.stack([fbm(P, 0.06, 3, s) for s in (151, 153, 157)], -1) - 0.5
    Q = P + w1 * 0.08
    cloud = smoothstep(0.32, 0.78, fbm(Q, 0.05, 5, 159))
    hot = smoothstep(0.6, 0.85, fbm(Q, 0.025, 4, 163)) * cloud
    t = np.clip(0.18 + 0.6 * cloud + 0.35 * hot, 0, 1)
    col = ramp(t, ASTRAL)
    dust = stars(P, texel, cell=0.006, density=0.6, size=1.4)
    big = stars(P + 0.31, texel, cell=0.02, density=0.25, size=3.2)
    line, anchor = constellations(P, opts.get("cell", 0.09), 1.8 * MM)
    st = np.clip(dust * 0.8 + big + anchor, 0, 1.2)
    col = col * (1 - np.clip(st, 0, 1)[:, None]) + st[:, None] * np.array([1.0, 0.95, 1.0])
    col = col * (1 - line[:, None] * 0.85) + np.array([0.9, 0.85, 1.0]) * (line[:, None] * 0.85)
    glow = np.clip(0.22 + 0.3 * cloud + 0.3 * hot, 0, 1)
    glow = np.maximum(glow, np.maximum(np.clip(st, 0, 1), line * 0.9))
    # ---- gold: wavy ribbons winding round the gun (two families), the trim parts, the edges
    u1 = P[:, 2] * 1.0 + np.arctan2(P[:, 0], P[:, 1] - opts.get("axis_y", 0.0)) * 0.05 \
        + (fbm(P, 0.12, 3, 171) - 0.5) * 0.18
    u2 = P[:, 2] * 0.7 - P[:, 1] * 1.6 + (fbm(P, 0.1, 3, 173) - 0.5) * 0.16
    per1, per2 = opts.get("period", 0.28), 0.52
    w = opts.get("ribbon", 0.03) * (0.7 + 0.6 * fbm(P, 0.08, 2, 175))
    # the barrel is wound tighter (reference: mostly gold forward of the action)
    if "barrel_z" in opts:
        w = w * (1 + 1.8 * smoothstep(opts["barrel_z"], opts["barrel_z"] - 0.3, P[:, 2]))
    f1 = np.abs(np.mod(u1 / per1, 1.0) - 0.5) * per1
    f2 = np.abs(np.mod(u2 / per2 + 0.21, 1.0) - 0.5) * per2
    rib = np.maximum(1 - smoothstep(w - texel, w + texel, f1),
                     (1 - smoothstep(w * 0.7 - texel, w * 0.7 + texel, f2)) * (fbm(P, 0.15, 2, 177) > 0.45))
    gold = np.maximum(rib, np.isin(pname, opts.get("gold", ())).astype(float))
    # each ribbon raised and rounded: bright along its crown, dark brown at its edges
    prof = np.where(f1 < w, f1 / np.maximum(w, 1e-6), np.clip(f2 / np.maximum(w * 0.7, 1e-6), 0, 1))
    crown = np.where(rib > 0, 1.2 - 0.95 * prof ** 2 + 0.4 * np.exp(-((prof - 0.3) / 0.12) ** 2), 1.0)
    # cracked gold: violet veins between Voronoi cells
    d1, d2, cid = voronoi(P, 0.035)
    vein = (1 - smoothstep(0.0006, 0.0018, d2 - d1)) * (cell_hash(cid, 41) < 0.6)
    vein *= smoothstep(0.35, 0.6, fbm(P, 0.07, 2, 179))
    # Gold as polished metal under the paint's soft coat: the shine is baked (lighter facing up
    # and on the brushed streaks, darker below and in the recesses), with a warm highlight.
    patina = 0.7 + 0.5 * fbm(P * [1, 1, 0.2], 0.01, 3, 181)
    up = np.clip(0.5 + 0.5 * N[:, 1], 0, 1)
    shine = (0.7 + 0.35 * up) * crown
    gcol = GOLD * (patina * shine)[:, None] + np.array([0.35, 0.22, 0.06]) * (up ** 6)[:, None]
    gcol = gcol * (1 - vein[:, None]) + np.array([0.30, 0.04, 0.85]) * vein[:, None]
    g = gold[:, None]
    base = col * (1 - g) + gcol * g
    rough = 0.25 * (1 - gold) + (0.3 + 0.15 * (1 - patina)) * gold
    metal = 0.05 * (1 - gold)
    height = gold * 0.5 * MM - vein * gold * 0.4 * MM
    depth = 1 - gold                      # parallax stars only in the galaxy
    # mask B: the gold (the shader's polished gold); the veins in it glow violet (mask G)
    glow = glow * (1 - gold) + 0.45 * vein * gold
    accent = gold * (1 - vein)
    return base, rough, metal, height, depth, glow, accent


PRESETS = {"astral": astral, "iridescent": iridescent, "marble": marble, "crystal": crystal, "cosmos": cosmos, "scarlet": scarlet}
OPTIONS = {
    # pink chrome barrel, scope and bolt; oil-slick swirls over the stock and the action
    # (reference: magenta/violet metal, the stock swirling through teal, green and gold)
    "awp": {
        "solid": ("ScopeGeometry_1", "ScopeGeometry_2", "BoltGeometry", "BoltHandleGeometry", "TriggerGeometry"),
        "solid_front": ("ReceiverGeometry",),
        "solid_below_z": -0.9,
        "solid_phase": 0.0,
        "part_phase": {"MagazineGeometry": 0.42},
        "swirl_bands": 2.6,
        "swirl_bias": 2.2,
        "swirl_scale": 0.16,
        "along": 1.5,
    },
    # holographic chrome; the grip panels (the frame below the slide, behind the trigger
    # guard) carry a glowing pink/cyan grain
    "deagle": {"holo": True, "grip": ("FrameGeometry_1",), "grip_below": -0.05, "grip_behind": -0.27},
    "spas12": {},
    "mp5": {"full": True},
    # gold trim: bolt and handle, trigger, the butt plate and spacer, the scope's ends
    "hunting": {
        "gold": ("BoltGeometry_1", "BoltGeometry_2", "HandleGeometry", "TriggerBlade", "Stock_2", "Stock_3", "Stock_4"),
        "axis_y": 0.0,
        "barrel_z": -0.75,
    },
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
    if preset == "crystal":
        # the reference's magenta-red glint along the chrome's bevels
        # chrome-edged shards: the bevels stay polished blue-silver metal
        rim = np.clip(edge * 2.5, 0, 1)
        base = base * (1 - rim[:, None]) + np.array([0.62, 0.66, 1.0]) * rim[:, None]
        metal = np.maximum(metal, rim)
        rough = rough * (1 - rim) + 0.08 * rim
        r = r * (1 - rim)
    elif preset == "astral":
        # gold trim along every edge (the reference's gilded outlines)
        rim = np.clip(edge * 2.6, 0, 1)
        base = base * (1 - rim[:, None]) + GOLD * rim[:, None]
        gch = gch * (1 - rim)
        b = np.maximum(b, rim)
        r = r * (1 - rim)
        rough = rough * (1 - rim) + 0.28 * rim
    else:
        base = base * (1 - edge[:, None] * 0.5)
    write(out, size, g, idx, base, rough, metal, height, r, gch, b, texel)


if __name__ == "__main__":
    main()
