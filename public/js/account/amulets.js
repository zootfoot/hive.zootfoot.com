import { changeTier } from '../amulet-tiers.js';
import { button, card, h, iconTile, img, shortNum } from './elements.js';
import { AMULETS, PASSIVES, STAR_TIER_CAP, STATS } from './presets.js';

function amuletSummary(a) {
  const parts = [];
  if (a.type === 'Star' && STAR_TIER_CAP[a.tier]) parts.push('×' + STAR_TIER_CAP[a.tier] + ' Capacity');
  for (const [k, v] of Object.entries(a.stats)) {
    if (!v) continue;
    const label = STATS[k] || k;
    parts.push(label.startsWith('%') ? '+' + v + label : '+' + shortNum(v) + ' ' + label);
  }
  return parts.join(' · ') || 'No stats yet';
}
export function amuletCard(ctx) {
  const c = card('Amulets'),
    grid = h('div', 'iconGrid');
  for (const type of Object.keys(AMULETS)) {
    const a = ctx.state.amulets.find((x) => x.type === type);
    const icons = ctx.items.amulets.find((x) => x.name === type + ' Amulet')?.icons || {};
    const b = iconTile(
      type,
      icons[a?.tier] || Object.values(icons).at(-1),
      a ? a.tier + ' · ' + amuletSummary(a) : 'Not equipped',
      () => editAmulets(ctx, type)
    );
    if (!a) b.classList.add('grayscale', 'opacity-40');
    grid.append(b);
  }
  c.append(grid);
  return c;
}

function editAmulets(ctx, initial) {
  const visited = new Map();
  const draft = structuredClone(ctx.state.amulets),
    dialog = h('dialog', 'card'),
    types = Object.keys(AMULETS);
  dialog.id = 'rolls';
  dialog.setAttribute('aria-label', 'Edit amulets');
  document.body.append(dialog);
  const defaults = {
    Star: 'pollen redPollen bluePollen whitePollen beeAbilityRate criticalChance instantConversion beeGatherPollen convertRateMult',
    Moon: 'flatCapacity honeyPerPollen whitePollen beeGatherPollen',
    Ant: 'criticalChance criticalPower beeAttack playerMovespeed redPollen bluePollen whitePollen convertRate',
    'Stick Bug': 'beeAttack beeAttackPct redBeeAttack blueBeeAttack redPollen bluePollen whitePollen honeyFromTokens',
    'King Beetle': 'convertRate beeAttack fieldPollen',
    Shell: 'goo gooConversion pollen honeyFromTokens redPollen bluePollen whitePollen',
    Cog: 'beeAttackPct abilityLifespan superCritPower honeyFromTokens redPollen bluePollen whitePollen flamePollen bubblePollen markPollen instantRedConversion instantBlueConversion instantWhiteConversion'
  };
  function paint(type) {
    const a = draft.find((x) => x.type === type),
      tiers = AMULETS[type];
    const head = h('div', 'flex items-center justify-between gap-2');
    head.append(
      h('h2', 'text-lg font-semibold', 'Amulets'),
      button('Cancel', () => dialog.close())
    );
    const nav = h('div', 'amuNav');
    for (const key of types) {
      const item = draft.find((x) => x.type === key),
        icons = ctx.items.amulets.find((x) => x.name === key + ' Amulet')?.icons || {};
      const b = button(key, () => paint(key), key === type);
      const slug = icons[item?.tier] || Object.values(icons).at(-1);
      if (slug) b.prepend(img(slug, 'size-9 object-contain' + (item ? '' : ' opacity-40 grayscale')));
      nav.append(b);
    }
    const body = h('div', 'rollBody space-y-3');
    const bar = h('div', 'flex items-center justify-between gap-2');
    bar.append(h('h3', 'font-semibold', type + ' Amulet'));
    body.append(bar);
    if (!a) {
      bar.append(
        button('Equip', () => {
          draft.push({ type, tier: tiers.at(-1), stats: {}, passives: [] });
          paint(type);
        })
      );
      body.append(h('p', 'text-sm text-stone-400', 'Not equipped.'));
    } else {
      bar.append(
        button('Unequip', () => {
          visited.delete(type);
          draft.splice(draft.indexOf(a), 1);
          paint(type);
        })
      );
      if (tiers.length > 1) {
        const row = h('div', 'flex flex-wrap gap-2');
        tiers.forEach((t) =>
          row.append(
            button(
              t,
              () => {
                if (a.tier === t) return;
                if (!visited.has(type)) visited.set(type, new Map());
                const saved = visited.get(type);
                saved.set(a.tier, structuredClone(a));
                if (saved.has(t)) Object.assign(a, structuredClone(saved.get(t)));
                else changeTier(a, t);
                paint(type);
              },
              a.tier === t
            )
          )
        );
        body.append(row);
      }
      if (visited.has(type))
        body.append(
          h(
            'p',
            'text-xs text-stone-400',
            'Tier changes estimate rolls from the wiki ranges. You can edit the values below.'
          )
        );
      if (type === 'Star' && ['Diamond', 'Supreme'].includes(a.tier)) {
        const diamond = a.tier === 'Diamond';
        body.append(
          h('p', 'text-xs text-stone-400', diamond ? 'Passive · Choose up to one' : 'Passives · Choose up to two')
        );
        const row = h('div', 'flex flex-wrap gap-2');
        for (const p of diamond ? ['Guiding Star', 'Star Shower'] : PASSIVES) {
          const active = a.passives.includes(p),
            b = button(
              p,
              () => {
                a.passives = active ? a.passives.filter((x) => x !== p) : [...a.passives, p];
                paint(type);
              },
              active
            );
          b.disabled = !active && a.passives.length >= (diamond ? 1 : 2);
          row.append(b);
        }
        body.append(row);
      }
      const grid = h('div', 'statGrid'),
        extra = h('details', 'space-y-3'),
        rest = h('div', 'statGrid');
      const common = [...new Set([...defaults[type].split(' '), ...Object.keys(a.stats)])];
      const label = (k) => STATS[k]?.replace(/^% /, '') || k;
      function field(k) {
        const l = h('label', 'statField', label(k)),
          box = h('span', 'statBox');
        const input = Object.assign(h('input', 'input'), {
          type: 'number',
          step: 'any',
          min: 0,
          value: a.stats[k] ?? '',
          placeholder: '—',
          inputMode: 'decimal'
        });
        input.dataset.stat = k;
        input.oninput = () => {
          if (input.value === '' || input.valueAsNumber < 0) delete a.stats[k];
          else a.stats[k] = input.valueAsNumber;
        };
        input.onfocus = () => input.select();
        box.append(input, h('span', 'text-xs text-stone-400', STATS[k]?.startsWith('%') ? '%' : ''));
        l.append(box);
        return l;
      }
      common.forEach((k) => grid.append(field(k)));
      const search = Object.assign(h('input', 'input'), {
        type: 'search',
        placeholder: 'Filter additional stats'
      });
      const others = Object.keys(STATS).filter((k) => !common.includes(k));
      others.forEach((k) => rest.append(field(k)));
      search.oninput = () =>
        [...rest.children].forEach(
          (l, i) => (l.hidden = !label(others[i]).toLowerCase().includes(search.value.trim().toLowerCase()))
        );
      extra.append(h('summary', 'text-sm text-stone-300', 'More stats'), search, rest);
      const hint = h('div', 'flex items-center justify-between gap-2');
      hint.append(
        h('span', 'text-xs text-stone-400', 'Leave missing rolls blank. Tab moves to the next value.'),
        button('Clear rolls', () => {
          a.stats = {};
          paint(type);
        })
      );
      body.append(hint, grid, extra);
    }
    const footer = h('div', 'flex items-center justify-between gap-2');
    footer.append(
      h('span', 'text-xs text-stone-400', draft.length + ' of 7 equipped'),
      button('Save amulets', () => {
        ctx.state.amulets = draft;
        dialog.close();
        ctx.commit();
      })
    );
    dialog.replaceChildren(head, nav, body, footer);
  }
  paint(initial);
  dialog.onclose = () => dialog.remove();
  dialog.showModal();
}
