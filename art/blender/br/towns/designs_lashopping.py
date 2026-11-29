"""
La Shopping, once Southgate (owner, 2026-11-29: "remove big white emty building and the sketch 3D
houses and build a big shopping center instead with multible floors and roof-top, garage and some
other buildings outside and rename south-gate to La shopping"; "ensure to build a few new
buildings to replace the sketch buildings at south gate that will be around the shopping center").

  the mall and its garage   mall.py (their own builders, the town kit's parts)
  around them               eight designs of the same kit as the towns' houses: a residential
                            tower, a boutique hotel, an office block, two rows of shops with flats
                            over them, townhouses, a corner café and a clinic; city buildings, none
                            like the towns' or Downtown's.
"""
from designs import (CHARCOAL, CREAM, NAVY, WHITE, Plan, ac_units, awning, band, cornice, design, flat, house, lamp,
                     pergola, planters, porch, rgb, sign, steps)
import mall

LS = "southgate"


def built(cls, title, use, loot):
    """A design made by its own builder (mall.py) rather than the house kit."""
    return lambda: dict(town=LS, title=title, use=use, loot=loot, builder=lambda: cls().build())


design("la-shopping-mall", LS)(built(
    mall.Mall, "La Shopping mall",
    "La Shopping: the mall, 116 by 70 m, three floors round a mall street under a glass lantern: 52 shops "
    "with glass fronts and coloured fascias, galleries and bridges, double flights through the void, a "
    "department store at each end, the main entrances under a glass front three storeys high, its name in "
    "gold letters, and a roof deck with planters and pergolas",
    40))

design("la-shopping-garage", LS)(built(
    mall.Garage, "La Shopping garage",
    "La Shopping: the mall's car park, 60 by 40 m, a ground level and three decks, the top one open, ramps a "
    "car can drive between them, a stair at each end, parapets, columns and marked bays",
    10))


@design("ls-residences", LS)
def _ls_residences():
    P = Plan(14, 12, 6, side="right")
    glass = rgb("3c5060")
    return house(
        town=LS, title="La Shopping residences", P=P,
        use="La Shopping: a six-storey tower of flats in white render with charcoal floor bands, deep balconies "
            "on its front, a lobby canopy and a roof deck with planters",
        wall=("plaster", rgb("f0eee8")), trim=CHARCOAL, roof=flat(1.1, coping=CHARCOAL),
        win={"step": 2.2, "w": 1.3, "head": 2.4},
        parts=P.parts(doors=[2.4, -2.4]),
        deco=[*[band("main", P.fh * L + 0.15 - 0.2, CHARCOAL) for L in range(1, 6)],
              awning("main", "front", P.walk - 1.6, P.walk + 1.6, 2.9, 1.6, CHARCOAL, valance=False),
              planters([(-6.2, 3.6, -2.2, 5.4), (-6.2, -5.4, -2.2, -3.6)]), ac_units([(2.0, -4.2, 0)]),
              steps(P.walk, P.z1, 1.8), lamp(P.walk + 1.8, 2.4, P.z1 + 0.05, glass)],
        loot=12,
    )


@design("ls-boutique-hotel", LS)
def _ls_hotel():
    P = Plan(16, 12, 5, side="left")
    terra = rgb("c86b4a")
    gold = rgb("d8b060")
    return house(
        town=LS, title="Hotel La Shopping", P=P,
        use="La Shopping: a five-storey boutique hotel in terracotta render, cream stone bands, a gold sign and a "
            "long canopy over its lobby, a roof terrace with a pergola",
        wall=("stucco", terra), trim=CREAM, roof=flat(1.2, coping=CREAM),
        win={"step": 2.0, "w": 1.0, "head": 2.4, "muntins": True},
        parts=P.parts(doors=[2.6, -2.6]),
        deco=[band("main", P.fh + 0.15 - 0.25, CREAM), band("main", 3 * P.fh + 0.15 - 0.25, CREAM),
              cornice("main", CREAM, h=0.5, depth=0.35),
              sign("main", "front", 1.0, 6.4, 3.3, 0.8, rgb("3a2a22"), letters=gold),
              awning("main", "front", P.walk - 2.4, P.walk + 2.4, 3.0, 2.2, rgb("3a2a22")),
              pergola(1.8, -5.2, 6.6, -1.0, tint=rgb("6a4a30")), planters([(2.0, 3.8, 7.2, 5.4)]),
              steps(P.walk, P.z1, 2.4)],
        loot=12,
    )


@design("ls-office", LS)
def _ls_office():
    P = Plan(16, 12, 4, side="right")
    return house(
        town=LS, title="La Shopping offices", P=P,
        use="La Shopping: a four-storey office block, dark grey cladding and long ribbon windows, a steel "
            "canopy over the door, roof plant and a deck",
        wall=("metal", rgb("5a6068")), trim=rgb("b8bcc0"), roof=flat(1.0, coping=rgb("b8bcc0")),
        win={"step": 1.8, "w": 1.5, "head": 2.5},
        parts=P.parts(doors=[2.4, -2.4]),
        deco=[*[band("main", P.fh * L + 0.15 - 0.2, rgb("b8bcc0")) for L in (1, 2, 3)],
              awning("main", "front", P.walk - 1.8, P.walk + 1.8, 3.0, 1.8, rgb("2a2e33"), valance=False),
              ac_units([(-5.0, -3.0, 0), (-2.0, -3.0, 0), (1.0, -3.0, 0)]), steps(P.walk, P.z1, 2.0)],
        loot=10,
    )


@design("ls-shops-red", LS)
def _ls_shops_red():
    P = Plan(12, 10, 3, side="right")
    return house(
        town=LS, title="Shops with flats (red brick)", P=P,
        use="La Shopping: a three-storey red brick block, a shop on the ground floor under a striped awning "
            "and its painted sign, two floors of flats, a roof deck",
        wall=("brick", rgb("e8d6cc")), trim=WHITE, roof=flat(1.0, coping=WHITE),
        win={"step": 2.2, "w": 1.1, "muntins": True},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[cornice("main", WHITE, h=0.4, depth=0.3),
              sign("main", "front", -5.2, 0.6, 2.9, 0.6, rgb("1f4a7a"), letters=WHITE),
              awning("main", "front", -5.4, 0.8, 2.6, 1.6, rgb("b03a3a")),
              ac_units([(-3.0, -2.8, 0)])],
        loot=9,
    )


@design("ls-shops-teal", LS)
def _ls_shops_teal():
    P = Plan(13, 10, 3, side="left")
    teal = rgb("2f7f7a")
    return house(
        town=LS, title="Shops with flats (teal)", P=P,
        use="La Shopping: a three-storey block in teal render with white trim, a café-bakery under a cream "
            "awning on the ground floor, flats above, planters on its roof deck",
        wall=("stucco", teal), trim=WHITE, roof=flat(1.0, coping=WHITE),
        win={"step": 2.3, "w": 1.1},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[band("main", P.fh + 0.15 - 0.2, WHITE),
              sign("main", "front", 0.4, 6.0, 2.9, 0.55, CREAM, letters=teal),
              awning("main", "front", 0.2, 6.2, 2.6, 1.8, CREAM),
              planters([(1.0, 0.4, 6.0, 1.6), (1.0, -4.6, 6.0, -3.4)])],
        loot=9,
    )


@design("ls-townhouses", LS)
def _ls_townhouses():
    P = Plan(15, 9, 3, side="right")
    return house(
        town=LS, title="La Shopping townhouses", P=P,
        use="La Shopping: a row of three-storey townhouses in grey brick, each front its own colour of door "
            "under a stone porch roof, a shared roof deck",
        wall=("brickpale", rgb("c8c4bc")), trim=NAVY, roof=flat(0.9, coping=rgb("8a8680")),
        vols_extra=[porch(P, "front", P.x0 + 0.8, P.x1 - 0.8, 1.4, roof=flat(), deck=rgb("a8a49c"),
                          post=("stone", rgb("e0dcd2")), postSize=0.3)],
        win={"step": 2.4, "w": 1.1, "muntins": True},
        parts=P.parts(doors=[1.8, -1.8]),
        deco=[band("main", P.fh + 0.15 - 0.2, rgb("e0dcd2")), band("main", 2 * P.fh + 0.15 - 0.2, rgb("e0dcd2"))],
        loot=8,
    )


@design("ls-corner-cafe", LS)
def _ls_cafe():
    P = Plan(11, 10, 2, side="left")
    return house(
        town=LS, title="La Shopping corner café", P=P,
        use="La Shopping: a two-storey corner café in cream render, big windows, a green awning round its front, "
            "and a roof terrace under a pergola",
        wall=("plaster", rgb("efe4cc")), trim=rgb("2f5a3a"), roof=flat(1.0, coping=rgb("2f5a3a")),
        win={"step": 2.0, "w": 1.5, "head": 2.5},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[sign("main", "front", 0.2, 5.2, 2.85, 0.5, rgb("2f5a3a"), letters=rgb("efe4cc")),
              awning("main", "front", 0.0, 5.4, 2.6, 2.0, rgb("2f5a3a")),
              pergola(-5.0, -4.6, 0.0, -0.6, tint=rgb("6a4a30")), planters([(1.0, -4.6, 5.0, -3.4)])],
        loot=7,
    )


@design("ls-clinic", LS)
def _ls_clinic():
    P = Plan(14, 11, 3, side="right")
    blue = rgb("2a6fb0")
    return house(
        town=LS, title="La Shopping clinic", P=P,
        use="La Shopping: a three-storey clinic in white render with a blue band at each floor, a glass porch "
            "over its door, a red cross on its sign, and roof plant",
        wall=("plaster", rgb("f4f4f2")), trim=blue, roof=flat(1.0, coping=blue),
        win={"step": 2.0, "w": 1.3, "head": 2.4},
        parts=P.parts(doors=[2.2, -2.2]),
        deco=[band("main", P.fh + 0.15 - 0.2, blue), band("main", 2 * P.fh + 0.15 - 0.2, blue),
              sign("main", "front", -6.2, -1.2, 3.0, 0.6, WHITE, letters=rgb("c0392b")),
              awning("main", "front", P.walk - 1.6, P.walk + 1.6, 2.9, 1.6, blue, valance=False),
              ac_units([(-4.0, -3.4, 0), (-1.0, -3.4, 0)]), steps(P.walk, P.z1, 1.8)],
        loot=9,
    )
