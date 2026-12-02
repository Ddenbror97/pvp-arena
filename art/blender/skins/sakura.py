"""
Sakura Rogue (legendary, Founder's Legacy): a female mercenary on the game's own Police and
Terrorist skeletons (owner's brief and concept sheet, 2026-12-02).

  python sakura.py -- <out.glb> [--checks <dir>] [--fast]

1. Anna (CC4 female base, `sources/anna`) is read in her bind pose with her weights
   (sakura_body); the outfit is designed round her in that space (sakura_design): hair as the
   scalp lifted with a high ponytail and scrunchie, crop top, cargo trousers, belt and pouches,
   harness, dog tags, arm bands, bracers, drop-leg holster, pink thigh strap, knee pads. Every
   part is a closed solid; the skin under a garment is removed but for a margin under its
   edges, drawn in so it cannot come through.
2. Everything takes Anna's weights and is fitted to each rig by the same bone maps, so garment
   and skin move together; the boots are fitted on each rig's own feet and the trouser hems
   tucked into them.
3. Textures (sakura_tex): one atlas; the face with makeup and the sakura mark, the hair
   painted on the scalp, the tattoos and fingerless gloves on the skin, the garments' fabric
   and prints, the boots recoloured with pink laces.
4. Export: both rigs in one GLB (`police-rig`, `terrorist-rig`, `<rig>-outfit`), as every skin.
"""
import bpy, json, math, os, sys, time
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import skinlib as S
import sakura_body as SB
import sakura_geo as G
import sakura_design as D
import sakura_tex as X
import skintex as T

REPO = os.path.abspath(os.path.join(S.HERE, "..", "..", ".."))
BASE = {"police": "police-swat.glb", "terrorist": "terrorist-fighter.glb"}
BUDGET = {  # triangles per part (each rig)
    "skin": 8650, "top": 1150, "trousers": 3100, "ponytail": 760, "scrunchie": 240, "belt": 440,
    "boots": 900,
}
T0 = time.time()
FAST = "--fast" in sys.argv


def log(*a):
    print(f"[sakura {time.time() - T0:6.1f}s]", *a, flush=True)


def design():
    """The whole outfit in Anna's bind space: {name: object}."""
    B, parts = SB.load(os.path.join(S.HERE, "sources", "anna", "scene.gltf"))
    Lc = SB.cc_landmarks(B, parts)
    srcs = SB.source_objects(parts)
    skin = D.skin_union(srcs)
    for o in list(bpy.data.objects):  # the nails (painted on the fingers instead)
        if o.name.startswith("src-") and o != skin:
            bpy.data.objects.remove(o)
    J = {n: m[:3, 3] for n, m in B.items()}
    D.face_shape(skin, J)
    D.scalp(skin)
    lash = D.lashes(skin, J)
    full = skin.copy()
    full.data = skin.data.copy()
    full.name = "src-skin-full"
    G.link(full)
    tree = G.bvh(skin)
    tail, scr, base, path = D.ponytail(tree)
    locks = []  # (side_locks: solid strands read as horns at game distance; the concept's
    # loose strands are left out)
    top, top_field, paths = D.crop_top(skin, tree, BUDGET["top"] // 2 - 60)
    pants = D.trousers(skin, Lc)
    beltparts = D.belt(pants)
    leg = D.leg_gear(pants, Lc)
    har = D.harness(skin, top, pants, beltparts[0])
    tags = D.dog_tags(skin, top)
    arms = D.arm_gear(skin, Lc)
    log("designed")

    # ---- weights (Anna's bones), from the whole skin -------------------------------------------
    hipish = lambda n: D.has(n, ("Hip", "Pelvis", "Waist", "Spine01"))
    for o in [top, pants] + har + [tags[0]] + [x for x in arms] + [x for x in leg if "strap" in x.name or "band" in x.name or "knee" in x.name]:
        G.weights_from(o, full, smooth_iters=2)
    for o in arms:
        G.restrict(o, lambda n: D.has(n, ("Upperarm", "Forearm", "Elbow", "Hand")))
    G.weights_from(beltparts[0], full, smooth_iters=2, only=hipish)
    for o in beltparts[1:]:
        G.rigid(o, {k: v for k, v in G.weights_at(full, S.verts(o).mean(0)).items() if hipish(k)} or {"Pelvis": 1.0})
    for o in leg:
        if o.name.startswith(("src-holster", "src-grip")):
            G.rigid(o, G.weights_at(full, S.verts(leg[2]).mean(0)))
    for o in tags[1:]:
        G.rigid(o, {"Spine02": 1.0})
    # Hair: the head; the ponytail blends into the neck and upper back toward its tip.
    G.rigid(scr, {"Head": 1.0})
    ponytail_weights(tail, path)
    log("weights")

    # ---- the skin: to its budget while still closed, then cut under the garments ----------------
    # (decimated after the cuts, an open tube under a bracer collapsed flat and the hands into
    # slivers: owner, "arms have gaps")
    skin = budget_skin(skin, top_field, Lc, BUDGET["skin"])
    log("skin after cuts", G.tris(skin))

    # ---- budgets ---------------------------------------------------------------------------------
    G.decimate_to(pants, BUDGET["trousers"])
    G.decimate_to(tail, BUDGET["ponytail"])
    G.decimate_to(beltparts[0], BUDGET["belt"])
    G.decimate_to(scr, BUDGET["scrunchie"])
    bpy.data.objects.remove(full)
    objs = {"skin": skin, "top": top, "trousers": pants, "ponytail": tail, "scrunchie": scr}
    for o in beltparts + leg + har + tags + arms + lash + locks:
        objs[o.name[4:]] = o
    for k, o in objs.items():
        log(f"  {k:18s} {G.tris(o):6d}")
    log("total", sum(G.tris(o) for o in objs.values()), "+ boots", 2 * G.tris(boot_source()))
    X.build(objs, boot_source(), Lc, J, base, top_field, fast=FAST)
    log("atlas")
    return objs, Lc


def ponytail_weights(tail, path):
    path = np.asarray(tail["path"]).reshape(-1, 3)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    s_of = d / d[-1]
    P = S.verts(tail)
    from scipy.spatial import cKDTree
    _, k = cKDTree(path).query(P)
    s = s_of[k]
    head = np.interp(s, [0, 0.35, 1.0], [1.0, 1.0, 0.45])
    neck = np.interp(s, [0, 0.35, 1.0], [0.0, 0.0, 0.3])
    back = 1 - head - neck
    for g in list(tail.vertex_groups):
        tail.vertex_groups.remove(g)
    for name, w in (("Head", head), ("NeckTwist02", neck), ("Spine02", back)):
        g = tail.vertex_groups.new(name=name)
        for i in np.nonzero(w > 1e-4)[0]:
            g.add([int(i)], float(w[i]), "REPLACE")


def budget_skin(skin, top_field, Lc, target):
    """Decimate the closed skin so that what remains after the cuts is `target` triangles."""
    keep_frac = None
    pre = target * 2
    for _ in range(4):
        trial = skin.copy()
        trial.data = skin.data.copy()
        G.link(trial)
        decimate_skin(trial, pre)
        cut_skin(trial, top_field, Lc)
        got = G.tris(trial)
        if abs(got - target) < target * 0.015 or got <= target and got > target * 0.97:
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
    """Remove the skin under the garments but for a margin under their edges; the margin drawn
    2.5 mm in (it cannot come through the garment); the feet go (boots)."""
    # A face goes only when every corner is well inside the garment (its centroid is not
    # enough on large decimated faces: they reached out past a band's edge).
    part = D.part_of_faces(skin)
    V = S.verts(skin)
    tv, pv = top_field(V), D.trouser_field(V)
    vin = np.zeros(len(V), bool)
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
    vin |= torso & (tv > 0.014)
    vin |= legbody & (pv > 0.045)  # a deep margin under the waistband: the back bends
    vin |= legs & (V[:, 2] < 0.2)
    for side in ("Left", "Right"):
        for a, b, t0, t1 in ((Lc[side + "Arm"], Lc[side + "ForeArm"], 0.455, 0.525),
                             (Lc[side + "ForeArm"], Lc[side + "Hand"], 0.48, 0.89)):
            u = b - a
            t = ((V - a) @ u) / (u @ u)
            d, _ = S.point_segment_distance(V, a, b)
            vin |= armv & (t > t0) & (t < t1) & (d < 0.08)
    kill = np.array([all(vin[list(p.vertices)]) for p in skin.data.polygons])
    G.delete_faces(skin, kill)
    # The margin under the edges, drawn in.
    P = S.verts(skin)
    N = G.vertex_normals(skin)
    tv, pv = top_field(P), D.trouser_field(P)
    pull = np.maximum(np.clip(tv / 0.012, 0, 1), np.clip(pv / 0.012, 0, 1)) * 0.0025
    S.set_verts(skin, P - N * pull[:, None])


def unfold(skin, ref_tree, iters=6):
    """Faces the collapse folded over (facing against the original surface right under them)
    relaxed flat with their neighbours."""
    from mathutils import Vector
    nbr = G.neighbours(skin)
    for _ in range(3):
        C = G.face_centres(skin)
        N = np.array([p.normal[:] for p in skin.data.polygons])
        bad = set()
        for i, c in enumerate(C):
            loc, nor, _, d = ref_tree.find_nearest(Vector(c), 0.004)
            # (Not on the hands: the next finger's surface is as near as its own.)
            if loc is not None and abs(c[0]) < 0.5 and float(np.dot(N[i], nor)) < -0.1:
                bad.update(skin.data.polygons[i].vertices)
        if not bad:
            return
        ring = set(bad)
        for v in list(bad):
            ring.update(nbr[v])
        mask = np.zeros(len(skin.data.vertices), bool)
        mask[list(ring)] = True
        G.smooth(skin, iters, 0.6, mask=mask, keep_boundary=True)
        skin.data.update()


def decimate_skin(skin, target):
    """Collapse the skin to the budget with every region keeping its share: the face and eyes
    most, then the hands, the ears, the arms and torso; the scalp (painted hair) and the legs
    (mostly under the trousers) least. (Weights scale each vertex's collapse cost.)"""
    P = S.verts(skin)
    part = D.part_of_faces(skin)
    vpart = np.empty(len(P), object)
    for p, k in zip(skin.data.polygons, part):
        vpart[list(p.vertices)] = k
    az, el = D.head_angles(P)
    head = vpart == "head"
    face = head & (np.abs(az) < 62) & (el > -50) & (el < 24)
    scalp = head & (D.hair_amount(P) > 0.5)
    hands = np.zeros(len(P), bool)
    for v in skin.data.vertices:
        for gg in v.groups:
            n = skin.vertex_groups[gg.group].name
            if gg.weight > 0.5 and D.has(n, ("Hand", "Thumb", "Index", "Mid", "Ring", "Pinky")):
                hands[v.index] = True
    w = np.select([face | (vpart == "eye"), hands, scalp, head, np.isin(vpart, ["arm", "body"])],
                  [1.0, 0.75, 0.25, 0.5, 0.35], 0.0)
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
    # Collapses can turn a face over: every face facing out again (dark specks otherwise).
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(skin.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(skin.data)
    bm.free()
    skin.data.update()
    unfold(skin, ref_tree)


# ---- per rig ------------------------------------------------------------------------------------


def fit_rig(role, objs, Lc):
    base = S.import_gltf(os.path.join(REPO, "public", "fps", "models", BASE[role]))
    rig = next(o for o in base if o.type == "ARMATURE")
    rig.name = f"{role}-rig"
    Lg, police = SB.game_landmarks(rig)
    M = SB.bone_maps(Lc, Lg, police)
    fitted = {k: SB.fit_object(o, role, rig, M, police) for k, o in objs.items()}
    boots = fit_boots(role, rig, base)
    tuck_hems(fitted["trousers"], boots)
    for b in boots:
        fitted[b.name] = b
    return rig, base, fitted


_BOOT = {}


def boot_source():
    """The combat boot (sakura_design.combat_boot): built once, shared by both rigs."""
    if "o" in _BOOT:
        return _BOOT["o"]
    o, _ = D.combat_boot()
    o.hide_render = True
    _BOOT["o"] = o
    return o


def fit_boots(role, rig, base):
    """The boots on the rig's own feet (the base body's foot: its length and width + 6 mm all
    round, the shaft 24 cm), weighted like the base foot (shin, foot, toes)."""
    raw = boot_source()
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
        qlo, qhi = Q.min(0), Q.max(0)
        length, width, height = (hi[1] - lo[1]) + 0.012, (hi[0] - lo[0]) + 0.012, 0.24
        k = np.array([width / (qhi[0] - qlo[0]), length / (qhi[1] - qlo[1]), height / (qhi[2] - qlo[2])])
        c_src = np.array([(qlo[0] + qhi[0]) / 2, (qlo[1] + qhi[1]) / 2, qlo[2]])
        c_dst = np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, max(lo[2], 0.0)])
        S.set_verts(b, (Q - c_src) * k + c_dst)
        S.transfer_weights(b, body, rig, smooth=1)
        G.restrict(b, {f"{side}Leg", f"{side}Foot", f"{side}ToeBase"})
        b.parent = rig
        out.append(b)
    return out


def tuck_hems(pants, boots):
    """The trouser hems into the boots: under each shaft's top the cloth is drawn inside the
    collar's lining (an ellipse 8 % inside it), cut 3.5 cm down; above the top it stays wide,
    bloused over the collar. Weights there: the shin's (as the shaft's top)."""
    P = S.verts(pants)
    tops = []
    for b in boots:
        B = S.verts(b)
        top = B[:, 2].max()
        # The lining: the boot's points inside the collar (below the rim, nearest the centre).
        rim = B[B[:, 2] > top - 0.03]
        c = rim[:, :2].mean(0)
        R = rim[:, :2] - c
        ax, ay = np.percentile(np.abs(R[:, 0]), 30), np.percentile(np.abs(R[:, 1]), 30)
        tops.append((top, c, ax, ay))
    kill = np.zeros(len(P), bool)
    # Each point to its own leg's boot (the nearest), never the other one.
    own = np.argmin(np.stack([np.linalg.norm(P[:, :2] - c, axis=1) for _, c, _, _ in tops], 1), axis=1)
    for bi, (top, c, ax, ay) in enumerate(tops):
        near = (own == bi) & (np.linalg.norm(P[:, :2] - c, axis=1) < 0.2) & (P[:, 2] < top + 0.006)
        kill |= near & (P[:, 2] < top - 0.035)
        d = P[near, :2] - c
        e = np.sqrt((d[:, 0] / ax) ** 2 + (d[:, 1] / ay) ** 2)
        k = np.minimum(1.0, 0.92 / np.maximum(e, 1e-6))
        P[near, :2] = c + d * k[:, None]
    S.set_verts(pants, P)
    faces_kill = np.array([all(kill[list(p.vertices)]) for p in pants.data.polygons])
    G.delete_faces(pants, faces_kill)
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


def merge(role, rig, fitted):
    """One skinned mesh per rig, one material; no vest (nothing is armour: no `vestStart`, so the
    battle royale draws it all, as the Woodland Ghillie)."""
    objs = list(fitted.values())
    for o in objs:
        for m in list(o.modifiers):
            o.modifiers.remove(m)
        while len(o.data.uv_layers) > 1:
            o.data.uv_layers.remove(o.data.uv_layers[1])
        o.data.uv_layers[0].name = "UVMap"
    out = G.join(objs, f"{role}-outfit")
    G.triangulate(out)
    for p in out.data.polygons:
        p.use_smooth = True
    out["triangles"] = len(out.data.polygons)
    out.parent = rig
    out.matrix_parent_inverse = rig.matrix_world.inverted()
    out.modifiers.new("Armature", "ARMATURE").object = rig
    bad = S.check_weights(out, set(rig.data.bones.keys()))
    log(role, "outfit", out["triangles"], "triangles; weights", bad)
    if bad["unweighted"] or bad["foreign"] or bad["over4"]:
        raise SystemExit(f"{role}: bad weights {bad}")
    return out


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = argv[0] if argv and not argv[0].startswith("--") else os.path.join(S.HERE, "build", "sakura_rogue.glb")
    S.reset()
    objs, Lc = design()
    report = {}
    for role in ("police", "terrorist"):
        rig, base, fitted = fit_rig(role, objs, Lc)
        outfit = merge(role, rig, fitted)
        report[role] = {"triangles": outfit["triangles"], "vertices": len(outfit.data.vertices)}
        log("fitted", role)
    if "--blend" in argv:
        bpy.ops.wm.save_as_mainfile(filepath=argv[argv.index("--blend") + 1])
    T.export(out, report, "sakura_rogue", {})
    # First person: the bare forearm in her skin's own tone (the atlas's arm cell).
    from PIL import Image
    atlas = np.asarray(Image.open(os.path.join(S.HERE, "build", "sakura_rogue", "color.png")).convert("RGB")).astype(np.float32) / 255
    n = atlas.shape[0]
    u0, v0, u1, v1 = X.CELLS["arm"]
    cell = atlas[int((1 - v1) * n):int((1 - v0) * n), int(u0 * n):int(u1 * n)]
    sk = cell[cell.shape[0] // 2:, :].reshape(-1, 3)
    sk = sk[(sk.sum(1) > 0.6) & (sk[:, 0] > sk[:, 2])]
    fa = X.forearm_texture(np.median(sk, 0))
    fp = os.path.join(os.path.dirname(os.path.abspath(out)), "sakura_rogue-forearm.webp")
    fa.save(fp, quality=86)
    log("first-person forearm", fp, np.median(sk, 0).round(3))


if __name__ == "__main__":
    main()
