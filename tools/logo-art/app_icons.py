"""Makes the installed app's icons from the Spring logo (drawn by marks.py, without its twig).

Android draws the app's splash screen from these too (the icon on the manifest's dark background).
    python3 tools/logo-art/app_icons.py
"""
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(__file__)
OUT = os.path.join(HERE, '..', '..', 'client', 'assets', 'app')
BG = (255, 255, 255, 255)  # white behind the blossom
UNIT = 2.0  # spring.webp is drawn at 2 px per logo unit, with 40 units of room around the mark
MARK_W, MARK_H, PAD = 326, 307, 40


def spring_art():
    """The Spring logo without its twig (dark specks between the blossoms look like dirt on white)."""
    sys.path.insert(0, HERE)
    import marks

    marks.R = np.random.default_rng(101)
    # the bold Spring (bigger blossoms on a soft pink base): fine detail turns to mush at icon size
    return Image.fromarray((np.clip(marks.spring(twig=False, k=1.6), 0, 1) * 255).astype(np.uint8), 'RGBA')


ART = spring_art()


def icon(size, mark_share, name, bg=BG):
    """mark_share: how much of the icon's width the three bars take up (the petals spill a little past them)."""
    art = ART.copy()
    k = size * mark_share / (MARK_W * UNIT)  # scale so the bars are the right width
    art = art.resize((round(art.width * k), round(art.height * k)), Image.LANCZOS)
    canvas = Image.new('RGBA', (size, size), bg)
    # centre the bars themselves (not the padded picture), nudged up a touch as the old icon was
    bx = (size - MARK_W * UNIT * k) / 2 - PAD * UNIT * k
    by = (size - MARK_H * UNIT * k) / 2 - PAD * UNIT * k - size * 0.01
    canvas.alpha_composite(art, (round(bx), round(by)))
    (canvas if bg[3] < 255 else canvas.convert('RGB')).save(os.path.join(OUT, name), optimize=False)
    print('made', name)


def monochrome(size, mark_share, name):
    """The plain three-bar logo in one colour on transparent: Android's themed icons recolour it to
    match the wallpaper, so it must be a flat shape rather than the blossom."""
    import cairocffi as cairo
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, size, size)
    ctx = cairo.Context(surf)
    k = size * mark_share / MARK_W
    ctx.translate((size - MARK_W * k) / 2, (size - MARK_H * k) / 2 - size * 0.01)
    ctx.scale(k, k)
    ctx.set_source_rgb(1, 1, 1)
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    for (x1, y1, x2, y2, w) in ((177.4, 59.4, 59.4, 245.5, 86.3), (236.9, 139.6, 166.1, 253.1, 77.1), (281.3, 221.5, 261.7, 252.9, 62.7)):
        ctx.set_line_width(w)
        ctx.move_to(x1, y1)
        ctx.line_to(x2, y2)
        ctx.stroke()
    surf.write_to_png(os.path.join(OUT, name))
    print('made', name)


CLEAR = (0, 0, 0, 0)
# Plain icons: just the logo, no background. Android's splash screen shows these on the app's own
# background colour, and the install prompt and notifications use them too.
icon(512, 0.8, 'icon-512.png', CLEAR)
icon(192, 0.8, 'icon-192.png', CLEAR)
icon(180, 0.68, 'apple-touch-icon.png')  # iPhone/iPad home screen (iOS can't show a clear background)
icon(512, 0.56, 'icon-maskable-512.png')  # the home-screen icon on Android, on white; Android crops this to a circle/squircle: keep the mark inside the safe zone
monochrome(512, 0.54, 'icon-monochrome-512.png')  # Android themed icons
