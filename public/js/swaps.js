// Combo matching and the slot-swapper planner. Runs in the browser and in Node (tests).

const fits = (b, slot, mutation) =>
  !!b && b.bee === slot.bee && (!slot.gifted || b.gifted !== false) && (!mutation || b.mutation === mutation);

// Combos are checked in list order and a bee counts toward one combo only.
function matchCombos(grid, patterns) {
  const taken = new Set();
  const active = [];
  for (const p of patterns) {
    const cells = p.places.find((ids) => ids.every((i, j) => !taken.has(i) && fits(grid[i], p.slots[j], p.mutation)));
    if (!cells) continue;
    cells.forEach((i) => taken.add(i));
    active.push({ id: p.id, name: p.name, color: p.color, effect: p.effect, cells });
  }
  return active;
}

const BEAM = 10; // states kept per depth
const TRIES = 40; // placements expanded per state
const PER_COMBO = 3; // placements per combo per state, so one combo can't fill all tries
const MUST = 1e9; // points on top for combos that have to be in the plan

// Rearranges the bees already in the hive with at most maxSwaps swaps to maximize combo value.
// weights: combo id -> value; combos without a weight are kept when possible but never chased.
// Bees with `locked` stay in their slot, and when it names a combo, that combo stays too.
// anyMutation: bees that aren't locked count as having the mutation a combo needs.
function planSwaps(layout, patterns, maxSwaps, weights = {}, anyMutation = false) {
  const fixed = new Set(layout.flatMap((b, i) => (b.locked ? [i] : [])));
  const kept = new Set(layout.map((b) => b.locked));
  const value = (id) => (weights[id] || 0) + (kept.has(id) ? MUST : 0) + 0.01;
  const kind = (b) => sameKind(b) + (b.locked ? '|locked' : '');
  // This runs hundreds of times per plan. So bees are numbers here, what fits where is looked up, and combos the hive
  // doesn't have the bees for are left out, because swaps never change which bees there are.
  const kinds = new Map(layout.map((b) => [kind(b), b]));
  const numbers = [...kinds.keys()];
  const combos = patterns
    .filter((p) => hasRosterFor(layout, p, !anyMutation))
    .map((p) => ({
      ...p,
      slots: p.slots.map((slot) =>
        [...kinds.values()].map((b) => fits(b, slot, anyMutation && !b.locked ? null : p.mutation))
      )
    }));
  const state = (grid, swaps, locked) => {
    const taken = new Set();
    const activeIds = new Set();
    let score = 0;
    for (const p of combos) {
      const cells = p.places.find((ids) => ids.every((i, j) => p.slots[j][grid[i]] && !taken.has(i)));
      if (!cells) continue;
      for (const i of cells) taken.add(i);
      activeIds.add(p.id);
      score += value(p.id);
    }
    return { grid, swaps, locked, activeIds, inCombo: taken, score };
  };
  const better = (a, b) =>
    a.score > b.score + 1e-9 || (Math.abs(a.score - b.score) <= 1e-9 && a.swaps.length < b.swaps.length);

  function place(s, cand) {
    const grid = s.grid.slice();
    const swaps = s.swaps.slice();
    const locked = new Set(s.locked);
    const target = new Map(cand.ids.map((i, j) => [i, cand.p.slots[j]]));
    for (let j = 0; j < cand.ids.length; j++) {
      const x = cand.ids[j];
      const slot = cand.p.slots[j];
      locked.add(x);
      if (slot[grid[x]]) continue;
      if (swaps.length >= maxSwaps) return null;
      // Two misplaced bees inside the pattern can be fixed by one swap.
      let donor = -1,
        bestRank = -1;
      for (let y = 0; y < grid.length; y++) {
        if (locked.has(y) || fixed.has(y) || !slot[grid[y]]) continue;
        const other = target.get(y);
        if (other?.[grid[y]]) continue;
        const rank = other?.[grid[x]] ? 3 : other ? 2 : s.inCombo.has(y) ? 0 : 1;
        if (rank > bestRank) {
          donor = y;
          bestRank = rank;
        }
        if (rank === 3) break;
      }
      if (donor < 0) return null;
      [grid[x], grid[donor]] = [grid[donor], grid[x]];
      swaps.push([x, donor]);
    }
    return { grid, swaps, locked };
  }

  const start = state(
    layout.map((b) => numbers.indexOf(kind(b))),
    [],
    new Set()
  );
  let best = start;
  let beam = maxSwaps > 0 ? [start] : [];
  while (beam.length) {
    const next = new Map();
    for (const s of beam) {
      const left = maxSwaps - s.swaps.length;
      const cands = [];
      for (const p of combos) {
        if (s.activeIds.has(p.id) || !(value(p.id) > 0.01)) continue;
        for (const ids of p.places) {
          if (ids.some((i) => i >= s.grid.length || s.locked.has(i))) continue;
          if (fixed.size && ids.some((i, j) => fixed.has(i) && !p.slots[j][s.grid[i]])) continue;
          let need = 0;
          for (let j = 0; j < ids.length && need <= 2 * left; j++) if (!p.slots[j][s.grid[ids[j]]]) need++;
          if (need && need <= 2 * left) cands.push({ p, ids, key: value(p.id) / need });
        }
      }
      cands.sort((a, b) => b.key - a.key);
      const perCombo = {};
      let tried = 0;
      for (const c of cands) {
        if (tried >= TRIES) break;
        if ((perCombo[c.p.id] = (perCombo[c.p.id] || 0) + 1) > PER_COMBO) continue;
        const t = place(s, c);
        if (!t) continue;
        tried++;
        // The same hive has the same score, so then only fewer swaps are better.
        const key = t.grid.join();
        const same = next.get(key);
        if (!same || t.swaps.length < same.swaps.length) next.set(key, state(t.grid, t.swaps, t.locked));
      }
    }
    beam = [...next.values()].sort((a, b) => (better(a, b) ? -1 : better(b, a) ? 1 : 0)).slice(0, BEAM);
    for (const t of beam) if (better(t, best)) best = t;
  }
  const grid = layout.slice();
  for (const [x, y] of best.swaps) [grid[x], grid[y]] = [grid[y], grid[x]];
  return {
    before: matchCombos(layout, patterns),
    after: matchCombos(grid, patterns),
    layout: grid,
    swaps: best.swaps,
    score: best.score
  };
}

// Check if grid's roster has enough copies of each bee (and optionally mutation) for pattern p.
function hasRosterFor(grid, p, checkMutation) {
  if (!p.places.some((ids) => ids.every((i) => i < grid.length))) return false;
  const needTotal = {},
    needGifted = {};
  for (const s of p.slots) {
    needTotal[s.bee] = (needTotal[s.bee] || 0) + 1;
    if (s.gifted) needGifted[s.bee] = (needGifted[s.bee] || 0) + 1;
  }
  const haveTotal = {},
    haveGifted = {};
  for (const b of grid) {
    if (!b || !needTotal[b.bee]) continue;
    if (checkMutation && p.mutation && b.mutation !== p.mutation) continue;
    haveTotal[b.bee] = (haveTotal[b.bee] || 0) + 1;
    if (b.gifted !== false) haveGifted[b.bee] = (haveGifted[b.bee] || 0) + 1;
  }
  for (const bee of Object.keys(needTotal)) {
    if ((haveTotal[bee] || 0) < needTotal[bee] || (haveGifted[bee] || 0) < (needGifted[bee] || 0)) return false;
  }
  return true;
}

// All combos whose bee/gifted roster requirements are met by grid.
// ready = true if required mutations are already present on enough matching bees.
function rosterCombos(grid, patterns) {
  const out = [];
  for (const p of patterns) {
    if (!hasRosterFor(grid, p, false)) continue;
    out.push({ pattern: p, ready: hasRosterFor(grid, p, true) });
  }
  return out;
}

// Rearrange layout (pure swaps, optionally applying p.mutation if allowMutate) so targetId activates,
// preserving as much existing combo value as possible.
function swapComboIn(layout, patterns, targetId, weights = {}, allowMutate = false) {
  const p = patterns.find((x) => x.id === targetId);
  if (!p || !hasRosterFor(layout, p, !allowMutate)) return null;
  const active = matchCombos(layout, patterns);
  if (active.some((c) => c.id === targetId)) return { layout: layout.map((b) => ({ ...b })), active, swaps: [] };
  const cellWeight = new Map();
  for (const c of active) {
    const w = (weights[c.id] || 0) + 0.5;
    for (const i of c.cells) cellWeight.set(i, w);
  }
  const needMut = Boolean(p.mutation && !hasRosterFor(layout, p, true));
  const slotFits = (b, slot, strictMut) =>
    !!b &&
    b.bee === slot.bee &&
    (!slot.gifted || b.gifted !== false) &&
    (!strictMut || !p.mutation || b.mutation === p.mutation);
  const tryPlace = (ids) => {
    if (ids.some((i) => i >= layout.length)) return null;
    const grid = layout.map((b) => ({ ...b }));
    const swaps = [];
    const locked = new Set();
    const target = new Map(ids.map((i, j) => [i, p.slots[j]]));
    for (let j = 0; j < ids.length; j++) {
      const x = ids[j],
        slot = p.slots[j];
      locked.add(x);
      if (slotFits(grid[x], slot, !needMut)) {
        if (needMut && p.mutation && grid[x].mutation !== p.mutation) grid[x] = { ...grid[x], mutation: p.mutation };
        continue;
      }
      let donor = -1,
        bestRank = -1;
      for (let y = 0; y < grid.length; y++) {
        if (locked.has(y) || !slotFits(grid[y], slot, !needMut)) continue;
        const other = target.get(y);
        if (other && slotFits(grid[y], other, !needMut)) continue;
        const mutBonus = p.mutation && grid[y].mutation === p.mutation ? 4 : 0;
        const rank =
          mutBonus + (other && slotFits(grid[x], other, !needMut) ? 3 : other ? 2 : cellWeight.has(y) ? 0 : 1);
        if (rank > bestRank) {
          donor = y;
          bestRank = rank;
        }
      }
      if (donor < 0) return null;
      [grid[x], grid[donor]] = [grid[donor], grid[x]];
      swaps.push([x, donor]);
      if (needMut && p.mutation && grid[x].mutation !== p.mutation) grid[x] = { ...grid[x], mutation: p.mutation };
    }
    const nextActive = matchCombos(grid, patterns);
    if (!nextActive.some((c) => c.id === targetId)) return null;
    const score = nextActive.reduce((s, c) => s + (weights[c.id] || 0) + 0.01, 0);
    return { layout: grid, active: nextActive, swaps, score };
  };

  let best = null;
  const ranked = p.places
    .filter((ids) => ids.every((i) => i < layout.length))
    .map((ids) => {
      let overlap = 0,
        miss = 0;
      ids.forEach((i, j) => {
        overlap += cellWeight.get(i) || 0;
        if (!slotFits(layout[i], p.slots[j], !needMut)) miss++;
      });
      return { ids, cost: overlap * 10 + miss };
    })
    .sort((a, b) => a.cost - b.cost);
  for (const { ids } of ranked.slice(0, 24)) {
    const res = tryPlace(ids);
    if (!res) continue;
    if (
      !best ||
      res.score > best.score + 1e-9 ||
      (Math.abs(res.score - best.score) <= 1e-9 && res.swaps.length < best.swaps.length)
    ) {
      best = res;
    }
  }
  return best;
}

// Deactivate removeId with a minimal swap and optionally pack another combo in its place.
function swapComboOut(layout, patterns, removeId, weights = {}) {
  const active = matchCombos(layout, patterns);
  const target = active.find((c) => c.id === removeId);
  if (!target) return null;
  const inOther = new Set(active.filter((c) => c.id !== removeId).flatMap((c) => c.cells));
  let best = null;
  for (const i of target.cells) {
    for (let j = 0; j < layout.length; j++) {
      if (target.cells.includes(j) || inOther.has(j) || layout[i].bee === layout[j].bee) continue;
      if (layout[i].locked || layout[j].locked) continue;
      const grid = layout.map((b) => ({ ...b }));
      [grid[i], grid[j]] = [grid[j], grid[i]];
      const nextActive = matchCombos(grid, patterns);
      if (nextActive.some((c) => c.id === removeId)) continue;
      const score = nextActive.reduce((s, c) => s + (weights[c.id] || 0) + 0.01, 0);
      if (!best || score > best.score + 1e-9) best = { layout: grid, active: nextActive, swaps: [[i, j]], score };
    }
  }
  return best;
}

// Whether a step gives the slot another bee, or gifts the one in it. A new mutation alone doesn't count, because the game
// lets you roll for the one you want. hive: the one the steps start from.
const isReplacement = (hive, { index, to_bee, gifted }) =>
  hive[index].bee !== to_bee || (hive[index].gifted !== false) !== (gifted !== false);

// The steps that can be done right now, in any order: the others need a swap before them.
function nextSteps(steps) {
  const moved = new Set();
  return steps.filter(({ swap, index, other }) => {
    if (!swap) return true;
    const ready = !moved.has(index) && !moved.has(other);
    moved.add(index).add(other);
    return ready;
  });
}

// Does one of those steps. Gives the hive after it and the steps that are left.
// A new bee still has to get its mutation, so that becomes a step of its own.
function takeStep(hive, steps, step) {
  const { swap, index, other } = step;
  const grid = [...hive];
  if (swap) {
    [grid[index], grid[other]] = [grid[other], grid[index]];
    const moved = { [index]: other, [other]: index };
    const left = steps.filter((s) => s !== step);
    return { hive: grid, steps: left.map((s) => (s.swap ? s : { ...s, index: moved[s.index] ?? s.index })) };
  }
  const { to_bee: bee, gifted } = step;
  const mutate = step.mutation && isReplacement(hive, step);
  grid[index] = { bee, gifted, mutation: mutate ? null : step.mutation };
  return { hive: grid, steps: steps.flatMap((s) => (s !== step ? s : mutate ? { ...s, from_bee: bee } : [])) };
}

// Whether a hive edited since the plan was made still gets there with no more replacements and steps than before.
// So doing a step of the plan is fine, and so is changing a bee that the plan replaces anyway.
function followsPlan(before, now, plan) {
  const cost = (hive) => {
    const steps = hiveSteps(hive, plan);
    return [steps.length, steps.filter((s) => !s.swap && isReplacement(hive, s)).length];
  };
  const most = cost(before);
  return cost(now).every((n, i) => n <= most[i]);
}

// Bees that are the same in this way are interchangeable.
const sameKind = (b) => [b.bee, b.gifted !== false, b.mutation || ''].join('|');

// The steps that turn one hive into another of the same size: replacements first, then swaps in order.
// known: steps from the optimizer, kept when they lead to the same hive and aren't longer.
function hiveSteps(from, to, known = []) {
  const kind = sameKind;
  const grid = from.map((b) => ({ ...b }));
  const goal = to.map(kind);
  const extra = {}; // kind -> how many more the hive has than it needs
  for (const b of grid) extra[kind(b)] = (extra[kind(b)] || 0) + 1;
  for (const k of goal) extra[k] = (extra[k] || 0) - 1;
  const wrong = (i) => kind(grid[i]) !== goal[i];

  const steps = [];
  const remutes = (i, j) => !isReplacement(grid, { index: i, to_bee: to[j].bee, gifted: to[j].gifted });
  // Bees that only need another mutation go first, because those are free. Then replace in the right slot if possible.
  for (const allowed of [
    (i, j) => i === j && remutes(i, j),
    remutes,
    (i, j) => i === j,
    (i, j) => grid[i].bee === to[j].bee,
    () => true
  ])
    for (let i = 0; i < grid.length; i++) {
      if (!wrong(i) || extra[kind(grid[i])] <= 0) continue;
      const j = to.findIndex((_, j) => extra[goal[j]] < 0 && allowed(i, j));
      if (j < 0) continue;
      const { bee, gifted, mutation } = to[j];
      extra[kind(grid[i])]--;
      extra[goal[j]]++;
      steps.push({
        index: i,
        from_bee: grid[i].bee,
        to_bee: bee,
        gifted: gifted !== false,
        mutation: mutation || null
      });
      grid[i] = { bee, gifted, mutation };
    }

  // Slots that want each other's bees form loops, and a loop of n slots takes n - 1 swaps.
  // Settling the shortest loops first keeps the total low.
  const shortestLoop = () => {
    let best = null;
    for (let start = 0; start < grid.length && best?.length !== 2; start++) {
      if (!wrong(start)) continue;
      const seen = new Set([start]);
      let paths = [[start]];
      while (paths.length && !(best && paths[0].length >= best.length)) {
        const next = [];
        for (const path of paths) {
          const wants = goal[path.at(-1)];
          if (wants === kind(grid[start])) {
            best = path;
            break;
          }
          for (let j = 0; j < grid.length; j++) {
            if (seen.has(j) || !wrong(j) || kind(grid[j]) !== wants) continue;
            seen.add(j);
            next.push([...path, j]);
          }
        }
        paths = next;
      }
    }
    return best;
  };
  for (let loop = shortestLoop(); loop; loop = shortestLoop())
    for (let k = 1; k < loop.length; k++) {
      const [index, other] = [loop[k - 1], loop[k]];
      steps.push({ swap: true, index, other, from_bee: grid[index].bee, to_bee: grid[other].bee });
      [grid[index], grid[other]] = [grid[other], grid[index]];
    }

  const replay = from.map((b) => ({ ...b }));
  for (const s of known)
    if (s.swap) [replay[s.index], replay[s.other]] = [replay[s.other], replay[s.index]];
    else replay[s.index] = { bee: s.to_bee, gifted: s.gifted, mutation: s.mutation };
  return known.length <= steps.length && replay.every((b, i) => kind(b) === goal[i]) ? known : steps;
}

// For each step, the slots its bees are in once all the steps are done, in the order of from_bee and to_bee. Later swaps can move them again.
function stepEnds(steps, size) {
  const end = [...Array(size).keys()];
  return steps
    .toReversed()
    .map(({ swap, index, other }) => {
      if (!swap) return [end[index]];
      const ends = [end[other], end[index]];
      [end[index], end[other]] = [end[other], end[index]];
      return ends;
    })
    .reverse();
}

// The most valuable combos the bees in a hive can make together: the new mutations that takes, by slot in this hive, and
// then the swaps. want: ids that go before all others, the last one first; skip: ids not to go for.
function arrangeCombos(layout, patterns, maxSwaps, weights, { want = [], skip = [] } = {}) {
  const worth = { ...weights };
  for (const id of skip) worth[id] = -1; // less than nothing, so it isn't made by accident either
  want.forEach((id, k) => (worth[id] = 100 * 2 ** k));
  const { swaps } = planSwaps(layout, patterns, maxSwaps, worth, true);
  const grid = layout.map((b, i) => ({ ...b, from: i }));
  for (const [x, y] of swaps) [grid[x], grid[y]] = [grid[y], grid[x]];
  const mutation = Object.fromEntries(patterns.map((p) => [p.id, p.mutation]));
  const free = patterns.map((p) => ({ ...p, mutation: null }));
  const changes = matchCombos(grid, free)
    .filter((c) => mutation[c.id] && worth[c.id] > 0)
    .flatMap((c) => c.cells.map((i) => ({ ...grid[i], mutation: mutation[c.id], old: grid[i].mutation })))
    .filter((b) => !b.locked && b.mutation !== b.old)
    .map(({ from, bee, gifted, mutation }) => ({ index: from, from_bee: bee, to_bee: bee, gifted, mutation }));
  return { changes, swaps };
}

// The hive with every lock in place. A lock is { index, bee, gifted, mutation, combo }: this bee stays in this slot. It
// can come from a plan that moved or added the bee, so then that is done first. plan: the bees of that plan.
function withLocks(hive, locks, plan = hive) {
  const grid = hive.map(({ locked, kept, ...b }) => b);
  const slots = locks.filter((l) => !l.anywhere);
  const settled = new Set(slots.filter((l) => sameKind(grid[l.index]) === sameKind(l)).map((l) => l.index));
  const count = (list, bee) => list.filter((b) => b.bee === bee).length;
  const find = (ok) => grid.findIndex((b, i) => !settled.has(i) && ok(b));
  // The slot with this bee, or else the one that gets it.
  const slotFor = (bee) => {
    let from = find((b) => sameKind(b) === sameKind(bee));
    if (from < 0) from = find((b) => b.bee === bee.bee && (b.gifted !== false) === (bee.gifted !== false));
    if (from < 0) from = find((b) => count(grid, b.bee) > count(plan, b.bee)); // a bee the plan gave up
    return from;
  };
  for (const { index, combo, ...bee } of slots) {
    if (!settled.has(index)) {
      const from = slotFor(bee);
      if (from >= 0) [grid[index], grid[from]] = [grid[from], grid[index]];
      settled.add(index);
    }
    grid[index] = { ...(sameKind(grid[index]) === sameKind(bee) ? grid[index] : bee), locked: combo || true };
  }
  for (const { index, anywhere, ...bee } of locks) {
    if (!anywhere) continue;
    const from = !settled.has(index) && sameKind(grid[index]) === sameKind(bee) ? index : slotFor(bee);
    if (from < 0) continue;
    grid[from] = { ...(sameKind(grid[from]) === sameKind(bee) ? grid[from] : bee), kept: true };
    settled.add(from);
  }
  return grid;
}

// The slots that touch each slot. The columns 1, 3 and 5 sit half a slot lower than 2 and 4.
const touching = (size) =>
  Array.from({ length: size }, (_, i) => {
    const c = i % 5;
    const side = c % 2 ? i : i - 5;
    const all = [i - 5, i + 5];
    if (c > 0) all.push(side - 1, side + 4);
    if (c < 4) all.push(side + 1, side + 6);
    return all.filter((j) => j >= 0 && j < size);
  });

// The same bees and combos in a neater order: combos near the top, the most common other bees at the bottom, and bees
// of the same kind or rarity (the color of the slot) side by side. bees: from bees.json. fixed: slots that stay as they
// are. Gives null when no neat order keeps exactly the same combos.
function tidyHive(layout, patterns, bees, fixed = new Set()) {
  const active = matchCombos(layout, patterns);
  const byId = new Map(patterns.map((p) => [p.id, p]));
  const near = touching(layout.length);
  const alike = (a, b) => (!a || !b ? 0 : a.bee === b.bee ? 3 : bees[a.bee]?.rarity === bees[b.bee]?.rarity ? 2 : 0);
  const row = (i) => Math.floor(i / 5);
  const top = row(layout.length - 1);
  const low = (i) => 0.15 * (top - row(i)) ** 2; // the cost of a combo's bee this far from the top

  const start = Array(layout.length).fill(null);
  const stay = (i) => (start[i] = layout[i]);
  fixed.forEach(stay);
  const moving = active.filter((c) => !c.cells.some((i) => fixed.has(i)));
  for (const c of active) if (!moving.includes(c)) c.cells.forEach(stay);

  let beam = [{ grid: start, cost: 0 }];
  for (const { id, cells } of moving.sort((a, b) => b.cells.length - a.cells.length)) {
    const next = new Map();
    for (const { grid, cost } of beam)
      for (const ids of byId.get(id).places) {
        if (ids.some((i) => i >= grid.length || grid[i])) continue;
        const placed = grid.slice();
        ids.forEach((i, j) => (placed[i] = layout[cells[j]]));
        const key = placed.map((b) => (b ? sameKind(b) : '')).join();
        if (next.has(key)) continue;
        const gain = (i) => near[i].reduce((s, j) => s + (ids.includes(j) ? 0 : alike(placed[i], placed[j])), -low(i));
        next.set(key, { grid: placed, cost: ids.reduce((s, i) => s - gain(i), cost) });
      }
    beam = [...next.values()].sort((a, b) => a.cost - b.cost).slice(0, 150);
  }

  const goal = active.map((c) => c.id).join();
  const made = ({ places, slots, mutation }, grid) =>
    places.filter((ids) => ids.every((i, j) => fits(grid[i], slots[j], mutation))).length;
  let best = null;
  for (const [n, { grid, cost }] of beam.entries()) {
    if (best && n >= 80) break;
    const used = new Set(grid);
    const rest = layout.filter((b) => !used.has(b));
    const count = {};
    for (const b of rest) count[b.bee] = (count[b.bee] || 0) + 1;
    rest.sort((a, b) => count[b.bee] - count[a.bee] || sameKind(a).localeCompare(sameKind(b)));
    const tidy = grid.slice();
    // The most common bees go to the bottom, and the ones there is one of to the top.
    const deep = (b, i) => (count[b.bee] > 1 ? 0.3 * count[b.bee] * row(i) : 0.7 * (top - row(i)));
    const free = [...tidy.keys()].filter((i) => !tidy[i]);
    free.forEach((i, k) => (tidy[i] = rest[k]));
    // How well bee b sits in slot i. The slot it would trade with doesn't count.
    const worth = (i, b, other) => near[i].reduce((s, j) => s + (j === other ? 0 : alike(b, tidy[j])), -deep(b, i));
    const gain = (i, j) => worth(i, tidy[j], j) + worth(j, tidy[i], i) - worth(i, tidy[i], j) - worth(j, tidy[j], i);
    const swap = (i, j) => ([tidy[i], tidy[j]] = [tidy[j], tidy[i]]);
    for (let again = true; again;) {
      again = false;
      for (const i of free)
        for (const j of free)
          if (i < j && tidy[i].bee !== tidy[j].bee && gain(i, j) > 1e-9) {
            swap(i, j);
            again = true;
          }
    }
    for (let tries = 0; tries < 30; tries++) {
      const combos = matchCombos(tidy, patterns);
      if (combos.map((c) => c.id).join() === goal) {
        // Bees that touch each other count twice here, so half of them.
        const score = free.reduce(
          (s, i) => s - deep(tidy[i], i) + near[i].reduce((n, j) => n + alike(tidy[i], tidy[j]) / (grid[j] ? 1 : 2), 0),
          -cost
        );
        if (!best || score > best.score) best = { tidy, score };
        break;
      }
      // Often three of the same bee side by side make a new combo. So break it up with the swap that leaves the least of
      // it, and of those the neatest.
      const extra = combos.find((c) => !active.some((x) => x.id === c.id));
      let pick = null;
      for (const i of extra?.cells.filter((i) => free.includes(i)) || [])
        for (const j of free) {
          if (tidy[i].bee === tidy[j].bee) continue;
          const neat = gain(i, j);
          swap(i, j);
          const left = made(byId.get(extra.id), tidy);
          swap(i, j);
          if (!pick || left < pick.left || (left === pick.left && neat > pick.neat)) pick = { i, j, left, neat };
        }
      if (!pick) break;
      swap(pick.i, pick.j);
    }
  }
  return best && best.tidy;
}

export {
  arrangeCombos,
  followsPlan,
  hiveSteps,
  isReplacement,
  matchCombos,
  nextSteps,
  planSwaps,
  rosterCombos,
  sameKind,
  stepEnds,
  swapComboIn,
  swapComboOut,
  takeStep,
  tidyHive,
  withLocks
};
