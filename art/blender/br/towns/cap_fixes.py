"""
The caps that overhang their walls (the parapets' copings, the stair houses' flat roofs), read
from the designs (no Blender), for art/blender/br/close_caps.mjs to draw their undersides in the
published town-kit models (owner, 2026-12-03: "found two more gaps": from below, the open
underside of the overhang showed the sky between the wall and its cap). Coordinates are the
published models' (build_towns.py's pivot, as room_fixes.py).

    python3 art/blender/br/towns/cap_fixes.py > art/br/towns/cap-fixes.json
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from designs import DESIGNS  # noqa: E402
from room_fixes import pivot  # noqa: E402
from townkit import Building  # noqa: E402


def main():
    out = {}
    for did, make in DESIGNS.items():
        spec = make()
        spec["id"] = did
        if "builder" in spec:
            continue
        B = Building(spec).build()
        cx, cz = pivot(B)
        caps = [P for P in B.k.parts if P.get("cap")]
        if caps:
            out[did] = {
                "m": sorted({P["m"] for P in caps}),
                "caps": [[round(b[0] - cx, 3), round(b[1], 3), round(b[2] - cz, 3), round(b[3] - cx, 3),
                          round(b[4], 3), round(b[5] - cz, 3)] for b in (P["b"] for P in caps)],
            }
    json.dump(out, sys.stdout, indent=None, separators=(",", ":"))


if __name__ == "__main__":
    main()
