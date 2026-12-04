"""
See-through check round the head and neck (owner, 2026-12-01: "Ensure there is no gap at the
head/neck section"): the skin on the game's skeleton (what the game draws: the outfit and the
base meshes the registry keeps), posed, and rays from all round aimed at the neck's and the
head's centre line; a ray that reaches the centre line without meeting a surface looks into the
character (a gap). Run per pose, per rig; prints the gaps it finds and exits non-zero on any.

  python gap_check.py -- <skin.glb> <police|terrorist> [--keep Object_7] [--poses rest,aim,turn]
         [--lod N]   (a level of detail, skin_lods.mjs, instead of the full outfit)
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import skinlib as S
import skintex as T

argv = sys.argv[sys.argv.index("--") + 1:]
GLB, ROLE = argv[0], argv[1]
KEEP = argv[argv.index("--keep") + 1].split(",") if "--keep" in argv else []
POSES = (argv[argv.index("--poses") + 1] if "--poses" in argv else "rest,aim,turn").split(",")
LOD = int(argv[argv.index("--lod") + 1]) if "--lod" in argv else 0  # level of detail (skin_lods.mjs)
BASE = {"police": "police-swat.glb", "terrorist": "terrorist-fighter.glb"}
REPO = os.path.abspath(os.path.join(S.HERE, "..", "..", ".."))

S.reset()
base = S.import_gltf(os.path.join(REPO, "public", "fps", "models", BASE[ROLE]))
rig = next(o for o in base if o.type == "ARMATURE")
skin = S.import_gltf(GLB)
drawn = []
for o in skin:
    if S.outfit_level(o, ROLE, LOD):
        S.fold_robe(o)
        for m in o.modifiers:
            if m.type == "ARMATURE":
                m.object = rig
        mw = o.matrix_world.copy()
        o.parent = rig
        o.matrix_world = mw
        drawn.append(o)
for o in list(skin):
    if o.type == "ARMATURE" or (o.type == "MESH" and not S.outfit_level(o, ROLE, LOD)):
        bpy.data.objects.remove(o)
for o in base:
    if o.type == "MESH" and any(o.name.endswith(k) for k in KEEP):
        drawn.append(o)

T.POSES["turn"] = [("Neck", (0, 0, 1), 35), ("Head", (0, 0, 1), 30), ("Head", (1, 0, 0), -15)]
def inside(tree, o, d, far=3.0):
    n, t, p = 0, 0.0, Vector(o)
    while t < far:
        hit = tree.ray_cast(p, Vector(d), far - t)
        if hit[0] is None:
            break
        n += 1
        t += hit[3] + 1e-4
        p = hit[0] + Vector(d) * 1e-4
    return n % 2 == 1


def axis_inside(tree, c):
    """Whether a point of the line is inside what is drawn (most of 6 directions agree)."""
    dirs = ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))
    return sum(inside(tree, c, np.array(d, float)) for d in dirs) >= 4


bad = 0
for pose in POSES:
    T.apply_pose(rig, pose)
    bpy.context.view_layer.update()
    tree, _ = S.bvh_of(drawn)
    J = {b.name: np.array(rig.matrix_world @ pb.head) for b, pb in zip(rig.data.bones, rig.pose.bones)}
    a, b = J["Spine2"], J["HeadTop_End"]
    gaps, skipped = [], 0
    for k in range(40):
        t = 0.35 + 0.6 * k / 39  # from the collar's height to the crown
        c = a + (b - a) * t
        if not axis_inside(tree, c):  # the head turned off the straight line: no ray there counts
            skipped += 1
            continue
        for deg in range(0, 360, 6):
            for elev in (-25, 0, 25):
                e = math.radians(elev)
                d = Vector((math.sin(math.radians(deg)) * math.cos(e), -math.cos(math.radians(deg)) * math.cos(e), math.sin(e)))
                start = Vector(c) + d * 0.6
                hit = tree.ray_cast(start, -d, 0.6)
                if hit[0] is None:
                    gaps.append((round(float(c[2]), 3), deg, elev))
    print(f"[{ROLE} {pose}] rays {(40 - skipped) * 60 * 3}, see-through {len(gaps)}" + (f" (line outside the head/neck at {skipped} of 40 heights)" if skipped else ""), gaps[:12])
    bad += len(gaps)
S.pose(rig, {})
sys.exit(1 if bad else 0)
