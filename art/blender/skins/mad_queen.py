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


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = argv[0] if argv and not argv[0].startswith("--") else os.path.join(S.HERE, "build", "mad_queen.glb")
    S.reset()
    objs, Lc, J, extras = design()
    for k, o in objs.items():
        log(f"  {k:18s} {G.tris(o):6d}")
    log("total", sum(G.tris(o) for o in objs.values()))
    if "--shape" in argv:
        bpy.data.objects.remove(extras["full"])
        shape_render(objs, argv[argv.index("--shape") + 1], boots_in_bind(Lc))
        if "--blend" in argv:
            bpy.ops.wm.save_as_mainfile(filepath=argv[argv.index("--blend") + 1])
        return


if __name__ == "__main__":
    main()
