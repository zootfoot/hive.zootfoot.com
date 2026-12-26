// Simple: the best combos the bees in the uploaded hive can make, planned again after every change.
import { comboItem } from './combo-item.js';
import { renderEstimate } from './estimate.js';
import { Hive } from './hive.js';
import { lockedSlots } from './locks.js';
import {
  emptyHive,
  limitsLeft,
  mutatedCells,
  planHolds,
  planState,
  readForm,
  restorePlan,
  show,
  syncWorkspace
} from './plan.js';
import { arrangeHive, goalScores } from './solver.js';
import { data, meta, swap } from './state.js';
import { matchCombos, rosterCombos, tidyHive } from './swaps.js';
import { $, el, isSimple, playstyle, showView } from './ui.js';
import { review } from './your-hive.js';

let site;
data.then((d) => (site = d)).catch(() => {}); // the page already says that the data didn't load

const isFull = () => Boolean(swap.hive?.every((b) => b.bee));
const inputs = () =>
  JSON.stringify([
    'simple',
    $('profile').value,
    playstyle.value,
    $('swappers').value,
    meta.locks,
    meta.picks,
    swap.hive.map((b) => [b.bee, b.gifted, b.mutation]) // last, see planHolds
  ]);

function autoPlan() {
  if (!isSimple() || !site || !meta.rows?.length) return;
  if (!isFull()) {
    if (swap.hive && meta.build) {
      meta.build = null;
      swap.planned = false;
      syncWorkspace(true);
    }
    return renderPicks();
  }
  const key = inputs();
  if (meta.build && planHolds(key)) return;
  const o = limitsLeft(readForm(), site);
  const plan = arrangeHive(
    {
      ...o,
      slots: 0,
      budget: 0,
      keepGear: undefined,
      always: undefined, // Simple has its own picks
      never: undefined,
      upgrade: { max_slot_changes: 0, max_swaps: o.upgrade.max_swaps, by_rarity: {} }
    },
    { rows: meta.rows, patterns: site.combos, metadata: site.bees, solverData: site.scores, beequips: site.beequips },
    meta.picks
  );
  const tidy = meta.picks.tidy && tidyHive(plan.layout, site.combos, site.bees, lockedSlots(plan.layout));
  if (tidy) {
    plan.layout = tidy.map((b, i) => ({ ...b, c: (i % 5) + 1, r: Math.floor(i / 5) + 1 }));
    plan.active = matchCombos(tidy, site.combos);
  }
  // A new hive opens its plan. Someone fixing the scan or filling in slots stays with their own hive.
  const stay = !$('swapView').hidden && (swap.planned || swap.edit);
  // Set before syncWorkspace, which gets back here.
  Object.assign(meta, { build: plan, working: null, inputs: key });
  swap.planned = true;
  $('pickNote').textContent = '';
  syncWorkspace(Boolean(stay));
  show(plan);
}
document.addEventListener('hivechange', autoPlan);

function toggle({ id, name }, on) {
  const { want, skip } = meta.picks;
  const others = (list) => list.filter((x) => x !== id);
  const picks = on ? { want: [...others(want), id], skip: others(skip) } : { want: others(want), skip: [...skip, id] };
  meta.picks = { ...meta.picks, ...picks };
  autoPlan();
  // Combos that lost to this one don't come back by themselves later.
  const active = new Set(meta.build.active.map((c) => c.id));
  meta.picks = {
    ...meta.picks,
    want: meta.picks.want.filter((x) => active.has(x)),
    skip: meta.picks.skip.filter((x) => !active.has(x))
  };
  meta.inputs = inputs();
  if (active.has(id) === on) return;
  $('pickNote').textContent = on
    ? `${name} doesn't fit within your Slot-Swappers${lockedSlots(swap.hive).size ? ' and locked slots' : ''}.`
    : `${name} stays, because no other combo needs its bees.`;
}
$('resetPicks').onclick = () => {
  meta.picks = { ...meta.picks, want: [], skip: [] };
  autoPlan();
};
document.addEventListener('prettify', () => {
  meta.picks = { ...meta.picks, tidy: !meta.picks.tidy };
  autoPlan();
});

function renderPicks() {
  if (!isSimple() || !site) return;
  const list = $('picks'),
    svg = $('metaHive');
  const focused = document.activeElement?.closest('#picks li')?.dataset.id;
  list.replaceChildren();
  $('resetPicks').hidden = !meta.picks.want.length && !meta.picks.skip.length;
  if (!isFull() || !meta.build) {
    $('pickNote').textContent = '';
    el(list, 'li', 'text-sm text-stone-400', swap.hive ? 'Fill every slot to see your combos.' : 'No combos.');
    return;
  }
  const { active, profile, mode } = meta.build;
  const mutated = mutatedCells(meta.build);
  const add = (combo, on, tag) => {
    const toMutate = on && mutated ? combo.cells.filter((i) => mutated.has(i)).length : undefined;
    const li = comboItem(list, site, combo, () => toggle(combo, !on), tag, toMutate);
    el(
      li.querySelector('div > div'),
      'span',
      'ml-auto shrink-0 rounded px-2 py-0.5 text-xs font-medium ' +
        (on ? 'bg-stone-700 text-stone-300' : 'bg-amber-400/15 text-amber-300'),
      on ? 'Remove' : 'Add'
    );
    if (!on) return;
    li.onmouseenter = () => Hive.focus(svg, combo.cells, [combo.id]);
    li.onmouseleave = () => Hive.focus(svg);
  };
  const before = new Set(matchCombos(swap.hive, site.combos).map((c) => c.id));
  for (const c of active) add(c, true, before.has(c.id) ? undefined : 'New');
  if (!active.length) el(list, 'li', 'text-sm text-stone-400', 'No combos.');

  const weights = goalScores(site.scores, profile, mode).combos;
  const on = new Set(active.map((c) => c.id));
  const others = rosterCombos(swap.hive, site.combos)
    .filter(({ pattern }) => !on.has(pattern.id))
    .sort((a, b) => (weights[b.pattern.id] || 0) - (weights[a.pattern.id] || 0) || Number(b.ready) - Number(a.ready));
  if (others.length) el(list, 'li', 'pt-2 text-sm font-medium text-stone-300', `Also possible (${others.length})`);
  for (const { pattern } of others) add(pattern, false);
  // Drawing the list again drops the keyboard focus.
  if (focused) list.querySelector(`[data-id="${focused}"] button`)?.focus({ preventScroll: true });
}
document.addEventListener('metachange', renderPicks);

// 'input' comes before 'change', and the sidebar plans on both.
$('viewMode').oninput = () => {
  showView();
  if (isSimple()) {
    const parked = planState(false);
    const { locks } = meta;
    if (!swap.hive) emptyHive();
    Object.assign(meta, { parked, locks, build: null, working: null });
    swap.planned = false;
    return autoPlan();
  }
  const { parked } = meta;
  meta.parked = null;
  if (parked) return restorePlan(parked);
  meta.build = null;
  if (swap.hive) review();
  else renderEstimate();
};
