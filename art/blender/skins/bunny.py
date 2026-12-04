"""
Battle Bunny (legendary, Mascot Mayhem): a man in a battered pink rabbit mascot costume on the game's
own Police and Terrorist skeletons (owner's brief and reference image, 2026-12-04; an original
mascot, not the reference's character: docs/FPS-BATTLE-BUNNY.md).

  python bunny.py -- <out.glb> [--fast] [--blend <file>]

1. The fighter (Jungle Jim's CC4 base, `sources/fighter`, CC BY; as Mad Joker) is read in his bind
   pose with his own weights; the costume is designed round him in that space (bunny_design):
   the padded suit is his own skin pushed out (so every joint bends with his weights and nothing
   can open between pieces), the mascot head from Minimoku's Cute Bunny (`sources/bb_minimoku`),
   the ears, lids, brows, nose and teeth, the neck collar, the belly panel, the tail, the repair
   patches, the Falcon belt (`sources/falcon`) with bronelovec's pouches (`sources/magpouch`).
2. Everything takes his weights and is fitted to each rig by the same bone maps as Sakura Rogue
   (sakura_body); the head and its parts ride the head bone. The ears get three cosmetic bones each
   on every rig (ear_<L|R><1-3>, hung from Head), swung by the game (character-ears.ts). The boots
   (sakura_design's combat boot, pink suede) are fitted on each rig's own feet, the legs tucked in.
3. Textures (bunny_tex): one atlas.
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
import mad_joker_body as MB
import mad_joker_design as MD
import bunny_design as BD
import mad_joker as MJ

REPO = os.path.abspath(os.path.join(S.HERE, "..", "..", ".."))
BASE = {"police": "police-swat.glb", "terrorist": "terrorist-fighter.glb"}
FIGHTER = os.path.join(S.HERE, "sources", "fighter", "scene.gltf")
# Triangles per part (LOD0 under the test's 35k with the boots).
BUDGET = {"skin": 12500, "head": 4600, "ear": 1250, "inner": 260, "lids": 520, "brows": 360, "nose": 380,
          "eyes": 480, "collar": 1100, "belly": 900, "belt": 900, "tail": 320}
T0 = time.time()
FAST = "--fast" in sys.argv
ARM = D.ARM_BONES
HEADISH = D.HEAD_BONES[:5]


def log(*a):
    print(f"[bunny {time.time() - T0:6.1f}s]", *a, flush=True)


def hipish(n):
    return D.has(n, ("Hip", "Pelvis", "Waist", "Spine01"))


def spine(n):
    return D.has(n, ("Spine", "Waist", "Pelvis", "Hip")) and not D.has(n, ("Thigh",))


def rigid_at(o, full, allowed, fallback):
    w = {k: v for k, v in G.weights_at(full, S.verts(o).mean(0)).items() if allowed(k)}
    s = sum(w.values())
    G.rigid(o, {k: v / s for k, v in w.items()} if w else fallback)


def decimate_suit(o, target):
    """The suit to its budget, the hands (five fingers that must close round a grip) and the
    neck kept finest."""
    P = S.verts(o)
    dom = D.dominant(o)
    w = np.array([1.0 if D.has(n or "", ("Index", "Mid", "Ring", "Pinky", "Thumb")) else
                  0.7 if D.has(n or "", ("Hand",)) else 0.25 for n in dom])
    g = o.vertex_groups.new(name="_protect")
    for i in range(len(P)):
        g.add([i], float(w[i]), "REPLACE")
    t = G.tris(o)
    if t > target:
        m = o.modifiers.new("dec", "DECIMATE")
        m.ratio = target / t
        m.vertex_group = "_protect"
        m.invert_vertex_group = True
        m.vertex_group_factor = 10.0
        m.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=m.name)
    o.vertex_groups.remove(o.vertex_groups["_protect"])



def head_blend(o, z0, z1):
    """Each vertex's weights blended towards Head alone from z0 (its own) to z1 (rigid on the
    head, as the mascot head is), so the part's top stays inside the head on every rig."""
    hg = o.vertex_groups.get("Head") or o.vertex_groups.new(name="Head")
    for v in o.data.vertices:
        f = float(BD.smoothstep(z0, z1, v.co.z))
        if f <= 0:
            continue
        for g in list(v.groups):
            vg = o.vertex_groups[g.group]
            vg.add([v.index], g.weight * (1 - f), "REPLACE")
        cur = next((g.weight for g in v.groups if g.group == hg.index), 0.0)
        hg.add([v.index], cur + f, "REPLACE")


def join_into(a, b):
    """b joined into a (vertex groups merged by name); a returned."""
    for x in bpy.context.view_layer.objects:
        x.select_set(x is a or x is b)
    bpy.context.view_layer.objects.active = a
    bpy.ops.object.join()
    return a


def design():
    """The whole look in the fighter's bind space: ({name: object}, Lc, J)."""
    B, parts = MB.load(FIGHTER)
    Lc = SB.cc_landmarks(B, parts)
    J = MB.joints(B)
    srcs = SB.source_objects(parts)
    skin = D.skin_union(srcs)
    for o in list(bpy.data.objects):
        if o.name.startswith("src-") and o != skin:
            bpy.data.objects.remove(o)
    full = skin.copy()
    full.data = skin.data.copy()
    full.name = "src-skin-full"
    G.link(full)
    suit = BD.suit(skin, Lc)
    bpy.data.objects.remove(skin)
    suit.name = "src-skin"
    H = BD.head()
    collar = BD.collar(suit)
    sock = BD.neck_sock(suit, H["head"])
    belly = BD.belly(suit, Lc)
    tail = BD.tail(suit, Lc)
    patches = BD.patches(suit)
    belt = MD.battle_belt(suit, Lc)
    G.decimate_to(belt, BUDGET["belt"])
    pouches = BD.belt_pouches(belt, Lc)
    log("designed")

    # ---- weights (his bones) -----------------------------------------------------------------
    # (The layers on the suit take the suit's own weights, unrestricted: with only the spine's, the
    # belly panel and the belt fell behind the padded front on the Police rig, whose thigh maps
    # move the lower belly differently; the suit hid them.)
    for o in [collar, belly, belt] + patches:
        G.weights_from(o, suit, smooth_iters=2)
    # The neck sock follows the fighter's own neck and head (its top rides the head), then joins
    # the collar (one part, one cell).
    G.weights_from(sock, full, smooth_iters=2)
    head_blend(sock, 1.684, 1.705)
    a = sock.data.attributes.new("sock", "FLOAT", "POINT")
    a.data.foreach_set("value", np.ones(len(sock.data.vertices), np.float32))
    collar = join_into(collar, sock)
    G.restrict(collar, lambda n: not D.has(n, ARM + ("Thigh", "Calf")))
    rigid_at(tail, full, hipish, {"Pelvis": 1.0})
    for p in pouches:
        rigid_at(p, full, hipish, {"Pelvis": 1.0})
    for k, o in H.items():
        G.rigid(o, {"Head": 1.0})
    bpy.data.objects.remove(full)
    log("weights")

    # ---- budgets -------------------------------------------------------------------------------
    decimate_suit(suit, BUDGET["skin"])
    G.decimate_to(H["head"], BUDGET["head"])
    for side in ("L", "R"):
        G.decimate_to(H[f"ear-{side}"], BUDGET["ear"])
        G.decimate_to(H[f"inner-{side}"], BUDGET["inner"])
    for key in ("lids", "brows", "nose", "eyes"):
        G.decimate_to(H[key], BUDGET[key])
    G.decimate_to(collar, BUDGET["collar"])
    G.decimate_to(belly, BUDGET["belly"])
    objs = {"skin": suit, "collar": collar, "belly": belly, "tail": tail, "belt": belt}
    objs.update(H)
    for p in patches + pouches:
        objs[p.name[4:]] = p
    for k, o in objs.items():
        log(f"  {k:14s} {G.tris(o):6d}")
    log("total", sum(G.tris(o) for o in objs.values()))
    return objs, Lc, J


# ---- the ears' cosmetic bones (per rig) -----------------------------------------------------------

EAR_BONES = 3


def ear_t(o):
    a = o.data.attributes.get("ear_t")
    t = np.empty(len(o.data.vertices), np.float32)
    a.data.foreach_get("value", t)
    return t


def add_ear_bones(rig, fitted):
    """Three bones up each ear's own centre line (from its root to its tip, through the fold for
    the left one), hung from Head; the ear's vertices weighted along them by `ear_t` (the root's
    first 10 % still the head's)."""
    bpy.context.view_layer.objects.active = rig
    for x in bpy.context.view_layer.objects:
        x.select_set(x is rig)
    bpy.ops.object.mode_set(mode="EDIT")
    eb = rig.data.edit_bones
    inv = rig.matrix_world.inverted()
    names = {}
    for side in ("L", "R"):
        o = fitted[f"ear-{side}"]
        P = S.verts(o)
        t = ear_t(o)
        pts = []
        for k in range(EAR_BONES + 1):
            tk = k / EAR_BONES
            sel = np.abs(t - tk) < 0.05
            if not sel.any():
                sel = np.argsort(np.abs(t - tk))[:12]
            pts.append(P[sel].mean(0))
        pts[0] = P[t < 0.04].mean(0) if (t < 0.04).any() else pts[0]
        parent = eb["Head"]
        chain = []
        for k in range(EAR_BONES):
            b = eb.new(f"ear_{side}{k + 1}")
            b.head, b.tail = inv @ Vector(pts[k]), inv @ Vector(pts[k + 1])
            b.parent = parent
            if k:
                b.use_connect = True
            parent = b
            chain.append(b.name)
        names[side] = chain
    bpy.ops.object.mode_set(mode="OBJECT")
    for side in ("L", "R"):
        for key in (f"ear-{side}", f"inner-{side}"):
            ear_weights(fitted[key], names[side])
    return names


def ear_weights(o, chain):
    t = ear_t(o)
    for g in list(o.vertex_groups):
        o.vertex_groups.remove(g)
    head = o.vertex_groups.new(name="Head")
    groups = [o.vertex_groups.new(name=n) for n in chain]
    n = len(chain)
    for i, ti in enumerate(t):
        w = {}
        root = float(np.clip(1 - ti / 0.1, 0, 1))
        if root > 0:
            w[-1] = root
        # Linear between the bones' middles.
        x = float(np.clip(ti * n - 0.5, 0, n - 1))
        k0 = int(math.floor(x))
        f = x - k0
        rest = 1 - root
        if rest > 0:
            w[k0] = w.get(k0, 0) + rest * (1 - f)
            if f > 0 and k0 + 1 < n:
                w[k0 + 1] = w.get(k0 + 1, 0) + rest * f
        for k, wt in w.items():
            if wt <= 1e-4:
                continue
            (head if k == -1 else groups[k]).add([i], wt, "REPLACE")


# ---- boots --------------------------------------------------------------------------------------

def fit_boots(role, rig, base, height=0.29, pad=0.024):
    """The combat boots on the rig's own feet (sakura's fit), roomier: the costume's padded legs go
    into them."""
    raw = SK.boot_source()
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
        length, width = (hi[1] - lo[1]) + pad, (hi[0] - lo[0]) + pad
        k = np.array([width / (qhi[0] - qlo[0]), length / (qhi[1] - qlo[1]), height / (qhi[2] - qlo[2])])
        c_src = np.array([(qlo[0] + qhi[0]) / 2, (qlo[1] + qhi[1]) / 2, qlo[2]])
        c_dst = np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, max(lo[2], 0.0)])
        S.set_verts(b, (Q - c_src) * k + c_dst)
        S.transfer_weights(b, body, rig, smooth=1)
        G.restrict(b, {f"{side}Leg", f"{side}Foot", f"{side}ToeBase"})
        b.parent = rig
        out.append(b)
    return out


def collar_under_head(collar, head, ring, gap=0.003):
    """The ring's vertices that the head sits on (the Terrorist's head rides lower on its neck,
    so the chin pressed into the collar's front and creased it) moved down out of the head. The
    neck sleeve (its top weighted to Head) belongs inside the head and stays."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    HP = S.verts(head)
    tree = BVHTree.FromPolygons([tuple(p) for p in HP], [tuple(p.vertices) for p in head.data.polygons])
    hg = collar.vertex_groups.get("Head")
    P = S.verts(collar)
    up = Vector((0, 0, 1))
    for v in collar.data.vertices:
        if not ring[v.index]:
            continue
        p = Vector(P[v.index])
        n, q = 0, p.copy()
        while True:
            hit = tree.ray_cast(q, up, 0.5)
            if hit[0] is None:
                break
            n += 1
            q = hit[0] + up * 1e-5
        if n % 2 == 1:  # inside the head: down to just under its lower surface
            hit = tree.ray_cast(p, -up, 0.2)
            if hit[0] is not None:
                P[v.index, 2] = hit[0].z - gap
    S.set_verts(collar, P)


def smooth_collar(suit, collar, head, iters=6):
    """The collar ring evened out after its lift: lift_over pushes each vertex off the padded
    chest on its own, which crumpled the ring's front; Laplacian passes (the sleeve's vertices
    too, a plain tube), then one more lift so nothing sinks back into the suit."""
    # The neck sleeve (tagged `sock`) stays where it is: it closes the slit under the head.
    att = collar.data.attributes.get("sock")
    sock = np.zeros(len(collar.data.vertices), np.float32)
    if att is not None:
        att.data.foreach_get("value", sock)
    ring = sock < 0.5
    P0 = S.verts(collar)
    P = P0.copy()
    nbr = G.neighbours(collar)
    for _ in range(iters):
        Q = P.copy()
        for i, nb in enumerate(nbr):
            if nb and ring[i]:
                Q[i] = P[i] * 0.4 + P[list(nb)].mean(0) * 0.6
        P = Q
    S.set_verts(collar, P)
    collar_under_head(collar, head, ring)
    P = S.verts(collar)
    for _ in range(2):
        Q = P.copy()
        for i, nb in enumerate(nbr):
            if nb and ring[i]:
                Q[i] = P[i] * 0.5 + P[list(nb)].mean(0) * 0.5
        P = Q
    S.set_verts(collar, P)
    MJ.lift_over(suit, [collar], 0.0025)
    P = S.verts(collar)
    P[~ring] = P0[~ring]
    S.set_verts(collar, P)
    if att is not None:
        collar.data.attributes.remove(collar.data.attributes["sock"])


def drop_feet(suit, boots, depth=0.035):
    """The suit's padded feet gone inside the boots: tuck_hems cuts within 20 cm of each shaft, so
    on a rig with longer feet (the Terrorist's) the toes survived, weighted to the shin, and poked
    out under the soles when the foot bent."""
    P = S.verts(suit)
    top = min(S.verts(b)[:, 2].max() for b in boots)
    kill = P[:, 2] < top - depth
    G.delete_faces(suit, np.array([all(kill[list(p.vertices)]) for p in suit.data.polygons]))


# ---- per rig ------------------------------------------------------------------------------------

LAYERS = (
    ("skin", ("belly", "belt", "collar", "tail", "patch-knee-L", "patch-elbow-R", "patch-back-L"), 0.0025),
    ("belly", ("belt",), 0.002),
    ("belt", ("pouch-L", "pouch-R", "pouch-B"), 0.0015),
)


def fit_rig(role, objs, Lc):
    import mad_joker as MJ
    base = S.import_gltf(os.path.join(REPO, "public", "fps", "models", BASE[role]))
    rig = next(o for o in base if o.type == "ARMATURE")
    rig.name = f"{role}-rig"
    Lg, police = SB.game_landmarks(rig)
    M = SB.bone_maps(Lc, Lg, police)
    fitted = {k: SB.fit_object(o, role, rig, M, police) for k, o in objs.items()}
    add_ear_bones(rig, fitted)
    for under, over, margin in LAYERS:
        MJ.lift_over(fitted[under], [fitted[k] for k in over if k in fitted], margin)
    smooth_collar(fitted["skin"], fitted["collar"], fitted["head"])
    boots = fit_boots(role, rig, base)
    SK.tuck_hems(fitted["skin"], boots)
    drop_feet(fitted["skin"], boots)
    for b in boots:
        fitted[b.name] = b
    return rig, base, fitted


# Small parts that leave after level 2 (far away their silhouette is nothing; the face keeps its
# eyes and nose to the last level, the ears never leave).
LOD_RANGE = ((("teeth", "brows", "lids", "patch", "pouch-B", "tail"), 0, 2),)
LOD_LEVELS = "12000:0.006,5200:0.018,2500:0.027"


def tag_lods(fitted, rig):
    import mad_joker as MJ
    MJ.LOD_RANGE = LOD_RANGE
    MJ.LOCK_RIMS = ()
    MJ.tag_lods(fitted)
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
    out = argv[0] if argv and not argv[0].startswith("--") else os.path.join(S.HERE, "build", "battle_bunny.glb")
    S.reset()
    objs, Lc, J = design()
    import bunny_tex as X
    X.build(objs, {"objects": [SK.boot_source()]}, Lc, J, fast=FAST)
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
    raw = os.path.join(S.HERE, "build", "battle_bunny.export.glb")
    T.export(raw, report, "battle_bunny", {}, attributes=True)
    import subprocess
    lods = subprocess.run(["node", os.path.join(S.HERE, "skin_lods.mjs"), raw, "--out", os.path.abspath(out),
                           "--levels", LOD_LEVELS],
                          cwd=REPO, check=True, capture_output=True, text=True).stdout
    log(lods.strip())
    fa = X.forearm_texture()
    fp = os.path.join(os.path.dirname(os.path.abspath(out)), "battle_bunny-forearm.webp")
    fa.save(fp, quality=86)
    log("first-person forearm", fp)


if __name__ == "__main__":
    main()
