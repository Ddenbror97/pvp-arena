"""
Skyline Residences' three new towers (2026-12-05): each a lobby, a residential storey stacked
26, 22 or 18 times and a roof, made by skytower.py's builder (the condo storeys' plan, the
style's own outside). layout.ts skyline stacks them; lifts.ts finds their lifts.
"""
from designs import design

import skytower

SK = "skyline"

USE = {
    "spire": "Skyline Residences: the Spire, 26 floors of bronze glass behind deep vertical fins, a lattice crown "
             "and the island's highest roof deck, where two zip-lines start",
    "terrace": "Skyline Residences: the Terrace tower, 22 floors of white slabs running out as deep terraces on "
               "three sides with glass balustrades and planters, a garden roof under a pergola",
    "basalt": "Skyline Residences: the Basalt tower, 18 floors in a dark cast-stone frame over bronze panels and "
              "deep-set windows, recessed balconies, a roof bar under a canopy",
}
KIND = {"lobby": "lobby", "floor": "residential floor", "roof": "roof"}
LOOT = {"lobby": 8, "floor": 5, "roof": 4}


def built(style, kind):
    return lambda: dict(town=SK, title=f"{skytower.STYLES[style]['title']} ({KIND[kind]})", use=USE[style],
                        loot=LOOT[kind], builder=lambda: skytower.Storey(style, kind).build())


for _style in skytower.STYLES:
    for _kind in ("lobby", "floor", "roof"):
        design(f"sky-{_style}-{_kind}", SK)(built(_style, _kind))
