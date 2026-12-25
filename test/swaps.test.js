import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './data.js';
import {
  hiveSteps,
  isReplacement,
  matchCombos,
  planSwaps,
  rosterCombos,
  swapComboIn,
  swapComboOut
} from '../public/js/swaps.js';
const patterns = data('combos');
const builds = data('builds');
const { comboScores } = data('scores');

const sig = (grid) =>
  grid
    .map((b) => b.bee + (b.gifted === false ? '' : '*') + (b.mutation || ''))
    .sort()
    .join();
const apply = (grid, swaps) => {
  const g = grid.slice();
  for (const [a, b] of swaps) [g[a], g[b]] = [g[b], g[a]];
  return g;
};
// Deterministic shuffle so the test is reproducible.
function shuffled(grid, seed) {
  const g = grid.map((b) => ({ bee: b.bee, gifted: b.gifted, mutation: b.mutation }));
  for (let i = g.length - 1; i > 0; i--) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const j = seed % (i + 1);
    [g[i], g[j]] = [g[j], g[i]];
  }
  return g;
}

test('zero swaps leaves the hive alone', () => {
  const grid = shuffled(builds[0].layout, 1);
  const r = planSwaps(grid, patterns, 0, comboScores['red/boost']);
  assert.equal(r.swaps.length, 0);
  assert.deepEqual(r.after, matchCombos(grid, patterns));
});

test('completes a combo that is one swap away', () => {
  const combo = patterns.find((p) => !p.mutation && p.slots.length === 3);
  const grid = Array.from({ length: 50 }, () => ({ bee: 'Basic', gifted: true, mutation: null }));
  const [a, b, c] = combo.places[0];
  grid[a] = { bee: combo.slots[0].bee, gifted: true, mutation: null };
  grid[b] = { bee: combo.slots[1].bee, gifted: true, mutation: null };
  grid[49 - (c === 49)] = { bee: combo.slots[2].bee, gifted: true, mutation: null };
  const r = planSwaps(grid, patterns, 5, { [combo.id]: 1 });
  assert.equal(r.swaps.length, 1);
  assert.ok(r.after.some((x) => x.id === combo.id));
});

test('plans are valid swap sequences on shuffled meta hives', () => {
  for (const [k, profile] of [
    [1, 'red'],
    [2, 'blue'],
    [3, 'white']
  ]) {
    const build = builds.find((b) => b.profile === profile && b.budget === 1000 && b.size === 50);
    const grid = shuffled(build.layout, k + 7);
    for (const budget of [3, 10, 999]) {
      const t = Date.now();
      const r = planSwaps(grid, patterns, budget, comboScores[build.profile + '/' + build.mode]);
      const ms = Date.now() - t;
      assert.ok(r.swaps.length <= budget);
      assert.equal(sig(r.layout), sig(grid), 'same bees, only moved');
      assert.deepEqual(apply(grid, r.swaps), r.layout, 'swap list reproduces the layout');
      assert.deepEqual(r.after, matchCombos(r.layout, patterns));
      assert.ok(r.after.length >= r.before.length);
      assert.ok(ms < 5000, profile + ' took ' + ms + 'ms');
      console.log(
        `${profile} budget ${budget}: ${r.before.length} -> ${r.after.length} combos, ${r.swaps.length} swaps, ${ms}ms (meta build has ${build.active.length})`
      );
    }
  }
});

test('rosterCombos lists possible combos and swapComboIn/Out toggles them cleanly', () => {
  const build = builds.find((b) => b.profile === 'red' && b.budget === 1000 && b.size === 50);
  const activeIds = new Set(build.active.map((c) => c.id));
  const avail = rosterCombos(build.layout, patterns).filter((x) => !activeIds.has(x.pattern.id));
  assert.ok(avail.length >= 1, 'red roster should have inactive combos available');
  const readyPick = avail.find((x) => x.ready);
  assert.ok(readyPick);
  const swappedIn = swapComboIn(build.layout, patterns, readyPick.pattern.id, comboScores['red/boost'], false);
  assert.ok(swappedIn && swappedIn.active.some((c) => c.id === readyPick.pattern.id));
  assert.equal(sig(swappedIn.layout), sig(build.layout), 'pure swap preserves exact roster');
  const swappedOut = swapComboOut(swappedIn.layout, patterns, readyPick.pattern.id, comboScores['red/boost']);
  assert.ok(swappedOut && !swappedOut.active.some((c) => c.id === readyPick.pattern.id));
  assert.equal(sig(swappedOut.layout), sig(build.layout));
});

test('steps between two hives always lead there, with as few replacements as possible', () => {
  const follow = (from, steps) => {
    const grid = from.map((b) => ({ ...b }));
    for (const s of steps) {
      assert.equal(grid[s.index].bee, s.from_bee);
      if (s.swap) {
        assert.equal(grid[s.other].bee, s.to_bee);
        [grid[s.index], grid[s.other]] = [grid[s.other], grid[s.index]];
      } else grid[s.index] = { bee: s.to_bee, gifted: s.gifted, mutation: s.mutation };
    }
    return grid.map((b) => sig([b]));
  };
  for (let n = 0; n < 60; n++) {
    const from = shuffled(builds[n % builds.length].layout, n + 1);
    const to = shuffled(builds[(n * 7) % builds.length].layout.slice(0, from.length), n + 9);
    if (from.length !== to.length) continue;
    const steps = hiveSteps(from, to);
    assert.deepEqual(
      follow(from, steps),
      to.map((b) => sig([b]))
    );
    const spare = from.map((b) => sig([b]));
    for (const b of to) if (spare.includes(sig([b]))) spare.splice(spare.indexOf(sig([b])), 1);
    assert.equal(steps.filter((s) => !s.swap).length, spare.length);
  }
});

test('steps take one swap per pair, and known steps are kept only while they are right', () => {
  const from = ['Spicy', 'Tadpole', 'Vector', 'Basic', 'Honey'].map((bee) => ({ bee, gifted: true, mutation: null }));
  const to = [1, 0, 3, 2, 4].map((i) => from[i]);
  assert.equal(hiveSteps(from, to).length, 2);
  assert.deepEqual(hiveSteps(from, from), []);
  const known = [
    { swap: true, index: 3, other: 2, from_bee: 'Basic', to_bee: 'Vector' },
    { swap: true, index: 1, other: 0, from_bee: 'Tadpole', to_bee: 'Spicy' }
  ];
  assert.equal(hiveSteps(from, to, known), known);
  assert.deepEqual(hiveSteps(from, from, known), []);
  const [mutated] = hiveSteps(from, [{ ...from[0], mutation: 'Attack' }, ...from.slice(1)]);
  assert.deepEqual([mutated.from_bee, mutated.to_bee, mutated.mutation], ['Spicy', 'Spicy', 'Attack']);
  assert.ok(!isReplacement(from, mutated));
  assert.ok(isReplacement(from, { ...mutated, gifted: false }));
  // The Spicy Bee is mutated and moved, rather than replaced along with the bee in the slot that needs it.
  const moved = hiveSteps(from, [from[4], ...from.slice(1, 4), { ...from[0], mutation: 'Attack' }]);
  assert.equal(moved.filter((s) => !s.swap && isReplacement(from, s)).length, 0);
});
