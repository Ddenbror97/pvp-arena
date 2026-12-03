"""Quick looks at Whiskey Rose while designing (whiskey.py --look <dir>): every part in a flat
colour, in Anna's bind space, from the front, side, back and three-quarter, and the head close."""
import bpy, os
import numpy as np
import skinlib as S

COL = {"skin": (0.78, 0.55, 0.42), "top": (0.9, 0.87, 0.8), "jeans": (0.12, 0.17, 0.3), "hat": (0.36, 0.22, 0.12),
       "ponytail": (0.16, 0.09, 0.05), "tie": (0.3, 0.18, 0.1), "buckle": (0.75, 0.75, 0.78), "boot": (0.25, 0.14, 0.08)}


def _mat(name, rgb):
    m = bpy.data.materials.get("look-" + name) or bpy.data.materials.new("look-" + name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*[c ** 2.2 for c in rgb], 1)
    b.inputs["Roughness"].default_value = 0.6
    return m


def bind_space(objs, boot, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    saved = {}
    for k, o in objs.items():
        saved[k] = list(o.data.materials)
        key = next((c for c in COL if k.startswith(c)), None)
        rgb = COL.get(key, (0.28, 0.17, 0.1))
        o.data.materials.clear()
        o.data.materials.append(_mat(key or "leather", rgb))
        o.hide_render = False
    sc = bpy.context.scene
    sc.display.shading.color_type = "MATERIAL"
    for name, centre, scale, elev in (("body", (0, 0, 0.9), 2.0, 5), ("head", (0, 0, 1.56), 0.42, 8),
                                       ("legs", (0, 0, 0.35), 0.9, 10)):
        files = S.render_views(os.path.join(out_dir, name), views=(("front", 0), ("diag", 35), ("side", 90),
                               ("back", 180), ("rdiag", -35)), centre=centre, scale=scale, size=420, elev=elev,
                               engine="CYCLES", samples=10)
        S.montage(files, os.path.join(out_dir, f"{name}.png"))
        for f in files:
            os.remove(f)
    sc.display.shading.color_type = "TEXTURE"
    for k, o in objs.items():
        o.data.materials.clear()
        for m in saved[k]:
            o.data.materials.append(m)
    if os.environ.get("LOOK_ONLY"):
        raise SystemExit(0)
