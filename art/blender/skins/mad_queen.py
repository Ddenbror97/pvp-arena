"""
Mad Queen (legendary, Chaos Collection): an original punk queen on the game's own Police and
Terrorist skeletons (owner's brief, 2026-12-03; palette A "crimson and gold", owner 2026-12-03).

  python mad_queen.py -- <out.glb> [--fast] [--shape <png>] [--blend <file>]

Sakura Rogue's female pipeline (sakura.py) with Mad Queen's own design:

1. Anna (CC4 female base, `sources/anna`) is read in her bind pose with her weights
   (sakura_body); the outfit is designed round her in that space (mad_queen_design): the hair as
   the scalp lifted with two high ponytails in gold crown cuffs, a torn white tank top, the
   cropped biker jacket (srgallimore, `sources/cropjacket`) warped onto her and opened, rolled
   cuffs, leather shorts, a studded belt with a crown buckle, a hip pouch, thigh straps and a drop
   pouch, the knee pad (RivierKlee, `sources/kneepad`), studded wristbands, a studded choker with
   a crown charm, a crown pendant, gold hoops. Every part is a closed solid; the skin under a
   garment is removed but for a margin under its edges, drawn in so it cannot come through.
2. Everything takes Anna's weights and is fitted to each rig by Sakura's bone maps, so garment
   and skin move together; the platform combat boots are fitted on each rig's own feet.
3. Textures (mad_queen_tex): one atlas; the face's makeup and gold crown mark, the platinum
   hair with crimson ends, fishnets and tattoos on the skin, fingerless gloves, the jacket
   recoloured black with crimson sleeves and collar, the top's print, leather, gold.
4. Export: both rigs in one GLB (`police-rig`, `terrorist-rig`, `<rig>-outfit`), as every skin.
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
import mad_queen_design as D
import mad_queen_tex as X
import skintex as T

REPO = os.path.abspath(os.path.join(S.HERE, "..", "..", ".."))
BASE = SK.BASE
BUDGET = {  # triangles per part (each rig)
    "skin": 9400, "top": 1300, "shorts": 1700, "jacket": 4400, "ponytail": 1300, "belt": 420,
}
T0 = time.time()
FAST = "--fast" in sys.argv
SKIN_ID = "mad_queen"


def log(*a):
    print(f"[mad_queen {time.time() - T0:6.1f}s]", *a, flush=True)


def design():
    """The whole outfit in Anna's bind space: ({name: object}, landmarks, joints, extras)."""
    B, parts = SB.load(os.path.join(S.HERE, "sources", "anna", "scene.gltf"))
    eyes = D.transplant_head(parts, B)
    Lc = SB.cc_landmarks(B, parts)
    srcs = SB.source_objects(parts)
    skin = SD.skin_union(srcs)
    for o in list(bpy.data.objects):
        if o.name.startswith("src-") and o != skin:
            bpy.data.objects.remove(o)
    J = {n: m[:3, 3] for n, m in B.items()}
    J.update(eyes)
    D.own_face(skin, J)
    D.scalp(skin)
    lash = SD.lashes(skin, J)
    full = skin.copy()
    full.data = skin.data.copy()
    full.name = "src-skin-full"
    G.link(full)
    tree = G.bvh(skin)
    top, top_field, paths = D.tank_top(skin, tree, BUDGET["top"])
    log("top", G.tris(top))
    sh = D.shorts(skin, Lc)
    log("shorts", G.tris(sh))
    jk = D.jacket(skin, top, Lc)
    log("jacket", G.tris(jk))
    cuffs = D.rolled_cuffs(jk, Lc)
    avoid = G.bvh([skin, top, jk])
    tails = D.ponytails(tree, avoid)
    beltparts = D.belt(sh)
    leg = D.leg_gear(sh, skin, Lc)
    pad, padstraps = D.knee_pad(skin, Lc)
    arms = D.arm_gear(skin, Lc)
    neck = D.neck_gear(skin, J, Lc)
    log("designed")
    objs = {"skin": skin, "top": top, "shorts": sh, "jacket": jk}
    for o in cuffs + beltparts + leg + [pad] + padstraps + arms + neck + lash:
        objs[o.name[4:]] = o
    for tail, cuff, base, path in tails:
        objs[tail.name[4:]] = tail
        objs[cuff.name[4:]] = cuff
    extras = {"top_field": top_field, "tails": tails, "full": full}
    return objs, Lc, J, extras


def weights(objs, extras):
    """Anna's weights on every part (her bones): garments from the whole skin under them, hard
    parts rigid on the bone they sit on, the ponytails from the head down to the chest."""
    full = extras["full"]
    no_head = lambda n: not SD.has(n, ("Head", "Facial", "Jaw", "Eye", "Teeth", "Tongue"))
    upper = lambda n: not SD.has(n, SD.LEG_BONES) and no_head(n)
    hipish = lambda n: SD.has(n, SD.HIP_BONES)
    for k, o in objs.items():
        if k == "skin":
            continue
        if k in ("top",) or k.startswith(("choker", "chain")):
            G.weights_from(o, full, smooth_iters=2, only=upper)
        elif k == "jacket" or k.startswith("cuff-"):
            G.weights_from(o, full, smooth_iters=3, only=upper)
        elif k == "shorts" or k.startswith(("strap", "kneestrap", "kneepad")):
            G.weights_from(o, full, smooth_iters=2, only=lambda n: SD.has(n, SD.LEG_BONES + SD.HIP_BONES))
        elif k == "belt":
            G.weights_from(o, full, smooth_iters=2, only=hipish)
        elif k.startswith(("wrist-", "wstud")):
            G.weights_from(o, full, smooth_iters=1, only=lambda n: SD.has(n, ("Forearm", "Hand")))
        elif k.startswith(("buckle", "pouch")):
            G.rigid(o, {k2: v for k2, v in G.weights_at(full, S.verts(o).mean(0)).items() if hipish(k2)} or {"Pelvis": 1.0})
        elif k.startswith("droppouch"):
            G.rigid(o, G.weights_at(full, S.verts(o).mean(0)))
        elif k.startswith(("cstud", "charm")):
            G.rigid(o, {"NeckTwist01": 1.0})
        elif k.startswith("pendant"):
            G.rigid(o, {"Spine02": 1.0})
        elif k.startswith(("hoop", "lash", "haircuff")):
            G.rigid(o, {"Head": 1.0})
    for tail, cuff, base, path in extras["tails"]:
        ponytail_weights(tail, path)
    for o in objs.values():
        if any(g.name.startswith("CC_Base_") for g in o.vertex_groups):
            for g in o.vertex_groups:
                g.name = SB.short(g.name)


def ponytail_weights(tail, path):
    """Rigid on the head from the cuff to a third of the way down, then toward the neck, and the
    tips on the upper chest they lie on (no hair simulation; the head's turn sways them)."""
    path = np.asarray(path).reshape(-1, 3)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    s_of = d / d[-1]
    P = S.verts(tail)
    from scipy.spatial import cKDTree
    _, k = cKDTree(path).query(P)
    s = s_of[k]
    head = np.interp(s, [0, 0.3, 0.75, 1.0], [1.0, 1.0, 0.45, 0.2])
    neck = np.interp(s, [0, 0.3, 0.75, 1.0], [0.0, 0.0, 0.35, 0.35])
    chest = 1 - head - neck
    for g in list(tail.vertex_groups):
        tail.vertex_groups.remove(g)
    for name, w in (("Head", head), ("NeckTwist02", neck), ("Spine02", chest)):
        g = tail.vertex_groups.new(name=name)
        for i in np.nonzero(w > 1e-4)[0]:
            g.add([int(i)], float(w[i]), "REPLACE")


# ---- the skin: budget and cuts -----------------------------------------------------------------


def covered(skin, top_field, Lc):
    """Per vertex: under a garment (well inside, not the margin under an edge)."""
    part = SD.part_of_faces(skin)
    V = S.verts(skin)
    vpart = np.empty(len(V), object)
    for p, k in zip(skin.data.polygons, part):
        vpart[list(p.vertices)] = k
    torso = np.isin(vpart, ["body", "arm", "leg"])
    legbody = np.isin(vpart, ["leg", "body"])
    tv, sv = top_field(V), D.shorts_field(V)
    vin = (torso & (tv > 0.014)) | (legbody & (sv > 0.03))
    vin |= (vpart == "leg") & (V[:, 2] < 0.2)  # inside the boots
    # Under the jacket: the upper arms to the rolled cuff, the back and sides of the torso.
    armv = vpart == "arm"
    for side in ("Left", "Right"):
        sh, el, wr = (np.asarray(Lc[side + k]) for k in ("Arm", "ForeArm", "Hand"))
        u = el - sh
        t = ((V - sh) @ u) / (u @ u)
        d, _ = S.point_segment_distance(V, sh, el)
        vin |= armv & (t > 0.18) & (t < 1.01) & (d < 0.08)
        u2 = wr - el
        t2 = ((V - el) @ u2) / (u2 @ u2)
        d2, _ = S.point_segment_distance(V, el, wr)
        vin |= armv & (t2 > -0.01) & (t2 < 0.3) & (d2 < 0.07)
    back = (vpart == "body") & (V[:, 2] > 1.14) & (V[:, 2] < 1.37) & ((V[:, 1] > 0.0) | (np.abs(V[:, 0]) > 0.135))
    vin |= back
    return vin


def cut_skin(skin, top_field, Lc):
    vin = covered(skin, top_field, Lc)
    kill = np.array([all(vin[list(p.vertices)]) for p in skin.data.polygons])
    G.delete_faces(skin, kill)
    P = S.verts(skin)
    N = G.vertex_normals(skin)
    tv, sv = top_field(P), D.shorts_field(P)
    pull = np.maximum(np.clip(tv / 0.012, 0, 1), np.clip(sv / 0.012, 0, 1)) * 0.0025
    S.set_verts(skin, P - N * pull[:, None])


def decimate_skin(skin, target):
    """The skin to the budget with every region keeping its share: the face and eyes most, then
    the hands, the head, the legs (bare under the fishnets), the arms and torso; the scalp least."""
    P = S.verts(skin)
    part = SD.part_of_faces(skin)
    vpart = np.empty(len(P), object)
    for p, k in zip(skin.data.polygons, part):
        vpart[list(p.vertices)] = k
    az, el = SD.head_angles(P)
    head = vpart == "head"
    face = head & (np.abs(az) < 62) & (el > -50) & (el < 24)
    scalp = head & (SD.hair_amount(P) > 0.5)
    hands = np.zeros(len(P), bool)
    for v in skin.data.vertices:
        for gg in v.groups:
            n = skin.vertex_groups[gg.group].name
            if gg.weight > 0.5 and SD.has(n, ("Hand", "Thumb", "Index", "Mid", "Ring", "Pinky")):
                hands[v.index] = True
    w = np.select([face | (vpart == "eye"), hands, scalp, head, vpart == "leg", np.isin(vpart, ["arm", "body"])],
                  [1.0, 0.75, 0.2, 0.5, 0.4, 0.35], 0.0)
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


def budget_skin(skin, top_field, Lc, target):
    """Decimate the closed skin so that what remains after the cuts is `target` triangles."""
    pre = target * 2
    for _ in range(5):
        trial = skin.copy()
        trial.data = skin.data.copy()
        G.link(trial)
        decimate_skin(trial, pre)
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
    decimate_skin(trial, pre)
    cut_skin(trial, top_field, Lc)
    bpy.data.objects.remove(skin)
    trial.name = "src-skin"
    return trial


def budgets(objs, extras, Lc):
    objs["skin"] = budget_skin(objs["skin"], extras["top_field"], Lc, BUDGET["skin"])
    G.decimate_to(objs["shorts"], BUDGET["shorts"])
    G.decimate_to(objs["jacket"], BUDGET["jacket"])
    G.decimate_to(objs["belt"], BUDGET["belt"])
    for k, o in objs.items():
        if k.startswith("ponytail"):
            G.decimate_to(o, BUDGET["ponytail"])
        elif k.startswith(("haircuff", "cuff-")):
            G.decimate_to(o, 220)
        elif k.startswith(("strap", "kneestrap", "choker", "wrist-")):
            G.decimate_to(o, 200)
        elif k.startswith(("chain", "hoop")):
            G.decimate_to(o, 120)


# ---- shape pass: flat colours in her bind space ------------------------------------------------

FLAT = {
    "skin": (0.86, 0.66, 0.56), "top": (0.92, 0.91, 0.88), "shorts": (0.05, 0.05, 0.055),
    "jacket": (0.06, 0.055, 0.06), "cuff-": (0.5, 0.04, 0.08), "haircuff": (0.83, 0.64, 0.2), "ponytail": (0.92, 0.86, 0.7),
    "belt": (0.06, 0.06, 0.06), "buckle": (0.83, 0.64, 0.2), "pouch": (0.09, 0.08, 0.08),
    "strap": (0.08, 0.07, 0.07), "droppouch": (0.09, 0.08, 0.08), "kneepad": (0.5, 0.04, 0.08),
    "kneestrap": (0.06, 0.06, 0.06), "wrist-": (0.05, 0.05, 0.05), "wstud": (0.83, 0.64, 0.2),
    "choker": (0.05, 0.05, 0.05), "cstud": (0.83, 0.64, 0.2), "charm": (0.83, 0.64, 0.2),
    "chain": (0.83, 0.64, 0.2), "pendant": (0.83, 0.64, 0.2), "hoop": (0.83, 0.64, 0.2),
    "lash": (0.02, 0.02, 0.02), "boot": (0.04, 0.04, 0.045),
}


def flat_material(key):
    col = next((c for k, c in FLAT.items() if key.startswith(k)), (0.5, 0.5, 0.5))
    m = bpy.data.materials.get("flat-" + key) or bpy.data.materials.new("flat-" + key)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*[c ** 2.2 for c in col], 1)
    metal = col == (0.83, 0.64, 0.2)
    bsdf.inputs["Metallic"].default_value = 0.9 if metal else 0.0
    bsdf.inputs["Roughness"].default_value = 0.35 if metal else (0.45 if key in ("jacket", "shorts", "boot") else 0.6)
    m.diffuse_color = (*col, 1)
    return m


def shape_render(objs, png, boots=()):
    for k, o in list(objs.items()) + [(b.name[4:], b) for b in boots]:
        o.data.materials.clear()
        o.data.materials.append(flat_material(k.replace("src-", "")))
        for p in o.data.polygons:
            p.material_index = 0
    for o in bpy.data.objects:
        if o.type == "MESH" and o.name not in {x.name for x in list(objs.values()) + list(boots)}:
            o.hide_render = True
    files = S.render_views(png.replace(".png", ""), views=(("front", 0), ("diag", 35), ("side", 90), ("back", 180)),
                           centre=(0, 0, 0.86), scale=1.86, size=640, engine="CYCLES", samples=24)
    head = S.render_views(png.replace(".png", "") + "-head", views=(("hfront", 0), ("hdiag", 40)),
                          centre=(0, 0, 1.47), scale=0.52, size=640, engine="CYCLES", samples=24)
    S.montage(files + head, png, cols=6)
    log("shape render", png)


def boots_in_bind(Lc):
    """The boot on Anna's own feet (for the shape pass only; each rig gets its own fit)."""
    raw, H = D.combat_boot()
    out = []
    for side in ("Left", "Right"):
        b = raw.copy()
        b.data = raw.data.copy()
        b.name = f"src-boot-{side}"
        G.link(b)
        ank, toe = np.asarray(Lc[side + "Foot"]), np.asarray(Lc[side + "ToeBase"])
        length = 0.25
        Q = S.verts(b)
        k = np.array([0.095 / (Q[:, 0].max() - Q[:, 0].min()) * 1.0, length, length])
        c = np.array([ank[0], (ank[1] + toe[1]) / 2 + 0.01, 0.0])
        S.set_verts(b, Q * k + c)
        out.append(b)
    bpy.data.objects.remove(raw)
    return out


# ---- per rig ------------------------------------------------------------------------------------

_BOOT = {}


def boot_source():
    if "o" in _BOOT:
        return _BOOT["o"]
    o, _ = D.combat_boot()
    o.hide_render = True
    _BOOT["o"] = o
    return o


def fit_boots(role, rig, base, height=0.29):
    """The platform boots on the rig's own feet (the base foot's length and width + 7 mm all
    round, the shaft to mid shin), weighted like the base foot (shin, foot, toes)."""
    raw = boot_source()
    body = max((o for o in base if o.type == "MESH"), key=lambda o: len(o.data.vertices))
    BP = S.verts(body)
    dom = SD.dominant(body)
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
        length, width = (hi[1] - lo[1]) + 0.014, (hi[0] - lo[0]) + 0.014
        k = np.array([width / (qhi[0] - qlo[0]), length / (qhi[1] - qlo[1]), height / (qhi[2] - qlo[2])])
        c_src = np.array([(qlo[0] + qhi[0]) / 2, (qlo[1] + qhi[1]) / 2, qlo[2]])
        c_dst = np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, max(lo[2], 0.0)])
        S.set_verts(b, (Q - c_src) * k + c_dst)
        S.transfer_weights(b, body, rig, smooth=1)
        G.restrict(b, {f"{side}Leg", f"{side}Foot", f"{side}ToeBase"})
        b.parent = rig
        out.append(b)
    return out


def fit_rig(role, objs, Lc):
    base = S.import_gltf(os.path.join(REPO, "public", "fps", "models", BASE[role]))
    rig = next(o for o in base if o.type == "ARMATURE")
    rig.name = f"{role}-rig"
    Lg, police = SB.game_landmarks(rig)
    M = SB.bone_maps(Lc, Lg, police)
    fitted = {k: SB.fit_object(o, role, rig, M, police) for k, o in objs.items()}
    for b in fit_boots(role, rig, base):
        fitted[b.name] = b
    for o in base:
        if o.type == "MESH":
            bpy.data.objects.remove(o)
    return rig, fitted


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = argv[0] if argv and not argv[0].startswith("--") else os.path.join(S.HERE, "build", "mad_queen.glb")
    S.reset()
    objs, Lc, J, extras = design()
    if "--shape" in argv:
        bpy.data.objects.remove(extras["full"])
        shape_render(objs, argv[argv.index("--shape") + 1], boots_in_bind(Lc))
        if "--blend" in argv:
            bpy.ops.wm.save_as_mainfile(filepath=argv[argv.index("--blend") + 1])
        return
    weights(objs, extras)
    log("weights")
    budgets(objs, extras, Lc)
    bpy.data.objects.remove(extras["full"])
    for k, o in objs.items():
        log(f"  {k:18s} {G.tris(o):6d}")
    log("total", sum(G.tris(o) for o in objs.values()), "+ boots", 2 * G.tris(boot_source()))
    bases = [np.asarray(t[2]) for t in extras["tails"]]
    X.build(objs, boot_source(), Lc, J, bases, fast=FAST)
    log("atlas")
    report = {}
    for role in ("police", "terrorist"):
        rig, fitted = fit_rig(role, objs, Lc)
        outfit = SK.merge(role, rig, fitted)
        report[role] = {"triangles": outfit["triangles"], "vertices": len(outfit.data.vertices)}
        log("fitted", role, report[role])
    if "--blend" in argv:
        bpy.ops.wm.save_as_mainfile(filepath=argv[argv.index("--blend") + 1])
    T.export(out, report, SKIN_ID, {})
    from PIL import Image
    atlas = np.asarray(Image.open(os.path.join(S.HERE, "build", SKIN_ID, "color.png")).convert("RGB")).astype(np.float32) / 255
    n = atlas.shape[0]
    u0, v0, u1, v1 = X.CELLS["arm"]
    cell = atlas[int((1 - v1) * n):int((1 - v0) * n), int(u0 * n):int(u1 * n)]
    sk = cell.reshape(-1, 3)
    sk = sk[(sk.sum(1) > 0.9) & (sk[:, 0] > sk[:, 2] * 1.1) & (sk[:, 0] < sk[:, 1] * 1.6)]
    fa = X.forearm_texture(np.median(sk, 0))
    fp = os.path.join(os.path.dirname(os.path.abspath(out)), f"{SKIN_ID}-forearm.webp")
    fa.save(fp, quality=86)
    log("first-person forearm", fp, np.median(sk, 0).round(3))


if __name__ == "__main__":
    main()
