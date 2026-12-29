import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './data.js';
import { withScanned } from '../public/js/account/saved.js';

const catalog = data('beequips');
const names = (list) => list.map((g) => g.item);

test('a scan adds the beequips it sees with typical stats and never touches the ones the user set', () => {
  const own = { item: 'Kazoo', roll: '{HB} 1 Bap', grants: [], high: 0 };
  const first = withScanned([own], ['Kazoo', 'Elf Cap', 'Elf Cap'], catalog, 'blue/boost');
  assert.deepEqual(names(first), ['Kazoo', 'Elf Cap', 'Elf Cap']);
  assert.equal(first[0], own);
  assert.ok(first[1].scanned && first[1].roll);

  const again = withScanned(first, ['Kazoo', 'Elf Cap', 'Elf Cap'], catalog, 'blue/boost');
  assert.deepEqual(again, first, 'the same picture again adds nothing');

  const edited = { ...first[1], scanned: undefined, roll: '{HB} 4 HaH' };
  assert.deepEqual(names(withScanned([own, edited, first[2]], ['Whistle'], catalog, 'blue/boost')), [
    'Kazoo',
    'Elf Cap',
    'Whistle'
  ]);
});

test('a scan stays within the limits for beequips', () => {
  const many = Array(20).fill('Elf Cap');
  assert.equal(withScanned([], many, catalog, 'red/boost').length, catalog.items['Elf Cap'].limit);
  assert.equal(withScanned([], Object.keys(catalog.items), catalog, 'red/boost').length, 15);
  assert.deepEqual(withScanned([], ['Not a beequip'], catalog, 'red/boost'), []);
});
