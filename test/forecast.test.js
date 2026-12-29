import assert from 'node:assert/strict';
import { data } from './data.js';
import { predictHive as run, setBadgeData, tokenInterval } from '../public/js/forecast.js';
setBadgeData(data('badges'));
const b = { size: 50, active: [{ id: 'HC356' }], blooms: { perMinute: 50, burst: 50, collection: 1 } };
const field = { pollenPerSecond: 1, capacity: 1e10, amulets: [{ type: 'Star', stats: { instantConversion: 100 } }] };
const r = run(b, field);
assert.equal(r.peakPollen, 51);
assert.equal(r.bloomInspires, 3000);
assert.equal(r.uptime.Inspire, 5 / 60);
assert.equal(r.meanPollen, 1 + (50 * 5) / 60);
assert.ok(Math.abs(r.hourly - 1.05 * (3600 + 300 * 50)) < 1e-6);
assert.ok(Math.abs(r.boost30 - r.hourly / 2) < 1e-6);
for (const build of [{ ...b, active: [] }, { ...b, blooms: { ...b.blooms, collection: 0 } }, {}])
  assert.equal(run(build, field).peakPollen, 1);
assert.equal(run(b, { ...field, blooms: { burst: 100 } }).peakPollen, 51);
assert.ok(run({ ...b, alts: { fuzzy: 1 } }, field).hourly > r.hourly);
assert.equal(run({}, { capacity: 1, pollenPerSecond: 100, convertPerSecond: 0 }).hourly, 10.5);
const music = { counts: { Music: 3 } };
assert.equal(run({ ...music, pickup: 0 }).uptime.Melody, 0);
const m = run({ ...music, pickup: 1 });
assert.ok(m.linksPerMinute > 0 && m.uptime.Melody > 0);
assert.ok(!('Token Link' in m.uptime));
const candidates = data('builds');
for (const profile of ['red', 'blue', 'white']) {
  const build = candidates.find((c) => c.profile === profile);
  const x = run(build);
  assert.deepEqual(x, run({ ...build, points: 1e9 }));
  assert.ok(x.hourly > 0 && x.low <= x.hourly && x.hourly <= x.high);
  assert.ok(Object.values(x.uptime).every((y) => y >= 0 && y <= 1));
}
const stars = ['Scorching Star', 'Pop Star', 'Gummy Star', 'Star Saw'];
const geared = run(
  {
    counts: { Spicy: 10, Tadpole: 10, Rad: 2 }, // every 30th Red Boost token brings Scorching Star
    gear: [{ grants: ['Melody'] }],
    pickup: 1,
    mode: 'boost', // stingers and gumdrops bring Star Saw and Gummy Star
    alts: { gumdrop: 2 },
    amulets: [{ type: 'Star', passives: stars }]
  },
  { capacity: 1e15 }
);
for (const key of [...stars, 'Melody']) assert.ok(geared.uptime[key] > 0, key);
assert.equal(
  run({}, { ...field, amulets: [{ type: 'Moon', stats: { instantConversion: 100, honeyPerPollen: 100 } }] }).hourly,
  run({}, field).hourly * 2
);
// Two more mark stacks for a quarter less duration only pay off with plenty of marks on the field.
// A fifth stack of field boost: 100% more on top of 400%, 55% from winds and 10% from stamps, and the first 100%.
const fertile = data('combos').find((c) => c.name === 'Fertile Fields');
for (const [mode, gain] of [
  ['boost', 1 + 1 / 5.65],
  ['macro', 1]
]) {
  const pollen = (active) =>
    run({ profile: 'red', mode, size: 50, counts: { Precise: 50 }, active }).breakdown.fieldAndBoostMult;
  assert.ok(Math.abs(pollen([fertile]) / pollen([]) - gain) < 0.01, mode);
}
const fleeting = data('combos').find((c) => c.name === 'Fleeting Marks');
const marksGain = (counts) => {
  const honey = (active) => run({ counts, active, profile: 'red', mode: 'boost' }, { hours: 8, range: false }).hourly;
  return honey([fleeting]) / honey([]);
};
assert.ok(marksGain({ Vector: 12, Carpenter: 2 }) > 1.03);
assert.ok(marksGain({ Vector: 2 }) < 1);
console.log('Forecast tests passed');

// Double ability rate halves the cooldowns and doubles the chance. The 4 seconds a bee gathers stay.
assert.equal(tokenInterval([, 45, 15, 1 / 3], 1), 49 + 19 * 2);
assert.equal(tokenInterval([, 45, 15, 1 / 3], 2), 22.5 + 4 + (7.5 + 4) * 0.5);

// Honey At Hive does nothing for honey converted in the field, so a red boost gains nothing from it.
{
  const build = { ...candidates.find((c) => c.profile === 'red' && c.mode === 'boost'), gear: [] };
  const ring = { item: 'Candy Ring', roll: '{HB} 9 HaH', grants: [] };
  assert.equal(run({ ...build, gear: [ring] }).hourly, run(build).hourly);
  for (const { roll, scores } of data('beequips').rolls)
    if (/^(\{HB\} )?[\d.]+ (HaH|CRaH)$/.test(roll)) assert.ok(!scores['red/boost'] && !scores['white/boost'], roll);
}

// The red guide has no Thumbtack at all, wears Rose Headband only in Rose, and calls Camphor Lip Balm mandatory.
{
  const red = candidates.filter((b) => b.profile === 'red' && b.budget);
  for (const { mode, slots, budget, gear } of red) {
    const items = gear.map((g) => g.item);
    const build = `${mode} ${slots} slots ${budget}`;
    assert.ok(!items.includes('Thumbtack') && !items.includes('Rose Headband'), build);
    assert.ok(items.includes('Camphor Lip Balm'), build);
  }
}

// A plain blue macro hive, against the 0.04T to 0.13T an hour players report at level 15 and 1.4T to 2T at level 20.
// The amulets aren't filled in, so it may be off by a factor 2, but not the 10 times the estimate used to be.
{
  const counts = {
    Buoyant: 14,
    Tadpole: 10,
    Music: 4,
    Vector: 4,
    Fuzzy: 3,
    Diamond: 3,
    Bubble: 3,
    Cobalt: 2,
    Bucko: 2
  };
  Object.assign(counts, { Baby: 1, Bear: 1, Gummy: 1, Tabby: 1, Photon: 1 });
  const layout = Object.entries(counts).flatMap(([bee, n]) => Array(n).fill({ bee, gifted: true }));
  const macro = (level) =>
    run({ layout, counts, level, mode: 'macro', profile: 'blue', size: 50 }, { hours: 8 }).hourly;
  const [low, high] = [macro(15) / 1e12, macro(20) / 1e12];
  assert.ok(low > 0.03 && low < 0.5, `level 15: ${low}T`);
  assert.ok(high > 0.7 && high < 4, `level 20: ${high}T`);
}

// Core bees, hive bonuses and bees that used to be ignored all have to be worth something.
{
  const honey = (build, swaps) => {
    const left = { ...swaps };
    const layout = build.layout.map(({ bee, mutation }) => {
      const [to, n] = left[bee] || [];
      if (n) left[bee] = [to, n - 1];
      return { bee: n ? to : bee, gifted: true, mutation };
    });
    const counts = {};
    for (const { bee } of layout) counts[bee] = (counts[bee] || 0) + 1;
    return run({ ...build, layout, counts, gear: [], active: [] }, { hours: 12, range: false }).hourly;
  };
  const best = (profile, mode) =>
    candidates.find((c) => c.profile === profile && c.mode === mode && c.slots === 13 && c.budget === 1000);
  const red = best('red', 'boost');
  for (const bee of ['Spicy', 'Precise', 'Vector'])
    assert.ok(honey(red, { [bee]: ['Basic', 6] }) < 0.9 * honey(red, {}), bee);
  const blue = best('blue', 'macro');
  for (const bee of ['Buoyant', 'Tadpole']) assert.ok(honey(blue, { [bee]: ['Basic', 5] }) < honey(blue, {}), bee);

  // One of each on top of a hive of Basic Bees, against another Basic Bee, with luck kept out by Basic having no tokens.
  const counts = (bee) => ({ Basic: 45, [bee]: 5 });
  const plain = run({ counts: { Basic: 50 }, profile: 'red', mode: 'ai' }, { hours: 12, range: false }).hourly;
  for (const bee of ['Tabby', 'Digital', 'Crimson', 'Windy'])
    assert.ok(
      run({ counts: counts(bee), profile: 'red', mode: 'ai' }, { hours: 12, range: false }).hourly > plain,
      bee
    );

  // Fire Bees from Inferno don't convert the bag by themselves, which once made Spicy Bee great in a white hive.
  const white = best('white', 'ai');
  assert.ok(honey(white, { Vector: ['Spicy', 3] }) < 1.6 * honey(white, { Vector: ['Basic', 3] }));

  // An unknown tool or an empty slot must not break the estimate.
  const lone = { layout: [{ bee: null }, { bee: 'Basic', gifted: false }], profile: 'red' };
  for (const tool of [{ name: 'Unknown' }, { collect: 1, patches: 1, time: 0 }])
    assert.ok(run(lone, { tool, range: false }).hourly > 0);

  // Luck moves an estimate by a few percent, and a hive never beats itself.
  const same = run(red, { hours: 8, range: false });
  assert.ok(same.noise > 0 && same.noise < 0.1);

  // Two hives that differ in one bee get the same luck, or the optimizer would pick the luckiest one.
  const seeds = [1, 2, 3, 4, 5, 6];
  const hourly = (counts) => seeds.map((seed) => run({ ...red, counts }, { hours: 8, range: false, seed }).hourly);
  const before = hourly(red.counts);
  const errors = ['Shy Precise', 'Spicy Vector', 'Vector Precise', 'Precise Spicy'].flatMap((pair) => {
    const [from, to] = pair.split(' ');
    const after = hourly({ ...red.counts, [from]: red.counts[from] - 1, [to]: red.counts[to] + 1 });
    const gains = after.map((h, i) => h / before[i]);
    const average = gains.reduce((a, b) => a + b) / gains.length;
    return gains.map((g) => (g - average) ** 2);
  });
  const spread = Math.sqrt(errors.reduce((a, b) => a + b) / errors.length);
  assert.ok(spread < 0.0125, 'spread ' + spread);

  // Tuning: the Coconut Combo only counts in a boost, and marks are worth more to someone who stays in them.
  const quick = { hours: 4, range: false };
  const macro = best('red', 'macro');
  assert.ok(run(red, { ...quick, cocoCombo: true }).hourly > 1.5 * run(red, quick).hourly);
  assert.equal(run(macro, { ...quick, cocoCombo: true }).hourly, run(macro, quick).hourly);
  assert.ok(run(red, { ...quick, markCoverage: 0.95 }).hourly > run(red, { ...quick, markCoverage: 0.3 }).hourly);

  // Fleeting Marks halves how long marks last, so it needs many Vectors to pay off.
  const combo = data('combos').find((c) => c.name === 'Fleeting Marks');
  const gain = (n) => {
    const layout = Array.from({ length: 50 }, (_, i) => ({ bee: i < n ? 'Vector' : i < 30 ? 'Spicy' : 'Precise' }));
    const hive = (active) => run({ layout, active, profile: 'red', mode: 'boost' }, quick).hourly;
    return hive([combo]) / hive([]);
  };
  assert.ok(gain(4) < 1 && gain(12) > 1.1);
}
// Precise Bees keep Red Boost up by themselves: you leave out a target when it runs low.
{
  const row = candidates.find((c) => c.profile === 'red' && c.mode === 'boost' && c.slots === 13 && c.budget === 1000);
  const layout = row.layout.map((x) => (['Riley', 'Shy'].includes(x.bee) ? { ...x, bee: 'Spicy' } : x));
  const counts = layout.reduce((c, x) => ({ ...c, [x.bee]: (c[x.bee] || 0) + 1 }), {});
  const { uptime } = run({ ...row, layout, counts }, { hours: 2, range: false });
  assert.ok(uptime['Red Boost'] > 0.9 && uptime.Precision > 0.95);
}
// The red guide's own hive has 11 Precise Bees on purpose, so a 12th is worth next to nothing.
{
  const singles = 'Carpenter Music Shy Fire Shocked Riley Hasty Stubborn Rad Basic Digital Tabby Bear Photon'.split(
    ' '
  );
  const counts = { Precise: 11, Spicy: 12, Vector: 10, Baby: 3, ...Object.fromEntries(singles.map((bee) => [bee, 1])) };
  const guide = { counts, profile: 'red', mode: 'boost', drives: { red: 500, white: 500 } };
  const honey = (counts) =>
    [1, 2, 3].reduce((sum, seed) => sum + run({ ...guide, counts }, { hours: 16, seed, range: false }).hourly, 0);
  assert.ok(honey({ ...counts, Spicy: 11, Precise: 12 }) < 1.01 * honey(counts));
}
