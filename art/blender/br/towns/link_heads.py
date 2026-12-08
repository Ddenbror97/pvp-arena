"""
The doorways between two volumes, given a head (owner, 2026-12-08: "this house have a gap in the
wall inside", a screenshot of the Colonial's doorway from the main house into its kitchen wing).

A link (townkit `links`, a doorway in the wall two volumes share) was cut from the floor to 4 cm
under the ceiling: a slot the room's height, with no wall over it, where every other doorway in
the house (a partition's) stops at 2.15 m. It read as a gap in the wall. townkit.py now cuts a
link as a partition's doorway is cut (its head at the storey's floor + 2.15 m); this lists, for
the published models built before that, each link's head: the box of wall it now has over the
doorway, in the published models' frame (the pivot moved to the footprint's middle, as
build_towns.py does), less the slots beside a doorway already walled up
(art/br/towns/link-slots.json, close_link_slots.mjs). art/blender/br/link_heads.mjs carries
them into the published files.

    python3 art/blender/br/towns/link_heads.py > art/br/towns/link-heads.json

Run from the repository root with plain Python (no Blender: the kit's parts lists only).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from designs import DESIGNS  # noqa: E402
from room_fixes import pivot  # noqa: E402
import townkit  # noqa: E402
from townkit import SLAB, Building  # noqa: E402

# townkit's doorway head over a storey's floor (partitions(): a doorway 2.15 m high).
HEAD = 2.15

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../.."))
SLOTS = json.load(open(os.path.join(ROOT, "art/br/towns/link-slots.json")))

RUNS = []
_run = Building.run


def run(self, axis, a0, a1, c0, c1, y0, y1, holes, m, tint, faces, lod="near", trim=None, out=None, collide=True):
    for h in holes:
        # A link's hole: from its storey's floor to 4 cm under the ceiling (townkit.py walls()).
        if m == "int" and lod == "near" and abs(h[3] - (y1 - SLAB - 0.04)) < 1e-6 and not h[4]:
            RUNS.append((axis, max(h[0], a0), min(h[1], a1), c0, c1, h[2], h[3], tuple(sorted(faces))))
    return _run(self, axis, a0, a1, c0, c1, y0, y1, holes, m, tint, faces, lod, trim, out, collide)


def minus(spans, cut):
    out = []
    for a, b in spans:
        if cut[1] <= a or cut[0] >= b:
            out.append((a, b))
            continue
        if cut[0] > a:
            out.append((a, cut[0]))
        if cut[1] < b:
            out.append((cut[1], b))
    return [(a, b) for a, b in out if b - a > 1e-3]


def main():
    Building.run = run
    # The links as the published models have them: cut to the ceiling.
    townkit.LINK_HEAD = None
    out = {}
    for did, make in DESIGNS.items():
        spec = make()
        spec["id"] = did
        if "builder" in spec or not spec.get("links"):
            continue
        RUNS.clear()
        B = Building(spec).build()
        cx, cz = pivot(B)
        seen = set()
        heads = []
        for axis, a, b, c0, c1, ya, yb, faces in RUNS:
            key = (axis, round(a, 3), round(b, 3), round(c0, 3), round(c1, 3), round(ya, 3))
            if key in seen:
                continue
            seen.add(key)
            y0 = ya + HEAD
            if yb - y0 < 0.02:
                continue
            spans = [(a, b)]
            for s in SLOTS.get(did, {}).get("slots", []):
                if s["axis"] == axis and s["c"][0] < c1 - 1e-6 and s["c"][1] > c0 + 1e-6 and s["y"][1] > y0:
                    spans = minus(spans, s["a"])
            for sa, sb in spans:
                if axis == "x":
                    box = [sa - cx, y0, c0 - cz, sb - cx, yb, c1 - cz]
                    faces_out = ["z0", "z1", "y0"]
                else:
                    box = [c0 - cx, y0, sa - cz, c1 - cx, yb, sb - cz]
                    faces_out = ["x0", "x1", "y0"]
                heads.append({"box": [round(v, 4) for v in box], "faces": faces_out})
        if heads:
            out[did] = heads
    json.dump(out, sys.stdout, indent=1)


if __name__ == "__main__":
    main()
