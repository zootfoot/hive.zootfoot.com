import test from 'node:test';
import assert from 'node:assert/strict';
import { changeTier } from '../public/js/amulet-tiers.js';

test('Supreme to Diamond Cog scales the entered rolls, including shared ranges', () => {
  const cog = {
    type: 'Cog',
    tier: 'Supreme',
    stats: {
      beeAttackPct: 15,
      redPollen: 30,
      flamePollen: 28,
      superCritPower: 25,
      instantRedConversion: 5,
      flatCapacity: 225000
    }
  };
  changeTier(cog, 'Diamond');
  assert.deepEqual(cog.stats, {
    beeAttackPct: 12,
    redPollen: 25,
    flamePollen: 23,
    superCritPower: 15,
    instantRedConversion: 5,
    flatCapacity: 150000
  });
  changeTier(cog, 'Gold');
  assert.equal(cog.stats.superCritPower, undefined);
  assert.equal(cog.stats.instantRedConversion, 4);
});

test('Star changes retain only eligible passives and reduce the roll count', () => {
  const star = {
    type: 'Star',
    tier: 'Supreme',
    passives: ['Pop Star', 'Star Shower'],
    stats: {
      bluePollen: 70,
      convertRateMult: 25,
      beeAbilityRate: 7,
      pollen: 20,
      criticalChance: 7
    }
  };
  changeTier(star, 'Diamond');
  assert.deepEqual(star.passives, ['Star Shower']);
  assert.equal(star.stats.bluePollen, 50);
  changeTier(star, 'Bronze');
  assert.deepEqual(star.passives, []);
  assert.equal(Object.keys(star.stats).length, 2);
});

test('Ant, Shell and Stick Bug adjust known rolls without inventing missing stats', () => {
  for (const [type, tier, next, key, before, after] of [
    ['Ant', 'Supreme', 'Diamond', 'criticalPower', 50, 40],
    ['Shell', 'Supreme', 'Gold', 'goo', 15, 8],
    ['Stick Bug', 'Diamond', 'Gold', 'redPollen', 30, 25]
  ]) {
    const item = { type, tier, stats: { [key]: before } };
    changeTier(item, next);
    assert.deepEqual(item.stats, { [key]: after });
  }
});
