"""
The Champion's body (champion.py): Jungle Jim's CC4 fighter (`sources/fighter`, CC BY) for the
rig, the weights, the hands, feet, eyes and the topology, reshaped into a heavyweight boxer
from two downloads, both CC BY:

* the body (torso, arms, legs) onto Harshit Prajapati's "Male base muscular anatomy"
  (`sources/anatomy`): that mesh is warped from its own joints onto the fighter's (the same
  per-segment warp as the garments, skinlib.warp), then every body vertex of the fighter is drawn
  onto it in a few smoothed passes (non-rigid: the displacement field is relaxed over the mesh
  each pass, so the topology follows the muscles without folding). The anatomy's own muscle
  detail is then baked into the skin's normal map (champion_tex). Then the heavyweight's bulk:
  thicker neck and traps, broader chest and lats, heavier arms and forearms, thicker thighs and
  calves, a fuller waist (champion_design.heavyweight), within the base characters' hitboxes.
* the face onto Nick Scott's "African Male Bust" (`sources/bust`, a ZBrush study, not a scan):
  the head is warped onto it from facial landmarks (the eyes' corners and centres, the nose, the
  mouth's corners, the chin, the ears, the jaw), which also undoes the fighter's puckered mouth,
  then drawn onto its surface; its colour and normal maps are baked into the head's own UVs. On
  top of that his own features (champion_design.face): a heavier brow, a broader jaw and chin,
  the scars.

Everything stays in the fighter's bind space (metres, Z up, facing -Y), so sakura_body fits it to
the Police and Terrorist skeletons exactly as Mad Joker.
"""
import bpy, bmesh, os
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

import skinlib as S
import sakura_geo as G
import sakura_design as D

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "sources")


# ---- static meshes from a download -------------------------------------------------------------


def load_static(path, keep=None):
    """Every mesh of a glTF download as world-space arrays (the file's node transforms applied):
    [{name, mat, P, F, UV, image, normal_image}]; the imported objects are removed again."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        if o.type == "ARMATURE":
            o.data.pose_position = "REST"
    bpy.context.view_layer.update()
    out = []
    dg = bpy.context.evaluated_depsgraph_get()
    for o in new:
        if o.type != "MESH":
            continue
        mat = o.data.materials[0] if o.data.materials else None
        if keep and not keep(o.name, mat.name if mat else ""):
            continue
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        me.transform(o.matrix_world)
        P = np.empty(len(me.vertices) * 3)
        me.vertices.foreach_get("co", P)
        F = [tuple(p.vertices) for p in me.polygons]
        uv = None
        if me.uv_layers:
            luv = np.empty(len(me.loops) * 2)
            me.uv_layers.active.data.foreach_get("uv", luv)
            lv = np.empty(len(me.loops), np.int64)
            me.loops.foreach_get("vertex_index", lv)
            uv = (luv.reshape(-1, 2), lv)
        img = nimg = None
        if mat and mat.node_tree:
            for n in mat.node_tree.nodes:
                if n.type == "TEX_IMAGE" and n.image:
                    lk = [l.to_socket.name for l in n.outputs[0].links]
                    path_ = bpy.path.abspath(n.image.filepath)
                    if any("Base Color" in s for s in lk):
                        img = path_
                    elif any("Color" == s for s in lk) and n.image.colorspace_settings.name == "Non-Color":
                        nimg = path_
                    elif "normal" in os.path.basename(path_).lower():
                        nimg = path_
        out.append({"name": o.name, "mat": mat.name if mat else "", "P": P.reshape(-1, 3), "F": F,
                    "UV": uv, "loops": [tuple(p.loop_indices) for p in me.polygons],
                    "image": img, "normal_image": nimg})
        ev.to_mesh_clear()
    for o in new:
        bpy.data.objects.remove(o, do_unlink=True)
    return out


def tree_of(P, F):
    return BVHTree.FromPolygons([tuple(p) for p in P], F)


# ---- the anatomy target ------------------------------------------------------------------------


def _section(P, axis_pt, axis_dir, t, half=0.012):
    """The points within `half` of the plane through axis_pt + t * axis_dir (normal axis_dir)."""
    d = (P - axis_pt) @ axis_dir - t
    return P[np.abs(d) < half]


def anatomy_landmarks(P, Lc):
    """The anatomy's joints, found on its T-posed surface (already scaled to the fighter's
    height, feet on the floor, centred): the narrowest sections of the wrists, knees and ankles,
    the neck's narrowest section, the elbow and shoulder by the fighter's own proportions."""
    L = {}
    top, floor = P[:, 2].max(), P[:, 2].min()
    H = top - floor
    hf = Lc["HeadTop"][2] - 0.008
    rel = lambda z: floor + (z - 0.008) / hf * H
    centre = P[np.abs(P[:, 0]) < 0.12]
    # Neck: the narrowest section of the centre column between the shoulders and the jaw.
    best = None
    for z in np.arange(rel(1.58), rel(1.70), 0.004):
        s = centre[np.abs(centre[:, 2] - z) < 0.004]
        if len(s) < 8:
            continue
        w = np.ptp(s[:, 0]) + np.ptp(s[:, 1])
        if best is None or w < best[0]:
            best = (w, z, s)
    neck_z = best[1]
    L["Neck"] = np.array([0.0, best[2][:, 1].mean(), neck_z])
    L["Head"] = np.array([0.0, L["Neck"][1] - 0.02, neck_z + (Lc["Head"][2] - Lc["Neck"][2]) / hf * H])
    L["HeadTop"] = np.array([0.0, 0.0, top])
    hips_z = rel(Lc["Hips"][2])
    hs = P[np.abs(P[:, 2] - hips_z) < 0.006]
    L["Hips"] = np.array([0.0, hs[:, 1].mean(), hips_z])
    for side, sx in (("Left", 1), ("Right", -1)):
        # The arm: points well out from the torso, T pose (along x).
        arm = P[(P[:, 0] * sx > 0.30) & (P[:, 2] > rel(1.35))]
        xs = np.abs(arm[:, 0])
        tip = xs.max()
        # Axis: the mean of each slice along x.
        def axis_at(x):
            s = arm[np.abs(xs - x) < 0.008]
            return np.array([x * sx, s[:, 1].mean(), s[:, 2].mean()]) if len(s) else None
        # Wrist: the narrowest slice between 70 % and 92 % of the span from 0.3 to the tip.
        best = None
        for x in np.linspace(0.30 + 0.62 * (tip - 0.30), 0.30 + 0.90 * (tip - 0.30), 60):
            s = arm[np.abs(xs - x) < 0.004]
            if len(s) < 6:
                continue
            w = np.ptp(s[:, 1]) * np.ptp(s[:, 2])
            if best is None or w < best[0]:
                best = (w, x)
        wrist = axis_at(best[1])
        # Shoulder joint: over the armpit's apex (the highest torso section still narrower than
        # the arm's reach), a little in from its outer side, at the arm's axis height.
        apex = None
        for z in np.arange(rel(1.30), rel(1.52), 0.004):
            s = P[(np.abs(P[:, 2] - z) < 0.003) & (P[:, 0] * sx > 0) & (np.abs(P[:, 0]) < 0.5)]
            if len(s) and np.abs(s[:, 0]).max() < 0.33:
                apex = (z, np.abs(s[:, 0]).max())
        sh = axis_at(apex[1] + 0.06)
        sh = np.array([sx * (apex[1] - 0.035), sh[1], sh[2]])
        k = np.linalg.norm(Lc[side + "ForeArm"] - Lc[side + "Arm"]) / (
            np.linalg.norm(Lc[side + "ForeArm"] - Lc[side + "Arm"]) + np.linalg.norm(Lc[side + "Hand"] - Lc[side + "ForeArm"]))
        el = axis_at(abs(sh[0] + k * (wrist[0] - sh[0])))
        L[side + "Arm"], L[side + "ForeArm"], L[side + "Hand"] = sh, el, wrist
        L[side + "Shoulder"] = np.array([sx * abs(Lc[side + "Shoulder"][0]) / abs(Lc[side + "Arm"][0]) * abs(sh[0]),
                                         L["Neck"][1], sh[2] - (Lc[side + "Arm"][2] - Lc[side + "Shoulder"][2])])
        # Legs: the column under the hips on this side.
        leg = P[(P[:, 0] * sx > 0.02) & (P[:, 2] < rel(1.0))]
        def leg_axis(z, half=0.006):
            s = leg[np.abs(leg[:, 2] - z) < half]
            return np.array([s[:, 0].mean(), s[:, 1].mean(), z]), s
        def narrowest(z0, z1):
            best = None
            for z in np.linspace(z0, z1, 50):
                c, s = leg_axis(z)
                if len(s) < 6:
                    continue
                w = np.ptp(s[:, 0]) * np.ptp(s[:, 1])
                if best is None or w < best[0]:
                    best = (w, z)
            return best[1]
        knee_z = narrowest(rel(0.54), rel(0.66))
        ank_z = narrowest(rel(0.10), rel(0.20))
        up_z = rel(Lc[side + "UpLeg"][2])
        L[side + "UpLeg"] = np.array([leg_axis(up_z - 0.08)[0][0] * 0.95, L["Hips"][1], up_z])
        L[side + "Leg"] = leg_axis(knee_z)[0]
        L[side + "Foot"] = leg_axis(ank_z)[0]
    return L


def anatomy_target(Lc):
    """The anatomy's body (no eyes) warped onto the fighter's joints: (P, F, UV, images)."""
    meshes = load_static(os.path.join(SRC, "anatomy", "scene.gltf"),
                         keep=lambda n, m: "Body" in m or "body" in n)
    m = meshes[0]
    P = m["P"]
    # To the fighter's height, feet on his floor, centred, facing -Y as he does.
    if np.ptp(P[:, 1]) > np.ptp(P[:, 2]):  # (Y up in the file)
        P = P[:, [0, 2, 1]] * np.array([1, -1, 1])
    lo, hi = P.min(0), P.max(0)
    s = (Lc["HeadTop"][2] - 0.008) / (hi[2] - lo[2])
    P = (P - np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]])) * s + np.array([0, 0, 0.008])
    # Facing: the toes point forward of the ankles (the fighter faces -Y).
    feet = P[P[:, 2] < 0.05]
    shins = P[(P[:, 2] > 0.18) & (P[:, 2] < 0.24)]
    if feet[:, 1].mean() > shins[:, 1].mean():
        P = P * np.array([-1, -1, 1])
    La = anatomy_landmarks(P, Lc)
    W, groups = pose_anatomy(P, m["F"], La, Lc)
    return {"P": W, "P0": P, "F": m["F"], "UV": m["UV"], "loops": m["loops"], "image": m["image"],
            "normal_image": m["normal_image"], "La": La, "groups": groups}


def group_trees(A):
    """A BVH per GROUPS entry over the anatomy's faces that belong to it: a limb's faces where
    that limb's label is at least 0.2 (so the shoulder and hip blends are in both); the torso's
    faces where no limb holds more than 0.8 (an armpit vertex must not land on the arm)."""
    F = A["F"]
    g = A["groups"]
    out = {}
    for name in GROUPS:
        if name == "torso":
            limb = np.max([g[k] for k in GROUPS if k != "torso"], axis=0)
            keepv = limb <= 0.8
        else:
            keepv = g[name] >= 0.2
        faces = [f for f in F if keepv[list(f)].any()]
        out[name] = tree_of(A["P"], faces)
    return out


def mesh_neighbours(n, F):
    nbr = [set() for _ in range(n)]
    for f in F:
        for a in f:
            for b in f:
                if a != b:
                    nbr[a].add(b)
    return [np.fromiter(s, np.int64) for s in nbr]


def weld_index(P, tol=1e-5):
    """Each vertex's index among the distinct positions (coincident vertices share one)."""
    key = np.round(P / tol).astype(np.int64)
    _, canon = np.unique(key, axis=0, return_inverse=True)
    return canon.ravel()


def mean_operator(n, F):
    """Sparse row-normalised adjacency (each row: the mean of a vertex's neighbours)."""
    from scipy import sparse
    r, c = [], []
    for f in F:
        k = len(f)
        for i in range(k):
            a, b = f[i], f[(i + 1) % k]
            r += [a, b]
            c += [b, a]
    A = sparse.coo_matrix((np.ones(len(r)), (r, c)), shape=(n, n)).tocsr()
    A.data[:] = 1.0
    deg = np.asarray(A.sum(1)).ravel()
    deg[deg == 0] = 1
    return sparse.diags(1.0 / deg) @ A


def smooth_field(M, X, iters, factor=0.5):
    for _ in range(iters):
        X = (1 - factor) * X + factor * (M @ X)
    return X


# The anatomy's limbs are thicker than the fighter's narrow stance allows (its knees and calves
# went through each other): each segment's girth is scaled about its own bone axis.
GIRTH = {"Thigh": 0.86, "Shin": 0.84, "UpperArm": 1.0, "LowerArm": 1.0, "torso": 1.0}


def girth_segment(sa, sb, ta, tb, g):
    """sakura_body.segment with the section scaled by g about the bone's axis."""
    import sakura_body as SB
    A, t = SB.segment(sa, sb, ta, tb)
    if g == 1.0:
        return A, t
    u = (sb - sa) / np.linalg.norm(sb - sa)
    Gm = g * np.eye(3) + (1 - g) * np.outer(u, u)
    A2 = A @ Gm
    return A2, ta - A2 @ sa


def pose_anatomy(P, F, La, Lc, smooth=160):
    """From the anatomy's T pose to the fighter's A pose and joints, as a skinned mesh would:
    each vertex is labelled with its segment on the anatomy's own landmarks (arms beyond the
    shoulder joints, legs below the crotch, split at the elbows and knees), the labels are
    smoothed over the mesh's own edges (so the thighs never bleed into each other, as a
    distance-based blend did), and each vertex blends its segments' maps (sakura_body.segment:
    rotated about the joint, stretched along the bone only, so girth is kept)."""
    import sakura_body as SB
    names = list(S.SEGMENTS)
    lab = np.zeros((len(P), len(names)))
    ti = names.index("torso")
    lab[:, ti] = 1
    crotch = min(La["LeftUpLeg"][2], La["RightUpLeg"][2]) - 0.07
    for side, sx in (("Left", 1), ("Right", -1)):
        sh, el, wr = La[side + "Arm"], La[side + "ForeArm"], La[side + "Hand"]
        u = wr - sh
        t = ((P - sh) @ u) / (u @ u)
        te = ((el - sh) @ u) / (u @ u)
        arm = (P[:, 0] * sx > abs(sh[0]) + 0.01) & (P[:, 2] > La[side + "Arm"][2] - 0.16)
        up, lo = arm & (t < te), arm & (t >= te)
        for sel, nm in ((up, side + "UpperArm"), (lo, side + "LowerArm")):
            lab[sel] = 0
            lab[sel, names.index(nm)] = 1
        kn = La[side + "Leg"]
        leg = (P[:, 0] * sx > 0) & (P[:, 2] < crotch)
        th = leg & (P[:, 2] >= kn[2])
        sn = leg & (P[:, 2] < kn[2])
        for sel, nm in ((th, side + "Thigh"), (sn, side + "Shin")):
            lab[sel] = 0
            lab[sel, names.index(nm)] = 1
    # (glTF splits vertices along UV seams: smooth on the welded surface.)
    canon = weld_index(P)
    Fw = [tuple(canon[list(f)]) for f in F]
    n = canon.max() + 1
    labw = np.zeros((n, lab.shape[1]))
    cnt = np.zeros(n)
    np.add.at(labw, canon, lab)
    np.add.at(cnt, canon, 1)
    labw = smooth_field(mean_operator(n, Fw), labw / cnt[:, None], smooth)
    lab = labw[canon]
    lab /= lab.sum(1, keepdims=True)
    out = np.zeros_like(P)
    for k, nm in enumerate(names):
        a, b = S.SEGMENTS[nm]
        g = next((v for kk, v in GIRTH.items() if nm.endswith(kk)), 1.0)
        A, t = girth_segment(La[a], La[b], Lc[a], Lc[b], g)
        out += lab[:, k:k + 1] * (P @ A.T + t)
    groups = {g: np.zeros(len(P)) for g in GROUPS}
    for k, nm in enumerate(names):
        groups[segment_group(nm)] += lab[:, k]
    return out, groups


GROUPS = ("torso", "L-arm", "R-arm", "L-leg", "R-leg")


def segment_group(nm):
    if nm == "torso":
        return "torso"
    side = "L" if nm.startswith("Left") else "R"
    return f"{side}-arm" if "Arm" in nm else f"{side}-leg"


def bone_group(name):
    """The fighter's bone (CC names) -> GROUPS."""
    for side in ("L", "R"):
        if f"{side}_" in name:
            if any(k in name for k in ("Thigh", "Calf", "Knee", "Foot", "Toe")):
                return f"{side}-leg"
            if any(k in name for k in ("Upperarm", "Forearm", "Elbow", "Hand", "Thumb", "Index", "Mid", "Ring", "Pinky")):
                return f"{side}-arm"
    return "torso"


def body_mask(skin, Lc):
    """Per vertex, how much the anatomy may move it: 1 over the torso, arms and legs, fading to
    0 at the neck (the head is the bust's), past the wrists (the hands stay the fighter's) and
    under the ankles (the feet, in the boots)."""
    P = S.verts(skin)
    part = D.part_of_faces(skin)
    body = np.zeros(len(P), bool)
    zn = Lc["Neck"][2]
    for p, k in zip(skin.data.polygons, part):
        # (The CC head's mesh runs down the neck to the collarbones: that part is body here; the
        # head above it is the bust's.)
        if k in ("body", "arm", "leg") or (k == "head" and P[list(p.vertices), 2].max() < zn + 0.02):
            body[list(p.vertices)] = True
    w = body.astype(float)
    # Neck: 0 above the neck joint, 1 from 9 cm under it (the head is the bust's; the neck
    # blends between them).
    zn = Lc["Neck"][2]
    w *= np.clip((zn - 0.005 - P[:, 2]) / 0.04, 0, 1)
    for side, sx in (("Left", 1), ("Right", -1)):
        a, b = Lc[side + "ForeArm"], Lc[side + "Hand"]
        u = b - a
        t = ((P - a) @ u) / (u @ u)
        on = (P[:, 0] * sx > 0.25)
        w[on] *= np.clip((1.02 - t[on]) / 0.10, 0, 1)
        a, b = Lc[side + "Leg"], Lc[side + "Foot"]
        u = b - a
        t = ((P - a) @ u) / (u @ u)
        on = (P[:, 0] * sx > 0.0) & (P[:, 2] < Lc[side + "Leg"][2])
        w[on] *= np.clip((1.0 - t[on]) / 0.12, 0, 1)
    return w


def laplacian_smooth_field(nbr, X, iters, keep=None):
    for _ in range(iters):
        Y = X.copy()
        for i, nb in enumerate(nbr):
            if nb and (keep is None or not keep[i]):
                Y[i] = 0.5 * X[i] + 0.5 * X[nb].mean(0)
        X = Y
    return X


def draw_onto(skin, trees, mask, passes=(40, 20, 8, 3, 1), reach=0.10):
    """Move the skin's vertices onto the anatomy (`trees`: per GROUPS entry; each vertex onto its
    own group's, by its dominant bone), weighted by `mask`, the displacement field smoothed over
    the mesh each pass (fewer iterations each time: coarse to fine, so nothing folds)."""
    F = [tuple(p.vertices) for p in skin.data.polygons]
    M = mean_operator(len(skin.data.vertices), F)
    grp = [bone_group(n) for n in D.dominant(skin)]
    for it in passes:
        P = S.verts(skin)
        Dm = np.zeros_like(P)
        for i, p in enumerate(P):
            if mask[i] <= 0:
                continue
            hit = trees[grp[i]].find_nearest(Vector(p), reach)
            if hit[0] is None:
                continue
            Dm[i] = np.array(hit[0]) - p
        Dm = smooth_field(M, Dm, it)
        S.set_verts(skin, P + Dm * mask[:, None])
    return skin


# ---- the face -----------------------------------------------------------------------------------


def bust_target(J):
    """Nick Scott's African Male Bust in the fighter's head space: turned to face -Y, scaled so
    its eyes are as far apart as the fighter's, its eyeballs' centres on the fighter's eye joints.
    {P, F, UV, loops, image, normal_image, eyes, tree}."""
    meshes = load_static(os.path.join(SRC, "bust", "scene.gltf"))
    head = next(m for m in meshes if m["name"].startswith("head"))
    eyes = {s: next(m for m in meshes if m["name"].startswith(f"eye_{s}"))["P"].mean(0) for s in "LR"}
    P = head["P"].copy()
    eL, eR = eyes["L"], eyes["R"]
    mid = (eL + eR) / 2
    # Forward: from the head's centre (its bounding box, upper half) through the eyes.
    top = P[P[:, 2] > mid[2] - 0.5 * np.ptp(P[:, 2]) * 0.3]
    c = (top.min(0) + top.max(0)) / 2
    fwd = mid - c
    fwd[2] = 0
    fwd /= np.linalg.norm(fwd)
    ang = np.arctan2(fwd[0], -fwd[1])  # rotate so fwd -> -Y
    ca, sa = np.cos(ang), np.sin(ang)
    Rz = np.array([[ca, -sa, 0], [sa, ca, 0], [0, 0, 1]])
    if (Rz @ fwd)[1] > -0.99:
        Rz = Rz.T
    tgtL, tgtR = J["CC_Base_L_Eye"], J["CC_Base_R_Eye"]
    # Its left eye must land on his left (+X).
    if (Rz @ (eL - eR))[0] < 0:
        eL, eR = eR, eL
    s = np.linalg.norm(tgtL - tgtR) / np.linalg.norm(eL - eR)
    tm = (tgtL + tgtR) / 2
    X = lambda Q: (Q - mid) @ Rz.T * s + tm
    out = dict(head)
    out["P"] = X(P)
    out["eyes"] = {"L": X(eL), "R": X(eR)}
    out["eye_meshes"] = []
    for m in meshes:
        if m["name"].startswith("eye_"):
            e = dict(m)
            e["P"] = X(m["P"])
            out["eye_meshes"].append(e)
    out["scale"] = s
    out["z_floor"] = out["P"][:, 2].min()
    return out


def fit_bust(bust, skin, J, iters=12):
    """Refine the bust's placement on the fighter's head: scale about the eyes' midpoint and a
    shift in Y and Z (not X: both are symmetrical) that bring the bust's face, brow and skull
    nearest the fighter's (least squares on closest points; the mouth and the ears left out:
    the fighter's lips are puckered and the ears differ). The bust's eyes move with it, so the
    fighter's eyeballs are replaced by the bust's own."""
    P = S.verts(skin)
    part = D.part_of_faces(skin)
    headv = np.zeros(len(P), bool)
    for p, k in zip(skin.data.polygons, part):
        if k == "head":
            headv[list(p.vertices)] = True
    eL, eR = J["CC_Base_L_Eye"], J["CC_Base_R_Eye"]
    mid = (eL + eR) / 2
    sel = headv & (P[:, 2] > mid[2] - 0.035) & (np.abs(P[:, 0]) < np.abs(eL[0]) + 0.05)
    Q = P[sel]
    Bp = bust["P"]
    for _ in range(iters):
        tree = tree_of(Bp, bust["F"])
        H = np.array([tree.find_nearest(Vector(q), 0.1)[0] or q for q in Q], float)
        # Solve q ~ mid + k * (h - mid) + t  (t = (0, ty, tz)) for k, ty, tz.
        a = H - mid
        b = Q - mid
        Am = np.zeros((len(Q) * 2, 3))
        bv = np.zeros(len(Q) * 2)
        Am[0::2, 0], Am[0::2, 1], bv[0::2] = a[:, 1], 1, b[:, 1]
        Am[1::2, 0], Am[1::2, 2], bv[1::2] = a[:, 2], 1, b[:, 2]
        k, ty, tz = np.linalg.lstsq(Am, bv, rcond=None)[0]
        k = np.clip(k, 0.9, 1.15)
        T = lambda X: mid + k * (X - mid) + np.array([0, ty, tz])
        Bp = T(Bp)
        bust["eyes"] = {s_: T(v) for s_, v in bust["eyes"].items()}
        for e in bust["eye_meshes"]:
            e["P"] = T(e["P"])
        if abs(k - 1) < 1e-3 and abs(ty) < 2e-4 and abs(tz) < 2e-4:
            break
    bust["P"] = Bp
    bust["z_floor"] = Bp[:, 2].min()
    # The neck's cut ring and the plate under it are not part of the surface to draw onto.
    keep = [f for f in bust["F"] if Bp[list(f), 2].min() > bust["z_floor"] + 0.004]
    bust["tree"] = tree_of(Bp, keep)
    return bust


def boundary_loops(o):
    """The object's open boundaries as ordered vertex loops (longest first)."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    adj = {}
    for e in bm.edges:
        if e.is_boundary:
            a, b = e.verts[0].index, e.verts[1].index
            adj.setdefault(a, []).append(b)
            adj.setdefault(b, []).append(a)
    bm.free()
    seen, loops = set(), []
    for v in adj:
        if v in seen:
            continue
        loop, prev, cur = [v], None, v
        seen.add(v)
        while True:
            nxt = [x for x in adj[cur] if x != prev and x not in seen]
            if not nxt:
                break
            prev, cur = cur, nxt[0]
            loop.append(cur)
            seen.add(cur)
        loops.append(loop)
    return sorted(loops, key=len, reverse=True)


def bust_object(bust):
    """The bust's head as an object with its own UVs and a `part-face` material (its maps), its
    flat cap under the neck removed (the open neck ring is bridged to the body)."""
    P, F = bust["P"], bust["F"]
    zf = bust["z_floor"]
    keep = []
    for fi, f in enumerate(F):
        Q = P[list(f)]
        n = np.cross(Q[1] - Q[0], Q[2] - Q[0])
        n /= max(np.linalg.norm(n), 1e-12)
        cap = Q[:, 2].max() < zf + 0.012 and abs(n[2]) > 0.8
        keep.append(not cap)
    keep = np.array(keep)
    o = G.obj_from("src-face", P, [F[i] for i in np.nonzero(keep)[0]])
    luv, _ = bust["UV"]
    uvl = o.data.uv_layers[0]
    flat = []
    for i in np.nonzero(keep)[0]:
        for li in bust["loops"][i]:
            flat.append(luv[li])
    uvl.data.foreach_set("uv", np.array(flat, np.float32).ravel())
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    mat = bpy.data.materials.get("part-face") or bpy.data.materials.new("part-face")
    mat["image"] = bust["image"] or ""
    mat["normal_image"] = bust["normal_image"] or ""
    o.data.materials.append(mat)
    return o


def eyes_object(bust):
    """The bust's two eyeballs (not the corneas or the lash cards: no transparency), with their
    UVs in the bust's maps, material `part-eye2`."""
    pieces = []
    for e in bust["eye_meshes"]:
        if not e["name"].startswith("eye_"):
            continue
        o = G.obj_from("src-eye-" + e["name"][4], e["P"], e["F"])
        luv, _ = e["UV"]
        uvl = o.data.uv_layers[0]
        flat = [luv[li] for loops in e["loops"] for li in loops]
        uvl.data.foreach_set("uv", np.array(flat, np.float32).ravel())
        pieces.append(o)
    o = G.join(pieces, "src-eyes")
    mat = bpy.data.materials.get("part-eye2") or bpy.data.materials.new("part-eye2")
    mat["image"] = bust["image"] or ""
    mat["normal_image"] = ""
    o.data.materials.clear()
    o.data.materials.append(mat)
    return o


def graft_head(skin, bust, J):
    """The bust's head on the fighter's body: the fighter's head and eyes removed above a line
    just under the bust's open neck, the two neck rings bridged (one closed surface, no seam to
    see through), the bridge relaxed. Returns (skin, eyes object)."""
    face = bust_object(bust)
    ring = boundary_loops(face)[0]
    R = S.verts(face)[ring]
    c = R.mean(0)
    # The cut on the fighter: per azimuth round the neck, 1.2 cm under the bust's ring.
    az_r = np.arctan2(R[:, 0] - c[0], -(R[:, 1] - c[1]))
    order = np.argsort(az_r)
    az_s, z_s = az_r[order], R[order, 2]
    az_s = np.concatenate([az_s - 2 * np.pi, az_s, az_s + 2 * np.pi])
    z_s = np.concatenate([z_s, z_s, z_s])
    P = S.verts(skin)
    part = D.part_of_faces(skin)
    az = np.arctan2(P[:, 0] - c[0], -(P[:, 1] - c[1]))
    zcut = np.interp(az, az_s, z_s) - 0.012
    above = P[:, 2] > zcut
    kill = np.array([k == "eye" or (k in ("head", "body") and above[list(p.vertices)].all())
                     for p, k in zip(skin.data.polygons, part)])
    G.delete_faces(skin, kill)
    bm = bmesh.new()
    bm.from_mesh(skin.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(skin.data)
    bm.free()
    # The bust's neck flared out to the body's neck ring (a heavyweight's neck is thicker than the
    # bust's; a short bridge between them left a ledge), fading out 7 cm up.
    zn = J["CC_Base_NeckTwist01"][2]
    sring = [l for l in boundary_loops(skin) if len(l) > 20 and abs(S.verts(skin)[l][:, 2].mean() - c[2]) < 0.08]
    SR = S.verts(skin)[sring[0]]
    cs = SR.mean(0)
    def polar(Q, cc):
        return np.arctan2(Q[:, 0] - cc[0], -(Q[:, 1] - cc[1])), np.hypot(Q[:, 0] - cc[0], Q[:, 1] - cc[1])
    def periodic(az, val):
        o = np.argsort(az)
        a, v = az[o], val[o]
        return np.concatenate([a - 2 * np.pi, a, a + 2 * np.pi]), np.concatenate([v, v, v])
    a_s, r_s = polar(SR, cs)
    a_b, r_b = polar(R, c)
    ps, pb = periodic(a_s, r_s), periodic(a_b, r_b)
    pz = periodic(a_b, R[:, 2])
    FP = S.verts(face)
    fa, fr = polar(FP, c)
    zb = np.interp(fa, *pz)
    w = np.clip(1 - (FP[:, 2] - zb) / 0.07, 0, 1)
    w = w * w * (3 - 2 * w)
    target_r = np.interp(fa, *ps) * 1.0
    gain = np.interp(fa, *pb)
    newr = fr + w * (target_r - gain)
    centre = c[:2] + (cs[:2] - c[:2]) * w[:, None]
    FP2 = FP.copy()
    FP2[:, 0] = centre[:, 0] + np.sin(fa) * newr
    FP2[:, 1] = centre[:, 1] - np.cos(fa) * newr
    S.set_verts(face, FP2)
    nf = len(skin.data.polygons)
    joined = G.join([skin, face], skin.name)
    # Bridge the fighter's new neck ring and the bust's.
    bm = bmesh.new()
    bm.from_mesh(joined.data)
    bm.verts.ensure_lookup_table()
    edges = [e for e in bm.edges if e.is_boundary and min(v.co.z for v in e.verts) > zn - 0.12
             and max(v.co.z for v in e.verts) < c[2] + 0.12 and all(abs(v.co.x) < 0.12 for v in e.verts)]
    res = bmesh.ops.bridge_loops(bm, edges=edges, use_pairs=False, twist_offset=0)
    bridge = {v.index for f in res["faces"] for v in f.verts}
    bm.to_mesh(joined.data)
    bm.free()
    joined.data.update()
    # The new faces: their own part ("bridge"), UV'd and painted in champion_tex.
    mat = bpy.data.materials.get("part-bridge") or bpy.data.materials.new("part-bridge")
    if "part-bridge" not in joined.data.materials:
        joined.data.materials.append(mat)
    mi = list(joined.data.materials).index(joined.data.materials["part-bridge"])
    for p in joined.data.polygons[len(joined.data.polygons) - len(res["faces"]):]:
        p.material_index = mi
    mask = np.zeros(len(joined.data.vertices), bool)
    mask[list(bridge)] = True
    G.smooth(joined, 6, 0.5, mask=mask, keep_boundary=False)
    eyes = eyes_object(bust)
    return joined, eyes


# ---- the whole body ------------------------------------------------------------------------------


def fill_weights(skin, full, allowed):
    """Weights for the vertices that have none (the bust's head and the neck's bridge): the
    fighter's own there (`full`, his skin before the graft; nearest face), only `allowed` bones."""
    names = {g.index: g.name for g in skin.vertex_groups}
    empty = np.array([not any(g.weight > 0 for g in v.groups) for v in skin.data.vertices])
    if not empty.any():
        return 0
    tmp = skin.copy()
    tmp.data = skin.data.copy()
    G.link(tmp)
    G.weights_from(tmp, full, smooth_iters=2, only=allowed)
    tn = {g.index: g.name for g in tmp.vertex_groups}
    for vi in np.nonzero(empty)[0]:
        for g in tmp.data.vertices[int(vi)].groups:
            if g.weight <= 0:
                continue
            n = tn[g.group]
            vg = skin.vertex_groups.get(n) or skin.vertex_groups.new(name=n)
            vg.add([int(vi)], g.weight, "REPLACE")
    bpy.data.objects.remove(tmp)
    return int(empty.sum())


HEAD_AND_NECK = ("Head", "Neck", "Jaw", "Facial", "Eye", "Teeth", "Tongue", "Spine02")


def build(fighter):
    """The Champion's body in the fighter's bind space: (skin, eyes, Lc, J, anatomy). The skin
    carries the fighter's weights (the bust and the bridge take his head's and neck's)."""
    import mad_joker_body as MB
    import sakura_body as SB
    B, parts = MB.load(fighter)
    J = MB.joints(B)
    Lc = SB.cc_landmarks(B, parts)
    skin = D.skin_union(SB.source_objects(parts))
    for o in list(bpy.data.objects):  # the nails (the fingers' own texture shows them)
        if o.name.startswith("src-") and o != skin:
            bpy.data.objects.remove(o)
    A = anatomy_target(Lc)
    draw_onto(skin, group_trees(A), body_mask(skin, Lc))
    full = skin.copy()
    full.data = skin.data.copy()
    full.name = "src-skin-prehead"
    G.link(full)
    bust = bust_target(J)
    fit_bust(bust, skin, J)
    skin, eyes = graft_head(skin, bust, J)
    n = fill_weights(skin, full, lambda nm: D.has(nm, HEAD_AND_NECK))
    bpy.data.objects.remove(full)
    G.rigid(eyes, {"Head": 1.0})
    return skin, eyes, Lc, J, A, bust


def heavyweight(skin, Lc, J):
    """The heavyweight's bulk over the anatomy's athletic build: heavier arms (upper arm 12 %,
    forearm 12 %: Mad Joker's bulk, from each segment's axis) and a thick boxer's neck (out from
    its axis, 18 % across and 8 % front to back at the middle, faded into the jaw above and the
    traps below; the face is left as it is)."""
    import mad_joker_design as MD
    MD.bulk_arms(skin, Lc, upper=1.12, fore=1.12)
    P = S.verts(skin)
    zn = Lc["Neck"][2]
    z0, z1, z2, z3 = zn - 0.07, zn - 0.01, zn + 0.045, zn + 0.085
    z = P[:, 2]
    up = np.clip((z - z0) / (z1 - z0), 0, 1)
    down = np.clip((z3 - z) / (z3 - z2), 0, 1)
    w = up * down
    w = w * w * (3 - 2 * w)
    c = np.array([0.0, Lc["Neck"][1] + 0.01])
    d = P[:, :2] - c
    r = np.linalg.norm(d, axis=1)
    w *= np.clip((0.16 - r) / 0.04, 0, 1)  # the neck only, not the shoulders
    # Under the chin: the jaw's front stays (the beard covers the throat's line).
    front = np.clip((-d[:, 1] - 0.02) / 0.03, 0, 1) * np.clip((z - (zn + 0.02)) / 0.02, 0, 1)
    w *= 1 - front
    out = P.copy()
    out[:, 0] = c[0] + d[:, 0] * (1 + 0.18 * w)
    out[:, 1] = c[1] + d[:, 1] * (1 + 0.08 * w)
    S.set_verts(skin, out)
    G.smooth(skin, 2, 0.3, mask=w > 0.01, keep_boundary=True)
