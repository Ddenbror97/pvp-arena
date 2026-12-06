#!/usr/bin/env python3
"""Banks where a lake's water stood in the air (owner, 2026-12-06, the Old Dam: "broken UX here
at the water. audit and fix").

A lake is drawn at its level where the land cover says water (its water texels blurred two
texels, read bilinearly and kept from 0.35: water.ts) and the ground is under the level. Where
the cover's water stops but the ground beyond is still under the level, the sheet stops in the
air at the cover's edge, a straight, stepped cut over the lower ground: along the Old Dam
reservoir's east bank (2–3 m over the grass beyond, the bank falling away east of the lake),
at both of the dam's ends (5–8 m) and where two ponds by the south coast ran on down the beach
into the sea (10–20 m; now cut at their mouths, water-cuts.ts COAST_CUTS, and banked there). The water could not be let out there (the valley east of the reservoir is 9 m under
its level for hundreds of metres), so the bank is built up instead: a ridge along every such
edge, its crest CREST m over the lake's level and CREST_W m either side of the edge, falling at
SLOPE to the ground as it was, on the land's side (a bank's SLOPE_STEEP under the water and into the sea). Ground is only
raised, never lowered. A lake is not drawn over the sea (water.ts): there the bank is the coast.

Measured with `HANG=1 FIXED=1 node scripts/br/map-audit/run.mjs shore-match`.

height.v8 → height.v9.

    python3 -I art/br/lake_banks.py
"""
import json
import shutil
import struct
import sys
import zlib
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from polish_roads import read_h, write_h  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
BR = ROOT / "public/fps/br"
BASE = ROOT / "art/br/world-base"
OLD_H, NEW_H = "height.v8.hf", "height.v9.hf"
META = "world.v7.json"
COVER = "landcover.v6.lc"
HALF = 5000.0
WATER = 0
# water-cuts.ts LAKE_MARGIN_M and LAKE_MARGIN_WIDE, and the mask's threshold.
MARGIN = 20.0
MARGIN_WIDE = {"lake-4": 45.0}
MASK_MIN = 0.35
# Still water, walled in stone (drop.ts STILL_WATER): its edges are its walls.
STILL = {"blackwater-moat", "ruins-cenote"}
# water-cuts.ts COAST_CUTS: two ponds closed at their mouths on the beach (px, pz, nx, nz).
COAST_CUTS = {"lake-13": [(966, 4758, 0, -1)], "lake-15": [(-584, 4760, 0, -1)]}
# Where the sheet's edge counts as standing in the air: the ground beyond it this far under.
HANG = 0.05
CREST = 0.4
CREST_W = 4.0
# The ridge's fall (rise per metre): gentle to the land, a bank's under the water and into the sea.
SLOPE = 0.3
SLOPE_STEEP = 1.0


def margin(w):
    return MARGIN_WIDE.get(w["id"], MARGIN)


def first(name):
    live = BR / name
    return live if live.exists() else BASE / name


def dam_cuts(meta, coast=True):
    """water-cuts.ts damCuts, as (px, pz, nx, nz) half-planes per lake id (with the coast's)."""
    out = {}
    for b in meta.get("bridges", []):
        if not b.get("solid"):
            continue
        ax, az = b["a"]
        bx, bz = b["b"]
        l = float(np.hypot(bx - ax, bz - az))
        sx, sz = -(bz - az) / l, (bx - ax) / l
        down = b.get("down", -1)

        def across(w):
            x0, z0, x1, z1 = w["bounds"]
            ds = [(x - ax) * sx + (z - az) * sz for x in (x0 - margin(w), x1 + margin(w)) for z in (z0 - margin(w), z1 + margin(w))]
            along = [((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l for x in (x0 - margin(w), x1 + margin(w)) for z in (z0 - margin(w), z1 + margin(w))]
            return min(ds) < 0 < max(ds) and max(along) > 0 and min(along) < l

        lakes = [w for w in meta["waterBodies"] if across(w)]
        if not lakes:
            continue
        top = max(w["level"] for w in lakes)
        for w in lakes:
            x0, z0, x1, z1 = w["bounds"]
            mid = ((x0 + x1) / 2 - ax) * sx + ((z0 + z1) / 2 - az) * sz
            if len(lakes) == 1:
                keep = float(np.sign(mid)) or -down
            else:
                keep = -down if w["level"] == top else down
            out.setdefault(w["id"], []).append((ax, az, sx * keep, sz * keep))
    for lake_id, planes in (COAST_CUTS.items() if coast else ()):
        out.setdefault(lake_id, []).extend(planes)
    return out


def blurred_water(C):
    """terrain.ts landCoverWeights' water plane: a separable box blur of radius 2, as bytes."""
    p = (C == WATER).astype(np.float64)

    def box(a, axis):
        n = a.shape[axis]
        c = np.cumsum(np.pad(a, [(3, 2) if k == axis else (0, 0) for k in range(2)]), axis=axis)
        idx = np.arange(n)
        hi = np.take(c, idx + 5, axis=axis)
        lo = np.take(c, idx, axis=axis)
        cnt = np.minimum(idx + 2, n - 1) - np.maximum(idx - 2, 0) + 1
        shape = [1, 1]
        shape[axis] = n
        return (hi - lo) / cnt.reshape(shape)

    p = box(box(p, 1), 0)
    return np.rint(p * 255) / 255


def label(m):
    """4-connected components of a boolean grid (1, 2, …; 0 outside)."""
    lab = np.zeros(m.shape, np.int32)
    h, w = m.shape
    k = 0
    for j0, i0 in zip(*np.nonzero(m)):
        if lab[j0, i0]:
            continue
        k += 1
        stack = [(j0, i0)]
        lab[j0, i0] = k
        while stack:
            j, i = stack.pop()
            for jj, ii in ((j - 1, i), (j + 1, i), (j, i - 1), (j, i + 1)):
                if 0 <= jj < h and 0 <= ii < w and m[jj, ii] and not lab[jj, ii]:
                    lab[jj, ii] = k
                    stack.append((jj, ii))
    return lab


def main():
    H, spacing, offset = read_h(first(OLD_H))
    n = H.shape[0]
    meta = json.loads(first(META).read_text())
    raw = first(COVER).read_bytes()
    cw, ch = struct.unpack("<HH", raw[4:8])
    C = np.frombuffer(zlib.decompress(raw[8:]), np.uint8).reshape(ch, cw)
    Wt = blurred_water(C)
    cuts = dam_cuts(meta)
    dams = dam_cuts(meta, coast=False)
    coords = np.arange(n) * spacing - HALF
    src = H.copy()

    def mask_at(X, Z):
        u = (X + HALF) / (2 * HALF) * cw - 0.5
        v = (Z + HALF) / (2 * HALF) * ch - 0.5
        i, j = np.floor(u).astype(int), np.floor(v).astype(int)
        fu, fv = u - i, v - j

        def at(a, b):
            return Wt[np.clip(b, 0, ch - 1), np.clip(a, 0, cw - 1)]

        return (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv

    total = 0
    for w in meta["waterBodies"]:
        if w["id"] in STILL:
            continue
        lv = w["level"]
        x0, z0, x1, z1 = w["bounds"]
        pad = margin(w) + CREST_W + 40
        i0, i1 = np.searchsorted(coords, x0 - pad), np.searchsorted(coords, x1 + pad)
        j0, j1 = np.searchsorted(coords, z0 - pad), np.searchsorted(coords, z1 + pad)
        X, Z = np.meshgrid(coords[i0:i1], coords[j0:j1])
        G = src[j0:j1, i0:i1]
        kept = np.ones_like(G, bool)
        for px, pz, nx, nz in cuts.get(w["id"], []):
            kept &= (X - px) * nx + (Z - pz) * nz >= 0
        # (A dam's line is the dam's wall; a coast cut's is a bank to build.)
        by_dam = np.ones_like(G, bool)
        for px, pz, nx, nz in dams.get(w["id"], []):
            by_dam &= (X - px) * nx + (Z - pz) * nz >= 0
        m = margin(w)
        rect = (X >= x0 - m) & (X <= x1 + m) & (Z >= z0 - m) & (Z <= z1 + m)
        # The sea is the sea (ground under 0): a lake drawn over it is a lake standing over the sea.
        drawn = rect & kept & (mask_at(X, Z) >= MASK_MIN) & (G < lv) & (G >= 0)
        # Posts beside drawn water, not drawn themselves, under the level (the sheet's edge in
        # the air), on the lake's side of its dams.
        near = np.zeros_like(drawn)
        near[1:, :] |= drawn[:-1, :]
        near[:-1, :] |= drawn[1:, :]
        near[:, 1:] |= drawn[:, :-1]
        near[:, :-1] |= drawn[:, 1:]
        edge = near & ~drawn & by_dam & (G < lv - HANG)
        if not edge.any():
            continue
        ex, ez = X[edge], Z[edge]
        if "--edges" in sys.argv:
            for x, z, g in zip(ex, ez, G[edge]):
                print(f"   edge {w['id']} {x:8.1f} {z:8.1f} ground {g:6.2f}")
        # Distance from every post to the nearest edge post (within the ridge's reach).
        sea = G < 0
        reach = CREST_W + (CREST + lv - G.min()) / SLOPE
        dist = np.full(G.shape, np.inf)
        for k in range(0, len(ex), 256):
            dx = X[..., None] - ex[None, None, k : k + 256]
            dz = Z[..., None] - ez[None, None, k : k + 256]
            dist = np.minimum(dist, np.sqrt(dx * dx + dz * dz).min(axis=2))
        fall = np.where(drawn | sea, SLOPE_STEEP, SLOPE)
        ridge = lv + CREST - fall * np.maximum(0.0, dist - CREST_W)
        # (Not across a dam's line: the dam's wall is the edge there.)
        ridge = np.where(by_dam | (dist <= CREST_W), ridge, -np.inf)
        raise_ = np.maximum(0.0, ridge - G)
        raise_[dist > reach] = 0
        sub = H[j0:j1, i0:i1]
        sub[:] = np.maximum(sub, G + raise_)
        # By the coast, the bank's seaward face is still under the level and inside the lake's
        # outline (the cover's water runs on into the sea): water drawn there stood on the face,
        # over the beach. What of the lake lies past the bank, cut off from it and by the sea,
        # is filled to the crest (a sand bar out to where the lake's sheet ends).
        Hn = G + raise_
        wet = rect & kept & (mask_at(X, Z) >= MASK_MIN) & (Hn < lv) & (Hn >= 0)
        lab = label(wet)
        if lab.max() > 1:
            sizes = np.bincount(lab.ravel())
            sizes[0] = 0
            main = sizes.argmax()
            by_sea = np.zeros_like(wet)
            seaH = Hn < 0
            by_sea[1:, :] |= seaH[:-1, :]
            by_sea[:-1, :] |= seaH[1:, :]
            by_sea[:, 1:] |= seaH[:, :-1]
            by_sea[:, :-1] |= seaH[:, 1:]
            cut_off = np.isin(lab, np.unique(lab[by_sea & wet])) & (lab != main) & (lab > 0)
            if cut_off.any():
                raise_ = np.where(cut_off, np.maximum(raise_, lv + CREST - G), raise_)
                sub[:] = np.maximum(sub, G + raise_)
                print(f"   {w['id']}: {cut_off.sum()} posts of its water cut off by the coast's bank filled")
        moved = raise_ > 0.01
        total += moved.sum()
        print(
            f"{w['id']:16s} level {lv:6.2f}: {edge.sum():4d} edge posts, {moved.sum():5d} posts raised, "
            f"{raise_.max():5.2f} m at most, {(raise_ > 1).sum()} over 1 m"
        )
    print(f"{total} posts raised in all")
    if "--dry" in sys.argv:
        return
    write_h(BR / NEW_H, H, spacing, offset)
    BASE.mkdir(exist_ok=True)
    if (BR / OLD_H).exists():
        shutil.move(BR / OLD_H, BASE / OLD_H)


if __name__ == "__main__":
    main()
