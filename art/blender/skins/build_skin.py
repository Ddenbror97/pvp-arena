"""
Build one character skin GLB (both rigs) from the downloaded garments.

  python build_skin.py -- <skin id> <out.glb> [--checks <dir>] [--blend <out.blend>]

Per rig (Police "police-swat.glb", Terrorist "terrorist-fighter.glb"), unchanged skeleton:
  1. import the game's character and the garments (art/blender/skins/sources, see README.md);
  2. warp each garment from its landmarks (garments.json) onto the rig's joints (skinlib.warp),
     the shirt's sleeves split from its torso at the seam;
  3. fit the plate carrier round the shirt, the boots on the feet, the headwear on the head;
  4. keep layers apart (shirt over trousers, vest over shirt, trousers over boots, collar off
     the neck, cuffs off the gloves): skinlib.push_out, then a light relax of what moved;
  5. copy the body's skin weights (nearest face, interpolated), smooth, limit 4, normalise;
     the vest and the headwear only take weights from the bones they may follow;
  6. keep from the body only what the outfit does not cover (the hands; the Terrorist's
     masked head) and recolour it into the outfit's atlas;
  7. pack everything into one atlas (colour 2048, normal 1024, metal/rough 512) and one
     material, the vest's triangles last (the battle royale draws without them);
  8. export: both rigs in one GLB ("police-rig", "terrorist-rig"), the outfit mesh under each.
The game binds the outfit to its already loaded skeleton by bone name (character-skins.ts).
"""
import bpy, bmesh, json, math, os, sys
import numpy as np
from mathutils import Vector, Matrix
from PIL import Image, ImageDraw, ImageFilter, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import skinlib as S
import skintex as T
import premium as PM
import stylized as ST

argv = sys.argv[sys.argv.index("--") + 1:]
SKIN, OUT = argv[0], argv[1]
CHECKS = argv[argv.index("--checks") + 1] if "--checks" in argv else None
BLEND = argv[argv.index("--blend") + 1] if "--blend" in argv else None
HERE = S.HERE
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
CFG = json.load(open(os.path.join(HERE, "skins.json")))[SKIN]
GARMENTS = json.load(open(os.path.join(HERE, "garments.json")))
BASE = {"police": "police-swat.glb", "terrorist": "terrorist-fighter.glb"}
HAND = ("Hand", "Thumb", "Index", "Middle", "Ring", "Pinky", "finger", "fix wrist")
HEAD = ("Head", "Neck", "Eye", "Jaw", "HeadTop")
SPINE = {"Hips", "Spine", "Spine1", "Spine2", "Neck", "LeftShoulder", "RightShoulder"}


def src(*p):
    return os.path.join(HERE, "sources", *p)


def is_hand(name):
    return name is not None and any(k in name for k in HAND) and "ForeArm" not in name


def is_head(name):
    return name is not None and name.startswith(HEAD)


def components(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.verts.ensure_lookup_table()
    comp = [-1] * len(bm.verts)
    c = 0
    for v in bm.verts:
        if comp[v.index] >= 0:
            continue
        stack = [v]
        comp[v.index] = c
        while stack:
            x = stack.pop()
            for e in x.link_edges:
                y = e.other_vert(x)
                if comp[y.index] < 0:
                    comp[y.index] = c
                    stack.append(y)
        c += 1
    bm.free()
    return np.array(comp)


def delete_verts(o, mask):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in np.nonzero(mask)[0]], context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def keep_faces(o, keep):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep[f.index]], context="FACES")
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def duplicate(o, name):
    c = o.copy()
    c.data = o.data.copy()
    c.name = name
    for m in list(c.modifiers):
        c.modifiers.remove(m)
    bpy.context.scene.collection.objects.link(c)
    return c


def flip_faces(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    bm.to_mesh(o.data)
    bm.free()


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def restrict_weights(o, allowed):
    """Fold weights of bones outside `allowed` into their nearest allowed ancestor."""
    rig = o.modifiers["Armature"].object
    names = {g.index: g.name for g in o.vertex_groups}

    def up(n):
        b = rig.data.bones.get(n)
        while b and b.name not in allowed:
            b = b.parent
        return b.name if b else "Hips"

    for g in list(o.vertex_groups):
        if g.name in allowed:
            continue
        t = up(g.name)
        tg = o.vertex_groups.get(t) or o.vertex_groups.new(name=t)
        for v in o.data.vertices:
            for e in v.groups:
                if e.group == g.index and e.weight > 0:
                    tg.add([v.index], e.weight, "ADD")
        o.vertex_groups.remove(g)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def rigid_weights(o, rig, bones):
    """Blend to a few bones by height along the spine (the vest is stiff: it must not bend
    with the arms or fold at the belly)."""
    for g in list(o.vertex_groups):
        o.vertex_groups.remove(g)
    J = S.bone_heads(rig)
    P = S.verts(o)
    zs = np.array([J[b][2] for b in bones])
    groups = [o.vertex_groups.new(name=b) for b in bones]
    for i, p in enumerate(P):
        z = p[2]
        k = np.searchsorted(zs, z) - 1
        k = int(np.clip(k, 0, len(bones) - 2))
        t = float(np.clip((z - zs[k]) / (zs[k + 1] - zs[k]), 0, 1))
        groups[k].add([i], 1 - t, "REPLACE")
        groups[k + 1].add([i], t, "REPLACE")
    o.modifiers.new("Armature", "ARMATURE").object = rig


# -----------------------------------------------------------------------------------------


def build_role(role, atlas):
    base = S.import_gltf(os.path.join(REPO, "public", "fps", "models", BASE[role]))
    rig = next(o for o in base if o.type == "ARMATURE")
    meshes = [o for o in base if o.type == "MESH"]
    body = max(meshes, key=tris)
    others = [o for o in meshes if o is not body]
    # Police: helmet/goggles block (Object_6) and the head (Object_7) are their own meshes.
    head_mesh = next((o for o in others if o.name.endswith("Object_7")), None)
    J = S.bone_heads(rig)
    body_dom = S.dominant_bone(body)
    BP = S.verts(body)

    # ---- garments ----------------------------------------------------------------------
    g = GARMENTS["gorka"]
    land = S.mirrored(g["landmarks"])
    dst = {k: J[k] for k in land}
    gorka = S.bake_world(S.import_gltf(src("gorka", "scene.gltf")))
    top = next(o for o in gorka if g["parts"]["top"] in o.name)
    pants = next(o for o in gorka if g["parts"]["pants"] in o.name)
    if CFG.get("pants_faces"):  # (a budget: the Neon Maverick's head and hoodie take more)
        PM.decimate(pants, CFG["pants_faces"])
    comp = components(top)
    P = S.verts(top)
    # The Enforcer's shirt is sleeveless: everything past the sleeve seam (in the garment's own
    # space, before the warp) goes once it is fitted.
    sleeve = np.zeros(len(P), bool)
    if CFG.get("sleeveless"):
        sleeve = np.maximum(S.seam_side(P, g["sleeve_seam"], 1), S.seam_side(P, g["sleeve_seam"], -1)) > 0.5
    hood = np.zeros(len(P), bool)
    for c in np.unique(comp):
        if P[comp == c][:, 2].min() > g["hood_above"]:
            hood |= comp == c
    delete_verts(top, hood)
    sleeve = sleeve[~hood]
    S.set_verts(top, S.warp(S.verts(top), land, dst, S.TOP_SEGMENTS, seam=g["sleeve_seam"]))
    if sleeve.any():
        delete_verts(top, sleeve)
    S.set_verts(pants, S.warp(S.verts(pants), land, dst, S.LEG_SEGMENTS))
    lift_crotch(pants, BP, body_dom, J)
    if CFG.get("pants_top"):  # (the Gorka's bib: under a hoodie it showed through)
        delete_verts(pants, S.verts(pants)[:, 2] > J["Hips"][2] + CFG["pants_top"])
    top.name, pants.name = f"{role}-shirt", f"{role}-trousers"
    neon = None
    if CFG.get("neon"):  # Neon Maverick: the hoodie instead of the Gorka's top (stylized.py)
        bpy.data.objects.remove(top)
        top, rib = ST.hoodie(role, rig, CFG)
        # The cartoon head replaces the game's (fitted to it: the Police's own head mesh, the
        # Terrorist's head in its body), before the layering so the collar fits round its neck.
        head = ST.toon_head(role, rig, head_mesh if head_mesh is not None else body, CFG)
        neon = {"rib": rib, "head": head}

    # Body parts that stay (hands; the masked head on the Terrorist), as their own mesh.
    keep_dom = np.array([is_hand(n) or (head_mesh is None and is_head(n) and not CFG.get("neon"))
                         for n in body_dom])
    remnant = duplicate(body, f"{role}-kept")
    keep = [all(keep_dom[v] for v in p.vertices) for p in remnant.data.polygons]
    keep_faces(remnant, keep)
    kept_surface = [remnant] + ([neon["head"]] if neon else [head_mesh] if head_mesh else [])

    # ---- boots ---------------------------------------------------------------------------
    boots = fit_boots(role, rig, body, body_dom, BP)

    # ---- layering ------------------------------------------------------------------------
    tree, _ = S.bvh_of(kept_surface)
    Pt = S.verts(top)
    Pt, m1 = S.push_out(Pt, tree, 0.006, reach=0.05)
    tree_p, _ = S.bvh_of([pants])
    Pt, m2 = S.push_out(Pt, tree_p, 0.007, reach=0.06, mask=Pt[:, 2] < 1.2)
    S.set_verts(top, S.relax(top, Pt, iters=1, factor=0.3, mask=m1 | m2))
    m3 = tuck_into_boots(pants, boots)
    print(f"[{role}] layering moved: collar/cuffs {m1.sum()}, shirt over trousers {m2.sum()}, trousers over boots {m3.sum()}")

    # A knit neck under the collar, up to the jaw (owner, 2026-12-01: "Ensure there is no gap at
    # the head/neck section"): the base body's neck is not drawn under an outfit, and the
    # Terrorist's kept head ends at the jaw, so between the collar and the head the inside of the
    # character showed. The collar is then drawn in round it.
    neck = make_neck(role, rig, body, kept_surface, J) if CFG.get("neck_seal") else None
    tighten_collar(top, kept_surface + ([neck] if neck else []), J)
    for o in (top, pants):
        S.transfer_weights(o, body, rig, smooth=2)
    # Trouser legs never follow the arms (a hanging hand is close to the thigh in the source).
    restrict_weights(pants, {b.name for b in rig.data.bones if not any(
        k in b.name for k in ("Arm", "Hand", "Shoulder", "Neck", "Head", "finger", "fix"))})
    restrict_weights(top, {b.name for b in rig.data.bones if not any(
        k in b.name for k in ("UpLeg", "Leg", "Foot", "Toe", "Head", "Eye", "Jaw"))})

    # ---- vest ----------------------------------------------------------------------------
    # (Neon Maverick wears an open chest rig instead, built with its parts: neon_parts.)
    vest = fit_vest(role, rig, top) if neon is None else None
    # ---- headwear --------------------------------------------------------------------------
    headwear = []
    if CFG.get("balaclava") and head_mesh is not None:
        headwear.append(fit_balaclava(role, rig, head_mesh))
    if CFG.get("gaiter"):
        headwear.append(make_gaiter(role, rig, top, kept_surface, J))
    if CFG.get("shemagh"):
        headwear.append(make_shemagh(role, rig, top, kept_surface, J))
    if neck:  # last: it takes whatever the headwear cell is painted with
        headwear.append(neck)

    # ---- the premium skins' own parts (premium.py) ----------------------------------------
    premium, premium_vest = [], []
    if neon is not None:
        premium, premium_vest = neon_parts(role, rig, atlas, head_mesh, remnant, top, pants, body, neon)
    if CFG.get("azrael"):
        premium = azrael_parts(role, rig, atlas, headwear, head_mesh, remnant, top, vest)
    if CFG.get("enforcer"):
        premium, premium_vest = enforcer_parts(role, rig, atlas, headwear, remnant, top, vest, body)

    # ---- POLICE patches (faction mark, Police rig only) -------------------------------------
    patches = []
    if role == "police" and CFG.get("police_patch", True):
        patches.append(make_patches(role, rig, vest))

    parts = {
        "shirt": [top], "trousers": [pants], "boots": boots, "headwear": headwear,
        "kept": [remnant], "vest": ([vest] if vest is not None else []) + patches, "premium": premium,
        "premium_vest": premium_vest,
    }
    # (Neon Maverick's cartoon head replaces the Police's own: none of the base is kept.)
    return rig, base, parts, body, None if neon else head_mesh, others


def tuck_into_boots(pants, boots):
    """Trousers bloused into the boots (a flare over the shaft followed the shin, not the foot,
    and stood off the heel when the ankle bent): the hem is cut 3.5 cm inside the shaft and the
    rest under the shaft's top drawn 4 mm inside it."""
    top = min(float(S.verts(b)[:, 2].max()) for b in boots)
    P = S.verts(pants)
    delete_verts(pants, P[:, 2] < top - 0.035)
    tree, _ = S.bvh_of(boots)
    P = S.verts(pants)
    moved = np.zeros(len(P), bool)
    for i, p in enumerate(P):
        if p[2] > top + 0.004:
            continue
        loc, nor, _, d = tree.find_nearest(Vector(p), 0.1)
        if loc is None:
            continue
        loc, nor = np.array(loc), np.array(nor)
        off = (p - loc) @ nor
        if off > -0.004:
            P[i] = p - nor * (off + 0.004)
            moved[i] = True
    near = (P[:, 2] > top - 0.04) & (P[:, 2] < top + 0.05)
    S.set_verts(pants, S.relax(pants, P, iters=2, factor=0.3, mask=near & ~moved))
    return moved


def lift_crotch(pants, BP, body_dom, J):
    """The Gorka's crotch hangs low (a loose cut): between the legs it is drawn up to just under
    the body's own, or it stays down as a flap when the thighs come up (crouch, motorbike)."""
    mid = np.abs(BP[:, 0]) < 0.025
    hip_z = J["LeftUpLeg"][2]
    crotch = BP[mid & (BP[:, 2] < hip_z) & (BP[:, 2] > hip_z - 0.3)][:, 2]
    if not len(crotch):
        return
    cz = float(crotch.min()) - 0.012
    P = S.verts(pants)
    w = np.clip(1 - np.abs(P[:, 0]) / 0.085, 0, 1) ** 1.5
    below = (P[:, 2] < cz) & (P[:, 2] > cz - 0.25)
    rise = np.where(below, (cz - P[:, 2]) * w * np.clip((P[:, 2] - (cz - 0.25)) / 0.08, 0, 1), 0)
    P[:, 2] += rise
    moved = rise > 1e-4
    S.set_verts(pants, S.relax(pants, P, iters=2, factor=0.35, mask=moved))
    print(f"crotch lifted to {cz:.3f}: {int(moved.sum())} vertices")


def tighten_collar(top, kept, J):
    """Close the Gorka's wide neckline round this neck: the ring's vertices more than 1 cm off
    the neck are drawn in to 7 mm off it, fading out 7 cm down."""
    tree, _ = S.bvh_of(kept)
    P = S.verts(top)
    zc = J["Neck"][2] + 0.04
    moved = np.zeros(len(P), bool)
    for i, p in enumerate(P):
        f = np.clip((p[2] - (zc - 0.07)) / 0.05, 0, 1)
        if f <= 0:
            continue
        loc, nor, _, d = tree.find_nearest(Vector(p), 0.09)
        if loc is None:
            continue
        loc, nor = np.array(loc), np.array(nor)
        off = (p - loc) @ nor
        if off > 0.01:
            P[i] = p - nor * (off - 0.007) * f
            moved[i] = True
    S.set_verts(top, S.relax(top, P, iters=2, factor=0.3, mask=moved))
    print(f"collar drawn in: {int(moved.sum())} vertices")


# ---- boots -------------------------------------------------------------------------------


def fit_boots(role, rig, body, body_dom, BP):
    if CFG.get("boot_source") == "sneakers":  # Neon Maverick: the high tops (stylized.py)
        raw = ST.sneaker_source(CFG)
    else:
        raw = S.bake_world(S.import_gltf(src(CFG.get("boot_source", "boot"), "scene.gltf")))[0]
    P = S.verts(raw) * 0.01  # centimetres
    # Toes to -y: the shaft (top) is over the heel.
    shaft = P[P[:, 2] > np.percentile(P[:, 2], 75)]
    if shaft[:, 1].mean() < P[:, 1].mean():
        P[:, 1] *= -1
        P[:, 0] *= -1  # a rotation of 180°, not a mirror
    S.set_verts(raw, P)
    out = []
    for side, sx in (("Left", 1), ("Right", -1)):
        foot = np.array([n is not None and (n.startswith(side + "Foot") or n.startswith(side + "Toe")
                                            or n.startswith(side.lower())) and "Leg" not in n
                         for n in body_dom])
        F = BP[foot & (BP[:, 2] < 0.3)]
        lo, hi = F.min(0), F.max(0)
        b = duplicate(raw, f"{role}-boot-{side}")
        Q = S.verts(b)
        if sx < 0:
            Q[:, 0] *= -1
        qlo, qhi = Q.min(0), Q.max(0)
        # Length and width of the game's foot (+4 mm all round), shaft to CFG height.
        length = (hi[1] - lo[1]) + 0.012
        width = (hi[0] - lo[0]) + 0.012
        height = CFG["boot_height"]
        s = np.array([width / (qhi[0] - qlo[0]), length / (qhi[1] - qlo[1]), height / (qhi[2] - qlo[2])])
        c_src = np.array([(qlo[0] + qhi[0]) / 2, (qlo[1] + qhi[1]) / 2, qlo[2]])
        c_dst = np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]])
        Q = (Q - c_src) * s + c_dst
        S.set_verts(b, Q)
        if sx < 0:
            flip_faces(b)
            if CFG.get("boot_source") == "sneakers":
                ST.unmirror_tongue(b)
        S.transfer_weights(b, body, rig, smooth=1)
        restrict_weights(b, {f"{side}Leg", f"{side}Foot", f"{side}ToeBase"} & set(rig.data.bones.keys()) or {f"{side}Foot"})
        out.append(b)
    bpy.data.objects.remove(raw)
    return out


# ---- vest --------------------------------------------------------------------------------


def fit_vest(role, rig, top):
    v = S.bake_world(S.import_gltf(src("vest", "scene.gltf")))[0]
    P = S.verts(v)
    P = P @ np.array(Matrix.Rotation(math.radians(-90), 3, "Z")).T  # front to -y
    T_ = S.verts(top)
    J = S.bone_heads(rig)
    torso = T_[(np.abs(T_[:, 0]) < 0.17) & (T_[:, 2] > J["Spine"][2]) & (T_[:, 2] < J["Neck"][2] - 0.03)]
    lo, hi = torso.min(0), torso.max(0)
    # The chest's half width from the shirt's torso alone (inside the sleeve seams: in the
    # Terrorist's A pose the sleeves hang beside it).
    seam = GARMENTS["gorka"]["sleeve_seam"]
    zs = np.array([p[1] for p in seam]); xs = np.array([p[0] for p in seam])
    side = T_[(T_[:, 2] > J["Spine1"][2] - 0.05) & (T_[:, 2] < J["Spine2"][2])]
    half = float(np.percentile(np.abs(side[np.abs(side[:, 0]) < 0.3][:, 0]), 60))
    vc = CFG["vest_fit"]
    plo, phi = P.min(0), P.max(0)
    sx = (2 * half + vc["width_pad"]) / (phi[0] - plo[0])
    sy = (hi[1] - lo[1] + vc["depth_pad"]) / (phi[1] - plo[1])
    z0 = J["Spine"][2] + vc["bottom"]
    z1 = J["Neck"][2] + vc["top"]
    sz = (z1 - z0) / (phi[2] - plo[2])
    P = (P - [(plo[0] + phi[0]) / 2, (plo[1] + phi[1]) / 2, plo[2]]) * [sx, sy, sz]
    P += [0, (lo[1] + hi[1]) / 2 + vc["forward"], z0]
    S.set_verts(v, P)
    tree, _ = S.bvh_of([top])
    for _ in range(3):
        P, moved = S.push_out(S.verts(v), tree, 0.008, reach=0.12)
        S.set_verts(v, S.relax(v, P, iters=1, factor=0.25, mask=moved))
    P, moved = S.push_out(S.verts(v), tree, 0.006, reach=0.12)
    S.set_verts(v, P)
    print(f"[{role}] vest: half width {half:.3f}, still inside the shirt after fit: {int(moved.sum())}")
    v.name = f"{role}-vest"
    bones = [b for b in ("Hips", "Spine", "Spine1", "Spine2", "Neck") if b in rig.data.bones]
    rigid_weights(v, rig, bones)
    return v


# ---- headwear ----------------------------------------------------------------------------


def fit_balaclava(role, rig, head):
    """A knit balaclava made from the head itself: the head's skin offset 4 mm out along its
    normals (so it fits and deforms exactly as the head does), the eye opening cut out, the
    eyes/teeth blocks dropped. (The pack's mask is a face cover; projected onto this head it
    tore into patches, see README.md.)"""
    shell = duplicate(head, f"{role}-balaclava")
    comp = components(shell)
    big = np.bincount(comp).argmax()
    P0 = S.verts(shell)
    keep = comp == big
    J0 = S.bone_heads(rig)
    ez = J0["LeftEye"][2] if "LeftEye" in J0 else J0["Head"][2] + 0.09
    for c in np.unique(comp):  # every block but the eyes and teeth (small, inside the face)
        Q = P0[comp == c]
        inner = (len(Q) < 300 and np.abs(Q[:, 0]).max() < 0.045 and Q[:, 1].max() < -0.04
                 and Q[:, 2].min() > J0["Head"][2] - 0.02 and Q[:, 2].max() < ez + 0.03)
        if not inner:
            keep |= comp == c
    delete_verts(shell, ~keep)
    if CFG.get("balaclava_faces"):  # one surface (the head's halves meet at x = 0)
        PM.weld(shell, 1e-4)
    me = shell.data
    me.calc_normals_split() if hasattr(me, "calc_normals_split") else None
    P = S.verts(shell)
    N = np.array([shell.matrix_world.to_3x3() @ v.normal for v in me.vertices])
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9
    S.set_verts(shell, P + N * 0.004)
    J = S.bone_heads(rig)
    eye = (J["LeftEye"] + J["RightEye"]) / 2 if "LeftEye" in J else J["Head"] + [0, -0.08, 0.08]
    half = abs(J["LeftEye"][0] - J["RightEye"][0]) / 2 + 0.03 if "LeftEye" in J else 0.06
    # The eye opening: faces whose centre is in an ellipse over both eyes, on the face's front.
    # (Azrael: none, the skull mask's sockets show the black cloth.)
    Q = S.verts(shell)
    keepf = []
    for poly in me.polygons:
        c3 = Q[list(poly.vertices)].mean(0)
        e = (c3[0] / half) ** 2 + ((c3[2] - eye[2] - 0.004) / 0.022) ** 2
        keepf.append(not (e < 1 and c3[1] < eye[1] + 0.02) or not CFG.get("balaclava_eyes", True))
    keep_faces(shell, keepf)
    if CFG.get("balaclava_faces"):
        PM.decimate(shell, CFG["balaclava_faces"])
        me = shell.data
    Q = S.verts(shell)
    # Cylindrical UVs round the head (seam at the back), for the knit.
    c = (J["Head"] + J["HeadTop_End"]) / 2
    zlo, zhi = Q[:, 2].min(), Q[:, 2].max()
    uvl = me.uv_layers.active
    for poly in me.polygons:
        us = []
        for li in poly.loop_indices:
            p = Q[me.loops[li].vertex_index]
            u = math.atan2(p[0] - c[0], -(p[1] - c[1])) / (2 * math.pi) + 0.5
            us.append(u)
        # Faces across the seam: keep their corners on one side.
        if max(us) - min(us) > 0.5:
            us = [u + 1 if u < 0.5 else u for u in us]
        for li, u in zip(poly.loop_indices, us):
            p = Q[me.loops[li].vertex_index]
            uvl.data[li].uv = (min(u, 1.0), (p[2] - zlo) / (zhi - zlo))
    shell.modifiers.new("Armature", "ARMATURE").object = rig
    restrict_weights(shell, {"Head", "Neck"} | ({"Neck1"} & set(rig.data.bones.keys())))
    return shell


def make_neck(role, rig, body, kept, J):
    """A knit tube on the neck from 4.5 cm inside the collar up under the jaw: 4 mm off the
    base body's own neck (and the kept head) all round, weighted as the neck is."""
    neck, head = J["Neck"], J["Head"]
    tree, _ = S.bvh_of([body] + list(kept))
    z0, z1 = neck[2] - 0.045, head[2] + 0.034
    rings, seg = 8, 28
    bm = bmesh.new()
    grid = []
    for r in range(rings + 1):
        t = r / rings
        z = z0 + (z1 - z0) * t
        c = neck + (head - neck) * min(1.0, max(0.0, (z - neck[2]) / max(head[2] - neck[2], 1e-3)))
        row = []
        for s_ in range(seg):
            a = 2 * math.pi * s_ / seg
            d = Vector((math.sin(a), -math.cos(a), 0))
            o = Vector((c[0], c[1], z))
            hit = tree.ray_cast(o + d * 0.3 + Vector((2e-4, 0, 0)), -d, 0.3)
            rad = (0.3 - hit[3]) if hit[0] is not None else 0.06
            row.append(bm.verts.new(o + d * (min(rad, 0.11) + 0.004)))
        grid.append(row)
    for r in range(rings):
        for s_ in range(seg):
            bm.faces.new((grid[r][s_], grid[r][(s_ + 1) % seg], grid[r + 1][(s_ + 1) % seg], grid[r + 1][s_]))
    me = bpy.data.meshes.new(f"{role}-neck")
    bm.to_mesh(me)
    uvl = me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        r, s_ = divmod(poly.index, seg)
        for li, (u, v) in zip(poly.loop_indices, [(s_, r), (s_ + 1, r), (s_ + 1, r + 1), (s_, r + 1)]):
            uvl.data[li].uv = (u / seg * 0.999, 0.35 + 0.3 * v / rings)
    o = bpy.data.objects.new(f"{role}-neck", me)
    bpy.context.scene.collection.objects.link(o)
    PM.recalc_normals(o)
    if (PM.vertex_normals(o)[:, :2] * (S.verts(o)[:, :2] - neck[:2])).sum(1).mean() < 0:
        PM.recalc_normals(o, inside=True)
    S.transfer_weights(o, body, rig, smooth=1)
    restrict_weights(o, {"Neck", "Neck1", "Head", "Spine2"} & set(rig.data.bones.keys()))
    return o


def make_gaiter(role, rig, top, kept, J):
    """A knit neck gaiter, tight on the neck from under the collar up under the mask's edge
    (closes the gap the Gorka's neckline leaves at the nape)."""
    neck = J["Neck"]
    tree, _ = S.bvh_of(kept)
    bm = bmesh.new()
    rings, seg = 6, 28
    grid = []
    for r in range(rings + 1):
        z = neck[2] - 0.05 + 0.085 * r / rings
        row = []
        for s in range(seg):
            a = 2 * math.pi * s / seg
            d = Vector((math.sin(a), -math.cos(a), 0))
            o = Vector((neck[0], neck[1] + 0.01, z))
            hit = tree.ray_cast(o + d * 0.25, -d, 0.25)
            rad = (0.25 - hit[3]) if hit[0] is not None else 0.06
            row.append(bm.verts.new(o + d * (rad + 0.004)))
        grid.append(row)
    for r in range(rings):
        for s in range(seg):
            bm.faces.new((grid[r][s], grid[r][(s + 1) % seg], grid[r + 1][(s + 1) % seg], grid[r + 1][s]))
    me = bpy.data.meshes.new(f"{role}-gaiter")
    bm.to_mesh(me)
    uvl = me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        r, s = divmod(poly.index, seg)
        for li, (u, v) in zip(poly.loop_indices, [(s, r), (s + 1, r), (s + 1, r + 1), (s, r + 1)]):
            uvl.data[li].uv = (u / seg * 0.999, 0.02 + 0.3 * v / rings)
    o = bpy.data.objects.new(f"{role}-gaiter", me)
    bpy.context.scene.collection.objects.link(o)
    S.transfer_weights(o, kept[-1], rig, smooth=1)
    restrict_weights(o, {"Neck", "Head", "Spine2"} & set(rig.data.bones.keys()))
    return o


def make_shemagh(role, rig, top, kept, J):
    """A scarf wrapped round the neck over the collar, its tail hanging at the chest: sized from
    the neck alone (the shoulders are not in its way), then kept just outside the collar."""
    neck = J["Neck"]
    tree, _ = S.bvh_of(kept)
    bm = bmesh.new()
    rings, seg = 26, 28
    grid = []
    for r in range(rings + 1):
        t = r / rings
        z = neck[2] - 0.035 + 0.07 * t
        row = []
        for s in range(seg):
            a = 2 * math.pi * s / seg
            d = Vector((math.sin(a), -math.cos(a), 0))
            # Nearest neck/collar surface out along this direction at this height.
            o = Vector((neck[0], neck[1] + 0.01, z))
            hit = tree.ray_cast(o + d * 0.3, -d, 0.3)
            rad = min((0.3 - hit[3]) if hit[0] is not None else 0.065, 0.085)
            fold = 0.005 * math.sin(6 * a + 9 * t) + 0.014 * math.sin(math.pi * t)
            p = o + d * (rad + 0.012 + fold)
            row.append(bm.verts.new(p))
        grid.append(row)
    uv_rows = []
    for r in range(rings):
        for s in range(seg):
            a, b = grid[r][s], grid[r][(s + 1) % seg]
            c, d = grid[r + 1][(s + 1) % seg], grid[r + 1][s]
            f = bm.faces.new((a, b, c, d))
            uv_rows.append((f, r, s))
    me = bpy.data.meshes.new(f"{role}-shemagh")
    bm.to_mesh(me)
    uvl = me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        _, r, s = uv_rows[poly.index]
        corners = [(s, r), (s + 1, r), (s + 1, r + 1), (s, r + 1)]
        for li, (u, v) in zip(poly.loop_indices, corners):
            uvl.data[li].uv = (u / seg, v / rings)
    o = bpy.data.objects.new(f"{role}-shemagh", me)
    bpy.context.scene.collection.objects.link(o)
    ttop, _ = S.bvh_of([top])
    P, moved = S.push_out(S.verts(o), ttop, 0.006, reach=0.05)
    S.set_verts(o, P)
    # Tail: a hanging flap at the front of the chest, folded down from the knot.
    tail = tail_flap(role, top, J)
    bpy.context.view_layer.objects.active = o
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    o.select_set(True)
    tail.select_set(True)
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = f"{role}-shemagh"
    S.transfer_weights(o, top, rig, smooth=1)
    restrict_weights(o, {"Neck", "Spine2", "Spine1", "Head"} & set(rig.data.bones.keys()))
    return o


def tail_flap(role, top, J):
    neck = J["Neck"]
    tree, _ = S.bvh_of([top])
    bm = bmesh.new()
    cols, rows = 6, 8
    grid = []
    for r in range(rows + 1):
        t = r / rows
        z = neck[2] - 0.04 - 0.2 * t
        w = 0.07 * (1 - 0.85 * t)
        row = []
        for c in range(cols + 1):
            x = neck[0] + 0.04 + (c / cols - 0.5) * 2 * w + 0.03 * t
            o = Vector((x, -0.5, z))
            hit = tree.ray_cast(o, Vector((0, 1, 0)), 1.0)
            y = hit[0].y - 0.012 if hit[0] is not None else neck[1] - 0.12
            row.append(bm.verts.new((x, y - 0.004 * math.sin(math.pi * c / cols), z)))
        grid.append(row)
    for r in range(rows):
        for c in range(cols):
            bm.faces.new((grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]))
    me = bpy.data.meshes.new(f"{role}-tail")
    bm.to_mesh(me)
    uvl = me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        r, c = divmod(poly.index, cols)
        for li, (u, v) in zip(poly.loop_indices, [(c, r), (c + 1, r), (c + 1, r + 1), (c, r + 1)]):
            uvl.data[li].uv = (u / cols, 1 - v / rows)
    o = bpy.data.objects.new(f"{role}-tail", me)
    bpy.context.scene.collection.objects.link(o)
    return o


def make_patches(role, rig, vest):
    """POLICE: a patch on the vest's chest and one across its back (the Police variant only)."""
    tree, _ = S.bvh_of([vest])
    J = S.bone_heads(rig)
    bm = bmesh.new()
    faces = []
    global PATCHES
    PATCHES = ((-0.6, 1, 0.15, 0.033, J["Spine2"][2] + 0.035), (0.6, -1, 0.24, 0.053, J["Spine2"][2]))
    for k, (y0, dy, w, h, z) in enumerate(PATCHES):
        cols, rows = 14, 4
        grid = []
        for r in range(rows + 1):
            zz = z - h / 2 + h * r / rows
            row = []
            for c in range(cols + 1):
                x = (c / cols - 0.5) * w
                hit = tree.ray_cast(Vector((x, y0, zz)), Vector((0, dy, 0)), 1.0)
                y = hit[0].y - dy * 0.005 if hit[0] is not None else 0
                row.append([x, y, zz])
            grid.append(row)
        # The patch is stiff: each column's depth is the frontmost of its rows (no dips).
        for c in range(cols + 1):
            ys = [grid[r][c][1] for r in range(rows + 1)]
            yy = min(ys) if dy > 0 else max(ys)
            for r in range(rows + 1):
                grid[r][c][1] = yy
        vs = [[bm.verts.new(p) for p in row] for row in grid]
        for r in range(rows):
            for c in range(cols):
                f = bm.faces.new((vs[r][c], vs[r][c + 1], vs[r + 1][c + 1], vs[r + 1][c]) if dy > 0
                                 else (vs[r][c + 1], vs[r][c], vs[r + 1][c], vs[r + 1][c + 1]))
                faces.append((f, k, c, cols))
    me = bpy.data.meshes.new(f"{role}-patches")
    bm.to_mesh(me)
    uvl = me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        _, k, c, cols = faces[poly.index]
        w, h, z = PATCHES[k][2:5]
        for li in poly.loop_indices:
            p = me.vertices[me.loops[li].vertex_index].co
            # Read left to right by whoever faces it: the back's x runs the other way.
            u = p.x / w + 0.5 if k == 0 else 0.5 - p.x / w
            uvl.data[li].uv = (min(max(u, 0), 1), min(max((p.z - (z - h / 2)) / h, 0), 1))
    o = bpy.data.objects.new(f"{role}-patches", me)
    bpy.context.scene.collection.objects.link(o)
    rigid_weights(o, rig, [b for b in ("Spine1", "Spine2", "Neck") if b in rig.data.bones])
    return o


# ---- Azrael ------------------------------------------------------------------------------


def premium_part(atlas, o, cell, shader, size=512, back=None):
    """Bake `o`'s look into its atlas cell once per skin (both rigs share the part's UV layout),
    then give cloth its back side."""
    if cell not in atlas.baked:
        atlas.baked[cell] = PM.bake(o, shader, size)
    if back:
        PM.with_back(o, back)
    return (o, cell)


def azrael_parts(role, rig, atlas, headwear, head_mesh, remnant, top, vest):
    """Skull mask, hood and cowl, torn cloak (premium.py) over the black balaclava (Police) or
    the Terrorist's own masked head."""
    bala = [o for o in headwear if "balaclava" in o.name]
    surfaces = bala[:1] if bala else [remnant]
    mask, mask_maps = PM.skull_mask(role, rig, surfaces, CFG)
    atlas.baked.setdefault("mask", mask_maps)
    if bala:  # the balaclava's nose goes back behind the mask's nasal opening
        flatten_nose(bala[0], rig, surfaces)
    hood = PM.hood(role, rig, surfaces + [mask], [top, vest], CFG)
    J = S.bone_heads(rig)
    zn = J["Neck"][2]
    def head_w(p):
        return {"Head": 1.0} if p[2] > zn + 0.03 else {"Head": 0.6, "Neck": 0.4}
    PM.blend_weights(hood, rig, top, head_w, lambda p: float(np.clip((zn + 0.04 - p[2]) / 0.08, 0, 1)))
    # The cowl rides the shoulders, not the arms: raised arms (a canopy's toggles, a ladder)
    # lifted it over the head.
    restrict_weights(hood, {"Head", "Neck", "Neck1", "Spine2", "Spine1", "LeftShoulder", "RightShoulder"}
                     & set(rig.data.bones.keys()))
    out = [(mask, "mask"), premium_part(atlas, hood, "hood", lambda nt: PM.cloth_shader(nt, CFG, "hood"),
                                        back=CFG.get("cloth_thick", 0.004))]
    cl = PM.cloak(role, rig, [top, vest], CFG)
    chains = PM.add_cloak_bones(rig, CFG)
    PM.cloak_weights(cl, rig, CFG, chains)
    out.append(premium_part(atlas, cl, "cloak", lambda nt: PM.cloth_shader(nt, CFG, "cloak"),
                            back=CFG.get("cloth_thick", 0.004)))
    print(f"[{role}] azrael: mask {len(mask.data.polygons)}, hood {len(hood.data.polygons)}, cloak {len(cl.data.polygons)} faces")
    return out


def enforcer_parts(role, rig, atlas, headwear, remnant, top, vest, body):
    """Bare muscular arms with original tattoos, a gunmetal face guard on a strap, industrial
    shoulder plates (premium.py), over a sleeveless shirt and the heavy plate carrier."""
    import tempfile
    arms = PM.muscular_arms(role, rig, body, CFG)
    # The shirt's shoulders ride over the deltoids.
    tree, _ = S.bvh_of(arms)
    Pt, moved = S.push_out(S.verts(top), tree, 0.004, reach=0.04)
    S.set_verts(top, S.relax(top, Pt, iters=1, factor=0.3, mask=moved))
    # One object for both arms (one bake into the cell's two halves).
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    for a in arms:
        a.select_set(True)
    bpy.context.view_layer.objects.active = arms[0]
    bpy.ops.object.join()
    arm_obj = bpy.context.view_layer.objects.active
    arm_obj.name = f"{role}-arms"
    for m in list(arm_obj.modifiers):
        arm_obj.modifiers.remove(m)
    arm_obj.modifiers.new("Armature", "ARMATURE").object = rig
    if "arms" not in atlas.baked:
        path = os.path.join(tempfile.gettempdir(), f"tattoo-{SKIN}.png")
        PM.tattoo_image(1024).save(path)
        img = bpy.data.images.load(path)
        img.colorspace_settings.name = "Non-Color"
    out = [premium_part(atlas, arm_obj, "arms", lambda nt: PM.skin_shader(nt, CFG, img), size=1024)
           if "arms" not in atlas.baked else (arm_obj, "arms")]
    bala = [o for o in headwear if "balaclava" in o.name]
    surfaces = bala[:1] if bala else [remnant]
    guard = PM.face_guard(role, rig, surfaces, CFG)
    if "mask" not in atlas.baked:
        atlas.baked["mask"] = PM.bake(guard, lambda nt: PM.metal_shader(nt, CFG, "guard"), 512,
                                      kinds=("color", "normal", "rough", "metal"))
    PM.jaw_rim(guard, PM.head_frame(rig, surfaces)["eye"], CFG)
    PM.solidify(guard, CFG.get("guard_thick", 0.006), offset=-1.0)
    PM.weight_to(guard, rig, lambda p: {"Head": 1.0})
    out.append((guard, "mask"))
    strap = PM.head_strap(role, rig, surfaces + [guard], CFG)
    PM.solidify(strap, 0.003, offset=1.0)
    PM.weight_to(strap, rig, lambda p: {"Head": 1.0})
    out.append((strap, "headwear"))
    plates = PM.shoulder_plates(role, rig, arms_split(arm_obj, rig), CFG)
    vest_parts = []
    for i, pl in enumerate(plates):
        if "plates" not in atlas.baked:
            atlas.baked["plates"] = PM.bake(pl, lambda nt: PM.metal_shader(nt, CFG, "plates"), 512,
                                            kinds=("color", "normal", "rough", "metal"))
        PM.solidify(pl, CFG.get("plate_thick", 0.005), offset=-1.0)
        side = "Left" if i == 0 else "Right"
        S.transfer_weights(pl, arm_obj, rig, smooth=1)
        restrict_weights(pl, {f"{side}Shoulder", f"{side}Arm", "Spine2"} & set(rig.data.bones.keys()))
        vest_parts.append((pl, "plates"))
    print(f"[{role}] enforcer: arms {len(arm_obj.data.polygons)}, guard {len(guard.data.polygons)}, plates {sum(len(p.data.polygons) for p in plates)} faces")
    return out, vest_parts


# ---- Neon Maverick ------------------------------------------------------------------------


def neon_parts(role, rig, atlas, head_mesh, remnant, top, pants, body, neon):
    """Neon Maverick (stylized.py): the cartoon head (fitted in build_role), sunglasses and the
    gaming headset; the hoodie's look baked (and its ribbing's); bare forearms below the rolled
    sleeves; fingerless gloves over the game's own hands; belt, thigh holster, knee pads,
    drawstrings; the PvP marks (chest, the vest's back, the knee pads) and shoulder chevrons."""
    J = S.bone_heads(rig)
    bones = set(rig.data.bones.keys())
    pal = CFG["palette"]
    baked = atlas.baked
    out, out_vest = [], []

    def gear(o, band):
        ST.uv_into(o, ST.sub(ST.GEAR_BANDS[band], (0.02, 0.15, 0.98, 0.85)))
        return (o, "gear")

    def decal(o, k):
        ST.uv_into(o, ST.sub(ST.DECALS[k], (0.004, 0.004, 0.996, 0.996)))
        return (o, "decals")

    def follow(o, src, allowed, smooth=1):
        S.transfer_weights(o, src, rig, smooth=smooth)
        restrict_weights(o, set(allowed) & bones)

    if "gear" not in baked:
        baked["gear"] = ST.gear_maps(CFG)
        baked["decals"] = {"color": ST.decals_texture(CFG), "rough": np.full((8, 8, 3), 0.72, np.float32)}
        baked["headset"] = {"color": ST.headset_texture(CFG), "rough": np.full((8, 8, 3), 0.45, np.float32)}

    # ---- head, sunglasses, headset ----------------------------------------------------------
    head = neon["head"]
    if "head" not in baked:
        baked["head"] = {"color": ST.head_texture(head), "rough": np.full((8, 8, 3), 0.62, np.float32)}
    out.append((head, "head"))
    out.append(gear(ST.sunglasses(role, rig, head, CFG), "lens"))
    out.append((ST.headset(role, rig, head, CFG), "headset"))

    # ---- bare forearms under the rolled sleeves -------------------------------------------------
    arms = PM.muscular_arms(role, rig, body, CFG)
    for a, side in zip(arms, ("Left", "Right")):
        b_, c_ = J[f"{side}ForeArm"], J[f"{side}Hand"]
        u = (c_ - b_) / np.linalg.norm(c_ - b_)
        # Only below the sleeve: from 2.5 cm inside the rolled cuff (a bodybuilder's elbow is
        # wider than the sleeve and showed through it).
        cut = b_ + (c_ - b_) * CFG.get("roll_at", 0.32)
        PM.delete_verts(a, (S.verts(a) - cut) @ u < -CFG.get("arm_in_cuff", 0.025))
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    for a in arms:
        a.select_set(True)
    bpy.context.view_layer.objects.active = arms[0]
    bpy.ops.object.join()
    arm_obj = bpy.context.view_layer.objects.active
    arm_obj.name = f"{role}-arms"
    for m in list(arm_obj.modifiers):
        arm_obj.modifiers.remove(m)
    arm_obj.modifiers.new("Armature", "ARMATURE").object = rig
    PM.uv_fill(arm_obj, 0.004)
    # The sleeves and their rolled cuffs ride over the forearms.
    tree, _ = S.bvh_of([arm_obj])
    Pt, moved = S.push_out(S.verts(top), tree, 0.005, reach=0.04)
    S.set_verts(top, S.relax(top, Pt, iters=1, factor=0.3, mask=moved))
    if "arms" not in baked:
        img = bpy.data.images.new("no-ink", 4, 4)  # black: no tattoos on this one
        img.colorspace_settings.name = "Non-Color"
        baked["arms"] = PM.bake(arm_obj, lambda nt: PM.skin_shader(nt, CFG, img), 512)
    out.append((arm_obj, "arms"))

    # ---- the hoodie's look, its ribbing -------------------------------------------------------
    rib = neon["rib"]
    P = S.verts(rib)
    tree_p, _ = S.bvh_of([pants])
    P, _m = S.push_out(P, tree_p, 0.009, reach=0.06, mask=P[:, 2] < J["Spine1"][2])
    S.set_verts(rib, P)
    top_bones = {b for b in bones if not any(k in b for k in ("UpLeg", "Leg", "Foot", "Toe", "Head", "Eye", "Jaw"))}
    follow(rib, body, top_bones, smooth=2)
    if "shirt" not in baked:
        baked["shirt"] = PM.bake(top, lambda nt: ST.fabric_shader(nt, CFG, pal["purple"], pal["purple_dark"]), 1024)
        baked["rib"] = PM.bake(rib, lambda nt: ST.fabric_shader(nt, CFG, pal["purple_dark"], pal["black"], rib=True), 512)
    out.append((rib, "rib"))

    # ---- fingerless gloves, wrist straps ------------------------------------------------------
    for g in ST.glove_shells(role, rig, remnant, CFG):
        out.append(gear(g, "black"))
    # A band over the wrist, where the forearm (cut short of the hand) meets the glove: sized
    # from the forearm just above it.
    tree_a, _ = S.bvh_of([arm_obj])
    for side in ("Left", "Right"):
        b_, c_ = J[f"{side}ForeArm"], J[f"{side}Hand"]
        u = (c_ - b_) / np.linalg.norm(c_ - b_)
        cc = c_ - u * CFG.get("strap_back", 0.022)
        radii = ST.radii_round(tree_a, c_ - u * 0.034, u, 0.004, reach=0.1)
        r = ST.ring(f"{role}-wrist-{side}", cc, u, radii, 0.028, 0.003)
        follow(r, body, {f"{side}ForeArm", f"{side}Hand"})
        out.append(gear(r, "purple"))

    # ---- belt, thigh holster, knee pads, drawstrings ------------------------------------------
    belt, buckle, *rest = ST.belt_and_holster(role, rig, pants, CFG)
    follow(belt, pants, {"Hips", "Spine", "LeftUpLeg", "RightUpLeg"})
    out.append(gear(belt, "black"))
    PM.planar_uv(buckle)
    PM.weight_to(buckle, rig, lambda p: {"Hips": 1.0})
    out.append(gear(buckle, "metal"))
    for o in rest:  # the holster's straps and pouch, on the right thigh
        if not o.data.uv_layers or "holster" in o.name:
            PM.planar_uv(o)
        PM.weight_to(o, rig, lambda p: {"RightUpLeg": 1.0})
        out.append(gear(o, "black"))
    for pad, side in zip(ST.knee_pads(role, rig, pants, CFG), ("Left", "Right")):
        follow(pad, pants, {f"{side}UpLeg", f"{side}Leg"})
        out.append(decal(pad, "knee"))
    for cord in ST.drawstrings(role, rig, top, CFG):
        follow(cord, top, {"Spine1", "Spine2", "Neck"})
        out.append(gear(cord, "white"))

    # ---- the marks: the hoodie's chest, its shoulders' chevrons, the vest's back ---------------
    w, h = ST.PATCH["chest"]
    chest = ST.emblem_patch(role, "chest-mark", [top], np.array([0.0, J["Spine2"][1], J["Neck"][2] - CFG.get("chest_mark_below", 0.21)]),
                            (0, -1, 0), w, h)
    follow(chest, top, {"Spine1", "Spine2"})
    out.append(decal(chest, "chest"))
    w, h = ST.PATCH["chevron"]
    for side in ("Left", "Right"):
        a_, b_ = J[f"{side}Arm"], J[f"{side}ForeArm"]
        d = (b_ - a_) / np.linalg.norm(b_ - a_)
        n = np.array([-d[2], 0.0, d[0]]) if side == "Left" else np.array([d[2], 0.0, -d[0]])
        ch = ST.emblem_patch(role, f"chevron-{side}", [top], a_ + (b_ - a_) * 0.38, n, w, h, up=-d, cols=6, rows=5)
        follow(ch, top, {f"{side}Arm", f"{side}Shoulder"})
        out.append(decal(ch, "chevron"))
    # ---- the open chest rig (no plate carrier: owner, "no packback on him") ------------------
    chest_rig, hardware = ST.chest_rig(role, rig, top, CFG)
    torso = {"Hips", "Spine", "Spine1", "Spine2", "Neck", "LeftShoulder", "RightShoulder"}
    follow(chest_rig, top, torso)
    follow(hardware, top, torso)
    ST.smart_uv(chest_rig, 0.008)
    cell = f"vest-{role}"  # each rig's own (its own shape baked)
    baked[cell] = PM.bake(chest_rig, lambda nt: ST.fabric_shader(nt, CFG, pal["webbing"], pal["black"], knit=300.0), 512)
    out_vest.append((chest_rig, cell))
    out_vest.append(gear(hardware, "metal"))
    # The mark on the hoodie's back, between the straps.
    w, h = ST.PATCH["back"]
    back = ST.emblem_patch(role, "back-mark", [top], np.array([0.0, J["Spine2"][1], J["Neck"][2] - CFG.get("back_mark_below", 0.23)]),
                           (0, 1, 0), w, h)
    follow(back, top, {"Spine1", "Spine2"})
    out.append(decal(back, "back"))
    print(f"[{role}] neon: head {len(head.data.polygons)}, arms {len(arm_obj.data.polygons)}, "
          f"parts {sum(len(o.data.polygons) for o, _ in out)} faces")
    return out, out_vest


def arms_split(arm_obj, rig):
    """The joined arms as two temporary meshes (left: x > 0) for fitting the plates."""
    out = []
    P = S.verts(arm_obj)
    for sgn in (1, -1):
        c = duplicate(arm_obj, f"tmp-arm-{sgn}")
        delete_verts(c, P[:, 0] * sgn < 0)
        out.append(c)
    return out


def flatten_nose(under, rig, surfaces):
    H = PM.head_frame(rig, surfaces)
    E = H["eye"]
    P = S.verts(under)
    zone = (np.abs(P[:, 0]) < 0.03) & (P[:, 2] < E[2] - 0.005) & (P[:, 2] > E[2] - 0.085)
    limit = H["front"] + 0.002
    moved = zone & (P[:, 1] < limit)
    P[moved, 1] = limit
    S.set_verts(under, S.relax(under, P, iters=2, factor=0.4, mask=moved))


# -----------------------------------------------------------------------------------------


def main():
    S.reset()
    atlas = T.Atlas(SKIN, CFG)
    built = {}
    for role in ("police", "terrorist"):
        rig, base, parts, body, head_mesh, others = build_role(role, atlas)
        built[role] = (rig, base, parts, body, head_mesh, others)
        if os.environ.get("SKIN_PARTS_BLEND"):
            bpy.ops.wm.save_as_mainfile(filepath=os.environ["SKIN_PARTS_BLEND"])
            print("PARTS saved")
            return
    # Textures: every part's UVs moved into its atlas cell, its pixels painted there.
    for role, (rig, base, parts, body, head_mesh, others) in built.items():
        T.place_parts(atlas, role, parts, body)
    mat = atlas.material()
    report = {}
    for role, (rig, base, parts, body, head_mesh, others) in built.items():
        outfit = T.merge_parts(role, rig, parts, mat)
        report[role] = T.describe(outfit, rig, body, head_mesh)
        # Only the rig and the outfit go out; the base meshes stay in the base GLB.
        for o in [body] + others:
            o.hide_render = False
        built[role] = (rig, base, outfit, body, head_mesh, others)
    if CHECKS:
        T.checks(CHECKS, SKIN, built)
    for role, (rig, base, outfit, body, head_mesh, others) in built.items():
        for o in [body] + others:
            bpy.data.objects.remove(o)
        rig.name = f"{role}-rig"
    if BLEND:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(BLEND))
    T.export(OUT, report, SKIN, CFG)
    if CFG.get("enforcer") or CFG.get("neon"):  # the first-person bare forearm (character-skins.ts bareForearms)
        fp = os.path.join(os.path.dirname(os.path.abspath(OUT)), f"{SKIN}-forearm.webp")
        (ST if CFG.get("neon") else PM).forearm_texture(CFG).save(fp, quality=86)
        print("FOREARM", fp)


main()
