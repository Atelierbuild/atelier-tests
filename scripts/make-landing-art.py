"""Draws the six field illustrations on the landing page ("If it takes a team, it belongs here").
Run: python3 scripts/make-landing-art.py  (needs Pillow + numpy). Output: client/assets/landing/fields/*.webp
Everything is drawn from code, so there are no image rights to worry about. To use photos instead,
drop your own film.webp, music.webp, fashion.webp, games.webp, books.webp and events.webp in that folder."""
import math, os, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = os.path.join(os.path.dirname(__file__), '..', 'client', 'assets', 'landing', 'fields')
os.makedirs(OUT, exist_ok=True)
W, H = 1200, 1040  # final size; everything is drawn at 2x and scaled down for smooth edges
S = 2
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'


def font(size):
    try:
        return ImageFont.truetype(FONT, size * S)
    except OSError:
        return ImageFont.load_default()


def P(*v):  # scale coordinates to the 2x canvas
    return [x * S for x in v]


def canvas(top, bottom, glow=None):
    """Vertical gradient background, with an optional soft radial glow (x, y, radius, colour)."""
    w, h = W * S, H * S
    y = np.linspace(0, 1, h)[:, None, None]
    a, b = np.array(top, float), np.array(bottom, float)
    arr = np.repeat(a * (1 - y) + b * y, w, 1)
    if glow:
        gx, gy, gr, gc = glow
        yy, xx = np.mgrid[0:h, 0:w]
        d = np.sqrt((xx - gx * S) ** 2 + (yy - gy * S) ** 2) / (gr * S)
        k = np.clip(1 - d, 0, 1)[..., None] ** 2
        arr = arr * (1 - k) + np.array(gc, float) * k
    return Image.fromarray(arr.clip(0, 255).astype('uint8'), 'RGB').convert('RGBA')


def layer():
    return Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))


def glow_paste(img, lay, blur=30, strength=1):
    """Adds a layer twice: blurred underneath as a glow, then sharp on top."""
    g = lay.filter(ImageFilter.GaussianBlur(blur * S))
    for _ in range(strength):
        img.alpha_composite(g)
    img.alpha_composite(lay)


def finish(img, name, seed=0, grain=7):
    img = img.convert('RGB').resize((W, H), Image.LANCZOS)
    rng = np.random.default_rng(seed)
    arr = np.asarray(img).astype(np.int16)
    arr += rng.integers(-grain, grain + 1, arr.shape[:2])[..., None]
    # darker bottom, where the card's title sits
    fade = np.linspace(0, 1, H)[:, None, None] ** 2.2 * 0.55
    arr = (arr * (1 - fade)).clip(0, 255).astype('uint8')
    Image.fromarray(arr).save(os.path.join(OUT, name + '.webp'), 'WEBP', quality=82, method=6)
    print('wrote', name)


def dust(d, n, color, seed, area=(0, 0, W, H), rmax=3):
    random.seed(seed)
    for _ in range(n):
        x, y = random.uniform(area[0], area[2]), random.uniform(area[1], area[3])
        r = random.uniform(0.6, rmax)
        a = random.randint(40, 160)
        d.ellipse(P(x - r, y - r, x + r, y + r), fill=color + (a,))


# ---------------------------------------------------------------- Film & TV
def film():
    img = canvas((40, 6, 10), (8, 2, 4), glow=(860, 160, 760, (150, 20, 40)))
    # spotlight cone from the top right
    cone = layer()
    d = ImageDraw.Draw(cone)
    d.polygon(P(1010, -40, 1110, -40, 980, 1040, 380, 1040), fill=(255, 220, 190, 34))
    cone = cone.filter(ImageFilter.GaussianBlur(26 * S))
    img.alpha_composite(cone)
    lay = layer()
    d = ImageDraw.Draw(lay)
    ink = (16, 6, 9, 255)
    rim = (255, 120, 120, 255)
    # tripod
    for x2 in (560, 720, 860):
        d.line(P(720, 560, x2, 930), fill=ink, width=14 * S)
    d.line(P(720, 560, 720, 900), fill=ink, width=10 * S)
    # camera body, lens, film reels
    d.rounded_rectangle(P(600, 420, 860, 570), radius=18 * S, fill=ink, outline=rim, width=3 * S)
    d.rectangle(P(860, 455, 980, 535), fill=ink, outline=rim, width=3 * S)
    d.polygon(P(980, 440, 1050, 410, 1050, 580, 980, 550), fill=ink, outline=rim)
    for cx, cy, r in ((640, 330, 92), (820, 330, 92)):
        d.ellipse(P(cx - r, cy - r, cx + r, cy + r), fill=ink, outline=rim, width=3 * S)
        for k in range(6):
            a = k * math.pi / 3
            hx, hy = cx + math.cos(a) * 48, cy + math.sin(a) * 48
            d.ellipse(P(hx - 16, hy - 16, hx + 16, hy + 16), fill=(60, 14, 22, 255))
        d.ellipse(P(cx - 12, cy - 12, cx + 12, cy + 12), fill=rim)
    d.rectangle(P(612, 400, 848, 425), fill=ink)
    # red recording light
    d.ellipse(P(820, 440, 840, 460), fill=(255, 60, 70, 255))
    glow_paste(img, lay, blur=14)
    # clapperboard, tilted, upper left
    clap = Image.new('RGBA', P(380, 330), (0, 0, 0, 0))
    c = ImageDraw.Draw(clap)
    c.rounded_rectangle(P(10, 110, 370, 320), radius=10 * S, fill=(22, 14, 16, 255), outline=(240, 230, 225, 255), width=4 * S)
    c.rectangle(P(10, 60, 370, 108), fill=(240, 236, 230, 255))
    for i in range(6):
        x = 10 + i * 64
        c.polygon(P(x, 60, x + 32, 60, x + 54, 108, x + 22, 108), fill=(20, 14, 16, 255))
    f = font(30)
    for i, t in enumerate(('SCENE 12', 'TAKE 3', 'ROLL A')):
        c.text(P(36, 140 + i * 52), t, fill=(240, 236, 230, 255), font=f)
    c.line(P(10, 190, 370, 190), fill=(120, 110, 110, 255), width=2 * S)
    c.line(P(10, 242, 370, 242), fill=(120, 110, 110, 255), width=2 * S)
    clap = clap.rotate(-12, resample=Image.BICUBIC, expand=True)
    img.alpha_composite(clap, tuple(P(90, 110)))
    d2 = ImageDraw.Draw(img)
    dust(d2, 70, (255, 210, 200), 3, (880, 0, 1180, 900))
    finish(img, 'film', 1)


# ---------------------------------------------------------------- Music
def music():
    img = canvas((14, 10, 60), (4, 4, 22), glow=(820, 300, 700, (60, 40, 200)))
    lay = layer()
    d = ImageDraw.Draw(lay)
    # vinyl record, partly off the right edge
    cx, cy, R = 900, 330, 300
    d.ellipse(P(cx - R, cy - R, cx + R, cy + R), fill=(10, 10, 16, 255))
    for r in range(110, R - 6, 9):
        d.ellipse(P(cx - r, cy - r, cx + r, cy + r), outline=(40, 40, 70, 255), width=S)
    d.ellipse(P(cx - 100, cy - 100, cx + 100, cy + 100), fill=(255, 70, 150, 255))
    d.ellipse(P(cx - 12, cy - 12, cx + 12, cy + 12), fill=(10, 10, 16, 255))
    # light streak across the grooves
    sh = layer()
    s = ImageDraw.Draw(sh)
    s.pieslice(P(cx - R, cy - R, cx + R, cy + R), 200, 230, fill=(160, 170, 255, 60))
    lay.alpha_composite(sh.filter(ImageFilter.GaussianBlur(6 * S)))
    # tone arm
    d.line(P(1140, 60, 1060, 300, 960, 380), fill=(200, 205, 230, 255), width=10 * S, joint='curve')
    d.ellipse(P(1120, 40, 1160, 80), fill=(200, 205, 230, 255))
    glow_paste(img, lay, blur=20)
    # mixing desk: faders with glowing caps
    desk = layer()
    d = ImageDraw.Draw(desk)
    d.rounded_rectangle(P(60, 520, 760, 860), radius=22 * S, fill=(16, 14, 40, 255), outline=(70, 70, 160, 255), width=2 * S)
    random.seed(4)
    cols = [(90, 120, 255), (160, 90, 255), (255, 80, 170)]
    for i in range(9):
        x = 110 + i * 72
        d.rounded_rectangle(P(x - 4, 560, x + 4, 820), radius=4 * S, fill=(40, 40, 80, 255))
        y = random.randint(600, 780)
        d.rounded_rectangle(P(x - 20, y - 12, x + 20, y + 12), radius=5 * S, fill=cols[i % 3] + (255,))
        for k in range(8):  # level meter
            ly = 545 - k * 0
        for k in range(10):
            on = k < random.randint(3, 10)
            d.rectangle(P(x - 16 + 0, 530 - k * 0, x - 16, 530), fill=(0, 0, 0, 0))
    glow_paste(img, desk, blur=10)
    # waveform across the top left
    wave = layer()
    d = ImageDraw.Draw(wave)
    pts = []
    for x in range(40, 640, 6):
        a = math.sin(x / 22) * math.sin(x / 90) * 90
        pts.append((x, 240 + a))
    for i, (x, y) in enumerate(pts):
        d.line(P(x, 240 - (y - 240), x, y), fill=(140, 160, 255, 210), width=3 * S)
    glow_paste(img, wave, blur=12, strength=2)
    finish(img, 'music', 2)


# ---------------------------------------------------------------- Fashion
def fashion():
    img = canvas((60, 18, 38), (22, 6, 16), glow=(760, 360, 700, (190, 70, 110)))
    lay = layer()
    d = ImageDraw.Draw(lay)
    body = (250, 214, 208, 255)
    seam = (200, 150, 150, 255)
    # dress form: torso built from a smooth outline
    cx = 760
    pts = []
    prof = [(0, 70), (40, 150), (110, 175), (200, 160), (270, 128), (330, 150), (420, 185), (480, 175), (500, 120)]
    left = [(cx - w, 170 + y) for y, w in prof]
    right = [(cx + w, 170 + y) for y, w in reversed(prof)]
    d.polygon([v * S for p in left + right for v in p], fill=body)
    d.ellipse(P(cx - 40, 130, cx + 40, 190), fill=body)  # neck cap
    d.line(P(cx, 200, cx, 660), fill=seam, width=3 * S)
    d.arc(P(cx - 170, 350, cx + 170, 520), 200, 340, fill=seam, width=3 * S)
    # stand
    d.rectangle(P(cx - 9, 670, cx + 9, 930), fill=(40, 26, 30, 255))
    for x2 in (cx - 150, cx + 150, cx):
        d.line(P(cx, 925, x2, 980 if x2 == cx else 960), fill=(40, 26, 30, 255), width=12 * S)
    # a draped skirt from the waist, with folds
    skirt = [(cx - 150, 450), (cx + 150, 450), (cx + 250, 700), (cx + 120, 690), (cx, 705), (cx - 120, 690), (cx - 250, 700)]
    d.polygon([v * S for p in skirt for v in p], fill=(232, 60, 110, 255))
    for k in range(-3, 4):
        d.line(P(cx + k * 40, 460, cx + k * 72, 695), fill=(196, 38, 88, 255), width=4 * S)
    d.rectangle(P(cx - 152, 440, cx + 152, 462), fill=(150, 20, 60, 255))  # waistband
    # measuring tape hung round the neck, with tick marks
    for side in (-1, 1):
        pts = [(cx + side * 34, 196), (cx + side * 70, 250), (cx + side * 92, 340), (cx + side * 96, 430)]
        d.line([v * S for p in pts for v in p], fill=(255, 205, 80, 255), width=14 * S, joint='curve')
        for t in range(206, 430, 18):
            x = cx + side * (34 + (t - 196) * 0.27)
            d.line(P(x - 6, t, x + 6, t), fill=(150, 110, 30, 255), width=2 * S)
    glow_paste(img, lay, blur=24)
    # fabric swatches fanned on the left
    random.seed(9)
    sw_cols = [(255, 150, 180), (120, 40, 80), (250, 230, 220), (230, 90, 120), (90, 30, 60)]
    for i, col in enumerate(sw_cols):
        sw = Image.new('RGBA', P(170, 230), col + (255,))
        sd = ImageDraw.Draw(sw)
        for k in range(0, 230, 14):
            sd.line(P(0, k, 170, k + 30), fill=tuple(max(0, c - 25) for c in col) + (255,), width=S)
        sw = sw.rotate(-28 + i * 12, resample=Image.BICUBIC, expand=True)
        img.alpha_composite(sw, tuple(P(70 + i * 38, 140 + abs(i - 2) * 16)))
    finish(img, 'fashion', 3)


# ---------------------------------------------------------------- Games & tech
def games():
    img = canvas((6, 22, 46), (2, 10, 24), glow=(700, 380, 680, (20, 110, 170)))
    # perspective grid floor
    grid = layer()
    d = ImageDraw.Draw(grid)
    hz = 560
    vx = 640
    for k in range(-14, 15):
        d.line(P(vx, hz, vx + k * 140, H + 40), fill=(60, 230, 255, 120), width=2 * S)
    y = hz
    step = 8
    while y < H + 20:
        d.line(P(0, y, W, y), fill=(60, 230, 255, 110), width=2 * S)
        step *= 1.32
        y += step
    glow_paste(img, grid, blur=6)
    # floating pixel blocks
    pix = layer()
    d = ImageDraw.Draw(pix)
    random.seed(11)
    for _ in range(22):
        s = random.choice((18, 26, 34))
        x, y = random.uniform(40, 1160), random.uniform(40, 470)
        col = random.choice([(80, 240, 255), (120, 255, 190), (255, 90, 200)])
        d.rectangle(P(x, y, x + s, y + s), fill=col + (220,))
    glow_paste(img, pix, blur=10)
    # game controller
    lay = layer()
    d = ImageDraw.Draw(lay)
    body = (14, 26, 44, 255)
    edge = (90, 230, 255, 255)
    cx, cy = 700, 330
    d.rounded_rectangle(P(cx - 260, cy - 90, cx + 260, cy + 90), radius=90 * S, fill=body, outline=edge, width=4 * S)
    d.ellipse(P(cx - 320, cy - 40, cx - 120, cy + 190), fill=body, outline=edge, width=4 * S)
    d.ellipse(P(cx + 120, cy - 40, cx + 320, cy + 190), fill=body, outline=edge, width=4 * S)
    d.rounded_rectangle(P(cx - 240, cy - 70, cx + 240, cy + 80), radius=70 * S, fill=body)
    # d-pad
    d.rectangle(P(cx - 200, cy - 14, cx - 120, cy + 14), fill=edge)
    d.rectangle(P(cx - 174, cy - 40, cx - 146, cy + 40), fill=edge)
    # face buttons
    for (bx, by), col in zip(((cx + 160, cy - 40), (cx + 200, cy), (cx + 160, cy + 40), (cx + 120, cy)), ((255, 90, 200), (120, 255, 190), (80, 240, 255), (255, 210, 90))):
        d.ellipse(P(bx - 16, by - 16, bx + 16, by + 16), fill=col + (255,))
    d.ellipse(P(cx - 80, cy + 30, cx - 20, cy + 90), fill=(30, 50, 80, 255), outline=edge, width=2 * S)
    d.ellipse(P(cx + 20, cy + 30, cx + 80, cy + 90), fill=(30, 50, 80, 255), outline=edge, width=2 * S)
    glow_paste(img, lay, blur=22, strength=2)
    # a little code on the left
    d = ImageDraw.Draw(img)
    f = font(20)
    for i, t in enumerate(('if (player.jump) {', '  vel.y = -12;', '  play("boing");', '}')):
        d.text(P(70, 90 + i * 34), t, fill=(120, 255, 200, 170), font=f)
    finish(img, 'games', 4)


# ---------------------------------------------------------------- Books & comics
def books():
    img = canvas((34, 16, 56), (12, 6, 22), glow=(640, 320, 720, (120, 60, 190)))
    # burst behind the book
    burst = layer()
    d = ImageDraw.Draw(burst)
    cx, cy = 640, 330
    for k in range(28):
        a = k * math.pi * 2 / 28
        b = a + math.pi / 28
        d.polygon(P(cx, cy, cx + math.cos(a) * 900, cy + math.sin(a) * 900, cx + math.cos(b) * 900, cy + math.sin(b) * 900), fill=(190, 120, 255, 22 if k % 2 else 0))
    img.alpha_composite(burst)
    lay = layer()
    d = ImageDraw.Draw(lay)
    paper = (250, 244, 232, 255)
    # open book: two curved pages
    L = [(640, 300), (520, 270), (380, 272), (240, 300), (240, 720), (380, 690), (520, 690), (640, 720)]
    R = [(640, 300), (760, 270), (900, 272), (1040, 300), (1040, 720), (900, 690), (760, 690), (640, 720)]
    d.polygon([v * S for p in L for v in p], fill=paper)
    d.polygon([v * S for p in R for v in p], fill=paper)
    d.line(P(640, 300, 640, 720), fill=(200, 190, 175, 255), width=4 * S)
    # comic panels on the right page
    ink = (30, 20, 40, 255)
    panels = [(700, 320, 860, 470), (875, 320, 1010, 470), (700, 490, 1010, 680)]
    pcols = [(255, 120, 160), (120, 200, 255), (255, 210, 90)]
    for (x0, y0, x1, y1), col in zip(panels, pcols):
        d.rectangle(P(x0, y0, x1, y1), fill=col + (255,), outline=ink, width=4 * S)
    d.ellipse(P(740, 360, 820, 440), fill=(255, 240, 230, 255), outline=ink, width=3 * S)  # a face
    d.polygon(P(900, 450, 990, 350, 960, 460), fill=(255, 255, 255, 255), outline=ink)  # a lightning bolt
    # speech bubble breaking out of the last panel
    d.ellipse(P(760, 520, 960, 640), fill=(255, 255, 255, 255), outline=ink, width=4 * S)
    d.polygon(P(800, 620, 780, 680, 840, 630), fill=(255, 255, 255, 255))
    f = font(46)
    d.text(P(790, 552), 'POW!', fill=(220, 40, 90, 255), font=f)
    # lines of text on the left page
    for i in range(10):
        y = 330 + i * 34
        w = 330 if i % 4 != 3 else 190
        d.rounded_rectangle(P(290, y, 290 + w, y + 10), radius=5 * S, fill=(190, 180, 170, 255))
    glow_paste(img, lay, blur=30)
    d = ImageDraw.Draw(img)
    dust(d, 90, (230, 200, 255), 5, (0, 0, W, 300))
    finish(img, 'books', 5)


# ---------------------------------------------------------------- Events & stage
def events():
    img = canvas((50, 12, 8), (12, 4, 4), glow=(620, 420, 640, (220, 70, 30)))
    beams = layer()
    d = ImageDraw.Draw(beams)
    cols = [(255, 170, 80), (255, 90, 60), (255, 220, 140), (255, 120, 170)]
    for i, (x, tx) in enumerate(((120, 520), (360, 700), (840, 560), (1080, 820), (600, 600))):
        c = cols[i % 4]
        d.polygon(P(x - 10, -10, x + 10, -10, tx + 120, 760, tx - 120, 760), fill=c + (46,))
    beams = beams.filter(ImageFilter.GaussianBlur(14 * S))
    img.alpha_composite(beams)
    lay = layer()
    d = ImageDraw.Draw(lay)
    # lights rig
    d.rectangle(P(40, 40, 1160, 58), fill=(20, 8, 6, 255))
    for x in (120, 360, 600, 840, 1080):
        d.rounded_rectangle(P(x - 26, 52, x + 26, 96), radius=8 * S, fill=(20, 8, 6, 255))
        d.ellipse(P(x - 16, 80, x + 16, 106), fill=(255, 230, 180, 255))
    # stage and a performer with a mic stand
    d.rectangle(P(0, 700, W, 760), fill=(24, 8, 6, 255))
    d.ellipse(P(570, 470, 620, 520), fill=(14, 4, 4, 255))  # head
    d.polygon(P(560, 525, 630, 525, 650, 700, 540, 700), fill=(14, 4, 4, 255))
    d.line(P(625, 540, 690, 470), fill=(14, 4, 4, 255), width=18 * S)  # arm up
    d.line(P(560, 545, 520, 620), fill=(14, 4, 4, 255), width=18 * S)
    d.line(P(500, 600, 500, 700), fill=(14, 4, 4, 255), width=6 * S)
    glow_paste(img, lay, blur=8)
    # crowd silhouettes in front
    crowd = layer()
    d = ImageDraw.Draw(crowd)
    random.seed(21)
    x = -30
    while x < W + 40:
        h = random.uniform(150, 230)
        r = random.uniform(30, 40)
        base = H + 20
        d.ellipse(P(x - r, base - h - r, x + r, base - h + r), fill=(6, 2, 2, 255))
        d.rounded_rectangle(P(x - r * 1.6, base - h + r * 0.6, x + r * 1.6, base + 40), radius=30 * S, fill=(6, 2, 2, 255))
        if random.random() < 0.35:
            side = random.choice((-1, 1))
            d.line(P(x + side * r, base - h + 20, x + side * (r + 40), base - h - 110), fill=(6, 2, 2, 255), width=20 * S)
        x += random.uniform(55, 85)
    img.alpha_composite(crowd)
    d = ImageDraw.Draw(img)
    dust(d, 140, (255, 220, 180), 7, (100, 100, 1100, 700))
    finish(img, 'events', 6)


# ---------------------------------------------------------------- Bento cards
def timeline():
    """One timeline, every discipline: phase lanes with coloured task bars and the people on them."""
    global W, H
    W, H = 1400, 640
    img = canvas((20, 18, 70), (8, 8, 30), glow=(1050, 200, 700, (70, 50, 200)))
    lay = layer()
    d = ImageDraw.Draw(lay)
    x0 = 760
    for i, name in enumerate(('Script', 'Design', 'Music', 'Build', 'Edit')):
        y = 110 + i * 92
        d.line(P(x0, y + 30, W - 40, y + 30), fill=(70, 70, 140, 255), width=S)
    random.seed(13)
    cols = [(244, 49, 127), (59, 130, 246), (16, 185, 129), (245, 158, 11), (139, 92, 246)]
    for i in range(5):
        y = 110 + i * 92
        x = x0 + random.randint(0, 140)
        for k in range(random.randint(2, 3)):
            w = random.randint(140, 280)
            if x + w > W - 40:
                break
            c = cols[(i + k) % 5]
            d.rounded_rectangle(P(x, y + 8, x + w, y + 52), radius=14 * S, fill=c + (235,))
            d.ellipse(P(x + 10, y + 16, x + 38, y + 44), fill=(255, 255, 255, 230))
            d.rounded_rectangle(P(x + 48, y + 24, x + min(w - 20, 160), y + 34), radius=5 * S, fill=(255, 255, 255, 150))
            x += w + random.randint(20, 70)
    # "today" line
    d.line(P(1010, 70, 1010, 590), fill=(255, 255, 255, 200), width=3 * S)
    d.ellipse(P(1000, 58, 1020, 78), fill=(255, 255, 255, 255))
    glow_paste(img, lay, blur=16)
    finish(img, 'timeline', 7, grain=5)


def terms():
    """Fair terms, written down: a role agreement with the share, the pay and two signatures."""
    global W, H
    W, H = 900, 520
    img = canvas((40, 16, 8), (14, 6, 4), glow=(450, 200, 500, (180, 80, 30)))
    paper = Image.new('RGBA', P(420, 520), (250, 244, 232, 255))
    d = ImageDraw.Draw(paper)
    ink = (60, 40, 30, 255)
    f, fb = font(22), font(30)
    d.text(P(36, 36), 'ROLE AGREEMENT', fill=(190, 90, 40, 255), font=f)
    d.text(P(36, 76), 'Cinematographer', fill=ink, font=fb)
    for i in range(3):
        d.rounded_rectangle(P(36, 140 + i * 28, 380 - i * 50, 150 + i * 28), radius=5 * S, fill=(210, 200, 185, 255))
    d.rounded_rectangle(P(36, 236, 384, 316), radius=14 * S, fill=(255, 232, 210, 255))
    d.text(P(56, 252), '10% share', fill=(200, 80, 30, 255), font=fb)
    d.text(P(56, 288), '+ ₦80,000 per episode', fill=ink, font=f)
    for j, x in enumerate((36, 220)):
        d.line(P(x, 440, x + 160, 440), fill=(150, 140, 130, 255), width=2 * S)
        pts = [(x + 10 + t * 7, 425 - math.sin(t * 0.9 + j) * 14 - (t % 5) * 2) for t in range(20)]
        d.line([v * S for p in pts for v in p], fill=(40, 60, 160, 255), width=3 * S, joint='curve')
    paper = paper.rotate(7, resample=Image.BICUBIC, expand=True)
    sh = Image.new('RGBA', paper.size, (0, 0, 0, 0))
    sh.paste((0, 0, 0, 160), mask=paper.split()[3])
    paper = paper.resize((int(paper.width * 0.78), int(paper.height * 0.78)), Image.LANCZOS)
    sh = sh.resize(paper.size)
    img.alpha_composite(sh.filter(ImageFilter.GaussianBlur(24 * S)), tuple(P(290, 50)))
    img.alpha_composite(paper, tuple(P(270, 30)))
    finish(img, 'terms', 8, grain=6)


def credits():
    """Credit that follows you: an end-credits roll."""
    global W, H
    W, H = 900, 520
    img = canvas((6, 22, 40), (2, 8, 16), glow=(450, 180, 520, (20, 90, 130)))
    d = ImageDraw.Draw(img)
    f, fb = font(20), font(24)
    rows = [('Directed by', 'Emmanuel Adams'), ('Screenplay', 'Helena Hills'), ('Cinematography', 'Carlo Emilio'), ('Editor', 'Marina Rueda'), ('Sound', 'Daniel Jay Park')]
    cx = 450
    for i, (role, name) in enumerate(rows):
        y = 50 + i * 62
        a = int(255 * max(0.2, 1 - abs(i - 1.5) * 0.28))
        d.text(P(cx - 20, y), role, fill=(120, 200, 230, a), font=f, anchor='ra')
        d.text(P(cx + 20, y - 2), name, fill=(240, 248, 255, a), font=fb, anchor='la')
    finish(img, 'credits', 9, grain=6)


if __name__ == '__main__':
    film()
    music()
    fashion()
    games()
    books()
    events()
    timeline()
    terms()
    credits()
