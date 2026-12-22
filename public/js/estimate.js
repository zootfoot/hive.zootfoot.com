// The honey estimate panel, its tuning inputs and support coverage.
import { account, accountReady } from './account/account.js';
import { predictHive } from './forecast.js';
import { HiveStats } from './stats.js';
import { countOf, data, meta, rememberSettings, statsView, swap } from './state.js';
import { matchCombos } from './swaps.js';
import { $, bloomSettings, el, metrics, pct, short } from './ui.js';

const ASSUMPTIONS = [
  ['pollenPerSecond', 'Pollen per second'],
  ['capacity', 'Capacity'],
  ['convertPerSecond', 'Convert per second'],
  ['fieldMultiplier', 'Field boost'],
  ['travelSeconds', 'Seconds to hive'],
  ['balloonBlessing', 'Balloon Blessing'],
  ['winds', 'Winds'],
  ['nectars', 'Nectars %']
];
// Put each owned beequip on a bee that can wear it, or any free bee so its hive bonus still counts.
export function attachUserGear(layout, gear, items) {
  const out = layout.map((b) => ({ ...b }));
  gear.forEach((g, j) => {
    const free = out.filter((b) => b.gear == null);
    const rule = items[g.item];
    const host =
      free.find(
        (b) =>
          rule?.hosts.includes(b.bee) &&
          (!rule.gifted || b.gifted !== false) &&
          (!rule.mutation || (rule.mutation === true ? b.mutation : b.mutation === rule.mutation))
      ) || free[0];
    if (host) host.gear = j;
  });
  return out;
}

export function statsFor(layout, active, gear, level, d) {
  const acc = account.read();
  return HiveStats.hiveStats({
    layout,
    active,
    gear,
    level,
    bees: d.bees,
    badgeData: d.badges,
    badges: acc.badges,
    amulets: acc.amulets,
    accessories: acc.accessories,
    tool: acc.tool,
    bagCapacity: acc.bagCapacity
  });
}

function accountOptions() {
  const acc = account.read();
  const o = { amulets: acc.amulets, alts: acc.alts, badges: acc.badges, equipment: acc.equipment };
  for (const [k] of ASSUMPTIONS)
    if (meta.assume[k] !== undefined) o[k] = k === 'nectars' ? meta.assume[k] / 100 : meta.assume[k];
  return o;
}

// Simulated hours behind every estimate shown. More is steadier but slower.
const HOURS = 8;
// The same number the estimate panel shows, without the range around it.
export const honeyPerHour = (build) => predictHive(build, { ...accountOptions(), hours: HOURS, range: false }).hourly;

export async function renderEstimate() {
  const d = await data;
  await accountReady;
  let b = meta.build;
  const scanned = !$('swapView').hidden;
  const userGear = account.read().beequips || [];
  if (scanned) {
    const layout = attachUserGear(swap.hive, userGear, d.beequips.items);
    b = {
      layout,
      blooms: bloomSettings(),
      size: layout.length,
      counts: countOf(layout),
      gear: userGear,
      level: statsView.level,
      active: matchCombos(layout, d.combos),
      mode: $('mode').value || 'boost',
      profile: $('profile').value || 'red'
    };
  }
  const box = $('estimate');
  const expanded = new Set([...box.querySelectorAll('details[open]')].map((det) => det.firstElementChild.textContent));
  box.replaceChildren();
  const stats = el(box, 'dl', 'grid grid-cols-2 gap-4');
  const stat = (label, value, note) => {
    const div = el(stats, 'div');
    el(div, 'dt', 'text-sm text-stone-400', label);
    el(div, 'dd', 'mt-1 text-2xl font-semibold tabular-nums', value);
    if (note) el(div, 'dd', 'text-sm text-stone-500', note);
  };
  if (!b) {
    stat('Honey/h (rough)', '—');
    stat('Capacity', '—');
    metrics(el(box, 'div', 'metrics'), [
      ['First 30 min', '—'],
      ['In field', '—'],
      ['Peak Inspire', '—']
    ]);
    return;
  }
  const sim = predictHive(b, { ...accountOptions(), hours: HOURS });
  const st = statsFor(b.layout, b.active, b.gear, b.level, d);
  const color = (['red', 'blue', 'white'].find((c) => b.profile.includes(c)) || '').replace(/^./, (c) =>
    c.toUpperCase()
  );
  stat('Honey/h (rough)', '~' + short(sim.hourly), short(sim.low) + '–' + short(sim.high));
  stat(
    color ? color + ' field capacity' : 'Capacity',
    short(color ? st.field[color] : st.capacity),
    color ? 'Bag ' + short(st.capacity) : ''
  );
  metrics(el(box, 'div', 'metrics'), [
    ['First 30 min', short(sim.boost30)],
    ['In field', pct(sim.fieldFraction)],
    ['Peak Inspire', '\u00d7' + (+sim.peakPollen).toFixed(1)]
  ]);
  const notes = box;
  const details = (title, render) => {
    const det = el(notes, 'details', 'mt-3 border-t border-white/10 pt-3');
    el(det, 'summary', 'cursor-pointer text-sm text-stone-300 hover:text-white', title);
    det.open = expanded.has(title);
    render(el(det, 'div', 'mt-3 space-y-1 text-sm'));
  };
  const row = (parent, k, v) => {
    const r = el(parent, 'div', 'flex justify-between gap-4');
    el(r, 'span', 'text-stone-400', k);
    el(r, 'span', 'tabular-nums', v);
  };
  {
    const p = el(box, 'div', 'forecast-lines');
    const bd = sim.breakdown || {};
    row(p, 'Boosts and nectars', '×' + (+bd.fieldAndBoostMult || 1).toFixed(2));
    row(p, 'Amulets' + (bd.assumedEndgameAmulets ? ' (assumed)' : ''), '×' + (+bd.amuletMult || 1).toFixed(2));
    row(p, 'Beequips', '×' + (+bd.beequipMult || 1).toFixed(2));
    row(p, 'Digital drives', '×' + (+bd.digitalDriveMult || 1).toFixed(2));
    row(p, 'Precise attack', (+bd.preciseAttackEst || 0).toFixed(1) + ' of 90');
    row(p, 'Pollen lost to a full bag', short(sim.overflow));
  }
  details('Capacity formula', (p) => {
    row(p, 'Bag', short(st.bag));
    row(p, 'Added capacity', short(st.capacityFlat));
    row(p, 'Multiplier', '\u00d7' + st.capacityFactor.toFixed(2));
    row(p, 'Base capacity', short(st.capacity));
  });
  details('Buff uptime', (p) => {
    for (const [k, v] of Object.entries(sim.uptime || {})) if (v > 0) row(p, k, pct(v));
  });
  renderTuning(st, sim);
  details('Simulation notes', (p) => {
    for (const line of sim.assumptions || []) el(p, 'p', 'text-stone-400', line);
  });
  if (scanned) return;
  renderCoverage(sim);

  if (b.upgrade_plan && swap.hive?.length === b.size) {
    const now = honeyPerHour({
      ...b,
      counts: countOf(swap.hive),
      layout: attachUserGear(
        swap.hive.map((x, i) => ({ ...x, c: (i % 5) + 1, r: Math.floor(i / 5) + 1 })),
        userGear,
        d.beequips.items
      ),
      active: matchCombos(swap.hive, d.combos),
      gear: userGear
    });
    const change = now ? sim.hourly / now - 1 : 0;
    el(
      box,
      'p',
      'mt-3 text-sm',
      'Your hive now: ~' + short(now) + ' an hour. This plan: ' + (change >= 0 ? '+' : '') + pct(change) + '.'
    );
  }
}

function renderCoverage(sim) {
  const b = meta.build,
    box = $('coverage');
  box.replaceChildren();
  for (const [name, c] of Object.entries(b.coverage || {})) {
    const row = el(box, 'div');
    const head = el(row, 'div', 'flex justify-between gap-2 text-sm');
    el(head, 'span', 'font-medium', name);
    el(head, 'span', 'tabular-nums text-stone-400', c.total + ' of ' + c.target);
    const bar = el(
      el(row, 'div', 'mt-1.5 h-1.5 rounded-full bg-stone-800'),
      'div',
      'h-full rounded-full ' + (c.total < c.target ? 'bg-amber-400/60' : 'bg-emerald-400/70')
    );
    bar.style.width = Math.min(100, (100 * c.total) / c.target) + '%';
    const rate =
      name === 'Token Link'
        ? (sim.linksPerMinute || 0).toFixed(1) + ' links a minute'
        : Number.isFinite(sim.uptime?.[name])
          ? pct(sim.uptime[name]) + ' uptime'
          : '';
    el(
      row,
      'p',
      'mt-1 text-xs text-stone-500',
      c.bee + ' from bees, ' + c.gear + ' from beequips' + (rate ? ' · ' + rate : '')
    );
  }
  if (!box.children.length) el(box, 'p', 'text-sm text-stone-400', 'Not available for this hive.');
}

export function renderTuning(st, sim) {
  const b = { profile: $('profile').value, mode: $('mode').value };
  const p = $('tuning');
  p.replaceChildren();

  const placeholders = {
    capacity: st ? short(st.capacity) : 'Auto',
    convertPerSecond: sim ? short(sim.breakdown?.convertPerSec) : 'Auto',
    fieldMultiplier: b.mode === 'boost' ? '4' : '1',
    travelSeconds: '8',
    winds: b.mode === 'boost' ? '10' : '0',
    nectars: '100',
    balloonBlessing: ['blue', 'rbc'].includes(b.profile) ? '75' : b.mode === 'boost' ? '60' : '35',
    pollenPerSecond: 'Auto'
  };
  const grid = el(p, 'div', 'grid grid-cols-2 gap-3');
  for (const [k, label] of ASSUMPTIONS) {
    const l = el(grid, 'label', 'label', label);
    const input = el(l, 'input', 'input tabular-nums');
    Object.assign(input, {
      type: 'number',
      min: '0',
      step: 'any',
      placeholder: placeholders[k] || 'Auto',
      value: meta.assume[k] ?? ''
    });
    input.onchange = () => {
      if (input.value === '') delete meta.assume[k];
      else meta.assume[k] = Math.max(0, +input.value);
      rememberSettings();
      if (meta.build || swap.hive) renderEstimate();
      else renderTuning();
    };
  }
  const reset = el(p, 'button', 'btn mt-3', 'Use the defaults');
  reset.type = 'button';
  reset.onclick = () => {
    meta.assume = {};
    rememberSettings();
    if (meta.build || swap.hive) renderEstimate();
    else renderTuning();
  };
}

document.addEventListener('accountchange', () => {
  if (meta.build || swap.hive) renderEstimate();
});
