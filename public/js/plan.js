// The planned hive: goal settings, running the optimizer and editing its result.
import { account, accountReady } from './account/account.js';
import { comboItem, otherCombos, ruleSwitch } from './combo-item.js';
import { accountOptions, digitalDrives, HOURS, renderEstimate, renderTuning } from './estimate.js';
import { Hive } from './hive.js';
import { dropLocks, lockedBees, lockedSlots, lockOf, setLock, unlockAll } from './locks.js';
import { goalScores, scoreHive, solveInBrowser } from './solver.js';
import { changed, countOf, custom, data, DRIVES, loadJSON, meta, PICKUP, saves, statsView, swap } from './state.js';
import { HiveStats } from './stats.js';
import { renderHiveStats } from './stats-view.js';
import {
  followsPlan,
  hiveSteps,
  isReplacement,
  matchCombos,
  nextSteps,
  sameKind,
  stepEnds,
  swapComboIn,
  swapComboOut,
  tidyHive,
  withLocks
} from './swaps.js';
import {
  $,
  bloomSettings,
  download,
  EDIT_HINT,
  el,
  isSimple,
  LABELS,
  lockHiveSize,
  metrics,
  playstyle,
  rarityLimits,
  restoreForm,
  setStatus,
  short,
  showEditing
} from './ui.js';
import { doStep, undoHive } from './your-hive.js';

const gearName = (k) => (k === 'Horn Ornament' ? 'Toy Horn' : k);
const rollText = (r) => r.replaceAll('{HB}', 'Hive').replaceAll('{+Ability from wax}', '').trim();
function fill(select, keys, value) {
  select.replaceChildren(...keys.map((k) => new Option(LABELS[k] || k, k)));
  select.value = keys.includes(value) ? value : keys[0];
}

// Someone who listed their own beequips gets a plan with those, unless they choose otherwise. Scanned ones don't count
// until their stats are set.
function showBuyGear() {
  const on = custom.buyGear ?? !account.read().beequips.some((g) => !g.scanned);
  $('buyGear').checked = on;
  $('budget').disabled = !on;
  $('accountBox').classList.toggle('keep-all', !on);
}

function applyGoalSettings() {
  showBuyGear();
  const row = meta.rows.find((r) => r.profile === $('profile').value && r.mode === playstyle.value);
  if (!row) return;
  $('digital').checked = custom.digital ?? row.digital_available;
  for (const id of DRIVES) $(id).value = custom[id] ?? row.drives?.counts?.[id] ?? 0;
  $('blooms').value = custom.blooms ?? row.blooms?.perMinute ?? 0;
  drivesChanged();
  renderTuning();
  if (swap.hive || meta.build) renderEstimate();
}

// Nothing that belonged to the previous hive stays.
export const forgetHive = () => Object.assign(meta, { locks: [], picks: { want: [], skip: [] }, parked: null });

export function emptyHive() {
  forgetHive();
  meta.build = null;
  meta.working = null;
  meta.mode = null;
  meta.history = [];
  meta.before = null;
  meta.ticket++;
  showStale();
  $('metaHive').replaceChildren();
  $('buildPreview').hidden = $('swapView').hidden = $('swapDetails').hidden = true;
  $('inspectorPanel').hidden = false;
  for (const id of [
    'score',
    'metaCombos',
    'coverage',
    'gearSummary',
    'gearReason',
    'gear',
    'slotCompare',
    'counts',
    'control',
    'hiveStats'
  ]) {
    $(id).replaceChildren();
  }
  el($('metaCombos'), 'li', 'text-sm text-stone-400', 'No combos.');
  el($('coverage'), 'p', 'text-sm text-stone-400', 'No sources.');
  el($('gear'), 'li', 'text-sm text-stone-400', 'No beequips.');
  el($('counts'), 'span', 'text-sm text-stone-400', 'No bees.');
  renderEmptyMetrics();
  renderEstimate();
  renderHiveStats();
  $('emptyHive').hidden = false;
  Hive.empty($('emptyGrid'), Number($('size').value) || 50);
  renderTuning();
}

function renderEmptyMetrics() {
  if (meta.build || swap.hive) return;
  metrics($('buildMetrics'), [
    ['Gear slots', '0/' + Number($('slots').value)],
    ['Signs spent', '0'],
    ['Combos', '0']
  ]);
}
$('slots').addEventListener('input', renderEmptyMetrics);

export function syncWorkspace(original) {
  $('emptyHive').hidden = true;
  $('swapView').hidden = $('swapDetails').hidden = !original;
  $('buildPreview').hidden = $('inspectorPanel').hidden = original;
  for (const s of document.querySelectorAll('.viewSwitch')) s.hidden = !swap.planned;
  statsView.source = original ? 'yours' : 'meta';
  changed();
}
$('showPlan').onclick = () => {
  $('editor').hidden = true;
  if (!isSimple()) $('checkList').hidden = true;
  syncWorkspace(false);
  renderMeta();
  $('planShown').focus();
};

async function initMeta() {
  meta.rows = [];
  try {
    const [rows, d] = await Promise.all([loadJSON('builds'), data, accountReady]);
    meta.rows = rows;
    const { form } = saves.save.settings;
    restoreForm(form);
    statsView.level = Number($('level').value) || 20;
    fill($('profile'), ['red', 'blue', 'white', 'attack', 'rbc', 'rbc-red'], form.profile || account.initialGoal);
    for (const bee of Object.keys(d.bees).sort()) $('metaEditBee').add(new Option(bee, bee));
    $('metaEditMutation').add(new Option('None', ''));
    for (const m of new Set(d.combos.map((c) => c.mutation).filter(Boolean)))
      $('metaEditMutation').add(new Option(m, m));
    profileChanged(false, form.mode);
    emptyHive();
  } catch (err) {
    setStatus('Could not load builds. Reload to try again.', true);
    console.error(err);
  }
}

export function profileChanged(follow = true, mode = playstyle.value) {
  const modes = new Set(meta.rows.filter((r) => r.profile === $('profile').value).map((r) => r.mode));
  for (const radio of playstyle) radio.disabled = !modes.has(radio.value);
  playstyle.value = modes.has(mode) ? mode : 'boost';
  if (follow) account.followGoal($('profile').value);
  applyGoalSettings();
}
function drivesChanged() {
  $('drives').hidden = !$('digital').checked;
  const total = DRIVES.reduce((s, k) => s + Math.max(0, +$(k).value || 0), 0);
  $('driveText').textContent = total.toLocaleString('en-US') + ' of 2,000 drives';
}

// The bees to plan from. Locks made on a plan aren't in the uploaded hive yet.
function startHive() {
  // Looking at the original for comparison must not discard edits.
  const bees = meta.working || swap.hive;
  return bees && withLocks(bees, meta.locks, meta.build?.layout);
}

export function readForm() {
  const v = (id) => Math.max(0, +$(id).value || 0);
  const acc = account.read();
  const digital = $('digital').checked;
  const buyGear = $('buyGear').checked;
  // Without new ones the plan has all of them, but none is worth a much worse bee.
  const kept = buyGear ? acc.beequips.filter((g) => g.keep) : acc.beequips.map(({ keep, scanned, ...g }) => g);
  const o = {
    profile: $('profile').value,
    mode: playstyle.value,
    budget: buyGear ? v('budget') : 0,
    slots: v('slots'),
    buyGear,
    keepGear: !buyGear || kept.length ? kept.slice(0, v('slots')) : undefined,
    size: v('size'),
    level: v('level'),
    digital,
    drives: digitalDrives(),
    blooms: bloomSettings(),
    pickup: PICKUP[playstyle.value],
    amulets: acc.amulets,
    alts: acc.alts,
    badges: acc.badges,
    equipment: acc.equipment,
    // Left out when empty, so plans saved before these existed aren't out of date.
    ...(custom.always.length && { always: custom.always.toSorted() }),
    ...(custom.never.length && { never: custom.never.toSorted() })
  };
  const current = startHive();
  if (current) {
    const limit = (input) => (input.value === '' ? current.length : Number(input.value));
    o.current_hive = current;
    o.upgrade = {
      max_slot_changes: v('maxChanges'),
      max_swaps: v('swappers'),
      by_rarity: Object.fromEntries(rarityLimits().map((input) => [input.dataset.rarity, limit(input)]))
    };
  }
  return o;
}

async function solve(o) {
  const d = await data;
  const ctx = {
    rows: meta.rows,
    patterns: d.combos,
    metadata: d.bees,
    solverData: d.scores,
    beequips: d.beequips
  };
  // Without a hive, plan for an empty one, so it's tuned to the account too.
  const noHive = !o.current_hive;
  if (noHive) {
    const size = Math.min(50, Math.max(1, Math.round(o.size) || 50));
    const current_hive = Array.from({ length: size }, () => ({ bee: null, gifted: false, mutation: null }));
    o = { ...o, current_hive, upgrade: { max_slot_changes: size, max_swaps: 0, by_rarity: {} } };
  }

  const gear = account.read().beequips;
  const key = JSON.stringify([{ ...o, upgrade: 0, slots: 0, budget: 0 }, gear, meta.assume]);
  if (earlier.key !== key) earlier = { key, plans: [] };
  const job = {
    o,
    ctx,
    badges: d.badges,
    account: { ...accountOptions(), hours: HOURS },
    gear,
    earlier: earlier.plans
  };
  const jobs = ['build', 'hive'].map((from) => ({ ...job, from }));
  // With no limit on replacements, a hive can become anything an empty one can.
  const { max_slot_changes, max_swaps, by_rarity } = o.upgrade;
  const open = Math.min(max_slot_changes, ...Object.values(by_rarity)) >= o.current_hive.length;
  if (open && max_swaps && o.current_hive.every((b) => b.bee && !b.editedFrom && !b.locked && !b.kept))
    jobs.push(...jobs.map((j) => ({ ...j, scratch: true })));
  if (o.current_hive.some((b) => b.bee)) jobs.push(...['combo', 'copies'].map((from) => ({ ...job, from })));
  // Often it's better to only buy what is missing.
  if (o.buyGear && gear.length) {
    const keepGear = [...gear].sort((a, b) => Boolean(b.keep) - Boolean(a.keep)).slice(0, o.slots);
    jobs.push({ ...job, from: 'build', o: { ...o, keepGear } });
  }
  const found = await inBackground(jobs);
  if (!found) return null;
  const [{ plan }] = found.sort(
    (a, b) =>
      (a.plan.unmet || 0) - (b.plan.unmet || 0) ||
      (a.plan.gearLeft || 0) - (b.plan.gearLeft || 0) ||
      b.value - a.value ||
      b.plan.points - a.plan.points
  );
  if (noHive) {
    delete plan.upgrade_plan;
    plan.control = solveInBrowser({ ...o, current_hive: null }, ctx).control; // the plan may come from another playstyle's build
  } else earlier.plans.push(plan);
  return plan;
}
// Gives a function that tells whether the bees to plan from are still the same as now.
function watchHive() {
  const now = () => [swap.hive, meta.working, meta.locks, isSimple()];
  const before = now();
  return () => now().every((x, i) => x === before[i]);
}
// Runs every job in a worker of its own. Gives null as soon as the bees change, because the plans would be for the old ones.
async function inBackground(jobs) {
  const unchanged = watchHive();
  const workers = jobs.map(() => new Worker(new URL('./optimize-worker.js', import.meta.url), { type: 'module' }));
  const listening = new AbortController();
  const results = workers.map(
    (worker, i) =>
      new Promise((resolve, reject) => {
        worker.onmessage = (e) => resolve(e.data);
        worker.onerror = worker.onmessageerror = (e) => reject(Error(e.message || 'The optimizer could not start'));
        worker.postMessage(jobs[i]);
      })
  );
  const beesChanged = new Promise((resolve) => {
    const check = () => unchanged() || resolve(null);
    document.addEventListener('hivechange', check, { signal: listening.signal });
  });
  try {
    return await Promise.race([Promise.all(results), beesChanged]);
  } finally {
    listening.abort();
    for (const worker of workers) worker.terminate();
  }
}
// Plans already found for the same hive, goal and account, so raising a limit never gives a worse one.
let earlier = { key: null, plans: [] };

// The inputs a plan was made from.
function planInputs({ current_hive, upgrade, amulets, badges, equipment, alts, ...settings }, isUpgrade) {
  const acc = [amulets, badges, equipment, alts, account.read().beequips, meta.assume];
  return JSON.stringify([
    settings,
    settings.profile === 'blue' && alts,
    isUpgrade ? [upgrade, ...acc] : acc,
    swap.hive?.map((b) => [b.bee, b.gifted, b.mutation])
  ]);
}
// Whether the plan still fits the settings and the uploaded hive.
export function planHolds(inputs = planInputs(readForm(), !!meta.build.upgrade_plan)) {
  const b = meta.build;
  if (meta.inputs === inputs) return true;
  if (!b.upgrade_plan || !swap.hive || !meta.inputs) return false;
  const [made, now] = [meta.inputs, inputs].map((text) => JSON.parse(text));
  const [before] = [made.pop(), now.pop()];
  if (before?.length !== b.layout.length || JSON.stringify(made) !== JSON.stringify(now)) return false;
  return followsPlan(
    before.map(([bee, gifted, mutation]) => ({ bee, gifted, mutation })),
    swap.hive,
    b.layout
  );
}
export function showStale() {
  const b = meta.build;
  const keepsLocks = () => lockedBees(b.layout).size === meta.locks.length;
  const stale = b && (!swap.hive || swap.planned) && (!planHolds() || !keepsLocks());
  const broken = b?.unmet && !stale && !meta.edited && !meta.history.length;
  const text = stale
    ? 'This plan is out of date. Optimize to update it.'
    : broken
      ? 'Not every Always and Never fits within your limits. See the combos.'
      : '';
  if ($('stalePlan').textContent !== text) $('stalePlan').textContent = text;
  const { length } = meta.locks;
  $('lockLine').hidden = !length;
  $('lockCount').textContent = length + (length === 1 ? ' locked bee' : ' locked bees');
  changed();
  return stale;
}
for (const type of ['input', 'change']) document.querySelector('.rail').addEventListener(type, showStale);

// The limits count from the uploaded hive, so take off what edits and locks on a plan already use.
export function limitsLeft(o, { bees }) {
  if (!swap.hive) return o;
  const steps = hiveSteps(swap.hive, o.current_hive);
  const placed = steps.filter((s) => !s.swap);
  const replaced = placed.filter((s) => isReplacement(swap.hive, s));
  const added = replaced.map((s) => bees[s.to_bee].rarity);
  const left = (limit, used) => Math.max(0, limit - used);
  const { max_slot_changes, max_swaps, by_rarity } = o.upgrade;
  return {
    ...o,
    upgrade: {
      max_slot_changes: left(max_slot_changes, replaced.filter((s) => s.from_bee).length),
      max_swaps: left(max_swaps, steps.length - placed.length),
      by_rarity: Object.fromEntries(
        Object.entries(by_rarity).map(([k, limit]) => [k, left(limit, added.filter((r) => r === k).length)])
      )
    }
  };
}

// An edited plan can have used up the limits, so it can't follow a new Always or Never. This is the uploaded hive with
// only the bees the user put in, to start from instead.
function ownEdits() {
  const grid = swap.hive.map((b) => ({ ...b }));
  meta.working.forEach(({ gear, c, r, ...bee }, i) => {
    if (!bee.editedFrom) return;
    const free = (b) => b.bee === bee.editedFrom && !b.editedFrom;
    const from = free(grid[i]) ? i : grid.findIndex(free);
    grid[from < 0 ? i : from] = bee;
  });
  return grid;
}

async function solveMeta() {
  if (!meta.rows?.length) return;
  const options = readForm();
  const inputs = planInputs(options, !!options.current_hive);
  const unchanged = watchHive();
  const d = await data;
  let result = await solve(limitsLeft(options, d));
  let working = meta.working;
  if (result?.unmet && working && swap.hive && unchanged()) {
    const own = ownEdits();
    const current_hive = withLocks(own, meta.locks, meta.build?.layout);
    const again = await solve(limitsLeft({ ...options, current_hive }, d));
    if (!again || again.unmet < result.unmet) {
      result = again;
      working = own.some((b) => b.editedFrom) ? own : null;
    }
  }
  // The page stays usable meanwhile, so the bees may have been edited, replaced or cleared since.
  if (!result || !unchanged()) {
    earlier = { key: null, plans: [] };
    if ((swap.hive || meta.working) && !isSimple())
      setStatus('The hive changed while optimizing. Optimize again to plan for it.');
    return;
  }
  const { build, inputs: madeFrom, working: edits, edited, history, before } = meta;
  const replaced = planState() && {
    tidy: custom.tidy,
    plan: { build, inputs: madeFrom, working: edits, edited, history, before }
  };
  meta.inputs = inputs;
  meta.working = working;
  $('clearHive').hidden = false;
  swap.planned = !!swap.hive;
  swap.editing = null;
  $('editor').hidden = true;
  $('checkList').hidden = true;
  syncWorkspace(false);
  show(result);
  meta.before = replaced;
}

// The plan as it is saved. A plan made for a hive that has since been replaced isn't kept.
export const planState = (simple = isSimple()) =>
  meta.build && (!swap.hive || swap.planned)
    ? {
        build: meta.build,
        working: meta.working,
        inputs: meta.inputs,
        edited: meta.edited || meta.history.length > 0,
        madeFor: simple ? null : earlier.key,
        shown: $('swapView').hidden
      }
    : null;
// Call after the uploaded hive, if any, is loaded.
export function restorePlan({ build, working, inputs, done, edited, madeFor, shown }) {
  meta.working = working;
  meta.inputs = inputs;
  if (madeFor && !edited) earlier = { key: madeFor, plans: [{ ...build, ...build.loose, loose: undefined }] };
  swap.planned = !!swap.hive;
  $('clearHive').hidden = false;
  if (working) lockHiveSize(true);
  syncWorkspace(!!swap.hive && !shown);
  // Older saves have a list of ticked steps. Now those are done to the uploaded hive.
  if (done?.length && build.upgrade_plan && swap.hive) {
    const key = (s) => [s.index, s.other ?? '', s.from_bee, s.to_bee, s.mutation || ''].join('|');
    const hive = [...swap.hive];
    for (const s of planSteps(build)) {
      if (!done.includes(key(s))) continue;
      if (s.swap) [hive[s.index], hive[s.other]] = [hive[s.other], hive[s.index]];
      else hive[s.index] = { bee: s.to_bee, gifted: s.gifted, mutation: s.mutation };
    }
    swap.hive = hive;
  }
  return show(build, edited);
}

export function show(build, edited = false) {
  meta.build = structuredClone(build);
  meta.history = [];
  meta.before = null;
  meta.edited = edited;
  meta.mode = null;
  $('inspect').textContent = '';
  meta.picked = meta.editing = null;
  $('metaEditor').hidden = true;
  meta.ticket++;
  return data.then((d) => {
    // Saves from before these were filled in lack them.
    meta.build.gear = meta.build.gear.map((g) => HiveStats.withOwnAbilities(g, d.beequips.items));
    arrange(d);
    return renderMeta();
  });
}

function drawPlan(svg) {
  const b = meta.build;
  Hive.renderHive(svg, b.layout, {
    active: b.active,
    gear: b.gear,
    level: b.level,
    locked: lockedBees(b.layout),
    outlines: meta.outlines,
    showGear: meta.gear,
    onPick: pick
  });
  if (meta.picked != null) Hive.focus(svg, [meta.picked]);
}

async function renderMeta() {
  const d = await data,
    b = meta.build;
  b.coverage = scoreHive(b, d.scores).coverage; // edits change it
  const edited = meta.edited || meta.history.length > 0;
  $('export').disabled = false;
  $('score').textContent = !edited && Number.isFinite(b.points) ? b.points.toFixed(2) + ' pts' : '';
  metrics($('buildMetrics'), [
    ['Gear slots', b.gear.length + '/' + b.slots],
    ['Signs spent', short(b.spend || 0)],
    ['Combos', b.active.length]
  ]);
  $('undo').hidden = !meta.history.length && !meta.before;
  showEditing($('editMode'), meta.mode === 'edit');
  // The rules only say something about the plan as Optimize made it.
  const fresh = !showStale() && !edited;
  $('metaPalette').hidden = meta.mode !== 'edit';
  $('outlineToggle').setAttribute('aria-pressed', String(meta.outlines));
  $('gearToggle').setAttribute('aria-pressed', String(meta.gear));
  $('prettify').setAttribute('aria-pressed', String(Boolean(isSimple() ? meta.picks.tidy : custom.tidy)));

  const svg = $('metaHive');
  drawPlan(svg);
  if (meta.editing != null) showLock(meta.editing);

  const keys = $('comboKeys');
  keys.replaceChildren();
  for (const c of b.active) {
    const key = el(keys, 'button', 'btn');
    el(key, 'span', 'size-2 rounded-sm').style.background = c.color || '#ededed';
    key.append(c.name);
    key.onclick = () => Hive.focus(svg, c.cells, [c.id]);
  }
  if (b.active.length) el(keys, 'button', 'btn', 'Show all').onclick = () => Hive.focus(svg);
  const combos = $('metaCombos');
  combos.replaceChildren();
  const mutated = mutatedCells(b);
  const original = swap.hive ? matchCombos(swap.hive, d.combos) : b.upgrade_plan?.before_combos || [];
  const before = new Set(original.map((c) => c.id));
  const weights = goalScores(d.scores, b.profile, b.mode).combos;
  for (const c of b.active) {
    const added = b.upgrade_plan && !before.has(c.id);
    const li = comboItem(
      combos,
      d,
      c,
      () => Hive.focus(svg, c.cells, [c.id]),
      added ? 'New' : undefined,
      mutated && c.cells.filter((i) => mutated.has(i)).length
    );
    const head = li.querySelector('div > div');
    const rm = el(head, 'button', 'btn ml-auto py-0.5 text-xs', 'Remove');
    rm.type = 'button';
    rm.onclick = (e) => {
      e.stopPropagation();
      const res = swapComboOut((b.loose || b).layout, d.combos, c.id, weights);
      if (res) change((layout) => layout.splice(0, layout.length, ...res.layout), true);
    };
    ruleSwitch(li, c, true, fresh ? 'failed' : 'pending');
  }
  if (!b.active.length) el(combos, 'li', 'text-sm text-stone-400', 'No active combos.');

  otherCombos(combos, d, {
    layout: b.layout,
    active: b.active,
    weights,
    title: 'Possible with this roster',
    view: meta,
    state: fresh ? 'failed' : 'pending',
    async place({ id }, ready) {
      const res = swapComboIn((b.loose || b).layout, d.combos, id, weights, !ready);
      if (!res) return;
      await change((layout) => layout.splice(0, layout.length, ...res.layout), true);
      const placed = b.active.find((x) => x.id === id);
      if (placed) Hive.focus(svg, placed.cells, [placed.id]);
    }
  });

  renderGear(d, svg);
  renderRoster(d, svg);
  renderUpgrade(svg);
  renderSlotCompare();
  renderEstimate();
  document.dispatchEvent(new CustomEvent('metachange'));
}

function renderGear(d, svg) {
  const b = meta.build,
    gear = $('gear');
  gear.replaceChildren();
  $('gearSummary').textContent =
    b.gear.length + ' of ' + b.slots + ' · ' + (+b.spend || 0).toLocaleString('en-US') + ' signs';
  $('gearReason').textContent = b.gearReason || '';
  b.gear.forEach((g, j) => {
    const i = b.layout.findIndex((x) => x.gear === j);
    if (i < 0) return;
    const btn = el(
      el(gear, 'li'),
      'button',
      'flex w-full gap-3 rounded-lg bg-stone-950/60 p-3 text-left ring-1 ring-white/5 hover:ring-white/20'
    );
    btn.type = 'button';
    const img = el(btn, 'img', 'size-10 shrink-0');
    img.src = d.art[g.item];
    img.alt = '';
    const body = el(btn, 'div', 'min-w-0 text-sm');
    const head = el(body, 'div', 'flex justify-between gap-2');
    el(head, 'span', 'font-medium', gearName(g.item) + ' on ' + b.layout[i].bee);
    el(head, 'span', 'shrink-0 tabular-nums text-stone-400', g.high ? g.high + ' signs' : 'Yours');
    el(body, 'p', 'mt-0.5 text-stone-400', rollText(g.roll));
    if (g.grants?.length) el(body, 'p', 'text-amber-300/80', 'Gives ' + g.grants.join(' and '));
    btn.onclick = () => {
      Hive.focus(svg, [i]);
      inspect(i);
    };
  });
  if (!gear.children.length) el(gear, 'li', 'text-sm text-stone-400', 'No beequips.');
}

function renderRoster(d, svg) {
  const b = meta.build,
    counts = $('counts');
  counts.replaceChildren();
  counts.className = 'space-y-3';
  const tally = countOf(b.layout);
  const RARITIES = ['Mythic', 'Event', 'Legendary', 'Epic', 'Rare', 'Common'];
  for (const rarity of RARITIES) {
    const entries = Object.entries(tally)
      .filter(([bee]) => (d.bees[bee]?.rarity || 'Common') === rarity)
      .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
    if (!entries.length) continue;
    const sec = el(counts, 'div', 'space-y-1.5');
    el(sec, 'div', 'text-xs font-semibold text-stone-400', rarity === 'Common' ? 'Basic' : rarity);
    const row = el(sec, 'div', 'flex flex-wrap gap-2');
    for (const [bee, n] of entries) {
      const tile = el(
        row,
        'button',
        'relative size-11 overflow-hidden rounded-lg ring-1 ring-white/15 hover:ring-amber-400 aria-pressed:ring-2 aria-pressed:ring-amber-400 transition'
      );
      tile.type = 'button';
      tile.title = `${n}× ${bee} Bee (click to highlight)`;
      tile.setAttribute('aria-pressed', 'false');
      Hive.tile(tile, bee, 'size-full');
      el(
        tile,
        'span',
        'absolute bottom-0 right-0 rounded-tl-md bg-stone-950/85 px-1 text-[11px] font-semibold tabular-nums text-stone-100',
        String(n)
      );
      tile.onclick = () => {
        const on = tile.getAttribute('aria-pressed') !== 'true';
        for (const other of counts.querySelectorAll('button'))
          other.setAttribute('aria-pressed', String(on && other === tile));
        Hive.focus(svg, on ? b.layout.flatMap((c, i) => (c.bee === bee ? [i] : [])) : []);
      };
    }
  }
  const control = $('control');
  control.replaceChildren();
  const without = b.control?.counts || {};
  const changes = Object.keys({ ...without, ...b.counts })
    .map((k) => [k, (b.counts[k] || 0) - (without[k] || 0)])
    .filter(([, v]) => v);
  if (!b.control || b.upgrade_plan || b.size !== 50)
    el(control, 'p', '', 'Only shown for 50-slot plans made without your hive.');
  else if (!changes.length) el(control, 'p', '', 'Same bees either way.');
  else {
    const row = el(control, 'div', 'flex flex-wrap gap-1.5');
    for (const [k, v] of changes.sort((a, x) => x[1] - a[1])) {
      const chip = el(
        row,
        'span',
        'inline-flex items-center gap-1 rounded-lg bg-stone-950/70 py-0.5 pl-0.5 pr-2 text-xs font-medium ring-1 ' +
          (v > 0 ? 'ring-emerald-400/30 text-emerald-300' : 'ring-rose-400/30 text-rose-300')
      );
      chip.title = (v > 0 ? '+' : '') + v + ' ' + k + ' Bee';
      Hive.tile(chip, k, 'size-6 rounded-md');
      chip.append((v > 0 ? '+' : '') + v);
    }
  }
}

// Steps from the uploaded hive to the plan as shown, including manual edits. Without an uploaded hive
// there are only the optimizer's own steps.
function planSteps({ upgrade_plan: plan, layout, stepsLeft }) {
  const known = stepsLeft || [...plan.changes, ...plan.swaps];
  return swap.hive?.length === layout.length ? hiveSteps(swap.hive, layout, known) : known;
}
// The slots of the plan with a bee that still has to get its mutation.
export function mutatedCells(b) {
  if (!b.upgrade_plan) return;
  const steps = planSteps(b);
  const ends = stepEnds(steps, b.layout.length);
  const has = ({ index, to_bee, mutation }) =>
    swap.hive?.[index]?.bee === to_bee && swap.hive[index].mutation === mutation;
  return new Set(steps.flatMap((s, k) => (s.mutation && !has(s) ? ends[k] : [])));
}
function renderUpgrade(svg) {
  const b = meta.build;
  $('upgradePlan').hidden = !b.upgrade_plan;
  const focused = $('changes').contains(document.activeElement);
  $('changes').replaceChildren();
  $('laterChanges').replaceChildren();
  if (!b.upgrade_plan) return;
  const steps = planSteps(b);
  // Without an uploaded hive there is nothing to tick the steps off on.
  const hive = swap.hive?.length === b.layout.length ? swap.hive : null;
  const onlyMutates = (s) => !s.swap && Boolean(hive?.[s.index].bee) && !isReplacement(hive, s);
  const swaps = steps.filter((s) => s.swap).length;
  const fills = steps.filter((s) => !s.from_bee).length;
  const mutations = steps.filter(onlyMutates).length;
  $('upgradeUsed').textContent =
    (fills ? fills + ' add · ' : '') +
    `${steps.length - swaps - fills - mutations} replace · ` +
    (mutations ? mutations + ' mutate · ' : '') +
    `${swaps} swap left`;
  $('undoStep').hidden = !swap.history.at(-1)?.step;

  const beeTile = (parent, name, pos, gifted = false) => {
    const box = el(parent, 'span', 'inline-flex items-center gap-1.5');
    if (name)
      Hive.tile(box, name, 'size-9 shrink-0 rounded-md ring-1 ' + (gifted ? 'ring-amber-400' : 'ring-white/15'));
    const metaBox = el(box, 'span', 'leading-tight');
    el(metaBox, 'span', 'block text-xs font-medium text-stone-100', name || 'Empty');
    if (pos) el(metaBox, 'span', 'block font-mono text-[10px] text-stone-400', pos);
  };
  const row = (parent, step, ready) => {
    const line = el(
      el(parent, 'li'),
      ready ? 'label' : 'div',
      'flex w-full items-center gap-2 rounded-lg bg-stone-950/65 px-2.5 py-1.5 ring-1 ring-white/10' +
        (ready ? ' cursor-pointer hover:ring-amber-400/60' : '')
    );
    const slots = step.swap ? [step.index, step.other] : [step.index];
    // The bees that are in the slots now. A bee can be swapped before it is replaced.
    const [from, to] = ready ? slots.map((i) => hive[i].bee) : [step.from_bee, step.to_bee];
    if (ready) {
      const box = el(line, 'input', 'size-4 shrink-0 accent-amber-400');
      box.type = 'checkbox';
      box.setAttribute(
        'aria-label',
        'Done: ' +
          (step.swap
            ? `swap ${from} in ${Hive.where(step.index)} with ${to} in ${Hive.where(step.other)}`
            : `${from || 'Empty'} in ${Hive.where(step.index)} to ${step.to_bee}`)
      );
      box.onchange = () => {
        b.stepsLeft = doStep(steps, step);
        renderMeta();
      };
      // Shows these slots in the hive as it is now, because the plan has other bees there.
      line.onmouseenter = () => {
        Hive.renderHive(svg, hive, { active: [], level: b.level });
        Hive.focus(svg, slots);
      };
      line.onmouseleave = () => drawPlan(svg);
      box.onfocus = () => box.matches(':focus-visible') && line.onmouseenter();
      box.onblur = line.onmouseleave;
    }
    beeTile(line, from, Hive.where(step.index));
    el(
      line,
      'span',
      'mx-auto text-sm font-bold ' + (step.swap ? 'text-amber-300' : 'text-emerald-300'),
      step.swap ? '⇄' : '→'
    );
    if (step.swap) return beeTile(line, to, Hive.where(step.other));
    const { mutation, gifted } = step;
    const first = mutation && !onlyMutates(step) ? 'Gifted, then ' : '';
    beeTile(line, step.to_bee, mutation ? first + mutation : gifted ? 'Gifted' : '', gifted);
  };
  const next = hive ? nextSteps(steps).sort((x, y) => onlyMutates(x) - onlyMutates(y)) : [];
  const later = steps.filter((s) => !next.includes(s));
  for (const step of next) row($('changes'), step, true);
  for (const step of later) row(hive ? $('laterChanges') : $('changes'), step, false);
  $('changesHint').hidden = !next.length;
  $('laterBox').hidden = !hive || !later.length;
  $('laterCount').textContent = `${later.length} more after these`;
  if (!steps.length) el($('changes'), 'li', 'text-sm text-stone-400', 'Your hive already matches this plan.');
  if (focused) $('changes').querySelector('input')?.focus({ preventScroll: true });
}
$('undoStep').onclick = () => {
  undoHive();
  renderMeta();
};

function renderSlotCompare() {
  const b = meta.build,
    box = $('slotCompare'),
    ticket = meta.ticket;
  box.replaceChildren();
  if (b.upgrade_plan || !$('buyGear').checked) return;
  const text = (slots, r) =>
    slots + ' beequips: ' + (+r.spend).toLocaleString('en-US') + ' signs, ' + (+r.points).toFixed(1) + ' points';
  for (const slots of [...new Set([13, 15, b.slots])].sort((x, y) => x - y)) {
    if (slots === b.slots) el(box, 'span', 'chip', text(slots, b)).setAttribute('aria-pressed', 'true');
    else {
      const btn = el(box, 'button', 'chip', 'Try ' + slots + ' beequips');
      btn.type = 'button';
      btn.onclick = async () => {
        btn.disabled = true;
        btn.textContent = 'Trying ' + slots + ' beequips…';
        const r = await solve({ ...readForm(), slots });
        if (r && ticket === meta.ticket) btn.textContent = text(slots, r);
      };
    }
  }
}

// A plan made from nothing starts from nothing every time, so there is no hive to lock bees in.
const canLock = () => Boolean(swap.hive || meta.working);
function showLock(i) {
  $('metaEditLock').closest('label').hidden = !canLock();
  $('metaEditLock').value = lockOf(meta.build.layout, i);
}
$('metaEditLock').onchange = () => setLock(meta.build.layout, meta.editing, $('metaEditLock').value);
$('unlockAll').onclick = unlockAll;
document.addEventListener('ruleschange', showStale);
document.addEventListener('lockschange', () => {
  if (!$('buildPreview').hidden) renderMeta();
});

// Manual swap and edit on the shown hive
export async function swapPlanSlots(i, j) {
  await change((layout) => {
    [layout[i], layout[j]] = [layout[j], layout[i]];
  });
  pick(j);
}
export function pick(i, e) {
  const b = meta.build;
  if (meta.mode === 'edit') {
    if (e?.shiftKey && meta.editing != null && meta.editing !== i) return swapPlanSlots(meta.editing, i);
    meta.editing = meta.picked = i;
    $('metaEditor').hidden = false;
    $('metaEditBee').value = b.layout[i].bee;
    $('metaEditMutation').value = b.layout[i].mutation || '';
    $('metaEditGifted').checked = b.layout[i].gifted !== false;
    showLock(i);
    inspect(i);
    Hive.focus($('metaHive'), [i]);
    return;
  }
  inspect(i);
  const c = b.active.find((x) => x.cells.includes(i));
  Hive.focus($('metaHive'), c ? c.cells : [i], c ? [c.id] : []);
}
function inspect(i) {
  const b = meta.build,
    bee = b.layout[i],
    g = b.gear[bee.gear],
    c = b.active.find((x) => x.cells.includes(i));
  $('inspect').textContent = [
    (bee.gifted !== false ? 'Gifted ' : '') +
      bee.bee +
      ' Bee, ' +
      Hive.where(i) +
      (bee.mutation ? ', ' + bee.mutation + ' mutation' : ''),
    g ? gearName(g.item) + ' (' + rollText(g.roll) + ')' : 'no beequip',
    c ? c.name : 'no combo'
  ].join(' · ');
}
// whole: the edit puts in a whole new layout, made from the one before Prettify. An edit to a slot is made to the hive as it
// is shown, so that order stays and Prettify goes off.
export async function change(edit, whole = false) {
  const d = await data,
    b = meta.build;
  const { working } = meta;
  meta.history.push({ layout: structuredClone(b.layout), loose: b.loose, tidy: custom.tidy, working });
  edit(b.layout);
  delete b.loose;
  if (!whole) custom.tidy = false;
  // Snapshot the edited board separately from the original screenshot and
  // from the result. Subsequent runs must not compound the replacement budget.
  meta.working = structuredClone(b.layout);
  $('size').value = b.layout.length;
  lockHiveSize(true);
  arrange(d);
  dropLocks(meta.history.at(-1).layout, b.layout);
  b.counts = countOf(b.layout);
  return renderMeta();
}
// Prettify only changes the order the plan is shown in, so it takes nothing from the limits of the next Optimize.
// build.loose is the plan as it was. Gives false when there is no neater order.
function arrange({ combos, bees }) {
  const b = meta.build;
  const on = custom.tidy && !isSimple();
  const tidy = on && !b.loose && tidyHive(b.layout, combos, bees, lockedSlots(b.layout));
  const loose = b.loose;
  if (tidy) {
    b.loose = { layout: b.layout, active: matchCombos(b.layout, combos) };
    b.layout = tidy.map((x) => ({ ...x }));
  } else if (loose && !on) {
    b.layout = loose.layout;
    delete b.loose;
  }
  b.layout.forEach((x, i) => {
    x.c = (i % 5) + 1;
    x.r = Math.floor(i / 5) + 1;
  });
  b.active = matchCombos(b.layout, combos);
  return !on || Boolean(b.loose);
}
$('metaEditBee').onchange =
  $('metaEditMutation').onchange =
  $('metaEditGifted').onchange =
    () => {
      const i = meta.editing;
      if (i == null) return;
      change((layout) => {
        layout[i] = {
          ...layout[i],
          editedFrom: layout[i].editedFrom || layout[i].bee,
          bee: $('metaEditBee').value,
          mutation: $('metaEditMutation').value || null,
          gifted: $('metaEditGifted').checked
        };
      });
    };
$('editMode').onclick = async () => {
  const d = await data;
  meta.mode = meta.mode === 'edit' ? null : 'edit';
  if (meta.mode && custom.tidy) {
    custom.tidy = false; // edits belong to the plan itself
    arrange(d);
  }
  meta.picked = null;
  $('metaEditor').hidden = true;
  meta.editing = null;
  $('inspect').textContent = meta.mode === 'edit' ? EDIT_HINT : '';
  renderMeta();
};
$('undo').onclick = async () => {
  const d = await data;
  const { layout } = meta.build;
  const previous = meta.history.pop() || meta.before;
  if (!previous) return;
  if (previous.plan) {
    Object.assign(meta, previous.plan);
    earlier = { key: null, plans: [] }; // those are for the hive and settings of the plan that goes
    meta.ticket++;
  } else {
    Object.assign(meta.build, { layout: previous.layout, loose: previous.loose });
    meta.working = previous.working;
  }
  const b = meta.build;
  dropLocks(layout, b.layout);
  custom.tidy = Boolean(previous.tidy);
  lockHiveSize(!!(swap.hive || meta.working));
  meta.picked = meta.editing = null;
  $('metaEditor').hidden = true;
  $('inspect').textContent = '';
  b.active = matchCombos(b.layout, d.combos);
  b.counts = countOf(b.layout);
  renderMeta();
};
// In Simple it's a setting, because that plans again by itself. See simple.js.
$('prettify').onclick = async () => {
  if (isSimple()) return document.dispatchEvent(new CustomEvent('prettify'));
  const d = await data;
  custom.tidy = !custom.tidy;
  meta.picked = meta.editing = null;
  $('metaEditor').hidden = true;
  $('inspect').textContent = arrange(d) ? '' : 'No neater order keeps all of these combos.';
  renderMeta();
};
$('outlineToggle').onclick = () => {
  meta.outlines = !meta.outlines;
  renderMeta();
};
$('gearToggle').onclick = () => {
  meta.gear = !meta.gear;
  renderMeta();
};

$('inspector').onclick = (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  for (const tab of $('inspector').children) {
    tab.setAttribute('aria-pressed', String(tab === button));
    $(tab.getAttribute('aria-controls')).hidden = tab !== button;
  }
  $('metaCombos').parentElement.scrollTop = 0;
};

$('metaForm').onsubmit = (e) => {
  e.preventDefault();
  if (isSimple()) return;
  $('runBuild').disabled = true;
  $('runBuild').textContent = 'Optimizing…';
  setStatus('');
  solveMeta()
    .catch((err) => {
      console.error(err);
      setStatus('Could not optimize this hive. Check the settings and try again.', true);
    })
    .finally(() => {
      $('runBuild').disabled = false;
      $('runBuild').textContent = 'Optimize';
    });
};
$('digital').onchange = () => {
  custom.digital = $('digital').checked;
  changed();
  applyGoalSettings();
};
$('buyGear').onchange = () => {
  custom.buyGear = $('buyGear').checked;
  showBuyGear();
  changed();
};
$('size').oninput = () => {
  if (!$('emptyHive').hidden) Hive.empty($('emptyGrid'), Number($('size').value) || 50);
};
$('playstyle').onchange = applyGoalSettings;
for (const id of [...DRIVES, 'blooms'])
  $(id).onchange = () => {
    if ($(id).value === '') delete custom[id];
    else custom[id] = Number($(id).value);
    changed();
    applyGoalSettings();
  };
$('profile').onchange = () => profileChanged();
for (const key of DRIVES) $(key).oninput = drivesChanged;
document.querySelectorAll('[data-drives]').forEach(
  (b) =>
    (b.onclick = () => {
      for (const k of DRIVES) $(k).value = custom[k] = Number(b.dataset.drives);
      changed();
      applyGoalSettings();
    })
);
$('export').onclick = () => {
  const { profile, mode, budget, slots } = meta.build;
  download([profile, mode, budget, slots].join('-'), meta.build);
};

export const plannerReady = initMeta();
document.addEventListener('accountchange', () => {
  showBuyGear();
  showStale();
});
