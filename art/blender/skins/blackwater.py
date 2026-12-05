"""
Blackwater Raider (mythic, Blackwater Corsairs): a modern maritime raider on the game's own Police
and Terrorist skeletons (owner's brief and concept image, 2026-12-05; the sources and their
licences: blackwater_raider.assets.md and blackwater_raider.licenses.json).

  python blackwater.py -- <out.glb> [--fast] [--blend <file>] [--look <dir>]

1. The body (blackwater_body): Jungle Jim's CC4 fighter (`sources/fighter`, CC BY) drawn onto the
   muscular anatomy (`sources/anatomy`) as The Champion's, but athletic, not a heavyweight; read
   in his bind pose with his own weights.
2. The look, designed round him in that space (blackwater_design): the wrapped head (the shemag
   over the crown and face, two rolled turns round the neck, a tail down the back), amber
   goggles, the charcoal tank, the chest rig with its
   leather pouches and brass canisters, the gold chains and compass pendant, the leather belt
   with the anchor buckle, the burgundy sash, the cargo trousers, the watch and wristbands, the
   boots. Every part takes his weights and is fitted to each rig by the same bone maps as Sakura
   Rogue (sakura_body), so cloth and skin move together; hitboxes, animation, IK and the camera
   stay the base characters'.
3. Textures (blackwater_tex): one atlas; the textile art, the tattoos (blackwater_ink), the
   fingerless gloves, the cloth, leather and metal.
4. Export: both rigs in one GLB; levels of detail added by skin_lods.mjs, with The Undertaker's
   dark far core (head, neck, torso, arms, forearms, legs) closing the far levels, and the skin
   under the tank sunk so the far levels never lift it through (sink_under).
"""
import bpy, math, os, sys, time
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import skinlib as S
import sakura_body as SB
import sakura_geo as G
import sakura_design as D
import skintex as T
import sakura as SK
import mad_joker as MJ
import mad_joker_design as MD
import blackwater_body as BB
import blackwater_design as BD
import blackwater_tex as X

REPO = os.path.abspath(os.path.join(S.HERE, "..", "..", ".."))
BASE = {"police": "police-swat.glb", "terrorist": "terrorist-fighter.glb"}
FIGHTER = os.path.join(S.HERE, "sources", "fighter", "scene.gltf")
BUDGET = {"skin": 8000, "trousers": 3000, "wrap-head": 2200, "roll": 1500, "lens": 400, "frame": 500}
T0 = time.time()
FAST = "--fast" in sys.argv
ARM = D.ARM_BONES
HEADISH = D.HEAD_BONES[:5]


def log(*a):
    print(f"[blackwater {time.time() - T0:6.1f}s]", *a, flush=True)


def spine(n):
    return D.has(n, ("Spine", "Waist", "Pelvis", "Hip")) and not D.has(n, ("Thigh",))


def hipish(n):
    return D.has(n, ("Hip", "Pelvis", "Waist", "Spine01"))


def torso_no_arms(n):
    return not D.has(n, ARM + HEADISH)


def neckish(n):
    return D.has(n, ("Neck", "Spine02", "Clavicle", "Head")) and not D.has(n, ARM)


rigid_at = MJ.rigid_at


def chk(tag, o):
    bad = int((~np.isfinite(S.verts(o))).any(1).sum())
    log(f"chk {tag}: {bad} NaN of {len(o.data.vertices)}")


def design():
    """The whole look in the fighter's bind space: ({name: object}, boot source, Lc, J, extra)."""
    skin, Lc, J = BB.build(FIGHTER)
    full = skin.copy()
    full.data = skin.data.copy()
    full.name = "src-skin-full"
    G.link(full)
    wrap = BD.shemag(skin)
    G.decimate_to(wrap, BUDGET["wrap-head"])
    upper, lower = BD.neck_rolls(skin, J)
    BD.sink_under(skin, [wrap, upper], zmin=1.58)
    lens, frame = BD.goggles(skin, wrap, J)
    G.decimate_to(lens, BUDGET["lens"])
    G.decimate_to(frame, BUDGET["frame"])
    # (Mad Joker's field is NaN everywhere for this body: its strap paths repeat points, and a
    # zero-length segment's distance is NaN. So the tank stays whole, a vest, and the skin under it
    # sinks where the tank itself covers it: sink_under.)
    top, top_field, _ = MD.tank_top(skin)
    pants = MD.trousers(skin, Lc, top)
    G.decimate_to(pants, BUDGET["trousers"])
    pockets = MD.cargo_pocket(pants, Lc, "Left") + MD.cargo_pocket(pants, Lc, "Right")
    BD.keep_off(lower, [skin, top], 0.004, reach=0.05, iters=3)
    rig = BD.chest_rig(skin, top)
    belt = BD.belt(pants, Lc)
    neck = BD.necklace([skin, top, lower], [o for o in rig if "hstrap" in o.name or o.name == "src-rig"])
    sash = BD.sash(pants, top, skin)
    tail = BD.back_tail([skin, top, lower] + [o for o in rig if "hstrap" in o.name or o.name == "src-rigband"])
    wrists = BD.wrist_gear(skin, Lc, J)
    boot = SK.boot_source()
    log("designed")

    # ---- weights (his bones), from the whole skin ------------------------------------------------
    G.weights_from(wrap, full, smooth_iters=2, only=lambda n: D.has(n, HEADISH + ("Neck",)))
    G.weights_from(upper, full, smooth_iters=3, only=lambda n: D.has(n, ("Neck", "Head", "Spine02")))
    G.weights_from(lower, full, smooth_iters=3, only=neckish)
    for o in (lens, frame):
        G.rigid(o, {"Head": 1.0})
    for o in [top, pants] + pockets:
        G.weights_from(o, full, smooth_iters=2)
    for o in rig:
        n = o.name
        if "hstrap" in n:
            G.weights_from(o, full, smooth_iters=2)
        elif n in ("src-rig", "src-rigband"):
            G.weights_from(o, full, smooth_iters=2, only=spine)
        else:
            rigid_at(o, full, spine if "adjuster" not in n else torso_no_arms, {"Spine02": 1.0})
    for o in neck:
        if "chain" in o.name:
            G.weights_from(o, full, smooth_iters=3, only=torso_no_arms)
        else:
            G.rigid(o, {"Spine02": 1.0})
    G.weights_from(sash[0], full, smooth_iters=2, only=hipish)
    for o in sash[1:]:
        G.weights_from(o, full, smooth_iters=4, only=hipish)  # tails get cosmetic bones at fit time
    G.weights_from(tail, full, smooth_iters=3, only=torso_no_arms)
    for o in wrists:
        n = o.name
        side = "L" if n.endswith("-L") or n in ("src-watchband", "src-watchface") else "R"
        if "knuckles" in n:
            G.rigid(o, {f"{side}_Hand": 1.0})
        else:
            G.weights_from(o, full, smooth_iters=2, only=lambda b, s=side: D.has(b, (f"{s}_Forearm", f"{s}_Hand")))
    G.weights_from(belt[0], full, smooth_iters=2, only=hipish)
    for o in belt[1:]:
        rigid_at(o, full, hipish, {"Pelvis": 1.0})
    log("weights")

    skin = budget_skin(skin, top_field, Lc, BUDGET["skin"])
    bpy.data.objects.remove(full)
    objs = {"skin": skin, "wrap-head": wrap, "wrap-neck-upper": upper, "wrap-neck-lower": lower,
            "goggle-lens": lens, "goggle-frame": frame, "top": top, "trousers": pants}
    for o in pockets + rig + belt + neck + sash + [tail] + wrists:
        objs[o.name[4:]] = o
    for k, o in objs.items():
        log(f"  {k:18s} {G.tris(o):6d}")
    for k, o in objs.items():
        bad = int((~np.isfinite(S.verts(o))).any(1).sum())
        if bad:
            log(f"  NaN verts in {k}: {bad}")
    log("total", sum(G.tris(o) for o in objs.values()), "+ boots", 2 * G.tris(boot))
    eyes = (np.asarray(J["CC_Base_L_Eye"]) + np.asarray(J["CC_Base_R_Eye"])) / 2
    head_centre = eyes + np.array([0.0, 0.075, 0.0])
    return objs, boot, Lc, J, {"top_field": top_field, "head_centre": head_centre}


def ring_offsets(N, r, n=6):
    ref = np.where(np.abs(N[:, 2:3]) < 0.9, [[0, 0, 1.0]], [[1.0, 0, 0]])
    e1 = np.cross(N, ref)
    e1 /= np.maximum(np.linalg.norm(e1, axis=1, keepdims=True), 1e-9)
    e2 = np.cross(N, e1)
    return [0 * e1] + [(math.cos(a) * e1 + math.sin(a) * e2) * r for a in np.linspace(0, 2 * math.pi, n, endpoint=False)]


def covered(V, N, tree, reach=0.03, margin=0.025):
    """Vertices the tank covers within reach along the normal, and the same from four points
    `margin` round it: deep under the tank, not near its edges (the far levels pulled the tank in,
    and the skin under it showed through)."""
    out = np.ones(len(V), bool)
    ref = np.where(np.abs(N[:, 2:3]) < 0.9, [[0, 0, 1.0]], [[1.0, 0, 0]])
    e1 = np.cross(N, ref)
    e1 /= np.maximum(np.linalg.norm(e1, axis=1, keepdims=True), 1e-9)
    e2 = np.cross(N, e1)
    for off in (0 * e1, margin * e1, -margin * e1, margin * e2, -margin * e2):
        for i in np.flatnonzero(out):
            if tree.ray_cast(Vector(V[i] + off[i]), Vector(N[i]), reach)[0] is None:
                out[i] = False
    return out


def sink_under(skin, top):
    """The skin under the tank sinks, continuously: 1 cm where the tank covers a 1 cm ring round
    it, 2.5 cm where it covers a 2.5 cm ring. At the far levels the tank and the skin both cave
    in (1.5 cm error at level 2), and the skin had showed through the tank in patches; kept, not
    cut, it still closes the body."""
    tree = G.bvh(top)
    P, N = S.verts(skin), np.nan_to_num(G.vertex_normals(skin))
    depth = np.zeros(len(P))
    for r, d in ((0.01, 0.01), (0.025, 0.015)):
        share = np.mean([covered(P + o, N, tree, margin=0.0) for o in ring_offsets(N, r, 8)], axis=0)
        depth += np.clip((share - 0.4) / 0.6, 0, 1) * d
    S.set_verts(skin, P - N * depth[:, None])
    log("skin under the tank: sunk", int((depth > 0.02).sum()), "vertices 2+ cm")


def cut_skin(skin, top_field, Lc):
    """Remove the skin under the tank, the trousers and the boots, but for a margin under their
    edges (drawn 2.5 mm in). The head stays whole under the wrap."""
    part = D.part_of_faces(skin)
    V = S.verts(skin)
    tv, pv = top_field(V), MD.trouser_field(V)
    vin = np.zeros(len(V), bool)
    torso = np.zeros(len(V), bool)
    legbody = np.zeros(len(V), bool)
    legs = np.zeros(len(V), bool)
    for p, k in zip(skin.data.polygons, part):
        vs = list(p.vertices)
        torso[vs] |= k in ("body", "leg", "arm")
        legbody[vs] |= k in ("leg", "body")
        legs[vs] |= k == "leg"
    vdom = D.dominant(skin)
    armdom = np.array([d is not None and D.has(d, ARM) for d in vdom])
    vin |= legbody & (pv > 0.045)
    vin |= legs & (V[:, 2] < 0.32)
    kill = np.array([all(vin[list(p.vertices)]) for p in skin.data.polygons])
    G.delete_faces(skin, kill)
    P = S.verts(skin)
    N = np.nan_to_num(G.vertex_normals(skin))
    tv, pv = top_field(P), MD.trouser_field(P)
    pull = np.maximum(np.clip(tv / 0.012, 0, 1), np.clip(pv / 0.012, 0, 1)) * 0.0025
    pull = np.nan_to_num(pull)
    S.set_verts(skin, P - N * pull[:, None])


def budget_skin(skin, top_field, Lc, target):
    pre = target * 2
    trial = None
    for _ in range(4):
        trial = skin.copy()
        trial.data = skin.data.copy()
        G.link(trial)
        SK.decimate_skin(trial, pre)
        cut_skin(trial, top_field, Lc)
        got = G.tris(trial)
        if abs(got - target) < target * 0.03:
            break
        bpy.data.objects.remove(trial)
        trial = None
        pre = int(pre * target / got)
    if trial is None:
        trial = skin.copy()
        trial.data = skin.data.copy()
        G.link(trial)
        SK.decimate_skin(trial, pre)
        cut_skin(trial, top_field, Lc)
    bpy.data.objects.remove(skin)
    trial.name = "src-skin"
    return trial


def look(objs, boot, out_dir, tag="design"):
    """Renders of the bind-space design (no textures: one colour per part) to look at."""
    os.makedirs(out_dir, exist_ok=True)
    sc = bpy.context.scene
    sc.display.shading.color_type = "RANDOM"
    files = S.render_views(os.path.join(out_dir, tag), views=(("front", 0), ("side", 90), ("back", 180), ("diag", 35)),
                           centre=(0, 0, 0.95), scale=2.1, size=520)
    S.montage(files, os.path.join(out_dir, f"{tag}.png"))
    files = S.render_views(os.path.join(out_dir, tag + "-up"), views=(("front", 0), ("side", 90), ("back", 180), ("diag", 35)),
                           centre=(0, 0, 1.45), scale=0.85, size=520)
    S.montage(files, os.path.join(out_dir, f"{tag}-up.png"))


# ---- fit, cosmetic bones, layers, levels of detail ------------------------------------------------

# After the fit each layer is lifted clear of what it lies on (the fit moves both by nearly the
# same weights; "nearly" lets the cloth under show through in stripes).
LAYERS = (
    ("top", ("hstrap-L", "hstrap-R", "adjuster-L", "adjuster-R", "rigband", "chain-short", "chain-long",
             "wrap-neck-lower", "backtail", "sash"), 0.0035),
    ("trousers", ("belt", "sash", "sashtail0", "sashtail1"), 0.003),
    ("hstrap-L", ("backtail", "chain-long", "chain-short"), 0.003),
    ("hstrap-R", ("backtail", "chain-long", "chain-short"), 0.003),
    ("rigband", ("backtail",), 0.003),
    ("belt", ("buckle",), 0.0015),
)

# Small things that cover nothing leave the far levels: the chains, the beads, the medallion,
# the watch face, the knuckle domes, the canisters and the adjusters.
LOD_RANGE = ((("chain", "beads", "cord-R", "medallion", "adjuster", "buckleanchor"), 0, 1),
             (("watchface", "knuckles", "canister", "pendant", "sashknot", "skullpouch", "pouches", "sashtail",
               "backtail", "buckle", "watchband", "wristband"), 0, 2),
             (("core-",), 2, 3))
LOCK_RIMS = ("top",)


def add_tail_bones(rig, fitted):
    """The cosmetic bones on `rig`: the scarf's tail down the back on one cloak chain (cloak_M1,
    cloak_M2 under Spine2: the game's cloak swing, character-cloak.ts), each sash tail on a robe
    chain (robe_A for the inner tail, robe_B the outer, under Hips: the robe's stiffer swing).
    Each chain's first bone from a quarter of the way down its cloth to two thirds, the second to
    the hem, 1.5 cm inside the cloth. Returns {object key: (b1, b2, parent, z_top, z_bot)}."""
    from mathutils import Vector
    J = S.bone_heads(rig)
    bpy.context.view_layer.objects.active = rig
    for x in bpy.context.view_layer.objects:
        x.select_set(x is rig)
    bpy.ops.object.mode_set(mode="EDIT")
    eb = rig.data.edit_bones
    inv = rig.matrix_world.inverted()
    chains = {}
    for key, tag, parent in (("backtail", "cloak_M", "Spine2"), ("sashtail0", "robe_A", "Hips"), ("sashtail1", "robe_B", "Hips")):
        P = S.verts(fitted[key])
        zt, zb = P[:, 2].max(), P[:, 2].min()
        inward = np.array([0, -1.0, 0]) if key == "backtail" else np.array([0, 1.0, 0])

        def at(f):
            z = zt + (zb - zt) * f
            near = P[np.abs(P[:, 2] - z) < 0.02]
            c = near.mean(0) if len(near) else P.mean(0)
            return Vector(c + inward * 0.015)
        b1 = eb.new(f"{tag}1")
        b1.head, b1.tail = inv @ at(0.22), inv @ at(0.62)
        b1.parent = eb[parent]
        b2 = eb.new(f"{tag}2")
        b2.head, b2.tail = b1.tail, inv @ at(1.0)
        b2.parent = b1
        b2.use_connect = True
        chains[key] = (b1.name, b2.name, parent, zt, zb)
    bpy.ops.object.mode_set(mode="OBJECT")
    return chains


def tail_weights(o, b1, b2, zt, zb, leg=None, follow=0.0):
    """Down the cloth the chain takes over from the body's weights (all of it by a quarter of the
    way down), its first bone above two thirds, the second below; `follow` of the chain's share
    stays on `leg` (a stride carries the sash's tails, they do not swing through the thigh)."""
    P = S.verts(o)
    names = {g.index: g.name for g in o.vertex_groups}
    rows = []
    for v in o.data.vertices:
        h = float(np.clip((zt - P[v.index, 2]) / max(zt - zb, 1e-4), 0, 1))
        take = float(np.clip(h / 0.25, 0, 1))
        take = take * take * (3 - 2 * take)
        low = float(np.clip((h - 0.5) / 0.25, 0, 1))
        out = {names[g.group]: g.weight * (1 - take) for g in v.groups if g.weight > 0}
        if leg:
            out[leg] = out.get(leg, 0) + take * follow
        out[b1] = out.get(b1, 0) + take * (1 - follow) * (1 - low)
        out[b2] = out.get(b2, 0) + take * (1 - follow) * low
        top4 = sorted(out.items(), key=lambda kv: -kv[1])[:4]
        tot = sum(w for _, w in top4) or 1.0
        rows.append([(n, w / tot) for n, w in top4 if w > 0])
    for g in list(o.vertex_groups):
        o.vertex_groups.remove(g)
    for i, row in enumerate(rows):
        for n, w in row:
            vg = o.vertex_groups.get(n) or o.vertex_groups.new(name=n)
            vg.add([i], w, "REPLACE")


# ---- the far levels' core (The Undertaker's) -------------------------------------------------------
# Under the clothes and the wrap the body is hollow or thin: at LOD0 and LOD1 the layers are whole,
# but the far levels' coarse collapses open slits (the face sinking behind the wrap's eye slit,
# 2026-12-05: gap_check.py --lod 2/3), and through a slit the hollow shows daylight. LOD2 and LOD3
# draw a small dark core instead: a closed tube along the spine and neck, the head, each upper arm,
# thigh and shin, at about half the depth of the innermost layer, rigid on its bones, black, kept
# whole by the collapses. LOD0 and LOD1 never draw it.

CORE = (("torso", ("Hips", "Spine", "Spine1", "Spine2", "Neck"), 6), ("neck", ("Neck", "Head"), 6),
        ("head", ("Head", "HeadTop_End"), 6),
        ("Left-arm", ("LeftArm", "LeftForeArm"), 5), ("Right-arm", ("RightArm", "RightForeArm"), 5),
        # (the forearms too: at level 3 the bare forearm's few rings let rays through the wrist gap)
        ("Left-forearm", ("LeftForeArm", "LeftHand"), 5), ("Right-forearm", ("RightForeArm", "RightHand"), 5),
        ("Left-thigh", ("LeftUpLeg", "LeftLeg"), 5), ("Right-thigh", ("RightUpLeg", "RightLeg"), 5),
        ("Left-shin", ("LeftLeg", "LeftFoot"), 5), ("Right-shin", ("RightLeg", "RightFoot"), 5))
CORE_DEPTH = 0.55


def far_core(role, rig, fitted):
    import undertaker as UT
    import undertaker_tex as UX
    cells, core = UX.CELLS, UT.CORE
    UX.CELLS = dict(UX.CELLS, leather=X.CELLS["frame"])
    UT.CORE = CORE
    try:
        out = UT.far_core(role, rig, fitted)
    finally:
        UX.CELLS, UT.CORE = cells, core
    return {o.name.replace(f"{role}-", ""): o for o in out}


def fit_rig(role, objs, boot, Lc):
    base = S.import_gltf(os.path.join(REPO, "public", "fps", "models", BASE[role]))
    rig = next(o for o in base if o.type == "ARMATURE")
    rig.name = f"{role}-rig"
    Lg, police = SB.game_landmarks(rig)
    M = SB.bone_maps(Lc, Lg, police)
    fitted = {k: SB.fit_object(o, role, rig, M, police) for k, o in objs.items()}
    sink_under(fitted["skin"], fitted["top"])
    for under, over, margin in LAYERS:
        MJ.lift_over(fitted[under], [fitted[k] for k in over if k in fitted], margin,
                     outer_only=under == "top" or under.startswith("hstrap"))
    chains = add_tail_bones(rig, fitted)
    for key, (b1, b2, parent, zt, zb) in chains.items():
        leg = "LeftUpLeg" if key.startswith("sashtail") else None
        tail_weights(fitted[key], b1, b2, zt, zb, leg=leg, follow=0.45 if leg else 0.0)
    boots = SK.fit_boots(role, rig, base)
    SK.tuck_hems(fitted["trousers"], boots)
    for b in boots:
        fitted[b.name] = b
    fitted.update(far_core(role, rig, fitted))
    return rig, base, fitted


LOD_LEVELS = "13000:0.006,6500:0.02,2300:0.08"  # as The Undertaker's (his far core too)


def tag_lods(fitted):
    """Mad Joker's level tags with this skin's ranges, and The Champion's boot collars kept at
    every level (at level 3 the collar's rings came down and the shins showed past them)."""
    import champion as CH
    MJ.LOD_RANGE, MJ.LOCK_RIMS = LOD_RANGE, LOCK_RIMS
    MJ.tag_lods(fitted)
    CH.lock_thin(fitted, None)
    for k, o in fitted.items():
        if k.startswith("core-"):
            o.data.attributes["_lodlock"].data.foreach_set("value", [1.0] * len(o.data.vertices))
            # (Its radius from the nearest outfit vertex: inside the head and the neck that is the
            # wrap's and the mouth's inner folds, 1 cm. The head's tube at 4.5 cm, the neck's
            # rings at 3 cm at least: still well inside the wrap. The neck's tube at 4.5 cm, set back 1.5 cm, under
            # the wrap and the rolls: at level 2 a ray slid under the lower roll to the back of the
            # neck in the turn pose.)
            if k in ("core-head", "core-torso", "core-neck"):
                P = S.verts(o)
                ring = np.arange(len(P)) // (6 if k == "core-torso" else 6)
                out = P.copy()
                for r in np.unique(ring):
                    m = ring == r
                    c = P[m].mean(0)
                    d = P[m] - c
                    rad = np.linalg.norm(d, axis=1).mean()
                    want = {"core-head": 0.045 if r < ring.max() else 0.035,  # (its crown end inside the scalp)
                            "core-neck": 0.045}.get(k, max(rad, 0.03))
                    out[m] = c + d * (want / max(rad, 1e-6))
                # (the neck's and the head's tubes end short of the Head joint, 6 % of each bone
                # in: the band between let rays through at level 3. They overlap past it: the neck's by
                # 4.5 cm, the head's by 2.5 cm.)
                cs = [P[ring == r].mean(0) for r in np.unique(ring)]
                ax = (cs[-1] - cs[0]) / np.linalg.norm(cs[-1] - cs[0])
                if k == "core-neck":
                    out[ring == ring.max()] += ax * 0.045
                    out += np.array([0.0, 0.015, 0.0])  # (back, off the throat: the rays came from behind)
                elif k == "core-head":
                    out[ring == 0] -= ax * 0.025
                    # (its crown end 1.2 cm under the wrap's top: the terrorist's head bone runs
                    # 21 cm, past his scalp, and the far levels showed the tube's end above it)
                    top_z = S.verts(fitted["wrap-head"])[:, 2].max() - 0.012
                    if cs[-1][2] > top_z:
                        out[ring == ring.max()] -= ax * (cs[-1][2] - top_z) / max(ax[2], 0.5)
                else:  # (the torso's top rings back off the throat: the game rigs' neck joint
                    # sits just behind the skin there)
                    for r, back in ((ring.max(), 0.045), (ring.max() - 1, 0.02)):
                        out[ring == r] += np.array([0.0, back, 0.0])
                S.set_verts(o, out)


def forearm_texture(sheets, skin_rgb, w=1024, h=512, seed=12):
    """The first-person bare forearm (fitted-rifle-hands.ts UVs: u round the arm, 0.5 toward the
    camera; v from the wrist, 0, to the elbow, 1): his skin, the left sleeve's forearm (the
    octopus) and, painted at the wrist, the gold link watch with its face toward the camera and
    the bead bracelet below it."""
    from sakura_tex import rng_noise, blend
    from PIL import Image
    u = np.linspace(0, 1, w, dtype=np.float32)[None, :].repeat(h, 0)
    v = np.linspace(1, 0, h, dtype=np.float32)[:, None].repeat(w, 1)
    n1 = rng_noise((h, w), 30, seed)
    skin = np.asarray(skin_rgb, np.float32)[None, None] * (0.94 + 0.08 * n1[..., None])
    side = np.abs(u - 0.5) * 2
    col = skin * (1 - 0.15 * side[..., None] ** 1.5)
    sheet = sheets["left"]
    Hh, Ww = sheet.shape
    ys = 0.52 + (1 - v) * 0.46
    ink = sheet[np.clip((ys * (Hh - 1)).astype(int), 0, Hh - 1), np.clip((u * (Ww - 1)).astype(int), 0, Ww - 1)]
    col = blend(col, [0.05, 0.06, 0.08], ink * 0.9)
    # The watch's band (third person: 84-90 % of the forearm from the elbow): gold links.
    lo, hi = 0.1, 0.19
    band = (v > lo) & (v < hi)
    a = np.clip((v - lo) / (hi - lo), 0, 1)
    links = 0.75 + 0.25 * np.sign(np.sin(u * 2 * np.pi * 48))
    gold = X.GOLD[None, None] * (links * (0.8 + 0.3 * np.sin(a * np.pi)))[..., None]
    gold = gold * (1 - 0.3 * side[..., None] ** 1.5)
    col = np.where(band[..., None], gold, col)
    # The face toward the camera.
    px_u, px_v = (u - 0.5) * w / 1.0, (v - (lo + hi) / 2) * h
    r = np.sqrt((px_u / 1.0) ** 2 + (px_v * 2.0) ** 2) / (0.075 * h * 2)
    dial = r < 0.82
    bezel = (r >= 0.82) & (r < 1.0)
    col = np.where(dial[..., None], np.array([0.85, 0.8, 0.66]) * (0.9 + 0.1 * n1[..., None]), col)
    col = np.where(bezel[..., None], X.GOLD * 1.1, col)
    hand1 = dial & (np.abs(px_u) < 1.6) & (px_v > 0) & (r < 0.6)
    hand2 = dial & (np.abs(px_v * 2.0) < 1.6) & (px_u > 0) & (r < 0.45)
    col = np.where((hand1 | hand2)[..., None], np.array([0.05, 0.05, 0.05]), col)
    # The beads (93.5-96.5 %): dark wood, one row round the wrist.
    blo, bhi = 0.035, 0.065
    beads = (v > blo) & (v < bhi)
    cu = ((u * 26) % 1.0 - 0.5) * 2
    cv = ((v - blo) / (bhi - blo) - 0.5) * 2
    rr = np.sqrt(cu ** 2 + cv ** 2)
    bead = np.array([0.14, 0.09, 0.055]) * (0.5 + 0.7 * np.clip(1 - rr, 0, 1) ** 0.5)[..., None]
    col = np.where((beads & (rr < 1))[..., None], bead, col)
    d = np.minimum(np.abs(v - lo), np.abs(v - hi))
    col = np.where(band[..., None], col, col * (0.75 + 0.25 * np.clip(d / 0.03, 0, 1))[..., None])
    return Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8))


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = argv[0] if argv and not argv[0].startswith("--") else os.path.join(S.HERE, "build", "blackwater_raider.glb")
    S.reset()
    objs, boot, Lc, J, extra = design()
    if "--look" in argv and "--design-only" in argv:
        look(objs, boot, argv[argv.index("--look") + 1])
        if "--blend" in argv:
            bpy.ops.wm.save_as_mainfile(filepath=argv[argv.index("--blend") + 1])
        return
    X.build(objs, {"objects": [boot]}, Lc, J, extra["top_field"], extra["head_centre"], fast=FAST)
    log("atlas")
    if "--look" in argv:
        look(objs, boot, argv[argv.index("--look") + 1], tag="textured")
    if "--textured-only" in argv:
        if "--blend" in argv:
            bpy.ops.wm.save_as_mainfile(filepath=argv[argv.index("--blend") + 1])
        return
    report = {}
    for role in ("police", "terrorist"):
        rig, base, fitted = fit_rig(role, objs, boot, Lc)
        tag_lods(fitted)
        outfit = SK.merge(role, rig, fitted)
        MJ.tag_poses(outfit, rig)
        report[role] = {"triangles": outfit["triangles"], "vertices": len(outfit.data.vertices)}
        log("fitted", role, report[role])
    if "--blend" in argv:
        bpy.ops.wm.save_as_mainfile(filepath=argv[argv.index("--blend") + 1])
    raw = os.path.join(S.HERE, "build", "blackwater_raider.export.glb")
    T.export(raw, report, "blackwater_raider", {}, attributes=True)
    import subprocess
    lods = subprocess.run(["node", os.path.join(S.HERE, "skin_lods.mjs"), raw, "--out", os.path.abspath(out),
                           "--levels", LOD_LEVELS],
                          cwd=REPO, check=True, capture_output=True, text=True).stdout
    log(lods.strip())
    from PIL import Image
    atlas = np.asarray(Image.open(os.path.join(S.HERE, "build", "blackwater_raider", "color.png")).convert("RGB")).astype(np.float32) / 255
    n = atlas.shape[0]
    u0, v0, u1, v1 = X.CELLS["arm"]
    cell = atlas[int((1 - v1) * n):int((1 - v0) * n), int(u0 * n):int(u1 * n)]
    sk = cell.reshape(-1, 3)
    sk = sk[(sk.sum(1) > 0.9) & (sk[:, 0] > sk[:, 2] * 1.1)]
    import blackwater_ink as INK
    fa = forearm_texture(INK.sheets(), np.median(sk, 0))
    fp = os.path.join(os.path.dirname(os.path.abspath(out)), "blackwater_raider-forearm.webp")
    fa.save(fp, quality=86)
    log("first-person forearm", fp, np.median(sk, 0).round(3))


if __name__ == "__main__":
    main()
