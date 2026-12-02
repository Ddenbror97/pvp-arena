"""
The trousers into the boots, the trousers' seams closed (owner, 2026-12-02, on Desert Raider and
The Enforcer: "now to those characters legs/boot", with pictures of the gap between the
trousers and the boots).

build_skin.py tucks the Gorka trousers into the boots by cutting their hems 3.5 cm under the
boots' highest point, one height for both boots and all round them; the shaft is lower at the
back and the inside, so there the cut hem ended above the boot, ragged, and the inside of the
shaft showed between the two (and it opened further when the ankle bent: the trousers followed
the shin, the boot the foot). The trousers also came apart along their seams (the inside of
each leg, the crotch, above the ankles): slits that opened when the legs moved.

This pass edits a skin's GLB in place, only the trousers (and what it adds to them), leaving every
other triangle, the textures and the skeletons byte for byte as they were:

- per boot, round its shaft, the top's height and its outer and inner radius (per angle);
- the trousers' last centimetres taken inside the shaft (their ragged hem 3 cm under the top
  all round), and bloused out over the top's edge, so no view into the boot is left;
- the trousers there on the boot's own weights (blended in over 6 cm above the top): they bend
  with the ankle as the boot does;
- the seams filled (each opening but the waist and the hems), the new triangles before the
  vest's (`vestStart` moved on: the battle royale still draws everything but the vest).

  python legs_finish.py -- <skin.glb> [<out.glb>]     (default: in place)

Check with hole_check.py (rays at the shins and thighs from all round).
"""
import json
import math
import os
import sys

import bpy  # noqa: F401 (loaded before bmesh, which needs it)
import bmesh
import numpy as np
from mathutils.kdtree import KDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import skinlib as S
import skintex as T
from glbedit import accessor, read_glb, to_blender, to_gltf, write_glb

HERE = S.HERE
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
BASE = {"police": "police-swat.glb", "terrorist": "terrorist-fighter.glb"}
ALL_SKINS = json.load(open(os.path.join(HERE, "skins.json")))

# ---- helpers ---------------------------------------------------------------------------------


def skin_id(j, path):
    """The skin's id, as build_skin.py wrote it into the scene (else the file's name)."""
    try:
        return json.loads(j["scenes"][0]["extras"]["skin"])["id"]
    except (KeyError, IndexError, ValueError):
        return os.path.basename(path).split(".")[0]


def cells_of(skin):
    cells = dict(T.CELLS)
    cells.update({k: tuple(v) for k, v in ALL_SKINS.get(skin, {}).get("cells", {}).items()})
    return cells


def in_box(c, box):
    u0, v0, u1, v1 = box
    return (c[:, 0] >= u0) & (c[:, 0] <= u1) & (c[:, 1] >= v0) & (c[:, 1] <= v1)


def weld_ids(P, tol=1e-5):
    """Each vertex's welded id (the file splits vertices at UV seams) and, per id, one vertex."""
    keys = np.round(P / tol).astype(np.int64)
    _, idx, inv = np.unique(keys, axis=0, return_index=True, return_inverse=True)
    return inv.ravel(), idx


def boundary_loops(tris):
    """Open edges of a triangle list (welded ids), grouped into connected loops."""
    count = {}
    for t in tris:
        for a, b in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
            k = (min(a, b), max(a, b))
            count[k] = count.get(k, 0) + 1
    edges = [k for k, c in count.items() if c == 1]
    adj = {}
    for e in edges:
        for v in e:
            adj.setdefault(v, []).append(e)
    seen, loops = set(), []
    for e0 in edges:
        if e0 in seen:
            continue
        comp, stack = [], [e0]
        seen.add(e0)
        while stack:
            e = stack.pop()
            comp.append(e)
            for v in e:
                for e2 in adj[v]:
                    if e2 not in seen:
                        seen.add(e2)
                        stack.append(e2)
        loops.append(comp)
    return loops


def euler_walk(lp):
    """A loop's vertices in the order of one closed walk over all its edges (Hierholzer; a loop
    that touches itself, a seam's split meeting its hem at a vertex, passes there twice).
    None when there is no such walk."""
    adj = {}
    for k, (a, b) in enumerate(lp):
        adj.setdefault(a, []).append((b, k))
        adj.setdefault(b, []).append((a, k))
    if any(len(v) % 2 for v in adj.values()):
        return None
    used = set()
    stack, out = [lp[0][0]], []
    while stack:
        v = stack[-1]
        while adj[v] and adj[v][-1][1] in used:
            adj[v].pop()
        if adj[v]:
            w, k = adj[v].pop()
            used.add(k)
            stack.append(w)
        else:
            out.append(stack.pop())
    return np.array(out[:-1]) if len(used) == len(lp) else None


def smooth_ring(r, it=2):
    for _ in range(it):
        r = (np.roll(r, 1) + 2 * r + np.roll(r, -1)) / 4
    return r


def fill_nan_circular(r):
    ok = ~np.isnan(r)
    if ok.all() or ok.sum() < 2:
        return r
    n = len(r)
    k = np.arange(n)
    return np.interp(k, np.concatenate([k[ok] - n, k[ok], k[ok] + n]), np.tile(r[ok], 3))


def weights_dict(J, W, i):
    return {int(J[i, k]): float(W[i, k]) for k in range(4) if W[i, k] > 0}


def pack_weights(d):
    top = sorted(d.items(), key=lambda kv: -kv[1])[:4]
    tot = sum(w for _, w in top) or 1.0
    j = [k for k, _ in top] + [0] * (4 - len(top))
    w = [x / tot for _, x in top] + [0.0] * (4 - len(top))
    return j, w


# ---- the pass --------------------------------------------------------------------------------


def rim_of(PB, boot_verts, J, side, nbin=48):
    """A boot's shaft: its vertical axis (through the top's middle), and per angle round it the
    top's height and the shaft's outer and inner radius just under it."""
    Q = PB[boot_verts]
    top = Q[:, 2].max()
    shaft = Q[Q[:, 2] > top - 0.05]
    c = shaft[:, :2].mean(0)
    rel = Q[:, :2] - c
    ang = np.arctan2(rel[:, 0], -rel[:, 1]) % (2 * math.pi)  # 0: the front (−y)
    rho = np.hypot(rel[:, 0], rel[:, 1])
    b = (ang / (2 * math.pi) * nbin).astype(int) % nbin
    zt = np.full(nbin, np.nan)
    ro = np.full(nbin, np.nan)
    ri = np.full(nbin, np.nan)
    high = Q[:, 2] > J[f"{side}Foot"][2] + 0.04  # the shaft, not the foot
    for k in range(nbin):
        m = (b == k) & high
        if not m.any():
            continue
        zt[k] = Q[m, 2].max()
        near = m & (Q[:, 2] > zt[k] - 0.03)
        ro[k] = rho[near].max()
        ri[k] = rho[near].min()
    zt, ro, ri = (smooth_ring(fill_nan_circular(a), 2) for a in (zt, ro, ri))
    # a single-walled shaft has its inside at its outside: the trousers stay a little in
    ri = np.minimum(ri, ro - 0.004)
    return c, zt, ro, ri


def at(arr, a):
    n = len(arr)
    x = np.linspace(0, 2 * math.pi, n + 1)
    return float(np.interp(a % (2 * math.pi), x, np.append(arr, arr[0])))


def finish_role(j, bin_, role, skin, mesh_index, node):
    prim = j["meshes"][mesh_index]["primitives"][0]
    att = prim["attributes"]
    P = accessor(j, bin_, att["POSITION"]).astype(np.float64)
    N = accessor(j, bin_, att["NORMAL"]).astype(np.float64)
    UV = accessor(j, bin_, att["TEXCOORD_0"]).astype(np.float64)
    JN = accessor(j, bin_, att["JOINTS_0"]).astype(np.int64)
    WT = accessor(j, bin_, att["WEIGHTS_0"]).astype(np.float64)
    acc_w = j["accessors"][att["WEIGHTS_0"]]
    if acc_w.get("normalized") or acc_w["componentType"] != 5126:
        raise SystemExit("normalized integer weights are not handled")
    IDX = accessor(j, bin_, prim["indices"]).astype(np.int64).reshape(-1, 3)
    vest_from = int(node["extras"].get("vestStart", IDX.size)) // 3
    PB = to_blender(P)

    S.reset()
    base = S.import_gltf(os.path.join(REPO, "public", "fps", "models", BASE[role]))
    rig = next(o for o in base if o.type == "ARMATURE")
    Jn = S.bone_heads(rig)

    cells = cells_of(skin)
    uvb = np.stack([UV[:, 0], 1 - UV[:, 1]], 1)  # Blender's v
    cen = uvb[IDX].mean(1)
    is_tr = in_box(cen, cells["trousers"])
    is_bt = in_box(cen, cells["boots"]) & ~is_tr
    is_tr[vest_from:] = False
    is_bt[vest_from:] = False
    tr_tris = IDX[is_tr]
    bt_tris = IDX[is_bt]
    wid, rep = weld_ids(P)
    tw = wid[tr_tris]
    tr_ids = np.unique(tw)
    W_pos = PB[rep].copy()  # welded positions (Blender space)

    # ---- the boots' shafts ----------------------------------------------------------------
    boot_v = np.unique(bt_tris)
    shafts = {}
    for side, sx in (("Left", 1), ("Right", -1)):
        bv = boot_v[PB[boot_v, 0] * sx > 0]
        if len(bv) < 20:
            continue
        shafts[side] = rim_of(PB, bv, Jn, side)
    if not shafts:
        print(f"[{skin} {role}] no boots found: skipped")
        return None

    # ---- the trousers' openings: waist, hems, seams ----------------------------------------
    # A hem goes round its leg (in its boot); a seam split up from it leaves the hem as a narrow,
    # tall excursion above the boot's top; anything else open below the waist is a seam.
    loops = boundary_loops(tw)
    top_z = max(float(sh[1].max()) for sh in shafts.values())
    waist_z = float(W_pos[tr_ids, 2].max())
    hem_ids, seam_loops, seam_runs = set(), [], []
    for lp in loops:
        ids = np.unique(np.array(lp).ravel())
        Z = W_pos[ids, 2]
        if Z.max() > waist_z - 0.04:
            continue  # the waist (under the shirt or the hem band)
        side = "Left" if W_pos[ids, 0].mean() > 0 else "Right"
        if side not in shafts or Z.min() > top_z + 0.03:
            seam_loops.append(lp)
            continue
        c, zt, ro, ri = shafts[side]
        seq = euler_walk(lp)
        if seq is None:
            seam_loops.append(lp)
            continue
        a_of = {v: math.atan2(W_pos[v, 0] - c[0], -(W_pos[v, 1] - c[1])) for v in seq}
        steps = np.diff([a_of[v] for v in list(seq) + [seq[0]]])
        winding = float(np.sum((steps + math.pi) % (2 * math.pi) - math.pi))
        if abs(winding) < math.pi:
            seam_loops.append(lp)  # not round the leg: a seam
            continue
        above = np.array([W_pos[v, 2] > at(zt, a_of[v]) + 0.005 for v in seq])
        if above.all():
            hem_ids.update(ids.tolist())
            continue
        k0 = int(np.argmin(above))
        seq, above = np.roll(seq, -k0), np.roll(above, -k0)
        runs, run = [], []
        for i, (v, u) in enumerate(zip(list(seq) + [seq[0]], list(above) + [False])):
            if u:
                run.append(i)
            elif run:
                runs.append(run)
                run = []
        in_run = set()
        n_seq = len(seq)
        for r in runs:
            # within a run of the hem above the boot (a ragged hem), a seam's split is where it
            # rises well above the top: each such stretch filled down to the hem either side of it
            high = [W_pos[seq[i], 2] > at(zt, a_of[seq[i]]) + 0.04 for i in r]
            sub = []
            for i, h in zip(r + [None], high + [False]):
                if h:
                    sub.append(i)
                    continue
                if len(sub) >= 2:
                    vs = [seq[k] for k in sub]
                    span = np.degrees(np.ptp(np.unwrap([a_of[v] for v in vs])))
                    if os.environ.get("LEGS_DEBUG"):
                        print(f"  split on {side}: {len(vs)} vertices, span {span:.0f}°, "
                              f"top {max(W_pos[v, 2] for v in vs):.3f}")
                    if span < 90:
                        poly = [seq[(sub[0] - 1) % n_seq]] + vs + [seq[(sub[-1] + 1) % n_seq]]
                        seen, uniq = set(), []
                        for v in poly:
                            if v not in seen:
                                seen.add(v)
                                uniq.append(v)
                        seam_runs.append(uniq)
                        in_run.update(vs)
                sub = []
        hem_ids.update(v for v in ids.tolist() if v not in in_run)

    # ---- into the boots -------------------------------------------------------------------
    moved = np.zeros(len(W_pos), bool)
    blend = {}  # welded id → (how much of the boot's weights, the boot vertex)
    bvh_boot = {}
    for side, (c, zt, ro, ri) in shafts.items():
        sx = 1 if side == "Left" else -1
        bv = boot_v[PB[boot_v, 0] * sx > 0]
        kd = KDTree(len(bv))
        for i, v in enumerate(bv):
            kd.insert(PB[v], i)
        kd.balance()
        bvh_boot[side] = (kd, bv)
        for wi in tr_ids:
            p = W_pos[wi]
            if p[0] * sx <= 0 or (p[2] > zt.max() + 0.08 and wi not in hem_ids):
                continue
            rel = p[:2] - c
            rho = math.hypot(*rel)
            if rho > 0.25:
                continue
            a = math.atan2(rel[0], -rel[1])
            z_top, r_out, r_in = at(zt, a), at(ro, a), at(ri, a)
            new_rho, new_z = rho, p[2]
            if wi in hem_ids:  # the ragged hem: all of it well inside
                new_z = min(p[2], z_top - 0.03)
                new_rho = min(rho, r_in - 0.006)
            elif p[2] < z_top - 0.006:  # inside the shaft
                new_rho = min(rho, r_in - 0.004)
            elif p[2] < z_top + 0.025:  # over the top's edge: bloused out over it
                t = (p[2] - (z_top - 0.006)) / 0.031
                new_rho = max(rho, (r_out + 0.003) * (1 - t) + rho * t) if rho < r_out + 0.003 else rho
            if new_rho != rho or new_z != p[2]:
                k = new_rho / max(rho, 1e-6)
                W_pos[wi, 0], W_pos[wi, 1] = c[0] + rel[0] * k, c[1] + rel[1] * k
                W_pos[wi, 2] = new_z
                moved[wi] = True
            # the boot's weights from 6 cm above its top down
            t = float(np.clip((z_top + 0.06 - p[2]) / 0.06, 0, 1))
            if t > 0:
                _, bi, _ = kd.find(W_pos[wi])
                blend[wi] = (t * t * (3 - 2 * t), bv[bi])

    # a light relax of what moved (never the hem: it stays inside)
    nbr = {}
    for t in tw:
        for a, b in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
            nbr.setdefault(a, set()).add(b)
            nbr.setdefault(b, set()).add(a)
    for _ in range(2):
        Q = W_pos.copy()
        for wi in np.nonzero(moved)[0]:
            if wi in hem_ids or wi not in nbr:
                continue
            Q[wi] = 0.7 * W_pos[wi] + 0.3 * W_pos[list(nbr[wi])].mean(0)
        W_pos = Q

    # ---- the seams filled -----------------------------------------------------------------
    new_faces = []  # (welded ids a, b, c)
    if seam_loops or seam_runs:
        bm = bmesh.new()
        vmap = {}
        for wi in tr_ids:
            vmap[wi] = bm.verts.new(W_pos[wi])
        for t in tw:
            try:
                bm.faces.new([vmap[x] for x in t])
            except ValueError:
                pass
        bm.edges.ensure_lookup_table()
        back = {v: k for k, v in vmap.items()}
        emap = {}
        for e in bm.edges:
            a, b = back[e.verts[0]], back[e.verts[1]]
            emap[(min(a, b), max(a, b))] = e
        for lp in seam_loops:
            edges = [emap[k] for k in lp if k in emap]
            res = bmesh.ops.holes_fill(bm, edges=edges, sides=0)
            if not res["faces"]:
                continue
            tri = bmesh.ops.triangulate(bm, faces=res["faces"])["faces"]
            for f in tri:
                new_faces.append(tuple(back[v] for v in f.verts))
        for run in seam_runs:  # an open run: its own polygon, closed by a chord across its ends
            try:
                f = bm.faces.new([vmap[x] for x in run])
            except ValueError:
                continue
            for t in bmesh.ops.triangulate(bm, faces=[f])["faces"]:
                new_faces.append(tuple(back[v] for v in t.verts))
        bm.free()

    # ---- write back -----------------------------------------------------------------------
    nP = PB.copy()
    tr_verts = np.unique(tr_tris)
    nP[tr_verts] = W_pos[wid[tr_verts]]
    JN2, WT2 = JN.copy(), WT.copy()
    for v in tr_verts:
        b = blend.get(wid[v])
        if b is None:
            continue
        t, bvx = b
        d = {k: w * (1 - t) for k, w in weights_dict(JN, WT, v).items()}
        for k, w in weights_dict(JN, WT, bvx).items():
            d[k] = d.get(k, 0.0) + w * t
        JN2[v], WT2[v] = pack_weights(d)
    # new vertices for the filled seams: each triangle its own corners, weights from the welded
    # vertex
    # The fill's texture: the cloth's next to it carried on across the seam (each new triangle's
    # UVs from an affine map of the old triangle at its first corner; a seam's two sides sit in
    # different UV islands, so interpolating theirs would smear the atlas).
    tri_of = {}
    for t_orig, t_w in zip(tr_tris, tw):
        for k in range(3):
            tri_of.setdefault(t_w[k], t_orig)

    def uv_map(ref, pts):
        A, B, C = (nP[ref[k]] for k in range(3))
        e1, e2 = B - A, C - A
        M = np.stack([e1, e2], 1)
        st = np.linalg.lstsq(M, (np.asarray(pts) - A).T, rcond=None)[0].T
        ua, ub, uc = UV[ref[0]], UV[ref[1]], UV[ref[2]]
        return ua + st[:, :1] * (ub - ua) + st[:, 1:] * (uc - ua)

    addP, addUV, addJ, addW, addT = [], [], [], [], []
    base_n = len(nP)
    for f in new_faces:
        reps = [rep[x] for x in f]
        ref = tri_of.get(f[0])
        uvs = uv_map(ref, [W_pos[x] for x in f]) if ref is not None else np.array([UV[reps[0]]] * 3)
        a, b, c = (W_pos[x] for x in f)
        n = np.cross(b - a, c - a)
        ref = N[reps].sum(0)
        ref = to_blender(ref[None])[0]
        order = (0, 1, 2) if n @ ref >= 0 else (0, 2, 1)
        start = base_n + len(addP)
        for k in order:
            addP.append(W_pos[f[k]])
            addUV.append(uvs[k])
            addJ.append(JN2[reps[k]])
            addW.append(WT2[reps[k]])
        addT.append((start, start + 1, start + 2))
    if addP:
        nP = np.concatenate([nP, np.array(addP)])
        UV2 = np.concatenate([UV, np.array(addUV)])
        JN2 = np.concatenate([JN2, np.array(addJ)])
        WT2 = np.concatenate([WT2, np.array(addW)])
    else:
        UV2 = UV
    tris = np.concatenate([IDX[:vest_from], np.array(addT, dtype=np.int64).reshape(-1, 3), IDX[vest_from:]])
    # normals: the trousers' (and the fills') again, smooth across their UV seams; the rest kept
    nN = to_blender(N)
    nN = np.concatenate([nN, np.zeros((len(nP) - len(nN), 3))])
    tw_all = list(tr_tris) + [tuple(t) for t in addT]
    acc = np.zeros((len(W_pos), 3))
    wid_all = np.concatenate([wid, np.array([wid[rep[x]] for f in new_faces for x in f], dtype=np.int64)])
    for t in tw_all:
        a, b, c = nP[t[0]], nP[t[1]], nP[t[2]]
        fn = np.cross(b - a, c - a)
        for v in t:
            acc[wid_all[v]] += fn
    upd = np.unique(np.concatenate([tr_verts, np.arange(base_n, len(nP))]))
    nn = acc[wid_all[upd]]
    ln = np.linalg.norm(nn, axis=1)
    ok = ln > 1e-12
    nN[upd[ok]] = nn[ok] / ln[ok, None]
    out = {
        att["POSITION"]: to_gltf(nP).astype(np.float32),
        att["NORMAL"]: to_gltf(nN).astype(np.float32),
        att["TEXCOORD_0"]: UV2.astype(np.float32),
        att["JOINTS_0"]: JN2,
        att["WEIGHTS_0"]: WT2.astype(np.float32),
        prim["indices"]: tris.reshape(-1, 1),
    }
    if len(nP) > 65535 and j["accessors"][prim["indices"]]["componentType"] == 5123:
        j["accessors"][prim["indices"]]["componentType"] = 5125
    node["extras"]["vestStart"] = int((vest_from + len(addT)) * 3)
    node["extras"]["triangles"] = int(len(tris))
    node["extras"]["legs"] = 1
    print(f"[{skin} {role}] hems {len(hem_ids)} vertices; moved {int(moved.sum())}; boot weights on "
          f"{len(blend)}; seams {len(seam_loops)} + {len(seam_runs)} split from a hem, filled with {len(addT)} "
          f"triangles; {len(tris)} triangles")
    return out, len(tris)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    src = argv[0]
    dst = argv[1] if len(argv) > 1 else src
    j, bin_ = read_glb(src)
    skin = skin_id(j, src)
    replace = {}
    counts = {}
    for n in j["nodes"]:
        if "mesh" not in n or not n.get("name", "").endswith("-outfit"):
            continue
        if n.get("extras", {}).get("legs"):
            raise SystemExit(f"{src}: the legs are already finished")
        role = n["name"].split("-")[0]
        r = finish_role(j, bin_, role, skin, n["mesh"], n)
        if r:
            replace.update(r[0])
            counts[role] = r[1]
    sc = j["scenes"][0].get("extras", {})
    if "skin" in sc:
        info = json.loads(sc["skin"])
        for role, tri in counts.items():
            info["rigs"][role]["triangles"] = tri
            info["rigs"][role]["vestStart"] = next(
                n["extras"]["vestStart"] for n in j["nodes"] if n.get("name") == f"{role}-outfit")
        sc["skin"] = json.dumps(info)
    write_glb(dst, j, bin_, replace)
    print("WROTE", dst)


if __name__ == "__main__":
    main()
