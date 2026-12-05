"""
Blackwater Raider (mythic, Blackwater Corsairs): a modern maritime raider on the game's own Police
and Terrorist skeletons (owner's brief and concept image, 2026-12-05; the sources and their
licences: blackwater_raider.assets.md and blackwater_raider.licenses.json).

  python blackwater.py -- <out.glb> [--fast] [--blend <file>] [--look <dir>]

1. The body (blackwater_body): Jungle Jim's CC4 fighter (`sources/fighter`, CC BY) drawn onto the
   muscular anatomy (`sources/anatomy`) as The Champion's, but athletic, not a heavyweight; read
   in his bind pose with his own weights.
2. The look, designed round him in that space (blackwater_design): the wrapped head (the shemag
   over the crown and face, two rolled turns round the neck, a drape over the shoulders, the
   knot's two tails down the back), amber goggles, the charcoal tank, the chest rig with its
   leather pouches and brass canisters, the gold chains and compass pendant, the leather belt
   with the anchor buckle, the burgundy sash, the cargo trousers, the watch and wristbands, the
   boots. Every part takes his weights and is fitted to each rig by the same bone maps as Sakura
   Rogue (sakura_body), so cloth and skin move together; hitboxes, animation, IK and the camera
   stay the base characters'.
3. Textures (blackwater_tex): one atlas; the textile art, the tattoos (blackwater_ink), the
   fingerless gloves, the cloth, leather and metal.
4. Export: both rigs in one GLB; levels of detail added by skin_lods.mjs.
"""
import bpy, math, os, sys, time
import numpy as np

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

REPO = os.path.abspath(os.path.join(S.HERE, "..", "..", ".."))
BASE = {"police": "police-swat.glb", "terrorist": "terrorist-fighter.glb"}
FIGHTER = os.path.join(S.HERE, "sources", "fighter", "scene.gltf")
BUDGET = {"skin": 8600, "trousers": 3400, "wrap-head": 2510, "roll": 1500, "lens": 500, "frame": 700}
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
    upper, lower = BD.neck_rolls(skin, J)
    BD.sink_under(skin, [wrap, upper], zmin=1.58)
    lens, frame = BD.goggles(skin, wrap, J)
    G.decimate_to(lens, BUDGET["lens"])
    G.decimate_to(frame, BUDGET["frame"])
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
        G.rigid(o, {"CC_Base_Head": 1.0})
    for o in [top, pants] + pockets:
        G.weights_from(o, full, smooth_iters=2)
    for o in rig:
        n = o.name
        if "hstrap" in n:
            G.weights_from(o, full, smooth_iters=2)
        elif n in ("src-rig", "src-rigband"):
            G.weights_from(o, full, smooth_iters=2, only=spine)
        else:
            rigid_at(o, full, spine if "adjuster" not in n else torso_no_arms, {"CC_Base_Spine02": 1.0})
    for o in neck:
        if "chain" in o.name:
            G.weights_from(o, full, smooth_iters=3, only=torso_no_arms)
        else:
            G.rigid(o, {"CC_Base_Spine02": 1.0})
    G.weights_from(sash[0], full, smooth_iters=2, only=hipish)
    for o in sash[1:]:
        G.weights_from(o, full, smooth_iters=4, only=hipish)  # tails get cosmetic bones at fit time
    G.weights_from(tail, full, smooth_iters=3, only=torso_no_arms)
    for o in wrists:
        n = o.name
        side = "L" if n.endswith("-L") or n in ("src-watchband", "src-watchface") else "R"
        if "knuckles" in n:
            G.rigid(o, {f"CC_Base_{side}_Hand": 1.0})
        else:
            G.weights_from(o, full, smooth_iters=2, only=lambda b, s=side: D.has(b, (f"{s}_Forearm", f"{s}_Hand")))
    G.weights_from(belt[0], full, smooth_iters=2, only=hipish)
    for o in belt[1:]:
        rigid_at(o, full, hipish, {"CC_Base_Pelvis": 1.0})
    log("weights")

    skin = MJ.budget_skin(skin, top_field, Lc, None, BUDGET["skin"]) if False else budget_skin(skin, top_field, Lc, BUDGET["skin"])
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
    return objs, boot, Lc, J, {"top_field": top_field}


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
    vin |= torso & (tv > 0.014) & ~armdom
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


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = argv[0] if argv and not argv[0].startswith("--") else os.path.join(S.HERE, "build", "blackwater_raider.glb")
    S.reset()
    objs, boot, Lc, J, extra = design()
    if "--look" in argv:
        look(objs, boot, argv[argv.index("--look") + 1])
        if "--design-only" in argv:
            if "--blend" in argv:
                bpy.ops.wm.save_as_mainfile(filepath=argv[argv.index("--blend") + 1])
            return


if __name__ == "__main__":
    main()
