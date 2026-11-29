"""
The five towns' new buildings (owner, 2026-11-29: "build around 50 new houses to the
nighberhoods they have alot of open/deadspace … do not build similar buildings that we have.
new design, new looks. can be apartments/houses multible floors and rooftops"; "diffrent
color/interiors"): six designs a town, none like the forty-eight of 2026-11-27 or the island's
other buildings, placed on the towns' empty lots (layout.ts gridTown's infill).

  Northstar Town  an Art Deco hotel, a Federal double house, a shingle-style cottage, a firehouse
                  turned lofts, glass-fronted townhouses, a columned bank with flats over it.
  Millhaven       a concrete union hall, a brewery with its stack, a bakery row, steel-clad
                  lofts, a boarding house with its fire escape, a stone pump house.
  Crossroads      a Spanish revival villa, a Territorial block, a roadside diner with flats, a
                  courtyard of flats, a stone ranch house, a casita with its mirador.
  Riverwood       an A-frame, a black barn house, a river inn, a fisherman's cedar house, the
                  sawyer's flats, a glass cabin.
  Northfield      a split-level, garage duplexes, a white modern box, gallery flats, a colonial
                  revival with its portico, a corner café.

The same kit and rules as designs.py: a stair to every storey, a roof top or a deck to stand on,
the walls' collision in bands, every house through the gap audit and the walks.
"""
from designs import (CHARCOAL, CREAM, GREEN_DARK, NAVY, OXBLOOD, Plan, RUST, STEEL, WHITE, WOOD_DARK, WT, ac_units,
                     awning, balcony, band, chimney, cornice, design, dormers, fire_escape, flat, gable, hip, house,
                     lamp, pergola, planters, porch, rail_line, rgb, sign, solar, steps, vigas, vol, wainscot, wing)

NS = "northstar-town"
MH = "millhaven"
CR = "crossroads"
RW = "riverwood"
NF = "northfield"


# ================================================================================== NORTHSTAR
@design("ns-deco-hotel", NS)
def _ns_deco():
    P = Plan(14, 12, 5, side="right")
    jade = rgb("2f5d50")
    return house(
        town=NS, title="Art Deco hotel", P=P,
        use="Northstar Town: the five-storey Hotel Northstar, pale mint render with jade bands at every floor, "
            "a sign and a canopy over the lobby, a roof terrace with planters and a pergola",
        wall=("plaster", rgb("d6e6dc")), trim=jade, roof=flat(1.2, coping=jade),
        win={"step": 2.0, "w": 1.0, "head": 2.4},
        parts=P.parts(doors=[2.4, -2.6]),
        deco=[*[band("main", P.fh * L + 0.15 - 0.2, jade) for L in (1, 2, 3, 4)], cornice("main", jade, h=0.5),
              sign("main", "front", -5.5, -1.0, 3.3, 0.8, jade, letters=rgb("e8d8a0")),
              awning("main", "front", P.walk - 1.8, P.walk + 1.8, 3.0, 1.8, jade),
              planters([(-6.4, 3.4, -2.6, 5.4)]), pergola(-6.2, -5.2, -2.2, -1.4, tint=jade),
              ac_units([(1.6, -4.4, 0)]), steps(P.walk, P.z1, 1.8), lamp(P.walk + 1.6, 2.4, P.z1 + 0.05)],
        loot=12,
    )


@design("ns-federal-house", NS)
def _ns_federal():
    P = Plan(12, 10, 3, side="left", roof=False)
    brick = rgb("b05a46")
    return house(
        town=NS, title="Federal double house", P=P,
        use="Northstar Town: a three-storey Federal double house in soft red brick, white trim and a slate hip "
            "roof with dormers, a chimney at each end, the back wing's roof a railed deck off the first floor",
        wall=("brick", brick), trim=WHITE, roof=hip(0.42, m="slate", tint=rgb("4a4f57"), over=0.4),
        vols_extra=[wing(P, "back", 7.0, 4.0, 1, flat(edge="rail", railTint=BLACK_RAIL), name="wing")],
        links=[dict(a="main", b="wing", floor=0, at=1.6)],
        doors=[dict(vol="main", side="back", at=-1.6, floor=1, route=False)],
        back_door=False,
        win={"step": 2.2, "w": 1.0, "head": 2.3, "muntins": True, "shutters": rgb("2a2f2c")},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[dormers("main", "front", [-2.2, 2.2], tint=WHITE, roof_tint=rgb("4a4f57"), m="slate"),
              chimney(-6.2, 0.0, w=0.9, d=1.6, top=12.2), chimney(6.2, 0.0, w=0.9, d=1.6, top=12.2),
              band("main", P.fh + 0.15 - 0.25, WHITE), steps(P.walk, P.z1, 1.6)],
        loot=8,
    )


BLACK_RAIL = rgb("26282a")


@design("ns-shingle-cottage", NS)
def _ns_shingle():
    P = Plan(11, 9, 2, side="right", roof=False)
    grey = rgb("8d97a0")
    return house(
        town=NS, title="Shingle-style cottage", P=P,
        use="Northstar Town: a weathered grey shingle-style cottage, a steep slate gable, a deep porch whose "
            "flat roof is a deck off the bedroom, and a stone chimney",
        wall=("wood", grey), trim=rgb("f4f1e8"), roof=gable(0.82, m="slate", tint=rgb("3b4148"), over=0.5),
        vols_extra=[porch(P, "front", P.x0 + 0.4, P.x1 - 0.4, 2.4, roof=flat(edge="rail", railTint=rgb("f4f1e8")),
                          deck=rgb("7a6a5a"), post=("paint", rgb("f4f1e8")), postSize=0.22)],
        doors=[dict(vol="main", side="front", at=-2.0, floor=1, route=False)],
        win={"step": 2.2, "w": 1.0, "muntins": True},
        parts=P.parts(doors=[2.0, -2.0]),
        rail=rgb("f4f1e8"),
        deco=[chimney(-5.4, -1.8, w=1.1, d=1.0, top=9.8, m="rubble", tint=rgb("b0aaa0"))],
        loot=7,
    )


@design("ns-firehouse-lofts", NS)
def _ns_firehouse():
    P = Plan(13, 11, 3, side="left")
    r0, r1 = P.rooms()
    red = rgb("8e2f24")
    return house(
        town=NS, title="Firehouse lofts", P=P,
        use="Northstar Town: an old brick firehouse turned lofts, its two engine doors on the street glazed, "
            "white trim and a painted sign, a hose tower's brick stack, a roof deck with solar panels",
        wall=("brick", rgb("c4705c")), trim=WHITE, roof=flat(1.0, coping=WHITE),
        holes=[dict(vol="main", side="front", floor=0, a=r0 + 0.4, b=(r0 + r1) / 2 - 0.3, y0=0.15, y1=2.9),
               dict(vol="main", side="front", floor=0, a=(r0 + r1) / 2 + 0.3, b=r1 - 0.4, y0=0.15, y1=2.9)],
        win={"step": 2.4, "w": 1.2, "head": 2.4, "floors": {"front": [1, 2], "all": [0, 1, 2]}},
        parts=P.parts(doors=[2.4, -2.6]),
        deco=[sign("main", "front", r0 + 0.6, r1 - 0.6, 3.05, 0.6, red, letters=WHITE),
              band("main", P.fh * 2 + 0.15 - 0.2, WHITE), cornice("main", WHITE, h=0.35),
              chimney(5.4, -4.2, w=1.6, d=1.6, top=14.5, m="brick", tint=rgb("b8624e")),
              solar(-5.8, -4.6, -1.8, -1.0), steps(P.walk, P.z1, 1.6)],
        loot=9,
    )


@design("ns-glass-townhouses", NS)
def _ns_glass():
    U = [Plan(6.6, 10, 3, side=("left" if i % 2 == 0 else "right"), name=f"u{i}", x=(i - 0.5) * 6.6) for i in range(2)]
    tints = [rgb("eeeae2"), rgb("d9dcd6")]
    vols = [vol(U[1].name, U[1].rect, 3, flat(edge="rail", railTint=BLACK_RAIL), wall=("plaster", tints[1]))]
    return house(
        town=NS, title="Glass-fronted townhouses", P=U[0],
        use="Northstar Town: two new townhouses, white render and black-framed glass from floor to ceiling, a "
            "balcony off each top floor, roof decks behind glass-and-steel rails",
        wall=("plaster", tints[0]), trim=BLACK_RAIL, roof=flat(edge="rail", railTint=BLACK_RAIL),
        vols_extra=vols,
        doors=[dict(vol=U[1].name, side="front", at=round(U[1].walk, 2)),
               dict(vol=U[1].name, side="back", at=round(U[1].walk, 2), route=False),
               *[dict(vol=u.name, side="front", at=round(u.x0 + 1.6 if i == 0 else u.x1 - 1.6, 2), floor=2, route=False)
                 for i, u in enumerate(U)]],
        stairs_extra=[U[1].stair()],
        parts=[],
        win={"step": 1.9, "w": 1.5, "sill": 0.3, "head": 2.5},
        deco=[*[balcony(u.name, "front", 2, u.x0 + 0.5 if i == 0 else u.x1 - 2.7, u.x0 + 2.7 if i == 0 else u.x1 - 0.5,
                        1.1, rgb("8a8c8e"), rail=BLACK_RAIL) for i, u in enumerate(U)],
              planters([(U[0].x0 + 0.6, U[0].z1 - 1.2, U[0].x0 + 2.6, U[0].z1 - 0.5)], vname=U[0].name)],
        loot=8,
    )


@design("ns-bank-flats", NS)
def _ns_bank():
    P = Plan(12, 12, 3, side="right")
    stone = rgb("cfc4ae")
    return house(
        town=NS, title="Savings bank with flats", P=P,
        use="Northstar Town: the old savings bank in pale sandstone, a columned porch across its front, a heavy "
            "cornice, two floors of flats over the banking hall and a roof deck",
        wall=("stone", stone), trim=rgb("efe8da"), roof=flat(1.1, coping=rgb("efe8da")),
        vols_extra=[porch(P, "front", P.x0 + 0.6, P.x1 - 0.6, 2.2, roof=flat(), deck=rgb("b8ae98"),
                          post=("stone", rgb("e8e0cc")), postSize=0.5)],
        win={"step": 2.3, "w": 1.05, "head": 2.4, "muntins": True},
        parts=P.parts(doors=[2.4, -2.4]),
        deco=[cornice("main", rgb("efe8da"), h=0.55, depth=0.4), band("main", P.fh + 0.15 - 0.25, rgb("efe8da")),
              sign("main", "front", -4.4, 0.4, 3.0, 0.45, rgb("2c3a4a"), letters=rgb("d8c080")),
              ac_units([(-3.0, -3.6, 0), (-1.0, -3.6, 0)])],
        loot=10,
    )


# ================================================================================== MILLHAVEN
@design("mh-union-hall", MH)
def _mh_union():
    P = Plan(15, 12, 4, side="left")
    return house(
        town=MH, title="Union hall", P=P,
        use="Millhaven: the mill workers' union hall, four storeys of board-marked concrete with deep floor bands, "
            "a red banner sign, offices and flats over the meeting hall, solar panels on the roof",
        wall=("concrete", rgb("a9a8a2")), trim=rgb("7a2a22"), roof=flat(1.0, coping=rgb("8c8b86")),
        win={"step": 2.6, "w": 1.6, "head": 2.3},
        parts=P.parts(doors=[2.4, -2.6]),
        deco=[*[band("main", P.fh * L + 0.15 - 0.3, rgb("8c8b86"), h=0.3, depth=0.12) for L in (1, 2, 3)],
              sign("main", "front", -2.4, 3.6, 3.0, 0.9, rgb("7a2a22"), letters=rgb("ece4d4")),
              solar(-6.4, -4.8, 0.6, -1.4), ac_units([(3.6, 4.0, 0)]), steps(P.walk, P.z1, 1.8)],
        loot=11,
    )


@design("mh-brewery", MH)
def _mh_brewery():
    P = Plan(14, 11, 3, side="right", roof=False)
    return house(
        town=MH, title="Brewery", P=P,
        use="Millhaven: a brick brewery under a tin shed roof, its tall round-shouldered stack, the brewhouse wing's "
            "roof a railed deck, a painted sign over the loading door",
        wall=("brick", rgb("9a4a36")), trim=rgb("d8c8a0"),
        roof=dict(type="shed", high="back", rise=2.0, m="metal", tint=rgb("6a6e70"), over=0.4),
        vols_extra=[wing(P, "left", 8.0, 4.4, 1, flat(edge="rail", railTint=rgb("2b2b2d")), name="brewhouse",
                         wall=("brick", rgb("8a4232")))],
        links=[dict(a="main", b="brewhouse", floor=0, at=-1.0)],
        doors=[dict(vol="main", side="left", at=1.4, floor=1, route=False)],
        holes=[dict(vol="main", side="front", floor=0, a=-5.8, b=-2.6, y0=0.15, y1=2.8, glass=False)],
        win={"step": 2.5, "w": 1.3, "head": 2.3},
        parts=P.parts(doors=[2.2, -2.4]),
        deco=[sign("main", "front", -6.0, -2.4, 3.0, 0.7, rgb("2e3a2e"), letters=rgb("e8d8a8")),
              chimney(-9.2, -3.2, w=1.4, d=1.4, top=16.0, m="brick", tint=rgb("7a3a2a")),
              band("main", P.fh + 0.15 - 0.2, rgb("d8c8a0"))],
        loot=9,
    )


@design("mh-bakery-row", MH)
def _mh_bakery():
    U = [Plan(7.0, 10, 3, side=("left" if i % 2 == 0 else "right"), name=f"u{i}", x=(i - 0.5) * 7.0) for i in range(2)]
    tints = [rgb("c98a54"), rgb("7a8c9a")]
    vols = [vol(U[1].name, U[1].rect, 3, flat(1.0, coping=rgb("e8dcc0")), wall=("brick", tints[1]))]
    r = [u.rooms() for u in U]
    return house(
        town=MH, title="Bakery row", P=U[0],
        use="Millhaven: two painted-brick shops in a row, a bakery and a hardware store, their glass fronts under "
            "striped awnings, flats above, roof terraces behind parapets",
        wall=("brick", tints[0]), trim=rgb("e8dcc0"), roof=flat(1.0, coping=rgb("e8dcc0")),
        vols_extra=vols,
        doors=[dict(vol=U[1].name, side="front", at=round(U[1].walk, 2)),
               dict(vol=U[1].name, side="back", at=round(U[1].walk, 2), route=False)],
        holes=[dict(vol=u.name, side="front", floor=0, a=r[i][0] + 0.3, b=r[i][1] - 0.3, y0=0.4, y1=2.6) for i, u in enumerate(U)],
        stairs_extra=[U[1].stair()],
        parts=[],
        win={"step": 2.1, "w": 1.0, "floors": {"all": [1, 2]}, "muntins": True},
        deco=[awning(U[0].name, "front", r[0][0], r[0][1], 3.0, 1.4, rgb("8a3a2e")),
              awning(U[1].name, "front", r[1][0], r[1][1], 3.0, 1.4, rgb("2e4a6a")),
              *[sign(u.name, "front", r[i][0] + 0.2, r[i][1] - 0.2, 3.1, 0.5, rgb("e8dcc0"), letters=rgb("3a2a22"))
                for i, u in enumerate(U)],
              *[cornice(u.name, rgb("e8dcc0"), h=0.35) for u in U]],
        loot=9,
    )


@design("mh-steel-lofts", MH)
def _mh_steel():
    P = Plan(13, 11, 4, side="right")
    return house(
        town=MH, title="Steel-clad lofts", P=P,
        use="Millhaven: a four-storey warehouse re-clad in corrugated steel, rust-red trim round wide factory "
            "windows, a roof deck behind a steel rail with a pergola",
        wall=("metal", rgb("8e959a")), trim=RUST, roof=flat(edge="rail", railTint=rgb("2b2b2d")),
        win={"step": 2.8, "w": 1.9, "head": 2.4},
        parts=P.parts(doors=[2.4, -2.4]),
        deco=[*[band("main", P.fh * L + 0.15 - 0.15, RUST, h=0.15) for L in (1, 2, 3)],
              pergola(-6.0, -4.8, -2.0, -1.0, tint=RUST), ac_units([(1.0, 4.2, 0), (-1.2, 4.2, 0)]),
              steps(P.walk, P.z1, 1.6)],
        loot=10,
    )


@design("mh-boarding-house", MH)
def _mh_boarding():
    P = Plan(11, 11, 4, side="left")
    green = rgb("7d9a82")
    return house(
        town=MH, title="Boarding house", P=P,
        use="Millhaven: a tall clapboard boarding house painted faded green, its fire escape down the side, white "
            "trim, a bracketed cornice and a roof deck",
        wall=("siding", green), trim=WHITE, roof=flat(1.0, coping=WHITE),
        doors=[dict(vol="main", side="right", at=-2.0, floor=L, route=False) for L in (1, 2, 3)],
        win={"step": 2.1, "w": 0.95, "muntins": True},
        parts=P.parts(doors=[2.2, -2.2]),
        deco=[fire_escape("main", "right", -3.4, -0.6, (1, 2, 3)), cornice("main", WHITE, h=0.4),
              steps(P.walk, P.z1, 1.6), lamp(P.walk - 1.2, 2.2, P.z1 + 0.05)],
        loot=9,
    )


@design("mh-pumphouse-flats", MH)
def _mh_pump():
    P = Plan(12, 10, 3, side="right", roof=False)
    return house(
        town=MH, title="Pump house flats", P=P,
        use="Millhaven: the old waterworks pump house, a rough stone ground floor and dark brick over it under a "
            "steel hip roof, the engine room's low wing with a railed roof deck",
        wall=("brick", rgb("5e3a32")), trim=rgb("c8b89a"), roof=hip(0.48, m="metal", tint=rgb("4f5a5e"), over=0.4),
        vols_extra=[wing(P, "right", 7.0, 4.0, 1, flat(edge="rail", railTint=rgb("2b2b2d")), name="engine",
                         wall=("rubble", rgb("a49a8c")))],
        links=[dict(a="main", b="engine", floor=0, at=-1.2)],
        # The deck's door clear of the stair along this wall (z −0.7 … 4.1: its flight to the
        # second floor ran over the doorway at 1.6), opposite the hall's doorway.
        doors=[dict(vol="main", side="right", at=-2.3, floor=1, route=False)],
        win={"step": 2.3, "w": 1.1, "head": 2.4, "muntins": True},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[wainscot("main", 3.15, "rubble", rgb("a49a8c")), chimney(-5.4, -3.4, w=1.0, d=1.0, top=13.6)],
        loot=8,
    )


# ================================================================================== CROSSROADS
@design("cr-spanish-revival", CR)
def _cr_spanish():
    P = Plan(12, 10, 2, side="left", roof=False)
    return house(
        town=CR, title="Spanish revival villa", P=P,
        use="Crossroads: a white Spanish revival villa under red clay tiles, a wrought-iron balcony over the door, "
            "dark wood shutters, and a flat-roofed side wing whose roof is a terrace",
        wall=("stucco", rgb("f2ece2")), trim=rgb("5a3a28"),
        roof=hip(0.42, m="rooftile", tint=rgb("c8643e"), over=0.5),
        vols_extra=[wing(P, "right", 7.0, 4.6, 1, flat(edge="rail", railTint=rgb("2a2422")), name="terrace",
                         wall=("stucco", rgb("eee6d8")))],
        links=[dict(a="main", b="terrace", floor=0, at=-1.0)],
        doors=[dict(vol="main", side="right", at=1.6, floor=1, route=False),
               dict(vol="main", side="front", at=-2.0, floor=1, route=False)],
        win={"step": 2.3, "w": 1.0, "muntins": True, "shutters": rgb("5a3a28")},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[balcony("main", "front", 1, -3.4, -0.6, 1.0, rgb("d8cfc0"), rail=rgb("2a2422")),
              chimney(-5.2, -3.2, w=0.8, d=0.8, top=9.6), steps(P.walk, P.z1, 1.6)],
        loot=8,
    )


@design("cr-territorial", CR)
def _cr_territorial():
    P = Plan(13, 11, 2, side="right")
    return house(
        town=CR, title="Territorial house", P=P,
        use="Crossroads: a two-storey Territorial adobe, its flat roof's parapet capped with fired brick, white "
            "window heads, a long portal on square white posts, and a roof deck",
        wall=("stucco", rgb("c49a74")), trim=WHITE, roof=flat(1.0, coping=rgb("9a4a32")),
        vols_extra=[porch(P, "front", P.x0, P.x1, 2.6, roof=flat(edge="rail", railTint=WHITE), deck=rgb("8a6a4a"),
                          post=("paint", WHITE), postSize=0.26)],
        doors=[dict(vol="main", side="front", at=-3.0, floor=1, route=False)],
        win={"step": 2.4, "w": 1.0, "head": 2.3},
        parts=P.parts(doors=[2.2, -2.2]),
        rail=WHITE,
        deco=[band("main", 2 * P.fh + 0.15 - 0.15, rgb("9a4a32"), h=0.15), vigas("main", "back", 5.6, 8)],
        loot=8,
    )


@design("cr-diner-flats", CR)
def _cr_diner():
    P = Plan(14, 10, 2, side="left")
    r0, r1 = P.rooms()
    teal = rgb("3aa6a0")
    return house(
        town=CR, title="Roadside diner with flats", P=P,
        use="Crossroads: a roadside diner in turquoise and cream, a band of glass along the street, a tall sign on "
            "the roof's edge, two flats upstairs and a roof deck",
        wall=("plaster", rgb("efe6cf")), trim=teal, roof=flat(1.0, coping=teal),
        holes=[dict(vol="main", side="front", floor=0, a=r0 + 0.4, b=r1 - 0.4, y0=0.9, y1=2.5)],
        win={"step": 2.2, "w": 1.1},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[band("main", 0.9, teal, h=0.35, depth=0.08), band("main", P.fh + 0.15 - 0.3, teal, h=0.3),
              sign("main", "front", r0 + 0.6, r1 - 0.6, 6.6, 1.2, rgb("d8443a"), letters=rgb("f8f0d8")),
              awning("main", "front", r0, r1, 3.0, 1.2, teal, valance=False), ac_units([(3.0, -2.6, 0)])],
        loot=8,
    )


@design("cr-courtyard-flats", CR)
def _cr_court():
    P = Plan(10, 9, 2, side="right")
    ochre = rgb("d8a860")
    left = vol("west", (P.x0 - 5.0, P.z0, P.x0, P.z1 + 4.0), 2, flat(1.0, coping=rgb("8a5a36")), wall=("stucco", ochre))
    right = vol("east", (P.x1, P.z0, P.x1 + 5.0, P.z1 + 4.0), 2, flat(1.0, coping=rgb("8a5a36")), wall=("stucco", ochre))
    return house(
        town=CR, title="Courtyard flats", P=P,
        use="Crossroads: ochre stucco flats round a front courtyard, two arms reaching to the street, brick-capped "
            "parapets, a roof deck over the middle block",
        wall=("stucco", rgb("e0b470")), trim=rgb("8a5a36"), roof=flat(1.0, coping=rgb("8a5a36")),
        vols_extra=[left, right],
        links=[dict(a="main", b="west", floor=0, at=-1.6), dict(a="main", b="east", floor=0, at=-1.6),
               dict(a="main", b="west", floor=1, at=-1.6), dict(a="main", b="east", floor=1, at=-1.6)],
        doors=[dict(vol="west", side="right", at=round(P.z1 + 2.0, 2), route=False),
               dict(vol="east", side="left", at=round(P.z1 + 2.0, 2), route=False)],
        win={"step": 2.3, "w": 1.0},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[planters([(P.x0 + 0.6, P.z1 - 1.9, P.x0 + 2.4, P.z1 - 1.1)], vname="main"),
              steps(P.walk, P.z1, 1.6)],
        loot=10,
    )


@design("cr-stone-ranch", CR)
def _cr_ranch():
    P = Plan(14, 9, 2, side="left", roof=False)
    return house(
        town=CR, title="Stone ranch house", P=P,
        use="Crossroads: a long two-storey ranch house, fieldstone below and red board above, a low steel hip roof, "
            "a porch the length of the front whose roof is a deck off the bedrooms",
        wall=("wood", rgb("8a3e2e")), trim=rgb("e8dcc0"), roof=hip(0.36, m="metal", tint=rgb("5a5e60"), over=0.5),
        vols_extra=[porch(P, "front", P.x0, P.x1, 2.4, roof=flat(edge="rail", railTint=rgb("3a2a22")), deck=rgb("6a4a34"),
                          post=("wood", rgb("6a4a34")), postSize=0.24)],
        doors=[dict(vol="main", side="front", at=3.0, floor=1, route=False)],
        win={"step": 2.4, "w": 1.1, "muntins": True},
        parts=P.parts(doors=[2.0, -2.0]),
        rail=rgb("3a2a22"),
        deco=[wainscot("main", 3.15, "rubble", rgb("b4a48e")), chimney(6.6, -2.4, w=1.0, d=1.0, top=9.2, m="rubble",
                                                                         tint=rgb("b4a48e"))],
        loot=8,
    )


@design("cr-casita-mirador", CR)
def _cr_casita():
    P = Plan(8.6, 9, 3, side="right")
    pink = rgb("e2a99a")
    return house(
        town=CR, title="Casita with mirador", P=P,
        use="Crossroads: a dusty-pink casita, its three-storey mirador tower with a roof deck over the plains, the "
            "low kitchen wing beside it under a deck of its own",
        wall=("stucco", pink), trim=rgb("4a6a6a"), roof=flat(1.0, coping=rgb("c48a7a")),
        vols_extra=[wing(P, "left", 7.0, 5.0, 1, flat(edge="rail", railTint=rgb("4a6a6a")), name="kitchen",
                         wall=("stucco", rgb("eab8a8")))],
        links=[dict(a="main", b="kitchen", floor=0, at=-1.2)],
        doors=[dict(vol="main", side="left", at=1.6, floor=1, route=False)],
        win={"step": 2.1, "w": 0.95, "shutters": rgb("4a6a6a")},
        parts=P.parts(doors=[2.0, -1.8]),
        deco=[vigas("main", "front", 8.9, 4), planters([(P.x0 + 0.5, P.z0 + 0.5, P.x0 + 2.0, P.z0 + 1.1)])],
        loot=7,
    )


# ================================================================================== RIVERWOOD
@design("rw-a-frame", RW)
def _rw_aframe():
    P = Plan(9, 10, 2, side="right", roof=False)
    return house(
        town=RW, title="A-frame cabin", P=P,
        use="Riverwood: an A-frame cabin, its steep green steel roof falling almost to the ground, a glazed "
            "gable end, and a deck on posts across the front whose roof is a deck off the loft",
        wall=("wood", rgb("b88452")), trim=rgb("2f3a30"),
        roof=gable(1.15, m="metal", tint=rgb("3e5a46"), over=0.4, along="z"),
        vols_extra=[porch(P, "front", P.x0, P.x1, 2.4, roof=flat(edge="rail", railTint=rgb("2f3a30")), deck=rgb("6a4c36"),
                          post=("wood", rgb("6a4c36")), postSize=0.24)],
        doors=[dict(vol="main", side="front", at=-1.8, floor=1, route=False)],
        win={"step": 2.0, "w": 1.2, "head": 2.4},
        parts=P.parts(doors=[2.0, -2.0]),
        rail=rgb("2f3a30"),
        deco=[chimney(-3.0, -3.4, w=0.6, d=0.6, top=12.0, m="metal", tint=rgb("2a2a2a"))],
        loot=6,
    )


@design("rw-black-barnhouse", RW)
def _rw_barnhouse():
    P = Plan(13, 9, 2, side="left", roof=False)
    return house(
        town=RW, title="Black barn house", P=P,
        use="Riverwood: a Scandinavian barn house in black-stained battens under a tight black steel gable, big "
            "glass on the river side, and a cedar side wing with a railed roof deck",
        wall=("batten", rgb("2c2a28")), trim=rgb("c8a070"),
        roof=gable(0.75, m="metal", tint=rgb("1e1f20"), over=0.15),
        vols_extra=[wing(P, "right", 6.0, 4.0, 1, flat(edge="rail", railTint=rgb("1e1f20")), name="cedar",
                         wall=("batten", rgb("a8784a")))],
        links=[dict(a="main", b="cedar", floor=0, at=-0.8)],
        doors=[dict(vol="main", side="right", at=1.4, floor=1, route=False)],
        win={"step": 2.6, "w": 1.6, "sill": 0.4, "head": 2.5},
        parts=P.parts(doors=[2.0, -2.0]),
        loot=7,
    )


@design("rw-river-inn", RW)
def _rw_inn():
    P = Plan(14, 10, 3, side="right", roof=False)
    return house(
        town=RW, title="River inn", P=P,
        use="Riverwood: a three-storey white clapboard inn with green trim, two tiers of porches across the front, "
            "a shingle gable with dormers, a hanging sign, the top porch roof a deck",
        wall=("siding", rgb("f0ece2")), trim=rgb("2f5a3a"), roof=gable(0.7, tint=rgb("3e3a36"), over=0.5),
        vols_extra=[porch(P, "front", P.x0, P.x1, 2.4, floors=2, roof=flat(edge="rail", railTint=rgb("2f5a3a")),
                          deck=rgb("7a6a5a"), post=("paint", WHITE), postSize=0.2)],
        doors=[*[dict(vol="main", side="front", at=x, floor=L, route=False) for L, x in ((1, -3.4), (2, 1.0))]],
        win={"step": 2.2, "w": 1.0, "muntins": True, "shutters": rgb("2f5a3a")},
        parts=P.parts(doors=[2.0, -2.0]),
        rail=rgb("2f5a3a"),
        deco=[dormers("main", "back", [-3.0, 2.0], tint=rgb("f0ece2"), roof_tint=rgb("3e3a36")),
              sign("main", "left", -2.0, 2.0, 3.4, 0.6, rgb("2f5a3a"), letters=rgb("f0e0b0")),
              chimney(6.4, -2.0, w=0.9, d=0.9, top=13.0, m="brick", tint=rgb("9a5a46"))],
        loot=11,
    )


@design("rw-fisher-house", RW)
def _rw_fisher():
    P = Plan(10, 9, 2, side="left", roof=False)
    return house(
        town=RW, title="Fisherman's cedar house", P=P,
        use="Riverwood: a fisherman's house in silvered cedar under a long saltbox slope, a red door, net floats "
            "on the wall, and a back deck on posts whose roof is a lookout",
        wall=("wood", rgb("9a9488")), trim=rgb("a83a2a"),
        roof=dict(type="shed", high="front", rise=2.4, m="shingle", tint=rgb("3a3634"), over=0.4),
        vols_extra=[porch(P, "back", P.x0 + 0.5, P.x1 - 0.5, 2.6, roof=flat(edge="rail", railTint=rgb("3a3634")),
                          deck=rgb("6a5a4a"), post=("wood", rgb("6a5a4a")), postSize=0.22, name="backdeck")],
        doors=[dict(vol="main", side="back", at=1.6, floor=1, route=False)],
        back_door=True,
        win={"step": 2.1, "w": 0.95, "muntins": True},
        parts=P.parts(doors=[2.0, -1.8]),
        rail=rgb("3a3634"),
        loot=6,
    )


@design("rw-sawyer-flats", RW)
def _rw_sawyer():
    P = Plan(13, 11, 3, side="right")
    return house(
        town=RW, title="Sawyer's flats", P=P,
        use="Riverwood: three storeys of flats over a fieldstone base, rough-sawn log siding above, timber balconies "
            "off every upper floor, and a roof deck with a pergola over the river",
        wall=("wood", rgb("a6704a")), trim=rgb("e8dcc0"), roof=flat(edge="rail", railTint=rgb("4a3424")),
        doors=[dict(vol="main", side="back", at=-3.0, floor=L, route=False) for L in (1, 2)],
        win={"step": 2.3, "w": 1.1, "muntins": True},
        parts=P.parts(doors=[2.2, -2.4]),
        deco=[wainscot("main", 3.15, "rubble", rgb("b0a696")),
              *[balcony("main", "back", L, -4.4, -1.6, 1.2, rgb("6a4c36"), rail=rgb("4a3424")) for L in (1, 2)],
              pergola(-6.0, 1.0, -2.0, 4.6, tint=rgb("6a4c36")), steps(P.walk, P.z1, 1.6)],
        loot=10,
    )


@design("rw-glass-cabin", RW)
def _rw_glass():
    P = Plan(11, 9, 2, side="left", roof=False)
    return house(
        town=RW, title="Glass cabin", P=P,
        use="Riverwood: a modern cabin of board-marked concrete and cedar, glass from floor to ceiling, a single "
            "steep steel slope, and a deck on steel posts along the side whose roof is a terrace",
        wall=("concrete", rgb("9c9a94")), trim=rgb("1e1e1e"),
        roof=dict(type="shed", high="back", rise=2.2, m="metal", tint=rgb("2e3032"), over=0.5),
        vols_extra=[porch(P, "right", P.z0 + 0.5, P.z1 - 0.5, 2.8, roof=flat(edge="rail", railTint=rgb("1e1e1e")),
                          deck=rgb("9a6a44"), post=("paint", rgb("1e1e1e")), postSize=0.16, name="sidedeck")],
        doors=[dict(vol="main", side="right", at=0.8, floor=1, route=False)],
        win={"step": 2.0, "w": 1.6, "sill": 0.2, "head": 2.6},
        parts=P.parts(doors=[2.0, -1.8]),
        rail=rgb("1e1e1e"),
        deco=[wainscot("main", 6.15, "wood", rgb("a8784a"), sides=("left",))],
        loot=6,
    )


# ================================================================================== NORTHFIELD
@design("nf-split-level", NF)
def _nf_split():
    P = Plan(11, 9, 2, side="right", roof=False)
    return house(
        town=NF, title="Split-level house", P=P,
        use="Northfield: a suburban split-level in tan siding and brick, a low hip roof, the garage wing's flat "
            "roof a railed deck off the upper floor",
        wall=("siding", rgb("c8b89a")), trim=WHITE, roof=hip(0.4, tint=rgb("4a4440"), over=0.6),
        vols_extra=[wing(P, "left", 7.0, 4.4, 1, flat(edge="rail", railTint=WHITE), name="garage",
                         wall=("brick", rgb("a8644e")))],
        links=[dict(a="main", b="garage", floor=0, at=-1.4)],
        doors=[dict(vol="main", side="left", at=1.4, floor=1, route=False),
               dict(vol="garage", side="front", at=round(P.x0 - 2.2, 2), w=2.6, h=2.4, route=False)],
        win={"step": 2.4, "w": 1.3, "shutters": rgb("3e4a5a")},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[wainscot("main", 1.2, "brick", rgb("a8644e")), steps(P.walk, P.z1, 1.6)],
        loot=7,
    )


@design("nf-garage-duplex", NF)
def _nf_duplex():
    U = [Plan(7.0, 10, 2, side=("left" if i % 2 == 0 else "right"), name=f"u{i}", x=(i - 0.5) * 7.0) for i in range(2)]
    tints = [rgb("a8b4a0"), rgb("b4a8a0")]
    vols = [vol(U[1].name, U[1].rect, 2, flat(edge="rail", railTint=rgb("3a3a3a")), wall=("siding", tints[1]))]
    return house(
        town=NF, title="Garage duplex", P=U[0],
        use="Northfield: a duplex of two narrow houses in sage and mauve siding, each with its garage door and a "
            "roof deck behind a rail",
        wall=("siding", tints[0]), trim=WHITE, roof=flat(edge="rail", railTint=rgb("3a3a3a")),
        vols_extra=vols,
        doors=[dict(vol=U[1].name, side="front", at=round(U[1].walk, 2)),
               dict(vol=U[1].name, side="back", at=round(U[1].walk, 2), route=False),
               *[dict(vol=u.name, side="front", at=round(u.x1 - 2.0 if i == 0 else u.x0 + 2.0, 2), w=2.4, h=2.3,
                      route=False) for i, u in enumerate(U)]],
        stairs_extra=[U[1].stair()],
        parts=[],
        win={"step": 2.1, "w": 1.1},
        loot=7,
    )


@design("nf-modern-box", NF)
def _nf_box():
    P = Plan(12, 10, 3, side="left")
    return house(
        town=NF, title="White modern house", P=P,
        use="Northfield: a white modern house of stacked boxes, a timber-clad top floor, wide glass, a roof deck "
            "behind a glass rail with planters",
        wall=("plaster", rgb("f4f3ef")), trim=rgb("2a2a2a"), roof=flat(edge="rail", railTint=rgb("2a2a2a")),
        win={"step": 2.6, "w": 1.8, "sill": 0.4, "head": 2.5},
        parts=P.parts(doors=[2.2, -2.2]),
        deco=[wainscot("main", 9.15, "wood", rgb("b88a5a"), sides=("front",)),
              band("main", 2 * P.fh + 0.15 - 0.1, rgb("2a2a2a"), h=0.1),
              planters([(1.2, 3.6, 4.6, 4.4)]), steps(P.walk, P.z1, 1.8)],
        loot=8,
    )


@design("nf-gallery-flats", NF)
def _nf_gallery():
    P = Plan(15, 10, 3, side="right")
    return house(
        town=NF, title="Gallery flats", P=P,
        use="Northfield: a three-storey block of flats in buff brick, its flats opening onto open galleries along "
            "the back, blue doors, and a roof deck",
        wall=("brick", rgb("d8c4a0")), trim=rgb("2e5a8a"), roof=flat(1.0, coping=rgb("c8b490")),
        vols_extra=[porch(P, "back", P.x0, P.x1, 1.8, floors=3, roof=flat(), deck=rgb("9a9890"),
                          post=("paint", rgb("2e5a8a")), postSize=0.18, name="gallery")],
        doors=[dict(vol="main", side="back", at=x, floor=L, route=False) for L in (1, 2) for x in (-4.6, 0.4)],
        win={"step": 2.4, "w": 1.2},
        parts=P.parts(doors=[2.0, -2.0]),
        rail=rgb("2e5a8a"),
        deco=[band("main", P.fh + 0.15 - 0.2, rgb("c8b490")), band("main", 2 * P.fh + 0.15 - 0.2, rgb("c8b490"))],
        loot=10,
    )


@design("nf-colonial-revival", NF)
def _nf_colonial():
    P = Plan(13, 9, 2, side="left", roof=False)
    return house(
        town=NF, title="Colonial revival house", P=P,
        use="Northfield: a brick colonial revival house, a two-storey white portico on tall columns, black "
            "shutters, a slate hip roof, and the sunroom wing's roof a deck",
        wall=("brick", rgb("9a4c3c")), trim=WHITE, roof=hip(0.45, m="slate", tint=rgb("3a3e44"), over=0.4),
        vols_extra=[porch(P, "front", -3.0, 3.0, 2.4, floors=2, roof=flat(), deck=rgb("c8c4bc"),
                          post=("paint", WHITE), postSize=0.34, name="portico"),
                    wing(P, "right", 6.0, 4.0, 1, flat(edge="rail", railTint=WHITE), name="sunroom",
                         wall=("plaster", rgb("f0ece2")))],
        links=[dict(a="main", b="sunroom", floor=0, at=-0.6)],
        doors=[dict(vol="main", side="right", at=1.6, floor=1, route=False)],
        win={"step": 2.2, "w": 1.0, "muntins": True, "shutters": BLACK_RAIL},
        parts=P.parts(doors=[2.0, -2.0]),
        rail=WHITE,
        deco=[chimney(-6.4, 0.0, w=0.9, d=1.4, top=9.8), steps(P.walk, P.z1 + 2.4, 2.2)],
        loot=8,
    )


@design("nf-corner-cafe", NF)
def _nf_cafe():
    P = Plan(11, 10, 2, side="right")
    r0, r1 = P.rooms()
    terra = rgb("c46a4a")
    return house(
        town=NF, title="Corner café", P=P,
        use="Northfield: a terracotta corner café, its glass front and side under green awnings, the owner's flat "
            "upstairs, and a roof terrace with a pergola and planters",
        wall=("plaster", terra), trim=rgb("f2ead8"), roof=flat(1.0, coping=rgb("f2ead8")),
        holes=[dict(vol="main", side="front", floor=0, a=r0 + 0.3, b=r1 - 0.3, y0=0.4, y1=2.6),
               dict(vol="main", side="left", floor=0, a=-3.0, b=1.0, y0=0.4, y1=2.6)],
        win={"step": 2.2, "w": 1.1, "floors": {"all": [1]}},
        parts=P.parts(floors=[1], doors=[2.0, -2.0]) + [dict(vol="main", axis="z", at=P.hall, frm=P.z0 + WT,
                                                              to=P.z1 - WT, doors=[], floors=[0])],
        deco=[awning("main", "front", r0, r1, 3.0, 1.6, rgb("2f5a3a")), awning("main", "left", -3.2, 1.2, 3.0, 1.4, rgb("2f5a3a")),
              sign("main", "front", r0 + 0.4, r1 - 0.4, 3.1, 0.55, rgb("f2ead8"), letters=terra),
              pergola(-5.0, -4.4, -1.6, -0.6, tint=rgb("6a4c36")), planters([(-5.0, 2.6, -1.4, 4.4)])],
        loot=7,
    )


# Unused imports kept for the next designs' convenience.
del CHARCOAL, CREAM, GREEN_DARK, NAVY, OXBLOOD, STEEL, WOOD_DARK, rail_line
