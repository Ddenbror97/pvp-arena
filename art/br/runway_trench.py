#!/usr/bin/env python3
"""The trench across the Southern Military Base's runway filled (owner, 2026-12-04: "military land
strip not correct").

Road 1095 used to run from the base's south gate straight across the runway to the coast road.
runway_road.py took the road off the runway (world.v5) but left its ground: polish_roads.py had
eased the ground along the road, and where it crossed the runway that left a cut up to 1.5 m deep
and 30 to 40 m wide (along the runway, 944 to 980 m from its west end), with ridges either side,
through the runway's flat 21.81 m, its north shoulder and the slope south of it down to the
coast road, 265 m out. The runway's paved strip is laid on the max ground round it
(paved.ts), so the runway itself floated over the cut, and its south edge showed the trench.

This fills the old line: across the runway's width and from the apron's edge (48 m north of the
runway's centre line) to 265 m south of it, each post between T0 and T1 along the runway takes
the ground interpolated along the runway between the undisturbed lines at T0 and T1, faded out
over FADE m at the ends of the cut. Elsewhere nothing moves, and the land cover and world meta
stay as they are.

Reads height.v6.hf and world.v6.json; writes height.v7.hf.

    python3 -I art/br/runway_trench.py
"""
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from military_apron import read_h, smooth, write_h  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
BR = ROOT / "public/fps/br"
BASE = ROOT / "art/br/world-base"
SRC_H, OUT_H = BASE / "height.v6.hf", BR / "height.v7.hf"
META = BR / "world.v6.json"
HALF = 5000.0

# Along the runway from its west end (a), the undisturbed lines either side of the old road.
T0, T1 = 926.0, 1016.0
# Across the runway (+ south of its centre line): the apron's edge to the coast road's slope.
O0, O1 = -48.0, 265.0
FADE = 16.0


def main():
    H, spacing, offset = read_h(SRC_H)
    meta = json.loads(META.read_text())
    poi = next(p for p in meta["pois"] if p["id"] == "southern-military-base")
    rw = min(meta["runways"], key=lambda r: np.hypot(r["a"][0] - poi["x"], r["a"][1] - poi["z"]))
    a, b = np.array(rw["a"], float), np.array(rw["b"], float)
    L = float(np.linalg.norm(b - a))
    u = (b - a) / L
    v = np.array([-u[1], u[0]])  # + is south of the centre line (z grows south)

    n = H.shape[0]
    src = H.copy()

    def ground(x, z):
        fx, fz = (x + HALF) / spacing, (z + HALF) / spacing
        i, j = np.floor(fx).astype(int), np.floor(fz).astype(int)
        tx, tz = fx - i, fz - j
        return (
            src[j, i] * (1 - tx) * (1 - tz)
            + src[j, i + 1] * tx * (1 - tz)
            + src[j + 1, i] * (1 - tx) * tz
            + src[j + 1, i + 1] * tx * tz
        )

    corners = [a + u * t + v * o for t in (T0, T1) for o in (O0 - FADE, O1 + FADE)]
    xs, zs = [c[0] for c in corners], [c[1] for c in corners]
    coords = np.arange(n) * spacing - HALF
    i0, i1 = int(np.searchsorted(coords, min(xs))) - 1, int(np.searchsorted(coords, max(xs))) + 2
    j0, j1 = int(np.searchsorted(coords, min(zs))) - 1, int(np.searchsorted(coords, max(zs))) + 2
    X, Z = np.meshgrid(coords[i0:i1], coords[j0:j1])
    t = (X - a[0]) * u[0] + (Z - a[1]) * u[1]
    o = (X - a[0]) * v[0] + (Z - a[1]) * v[1]

    p0 = a[None, None, :] + u * T0 + v * o[..., None]
    p1 = a[None, None, :] + u * T1 + v * o[..., None]
    g0, g1 = ground(p0[..., 0], p0[..., 1]), ground(p1[..., 0], p1[..., 1])
    k = np.clip((t - T0) / (T1 - T0), 0, 1)
    fill = g0 * (1 - k) + g1 * k

    inside = (t > T0) & (t < T1)
    w = inside * (1 - smooth(O1, O1 + FADE, o)) * smooth(O0 - FADE, O0, o)
    sub = H[j0:j1, i0:i1]
    before = sub.copy()
    sub[:] = sub * (1 - w) + fill * w

    rw_posts = inside & (np.abs(o) <= rw["width"] / 2)
    print(
        f"runway posts in the cut: were {before[rw_posts].min():.2f}..{before[rw_posts].max():.2f} m, "
        f"now {sub[rw_posts].min():.2f}..{sub[rw_posts].max():.2f}; "
        f"{(w > 0).sum()} posts touched, {np.abs(sub - before).max():.2f} m at most"
    )
    write_h(OUT_H, H, spacing, offset)


if __name__ == "__main__":
    main()
