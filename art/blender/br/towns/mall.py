"""
La Shopping (owner, 2026-11-29: "Critical southgate the mini town at downtown needs to be fixed.
remove big white emty building and the sketch 3D houses and build a big shopping center instead
with multible floors and roof-top, garage and some other buildings outside and rename south-gate
to La shopping"; "make sure the shopping mall is a fun location, big like dubai mal. ensure no
gaps and issues with the build. ensure the optimizations for lagg like the rest of the
buildings").

Two buildings in the town kit's parts (townkit.Kit: boxes, polygons, flights, LOD classes and
collision boxes), written as build_towns.py writes the designs, so build_towns.mjs publishes them
the same way:

  la-shopping-mall    116 × 70 m, three storeys (5.0, 4.5, 4.5 m) and a roof top. A mall street
                      the length of the building, 16 m wide, its upper floors open over it to a
                      glass lantern: galleries along both sides, two bridges across, and near each
                      end a double flight up through the void. Shops along both sides of the street
                      on every floor (52: a glass front, a door, a coloured fascia with its sign
                      board, a counter, a stock room), a department store at each end on all three
                      floors, the main entrances in the middle of the long sides under a glass
                      front three storeys high, a door into each store at the ends, the name on
                      both fronts in letters 2.5 m tall. The stores' stairs go on up to the roof: a
                      deck round the lantern, with planters, pergolas and benches.
  la-shopping-garage  60 × 40 m, a ground level and three decks, the top one open to the sky,
                      ramps between them along one side (10 %: a car drives them), a stair at each
                      end, open sides behind parapets, columns on an 8 m grid, bays marked.

Pivot at the footprint's middle, front +z (the mall's main entrance; the garage's ramps' side).
As the houses: walls collide as horizontal bands round their openings, the near LOD has the
rooms, stairs and rails, the middle one the shell with its openings dark, the far one a few
boxes; every flight's and ramp's collision is the kit's 5 cm slices.
"""
from townkit import GLASS, Kit, flight_len, r3


def lin(h):
    """sRGB hex to linear (the tints are linear)."""
    h = h.lstrip("#")
    return tuple(round((int(h[i:i + 2], 16) / 255) ** 2.2, 3) for i in (0, 2, 4))


FACADE = lin("ece6da")       # the mall's warm white render
FACADE_2 = lin("c9b79a")     # its stone bands and cornice
BRONZE = lin("6a5238")       # the canopy, the lantern's frame
DARK = lin("2b2d30")
DARK_GLASS = lin("2c3a44")
RAIL = lin("8c9196")         # brushed steel
TILE = lin("e6e1d6")         # the street's polished floor
INT = (0.9, 0.88, 0.84)
FLO = (0.6, 0.5, 0.4)
SHOP_TINTS = [lin(h) for h in ("c0392b", "1f6fb2", "2e8b57", "d4a017", "7d3c98", "e67e22", "16a085", "34495e",
                                "b03a6c", "5d6d7e", "a04000", "117a65")]
LETTERS = lin("f4d27a")
PLANT = lin("4f7a3a")
PLANTER = lin("8a7a66")
CONCRETE = lin("a9a59c")
DECK = lin("b4afa5")
PARAPET_C = lin("c2bdb2")
LINE = lin("e8e4d8")
YELLOW = lin("d9b02a")
BLUE = lin("2a6fdb")
WHITE_SIGN = lin("f2f2ee")

# A 5 × 7 font for the name on the fronts.
FONT = {
    "L": ["X....", "X....", "X....", "X....", "X....", "X....", "XXXXX"],
    "A": [".XXX.", "X...X", "X...X", "XXXXX", "X...X", "X...X", "X...X"],
    "S": [".XXXX", "X....", "X....", ".XXX.", "....X", "....X", "XXXX."],
    "H": ["X...X", "X...X", "X...X", "XXXXX", "X...X", "X...X", "X...X"],
    "O": [".XXX.", "X...X", "X...X", "X...X", "X...X", "X...X", ".XXX."],
    "P": ["XXXX.", "X...X", "X...X", "XXXX.", "X....", "X....", "X...."],
    "I": ["XXXXX", "..X..", "..X..", "..X..", "..X..", "..X..", "XXXXX"],
    "N": ["X...X", "XX..X", "X.X.X", "X..XX", "X...X", "X...X", "X...X"],
    "G": [".XXXX", "X....", "X....", "X.XXX", "X...X", "X...X", ".XXXX"],
    " ": ["....."] * 7,
}


def text_runs(word):
    """A word's lit cells merged into horizontal runs: (column, row from the top, length), and
    its width in cells."""
    runs = []
    col = 0
    for ch in word:
        for r, line in enumerate(FONT[ch]):
            c = 0
            while c < 5:
                if line[c] == "X":
                    s = c
                    while c < 5 and line[c] == "X":
                        c += 1
                    runs.append((col + s, r, c - s))
                else:
                    c += 1
        col += 6
    return runs, col - 1


def rect_minus(rects, hole):
    """Rectangles (x0, z0, x1, z1) with a rectangle cut out of them."""
    hx0, hz0, hx1, hz1 = hole
    out = []
    for x0, z0, x1, z1 in rects:
        if hx1 <= x0 or hx0 >= x1 or hz1 <= z0 or hz0 >= z1:
            out.append((x0, z0, x1, z1))
            continue
        if hz0 > z0:
            out.append((x0, z0, x1, hz0))
        if hz1 < z1:
            out.append((x0, hz1, x1, z1))
        a, b = max(z0, hz0), min(z1, hz1)
        if hx0 > x0:
            out.append((x0, a, hx0, b))
        if hx1 < x1:
            out.append((hx1, a, x1, b))
    return [r for r in out if r[2] - r[0] > 1e-3 and r[3] - r[1] > 1e-3]


def rect_and(rects, keep):
    """Rectangles clipped to a rectangle."""
    kx0, kz0, kx1, kz1 = keep
    out = []
    for x0, z0, x1, z1 in rects:
        a = (max(x0, kx0), max(z0, kz0), min(x1, kx1), min(z1, kz1))
        if a[2] - a[0] > 1e-3 and a[3] - a[1] > 1e-3:
            out.append(a)
    return out


def spans_minus(spans, cut):
    """Intervals (a0, a1) with (c0, c1) cut out."""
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
    return [s for s in out if s[1] - s[0] > 1e-3]


class Base:
    """What build_towns.py reads off a building: the kit, the far kit, entrances, aprons, routes."""

    def __init__(self):
        self.k = Kit()
        self.far = Kit()
        self.entrances = []
        self.aprons = []
        self.routes = []
        self.floors = 1

    def wall(self, axis, plane, a0, a1, y0, y1, t, m, tint, openings=(), inward=1, whole="mid"):
        """A wall along x (in the plane z = plane) or z (x = plane), from a0 to a1 and y0 to y1,
        `t` thick toward `inward`, with openings (a0, a1, y0, y1, fill): fill "open" (nothing),
        "glass" (a pane in the near LOD: glass_panes.mjs makes it breakable glass) or "dark". The
        near LOD has the wall round its openings, colliding in bands (whole runs between the
        openings, the parts over and under them); the middle LOD (`whole`) the wall whole, its
        openings dark panes just proud of both faces."""
        k = self.k
        c0, c1 = sorted((plane, plane + t * inward))

        def B(pa, pb, ya, yb, cc0=c0, cc1=c1):
            return [pa, ya, cc0, pb, yb, cc1] if axis == "x" else [cc0, ya, pa, cc1, yb, pb]

        ops = sorted((min(o[0], o[1]), max(o[0], o[1]), o[2], o[3], o[4]) for o in openings)
        # Along the wall, between every opening's edges: the wall's solid heights there (what no
        # opening over that stretch takes; openings may overlap, a doorway under a glass front).
        cuts = sorted({a0, a1, *[q for o in ops for q in (o[0], o[1]) if a0 < q < a1]})
        for pa, pb in zip(cuts, cuts[1:]):
            mid_a = (pa + pb) / 2
            solid = [(y0, y1)]
            for o in ops:
                if o[0] <= mid_a <= o[1]:
                    solid = spans_minus(solid, (o[2], o[3]))
            for ya, yb in solid:
                k.box(B(pa, pb, ya, yb), m, tint, "near")
        for oa, ob, oy0, oy1, fill in ops:
            mid = (c0 + c1) / 2
            if fill == "glass":
                k.box(B(oa, ob, oy0, oy1, mid - 0.03, mid + 0.03), "glass", GLASS, "near", collide=False)
            elif fill == "dark":
                k.box(B(oa, ob, oy0, oy1, mid - 0.05, mid + 0.05), "paint", DARK, "near")
        if whole:
            k.box(B(a0, a1, y0, y1), m, tint, whole, collide=False)
            for oa, ob, oy0, oy1, fill in ops:
                for f in (c0 - 0.02, c1 + 0.02):
                    k.box(B(oa, ob, oy0, oy1, f - 0.005, f + 0.005), "paint", DARK_GLASS if fill == "glass" else DARK,
                          whole, collide=False)

    def rail(self, axis, at, a0, a1, y, tint=RAIL, h=1.05):
        """A steel railing along x (at z = at) or z (at x = at): posts every 1.5 m, a top and a
        bottom rail (drawn, near), colliding as one slab 1.05 m tall."""
        if a1 - a0 < 0.05:
            return
        k = self.k

        def B(pa, pb, ya, yb, w):
            return [pa, ya, at - w, pb, yb, at + w] if axis == "x" else [at - w, ya, pa, at + w, yb, pb]

        k.box(B(a0, a1, y, y + h, 0.04), "paint", tint, "near", visible=False)
        k.box(B(a0, a1, y + h - 0.06, y + h, 0.04), "paint", tint, "near", collide=False)
        k.box(B(a0, a1, y + 0.1, y + 0.16, 0.025), "paint", tint, "near", collide=False)
        n = max(1, round((a1 - a0) / 1.5))
        for i in range(n + 1):
            p = min(max(a0 + (a1 - a0) * i / n, a0 + 0.03), a1 - 0.03)
            k.box(B(p - 0.03, p + 0.03, y, y + h, 0.03), "paint", tint, "near", collide=False)

    def flight(self, axis, a0, a1, c0, c1, y, rise, m, tint, guards=(True, True)):
        """A flight (the kit's treads and 5 cm collision ramp) with a sloped handrail and a guard
        (collision: a stack of short slabs under the rail) along each open side."""
        k = self.k
        k.flight(axis, a0, a1, c0, c1, y, rise, m, tint, "near")
        for c, g in ((c0 - 0.04, guards[0]), (c1 + 0.04, guards[1])):
            if not g:
                continue
            if axis == "x":
                k.beam((a0, y + 0.95, c), (a1, y + rise + 0.95, c), 0.05, 0.06, "paint", RAIL)
            else:
                k.beam((c, y + 0.95, a0), (c, y + rise + 0.95, a1), 0.05, 0.06, "paint", RAIL)
            n = max(2, int(abs(a1 - a0) / 0.9))
            for i in range(n):
                pa = a0 + (a1 - a0) * i / n
                pb = a0 + (a1 - a0) * (i + 1) / n
                ya = y + rise * i / n
                yb = y + rise * (i + 1) / n
                lo, hi = min(pa, pb), max(pa, pb)
                b = [lo, ya, c - 0.03, hi, yb + 1.0, c + 0.03] if axis == "x" else [c - 0.03, ya, lo, c + 0.03, yb + 1.0, hi]
                k.box(b, "paint", RAIL, "near", visible=False)

    def letters(self, word, x_mid, y_top, z_face, cell, depth, tint, face):
        """Block letters on a front (the plane z = z_face, standing out toward `face`), read from
        that side; drawn in the near and middle LODs."""
        runs, cols = text_runs(word)
        width = cols * cell
        z0, z1 = sorted((z_face, z_face + face * depth))
        for c, r, n in runs:
            xa = x_mid - width / 2 + c * cell if face > 0 else x_mid + width / 2 - (c + n) * cell
            self.k.box([xa, y_top - (r + 1) * cell, z0, xa + n * cell, y_top - r * cell, z1], "paint", tint, "shell",
                       collide=False)

    def planter(self, x0, z0, x1, z1, y):
        self.k.box([x0, y, z0, x1, y + 0.6, z1], "castconcrete", PLANTER, "shell")
        self.k.box([x0 + 0.12, y + 0.6, z0 + 0.12, x1 - 0.12, y + 1.25, z1 - 0.12], "paint", PLANT, "shell",
                   collide=False)


# ====================================================================================== THE MALL
W, D = 116.0, 70.0
X0, X1, Z0, Z1 = -W / 2, W / 2, -D / 2, D / 2
WT = 0.3
IX0, IX1, IZ0, IZ1 = X0 + WT, X1 - WT, Z0 + WT, Z1 - WT    # the inside faces of the outside walls
BASE = 0.3
H = [5.0, 4.5, 4.5]
F = [BASE, BASE + H[0], BASE + H[0] + H[1]]
ROOF = BASE + sum(H)            # 14.3
SLAB = 0.3
PARAPET = 1.2
STREET = 8.0                    # the mall street: |z| < 8
VOID = 5.0                      # the void over it upstairs: |z| < 5 ...
VOID_X = 43.0                   # ... |x| < 43 (a cross gallery at each end, before the stores)
ANCHOR = 46.0                   # the department stores: |x| > 46
EDGES = [-46.0, -35.5, -25.0, -14.5, -4.0, 4.0, 14.5, 25.0, 35.5, 46.0]
BRIDGES = [(-22.0, -18.0), (18.0, 22.0)]
ENTRY = 4.0                     # the entrance halls: |x| < 4 on the ground floor
STOCK = 27.0                    # the stock rooms' walls: |z| = 27
# The atrium's double flights (east; the west mirrored): G → 1 from x = FOOT along the void's −z
# half, the first landing a bridge, 1 → 2 back along its +z half, the second landing a bridge.
FOOT = 29.0
RUN0, RUN1 = flight_len(H[0]), flight_len(H[1])
LAND = 4.0
# The stores' stairs (east; the west mirrored): x from CX0 to the outside wall, z from CZ0 to CZ1.
CX0, CZ0, CZ1 = 48.2, 25.6, 30.6
LANES = [(CZ0 + 0.3, CZ0 + 2.3), (CZ0 + 2.6, CZ0 + 4.6)]
CFOOT = CX0 + 0.6


def mirror_x(r, s):
    """A rectangle (x0, z0, x1, z1) given for the east side, on side s (1 east, −1 west)."""
    x0, z0, x1, z1 = r
    return (x0, z0, x1, z1) if s > 0 else (-x1, z0, -x0, z1)


class Mall(Base):
    def __init__(self):
        super().__init__()
        self.floors = 3
        self.shop_count = 0

    # ---------------------------------------------------------------- the atrium's stairs
    def landing(self, L, s):
        """The bridge a double flight lands on at floor L (1, 2), on side s."""
        if L == 1:
            a = FOOT + RUN0
            r = (a, -VOID, a + LAND, VOID)
        else:
            a = FOOT + RUN0 - RUN1
            r = (a - LAND, -VOID, a, VOID)
        return mirror_x(r, s)

    def void(self, L):
        """The void over the street at floor L: its rectangles."""
        rects = [(-VOID_X, -VOID, VOID_X, VOID)]
        for b0, b1 in BRIDGES:
            rects = rect_minus(rects, (b0, -VOID, b1, VOID))
        for s in (1, -1):
            rects = rect_minus(rects, self.landing(L, s))
        return rects

    def wells(self, L):
        """The stores' stair wells cut out of floor L (1, 2) or the roof (3)."""
        return [mirror_x((CX0, CZ0, IX1, CZ1), s) for s in (1, -1)]

    # ---------------------------------------------------------------- structure
    def floors_and_roof(self):
        k = self.k
        # The plinth, drawn to 0.28 under the floors' finishes, colliding to 0.3.
        k.box([X0 - 0.4, 0, Z0 - 0.4, X1 + 0.4, BASE - 0.02, Z1 + 0.4], "castconcrete", CONCRETE, "shell", collide=False)
        k.box([X0 - 0.4, 0, Z0 - 0.4, X1 + 0.4, BASE, Z1 + 0.4], "castconcrete", CONCRETE, "shell", visible=False)
        street = [(-ANCHOR + 0.15, -STREET, ANCHOR - 0.15, STREET)]
        halls = [(-ENTRY, STREET, ENTRY, IZ1), (-ENTRY, IZ0, ENTRY, -STREET)]
        for r in street + halls:
            k.box([r[0], BASE - 0.02, r[1], r[2], BASE, r[3]], "polished", TILE, "near", collide=False, skip={"bottom"})
        rest = [(IX0, IZ0, IX1, IZ1)]
        for r in street + halls:
            rest = rect_minus(rest, r)
        for r in rest:
            k.box([r[0], BASE - 0.02, r[1], r[2], BASE, r[3]], "flo", FLO, "near", collide=False, skip={"bottom"})
        # The upper floors: the void and the stores' stair wells open.
        for L in (1, 2):
            y = F[L]
            rects = [(IX0, IZ0, IX1, IZ1)]
            for v in self.void(L):
                rects = rect_minus(rects, v)
            for wl in self.wells(L):
                rects = rect_minus(rects, wl)
            zone = (-ANCHOR, -STREET, ANCHOR, STREET)
            for r in rect_and(rects, zone):
                k.box([r[0], y - SLAB, r[1], r[2], y, r[3]], "polished", TILE, "near")
            for r in rect_minus(rects, zone):
                k.box([r[0], y - SLAB, r[1], r[2], y, r[3]], "flo", FLO, "near")
            self.void_rails(L)
        # The roof: the lantern over the void, the stair houses over the wells.
        rects = [(X0, Z0, X1, Z1)]
        rects = rect_minus(rects, (-VOID_X, -VOID, VOID_X, VOID))
        for wl in self.wells(3):
            rects = rect_minus(rects, wl)
        for r in rects:
            k.box([r[0], ROOF - SLAB, r[1], r[2], ROOF, r[3]], "castconcrete", lin("bdb8ae"), "shell")

    def void_rails(self, L):
        """Rails round the void at floor L: along the galleries' edges, round the bridges and the
        landings, open where a flight meets its landing."""
        y = F[L]
        for v in self.void(L):
            x0, z0, x1, z1 = v
            # Along x: the galleries' edges (|z| = VOID).
            for z in (z0, z1):
                if abs(abs(z) - VOID) < 1e-3:
                    self.rail("x", z - 0.05 if z > 0 else z + 0.05, x0, x1, y)
            # Along z: the void's ends, the bridges' and the landings' sides.
            for x, d in ((x0, 1), (x1, -1)):
                spans = [(z0, z1)]
                for s in (1, -1):
                    # The landing's side a flight comes up to or leaves from.
                    if L == 1 and abs(x - s * (FOOT + RUN0)) < 1e-3:
                        spans = spans_minus(spans, (-VOID + 0.3, -0.3))
                        spans = spans_minus(spans, (0.3, VOID - 0.3))
                    if L == 2 and abs(x - s * (FOOT + RUN0 - RUN1)) < 1e-3:
                        spans = spans_minus(spans, (0.3, VOID - 0.3))
                for a0, a1 in spans:
                    self.rail("z", x + d * 0.05, a0, a1, y)

    # ---------------------------------------------------------------- the envelope
    def envelope(self):
        k = self.k
        y0, y1 = BASE, ROOF + PARAPET
        for face in (1, -1):
            plane = Z1 if face > 0 else Z0
            # The main entrance: a doorway 8 m wide, a glass front over it to the roof; two shop
            # windows for each ground-floor shop; the stores' tall windows upstairs.
            ops = [(-ENTRY, ENTRY, BASE, BASE + 4.0, "open"), (-6.0, 6.0, BASE + 4.9, ROOF - 2.0, "glass")]
            for i in range(len(EDGES) - 1):
                a0, a1 = EDGES[i], EDGES[i + 1]
                if abs((a0 + a1) / 2) < ENTRY:
                    continue
                c = (a0 + a1) / 2
                ops.append((c - 3.4, c - 0.9, BASE + 0.6, BASE + 3.4, "glass"))
                ops.append((c + 0.9, c + 3.4, BASE + 0.6, BASE + 3.4, "glass"))
            for sx in (1, -1):
                for c in (49.5, 54.5):
                    for L in (1, 2):
                        ops.append((sx * c - 1.4, sx * c + 1.4, F[L] + 0.9, F[L] + 3.3, "glass"))
            self.wall("x", plane, X0, X1, y0, y1, WT, "stucco", FACADE, ops, inward=-face)
        for face in (1, -1):
            plane = X1 if face > 0 else X0
            ops = [(-3.0, 3.0, BASE, BASE + 3.6, "open")]
            for c in (-22.0, -11.0, 11.0, 22.0):
                ops.append((c - 1.6, c + 1.6, BASE + 0.8, BASE + 3.6, "glass"))
                for L in (1, 2):
                    ops.append((c - 1.6, c + 1.6, F[L] + 0.9, F[L] + 3.3, "glass"))
            self.wall("z", plane, Z0, Z1, y0, y1, WT, "stucco", FACADE, ops, inward=-face)
        # Stone bands at the floors, the cornice, the canopies, the name.
        for face in (1, -1):
            zf = Z1 if face > 0 else Z0
            zo0, zo1 = sorted((zf, zf + face * 0.12))
            for y in (F[1] - 0.35, F[2] - 0.35):
                for a0, a1 in ((X0, -6.0), (6.0, X1)):
                    k.box([a0, y, zo0, a1, y + 0.45, zo1], "stone", FACADE_2, "shell", collide=False)
            c0, c1 = sorted((zf, zf + face * 0.3))
            k.box([X0 - 0.1, y1 - 0.4, c0, X1 + 0.1, y1, c1], "stone", FACADE_2, "shell", collide=False)
            q0, q1 = sorted((zf, zf + face * 2.6))
            k.box([-7.0, BASE + 4.15, q0, 7.0, BASE + 4.45, q1], "metal", BRONZE, "shell")
            for px in (-6.6, 6.6):
                zc = zf + face * 2.3
                k.box([px - 0.15, BASE, zc - 0.15, px + 0.15, BASE + 4.15, zc + 0.15], "metal", BRONZE, "shell")
            # (On the wall's face over the glass front, under the cornice.)
            self.letters("LA SHOPPING", 0.0, y1 - 0.5, zf, 0.36, 0.2, LETTERS, face)
        for face in (1, -1):
            xf = X1 if face > 0 else X0
            c0, c1 = sorted((xf, xf + face * 0.3))
            k.box([c0, y1 - 0.4, Z0 - 0.1, c1, y1, Z1 + 0.1], "stone", FACADE_2, "shell", collide=False)
        self.aprons = [[0.0, r3(Z1 + 1.2)], [0.0, r3(Z0 - 1.2)], [r3(X1 + 1.2), 0.0], [r3(X0 - 1.2), 0.0]]

    # ---------------------------------------------------------------- the shops and the stores
    def shops(self):
        k = self.k
        n = 0
        for L in range(3):
            y = F[L]
            top = F[L] + H[L] - SLAB
            for row in (1, -1):
                zf, zs = row * STREET, row * STOCK
                for i in range(len(EDGES) - 1):
                    a0, a1 = EDGES[i], EDGES[i + 1]
                    if L == 0 and abs((a0 + a1) / 2) < ENTRY:
                        continue
                    n += 1
                    tint = SHOP_TINTS[(n * 7 + L * 3) % len(SHOP_TINTS)]
                    c = (a0 + a1) / 2
                    door = (c - 1.5, c + 1.5)
                    # (The glass on a 0.4 m stall riser: a pane, glass_panes.mjs; glass standing
                    # on the floor it keeps as a glazed door, drawn only.)
                    ops = [(door[0], door[1], y, y + 3.0, "open"),
                           (a0 + 0.35, door[0] - 0.15, y + 0.4, y + 3.0, "glass"),
                           (door[1] + 0.15, a1 - 0.35, y + 0.4, y + 3.0, "glass")]
                    self.wall("x", zf, a0 + 0.1, a1 - 0.1, y, top, 0.15, "paint", lin("d8d4cc"), ops, inward=row,
                              whole=None)
                    # The fascia over the front in the shop's colour, its sign board.
                    f0, f1 = sorted((zf - row * 0.02, zf - row * 0.16))
                    k.box([a0 + 0.15, y + 3.15, f0, a1 - 0.15, min(top, y + 4.2), f1], "paint", tint, "near",
                          collide=False)
                    s0, s1 = sorted((zf - row * 0.16, zf - row * 0.26))
                    k.box([c - 2.2, y + 3.35, s0, c + 2.2, y + 3.95, s1], "paint", lin("f2efe6"), "near", collide=False)
                    # The stock room's wall, its door at one end.
                    sa, sb = a0 + 0.1, a1 - 0.1
                    w0, w1 = sorted((zs, zs + row * 0.2))
                    dx = (sb - 1.6, sb - 0.4) if n % 2 else (sa + 0.4, sa + 1.6)
                    for p0, p1 in spans_minus([(sa, sb)], dx):
                        k.box([p0, y, w0, p1, top, w1], "int", INT, "near")
                    k.box([dx[0], y + 2.3, w0, dx[1], top, w1], "int", INT, "near")
                    # A counter beside the door.
                    q0, q1 = sorted((zf + row * 2.2, zf + row * 2.9))
                    k.box([door[1] + 0.5, y, q0, min(a1 - 0.6, door[1] + 2.8), y + 1.05, q1], "paint", tint, "near")
            # The party walls, from the fronts to the outside walls.
            for row in (1, -1):
                z0, z1 = sorted((row * STREET, row * (Z1 - WT)))
                for x in EDGES[1:-1]:
                    k.box([x - 0.1, y, z0, x + 0.1, top, z1], "int", INT, "near")
        self.shop_count = n
        # The stores' walls to the street (an opening 12 m wide on every floor) and their columns.
        for s in (1, -1):
            x = s * ANCHOR
            for L in range(3):
                y, top = F[L], F[L] + H[L] - SLAB
                for z0, z1 in ((IZ0, -6.0), (6.0, IZ1)):
                    k.box([x - 0.15, y, z0, x + 0.15, top, z1], "int", INT, "near")
                k.box([x - 0.15, y + 3.6, -6.0, x + 0.15, top, 6.0], "paint", BRONZE, "near")
                for zc in (-18.0, -9.0, 9.0, 18.0):
                    xc = s * 52.0
                    k.box([xc - 0.3, y, zc - 0.3, xc + 0.3, top, zc + 0.3], "castconcrete", lin("d6d1c6"), "near")

    # ---------------------------------------------------------------- stairs
    def stairs(self):
        k = self.k
        for s in (1, -1):
            # The atrium's double flight: up along the void's −z half to the first landing, back
            # along its +z half to the second.
            a0 = s * FOOT
            a1 = s * (FOOT + RUN0)
            self.flight("x", a0, a1, -VOID + 0.3, -0.3, F[0], H[0], "polished", TILE)
            b1 = s * (FOOT + RUN0 - RUN1)
            self.flight("x", a1, b1, 0.3, VOID - 0.3, F[1], H[1], "polished", TILE)
            # The stores' stairs: G → 1 in the first lane, 1 → 2 back in the second, 2 → roof in
            # the first again; a landing at each end of the well where a flight arrives or leaves.
            r = [flight_len(h) for h in H]
            plan = [  # (lane, foot x, head x, rise, from y)
                (0, CFOOT, CFOOT + r[0], H[0], F[0]),
                (1, CFOOT + r[0], CFOOT + r[0] - r[1], H[1], F[1]),
                (0, CFOOT, CFOOT + r[2], H[2], F[2]),
            ]
            for lane, xa, xb, rise, yf in plan:
                c0, c1 = LANES[lane]
                self.flight("x", s * xa, s * xb, c0, c1, yf, rise, "flo", (0.55, 0.55, 0.55))
            # Landings (east's numbers; mirrored): floor 1 at the east end where the first flight
            # arrives and the second leaves; floor 2 at the west end where the second arrives and
            # the third leaves; the roof at the east end where the third arrives.
            lands = {1: (CFOOT + r[0], IX1), 2: (CX0, CFOOT + r[0] - r[1]), 3: (CFOOT + r[2], IX1)}
            for L, (la, lb) in lands.items():
                y = F[L] if L < 3 else ROOF
                x0, x1 = sorted((s * la, s * lb))
                k.box([x0, y - SLAB, CZ0, x1, y, CZ1], "flo" if L < 3 else "castconcrete", (0.6, 0.6, 0.6), "near")
                # Guards round the well between the landings (its z edges) and at its open ends.
                open_a, open_b = sorted((s * CX0, s * IX1))
                spans = spans_minus([(open_a, open_b)], (x0, x1))
                for p0, p1 in spans:
                    self.rail("x", CZ1 + 0.05, p0, p1, y)
                    self.rail("x", CZ0 - 0.05, p0, p1, y)
                # The well's end toward the store (x = ±CX0), where no landing reaches it.
                if min(la, lb) > CX0 + 1e-3:
                    self.rail("z", s * (CX0 - 0.05), CZ0, CZ1, y)
                # The roof landing's edge over the second lane, which no flight leaves at the roof
                # (new-buildings collision audit 2026-11-29: a fall down the shaft; its box went
                # into the published collision as art/br/collision-patch-guards-v1.json).
                if L == 3:
                    self.rail("z", s * (la - 0.05), LANES[0][1] + 0.04, CZ1 + 0.01, y)
            # The stair house on the roof: walls round the well, a roof, a door to the deck by the
            # landing (on the well's +z side).
            hy0, hy1 = ROOF, ROOF + 3.2
            x0, x1 = sorted((s * (CX0 - 0.2), s * IX1))
            k.box([x0, hy0, CZ0 - 0.2, x1, hy1, CZ0], "stucco", FACADE, "shell")
            xs0, xs1 = sorted((s * (CX0 - 0.2), s * CX0))
            k.box([xs0, hy0, CZ0 - 0.2, xs1, hy1, CZ1 + 0.2], "stucco", FACADE, "shell")
            la, lb = lands[3]
            dmid = s * (la + lb) / 2
            d0, d1 = dmid - 0.6, dmid + 0.6
            for p0, p1 in spans_minus([(x0, x1)], (d0, d1)):
                k.box([p0, hy0, CZ1, p1, hy1, CZ1 + 0.2], "stucco", FACADE, "shell")
            k.box([d0, hy0 + 2.3, CZ1, d1, hy1, CZ1 + 0.2], "stucco", FACADE, "shell")
            # (Its outer side: the outside wall to the parapet's top, the house's wall above it.)
            xo0, xo1 = sorted((s * IX1, s * X1))
            k.box([xo0, ROOF + PARAPET, CZ0 - 0.2, xo1, hy1, CZ1 + 0.2], "stucco", FACADE, "shell")
            k.box([x0 - 0.2, hy1, CZ0 - 0.4, x1 + 0.2, hy1 + 0.25, CZ1 + 0.4], "castconcrete", lin("8f8a80"), "shell")
            self.entrances.append({"x": r3(dmid), "z": r3(CZ1 + 0.1), "y0": r3(hy0), "y1": r3(hy0 + 2.3),
                                   "along": "x", "width": 1.2})
            # Walks (towns-walk.ts): in by the front door and along the street, up the double
            # flight to the second floor's gallery; and on into the store and up its stair to the
            # roof, out of the stair house's door on to the deck.
            def P(x, z):
                return [r3(s * x), r3(z)]

            hall = [[0.0, r3(Z1 + 1.5)], [0.0, r3(Z1 - 4.0)], [0.0, 12.0], [0.0, 0.0], P(13.0, 0.0), P(26.0, 0.0)]
            l0, l1 = (sum(LANES[0]) / 2, sum(LANES[1]) / 2)
            self.routes.append(hall + [
                P(FOOT - 0.6, -2.5), P(FOOT + RUN0 + 0.4, -2.5), P(FOOT + RUN0 + 2.0, -2.5), P(FOOT + RUN0 + 2.0, 2.5),
                P(FOOT + RUN0 - 0.3, 2.5), P(FOOT + RUN0 - RUN1 - 0.4, 2.5), P(FOOT + RUN0 - RUN1 - 2.0, 2.5),
                P(FOOT + RUN0 - RUN1 - 2.0, 6.5), P(FOOT + RUN0 - RUN1 + 3.0, 6.5)])
            dmid_ = (lands[3][0] + lands[3][1]) / 2
            self.routes.append(hall + [
                P(38.0, 0.0), P(44.5, 0.0), P(50.0, 0.0), P(50.0, 12.0), P(50.0, 22.0), P(CFOOT - 1.4, l0), P(CFOOT - 0.4, l0),
                P(CFOOT + r[0] + 0.4, l0), P(IX1 - 0.5, l0), P(IX1 - 0.5, l1), P(CFOOT + r[0] - 0.3, l1),
                P(CFOOT + r[0] - r[1] - 0.4, l1), P(CX0 + 0.4, l1), P(CX0 + 0.4, l0), P(CFOOT + 0.2, l0),
                P(CFOOT + r[2] + 0.3, l0), P(dmid_, l0), P(dmid_, CZ1 + 1.2), P(dmid_, CZ1 + 2.6)])

    # ---------------------------------------------------------------- roof
    def roof(self):
        k = self.k
        # The lantern over the void: a clerestory 1.4 m tall round it, glass over it on a frame
        # every 4 m; the glass is drawn, a hidden slab under it walked on.
        ly = ROOF + 1.4
        for z in (-VOID, VOID):
            z0, z1 = (z - 0.2, z) if z < 0 else (z, z + 0.2)
            k.box([-VOID_X - 0.2, ROOF, z0, VOID_X + 0.2, ly, z1], "metal", BRONZE, "shell")
        for x in (-VOID_X, VOID_X):
            x0, x1 = (x - 0.2, x) if x < 0 else (x, x + 0.2)
            k.box([x0, ROOF, -VOID, x1, ly, VOID], "metal", BRONZE, "shell")
        k.box([-VOID_X, ly - 0.06, -VOID, VOID_X, ly, VOID], "glass", lin("8fb3c4"), "shell", collide=False)
        k.box([-VOID_X, ly - 0.08, -VOID, VOID_X, ly, VOID], "paint", BRONZE, "shell", visible=False)
        for i in range(-10, 11):
            x = i * 4.0
            k.box([x - 0.08, ly - 0.22, -VOID, x + 0.08, ly + 0.04, VOID], "metal", BRONZE, "shell", collide=False)
        # The deck: planters along the lantern, two pergolas with benches, roof plant on the stores.
        for z0, z1 in ((-12.0, -10.2), (10.2, 12.0)):
            for x0 in range(-40, 40, 10):
                self.planter(x0 + 0.5, z0, x0 + 6.5, z1, ROOF)
        for z0, z1 in ((-30.0, -20.0), (20.0, 30.0)):
            k.box([-20.0, ROOF + 2.6, z0, 20.0, ROOF + 2.8, z1], "paint", lin("8a6040"), "shell", collide=False)
            for x in (-19.8, -6.6, 6.6, 19.8):
                for z in (z0 + 0.2, z1 - 0.2):
                    k.box([x - 0.15, ROOF, z - 0.15, x + 0.15, ROOF + 2.6, z + 0.15], "paint", lin("6a4a30"), "shell")
            for x in (-15.0, -5.0, 5.0, 15.0):
                zc = (z0 + z1) / 2
                k.box([x - 1.0, ROOF, zc - 0.3, x + 1.0, ROOF + 0.45, zc + 0.3], "paint", lin("7a5236"), "near")
        for s in (1, -1):
            for zc in (-20.0, -8.0, 8.0):
                xc = s * 52.0
                k.box([xc - 2.2, ROOF, zc - 1.6, xc + 2.2, ROOF + 1.6, zc + 1.6], "metal", lin("9aa0a4"), "shell")

    # ---------------------------------------------------------------- the audit (audit.py)
    def audit_points(self):
        """Points over every floor, 3.7 m apart, a metre up and under each ceiling."""
        pts = []
        for L in range(3):
            for y in (F[L] + 1.0071, F[L] + H[L] - SLAB - 0.6071):
                for i in range(31):
                    for j in range(19):
                        pts.append((IX0 + 0.6 + (IX1 - IX0 - 1.2) * (i + 0.5) / 31 + 0.0123, y,
                                    IZ0 + 0.6 + (IZ1 - IZ0 - 1.2) * (j + 0.5) / 19 + 0.0217))
        return pts

    def way_out(self, o, d):
        """Whether a ray from o along d that gets out leaves by a doorway or up a stair's well
        (the stair houses' doors), and where it leaves the building's box (its walls, its roof)."""
        best = None
        for k, lo, hi in ((0, X0, X1), (1, 0.0, ROOF), (2, Z0, Z1)):
            if abs(d[k]) < 1e-9:
                continue
            t = ((hi if d[k] > 0 else lo) - o[k]) / d[k]
            if best is None or t < best[0]:
                best = (t, k)
        t, k = best
        p = tuple(o[i] + d[i] * t for i in range(3))
        x, y, z = p
        if k == 2:
            return abs(x) < ENTRY + 0.03 and y < BASE + 4.03, p
        if k == 0:
            return abs(z) < 3.03 and y < BASE + 3.63, p
        if k == 1 and d[1] > 0:
            return any(r[0] - 0.03 <= x <= r[2] + 0.03 and r[1] - 0.03 <= z <= r[3] + 0.03 for r in self.wells(3)), p
        return False, p

    def build(self):
        self.floors_and_roof()
        self.envelope()
        self.shops()
        self.stairs()
        self.roof()
        self.far.box([X0, 0, Z0, X1, ROOF + PARAPET, Z1], "stucco", FACADE, "far", collide=False)
        self.far.box([-VOID_X, ROOF, -VOID, VOID_X, ROOF + 1.4, VOID], "glass", lin("8fb3c4"), "far", collide=False)
        return self


# ==================================================================================== THE GARAGE
GW, GD = 60.0, 40.0
GX0, GX1, GZ0, GZ1 = -GW / 2, GW / 2, -GD / 2, GD / 2
GH = 3.2
GBASE = 0.3
GL = [GBASE + i * GH for i in range(4)]          # the ground and three decks
PW = 0.25                                         # the parapets' thickness
LANE = (GZ1 - 6.6, GZ1 - PW)                      # the ramps' lane along the +z side
RAMP_X = (-18.0, 14.0)                            # each ramp's foot and head (32 m: 10 %)
GRUN = flight_len(GH)
# The stairs at each end, along the −z side: x ranges, flights along z between two landings.
GCORE = [(GX0 + PW, GX0 + PW + 4.6), (GX1 - PW - 4.6, GX1 - PW)]
GW0, GW1 = GZ0 + PW, GZ0 + PW + 1.4 + GRUN + 1.4  # the well's z range


class Garage(Base):
    def __init__(self):
        super().__init__()
        self.floors = 4

    def build(self):
        k = self.k
        lane0, lane1 = LANE
        k.box([GX0 - 0.3, 0, GZ0 - 0.3, GX1 + 0.3, GBASE, GZ1 + 0.3], "deck", CONCRETE, "shell")
        fa, fb = GW0 + 1.4, GW0 + 1.4 + GRUN              # the flights' ends (z)
        for i in range(1, 4):
            y = GL[i]
            rects = [(GX0, GZ0, GX1, GZ1)]
            rects = rect_minus(rects, (RAMP_X[0], lane0, RAMP_X[1], lane1))
            for c0, c1 in GCORE:
                rects = rect_minus(rects, (c0, GW0, c1, GW1))
            for x0, z0, x1, z1 in rects:
                k.box([x0, y - 0.3, z0, x1, y, z1], "deck", DECK, "shell")
            # The parapets round the deck's edge.
            k.box([GX0, y, GZ0, GX1, y + 1.0, GZ0 + PW], "castconcrete", PARAPET_C, "shell")
            k.box([GX0, y, GZ1 - PW, GX1, y + 1.0, GZ1], "castconcrete", PARAPET_C, "shell")
            k.box([GX0, y, GZ0 + PW, GX0 + PW, y + 1.0, GZ1 - PW], "castconcrete", PARAPET_C, "shell")
            k.box([GX1 - PW, y, GZ0 + PW, GX1, y + 1.0, GZ1 - PW], "castconcrete", PARAPET_C, "shell")
            k.box([GX0 + PW, y + 0.82, GZ0 + PW, GX1 - PW, y + 0.94, GZ0 + PW + 0.02], "paint", YELLOW, "near",
                  collide=False)
            # The ramp's hole in the deck: a wall along its long side (the ramp below rises to
            # meet the deck only at its head).
            k.box([RAMP_X[0], y, lane0 - 0.25, RAMP_X[1] - 2.0, y + 1.0, lane0], "castconcrete", PARAPET_C, "shell")
            # Bay lines (near only, a centimetre over the deck).
            for x in range(-22, 23, 3):
                if not any(c0 - 0.5 < x < c1 + 0.5 for c0, c1 in GCORE):
                    k.box([x - 0.06, y + 0.004, GZ0 + PW + 0.4, x + 0.06, y + 0.012, GZ0 + PW + 5.4], "paint", LINE,
                          "near", collide=False)
                if not (RAMP_X[0] - 1.0 < x < RAMP_X[1] + 1.0):
                    k.box([x - 0.06, y + 0.004, lane0 - 5.4, x + 0.06, y + 0.012, lane0 - 0.4], "paint", LINE, "near",
                          collide=False)
        # The top deck's ramp hole at its foot end, where no ramp leaves (new-buildings collision
        # audit 2026-11-29; collision-patch-guards-v1).
        self.rail("z", RAMP_X[0] - 0.05, lane0, lane1, GL[3])
        # The ramps: each from GL[i] at the lane's foot to GL[i+1] at its head, a sloped slab
        # (drawn as four polygons), colliding as 5 cm slices; a kerb wall along the deck side.
        for i in range(3):
            y0, y1 = GL[i], GL[i + 1]
            xa, xb = RAMP_X
            c = lin("9e998f")
            k.poly([(xa, y0, lane1), (xb, y1, lane1), (xb, y1, lane0), (xa, y0, lane0)], "deck", c, "shell")
            k.poly([(xa, y0 - 0.3, lane0), (xb, y1 - 0.3, lane0), (xb, y1 - 0.3, lane1), (xa, y0 - 0.3, lane1)],
                   "castconcrete", c, "shell")
            k.poly([(xa, y0, lane0), (xb, y1, lane0), (xb, y1 - 0.3, lane0), (xa, y0 - 0.3, lane0)], "castconcrete", c,
                   "shell")
            steps = round((y1 - y0) / 0.05)
            for s in range(steps):
                pa = xa + (xb - xa) * s / steps
                pb = xa + (xb - xa) * (s + 1) / steps
                top = y0 + (y1 - y0) * (s + 0.5) / steps
                k.box([pa, max(y0 - 0.3, top - 0.35), lane0, pb, top, lane1], "castconcrete", c, "shell", visible=False)
            n = 8
            for s in range(n):
                pa = xa + (xb - xa) * s / n
                pb = xa + (xb - xa) * (s + 1) / n
                ya = y0 + (y1 - y0) * s / n
                yb = y0 + (y1 - y0) * (s + 1) / n
                k.box([pa, ya, lane0 - 0.25, pb, yb + 0.9, lane0], "castconcrete", PARAPET_C, "shell")
        # Columns on an 8 m grid, clear of the ramps' lane, the aisles and the stairs.
        for i in range(3):
            for x in (-24.0, -16.0, -8.0, 0.0, 8.0, 16.0, 24.0):
                for z in (-12.0, 5.0):
                    if any(c0 - 0.4 < x < c1 + 0.4 for c0, c1 in GCORE) and z < GW1:
                        continue
                    k.box([x - 0.3, GL[i], z - 0.3, x + 0.3, GL[i + 1] - 0.3, z + 0.3], "castconcrete", lin("cfcac0"),
                          "shell")
        # The stairs: flights along z, alternating lanes, landings at both ends of the well.
        for c0, c1 in GCORE:
            lanes = [(c0 + 0.1, c0 + 2.2), (c0 + 2.4, c1 - 0.1)]
            for i in range(3):
                lane = lanes[i % 2]
                za, zb = (fa, fb) if i % 2 == 0 else (fb, fa)
                self.flight("z", za, zb, lane[0], lane[1], GL[i], GH, "castconcrete", lin("b0aba0"))
            for i in range(1, 4):
                y = GL[i]
                # Arrivals: decks 1 and 3 at the far end (fb), deck 2 at the near end (fa).
                if i % 2:
                    k.box([c0, y - 0.3, fb, c1, y, GW1], "deck", DECK, "shell")
                    open_z = (GW0, fb)
                else:
                    k.box([c0, y - 0.3, GW0, c1, y, fa], "deck", DECK, "shell")
                    open_z = (fa, GW1)
                # The well's side toward the deck, guarded between the landings; and its end
                # toward the deck where no landing is (deck 2's far end).
                inner = c1 + 0.05 if c0 < 0 else c0 - 0.05
                self.rail("z", inner, open_z[0], open_z[1], y)
                if i % 2 == 0:
                    self.rail("x", GW1 + 0.05, c0, c1, y)
                # The top deck's landing edge over the second lane, which no flight leaves there
                # (new-buildings collision audit 2026-11-29; collision-patch-guards-v1).
                if i == 3:
                    self.rail("x", fb - 0.05, lanes[0][1] + 0.04, c1 + 0.01 if c0 < 0 else c1, y)
        # The name on a board along the top deck's parapet over the ramps' side, and a P on a
        # board hung from the first and second decks' parapets at the ramps' corner.
        k.box([-1.8, GL[3] + 1.0, GZ1 - 0.2, 13.8, GL[3] + 2.6, GZ1 - 0.05], "paint", DARK, "shell")
        self.letters("LA SHOPPING", 6.0, GL[3] + 2.4, GZ1 - 0.05, 0.2, 0.08, LETTERS, 1)
        k.box([GX0 + 1.0, GL[1], GZ1, GX0 + 4.0, GL[2] + 1.0, GZ1 + 0.12], "paint", WHITE_SIGN, "shell")
        self.letters("P", GX0 + 2.5, GL[2] + 0.4, GZ1 + 0.12, 0.34, 0.08, BLUE, 1)
        self.far.box([GX0, 0, GZ0, GX1, GL[3] + 1.0, GZ1], "castconcrete", CONCRETE, "far", collide=False)
        mz = (lane0 + lane1) / 2
        self.aprons = [[r3(GX0 - 1.2), r3(mz)], [0.0, r3(GZ0 - 1.2)]]
        # Walks: up the three ramps to the top deck (round each deck to the next ramp's foot);
        # up the west stair from the ground to the top deck.
        up = [[r3(GX0 - 1.5), r3(mz)], [r3(RAMP_X[0] - 2.0), r3(mz)], [r3(RAMP_X[1] + 1.5), r3(mz)]]
        for _ in range(2):
            up += [[r3(RAMP_X[1] + 1.5), 8.0], [-4.0, 8.0], [-22.0, 8.0], [-22.0, r3(mz)], [r3(RAMP_X[0] - 2.0), r3(mz)],
                   [r3(RAMP_X[1] + 1.5), r3(mz)]]
        self.routes.append(up)
        c0, c1 = GCORE[0]
        l0, l1 = c0 + 1.15, c0 + 3.3
        self.routes.append([[r3(c0 + 2.0), r3(GZ0 - 1.5)], [r3(l0), r3(GW0 + 0.7)], [r3(l0), r3(fb + 0.45)],
                            [r3(l1), r3(fb + 0.45)], [r3(l1), r3(fa - 0.4)], [r3(l0), r3(fa - 0.4)],
                            [r3(l0), r3(fb + 0.45)], [r3(l0), r3(GW1 + 1.0)], [r3(c0 + 2.5), r3(GW1 + 1.6)]])
        return self
