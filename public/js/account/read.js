// What the rest of the site needs to know about the account.
import { HiveStats } from '../stats.js';
import { SLOTS } from './presets.js';

// forecast.js reads equipment by name from the badge data; describe the chosen items there.
function equipment({ state, byName, badgeData }) {
  const eq = badgeData.equipment;
  const cap = (item, kind, stat = 'Capacity') =>
    (item?.stats || [])
      .map(HiveStats.parseLine)
      .filter((l) => l && l.stat === stat && l.kind === kind)
      .reduce((s, l) => (kind === 'mul' ? s * l.value : s + l.value), kind === 'mul' ? 1 : 0);
  const g = (slot) => byName[state.gear[slot]];
  const bag = g('bag'),
    belt = g('belt'),
    hat = g('hat');
  const guards = [g('guardLeft'), g('guardRight')].filter(Boolean);
  const out = {
    bag: bag?.name || 'None',
    belt: belt?.name || 'None',
    mask: hat?.name || 'None',
    guards: guards.map((x) => x.name).join(' + ') || 'None'
  };
  eq.bag[out.bag] = { flatCap: bag?.capacity || 0 };
  eq.belt[out.belt] = { flatCap: cap(belt, 'flat'), pctCap: cap(belt, 'pct') };
  eq.mask[out.mask] = {
    flatCap: cap(hat, 'flat'),
    capMult: cap(hat, 'mul'),
    redFieldCapMult: cap(hat, 'mul', 'Red Field Capacity'),
    whiteFieldCapMult: cap(hat, 'mul', 'White Field Capacity')
  };
  eq.guards[out.guards] = { flatCap: guards.reduce((s, x) => s + cap(x, 'flat'), 0) };
  return out;
}

export function readAccount(ctx) {
  const { state, byName } = ctx;
  return {
    tool: byName[state.tool] || null,
    accessories: SLOTS.map(([slot]) => byName[state.gear[slot]]).filter(Boolean),
    bagCapacity: byName[state.gear.bag]?.capacity || 0,
    amulets: state.amulets.map((a) => ({ ...a, passives: [...a.passives], stats: { ...a.stats } })),
    beequips: state.beequips.map((g) => ({ ...g })),
    alts: { ...state.alts },
    badges: { ...state.badges },
    equipment: equipment(ctx)
  };
}
