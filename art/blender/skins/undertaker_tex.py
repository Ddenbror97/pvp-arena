"""
The Undertaker's textures (undertaker.py): one atlas (2048 colour / 1024 normal / 512 metal-rough),
every painted part's UVs rastered to its bind-space positions so the paint is placed on him in 3D
(as Mad Joker's, mad_joker_tex).

  head      the fighter's own skin, weathered: sun and wind on the brow and nose, the sockets
            shadowed under the heavy brow, a scar down through his left eyebrow and one across the
            right cheekbone, dark brows; the scalp under the hair and hat painted dark brown
  hands     black leather fingerless gloves (the palm, the back and the first finger joint), a
            stitched cuff at the wrist; the fingertips his skin
  coat      black leather, worn pale at the folds and edges, seams; a Gothic cross tooled into the
            back in tarnished silver; the hem torn, frayed and darker; the lining burgundy satin,
            quilted, torn at the hem
  mask      black cloth printed with a skull's lower half: the nose cavity, the cheekbones, two rows
            of teeth and the jaw, in worn bone-grey
  shirt     a black shirt; over its front a charcoal pinstriped waistcoat with six silver buttons
  trousers  black reinforced twill: double knees and seat, seams, dust toward the boots
  scarf     burgundy wool, knit, frayed at the point
  sourced   the hat (its own map, dyed black), the holsters (their own map), the boots (their three
            maps packed into one cell)
  metal     engraved steel for the knee plates and shoulder pieces (a cross in scrollwork), silver
            for the buckle, skulls, rings and buckles, brass for the cartridges
"""
import math
import os

import bpy
import numpy as np
from PIL import Image

import skintex as T
import skinlib as S
import sakura_design as D
import undertaker_coat as UC
import undertaker_design as U
from sakura_tex import (raster, dilate, load, flat_normal, height_to_normal, blend, rng_noise, noise3, seg_dist)

CELLS = {
    "head": (0.0, 0.5, 0.5, 1.0), "coat": (0.5, 0.5, 1.0, 1.0),
    "trousers": (0.0, 0.25, 0.25, 0.5), "shirt": (0.25, 0.25, 0.5, 0.5), "lining": (0.5, 0.25, 0.75, 0.5),
    "hat": (0.75, 0.25, 1.0, 0.5),
    "boots": (0.0, 0.0, 0.25, 0.25), "mask": (0.25, 0.0, 0.5, 0.25),
    "arm": (0.5, 0.125, 0.625, 0.25), "engraved": (0.625, 0.125, 0.75, 0.25),
    "hair": (0.75, 0.125, 0.875, 0.25), "scarf": (0.875, 0.125, 1.0, 0.25),
    "holster": (0.75, 0.0, 0.875, 0.125), "tooled": (0.875, 0.0, 1.0, 0.125),
    "leather": (0.5, 0.0625, 0.5625, 0.125), "body": (0.5625, 0.0625, 0.625, 0.125),
    "silver": (0.5, 0.0, 0.5625, 0.0625), "brass": (0.5625, 0.0, 0.625, 0.0625),
    "feather": (0.625, 0.0625, 0.6875, 0.125), "eye": (0.625, 0.0, 0.6875, 0.0625),
    "darkmetal": (0.6875, 0.0625, 0.75, 0.125), "cloth": (0.6875, 0.0, 0.75, 0.0625),
}
# Which cell each small part takes (by its name's start).
GEAR = {
    "leather": ("belt", "gunbelt", "bandolier", "drop-", "tiedown", "kneestrap", "bracerstrap", "scarfknot"),
    "silver": ("buckle", "buckleskull", "gunbuckle", "ring-", "ringskull", "hatskull", "bracerbuckle"),
    "brass": ("cartridges",),
    "feather": ("feathers",),
    "engraved": ("knee-", "pauldron"),
    "tooled": ("bracer-",),
    "scarf": ("scarf", "scarfbib"),
    "holster": ("holster-",),
    "cloth": ("maskfar",),
}
SKIN_TONE = np.array([0.66, 0.5, 0.42], np.float32)
LEATHER = np.array([0.15, 0.138, 0.142], np.float32)
BROWN = np.array([0.27, 0.15, 0.075], np.float32)
BURGUNDY = np.array([0.33, 0.035, 0.055], np.float32)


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


def smart_uv(o, face_mask=None, margin=0.01, angle=66):
    """Blender's smart UV project over the faces in `face_mask` (all if None); the others keep
    their UVs."""
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    sel = np.ones(len(o.data.polygons), bool) if face_mask is None else np.asarray(face_mask, bool)
    o.data.polygons.foreach_set("select", sel)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_mode(type="FACE")
    bpy.ops.object.mode_set(mode="OBJECT")
    o.data.polygons.foreach_set("select", sel)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


def normalize_uv(o, face_mask=None):
    uv = o.data.uv_layers.active.data
    a = np.empty(len(uv) * 2)
    uv.foreach_get("uv", a)
    a = a.reshape(-1, 2)
    sel = np.ones(len(a), bool)
    if face_mask is not None:
        sel[:] = False
        for fi, p in enumerate(o.data.polygons):
            if face_mask[fi]:
                sel[list(p.loop_indices)] = True
    lo, hi = a[sel].min(0), a[sel].max(0)
    a[sel] = (a[sel] - lo) / np.maximum(hi - lo, 1e-6)
    uv.foreach_set("uv", a.ravel())
    return lo[0], lo[1], hi[0], hi[1]


def crop_map(path, crop, size, mode="RGB"):
    im = Image.open(path).convert(mode)
    w, h = im.size
    u0, v0, u1, v1 = crop
    if u0 >= 0 and v0 >= 0 and u1 <= 1 and v1 <= 1:
        im = im.crop((int(u0 * w), int((1 - v1) * h), int(math.ceil(u1 * w)), int(math.ceil((1 - v0) * h))))
    return np.asarray(im.resize((size, size), Image.LANCZOS)).astype(np.float32) / 255


def planar_uv(o, centre, right, up, w, h):
    """UVs by projection onto the plane (right, up) round centre: 0..1 over w x h."""
    me = o.data
    P = S.verts(o)
    lv = np.empty(len(me.loops), np.int64)
    me.loops.foreach_get("vertex_index", lv)
    q = P[lv] - centre
    u = 0.5 + (q @ right) / w
    v = 0.5 + (q @ up) / h
    me.uv_layers.active.data.foreach_set("uv", np.stack([np.clip(u, 0, 1), np.clip(v, 0, 1)], 1).ravel())


def cylinder_uv(o, a, b):
    """UVs round the axis a->b: u round it (from its top), v along it."""
    me = o.data
    P = S.verts(o)
    lv = np.empty(len(me.loops), np.int64)
    me.loops.foreach_get("vertex_index", lv)
    u_ = (b - a) / np.linalg.norm(b - a)
    up = np.array([0, 0, 1.0]) - (np.array([0, 0, 1.0]) @ u_) * u_
    up /= np.linalg.norm(up)
    side = np.cross(u_, up)
    q = P[lv] - a
    t = (q @ u_) / np.linalg.norm(b - a)
    ang = np.arctan2(q @ side, q @ up) / (2 * math.pi) + 0.5
    tt = (t - t.min()) / max(t.max() - t.min(), 1e-6)
    me.uv_layers.active.data.foreach_set("uv", np.stack([ang, tt], 1).ravel())


def set_loop_uv(o, fn):
    """Each loop's UV from its vertex's position: fn(P (n,3)) -> (n,2); a face whose u spans more
    than half the range (across a projection's cut) has its minority side moved over to it."""
    me = o.data
    P = S.verts(o)
    lv = np.empty(len(me.loops), np.int64)
    me.loops.foreach_get("vertex_index", lv)
    uv = np.asarray(fn(P[lv]), float)
    for p in me.polygons:
        li = list(p.loop_indices)
        u = uv[li, 0]
        if u.max() - u.min() > 0.5:
            hi = u > 0.5
            if hi.sum() >= len(li) / 2:
                uv[np.array(li)[~hi], 0] = 1.0
            else:
                uv[np.array(li)[hi], 0] = 0.0
    me.uv_layers.active.data.foreach_set("uv", np.clip(uv, 0, 1).ravel())


def const_uv(o, at=(0.5, 0.5)):
    """One UV for the whole part (a flat cell: no seams, no split vertices)."""
    me = o.data
    me.uv_layers.active.data.foreach_set("uv", np.tile(np.asarray(at, float), len(me.loops)))


def around(P, centre, cut_front=True):
    """u round a vertical axis through centre (0..1); the cut ahead (cut_front) or behind."""
    if cut_front:
        a = np.arctan2(-(P[:, 0] - centre[0]), P[:, 1] - centre[1])  # 0 behind
    else:
        a = np.arctan2(P[:, 0] - centre[0], -(P[:, 1] - centre[1]))  # 0 ahead
    return (a + math.pi) / (2 * math.pi)


def coat_uv(coat, Lc, faces):
    """The coat's UVs for `faces`, laid out by hand (smart UV cut the collapsed coat into some two
    thousand islands: a vertex split at every one): the body round the trunk (u round it, the cut
    at the front opening; v up it) in the left 70 %; each sleeve round its arm (the cut under it;
    v along it) in the right 30 %, the left sleeve above the right."""
    me = coat.data
    P = S.verts(coat)
    C = np.empty(len(me.polygons) * 3)
    me.polygons.foreach_get("center", C)
    C = C.reshape(-1, 3)
    feet = UC.axis_feet(C, Lc)
    cx = float(Lc["Hips"][0] + Lc["Neck"][0]) / 2
    cy = float(Lc["Hips"][1] + Lc["Neck"][1]) / 2 + 0.01
    trunk = np.isclose(feet[:, 0], cx) & np.isclose(feet[:, 1], cy)
    lv = np.empty(len(me.loops), np.int64)
    me.loops.foreach_get("vertex_index", lv)
    uv = np.empty(len(me.loops) * 2)
    me.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    z0, z1 = float(P[:, 2].min()), float(P[:, 2].max())
    for fi, p in enumerate(me.polygons):
        if not faces[fi]:
            continue
        li = np.array(list(p.loop_indices))
        Q = P[lv[li]]
        if trunk[fi]:
            u = around(Q, (cx, cy), cut_front=True)
            if u.max() - u.min() > 0.5:  # across the cut at the front opening
                high = u > 0.5
                u = np.where(high, u, 1.0) if high.sum() >= len(u) / 2 else np.where(high, 0.0, u)
            uv[li, 0] = np.clip(u, 0, 1) * 0.7
            uv[li, 1] = (Q[:, 2] - z0) / (z1 - z0)
        else:
            side = "Left" if C[fi, 0] > 0 else "Right"
            a, w = np.asarray(Lc[side + "Arm"], float), np.asarray(Lc[side + "Hand"], float)
            ax = (w - a) / np.linalg.norm(w - a)
            up = np.array([0, 0, 1.0]) - ax * ax[2]
            up /= np.linalg.norm(up)
            sd = np.cross(ax, up)
            q = Q - a
            t = np.clip((q @ ax) / (np.linalg.norm(w - a) * 1.15) + 0.05, 0, 1)
            ang = (np.arctan2(q @ sd, q @ up) / (2 * math.pi)) % 1.0  # 0 on top; the cut underneath
            ang = (ang + 0.5) % 1.0
            if ang.max() - ang.min() > 0.5:
                ang = np.where(ang < 0.5, ang + 1.0, ang) if (ang > 0.5).sum() >= len(ang) / 2 else np.where(ang > 0.5, ang - 1.0, ang)
            uv[li, 0] = 0.7 + np.clip(ang, 0, 1) * 0.3
            uv[li, 1] = (0.5 if side == "Left" else 0.0) + t * 0.5
    me.uv_layers.active.data.foreach_set("uv", uv.ravel())


def head_angles(P, centre):
    d = P - centre
    r = np.linalg.norm(d, axis=-1)
    az = np.degrees(np.arctan2(d[..., 0], -d[..., 1]))
    el = np.degrees(np.arcsin(np.clip(d[..., 2] / np.maximum(r, 1e-9), -1, 1)))
    return az, el


# ---- his head -------------------------------------------------------------------------------------


def weathered(col):
    """The fighter's tan toward a pale, weathered, slightly grey frontier face."""
    g = col.mean(-1, keepdims=True)
    out = col * 0.72 + g * 0.18 + SKIN_TONE * 0.1
    return np.clip(out * 0.95, 0, 1)


def scar(pos, a, b, width):
    d, t = seg_dist(pos.reshape(-1, 3), np.asarray(a, np.float32), np.asarray(b, np.float32))
    d = d.reshape(pos.shape[:-1])
    w = width * (0.55 + 0.45 * np.sin(np.pi * t.reshape(pos.shape[:-1])))
    core = 1 - smoothstep(w * 0.4, w, d)
    rim = (1 - smoothstep(w, w * 2.2, d)) - core
    return core, np.clip(rim, 0, 1)


def paint_head(col, pos, nrm, mask, marks):
    sh = mask.shape
    az, el = head_angles(pos, marks["centre"])
    n1 = noise3(pos, 80, 3)
    n2 = noise3(pos, 22, 4)
    col = weathered(col)
    # Sun and wind: a ruddy brow, nose and cheekbones; grime in the creases.
    ruddy = np.clip(0.5 + 0.5 * n2, 0, 1) * smoothstep(40, 10, np.abs(az)) * smoothstep(-25, 0, el)
    col = blend(col, [0.62, 0.36, 0.3], ruddy * 0.25)
    col = blend(col, [0.32, 0.25, 0.21], np.clip(n1 * 1.5 - 0.6, 0, 1) * 0.3)
    # The sockets shadowed under the heavy brow, darker toward the inner corners.
    H = np.zeros(sh, np.float32)
    for k, sx in (("eyeL", 1), ("eyeR", -1)):
        e = np.asarray(marks[k], np.float32)
        q = pos - e
        d = np.sqrt((q[..., 0] / 0.027) ** 2 + ((q[..., 2] - 0.002) / 0.019) ** 2)
        front = pos[..., 1] < e[1] + 0.02
        s = (1 - smoothstep(0.55, 1.15, d)) * front
        col = blend(col, [0.22, 0.15, 0.13], s * 0.55)
        # the brows: dark, heavy, level
        bz = e[2] + 0.017 + 0.004 * np.clip((q[..., 0] * sx) / 0.02, -1, 1) * -0.5
        brow = (np.abs(pos[..., 2] - bz) < 0.0055 - 0.002 * np.abs(q[..., 0] * sx - 0.004) / 0.025) & \
               (np.abs(q[..., 0]) < 0.026) & front
        hairy = np.clip(rng_noise(sh, 400, 13 + (sx > 0)) * 1.5 - 0.2, 0, 1)
        col = blend(col, [0.1, 0.065, 0.045], brow.astype(np.float32) * (0.6 + 0.35 * hairy))
    # The scars: down through his left eyebrow, and across the right cheekbone.
    eL, eR = np.asarray(marks["eyeL"]), np.asarray(marks["eyeR"])
    for a, b, w in (((eL[0] + 0.012, eL[1] - 0.012, eL[2] + 0.04), (eL[0] + 0.004, eL[1] - 0.006, eL[2] - 0.032), 0.0024),
                    ((eR[0] - 0.026, eR[1] - 0.0, eR[2] - 0.022), (eR[0] + 0.008, eR[1] - 0.014, eR[2] - 0.038), 0.002)):
        core, rim = scar(pos, a, b, w)
        front = pos[..., 1] < -0.02
        col = blend(col, [0.78, 0.6, 0.55], core * front * 0.75)
        col = blend(col, [0.45, 0.25, 0.22], rim * front * 0.45)
        H += (core * 0.6 - rim * 0.2) * front
    # The scalp under the hair and the hat: his hair's dark brown, so no skin shows between locks.
    hl = np.interp(np.abs(az), [0, 25, 45, 70, 100, 140, 180], [31, 30, 24, 8, -18, -38, -48])
    scalp = smoothstep(hl - 1.5, hl + 3, el + 2 * n2) * mask
    hair = np.array([0.15, 0.09, 0.055], np.float32) * (0.75 + 0.35 * rng_noise(sh, 200, 17)[..., None])
    col = blend(col, hair, scalp * 0.96)
    rough = np.full(sh, 0.55, np.float32) * (1 - scalp) + 0.75 * scalp
    return col, rough, H


# ---- hands: black fingerless gloves ----------------------------------------------------------------


def paint_hands(pos, nrm, mask, J):
    sh = mask.shape
    Q = pos[mask]
    N = nrm[mask]
    glove = np.zeros(len(Q), np.float32)
    pad = np.zeros(len(Q), np.float32)
    cuff = np.zeros(len(Q), np.float32)
    for s in ("L", "R"):
        wr = J[f"CC_Base_{s}_Hand"]
        fa = J[f"CC_Base_{s}_ForearmTwist02"]
        u = (wr - fa) / np.linalg.norm(wr - fa)
        t = (Q - wr) @ u
        hand = (t > -0.06) & (np.linalg.norm(Q - wr, axis=1) < 0.18)
        best = np.full(len(Q), np.inf)
        seg = np.zeros(len(Q), int)
        for f in ("Thumb", "Index", "Mid", "Ring", "Pinky"):
            j1, j2, j3 = (J[f"CC_Base_{s}_{f}{k}"] for k in (1, 2, 3))
            tip = j3 + (j3 - j2) * 0.85
            for k, (a, b) in enumerate(((j1, j2), (j2, j3), (j3, tip))):
                d, tt = seg_dist(Q, a, b)
                better = d < best
                best = np.where(better, d, best)
                seg = np.where(better, k + (1 if f == "Thumb" else 0), seg)
        palm_d, _ = seg_dist(Q, wr, (J[f"CC_Base_{s}_Mid1"] + J[f"CC_Base_{s}_Ring1"]) / 2)
        open_ = (seg >= 1) & (best < palm_d + 0.004)
        g = hand & ~open_
        glove = np.maximum(glove, g.astype(np.float32))
        back = np.cross(J[f"CC_Base_{s}_Index1"] - J[f"CC_Base_{s}_Pinky1"], u) * (1 if s == "L" else -1)
        back /= np.linalg.norm(back)
        knuck = [J[f"CC_Base_{s}_{f}1"] for f in ("Index", "Mid", "Ring", "Pinky")]
        kd, _ = seg_dist(Q, knuck[0], knuck[-1])
        pad = np.maximum(pad, (g & (kd < 0.014) & ((N @ back) > 0.2)).astype(np.float32))
        cuff = np.maximum(cuff, (hand & (t > -0.06) & (t < -0.012)).astype(np.float32))
    from scipy import ndimage
    def img(arr, blur):
        m = np.zeros(sh, np.float32)
        m[mask] = arr
        return ndimage.gaussian_filter(m, blur)
    gm, pm, cm = img(glove, 0.8), img(pad, 0.8), img(cuff, 0.6)
    col = np.zeros(pos.shape, np.float32) + SKIN_TONE * 0.92
    col = blend(col, [0.2, 0.13, 0.11], np.clip(noise3(pos, 200, 5) * 2 - 1.2, 0, 1) * 0.3)
    grain = 0.85 + 0.25 * rng_noise(sh, 90, 6)
    col = blend(col, LEATHER[None, None] * grain[..., None] * 1.3, np.clip(gm * 1.6, 0, 1))
    col = blend(col, [0.09, 0.085, 0.085], pm * 0.8)
    col = blend(col, [0.06, 0.055, 0.055], cm * 0.85)
    edge = np.clip(1 - np.abs(gm - 0.7) * 10, 0, 1)
    yy, xx = np.indices(sh)
    dash = (np.sin((xx + yy) * 1.1) > 0).astype(np.float32)
    col = blend(col, [0.22, 0.2, 0.19], edge * dash * 0.6)
    H = pm * 0.6 + cm * 0.3 + edge * 0.2
    rough = 0.55 - 0.15 * np.clip(gm, 0, 1)
    return dilate(col, mask), height_to_normal(dilate(H.astype(np.float32), mask), 1.5), dilate(rough.astype(np.float32), mask)


# ---- the coat -------------------------------------------------------------------------------------


def gothic_cross(pos, centre, arm, width, flare):
    """1 inside a Gothic cross on the coat's back (in the x-z plane): a long lower arm, flared
    trefoil ends; and its outline."""
    x = pos[..., 0] - centre[0]
    z = pos[..., 2] - centre[2]
    up, down, side = arm * 0.85, arm * 1.7, arm
    def bar(along, across, length):
        t = np.clip(along / length, 0, 1)
        half = width / 2 * (1 + flare * smoothstep(0.62, 1.0, t))
        return (along >= -width / 2) & (along <= length) & (np.abs(across) <= half)
    c = bar(z, x, up) | bar(-z, x, down) | bar(x, z, side) | bar(-x, z, side)
    # the trefoil's lobes at each end
    for ex, ez in ((0, up), (0, -down), (side, 0), (-side, 0)):
        for ox, oz in ((0, 0), (width * 0.62, 0), (-width * 0.62, 0), (0, width * 0.62), (0, -width * 0.62)):
            if ex == 0 and oz != 0:
                continue
            if ez == 0 and ox != 0:
                continue
            c |= np.hypot(x - ex - ox, z - ez - oz) < width * 0.45
    # the ring round the crossing
    r = np.hypot(x, z)
    ring = np.abs(r - arm * 0.48) < width * 0.13
    return c.astype(np.float32), ring.astype(np.float32)


def paint_coat(pos, nrm, mask, Lc):
    sh = mask.shape
    n1 = noise3(pos, 9, 81)
    n2 = noise3(pos, 40, 82)
    n3 = noise3(pos, 140, 83)
    col = np.zeros(pos.shape, np.float32) + LEATHER
    # Leather: a broad mottle, fine grain, pale wear on the folds and where it rubs.
    col *= (0.85 + 0.22 * (0.5 + 0.5 * n1))[..., None]
    grain = 0.5 + 0.5 * n3
    col *= (0.92 + 0.12 * grain)[..., None]
    wear = np.clip(n2 * 1.4 - 0.55, 0, 1)
    col = blend(col, [0.16, 0.14, 0.13], wear * 0.55)
    z = pos[..., 2]
    hips = float(Lc["Hips"][2])
    c = np.array([0.0, float(Lc["Hips"][1]) + 0.01])
    az = np.degrees(np.arctan2(pos[..., 0] - c[0], -(pos[..., 1] - c[1])))
    # The torn hem: frayed and darker within 6 cm of it, scuffed pale on the very edge.
    hem = UC.hem_line(az.ravel()).reshape(sh)
    above = z - hem
    near = (1 - smoothstep(0.0, 0.07, above)) * (z < 0.8)
    col = blend(col, [0.02, 0.018, 0.02], near * 0.6)
    fray = (1 - smoothstep(0.0, 0.012, above)) * (z < 0.8) * np.clip(0.6 + n3, 0, 1)
    col = blend(col, [0.2, 0.17, 0.15], fray * 0.6)
    # Slits torn up into the skirt from the hem.
    rng = np.random.default_rng(84)
    tears = np.zeros(sh, np.float32)
    for a0 in rng.uniform(-170, 170, 9):
        h0 = float(UC.hem_line(np.array([a0]))[0])
        L = rng.uniform(0.05, 0.12)
        da = (az - a0) * math.pi / 180 * 0.22
        t = (z - h0) / L
        w = 0.0035 * (1 - np.clip(t, 0, 1))
        tears = np.maximum(tears, ((t > 0) & (t < 1) & (np.abs(da) < w + 0.0008)).astype(np.float32))
    col = blend(col, [0.012, 0.01, 0.012], tears)
    # Seams: centre back, the side seams, the waist seam; stitching beside each.
    back = pos[..., 1] > c[1]
    seam = np.zeros(sh, np.float32)
    seam = np.maximum(seam, ((np.abs(pos[..., 0]) < 0.0018) & back & (z > 0.4)).astype(np.float32))
    for a_s in (95.0, -95.0):
        seam = np.maximum(seam, ((np.abs(az - a_s) < 0.7) & (z < hips + 0.35)).astype(np.float32))
    seam = np.maximum(seam, ((np.abs(z - (hips + 0.02)) < 0.0018) & (np.abs(az) > 66)).astype(np.float32))
    col = blend(col, [0.012, 0.01, 0.01], seam * 0.85)
    # The Gothic cross on the back, between the shoulder blades: tooled, filled with tarnished
    # silver thread, a ring round the crossing.
    cz = float(Lc["Neck"][2]) - 0.2
    cross, ring = gothic_cross(pos, (0.0, 0.0, cz), 0.085, 0.034, 0.9)
    cross *= back * (np.abs(pos[..., 0]) < 0.2)
    ring *= back * (np.abs(pos[..., 0]) < 0.2)
    from scipy import ndimage
    cs = ndimage.gaussian_filter(cross, 0.7)
    outline = np.clip(1 - np.abs(cs - 0.5) * 4, 0, 1) * (cs > 0.05)
    silver = np.array([0.5, 0.5, 0.52], np.float32) * (0.8 + 0.25 * (0.5 + 0.5 * n3))[..., None]
    col = blend(col, silver, np.clip(cs * 1.3, 0, 1) * 0.9)
    col = blend(col, silver * 0.8, ring * 0.85)
    col = blend(col, [0.01, 0.01, 0.01], outline * 0.8)
    metal = np.clip(cs * 1.3, 0, 1) * 0.7 + ring * 0.6
    H = grain * 0.15 + wear * 0.15 - seam * 0.6 + cs * 0.5 - outline * 0.4 + ring * 0.4 - tears * 0.5 + fray * 0.2
    rough = 0.5 - 0.12 * (0.5 + 0.5 * n1) + 0.2 * wear + 0.2 * near
    rough = rough * (1 - cs) + 0.35 * cs
    return (dilate(col, mask), height_to_normal(dilate(H.astype(np.float32), mask), 2.0),
            dilate(rough.astype(np.float32), mask), dilate(metal.astype(np.float32), mask))


def paint_lining(pos, nrm, mask, Lc):
    sh = mask.shape
    n1 = noise3(pos, 12, 91)
    col = np.zeros(pos.shape, np.float32) + BURGUNDY
    # Quilted satin: a diamond stitch grid, a sheen across it.
    q = pos * 1.0
    d1 = np.abs(((q[..., 2] + np.arctan2(q[..., 0], q[..., 1]) * 0.12) / 0.06) % 1 - 0.5)
    d2 = np.abs(((q[..., 2] - np.arctan2(q[..., 0], q[..., 1]) * 0.12) / 0.06) % 1 - 0.5)
    stitch = (np.minimum(d1, d2) < 0.03).astype(np.float32)
    puff = (np.minimum(d1, d2) * 2) ** 0.7
    col *= (0.75 + 0.35 * puff + 0.1 * n1)[..., None]
    col = blend(col, [0.14, 0.012, 0.02], stitch * 0.7)
    c = np.array([0.0, float(Lc["Hips"][1]) + 0.01])
    az = np.degrees(np.arctan2(pos[..., 0] - c[0], -(pos[..., 1] - c[1])))
    hem = UC.hem_line(az.ravel()).reshape(sh)
    near = (1 - smoothstep(0.0, 0.06, pos[..., 2] - hem)) * (pos[..., 2] < 0.8)
    col = blend(col, [0.08, 0.02, 0.02], near * 0.6)
    H = puff * 0.5 - stitch * 0.4
    rough = 0.32 + 0.2 * near
    return dilate(col, mask), height_to_normal(dilate(H.astype(np.float32), mask), 1.6), dilate(rough.astype(np.float32), mask)


# ---- the mask ---------------------------------------------------------------------------------------


def paint_mask(pos, nrm, mask, info):
    """Black cloth printed with the lower half of a skull in worn bone-white: the maxilla and the
    jaw (from the nose's bridge to the chin), the nose cavity, the cheek hollows, two rows of
    teeth with the mouth's line between them."""
    sh = mask.shape
    az, el = head_angles(pos, info["C"])
    A, E = np.abs(az), el
    n1 = noise3(pos, 160, 61)
    col = np.zeros(pos.shape, np.float32) + [0.085, 0.085, 0.09]
    yy, xx = np.indices(sh)
    weave = 0.5 + 0.5 * np.sin(xx * 1.6) * np.sin(yy * 1.6)
    col *= (0.85 + 0.3 * weave)[..., None]
    top = 7.0 - 0.0045 * A ** 2
    bot = -60.0 + 0.0075 * A ** 2
    bone = ((E < top) & (E > bot) & (A < 50)).astype(np.float32)
    dark = np.zeros(sh, np.float32)
    # the nose cavity: an inverted heart (narrow at the bridge, two lobes at its foot)
    t = np.clip((6.0 - E) / 14.0, 0, 1)
    half = 1.5 + 6.0 * t ** 0.8 - 2.0 * np.exp(-(A / 1.6) ** 2) * (t > 0.85)
    dark = np.maximum(dark, ((E < 6.0) & (E > -8.0) & (A < half)).astype(np.float32))
    # the cheek hollows under the cheekbones
    dark = np.maximum(dark, ((((A - 36) / 11.0) ** 2 + ((E + 12) / 8.0) ** 2) < 1).astype(np.float32))
    # the teeth: two rows, the mouth's line between, the gums' lines round them, gaps between
    mouth = -27.0 + 0.0028 * A ** 2
    rows = (E > mouth - 10) & (E < mouth + 9) & (A < 36)
    width = 5.4 - A * 0.04
    gaps = (np.abs(((az + width / 2) / width) % 1 - 0.5) > 0.42) & rows
    lines = rows & ((np.abs(E - mouth) < 1.1) | (np.abs(E - (mouth + 9)) < 0.8) | (np.abs(E - (mouth - 10)) < 0.8))
    dark = np.maximum(dark, (gaps | lines).astype(np.float32))
    # the jaw's outline
    dark = np.maximum(dark, ((np.abs(E - (bot + 1.2)) < 0.9) & (A < 50)).astype(np.float32))
    from scipy import ndimage
    bone = ndimage.gaussian_filter(bone * (1 - dark), 0.6)
    worn = np.clip(0.8 + 0.3 * noise3(pos, 90, 63) - 0.35 * np.clip(n1 * 1.5 - 0.5, 0, 1), 0.3, 1)
    col = blend(col, [0.72, 0.7, 0.64], bone * worn * 0.9)
    f = U.mask_field(az, el)
    rim = 1 - smoothstep(0, 4, f)
    col = blend(col, [0.05, 0.05, 0.055], rim * 0.6)
    H = weave * 0.3 + bone * 0.15 + rim * 0.4
    return dilate(col, mask), height_to_normal(dilate(H.astype(np.float32), mask), 1.2), np.full(sh, 0.9, np.float32)


# ---- shirt, trousers, scarf, hair ------------------------------------------------------------------


def paint_shirt(pos, nrm, mask, field):
    sh = mask.shape
    x, y, z = pos[..., 0], pos[..., 1], pos[..., 2]
    col = np.zeros(pos.shape, np.float32) + [0.1, 0.1, 0.11]
    n = noise3(pos, 30, 101)
    col *= (0.9 + 0.15 * n)[..., None]
    # The waistcoat over the front: a V to the collar's sides, down to the trousers; its two
    # fronts meet at the centre, six buttons down it; pinstripes; welt pockets.
    front = y < 0.04
    vz = 1.42 + np.abs(x) * 1.3
    vest = front & (z < vz) & (np.abs(x) < 0.2)
    vest |= (~front) & (z < 1.5)  # its back panel
    vest = vest.astype(np.float32)
    stripe = (np.abs(((x + 0.002) / 0.011) % 1 - 0.5) < 0.06).astype(np.float32) * front
    vcol = np.array([0.2, 0.19, 0.2], np.float32) * (0.9 + 0.12 * n[..., None])
    vcol = blend(vcol, [0.32, 0.32, 0.33], stripe * 0.5)
    col = blend(col, vcol, vest)
    edge = vest * ((np.abs(z - vz) < 0.004) | (np.abs(x) < 0.0018)) * front
    col = blend(col, [0.02, 0.02, 0.022], edge)
    btn = np.zeros(sh, np.float32)
    for bz in np.linspace(1.135, 1.38, 6):
        btn = np.maximum(btn, (np.hypot(x - 0.006, z - bz) < 0.0055).astype(np.float32) * front)
    col = blend(col, [0.55, 0.55, 0.58], btn)
    for sx in (1, -1):
        pk = front & (np.abs(x - 0.09 * sx) < 0.03) & (np.abs(z - 1.2) < 0.003)
        col = blend(col, [0.02, 0.02, 0.02], pk.astype(np.float32))
    H = vest * 0.2 + btn * 0.8 - edge * 0.4 + stripe * 0.05
    return (dilate(col, mask), height_to_normal(dilate(H.astype(np.float32), mask), 1.5),
            dilate((0.8 - 0.4 * btn).astype(np.float32), mask), dilate((btn * 0.9).astype(np.float32), mask))


def paint_trousers(pos, nrm, mask, Lc):
    sh = mask.shape
    col = np.zeros(pos.shape, np.float32) + [0.16, 0.16, 0.17]
    yy, xx = np.indices(sh).astype(np.float32)
    twill = 0.5 + 0.5 * np.sin((xx + yy) * 1.3)
    n = noise3(pos, 18, 111)
    col *= (0.88 + 0.1 * twill + 0.1 * n)[..., None]
    Q = pos
    patch = np.zeros(sh, np.float32)
    for s in ("Left", "Right"):
        k = np.asarray(Lc[s + "Leg"])
        d = np.abs(Q[..., 2] - k[2])
        patch = np.maximum(patch, ((d < 0.11) & (Q[..., 1] < k[1] + 0.01)).astype(np.float32))
    seat = ((Q[..., 1] > 0.02) & (Q[..., 2] > 0.82) & (Q[..., 2] < 1.02)).astype(np.float32)
    patch = np.maximum(patch, seat)
    from scipy import ndimage
    pe = ndimage.gaussian_filter(patch, 0.8)
    stitch = np.clip(1 - np.abs(pe - 0.5) * 4, 0, 1) * (np.sin((xx - yy) * 1.4) > 0)
    col = blend(col, [0.08, 0.078, 0.085], patch * 0.8)
    col = blend(col, [0.16, 0.15, 0.15], stitch * 0.5)
    dust = smoothstep(0.5, 0.25, Q[..., 2]) * (0.4 + 0.3 * noise3(pos, 20, 112))
    col = blend(col, [0.22, 0.19, 0.16], np.clip(dust, 0, 0.5))
    H = twill * 0.2 + patch * 0.3 + stitch * 0.3
    return dilate(col, mask), height_to_normal(dilate(H.astype(np.float32), mask), 1.5), np.full(sh, 0.88, np.float32)


def paint_scarf(size=256):
    v, u = np.mgrid[0:size, 0:size].astype(np.float32) / size
    knit = 0.5 + 0.5 * np.sin(u * 2 * math.pi * 40) * np.sin(v * 2 * math.pi * 26)
    n = rng_noise((size, size), 20, 121)
    col = BURGUNDY * 1.15 * (0.8 + 0.25 * knit[..., None] + 0.15 * n[..., None])
    return np.clip(col, 0, 1), height_to_normal(knit * 0.6, 1.8), 0.92, 0.0


def paint_hair(pos, nrm, mask):
    sh = mask.shape
    strands = noise3(pos * np.array([1.0, 1.0, 0.08], np.float32), 260, 131)
    coarse = noise3(pos * np.array([1.0, 1.0, 0.15], np.float32), 60, 132)
    col = np.array([0.17, 0.105, 0.065], np.float32) * (0.75 + 0.3 * strands[..., None] + 0.2 * coarse[..., None])
    col = blend(col, [0.2, 0.13, 0.08], np.clip(strands * 2 - 1.3, 0, 1) * 0.5)
    H = 0.5 + 0.5 * strands
    return dilate(col, mask), height_to_normal(dilate(H.astype(np.float32), mask), 2.2), np.full(sh, 0.6, np.float32)


# ---- metal and leather cells -------------------------------------------------------------------------


def paint_engraved(size=256):
    """Polished steel, darkened in its engraving: a cross in the middle, scrollwork round it, a
    border (the plates' UVs: planar, up the plate)."""
    v, u = np.mgrid[0:size, 0:size].astype(np.float32) / size
    v = 1 - v
    x, y = u - 0.5, v - 0.5
    cross = ((np.abs(x) < 0.05) & (np.abs(y) < 0.3)) | ((np.abs(y - 0.08) < 0.05) & (np.abs(x) < 0.2))
    from scipy import ndimage
    cr = ndimage.gaussian_filter(cross.astype(np.float32), 1.0)
    outline = np.clip(1 - np.abs(cr - 0.5) * 4, 0, 1)
    r = np.hypot(x, y)
    th = np.arctan2(y, x)
    scroll = (np.abs(np.sin(r * 70 + th * 3)) < 0.12) & (r > 0.33) & (r < 0.46)
    border = (np.maximum(np.abs(x), np.abs(y)) > 0.44) & (np.maximum(np.abs(x), np.abs(y)) < 0.465)
    eng = np.clip(outline + scroll + border, 0, 1)
    n = rng_noise((size, size), 30, 141)
    col = np.array([0.74, 0.74, 0.76], np.float32) * (0.85 + 0.2 * n[..., None])
    col = blend(col, [0.16, 0.16, 0.17], eng * 0.8)
    col = blend(col, [0.86, 0.86, 0.88], cr * 0.4)
    H = cr * 0.6 - eng * 0.6
    return col, height_to_normal(H, 2.5), (0.34 + 0.3 * eng).astype(np.float32), (0.7 - 0.4 * eng).astype(np.float32)


def paint_tooled(size=256):
    """Dark brown tooled leather (the bracers: u round the arm, v along it): a border, a running
    vine, stitching at the edges."""
    v, u = np.mgrid[0:size, 0:size].astype(np.float32) / size
    v = 1 - v
    n = rng_noise((size, size), 16, 151)
    col = BROWN * 0.55 * (0.85 + 0.3 * n[..., None])
    vine = np.abs(np.sin(v * 2 * math.pi * 3 + np.sin(u * 2 * math.pi * 4) * 1.2)) < 0.12
    leaf = np.abs(np.sin(u * 2 * math.pi * 8) * np.sin(v * 2 * math.pi * 6)) > 0.93
    border = (v < 0.06) | (v > 0.94)
    stitch = ((np.abs(v - 0.035) < 0.008) | (np.abs(v - 0.965) < 0.008)) & (np.sin(u * 2 * math.pi * 60) > 0)
    eng = (vine | leaf).astype(np.float32)
    col = blend(col, [0.05, 0.03, 0.02], eng * 0.7)
    col = blend(col, BROWN * 0.35, border.astype(np.float32) * 0.6)
    col = blend(col, [0.5, 0.42, 0.3], stitch.astype(np.float32) * 0.8)
    H = -eng * 0.5 + border * 0.2 + stitch * 0.3
    return col, height_to_normal(H.astype(np.float32), 2.0), 0.6, 0.0


def flat_cell(color, size, seed, amount=0.12, rough=0.6, metal=0.0, scale=8, height=0.4):
    n = rng_noise((size, size), scale, seed)
    col = np.asarray(color, np.float32)[None, None] * (1 - amount + 2 * amount * n[..., None])
    return np.clip(col, 0, 1), height_to_normal(n * height, 1.5), rough, metal


def paint_leather(size=128):
    n = rng_noise((size, size), 10, 161)
    n2 = rng_noise((size, size), 40, 162)
    col = BROWN * (0.75 + 0.3 * n[..., None]) * (0.9 + 0.15 * n2[..., None])
    v, u = np.mgrid[0:size, 0:size].astype(np.float32) / size
    stitch = ((np.abs(v - 0.06) < 0.012) | (np.abs(v - 0.94) < 0.012)) & (np.sin(u * 2 * math.pi * 30) > 0)
    col = blend(col, [0.45, 0.36, 0.24], stitch.astype(np.float32) * 0.7)
    return col, height_to_normal(n2 * 0.4 + stitch * 0.3, 1.6), 0.62, 0.0


def paint_feather(size=128):
    v, u = np.mgrid[0:size, 0:size].astype(np.float32) / size
    barbs = 0.5 + 0.5 * np.sin((u * 3 + v) * 2 * math.pi * 18)
    col = np.array([0.46, 0.035, 0.05], np.float32) * (0.6 + 0.5 * barbs[..., None])
    col = blend(col, [0.03, 0.01, 0.012], smoothstep(0.6, 1.0, v) * 0.8)
    return col, height_to_normal(barbs * 0.5, 2.0), 0.7, 0.0


# ---- the atlas -------------------------------------------------------------------------------------


def coat_faces(coat):
    me = coat.data
    a = me.attributes.get("lining")
    if a is None:
        return np.zeros(len(me.polygons), bool)
    v = np.empty(len(me.polygons), np.int8 if a.data_type == "INT8" else np.int32)
    a.data.foreach_get("value", v)
    return v.astype(bool)


def pack_boot(boot, maps, size):
    """The boot's three materials (boot, straps, buckles) into one cell: the boot the left three
    quarters, the straps the top right quarter, the buckles the bottom right; returns the maps."""
    me = boot.data
    mi = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get("material_index", mi)
    names = [m.name for m in me.materials]
    rects = {}
    order = sorted(range(len(names)), key=lambda i: 0 if names[i] == "BOOT" else (1 if "BELT" in names[i] else 2))
    layout = [(0.0, 0.0, 0.75, 1.0), (0.75, 0.5, 1.0, 1.0), (0.75, 0.0, 1.0, 0.5)]
    col = np.zeros((size, size, 3), np.float32)
    nrm = np.zeros((size // 2, size // 2, 3), np.float32) + [0.5, 0.5, 1.0]
    rough = np.full((size, size), 0.6, np.float32)
    metal = np.zeros((size, size), np.float32)
    uv = me.uv_layers.active.data
    a = np.empty(len(uv) * 2)
    uv.foreach_get("uv", a)
    a = a.reshape(-1, 2)
    for k, i in enumerate(order[:3]):
        fm = mi == i
        if not fm.any():
            continue
        sel = np.zeros(len(a), bool)
        for fi in np.nonzero(fm)[0]:
            sel[list(me.polygons[int(fi)].loop_indices)] = True
        lo, hi = a[sel].min(0), a[sel].max(0)
        r0, s0, r1, s1 = layout[k]
        t = (a[sel] - lo) / np.maximum(hi - lo, 1e-6)
        a[sel, 0] = r0 + t[:, 0] * (r1 - r0)
        a[sel, 1] = s0 + t[:, 1] * (s1 - s0)
        m = maps[names[i]]
        x0, x1 = int(r0 * size), int(r1 * size)
        y0, y1 = int((1 - s1) * size), int((1 - s0) * size)
        im = Image.open(m["baseColor"]).convert("RGB")
        crop = (lo[0], lo[1], hi[0], hi[1])
        c = crop_full(im, crop, (x1 - x0, y1 - y0))
        col[y0:y1, x0:x1] = c * 0.8  # a little blacker
        im = Image.open(m["normal"]).convert("RGB")
        nrm[y0 // 2:y1 // 2, x0 // 2:x1 // 2] = crop_full(im, crop, ((x1 - x0) // 2, (y1 - y0) // 2))
        im = Image.open(m["metallicRoughness"]).convert("RGB")
        mr = crop_full(im, crop, (x1 - x0, y1 - y0))
        rough[y0:y1, x0:x1] = mr[..., 1]
        metal[y0:y1, x0:x1] = mr[..., 2]
    uv.foreach_set("uv", a.ravel())
    return col, nrm, rough, metal


def crop_full(im, crop, wh):
    w, h = im.size
    u0, v0, u1, v1 = crop
    if u0 >= 0 and v0 >= 0 and u1 <= 1 and v1 <= 1:
        im = im.crop((int(u0 * w), int((1 - v1) * h), max(int(u0 * w) + 1, int(math.ceil(u1 * w))),
                      max(int((1 - v1) * h) + 1, int(math.ceil((1 - v0) * h)))))
    return np.asarray(im.resize(wh, Image.LANCZOS)).astype(np.float32) / 255


def build(objs, boots, Lc, J, marks, mask_info, extra, fast=False):
    """Paint every cell, move every part's UVs into its cell; the atlas material."""
    A = T.Atlas("the_undertaker", {"cells": CELLS})
    k = 2 if fast else 1
    skin = objs["skin"]
    part = D.part_of_faces(skin)
    imgs = {m.name.replace("part-", ""): (m.get("image", ""), m.get("normal_image", "")) for m in skin.data.materials}
    done = set()
    # The head (its own UVs: the face's map), the eyes.
    for name, size in (("head", 1024 // k), ("eye", 128)):
        fm = part == name
        if not fm.any():
            continue
        pos, nrm, mask = raster(skin, size, fm)
        img, nimg = imgs.get(name, ("", ""))
        if name == "eye":
            col = load(img, size) if img else np.full((size, size, 3), 0.8, np.float32)
            A.paste(name, color=col, normal=flat_normal(size // 2), rough=0.2)
        else:
            col = load(img, size) if img else np.zeros((size, size, 3), np.float32) + SKIN_TONE
            col, rough, H = paint_head(col, pos, nrm, mask, marks)
            normal = load(nimg, size // 2) if nimg else flat_normal(size // 2)
            hn = height_to_normal(H[::2, ::2].astype(np.float32), 3.0)
            normal = np.clip(normal + (hn - [0.5, 0.5, 1.0]), 0, 1)
            m2 = mask.reshape(size // 2, 2, size // 2, 2).all(axis=(1, 3))
            A.paste(name, color=dilate(col, mask), normal=dilate(normal, m2), rough=dilate(rough, mask))
        uv_into(skin, name, fm)
    # The hands (and the wrists' margin): new UVs over what is left of the arms.
    fm = part == "arm"
    if fm.any():
        smart_uv(skin, fm, 0.01)
        normalize_uv(skin, fm)
        pos, nrm, mask = raster(skin, 512 // k, fm)
        col, nm, rough = paint_hands(pos, nrm, mask, J)
        A.paste("arm", color=col, normal=nm, rough=rough)
        uv_into(skin, "arm", fm)
    fm = (part == "body") | (part == "leg")
    if fm.any():
        col, nm, rough, metal = flat_cell(SKIN_TONE * 0.85, 128, 3, 0.08, 0.6)
        A.paste("body", color=col, normal=nm, rough=rough)
        smart_uv(skin, fm, 0.02)
        normalize_uv(skin, fm)
        uv_into(skin, "body", fm)
    done.add("skin")
    # The coat and its lining.
    coat = objs["coat"]
    lin = coat_faces(coat)
    coat_uv(coat, Lc, np.ones(len(lin), bool))
    pos, nrm, mask = raster(coat, 1024 // k, ~lin)
    col, nm, rough, metal = paint_coat(pos, nrm, mask, Lc)
    A.paste("coat", color=col, normal=nm, rough=rough, metal=metal)
    uv_into(coat, "coat", ~lin)
    if lin.any():
        pos, nrm, mask = raster(coat, 512 // k, lin)
        col, nm, rough = paint_lining(pos, nrm, mask, Lc)
        A.paste("lining", color=col, normal=nm, rough=rough)
        uv_into(coat, "lining", lin)
    done.add("coat")
    # The mask (its UVs: the angle grid).
    m = objs["mask"]
    pos, nrm, mask = raster(m, 512 // k)
    col, nm, rough = paint_mask(pos, nrm, mask, mask_info)
    A.paste("mask", color=col, normal=nm, rough=rough)
    uv_into(m, "mask")
    done.add("mask")
    # Shirt, trousers, hair.
    for key, cell, size, fn in (("shirt", "shirt", 512, lambda p, n, mk: paint_shirt(p, n, mk, extra["shirt_field"])),
                                ("trousers", "trousers", 512, lambda p, n, mk: paint_trousers(p, n, mk, Lc))):
        o = objs[key]
        if key == "shirt":
            zr = S.verts(o)[:, 2]
            lo_, hi_ = float(zr.min()), float(zr.max())
            set_loop_uv(o, lambda Q: np.stack([around(Q, (0.0, 0.01), cut_front=False), (Q[:, 2] - lo_) / (hi_ - lo_)], 1))
        else:
            smart_uv(o, None, 0.008, angle=75)
        pos, nrm, mask = raster(o, size // k)
        res = fn(pos, nrm, mask)
        A.paste(cell, color=res[0], normal=res[1], rough=res[2], metal=res[3] if len(res) > 3 else 0.0)
        uv_into(o, cell)
        done.add(key)
    hair = [objs["curtain"], objs["locks"]]
    from sakura_geo import join as _join
    hc_ = (marks["centre"][0], marks["centre"][1])
    zall = np.concatenate([S.verts(o)[:, 2] for o in hair])
    hz0, hz1 = float(zall.min()), float(zall.max())
    for o in hair:
        set_loop_uv(o, lambda Q: np.stack([around(Q, hc_, cut_front=True), (Q[:, 2] - hz0) / (hz1 - hz0)], 1))
    # (both in one cell: the locks' UVs in its right third, the curtain's in the rest)
    for o, (a0, a1) in zip(hair, ((0.0, 0.66), (0.67, 1.0))):
        uv = o.data.uv_layers.active.data
        arr = np.empty(len(uv) * 2)
        uv.foreach_get("uv", arr)
        arr = arr.reshape(-1, 2)
        arr[:, 0] = a0 + arr[:, 0] * (a1 - a0)
        uv.foreach_set("uv", arr.ravel())
    size = 256 if fast else 512
    col = np.zeros((size, size, 3), np.float32)
    nmap = np.zeros((size // 2, size // 2, 3), np.float32) + [0.5, 0.5, 1.0]
    for o in hair:
        pos, nrm, mask = raster(o, size)
        c, n_, r = paint_hair(pos, nrm, mask)
        col = np.where(mask[..., None], c, col)
        m2 = mask[::2, ::2]
        nmap = np.where(m2[..., None], n_[::2, ::2] if n_.shape[0] == size else n_, nmap)
    allm = np.any(col > 0, -1)
    A.paste("hair", color=dilate(col, allm), normal=nmap, rough=0.6)
    for o in hair:
        uv_into(o, "hair")
        done.add(o.name[4:])
    # The hat: its own map, dyed black.
    hat = objs["hat"]
    crop = normalize_uv(hat)
    hc = crop_map(extra["hat"]["baseColor"], crop, 512 // k)
    g = hc.mean(-1, keepdims=True)
    hc = np.clip(g * 0.32 + hc * 0.06, 0, 1)
    hn = crop_map(extra["hat"]["normal"], crop, 256 // k)
    A.paste("hat", color=hc, normal=hn, rough=0.62)
    uv_into(hat, "hat")
    done.add("hat")
    # The holsters: their own map.
    hol = [o for key, o in objs.items() if key.startswith("holster-")]
    if hol:
        crop = (0, 0, 1, 1)
        for o in hol:
            crop = normalize_uv(o)
        col = crop_map(extra["holster"]["baseColor"], crop, 256)
        nm = crop_map(extra["holster"]["normal"], crop, 128)
        A.paste("holster", color=col * 0.85, normal=nm, rough=0.7)
        for o in hol:
            uv_into(o, "holster")
            done.add(o.name[4:])
    # The boots: their three maps packed.
    bsrc = boots["objects"][0]
    col, nm, rough, metal = pack_boot(bsrc, boots["tex"], 512 // k)
    A.paste("boots", color=col, normal=nm, rough=rough, metal=metal)
    uv_into(bsrc, "boots")
    # Engraved plates: planar UVs up each plate; the bracers round the arm.
    for key, o in objs.items():
        if key.startswith(("knee-", "pauldron")):
            P = S.verts(o)
            c = P.mean(0)
            Ctr = P - c
            _, _, Vt = np.linalg.svd(Ctr, full_matrices=False)
            nrm_ = Vt[2]
            up = np.array([0, 0, 1.0]) - nrm_ * nrm_[2]
            if np.linalg.norm(up) < 0.2:
                up = Vt[0]
            up /= np.linalg.norm(up)
            right = np.cross(up, nrm_)
            ext = np.abs(Ctr @ right).max() * 2.05, np.abs(Ctr @ up).max() * 2.05
            planar_uv(o, c, right, up, *ext)
        elif key.startswith("bracer-"):
            side = key.split("-")[1]
            cylinder_uv(o, np.asarray(Lc[side + "ForeArm"]), np.asarray(Lc[side + "Hand"]))
    col, nm, rough, metal = paint_engraved(256 // k)
    A.paste("engraved", color=col, normal=nm, rough=rough, metal=metal)
    col, nm, rough, metal = paint_tooled(256 // k)
    A.paste("tooled", color=col, normal=nm, rough=rough, metal=metal)
    col, nm, rough, metal = paint_leather(128)
    A.paste("leather", color=col, normal=nm, rough=rough)
    col, nm, rough, metal = flat_cell([0.8, 0.8, 0.82], 128, 171, 0.12, 0.32, 0.7, 6, 0.15)
    A.paste("silver", color=col, normal=nm, rough=rough, metal=metal)
    col, nm, rough, metal = flat_cell([0.86, 0.64, 0.3], 128, 172, 0.1, 0.34, 0.7, 6, 0.1)
    A.paste("brass", color=col, normal=nm, rough=rough, metal=metal)
    col, nm, rough, metal = paint_feather(128)
    A.paste("feather", color=col, normal=nm, rough=rough)
    col, nm, rough, metal = paint_scarf(256 // k)
    A.paste("scarf", color=col, normal=nm, rough=rough)
    col, nm, rough, metal = flat_cell([0.12, 0.12, 0.13], 128, 173, 0.1, 0.45, 0.9, 6, 0.2)
    A.paste("darkmetal", color=col, normal=nm, rough=rough, metal=metal)
    col, nm, rough, metal = flat_cell([0.05, 0.05, 0.055], 128, 174, 0.1, 0.85, 0.0, 6, 0.3)
    A.paste("cloth", color=col, normal=nm, rough=rough)
    for key, o in objs.items():
        if key in done or o.name[4:] in done:
            continue
        cell = next((c for c, names in GEAR.items() if any(key.startswith(n) for n in names)), None)
        if cell is None:
            cell = "leather"
        if key.startswith(("knee-", "pauldron", "bracer-")):
            pass
        elif cell in ("silver", "brass", "leather", "cloth"):
            const_uv(o)
        elif cell == "scarf":
            zr = S.verts(o)[:, 2]
            set_loop_uv(o, lambda Q: np.stack([around(Q, (0.0, 0.01), cut_front=False), (Q[:, 2] - 1.4) / 0.3], 1))
        elif cell == "feather":
            Q = S.verts(o)
            lo_, hi_ = Q.min(0), Q.max(0)
            set_loop_uv(o, lambda R: np.stack([(R[:, 1] - lo_[1]) / max(hi_[1] - lo_[1], 1e-6), (R[:, 2] - lo_[2]) / max(hi_[2] - lo_[2], 1e-6)], 1))
        else:
            smart_uv(o, None, 0.02)
        uv_into(o, cell)
    A.done = set(CELLS)
    mat = A.material()
    for o in list(objs.values()) + list(boots["objects"]):
        o.data.materials.clear()
        o.data.materials.append(mat)
    return mat


# ---- first person ----------------------------------------------------------------------------------


def forearm_texture(w=1024, h=512, seed=31):
    """The first-person forearm (fitted-rifle-hands.ts UVs: u round the arm, 0.5 toward the
    camera; v from the wrist, 0, to the elbow, 1): the duster's black leather sleeve, its cuff at
    the wrist, and over it the tooled brown forearm guard (as in third person: from the wrist to
    two thirds up), two straps with silver buckles toward the camera, stitched edges."""
    u = np.linspace(0, 1, w, dtype=np.float32)[None, :].repeat(h, 0)
    v = np.linspace(1, 0, h, dtype=np.float32)[:, None].repeat(w, 1)
    side = np.abs(u - 0.5) * 2
    n1 = rng_noise((h, w), 40, seed)
    n2 = rng_noise((h, w), 8, seed + 1)
    col = LEATHER[None, None] * (0.85 + 0.25 * n1[..., None])
    wear = np.clip(n2 * 1.6 - 0.9, 0, 1)
    col = blend(col, [0.22, 0.2, 0.19], wear * 0.4)
    # The sleeve's cuff: a turned band at the wrist, stitched.
    cuff = v < 0.07
    col = np.where(cuff[..., None], col * 0.8, col)
    stitch = (np.abs(v - 0.072) < 0.004) & (np.sin(u * 2 * np.pi * 90) > 0.2)
    col = blend(col, [0.3, 0.28, 0.27], stitch.astype(np.float32) * 0.8)
    # The guard: v 0.09 .. 0.62.
    lo, hi = 0.09, 0.62
    g = (v > lo) & (v < hi)
    a = np.clip((v - lo) / (hi - lo), 0, 1)
    gl = BROWN[None, None] * 0.62 * (0.85 + 0.3 * rng_noise((h, w), 12, seed + 2)[..., None])
    vine = np.abs(np.sin(a * 2 * np.pi * 2.5 + np.sin(u * 2 * np.pi * 5) * 1.2)) < 0.1
    border = (a < 0.05) | (a > 0.95)
    eng = vine.astype(np.float32) * (1 - border)
    gl = blend(gl, [0.06, 0.035, 0.02], eng * 0.7)
    gl = blend(gl, BROWN * 0.35, border.astype(np.float32) * 0.6)
    st = ((np.abs(a - 0.025) < 0.008) | (np.abs(a - 0.975) < 0.008)) & (np.sin(u * 2 * np.pi * 80) > 0.2)
    gl = blend(gl, [0.52, 0.44, 0.32], st.astype(np.float32) * 0.85)
    # Two straps across it, each with a silver buckle toward the camera.
    for t0 in (0.28, 0.72):
        sb = np.abs(a - t0) < 0.045
        gl = np.where(sb[..., None], BROWN[None, None] * 0.42 * (0.9 + 0.2 * n1[..., None]), gl)
        bx = (np.abs(u - 0.5) < 0.035) & (np.abs(a - t0) < 0.065)
        inner = (np.abs(u - 0.5) < 0.022) & (np.abs(a - t0) < 0.045)
        silver = np.array([0.78, 0.78, 0.8], np.float32) * (0.8 + 0.3 * (1 - side[..., None]))
        gl = np.where((bx & ~inner)[..., None], silver, gl)
    gl = gl * (1 - 0.22 * side[..., None] ** 1.5)
    col = np.where(g[..., None], gl, col * (1 - 0.25 * side[..., None] ** 1.5))
    d = np.minimum(np.abs(v - lo), np.abs(v - hi))
    col = np.where(g[..., None], col, col * (0.75 + 0.25 * np.clip(d / 0.03, 0, 1))[..., None])
    return Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8))
