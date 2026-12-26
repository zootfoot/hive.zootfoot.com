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
LEVELS = [(255, 255, 255)] * 3 + [(200, 245, 120), (90, 180, 245), (250, 195, 70), (165, 130, 80), (235, 55, 45),
                                  (185, 165, 240), (60, 205, 120), (235, 240, 80)]
GOLD = (18, 166, 248)


def _fonts():
    found = []
    for name in FONTS:
        for size in (30, 34, 38, 42, 46, 50):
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
    """The copper band around a combo: only the edges that one of its cells has alone."""
    edges = {}
    for cell in cells:
        cx, cy = CANON_CENTERS[cell]
        corners = [(cx + CANON_R * math.cos(k * math.pi / 3), cy + CANON_R * math.sin(k * math.pi / 3)) for k in range(6)]
        for a, b in zip(corners, corners[1:] + corners[:1]):
            key = frozenset((round(p[0]), round(p[1])) for p in (a, b))
            edges[key] = None if key in edges else (a, b)
    width = int(R * rng.uniform(0.13, 0.24))
    band, dark = _jitter((95, 165, 235), rng, 25), _jitter((25, 55, 95), rng, 15)
    for color, w in ((dark, width + 5), (band, width)):
        for edge in edges.values():
            if edge:
                a, b = [tuple(int(v * SCALE) for v in p) for p in edge]
                cv2.line(img, a, b, color, w, cv2.LINE_AA)


def render_hive(classes, bee_meta, decals, beequips, rng, fonts):
    """Returns 50 crops of 64x64 (BGR), their bees and whether each is gifted."""
    H, W = int(CANON_H * SCALE), int(CANON_W * SCALE)
    bees = [c for c in classes if c != '_EMPTY']
    wall = _jitter(((95, 175, 200), (60, 60, 70), (200, 120, 60), (60, 160, 60), (150, 60, 170))[rng.randint(0, 4)], rng, 30)
    img = np.full((H, W, 3), wall, np.uint8)
    filled = 50 if rng.random() < 0.75 else rng.randint(25, 49)
    look = rng.uniform(0.10, 0.30), rng.uniform(-0.06, 0.06)  # how far the back of a cell shifts at the top and bottom
    p_gifted = rng.uniform(0.3, 0.95)
    gold, glow = _jitter(GOLD, rng, 20), _jitter((25, 245, 252), rng, 10)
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
        meta = bee_meta[name]
        gifted, radioactive = rng.random() < p_gifted, rng.random() < 0.18
        items.append((name, gifted))
        dy = look[0] * (r - 5.5) / 4.5 * R  # the top rows are seen from below
        dx = (look[1] - 0.03 * (c - 3)) * R
        cv2.fillConvexPoly(img, _hex_poly(x, y, R * 1.01), gold, cv2.LINE_AA)
        # A gifted bee's glow lights up the walls around it.
        lit = rng.uniform(0.0, 0.7) if gifted else 0
        walls = tuple(int(a * (1 - lit) + b * lit) for a, b in zip(_jitter((14, 128, 208), rng, 14), glow))
        cv2.fillConvexPoly(img, _hex_poly(x, y, R * 0.89), walls, cv2.LINE_AA)
        back = _hex_poly(x + dx * 0.4, y + dy * 0.4, R * 0.84)
        inner = _hex_poly(x + dx, y + dy, R * (rng.uniform(0.68, 0.78) if gifted else 0.82))
        fill = np.array(_jitter(FILLS[meta['rarity']], rng, 14), np.float32)
        if radioactive:
            fill = fill * 0.25 + np.array((228, 250, 222), np.float32) * 0.75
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
        _alpha_paste(face, decal, int(x + dx * 0.7 - size / 2), int(y + dy * 0.7 - size / 2), size, size)
        mask = np.zeros((H, W), np.uint8)
        cv2.fillConvexPoly(mask, back, 255)
        img[mask > 0] = face[mask > 0]
        items[-1] += (radioactive,)

    for _ in range(rng.randint(0, 5)):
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
    level, at = rng.randint(5, 24), (rng.uniform(-0.82, -0.68), rng.uniform(-0.08, 0.08))
    for i, item in enumerate(items):
        if item[0] == '_EMPTY':
            continue
        x, y = (v * SCALE for v in CANON_CENTERS[(i % 5 + 1, i // 5 + 1)])
        lvl = str(max(1, level + (rng.randint(-2, 2) if rng.random() < 0.3 else 0)))
        draw.text((x + at[0] * R, y + at[1] * R), lvl, font=font, anchor='mm', stroke_width=rng.randint(3, 5),
                  fill=LEVELS[rng.randint(0, len(LEVELS) - 1)], stroke_fill=(35, 35, 40))
    img = cv2.cvtColor(np.asarray(pil), cv2.COLOR_RGB2BGR).copy()
    p_worn = rng.uniform(0.1, 0.65)
    for i, item in enumerate(items):
        if item[0] == '_EMPTY':
            continue
        x, y = (v * SCALE for v in CANON_CENTERS[(i % 5 + 1, i // 5 + 1)])
        if rng.random() < p_worn:
            size = int(R * rng.uniform(0.80, 1.20))
            art = beequips[rng.randint(0, len(beequips) - 1)]
            _alpha_paste(img, art, int(x + rng.uniform(-0.12, 0.22) * R - size / 2),
                         int(y + rng.uniform(0.10, 0.50) * R - size / 2), size, size)
        if item[2]:
            at_x, at_y, rad = int(x + rng.uniform(0.48, 0.66) * R), int(y + rng.uniform(-0.10, 0.12) * R), int(R * rng.uniform(0.26, 0.33))
            cv2.circle(img, (at_x, at_y), rad, _jitter((30, 130, 250), rng, 15), -1, cv2.LINE_AA)
            for a in (30, 150, 270):
                cv2.ellipse(img, (at_x, at_y), (int(rad * 0.8),) * 2, 0, a - 30, a + 30, (245, 250, 255), -1, cv2.LINE_AA)
            cv2.circle(img, (at_x, at_y), max(2, rad // 5), (245, 250, 255), -1, cv2.LINE_AA)

    # Screenshots come in every size, often as a JPEG.
    k = rng.uniform(0.28, 1.0)
    small = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    if rng.random() < 0.4:
        small = cv2.imdecode(cv2.imencode('.jpg', small, [cv2.IMWRITE_JPEG_QUALITY, rng.randint(45, 92)])[1], 1)
    img = cv2.resize(small, (W, H), interpolation=cv2.INTER_LINEAR)
    img = np.clip(img.astype(np.float32) * rng.uniform(0.85, 1.12) + rng.uniform(-12, 10), 0, 255).astype(np.uint8)

    half = CANON_R * 1.06 * SCALE
    crops = []
    for i in range(50):
        x, y = (v * SCALE for v in CANON_CENTERS[(i % 5 + 1, i // 5 + 1)])
        h = half * rng.uniform(0.94, 1.07)
        x, y = x + rng.uniform(-0.07, 0.07) * R, y + rng.uniform(-0.07, 0.07) * R
        M = np.float32([[64 / (2 * h), 0, 32 - x * 64 / (2 * h)], [0, 64 / (2 * h), 32 - y * 64 / (2 * h)]])
        crops.append(cv2.warpAffine(img, M, (64, 64), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE))
    return crops, [i[0] for i in items], [i[1] for i in items]


def _pool(job):
    count, seed = job
    from scanner import train_detector as td
    classes, bee_meta, decals, beequips = td.load_assets()
    rng, fonts = td.Rng(), _fonts()
    rng._g = np.random.default_rng(seed)
    out = [render_hive(classes, bee_meta, decals, beequips, rng, fonts) for _ in range(count)]
    return [np.stack([c for o in out for c in o[0]]), [b for o in out for b in o[1]], [g for o in out for g in o[2]]]


def render_pool(hives, workers=14, seed=0):
    """Crops, bees and gifted flags of this many hives, drawn side by side."""
    from multiprocessing import Pool
    jobs = [(hives // workers + (k < hives % workers), seed + k) for k in range(workers)]
    with Pool(workers) as pool:
        parts = pool.map(_pool, [j for j in jobs if j[0]])
    return np.concatenate([p[0] for p in parts]), sum((p[1] for p in parts), []), sum((p[2] for p in parts), [])
