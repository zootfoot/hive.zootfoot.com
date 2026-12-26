import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankSave, isSave, newName, openSaves, readLayout, readSave } from '../public/js/saves.js';
import { data } from './data.js';

const bees = data('bees');

// Behaves like localStorage: entries are own properties, and writes past the quota throw.
function storage(entries = {}, quota = Infinity) {
  const methods = {
    getItem: (k) => (Object.hasOwn(store, k) ? store[k] : null),
    setItem(k, v) {
      if (Object.entries({ ...store, [k]: v }).join().length > quota) throw Error('QuotaExceededError');
      store[k] = String(v);
    },
    removeItem: (k) => delete store[k]
  };
  const store = Object.assign(Object.create(methods), entries);
  return store;
}

test('the account and settings from before saves become the first save', () => {
  const local = storage({
    'hive-planner.account.v2': '{"tool":"Dark Scythe"}',
    'hive-planner.settings.v1': '{"blooms":3}'
  });
  const saves = openSaves(local, storage());
  assert.equal(saves.save.name, 'Main hive');
  assert.equal(saves.save.account.tool, 'Dark Scythe');
  assert.equal(saves.save.settings.custom.blooms, 3);
  assert.ok(local.getItem('hive-planner.account.v2'), 'the old entry stays as a backup');
  assert.equal(openSaves(local, storage()).id, saves.id, 'migrates once');
});

test('each tab reopens its own save, and new tabs open the last one used', () => {
  const local = storage(),
    tab = storage();
  const first = openSaves(local, tab);
  const second = first.add(blankSave(newName(['Main hive'])));
  first.activate(second);
  const other = storage({ 'hive-planner.active': first.id });
  assert.equal(openSaves(local, tab).save.name, 'Hive 2');
  assert.equal(openSaves(local, other).id, first.id);
  assert.deepEqual(
    first.list().map((s) => s.name),
    ['Main hive', 'Hive 2']
  );
});

test('deleting the last save leaves a blank one, not the old account', () => {
  const local = storage({ 'hive-planner.account.v2': '{"tool":"Dark Scythe"}' }),
    tab = storage();
  openSaves(local, tab).remove();
  const saves = openSaves(local, tab);
  assert.equal(saves.list().length, 1);
  assert.equal(saves.save.account, null);
});

test('full or blocked storage is reported and keeps the last good save', () => {
  const local = storage({}, 600);
  const saves = openSaves(local, storage());
  assert.equal(saves.write({ ...saves.save, name: 'Kept' }), true);
  assert.equal(saves.write({ ...saves.save, name: 'x'.repeat(900) }), false);
  assert.equal(saves.add({ ...saves.save, name: 'x'.repeat(900) }), null);
  assert.equal(openSaves(local, storage()).save.name, 'Kept');

  const blocked = openSaves(null, null);
  assert.equal(blocked.save.name, 'Main hive');
  assert.equal(blocked.write(blocked.save), false);
  assert.deepEqual(blocked.list(), []);
});

test('an exported save imports unchanged', () => {
  const layout = [{ bee: 'Spicy', gifted: true, mutation: 'Attack' }, { bee: 'Tadpole' }];
  const save = {
    ...blankSave('Red'),
    hive: layout,
    review: { check: [1], guesses: [[], [{ bee: 'Tadpole', prob: 0.5 }]] },
    account: { tool: 'Dark Scythe' },
    plan: { build: { layout }, working: null, done: [0] },
    parked: { build: { layout }, working: layout, done: [] },
    locks: [{ index: 1, bee: 'Tadpole', gifted: true, mutation: null, combo: null }],
    picks: { want: ['HC1'], skip: [] }
  };
  const file = JSON.parse(JSON.stringify(save));
  assert.ok(isSave(file));
  assert.deepEqual(readSave(file, bees), save);
});

test('unusable saves are refused, and a broken plan does not take the hive with it', () => {
  const save = { ...blankSave('Red'), hive: [{ bee: 'Spicy' }] };
  assert.throws(() => readSave({ ...save, hive: [{ bee: 'constructor' }] }, bees));
  assert.throws(() => readSave({ ...save, hive: Array(51).fill({ bee: 'Spicy' }) }, bees));
  assert.throws(() => readSave({ ...save, version: 99 }, bees), /newer/);
  const read = readSave(
    {
      ...save,
      plan: { build: {} },
      parked: 'x',
      review: { check: [0, 7], guesses: [null] },
      locks: [{ index: 9, bee: 'Spicy' }, { index: 0, bee: 'Nope' }, null, { index: 0, bee: 'Spicy' }],
      picks: { want: [1, 'HC1'], tidy: true }
    },
    bees
  );
  assert.equal(read.plan, null);
  assert.equal(read.parked, null);
  assert.deepEqual(read.locks, [{ index: 0, bee: 'Spicy' }]);
  assert.deepEqual(read.picks, { want: ['HC1'], skip: [], tidy: true });
  assert.equal(read.hive.length, 1);
  assert.deepEqual(read.review, { check: [0], guesses: [[]] });
});

test('files with only bees still load', () => {
  const layout = [{ bee: 'Spicy' }, { bee: 'Tadpole' }];
  for (const raw of [layout, { layout }, { Spicy: 1, Tadpole: 1 }, { counts: { Spicy: 1, Tadpole: 1 } }]) {
    assert.ok(!isSave(raw));
    assert.deepEqual(readLayout(raw, bees), layout);
  }
  for (const raw of [null, {}, 'x', { Spicy: 51 }, { Spicy: -1 }, [{ bee: 'Nope' }]])
    assert.throws(() => readLayout(raw, bees));
});
