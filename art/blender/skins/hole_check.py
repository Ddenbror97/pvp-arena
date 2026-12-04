"""
See-through check over the whole outfit (owner, 2026-12-02: "incorrect built with holes in
it"): the skin on the game's skeleton (only what the game draws: the outfit and the base meshes
the registry keeps), posed, and rays from all round aimed at the body's axes (the spine from
the hips to the neck, each arm from the shoulder to the wrist, each leg from the hip to the
ankle); a ray that reaches the axis without meeting a surface looks into the character (a
hole). Prints the holes per part and pose; exits non-zero on any.

  python hole_check.py -- <skin.glb> <police|terrorist> [--keep Object_7] [--poses rest,aim,crouch]
         [--escape] [--lod N]

--escape: a ray's start counts only if it is out in the open (some direction from it leaves the
scene without meeting a surface). Without it, a start sealed inside the body (e.g. in the torso
under a closed top, whose skin is cut away, aiming through the open shoulder at the upper arm's
line) passes the odd-crossings test, since a closed shell's two walls make an even count: such a
ray finds nothing to stop it, yet no camera can stand there.

--lod N: check the outfit's level of detail N (skin_lods.mjs) instead of the full mesh.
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
POSES = (argv[argv.index("--poses") + 1] if "--poses" in argv else "rest,aim,crouch").split(",")
BASE = {"police": "police-swat.glb", "terrorist": "terrorist-fighter.glb"}
REPO = os.path.abspath(os.path.join(S.HERE, "..", "..", ".."))
# Each axis: (from, to, where along it (fractions), how far round it to look (m)).
AXES = {
    "torso": ("Hips", "Neck", (0.12, 0.95), 0.6),
    "left upper arm": ("LeftArm", "LeftForeArm", (0.15, 0.85), 0.3),
    "left forearm": ("LeftForeArm", "LeftHand", (0.15, 0.9), 0.3),
    "right upper arm": ("RightArm", "RightForeArm", (0.15, 0.85), 0.3),
    "right forearm": ("RightForeArm", "RightHand", (0.15, 0.9), 0.3),
    "left thigh": ("LeftUpLeg", "LeftLeg", (0.15, 0.85), 0.35),
    "left shin": ("LeftLeg", "LeftFoot", (0.15, 0.9), 0.35),
    "right thigh": ("RightUpLeg", "RightLeg", (0.15, 0.85), 0.35),
    "right shin": ("RightLeg", "RightFoot", (0.15, 0.9), 0.35),
}
VERBOSE = "--where" in argv
ESCAPE = "--escape" in argv
LOD = int(argv[argv.index("--lod") + 1]) if "--lod" in argv else 0  # level of detail (skin_lods.mjs)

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

def inside(tree, o, d, far=3.0):
    """Whether `o` is inside the drawn surfaces: an odd number of crossings outward along d."""
    n, t, p = 0, 0.0, Vector(o)
    while t < far:
        hit = tree.ray_cast(p, Vector(d), far - t)
        if hit[0] is None:
            break
        n += 1
        t += hit[3] + 1e-4
        p = hit[0] + Vector(d) * 1e-4
    return n % 2 == 1


ESC_DIRS = [np.array(d, float) / np.linalg.norm(d) for d in
            ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1), (1, 1, 1), (-1, 1, 1), (1, -1, 1),
             (-1, -1, 1), (1, 1, -1), (-1, 1, -1), (1, -1, -1), (-1, -1, -1))]


def in_open(tree, o):
    """Whether a camera could stand at `o`: some direction from it leaves without a hit."""
    return any(tree.ray_cast(Vector(o), Vector(d), 5.0)[0] is None for d in ESC_DIRS)


def axis_inside(tree, c):
    """Whether a point of the axis is inside what is drawn (most of 6 directions agree)."""
    dirs = ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))
    return sum(inside(tree, c, np.array(d, float)) for d in dirs) >= 4


bad = 0
for pose in POSES:
    T.apply_pose(rig, pose)
    bpy.context.view_layer.update()
    tree, _ = S.bvh_of(drawn)
    J = {b.name: np.array(rig.matrix_world @ pb.head) for b, pb in zip(rig.data.bones, rig.pose.bones)}
    report = []
    for name, (a_, b_, (t0, t1), reach) in AXES.items():
        a, b = J[a_], J[b_]
        u = (b - a) / np.linalg.norm(b - a)
        up = np.array([0, 0, 1.0]) if abs(u[2]) < 0.9 else np.array([1.0, 0, 0])
        x1 = up - u * (up @ u)
        x1 /= np.linalg.norm(x1)
        y1 = np.cross(u, x1)
        holes, rays, where, skipped = 0, 0, [], 0
        for t in np.linspace(t0, t1, 30):
            c = a + (b - a) * t
            # The torso's line can leave the body (a slim waist bent forward): nothing behind it
            # to see there, so no ray to it proves a hole. (Limbs stay strict: under a bracer the
            # skin is cut away, so their line is "outside" while the band covers it.)
            if name == "torso" and not axis_inside(tree, c):
                skipped += 1
                continue
            for k in range(48):
                ang = 2 * math.pi * k / 48
                for tilt in (-0.35, 0.0, 0.35):
                    d = x1 * math.cos(ang) + y1 * math.sin(ang) + u * tilt
                    d /= np.linalg.norm(d)
                    o = c + d * reach
                    if inside(tree, o, d):  # (a ray starting inside the cloth proves nothing)
                        continue
                    if ESCAPE and not in_open(tree, o):  # (nor one sealed inside the body)
                        continue
                    rays += 1
                    if tree.ray_cast(Vector(o), Vector(-d), reach)[0] is None:
                        holes += 1
                        where.append((round(float(t), 2), int(math.degrees(ang)), tilt))
        report.append(f"{name} {holes}/{rays}" + (f" (axis outside at {skipped} of 30)" if skipped else ""))
        if VERBOSE and holes:
            print(f"   {name}: (along, angle from up, tilt) {where}")
        bad += holes
    print(f"[{ROLE} {pose}] see-through: " + ", ".join(report))
S.pose(rig, {})
sys.exit(1 if bad else 0)
