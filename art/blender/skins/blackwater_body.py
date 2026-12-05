"""
Blackwater Raider's body (blackwater.py): Jungle Jim's CC4 fighter (`sources/fighter`, CC BY) for
the rig, the weights, the hands and the topology, drawn onto the muscular anatomy
(`sources/anatomy`) as The Champion's (champion_body), then given an athletic build: broad
shoulders and strong arms, not the Champion's heavyweight bulk. His own head stays (it is wrapped:
kept whole under the wrap, never hollow). All in the fighter's bind space.
"""
import bpy
import numpy as np

import skinlib as S
import sakura_body as SB
import sakura_geo as G
import sakura_design as D
import mad_joker_body as MB
import champion_body as CB


def build(fighter):
    """(skin, Lc, J): the skin carries the fighter's weights."""
    B, parts = MB.load(fighter)
    J = MB.joints(B)
    Lc = SB.cc_landmarks(B, parts)
    skin = D.skin_union(SB.source_objects(parts))
    for o in list(bpy.data.objects):  # the nails and eyes (covered or painted)
        if o.name.startswith("src-") and o != skin:
            bpy.data.objects.remove(o)
    A = CB.anatomy_target(Lc)
    CB.draw_onto(skin, CB.group_trees(A), CB.body_mask(skin, Lc))
    athletic(skin, Lc)
    return skin, Lc, J


def athletic(skin, Lc):
    """A sailor's working strength over the anatomy: upper arms 7 % and forearms 8 % fuller (from
    each segment's axis: Mad Joker's bulk_arms)."""
    import mad_joker_design as MD
    MD.bulk_arms(skin, Lc, upper=1.07, fore=1.08)
