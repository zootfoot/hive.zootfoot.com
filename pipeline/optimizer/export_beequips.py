"""Export the Python optimizer's market rolls and eligibility rules for browser plans."""
import json

from optimizer.optimize import MODES, SITE, bees, eligible, equipment, rolls, support, traits


def export():
    items, variants = {}, {}
    for profile in ('red', 'blue', 'white', 'attack', 'rbc', 'rbc-red'):
        for mode, pickup in MODES.items():
            if profile not in ('red', 'blue', 'white') and mode != 'boost':
                continue
            weights = traits(profile, mode, pickup)
            for g in rolls(weights, profile, pickup, 25, True, True):
                name = g['item']
                rule = equipment[name]
                if name not in items:
                    items[name] = dict(
                        limit=rule['limit'], level=rule['lvl'], gifted=rule['gifted'],
                        mutation=rule.get('mutGroup') or rule.get('mut') or None,
                        hosts=[b for b in bees if eligible(name, b)],
                    )
                key = (name, g['group'], g['roll'], g['high'])
                if key not in variants:
                    variants[key] = {k: g[k] for k in ('item', 'roll', 'group', 'low', 'high', 'grants')}
                    variants[key]['scores'] = {}
                variants[key]['scores'][profile + '/' + mode] = round(g['points'], 6)
    catalog = dict(items=items, rolls=list(variants.values()),
                   native={k: v.split() for k, v in support.NATIVE.items()})
    (SITE / 'beequips.json').write_text(json.dumps(catalog, separators=(',', ':')), encoding='utf-8')


if __name__ == '__main__':
    export()
