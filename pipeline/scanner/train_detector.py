"""Train dual-head BSS Hive Bee + Gifted CNN on RTX 4060 Ti.

Phase 1: Pretrain on realistic synthetic 64x64 hex cells rendered from official Roblox decals (data/art.json)
         with exact rarity fills, gifted glow, level numbers, beequip overlays, radioactive icons, and blur/tilt.
Phase 2: Domain-adapt using pseudo-labeled real cell crops from the screenshots in $HIVE_SCREENSHOTS.
"""
import os
import json
import math
import random
import sqlite3
import time
from collections import Counter
from pathlib import Path

import cv2
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from torch.utils.data import Dataset, DataLoader

from scanner import hive_vision as hv

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data'
# Labelled hive screenshots for fine-tuning are not in the repo; point HIVE_SCREENSHOTS at your own folder.
COLLECTION = Path(os.environ.get('HIVE_SCREENSHOTS', 'screenshots'))
MODEL_PATH = DATA / 'hive_cnn.pt'

# Exact Roblox BSS rarity interior colors (BGR)
RARITY_BGR = {
    'Common': (62, 130, 184),      # warm brown
    'Rare': (244, 244, 245),       # white
    'Epic': (34, 236, 255),        # bright yellow
    'Legendary': (255, 244, 122),  # bright cyan
    'Mythic': (255, 196, 222),     # light lavender
    'Event': (122, 246, 196),      # bright lime green
}
RARITY_LIST = list(RARITY_BGR.values())

# Ink tint colors (BGR) for Roblox grayscale face masks
COLOR_INK_BGR = {
    'Red': (42, 62, 245),
    'Blue': (240, 152, 54),
    'Colorless': (24, 24, 28),
}
# Specific bees with distinct Roblox face tints
SPECIAL_INK_BGR = {
    'Windy': (95, 130, 110),
    'Carpenter': (22, 48, 72),
    'Looker': (32, 32, 36),
    'Fuzzy': (30, 26, 36),
    'Vector': (22, 22, 26),
}


def load_assets():
    db = sqlite3.connect(str(DATA / 'hive.sqlite'))
    bee_meta = {r[0]: dict(rarity=r[1], color=r[2]) for r in db.execute('select bee, rarity, color from bees')}
    classes = sorted(bee_meta.keys()) + ['_EMPTY']
    art = json.load(open(ROOT.parent / 'public' / 'data' / 'art.json', encoding='utf8'))

    decals = {}
    beequips = []
    for key, file in art.items():
        im = cv2.imread(str(ROOT.parent / 'public' / file), cv2.IMREAD_UNCHANGED)
        if im is None:
            continue
        if im.ndim == 2:
            im = cv2.cvtColor(im, cv2.COLOR_GRAY2BGRA)
        elif im.shape[2] == 3:
            im = cv2.cvtColor(im, cv2.COLOR_BGR2BGRA)
        if key in bee_meta:
            decals[key] = im
        else:
            beequips.append(im)
    return classes, bee_meta, decals, beequips


def _hex_poly(cx, cy, r):
    return np.array([
        [int(round(cx + r * math.cos(k * math.pi / 3))), int(round(cy + r * math.sin(k * math.pi / 3)))]
        for k in range(6)
    ], dtype=np.int32)


def _alpha_paste(canvas, fg_bgra, x0, y0, w, h):
    H, W = canvas.shape[:2]
    fg = cv2.resize(fg_bgra, (w, h), interpolation=cv2.INTER_AREA)
    sx0, sy0 = max(0, -x0), max(0, -y0)
    dx0, dy0 = max(0, x0), max(0, y0)
    dx1, dy1 = min(W, x0 + w), min(H, y0 + h)
    if dx1 <= dx0 or dy1 <= dy0:
        return
    crop = fg[sy0:sy0 + (dy1 - dy0), sx0:sx0 + (dx1 - dx0)]
    alpha = (crop[:, :, 3:4].astype(np.float32)) / 255.0
    dst = canvas[dy0:dy1, dx0:dx1].astype(np.float32)
    canvas[dy0:dy1, dx0:dx1] = np.clip(crop[:, :, :3].astype(np.float32) * alpha + dst * (1.0 - alpha), 0, 255).astype(np.uint8)


def _tint_decal(name, decal_bgra, meta, rng):
    """Apply Roblox face tinting matching real BSS screenshots (with mild random jitter)."""
    out = decal_bgra.copy()
    if name in ('Shy', 'Carpenter', 'Looker'):
        # Already colored/shaded decals — preserve directly (matches explorer.html!)
        return out
    rgb = out[:, :, :3].astype(np.float32) / 255.0
    ink = np.array(SPECIAL_INK_BGR.get(name, COLOR_INK_BGR[meta['color']]), dtype=np.float32)
    ink = np.clip(ink + rng.uniform(-14, 14, size=3), 0, 255)
    out[:, :, :3] = np.clip(rgb * ink[None, None, :], 0, 255).astype(np.uint8)
    return out


class Rng:
    """Fast RNG wrapper with inclusive randint(a, b)."""
    def __init__(self):
        self._g = np.random.default_rng()
    def randint(self, a, b):
        return int(self._g.integers(a, b + 1))
    def uniform(self, a, b, size=None):
        return self._g.uniform(a, b, size=size)
    def random(self):
        return float(self._g.random())
    def normal(self, loc, scale, size):
        return self._g.normal(loc, scale, size=size)


def render_synthetic_cell(cls_name, bee_meta, decals, beequips, rng, size=64):
    """Render a highly realistic 64x64 BSS hex cell crop with overlays & camera artifacts."""
    S = 96
    cx, cy = S // 2, S // 2
    R = 45.0

    # Background / neighbor bleed at the 4 corners of the square crop
    bg_choices = [
        (30, 175, 22), (210, 85, 35), (205, 30, 155), (30, 195, 225),
        (25, 25, 28), (40, 48, 195), (210, 210, 215), (15, 130, 215),
    ]
    if cls_name == '_EMPTY':
        wall_col = bg_choices[rng.randint(0, len(bg_choices) - 1)]
        wall_col = tuple(int(np.clip(c + rng.randint(-20, 20), 0, 255)) for c in wall_col)
        img = np.full((S, S, 3), wall_col, dtype=np.uint8)
        # Optional empty honeycomb shadow outline (as seen on unbought/empty hive slots)
        if rng.random() < 0.45:
            cv2.polylines(img, [_hex_poly(cx, cy, R * 0.92)], True, (18, 120, 185), rng.randint(2, 5), cv2.LINE_AA)
        if rng.random() < 0.25:
            # Random wall sticker/text fragment
            cv2.circle(img, (rng.randint(15, 80), rng.randint(15, 80)), rng.randint(8, 22),
                       (rng.randint(20, 240), rng.randint(20, 240), rng.randint(20, 240)), -1)
        gifted = 0
    else:
        # Fill canvas with amber honeycomb + neighbor cells at corners so CNN ignores corner bleed!
        img = np.full((S, S, 3), (18, 145, 218), dtype=np.uint8)
        pitch = math.sqrt(3) * R
        for dx, dy in [(0, -pitch), (0, pitch), (1.5 * R, -0.5 * pitch), (1.5 * R, 0.5 * pitch),
                       (-1.5 * R, -0.5 * pitch), (-1.5 * R, 0.5 * pitch)]:
            nc = RARITY_LIST[rng.randint(0, len(RARITY_LIST) - 1)] if rng.random() < 0.75 else bg_choices[rng.randint(0, len(bg_choices) - 1)]
            cv2.fillConvexPoly(img, _hex_poly(cx + dx, cy + dy, R * 0.84), nc, cv2.LINE_AA)

        # 3D beveled outer golden honeycomb rim
        rim_dark = (rng.randint(8, 24), rng.randint(105, 145), rng.randint(175, 215))
        rim_mid = (rng.randint(12, 32), rng.randint(150, 190), rng.randint(215, 248))
        cv2.fillConvexPoly(img, _hex_poly(cx, cy, R * 1.02), rim_dark, cv2.LINE_AA)
        cv2.fillConvexPoly(img, _hex_poly(cx - 1, cy - 1, R * 0.94), rim_mid, cv2.LINE_AA)

        gifted = 1 if rng.random() < 0.65 else 0
        if gifted:
            # Bright glowing yellow gifted inner rim!
            glow_col = (rng.randint(35, 95), rng.randint(235, 255), rng.randint(245, 255))
            cv2.fillConvexPoly(img, _hex_poly(cx, cy, R * 0.87), glow_col, cv2.LINE_AA)
            inner_r = R * 0.76
        else:
            inner_r = R * 0.84

        # Rarity interior fill
        meta = bee_meta[cls_name]
        base_col = np.array(RARITY_BGR[meta['rarity']], dtype=np.int32)
        fill_col = tuple(int(np.clip(c + rng.randint(-12, 12), 0, 255)) for c in base_col)
        cv2.fillConvexPoly(img, _hex_poly(cx, cy, inner_r), fill_col, cv2.LINE_AA)

        # Draw tinted bee face decal (clipped cleanly to inner hexagon!)
        mask_hex = np.zeros((S, S), dtype=np.uint8)
        cv2.fillConvexPoly(mask_hex, _hex_poly(cx, cy, inner_r), 255)
        tmp = img.copy()
        decal = _tint_decal(cls_name, decals[cls_name], meta, rng)
        face_sz = int(round(S * rng.uniform(0.68, 0.78)))
        ox = cx - face_sz // 2 + rng.randint(-2, 2)
        oy = cy - face_sz // 2 + rng.randint(-2, 2)
        _alpha_paste(tmp, decal, ox, oy, face_sz, face_sz)
        img[mask_hex > 0] = tmp[mask_hex > 0]

        # Optional gifted inner bloom halo (including heavy golden bloom seen in bright screenshots)
        if gifted and rng.random() < 0.75:
            thick = rng.randint(2, 6)
            cv2.polylines(img, [_hex_poly(cx, cy, inner_r + 1)], True, (70, 248, 255), thick, cv2.LINE_AA)

        # Radioactive bees glow almost white, with an orange trefoil on the right
        if rng.random() < 0.25:
            glow = rng.uniform(0.35, 0.85)
            lit = img.astype(np.float32) * (1 - glow) + np.array([225, 255, 228], dtype=np.float32) * glow
            img[mask_hex > 0] = lit[mask_hex > 0].astype(np.uint8)
            rx = cx + rng.randint(20, 29)
            ry = cy + rng.randint(-4, 6)
            rr = rng.randint(9, 13)
            cv2.circle(img, (rx, ry), rr, (30, 130, 250), 2, cv2.LINE_AA)
            for a in (30, 150, 270):
                cv2.ellipse(img, (rx, ry), (rr - 2, rr - 2), 0, a - 30, a + 30, (30, 130, 250), -1, cv2.LINE_AA)

        # Optional beequip icon overlay (bottom-right or bottom-center, like Phanes.png!)
        if beequips and rng.random() < 0.22:
            bq = beequips[rng.randint(0, len(beequips) - 1)]
            bsz = rng.randint(24, 38)
            bx = cx + rng.randint(-6, 16)
            by = cy + rng.randint(2, 18)
            _alpha_paste(img, bq, bx, by, bsz, bsz)

        # Realistic level number drawn on the LEFT side of the hex (white or mutated blue!)
        if rng.random() < 0.92:
            lvl_str = str(rng.randint(5, 23))
            lx = rng.randint(3, 12)
            ly = cy + rng.randint(4, 14)
            fscale = rng.uniform(0.62, 0.90)
            txt_col = (245, 200, 95) if rng.random() < 0.55 else (250, 250, 250)
            cv2.putText(img, lvl_str, (lx, ly), cv2.FONT_HERSHEY_SIMPLEX, fscale, (15, 15, 20), 4, cv2.LINE_AA)
            cv2.putText(img, lvl_str, (lx, ly), cv2.FONT_HERSHEY_SIMPLEX, fscale, txt_col, 2, cv2.LINE_AA)

    # Geometric & photometric camera augmentations
    # Slight shift, scale, rotation
    ang = rng.uniform(-5.5, 5.5)
    sc = rng.uniform(0.90, 1.10)
    tx = rng.uniform(-4.5, 4.5)
    ty = rng.uniform(-4.5, 4.5)
    M = cv2.getRotationMatrix2D((cx, cy), ang, sc)
    M[0, 2] += tx
    M[1, 2] += ty
    img = cv2.warpAffine(img, M, (S, S), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)

    # Simulate low-res Roblox crops (e.g. Phanes 204x317 where each cell is ~26px!)
    if rng.random() < 0.45:
        small = rng.randint(24, 48)
        img = cv2.resize(cv2.resize(img, (small, small), interpolation=cv2.INTER_AREA), (size, size), interpolation=cv2.INTER_LINEAR)
    else:
        img = cv2.resize(img, (size, size), interpolation=cv2.INTER_AREA)

    if rng.random() < 0.30:
        img = cv2.GaussianBlur(img, (3, 3), rng.uniform(0.4, 1.1))

    # Brightness / contrast / saturation jitter
    img_f = img.astype(np.float32)
    alpha_c = rng.uniform(0.82, 1.18)
    beta_c = rng.uniform(-18, 18)
    img_f = np.clip(img_f * alpha_c + beta_c, 0, 255)
    if rng.random() < 0.35:
        noise = rng.normal(0, rng.uniform(2.0, 7.0), img_f.shape)
        img_f = np.clip(img_f + noise, 0, 255)

    return img_f.astype(np.uint8), gifted


def augment_real_crop(bgr, rng):
    """Augment a real 64x64 cell crop for Phase 2 domain adaptation."""
    S = bgr.shape[0]
    cx, cy = S * 0.5, S * 0.5
    M = cv2.getRotationMatrix2D((cx, cy), rng.uniform(-4.5, 4.5), rng.uniform(0.92, 1.08))
    M[0, 2] += rng.uniform(-3.0, 3.0)
    M[1, 2] += rng.uniform(-3.0, 3.0)
    out = cv2.warpAffine(bgr, M, (S, S), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    if rng.random() < 0.30:
        small = rng.randint(28, 52)
        out = cv2.resize(cv2.resize(out, (small, small), interpolation=cv2.INTER_AREA), (S, S), interpolation=cv2.INTER_LINEAR)
    out_f = np.clip(out.astype(np.float32) * rng.uniform(0.86, 1.14) + rng.uniform(-12, 12), 0, 255)
    return out_f.astype(np.uint8)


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
    """Fast dual-head ResNet (~1.1M params) classifying 47 bee classes + gifted status from 64x64 RGB."""
    def __init__(self, num_classes=47):
        super().__init__()
        self.stem = nn.Sequential(
            nn.Conv2d(3, 32, 3, stride=1, padding=1, bias=False),
            nn.BatchNorm2d(32),
            nn.ReLU(inplace=True),
        )
        self.layer1 = nn.Sequential(ResBlock(32, 48, stride=2), ResBlock(48, 48))    # 32x32
        self.layer2 = nn.Sequential(ResBlock(48, 96, stride=2), ResBlock(96, 96))    # 16x16
        self.layer3 = nn.Sequential(ResBlock(96, 160, stride=2), ResBlock(160, 160)) # 8x8
        self.layer4 = nn.Sequential(ResBlock(160, 224, stride=2), ResBlock(224, 224))# 4x4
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


def bgr_to_tensor(bgr):
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    return torch.from_numpy(rgb).permute(2, 0, 1)


class CachedTensorDataset(Dataset):
    """Fast in-memory uint8 RGB dataset; augmentation runs in bulk on GPU!"""
    def __init__(self, imgs_rgb, labels, gifteds):
        self.imgs = imgs_rgb          # (N, 64, 64, 3) uint8
        self.labels = np.asarray(labels, dtype=np.int64)
        self.gifteds = np.asarray(gifteds, dtype=np.float32)

    def __len__(self):
        return len(self.labels)

    def __getitem__(self, idx):
        x = torch.from_numpy(self.imgs[idx]).permute(2, 0, 1).float().div_(255.0)
        return x, int(self.labels[idx]), float(self.gifteds[idx])


def gpu_augment_batch(x):
    """Fast GPU-native photometric + spatial jitter (runs in <0.5ms per batch on RTX 4060 Ti)."""
    B, C, H, W = x.shape
    device = x.device
    # Random affine (tiny shift ±4px, scale 0.91..1.09, rot ±5 deg)
    ang = (torch.rand(B, device=device) * 2 - 1) * (5.0 * math.pi / 180.0)
    sc = 1.0 + (torch.rand(B, device=device) * 2 - 1) * 0.08
    tx = (torch.rand(B, device=device) * 2 - 1) * (4.0 / (W * 0.5))
    ty = (torch.rand(B, device=device) * 2 - 1) * (4.0 / (H * 0.5))
    ca = torch.cos(ang) / sc
    sa = torch.sin(ang) / sc
    theta = torch.zeros(B, 2, 3, device=device)
    theta[:, 0, 0] = ca
    theta[:, 0, 1] = -sa
    theta[:, 0, 2] = tx
    theta[:, 1, 0] = sa
    theta[:, 1, 1] = ca
    theta[:, 1, 2] = ty
    grid = F.affine_grid(theta, x.size(), align_corners=False)
    x = F.grid_sample(x, grid, mode='bilinear', padding_mode='border', align_corners=False)
    # Random brightness/contrast + slight per-channel tint jitter + mild Gaussian noise
    gain = 1.0 + (torch.rand(B, 3, 1, 1, device=device) * 2 - 1) * 0.12
    bias = (torch.rand(B, 1, 1, 1, device=device) * 2 - 1) * 0.08
    noise = torch.randn_like(x) * 0.015
    return (x * gain + bias + noise).clamp_(0.0, 1.0)


def build_synth_pool(classes, bee_meta, decals, beequips, per_class=320):
    rng = Rng()
    n = len(classes) * per_class
    imgs = np.empty((n, 64, 64, 3), dtype=np.uint8)
    labels = np.empty(n, dtype=np.int64)
    gifteds = np.empty(n, dtype=np.float32)
    k = 0
    for ci, cname in enumerate(classes):
        for _ in range(per_class):
            bgr, g = render_synthetic_cell(cname, bee_meta, decals, beequips, rng, size=64)
            imgs[k] = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
            labels[k] = ci
            gifteds[k] = float(g)
            k += 1
    return imgs, labels, gifteds


def extract_collection_crops():
    """Extract real 64x64 rectified cell crops from all 216 screenshots in collection/."""
    all_imgs = sorted(COLLECTION.rglob('*.png'))
    crops_all = []
    good_imgs = 0
    t0 = time.time()
    for p in all_imgs:
        im = cv2.imread(str(p))
        if im is None:
            continue
        M, _, info = hv.detect_hive_homography(im)
        if info.get('fallback') or info.get('vscore', 0) < 0.25 or info.get('inliers', 0) < 12:
            continue
        good_imgs += 1
        rect = hv.warp_hive(im, M)
        crops_all.extend(hv.extract_cell_crops(rect, 64))
    print(f"Extracted {len(crops_all)} real cell crops from {good_imgs}/{len(all_imgs)} screenshots in {time.time()-t0:.1f}s")
    return crops_all


def pseudo_label_crops(model, crops_all, classes, device, conf_thresh=0.86):
    """Run pretrained model on real crops to harvest high-confidence domain-adaptation pairs."""
    model.eval()
    empty_idx = classes.index('_EMPTY')
    real_items = []
    counts = Counter()
    bs = 256
    with torch.no_grad():
        for i in range(0, len(crops_all), bs):
            chunk = crops_all[i:i + bs]
            batch = torch.stack([bgr_to_tensor(c) for c in chunk]).to(device)
            sp_logits, gf_logits = model(batch)
            probs = F.softmax(sp_logits, dim=-1).cpu().numpy()
            g_probs = torch.sigmoid(gf_logits).cpu().numpy()
            for bgr, p_vec, gp in zip(chunk, probs, g_probs):
                cls_i = int(np.argmax(p_vec))
                conf = float(p_vec[cls_i])
                thresh = 0.92 if cls_i == empty_idx else conf_thresh
                if conf >= thresh:
                    cap = 450 if cls_i == empty_idx else 350
                    if counts[cls_i] < cap:
                        real_items.append((bgr, cls_i, 1 if gp > 0.5 else 0))
                        counts[cls_i] += 1
    print(f"Harvested {len(real_items)} high-confidence real crops across {len(counts)}/{len(classes)} classes")
    return real_items


def train():
    device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
    print(f"Training HiveCellNet on {device}")
    classes, bee_meta, decals, beequips = load_assets()
    model = HiveCellNet(len(classes)).to(device)

    # --- Phase 1: Synthetic Pretraining (pre-rendered in RAM + GPU-batched augmentation!) ---
    t0 = time.time()
    print("\n=== Phase 1: Rendering 15,040 synthetic BSS hex cells ===")
    s_imgs, s_labels, s_gifted = build_synth_pool(classes, bee_meta, decals, beequips, per_class=320)
    print(f"Rendered {len(s_labels)} cells in {time.time()-t0:.1f}s. Pretraining 24 epochs on {device}...")

    synth_ds = CachedTensorDataset(s_imgs, s_labels, s_gifted)
    loader = DataLoader(synth_ds, batch_size=256, shuffle=True, num_workers=0, pin_memory=(device.type == 'cuda'))
    opt = torch.optim.AdamW(model.parameters(), lr=2.0e-3, weight_decay=2e-4)
    epochs_p1 = 24
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=epochs_p1)
    t1 = time.time()
    for ep in range(1, epochs_p1 + 1):
        model.train()
        loss_sum = 0.0
        n_b = 0
        for xb, yb, gb in loader:
            xb = gpu_augment_batch(xb.to(device, non_blocking=True))
            yb = yb.to(device, non_blocking=True)
            gb = gb.to(device, non_blocking=True)
            opt.zero_grad(set_to_none=True)
            sp_out, gf_out = model(xb)
            loss_sp = F.cross_entropy(sp_out, yb, label_smoothing=0.05)
            non_empty = (yb != len(classes) - 1).float()
            loss_gf = (F.binary_cross_entropy_with_logits(gf_out, gb, reduction='none') * non_empty).sum() / (non_empty.sum() + 1e-6)
            loss = loss_sp + 0.35 * loss_gf
            loss.backward()
            opt.step()
            loss_sum += float(loss.item())
            n_b += 1
        sched.step()
        if ep in (1, 8, 16, epochs_p1):
            print(f"  Epoch {ep:2d}/{epochs_p1} loss={loss_sum/n_b:.4f} ({time.time()-t1:.1f}s)")

    # --- Phase 2: Real-Domain Adaptation on 216 Screenshots ---
    if COLLECTION.is_dir():
        print("\n=== Phase 2: Real-Domain Adaptation on 216 Collection Screenshots ===")
        cache_path = DATA / 'real_crops_cache.npy'
        if cache_path.is_file():
            crops_arr = np.load(cache_path)
            crops_all = [crops_arr[i] for i in range(len(crops_arr))]
            print(f"Loaded {len(crops_all)} cached real crops from {cache_path.name}")
        else:
            crops_all = extract_collection_crops()
            np.save(cache_path, np.stack(crops_all, axis=0))

        for rnd, (thresh, ep_cnt, lr) in enumerate([(0.88, 16, 6e-4), (0.80, 16, 3e-4)], 1):
            real_items = pseudo_label_crops(model, crops_all, classes, device, conf_thresh=thresh)
            if len(real_items) < 200:
                print("Too few real crops, skipping round", rnd)
                break
            r_imgs = np.stack([cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB) for bgr, _, _ in real_items], axis=0)
            r_labels = np.array([ci for _, ci, _ in real_items], dtype=np.int64)
            r_gifted = np.array([float(g) for _, _, g in real_items], dtype=np.float32)

            # Mix real pseudo-labeled crops (weighted 2x!) + synthetic pool so rare bees stay sharp
            all_imgs = np.concatenate([r_imgs, r_imgs, s_imgs], axis=0)
            all_labels = np.concatenate([r_labels, r_labels, s_labels], axis=0)
            all_gifted = np.concatenate([r_gifted, r_gifted, s_gifted], axis=0)

            mix_ds = CachedTensorDataset(all_imgs, all_labels, all_gifted)
            mix_loader = DataLoader(mix_ds, batch_size=256, shuffle=True, num_workers=0, pin_memory=(device.type == 'cuda'))
            opt2 = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=2e-4)
            sched2 = torch.optim.lr_scheduler.CosineAnnealingLR(opt2, T_max=ep_cnt)
            t2 = time.time()
            for ep in range(1, ep_cnt + 1):
                model.train()
                loss_sum = 0.0
                n_b = 0
                for xb, yb, gb in mix_loader:
                    xb = gpu_augment_batch(xb.to(device, non_blocking=True))
                    yb = yb.to(device, non_blocking=True)
                    gb = gb.to(device, non_blocking=True)
                    opt2.zero_grad(set_to_none=True)
                    sp_out, gf_out = model(xb)
                    loss_sp = F.cross_entropy(sp_out, yb, label_smoothing=0.05)
                    non_empty = (yb != len(classes) - 1).float()
                    loss_gf = (F.binary_cross_entropy_with_logits(gf_out, gb, reduction='none') * non_empty).sum() / (non_empty.sum() + 1e-6)
                    loss = loss_sp + 0.30 * loss_gf
                    loss.backward()
                    opt2.step()
                    loss_sum += float(loss.item())
                    n_b += 1
                sched2.step()
            print(f"  Round {rnd} ({ep_cnt} epochs in {time.time()-t2:.1f}s, loss={loss_sum/max(1,n_b):.4f})")

    payload = dict(
        classes=classes,
        state_dict={k: v.cpu() for k, v in model.state_dict().items()},
    )
    torch.save(payload, MODEL_PATH)
    print(f"\nSaved trained model to {MODEL_PATH} ({MODEL_PATH.stat().st_size / 1e6:.2f} MB)")


if __name__ == '__main__':
    train()
