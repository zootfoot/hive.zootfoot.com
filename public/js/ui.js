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

export const EDIT_HINT =
  'Drag a bee to swap it, or select a slot and click a bee to replace it. Shift+click another slot also swaps.';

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

// Settings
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
