"""Extract tools, bags, accessories and amulets from the wiki snapshot into public/data/items.json,
and download their icons into public/img/items. Run from pipeline/ after sources.wiki: python -m sources.items"""
import json, re, sqlite3, time
from pathlib import Path
import requests

DATA = Path(__file__).resolve().parents[1] / 'data'
SITE = Path(__file__).resolve().parents[1].parent / 'public'
ICONS = SITE / 'img' / 'items'
API = 'https://bee-swarm-simulator.fandom.com/api.php'
SLOTS = {'Hats': 'hat', 'Belts': 'belt', 'Boots': 'boots', 'Guards': 'guard'}
AMULETS = ['Star Amulet', 'Moon Amulet', 'Ant Amulet', 'Stick Bug Amulet', 'King Beetle Amulet', 'Shell Amulet', 'Cog Amulet']


def pages():
    out = {}
    for f in (DATA / 'wiki' / '0').glob('[0-9]*.json'):
        for p in json.loads(f.read_text(encoding='utf8'))['pages']:
            if not p['redirect']:
                out[p['title']] = p['source']
    return out


def infobox(source, name):
    """Parameters of the first {{name ...}} template, with nested templates kept intact."""
    m = re.search(r'\{\{\s*' + name + r'\s*\n?\|', source)
    if not m:
        return None
    depth, i = 0, m.start()
    for j in range(i, len(source) - 1):
        two = source[j:j + 2]
        if two == '{{':
            depth += 1
        elif two == '}}':
            depth -= 1
            if depth == 0:
                body = source[m.end():j]
                break
    else:
        return None
    params, depth, cur = {}, 0, ''
    for ch in body + '|':
        if ch == '|' and depth == 0:
            if '=' in cur:
                k, v = cur.split('=', 1)
                params[k.strip().lower()] = v.strip()
            cur = ''
            continue
        depth += {'{': 1, '[': 1, '}': -1, ']': -1}.get(ch, 0)
        cur += ch
    return params


def clean(text):
    text = re.sub(r'<!--.*?-->', '', text, flags=re.S)
    text = re.sub(r'\{\{Hover\|([^|}]*)\|[^}]*\}\}', r'\1', text)
    text = re.sub(r'\[\[(?:[^\]|]*\|)?([^\]]*)\]\]', r'\1', text)
    text = re.sub(r'<br\s*/?>', '\n', text)
    text = re.sub(r"'''?|<[^>]+>", '', text)
    return text.strip()


def number(text):
    m = re.search(r'[\d,.]+', text or '')
    return float(m.group().replace(',', '')) if m else None


def lines(text):
    return [x.strip() for x in clean(text or '').split('\n') if x.strip()]


def icon(file, slug):
    """Download a 96px thumbnail of a wiki file once."""
    out = ICONS / (slug + '.png')
    if out.is_file():
        return
    r = requests.get(API, params=dict(action='query', titles='File:' + file, prop='imageinfo', iiprop='url',
                                      iiurlwidth=96, format='json'), timeout=30,
                     headers={'User-Agent': 'HiveComboPlanner/1.0 (item icons)'})
    info = next(iter(r.json()['query']['pages'].values())).get('imageinfo')
    if not info:
        print('no image for', file)
        return
    out.write_bytes(requests.get(info[0].get('thumburl') or info[0]['url'], timeout=30).content)
    time.sleep(.3)


def slugify(name):
    return re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')


def write_bees():
    """Base stats and gifted hive bonus per bee, from the database build.py makes."""
    db = sqlite3.connect(str(DATA / 'hive.sqlite'))
    out = {}
    for bee, color, rarity, attack, pollen, gather, honey, convert, gifted in db.execute(
            'SELECT bee,color,rarity,attack,pollen,gather_seconds,honey,convert_seconds,gifted_bonus FROM bees ORDER BY bee'):
        out[bee] = dict(color=color, rarity=rarity, attack=attack, pollen=pollen, gather=gather, honey=honey,
                        convert=convert, gifted=gifted.strip())
    (SITE / 'data' / 'bees.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf8')


def main():
    src = pages()
    ICONS.mkdir(parents=True, exist_ok=True)
    items = {'tools': [], 'bags': [], 'hat': [], 'belt': [], 'boots': [], 'guard': [], 'amulets': []}
    for title, text in sorted(src.items()):
        cats = set(re.findall(r'\[\[Category:([^\]|]+)', text))
        if (box := infobox(text, 'Tool')) and 'Tools' in cats | {'Tools'}:
            low, high = (re.findall(r'\d+(?:\.\d+)?', box.get('range', '')) + ['0', '0'])[:2]
            patches = (float(low) + float(high or low)) / 2 if '-' in box.get('range', '').split('(')[0] else float(low)
            if flowers := re.search(r'from the (\d+) flowers', box.get('pattern', '')):
                patches = float(flowers[1])  # e.g. Spark Staff hits a few flowers, not its whole range
            items['tools'].append(dict(
                name=title, icon=slugify(title), collect=number(box.get('collectbase')), patches=patches,
                time=number(box.get('time')), shop=clean(box.get('shop', '')),
                colors={c: number(box[c + 'multiplier']) for c in ('white', 'red', 'blue') if number(box.get(c + 'multiplier'))}))
            icon(box.get('image', title + '.png').strip(), slugify(title))
        elif box := infobox(text, 'Bag'):
            items['bags'].append(dict(name=title, icon=slugify(title), capacity=number(box.get('capacity')),
                                      stats=lines(box.get('stats'))))
            icon((box.get('image1') or box.get('image') or title + '.png').strip(), slugify(title))
        elif (box := infobox(text, 'Accessory')) and (slot := next((SLOTS[c] for c in cats if c in SLOTS), None)):
            items[slot].append(dict(name=title, icon=slugify(title), stats=lines(box.get('stats'))))
            icon((box.get('image1') or box.get('image') or title + '.png').strip(), slugify(title))
    for title in AMULETS:
        # Pages list each tier as "[[File:X.png|40px]] Gold Shell Amulet"; keep one icon per tier.
        tiers = {}
        for file, label in re.findall(r'\[\[File:([^|\]]+)\|[^\]]*\]\]\s*([A-Z][\w ]*?' + title.split()[0] + r'[\w ]*?Amulet)', src[title]):
            tier = label.split()[0] if label.split()[0] in ('Bronze', 'Silver', 'Gold', 'Diamond', 'Supreme') else 'Standard'
            if tier not in tiers:
                tiers[tier] = slugify(label)
                icon(file.strip(), tiers[tier])
        if not tiers:
            tiers['Standard'] = slugify(title)
            icon(title + '.png', slugify(title))
        items['amulets'].append(dict(name=title, icons=tiers))
    for k in ('tools', 'bags'):
        items[k].sort(key=lambda x: (x.get('collect') or 0) * (x.get('patches') or 0) / (x.get('time') or 1) if k == 'tools' else x['capacity'] or 0)
    write_bees()
    (SITE / 'data' / 'items.json').write_text(json.dumps(items, ensure_ascii=False, indent=1), encoding='utf8')
    print({k: len(v) for k, v in items.items()})


if __name__ == '__main__':
    main()
