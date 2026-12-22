// The browser and the Python pipeline must score a hive the same way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './data.js';
import { comboWeights, driveStats, scoreHive, solveInBrowser } from '../public/js/solver.js';

const scores = data('scores');
const rows = data('builds');

test('every precomputed build scores the same as in Python', () => {
  for (const row of rows) {
    const goal = [row.profile, row.mode, row.budget, row.slots].join(' ');
    const { points, coverage } = scoreHive(row, scores);
    assert.ok(Math.abs(points - row.points) < 0.05, goal + ': ' + points + ' instead of ' + row.points);
    for (const [ability, { bee, gear, total, target }] of Object.entries(row.coverage))
      assert.deepEqual(coverage[ability], { bee, gear, total, target }, goal + ' ' + ability);
  }
});

test('Flower Power is worth what scenario.inspire says', () => {
  for (const [perMinute, burst, collection, points] of [
    [5, 5, 0.8, 1.97185],
    [20, 5, 0.8, 7.887401],
    [60, 5, 0.8, 23.662202],
    [60, 5, 1, 26.666667],
    [1000, 5, 0.8, 44.444441],
    [37, 3, 0.4, 10.260738]
  ]) {
    const value = comboWeights(scores, 'red', 'boost', { perMinute, burst, collection }).HC356;
    assert.ok(Math.abs(value - points) < 1e-4, perMinute + ' blooms: ' + value + ' instead of ' + points);
  }
});

test('Digital Bee drive bonuses match the wiki', () => {
  const { counts, ...full } = driveStats({ red: 500, blue: 500, white: 500, glitched: 500 });
  assert.deepEqual(full, {
    attack: 15,
    convert: 1000,
    gather: 125,
    ability_rate: 25,
    duplication: 2,
    mind_hack: 50,
    speed: 10
  });
});

// Python drops the main hive's Fuzzy at 3 Fuzzy alts or 4 Hybrids, not before.
test('blue hives keep their Fuzzy until enough alts cover pollination', () => {
  const fuzzy = (alts) =>
    solveInBrowser(
      { profile: 'blue', mode: 'macro', budget: 1000, slots: 13, level: 20, digital: true, alts },
      { rows, patterns: [], metadata: data('bees'), solverData: scores }
    ).counts.Fuzzy || 0;
  assert.deepEqual([{}, { fuzzy: 2 }, { hybrid: 3 }].map(fuzzy), [1, 1, 1]);
  assert.deepEqual([{ fuzzy: 3 }, { hybrid: 4 }].map(fuzzy), [0, 0]);
});
