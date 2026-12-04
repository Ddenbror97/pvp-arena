"""
The Champion's textures (champion.py): one atlas (2048 colour / 1024 normal / 512 metal-rough).
Every part's UVs are rastered to its bind-space positions, so the paint is placed on the body in 3D
(as Mad Joker's, mad_joker_tex).

  face      the bust's own maps (dark brown skin, short hair); two old scars (over his left brow,
            across his right cheekbone), the beard's shadow round its edge, a sheen of sweat
  body/arm/leg  the fighter's skin maps re-toned to the bust's dark brown (his own pores and
            shading kept), the tattoos (lions, crowns, laurels, ornamental bands: original, drawn
            here), the hand wraps' shadow at their edges
  beard     dense black hair, strands running down
  robe      black satin (a tone-on-tone damask), gold borders down the front, round the hem and
            the sleeves with laurel garlands embroidered in them, a crowned lion on each sleeve,
            on the back the crown, the laurel wreath, THE CHAMPION and a pair of gloves, and two
            great laurel branches over the skirt; the hood's opening bordered with laurels; the
            inside a dark lining, the cut edges gold
  trunks    black satin, gold stripes and a laurel garland down each side, gold hems, a black
            waistband piped in gold, a gold crown on the left leg
  belt      black leather with gold stitching and studs; polished and engraved gold plates; the
            lion, the crown and the wreath in their own maps turned to gold; red stones
  wraps     off-white cotton, overlapping turns, frayed edges, grime and a few faint red marks
  boots     black leather, gold laces and eyelets, a gold sole edge and toe piping, a gold lion
            on each outer side
  chain     polished gold, twisted links; the fringe gold strands
"""
import math
import os

import bpy
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

import skinlib as S
import skintex as T
import sakura_design as D
import sakura_geo as G
import champion_design as CD
from sakura_tex import (raster, dilate, load, flat_normal, height_to_normal, blend, rng_noise, noise3, stroke,
                        smooth01)

U = 1 / 8
CELLS = {
    "face": (0, 5 * U, 3 * U, 1), "robe": (3 * U, 4 * U, 7 * U, 1), "body": (0, 2 * U, 3 * U, 5 * U),
    "arm": (3 * U, U, 6 * U, 4 * U), "leg": (6 * U, 2 * U, 1, 4 * U), "trunks": (0, 0, 2 * U, 2 * U),
    "beard": (7 * U, 7 * U, 1, 1), "wraps": (7 * U, 6 * U, 1, 7 * U), "boots": (7 * U, 5 * U, 1, 6 * U),
    "lion": (7 * U, 4 * U, 1, 5 * U), "gold": (6 * U, U, 7 * U, 2 * U), "leather": (7 * U, U, 1, 2 * U),
    "fringe": (2 * U, U, 3 * U, 2 * U), "crown": (2 * U, 0, 3 * U, U), "chain": (3 * U, 0, 4 * U, U),
    "lining": (4 * U, U / 2, 4.5 * U, U), "bridge": (4.5 * U, U / 2, 5 * U, U), "eye": (4 * U, 0, 4.5 * U, U / 2),
    "gem": (4.5 * U, 0, 5 * U, U / 2), "laurel": (5 * U, 0, 6 * U, U), "plate": (6 * U, 0, 7 * U, U),
    "spare": (7 * U, 0, 1, U),
}
SKIN = np.array([0.30, 0.18, 0.12], np.float32)  # re-measured from the bust's map in build()
INK = np.array([0.035, 0.035, 0.05], np.float32)
GOLD = np.array([0.95, 0.70, 0.30], np.float32)
GOLD_DARK = np.array([0.45, 0.28, 0.08], np.float32)
SATIN = np.array([0.018, 0.017, 0.02], np.float32)
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def uv_into(o, cell, face_mask=None, inset=3 / 2048):
    u0, v0, u1, v1 = CELLS[cell]
    uv = o.data.uv_layers.active.data
    a = np.empty(len(uv) * 2)
    uv.foreach_get("uv", a)
    a = a.reshape(-1, 2)
    if face_mask is None:
        sel = np.ones(len(a), bool)
    else:
        sel = np.zeros(len(a), bool)
        for fi, p in enumerate(o.data.polygons):
            if face_mask[fi]:
                sel[list(p.loop_indices)] = True
    t = np.clip(a[sel], 0, 1)
    a[sel, 0] = u0 + inset + t[:, 0] * (u1 - u0 - 2 * inset)
    a[sel, 1] = v0 + inset + t[:, 1] * (v1 - v0 - 2 * inset)
    uv.foreach_set("uv", a.ravel())


def smart_uv(objs, face_masks=None, margin=0.01):
    """Smart UV projection of the selected faces of one or more objects, packed together into
    0..1 (multi-object edit mode)."""
    objs = list(objs)
    bpy.ops.object.select_all(action="DESELECT")
    # Face select mode, the vertices' and edges' flags matching the faces' (edit mode would
    # otherwise rebuild the face selection from the vertices: every face).
    bpy.context.tool_settings.mesh_select_mode = (False, False, True)
    for k, o in enumerate(objs):
        o.select_set(True)
        me = o.data
        m = face_masks[k] if face_masks is not None else None
        fs = np.ones(len(me.polygons), bool) if m is None else np.asarray(m, bool)
        me.polygons.foreach_set("select", fs)
        vs = np.zeros(len(me.vertices), bool)
        es = np.zeros(len(me.edges), bool)
        for i in np.nonzero(fs)[0]:
            p = me.polygons[int(i)]
            vs[list(p.vertices)] = True
            es[list(p.edge_keys and [me.loops[li].edge_index for li in p.loop_indices])] = True
        me.vertices.foreach_set("select", vs)
        me.edges.foreach_set("select", es)
        me.update()
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


def slots(o):
    idx = np.empty(len(o.data.polygons), int)
    o.data.polygons.foreach_get("material_index", idx)
    return idx


# ---- artwork drawn here (white on black masks) ----------------------------------------------------

def leaf(draw, cx, cy, length, width, ang, fill=255):
    """A laurel leaf: a pointed ellipse from its base (cx, cy) along `ang` (radians)."""
    pts = []
    for k in range(21):
        t = k / 20
        x = t * length
        y = width / 2 * math.sin(math.pi * t) ** 0.8
        pts.append((x, y))
    pts += [(x, -y) for x, y in reversed(pts)]
    ca, sa = math.cos(ang), math.sin(ang)
    draw.polygon([(cx + x * ca - y * sa, cy + x * sa + y * ca) for x, y in pts], fill=fill)


def laurel_branch(draw, pts, size, fill=255, stem=None):
    """Leaves in pairs along a polyline (image pixels), the tip a single leaf, growing smaller."""
    pts = np.asarray(pts, float)
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    s = np.r_[0, np.cumsum(seg)]
    L = s[-1]
    draw.line([tuple(p) for p in pts], fill=fill, width=max(2, int(size * 0.12)) if stem is None else stem)
    n = max(3, int(L / (size * 0.55)))
    for k in range(n):
        t = (k + 0.5) / n
        x = np.interp(t * L, s, pts[:, 0])
        y = np.interp(t * L, s, pts[:, 1])
        i = min(np.searchsorted(s, t * L), len(pts) - 1)
        d = pts[i] - pts[max(i - 1, 0)]
        a = math.atan2(d[1], d[0])
        k_size = size * (1.0 - 0.35 * t)
        for side in (1, -1):
            leaf(draw, x, y, k_size, k_size * 0.38, a + side * 0.62, fill)
    d = pts[-1] - pts[-2]
    leaf(draw, pts[-1][0], pts[-1][1], size * 0.6, size * 0.24, math.atan2(d[1], d[0]), fill)


def crown_shape(draw, cx, cy, w, h, fill=255, jewels=0):
    """An original five-pointed crown: a band, five points with balls, an arch of jewels."""
    band_h = h * 0.26
    x0, x1 = cx - w / 2, cx + w / 2
    yb = cy + h / 2
    draw.rectangle([x0, yb - band_h, x1, yb], fill=fill)
    pts = [(x0, yb - band_h)]
    for k in range(5):
        px = x0 + w * (k / 4)
        top = cy - h / 2 + (0.0 if k in (0, 2, 4) else h * 0.18)
        if k:
            pts.append((px - w / 8, yb - band_h - h * 0.22))
        pts.append((px, top + h * 0.12))
    pts.append((x1, yb - band_h))
    draw.polygon(pts, fill=fill)
    for k in range(5):
        px = x0 + w * (k / 4)
        top = cy - h / 2 + (0.0 if k in (0, 2, 4) else h * 0.18)
        r = w * 0.045
        draw.ellipse([px - r, top - r + h * 0.06, px + r, top + r + h * 0.06], fill=fill)
    if jewels:
        for k in range(3):
            px = cx + (k - 1) * w * 0.3
            r = band_h * 0.28
            draw.ellipse([px - r, yb - band_h / 2 - r, px + r, yb - band_h / 2 + r], fill=jewels)


def glove_shape(draw, cx, cy, s, mirror=1, fill=255):
    """A boxing glove (front view): the rounded fist, the thumb on its inner side cut out by a
    thin line, the knuckle seam, the cuff and its seam, the lace hanging from it."""
    lw = max(2, int(s * 0.05))
    draw.rounded_rectangle([cx - s * 0.42, cy - s * 0.62, cx + s * 0.42, cy + s * 0.28], radius=int(s * 0.38), fill=fill)
    tx = cx - mirror * s * 0.36
    draw.ellipse([tx - s * 0.17, cy - s * 0.3, tx + s * 0.17, cy + s * 0.26], fill=0)
    draw.ellipse([tx - s * 0.12, cy - s * 0.25, tx + s * 0.12, cy + s * 0.21], fill=fill)
    draw.arc([cx - s * 0.34, cy - s * 0.58, cx + s * 0.34, cy - s * 0.02], 200, 340, fill=0, width=lw)
    draw.rectangle([cx - s * 0.36, cy + s * 0.3, cx + s * 0.36, cy + s * 0.72], fill=fill)
    draw.line([cx - s * 0.36, cy + s * 0.36, cx + s * 0.36, cy + s * 0.36], fill=0, width=lw)
    draw.line([cx + mirror * s * 0.1, cy + s * 0.72, cx + mirror * s * 0.3, cy + s * 0.98], fill=fill, width=lw + 1)


# The back's artwork: under the hood's lowest point (z 1.50) down to the skirt's waist seam.
BACK = (-0.21, 0.21, 1.15, 1.49)


def back_art(width=1024):
    """The robe's back (BACK: x, z in metres): the crown, the laurel wreath round THE CHAMPION
    and a pair of boxing gloves inside it. Gold mask in [0, 1], drawn as seen from behind."""
    x0, x1, z0, z1 = BACK
    height = int(round(width * (z1 - z0) / (x1 - x0)))
    im = Image.new("L", (width, height), 0)
    d = ImageDraw.Draw(im)
    s = width / 1024
    crown_shape(d, 512 * s, 92 * s, 210 * s, 118 * s, 255, jewels=0)
    f1 = ImageFont.truetype(FONT, int(72 * s))
    f2 = ImageFont.truetype(FONT, int(132 * s))
    for text, f, y in (("THE", f1, 168), ("CHAMPION", f2, 238)):
        w = d.textlength(text, font=f)
        sx = min(1.0, 780 * s / w)
        tmp = Image.new("L", (int(w) + 20, int(f.size * 1.4)), 0)
        ImageDraw.Draw(tmp).text((10, 0), text, font=f, fill=255)
        tmp = tmp.resize((max(1, int(tmp.width * sx)), tmp.height), Image.LANCZOS)
        im.paste(255, (int(512 * s - tmp.width / 2), int(y * s)), tmp)
    # The wreath: two branches from the bottom centre up round the words, open at the top.
    for side in (1, -1):
        pts = []
        for k in range(15):
            a = math.radians(-80 + k * 10)
            pts.append((512 * s + side * 445 * s * math.cos(a), 360 * s - 330 * s * math.sin(a)))
        laurel_branch(d, pts, 70 * s, 255)
    glove_shape(d, 448 * s, 500 * s, 100 * s, 1)
    glove_shape(d, 576 * s, 500 * s, 100 * s, -1)
    return np.asarray(im).astype(np.float32) / 255


def skirt_art(size=1024):
    """The skirt's back (x -0.27..0.27 m, z 0.47..1.01 m): two great laurel branches meeting under
    a small crown."""
    im = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(im)
    s = size / 1024
    for side in (1, -1):
        pts = []
        for k in range(16):
            a = math.radians(-80 + k * 10)
            pts.append((512 * s + side * 400 * s * math.cos(a), 600 * s - 360 * s * math.sin(a)))
        laurel_branch(d, pts, 110 * s, 255)
    crown_shape(d, 512 * s, 180 * s, 170 * s, 100 * s, 255)
    return np.asarray(im).astype(np.float32) / 255


def project_planar(pos, nrm, mask, img, x0, x1, z0, z1, facing):
    """A mask image laid on the texels whose normal faces `facing` (+1 back, -1 front), planar in
    x and z."""
    h, w = img.shape
    u = (pos[..., 0] - x0) / (x1 - x0)
    if facing > 0:
        u = 1 - u  # seen from behind, his left is on the viewer's right
    v = (z1 - pos[..., 2]) / (z1 - z0)
    ok = mask & (u >= 0) & (u < 1) & (v >= 0) & (v < 1) & (nrm[..., 1] * facing > 0.15)
    out = np.zeros(mask.shape, np.float32)
    xi = np.clip((u * (w - 1)).astype(int), 0, w - 1)
    yi = np.clip((v * (h - 1)).astype(int), 0, h - 1)
    out[ok] = img[yi[ok], xi[ok]]
    return out


# ---- relief images from the sourced sculptures (the lion, the crown) -----------------------------

def depth_image(o, size=256, axis=1):
    """A height map of an object seen from -y (its front): per pixel, how far forward its surface
    stands, 0 where nothing is. Returns (height in [0, 1], coverage)."""
    tree = G.bvh(o)
    from mathutils import Vector
    P = S.verts(o)
    lo, hi = P.min(0), P.max(0)
    span = max(hi[0] - lo[0], hi[2] - lo[2])
    cx, cz = (lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2
    H = np.zeros((size, size), np.float32)
    C = np.zeros((size, size), bool)
    for i in range(size):
        z = cz + span / 2 - (i + 0.5) / size * span
        for j in range(size):
            x = cx - span / 2 + (j + 0.5) / size * span
            hit = tree.ray_cast(Vector((x, lo[1] - 0.1, z)), Vector((0, 1, 0)), (hi[1] - lo[1]) + 0.2)
            if hit[0] is not None:
                H[i, j] = (hi[1] - hit[0].y) / max(hi[1] - lo[1], 1e-9)
                C[i, j] = True
    return H, C


def relief_gold(H, C, strength=6.0):
    """Gold colour and normal of a relief height map (lit from the top left)."""
    N = height_to_normal(H, strength)
    n = N * 2 - 1
    light = np.array([-0.4, 0.5, 0.77])
    lam = np.clip((n * light).sum(-1), 0, 1)
    col = GOLD_DARK[None, None] + (GOLD - GOLD_DARK)[None, None] * (0.25 + 0.85 * lam[..., None])
    return np.clip(col, 0, 1), N, C


def ink_from_relief(H, C):
    """A blackwork tattoo from a relief: ink in its hollows and along its edges, skin on its
    highlights (posterised)."""
    N = height_to_normal(H, 8.0) * 2 - 1
    light = np.array([-0.35, 0.45, 0.82])
    lam = np.clip((N * light).sum(-1), 0, 1)
    from scipy import ndimage
    edge = ndimage.binary_dilation(C, iterations=2) & ~ndimage.binary_erosion(C, iterations=2)
    ink = np.where(lam < 0.62, 1.0, np.where(lam < 0.8, 0.45, 0.0)) * C
    return np.clip(np.maximum(ink, edge * 1.0), 0, 1).astype(np.float32)


# ---- skin ----------------------------------------------------------------------------------------

def retone(col, mask, target):
    """The fighter's tan to the bust's dark brown: each texel's ratio to the map's mean kept (his
    pores, veins and shading), the mean moved to `target`, a little less contrast."""
    m = col[mask].mean(0) if mask.any() else col.reshape(-1, 3).mean(0)
    rel = col / np.maximum(m, 1e-3)
    rel = 1 + (rel - 1) * 0.8
    return np.clip(rel * target, 0, 1)


def limb_coords(pos, a, b):
    """Per texel: t along the segment a->b (0..1) and the angle round it (degrees, 0 = the limb's
    outer side for an arm or the front for a leg)."""
    u = b - a
    L2 = u @ u
    t = ((pos - a) @ u) / L2
    foot = a + t[..., None] * u
    r = pos - foot
    un = u / math.sqrt(L2)
    ref = np.array([0, -1.0, 0])
    e1 = ref - (ref @ un) * un
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(un, e1)
    ang = np.degrees(np.arctan2(r @ e2, r @ e1))
    return t, ang


def tattoo_art():
    """The tattoo sheets (white = ink), each wrapped round a limb: (sheet, t0, t1, angle centre,
    angle span). Drawn here; the lion is the lion sculpture's own relief in blackwork."""
    sheets = {}
    # Forearm (both): a laurel garland spiralling up, a band of diamonds at the elbow.
    im = Image.new("L", (512, 768), 0)
    d = ImageDraw.Draw(im)
    pts = [(256 + 150 * math.sin(k * 0.32), 740 - k * 26) for k in range(28)]
    laurel_branch(d, pts, 64, 255)
    for k in range(9):
        x = k * 64
        d.polygon([(x, 40), (x + 32, 10), (x + 64, 40), (x + 32, 70)], outline=255, width=6)
    d.line([(0, 82), (512, 82)], fill=255, width=6)
    sheets["forearm"] = np.asarray(im).astype(np.float32) / 255
    # Calf: a crown over two crossed laurel sprigs; a band of chevrons above the boot.
    im = Image.new("L", (512, 768), 0)
    d = ImageDraw.Draw(im)
    crown_shape(d, 256, 220, 220, 140, 255)
    laurel_branch(d, [(120, 560), (190, 460), (250, 360)], 56, 255)
    laurel_branch(d, [(392, 560), (322, 460), (262, 360)], 56, 255)
    for k in range(9):
        x = k * 64
        d.line([(x, 700), (x + 32, 670), (x + 64, 700)], fill=255, width=7)
    sheets["calf"] = np.asarray(im).astype(np.float32) / 255
    # Thigh (above the knee, under the trunks' hems): an ornamental band.
    im = Image.new("L", (512, 256), 0)
    d = ImageDraw.Draw(im)
    for k in range(8):
        x = k * 64 + 32
        d.ellipse([x - 20, 108, x + 20, 148], outline=255, width=6)
        leaf(d, x + 22, 128, 40, 16, 0.0)
    d.line([(0, 80), (512, 80)], fill=255, width=6)
    d.line([(0, 176), (512, 176)], fill=255, width=6)
    sheets["thigh"] = np.asarray(im).astype(np.float32) / 255
    # Chest: laurel branches along the collarbones from a small crown at the sternum.
    im = Image.new("L", (1024, 512), 0)
    d = ImageDraw.Draw(im)
    crown_shape(d, 512, 150, 150, 92, 255)
    for side in (1, -1):
        pts = [(512 + side * (60 + k * 30), 240 - 70 * math.sin(k / 13 * math.pi * 0.7)) for k in range(14)]
        laurel_branch(d, pts, 58, 255)
    sheets["chest"] = np.asarray(im).astype(np.float32) / 255
    return sheets


def paint_skin_part(name, col, pos, nrm, mask, Lc, art, lion_ink):
    """Tattoos on the body, arms and legs (in place, in bind space)."""
    ink = np.zeros(mask.shape, np.float32)
    if name == "body":
        ink = np.maximum(ink, project_planar(pos, nrm, mask, art["chest"], -0.22, 0.22, 1.39, 1.61, -1))
    if name in ("arm", "body"):
        for side, sx in (("Left", 1), ("Right", -1)):
            e, w = Lc[side + "ForeArm"], Lc[side + "Hand"]
            t, ang = limb_coords(pos, e, w)
            own = mask & (pos[..., 0] * sx > abs(e[0]) - 0.05)
            sheet = art["forearm"]
            h, wd = sheet.shape
            v = (t - 0.08) / 0.62  # elbow 0 .. the wraps' edge 1
            u = (ang * sx + 180) / 360
            ok = own & (v >= 0) & (v < 1)
            ink[ok] = np.maximum(ink[ok], sheet[np.clip(((1 - v[ok]) * (h - 1)).astype(int), 0, h - 1),
                                                np.clip((u[ok] * (wd - 1)).astype(int), 0, wd - 1)])
            # The upper arm: the lion (left), the crown (right), on its outer side.
            a, e2 = Lc[side + "Arm"], Lc[side + "ForeArm"]
            t2, ang2 = limb_coords(pos, a, e2)
            own2 = mask & (pos[..., 0] * sx > abs(a[0]) - 0.03)
            img = lion_ink if side == "Left" else art["crown_ink"]
            hh, ww = img.shape
            uu = (ang2 * sx - 90 + 70) / 140
            vv = (t2 - 0.15) / 0.65
            ok = own2 & (uu >= 0) & (uu < 1) & (vv >= 0) & (vv < 1)
            ink[ok] = np.maximum(ink[ok], img[np.clip((vv[ok] * (hh - 1)).astype(int), 0, hh - 1),
                                              np.clip((uu[ok] * (ww - 1)).astype(int), 0, ww - 1)])
    if name in ("leg", "body"):
        for side, sx in (("Left", 1), ("Right", -1)):
            k, f = Lc[side + "Leg"], Lc[side + "Foot"]
            t, ang = limb_coords(pos, k, f)
            own = mask & (pos[..., 0] * sx > 0.0)
            sheet = art["calf"]
            h, wd = sheet.shape
            v = (t - 0.12) / 0.55
            u = ((ang + (35 if side == "Left" else -35)) * sx + 180) / 360
            ok = own & (v >= 0) & (v < 1) & (np.abs(u - 0.5) < 0.42)
            ink[ok] = np.maximum(ink[ok], sheet[np.clip((v[ok] * (h - 1)).astype(int), 0, h - 1),
                                                np.clip((u[ok] * (wd - 1)).astype(int), 0, wd - 1)])
            hip = Lc[side + "UpLeg"]
            t, ang = limb_coords(pos, hip, k)
            sheet = art["thigh"]
            h, wd = sheet.shape
            v = (t - 0.72) / 0.18
            u = (ang * sx + 180) / 360
            ok = own & (v >= 0) & (v < 1)
            ink[ok] = np.maximum(ink[ok], sheet[np.clip((v[ok] * (h - 1)).astype(int), 0, h - 1),
                                                np.clip((u[ok] * (wd - 1)).astype(int), 0, wd - 1)])
    # Ink sits in the skin: soft, a little blue-black, never solid.
    from scipy import ndimage
    ink = ndimage.gaussian_filter(ink, 0.6) * mask
    return blend(col, INK, ink * 0.82), ink


def paint_face(col, pos, nrm, mask, J):
    """Scars, the beard's shadow round its edge, sweat (lower roughness on the brow and cheeks)."""
    E, Cc = CD.head_centre(J)
    rough = np.full(mask.shape, 0.5, np.float32)
    # Stubble shadow where the beard meets the skin (and a little beyond it).
    f = CD.beard_field(pos.reshape(-1, 3), J).reshape(mask.shape)
    sh = smoothstep(-0.008, 0.002, f) * mask
    speck = np.clip(rng_noise(mask.shape, 2, 41) * 1.8 - 0.6, 0, 1)
    col = blend(col, [0.025, 0.02, 0.02], sh * (0.55 + 0.35 * speck))
    # Scars: lighter, slightly pink, raised a little.
    scars = np.zeros(mask.shape, np.float32)
    for path in ([E + [0.035, -0.045, 0.034], E + [0.022, -0.05, 0.02], E + [0.012, -0.052, 0.012]],
                 [E + [-0.052, -0.035, -0.012], E + [-0.04, -0.045, -0.024], E + [-0.028, -0.05, -0.03]]):
        scars = np.maximum(scars, stroke(pos, mask, np.array(path), 0.0011, 0.0006, soft=0.0005))
    col = blend(col, [0.38, 0.24, 0.2], scars * 0.75)
    # Sweat: the brow, the nose and the cheekbones glisten.
    brow = smoothstep(E[2] - 0.03, E[2] + 0.01, pos[..., 2]) * smoothstep(E[1] + 0.03, E[1] - 0.02, pos[..., 1])
    rough = rough - 0.16 * brow * mask
    return col, rough, scars


def many_noise(P, freq, seed=0, n=14):
    """Smooth 3D noise in about [-1, 1] from many randomly turned waves of nearby frequencies
    (noise3's four read as a weave on hair)."""
    r = np.random.default_rng(seed)
    out = np.zeros(P.shape[:-1], np.float32)
    for _ in range(n):
        d = r.normal(size=3)
        d /= np.linalg.norm(d)
        out += np.sin(P @ d * freq * r.uniform(0.7, 1.4) + r.uniform(0, 6.28)).astype(np.float32)
    return out / math.sqrt(n / 2) / 1.6


def paint_beard(pos, nrm, mask):
    h = pos.shape[0]
    P = pos.reshape(-1, 3)
    # Tight coils, not combed strands: clumps, ridged curls inside them, fine frizz (all
    # isotropic, so no lines run down the beard).
    clump = 0.5 + 0.5 * many_noise(P, 650, 51).reshape(mask.shape)
    curl = 0.5 + 0.5 * many_noise(P, 2300, 52).reshape(mask.shape)
    fine = 0.5 + 0.5 * many_noise(P, 5200, 54).reshape(mask.shape)
    Hh = 0.35 * clump + 0.4 * (1 - np.abs(2 * curl - 1)) + 0.25 * fine
    col = np.array([0.014, 0.012, 0.011], np.float32)[None, None] * (0.55 + 1.0 * Hh[..., None])
    grey = np.clip(rng_noise(mask.shape, 3, 53) * 3 - 2.6, 0, 1)
    col = blend(col, [0.09, 0.08, 0.075], grey * 0.5)
    return col, height_to_normal(Hh[::2, ::2] if h > 64 else Hh, 4.0), np.full(mask.shape, 0.7, np.float32)


# ---- robe ------------------------------------------------------------------------------------------

class Edges:
    """The robe's (or the hood's) edges as dense polylines with their arc length: per texel, the
    distance to the nearest edge, the arc length there and which edge it is."""

    def __init__(self, chains):
        from scipy.spatial import cKDTree
        pts, s, kind = [], [], []
        for P, k in chains:
            P = np.asarray(P, float)
            seg = np.linalg.norm(np.diff(P, axis=0), axis=1)
            n = np.maximum(1, (seg / 0.004).astype(int))
            Q, L = [], []
            acc = 0.0
            for i in range(len(P) - 1):
                for j in range(n[i]):
                    t = j / n[i]
                    Q.append(P[i] + (P[i + 1] - P[i]) * t)
                    L.append(acc + seg[i] * t)
                acc += seg[i]
            pts += Q
            s += L
            kind += [k] * len(Q)
        self.P = np.array(pts)
        self.s = np.array(s)
        self.kind = np.array(kind)
        self.kd = cKDTree(self.P)

    def query(self, pos):
        d, i = self.kd.query(pos.reshape(-1, 3))
        return d, self.s[i], self.kind[i]


def laurel_garland(s, d, dc, size=0.022):
    """A laurel garland along an edge: s the arc length, d the distance from the edge, the stem at
    dc. Returns coverage in [0, 1] (leaves and stem)."""
    step = size * 0.9
    cov = (np.abs(d - dc) < size * 0.05).astype(np.float32)
    k0 = np.floor(s / step)
    for dk in (-1, 0, 1):
        k = k0 + dk
        side = np.where(k % 2 == 0, 1.0, -1.0)
        ds = s - k * step
        dd = (d - dc) * side
        a = 0.62
        lx = ds * math.cos(a) + dd * math.sin(a)
        ly = -ds * math.sin(a) + dd * math.cos(a)
        L, W = size, size * 0.36
        x = lx / L
        inside = (x > 0) & (x < 1) & (np.abs(ly) < W / 2 * np.sin(np.pi * np.clip(x, 0, 1)) ** 0.8)
        cov = np.maximum(cov, inside.astype(np.float32))
    return cov


def embroidery(col, rough, metal, Hh, cov, pos, scale=1500):
    """Gold thread where `cov`: satin-stitched (fine ridges), raised, metallic."""
    P = pos.reshape(-1, 3)
    thread = (0.5 + 0.5 * np.sin(noise3(P, 40, 61).reshape(cov.shape) * 3 + (P @ np.array([0.7, 0.3, 0.65])).reshape(cov.shape) * scale))
    g = GOLD[None, None] * (0.72 + 0.28 * thread[..., None])
    col = blend(col, g, cov)
    rough = rough * (1 - cov) + (0.32 + 0.1 * thread) * cov
    metal = np.maximum(metal, cov * 0.95)
    Hh = Hh + cov * (0.6 + 0.25 * thread)
    return col, rough, metal, Hh


def damask(pos):
    """Tone-on-tone ornament woven in the satin (barely there: the light catches it)."""
    P = pos.reshape(-1, 3)
    a = np.sin(P[:, 0] * 160) * np.sin(P[:, 2] * 160) + np.sin((P[:, 0] + P[:, 2]) * 113) * 0.6
    return (np.clip(a, -1, 1).reshape(pos.shape[:-1]) > 0.55).astype(np.float32)


def paint_robe(pos, nrm, mask, edges, Lc, kind="robe", lion=None):
    """The robe's (or the hood's) outer face."""
    sh = mask.shape
    P = pos.reshape(-1, 3)
    dam = damask(pos)
    sheen = 0.5 + 0.5 * noise3(P, 18, 71).reshape(sh)
    col = SATIN[None, None] * (0.85 + 0.6 * sheen[..., None]) + dam[..., None] * 0.012
    rough = 0.34 + 0.08 * sheen - 0.08 * dam
    metal = np.zeros(sh, np.float32)
    Hh = dam * 0.15
    d, s, k = edges.query(pos)
    d, s, k = d.reshape(sh), s.reshape(sh), k.reshape(sh)
    width = np.select([k == "hem", k == "front", k == "sleeve", k == "hood"], [0.105, 0.075, 0.06, 0.06], 0.0)
    trim = (d < 0.013) & (width > 0)
    cov = trim.astype(np.float32)
    # The garland inside each border, the hem's twice the size.
    big = k == "hem"
    g1 = laurel_garland(s, d, 0.045, 0.026) * ((d < width) & ~big & (width > 0))
    g2 = laurel_garland(s, d, 0.058, 0.036) * ((d < width) & big)
    cov = np.maximum(cov, np.maximum(g1, g2))
    # A thin inner line closing each border.
    cov = np.maximum(cov, ((np.abs(d - (width - 0.004)) < 0.0018) & (width > 0)).astype(np.float32))
    # The lapels, the sleeves' cuffs and the hood's edge: solid gold bands (the leaves raised in
    # them, the field between a darker, brushed gold); the hem's band stays black under its
    # great garland.
    lapel = (d < width) & ((k == "front") | (k == "sleeve") | (k == "hood"))
    cov = np.maximum(cov, lapel.astype(np.float32))
    if kind == "robe":
        # The back: the crown, the wreath and the words; over the skirt two great branches.
        cov = np.maximum(cov, project_planar(pos, nrm, mask, back_art(), *BACK, 1))
        cov = np.maximum(cov, project_planar(pos, nrm, mask, skirt_art(), -0.27, 0.27, 0.47, 1.01, 1))
        # A crowned lion on each sleeve's outer side (the lion sculpture's relief in gold).
        if lion is not None:
            lcol, lnrm, lcov = lion
            for side, sx in (("Left", 1), ("Right", -1)):
                a, e = Lc[side + "Arm"], Lc[side + "ForeArm"]
                t, ang = limb_coords(pos, a, e)
                uu = (ang * sx - 90 + 38) / 76
                vv = (t - 0.18) / 0.5
                ok = mask & (pos[..., 0] * sx > abs(a[0]) - 0.02) & (uu >= 0) & (uu < 1) & (vv >= 0) & (vv < 1)
                hh, ww = lcov.shape
                yi = np.clip((vv * (hh - 1)).astype(int), 0, hh - 1)
                xi = np.clip((uu * (ww - 1)).astype(int), 0, ww - 1)
                c = ok & lcov[yi, xi]
                col[c] = lcol[yi[c], xi[c]]
                rough[c] = 0.3
                metal[c] = 1.0
                Hh[c] += 0.8
    col, rough, metal, Hh = embroidery(col, rough, metal, Hh, cov, pos)
    field = lapel & (g1 < 0.5) & ~trim & ~(np.abs(d - (width - 0.004)) < 0.0018)
    col = np.where(field[..., None], col * 0.55, col)
    rough = np.where(field, np.maximum(rough, 0.45), rough)
    Hh = np.where(field, Hh - 0.25, Hh)
    return col, height_to_normal(Hh[::2, ::2], 2.0), rough, metal


def paint_trunks(pos, nrm, mask, Lc):
    sh = mask.shape
    P = pos.reshape(-1, 3)
    sheen = 0.5 + 0.5 * noise3(P, 22, 81).reshape(sh)
    col = SATIN[None, None] * (0.9 + 0.7 * sheen[..., None])
    rough = 0.3 + 0.08 * sheen
    metal = np.zeros(sh, np.float32)
    Hh = np.zeros(sh, np.float32)
    cov = np.zeros(sh, np.float32)
    z = pos[..., 2]
    top = CD.trunk_top(P).reshape(sh)
    band = (z > top - 0.055)
    col = np.where(band[..., None], SATIN * 1.3, col)
    cov = np.maximum(cov, (np.abs(z - (top - 0.055)) < 0.004).astype(np.float32))
    cov = np.maximum(cov, (np.abs(z - (top - 0.008)) < 0.003).astype(np.float32))
    # Hems: a gold border 2.5 cm deep.
    side = np.clip((np.abs(pos[..., 0]) - 0.1) / 0.08, 0, 1)
    hem = CD.TRUNK_HEM + 0.025 * side
    cov = np.maximum(cov, ((z > hem) & (z < hem + 0.026)).astype(np.float32))
    # Down each side: two gold stripes with a laurel garland between them.
    for sideS, sx in (("Left", 1), ("Right", -1)):
        hip, knee = Lc[sideS + "UpLeg"], Lc[sideS + "Leg"]
        t, ang = limb_coords(pos, hip + np.array([0, 0, 0.1]), knee)
        a = ang * sx - 90  # 0 on the outer side
        own = pos[..., 0] * sx > 0.03
        stripes = (np.abs(np.abs(a) - 16) < 3.2) & own & (z < top - 0.055)
        cov = np.maximum(cov, stripes.astype(np.float32))
        r = 0.09
        g = laurel_garland(-z, a / 360 * 2 * math.pi * r + 0.0, 0.0, 0.02) * own * (np.abs(a) < 12) * (z < top - 0.06) * (z > hem + 0.03)
        cov = np.maximum(cov, g)
    # The crown on the left leg's front.
    crown = Image.new("L", (256, 256), 0)
    crown_shape(ImageDraw.Draw(crown), 128, 128, 200, 130, 255)
    cimg = np.asarray(crown).astype(np.float32) / 255
    k = Lc["LeftLeg"]
    c2 = project_planar(pos, nrm, mask, cimg, k[0] - 0.045, k[0] + 0.045, CD.TRUNK_HEM + 0.035, CD.TRUNK_HEM + 0.125, -1)
    cov = np.maximum(cov, c2 * (pos[..., 0] > 0))
    col, rough, metal, Hh = embroidery(col, rough, metal, Hh, cov, pos)
    return col, height_to_normal(Hh[::2, ::2], 2.0), rough, metal


# ---- small cells -------------------------------------------------------------------------------------

def gold_cell(size=256, seed=91, engraved=False):
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    n = rng_noise((size, size), 6, seed)
    scratch = np.clip(rng_noise((size, size), 1.2, seed + 1) * 3 - 2.4, 0, 1)
    col = GOLD[None, None] * (0.85 + 0.15 * n[..., None]) - scratch[..., None] * 0.08
    rough = 0.22 + 0.12 * n + 0.15 * scratch
    Hh = np.zeros((size, size), np.float32)
    if engraved:
        # Scrolls: rings of a curling line, and a beaded border.
        r = np.hypot((xx % 64) - 32, (yy % 64) - 32)
        a = np.arctan2((yy % 64) - 32, (xx % 64) - 32)
        scroll = np.abs(np.sin(r * 0.35 + a * 2)) < 0.22
        Hh = np.where(scroll, -0.6, 0.0).astype(np.float32)
        col = np.where(scroll[..., None], col * 0.55, col)
    return np.clip(col, 0, 1), height_to_normal(Hh, 3.0), rough, np.full((size, size), 1.0, np.float32)


def leather_cell(size=256, seed=93):
    """Black belt leather: grain, gold stitching along both edges, gold studs."""
    v, u = np.mgrid[0:size, 0:size].astype(np.float32) / size
    grain = rng_noise((size, size), 2, seed) * 0.6 + rng_noise((size, size), 8, seed + 1) * 0.4
    col = np.array([0.03, 0.028, 0.03], np.float32)[None, None] * (0.75 + 0.5 * grain[..., None])
    rough = 0.55 + 0.15 * grain
    Hh = grain * 0.3
    stitch = ((np.abs(v - 0.12) < 0.012) | (np.abs(v - 0.88) < 0.012)) & (np.sin(u * 2 * np.pi * 24) > 0.2)
    col = np.where(stitch[..., None], GOLD * 0.8, col)
    Hh = np.where(stitch, 0.9, Hh)
    metal = stitch.astype(np.float32) * 0.9
    for cx in np.arange(0.0625, 1, 0.125):
        r = np.hypot(u - cx, (v - 0.5) * 1.0)
        stud = r < 0.035
        col = np.where(stud[..., None], GOLD * (0.7 + 0.3 * (1 - r / 0.035))[..., None], col)
        Hh = np.where(stud, 1.0 - r / 0.035, Hh)
        metal = np.where(stud, 1.0, metal)
        rough = np.where(stud, 0.25, rough)
    return np.clip(col, 0, 1), height_to_normal(Hh, 2.5), rough, metal


def flat_cell(color, size, seed, amount=0.12, rough=0.6, metal=0.0, scale=8, height=0.4):
    n = rng_noise((size, size), scale, seed)
    col = np.asarray(color, np.float32)[None, None] * (1 - amount + 2 * amount * n[..., None])
    return np.clip(col, 0, 1), height_to_normal(n * height, 2.0), np.full((size, size), rough, np.float32), \
        np.full((size, size), metal, np.float32)


def wraps_paint(pos, nrm, mask, Lc):
    """Off-white cotton wraps: overlapping diagonal turns (each turn's edge a soft shadow and a
    frayed line), grime toward the knuckles, a few faint red marks."""
    sh = mask.shape
    col = np.zeros(sh + (3,), np.float32)
    Hh = np.zeros(sh, np.float32)
    for side, sx in (("Left", 1), ("Right", -1)):
        e, w = Lc[side + "ForeArm"], Lc[side + "Hand"]
        t, ang = limb_coords(pos, e, w)
        own = mask & (pos[..., 0] * sx > 0)
        L = np.linalg.norm(w - e)
        along = t * L
        phase = (along / 0.022 + ang / 360 * 1.0 * sx) % 1.0
        edge = smoothstep(0.0, 0.12, phase) * smoothstep(1.0, 0.88, phase)
        weave = 0.5 + 0.5 * np.sin(along * 2400) * np.sin(ang * 3.1)
        base = np.array([0.86, 0.84, 0.78], np.float32)
        c = base[None, None] * (0.78 + 0.16 * edge[..., None] + 0.06 * weave[..., None])
        grime = rng_noise(sh, 10, 101) * smoothstep(1.1, 1.45, t)
        c = blend(c, [0.55, 0.5, 0.42], grime * 0.6)
        red = np.clip(rng_noise(sh, 6, 102 + (sx > 0)) * 3.2 - 2.55, 0, 1) * smoothstep(1.2, 1.4, t)
        c = blend(c, [0.55, 0.22, 0.18], red * 0.7)
        col = np.where(own[..., None], c, col)
        Hh = np.where(own, edge * 0.8 + weave * 0.15, Hh)
    return col, height_to_normal(Hh[::2, ::2], 2.0), np.full(sh, 0.85, np.float32)


def paint_boot(size=512, rings=17, lion=None):
    """The boxing boot in its own UVs (u round from the heel, 0.5 at the front; v up the rings):
    black leather; a thin gold sole edge; gold piping round the toe and up the heel; gold laces
    crossing up the front over a black tongue with gold eyelets; a gold lion on the outer sides
    (both sides of the u seam, so it shows on either boot's outside), laurel sprigs under it."""
    h = w = size
    v, u = np.mgrid[0:h, 0:w].astype(np.float32)
    v = 1 - (v + 0.5) / h
    u = (u + 0.5) / w
    ring = v * (rings - 1)
    grain = rng_noise((h, w), 3, 131) * 0.6 + rng_noise((h, w), 12, 132) * 0.4
    col = np.array([0.03, 0.029, 0.033], np.float32)[None, None] * (0.8 + 0.4 * grain[..., None])
    Hh = grain * 0.15
    rough = np.full((h, w), 0.4, np.float32)
    metal = np.zeros((h, w), np.float32)
    fu = np.abs(u - 0.5)
    sole = ring < 2.0
    col = np.where(sole[..., None], GOLD * 0.85, col)
    metal = np.where(sole, 0.9, metal)
    rough = np.where(sole, 0.35, rough)
    # Under the foot (the first ring): black rubber, the gold only round its edge.
    tread = ring < 1.2
    col = np.where(tread[..., None], np.array([0.022, 0.021, 0.022], np.float32) * (0.85 + 0.3 * grain[..., None]), col)
    metal = np.where(tread, 0.0, metal)
    rough = np.where(tread, 0.75, rough)
    pipe = (np.abs(ring - 2.6) < 0.08) | ((np.abs(ring - 5.0) < 0.08) & (fu < 0.18)) | ((np.abs(fu - 0.47) < 0.006) & (ring > 2) & (ring < 15))
    col = np.where(pipe[..., None], GOLD, col)
    metal = np.where(pipe, 1.0, metal)
    lw = 0.055
    s = (u - 0.5) / lw
    lacing = (np.abs(s) < 1.25) & (ring > 4.6) & (ring < 15.5)
    col = np.where(lacing[..., None], np.array([0.02, 0.02, 0.024]), col)
    pitch = 0.62
    t = ((ring - 4.6) / pitch) % 1.0
    l1 = np.abs(s - (2 * t - 1))
    l2 = np.abs(s + (2 * t - 1))
    lace = lacing & (np.abs(s) < 1.0) & ((l1 < 0.17) | (l2 < 0.17))
    col = np.where(lace[..., None], GOLD * (0.8 + 0.2 * np.sin(ring * 40)[..., None]), col)
    metal = np.where(lace, 0.85, metal)
    rough = np.where(lace, 0.4, rough)
    Hh = np.where(lace, 1.0, Hh)
    eyelet = lacing & (np.abs(np.abs(s) - 1.12) < 0.1) & (np.abs(t - 0.0) < 0.14)
    col = np.where(eyelet[..., None], GOLD, col)
    metal = np.where(eyelet, 1.0, metal)
    if lion is not None:
        lcol, _, lcov = lion
        hh, ww = lcov.shape
        for uc in (0.25, 0.75):
            uu = (u - uc) / 0.15 + 0.5
            vv = (12.8 - ring) / 4.2
            ok = (uu >= 0) & (uu < 1) & (vv >= 0) & (vv < 1)
            yi = np.clip((vv * (hh - 1)).astype(int), 0, hh - 1)
            xi = np.clip((uu * (ww - 1)).astype(int), 0, ww - 1)
            c = ok & lcov[yi, xi]
            col[c] = lcol[yi[c], xi[c]]
            metal[c] = 1.0
            rough[c] = 0.3
            Hh[c] += 0.7
    return np.clip(col, 0, 1).astype(np.float32), height_to_normal(Hh[::2, ::2].astype(np.float32), 2.5), rough, metal


def chain_cell(size=256):
    """The chain's tube (u round it, v along it): a twisted gold rope of links."""
    v, u = np.mgrid[0:size, 0:size].astype(np.float32) / size
    ph = (v * 70 + u * 1.0) % 1.0
    link = np.abs(ph - 0.5) * 2
    col = GOLD[None, None] * (0.55 + 0.45 * (1 - link[..., None] ** 2))
    return np.clip(col, 0, 1), height_to_normal((1 - link ** 2)[::2, ::2], 3.0), np.full((size, size), 0.22, np.float32), \
        np.full((size, size), 1.0, np.float32)


def fringe_cell(size=256):
    v, u = np.mgrid[0:size, 0:size].astype(np.float32) / size
    strands = 0.5 + 0.5 * np.cos(u * 2 * np.pi * 7)
    tip = smoothstep(0.98, 0.85, v + 0.06 * np.sin(u * 40))
    col = GOLD[None, None] * (0.45 + 0.55 * strands[..., None]) * (0.5 + 0.5 * tip[..., None])
    return np.clip(col, 0, 1), height_to_normal(strands[::2, ::2] * 0.6, 3.0), np.full((size, size), 0.35, np.float32), \
        np.full((size, size), 0.95, np.float32)


def to_gold(img):
    """A sourced ornament's own map turned to gold (its light and dark kept)."""
    l = img.mean(-1, keepdims=True)
    l = (l - l.min()) / max(l.max() - l.min(), 1e-6)
    return np.clip(GOLD_DARK + (GOLD - GOLD_DARK) * (0.2 + 0.9 * l), 0, 1)


def crown_recolor(img):
    """The crown prop's map: its gold kept gold, its coloured stones and velvet red."""
    hsv = np.asarray(Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).convert("HSV")).astype(np.float32) / 255
    sat = hsv[..., 1]
    hue = hsv[..., 0]
    gold = (hue > 0.06) & (hue < 0.17) & (sat > 0.25)
    l = img.mean(-1, keepdims=True)
    red = np.array([0.5, 0.03, 0.04], np.float32) * (0.4 + 1.2 * l)
    g = GOLD_DARK + (GOLD - GOLD_DARK) * np.clip(0.2 + 1.2 * l, 0, 1)
    out = np.where(gold[..., None], g, np.where((sat > 0.3)[..., None], red, g * 0.9))
    return np.clip(out, 0, 1), gold | (sat <= 0.3)


def own_map(o, folder, size):
    """The ornament's own colour and normal maps (sources/<folder>/textures), cropped to its UVs."""
    import glob
    import mad_joker_tex as MX
    crop = MX.normalize_uv(o)
    tex = sorted(glob.glob(os.path.join(S.HERE, "sources", folder, "textures", "*")))
    base = [t for t in tex if "baseColor" in t]
    nrm = [t for t in tex if "normal" in t]
    col = MX.crop_map(base[0], crop, size) if base else np.full((size, size, 3), 0.7, np.float32)
    nm = MX.crop_map(nrm[0], crop, size // 2) if nrm else flat_normal(size // 2)
    return col, nm


# ---- the atlas ------------------------------------------------------------------------------------------

def build(objs, boots, Lc, J, fast=False):
    """Paint every cell, move every part's UVs into its cell; the atlas material."""
    global SKIN
    A = T.Atlas("the_champion", {"cells": CELLS})
    k = 2 if fast else 1
    skin = objs["skin"]
    part = D.part_of_faces(skin)
    imgs = {m.name.replace("part-", ""): (m.get("image", ""), m.get("normal_image", "")) for m in skin.data.materials}
    # The sculptures' reliefs (sleeve lions, boot lions, the lion tattoo, the crown tattoo).
    lion_h, lion_c = depth_image(objs["lion"], 192 if fast else 256)
    lion_relief = relief_gold(lion_h, lion_c)
    lion_ink = ink_from_relief(lion_h, lion_c)
    crown_h, crown_c = depth_image(objs["crown"], 128 if fast else 192)
    art = tattoo_art()
    art["crown_ink"] = ink_from_relief(crown_h, crown_c)
    # The face first: its tone is the skin's.
    fm = part == "face"
    size = 1536 // k
    pos, nrm, mask = raster(skin, size, fm)
    img, nimg = imgs.get("face", ("", ""))
    col = load(img, size) if img else np.zeros((size, size, 3), np.float32) + SKIN
    sk = col[mask & (pos[..., 2] < 1.72) & (pos[..., 2] > 1.66)]
    if len(sk):
        SKIN = np.median(sk, 0).astype(np.float32)
    col, rough, scars = paint_face(col, pos, nrm, mask, J)
    normal = load(nimg, size // 2) if nimg else flat_normal(size // 2)
    m2 = mask.reshape(size // 2, 2, size // 2, 2).any(axis=(1, 3))
    A.paste("face", color=dilate(col, mask), normal=dilate(normal, m2), rough=dilate(rough, mask))
    uv_into(skin, "face", fm)
    for name, size in (("body", 1536 // k), ("arm", 1536 // k), ("leg", 1024 // k)):
        fm = (part == name) | ((part == "head") & (name == "body"))
        if not fm.any():
            continue
        if name == "body":
            # The CC head's leftover (the neck down to the collarbones) is laid into the body's
            # own UV gaps? No: it has its own layout; it takes the body cell's free corner below.
            fm = part == "body"
        pos, nrm, mask = raster(skin, size, fm)
        img, nimg = imgs.get(name, ("", ""))
        col = retone(load(img, size), mask, SKIN) if img else np.zeros((size, size, 3), np.float32) + SKIN
        col, _ = paint_skin_part(name, col, pos, nrm, mask, Lc, art, lion_ink)
        rough = np.full((size, size), 0.52, np.float32)
        normal = load(nimg, size // 2) if nimg else flat_normal(size // 2)
        m2 = mask.reshape(size // 2, 2, size // 2, 2).any(axis=(1, 3))
        A.paste(name, color=dilate(col, mask), normal=dilate(normal, m2), rough=dilate(rough, mask))
        uv_into(skin, name, fm)
    # The neck's leftover of the CC head and the bridge: their own UVs, the skin tone in place.
    rest = np.isin(part, ["head", "bridge"])
    if rest.any():
        smart_uv([skin], [rest])
        pos, nrm, mask = raster(skin, 256, rest)
        n = noise3(pos.reshape(-1, 3), 300, 5).reshape(mask.shape)
        col = SKIN[None, None] * (0.95 + 0.05 * n[..., None])
        A.paste("bridge", color=dilate(col, mask), normal=flat_normal(128), rough=0.5)
        uv_into(skin, "bridge", rest)
    # Eyes (the bust's maps).
    eyes = objs["eyes"]
    img = eyes.data.materials[0].get("image", "") if eyes.data.materials else ""
    import mad_joker_tex as MX
    crop = MX.normalize_uv(eyes)
    col = MX.crop_map(img, crop, 128) if img else np.full((128, 128, 3), 0.8, np.float32)
    A.paste("eye", color=col, normal=flat_normal(64), rough=0.15)
    uv_into(eyes, "eye")
    # Beard.
    b = objs["beard"]
    smart_uv([b])
    pos, nrm, mask = raster(b, 256)
    col, nm, rough = paint_beard(pos, nrm, mask)
    A.paste("beard", color=dilate(col, mask), normal=nm, rough=rough)
    uv_into(b, "beard")
    # Robe and hood: outer faces share the robe cell; the lining and the rims their own.
    robe, hood = objs["robe"], objs["hood"]
    rs, hs = slots(robe), slots(hood)
    for o, sl in ((robe, rs), (hood, hs)):
        smart_uv([o], [sl == 1])
        uv_into(o, "lining", sl == 1)
        smart_uv([o], [sl == 2])
        uv_into(o, "gold", sl == 2)
    smart_uv([robe, hood], [rs == 0, hs == 0], margin=0.004)
    size = 2048 // k
    pos_r, nrm_r, mask_r = raster(robe, size, rs == 0)
    pos_h, nrm_h, mask_h = raster(hood, size, hs == 0)
    col_r, nm_r, ro_r, me_r = paint_robe(pos_r, nrm_r, mask_r, robe_edges(robe, Lc), Lc, "robe", lion_relief)
    col_h, nm_h, ro_h, me_h = paint_robe(pos_h, nrm_h, mask_h, hood_edges(hood, J), Lc, "hood")
    m = mask_h & ~mask_r
    col = np.where(m[..., None], col_h, col_r)
    m2 = m.reshape(size // 2, 2, size // 2, 2).any(axis=(1, 3))
    nm = np.where(m2[..., None], nm_h, nm_r)
    ro = np.where(m, ro_h, ro_r)
    me = np.where(m, me_h, me_r)
    allm = mask_r | mask_h
    allm2 = allm.reshape(size // 2, 2, size // 2, 2).any(axis=(1, 3))
    A.paste("robe", color=dilate(col, allm), normal=dilate(nm, allm2), rough=dilate(ro, allm), metal=dilate(me, allm))
    uv_into(robe, "robe", rs == 0)
    uv_into(hood, "robe", hs == 0)
    col, nm, ro, me = flat_cell([0.03, 0.025, 0.026], 128, 141, 0.15, 0.55, 0.0, 6, 0.3)
    A.paste("lining", color=col, normal=nm, rough=ro, metal=me)
    # Trunks.
    tr = objs["trunks"]
    smart_uv([tr])
    size = 1024 // k
    pos, nrm, mask = raster(tr, size)
    col, nm, ro, me = paint_trunks(pos, nrm, mask, Lc)
    m2 = mask.reshape(size // 2, 2, size // 2, 2).any(axis=(1, 3))
    A.paste("trunks", color=dilate(col, mask), normal=dilate(nm, m2), rough=dilate(ro, mask), metal=dilate(me, mask))
    uv_into(tr, "trunks")
    # Wraps.
    ws = [objs["wrap-L"], objs["wrap-R"]]
    smart_uv(ws)
    pos = np.zeros((256, 256, 3), np.float32)
    nrm = np.zeros_like(pos)
    mask = np.zeros((256, 256), bool)
    for o in ws:
        p, n, mm = raster(o, 256)
        pos = np.where(mm[..., None], p, pos)
        nrm = np.where(mm[..., None], n, nrm)
        mask |= mm
    col, nm, ro = wraps_paint(pos, nrm, mask, Lc)
    A.paste("wraps", color=dilate(col, mask), normal=nm, rough=ro)
    for o in ws:
        uv_into(o, "wraps")
    # Belt: leather band; gold plates (the outer plate engraved); the sculptures' own maps.
    band = objs["belt"]
    col, nm, ro, me = leather_cell()
    A.paste("leather", color=col, normal=nm, rough=ro, metal=me)
    uv_into(band, "leather")
    col, nm, ro, me = gold_cell(256, 91)
    A.paste("gold", color=col, normal=nm, rough=ro, metal=me)
    col, nm, ro, me = gold_cell(256, 95, engraved=True)
    A.paste("plate", color=col, normal=nm, rough=ro, metal=me)
    for key in ("plate",):
        smart_uv([objs[key]])
        uv_into(objs[key], "plate")
    for key in ("plateinner", "sideplate-L", "sideplate-R"):
        smart_uv([objs[key]])
        uv_into(objs[key], "gold")
    col, nm = own_map(objs["lion"], "lionhead", 256)
    A.paste("lion", color=to_gold(col), normal=nm, rough=0.28, metal=1.0)
    uv_into(objs["lion"], "lion")
    # (The crown was closed by a remesh: its own UVs no longer fit its map; polished gold.)
    col, nm, ro, me = gold_cell(256, 97)
    A.paste("crown", color=col, normal=nm, rough=ro, metal=me)
    smart_uv([objs["crown"]])
    uv_into(objs["crown"], "crown")
    col, nm = own_map(objs["laurel"], "laurel", 256)
    A.paste("laurel", color=to_gold(col), normal=nm, rough=0.3, metal=1.0)
    uv_into(objs["laurel"], "laurel")
    col, nm, ro, me = flat_cell([0.42, 0.02, 0.035], 128, 151, 0.2, 0.08, 0.0, 4, 0.2)
    A.paste("gem", color=col, normal=nm, rough=ro, metal=me)
    smart_uv([objs["gems"]])
    uv_into(objs["gems"], "gem")
    # Chain and medallion (the disc and bail gold, its lion the lion's map).
    col, nm, ro, me = chain_cell()
    A.paste("chain", color=col, normal=nm, rough=ro, metal=me)
    uv_into(objs["chain"], "chain")
    smart_uv([objs["medallion"]])
    uv_into(objs["medallion"], "gold")
    # Fringe: every tooth the same strip of strands.
    fr = objs["fringe"]
    fringe_uvs(fr)
    col, nm, ro, me = fringe_cell()
    A.paste("fringe", color=col, normal=nm, rough=ro, metal=me)
    uv_into(fr, "fringe")
    # Boots.
    col, nm, ro, me = paint_boot(512 // k, lion=lion_relief)
    A.paste("boots", color=col, normal=nm, rough=ro, metal=me)
    for bt in boots["objects"]:
        uv_into(bt, "boots")
    A.done = set(CELLS)
    mat = A.material()
    for o in list(objs.values()) + list(boots["objects"]):
        o.data.materials.clear()
        o.data.materials.append(mat)
    return mat


def fringe_uvs(o):
    """Each tooth of the fringe the whole cell: u across it (alternating), v down it."""
    P = S.verts(o)
    zt, zb = P[:, 2].max(), P[:, 2].min()
    me = o.data
    uv = me.uv_layers.active.data if me.uv_layers else me.uv_layers.new().data
    from mathutils import Vector
    # Arc position along the hem from the azimuth round the hips.
    az = np.arctan2(P[:, 0], -(P[:, 1] - P[:, 1].mean()))
    out = np.zeros((len(me.loops), 2), np.float32)
    for poly in me.polygons:
        vs = list(poly.vertices)
        a0 = az[vs].min()
        span = max(az[vs].max() - a0, 1e-6)
        for li, vi in zip(poly.loop_indices, vs):
            out[li] = ((az[vi] - a0) / span, (P[vi, 2] - zb) / max(zt - zb, 1e-6))
    uv.foreach_set("uv", out.ravel())


def robe_edges(o, Lc):
    """The robe's borders: its rim faces' outer vertices, sorted into chains by kind (the hem, the
    front edges, the sleeves' ends; the collar under the hood has none)."""
    return Edges(edge_chains(o, lambda c: "hem" if c[2] < CD.ROBE_HEM + 0.03 else
                             ("sleeve" if abs(c[0]) > 0.3 else ("collar" if c[2] > Lc["Neck"][2] - 0.09 else "front"))))


def hood_edges(o, J):
    E, _ = CD.head_centre(J)
    return Edges(edge_chains(o, lambda c: "hood" if c[1] < E[1] + 0.06 and c[2] > E[2] - 0.2 else "collar"))


def edge_chains(o, classify):
    """Ordered chains of the outer layer's open edges (before the thickness: the rim faces'
    vertices on the outer side), each split into runs by `classify(point)`."""
    sl = slots(o)
    P = S.verts(o)
    rim = set()
    for p, s in zip(o.data.polygons, sl):
        if s == 2:
            rim.update(p.vertices)
    outer = set()
    for p, s in zip(o.data.polygons, sl):
        if s == 0:
            outer.update(p.vertices)
    ring = rim & outer
    # Edges between ring vertices that belong to a rim face.
    adj = {}
    for p, s in zip(o.data.polygons, sl):
        if s != 2:
            continue
        vs = list(p.vertices)
        for a, b in zip(vs, vs[1:] + vs[:1]):
            if a in ring and b in ring:
                adj.setdefault(a, set()).add(b)
                adj.setdefault(b, set()).add(a)
    seen = set()
    chains = []
    for start in adj:
        if start in seen:
            continue
        chain = [start]
        seen.add(start)
        cur = start
        while True:
            nxt = [n for n in adj[cur] if n not in seen]
            if not nxt:
                break
            cur = nxt[0]
            seen.add(cur)
            chain.append(cur)
        if len(chain) < 3:
            continue
        pts = P[chain]
        kinds = [classify(c) for c in pts]
        run = [pts[0]]
        kind = kinds[0]
        for q, kk in zip(pts[1:], kinds[1:]):
            if kk != kind:
                if len(run) > 1 and kind != "collar":
                    chains.append((np.array(run), kind))
                run = [run[-1]]
                kind = kk
            run.append(q)
        if len(run) > 1 and kind != "collar":
            chains.append((np.array(run), kind))
    return chains


def forearm_texture(w=1024, h=512, seed=12):
    """The first-person bare forearm (fitted-rifle-hands.ts UVs: u round the arm, 0.5 toward the
    camera; v from the wrist, 0, to the elbow, 1). One map for both forearms: his dark skin, the
    forearm's laurel garland and diamond band in ink, the wraps from the wrist a third up."""
    u = np.linspace(0, 1, w, dtype=np.float32)[None, :].repeat(h, 0)
    v = np.linspace(1, 0, h, dtype=np.float32)[:, None].repeat(w, 1)
    n1 = rng_noise((h, w), 30, seed)
    n2 = rng_noise((h, w), 4, seed + 1)
    skin = SKIN[None, None] * (0.92 + 0.1 * n1[..., None] + 0.05 * n2[..., None])
    side = np.abs(u - 0.5) * 2
    col = skin * (1 - 0.15 * side[..., None] ** 1.5)
    sheet = tattoo_art()["forearm"]
    Hh, Ww = sheet.shape
    vv = (v - 0.34) / 0.62  # the wraps' top (0.34) .. the elbow
    ys = 1 - np.clip(vv, 0, 1)
    ink = sheet[np.clip((ys * (Hh - 1)).astype(int), 0, Hh - 1), np.clip((u * (Ww - 1)).astype(int), 0, Ww - 1)]
    ink = ink * (vv >= 0) * (vv <= 1)
    col = blend(col, INK, ink * 0.82)
    # The wraps from the wrist to a third up: off-white turns.
    wrap = v < 0.34
    phase = (v / 0.045 + u * 1.0) % 1.0
    edge = smoothstep(0.0, 0.12, phase) * smoothstep(1.0, 0.88, phase)
    wc = np.array([0.86, 0.84, 0.78], np.float32)[None, None] * (0.8 + 0.16 * edge[..., None])
    col = np.where(wrap[..., None], wc, col)
    d = np.abs(v - 0.34)
    col = np.where(wrap[..., None], col, col * (0.75 + 0.25 * np.clip(d / 0.02, 0, 1))[..., None])
    return Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8))
