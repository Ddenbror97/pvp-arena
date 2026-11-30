"""
The town school (owner, 2026-11-29: "re-build the white building on the outside, add windows,
colors to the inside, looks generic and poor ux"; its blue-tinted copy: "same issue as the white
one no windows, poor ux"). It was a downloaded model (Sketchfab "school building", 2026-11-08)
whose long wing had real windows on its top floor only: the three floors under it were stretched
panels of plaster texture. It stands in Northstar, Millhaven and Crossroads (layout.ts
schoolBlock), so this keeps its footprint (62 × 51.6 m) and its plan: a long four-storey
classroom wing facing the court, a three-storey block behind it, a two-storey link between them.

  wing    62 × 10.5 m, four storeys: a corridor along its back, six classrooms and a lobby along
          its front (the lobby open to the corridor on the ground floor, a staff room above),
          a stair hall at each end, the east stair up to a roof deck with the plant on it
  link    8 × 9.8 m, two storeys: a passage to the block; its roof a terrace off both buildings'
          second floors
  block   26 × 31.3 m, three storeys: a hall along its west wall with the stair up to its own roof
          deck, a canteen and its kitchen on the ground floor, four classrooms on each floor above

White render over a blue base band, blue window frames and sills, a blue band under each
parapet, the entrance under a blue canopy with the school's board over it. Every window is a
real opening with a breakable pane (glass_panes.mjs); the rooms take their colours from the
game's interior styles (interior-style.ts: "school").
"""
from designs import WT, ac_units, awning, band, design, flat, rgb, sign, steps, vol
from townkit import flight_len

SC = "schools"
WHITE_RENDER = rgb("f6f5f1")
BLUE = rgb("2f5d9a")
BLUE_DARK = rgb("24477a")
FH = 3.0


@design("school", SC)
def _school():
    wing = (-31.0, 15.8, 31.0, 26.3)
    link = (4.0, 6.0, 12.0, 15.8)
    block = (0.0, -25.3, 26.0, 6.0)
    fl = flight_len(FH)
    # Wing stairs: along each end wall, from the front up toward the corridor.
    w_a0 = wing[3] - WT - 1.15
    w_a1 = round(w_a0 - fl, 3)
    w_before = w_a0 + 0.45
    # The block's stair: along its west wall, from the link's end toward the back.
    b_a0 = block[3] - WT - 1.15
    b_a1 = round(b_a0 - fl, 3)
    corridor = 18.7
    # (The walk routes' points no more than 10 m apart along the corridors: the access tests walk
    # each leg for at most 5.4 s.)
    # (Walls between the windows: the windows are 2.6 m apart from the middle, the walls on the
    # odd multiples of 1.3 m, so every room keeps its full row of windows.)
    rooms_x = (-19.5, -11.7, -3.9, 3.9, 11.7, 19.5)
    class_doors = [-23.4, -15.6, -7.8, 7.8, 15.6, 23.4]
    hall_x = 3.9
    ends = 27.3
    in0 = wing[1] + WT
    in1 = wing[3] - WT
    parts = [
        # The stair halls at the ends (a door into the corridor).
        dict(vol="wing", axis="z", at=-ends, frm=in0, to=in1, doors=[17.3]),
        dict(vol="wing", axis="z", at=ends, frm=in0, to=in1, doors=[17.3]),
        # The corridor's wall: the lobby open to it on the ground floor, a staff room above.
        dict(vol="wing", axis="x", at=corridor, frm=-ends + 0.08, to=ends - 0.08, doors=class_doors,
             gaps=[(-3.82, 3.82)], floors=[0]),
        dict(vol="wing", axis="x", at=corridor, frm=-ends + 0.08, to=ends - 0.08,
             doors=class_doors[:3] + [0.0] + class_doors[3:], floors=[1, 2, 3]),
        *[dict(vol="wing", axis="z", at=x, frm=corridor + 0.08, to=in1, doors=[]) for x in rooms_x],
        # The block: the hall beside the stair, the canteen and kitchen, classrooms above.
        dict(vol="block", axis="z", at=hall_x, frm=block[1] + WT, to=block[3] - WT, doors=[-16.7, -4.45, 2.6],
             floors=[0]),
        dict(vol="block", axis="z", at=hall_x, frm=block[1] + WT, to=block[3] - WT,
             doors=[-20.6, -12.25, -4.45, 2.6], floors=[1, 2]),
        dict(vol="block", axis="x", at=-8.35, frm=hall_x + 0.08, to=block[2] - WT, doors=[], floors=[0]),
        *[dict(vol="block", axis="x", at=z, frm=hall_x + 0.08, to=block[2] - WT, doors=[], floors=[1, 2])
          for z in (-16.15, -8.35, -0.55)],
    ]
    roof = flat(1.0, coping=BLUE)
    return dict(
        town=SC, title="School",
        use="Northstar Town, Millhaven and Crossroads: the town school (own build 2026-11-29, in place of the "
            "downloaded model): a white four-storey classroom wing with real windows on every floor, a "
            "three-storey block behind it with the canteen, a link whose roof is a terrace, roof decks",
        fh=FH,
        wall=("stucco", WHITE_RENDER),
        trim=BLUE,
        plinth=("paint", BLUE_DARK),
        volumes=[
            vol("wing", wing, 4, roof),
            vol("link", link, 2, flat(1.0, coping=BLUE)),
            vol("block", block, 3, roof),
        ],
        doors=[
            dict(vol="wing", side="front", at=0.0, w=1.3),
            dict(vol="wing", side="left", at=17.3, route=False),
            dict(vol="wing", side="right", at=17.3, route=False),
            # On to the link's roof terrace, from the wing's and the block's second floors.
            dict(vol="wing", side="back", at=8.0, floor=2, route=False),
            dict(vol="block", side="front", at=8.0, floor=2, route=False),
            dict(vol="block", side="back", at=1.6),
            dict(vol="block", side="right", at=-2.0, route=False),
        ],
        links=[
            dict(a="wing", b="link", floor=0, at=8.0, w=1.6),
            dict(a="wing", b="link", floor=1, at=8.0, w=1.6),
            dict(a="link", b="block", floor=0, at=8.0, w=1.6),
            dict(a="link", b="block", floor=1, at=8.0, w=1.6),
        ],
        holes=[],
        stairs=[
            dict(vol="wing", axis="z", a0=w_a0, a1=w_a1, c0=wing[0] + WT, c1=wing[0] + WT + 1.15, roof=False,
                 via=[(0.0, 17.4), (-10.0, 17.4), (-20.0, 17.4), (-28.5, 17.4), (-28.5, w_before)]),
            dict(vol="wing", axis="z", a0=w_a0, a1=w_a1, c0=wing[2] - WT - 1.15, c1=wing[2] - WT, roof=True,
                 via=[(0.0, 17.4), (10.0, 17.4), (20.0, 17.4), (28.5, 17.4), (28.5, w_before)]),
            dict(vol="block", axis="z", a0=b_a0, a1=b_a1, c0=block[0] + WT, c1=block[0] + WT + 1.15, roof=True,
                 via=[(2.4, block[1] + 1.4), (2.4, -15.0), (2.4, -5.0), (2.4, b_a0 + 0.6)]),
        ],
        parts=parts,
        win={"step": 2.6, "w": 1.6, "sill": 0.9, "head": 2.4, "muntins": True},
        deco=[
            # The blue base band and the band under each parapet.
            *[band(v, 0.15, BLUE, h=0.55) for v in ("wing", "link", "block")],
            band("wing", 4 * FH + 0.15 - 0.42, BLUE, h=0.3),
            band("block", 3 * FH + 0.15 - 0.42, BLUE, h=0.3),
            band("link", 2 * FH + 0.15 - 0.42, BLUE, h=0.3),
            # The entrance: a canopy, the school's board over it, a step.
            awning("wing", "front", -2.4, 2.4, 2.95, 1.7, BLUE, valance=False),
            sign("wing", "front", -4.2, 4.2, 3.32, 0.62, BLUE, letters=WHITE_RENDER),
            steps(0.0, wing[3], 2.8),
            steps(1.6, block[1] - 0.3, 1.8),
            ac_units([(-18.0, 21.0, 0), (-6.0, 21.0, 0), (6.0, 21.0, 0), (18.0, 21.0, 0)], vname="wing"),
            ac_units([(12.0, -12.0, 1), (20.0, -12.0, 1)], vname="block"),
        ],
        loot=16,
        routes=[],
    )
