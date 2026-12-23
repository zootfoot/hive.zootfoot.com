// The account tab's report: what a hive does with this account.
import { account } from './account/account.js';
import { renderEstimate, statsFor } from './estimate.js';
import { attachUserGear } from './solver.js';
import { beesOf, data, meta, statsView, swap } from './state.js';
import { matchCombos } from './swaps.js';
import { $, el, LABELS } from './ui.js';

const SOURCE_COLOR = {
  Gifted: 'bg-amber-400',
  Combos: 'bg-orange-400',
  Beequips: 'bg-sky-400',
  Amulets: 'bg-fuchsia-400',
  Accessories: 'bg-teal-400',
  Badges: 'bg-lime-400',
  Tool: 'bg-stone-300'
};
const FLOWER = { White: 'bg-stone-100', Red: 'bg-red-500', Blue: 'bg-sky-500' };
function hiveSources(d) {
  const out = [];
  const userGear = account?.read().beequips || [];
  if (swap.hive)
    out.push([
      'yours',
      'Your hive',
      attachUserGear(beesOf(swap.hive), userGear, d.beequips.items),
      matchCombos(swap.hive, d.combos),
      userGear,
      null
    ]);
  if (meta.build && (!swap.hive || swap.planned))
    out.push([
      'meta',
      'Plan · ' + LABELS[meta.build.profile],
      meta.build.layout,
      meta.build.active,
      meta.build.gear,
      meta.build.level
    ]);
  return out;
}

const fmtNum = (x) =>
  x >= 1e6
    ? (x / 1e6).toFixed(2) + 'M'
    : x >= 1e4
      ? (x / 1e3).toFixed(2) + 'K'
      : x.toLocaleString('en-US', { maximumFractionDigits: 1 });
function fmtStat(s) {
  const parts = [];
  if (s.flat) parts.push((s.flat > 0 ? '+' : '') + fmtNum(s.flat));
  if (s.mul !== 1) parts.push('×' + +s.factor.toFixed(2));
  else if (s.pct) parts.push((s.pct > 0 ? '+' : '') + +s.pct.toFixed(1) + '%');
  return parts.join(' · ') || '0';
}
const fmtLine = (l) =>
  l.kind === 'mul' ? '×' + l.value : (l.value > 0 ? '+' : '') + fmtNum(l.value) + (l.kind === 'pct' ? '%' : '');

export async function renderHiveStats() {
  if (!$('accountView').open || !account) return;
  const d = await data,
    box = $('hiveStats');
  box.replaceChildren();
  const preview = el(box, 'section', 'min-w-0 space-y-4');
  const sources = hiveSources(d);
  if (!sources.length) {
    el(box, 'p', 'text-sm text-stone-400', 'Add a hive to see its stats.');
    return;
  }
  if (!sources.some((s) => s[0] === statsView.source)) statsView.source = sources[0][0];
  const [, , layout, active, gear, fixedLevel] = sources.find((s) => s[0] === statsView.source);

  const pickRow = el(preview, 'div', 'flex min-w-0 items-end gap-3');
  const which = el(pickRow, 'label', 'label min-w-0 flex-1', 'Hive');
  const sel = el(which, 'select', 'input');
  for (const [k, label] of sources) sel.add(new Option(label, k));
  sel.value = statsView.source;
  sel.onchange = () => {
    statsView.source = sel.value;
    renderHiveStats();
  };
  const lv = el(pickRow, 'label', 'label w-24', 'Bee level');
  const level = el(lv, 'input', 'input tabular-nums');
  Object.assign(level, {
    type: 'number',
    min: 1,
    max: 25,
    value: fixedLevel || statsView.level,
    disabled: !!fixedLevel
  });
  level.onchange = () => {
    statsView.level = Math.min(25, Math.max(1, +level.value || 20));
    $('level').value = statsView.level;
    renderEstimate();
    renderHiveStats();
  };

  const st = statsFor(layout, active, gear, fixedLevel || statsView.level, d);
  const report = el(box, 'section', 'min-w-0 space-y-4');
  el(report, 'h2', 'font-medium', 'Field comparison');
  const table = el(report, 'table', 'w-full text-right text-sm');
  const labels = el(el(table, 'thead'), 'tr');
  for (const name of ['Field', 'Pollen/s', 'Capacity']) {
    el(labels, 'th', 'pb-2 font-medium text-stone-400 first:text-left', name);
  }
  const body = el(table, 'tbody');
  const peak = Math.max(1, ...Object.values(st.pollen));
  for (const color of ['White', 'Red', 'Blue']) {
    const row = el(body, 'tr', 'border-t border-white/10');
    el(row, 'th', 'py-3 text-left font-medium', color);
    const rate = el(row, 'td', 'w-2/5 font-mono', fmtNum(st.pollen[color]));
    const track = el(rate, 'div', 'mt-1 h-1 bg-stone-800');
    el(track, 'div', 'ml-auto h-full ' + FLOWER[color]).style.width = (100 * st.pollen[color]) / peak + '%';
    el(row, 'td', 'font-mono', fmtNum(st.field[color]));
  }
  const acc = account.read();
  el(
    report,
    'p',
    'text-xs text-stone-400',
    (acc.tool?.name || 'No tool') + ' · Base rates exclude abilities, tokens, boosts and temporary field effects.'
  );
  const list = el(report, 'dl', 'divide-y divide-white/10 border-y border-white/10');
  for (const [name, value, detail] of [
    [
      'Base capacity',
      st.capacity,
      (acc.accessories.find((a) => a.kind === 'bags')?.name || 'No bag') +
        ' · (' +
        fmtNum(st.bag) +
        ' + ' +
        fmtNum(st.capacityFlat) +
        ') × ' +
        +st.capacityFactor.toFixed(2)
    ],
    ['Conversion/s', st.convert, fmtNum(st.convertAtHive) + '/s at hive'],
    ['Attack', st.attack, fmtNum(st.attackPerBee) + ' per bee']
  ]) {
    const row = el(list, 'div', 'grid grid-cols-[1fr_auto] gap-1 py-3');
    el(row, 'dt', 'font-medium', name);
    el(row, 'dd', 'font-mono', fmtNum(value));
    el(row, 'dd', 'col-span-2 text-xs text-stone-400', detail);
  }

  // Every stat with where it comes from
  const breakdown = el(report, 'details', 'space-y-3');
  el(breakdown, 'summary', 'cursor-pointer text-sm font-medium text-amber-300', 'Bonuses by source');
  const head = el(breakdown, 'div', 'flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-4');

  const legend = el(head, 'div', 'flex flex-wrap gap-x-3 gap-y-1 text-xs text-stone-400');
  const used = new Set(st.stats.flatMap((s) => s.lines.map((l) => l.source)));
  for (const [src, cls] of Object.entries(SOURCE_COLOR)) {
    if (!used.has(src)) continue;
    const item = el(legend, 'span', 'flex items-center gap-1.5');
    el(item, 'span', 'size-2 rounded-full ' + cls);
    item.append(src);
  }
  for (const cat of st.categories) {
    const list = st.stats.filter((s) => s.category === cat).sort((a, b) => a.name.localeCompare(b.name));
    if (!list.length) continue;
    const group = el(breakdown, 'div', 'space-y-1');
    el(group, 'h4', 'text-sm font-medium text-stone-300', cat + ' · ' + list.length);
    for (const s of list) {
      const det = el(group, 'details', 'border-b border-white/10');
      const sum = el(det, 'summary', 'flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-sm');
      el(sum, 'span', '', s.name);
      el(sum, 'span', 'font-mono text-stone-100', fmtStat(s));
      const lines = el(det, 'ul', 'space-y-1 px-3 pb-3 text-xs');
      for (const l of s.lines) {
        const li = el(lines, 'li', 'flex items-center gap-2');
        el(li, 'span', 'size-2 shrink-0 rounded-full ' + SOURCE_COLOR[l.source]);
        el(li, 'span', 'flex-1 text-stone-400', l.from);
        el(li, 'span', 'tabular-nums', fmtLine(l));
      }
    }
  }
  if (st.notes.length) {
    const det = el(breakdown, 'details', 'border-t border-white/10 pt-3');
    el(det, 'summary', 'cursor-pointer text-sm text-stone-300 hover:text-white', 'Other effects · ' + st.notes.length);
    const ul = el(det, 'ul', 'mt-2 space-y-1 text-xs');
    for (const n of st.notes) {
      const li = el(ul, 'li', 'flex items-start gap-2');
      el(li, 'span', 'mt-1 size-2 shrink-0 rounded-full ' + SOURCE_COLOR[n.source]);
      el(li, 'span', 'text-stone-400', n.from + ': ' + n.text);
    }
  }
}

$('accountView').ontoggle = renderHiveStats;
for (const type of ['metachange', 'accountchange']) document.addEventListener(type, renderHiveStats);
