"""
Mad Queen's layers in her bind pose and every one of the game's poses (game-poses.json): where a
lower layer comes out through a garment over it (the skin or the tank top through the jacket,
the skin through the top, the shorts, the boots or the knee pad, the shorts through the belt),
seen along rays in through each garment's outer faces (layering.py). At rest nothing may be out
(a clip in the model itself); in a pose, nothing that lay under the garment at rest.

  python mad_queen_check.py -- <mad_queen.glb> [--where] [--rigs police,terrorist] [--lod N]

Each triangle's part comes from the atlas cell its UVs sit in (mad_queen_tex.CELLS). Exits
non-zero on any poke.
"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamepose as GP
import layering as LY
from glbedit import accessor as _raw_accessor, read_glb


def accessor(j, bin_, k):
    """An accessor as stored, normalised integers (skin_lods.mjs quantises UVs and weights) as
    floats in 0-1."""
    a = _raw_accessor(j, bin_, k)
    acc = j["accessors"][k]
    if acc.get("normalized"):
        return a.astype(np.float64) / np.iinfo(a.dtype).max
    return a
from mad_queen_tex import CELLS

SKIN = ("head", "body", "arm", "leg")
COVERS = [  # (garment, what lies under it)
    ("jacket", ("top", "body", "arm")),
    ("top", ("body",)),
    ("shorts", ("body", "leg")),
    ("band", ("shorts", "body")),
    ("boots", ("leg",)),
    ("kneepad", ("leg",)),
]


def parts(j, bin_, prim):
    UV = accessor(j, bin_, prim["attributes"]["TEXCOORD_0"]).astype(np.float64)
    I = accessor(j, bin_, prim["indices"]).astype(np.int64).reshape(-1, 3)
    cen = np.stack([UV[:, 0], 1 - UV[:, 1]], 1)[I].mean(1)
    cls = np.full(len(I), "other", dtype=object)
    for name, (u0, v0, u1, v1) in CELLS.items():
        inside = (cen[:, 0] >= u0) & (cen[:, 0] <= u1) & (cen[:, 1] >= v0) & (cen[:, 1] <= v1)
        cls[(cls == "other") & inside] = name
    return I, cls


def through(Q, I, cover, pk, reach=0.03):
    """Of the triangles a scan met in front of a garment, those the garment lies right under
    (in from the triangle along its normal, within `reach`): a part out through it. What lies
    beyond the garment's edge (the belly over the waistband, the calf over the boot's rim) has
    none of the garment under it, however a slanting ray from the edge met it."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    ids = np.nonzero(cover)[0]
    tree = BVHTree.FromPolygons([tuple(x) for x in Q], [tuple(t) for t in I[ids]])
    out = {}
    for t, v in pk.items():
        a, b, c = Q[I[t]]
        n = np.cross(b - a, c - a)
        if np.linalg.norm(n) < 1e-12:
            continue
        n /= np.linalg.norm(n)
        cen = (a + b + c) / 3
        if tree.ray_cast(Vector(cen - n * 1e-4), Vector(-n), reach)[0] is not None:
            out[t] = v
    return out


def unmoved(P, Q, I, outer, pk, tol=0.002):
    """Of a pose's pokes, those whose place against the garment is as at rest (signed distance to
    its nearest outer face within `tol`): a triangle that has not moved against the garment is not
    out through it (rigid together, a large triangle across a rim the scan met from outside)."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    same = set()
    trees = [BVHTree.FromPolygons([tuple(x) for x in X], [tuple(t) for t in I[outer]]) for X in (P, Q)]

    def signed(X, tree, c):
        loc, nor, _, _ = tree.find_nearest(Vector(c))
        return None if loc is None else float(np.dot(c - np.array(loc), np.array(nor)))

    for t in pk:
        a, b = (signed(X, tr, X[I[t]].mean(0)) for X, tr in zip((P, Q), trees))
        if a is not None and b is not None and abs(a - b) < tol:
            same.add(t)
    return same


def check(path, where=False, rigs=("police", "terrorist"), lod=0):
    j, bin_ = read_glb(path)
    total = 0
    for node in j["nodes"]:
        rig = node.get("name", "").split("-")[0]
        if "mesh" not in node or rig not in rigs or node["name"] != (f"{rig}-lod{lod}-outfit" if lod else f"{rig}-outfit"):
            continue
        prim = j["meshes"][node["mesh"]]["primitives"][0]
        att = prim["attributes"]
        P = accessor(j, bin_, att["POSITION"]).astype(np.float64)
        Jt = accessor(j, bin_, att["JOINTS_0"]).astype(np.int64)
        Wt = accessor(j, bin_, att["WEIGHTS_0"]).astype(np.float64)
        names = [j["nodes"][k]["name"] for k in j["skins"][node["skin"]]["joints"]]
        I, cls = parts(j, bin_, prim)
        covers, base = [], {}
        for name, below in COVERS:
            cover = cls == name
            under = np.isin(cls, below)
            if not cover.any() or not under.any():
                continue
            ids = np.nonzero(cover)[0]
            outer = ids[LY.outward(P, I[ids], P[np.unique(I[under])])]
            pk, behind, _ = LY.scan(P, I, cover, under, outer)
            pk = through(P, I, cover, pk)
            covers.append((name, cover, under))
            base[name] = (outer, behind)
            line = f"{rig:9s} {'rest':12s} {name}: covers {len(behind)} triangles"
            if pk:
                total += len(pk)
                by = {}
                for t, (d, _) in pk.items():
                    by.setdefault(cls[t], []).append(d)
                line += "; OUT AT REST " + ", ".join(f"{k} {len(v)} ({max(v) * 100:.1f} cm)" for k, v in by.items())
                if where:
                    for t, (d, _) in sorted(pk.items(), key=lambda kv: -kv[1][0])[:6]:
                        line += f"\n      {cls[t]} {t} at {np.round(P[I[t]].mean(0), 3)} {d * 100:.1f} cm"
            print(line, flush=True)
        for pose in GP.poses(rig):
            Q, A = GP.posed(P, Jt, Wt, names, rig, pose)
            line = []
            for name, cover, under in covers:
                outer, behind = base[name]
                pk, _, flipped = LY.scan(Q, I, cover, under, outer, P, A)
                bad = {t: d for t, (d, _) in through(Q, I, cover, pk).items() if t in behind}
                for t in unmoved(P, Q, I, outer, bad):
                    del bad[t]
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
            print(f"{rig:9s} {pose:12s}", "; ".join(line) if line else "clean", flush=True)
    print("TOTAL", total)
    return total


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    rigs = argv[argv.index("--rigs") + 1].split(",") if "--rigs" in argv else ("police", "terrorist")
    lod = int(argv[argv.index("--lod") + 1]) if "--lod" in argv else 0
    sys.exit(1 if check(argv[0], "--where" in argv, rigs, lod) else 0)
