"""
Officer Vice (legendary, Vice City Patrol): a police-themed glamour character on the game's own
Police and Terrorist skeletons (owner's brief and reference image, 2026-12-05; an original
character with fictional "VICE PATROL" insignia, no real agency).

  python officer_vice.py -- <out.glb> [--fast] [--shape <png>] [--blend <file>]

Mad Queen's female pipeline (mad_queen.py) with Officer Vice's own parts:

1. Anna (CC4 female base, `sources/anna`) is read in her bind pose with her weights; her face is
   wrapped onto Alexander Antipov's Female Head Textured (`sources/head`, officer_vice_face) and
   the outfit is designed round her in that space (officer_vice_design).
2. Everything takes Anna's weights and is fitted to each rig by Sakura's bone maps, so garment
   and skin move together; the cap, badge and hair tie ride the head; the over-the-knee boots are
   fitted on each rig's own feet and legs.
3. Textures (officer_vice_tex): one atlas.
4. Export: both rigs in one GLB (`police-rig`, `terrorist-rig`, `<rig>-outfit`), levels of detail
   added by skin_lods.mjs.
"""
import bpy, json, math, os, sys, time
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import skinlib as S
import sakura_body as SB
import sakura_geo as G
import sakura_design as SD
import sakura as SK
import mad_queen_design as MD
import mad_queen as MQ
import officer_vice_design as D
import officer_vice_face as F
import skintex as T

REPO = os.path.abspath(os.path.join(S.HERE, "..", "..", ".."))
BASE = SK.BASE
BUDGET = {"skin": 9600, "top": 2200, "briefs": 1400, "jacket": 3500, "ponytail": 1500, "belt": 520}
T0 = time.time()
FAST = "--fast" in sys.argv
SKIN_ID = "officer_vice"
# The leg skin below this height (her bind space) is inside the boots.
BOOT_CUT = 0.545


def log(*a):
    print(f"[officer_vice {time.time() - T0:6.1f}s]", *a, flush=True)


def design():
    B, parts = SB.load(os.path.join(S.HERE, "sources", "anna", "scene.gltf"))
    Lc = SB.cc_landmarks(B, parts)
    LC_CACHE.update(Lc)
    srcs = SB.source_objects(parts)
    skin = SD.skin_union(srcs)
    for o in list(bpy.data.objects):
        if o.name.startswith("src-") and o != skin:
            bpy.data.objects.remove(o)
    J = {n: m[:3, 3] for n, m in B.items()}
    head = F.align(F.Head(), skin, J)
    F.wrap(skin, J, head)
    F.glam(skin, J)
    MD.scalp(skin)
    lash = SD.lashes(skin, J)
    full = skin.copy()
    full.data = skin.data.copy()
    full.name = "src-skin-full"
    G.link(full)
    # The legs as they are (the boots' shafts are laid on them per rig; the skin inside the
    # boots is cut away).
    legref = G.duplicate_faces(skin, "src-legref", G.face_centres(skin)[:, 2] < 0.75)
    tree = G.bvh(skin)
    top, top_field, paths = D.bikini_top(skin, tree, BUDGET["top"])
    log("top", G.tris(top))
    br = D.briefs(skin, Lc)
    log("briefs", G.tris(br))
    jk = D.shirt(skin, top, Lc)
    log("shirt", G.tris(jk))
    cuffs = D.sleeve_cuffs(jk, Lc)
    cap = D.cap(skin, J)
    avoid = G.bvh([skin, top, jk, cap])
    tail, tie, pbase, ppath = D.ponytail(tree, avoid)
    strands = []  # (solid locks on the face read as stripes: left out)
    chk, ring_at = D.choker(skin)
    har = D.harness(skin, top, ring_at)
    band, buckle = D.belt(br, skin)
    bt = G.bvh(band)
    gear = [D.radio(bt), D.handcuffs(bt), D.pouch(bt)]
    stock = D.leg_bands(skin, Lc)
    gart = D.garters(skin, br, stock, band, Lc)
    hol = D.holster(skin, br, band, Lc)
    wr = D.wrist_cuffs(skin, Lc)
    ears = D.earrings(skin)
    # Badges: on the cap's front and on her left cup.
    ct = G.bvh(cap)
    loc, nor = G.cast(ct, (0, -0.5, (J["CC_Base_L_Eye"][2] + 0.075)), (0, 1, 0), 1.0)
    badges = [D.badge(loc + nor * 0.001, nor, (0, 0, 1), 0.034, "src-badge-cap")]
    tt = G.bvh(top)
    loc, nor = G.cast(tt, (0.072, -0.5, 1.255), (0, 1, 0), 1.0)
    badges.append(D.badge(loc + nor * 0.001, nor, (0, 0, 1), 0.04, "src-badge-top"))
    log("designed")
    objs = {"skin": skin, "top": top, "briefs": br, "jacket": jk, "cap": cap, "ponytail": tail, "belt": band}
    for o in cuffs + [tie, buckle] + strands + chk + har + gear + stock + gart + hol + wr + ears + badges + lash:
        objs[o.name[4:]] = o
    extras = {"top_field": top_field, "full": full, "legref": legref, "pony_path": ppath, "pony_base": pbase, "head": head}
    return objs, Lc, J, extras


def weights(objs, extras):
    full = extras["full"]
    no_head = lambda n: not SD.has(n, ("Head", "Facial", "Jaw", "Eye", "Teeth", "Tongue"))
    upper = lambda n: not SD.has(n, SD.LEG_BONES) and no_head(n)
    hipish = lambda n: SD.has(n, SD.HIP_BONES)
    legs_hips = lambda n: SD.has(n, SD.LEG_BONES + SD.HIP_BONES)
    for k, o in objs.items():
        if k == "skin":
            continue
        if k in ("top", "choker", "underbust", "hbuckle") or k.startswith("hstrap"):
            G.weights_from(o, full, smooth_iters=2, only=upper)
        elif k == "jacket" or k.startswith("cuff-"):
            G.weights_from(o, full, smooth_iters=3, only=upper)
        elif k == "briefs" or k.startswith(("stockband", "garter", "legstrap", "dropstrap")):
            G.weights_from(o, full, smooth_iters=0, only=legs_hips)
        elif k == "belt":
            pass
        elif k.startswith("wrist-"):
            G.weights_from(o, full, smooth_iters=1, only=lambda n: SD.has(n, ("Forearm", "Hand")))
        elif k in ("buckle", "radio", "handcuffs", "pouch"):
            G.rigid(o, {k2: v for k2, v in G.weights_at(full, S.verts(o).mean(0)).items() if hipish(k2)} or {"Pelvis": 1.0})
        elif k == "holster":
            G.rigid(o, {k2: v for k2, v in G.weights_at(full, S.verts(o).mean(0)).items() if legs_hips(k2)})
        elif k == "oring":
            G.rigid(o, {"NeckTwist01": 1.0})
        elif k == "badge-top":
            G.rigid(o, {"Spine02": 1.0})
        elif k.startswith("hoop"):
            P = S.verts(o)
            G.rigid(o, G.weights_at(full, P[np.argmax(P[:, 2])]))
        elif k.startswith(("lash", "cap", "badge-cap", "hairtie", "strand")):
            G.rigid(o, {"Head": 1.0})
    MQ.follow_jacket = follow_shirt
    follow_shirt(objs["top"], objs["jacket"])
    G.weights_from(objs["belt"], objs["briefs"], smooth_iters=1)
    ponytail_weights(objs["ponytail"], extras["pony_path"])
    for o in list(objs.values()) + [extras["legref"]]:
        if any(g.name.startswith("CC_Base_") for g in o.vertex_groups):
            for g in o.vertex_groups:
                g.name = SB.short(g.name)


def follow_shirt(top, jk):
    """The top's halter straps and back under the shirt take the shirt's weights (they move as
    one); its cups between the shirt's fronts keep the body's."""
    # (The jacket is cut 1 cm clear of the cups and band, so only the halter up under its collar.)
    P = S.verts(top)
    MQ.follow(top, jk, np.clip((P[:, 2] - 1.36) / 0.03, 0, 1))


def ponytail_weights(tail, path):
    """Rigid on the head to a fifth of its length, then the neck, then the right clavicle and
    chest where it lies on the shoulder and front."""
    path = np.asarray(path).reshape(-1, 3)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    s_of = d / d[-1]
    P = S.verts(tail)
    from scipy.spatial import cKDTree
    _, k = cKDTree(path).query(P)
    s = s_of[k]
    head = np.interp(s, [0, 0.2, 0.5, 1.0], [1.0, 1.0, 0.35, 0.1])
    neck = np.interp(s, [0, 0.2, 0.5, 1.0], [0.0, 0.0, 0.4, 0.2])
    cl = np.interp(s, [0, 0.35, 0.6, 1.0], [0.0, 0.0, 0.15, 0.3])
    chest = np.clip(1 - head - neck - cl, 0, 1)
    for g in list(tail.vertex_groups):
        tail.vertex_groups.remove(g)
    for name, w in (("Head", head), ("NeckTwist02", neck), ("R_Clavicle", cl), ("Spine02", chest)):
        g = tail.vertex_groups.new(name=name)
        for i in np.nonzero(w > 1e-4)[0]:
            g.add([int(i)], float(w[i]), "REPLACE")


# ---- the skin --------------------------------------------------------------------------------------


def covered(skin, top_field, Lc):
    part = SD.part_of_faces(skin)
    V = S.verts(skin)
    vpart = np.empty(len(V), object)
    for p, k in zip(skin.data.polygons, part):
        vpart[list(p.vertices)] = k
    torso = np.isin(vpart, ["body", "arm", "leg"])
    legbody = np.isin(vpart, ["leg", "body"])
    tv, bv = top_field(V), D.briefs_field(V)
    inner = (vpart == "leg") & (np.abs(V[:, 0]) < 0.11) & (V[:, 2] < 0.9)
    vin = (torso & (tv > 0.03)) | (legbody & (bv > np.where(inner, 0.035, 0.025)))
    vin |= (vpart == "leg") & (V[:, 2] < BOOT_CUT)
    # The crotch's skin stays under the briefs' gusset (pulled in, moving with it): cut away, the
    # gap between the gusset and the inner thighs would look into the body.
    vin &= ~((np.abs(V[:, 0]) < 0.07) & (V[:, 2] < 0.87) & (V[:, 2] > BOOT_CUT) & (bv < 0.015))
    # Under the short sleeves (the upper arm from 8 % to the cuff).
    armv = vpart == "arm"
    for side in ("Left", "Right"):
        sh, el = (np.asarray(Lc[side + k]) for k in ("Arm", "ForeArm"))
        u = el - sh
        t = ((V - sh) @ u) / (u @ u)
        d, _ = S.point_segment_distance(V, sh, el)
        vin |= armv & (t > 0.2) & (t < 0.36) & (d < 0.08)
    # The back and sides under the shirt (from the top's band up to the collar).
    # (only well inside the jacket's own outline, so no gap opens at its edges).
    back = (vpart == "body") & (V[:, 2] < 1.4) & (D.jacket_body_field(V) > 0.05)
    vin |= back
    return vin


def cut_skin(skin, top_field, Lc):
    vin = covered(skin, top_field, Lc)
    kill = np.array([all(vin[list(p.vertices)]) for p in skin.data.polygons])
    G.delete_faces(skin, kill)
    P = S.verts(skin)
    N = G.vertex_normals(skin)
    tv, bv = top_field(P), D.briefs_field(P)
    # (under the cups deeper in: 4 mm at the edge to 12 mm, so no squeeze of a pose brings it out)
    pull = np.maximum(np.clip(tv / 0.012, 0, 1) * 0.004 + np.clip((tv - 0.008) / 0.012, 0, 1) * 0.008,
                      np.clip(bv / 0.012, 0, 1) * 0.0035)
    S.set_verts(skin, P - N * pull[:, None])


def budget_skin(skin, top_field, Lc, target):
    pre = target * 2
    for _ in range(5):
        trial = skin.copy()
        trial.data = skin.data.copy()
        G.link(trial)
        MQ.decimate_skin(trial, pre)
        cut_skin(trial, top_field, Lc)
        got = G.tris(trial)
        if abs(got - target) < target * 0.02:
            bpy.data.objects.remove(skin)
            trial.name = "src-skin"
            return trial
        bpy.data.objects.remove(trial)
        pre = int(pre * target / got)
    trial = skin.copy()
    trial.data = skin.data.copy()
    G.link(trial)
    MQ.decimate_skin(trial, pre)
    cut_skin(trial, top_field, Lc)
    bpy.data.objects.remove(skin)
    trial.name = "src-skin"
    return trial


def follow_briefs(skin, br):
    P = S.verts(skin)
    part = SD.part_of_faces(skin)
    vpart = np.empty(len(P), object)
    for p, k in zip(skin.data.polygons, part):
        vpart[list(p.vertices)] = k
    MQ.follow(skin, br, np.clip((D.briefs_field(P) + 0.012) / 0.015, 0, 1) * np.isin(vpart, ["body", "leg"]))


LC_CACHE = {}


def follow_jacket_skin(skin, jk):
    """The skin left round the jacket's edges (the sides under the arms, the back under its hem)
    takes the jacket's weights, so in a pose the two move as one and no skin comes through it."""
    P = S.verts(skin)
    part = SD.part_of_faces(skin)
    vpart = np.empty(len(P), object)
    for p, k in zip(skin.data.polygons, part):
        vpart[list(p.vertices)] = k
    # (its field is -1 cm and less over the top: the skin round the cups stays with the top)
    h = np.clip((D.jacket_body_field(P) + 0.006) / 0.01, 0, 1) * (vpart == "body") * (P[:, 2] > 1.15) * (P[:, 2] < 1.4)
    # And the upper arm under the short sleeve (to 45 %, off by 52 %: the sleeve ends at 42 %).
    for side in ("Left", "Right"):
        a, b = (np.asarray(LC_CACHE[side + k]) for k in ("Arm", "ForeArm"))
        u = b - a
        t = ((P - a) @ u) / (u @ u)
        d, _ = S.point_segment_distance(P, a, b)
        ha = np.clip((0.52 - t) / 0.07, 0, 1) * (t > -0.05) * (d < 0.09) * (vpart == "arm")
        h = np.maximum(h, ha)
    MQ.follow(skin, jk, h)


def follow_top(skin, top, top_field):
    P = S.verts(skin)
    part = SD.part_of_faces(skin)
    vpart = np.empty(len(P), object)
    for p, k in zip(skin.data.polygons, part):
        vpart[list(p.vertices)] = k
    # (from 1.5 cm outside its edge in: the skin round the edge moves with the top, never through it)
    MQ.follow(skin, top, np.clip((top_field(P) + 0.015) / 0.015, 0, 1) * (vpart == "body"))


STAND_INS = {"top": 600, "jacket": 600, "cap": 120}


def stand_ins(objs):
    """Plain stand-ins for the far level (skin_lods.mjs keeps UV seams, so the unwrapped top and
    jacket and the cap's open sheets could not go under ~800 triangles each there): a copy of
    each, every corner on one navy texel (no seams), reduced; LOD_RANGE draws the copies at
    level 3 only and the originals at 0-2."""
    import officer_vice_tex as OT
    u0, v0, u1, v1 = OT.CELLS["cap"]
    navy = (u0 + 0.1 * (u1 - u0), v0 + 0.5 * (v1 - v0))  # (the cap's crown swatch)
    for k, n in STAND_INS.items():
        o = objs[k]
        c = o.copy()
        c.data = o.data.copy()
        G.link(c)
        c.name = f"src-sd-{k}"
        uv = c.data.uv_layers.active.data
        uv.foreach_set("uv", np.tile(navy, len(uv)))
        G.decimate_to(c, n)
        # (out 3 mm along its normals: the reduced surface's flats stay over the full one)
        S.set_verts(c, S.verts(c) + G.vertex_normals(c) * 0.003)
        objs[f"sd-{k}"] = c
        log("stand-in", k, G.tris(c))


def budgets(objs, extras, Lc):
    objs["skin"] = budget_skin(objs["skin"], extras["top_field"], Lc, BUDGET["skin"])
    D.decimate_keep_edges(objs["briefs"], BUDGET["briefs"])
    D.decimate_keep_edges(objs["jacket"], BUDGET["jacket"])
    G.decimate_to(objs["belt"], BUDGET["belt"])
    G.decimate_to(objs["ponytail"], BUDGET["ponytail"])
    for k, o in objs.items():
        if k.startswith(("cuff-", "stockband", "choker", "underbust")):
            G.decimate_to(o, 200)
        elif k.startswith(("wrist-", "legstrap", "garter", "hstrap", "dropstrap")):
            G.decimate_to(o, 160)
        elif k.startswith(("hoop", "oring", "hairtie")):
            G.decimate_to(o, 90)
        elif k.startswith("strand"):
            G.decimate_to(o, 160)


def clear_layers(objs, full):
    skin_tree = G.bvh(objs["skin"])
    # The top's cups (decimated: flat facets across the round bust) kept 3 mm off the skin that
    # is left under their edges, so nothing comes through them.
    MD.clear_of(objs["top"], [(skin_tree, 0.003)])
    MD.clear_of(objs["jacket"], [(MD.outer_bvh(objs["top"], full), 0.006), (skin_tree, 0.008)])
    MD.clear_of(objs["belt"], [(MD.outer_bvh(objs["briefs"], full), 0.0035)])
    for k in ("underbust",) + tuple(k for k in objs if k.startswith("hstrap")):
        MD.clear_of(objs[k], [(MD.outer_bvh(objs["top"], full), 0.002), (skin_tree, 0.002)])
    for k, o in objs.items():
        if k.startswith("hoop"):
            P = S.verts(o)
            t = P[np.argmax(P[:, 2])]
            loc, nor, _, _ = skin_tree.find_nearest(Vector(t), 0.05)
            if loc is not None:
                S.set_verts(o, P + (np.array(loc) - np.array(nor) * 0.0015 - t))


# ---- shape pass ---------------------------------------------------------------------------------

NAVY = (0.06, 0.07, 0.16)
SILVER = (0.75, 0.76, 0.78)
FLAT = {
    "skin": (0.86, 0.66, 0.56), "top": NAVY, "briefs": NAVY, "jacket": (0.08, 0.1, 0.24), "cuff-": (0.08, 0.1, 0.24),
    "cap": NAVY, "ponytail": (0.93, 0.82, 0.55), "strand": (0.93, 0.82, 0.55), "hairtie": (0.03, 0.03, 0.03),
    "belt": (0.04, 0.04, 0.04), "buckle": SILVER, "radio": (0.07, 0.07, 0.08), "handcuffs": SILVER,
    "pouch": (0.05, 0.05, 0.05), "stockband": (0.03, 0.03, 0.03), "garter": (0.03, 0.03, 0.03),
    "holster": (0.03, 0.03, 0.03), "legstrap": (0.03, 0.03, 0.03), "dropstrap": (0.03, 0.03, 0.03),
    "wrist-": (0.03, 0.03, 0.03), "choker": (0.03, 0.03, 0.03), "oring": SILVER, "underbust": (0.03, 0.03, 0.03),
    "hbuckle": SILVER, "hstrap": (0.03, 0.03, 0.03), "hoop": SILVER, "badge": SILVER, "lash": (0.02, 0.02, 0.02),
    "boot": (0.025, 0.025, 0.03),
}


def flat_material(key):
    col = next((c for k, c in FLAT.items() if key.startswith(k)), (0.5, 0.5, 0.5))
    m = bpy.data.materials.get("flat-" + key) or bpy.data.materials.new("flat-" + key)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*[c ** 2.2 for c in col], 1)
    metal = col == SILVER
    bsdf.inputs["Metallic"].default_value = 0.9 if metal else 0.0
    shiny = key.startswith(("top", "briefs", "boot", "jacket", "cap"))
    bsdf.inputs["Roughness"].default_value = 0.3 if metal else (0.25 if shiny else 0.6)
    return m


def boots_in_bind(skin, Lc):
    """The boots on Anna's own legs (for the shape pass; each rig gets its own fit)."""
    out = []
    P = S.verts(skin)
    for side in ("Left", "Right"):
        foot = np.asarray(Lc[side + "Foot"])
        toe = np.asarray(Lc[side + "ToeBase"])
        lo = np.array([foot[0] - 0.045, toe[1] - 0.04, 0.0])
        hi = np.array([foot[0] + 0.045, foot[1] + 0.06, 0.1])
        b = fit_one_boot(f"src-boot-{side}", lo, hi, legs_axis(Lc, side), G.bvh(skin), BOOT_CUT + 0.03)
        out.append(b)
    return out


def legs_axis(L, side):
    return [np.asarray(L[side + "Foot"]) + np.array([0, 0.0, 0.03]), np.asarray(L[side + "Leg"]),
            np.asarray(L[side + "UpLeg"])]


def fit_one_boot(name, lo, hi, axis, skin_tree, top_z, margin=0.0035):
    """The tall boot in the box lo..hi of the foot (length, width), its shaft carried up to top_z:
    above the ankle every point of the shaft is set radially from the leg's axis onto the leg's
    surface + `margin` (the lining 2.5 mm inside it), blending in over 5 cm."""
    # (The base characters' feet are their combat boots: hers are slimmer, her own foot is cut
    # away inside.)
    length, width = (hi[1] - lo[1]) * 0.94, (hi[0] - lo[0]) * 0.82
    raw = D.tall_boot(top=(top_z - max(lo[2], 0.0)) / length)
    raw.name = name
    Q = S.verts(raw)
    qlo, qhi = Q.min(0), Q.max(0)
    k = np.array([width / (qhi[0] - qlo[0]), length / (qhi[1] - qlo[1]), length / (qhi[1] - qlo[1])])
    c_src = np.array([(qlo[0] + qhi[0]) / 2, (qlo[1] + qhi[1]) / 2, qlo[2]])
    c_dst = np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2 + (hi[1] - lo[1]) * 0.02, max(lo[2], 0.0)])
    P = (Q - c_src) * k + c_dst
    # The shaft onto the leg.
    ax = G.resample(np.asarray(axis, float), 0.01)
    z0 = axis[0][2] + 0.035
    lining = np.zeros(len(P), bool)
    # The lining: the inner rings (inset) are the last 4 rings of the loft.
    n_side = 30
    n_rings = (len(P) - 2) // n_side
    lining[(n_rings - 4) * n_side:n_rings * n_side] = True
    out = P.copy()
    for i, p in enumerate(P):
        if p[2] < z0 - 0.04 or i >= n_rings * n_side:
            continue
        j = int(np.argmin(np.abs(ax[:, 2] - p[2])))
        c = ax[j]
        d = p - c
        d[2] = 0
        nd = np.linalg.norm(d)
        if nd < 1e-6:
            continue
        d /= nd
        loc, _ = G.cast(skin_tree, c, d, 0.3)
        if loc is None:
            continue
        # (looser over the knee, toward the rim, where the leg's bend pushes the skin out)
        loose = 0.004 * np.clip((p[2] - (top_z - 0.09)) / 0.06, 0, 1)
        r = np.linalg.norm((loc - c)[:2]) + loose + (margin - 0.0025 if lining[i] else margin + 0.0015)
        q = c + d * r
        q[2] = p[2]
        w = np.clip((p[2] - (z0 - 0.04)) / 0.05, 0, 1)
        w = w * w * (3 - 2 * w)
        out[i] = p * (1 - w) + q * w
    S.set_verts(raw, out)
    nb = G.neighbours(raw)
    m = out[:, 2] > z0
    S.set_verts(raw, S.relax(raw, out, iters=1, factor=0.25, mask=m))
    return raw


def shape_render(objs, png, boots=()):
    for k, o in list(objs.items()) + [(b.name[4:], b) for b in boots]:
        o.data.materials.clear()
        o.data.materials.append(flat_material(k.replace("src-", "")))
        for p in o.data.polygons:
            p.material_index = 0
    hide = [h for h in os.environ.get("OV_HIDE", "").split(",") if h]
    keep = {x.name for k, x in list(objs.items()) + [(b.name, b) for b in boots] if not any(k.startswith(h) for h in hide)}
    for o in bpy.data.objects:
        if o.type == "MESH" and o.name not in keep:
            o.hide_render = True
    files = S.render_views(png.replace(".png", ""), views=(("front", 0), ("diag", 35), ("side", 90), ("back", 180)),
                           centre=(0, 0, 0.86), scale=1.86, size=640, engine="CYCLES", samples=24)
    zc = float(os.environ.get("OV_ZOOM", "1.47"))
    head = S.render_views(png.replace(".png", "") + "-head", views=(("hfront", 0), ("hdiag", 40)),
                          centre=(0, 0, zc), scale=0.52, size=640, engine="CYCLES", samples=24)
    S.montage(files + head, png, cols=6)
    log("shape render", png)


# ---- per rig ------------------------------------------------------------------------------------

MQ.LOD_RANGE = ((("sd-",), 3, 3),
                (("hoop", "oring", "lash", "badge", "hbuckle", "hairtie", "radio", "handcuffs", "pouch", "buckle"), 0, 1),
                (("garter", "hstrap", "legstrap", "dropstrap", "holster", "cuff-", "wrist-", "stockband", "choker",
                  "underbust"), 0, 2),
                (("top", "jacket", "cap"), 0, 2))
MQ.LOCK_RIMS = {"top": 0.003, "jacket": 0.003, "cuff-": 0.003}
MQ.BOOT_RIM = 0.012
_MAT = {}


def fit_boots(role, rig, base, fitted, Lg, legs):
    """The tall boots on the rig's own feet (the base foot's length and width + 7 mm all round),
    the shaft onto the fitted leg up to 3 cm over the leg skin's cut edge, weighted like the base
    leg (thigh, shin, foot, toes)."""
    import officer_vice_tex as OT
    import bmesh
    body = max((o for o in base if o.type == "MESH"), key=lambda o: len(o.data.vertices))
    BP = S.verts(body)
    dom = SD.dominant(body)
    skin = fitted["skin"]
    bm = bmesh.new()
    bm.from_mesh(skin.data)
    out = []
    tree = G.bvh(legs)
    for side in ("Left", "Right"):
        sx = 1 if side == "Left" else -1
        rim = max((v.co.z for v in bm.verts if v.is_boundary and v.co.z < 0.72 and v.co.x * sx > 0.02), default=0.55)
        foot = np.array([d in (side + "Foot", side + "ToeBase") for d in dom]) & (BP[:, 2] < 0.3)
        F_ = BP[foot]
        lo, hi = F_.min(0), F_.max(0)
        b = fit_one_boot(f"{role}-boot-{side}", lo, hi, legs_axis(Lg, side), tree, rim + 0.03)
        S.transfer_weights(b, body, rig, smooth=1)
        G.restrict(b, {f"{side}UpLeg", f"{side}Leg", f"{side}Foot", f"{side}ToeBase"})
        OT.uv_into(b, "boots")
        b.data.materials.clear()
        b.data.materials.append(_MAT["m"])
        b.parent = rig
        out.append(b)
    bm.free()
    return out


def fit_rig(role, objs, Lc, legref):
    base = S.import_gltf(os.path.join(REPO, "public", "fps", "models", BASE[role]))
    rig = next(o for o in base if o.type == "ARMATURE")
    rig.name = f"{role}-rig"
    Lg, police = SB.game_landmarks(rig)
    M = SB.bone_maps(Lc, Lg, police)
    fitted = {k: SB.fit_object(o, role, rig, M, police) for k, o in objs.items()}
    br = fitted["briefs"]
    import bmesh
    rim = np.zeros(len(br.data.vertices), bool)
    bm = bmesh.new()
    bm.from_mesh(br.data)
    for v in bm.verts:
        rim[v.index] = v.is_boundary
    bm.free()
    S.set_verts(br, S.relax(br, S.verts(br), iters=2, factor=0.4, mask=~rim))
    MD.clear_of(br, [(G.bvh(fitted["skin"]), 0.004)])
    MD.clear_of(fitted["belt"], [(MD.outer_bvh(fitted["briefs"], fitted["skin"]), 0.0035)])
    legs = SB.fit_object(legref, role, rig, M, police)
    for b in fit_boots(role, rig, base, fitted, Lg, legs):
        fitted[b.name] = b
    bpy.data.objects.remove(legs)
    for o in base:
        if o.type == "MESH":
            bpy.data.objects.remove(o)
    return rig, fitted


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = argv[0] if argv and not argv[0].startswith("--") else os.path.join(S.HERE, "build", "officer_vice.glb")
    S.reset()
    objs, Lc, J, extras = design()
    if "--list" in argv:
        for k, o in objs.items():
            P = S.verts(o)
            print("PART", k, P.min(0).round(3).tolist(), P.max(0).round(3).tolist())
        return
    if "--shape" in argv:
        bpy.data.objects.remove(extras["full"])
        shape_render(objs, argv[argv.index("--shape") + 1], boots_in_bind(extras["legref"], Lc))
        if "--blend" in argv:
            bpy.ops.wm.save_as_mainfile(filepath=argv[argv.index("--blend") + 1])
        return
    import officer_vice_tex as OT
    weights(objs, extras)
    log("weights")
    budgets(objs, extras, Lc)
    clear_layers(objs, extras["full"])
    follow_briefs(objs["skin"], objs["briefs"])
    follow_top(objs["skin"], objs["top"], extras["top_field"])
    follow_jacket_skin(objs["skin"], objs["jacket"])
    log("layers cleared")
    bpy.data.objects.remove(extras["full"])
    for k, o in objs.items():
        log(f"  {k:18s} {G.tris(o):6d}")
    log("total", sum(G.tris(o) for o in objs.values()))
    boot_src = D.tall_boot(top=2.4)
    _MAT["m"] = OT.build(objs, boot_src, D.BOOT_RINGS, Lc, J, extras["pony_base"], extras["head"], extras["top_field"],
                         fast=FAST)
    bpy.data.objects.remove(boot_src)
    log("atlas")
    stand_ins(objs)
    report = {}
    for role in ("police", "terrorist"):
        rig, fitted = fit_rig(role, objs, Lc, extras["legref"])
        MQ.tag_lods(fitted)
        outfit = SK.merge(role, rig, fitted)
        MQ.tag_poses(outfit, rig)
        report[role] = {"triangles": outfit["triangles"], "vertices": len(outfit.data.vertices)}
        log("fitted", role, report[role])
    if "--blend" in argv:
        bpy.ops.wm.save_as_mainfile(filepath=argv[argv.index("--blend") + 1])
    raw = os.path.join(os.path.dirname(os.path.abspath(out)), f"{SKIN_ID}.export.glb")
    T.export(raw, report, SKIN_ID, {}, attributes=True)
    import subprocess
    # (the far level at 2.95k of the brief's 1.5-3k: the stand-ins need the room to stay closed)
    lods = subprocess.run(["node", os.path.join(S.HERE, "skin_lods.mjs"), raw, "--out", os.path.abspath(out),
                           "--levels", "12000:0.006,5200:0.015,2950:0.027"],
                          cwd=REPO, check=True, capture_output=True, text=True).stdout
    log(lods.strip())
    from PIL import Image
    atlas = np.asarray(Image.open(os.path.join(S.HERE, "build", SKIN_ID, "color.png")).convert("RGB")).astype(np.float32) / 255
    n = atlas.shape[0]
    u0, v0, u1, v1 = OT.CELLS["arm"]
    cell = atlas[int((1 - v1) * n):int((1 - v0) * n), int(u0 * n):int(u1 * n)]
    sk = cell.reshape(-1, 3)
    sk = sk[(sk.sum(1) > 0.9) & (sk[:, 0] > sk[:, 2] * 1.1) & (sk[:, 0] < sk[:, 1] * 1.6)]
    fa = OT.forearm_texture(np.median(sk, 0))
    fp = os.path.join(os.path.dirname(os.path.abspath(out)), f"{SKIN_ID}-forearm.webp")
    fa.save(fp, quality=86)
    log("first-person forearm", fp, np.median(sk, 0).round(3))


if __name__ == "__main__":
    main()
