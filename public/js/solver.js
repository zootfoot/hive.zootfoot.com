// Meta builds in the browser: adapts the nearest precomputed build to your settings,
// or upgrades your own hive within swap and replacement limits.
import { arrangeCombos, hiveSteps, isReplacement, matchCombos, planSwaps, sameKind, swapComboOut } from './swaps.js';

const FLOWER_POWER = 'HC356';
const CANDLESTACK = 'HC427'; // boosts flames, so it does nothing without a Spicy Bee

function countBees(layout) {
  const c = {};
  for (const b of layout) c[b.bee] = (c[b.bee] || 0) + 1;
  return c;
}

// Distribution overlap handles white support bees in red hives better than
// counting all colorless bees as evidence for a white hive.
export function inferHiveGoal(layout, rows, metadata) {
  if (!layout.length) return null;
  const counts = countBees(layout);
  const scores = new Map();
  for (const row of rows) {
    if (!['red', 'blue', 'white', 'attack', 'rbc', 'rbc-red'].includes(row.profile)) continue;
    let overlap = 0;
    for (const [name, n] of Object.entries(counts)) {
      overlap += Math.min(n / layout.length, (row.counts[name] || 0) / row.size);
    }
    scores.set(row.profile, Math.max(scores.get(row.profile) || 0, overlap));
  }
  const rank = [...scores].sort((a, b) => b[1] - a[1]);
  if (rank.length && rank[0][1] >= 0.72 && rank[0][1] - (rank[1]?.[1] || 0) > 0.035) return rank[0][0];
  const strength = {
    red: (counts.Precise || 0) + (counts.Spicy || 0),
    blue: (counts.Buoyant || 0) + (counts.Tadpole || 0) + (counts.Diamond || 0),
    white: (counts.Vector || 0) + (counts.Carpenter || 0),
    attack: (counts.Lion || 0) + (counts.Brave || 0)
  };
  const [first, second] = Object.entries(strength).sort((a, b) => b[1] - a[1]);
  if (first[1] >= layout.length * 0.25 && first[1] > second[1] * 1.15) return first[0];
  for (const color of ['Red', 'Blue']) {
    if (layout.filter((b) => metadata[b.bee]?.color === color).length > layout.length * 0.5) return color.toLowerCase();
  }
  return null;
}

// Everything the pipeline scores a goal with, from scores.json. Goals without the given playstyle use boost.
export function goalScores(data, profile, mode) {
  const goal = data.comboScores[profile + '/' + mode] ? profile + '/' + mode : profile + '/boost';
  return {
    combos: { ...data.comboScores[goal], ...data.rules },
    bees: data.beeScores[goal] || {},
    support: data.supportScores[goal] || {},
    drives: data.driveScores[goal] || {},
    flower: data.flowerScores[goal] || 0
  };
}
const firstCopy = (bees) => Object.fromEntries(Object.entries(bees).map(([bee, points]) => [bee, points[0]]));

// Digital Bee's bonuses from applied drives, as listed on the wiki. Same as support.drive_stats.
export function driveStats(raw = {}) {
  const counts = Object.fromEntries(
    ['red', 'blue', 'white', 'glitched'].map((k) => [k, Math.max(0, Math.min(500, Math.round(Number(raw[k]) || 0)))])
  );
  const full = counts.red + counts.blue + counts.white + counts.glitched === 2000;
  const round = (x) => Number(x.toFixed(2));
  return {
    counts,
    attack: round(counts.red * 0.03),
    convert: counts.blue * 2,
    gather: counts.white * 0.25,
    ability_rate: round(counts.glitched * 0.05),
    duplication: round(Math.floor(counts.glitched / 10) * 0.03 + (full ? 0.5 : 0)),
    mind_hack: round(counts.glitched * 0.1),
    speed: full ? 10 : 0
  };
}

function trimGear(layout, gearList, maxSlots, maxBudget) {
  const kept = [];
  const oldToNew = new Map();
  let spend = 0;
  const attached = new Set(layout.map((c) => c.gear));
  const sorted = (gearList || [])
    .map((g, idx) => ({ g, idx }))
    .sort((a, b) => (b.g.points || 0) - (a.g.points || 0) || (a.g.high || 0) - (b.g.high || 0));
  for (const { g, idx } of sorted) {
    if (kept.length >= maxSlots) break;
    if (!attached.has(idx)) continue;
    const price = Number(g.high) || 0;
    if (spend + price > maxBudget + 1e-6) continue;
    oldToNew.set(idx, kept.length);
    kept.push({ ...g });
    spend += price;
  }
  const nextLayout = layout.map((cell) => {
    const copy = { ...cell };
    if (copy.gear !== undefined && oldToNew.has(copy.gear)) copy.gear = oldToNew.get(copy.gear);
    else delete copy.gear;
    return copy;
  });
  return { layout: nextLayout, gear: kept, spend: Number(spend.toFixed(2)) };
}

// Expected value of Inspire stacks in a rolling five-second window, capped at 50 stacks.
// Same as scenario.inspire with neutral conversion headroom.
function inspire({ perMinute = 0, burst = 1, collection = 0.8 } = {}) {
  const groups = perMinute / 12 / burst;
  const low = Math.floor(groups);
  const value = (stacks) => stacks / (1 + stacks / 4);
  let total = 0;
  for (const [n, weight] of [
    [low, 1 - (groups - low)],
    [low + 1, groups - low]
  ]) {
    const trials = n * burst;
    if (!weight || !trials || !collection) continue;
    let tail = 1,
      logChoose = 0;
    for (let k = 0; k < Math.min(trials + 1, 50); k++) {
      const chance =
        collection === 1
          ? Number(k === trials)
          : Math.exp(logChoose + k * Math.log(collection) + (trials - k) * Math.log1p(-collection));
      tail = Math.max(0, tail - chance);
      total += weight * chance * value(k);
      logChoose += Math.log((trials - k) / (k + 1));
    }
    total += weight * tail * value(50);
  }
  return total;
}

export function comboWeights(data, profile, mode, blooms) {
  const { combos, flower } = goalScores(data, profile, mode);
  return { ...combos, [FLOWER_POWER]: flower * inspire(blooms), ...data.rules };
}

// Charge for changing a slot and losing a stronger bee. Matching bees cost nothing.
function replacementCost(cell, want, scores) {
  if (cell.bee === want) return 0;
  return 0.8 + Math.max(0, (scores[cell.bee] ?? 1) - (scores[want] ?? 1));
}

// Reconsider placements against the template when runtime weights change.
// Keep the best net improvement, checking the actual matched combos for conflicts.
function refineLayout(layout, patterns, metadata, weights, bees) {
  const active = matchCombos(layout, patterns);
  const total = (list) => list.reduce((sum, c) => sum + (weights[c.id] || 0), 0);
  const baseline = total(active);
  const present = new Set(active.map((c) => c.id));
  const occupied = new Set(active.flatMap((c) => c.cells));
  let best = layout,
    gain = 0;
  for (const pattern of patterns) {
    const score = weights[pattern.id] || 0;
    if (present.has(pattern.id) || score <= gain) continue;
    for (const ids of pattern.places) {
      let cost = 0;
      const next = layout.slice();
      for (let j = 0; j < ids.length; j++) {
        const i = ids[j],
          slot = pattern.slots[j];
        let cell = next[i];
        if (!cell) {
          cost = Infinity;
          break;
        }
        if (cell.bee !== slot.bee) {
          // Move an existing bee with its gear before adding another copy.
          const donor = next.findIndex(
            (other, k) =>
              !occupied.has(k) && !ids.includes(k) && other.bee === slot.bee && (!slot.gifted || other.gifted)
          );
          if (donor >= 0) {
            const other = next[donor];
            next[donor] = { ...cell, c: other.c, r: other.r };
            cell = { ...other, c: cell.c, r: cell.r };
          } else {
            if (cell.gear != null || metadata[cell.bee]?.rarity === 'Event' || metadata[slot.bee]?.rarity === 'Event') {
              cost = Infinity;
              break;
            }
            cost += replacementCost(cell, slot.bee, bees);
          }
        }
        if (pattern.mutation && cell.mutation !== pattern.mutation) cost += 0.4;
        if (cost + gain >= score) break;
        next[i] = {
          ...cell,
          bee: slot.bee,
          gifted: slot.gifted || cell.gifted,
          mutation: pattern.mutation || cell.mutation
        };
      }
      if (cost + gain >= score) continue;
      const matched = matchCombos(next, patterns);
      const improvement = total(matched) - baseline - cost;
      if (improvement > gain && matched.some((c) => c.id === pattern.id)) {
        best = next;
        gain = improvement;
      }
    }
  }
  return best;
}

// Points and support coverage, the way the pipeline scores a build.
export function scoreHive({ layout, active, gear, profile, mode, blooms, drives }, data) {
  const { bees, support, drives: driveWeights } = goalScores(data, profile, mode);
  const weights = comboWeights(data, profile, mode, blooms);
  const counts = countBees(layout);
  let points = 0;
  for (const [bee, n] of Object.entries(counts)) {
    const curve = bees[bee] || [0];
    for (let i = 0; i < n; i++) points += curve[Math.min(i, curve.length - 1)];
  }
  if (counts.Digital) {
    const d = drives || driveStats();
    const { red, blue, white } = d.counts;
    const corruption = (d.counts[profile] ?? (red + blue + white) / 3) / 500;
    for (const [k, w] of Object.entries(driveWeights)) points += w * (k === 'corruption' ? corruption : d[k]);
  }
  for (const c of active) if (c.id !== CANDLESTACK || counts.Spicy) points += weights[c.id] || 0;
  for (const g of gear) points += Number(g.points) || 0;

  const coverage = {};
  for (const [ability, values] of Object.entries(support)) {
    const bee = layout.filter((b) => isNative(data.native, ability, b)).length;
    const fromGear = gear.filter((g) => (g.grants || []).includes(ability)).length;
    const total = bee + fromGear;
    for (const v of values.slice(0, total)) points += v;
    coverage[ability] = { bee, gear: fromGear, total, target: values.length };
  }
  return { points: Number(points.toFixed(2)), coverage };
}

// Whether a bee has an ability without a beequip. Tadpole only gets Baby Love when gifted.
const isNative = (native, ability, { bee, gifted }) =>
  Boolean(native[ability]?.includes(bee)) && !(bee === 'Tadpole' && ability === 'Baby Love' && gifted === false);

// Keep the actual host for each recommended roll. A constrained hive may
// lack some of the target's bees, so don't charge for unassignable items.
function fitGear(layout, target, slots, budget) {
  const cells = layout.map(({ gear, ...cell }) => cell);
  const hosts = target.layout
    .filter((c) => c.gear != null)
    .sort((a, b) => (target.gear[b.gear]?.points || 0) - (target.gear[a.gear]?.points || 0));
  for (const host of hosts) {
    const cell = cells.find((c) => c.gear == null && c.bee === host.bee);
    if (cell) cell.gear = host.gear;
  }
  return trimGear(cells, target.gear, slots, budget);
}

// Rolls of the same kind only differ in their numbers.
const rollKind = (g) => g.item + '/' + g.roll.replace(/[\d.]+/g, '#');

// Assign rolls to actual bees. Item copies share a cap, and each bee can
// hold one roll. Reverse edges let a later roll displace an earlier one.
// keepGear: take the kinds of rolls the target has, whatever other ones score.
// taken: slots whose bee already wears something.
function assignBeequips(layout, target, catalog, level, keepGear, taken = new Set()) {
  const { items, native, rolls } = catalog;
  const budget = Math.floor(target.budget * 100 + 1e-7);
  const goal = target.profile + '/' + target.mode;
  const cells = layout.map(({ gear, ...b }) => b);
  const limit = Math.min(target.slots, cells.length - taken.size);
  const groups = new Map();
  const name = keepGear ? rollKind : (g) => g.item + '/' + g.roll;
  const preferred = new Set(target.gear.map(name));
  for (const { scores, ...g } of rolls) {
    const rule = items[g.item],
      points = scores[goal];
    if (points == null || level < rule.level) continue;
    const price = Math.round(Number(g.high) * 100);
    const hosts = [];
    cells.forEach((b, i) => {
      if (taken.has(i) || !canWear(rule, b) || !isMutated(rule, b)) return;
      if (g.grants.some((a) => isNative(native, a, b))) return;
      hosts.push(i);
    });
    if (!hosts.length) continue;
    if (!groups.has(g.item)) groups.set(g.item, []);
    const value = points + (preferred.has(name(g)) ? (keepGear ? 10 : 0.25) : 0);
    groups.get(g.item).push({ roll: { ...g, points }, hosts, price, value });
  }
  const names = [...groups.keys()];
  const source = 0,
    offset = names.length + 1,
    sink = offset + cells.length;
  let best = { gear: [], layout: cells, spend: 0, value: 0 };
  let maxPossible = 0;
  // Successive shortest augmenting paths. First minimize price to find
  // the largest affordable set. Then trade price for higher profile scores.
  function match(penalty) {
    const graph = Array.from({ length: sink + 1 }, () => []);
    function edge(from, to, cap, cost, choice) {
      const forward = { to, cap, cost, choice },
        reverse = { to: from, cap: 0, cost: -cost };
      forward.back = reverse;
      reverse.back = forward;
      graph[from].push(forward);
      graph[to].push(reverse);
    }
    names.forEach((name, j) => {
      edge(source, j + 1, items[name].limit, 0);
      const cheapest = new Map();
      for (const choice of groups.get(name)) {
        const cost = penalty === Infinity ? choice.price : Math.round(1e5 * (penalty * choice.price - choice.value));
        for (const i of choice.hosts) {
          const old = cheapest.get(i);
          if (!old || cost < old.cost || (cost === old.cost && choice.value > old.choice.value))
            cheapest.set(i, { cost, choice });
        }
      }
      for (const [i, { cost, choice }] of cheapest) edge(j + 1, offset + i, 1, cost, choice);
    });
    cells.forEach((_, i) => edge(offset + i, sink, 1, 0));
    const goalCount = penalty === Infinity ? limit : best.gear.length;
    for (let count = 1; count <= goalCount; count++) {
      const dist = Array(sink + 1).fill(Infinity),
        path = [],
        queue = [source],
        queued = new Set(queue);
      dist[source] = 0;
      for (let k = 0; k < queue.length; k++) {
        const u = queue[k];
        queued.delete(u);
        for (const e of graph[u]) {
          if (!e.cap || dist[e.to] <= dist[u] + e.cost) continue;
          dist[e.to] = dist[u] + e.cost;
          path[e.to] = e;
          if (!queued.has(e.to)) {
            queue.push(e.to);
            queued.add(e.to);
          }
        }
      }
      if (!path[sink]) break;
      for (let u = sink; u !== source;) {
        const e = path[u];
        e.cap--;
        e.back.cap++;
        u = e.back.to;
      }
      maxPossible = Math.max(maxPossible, count);
      if (count < best.gear.length) continue;
      const chosen = graph.slice(1, offset).flatMap((edges) => edges.filter((e) => e.choice && !e.cap));
      const price = chosen.reduce((s, e) => s + e.choice.price, 0);
      const value = chosen.reduce((s, e) => s + e.choice.value, 0);
      if (price > budget) {
        if (penalty !== Infinity) return false;
        continue;
      }
      if (count > best.gear.length || value > best.value || (value === best.value && price < best.spend * 100)) {
        const next = cells.map((b) => ({ ...b }));
        const gear = chosen.map((e, i) => {
          next[e.to - offset].gear = i;
          return e.choice.roll;
        });
        best = { gear, layout: next, spend: price / 100, value };
      }
    }
    return true;
  }
  match(Infinity);
  if (best.gear.length && !match(0)) {
    let lo = 0,
      hi = 1;
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      if (match(mid)) hi = mid;
      else lo = mid;
    }
  }
  const reason =
    best.gear.length < maxPossible
      ? 'Not enough signs for another eligible roll.'
      : best.gear.length < target.slots
        ? 'No more eligible hosts at this level with the current gifts, mutations and item limits.'
        : '';
  return { layout: best.layout, gear: best.gear, spend: best.spend, gearReason: reason };
}

// first: replacements to make before any others, as { index, bee, gifted, mutation }.
function solveUpgradeStatic(o, ctx, first = []) {
  const { patterns, metadata, solverData } = ctx;
  const size = o.current_hive.length;
  const limits = o.upgrade || {};
  const maxChanges = limits.max_slot_changes ?? size;
  const maxSwaps = limits.max_swaps ?? 0;
  const byRarity = limits.by_rarity || {};
  const target = solveInBrowser({ ...o, size, current_hive: null }, ctx);
  const weights = comboWeights(solverData, target.profile, target.mode, o.blooms);
  const scores = firstCopy(goalScores(solverData, target.profile, target.mode).bees);
  const rarity = (bee) => metadata[bee]?.rarity;
  const before_combos = matchCombos(o.current_hive, patterns);
  const grid = startingGrid(o.current_hive);
  const counts = countBees(grid);
  const used = {};
  let spent = 0; // replacements so far
  const changes = [];
  const changed = new Set();
  // A manual replacement can move in a swap, but optimization should
  // neither replace it nor reintroduce the species it displaced.
  const removed = new Set(grid.filter((c) => c.editedFrom && c.editedFrom !== c.bee).map((c) => c.editedFrom));
  const canAdd = (bee, from) =>
    !removed.has(bee) &&
    spent < maxChanges &&
    (used[rarity(bee)] || 0) < (byRarity[rarity(bee)] ?? size) &&
    (rarity(bee) !== 'Event' || !counts[bee] || from === bee) &&
    (bee !== 'Digital' || o.digital);
  const isNew = (index, { bee, gifted = true }) => isReplacement(grid, { index, to_bee: bee, gifted });
  function replace(index, desired) {
    const from = grid[index].bee;
    const { bee, gifted = true, mutation = null } = desired;
    if (isNew(index, desired)) {
      spent++;
      used[rarity(bee)] = (used[rarity(bee)] || 0) + 1;
    }
    grid[index] = { bee, gifted, mutation };
    counts[from]--;
    counts[bee] = (counts[bee] || 0) + 1;
    changed.add(index);
    changes.push({ index, from_bee: from, to_bee: bee, gifted, mutation });
  }

  for (const { index, ...want } of first)
    if (!isNew(index, want) || canAdd(want.bee, grid[index].bee)) replace(index, want);

  // For limited upgrades, try inexpensive completions of partial combos.
  // Existing gifts and mutations never change for free.
  const locked = new Set(grid.flatMap((cell, i) => (keptBee(cell) ? [i] : [])));
  const fixed = grid.flatMap((cell, i) => (cell.locked ? [i] : [])); // these can't move either
  if (maxChanges && maxChanges < size) {
    const active = before_combos;
    for (const c of active) if (weights[c.id] > 0) c.cells.forEach((i) => locked.add(i));
    const candidates = [];
    for (const p of patterns) {
      if (!(weights[p.id] > 0) || active.some((c) => c.id === p.id)) continue;
      for (const ids of p.places) {
        if (ids.some((i) => i >= size || locked.has(i))) continue;
        const missing = ids.filter((i, j) => grid[i].bee !== p.slots[j].bee);
        if (missing.length !== 1) continue;
        const index = missing[0],
          slot = p.slots[ids.indexOf(index)];
        if (!canAdd(slot.bee) || rarity(grid[index].bee) === 'Event') continue;
        if (
          ids.some(
            (i, j) =>
              i !== index && ((p.slots[j].gifted && !grid[i].gifted) || (p.mutation && grid[i].mutation !== p.mutation))
          )
        )
          continue;
        const gain = weights[p.id] - replacementCost(grid[index], slot.bee, scores);
        if (gain > 0) candidates.push({ ids, index, slot, p, gain });
      }
    }
    const completed = new Set();
    for (const { ids, index, slot, p } of candidates.sort((a, b) => b.gain - a.gain)) {
      if (!canAdd(slot.bee) || completed.has(p.id) || ids.some((i) => locked.has(i))) continue;
      replace(index, { bee: slot.bee, gifted: true, mutation: p.mutation || null });
      ids.forEach((i) => locked.add(i));
      completed.add(p.id);
    }
  }

  // Match retained bees to the target before spending replacements. Prioritize
  // combo and gear hosts, and don't replace two copies to fix a deficit of one.
  const matches = (cell, want) =>
    cell.bee === want.bee && (!want.gifted || cell.gifted) && (!want.mutation || cell.mutation === want.mutation);
  const remaining = { ...counts };
  const needed = target.layout.filter((cell) => {
    if (!remaining[cell.bee]) return true;
    remaining[cell.bee]--;
    return false;
  });
  const comboCells = new Set(target.active.flatMap((c) => c.cells));
  const priority = (cell) =>
    (scores[cell.bee] || 1) + (cell.gear != null ? 2 : 0) + (comboCells.has(target.layout.indexOf(cell)) ? 2 : 0);
  needed.sort((a, b) => priority(b) - priority(a));
  for (const desired of needed) {
    if (!canAdd(desired.bee)) continue;
    const choices = grid
      .map((cell, i) => ({ cell, i }))
      .filter(({ cell, i }) => !locked.has(i) && !changed.has(i) && counts[cell.bee] > (target.counts[cell.bee] || 0));
    const cost = ({ cell, i }) =>
      (scores[cell.bee] || 1) +
      (rarity(cell.bee) === 'Event' ? 20 : 0) -
      (target.layout[i] === desired ? 200 : target.layout[i].bee === desired.bee ? 100 : 0);
    choices.sort((a, b) => cost(a) - cost(b));
    if (choices.length) replace(choices[0].i, desired);
  }

  // Upgrade gifts/mutations on retained same-species bees when needed for target combos
  // or when doing an unrestricted full-hive replacement.
  const fullReplacement = maxChanges >= size && !Object.keys(byRarity).length;
  if (spent < maxChanges && (maxSwaps > 0 || fullReplacement)) {
    // A mutation is only useful once all the bees of its combo are there.
    const complete = target.active.filter(({ cells }) =>
      Object.entries(countBees(cells.map((i) => target.layout[i]))).every(([bee, n]) => counts[bee] >= n)
    );
    const useful = new Set(complete.flatMap((c) => c.cells));
    const pairedGrid = new Set();
    const pairedTarget = new Set();
    for (let i = 0; i < size; i++) {
      if (matches(grid[i], target.layout[i])) {
        pairedGrid.add(i);
        pairedTarget.add(i);
      }
    }
    for (let t = 0; t < size; t++) {
      if (pairedTarget.has(t)) continue;
      const g = grid.findIndex((c, i) => !pairedGrid.has(i) && matches(c, target.layout[t]));
      if (g >= 0) {
        pairedGrid.add(g);
        pairedTarget.add(t);
      }
    }
    for (let t = 0; t < size; t++) {
      if (pairedTarget.has(t)) continue;
      const want = target.layout[t];
      if (!want.gifted && !want.mutation) continue;
      if (!fullReplacement && !useful.has(t)) continue;
      if (removed.has(want.bee)) continue;
      let g = !pairedGrid.has(t) && !locked.has(t) && !changed.has(t) && grid[t].bee === want.bee ? t : -1;
      if (g < 0) {
        g = grid.findIndex((c, i) => !pairedGrid.has(i) && !locked.has(i) && !changed.has(i) && c.bee === want.bee);
      }
      const hasRoom = spent < maxChanges && (used[rarity(want.bee)] || 0) < (byRarity[rarity(want.bee)] ?? size);
      if (g >= 0 && (hasRoom || !isNew(g, want))) {
        replace(g, want);
        pairedGrid.add(g);
        pairedTarget.add(t);
      }
    }
  }

  // A full target may be reachable with fewer swaps than the user's limit.
  // Otherwise try replacing misplaced non-Event bees in-place if replacement budget
  // allows, or fall back to searching legal swaps on the revised roster.
  function alignSwaps(source, limit) {
    const aligned = source.slice(),
      moves = [];
    for (let i = 0; i < size; i++) {
      if (matches(aligned[i], target.layout[i])) continue;
      const j = aligned.findIndex((c, k) => k > i && !matches(c, target.layout[k]) && matches(c, target.layout[i]));
      if (j < 0 || moves.length >= limit) return null;
      [aligned[i], aligned[j]] = [aligned[j], aligned[i]];
      moves.push([i, j]);
    }
    return moves;
  }

  // The ready-made build is out of reach when it has another bee where one is locked.
  const canAlign = fixed.every((i) => matches(grid[i], target.layout[i]));
  let moves = canAlign && maxChanges > 0 && maxSwaps > 0 ? alignSwaps(grid, maxSwaps) : null;
  if (!moves && canAlign && maxChanges > spent && maxSwaps > 0) {
    // Pin Event/locked/changed bees, swap only those that are out of place,
    // and replace remaining mismatched non-Event slots directly into their post-swap target.
    const perm = Array.from({ length: size }, (_, i) => i);
    const pinMoves = [];
    const pinned = (i) => rarity(grid[perm[i]].bee) === 'Event' || locked.has(perm[i]) || changed.has(perm[i]);
    const settled = (i) => {
      const cell = grid[perm[i]],
        want = target.layout[i];
      return matches(cell, want) && (!changed.has(perm[i]) || (cell.mutation || null) === (want.mutation || null));
    };
    let ok = true;
    for (let i = 0; ok && i < size; i++) {
      if (!pinned(i) || settled(i)) continue;
      const cell = grid[perm[i]];
      const open = (k) => !pinned(k) || !settled(k);
      let t = target.layout.findIndex(
        (w, k) => matches(cell, w) && (cell.mutation || null) === (w.mutation || null) && open(k)
      );
      if (t < 0) t = target.layout.findIndex((w, k) => matches(cell, w) && open(k));
      if (t < 0 || pinMoves.length >= maxSwaps) {
        ok = false;
        break;
      }
      [perm[i], perm[t]] = [perm[t], perm[i]];
      pinMoves.push([i, t]);
      if (pinned(i) && !settled(i)) i--;
    }
    if (ok) {
      // After pinMoves, original slot `orig = perm[pos]` lands at `pos`.
      const extra = [];
      const extraUsed = { ...used };
      let extraSpent = spent;
      for (let pos = 0; ok && pos < size; pos++) {
        const orig = perm[pos];
        const want = target.layout[pos];
        if (matches(grid[orig], want)) continue;
        const r = rarity(want.bee);
        const counted = isNew(orig, want);
        if (
          locked.has(orig) ||
          changed.has(orig) ||
          rarity(grid[orig].bee) === 'Event' ||
          r === 'Event' ||
          removed.has(want.bee) ||
          (want.bee === 'Digital' && !o.digital) ||
          (counted && (extraSpent >= maxChanges || (extraUsed[r] || 0) >= (byRarity[r] ?? size)))
        ) {
          ok = false;
          break;
        }
        if (counted) {
          extraSpent++;
          extraUsed[r] = (extraUsed[r] || 0) + 1;
        }
        extra.push([orig, want]);
      }
      if (ok) {
        for (const [orig, want] of extra) replace(orig, want);
        moves = pinMoves;
      }
    }
  }
  const reachable = Boolean(moves);
  const pairs = reachable ? moves : planSwaps(grid, patterns, maxSwaps, weights).swaps;
  return finishUpgrade(o, ctx, target, changes, pairs, reachable);
}

// Turn replacements and swaps into a finished plan. Changes apply first, by slot in the original hive.
// keepHosts only uses the target's beequips. keepGear takes the same kinds, with the best numbers that fit the budget.
function finishUpgrade(o, ctx, target, changes, pairs, keepHosts = false, keepGear = false) {
  const { patterns, metadata, solverData } = ctx;
  const grid = startingGrid(o.current_hive);
  for (const { index, to_bee: bee, gifted, mutation } of changes) grid[index] = { bee, gifted, mutation };
  const swaps = [];
  for (const [index, other] of pairs) {
    const [a, b] = [grid[index], grid[other]];
    if (a.bee === b.bee && a.gifted === b.gifted && a.mutation === b.mutation) continue;
    swaps.push({ swap: true, index, other, from_bee: a.bee, to_bee: b.bee });
    [grid[index], grid[other]] = [b, a];
  }
  const { always = [], never = [], upgrade } = o;
  // A combo to avoid can already be in the hive, or form by accident. One swap breaks it.
  const { combos } = goalScores(solverData, target.profile, target.mode);
  while (never.length && swaps.length < (upgrade?.max_swaps ?? 0)) {
    const bad = matchCombos(grid, patterns).find((c) => never.includes(c.id));
    const [pair] = (bad && swapComboOut(grid, patterns, bad.id, combos)?.swaps) || [];
    if (!pair) break;
    const [index, other] = pair;
    swaps.push({ swap: true, index, other, from_bee: grid[index].bee, to_bee: grid[other].bee });
    [grid[index], grid[other]] = [grid[other], grid[index]];
  }
  grid.forEach((c, i) => {
    c.c = (i % 5) + 1;
    c.r = Math.floor(i / 5) + 1;
  });
  const { layout, gear, spend, gearReason, gearLeft } = o.keepGear
    ? keepBeequips(grid, target, o, ctx.beequips)
    : keepHosts || !ctx.beequips
      ? fitGear(grid, target, target.slots, target.budget)
      : assignBeequips(grid, target, ctx.beequips, target.level, keepGear);
  const active = matchCombos(layout, patterns);
  const has = (id) => active.some((c) => c.id === id);
  return {
    ...target,
    gearReason,
    gearLeft,
    unmet: always.filter((id) => !has(id)).length + never.filter(has).length,
    layout,
    active,
    gear,
    spend,
    counts: countBees(layout),
    ...scoreHive({ ...target, layout, active, gear, blooms: o.blooms }, solverData),
    upgrade_plan: {
      changes,
      swaps,
      before_combos: matchCombos(o.current_hive, patterns),
      used: usedBy(o.current_hive, changes, swaps, metadata)
    }
  };
}

// What a plan takes from the limits.
function usedBy(hive, changes, swaps, metadata) {
  const replaced = changes.filter((c) => isReplacement(hive, c));
  const by_rarity = {};
  for (const { to_bee } of replaced) {
    const { rarity } = metadata[to_bee] || {};
    by_rarity[rarity] = (by_rarity[rarity] || 0) + 1;
  }
  return { slot_changes: replaced.length, swaps: swaps.length, by_rarity };
}

// The user put this bee here or locked it, so it isn't replaced.
const keptBee = (cell) => Boolean(cell.editedFrom || cell.locked || cell.kept);
const startingGrid = (hive) =>
  hive.map(({ bee, gifted, mutation, editedFrom, locked, kept }) => ({
    ...(editedFrom && { editedFrom }),
    ...(locked && { locked }),
    ...(kept && { kept }),
    bee,
    gifted: gifted !== false,
    mutation: mutation || null
  }));

function withinLimits(plan, o) {
  const { used } = plan.upgrade_plan;
  const { max_slot_changes = Infinity, max_swaps = 0, by_rarity = {} } = o.upgrade || {};
  return (
    used.slot_changes <= max_slot_changes &&
    used.swaps <= max_swaps &&
    Object.entries(used.by_rarity).every(([rarity, n]) => n <= (by_rarity[rarity] ?? Infinity)) &&
    plan.gear.length <= Math.max(o.slots, o.keepGear?.length || 0) &&
    plan.spend <= o.budget + 1e-6
  );
}

// Whether a bee can wear a beequip. A scan doesn't see mutations, so those only decide who gets it first.
const canWear = (rule, b) => rule?.hosts.includes(b.bee) && (!rule.gifted || b.gifted !== false);
const isMutated = (rule, b) =>
  !rule?.mutation || (rule.mutation === true ? Boolean(b.mutation) : b.mutation === rule.mutation);

// Put each owned beequip on a bee that can wear it. anyBee: or else on any free bee, so its hive bonus still counts.
export function attachUserGear(layout, gear, { items, native }, anyBee = true) {
  const out = layout.map(({ gear, ...b }) => b);
  const hosts = (g) => out.filter((b) => b.gear == null && canWear(items[g.item], b));
  // The ones with the fewest bees to choose from go first, and the ones with none last.
  const order = gear.map((g, j) => ({ g, j, choice: hosts(g).length || Infinity }));
  order.sort((a, b) => (a.choice < b.choice ? -1 : Number(a.choice > b.choice)));
  for (const { g, j } of order) {
    const free = hosts(g);
    const isNew = (b) => !(g.grants || []).some((ability) => isNative(native, ability, b));
    const host =
      free.find((b) => isMutated(items[g.item], b) && isNew(b)) ||
      free.find(isNew) ||
      free[0] ||
      (anyBee && out.find((b) => b.gear == null));
    if (host) host.gear = j;
  }
  return out;
}

// The beequips the user has, gearLeft counting the locked ones no bee can wear, and new ones in the slots that are left if buyGear says so.
function keepBeequips(grid, target, { keepGear, buyGear }, catalog) {
  const worn = attachUserGear(grid, keepGear, catalog, false);
  const kept = [...worn.keys()].filter((i) => worn[i].gear != null);
  const gear = kept.map((i) => keepGear[worn[i].gear]);
  const layout = worn.map(({ gear, ...b }) => b);
  const left = keepGear.filter((g) => !gear.includes(g));
  let bought = { layout: layout.map((b) => ({ ...b })), gear: [], spend: 0, gearReason: '' };
  if (buyGear) {
    const items = { ...catalog.items };
    for (const { item } of gear) items[item] = { ...items[item], limit: items[item].limit - 1 };
    const rest = { ...target, slots: Math.max(0, target.slots - gear.length) };
    bought = assignBeequips(layout, rest, { ...catalog, items }, target.level, false, new Set(kept));
  }
  kept.forEach((i, k) => (bought.layout[i].gear = bought.gear.length + k));
  const [has, it] = left.length === 1 ? ['has', 'it'] : ['have', 'them'];
  const gearReason = left.length
    ? `${left.length} of your beequips ${has} no bee left to wear ${it}.`
    : buyGear
      ? bought.gearReason
      : gear.length
        ? 'These are the beequips from your account.'
        : '';
  return { ...bought, gear: [...bought.gear, ...gear], gearReason, gearLeft: left.filter((g) => g.keep).length };
}

// Puts bees in the empty slots of a hive, following the build for its goal. These don't count as replacements, but the
// limits by rarity do apply. Basic Bees have no limit, so every slot can be filled.
function fillEmpty(o, ctx) {
  const { metadata, solverData } = ctx;
  const target = solveInBrowser({ ...o, size: o.current_hive.length, current_hive: null }, ctx);
  const hive = o.current_hive.slice();
  const left = { ...o.upgrade.by_rarity };
  const rarity = (bee) => metadata[bee]?.rarity;
  const hasRoom = (bee) => (left[rarity(bee)] ?? 1) > 0;
  const owned = countBees(hive);
  const missing = [];
  target.layout.forEach((cell, i) => (owned[cell.bee] > 0 ? owned[cell.bee]-- : missing.push({ cell, i })));
  const put = (i, { bee, gifted = true, mutation = null }) => {
    hive[i] = { bee, gifted, mutation };
    if (rarity(bee) in left) left[rarity(bee)]--;
  };
  // Bees whose own slot is free go first.
  missing.sort((a, b) => Boolean(hive[a.i].bee) - Boolean(hive[b.i].bee));
  for (const { cell, i } of missing) {
    const slot = hive[i].bee ? hive.findIndex((b) => !b.bee) : i;
    if (slot >= 0 && hasRoom(cell.bee)) put(slot, cell);
  }
  const points = firstCopy(goalScores(solverData, target.profile, target.mode).bees);
  const others = Object.keys(points)
    .filter((bee) => rarity(bee) && rarity(bee) !== 'Event' && bee !== 'Digital')
    .sort((a, b) => points[b] - points[a]);
  hive.forEach((b, i) => {
    if (!b.bee) put(i, { bee: others.find(hasRoom) || 'Basic' });
  });
  return { ...o, current_hive: hive, upgrade: { ...o.upgrade, by_rarity: left } };
}

// A plan that only moves and mutates the bees in the hive, for the combos in picks. See arrangeCombos.
export function arrangeHive(o, ctx, picks) {
  const { patterns, solverData } = ctx;
  const target = solveInBrowser({ ...o, size: o.current_hive.length, current_hive: null }, ctx);
  const weights = goalScores(solverData, target.profile, target.mode).combos;
  const { changes, swaps } = arrangeCombos(o.current_hive, patterns, o.upgrade.max_swaps, weights, picks);
  return finishUpgrade(o, ctx, target, changes, swaps);
}

// The best plan for an uploaded hive. solveInBrowser works towards a precomputed build, which can
// be worse than what the user already has, so compare several plans with value(plan) and keep the best.
// The candidates include changing nothing, and earlier plans that still fit, so allowing more never hurts.
// from: 'build' works towards the precomputed build, 'hive' only improves the hive as it is, and 'combo' does too but
// starts with a combo that needs several new bees. 'copies' is 'combo' where combos never share a bee, so it adds copies.
// They can run side by side; without it all but 'copies' are done.
// scratch: plan for an empty hive instead and work out the steps to it.
// o.always and o.never: ids of combos that every plan should have, or shouldn't.
// slack: the part of the value a plan may lose to keep more of the gifted bees, because the estimate can't tell so little.
export function solveUpgrade(o, ctx, value, { ownGear, earlier = [], from, scratch, slack = 0 } = {}) {
  const { always = [], never = [] } = o;
  if (always.length + never.length && !ctx.solverData.rules) {
    // The search follows points, so these get far more or less than any other combo. The plan gets its real ones back.
    const rules = Object.fromEntries([...always.map((id) => [id, 1000]), ...never.map((id) => [id, -1000])]);
    const steered = { ...ctx, solverData: { ...ctx.solverData, rules } };
    const rescore = (plan, data) => ({ ...plan, ...scoreHive({ ...plan, blooms: o.blooms }, data) });
    earlier = earlier.map((plan) => rescore(plan, steered.solverData));
    return rescore(solveUpgrade(o, steered, value, { ownGear, earlier, from, scratch, slack }), ctx.solverData);
  }
  if (scratch) {
    const slot = { bee: null, gifted: false, mutation: null };
    const plan = solveUpgrade({ ...o, current_hive: o.current_hive.map(() => slot) }, ctx, value, { ownGear, from });
    const steps = hiveSteps(o.current_hive, plan.layout);
    const swaps = steps.filter((s) => s.swap);
    // Not reachable, so change nothing. The other plans stay within the limit.
    if (swaps.length > o.upgrade.max_swaps) return solveInBrowser({ ...o, upgrade: { max_slot_changes: 0 } }, ctx);
    const changes = steps.filter((s) => !s.swap);
    const used = usedBy(o.current_hive, changes, swaps, ctx.metadata);
    const before_combos = matchCombos(o.current_hive, ctx.patterns);
    return { ...plan, upgrade_plan: { changes, swaps, before_combos, used } };
  }
  const empty = o.current_hive.every((b) => !b.bee);
  // A ready-made build with its own beequips, less what the limits by rarity don't allow.
  const readyMade = (ctx) => {
    const target = solveInBrowser({ ...o, size: o.current_hive.length, current_hive: null }, ctx);
    return finishUpgrade(fillEmpty(o, ctx), ctx, target, [], [], true);
  };
  const nearest = empty && readyMade(ctx);
  if (empty) {
    // Every bee is still to be placed, so replacing or moving one costs nothing.
    o = { ...o, upgrade: { ...o.upgrade, max_slot_changes: o.current_hive.length, max_swaps: o.current_hive.length } };
    // Any build for the goal can fill an empty hive, and the one closest to the settings isn't always the best for the
    // account. Side by side, 'build' starts from the best one and 'hive' from the next one with other bees.
    const starts = new Map(); // by bees, because many builds only differ in beequips
    for (const row of ctx.rows.filter((row) => row.profile === o.profile)) {
      const only = { ...ctx, rows: [row] };
      const filled = { ...fillEmpty(o, only), upgrade: { max_slot_changes: 0 } };
      const bees = filled.current_hive.map((b) => b.bee + b.mutation).join();
      if (starts.has(bees)) continue;
      const plan = solveInBrowser(filled, only);
      starts.set(bees, { only, value: value(plan), points: plan.points });
    }
    const [first, second] = [...starts.values()].sort((a, b) => b.value - a.value || b.points - a.points);
    ctx = ((from === 'hive' && second) || first).only;
  }
  const ready = empty && readyMade(ctx);
  const filled = new Set(o.current_hive.flatMap((b, i) => (b.bee ? [] : [i])));
  if (filled.size) {
    o = fillEmpty(o, ctx);
    earlier = []; // they don't say which bees filled a slot, so those could be over a rarity limit set since
  }
  const max = Math.min(o.upgrade.max_slot_changes, o.current_hive.length);
  const swaps = o.upgrade.max_swaps;
  const steps = (plan) => plan.upgrade_plan.changes.length + plan.upgrade_plan.swaps.length;
  // Points settle a tie in value, because the honey estimate can't see every combo. Then fewer steps win.
  const moreMet = (a, b) => (b.plan.unmet || 0) - (a.plan.unmet || 0);
  const compare = (a, b) =>
    moreMet(a, b) || a.value - b.value || a.plan.points - b.plan.points || steps(b.plan) - steps(a.plan);
  const withOwnGear = (plan) => {
    if (!ownGear?.gear.length || ownGear.gear.length > o.slots || o.buyGear === false) return null;
    const layout = ownGear.attach(plan.layout.map(({ gear, ...cell }) => cell));
    const own = {
      ...plan,
      layout,
      gear: ownGear.gear,
      spend: 0,
      gearReason: 'These are the beequips from your account.'
    };
    return { ...own, ...scoreHive({ ...own, blooms: o.blooms }, ctx.solverData) };
  };
  let best = null;
  let roomy = null; // the best plan with a replacement left to use
  // Another combo can still form over a locked one and take its bees. Such a plan loses to every other.
  const lockedSlots = o.current_hive.flatMap((b, i) => (b.locked ? [i] : []));
  const lockedCombos = matchCombos(o.current_hive, ctx.patterns).filter((c) =>
    c.cells.some((i) => o.current_hive[i].locked === c.id)
  );
  // A bee with `kept` can be in any slot.
  const keptKinds = o.current_hive.filter((b) => b.kept || b.locked).map(sameKind);
  const keepsBees = (layout) => {
    const kinds = layout.map(sameKind);
    return keptKinds.every((kind) => kinds.includes(kind) && kinds.splice(kinds.indexOf(kind), 1));
  };
  const keepsLocks = ({ layout, active }) =>
    (!keptKinds.length || keepsBees(layout)) &&
    lockedSlots.every((i) => sameKind(layout[i]) === sameKind(o.current_hive[i])) &&
    lockedCombos.every(({ id }) => active.some((c) => c.id === id));
  // Every plan is also tried with the user's own beequips. Otherwise only the unchanged hive would get their value.
  // Except while improving a plan: then only the kind of beequips it already has, which takes half the time.
  const consider = (base, like) => {
    const own = withOwnGear(base);
    const both = own ? (base.gear.length ? [base, own] : [own]) : [base];
    const same = like && both.filter((plan) => (plan === own) === (like.plan !== like.base));
    const [entry] = (same?.length ? same : both)
      .map((plan) => ({ base, plan, value: keepsLocks(plan) ? value(plan) : -Infinity }))
      .sort((a, b) => compare(b, a));
    // A plan with a bee for every locked beequip wins from every other, but the search doesn't go after it. Otherwise it
    // takes the first bee that can wear one, whatever that loses.
    const fewerLeft = (a, b) => (b.plan.gearLeft || 0) - (a.plan.gearLeft || 0);
    if (!best || (moreMet(entry, best) || fewerLeft(entry, best) || compare(entry, best)) > 0) best = entry;
    if (base.upgrade_plan.used.slot_changes < max && (!roomy || compare(entry, roomy) > 0)) roomy = entry;
    return entry;
  };
  const solve = (max_slot_changes, max_swaps) =>
    solveInBrowser({ ...o, upgrade: { ...o.upgrade, max_slot_changes, max_swaps } }, ctx);

  for (const plan of earlier) if (withinLimits(plan, o)) consider({ ...plan, slots: o.slots, budget: o.budget });
  const floor = best?.value ?? -Infinity; // allowing more never gives less than an earlier plan
  consider(solve(0, 0));
  if (empty) {
    consider(nearest);
    consider(ready);
    improve(upgradeGear(), true);
    return withoutWaste(upgradeGear().plan);
  }
  const asIs = from !== 'build' && consider(solve(0, swaps));
  const comboFirst = from === 'combo' || from === 'copies';
  if (from !== 'build' && !comboFirst) improve(asIs);
  // One bee at a time never gets to these combos when the replacements run out first.
  if (from !== 'build' && from !== 'hive') improve(asIs, false, true);
  if (from === 'hive' || comboFirst) return finish();

  const tried = [];
  for (const n of [0, 1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30].filter((n) => n < max).concat(max)) {
    tried.push(consider(solve(n, swaps)));
  }

  // Undo the replacements that don't pay off in the most promising plans.
  tried.sort((a, b) => compare(b, a));
  for (const start of new Set([tried[0], tried[1], tried.find((t) => t.plan.upgrade_plan.changes.length > 5)])) {
    if (!start || start.plan.upgrade_plan.changes.length > 15) continue;
    let current = start;
    for (const change of start.plan.upgrade_plan.changes) {
      const { changes, swaps: moves } = current.plan.upgrade_plan;
      const plan = finishUpgrade(
        o,
        ctx,
        start.base,
        changes.filter((c) => c !== change),
        moves.map((s) => [s.index, s.other])
      );
      const repeated = Object.keys(plan.counts).some((b) => ctx.metadata[b]?.rarity === 'Event' && plan.counts[b] > 1);
      if (repeated) continue;
      const next = consider(plan);
      if (compare(next, current) >= 0) current = next;
    }
  }
  improve(roomy || best); // without room it can still change mutations
  return finish();

  function finish() {
    keepGifted();
    return withoutWaste(upgradeGear().plan);
  }
  // Takes back replacements of gifted bees, the least useful first, while that costs no combo and little value.
  function keepGifted() {
    const least = Math.max(floor, best.value * (1 - slack));
    for (let next = best; slack && next;) {
      best = next;
      const { base, plan } = best;
      const { changes, swaps } = base.upgrade_plan;
      const pairs = swaps.map((s) => [s.index, s.other]);
      [next] = changes
        .filter((c) => isReplacement(o.current_hive, c) && o.current_hive[c.index].gifted !== false)
        .map((change) =>
          consider(
            finishUpgrade(
              o,
              ctx,
              base,
              changes.filter((c) => c !== change),
              pairs
            )
          )
        )
        .filter(
          (entry) =>
            entry.value >= least &&
            (entry.plan.gearLeft || 0) <= (plan.gearLeft || 0) &&
            plan.active.every(({ id }) => entry.plan.active.some((c) => c.id === id))
        )
        .sort((a, b) => compare(b, a));
    }
  }

  // The search copies bees from ready-made builds and picks which kind of bee to replace, not which one.
  function withoutWaste(plan) {
    return withFewestReplacements(withGifted(withoutSpareMutations(plan)));
  }
  // The plan with other gifts or mutations on its bees, and the steps to it.
  function remade(plan, layout, changes, swaps) {
    const active = matchCombos(layout, ctx.patterns);
    const used = usedBy(o.current_hive, changes, swaps, ctx.metadata);
    const next = { ...plan, layout, active, upgrade_plan: { ...plan.upgrade_plan, changes, swaps, used } };
    return { ...next, ...scoreHive({ ...next, blooms: o.blooms }, ctx.solverData) };
  }

  // Drops the new mutations that no combo or beequip needs.
  function withoutSpareMutations(plan) {
    const { changes, swaps } = plan.upgrade_plan;
    const origin = [...plan.layout.keys()]; // where the bee in each slot of the plan comes from
    for (const { index, other } of swaps) [origin[index], origin[other]] = [origin[other], origin[index]];
    const needed = new Set();
    for (const { id, cells } of plan.active)
      if (ctx.patterns.find((p) => p.id === id).mutation) for (const i of cells) needed.add(i);
    const spare = new Map(); // slot in the hive -> the mutation the bee there already has
    const layout = plan.layout.map((b, i) => {
      const from = origin[i];
      const change = changes.find((c) => c.index === from);
      if (!b.mutation || needed.has(i) || !(change || filled.has(from))) return b;
      if (ctx.beequips?.items[plan.gear[b.gear]?.item]?.mutation) return b;
      const old = o.current_hive[from];
      const mutation = (change && !isReplacement(o.current_hive, change) && old.mutation) || null;
      spare.set(from, mutation);
      return { ...b, mutation };
    });
    if (!spare.size) return plan;
    const rest = changes
      .map((c) => (spare.has(c.index) ? { ...c, mutation: spare.get(c.index) } : c))
      .filter((c) => !spare.has(c.index) || isReplacement(o.current_hive, c));
    const next = remade(plan, layout, rest, swaps);
    return value(next) >= value(plan) ? next : plan;
  }

  // Replaces an ungifted bee instead of a gifted one of the same kind, if there are swaps left to move the gifted one.
  function withGifted(plan) {
    const kept = new Set(o.current_hive.filter(keptBee).map(sameKind));
    const ids = (active) => active.map((c) => c.id).join();
    const left = plan.layout.map(sameKind);
    const lost = o.current_hive.filter((b) => {
      const k = left.indexOf(sameKind(b));
      if (k >= 0) left.splice(k, 1);
      return k < 0 && b.gifted !== false;
    });
    for (const { bee, mutation } of lost) {
      let best = null;
      plan.layout.forEach((b, i) => {
        if (b.bee !== bee || b.gifted !== false || kept.has(sameKind(b))) return;
        if (b.mutation && b.mutation !== mutation) return;
        const layout = plan.layout.with(i, { ...b, gifted: true, mutation: mutation || null });
        const steps = hiveSteps(o.current_hive, layout);
        const swaps = steps.filter((s) => s.swap);
        if (swaps.length > o.upgrade.max_swaps || (best && steps.length >= best.steps)) return;
        const next = remade(
          plan,
          layout,
          steps.filter((s) => !s.swap),
          swaps
        );
        const more = next.upgrade_plan.used.slot_changes > plan.upgrade_plan.used.slot_changes;
        if (!more && ids(next.active) === ids(plan.active)) best = { plan: next, steps: steps.length };
      });
      if (best) ({ plan } = best);
    }
    return plan;
  }

  // A plan can replace a bee in one slot and add the same bee in another. Moving it instead saves a replacement.
  function withFewestReplacements(plan) {
    const steps = hiveSteps(o.current_hive, plan.layout);
    const swaps = steps.filter((s) => s.swap);
    const changes = steps.filter((s) => !s.swap);
    const used = usedBy(o.current_hive, changes, swaps, ctx.metadata);
    if (used.slot_changes >= plan.upgrade_plan.used.slot_changes || used.swaps > o.upgrade.max_swaps) return plan;
    return { ...plan, upgrade_plan: { ...plan.upgrade_plan, changes, swaps, used } };
  }

  // Drops the new mutations that turned out to do nothing, then spends what is left of the budget on better numbers for
  // the beequips of the best plan.
  function upgradeGear() {
    for (const change of best.base.upgrade_plan.changes) {
      const { changes, swaps } = best.base.upgrade_plan;
      if (isReplacement(o.current_hive, change) || !changes.includes(change)) continue;
      const rest = changes.filter((c) => c !== change);
      const pairs = swaps.map((s) => [s.index, s.other]);
      const plan = finishUpgrade(o, ctx, best.base, rest, pairs);
      if (plan.active.length >= best.plan.active.length) consider(plan);
    }
    const { changes, swaps } = best.base.upgrade_plan;
    const pairs = swaps.map((s) => [s.index, s.other]);
    consider(finishUpgrade(o, ctx, best.base, changes, pairs, false, true));
    return best;
  }

  // The plans above only work towards the precomputed build. This takes the best one with room and replaces one more
  // bee at a time while that helps: with a bee the goal wants more of, or with the bees a combo still needs.
  function improve(current, keepGear, comboFirst) {
    const { bees, combos } = goalScores(ctx.solverData, current.plan.profile, current.plan.mode);
    const rarity = (bee) => ctx.metadata[bee]?.rarity;
    const copy = (bee, n) => bees[bee]?.[Math.min(n, bees[bee].length - 1)] || 0; // points of the copy after n others
    const removed = new Set(
      o.current_hive.filter((b) => b.editedFrom && b.editedFrom !== b.bee).map((b) => b.editedFrom)
    );
    let tied = false; // the last round only added points, so more bees won't add honey now either
    let spare = null; // the bees in the hive, the one it loses the least without first
    for (let round = 0; round < 10; round++) {
      const { base, plan } = current;
      const onlyCombos = comboFirst && !round;
      let next = onlyCombos ? null : current;
      // Otherwise the combo that takes the most replacements would win, and leave none for the rest.
      const perBee = (entry) => (entry.value - current.value) / Math.max(1, entry.base.upgrade_plan.used.slot_changes);
      const attempt = (candidate) => {
        const entry = consider(candidate, current);
        const gain = () => moreMet(entry, next) || (onlyCombos ? perBee(entry) - perBee(next) : compare(entry, next));
        if (!next || gain() > 0) next = entry;
      };
      const { changes, swaps: moves, used } = base.upgrade_plan;
      const room = max - used.slot_changes;
      const grid = startingGrid(o.current_hive);
      const origin = [...grid.keys()]; // where the bee in each slot of the plan comes from
      for (const { index, to_bee: bee, gifted, mutation } of changes) grid[index] = { bee, gifted, mutation };
      for (const { index, other } of moves) [origin[index], origin[other]] = [origin[other], origin[index]];
      const counts = countBees(grid);

      if (!spare) {
        const without = [];
        for (const bee of Object.keys(counts)) {
          const layout = plan.layout.slice();
          layout.splice(
            layout.findIndex((c) => c.bee === bee),
            1
          );
          without.push({ bee, value: value({ ...plan, layout, counts: countBees(layout) }) });
        }
        spare = without.sort((a, b) => b.value - a.value).map((s) => s.bee);
      }

      const canAdd = (bee, from) =>
        !removed.has(bee) &&
        (used.by_rarity[rarity(bee)] || 0) < (o.upgrade.by_rarity?.[rarity(bee)] ?? Infinity) &&
        (rarity(bee) !== 'Event' || !counts[bee] || from === bee) &&
        (bee !== 'Digital' || o.digital);
      const comboOf = new Map(plan.active.flatMap((c) => c.cells.map((i) => [origin[i], c.id])));
      const changed = new Set(changes.map((c) => c.index));
      // Slots to give up for something worth this many points. The honey estimate doesn't see what every bee
      // does, so points have to agree. Event bees are hard to get back, so they have to be worth far less.
      const loss = (i) => copy(grid[i].bee, counts[grid[i].bee] - 1) + (combos[comboOf.get(i)] || 0);
      const slotsFor = (points, needs = {}) =>
        spare.flatMap((bee) => {
          if (!(counts[bee] > (needs[bee] || 0))) return [];
          const slots = [...grid.keys()].filter((i) => grid[i].bee === bee && !keptBee(grid[i]) && !changed.has(i));
          const index = slots.find((i) => !comboOf.has(i)) ?? slots[0];
          return index !== undefined && loss(index) < points * (rarity(bee) === 'Event' ? 0.5 : 1) ? [index] : [];
        });

      const wanted = Object.keys(bees)
        .filter((bee) => canAdd(bee))
        .sort((a, b) => copy(b, counts[b] || 0) - copy(a, counts[a] || 0));
      for (const bee of onlyCombos || !room || tied ? [] : wanted.slice(0, 4)) {
        const slots = slotsFor(copy(bee, counts[bee] || 0)).filter((i) => grid[i].bee !== bee);
        for (const index of slots.slice(0, 3)) {
          const change = { index, from_bee: grid[index].bee, to_bee: bee, gifted: true, mutation: null };
          const pairs = moves.map((s) => [s.index, s.other]);
          attempt(finishUpgrade(o, ctx, base, [...changes, change], pairs, false, keepGear));
        }
      }

      const short = [];
      for (const p of ctx.patterns) {
        if (!(combos[p.id] > 0) || plan.active.some((c) => c.id === p.id)) continue;
        // It can take its bees from other combos. If it or the other one is set to Always, a copy of its own lets both stay.
        const shares = [...comboOf].some(
          ([i, id]) =>
            (from === 'copies' || always.includes(id) || always.includes(p.id)) &&
            p.slots.some(({ bee }) => grid[i].bee === bee)
        );
        for (const own of shares ? [false, true] : [false]) {
          const free = new Set([...grid.keys()].filter((i) => !own || !comboOf.has(i)));
          const missing = p.slots.filter((slot) => {
            const i = [...free].find(
              (i) =>
                grid[i].bee === slot.bee &&
                (!slot.gifted || grid[i].gifted) &&
                (!p.mutation || grid[i].mutation === p.mutation)
            );
            return i === undefined || !free.delete(i);
          });
          if (!missing.length) continue;
          // A bee that only lacks the gift or mutation keeps its slot. The others take the slots worth the least.
          let points = combos[p.id];
          const broken = new Set(); // combos that lose a bee to this one
          const add = missing.map(({ bee, gifted }) => {
            const cost = (i) => (gifted && !grid[i].gifted ? 2 : 0) + (comboOf.has(i) ? 1 : 0);
            const [index] = [...free]
              .filter((i) => grid[i].bee === bee && !keptBee(grid[i]))
              .sort((a, b) => cost(a) - cost(b));
            if (index !== undefined) {
              free.delete(index);
              if (comboOf.has(index)) broken.add(comboOf.get(index));
            } else points += copy(bee, counts[bee] || 0);
            return { index, bee, gifted: gifted || (grid[index]?.gifted ?? true), mutation: p.mutation || null };
          });
          for (const id of broken) points -= combos[id] || 0;
          const added = add.filter((a) => a.index === undefined || a.gifted !== grid[a.index].gifted);
          if (points <= 0 || added.length > room) continue;
          if (!added.every(({ index, bee }) => canAdd(bee, grid[index]?.bee))) continue;
          const open = add.filter((a) => a.index === undefined);
          const slots = slotsFor(points, countBees(p.slots));
          for (const a of open) {
            a.index = slots.find((i) => loss(i) < points && !add.some((b) => b.index === i));
            if (a.index !== undefined) points -= loss(a.index); // together they have to be worth less too
          }
          if (add.every((a) => a.index !== undefined)) short.push({ id: p.id, add, added: added.length });
        }
      }
      short.sort((a, b) => combos[b.id] - combos[a.id]);
      // How many to try that need no new bee, one, or more. In the first round of 'combo' only the last.
      const tries = onlyCombos ? [0, 0, 24] : [4, tied ? 0 : 12, tied ? 0 : 6];
      const first = changes.map(({ index, to_bee: bee, gifted, mutation }) => ({ index, bee, gifted, mutation }));
      for (const { id, add, added } of short) {
        const group = Math.min(added, 2);
        if (!tries[group]) continue;
        const upgrade = { ...o.upgrade, max_slot_changes: used.slot_changes + added };
        const kept = first.filter((c) => !add.some((a) => a.index === c.index));
        const plan = solveUpgradeStatic({ ...o, upgrade }, ctx, [...kept, ...add]);
        if (!plan.active.some((c) => c.id === id)) continue; // not enough swaps
        tries[group]--;
        const { changes: all, swaps } = plan.upgrade_plan;
        const pairs = swaps.map((s) => [s.index, s.other]);
        attempt(keepGear ? finishUpgrade(o, ctx, base, all, pairs, false, true) : plan);
      }
      // A new bee without a combo has to beat one more of the bees the hive has the most of.
      if (next === current)
        for (const change of changes) {
          const { index, from_bee, to_bee } = change;
          if (counts[to_bee] >= 5 || comboOf.has(index) || !isReplacement(o.current_hive, change)) continue;
          for (const bee of Object.keys(counts).filter((b) => counts[b] >= 5 && canAdd(b))) {
            const rest = changes.filter((c) => c !== change);
            const other = { index, from_bee, to_bee: bee, gifted: true, mutation: null };
            const pairs = moves.map((m) => [m.index, m.other]);
            attempt(
              finishUpgrade(
                o,
                ctx,
                base,
                isReplacement(o.current_hive, other) ? [...rest, other] : rest,
                pairs,
                false,
                keepGear
              )
            );
          }
        }
      if (!next || next === current) return;
      tied = next.value === current.value;
      current = next;
    }
  }
}

// Support alts take over some of a blue hive's Tadpole, Fuzzy and Tabby work, which frees
// slots for Diamond and Buoyant. The limits come from scenario.ALT_RULES.
function adaptToAlts(layout, alts, rules, patterns) {
  const count = (k) => Math.max(0, Math.round(Number(alts[k]) || 0));
  const tadpoles = count('tadpole');
  const fuzzy = Object.entries(rules.fuzzyWeights).reduce((sum, [k, w]) => sum + w * count(k), 0);
  if (!tadpoles && !fuzzy) return layout;
  const next = layout.slice();
  const inCombo = new Set(matchCombos(layout, patterns).flatMap((c) => c.cells));
  const had = countBees(layout);
  let diamonds = tadpoles ? rules.maxDiamonds - (had.Diamond || 0) : 0;
  const replace = (bee, n) => {
    for (let i = next.length - 1; i >= 0 && n > 0; i--) {
      if (next[i].bee !== bee || inCombo.has(i)) continue;
      next[i] = { ...next[i], bee: diamonds-- > 0 ? 'Diamond' : 'Buoyant', gifted: true, mutation: null };
      n--;
    }
  };
  const trim = Math.min(rules.maxTrim, Math.round(tadpoles * rules.trimPerTadpole));
  replace('Tadpole', Math.min(trim, (had.Tadpole || 0) - rules.minTadpoles));
  if ((rules.fuzzyOverlap * fuzzy) / (1 + fuzzy) > rules.dropFuzzyAt) replace('Fuzzy', 1);
  if (tadpoles >= rules.dropTabbyAt) replace('Tabby', 1);
  return next;
}

export function solveInBrowser(o, ctx) {
  if (o.current_hive && Array.isArray(o.current_hive) && o.current_hive.length) {
    return solveUpgradeStatic(o, ctx);
  }
  const { rows, patterns, metadata, solverData } = ctx;
  const profile = o.profile || 'red';
  const mode = o.mode || 'boost';
  const targetSlots = o.slots ?? 13;
  const targetBudget = Number(o.budget) || 0;
  const targetSize = Math.max(1, Math.min(50, Math.round(Number(o.size) || 50)));

  // Pick closest precomputed optimal template for (profile, mode, slots, budget)
  const matching = rows.filter((r) => r.profile === profile && r.mode === mode);
  const pool = matching.length ? matching : rows.filter((r) => r.profile === profile);
  // The catalog contains 13- and 15-slot variants, including zero-spend
  // baselines. With no gear slots, choose the baseline roster too.
  const referenceBudget = targetSlots ? targetBudget : 0;
  const affordable = pool.filter((r) => r.budget <= referenceBudget);
  const eligible = affordable.filter((r) => r.slots <= targetSlots);
  const base =
    (eligible.length ? eligible : affordable.length ? affordable : pool)
      .slice()
      .sort(
        (a, b) =>
          Math.abs(a.budget - referenceBudget) - Math.abs(b.budget - referenceBudget) ||
          Math.abs(a.slots - targetSlots) - Math.abs(b.slots - targetSlots) ||
          b.points - a.points
      )[0] || rows[0];

  let layout = base.layout.slice(0, targetSize).map((b, i) => ({
    ...b,
    c: (i % 5) + 1,
    r: Math.floor(i / 5) + 1
  }));
  while (layout.length < targetSize) {
    const i = layout.length;
    const fillBee = profile === 'blue' ? 'Buoyant' : profile === 'white' ? 'Vector' : 'Spicy';
    layout.push({
      c: (i % 5) + 1,
      r: Math.floor(i / 5) + 1,
      bee: fillBee,
      gifted: profile !== 'early',
      mutation: null
    });
  }

  // Enforce Digital Bee toggle
  if (!o.digital || profile === 'early') {
    const fillBee = profile === 'blue' ? 'Buoyant' : profile === 'white' ? 'Vector' : 'Spicy';
    layout = layout.map((cell) => (cell.bee === 'Digital' ? { ...cell, bee: fillBee } : cell));
  }

  if (profile === 'blue' && o.alts) layout = adaptToAlts(layout, o.alts, solverData.altRules, patterns);

  if (profile !== 'early' && o.blooms?.perMinute > 0) {
    const refined = refineLayout(
      layout,
      patterns,
      metadata,
      comboWeights(solverData, profile, mode, o.blooms),
      firstCopy(goalScores(solverData, profile, mode).bees)
    );
    // Only for Flower Power. Without it the build's own bees make more honey.
    if (matchCombos(refined, patterns).some((c) => c.id === FLOWER_POWER)) layout = refined;
  }

  // Trim gear to requested slot & budget caps
  const { layout: gearedLayout, gear, spend } = fitGear(layout, base, targetSlots, targetBudget);
  const active = matchCombos(gearedLayout, patterns);
  const counts = countBees(gearedLayout);
  const drives = driveStats(o.drives);

  return {
    ...base,
    amulets: o.amulets || [],
    alts: o.alts || {},
    blooms: o.blooms || { perMinute: 0, burst: 1, collection: 0.8, policy: 'auto' },
    badges: o.badges || {},
    equipment: o.equipment || {},
    profile,
    mode,
    pickup: o.pickup ?? base.pickup,
    slots: targetSlots,
    budget: targetBudget,
    size: targetSize,
    level: o.level ?? base.level,
    stage: profile === 'early' ? o.stage || 'established' : null,
    digital_available: Boolean(o.digital && profile !== 'early'),
    drives,
    spend,
    counts,
    layout: gearedLayout,
    gear,
    active,
    ...scoreHive({ layout: gearedLayout, active, gear, profile, mode, blooms: o.blooms, drives }, solverData),
    solver_runtime: 'browser-static'
  };
}
