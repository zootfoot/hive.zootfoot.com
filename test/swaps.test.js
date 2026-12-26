import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './data.js';
import {
  arrangeCombos,
  followsPlan,
  hiveSteps,
  isReplacement,
  matchCombos,
  nextSteps,
  planSwaps,
  rosterCombos,
  stepEnds,
  swapComboIn,
  swapComboOut,
  takeStep,
  tidyHive,
  withLocks
} from '../public/js/swaps.js';
const patterns = data('combos');
const builds = data('builds');
const bees = data('bees');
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
  const unused = ({ layout, active }) =>
    rosterCombos(layout, patterns).find((x) => x.ready && !active.some((c) => c.id === x.pattern.id));
  const build = builds.find((b) => b.profile === 'red' && unused(b));
  const readyPick = unused(build);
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
    stepEnds(steps, to.length).forEach((ends, k) =>
      assert.deepEqual(
        ends.map((i) => to[i].bee),
        steps[k].swap ? [steps[k].from_bee, steps[k].to_bee] : [steps[k].to_bee]
      )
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

test('arranging a hive goes for the combos asked for and leaves out the ones turned off', () => {
  const { layout } = builds.find((b) => b.profile === 'red' && b.mode === 'boost');
  const weights = comboScores['red/boost'];
  const hive = shuffled(layout, 7).map((b) => ({ ...b, mutation: null }));
  const arrange = (picks) => {
    const { changes, swaps } = arrangeCombos(hive, patterns, 20, weights, picks);
    const grid = hive.map((b) => ({ ...b }));
    for (const { index, from_bee, to_bee, mutation } of changes) {
      assert.equal(from_bee, to_bee);
      grid[index].mutation = mutation;
    }
    assert.ok(swaps.length <= 20);
    return new Set(matchCombos(apply(grid, swaps), patterns).map((c) => c.id));
  };
  const best = arrange();
  assert.ok(best.size > 2);
  const possible = rosterCombos(hive, patterns).map(({ pattern }) => pattern.id);
  for (const id of possible.filter((id) => !best.has(id)))
    for (const others of [[], [...best]]) assert.ok(arrange({ want: [...others, id] }).has(id), id);
  // One the hive already has can stay, because that costs nothing.
  const before = new Set(matchCombos(hive, patterns).map((c) => c.id));
  const off = [...best].find((id) => !before.has(id));
  assert.ok(!arrange({ skip: [off] }).has(off));
});

test('locked bees never move, and a lock made on a plan is put into the hive first', () => {
  const { layout } = builds.find((b) => b.profile === 'red' && b.mode === 'boost');
  const hive = shuffled(layout, 3);
  const [combo] = matchCombos(layout, patterns);
  const locks = combo.cells.map((index) => {
    const { bee, gifted, mutation } = layout[index];
    return { index, bee, gifted: gifted !== false, mutation: mutation || null, combo: combo.id };
  });
  const start = withLocks(hive, locks);
  assert.equal(sig(start), sig(hive));
  assert.ok(matchCombos(start, patterns).some((c) => c.id === combo.id));
  assert.ok(hive.every((b) => !b.locked));

  const single = start.findIndex((b) => !b.locked);
  start[single] = { ...start[single], locked: true };
  const weights = Object.fromEntries(patterns.map((p) => [p.id, 1]));
  const { swaps } = planSwaps(start, patterns, 50, weights);
  assert.ok(swaps.length);
  assert.ok(swaps.flat().every((i) => !start[i].locked));
  assert.ok(matchCombos(apply(start, swaps), patterns).some((c) => c.id === combo.id));
});

test('a plan still holds after doing its steps, but not after losing a bee it keeps', () => {
  const { layout } = builds.find((b) => b.profile === 'red' && b.mode === 'boost');
  const hive = shuffled(layout, 3);
  const [out, kept] = [0, 1];
  hive[out] = { bee: 'Rascal', gifted: false, mutation: null };
  const steps = hiveSteps(hive, layout);
  const step = steps.find((s) => !s.swap);
  const edit = (i, bee) => hive.map((b, k) => (k === i ? bee : b));
  const gifted = { bee: step.to_bee, gifted: true, mutation: step.mutation };
  // The editor picks the bee first and gifts it after.
  assert.ok(followsPlan(hive, edit(step.index, { ...gifted, gifted: false }), layout));
  const done = edit(step.index, gifted);
  assert.ok(followsPlan(hive, done, layout));
  assert.equal(hiveSteps(done, layout).length, steps.length - 1);
  assert.ok(
    followsPlan(hive, apply(done, [[hiveSteps(done, layout)[0].index, hiveSteps(done, layout)[0].other]]), layout)
  );
  assert.ok(!followsPlan(hive, edit(kept, { bee: 'Rascal', gifted: false, mutation: null }), layout));
});

test('doing the steps that are offered, in any order, always gets to the plan', () => {
  for (const [n, { layout }] of builds.filter((b) => b.mode === 'boost' && b.slots === 13).entries()) {
    const start = shuffled(layout, n + 1).map((b, i) => (i % 9 ? b : { bee: 'Rascal', gifted: false, mutation: null }));
    let hive = start;
    let steps = hiveSteps(hive, layout);
    for (let k = 0; steps.length; k++) {
      const next = nextSteps(steps);
      const done = takeStep(hive, steps, next[(k * 7 + n) % next.length]);
      const left = hiveSteps(done.hive, layout, done.steps);
      // A bee that still has to get its mutation leaves a step for that.
      assert.ok(left.length < steps.length || done.steps.length === steps.length);
      assert.ok(followsPlan(start, done.hive, layout));
      ({ hive } = done);
      steps = left;
    }
    assert.deepEqual(
      hive.map((b) => sig([b])),
      layout.map((b) => sig([b]))
    );
  }
});

test('Prettify keeps the bees, the combos and the locked slots, and puts the same bees and colors together', () => {
  // How many neighbours in a row are the same bee.
  const pairs = (grid) => grid.filter((b, i) => i % 5 && b.bee === grid[i - 1].bee).length;
  const colors = (grid) => grid.filter((b, i) => i % 5 && bees[b.bee].rarity === bees[grid[i - 1].bee].rarity).length;
  const ids = (grid) => matchCombos(grid, patterns).map((c) => c.id);
  for (const profile of ['red', 'blue', 'white', 'attack']) {
    const { layout } = builds.find((b) => b.profile === profile && b.mode === 'boost');
    const [combo] = matchCombos(layout, patterns);
    const tidy = tidyHive(layout, patterns, bees);
    assert.equal(sig(tidy), sig(layout));
    assert.deepEqual(ids(tidy), ids(layout));
    assert.ok(pairs(tidy) > pairs(layout) && colors(tidy) > colors(layout), profile);
    const locked = tidyHive(layout, patterns, bees, new Set(combo.cells.slice(0, 1)));
    assert.deepEqual(ids(locked), ids(layout));
    for (const i of combo.cells) assert.equal(locked[i], layout[i]);
  }
});
