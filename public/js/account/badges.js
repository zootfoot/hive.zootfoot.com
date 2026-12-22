import { card, h, select, shortNum } from './elements.js';
import { ALTS } from './presets.js';

export function badgePreset(badgeData, kind) {
  return Object.fromEntries(
    badgeData.badges.map((b) => [
      b.id,
      kind === 'gm'
        ? 'Grandmaster'
        : kind === 'ace'
          ? 'Ace'
          : kind === 'none'
            ? 'None'
            : b.id === 'mountainTop'
              ? 'Ace'
              : ['quest', 'battle', 'stickerStack', 'hiveHub'].includes(b.id)
                ? 'Master'
                : 'Grandmaster'
    ])
  );
}

export function badgeCard(ctx) {
  const gm = ctx.badgeData.badges.filter((b) => ctx.state.badges[b.id] === 'Grandmaster').length;
  const c = card('Badges', gm + ' of ' + ctx.badgeData.badges.length + ' Grandmaster');
  const presets = h('div', 'flex flex-wrap gap-2');
  for (const [k, label] of [
    ['gm', 'All Grandmaster'],
    ['typical', 'Typical endgame'],
    ['ace', 'All Ace'],
    ['none', 'None']
  ]) {
    const b = h('button', 'btn py-1.5', label);
    b.type = 'button';
    b.onclick = () => {
      ctx.state.badges = badgePreset(ctx.badgeData, k);
      ctx.commit();
    };
    presets.append(b);
  }
  const grid = h('div', 'grid grid-cols-1 gap-x-6 gap-y-3');
  for (const b of ctx.badgeData.badges) {
    const tier = ctx.state.badges[b.id] || 'None';
    const i = ctx.badgeData.tiers.indexOf(tier),
      v = b.values[i];
    const value = i <= 0 ? '' : b.mode === 'mult' ? '×' + v : b.mode === 'flat' ? '+' + shortNum(v) : '+' + v + '%';
    const r = h('label', 'flex items-center gap-3');
    const name = h('span', 'min-w-0 flex-1');
    name.append(
      h('span', 'block text-sm font-medium', b.name),
      h('span', 'block text-xs text-stone-400', value ? value + ' ' + b.label : b.label)
    );
    r.append(
      name,
      select(
        ctx.badgeData.tiers.map((t) => [t, t]),
        tier,
        (val) => {
          ctx.state.badges[b.id] = val;
          ctx.commit();
        },
        'input mt-0 w-32 py-1.5'
      )
    );
    grid.append(r);
  }
  c.append(presets, grid);
  return c;
}

export function altCard(ctx) {
  const c = card('Alt accounts');
  const grid = h('div', 'grid grid-cols-2 gap-3');
  for (const [k, label] of Object.entries(ALTS)) {
    const l = h('label', 'label', label);
    const input = Object.assign(h('input', 'input tabular-nums'), {
      type: 'number',
      min: '0',
      max: '10',
      value: ctx.state.alts[k] || 0
    });
    input.onchange = () => {
      ctx.state.alts[k] = Math.max(0, Math.round(+input.value || 0));
      ctx.commit();
    };
    l.append(input);
    grid.append(l);
  }
  c.append(grid);
  return c;
}
