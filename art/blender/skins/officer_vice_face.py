"""
Officer Vice's own face (owner, 2026-12-05: "new face", not Sakura Rogue's or Mad Queen's):
Alexander Antipov's Female Head Textured (`sources/head`, CC BY 4.0) on Anna's head.

The download is a single textured scan-style head (no CC4 topology, no rig), so instead of
swapping meshes the face is *wrapped*: Anna's own head (her topology, facial weights, eyes and
lashes, everything the pipeline reads) is moved onto Antipov's surface over the face, and the
head's colour is sampled from Antipov's texture at every texel's position (officer_vice_tex).

1. `load()`: the head mesh in metres, with its UVs and its 4096 diffuse.
2. `align(...)`: a similarity (Umeyama) from Antipov's eyes and nose tip onto Anna's.
3. `wrap(skin, J)`: each of Anna's face vertices moved to the aligned surface (along its normal,
   at most 12 mm), the displacement smoothed over the mesh and faded out toward the ears, the
   scalp, under the jaw and round each eye (her own lids stay closed round her eyeballs).
4. `Sampler`: nearest point on the aligned surface -> its UV -> colour, for the texture pass.
"""
import bpy, os
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import skinlib as S
import sakura_geo as G
import sakura_design as SD

SRC = os.path.join(S.HERE, "sources", "head", "scene.gltf")
TEX = os.path.join(S.HERE, "sources", "head", "textures", "HeadMaterial_diffuse.png")


def _import():
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=SRC)
    new = [o for o in bpy.data.objects if o not in before]
    out = {}
    for o in new:
        if o.type != "MESH":
            continue
        me = o.data
        mw = np.array(o.matrix_world)
        P = np.array([v.co for v in me.vertices])
        P = (P @ mw[:3, :3].T + mw[:3, 3]) * 0.01
        I = np.array([list(p.vertices) for p in me.polygons if len(p.vertices) == 3])
        uv = me.uv_layers.active.data if me.uv_layers else None
        UVv = np.zeros((len(P), 2))
        if uv is not None:
            for p in me.polygons:
                for li, vi in zip(p.loop_indices, p.vertices):
                    UVv[vi] = uv[li].uv
        out[o.name.split("_")[0]] = (P, I, UVv)
    for o in new:
        bpy.data.objects.remove(o)
    return out


class Head:
    def __init__(self):
        parts = _import()
        self.P, self.I, self.UV = parts["HeadMesh"]
        self.eyes = {k: parts[f"{k}Eyeball"][0].mean(0) for k in ("Left", "Right")}

    def nose_tip(self):
        P = self.P
        ez = (self.eyes["Left"][2] + self.eyes["Right"][2]) / 2
        m = (np.abs(P[:, 0]) < 0.006) & (P[:, 2] < ez - 0.01) & (P[:, 2] > ez - 0.07)
        return P[m][np.argmin(P[m, 1])]

    def transform(self, s, R, t):
        self.P = (s * (R @ self.P.T)).T + t
        self.eyes = {k: s * R @ v + t for k, v in self.eyes.items()}
        self.tree = BVHTree.FromPolygons([tuple(p) for p in self.P], [tuple(f) for f in self.I])


def anna_nose_tip(skin, J):
    P = S.verts(skin)
    head = head_vertices(skin)
    ez = (J["CC_Base_L_Eye"][2] + J["CC_Base_R_Eye"][2]) / 2
    m = head & (np.abs(P[:, 0]) < 0.006) & (P[:, 2] < ez - 0.01) & (P[:, 2] > ez - 0.07)
    return P[m][np.argmin(P[m, 1])]


def head_vertices(skin):
    part = SD.part_of_faces(skin)
    hv = np.zeros(len(skin.data.vertices), bool)
    for p, k in zip(skin.data.polygons, part):
        if k == "head":
            hv[list(p.vertices)] = True
    return hv


def similarity(src, dst):
    ms, md = src.mean(0), dst.mean(0)
    A, Bm = src - ms, dst - md
    U, Sg, Vt = np.linalg.svd(Bm.T @ A / len(src))
    Dg = np.eye(3)
    if np.linalg.det(U @ Vt) < 0:
        Dg[2, 2] = -1
    R = U @ Dg @ Vt
    s = np.trace(np.diag(Sg) @ Dg) / (A ** 2).sum(1).mean()
    return s, R, md - s * R @ ms


def align(head, skin, J):
    """Antipov's head onto Anna's: eyes and nose tip (a similarity: no shear, no stretch)."""
    src = np.array([head.eyes["Left"], head.eyes["Right"], head.nose_tip()])
    dst = np.array([J["CC_Base_L_Eye"], J["CC_Base_R_Eye"], anna_nose_tip(skin, J)])
    s, R, t = similarity(src, dst)
    head.transform(s, R, t)
    res = np.linalg.norm((s * (R @ src.T)).T + t - dst, axis=1)
    print(f"[officer_vice] face align: scale {s:.4f}, residual {res.max() * 1000:.1f} mm", flush=True)
    return head


def face_weight(P, J):
    """1 over the face (brow to chin, cheek to cheek), fading out over 1.5-2 cm; 0 round each
    eyeball (her lids stay hers) and on the ears, scalp and under the jaw."""
    eL, eR = np.asarray(J["CC_Base_L_Eye"]), np.asarray(J["CC_Base_R_Eye"])
    ez = (eL[2] + eR[2]) / 2
    c = (eL + eR) / 2 + np.array([0, 0.05, 0])  # inside the head, behind the eyes
    d = P - c
    az = np.degrees(np.arctan2(d[:, 0], -d[:, 1]))
    sm = lambda e0, e1, x: np.clip((x - e0) / (e1 - e0), 0, 1) ** 2 * (3 - 2 * np.clip((x - e0) / (e1 - e0), 0, 1))
    w = sm(72, 52, np.abs(az))
    w *= sm(ez + 0.06, ez + 0.035, P[:, 2])          # the brow (the cap hides above)
    w *= sm(ez - 0.135, ez - 0.105, P[:, 2])         # the chin's underside
    for e in (eL, eR):
        r = np.linalg.norm(P - e, axis=1)
        w *= sm(0.0135, 0.021, r)
    return w


def wrap(skin, J, head, max_disp=0.012, smooth_iters=10):
    """Anna's face onto Antipov's surface (see the module's notes). Returns the weights used."""
    P = S.verts(skin)
    N = G.vertex_normals(skin)
    hv = head_vertices(skin)
    w = face_weight(P, J) * hv
    disp = np.zeros_like(P)
    for i in np.nonzero(w > 0)[0]:
        p, n = Vector(P[i]), Vector(N[i])
        best = None
        for sgn in (1, -1):
            hit = head.tree.ray_cast(p - n * 0.0005 * sgn, n * sgn, max_disp)
            if hit[0] is not None and (best is None or hit[3] < best[1]):
                best = (np.array(hit[0]), hit[3])
        if best is None:
            loc, _, _, dist = head.tree.find_nearest(p, max_disp)
            if loc is None:
                w[i] = 0
                continue
            best = (np.array(loc), dist)
        disp[i] = best[0] - P[i]
    nbr = G.neighbours(skin)
    disp *= w[:, None]
    for _ in range(smooth_iters):
        disp = np.array([0.5 * disp[i] + 0.5 * disp[nb].mean(0) if nb and hv[i] else disp[i]
                         for i, nb in enumerate(nbr)])
    S.set_verts(skin, P + disp)
    mv = np.linalg.norm(disp, axis=1)
    print(f"[officer_vice] face wrap: {int((w > 0.5).sum())} vertices, mean {mv[w > 0.5].mean() * 1000:.1f} mm, "
          f"max {mv.max() * 1000:.1f} mm", flush=True)
    return w


class Sampler:
    """Colour of Antipov's texture at points near the aligned head (nearest surface point)."""

    def __init__(self, head, size=4096):
        from PIL import Image
        im = Image.open(TEX).convert("RGB")
        if im.size[0] != size:
            im = im.resize((size, size), Image.LANCZOS)
        self.img = np.asarray(im).astype(np.float32) / 255
        self.head = head

    def sample(self, pos):
        """(colours, distance to the surface) for points pos (n, 3)."""
        h = self.head
        n = len(pos)
        L = np.zeros((n, 3))
        FI = np.zeros(n, int)
        dist = np.full(n, np.inf, np.float32)
        ff = h.tree.find_nearest
        for i, p in enumerate(pos):
            loc, _, fi, d = ff(Vector(p), 0.05)
            if loc is not None:
                L[i] = loc
                FI[i] = fi
                dist[i] = d
        ok = np.isfinite(dist)
        tri = h.I[FI]
        A, B, C = h.P[tri[:, 0]], h.P[tri[:, 1]], h.P[tri[:, 2]]
        v0, v1, v2 = B - A, C - A, L - A
        d00, d01, d11 = (v0 * v0).sum(1), (v0 * v1).sum(1), (v1 * v1).sum(1)
        d20, d21 = (v2 * v0).sum(1), (v2 * v1).sum(1)
        den = d00 * d11 - d01 * d01
        den = np.where(np.abs(den) < 1e-20, 1e-20, den)
        bv = (d11 * d20 - d01 * d21) / den
        bw = (d00 * d21 - d01 * d20) / den
        ba = 1 - bv - bw
        uv = ba[:, None] * h.UV[tri[:, 0]] + bv[:, None] * h.UV[tri[:, 1]] + bw[:, None] * h.UV[tri[:, 2]]
        H, W = self.img.shape[:2]
        x = (np.clip(uv[:, 0], 0, 1) * (W - 1)).astype(int)
        y = (np.clip(1 - uv[:, 1], 0, 1) * (H - 1)).astype(int)
        col = self.img[y, x]
        col[~ok] = 0
        return col, dist


def glam(skin, J):
    """Her features on the wrapped face (owner, 2026-12-05: "sexier face"): Mad Queen's sculpting
    (high cheekbones with hollows, lifted outer brows, a narrower bridge, full lips with a defined
    bow, a neat chin), then fuller, more forward lips, a slimmer lower jaw and a smaller nose tip."""
    import mad_queen_design as MD
    MD.own_face(skin, J)
    hv = head_vertices(skin)
    P = S.verts(skin)
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    eL, eR = np.asarray(J["CC_Base_L_Eye"]), np.asarray(J["CC_Base_R_Eye"])
    ez = (eL[2] + eR[2]) / 2
    zm = ez - 0.075
    front = hv & (y < 0.0)
    bump = lambda d, r: np.exp(-(d / r) ** 2)
    D = np.zeros_like(P)
    # Lips: fuller (forward and taller), the lower one a touch more.
    w = bump(x, 0.019) * bump(z - zm, 0.011) * front
    D[:, 1] -= 0.0011 * w
    D[:, 2] += (z - zm) * 0.1 * w
    w2 = bump(x, 0.016) * bump(z - (zm - 0.008), 0.006) * front
    D[:, 1] -= 0.0008 * w2
    # The jaw slimmer toward the chin (a V), the cheeks below the bones drawn in a little.
    jaw = hv & (y < 0.03) & (z < zm + 0.03) & (z > zm - 0.075) & (np.abs(x) > 0.02)
    t = np.clip((zm + 0.03 - z) / 0.08, 0, 1) ** 0.8
    D[:, 0] -= x * 0.24 * t * jaw
    # The cheeks under the bones (the round of the face) a little in.
    for sx in (1, -1):
        c = np.array([0.045 * sx, -0.06, zm + 0.012])
        w3 = bump(np.linalg.norm(P - c, axis=1), 0.02) * hv
        D[:, 0] -= sx * 0.004 * w3
    # A smaller, lifted nose tip.
    tip = bump(x, 0.012) * bump(z - (zm + 0.03), 0.01) * front
    D[:, 1] += 0.0012 * tip
    D[:, 2] += 0.0008 * tip
    S.set_verts(skin, P + D)
