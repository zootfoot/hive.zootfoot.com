// Everything the page scripts share: loaded data, the open save, the two hives and the settings.
import { setBadgeData } from './forecast.js';
import { Hive } from './hive.js';
import { browserSaves } from './saves.js';

export const loadJSON = (name) =>
  fetch(new URL('../data/' + name + '.json', import.meta.url)).then((r) => {
    if (!r.ok) throw Error('Could not load ' + name);
    return r.json();
  });

export const data = Promise.all(['art', 'bees', 'combos', 'scores', 'items', 'badges', 'beequips'].map(loadJSON)).then(
  ([art, bees, combos, scores, items, badges, beequips]) => {
    Hive.init({ art, bees });
    setBadgeData(badges);
    return {
      art,
      bees,
      combos,
      scores,
      items,
      beequips,
      badges,
      comboById: Object.fromEntries(combos.map((c) => [c.id, c]))
    };
  }
);

// The uploaded hive.
export const swap = { hive: null, planned: false, scan: null, editing: null, history: [] };
// The planned hive.
export const meta = {
  rows: null,
  build: null,
  working: null,
  history: [],
  before: null, // the plan that the last Optimize replaced, for Undo
  edited: false, // edited before the page was last loaded, so the undo history is gone
  mode: null,
  picked: null,
  editing: null,
  outlines: true,
  gear: true,
  assume: {},
  locks: [], // see locks.js
  picks: { want: [], skip: [] }, // combos turned on and off in Simple, and tidy for Prettify, see simple.js
  parked: null, // the Advanced plan while Simple shows its own
  ticket: 0
};

// Which hive the stats panel shows, and the bee level used for an uploaded hive.
export const statsView = { source: null, level: 20 };

export const PICKUP = { boost: 0.9, macro: 0.7, ai: 0.6 };
export const DRIVES = ['red', 'blue', 'white', 'glitched'];
// Slots of a hive built by hand start without a bee.
export const beesOf = (hive) => hive.filter((b) => b.bee);
export const countOf = (layout) => layout.reduce((c, b) => ((c[b.bee] = (c[b.bee] || 0) + 1), c), {});

export const saves = browserSaves();
// Tells save-menu.js that something in the save changed.
export const changed = () => document.dispatchEvent(new CustomEvent('hivechange'));

// Digital Bee, bloom, buyGear and tuning (meta.assume) values the user set. Anything else follows the goal.
const numbers = (values) => Object.fromEntries(Object.entries(values || {}).filter(([, v]) => Number.isFinite(v)));
const ids = (list) => (Array.isArray(list) ? list.filter((id) => typeof id === 'string') : []);
const { digital, buyGear, tidy, tuning, always, never, ...amounts } = saves.save.settings.custom;
export const custom = {
  ...(typeof digital === 'boolean' && { digital }),
  ...(typeof buyGear === 'boolean' && { buyGear }),
  ...(typeof tidy === 'boolean' && { tidy }), // Prettify in Advanced
  ...numbers(amounts),
  // Ids of the combos Optimize always or never uses, see ruleSwitch in combo-item.js.
  always: ids(always),
  never: ids(never)
};
meta.assume = numbers(tuning);
