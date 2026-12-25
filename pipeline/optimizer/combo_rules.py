"""Data-driven combo effect parser & override loader.

Automatically scores any new combos added to data/combos.json from their effect text,
then applies human-readable balance overrides from combo_overrides.json.
"""
import json
import re
from collections import Counter
from pathlib import Path

COMBOS_PATH = Path(__file__).resolve().parents[1] / 'data' / 'combos.json'
OVERRIDES_PATH = Path(__file__).resolve().parent / 'combo_overrides.json'


def parse_effect_traits(effect_text):
    """Parse a combo's effect string into a normalized dict of trait weights.

    Handles new combos automatically when Onett adds or rebalances combos in the game.
    Nectar, planter, seasonal snowflake, and loot-luck lines intentionally score 0.
    """
    traits = Counter()
    text = (effect_text or '').strip()
    if not text:
        return traits

    for raw_line in text.splitlines():
        line = raw_line.strip().lstrip('•-* ').strip()
        l = line.lower()
        if not l or any(skip in l for skip in ('nectar', 'snowflake', 'loot luck', 'planter')):
            continue

        # Multiplicative Pollen at start of line (e.g. x1.05 Pollen, x1.05 White Pollen, x0.75 Pollen, x1.2 Bomb/Tool Pollen)
        m = re.match(r'^x(\d+(?:\.\d+)?)\s+(red |blue |white )?(?:(event|mythic|bomb|tool)\s+(?:bee\s+)?)?pollen\b(?!\s+mark)', l)
        if m:
            delta = float(m[1]) - 1.0
            col = (m[2] or '').strip()
            kind = (m[3] or '').strip()
            if kind == 'bomb':
                traits['bomb'] += delta * 6.0
            elif kind in ('event', 'tool'):
                traits['pollen'] += delta * 4.0
            elif col:
                traits[col] += delta * 14.0
            else:
                traits['pollen'] += delta * 14.0
        m = re.search(r'grants?\s+x(1\.\d+)\s+pollen\s+per\s+stack', l)
        if m:
            traits['pollen'] += (float(m[1]) - 1.0) * 35.0

        # General / Color Pollen % (including negative penalties like -30% Blue Pollen)
        for sign, val, col in re.findall(r'([+-])(\d+(?:\.\d+)?)%\s+(red |blue |white )?pollen\b', l):
            v = float(val) * (1.0 if sign == '+' else -1.0)
            c = col.strip()
            if 'per stack' in l:
                v *= 2.5
            if c:
                traits[c] += v * 0.11
            else:
                traits['pollen'] += v * 0.11

        # Bee-type Pollen % (Mythic, Event, Rare, Epic, Legendary, Basic, Bee Gather, Collector Speed, Lob, Mark, Triangulate)
        m = re.search(r'\+(\d+(?:\.\d+)?)%\s+(mythic|event) bee pollen', l)
        if m:
            traits['pollen'] += float(m[1]) * (0.15 if m[2] == 'mythic' else 0.04)
        m = re.search(r'\+(\d+(?:\.\d+)?)%\s+(rare|epic|legendary|basic) bee pollen', l)
        if m:
            scale = {'basic': 0.001, 'rare': 0.004, 'epic': 0.006, 'legendary': 0.010}[m[2]]
            traits['pollen'] += float(m[1]) * scale
        if 'bee gather pollen' in l or 'collector speed' in l:
            m = re.search(r'\+(\d+(?:\.\d+)?)%', l)
            if m:
                traits['pollen'] += float(m[1]) * (0.08 if 'collector' in l else 0.026)
        m = re.search(r'\+(\d+(?:\.\d+)?)%\s+(?:lob|lob ability) pollen', l)
        if m:
            traits['bomb'] += float(m[1]) * 0.018
        m = re.search(r'\+(\d+(?:\.\d+)?)%\s+(?:mark ability|triangulate) pollen', l)
        if m:
            traits['marks'] += float(m[1]) * 0.035

        # Honey From Tokens / Honey Per Goo
        m = re.search(r'\+(\d+(?:\.\d+)?)%\s+honey from tokens', l)
        if m:
            traits['token'] += float(m[1]) * 0.035
        m = re.search(r'\+(\d+(?:\.\d+)?)%\s+honey per goo', l)
        if m:
            traits['goo'] += float(m[1]) * 0.24

        # Capacity (additive % or multiplicative x1.1 / x1.25)
        m = re.search(r'\bx(\d+(?:\.\d+)?)\s+(red |blue |white )?(?:field )?capacity', l)
        if m:
            bonus = (float(m[1]) - 1.0) * 14.0
            c = (m[2] or '').strip()
            traits[c if c else 'cap'] += bonus
        m = re.search(r'\+(\d+(?:\.\d+)?)%\s+(red |blue |white )?(?:field )?capacity', l)
        if m:
            c = (m[2] or '').strip()
            traits[c if c else 'cap'] += float(m[1]) * 0.06

        # Convert Rate / Balloon Convert Rate (multiplicative or additive %)
        m = re.search(r'\bx(\d+(?:\.\d+)?)\s+hive balloon convert', l)
        if m:
            traits['balloon'] += (float(m[1]) - 1.0) * 13.5
        elif 'hive balloon convert' in l:
            m = re.search(r'\+(\d+(?:\.\d+)?)%\s+hive balloon convert', l)
            if m:
                traits['balloon'] += float(m[1]) * 0.135
        else:
            m = re.search(r'\bx(\d+(?:\.\d+)?)\s+convert rate', l)
            if m:
                traits['convert'] += (float(m[1]) - 1.0) * 14.5
            m = re.search(r'\+(\d+(?:\.\d+)?)%\s+convert rate', l)
            if m:
                traits['convert'] += float(m[1]) * 0.055

        # Unique Instant Conversion (general, color, bomb, gather, triangulate, duped)
        m = re.search(r'\+(\d+(?:\.\d+)?)%\s+(?:unique )?instant\s+(red |blue |white |buzz bomb |bomb |bee gather |triangulate |duped ability |pulse |lob )?conversion', l)
        if m:
            val = float(m[1])
            kind = (m[2] or '').strip()
            if kind == 'red':
                traits['red'] += val * 0.055
            elif kind == 'blue':
                traits['blue'] += val * 0.02
            elif kind in ('bomb', 'buzz bomb', 'bee gather', 'lob', 'pulse'):
                traits['instant'] += val * 0.006
            elif kind in ('triangulate', 'duped ability'):
                traits['instant'] += val * 0.015
            else:
                traits['instant'] += val * 0.055

        # Max Boost / Focus / Rage / Haste / Field Boost / Bomb Combo / Mark stacks
        m = re.search(r'\+(\d+)\s+max\s+(color boost|red boost|blue boost|focus|rage|bomb combo|haste|field boost|pollen mark|honey mark)', l)
        if m:
            cnt = int(m[1])
            kind = m[2]
            if kind == 'color boost':
                traits['token'] += 0.90 * cnt
            elif kind == 'red boost':
                traits['red'] += 1.15 * cnt
            elif kind == 'blue boost':
                traits['blue'] += 1.15 * cnt
            elif kind == 'focus':
                traits['crit'] += 0.85 * cnt
                traits['supercrit'] += 0.30 * cnt
            elif kind == 'rage':
                traits['combat'] += 0.80 * cnt
            elif kind == 'bomb combo':
                traits['bomb'] += 0.45 * cnt
            elif kind == 'haste':
                traits['token'] += 0.45 * cnt
            elif kind == 'field boost':
                traits['field'] += 2.5 * cnt  # x1.18 pollen, like the x1.05 lines above
            elif kind in ('pollen mark', 'honey mark'):
                traits['marks'] += 0.55 * cnt

        # Positive vs negative duration / lifespan modifiers
        if 'duration' in l or 'lifespan' in l:
            is_penalty = bool(re.search(r'\bx0\.\d+|\-\d+%', l))
            sign = -1.0 if is_penalty else 1.0
            if 'focus duration' in l or 'melody duration' in l:
                m = re.search(r'\+(\d+)%', l)
                traits['crit'] += -1.2 if is_penalty else 0.05 * float(m[1] if m else 10)
            elif 'baby love duration' in l:
                traits['pollen'] += sign * (0.9 if is_penalty else 0.55)
            elif 'color boost duration' in l:
                traits['token'] += sign * 1.1
            elif 'haste duration' in l:
                traits['token'] += sign * 0.9
            elif 'mark duration' in l:
                traits['marks'] += sign * 0.45
            elif 'ability token lifespan' in l:
                traits['token'] += sign * 2.0
                traits['pollen'] += sign * 0.8
            elif 'duped ability token duration' in l:
                traits['token'] += sign * 0.6

        if "no longer collect" in l:
            traits['token'] -= 2.5

        # Critical / Super-Crit
        m = re.search(r'\+(\d+(?:\.\d+)?)%\s+critical power', l)
        if m:
            traits['crit'] += float(m[1]) * 0.065
        m = re.search(r'\+(\d+(?:\.\d+)?)%\s+super[- ]crit power', l)
        if m:
            traits['supercrit'] += float(m[1]) * 0.045
        if 'super crit chance' in l or 'super-crit chance' in l:
            traits['supercrit'] += 1.65

        # Combat / Attack (flat or percentage)
        m = re.search(r'\+(\d+(?:\.\d+)?)\s+(?:(\w+)\s+)?bee attack\b', l)
        if m:
            v = float(m[1])
            traits['combat'] += v * (0.45 if m[2] else 2.0)
        m = re.search(r'\+(\d+(?:\.\d+)?)%\s+(?:(\w+)\s+)?bee attack\b(?!\s+speed)', l)
        if m:
            v = float(m[1])
            traits['combat'] += v * (0.08 if m[2] else 0.16)
        if 'attack speed' in l:
            traits['combat'] += 1.0
        if 'impaled' in l:
            traits['combat'] += 2.5
        if 'lob rage' in l or 'lobs rage' in l:
            traits['combat'] += 0.75

        # Inspire lobs, Shooting Stars, Flames, Bubbles, Goo, Marks, Bombs
        if re.search(r'\blobs?\s+(?:\d+\s+)?inspires?\b', l):
            traits['pollen'] += 0.85 if 'blooms' not in l else 0.0
        if 'shooting star' in l and 'blooms' not in l:
            traits['pollen'] += 0.75
        if 'flame' in l or 'inferno' in l:
            traits['flame'] += 0.70
        if 'bubble' in l:
            traits['bubble'] += 0.50
        if ('goo' in l or 'glob' in l) and 'honey per goo' not in l:
            traits['goo'] += 1.2
        if 'mark' in l and 'honey gift' in l:
            traits['marks'] += 0.55
        elif 'mark' in l and 'bomb' in l:
            traits['marks'] += 0.30
        if 'bomb' in l and 'instant' not in l and 'x1.' not in l:
            traits['bomb'] += 0.35
        if 'red boost' in l and 'lob' in l:
            traits['red'] += 0.25
        if 'blue boost' in l and 'lob' in l:
            traits['blue'] += 0.25
        if 'white boost' in l and 'lob' in l:
            traits['white'] += 0.40
        if 'lob focus' in l or 'lobs focus' in l:
            traits['token'] += 0.30
        if 'pulse' in l:
            traits['pollen'] += 0.18
        if 'pollinate' in l:
            traits['pollen'] += 0.50
        if 'duped ability pollen' in l:
            traits['token'] += 1.2
            traits['pollen'] += 0.8

    return traits


def load_combo_trait_table():
    """Build {combo_id: ({trait: weight}, allowed_profiles_or_None)} from combos.json + combo_overrides.json."""
    fan = json.loads(COMBOS_PATH.read_text(encoding='utf8'))
    overrides = json.loads(OVERRIDES_PATH.read_text(encoding='utf8')) if OVERRIDES_PATH.is_file() else {}
    table = {}
    for c in fan['combos']:
        cid = c['id']
        ov = overrides.get(cid)
        if isinstance(ov, dict):
            if ov.get('disabled'):
                table[cid] = ({}, None)
            elif 'traits' in ov:
                table[cid] = (dict(ov['traits']), ov.get('profiles'))
            else:
                parsed = parse_effect_traits(c['effect'])
                mult = float(ov.get('multiplier', 1.0))
                table[cid] = ({k: v * mult for k, v in parsed.items()}, ov.get('profiles'))
        else:
            table[cid] = (dict(parse_effect_traits(c['effect'])), None)
    return table


_COMBO_TABLE = None


def combo_weights(t, profile=None):
    """Compute per-combo utility weights for trait vector `t` and optional hive profile."""
    global _COMBO_TABLE
    if _COMBO_TABLE is None:
        _COMBO_TABLE = load_combo_trait_table()
    result = Counter()
    for cid, (trait_map, allowed_profiles) in _COMBO_TABLE.items():
        if allowed_profiles and profile and profile not in allowed_profiles:
            result[cid] = 0.0
            continue
        result[cid] = sum(v * t[k] for k, v in trait_map.items())
    return result
