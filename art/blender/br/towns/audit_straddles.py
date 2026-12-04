"""
Walls that end inside a doorway (owner, 2026-12-04: "other gap found in northfield", the colonial
revival house's hall). A link between two volumes (townkit links) is cut where the house says,
and nothing stops a room's partition from meeting the shared wall inside that doorway: the
partition splits the doorway into two, and the narrow one reads as a gap between the walls (in
nf-colonial-revival a 0.27 m slot beside the hall's partition into the sunroom).

audit_slits.py plugs every opening the house is meant to have, so it cannot see this. Here each
opening (as Building.run cuts it) is looked at from both of its faces at waist height: a solid
cell in the strip 4 to 12 cm out from the opening, inside its span, is a wall or partition that
ends in the opening. Only the faces that open into a room are looked at (steps and porch posts
stand outside the front doors).

    python3 art/blender/br/towns/audit_straddles.py [id …] [--png=dir] [--json=art/br/towns/link-slots.json]

Run from the repository root with a Python that has numpy and scipy (no Blender).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
IDS = [a for a in sys.argv[1:] if not a.startswith("--")]
PNG = next((a[6:] for a in sys.argv[1:] if a.startswith("--png=")), None)
JSON = next((a[7:] for a in sys.argv[1:] if a.startswith("--json=")), None)
# A slot this narrow beside the wall that ends in a link's doorway is a gap, not a way through:
# the fix (art/blender/br/close_link_slots.mjs) walls it up. Wider ones are left as two doorways,
# and doors (their leaves span the whole opening) are only reported.
SLOT = 0.4

import audit_slits as AS  # noqa: E402
from designs import DESIGNS  # noqa: E402
from townkit import Building  # noqa: E402

RES = AS.RES
NEAR, FAR, END = 0.04, 0.12, 0.12


SLOTS = {}


def narrow_slot(B, b, strip, along_x, y):
    """The narrow side of an opening that a wall ends in: the wall's box parts in the strip give
    its faces along the opening. None when both sides are SLOT wide or more."""
    k0, k1 = (0, 3) if along_x else (2, 5)
    walls = [P["b"] for P in B.k.parts
             if P["lod"] in ("near", "shell") and P["t"] == "box" and P["b"][1] < y < P["b"][4]
             and P["b"][0] < strip[2] and P["b"][3] > strip[0] and P["b"][2] < strip[3] and P["b"][5] > strip[1]]
    if not walls:
        return None
    # Only the links' doorways (no leaf): a door's leaf spans its whole opening.
    if not any(abs(b[k0] - (q["at"] - q["w"] / 2)) < 0.01 and abs(b[k1] - (q["at"] + q["w"] / 2)) < 0.01
               and abs(b[1] - B.Y(q["floor"])) < 0.2 for q in B.links):
        return None
    w0, w1 = min(w[k0] for w in walls), max(w[k1] for w in walls)
    lo, hi = w0 - b[k0], b[k1] - w1
    if min(lo, hi) >= SLOT or min(lo, hi) <= 0.05:
        return None
    a0, a1 = (b[k0], w0) if lo < hi else (w1, b[k1])
    c0, c1 = (b[2], b[5]) if along_x else (b[0], b[3])
    return {"axis": "x" if along_x else "z", "a": [round(a0, 4), round(a1, 4)], "c": [round(c0, 4), round(c1, 4)],
            "y": [round(b[1], 4), round(b[4], 4)], "jamb": round(b[k0] if lo < hi else b[k1], 4),
            "into": 1 if lo < hi else -1}


def audit(did):
    spec = DESIGNS[did]()
    spec["id"] = did
    if "builder" in spec:
        return None
    AS.PLUGS.clear()
    B = Building(spec).build()
    plugs = list(AS.PLUGS)
    found = []
    slots = []
    SLOTS[did] = slots
    for L in range(max(v.floors for v in B.vols)):
        y = B.Y(L) + 1.23
        solid, gx0, gz0 = AS.slice_grid(B, y, [])
        nz, nx = solid.shape

        def any_solid(x0, z0, x1, z1):
            i0, i1 = int((x0 - gx0) / RES), int((x1 - gx0) / RES) + 1
            j0, j1 = int((z0 - gz0) / RES), int((z1 - gz0) / RES) + 1
            sub = solid[max(0, j0):min(nz, j1), max(0, i0):min(nx, i1)]
            return sub.any()

        rooms = [q for v in B.vols if not v.open and v.floors > L for q in B.inner_rects(v, L)]

        def in_room(x0, z0, x1, z1):
            x, z = (x0 + x1) / 2, (z0 + z1) / 2
            return any(q[0] < x < q[2] and q[1] < z < q[3] for q in rooms)

        for b in plugs:
            if not (b[1] < y < b[4]):
                continue
            along_x = (b[3] - b[0]) > (b[5] - b[2])
            if along_x:
                a0, a1, c0, c1 = b[0] + END, b[3] - END, b[2], b[5]
                strips = [(a0, c0 - FAR, a1, c0 - NEAR), (a0, c1 + NEAR, a1, c1 + FAR)]
            else:
                a0, a1, c0, c1 = b[2] + END, b[5] - END, b[0], b[3]
                strips = [(c0 - FAR, a0, c0 - NEAR, a1), (c1 + NEAR, a0, c1 + FAR, a1)]
            if a1 - a0 < 0.3:
                continue
            for s in strips:
                if in_room(*s) and any_solid(*s):
                    if PNG:
                        from PIL import Image
                        import numpy as np
                        img = np.where(solid, 40, 235).astype(np.uint8)
                        img = np.stack([img] * 3, -1)
                        i0, i1 = int((b[0] - gx0) / RES), int((b[3] - gx0) / RES)
                        j0, j1 = int((b[2] - gz0) / RES), int((b[5] - gz0) / RES)
                        img[j0:j1, i0:i1] = (255, 180, 0)
                        ci, cj = (i0 + i1) // 2, (j0 + j1) // 2
                        crop = img[max(0, cj - 100):cj + 100, max(0, ci - 100):ci + 100]
                        os.makedirs(PNG, exist_ok=True)
                        Image.fromarray(np.ascontiguousarray(crop)).resize((400, 400), Image.NEAREST).save(
                            f"{PNG}/{did}-L{L}-{(b[0] + b[3]) / 2:.2f}_{(b[2] + b[5]) / 2:.2f}.png")
                    slot = narrow_slot(B, b, s, along_x, y)
                    if slot:
                        slots.append(slot)
                    found.append((L, round((b[0] + b[3]) / 2, 2), round((b[2] + b[5]) / 2, 2),
                                  round(b[3] - b[0], 2), round(b[5] - b[2], 2)))
                    break
    # The published models are centred on the near parts' footprint (x, z; y as built).
    xs = [c for P in B.k.parts if P["lod"] in ("near", "shell") and P["t"] == "box" for c in (P["b"][0], P["b"][3])]
    zs = [c for P in B.k.parts if P["lod"] in ("near", "shell") and P["t"] == "box" for c in (P["b"][2], P["b"][5])]
    SLOTS[did] = {"centre": [round((min(xs) + max(xs)) / 2, 4), round((min(zs) + max(zs)) / 2, 4)],
                  "slots": [dict(t) for t in {tuple((k, tuple(v) if isinstance(v, list) else v) for k, v in q.items()) for q in slots}]}
    return sorted(set(found))


def main():
    ids = IDS or list(DESIGNS)
    bad = 0
    for did in ids:
        f = audit(did)
        if f is None:
            continue
        print(f"{'ok  ' if not f else 'BAD '} {did:26} {len(f)}")
        for g in f[:12]:
            print("       floor %d at x %.2f z %.2f (%.2f x %.2f)" % g)
        bad += bool(f)
    print(f"{len(ids) - bad} of {len(ids)} without a wall ending in an opening")
    if JSON:
        import json
        out = {k: v for k, v in SLOTS.items() if isinstance(v, dict) and v["slots"]}
        for v in out.values():
            v["slots"] = [{k: list(x) if isinstance(x, tuple) else x for k, x in q.items()} for q in v["slots"]]
            v["slots"].sort(key=lambda q: (q["y"][0], q["a"][0]))
        with open(JSON, "w") as f:
            json.dump(out, f, indent=1)
        print(f"{sum(len(v['slots']) for v in out.values())} narrow slots in {len(out)} designs → {JSON}")


if __name__ == "__main__":
    main()
