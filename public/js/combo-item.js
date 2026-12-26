import { Hive } from './hive.js';
import { custom } from './state.js';
import { rosterCombos } from './swaps.js';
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

const RULES = [
  ['always', 'Always', 'Optimize works this combo into every plan'],
  [null, 'Auto', 'Optimize decides'],
  ['never', 'Never', 'Optimize keeps this combo out of every plan']
];
// What a card says while its combo breaks the rule. failed: Optimize couldn't follow it. pending: it hasn't yet.
const NOTES = {
  always: { failed: "Doesn't fit within your limits", pending: 'Optimize to add it' },
  never: { failed: "Couldn't be avoided within your limits", pending: 'Optimize to remove it' }
};
// The Always / Auto / Never switch on a combo card. active: the hive has the combo.
export function ruleSwitch(li, { id, name }, active, state) {
  const row = el(li.querySelector('div'), 'div', 'mt-2 flex flex-wrap items-center gap-2');
  const seg = el(row, 'div', 'seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Use ' + name);
  const note = el(row, 'span', 'text-xs text-amber-300 empty:hidden');
  const buttons = RULES.map(([rule, label, title]) => {
    const button = el(seg, 'button', 'px-2 py-0.5 text-xs', label);
    button.type = 'button';
    button.title = title;
    button.onclick = (e) => {
      e.stopPropagation();
      for (const key of ['always', 'never']) custom[key] = custom[key].filter((x) => x !== id);
      if (rule) custom[rule].push(id);
      press('pending');
      document.dispatchEvent(new CustomEvent('ruleschange'));
    };
    return button;
  });
  const press = (now) => {
    const current = custom.always.includes(id) ? 'always' : custom.never.includes(id) ? 'never' : null;
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(RULES[i][0] === current)));
    note.textContent = (current === (active ? 'never' : 'always') && NOTES[current][now]) || '';
  };
  press(state);
}

// The combos a hive doesn't have: the Always ones, then a list of those its bees can make and the Never ones. The search
// finds all of them. view keeps what is open and typed. state: see ruleSwitch.
export function otherCombos(list, d, { layout, active, weights, title, view, place, state }) {
  const on = new Set(active.map((c) => c.id));
  const possible = new Map(rosterCombos(layout, d.combos).map((c) => [c.pattern.id, c]));
  const add = (parent, pattern) => {
    const { ready } = possible.get(pattern.id) || {};
    const can = possible.has(pattern.id);
    const tag = !can ? 'Needs other bees' : ready ? pattern.mutation || undefined : 'Needs ' + pattern.mutation;
    const li = comboItem(parent, d, pattern, can ? () => place(pattern, ready) : null, tag);
    if (can) {
      const button = el(
        li.querySelector('div > div'),
        'span',
        'ml-auto shrink-0 rounded bg-amber-400/15 px-2 py-0.5 text-xs font-medium text-amber-300',
        ready ? 'Swap in' : 'Swap + Mut'
      );
      button.title = ready
        ? 'Rearrange bees in this roster to activate this combo'
        : 'Rearrange bees and apply ' + pattern.mutation + ' mutation to activate';
    }
    ruleSwitch(li, pattern, false, state);
  };
  const always = new Set(custom.always);
  const never = new Set(custom.never);
  for (const id of always) if (!on.has(id) && d.comboById[id]) add(list, d.comboById[id]);

  const rest = d.combos
    .filter((c) => !on.has(c.id) && !always.has(c.id))
    .map((pattern) => ({ pattern, ...possible.get(pattern.id) }))
    .sort(
      (a, x) =>
        Number(never.has(a.pattern.id)) - Number(never.has(x.pattern.id)) ||
        Number(x.ready ?? -1) - Number(a.ready ?? -1) ||
        (weights[x.pattern.id] || 0) - (weights[a.pattern.id] || 0)
    );
  const details = el(el(list, 'li', 'pt-2'), 'details');
  details.open = Boolean(view.rosterCombosOpen);
  const listed = ({ id }) => possible.has(id) || never.has(id);
  const count = rest.filter(({ pattern }) => listed(pattern)).length;
  el(details, 'summary', 'cursor-pointer text-sm font-medium text-stone-300', `${title} (${count})`);
  const filter = el(details, 'input', 'input mt-2');
  filter.type = 'search';
  filter.placeholder = 'Search all combos by name or effect…';
  filter.setAttribute('aria-label', 'Search all combos');
  filter.value = view.comboFilter || '';
  const found = el(details, 'ul', 'mt-2 space-y-2');
  const render = () => {
    found.replaceChildren();
    if (!details.open) return;
    const q = filter.value.trim().toLowerCase();
    for (const { pattern } of rest) {
      if (q ? (pattern.name + '\n' + pattern.effect).toLowerCase().includes(q) : listed(pattern)) add(found, pattern);
    }
    if (!found.children.length) el(found, 'li', 'text-sm text-stone-400', 'No matching combos.');
  };
  details.ontoggle = () => {
    if (view.rosterCombosOpen === details.open) return;
    view.rosterCombosOpen = details.open;
    render();
  };
  filter.oninput = () => {
    view.comboFilter = filter.value;
    render();
  };
  render();
}
