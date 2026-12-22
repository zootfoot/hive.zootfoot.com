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

// Rearranges the bees already in the hive with at most maxSwaps swaps to maximize combo value.
// weights: combo id -> value; combos without a weight are kept when possible but never chased.
function planSwaps(layout, patterns, maxSwaps, weights = {}) {
  const value = (id) => (weights[id] || 0) + 0.01;
  const total = (active) => active.reduce((s, c) => s + value(c.id), 0);
  const state = (grid, swaps, locked) => {
    const active = matchCombos(grid, patterns);
    return { grid, swaps, locked, active, score: total(active) };
  };
  const better = (a, b) =>
    a.score > b.score + 1e-9 || (Math.abs(a.score - b.score) <= 1e-9 && a.swaps.length < b.swaps.length);

  function place(s, cand, inCombo) {
    const grid = s.grid.slice();
    const swaps = s.swaps.slice();
    const locked = new Set(s.locked);
    const target = new Map(cand.ids.map((i, j) => [i, cand.p.slots[j]]));
    for (let j = 0; j < cand.ids.length; j++) {
      const x = cand.ids[j];
      const slot = cand.p.slots[j];
      locked.add(x);
      if (fits(grid[x], slot, cand.p.mutation)) continue;
      if (swaps.length >= maxSwaps) return null;
      // Two misplaced bees inside the pattern can be fixed by one swap.
      let donor = -1,
        bestRank = -1;
      for (let y = 0; y < grid.length; y++) {
        if (locked.has(y) || !fits(grid[y], slot, cand.p.mutation)) continue;
        const other = target.get(y);
        if (other && fits(grid[y], other, cand.p.mutation)) continue;
        const rank = other && fits(grid[x], other, cand.p.mutation) ? 3 : other ? 2 : inCombo.has(y) ? 0 : 1;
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
    return state(grid, swaps, locked);
  }

  const start = state(layout.slice(), [], new Set());
  let best = start;
  let beam = maxSwaps > 0 ? [start] : [];
  while (beam.length) {
    const next = new Map();
    for (const s of beam) {
      const left = maxSwaps - s.swaps.length;
      const activeIds = new Set(s.active.map((c) => c.id));
      const inCombo = new Set(s.active.flatMap((c) => c.cells));
      const cands = [];
      for (const p of patterns) {
        if (activeIds.has(p.id) || !(weights[p.id] > 0)) continue;
        for (const ids of p.places) {
          if (ids.some((i) => i >= s.grid.length || s.locked.has(i))) continue;
          let need = 0;
          for (let j = 0; j < ids.length && need <= 2 * left; j++)
            if (!fits(s.grid[ids[j]], p.slots[j], p.mutation)) need++;
          if (need && need <= 2 * left) cands.push({ p, ids, key: value(p.id) / need });
        }
      }
      cands.sort((a, b) => b.key - a.key);
      const perCombo = {};
      let tried = 0;
      for (const c of cands) {
        if (tried >= TRIES) break;
        if ((perCombo[c.p.id] = (perCombo[c.p.id] || 0) + 1) > PER_COMBO) continue;
        const t = place(s, c, inCombo);
        if (!t) continue;
        tried++;
        const key = t.grid.map((b) => b.bee + (b.gifted === false ? '' : '*') + (b.mutation || '')).join();
        if (!next.has(key) || better(t, next.get(key))) next.set(key, t);
      }
    }
    beam = [...next.values()].sort((a, b) => (better(a, b) ? -1 : better(b, a) ? 1 : 0)).slice(0, BEAM);
    for (const t of beam) if (better(t, best)) best = t;
  }
  return { before: start.active, after: best.active, layout: best.grid, swaps: best.swaps, score: best.score };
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

export { matchCombos, planSwaps, rosterCombos, swapComboIn, swapComboOut };
