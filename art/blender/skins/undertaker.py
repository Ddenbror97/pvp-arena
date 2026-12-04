"""
The Undertaker — Reaper Marshal (mythic, Dark Frontier): a Gothic Western gunslinger on the game's
own Police and Terrorist skeletons (owner's brief and reference image, 2026-12-04).

  python undertaker.py -- <out.glb> [--fast] [--blend <file>]

1. The fighter (Jungle Jim's CC4 male base, `sources/fighter`, CC BY; as Mad Joker) is read in his
   bind pose with his own weights, his face reshaped (undertaker_design.face_shape), and the look
   designed round him in that space: the black skull-pattern cloth mask, long dark brown hair, the
   black cowboy hat with its silver skull and dark red feathers; the burgundy scarf, the black shirt
   and charcoal waistcoat, black reinforced trousers, the brown belt with its big skull buckle, the
   low gunbelt, two crossed cartridge bandoliers with brass rounds, an empty holster on each thigh,
   engraved steel knee plates (undertaker_design); the long black leather duster over it all, its
   skirt swept back off the legs, a torn hem, burgundy lining, silver shoulder pieces and leather
   forearm guards over its sleeves (undertaker_coat); silver skull rings.
2. Everything takes his weights and is fitted to each rig by Sakura Rogue's bone maps; the boots
   (`sources/ut_steel_cap_boot`, CC BY) on each rig's own feet, the trouser hems tucked into them.
   The duster's skirt gets eight cosmetic bones on each rig (four chains of two round the hips,
   `coat_<A-D><1|2>`), swung by the game from the character's own movement and legs
   (character-coat.ts): no cloth simulation, nothing over the network.
3. Textures (undertaker_tex): one atlas, as every skin.
4. Export: both rigs in one GLB with levels of detail (skin_lods.mjs), as Mad Joker.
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
import undertaker_design as U
import undertaker_coat as UC

REPO = os.path.abspath(os.path.join(S.HERE, "..", "..", ".."))
BASE = {"police": "police-swat.glb", "terrorist": "terrorist-fighter.glb"}
ID = "the_undertaker"
# Triangles per part (each rig). The brief: LOD0 30-40k; the whole stays under the test's 40k.
BUDGET = {"skin": 4600, "coat": 7800, "trousers": 2400, "mask": 1300, "hat": 1900, "curtain": 1500,
          "locks": 1100, "shirt": 900, "scarf": 850, "belt": 480, "gunbelt": 480, "bandolier": 400,
          "holster": 680, "boot": 1300}
T0 = time.time()
FAST = "--fast" in sys.argv
ARM = D.ARM_BONES
HEADISH = D.HEAD_BONES[:5]


def log(*a):
    print(f"[undertaker {time.time() - T0:6.1f}s]", *a, flush=True)


def spine(n):
    return D.has(n, ("Spine", "Waist", "Pelvis", "Hip")) and not D.has(n, ("Thigh",))


def hipish(n):
    return D.has(n, ("Hip", "Pelvis", "Waist", "Spine01"))


def rigid_at(o, full, allowed, fallback, at=None):
    w = {k: v for k, v in G.weights_at(full, S.verts(o).mean(0) if at is None else at).items() if allowed(k)}
    G.rigid(o, w or fallback)


def hair_weights(o, marks):
    """The head's, down to the jaw; below it the neck and the upper back share the hair lying
    on the shoulders (so it does not swing through the coat's collar as the head turns)."""
    for g in list(o.vertex_groups):
        o.vertex_groups.remove(g)
    P = S.verts(o)
    z0 = marks["nose"][2] - 0.07          # the jaw
    wh = np.clip((P[:, 2] - (z0 - 0.09)) / 0.09, 0, 1)
    gh = o.vertex_groups.new(name="Head")
    gn = o.vertex_groups.new(name="NeckTwist02")
    gs = o.vertex_groups.new(name="Spine02")
    for i, w in enumerate(wh):
        rest = 1 - w
        if w > 0:
            gh.add([i], float(w), "REPLACE")
        if rest > 0:
            low = float(np.clip((z0 - 0.09 - P[i, 2]) / 0.06, 0, 1))
            if rest * (1 - low) > 0:
                gn.add([i], float(rest * (1 - low)), "REPLACE")
            if rest * low > 0:
                gs.add([i], float(rest * low), "REPLACE")


def lift_out(under, objs, margin):
    """Every vertex of each object at least `margin` outside `under`'s surface (the hair and the
    scarf over the coat's collar, the bracers and plates over its sleeves and shoulders)."""
    tree = G.bvh(under)
    for o in objs:
        P = S.verts(o)
        Q, moved = S.push_out(P, tree, margin, reach=0.04)
        if moved.any():
            S.set_verts(o, Q)
            G.smooth(o, 1, 0.3, mask=moved, keep_boundary=False)


def design():
    """The whole look in the fighter's bind space: ({name: object}, Lc, extras)."""
    B, parts = MB.load(os.path.join(S.HERE, "sources", "fighter", "scene.gltf"))
    Lc = SB.cc_landmarks(B, parts)
    J = MB.joints(B)
    skin = D.skin_union(SB.source_objects(parts))
    for o in list(bpy.data.objects):  # the nails (painted under the gloves' open fingertips)
        if o.name.startswith("src-") and o != skin:
            bpy.data.objects.remove(o)
    U.face_shape(skin, J)
    marks = MD.head_marks(skin, J)
    full = skin.copy()
    full.data = skin.data.copy()
    full.name = "src-skin-full"
    G.link(full)
    mask, info = U.mask(skin, marks)
    maskfar = U.mask_far(info)
    tree = G.bvh(skin)
    hat, hat_tex = U.cowboy_hat(tree, marks)
    curtain, locks = U.hair(skin, marks, [tree])
    curtain.name, locks.name = "src-curtain", "src-locks"
    shirt, shirt_field = U.shirt(skin, Lc)
    pants = MD.trousers(skin, Lc, shirt)
    G.decimate_to(pants, BUDGET["trousers"])
    scarf = U.scarf(skin, shirt, marks, Lc)
    belt = U.waist_belt(pants, Lc)
    gun = U.gun_belt(pants, belt[0], Lc)
    ban = U.bandoliers(skin, shirt, pants, [belt[0], gun[0]], Lc)
    hol, hol_tex = U.holsters(pants, gun[0], Lc)
    knees = U.knee_armor(pants, Lc)
    log("designed the clothes and gear")
    coat = UC.import_coat()
    UC.warp_coat(coat, Lc, 1.12)
    UC.sweep_skirt(coat, Lc)
    UC.torn_hem(coat, Lc)
    short = UC.clear_coat(coat, [skin, shirt, pants] + belt + gun + ban + hol + knees, Lc)
    poked = UC.unpoke(coat, Lc)
    log(f"coat: {short} points short of clearance, {poked} lining points drawn in")
    coat.name = "src-coat"
    plates = UC.shoulder_plates(coat, Lc)
    brac = UC.bracers(coat, Lc)
    rings = U.skull_rings(skin, J)
    hatparts = U.hat_band_parts(hat, marks)
    # Over the coat: the hair on its collar, the scarf's roll round it.
    lift_out([coat], [curtain, locks], 0.004)
    lift_out([coat], scarf, 0.003)
    log("designed")

    # ---- weights (his bones), from the whole skin ------------------------------------------------
    for o in [shirt, pants] + ban[:2]:
        G.weights_from(o, full, smooth_iters=2)
    for o in scarf:
        G.weights_from(o, full, smooth_iters=2, only=lambda n: not D.has(n, HEADISH) and not D.has(n, ARM))
    cart = ban[2]
    G.weights_from(cart, full, smooth_iters=2, only=lambda n: spine(n) or D.has(n, ("Breast", "Ribs")))
    G.weights_from(belt[0], full, smooth_iters=2, only=hipish)
    G.weights_from(gun[0], full, smooth_iters=2, only=hipish)
    for o in belt[1:] + gun[1:]:
        rigid_at(o, full, hipish, {"Pelvis": 1.0})
    for o in hol:
        side = "L_" if "Left" in o.name else "R_"
        thigh = lambda n, s=side: D.has(n, (s + "Thigh",))
        if "holster" in o.name:
            rigid_at(o, full, thigh, {side + "ThighTwist01": 1.0})
        elif "drop" in o.name:
            G.weights_from(o, full, smooth_iters=2, only=lambda n, s=side: hipish(n) or D.has(n, (s + "Thigh",)))
        else:
            G.weights_from(o, full, smooth_iters=2, only=thigh)
    for o in knees:
        side = "L_" if "Left" in o.name else "R_"
        leg = lambda n, s=side: D.has(n, (s + "Thigh", s + "Calf", s + "Knee"))
        if "kneestrap" in o.name:
            G.weights_from(o, full, smooth_iters=2, only=leg)
        else:
            rigid_at(o, full, leg, {side + "KneeShareBone": 1.0})
    coat_weights(coat, full, Lc)
    for o in plates:
        side = "L_" if "Left" in o.name else "R_"
        rigid_at(o, full, lambda n, s=side: D.has(n, (s + "Clavicle", s + "Upperarm")) or n == "Spine02",
                 {side + "UpperarmTwist01": 1.0})
    for o in brac:
        G.weights_from(o, full, smooth_iters=1, only=lambda n: D.has(n, ("Forearm", "Hand", "Elbow")))
    for o in rings:
        side = o.name.split("-")[-1]
        G.rigid(o, {f"{side}_{'Mid' if side == 'L' else 'Ring'}1": 1.0})
    for o in [mask, maskfar, hat] + hatparts:
        G.rigid(o, {"Head": 1.0})
    hair_weights(curtain, marks)
    hair_weights(locks, marks)
    log("weights")

    # ---- the skin to its budget while closed, then cut under the clothes -----------------------
    zbrim = hat_brim(hat, marks)
    skin = budget_skin(skin, shirt_field, Lc, info, zbrim, BUDGET["skin"])
    log("skin after cuts", G.tris(skin))
    G.decimate_to(mask, BUDGET["mask"])
    G.triangulate(hat)
    G.decimate_to(hat, BUDGET["hat"])
    G.decimate_to(curtain, BUDGET["curtain"])
    G.decimate_to(locks, BUDGET["locks"])
    G.decimate_to(shirt, BUDGET["shirt"])
    G.decimate_to(scarf[0], BUDGET["scarf"])
    G.decimate_to(belt[0], BUDGET["belt"])
    G.decimate_to(gun[0], BUDGET["gunbelt"])
    for o in ban[:2]:
        G.decimate_to(o, BUDGET["bandolier"])
    for o in hol:
        if "holster-" in o.name:
            G.decimate_to(o, BUDGET["holster"])
    G.triangulate(coat)
    G.decimate_to(coat, BUDGET["coat"])
    # The lining: the shell's inside faces (undertaker_tex paints them burgundy).
    sides = UC.shell_sides(coat, Lc)
    a = coat.data.attributes.new("lining", "INT", "FACE")
    a.data.foreach_set("value", (sides < 0).astype(np.int32))
    bpy.data.objects.remove(full)
    objs = {"skin": skin, "coat": coat, "mask": mask, "maskfar": maskfar, "hat": hat, "curtain": curtain, "locks": locks,
            "shirt": shirt, "trousers": pants}
    for o in scarf + belt + gun + ban + hol + knees + plates + brac + rings + hatparts:
        objs[o.name[4:]] = o
    for k, o in objs.items():
        log(f"  {k:22s} {G.tris(o):6d}")
    log("total", sum(G.tris(o) for o in objs.values()), "+ boots", 2 * G.tris(boot_source()[0]))
    import undertaker_tex as X
    X.build(objs, {"objects": [boot_source()[0]], "tex": boot_source()[1]}, Lc, J, marks, info,
            {"hat": hat_tex, "holster": hol_tex, "shirt_field": shirt_field}, fast=FAST)
    log("atlas")
    return objs, Lc


def hat_brim(hat, marks):
    P = S.verts(hat)
    rh = np.hypot(P[:, 0] - marks["centre"][0], P[:, 1] - marks["centre"][1])
    return float(np.median(P[(rh > 0.14) & (rh < 0.17), 2]))


def coat_weights(coat, full, Lc):
    """The coat from his skin: the body and sleeves as the skin under them; the collar the neck's
    and the upper back's (never the head's); the skirt below the belt the hips' alone (each rig
    gives it its own bones after the fit, add_coat_bones)."""
    G.weights_from(coat, full, smooth_iters=3, only=lambda n: not D.has(n, HEADISH) and not D.has(n, ("Thigh", "Calf", "Knee", "Foot", "Toe")))
    P = S.verts(coat)
    names = {g.index: g.name for g in coat.vertex_groups}
    hips = float(Lc["Hips"][2])
    pel = coat.vertex_groups.get("Pelvis") or coat.vertex_groups.new(name="Pelvis")
    # how far down the skirt: 0 above the belt, 1 below it (blended over 10 cm)
    t = np.clip((hips + 0.04 - P[:, 2]) / 0.1, 0, 1)
    trunk = np.hypot(P[:, 0], P[:, 1]) < 0.36
    for i in np.nonzero((t > 0) & trunk)[0]:
        v = coat.data.vertices[int(i)]
        ws = {names[g.group]: g.weight for g in v.groups}
        for g in list(v.groups):
            coat.vertex_groups[names[g.group]].remove([int(i)])
        k = float(t[i])
        ws = {b: w * (1 - k) for b, w in ws.items() if hipish(b) or spine(b)}
        ws["Pelvis"] = ws.get("Pelvis", 0.0) + k
        s = sum(ws.values())
        for b, w in ws.items():
            if w / s > 1e-4:
                (coat.vertex_groups.get(b) or coat.vertex_groups.new(name=b)).add([int(i)], w / s, "REPLACE")


def cut_skin(skin, shirt_field, Lc, info, zbrim):
    """Remove the skin under the shirt, the coat's sleeves, the trousers and boots, the mask and
    the hat's crown, but for a margin under each edge; the margin drawn 2.5 mm in."""
    part = D.part_of_faces(skin)
    V = S.verts(skin)
    sv, pv = shirt_field(V), MD.trouser_field(V)
    vin = np.zeros(len(V), bool)
    by = {k: np.zeros(len(V), bool) for k in ("body", "leg", "arm", "head")}
    for p, k in zip(skin.data.polygons, part):
        if k in by:
            by[k][list(p.vertices)] = True
    vin |= (by["body"] | by["arm"]) & (sv > 0.014)
    vin |= (by["leg"] | by["body"]) & (pv > 0.045)
    vin |= by["leg"] & (V[:, 2] < 0.32)
    # Inside the coat's sleeves: the upper arm beyond the shirt, the forearm to 4 cm from the wrist.
    for side, sx in (("Left", 1), ("Right", -1)):
        a, e, w = (np.asarray(Lc[side + k], float) for k in ("Arm", "ForeArm", "Hand"))
        d1, t1 = S.point_segment_distance(V, a, e)
        d2, t2 = S.point_segment_distance(V, e, w)
        mine = by["arm"] & (V[:, 0] * sx > 0.1)
        vin |= mine & (d1 < 0.1) & (t1 > 0.36)
        vin |= mine & (d2 < 0.08) & (t2 < 0.8)
    C = info["C"]
    d = V - C
    r = np.linalg.norm(d, axis=1)
    az = np.degrees(np.arctan2(d[:, 0], -d[:, 1]))
    el = np.degrees(np.arcsin(np.clip(d[:, 2] / np.maximum(r, 1e-9), -1, 1)))
    vin |= by["head"] & (U.mask_field(az, el) > 7) & (d[:, 1] < 0.02)
    # Under the hat's crown (it sits on the head above the brim: nothing there is ever seen).
    vin |= by["head"] & (V[:, 2] > zbrim + 0.03)
    kill = np.array([all(vin[list(p.vertices)]) for p in skin.data.polygons])
    G.delete_faces(skin, kill)
    P = S.verts(skin)
    N = G.vertex_normals(skin)
    sv, pv = shirt_field(P), MD.trouser_field(P)
    pull = np.maximum(np.clip(sv / 0.012, 0, 1), np.clip(pv / 0.012, 0, 1)) * 0.0025
    S.set_verts(skin, P - N * pull[:, None])


def budget_skin(skin, shirt_field, Lc, info, zbrim, target):
    pre = target * 3
    best = None
    for _ in range(5):
        trial = skin.copy()
        trial.data = skin.data.copy()
        G.link(trial)
        SK.decimate_skin(trial, pre)
        cut_skin(trial, shirt_field, Lc, info, zbrim)
        got = G.tris(trial)
        if best is not None:
            bpy.data.objects.remove(best)
        best = trial
        if abs(got - target) < target * 0.04:
            break
        pre = int(pre * target / max(got, 1))
    bpy.data.objects.remove(skin)
    best.name = "src-skin"
    return best


# ---- boots -------------------------------------------------------------------------------------

_BOOT = {}


def boot_source():
    """Adel Belloulhi's Steel Cap Boot (CC BY, `sources/ut_steel_cap_boot`): the boot,
    its straps and its buckles joined (each keeps its material: undertaker_tex packs their maps),
    decimated, toe to -y, sole on z 0, x centred. A left boot (mirrored for the right foot)."""
    if "o" in _BOOT:
        return _BOOT["o"]
    import bmesh
    path = os.path.join(S.HERE, "sources", "ut_steel_cap_boot", "scene.gltf")
    objs = S.bake_world(S.import_gltf(path))
    o = G.join(objs, "src-boot") if len(objs) > 1 else objs[0]
    o.name = "src-boot"
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(o.data)
    bm.free()
    G.triangulate(o)
    G.decimate_to(o, BUDGET["boot"])
    Q = S.verts(o)
    Q[:, 0] *= -1
    Q[:, 1] *= -1  # (turned round: its toe was +y)
    lo, hi = Q.min(0), Q.max(0)
    Q[:, 0] -= (lo[0] + hi[0]) / 2
    Q[:, 2] -= lo[2]
    S.set_verts(o, Q)
    o.hide_render = True
    tex = os.path.join(os.path.dirname(path), "textures")
    maps = {m.name: {k: os.path.join(tex, f"{m.name}_{k}.png") for k in ("baseColor", "normal", "metallicRoughness")}
            for m in o.data.materials}
    _BOOT["o"] = (o, maps)
    return _BOOT["o"]


def fit_boots(role, rig, base):
    """The boots on the rig's own feet: the boot's length to the foot's + 2.4 cm, its width to the
    foot's + 1.6 cm, its height in proportion (to just under the knee plates), the sole on the
    floor; mirrored for the right foot; the base foot's weights (shin, foot, toes)."""
    import bmesh
    raw, _ = boot_source()
    body = max((o for o in base if o.type == "MESH"), key=lambda o: len(o.data.vertices))
    BP = S.verts(body)
    dom = D.dominant(body)
    J = S.bone_heads(rig)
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
        length, width = (hi[1] - lo[1]) + 0.024, (hi[0] - lo[0]) + 0.016
        ky = length / (qhi[1] - qlo[1])
        # the shaft's top 11 cm under the knee joint
        kz = (J[side + "Leg"][2] - 0.11) / (qhi[2] - qlo[2])
        k = np.array([width / (qhi[0] - qlo[0]), ky, min(kz, ky * 1.25)])
        c_src = np.array([(qlo[0] + qhi[0]) / 2, qhi[1], qlo[2]])
        c_dst = np.array([(lo[0] + hi[0]) / 2, hi[1] + 0.008, max(lo[2], 0.0)])
        S.set_verts(b, (Q - c_src) * k + c_dst)
        if sx < 0:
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


# ---- the coat's bones ---------------------------------------------------------------------------
# Four chains of two round the hips (A front left, B back left, C back right, D front right; + is
# his left), each from the belt to above the knee and on to the hem: the skirt's points take them
# by their angle round the hips (between two neighbouring chains; the front edges never across
# the opening) and their height.

# (The skirt's front edges are swept back to about 66 degrees: A and D hang at his sides.)
COAT_CHAINS = (("A", 90.0), ("B", 148.0), ("C", -148.0), ("D", -90.0))


def chain_weights(az):
    """{chain letter: weight} for an angle round the hips (degrees, 0 ahead, + his left)."""
    a = float(az)
    if 90.0 <= a <= 148.0:
        t = (a - 90.0) / 58.0
        return {"A": 1 - t, "B": t}
    if -148.0 <= a <= -90.0:
        t = (-a - 90.0) / 58.0
        return {"D": 1 - t, "C": t}
    if abs(a) > 148.0:  # across the back
        t = ((a if a > 0 else a + 360.0) - 148.0) / 64.0
        return {"B": 1 - t, "C": t}
    return {"A": 1.0} if a > 0 else {"D": 1.0}


def add_coat_bones(rig, coat):
    """The skirt's cosmetic bones on this rig (edit bones under Hips), placed on the fitted coat:
    each chain's top at the belt on the coat's surface at its angle, its first bone to 6 cm above
    the knee, the second to the hem there. Returns {letter: (top z, mid z, hem z)}."""
    from mathutils import Vector
    J = S.bone_heads(rig)
    hips = np.asarray(J["Hips"], float)
    knee = (J["LeftLeg"][2] + J["RightLeg"][2]) / 2
    P = S.verts(coat)
    c = hips[:2]
    az = np.degrees(np.arctan2(P[:, 0] - c[0], -(P[:, 1] - c[1])))
    r = np.hypot(P[:, 0] - c[0], P[:, 1] - c[1])
    trunk = r < 0.4
    bpy.context.view_layer.objects.active = rig
    for x in bpy.context.view_layer.objects:
        x.select_set(x is rig)
    bpy.ops.object.mode_set(mode="EDIT")
    eb = rig.data.edit_bones
    inv = rig.matrix_world.inverted()
    out = {}
    for tag, a0 in COAT_CHAINS:
        near = trunk & (np.abs(((az - a0 + 180) % 360) - 180) < 12)
        Z = P[near, 2]
        hem = float(Z.min())
        top_z = float(hips[2] - 0.03)
        mid_z = float(knee + 0.06)
        def at(z):
            sel = near & (np.abs(P[:, 2] - z) < 0.03)
            rr = float(np.median(r[sel])) if sel.any() else 0.18
            t = math.radians(a0)
            return np.array([c[0] + math.sin(t) * (rr - 0.02), c[1] - math.cos(t) * (rr - 0.02), z])
        b1 = eb.new(f"coat_{tag}1")
        b1.head = inv @ Vector(at(top_z))
        b1.tail = inv @ Vector(at(mid_z))
        b1.parent = eb["Hips"]
        b2 = eb.new(f"coat_{tag}2")
        b2.head = b1.tail
        b2.tail = inv @ Vector(at(hem + 0.02))
        b2.parent = b1
        b2.use_connect = True
        out[tag] = (top_z, mid_z, hem)
    bpy.ops.object.mode_set(mode="OBJECT")
    return out


def coat_bone_weights(coat, rig, chains):
    """The skirt's points (below the belt) from the hips to the chains by height: the first bone
    from 4 cm under the belt, the second from 8 cm above the first's end."""
    J = S.bone_heads(rig)
    hips = np.asarray(J["Hips"], float)
    P = S.verts(coat)
    az = np.degrees(np.arctan2(P[:, 0] - hips[0], -(P[:, 1] - hips[1])))
    r = np.hypot(P[:, 0] - hips[0], P[:, 1] - hips[1])
    names = {g.index: g.name for g in coat.vertex_groups}
    groups = {}
    def grp(n):
        if n not in groups:
            groups[n] = coat.vertex_groups.get(n) or coat.vertex_groups.new(name=n)
        return groups[n]
    top = max(v[0] for v in chains.values())
    for i in np.nonzero((P[:, 2] < top + 0.02) & (r < 0.4))[0]:
        z = P[i, 2]
        cw = chain_weights(az[i])
        mid = sum(chains[k][1] * w for k, w in cw.items())
        a = float(np.clip((top + 0.02 - z) / 0.12, 0, 1))
        low = float(np.clip((mid + 0.08 - z) / 0.16, 0, 1))
        v = coat.data.vertices[int(i)]
        ws = {names[g.group]: g.weight * (1 - a) for g in v.groups}
        for g in list(v.groups):
            coat.vertex_groups[names[g.group]].remove([int(i)])
        for k, w in cw.items():
            ws[f"coat_{k}1"] = ws.get(f"coat_{k}1", 0) + a * w * (1 - low)
            ws[f"coat_{k}2"] = ws.get(f"coat_{k}2", 0) + a * w * low
        ws = sorted(((b, w) for b, w in ws.items() if w > 1e-4), key=lambda x: -x[1])[:4]
        s = sum(w for _, w in ws)
        for b, w in ws:
            grp(b).add([int(i)], w / s, "REPLACE")


# ---- levels of detail ---------------------------------------------------------------------------
# Only small things that cover nothing leave the far levels; under the clothes the skin is cut,
# so those stay at every level.

LOD_RANGE = ((("ring", "ringskull", "bracerbuckle", "cartridges", "buckleskull", "hatskull"), 0, 1),
             (("feathers", "kneestrap", "bracerstrap", "gunbuckle", "tiedown", "drop-", "pauldron2"), 0, 2),
             (("buckle-", "buckle", "knee-", "pauldron-", "shinplate"), 0, 2),
             (("core", "maskfar"), 2, 3))
LOCK_RIMS = ("shirt",)
LOCK_RIM = 0.006
LOCK_BANDS = ()  # (part, z0, z1): a band of a part's vertices to keep (rig space)
LOD_POSES = ("aim", "crouch", "arms-up")


def tag_lods(fitted):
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
        if "core" in k:
            lock[:] = 1
        for key, z0, z1 in LOCK_BANDS:
            if key in k:
                z = S.verts(o)[:, 2]
                lock[(z > z0) & (z < z1)] = 1
        if lock.any():
            log("lod lock", k, int(lock.sum()), "of", len(lock))
        a = o.data.attributes.get("_lodlock") or o.data.attributes.new("_lodlock", "FLOAT", "POINT")
        a.data.foreach_set("value", lock)
        first, last = next(((a_, b_) for keys, a_, b_ in LOD_RANGE if any(w in k for w in keys)), (0, 3))
        a = o.data.attributes.get("_lod") or o.data.attributes.new("_lod", "FLOAT", "POINT")
        a.data.foreach_set("value", [float(10 * first + last)] * len(o.data.vertices))


def tag_poses(outfit, rig):
    shapes = {}
    for name in LOD_POSES:
        T.apply_pose(rig, name)
        ev = outfit.evaluated_get(bpy.context.evaluated_depsgraph_get())
        me = ev.to_mesh()
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", co)
        ev.to_mesh_clear()
        shapes[name] = co
    S.pose(rig, {})
    for name, co in shapes.items():
        a = outfit.data.attributes.new("_pose_" + name.replace("-", ""), "FLOAT_VECTOR", "POINT")
        a.data.foreach_set("vector", co)


def shin_plates(role, rig, boots, skin):
    """Engraved steel shin guards on the boots' shafts (the brief: "heavy black boots with straps,
    buckles and engraved shin armor"): a curved plate down the front of each shaft from under the
    shaft's top, a little to the outside, 3 mm off the leather, rigid on the shin. Placed on each
    rig's own fitted boots (the shafts are only there), in the atlas's engraved steel."""
    import undertaker_tex as X
    J = S.bone_heads(rig)
    out = []
    for b in boots:
        side = "Left" if b.name.endswith("Left") else "Right"
        sx = 1.0 if side == "Left" else -1.0
        knee, ank = np.asarray(J[side + "Leg"], float), np.asarray(J[side + "Foot"], float)
        tree = G.bvh(b)
        d = np.array([0.22 * sx, -1.0, 0.0])
        d /= np.linalg.norm(d)
        top = float(S.verts(b)[:, 2].max())
        z = top - 0.02 - 0.075
        t = (knee[2] - z) / (knee[2] - ank[2])
        c, n = G.outer_point(tree, knee + (ank - knee) * t, d, 0.5)
        up = (knee - ank) / np.linalg.norm(knee - ank)
        o = G.patch_solid(tree, c, n, up, 0.075, 0.15, 0.007, f"{role}-shinplate-{side}", n=8, m=10, round_=2.6,
                          lift=0.003)
        P = S.verts(o)
        nrm = np.asarray(n, float) / np.linalg.norm(n)
        upv = up - nrm * (up @ nrm)
        upv /= np.linalg.norm(upv)
        right = np.cross(upv, nrm)
        cc = P.mean(0)
        Q = P - cc
        X.planar_uv(o, cc, right, upv, np.abs(Q @ right).max() * 2.05, np.abs(Q @ upv).max() * 2.05)
        X.uv_into(o, "engraved")
        o.data.materials.clear()
        o.data.materials.append(skin.data.materials[0])
        G.rigid(o, {side + "Leg": 1.0})
        o.parent = rig
        log(role, "shin plate", side, G.tris(o), "triangles")
        out.append(o)
    return out


# ---- the far levels' core -----------------------------------------------------------------------
# Under the clothes the skin is cut away, so the body is hollow: at LOD0 and LOD1 the layers are
# whole, but the far levels' coarse collapses open slits (where the coat's sleeve meets the
# waistcoat at the shoulder, round the boots' thin shafts at the ankle), and through a slit the
# hollow shows daylight (hole_check.py --lod 2/3, 2026-12-04). LOD2 and LOD3 draw a small dark core
# instead: a closed five- or six-sided tube along the spine, each upper arm, thigh and shin, at
# about half the depth of the innermost layer, rigid on its bones, in the atlas's black leather,
# kept whole by the collapses ("_lodlock"; 140 triangles). LOD0 and LOD1 never draw it.

CORE = (("torso", ("Hips", "Spine", "Spine1", "Spine2", "Neck"), 6),
        ("Left-arm", ("LeftArm", "LeftForeArm"), 5), ("Right-arm", ("RightArm", "RightForeArm"), 5),
        ("Left-thigh", ("LeftUpLeg", "LeftLeg"), 5), ("Right-thigh", ("RightUpLeg", "RightLeg"), 5),
        ("Left-shin", ("LeftLeg", "LeftFoot"), 5), ("Right-shin", ("RightLeg", "RightFoot"), 5))
CORE_DEPTH = 0.55


def far_core(role, rig, fitted):
    from mathutils.kdtree import KDTree
    import undertaker_tex as X
    P = np.concatenate([S.verts(o) for k, o in fitted.items()])
    kd = KDTree(len(P))
    for i, q in enumerate(P):
        kd.insert(q, i)
    kd.balance()
    J = S.bone_heads(rig)
    leather = X.CELLS["leather"]
    uv = ((leather[0] + leather[2]) / 2, (leather[1] + leather[3]) / 2)
    out = []
    for name, bones, sides in CORE:
        if name == "torso":
            # on the straight line from the hips to the neck (the spine bows behind it), each
            # ring level with its bone's head
            h, n = np.asarray(J[bones[0]], float), np.asarray(J[bones[-1]], float)
            u = (n - h) / np.linalg.norm(n - h)
            t = [float((np.asarray(J[b], float) - h) @ u) / np.linalg.norm(n - h) for b in bones]
            t[0], t[-1] = 0.1, 0.92
            path = [h + (n - h) * x for x in t]
            owner = list(bones[:-1]) + [bones[-2]]
        else:
            a, b = (np.asarray(J[k], float) for k in bones)
            path = [a + (b - a) * t for t in (0.06, 0.94)]
            owner = [bones[0]] * 2
        radius = []
        for i, c in enumerate(path):
            lo = path[max(i - 1, 0)]
            hi = path[min(i + 1, len(path) - 1)]
            near = min(kd.find(lo + (hi - lo) * t)[2] for t in np.linspace(0, 1, 9))
            radius.append(float(np.clip(near * CORE_DEPTH, 0.01, 0.07)))
        # rings round the path, the ends closed by one polygon each (no centre vertex)
        path = np.array(path)
        ax = path[-1] - path[0]
        ax /= np.linalg.norm(ax)
        ref = np.array([0, 0, 1.0]) if abs(ax[2]) < 0.9 else np.array([1.0, 0, 0])
        e1 = np.cross(ax, ref)
        e1 /= np.linalg.norm(e1)
        e2 = np.cross(ax, e1)
        ang = 2 * math.pi * np.arange(sides) / sides
        P = np.concatenate([c + (np.cos(ang)[:, None] * e1 + np.sin(ang)[:, None] * e2) * r
                            for c, r in zip(path, radius)])
        F = [(i * sides + j, i * sides + (j + 1) % sides, (i + 1) * sides + (j + 1) % sides, (i + 1) * sides + j)
             for i in range(len(path) - 1) for j in range(sides)]
        F += [tuple(range(sides))[::-1], tuple((len(path) - 1) * sides + j for j in range(sides))]
        o = G.obj_from(f"{role}-core-{name}", P, F)
        G.recalc_outward(o)
        X.const_uv(o, uv)
        o.data.materials.append(fitted["skin"].data.materials[0])
        ring = np.repeat(np.arange(len(path)), sides)
        Q = S.verts(o)
        for vi in range(len(Q)):
            k = ring[vi]
            g = o.vertex_groups.get(owner[k]) or o.vertex_groups.new(name=owner[k])
            g.add([vi], 1.0, "REPLACE")
        o.parent = rig
        log(role, "core", name, len(o.data.polygons), "faces, radius", [round(r, 3) for r in radius])
        out.append(o)
    return out


def fit_rig(role, objs, Lc):
    import whiskey as WH
    base = S.import_gltf(os.path.join(REPO, "public", "fps", "models", BASE[role]))
    rig = next(o for o in base if o.type == "ARMATURE")
    rig.name = f"{role}-rig"
    Lg, police = SB.game_landmarks(rig)
    M = SB.bone_maps(Lc, Lg, police)
    fitted = {k: SB.fit_object(o, role, rig, M, police) for k, o in objs.items()}
    boots = fit_boots(role, rig, base)
    WH.tuck_hems(fitted["trousers"], boots)
    for b in boots:
        fitted[b.name] = b
    for p in shin_plates(role, rig, boots, fitted["skin"]):
        fitted[p.name] = p
    for c in far_core(role, rig, fitted):
        fitted[c.name] = c
    chains = add_coat_bones(rig, fitted["coat"])
    coat_bone_weights(fitted["coat"], rig, chains)
    log(role, "coat bones", {k: tuple(round(x, 3) for x in v) for k, v in chains.items()})
    return rig, base, fitted


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = argv[0] if argv and not argv[0].startswith("--") else os.path.join(S.HERE, "build", f"{ID}.glb")
    S.reset()
    objs, Lc = design()
    report = {}
    for role in ("police", "terrorist"):
        rig, base, fitted = fit_rig(role, objs, Lc)
        tag_lods(fitted)
        outfit = SK.merge(role, rig, fitted)
        tag_poses(outfit, rig)
        report[role] = {"triangles": outfit["triangles"], "vertices": len(outfit.data.vertices)}
        log("fitted", role, report[role])
    if "--blend" in argv:
        bpy.ops.wm.save_as_mainfile(filepath=argv[argv.index("--blend") + 1])
    raw = os.path.join(S.HERE, "build", f"{ID}.export.glb")
    T.export(raw, report, ID, {}, attributes=True)
    import subprocess
    levels = "13000:0.006,6000:0.02,2600:0.072"
    lods = subprocess.run(["node", os.path.join(S.HERE, "skin_lods.mjs"), raw, "--out", os.path.abspath(out),
                           "--levels", levels], cwd=REPO, check=True, capture_output=True, text=True).stdout
    log(lods.strip())
    # First person: the forearm under the gun (the coat's sleeve and the tooled guard).
    import undertaker_tex as X
    fp = os.path.join(os.path.dirname(os.path.abspath(out)), f"{ID}-forearm.webp")
    X.forearm_texture().save(fp, quality=86)
    log("first-person forearm", fp)


if __name__ == "__main__":
    main()
