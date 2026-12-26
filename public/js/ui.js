// Small page helpers shared by both hive views.
export const $ = (id) => document.getElementById(id);
export function el(parent, tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  parent.append(n);
  return n;
}
export const short = (x) => {
  if (!Number.isFinite(x)) return '–';
  for (const [v, s] of [
    [1e15, 'Qd'],
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'K']
  ])
    if (Math.abs(x) >= v) return (x / v).toFixed(2) + s;
  return String(Math.round(x));
};
export const pct = (x) => Math.round(x * 1000) / 10 + '%';
export function metrics(parent, values) {
  parent.replaceChildren();
  for (const [name, value] of values) {
    const cell = el(parent, 'div');
    el(cell, 'span', 'text-xs text-stone-400', name);
    el(cell, 'strong', 'block font-mono font-medium', value);
  }
}

export const padlock = (on) =>
  `<svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"${on ? ' fill="currentColor"' : ''}/><path d="M8 11V7a4 4 0 0 1 ${on ? '8 0v4' : '7.8-1.3'}"/></svg>`;

export const EDIT_HINT =
  'Drag a bee to swap it, or select a slot and click a bee to place it there. Shift+click another slot also swaps.';

export function showEditing(button, on) {
  button.querySelector('span').textContent = on ? 'Done' : 'Edit hive';
  button.closest('.board').classList.toggle('editing', on);
}
export function setStatus(text, error = false) {
  const s = $('scanStatus');
  s.hidden = !text;
  s.textContent = text || '';
  s.className = 'text-sm ' + (error ? 'text-red-400' : 'text-stone-400');
}

export function download(name, value) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  a.download = name + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const LABELS = {
  red: 'Red honey',
  blue: 'Blue honey',
  white: 'White honey',
  attack: 'Attack',
  rbc: 'RBC (blue)',
  'rbc-red': 'RBC (red)',
  boost: 'Boosting',
  macro: 'Pattern macro',
  ai: 'AI gather'
};

// Settings
// The playstyle radio buttons as one field: read or set .value.
export const playstyle = $('metaForm').elements.mode;
const view = $('metaForm').elements.view;
export const isSimple = () => view.value === 'simple';
// app.css hides what the other view doesn't use.
export const showView = () => (document.documentElement.dataset.view = view.value);
const FORM = ['profile', 'size', 'level', 'budget', 'slots', 'swappers', 'maxChanges'];
export const rarityLimits = () => [...document.querySelectorAll('[data-rarity]')];
export const formState = () => ({
  ...Object.fromEntries(FORM.map((id) => [id, $(id).value])),
  mode: playstyle.value,
  view: view.value,
  rarity: Object.fromEntries(rarityLimits().map((input) => [input.dataset.rarity, input.value]))
});
// Goal and playstyle are left to the caller, because their choices depend on the data.
export function restoreForm({ profile, mode, rarity, view: saved, ...values }) {
  // Saves from before there was a choice keep what they had.
  view.value = saved || (values.size ? 'advanced' : 'simple');
  showView();
  for (const id of FORM) if (values[id] != null) $(id).value = values[id];
  for (const input of rarityLimits()) input.value = rarity?.[input.dataset.rarity] ?? '';
}
export function bloomSettings() {
  const perMinute = Math.min(100000, Math.max(0, +$('blooms').value || 0));
  return { perMinute, burst: perMinute ? 5 : 1, collection: 0.8 };
}
export function lockHiveSize(locked) {
  $('size').disabled = locked;
  $('size')
    .closest('.stepper')
    ?.querySelectorAll('button')
    .forEach((b) => (b.disabled = locked));
}
