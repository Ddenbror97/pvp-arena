"""
The towns' third round of new buildings (owner, 2026-11-29: "Yes build more buildings, unqiue
designs to what we already have"; "ensure no gaps/wrongly built buildings"): the final audit
found Millhaven's big blocks open grass behind their street fronts (the east half most of all),
Riverwood's centre blocks the same, and Northfield's pad an empty ring past its outer streets.
Eighteen designs, none like the town kit's 86 so far (designs.py, designs_infill.py,
designs_lashopping.py) or the island's other buildings:

  Millhaven   a yellow-brick courtyard tenement, the town hall with its clock tower, the mill
              owner's stone villa, the print works, a chapel turned lofts, timber-clad dock flats.
  Riverwood   a white farmhouse with its wrap-round porch, the ranger station, a stone cottage
              with its sun room, timber rowhouses, the old tannery, the boat builders' shed.
  Northfield  a Cape Cod with its dormers, a Tudor house, a Prairie house, courtyard condos, a
              mid-century house with its carport, the corner pharmacy with flats.

Placed where the audit found the empty ground (layout.ts gridTown's `more`): Millhaven's and
Riverwood's block interiors, a court of them round a green in each big block; Northfield's
outer streets' far side. The same kit and rules as designs.py: a stair to every storey, a roof
top or a deck to stand on, a wing's deck door on the side away from the stair (the pump house
flats' lesson, designs_infill.py), every house through the gap audit and the walks.
"""
from designs import (CREAM, OXBLOOD, Plan, RUST, WHITE, WOOD_DARK, ac_units, awning, balcony, band, bay, chimney,
                     cornice, design, dormers, flat, gable, hip, house, lamp, pergola, planters, porch, rgb, sign, solar,
                     steps, vol, wainscot, water_tank, wing)

MH = "millhaven"
RW = "riverwood"
NF = "northfield"
RAIL = rgb("26282a")


# ================================================================================== MILLHAVEN
@design("mh-court-tenement", MH)
def _mh_court():
    P = Plan(16, 10, 3, side="right")
    yellow = rgb("d8bf86")
    return house(
        town=MH, title="Courtyard tenement", P=P,
        use="Millhaven: a three-storey tenement in yellow brick, two low back wings round a yard, their roofs "
            "railed terraces, brown trim and a cornice, a water tank on the roof",
        wall=("brickpale", yellow), trim=rgb("5a3e2a"), roof=flat(1.0, coping=rgb("5a3e2a")),
        vols_extra=[wing(P, "back", 4.2, 5.0, 1, flat(edge="rail", railTint=RAIL), name="westwing", at=P.x0 + 2.1,
                         wall=("brickpale", rgb("ccb27a")))],
        links=[dict(a="main", b="westwing", floor=0, at=P.x0 + 2.1)],
        doors=[dict(vol="main", side="back", at=round(P.x0 + 2.1, 2), floor=1, route=False)],
        back_door=False,
        win={"step": 2.2, "w": 1.0, "head": 2.3, "muntins": True},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[cornice("main", rgb("5a3e2a"), h=0.4), band("main", P.fh + 0.15 - 0.25, rgb("5a3e2a")),
              water_tank(-5.0, 1.6), ac_units([(1.0, -3.6, 0)]), steps(P.walk, P.z1, 1.6),
              lamp(P.walk + 1.4, 2.2, P.z1 + 0.05)],
        loot=10,
    )


@design("mh-clock-hall", MH)
def _mh_clock():
    P = Plan(15, 11, 2, side="left", fh=3.4)
    stone = rgb("b9ad98")
    return house(
        town=MH, title="Town hall", P=P,
        use="Millhaven: the town hall in dressed stone, tall windows, a slate hip roof behind a balustrade of "
            "flat roof at the front, its square clock tower over the corner",
        wall=("stone", stone), trim=rgb("efe6d4"), roof=flat(1.1, coping=rgb("efe6d4")),
        win={"step": 2.4, "w": 1.1, "head": 2.8, "muntins": True},
        parts=P.parts(doors=[2.2, -2.4]),
        deco=[chimney(5.0, 3.4, w=2.6, d=2.6, top=15.5, m="stone", tint=rgb("a99d88"), cap=rgb("3a4048")),
              cornice("main", rgb("efe6d4"), h=0.5, depth=0.36), band("main", P.fh + 0.15 - 0.25, rgb("efe6d4")),
              steps(P.walk, P.z1, 2.2), lamp(P.walk - 1.5, 2.4, P.z1 + 0.05)],
        loot=10,
    )


@design("mh-owners-villa", MH)
def _mh_villa():
    P = Plan(13, 11, 2, side="right", roof=False)
    return house(
        town=MH, title="Mill owner's villa", P=P,
        use="Millhaven: the mill owner's grey stone villa, a slate hip roof with two chimneys, bay windows either "
            "side of the door, and a conservatory wing whose roof is a railed terrace",
        wall=("stone", rgb("a8a49c")), trim=WHITE, roof=hip(0.5, m="slate", tint=rgb("3e444c"), over=0.45),
        vols_extra=[wing(P, "left", 6.0, 4.2, 1, flat(edge="rail", railTint=WHITE), name="garden",
                         wall=("stone", rgb("9c988f")))],
        links=[dict(a="main", b="garden", floor=0, at=-1.4)],
        doors=[dict(vol="main", side="left", at=-1.4, floor=1, route=False)],
        win={"step": 2.3, "w": 1.0, "head": 2.4, "muntins": True},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[bay("main", "front", -5.6, -3.4, 0.8, (0,), "stone", rgb("a8a49c")),
              bay("main", "front", 1.6, 3.8, 0.8, (0,), "stone", rgb("a8a49c")),
              chimney(-3.0, -4.2, w=1.0, d=0.8, top=10.8, m="stone", tint=rgb("8f8b83")),
              chimney(3.0, -4.2, w=1.0, d=0.8, top=10.8, m="stone", tint=rgb("8f8b83")),
              steps(P.walk, P.z1, 1.8)],
        loot=9,
    )


@design("mh-print-works", MH)
def _mh_print():
    P = Plan(18, 10, 2, side="left", roof=False)
    return house(
        town=MH, title="Print works", P=P,
        use="Millhaven: the Gazette's print works, a long brown-brick hall under a steel gable roof, its press "
            "floor's loading door under an awning, offices upstairs, the ink store's flat roof a railed deck",
        wall=("brick", rgb("7a4a36")), trim=rgb("c9b48a"), roof=gable(0.45, m="metal", tint=rgb("5d6468"), over=0.35),
        vols_extra=[wing(P, "right", 6.0, 4.0, 1, flat(edge="rail", railTint=RAIL), name="inkstore",
                         wall=("brick", rgb("6e4230")))],
        links=[dict(a="main", b="inkstore", floor=0, at=1.2)],
        doors=[dict(vol="main", side="right", at=1.2, floor=1, route=False)],
        holes=[dict(vol="main", side="front", floor=0, a=2.0, b=5.6, y0=0.15, y1=2.8, glass=False)],
        win={"step": 2.6, "w": 1.6, "head": 2.4},
        parts=P.parts(doors=[2.2, -2.4]),
        deco=[awning("main", "front", 1.6, 6.0, 3.0, 1.6, rgb("3a4a3a")),
              sign("main", "front", -7.6, -1.0, 3.2, 0.8, rgb("1e2a3a"), letters=rgb("e8dcc0")),
              band("main", 3.15 - 0.2, rgb("c9b48a"))],
        loot=9,
    )


@design("mh-chapel-lofts", MH)
def _mh_chapel():
    P = Plan(11, 15, 2, side="right", roof=False, fh=3.4)
    return house(
        town=MH, title="Chapel lofts", P=P,
        use="Millhaven: the old Methodist chapel in red sandstone, its steep slate roof and slender bell tower, "
            "turned into lofts; the vestry's flat roof a railed deck",
        wall=("stone", rgb("a8705a")), trim=rgb("e8e0d0"), roof=gable(1.0, m="slate", tint=rgb("40464e"), over=0.4,
                                                                     along="z"),
        vols_extra=[wing(P, "left", 6.0, 3.8, 1, flat(edge="rail", railTint=RAIL), name="vestry",
                         wall=("stone", rgb("9c6852")))],
        links=[dict(a="main", b="vestry", floor=0, at=-2.0)],
        doors=[dict(vol="main", side="left", at=-2.0, floor=1, route=False)],
        win={"step": 2.6, "w": 1.0, "head": 2.9, "muntins": True},
        parts=P.parts(doors=[2.4, -2.8]),
        deco=[chimney(-3.6, 6.2, w=1.6, d=1.6, top=17.5, m="stone", tint=rgb("98624e"), cap=rgb("40464e")),
              steps(P.walk, P.z1, 1.8), lamp(P.walk - 1.3, 2.4, P.z1 + 0.05)],
        loot=8,
    )


@design("mh-dock-flats", MH)
def _mh_dock():
    P = Plan(13, 11, 4, side="left")
    return house(
        town=MH, title="Dock flats", P=P,
        use="Millhaven: new flats by the old loading docks, fair-faced concrete with larch-clad bays, stacked "
            "balconies on the front, a roof deck with solar panels behind a steel rail",
        wall=("castconcrete", rgb("c4c2bc")), trim=rgb("8a5a36"), roof=flat(edge="rail", railTint=RAIL),
        doors=[dict(vol="main", side="front", at=3.0, floor=L, route=False) for L in (1, 2, 3)],
        # (No windows on the right: a blank party wall the flats' wardrobes and beds stand against.)
        win={"step": 2.5, "w": 1.5, "head": 2.4, "sides": ["front", "back", "left"]},
        parts=P.parts(doors=[2.4, -2.4]),
        deco=[*[balcony("main", "front", L, 1.8, 4.6, 1.2, rgb("8a8c8e"), rail=RAIL) for L in (1, 2, 3)],
              *[band("main", P.fh * L + 0.15 - 0.2, rgb("8a5a36"), h=0.2) for L in (1, 2, 3)],
              solar(-5.8, -4.6, -1.2, -1.2), steps(P.walk, P.z1, 1.6)],
        loot=10,
    )


# ================================================================================== RIVERWOOD
@design("rw-porch-farmhouse", RW)
def _rw_farm():
    P = Plan(12, 9, 2, side="left", roof=False)
    return house(
        town=RW, title="Farmhouse with its porch", P=P,
        use="Riverwood: a white clapboard farmhouse under a green steel hip roof, a porch across its front whose "
            "roof is a railed deck, a red kitchen wing",
        wall=("siding", rgb("ecebe4")), trim=rgb("2f4a3a"), roof=hip(0.62, m="metal", tint=rgb("3e5a46"), over=0.45),
        vols_extra=[porch(P, "front", P.x0, P.x1, 2.4, roof=flat(edge="rail", railTint=WHITE), deck=rgb("8a7a6a"),
                          post=("paint", WHITE), postSize=0.2),
                    wing(P, "right", 5.0, 4.0, 1, flat(edge="rail", railTint=WHITE), name="kitchen", at=-1.6,
                         wall=("siding", rgb("9a3a2e")))],
        links=[dict(a="main", b="kitchen", floor=0, at=-1.6)],
        doors=[dict(vol="main", side="front", at=-3.0, floor=1, route=False)],
        win={"step": 2.2, "w": 0.95, "muntins": True},
        parts=P.parts(doors=[1.8, -1.8]),
        rail=WHITE,
        deco=[chimney(4.8, -3.0, w=0.9, d=0.9, top=9.4, m="brick", tint=rgb("8a4a3a"))],
        loot=8,
    )


@design("rw-ranger-station", RW)
def _rw_ranger():
    P = Plan(12, 10, 2, side="right", roof=False)
    return house(
        town=RW, title="Ranger station", P=P,
        use="Riverwood: the forest service's ranger station, dark-stained board-and-batten over a stone base, a "
            "brown hip roof, the sign on its porch, the radio room's flat roof a railed lookout deck",
        wall=("batten", rgb("5a4634")), trim=rgb("d9c79a"), roof=hip(0.5, m="shingle", tint=rgb("4a3a2e"), over=0.6),
        # (Posts painted the stain's brown: a wood material would be its eighth draw.)
        vols_extra=[porch(P, "front", -3.0, 3.0, 2.2, roof=flat(), deck=rgb("6a5a4a"), post=("paint", rgb("6a4a30")),
                          postSize=0.26),
                    wing(P, "left", 5.0, 3.8, 1, flat(edge="rail", railTint=RAIL), name="radio",
                         wall=("batten", rgb("4e3c2c")))],
        links=[dict(a="main", b="radio", floor=0, at=-1.8)],
        doors=[dict(vol="main", side="left", at=-1.8, floor=1, route=False)],
        win={"step": 2.3, "w": 1.1, "muntins": True},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[wainscot("main", 0.9, "stone", rgb("9c968a")),
              sign("main", "front", -2.6, 2.6, 3.25, 0.6, rgb("3e5a3a"), letters=rgb("e8d8a0")),
              chimney(4.4, -3.6, w=1.0, d=1.0, top=9.6, m="stone", tint=rgb("8a847a"))],
        loot=8,
    )


@design("rw-sunroom-cottage", RW)
def _rw_sunroom():
    P = Plan(11, 9, 2, side="left", roof=False)
    return house(
        town=RW, title="Stone cottage with its sun room", P=P,
        use="Riverwood: a two-storey fieldstone cottage under a cedar-shingle gable, dormers, and a sun room of "
            "big windows on its side whose flat roof is a railed terrace",
        wall=("rubble", rgb("b0a898")), trim=rgb("eae4d6"), roof=gable(0.75, m="shingle", tint=rgb("6a5442"), over=0.4),
        vols_extra=[wing(P, "right", 6.0, 4.0, 1, flat(edge="rail", railTint=rgb("eae4d6")), name="sunroom",
                         wall=("siding", rgb("eae4d6")))],
        links=[dict(a="main", b="sunroom", floor=0, at=-1.0)],
        doors=[dict(vol="main", side="right", at=-1.0, floor=1, route=False)],
        win={"step": 2.1, "w": 1.0, "muntins": True},
        parts=P.parts(doors=[1.8, -1.8]),
        deco=[dormers("main", "front", [-2.0, 2.4], tint=rgb("eae4d6"), roof_tint=rgb("6a5442")),
              chimney(4.8, -2.6, w=1.0, d=1.0, top=9.6, m="rubble", tint=rgb("9c9484")), steps(P.walk, P.z1, 1.4)],
        loot=7,
    )


@design("rw-timber-rows", RW)
def _rw_rows():
    U = [Plan(6.4, 10, 3, side=("left" if i % 2 == 0 else "right"), name=f"u{i}", x=(i - 0.5) * 6.4) for i in range(2)]
    tints = [rgb("7a8a6a"), rgb("a8794e")]
    vols = [vol(U[1].name, U[1].rect, 3, flat(edge="rail", railTint=RAIL), wall=("batten", tints[1]))]
    return house(
        town=RW, title="Timber rowhouses", P=U[0],
        use="Riverwood: a pair of three-storey timber rowhouses, one stained sage, one honey, black window "
            "frames, a balcony off each top floor and roof decks behind steel rails",
        wall=("batten", tints[0]), trim=RAIL, roof=flat(edge="rail", railTint=RAIL),
        vols_extra=vols,
        doors=[dict(vol=U[1].name, side="front", at=round(U[1].walk, 2)),
               dict(vol=U[1].name, side="back", at=round(U[1].walk, 2), route=False),
               *[dict(vol=u.name, side="front", at=round(u.x0 + 1.6 if i == 0 else u.x1 - 1.6, 2), floor=2, route=False)
                 for i, u in enumerate(U)]],
        stairs_extra=[U[1].stair()],
        parts=[],
        win={"step": 2.0, "w": 1.2, "head": 2.4},
        deco=[*[balcony(u.name, "front", 2, u.x0 + 0.5 if i == 0 else u.x1 - 2.7, u.x0 + 2.7 if i == 0 else u.x1 - 0.5,
                        1.0, rgb("6a5a4a"), rail=RAIL) for i, u in enumerate(U)],
              planters([(U[1].x1 - 2.6, U[1].z0 + 0.5, U[1].x1 - 0.6, U[1].z0 + 1.2)], vname=U[1].name)],
        loot=8,
    )


@design("rw-tannery-loft", RW)
def _rw_tannery():
    P = Plan(14, 10, 3, side="right", roof=False)
    return house(
        town=RW, title="Tannery loft", P=P,
        use="Riverwood: the old tannery by the river, a rubble-stone ground floor and red board-and-batten over "
            "it under a steel shed roof, its drying loft's doors on the front, the bark store's roof a railed deck",
        wall=("batten", rgb("8a3a2c")), trim=rgb("e4d8bc"),
        roof=dict(type="shed", high="front", rise=1.6, m="metal", tint=rgb("5a6064"), over=0.4),
        vols_extra=[wing(P, "left", 6.0, 4.2, 1, flat(edge="rail", railTint=RAIL), name="barkstore",
                         wall=("rubble", rgb("a09888")))],
        links=[dict(a="main", b="barkstore", floor=0, at=1.0)],
        doors=[dict(vol="main", side="left", at=1.0, floor=1, route=False)],
        win={"step": 2.4, "w": 1.2, "head": 2.3},
        parts=P.parts(doors=[2.2, -2.2]),
        deco=[wainscot("main", 3.15, "rubble", rgb("a09888")),
              sign("main", "front", -6.2, -1.2, 3.3, 0.6, rgb("e4d8bc"), letters=rgb("4a2a22"))],
        loot=9,
    )


@design("rw-boat-builders", RW)
def _rw_boatbuild():
    P = Plan(16, 10, 2, side="left", roof=False)
    return house(
        town=RW, title="Boat builders' shed", P=P,
        use="Riverwood: the boat builders' tall shed in grey-stained boards, a steel gable roof, the slipway "
            "doors open on the front, the office and loft upstairs, the paint store's roof a railed deck",
        wall=("batten", rgb("8c949a")), trim=rgb("2e4a5a"), roof=gable(0.5, m="metal", tint=rgb("4a5258"), over=0.4),
        vols_extra=[wing(P, "right", 5.0, 3.8, 1, flat(edge="rail", railTint=RAIL), name="paintstore",
                         wall=("batten", rgb("7c848a")))],
        links=[dict(a="main", b="paintstore", floor=0, at=-1.6)],
        doors=[dict(vol="main", side="right", at=-1.6, floor=1, route=False)],
        holes=[dict(vol="main", side="front", floor=0, a=1.6, b=6.4, y0=0.15, y1=2.85, glass=False)],
        win={"step": 2.6, "w": 1.3},
        parts=P.parts(doors=[2.2, -2.2]),
        deco=[sign("main", "front", 1.8, 6.2, 3.2, 0.6, rgb("2e4a5a"), letters=rgb("e8e0c8"))],
        loot=8,
    )


# ================================================================================== NORTHFIELD
@design("nf-cape-cod", NF)
def _nf_cape():
    P = Plan(11, 9, 2, side="right", roof=False)
    return house(
        town=NF, title="Cape Cod", P=P,
        use="Northfield: a Cape Cod in pale blue shingles, white trim, a steep grey gable with three dormers, a "
            "red door, and the garage wing's flat roof a railed sun deck",
        wall=("siding", rgb("a9bccb")), trim=WHITE, roof=gable(0.85, m="shingle", tint=rgb("56595e"), over=0.4),
        vols_extra=[wing(P, "left", 6.0, 4.0, 1, flat(edge="rail", railTint=WHITE), name="garage",
                         wall=("siding", rgb("9fb2c1")))],
        links=[dict(a="main", b="garage", floor=0, at=-1.2)],
        doors=[dict(vol="main", side="left", at=-1.2, floor=1, route=False)],
        win={"step": 2.2, "w": 0.95, "muntins": True, "shutters": rgb("2c3e50")},
        parts=P.parts(doors=[1.8, -1.8]),
        rail=WHITE,
        deco=[dormers("main", "front", [-3.0, 0.0, 3.0], tint=WHITE, roof_tint=rgb("56595e")),
              chimney(-4.8, -2.4, w=0.9, d=0.9, top=9.6, m="brick", tint=rgb("8a4a3a")), steps(P.walk, P.z1, 1.4)],
        loot=7,
    )


@design("nf-tudor-house", NF)
def _nf_tudor():
    P = Plan(12, 10, 2, side="left", roof=False)
    beam = rgb("3a2a20")
    return house(
        town=NF, title="Tudor revival house", P=P,
        use="Northfield: a Tudor revival house, cream render over a brick ground floor crossed by dark timber "
            "bands, a steep slate gable and a tall brick chimney, the porch's roof a railed balcony",
        wall=("stucco", rgb("ece2c8")), trim=beam, roof=gable(1.0, m="slate", tint=rgb("43474d"), over=0.45),
        vols_extra=[porch(P, "front", -1.6, 3.4, 2.0, roof=flat(edge="rail", railTint=beam), deck=rgb("7a6a5a"),
                          post=("wood", beam), postSize=0.24)],
        doors=[dict(vol="main", side="front", at=1.8, floor=1, route=False)],
        win={"step": 2.2, "w": 1.0, "muntins": True},
        parts=P.parts(doors=[2.0, -2.0]),
        rail=beam,
        deco=[wainscot("main", 3.15, "brick", rgb("9a5a46")), band("main", 3.15 + 0.05, beam, h=0.22),
              band("main", 5.0, beam, h=0.16), chimney(5.2, -3.4, w=1.1, d=1.0, top=11.2, m="brick",
                                                      tint=rgb("8a4a3a"))],
        loot=8,
    )


@design("nf-prairie-house", NF)
def _nf_prairie():
    P = Plan(14, 10, 2, side="right", roof=False)
    return house(
        town=NF, title="Prairie house", P=P,
        use="Northfield: a Prairie house in long tan brick, a low hip roof with deep eaves, bands of windows "
            "under them, a stone band at the sills, the carport wing's flat roof a railed terrace",
        wall=("brickpale", rgb("c7a77e")), trim=rgb("4a3a2a"), roof=hip(0.32, m="rooftile", tint=rgb("6a4a3a"),
                                                                       over=1.1),
        vols_extra=[wing(P, "left", 6.0, 4.4, 1, flat(edge="rail", railTint=rgb("4a3a2a")), name="carport",
                         wall=("brickpale", rgb("bb9c74")))],
        links=[dict(a="main", b="carport", floor=0, at=0.0)],
        doors=[dict(vol="main", side="left", at=0.0, floor=1, route=False)],
        win={"step": 1.6, "w": 1.25, "head": 2.4},
        parts=P.parts(doors=[2.0, -2.0]),
        deco=[band("main", 0.95, rgb("d8ccb0"), h=0.14, depth=0.1), band("main", 3.15 + 0.95, rgb("d8ccb0"), h=0.14,
                                                                          depth=0.1),
              planters([(-6.4, 5.2, -2.8, 5.9)], vname="main"), steps(P.walk, P.z1, 1.8)],
        loot=8,
    )


@design("nf-court-condos", NF)
def _nf_condos():
    P = Plan(15, 12, 3, side="left")
    return house(
        town=NF, title="Courtyard condos", P=P,
        use="Northfield: three floors of condos in white render and grey cast concrete, recessed balconies with "
            "glass rails on the front, a roof garden with a pergola and solar panels",
        wall=("stucco", rgb("eeece6")), trim=rgb("6e7174"), roof=flat(edge="rail", railTint=RAIL),
        doors=[dict(vol="main", side="front", at=-4.4, floor=L, route=False) for L in (1, 2)],
        win={"step": 2.4, "w": 1.4, "head": 2.4},
        parts=P.parts(doors=[2.6, -2.6]),
        deco=[*[balcony("main", "front", L, -5.8, -3.0, 1.2, rgb("a4a6a8"), rail=RAIL) for L in (1, 2)],
              band("main", P.fh + 0.15 - 0.25, rgb("a8a6a0"), h=0.25), band("main", 2 * P.fh + 0.15 - 0.25,
                                                                             rgb("a8a6a0"), h=0.25),
              pergola(3.0, -5.2, 6.6, -2.6, tint=rgb("6e7174")), planters([(-6.8, -5.4, -4.6, -4.8)]),
              solar(-6.6, -3.6, -2.0, -1.2), steps(P.walk, P.z1, 1.6)],
        loot=10,
    )


@design("nf-mid-century", NF)
def _nf_mid():
    P = Plan(13, 9, 2, side="right")
    return house(
        town=NF, title="Mid-century house", P=P,
        use="Northfield: a mid-century house, mint render over a stone base, long windows in thin frames, a flat "
            "roof with a deck, the carport's slab on steel posts beside it",
        wall=("stucco", rgb("b9d4c6")), trim=rgb("2e3436"), roof=flat(edge="rail", railTint=rgb("2e3436")),
        vols_extra=[porch(P, "left", P.z0 + 0.6, P.z1 - 0.6, 5.0, roof=flat(), deck=rgb("8a8a86"),
                          post=("paint", rgb("2e3436")), postSize=0.16)],
        # (The long glazing on the long faces, the ends solid: walls for the rooms' furniture.)
        win={"step": 1.8, "w": 1.4, "head": 2.4, "sill": 0.6, "sides": ["front", "back"]},
        parts=P.parts(doors=[1.8, -1.8]),
        deco=[wainscot("main", 0.9, "stone", rgb("8e8a80")), band("main", 3.15 - 0.1, rgb("e8e4d8"), h=0.2),
              planters([(1.0, -4.0, 4.6, -3.4)]), steps(P.walk, P.z1, 1.4)],
        loot=7,
    )


@design("nf-corner-pharmacy", NF)
def _nf_pharmacy():
    P = Plan(13, 11, 3, side="right")
    r0, r1 = P.rooms()
    green = rgb("2f6a4a")
    return house(
        town=NF, title="Corner pharmacy with flats", P=P,
        use="Northfield: the corner pharmacy in brown brick, its glass shopfront under a green awning and a "
            "lit sign, two floors of flats above, a roof terrace with planters",
        wall=("brick", rgb("8a5a44")), trim=CREAM, roof=flat(1.0, coping=CREAM),
        holes=[dict(vol="main", side="front", floor=0, a=r0 + 0.4, b=(r0 + r1) / 2 - 0.9, y0=0.4, y1=2.7),
               dict(vol="main", side="front", floor=0, a=(r0 + r1) / 2 + 0.9, b=r1 - 0.3, y0=0.4, y1=2.7)],
        doors=[dict(vol="main", side="front", at=round((r0 + r1) / 2, 2), w=1.3, route=False)],
        win={"step": 2.3, "w": 1.1, "floors": {"all": [1, 2]}, "muntins": True},
        parts=P.parts(floors=[1, 2], doors=[2.4, -2.6]) + [dict(vol="main", axis="z", at=P.hall, frm=P.z0 + 0.25,
                                                                 to=P.z1 - 0.25, doors=[], floors=[0])],
        deco=[awning("main", "front", r0, r1, 3.1, 1.5, green),
              sign("main", "front", r0 + 0.5, r1 - 0.5, 3.15, 0.7, green, letters=WHITE),
              cornice("main", CREAM, h=0.4), planters([(-5.8, -4.6, -2.2, -3.9), (-5.8, 3.8, -3.6, 4.5)]),
              ac_units([(2.0, -3.6, 0)])],
        loot=9,
    )
