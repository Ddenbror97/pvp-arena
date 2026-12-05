#!/usr/bin/env python3
"""The Central Hospital quarter's streets and building plots (owner, 2026-12-05: "Battle Royale –
Central Hospital & Skyline Residences Expansion"; "the expended nighberhoods should be fun to play
around not generic and flat").

The quarter (src/lib/fps/br/hospital-quarter.json, POI-relative) rings the campus (owner,
2026-12-05: the hospital in the middle, the new buildings on all four sides): a ring road round it
with 29 buildings outside it, the medical row on Hospital Avenue (north), flats and houses up the
hill on Hill Road (east), a high street facing the emergency department on Market Street (south)
and the services, clinics and staff housing on Clinic Street (west). This step gives them their
ground:

  1. Seven streets added to the road network (meta.roads): the ring's four sides, meeting at its
     corners, and three links onto roads that are already there: Ambulance Road from the road
     south of the campus (273's end), Clinic Lane from the junction south-west (275's end) and
     Depot Road from the road north-east (176/189's junction).
  2. Each street's profile: the ground along it eased onto a 30 m mean and held to MAX_GRADE,
     its ends on the road it meets; the carriageway and the pavements (SIDEWALK m) level across
     at that height, blended into the ground over BLEND m.
  3. Each building's plot: its footprint and MARGIN m round it level at its street's height
     where it fronts a street (the door on the pavement), else at its ground's median, blended
     out over BLEND m; the three plazas (Market Square, the ambulance bay, the car park) likewise.
  4. Land cover: the streets painted road, the car park and the ambulance bay road (asphalt),
     the pavements, the plots and Market Square urban (paving).

world.v6 → world.v7, height.v7 → height.v8, landcover.v5 → landcover.v6.

    python3 -I art/br/hospital_quarter.py
"""
import json
import math
import shutil
import struct
import sys
import zlib
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from polish_roads import read_h, repaint, strip_mask, write_h  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
BR = ROOT / "public/fps/br"
# Superseded world files are kept out of the deploy, in art/br/world-base (cleanup 2026-11-23):
# only the live height, land cover and meta (src/lib/fps/br/world.ts WORLD_ASSETS) are published.
BASE = ROOT / "art/br/world-base"
OLD_M, NEW_M = "world.v6.json", "world.v7.json"
OLD_H, NEW_H = "height.v7.hf", "height.v8.hf"
OLD_C, NEW_C = "landcover.v5.lc", "landcover.v6.lc"
QUARTER = ROOT / "src/lib/fps/br/hospital-quarter.json"
FOOT = ROOT / "art/br/towns/blender"
HALF = 5000.0
WATER, URBAN, ROAD = 0, 6, 7

STEP = 2.0
MEAN = 15  # samples: the 30 m mean
MAX_GRADE = 0.08
SIDEWALK = 2.5
BLEND = 10.0
MARGIN = 3.0
# A plot fronts a street when the street passes within this of its centre.
FRONTS = 30.0
# Plazas paved road (asphalt) rather than urban paving.
ASPHALT = {"Ambulance bay", "Hospital car park"}


def first(path_name):
    """A world file's source: art/br/world-base once this step has moved it there."""
    live = BR / path_name
    return live if live.exists() else BASE / path_name


def bilinear(H, spacing):
    n = H.shape[0]

    def at(x, z):
        gx, gz = (np.asarray(x) + HALF) / spacing, (np.asarray(z) + HALF) / spacing
        i = np.clip(np.floor(gx).astype(int), 0, n - 2)
        j = np.clip(np.floor(gz).astype(int), 0, n - 2)
        fx, fz = gx - i, gz - j
        return (
            H[j, i] * (1 - fx) * (1 - fz)
            + H[j, i + 1] * fx * (1 - fz)
            + H[j + 1, i] * (1 - fx) * fz
            + H[j + 1, i + 1] * fx * fz
        )

    return at


def sample(points):
    pts = np.array(points, float)
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(pts, axis=0).T))])
    t = np.linspace(0, s[-1], max(2, int(math.ceil(s[-1] / STEP)) + 1))
    return t, np.interp(t, s, pts[:, 0]), np.interp(t, s, pts[:, 1])


def profile(t, y, start=None, end=None):
    """The ground along a street eased onto its mean and held to MAX_GRADE; a pinned end keeps
    the height of the road it meets."""
    p = y.copy()
    for _ in range(2):
        p = np.convolve(np.pad(p, (MEAN // 2, MEAN // 2), mode="edge"), np.ones(MEAN) / MEAN, mode="valid")
    # Eased onto the pinned ends over a mean's length.
    for pin, idx in ((start, 0), (end, len(p) - 1)):
        if pin is None:
            continue
        k = np.clip(np.abs(t - t[idx]) / (STEP * MEAN * 2), 0, 1)
        k = k * k * (3 - 2 * k)
        p = pin * (1 - k) + p * k
    ds = np.diff(t)
    for _ in range(50):
        before = p.copy()
        for i in range(1, len(p)):
            if end is not None and i == len(p) - 1:
                continue
            p[i] = np.clip(p[i], p[i - 1] - MAX_GRADE * ds[i - 1], p[i - 1] + MAX_GRADE * ds[i - 1])
        for i in range(len(p) - 2, -1, -1):
            if start is not None and i == 0:
                continue
            p[i] = np.clip(p[i], p[i + 1] - MAX_GRADE * ds[i], p[i + 1] + MAX_GRADE * ds[i])
        if np.abs(p - before).max() < 1e-4:
            break
    return p


def footprint(design, turn):
    meta = json.loads((FOOT / f"{design}.json").read_text())
    w, d = meta["foot"]
    return (d, w) if turn % 2 else (w, d)


def main():
    src_m, src_h, src_c = first(OLD_M), first(OLD_H), first(OLD_C)
    meta = json.loads(src_m.read_text())
    q = json.loads(QUARTER.read_text())
    poi = next(p for p in meta["pois"] if p["id"] == q["poi"])
    cx, cz, pad = poi["x"], poi["z"], poi["padHeight"]
    old_roads = [dict(r, points=list(r["points"])) for r in meta["roads"]]
    names = {r["name"] for r in q["roads"]}
    # Re-runnable: drop the quarter's streets if a previous run left them.
    meta["roads"] = [r for r in meta["roads"] if r.get("name") not in names]
    old_roads = [r for r in old_roads if r.get("name") not in names]

    H, spacing, offset = read_h(src_h)
    src = H.copy()
    at = bilinear(src, spacing)
    n = H.shape[0]

    # The streets' profiles, in the JSON's order: each end meets an older road (its ground), a
    # street profiled before it (that street's height there), the campus pad, or nothing.
    world = lambda p: (cx + p[0], cz + p[1])  # noqa: E731
    profiles = []  # (name, width, x, z, y)

    def height_on_streets(x, z, tol=3.0):
        for _, _, sx, sz, sy in profiles:
            d = np.hypot(sx - x, sz - z)
            if d.min() <= tol:
                return float(sy[d.argmin()])
        return None

    def on_old_road(x, z, tol=3.0):
        for r in old_roads:
            pts = np.array(r["points"], float)
            if np.hypot(pts[:, 0] - x, pts[:, 1] - z).min() <= tol:
                return True
        return False

    def on_pad(x, z):
        return math.hypot(x - cx, z - cz) < poi["padRadius"] * 0.6

    added = []
    for r in q["roads"]:
        pts = [world(p) for p in r["points"]]
        t, x, z = sample(pts)
        y = at(x, z)
        pins = []
        for ex, ez in (pts[0], pts[-1]):
            h = height_on_streets(ex, ez)
            if h is None and on_old_road(ex, ez):
                h = float(at(ex, ez))
            if h is None and on_pad(ex, ez):
                h = pad
            pins.append(h)
        p = profile(t, y, *pins)
        grade = np.abs(np.diff(p)) / np.diff(t)
        print(
            f"{r['name']}: {t[-1]:.0f} m, ground {y.min():.1f}..{y.max():.1f}, street {p.min():.1f}..{p.max():.1f}, "
            f"steepest {grade.max() * 100:.1f}%, ends {['free' if v is None else round(v, 2) for v in pins]}, "
            f"cut/fill up to {np.abs(p - y).max():.2f} m"
        )
        profiles.append((r["name"], r["width"], x, z, p))
        # (No "name": every road in the world file has the same two keys, so the hot loops over
        # them stay monomorphic; a named road made br-roads-clear twice as slow.)
        road = {"width": r["width"], "points": [[round(a, 1), round(b, 1)] for a, b in pts]}
        added.append(road)
    meta["roads"] += added

    # Features: (kind, target height, distance field function) gathered per node as the nearest
    # flat area. best: distance outside the nearest feature's flat part; goal: its height.
    best = np.full(H.shape, np.inf)
    goal = np.zeros_like(H)
    reach = BLEND + 4
    coords = np.arange(n) * spacing - HALF

    def window(x0, z0, x1, z1):
        i0, i1 = int(np.searchsorted(coords, x0 - reach)), int(np.searchsorted(coords, x1 + reach)) + 1
        j0, j1 = int(np.searchsorted(coords, z0 - reach)), int(np.searchsorted(coords, z1 + reach)) + 1
        X, Z = np.meshgrid(coords[i0:i1], coords[j0:j1])
        return (slice(j0, j1), slice(i0, i1)), X, Z

    def offer(win, d, h):
        b = best[win]
        closer = d < b
        b[closer] = d[closer]
        goal[win][closer] = h[closer] if np.ndim(h) else h

    # The streets: the carriageway and pavements level across at the profile's height.
    for name, width, x, z, p in profiles:
        half = width / 2 + SIDEWALK
        for k in range(len(x)):
            win, X, Z = window(x[k], z[k], x[k], z[k])
            r = np.hypot(X - x[k], Z - z[k])
            d = r - half
            # (Inside the strip every sample is at distance 0: the nearest sample's height wins by
            # a hair, not the first one's, which on an 8 % street left it stepped 0.4 m.)
            offer(win, np.maximum(d, 0) + 1e-4 * r, np.full(X.shape, p[k]))

    def street_height(x, z):
        """The nearest street's height and distance from (x, z)."""
        bestd, besth = np.inf, None
        for _, _, sx, sz, sy in profiles:
            d = np.hypot(sx - x, sz - z)
            k = d.argmin()
            if d[k] < bestd:
                bestd, besth = d[k], float(sy[k])
        return besth, bestd

    def level_rect(x0, z0, x1, z1, h):
        win, X, Z = window(x0, z0, x1, z1)
        d = np.hypot(np.maximum(np.maximum(x0 - X, X - x1), 0), np.maximum(np.maximum(z0 - Z, Z - z1), 0))
        offer(win, d, np.full(X.shape, h))

    plots = []
    rects = []
    for lot in q["lots"]:
        w, d = footprint(lot["design"], lot["turn"])
        x, z = world((lot["x"], lot["z"]))
        rects.append((x - w / 2, z - d / 2, x + w / 2, z + d / 2))
    for n, lot in enumerate(q["lots"]):
        w, d = footprint(lot["design"], lot["turn"])
        x, z = world((lot["x"], lot["z"]))
        # MARGIN round it, or half the way to the nearest neighbour where the ring's infill stands
        # closer (two plots at their own streets' heights must not overlap).
        a = rects[n]
        near = min((math.hypot(max(b[0] - a[2], a[0] - b[2], 0), max(b[1] - a[3], a[1] - b[3], 0))
                    for m, b in enumerate(rects) if m != n), default=2 * MARGIN)
        mg = max(1.8, min(MARGIN, near / 2 - 0.05))
        x0, x1, z0, z1 = x - w / 2 - mg, x + w / 2 + mg, z - d / 2 - mg, z + d / 2 + mg
        hs, ds = street_height(x, z)
        X, Z = np.meshgrid(np.linspace(x0, x1, 12), np.linspace(z0, z1, 12))
        ground = at(X, Z)
        if ds <= FRONTS:
            h, why = hs, "street"
        elif on_pad(x, z) and abs(float(np.median(ground)) - pad) < 1.0:
            h, why = pad, "pad"
        else:
            h, why = float(np.median(ground)), "ground"
        level_rect(x0, z0, x1, z1, h)
        plots.append((x0, z0, x1, z1))
        print(
            f"  {lot['design']:24s} {w:5.1f} x {d:5.1f} at {h:6.2f} ({why}); ground {ground.min():.1f}..{ground.max():.1f}"
        )
    plazas = []
    for pl in q["plazas"]:
        a0, b0, a1, b1 = pl["rect"]
        (x0, z0), (x1, z1) = world((a0, b0)), world((a1, b1))
        mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
        hs, ds = street_height(mx, mz)
        if on_pad(mx, mz):
            h = pad
        elif ds <= 40:
            h = hs
        else:
            h = float(at(mx, mz))
        level_rect(x0, z0, x1, z1, h)
        plazas.append((pl["name"], x0, z0, x1, z1))
        print(f"  plaza {pl['name']:22s} at {h:.2f}")

    w = np.clip((BLEND - best) / BLEND, 0, 1)
    w = w * w * (3 - 2 * w)
    H = src * (1 - w) + goal * w
    shift = H - src
    j, i = np.unravel_index(np.argmax(np.abs(shift)), shift.shape)
    print(
        f"ground: {(np.abs(shift) > 0.01).sum()} posts moved, {(np.abs(shift) > 1).sum()} over 1 m, "
        f"largest {shift[j, i]:+.2f} m at ({coords[i] - cx:.0f}, {coords[j] - cz:.0f}) in the POI's frame"
    )

    raw = src_c.read_bytes()
    assert raw[:4] == b"PIC1"
    cw, ch = struct.unpack("<HH", raw[4:8])
    C = np.frombuffer(zlib.decompress(raw[8:]), np.uint8).reshape(ch, cw).copy()
    C, gone, painted = repaint(C, old_roads, meta["roads"])
    cell = 2 * HALF / cw
    walks = strip_mask(added, cw, cell, 1.0 + SIDEWALK) & ~strip_mask(added, cw, cell, 1.0)
    centres = (np.arange(cw) + 0.5) * cell - HALF
    CX, CZ = np.meshgrid(centres, centres)
    paving = walks.copy()
    asphalt = np.zeros_like(walks)
    for x0, z0, x1, z1 in plots:
        paving |= (CX >= x0) & (CX <= x1) & (CZ >= z0) & (CZ <= z1)
    for name, x0, z0, x1, z1 in plazas:
        m = (CX >= x0) & (CX <= x1) & (CZ >= z0) & (CZ <= z1)
        (asphalt if name in ASPHALT else paving)[:] |= m
    keep = (C != WATER) & (C != ROAD)
    C[paving & keep] = URBAN
    C[asphalt & (C != WATER)] = ROAD
    print(
        f"land cover: {painted} road cells painted, {gone} given back, {(paving & keep).sum()} paved (pavements, plots, square), "
        f"{asphalt.sum()} asphalt (bay, car park)"
    )

    BASE.mkdir(exist_ok=True)
    write_h(BR / NEW_H, H, spacing, offset)
    (BR / NEW_C).write_bytes(raw[:8] + zlib.compress(C.tobytes(), 9))
    meta["version"] = 7
    (BR / NEW_M).write_text(json.dumps(meta, separators=(",", ":")))
    for name in (OLD_M, OLD_H, OLD_C):
        if (BR / name).exists():
            shutil.move(BR / name, BASE / name)


if __name__ == "__main__":
    main()
