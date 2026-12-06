"""
The seat on the rappel rope (owner, 2026-12-05: Officer Vice and Blackwater Raider "there butt
section still have a gap", as Battle Bunny's had before tail_follow.mjs). Sitting back on the rope
both thighs come up level, and the crotch and seat underneath, weighted half to each thigh, went
with them: the two halves pulled apart and up into the hips, and from below (a player under the
rope) the shorts' or trousers' seat opened on their inside, a gap.

Here the crotch and the seat under it, near the middle line, take part of their thigh weights
back onto the hips, so they hold the pelvis's shape as the thighs come up. Only a narrow band
(the part each skin's numbers give, fading out to its sides, top and bottom), so a single thigh
swinging (running, crouching, the bike) still carries its own leg. Both rigs; the levels of
detail share the full model's vertices, so they follow. Edits the GLB in place (weights only, the
same size). Checked with the see-through check in the rappel and the leg poses, both rigs.

  python seat_follow.py <skin.glb> [share half-width bottom top]

share: how much of the thigh weight goes to the hips at the middle; half-width: the band's
half-width (m) before it fades over 4 cm; bottom, top: its height (file space, y up), each
fading over 5 cm. Defaults per skin below.
"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from glbedit import accessor, read_glb, write_glb  # noqa: E402

SKINS = {
    # (share, half-width, bottom, top), chosen by the check over rappel, crouch, crouch-walk,
    # sprint, run and bike: the rappel's gaps go, the other poses stay as they were.
    "officer_vice": (0.7, 0.04, 0.74, 0.92),
    "blackwater_raider": (0.6, 0.05, 0.70, 0.92),
}


def ramp(v, a, b):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def main():
    path = sys.argv[1]
    name = os.path.basename(path).removesuffix(".glb")
    share, xw, y0, y1 = map(float, sys.argv[2:6]) if len(sys.argv) >= 6 else SKINS[name]
    j, bin_ = read_glb(path)
    replace = {}
    for mi, mesh in enumerate(j["meshes"]):
        prim = mesh["primitives"][0]
        ja, wa = prim["attributes"]["JOINTS_0"], prim["attributes"]["WEIGHTS_0"]
        if ja in replace:
            continue  # a level of detail: the full model's vertices
        node = next(n for n in j["nodes"] if n.get("mesh") == mi)
        names = [j["nodes"][k]["name"] for k in j["skins"][node["skin"]]["joints"]]
        P = accessor(j, bin_, prim["attributes"]["POSITION"]).astype(np.float64)
        J = accessor(j, bin_, ja).astype(np.int64)
        W8 = accessor(j, bin_, wa)
        assert W8.dtype == np.uint8 and j["accessors"][ja]["componentType"] == 5121, "expected 8-bit joints and weights"
        hips = next(i for i, n in enumerate(names) if n.endswith("Hips"))
        thigh = np.array([n.endswith("UpLeg") for n in names])
        V = len(P)
        D = np.zeros((V, len(names)))
        np.add.at(D, (np.repeat(np.arange(V), 4), J.ravel()), W8.ravel() / 255.0)
        m = (share * (1 - ramp(np.abs(P[:, 0]), xw, xw + 0.04))
             * ramp(P[:, 1], y0, y0 + 0.05) * (1 - ramp(P[:, 1], y1, y1 + 0.05)))
        moved = D[:, thigh].sum(1) * m
        D[:, thigh] *= (1 - m)[:, None]
        D[:, hips] += moved
        # Back to four joints a vertex, 8 bits summing to 255 (only where something moved).
        top = np.argsort(-D, 1)[:, :4]
        w = np.take_along_axis(D, top, 1)
        w /= w.sum(1, keepdims=True)
        q = np.round(w * 255).astype(np.int64)
        q[:, 0] += 255 - q.sum(1)
        top[q == 0] = 0
        touched = moved > 1e-6
        Jn, Wn = J.copy(), W8.astype(np.int64)
        Jn[touched], Wn[touched] = top[touched], q[touched]
        replace[ja] = Jn.astype(np.uint8)
        replace[wa] = Wn.astype(np.uint8)
        print(f"{mesh['name']}: {touched.sum()} vertices, {moved.sum():.1f} of thigh weight to the hips")
    write_glb(path, j, bin_, replace)


if __name__ == "__main__":
    main()
