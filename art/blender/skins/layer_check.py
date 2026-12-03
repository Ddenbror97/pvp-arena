"""
Layered cloth in every one of the game's poses (game-poses.json): per pose, how many triangles of
the lower layers come out through Azrael's cowl and cloak, and how far (layering.py).

  python layer_check.py -- <skin.glb> [--where]
"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamepose as GP
import layering as LY
from glbedit import accessor, read_glb
from legs_finish import cells_of, in_box, skin_id

PARTS = ["shirt", "trousers", "vest", "cloak", "hood", "mask", "headwear", "boots", "kept-police", "kept-terrorist"]


def parts_of(j, bin_, node, skin):
    prim = j["meshes"][node["mesh"]]["primitives"][0]
    UV = accessor(j, bin_, prim["attributes"]["TEXCOORD_0"]).astype(np.float64)
    I = accessor(j, bin_, prim["indices"]).astype(np.int64).reshape(-1, 3)
    cen = np.stack([UV[:, 0], 1 - UV[:, 1]], 1)[I].mean(1)
    cells = cells_of(skin)
    cls = np.full(len(I), "vest" if False else "other", dtype=object)
    for n in PARTS:
        if n in cells:
            cls[(cls == "other") & in_box(cen, cells[n])] = n
    vf = int(node["extras"].get("vestStart", len(I) * 3)) // 3
    cls[(np.arange(len(I)) >= vf) & (cls == "other")] = "vest"
    return I, cls


def check(path, where=False):
    j, bin_ = read_glb(path)
    skin = skin_id(j, path)
    total = 0
    for node in j["nodes"]:
        if "mesh" not in node or not node.get("name", "").endswith("-outfit"):
            continue
        if "-lod" in node["name"]:  # a level of detail (skin_lods.mjs): checked by hole_check --lod
            continue
        rig = node["name"].split("-")[0]
        prim = j["meshes"][node["mesh"]]["primitives"][0]
        att = prim["attributes"]
        P = accessor(j, bin_, att["POSITION"]).astype(np.float64)
        Jt = accessor(j, bin_, att["JOINTS_0"]).astype(np.int64)
        Wt = accessor(j, bin_, att["WEIGHTS_0"]).astype(np.float64)
        names = [j["nodes"][k]["name"] for k in j["skins"][node["skin"]]["joints"]]
        I, cls = parts_of(j, bin_, node, skin)
        covers = [("hood", cls == "hood", cls != "hood"), ("cloak", cls == "cloak", (cls != "hood") & (cls != "cloak"))]
        base = {}
        for name, cover, under in covers:
            if not cover.any():
                continue
            ids = np.nonzero(cover)[0]
            outer = ids[LY.outward(P, I[ids], P[np.unique(I[under])])]
            pk, behind, _ = LY.scan(P, I, cover, under, outer)
            base[name] = (outer, set(pk), behind)
            print(f"{skin} {rig:9s} {'rest':12s} {name}: covers {len(behind)} triangles; over it at rest {len(pk)}")
        for pose in GP.poses(rig):
            Q, A = GP.posed(P, Jt, Wt, names, rig, pose)
            line = []
            for name, cover, under in covers:
                if name not in base:
                    continue
                outer, pk0, behind = base[name]
                pk, _, flipped = LY.scan(Q, I, cover, under, outer, P, A)
                bad = {t: d for t, (d, _) in pk.items() if t in behind and t not in pk0}
                total += len(bad) + len(flipped)
                if flipped:
                    line.append(f"{name} turned over {len(flipped)}")
                if bad:
                    by = {}
                    for t, d in bad.items():
                        by.setdefault(cls[t], []).append(d)
                    line.append(f"{name} < " + ", ".join(f"{k} {len(v)} ({max(v) * 100:.1f} cm)" for k, v in by.items()))
                    if where:
                        for t, d in sorted(bad.items(), key=lambda kv: -kv[1])[:5]:
                            line.append(f"\n      {cls[t]} {t} at {np.round(P[I[t]].mean(0), 3)} {d * 100:.1f} cm")
            print(f"{skin} {rig:9s} {pose:12s}", "; ".join(line) if line else "clean")
    print("TOTAL", total)
    return total


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    check(argv[0], "--where" in argv)
