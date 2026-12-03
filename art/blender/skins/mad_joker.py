"""
Mad Joker (legendary, Chaos Collection): a heavily tattooed clown mercenary on the game's own
Police and Terrorist skeletons (owner's brief and reference image, 2026-12-03).

  python mad_joker.py -- <out.glb> [--fast] [--blend <file>]

1. The fighter (Jungle Jim's CC4 male base, `sources/fighter`, CC BY; no other skin uses him) is
   read in his bind pose with his own weights (mad_joker_body); the look is designed round him in
   that space (mad_joker_design): the grinning half-mask with its teeth, red nose and strap, two
   red tufts, the earrings; the tank top, camo cargo trousers with a cargo pocket, the Falcon
   battle belt with a row of red shells, the chest rig (four magazine pouches, two side pouches,
   H straps), the curb chain with three grenades, the right thigh's drop-leg pouches, the spiked
   cuff and band and the chain bracelet. Every part is a closed solid; the skin under a garment
   (and under the mask) is removed but for a margin under its edges, drawn in.
2. Everything takes his weights and is fitted to each rig by the same bone maps as Sakura Rogue
   (sakura_body), so garment and skin move together; the boots (black lace-up combat boots) are
   fitted on each rig's own feet and the trouser hems tucked into them.
3. Textures (mad_joker_tex): one atlas; the greasepaint, sockets and stubble, the tattoos
   (mad_joker_ink), the olive fingerless gloves, the tank, camo, mask and gear.
4. Export: both rigs in one GLB (`police-rig`, `terrorist-rig`, `<rig>-outfit`), as every skin;
   no vest range (a skin draws whole in the battle royale; only a looted backpack is added).
"""
import bpy, json, math, os, sys, time
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import skinlib as S
import sakura_body as SB
import sakura_geo as G
import sakura_design as D
import skintex as T
import sakura as SK
import mad_joker_body as MB
import mad_joker_design as MD
import mad_joker_tex as X

REPO = os.path.abspath(os.path.join(S.HERE, "..", "..", ".."))
BASE = {"police": "police-swat.glb", "terrorist": "terrorist-fighter.glb"}
BUDGET = {"skin": 8400, "trousers": 3200, "belt": 900, "mask": 3000, "teeth": 1100}
T0 = time.time()
FAST = "--fast" in sys.argv
ARM = D.ARM_BONES
HEADISH = D.HEAD_BONES[:5]  # Head, Facial, Jaw, Eye, Teeth (not the neck)


def log(*a):
    print(f"[mad_joker {time.time() - T0:6.1f}s]", *a, flush=True)


def spine(n):
    return D.has(n, ("Spine", "Waist", "Pelvis", "Hip")) and not D.has(n, ("Thigh",))


def hipish(n):
    return D.has(n, ("Hip", "Pelvis", "Waist", "Spine01"))


def torso_no_arms(n):
    return not D.has(n, ARM + HEADISH)


def rigid_at(o, full, allowed, fallback):
    w = {k: v for k, v in G.weights_at(full, S.verts(o).mean(0)).items() if allowed(k)}
    G.rigid(o, w or fallback)


def design():
    """The whole look in the fighter's bind space: ({name: object}, boot source, Lc)."""
    B, parts = MB.load(os.path.join(S.HERE, "sources", "fighter", "scene.gltf"))
    Lc = SB.cc_landmarks(B, parts)
    J = MB.joints(B)
    srcs = SB.source_objects(parts)
    skin = D.skin_union(srcs)
    for o in list(bpy.data.objects):  # the nails (the fingers' own texture shows them)
        if o.name.startswith("src-") and o != skin:
            bpy.data.objects.remove(o)
    MD.bulk_arms(skin, Lc)
    marks = MD.head_marks(skin, J)
    full = skin.copy()
    full.data = skin.data.copy()
    full.name = "src-skin-full"
    G.link(full)
    mask, teeth, info = MD.mask(skin, marks)
    nose = MD.nose_ball(marks, mask)
    strap = MD.mask_strap(skin, marks, info)
    tufts = MD.tufts(skin, marks)
    ears = MD.earrings(marks)
    top, top_field, _ = MD.tank_top(skin)
    pants = MD.trousers(skin, Lc, top)
    G.decimate_to(pants, BUDGET["trousers"])
    pocket = MD.cargo_pocket(pants, Lc, "Left")
    belt = MD.battle_belt(pants, Lc)
    G.decimate_to(belt, BUDGET["belt"])
    shells = MD.shell_holder(belt, Lc)
    rig = MD.chest_rig(skin, top)
    straps = [o for o in rig if "hstrap" in o.name or "adjuster" in o.name]
    chain = MD.chain(skin, top, straps + [rig[0]])
    thigh = MD.thigh_rig(pants, Lc, belt)
    wrist = MD.wrist_gear(skin, Lc)
    boot = boot_source()
    log("designed")

    # ---- weights (his bones), from the whole skin ------------------------------------------------
    for o in [top, pants] + pocket:
        G.weights_from(o, full, smooth_iters=2)
    for o in rig:
        n = o.name
        if "hstrap" in n:  # as the tank under it (over the shoulder it follows the arm as the tank does)
            G.weights_from(o, full, smooth_iters=2)
        elif n in ("src-rig", "src-rigband"):
            G.weights_from(o, full, smooth_iters=2, only=spine)
        else:  # pouches, flaps, side pouches, adjusters: rigid where they sit
            rigid_at(o, full, spine if "adjuster" not in n else torso_no_arms, {"Spine02": 1.0})
    for o in chain:
        if "grenade" in o.name:
            rigid_at(o, full, spine, {"Spine02": 1.0})
        else:
            G.weights_from(o, full, smooth_iters=2, only=lambda n: not D.has(n, HEADISH))
    G.weights_from(belt, full, smooth_iters=2, only=hipish)
    for o in shells:
        rigid_at(o, full, hipish, {"Pelvis": 1.0})
    thighish = lambda n: D.has(n, ("R_Thigh", "Pelvis"))
    for o in thigh:
        if "pouch" in o.name:
            rigid_at(o, full, lambda n: D.has(n, ("R_Thigh",)), {"R_ThighTwist01": 1.0})
        else:
            G.weights_from(o, full, smooth_iters=2, only=thighish)
    for o in wrist:
        G.weights_from(o, full, smooth_iters=1)
        G.restrict(o, lambda n: D.has(n, ("Forearm", "Hand", "Elbow")))
    for o in [mask, teeth, nose, strap, tufts] + ears:
        G.rigid(o, {"Head": 1.0})
    log("weights")

    # ---- the skin: to its budget while still closed, then cut under the garments ----------------
    skin = budget_skin(skin, top_field, Lc, info, BUDGET["skin"])
    log("skin after cuts", G.tris(skin))
    G.decimate_to(mask, BUDGET["mask"])
    G.decimate_to(teeth, BUDGET["teeth"])
    bpy.data.objects.remove(full)
    objs = {"skin": skin, "top": top, "trousers": pants, "mask": mask, "teeth": teeth, "nose": nose,
            "strap": strap, "tufts": tufts, "belt": belt, "shells": shells[1]}
    for o in ears + pocket + [shells[0]] + rig + chain + thigh + wrist:
        objs[o.name[4:]] = o
    for k, o in objs.items():
        log(f"  {k:18s} {G.tris(o):6d}")
    log("total", sum(G.tris(o) for o in objs.values()), "+ boots", 2 * G.tris(boot))
    X.build(objs, {"objects": [boot]}, Lc, J, marks, info, top_field, fast=FAST)
    log("atlas")
    # The far levels' stand-ins (UVs from the parts' own cells, so after the atlas).
    rows = np.empty(len(teeth.data.vertices), np.int32)
    teeth.data.attributes["tooth_row"].data.foreach_get("value", rows)
    objs["teethlod"] = stand_in(teeth, "src-teethlod", rows)
    objs["tuftslod"] = stand_in(tufts, "src-tuftslod", (S.verts(tufts)[:, 0] > 0).astype(np.int32))
    return objs, boot, Lc


def boot_source():
    """The lace-up combat boot (Sakura Rogue's procedural boot: one closed solid with a lined
    collar and a floor), in black with black laces. (Gulgolet's military boot, downloaded for
    this skin, has an open sole and a split heel seam: holes the owner asked not to have.)"""
    return SK.boot_source()


def cut_skin(skin, top_field, Lc, info):
    """Remove the skin under the garments, the mask and the boots, but for a margin under their
    edges; the margin drawn 2.5 mm in."""
    part = D.part_of_faces(skin)
    V = S.verts(skin)
    tv, pv = top_field(V), MD.trouser_field(V)
    vin = np.zeros(len(V), bool)
    torso = np.zeros(len(V), bool)
    legbody = np.zeros(len(V), bool)
    legs = np.zeros(len(V), bool)
    armv = np.zeros(len(V), bool)
    headv = np.zeros(len(V), bool)
    for p, k in zip(skin.data.polygons, part):
        vs = list(p.vertices)
        torso[vs] |= k in ("body", "leg", "arm")
        legbody[vs] |= k in ("leg", "body")
        legs[vs] |= k == "leg"
        armv[vs] |= k == "arm"
        headv[vs] |= k == "head"
    # (Only where the tank is: it was made of the torso's faces, not those the upper arms carry;
    # the armpit's skin stays, or you saw into him from under the arm.)
    vdom = D.dominant(skin)
    armdom = np.array([d is not None and D.has(d, ARM) for d in vdom])
    vin |= torso & (tv > 0.014) & ~armdom
    vin |= legbody & (pv > 0.045)
    vin |= legs & (V[:, 2] < 0.32)  # the shins: in the trousers and the boots (wider than the boot shaft)
    # Under the mask (its own angles round its centre), well inside its rim.
    C = info["C"]
    d = V - C
    r = np.linalg.norm(d, axis=1)
    az = np.degrees(np.arctan2(d[:, 0], -d[:, 1]))
    el = np.degrees(np.arcsin(np.clip(d[:, 2] / np.maximum(r, 1e-9), -1, 1)))
    vin |= headv & (MD.mask_field(az, el) > 7) & (d[:, 1] < 0.02)
    # Under the left cuff and the right band.
    for side, t0, t1 in (("Left", 0.765, 0.905), ("Right", 0.865, 0.915)):
        a, b = Lc[side + "ForeArm"], Lc[side + "Hand"]
        u = b - a
        t = ((V - a) @ u) / (u @ u)
        dd, _ = S.point_segment_distance(V, a, b)
        vin |= armv & (t > t0) & (t < t1) & (dd < 0.08)
    kill = np.array([all(vin[list(p.vertices)]) for p in skin.data.polygons])
    G.delete_faces(skin, kill)
    P = S.verts(skin)
    N = G.vertex_normals(skin)
    tv, pv = top_field(P), MD.trouser_field(P)
    pull = np.maximum(np.clip(tv / 0.012, 0, 1), np.clip(pv / 0.012, 0, 1)) * 0.0025
    S.set_verts(skin, P - N * pull[:, None])


def budget_skin(skin, top_field, Lc, info, target):
    """Decimate the closed skin so that what remains after the cuts is about `target`."""
    pre = target * 2
    for _ in range(4):
        trial = skin.copy()
        trial.data = skin.data.copy()
        G.link(trial)
        SK.decimate_skin(trial, pre)
        cut_skin(trial, top_field, Lc, info)
        got = G.tris(trial)
        if abs(got - target) < target * 0.03:
            bpy.data.objects.remove(skin)
            trial.name = "src-skin"
            return trial
        bpy.data.objects.remove(trial)
        pre = int(pre * target / got)
    trial = skin.copy()
    trial.data = skin.data.copy()
    G.link(trial)
    SK.decimate_skin(trial, pre)
    cut_skin(trial, top_field, Lc, info)
    bpy.data.objects.remove(skin)
    trial.name = "src-skin"
    return trial


# Straps and chains over the tank, belts and straps over the trousers: after the fit each is lifted
# clear of what it lies on (the fit moves both by nearly the same weights, but "nearly" let the
# tank's surface show through the straps in stripes: owner, "no gaps or holes").
LAYERS = (
    ("top", ("hstrap-L", "hstrap-R", "adjuster-L", "adjuster-R", "rigband", "chainlinks", "chainback"), 0.0035),
    ("trousers", ("belt", "legstrap0.3", "legstrap0.62", "dropstrap"), 0.003),
    # The chain's cord where it crosses the straps behind the neck (crouched, it came through
    # the right strap's webbing as a silver speck).
    ("hstrap-L", ("chainback", "chainlinks"), 0.003),
    ("hstrap-R", ("chainback", "chainlinks"), 0.003),
)


def lift_over(under, objs, margin, outer_only=False):
    """Every vertex of each object at least `margin` outside `under`'s surface; a vertex's lift
    shared with its neighbours (two rings), so a strap's whole section moves together."""
    from mathutils.bvhtree import BVHTree
    # (From the meshes' own coordinates, as exported: the evaluated mesh is the armature's pose.)
    # The tank is a 3 mm shell: only its outer wall counts (a strap vertex nearer the inner wall
    # was pushed the wrong way): faces looking away from the torso's line.
    UP = S.verts(under)
    polys = [tuple(p.vertices) for p in under.data.polygons]
    if outer_only:
        keep = []
        for p in under.data.polygons:
            c = UP[list(p.vertices)].mean(0)
            n = np.cross(UP[p.vertices[1]] - UP[p.vertices[0]], UP[p.vertices[2]] - UP[p.vertices[0]])
            keep.append(float(n @ (c - np.array([0.0, 0.0, c[2] - 0.15]))) > 0)
        polys = [f for f, k in zip(polys, keep) if k]
    tree = BVHTree.FromPolygons([tuple(p) for p in UP], polys)
    for o in objs:
        P = S.verts(o)
        Q, moved = S.push_out(P, tree, margin, reach=0.04)
        if not moved.any():
            continue
        lift = np.linalg.norm(Q - P, axis=1)
        nrm = np.where(moved[:, None], (Q - P) / np.maximum(lift[:, None], 1e-9), 0)
        nbr = G.neighbours(o)
        for _ in range(2):
            grow = lift.copy()
            gdir = nrm.copy()
            for i, nb in enumerate(nbr):
                if nb:
                    j = max(nb, key=lambda k: lift[k])
                    if lift[j] > grow[i]:
                        grow[i] = lift[j]
                        gdir[i] = nrm[j]
            lift, nrm = grow, gdir
        S.set_verts(o, P + nrm * lift[:, None])


# The levels of detail each part is drawn at, first to last (skin_lods.mjs; every other part:
# 0 to 3). Only small things that cover nothing leave: under the mask, the cuffs, the boots and
# the clothes the skin is cut away, so those stay at every level. The teeth and the red tufts
# (thin pieces the collapse would flatten away) give way to their stand-ins (stand_in).
LOD_RANGE = ((("teethlod", "tuftslod"), 2, 3),
             (("teeth", "tufts", "hoop", "stud", "spikes", "bracelet", "chainlinks", "adjuster"), 0, 1),
             (("grenade", "chainback", "shell", "flap", "legstrap", "dropstrap", "sidepouch"), 0, 2))


def stand_in(o, name, group):
    """A plain stand-in for a cluster of thin pieces (the teeth rows, the tufts), for the far
    levels of detail: the convex hull of each group of the object's vertices, built on those
    same vertices (so the same weights), each corner's UV its vertex's mean UV (the part's own
    cell)."""
    import bmesh
    me = o.data
    lv = np.empty(len(me.loops), np.int64)
    me.loops.foreach_get("vertex_index", lv)
    luv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers.active.data.foreach_get("uv", luv)
    uv = np.zeros((len(me.vertices), 2))
    cnt = np.zeros(len(me.vertices))
    np.add.at(uv, lv, luv.reshape(-1, 2))
    np.add.at(cnt, lv, 1)
    uv /= np.maximum(cnt, 1)[:, None]
    pieces = []
    for g in np.unique(group):
        c = o.copy()
        c.data = me.copy()
        c.name = f"{name}-{g}"
        G.link(c)
        bm = bmesh.new()
        bm.from_mesh(c.data)
        orig = bm.verts.layers.int.new("orig")
        bm.verts.ensure_lookup_table()
        for v in bm.verts:
            v[orig] = v.index
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if group[v.index] != g], context="VERTS")
        hull = bmesh.ops.convex_hull(bm, input=list(bm.verts), use_existing_faces=False)
        faces = {e for e in hull["geom"] if isinstance(e, bmesh.types.BMFace)}
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f not in faces], context="FACES_ONLY")
        edges = {e for f in faces for e in f.edges}
        bmesh.ops.delete(bm, geom=[e for e in bm.edges if e not in edges], context="EDGES")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        layer = bm.loops.layers.uv.active
        for f in bm.faces:
            for loop in f.loops:
                loop[layer].uv = uv[loop.vert[orig]]
        bm.to_mesh(c.data)
        bm.free()
        c.data.update()
        pieces.append(c)
    out = G.join(pieces, name)
    log(f"  stand-in {name}: {G.tris(out)} triangles for {G.tris(o)}")
    return out


# Over the skin's cut edges, the parts whose rim the levels of detail keep in place (the
# "_lodlock" attribute: their vertices within LOCK_RIM of a cut edge). The collapse may move
# a closed part's rim by its error; the tank's, moving off the shoulder's cut edge where the
# strap crosses behind it, opened a slit into the torso in a deep crouch (hole_check --lod 2).
LOCK_RIMS = ("top",)
LOCK_RIM = 0.006


def tag_lods(fitted):
    """Each part's levels as the "_lod" point attribute, 10 x first + last, and the rim
    vertices to keep as "_lodlock" (exported, read and removed by skin_lods.mjs)."""
    from mathutils.kdtree import KDTree
    skin = fitted["skin"]
    edges = {}
    for p in skin.data.polygons:
        for e in p.edge_keys:
            edges[e] = edges.get(e, 0) + 1
    border = sorted({v for e, n in edges.items() if n == 1 for v in e})
    P = S.verts(skin)
    kd = KDTree(len(border))
    for i, v in enumerate(border):
        kd.insert(P[v], i)
    kd.balance()
    for k, o in fitted.items():
        lock = np.zeros(len(o.data.vertices), np.float32)
        if k in LOCK_RIMS:
            for i, q in enumerate(S.verts(o)):
                if kd.find(q)[2] < LOCK_RIM:
                    lock[i] = 1
            log(f"  lod: {k} keeps {int(lock.sum())} rim vertices")
        a = o.data.attributes.get("_lodlock") or o.data.attributes.new("_lodlock", "FLOAT", "POINT")
        a.data.foreach_set("value", lock)
        first, last = next(((a, b) for keys, a, b in LOD_RANGE if any(w in k for w in keys)), (0, 3))
        a = o.data.attributes.get("_lod") or o.data.attributes.new("_lod", "FLOAT", "POINT")
        a.data.foreach_set("value", [float(10 * first + last)] * len(o.data.vertices))
        if (first, last) != (0, 3):
            log(f"  lod: {k} at levels {first}-{last}")


# The poses whose shapes the levels of detail must also hold (skin_lods.mjs): at rest alone, the
# far level's collapses joined the upper arm to the chest's vertices, and in a raised pose the
# arm came away from its own skin (hole_check.py --lod 3: up to 1,676 of 3,593 rays).
LOD_POSES = ("aim", "crouch", "arms-up")


def tag_poses(outfit, rig):
    """The outfit's vertices in each of LOD_POSES as "_pose_<name>" point attributes (exported,
    read and removed by skin_lods.mjs); the rig is left at rest."""
    shapes = {}
    for name in LOD_POSES:
        T.apply_pose(rig, name)
        ev = outfit.evaluated_get(bpy.context.evaluated_depsgraph_get())
        me = ev.to_mesh()
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", co)
        ev.to_mesh_clear()
        assert len(co) == 3 * len(outfit.data.vertices)
        shapes[name] = co
    S.pose(rig, {})
    for name, co in shapes.items():
        a = outfit.data.attributes.new("_pose_" + name.replace("-", ""), "FLOAT_VECTOR", "POINT")
        a.data.foreach_set("vector", co)


def fit_rig(role, objs, boot, Lc):
    base = S.import_gltf(os.path.join(REPO, "public", "fps", "models", BASE[role]))
    rig = next(o for o in base if o.type == "ARMATURE")
    rig.name = f"{role}-rig"
    Lg, police = SB.game_landmarks(rig)
    M = SB.bone_maps(Lc, Lg, police)
    fitted = {k: SB.fit_object(o, role, rig, M, police) for k, o in objs.items()}
    for under, over, margin in LAYERS:
        lift_over(fitted[under], [fitted[k] for k in over if k in fitted], margin,
                  outer_only=under == "top" or under.startswith("hstrap"))
    boots = SK.fit_boots(role, rig, base)
    SK.tuck_hems(fitted["trousers"], boots)
    for b in boots:
        fitted[b.name] = b
    return rig, base, fitted


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = argv[0] if argv and not argv[0].startswith("--") else os.path.join(S.HERE, "build", "mad_joker.glb")
    S.reset()
    objs, boot, Lc = design()
    report = {}
    for role in ("police", "terrorist"):
        rig, base, fitted = fit_rig(role, objs, boot, Lc)
        tag_lods(fitted)
        outfit = SK.merge(role, rig, fitted)
        tag_poses(outfit, rig)
        report[role] = {"triangles": outfit["triangles"], "vertices": len(outfit.data.vertices)}
        log("fitted", role)
    if "--blend" in argv:
        bpy.ops.wm.save_as_mainfile(filepath=argv[argv.index("--blend") + 1])
    # The export as Blender writes it (with the "_lod", "_lodlock" and "_pose_" attributes), then the levels of detail added
    # (skin_lods.mjs) into the file itself.
    raw = os.path.join(S.HERE, "build", "mad_joker.export.glb")
    T.export(raw, report, "mad_joker", {}, attributes=True)
    import subprocess
    lods = subprocess.run(["node", os.path.join(S.HERE, "skin_lods.mjs"), raw, "--out", os.path.abspath(out)],
                          cwd=REPO, check=True, capture_output=True, text=True).stdout
    log(lods.strip())
    # First person: the bare forearms (his skin tone from the atlas's arm cell, the ink, the cuff).
    from PIL import Image
    atlas = np.asarray(Image.open(os.path.join(S.HERE, "build", "mad_joker", "color.png")).convert("RGB")).astype(np.float32) / 255
    n = atlas.shape[0]
    u0, v0, u1, v1 = X.CELLS["arm"]
    cell = atlas[int((1 - v1) * n):int((1 - v0) * n), int(u0 * n):int(u1 * n)]
    sk = cell.reshape(-1, 3)
    sk = sk[(sk.sum(1) > 1.2) & (sk[:, 0] > sk[:, 2])]
    import mad_joker_ink as INK
    fa = X.forearm_texture(INK.sheets(), np.median(sk, 0))
    fp = os.path.join(os.path.dirname(os.path.abspath(out)), "mad_joker-forearm.webp")
    fa.save(fp, quality=86)
    log("first-person forearm", fp, np.median(sk, 0).round(3))


if __name__ == "__main__":
    main()
