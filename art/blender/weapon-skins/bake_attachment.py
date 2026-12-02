"""Weapon skins on battle royale attachments (owner, 2026-12-02): the Silencer and the 4x, 6x and
15x scopes take the design of the skinned gun they are fitted to.

Each attachment is baked like a gun (its own repacked atlas, repack.py), with the skin's own
pattern evaluated in the attachment's model space: the same nebula, marble, crystal or star
fields as on the gun, so the parts read as one finish. Units are the fitter's (2 per metre),
the same as the guns', so the patterns keep their scale.

usage: python3 -I bake_attachment.py <skin> <attachment> <dump.json> <uv2.npz> <size> <out prefix>
  skin: rainbow | galaxy | cosmos | scarlet | marble | crystal | astral
  attachment: silencer | scope-4x | scope-6x | scope-15x
"""
import sys

import numpy as np

import gunmesh
from bake_generic import PRESETS
from bake_m4a1 import BLUE, NEBULA
from skinlib import edge_curvature, fbm, hash_noise, nebula_field, ramp, smoothstep, stars, write

# Where the part sits along the AK (rainbow flow phase: 0 muzzle .. 1 butt), so its colours
# carry on from the gun's: the Silencer past the muzzle, a scope over the receiver.
RAINBOW_SPAN = {"silencer": (0.0, 0.1), "scope-4x": (0.38, 0.5), "scope-6x": (0.34, 0.54), "scope-15x": (0.3, 0.58)}
# AWP Crimson Cosmos: a Silencer continues the pink nebula of the handguard's tip; scopes are
# the blue starfield of the AWP's own scope tube.
COSMOS_PINK = {"silencer": 0.85}


def rainbow(P, N, texel, att, zt):
    """AK-47 Rainbow Overdrive: the glowing nebula; the shader turns the flow phase into hue."""
    n = len(P)
    t, glow, warp = nebula_field(P)
    glow = np.maximum(glow, 0.10 + 0.10 * smoothstep(0.3, 0.7, fbm(P, 0.12, 3, 61)))
    star = stars(P, texel)
    lo, hi = RAINBOW_SPAN[att]
    swirl = fbm(P + warp * 0.05, 0.06, 3, 201) - 0.5 + (warp[:, 0] + warp[:, 1]) * 0.5
    phase = np.clip(lo + (hi - lo) * zt + 0.35 * (hi - lo + 0.1) * swirl, 0, 1)
    an = hash_noise(P, 0.0015, 5)
    base = np.zeros((n, 3)) + np.array([0.006, 0.006, 0.010]) * (0.9 + 0.2 * an[:, None])
    base += (t * 0.06)[:, None] * np.array([0.9, 0.9, 1.0])
    base += star[:, None] * 0.8
    return base, np.full(n, 0.2), np.full(n, 0.05), np.zeros(n), glow, phase, star


def galaxy(P, N, texel, att, zt):
    """M4 Galaxy Rift: violet and blue nebula over everything, stars, glossy clear coat."""
    n = len(P)
    t, glow, _ = nebula_field(P)
    neb = ramp(t, NEBULA)
    hue = smoothstep(0.38, 0.62, fbm(P, 0.16, 2, 131))
    neb = neb * (1 - hue[:, None]) + ramp(t, BLUE) * hue[:, None]
    star = stars(P, texel)
    neb = neb + star[:, None] * np.array([0.9, 0.9, 1.0])
    glow = np.maximum(glow, star)
    return neb, np.full(n, 0.2), np.full(n, 0.05), np.zeros(n), np.ones(n), glow, np.zeros(n)


def generic(preset):
    def bake(P, N, texel, att, zt):
        n = len(P)
        pname = np.full(n, "", dtype=object)
        opts = {"full": True}
        if preset == "cosmos":
            opts = {"all": True, "pink": COSMOS_PINK.get(att, 0.0)}
        if preset == "astral":
            # tighter gold ribbons on the small parts, smaller constellations
            opts = {"period": 0.16, "ribbon": 0.022, "cell": 0.06}
        return PRESETS[preset](P, N, pname, texel, opts)

    return bake


LOOKS = {"rainbow": rainbow, "galaxy": galaxy}
for _p in ("cosmos", "scarlet", "marble", "crystal", "astral"):
    LOOKS[_p] = generic(_p)


def main():
    look, att, dump, uvpath, size, out = sys.argv[1:7]
    size = int(size)
    parts = gunmesh.load(dump)
    z = np.load(uvpath, allow_pickle=False)
    names = [str(x) for x in z["names"]]
    keep = [p for p in parts if p.name in names]
    for p in keep:
        p.uv2 = z[f"p{names.index(p.name)}"]
    g = gunmesh.gbuffer(keep, "uv2", size)
    idx = np.nonzero(g["part"] >= 0)
    P = g["pos"][idx].astype(np.float64)
    N = g["nor"][idx].astype(np.float64)
    texel = g["texel"][idx].astype(np.float64)
    # 0 at the front (-Z, the muzzle end) .. 1 at the back
    zt = (P[:, 2] - P[:, 2].min()) / max(np.ptp(P[:, 2]), 1e-6)
    off = np.zeros(3)
    if look in ("rainbow", "galaxy"):
        # A small part can fall in an empty stretch of the nebula: move it to the part of the
        # field where the clouds are richest (fixed candidates, so the bake is repeatable).
        rng = np.random.default_rng(17)
        sub = P[:: max(1, len(P) // 4000)]
        best = max((rng.uniform(-1.5, 1.5, 3) for _ in range(24)),
                   key=lambda o: float(np.mean(nebula_field(sub + o)[1])))
        off = best
        P = P + off
    base, rough, metal, height, r, gch, b = LOOKS[look](P, N, texel, att, zt)
    # Glass: the 15x's lenses are faces of its body mesh; they stay dark coated glass.
    if att == "scope-15x":
        # (measured on the model: tube axis at x -0.005, y 0.0635; the objective's glass is
        # 0.045 across at z -0.31, the eyepiece's 0.034 at z +0.31; flat faces at the ends)
        Q = P - off
        axis = np.abs(N[:, 2]) > 0.85
        radial = np.hypot(Q[:, 0] + 0.005, Q[:, 1] - 0.0635)
        glass = axis & (np.abs(Q[:, 2]) > 0.29) & (radial < np.where(Q[:, 2] < 0, 0.045, 0.034))
        base[glass] = [0.01, 0.015, 0.03]
        rough[glass] = 0.05
        metal[glass] = 0.0
        r = np.where(glass, 0, r)
        gch = np.where(glass, 0, gch) if look != "rainbow" else gch
        b = np.where(glass, 0, b)
    # polished dark rims on the bevels, as on the guns
    curv = edge_curvature(g, size)[idx]
    edge = smoothstep(300, 700, curv) * 0.35
    if look == "crystal":
        rim = np.clip(edge * 2.5, 0, 1)
        base = base * (1 - rim[:, None]) + np.array([0.62, 0.66, 1.0]) * rim[:, None]
        metal = np.maximum(metal, rim)
        rough = rough * (1 - rim) + 0.08 * rim
        r = r * (1 - rim)
    elif look == "astral":
        from bake_generic import GOLD

        rim = np.clip(edge * 2.6, 0, 1)
        base = base * (1 - rim[:, None]) + GOLD * rim[:, None]
        gch = gch * (1 - rim)
        r = r * (1 - rim)
        b = np.maximum(b, rim)
    else:
        base = base * (1 - edge[:, None] * 0.5)
    write(out, size, g, idx, base, rough, metal, height, r, gch, b, texel)


if __name__ == "__main__":
    main()
