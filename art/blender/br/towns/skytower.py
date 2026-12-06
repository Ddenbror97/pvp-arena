"""
Skyline Residences' three new towers (owner, 2026-12-05: "for the sky residence areas, make the
other buildings much higher then the two existing and add our already working zep-line to the
roof tops so players can ride to diffrent rooftops"; the expansion brief: "2–3 new apartment
towers … visually distinct … interiors, stairs").

Like the first two towers (art/blender/br/build_condo.mjs), a tower is a stack of storey models
3.6 m apart (layout.ts skyline): its lobby, the residential floors, its roof. Every storey shares
the condo storeys' plan (skyline-plan.json): the 26 × 22 m plate, the switchback stair and the
lift shaft at the same place, two apartments either side of the core and the sky lounge on the
south front, so the lift (lifts.ts: a column of storeys whose lobby and roof carry a stop), the
furnishing (skyline.ts furnishFloor) and the rooms carry over. What differs is everything you see
from outside:

  sky-spire-*    26 floors (the roof deck 97.5 m over the pad): a bronze-glass curtain wall
                 from floor to ceiling, deep vertical fins on every mullion, a dark spandrel at
                 each slab, the corners glazed; on the roof a lattice crown on the north half
                 and the island's highest deck, the start of two zip-lines.
  sky-terrace-*  22 floors (83.1 m): white slabs running out round three sides as deep
                 terraces with glass balustrades and planters, the walls behind them pale
                 render: a stack of horizontal white bands; a garden roof with a pergola.
  sky-basalt-*   18 floors (68.7 m): a dark cast-stone frame, its columns and slab edges
                 standing 0.6 m proud of bronze-framed windows, two-storey pilasters at the
                 corners, recessed balconies on the south; a roof bar under a canopy.

Model space as the condo storeys: metres, pivot at the plate's bottom centre (the slab's
underside), the south front (+z) toward the sky lounge. The near LOD has the rooms, the core and
the glass (glass_panes.mjs makes it breakable); the middle LOD each storey's walls whole with
their openings dark; the far LOD one box per storey (build_facades.mjs --far textures it).
"""

from mall import Base, rect_minus
from townkit import r3


def lin(h):
    h = h.lstrip("#")
    return tuple(round((int(h[i:i + 2], 16) / 255) ** 2.2, 3) for i in (0, 2, 4))


# ------------------------------------------------------------------ the shared plan (skyline-plan.json)
STOREY = 3.6
FL = 0.3                       # walking level over the model's origin (the slab's top)
X, Z = 13.0, 11.0              # the plate: x ±13, z ±11
T, IT = 0.3, 0.15              # outer and inner walls
STAIR = {"A": (-4.2, -3.0), "Dv": (-3.0, -2.8), "B": (-2.8, -1.6), "zStart": -3.2, "zEnd": -3.2 - 12 * 0.28,
         "zLand": -Z + T}
CAB = {"x0": 1.4, "x1": 4.2, "z0": -10.4, "z1": -7.6, "door": (2.0, 3.6)}
CORE = {"x0": -4.5, "x1": 4.5, "z1": 1.2}
APT_DOOR_Z = -1.6
STAIR_HOLE = (STAIR["A"][0], STAIR["zLand"], STAIR["B"][1], STAIR["zStart"])
SHAFT_HOLE = (CAB["x0"], CAB["z0"], CAB["x1"], CAB["z1"])

# ------------------------------------------------------------------ colours
INT_WALL = lin("e9e4da")
INT_WARM = lin("d9cdb8")
CEIL = lin("f2f0ea")
LIGHT = lin("fffbea")
STAIR_C = lin("b9b4aa")
RAIL_C = lin("2b2d30")
STEEL = lin("9aa0a6")
BRONZE = lin("6a5238")
OAK = lin("a8825a")
CARPET = lin("8c8478")
TILE = lin("dfe3e4")
MARBLE = lin("e8e4dc")
DARK = lin("1e2124")
LIFT_C = lin("b8b2a6")
PLANT = lin("4f7a3a")
PLANTER = lin("8a8378")
DECK_C = lin("9b7b5a")
YELLOW = lin("d9b02a")
WHITE = lin("f1efe9")

STYLES = {
    "spire": {
        "title": "Skyline Residences: Spire tower",
        "floors": 26,
        "wall": ("paint", lin("3a3f44")),           # the spandrels and the core's north wall
        "frame": ("paint", lin("6a5238")),          # bronze fins and mullions
        "slab": ("paint", lin("2a2d31")),
        "sill": 0.4, "head": 3.25, "bay": 1.6,     # near floor-to-ceiling glass on a 0.4 m upstand (glass_panes.mjs: lower is a door)
        "balcony": None,
    },
    "terrace": {
        "title": "Skyline Residences: Terrace tower",
        "floors": 22,
        "wall": ("stucco", lin("ece9e2")),
        "frame": ("paint", lin("f4f2ee")),
        "slab": ("castconcrete", lin("f4f2ee")),
        "sill": 0.45, "head": 3.0, "bay": 3.2,
        "balcony": {"s": 2.6, "w": 1.8, "e": 1.8},
    },
    "basalt": {
        "title": "Skyline Residences: Basalt tower",
        "floors": 18,
        "wall": ("panel", lin("7a6a58")),            # bronze-brown spandrel panels
        "frame": ("castconcrete", lin("3c3d40")),   # the dark cast-stone frame
        "slab": ("castconcrete", lin("3c3d40")),
        "sill": 0.6, "head": 2.9, "bay": 3.2,
        "balcony": {"s": 1.6},
    },
}


def span_minus(spans, cut):
    c0, c1 = cut
    out = []
    for a0, a1 in spans:
        if c1 <= a0 or c0 >= a1:
            out.append((a0, a1))
            continue
        if c0 > a0:
            out.append((a0, c0))
        if c1 < a1:
            out.append((c1, a1))
    return out


def guard_glass(b):
    """A guard's glass (balustrade, parapet) drawn 0.2 m thick, over the 0.16 m glass_panes.mjs
    takes for a window: it stays drawn glass with the solid rail under it, not a pane a shot
    breaks and leaves a 60 m drop behind."""
    b = list(b)
    k = 0 if b[3] - b[0] < b[5] - b[2] else 2
    mid = (b[k] + b[k + 3]) / 2
    b[k], b[k + 3] = mid - 0.1, mid + 0.1
    return b


class Storey(Base):
    """One storey model of a tower in style `style`; `kind` lobby, floor or roof."""

    def __init__(self, style, kind):
        super().__init__()
        self.style = style
        self.S = STYLES[style]
        self.kind = kind
        self.floors = 1
        self.rooms = []
        self.lift = None
        self.panes_dark = []
        # The ways out of the storey for audit.py: doorways in its outside walls (face, a0, a1,
        # head), and up and down through the stair well and the shaft.
        self.ways = []

    # ---------------------------------------------------------------- helpers
    def slab(self, x0, z0, x1, z1, y0, y1, holes, m, tint, lod="shell", collide=True, visible=True):
        rects = [(x0, z0, x1, z1)]
        for h in holes:
            rects = rect_minus(rects, h)
        for a, b, c, d in rects:
            self.k.box([a, y0, b, c, y1, d], m, tint, lod, collide=collide, visible=visible)

    def ceiling(self, top):
        """The storey's ceiling: a drawn sheet under the next slab (open over the well and the
        shaft), and the next slab's collision (doors.ts and the loot spots look for a ceiling)."""
        self.slab(-X + T, -Z + T, X - T, Z - T, top - 0.01, top, [STAIR_HOLE, SHAFT_HOLE], "paint", CEIL, "near",
                  collide=False)
        self.slab(-X + T, -Z + T, X - T, Z - T, top - 0.04, top, [STAIR_HOLE, SHAFT_HOLE], "paint", CEIL, "near",
                  visible=False)

    def light(self, x0, z0, x1, z1, top):
        self.k.box([x0, top - 0.03, z0, x1, top - 0.01, z1], "paint", LIGHT, "near", collide=False)

    # ---------------------------------------------------------------- the core
    def core(self, y, up, below, lounge=True, side_doors=True, cab=True, sides=True):
        k = self.k
        top = y + STOREY - FL
        A, Dv, Bf = STAIR["A"], STAIR["Dv"], STAIR["B"]
        zs, ze, zl = STAIR["zStart"], STAIR["zEnd"], STAIR["zLand"]
        h = STOREY / 2
        if up:
            # Flight A north from the hall, the landing half a storey up, flight B back south.
            self.flight("z", zs, ze, A[0], A[1], y, h, "paint", STAIR_C, guards=(False, False))
            k.box([A[0], y + h - 0.3, zl, Bf[1], y + h, ze], "paint", STAIR_C, "near")
            self.flight("z", ze, zs, Bf[0], Bf[1], y + h, h, "paint", STAIR_C, guards=(False, False))
            k.box([Dv[0], y, ze, Dv[1], y + STOREY, zs], "paint", INT_WALL, "near")
            # Under flight B on the hall's side: closed from the floor to the flight's soffit.
            k.poly([(Bf[1], y, ze), (Bf[1], y, zs), (Bf[1], y + STOREY - 0.35, zs), (Bf[1], y + h - 0.3, ze)],
                   "paint", INT_WALL, "near", both=True)
            k.box([Bf[1] - 0.06, y, ze, Bf[1], y + h - 0.3, zs], "paint", INT_WALL, "near", visible=False)
            # The soffits under both flights (from below the treads read as a sawtooth).
            k.poly([(A[0], y + 0.02, zs), (A[1], y + 0.02, zs), (A[1], y + h - 0.32, ze), (A[0], y + h - 0.32, ze)],
                   "paint", STAIR_C, "near", both=True)
            k.poly([(Bf[0], y + h - 0.32, ze), (Bf[1], y + h - 0.32, ze), (Bf[1], y + STOREY - 0.32, zs),
                    (Bf[0], y + STOREY - 0.32, zs)], "paint", STAIR_C, "near", both=True)
            # A handrail up flight B's open side (the hall's).
            k.beam((Bf[1] + 0.03, y + h + 0.95, ze), (Bf[1] + 0.03, y + STOREY + 0.95, zs), 0.04, 0.04, "paint",
                   BRONZE)
        if below:
            # Arriving from below: a rail along the well's hall side, and across flight A's
            # head where no flight goes on up.
            self.rail("z", Bf[1] + 0.04, zl, zs, y, RAIL_C)
            if not up:
                self.rail("x", zs - 0.04, A[0], Dv[1], y, RAIL_C)
        # The stair's east wall between it and the lift lobby.
        self.wall("z", Bf[1] + 0.3, zl, ze - 0.4, y, top, 0.15, "paint", INT_WALL, (), whole=None)
        # The lift shaft round the cab, its opening south onto the hall (shut on the floors
        # between: the lift is an express, the lobby to the roof).
        c = CAB
        self.wall("z", c["x0"] - 0.3, c["z0"] - 0.3, c["z1"] + 0.3, y, top, 0.3, "paint", INT_WALL, (), whole=None)
        self.wall("x", c["z0"] - 0.3, c["x0"] - 0.3, c["x1"], y, top, 0.3, "paint", INT_WALL, (), whole=None)
        ops = [(c["door"][0], c["door"][1], y, y + 2.3, "open")] if cab else []
        self.wall("x", c["z1"], c["x0"] - 0.3, c["x1"], y, top, 0.3, "paint", LIFT_C, ops, whole=None)
        d0, d1 = c["door"]
        zf = c["z1"] + 0.3
        if not cab:
            mid = (d0 + d1) / 2
            k.box([d0, y, zf, mid - 0.01, y + 2.3, zf + 0.03], "paint", STEEL, "near", collide=False)
            k.box([mid + 0.01, y, zf, d1, y + 2.3, zf + 0.03], "paint", STEEL, "near", collide=False)
        for b in ([d0 - 0.12, y, zf, d0, y + 2.42, zf + 0.04], [d1, y, zf, d1 + 0.12, y + 2.42, zf + 0.04],
                  [d0 - 0.12, y + 2.3, zf, d1 + 0.12, y + 2.42, zf + 0.04]):
            k.box(b, "paint", BRONZE, "near", collide=False)
        # The utility closet east of the shaft; the core's side walls (the flats' doors); the
        # lounge wall south of the hall.
        self.wall("z", c["x1"], -Z + T, c["z1"] + 0.3, y, top, 0.3, "paint", INT_WALL, (), whole=None)
        dops = [(APT_DOOR_Z - 0.5, APT_DOOR_Z + 0.5, y, y + 2.2, "open")] if side_doors else []
        if sides:
            self.wall("z", CORE["x0"], -Z + T, CORE["z1"], y, top, T, "paint", INT_WARM, dops, whole=None)
            self.wall("z", CORE["x1"] - T, -Z + T, CORE["z1"], y, top, T, "paint", INT_WARM, dops, whole=None)
        if lounge:
            self.wall("x", CORE["z1"] - IT, CORE["x0"] + T, CORE["x1"] - T, y, top, IT, "paint", INT_WARM,
                      [(-1.2, 1.2, y, y + 2.4, "open")], whole=None)
        for zc in (-5.5, -2.0):
            self.light(0.2, zc - 0.4, 1.0, zc + 0.4, top)

    # ---------------------------------------------------------------- the apartments
    def apartment(self, y, s):
        k = self.k
        top = y + STOREY - FL
        xo, xi = s * (X - T), s * CORE["x1"]
        lo, hi = min(xo, xi), max(xo, xi)
        zp = -3.0
        xd = s * 7.6
        dx = s * 10.2
        self.wall("x", zp - IT / 2, lo, hi, y, top, IT, "paint", INT_WALL,
                  [(min(dx - 0.5, dx + 0.5), max(dx - 0.5, dx + 0.5), y, y + 2.2, "open")], whole=None)
        self.wall("z", min(xd, xd + s * IT), -Z + T, zp - IT / 2, y, top, IT, "paint", INT_WALL,
                  [(-6.4, -5.4, y, y + 2.2, "open")], whole=None)
        bx0, bx1 = min(xd, xi), max(xd, xi)
        k.box([bx0, y + 0.005, -Z + T, bx1, y + 0.02, zp - IT / 2], "paint", TILE, "near", collide=False)
        k.box([lo, y + 0.005, zp + IT / 2, hi, y + 0.015, Z - T], "paint", OAK, "near", collide=False)
        rx0, rx1 = min(xo, xd), max(xo, xd)
        k.box([rx0, y + 0.005, -Z + T, rx1, y + 0.015, zp - IT / 2], "paint", CARPET, "near", collide=False)
        cx = s * 8.8
        for zc in (6.5, 1.5):
            self.light(cx - 1.2, zc - 0.5, cx + 1.2, zc + 0.5, top)
        self.light(s * 10.3 - 0.8, -7.3, s * 10.3 + 0.8, -6.3, top)
        self.light(s * 6 - 0.6, -7.3, s * 6 + 0.6, -6.5, top)

    def rooms_floor(self):
        out = []
        for s in (-1, 1):
            o, c, d = s * (X - T), s * CORE["x1"], s * 7.6

            def bx(a, b, z0, z1):
                return [r3(min(a, b)), r3(max(a, b)), r3(z0), r3(z1)]

            out.append({"kind": "living", "side": s, "y": FL, "box": bx(o, c, -3 + IT / 2, Z - T)})
            out.append({"kind": "bedroom", "side": s, "y": FL, "box": bx(o, d, -Z + T, -3 - IT / 2)})
            out.append({"kind": "bath", "side": s, "y": FL, "box": bx(d, c, -Z + T, -3 - IT / 2)})
        out.append({"kind": "lounge", "side": 0, "y": FL, "box": [CORE["x0"] + T, CORE["x1"] - T, CORE["z1"], Z - T]})
        return out

    # ---------------------------------------------------------------- the skin
    def skin(self, y, top, doors, sill=None, head=None):
        """The four outside walls at walking level y: glass in bays (the north face solid in
        front of the core), `doors` [face, at, width] cut to the floor; the style's frame."""
        S = self.S
        sill = S["sill"] if sill is None else sill
        head = S["head"] if head is None else head
        wm, wt = S["wall"]
        faces = [("s", "x", Z, -X, X, -1), ("n", "x", -Z, -X, X, 1), ("w", "z", -X, -Z, Z, 1), ("e", "z", X, -Z, Z, -1)]
        mullions = []
        for face, axis, plane, a0, a1, inward in faces:
            ops = []
            for f, at, w in doors:
                if f == face:
                    ops.append((at - w / 2, at + w / 2, y, y + 2.5, "open"))
            # (The corners: the side walls run between the front and back walls' inner faces.)
            b0, b1 = (a0, a1) if axis == "x" else (a0 + T, a1 - T)
            n = max(1, round((b1 - b0) / S["bay"]))
            bay = (b1 - b0) / n
            for i in range(n):
                g0, g1 = b0 + i * bay + 0.08, b0 + (i + 1) * bay - 0.08
                if any(o[1] > g0 - 0.15 and o[0] < g1 + 0.15 for o in ops if o[4] == "open"):
                    continue
                if face == "n" and g1 > CORE["x0"] - 0.2 and g0 < CORE["x1"] + 0.2:
                    continue
                ops.append((g0, g1, y + sill, y + head, "glass"))
                mullions.append((face, b0 + i * bay))
            mullions.append((face, b1))
            self.wall(axis, plane, a0 if axis == "x" else a0 + T, a1 if axis == "x" else a1 - T, y, top,
                      T, wm, wt, ops, inward=inward)
            self.ways += [(face, o[0], o[1], o[3]) for o in ops if o[4] == "open"]
        self.frame(y, mullions, doors)

    def frame(self, y, mullions, doors=()):
        """The style's outside frame for one storey (shell: drawn in the near and middle LODs)."""
        k = self.k
        fm, ft = self.S["frame"]
        sm, st = self.S["slab"]
        y0 = y - FL
        if self.style == "spire":
            # A dark spandrel band at the slab, bronze fins 0.45 m deep on every mullion.
            for b in ([-X - 0.06, y0 - 0.02, Z, X + 0.06, y + 0.12, Z + 0.06], [-X - 0.06, y0 - 0.02, -Z - 0.06, X + 0.06, y + 0.12, -Z],
                      [-X - 0.06, y0 - 0.02, -Z, -X, y + 0.12, Z], [X, y0 - 0.02, -Z, X + 0.06, y + 0.12, Z]):
                k.box(b, sm, st, "shell", collide=False)
            for face, at in mullions:
                if face == "s":
                    b = [at - 0.05, y0, Z, at + 0.05, y0 + STOREY, Z + 0.45]
                elif face == "n":
                    b = [at - 0.05, y0, -Z - 0.45, at + 0.05, y0 + STOREY, -Z]
                elif face == "w":
                    b = [-X - 0.45, y0, at - 0.05, -X, y0 + STOREY, at + 0.05]
                else:
                    b = [X, y0, at - 0.05, X + 0.45, y0 + STOREY, at + 0.05]
                k.box(b, fm, ft, "shell", collide=False)
        elif self.style == "basalt":
            # Columns 0.6 m proud at every other mullion and the corners (0.9 m wide), the slab
            # edge a deep band; the window heads' bronze lintels.
            for i, (face, at) in enumerate(mullions):
                w = 0.45 if abs(abs(at) - (X if face in "sn" else Z - T)) < 0.4 else 0.25
                if face == "s":
                    b = [at - w, y0, Z, at + w, y0 + STOREY, Z + 0.6]
                elif face == "n":
                    b = [at - w, y0, -Z - 0.6, at + w, y0 + STOREY, -Z]
                elif face == "w":
                    b = [-X - 0.6, y0, at - w, -X, y0 + STOREY, at + w]
                else:
                    b = [X, y0, at - w, X + 0.6, y0 + STOREY, at + w]
                k.box(b, fm, ft, "shell", collide=True)
            # The base course, open at the storey's doors (the lobby's side doors stood behind it).
            for face, b in (("s", [-X - 0.6, y0, Z, X + 0.6, y0 + 0.55, Z + 0.6]),
                            ("n", [-X - 0.6, y0, -Z - 0.6, X + 0.6, y0 + 0.55, -Z]),
                            ("w", [-X - 0.6, y0, -Z, -X, y0 + 0.55, Z]), ("e", [X, y0, -Z, X + 0.6, y0 + 0.55, Z])):
                ax = 0 if face in "sn" else 2
                runs = [(b[ax], b[ax + 3])]
                for f, at, w in doors:
                    if f == face:
                        runs = [r for r0, r1 in runs for r in ((r0, min(r1, at - w / 2)), (max(r0, at + w / 2), r1))
                                if r[1] - r[0] > 0.01]
                for r0, r1 in runs:
                    bb = list(b)
                    bb[ax], bb[ax + 3] = r0, r1
                    k.box(bb, sm, st, "shell", collide=True)
            hy = y + self.S["head"]
            for b in ([-X, hy, Z + 0.02, X, hy + 0.12, Z + 0.1], [-X, hy, -Z - 0.1, X, hy + 0.12, -Z - 0.02]):
                k.box(b, "paint", BRONZE, "shell", collide=False)
        else:
            # The terrace tower: the slab's white edge (its terraces carry the rest).
            for b in ([-X - 0.08, y0 - 0.02, -Z - 0.08, X + 0.08, y + 0.1, -Z],):
                k.box(b, sm, st, "shell", collide=False)

    def terraces(self, y):
        """Balconies round the style's sides at walking level y: slab, rail, planters, fins."""
        B = self.S["balcony"]
        if not B:
            return
        k = self.k
        sm, st = self.S["slab"]
        y0 = y - FL
        rail_h = 1.1
        glass = lin("9fb6c0")

        def balustrade(b):
            k.box(guard_glass(b), "glass", glass, "shell", collide=False)
            k.box(b, "paint", RAIL_C, "shell", visible=False)

        if "s" in B:
            d = B["s"]
            x0 = -X - (B.get("w", 0.0))
            x1 = X + (B.get("e", 0.0))
            k.box([x0, y0, Z, x1, y, Z + d], sm, st, "shell")
            k.box([x0, y - 0.005, Z, x1, y + 0.01, Z + d], "paint", DECK_C, "near", collide=False)
            if self.style == "basalt":
                # Recessed look: a solid stone parapet between the frame's columns.
                k.box([x0, y, Z + d - 0.25, x1, y + rail_h, Z + d], sm, st, "shell")
                k.box([x0 - 0.0, y + rail_h - 0.06, Z + d - 0.3, x1, y + rail_h + 0.02, Z + d + 0.02], "paint", BRONZE,
                      "shell", collide=False)
                for xe in (x0, x1 - 0.25):
                    k.box([xe, y, Z, xe + 0.25, y + rail_h, Z + d - 0.25], sm, st, "shell")
                # The fins stand behind the parapet's face and on its top: run through it to the
                # slab's edge, their faces and the parapet's were one plane (z-fighting).
                for xf in (-4.5, 4.5):
                    k.box([xf - 0.12, y, Z, xf + 0.12, y + rail_h, Z + d - 0.25], sm, st, "shell")
                    k.box([xf - 0.12, y + rail_h, Z, xf + 0.12, y + STOREY - FL, Z + d], sm, st, "shell")
            else:
                balustrade([x0, y, Z + d - 0.06, x1, y + rail_h, Z + d])
                k.box([x0, y + rail_h - 0.05, Z + d - 0.08, x1, y + rail_h + 0.02, Z + d + 0.02], "paint", RAIL_C,
                      "shell", collide=False)
                # Planters at the front (cover, and the tower's green stripes).
                for xc in (-11.0, -6.6, 6.6, 11.0):
                    k.box([xc - 1.2, y, Z + d - 0.75, xc + 1.2, y + 0.75, Z + d - 0.08], "castconcrete", PLANTER,
                          "shell")
                    k.box([xc - 1.1, y + 0.75, Z + d - 0.7, xc + 1.1, y + 1.2, Z + d - 0.12], "paint", PLANT, "shell",
                          collide=False)
                # The fins stop behind the glass: run out to the slab's edge, their ends were in
                # the glass's plane and flickered up the tower (owner, 2026-12-05: "the new
                # apartments have flimmer").
                for xf in (-4.5, 4.5):
                    k.box([xf - 0.08, y, Z, xf + 0.08, y + 2.6, Z + d - 0.1], "paint", WHITE, "shell")
        for side, sg in (("w", -1), ("e", 1)):
            if side not in B:
                continue
            d = B[side]
            xa, xb = sorted((sg * X, sg * (X + d)))
            k.box([xa, y0, -Z + 1.2, xb, y, Z], sm, st, "shell")
            k.box([xa, y - 0.005, -Z + 1.2, xb, y + 0.01, Z], "paint", DECK_C, "near", collide=False)
            xr = (xb - 0.06, xb) if sg > 0 else (xa, xa + 0.06)
            # The side's glass runs between the end's and the front's, and its rail stops at the
            # front's: drawn into each other at the corners, two panes and two rails in one place
            # flickered (owner, 2026-12-05: "flicker on the rooftops eages as the glass rail").
            zf = Z + B["s"] - 0.13 if "s" in B else Z
            balustrade([xr[0], y, -Z + 1.33, xr[1], y + rail_h, zf])
            k.box([xr[0], y, zf, xr[1], y + rail_h, Z + B.get("s", 0.0)], "paint", RAIL_C, "shell", visible=False)
            balustrade([xa, y, -Z + 1.2, xb, y + rail_h, -Z + 1.26])
            k.box([xr[0] - 0.02, y + rail_h - 0.05, -Z + 1.2, xr[1] + 0.02, y + rail_h + 0.02,
                   Z + B["s"] - 0.08 if "s" in B else Z], "paint", RAIL_C, "shell", collide=False)
            # Privacy fins between the flats' terraces (in line with the bedroom partitions).
            # (Behind the side's glass, as the front's: above.)
            k.box([xa + (0 if sg > 0 else 0.1), y, -3.08, xb - (0.1 if sg > 0 else 0), y + 2.6, -2.92], "paint", WHITE,
                  "shell")

    # ---------------------------------------------------------------- the far LOD
    def far_box(self, y0, y1, extra=0.0):
        fm, ft = self.S["wall"]
        b = self.S["balcony"] or {}
        x0 = -X - b.get("w", 0.0) - extra
        x1 = X + b.get("e", 0.0) + extra
        z1 = Z + b.get("s", 0.0) + extra
        self.far.box([x0, y0, -Z - extra, x1, y1, z1], "paint", self.S["frame"][1] if self.style != "spire" else lin("39444c"),
                     "far", collide=False)

    # ---------------------------------------------------------------- the models
    def floor_model(self):
        k = self.k
        y, top = FL, STOREY
        sm, st = self.S["slab"]
        self.slab(-X, -Z, X, Z, 0, FL, [STAIR_HOLE, SHAFT_HOLE], sm, st, "shell")
        # The floor's finish open over the stair well and the shaft, as the slab under it (owner,
        # 2026-12-05: drawn whole, it was a floor over the flight coming up from below that
        # nobody could stand on, "a block on every level at the stairs … its walkthru", and a
        # floor that swept through the lift's cab at every level it passed).
        self.slab(-X + T, -Z + T, X - T, Z - T, FL - 0.005, FL + 0.003, [STAIR_HOLE, SHAFT_HOLE], "paint",
                  lin("cfc9bd"), "near", collide=False)
        self.ceiling(top)
        doors = [("s", -8.6, 2.0), ("s", 8.6, 2.0), ("s", 0.0, 2.0)] if self.S["balcony"] else []
        if self.S["balcony"] and "w" in self.S["balcony"]:
            doors += [("w", 3.0, 1.6), ("e", 3.0, 1.6)]
        self.skin(y, top, doors)
        self.terraces(y)
        self.core(y, up=True, below=True, cab=False)
        for x in (CORE["x0"], CORE["x1"] - T):
            self.wall("z", x, CORE["z1"], Z - T, y, top, T, "paint", INT_WARM, (), whole=None)
        self.apartment(y, -1)
        self.apartment(y, 1)
        self.entrances = [
            *[{"x": r3(s * (CORE["x1"] - T / 2)), "z": APT_DOOR_Z, "y0": FL, "y1": r3(FL + 2.2), "along": "z", "width": 1.0}
              for s in (-1, 1)],
            *[{"x": r3(s * 10.2), "z": -3.0, "y0": FL, "y1": r3(FL + 2.2), "along": "x", "width": 1.0} for s in (-1, 1)],
            *[{"x": r3(s * (7.6 + IT / 2)), "z": -5.9, "y0": FL, "y1": r3(FL + 2.2), "along": "z", "width": 1.0}
              for s in (-1, 1)],
        ]
        self.rooms = self.rooms_floor()
        self.lift = None
        self.far_box(0, STOREY)
        return self

    def lobby_model(self):
        k = self.k
        y, top = FL, STOREY
        sm, st = self.S["slab"]
        # The plinth (its well and shaft open: the stair and the lift start here), steps up.
        k.box([-X - 0.6, 0, -Z - 0.6, X + 0.6, FL, Z + 4.0], "castconcrete", lin("b9b4aa"), "shell")
        k.box([-4.0, 0, Z + 4.0, 4.0, 0.15, Z + 4.6], "castconcrete", lin("b9b4aa"), "shell")
        # (Open over the shaft: the cab's own floor is there, at the same height.)
        self.slab(-X + T, -Z + T, X - T, Z - T, FL - 0.005, FL + 0.01, [SHAFT_HOLE], "polished", MARBLE, "near",
                  collide=False)
        self.ceiling(top)
        self.skin(y, top, [("s", 0.0, 2.0), ("w", 4.0, 1.6), ("e", 4.0, 1.6)], sill=0.4, head=3.1)
        self.core(y, up=True, below=False, lounge=False, side_doors=False, cab=True)
        # A deep canopy over the entrance on two posts; the name band over it.
        fm, ft = self.S["frame"]
        k.box([-5.5, 3.25, Z, 5.5, 3.5, Z + 4.6], "paint", DARK, "shell")
        self.light(-5.2, Z + 0.3, 5.2, Z + 4.3, 3.28)
        for xp in (-5.0, 5.0):
            k.box([xp - 0.14, FL, Z + 4.2, xp + 0.14, 3.25, Z + 4.48], fm, ft, "shell")
        k.box([-4.0, 3.5, Z + 4.6, 4.0, 3.9, Z + 4.68], "paint", BRONZE, "shell", collide=False)
        for xc in (-8.5, 8.5):
            for zc in (-4.0, 4.0):
                k.box([xc - 0.3, y, zc - 0.3, xc + 0.3, top, zc + 0.3], "paint", WHITE, "near")
        for xc, zc in ((-8.5, 1.0), (8.5, 1.0), (0.0, 6.0)):
            self.light(xc - 1.5, zc - 1.5, xc + 1.5, zc + 1.5, top)
        # Planters either side of the steps (cover on the forecourt).
        for xc in (-8.0, 8.0):
            k.box([xc - 2.0, FL, Z + 1.6, xc + 2.0, FL + 0.7, Z + 3.0], "castconcrete", PLANTER, "shell")
            k.box([xc - 1.85, FL + 0.7, Z + 1.75, xc + 1.85, FL + 1.2, Z + 2.85], "paint", PLANT, "shell", collide=False)
        self.entrances = [
            # (As wide as its opening, the skin's 2 m: 1.8 left a 10 cm slot down either side of
            # the door, owner 2026-12-05: "gap at the door new sky apartment".)
            {"x": 0.0, "z": r3(Z - T / 2), "y0": FL, "y1": r3(FL + 2.5), "along": "x", "width": 2.0},
            {"x": r3(-X + T / 2), "z": 4.0, "y0": FL, "y1": r3(FL + 2.5), "along": "z", "width": 1.6},
            {"x": r3(X - T / 2), "z": 4.0, "y0": FL, "y1": r3(FL + 2.5), "along": "z", "width": 1.6},
        ]
        self.aprons = [[0.0, r3(Z + 4.9)], [r3(-X - 1.6), 4.0], [r3(X + 1.6), 4.0]]
        self.rooms = [
            {"kind": "lobby", "side": -1, "y": FL, "box": [-X + T, CORE["x0"], -Z + T, Z - T]},
            {"kind": "lobby-lounge", "side": 1, "y": FL, "box": [CORE["x1"], X - T, -Z + T, Z - T]},
            {"kind": "lobby-front", "side": 0, "y": FL, "box": [CORE["x0"], CORE["x1"], CORE["z1"], Z - T]},
        ]
        self.lift = {"y": FL}
        self.far.box([-X, 0, -Z, X, STOREY, Z], "paint", lin("2c3a44"), "far", collide=False)
        return self

    def roof_model(self):
        k = self.k
        y = FL
        sm, st = self.S["slab"]
        b = self.S["balcony"] or {}
        rx0, rx1, rz1 = -X - b.get("w", 0.0), X + b.get("e", 0.0), Z + b.get("s", 0.0)
        # The slab, the stair well and the shaft open through it (the cab stands on the shaft's
        # collision at the top stop, as condo-roof's).
        self.slab(rx0, -Z, rx1, rz1, 0, FL, [STAIR_HOLE, SHAFT_HOLE], sm, st, "shell")
        k.box([SHAFT_HOLE[0], FL - 0.3, SHAFT_HOLE[1], SHAFT_HOLE[2], FL, SHAFT_HOLE[3]], sm, st, "shell",
              visible=False)
        deck_m, deck_t = ("deck", lin("a08a6e")) if self.style == "terrace" else ("castconcrete", lin("8d8a84"))
        self.slab(rx0 + 0.3, -Z + 0.3, rx1 - 0.3, rz1 - 0.3, FL - 0.005, FL + 0.01, [STAIR_HOLE, SHAFT_HOLE,
                                                                                         (CORE["x0"], -Z, CORE["x1"], 0.0)],
                  deck_m, deck_t, "shell", collide=False)
        # The core's roof house: the stair arrives in it, the lift's top stop; its door south.
        hx0, hx1, hz0, hz1 = CORE["x0"], CORE["x1"], -Z, 0.0
        htop = y + 3.2
        wm, wt = self.S["frame"] if self.style != "spire" else ("paint", lin("3a3f44"))
        self.wall("z", hx0, hz0, hz1, y, htop, T, wm, wt, (), inward=1)
        self.wall("z", hx1 - T, hz0, hz1, y, htop, T, wm, wt, (), inward=1)
        self.wall("x", hz0, hx0 + T, hx1 - T, y, htop, T, wm, wt, (), inward=1)
        self.wall("x", hz1 - T, hx0 + T, hx1 - T, y, htop, T, wm, wt, [(-0.8, 0.8, y, y + 2.3, "open")], inward=1)
        k.box([hx0 - 0.25, htop, hz0 - 0.25, hx1 + 0.25, htop + 0.3, hz1 + 0.25], "paint", DARK, "shell")
        self.slab(hx0 + T, hz0 + T, hx1 - T, hz1 - T, htop - 0.01, htop, [], "paint", CEIL, "near", collide=False)
        self.core(y, up=False, below=True, lounge=False, side_doors=False, cab=True, sides=False)
        self.ways.append(("house", -0.8, 0.8, y + 2.3))
        # The parapet: 0.5 m of solid, glass on it to 1.15 m (solid for players).
        P = 1.15
        pm, pt = (sm, st)
        for bb in ([rx0, y, rz1 - 0.25, rx1, y + 0.5, rz1], [rx0, y, -Z, rx1, y + 0.5, -Z + 0.25],
                   [rx0, y, -Z + 0.25, rx0 + 0.25, y + 0.5, rz1 - 0.25], [rx1 - 0.25, y, -Z + 0.25, rx1, y + 0.5, rz1 - 0.25]):
            k.box(bb, pm, pt, "shell")
        # The sides' glass runs between the front's and the back's, and a rail caps all four
        # (owner, 2026-12-05: "flicker on the rooftops eages as the glass rail": the four panes
        # crossed at the corners, two sheets of glass in one place, and three had no cap).
        for bb, glass in (([rx0, y + 0.5, rz1 - 0.15, rx1, y + P, rz1 - 0.1], None),
                          ([rx0, y + 0.5, -Z + 0.1, rx1, y + P, -Z + 0.15], None),
                          ([rx0 + 0.1, y + 0.5, -Z, rx0 + 0.15, y + P, rz1], (-Z + 0.225, rz1 - 0.225)),
                          ([rx1 - 0.15, y + 0.5, -Z, rx1 - 0.1, y + P, rz1], (-Z + 0.225, rz1 - 0.225))):
            g = guard_glass(bb)
            if glass:
                g[2], g[5] = glass
            # The glass stands in the parapet's top, not on it: its foot and the parapet's top were
            # one plane, and the line between them flickered (owner, 2026-12-06: "still flimmer at
            # new built sky rooftops", along the black parapet under the glass).
            g[1] -= 0.03
            k.box(g, "glass", lin("9fb6c0"), "shell", collide=False)
            k.box(bb, "paint", RAIL_C, "shell", visible=False)
        for cap in ([rx0 - 0.06, y + P - 0.04, rz1 - 0.2, rx1 + 0.06, y + P + 0.03, rz1 - 0.05],
                    [rx0 - 0.06, y + P - 0.04, -Z + 0.05, rx1 + 0.06, y + P + 0.03, -Z + 0.2],
                    [rx0 + 0.05, y + P - 0.04, -Z + 0.2, rx0 + 0.2, y + P + 0.03, rz1 - 0.2],
                    [rx1 - 0.2, y + P - 0.04, -Z + 0.2, rx1 - 0.05, y + P + 0.03, rz1 - 0.2]):
            k.box(cap, "paint", RAIL_C, "shell", collide=False)
        if self.style == "spire":
            self.spire_crown(y, rx0, rx1, rz1)
        elif self.style == "terrace":
            self.terrace_garden(y, rx0, rx1, rz1)
        else:
            self.basalt_bar(y, rx0, rx1, rz1)
        self.entrances = [{"x": 0.0, "z": r3(hz1 - T / 2), "y0": FL, "y1": r3(FL + 2.3), "along": "x", "width": 1.6}]
        self.rooms = [{"kind": "roof-deck", "side": 0, "y": FL, "box": [r3(rx0 + 0.5), r3(rx1 - 0.5), 0.5, r3(rz1 - 0.5)]}]
        self.lift = {"y": FL}
        self.far.box([rx0, 0, -Z, rx1, FL + P, rz1], "paint", st, "far", collide=False)
        self.far.box([hx0, FL, hz0, hx1, htop + 0.3, hz1], "paint", wt, "far", collide=False)
        return self

    # ---------------------------------------------------------------- the roofs' own parts
    def spire_crown(self, y, rx0, rx1, rz1):
        """A lattice crown over the north half (bronze fins 9 m tall on a ring), open to the south
        and the sides where the zip-lines leave; plant boxes as cover on the deck."""
        k = self.k
        fm, ft = self.S["frame"]
        H = 9.0
        z0, z1 = -Z, -1.0
        for xa in [rx0 + i * (rx1 - rx0) / 12 for i in range(13)]:
            xa = min(max(xa, rx0 + 0.1), rx1 - 0.1)
            k.box([xa - 0.1, y, z0, xa + 0.1, y + H, z0 + 0.6], fm, ft, "shell")
        for za in [z0 + 0.6 + i * (z1 - z0 - 0.6) / 4 for i in range(1, 5)]:
            for xa in (rx0 + 0.1, rx1 - 0.1):
                k.box([xa - 0.1, y, za - 0.1, xa + 0.1, y + H, za + 0.1], fm, ft, "shell")
        for yy in (y + 4.5, y + H - 0.4):
            k.box([rx0, yy, z0, rx1, yy + 0.4, z0 + 0.6], fm, ft, "shell", collide=False)
            for xa in (rx0, rx1 - 0.2):
                k.box([xa, yy, z0 + 0.6, xa + 0.2, yy + 0.4, z1], fm, ft, "shell", collide=False)
        # A beacon mast on the roof house.
        k.box([-0.15, y + 3.5, -6.15, 0.15, y + 14.0, -5.85], "paint", STEEL, "shell", collide=False)
        k.box([-0.3, y + 14.0, -6.3, 0.3, y + 14.4, -5.7], "paint", lin("c0392b"), "shell", collide=False)
        # Plant and cover on the deck (clear of the zip-lines' stands: east and south-west).
        for bb in ([-11.5, y, -9.5, -7.5, y + 1.8, -6.0], [7.5, y, -9.5, 11.5, y + 1.8, -6.0],
                   [-2.5, y, 4.0, 2.5, y + 1.2, 6.0]):
            k.box(bb, "paint", STEEL, "shell")
        self.far.box([rx0, FL, -Z, rx1, FL + H, -Z + 0.6], "paint", ft, "far", collide=False)

    def terrace_garden(self, y, rx0, rx1, rz1):
        """A garden roof: lawns in raised beds, a pergola over a seating deck, trees in tubs."""
        k = self.k
        # (The west half is the zip-lines': the landing from the Spire and the start to tower A.)
        for bb in ([-12.5, -10.2, -7.0, -8.2], [8.0, -8.5, 12.5, 2.0]):
            x0, z0, x1, z1 = bb
            k.box([x0, y, z0, x1, y + 0.55, z1], "castconcrete", PLANTER, "shell")
            k.box([x0 + 0.15, y + 0.55, z0 + 0.15, x1 - 0.15, y + 0.6, z1 - 0.15], "paint", PLANT, "shell",
                  collide=False)
        # The pergola over the south deck (posts and slats; the posts collide).
        px0, px1, pz0, pz1 = -6.0, 6.0, 5.0, 11.5
        for xp in (px0, px1):
            for zp in (pz0, pz1):
                k.box([xp - 0.12, y, zp - 0.12, xp + 0.12, y + 2.8, zp + 0.12], "paint", WHITE, "shell")
        for xa in [px0 + i * (px1 - px0) / 16 for i in range(17)]:
            k.box([xa - 0.04, y + 2.6, pz0 - 0.2, xa + 0.04, y + 2.8, pz1 + 0.2], "paint", WHITE, "shell",
                  collide=False)
        for zp in (pz0, pz1):
            k.box([px0 - 0.3, y + 2.8, zp - 0.1, px1 + 0.3, y + 3.0, zp + 0.1], "paint", WHITE, "shell", collide=False)
        for xc, zc in ((-9.5, 11.6), (-10.5, 2.5), (10.5, 9.5)):
            k.cyl(xc, zc, 0.6, y, y + 0.7, "castconcrete", PLANTER, "shell", seg=10)
            k.cyl(xc, zc, 0.12, y + 0.7, y + 2.2, "paint", lin("5a4632"), "shell", seg=6, collide=False)
            k.cyl(xc, zc, 1.1, y + 2.0, y + 3.4, "paint", PLANT, "shell", seg=8, collide=False)

    def basalt_bar(self, y, rx0, rx1, rz1):
        """A roof bar: a counter under a dark canopy on the west, stools, planters (the east half is
        the zip-lines': the landing from the Spire and the start to tower B)."""
        k = self.k
        fm, ft = self.S["frame"]
        cx0, cx1, cz0, cz1 = -12.4, -5.5, -9.0, 1.5
        for xp in (cx0, cx1):
            for zp in (cz0, cz1):
                k.box([xp - 0.15, y, zp - 0.15, xp + 0.15, y + 3.0, zp + 0.15], fm, ft, "shell")
        k.box([cx0 - 0.4, y + 3.0, cz0 - 0.4, cx1 + 0.3, y + 3.3, cz1 + 0.4], "paint", DARK, "shell")
        self.light(cx0, cz0, cx1, cz1, y + 3.0)
        k.box([cx1 - 1.9, y, cz0 + 1.0, cx1 - 1.2, y + 1.1, cz1 - 1.0], "castconcrete", ft, "shell")
        k.box([cx1 - 2.0, y + 1.1, cz0 + 0.9, cx1 - 1.1, y + 1.16, cz1 - 0.9], "paint", BRONZE, "shell", collide=False)
        for zc in [cz0 + 1.6 + i * 1.2 for i in range(7)]:
            k.cyl(cx1 - 0.5, zc, 0.2, y, y + 0.75, "paint", BRONZE, "near", seg=8, collide=False)
        for bb in ([-12.5, y, 3.5, -9.5, y + 0.9, 10.0], [-3.0, y, 8.5, 3.0, y + 0.9, 10.0], [4.5, y, 9.0, 8.5, y + 0.9, 10.5]):
            k.box(bb, "castconcrete", PLANTER, "shell")
            k.box([bb[0] + 0.15, bb[4], bb[2] + 0.15, bb[3] - 0.15, bb[4] + 0.45, bb[5] - 0.15], "paint", PLANT, "shell",
                  collide=False)

    # ---------------------------------------------------------------- the audit (audit.py)
    def audit_points(self):
        pts = []
        for i in range(9):
            for j in range(7):
                x = -X + T + 0.6 + (2 * X - 2 * T - 1.2) * (i + 0.5) / 9 + 0.0123
                z = -Z + T + 0.6 + (2 * Z - 2 * T - 1.2) * (j + 0.5) / 7 + 0.0217
                if self.kind == "roof" and not (CORE["x0"] < x < CORE["x1"] and z < 0):
                    continue
                for yy in (FL + 1.0071, STOREY - 0.6071) if self.kind != "roof" else (FL + 1.0071,):
                    pts.append((x, yy, z))
        return pts

    def way_out(self, o, d):
        """Whether a ray from o along d that gets out leaves by a doorway, or up or down through
        the stair well or the shaft (the storeys above and below are other models), and where."""
        if self.kind == "roof":
            box = ((CORE["x0"], CORE["x1"]), (0.0, FL + 3.2), (-Z, 0.0))
        else:
            box = ((-X, X), (0.0, STOREY), (-Z, Z))
        best = None
        for k in range(3):
            if abs(d[k]) < 1e-9:
                continue
            lo, hi = box[k]
            t = ((hi if d[k] > 0 else lo) - o[k]) / d[k]
            if best is None or t < best[0]:
                best = (t, k)
        t, k = best
        p = tuple(o[i] + d[i] * t for i in range(3))
        x, y, z = p
        if k == 1:
            holes = [SHAFT_HOLE] + ([STAIR_HOLE] if (self.kind != "lobby" or d[1] > 0) else [])
            if self.kind == "roof" and d[1] > 0:
                holes = []
            return any(h[0] - 0.03 <= x <= h[2] + 0.03 and h[1] - 0.03 <= z <= h[3] + 0.03 for h in holes), p
        for face, a0, a1, head in self.ways:
            if y > head + 0.03:
                continue
            if face == "house" and k == 2 and d[2] > 0 and a0 - 0.03 <= x <= a1 + 0.03:
                return True, p
            if face in ("s", "n") and k == 2 and (d[2] > 0) == (face == "s") and a0 - 0.03 <= x <= a1 + 0.03:
                return True, p
            if face in ("w", "e") and k == 0 and (d[0] > 0) == (face == "e") and a0 - 0.03 <= z <= a1 + 0.03:
                return True, p
        return False, p

    def build(self):
        return {"floor": self.floor_model, "lobby": self.lobby_model, "roof": self.roof_model}[self.kind]()


def plan_entries():
    """The storeys' entries for src/lib/fps/br/skyline-plan.json (rooms, lift stop; their glass
    is the window panes' list, glass_panes.mjs, so no panes here)."""
    out = {}
    for style in STYLES:
        for kind in ("lobby", "floor", "roof"):
            S = Storey(style, kind).build()
            out[f"sky-{style}-{kind}"] = {"rooms": S.rooms, "panes": [], "lift": S.lift}
    return out


if __name__ == "__main__":
    # python3 art/blender/br/towns/skytower.py --plan: merge the storeys into skyline-plan.json.
    import json
    import sys

    if "--plan" in sys.argv:
        path = "src/lib/fps/br/skyline-plan.json"
        plan = json.load(open(path))
        plan["models"].update(plan_entries())
        with open(path, "w") as f:
            json.dump(plan, f, separators=(",", ":"))
            f.write("\n")
        print(", ".join(f"{k}: {len(v['rooms'])} rooms, lift {v['lift']}" for k, v in plan_entries().items()))
