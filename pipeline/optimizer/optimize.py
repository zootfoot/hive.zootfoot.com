"""Budgeted hive candidate search & incremental current-hive upgrade optimizer."""
from optimizer import support, scenario
_UNSET = object()
import sqlite3, argparse, json, random, math, re
from pathlib import Path
from collections import Counter, defaultdict
from decimal import Decimal
import numpy as np
from scipy.optimize import milp, LinearConstraint, Bounds, linear_sum_assignment
from scipy.sparse import coo_matrix
from optimizer.model import PROFILES, MODES, traits, marginal, evidence, effects, roll_points

ROOT = Path(__file__).resolve().parents[1] / 'data'
SITE = Path(__file__).resolve().parents[1].parent / 'public' / 'data'  # files the website reads


def load(name):
    return json.loads((ROOT / name).read_text(encoding='utf8'))


fan = load('combos.json')
market = load('prices.json')
db = sqlite3.connect(str(ROOT / 'hive.sqlite'))
db.row_factory = sqlite3.Row
bees = {x['bee']: dict(x) for x in db.execute('select * from bees')}
combos = {x['id']: x for x in fan['combos']}
equipment = fan['beequips']
rules = support.wiki_rules(db, equipment)


def market_key(name):
    return ('Toy Horn' if name == 'Horn Ornament' else name).lower().replace(' ', '')


shapes = defaultdict(list)


def cell(c, r):
    return (r - 1) * 5 + c - 1


for x in db.execute('select * from placements order by anchor_c,anchor_r'):
    shapes[x['combo_id']].append((x['mask'], [cell(*pair) for pair in json.loads(x['cells_json'])]))


def cost(x):
    v = Decimal(str(x)) * 100
    if v < 0 or not v.is_finite() or int(v) != v:
        raise ValueError('Use a nonnegative budget with at most two decimal places')
    return int(v)


def rolls(t, p, q, level, gifted, mutate):
    names = {market_key(k): k for k in equipment}
    for key, item in market['items'].items():
        name = names.get(key.lower().replace(' ', ''))
        if not name or 'outdated' in str(item.get('note')).lower():
            continue
        eq = equipment[name]
        if level < eq['lvl'] or (eq['gifted'] and not gifted) or (not mutate and (eq.get('mut') or eq.get('mutGroup'))):
            continue
        options = []
        for group, tiers in item['stat_groups'].items():
            if 'Full Waxed' not in group and group != '{HB} Pepper Patch Pollen':
                continue
            for label, row in tiers.items():
                low, high = row['value_min'], row['value_max']
                if not all(re.fullmatch(r'\d+(?:\.\d{1,2})?', str(v)) for v in (low, high)):
                    continue
                if not 0 < cost(low) <= cost(high):
                    continue
                points = roll_points(label, t, p, q)
                grants = support.grants(name, label, rules)
                if p == 'red':
                    if name in ('Beesmas Top', 'Single Mitten'):
                        points *= .32
                    if name == 'Sweatband':
                        points *= .45
                    if name in ('Paper Angel', 'Toy Drum'):
                        points += .28
                if points > 0 or grants:
                    options.append(dict(
                        item=name, grants=grants, group=group, roll=label, low=low, high=high,
                        points=points, updated=item['last_updated'], note=item.get('note'),
                    ))
        best = defaultdict(lambda: -1)
        for row in sorted(options, key=lambda r: (cost(r['high']), -r['points'])):
            if row['points'] > best[tuple(row['grants'])] + 1e-8:
                best[tuple(row['grants'])] = row['points']
                yield row


class Program:
    def __init__(self):
        self.obj = []
        self.ub = []
        self.rows = []
        self.lo = []
        self.hi = []

    def var(self, points=0, limit=1):
        self.obj.append(points)
        self.ub.append(limit)
        return len(self.obj) - 1

    def bound(self, terms, hi, lo=-np.inf):
        self.rows.append(terms)
        self.lo.append(lo)
        self.hi.append(hi)

    def solve(self, seconds, gap=.002):
        ijv = [(r, i, v) for r, row in enumerate(self.rows) for i, v in row.items()]
        rr, cc, vv = zip(*ijv)
        a = coo_matrix((vv, (rr, cc)), shape=(len(self.rows), len(self.obj))).tocsc()
        result = milp(
            -np.array(self.obj, dtype=float), integrality=1, bounds=Bounds(0, self.ub),
            constraints=LinearConstraint(a, self.lo, self.hi),
            options=dict(time_limit=seconds, mip_rel_gap=gap),
        )
        if result.x is None:
            raise ValueError(result.message)
        x = np.rint(result.x).astype(int)
        if not (np.all(a @ x >= np.array(self.lo) - 1e-6) and np.all(a @ x <= np.array(self.hi) + 1e-6)):
            raise ValueError('Rounding violated constraints')
        return x, result.mip_gap


def eligible(name, b):
    eq = equipment[name]
    return (
        (not eq.get('rarities') or bees[b]['rarity'] in eq['rarities'])
        and (not eq.get('types') or b in eq['types'])
        and (not eq.get('color') or eq['color'] == bees[b]['color'])
    )


def grants_fit(g, bee):
    return eligible(g['item'], bee) and not any(support.native(bee, a, True) for a in g['grants'])


def match(layout, gifted):
    used = 0
    active = {}
    for cid, combo in combos.items():
        for mask, ids in shapes[cid]:
            if mask & used or mask.bit_length() > len(layout):
                continue
            if all(
                layout[i]['bee'] == s['bee']
                and ((layout[i].get('gifted', gifted)) or not s['gifted'])
                and (not combo['mutation'] or layout[i]['mutation'] == combo['mutation'])
                for i, s in zip(ids, combo['slots'])
            ):
                active[cid] = ids
                used |= mask
                break
    return active


def assign_gear(grid, gear):
    if not gear:
        return True
    size = len(grid)
    scores = np.full((len(gear), size), 1e6)
    for j, g in enumerate(gear):
        eq = equipment[g['item']]
        req = eq.get('mutGroup') or eq.get('mut')
        for i, b in enumerate(grid):
            if not grants_fit(g, b['bee']):
                continue
            if isinstance(req, str) and b['mutation'] not in (None, req):
                continue
            scores[j, i] = -bees[b['bee']]['attack'] * .001 if 'Attack' in g['roll'] else 0
            if g['item'] == 'Sweatband' and b['bee'] == 'Digital':
                scores[j, i] -= 1
            if g['item'] == 'Paper Angel' and b['bee'] in ('Photon', 'Shy'):
                scores[j, i] -= .5
    js, ids = linear_sum_assignment(scores)
    if scores[js, ids].max() > 100:
        return False
    for j, i in zip(js, ids):
        eq = equipment[gear[j]['item']]
        req = eq.get('mutGroup') or eq.get('mut')
        if req and not grid[i]['mutation']:
            grid[i]['mutation'] = 'Ability Rate' if req is True else req
        grid[i]['gear'] = int(j)
    return True


def arrange(counts, selected, gear, gifted, mutate, seed, bloom_policy='auto'):
    rng = random.Random(seed)
    size = sum(counts.values())
    choices = {k: [row for row in shapes[k] if row[0].bit_length() <= size] for k in selected}
    order = sorted(selected, key=lambda k: (len(choices[k]), -len(combos[k]['slots'])))
    adjacent = []
    for i in range(size):
        x, y = i % 5, i // 5
        adjacent.append(sum(
            1 << j for j in range(size) if j != i and abs(x - j % 5) <= 1 and
            abs(2 * y + x % 2 - 2 * (j // 5) - (j % 5) % 2) <= 2 - abs(x - j % 5)
        ))
    for attempt in range(300):
        free = counts.copy()
        grid = [None] * size
        used = 0
        for cid in order:
            valid = [row for row in choices[cid] if not row[0] & used]
            if not valid:
                break
            if attempt % 4 == 0:
                mask, ids = rng.choice(valid)
            else:
                mask, ids = min(
                    valid,
                    key=lambda item: sum(bin(adjacent[i] & ~(used | item[0])).count('1') for i in item[1]) + rng.random() * 4,
                )
            used |= mask
            for i, s in zip(ids, combos[cid]['slots']):
                grid[i] = dict(bee=s['bee'], mutation=combos[cid]['mutation'])
                free[s['bee']] -= 1
        else:
            spare = list(free.elements())
            rng.shuffle(spare)
            for i, b in enumerate(grid):
                if not b:
                    grid[i] = dict(bee=spare.pop(), mutation=None)
                grid[i].update(c=i % 5 + 1, r=i // 5 + 1, gifted=gifted)
            if not assign_gear(grid, gear):
                continue
            active = match(grid, gifted)
            if bloom_policy == 'exclude' and 'HC356' in active:
                continue
            if set(selected) <= active.keys():
                return grid, active
    return None, None


def normalize_current_hive(raw, size):
    """Validate and normalize a user-supplied current hive layout to a list of cell dicts."""
    if raw is None:
        return None
    if isinstance(raw, dict) and 'layout' in raw:
        raw = raw['layout']
    if not isinstance(raw, list) or not (1 <= len(raw) <= 50):
        raise ValueError('Current hive must be a list of 1 to 50 hive slots')
    grid = [None] * len(raw)
    for idx, slot in enumerate(raw):
        if not isinstance(slot, dict):
            raise ValueError('Each current hive slot must be an object')
        bee = slot.get('bee')
        if bee not in bees:
            raise ValueError('Unknown bee in current hive: ' + str(bee))
        c = slot.get('c', idx % 5 + 1)
        r = slot.get('r', idx // 5 + 1)
        pos = cell(int(c), int(r))
        if not (0 <= pos < len(raw)) or grid[pos] is not None:
            raise ValueError('Invalid or duplicate cell coordinates in current hive')
        grid[pos] = dict(
            c=int(c),
            r=int(r),
            bee=bee,
            gifted=bool(slot.get('gifted', True)),
            mutation=slot.get('mutation') or None,
        )
    if any(x is None for x in grid):
        raise ValueError('Current hive slots must be contiguous from (1,1)')
    return grid


def parse_upgrade(raw, size):
    """Normalize incremental upgrade budget parameters."""
    if raw is None:
        raw = {}
    if not isinstance(raw, dict):
        raise ValueError('Upgrade budget must be an object')
    allowed = {'max_slot_changes', 'max_new_gifted_mythics', 'max_moved_events', 'max_new_mutations'}
    if raw.keys() - allowed:
        raise ValueError('Unknown upgrade setting')

    def opt_int(k, default):
        v = raw.get(k, default)
        if v is None:
            return None
        if type(v) is not int or not (0 <= v <= size):
            raise ValueError(f'{k} must be an integer from 0 to {size}')
        return v

    return dict(
        max_slot_changes=opt_int('max_slot_changes', size),
        max_new_gifted_mythics=opt_int('max_new_gifted_mythics', size),
        max_moved_events=opt_int('max_moved_events', size),
        max_new_mutations=opt_int('max_new_mutations', None),
    )


def optimize(
    profile='red', mode='boost', slots=13, budget=100, size=None, level=None, pickup=None,
    combo_weight=1, seconds=3, seed=42, exclude=(), roster=None, drives=None, digital=True,
    stage='established', amulets=_UNSET, alts=_UNSET, blooms=_UNSET,
    badges=None, player_equipment=None, current_hive=None, upgrade=None,
):
    amulets, alts, blooms = scenario.settings(
        [] if amulets is _UNSET else amulets,
        {} if alts is _UNSET else alts,
        {} if blooms is _UNSET else blooms,
    )
    norm_badges = scenario.normalize_badges(badges) if badges else None
    norm_equipment = dict(player_equipment) if isinstance(player_equipment, dict) else None
    policy = blooms['policy'] if combo_weight else 'auto'
    digi = support.drive_stats(drives)
    if stage not in support.STAGES:
        raise ValueError('Unknown progression stage')
    stage_size, stage_level, legendary_limit = support.STAGES[stage]
    early = profile == 'early'

    cur_grid = normalize_current_hive(current_hive, size) if current_hive is not None else None
    if cur_grid is not None:
        size = len(cur_grid)
        upgrade_cfg = parse_upgrade(upgrade, size)
    else:
        upgrade_cfg = None

    if roster is not None:
        if isinstance(roster, str):
            blob = json.loads(Path(roster).read_text(encoding='utf8'))
            roster = blob.get('counts', blob)
        if set(roster) - bees.keys() or any(type(n) != int or n < 0 for n in roster.values()):
            raise ValueError('A roster needs known species and nonnegative integer counts')
        if size is None:
            size = sum(roster.values())
        if sum(roster.values()) != size:
            raise ValueError('Roster does not match hive size')
    if size is None:
        size = stage_size if early else 50
    if level is None:
        level = stage_level if early else 20
    q = MODES[mode] if pickup is None else pickup
    if not (1 <= size <= 50 and 0 <= slots <= 15 and 0 <= q <= 1 and 1 <= level and combo_weight >= 0):
        raise ValueError('Check hive size, gear slots, level, combo weight and pickup')
    if set(exclude) - bees.keys():
        raise ValueError('Unknown bee in exclusion list')
    if not digital or early:
        exclude = sorted(set(exclude) | {'Digital'})
    cap = cost(budget)
    gifted = mutate = not early
    t = traits(profile, mode, q)
    headroom = scenario.condition(t, amulets, alts, profile=profile, mode=mode, level=level, drives=digi['counts'], badges=norm_badges)
    flower = scenario.inspire(blooms, t, headroom)
    prior, refs = evidence(db, profile, mode)
    if profile == 'red':
        refs.append('red-v5 145-225, 424')
    if early:
        refs = ['early-game 97-112' if stage == 'starter' else 'early-game 113-132' if stage == 'developing' else 'early-game 133-151']
    weights = effects(t, profile=profile)
    weights['HC356'] = flower['points'] if policy != 'exclude' else 0

    m = Program()
    units = defaultdict(list)
    count = {}
    for b, row in bees.items():
        rarity = row['rarity']
        # In current_hive mode, keep any bee already present in the current hive eligible so unchanged slots remain valid
        in_current = cur_grid is not None and any(s['bee'] == b for s in cur_grid)
        if not in_current and (b in exclude or (early and rarity in ('Mythic', 'Event'))):
            continue
        n = 1 if rarity == 'Event' else size
        score = marginal(row, profile, mode, t, q, prior, gifted)
        count[b] = m.var(support.drive_points(digi, profile, t) if b == 'Digital' else 0, limit=n)
        for pts, limit in Counter(round(score(i), 6) for i in range(1, n + 1)).items():
            units[b].append(m.var(pts, limit))
        m.bound({count[b]: -1, **{i: 1 for i in units[b]}}, 0, 0)
    m.bound({i: 1 for i in count.values()}, size, size)
    if early and legendary_limit is not None and roster is None and cur_grid is None:
        m.bound({i: 1 for b, i in count.items() if bees[b]['rarity'] == 'Legendary'}, legendary_limit)
    if roster is not None:
        for b, n in roster.items():
            if n and b not in count:
                raise ValueError('Unavailable species in roster: ' + b)
            if n:
                m.bound({count[b]: 1}, n, n)

    def minimum(names, n):
        if roster is not None or cur_grid is not None:
            return
        ids = [count[b] for b in names.split() if b in count]
        m.bound({i: 1 for i in ids}, size, min(n, math.ceil(size * .15)))

    if profile == 'mixed':
        for col in ('Red', 'Blue', 'Colorless'):
            minimum(' '.join(b for b in count if bees[b]['color'] == col), 6)
    if profile in ('red', 'blue', 'white'):
        minimum({'red': 'Spicy Precise', 'blue': 'Buoyant Tadpole', 'white': 'Vector Carpenter'}[profile], 8)
    if size >= 30 and profile != 'attack':
        if not early:
            minimum('Baby Tadpole', 2)
    if profile in ('rbc', 'rbc-red'):
        minimum('Lion Precise Vicious Spicy', 5)

    cv = {}
    demand = defaultdict(dict)
    for cid, c in combos.items():
        req = Counter(s['bee'] for s in c['slots'])
        if not req.keys() <= count.keys() or not combo_weight:
            continue
        if weights[cid] <= 0 and not (cid == 'HC356' and policy == 'require'):
            continue
        if (not mutate and c['mutation']) or (not gifted and any(s['gifted'] for s in c['slots'])):
            continue
        if not any(mask.bit_length() <= size for mask, _ in shapes[cid]):
            continue
        cv[cid] = m.var(weights[cid] * combo_weight)
        for b, n in req.items():
            demand[b][cv[cid]] = n
    if policy == 'require':
        if 'HC356' not in cv or (roster is not None and (roster.get('Shy', 0) < 3 or roster.get('Fuzzy', 0) < 2)):
            raise ValueError('Flower Power requires space for 3 gifted Shy and 2 gifted Fuzzy bees')
        m.bound({cv['HC356']: 1}, 1, 1)
    for b, terms in demand.items():
        m.bound({count[b]: -1, **terms}, 0)
    for cid, b in [('HC427', 'Spicy'), ('HC349', 'Commander')]:
        if cid in cv:
            m.bound({cv[cid]: 1, **({count[b]: -1} if b in count else {})}, 0)

    gv = {}
    groups = defaultdict(list)
    hosts = defaultdict(list)
    if slots and cap:
        for g in rolls(t, profile, q, level, gifted, mutate):
            name = g['item']
            eq = equipment[name]
            if cost(g['high']) > cap:
                continue
            i = m.var(g['points'], eq['limit'])
            gv[i] = g
            groups[name].append(i)
    for name, ids in groups.items():
        eq = equipment[name]
        m.bound({i: 1 for i in ids}, eq['limit'])
        by_hosts = defaultdict(list)
        for i in ids:
            by_hosts[tuple(b for b in count if grants_fit(gv[i], b))].append(i)
        for allowed, variants in by_hosts.items():
            if len(allowed) == len(count):
                continue
            flow = {i: -1 for i in variants}
            for b in allowed:
                i = m.var(limit=eq['limit'])
                flow[i] = 1
                hosts[b].append(i)
            m.bound(flow, 0, 0)
    for b, ids in hosts.items():
        m.bound({count[b]: -1, **{i: 1 for i in ids}}, 0)
    m.bound({i: 1 for i in gv}, min(size, slots))
    m.bound({i: cost(g['high']) for i, g in gv.items()}, cap)
    goals = support.support_targets(profile, mode, size)
    rewards = support.coverage(m, count, gv, goals, gifted, profile, mode)

    # Branch 1: Exact Slot-Aware Incremental Upgrade Solver (when current_hive is provided)
    if cur_grid is not None:
        return _solve_incremental(
            m, cur_grid, upgrade_cfg, count, units, cv, gv, rewards, weights,
            profile, mode, q, slots, budget, size, level, gifted, mutate,
            stage, early, digi, amulets, alts, blooms, flower, policy,
            combo_weight, seed, exclude, refs, seconds,
        )

    # Branch 2: Global Best-of-the-Best Meta Search
    for retry in range(12):
        try:
            x, gap = m.solve(seconds)
        except ValueError as error:
            if policy != 'auto':
                raise ValueError('Cannot ' + policy + ' Flower Power with these settings. ' + str(error)) from error
            raise
        counts = Counter({b: int(x[i]) for b, i in count.items() if x[i]})
        selected = [k for k, i in cv.items() if x[i]]
        gear = [g for i, g in gv.items() for _ in range(x[i])]
        layout, active = arrange(counts, selected, gear, gifted, mutate, seed, policy)
        if layout:
            break
        if retry >= 2:
            occupied = {i: len(combos[k]['slots']) for k, i in cv.items()}
            m.bound(occupied, sum(occupied[cv[k]] for k in selected) - (3 if retry >= 4 else 2))
        else:
            m.bound({cv[k]: 1 for k in selected}, len(selected) - 1)
    if not layout:
        raise ValueError('Could not pack selected patterns under Flower Power policy ' + policy)

    coverage = support.report(counts, gear, rewards, gifted)
    upkeep = sum(v['points'] for v in coverage.values())
    base = sum(m.obj[count[b]] * n for b, n in counts.items()) + sum(m.obj[i] * int(x[i]) for ids in units.values() for i in ids)
    if not combo_weight:
        active = {}
    if not counts['Spicy']:
        weights['HC427'] = 0
    synergy = sum(weights[k] * combo_weight for k in active)
    items = sum(g['points'] for g in gear)
    res = dict(
        amulets=amulets, alts=alts, blooms=blooms, flowerPowerIfActive=flower,
        profile=profile, mode=mode, pickup=q, slots=slots, budget=float(budget), size=size, level=level,
        spend=sum(cost(g['high']) for g in gear) / 100, points=round(base + synergy + items + upkeep, 3),
        stage=stage if early else None, digital_available='Digital' in count, drives=digi, coverage=coverage,
        parts=dict(support=round(upkeep, 3), bees=round(base, 3), combos=round(synergy, 3), gear=round(items, 3)),
        counts=dict(counts.most_common()), layout=layout, gear=gear,
        active=[dict(
            id=k, name=combos[k]['name'], color=combos[k]['color'],
            effect=combos[k]['effect'], cells=ids, points=round(weights[k] * combo_weight, 3),
        ) for k, ids in active.items()],
        solver_gap=gap, packing_retries=retry, combo_weight=combo_weight, seed=seed, excluded=list(exclude),
        references=refs, prices_as_of=market['fetched'], fan_as_of=fan['fetched'],
    )
    if norm_badges:
        res['badges'] = norm_badges
    if norm_equipment:
        res['equipment'] = norm_equipment
    return res


def _solve_incremental(
    m, cur_grid, upgrade_cfg, count, units, cv, gv, rewards, weights,
    profile, mode, q, slots, budget, size, level, gifted, mutate,
    stage, early, digi, amulets, alts, blooms, flower, policy,
    combo_weight, seed, exclude, refs, seconds,
):
    """Exact slot-level MILP that optimizes bees + combo placements under upgrade budgets."""
    # z[i, b] = 1 iff slot i has bee b
    z = {}
    for i in range(size):
        row_terms = {}
        cur_b = cur_grid[i]['bee']
        for b in count:
            # Tiny tie-break preference for keeping existing bees in place when utility is equal
            tie = 1e-4 if b == cur_b else 0.0
            v = m.var(tie, 1)
            z[i, b] = v
            row_terms[v] = 1
        m.bound(row_terms, 1, 1)
    for b, cvar in count.items():
        m.bound({cvar: -1, **{z[i, b]: 1 for i in range(size)}}, 0, 0)

    # Upgrade budget constraints
    if upgrade_cfg['max_slot_changes'] is not None:
        keep_terms = {z[i, cur_grid[i]['bee']]: 1 for i in range(size) if cur_grid[i]['bee'] in count}
        m.bound(keep_terms, size, size - upgrade_cfg['max_slot_changes'])

    if upgrade_cfg['max_new_gifted_mythics'] is not None:
        new_mythics = {}
        for i in range(size):
            cur = cur_grid[i]
            for b in count:
                if bees[b]['rarity'] == 'Mythic' and (b != cur['bee'] or not cur['gifted']):
                    new_mythics[z[i, b]] = 1
        if new_mythics:
            m.bound(new_mythics, upgrade_cfg['max_new_gifted_mythics'])

    if upgrade_cfg['max_moved_events'] is not None:
        new_events = {}
        for i in range(size):
            cur = cur_grid[i]
            for b in count:
                if bees[b]['rarity'] == 'Event' and (b != cur['bee'] or not cur['gifted']):
                    new_events[z[i, b]] = 1
        if new_events:
            m.bound(new_events, upgrade_cfg['max_moved_events'])

    # Exact combo placement variables y[cid, p_idx]
    y = {}
    cell_combos = defaultdict(dict)
    cell_bee_combos = defaultdict(dict)
    cell_mut_combos = defaultdict(dict)
    for cid, cvar in cv.items():
        combo = combos[cid]
        c_slots = combo['slots']
        c_mut = combo['mutation']
        p_terms = {cvar: -1}
        for p_idx, (mask, ids) in enumerate(shapes[cid]):
            if mask.bit_length() > size:
                continue
            pv = m.var(0, 1)
            y[cid, p_idx] = (pv, ids)
            p_terms[pv] = 1
            for cell_idx, s in zip(ids, c_slots):
                cell_combos[cell_idx][pv] = 1
                cell_bee_combos[cell_idx, s['bee']][pv] = 1
                if c_mut and cur_grid[cell_idx]['mutation'] != c_mut:
                    cell_mut_combos[cell_idx][pv] = 1
        m.bound(p_terms, 0, 0)

    for i, terms in cell_combos.items():
        m.bound(terms, 1)
    for (i, b), terms in cell_bee_combos.items():
        m.bound({z[i, b]: -1, **terms}, 0)

    if upgrade_cfg['max_new_mutations'] is not None:
        mut_terms = Counter()
        for i, terms in cell_mut_combos.items():
            for pv in terms:
                mut_terms[pv] += 1
        if mut_terms:
            m.bound(dict(mut_terms), upgrade_cfg['max_new_mutations'])

    # Exclude HC356 placements explicitly if policy == 'exclude'
    if policy == 'exclude' and 'HC356' in shapes:
        hc_slots = combos['HC356']['slots']
        for mask, ids in shapes['HC356']:
            if mask.bit_length() > size:
                continue
            if all(s['bee'] in count for s in hc_slots):
                # Prevent all 5 cells from simultaneously forming HC356
                m.bound({z[i, s['bee']]: 1 for i, s in zip(ids, hc_slots)}, len(ids) - 1)

    solve_time = max(seconds, 5.0)
    layout = None
    active = None
    for retry in range(4):
        try:
            x, gap = m.solve(solve_time, gap=.008)
        except ValueError as error:
            raise ValueError('No feasible upgrade found within your slot/mythic/event budget. Try increasing the budget or relaxing Flower Power policy.') from error

        # Reconstruct exact grid
        grid = []
        for i in range(size):
            bee = next(b for b in count if x[z[i, b]])
            cur = cur_grid[i]
            same = (bee == cur['bee'])
            grid.append(dict(
                c=i % 5 + 1,
                r=i // 5 + 1,
                bee=bee,
                gifted=gifted if (not same or not early) else cur['gifted'],
                mutation=cur['mutation'] if same else None,
            ))
        selected = []
        for (cid, p_idx), (pv, ids) in y.items():
            if x[pv]:
                selected.append(cid)
                mut = combos[cid]['mutation']
                if mut:
                    for cell_idx in ids:
                        grid[cell_idx]['mutation'] = mut
        gear = [g for i, g in gv.items() for _ in range(x[i])]
        if not assign_gear(grid, gear):
            # Fallback: retry without offending combo set
            if selected:
                m.bound({cv[k]: 1 for k in selected}, len(selected) - 1)
                continue
            raise ValueError('Could not assign gear to upgraded hive')
        active = match(grid, gifted)
        if policy == 'exclude' and 'HC356' in active:
            # Forbid exact HC356 cells
            hc_ids = active['HC356']
            m.bound({z[i, grid[i]['bee']]: 1 for i in hc_ids}, len(hc_ids) - 1)
            continue
        if set(selected) <= active.keys():
            layout = grid
            break
        # An incidental higher-priority combo stole a cell from a selected combo; forbid the stolen placement combination
        stolen = [cid for cid in selected if cid not in active]
        cut = {}
        for cid in active:
            if cid in cv:
                for p_idx, (_, ids) in [(p, v) for (c, p), v in y.items() if c == cid]:
                    if ids == active[cid]:
                        cut[y[cid, p_idx][0]] = 1
        if cut:
            m.bound(cut, len(cut) - 1)
        else:
            # Accept actual active match on final pass
            layout = grid
            break
    if layout is None:
        layout = grid
        active = match(layout, gifted)

    counts = Counter(b['bee'] for b in layout)
    coverage = support.report(counts, gear, rewards, gifted)
    upkeep = sum(v['points'] for v in coverage.values())
    base = sum(m.obj[count[b]] * n for b, n in counts.items()) + sum(m.obj[i] * int(x[i]) for ids in units.values() for i in ids)
    if not combo_weight:
        active = {}
    if not counts['Spicy']:
        weights['HC427'] = 0
    synergy = sum(weights[k] * combo_weight for k in active)
    items = sum(g['points'] for g in gear)

    # Build step-by-step diff / upgrade plan
    cell_to_combos = defaultdict(list)
    for cid, ids in active.items():
        for cell_idx in ids:
            cell_to_combos[cell_idx].append(combos[cid]['name'])

    changes = []
    used_mythics = 0
    used_events = 0
    used_mutations = 0
    for i in range(size):
        old = cur_grid[i]
        new = layout[i]
        bee_changed = (old['bee'] != new['bee']) or (new['gifted'] and not old['gifted'])
        mut_changed = bool(new['mutation'] and new['mutation'] != old['mutation'])
        if bee_changed or mut_changed:
            rarity = bees[new['bee']]['rarity']
            cost_type = 'mutation'
            if bee_changed:
                if rarity == 'Mythic':
                    cost_type = 'gifted_mythic'
                    used_mythics += 1
                elif rarity == 'Event':
                    cost_type = 'event_star_treat'
                    used_events += 1
                else:
                    cost_type = 'gifted_bee'
            if mut_changed:
                used_mutations += 1
            changes.append(dict(
                index=i, c=new['c'], r=new['r'],
                from_bee=old['bee'], from_gifted=old['gifted'], from_mutation=old['mutation'],
                to_bee=new['bee'], to_gifted=new['gifted'], to_mutation=new['mutation'],
                cost_type=cost_type, combos=cell_to_combos[i],
            ))

    before_active = match(cur_grid, gifted)
    upgrade_plan = dict(
        budget=upgrade_cfg,
        used=dict(
            slot_changes=sum(1 for c in changes if c['from_bee'] != c['to_bee']),
            new_gifted_mythics=used_mythics,
            moved_events=used_events,
            new_mutations=used_mutations,
        ),
        before_combos=[dict(id=k, name=combos[k]['name'], color=combos[k]['color'], effect=combos[k]['effect']) for k in before_active],
        changes=changes,
    )

    return dict(
        amulets=amulets, alts=alts, blooms=blooms, flowerPowerIfActive=flower,
        profile=profile, mode=mode, pickup=q, slots=slots, budget=float(budget), size=size, level=level,
        spend=sum(cost(g['high']) for g in gear) / 100, points=round(base + synergy + items + upkeep, 3),
        stage=stage if early else None, digital_available='Digital' in count, drives=digi, coverage=coverage,
        parts=dict(support=round(upkeep, 3), bees=round(base, 3), combos=round(synergy, 3), gear=round(items, 3)),
        counts=dict(counts.most_common()), layout=layout, gear=gear,
        active=[dict(
            id=k, name=combos[k]['name'], color=combos[k]['color'],
            effect=combos[k]['effect'], cells=ids, points=round(weights[k] * combo_weight, 3),
        ) for k, ids in active.items()],
        upgrade_plan=upgrade_plan,
        solver_gap=gap, packing_retries=retry, combo_weight=combo_weight, seed=seed, excluded=list(exclude),
        references=refs, prices_as_of=market['fetched'], fan_as_of=fan['fetched'],
    )


def validate(r):
    grid = r['layout']
    gear = r['gear']
    assert len(grid) == r['size'] and Counter(b['bee'] for b in grid) == r['counts']
    if 'upgrade_plan' not in r:
        assert not set(r['counts']) & set(r['excluded'])
    assert sorted(b['gear'] for b in grid if 'gear' in b) == list(range(len(gear)))
    assert len(gear) <= r['slots']
    assert sum(cost(g['high']) for g in gear) == cost(r['spend']) <= cost(r['budget'])
    for k, n in Counter(g['item'] for g in gear).items():
        assert n <= equipment[k]['limit']
    for i, b in enumerate(grid):
        name = b['bee']
        assert cell(b['c'], b['r']) == i
        if bees[name]['rarity'] == 'Event':
            assert r['counts'][name] == 1
        if r['profile'] == 'early' and 'upgrade_plan' not in r:
            assert not b['gifted'] and not b['mutation'] and bees[name]['rarity'] not in ('Event', 'Mythic')
        if 'gear' not in b:
            continue
        g = gear[b['gear']]
        e = equipment[g['item']]
        assert grants_fit(g, name) and r['level'] >= e['lvl'] and (b['gifted'] or not e['gifted'])
        req = e.get('mutGroup') or e.get('mut')
        if req:
            assert b['mutation'] and (req is True or b['mutation'] == req)
        key = next(k for k in market['items'] if k.lower().replace(' ', '') == market_key(g['item']))
        quote = market['items'][key]['stat_groups'][g['group']][g['roll']]
        assert (quote['value_min'], quote['value_max']) == (g['low'], g['high'])
    if not r['combo_weight']:
        assert not r['active']
        return
    assert match(grid, r['profile'] != 'early') == {c['id']: c['cells'] for c in r['active']}
    policy = r.get('blooms', {}).get('policy', 'auto')
    if policy != 'auto':
        assert any(a['id'] == 'HC356' for a in r['active']) == (policy == 'require')
    taken = set()
    for a in r['active']:
        c = combos[a['id']]
        offsets = set()
        assert len(a['cells']) == len(c['slots'])
        for i, s in zip(a['cells'], c['slots']):
            b = grid[i]
            assert i not in taken and s['bee'] == b['bee'] and (not s['gifted'] or b['gifted'])
            assert not c['mutation'] or c['mutation'] == b['mutation']
            taken.add(i)
            offsets.add((b['c'] - s['c'], 2 * (b['r'] - s['r']) + s['c'] % 2 - b['c'] % 2))
        assert len(offsets) == 1


def compare(r, control):
    deltas = {k: r['counts'].get(k, 0) - control['counts'].get(k, 0) for k in bees}
    return dict(
        counts=control['counts'],
        changes={k: v for k, v in deltas.items() if v},
        points=control['points'],
        spend=control['spend'],
    )


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('profile', choices=PROFILES)
    parser.add_argument('--mode', choices=MODES, default='boost')
    parser.add_argument('--budget', type=str, default='100')
    parser.add_argument('--slots', type=int, default=13)
    parser.add_argument('--size', type=int)
    parser.add_argument('--level', type=int)
    parser.add_argument('--pickup', type=float)
    parser.add_argument('--combo-weight', type=float, default=1)
    parser.add_argument('--seconds', type=float, default=3)
    parser.add_argument('--seed', type=int, default=42)
    parser.add_argument('--exclude', nargs='*', default=[])
    parser.add_argument('--roster', help='JSON species counts or a previous candidate to lock composition')
    parser.add_argument('--current-hive', help='Path to a current hive JSON layout to incrementally upgrade')
    parser.add_argument('--max-slot-changes', type=int, help='Max bee slots changed from current hive')
    parser.add_argument('--max-new-mythics', type=int, help='Max new/moved gifted mythic bees')
    parser.add_argument('--max-moved-events', type=int, help='Max moved/new gifted event bees (Star Treats)')
    parser.add_argument('--max-new-mutations', type=int, help='Max new required mutations')
    parser.add_argument('--stage', choices=support.STAGES, default='established')
    parser.add_argument('--no-digital', action='store_false', dest='digital')
    for color in support.DRIVES:
        parser.add_argument('--' + color + '-drives', type=int, default=0)
    for key in ('amulets', 'alts', 'blooms'):
        parser.add_argument('--' + key, type=json.loads, default=_UNSET, help='Inline JSON')
    parser.add_argument('--out', default='candidate.json')
    options = vars(parser.parse_args())
    options['drives'] = {k: options.pop(k + '_drives') for k in support.DRIVES}
    cur_path = options.pop('current_hive')
    upgrade_opts = {}
    for flag, key in [
        ('max_slot_changes', 'max_slot_changes'),
        ('max_new_mythics', 'max_new_gifted_mythics'),
        ('max_moved_events', 'max_moved_events'),
        ('max_new_mutations', 'max_new_mutations'),
    ]:
        val = options.pop(flag)
        if val is not None:
            upgrade_opts[key] = val
    if cur_path:
        options['current_hive'] = json.loads(Path(cur_path).read_text(encoding='utf8'))
        options['upgrade'] = upgrade_opts
    dest = Path(options.pop('out'))
    r = optimize(**options)
    validate(r)
    if r['combo_weight']:
        options['combo_weight'] = 0
        control = optimize(**options)
        validate(control)
        r['control'] = compare(r, control)
    dest.write_text(json.dumps(r, indent=2, ensure_ascii=False), encoding='utf8')
    print(r['counts'])
    print('Utility', r['parts'], 'Gear', len(r['gear']), 'Spend', r['spend'], 'Combos', [a['id'] for a in r['active']])
    if 'upgrade_plan' in r:
        print('Upgrade used:', r['upgrade_plan']['used'])
    print(dest.resolve())
