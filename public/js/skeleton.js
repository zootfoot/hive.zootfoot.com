// The first paint. Lays the page out for the open save, so nothing moves when the data arrives.
// The app replaces all of it, and save-menu.js ends this state by removing data-load from <html>.
import { Hive } from './hive.js';
import { browserSaves } from './saves.js';
import './sidebar.js';
import { $, el, isSimple, LABELS, lockHiveSize, metrics, playstyle, restoreForm } from './ui.js';

const { save } = browserSaves();
const { hive, plan, account } = save;
const { form } = save.settings;
const build = plan?.build;
const state = build && (!hive || plan.shown) ? 'plan' : hive ? 'own' : 'empty';
document.documentElement.dataset.load = state;

// Sidebar
$('saveName').textContent = save.name;
restoreForm(form);
const goal = form.profile || account?.goal || account?.base || 'red';
$('profile').add(new Option(LABELS[goal]));
playstyle.value = form.mode || 'boost';
$('clearHive').hidden = !hive && !build;
if (hive || plan?.working) lockHiveSize(true);
if (hive) {
  $('uploadLabel').textContent = 'Upload new screenshot';
  $('dropHint').hidden = true;
  for (const i of save.review?.check || []) {
    $('checkList').hidden = false;
    const chip = el(el($('checkSlots'), 'span', 'btn py-1'), 'span', 'inline-flex items-center gap-1.5');
    el(chip, 'span', 'bar size-6 shrink-0');
    el(chip, 'span', 'font-medium', hive[i].bee);
    el(chip, 'span', 'text-stone-500', Hive.where(i));
  }
}

// Hive
$('emptyHive').hidden = state !== 'empty';
$('buildPreview').hidden = state !== 'plan';
$('swapView').hidden = state !== 'own';
for (const s of document.querySelectorAll('.viewSwitch')) s.hidden = !hive || !build;
const svg = $({ empty: 'emptyGrid', own: 'hive', plan: 'metaHive' }[state]);
Hive.empty(svg, { empty: Number(form.size) || 50, own: hive?.length, plan: build?.layout.length }[state]);

// Estimate
const estimate = $('estimate');
const stats = el(estimate, 'dl', 'grid grid-cols-2 gap-4');
const color = ['red', 'blue', 'white'].find((c) => goal.includes(c));
for (const name of [
  'Honey/h (rough)' + (state !== 'empty' ? ' · ' + LABELS[form.mode || 'boost'] : ''),
  color && state !== 'empty' ? color[0].toUpperCase() + color.slice(1) + ' field capacity' : 'Capacity'
]) {
  const stat = el(stats, 'div');
  el(stat, 'dt', 'text-sm text-stone-400', name);
  el(stat, 'dd', 'mt-1 text-2xl font-semibold tabular-nums', '—');
  if (state !== 'empty') el(stat, 'dd', 'text-sm text-stone-500', '—');
}
const dashes = (names) => names.map((name) => [name, '—']);
metrics(el(estimate, 'div', 'metrics'), dashes(['First 30 min', 'In field', 'Peak Inspire']));
if (state !== 'empty') {
  const lines = el(estimate, 'div', 'forecast-lines');
  for (const name of [
    'Boosts and nectars',
    'Amulets',
    'Beequips',
    'Digital drives',
    'Precise attack',
    'Pollen lost to a full bag'
  ]) {
    const row = el(lines, 'div', 'flex justify-between gap-4');
    el(row, 'span', 'text-stone-400', name);
    el(row, 'span', 'tabular-nums', '—');
  }
  for (const name of ['Capacity formula', 'Buff uptime', 'Simulation notes'])
    el(
      el(estimate, 'details', 'mt-3 border-t border-white/10 pt-3'),
      'summary',
      'cursor-pointer text-sm text-stone-300',
      name
    );
  if (state === 'plan' && hive) el(estimate, 'p', 'bar mt-3 text-sm', '—');
}

// Inspector
$('swapDetails').hidden = state !== 'own';
$('inspectorPanel').hidden = state === 'own';
metrics($('swapMetrics'), dashes(['Bees', 'Combos', 'To review']));
if (state === 'empty') {
  metrics($('buildMetrics'), [
    ['Gear slots', '0/' + Number($('slots').value)],
    ['Signs spent', '0'],
    ['Combos', '0']
  ]);
  el($('metaCombos'), 'li', 'text-sm text-stone-400', 'No combos.');
} else metrics($('buildMetrics'), dashes(['Gear slots', 'Signs spent', 'Combos']));
if (state === 'plan') {
  const cards = isSimple() ? $('picks') : $('metaCombos');
  for (const c of build.active) {
    const key = el($('comboKeys'), 'button', 'btn');
    el(key, 'span', 'size-2 rounded-sm').style.background = c.color || '#ededed';
    key.append(c.name);

    const card = el(el(cards, 'li'), 'div', 'flex w-full gap-3 rounded-lg bg-stone-950/60 p-3');
    el(card, 'span', 'bar size-14 shrink-0');
    const body = el(card, 'div', 'min-w-0 flex-1');
    const head = el(body, 'div', 'flex flex-wrap items-center gap-2');
    el(head, 'span', 'font-medium', c.name);
    el(head, 'button', 'btn ml-auto py-0.5 text-xs', 'Remove');
    el(body, 'p', 'mt-0.5 whitespace-pre-line text-sm', c.effect);
  }
  if (build.active.length) el($('comboKeys'), 'button', 'btn', 'Show all');
}
