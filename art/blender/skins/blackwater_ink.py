"""
Blackwater Raider's tattoos (original designs, black-and-grey maritime work): flat ink sheets in
each arm's own cylinder, as mad_joker_ink's (x once round the arm, the outside at the sheet's
middle, the seam on the inside; y down the arm, shoulder cap at the top, wrist at the bottom).
blackwater_tex wraps them onto the skin with mad_joker_tex.arm_sheet_coords.

  left  full sleeve: a compass rose in a ring of degree ticks on the shoulder, a three-masted
        ship under sail on rolling waves on the upper arm, an octopus wrapping the forearm, its
        arms curling round toward the wrist, swirling sea and spray filling the gaps
  right anchors and rope on the upper arm, a chart fragment with a dotted course and an X, a
        skull over crossed cutlasses on the forearm, a small compass at the wrist

Ink is a density (0 skin .. 1 solid black); shading is grey wash (lower density).
    python blackwater_ink.py <out_dir>     (writes the sheets as PNG to look at)
"""
import math, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from mad_joker_ink import W, H, BLOCK, noise, smoke, layer, finish

SERIF = "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"


def compass_rose(img, cx, cy, r, ticks=True, fill_dark=210, fill_light=90):
    """An eight-point compass rose: long cardinal points split light and dark, shorter ordinal
    points, a ring with degree ticks and an N."""
    d = ImageDraw.Draw(img)
    if ticks:
        d.ellipse((cx - r * 1.12, cy - r * 1.12, cx + r * 1.12, cy + r * 1.12), outline=255, width=max(3, int(r * 0.035)))
        d.ellipse((cx - r * 0.98, cy - r * 0.98, cx + r * 0.98, cy + r * 0.98), outline=255, width=max(2, int(r * 0.02)))
        for k in range(72):
            a = k * math.tau / 72
            l = 0.09 if k % 9 == 0 else 0.045
            d.line([(cx + r * 0.98 * math.cos(a), cy + r * 0.98 * math.sin(a)),
                    (cx + r * (0.98 + l) * math.cos(a), cy + r * (0.98 + l) * math.sin(a))], fill=255, width=3)
    for k in range(16):
        a = -math.pi / 2 + k * math.tau / 16
        long = 1.0 if k % 4 == 0 else (0.7 if k % 2 == 0 else 0.42)
        w = 0.16 if k % 4 == 0 else (0.12 if k % 2 == 0 else 0.08)
        tip = (cx + r * long * math.cos(a), cy + r * long * math.sin(a))
        lft = (cx + r * w * math.cos(a - math.pi / 2), cy + r * w * math.sin(a - math.pi / 2))
        rgt = (cx + r * w * math.cos(a + math.pi / 2), cy + r * w * math.sin(a + math.pi / 2))
        d.polygon([(cx, cy), lft, tip], fill=fill_dark, outline=255)
        d.polygon([(cx, cy), rgt, tip], fill=fill_light, outline=255)
    d.ellipse((cx - r * 0.07, cy - r * 0.07, cx + r * 0.07, cy + r * 0.07), fill=255)
    if ticks:
        f = ImageFont.truetype(SERIF, int(r * 0.26))
        d.text((cx, cy - r * 1.2), "N", font=f, fill=255, anchor="ms")


def waves(d, x0, x1, y, amp, period, rows=3, width=6, seed=0):
    """Rolling sea: rows of crested waves, each crest curling over with a little hook."""
    rng = np.random.default_rng(seed)
    for row in range(rows):
        yy = y + row * amp * 1.6
        ph = rng.random() * period
        pts = []
        for x in np.arange(x0, x1, 4):
            t = ((x + ph) % period) / period
            h = -amp * (math.sin(t * math.pi) ** 1.5) if t < 1 else 0
            pts.append((x, yy + h))
        d.line(pts, fill=255, width=width)
        for x in np.arange(x0 - ph, x1, period):
            cx = x + period * 0.5
            if x0 < cx < x1:
                d.arc((cx - amp * 0.7, yy - amp * 1.25, cx + amp * 0.5, yy - amp * 0.25), 180, 40, fill=255, width=width - 1)


def ship(img, cx, cy, s):
    """A three-masted ship under full sail, bow to the left: a dark hull with a gun-port line,
    a raised stern, billowing square sails, a pennant at each masthead."""
    d = ImageDraw.Draw(img)
    hull = [(cx - s * 1.0, cy - s * 0.12), (cx + s * 0.95, cy - s * 0.2), (cx + s * 0.88, cy + s * 0.12),
            (cx + s * 0.6, cy + s * 0.3), (cx - s * 0.62, cy + s * 0.3), (cx - s * 0.88, cy + s * 0.08)]
    d.polygon(hull, fill=200, outline=255)
    d.polygon([(cx + s * 0.55, cy - s * 0.18), (cx + s * 0.95, cy - s * 0.2), (cx + s * 1.0, cy - s * 0.38),
               (cx + s * 0.6, cy - s * 0.34)], fill=160, outline=255)  # stern castle
    d.line([(cx - s * 0.85, cy + s * 0.02), (cx + s * 0.85, cy - s * 0.04)], fill=90, width=int(s * 0.04))
    for k in range(9):
        x = cx - s * 0.65 + k * s * 0.16
        d.rectangle((x - s * 0.025, cy - s * 0.01, x + s * 0.025, cy + s * 0.05), fill=255)
    d.line([(cx - s * 1.0, cy - s * 0.12), (cx - s * 1.55, cy - s * 0.42)], fill=255, width=int(s * 0.03))  # bowsprit
    for mx, mh in ((-0.45, 1.35), (0.05, 1.6), (0.5, 1.2)):
        x = cx + mx * s
        d.line([(x, cy - s * 0.15), (x, cy - s * mh)], fill=255, width=int(s * 0.035))
        for k, (top, bot, wd) in enumerate(((0.25, 0.62, 0.34), (0.66, 0.98, 0.3), (1.02, 1.25, 0.24))):
            if bot > mh - 0.05:
                bot = mh - 0.05
            if top >= bot:
                continue
            yt, yb = cy - s * bot, cy - s * top
            w = s * wd
            # a billowing sail: bowed sides, shaded toward the leech
            d.polygon([(x - w, yt), (x + w, yt), (x + w * 1.1, yb), (x - w * 1.1, yb)], fill=70, outline=255)
            d.arc((x - w * 1.1, yt - (yb - yt) * 0.15, x + w * 1.1, yb + (yb - yt) * 0.3), 20, 160, fill=255, width=4)
            d.line([(x - w, yt), (x + w, yt)], fill=255, width=5)
        d.polygon([(x, cy - s * mh), (x - s * 0.28, cy - s * (mh - 0.04)), (x, cy - s * (mh - 0.09))], fill=255)
    # jib sails to the bowsprit
    d.polygon([(cx - s * 0.47, cy - s * 1.1), (cx - s * 1.5, cy - s * 0.42), (cx - s * 0.5, cy - s * 0.3)], fill=110, outline=255)


def tentacle(d, pts, w0, w1, suckers=True):
    """A tapering tentacle along pts (a smooth curve), suckers on its inner side."""
    pts = np.asarray(pts, float)
    n = len(pts)
    for i in range(n - 1):
        w = w0 + (w1 - w0) * i / (n - 1)
        d.line([tuple(pts[i]), tuple(pts[i + 1])], fill=215, width=int(max(2, w)))
    # outline: offset curves either side
    T = np.gradient(pts, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-9
    N = np.stack([-T[:, 1], T[:, 0]], 1)
    ws = np.linspace(w0, w1, n)[:, None] / 2
    for sgn in (1, -1):
        e = pts + N * ws * sgn
        d.line([tuple(p) for p in e], fill=255, width=4)
    if suckers:
        for i in range(2, n - 2, 3):
            p = pts[i] - N[i] * ws[i, 0] * 0.45
            r = max(2.0, ws[i, 0] * 0.32)
            d.ellipse((p[0] - r, p[1] - r, p[0] + r, p[1] + r), fill=90, outline=255, width=2)


def curl(cx, cy, r0, r1, a0, turns, n=90, stretch=(1.0, 1.0), sign=1):
    """A spiral curve from radius r0 at angle a0 winding in to r1 (a tentacle's curled tip)."""
    t = np.linspace(0, 1, n)
    a = a0 + sign * t * turns * math.tau
    r = r0 + (r1 - r0) * t ** 0.8
    return np.stack([cx + r * np.cos(a) * stretch[0], cy + r * np.sin(a) * stretch[1]], 1)


def octopus(img, cx, cy, s):
    """An octopus on the forearm: a bulbous mantle up toward the elbow, a heavy-lidded eye, eight
    arms flowing down and round the arm toward the wrist, their tips curled."""
    d = ImageDraw.Draw(img)
    # arms first (under the mantle)
    rng = np.random.default_rng(4)
    for k in range(8):
        side = -1 if k % 2 == 0 else 1
        spread = (k // 2 + 0.6) * 0.42
        x0, y0 = cx + side * s * 0.15 * (k // 2), cy + s * 0.5
        mid = (cx + side * s * spread * 1.9, cy + s * (1.3 + 0.25 * (k // 2)))
        end = (cx + side * s * spread * 1.2, cy + s * (2.2 + 0.25 * (k % 3)))
        t = np.linspace(0, 1, 40)[:, None]
        p0, p1, p2 = np.array([x0, y0]), np.array(mid), np.array(end)
        path = (1 - t) ** 2 * p0 + 2 * (1 - t) * t * p1 + t ** 2 * p2
        c = curl(end[0] - side * s * 0.12, end[1], s * 0.12, s * 0.02, math.pi if side > 0 else 0, 1.3, n=30,
                 sign=-side)
        tentacle(d, np.concatenate([path, c[1:]]), s * 0.26, s * 0.03)
    # mantle
    d.ellipse((cx - s * 0.62, cy - s * 0.95, cx + s * 0.62, cy + s * 0.55), fill=190, outline=255, width=7)
    d.ellipse((cx - s * 0.38, cy - s * 0.85, cx + s * 0.1, cy - s * 0.25), fill=110)  # highlight
    for sx in (-1, 1):
        ex, ey = cx + sx * s * 0.3, cy + s * 0.25
        d.ellipse((ex - s * 0.16, ey - s * 0.11, ex + s * 0.16, ey + s * 0.11), fill=40, outline=255, width=5)
        d.rectangle((ex - s * 0.09, ey - s * 0.03, ex + s * 0.09, ey + s * 0.03), fill=255)
        d.arc((ex - s * 0.2, ey - s * 0.24, ex + s * 0.2, ey + s * 0.05), 200, 340, fill=255, width=6)
    for k in range(14):
        a = rng.random() * math.tau
        rr = rng.random() * 0.4
        x, y = cx + math.cos(a) * s * rr, cy - s * 0.3 + math.sin(a) * s * rr * 1.2
        r = s * (0.02 + 0.03 * rng.random())
        d.ellipse((x - r, y - r, x + r, y + r), outline=255, width=3)


def anchor(img, cx, cy, s, angle=0, rope=True):
    """A fouled anchor: shank, stock, ring, curved arms with flukes, a rope wound round it."""
    a = Image.new("L", (int(s * 3), int(s * 3)), 0)
    d = ImageDraw.Draw(a)
    c = s * 1.5
    w = max(6, int(s * 0.1))
    d.line([(c, c - s * 1.0), (c, c + s * 0.95)], fill=255, width=w)  # shank
    d.rounded_rectangle((c - s * 0.55, c - s * 0.78, c + s * 0.55, c - s * 0.66), radius=s * 0.04, fill=255)  # stock
    d.ellipse((c - s * 0.12, c - s * 1.22, c + s * 0.12, c - s * 0.98), outline=255, width=max(4, int(s * 0.06)))
    d.arc((c - s * 0.75, c + s * 0.15, c + s * 0.75, c + s * 1.05), 0, 180, fill=255, width=w)  # arms
    for sx in (-1, 1):
        fx, fy = c + sx * s * 0.75, c + s * 0.6
        d.polygon([(fx, fy - s * 0.32), (fx + sx * s * 0.17, fy + s * 0.06), (fx - sx * s * 0.12, fy + s * 0.02)], fill=255)
    d.line([(c - s * 0.06, c - s * 0.6), (c - s * 0.06, c + s * 0.8)], fill=140, width=max(2, int(s * 0.03)))
    if rope:
        pts = []
        for t in np.linspace(0, 1, 120):
            y = c - s * 0.95 + t * s * 1.75
            x = c + math.sin(t * math.tau * 3.2) * s * 0.22
            pts.append((x, y))
        d.line(pts, fill=255, width=max(4, int(s * 0.06)))
        d.line(pts, fill=120, width=max(2, int(s * 0.025)))
    a = a.rotate(angle, resample=Image.BICUBIC, expand=False)
    img.paste(a, (int(cx - a.width / 2), int(cy - a.height / 2)), a.point(lambda v: 255 if v > 8 else 0))


def skull(d, cx, cy, s, fill=215):
    d.ellipse((cx - s * 0.62, cy - s * 0.6, cx + s * 0.62, cy + s * 0.45), fill=fill, outline=255, width=6)
    d.rounded_rectangle((cx - s * 0.36, cy + s * 0.2, cx + s * 0.36, cy + s * 0.75), radius=s * 0.12, fill=fill, outline=255, width=6)
    for sx in (-1, 1):
        d.ellipse((cx + sx * s * 0.27 - s * 0.19, cy - s * 0.15, cx + sx * s * 0.27 + s * 0.19, cy + s * 0.2), fill=255)
    d.polygon([(cx, cy + s * 0.22), (cx - s * 0.08, cy + s * 0.37), (cx + s * 0.08, cy + s * 0.37)], fill=255)
    for k in range(-3, 4):
        x = cx + k * s * 0.1
        d.line([(x, cy + s * 0.48), (x, cy + s * 0.72)], fill=255, width=4)


def cutlass(d, x0, y0, x1, y1, s):
    """A curved cutlass from hilt (x0, y0) to tip (x1, y1): a broad blade bowing to one side, a
    shell guard and a knuckle bow."""
    p0, p1 = np.array([x0, y0], float), np.array([x1, y1], float)
    v = p1 - p0
    L = np.linalg.norm(v)
    u = v / L
    nrm = np.array([-u[1], u[0]])
    t = np.linspace(0, 1, 30)[:, None]
    spine = p0 + v * t + nrm * (np.sin(t * math.pi * 0.9) * L * 0.08)
    width = (0.16 - 0.1 * t[:, 0]) * s
    edge = spine - nrm * width[:, None]
    poly = [tuple(p) for p in spine] + [tuple(p) for p in edge[::-1]]
    d.polygon(poly, fill=120, outline=255)
    d.line([tuple(p) for p in spine], fill=255, width=4)
    g = p0 + u * s * 0.05
    d.ellipse((g[0] - s * 0.2, g[1] - s * 0.2, g[0] + s * 0.2, g[1] + s * 0.2), fill=200, outline=255, width=4)
    h = p0 - u * s * 0.45
    d.line([tuple(p0), tuple(h)], fill=255, width=int(s * 0.12))
    d.arc((h[0] - s * 0.18, h[1] - s * 0.3, h[0] + s * 0.18, h[1] + s * 0.05), 200, 340, fill=255, width=4)


def chart(img, cx, cy, w, h, angle, seed):
    """A torn chart fragment: ragged edge, a coastline, rhumb lines from a small rose, a dotted
    course ending at an X."""
    c = Image.new("L", (int(w) + 60, int(h) + 60), 0)
    d = ImageDraw.Draw(c)
    rng = np.random.default_rng(seed)
    pts = []
    for k in range(40):
        a = k * math.tau / 40
        rx = w / 2 * (1 + 0.06 * rng.standard_normal())
        ry = h / 2 * (1 + 0.06 * rng.standard_normal())
        x = c.width / 2 + rx * np.sign(math.cos(a)) * min(1, abs(math.cos(a)) * 1.6)
        y = c.height / 2 + ry * np.sign(math.sin(a)) * min(1, abs(math.sin(a)) * 1.6)
        pts.append((x, y))
    d.polygon(pts, fill=45, outline=255)
    d.line(pts + [pts[0]], fill=255, width=6)
    ox, oy = c.width / 2, c.height / 2
    coast = [(ox - w * 0.45, oy - h * 0.1)]
    for k in range(18):
        coast.append((ox - w * 0.45 + k * w * 0.05, oy - h * 0.1 + h * 0.18 * math.sin(k * 0.9) + h * 0.05 * rng.standard_normal()))
    d.line(coast, fill=255, width=5)
    d.polygon(coast + [(ox + w * 0.45, oy - h * 0.45), (ox - w * 0.45, oy - h * 0.45)], fill=110)
    rose_x, rose_y = ox + w * 0.22, oy + h * 0.22
    for k in range(16):
        a = k * math.tau / 16
        d.line([(rose_x, rose_y), (rose_x + math.cos(a) * w * 0.5, rose_y + math.sin(a) * w * 0.5)], fill=130, width=2)
    compass_rose(c, rose_x, rose_y, w * 0.1, ticks=False)
    course = [(ox - w * 0.35, oy + h * 0.32), (ox - w * 0.1, oy + h * 0.15), (ox + w * 0.05, oy + h * 0.3), (ox + w * 0.3, oy - h * 0.02)]
    for (a0, b0), (a1, b1) in zip(course[:-1], course[1:]):
        for t in np.linspace(0, 1, 7)[:-1]:
            x, y = a0 + (a1 - a0) * t, b0 + (b1 - b0) * t
            d.ellipse((x - 5, y - 5, x + 5, y + 5), fill=255)
    x, y = course[-1]
    d.line([(x - 18, y - 18), (x + 18, y + 18)], fill=255, width=9)
    d.line([(x - 18, y + 18), (x + 18, y - 18)], fill=255, width=9)
    c = c.rotate(angle, resample=Image.BICUBIC, expand=True)
    img.paste(c, (int(cx - c.width / 2), int(cy - c.height / 2)), c.point(lambda v: 255 if v > 8 else 0))


def spray(d, rng, n, box, rmax):
    x0, y0, x1, y1 = box
    for _ in range(n):
        x, y = x0 + rng.random() * (x1 - x0), y0 + rng.random() * (y1 - y0)
        r = 2 + rng.random() * rmax
        d.ellipse((x - r, y - r, x + r, y + r), fill=255)


def left_sleeve(seed=31):
    img = layer()
    d = ImageDraw.Draw(img)
    mid = W / 2
    compass_rose(img, mid, 250, 175)
    ship(img, mid + 40, 790, 230)
    waves(d, mid - 420, mid + 420, 830, 40, 150, rows=3, width=7, seed=seed)
    octopus(img, mid - 10, 1250, 220)
    rng = np.random.default_rng(seed)
    # Swirling sea as the background fill: dark grey wash with lighter smoke bands, kept off
    # the designs by the halo.
    wash = np.clip(0.3 + 0.22 * noise((H, W), 5, seed + 7) + smoke(seed, 0.45), 0, 0.78)
    rows = np.linspace(0, 1, H)[:, None]
    fade = np.clip((rows - 0.015) / 0.03, 0, 1) * np.clip((0.965 - rows) / 0.04, 0, 1)
    ink = finish(img, wash * fade, seed, halo=0.6)
    top = 0.04 + 0.025 * noise((1, W), 6, seed + 2)
    ink *= np.clip((rows - top) / 0.02, 0, 1)
    return ink


def right_arm(seed=37):
    img = layer()
    d = ImageDraw.Draw(img)
    mid = W / 2
    anchor(img, mid - 40, 400, 190, angle=-8)
    anchor(img, mid + 300, 300, 80, angle=18, rope=False)
    chart(img, mid + 30, 820, 420, 300, -6, seed)
    skull(d, mid, 1330, 140)
    cutlass(d, mid - 260, 1580, mid + 230, 1150, 170)
    cutlass(d, mid + 260, 1580, mid - 230, 1150, 170)
    skull(d, mid, 1330, 140)  # over the blades
    compass_rose(img, mid + 20, 1780, 85)
    rows = np.linspace(0, 1, H)[:, None]
    wash = np.clip(0.12 + 0.16 * noise((H, W), 5, seed + 7) + smoke(seed, 0.32), 0, 0.55)
    wash = wash * np.clip((0.95 - rows) / 0.05, 0, 1) * np.clip((rows - 0.06) / 0.04, 0, 1)
    return finish(img, wash, seed, halo=0.55)


def sheets():
    return {"left": left_sleeve(), "right": right_arm()}


if __name__ == "__main__":
    out = sys.argv[-1] if len(sys.argv) > 1 else "build/ink"
    os.makedirs(out, exist_ok=True)
    for k, v in sheets().items():
        Image.fromarray(((1 - v) * 255).astype(np.uint8)).save(os.path.join(out, f"ink-{k}.png"))
    print("written", out)
