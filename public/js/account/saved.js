// The account in the open save, and which parts of it follow the selected goal.
import { badgePreset } from './badges.js';
import { HiveStats } from '../stats.js';
import { ALTS, AMULETS, PRESETS, SLOTS } from './presets.js';

const { withOwnAbilities } = HiveStats;

// The parts of an account a preset sets, by name, so edits to each can be tracked.
const fields = (a) => ({
  tool: a.tool,
  ...Object.fromEntries(SLOTS.map(([k]) => ['gear:' + k, a.gear[k]])),
  ...Object.fromEntries(Object.keys(ALTS).map((k) => ['alt:' + k, a.alts[k]])),
  ...Object.fromEntries(Object.keys(AMULETS).map((k) => ['amulet:' + k, a.amulets.find((x) => x.type === k)]))
});
const different = (a, b) => Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));

const texts = (list) => (Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []);
// It may come from an imported file, so nothing in it is trusted to have the right shape.
function load(state, preset, beequips) {
  if (!state?.gear || !Array.isArray(state.amulets) || !state.badges) state = preset('red');
  state.amulets = state.amulets
    .filter((a) => AMULETS[a?.type]?.includes(a.tier))
    .map((a) => ({
      ...a,
      passives: texts(a.passives),
      stats: Object.fromEntries(Object.entries(a.stats || {}).filter(([, v]) => Number.isFinite(v)))
    }));
  state.beequips = (Array.isArray(state.beequips) ? state.beequips : [])
    .filter((g) => beequips.items[g?.item])
    .map((g) => ({ ...g, roll: String(g.roll || ''), grants: texts(g.grants) }))
    .map((g) => withOwnAbilities(g, beequips.items));
  state.edits = texts(state.edits);
  // Old presets saved these modifiers even when no support alt was present.
  state.alts = Object.fromEntries(Object.keys(ALTS).map((k) => [k, Number(state.alts?.[k]) || 0]));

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

export const MAX_BEEQUIPS = 15;
// The beequips after a scan saw these ones. A picture doesn't show stats, so new ones get a typical roll for the goal and
// stay marked as scanned until the user edits them. Marked ones that a later scan doesn't see are gone again.
export function withScanned(beequips, found, { items, rolls }, goal) {
  const seen = new Set();
  const added = [];
  for (const item of found) {
    const known = beequips.find((g) => g.item === item && !seen.has(g));
    if (known) seen.add(known);
    else added.push(item);
  }
  const out = beequips.filter((g) => !g.scanned || seen.has(g));
  for (const item of added) {
    if (!items[item] || out.length >= MAX_BEEQUIPS) continue;
    if (out.filter((g) => g.item === item).length >= items[item].limit) continue;
    const usual = rolls.filter((r) => r.item === item && r.scores[goal] > 0);
    const { roll = '', grants = [] } =
      usual.sort((a, b) => a.scores[goal] - b.scores[goal])[Math.floor(usual.length / 2)] || {};
    out.push(withOwnAbilities({ item, roll, grants: [...grants], high: 0, scanned: true }, items));
  }
  return out;
}

export function openAccount(account, { badgeData, beequips }) {
  const preset = (key) => ({
    tool: PRESETS[key].tool,
    gear: { ...PRESETS[key].gear },
    amulets: structuredClone(PRESETS[key].amulets),
    beequips: [],
    alts: { ...PRESETS[key].alts },
    badges: badgePreset(badgeData, 'gm')
  });
  const saved = { state: load(account, preset, beequips), track, followGoal, applyPreset };
  let previous = fields(saved.state);

  // automatic: the change came from a preset, so it isn't an edit to keep.
  function track(automatic = false) {
    const { state } = saved,
      next = fields(state);
    if (!automatic) state.edits = [...new Set([...state.edits, ...different(previous, next)])];
    previous = next;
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
