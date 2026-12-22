import { Hive } from './hive.js';
import { el } from './ui.js';

// One combo card: shape preview, name, effect. tag: 'New' | 'Lost' | undefined.
export function comboItem(list, d, combo, onFocus, tag) {
  const li = el(list, 'li');
  const btn = el(
    li,
    'button',
    'flex w-full gap-3 rounded-lg bg-stone-950/60 p-3 text-left ring-1 ring-white/5 hover:ring-white/20 focus-visible:outline-2 focus-visible:outline-amber-400' +
      (tag === 'Lost' ? ' opacity-60' : '')
  );
  btn.type = 'button';
  const thumb = Hive.comboThumb(d.comboById[combo.id]);
  thumb.setAttribute('class', 'size-14 shrink-0');
  btn.append(thumb);
  const body = el(btn, 'div', 'min-w-0 flex-1');
  const head = el(body, 'div', 'flex flex-wrap items-center gap-2');
  el(head, 'span', 'font-medium' + (tag === 'Lost' ? ' line-through' : ''), combo.name);
  if (tag)
    el(
      head,
      'span',
      'rounded px-1.5 py-0.5 text-xs font-medium ' +
        (tag === 'New' ? 'bg-amber-400/15 text-amber-300' : 'bg-stone-700 text-stone-300'),
      tag
    );
  el(body, 'p', 'mt-0.5 whitespace-pre-line text-sm text-stone-400', combo.effect);
  btn.onclick = onFocus;
  return li;
}
