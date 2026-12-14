"""
The Central Hospital quarter (owner, 2026-12-05: "Expand and significantly improve … Central
Hospital: build 20–35 new buildings surrounding the existing hospital … a realistic mixed-use
medical and residential neighborhood with its own visual identity"; "the expanded neighborhoods
should be fun to play around not generic and flat").

Twenty-nine designs in the town kit, none like the island's others (the towns' 104, La Shopping's,
Downtown's towers, Bayview's villas). The quarter's own look: modern Scandinavian and contemporary
European medical buildings in light limestone, off-white render and fair-faced concrete, red and
brown brick housing, dark anthracite frames, rainscreen panels in muted terracotta, green and blue,
standing-seam metal and weathered timber slats (make_hospital_textures.py). Silhouettes are told
apart from the air by their masses rather than their colour alone: a hose tower, a sawtooth roof,
stepped terraces, shed roofs in a row, a glass stair tower, gallery decks, steep Nordic gables.

Three levels of ground (layout.ts hospitalQuarter): the Medical Mile on the hospital's plateau
(clinics, offices, the pharmacy and the ambulance station along Clinic Street), the Lower Town round
its square on the flat 5 m below (flats, shops, a café, the works yard) and the Hillside on the
south-west slope (stepped terraces, villas, the hill restaurant), each a fight of its own.

Every design keeps the kit's rules: a stair to every storey, a roof top to stand on, rooms either
side of a hall, doors and links between volumes; through audit.py's gap rays and the walks.
"""
import math

from designs import (BLACK, CHARCOAL, CREAM, DESIGNS, WHITE, Plan, ac_units, awning, balcony, band, design, ext_stair, fire_escape,
                     flat, gable, hip, house, lamp, pergola, planters, porch, rgb, sawtooth, sign, solar, steps, vol,
                     water_tank, wing)
from townkit import SLAB, interval_minus

HQ = "central-hospital"

# ---------------------------------------------------------------------------------- the palette
ANTHRACITE = rgb("33373b")
OFFWHITE = rgb("eeebe3")
LIMEWARM = rgb("efe6d6")
LIMEGREY = rgb("dcdad2")
BEIGE = rgb("d8c7a8")
TERRA = rgb("d98a66")        # rainscreen panel tints (the panel texture is a light neutral grey)
TERRA_DEEP = rgb("c26a4a")
SAGE = rgb("9fb59a")
MOSS = rgb("7e9a7a")
STEELBLUE = rgb("8aa3b8")
DUSKBLUE = rgb("6f879e")
BRICK_RED = rgb("f4e4dc")    # the brick texture keeps its colour: near-white tints
BRICK_BROWN = rgb("b49a8a")
BRICK_DARK = rgb("9c8478")
TIMBER = rgb("f2ece4")
TIMBER_DARK = rgb("6c625a")
GREENCROSS = rgb("2f9a52")
REDCROSS = rgb("c0392b")
NAVYSIGN = rgb("1f3550")
RAIL = rgb("2b2e31")
GLASSY = rgb("3a4c5a")
DECK = rgb("8a8680")


# ---------------------------------------------------------------------------------- new pieces
def cladding(vname, y0, y1, m, tint, sides=("front", "back", "left", "right"), proud=0.03, a=None):
    """A facade finish over the walls from y0 to y1 (model height), round every opening it meets:
    a limestone base, a band of rainscreen panels, timber slats on an upper storey. Drawn 3 cm
    proud of the wall (the middle LOD shows it too), no collision of its own: the wall is the
    collision. `a`: only from a[0] to a[1] along each side."""
    def f(B):
        v = B.by[vname]
        for s in sides:
            g = B.face(vname, s)
            o = g["out"]
            sg = o[0] + o[2]
            p = g["plane"]
            lo, hi = (v.x0 - proud, v.x1 + proud) if g["axis"] == "x" else (v.z0, v.z1)
            if a is not None:
                lo, hi = max(lo, a[0]), min(hi, a[1])
            # (Not where a neighbour's wall stands against this side.)
            segs = [(lo, hi)]
            # Nor inside a lower neighbour this wall is shared with: the finish ran on through
            # the rehab centre's gym and sealed the doors through from it (owner, 2026-12-05:
            # "this building have a door issue").
            for L in range(v.floors):
                yl0, yl1 = B.Y(L), B.Y(L + 1)
                if yl1 <= y0 or yl0 >= y1:
                    continue
                skip, party = B.side_state(v, s, L)
                for p0, p1 in [*skip, *[(q[1], q[2]) for q in party]]:
                    segs = interval_minus(segs, (p0, p1))
            if not segs:
                continue
            holes = []
            for L in range(v.floors):
                for q in B.wall_holes(v, s, L, B.side_state(v, s, L)[1]):
                    if q[2] < y1 and q[3] > y0:
                        holes.append((q[0] - 0.02, q[1] + 0.02, max(y0, q[2] - 0.02), min(y1, q[3] + 0.02)))
            for slo, shi in segs:
                cuts = sorted({slo, shi, *[c for q in holes for c in (q[0], q[1]) if slo < c < shi]})
                for i in range(len(cuts) - 1):
                    ca, cb = cuts[i], cuts[i + 1]
                    if cb - ca < 1e-3:
                        continue
                    mid = (ca + cb) / 2
                    over = sorted([q for q in holes if q[0] < mid < q[1]], key=lambda q: q[2])
                    spans, y = [], y0
                    for q in over:
                        if q[2] > y:
                            spans.append((y, q[2]))
                        y = max(y, q[3])
                    if y < y1:
                        spans.append((y, y1))
                    for ya, yb in spans:
                        if yb - ya < 1e-3:
                            continue
                        bb = ([ca, ya, p, cb, yb, p + sg * proud] if g["axis"] == "x"
                              else [p, ya, ca, p + sg * proud, yb, cb])
                        B.k.box(bb, m, tint, "shell", collide=False, skip={"bottom"} if ya <= 0.001 else set())
    return f


def fins(vname, side, y0, y1, m, tint, depth=0.35, w=0.16, every=1, between=True, at=None):
    """Vertical fins on a facade: between its windows (their middles on the first upper storey),
    or at `at`. Solid (a fin you can reach is something to stand behind or catch a shoulder on)."""
    def f(B):
        v = B.by[vname]
        g = B.face(vname, side)
        o = g["out"]
        sg = o[0] + o[2]
        p = g["plane"]
        if at is not None:
            xs = list(at)
        else:
            L = 1 if v.floors > 1 else 0
            hs = sorted([q for q in B.wall_holes(v, side, L, B.side_state(v, side, L)[1]) if q[5] == "win"],
                        key=lambda q: q[0])
            xs = [(hs[i][1] + hs[i + 1][0]) / 2 for i in range(len(hs) - 1)] if between else []
            if hs:
                xs = [hs[0][0] - 0.35] + xs + [hs[-1][1] + 0.35]
            xs = xs[::every]
        for c in xs:
            bb = ([c - w / 2, y0, p, c + w / 2, y1, p + sg * depth] if g["axis"] == "x"
                  else [p, y0, c - w / 2, p + sg * depth, y1, c + w / 2])
            B.k.box(bb, m, tint, "shell", skip={"bottom"} if y0 <= 0.001 else set())
    return f


def canopy(vname, side, a0, a1, depth, y, tint, posts=True, post_tint=None, slab=0.22):
    """A flat entrance canopy or covered walkway off a wall: a slab at y on slender posts at its
    outer edge (solid; the slab is a ledge a player can be on)."""
    def f(B):
        g = B.face(vname, side)
        o = g["out"]
        sg = o[0] + o[2]
        p = g["plane"]
        e = p + sg * depth
        lo, hi = sorted((p, e))
        bb = [a0, y, lo, a1, y + slab, hi] if g["axis"] == "x" else [lo, y, a0, hi, y + slab, a1]
        B.k.box(bb, "paint", tint, "shell")
        B.far.box(bb, "paint", tint, "far", collide=False)
        if posts:
            pt = post_tint or tint
            n = max(1, round((a1 - a0) / 4.5))
            for i in range(n + 1):
                c = a0 + 0.12 + (a1 - a0 - 0.24) * i / n
                q = e - sg * 0.12
                pb = ([c - 0.09, 0.15, q - 0.09, c + 0.09, y, q + 0.09] if g["axis"] == "x"
                      else [q - 0.09, 0.15, c - 0.09, q + 0.09, y, c + 0.09])
                B.k.box(pb, "paint", pt, "shell")
    return f


def plant_room(x0, z0, x1, z1, vname="main", h=1.8, tint=rgb("8c9094")):
    """A louvred rooftop plant enclosure (cover on a roof deck)."""
    def f(B):
        y = B.by[vname].top
        B.k.box([x0, y, z0, x1, y + h, z1], "paint", tint, "shell")
        for i in range(1, int((h - 0.2) / 0.25)):
            yy = y + 0.1 + i * 0.25
            B.k.box([x0 - 0.03, yy, z0 - 0.03, x1 + 0.03, yy + 0.05, z1 + 0.03], "paint", rgb("5e6266"), "near",
                    collide=False)
        B.far.box([x0, y, z0, x1, y + h, z1], "paint", tint, "far", collide=False)
    return f


def skylight(x0, z0, x1, z1, vname="main", h=0.6):
    """A glazed roof light, a low hip of glass on a kerb (cover, waist high)."""
    def f(B):
        y = B.by[vname].top
        B.k.box([x0, y, z0, x1, y + 0.3, z1], "paint", ANTHRACITE, "shell")
        cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
        B.k.box([x0 + 0.1, y + 0.3, z0 + 0.1, x1 - 0.1, y + 0.3 + h, z1 - 0.1], "paint", GLASSY, "shell")
        del cx, cz
    return f


def cross_sign(vname, side, a, y, tint, size=1.6, bg=WHITE):
    """A medical cross on a square board on the wall (seen across the quarter)."""
    def f(B):
        g = B.face(vname, side)
        o = g["out"]
        sg = o[0] + o[2]
        p = g["plane"]
        h = size / 2
        b = [a - h, y - h, p, a + h, y + h, p + sg * 0.12] if g["axis"] == "x" else [p, y - h, a - h, p + sg * 0.12, y + h, a + h]
        B.k.box(b, "paint", bg, "shell", collide=False)
        t = size * 0.13
        L = size * 0.36
        for (da, dy) in ((L, t), (t, L)):
            bb = ([a - da, y - dy, p + sg * 0.12, a + da, y + dy, p + sg * 0.16] if g["axis"] == "x"
                  else [p + sg * 0.12, y - dy, a - da, p + sg * 0.16, y + dy, a + da])
            B.k.box(bb, "paint", tint, "shell", collide=False)
    return f


def frame(vname, side, a0, a1, y0, y1, tint, depth=0.3, t=0.3):
    """A deep portal frame round part of a facade (recessed windows read inside it)."""
    def f(B):
        g = B.face(vname, side)
        o = g["out"]
        sg = o[0] + o[2]
        p = g["plane"]
        def bx(pa, ya, pb, yb):
            return [pa, ya, p, pb, yb, p + sg * depth] if g["axis"] == "x" else [p, ya, pa, p + sg * depth, yb, pb]
        for b in (bx(a0, y0, a0 + t, y1), bx(a1 - t, y0, a1, y1), bx(a0, y1 - t, a1, y1)):
            B.k.box(b, "paint", tint, "shell", skip={"bottom"} if b[1] <= 0.001 else set())
        if y0 > 0.5:
            B.k.box(bx(a0, y0, a1, y0 + t), "paint", tint, "shell")
    return f


def landing(x0, z0, x1, z1, y, tint, rails=(), rail=RAIL):
    """A walkable slab (an outside stair's landing) with rails on the sides named (w, e, n, s:
    -x, +x, -z, +z), solid to 1.05 m for players."""
    def f(B):
        B.k.box([x0, y - 0.2, z0, x1, y, z1], "concrete", tint, "shell")
        for r in rails:
            b = {"w": [x0, y, z0, x0 + 0.05, y + 1.05, z1], "e": [x1 - 0.05, y, z0, x1, y + 1.05, z1],
                 "n": [x0, y, z0, x1, y + 1.05, z0 + 0.05], "s": [x0, y, z1 - 0.05, x1, y + 1.05, z1]}[r]
            B.k.box(b, "paint", rail, "shell", visible=False)
            top = list(b)
            top[1] = y + 0.97
            B.k.box(top, "paint", rail, "shell", collide=False)
            for px, pz in ((b[0], b[2]), (b[3] - 0.05, b[5] - 0.05)):
                B.k.box([px, y, pz, px + 0.05, y + 0.97, pz + 0.05], "paint", rail, "shell", collide=False)
    return f


def roof_door(vname, side, at, floor):
    return dict(vol=vname, side=side, at=round(at, 2), floor=floor, route=False)



# ================================================================================== MEDICAL MILE
@design("hq-specialist-centre", HQ)
def _specialist():
    # A four-storey limestone block with ranks of slender fins, a two-storey glass entrance hall
    # beside it whose roof is a railed terrace, a plant room and skylights on the deck.
    P = Plan(22, 13, 4, fh=3.4, side="right", x=2.5)
    hall = vol("hall", (P.x0 - 7.0, P.z0 + 3.0, P.x0, P.z1), 2, flat(edge="rail", railTint=RAIL),
               wall=("panel", STEELBLUE), win={"step": 1.6, "w": 1.3, "head": 2.9, "sill": 0.35})
    return house(
        town=HQ, title="Specialist medical centre",
        use="Central Hospital quarter: the specialist centre (cardiology, oncology, day surgery), four storeys of "
            "light limestone with anthracite fins between tall windows, a blue-panelled two-storey entrance hall "
            "under a railed terrace, a plant room and roof lights on the deck",
        P=P, wall=("limestone", LIMEWARM), trim=ANTHRACITE, roof=flat(1.1, coping=ANTHRACITE),
        vols_extra=[hall],
        links=[dict(a="main", b="hall", floor=0, at=P.z0 + 6.5), dict(a="main", b="hall", floor=1, at=P.z0 + 6.5)],
        doors=[dict(vol="hall", side="front", at=P.x0 - 3.5), dict(vol="hall", side="left", at=P.z0 + 7.0, route=False),
               roof_door("main", "left", P.z0 + 9.2, 2)],
        win={"step": 1.9, "w": 1.1, "head": 2.9, "sill": 0.6},
        parts=P.parts(doors=[2.4, -2.6]),
        deco=[fins("main", "front", 3.5, P.fh * 4 + 0.15, "paint", ANTHRACITE, depth=0.4),
              fins("main", "back", 3.5, P.fh * 4 + 0.15, "paint", ANTHRACITE, depth=0.3, every=2),
              canopy("hall", "front", P.x0 - 7.0, P.x0, 2.4, 3.2, ANTHRACITE),
              cross_sign("main", "front", P.x0 + 2.2, P.fh * 3 + 1.6, REDCROSS),
              sign("hall", "front", P.x0 - 6.6, P.x0 - 0.4, 3.55, 0.55, ANTHRACITE, letters=WHITE),
              plant_room(-4.0, -4.6, 1.0, -1.6), skylight(2.4, -4.4, 6.0, -2.0), ac_units([(-6.4, 3.2, 0)]),
              planters([(P.x0 - 6.6, P.z0 + 3.4, P.x0 - 5.2, P.z1 - 0.6)], vname="hall"),
              steps(P.x0 - 3.5, P.z1, 2.2)],
        loot=14,
    )


@design("hq-outpatient-clinic", HQ)
def _outpatient():
    # Off-white render banded with muted blue panels under every window row, a covered walkway the
    # whole front, a one-storey day ward under a shed roof, the stair core in blue panels.
    P = Plan(20, 12, 3, fh=3.3, side="left")
    ward = wing(P, "back", 12.0, 6.0, 1, {"type": "shed", "rise": 1.3, "high": "front", "m": "seam",
                                          "tint": ANTHRACITE, "over": 0.4}, name="ward", at=P.x1 - 7.0,
                wall=("stucco", OFFWHITE))
    return house(
        town=HQ, title="Outpatient clinic",
        use="Central Hospital quarter: the outpatient clinic, three storeys of off-white render with ribbons of "
            "muted blue panels under its windows, a covered walkway on slender posts along the front, a day ward "
            "behind under a standing-seam shed roof",
        P=P, wall=("stucco", OFFWHITE), trim=ANTHRACITE, roof=flat(1.0, coping=ANTHRACITE),
        vols_extra=[ward],
        links=[dict(a="main", b="ward", floor=0, at=P.x1 - 4.0)],
        win={"step": 2.1, "w": 1.5, "head": 2.5, "sill": 0.8},
        parts=P.parts(doors=[2.2, -2.2]),
        deco=[*[cladding("main", 0.15 + L * 3.3 - (0.3 if L else 0.0), 0.15 + L * 3.3 + 0.75, "panel", STEELBLUE,
                         sides=("front", "right", "left")) for L in range(3)],
              canopy("main", "front", P.x0 + 0.4, P.x1 - 0.4, 2.6, 3.0, ANTHRACITE),
              cross_sign("main", "right", 0.0, 3.3 * 2 + 1.6, REDCROSS, size=1.4),
              sign("main", "front", P.x1 - 7.6, P.x1 - 1.2, 3.35, 0.5, NAVYSIGN, letters=WHITE),
              ac_units([(4.0, -3.0, 0), (6.0, -3.0, 0)]), solar(-2.0, -4.6, 2.6, -1.4),
              steps(P.walk, P.z1, 2.0)],
        loot=12,
    )


@design("hq-imaging-centre", HQ)
def _imaging():
    # A long low dark-metal hall under north-light sawtooth roofs, its entrance a timber-slatted box
    # with a deep anthracite frame; the office storey over the entrance is the roof's lookout.
    P = Plan(12, 10, 2, fh=3.4, side="right", x=-7.0)
    hall = vol("scan", (P.x1, -6.0, P.x1 + 16.0, 6.0), 1, flat(0.8, coping=rgb("9aa0a4")),
               wall=("seam", rgb("5b6166")), win={"step": 3.2, "w": 1.8, "head": 2.6, "sill": 1.2})
    return house(
        town=HQ, title="Diagnostic imaging centre",
        use="Central Hospital quarter: the MRI and CT centre, a long anthracite standing-seam hall under three "
            "north-light sawtooth roofs, its two-storey entrance block clad in weathered timber slats inside a "
            "deep dark frame, the reception's roof a deck over the hall",
        P=P, wall=("slats", TIMBER), trim=ANTHRACITE, roof=flat(1.0, coping=ANTHRACITE),
        vols_extra=[hall],
        links=[dict(a="main", b="scan", floor=0, at=-1.6), dict(a="main", b="scan", floor=0, at=3.0)],
        doors=[dict(vol="scan", side="back", at=P.x1 + 12.0, route=False),
               dict(vol="scan", side="right", at=0.0, route=False)],
        win={"step": 2.2, "w": 1.4, "head": 2.7},
        parts=P.parts(doors=[2.0, -2.2]),
        deco=[sawtooth("scan", 3, h=1.5, tint=rgb("4a4f54")),
              frame("main", "front", P.x0 - 0.1, P.x1 + 0.1, 0.0, 3.4 * 2 + 0.3, ANTHRACITE, depth=0.45, t=0.35),
              canopy("main", "front", P.walk - 2.2, P.walk + 2.2, 2.0, 3.0, ANTHRACITE, posts=False),
              sign("scan", "front", P.x1 + 2.0, P.x1 + 12.0, 2.6, 0.55, ANTHRACITE, letters=rgb("dfe6ea")),
              ac_units([(-9.5, -3.2, 0)]), steps(P.walk, P.z1, 2.0)],
        loot=10,
    )


@design("hq-dental-eye-clinic", HQ)
def _dental():
    # A small Nordic clinic: a steep anthracite metal gable over limestone walls, a cut-out glazed
    # corner entrance under the eave, its back wing's flat roof a deck reached from the attic floor.
    P = Plan(10, 11, 2, fh=3.1, side="left", roof=False)
    back = wing(P, "right", 6.0, 4.0, 1, flat(edge="rail", railTint=RAIL), name="lab", at=-2.0,
                wall=("panel", SAGE))
    return house(
        town=HQ, title="Dental and eye clinic",
        use="Central Hospital quarter: the dental and eye clinic, a small Nordic building of light limestone "
            "under a steep anthracite standing-seam gable, a sage-panelled laboratory wing whose roof is a railed "
            "deck, a deep glazed entrance under a dark canopy",
        P=P, wall=("limestone", LIMEGREY), trim=ANTHRACITE,
        roof=gable(0.95, m="seam", tint=ANTHRACITE, over=0.35, along="z"),
        vols_extra=[back],
        links=[dict(a="main", b="lab", floor=0, at=-2.0)],
        doors=[roof_door("main", "right", -2.0, 1)],
        holes=[dict(vol="main", side="front", floor=0, a=P.x1 - 4.0, b=P.x1 - 0.8, y0=0.3, y1=2.7)],
        win={"step": 2.0, "w": 1.0, "head": 2.4},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[canopy("main", "front", P.x0 + 0.5, P.x1 - 0.5, 1.6, 2.9, ANTHRACITE, posts=False),
              sign("main", "front", P.x1 - 4.0, P.x1 - 0.8, 3.05, 0.4, WHITE, letters=DUSKBLUE),
              planters([(P.x1 + 0.5, -4.6, P.x1 + 3.6, -3.6)], vname="lab"), steps(P.walk, P.z1, 1.8)],
        loot=8,
    )


@design("hq-rehab-centre", HQ)
def _rehab():
    # An L of sage-green panels and timber: the therapy gym's double-height glass front, the
    # treatment rooms' wing, a pergola'd roof garden over the gym, an outside stair up to it.
    P = Plan(13, 11, 2, fh=3.3, side="right", x=4.0)
    # The outside stair runs up the gym's west wall, front to back, to a landing at the roof.
    sa0, sa1 = P.z1 - 3.4, P.z1 - 3.4 - 4.8
    gym = vol("gym", (P.x0 - 11.0, P.z0, P.x0, P.z1 - 3.0), 1,
              flat(edge="rail", railTint=RAIL, gaps=[("left", sa1 - 1.2, sa1)]),
              wall=("panel", MOSS), win={"step": 2.6, "w": 2.0, "head": 2.8, "sill": 0.4})
    return house(
        town=HQ, title="Rehabilitation and physiotherapy centre",
        use="Central Hospital quarter: the rehabilitation centre, an L of moss-green rainscreen panels and timber "
            "slats, the therapy gym's tall windows facing the street, its roof a garden under a pergola reached "
            "by an outside stair, the treatment rooms over two storeys",
        P=P, wall=("slats", TIMBER), trim=ANTHRACITE, roof=flat(1.0, coping=ANTHRACITE),
        vols_extra=[gym],
        links=[dict(a="main", b="gym", floor=0, at=-2.0), dict(a="main", b="gym", floor=0, at=1.8)],
        doors=[dict(vol="gym", side="front", at=P.x0 - 5.5), roof_door("main", "left", -3.0, 1)],
        win={"step": 2.2, "w": 1.3, "head": 2.6},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[cladding("main", 0.0, 3.45, "panel", MOSS),
              pergola(P.x0 - 9.0, P.z0 + 1.0, P.x0 - 3.0, P.z0 + 5.0, vname="gym", tint=rgb("6a5a48")),
              planters([(P.x0 - 10.6, P.z1 - 4.6, P.x0 - 6.0, P.z1 - 3.6)], vname="gym"),
              ext_stair("z", sa0, sa1, P.x0 - 12.2, P.x0 - 11.0, 0.15, 3.3, tint=rgb("8c8a84"), side="lo"),
              landing(P.x0 - 12.2, sa1 - 1.2, P.x0 - 11.0, sa1, 3.45, rgb("8c8a84"), rails=("w", "n")),
              canopy("main", "front", P.walk - 2.0, P.walk + 2.0, 1.8, 3.0, ANTHRACITE, posts=False),
              cross_sign("main", "front", P.x1 - 1.8, 3.3 + 1.7, GREENCROSS, size=1.2),
              ac_units([(6.4, -3.6, 0)]), steps(P.walk, P.z1, 1.8)],
        loot=9,
    )


@design("hq-pharmacy", HQ)
def _pharmacy():
    # A corner pharmacy in terracotta panels with a big green cross, its shopfront glazed round the
    # corner under a deep canopy, two floors of flats over it, a roof deck behind a parapet.
    P = Plan(12, 10, 3, fh=3.1, side="right")
    return house(
        town=HQ, title="Quarter pharmacy",
        use="Central Hospital quarter: the pharmacy on the corner opposite the emergency department, terracotta "
            "rainscreen panels over a glazed corner shopfront under a deep anthracite canopy, its green cross "
            "lit on the corner, two floors of flats and a roof deck above",
        P=P, wall=("panel", TERRA), trim=ANTHRACITE, roof=flat(1.0, coping=ANTHRACITE),
        holes=[dict(vol="main", side="front", floor=0, a=P.x0 + 0.6, b=P.walk - 1.2, y0=0.3, y1=2.6),
               dict(vol="main", side="left", floor=0, a=0.0, b=P.z1 - 0.6, y0=0.3, y1=2.6)],
        win={"step": 2.3, "w": 1.2, "head": 2.4},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[canopy("main", "front", P.x0 - 0.4, P.x1 + 0.4, 2.0, 2.95, ANTHRACITE, posts=False),
              canopy("main", "left", 0.0, P.z1 + 2.0, 2.0, 2.95, ANTHRACITE, posts=False),
              cross_sign("main", "front", P.x0 + 1.4, 3.1 + 1.6, GREENCROSS, size=1.5, bg=WHITE),
              cross_sign("main", "left", 2.0, 3.1 * 2 + 1.6, GREENCROSS, size=1.3, bg=WHITE),
              sign("main", "front", P.x0 + 3.0, P.walk - 1.4, 3.2, 0.5, WHITE, letters=GREENCROSS),
              *[balcony("main", "back", L, -3.4, -0.6, 1.1, ANTHRACITE, rail=RAIL) for L in (1, 2)],
              ac_units([(-3.0, -2.6, 0)]), steps(P.walk, P.z1, 1.8)],
        doors=[dict(vol="main", side="back", at=-2.0, floor=L, route=False) for L in (1, 2)],
        back_door=True,
        loot=9,
    )


@design("hq-admin-tower", HQ)
def _admin_tower():
    # The hospital trust's offices: five storeys of red brick with deep-set windows paired in tall
    # anthracite frames, a steel fire escape down the side, a glazed top-floor meeting room set back
    # behind the roof deck.
    P = Plan(14, 12, 5, fh=3.3, side="right")
    return house(
        town=HQ, title="Hospital trust offices",
        use="Central Hospital quarter: the hospital trust's administration, five storeys of red brick with "
            "windows paired in tall anthracite frames, a steel fire escape down its side, a limestone base and "
            "a roof deck with a glazed stair house",
        P=P, wall=("brick", BRICK_RED), trim=ANTHRACITE, roof=flat(1.1, coping=rgb("c8c2b6")),
        win={"step": 2.0, "w": 1.0, "head": 2.6, "sill": 0.6},
        doors=[dict(vol="main", side="left", at=-2.6, floor=L, route=False) for L in (1, 2, 3, 4)],
        parts=P.parts(doors=[2.2, -2.2]),
        deco=[cladding("main", 0.0, 3.3 + 0.15 - 0.05, "limestone", LIMEWARM),
              fire_escape("main", "left", -4.4, -0.8, (1, 2, 3, 4), depth=1.3, tint=RAIL),
              fins("main", "front", 3.45, 3.3 * 5 + 0.15, "paint", ANTHRACITE, depth=0.2, w=0.22),
              sign("main", "front", P.x0 + 1.0, P.walk - 1.4, 2.8, 0.5, LIMEWARM, letters=NAVYSIGN),
              canopy("main", "front", P.walk - 1.6, P.walk + 1.6, 1.6, 2.8, ANTHRACITE, posts=False),
              ac_units([(-4.0, -3.4, 0), (-2.0, -3.4, 0)]), plant_room(-6.0, 1.4, -3.4, 4.6),
              steps(P.walk, P.z1, 1.8)],
        loot=12,
    )


@design("hq-records-office", HQ)
def _records():
    # Beige fair-faced concrete in long ribbon windows: a two-storey block with a narrower three-
    # storey head at one end, so the roof steps; anthracite bands at every slab.
    P = Plan(9, 12, 3, fh=3.2, side="left", x=-6.0)
    low = vol("low", (P.x1, P.z0, P.x1 + 12.0, P.z1), 2, flat(edge="rail", railTint=RAIL),
              wall=("castconcrete", BEIGE), win={"step": 1.6, "w": 1.45, "head": 2.3, "sill": 0.9})
    return house(
        town=HQ, title="Medical records and billing",
        use="Central Hospital quarter: medical records and billing, beige fair-faced concrete in long ribbon "
            "windows, a two-storey block stepping up to a three-storey head whose top floor opens on to the "
            "lower roof, anthracite bands at every slab",
        P=P, wall=("castconcrete", BEIGE), trim=ANTHRACITE, roof=flat(1.0, coping=ANTHRACITE),
        vols_extra=[low],
        links=[dict(a="main", b="low", floor=0, at=-2.5), dict(a="main", b="low", floor=1, at=-2.5)],
        doors=[roof_door("main", "right", 2.0, 2), dict(vol="low", side="front", at=P.x1 + 8.0)],
        win={"step": 1.7, "w": 1.4, "head": 2.3, "sill": 0.9},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[*[band(n, 3.2 * L + 0.15 - 0.22, ANTHRACITE, h=0.26) for n, Ls in (("main", (1, 2)), ("low", (1,)))
                for L in Ls],
              canopy("low", "front", P.x1 + 5.5, P.x1 + 10.5, 1.8, 2.9, ANTHRACITE, posts=False),
              sign("main", "front", P.x0 + 0.6, P.x1 - 0.6, 9.9, 0.6, ANTHRACITE, letters=rgb("e8dcc0")),
              planters([(P.x1 + 1.0, P.z0 + 0.8, P.x1 + 5.0, P.z0 + 1.8)], vname="low"),
              ac_units([(P.x1 + 9.0, -3.0, 0)], vname="low"), steps(P.walk, P.z1, 1.8)],
        loot=10,
    )


@design("hq-ambulance-station", HQ)
def _ambulance():
    # The ambulance station: three wide bays on the front, the crew's rooms over them, and the tall
    # hose-and-training tower at the corner, its top a lookout over the quarter.
    P = Plan(7, 10, 2, fh=3.6, side="left", x=-9.0)
    bays = vol("bays", (P.x1, P.z0, P.x1 + 15.0, P.z1), 2, flat(1.0, coping=rgb("e8e4dc")),
               wall=("brick", BRICK_RED), win={"step": 2.6, "w": 1.2, "head": 2.6})
    tower = vol("tower", (P.x0, P.z0 - 5.0, P.x1, P.z0), 4, flat(edge="rail", railTint=RAIL),
                wall=("panel", TERRA_DEEP), win={"step": 2.4, "w": 0.9, "head": 2.4})
    return house(
        town=HQ, title="Ambulance station",
        use="Central Hospital quarter: the ambulance station, three wide bays in red brick with the crew's rest "
            "rooms over them, a slender four-storey hose and training tower in deep terracotta panels at its "
            "corner whose top is a railed lookout, a red stripe and the station's name over the doors",
        P=P, wall=("brick", BRICK_RED), trim=rgb("e8e4dc"), roof=flat(1.0, coping=rgb("e8e4dc")),
        vols_extra=[bays, tower],
        links=[dict(a="main", b="bays", floor=0, at=-2.0), dict(a="main", b="bays", floor=1, at=-2.0),
               *[dict(a="main", b="tower", floor=L, at=P.x0 + 4.4) for L in (0, 1)]],
        holes=[dict(vol="bays", side="front", floor=0, a=P.x1 + 0.8 + i * 4.8, b=P.x1 + 4.2 + i * 4.8, y0=0.0, y1=3.0,
                    glass=False) for i in range(3)],
        doors=[dict(vol="bays", side="back", at=P.x1 + 7.0, route=False)],
        # (No back door: the tower stands against the main block's back wall; the links lead in.)
        back_door=False,
        win={"step": 2.4, "w": 1.1, "head": 2.6},
        parts=P.parts(doors=[2.2, -2.0]),
        deco=[band("bays", 3.6 + 0.15 - 0.4, rgb("c0392b"), h=0.34, sides=("front",)),
              sign("bays", "front", P.x1 + 2.0, P.x1 + 13.0, 3.6 + 0.15 + 0.2, 0.55, rgb("e8e4dc"),
                   letters=rgb("c0392b")),
              cross_sign("tower", "left", P.z0 - 2.5, 3.6 * 3 + 1.8, REDCROSS, size=1.4),
              ac_units([(P.x1 + 10.0, -2.6, 0)], vname="bays"), steps(P.walk, P.z1, 1.8)],
        loot=10,
    )


@design("hq-training-centre", HQ)
def _training():
    # The nursing school: terracotta panels between white concrete floor bands, a full-height glass
    # stair tower on its flank, the lecture hall's roof a railed deck, rooftop pavilion.
    P = Plan(18, 12, 3, fh=3.4, side="left", x=1.6)
    stairs = vol("lantern", (P.x0 - 3.2, P.z0 + 2.0, P.x0, P.z1 - 2.0), 4, flat(0.9, coping=WHITE),
                 wall=("panel", STEELBLUE), win={"none": True})
    return house(
        town=HQ, title="Nursing and medical training centre",
        use="Central Hospital quarter: the nursing school, terracotta rainscreen panels between white concrete "
            "floor bands, a glass lantern tower on its flank rising a storey over the roof, lecture rooms and "
            "a skills lab, a roof deck with a pavilion and roof lights",
        P=P, wall=("panel", TERRA), trim=WHITE, roof=flat(1.0, coping=WHITE),
        vols_extra=[stairs],
        links=[dict(a="main", b="lantern", floor=L, at=0.0) for L in (0, 1, 2)],
        holes=[dict(vol="lantern", side=s, floor=L, a=(P.z0 + 2.6 if s == "left" else P.x0 - 2.7),
                    b=(P.z1 - 2.6 if s == "left" else P.x0 - 0.5), y0=0.2, y1=3.0)
               for s in ("left", "front", "back") for L in range(4)],
        win={"step": 2.0, "w": 1.5, "head": 2.6, "sill": 0.8},
        parts=P.parts(doors=[2.4, -2.4]),
        deco=[*[band("main", 3.4 * L + 0.15 - 0.3, WHITE, h=0.42, depth=0.08) for L in (1, 2)],
              canopy("main", "front", P.walk - 2.4, P.walk + 2.4, 2.2, 3.1, WHITE),
              sign("main", "front", P.walk + 2.8, P.x1 - 0.8, 3.3, 0.55, WHITE, letters=TERRA_DEEP),
              skylight(1.0, -4.4, 5.0, -2.4), skylight(1.0, 1.0, 5.0, 3.0), ac_units([(7.4, -3.6, 0)]),
              pergola(-6.0, 1.0, -1.6, 4.6, tint=rgb("5e5a56")), steps(P.walk, P.z1, 2.0)],
        loot=11,
    )


# ================================================================================== RESIDENTIAL
@design("hq-gable-flats", HQ)
def _gable_flats():
    # Danish-style red-brick flats: four storeys under a steep dark-tiled gable, recessed loggias in
    # deep timber-lined frames on the front, a flat-roofed stair wing whose roof is a deck.
    P = Plan(16, 11, 4, fh=3.0, side="right", roof=False)
    side = wing(P, "left", 7.0, 3.6, 3, flat(edge="rail", railTint=RAIL), name="stairwing", at=-1.4,
                wall=("brick", BRICK_RED))
    return house(
        town=HQ, title="Gabled brick flats",
        use="Lower Town: four storeys of red-brick flats under a steep dark slate gable, balconies set in deep "
            "anthracite frames on the front, a three-storey side wing whose flat roof is a railed deck off the top "
            "floor",
        P=P, wall=("brick", BRICK_RED), trim=ANTHRACITE, roof=gable(0.85, m="slate", tint=rgb("3a3c40"), over=0.4),
        vols_extra=[side],
        links=[dict(a="main", b="stairwing", floor=L, at=-1.4) for L in (0, 1, 2)],
        doors=[roof_door("main", "left", -1.4, 3),
               *[dict(vol="main", side="front", at=-4.6, floor=L, route=False) for L in (1, 2, 3)]],
        win={"step": 2.3, "w": 1.1, "head": 2.3},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[*[balcony("main", "front", L, -6.0, -3.2, 1.3, ANTHRACITE, rail=RAIL) for L in (1, 2, 3)],
              frame("main", "front", -6.3, -2.9, 3.15, 3.0 * 4 + 0.15, ANTHRACITE, depth=1.35, t=0.25),
              canopy("main", "front", P.walk - 1.4, P.walk + 1.4, 1.4, 2.6, ANTHRACITE, posts=False),
              steps(P.walk, P.z1, 1.8)],
        loot=11,
    )


@design("hq-corner-flats", HQ)
def _corner_flats():
    # Brown-brick corner flats: five storeys with wrap-round corner balconies stacked at alternate
    # corners, a rooftop pavilion of timber slats on a railed deck.
    P = Plan(15, 13, 5, fh=3.0, side="left")
    pav = vol("pav", (P.x1 - 6.0, P.z0, P.x1, P.z0 + 4.0), 6, flat(0.9, coping=ANTHRACITE),
              wall=("brick", BRICK_BROWN), win={"step": 2.4, "w": 1.1, "head": 2.3})
    return house(
        town=HQ, title="Brown-brick corner flats",
        use="Lower Town: five storeys of brown-brick flats, balconies stacked on opposite corners floor by floor, "
            "a pale cast-stone ground floor of shops, a sixth-storey corner room clad in timber slats over the "
            "railed roof deck",
        P=P, wall=("brick", BRICK_BROWN), trim=ANTHRACITE, roof=flat(edge="rail", railTint=RAIL),
        vols_extra=[pav],
        links=[dict(a="main", b="pav", floor=L, at=P.x1 - 3.0) for L in range(5)],
        doors=[*[dict(vol="main", side="front", at=P.x1 - 2.2 if L % 2 else P.x0 + 2.8, floor=L, route=False)
                 for L in (1, 2, 3, 4)],
               dict(vol="pav", side="front", at=P.x1 - 4.0, floor=5, route=False)],
        holes=[dict(vol="main", side="front", floor=0, a=P.x1 - 6.6, b=P.x1 - 1.0, y0=0.3, y1=2.6)],
        win={"step": 2.2, "w": 1.1, "head": 2.3},
        # (The hall wall on the floors whose balcony door is at x0 + 2.8 stops 1.4 m short of the
        # front wall under a head: it met the front wall inside that door, 0.47 m and 0.67 m either
        # side, too narrow to walk through. Published by open_partition_ends.mjs, linkmove-v1.)
        parts=[*P.parts(doors=[2.2, -2.2], floors=[0, 1, 3], divide=False),
               dict(P.parts(doors=[2.2, -2.2], floors=[2, 4], divide=False)[0],
                    ways=[(P.z1 - 0.25 - 1.4, P.z1 - 0.25)]),
               *P.parts(doors=[2.2, -2.2], hall=True)[1:]],
        deco=[cladding("main", 0.0, 3.15 - 0.05, "concrete", LIMEGREY),  # (cast stone: one material fewer)
              cladding("pav", 3.0 * 5 + 0.15, 3.0 * 6 + 0.15, "slats", TIMBER),
              *[balcony("main", "front", L, (P.x1 - 4.0) if L % 2 else (P.x0 + 0.8), (P.x1 - 0.4) if L % 2 else
                        (P.x0 + 4.6), 1.4, ANTHRACITE, rail=RAIL) for L in (1, 2, 3, 4)],
              awning("main", "front", P.x1 - 6.8, P.x1 - 0.8, 2.8, 1.6, TERRA_DEEP, valance=False),
              planters([(P.x0 + 1.0, P.z0 + 1.0, P.x0 + 4.0, P.z0 + 2.0)]), steps(P.walk, P.z1, 1.8)],
        loot=13,
    )


@design("hq-loggia-flats", HQ)
def _loggia_flats():
    # White render and muted green panels in a chequer of loggias: four storeys, the stair core in
    # dark seam metal rising over the roof as a lookout, solar panels on the deck.
    P = Plan(17, 11, 4, fh=3.0, side="right")
    core = vol("core", (P.x1, -2.6, P.x1 + 3.0, 2.6), 5, flat(edge="rail", railTint=RAIL),
               wall=("seam", ANTHRACITE), win={"step": 2.0, "w": 0.6, "head": 2.4})
    return house(
        town=HQ, title="Loggia flats",
        use="Lower Town: four storeys of white-rendered flats with muted green panels framing recessed loggias "
            "in a chequer, a dark standing-seam stair tower at the end rising a storey over the roof to a railed "
            "lookout, solar panels on the deck",
        P=P, wall=("stucco", OFFWHITE), trim=ANTHRACITE, roof=flat(1.0, coping=ANTHRACITE),
        vols_extra=[core],
        links=[dict(a="main", b="core", floor=L, at=0.0) for L in range(4)],
        doors=[dict(vol="core", side="back", at=P.x1 + 1.5, floor=4, route=False)],
        win={"step": 2.4, "w": 1.3, "head": 2.4},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[*[cladding("main", 0.15 + L * 3.0, 0.15 + (L + 1) * 3.0, "panel", SAGE, sides=("front",),
                         a=((P.x0, P.x0 + 6.0) if L % 2 else (P.x0 + 6.0, P.x0 + 12.0))) for L in range(4)],
              *[balcony("main", "front", L, (P.x0 + 1.0) if L % 2 else (P.x0 + 7.0), (P.x0 + 5.0) if L % 2 else
                        (P.x0 + 11.0), 1.0, ANTHRACITE, rail=RAIL) for L in (1, 2, 3)],
              solar(P.x0 + 1.0, -4.4, P.x0 + 7.0, -1.0), canopy("main", "front", P.walk - 1.6, P.walk + 1.6, 1.6,
                                                               2.7, ANTHRACITE, posts=False),
              steps(P.walk, P.z1, 1.8)],
        loot=11,
    )


@design("hq-stepped-terraces", HQ)
def _stepped():
    # Hillside: three masses stepping down 3-2-1 storeys, each roof the next one's terrace (rails,
    # planters), in limestone and slats, outside stairs between the terraces.
    P = Plan(9, 11, 3, fh=3.0, side="left", x=-7.5)
    mid = vol("mid", (P.x1, P.z0 + 1.0, P.x1 + 7.5, P.z1), 2, flat(edge="rail", railTint=RAIL),
              wall=("slats", TIMBER), win={"step": 2.2, "w": 1.6, "head": 2.5, "sill": 0.5})
    low = vol("low", (P.x1 + 7.5, P.z0 + 2.0, P.x1 + 14.0, P.z1), 1, flat(edge="rail", railTint=RAIL),
              wall=("limestone", LIMEWARM), win={"step": 2.2, "w": 1.8, "head": 2.5, "sill": 0.4})
    return house(
        town=HQ, title="Stepped hillside terraces",
        use="Hillside: three homes stepping down the slope, three, two and one storeys of limestone and "
            "weathered timber slats, each roof the terrace of the one above with rails and planters, an outside "
            "stair from each terrace to the next",
        P=P, wall=("limestone", LIMEWARM), trim=ANTHRACITE, roof=flat(edge="rail", railTint=RAIL),
        vols_extra=[mid, low],
        # (The links at -2.6, in the front back room: at -0.4 the wall between the two back rooms,
        # at -0.3, met the shared wall inside them and cut each in two pieces too narrow to walk
        # through, a slit up the corner; owner, 2026-12-14: "gap at the wall inside this building".
        # Published by move_link_doorways.mjs, world linkmove-v1.)
        links=[dict(a="main", b="mid", floor=0, at=-2.6), dict(a="main", b="mid", floor=1, at=-2.6),
               dict(a="mid", b="low", floor=0, at=0.6)],
        doors=[roof_door("main", "right", 2.6, 2),
               dict(vol="mid", side="right", at=-0.8, floor=1, route=False),
               dict(vol="low", side="front", at=P.x1 + 11.0)],
        win={"step": 2.2, "w": 1.3, "head": 2.4},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[planters([(P.x1 + 0.6, P.z1 - 1.6, P.x1 + 4.0, P.z1 - 0.6)], vname="mid"),
              planters([(P.x1 + 8.2, P.z1 - 1.6, P.x1 + 12.0, P.z1 - 0.6)], vname="low"),
              pergola(P.x1 + 8.0, P.z0 + 2.6, P.x1 + 13.4, P.z0 + 6.0, vname="low", tint=rgb("6a5a48")),
              canopy("main", "front", P.walk - 1.4, P.walk + 1.4, 1.4, 2.6, ANTHRACITE, posts=False),
              steps(P.walk, P.z1, 1.6)],
        loot=10,
    )


@design("hq-sawtooth-rowhouses", HQ)
def _rowhouses():
    # Three narrow townhouses under alternating shed roofs (a sawtooth silhouette against the hill),
    # each front its own colour of panel, a shared roof deck over the middle one.
    P = Plan(7, 10, 3, fh=3.0, side="right", x=0.0, roof=True)
    west = vol("west", (P.x0 - 6.5, P.z0, P.x0, P.z1), 3, {"type": "shed", "rise": 2.0, "high": "left", "m": "seam",
                                                         "tint": ANTHRACITE, "over": 0.3},
               wall=("panel", TERRA))
    east = vol("east", (P.x1, P.z0, P.x1 + 6.5, P.z1), 3, {"type": "shed", "rise": 2.0, "high": "right", "m": "seam",
                                                         "tint": ANTHRACITE, "over": 0.3},
               wall=("panel", STEELBLUE))
    return house(
        town=HQ, title="Sawtooth rowhouses",
        use="Hillside: three narrow three-storey townhouses, the outer two under steep standing-seam shed roofs "
            "rising away from the middle one (a sawtooth against the hill), their fronts in terracotta, sage and "
            "blue panels, the middle house's roof a railed deck between them",
        P=P, wall=("panel", SAGE), trim=ANTHRACITE, roof=flat(edge="rail", railTint=RAIL),
        vols_extra=[west, east],
        links=[*[dict(a="main", b="west", floor=L, at=-1.6) for L in range(3)],
               *[dict(a="main", b="east", floor=L, at=-1.6) for L in range(3)]],
        doors=[dict(vol="west", side="front", at=P.x0 - 3.2), dict(vol="east", side="front", at=P.x1 + 3.2)],
        win={"step": 1.8, "w": 1.0, "head": 2.4},
        parts=P.parts(doors=[2.0, -2.0], hall=False),
        deco=[*[balcony(n, "front", 2, a, b, 0.9, ANTHRACITE, rail=RAIL)
                for n, a, b in (("west", P.x0 - 5.6, P.x0 - 4.4), ("east", P.x1 + 4.4, P.x1 + 5.6))],
              planters([(P.x0 + 0.6, P.z0 + 0.6, P.x1 - 2.0, P.z0 + 1.4)]),
              steps(P.walk, P.z1, 1.6)],
        loot=10,
    )


@design("hq-slat-villa", HQ)
def _slat_villa():
    # A hill villa in silvered timber slats over a dark plinth storey, a cantilever-deep roof deck
    # reached by an outside steel stair, big glass to the view.
    P = Plan(13, 10, 2, fh=3.2, side="right")
    return house(
        town=HQ, title="Timber hill villa",
        use="Hillside: a two-storey villa in silvered timber slats over a dark-rendered ground floor, wide glass "
            "to the hospital and the valley, a balcony along the upper floor and an outside steel stair to the "
            "railed roof deck",
        P=P, wall=("slats", TIMBER), trim=ANTHRACITE,
        roof=flat(edge="rail", railTint=RAIL, gaps=[("left", P.z1 - 6.39, P.z1 - 5.19)]),
        holes=[dict(vol="main", side="front", floor=1, a=P.x0 + 0.8, b=P.x0 + 6.4, y0=0.2, y1=2.7)],
        doors=[dict(vol="main", side="front", at=P.x0 + 7.4, floor=1, route=False)],
        win={"step": 2.4, "w": 1.6, "head": 2.5, "sill": 0.6},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[cladding("main", 0.0, 3.35 - 0.05, "paint", rgb("4a4744")),
              balcony("main", "front", 1, P.x0 - 1.2, P.x1 - 0.4, 1.4, ANTHRACITE, rail=RAIL),
              landing(P.x0 - 1.2, P.z1 - 0.6, P.x0, P.z1, 3.35, rgb("55585b"), rails=("w",)),
              ext_stair("z", P.z1 - 0.6, P.z1 - 0.6 - 4.59, P.x0 - 1.2, P.x0, 3.35, 3.2, tint=rgb("55585b"),
                        side="lo"),
              landing(P.x0 - 1.2, P.z1 - 6.39, P.x0, P.z1 - 5.19, 6.55, rgb("55585b"), rails=("w", "n")),
              planters([(1.0, -4.0, 4.0, -3.2)]), steps(P.walk, P.z1, 1.6)],
        loot=8,
    )


@design("hq-hill-flats", HQ)
def _hill_flats():
    # Four storeys of light limestone and charcoal brick bands, balconies that alternate side to side
    # up the front, a gallery of the top floor under a flat roof canopy.
    P = Plan(16, 11, 4, fh=3.0, side="left")
    return house(
        town=HQ, title="Hillside flats",
        use="Hillside: four storeys of flats in light limestone with charcoal brick bands at the slabs, balconies "
            "alternating left and right up the front, a dark canopy over the entrance, a railed roof deck with "
            "a water tank",
        P=P, wall=("limestone", LIMEGREY), trim=CHARCOAL, roof=flat(1.0, coping=CHARCOAL),
        doors=[dict(vol="main", side="front", at=(P.x1 - 3.0) if L % 2 else (P.x0 + 5.0), floor=L, route=False)
               for L in (1, 2, 3)],
        win={"step": 2.2, "w": 1.2, "head": 2.4},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[*[band("main", 3.0 * L + 0.15 - 0.3, CHARCOAL, h=0.45, depth=0.05) for L in (1, 2, 3)],
              *[balcony("main", "front", L, (P.x1 - 5.0) if L % 2 else (P.x0 + 3.2), (P.x1 - 1.0) if L % 2 else
                        (P.x0 + 7.0), 1.3, CHARCOAL, rail=RAIL) for L in (1, 2, 3)],
              canopy("main", "front", P.walk - 1.6, P.walk + 1.6, 1.6, 2.7, CHARCOAL, posts=False),
              water_tank(4.6, -2.6, r=1.0, h=1.8, legs=1.6, tint=rgb("7a7e82"), roof=CHARCOAL, m="metal"),
              steps(P.walk, P.z1, 1.8)],
        loot=11,
    )


@design("hq-black-gable-house", HQ)
def _black_house():
    # A Nordic black-stained timber house: a tall steep gable, a glazed gable end, a low flat-roofed
    # annex whose roof is a terrace off the upper floor.
    P = Plan(8, 11, 2, fh=3.0, side="right", roof=False)
    annex = wing(P, "left", 6.0, 4.4, 1, flat(edge="rail", railTint=RAIL), name="annex", at=-1.8,
                 wall=("slats", TIMBER_DARK))
    return house(
        town=HQ, title="Black timber gable house",
        use="Hillside: a Nordic house in black-stained timber slats under a tall steep standing-seam gable, a "
            "glazed front gable storey, a low annex whose roof is a railed terrace off the bedroom floor",
        P=P, wall=("slats", TIMBER_DARK), trim=rgb("d8d2c8"),
        roof=gable(1.0, m="seam", tint=rgb("2c2e30"), over=0.3, along="z"),
        vols_extra=[annex],
        links=[dict(a="main", b="annex", floor=0, at=-1.8)],
        doors=[roof_door("main", "left", -1.8, 1)],
        holes=[dict(vol="main", side="front", floor=1, a=P.x0 + 0.9, b=P.x1 - 2.6, y0=0.2, y1=2.6)],
        win={"step": 2.0, "w": 0.9, "head": 2.3},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[planters([(P.x0 - 4.0, -4.0, P.x0 - 0.8, -3.2)], vname="annex"), steps(P.walk, P.z1, 1.6)],
        loot=7,
    )


@design("hq-staff-galleries", HQ)
def _galleries():
    # The nurses' residence: three storeys reached from open galleries along the front (decks on
    # posts, rails), an outside stair at each end, terracotta panels between the doors.
    P = Plan(22, 9, 3, fh=3.0, side="right")
    gal = porch(P, "front", P.x0, P.x1, 1.8, floors=3, roof=flat(), deck=rgb("7c7872"), post=("paint", ANTHRACITE),
                postSize=0.22, name="gallery")
    return house(
        town=HQ, title="Staff residence with galleries",
        use="Central Hospital quarter: the nurses' and doctors' residence, three storeys of flats in muted "
            "terracotta panels and off-white render opening on to deck galleries along the front, an outside "
            "concrete stair at each end, a roof deck with solar panels",
        P=P, wall=("stucco", OFFWHITE), trim=ANTHRACITE, roof=flat(1.0, coping=ANTHRACITE),
        vols_extra=[gal],
        doors=[*[dict(vol="main", side="front", at=a, floor=L, route=False) for L in (1, 2) for a in (-7.5, -1.5, 4.5)]],
        win={"step": 3.0, "w": 1.2, "head": 2.4},
        parts=P.parts(doors=[1.8, -1.8]),
        deco=[cladding("main", 0.15, 3.0 * 3 + 0.15, "panel", TERRA, sides=("front",), a=(P.x0 + 1.0, P.x0 + 5.5)),
              cladding("main", 0.15, 3.0 * 3 + 0.15, "panel", TERRA, sides=("front",), a=(2.0, 3.6)),
              solar(-8.0, -3.4, 0.0, -0.6), steps(P.walk, P.z1 + 1.8, 2.0)],
        loot=12,
    )


# ================================================================================== COMMERCIAL
@design("hq-square-cafe", HQ)
def _cafe():
    # The café on the square: a glazed corner under a long anthracite canopy, warm brick upstairs,
    # the roof a terrace with a pergola and planters looking over the square.
    P = Plan(13, 10, 2, fh=3.3, side="left")
    return house(
        town=HQ, title="Café on the square",
        use="Lower Town: the café on the square, its ground floor glazed round the corner under a long "
            "anthracite canopy, warm red brick over it, a roof terrace under a timber pergola with planters "
            "looking over the square",
        P=P, wall=("brick", BRICK_RED), trim=ANTHRACITE, roof=flat(1.0, coping=ANTHRACITE),
        holes=[dict(vol="main", side="front", floor=0, a=P.walk + 1.0, b=P.x1 - 0.6, y0=0.25, y1=2.8),
               dict(vol="main", side="right", floor=0, a=-1.0, b=P.z1 - 0.6, y0=0.25, y1=2.8)],
        win={"step": 2.2, "w": 1.3, "head": 2.5},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[canopy("main", "front", P.x0 - 0.3, P.x1 + 0.3, 2.4, 3.0, ANTHRACITE, posts=False),
              canopy("main", "right", -1.2, P.z1 + 2.4, 2.4, 3.0, ANTHRACITE, posts=False),
              sign("main", "front", P.walk + 1.2, P.x1 - 0.8, 3.45, 0.5, rgb("e8dcc0"), letters=TERRA_DEEP),
              # (The planter clear of the roof flight's head: across it, it stopped players on
              # the last step, 2026-12-06 stair walk of every new design.)
              pergola(-1.6, -4.0, 5.6, 1.0, tint=rgb("6a5a48")), planters([(-3.4, -4.4, -1.8, -3.6)]),
              steps(P.walk, P.z1, 1.8)],
        loot=7,
    )


@design("hq-bakery-flats", HQ)
def _bakery():
    # A bakery with flats over it: dusty-rose plaster, a shopfront of tall arched-head windows in a
    # limestone surround, a mansard of dark seam metal with a deck.
    # The stair stands clear of the mansard (off): against the side wall its roof flight ran up
    # under the mansard's ring and stopped players half way (owner, 2026-12-05: "this new
    # building have a block blocking the stairs"). ns-mansard-flats does the same.
    P = Plan(11, 10, 2, fh=3.1, side="right", off=0.75)
    return house(
        town=HQ, title="Bakery with flats",
        use="Lower Town: the bakery, its shopfront in a limestone surround under a striped awning, dusty "
            "terracotta plaster above, a mansard of dark standing-seam metal round a roof deck",
        P=P, wall=("stucco", rgb("e2b6a2")), trim=CREAM, roof={"type": "mansard", "h": 1.6, "inset": 0.7, "m": "seam",
                                                                "tint": ANTHRACITE, "coping": ANTHRACITE},
        holes=[dict(vol="main", side="front", floor=0, a=P.x0 + 0.8, b=P.walk - 1.2, y0=0.4, y1=2.6)],
        win={"step": 2.2, "w": 1.1, "head": 2.4, "muntins": True},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[cladding("main", 0.0, 3.0, "limestone", LIMEWARM, sides=("front",)),
              awning("main", "front", P.x0 + 0.6, P.walk - 1.0, 2.9, 1.5, rgb("b65a3e")),
              sign("main", "front", P.x0 + 0.8, P.walk - 1.2, 3.0, 0.45, CREAM, letters=rgb("6a3a2a")),
              steps(P.walk, P.z1, 1.6)],
        loot=8,
    )


@design("hq-corner-store", HQ)
def _corner_store():
    # A convenience store under one long shed roof rising to the street, a glass front, the storage
    # loft over the back reached from the stair and out on to the roof deck at its low end.
    P = Plan(12, 11, 2, fh=3.0, side="left")
    dock = wing(P, "right", 7.0, 4.0, 1, flat(edge="rail", railTint=RAIL), name="dock", at=-1.0,
                wall=("seam", rgb("6c7a72")))
    return house(
        town=HQ, title="Corner store",
        use="Lower Town: the corner store, sage standing-seam metal and a full glass front under a dark canopy, "
            "two storeys under a flat roof with a railed deck, a loading dock wing whose roof is a deck too",
        P=P, wall=("seam", rgb("8a9a8e")), trim=ANTHRACITE, roof=flat(0.9, coping=ANTHRACITE),
        vols_extra=[dock],
        links=[dict(a="main", b="dock", floor=0, at=-1.0)],
        doors=[roof_door("main", "right", -1.0, 1), dict(vol="dock", side="back", at=P.x1 + 2.0, route=False)],
        holes=[dict(vol="main", side="front", floor=0, a=P.walk + 1.0, b=P.x1 - 0.6, y0=0.3, y1=2.6)],
        win={"step": 2.4, "w": 1.4, "head": 2.4},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[canopy("main", "front", P.x0, P.x1, 1.8, 2.8, ANTHRACITE, posts=False),
              sign("main", "front", P.walk + 1.0, P.x1 - 0.6, 3.05, 0.5, rgb("e8a43a"), letters=ANTHRACITE),
              ac_units([(-3.0, -3.0, 0)]), steps(P.walk, P.z1, 1.6)],
        loot=8,
    )


@design("hq-cycle-workshop", HQ)
def _cycle():
    # A cycle shop and workshop: one tall storey under a steep gable of slats and glass toward the
    # square, a gallery storey inside, a dormer-like roof lookout.
    P = Plan(10, 13, 2, fh=3.2, side="right", roof=False)
    return house(
        town=HQ, title="Cycle shop and workshop",
        use="Lower Town: the cycle shop, a steep gable of weathered timber slats over a glazed ground floor "
            "facing the square, the workshop and its gallery storey behind, a dark metal roof",
        P=P, wall=("slats", TIMBER), trim=ANTHRACITE, roof=gable(0.8, m="seam", tint=rgb("4a4e52"), over=0.35, along="z"),
        holes=[dict(vol="main", side="front", floor=0, a=P.x0 + 0.6, b=P.walk - 1.2, y0=0.25, y1=2.8)],
        win={"step": 2.4, "w": 1.2, "head": 2.4},
        parts=P.parts(doors=[2.2, -2.2]),
        deco=[cladding("main", 0.0, 3.35, "paint", ANTHRACITE, sides=("left", "right", "back")),
              sign("main", "front", P.x0 + 0.6, P.walk - 1.2, 3.05, 0.45, rgb("e8dcc0"), letters=rgb("2f6a8a")),
              canopy("main", "front", P.x0 + 0.3, P.x1 - 0.3, 1.4, 2.9, ANTHRACITE, posts=False),
              steps(P.walk, P.z1, 1.6)],
        loot=8,
    )


@design("hq-florist", HQ)
def _florist():
    # The florist and gift shop by the hospital: a little limestone pavilion with a glass winter-garden
    # front under a deep pergola, a flat for the owners over it.
    P = Plan(10, 9, 2, fh=3.0, side="left")
    return house(
        town=HQ, title="Florist and gift shop",
        use="Central Hospital quarter: the florist and gift shop by the hospital, a small limestone house with a "
            "glazed winter-garden shopfront, sage window frames, a pergola'd roof terrace above the owners' flat",
        P=P, wall=("limestone", LIMEWARM), trim=rgb("5e7a5e"), roof=flat(edge="rail", railTint=rgb("5e7a5e")),
        holes=[dict(vol="main", side="front", floor=0, a=P.walk + 1.0, b=P.x1 - 0.6, y0=0.25, y1=2.7)],
        win={"step": 2.0, "w": 1.0, "head": 2.3, "muntins": True},
        parts=P.parts(doors=[1.8, -1.8]),
        deco=[awning("main", "front", P.walk + 0.8, P.x1 - 0.4, 2.85, 1.4, rgb("5e7a5e"), valance=False),
              sign("main", "front", P.walk + 1.0, P.x1 - 0.6, 3.0, 0.4, WHITE, letters=rgb("5e7a5e")),
              # (The pergola clear of the roof flight: its post stood over the flight and stopped
              # players half way up, 2026-12-06 stair walk of every new design.)
              pergola(-2.2, -3.6, 0.8, 0.6, tint=rgb("5e7a5e")), planters([(1.6, -3.6, 4.2, -2.8)]),
              steps(P.walk, P.z1, 1.6)],
        loot=6,
    )


@design("hq-minimarket", HQ)
def _minimarket():
    # The quarter's supermarket: a wide single sales hall behind a long glass front under a deep
    # canopy on posts (a covered walkway), offices on a smaller upper storey, roof parking deck look.
    P = Plan(9, 12, 2, fh=3.4, side="right", x=-8.0)
    hall = vol("sales", (P.x1, P.z0, P.x1 + 16.0, P.z1), 1, flat(0.9, coping=ANTHRACITE),
               wall=("panel", rgb("c9c3b4")), win={"step": 3.0, "w": 1.6, "head": 2.6, "sill": 1.4})
    return house(
        town=HQ, title="Neighbourhood supermarket",
        use="Central Hospital quarter: the supermarket opposite the hospital, a long sales hall in warm grey "
            "panels behind a glass front under a deep anthracite canopy on posts, its offices in a two-storey "
            "end block of dark seam metal, the hall's roof a deck",
        P=P, wall=("seam", ANTHRACITE), trim=WHITE, roof=flat(1.0, coping=WHITE),
        vols_extra=[hall],
        # (One link: a second at 2.6 opened onto the side of the stair flight, the step ending in
        # it, 0.22 m and 0.44 m either side, a slit; walled up in world hqslots-v1 and linkmove-v1.)
        links=[dict(a="main", b="sales", floor=0, at=-2.0)],
        doors=[roof_door("main", "right", 0.4, 1), dict(vol="sales", side="back", at=P.x1 + 12.0, route=False)],
        holes=[dict(vol="sales", side="front", floor=0, a=P.x1 + 0.8, b=P.x1 + 14.6, y0=0.3, y1=2.8)],
        win={"step": 2.4, "w": 1.2, "head": 2.4},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[canopy("sales", "front", P.x1, P.x1 + 16.0, 3.0, 3.2, ANTHRACITE),
              sign("sales", "front", P.x1 + 4.0, P.x1 + 12.0, 3.5, 0.7, rgb("2f7a4a"), letters=WHITE),
              ac_units([(P.x1 + 4.0, -3.0, 0), (P.x1 + 8.0, -3.0, 0)], vname="sales"), steps(P.walk, P.z1, 1.6)],
        loot=10,
    )


@design("hq-hill-restaurant", HQ)
def _restaurant():
    # The hill restaurant: a long low dining room under a shallow hip of dark metal, a covered terrace
    # on posts along its view side whose roof is a deck off the upper bar, limestone and timber.
    P = Plan(10, 11, 2, fh=3.2, side="right", x=-5.0)
    dining = vol("dining", (P.x1, P.z0, P.x1 + 12.0, P.z1), 1, {"type": "hip", "pitch": 0.32, "m": "seam",
                                                               "tint": ANTHRACITE, "over": 0.6},
                 wall=("slats", TIMBER), win={"step": 2.2, "w": 1.6, "head": 2.6, "sill": 0.5})
    terr = vol("terrace", (P.x1, P.z1, P.x1 + 12.0, P.z1 + 3.2), 1, flat(), open=True, deck=rgb("6c5a48"),
               post=("paint", ANTHRACITE), postSize=0.22)
    return house(
        town=HQ, title="Hill restaurant",
        use="Hillside: the hill restaurant looking down on the hospital, a limestone bar block of two storeys and "
            "a long timber-slatted dining room under a shallow dark hip roof, a covered terrace on posts along "
            "its front, the bar's roof a railed lookout deck",
        P=P, wall=("limestone", LIMEWARM), trim=ANTHRACITE, roof=flat(edge="rail", railTint=RAIL),
        vols_extra=[dining, terr],
        # (One link: a second at 2.4 opened onto the side of the stair flight, 0.14 m and 0.52 m
        # either side of the step ending in it; walled up in world hqslots-v1 and linkmove-v1.)
        links=[dict(a="main", b="dining", floor=0, at=-2.0)],
        doors=[dict(vol="dining", side="front", at=P.x1 + 6.0)],
        win={"step": 2.2, "w": 1.2, "head": 2.5},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[sign("main", "front", P.x0 + 0.6, P.walk - 1.2, 2.9, 0.5, ANTHRACITE, letters=rgb("e8c88a")),
              ac_units([(-8.0, -3.4, 0)]), steps(P.walk, P.z1, 1.8)],
        loot=8,
    )


# ================================================================================== UTILITY
@design("hq-works-depot", HQ)
def _depot():
    # The council works depot: a high steel shed with two roller-door bays under a shallow gable, the
    # depot office in brick at the end with a lookout deck.
    P = Plan(8, 10, 2, fh=3.2, side="left", x=-9.0)
    shed = vol("shed", (P.x1, P.z0, P.x1 + 14.0, P.z1), 2, {"type": "gable", "pitch": 0.28, "m": "metal",
                                                           "tint": rgb("6a7076"), "over": 0.5, "along": "x"},
               wall=("metal", rgb("8a929a")), win={"step": 3.2, "w": 1.6, "head": 2.4, "sill": 3.6 - 0.0,
                                                    "floors": {"all": [1]}})
    return house(
        town=HQ, title="Works depot",
        use="Lower Town: the works and maintenance depot, a high grey corrugated shed with two roller-door bays "
            "under a shallow gable, a brick office block at its end with a railed lookout roof",
        P=P, wall=("brick", BRICK_DARK), trim=rgb("d8d4cc"), roof=flat(edge="rail", railTint=RAIL),
        vols_extra=[shed],
        links=[dict(a="main", b="shed", floor=0, at=-1.6), dict(a="main", b="shed", floor=1, at=-1.6)],
        holes=[dict(vol="shed", side="front", floor=0, a=P.x1 + 1.5 + i * 6.5, b=P.x1 + 5.5 + i * 6.5, y0=0.0,
                    y1=3.6, glass=False) for i in range(2)],
        doors=[dict(vol="shed", side="back", at=P.x1 + 7.0, route=False)],
        win={"step": 2.2, "w": 1.1, "head": 2.4},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[sign("main", "front", P.x0 + 0.6, P.x1 - 0.6, 5.95, 0.5, rgb("e8a43a"), letters=ANTHRACITE),
              steps(P.walk, P.z1, 1.6)],
        loot=8,
    )


@design("hq-pump-house", HQ)
def _pump():
    # The water and power substation: a dark brick hall with tall slit windows, a square vent tower
    # rising twice its height (a landmark from the plane), louvred plant on its roof.
    P = Plan(11, 9, 2, fh=3.4, side="right")
    tower = vol("vent", (P.x0 - 3.6, P.z0 + 1.5, P.x0, P.z0 + 5.1), 4, flat(edge="rail", railTint=RAIL),
                wall=("brick", BRICK_DARK), win={"step": 2.0, "w": 0.6, "head": 2.6, "sill": 0.9})
    return house(
        town=HQ, title="Pumping station and substation",
        use="Lower Town: the quarter's pumping station and substation, a dark brick hall with tall narrow "
            "windows and a square brick vent tower twice its height whose top is a railed lookout, louvred "
            "plant on the hall's roof",
        P=P, wall=("brick", BRICK_DARK), trim=rgb("c8c2b6"), roof=flat(0.9, coping=rgb("c8c2b6")),
        vols_extra=[tower],
        links=[dict(a="main", b="vent", floor=L, at=P.z0 + 3.3) for L in (0, 1)],
        win={"step": 1.9, "w": 0.7, "head": 2.8, "sill": 0.6},
        parts=P.parts(doors=[2.0, -2.0]),
        # (The air-conditioning box on the far side from the stair: at the roof flight's head it
        # shut the way out on to the roof, 2026-12-06 stair walk of every new design.)
        deco=[plant_room(-2.0, -3.0, 2.6, -0.4), ac_units([(-3.8, 2.6, 0)]),
              sign("main", "front", P.x0 + 0.6, P.walk - 1.2, 2.7, 0.4, rgb("2a3a4a"), letters=rgb("dfe6ea")),
              steps(P.walk, P.z1, 1.6)],
        loot=6,
    )


@design("hq-estates-garage", HQ)
def _estates():
    # The hospital's estates and stores: an ochre-panelled garage of three vehicle doors, the stores
    # upstairs, a tall water tank and a gantry of solar panels on the roof.
    P = Plan(8, 10, 2, fh=3.4, side="left", x=-6.5)
    garage = vol("garage", (P.x1, P.z0, P.x1 + 12.0, P.z1), 2, flat(0.9, coping=ANTHRACITE),
                 wall=("panel", rgb("d8b27a")), win={"step": 2.6, "w": 1.4, "head": 2.4, "floors": {"all": [1]}})
    return house(
        town=HQ, title="Hospital estates and stores",
        use="Central Hospital quarter: the hospital's estates garage and stores, ochre rainscreen panels over "
            "three vehicle doors, the stores upstairs, a dark metal stair block, a water tank and solar panels "
            "on the roof",
        P=P, wall=("seam", ANTHRACITE), trim=WHITE, roof=flat(1.0, coping=WHITE),
        vols_extra=[garage],
        links=[dict(a="main", b="garage", floor=0, at=-2.0), dict(a="main", b="garage", floor=1, at=-2.0)],
        holes=[dict(vol="garage", side="front", floor=0, a=P.x1 + 0.8 + i * 3.8, b=P.x1 + 3.8 + i * 3.8, y0=0.0,
                    y1=3.0, glass=False) for i in range(3)],
        doors=[dict(vol="garage", side="back", at=P.x1 + 8.0, route=False)],
        win={"step": 2.4, "w": 1.1, "head": 2.4},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[water_tank(P.x1 + 9.0, -2.0, vname="garage", r=1.1, h=2.2, legs=2.0, tint=rgb("8a9096"), roof=ANTHRACITE,
                         m="metal"),
              solar(P.x1 + 1.0, -4.2, P.x1 + 6.5, -0.8, vname="garage"), steps(P.walk, P.z1, 1.6)],
        loot=7,
    )



# ------------------------------------------------------------------------------- colourways
# (Owner, 2026-12-05: "add more of the new built buildings to fill-out the space but just change
# the color/texture on so it looks diffrent"): the same plans in another cladding, so a repeat
# along the ring's streets does not read as a copy. The design's main wall, wherever its spec
# names it (the main volume and the wings that share it), swaps for the colourway's.
def _swap(x, old, new):
    if x == old:
        return new
    if isinstance(x, dict):
        return {k: _swap(v, old, new) for k, v in x.items()}
    if isinstance(x, list):
        return [_swap(v, old, new) for v in x]
    if isinstance(x, tuple) and not all(isinstance(v, (int, float)) for v in x):
        return tuple(_swap(v, old, new) for v in x)
    return x


def colourway(base, did, wall, title, use):
    @design(did, HQ)
    def _variant():
        spec = DESIGNS[base]()
        spec = _swap(spec, spec["wall"], wall)
        spec["title"], spec["use"] = title, use
        return spec
    return _variant


colourway("hq-gable-flats", "hq-gable-flats-sage", ("stucco", rgb("c9d4c4")), "Sage gable flats",
          "Central Hospital quarter: four storeys of flats under a steep slate gable, rendered in pale sage")
colourway("hq-hill-flats", "hq-hill-flats-brick", ("brick", BRICK_BROWN), "Brown-brick hill flats",
          "Central Hospital quarter: four storeys of flats in brown brick with charcoal bands at the slabs and balconies")
colourway("hq-loggia-flats", "hq-loggia-flats-ochre", ("stucco", rgb("e3c48f")), "Ochre loggia flats",
          "Central Hospital quarter: five storeys of ochre-rendered flats, each with a recessed loggia")
colourway("hq-sawtooth-rowhouses", "hq-sawtooth-rowhouses-terra", ("panel", TERRA), "Terracotta sawtooth rowhouses",
          "Central Hospital quarter: a row of three-storey houses in terracotta panels under sawtooth roofs")
colourway("hq-black-gable-house", "hq-white-gable-house", ("stucco", OFFWHITE), "White gable house",
          "Central Hospital quarter: a two-storey house rendered white under a steep dark gable")
colourway("hq-square-cafe", "hq-square-cafe-blue", ("panel", STEELBLUE), "Blue corner café",
          "Central Hospital quarter: a café in steel-blue panels with flats over it")

del math
