"""
Neon Maverick (owner, 2026-12-01: a premium stylized cartoon operator; the owner's concept
sheet): the parts of its own, built by build_skin.py on the game's skeletons like every other
garment.

- head: one of Jungle Jim's "18x Stylized Men's Heads" (CC BY): the swept-back blond, square
  jawed, grinning one, its hair sculpted in the same mesh; welded (the download is a triangle soup
  split over three objects), thinned to a game budget, fitted to the rig's head (eyes, chin,
  crown), on the head and neck bones; its own painted texture;
- sunglasses and the gaming headset: modelled here (angular black glasses; purple and black
  over-ear cups on a band over the hair, a white PvP mark on each cup);
- the hoodie (Pieter Ferreira's "Hoodie", CC BY): warped onto the rig like the Gorka, its hood
  laid back down behind the neck, its sleeves rolled up to the elbow (a rolled cuff), purple with
  the PvP mark on the chest and chevrons on the shoulders, drawstrings;
- bare muscular forearms (the bodybuilder study, as The Enforcer's) in cartoon skin, below the
  rolled sleeves; fingerless gloves (a shell over the palm, the back and the first finger joints
  of the game's own hands, the fingertips bare);
- black cargo trousers with a purple camouflage, a belt with a metal buckle, a thigh holster, knee
  pads with the PvP mark; high-top sneakers (lpriep's "Anubis high-top sneakers", CC BY) in purple, white
  and black with the PvP mark on the tongue.

The emblem is the site's own PvP mark (public/brand), owner's request.
"""
import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from PIL import Image, ImageDraw, ImageFilter

import premium as PM
import skinlib as S

HERE = S.HERE


def src(*p):
    return os.path.join(HERE, "sources", *p)


def hexrgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255


# ---- the emblem: the PvP mark --------------------------------------------------------------

LOGO = os.path.abspath(os.path.join(HERE, "..", "..", "..", "public", "brand", "arena-logo-email.png"))


def pvp_mark(mono=False, tint=(241, 239, 247)):
    """The site's own mark (owner, 2026-12-01: "pvp logo instead of that crown, so it match our
    website"): the "PVP" of public/brand/arena-logo-email.png, cropped above "spinArena"; RGBA.
    `mono`: all of it in `tint` (on the purple fabric, where the purple V would vanish)."""
    im = Image.open(LOGO).convert("RGBA")
    a = np.asarray(im)[..., 3]
    rows = (a > 20).sum(1)
    gap = next(y for y in range(int(im.height * 0.45), im.height) if rows[y] == 0)
    top = im.crop((0, 0, im.width, gap))
    b = np.asarray(top)[..., 3]
    cols = np.nonzero(b.max(0) > 20)[0]
    rr = np.nonzero(b.max(1) > 20)[0]
    top = top.crop((cols.min(), rr.min(), cols.max() + 1, rr.max() + 1))
    if mono:
        arr = np.asarray(top).copy()
        arr[..., 0], arr[..., 1], arr[..., 2] = tint
        top = Image.fromarray(arr)
    return top


def stamp(rgb, img, box, keep_aspect=True):
    """Alpha-composite `img` (RGBA) into float RGB `rgb` inside box (x0, y0, x1, y1) in pixels
    (centred, its own aspect kept)."""
    x0, y0, x1, y1 = [float(v) for v in box]
    if keep_aspect:
        bw, bh = x1 - x0, y1 - y0
        k = min(bw / img.width, bh / img.height)
        w, h = img.width * k, img.height * k
        x0, y0 = x0 + (bw - w) / 2, y0 + (bh - h) / 2
        x1, y1 = x0 + w, y0 + h
    x0, y0, x1, y1 = round(x0), round(y0), round(x1), round(y1)
    im = img.resize((x1 - x0, y1 - y0), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32) / 255
    region = rgb[y0:y1, x0:x1]
    rgb[y0:y1, x0:x1] = region * (1 - a[..., 3:]) + a[..., :3] * a[..., 3:]
    return rgb


# ---- the head ------------------------------------------------------------------------------


def toon_head(role, rig, kept_head, cfg):
    """The cartoon head on this rig: the source head's three soup pieces joined and welded,
    thinned to `head_faces`, scaled so its chin-to-crown spans the rig's head (`head_scale` over
    it: cartoon heads run big), its eyes at the rig's eyes, its face's front at the face's;
    weighted to the head (the jaw too: no separate jaw), the neck below the jaw line."""
    objs = S.import_gltf(src("toonheads", "scene.gltf"))
    names = set(cfg.get("head_objects", ["Object_72", "Object_73", "Object_74"]))
    parts = [o for o in objs if o.type == "MESH" and o.name in names]
    for o in objs:
        if o.type == "MESH" and o not in parts:
            bpy.data.objects.remove(o)
    S.bake_world(parts)
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    h = bpy.context.view_layer.objects.active
    h.name = f"{role}-toonhead"
    PM.weld(h, 1e-5 * float(np.ptp(S.verts(h), axis=0).max()))
    PM.recalc_normals(h)
    P = S.verts(h)
    lo, hi = P.min(0), P.max(0)
    # The source's own landmarks: its neck's bottom (lo z), crown (hi z), its face's front (lo y)
    # and the eyes (measured: 0.585 of the way up from the neck's bottom to the crown).
    Hf = PM.head_frame(rig, [kept_head])
    E = Hf["eye"]
    J = Hf["J"]
    crown_t = J["HeadTop_End"][2] + cfg.get("hair_over", 0.035)
    chin_t = Hf["chin"]
    # Source chin: the lowest point of the face's front half above the neck.
    src_eye_z = lo[2] + cfg.get("head_eye_t", 0.585) * (hi[2] - lo[2])
    face = P[(P[:, 2] > lo[2] + 0.18 * (hi[2] - lo[2])) & (P[:, 1] < (lo[1] + hi[1]) / 2)]
    src_chin_z = float(np.percentile(face[:, 2], 2))
    k = (E[2] - chin_t) / (src_eye_z - src_chin_z) * cfg.get("head_scale", 1.12)
    cx = (lo[0] + hi[0]) / 2
    Q = (P - [cx, 0, src_eye_z]) * k
    Q[:, 2] += E[2]
    # Its face's front onto the rig face's front (the nose bridge's depth).
    q_front = float(np.percentile(Q[np.abs(Q[:, 2] - E[2]) < 0.01][:, 1], 3))
    # (the Terrorist's face sits 5 cm ahead of its neck bones: there the cartoon head goes back
    # (+y) over them, else its neck is in front of the neck's line and the rays pass behind it)
    Q[:, 1] += Hf["front"] - q_front + cfg.get("head_back", {}).get(role, 0.0)
    S.set_verts(h, Q)
    # The bust's neck and chest below the collar go (the hoodie's neckline is drawn in round
    # the neck 4 cm above this).
    PM.delete_verts(h, Q[:, 2] < J["Neck"][2] - cfg.get("neck_below", 0.035))
    PM.decimate(h, cfg.get("head_faces", 6500))
    PM.clean(h)
    for p in h.data.polygons:
        p.use_smooth = True
    zn = J["Neck"][2]
    zj = chin_t - 0.01
    def w(p):
        t = float(np.clip((p[2] - (zn + 0.01)) / max(zj - zn - 0.01, 1e-3), 0, 1))
        return {"Head": t, "Neck": 1 - t}
    PM.weight_to(h, rig, w)
    print(f"[{role}] toon head: scale {k:.4f}, {len(h.data.polygons)} faces, crown {S.verts(h)[:, 2].max():.3f} (rig {crown_t:.3f})")
    return h


def head_texture(h):
    """The head's own painted colour map (the source's), as float RGB."""
    for slot in h.material_slots:
        for n in slot.material.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image:
                w, hh = n.image.size
                a = np.empty(w * hh * 4, np.float32)
                n.image.pixels.foreach_get(a)
                return np.flipud(a.reshape(hh, w, 4)[..., :3])
    return None


# ---- sunglasses and headset ---------------------------------------------------------------


def sunglasses(role, rig, head, cfg):
    """Angular black sunglasses: a wraparound front (two lenses with a flat top bar and angled
    lower edges, a bridge) 1.1 cm off the face at the eyes, 4 mm thick, and temples back to the
    ears; on the head bone."""
    Hf = PM.head_frame(rig, [head])
    E = Hf["eye"]
    tree = Hf["tree"]
    cols, rows = 22, 5
    G = np.zeros((rows, cols, 3))
    UV = np.zeros((rows, cols, 2))
    half_w = cfg.get("glasses_half", 0.074)
    keep = np.ones((rows - 1, cols - 1), bool)
    top, bot = E[2] + 0.02, E[2] - 0.022
    for c in range(cols):
        u = c / (cols - 1)
        x = (u - 0.5) * 2 * half_w
        # The lower edge rises toward the middle (the bridge) and the temples (angular).
        ax = abs(x) / half_w
        lower = bot + 0.016 * max(0.0, 1 - ax / 0.16) + 0.012 * max(0.0, (ax - 0.75) / 0.25)
        for r in range(rows):
            v = r / (rows - 1)
            z = lower + (top - lower) * v
            hit = tree.ray_cast(Vector((x, -1.0, z)), Vector((0, 1, 0)), 2.0)
            y = (hit[0].y if hit[0] is not None else Hf["front"] + 0.03 * ax) - cfg.get("glasses_stand", 0.011)
            # Wraps round: its sides follow the face back.
            G[r, c] = (x, y, z)
            UV[r, c] = (u, v)
    o = PM.grid_object(f"{role}-glasses", G, UV, keep=keep)
    PM.recalc_normals(o)
    if PM.vertex_normals(o)[:, 1].mean() > 0:
        PM.recalc_normals(o, inside=True)
    PM.solidify(o, 0.004, offset=1.0)
    # Temples: thin bars from the front's ends back to the ears.
    parts = [o]
    for s in (-1, 1):
        a = G[rows - 2, 0 if s < 0 else cols - 1]
        hit = tree.ray_cast(Vector((s * 1.0, E[1] + 0.04, E[2] + 0.01)), Vector((-s, 0, 0)), 2.0)
        ear_x = hit[0].x + s * 0.006 if hit[0] is not None else s * 0.075
        b = np.array([ear_x, E[1] + 0.065, E[2] + 0.008])
        bm = bmesh.new()
        d = b - a
        L = np.linalg.norm(d)
        t = d / L
        up = np.array([0, 0, 1.0])
        side = np.cross(t, up)
        side /= np.linalg.norm(side)
        vs = []
        for p in (a, b):
            for dx, dz in ((-0.002, -0.004), (0.002, -0.004), (0.002, 0.004), (-0.002, 0.004)):
                vs.append(bm.verts.new(p + side * dx + up * dz))
        for i in range(4):
            j = (i + 1) % 4
            bm.faces.new((vs[i], vs[j], vs[4 + j], vs[4 + i]))
        bm.faces.new(vs[:4][::-1])
        bm.faces.new(vs[4:])
        me = bpy.data.meshes.new(f"{role}-temple")
        bm.to_mesh(me)
        me.uv_layers.new(name="UVMap")
        t_o = PM.link(bpy.data.objects.new(f"{role}-temple{s}", me))
        PM.recalc_normals(t_o)
        parts.append(t_o)
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    PM.planar_uv(o)
    PM.weight_to(o, rig, lambda p: {"Head": 1.0})
    return o


def headset(role, rig, head, cfg):
    """An over-ear gaming headset: a cushioned cup over each ear (a rounded cylinder, purple
    shell, black cushion ring) and a band over the hair between them; UVs so the cups' outer faces
    carry the PvP mark. On the head bone."""
    Hf = PM.head_frame(rig, [head])
    E = Hf["eye"]
    tree = Hf["tree"]
    ear_z = E[2] - cfg.get("ear_below_eye", 0.012)
    ear_y = E[1] + cfg.get("ear_back", 0.055)
    parts = []
    R = cfg.get("cup_radius", 0.042)
    for s in (-1, 1):
        hit = tree.ray_cast(Vector((s * 1.0, ear_y, ear_z)), Vector((-s, 0, 0)), 2.0)
        x_face = hit[0].x if hit[0] is not None else s * 0.075
        bm = bmesh.new()
        seg = 18
        grid = []
        # profile along the cup's axis (x): (offset out from the head, radius)
        prof = [(0.004, R * 0.92), (0.012, R), (0.026, R), (0.034, R * 0.95), (0.038, R * 0.78), (0.039, 0.0)]
        for off, rad in prof:
            row = []
            for k in range(seg):
                a = 2 * math.pi * k / seg
                row.append(bm.verts.new((x_face + s * off, ear_y + math.cos(a) * rad, ear_z + math.sin(a) * rad)))
            grid.append(row)
        faces = []
        for r in range(len(prof) - 1):
            for k in range(seg):
                f = bm.faces.new((grid[r][k], grid[r][(k + 1) % seg], grid[r + 1][(k + 1) % seg], grid[r + 1][k]))
                faces.append((f, r, k))
        bm.faces.new([grid[0][k] for k in range(seg)][::-1])
        me = bpy.data.meshes.new(f"{role}-cup{s}")
        bm.to_mesh(me)
        uvl = me.uv_layers.new(name="UVMap")
        # UVs: the cup's outer face (the last rings) planar in (y, z) into the right half (the
        # mark); its side ring into the left half.
        for poly in me.polygons:
            for li in poly.loop_indices:
                v = me.vertices[me.loops[li].vertex_index].co
                if abs(v.x - x_face) > 0.03:
                    uvl.data[li].uv = (0.5 + 0.5 * (0.5 + (v.y - ear_y) * (-s) / (2 * R)), 0.5 + (v.z - ear_z) / (2 * R))
                else:
                    a = math.atan2(v.z - ear_z, v.y - ear_y)
                    uvl.data[li].uv = (0.02 + 0.45 * (a / (2 * math.pi) + 0.5), 0.5 + 0.4 * min(1, abs(v.x - x_face) / 0.03))
        o = PM.link(bpy.data.objects.new(f"{role}-cup{s}", me))
        PM.recalc_normals(o)
        parts.append(o)
    # The band: an arc over the head from cup to cup, 4 cm wide, 1.4 cm over the hair.
    cols, rows = 30, 3
    G = np.zeros((rows, cols, 3))
    UV = np.zeros((rows, cols, 2))
    C = np.array([0.0, ear_y, ear_z])
    for c in range(cols):
        a = math.pi * c / (cols - 1)  # 0: right ear, pi: left ear
        d = np.array([-math.cos(a), 0, math.sin(a)])
        for r in range(rows):
            y = ear_y + (r / (rows - 1) - 0.5) * 0.04
            o_ = np.array([0.0, y, ear_z])
            hit = tree.ray_cast(Vector(o_ + d * 0.4), Vector(-d), 0.4)
            rad = (0.4 - hit[3]) if hit[0] is not None else 0.11
            G[r, c] = o_ + d * (rad + cfg.get("band_over", 0.014))
            UV[r, c] = (0.02 + 0.45 * c / (cols - 1), 0.05 + 0.35 * r / (rows - 1))
    band = PM.grid_object(f"{role}-band", G, UV)
    PM.recalc_normals(band)
    if (PM.vertex_normals(band) * (S.verts(band) - C)).sum(1).mean() < 0:
        PM.recalc_normals(band, inside=True)
    PM.solidify(band, 0.006, offset=1.0)
    parts.append(band)
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = f"{role}-headset"
    for p in o.data.polygons:
        p.use_smooth = True
    PM.weight_to(o, rig, lambda p: {"Head": 1.0})
    return o


def headset_texture(cfg, size=512):
    """Left half: the cups' sides and the band (black with a purple stripe); right half: the cup's
    outer face, purple with the PvP mark in white, in a black ring."""
    pal = cfg["palette"]
    rgb = np.zeros((size, size, 3), np.float32) + hexrgb(pal["black"])
    h = size
    # band/sides: a purple stripe
    rgb[int(0.45 * h):int(0.55 * h), : size // 2] = hexrgb(pal["purple"])
    # outer face
    yy, xx = np.mgrid[0:size, size // 2:size].astype(np.float32)
    cx, cy = size * 0.75, size * 0.5
    r = np.hypot(xx - cx, yy - cy) / (size * 0.25)
    face = np.where((r < 0.78)[..., None], hexrgb(pal["purple"]), np.where((r < 0.9)[..., None], hexrgb(pal["black"]), hexrgb(pal["purple_dark"])))
    rgb[:, size // 2:] = face
    stamp(rgb, pvp_mark(mono=True), (cx - 0.19 * size, cy - 0.12 * size, cx + 0.19 * size, cy + 0.12 * size))
    return np.clip(rgb, 0, 1)


# ---- the hoodie ----------------------------------------------------------------------------

# Pieter Ferreira's hoodie in its own glTF space (z up, facing −y, about twice life size): the
# sleeves' and the torso's centre-line landmarks (left side; the right mirrors) and the armhole
# seam, measured on its cross-sections.
HOODIE = {
    "landmarks": {"Hips": [0.0, 0.0, 2.05], "Neck": [0.0, 0.0, 3.05], "LeftArm": [0.36, 0.05, 2.84],
                  "LeftForeArm": [0.67, 0.05, 2.48], "LeftHand": [0.97, 0.045, 2.13]},
    # (down the torso's side below the armpit too: its hem reaches x 0.317, the sleeves'
    # insides start past 0.43)
    "sleeve_seam": [[0.36, 1.5], [0.36, 2.5], [0.35, 2.62], [0.34, 2.75], [0.36, 2.95], [0.34, 3.08]],
    "neck_z": 3.02,
    "hood_cut": 3.03,
}


def hoodie(role, rig, cfg):
    """The hoodie on this rig: its zip placket dropped (a pullover), its hood laid back down behind
    the neck (turned back about the nape, blended in over its seam), warped from its landmarks
    onto the rig's joints like the Gorka (the sleeves split at the armhole), its sleeves rolled up
    to `roll_at` of the forearm (cut there, a thick rolled cuff joined on). Returns (hoodie,
    rib): the body fabric (with the cuffs) and the ribbing as its own object (its own colour)."""
    objs = S.bake_world(S.import_gltf(src("hoodie", "scene.gltf")))
    main = next(o for o in objs if "3748" in o.name)
    rib = next(o for o in objs if "3754" in o.name)
    front = next(o for o in objs if "3758" in o.name)  # the front panel (a zip hoodie's)
    for o in objs:
        if o not in (main, rib, front):
            bpy.data.objects.remove(o)
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    main.select_set(True)
    front.select_set(True)
    bpy.context.view_layer.objects.active = main
    bpy.ops.object.join()
    main = bpy.context.view_layer.objects.active
    # The hood comes off (above the neckline); a rolled-down hood is modelled round the neck's
    # back instead (hood_roll).
    PM.delete_verts(main, S.verts(main)[:, 2] > HOODIE["hood_cut"])
    # A pullover: the download is a zip hoodie worn open (flared edges, the front strip set back
    # behind them, dark and shadowed). A front panel closes it, over the opening.
    closed = front_panel(main)
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    main.select_set(True)
    closed.select_set(True)
    bpy.context.view_layer.objects.active = main
    bpy.ops.object.join()
    main = bpy.context.view_layer.objects.active
    # Thinned to a game budget and unwrapped here, in the download's own space: the same layout
    # on both rigs (its look is baked once into the atlas). Its own UVs tile a knit swatch.
    for o, n in ((main, cfg.get("hoodie_faces", 5200)), (rib, cfg.get("rib_faces", 900))):
        PM.weld(o, 1e-4)
        PM.decimate(o, n)
        PM.clean(o)
        if o is main:
            face_out(o)
        smart_uv(o)
    # The main fabric's islands below the strip the rolled cuffs take (v 0.9 to 1).
    uv_into(main, (0.0, 0.0, 1.0, 0.885))
    land = S.mirrored(HOODIE["landmarks"])
    J = S.bone_heads(rig)
    dst = {k: J[k] for k in land}
    k0 = (np.linalg.norm(J["Neck"] - J["Hips"]) / np.linalg.norm(land["Neck"] - land["Hips"])
          * cfg.get("hoodie_girth", 1.0))
    land_k = {k: v * k0 for k, v in land.items()}
    seam_k = [[x * k0, z * k0] for x, z in HOODIE["sleeve_seam"]]
    out = []
    for o in (main, rib):
        P = S.verts(o)
        # To life size first (the warp stretches along the bones only, not round them).
        P = P * k0
        P = S.warp(P, land_k, dst, S.TOP_SEGMENTS, seam=seam_k)
        S.set_verts(o, P)
        out.append(o)
    main.name, rib.name = f"{role}-hoodie", f"{role}-rib"
    # Rolled sleeves: everything past `roll_at` of each forearm goes; a rolled cuff covers the cut.
    cuffs = []
    for side in ("Left", "Right"):
        b, c = J[f"{side}ForeArm"], J[f"{side}Hand"]
        u = (c - b) / np.linalg.norm(c - b)
        cut = b + (c - b) * cfg.get("roll_at", 0.32)
        for o in (main, rib):
            P = S.verts(o)
            past = ((P - cut) @ u > 0) & (np.sign(P[:, 0]) == (1 if side == "Left" else -1)) & (np.abs(P[:, 0]) > abs(b[0]) * 0.6)
            PM.delete_verts(o, past)
        cuffs.append(rolled_cuff(role, side, cut, u, main, cfg))
    roll = hood_roll(role, rig, main, cfg)
    # The cuffs and the hood join the hoodie (the same fabric, baked with it): their UVs in the
    # top strip, a third each.
    for i, c in enumerate(cuffs + [roll]):
        uv_into(c, (i / 3 + 0.01, 0.9, (i + 1) / 3 - 0.01, 0.995))
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    for o in [main] + cuffs + [roll]:
        o.select_set(True)
    bpy.context.view_layer.objects.active = main
    bpy.ops.object.join()
    main = bpy.context.view_layer.objects.active
    main.name = f"{role}-hoodie"
    for p in main.data.polygons:
        p.use_smooth = True
    for p in rib.data.polygons:
        p.use_smooth = True
    return main, rib


def hood_roll(role, rig, main, cfg):
    """The hood, down: a thick soft roll of fabric round the back and sides of the neck, on the
    neckline the hood was cut from, fullest at the back and tapering to the front, where the
    drawstrings come out. UVs: u round it, v along it."""
    J = S.bone_heads(rig)
    bm = bmesh.new()
    bm.from_mesh(main.data)
    zn = J["Neck"][2]
    B = []
    for e in bm.edges:
        if e.is_boundary:
            for v in e.verts:
                p = np.array(v.co)
                if p[2] > zn - 0.12 and abs(p[0]) < 0.16:
                    B.append(p)
    bm.free()
    B = np.unique(np.round(np.array(B), 5), axis=0)
    cx, cy = 0.0, float(B[:, 1].mean())
    ang = np.arctan2(B[:, 0], B[:, 1] - cy)  # 0 at the back (+y), +pi/2 at the left (+x)
    rad = np.hypot(B[:, 0], B[:, 1] - cy)
    order = np.argsort(ang)
    a_s, r_s, z_s = ang[order], rad[order], B[order, 2]
    a_s = np.concatenate([a_s - 2 * math.pi, a_s, a_s + 2 * math.pi])
    r_s, z_s = np.tile(r_s, 3), np.tile(z_s, 3)
    amax = math.radians(cfg.get("hood_span_deg", 150))
    R0 = cfg.get("hood_roll", 0.034)
    cols, seg = 26, 12
    G = np.zeros((cols, seg, 3))
    UV = np.zeros((cols, seg, 2))
    for i in range(cols):
        t = i / (cols - 1)
        th = -amax + 2 * amax * t
        r = float(np.interp(th, a_s, r_s))
        z = float(np.interp(th, a_s, z_s))
        taper = math.cos(th / amax * math.pi / 2) ** 0.7  # 1 at the back, 0 at the ends
        R = 0.008 + (R0 - 0.008) * taper
        radial = np.array([math.sin(th), math.cos(th), 0.0])
        c = np.array([cx, cy, 0.0]) + radial * (r + R * 0.55) + np.array([0, 0, z + R * 0.45])
        for k in range(seg):
            ph = 2 * math.pi * k / seg
            G[i, k] = c + radial * math.cos(ph) * R + np.array([0, 0, 1.0]) * math.sin(ph) * R * 0.8
            UV[i, k] = (k / seg, t)
    # rows along the roll, each a ring round it (wrap)
    o = PM.grid_object(f"{role}-hoodroll", G, UV, wrap=True)
    PM.recalc_normals(o)
    return o


def front_panel(main, half=0.25, z0=1.87, z1=2.99, gap=0.006):
    """In the download's space: a smooth panel over the front opening, |x| < `half`, from the hem
    to the neckline: each row a curve (a + b x²) in front of everything the rays from the front
    meet there, `gap` off the frontmost, its edges fading onto the fabric."""
    tree, _ = S.bvh_of([main])
    cols, rows = 13, 16
    G = np.zeros((rows, cols, 3))
    UV = np.zeros((rows, cols, 2))
    keep = np.ones((rows - 1, cols - 1), bool)
    xs = np.linspace(-half, half, cols)
    for r in range(rows):
        z = z0 + (z1 - z0) * r / (rows - 1)
        ys = []
        for x in xs:
            hit = tree.ray_cast(Vector((x, -2.0, z)), Vector((0, 1, 0)), 4.0)
            ys.append(hit[0].y if hit[0] is not None else np.nan)
        ys = np.array(ys)
        ok = ~np.isnan(ys)
        if ok.sum() < 3:
            ys = np.full(cols, -0.2)
            keep[max(r - 1, 0):r + 1] = False
        else:
            ys = np.interp(xs, xs[ok], ys[ok])
        A = np.stack([np.ones(cols), xs ** 2], 1)
        a, b = np.linalg.lstsq(A, ys, rcond=None)[0]
        fit = a + b * xs ** 2
        fit -= max(0.0, float((fit - ys).max())) + gap  # in front of every hit
        # the edges back onto the fabric (they meet the sides' own surface)
        edge = np.clip((np.abs(xs) - half * 0.7) / (half * 0.3), 0, 1)
        y = fit * (1 - edge) + (ys - gap) * edge
        for c in range(cols):
            G[r, c] = (xs[c], y[c], z)
            UV[r, c] = (c / (cols - 1), r / (rows - 1))
    o = PM.grid_object("hoodie-front", G, UV, keep=keep)
    PM.recalc_normals(o)
    if PM.vertex_normals(o)[:, 1].mean() > 0:
        PM.recalc_normals(o, inside=True)
    return o


def face_out(o):
    """Every torso face of the hoodie facing away from the body (the front panel, an open strip,
    came out facing in: dark in the bake, and culled from the front in the game)."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.normal_update()
    yc = float(np.mean([v.co.y for v in bm.verts]))
    flip = []
    for f in bm.faces:
        c = f.calc_center_median()
        if abs(c.x) > 0.3:  # the sleeves: left as they are
            continue
        out = Vector((c.x, c.y - yc, 0.0))
        if out.length > 1e-6 and f.normal.dot(out.normalized()) < -0.2:
            flip.append(f)
    if flip:
        bmesh.ops.reverse_faces(bm, faces=flip)
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()
    print(f"{o.name}: {len(flip)} faces turned outward")


def smart_uv(o, margin=0.006):
    """Non-overlapping UV islands filling [0, 1] (Blender's smart projection)."""
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


def fabric_shader(nt, cfg, col, dark, knit=160.0, rib=False):
    """A soft cartoon cotton (the hoodie, its ribbing): the colour with broad lighter and darker
    drifts, a fine knit grain, the folds and the hidden sides deepened toward `dark`."""
    pal = cfg["palette"]
    tc = PM.node(nt, "ShaderNodeTexCoord")
    big = PM.node(nt, "ShaderNodeTexNoise", Scale=3.0, Detail=2.0)
    nt.links.new(tc.outputs["Object"], big.inputs["Vector"])
    fine = PM.node(nt, "ShaderNodeTexNoise", Scale=knit, Detail=3.0, Roughness=0.6)
    nt.links.new(tc.outputs["Object"], fine.inputs["Vector"])
    ao = PM.node(nt, "ShaderNodeAmbientOcclusion", Distance=0.06, _samples=16, _only_local=True)
    base = PM.mix(nt, PM.srgb(col), PM.srgb(pal.get("purple_bright", col)),
                  PM.math_node(nt, "MULTIPLY", PM.math_node(nt, "SUBTRACT", big.outputs["Fac"], 0.45), 0.35))
    base = PM.mix(nt, base, (0.0, 0.0, 0.0), PM.math_node(nt, "MULTIPLY", fine.outputs["Fac"], 0.12), "MULTIPLY")
    fold = PM.ramp(nt, ao.outputs["AO"], [(0.35, (1, 1, 1)), (0.97, (0, 0, 0))])
    out = PM.mix(nt, base, PM.srgb(dark), PM.math_node(nt, "MULTIPLY", fold.outputs["Color"], 0.85))
    height = fine.outputs["Fac"]
    if rib:  # ribbing: fine ridges
        wave = PM.node(nt, "ShaderNodeTexWave", Scale=90.0, Distortion=0.0, Detail=0.0, _wave_type="BANDS",
                       _bands_direction="X")
        nt.links.new(tc.outputs["UV"], wave.inputs["Vector"])
        height = PM.math_node(nt, "ADD", wave.outputs["Fac"], fine.outputs["Fac"], clamp=False)
    bump = PM.node(nt, "ShaderNodeBump", Strength=0.2, Distance=0.002)
    nt.links.new(height, bump.inputs["Height"])
    return {"color": out, "rough": PM.math_node(nt, "ADD", PM.math_node(nt, "MULTIPLY", fine.outputs["Fac"], 0.08), 0.84),
            "normal": bump.outputs["Normal"]}


def rolled_cuff(role, side, at, axis, sleeve, cfg):
    """A rolled-up sleeve: a thick fabric ring round the sleeve's cut end (a flattened torus),
    its radius from the sleeve there."""
    tree, _ = S.bvh_of([sleeve])
    up = np.array([0, 0, 1.0])
    x1 = up - axis * (up @ axis)
    x1 /= np.linalg.norm(x1)
    y1 = np.cross(axis, x1)
    seg, rings = 24, 8
    # The sleeve's radius just before the cut, round the axis.
    rad = []
    for k in range(seg):
        a = 2 * math.pi * k / seg
        d = x1 * math.cos(a) + y1 * math.sin(a)
        o = at - axis * 0.02
        hit = tree.ray_cast(Vector(o + d * 0.2), Vector(-d), 0.2)
        rad.append((0.2 - hit[3]) if hit[0] is not None else 0.055)
    rad = np.array(rad)
    rad = (rad + np.roll(rad, 1) + np.roll(rad, -1)) / 3
    G = np.zeros((rings + 1, seg, 3))
    UV = np.zeros((rings + 1, seg, 2))
    width, thick = cfg.get("cuff_width", 0.05), cfg.get("cuff_thick", 0.012)
    for r in range(rings + 1):
        t = 2 * math.pi * r / rings
        along = -math.cos(t) * width / 2 - width * 0.35
        out_ = (math.sin(t) * 0.5 + 0.5) * thick + 0.004
        for k in range(seg):
            a = 2 * math.pi * k / seg
            d = x1 * math.cos(a) + y1 * math.sin(a)
            G[r, k] = at + axis * along + d * (rad[k] + out_)
            UV[r, k] = (k / seg, r / rings)
    o = PM.grid_object(f"{role}-cuff-{side}", G, UV, wrap=True)
    PM.recalc_normals(o)
    return o


# ---- gloves, belt, holster, knee pads, drawstrings, emblems ---------------------------------

FINGER_BASE = ("Index1", "Middle1", "Ring1", "Pinky1", "Thumb1", "Thumb2", "finger 1a", "finger 2a",
               "finger 3a", "finger 1b")


def glove_shells(role, rig, kept, cfg):
    """Fingerless gloves: a shell 2.5 mm over the kept hands' palm, back and first finger joints
    (the faces their hand bones and the fingers' first bones carry), the fingers' ends left bare;
    the hands' own weights."""
    out = []
    names = {g.index: g.name for g in kept.vertex_groups}
    dom = []
    for v in kept.data.vertices:
        best = max(v.groups, key=lambda g: g.weight, default=None)
        dom.append(names[best.group] if best else None)
    o = kept.copy()
    o.data = kept.data.copy()
    PM.link(o)
    o.name = f"{role}-gloves"
    for m in list(o.modifiers):
        o.modifiers.remove(m)
    def gloved(n):
        if n is None:
            return False
        if any(k in n for k in FINGER_BASE):
            return True
        return ("Hand" in n and not any(f in n for f in ("Index", "Middle", "Ring", "Pinky", "Thumb"))) or "fix wrist" in n
    keep = [all(gloved(dom[v]) for v in p.vertices) for p in o.data.polygons]
    PM.keep_faces(o, keep)
    PM.weld(o, 1e-5)
    PM.decimate(o, cfg.get("glove_faces", 520))
    N = PM.vertex_normals(o)
    S.set_verts(o, S.verts(o) + N * cfg.get("glove_over", 0.0025))
    o.modifiers.new("Armature", "ARMATURE").object = rig
    out.append(o)
    return out


def ring(name, centre, axis, radii, width, thick=0.0, seg=24):
    """A band round `axis` at `centre`: `radii` (seg values) out from it, `width` along it."""
    up = np.array([0, 0, 1.0]) if abs(axis[2]) < 0.9 else np.array([1.0, 0, 0])
    x1 = up - axis * (up @ axis)
    x1 /= np.linalg.norm(x1)
    y1 = np.cross(axis, x1)
    G = np.zeros((2, seg, 3))
    UV = np.zeros((2, seg, 2))
    for r in range(2):
        for k in range(seg):
            a = 2 * math.pi * k / seg
            d = x1 * math.cos(a) + y1 * math.sin(a)
            G[r, k] = centre + axis * (r - 0.5) * width + d * radii[k]
            UV[r, k] = (k / seg, r)
    o = PM.grid_object(name, G, UV, wrap=True)
    PM.recalc_normals(o)
    if (PM.vertex_normals(o) * (S.verts(o) - centre)).sum(1).mean() < 0:
        PM.recalc_normals(o, inside=True)
    if thick:
        PM.solidify(o, thick, offset=1.0)
    return o


def radii_round(tree, centre, axis, gap, seg=24, reach=0.2):
    up = np.array([0, 0, 1.0]) if abs(axis[2]) < 0.9 else np.array([1.0, 0, 0])
    x1 = up - axis * (up @ axis)
    x1 /= np.linalg.norm(x1)
    y1 = np.cross(axis, x1)
    out = []
    for k in range(seg):
        a = 2 * math.pi * k / seg
        d = x1 * math.cos(a) + y1 * math.sin(a)
        # From the axis out: the outermost surface within `reach` (no neighbouring limb's).
        far, t = None, 0.0
        while t < reach:
            hit = tree.ray_cast(Vector(centre + d * t), Vector(d), reach - t)
            if hit[0] is None or (far is not None and hit[3] > 0.025):  # a layer, not a neighbour
                break
            t += hit[3] + 1e-4
            far = t
        out.append((far if far is not None else 0.06) + gap)
    r = np.array(out)
    return (r + np.roll(r, 1) + np.roll(r, -1)) / 3


def belt_and_holster(role, rig, pants, cfg):
    """A belt round the hips (4 cm, over the trousers) with a metal buckle at the front; a thigh
    holster on the right thigh: a pouch on two straps."""
    J = S.bone_heads(rig)
    tree, _ = S.bvh_of([pants])
    z = J["Hips"][2] + cfg.get("belt_up", 0.02)
    c = np.array([0.0, J["Hips"][1], z])
    belt = ring(f"{role}-belt", c, np.array([0, 0, 1.0]), radii_round(tree, c, np.array([0, 0, 1.0]), 0.006, seg=32, reach=0.3), 0.042, 0.004, seg=32)
    # Buckle: a flat box on the front of the belt.
    front = tree.ray_cast(Vector((0, -1, z)), Vector((0, 1, 0)), 2)[0]
    fy = (front.y if front is not None else J["Hips"][1] - 0.12) - 0.014
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * 0.06, fy + v.co.y * 0.008, z + v.co.z * 0.046))
    me = bpy.data.meshes.new(f"{role}-buckle")
    bm.to_mesh(me)
    me.uv_layers.new(name="UVMap")
    buckle = PM.link(bpy.data.objects.new(f"{role}-buckle", me))
    # Holster: on the right thigh, a pouch (box) on the outside, two strap rings.
    a, b = J["RightUpLeg"], J["RightLeg"]
    ax = (a - b) / np.linalg.norm(a - b)
    parts = [belt, buckle]
    for t in (0.3, 0.55):
        cc = a + (b - a) * t
        parts.append(ring(f"{role}-strap{t}", cc, ax, radii_round(tree, cc, ax, 0.004, reach=0.2), 0.022, 0.003))
    cc = a + (b - a) * 0.4
    hit = tree.ray_cast(Vector((cc[0] - 1, cc[1], cc[2])), Vector((1, 0, 0)), 2)[0]
    sx = (hit.x if hit is not None else cc[0] - 0.08) - 0.031
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((sx + v.co.x * 0.05, cc[1] + v.co.y * 0.1, cc[2] + v.co.z * 0.16))
    me = bpy.data.meshes.new(f"{role}-holster")
    bm.to_mesh(me)
    me.uv_layers.new(name="UVMap")
    parts.append(PM.link(bpy.data.objects.new(f"{role}-holster", me)))
    return parts


def knee_pads(role, rig, pants, cfg):
    """Knee pads: a domed shell over each knee's front (8 mm thick, 1 cm off the trousers), the
    PvP mark in its middle (UVs: planar from the front)."""
    J = S.bone_heads(rig)
    tree, _ = S.bvh_of([pants])
    out = []
    for side in ("Left", "Right"):
        k = J[f"{side}Leg"]
        up = J[f"{side}UpLeg"] - k
        up /= np.linalg.norm(up)
        cols, rows = 7, 8
        G = np.zeros((rows, cols, 3))
        UV = np.zeros((rows, cols, 2))
        for r in range(rows):
            t = (r / (rows - 1) - 0.45) * 0.17
            for c in range(cols):
                ang = math.radians(-55 + 110 * c / (cols - 1))
                d = np.array([math.sin(ang), -math.cos(ang), 0.0])
                o = k + up * t
                hit = tree.ray_cast(Vector(o + d * 0.3), Vector(-d), 0.3)
                rad = (0.3 - hit[3]) if hit[0] is not None else 0.07
                dome = 0.008 * math.cos(math.pi * (r / (rows - 1) - 0.5)) * math.cos(math.pi * (c / (cols - 1) - 0.5))
                G[r, c] = o + d * (rad + 0.01 + dome)
                UV[r, c] = (c / (cols - 1), r / (rows - 1))
        o = PM.grid_object(f"{role}-kneepad-{side}", G, UV)
        PM.recalc_normals(o)
        if PM.vertex_normals(o)[:, 1].mean() > 0:
            PM.recalc_normals(o, inside=True)
        PM.solidify(o, 0.008, offset=-1.0)
        out.append(o)
    return out


def drawstrings(role, rig, top, cfg):
    """The hoodie's two white drawstrings: thin cords from the neckline down the chest, 13 cm,
    each ending in a little tip."""
    J = S.bone_heads(rig)
    tree, _ = S.bvh_of([top])
    out = []
    for s in (-1, 1):
        pts = []
        for k in range(8):
            z = J["Neck"][2] - 0.02 - 0.13 * k / 7
            x = s * (0.03 + 0.004 * k / 7)
            hit = tree.ray_cast(Vector((x, -1, z)), Vector((0, 1, 0)), 2)[0]
            y = (hit.y if hit is not None else J["Spine2"][1] - 0.12) - 0.004
            pts.append(np.array([x, y, z]))
        seg = 6
        G = np.zeros((len(pts), seg, 3))
        UV = np.zeros((len(pts), seg, 2))
        for i, p in enumerate(pts):
            rr = 0.0035 if i < len(pts) - 1 else 0.005
            for k in range(seg):
                a = 2 * math.pi * k / seg
                G[i, k] = p + np.array([math.cos(a) * rr, math.sin(a) * rr, 0])
                UV[i, k] = (k / seg, i / (len(pts) - 1))
        o = PM.grid_object(f"{role}-cord{s}", G, UV, wrap=True)
        PM.recalc_normals(o)
        out.append(o)
    return out


def emblem_patch(role, name, surface, centre, normal_dir, w, h, up=(0, 0, 1), cols=10, rows=6, gap=0.004):
    """A flat-ish patch (w × h m) on `surface` at `centre`, facing `normal_dir` (unit, outward),
    its picture's top toward `up`; projected onto the surface and held `gap` off it. UVs fill
    [0, 1] and read the right way round from outside (u to the viewer's right)."""
    tree, _ = S.bvh_of(surface)
    n = np.asarray(normal_dir, float)
    n /= np.linalg.norm(n)
    upv = np.asarray(up, float)
    upv = upv - n * (upv @ n)
    if np.linalg.norm(upv) < 1e-6:
        upv = np.array([0, 1.0, 0]) - n * n[1]
    upv /= np.linalg.norm(upv)
    right = np.cross(upv, n)
    G = np.zeros((rows + 1, cols + 1, 3))
    UV = np.zeros((rows + 1, cols + 1, 2))
    for r in range(rows + 1):
        for c in range(cols + 1):
            p = centre + right * (c / cols - 0.5) * w + upv * (r / rows - 0.5) * h
            hit = tree.ray_cast(Vector(p + n * 0.3), Vector(-n), 0.6)
            G[r, c] = np.array(hit[0]) + n * gap if hit[0] is not None else p
            UV[r, c] = (c / cols, r / rows)
    o = PM.grid_object(f"{role}-{name}", G, UV)
    PM.recalc_normals(o)
    if (PM.vertex_normals(o) @ n).mean() < 0:
        PM.recalc_normals(o, inside=True)
    return o


def uv_into(o, box):
    """Squeeze `o`'s UVs (in [0, 1]) into the sub-rectangle box = (u0, v0, u1, v1)."""
    uv = o.data.uv_layers.active.data
    a = np.empty(len(uv) * 2)
    uv.foreach_get("uv", a)
    a = np.clip(a.reshape(-1, 2), 0, 1)
    a = np.array(box[:2]) + a * (np.array(box[2:]) - np.array(box[:2]))
    uv.foreach_set("uv", a.ravel())


# ---- the chest rig (owner, 2026-12-01: "no packback on him") -------------------------------


def box(name, centre, x_axis, y_axis, z_axis, size):
    """A box at `centre` with its edges along the given unit axes, `size` = (sx, sy, sz)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    R = np.stack([x_axis, y_axis, z_axis], 1)
    for v in bm.verts:
        q = np.array(v.co) * np.array(size)
        v.co = Vector(centre + R @ q)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    me.uv_layers.new(name="UVMap")
    return PM.link(bpy.data.objects.new(name, me))


def outermost(tree, origin, d, reach, layer=0.025):
    """Distance from `origin` along `d` to the outermost surface within `reach` (the layers of
    one garment, not a neighbour's), or None."""
    far, t = None, 0.0
    while t < reach:
        hit = tree.ray_cast(Vector(origin + d * t), Vector(d), reach - t)
        if hit[0] is None or (far is not None and hit[3] > layer):
            break
        t += hit[3] + 1e-4
        far = t
    return far


def chest_rig(role, rig, top, cfg):
    """An open chest rig over the hoodie: a padded panel across the belly with four pouches
    (flaps, a strap down each), a band round the back at the panel's height, two shoulder straps
    from the panel's top corners over the shoulders to the band at the back (an H), metal
    adjusters. Nothing on the back but the straps. Returns (rig, hardware)."""
    J = S.bone_heads(rig)
    tree, _ = S.bvh_of([top])
    nz = J["Neck"][2]
    zt, zb = nz - cfg.get("rig_top", 0.255), nz - cfg.get("rig_bottom", 0.405)
    half = cfg.get("rig_half", 0.15)
    off = 0.010
    yc = float(np.mean([J["Spine"][1], J["Spine1"][1], J["Spine2"][1]]))

    def front_y(x, z):
        hit = tree.ray_cast(Vector((x, yc - 1.0, z)), Vector((0, 1, 0)), 2.0)
        return hit[0].y if hit[0] is not None else yc - 0.12

    # The panel: a slab over the front, its outer face 1 cm off the hoodie, 1.4 cm thick.
    cols, rows = 14, 5
    G = np.zeros((rows, cols, 3))
    UV = np.zeros((rows, cols, 2))
    for r in range(rows):
        z = zb + (zt - zb) * r / (rows - 1)
        for c in range(cols):
            x = (c / (cols - 1) - 0.5) * 2 * half
            G[r, c] = (x, front_y(x, z) - off, z)
            UV[r, c] = (c / (cols - 1), r / (rows - 1))
    # the columns' depth: the frontmost of the column (a stiff panel, no dips)
    G[:, :, 1] = G[:, :, 1].min(0)[None, :]
    panel = PM.grid_object(f"{role}-rigpanel", G, UV)
    PM.recalc_normals(panel)
    if PM.vertex_normals(panel)[:, 1].mean() > 0:
        PM.recalc_normals(panel, inside=True)
    PM.solidify(panel, 0.014, offset=1.0)
    parts, hardware = [panel], []
    # Four pouches on it, each turned to the panel's face there.
    n = cfg.get("rig_pouches", 4)
    pw = 2 * half / n
    for i in range(n):
        x = (i + 0.5) * pw - half
        z = (zb + zt) / 2 - 0.006
        xa, xb = x - pw * 0.3, x + pw * 0.3
        ya, yb = front_y(xa, z), front_y(xb, z)
        tx = np.array([xb - xa, yb - ya, 0.0])
        tx /= np.linalg.norm(tx)
        nrm = np.array([tx[1], -tx[0], 0.0])  # outward (−y)
        if nrm[1] > 0:
            nrm = -nrm
        zax = np.array([0, 0, 1.0])
        depth = cfg.get("pouch_depth", 0.036)
        base_y = min(G[:, :, 1].min(), front_y(x, z) - off) - 0.014
        c0 = np.array([x, base_y, z])
        body = box(f"{role}-pouch{i}", c0 + nrm * depth / 2, tx, -nrm, zax, (pw * 0.86, depth, (zt - zb) * 0.84))
        flap = box(f"{role}-flap{i}", c0 + nrm * (depth / 2 + 0.002) + zax * (zt - zb) * 0.3, tx, -nrm, zax,
                   (pw * 0.92, depth + 0.012, (zt - zb) * 0.3))
        tab = box(f"{role}-tab{i}", c0 + nrm * (depth + 0.008) + zax * (zt - zb) * 0.12, tx, -nrm, zax,
                  (0.016, 0.004, (zt - zb) * 0.32))
        parts += [body, flap, tab]
        hardware.append(box(f"{role}-snap{i}", c0 + nrm * (depth + 0.011) + zax * (zt - zb) * 0.0, tx, -nrm, zax,
                            (0.02, 0.005, 0.014)))
    # The band round the back, at the panel's middle (under the panel in front).
    zm = (zb + zt) / 2
    C = np.array([0.0, yc, zm])
    rad = []
    seg = 28
    for k in range(seg):
        a = 2 * math.pi * k / seg
        # (in ring()'s own angle: from +x toward +y; measured from the front instead, each
        # radius went a quarter turn round and the band stood off the back)
        d = np.array([math.cos(a), math.sin(a), 0.0])
        far = outermost(tree, C, d, 0.4)
        rad.append((far if far is not None else 0.14) + 0.006)
    parts.append(ring(f"{role}-rigband", C, np.array([0, 0, 1.0]), np.convolve(np.pad(rad, 1, mode="wrap"), np.ones(3) / 3, "valid"),
                      0.034, 0.004, seg=seg))
    # Shoulder straps: up from the panel's corners, over the shoulder, down the back to the band.
    sw = cfg.get("strap_width", 0.045)
    for s in (-1, 1):
        xs = s * cfg.get("strap_x", 0.105)
        path = []
        zc = J["Spine2"][2]
        for z in np.linspace(zt - 0.01, zc, 5):  # the front
            path.append(np.array([xs, front_y(xs, z) - 0.006, z]))
        Cs = np.array([xs, (J["Neck"][1] + J["Spine2"][1]) / 2, zc])
        for th in np.linspace(0, math.pi, 13)[1:-1]:  # over the shoulder
            d = np.array([0.0, -math.cos(th), math.sin(th)])
            far = outermost(tree, Cs, d, 0.3)
            path.append(Cs + d * ((far if far is not None else 0.12) + 0.006))
        for z in np.linspace(zc, zm, 5):  # the back
            hit = tree.ray_cast(Vector((xs, yc + 1.0, z)), Vector((0, -1, 0)), 2.0)
            y = hit[0].y if hit[0] is not None else yc + 0.12
            path.append(np.array([xs, y + 0.006, z]))
        path = np.array(path)
        # (a strap lies smooth: its path relaxed, its ends kept)
        for _ in range(3):
            path[1:-1] = 0.5 * path[1:-1] + 0.25 * (path[:-2] + path[2:])
        Gs = np.zeros((len(path), 2, 3))
        UVs = np.zeros((len(path), 2, 2))
        L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
        for i, p in enumerate(path):
            Gs[i, 0] = p - np.array([sw / 2, 0, 0])
            Gs[i, 1] = p + np.array([sw / 2, 0, 0])
            UVs[i, :, 0] = (0, 1)
            UVs[i, :, 1] = L[i] / L[-1]
        st = PM.grid_object(f"{role}-rigstrap{s}", Gs, UVs)
        PM.recalc_normals(st)
        cen = np.array([0, J["Spine2"][1], J["Spine2"][2]])
        if (PM.vertex_normals(st) * (S.verts(st) - [xs, cen[1], cen[2]])).sum(1).mean() < 0:
            PM.recalc_normals(st, inside=True)
        PM.solidify(st, 0.004, offset=1.0)
        parts.append(st)
        # an adjuster buckle on the strap's front
        p = path[2]
        hardware.append(box(f"{role}-adjuster{s}", p + np.array([0, -0.006, 0]), np.array([1.0, 0, 0]),
                            np.array([0, 1.0, 0]), np.array([0, 0, 1.0]), (sw + 0.006, 0.006, 0.022)))
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    rig_o = bpy.context.view_layer.objects.active
    rig_o.name = f"{role}-chestrig"
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    for o in hardware:
        o.select_set(True)
    bpy.context.view_layer.objects.active = hardware[0]
    bpy.ops.object.join()
    hw = bpy.context.view_layer.objects.active
    hw.name = f"{role}-righardware"
    PM.planar_uv(hw)
    return rig_o, hw


# ---- textures ------------------------------------------------------------------------------

# The gear cell: flat bands (each part's UVs squeezed into one): black webbing and gloves,
# the sunglasses' gloss black, purple (rolled cuffs, straps), brushed metal (buckle), white cord.
GEAR_BANDS = {"black": (0.0, 0.0, 1.0, 0.35), "lens": (0.0, 0.4, 1.0, 0.5), "purple": (0.0, 0.55, 1.0, 0.7),
              "metal": (0.0, 0.75, 1.0, 0.85), "white": (0.0, 0.9, 1.0, 1.0)}
GEAR_LOOK = {"black": ("black", 0.08, 0.7, 0.0), "lens": ("#0B0B10", 0.0, 0.12, 0.0),
             "purple": ("purple", 0.06, 0.75, 0.0), "metal": ("#9A9CA6", 0.12, 0.35, 1.0),
             "white": ("white", 0.04, 0.8, 0.0)}
# The decals cell's quarters (each patch's UVs fill its own): the chest mark (white on the
# hoodie's purple), the vest's back mark (in colour on black), the shoulder chevrons, the knee
# pads' mark (in colour on black).
DECALS = {"chest": (0.0, 0.5, 0.5, 1.0), "back": (0.5, 0.5, 1.0, 1.0),
          "chevron": (0.0, 0.0, 0.5, 0.5), "knee": (0.5, 0.0, 1.0, 0.5)}
# Each patch's size on the body (w, h, metres): the picture is drawn for it, not stretched.
PATCH = {"chest": (0.11, 0.06), "back": (0.18, 0.1), "chevron": (0.12, 0.1), "knee": (0.12, 0.16)}


def sub(box, inner):
    """inner (u0, v0, u1, v1 of box) as a box of box's parent."""
    u0, v0, u1, v1 = box
    a0, b0, a1, b1 = inner
    return (u0 + (u1 - u0) * a0, v0 + (v1 - v0) * b0, u0 + (u1 - u0) * a1, v0 + (v1 - v0) * b1)


def gear_maps(cfg, size=256):
    pal = cfg["palette"]
    rng = np.random.default_rng(8)
    rgb = np.zeros((size, size, 3), np.float32) + hexrgb(pal["black"])
    rough = np.full((size, size, 3), 0.7, np.float32)
    metal = np.zeros((size, size, 3), np.float32)
    for k, (u0, v0, u1, v1) in GEAR_BANDS.items():
        col, noise, r, m = GEAR_LOOK[k]
        col = hexrgb(pal.get(col, col))
        # bands padded into their gaps (no bleed of a neighbour at a mip's edge)
        y0, y1 = max(0, int((1 - v1) * size) - 3), min(size, int((1 - v0) * size) + 3)
        n = rng.random((y1 - y0, size)).astype(np.float32)
        rgb[y0:y1] = col * (1 - noise + 2 * noise * n[..., None])
        rough[y0:y1] = r
        metal[y0:y1] = m
    return {"color": np.clip(rgb, 0, 1), "rough": rough, "metal": metal}


def decals_texture(cfg, size=1024):
    """The decals cell (its quarters, DECALS), each drawn so it reads undistorted on its patch."""
    pal = cfg["palette"]
    rgb = np.zeros((size, size, 3), np.float32)

    def quarter(k):
        u0, v0, u1, v1 = DECALS[k]
        return int(u0 * size), int((1 - v1) * size), int(u1 * size), int((1 - v0) * size)

    def put(k, img, fill=0.82):
        """`img` into quarter k, so on the patch (PATCH[k]) it keeps its own aspect."""
        x0, y0, x1, y1 = quarter(k)
        pw, ph = PATCH[k]
        qw, qh = x1 - x0, y1 - y0
        # on the patch: 1 px of the quarter is pw/qw m across, ph/qh m up
        a_img = img.width / img.height
        w_m = min(pw * fill, ph * fill * a_img)
        h_m = w_m / a_img
        w_px, h_px = w_m / pw * qw, h_m / ph * qh
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        stamp(rgb, img, (cx - w_px / 2, cy - h_px / 2, cx + w_px / 2, cy + h_px / 2), keep_aspect=False)

    x0, y0, x1, y1 = quarter("chest")
    rgb[y0:y1, x0:x1] = hexrgb(pal["purple"])
    put("chest", pvp_mark(mono=True), 0.9)
    for k in ("back", "knee"):
        x0, y0, x1, y1 = quarter(k)
        rgb[y0:y1, x0:x1] = hexrgb(pal["black"])
        put(k, pvp_mark(), 0.8 if k == "back" else 0.62)
    # Shoulder graphic: two chevrons (white over bright purple) on the hoodie's purple.
    x0, y0, x1, y1 = quarter("chevron")
    rgb[y0:y1, x0:x1] = hexrgb(pal["purple"])
    W, Hh = x1 - x0, y1 - y0
    im = Image.new("RGBA", (W, Hh), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # bold, as on the concept's sleeves: a broad white chevron over a bright purple one
    for k, col in enumerate(((241, 239, 247, 255), (166, 77, 255, 255))):
        yy = Hh * (0.08 + 0.4 * k)
        d.polygon([(0, yy), (W * 0.5, yy + Hh * 0.24), (W, yy), (W, yy + Hh * 0.24),
                   (W * 0.5, yy + Hh * 0.48), (0, yy + Hh * 0.24)], fill=col)
    stamp(rgb, im, (x0, y0, x1, y1), keep_aspect=False)
    return np.clip(rgb, 0, 1)


def toon_fabric(src_rgb, col, contrast=0.8, lift=0.0):
    """A cartoon fabric from a photo texture: the source's light and dark softened (a smooth,
    sculpted cloth rather than a scan), in `col`."""
    L = 0.2126 * src_rgb[..., 0] + 0.7152 * src_rgb[..., 1] + 0.0722 * src_rgb[..., 2]
    m = max(float(L[L > 0.02].mean()) if (L > 0.02).any() else 0.4, 1e-3)
    k = np.clip((L / m) ** contrast, 0.7, 1.25)
    im = Image.fromarray((np.clip(k / 1.3, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5))
    k = np.asarray(im).astype(np.float32) / 255 * 1.3
    return np.clip(hexrgb(col)[None, None, :] * k[..., None] + lift, 0, 1)


def camo(rgb, col, seed=12, amount=0.9):
    """A dark purple camouflage over `rgb`: two layers of soft-edged blobs (thresholded smooth
    noise), the larger in a deep purple, the smaller in `col`; the cloth's shading kept."""
    h, w = rgb.shape[:2]
    rng = np.random.default_rng(seed)

    def noise(n):
        a = rng.random((n, n)).astype(np.float32)
        return np.asarray(Image.fromarray((a * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)).astype(np.float32) / 255

    shade = rgb.mean(-1, keepdims=True) / max(rgb.mean(), 1e-3)
    m1 = np.clip(((0.75 * noise(22) + 0.25 * noise(50)) - 0.57) / 0.04, 0, 1) * amount
    m2 = np.clip(((0.7 * noise(26) + 0.3 * noise(60)) - 0.62) / 0.04, 0, 1) * amount
    deep = hexrgb(col) * 0.34
    out = rgb * (1 - m1[..., None]) + deep[None, None, :] * shade * m1[..., None]
    return out * (1 - m2[..., None]) + hexrgb(col)[None, None, :] * 0.5 * shade * m2[..., None]


# ---- sneakers ------------------------------------------------------------------------------

# Alexei Ostapenko's "Futuristic High Top" (CC BY), one shoe of its pair: its parts each take a
# flat colour band of the boots cell (purple upper, white sole and heel cup, black collar, heel
# counter and strap); the tongue carries the PvP mark (a planar projection from the front).
SHOE_BANDS = {"purple": (0.0, 0.8, 1.0, 1.0), "white": (0.0, 0.55, 1.0, 0.75), "black": (0.0, 0.3, 1.0, 0.5),
              "tongue": (0.2, 0.0, 0.8, 0.25)}
SHOE_PARTS = {"Shoe": ("purple", 640), "Sole": ("white", 220), "Heel Cup": ("white", 70),
              "Collar": ("black", 110), "Heel Counter": ("black", 80), "Strap": ("black", 110),
              "Tongue": ("tongue", 100)}


def sneaker_source(cfg):
    """One sneaker as one mesh (cm, as the boot source): its parts thinned to SHOE_PARTS' budgets,
    their UVs into SHOE_BANDS. Records the tongue's width over height in cfg["_tongue_wh"]."""
    objs = S.bake_world(S.import_gltf(src("sneakers", "scene.gltf")))
    parts = [o for o in objs if o.type == "MESH" and ".001" not in o.name and "Ground" not in o.name]
    for o in objs:
        if o not in parts:
            bpy.data.objects.remove(o)
    P = np.concatenate([S.verts(o) for o in parts])
    shaft = P[P[:, 2] > np.percentile(P[:, 2], 75)]
    toe_neg_y = shaft[:, 1].mean() > P[:, 1].mean()  # the heel (under the shaft) at +y
    for o in parts:
        key = o.name.split("_")[0]
        band, faces = SHOE_PARTS.get(key, ("black", 150))
        PM.weld(o, 1e-3)
        PM.decimate(o, faces)
        PM.clean(o)
        Q = S.verts(o)
        lo, hi = Q.min(0), Q.max(0)
        PM.planar_uv(o, 0, 2)
        if band == "tongue":
            if not toe_neg_y:  # seen from the toe the mark reads left to right
                uv = o.data.uv_layers.active.data
                for d in uv:
                    d.uv = (1 - d.uv[0], d.uv[1])
            cfg["_tongue_wh"] = float((hi[0] - lo[0]) / max(hi[2] - lo[2], 1e-6))
        uv_into(o, SHOE_BANDS[band] if band == "tongue" else sub(SHOE_BANDS[band], (0.05, 0.15, 0.95, 0.85)))
        for p in o.data.polygons:
            p.use_smooth = True
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = "sneaker"
    return o


def unmirror_tongue(o):
    """The right shoe is the left one mirrored: its tongue's mark turned back to read."""
    u0, v0, u1, v1 = SHOE_BANDS["tongue"]
    uv = o.data.uv_layers.active.data
    for d in uv:
        u, v = d.uv
        if u0 - 1e-6 <= u <= u1 + 1e-6 and v0 - 1e-6 <= v <= v1 + 1e-6:
            d.uv = (u0 + u1 - u, v)


def boots_texture(cfg, size=512):
    pal = cfg["palette"]
    rng = np.random.default_rng(14)
    rgb = np.zeros((size, size, 3), np.float32) + hexrgb(pal["black"])
    for k, col in (("purple", pal["purple"]), ("white", pal["white"]), ("black", pal["black"]),
                   ("tongue", pal["black"])):
        u0, v0, u1, v1 = SHOE_BANDS[k]
        x0, x1 = int(u0 * size), int(u1 * size)
        y0, y1 = int((1 - v1) * size), int((1 - v0) * size)
        n = rng.random((y1 - y0, x1 - x0)).astype(np.float32)
        rgb[y0:y1, x0:x1] = hexrgb(col) * (0.96 + 0.08 * n[..., None])
    # The mark on the tongue, drawn for the tongue's own proportions.
    u0, v0, u1, v1 = SHOE_BANDS["tongue"]
    x0, x1 = u0 * size, u1 * size
    y0, y1 = (1 - v1) * size, (1 - v0) * size
    mark = pvp_mark()
    wh = cfg.get("_tongue_wh", 0.6)
    # on the tongue 1 px across is wh/(x1-x0) of its height per 1/(y1-y0) px up
    a_img = mark.width / mark.height
    w_frac = min(0.78, 0.5 * a_img / wh)  # of the tongue's width
    h_frac = w_frac * wh / a_img
    cx, cy = (x0 + x1) / 2, y0 + (y1 - y0) * 0.38
    w_px, h_px = w_frac * (x1 - x0), h_frac * (y1 - y0)
    stamp(rgb, mark, (cx - w_px / 2, cy - h_px / 2, cx + w_px / 2, cy + h_px / 2), keep_aspect=False)
    return np.clip(rgb, 0, 1)


# ---- painting ------------------------------------------------------------------------------


def paint_garments(atlas, T):
    """The Neon Maverick's cloth (skintex.paint_garments for this skin): the hoodie and its
    ribbing as baked (neon_parts), the trousers black with a purple camouflage from the Gorka's
    own (softened, cartoon), the sneakers' flat colours with the mark. (No vest: his chest rig
    is baked per rig, neon_parts.)"""
    c = atlas.cfg
    pal = c["palette"]
    n = 1024
    for cell in ("shirt", "rib"):
        m = atlas.baked[cell]
        atlas.paste(cell, color=m["color"], normal=m.get("normal"), rough=m["rough"][..., 0])
        atlas.done.add(cell)
    tr = T.load_rgb(src("gorka", "textures", "Material_16_diffuse.png"), n)
    col = camo(toon_fabric(tr, pal["black"], contrast=0.9), pal["purple_dark"])
    nor = T.load_rgb(src("gorka", "textures", "Material_16_normal.png"), 512)
    atlas.paste("trousers", color=col, normal=T.soften_normal(nor, 0.6), rough=0.88)
    atlas.done.add("trousers")
    atlas.paste("boots", color=boots_texture(c), rough=0.62)
    atlas.done.add("boots")


def forearm_texture(cfg, w=1024, h=512, seed=6):
    """The first-person bare forearm (fitted-rifle-hands.ts UVs: u round the arm, 0.5 toward the
    camera; v from the wrist, 0, to the elbow, 1): his cartoon skin, soft and warm, with a little
    tone toward the sides; the purple rolled sleeve's edge at the elbow; a purple wrist band
    over the glove's cuff."""
    pal = cfg["palette"]
    rng = np.random.default_rng(seed)

    def noise(n, k):
        a = rng.random((n, n * 2)).astype(np.float32)
        return np.asarray(Image.fromarray((a * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)).astype(np.float32) / 255 * k

    u = np.linspace(0, 1, w, dtype=np.float32)[None, :]
    v = np.linspace(1, 0, h, dtype=np.float32)[:, None]  # top row: the elbow
    side = np.abs(u - 0.5) * 2  # 0 toward the camera, 1 underneath
    skin, dark = hexrgb(pal["skin"]), hexrgb(pal["skin_dark"])
    t = np.clip(0.45 * side ** 1.5 + noise(5, 0.12) - 0.06, 0, 1)
    rgb = skin[None, None, :] * (1 - t[..., None]) + dark[None, None, :] * t[..., None]
    rgb = rgb * (0.97 + noise(30, 0.05)[..., None])
    # A soft highlight along the top of the forearm (the cartoon's rounded light).
    rgb = rgb + (0.07 * np.exp(-((u - 0.5) / 0.12) ** 2) * (0.6 + 0.4 * v))[..., None]
    # The rolled sleeve's edge at the elbow: purple, a fold line, a shadow under it.
    cuff = (v > 0.86).astype(np.float32)
    fold = np.exp(-((v - 0.93) / 0.012) ** 2)
    sleeve = hexrgb(pal["purple"])[None, None, :] * (0.9 + 0.15 * noise(12, 1.0)[..., None]) * (1 - 0.35 * fold[..., None])
    shadow = np.clip((0.86 - v) / 0.05, 0, 1)
    rgb = rgb * (0.72 + 0.28 * shadow[..., None])
    rgb = rgb * (1 - cuff[..., None]) + sleeve * cuff[..., None]
    # The wrist band: black with a purple stripe.
    band = (v < 0.075).astype(np.float32)
    stripe = ((v > 0.03) & (v < 0.045)).astype(np.float32)
    bcol = hexrgb(pal["black"]) * (1 - stripe[..., None]) + hexrgb(pal["purple"]) * stripe[..., None]
    rgb = rgb * (1 - band[..., None]) + bcol * band[..., None]
    return Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8))

