"""
Slits in the town kit's houses (owner, 2026-11-29: "gap in the wall, incorrect built new building",
two screenshots in Northstar: a slit by a bedroom's corner to the outside, another beside a
doorway between rooms). audit.py casts 136 rays from points in each room; a slit a few
centimetres wide lets almost none of them through, so it passed.

This one cuts each storey level with the plane at a few heights (knee, window, over the door
heads) and draws what LOD0 shows there on a 2 cm grid: every wall, partition, post, glass pane,
stair, and the roof planes where a storey stands in the roof. The openings the house is meant
to have (doors, doorways, glassless windows and holes, every opening Building.run was given) are
plugged, so each room is its own region of free cells and the outside is one more. Then:

  slit   a channel of free cells narrower than 2 × R (0.4 m) joining two regions: cells an
         opening with a disk of radius R takes away that touch two regions it leaves apart
  open   a room's region that is the outside's (a gap wider than that, or a wall missing)

    python3 art/blender/br/towns/audit_slits.py [id …] [--res=0.02] [--r=0.2] [--png=dir]

Run from the repository root with a Python that has numpy and scipy (no Blender).
"""
import math
import os
import sys

import numpy as np
from scipy import ndimage

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import townkit  # noqa: E402
from designs import DESIGNS  # noqa: E402
from townkit import SLAB, Building  # noqa: E402

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
OPT = dict(a[2:].split("=", 1) for a in sys.argv[1:] if a.startswith("--") and "=" in a)
RES = float(OPT.get("res", 0.02))
R = float(OPT.get("r", 0.2))
PNG = OPT.get("png")

# Every opening Building.run cuts (walls, partitions, links, stair houses): plugged in the audit.
PLUGS = []
_run = Building.run


def run(self, axis, a0, a1, c0, c1, y0, y1, holes, m, tint, faces, lod="near", trim=None, out=None, collide=True):
    for h in holes:
        a, b = max(h[0], a0), min(h[1], a1)
        if b - a < 1e-3 or h[4]:
            continue
        ya, yb = max(h[2], y0), min(h[3], y1)
        PLUGS.append([a, ya, c0, b, yb, c1] if axis == "x" else [c0, ya, a, c1, yb, b])
    return _run(self, axis, a0, a1, c0, c1, y0, y1, holes, m, tint, faces, lod, trim, out, collide)


Building.run = run


def slice_grid(B, y, plugs):
    parts = [P for P in B.k.parts if P["lod"] in ("near", "shell")]
    xs, zs = [], []
    for P in parts:
        if P["t"] == "box":
            xs += [P["b"][0], P["b"][3]]
            zs += [P["b"][2], P["b"][5]]
        elif P["t"] == "poly":
            xs += [p[0] for p in P["p"]]
            zs += [p[2] for p in P["p"]]
    gx0, gz0 = min(xs) - 1.0, min(zs) - 1.0
    nx = int(math.ceil((max(xs) + 1.0 - gx0) / RES))
    nz = int(math.ceil((max(zs) + 1.0 - gz0) / RES))
    solid = np.zeros((nz, nx), bool)

    def fill(x0, z0, x1, z1):
        i0 = max(0, int(math.ceil((x0 - gx0) / RES - 0.5 - 1e-6)))
        i1 = min(nx, int(math.floor((x1 - gx0) / RES - 0.5 + 1e-6)) + 1)
        j0 = max(0, int(math.ceil((z0 - gz0) / RES - 0.5 - 1e-6)))
        j1 = min(nz, int(math.floor((z1 - gz0) / RES - 0.5 + 1e-6)) + 1)
        if i1 > i0 and j1 > j0:
            solid[j0:j1, i0:i1] = True

    def line(p, q):
        n = max(2, int(math.hypot(q[0] - p[0], q[1] - p[1]) / (RES * 0.4)) + 2)
        for t in np.linspace(0, 1, n):
            x, z = p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t
            i, j = int((x - gx0) / RES), int((z - gz0) / RES)
            if 0 <= i < nx and 0 <= j < nz:
                solid[j, i] = True

    for P in parts:
        if P["t"] == "box":
            b = P["b"]
            if b[1] < y < b[4]:
                fill(b[0], b[2], b[3], b[5])
        elif P["t"] == "cyl":
            (cx, cz), r, (y0, y1) = P["c"], P["r"], P["y"]
            if y0 < y < y1:
                fill(cx - r * 0.92, cz - r * 0.92, cx + r * 0.92, cz + r * 0.92)
        elif P["t"] == "poly":
            pts = P["p"]
            cut = []
            for k in range(len(pts)):
                a, b = pts[k], pts[(k + 1) % len(pts)]
                if (a[1] - y) * (b[1] - y) < 0:
                    t = (y - a[1]) / (b[1] - a[1])
                    cut.append((a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t))
                elif a[1] == y:
                    cut.append((a[0], a[2]))
            if len(cut) >= 2:
                line(cut[0], cut[1])
                if len(cut) > 2:
                    line(cut[1], cut[2])
    for b in plugs:
        if b[1] < y < b[4]:
            fill(b[0], b[2], b[3], b[5])
    return solid, gx0, gz0


def disk_open(free, r):
    """Morphological opening of the free cells by a disk of radius r (two distance transforms)."""
    dt = ndimage.distance_transform_edt(free) * RES
    centres = dt >= r
    if not centres.any():
        return np.zeros_like(free)
    back = ndimage.distance_transform_edt(~centres) * RES
    return back <= r


def audit(did):
    spec = DESIGNS[did]()
    spec["id"] = did
    if "builder" in spec:
        return None
    PLUGS.clear()
    B = Building(spec).build()
    plugs = list(PLUGS)
    found = []
    four = ndimage.generate_binary_structure(2, 1)
    eight = ndimage.generate_binary_structure(2, 2)
    top = max(v.floors for v in B.vols)
    for L in range(top):
        ceil = B.Y(L + 1) - SLAB - 0.04
        for name, dy in (("knee", 0.53), ("waist", 1.23), ("head", 2.47)):
            y = B.Y(L) + dy
            if y >= ceil:
                continue
            solid, gx0, gz0 = slice_grid(B, y, plugs)
            free = ~solid
            lab, n = ndimage.label(free, four)
            border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
            opened = disk_open(free, R) & free
            olab, on = ndimage.label(opened, four)
            oborder = set(np.unique(np.concatenate([olab[0], olab[-1], olab[:, 0], olab[:, -1]]))) - {0}
            rem = free & ~opened
            # The storey's rooms: closed volumes' floor areas; a region is a room's if 30 % of it is.
            inside = np.zeros_like(free)
            for v in B.vols:
                if v.open or v.floors <= L:
                    continue
                for q in B.inner_rects(v, L):
                    i0, i1 = int((q[0] - gx0) / RES), int((q[2] - gx0) / RES)
                    j0, j1 = int((q[1] - gz0) / RES), int((q[3] - gz0) / RES)
                    inside[max(0, j0):j1, max(0, i0):i1] = True
            cnt = np.bincount(olab.ravel(), minlength=on + 1)
            cin = np.bincount(olab[inside], minlength=on + 1)
            room = {i for i in range(1, on + 1) if cin[i] >= 0.3 * cnt[i]}
            rlab, rn = ndimage.label(rem, eight)
            for i, sl in enumerate(ndimage.find_objects(rlab), 1):
                if sl is None:
                    continue
                s0 = slice(max(0, sl[0].start - 2), sl[0].stop + 2)
                s1 = slice(max(0, sl[1].start - 2), sl[1].stop + 2)
                m = rlab[s0, s1] == i
                ring = ndimage.binary_dilation(m, eight, iterations=2) & ~m
                touch = set(np.unique(olab[s0, s1][ring])) - {0}
                if len(touch) < 2 or not touch & room:
                    continue
                jj, ii = np.nonzero(m)
                x = gx0 + (ii.mean() + 0.5 + s1.start) * RES
                z = gz0 + (jj.mean() + 0.5 + s0.start) * RES
                width = 2 * float(ndimage.distance_transform_edt(free[s0, s1])[m].max()) * RES
                kind = "out" if touch & oborder else "in"
                found.append(("slit", kind, L, name, round(x, 2), round(z, 2), round(width, 2), int(m.sum())))
            # A room open to the outside: closed volumes' floor areas in the outside's region.
            for v in B.vols:
                if v.open or v.floors <= L:
                    continue
                for q in B.inner_rects(v, L):
                    i0 = int((q[0] + 0.1 - gx0) / RES)
                    i1 = int((q[2] - 0.1 - gx0) / RES)
                    j0 = int((q[1] + 0.1 - gz0) / RES)
                    j1 = int((q[3] - 0.1 - gz0) / RES)
                    if i1 <= i0 or j1 <= j0:
                        continue
                    sub = lab[j0:j1, i0:i1]
                    hit = np.isin(sub, list(border))
                    if hit.any():
                        jj, ii = np.nonzero(hit)
                        found.append(("open", v.name, L, name, round(gx0 + (ii.mean() + i0 + 0.5) * RES, 2),
                                      round(gz0 + (jj.mean() + j0 + 0.5) * RES, 2), 0, int(hit.sum())))
            if PNG:
                os.makedirs(PNG, exist_ok=True)
                img = np.zeros(free.shape + (3,), np.uint8)
                img[solid] = (40, 40, 40)
                img[free] = (235, 235, 235)
                img[rem] = (255, 200, 0)
                for f in found:
                    if f[2] == L and f[3] == name:
                        i = int((f[4] - gx0) / RES)
                        j = int((f[5] - gz0) / RES)
                        for d in range(-14, 15):
                            for (jj_, ii_) in ((j - 14, i + d), (j + 14, i + d), (j + d, i - 14), (j + d, i + 14)):
                                if 0 <= jj_ < img.shape[0] and 0 <= ii_ < img.shape[1]:
                                    img[jj_, ii_] = (220, 0, 0)
                from PIL import Image
                Image.fromarray(img[::-1]).save(f"{PNG}/{did}-L{L}-{name}.png")
                for f in found:
                    if f[2] == L and f[3] == name:
                        i = int((f[4] - gx0) / RES)
                        j = img.shape[0] - 1 - int((f[5] - gz0) / RES)
                        crop = img[::-1][max(0, j - 75):j + 75, max(0, i - 75):i + 75]
                        Image.fromarray(np.ascontiguousarray(crop)).resize((crop.shape[1] * 3, crop.shape[0] * 3), Image.NEAREST).save(
                            f"{PNG}/crop-{did}-L{L}-{name}-{f[4]}_{f[5]}.png")
    return found


def main():
    ids = ARGS or list(DESIGNS)
    bad = 0
    for did in ids:
        f = audit(did)
        if f is None:
            continue
        # One line per place (rounded to 25 cm) and kind.
        seen = {}
        for g in f:
            key = (g[0], g[1], g[2], round(g[4] * 4) / 4, round(g[5] * 4) / 4)
            seen.setdefault(key, g)
        print(f"{'ok  ' if not seen else 'BAD '} {did:26} {len(seen)}")
        for g in list(seen.values())[:20]:
            print("      ", *g)
        bad += bool(seen)
    print(f"{len(ids) - bad} of {len(ids)} without slits")


if __name__ == "__main__":
    main()
