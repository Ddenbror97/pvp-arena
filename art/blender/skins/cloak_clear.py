"""
Azrael — Death Stalker: the cape's layers in order (owner, 2026-12-02: "the cape looks like it
have a hole in it, audit and fix aswell").

The cowl is cast onto the head and the shoulders, and the cloak was hung from the back after it
without regard to it; under both are the shirt, the plate carrier and the balaclava. Where they
overlap, at the top of the back and on the shoulders, the lower layers came through the cowl:
the balaclava's neck as a dark blob between the shoulder blades, the cloak and the shirt as
patches, and on the Police the carrier's white POLICE patch, in every pose; and the cloak cut into
the carrier. (A false-colour render of the parts shows it.)

Worse, the cowl was bound to the head out to the ends of the shoulders: in every pose the game
holds a rifle in (the head tilted, the chest turned from the hips) its shoulders came off the
body and the shirt and the carrier came out through them; and the cloak, hung stiff from the
chest, met the small of the back where the hips turn. Measured in the game's own poses
(game-poses.json, layering.py, layer_check.py), in four steps:

  1. Weights (cover_weights): the cowl round the head stays the head's; on the shoulders and the
     back it is bound like the shirt and the carrier under it (to the collarbones, not the
     arms); and the cloak's swing begins under the cowl's hem, not above it.
  2. At rest, along rays from the spine's line out through each vertex (the upper back and
     shoulders), the layers put in order, each `GAP` clear of the next:

       shirt, carrier, balaclava  <  cloak  <  cowl

     first outward (the cloak off what is under it, the cowl off everything under it), then
     inward (what is under them drawn in under them).
  3. What lies deep under the cowl (HIDE in from its open edges) and right under it at rest and
     in the poses on foot is not drawn (cull_hidden): the shirt's shoulders, the carrier's top,
     the balaclava's neck, the cloak's top there, seen by no one.
  4. In each of the game's poses, what still comes out through the cowl or the cloak drawn in
     under it, in the file, where it is bound to the body (posed_clear).

Each move is spread over its part round it, the normals of what moved made again. Everything
else in the file is kept byte for byte (glbedit.py).

  python cloak_clear.py -- <skin.glb> [<out.glb>]      (default: in place)
"""
import json
import os
import re
import sys

import bpy  # noqa: F401 (mathutils comes with it)
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import skinlib as S
import gamepose as GP
import layering as LY
from glbedit import accessor, read_glb, to_blender, to_gltf, write_glb
from legs_finish import BASE, REPO, cells_of, in_box, skin_id, weld_ids

GAP = 0.006  # between layers
NEAR = 0.05  # a layer this far beyond a vertex on its ray is not over it (an arm's sleeve)
SPREAD = 0.03  # how far a move fades out over its part
HEAD_KEEP, HEAD_FREE = 0.13, 0.19  # below the head, the cowl this near its axis stays bound to it, this far not
HEAD_FAR = 0.215  # at any height, this far out from it (past the brim) it is on the shoulders
COSMETIC = re.compile(r"^cloak_[A-Z]\d$")  # the cloak's own swinging bones (character-cloak.ts)
POSED_MAX = 0.05  # the most a vertex is drawn in for the poses
SKIP_POSES = ("death",)  # falling dead: not cleared for (the head thrown back folds the cowl)
# the poses the cowl must cover what it hides in (on foot: with the arms up on a zip line or
# under a canopy the shoulders come out from under its sides, and keep what is there)
CULL_POSES = ("idle", "aim", "run", "sprint", "strafe", "crouch", "crouch-walk", "reload", "jump")
SEEN_IN = 0.5  # (of those poses: a small triangle the rays pass between in some is not shown there)
HIDE = 0.07  # under the cowl, this far in from its open edges and covered in the poses: not drawn


def hits(tree, o, d, reach=0.5):
    """Distances along d from o of every crossing of `tree` within reach."""
    out, t = [], 0.0
    while t < reach:
        h = tree.ray_cast(Vector(o + d * t), Vector(d), reach - t)
        if h[0] is None:
            break
        t += h[3] + 1e-4
        out.append(t)
    return out


def spread(P, verts, amount, dirs):
    """Each vertex of `verts` takes the largest move (signed, along its own ray) of the moved
    vertices round it, faded with distance; returns the displacements."""
    D = np.zeros((len(P), 3))
    moved = [v for v in verts if abs(amount.get(v, 0.0)) > 1e-6]
    if not moved:
        return D
    kd = KDTree(len(moved))
    for i, v in enumerate(moved):
        kd.insert(Vector(P[v]), i)
    kd.balance()
    for v in verts:
        best = 0.0
        for _, i, dist in kd.find_range(Vector(P[v]), SPREAD):
            f = (1 - dist / SPREAD) ** 2 if dist > 0.006 else 1.0  # (the other layer: 4 mm off)
            a = amount[moved[i]] * f
            if abs(a) > abs(best):
                best = a
        D[v] = dirs[v] * best
    return D


def cover_weights(j, bin_, node, P, I, layers, J):
    """The cowl's shoulders bound to the body, the cloak's top held still under it.

    The cowl was bound to the head down onto the shoulders (all of it to the head out to the
    shoulders' ends): a nod or a turn of the head took them off the body, and the shirt's
    shoulders and the carrier came out through it. Away from the head (HEAD_KEEP to HEAD_FREE
    from it) its share of the head goes to what the shirt and the carrier under it are bound to
    (nearest vertices), but the shoulders' bones (the collarbones), not the arms: it is a cape.
    And the cloak's swing (its cloak_* bones) begins under the cowl's hem, not above it: there
    it is held to the back (its swinging share faded out from 8 cm below the hem to the hem), so
    a run or a fall does not swing its top out through the cowl."""
    att = j["meshes"][node["mesh"]]["primitives"][0]["attributes"]
    Jt = accessor(j, bin_, att["JOINTS_0"]).astype(np.int64)
    Wt = accessor(j, bin_, att["WEIGHTS_0"]).astype(np.float64)
    names = [j["nodes"][k]["name"] for k in j["skins"][node["skin"]]["joints"]]
    col = {n: k for k, n in enumerate(names)}
    cosmetic = np.array([bool(COSMETIC.match(n)) for n in names])
    Wd = np.zeros((len(P), len(names)))
    np.add.at(Wd, (np.repeat(np.arange(len(P)), 4), Jt.ravel()), Wt.ravel())
    # a cape's bones: an arm's own to its collarbone, the head's to the neck
    fold = np.eye(len(names))
    for k, n in enumerate(names):
        for side in ("Left", "Right"):
            if n.startswith(side) and any(n.startswith(side + x) for x in ("Arm", "ForeArm", "Hand")):
                fold[k] = 0.0
                fold[k, col[side + "Shoulder"]] = 1.0
        if n in ("Head", "Neck1", "Jaw", "LeftEye", "RightEye", "HeadTop_End"):
            fold[k] = 0.0
            fold[k, col["Neck"]] = 1.0
    src = np.unique(I[layers["body"]])
    kd = KDTree(len(src))
    for i, v in enumerate(src):
        kd.insert(Vector(P[v]), i)
    kd.balance()
    head = col["Head"]
    h0 = np.array(J["Head"])
    changed = {}
    for v in np.unique(I[layers["cowl"]]):
        share = Wd[v, head]
        if share <= 1e-3:
            continue
        # how far out from the head's upright axis, and how low: round the head and its face
        # (the brim stands out to 21 cm from the axis) it stays; on the shoulders, not at all
        r = np.hypot(P[v][0] - h0[0], P[v][2] - h0[2])
        low = np.clip((h0[1] + 0.04 - P[v][1]) / 0.08, 0.0, 1.0)
        f = float(max(np.clip((r - HEAD_FAR) / 0.04, 0.0, 1.0),
                      np.clip((r - HEAD_KEEP) / (HEAD_FREE - HEAD_KEEP), 0.0, 1.0) * low))
        if f <= 0:
            continue
        near = kd.find_n(Vector(P[v]), 6)
        g = np.array([1.0 / (dist + 0.005) for _, _, dist in near])
        tw = (g[:, None] * Wd[[src[i] for _, i, _ in near]]).sum(0) @ fold
        tw[cosmetic] = 0.0
        w = Wd[v].copy()
        w[head] -= share * f
        w += share * f * tw / tw.sum()
        changed[v] = w
    # the cloak under the cowl's hem: its back's lowest edge, side to side
    cw = np.unique(I[layers["cowl"]])
    back = cw[P[cw][:, 2] < J["Spine2"][2]]
    xs = np.linspace(-0.4, 0.4, 41)
    hem = np.array([P[back][np.abs(P[back][:, 0] - x) < 0.04][:, 1].min()
                    if (np.abs(P[back][:, 0] - x) < 0.04).any() else np.nan for x in xs])
    ok = ~np.isnan(hem)
    hem = np.interp(xs, xs[ok], hem[ok])
    for v in np.unique(I[layers["cloak"]]):
        y = np.interp(P[v][0], xs, hem)
        keep = float(np.clip((y - P[v][1]) / 0.08, 0.0, 1.0))  # 1 under the hem, 0 at it and up
        w = changed.get(v, Wd[v]).copy()
        swing = w[cosmetic].sum()
        if swing <= 1e-3 or keep >= 1:
            continue
        body = w.copy()
        body[cosmetic] = 0.0
        if body.sum() <= 1e-6:
            body[col["Spine2"]] = 1.0
        w[cosmetic] *= keep
        w += swing * (1 - keep) * body / body.sum()
        changed[v] = w
    J2, W2 = Jt.copy(), Wt.copy()
    for v, w in changed.items():
        top = np.argsort(-w)[:4]
        J2[v], W2[v] = top, w[top] / w[top].sum()
    return J2, W2, names, len(changed)


def cull_hidden(Pg, I, cowl, seen, under_rest, wid):
    """Triangles deep under the cowl: every corner HIDE or more in from its open edges (its hem,
    the face), and right under the cowl or out through it (so the cowl is there) at rest and in
    the poses on foot, SEEN_IN of them at least (`seen`: those triangles, a set per pose), and
    under it at rest (`under_rest`: not an arm that passes in front of it). The shirt's shoulders, the carrier's
    top, the balaclava's neck and the cloak's top there are seen by no one, and a big triangle
    of the cowl bent in a pose cuts through between its corners: not drawn, nothing comes
    through. Returns the triangles kept (a mask)."""
    count = {}
    for t in wid[I[cowl]]:
        for a, b in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
            k = (min(a, b), max(a, b))
            count[k] = count.get(k, 0) + 1
    rep = {}
    for v in np.unique(I[cowl]):
        rep.setdefault(wid[v], v)
    kd = KDTree(5 * sum(1 for n in count.values() if n == 1))
    i = 0
    for (a, b), n in count.items():
        if n == 1:
            pa, pb = Pg[rep[a]], Pg[rep[b]]
            for f in np.linspace(0, 1, 5):
                kd.insert(Vector(pa + (pb - pa) * f), i)
                i += 1
    kd.balance()
    deep = np.array([kd.find(Vector(p))[2] >= HIDE for p in Pg])
    dw = np.ones(wid.max() + 1, bool)
    np.logical_and.at(dw, wid, deep)  # (copies of a vertex alike)
    votes = np.zeros(len(I))
    for s in seen:
        votes[list(s)] += 1
    hid = votes >= SEEN_IN * len(seen)
    at_rest = np.zeros(len(I), bool)
    at_rest[list(under_rest)] = True
    hid &= at_rest
    return ~(hid & ~cowl & dw[wid[I]].all(1))


def posed_clear(Pg, I, covers, part, movable, J2, W2, names, rig, rounds=4):
    """The game's poses (game-poses.json), seen through each cover (layering.py): what it covers
    at rest drawn in, in the file, until no pose brings it out through the cover (`GAP` under it):
    the move a pose wants made through the inverse of each corner's own skinning there. Only the
    `movable` vertices move (bound to the body, not to an arm: an arm passes in front of the
    cloak's edge in one pose and behind it in the next, and no one place in the file suits both)."""
    base = {}
    for name, cov, und in covers:
        ids = np.nonzero(cov)[0]
        outer = ids[LY.outward(Pg, I[ids], Pg[np.unique(I[und])])]
        pk, behind, _ = LY.scan(Pg, I, cov, und, outer)
        base[name] = (outer, set(pk), behind)
    total = np.zeros_like(Pg)
    left = 0
    for _ in range(rounds):
        cons = {}  # vertex → [(a, c)]: its move x in the file must have a·x ≥ c (one per pose that wants it)
        left = 0
        for pose in [None] + [p for p in GP.poses(rig) if p not in SKIP_POSES]:
            if pose is None:  # (at rest too)
                Q, A = Pg + total, np.broadcast_to(np.eye(3), (len(Pg), 3, 3))
            else:
                Q, A = GP.posed(Pg + total, J2, W2, names, rig, pose)
            for name, cov, und in covers:
                outer, _pk0, behind = base[name]
                pk, _, _ = LY.scan(Q, I, cov, und, outer, Pg + total, A)
                for t, (depth, d) in pk.items():
                    if t not in behind:
                        continue
                    left += 1
                    for v in I[t]:
                        if movable[v]:
                            cons.setdefault(v, []).append((A[v].T @ d, depth + GAP))
        # each vertex's move: one that meets every pose's want at once (projections in turn)
        need = np.zeros_like(Pg)
        for v, cs in cons.items():
            x = np.zeros(3)
            for _ in range(20):
                done = True
                for a, c in cs:
                    k = a @ x
                    if k < c - 1e-5:
                        x += (c - k) * a / (a @ a)
                        done = False
                if done:
                    break
            need[v] = x
        if not left:
            break
        # each move spread over its own part round it (copies of a vertex alike), capped
        D = np.zeros_like(Pg)
        for k in np.unique(part):
            pv = np.unique(I[part == k])
            moved = pv[np.linalg.norm(need[pv], axis=1) > 1e-7]
            if not len(moved):
                continue
            kd = KDTree(len(moved))
            for i, v in enumerate(moved):
                kd.insert(Vector(Pg[v]), i)
            kd.balance()
            for v in pv[movable[pv]]:
                best = np.zeros(3)
                for _, i, dist in kd.find_range(Vector(Pg[v]), SPREAD):
                    f = (1 - dist / SPREAD) ** 2 if dist > 0.006 else 1.0
                    d = need[moved[i]] * f
                    if np.linalg.norm(d) > np.linalg.norm(best):
                        best = d
                D[v] = best
        total += D
        n = np.linalg.norm(total, axis=1, keepdims=True)
        total *= np.minimum(1.0, POSED_MAX / np.maximum(n, 1e-12))
    return total, left, base


def clear_role(j, bin_, skin, node, J):
    prim = j["meshes"][node["mesh"]]["primitives"][0]
    att = prim["attributes"]
    P = to_blender(accessor(j, bin_, att["POSITION"]).astype(np.float64))
    N = to_blender(accessor(j, bin_, att["NORMAL"]).astype(np.float64))
    UV = accessor(j, bin_, att["TEXCOORD_0"]).astype(np.float64)
    I = accessor(j, bin_, prim["indices"]).astype(np.int64).reshape(-1, 3)
    vest_from = int(node["extras"]["vestStart"]) // 3
    cells = cells_of(skin)
    cen = np.stack([UV[:, 0], 1 - UV[:, 1]], 1)[I].mean(1)
    cowl = in_box(cen, cells["hood"])
    cloak = in_box(cen, cells["cloak"]) & ~cowl
    under = (in_box(cen, cells["shirt"]) | in_box(cen, cells["vest"]) | in_box(cen, cells["headwear"])
             | (np.arange(len(I)) >= vest_from)) & ~cowl & ~cloak
    layers = {"under": under, "cloak": cloak, "cowl": cowl}
    lv = {k: np.unique(I[m]) for k, m in layers.items()}
    body = (in_box(cen, cells["shirt"]) | in_box(cen, cells["vest"]) | (np.arange(len(I)) >= vest_from)) & ~cowl & ~cloak
    Jg = {k: to_gltf(np.array([v]))[0] for k, v in J.items()}
    J2, W2, names, n_rebound = cover_weights(j, bin_, node, to_gltf(P), I, {**layers, "body": body}, Jg)
    # the rays: from the spine's line at each vertex's height, out through it (the upper back,
    # the shoulders and the neck, where the cowl is)
    sp = np.array([J[k] for k in ("Hips", "Spine", "Spine1", "Spine2", "Neck", "Head")])
    z_lo = J["Spine1"][2]
    region = np.zeros(len(P), bool)
    O = np.zeros_like(P)
    dirs = np.zeros_like(P)
    for v in np.concatenate(list(lv.values())):
        p = P[v]
        if p[2] < z_lo or abs(p[0]) > 0.32:
            continue
        o = np.array([0.0, np.interp(p[2], sp[:, 2], sp[:, 1]), p[2]])
        d = p - o
        n = np.linalg.norm(d)
        if n < 0.02:
            continue
        region[v] = True
        O[v], dirs[v] = o, d / n

    def trees(Pc):
        return {k: BVHTree.FromPolygons([tuple(x) for x in Pc], [tuple(t) for t in I[m]]) for k, m in layers.items()}

    def dist(v, Pc):
        return float(np.linalg.norm(Pc[v] - O[v]))

    total = np.zeros_like(P)
    report = {}
    # 1. outward: the cloak off what is under it, the cowl off both
    Pc = P.copy()
    for layer, below in (("cloak", ("under",)), ("cowl", ("under", "cloak"))):
        T = trees(Pc)
        amount = {}
        for v in lv[layer]:
            if not region[v]:
                continue
            t = dist(v, Pc)
            outer = [h for k in below for h in hits(T[k], O[v], dirs[v]) if h < t + NEAR]
            if outer and max(outer) + GAP > t:
                amount[v] = max(outer) + GAP - t
        D = spread(Pc, [v for v in lv[layer] if region[v]], amount, dirs)
        Pc, total = Pc + D, total + D
        report[f"{layer} out"] = len(amount)
    # 2. inward: what is under the cloak or the cowl drawn in under them
    for layer, above in (("cloak", ("cowl",)), ("under", ("cowl", "cloak"))):
        T = trees(Pc)
        amount = {}
        for v in lv[layer]:
            if not region[v] or (layer == "under" and P[v][2] > J["Neck"][2] + 0.03):
                continue  # (the balaclava's face, under the hood's brim, is left as it is)
            t = dist(v, Pc)
            inner = [h for k in above for h in hits(T[k], O[v], dirs[v]) if h > t - NEAR]
            # (only a layer that comes near it: not the cowl over the far side of the head)
            inner = [h for h in inner if h < t + NEAR]
            if inner and min(inner) - GAP < t:
                amount[v] = min(inner) - GAP - t
        D = spread(Pc, [v for v in lv[layer] if region[v]], amount, dirs)
        Pc, total = Pc + D, total + D
        report[f"{layer} in"] = len(amount)
    rig = node["name"].split("-")[0]
    rest = ~cowl & ~cloak & ~under  # (the mask, the trousers, the boots: under the cloak too)
    wid, _ = weld_ids(P)
    # 3. what lies deep under the cowl, not drawn
    Pg = to_gltf(Pc)
    ids = np.nonzero(cowl)[0]
    outer = ids[LY.outward(Pg, I[ids], Pg[np.unique(I[~cowl])])]
    seen = []
    for pose in (None,) + CULL_POSES:
        Q = Pg if pose is None else GP.posed(Pg, J2, W2, names, rig, pose)[0]
        first = set()
        pk, behind, _ = LY.scan(Q, I, cowl, ~cowl, outer, first=first)
        seen.append(first | set(pk))
        if pose is None:
            under_rest = behind
    keep = cull_hidden(Pg, I, cowl, seen, under_rest, wid)
    report["hidden"] = int((~keep).sum())
    vest_from = int((keep[:vest_from]).sum())
    I, cowl, cloak, under, rest = I[keep], cowl[keep], cloak[keep], under[keep], rest[keep]
    layers = {"under": under, "cloak": cloak, "cowl": cowl}
    # 4. the game's poses: what still comes out through a cover drawn in under it
    covers = [("cowl", cowl, ~cowl), ("cloak", cloak, ~cowl & ~cloak)]
    arm = np.array([any(n.startswith(s + x) for s in ("Left", "Right") for x in ("Arm", "ForeArm", "Hand"))
                    for n in names])
    W2d = np.zeros((len(Pg), len(names)))
    np.add.at(W2d, (np.repeat(np.arange(len(Pg)), 4), J2.ravel()), W2.ravel())
    # (the shirt and the carrier, bound to the body: not an arm, nor the head's balaclava and mask)
    movable = np.zeros(len(Pg), bool)
    movable[np.unique(I[body[keep]])] = True
    movable &= W2d[:, arm].sum(1) < 0.2
    movable[np.unique(I[cowl | cloak | rest | (under & ~body[keep])])] = False
    part = np.select([cowl, cloak, under], [0, 1, 2], 3)
    T3, left, _ = posed_clear(Pg, I, covers, part, movable, J2, W2, names, rig)
    D = to_blender(T3)
    Pc, total = Pc + D, total + D
    report["posed in"] = int((np.linalg.norm(D, axis=1) > 1e-6).sum())
    report["left"] = left
    moved = np.nonzero(np.linalg.norm(total, axis=1) > 1e-6)[0]
    # normals again where anything moved (smooth across UV seams, each layer its own)
    N2 = N.copy()
    for k, m in {**layers, "rest": rest}.items():
        acc = {}
        for t in I[m]:
            a, b, c = Pc[t]
            fn = np.cross(b - a, c - a)
            for v in t:
                acc[wid[v]] = acc.get(wid[v], 0) + fn
        for v in np.intersect1d(np.unique(I[m]), moved):
            nn = acc.get(wid[v])
            if nn is not None and np.linalg.norm(nn) > 1e-12:
                N2[v] = nn / np.linalg.norm(nn)
    print(f"[{skin} {node['name']}] rebound {n_rebound} vertices; moved {len(moved)} (at most "
          f"{np.linalg.norm(total, axis=1).max():.3f} m): " + ", ".join(f"{k} {n}" for k, n in report.items()))
    node["extras"]["cloakClear"] = 1
    node["extras"]["vestStart"] = int(vest_from * 3)
    node["extras"]["triangles"] = int(len(I))
    return {att["POSITION"]: to_gltf(Pc).astype(np.float32), att["NORMAL"]: to_gltf(N2).astype(np.float32),
            att["JOINTS_0"]: J2.astype(np.uint8), att["WEIGHTS_0"]: W2.astype(np.float32),
            prim["indices"]: I.reshape(-1, 1)}


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    src = argv[0]
    dst = argv[1] if len(argv) > 1 else src
    j, bin_ = read_glb(src)
    skin = skin_id(j, src)
    replace = {}
    for n in j["nodes"]:
        if "mesh" in n and n.get("name", "").endswith("-outfit"):
            if n.get("extras", {}).get("cloakClear"):
                raise SystemExit(f"{src}: already cleared")
            role = n["name"].split("-")[0]
            S.reset()
            base = S.import_gltf(os.path.join(REPO, "public", "fps", "models", BASE[role]))
            J = S.bone_heads(next(o for o in base if o.type == "ARMATURE"))
            replace.update(clear_role(j, bin_, skin, n, J))
    sc = j["scenes"][0].get("extras", {})
    if "skin" in sc:
        info = json.loads(sc["skin"])
        for n in j["nodes"]:
            if n.get("name", "").endswith("-outfit") and "mesh" in n:
                role = n["name"].split("-")[0]
                info["rigs"][role]["triangles"] = n["extras"]["triangles"]
                info["rigs"][role]["vestStart"] = n["extras"]["vestStart"]
        sc["skin"] = json.dumps(info)
    write_glb(dst, j, bin_, replace)
    print("WROTE", dst)


if __name__ == "__main__":
    main()
