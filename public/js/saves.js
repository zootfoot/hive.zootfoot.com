// Named saves kept in this browser, and the file format they share with Import and Export.
//
// { version, name, hive, review, account, settings: { form, custom }, plan, parked, locks, picks }
//   hive      the uploaded hive, or null
//   review    slots the scanner was unsure about, and its guesses
//   account   see account/saved.js
//   settings  the sidebar form, and the Digital Bee, bloom and tuning values the user set
//   plan      see planState in plan.js, or null
//   parked    the Advanced plan, while Simple shows its own
//   locks     see locks.js
//   picks     combos turned on and off in Simple, and whether Prettify is on
const VERSION = 1;
const PREFIX = 'hive-planner.save.';
const ACTIVE = 'hive-planner.active';
const MAX_NAME = 40;

export const blankSave = (name) => ({
  version: VERSION,
  name,
  hive: null,
  review: null,
  account: null,
  settings: { form: {}, custom: {} },
  plan: null,
  parked: null,
  locks: [],
  picks: { want: [], skip: [] }
});

const parse = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};
const attempt = (action) => {
  try {
    action();
    return true;
  } catch {
    return false;
  }
};

// Each save has its own localStorage entry, so tabs with different saves open don't overwrite each other.
// `tab` is sessionStorage: it remembers which save this tab has open. Both can be null when storage is blocked.
export function openSaves(local, tab) {
  const read = (id) => parse(local?.getItem(PREFIX + id));
  const list = () =>
    Object.keys(local || {})
      .filter((key) => key.startsWith(PREFIX))
      .map((key) => ({ id: key.slice(PREFIX.length), name: read(key.slice(PREFIX.length))?.name }))
      .filter((save) => save.name)
      .sort((a, b) => a.id - b.id);

  // Returns the new save's id, or null if it doesn't fit.
  function add(save) {
    let id = Date.now();
    while (local?.getItem(PREFIX + id)) id++;
    return attempt(() => local.setItem(PREFIX + id, JSON.stringify(save))) ? String(id) : null;
  }
  function activate(id) {
    attempt(() => tab.setItem(ACTIVE, id));
    attempt(() => local.setItem(ACTIVE, id));
  }

  let id = [tab?.getItem(ACTIVE), local?.getItem(ACTIVE), list()[0]?.id].find((x) => x && read(x));
  if (!id) {
    // First visit, or the first one since saves replaced these two entries. They stay as a backup.
    const first = blankSave('Main hive');
    first.account = parse(local?.getItem('hive-planner.account.v2'));
    first.settings.custom = parse(local?.getItem('hive-planner.settings.v1')) || {};
    id = add(first);
    if (!id) return { id, key: null, save: first, list, add, activate, write: () => false, remove: () => {} };
  }
  activate(id);

  let written = local.getItem(PREFIX + id);
  return {
    id,
    key: PREFIX + id,
    save: parse(written),
    list,
    add,
    activate,
    // Returns false if the browser refused to store it.
    write(save) {
      const text = JSON.stringify(save);
      if (text === written) return true;
      const ok = attempt(() => local.setItem(PREFIX + id, text));
      if (ok) written = text;
      return ok;
    },
    // Deletes the open save and activates another, or a blank one if it was the last.
    remove() {
      local.removeItem(PREFIX + id);
      activate(list()[0]?.id || add(blankSave('Main hive')));
    }
  };
}

// Reading either of these throws when the browser blocks storage.
const storage = (kind) => {
  try {
    return window[kind];
  } catch {
    return null;
  }
};
export const browserSaves = () => openSaves(storage('localStorage'), storage('sessionStorage'));

// "Hive 2", or the first number after it that isn't taken.
export function newName(names) {
  let n = names.length + 1;
  while (names.includes('Hive ' + n)) n++;
  return 'Hive ' + n;
}

const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
// In the user's own hive a slot can be empty, with null for its bee.
const isLayout = (layout, bees, empty = false) =>
  Array.isArray(layout) &&
  layout.length > 0 &&
  layout.length <= 50 &&
  layout.every(
    (b) =>
      ((empty && b?.bee === null) || Object.hasOwn(bees, b?.bee)) &&
      (b.mutation == null || typeof b.mutation === 'string')
  );

export const isSave = (raw) => Number.isInteger(raw?.version) && isObject(raw.settings);

// Checks a save from a file or from storage. Throws if its hive can't be used; a broken plan is only dropped.
export function readSave(raw, bees) {
  if (raw.version > VERSION) throw Error('That file is from a newer version of the planner. Reload the page first.');
  if (raw.hive && !isLayout(raw.hive, bees, true))
    throw Error('The hive in that save has bees the planner does not know.');
  const { hive, review, plan, parked, locks, picks } = raw;
  const readPlan = (p) => {
    const { build, working } = p || {};
    const { loose } = build || {}; // see prettify in plan.js
    const ok =
      isLayout(build?.layout, bees) &&
      (!working || isLayout(working, bees)) &&
      (!loose || (isLayout(loose.layout, bees) && Array.isArray(loose.active)));
    return ok ? p : null;
  };
  const size = (hive || plan?.working || parked?.working)?.length;
  const ids = (list) => (Array.isArray(list) ? list.filter((id) => typeof id === 'string') : []);
  return {
    version: VERSION,
    name: String(raw.name || 'Imported hive').slice(0, MAX_NAME),
    hive: hive || null,
    review:
      hive && Array.isArray(review?.check) && Array.isArray(review.guesses)
        ? {
            check: review.check.filter((i) => Number.isInteger(i) && hive[i]),
            guesses: review.guesses.map((g) => (Array.isArray(g) ? g.filter((x) => x?.bee) : []))
          }
        : null,
    account: isObject(raw.account) ? raw.account : null,
    settings: { form: { ...raw.settings?.form }, custom: { ...raw.settings?.custom } },
    plan: readPlan(plan),
    parked: readPlan(parked),
    locks: Array.isArray(locks)
      ? locks.filter((l) => Number.isInteger(l?.index) && l.index >= 0 && l.index < size && Object.hasOwn(bees, l.bee))
      : [],
    picks: { want: ids(picks?.want), skip: ids(picks?.skip), ...(picks?.tidy === true && { tidy: true }) }
  };
}

// A file with only bees: a layout array, {layout: [...]}, or bee counts like {"Spicy": 12}.
export function readLayout(raw, bees) {
  let layout = Array.isArray(raw) ? raw : raw?.layout;
  if (!Array.isArray(layout)) {
    layout = [];
    for (const [bee, n] of Object.entries(raw?.counts || raw || {})) {
      const count = Object.hasOwn(bees, bee) ? Math.floor(Number(n) || 0) : 0;
      if (count < 0 || layout.length + count > 50) throw Error('A hive has at most 50 bees.');
      for (let k = 0; k < count; k++) layout.push({ bee });
    }
  }
  if (!isLayout(layout, bees))
    throw Error('That file is not a hive. Use an exported hive, a layout list or bee counts.');
  return layout;
}
