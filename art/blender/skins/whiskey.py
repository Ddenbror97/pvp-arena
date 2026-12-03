"""
Whiskey Rose (legendary, Western Legends): a Western bounty hunter on the game's own Police and
Terrorist skeletons (owner's brief, 2026-12-03). Built exactly as Sakura Rogue (sakura.py): the
same female base (Anna, CC BY, `sources/anna`) read in her bind pose with her weights, a new face,
hair and outfit designed round her (whiskey_design), every part fitted to both rigs by her own
bone maps (sakura_body), so hitboxes, animation, IK and the camera stay the base characters'.

  python whiskey.py -- <out.glb> [--fast] [--blend <file>] [--look <dir>]

1. Design (Anna's bind space): face reshaped and painted (freckles, hazel-green eyes, natural
   makeup), long brunette hair swept back under the hat into a low ponytail, MadeByYeshe's
   cowboy hat fitted to her head, an ivory tank tucked into dark jeans, tooled belt with
   dmnscrm's engraved buckle, a drop holster (empty), a slim harness, a turquoise pendant,
   leather wrist cuffs; fingerless gloves and a rose tattoo painted on the skin.
2. Weights: Anna's, from the skin under each part (cloth bends with the body); the hat, the
   buckle and the hardware rigid on their bone.
3. The skin decimated to its budget while closed, then removed under the garments but for a
   margin drawn in under every edge (no gap, nothing through).
4. Per rig: everything mapped onto the rig; alixor22's cowboy boots fitted to the rig's own
   feet, the jeans tucked into them.
5. One atlas (whiskey_tex), one material; the hat's triangles last (`hatStart` in the node's
   extras, unused by the game: the hat is always worn, since a character skin shows only the
   backpack in battle royale, character-gear.ts).
"""
import bpy, json, math, os, sys, time
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import skinlib as S
import sakura_body as SB
import sakura_geo as G
import sakura_design as D
import sakura as SK
import whiskey_design as W
import skintex as T

REPO = os.path.abspath(os.path.join(S.HERE, "..", "..", ".."))
BASE = {"police": "police-swat.glb", "terrorist": "terrorist-fighter.glb"}
SRC = os.path.join(S.HERE, "sources")
BUDGET = {  # triangles per part (each rig); the whole outfit stays under the game's 22k per rig
    "skin": 7900, "top": 1150, "jeans": 2600, "ponytail": 700, "hat": 1700, "belt": 480,
    "boot": 950, "buckle": 450,
}
T0 = time.time()
FAST = "--fast" in sys.argv


def log(*a):
    print(f"[whiskey {time.time() - T0:6.1f}s]", *a, flush=True)


def design():
    """The whole character in Anna's bind space: ({name: object}, landmarks, extras)."""
    B, parts = SB.load(os.path.join(SRC, "anna", "scene.gltf"))
    Lc = SB.cc_landmarks(B, parts)
    srcs = SB.source_objects(parts)
    skin = D.skin_union(srcs)
    for o in list(bpy.data.objects):  # the nails (painted on the fingers instead)
        if o.name.startswith("src-") and o != skin:
            bpy.data.objects.remove(o)
    J = {n: m[:3, 3] for n, m in B.items()}
    W.face_shape(skin, J)
    W.scalp(skin)
    lash = D.lashes(skin, J)
    full = skin.copy()
    full.data = skin.data.copy()
    full.name = "src-skin-full"
    G.link(full)
    tree = G.bvh(skin)
    tail, tie, base, path = W.ponytail(tree)
    hat, hat_tex = W.cowboy_hat(tree, os.path.join(SRC, "cowboyhat", "scene.gltf"))
    top, top_field, _ = W.tank_top(skin, tree, BUDGET["top"] // 2 - 60)
    pants = W.jeans(skin, Lc)
    beltparts = W.belt(pants, os.path.join(SRC, "buckle", "scene.gltf"))
    leg = W.holster(pants, Lc)
    har = W.bandolier(skin, top, pants, beltparts[0])
    neck = W.necklace(skin, top)
    arms = W.cuffs(skin, Lc)
    log("designed")

    # ---- weights (Anna's bones) -------------------------------------------------------------
    hipish = lambda n: D.has(n, ("Hip", "Pelvis", "Waist", "Spine01"))
    rightleg = lambda n: D.has(n, ("Hip", "Pelvis", "R_Thigh"))
    for o in [top, pants] + har + [neck[0]] + \
             [x for x in arms if "cuff" in x.name] + [x for x in leg if "tiedown" in x.name]:
        G.weights_from(o, full, smooth_iters=2)
    for o in arms:
        if "cuff" in o.name:
            G.restrict(o, lambda n: D.has(n, ("Forearm", "Hand", "Elbow")))
    G.weights_from(beltparts[0], full, smooth_iters=2, only=hipish)
    for o in beltparts[1:]:
        G.rigid(o, {k: v for k, v in G.weights_at(full, S.verts(o).mean(0)).items() if hipish(k)} or {"Pelvis": 1.0})
    # The holster and its drop swing with the right thigh (the drop half on the hips).
    hol, drop = leg[0], leg[1]
    G.rigid(hol, {k: v for k, v in G.weights_at(full, S.verts(hol).mean(0)).items() if rightleg(k)} or {"R_Thigh": 1.0})
    G.weights_from(drop, full, smooth_iters=2, only=rightleg)
    for o in arms:
        if "concho" in o.name:
            G.rigid(o, G.weights_at(full, S.verts(o).mean(0)))
    for o in neck[1:]:
        G.rigid(o, {"Spine02": 1.0})
    G.rigid(hat, {"Head": 1.0})
    G.rigid(tie, {"Head": 1.0})
    ponytail_weights(tail, path)
    log("weights")

    skin = budget_skin(skin, top_field, Lc, BUDGET["skin"])
    log("skin after cuts", G.tris(skin))

    G.decimate_to(pants, BUDGET["jeans"])
    G.decimate_to(tail, BUDGET["ponytail"])
    G.decimate_to(beltparts[0], BUDGET["belt"])
    G.triangulate(hat)
    G.decimate_to(hat, BUDGET["hat"])
    bk = next(o for o in beltparts if o.name == "src-buckle")
    G.triangulate(bk)
    G.decimate_to(bk, BUDGET["buckle"])
    bpy.data.objects.remove(full)
    objs = {"skin": skin, "top": top, "jeans": pants, "ponytail": tail, "tie": tie, "hat": hat}
    for o in beltparts + leg + har + neck + arms + lash:
        objs[o.name[4:]] = o
    for k, o in objs.items():
        log(f"  {k:18s} {G.tris(o):6d}")
    log("total", sum(G.tris(o) for o in objs.values()), "+ boots", 2 * G.tris(boot_source()[0]))
    return objs, Lc, J, {"hat_tex": hat_tex, "tail_base": base, "top_field": top_field}


def ponytail_weights(tail, path):
    """The tail: on the head at its base, into the neck and upper back toward the tip."""
    path = np.asarray(tail["path"]).reshape(-1, 3)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    s_of = d / d[-1]
    P = S.verts(tail)
    from scipy.spatial import cKDTree
    _, k = cKDTree(path).query(P)
    s = s_of[k]
    head = np.interp(s, [0, 0.25, 1.0], [1.0, 0.95, 0.3])
    neck = np.interp(s, [0, 0.25, 1.0], [0.0, 0.05, 0.35])
    back = 1 - head - neck
    for g in list(tail.vertex_groups):
        tail.vertex_groups.remove(g)
    for name, w in (("Head", head), ("NeckTwist02", neck), ("Spine02", back)):
        g = tail.vertex_groups.new(name=name)
        for i in np.nonzero(w > 1e-4)[0]:
            g.add([int(i)], float(w[i]), "REPLACE")


# ---- the skin --------------------------------------------------------------------------------------


def budget_skin(skin, top_field, Lc, target):
    """Decimate the closed skin so that what remains after the cuts is `target` triangles."""
    pre = target * 2
    for _ in range(4):
        trial = skin.copy()
        trial.data = skin.data.copy()
        G.link(trial)
        decimate_skin(trial, pre)
        cut_skin(trial, top_field, Lc)
        got = G.tris(trial)
        if abs(got - target) < target * 0.015 or target * 0.97 < got <= target:
            bpy.data.objects.remove(skin)
            trial.name = "src-skin"
            return trial
        bpy.data.objects.remove(trial)
        pre = int(pre * target / got)
    trial = skin.copy()
    trial.data = skin.data.copy()
    G.link(trial)
    decimate_skin(trial, int(pre * 0.98))
    cut_skin(trial, top_field, Lc)
    bpy.data.objects.remove(skin)
    trial.name = "src-skin"
    return trial


def cut_skin(skin, top_field, Lc):
    """The skin under the top, the jeans, the cuffs and the boots removed (a face only when every
    corner is well inside), the margin under every edge drawn 2.5 mm in."""
    part = D.part_of_faces(skin)
    V = S.verts(skin)
    tv, pv = top_field(V), W.jeans_field(V)
    torso = np.zeros(len(V), bool)
    legbody = np.zeros(len(V), bool)
    legs = np.zeros(len(V), bool)
    armv = np.zeros(len(V), bool)
    for p, k in zip(skin.data.polygons, part):
        vs = list(p.vertices)
        torso[vs] |= k in ("body", "leg", "arm")
        legbody[vs] |= k in ("leg", "body")
        legs[vs] |= k == "leg"
        armv[vs] |= k == "arm"
    vin = torso & (tv > 0.014)
    vin |= legbody & (pv > 0.045)
    vin |= legs & (V[:, 2] < 0.22)
    for side in ("Left", "Right"):
        a, b = Lc[side + "ForeArm"], Lc[side + "Hand"]
        u = b - a
        t = ((V - a) @ u) / (u @ u)
        d, _ = S.point_segment_distance(V, a, b)
        vin |= armv & (t > 0.70) & (t < 0.91) & (d < 0.08)
    kill = np.array([all(vin[list(p.vertices)]) for p in skin.data.polygons])
    G.delete_faces(skin, kill)
    P = S.verts(skin)
    N = G.vertex_normals(skin)
    tv, pv = top_field(P), W.jeans_field(P)
    pull = np.maximum(np.clip(tv / 0.012, 0, 1), np.clip(pv / 0.012, 0, 1)) * 0.0025
    S.set_verts(skin, P - N * pull[:, None])


def decimate_skin(skin, target):
    """As Sakura's: the face and eyes keep the most, then the hands, the arms (bare: the tattoo,
    the shoulders), the torso; the scalp and legs least."""
    P = S.verts(skin)
    part = D.part_of_faces(skin)
    vpart = np.empty(len(P), object)
    for p, k in zip(skin.data.polygons, part):
        vpart[list(p.vertices)] = k
    az, el = D.head_angles(P)
    head = vpart == "head"
    face = head & (np.abs(az) < 62) & (el > -50) & (el < 24)
    scalp = head & (W.hair_amount(P) > 0.5)
    hands = np.zeros(len(P), bool)
    for v in skin.data.vertices:
        for gg in v.groups:
            n = skin.vertex_groups[gg.group].name
            if gg.weight > 0.5 and D.has(n, ("Hand", "Thumb", "Index", "Mid", "Ring", "Pinky")):
                hands[v.index] = True
    w = np.select([face | (vpart == "eye"), hands, scalp, head, vpart == "arm", vpart == "body"],
                  [1.0, 0.75, 0.25, 0.5, 0.45, 0.3], 0.0)
    g = skin.vertex_groups.new(name="_protect")
    for i in np.nonzero(w > 0)[0]:
        g.add([int(i)], float(w[i]), "REPLACE")
    t = G.tris(skin)
    ref_tree = G.bvh(skin)
    if t > target:
        m = skin.modifiers.new("dec", "DECIMATE")
        m.ratio = target / t
        m.vertex_group = "_protect"
        m.invert_vertex_group = True
        m.vertex_group_factor = 10.0
        m.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = skin
        bpy.ops.object.modifier_apply(modifier=m.name)
    skin.vertex_groups.remove(skin.vertex_groups["_protect"])
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(skin.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(skin.data)
    bm.free()
    skin.data.update()
    SK.unfold(skin, ref_tree)


# ---- per rig ---------------------------------------------------------------------------------------

_BOOT = {}


def boot_source():
    if "o" not in _BOOT:
        o, tex = W.cowboy_boot(os.path.join(SRC, "boot_alixor", "scene.gltf"), BUDGET["boot"])
        o.hide_render = True
        _BOOT["o"] = (o, tex)
    return _BOOT["o"]


def fit_boots(role, rig, base):
    """The cowboy boots on the rig's own feet: the boot's length to the foot's + 2 cm (a pointed
    toe), its width to the foot's + 1.4 cm, its height in proportion (34 cm shafts), the sole on
    the floor; mirrored for the right foot (the source is a left boot); the base foot's weights
    (shin, foot, toes)."""
    raw, _ = boot_source()
    body = max((o for o in base if o.type == "MESH"), key=lambda o: len(o.data.vertices))
    BP = S.verts(body)
    dom = D.dominant(body)
    out = []
    for side, sx in (("Left", 1), ("Right", -1)):
        foot = np.array([d in (side + "Foot", side + "ToeBase") for d in dom]) & (BP[:, 2] < 0.3)
        F = BP[foot]
        lo, hi = F.min(0), F.max(0)
        b = raw.copy()
        b.data = raw.data.copy()
        b.name = f"{role}-boot-{side}"
        G.link(b)
        b.hide_render = False
        Q = S.verts(b)
        if sx < 0:
            Q[:, 0] *= -1
        qlo, qhi = Q.min(0), Q.max(0)
        length, width = (hi[1] - lo[1]) + 0.02, (hi[0] - lo[0]) + 0.014
        ky = length / (qhi[1] - qlo[1])
        k = np.array([width / (qhi[0] - qlo[0]), ky, ky * 0.92])
        # Its heel back over the base heel; the extra length goes into the toe.
        c_src = np.array([(qlo[0] + qhi[0]) / 2, qhi[1], qlo[2]])
        c_dst = np.array([(lo[0] + hi[0]) / 2, hi[1] + 0.006, max(lo[2], 0.0)])
        S.set_verts(b, (Q - c_src) * k + c_dst)
        if sx < 0:
            G.recalc_outward(b)
            import bmesh
            bm = bmesh.new()
            bm.from_mesh(b.data)
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
            bm.to_mesh(b.data)
            bm.free()
            b.data.update()
        S.transfer_weights(b, body, rig, smooth=1)
        G.restrict(b, {f"{side}Leg", f"{side}Foot", f"{side}ToeBase"})
        b.parent = rig
        out.append(b)
    return out


def tuck_hems(pants, boots):
    """The jeans into the boots: inside the shaft the denim is drawn 3 mm inside its wall (per
    direction round the shaft, from rays out of its axis; above a scallop, the wall just under its
    edge) and cut 4 cm under the collar's lowest point; 6 mm to 3 cm over the collar it eases back
    out to the leg. Weights there: the shin's (as the shaft's top)."""
    from mathutils import Vector
    P = S.verts(pants)
    tops = []
    for b in boots:
        B = S.verts(b)
        top = B[:, 2].max()
        ring = B[B[:, 2] > top - 0.12]
        c0 = ring[:, :2].mean(0)
        ang = np.arctan2(ring[:, 1] - c0[1], ring[:, 0] - c0[0])
        # The collar's edge per direction round the shaft (its side scallops dip).
        sectors = np.linspace(-np.pi, np.pi, 24, endpoint=False)
        rims = np.array([ring[np.abs((ang - a + np.pi) % (2 * np.pi) - np.pi) < np.pi / 24, 2].max(initial=top)
                         for a in sectors])
        low = rims.min()
        band = B[(B[:, 2] > low - 0.07) & (B[:, 2] < low - 0.01)]
        c = (band[:, :2].min(0) + band[:, :2].max(0)) / 2
        tops.append((top, low, c, sectors, rims, G.bvh(b)))
    kill = np.zeros(len(P), bool)
    own = np.argmin(np.stack([np.linalg.norm(P[:, :2] - t[2], axis=1) for t in tops], 1), axis=1)
    for bi, (top, low, c, sectors, rims, tree) in enumerate(tops):
        near = (own == bi) & (np.linalg.norm(P[:, :2] - c, axis=1) < 0.2) & (P[:, 2] < top + 0.03)
        kill |= near & (P[:, 2] < low - 0.04)
        for vi in np.nonzero(near)[0]:  # the cut faces' low corners too: they edge the hem
            d = P[vi, :2] - c
            r = float(np.linalg.norm(d))
            if r < 1e-5:
                continue
            u = d / r
            a = math.atan2(u[1], u[0])
            k = int(round((a + np.pi) / (2 * np.pi / 24))) % 24
            z = min(P[vi, 2], rims[k] - 0.008, top - 0.008)
            for _ in range(16):  # a scallop edge between sectors: a little lower
                hit = tree.ray_cast(Vector((c[0], c[1], z)), Vector((u[0], u[1], 0.0)), 0.2)
                if hit[0] is not None:
                    break
                z -= 0.005
            if hit[0] is None:
                continue
            lim = hit[3] - 0.003
            over = P[vi, 2] - (top + 0.006)
            if over > 0:  # easing back out over the collar
                w = min(1.0, over / 0.024)
                lim = lim + w * max(0.0, r - lim)
            if r > lim:
                P[vi, :2] = c + u * lim
    S.set_verts(pants, P)
    G.delete_faces(pants, np.array([all(kill[list(p.vertices)]) for p in pants.data.polygons]))
    P = S.verts(pants)
    names = {g.index: g.name for g in pants.vertex_groups}
    top = min(t[0] for t in tops)
    for vi in np.nonzero(P[:, 2] < top + 0.01)[0]:
        v = pants.data.vertices[int(vi)]
        side = "Left" if P[vi, 0] > 0 else "Right"
        for g in list(v.groups):
            pants.vertex_groups[names[g.group]].remove([int(vi)])
        g = pants.vertex_groups.get(side + "Leg") or pants.vertex_groups.new(name=side + "Leg")
        g.add([int(vi)], 1.0, "REPLACE")
    return tops


def fit_rig(role, objs):
    base = S.import_gltf(os.path.join(REPO, "public", "fps", "models", BASE[role]))
    rig = next(o for o in base if o.type == "ARMATURE")
    rig.name = f"{role}-rig"
    Lg, police = SB.game_landmarks(rig)
    M = SB.bone_maps(LC, Lg, police)
    fitted = {k: SB.fit_object(o, role, rig, M, police) for k, o in objs.items()}
    boots = fit_boots(role, rig, base)
    tuck_hems(fitted["jeans"], boots)
    for b in boots:
        fitted[b.name] = b
    return rig, base, fitted


def merge(role, rig, fitted, mat):
    """One skinned mesh per rig, one material; the hat's triangles last (`hatStart`)."""
    marker = bpy.data.materials.get("hat-marker") or bpy.data.materials.new("hat-marker")
    objs = []
    for k, o in fitted.items():
        for m in list(o.modifiers):
            o.modifiers.remove(m)
        while len(o.data.uv_layers) > 1:
            o.data.uv_layers.remove(o.data.uv_layers[1])
        o.data.uv_layers[0].name = "UVMap"
        o.data.materials.clear()
        o.data.materials.append(mat)
        o.data.materials.append(marker)
        hat = k == "hat"
        for p in o.data.polygons:
            p.material_index = 1 if hat else 0
        objs.append(o)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    out = bpy.context.view_layer.objects.active
    out.name = out.data.name = f"{role}-outfit"
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.mesh.sort_elements(type="MATERIAL", elements={"FACE"})
    bpy.ops.object.mode_set(mode="OBJECT")
    first_hat = next((p.index for p in out.data.polygons if p.material_index == 1), len(out.data.polygons))
    out["hatStart"] = first_hat * 3
    out["triangles"] = len(out.data.polygons)
    for p in out.data.polygons:
        p.material_index = 0
        p.use_smooth = True
    out.data.materials.pop(index=1)
    out.parent = rig
    out.matrix_parent_inverse = rig.matrix_world.inverted()
    out.modifiers.new("Armature", "ARMATURE").object = rig
    bad = S.check_weights(out, set(rig.data.bones.keys()))
    log(role, "outfit", out["triangles"], "triangles, hat from", first_hat, "; weights", bad)
    if bad["unweighted"] or bad["foreign"] or bad["over4"]:
        raise SystemExit(f"{role}: bad weights {bad}")
    return out


LC = None


def main():
    global LC
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = argv[0] if argv and not argv[0].startswith("--") else os.path.join(S.HERE, "build", "whiskey_rose.glb")
    S.reset()
    objs, LC, J, extra = design()
    if "--look" in argv:
        import whiskey_look
        whiskey_look.bind_space(objs, boot_source()[0], argv[argv.index("--look") + 1])
    import whiskey_tex as X
    mat = X.build(objs, boot_source(), LC, J, extra, fast=FAST)
    log("atlas")
    report = {}
    for role in ("police", "terrorist"):
        rig, base, fitted = fit_rig(role, objs)
        outfit = merge(role, rig, fitted, mat)
        report[role] = {"triangles": outfit["triangles"], "vertices": len(outfit.data.vertices),
                        "hatStart": outfit["hatStart"]}
        for o in base:
            if o.type == "MESH" and o.name in bpy.data.objects:
                bpy.data.objects.remove(o)
        log("fitted", role)
    if "--blend" in argv:
        bpy.ops.wm.save_as_mainfile(filepath=argv[argv.index("--blend") + 1])
    T.export(out, report, "whiskey_rose", {})
    X.first_person(out, log)


if __name__ == "__main__":
    main()
