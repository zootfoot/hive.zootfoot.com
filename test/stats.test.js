import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './data.js';
import { HiveStats } from '../public/js/stats.js';
const { withOwnAbilities, hiveStats, parseLine, parseRoll, splitRoll, joinRoll } = HiveStats;
const bees = data('bees');
const items = data('items');

test('reads stat lines the way the wiki writes them', () => {
  assert.deepEqual(parseLine('+250,000 Capacity'), { stat: 'Capacity', kind: 'flat', value: 250000 });
  assert.deepEqual(parseLine('x1.5 Red Field Capacity'), { stat: 'Red Field Capacity', kind: 'mul', value: 1.5 });
  assert.deepEqual(parseLine('-30% Blue Pollen'), { stat: 'Blue Pollen', kind: 'pct', value: -30 });
  assert.deepEqual(parseLine('+25% Pollen From Bee Gathering.'), { stat: 'Bee Gather Pollen', kind: 'pct', value: 25 });
  assert.equal(parseLine('+Passive: Coconut Haste'), null);
});

test("splits beequip rolls into hive bonuses and the wearer's own stats", () => {
  const r = parseRoll('{+Ability from wax} Token Link + 23 Red Gather Amount + {HB} 2 Scp');
  assert.deepEqual(r.grants, ['Token Link']);
  assert.deepEqual(r.own, [{ stat: 'Red Gather Amount', kind: 'flat', value: 23 }]);
  assert.deepEqual(r.hive, [{ stat: 'Super-Crit Power', kind: 'pct', value: 2 }]);
});

test('one level 1 Basic Bee, nothing else', () => {
  const base = { layout: [{ bee: 'Basic', gifted: false }], bees, level: 1 };
  const r = hiveStats(base);
  assert.equal(r.pollen.White, 10 / 4);
  assert.equal(r.convert, 80 / 4);
  assert.equal(r.attack, 1);
  // Gifted: x1.5 gather, convert and attack, plus Basic's own x1.2 Pollen hive bonus.
  const g = hiveStats({ ...base, layout: [{ bee: 'Basic', gifted: true }] });
  assert.equal(g.pollen.White, ((10 * 1.5) / 4) * 1.2);
  assert.equal(g.attack, 1.5);
});

test('own-color flowers give red and blue bees +50%', () => {
  const r = hiveStats({ layout: [{ bee: 'Rad', gifted: false }], bees, level: 1 });
  assert.equal(r.pollen.Red, r.pollen.White * 1.5);
  assert.equal(r.pollen.Blue, r.pollen.White);
});

test('capacity: bag plus flat, times percent, times multipliers', () => {
  const pick = (k, n) => items[k].find((x) => x.name === n);
  const r = hiveStats({
    layout: [],
    bees,
    accessories: [pick('belt', 'Coconut Belt'), pick('hat', 'Demon Mask')],
    bagCapacity: 1e6
  });
  assert.equal(r.capacity, (1e6 + 350000) * 1.75 * 1.5);
  assert.equal(r.field.Red, r.capacity * 1.5);
  const tool = pick('tools', 'Dark Scythe');
  assert.equal(hiveStats({ layout: [], bees, tool }).pollen.Red, (13 * tool.patches) / 0.5);
});

test('a beequip has the abilities it always gives, listed or not', () => {
  const { items } = data('beequips');
  const grants = (item, listed) => withOwnAbilities({ item, grants: listed }, items).grants;
  assert.deepEqual(grants('Toy Drum', []), ['Haste']);
  assert.deepEqual(grants('Whistle', ['Haste', 'Melody']), ['Haste', 'Melody']);
  assert.deepEqual(grants('Sweatband', []), []);
});

test('every catalog roll survives the beequip editor', () => {
  const stats = (r) => [...parseRoll(r).hive, ...parseRoll(r).own].map((l) => l.stat + l.kind + l.value).sort();
  for (const { roll, grants } of data('beequips').rolls) {
    const draft = splitRoll(roll, grants),
      saved = joinRoll(draft);
    assert.deepEqual(stats(saved), stats(roll), roll);
    assert.deepEqual(splitRoll(saved, [...draft.abilities]), draft, roll);
  }
  const { values, abilities } = splitRoll('{+Ability from wax} Token Link + {HB} 1 Bp + 16 Gbc');
  assert.deepEqual(values, { '{HB} Bp': 1, Gbc: 16 });
  assert.deepEqual([...abilities], ['Token Link']);
});
