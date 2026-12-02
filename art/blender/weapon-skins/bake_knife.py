"""Knife skins (owner's references, 2026-12-02): bake a Karambit skin into its repacked atlas.

The Karambit is one mesh: blade, finger ring and handle share a material. The skin paints the
steel (the blade and the ring: the original metalness map says which texels are steel) and
keeps the handle as authored: its colour, roughness and metalness come from the original
textures, sampled through the mesh's own UVs. The original normal map (the grind lines, the
grip's texture) is carried into the skin's atlas for every texel, turned from the original
tangent frame into the atlas's, so the knife keeps all of its surface detail.

Looks (the shader's "gilded" look: mask B = baked colour drawn as polished metal with its own
studio reflections, mask G = self-lit, mask R = depth stars):
  haze     "Purple Haze": candy-coated chrome, marbled violet, magenta, blue and cyan smoke
  galaxy   "Galaxy Emerald": deep space with green, teal, blue and violet nebulae, bright stars
  emerald  "Emerald Dream": glowing emerald glass-stone with dark veins and bright facets

usage: python3 -I bake_knife.py <look> <dump.json> <uv2.npz> <size> <out prefix> <original textures dir>
  (dir holding karambit_baseColor.webp, karambit_metallicRoughness.webp, karambit_normal.webp)
"""
import sys

import numpy as np
from PIL import Image

import gunmesh
from bake_generic import cell_hash, voronoi
from skinlib import MM, fbm, ramp, smoothstep, stars


def load_rgba(path):
    return np.asarray(Image.open(path).convert("RGBA"), np.float32) / 255.0


def bilinear(img, uv):
    h, w = img.shape[:2]
    x = np.clip(uv[:, 0] * w - 0.5, 0, w - 1)
    y = np.clip(uv[:, 1] * h - 0.5, 0, h - 1)
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    x1, y1 = np.minimum(x0 + 1, w - 1), np.minimum(y0 + 1, h - 1)
    fx, fy = (x - x0)[:, None], (y - y0)[:, None]
    a = img[y0, x0] * (1 - fx) + img[y0, x1] * fx
    b = img[y1, x0] * (1 - fx) + img[y1, x1] * fx
    return a * (1 - fy) + b * fy


def raster(part, size):
    """G-buffer in the atlas (uv2): model position, normal, the atlas tangent frame, the original
    uv0 and the original tangent frame per texel."""
    W = H = size
    out = {k: np.zeros((H, W, 3), np.float32) for k in ("pos", "nor", "tan", "bit", "tan0", "bit0")}
    out["uv0"] = np.zeros((H, W, 2), np.float32)
    out["texel"] = np.zeros((H, W), np.float32)
    out["part"] = np.full((H, W), -1, np.int16)
    tri = part.index
    pt, nt = part.pos[tri], part.nor[tri]
    e1, e2 = pt[:, 1] - pt[:, 0], pt[:, 2] - pt[:, 0]

    def frame(uvt):
        d1, d2 = uvt[:, 1] - uvt[:, 0], uvt[:, 2] - uvt[:, 0]
        det = d1[:, 0] * d2[:, 1] - d2[:, 0] * d1[:, 1]
        ok = np.abs(det) > 1e-14
        r = np.where(ok, 1.0 / np.where(ok, det, 1), 0)[:, None]
        return (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) * r, (e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) * r, det

    uv2t, uv0t = part.uv2[tri], part.uv0[tri]
    T, B, det = frame(uv2t)
    T0, B0, _ = frame(uv0t)
    area3 = 0.5 * np.linalg.norm(np.cross(e1, e2), axis=1)
    dens = np.sqrt(area3 / np.maximum(0.5 * np.abs(det) * W * H, 1e-20))
    for t, ys, xs, bc in gunmesh.raster_triangles(uv2t * [W, H], (W, H)):
        out["pos"][ys, xs] = bc @ pt[t]
        n = bc @ nt[t]
        out["nor"][ys, xs] = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        out["tan"][ys, xs], out["bit"][ys, xs] = T[t], B[t]
        out["tan0"][ys, xs], out["bit0"][ys, xs] = T0[t], B0[t]
        out["uv0"][ys, xs] = bc @ uv0t[t]
        out["texel"][ys, xs] = dens[t]
        out["part"][ys, xs] = 0
    return out


def carry_normal(nmap, Nn, T0, B0, T2, B2):
    """Original tangent-space normal (map value 0..1) to the atlas's tangent space (xy, -1..1)."""
    n = nmap[:, :3] * 2 - 1

    def basis(T, B, N):
        t = T - N * np.sum(T * N, 1, keepdims=True)
        t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-12)
        # handedness from the UV frame
        s = np.sign(np.sum(np.cross(N, t) * B, 1, keepdims=True))
        s[s == 0] = 1
        b = np.cross(N, t) * s
        return t, b

    t0, b0 = basis(T0, B0, Nn)
    # glTF normal maps: green points up the image (against +v; three loads them with
    # normalScale.y = -1). The skin's map (normalScale 1) has green along +v.
    world = t0 * n[:, 0:1] - b0 * n[:, 1:2] + Nn * n[:, 2:3]
    world /= np.maximum(np.linalg.norm(world, axis=1, keepdims=True), 1e-12)
    t2, b2 = basis(T2, B2, Nn)
    return np.stack([np.sum(world * t2, 1), np.sum(world * b2, 1)], 1)


# ---------------------------------------------------------------- looks (on the steel)
def haze(P, N, texel):
    """Candy chrome swirled with smoke (owner's reference 1): deep violet ground, clouds of
    saturated blue and cyan, magenta and pink flares, dark ink lanes between them."""
    S = P * 17.0                                    # metres to the pattern's scale
    w1 = np.stack([fbm(S, 0.8, 3, s) for s in (11, 13, 17)], -1) - 0.5
    w2 = np.stack([fbm(S + w1 * 1.8, 0.6, 3, s) for s in (19, 23, 29)], -1) - 0.5
    Q = S + w2 * 2.4
    blue = smoothstep(0.45, 0.75, fbm(Q, 0.5, 4, 31))
    pink = smoothstep(0.46, 0.72, fbm(Q + 3.1, 0.55, 4, 37))
    cyan = smoothstep(0.55, 0.8, fbm(Q - 1.7, 0.9, 3, 41)) * blue
    ink = smoothstep(0.06, 0.0, np.abs(fbm(Q, 0.3, 3, 43) - 0.5)) * 0.35
    col = np.zeros((len(P), 3)) + np.array([0.20, 0.02, 0.55])                 # violet ground
    col = col * (1 - blue[:, None]) + np.array([0.06, 0.12, 0.95]) * blue[:, None]
    col = col * (1 - pink[:, None]) + np.array([0.95, 0.10, 0.70]) * pink[:, None]
    col = col * (1 - cyan[:, None]) + np.array([0.10, 0.70, 1.00]) * cyan[:, None]
    col = col * (1 - ink[:, None])
    n = len(P)
    return dict(base=col, rough=np.full(n, 0.12), metal=np.ones(n), r=np.zeros(n),
                g=0.04 + 0.1 * np.maximum(pink, cyan), b=np.ones(n))


def galaxy(P, N, texel):
    """Deep space on the steel (owner's reference 2): black space, a vivid green nebula core
    with teal and blue around it, violet toward the tip, sharp white and blue stars."""
    S = P * 22.0
    w1 = np.stack([fbm(S, 0.6, 3, s) for s in (41, 43, 47)], -1) - 0.5
    Q = S + w1 * 1.6
    cloud = smoothstep(0.46, 0.8, fbm(Q, 0.5, 5, 53))
    wisp = smoothstep(0.55, 0.82, fbm(Q * [1, 1, 1], 1.2, 4, 57)) * cloud
    core = smoothstep(0.66, 0.88, fbm(Q, 1.0, 4, 59)) * cloud
    green = np.array([0.02, 1.0, 0.18])
    teal = np.array([0.0, 0.55, 0.65])
    blue = np.array([0.08, 0.20, 1.0])
    violet = np.array([0.55, 0.10, 1.0])
    h = fbm(S, 0.3, 2, 61)
    neb = green * smoothstep(0.38, 0.58, h)[:, None] + teal * (1 - np.abs(h - 0.45) * 4).clip(0, 1)[:, None] \
        + blue * smoothstep(0.45, 0.25, h)[:, None]
    tip = smoothstep(-0.09, -0.15, P[:, 1])            # the blade's point (model y down)
    neb = neb * (1 - tip[:, None] * 0.8) + violet * (tip[:, None] * 0.8)
    space = np.array([0.003, 0.004, 0.012])
    col = space * (1 - cloud[:, None]) + neb * (0.05 + 0.55 * cloud + 0.4 * wisp)[:, None]
    col = col + np.array([0.25, 1.0, 0.45]) * (core * 0.35)[:, None]
    st = np.clip(stars(P, texel, cell=0.0014, density=0.25, size=0.6)
                 + stars(P + 0.013, texel, cell=0.005, density=0.16, size=1.8) * 1.4, 0, 1)
    col = col * (1 - st[:, None]) + st[:, None] * np.array([0.92, 0.96, 1.0])
    n = len(P)
    glow = np.clip(0.02 + 0.4 * cloud + 0.3 * wisp + 0.3 * core, 0, 1)
    return dict(base=col, rough=np.full(n, 0.18), metal=np.full(n, 0.05), r=np.ones(n),
                g=np.maximum(glow, st), b=np.zeros(n))


def emerald(P, N, texel):
    """Emerald glass-stone (owner's reference 3): deep green jade with lighter marbled clouds,
    a web of fine bright cracks and glowing seams, polished like a cut gem."""
    S = P * 30.0
    w1 = np.stack([fbm(S, 0.7, 3, s) for s in (71, 73, 79)], -1) - 0.5
    v = fbm(S + w1 * 1.8, 0.6, 5, 83)
    cloud = smoothstep(0.42, 0.75, v)
    d1, d2, cid = voronoi(P + w1 * 0.004, 0.011)
    # a few long cracks only (cell borders shared by two "cracked" cells), broken up by noise
    crack = (1 - smoothstep(0.00006, 0.00022, d2 - d1)) * (cell_hash(cid, 3) < 0.22)
    crack *= smoothstep(0.45, 0.6, fbm(S, 1.3, 2, 97))
    # marble veins: thin bright lines along the warped field's level sets
    w2 = np.stack([fbm(S * 1.3, 1.1, 3, s) for s in (101, 103, 107)], -1) - 0.5
    m = fbm(S * 1.3 + w2 * 2.5, 0.8, 4, 89)
    fine = smoothstep(0.022, 0.0, np.abs(m - 0.5)) + 0.6 * smoothstep(0.015, 0.0, np.abs(m - 0.36))
    PAL = [(0.0, (0.002, 0.05, 0.012)), (0.45, (0.01, 0.30, 0.06)), (0.75, (0.05, 0.70, 0.15)),
           (1.0, (0.40, 1.0, 0.45))]
    shade = 0.8 + 0.35 * fbm(S, 0.4, 2, 109)                      # deeper and lighter jade
    col = ramp(np.clip((0.1 + 0.8 * cloud) * shade, 0, 1), PAL)
    light = np.clip(np.maximum(crack, fine * 0.75), 0, 1)
    col = col * (1 - light[:, None]) + np.array([0.55, 1.0, 0.6]) * light[:, None]
    n = len(P)
    glow = np.clip(0.1 + 0.4 * cloud * shade + 0.6 * light, 0, 1)
    return dict(base=col, rough=np.full(n, 0.08), metal=np.zeros(n), r=np.zeros(n),
                g=glow, b=np.full(n, 0.45))


LOOKS = {"haze": haze, "galaxy": galaxy, "emerald": emerald}


def main():
    look, dump, uvpath, size, out, orig = sys.argv[1:7]
    size = int(size)
    part = gunmesh.load(dump)[0]
    z = np.load(uvpath, allow_pickle=False)
    part.uv2 = z["p0"]
    g = raster(part, size)
    cov = g["part"] >= 0
    idx = np.nonzero(cov)
    P = g["pos"][idx].astype(np.float64)
    N = g["nor"][idx].astype(np.float64)
    texel = g["texel"][idx].astype(np.float64)
    uv0 = g["uv0"][idx].astype(np.float64)
    base0 = bilinear(load_rgba(f"{orig}/karambit_baseColor.webp"), uv0)[:, :3]
    base0 = np.where(base0 <= 0.04045, base0 / 12.92, ((base0 + 0.055) / 1.055) ** 2.4)   # linear
    mr = bilinear(load_rgba(f"{orig}/karambit_metallicRoughness.webp"), uv0)
    nmap = bilinear(load_rgba(f"{orig}/karambit_normal.webp"), uv0)
    steel = smoothstep(0.35, 0.65, mr[:, 2])          # metalness: the blade and the ring
    nxy = carry_normal(nmap, N, g["tan0"][idx], g["bit0"][idx], g["tan"][idx], g["bit"][idx])
    L = LOOKS[look](P, N, texel)
    k = steel[:, None]
    base = base0 * (1 - k) + L["base"] * k
    rough = mr[:, 1] * (1 - steel) + L["rough"] * steel
    metal = mr[:, 2] * (1 - steel) + L["metal"] * steel
    r, gch, b = L["r"] * steel, L["g"] * steel, L["b"] * steel
    # the blade's sharpened edge: bright polished steel, as on the references
    write(out, size, cov, idx, base, rough, metal, nxy, r, gch, b)


def write(out, size, cov, idx, base, rough, metal, nxy, r, gch, b):
    def canvas(vals, ch):
        img = np.zeros((size, size, ch), np.float32)
        img[idx] = vals.reshape(len(vals), ch)
        return gunmesh.dilate(img, cov, 12)

    col = canvas(base, 3)
    srgb = np.where(col <= 0.0031308, col * 12.92, 1.055 * np.power(np.maximum(col, 0), 1 / 2.4) - 0.055)
    nv = canvas(nxy, 2)
    nrm = np.concatenate([nv * 0.5 + 0.5, canvas(rough, 1), canvas(metal, 1)], -1)
    mask = np.concatenate([canvas(r, 1), canvas(gch, 1), canvas(b, 1)], -1)

    def u8(a):
        return (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)

    Image.fromarray(u8(srgb)).save(f"{out}-color.webp", quality=92, method=6)
    Image.fromarray(u8(nrm), "RGBA").save(f"{out}-nrm.webp", quality=94, method=6, alpha_quality=95)
    Image.fromarray(u8(mask)).save(f"{out}-mask.webp", lossless=True, method=6)


if __name__ == "__main__":
    main()
