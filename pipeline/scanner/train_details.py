"""Train the hive scanner using the private, whole-hive split."""
import json
import sys
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'pipeline/data/hive-views'
RUNS = DATA / 'runs'


def prepare():
    from PIL import Image, ImageDraw, ImageFont
    from scanner.hive_view import MUTATIONS

    truth = json.loads((DATA/'labels.json').read_text())
    split = json.loads((DATA/'split.json').read_text())
    classes = json.loads((DATA/'backup/hive_cnn_meta.json').read_text())['classes']
    gear = [k for k in json.loads((ROOT/'public/data/art.json').read_text()) if k not in classes]
    rows = []
    digit_masks = {str(d): [] for d in range(10)}
    for name in split['train']:
        raw = np.fromfile(RUNS/(name+'.rgb'), np.uint8)
        bees = raw[:614400].reshape(50,64,64,3)
        details = raw[1843200:].reshape(50,112,112,3)
        for i, cell in enumerate(truth[name]):
            if not cell.get('bee'):
                continue
            labels = [
                cell['level'] if cell.get('level') is not None else -100,
                MUTATIONS.index(cell['mutation']) if 'mutation' in cell else -100,
                (gear.index(cell['beequip']) + 1 if cell['beequip'] else 0) if 'beequip' in cell else -100,
                int(cell['radioactive']) if 'radioactive' in cell else -100,
            ]
            gifted = int(cell['gifted']) if 'gifted' in cell else -100
            rows.append((bees[i], details[i], labels, cell['bee'], gifted))
            if cell.get('level') is None or cell.get('mutation') is not None:
                continue
            lvl = str(cell['level'])
            if len(lvl) != 2:
                continue
            # White digit components separated from the bright face by their dark outlines.
            binary = np.uint8(details[i].min(2) >= 136)
            _, ids, stats, _ = cv2.connectedComponentsWithStats(binary)
            comps = [n for n, (x, y, w, h, _) in enumerate(stats)
                     if n > 0 and 14 <= h <= 32 and 4 <= w <= 22 and 6 <= x <= 52 and 20 <= y <= 52]
            if len(comps) != 2:
                continue
            comps.sort(key=lambda n: stats[n, 0])
            x0, y0, w0, h0, _ = stats[comps[0]]
            x1, y1, w1, h1, _ = stats[comps[1]]
            if abs(y0 - y1) > 3 or abs(h0 - h1) > 3 or not (9 <= (x1 + w1 / 2) - (x0 + w0 / 2) <= 20):
                continue
            for ch, n in zip(lvl, comps):
                x, y, w, h, _ = stats[n]
                m = np.uint8(ids[y:y+h, x:x+w] == n)
                nw = max(4, min(16, int(round(24 * w / h))))
                canvas = np.zeros((24, 16), np.float32)
                canvas[:, (16 - nw) // 2:(16 - nw) // 2 + nw] = cv2.resize(m.astype(np.float32), (nw, 24), interpolation=cv2.INTER_AREA)
                digit_masks[ch].append(canvas)
    # Synthesize digits that rarely or never appear in training views using the closest matching bold font.
    font = ImageFont.truetype('verdanab.ttf', 48)
    glyphs = {}
    for d in range(10):
        ch = str(d)
        if len(digit_masks[ch]) >= 5:
            glyphs[ch] = np.mean(digit_masks[ch], 0).astype(np.float32)
        else:
            im = Image.new('L', (80, 80), 0)
            ImageDraw.Draw(im).text((40, 40), ch, font=font, fill=255, anchor='mm')
            arr = np.array(im) > 127
            ys, xs = np.where(arr)
            crop = arr[ys.min():ys.max()+1, xs.min():xs.max()+1].astype(np.float32)
            canvas = np.zeros((24, 16), np.float32)
            canvas[:, 1:15] = cv2.resize(crop, (14, 24), interpolation=cv2.INTER_AREA)
            glyphs[ch] = canvas
    # The private source manifest excludes test and validation groups and ambiguous visual matches.
    archive = np.load(DATA.parent/'labelled_cells.npz')
    for row in json.loads((DATA/'archive-train.json').read_text()):
        if row['source'] not in split['train']:
            raise ValueError('Archive source outside the training split')
        i = row['index']
        rows.append((archive['images'][i,:,:,::-1], np.zeros((112,112,3),np.uint8), [-100]*4,
                     archive['bees'][i], int(archive['gifted'][i])))
    bee, detail, labels, names, gifted = map(np.array, zip(*rows))
    np.savez(RUNS/'real.npz', bee=bee, detail=detail, labels=labels, names=names, gifted=gifted)
    np.savez(RUNS/'glyphs.npz', **glyphs)


def render(job):
    from scanner import train_detector as td, hive_view as hv
    worker, count, perspective, prefix = job
    cv2.setNumThreads(1)
    assets = td.load_assets()
    fonts = hv._fonts()
    glyphs = dict(np.load(RUNS / 'glyphs.npz'))
    for index in range(worker, count, 4):
        path = RUNS / f'{prefix}{index}.npz'
        if path.exists():
            continue
        rng = td.Rng()
        rng._g = np.random.default_rng(20261229 + index + 1000*perspective)
        hives = [hv.render_hive(*assets, rng, fonts, glyphs, perspective) for _ in range(20)]
        bee, detail, labels, names, gifted = map(np.concatenate, zip(*hives))
        np.savez(path, bee=bee, detail=detail, labels=labels, names=names, gifted=gifted)
        print(index, flush=True)


def model():
    import torch
    from torch import nn

    def branch(outputs):
        layers = []
        channels = 3
        for width in [16, 24, 48, 64]:
            layers.extend([nn.Conv2d(channels, width, 3, 2, 1, bias=False),
                           nn.BatchNorm2d(width), nn.ReLU(),
                           nn.Conv2d(width, width, 3, 1, 1, bias=False),
                           nn.BatchNorm2d(width), nn.ReLU()])
            channels = width
        return nn.Sequential(*layers, nn.Flatten(), nn.Linear(1024, outputs))

    class Reader(nn.Module):
        def __init__(self):
            super().__init__()
            self.digits = branch(35)
            self.gear = branch(48)
            self.species = branch(48)

        def forward(self, bee, detail):
            number = self.digits(detail[:, :, 10:74, :64])
            gear = self.gear(detail[:, :, 32:96, 32:96])
            return torch.cat((number, gear, self.species(bee)), 1)

    return Reader()


def train(count, epochs, tag, resume=None, prefix=None):
    import torch
    import torch.nn.functional as F
    torch.manual_seed(117)
    torch.cuda.set_per_process_memory_fraction(.08)
    net = model().cuda()
    if prefix is None:
        prefix = 'angled' if resume else 'wide'
    if resume:
        net.load_state_dict(torch.load(RUNS/resume/'details.pt',map_location='cpu',weights_only=True))
    opt = torch.optim.AdamW(net.parameters(), lr=.001 if resume else .003)
    classes = json.loads((DATA/'backup/hive_cnn_meta.json').read_text())['classes']

    def load(name):
        with np.load(RUNS / name) as z:
            species = [classes.index(n) for n in z['names']]
            labels = np.column_stack((z['labels'], species, z['gifted'])).astype(np.int64)
            return [torch.from_numpy(z[key]).cuda().permute(0,3,1,2) for key in ('bee','detail')] + [torch.from_numpy(labels).cuda()]

    real = load('real.npz')
    for epoch in range(epochs):
        if epoch in (5, 10, 15):
            opt.param_groups[0]['lr'] *= .4
        correct = torch.zeros(6, device='cuda')
        seen = torch.zeros_like(correct)
        for index in range(count):
            fake = load(f'{prefix}{index}.npz')
            for ids in torch.randperm(1000,device='cuda').split(48):
                sample = torch.randint(len(real[0]), (16,), device='cuda')
                bee, detail, y = [torch.cat([x[ids], r[sample]]) for x,r in zip(fake,real)]
                bee, detail = bee.float()/255, detail.float()/255
                offset = torch.randint(-2,3,(2,)).tolist()
                gain = .85 + .3*torch.rand(len(y),3,1,1,device='cuda')
                logits = net(bee.roll(offset,(2,3))*gain, detail.roll(offset,(2,3))*gain)
                columns = logits.split((26,9,46,2,47,1),1)
                loss = sum(F.cross_entropy(z,t) for z,t in zip(columns[:5],y.T[:5]))
                g_valid = y[:, 5] >= 0
                if g_valid.any():
                    loss += F.binary_cross_entropy_with_logits(columns[5][g_valid, 0], y[g_valid, 5].float())
                opt.zero_grad(set_to_none=True)
                loss.backward()
                opt.step()
                with torch.no_grad():
                    for i,z in enumerate(columns):
                        mask = y[:, i] >= 0
                        if mask.any():
                            guess = z[mask].argmax(1) if i != 5 else (z[mask, 0] > 0)
                            correct[i] += (guess == y[mask, i]).sum()
                            seen[i] += mask.sum()
        folder = RUNS/(tag+str(epoch+1))
        folder.mkdir(exist_ok=True)
        torch.save(net.state_dict(), folder/'details.pt')
        print(folder.name, (correct/seen).tolist(),torch.cuda.max_memory_reserved(),flush=True)


def load_reader(path, options):
    import torch
    import torch.nn.functional as F
    from scanner.hive_view import LEVELS
    from scanner.train_detector import HiveCellNet

    def lab(x):
        rgb = torch.where(x > .04045, ((x+.055)/1.055)**2.4, x/12.92)
        xyz = rgb @ torch.tensor([[.43395, .21267, .01776], [.37621, .71515, .10947], [.18984, .07218, .87277]])
        x,y,z = torch.where(xyz > .008856, xyz**(1/3), 7.787*xyz+16/116).unbind(1)
        return torch.stack((116*y-16,500*(x-y),200*(y-z)),1)

    class Scanner(torch.nn.Module):
        def __init__(self):
            super().__init__()
            self.base = HiveCellNet()
            base = torch.load(DATA.parent/'hive_cnn.pt',
                              map_location='cpu',weights_only=False)
            self.base.load_state_dict(base['state_dict'])
            self.reader = model()
            self.reader.load_state_dict(torch.load(path, map_location='cpu', weights_only=True))
            if options.get('color'):
                masks = torch.tensor(options['digits'])[:, None]
                ink = F.pad(masks, (3, 3, 3, 3))
                outline = F.max_pool2d(ink, 5, 1, 2) - ink
                self.register_buffer('kernels', options.get('ink', 1.) * ink / ink.sum((2, 3), True) - outline / outline.sum((2, 3), True))
                self.register_buffer('points', ink.flatten(1).topk(80).indices)

        def sample(self, detail, levels):
            window = detail[:, :, 18:72, 4:62]
            corr = F.conv2d(window.mean(1, True), self.kernels)  # (50, 10, 25, 37)
            probs = levels.softmax(1)
            pred = probs[:, 1:].argmax(1) + 1  # 1..25
            support = probs.max(1).values[:, None]
            ones = pred % 10
            tens = torch.clamp(pred // 10, min=0, max=9)
            # Couple tens and ones positions for 2-digit levels so both digits are sampled together.
            right = F.max_pool2d(corr[:, :, :, 10:37], (3, 7), stride=1, padding=(1, 0))  # (50, 10, 25, 21)
            t_map = corr[:, :, :, :21].gather(1, tens[:, None, None, None].expand(-1, 1, 25, 21))[:, 0]
            r_map = right.gather(1, ones[:, None, None, None].expand(-1, 1, 25, 21))[:, 0]
            pair_pos = (t_map + r_map).flatten(1).argmax(1, keepdim=True)
            o_single_map = corr.gather(1, ones[:, None, None, None].expand(-1, 1, 25, 37))[:, 0]
            o_single_pos = o_single_map.flatten(1).argmax(1, keepdim=True)
            o_pts = self.points[ones]
            t_pts = self.points[tens]
            # For 2-digit levels, locate the ones digit at the exact best dx in [10..16] on row py.
            py, px = pair_pos // 21, pair_pos % 21
            t_idx = (py + t_pts // 22) * 58 + px + t_pts % 22
            dx_grid = torch.arange(10, 17, device=detail.device)[None, :]
            cand_x = (px + dx_grid).clamp(max=36)
            o_row = o_single_map.gather(1, py[:, :, None].expand(-1, 1, 37))[:, 0]  # (50, 37)
            best_ox = cand_x.gather(1, o_row.gather(1, cand_x).argmax(1, keepdim=True))
            o_pair_idx = (py + o_pts // 22) * 58 + best_ox + o_pts % 22
            o_single_idx = (o_single_pos // 37 + o_pts // 22) * 58 + o_single_pos % 37 + o_pts % 22
            flat_win = window.flatten(2)
            t_pix = flat_win.gather(2, t_idx[:, None, :].expand(-1, 3, -1))
            o_pair_pix = flat_win.gather(2, o_pair_idx[:, None, :].expand(-1, 3, -1))
            o_single_pix = flat_win.gather(2, o_single_idx[:, None, :].expand(-1, 3, -1))
            two_digit = (pred >= 10)[:, None, None]
            pixels = torch.cat((torch.where(two_digit, o_pair_pix, o_single_pix),
                                torch.where(two_digit, t_pix, o_single_pix)), 2)
            # Use the median of the brighter half to exclude the antialiased outline.
            bright = pixels.mean(1).topk(80).indices
            rgb = pixels.gather(2, bright[:, None, :].expand(-1, 3, -1)).topk(41).values[:, :, 40]
            white = (rgb.min(1).values > .77).float()[:, None]
            cast = ((rgb * white).sum(0) + 1) / (white.sum() + 1)
            corrected = (rgb / cast).clamp(0, 1)
            palette = lab(torch.tensor(LEVELS) / 255.)
            dist = torch.linalg.vector_norm(lab(corrected)[:, None, :] - palette[None, :, :], dim=2)
            return -dist / 4, support

        def forward(self, image, detail):
            species, gifted = self.base(image)
            levels, colors, gear, badge, aux, glow = self.reader(image, detail).split((26, 9, 46, 2, 47, 1), 1)
            if options.get('species'):
                # Arbitrate whenever base is not near-certain.
                p = species.softmax(1)
                weight = (p.max(1).values < options.get('species_gate', .98)).float()[:, None] * options['species']
                species = species + weight * aux.clamp(-6, 6)
            if options.get('gift'):
                gifted = options.get('gift_base', 1.) * gifted.clamp(-4, 4) + options['gift'] * glow[:, 0].clamp(-6, 6)
            if options.get('glow'):
                # The radioactive wash can hide a gifted rim in nearly all-gifted hives.
                obscured = (badge.softmax(1)[:, 1] > .98) & ((gifted > 2).float().sum() >= 45)
                gifted = torch.where(obscured & (gifted < 0), torch.full_like(gifted, .55), gifted)
            measured, support = self.sample(detail, levels)
            use = support > .35
            colors = torch.where(use, colors.clamp(-8, 8) * options.get('color_nn', .5) + measured.clamp(min=-10) * options['color'], colors)
            if options.get('flat_quality'):
                # Fine-grained noise on flat areas catches phone photos of a screen without tripping on sharp art.
                gray = detail.mean(1, keepdim=True)
                lap = (gray[:, :, 1:-1, 1:-1] - 0.25 * (
                    gray[:, :, :-2, 1:-1] + gray[:, :, 2:, 1:-1] + gray[:, :, 1:-1, :-2] + gray[:, :, 1:-1, 2:]
                )).abs()
                rng = F.max_pool2d(gray, 3, 1, 0) + F.max_pool2d(-gray, 3, 1, 0)
                flat = (rng < 0.12).float()
                noise = (lap * flat).sum() / (flat.sum() + 1.0)
                clean = noise < options['flat_quality']
                levels = torch.where(clean, levels, torch.zeros_like(levels))
                colors = torch.where(clean, colors, torch.zeros_like(colors))
                gear = torch.where(clean, gear, torch.zeros_like(gear))
            return species, gifted, torch.cat((levels, colors, gear, badge), 1)

    return Scanner().eval()


def export(source, tag):
    options = dict(color=1.5, color_nn=.35, species=1.5, species_gate=.98, gift=1.0, gift_base=1.0, ink=.4, glow=1., flat_quality=.009)
    import shutil
    import torch
    from scanner.hive_view import MUTATIONS
    dest = RUNS/tag
    dest.mkdir(exist_ok=True)
    if source != tag:
        shutil.copyfile(RUNS/source/'details.pt',dest/'details.pt')
    if options.get('color'):
        masks = np.load(RUNS/'glyphs.npz')
        options['digits'] = [masks[str(i)].round(3).tolist() for i in range(10)]
    net = load_reader(dest/'details.pt', options)
    torch.onnx.export(net,(torch.zeros(50,3,64,64),torch.zeros(50,3,112,112)),str(dest/'hive_cnn.onnx'),
                      input_names=['input','detail'],output_names=['species_logits','gifted_logit','fields_details'],
                      opset_version=17)
    meta = json.loads((DATA/'backup/hive_cnn_meta.json').read_text())
    art = json.loads((ROOT/'public/data/art.json').read_text())
    gear = [k for k in art if k not in meta['classes']]
    assert set(gear) == set(json.loads((DATA.parent/'combos.json').read_text())['beequips'])
    meta.update(version='v6', options=options, fields=dict(level=list(range(26)),mutation=MUTATIONS,
                beequip=[None]+gear,radioactive=[False,True]),
                limits=dict(prior=0,level=.92,mutation=.9,beequip=.90,radioactive=.8))
    (dest/'hive_cnn_meta.json').write_text(json.dumps(meta))



if __name__ == '__main__':
    if sys.platform == 'win32':
        import ctypes
        ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x4000)
    RUNS.mkdir(parents=True, exist_ok=True)
    if sys.argv[1] == 'prepare':
        prepare()
    elif sys.argv[1] == 'render':
        from multiprocessing import Pool
        perspective = 'angled' in sys.argv
        prefix = next((a.split('=', 1)[1] for a in sys.argv[3:] if a.startswith('prefix=')), 'angled' if perspective else 'wide')
        with Pool(4) as workers:
            workers.map(render, [(i, int(sys.argv[2]), perspective, prefix) for i in range(4)])
    elif sys.argv[1] == 'train':
        args = [a for a in sys.argv[4:] if not a.startswith('prefix=')]
        prefix = next((a.split('=', 1)[1] for a in sys.argv[4:] if a.startswith('prefix=')), None)
        train(int(sys.argv[2]), int(sys.argv[3]), *args, prefix=prefix)
    elif sys.argv[1] == 'export':
        export(*sys.argv[2:])
    else:
        raise SystemExit('Use prepare, render, train or export')
