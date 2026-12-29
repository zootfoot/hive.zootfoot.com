"""BSS Hive screenshot grid detector, perspective rectifier, and bee classifier."""
import math
from collections import deque
import cv2
import numpy as np

# Canonical rectified hive geometry (flat-top hexagons, R=50, 5 cols x 10 rows).
# Columns c=1..5 left-to-right, rows r=1..10 bottom-to-top. Even cols sit 0.5 row higher.
CANON_R = 50.0
CANON_PITCH = math.sqrt(3) * CANON_R  # 86.6025
CANON_PAD = 40.0
CANON_W = int(round(8 * CANON_R + 2 * CANON_PAD))        # 480
CANON_H = int(round(10.5 * CANON_PITCH + 2 * CANON_PAD))  # 989


def canon_center(c, r):
    """Canonical (x, y) center of cell (c=1..5, r=1..10) in rectified hive coordinates."""
    x = CANON_PAD + CANON_R + 1.5 * CANON_R * (c - 1)
    y = CANON_H - CANON_PAD - CANON_PITCH * (r - (0.5 if c % 2 == 1 else 0.0))
    return (x, y)


CANON_CENTERS = {
    (c, r): canon_center(c, r)
    for r in range(1, 11)
    for c in range(1, 6)
}

# 4 reference corners of the canonical hive bounding box (TL, TR, BR, BL)
CANON_CORNERS = np.array([
    [CANON_PAD, CANON_PAD],
    [CANON_W - CANON_PAD, CANON_PAD],
    [CANON_W - CANON_PAD, CANON_H - CANON_PAD],
    [CANON_PAD, CANON_H - CANON_PAD],
], dtype=np.float32)


def _hex_ring_kernel(radius, aspect_x=1.0):
    """Build a zero-mean flat-top hexagon ring matched-filter kernel.

    +1 on the honeycomb gold rim (0.78*R .. 1.12*R), -1 on the hex interior (<= 0.62*R).
    Flat solid yellow walls score ~0; golden hex cells with bee faces inside score high.
    """
    rx = max(6, int(round(radius * 1.15 * aspect_x)))
    ry = max(6, int(round(radius * 1.02)))
    yy, xx = np.mgrid[-ry:ry + 1, -rx:rx + 1].astype(np.float32)
    ax = np.abs(xx / max(0.5, aspect_x))
    ay = np.abs(yy)
    ap = (math.sqrt(3) * 0.5) * radius
    d_hex = np.maximum(ay, 0.5 * ay + (math.sqrt(3) * 0.5) * ax) / ap

    ring = (d_hex >= 0.78) & (d_hex <= 1.12)
    inner = d_hex <= 0.62
    k = np.zeros_like(d_hex, dtype=np.float32)
    n_ring = int(ring.sum())
    n_inner = int(inner.sum())
    if n_ring == 0 or n_inner == 0:
        return k
    k[ring] = 1.0 / n_ring
    k[inner] = -1.0 / n_inner
    return k


def _rim_score_map(bgr):
    """Compute float32 [0,1] map of golden-amber honeycomb rim pixels."""
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    h = hsv[:, :, 0].astype(np.float32)
    s = hsv[:, :, 1].astype(np.float32)
    v = hsv[:, :, 2].astype(np.float32)

    h_score = np.clip(1.0 - np.maximum(0.0, np.abs(h - 19.5) - 5.5) / 5.5, 0.0, 1.0)
    s_score = np.clip((s - 85.0) / 70.0, 0.0, 1.0)
    v_score = np.clip((v - 50.0) / 55.0, 0.0, 1.0)
    gold = h_score * s_score * v_score

    # Downweight flat unshaded bright-yellow Epic bee faces & yellow walls
    flat_yellow = (h > 25.0) & (v > 225.0)
    gold[flat_yellow] *= 0.35
    return gold.astype(np.float32)


def _canonical_hive_template():
    """Precompute canonical 50-hex signed honeycomb template at half resolution (240x495)."""
    s = 0.5
    W, H = int(round(CANON_W * s)), int(round(CANON_H * s))
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    r = CANON_R * s
    ap = (math.sqrt(3) * 0.5) * r
    d_min = np.full((H, W), 99.0, dtype=np.float32)
    for (c, row), (cx, cy) in CANON_CENTERS.items():
        ax = np.abs(xx - cx * s)
        ay = np.abs(yy - cy * s)
        d = np.maximum(ay, 0.5 * ay + (math.sqrt(3) * 0.5) * ax) / ap
        d_min = np.minimum(d_min, d)
    ring = (d_min >= 0.78) & (d_min <= 1.12)
    inner = d_min <= 0.62
    tmpl = np.zeros((H, W), dtype=np.float32)
    tmpl[ring] = 1.0 / max(1, int(ring.sum()))
    tmpl[inner] = -1.0 / max(1, int(inner.sum()))
    return tmpl, s


_CANON_TMPL, _CANON_TMPL_SCALE = _canonical_hive_template()


def _verify_homography_score(rim_full, M, W_img, H_img):
    """Score a candidate homography by warping the rim map into canonical space and
    measuring exact 50-hex honeycomb alignment (penalizing out-of-frame/degenerate warps)."""
    corners = cv2.perspectiveTransform(CANON_CORNERS.reshape(-1, 1, 2), M).reshape(4, 2)
    # Reject severely non-convex or wildly inverted quadrilaterals
    v1 = corners[1] - corners[0]
    v2 = corners[2] - corners[1]
    v3 = corners[3] - corners[2]
    v4 = corners[0] - corners[3]
    crosses = [
        v1[0] * v2[1] - v1[1] * v2[0],
        v2[0] * v3[1] - v2[1] * v3[0],
        v3[0] * v4[1] - v3[1] * v4[0],
        v4[0] * v1[1] - v4[1] * v1[0],
    ]
    if min(crosses) <= 0:
        return -1.0
    # Check aspect ratio of warped hive (canonical H/W = 909/400 ≈ 2.27; angled cameras stay ~1.3..3.8)
    w_top = float(np.linalg.norm(corners[1] - corners[0]))
    w_bot = float(np.linalg.norm(corners[2] - corners[3]))
    h_left = float(np.linalg.norm(corners[3] - corners[0]))
    h_right = float(np.linalg.norm(corners[2] - corners[1]))
    w_avg = 0.5 * (w_top + w_bot)
    h_avg = 0.5 * (h_left + h_right)
    if w_avg < 40 or h_avg < 80:
        return -1.0
    ar = h_avg / w_avg
    if not (1.15 <= ar <= 4.0):
        return -1.0
    # Reject severe horizontal/vertical perspective collapse (>2.2x ratio between opposite sides)
    if max(w_top, w_bot) / max(1.0, min(w_top, w_bot)) > 2.2 or max(h_left, h_right) / max(1.0, min(h_left, h_right)) > 2.2:
        return -1.0

    # Warp rim map to half-res canonical template size
    s = _CANON_TMPL_SCALE
    S = np.array([[s, 0, 0], [0, s, 0], [0, 0, 1]], dtype=np.float64)
    M_inv = np.linalg.inv(M)
    M_half = S @ M_inv
    th, tw = _CANON_TMPL.shape
    warped = cv2.warpPerspective(rim_full, M_half, (tw, th), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    score = float(np.sum(warped * _CANON_TMPL))
    # Slight preference for keeping the whole bottom-to-top hive within image bounds
    in_bounds = np.mean(
        (corners[:, 0] >= -0.08 * W_img) & (corners[:, 0] <= 1.08 * W_img)
        & (corners[:, 1] >= -0.15 * H_img) & (corners[:, 1] <= 1.08 * H_img)
    )
    return score * (0.5 + 0.5 * in_bounds)


def _row_contrast(rim, M, row):
    """How much more honeycomb there is on the rims of this row's cells than inside them."""
    def mean(offsets):
        centres = np.float32([canon_center(c, row) for c in range(1, 6)])
        points = (centres[:, None, :] + np.float32(offsets)).reshape(-1, 1, 2)
        xy = cv2.perspectiveTransform(points, M)
        return float(cv2.remap(rim, xy, None, cv2.INTER_NEAREST, borderMode=cv2.BORDER_CONSTANT).mean())
    ring = [(45*math.cos(math.radians(a)), 45*math.sin(math.radians(a))) for a in range(0, 360, 30)]
    return mean(ring) - mean([(0, 0), (18, 0), (-18, 0), (0, 18), (0, -18)])


def _detect_hex_candidates_multiscale(bgr):
    """Return top candidate scale detections (pts, r_full) across the full radius spectrum."""
    H0, W0 = bgr.shape[:2]
    scale = min(1.0, 640.0 / max(H0, W0))
    if scale < 1.0:
        work = cv2.resize(bgr, (int(round(W0 * scale)), int(round(H0 * scale))), interpolation=cv2.INTER_AREA)
    else:
        work = bgr
    H, W = work.shape[:2]
    rim = _rim_score_map(work)

    min_r = max(10.0, min(W, H) * 0.036)
    max_r = min(W / 5.6, H / 11.0)
    if max_r < min_r + 2:
        max_r = min(W, H) * 0.14
    radii = np.geomspace(min_r, max_r, 12)

    scale_results = []
    for r in radii:
        best_ax_sc = -1.0
        best_ax_pts = None
        for ax in (1.0, 0.85):
            ker = _hex_ring_kernel(r, aspect_x=ax)
            kh, kw = ker.shape
            if kh >= H - 2 or kw >= W - 2:
                continue
            resp = cv2.matchTemplate(rim, ker, cv2.TM_CCORR)
            nms_d = max(7, int(round(r * 1.42)) | 1)
            dil = cv2.dilate(resp, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (nms_d, nms_d)))
            max_v = float(resp.max())
            if max_v < 0.26:
                continue
            thresh = max(0.22, max_v * 0.44)
            peaks_mask = (resp == dil) & (resp > thresh)
            ys, xs = np.where(peaks_mask)
            if len(xs) < 10:
                continue
            vals = resp[ys, xs]
            if len(vals) > 95:
                top_idx = np.argpartition(vals, -95)[-95:]
                xs, ys, vals = xs[top_idx], ys[top_idx], vals[top_idx]
            top32 = np.sort(vals)[-32:]
            sc = float(top32.mean()) * min(1.0, len(vals) / 24.0)
            if sc > best_ax_sc:
                best_ax_sc = sc
                ox = (xs + kw * 0.5) / scale
                oy = (ys + kh * 0.5) / scale
                best_ax_pts = [(float(x), float(y), float(2.0 * r / scale), float(v)) for x, y, v in zip(ox, oy, vals)]
        if best_ax_pts is not None:
            scale_results.append((best_ax_sc, best_ax_pts, float(r / scale)))

    # Keep top 5 distinct scales so full-hive verification always sees the true fundamental scale!
    scale_results.sort(key=lambda x: -x[0])
    chosen = []
    for sc, pts, r_full in scale_results:
        if all(abs(r_full - prev_r) / max(1.0, prev_r) > 0.10 for _, _, prev_r in chosen):
            chosen.append((sc, pts, r_full))
        if len(chosen) >= 5:
            break
    return chosen, rim, scale


def _pick_hive_cluster(pts, r_est, W, H):
    """Select the dominant central hive component, separating neighbor hives."""
    if len(pts) < 6:
        return pts, r_est * math.sqrt(3)
    coords = np.array([[p[0], p[1]] for p in pts], dtype=np.float64)
    vals = np.array([p[3] for p in pts], dtype=np.float64)
    dmat = np.linalg.norm(coords[:, None, :] - coords[None, :, :], axis=2)
    np.fill_diagonal(dmat, 1e9)

    expected_pitch = r_est * math.sqrt(3)
    nn = np.min(dmat, axis=1)
    valid_nn = nn[(nn > 0.65 * expected_pitch) & (nn < 1.45 * expected_pitch)]
    pitch = float(np.median(valid_nn)) if len(valid_nn) >= 6 else expected_pitch

    # Slightly generous link radius (1.45 * pitch) handles strong 3D perspective foreshortening across the hive!
    link_r = pitch * 1.45
    n = len(pts)
    visited = [False] * n
    comps = []
    for i in range(n):
        if visited[i]:
            continue
        q = deque([i])
        visited[i] = True
        comp = []
        while q:
            u = q.popleft()
            comp.append(u)
            for v in np.where(dmat[u] <= link_r)[0]:
                if not visited[v]:
                    visited[v] = True
                    q.append(int(v))
        comps.append(comp)

    best_comp = None
    best_score = -1.0
    for comp in comps:
        if len(comp) < 8:
            continue
        sub = coords[comp]
        cx_mean = float(sub[:, 0].mean())
        center_bonus = 1.0 - 0.72 * abs(cx_mean - W * 0.5) / (W * 0.5)
        touches_side = (sub[:, 0].min() < W * 0.025) or (sub[:, 0].max() > W * 0.975)
        side_pen = 0.52 if (touches_side and len(comp) < 34 and W > H * 0.9) else 1.0
        sc = float(vals[comp].sum()) * max(0.30, center_bonus) * side_pen
        if sc > best_score:
            best_score = sc
            best_comp = comp

    if best_comp is None:
        return pts, pitch
    chosen = [pts[i] for i in best_comp]
    sub_coords = coords[best_comp]
    sub_dmat = np.linalg.norm(sub_coords[:, None, :] - sub_coords[None, :, :], axis=2)
    np.fill_diagonal(sub_dmat, 1e9)
    sub_nn = np.min(sub_dmat, axis=1)
    good_nn = sub_nn[(sub_nn > 0.65 * expected_pitch) & (sub_nn < 1.45 * expected_pitch)]
    if len(good_nn) >= 6:
        pitch = float(np.median(good_nn))
    return chosen, pitch


def _local_lattice_vectors(coords, seed, pitch):
    """Estimate local lattice step vectors around a seed cell (immune to global perspective!)."""
    dists_seed = np.linalg.norm(coords - coords[seed], axis=1)
    local_idx = np.where(dists_seed <= 2.7 * pitch)[0]
    if len(local_idx) < 5:
        local_idx = np.arange(len(coords))
    sub = coords[local_idx]
    vecs = []
    for i in range(len(sub)):
        diffs = sub - sub[i]
        ds = np.linalg.norm(diffs, axis=1)
        for j in np.where((ds > 0.62 * pitch) & (ds < 1.42 * pitch))[0]:
            vecs.append(diffs[j])
    if len(vecs) < 4:
        return np.array([0.0, pitch]), np.array([0.866 * pitch, -0.5 * pitch]), np.array([0.866 * pitch, 0.5 * pitch])
    vecs = np.array(vecs)
    angles = np.degrees(np.arctan2(vecs[:, 1], vecs[:, 0]))

    def cluster_vec(target_deg, tol=28.0, fallback=None):
        diff = ((angles - target_deg + 180.0) % 360.0) - 180.0
        sel = vecs[np.abs(diff) <= tol]
        if len(sel) >= 2:
            return np.median(sel, axis=0)
        return np.array(fallback, dtype=np.float64)

    e_down = cluster_vec(90.0, 26.0, [0.0, pitch])
    e_ru = cluster_vec(-30.0, 28.0, [0.866 * pitch, -0.5 * pitch])
    e_rd = cluster_vec(30.0, 28.0, [0.866 * pitch, 0.5 * pitch])
    return e_down, e_ru, e_rd


def _grow_lattice_homography(coords, vals, pitch):
    """Fit exact 3D perspective homography via local seed BFS + iterative homography growth.

    Handles strong perspective yaw (e.g. HavingFun2228), roll/tilt (WhiteHiveKing),
    and partial <50-bee hives without drifting across columns!
    """
    n = len(coords)
    dmat = np.linalg.norm(coords[:, None, :] - coords[None, :, :], axis=2)
    np.fill_diagonal(dmat, 1e9)
    deg = (dmat < 1.38 * pitch).sum(axis=1)
    # Pick seed near centroid of cluster with high degree and strong peak score
    center = np.median(coords, axis=0)
    dist_c = np.linalg.norm(coords - center, axis=1)
    seed_score = deg + vals * 3.0 - 0.35 * (dist_c / max(1.0, pitch))
    seed = int(np.argmax(seed_score))

    e_down, e_ru, e_rd = _local_lattice_vectors(coords, seed, pitch)
    steps = [
        (e_down, (0, 2)),
        (-e_down, (0, -2)),
        (e_rd, (1, 1)),
        (-e_rd, (-1, -1)),
        (e_ru, (1, -1)),
        (-e_ru, (-1, 1)),
    ]

    # Step 1: Grow a tight local patch (radius <= 2 hops from seed) where local linear steps are exact
    assigned = {seed: (0, 0)}  # idx -> (col_rel, y2_rel)
    used_cell = {(0, 0): seed}
    q = deque([(seed, 0)])
    tol = 0.34 * pitch
    while q:
        u, depth = q.popleft()
        if depth >= 3:
            continue
        uc, uy = assigned[u]
        pu = coords[u]
        for vec, (dc, dy) in steps:
            pred = pu + vec
            dists = np.linalg.norm(coords - pred, axis=1)
            j = int(np.argmin(dists))
            if dists[j] <= tol and j not in assigned:
                key = (uc + dc, uy + dy)
                if key not in used_cell:
                    assigned[j] = key
                    used_cell[key] = j
                    q.append((j, depth + 1))

    if len(assigned) < 6:
        return None, None

    # Helper: relative hex lattice coords (col_rel, y2_rel) -> canonical 2D metric coords
    def rel_to_xy(c_rel, y2_rel):
        return (1.5 * CANON_R * c_rel, 0.5 * CANON_PITCH * y2_rel)

    # Step 2: Iteratively fit projective homography M_rel and pull in EVERY cell across the whole hive!
    M_rel = None
    for it in range(5):
        src = np.array([rel_to_xy(*cy) for cy in assigned.values()], dtype=np.float32)
        dst = np.array([coords[idx] for idx in assigned.keys()], dtype=np.float32)
        if len(src) < 4:
            return None, None
        # First pass uses affine if < 8 points, projective homography once >= 8 points!
        if len(src) < 8:
            A, _ = cv2.estimateAffine2D(src, dst, method=cv2.RANSAC, ransacReprojThreshold=max(4.0, 0.24 * pitch))
            if A is None:
                return None, None
            M_rel = np.vstack([A, [0.0, 0.0, 1.0]])
        else:
            M_tmp, mask = cv2.findHomography(src, dst, cv2.RANSAC, max(4.0, 0.22 * pitch))
            if M_tmp is None:
                break
            M_rel = M_tmp
            if mask is not None and mask.sum() >= 6:
                sel = mask.ravel().astype(bool)
                M_ref, _ = cv2.findHomography(src[sel], dst[sel], 0)
                if M_ref is not None:
                    M_rel = M_ref

        # Project a generous candidate lattice around current bounds and match all remaining peaks
        cols_cur = [c for c, _ in assigned.values()]
        y2s_cur = [y for _, y in assigned.values()]
        c_lo, c_hi = min(cols_cur) - 2, max(cols_cur) + 2
        y_lo, y_hi = min(y2s_cur) - 4, max(y2s_cur) + 4

        grid_keys = []
        grid_pts = []
        for c_rel in range(c_lo, c_hi + 1):
            for y2_rel in range(y_lo, y_hi + 1):
                if (c_rel + y2_rel) % 2 != 0:
                    continue
                grid_keys.append((c_rel, y2_rel))
                grid_pts.append(rel_to_xy(c_rel, y2_rel))
        proj = cv2.perspectiveTransform(np.array(grid_pts, dtype=np.float32).reshape(-1, 1, 2), M_rel).reshape(-1, 2)

        # Match peaks to projected lattice sites (snap threshold scales with local pitch!)
        new_assigned = {}
        used_k = {}
        # Sort peaks by strength so strongest peaks claim sites first
        for idx in np.argsort(-vals):
            dists = np.linalg.norm(proj - coords[idx], axis=1)
            k_best = int(np.argmin(dists))
            if dists[k_best] <= 0.34 * pitch:
                key = grid_keys[k_best]
                if key not in used_k:
                    used_k[key] = int(idx)
                    new_assigned[int(idx)] = key
        if len(new_assigned) >= len(assigned):
            assigned = new_assigned

    if len(assigned) < 8:
        return None, None

    # Step 3: Anchor relative (c_rel, y2_rel) to canonical BSS (c=1..5, r=1..10)!
    cols = [c for c, _ in assigned.values()]
    min_c, max_c = min(cols), max(cols)
    best_c0 = min_c
    best_sc = -1.0
    for c0 in range(min_c, max(min_c, max_c - 4) + 1):
        sc = sum(vals[i] for i, (c, _) in assigned.items() if c0 <= c <= c0 + 4)
        if sc > best_sc:
            best_sc = sc
            best_c0 = c0

    in_cols = {i: (c - best_c0 + 1, y2) for i, (c, y2) in assigned.items() if best_c0 <= c <= best_c0 + 4}
    if len(in_cols) < 8:
        return None, None

    odd_y2 = [y2 for _, (c, y2) in in_cols.items() if c % 2 == 1]
    even_y2 = [y2 for _, (c, y2) in in_cols.items() if c % 2 == 0]
    y2_bottom_odd = max(odd_y2) if odd_y2 else (max(even_y2) + 1)

    if even_y2 and max(even_y2) > y2_bottom_odd:
        seen_cols = {c for _, (c, _) in in_cols.items()}
        if len(seen_cols) <= 4:
            shift = 1 if 5 not in seen_cols else -1
            in_cols = {i: (c + shift, y2) for i, (c, y2) in in_cols.items() if 1 <= c + shift <= 5}
            odd_y2 = [y2 for _, (c, y2) in in_cols.items() if c % 2 == 1]
            even_y2 = [y2 for _, (c, y2) in in_cols.items() if c % 2 == 0]
            y2_bottom_odd = max(odd_y2) if odd_y2 else (max(even_y2) + 1)
        else:
            y2_bottom_odd = max(even_y2) + 1

    best_pairs = []
    for y2_anchor in (y2_bottom_odd, y2_bottom_odd - 2):
        cand = []
        for idx, (c, y2) in in_cols.items():
            base_y2 = y2_anchor if c % 2 == 1 else (y2_anchor - 1)
            if (base_y2 - y2) % 2 != 0:
                continue
            r = 1 + (base_y2 - y2) // 2
            if 1 <= r <= 10:
                cand.append((idx, c, r))
        if len(cand) > len(best_pairs):
            best_pairs = cand

    if len(best_pairs) < 8:
        return None, None

    src_final = np.array([CANON_CENTERS[(c, r)] for _, c, r in best_pairs], dtype=np.float32)
    dst_final = np.array([coords[idx] for idx, _, _ in best_pairs], dtype=np.float32)
    M, mask = cv2.findHomography(src_final, dst_final, cv2.RANSAC, max(4.0, 0.22 * pitch))
    if M is None:
        return None, None
    inliers = int(mask.sum()) if mask is not None else len(best_pairs)
    if mask is not None and inliers >= 8:
        sel = mask.ravel().astype(bool)
        M_ref, _ = cv2.findHomography(src_final[sel], dst_final[sel], 0)
        if M_ref is not None:
            M = M_ref
    return M, dict(matched=len(best_pairs), inliers=inliers)


def detect_hive_homography(bgr):
    """Automatically find the planar homography H mapping canonical hive coords -> image coords.

    Evaluates the top-5 candidate hex scales and selects the homography with the highest
    full-hive 50-hex canonical honeycomb alignment score.
    Returns (H, corners_img, debug_info) where corners_img is (4,2) float32 [TL, TR, BR, BL].
    """
    H_img, W_img = bgr.shape[:2]
    candidates, rim_work, work_scale = _detect_hex_candidates_multiscale(bgr)
    if not candidates:
        fallback = np.array([
            [W_img * 0.04, H_img * 0.04],
            [W_img * 0.96, H_img * 0.04],
            [W_img * 0.96, H_img * 0.96],
            [W_img * 0.04, H_img * 0.96],
        ], dtype=np.float32)
        M = cv2.getPerspectiveTransform(CANON_CORNERS, fallback)
        return M, fallback, dict(detected_cells=0, inliers=0, fallback=True)

    # Scale transform from full-image coords to rim_work coords for fast verification
    S_work = np.array([[work_scale, 0, 0], [0, work_scale, 0], [0, 0, 1]], dtype=np.float64)
    H_work, W_work = rim_work.shape[:2]

    best_M = None
    best_vscore = -1.0
    best_info = None

    for _, pts, r_est in candidates:
        if len(pts) < 8:
            continue
        cluster, pitch = _pick_hive_cluster(pts, r_est, W_img, H_img)
        coords = np.array([[p[0], p[1]] for p in cluster], dtype=np.float64)
        vals = np.array([p[3] for p in cluster], dtype=np.float64)
        M, fit_info = _grow_lattice_homography(coords, vals, pitch)
        if M is None:
            continue
        # Test vertical shifts dr in (-1, 0, +1) rows in canonical space so a stray floor peak never shifts the hive by 1 row
        for dr in (0, -1, 1):
            T_shift = np.array([[1.0, 0.0, 0.0], [0.0, 1.0, dr * CANON_PITCH], [0.0, 0.0, 1.0]], dtype=np.float64)
            M_cand = M @ T_shift
            M_work = S_work @ M_cand
            vscore = _verify_homography_score(rim_work, M_work, W_work, H_work)
            combined = vscore * (0.7 + 0.3 * min(1.0, fit_info['inliers'] / 35.0))
            if combined > best_vscore:
                best_vscore = combined
                best_M = M_cand
                best_info = dict(detected_cells=len(cluster), pitch=round(pitch, 1), vscore=round(vscore, 3), dr=dr, fallback=False, **fit_info)

    if best_M is None:
        _, pts, r_est = candidates[0]
        coords = np.array([[p[0], p[1]] for p in pts], dtype=np.float64)
        pitch = r_est * math.sqrt(3)
        x0, y0 = coords.min(axis=0) - pitch * 0.65
        x1, y1 = coords.max(axis=0) + pitch * 0.65
        box = np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], dtype=np.float32)
        M = cv2.getPerspectiveTransform(CANON_CORNERS, box)
        return M, box, dict(detected_cells=len(pts), inliers=0, fallback=True)

    # Hives fill from the bottom, so a bottom row without honeycomb means a part-filled top row was left out.
    if _row_contrast(rim_work, S_work @ best_M, 1) < 0.58 * _row_contrast(rim_work, S_work @ best_M, 2):
        best_M = best_M @ np.array([[1.0, 0.0, 0.0], [0.0, 1.0, -CANON_PITCH], [0.0, 0.0, 1.0]])

    lower = best_M @ np.array([[1., 0., 0.], [0., 1., CANON_PITCH], [0., 0., 1.]])
    below = _row_contrast(rim_work, S_work @ lower, 1)
    if below > max(.25, _row_contrast(rim_work, S_work @ best_M, 10) + .15, .58 * _row_contrast(rim_work, S_work @ best_M, 1)):
        best_M = lower

    corners_img = cv2.perspectiveTransform(CANON_CORNERS.reshape(-1, 1, 2), best_M).reshape(4, 2).astype(np.float32)
    return best_M, corners_img, best_info


def homography_from_corners(corners_img):
    """Build canonical -> image homography from user-adjusted 4 corners [TL, TR, BR, BL]."""
    pts = np.asarray(corners_img, dtype=np.float32).reshape(4, 2)
    return cv2.getPerspectiveTransform(CANON_CORNERS, pts)


def warp_hive(bgr, M):
    """Warp original image into straight-on canonical rectified hive (CANON_W x CANON_H)."""
    M_inv = np.linalg.inv(M)
    return cv2.warpPerspective(bgr, M_inv, (CANON_W, CANON_H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def extract_cell_crops(rectified_bgr, crop_size=64):
    """Extract all 50 canonical hex cell crops (64x64 BGR) ordered by (r=1..10, c=1..5)."""
    crops = []
    half = int(round(CANON_R * 1.06))
    H, W = rectified_bgr.shape[:2]
    for r in range(1, 11):
        for c in range(1, 6):
            cx, cy = CANON_CENTERS[(c, r)]
            x0, y0 = int(round(cx - half)), int(round(cy - half))
            x1, y1 = int(round(cx + half)), int(round(cy + half))
            patch = np.zeros((y1 - y0, x1 - x0, 3), dtype=np.uint8)
            sx0, sy0 = max(0, x0), max(0, y0)
            sx1, sy1 = min(W, x1), min(H, y1)
            if sx1 > sx0 and sy1 > sy0:
                patch[sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0] = rectified_bgr[sy0:sy1, sx0:sx1]
            crops.append(cv2.resize(patch, (crop_size, crop_size), interpolation=cv2.INTER_AREA))
    return crops


def draw_grid_overlay(bgr, M):
    """Draw the detected 50-hex lattice overlay on a copy of the image for visual verification."""
    vis = bgr.copy()
    hex_local = np.array([
        [CANON_R * 0.92 * math.cos(k * math.pi / 3), CANON_R * 0.92 * math.sin(k * math.pi / 3)]
        for k in range(6)
    ], dtype=np.float32)
    for r in range(1, 11):
        for c in range(1, 6):
            cx, cy = CANON_CENTERS[(c, r)]
            poly = (hex_local + np.array([cx, cy], dtype=np.float32)).reshape(-1, 1, 2)
            mapped = cv2.perspectiveTransform(poly, M).reshape(-1, 2).astype(np.int32)
            cv2.polylines(vis, [mapped], True, (0, 255, 160), 2, cv2.LINE_AA)
    corners = cv2.perspectiveTransform(CANON_CORNERS.reshape(-1, 1, 2), M).reshape(4, 2).astype(np.int32)
    cv2.polylines(vis, [corners], True, (255, 220, 40), 2, cv2.LINE_AA)
    return vis


_MODEL_CACHE = None


def _load_classifier():
    """Lazy-load trained HiveCellNet weights (data/hive_cnn.pt) onto CUDA or CPU."""
    global _MODEL_CACHE
    if _MODEL_CACHE is not None:
        return _MODEL_CACHE
    from pathlib import Path
    import torch
    import torch.nn as nn
    import torch.nn.functional as F

    model_path = Path(__file__).resolve().parents[1] / 'data' / 'hive_cnn.pt'
    if not model_path.is_file():
        raise FileNotFoundError('Hive detector weights not found (data/hive_cnn.pt). Run python train_detector.py.')

    class ResBlock(nn.Module):
        def __init__(self, c_in, c_out, stride=1):
            super().__init__()
            self.conv1 = nn.Conv2d(c_in, c_out, 3, stride=stride, padding=1, bias=False)
            self.bn1 = nn.BatchNorm2d(c_out)
            self.conv2 = nn.Conv2d(c_out, c_out, 3, stride=1, padding=1, bias=False)
            self.bn2 = nn.BatchNorm2d(c_out)
            self.skip = nn.Sequential(
                nn.Conv2d(c_in, c_out, 1, stride=stride, bias=False),
                nn.BatchNorm2d(c_out),
            ) if (stride != 1 or c_in != c_out) else nn.Identity()

        def forward(self, x):
            h = F.relu(self.bn1(self.conv1(x)), inplace=True)
            h = self.bn2(self.conv2(h))
            return F.relu(h + self.skip(x), inplace=True)

    class HiveCellNet(nn.Module):
        def __init__(self, num_classes=47):
            super().__init__()
            self.stem = nn.Sequential(
                nn.Conv2d(3, 32, 3, stride=1, padding=1, bias=False),
                nn.BatchNorm2d(32),
                nn.ReLU(inplace=True),
            )
            self.layer1 = nn.Sequential(ResBlock(32, 48, stride=2), ResBlock(48, 48))
            self.layer2 = nn.Sequential(ResBlock(48, 96, stride=2), ResBlock(96, 96))
            self.layer3 = nn.Sequential(ResBlock(96, 160, stride=2), ResBlock(160, 160))
            self.layer4 = nn.Sequential(ResBlock(160, 224, stride=2), ResBlock(224, 224))
            self.pool = nn.AdaptiveAvgPool2d(1)
            self.drop = nn.Dropout(0.20)
            self.head_species = nn.Linear(224, num_classes)
            self.head_gifted = nn.Linear(224, 1)

        def forward(self, x):
            h = self.stem(x)
            h = self.layer1(h)
            h = self.layer2(h)
            h = self.layer3(h)
            h = self.layer4(h)
            feat = self.drop(self.pool(h).flatten(1))
            return self.head_species(feat), self.head_gifted(feat).squeeze(-1)

    device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
    ckpt = torch.load(model_path, map_location=device, weights_only=False)
    classes = ckpt['classes']
    model = HiveCellNet(len(classes)).to(device)
    model.load_state_dict(ckpt['state_dict'])
    model.eval()
    _MODEL_CACHE = (model, classes, device)
    return _MODEL_CACHE


def _shift_crop(bgr, dx, dy):
    M = np.array([[1.0, 0.0, dx], [0.0, 1.0, dy]], dtype=np.float32)
    return cv2.warpAffine(bgr, M, (bgr.shape[1], bgr.shape[0]), borderMode=cv2.BORDER_REPLICATE)


def _sample_crops(bgr, matrix, size, dx=0):
    """Sample at the same pixel centers as extract50CropsRGB."""
    step = 106/64 if size == 64 else 1
    left, top = (53, 53) if size == 64 else (64, 40)
    y, x = np.indices((size, size), dtype=np.float32)
    cells = []
    for i in range(50):
        cx, cy = canon_center(i%5+1, i//5+1)
        pts = np.stack((cx-left+(x+.5+dx)*step, cy-top+(y+.5)*step), axis=2)
        coords = cv2.perspectiveTransform(pts, matrix)
        cells.append(cv2.remap(bgr, coords, None, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE))
    return np.stack(cells)[:, :, :, ::-1].copy()


def _read_details(batches, config):
    import torch
    fields = config['fields']
    limits = config['limits']
    logits = torch.cat(batches).split([len(v) for v in fields.values()], 1)
    probs = [z.softmax(1).reshape(len(batches), 50, -1).mean(0).numpy() for z in logits]
    levels = probs[list(fields).index('level')]
    counts = np.bincount(levels[levels.max(1) >= .9].argmax(1), minlength=levels.shape[1])
    counts[0] = 0
    if counts.max() >= 10:
        levels[levels.max(1) < .9] *= 1 + limits.get('prior', 0) * counts
        levels /= levels.sum(1, keepdims=True)
    rows = []
    for i in range(50):
        row = dict(unsure=[], fieldConfidence={})
        for (name, values), p in zip(fields.items(), probs):
            value = values[p[i].argmax()]
            conf = float(p[i].max())
            row['fieldConfidence'][name] = conf
            if conf < limits[name] or (name == 'level' and not value):
                row['unsure'].append(name)
                value = False if name == 'radioactive' else None
            row[name] = value
        rows.append(row)
    return rows


def detect_hive_from_image(bgr, corners=None):
    """Detect the hive grid and classify all slots (species + gifted + confidence).

    Args:
        bgr: OpenCV BGR image array.
        corners: Optional 4x2 list/array of [x, y] corners [TL, TR, BR, BL] to override auto-grid.
    """
    import torch
    import torch.nn.functional as F

    H_img, W_img = bgr.shape[:2]
    if corners is not None:
        corners_arr = np.asarray(corners, dtype=np.float32).reshape(4, 2)
        M = homography_from_corners(corners_arr)
        grid_info = dict(manual_corners=True, fallback=False)
    else:
        M, corners_arr, grid_info = detect_hive_homography(bgr)

    import os
    import json
    from pathlib import Path
    from scanner.train_details import load_reader

    directory = Path(os.getenv('MODEL_DIR', Path(__file__).resolve().parents[2] / 'models'))
    meta = directory / 'hive_cnn_meta.json'
    config = json.loads(meta.read_text()) if meta.exists() else {}
    if config.get('version') == 'v6':
        model = load_reader(directory / 'details.pt', config['options'])
        classes, device = config['classes'], 'cpu'
        detail = torch.from_numpy(_sample_crops(bgr, M, 112)).permute(0, 3, 1, 2).float()/255
    else:
        model, classes, device = _load_classifier()
        detail = None
    empty_idx = classes.index('_EMPTY')
    batches = []
    all_probs = np.zeros((50, len(classes)), dtype=np.float32)
    all_gifted = np.zeros(50, dtype=np.float32)
    with torch.no_grad():
        for dx in (0, -2, 2):
            tensor = torch.from_numpy(_sample_crops(bgr, M, 64, dx)).permute(0, 3, 1, 2).to(device).float()/255
            if detail is None:
                sp_logits, gf_logits = model(tensor)
            else:
                sp_logits, gf_logits, logits = model(tensor, detail)
                batches.append(logits)
            all_probs += F.softmax(sp_logits, dim=-1).cpu().numpy()/3
            all_gifted += torch.sigmoid(gf_logits).cpu().numpy()/3
    details = _read_details(batches, config) if batches else None

    # Determine trailing empty slots from the top row downward (partial hives <50 bees)
    raw_preds = []
    for idx in range(50):
        r = idx // 5 + 1
        c = idx % 5 + 1
        p = all_probs[idx]
        empty_p = float(p[empty_idx])
        p_bees = p.copy()
        p_bees[empty_idx] = -1.0
        top3_i = np.argsort(-p_bees)[:3]
        best_i = int(top3_i[0])
        is_empty = (empty_p > 0.62) and (empty_p > float(p_bees[best_i]))
        raw_preds.append(dict(
            index=idx, c=c, r=r,
            bee=classes[best_i],
            confidence=round(float(p_bees[best_i]), 4),
            gifted=bool(all_gifted[idx] >= 0.5),
            empty=is_empty,
            empty_prob=round(empty_p, 3),
            mutation=None,
            top3=[dict(bee=classes[int(k)], prob=round(float(p_bees[int(k)]), 3)) for k in top3_i],
        ))

    # Keep contiguous slots from (1,1) up to the last non-empty slot (standard BSS bottom-up hive filling)
    last_filled = 49
    while last_filled >= 0 and raw_preds[last_filled]['empty']:
        last_filled -= 1
    filled_count = max(1, last_filled + 1)

    layout = []
    low_conf = []
    for i in range(filled_count):
        item = raw_preds[i]
        # If an interior cell was occluded and looked empty, keep its top bee candidate but mark low confidence
        conf = item['confidence'] * (0.5 if item['empty'] else 1.0)
        entry = dict(
            c=item['c'], r=item['r'], bee=item['bee'], gifted=item['gifted'], mutation=None,
            confidence=round(conf, 4), top3=item['top3'],
        )
        entry.update(level=None, beequip=None, radioactive=False, unsure=[],
                     fieldConfidence=dict(level=0, beequip=0, radioactive=0, mutation=0))
        if details:
            entry.update(details[i])
        entry['fieldConfidence'].update(bee=item['confidence'], gifted=float(max(all_gifted[i], 1-all_gifted[i])))
        if details:
            entry['unsure'] = [k for k in ('bee', 'gifted') if entry['fieldConfidence'][k] < .72] + entry['unsure']
        layout.append(entry)
        if conf < 0.72:
            low_conf.append(i)

    # Compute projected hex polygons for each of the 50 canonical slots in original image coordinates
    # so the frontend can draw the exact grid overlay directly on the user's screenshot!
    hex_local = np.array([
        [CANON_R * 0.90 * math.cos(k * math.pi / 3), CANON_R * 0.90 * math.sin(k * math.pi / 3)]
        for k in range(6)
    ], dtype=np.float32)
    cell_centers_img = []
    for i in range(filled_count):
        c, r = i % 5 + 1, i // 5 + 1
        cx, cy = CANON_CENTERS[(c, r)]
        pt = cv2.perspectiveTransform(np.array([[[cx, cy]]], dtype=np.float32), M).reshape(2)
        cell_centers_img.append([round(float(pt[0]), 1), round(float(pt[1]), 1)])

    mean_conf = float(np.mean([x['confidence'] for x in layout])) if layout else 0.0
    return dict(
        layout=layout,
        size=len(layout),
        empty_slots=50 - len(layout),
        corners=[[round(float(x), 1), round(float(y), 1)] for x, y in corners_arr],
        centers=cell_centers_img,
        image_size=[W_img, H_img],
        mean_confidence=round(mean_conf, 4),
        low_confidence=low_conf,
        grid_info=grid_info,
    )
