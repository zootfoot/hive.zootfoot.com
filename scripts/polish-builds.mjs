// Picks the bees of the red, blue and white builds in public/data/builds.json by the honey estimate. The Python
// search only knows points, which can't tell how often marks, boosts and conversions line up.
//
//   node scripts/polish-builds.mjs [goal...]     for example red/boost; all nine without one
//
// Run it once after a sweep. A second run would start from its own result and give up more points.
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { badgePreset } from '../public/js/account/badges.js';
import { PRESETS } from '../public/js/account/presets.js';
import { readAccount } from '../public/js/account/read.js';
import { predictHive, setBadgeData } from '../public/js/forecast.js';
import { goalScores, scoreHive } from '../public/js/solver.js';
import { matchCombos } from '../public/js/swaps.js';

const file = (name) => new URL(`../public/data/${name}.json`, import.meta.url);
const read = (name) => JSON.parse(readFileSync(file(name), 'utf8'));
const goalOf = (row) => row.profile + '/' + row.mode;

// The points a build has to keep. Hives of top players score about 10% fewer than the best possible. Goals without
// reports of real hives to check the estimate against have to stay closer.
const pointsKept = (goal) => (['red/boost', 'red/ai', 'blue/macro'].includes(goal) ? 0.9 : 0.95);
const WORTH = 1.015; // smaller gains are mostly luck
const TRIED = 6; // bees to add, and to give up, that are tried in pairs

const [badges, scores, combos, bees, { items: beequips, native }] = [
  'badges',
  'scores',
  'combos',
  'bees',
  'beequips'
].map(read);
const byName = Object.fromEntries(
  Object.values(read('items'))
    .flat()
    .map((i) => [i.name, i])
);
setBadgeData(badges);
const accounts = Object.fromEntries(
  Object.entries(PRESETS).map(([color, preset]) => {
    const state = { ...preset, beequips: [], badges: badgePreset(badges, 'gm') };
    return [color, readAccount({ state, byName, badgeData: badges })];
  })
);

const honey = (row, hours = 8, seed = 1) =>
  predictHive(row, { ...accounts[row.profile], hours, seed, range: false }).hourly;
// Averages two long runs. Results are reported with other seeds than the ones that picked the bees.
const steady = (row, seed = 1) => (honey(row, 24, seed) + honey(row, 24, seed + 1)) / 2;

const count = (layout) => {
  const counts = {};
  for (const { bee } of layout) if (bee) counts[bee] = (counts[bee] || 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1]));
};

function withLayout(row, layout) {
  const { combos: worth, support } = goalScores(scores, row.profile, row.mode);
  const active = matchCombos(layout, combos).map((c) => ({ ...c, points: Number((worth[c.id] || 0).toFixed(3)) }));
  const next = { ...row, layout, active, counts: count(layout) };
  const { points, coverage } = scoreHive(next, scores);
  for (const [ability, c] of Object.entries(coverage))
    c.points = Number(
      support[ability]
        .slice(0, c.total)
        .reduce((a, b) => a + b, 0)
        .toFixed(4)
    );
  const before = row.control?.counts;
  const changes = {};
  for (const bee of Object.keys({ ...before, ...next.counts })) {
    const n = (next.counts[bee] || 0) - (before?.[bee] || 0);
    if (n) changes[bee] = n;
  }
  return { ...next, points, coverage, ...(before && { control: { ...row.control, changes } }) };
}

const canWear = (cell, g) => {
  const rule = beequips[g.item];
  return (
    rule.hosts.includes(cell.bee) &&
    (!rule.mutation || (rule.mutation === true ? cell.mutation : cell.mutation === rule.mutation)) &&
    !g.grants.some((a) => native[a]?.includes(cell.bee))
  );
};

// Put another bee in the first slot where that's possible. Bees in a combo stay: the estimate sees no gain from some
// combos, so it would give those up for nothing.
function replace(row, from, to) {
  const inCombo = new Set(row.active.flatMap((c) => c.cells));
  for (const [i, cell] of row.layout.entries()) {
    if (cell.bee !== from || inCombo.has(i)) continue;
    const layout = row.layout.map((c) => ({ ...c }));
    layout[i] = { ...cell, bee: to, mutation: null, gifted: true };
    delete layout[i].gear;
    if (cell.gear != null) {
      // Its beequip goes to the new bee, or to another one without a beequip.
      const gear = row.gear[cell.gear];
      const host = [layout[i], ...layout].find((c) => c.gear == null && canWear(c, gear));
      if (!host) continue;
      host.gear = cell.gear;
    }
    const next = withLayout(row, layout);
    if (row.active.every((c) => next.active.some((n) => n.id === c.id))) return [next];
  }
  return [];
}

function polish(start) {
  const floor = start.points * pointsKept(goalOf(start));
  let best = start;
  let value = steady(best);
  for (let round = 0; round < 12; round++) {
    // One bee less, or one more, says which pairs are worth trying.
    // Digital stays too: these builds assume no drives, but most players who own one have some.
    const idle = best.layout.filter((_, i) => !best.active.some((c) => c.cells.includes(i)));
    const spare = Object.keys(count(idle)).filter((bee) => bee !== 'Digital');
    const without = spare.map((bee) => {
      const i = best.layout.findIndex((c) => c.bee === bee);
      const layout = best.layout.filter((_, j) => j !== i);
      return [bee, honey({ ...best, layout, counts: count(layout) })];
    });
    const wanted = Object.keys(bees)
      .filter((bee) => goalScores(scores, best.profile, best.mode).bees[bee])
      .filter((bee) => bee !== 'Digital' && !(bees[bee].rarity === 'Event' && best.counts[bee]))
      .map((bee) => {
        const layout = [...best.layout, { bee, gifted: true, mutation: null }];
        return [bee, honey({ ...best, layout, counts: count(layout) })];
      });
    const top = (list) =>
      list
        .sort((a, b) => b[1] - a[1])
        .slice(0, TRIED)
        .map(([bee]) => bee);
    const [give, take] = [top(without), top(wanted)];
    const accepted = value;
    // The same lists usually hold for a few replacements.
    for (let again = 0; again < 3; again++) {
      const tried = give
        .flatMap((from) => take.filter((to) => to !== from).flatMap((to) => replace(best, from, to)))
        .filter((r) => r.points >= floor)
        .filter((r) => Object.entries(r.counts).every(([bee, n]) => n < 2 || bees[bee].rarity !== 'Event'))
        .map((row) => [row, honey(row)])
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([row]) => [row, steady(row)])
        .sort((a, b) => b[1] - a[1]);
      if (!tried.length || tried[0][1] < value * WORTH) break;
      [best, value] = tried[0];
    }
    if (value === accepted) break;
  }
  return best;
}

if (isMainThread) {
  const rows = read('builds');
  const only = process.argv.slice(2);
  const goals = Object.keys(PRESETS).flatMap((p) => ['boost', 'macro', 'ai'].map((m) => p + '/' + m));
  const wrong = only.filter((g) => !goals.includes(g));
  if (wrong.length) throw Error('Unknown goal ' + wrong.join(', ') + '. Use ' + goals.join(', '));
  const queue = rows
    .keys()
    .filter((i) => (only.length ? only : goals).includes(goalOf(rows[i])))
    .toArray();
  const total = queue.length;
  const before = structuredClone(rows);
  let done = 0;
  const threads = Math.max(1, Math.min(total, Math.floor(availableParallelism() * 0.75)));
  const work = Array.from({ length: threads }, () => {
    const worker = new Worker(new URL(import.meta.url));
    return new Promise((resolve, reject) => {
      const next = () => {
        const i = queue.shift();
        if (i !== undefined) return worker.postMessage({ i, row: rows[i] });
        worker.terminate();
        resolve();
      };
      worker.on('error', reject);
      worker.on('message', ({ i, row }) => {
        rows[i] = row;
        console.log(`${++done}/${total}`, goalOf(row), row.slots + ' slots', row.budget);
        next();
      });
      next();
    });
  });
  await Promise.all(work);

  // More beequips never make less honey: a build that beats the ones with more room takes their place.
  for (const goal of only.length ? only : goals) {
    const list = rows
      .keys()
      .filter((i) => goalOf(rows[i]) === goal)
      .toArray();
    const value = new Map(list.map((i) => [i, steady(rows[i], 3)]));
    for (const i of list.toSorted((a, b) => rows[a].budget - rows[b].budget || rows[a].slots - rows[b].slots)) {
      const fits = list.filter((j) => rows[j].gear.length <= rows[i].slots && rows[j].spend <= rows[i].budget);
      const best = fits.reduce((a, b) => (value.get(b) > value.get(a) ? b : a), i);
      const { slots, budget } = rows[i];
      rows[i] = { ...rows[best], slots, budget };
      value.set(i, value.get(best));
      const was = before[i];
      console.log(
        goal,
        `${slots} slots ${budget}:`,
        `${(steady(was, 3) / 1e12).toPrecision(3)}T to ${(value.get(i) / 1e12).toPrecision(3)}T,`,
        `${was.points} to ${rows[i].points} points`
      );
    }
  }
  writeFileSync(file('builds'), JSON.stringify(rows));
} else {
  parentPort.on('message', ({ i, row }) => parentPort.postMessage({ i, row: polish(row) }));
}
