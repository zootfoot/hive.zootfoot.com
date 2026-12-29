// The account editor in the sidebar: tool, accessories, amulets, beequips, badges and alts.
import { data, saves } from '../state.js';
import { $ } from '../ui.js';
import { amuletCard } from './amulets.js';
import { altCard, badgeCard } from './badges.js';
import { beequipCard } from './beequips.js';
import { button, h } from './elements.js';
import { equipmentCard } from './equipment.js';
import { PRESETS } from './presets.js';
import { readAccount } from './read.js';
import { openAccount, withScanned } from './saved.js';

const SECTIONS = {
  Equipment: equipmentCard,
  Amulets: amuletCard,
  Beequips: beequipCard,
  Badges: badgeCard,
  Alts: altCard
};

function mountAccount(root, { items, badges: badgeData, beequips, art }) {
  const saved = openAccount(saves.save.account, { badgeData, beequips });
  const byName = {};
  for (const [kind, list] of Object.entries(items)) for (const x of list) byName[x.name] = { ...x, kind };
  // Passed to every section. Sections change ctx.state, then call ctx.commit().
  const ctx = {
    items,
    byName,
    badgeData,
    beequips,
    art,
    get state() {
      return saved.state;
    },
    commit
  };

  function commit(automatic) {
    saved.track(automatic);
    render();
    document.dispatchEvent(new CustomEvent('accountchange'));
  }

  function presetPicker() {
    const presets = h('div', 'flex flex-wrap gap-2');
    for (const [key, p] of Object.entries(PRESETS)) {
      const b = button(p.label, () => {
        saved.applyPreset(key);
        commit(true);
      });
      b.className = 'btn py-1.5';
      b.title = 'Sets tool, accessories, amulets and alts';
      presets.append(b);
    }
    const box = h('details', 'text-sm');
    box.append(
      h('summary', 'cursor-pointer text-stone-300 hover:text-white', 'Apply an endgame preset'),
      h(
        'p',
        'my-3 text-stone-400',
        'Goal changes keep your edits. Applying a preset here resets equipment, amulets and alts. Badges stay unchanged.'
      ),
      presets
    );
    return box;
  }

  function render() {
    const expanded = [...root.children].filter((d) => d.open).map((d) => d.dataset.key);
    root.replaceChildren();
    for (const [key, card] of Object.entries(SECTIONS)) {
      const d = h('details', 'space-y-3');
      d.dataset.key = key;
      d.append(h('summary', 'text-sm font-medium text-stone-300 hover:text-white', key), card(ctx));
      d.open = expanded.includes(key);
      root.append(d);
    }
    root.append(presetPicker());
  }

  render();
  return {
    get state() {
      return saved.state;
    },
    read: () => readAccount(ctx),
    // Takes over the beequips seen in a screenshot and counts the new ones.
    addScanned(found, goal) {
      const before = new Set(saved.state.beequips);
      const next = withScanned(saved.state.beequips, found, beequips, goal);
      const added = next.filter((g) => !before.has(g)).length;
      if (added || next.length !== before.size) {
        saved.state.beequips = next;
        commit();
      }
      return added;
    },
    followGoal: (goal) => saved.followGoal(goal) && commit(true),
    initialGoal: saved.state.goal || saved.state.base
  };
}

// Set once the data has loaded; await accountReady before the first use.
export let account;
export const accountReady = data.then((d) => (account = mountAccount($('account'), d)));
