"""
Sakura Rogue's body (sakura.py): the CC4 female base (Anna, `sources/anna`) fitted to the game's
own skeletons, which never change.

Anna's mesh is read in its bind pose straight from the glTF (gltfnp: the file's node rest pose is
not its bind pose) with its own skin weights. Each of her bones gets an affine map from her joint
landmarks onto the rig's (`segment`: the bone's axis rotated onto the rig bone's, stretched along
it only, so limbs keep their girth), the head rigid; every vertex moves by her own weights' blend
of those maps (linear blend skinning from her bind pose to the rig's), then takes the same weights
renamed to the rig's bones. So the arms go from her A pose to the Police's T, the fingers onto the
Terrorist's three chains (thumb; index and middle; ring and little), and every garment built from
this body later deforms exactly as the skin under it.
"""
import bpy, bmesh, os, re
import numpy as np
from mathutils import Vector

import skinlib as S
from gltfnp import Gltf

CM = 0.01
PARTS = {  # material -> part
    "Std_Skin_Head": "head", "Std_Skin_Body": "body", "Std_Skin_Arm": "arm", "Std_Skin_Leg": "leg",
    "Std_Eye_L": "eye", "Std_Eye_R": "eye", "Std_Nails": "nails",
}
FINGERS = ("Thumb", "Index", "Mid", "Ring", "Pinky")
GAME_FINGER = {"Thumb": "Thumb", "Index": "Index", "Mid": "Middle", "Ring": "Ring", "Pinky": "Pinky"}
T_CHAIN = {"Thumb": 1, "Index": 2, "Mid": 2, "Ring": 3, "Pinky": 3}  # Terrorist's finger chains


def load(path):
    G = Gltf(path)
    B = {n: m.copy() for n, m in G.bind_skeleton().items()}
    for m in B.values():
        m[:3, 3] *= CM
    names = G.joint_names()
    parts = []
    for d in G.primitives():
        part = PARTS.get(d["matname"])
        if not part:
            continue
        d["part"] = part
        d["P"] = d["P"] * CM
        d["image"] = G.image_of(d["material"])
        d["normal_image"] = G.image_of(d["material"], "normalTexture")
        d["names"] = names
        parts.append(d)
    return B, parts


def cc_landmarks(B, parts):
    J = {n: m[:3, 3] for n, m in B.items()}
    L = {"Hips": J["CC_Base_Pelvis"], "Neck": J["CC_Base_NeckTwist01"], "Head": J["CC_Base_Head"]}
    head = np.concatenate([p["P"] for p in parts if p["part"] == "head"])
    L["HeadTop"] = np.array([L["Head"][0], L["Head"][1], head[:, 2].max()])
    for s, side in (("L", "Left"), ("R", "Right")):
        c = lambda n: J[f"CC_Base_{s}_{n}"]
        L[side + "Shoulder"] = c("Clavicle")
        L[side + "Arm"] = c("UpperarmTwist01")
        L[side + "ForeArm"] = c("ElbowShareBone")
        L[side + "Hand"] = c("Hand")
        for f in FINGERS:
            for k in (1, 2, 3):
                L[f"{side}F{f}{k}"] = c(f"{f}{k}")
            L[f"{side}F{f}4"] = c(f"{f}3") + (c(f"{f}3") - c(f"{f}2")) * 0.85  # the tip
        L[side + "UpLeg"] = c("ThighTwist01")
        L[side + "Leg"] = c("KneeShareBone")
        L[side + "Foot"] = c("Foot")
        toes = np.array([c(t) for t in ("BigToe1", "IndexToe1", "MidToe1", "RingToe1", "PinkyToe1")])
        L[side + "ToeBase"] = toes.mean(0) + np.array([0, 0.012, 0.008])
    return L


def game_landmarks(rig):
    J = S.bone_heads(rig)
    L = {k: J[k] for k in ("Hips", "Neck", "Head", "HeadTop_End")}
    L["HeadTop"] = L.pop("HeadTop_End")
    police = "LeftHandIndex1" in J
    for side in ("Left", "Right"):
        for k in ("Shoulder", "Arm", "ForeArm", "Hand", "UpLeg", "Leg", "Foot", "ToeBase"):
            L[side + k] = J[side + k]
        if police:
            for f in FINGERS:
                g = f"{side}Hand{GAME_FINGER[f]}"
                for k in (1, 2, 3):
                    L[f"{side}F{f}{k}"] = J[f"{g}{k}"]
                L[f"{side}F{f}4"] = J[f"{g}3"] + (J[f"{g}3"] - J[f"{g}2"]) * 0.85
        else:
            sl = side.lower()
            for c in (1, 2, 3):
                ch = [J[f"arm {sl} finger {c}{x}"] for x in "abc"]
                L[f"{side}C{c}"] = ch + [ch[2] + (ch[2] - ch[1]) * 0.85]
    return L, police


def rotation_frame(u, v):
    u = u / np.linalg.norm(u)
    v = v - (v @ u) * u
    v = v / np.linalg.norm(v)
    return np.stack([u, v, np.cross(u, v)], 1)


def segment(sa, sb, ta, tb, R=None):
    """sa->ta, the axis sb-sa onto tb-ta, stretched along it only; R: a rotation to apply first."""
    R0 = np.eye(3) if R is None else R
    ds = R0 @ (sb - sa)
    dt = tb - ta
    Rm = S.rotation_between(ds, dt)
    k = np.linalg.norm(dt) / np.linalg.norm(ds)
    u = ds / np.linalg.norm(ds)
    A = Rm @ (np.eye(3) + (k - 1) * np.outer(u, u)) @ R0
    return A, ta - A @ sa


def frame(sa, sb, sc, ta, tb, tc):
    """sa->ta with the frame (b-a, c-a) onto the target's; stretched along b-a."""
    Rs, Rt = rotation_frame(sb - sa, sc - sa), rotation_frame(tb - ta, tc - ta)
    R = Rt @ Rs.T
    k = np.linalg.norm(tb - ta) / np.linalg.norm(sb - sa)
    u = (sb - sa) / np.linalg.norm(sb - sa)
    A = R @ (np.eye(3) + (k - 1) * np.outer(u, u))
    return A, ta - A @ sa


def bone_maps(Lc, Lg, police):
    """CC bone name -> (A, t). Unlisted bones fall back to their nearest listed parent's."""
    M = {}
    torso = segment(Lc["Hips"], Lc["Neck"], Lg["Hips"], Lg["Neck"])
    neck = segment(Lc["Neck"], Lc["Head"], Lg["Neck"], Lg["Head"])
    Rn = S.rotation_between(Lc["Head"] - Lc["Neck"], Lg["Head"] - Lg["Neck"])
    head = (Rn, Lg["Head"] - Rn @ Lc["Head"])  # rigid: the face keeps its size
    for n in ("Hip", "Pelvis", "Waist", "Spine01", "Spine02", "L_RibsTwist", "R_RibsTwist", "L_Breast", "R_Breast"):
        M[n] = torso
    M["NeckTwist01"] = M["NeckTwist02"] = neck
    for n in ("Head", "FacialBone", "JawRoot", "UpperJaw", "Teeth01", "Teeth02", "Tongue01", "Tongue02",
              "Tongue03", "L_Eye", "R_Eye"):
        M[n] = head
    for s, side in (("L", "Left"), ("R", "Right")):
        g = lambda k: Lg[side + k]
        c = lambda k: Lc[side + k]
        M[f"{s}_Clavicle"] = segment(c("Shoulder"), c("Arm"), g("Shoulder"), g("Arm"))
        up = segment(c("Arm"), c("ForeArm"), g("Arm"), g("ForeArm"))
        for n in ("Upperarm", "UpperarmTwist01", "UpperarmTwist02"):
            M[f"{s}_{n}"] = up
        fa = segment(c("ForeArm"), c("Hand"), g("ForeArm"), g("Hand"))
        for n in ("Forearm", "ForearmTwist01", "ForearmTwist02", "ElbowShareBone"):
            M[f"{s}_{n}"] = fa
        # The hand: wrist to the knuckles' middle, across index to little knuckle.
        ck = (c("FIndex1") + c("FMid1") + c("FRing1") + c("FPinky1")) / 4
        if police:
            gk = (g("FIndex1") + g("FMid1") + g("FRing1") + g("FPinky1")) / 4
            hand = frame_across(c("Hand"), ck, c("FIndex1"), c("FPinky1"), g("Hand"), gk, g("FIndex1"), g("FPinky1"))
        else:
            C2, C3 = Lg[side + "C2"], Lg[side + "C3"]
            gk = (C2[0] + C3[0]) / 2
            hand = frame_across(c("Hand"), ck, c("FIndex1"), c("FPinky1"), g("Hand"), gk, C2[0], C3[0])
        M[f"{s}_Hand"] = hand
        U, _, Vt = np.linalg.svd(hand[0])
        Rh = U @ Vt
        for f in FINGERS:
            if police:
                tj = [g(f"F{f}{k}") for k in (1, 2, 3, 4)]
            else:
                ch = Lg[f"{side}C{T_CHAIN[f]}"]
                # The chain's line, moved across to this finger's own knuckle (two fingers per
                # chain stay side by side).
                if f == "Thumb":
                    off = np.zeros(3)
                else:
                    pair = ("Index", "Mid") if T_CHAIN[f] == 2 else ("Ring", "Pinky")
                    mid = sum(hand[0] @ c(f"F{p}1") + hand[1] for p in pair) / 2
                    off = (hand[0] @ c(f"F{f}1") + hand[1]) - mid
                tj = [p + off for p in ch]
            sj = [c(f"F{f}{k}") for k in (1, 2, 3, 4)]
            for k in (1, 2, 3):
                M[f"{s}_{f}{k}"] = segment(sj[k - 1], sj[k], tj[k - 1], tj[k], R=Rh)
        th = segment(c("UpLeg"), c("Leg"), g("UpLeg"), g("Leg"))
        for n in ("Thigh", "ThighTwist01", "ThighTwist02"):
            M[f"{s}_{n}"] = th
        cf = segment(c("Leg"), c("Foot"), g("Leg"), g("Foot"))
        for n in ("Calf", "CalfTwist01", "CalfTwist02", "KneeShareBone"):
            M[f"{s}_{n}"] = cf
        # Flat: the sole stays level (the boots, fitted on the rig's own feet, replace them).
        flat = lambda v: v * np.array([1, 1, 0])
        foot = frame_across(c("Foot"), c("Foot") + flat(c("ToeBase") - c("Foot")), c("Foot"),
                            c("Foot") + np.array([0, 0, 1.0]), g("Foot"),
                            g("Foot") + flat(g("ToeBase") - g("Foot")), g("Foot"), g("Foot") + np.array([0, 0, 1.0]))
        for n in ("Foot", "ToeBase", "ToeBaseShareBone", "BigToe1", "IndexToe1", "MidToe1", "RingToe1", "PinkyToe1"):
            M[f"{s}_{n}"] = foot
    return M


def frame_across(sa, sb, sc0, sc1, ta, tb, tc0, tc1):
    """Like frame, the second axis given as a direction (c1 - c0) on each side."""
    return frame(sa, sb, sa + (sc1 - sc0), ta, tb, ta + (tc1 - tc0))


def game_bone(cc, police):
    """CC bone (without CC_Base_) -> the rig's bone for its weights."""
    if cc in ("Hip", "Pelvis", "BoneRoot", "_rootJoint"):
        return "Hips"
    if cc == "Waist":
        return "Spine"
    if cc == "Spine01":
        return "Spine1"
    if cc in ("Spine02",) or re.match(r"[LR]_(RibsTwist|Breast)$", cc):
        return "Spine2"
    if cc == "NeckTwist01":
        return "Neck"
    if cc == "NeckTwist02":
        return "Neck1" if police else "Neck"
    if cc in ("Head", "FacialBone", "JawRoot", "UpperJaw") or re.match(r"(Teeth|Tongue)\d+$|[LR]_Eye$", cc):
        return "Head"
    m = re.match(r"([LR])_(\w+)$", cc)
    side, b = ("Left" if m.group(1) == "L" else "Right"), m.group(2)
    sl = side.lower()
    if b == "Clavicle":
        return side + "Shoulder"
    if b.startswith("Upperarm"):
        return side + "Arm"
    if b in ("Forearm", "ForearmTwist01", "ElbowShareBone"):
        return side + "ForeArm"
    if b == "ForearmTwist02":
        return side + "ForeArm" if police else f"arm {sl} fix forearm 1"
    if b == "Hand":
        return side + "Hand"
    f = re.match(r"(Thumb|Index|Mid|Ring|Pinky)(\d)$", b)
    if f:
        if police:
            return f"{side}Hand{GAME_FINGER[f.group(1)]}{f.group(2)}"
        return f"arm {sl} finger {T_CHAIN[f.group(1)]}{'abc'[int(f.group(2)) - 1]}"
    if b.startswith("Thigh"):
        return side + "UpLeg"
    if b.startswith("Calf") or b == "KneeShareBone":
        return side + "Leg"
    if b in ("Foot", "ToeBaseShareBone"):
        return side + "Foot"
    if b == "ToeBase" or b.endswith("Toe1"):
        return side + "ToeBase"
    raise KeyError(cc)


def short(n):
    return n.replace("CC_Base_", "")


def link(o):
    bpy.context.scene.collection.objects.link(o)
    return o


def mesh_object(name, P, I, UV=None, loops_uv=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(p) for p in P], [], [tuple(t) for t in I])
    me.update()
    uv = me.uv_layers.new(name="UVMap")
    if loops_uv is not None:
        uv.data.foreach_set("uv", np.asarray(loops_uv, float).ravel())
    elif UV is not None:
        loops = np.empty(len(me.loops), int)
        me.loops.foreach_get("vertex_index", loops)
        uv.data.foreach_set("uv", np.asarray(UV, float)[loops].ravel())
    for p in me.polygons:
        p.use_smooth = True
    return link(bpy.data.objects.new(name, me))


def source_objects(parts):
    """Anna's parts in her bind pose (metres), one object each, vertex groups = her bones."""
    out = []
    for d in parts:
        UV = d["UV"].copy()
        UV[:, 0] -= np.floor(UV[:, 0].min())  # CC parts sit in UDIM tiles (body 1, arm 2, leg 3)
        UV[:, 1] = 1 - UV[:, 1]
        o = mesh_object(f"src-{d['part']}-{d['matname']}", d["P"], d["I"], UV)
        names = [short(n) for n in d["names"]]
        idx = {}
        for k in range(4):
            j, w = d["J"][:, k], d["W"][:, k]
            for vi in np.nonzero(w > 1e-4)[0]:
                n = names[j[vi]]
                g = idx.get(n) or o.vertex_groups.new(name=n)
                idx[n] = g
                g.add([int(vi)], float(w[vi]), "ADD")
        o["part"] = d["part"]
        o["image"] = d["image"] or ""
        o["normal_image"] = d["normal_image"] or ""
        out.append(o)
    return out


def influences(o, limit=8):
    """(n, limit) group indices and weights (normalised) of a mesh object."""
    n = len(o.data.vertices)
    G = np.zeros((n, limit), int)
    W = np.zeros((n, limit))
    for v in o.data.vertices:
        gs = sorted(((g.weight, g.group) for g in v.groups if g.weight > 1e-5), reverse=True)[:limit]
        for k, (w, g) in enumerate(gs):
            G[v.index, k] = g
            W[v.index, k] = w
    s = W.sum(1, keepdims=True)
    W = np.where(s > 0, W / np.maximum(s, 1e-9), 0)
    return G, W


def fit_points(P, G, W, gnames, M, fallback="Spine02"):
    out = np.zeros_like(P)
    for gi, gname in enumerate(gnames):
        sel = (G == gi) & (W > 0)
        rows = np.nonzero(sel.any(1))[0]
        if not len(rows):
            continue
        w = (W * sel).sum(1)[rows]
        A, t = M.get(gname, M[fallback])
        out[rows] += w[:, None] * (P[rows] @ A.T + t)
    return out


def fit_object(src, role, rig, M, police):
    """A copy of a source-space object on `rig`: moved by the bone maps, its groups renamed to
    the rig's bones (merged where several CC bones go to one)."""
    o = src.copy()
    o.data = src.data.copy()
    o.name = f"{role}-{src.name[4:] if src.name.startswith('src-') else src.name}"
    link(o)
    P = S.verts(o)
    G, W = influences(o)
    gnames = [g.name for g in o.vertex_groups]
    S.set_verts(o, fit_points(P, G, W, gnames, M))
    # Rename: rebuild groups from the dense table.
    dense = {}
    for gi, gname in enumerate(gnames):
        sel = (G == gi) & (W > 0)
        rows = np.nonzero(sel.any(1))[0]
        if len(rows):
            b = game_bone(gname, police)
            acc = dense.setdefault(b, np.zeros(len(P)))
            acc[rows] += (W * sel).sum(1)[rows]
    for g in list(o.vertex_groups):
        o.vertex_groups.remove(g)
    # At most 4 influences (glTF), the strongest, renormalised.
    names = list(dense)
    Wd = np.stack([dense[b] for b in names], 1)
    order = np.argsort(-Wd, axis=1)
    keep = np.zeros_like(Wd, bool)
    np.put_along_axis(keep, order[:, :4], True, axis=1)
    Wd = np.where(keep & (Wd > 1e-4), Wd, 0)
    Wd /= np.maximum(Wd.sum(1, keepdims=True), 1e-9)
    for bi, b in enumerate(names):
        rows = np.nonzero(Wd[:, bi] > 0)[0]
        if not len(rows):
            continue
        g = o.vertex_groups.new(name=b)
        for vi in rows:
            g.add([int(vi)], float(Wd[vi, bi]), "REPLACE")
    o.parent = rig
    o.modifiers.new("Armature", "ARMATURE").object = rig
    return o
