import { Hive } from './hive.js';
import { custom, swap } from './state.js';
import { rosterCombos } from './swaps.js';
import { el } from './ui.js';

// How many bees still need the mutation of a combo, going by the bees in the user's own hive.
function missingMutations({ slots, mutation }) {
  const own = (swap.hive || []).filter((b) => b.mutation === mutation).map((b) => b.bee);
  return slots.filter(({ bee }) => {
    const i = own.indexOf(bee);
    if (i >= 0) own.splice(i, 1);
    return i < 0;
  }).length;
}

// One combo card: shape preview, name, mutation, effect. tag: 'New' | 'Lost' | undefined.
// toMutate: how many of its bees get their mutation from the plan, when that is known.
export function comboItem(list, d, combo, onFocus, tag, toMutate) {
  const li = el(list, 'li');
  li.dataset.id = combo.id;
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
  const { mutation, slots } = d.comboById[combo.id];
  if (mutation) {
    const have = slots.length - (toMutate ?? missingMutations({ slots, mutation }));
    el(
      body,
      'span',
      'mt-0.5 block text-xs text-violet-300',
      `Needs ${slots.length} ${mutation} mutations` +
        (have ? `, you have ${have === slots.length ? 'all ' : ''}${have}` : '')
    );
  }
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

// The search at the top, and the combos a hive doesn't have: the Always ones, those its bees can make with the Never ones,
// and the rest. Call it after adding the cards of the active ones. view keeps what is open and typed. state: see ruleSwitch.
export function otherCombos(list, d, { layout, active, weights, title, view, place, state }) {
  const on = new Set(active.map((c) => c.id));
  const possible = new Map(rosterCombos(layout, d.combos).map((c) => [c.pattern.id, c]));
  const add = (parent, pattern) => {
    const { ready } = possible.get(pattern.id) || {};
    const can = possible.has(pattern.id);
    const tag = can ? undefined : 'Needs other bees';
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
  const cards = [...list.children].filter((li) => li.dataset.id);

  const rank = ({ id }) => (never.has(id) ? 0 : 2 + Number(possible.get(id)?.ready ?? -1));
  const rest = d.combos
    .filter((c) => !on.has(c.id) && !always.has(c.id))
    .sort((a, b) => rank(b) - rank(a) || (weights[b.id] || 0) - (weights[a.id] || 0));
  const listed = ({ id }) => possible.has(id) || never.has(id);
  // Drawn when opened, because there are hundreds.
  const group = (name, open, combos) => {
    if (!combos.length) return [];
    const li = el(list, 'li', 'pt-2');
    const details = el(li, 'details');
    el(details, 'summary', 'cursor-pointer text-sm font-medium text-stone-300', `${name} (${combos.length})`);
    const ul = el(details, 'ul', 'mt-2 space-y-2');
    const draw = () => details.open && !ul.children.length && combos.forEach((c) => add(ul, c));
    details.open = Boolean(view[open]);
    details.ontoggle = () => {
      view[open] = details.open;
      draw();
    };
    draw();
    return [li];
  };
  const groups = [
    ...group(title, 'rosterCombosOpen', rest.filter(listed)),
    ...group(
      'Needs other bees',
      'otherCombosOpen',
      rest.filter((c) => !listed(c))
    )
  ];

  const top = document.createElement('li');
  list.prepend(top);
  top.className = 'comboSearch';
  const search = el(top, 'input', 'input');
  search.type = 'search';
  search.placeholder = 'Search all combos by name, bee or effect…';
  search.setAttribute('aria-label', 'Search all combos');
  search.value = view.comboSearch || '';
  const found = el(el(list, 'li'), 'ul', 'space-y-2');
  search.oninput = () => {
    view.comboSearch = search.value;
    const q = search.value.trim().toLowerCase();
    const fits = ({ name, effect, mutation, slots }) =>
      [name, effect, mutation || '', ...slots.map((s) => s.bee)].some((text) => text.toLowerCase().includes(q));
    for (const li of cards) li.hidden = !fits(d.comboById[li.dataset.id]);
    for (const li of groups) li.hidden = Boolean(q);
    found.replaceChildren();
    if (!q) return;
    rest.filter(fits).forEach((c) => add(found, c));
    if (!found.children.length && cards.every((li) => li.hidden))
      el(found, 'li', 'text-sm text-stone-400', 'No matching combos.');
  };
  search.oninput();
}
