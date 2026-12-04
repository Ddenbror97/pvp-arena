"""
Inspect an exported skin GLB the way the game uses it: the base character's skeleton and kept
meshes (the Police head) with the skin's outfit, posed, rendered from any side.

  python check_skin.py -- <skin.glb> <police|terrorist> <out prefix> [--poses rest,aim,...]
         [--views front:0,back:180,...] [--centre x,y,z] [--scale 2.1] [--size 480] [--base]
         [--lod N]   (a level of detail, skin_lods.mjs, instead of the full outfit)

--base renders the unchanged base character instead (for before/after sheets); --no-base draws
none of the base meshes (skins that replace the whole character).
"""
import bpy, json, math, os, sys
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import skinlib as S
import skintex as T

argv = sys.argv[sys.argv.index("--") + 1:]
GLB, ROLE, OUT = argv[0], argv[1], argv[2]


def opt(name, default):
    return argv[argv.index(name) + 1] if name in argv else default


POSES = opt("--poses", "rest").split(",")
VIEWS = [(v.split(":")[0], float(v.split(":")[1])) for v in opt("--views", "front:0,back:180,left:90,diag:35").split(",")]
CENTRE = tuple(float(x) for x in opt("--centre", "0,0,0.9").split(","))
SCALE = float(opt("--scale", "2.1"))
SIZE = int(opt("--size", "480"))
ELEV = float(opt("--elev", "0"))
ENGINE = opt("--engine", "CYCLES")
LOD = int(opt("--lod", "0"))  # level of detail (skin_lods.mjs)
BASE = {"police": "police-swat.glb", "terrorist": "terrorist-fighter.glb"}
REPO = os.path.abspath(os.path.join(S.HERE, "..", "..", ".."))

S.reset()
base = S.import_gltf(os.path.join(REPO, "public", "fps", "models", BASE[ROLE]))
rig = next(o for o in base if o.type == "ARMATURE")
if "--base" not in argv:
    skin = S.import_gltf(GLB)
    for o in skin:
        if S.outfit_level(o, ROLE, LOD):
            # Bind to the base skeleton (as the game does), not the skin file's own copy.
            S.fold_robe(o)
            for m in o.modifiers:
                if m.type == "ARMATURE":
                    m.object = rig
            mw = o.matrix_world.copy()
            o.parent = rig
            o.matrix_world = mw
    for o in list(skin):
        if o.type == "ARMATURE" or (o.type == "MESH" and not S.outfit_level(o, ROLE, LOD)):
            bpy.data.objects.remove(o)
    # The skin hides the base body; the Police head (Object_7) stays.
    # --no-base: the skin replaces every base mesh (keepBase [] in the registry).
    keep = "@none" if "--no-base" in argv else ("Object_7" if ROLE == "police" else "@none")
    for o in base:
        if o.type == "MESH" and not o.name.endswith(keep):
            o.hide_render = True
files = []
for pose in POSES:
    T.apply_pose(rig, pose)
    files += S.render_views(f"{OUT}-{pose}", views=VIEWS, centre=CENTRE, scale=SCALE, size=SIZE,
                            engine=ENGINE, samples=12, elev=ELEV)
S.montage(files, f"{OUT}.png", cols=min(len(files), int(opt("--cols", "6"))))
print("WROTE", f"{OUT}.png")
