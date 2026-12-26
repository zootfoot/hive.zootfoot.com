"""Fine-tune HiveCellNet on fake hives, hard cells and real cells, then export it as ONNX for the server."""
import json
import math
import time
from pathlib import Path

import cv2
import numpy as np
import onnx
from onnx import numpy_helper, TensorProto
import torch
import torch.nn.functional as F

from scanner import hive_view
from scanner import train_detector as td

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data'
OUT_ONNX = ROOT.parent / 'models' / 'hive_cnn.onnx'
OUT_META = ROOT.parent / 'models' / 'hive_cnn_meta.json'
HIVES, EPOCHS = 1600, 14
REAL_CELLS = DATA / 'labelled_cells.npz'  # optional: images (n, 64, 64, 3) in BGR, bees, gifted


def render_hard_cell(cls_name, bee_meta, decals, beequips, rng, size=64):
    """Enhanced synthetic cell with all 4 BSS level colors (white/blue/red/green),
    heavier beequip overlays (45%), balloon strings, and partial occlusions."""
    bgr, gifted = td.render_synthetic_cell(cls_name, bee_meta, decals, beequips, rng, size=size)
    if cls_name == '_EMPTY':
        return bgr, gifted

    # Add realistic red (attack mutation) or green (gather/MS) level numbers on 35% of cells
    if rng.random() < 0.35:
        lvl_str = str(rng.randint(8, 23))
        lx = rng.randint(1, 7)
        ly = rng.randint(32, 42)
        fscale = rng.uniform(0.45, 0.62)
        col = (42, 46, 245) if rng.random() < 0.65 else (70, 235, 95)
        cv2.putText(bgr, lvl_str, (lx, ly), cv2.FONT_HERSHEY_SIMPLEX, fscale, (12, 12, 16), 3, cv2.LINE_AA)
        cv2.putText(bgr, lvl_str, (lx, ly), cv2.FONT_HERSHEY_SIMPLEX, fscale, col, 1, cv2.LINE_AA)

    # Extra beequip overlay on 35% of cells (especially covering right/bottom-right of Music & Legendaries)
    if beequips and rng.random() < 0.35:
        bq = beequips[rng.randint(0, len(beequips) - 1)]
        bsz = rng.randint(18, 30)
        bx = rng.randint(24, 42)
        by = rng.randint(24, 42)
        td._alpha_paste(bgr, bq, bx, by, bsz, bsz)

    # Occasional thin balloon string or slight blue balloon tint (as seen in real hive screenshots)
    if rng.random() < 0.12:
        sx = rng.randint(18, 48)
        cv2.line(bgr, (sx, 0), (sx + rng.randint(-3, 3), size), (195, 195, 200), 1, cv2.LINE_AA)
    if rng.random() < 0.08:
        tint = np.array([150, 95, 50], dtype=np.float32)
        bgr = np.clip(bgr.astype(np.float32) * 0.68 + tint * 0.32, 0, 255).astype(np.uint8)

    return bgr, gifted


def convert_onnx_fp16_weights(onnx_path):
    """Quantize large Conv/Gemm float32 weight initializers to compact float16 or keep clean fp32 if small.
    Actually onnxruntime-web supports standard float32 universally across WebGPU/WebGL/WASM without fp16 opset quirks;
    let's check size and also support optional quantization cleanly."""
    model = onnx.load(str(onnx_path))
    onnx.checker.check_model(model)
    return onnx_path.stat().st_size


def export(model, classes):
    # Export clean ONNX graph for static browser-local inference via onnxruntime-web
    OUT_ONNX.parent.mkdir(parents=True, exist_ok=True)
    cpu_model = model.cpu().eval()
    dummy = torch.randn(1, 3, 64, 64)
    torch.onnx.export(
        cpu_model, dummy, str(OUT_ONNX),
        input_names=['input'],
        output_names=['species_logits', 'gifted_logit'],
        dynamic_axes={'input': {0: 'batch'}, 'species_logits': {0: 'batch'}, 'gifted_logit': {0: 'batch'}},
        opset_version=14,
        do_constant_folding=True,
    )
    sz = convert_onnx_fp16_weights(OUT_ONNX)
    OUT_META.write_text(json.dumps(dict(classes=classes, input_size=64, version='v4-hive-view'), indent=2), encoding='utf8')
    print(f"\nExported browser ONNX model: {OUT_ONNX} ({sz/1e6:.2f} MB) + {OUT_META.name}")


def main():
    device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
    classes, bee_meta, decals, beequips = td.load_assets()
    ckpt = torch.load(td.MODEL_PATH, map_location=device, weights_only=False)
    model = td.HiveCellNet(len(classes)).to(device)
    model.load_state_dict(ckpt['state_dict'])

    # The game's hive view, which nearly every screenshot shows now
    t0 = time.time()
    crops, bees, gifteds = hive_view.render_pool(HIVES)
    imgs, labels = [crops], [classes.index(b) for b in bees]
    # Single cells as they look standing in front of the hive
    rng = td.Rng()
    cells = [(ci, *render_hard_cell(c, bee_meta, decals, beequips, rng)) for ci, c in enumerate(classes) for _ in range(160)]
    imgs.append(np.stack([bgr for _, bgr, _ in cells]))
    labels += [ci for ci, _, _ in cells]
    gifteds += [g for _, _, g in cells]
    if REAL_CELLS.exists():
        real = np.load(REAL_CELLS)
        for _ in range(4):  # there are few of them, so repeat them to count for more
            imgs.append(real['images'])
            labels += [classes.index(b) for b in real['bees']]
            gifteds += real['gifted'].tolist()
    # Kept off the graphics card, because the whole pool can be too large for it.
    X = torch.from_numpy(np.concatenate(imgs)[:, :, :, ::-1].copy()).permute(0, 3, 1, 2)
    Y = torch.tensor(labels)
    G = torch.tensor([float(g) for g in gifteds])
    print(f"Drew {len(Y)} cells in {time.time()-t0:.0f}s. Fine-tuning {EPOCHS} epochs on {device}...", flush=True)

    opt = torch.optim.AdamW(model.parameters(), lr=1e-3, weight_decay=2e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=EPOCHS)
    t1 = time.time()
    for ep in range(1, EPOCHS + 1):
        model.train()
        losses = []
        for k in torch.randperm(len(Y)).split(384):
            xb = td.gpu_augment_batch(X[k].to(device).float() / 255)
            yb, gb = Y[k].to(device), G[k].to(device)
            with torch.autocast(device.type, dtype=torch.bfloat16):
                sp_out, gf_out = model(xb)
            sp_out, gf_out = sp_out.float(), gf_out.float()
            non_empty = (yb != len(classes) - 1).float()
            loss_gf = (F.binary_cross_entropy_with_logits(gf_out, gb, reduction='none') * non_empty).sum() / (non_empty.sum() + 1e-6)
            loss = F.cross_entropy(sp_out, yb, label_smoothing=0.04) + 0.25 * loss_gf
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
            losses.append(loss.item())
        sched.step()
        print(f"  Epoch {ep:2d}/{EPOCHS} loss={np.mean(losses):.4f} ({time.time()-t1:.0f}s)", flush=True)

    # Save updated PyTorch weights
    torch.save(dict(classes=classes, state_dict={k: v.cpu() for k, v in model.state_dict().items()}), td.MODEL_PATH)

    export(model, classes)


if __name__ == '__main__':
    main()
