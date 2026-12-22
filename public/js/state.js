// Everything the page scripts share: loaded data, the open save, the two hives and the settings.
import { setBadgeData } from './forecast.js';
import { Hive } from './hive.js';
import { openSaves } from './saves.js';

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
  edited: false, // edited before the page was last loaded, so the undo history is gone
  done: new Set(), // ticked steps
  mode: null,
  picked: null,
  editing: null,
  outlines: true,
  gear: true,
  assume: {},
  ticket: 0
};

// Which hive the stats panel shows, and the bee level used for an uploaded hive.
export const statsView = { source: null, level: 20 };

export const LABELS = {
  red: 'Red honey',
  blue: 'Blue honey',
  white: 'White honey',
  attack: 'Attack',
  rbc: 'RBC (blue)',
  'rbc-red': 'RBC (red)',
  boost: 'Boosting',
  macro: 'Pattern macro',
  ai: 'AI gather'
};
export const PICKUP = { boost: 0.95, macro: 0.42, ai: 0.77 };
export const DRIVES = ['red', 'blue', 'white', 'glitched'];
export const countOf = (layout) => layout.reduce((c, b) => ((c[b.bee] = (c[b.bee] || 0) + 1), c), {});

// Reading either of these throws when the browser blocks storage.
const storage = (kind) => {
  try {
    return window[kind];
  } catch {
    return null;
  }
};
export const saves = openSaves(storage('localStorage'), storage('sessionStorage'));
// Tells save-menu.js that something in the save changed.
export const changed = () => document.dispatchEvent(new CustomEvent('hivechange'));

// Digital Bee, bloom and tuning (meta.assume) values the user set. Anything else follows the goal.
const numbers = (values) => Object.fromEntries(Object.entries(values || {}).filter(([, v]) => Number.isFinite(v)));
const { digital, tuning, ...amounts } = saves.save.settings.custom;
export const custom = { ...(typeof digital === 'boolean' && { digital }), ...numbers(amounts) };
meta.assume = numbers(tuning);
