"""
The string courses (designs.band) that ran across doorways, read from the designs (no Blender),
for art/blender/br/open_bands.mjs to open them in the published town-kit models (owner,
2026-12-03: "a white line crossed over the door gap"). Coordinates are the published models'
(build_towns.py's pivot, as room_fixes.py).

    python3 art/blender/br/towns/band_fixes.py > art/br/towns/band-fixes.json
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from designs import DESIGNS, band_doors  # noqa: E402
from room_fixes import closure, pivot  # noqa: E402
from townkit import Building  # noqa: E402


def main():
    out = {}
    for did, make in DESIGNS.items():
        spec = make()
        spec["id"] = did
        if "builder" in spec:
            continue
        bands = [d for d in spec.get("deco", []) if d.__qualname__.startswith("band")]
        if not bands:
            continue
        B = Building(spec).build()
        cx, cz = pivot(B)
        recs = []
        for d in bands:
            cv = closure(d)
            v = B.by[cv["vname"]]
            for s in cv["sides"]:
                doors = band_doors(B, v, s, cv["y"], cv["h"])
                if not doors:
                    continue
                g = B.face(cv["vname"], s)
                o = g["out"]
                sg = o[0] + o[2]
                off = cx if g["axis"] == "x" else cz
                plane = g["plane"] - (cz if g["axis"] == "x" else cx)
                a0, a1 = ((v.x0 - cv["depth"], v.x1 + cv["depth"]) if g["axis"] == "x" else (v.z0, v.z1))
                recs.append({
                    "axis": g["axis"],
                    "plane": round(plane, 3),
                    "out": round(plane + sg * cv["depth"], 3),
                    "sign": sg,
                    "a": [round(a0 - off, 3), round(a1 - off, 3)],
                    "y": [round(cv["y"], 3), round(cv["y"] + cv["h"], 3)],
                    "doors": [[round(max(a0, q0) - off, 3), round(min(a1, q1) - off, 3)] for q0, q1 in doors],
                })
        if recs:
            out[did] = {"bands": recs}
    json.dump(out, sys.stdout, indent=1)


if __name__ == "__main__":
    main()
