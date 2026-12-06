"""
The seat's gaps in a game pose (seat_follow.py, the rappel): rays from all round aimed at the lower
torso's line, across the crotch (thigh to thigh) and down the upper thighs; a ray from the open that
reaches the line without meeting the outfit looks into the character. With --inside, a ray whose
first hit is a face seen from behind counts too: the materials are two-sided, so a gap shows the
garment's inside rather than the sky. No Blender scene: the outfit posed by gamepose.py.

  [GPFILE=poses.json] python seat_check.py <skin.glb> <pose> [--inside] [--where]

GPFILE: a game-poses.json made by scripts/fps/skin-preview/poses.mjs <skin> for a skin with
cosmetic bones of its own (Blackwater Raider's sash, Bunny's ears); by default the repository's.
Prints holes / rays per rig and line. Mad Queen in the rappel, for scale (police | terrorist,
seat crotch thighs, --inside): 164 68 9 9 | 169 224 13 20.
"""
import math
import os
import sys
import numpy as np
import bpy  # noqa (brings mathutils)
from mathutils import Vector
from mathutils.bvhtree import BVHTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamepose as GP
import json
if os.environ.get("GPFILE"): GP._cache["lib"] = json.load(open(os.environ["GPFILE"]))["poses"]
from glbedit import read_glb, accessor

GLB, POSE = sys.argv[1], sys.argv[2]
WHERE = "--where" in sys.argv
INSIDE = "--inside" in sys.argv  # also count a ray whose first hit is a surface seen from behind (its inside)
j, bin_ = read_glb(GLB)
AX = {"seat": ("Hips", "Spine", (0.0, 0.5), 0.45),
      "crotch": ("LeftUpLeg", "RightUpLeg", (0.2, 0.8), 0.4),
      "left thigh": ("LeftUpLeg", "LeftLeg", (0.05, 0.5), 0.35),
      "right thigh": ("RightUpLeg", "RightLeg", (0.05, 0.5), 0.35)}
ESC = [np.array(d, float) / np.linalg.norm(d) for d in ((1,0,0),(-1,0,0),(0,1,0),(0,-1,0),(0,0,1),(0,0,-1),(1,1,1),(-1,1,1),(1,-1,1),(-1,-1,1),(1,1,-1),(-1,1,-1),(1,-1,-1),(-1,-1,-1))]
total = 0
BACK = []
for mi, rig in ((0, "police"), (1, "terrorist")):
    node = next(n for n in j["nodes"] if n.get("mesh") == mi)
    skin = j["skins"][node["skin"]]
    names = [j["nodes"][k]["name"] for k in skin["joints"]]
    prim = j["meshes"][mi]["primitives"][0]
    P = accessor(j, bin_, prim["attributes"]["POSITION"]).astype(np.float64)
    Jt = accessor(j, bin_, prim["attributes"]["JOINTS_0"])
    W = accessor(j, bin_, prim["attributes"]["WEIGHTS_0"]).astype(np.float64)
    if W.max() > 1.5: W = W / 255.0
    I = accessor(j, bin_, prim["indices"]).astype(np.int64).reshape(-1, 3)
    Q, _ = GP.posed(P, Jt, W, names, rig, POSE)
    IBM = accessor(j, bin_, skin["inverseBindMatrices"]).reshape(-1, 4, 4)
    bones = GP.library()[rig][POSE]
    def joint(n):
        k = names.index(n) if n in names else names.index(next(x for x in names if x.endswith(n)))
        bind = np.linalg.inv(IBM[k].T)[:3, 3]
        M = np.array(bones.get(names[k], bones.get(GP.sanitized(names[k]))), float).reshape(4, 4).T
        return M[:3, :3] @ bind + M[:3, 3]
    tree = BVHTree.FromPolygons([Vector(q) for q in Q], [tuple(t) for t in I.tolist()], epsilon=0.0)
    def inside(o, d, far=3.0):
        n, t, p = 0, 0.0, Vector(o)
        while t < far:
            hit = tree.ray_cast(p, Vector(d), far - t)
            if hit[0] is None: break
            n += 1; t += hit[3] + 1e-4; p = hit[0] + Vector(d) * 1e-4
        return n % 2 == 1
    in_open = lambda o: any(tree.ray_cast(Vector(o), Vector(d), 5.0)[0] is None for d in ESC)
    for name, (a_, b_, (t0, t1), reach) in AX.items():
        a, b = joint(a_), joint(b_)
        u = (b - a) / np.linalg.norm(b - a)
        up = np.array([0, 1.0, 0]) if abs(u[1]) < 0.9 else np.array([1.0, 0, 0])
        x1 = up - u * (up @ u); x1 /= np.linalg.norm(x1); y1 = np.cross(u, x1)
        holes, rays, where = 0, 0, []
        for t in np.linspace(t0, t1, 16):
            c = a + (b - a) * t
            for k in range(48):
                ang = 2 * math.pi * k / 48
                for tilt in (-0.35, 0.0, 0.35):
                    d = x1 * math.cos(ang) + y1 * math.sin(ang) + u * tilt
                    d /= np.linalg.norm(d)
                    o = c + d * reach
                    if inside(o, d) or not in_open(o): continue
                    rays += 1
                    hit = tree.ray_cast(Vector(o), Vector(-d), reach)
                    if INSIDE and hit[0] is not None and Vector(-d).dot(hit[1]) > 0.05:
                        BACK.append((mi, hit[2], *o, *hit[0]))
                    if hit[0] is None or (INSIDE and Vector(-d).dot(hit[1]) > 0.05):
                        holes += 1
                        where.append([float(x) for x in (np.array(hit[0]) if hit[0] is not None else c)] + [hit[2] if hit[0] is not None else -1])
        total += holes
        print(f"{os.path.basename(GLB)} {rig} {POSE} {name}: {holes} holes / {rays} rays")
        if WHERE and where:
            A = np.array(where)
            faces = A[:, 3].astype(int)
            print("    hit points (posed) min", A[:, :3].min(0).round(3), "max", A[:, :3].max(0).round(3))
            ff = faces[faces >= 0]
            if len(ff):
                vs = np.unique(I[ff].ravel())
                print("    their vertices at rest: min", P[vs].min(0).round(3), "max", P[vs].max(0).round(3), "n", len(vs))
                np.save(f"/tmp/rp/hitv-{os.path.basename(GLB)}-{rig}-{name.replace(' ','_')}.npy", vs)
print("TOTAL", total)
if os.environ.get("BACKOUT"):  # the inside-seen rays: (mesh, face, origin xyz, hit xyz)
    np.save(os.environ["BACKOUT"], np.array(BACK))
