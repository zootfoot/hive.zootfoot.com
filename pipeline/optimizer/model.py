"""BSS-grounded utility model. Points are comparable only inside one scenario."""
import re, math
from collections import Counter, defaultdict
from optimizer.combo_rules import combo_weights
from optimizer.scenario import ALT_RULES

PROFILES = ['red', 'blue', 'white', 'mixed', 'open', 'rbc', 'rbc-red', 'attack', 'early']
MODES = {'boost': .95, 'macro': .42, 'ai': .77}

# Diminishing-return knees grounded in red-v5, white-v3, blue, rbc, and early-game guides.
KNEES = {
    'red': dict(Spicy=12, Precise=11, Vector=10, Baby=3, Music=1, Riley=2),
    'white': dict(Vector=17, Precise=7, Carpenter=5, Baby=4, Music=1),
    'blue': dict(Buoyant=16, Tadpole=9, Diamond=8, Music=3),
    'mixed': dict(Precise=4, Spicy=4, Vector=5, Tadpole=5, Buoyant=6, Music=3, Carpenter=2, Fuzzy=2, Baby=2),
    'open': {},
    'rbc-red': dict(Precise=10, Spicy=5, Vector=14, Tadpole=5),
    'rbc': dict(Tadpole=10, Buoyant=12, Precise=3, Music=3, Diamond=4, Fuzzy=2, Vector=3),
    'attack': dict(Lion=12, Precise=8, Spicy=6, Music=3, Rage=3, Vector=3, Brave=4),
    'early': dict(Music=5, Ninja=4, Baby=3, Diamond=3, Carpenter=3, Bubble=3, Riley=2, Bucko=2),
}


def traits(p, mode, q):
    t = defaultdict(float, dict(
        pollen=1.0, cap=.65, convert=.45, instant=.55, combat=.08, crit=.65, supercrit=.15,
        marks=q, flame=q, balloon=.65, bubble=.7, goo=.5, bomb=.55, token=q,
        diamond_scale=1.0, tadpole_trim=0.0, drop_tabby=0.0, windy_synergy=0.0,
        carpenter_boost=1.0, need_attack=0.0,
    ))
    if p == 'red':
        t.update(flame=1.65, crit=1.05, supercrit=1.45, marks=1.35, combat=.22, instant=.85,
                 balloon=.15, bubble=.05, goo=.35, bomb=.15)
    elif p == 'blue':
        t.update(balloon=1.65, bubble=1.45, convert=1.45, cap=1.15, crit=.55, supercrit=0.0,
                 marks=.05, flame=0.0, goo=.15, instant=0.0, bomb=.50)
    elif p == 'white':
        # White relies on Goo Conversion + Marks + Gummyballer, not raw Instant Conversion (white-v3 57)
        t.update(marks=1.85, goo=1.85, crit=1.05, supercrit=1.25, instant=.10,
                 flame=0.0, bubble=0.0, balloon=.10, bomb=.15)
    elif p == 'rbc-red':
        t.update(combat=.85, marks=1.25, flame=1.05, crit=1.05, supercrit=1.15, bubble=.10, balloon=.15)
    elif p == 'rbc':
        t.update(combat=.90, bubble=1.25, balloon=1.05, bomb=.55, supercrit=.45, flame=.05)
    elif p == 'early':
        t.update(bomb=.85, convert=.85, supercrit=0.0)
    elif p == 'attack':
        t = defaultdict(float, dict(
            combat=2.0, crit=1.0, supercrit=.9, token=.18 * q,
            diamond_scale=1.0, tadpole_trim=0.0, drop_tabby=0.0,
            windy_synergy=0.0, carpenter_boost=1.0, need_attack=1.0,
        ))
    for col in ('red', 'blue', 'white'):
        t[col] = 0.0 if p == 'attack' else (1.3 if p == col else .05 if p in ('red', 'white', 'blue') else .45)
    if mode != 'boost' and p != 'attack':
        t['convert'] *= 1.35
        t['cap'] *= 1.2
        t['instant'] *= .55
        t['marks'] *= q
        t['flame'] *= q
    if p == 'blue':
        t['instant'] = 0.0
    if mode == 'boost' and p != 'attack':  # only a boost keeps the field at the stack limit
        t['field'] = .38 if p.startswith('rbc') else 1.0
    return t


def evidence(db, p, mode):
    prior = Counter()
    refs = []
    if p in ('red', 'blue', 'rbc-red'):
        key, a, b = ('red-v5', 1298, 1352) if p == 'rbc-red' else ('red-v5', 367, 421) if p == 'red' else ('blue', 176, 227)
        lines = dict(db.execute('select line,body from guide_lines where guide=?', (key,)))
        for n in range(a, b + 1, 3):
            vals = list(map(int, lines[n].split('-')))
            prior[lines[n + 1]] = sum(vals) / len(vals)
        refs.append(f'{key} lines {a}-{b + 1}')
    if p == 'blue':
        refs += ['diamond-meta 18-20', 'blue-honeyday 61-67', 'blue §6.1 Tad Sync']
        if mode == 'boost':
            prior.update(Digital=1, Diamond=4, Tadpole=-2)
    if p == 'white':
        refs += ['white-v3 47-67, 285-310']
    if p == 'rbc':
        refs += ['blue-r25 35-45', 'blue-r20 112-120']
    if p == 'early':
        refs += ['early-game 143-151']
    return prior, refs


def marginal(b, p, mode, t, q, prior, gifted):
    name = b['bee']
    a = b['abilities_wikitext'].lower()
    attack = b['attack']
    base = (
        .10 * math.log1p(b['pollen'] / b['gather_seconds']) * t['pollen']
        + .055 * math.log1p(b['honey'] / b['convert_seconds']) * t['convert']
        + .15 * attack * t['combat']
    )
    roles = {
        'Spicy': 1.25 * t['flame'],
        'Vector': 1.25 * t['marks'],
        'Precise': q * (t['crit'] * .6 + t['supercrit'] * .8 + t['marks'] * .55),
        'Buoyant': 1.32 * t['balloon'],
        'Tadpole': 1.25 * t['bubble'],
        'Diamond': 1.18 * t['convert'] * t['diamond_scale'],
        'Carpenter': .88 * t['marks'] * t['carpenter_boost'],
        'Fuzzy': 1.25 * t['pollen'],
        # Nothing to fight while boosting. The red guide only runs Vicious for RBC (red-v5 1350, 1404-1407).
        'Vicious': 0 if mode == 'boost' and p in ('red', 'blue', 'white') else 4.0 * t['combat'],
        'Lion': .5 * t['combat'],
        'Digital': 1.75 * t['token'] + .9 * t['combat'],
        'Bear': 1.7 * t['pollen'],
        'Gummy': 1.45 * t['goo'],
        'Windy': t['white'] + t['token'] + (1.2 * t['windy_synergy'] if p == 'blue' else 0),
        'Photon': t['instant'] + .7 * t['token'],
        'Tabby': (1.2 * t['token'] + t['combat']) * (1 - 0.65 * t['drop_tabby']),
        'Baby': 1.55 * t['token'],
        'Music': 1.1 * t['crit'] + .6 * t['token'],
        'Rage': 1.5 * t['combat'],
        'Brave': 1.1 * t['combat'] + (0.9 * t['need_attack'] if p == 'red' else 0),
        'Ninja': .75 * t['token'],
    }
    role = roles.get(name, .50 * t['bomb'] * ('bomb' in a) + .6 * t['token'] * ('haste' in a or 'focus' in a))
    if 'red boost' in a or 'blue boost' in a:
        role += t['boost_trigger']
    if name == 'Fuzzy':
        role *= 1 - t['pollination_overlap']
    if name == 'Gummy':
        role *= 1 - 0.55 * t['goo_overlap']
    if b['color'] != 'Colorless':
        role += .24 * t[b['color'].lower()]
    first = 0.0
    if gifted:
        bonus = b['gifted_bonus'].lower()
        for word, w in [
            ('bee attack', t['combat']), ('critical', t['crit']), ('crit', t['crit']),
            ('bomb', t['bomb']), ('flame', t['flame']), ('bubble', t['bubble']),
            ('mark', t['marks']), ('instant', t['instant']), ('capacity', t['cap']),
            ('convert', t['convert']), ('ability', t['token']), ('pollen', t['pollen']),
        ]:
            if word in bonus:
                first = 1.05 * w
                for color in ['red', 'blue', 'white']:
                    if color in bonus:
                        first *= t[color]
                break
        if name == 'Basic':
            first = 3.2 * t['pollen']
        if name == 'Tabby' and t['drop_tabby'] > 0:
            first *= 0.35
        if name == 'Fuzzy':
            # Solo hives without Fuzzy/Hybrid/Tad alts need 1 Fuzzy Bee for field pollination (blue 692/1045). Not red ones:
            # that guide asks for Fuzzy alts, and none of its hives has the bee (red-v5 71-72, 350-500).
            first = (2.6 * t['pollen']) * (1 - t['pollination_overlap']) if p in ('blue', 'white', 'mixed') else first * (1 - t['pollination_overlap'])

    knees = KNEES[p].copy()
    if p == 'blue':
        if mode == 'boost':
            knees.update(Diamond=12, Tadpole=7)
        if t['tadpole_trim'] > 0:
            knees['Tadpole'] = max(ALT_RULES['minTadpoles'], round(knees['Tadpole'] - t['tadpole_trim']))
            knees['Diamond'] = min(ALT_RULES['maxDiamonds'], round(knees['Diamond'] + t['tadpole_trim'] * 1.5))
    if p == 'white' and t['carpenter_boost'] > 1.1:
        knees['Carpenter'] = 6
        knees['Vector'] = 15
    knee = knees.get(name, 1)
    if p == 'open':
        knee = 1

    eff_prior = prior[name]
    if p == 'blue':
        if name == 'Tadpole' and t['tadpole_trim'] > 0:
            eff_prior = max(ALT_RULES['minTadpoles'], eff_prior - t['tadpole_trim'])
        elif name == 'Diamond' and t['tadpole_trim'] > 0:
            eff_prior = eff_prior + t['tadpole_trim'] * 1.4
        elif name == 'Tabby' and t['drop_tabby'] > 0:
            eff_prior = 0
        elif name == 'Fuzzy' and t['pollination_overlap'] > ALT_RULES['dropFuzzyAt']:
            eff_prior = 0

    def unit(i):
        aligned = (i <= knee and name in knees)
        value = base + (role * (1 - .22 * (i - 1) / knee) if i <= knee else role * .78 * .68 ** min(i - knee, 7))
        value += .47 * min(1, max(0, eff_prior - i + 1))
        if p == 'open':
            value = base + role / (1 + (.65 if name in ('Fuzzy', 'Baby', 'Music', 'Rage') else .13) * (i - 1))
        if aligned:
            is_core = (
                (p == 'red' and name in ('Spicy', 'Precise', 'Vector'))
                or (p == 'blue' and name in ('Buoyant', 'Tadpole', 'Diamond'))
                or (p == 'white' and name in ('Vector', 'Precise', 'Carpenter'))
            )
            value += ((1.75 if is_core else 1.15) - .55 * i / knee) if p != 'attack' else .45
        if i == 1:
            value += first
        return value
    return unit


def effects(t, profile=None):
    """Compute combo utility scores from data/combos.json + combo_overrides.json.

    Automatically handles new combos added by Onett; tune specific OP combos in combo_overrides.json.
    """
    return combo_weights(t, profile=profile)


def roll_points(label, t, p, q):
    text = re.sub(r'\{[^}]+\}', '', label.lower()).strip()
    text = re.sub(r'[<\u2264]\s*\d+(?:\.\d+)?', '0', text)

    def stat(s):
        m = re.search(r'(\d+(?:\.\d+)?)(?:-\d+(?:\.\d+)?)?\s+(?:' + s + r')\b', text)
        return float(m[1]) if m else 0.0

    # Red and white convert in the field, so what a roll does at the hive is worth nothing to them.
    at_hive = 0 if p in ('red', 'white', 'rbc-red') else .085 * stat('crah') + .125 * stat('hah')
    values = {
        'pollen': .13 * stat('bap|bee ability pollen') + .26 * stat('bar') + .028 * stat('ar') + .07 * stat('bgp|bee gather pollen'),
        'red': .115 * stat('rp|red pollen') + .018 * stat('red gather amount') + .35 * ('red boost' in text),
        'blue': .09 * stat('bfc') + .35 * ('blue boost' in text),
        'white': .085 * stat('wfc') + .018 * stat('white gather amount') + .12 * stat('white pollen') + .35 * ('white boost' in text),
        'cap': .115 * stat('cap|capacity'),
        'convert': at_hive + .009 * stat('convert amount')
                   + .18 * ('1.01x convert rate' in text) + .05 * stat('convert rate'),
        'crit': .065 * stat('ctp|critical power') + .32 * ('focus' in text),
        'supercrit': .125 * stat('scp') + .48 * stat('scc'),
        'combat': .46 * stat('bee attack') + .18 * stat('red bee attack') * (p in ('red', 'rbc', 'rbc-red', 'attack'))
                  + .19 * ('1.01x bee attack' in text) + .06 * stat('attack'),
        'token': .08 * stat('atl') + .15 * stat('bms|bee movespeed'),
        'marks': .032 * stat('md') + .15 * ('1.01 hft' in text or '1.01x hft' in text),
        'bubble': .035 * stat('bp') + .018 * stat('gbc') + .045 * stat('gbp'),
        'goo': .14 * stat('hpg'),
        'bomb': .04 * stat('blue bomb pollen') + .16 * text.count('bomb'),
    }
    if p == 'blue':
        values['blue'] += .055 * stat('ptp') + .035 * stat('ptc')
        # Blue macro does not spend 100+ signs on Red/White Super-Crit gear
        values['supercrit'] = 0.0
    if p == 'red':
        # Amulets already bring Precise Bees to the 90 attack a flower can use, and Rose Headband is only for
        # boosts in Rose (red-v5 102-112, 764).
        values['combat'] = 0.0
        values['convert'] -= .009 * stat('convert amount')
        m = re.search(r'(1\.\d+)\s*pepper patch pollen', text)
        if m:
            # 1.06 is worth as much as the best Super-Crit Power roll, 11 on Pink Shades (red-v5 1033).
            values['red'] += 26 * (float(m[1]) - 1)
    return sum(t[k] * v for k, v in values.items())
