"""BSS-grounded account, amulet, badge, equipment, support alt, and Flower Power modeling."""
import json
import math
from collections import Counter
from pathlib import Path

_BADGE_FILE = Path(__file__).resolve().parents[1].parent / 'public' / 'data' / 'badges.json'
_BADGE_CFG = json.loads(_BADGE_FILE.read_text(encoding='utf8')) if _BADGE_FILE.is_file() else {'tiers': [], 'badges': []}
BADGE_TIERS = list(_BADGE_CFG.get('tiers', ['None', 'Cadet', 'Hotshot', 'Ace', 'Master', 'Grandmaster']))
BADGE_DEFS = {b['id']: b for b in _BADGE_CFG.get('badges', [])}

STATS = set(
    'pollen redPollen bluePollen whitePollen beeAbilityRate capacity flatCapacity convertRate '
    'criticalChance criticalPower instantConversion honeyPerPollen beeAttack '
    'goo gooConversion superCritPower beeGatherPollen flamePollen bubblePollen '
    'markPollen honeyFromTokens beeAttackPct redBeeAttack blueBeeAttack '
    'instantRedConversion instantBlueConversion instantWhiteConversion '
    'convertRateMult abilityLifespan fieldPollen playerMovespeed'.split()
)
ALT_KEYS = ('fuzzy', 'tadpole', 'gumdrop', 'guiding', 'hybrid', 'attack', 'aura', 'other')
# How support alts change a blue hive (blue 353, 663-717). The website reads these from scores.json.
ALT_RULES = dict(
    fuzzyWeights=dict(fuzzy=1, hybrid=.85, tadpole=.45),  # how much each alt counts as a Fuzzy alt
    fuzzyOverlap=.92,                                     # share of field pollination the alts can take over
    dropFuzzyAt=.68,                                      # drop the main hive's Fuzzy past this overlap
    trimPerTadpole=1.5, maxTrim=3, minTadpoles=6, maxDiamonds=14, dropTabbyAt=2,
)
INSPIRE_POINTS = 12  # utility of one Inspire stack at normal pollen
DEFAULTS = dict(perMinute=0, burst=1, collection=.8, policy='auto')


def number(value, low, high, key, integer=False):
    if type(value) not in ((int,) if integer else (int, float)) or not low <= value <= high:
        raise ValueError('Check range and type of ' + key)
    return value


def label(value):
    if not isinstance(value, str) or not value.strip() or len(value) > 80:
        raise ValueError('Expected a short nonempty amulet name, tier or passive')
    return ' '.join(value.split())


def settings(amulets, alts, blooms):
    if not isinstance(amulets, list):
        raise ValueError('Expected an array of equipped amulets')
    equipped = []
    seen = set()
    for item in amulets:
        if not isinstance(item, dict) or set(item) != {'type', 'tier', 'stats', 'passives'}:
            raise ValueError('Supply type, tier, stats and passives for each amulet')
        name = label(item['type'])
        key = name.casefold()
        if key in seen:
            raise ValueError('Equip only one amulet per type')
        seen.add(key)
        stats, passives = item['stats'], item['passives']
        if not isinstance(stats, dict) or stats.keys() - STATS or not isinstance(passives, list):
            raise ValueError('Check amulet stats and passive list')
        equipped.append(dict(
            type=name,
            tier=label(item['tier']),
            stats={k: number(v, 0, 1000000 if k == 'flatCapacity' else 100000, k) for k, v in stats.items()},
            passives=[label(p) for p in passives],
        ))
    if not isinstance(alts, dict) or alts.keys() - set(ALT_KEYS):
        raise ValueError('Unknown alt type')
    helpers = {k: number(alts.get(k, 0), 0, 10000, k, True) for k in ALT_KEYS}
    if not isinstance(blooms, dict) or blooms.keys() - DEFAULTS.keys():
        raise ValueError('Unknown Bloom setting')
    b = {**DEFAULTS, **blooms}
    number(b['perMinute'], 0, 100000, 'perMinute')
    number(b['burst'], 1, 100000, 'burst', True)
    number(b['collection'], 0, 1, 'collection')
    if b['policy'] not in ('auto', 'require', 'exclude'):
        raise ValueError('Choose auto, require or exclude for Flower Power')
    return equipped, helpers, b


def normalize_badges(raw_badges):
    if not raw_badges:
        return {}
    if not isinstance(raw_badges, dict):
        raise ValueError('Badges must be an object mapping badge id to tier')
    out = {}
    for bid, tier in raw_badges.items():
        if bid not in BADGE_DEFS:
            continue
        if isinstance(tier, int) and 0 <= tier <= 5:
            out[bid] = BADGE_TIERS[tier]
        elif isinstance(tier, str) and tier in BADGE_TIERS:
            out[bid] = tier
    return out


def condition(t, equipped, helpers, profile='red', mode='boost', level=20, drives=None, badges=None):
    """Condition hive utility weights from equipped amulets, badges, passives, and support alts.

    Reflects guide-documented trade-offs:
    - Red: 85-90 Precise Bee attack cap (red-v5 103-112, 138-142), SSA IC vs BAR (90-93),
      Shell Goo Conversion + Gumdroppers (751), 2+ Fuzzy/Hybrid alts for pollination (71-72).
    - Blue: Tad Sync (blue 353, 663-717, 1841-1865) drops main Fuzzy, trims Tadpoles to 6-7,
      allows dropping Tabby at 2+ tad alts, and scales Diamond Bee Shimmering Honey; Guiding
      alts with Windy add cloud synergy; Pop+Shower / Pop+Guiding double passive balance.
    - White: Gummy Shower vs Gummy Saw (white-v3 67, 306) boosts Carpenters & Honey Marks;
      relies on Goo Conversion + 4 Gumdroppers rather than raw Instant Conversion (57, 296).
    """
    stats = Counter()
    stars = set()
    for item in equipped:
        stats.update(item['stats'])
        stars.update(p.casefold() for p in item['passives'])
    # Fold additive badge stats when user explicitly sets non-default badge tiers
    if badges:
        for bid, tier in normalize_badges(badges).items():
            bdef = BADGE_DEFS[bid]
            val = bdef['values'][BADGE_TIERS.index(tier)]
            if bdef['mode'] == 'pct' and bdef['stat'] in STATS:
                stats[bdef['stat']] += val * 0.35

    def gain(key, knee=100):
        return stats[key] / (knee + stats[key])

    def helper(key):
        return helpers[key] / (1 + helpers[key])

    # Effective helper pools across guide-defined alt archetypes
    fuzzy_eff = sum(w * helpers.get(k, 0) for k, w in ALT_RULES['fuzzyWeights'].items())
    guiding_eff = helpers.get('guiding', 0) + 0.85 * helpers.get('hybrid', 0)
    gumdrop_eff = helpers.get('gumdrop', 0) + 0.5 * helpers.get('hybrid', 0) + 0.35 * helpers.get('fuzzy', 0)
    tad_eff = helpers.get('tadpole', 0)
    aura_eff = helpers.get('aura', 0) + 0.25 * helpers.get('tadpole', 0)
    attack_alt_eff = helpers.get('attack', 0)

    fuzzy_sat = fuzzy_eff / (1 + fuzzy_eff)
    guiding_sat = guiding_eff / (1 + guiding_eff)
    gumdrop_sat = gumdrop_eff / (1.5 + gumdrop_eff)
    tad_sat = tad_eff / (1 + tad_eff)

    # Color pollens & specialized amulet rolls
    for color in ('red', 'blue', 'white'):
        t[color] *= 1 + 1.4 * gain(color + 'Pollen', 60)
    t['pollen'] *= (
        1
        + 0.7 * gain('pollen', 50)
        + 0.85 * gain('honeyPerPollen', 12)
        + 0.45 * gain('beeGatherPollen', 60)
        + 0.35 * gain('fieldPollen', 80)
        + 0.30 * fuzzy_sat
        + 0.25 * guiding_sat
        + 0.15 * (attack_alt_eff / (1 + attack_alt_eff))
    )
    t['token'] *= 1 + 0.9 * gain('beeAbilityRate', 12) + 0.35 * gain('abilityLifespan', 15)
    t['crit'] *= (1 + 0.8 * gain('criticalPower', 50)) / (1 + 0.5 * gain('criticalChance', 10))
    if t['supercrit'] > 0:
        t['supercrit'] *= 1 + 0.9 * gain('superCritPower', 25) + 0.35 * gain('criticalChance', 10)

    # Red Precise 90-attack flower depletion threshold (red-v5 lines 103-112)
    red_drives = (drives or {}).get('red', 0) if isinstance(drives, dict) else 0
    flat_atk = stats['beeAttack'] + (stats['redBeeAttack'] if profile in ('red', 'rbc-red') else 0)
    pct_atk = stats['beeAttackPct'] / 100.0
    # Base Precise Bee attack at level 20 (~8 base * level scale * boosts + stinger 1.5x + rage + buffs)
    est_precise_atk = (8 + flat_atk + 0.03 * red_drives * 0.2) * (1 + (level - 1) * 0.1) * (1 + pct_atk) * 1.9
    if profile == 'red':
        if est_precise_atk >= 88:
            # Near/above 90-pollen flower cap: excess attack is less valuable than pollen/conversion
            t['combat'] *= 0.55
            t['need_attack'] = 0.0
        elif est_precise_atk < 76:
            t['combat'] *= 1.35
            t['need_attack'] = 1.0
        else:
            t['need_attack'] = 0.4
    else:
        t['combat'] *= (1 + 0.55 * ('star saw' in stars)) / (1 + 0.6 * gain('beeAttack', 5) + 0.4 * gain('beeAttackPct', 15))
        t['need_attack'] = 0.0

    # Conversion & capacity pressure (including color IC, Goo Conversion, SSA Convert Rate mult)
    ic_total = (
        stats['instantConversion']
        + (stats['instantRedConversion'] if profile in ('red', 'rbc-red') else 0)
        + (stats['instantBlueConversion'] if profile in ('blue', 'rbc') else 0)
        + (stats['instantWhiteConversion'] if profile == 'white' else 0)
    )
    goo_conv_relief = stats['gooConversion'] * (0.4 + 0.9 * gumdrop_sat)
    conv_total = stats['convertRate'] + 3.0 * stats['convertRateMult']

    t['cap'] /= 1 + 0.6 * gain('capacity', 80) + 0.45 * gain('instantConversion', 20)
    t['convert'] *= (1 + 0.35 * gain('convertRateMult', 25)) / (1 + 0.45 * gain('convertRate', 100) + 0.35 * (ic_total / (25 + ic_total)))
    if profile == 'red':
        # If SSA dropped IC for BAR (low IC + low goo conversion), emphasize conversion/saw support
        if ic_total < 8 and stats['beeAbilityRate'] >= 4:
            t['instant'] *= 1.35
            t['convert'] *= 1.15
        else:
            t['instant'] /= 1 + 0.5 * (ic_total / (20 + ic_total)) + 0.4 * (goo_conv_relief / (15 + goo_conv_relief))
    elif profile == 'white':
        # White converts via Goo Conversion + Gummyballer / Saw / Marks, not raw IC
        t['instant'] *= 0.25
        if 'star shower' in stars and 'star saw' not in stars:
            # Gummy Shower meta (white-v3 67, 306): needs extra Carpenters & Honey Marks
            t['marks'] *= 1.35
            t['carpenter_boost'] = 1.35
        else:
            t['carpenter_boost'] = 1.0
    else:
        t['instant'] /= 1 + 0.5 * (ic_total / (25 + ic_total))

    # Star passives & specialized pollen traits
    t['flame'] *= 1 + 0.55 * ('scorching star' in stars) + 0.5 * gain('flamePollen', 30)
    triggers = stars & {'guiding star', 'star shower', 'pop star', 'scorching star'}
    t['boost_trigger'] = 0.5 * t['token'] * len(triggers) / (1 + len(triggers))
    t['marks'] *= 1 + 0.35 * ('star shower' in stars) + 0.55 * gain('markPollen', 25) + 0.25 * gain('honeyFromTokens', 80)

    # Pollination & alt overlaps (per red-v5, white-v3, blue guides)
    t['pollination_overlap'] = ALT_RULES['fuzzyOverlap'] * fuzzy_sat
    t['bubble'] *= (1 + 0.55 * ('pop star' in stars) + 0.45 * gain('bubblePollen', 30)) / (1 + 1.1 * tad_sat)
    t['balloon'] *= 1 + 0.25 * tad_sat + 0.2 * (aura_eff / (1 + aura_eff))
    t['goo'] *= 1 + 0.55 * gumdrop_sat + 0.55 * ('gummy star' in stars) + 0.4 * gain('goo', 15) + 0.5 * gain('gooConversion', 10)
    t['goo_overlap'] = 0.80 * gumdrop_sat

    # Guide-specific composition shifts driven by alts (stored in traits dict for model.py)
    if profile == 'blue':
        # Tad Sync (blue 353, 663-717): 1+ tad alt trims Tadpoles & boosts Diamonds; 2+ allows dropping Tabby
        t['diamond_scale'] = 1.0 + 0.28 * min(tad_eff, 3) + 0.15 * ('pop star' in stars and ('star shower' in stars or 'guiding star' in stars))
        t['tadpole_trim'] = min(ALT_RULES['maxTrim'], tad_eff * ALT_RULES['trimPerTadpole'])
        t['drop_tabby'] = 1.0 if tad_eff >= ALT_RULES['dropTabbyAt'] else 0.0
        t['windy_synergy'] = 1.0 if (guiding_eff >= 1 or tad_eff == 1) else 0.0
    else:
        t['diamond_scale'] = 1.0
        t['tadpole_trim'] = 0.0
        t['drop_tabby'] = 0.0
        t['windy_synergy'] = 0.0

    # Conversion headroom for Bloom / Inspire spikes (includes Goo Conversion & Star Saw)
    headroom = (
        1.0
        + gain('capacity', 80)
        + 0.7 * (conv_total / (100 + conv_total))
        + 1.6 * (ic_total / (25 + ic_total))
        + 1.2 * (goo_conv_relief / (12 + goo_conv_relief))
        + 0.65 * ('star saw' in stars)
    )
    return headroom


def inspire(b, t, headroom):
    """Expected utility of Flower Power (HC356: Blooms lob Inspire).

    Local Buffs & Debuffs wiki: +100% pollen per stack up to x51 (50 stacks), 5s duration.
    Integrates capped binomial stacks in a rolling 5s window and discounts overflow by headroom.
    """
    groups = b['perMinute'] / 12 / b['burst']
    low = math.floor(groups)
    fraction = groups - low
    p = b['collection']
    stacks = utility = 0.0
    for n, weight in ((low, 1 - fraction), (low + 1, fraction)):
        trials = n * b['burst']
        if not weight or not trials or not p:
            continue
        tail = 1.0
        for k in range(min(trials + 1, 50)):
            if p == 1:
                prob = float(k == trials)
            else:
                prob = math.exp(
                    math.log(math.comb(trials, k))
                    + k * math.log(p)
                    + (trials - k) * math.log1p(-p)
                )
            tail = max(0.0, tail - prob)
            stacks += weight * prob * k
            utility += weight * prob * k / (1 + k / (4 * headroom))
        stacks += weight * tail * 50
        utility += weight * tail * 50 / (1 + 50 / (4 * headroom))
    return dict(
        meanPollenMultiplier=round(1 + stacks, 6),
        points=round(INSPIRE_POINTS * t['pollen'] * utility, 6),
    )
