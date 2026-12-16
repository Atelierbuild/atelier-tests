"""Draws Atelier's mark (the three bars) in each of the living logo's styles.

The mark itself turns into the style, not a picture seen through it:
    spring        the bars are made of cherry blossom on a twig
    cyber         liquid-chrome blades that grow barbs and thorns (cyber sigilism)
    fauvism       Matisse-style cut paper in flat gouache colours, with black cut-out stars
    renaissance   embossed gold with engraved scrollwork and a fine keyline
    pointillism   a halftone of pure-colour dots that scatter at the edges
    impressionism swirling Van Gogh brushwork, with a yellow swirl for the small bar

Each style is saved as three images, one per bar (so the logo can change bar by bar), plus a whole
one for previews:  client/assets/logo-art/<style>-<bar>.webp, <style>.webp, and -s versions for
small logos.

    python3 tools/logo-art/marks.py [style ...]     (default: the three the app uses)

Needs numpy, opencv-python, cairocffi and Pillow.
"""
import math
import os
import sys

import cairocffi as cairo
import cv2
import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'client', 'assets', 'logo-art')
SC = 2.0  # pixels per logo unit (the mark is 326 × 307 units)
PAD = 40  # room around the mark for thorns, petals and stray dots
CW, CH = int((326 + 2 * PAD) * SC), int((307 + 2 * PAD) * SC)
BARS = [((177.4, 59.4), (59.4, 245.5), 86.3), ((236.9, 139.6), (166.1, 253.1), 77.1), ((281.3, 221.5), (261.7, 252.9), 62.7)]


def P(x, y):
    return ((x + PAD) * SC, (y + PAD) * SC)


YY, XX = np.mgrid[0:CH, 0:CW].astype(np.float32)


def bar_fields(i):
    """Signed distance to bar i in px (negative inside), how far along it (0..1), and across it."""
    (ax, ay), (bx, by), w = BARS[i]
    ax, ay = P(ax, ay)
    bx, by = P(bx, by)
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    t = ((XX - ax) * dx + (YY - ay) * dy) / L2
    tc = np.clip(t, 0, 1)
    px, py = ax + tc * dx, ay + tc * dy
    d = np.hypot(XX - px, YY - py) - w * SC / 2
    across = ((XX - ax) * -dy + (YY - ay) * dx) / math.sqrt(L2)
    return d, t, across


FIELDS = [bar_fields(i) for i in range(3)]
D_ALL = np.min([f[0] for f in FIELDS], axis=0)
LABEL = np.argmin([f[0] for f in FIELDS], axis=0)  # which bar each pixel belongs to
R = np.random.default_rng(11)


def bar_geom(i):
    (ax, ay), (bx, by), w = BARS[i]
    a, b = np.array(P(ax, ay)), np.array(P(bx, by))
    v = b - a
    L = float(np.linalg.norm(v))
    u = v / L
    n = np.array([-u[1], u[0]])
    return a, b, u, n, L, w * SC / 2


def surface():
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, CW, CH)
    return s, cairo.Context(s)


def rgba(s):
    """cairo surface → straight (not premultiplied) float RGBA."""
    s.flush()
    buf = np.ndarray((CH, s.get_stride() // 4, 4), np.uint8, s.get_data())[:, :CW].astype(np.float32) / 255
    a = buf[..., 3:4]
    rgb = np.where(a > 0, buf[..., [2, 1, 0]] / np.maximum(a, 1e-5), 0)
    return np.dstack([rgb, a])


def capsule(ctx, i, grow=0.0):
    a, b, u, n, L, r = bar_geom(i)
    r += grow
    ang = math.atan2(u[1], u[0])
    ctx.new_sub_path()
    ctx.arc(b[0], b[1], r, ang - math.pi / 2, ang + math.pi / 2)
    ctx.arc(a[0], a[1], r, ang + math.pi / 2, ang + 3 * math.pi / 2)
    ctx.close_path()


def noise(scale, seed, octaves=3):
    r = np.random.default_rng(seed)
    out = np.zeros((CH, CW), np.float32)
    amp = 1.0
    for o in range(octaves):
        s = max(2, int(scale / (2 ** o)))
        small = r.normal(0, 1, (CH // s + 2, CW // s + 2)).astype(np.float32)
        out += amp * cv2.resize(small, (CW, CH), interpolation=cv2.INTER_CUBIC)
        amp *= 0.5
    return out / 1.75


def shade_metal(alpha, stops, tint_noise=0.0, depth=1.0, extra_height=None):
    """Shades a shape like polished metal: its height rises from the edges inward, and each pixel
    reflects a studio environment by its surface angle (bright horizon, dark floor, soft sky)."""
    m = (alpha > 0.5).astype(np.uint8)
    dist = cv2.distanceTransform(m, cv2.DIST_L2, 5)
    h = np.sqrt(dist) * 6 * depth
    if extra_height is not None:
        h = h + extra_height
    h = cv2.GaussianBlur(h, (0, 0), 1.6)
    gx = cv2.Sobel(h, cv2.CV_32F, 1, 0, ksize=3) / 8
    gy = cv2.Sobel(h, cv2.CV_32F, 0, 1, ksize=3) / 8
    nz = 1.0 / np.sqrt(1 + gx * gx + gy * gy)
    nx, ny = -gx * nz, -gy * nz
    v = ny * 0.85 + nx * 0.35 + (noise(60, 3) * tint_noise if tint_noise else 0)
    xs = [s[0] for s in stops]
    out = np.zeros((CH, CW, 3), np.float32)
    for c in range(3):
        out[..., c] = np.interp(v, xs, [s[1][c] for s in stops])
    spec = np.clip((nx * -0.45 + ny * -0.75 + nz * 0.5 - 0.72) * 6, 0, 1) ** 2  # hot highlight from the top left
    out = out + spec[..., None] * 0.6
    return np.clip(out, 0, 1)


# ------------------------------------------------------------------ styles
def cyber():
    """Cyber sigilism: each bar is drawn as sigil calligraphy, many thin chrome strokes that swell
    and taper to needle points, branching into barbs and curling into hooks."""
    s, ctx = surface()
    ctx.set_source_rgb(1, 1, 1)
    rs = np.random.default_rng(5)

    def bez(p0, p1, p2, p3, t):
        mt = 1 - t
        return mt ** 3 * p0 + 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t ** 3 * p3

    def stroke(p0, p1, p2, p3, w, swell=0.45, start_w=0.0):
        """A tapered stroke along a curve: starts at start_w, swells to w, ends in a needle point."""
        N = 48
        pts = [bez(p0, p1, p2, p3, k / N) for k in range(N + 1)]
        left, right = [], []
        for k in range(N + 1):
            t = k / N
            a_ = pts[max(0, k - 1)]
            b_ = pts[min(N, k + 1)]
            d = b_ - a_
            d = d / (np.linalg.norm(d) + 1e-6)
            nn = np.array([-d[1], d[0]])
            if t < swell:
                ww = start_w + (w - start_w) * math.sin(t / swell * math.pi / 2)
            else:
                ww = w * math.cos((t - swell) / (1 - swell) * math.pi / 2) ** 1.3
            left.append(pts[k] + nn * ww / 2)
            right.append(pts[k] - nn * ww / 2)
        ctx.move_to(*left[0])
        for q in left[1:]:
            ctx.line_to(*q)
        for q in reversed(right):
            ctx.line_to(*q)
        ctx.close_path()
        ctx.fill()
        return pts

    def barb(base, direction, length, width, bend):
        d = direction / np.linalg.norm(direction)
        nn = np.array([-d[1], d[0]])
        tip = base + d * length + nn * bend * length
        stroke(base - d * width * 0.5, base + d * length * 0.4, tip - d * length * 0.2 - nn * bend * length * 0.2, tip, width, swell=0.12, start_w=width)

    for i in range(3):
        a, b, u, n, L, r = bar_geom(i)
        ext = r * (1.25 if i < 2 else 0.9)
        top, bot = b + u * ext, a - u * ext
        # the spine: a long blade from needle point to needle point, with a slight S
        stroke(bot, a + u * L * 0.25 + n * r * 0.35, b - u * L * 0.25 - n * r * 0.35, top, r * 0.95, swell=0.5)
        if i < 2:
            # two flanking strokes that peel off the spine and curl outward into hooks
            for side in (1, -1):
                s0 = a + u * L * (0.05 if side > 0 else 0.25) + n * side * r * 0.3
                tip = b + u * r * 0.2 + n * side * r * 1.25
                stroke(s0, s0 + u * L * 0.35 + n * side * r * 0.95, tip - u * r * 0.9 + n * side * r * 0.2, tip, r * 0.32, swell=0.35)
                hook = tip + n * side * r * 0.05
                stroke(tip - u * r * 0.25, hook + u * r * 0.45, hook + u * r * 0.1 - n * side * r * 0.5, hook - u * r * 0.2 - n * side * r * 0.35, r * 0.16, swell=0.2, start_w=r * 0.16)
            # a downward pair from the low end, like the tails of sigil letters
            for side in (1, -1):
                s0 = a + u * r * 0.2
                tip = a - u * r * 1.0 + n * side * r * 1.15
                stroke(s0, s0 - u * r * 0.3 + n * side * r * 0.25, tip + u * r * 0.25, tip, r * 0.24, swell=0.25)
        # barbs: sharp thorns raked hard towards the top, in irregular clusters of big and small
        nb = 7 if i == 0 else 5 if i == 1 else 3
        ts = np.sort(rs.uniform(0.08, 0.92, nb))
        for k, t in enumerate(ts):
            side = rs.choice([-1, 1])
            hw = r * 0.42 * math.sin(math.pi * (0.15 + 0.7 * t)) ** 0.6
            base = a + u * L * t + n * side * hw
            length = r * rs.uniform(0.3, 0.95) * (1.3 if k == nb // 2 else 1)
            barb(base, n * side * 0.55 + u, length, r * 0.15, 0.32 * side)
            if rs.random() < 0.45:  # a smaller thorn sprouting off the first
                barb(base + u * length * 0.35 + n * side * length * 0.2, n * side * 0.9 + u * 0.6, length * 0.45, r * 0.08, 0.2 * side)
        # one long tendril whipping across towards the next bar, so the bars interlace like sigil script
        if i < 2:
            s0 = a + u * L * 0.62 - n * r * 0.4
            a2, b2, u2, n2, L2, r2 = bar_geom(i + 1)
            end_ = a2 + u2 * L2 * 0.2 + n2 * r2 * 0.1
            stroke(s0, s0 + u * r * 0.4 - n * r * 1.4, end_ - u2 * r2 * 1.2 + n2 * r2 * 0.4, end_, r * 0.2, swell=0.3)
    # four-point glints
    for (x, y, sz) in ((58, 60, 30), (310, 192, 20), (150, 300, 14)):
        cx, cy = P(x, y)
        sz *= SC
        ctx.move_to(cx, cy - sz)
        for k in range(4):
            a1 = (k + 0.5) * math.pi / 2 - math.pi / 2
            a2 = (k + 1) * math.pi / 2 - math.pi / 2
            ctx.line_to(cx + math.cos(a1) * sz * 0.08, cy + math.sin(a1) * sz * 0.08)
            ctx.line_to(cx + math.cos(a2) * sz, cy + math.sin(a2) * sz)
        ctx.close_path()
        ctx.fill()
    alpha = rgba(s)[..., 3]
    # liquid chrome: mostly black reflections broken by hard white streaks
    chrome = [(-1.6, (0.0, 0.0, 0.0)), (-0.75, (0.02, 0.02, 0.03)), (-0.42, (0.3, 0.3, 0.33)), (-0.24, (1, 1, 1)), (-0.14, (0.75, 0.76, 0.8)), (-0.04, (0.04, 0.04, 0.05)), (0.25, (0.0, 0.0, 0.0)), (0.5, (0.22, 0.22, 0.25)), (0.72, (0.96, 0.96, 0.98)), (0.9, (0.55, 0.56, 0.6)), (1.6, (0.15, 0.15, 0.17))]
    rgb = shade_metal(alpha, chrome, tint_noise=0.14, depth=1.7)
    # a faint grey rim so the black parts still read on a dark background
    m = (alpha > 0.5).astype(np.uint8)
    rim = ((cv2.distanceTransform(m, cv2.DIST_L2, 3) < 2.2) & (m > 0)).astype(np.float32)
    rgb = np.maximum(rgb, rim[..., None] * 0.55)
    return np.dstack([np.clip(rgb, 0, 1), alpha])


def renaissance():
    s, ctx = surface()
    ctx.set_source_rgb(1, 1, 1)
    for i in range(3):
        capsule(ctx, i)
        ctx.fill()
    alpha = rgba(s)[..., 3]
    # engraving: scrollwork running down each bar, cut into the gold
    e, ectx = surface()
    ectx.set_source_rgb(1, 1, 1)
    ectx.set_line_cap(cairo.LINE_CAP_ROUND)
    for i in range(3):
        a, b, u, n, L, r = bar_geom(i)
        ectx.set_line_width(3.2)
        capsule(ectx, i, grow=-r * 0.18)  # inner keyline
        ectx.stroke()
        k = 0
        x = r * 0.35
        step = r * 1.05
        while x < L - r * 0.35 + 1:
            side = 1 if k % 2 == 0 else -1
            c = a + u * x
            rr = r * 0.42
            # a C-scroll: an arc that winds into a little spiral
            for j in range(26):
                th = j / 25 * 2.4 * math.pi
                rad = rr * (1 - j / 25 * 0.78)
                q = c + n * side * (rr * 0.25) + (u * math.cos(th) + n * side * math.sin(th)) * rad
                (ectx.move_to if j == 0 else ectx.line_to)(*q)
            ectx.set_line_width(2.6)
            ectx.stroke()
            for lf in (-1, 1):  # two small acanthus leaves off each scroll
                q = c + u * lf * rr * 0.9 - n * side * rr * 0.35
                ectx.save()
                ectx.translate(*q)
                ectx.rotate(math.atan2(u[1], u[0]) + lf * 0.6)
                ectx.scale(rr * 0.42, rr * 0.16)
                ectx.arc(0, 0, 1, 0, 2 * math.pi)
                ectx.restore()
                ectx.fill()
            x += step
            k += 1
        if L < r:  # the small bar: a rosette instead
            c = (a + b) / 2
            for j in range(8):
                th = j * math.pi / 4
                ectx.save()
                ectx.translate(*(c + np.array((math.cos(th), math.sin(th))) * r * 0.38))
                ectx.rotate(th)
                ectx.scale(r * 0.3, r * 0.12)
                ectx.arc(0, 0, 1, 0, 2 * math.pi)
                ectx.restore()
                ectx.fill()
            ectx.arc(*c, r * 0.14, 0, 2 * math.pi)
            ectx.fill()
    eng = cv2.GaussianBlur(rgba(e)[..., 3], (0, 0), 0.7) * alpha
    gold = [(-1.5, (0.18, 0.09, 0.02)), (-0.5, (0.45, 0.27, 0.07)), (-0.12, (0.86, 0.64, 0.24)), (0.0, (1.0, 0.9, 0.55)), (0.12, (0.72, 0.5, 0.16)), (0.5, (0.5, 0.31, 0.08)), (1.5, (0.98, 0.84, 0.48))]
    rgb = shade_metal(alpha, gold, tint_noise=0.06, depth=0.55, extra_height=-eng * 7)
    rgb = rgb * (1 - eng[..., None] * 0.45)  # the cuts hold dark patina
    grain = noise(3, 9, 1)[..., None] * 0.025
    return np.dstack([np.clip(rgb + grain, 0, 1), alpha])


def fauvism():
    cols = [(0.12, 0.22, 0.86), (0.95, 0.24, 0.14), (1.0, 0.76, 0.1)]
    layers = []
    shadow = np.zeros((CH, CW), np.float32)
    rgb = np.zeros((CH, CW, 3), np.float32)
    alpha = np.zeros((CH, CW), np.float32)
    for i in range(3):
        s, ctx = surface()
        a, b, u, n, L, r = bar_geom(i)
        # hand-cut outline: the capsule's edge, wandering a little as scissors do
        pts = []
        N = 90
        rr = np.random.default_rng(30 + i)
        wob = np.convolve(rr.normal(0, 1, N + 20), np.ones(9) / 9, 'same')[10:N + 10]
        for k in range(N):
            th = k / N * 2 * math.pi
            # walk round the capsule
            per = 2 * L + 2 * math.pi * r
            sdist = k / N * per
            if sdist < L:
                q = a + u * sdist + n * r
            elif sdist < L + math.pi * r:
                ang = (sdist - L) / r
                q = b + (n * math.cos(ang) + u * math.sin(ang)) * r
            elif sdist < 2 * L + math.pi * r:
                q = b - u * (sdist - L - math.pi * r) - n * r
            else:
                ang = (sdist - 2 * L - math.pi * r) / r
                q = a + (-n * math.cos(ang) - u * math.sin(ang)) * r
            c = (a + b) / 2
            dirv = (q - c) / (np.linalg.norm(q - c) + 1e-6)
            pts.append(q + dirv * wob[k] * r * 0.16)
        ctx.move_to(*pts[0])
        for k in range(N):
            p0, p1 = pts[k], pts[(k + 1) % N]
            ctx.line_to(*p1)
        ctx.close_path()
        ctx.set_source_rgb(1, 1, 1)
        ctx.fill()
        m = rgba(s)[..., 3]
        shadow = np.maximum(shadow, cv2.GaussianBlur(np.roll(np.roll(m, 7, 0), 5, 1), (0, 0), 5))
        col = np.array(cols[i])
        tex = 1 + noise(14, 40 + i, 3)[..., None] * 0.07  # gouache isn't perfectly flat
        streak = 1 + cv2.GaussianBlur(R.normal(0, 1, (CH, CW)).astype(np.float32), (0, 0), sigmaX=9, sigmaY=2.5)[..., None] * 0.25
        layer = np.clip(col * tex * streak, 0, 1)
        rgb = rgb * (1 - m[..., None]) + layer * m[..., None]
        alpha = np.maximum(alpha, m)
    # black cut-out stars and a seaweed leaf, overlapping the bars like a Matisse collage
    s, ctx = surface()
    ctx.set_source_rgb(1, 1, 1)
    for (x, y, sz, pts, rot) in ((205, 60, 46, 5, 0.3), (300, 200, 30, 6, 1.1), (55, 210, 22, 4, 0.7)):
        cx, cy = P(x, y)
        sz *= SC
        rs = np.random.default_rng(int(x))
        for k in range(pts * 2):
            th = rot + k * math.pi / pts
            rad = sz * (1 if k % 2 == 0 else 0.33) * rs.uniform(0.8, 1.15)
            (ctx.move_to if k == 0 else ctx.line_to)(cx + math.cos(th) * rad, cy + math.sin(th) * rad)
        ctx.close_path()
        ctx.fill()
    star = rgba(s)[..., 3]
    shadow = np.maximum(shadow, cv2.GaussianBlur(np.roll(np.roll(star, 7, 0), 5, 1), (0, 0), 5))
    ink = np.array((0.06, 0.05, 0.08)) * (1 + noise(10, 77, 2)[..., None] * 0.1)
    rgb = rgb * (1 - star[..., None]) + ink * star[..., None]
    alpha = np.maximum(alpha, star)
    # paper shadow where the cut-outs sit on the page
    sh_a = np.clip(shadow * 0.35 - alpha, 0, 1)
    out_a = alpha + sh_a * (1 - alpha)
    out_rgb = np.where(out_a[..., None] > 0, (rgb * alpha[..., None]) / np.maximum(out_a[..., None], 1e-5), 0)
    return np.dstack([np.clip(out_rgb, 0, 1), out_a])


def pointillism(k=1.0):
    s, ctx = surface()
    hues = [((0.94, 0.27, 0.12), (0.98, 0.55, 0.12)), ((0.98, 0.45, 0.1), (1.0, 0.78, 0.2)), ((1.0, 0.7, 0.15), (1.0, 0.88, 0.35))]
    comp = [(0.18, 0.3, 0.85), (0.45, 0.25, 0.8), (0.1, 0.55, 0.75)]
    step = 10.5 * k
    ca, sa = math.cos(math.pi / 4), math.sin(math.pi / 4)
    for gy in np.arange(-CH, CH * 2, step):
        for gx in np.arange(-CW, CW * 2, step):
            x = gx * ca - gy * sa
            y = gx * sa + gy * ca
            if not (0 <= x < CW and 0 <= y < CH):
                continue
            ix, iy = int(x), int(y)
            d = D_ALL[iy, ix]
            if d < 0:
                rad = 4.9 * k * min(1, 0.35 + (-d) / (40 * k))  # big dots inside, thinning to the edge
            elif k == 1 and d < 46 and R.random() < (1 - d / 46) ** 1.6:  # (the bold version keeps a clean edge)
                rad = 4.0 * k * (1 - d / (46 * k)) ** 0.8 * R.uniform(0.5, 1.1)  # a few strays scatter outwards
                x += R.normal(0, 3 * k)
                y += R.normal(0, 3 * k)
            else:
                continue
            bi = LABEL[iy, ix]
            roll = R.random()
            if roll < 0.16:
                col = comp[bi]  # complementary flecks, as Seurat did
            elif roll < 0.6:
                col = hues[bi][0]
            else:
                col = hues[bi][1]
            col = np.clip(np.array(col) + R.normal(0, 0.04, 3), 0, 1)
            ctx.set_source_rgb(*col)
            ctx.arc(x, y, max(0.7, rad), 0, 2 * math.pi)
            ctx.fill()
    return rgba(s)


def impressionism(k=1.0):
    s, ctx = surface()
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    # flow: along each bar, with whirlpools along the two big ones
    vort = []
    for i in (0, 1):
        a, b, u, n, L, r = bar_geom(i)
        for t, spin in ((0.25, 1), (0.7, -1)):
            vort.append((a + u * L * t, r * 0.9, spin))

    def flow(x, y):
        bi = LABEL[int(y), int(x)]
        a, b, u, n, L, r = bar_geom(bi)
        vx, vy = u * 1.0
        for (c, rad, spin) in vort:
            dx, dy = x - c[0], y - c[1]
            dd = math.hypot(dx, dy) + 1e-3
            w = math.exp(-(dd / rad) ** 2) * 2.6
            vx += -dy / dd * spin * w
            vy += dx / dd * spin * w
        return math.atan2(vy, vx)

    blues = [(0.07, 0.17, 0.45), (0.12, 0.27, 0.62), (0.2, 0.4, 0.78), (0.36, 0.56, 0.86), (0.62, 0.76, 0.93), (0.92, 0.95, 0.97)]
    yellows = [(0.98, 0.84, 0.25), (1.0, 0.92, 0.55), (0.95, 0.68, 0.12), (1.0, 0.98, 0.85)]
    a2, b2, u2, n2, L2, r2 = bar_geom(2)
    moon = (a2 + b2) / 2
    for pass_w in (9 * k, 7 * k, 5 * k):
        n_strokes = int(CW * CH / (pass_w * pass_w * 3.2))
        for _ in range(n_strokes):
            x, y = R.uniform(0, CW - 1), R.uniform(0, CH - 1)
            d = D_ALL[int(y), int(x)]
            if d > 3 + R.uniform(0, 6):
                continue
            bi = LABEL[int(y), int(x)]
            if bi == 2:  # the small bar is a yellow star, swirled in rings
                dx, dy = x - moon[0], y - moon[1]
                ang = math.atan2(dy, dx) + math.pi / 2
                ring = math.hypot(dx, dy) / (r2 * 1.1)
                col = yellows[min(3, int(R.random() * 2 + (1 - ring) * 2.2))]
            else:
                ang = flow(x, y)
                k = int(np.clip(R.normal(2.4, 1.2), 0, 5))
                col = blues[k]
            col = np.clip(np.array(col) + R.normal(0, 0.03, 3), 0, 1)
            Ls = pass_w * R.uniform(2.0, 3.4)
            dx, dy = math.cos(ang) * Ls / 2, math.sin(ang) * Ls / 2
            ctx.set_source_rgba(*(col * 0.62), 0.9)  # the darker edge of a loaded stroke
            ctx.set_line_width(pass_w + 1.6)
            ctx.move_to(x - dx, y - dy)
            ctx.line_to(x + dx, y + dy)
            ctx.stroke()
            ctx.set_source_rgba(*col, 1)
            ctx.set_line_width(pass_w)
            ctx.move_to(x - dx, y - dy)
            ctx.line_to(x + dx, y + dy)
            ctx.stroke()
    img = rgba(s)
    lum = cv2.GaussianBlur(img[..., :3].mean(axis=2), (0, 0), 1.0)
    emb = cv2.Sobel(lum, cv2.CV_32F, 1, 1, ksize=3)  # impasto ridges catch the light
    img[..., :3] = np.clip(img[..., :3] + emb[..., None] * 0.35, 0, 1)
    return img


def spring(twig=True, k=1.0):
    s, ctx = surface()
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    # a twig down the middle of each bar (left out for the app icon, where it reads as dark specks on white)
    for i in (range(3) if twig else ()):
        a, b, u, n, L, r = bar_geom(i)
        ctx.set_source_rgb(0.3, 0.19, 0.15)
        ctx.set_line_width(r * 0.16)
        ctx.move_to(*(a - u * r * 0.6))
        ctx.curve_to(*(a + u * L * 0.3 + n * r * 0.2), *(a + u * L * 0.7 - n * r * 0.2), *(b + u * r * 0.6))
        ctx.stroke()
    # leaves poking out of the edges
    for _ in range(46):
        i = int(R.integers(0, 3))
        a, b, u, n, L, r = bar_geom(i)
        t = R.uniform(-0.1, 1.1)
        side = R.choice([-1, 1])
        base = a + u * L * t + n * side * r * 0.62
        ang = math.atan2(*(n * side + u * R.uniform(-0.6, 0.6))[::-1])
        ctx.save()
        ctx.translate(*base)
        ctx.rotate(ang)
        lw = r * R.uniform(0.28, 0.42)
        g = cairo.LinearGradient(0, 0, lw, 0)
        g.add_color_stop_rgb(0, 0.24, 0.5, 0.22)
        g.add_color_stop_rgb(1, 0.5, 0.75, 0.32)
        ctx.set_source(g)
        ctx.move_to(0, 0)
        ctx.curve_to(lw * 0.3, -lw * 0.32, lw * 0.75, -lw * 0.25, lw, 0)
        ctx.curve_to(lw * 0.75, lw * 0.25, lw * 0.3, lw * 0.32, 0, 0)
        ctx.fill()
        ctx.restore()

    def blossom(cx, cy, sz, rot, tone):
        for k in range(5):
            th = rot + k * 2 * math.pi / 5
            ctx.save()
            ctx.translate(cx, cy)
            ctx.rotate(th)
            g = cairo.RadialGradient(0, -sz * 0.1, sz * 0.05, 0, -sz * 0.5, sz * 0.85)
            g.add_color_stop_rgb(0, *tone[0])
            g.add_color_stop_rgb(0.4, *tone[1])
            g.add_color_stop_rgb(1, *tone[2])
            ctx.set_source(g)
            ctx.move_to(0, 0)
            ctx.curve_to(-sz * 0.62, -sz * 0.2, -sz * 0.56, -sz * 0.98, -sz * 0.12, -sz * 0.97)
            ctx.line_to(0, -sz * 0.83)
            ctx.line_to(sz * 0.12, -sz * 0.97)
            ctx.curve_to(sz * 0.56, -sz * 0.98, sz * 0.62, -sz * 0.2, 0, 0)
            ctx.fill_preserve()
            ctx.set_source_rgba(0.8, 0.35, 0.5, 0.3)
            ctx.set_line_width(0.8)
            ctx.stroke()
            ctx.restore()
        for k in range(14):
            th = R.uniform(0, 2 * math.pi)
            l = sz * R.uniform(0.22, 0.42)
            ctx.set_source_rgb(0.86, 0.3, 0.48)
            ctx.set_line_width(1)
            ctx.move_to(cx, cy)
            ctx.line_to(cx + math.cos(th) * l, cy + math.sin(th) * l)
            ctx.stroke()
            ctx.set_source_rgb(1.0, 0.82, 0.3)
            ctx.arc(cx + math.cos(th) * l, cy + math.sin(th) * l, max(1.3, sz / 30), 0, 2 * math.pi)
            ctx.fill()

    if k != 1:
        for i in range(3):
            capsule(ctx, i, grow=-bar_geom(i)[5] * 0.08)
            g = cairo.LinearGradient(*P(0, 0), *P(326, 307))
            g.add_color_stop_rgb(0, 1.0, 0.8, 0.87)
            g.add_color_stop_rgb(1, 0.97, 0.62, 0.74)
            ctx.set_source(g)
            ctx.fill()
    tones = [((0.92, 0.32, 0.52), (1.0, 0.66, 0.78), (1.0, 0.94, 0.96)), ((0.95, 0.5, 0.65), (1.0, 0.8, 0.87), (1, 1, 1)), ((0.85, 0.22, 0.45), (0.98, 0.55, 0.7), (1.0, 0.88, 0.92))]
    # pack blossoms into the bars, biggest first, so the flowers themselves draw the mark
    placed = []
    for sz in ((24, 20, 16, 13, 10) if k == 1 else (24 * k, 20 * k, 16 * k, 13 * k, 10 * k)):
        for _ in range(1400):
            x, y = R.uniform(0, CW - 1), R.uniform(0, CH - 1)
            d = D_ALL[int(y), int(x)]
            if d > -sz * (0.95 if k == 1 else 0.55):
                continue
            if any((x - px) ** 2 + (y - py) ** 2 < ((sz + ps) * 0.62) ** 2 for px, py, ps in placed):
                continue
            placed.append((x, y, sz))
    R.shuffle(placed)
    for (x, y, sz) in placed:
        blossom(x, y, sz * 1.1, R.uniform(0, 6.3), tones[int(R.integers(0, 3))])
    for _ in range(9):  # petals falling off
        i = int(R.integers(0, 3))
        a, b, u, n, L, r = bar_geom(i)
        q = a + u * L * R.uniform(0, 1) + n * R.choice([-1, 1]) * r * R.uniform(1.1, 1.5)
        ctx.save()
        ctx.translate(*q)
        ctx.rotate(R.uniform(0, 6.3))
        ctx.scale(1, 0.55)
        ctx.set_source_rgba(1, 0.78, 0.86, 0.95)
        ctx.arc(0, 0, R.uniform(7, 11), 0, 2 * math.pi)
        ctx.fill()
        ctx.restore()
    return rgba(s)


STYLES = {'spring': spring, 'cyber': cyber, 'fauvism': fauvism, 'renaissance': renaissance, 'pointillism': pointillism, 'impressionism': impressionism}


def save(img, name):
    os.makedirs(OUT, exist_ok=True)
    a8 = (np.clip(img, 0, 1) * 255).astype(np.uint8)
    Image.fromarray(a8, 'RGBA').save(os.path.join(OUT, f'{name}.webp'), quality=86, method=6)
    Image.fromarray(a8, 'RGBA').resize((CW // 2, CH // 2), Image.LANCZOS).save(os.path.join(OUT, f'{name}-s.webp'), quality=82, method=6)
    for i in range(3):  # one image per bar, split by which bar each pixel is nearest
        part = a8.copy()
        part[..., 3] = (part[..., 3] * (LABEL == i)).astype(np.uint8)
        Image.fromarray(part, 'RGBA').save(os.path.join(OUT, f'{name}-{i}.webp'), quality=86, method=6)
        Image.fromarray(part, 'RGBA').resize((CW // 2, CH // 2), Image.LANCZOS).save(os.path.join(OUT, f'{name}-{i}-s.webp'), quality=82, method=6)
    print('drew', name, flush=True)


IN_USE = ['spring', 'pointillism', 'impressionism']  # the others can still be drawn by name
BOLD = 2.2  # how much bigger the detail is in the bold versions


def save_bold(img, name):
    """Bold versions for small logos (sidebar, favicon, app icon): bigger blossoms, dots and strokes,
    because fine detail turns to mush when the whole logo is a few dozen pixels across."""
    a8 = (np.clip(img, 0, 1) * 255).astype(np.uint8)
    Image.fromarray(a8, 'RGBA').save(os.path.join(OUT, f'{name}-b.webp'), quality=92, method=6)
    for i in range(3):
        part = a8.copy()
        part[..., 3] = (part[..., 3] * (LABEL == i)).astype(np.uint8)
        Image.fromarray(part, 'RGBA').save(os.path.join(OUT, f'{name}-{i}-b.webp'), quality=92, method=6)
    print('drew bold', name, flush=True)


if __name__ == '__main__':
    args = sys.argv[1:]
    if args and args[0] == '--bold':  # python3 tools/logo-art/marks.py --bold [style ...]
        for name in args[1:] or IN_USE:
            R = np.random.default_rng(101)
            save_bold(STYLES[name](k=BOLD if name != 'spring' else 1.6), name)
    else:
        for name in args or IN_USE:
            save(STYLES[name](), name)
