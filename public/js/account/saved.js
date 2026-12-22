// The account saved in this browser, and which parts of it follow the selected goal.
import { badgePreset } from './badges.js';
import { ALTS, AMULETS, PRESETS, SLOTS } from './presets.js';

const STORAGE = 'hive-planner.account.v2';

// The parts of an account a preset sets, by name, so edits to each can be tracked.
const fields = (a) => ({
  tool: a.tool,
  ...Object.fromEntries(SLOTS.map(([k]) => ['gear:' + k, a.gear[k]])),
  ...Object.fromEntries(Object.keys(ALTS).map((k) => ['alt:' + k, a.alts[k]])),
  ...Object.fromEntries(Object.keys(AMULETS).map((k) => ['amulet:' + k, a.amulets.find((x) => x.type === k)]))
});
const different = (a, b) => Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));

function load(preset, beequips) {
  let state = null;
  try {
    state = JSON.parse(localStorage.getItem(STORAGE));
  } catch {}
  if (!state?.gear || !Array.isArray(state.amulets) || !state.badges) state = preset('red');
  if (!Array.isArray(state.beequips)) state.beequips = [];
  state.beequips = state.beequips.filter((g) => beequips.items[g?.item]);
  // Old presets saved these modifiers even when no support alt was present.
  state.alts = Object.fromEntries(Object.keys(ALTS).map((k) => [k, state.alts?.[k] || 0]));

  // Remember exactly which fields diverged from the automatic preset.
  // This also migrates existing local accounts without discarding custom rolls.
  if (!PRESETS[state.base]) {
    const choices = Object.keys(PRESETS).map((key) => ({ key, edits: different(fields(state), fields(preset(key))) }));
    const closest = choices.sort((a, b) => a.edits.length - b.edits.length)[0];
    state.base = closest.key;
    state.edits = closest.edits;
  }
  return state;
}

export function openAccount({ badgeData, beequips }) {
  const preset = (key) => ({
    tool: PRESETS[key].tool,
    gear: { ...PRESETS[key].gear },
    amulets: structuredClone(PRESETS[key].amulets),
    beequips: [],
    alts: { ...PRESETS[key].alts },
    badges: badgePreset(badgeData, 'gm')
  });
  const saved = { state: load(preset, beequips), save, followGoal, applyPreset };
  let previous = fields(saved.state);

  // automatic: the change came from a preset, so it isn't an edit to keep.
  function save(automatic = false) {
    const { state } = saved,
      next = fields(state);
    if (!automatic) state.edits = [...new Set([...state.edits, ...different(previous, next)])];
    previous = next;
    try {
      localStorage.setItem(STORAGE, JSON.stringify(state));
    } catch {}
  }

  // Switch to the goal's preset except where the user made edits. Returns false if there is no preset.
  function followGoal(goal) {
    const color = { rbc: 'blue', 'rbc-red': 'red', attack: 'red' }[goal] || goal;
    if (!PRESETS[color]) return false;
    const { state } = saved,
      base = preset(color),
      edits = new Set(state.edits);
    if (!edits.has('tool')) state.tool = base.tool;
    for (const [k] of SLOTS) if (!edits.has('gear:' + k)) state.gear[k] = base.gear[k];
    for (const k of Object.keys(ALTS)) if (!edits.has('alt:' + k)) state.alts[k] = base.alts[k];
    state.amulets = Object.keys(AMULETS).flatMap((type) =>
      (edits.has('amulet:' + type) ? state : base).amulets.filter((a) => a.type === type)
    );
    state.base = color;
    state.goal = goal;
    return true;
  }

  function applyPreset(key) {
    const { beequips, badges, goal } = saved.state;
    saved.state = { ...preset(key), beequips, badges, base: key, goal, edits: [] };
  }
  return saved;
}
