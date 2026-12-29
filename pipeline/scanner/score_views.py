"""Run from repo root with Python Playwright and Chrome installed."""
import base64
import json
import os
from pathlib import Path
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright

DATA = Path('pipeline/data/hive-views')
FIELDS = 'bee gifted level mutation beequip radioactive'.split()


def scan(names):
    env = dict(os.environ, PORT='43186', MODEL_DIR=str(Path(os.getenv('MODEL_DIR', 'models')).resolve()))
    for filename in ('hive_cnn.onnx', 'hive_cnn_meta.json'):
        if not (Path(env['MODEL_DIR']) / filename).is_file():
            raise FileNotFoundError(filename)
    proc = subprocess.Popen(['node', 'server.mjs'], env=env, stdout=subprocess.PIPE,
                            creationflags=getattr(subprocess, 'BELOW_NORMAL_PRIORITY_CLASS', 0))
    try:
        assert b'listening' in proc.stdout.readline()
        import psutil
        server = psutil.Process(proc.pid)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel='chrome', args=['--disable-gpu'])
            page = browser.new_page()
            page.route('**/*', lambda route: route.continue_() if route.request.url.startswith(
                'http://127.0.0.1:43186/') else route.abort())
            page.goto('http://127.0.0.1:43186/js/detector.js')
            page.evaluate("async () => { await import('/js/detector.js') }")
            for name in names:
                path = (next((DATA.parent/'reports'/('2026-12-23-'+name)).glob('*-hive.png'))
                        if name.isdigit() else DATA/(name+'.png'))
                src = 'data:image/png;base64,' + base64.b64encode(path.read_bytes()).decode()
                cpu = sum(server.cpu_times()[:2])
                start = time.monotonic()
                if os.getenv('SAVE_CROPS'):
                    page.once('request', lambda req: (DATA/'runs'/(name+'.rgb')).write_bytes(req.post_data_buffer or b''))
                result = page.evaluate("async src => (await import('/js/detector.js')).detectHiveInBrowser(src)", src)
                print(name, round(time.monotonic()-start, 3), 'server CPU', round(sum(server.cpu_times()[:2])-cpu, 3), flush=True)
                yield name, result['layout']
            browser.close()
    finally:
        proc.terminate()
        proc.wait()


def score(preds, truth):
    errors = []
    for field in FIELDS:
        n = bad = missed = tp = fp = fn = uncertain = 0
        for name, layout in preds.items():
            for i, cell in enumerate(truth[name]):
                if field not in cell:
                    continue
                n += 1
                row = layout[i] if i < len(layout) else {}
                a, b = row.get(field), cell[field]
                uncertain += field in row.get('unsure', [])
                if a != b:
                    errors.append([name, i, field, a, b])
                    bad += field not in row.get('unsure', [])
                    missed += field in row.get('unsure', [])
                tp += bool(a and b)
                fp += bool(a and not b)
                fn += bool(b and not a)
        print(field, 'wrong unflagged', f'{bad}/{n}', 'excluded', len(preds)*50-n, 'unsure', uncertain, 'wrong among unsure', missed,
              f'precision {tp}/{tp+fp} recall {tp}/{tp+fn}' if field in ['mutation','beequip'] else '')
    return errors


if __name__ == '__main__':
    split, tag = sys.argv[1:]
    names = json.loads((DATA/'split.json').read_text())[split]
    truth = json.loads((DATA/'labels.json').read_text())
    preds = dict(scan(names))
    errors = score(preds, truth)
    dest = DATA/'runs'/tag
    dest.mkdir(parents=True, exist_ok=True)
    (dest/(split+'.json')).write_text(json.dumps(dict(preds=preds, errors=errors), indent=1))
