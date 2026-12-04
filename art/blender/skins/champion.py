"""
The Champion (Hall of Champions): an original heavyweight boxing champion on the game's own Police
and Terrorist skeletons (owner's brief and reference image, 2026-12-04).

  python champion.py -- <out.glb> [--fast] [--blend <file>]

1. The body (champion_body): Jungle Jim's CC4 fighter (`sources/fighter`, CC BY) for the rig, the
   weights, the hands and the topology, reshaped onto Harshit Prajapati's muscular anatomy
   (`sources/anatomy`) and bulked to a heavyweight; the head is Nick Scott's African Male Bust
   (`sources/bust`) grafted on at the neck, with his own heavier brow, broader nose and jaw
   (champion_design.face_features). All in the fighter's bind space, as Mad Joker.
2. The outfit (champion_design): the beard, the trunks, the championship belt (the lion of
   `sources/lionhead`, the crown of `sources/crown`, the wreath of `sources/laurel`), the hooded
   robe with its skirt and fringe, the chain and lion medallion, the hand wraps; the boxing
   boots are fitted on each rig's own feet (sakura.py's way). Every part takes his weights; the
   robe's skirt, on each rig, the eight cosmetic bones `robe_<A-D><1|2>` (hung from the hips,
   swung by the game: character-cloak.ts) and some of each thigh's, so it follows the legs.
3. Textures (champion_tex): one atlas.
4. Export: both rigs in one GLB, levels of detail added by skin_lods.mjs.
"""
import bpy, json, math, os, sys, time
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import skinlib as S
import sakura_body as SB
import sakura_geo as G
import sakura_design as D
import skintex as T
import sakura as SK
import champion_body as CB
import champion_design as CD

REPO = os.path.abspath(os.path.join(S.HERE, "..", "..", ".."))
BASE = {"police": "police-swat.glb", "terrorist": "terrorist-fighter.glb"}
FIGHTER = os.path.join(S.HERE, "sources", "fighter", "scene.gltf")
# Triangles per part (LOD0 under the test's 35k with the boots; skin after the cuts).
BUDGET = {"skin": 10000, "robe_skin": 8200, "trunks": 1600, "beard": 1100, "wrap": 520, "hood": 2400}
T0 = time.time()
FAST = "--fast" in sys.argv
ARM = D.ARM_BONES
HEADISH = D.HEAD_BONES[:5]


def log(*a):
    print(f"[champion {time.time() - T0:6.1f}s]", *a, flush=True)


def hipish(n):
    return D.has(n, ("Hip", "Pelvis", "Waist", "Spine01"))


def spine(n):
    return D.has(n, ("Spine", "Waist", "Pelvis", "Hip")) and not D.has(n, ("Thigh",))


def not_arm_or_head(n):
    return not D.has(n, ARM + HEADISH)


def rigid_at(o, full, allowed, fallback):
    w = {k: v for k, v in G.weights_at(full, S.verts(o).mean(0)).items() if allowed(k)}
    s = sum(w.values())
    G.rigid(o, {k: v / s for k, v in w.items()} if w else fallback)


def decimate_skin(skin, target):
    """The skin to its budget, every region keeping its share: the face (the bust's part) and the
    eyes' rims most, then the hands, then the arms and the torso (bare, tattooed), then the legs;
    what the covers hide is cut afterwards (cut_skin). (Weights scale each vertex's collapse
    cost.)"""
    part = D.part_of_faces(skin)
    P = S.verts(skin)
    vpart = np.empty(len(P), object)
    for p, k in zip(skin.data.polygons, part):
        vpart[list(p.vertices)] = k
    hands = np.zeros(len(P), bool)
    for v in skin.data.vertices:
        for gg in v.groups:
            n = skin.vertex_groups[gg.group].name
            if gg.weight > 0.5 and D.has(n, ("Hand", "Thumb", "Index", "Mid", "Ring", "Pinky")):
                hands[v.index] = True
    face = (vpart == "face") & (P[:, 1] < 0.0) & (P[:, 2] > 1.68)
    # (The legs are bare from the trunks to the boots, under an open robe: at no weight their
    # shins came down to a few long slivers and the right one folded through its own bone line,
    # hole_check.py.)
    w = np.select([face, vpart == "face", hands, np.isin(vpart, ["arm", "body", "head", "bridge"]), vpart == "leg"],
                  [1.0, 0.55, 0.75, 0.35, 0.3], 0.0)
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


def cut_skin(skin, Lc, robe_obj, hood_obj):
    """Remove the skin no one can see, but for a margin under each cover's edges (drawn in 2.5 mm):
    under the trunks (between 3 cm below their waistband and 3 cm above their hems), the shins and
    feet in the boots, the back under the robe (more than 7 cm in from any of its edges) and the
    back of the scalp under the hood."""
    part = D.part_of_faces(skin)
    V = S.verts(skin)
    f = CD.trunk_field(V)
    vin = np.zeros(len(V), bool)
    bodyish = np.zeros(len(V), bool)
    for p, k in zip(skin.data.polygons, part):
        if k in ("body", "leg"):
            bodyish[list(p.vertices)] = True
    vdom = D.dominant(skin)
    armdom = np.array([d is not None and D.has(d, ARM) for d in vdom])
    # Under the trunks: 3 cm in from the waistband, but 11 cm up from the hems (the legs are
    # loose, 5 cm off the thigh: a look up between the legs saw past a 3 cm margin into them).
    side = np.clip((np.abs(V[:, 0]) - 0.1) / 0.08, 0, 1)
    from_top = CD.trunk_top(V) - V[:, 2]
    from_hem = V[:, 2] - (CD.TRUNK_HEM + 0.025 * side)
    vin |= bodyish & (from_top > 0.03) & (from_hem > 0.11) & ~armdom
    vin |= bodyish & (V[:, 2] < 0.25)  # in the boots (their tops at 0.30 on both rigs)
    # Under the robe's back: deep in from its edges (from its own boundary loops).
    from mathutils.kdtree import KDTree
    RP = S.verts(robe_obj)
    # (The robe is solid by now: its edges are its rim faces, material slot 2.)
    rim = np.zeros(len(RP), bool)
    for p in robe_obj.data.polygons:
        if p.material_index == 2:
            rim[list(p.vertices)] = True
    bnd = np.nonzero(rim if rim.any() else G.boundary_mask(robe_obj))[0]
    kd = KDTree(len(bnd))
    for i, v in enumerate(bnd):
        kd.insert(RP[v], i)
    kd.balance()
    # (Not toward the armpits: inside the wide sleeves a look up from under the arm reached the
    # cut there at the far levels, hole_check.py --lod 3.)
    back = (V[:, 1] > Lc["Hips"][1] + 0.03) & (V[:, 2] > CD.ROBE_WAIST + 0.06) & (V[:, 2] < Lc["Neck"][2] - 0.06) \
        & (np.abs(V[:, 0]) < 0.12) & ~armdom
    for i in np.nonzero(back)[0]:
        if kd.find(V[i])[2] > 0.07:
            vin[i] = True
    kill = np.array([all(vin[list(p.vertices)]) for p in skin.data.polygons])
    G.delete_faces(skin, kill)
    P = S.verts(skin)
    N = G.vertex_normals(skin)
    f = CD.trunk_field(P)
    pull = np.clip(f / 0.012, 0, 1) * 0.0025 * (P[:, 2] > 0.6)
    S.set_verts(skin, P - N * pull[:, None])


def budget_skin(skin, Lc, robe_obj, hood_obj, target):
    pre = int(target * 1.35)
    for _ in range(4):
        trial = skin.copy()
        trial.data = skin.data.copy()
        G.link(trial)
        decimate_skin(trial, pre)
        cut_skin(trial, Lc, robe_obj, hood_obj)
        got = G.tris(trial)
        if abs(got - target) < target * 0.03:
            break
        bpy.data.objects.remove(trial)
        pre = int(pre * target / got)
        trial = None
    if trial is None:
        trial = skin.copy()
        trial.data = skin.data.copy()
        G.link(trial)
        decimate_skin(trial, pre)
        cut_skin(trial, Lc, robe_obj, hood_obj)
    bpy.data.objects.remove(skin)
    trial.name = "src-skin"
    return trial


def solidify(o, thickness, lining=True):
    """A cloth part's thickness: its inner side the lining (material slot 1), its rim the edge
    (slot 2), for champion_tex to place in their own cells."""
    while len(o.data.materials) < 3:
        o.data.materials.append(bpy.data.materials.new(f"{o.name}-slot{len(o.data.materials)}"))
    for p in o.data.polygons:
        p.material_index = 0
    G.apply_mod(o, "SOLIDIFY", thickness=thickness, offset=-1.0, use_rim=True, use_even_offset=True,
                use_quality_normals=True, material_offset=1 if lining else 0, material_offset_rim=2)
    G.triangulate(o)


def design():
    """The whole look in the fighter's bind space: ({name: object}, Lc, J)."""
    skin, eyes, Lc, J, A, bust = CB.build(FIGHTER)
    CB.heavyweight(skin, Lc, J)
    CD.face_features(skin, J)
    full = skin.copy()
    full.data = skin.data.copy()
    full.name = "src-skin-full"
    G.link(full)
    beard = CD.beard(skin, J)
    trunks = CD.trunks(skin, Lc)
    G.decimate_to(trunks, BUDGET["trunks"])
    belt = CD.belt(trunks, Lc)
    lo = skin.copy()
    lo.data = skin.data.copy()
    lo.name = "src-skin-lo"
    G.link(lo)
    decimate_skin(lo, BUDGET["robe_skin"])
    robe, fringe = CD.robe(lo, [skin, trunks] + list(belt.values()), Lc)
    bpy.data.objects.remove(lo)
    hood = CD.hood([skin, beard, eyes], [robe], J, Lc, cols=40, rows=20)
    chain, medal = CD.chain(skin, Lc)
    wraps = CD.wraps(skin, Lc)
    for w in wraps:
        G.decimate_to(w, BUDGET["wrap"])
    log("designed")

    # ---- weights (his bones), from the whole skin -------------------------------------------
    G.weights_from(beard, full, smooth_iters=1, only=lambda n: D.has(n, HEADISH + ("Neck",)))
    G.weights_from(trunks, full, smooth_iters=2, only=lambda n: not D.has(n, ARM + HEADISH + ("Neck", "Clavicle")))
    G.weights_from(belt["belt"], full, smooth_iters=3, only=hipish)
    for k in ("plate", "plateinner", "lion", "crown", "laurel", "gems", "sideplate-L", "sideplate-R"):
        if k == "gems":
            G.weights_from(belt[k], full, smooth_iters=3, only=hipish)
        else:
            rigid_at(belt[k], full, hipish, {"Pelvis": 1.0})
    G.weights_from(robe, full, smooth_iters=3, only=lambda n: not D.has(n, HEADISH + ("Hand", "Thumb", "Index", "Mid", "Ring", "Pinky")))
    G.weights_from(fringe, full, smooth_iters=3, only=lambda n: not D.has(n, ARM + HEADISH))
    G.weights_from(hood, full, smooth_iters=3, only=lambda n: not D.has(n, ARM))
    G.weights_from(chain, full, smooth_iters=3, only=not_arm_or_head)
    rigid_at(medal, full, spine, {"Spine02": 1.0})
    for w in wraps:
        G.weights_from(w, full, smooth_iters=1, only=lambda n: D.has(n, ARM))
    log("weights")

    # ---- thickness ----------------------------------------------------------------------------
    # (Decimated before the thickness: a collapse after it would take the thin rim strips first.)
    G.decimate_to(hood, int(BUDGET["hood"] * 0.46))
    solidify(robe, 0.004)
    solidify(hood, 0.005)

    # ---- the skin to its budget, cut under the covers -----------------------------------------
    skin = budget_skin(skin, Lc, robe, hood, BUDGET["skin"])
    bpy.data.objects.remove(full)
    objs = {"skin": skin, "eyes": eyes, "beard": beard, "trunks": trunks, "robe": robe, "fringe": fringe,
            "hood": hood, "chain": chain, "medallion": medal, "wrap-L": wraps[0], "wrap-R": wraps[1]}
    objs.update(belt)
    for k, o in objs.items():
        log(f"  {k:14s} {G.tris(o):6d}")
    log("total", sum(G.tris(o) for o in objs.values()))
    return objs, Lc, J


# ---- the robe's cosmetic bones (per rig) ----------------------------------------------------------

# Four chains of two round the skirt (azimuth from the front, + to his left): the left side, the
# left of the back, the right of the back, the right side; each hung from the hips.
ROBE_CHAINS = (("A", 80.0), ("B", 150.0), ("C", -150.0), ("D", -80.0))
# How much of the skirt follows the thigh on its side (the rest hangs from the chains): the side
# panels the most (a stride or a seat carries them), the back less.
LEG_FOLLOW = {"A": 0.55, "B": 0.35, "C": 0.35, "D": 0.55}


def add_robe_bones(rig, robe_o):
    """The robe's chains on `rig` (edit bones under Hips): each chain's top on the skirt's waist
    row at its azimuth, a little inside the cloth; the first bone to the knees' height, the second
    to the hem. Returns ({tag: (b1, b2)}, frame) for robe_weights."""
    J = S.bone_heads(rig)
    hips = J["Hips"]
    P = S.verts(robe_o)
    a = robe_o.data.attributes["skirt_h"]
    H = np.empty(len(P), np.float32)
    a.data.foreach_get("value", H)
    sk = H >= 0
    zt, zb = P[sk & (H < 0.02), 2].mean(), P[sk & (H > 0.98), 2].mean()
    knee = (J["LeftLeg"][2] + J["RightLeg"][2]) / 2
    c = np.array([hips[0], hips[1]])
    bpy.context.view_layer.objects.active = rig
    for x in bpy.context.view_layer.objects:
        x.select_set(x is rig)
    bpy.ops.object.mode_set(mode="EDIT")
    eb = rig.data.edit_bones
    inv = rig.matrix_world.inverted()
    chains = {}
    az_all = np.degrees(np.arctan2(P[:, 0] - c[0], -(P[:, 1] - c[1])))
    for tag, az in ROBE_CHAINS:
        d = np.array([math.sin(math.radians(az)), -math.cos(math.radians(az))])
        near = sk & (np.abs(((az_all - az + 180) % 360) - 180) < 12)
        r_top = np.hypot(*(P[near & (H < 0.1), :2] - c).T).mean() if (near & (H < 0.1)).any() else 0.17
        r_bot = np.hypot(*(P[near & (H > 0.9), :2] - c).T).mean() if (near & (H > 0.9)).any() else 0.25
        z_mid = knee + 0.02
        r_mid = r_top + (r_bot - r_top) * (zt - z_mid) / max(zt - zb, 1e-3)
        top = (c[0] + d[0] * (r_top - 0.02), c[1] + d[1] * (r_top - 0.02), zt)
        mid = (c[0] + d[0] * (r_mid - 0.02), c[1] + d[1] * (r_mid - 0.02), z_mid)
        bot = (c[0] + d[0] * (r_bot - 0.02), c[1] + d[1] * (r_bot - 0.02), zb)
        b1 = eb.new(f"robe_{tag}1")
        b1.head, b1.tail = inv @ Vector(top), inv @ Vector(mid)
        b1.parent = eb["Hips"]
        b2 = eb.new(f"robe_{tag}2")
        b2.head, b2.tail = b1.tail, inv @ Vector(bot)
        b2.parent = b1
        b2.use_connect = True
        chains[tag] = (b1.name, b2.name)
    bpy.ops.object.mode_set(mode="OBJECT")
    return chains, {"c": c, "zt": zt, "zb": zb, "z_mid": knee + 0.02}


def robe_weights(o, chains, frame):
    """The skirt's weights on the fitted robe: from the waist down its own (the body's, from the
    fit) give way to the chains (by azimuth between the neighbouring chains; the first bone to the
    knees, the second below) and the thigh of its side (LEG_FOLLOW)."""
    P = S.verts(o)
    a = o.data.attributes["skirt_h"]
    H = np.empty(len(P), np.float32)
    a.data.foreach_get("value", H)
    names = {g.index: g.name for g in o.vertex_groups}
    c = frame["c"]
    az = np.degrees(np.arctan2(P[:, 0] - c[0], -(P[:, 1] - c[1])))
    tags = [t for t, _ in ROBE_CHAINS]
    cen = np.array([a_ for _, a_ in ROBE_CHAINS])
    for vi in np.nonzero(H >= 0)[0]:
        h = float(H[vi])
        take = float(np.clip(h / 0.22, 0, 1))
        take = take * take * (3 - 2 * take)
        if take <= 0:
            continue
        v = o.data.vertices[int(vi)]
        own = {names[g.group]: g.weight * (1 - take) for g in v.groups if g.weight > 0}
        # Between neighbouring chains by azimuth (front gap: the nearest side chain alone).
        x = az[vi]
        d = (x - cen + 180) % 360 - 180
        order = np.argsort(np.abs(d))
        i0, i1 = order[0], order[1]
        span = abs(((cen[i1] - cen[i0]) + 180) % 360 - 180)
        w0 = 1.0 - min(1.0, abs(d[i0]) / max(span, 1e-6)) if abs(d[i0]) < span and abs(d[i1]) < span else 1.0
        mix = {tags[i0]: w0, tags[i1]: 1 - w0} if w0 < 1 else {tags[i0]: 1.0}
        low = float(np.clip((frame["z_mid"] + 0.06 - P[vi, 2]) / 0.12, 0, 1))
        out = dict(own)
        side = "LeftUpLeg" if P[vi, 0] > 0 else "RightUpLeg"
        for tag, wt in mix.items():
            if wt <= 0:
                continue
            f = LEG_FOLLOW[tag]
            out[side] = out.get(side, 0) + take * wt * f
            b1, b2 = chains[tag]
            out[b1] = out.get(b1, 0) + take * wt * (1 - f) * (1 - low)
            out[b2] = out.get(b2, 0) + take * wt * (1 - f) * low
        # At most four, renormalised.
        top = sorted(out.items(), key=lambda kv: -kv[1])[:4]
        s = sum(w for _, w in top)
        for g in list(v.groups):
            o.vertex_groups[names[g.group]].remove([int(vi)])
        for n, w in top:
            if w / s < 1e-4:
                continue
            vg = o.vertex_groups.get(n) or o.vertex_groups.new(name=n)
            vg.add([int(vi)], w / s, "REPLACE")
            names = {g.index: g.name for g in o.vertex_groups}


def copy_weights_nearest(dst, src):
    """Each vertex of `dst` the weights of the nearest vertex of `src` (the fringe: the hem's)."""
    from mathutils.kdtree import KDTree
    SP = S.verts(src)
    kd = KDTree(len(SP))
    for i, p in enumerate(SP):
        kd.insert(p, i)
    kd.balance()
    sn = {g.index: g.name for g in src.vertex_groups}
    for g in list(dst.vertex_groups):
        dst.vertex_groups.remove(g)
    for i, p in enumerate(S.verts(dst)):
        _, j, _ = kd.find(p)
        for g in src.data.vertices[j].groups:
            if g.weight <= 0:
                continue
            n = sn[g.group]
            vg = dst.vertex_groups.get(n) or dst.vertex_groups.new(name=n)
            vg.add([i], g.weight, "REPLACE")


# ---- boots ----------------------------------------------------------------------------------------

_BOOT = {}


def boot_source():
    if "o" not in _BOOT:
        o, _ = CD.boxing_boot()
        o.hide_render = True
        _BOOT["o"] = o
    return _BOOT["o"]


def fit_boots(role, rig, base, height=0.30):
    """The boxing boots on the rig's own feet (as sakura.fit_boots: the base body's foot length
    and width + 6 mm all round), the shaft to mid-calf."""
    raw = boot_source()
    body = max((o for o in base if o.type == "MESH"), key=lambda o: len(o.data.vertices))
    BP = S.verts(body)
    dom = D.dominant(body)
    out = []
    for side in ("Left", "Right"):
        foot = np.array([d in (side + "Foot", side + "ToeBase") for d in dom]) & (BP[:, 2] < 0.3)
        F = BP[foot]
        lo, hi = F.min(0), F.max(0)
        b = raw.copy()
        b.data = raw.data.copy()
        b.name = f"{role}-boot-{side}"
        G.link(b)
        b.hide_render = False
        Q = S.verts(b)
        qlo, qhi = Q.min(0), Q.max(0)
        length, width = (hi[1] - lo[1]) + 0.012, (hi[0] - lo[0]) + 0.012
        k = np.array([width / (qhi[0] - qlo[0]), length / (qhi[1] - qlo[1]), height / (qhi[2] - qlo[2])])
        c_src = np.array([(qlo[0] + qhi[0]) / 2, (qlo[1] + qhi[1]) / 2, qlo[2]])
        c_dst = np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, max(lo[2], 0.0)])
        S.set_verts(b, (Q - c_src) * k + c_dst)
        S.transfer_weights(b, body, rig, smooth=1)
        G.restrict(b, {f"{side}Leg", f"{side}Foot", f"{side}ToeBase"})
        b.parent = rig
        out.append(b)
    return out


# ---- per rig --------------------------------------------------------------------------------------

LAYERS = (
    ("trunks", ("belt",), 0.003),
    ("robe", ("hood",), 0.004),
)


def fit_rig(role, objs, Lc):
    import mad_joker as MJ
    base = S.import_gltf(os.path.join(REPO, "public", "fps", "models", BASE[role]))
    rig = next(o for o in base if o.type == "ARMATURE")
    rig.name = f"{role}-rig"
    Lg, police = SB.game_landmarks(rig)
    M = SB.bone_maps(Lc, Lg, police)
    fitted = {k: SB.fit_object(o, role, rig, M, police) for k, o in objs.items()}
    chains, frame = add_robe_bones(rig, fitted["robe"])
    robe_weights(fitted["robe"], chains, frame)
    copy_weights_nearest(fitted["fringe"], fitted["robe"])
    for under, over, margin in LAYERS:
        MJ.lift_over(fitted[under], [fitted[k] for k in over if k in fitted], margin)
    boots = fit_boots(role, rig, base)
    SK.tuck_hems(fitted["skin"], boots)
    for b in boots:
        fitted[b.name] = b
    return rig, base, fitted


# After level 2 these leave: the belt's sculptures, the medallion and the robe's fringe (their
# UV seams held the far level up), the beard and the wraps (open shells over the skin whose
# locked borders did the same: 4.5k triangles at level 3 with them). The face's stubble and the
# skin's hands stand in for them there.
LOD_RANGE = ((("gems", "laurel", "crown", "medallion", "beard", "wrap", "fringe", "lion"), 0, 2),)


LOD_LEVELS = "12000:0.006,5200:0.018,2500:0.027"


def tag_lods(fitted, rig):
    import mad_joker as MJ
    MJ.LOD_RANGE = LOD_RANGE
    MJ.LOCK_RIMS = ()
    MJ.tag_lods(fitted)
    lock_thin(fitted, rig)


def lock_thin(fitted, rig):
    """The boots' collars kept at every level (as "_lodlock", skin_lods.mjs): at level 3 the
    collar's rings came down onto fewer and the calf's skin, tucked inside them, showed past the
    back of the collar (hole_check.py --lod 3)."""
    n = 0
    for k, o in fitted.items():
        if "-boot-" not in k:
            continue
        P = S.verts(o)
        lock = np.zeros(len(P), np.float32)
        a = o.data.attributes.get("_lodlock")
        a.data.foreach_get("value", lock)
        lock[P[:, 2] > P[:, 2].max() - 0.025] = 1
        a.data.foreach_set("value", lock)
        n += int(lock.sum())
    log(f"  lod: the boots keep {n} collar vertices")


def main():
    import mad_joker as MJ
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = argv[0] if argv and not argv[0].startswith("--") else os.path.join(S.HERE, "build", "the_champion.glb")
    S.reset()
    objs, Lc, J = design()
    import champion_tex as X
    X.build(objs, {"objects": [boot_source()]}, Lc, J, fast=FAST)
    log("atlas")
    report = {}
    for role in ("police", "terrorist"):
        rig, base, fitted = fit_rig(role, objs, Lc)
        tag_lods(fitted, rig)
        outfit = SK.merge(role, rig, fitted)
        MJ.tag_poses(outfit, rig)
        report[role] = {"triangles": outfit["triangles"], "vertices": len(outfit.data.vertices)}
        log("fitted", role, report[role])
    if "--blend" in argv:
        bpy.ops.wm.save_as_mainfile(filepath=argv[argv.index("--blend") + 1])
    raw = os.path.join(S.HERE, "build", "the_champion.export.glb")
    T.export(raw, report, "the_champion", {}, attributes=True)
    import subprocess
    # (Level 2 may err 1.8 cm, not 1.5: the boots' locked collars held it over 7k triangles.)
    lods = subprocess.run(["node", os.path.join(S.HERE, "skin_lods.mjs"), raw, "--out", os.path.abspath(out),
                           "--levels", LOD_LEVELS],
                          cwd=REPO, check=True, capture_output=True, text=True).stdout
    log(lods.strip())
    fa = X.forearm_texture()
    fp = os.path.join(os.path.dirname(os.path.abspath(out)), "the_champion-forearm.webp")
    fa.save(fp, quality=86)
    log("first-person forearm", fp)


if __name__ == "__main__":
    main()
