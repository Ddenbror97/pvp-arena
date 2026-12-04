"""
The Undertaker's long leather duster (undertaker.py), in the fighter's bind space.

crow.bite's Long Leather Coat (CC BY, `sources/ut_long_coat`) is a closed, 6 mm thick solid: its
outer face, its inner face and the rim between them. It is warped from its own landmarks onto the
fighter's joints (skinlib.warp: the torso's transform inside the sleeve seam, each arm's beyond
it), widened round his chest and shoulders, pushed clear of everything worn under it, and its
skirt cut along a torn hem (longer at the back, ragged tongues at the front edges). The faces on
the inside of the shell become the burgundy lining (`lining` face attribute), the outside the
black leather; the rim stays leather.

The fighter's bind space: hips 1.072, neck 1.646, shoulder (arm) joint x 0.207 z 1.566, elbow
0.408 / 1.45, wrist 0.623 / 1.325 (an A pose), knee 0.599, ankle 0.143.
"""
import math
import os

import bmesh
import bpy
import numpy as np

import skinlib as S
import sakura_geo as G

SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sources")

# The coat's own landmarks (its bind space after import: metres, z up, facing -y), measured on
# the sleeve's centre line and the torso's (ut_tools/coat_axes.py): an A pose with the arms 63
# degrees down, hanging close to the body.
COAT_MARKS = {
    "Hips": [0.0, 0.0, 0.95], "Neck": [0.0, 0.01, 1.50],
    "LeftArm": [0.185, 0.045, 1.43], "LeftForeArm": [0.322, 0.07, 1.165], "LeftHand": [0.445, 0.04, 0.955],
}
# Where the sleeve leaves the torso (x, z) on the left; mirrored for the right.
COAT_SEAM = [[0.16, 1.57], [0.185, 1.49], [0.205, 1.38], [0.215, 1.25], [0.225, 1.1], [0.235, 0.89],
             # below the cuffs (0.9) everything is the skirt: the seam swings out of reach
             [0.6, 0.87], [3.0, 0.0]]


def import_coat():
    o = S.bake_world(S.import_gltf(os.path.join(SRC, "ut_long_coat", "scene.gltf")))[0]
    o.name = "src-coat"
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()
    while len(o.data.uv_layers) > 1:
        o.data.uv_layers.remove(o.data.uv_layers[1])
    return o


def warp_coat(o, Lc, widen=1.0):
    src = S.mirrored(COAT_MARKS)
    dst = {k: np.asarray(Lc[k], float) for k in src}
    P = S.verts(o)
    # Widen the source round its own spine first (his chest and shoulders are broader than the
    # coat's maker), more at the chest than at the hem.
    if widen != 1.0:
        k = np.interp(P[:, 2], [0.2, 0.95, 1.2, 1.45, 1.6], [1.0, 1.0, widen, widen, widen * 0.98])
        P = P * np.stack([k, 1 + (k - 1) * 0.8, np.ones_like(k)], 1)
    Q = S.warp(P, src, dst, S.TOP_SEGMENTS, sharp=6.0, pad=0.03, seam=COAT_SEAM)
    S.set_verts(o, Q)
    return o


def shell_sides(o, Lc):
    """Per face: +1 the outside (leather), -1 the inside (lining), 0 the rim. Each face's normal
    against the direction from the body's nearest axis (the spine line run down to the hem, or the
    arm's upper or lower segment) to the face: looking away from the body is the outside."""
    me = o.data
    me.update()
    n = len(me.polygons)
    C = np.empty(n * 3)
    N = np.empty(n * 3)
    me.polygons.foreach_get("center", C)
    me.polygons.foreach_get("normal", N)
    C, N = C.reshape(-1, 3), N.reshape(-1, 3)
    hips, neck = np.asarray(Lc["Hips"]), np.asarray(Lc["Neck"])
    segs = [(hips + (hips - neck) * 1.8, neck)]
    for side in ("Left", "Right"):
        segs.append((np.asarray(Lc[side + "Arm"]), np.asarray(Lc[side + "ForeArm"])))
        segs.append((np.asarray(Lc[side + "ForeArm"]), np.asarray(Lc[side + "Hand"]) + (np.asarray(Lc[side + "Hand"]) - np.asarray(Lc[side + "ForeArm"])) * 0.2))
    best = np.full(n, np.inf)
    foot = np.zeros_like(C)
    for a, b in segs:
        d, t = S.point_segment_distance(C, a, b)
        f = a + t[:, None] * (b - a)
        if np.allclose(a[:2], hips[:2]) and b is neck:
            # the torso's line: distances in the horizontal plane (the skirt hangs wide)
            pass
        better = d < best
        best = np.where(better, d, best)
        foot = np.where(better[:, None], f, foot)
    r = C - foot
    r /= np.maximum(np.linalg.norm(r, axis=1, keepdims=True), 1e-9)
    dot = (N * r).sum(1)
    return np.where(dot > 0.25, 1, np.where(dot < -0.25, -1, 0)).astype(np.int8)
