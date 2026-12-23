import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './data.js';
import { planSwaps } from '../public/js/swaps.js';
import { comboWeights, solveInBrowser } from '../public/js/solver.js';
const ctx = {
  rows: data('builds'),
  metadata: data('bees'),
  patterns: data('combos'),
  solverData: data('scores')
};
const flower = ctx.patterns.find((c) => c.id === 'HC356');
const hasFlower = (b) => b.active.some((c) => c.id === flower.id);
const blooms = (perMinute) => ({ perMinute, burst: 5, collection: 0.8 });
const weights = (n) => comboWeights(ctx.solverData, 'red', 'boost', blooms(n));
const options = { profile: 'red', mode: 'boost', budget: 1000, digital: true, slots: 13 };
function partial() {
  const grid = Array.from({ length: 8 }, () => ({ bee: 'Honey', gifted: true }));
  flower.places[0].forEach((i, j) => {
    grid[i] = { ...flower.slots[j] };
  });
  return grid;
}

test('Bloom value follows pickup rate and caps at 50 stacks', () => {
  const value = (n) => weights(n)[flower.id];
  assert.equal(value(0), 0);
  assert.equal(comboWeights(ctx.solverData, 'red', 'boost', { ...blooms(60), collection: 0 })[flower.id], 0);
  assert.ok(value(5) > 0 && value(5) < value(15) && value(15) < value(60));
  assert.ok(Math.abs(value(5000) - value(50000)) < 1e-6);
});

test('one swap inside the pattern reuses gifted bees without exceeding the limit', () => {
  const grid = partial();
  const [a, b] = flower.places[0];
  [grid[a], grid[b]] = [grid[b], grid[a]];
  assert.equal(planSwaps(grid, [flower], 1, weights(0)).swaps.length, 0);
  const plan = planSwaps(grid, [flower], 1, weights(5));
  assert.equal(plan.swaps.length, 1);
  assert.equal(plan.after[0].id, flower.id);
  grid[a].gifted = false;
  assert.equal(planSwaps(grid, [flower], 1, weights(60)).after.length, 0);
});

test('upgrade can complete a partial pattern at a low rate within its budget', () => {
  const grid = partial();
  grid[0].bee = 'Honey';
  const solve = (limit) =>
    solveInBrowser(
      { ...options, current_hive: grid, blooms: blooms(5), upgrade: { max_slot_changes: limit } },
      { ...ctx, patterns: [flower] }
    );
  assert.equal(hasFlower(solve(0)), false);
  assert.equal(hasFlower(solve(1)), true);
});

test('meta solver weighs displacement instead of forcing a combo at 5 blooms', () => {
  const solve = (n) => solveInBrowser({ ...options, blooms: blooms(n) }, ctx);
  const low = solve(5);
  assert.equal(hasFlower(low), false);
  assert.deepEqual(low.counts, solve(0).counts);
  const high = solve(60);
  assert.ok(hasFlower(high));
  assert.equal(high.counts.Fuzzy, 2);
});
