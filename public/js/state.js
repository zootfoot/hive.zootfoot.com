// Everything the page scripts share: loaded data, the two hives and the saved settings.
import { setBadgeData } from './forecast.js';
import { Hive } from './hive.js';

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

const SETTINGS_KEY = 'hive-planner.settings.v1';
export const custom = (() => {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {};
  } catch {
    return {};
  }
})();
meta.assume = custom.tuning || {};
export function rememberSettings() {
  custom.tuning = meta.assume;
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(custom));
  } catch {}
}
