import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './data.js';
import { hiveSteps, isReplacement, matchCombos, withLocks } from '../public/js/swaps.js';
import { attachUserGear, inferHiveGoal, solveInBrowser, solveUpgrade } from '../public/js/solver.js';
import { predictHive, setBadgeData } from '../public/js/forecast.js';
const ctx = {
  rows: data('builds'),
  patterns: data('combos'),
  metadata: data('bees'),
  solverData: data('scores')
};
const defaults = { profile: 'blue', mode: 'macro', slots: 13, budget: 100, level: 20, digital: true };
const basic = () => Array.from({ length: 50 }, () => ({ bee: 'Basic', gifted: false, mutation: null }));
const solve = (current_hive, upgrade, options = {}) =>
  solveInBrowser({ ...defaults, ...options, current_hive, upgrade }, ctx);
const bee = ({ bee, gifted, mutation }) => ({ bee, gifted: gifted !== false, mutation: mutation || null });

function replay(original, build) {
  const grid = original.map(bee);
  const { changes, swaps } = build.upgrade_plan;
  for (const step of changes) {
    assert.equal(grid[step.index].bee, step.from_bee);
    grid[step.index] = { bee: step.to_bee, gifted: step.gifted, mutation: step.mutation };
  }
  for (const { index: i, other: j, from_bee, to_bee } of swaps) {
    assert.equal(grid[i].bee, from_bee);
    assert.equal(grid[j].bee, to_bee);
    [grid[i], grid[j]] = [grid[j], grid[i]];
  }
  assert.deepEqual(grid, build.layout.map(bee));
  assert.deepEqual(matchCombos(grid, ctx.patterns), build.active);
  const assigned = build.layout.flatMap((x) => (x.gear == null ? [] : [x.gear])).sort((a, b) => a - b);
  assert.deepEqual(
    assigned,
    build.gear.map((_, i) => i)
  );
  assert.ok(build.spend <= build.budget && build.gear.length <= build.slots);
  assert.equal(Math.round(build.gear.reduce((sum, g) => sum + Number(g.high), 0) * 100), Math.round(build.spend * 100));
}

test('zero replacements preserves all gifts and mutations while allowing swaps', () => {
  const source = solve(null, {}).layout.reverse().map(bee);
  source[0].gifted = false;
  source[0].mutation = 'Attack';
  const b = solve(source, { max_slot_changes: 0, max_swaps: 3 });
  assert.equal(b.upgrade_plan.changes.length, 0);
  assert.ok(b.upgrade_plan.swaps.length > 0 && b.upgrade_plan.swaps.length <= 3);
  replay(source, b);
});

test('full replacement budget with swappers converges to the exact empty-hive target', () => {
  const opts = { profile: 'red', mode: 'boost', budget: 1000, slots: 13, level: 20, digital: true };
  const target = solveInBrowser(opts, { ...ctx, beequips: catalog });
  const source = target.layout.map((c) => ({ bee: c.bee, gifted: true, mutation: null })).reverse();
  const upgraded = solveInBrowser(
    { ...opts, current_hive: source, upgrade: { max_slot_changes: 50, max_swaps: 25 } },
    { ...ctx, beequips: catalog }
  );
  assert.deepEqual(upgraded.layout.map(bee), target.layout.map(bee));
  assert.deepEqual(
    upgraded.active.map((c) => c.id),
    target.active.map((c) => c.id)
  );
  assert.deepEqual(upgraded.gear, target.gear);
  assert.equal(upgraded.spend, target.spend);
  assert.equal(upgraded.points, target.points);
  replay(source, upgraded);
});

test('blue Tadpole alts trim main-hive Tadpoles in favor of Buoyant and Diamond bees', () => {
  const baseOpts = { profile: 'blue', mode: 'macro', budget: 1000, slots: 13, level: 20, digital: true };
  const solo = solveInBrowser({ ...baseOpts, alts: { tadpole: 0 } }, ctx);
  const twoAlts = solveInBrowser({ ...baseOpts, alts: { tadpole: 2 } }, ctx);
  const fourAlts = solveInBrowser({ ...baseOpts, alts: { tadpole: 4 } }, ctx);
  assert.ok(twoAlts.counts.Tadpole < solo.counts.Tadpole, '2 tad alts should trim main Tadpoles');
  assert.equal(fourAlts.counts.Tadpole, 6, 'the main hive keeps at least 6 Tadpoles');
  assert.ok(
    twoAlts.counts.Buoyant + twoAlts.counts.Diamond > solo.counts.Buoyant + solo.counts.Diamond,
    'trimmed Tadpoles should convert to Buoyant/Diamond'
  );
});

test('total replacements and all incoming rarity caps apply together', () => {
  const by_rarity = { Rare: 0, Epic: 0, Legendary: 1, Mythic: 2, Event: 0 };
  for (const max_slot_changes of [0, 1, 3, 50]) {
    const source = basic();
    const b = solve(source, { max_slot_changes, max_swaps: 0, by_rarity });
    assert.equal(b.upgrade_plan.swaps.length, 0);
    assert.equal(b.upgrade_plan.changes.length, Math.min(3, max_slot_changes));
    const remaining = { ...by_rarity };
    for (const step of b.upgrade_plan.changes) assert.ok(--remaining[ctx.metadata[step.to_bee].rarity] >= 0);
    replay(source, b);
  }
});

test('beequip capacity selects its own target for an unrestricted upload', () => {
  const plans = [13, 15].map((slots) => {
    // Start with a species absent from both target builds. Existing gifts
    // and mutations must never be silently upgraded just to match a template.
    const source = basic().map((c) => ({ ...c, bee: 'Rascal' }));
    const b = solve(source, { max_slot_changes: 50, max_swaps: 50 }, { mode: 'ai', budget: 1000, slots });
    const row = ctx.rows.find((r) => r.profile === 'blue' && r.mode === 'ai' && r.slots === slots && r.budget === 1000);
    assert.deepEqual(b.layout.map(bee), row.layout.map(bee));
    assert.equal(b.spend, row.spend);
    replay(source, b);
    return b;
  });
  assert.ok(plans[0].gear.length < plans[1].gear.length);
});

test('short hives never pay for unassigned gear, and zero signs buys nothing', () => {
  const source = basic().slice(0, 12);
  for (const budget of [0, 25, 100]) {
    const b = solve(source, { max_slot_changes: 8, max_swaps: 2 }, { budget, slots: 5 });
    assert.equal(b.layout.length, 12);
    if (!budget) assert.equal(b.gear.length, 0);
    replay(source, b);
  }
});

const catalog = data('beequips');
const uploaded = (layout, options = {}) =>
  solveInBrowser(
    {
      ...defaults,
      profile: 'red',
      mode: 'boost',
      budget: 1000,
      ...options,
      current_hive: layout,
      upgrade: { max_slot_changes: 0, max_swaps: 0 }
    },
    { ...ctx, beequips: catalog }
  );

test('goal detection recognizes the six targets and leaves ambiguous uploads alone', () => {
  for (const profile of ['red', 'blue', 'white', 'attack', 'rbc', 'rbc-red']) {
    const ref = ctx.rows.find((r) => r.profile === profile && r.slots === 13 && r.budget === 1000);
    assert.equal(inferHiveGoal(ref.layout, ctx.rows, ctx.metadata), profile);
  }
  assert.equal(inferHiveGoal(basic(), ctx.rows, ctx.metadata), null);
});

test('a fixed hive missing four template hosts can still equip thirteen legal rolls', () => {
  const row = ctx.rows.find((r) => r.profile === 'red' && r.mode === 'boost' && r.slots === 13 && r.budget === 1000);
  const source = row.layout.map((b) => ({
    bee: ['Riley', 'Rad', 'Carpenter', 'Brave'].includes(b.bee) ? 'Spicy' : b.bee,
    gifted: true,
    mutation: null
  }));
  const old = solve(source, { max_slot_changes: 0 }, { profile: 'red', mode: 'boost', budget: 1000 });
  assert.ok(old.gear.length < 13);
  const b = uploaded(source);
  assert.equal(b.gear.length, 13);
  assert.deepEqual(b.layout.map(bee), source);
  replay(source, b);
  const counts = {};
  for (const cell of b.layout) {
    if (cell.gear == null) continue;
    const g = b.gear[cell.gear],
      rule = catalog.items[g.item];
    assert.ok(rule.hosts.includes(cell.bee));
    assert.ok(!rule.mutation);
    assert.ok(!g.grants.some((a) => catalog.native[a]?.includes(cell.bee)));
    counts[g.item] = (counts[g.item] || 0) + 1;
    assert.ok(counts[g.item] <= rule.limit);
  }
});

test('restricted beequip assignments explain unused slots and respect the budget', () => {
  const grid = basic();
  const free = uploaded(grid, { budget: 0 });
  assert.equal(free.gear.length, 0);
  assert.match(free.gearReason, /signs/);
  const short = uploaded(grid.slice(0, 3), { slots: 15 });
  assert.ok(short.gear.length <= 3);
  assert.match(short.gearReason, /eligible/);
  for (const budget of [1, 5, 25, 100, 1000]) {
    const b = uploaded(grid, { budget, slots: 15, level: 10 });
    replay(grid, b);
    for (const g of b.gear) {
      const rule = catalog.items[g.item];
      assert.ok(!rule.gifted && !rule.mutation && rule.level <= 10);
    }
  }
});

test('reoptimizing a manual Vicious to Spicy edit keeps it even with replacement budget', () => {
  const row = ctx.rows.find((r) => r.profile === 'attack' && r.slots === 13 && r.budget === 1000);
  const source = row.layout.map((b) =>
    b.bee === 'Vicious' ? { bee: 'Spicy', gifted: false, mutation: null, editedFrom: 'Vicious' } : bee(b)
  );
  for (const max_slot_changes of [0, 10, 50]) {
    const result = solve(
      source,
      { max_slot_changes, max_swaps: 25 },
      { profile: 'attack', mode: 'boost', budget: 1000 }
    );
    assert.ok(!result.counts.Vicious);
    assert.ok(result.layout.some((b) => b.bee === 'Spicy' && !b.gifted));
    replay(source, result);
  }
});

test('allowing more swaps, replacements or signs never lowers the honey estimate', async () => {
  setBadgeData(data('badges'));
  const honey = (b) => predictHive(b, { hours: 2, range: false }).hourly;
  const row = ctx.rows.find((r) => r.profile === 'blue' && r.mode === 'boost' && r.slots === 13 && r.budget === 1000);
  const source = row.layout
    .map((b, i) => ({
      bee: i % 7 ? b.bee : ['Music', 'Vector', 'Ninja', 'Photon'][i % 4],
      gifted: true,
      mutation: null
    }))
    .reverse();
  const ownGear = { gear: row.gear.slice(0, 3), attach: (l) => l.map((b, i) => (i < 3 ? { ...b, gear: i } : b)) };
  const asIs = {
    ...row,
    layout: ownGear.attach(source),
    gear: ownGear.gear,
    active: matchCombos(source, ctx.patterns),
    counts: source.reduce((c, b) => ({ ...c, [b.bee]: (c[b.bee] || 0) + 1 }), {})
  };
  let last = honey(asIs);
  const earlier = [];
  for (const [max_swaps, max_slot_changes, budget] of [
    [0, 0, 0],
    [0, 0, 100],
    [25, 0, 100],
    [25, 3, 100],
    [25, 6, 1000]
  ]) {
    const upgrade = { max_swaps, max_slot_changes, by_rarity: { Event: 0 } };
    const options = { ...defaults, mode: 'boost', budget, size: 50, current_hive: source, upgrade };
    const plan = solveUpgrade(options, { ...ctx, beequips: catalog }, honey, { ownGear, earlier });
    const label = `${max_swaps} swaps, ${max_slot_changes} replacements, ${budget} signs`;
    assert.ok(honey(plan) >= last, label);
    last = honey(plan);
    earlier.push(plan);
    const { changes, swaps, used } = plan.upgrade_plan;
    assert.equal(used.slot_changes, changes.filter((c) => isReplacement(source, c)).length);
    assert.ok(used.slot_changes <= max_slot_changes && swaps.length <= max_swaps && plan.spend <= budget, label);
    assert.ok(!used.by_rarity.Event);
    const steps = hiveSteps(source, plan.layout);
    const replaced = steps.filter((s) => !s.swap && isReplacement(source, s)).length;
    if (steps.filter((s) => s.swap).length <= max_swaps) assert.ok(used.slot_changes <= replaced, label);
    if (plan.spend) replay(source, plan);
  }
});

test('an upgrade counts owned beequips in every plan and adds the one bee a good combo needs', async () => {
  setBadgeData(data('badges'));
  const honey = (b) => predictHive(b, { hours: 4, range: false }).hourly;
  const bees = { Spicy: 14, Precise: 11, Vector: 11, Baby: 3, Music: 2 };
  for (const bee of ['Basic', 'Bear', 'Carpenter', 'Fire', 'Fuzzy', 'Photon', 'Rad', 'Rage', 'Riley']) bees[bee] = 1;
  const source = Object.entries(bees)
    .flatMap(([bee, n]) => Array.from({ length: n }, () => ({ bee, gifted: true, mutation: null })))
    .map((_, i, all) => all[(i * 7) % 50]);
  const smiley = { item: 'Smiley Sticker', roll: 'Honey Mark + 14 Md', grants: ['Honey Mark'], high: 0 };
  const ownGear = { gear: [smiley, smiley], attach: (l) => l.map((b, i) => (i < 2 ? { ...b, gear: i } : b)) };
  const options = { ...defaults, profile: 'red', mode: 'boost', budget: 0, size: 50, current_hive: source };
  const upgrade = { max_slot_changes: 1, max_swaps: 25, by_rarity: {} };
  const plan = solveUpgrade({ ...options, upgrade }, { ...ctx, beequips: catalog }, honey, { ownGear });
  const { to_bee } = plan.upgrade_plan.changes.find((c) => isReplacement(source, c));
  assert.ok(!bees[to_bee]);
  assert.ok(plan.active.some(({ id }) => ctx.patterns.find((p) => p.id === id).slots.some((s) => s.bee === to_bee)));
  assert.equal(plan.gear.length, 2);
  assert.ok(plan.upgrade_plan.used.slot_changes <= 1 && plan.upgrade_plan.swaps.length <= 25);
  replay(source, plan);
});

test('a red boost hive gives up Vicious and its combo, but not the Event bees that matter', async () => {
  setBadgeData(data('badges'));
  const honey = (b) => predictHive(b, { hours: 4, range: false }).hourly;
  const bees = { Spicy: 11, Precise: 11, Vector: 10, Baby: 3, Music: 2 };
  const singles = 'Basic Bear Carpenter Digital Fire Fuzzy Hasty Photon Rad Riley Shocked Tabby Vicious';
  for (const bee of singles.split(' ')) bees[bee] = 1;
  const roster = Object.entries(bees).flatMap(([bee, n]) => Array(n).fill({ bee, gifted: true, mutation: null }));
  const trap = ctx.patterns.find((c) => c.name === 'Triangle Trap');
  const source = [];
  trap.places[0].forEach((i, j) => {
    const { bee } = trap.slots[j];
    const from = roster.findIndex((b) => b.bee === bee);
    source[i] = { ...(from < 0 ? { bee, gifted: true } : roster.splice(from, 1)[0]), mutation: trap.mutation };
  });
  for (let i = 0; i < 50; i++) source[i] ??= roster.shift();
  assert.ok(matchCombos(source, ctx.patterns).some((c) => c.id === trap.id));
  const upgrade = { max_slot_changes: 5, max_swaps: 25, by_rarity: {} };
  const options = { ...defaults, profile: 'red', mode: 'boost', budget: 0, size: 50, digital: true };
  const plan = solveUpgrade({ ...options, current_hive: source, upgrade }, ctx, honey);
  assert.ok(!plan.counts.Vicious);
  for (const bee of ['Bear', 'Digital', 'Photon', 'Tabby']) assert.equal(plan.counts[bee], 1, bee);
  replay(source, plan);
});

test('empty slots are filled for free, within the limits by rarity', async () => {
  setBadgeData(data('badges'));
  const honey = (b) => predictHive(b, { hours: 1, range: false }).hourly;
  const source = Array.from({ length: 30 }, () => ({ bee: null, gifted: false, mutation: null }));
  source[4] = { bee: 'Basic', gifted: true, mutation: null };
  source[7] = { bee: 'Bear', gifted: true, mutation: null };
  const options = { ...defaults, profile: 'red', mode: 'boost', budget: 0, size: 30, current_hive: source };
  const upgrade = { max_slot_changes: 0, max_swaps: 0, by_rarity: { Mythic: 3, Event: 0 } };
  const plan = solveUpgrade({ ...options, upgrade }, ctx, honey);
  assert.equal(plan.layout.length, 30);
  assert.ok(plan.layout.every((b) => ctx.metadata[b.bee]));
  assert.equal(plan.layout[4].bee, 'Basic');
  assert.equal(plan.layout[7].bee, 'Bear');
  assert.equal(plan.layout.filter((b) => ctx.metadata[b.bee].rarity === 'Mythic').length, 3);
  assert.equal(plan.layout.filter((b) => ctx.metadata[b.bee].rarity === 'Event').length, 1);
  assert.equal(source[0].bee, null, 'the hive itself is left alone');
});

test('an empty hive gets at least the ready-made build, whatever the replacement limit', () => {
  const current_hive = Array.from({ length: 50 }, () => ({ bee: null, gifted: false, mutation: null }));
  const upgrade = { max_slot_changes: 0, max_swaps: 0, by_rarity: {} };
  // Fewer signs than the best build for this goal, where the ready-made one used to win.
  const options = { ...defaults, profile: 'rbc-red', slots: 15, budget: 300 };
  const points = (b) => b.points;
  const ready = points(solveInBrowser(options, { ...ctx, beequips: data('beequips') }));
  for (const from of ['build', 'hive']) {
    const o = { ...options, current_hive, upgrade };
    assert.ok(points(solveUpgrade(o, { ...ctx, beequips: data('beequips') }, points, { from })) >= ready - 1e-9, from);
  }
  // A value that only another playstyle's build has shows that those are tried too.
  const ai = ctx.rows.find((r) => r.profile === 'red' && r.mode === 'ai' && r.slots === 13 && r.budget === 1000);
  const like = (b) => -Object.keys(ai.counts).reduce((n, k) => n + Math.abs(ai.counts[k] - (b.counts[k] || 0)), 0);
  const o = { ...defaults, profile: 'red', mode: 'boost', budget: 1000, slots: 13, current_hive, upgrade };
  assert.ok(like(solveUpgrade(o, ctx, like)) === 0);
});

test('with no limits a hive gets the same plan as an empty one, within its swaps', () => {
  const source = ctx.rows.find((r) => r.profile === 'blue').layout.map(bee);
  const empty = source.map(() => ({ bee: null, gifted: false, mutation: null }));
  const run = (current_hive, max_swaps, scratch) => {
    const upgrade = { max_slot_changes: 50, max_swaps, by_rarity: {} };
    const o = { ...defaults, profile: 'red', current_hive, upgrade };
    return solveUpgrade(o, ctx, (b) => b.points, { from: 'build', scratch });
  };
  const plan = run(source, 50, true);
  assert.equal(plan.points, run(empty, 0).points);
  replay(source, plan);
  assert.ok(plan.upgrade_plan.swaps.length <= 50);
  const few = plan.upgrade_plan.swaps.length - 1;
  assert.ok(few >= 0);
  assert.deepEqual(run(source, few, true).layout.map(bee), source, 'too few swaps leaves the hive alone');
});

test('a budget above that of the ready-made builds buys better rolls', () => {
  const beequips = data('beequips');
  const current_hive = Array.from({ length: 50 }, () => ({ bee: null, gifted: false, mutation: null }));
  const upgrade = { max_slot_changes: 0, max_swaps: 0, by_rarity: {} };
  const plan = (budget, profile = 'red') => {
    const o = { ...defaults, profile, mode: 'boost', slots: 13, budget, current_hive, upgrade };
    return solveUpgrade(o, { ...ctx, beequips }, (b) => b.points, { from: 'build' });
  };
  const [small, big] = [plan(1000), plan(2100)];
  const shades = ({ gear }) => gear.find((g) => g.item === 'Pink Shades').roll;
  assert.ok(big.spend > 1500 && big.spend <= 2100, String(big.spend));
  const worn = ({ gear }) => gear.reduce((sum, g) => sum + g.points, 0);
  assert.ok(worn(big) > worn(small));
  // The goals that go by points.
  for (const goal of ['attack', 'rbc']) assert.ok(plan(2100, goal).points > plan(1000, goal).points, goal);
  assert.notEqual(shades(big), shades(small));
});

test('a combo that needs several new bees is found, unless the limit is too low', () => {
  const FERTILE = 'HC496'; // Basic, Bear, Festive and Fuzzy, all with Gather Amount
  const red = ctx.rows.find((r) => r.profile === 'red' && r.mode === 'boost' && r.slots === 13 && r.budget === 1000);
  const others = ['Basic', 'Bear', 'Festive', 'Fuzzy'];
  const source = red.layout
    .map(bee)
    .map((b) => ({ ...b, mutation: null, bee: others.includes(b.bee) ? 'Spicy' : b.bee }));
  source[7].bee = 'Bear'; // only needs the mutation, which doesn't count as a replacement
  const has = (plan) => plan.active.some((c) => c.id === FERTILE);
  const plan = (max_slot_changes, from = 'combo') => {
    const upgrade = { max_slot_changes, max_swaps: 50, by_rarity: {} };
    const o = { ...defaults, profile: 'red', mode: 'boost', current_hive: source, upgrade };
    return solveUpgrade(o, ctx, (b) => (has(b) ? 1 : 0), { from });
  };
  const three = plan(3);
  assert.ok(has(three));
  replay(source, three);
  assert.equal(three.upgrade_plan.used.slot_changes, 3);
  assert.equal(three.layout.filter((b) => b.bee === 'Bear').length, 1);
  assert.ok(!has(plan(2)));
  // With the bees already there it takes no replacements, not even when one isn't gifted.
  others.forEach((bee, i) => (source[i * 9 + 7].bee = bee));
  source[7].gifted = false;
  const none = plan(0, 'hive');
  assert.ok(has(none));
  replay(source, none);
  assert.equal(none.upgrade_plan.used.slot_changes, 0);
});

test('an earlier plan that filled empty slots does not get past a new rarity limit', () => {
  const current_hive = Array.from({ length: 30 }, () => ({ bee: null, gifted: false, mutation: null }));
  const plan = (by_rarity, earlier) => {
    const upgrade = { max_slot_changes: 0, max_swaps: 0, by_rarity };
    return solveUpgrade({ ...defaults, current_hive, upgrade }, ctx, (b) => b.points, { earlier });
  };
  const mythics = ({ layout }) => layout.filter((b) => ctx.metadata[b.bee].rarity === 'Mythic').length;
  const free = plan({});
  assert.ok(mythics(free) > 0);
  assert.equal(mythics(plan({ Mythic: 0 }, [free])), 0);
});

test('locked bees and combos survive every kind of plan', () => {
  const { layout } = ctx.rows.find((r) => r.profile === 'red' && r.mode === 'boost');
  const hive = layout.map(bee);
  const active = matchCombos(hive, ctx.patterns);
  // A combo that gives a red hive nothing, and a bee it wouldn't keep.
  const combo = active.at(-1);
  for (const i of combo.cells) hive[i].locked = combo.id;
  const single = hive.findIndex((b) => !b.locked && !active.some((c) => c.cells.includes(hive.indexOf(b))));
  hive[single] = { bee: 'Bumble', gifted: true, mutation: null, locked: true };
  const options = { ...defaults, profile: 'blue', mode: 'macro', current_hive: hive };
  for (const [from, max_slot_changes] of [
    ['build', 50],
    ['hive', 10],
    ['combo', 10]
  ]) {
    const plan = solveUpgrade(
      { ...options, upgrade: { max_slot_changes, max_swaps: 20, by_rarity: {} } },
      ctx,
      (p) => p.points,
      { from }
    );
    for (const [i, b] of hive.entries()) if (b.locked) assert.deepEqual(bee(plan.layout[i]), bee(b), from);
    assert.ok(
      plan.active.some((c) => c.id === combo.id),
      from
    );
    assert.ok(plan.upgrade_plan.used.slot_changes > 0, from);
  }
});

test('a bee kept without its slot stays in the hive but can move', () => {
  const { layout } = ctx.rows.find((r) => r.profile === 'red' && r.mode === 'boost');
  const hive = layout.map(bee);
  const active = matchCombos(hive, ctx.patterns);
  const counts = (h) => h.filter((b) => b.bee === 'Gummy').length;
  assert.equal(counts(hive), 0);
  // In the place of the combo that is worth the most, which has to come back around it.
  const at = active[0].cells[0];
  const gummy = { index: at, bee: 'Gummy', gifted: false, mutation: null };
  hive[at] = { bee: 'Gummy', gifted: false, mutation: null };
  const options = { ...defaults, profile: 'red', mode: 'boost', budget: 0, slots: 0 };
  const run = (from, max_slot_changes, locks) =>
    solveUpgrade(
      {
        ...options,
        current_hive: withLocks(hive, locks),
        upgrade: { max_slot_changes, max_swaps: 20, by_rarity: {} }
      },
      ctx,
      (p) => p.points - 50 * counts(p.layout), // gives it up whenever it may
      { from }
    );
  assert.equal(counts(run('build', 10, []).layout), 0);
  for (const [from, n] of [
    ['build', 50],
    ['hive', 10],
    ['combo', 10]
  ]) {
    const plan = run(from, n, [{ ...gummy, anywhere: true }]);
    assert.equal(counts(plan.layout), 1, from);
    assert.equal(run(from, n, [gummy]).layout[at].bee, 'Gummy', from);
  }
  // It moves when it's in the way: this combo then only fits in the place it had.
  const only = {
    ...ctx,
    patterns: ctx.patterns.map((p) => (p.id === active[0].id ? { ...p, places: [active[0].cells] } : p))
  };
  const upgrade = { max_slot_changes: 10, max_swaps: 20, by_rarity: {} };
  const current_hive = withLocks(hive, [{ ...gummy, anywhere: true }]);
  const plan = solveUpgrade({ ...options, current_hive, upgrade, always: [active[0].id] }, only, (p) => p.points, {
    from: 'hive'
  });
  assert.equal(plan.unmet, 0);
  assert.equal(counts(plan.layout), 1);
  assert.notEqual(plan.layout[at].bee, 'Gummy');
});

test('Always combos are in every plan and Never combos in none', () => {
  const { layout } = ctx.rows.find((r) => r.profile === 'red' && r.mode === 'boost');
  const hive = layout.map(bee);
  const active = matchCombos(hive, ctx.patterns);
  // The best combo the hive has, and one that gives it nothing and that it doesn't have.
  const weights = ctx.solverData.comboScores['red/boost'];
  const [{ id: never }] = active.toSorted((a, b) => (weights[b.id] || 0) - (weights[a.id] || 0));
  const always = ctx.patterns.find((p) => !weights[p.id] && p.slots.length === 3).id;
  assert.ok(!active.some((c) => c.id === always));
  const empty = hive.map(() => ({ bee: null, gifted: false, mutation: null }));
  const none = { max_slot_changes: 0, max_swaps: 3, by_rarity: {} };
  const some = { max_slot_changes: 10, max_swaps: 20, by_rarity: {} };
  for (const [current_hive, from, upgrade, rules] of [
    [hive, 'build', some, { always: [always], never: [never] }],
    [hive, 'hive', some, { always: [always], never: [never] }],
    [hive, 'combo', some, { always: [always], never: [never] }],
    [hive, 'build', none, { never: [never] }],
    [empty, 'build', { ...some, max_slot_changes: 50, max_swaps: 0 }, { always: [always], never: [never] }]
  ]) {
    const options = {
      ...defaults,
      profile: 'red',
      mode: 'boost',
      budget: 0,
      slots: 0,
      current_hive,
      upgrade,
      ...rules
    };
    const plan = solveUpgrade(options, ctx, (p) => p.points, { from });
    const ids = plan.active.map((c) => c.id);
    assert.ok(!rules.always || ids.includes(always), from + ' misses a combo');
    assert.ok(!ids.includes(never), from + ' has a combo it should not');
    assert.equal(plan.unmet, 0);
    assert.ok(plan.points < 500, 'the points are the normal ones');
    if (current_hive === empty) continue; // its steps count from the ready-made build
    const { used } = plan.upgrade_plan; // without the new mutations, which are free
    assert.ok(used.swaps <= upgrade.max_swaps && used.slot_changes <= upgrade.max_slot_changes);
    replay(current_hive, plan);
  }
});

test('two Always combos that need the same bee both fit by adding another one', () => {
  const [SONG, PUDDLE] = ['HC388', 'HC478']; // both have a Bumble
  const others = ['Bumble', 'Music', 'Bubble', 'Cool', 'Buoyant', 'Tadpole'];
  const source = basic().map((b, i) => ({ bee: others[i % 10] || 'Diamond', gifted: true, mutation: null }));
  source.forEach((b, i) => i > 9 && b.bee === 'Bumble' && (b.bee = 'Diamond'));
  const options = { ...defaults, mode: 'ai', budget: 0, slots: 0, current_hive: source, always: [SONG, PUDDLE] };
  const upgrade = { max_slot_changes: 2, max_swaps: 20, by_rarity: {} };
  const plan = solveUpgrade({ ...options, upgrade }, ctx, (p) => p.points, { from: 'hive' });
  assert.equal(plan.unmet, 0);
  assert.equal(plan.counts.Bumble, 2);
  replay(source, plan);
});

test('one search adds a bee that another combo has instead of taking it, and can find better plans', () => {
  const row = ctx.rows.find((r) => r.profile === 'blue' && r.mode === 'ai' && r.slots === 13 && r.budget === 100);
  const source = row.layout.map((b, i) => ({ bee: i % 5 ? b.bee : 'Buoyant', gifted: true, mutation: null }));
  const upgrade = { max_slot_changes: 2, max_swaps: 20, by_rarity: {} };
  const options = { ...defaults, mode: 'ai', budget: 0, slots: 0, current_hive: source, upgrade };
  const [combo, copies] = ['combo', 'copies'].map((from) => solveUpgrade(options, ctx, (p) => p.points, { from }));
  assert.ok(copies.points > combo.points);
  replay(source, copies);
});

test('with slack, a plan keeps gifted bees that are hardly worth replacing', () => {
  const row = ctx.rows.find((r) => r.profile === 'blue' && r.mode === 'ai' && r.slots === 13 && r.budget === 100);
  const upgrade = { max_slot_changes: 4, max_swaps: 20, by_rarity: {} };
  const plan = (gifted, slack) => {
    const source = row.layout.map((b, i) => ({ bee: i % 5 ? b.bee : 'Buoyant', gifted, mutation: null }));
    const options = { ...defaults, mode: 'ai', budget: 0, slots: 0, current_hive: source, upgrade };
    const next = solveUpgrade(options, ctx, (p) => p.points, { from: 'hive', slack });
    replay(source, next);
    return { points: next.points, replaced: next.upgrade_plan.used.slot_changes };
  };
  const [best, kept] = [plan(true, 0), plan(true, 0.02)];
  assert.ok(kept.replaced < best.replaced && kept.points >= 0.98 * best.points);
  assert.equal(plan(false, 0.02).replaced, plan(false, 0).replaced);
});

test('a plan keeps the beequips it has to and only buys others when it may', () => {
  const row = ctx.rows.find((r) => r.profile === 'red' && r.mode === 'boost' && r.slots === 13 && r.budget === 1000);
  const hive = row.layout.map(({ bee, gifted, mutation }) => ({ bee, gifted, mutation }));
  const smiley = { item: 'Smiley Sticker', roll: 'Honey Mark + 14 Md', grants: ['Honey Mark'], high: 0, keep: true };
  const plan = (options) =>
    solveUpgrade(
      { ...defaults, profile: 'red', mode: 'boost', budget: 1000, size: 50, current_hive: hive, ...options },
      { ...ctx, beequips: catalog },
      (p) => p.points,
      { ownGear: { gear: options.keepGear, attach: (l) => attachUserGear(l, options.keepGear, catalog) } }
    );
  const upgrade = { max_slot_changes: 0, max_swaps: 0, by_rarity: {} };
  const mine = [smiley, smiley];
  const own = plan({ upgrade, buyGear: false, keepGear: mine });
  assert.deepEqual([own.gear.length, own.spend, own.gearLeft], [2, 0, 0]);

  const more = plan({ upgrade, buyGear: true, keepGear: mine });
  assert.equal(more.gear.filter((g) => g.keep).length, 2);
  assert.ok(more.gear.length > 2 && more.gear.length <= 13 && more.spend > 0 && more.spend <= 1000);
  assert.ok(more.gear.filter((g) => g.item === 'Smiley Sticker').length <= catalog.items['Smiley Sticker'].limit);
  const wearers = more.layout.filter((b) => b.gear != null);
  assert.equal(new Set(wearers.map((b) => b.gear)).size, more.gear.length);
  for (const b of wearers) assert.ok(catalog.items[more.gear[b.gear].item].hosts.includes(b.bee));

  // Without a bee that can wear them they are left over, and the page says so.
  const wreath = { item: 'Festive Wreath', roll: '', grants: [], high: 0, keep: true };
  const none = hive.map((b) => (b.bee === 'Festive' ? { ...b, bee: 'Basic' } : b));
  const left = plan({ upgrade, buyGear: false, keepGear: [...mine, wreath], current_hive: none });
  assert.deepEqual([left.gear.length, left.gearLeft], [2, 1]);
  assert.match(left.gearReason, /1 of your beequips/);
});

test('a plan adds no mutation without a use and gives up ungifted bees before gifted ones', () => {
  setBadgeData(data('badges'));
  const honey = (b) => predictHive(b, { hours: 2, range: false }).hourly;
  const row = ctx.rows.find((r) => r.profile === 'blue' && r.mode === 'ai' && r.slots === 13 && r.budget === 1000);
  // Half of the Buoyants and Tadpoles are ungifted, and every fifth bee is one too many of those.
  const source = row.layout.map(({ bee }, i) => {
    const extra = i % 5 === 2 && ctx.metadata[bee].rarity !== 'Event';
    const name = extra ? ['Buoyant', 'Tadpole'][i % 2] : bee;
    return { bee: name, gifted: !['Buoyant', 'Tadpole'].includes(name) || i % 4 < 2, mutation: null };
  });
  const options = { ...defaults, mode: 'ai', budget: 0, size: 50, current_hive: source };
  for (const from of ['build', 'hive']) {
    const upgrade = { max_slot_changes: 6, max_swaps: 20, by_rarity: {} };
    const plan = solveUpgrade({ ...options, upgrade }, { ...ctx, beequips: catalog }, honey, { from });
    replay(source, plan);
    assert.ok(plan.upgrade_plan.used.slot_changes && plan.upgrade_plan.swaps.length <= 20);
    const mutates = (id) => ctx.patterns.find((p) => p.id === id).mutation;
    plan.layout.forEach((b, i) => {
      if (b.mutation)
        assert.ok(
          plan.active.some((c) => c.cells.includes(i) && mutates(c.id) === b.mutation),
          b.bee
        );
    });
    for (const name of ['Buoyant', 'Tadpole']) {
      const count = (layout, gifted) => layout.filter((b) => b.bee === name && (b.gifted !== false) === gifted).length;
      if (count(plan.layout, true) < count(source, true)) assert.equal(count(plan.layout, false), 0, name);
    }
  }
});

test('every beequip can be listed, and the ready-made builds only put them on bees that can wear them', () => {
  for (const name of ['Poinsettia', 'Snowglobe', 'Electric Candle', 'Pink Eraser', 'Demon Talisman'])
    assert.ok(catalog.items[name], name);
  assert.ok(!catalog.items.Poinsettia.hosts.includes('Spicy') && catalog.items.Poinsettia.hosts.includes('Tadpole'));
  for (const { layout, gear } of ctx.rows)
    for (const { bee, gear: j } of layout)
      if (j != null) assert.ok(catalog.items[gear[j].item].hosts.includes(bee), gear[j].item + ' on ' + bee);
});
