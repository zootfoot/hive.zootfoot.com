import { HiveStats } from '../stats.js';
import { padlock } from '../ui.js';
import { button, card, h } from './elements.js';
import { MAX_BEEQUIPS } from './saved.js';

const { ROLL_STATS, ROLL_ABILITIES, splitRoll, joinRoll, withOwnAbilities } = HiveStats;
function rollSummary(roll, grants) {
  const { values, abilities, extra } = splitRoll(roll, grants);
  const parts = [...abilities];
  for (const s of ROLL_STATS) {
    const v = values[s.id];
    if (v) parts.push((s.unit === '×' ? '×' + v : '+' + v + s.unit) + ' ' + (s.hive ? 'Hive ' : '') + s.label);
  }
  if (extra) parts.push(extra.replace(/\{HB\}/g, 'Hive').replace(/\{[^}]*\} */g, ''));
  return parts.join(', ') || 'No stats set';
}

function editBeequip(ctx, index = -1) {
  const current = ctx.state.beequips[index];
  let item = current?.item || null;
  let draft;
  const fill = (roll, grants) =>
    (draft = splitRoll(roll, withOwnAbilities({ item, grants }, ctx.beequips.items).grants));
  fill(current?.roll, current?.grants);
  const dialog = h('dialog', 'card itemPicker space-y-4');
  dialog.setAttribute('aria-label', current ? 'Edit beequip' : 'Add beequip');
  const choose = (name) => {
    const other = name !== item;
    item = name;
    if (other) fill('');
    paint();
  };

  function paintPicker() {
    const grid = h('div', 'iconGrid');
    const search = Object.assign(h('input', 'input'), { type: 'search', placeholder: 'Search beequips' });
    search.setAttribute('aria-label', 'Search beequips');
    for (const name of Object.keys(ctx.beequips.items).sort()) {
      const { limit } = ctx.beequips.items[name];
      const owned = ctx.state.beequips.filter((g, i) => g.item === name && i !== index).length;
      const b = h('button', 'iconTile disabled:opacity-40');
      b.type = 'button';
      b.disabled = owned >= limit;
      b.title = b.disabled ? 'You already have ' + owned + ' of ' + limit : name;
      b.append(Object.assign(h('img', 'object-contain'), { src: ctx.art[name], alt: '' }), h('span', '', name));
      b.onclick = () => choose(name);
      grid.append(b);
    }
    search.oninput = () => {
      const q = search.value.trim().toLowerCase();
      for (const b of grid.children) b.hidden = !b.textContent.toLowerCase().includes(q);
    };
    dialog.append(search, grid);
  }

  function field(s) {
    const l = h('label', 'statField', s.label),
      box = h('span', 'statBox');
    const input = Object.assign(h('input', 'input'), {
      type: 'number',
      step: 'any',
      min: 0,
      value: draft.values[s.id] ?? '',
      placeholder: '—',
      inputMode: 'decimal'
    });
    input.oninput = () => {
      if (input.valueAsNumber > 0) draft.values[s.id] = input.valueAsNumber;
      else delete draft.values[s.id];
    };
    box.append(input, h('span', 'text-xs text-stone-400', s.unit));
    l.append(box);
    return l;
  }
  function statGroups(stats) {
    const box = h('div', 'space-y-3');
    for (const [title, hive] of [
      ['Hive bonus', true],
      ['Bee wearing it', false]
    ]) {
      const list = stats.filter((s) => s.hive === hive);
      if (!list.length) continue;
      const grid = h('div', 'statGrid');
      grid.append(...list.map(field));
      box.append(h('h3', 'text-sm font-medium text-stone-300', title), grid);
    }
    return box;
  }

  function paintRoll() {
    const rule = ctx.beequips.items[item];
    const rolls = ctx.beequips.rolls.filter((r) => r.item === item);
    const top = h('div', 'flex items-center gap-3');
    const info = h('div', 'min-w-0 flex-1');
    info.append(
      h('div', 'font-medium', item),
      h('div', 'text-xs text-stone-400', 'Limit ' + rule.limit + ', bee level ' + rule.level + '+')
    );
    top.append(
      Object.assign(h('img', 'object-contain'), { src: ctx.art[item], alt: '' }),
      info,
      button('Change beequip', () => choose(null))
    );
    dialog.append(top);

    if (rolls.length) {
      const pickRoll = h('select', 'input');
      pickRoll.add(new Option('Choose a roll to fill in', ''));
      rolls.forEach((r, i) => pickRoll.add(new Option(rollSummary(r.roll, r.grants), i)));
      pickRoll.onchange = () => {
        const r = rolls[pickRoll.value];
        if (!r) return;
        fill(r.roll, r.grants);
        paint();
      };
      const l = h('label', 'label', 'Common rolls');
      l.append(pickRoll);
      dialog.append(l);
    }

    const abilities = h('div', 'flex flex-wrap gap-1.5');
    for (const a of ROLL_ABILITIES) {
      const b = button(
        a,
        () => {
          const on = !draft.abilities.has(a);
          if (on) draft.abilities.add(a);
          else draft.abilities.delete(a);
          b.setAttribute('aria-pressed', String(on));
        },
        draft.abilities.has(a)
      );
      b.disabled = Boolean(rule.grants?.includes(a)); // it always has this one
      abilities.append(b);
    }

    // Stats this beequip is known to roll come first; the rest stay one click away.
    const usual = new Set(
      rolls
        .flatMap((r) => Object.keys(splitRoll(r.roll).values))
        .concat(
          Object.keys(draft.values),
          ROLL_STATS.filter((s) => s.hive && rule.stats?.includes(s.label)).map((s) => s.id)
        )
    );
    const more = h('details', 'space-y-3');
    more.open = !usual.size;
    more.append(
      h('summary', 'text-sm text-stone-300', 'More stats'),
      statGroups(ROLL_STATS.filter((s) => !usual.has(s.id)))
    );
    dialog.append(
      statGroups(ROLL_STATS.filter((s) => usual.has(s.id))),
      h('h3', 'text-sm font-medium text-stone-300', 'Abilities'),
      abilities,
      more
    );
    const other = Object.assign(h('input', 'input'), { value: draft.extra });
    other.oninput = () => (draft.extra = other.value);
    const otherLabel = h('label', 'label', 'Anything else');
    otherLabel.append(other);
    more.append(otherLabel);

    const foot = h('div', 'flex justify-end gap-2');
    foot.append(
      button('Clear stats', () => {
        fill('');
        paint();
      }),
      button('Save beequip', () => {
        const entry = { item, roll: joinRoll(draft), grants: [...draft.abilities], high: 0, keep: current?.keep };
        if (current) ctx.state.beequips[index] = entry;
        else ctx.state.beequips.push(entry);
        dialog.close();
        ctx.commit();
      })
    );
    dialog.append(foot);
  }

  function paint() {
    const head = h('div', 'flex items-center justify-between gap-2');
    head.append(
      h('h2', 'font-semibold', current ? 'Edit beequip' : 'Add beequip'),
      button('Cancel', () => dialog.close())
    );
    dialog.replaceChildren(head);
    if (item) paintRoll();
    else paintPicker();
  }
  paint();
  dialog.onclose = () => dialog.remove();
  dialog.onpointerdown = (e) => {
    const r = dialog.getBoundingClientRect();
    if (e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom))
      dialog.close();
  };
  document.body.append(dialog);
  dialog.showModal();
}

export function beequipCard(ctx) {
  const c = card('Beequips', ctx.state.beequips.length + ' of ' + MAX_BEEQUIPS + ' equipped');
  const list = h('ul', 'space-y-1.5');
  ctx.state.beequips.forEach((g, i) => {
    const row = h('li', 'flex items-center gap-2 rounded-lg bg-stone-950/60 p-1.5');
    const edit = h('button', 'flex min-w-0 flex-1 items-center gap-2 text-left hover:text-amber-300');
    edit.type = 'button';
    const text = h('span', 'min-w-0 flex-1 text-xs');
    text.append(
      h('span', 'block font-medium', g.item),
      h('span', 'block text-stone-400', rollSummary(g.roll, g.grants)),
      g.scanned && g.roll ? h('span', 'block text-amber-300', 'Typical stats. Click to set yours.') : ''
    );
    edit.append(Object.assign(h('img', 'size-8 shrink-0 object-contain'), { src: ctx.art[g.item], alt: '' }), text);
    edit.onclick = () => editBeequip(ctx, i);
    const remove = h('button', 'btn', '×');
    remove.type = 'button';
    remove.setAttribute('aria-label', 'Remove ' + g.item);
    remove.onclick = () => {
      ctx.state.beequips.splice(i, 1);
      ctx.commit();
    };
    // Without new beequips the plan keeps all of them anyway.
    const keep = h('button', 'btn px-1.5 [.keep-all_&]:hidden ' + (g.keep ? 'text-amber-300' : 'text-stone-400'));
    keep.type = 'button';
    keep.innerHTML = padlock(g.keep);
    keep.title = g.keep ? 'Let the plan replace it' : 'Keep it in every plan';
    keep.setAttribute('aria-label', keep.title + ': ' + g.item);
    keep.setAttribute('aria-pressed', String(Boolean(g.keep)));
    keep.onclick = () => {
      g.keep = !g.keep;
      ctx.commit();
    };
    row.append(edit, keep, remove);
    list.append(row);
  });
  const add = h('button', 'btn w-full', 'Add beequip');
  add.type = 'button';
  add.disabled = ctx.state.beequips.length >= MAX_BEEQUIPS;
  add.onclick = () => editBeequip(ctx);
  c.append(list, add);
  return c;
}
