import { card, h, iconTile, shortNum } from './elements.js';
import { SLOTS } from './presets.js';

const statText = (line) => line.replace(/^x/, 'Ã—');
const toolRate = (t) => (t.collect * t.patches) / t.time;
export function equipmentCard(ctx) {
  const c = card('Equipment'),
    grid = h('div', 'iconGrid');
  for (const [slot, label, kind] of [['tool', 'Tool', 'tools'], ...SLOTS]) {
    const current = ctx.byName[slot === 'tool' ? ctx.state.tool : ctx.state.gear[slot]];
    const b = iconTile(label, current?.icon, current?.name || 'None', () => {
      const dialog = h('dialog', 'card itemPicker'),
        head = h('div', 'flex items-center justify-between gap-2');
      const close = h('button', 'btn', 'Cancel');
      close.onclick = () => dialog.close();
      head.append(h('h2', 'font-semibold', label), close);
      const choices = h('div', 'iconGrid');
      for (const item of ['tools', 'bags'].includes(kind) ? ctx.items[kind] : [{ name: '' }, ...ctx.items[kind]]) {
        const info =
          kind === 'tools'
            ? shortNum(toolRate(item)) + '/s'
            : kind === 'bags'
              ? shortNum(item.capacity) + ' capacity'
              : (item.stats || []).map(statText).join(' · ');
        const option = iconTile(item.name || 'None', item.icon, info || 'None', () => {
          if (slot === 'tool') ctx.state.tool = item.name;
          else ctx.state.gear[slot] = item.name;
          dialog.close();
          ctx.commit();
        });
        option.setAttribute('aria-pressed', String(item.name === (current?.name || '')));
        choices.append(option);
      }
      dialog.setAttribute('aria-label', label);
      dialog.append(head, choices);
      document.body.append(dialog);
      dialog.onclose = () => dialog.remove();
      dialog.showModal();
    });
    grid.append(b);
  }
  c.append(grid);
  return c;
}
