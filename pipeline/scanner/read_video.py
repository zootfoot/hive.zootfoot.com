"""Read the honey counter and the buff icons from a recording, once a second.

python -m scanner.read_video boost.mp4                writes data/videos/boost.json and prints a summary
python -m scanner.read_video boost.mp4 --unknown x.png  also draws the icons it has no name for

The boxes default to a 1080p recording of Roblox in a maximised window. For another layout pass --honey and --buffs.
Icons are named after examples in data/buff_icons.npz (not in the repository). Needs Tesseract for the counter.
"""
import argparse
import bisect
import json
import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np
import pytesseract

DATA = Path(__file__).resolve().parents[1] / 'data'
ICONS = DATA / 'buff_icons.npz'  # features (n, 900) and names
TESSERACT = Path('C:/Program Files/Tesseract-OCR/tesseract.exe')
PAGE = 25  # counters per page of text, one Tesseract run each
MAX_DISTANCE = 40  # average colour difference to the nearest example, above it an icon is unknown


def sample(path, bottom, start, end):
    """The top of the picture once a second."""
    video = cv2.VideoCapture(str(path))
    fps, length = video.get(cv2.CAP_PROP_FPS), video.get(cv2.CAP_PROP_FRAME_COUNT)
    if not fps:
        raise SystemExit(f'Cannot open {path}')
    end = min(int(length / fps), end or 10 ** 9)

    def part(seconds):
        video = cv2.VideoCapture(str(path))
        video.set(cv2.CAP_PROP_POS_FRAMES, round(seconds[0] * fps))
        k, frames = round(seconds[0] * fps), []
        for second in seconds:
            while k < round(second * fps) and video.grab():
                k += 1
            ok, frame = video.read()
            k += 1
            if ok or frames:
                frames.append(frame[:bottom].copy() if ok else frames[-1])
        return frames

    with ThreadPoolExecutor(6) as pool:
        parts = pool.map(part, [v.tolist() for v in np.array_split(np.arange(start, end), 6)])
        return np.array([frame for frames in parts for frame in frames])


def read_honey(frames, box):
    """[second, honey] pairs. Honey never goes down, so the longest rising run of readings drops the misread ones."""
    x, y, w, h = box

    def page(start):
        strips = []
        for frame in frames[start:start + PAGE]:
            crop = 255 - frame[y:y + h, x:x + w].max(2)
            crop = cv2.resize(crop, (w * 48 // h, 48), interpolation=cv2.INTER_CUBIC)
            strips.append(cv2.copyMakeBorder(crop, 14, 14, 20, 20, cv2.BORDER_CONSTANT, value=170))
        d = pytesseract.image_to_data(np.vstack(strips), config='--psm 6 -c tessedit_char_whitelist=0123456789,',
                                      output_type=pytesseract.Output.DICT)
        lines = {}
        for text, top, height in zip(d['text'], d['top'], d['height']):
            if text.strip():
                lines.setdefault(int((top + height / 2) // 76), []).append(text)
        return [(start + i, re.sub(r'\D', '', ''.join(v))) for i, v in lines.items()]

    with ThreadPoolExecutor(8) as pool:
        found = [r for rows in pool.map(page, range(0, len(frames), PAGE)) for r in rows if len(r[1]) > 6]
    common = {n for n, _ in Counter(len(v) for _, v in found).most_common(4)}
    found = sorted((t, int(v)) for t, v in found if len(v) in common)
    tails, index, previous = [], [], []
    for k, (_, value) in enumerate(found):
        j = bisect.bisect_right(tails, value)
        tails[j:j + 1] = [value]
        index[j:j + 1] = [k]
        previous.append(index[j - 1] if j else -1)
    chain, k = [], index[-1] if index else -1
    while k >= 0:
        chain.append(found[k])
        k = previous[k]
    return chain[::-1]


def tiles(frames, top, bottom, pitch, offset):
    """Every place a buff icon can be, as (seconds, places, 20, 20, 3), and which of them hold one."""
    count = int((frames.shape[2] - offset) // pitch)
    out = np.zeros((len(frames), count, 20, 20, 3), np.uint8)
    for t, frame in enumerate(frames):
        for k in range(count):
            left = max(0, round(offset + k * pitch))
            out[t, k] = cv2.resize(frame[top:bottom, left:round(offset + (k + 1) * pitch)], (20, 20),
                                   interpolation=cv2.INTER_AREA)
    # The row of icons ends at the first two places without any detail.
    detail = np.abs(np.diff(out.astype(np.float32).mean(4)[:, :, 8:], axis=3)).mean((2, 3))
    flat = (detail[:, :-1] < 5) & (detail[:, 1:] < 5)
    end = np.where(flat.any(1), flat.argmax(1), count)
    return out, np.arange(count)[None] < end[:, None]


def features(icons):
    return icons[..., :15, :, :].reshape(-1, 900).astype(np.float32)  # the stack count is below that


def nearest(x, examples):
    index, distance = [], []
    squares = (examples ** 2).sum(1)
    for i in range(0, len(x), 20000):
        part = x[i:i + 20000]
        d = (part ** 2).sum(1)[:, None] - 2 * part @ examples.T + squares
        index.append(d.argmin(1))
        distance.append(np.sqrt(np.maximum(d.min(1), 0) / 900))
    return np.concatenate(index), np.concatenate(distance)


def uptime(on, gap=3):
    """Share of the time, ignoring the few seconds an icon fades out before it is renewed."""
    on = on.copy()
    seen = np.nonzero(on)[0]
    for a, b in zip(seen, seen[1:]):
        if b - a <= gap + 1:
            on[a:b] = True
    return float(on.mean())


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('video', type=Path)
    p.add_argument('--honey', default='718,50,145,24', help='box around the honey counter: x,y,width,height')
    p.add_argument('--buffs', default='80,118,38,-2', help='row of buff icons: top,bottom,width of one,x of the first')
    p.add_argument('--start', type=int, default=0, help='first second to count')
    p.add_argument('--end', type=int, help='last second to count')
    p.add_argument('--unknown', type=Path, help='draw icons without a name to this picture')
    a = p.parse_args()
    if TESSERACT.exists():
        pytesseract.pytesseract.tesseract_cmd = str(TESSERACT)
    honey_box = [int(v) for v in a.honey.split(',')]
    top, bottom, pitch, offset = (float(v) for v in a.buffs.split(','))
    frames = sample(a.video, int(max(bottom, honey_box[1] + honey_box[3])), a.start, a.end)
    honey = read_honey(frames, honey_box)
    icons, present = tiles(frames, int(top), int(bottom), pitch, offset)
    known = np.load(ICONS)
    index, distance = nearest(features(icons), known['features'])
    names = known['names'][index].reshape(present.shape)
    near = distance.reshape(present.shape) < MAX_DISTANCE
    result = dict(
        seconds=len(frames),
        honey=[[t + a.start, v] for t, v in honey],
        uptime={n: round(uptime(((names == n) & near & present).any(1)), 3) for n in sorted(set(known['names'])) if n != '-'},
    )
    out = DATA / 'videos' / (a.video.stem[:60].strip() + '.json')
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(result), encoding='utf8')
    if len(honey) > 1:
        gained, span = honey[-1][1] - honey[0][1], honey[-1][0] - honey[0][0]
        print(f'{gained / 1e12:,.2f}T in {span / 60:.1f} minutes, {gained / span * 3600 / 1e12:,.2f}T an hour '
              f'({len(honey)} of {len(frames)} seconds read)')
    for name, share in sorted(result['uptime'].items(), key=lambda kv: -kv[1]):
        print(f'  {name:16}{share:6.0%}')
    if a.unknown:
        x = icons[present & ~near][::25][:400]
        x = np.concatenate([x, np.zeros((-len(x) % 20, 20, 20, 3), np.uint8)])
        cv2.imwrite(str(a.unknown), x.reshape(-1, 20, 20, 20, 3).swapaxes(1, 2).reshape(-1, 400, 3))
    print('Saved', out)


if __name__ == '__main__':
    main()
