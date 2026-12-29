"""Fake hives as the game's hive view shows them, to train the scanner on.

The view looks into deep cells: the walls hide part of each face, level numbers and beequips are large, combos are
outlined, and radioactive bees have an orange badge. Neighbors stick into each other's crops, so this draws a whole
hive and cuts the cells out of it like the scanner does.
"""
import math

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from scanner.hive_vision import CANON_CENTERS, CANON_H, CANON_PITCH, CANON_R, CANON_W
from scanner.train_detector import _alpha_paste, _hex_poly, _tint_decal

SCALE = 1.4  # drawn a bit larger than the scanner's grid
R = CANON_R * SCALE
FONTS = ('arialbd.ttf', 'seguibl.ttf', 'tahomabd.ttf', 'calibrib.ttf', 'ariblk.ttf', 'DejaVuSans-Bold.ttf')
FILLS = {
    'Common': (62, 112, 165), 'Rare': (244, 238, 238), 'Epic': (15, 228, 252),
    'Legendary': (255, 246, 90), 'Mythic': (248, 190, 205), 'Event': (125, 243, 188),
}  # BGR
# A mutated bee's level has the color of its mutation (RGB).
MUTATIONS = [None, 'Gather Amount', 'Movespeed', 'Convert Rate', 'Energy', 'Attack',
             'Ability Rate', 'Critical Chance', 'Instant Conversion']
LEVELS = [(255, 255, 255), (206, 255, 128), (79, 184, 240), (254, 202, 65), (172, 140, 88),
          (232, 58, 54), (184, 165, 237), (71, 207, 114), (243, 254, 30)]
GOLD = (18, 166, 248)


def _fonts():
    found = []
    sizes = (26, 28, 30, 32, 34, 36, 38, 40)
    for name in FONTS:
        for size in sizes:
            try:
                found.append(ImageFont.truetype(name, size))
            except OSError:
                break
    if not found:
        raise RuntimeError('No bold font found to draw level numbers with')
    return found


def _jitter(color, rng, by=12):
    return tuple(int(np.clip(c + rng.randint(-by, by), 0, 255)) for c in color)


def _shade(img, poly, color, rng):
    """Fill a hexagon with a color that gets a little darker toward one side."""
    mask = np.zeros(img.shape[:2], np.uint8)
    cv2.fillConvexPoly(mask, poly, 255, cv2.LINE_AA)
    x, y, w, h = cv2.boundingRect(poly)
    x, y = max(0, x), max(0, y)
    part = img[y:y + h, x:x + w].astype(np.float32)
    lo = rng.uniform(0.80, 1.0)
    ramp = np.linspace(lo, 1.0, part.shape[0])
    if rng.random() < 0.3:
        ramp = ramp[::-1]
    fill = np.array(color, np.float32)[None, None] * ramp[:, None, None]
    alpha = mask[y:y + h, x:x + w, None] / 255.0
    img[y:y + h, x:x + w] = (part * (1 - alpha) + fill * alpha).astype(np.uint8)


def _outline(img, cells, rng):
    """Colored combo band with two dark edges around a cluster of 2 to 6 cells."""
    rad = CANON_R * rng.uniform(0.92, 1.0)
    edges = {}
    for cell in cells:
        cx, cy = CANON_CENTERS[cell]
        outer = [(cx + CANON_R * math.cos(k * math.pi / 3), cy + CANON_R * math.sin(k * math.pi / 3)) for k in range(6)]
        inner = [(cx + rad * math.cos(k * math.pi / 3), cy + rad * math.sin(k * math.pi / 3)) for k in range(6)]
        for (oa, ob), (ia, ib) in zip(zip(outer, outer[1:] + outer[:1]), zip(inner, inner[1:] + inner[:1])):
            key = frozenset((round(p[0]), round(p[1])) for p in (oa, ob))
            edges[key] = None if key in edges else (ia, ib)
    palette = (
        (175, 110, 235),  # pink/magenta
        (225, 150, 190),  # lavender/purple
        (90, 215, 95),    # bright green
        (95, 165, 235),   # copper/tan
        (230, 195, 95),   # cyan/blue
        (85, 205, 240),   # gold
    )
    width = int(R * rng.uniform(0.10, 0.18))
    band = _jitter(palette[rng.randint(0, len(palette) - 1)], rng, 22)
    dark = _jitter((30, 32, 40), rng, 15)
    segs = [[tuple(int(v * SCALE) for v in p) for p in edge] for edge in edges.values() if edge]
    for color, w in ((dark, width + 7), (band, width)):
        for a, b in segs:
            cv2.line(img, a, b, color, w, cv2.LINE_AA)
            cv2.circle(img, a, w // 2, color, -1, cv2.LINE_AA)
            cv2.circle(img, b, w // 2, color, -1, cv2.LINE_AA)


def render_hive(classes, bee_meta, decals, beequips, rng, fonts, glyphs=None, perspective=False):
    """Return legacy BGR crops, or both RGB crop sizes with labels when glyphs are supplied."""
    H, W = int(CANON_H * SCALE), int(CANON_W * SCALE)
    bees = [c for c in classes if c != '_EMPTY']
    wall = _jitter(((95, 175, 200), (60, 60, 70), (200, 120, 60), (60, 160, 60), (150, 60, 170))[rng.randint(0, 4)], rng, 30)
    img = np.full((H, W, 3), wall, np.uint8)
    filled = 50 if rng.random() < 0.75 else rng.randint(25, 49)
    look = rng.uniform(0.10, 0.30), rng.uniform(-0.06, 0.06)  # how far the back of a cell shifts at the top and bottom
    p_gifted = rng.uniform(0.15, 0.95)
    gold, glow = _jitter(GOLD, rng, 20), _jitter((25, 245, 252), rng, 10)
    hard_bees = ('Bear', 'Puppy', 'Tabby', 'Bumble', 'Rad', 'Hasty', 'Stubborn',
                 'Commander', 'Lion', 'Crimson', 'Buoyant', 'Tadpole', 'Rage', 'Fire', 'Diamond', 'Shy')
    items = []
    for i in range(50):
        c, r = i % 5 + 1, i // 5 + 1
        x, y = (v * SCALE for v in CANON_CENTERS[(c, r)])
        if i >= filled:
            if rng.random() < 0.6:
                cv2.polylines(img, [_hex_poly(x, y, R * 0.94)], True, _jitter((20, 110, 170), rng, 20), 6, cv2.LINE_AA)
            items.append(('_EMPTY', False))
            continue
        name = bees[rng.randint(0, len(bees) - 1)]
        if perspective and rng.random() < .32:
            name = hard_bees[rng.randint(0, len(hard_bees) - 1)]
        meta = bee_meta[name]
        gifted, radioactive = rng.random() < p_gifted, rng.random() < 0.18
        items.append((name, gifted))
        dy = look[0] * (r - 5.5) / 4.5 * R  # the top rows are seen from below
        dx = (look[1] - 0.03 * (c - 3)) * R
        cv2.fillConvexPoly(img, _hex_poly(x, y, R * 1.01), gold, cv2.LINE_AA)
        # A gifted bee's glow lights up the walls around it and spills onto neighboring rims.
        lit = rng.uniform(0.0, 0.7) if gifted else 0
        walls = tuple(int(a * (1 - lit) + b * lit) for a, b in zip(_jitter((14, 128, 208), rng, 14), glow))
        cv2.fillConvexPoly(img, _hex_poly(x, y, R * 0.89), walls, cv2.LINE_AA)
        if gifted and rng.random() < 0.70:
            cv2.polylines(img, [_hex_poly(x, y, R * 1.03)], True, glow, rng.randint(4, 8), cv2.LINE_AA)
        back = _hex_poly(x + dx * 0.4, y + dy * 0.4, R * 0.84)
        inner = _hex_poly(x + dx, y + dy, R * (rng.uniform(0.68, 0.78) if gifted else 0.82))
        fill = np.array(_jitter(FILLS[meta['rarity']], rng, 14), np.float32)
        if radioactive:
            fill = fill * 0.25 + np.array((228, 250, 222), np.float32) * 0.75
        if radioactive and perspective:
            fill = np.array(FILLS[meta['rarity']], np.float32) * .75 + (55, 70, 15)
        if gifted:
            cv2.fillConvexPoly(img, back, glow, cv2.LINE_AA)
        _shade(img, inner, fill, rng)
        if gifted:
            cv2.polylines(img, [inner], True, (190, 255, 255), rng.randint(2, 5), cv2.LINE_AA)
        # The face lies on the back of the cell, over the glow.
        face = img.copy()
        size = int(R * rng.uniform(1.36, 1.56))
        decal = _tint_decal(name, decals[name], meta, rng)
        if radioactive:
            tint = decal[:, :, :3].astype(np.float32) * 0.75 + np.array((60, 150, 200), np.float32) * 0.25
            decal[:, :, :3] = tint.astype(np.uint8)
        if perspective and radioactive:
            decal[:, :, 3] = (decal[:, :, 3]*rng.uniform(.08,.62)).astype(np.uint8)
        _alpha_paste(face, decal, int(x + dx * 0.7 - size / 2), int(y + dy * 0.7 - size / 2), size, size)
        mask = np.zeros((H, W), np.uint8)
        cv2.fillConvexPoly(mask, back, 255)
        img[mask > 0] = face[mask > 0]
        items[-1] += (radioactive,)

    for _ in range(rng.randint(1, 5)):
        cells = [(rng.randint(1, 5), rng.randint(1, 10))]
        for _ in range(rng.randint(1, 5)):
            x, y = CANON_CENTERS[cells[rng.randint(0, len(cells) - 1)]]
            near = [k for k, (a, b) in CANON_CENTERS.items() if k not in cells and math.hypot(a - x, b - y) < CANON_PITCH * 1.1]
            if near:
                cells.append(near[rng.randint(0, len(near) - 1)])
        _outline(img, cells, rng)

    soft = cv2.GaussianBlur(img, (0, 0), R * 0.12).astype(np.float32)
    img = np.clip(img + np.clip(soft - 150, 0, 255) * rng.uniform(0.0, 0.30), 0, 255).astype(np.uint8)

    # Numbers, then beequips and badges on top of them.
    pil = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
    draw = ImageDraw.Draw(pil)
    font = fonts[rng.randint(0, len(fonts) - 1)]
    labels = np.zeros((50, 4), np.int64)
    level = rng.randint(1, 25)
    # Realistic hives often mix 2-3 neighboring levels, plus cover single-digit levels 1..9.
    if glyphs and rng.random() < 0.22:
        level = rng.randint(1, 9)
    mix_mode = rng.random()
    x_offset = rng.uniform(-.85, -.38)
    y_offset = rng.uniform(-.14, .24)
    digit_height = rng.randint(20, 38)
    has_digits = glyphs is not None and '0' in glyphs
    for i, item in enumerate(items):
        if item[0] == '_EMPTY':
            continue
        x, y = (v * SCALE for v in CANON_CENTERS[(i % 5 + 1, i // 5 + 1)])
        if mix_mode < 0.50:
            lvl_i = int(np.clip(level + rng.randint(-1, 1), 1, 25))
        elif mix_mode < 0.75:
            lvl_i = level
        else:
            lvl_i = rng.randint(1, 25)
        lvl = str(lvl_i)
        mutation = 0 if rng.random() < 0.45 else rng.randint(1, 8)
        labels[i] = lvl_i, mutation, 0, item[2]
        xy = x + x_offset * R, y + y_offset * R
        if has_digits and rng.random() < 0.85:
            dw = max(6, round(digit_height * 16 / 24 * rng.uniform(.68, 1.12)))
            if len(lvl) == 1:
                mask = cv2.resize(glyphs[lvl], (dw, digit_height))
            else:
                dx = max(dw // 2, round(digit_height * rng.uniform(0.48, 0.72)))
                mask = np.zeros((digit_height, dx + dw), np.float32)
                mask[:, :dw] = np.maximum(mask[:, :dw], cv2.resize(glyphs[lvl[0]], (dw, digit_height)))
                mask[:, dx:dx + dw] = np.maximum(mask[:, dx:dx + dw], cv2.resize(glyphs[lvl[1]], (dw, digit_height)))
            pad = 4
            ink = np.pad(mask, pad)
            ksize = 5 if digit_height < 26 else 7
            edge = cv2.dilate(ink, np.ones((ksize, ksize), np.uint8))
            pos = int(xy[0] - mask.shape[1] / 2) - pad, int(xy[1] - digit_height / 2) - pad
            pil.paste((35, 35, 40), pos, Image.fromarray(np.uint8(np.clip(edge, 0, 1) * 255)))
            pil.paste(LEVELS[mutation], pos, Image.fromarray(np.uint8(np.clip(ink, 0, 1) * 255)))
        elif glyphs and lvl in glyphs:
            width = round(digit_height * rng.uniform(.99, 1.22))
            mask = cv2.resize(glyphs[lvl], (width, digit_height))
            ink = np.pad(mask, 4)
            edge = cv2.dilate(ink, np.ones((7, 7), np.uint8))
            pos = int(xy[0]-width/2)-4, int(xy[1]-digit_height/2)-4
            pil.paste((35, 35, 40), pos, Image.fromarray(np.uint8(edge*255)))
            pil.paste(LEVELS[mutation], pos, Image.fromarray(np.uint8(ink*255)))
        else:
            draw.text(xy, lvl, font=font, anchor='mm', stroke_width=rng.randint(2, 4),
                      fill=LEVELS[mutation], stroke_fill=(35, 35, 40))
    img = cv2.cvtColor(np.asarray(pil), cv2.COLOR_RGB2BGR).copy()
    p_worn = rng.uniform(0.3, 0.80)
    for i, item in enumerate(items):
        if item[0] == '_EMPTY':
            continue
        x, y = (v * SCALE for v in CANON_CENTERS[(i % 5 + 1, i // 5 + 1)])
        if rng.random() < p_worn:
            size = int(R * rng.uniform(.50, .94))
            labels[i, 2] = rng.randint(1, len(beequips))
            art = beequips[labels[i, 2] - 1]
            dx = rng.uniform(-.34, .28) if perspective else rng.uniform(-.18, .26)
            dy = float(np.clip(rng.uniform(.45, .95) - .06 * (i // 5), .18, .95)) if perspective else rng.uniform(.55, .96)
            _alpha_paste(img, art, int(x + dx*R - size/2), int(y + dy*R - size/2), size, size)
        if item[2]:
            at_x, at_y, rad = int(x + rng.uniform(0.48, 0.66) * R), int(y + rng.uniform(-0.10, 0.12) * R), int(R * rng.uniform(0.26, 0.33))
            cv2.circle(img, (at_x, at_y), rad, _jitter((30, 130, 250), rng, 15), -1, cv2.LINE_AA)
            for a in (30, 150, 270):
                cv2.ellipse(img, (at_x, at_y), (int(rad * 0.8),) * 2, 0, a - 30, a + 30, (245, 250, 255), -1, cv2.LINE_AA)
            cv2.circle(img, (at_x, at_y), max(2, rad // 5), (245, 250, 255), -1, cv2.LINE_AA)

    # Screenshots come in every size, often as a JPEG.
    k = rng.uniform(0.20, 1.0)
    small = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    if rng.random() < 0.4:
        small = cv2.imdecode(cv2.imencode('.jpg', small, [cv2.IMWRITE_JPEG_QUALITY, rng.randint(45, 92)])[1], 1)
    img = cv2.resize(small, (W, H), interpolation=cv2.INTER_LINEAR)
    img = np.clip(img.astype(np.float32) * rng.uniform(0.85, 1.12) + rng.uniform(-12, 10), 0, 255).astype(np.uint8)

    half = CANON_R * 1.06 * SCALE
    if rng.random() < .45:
        img[:, :, 0] = cv2.convertScaleAbs(img[:, :, 0], alpha=rng.uniform(.75, .98))
        img[:, :, 2] = cv2.convertScaleAbs(img[:, :, 2], alpha=rng.uniform(1., 1.2))
    crops, details = [], []
    for i in range(50):
        x, y = (v * SCALE for v in CANON_CENTERS[(i % 5 + 1, i // 5 + 1)])
        h = half * rng.uniform(0.94, 1.07)
        x, y = x + rng.uniform(-0.07, 0.07) * R, y + rng.uniform(-0.07, 0.07) * R
        M = np.float32([[64 / (2 * h), 0, 32 - x * 64 / (2 * h)], [0, 64 / (2 * h), 32 - y * 64 / (2 * h)]])
        crops.append(cv2.warpAffine(img, M, (64, 64), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE))
        if glyphs:
            step = h / 53
            transform = np.float32([[step, 0, x - 63.5*step], [0, step, y - 39.5*step]])
            details.append(cv2.warpAffine(img, transform, (112, 112), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP))
    if glyphs:
        return np.array(crops)[:, :, :, ::-1], np.array(details)[:, :, :, ::-1], labels, [i[0] for i in items], [i[1] for i in items]
    return crops, [i[0] for i in items], [i[1] for i in items]


def _pool(job):
    count, seed = job
    from scanner import train_detector as td
    classes, bee_meta, decals, beequips = td.load_assets()
    rng, fonts = td.Rng(), _fonts()
    rng._g = np.random.default_rng(seed)
    out = [render_hive(classes, bee_meta, decals, beequips, rng, fonts) for _ in range(count)]
    return [np.stack([c for o in out for c in o[0]]), [b for o in out for b in o[1]], [g for o in out for g in o[2]]]


def render_pool(hives, workers=4, seed=0):
    """Crops, bees and gifted flags of this many hives, drawn side by side."""
    from multiprocessing import Pool
    jobs = [(hives // workers + (k < hives % workers), seed + k) for k in range(workers)]
    with Pool(workers) as pool:
        parts = pool.map(_pool, [j for j in jobs if j[0]])
    return np.concatenate([p[0] for p in parts]), sum((p[1] for p in parts), []), sum((p[2] for p in parts), [])
