"""
What the 2026-11-30 room fixes change in the published town-kit models, read from the designs
(no Blender: the kit's parts lists only), for the scripts that carry them into the published
files (art/blender/br/cut_chimneys.mjs, art/blender/br/open_wainscots.mjs):

  chimneys   every stack inside a house of two or more storeys: its rectangle, where it began
             (the first floor) and where it begins now (inside the top slab: designs.chimney).
  wainscots  every stone or brick base course (designs.wainscot): its outer face and the
             openings of the walls it covers (doors, holes, windows), which it now leaves open.

Coordinates are the published models' (the pivot moved to the footprint's middle, as
build_towns.py does). Run from the repository root:

    python3 art/blender/br/towns/room_fixes.py > art/br/towns/room-fixes.json
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from designs import DESIGNS, SLAB  # noqa: E402
from townkit import Building  # noqa: E402


def pivot(B):
    """build_towns.py's pivot: the middle of everything drawn or solid."""
    xs = [p for b in B.k.solids for p in (b[0], b[3])]
    zs = [p for b in B.k.solids for p in (b[2], b[5])]
    for P in B.k.parts:
        if P["t"] == "box":
            xs += [P["b"][0], P["b"][3]]
            zs += [P["b"][2], P["b"][5]]
        elif P["t"] == "poly":
            xs += [p[0] for p in P["p"]]
            zs += [p[2] for p in P["p"]]
    return round((min(xs) + max(xs)) / 2, 2), round((min(zs) + max(zs)) / 2, 2)


def closure(f):
    return dict(zip(f.__code__.co_freevars, [c.cell_contents for c in f.__closure__ or ()]))


def main():
    out = {}
    for did, make in DESIGNS.items():
        spec = make()
        spec["id"] = did
        if "builder" in spec:
            continue
        deco = spec.get("deco", [])
        chims = [d for d in deco if d.__qualname__.startswith("chimney")]
        wains = [d for d in deco if d.__qualname__.startswith("wainscot")]
        if not chims and not wains:
            continue
        B = Building(spec).build()
        cx, cz = pivot(B)
        rec = {}
        for d in chims:
            cv = closure(d)
            x, z, w, dd = cv["x"], cv["z"], cv["w"], cv["d"]
            host = next((v for v in B.vols if not v.open and x - w / 2 >= v.x0 - 1e-6 and x + w / 2 <= v.x1 + 1e-6
                         and z - dd / 2 >= v.z0 - 1e-6 and z + dd / 2 <= v.z1 + 1e-6), None)
            if not host or host.floors <= 1:
                continue
            y1 = cv["top"] if cv["top"] is not None else max(v.top for v in B.vols) + 3.4
            rec.setdefault("chimneys", []).append({
                "rect": [round(x - w / 2 - cx, 3), round(z - dd / 2 - cz, 3), round(x + w / 2 - cx, 3),
                         round(z + dd / 2 - cz, 3)],
                "from": round(B.Y(1), 3),
                "cut": round(B.Y(host.floors) - SLAB / 2, 3),
                "top": round(y1, 3),
                "m": cv["m"] or B.wall[0],
            })
        for d in wains:
            cv = closure(d)
            v = B.by[cv["vname"]]
            for s in cv["sides"]:
                g = B.face(cv["vname"], s)
                o = g["out"]
                sg = o[0] + o[2]
                # The openings of every storey the course reaches, on that side.
                holes = []
                for L in range(v.floors):
                    if B.Y(L) >= cv["h"]:
                        break
                    skip, party = B.side_state(v, s, L)
                    for h in B.wall_holes(v, s, L, party):
                        if h[2] < cv["h"]:
                            off = cx if g["axis"] == "x" else cz
                            holes.append([round(h[0] - off, 3), round(h[1] - off, 3), round(h[2], 3),
                                          round(min(h[3], cv["h"]), 3), h[5]])
                a0, a1 = (v.x0 - 0.04, v.x1 + 0.04) if g["axis"] == "x" else (v.z0, v.z1)
                off = cx if g["axis"] == "x" else cz
                plane = g["plane"] - (cz if g["axis"] == "x" else cx)
                rec.setdefault("wainscots", []).append({
                    "axis": g["axis"],
                    "plane": round(plane, 3),
                    "out": round(plane + sg * 0.04, 3),
                    "sign": sg,
                    "a": [round(a0 - off, 3), round(a1 - off, 3)],
                    "h": cv["h"],
                    "m": cv["m"],
                    "holes": holes,
                })
        if rec:
            out[did] = rec
    json.dump(out, sys.stdout, indent=1)


if __name__ == "__main__":
    main()
