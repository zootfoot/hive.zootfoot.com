// What a hive does at steady state: every bonus from gifted bees, combos, beequips, amulets,
// accessories, badges and the tool goes into one ledger. Each stat combines the way the game shows it:
// flat amounts add, percentages add, multipliers multiply, so factor = (1 + sum% / 100) x product.
// Abilities, tokens, boosts and field effects are not counted.

const COLORS = ['White', 'Red', 'Blue'];
const SOURCES = ['Gifted', 'Combos', 'Beequips', 'Amulets', 'Accessories', 'Badges', 'Tool'];
const CATEGORIES = [
  ['Capacity', /capacity/i],
  ['Conversion', /convert|conversion|honey|goo/i],
  ['Pollen', /pollen|gather/i],
  ['Combat', /attack|crit|defense/i],
  ['Abilities', /ability|token|duration|stack|mark|flame|bubble|bomb|haste|focus|rage|melody/i],
  ['Player', /movespeed|jump|movement|luck|bond|ticket/i]
];
// Beequip roll abbreviations as the combo data writes them. Unknown ones are listed as they are.
const ABBR = {
  scp: 'Super-Crit Power',
  scc: 'Super-Crit Chance',
  atl: 'Ability Token Lifespan',
  bap: 'Bee Ability Pollen',
  bar: 'Bee Ability Rate',
  ar: 'Ability Rate',
  bgp: 'Bee Gather Pollen',
  ctp: 'Critical Power',
  hah: 'Honey At Hive',
  crah: 'Convert Rate At Hive',
  md: 'Mark Duration',
  rp: 'Red Pollen',
  wp: 'White Pollen',
  bp: 'Bubble Pollen',
  gbp: 'Gold Bubble Pollen',
  gbc: 'Gathering Bubble Chance',
  ptp: 'Pine Tree Pollen',
  ptc: 'Pine Tree Capacity',
  hpg: 'Honey Per Goo',
  hft: 'Honey From Tokens',
  bms: 'Bee Movespeed',
  rfc: 'Red Field Capacity',
  bfc: 'Blue Field Capacity',
  wfc: 'White Field Capacity',
  cap: 'Capacity'
};
const FLAT =
  /^(capacity|convert amount|.*gather amount|.*bee attack|player movespeed|jump power|movement collection)$/i;
// Amulet roll keys used by the account panel.
const AMULET = {
  pollen: ['Pollen', 'pct'],
  redPollen: ['Red Pollen', 'pct'],
  bluePollen: ['Blue Pollen', 'pct'],
  whitePollen: ['White Pollen', 'pct'],
  beeAbilityRate: ['Bee Ability Rate', 'pct'],
  capacity: ['Capacity', 'pct'],
  flatCapacity: ['Capacity', 'flat'],
  convertRate: ['Convert Rate', 'pct'],
  convertRateMult: ['Convert Rate', 'mulpct'],
  criticalChance: ['Critical Chance', 'pct'],
  criticalPower: ['Critical Power', 'pct'],
  superCritPower: ['Super-Crit Power', 'pct'],
  instantConversion: ['Instant Conversion', 'pct'],
  instantRedConversion: ['Instant Red Conversion', 'pct'],
  instantBlueConversion: ['Instant Blue Conversion', 'pct'],
  instantWhiteConversion: ['Instant White Conversion', 'pct'],
  honeyPerPollen: ['Honey Per Pollen', 'pct'],
  beeGatherPollen: ['Bee Gather Pollen', 'pct'],
  flamePollen: ['Flame Pollen', 'pct'],
  bubblePollen: ['Bubble Pollen', 'pct'],
  markPollen: ['Mark Pollen', 'pct'],
  goo: ['Goo', 'pct'],
  gooConversion: ['Goo Conversion', 'pct'],
  honeyFromTokens: ['Honey From Tokens', 'pct'],
  beeAttack: ['Bee Attack', 'flat'],
  beeAttackPct: ['Bee Attack', 'pct'],
  redBeeAttack: ['Red Bee Attack', 'flat'],
  blueBeeAttack: ['Blue Bee Attack', 'flat'],
  abilityLifespan: ['Ability Token Lifespan', 'pct'],
  fieldPollen: ['Field Pollen', 'pct'],
  playerMovespeed: ['Player Movespeed', 'flat']
};
const STAR_TIER_CAP = { Bronze: 1.25, Silver: 1.5, Gold: 1.75, Diamond: 2, Supreme: 2.5 };

function statName(raw) {
  let s = String(raw)
    .trim()
    .replace(/\.$/, '')
    .replace(/\bConv\b/i, 'Conversion')
    .replace(/\bSuper Crit\b/i, 'Super-Crit')
    .replace(/^Pollen From Bee Gathering$/i, 'Bee Gather Pollen');
  s = s
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\bAt\b/g, 'At')
    .replace(/\bFrom\b/g, 'From')
    .replace(/\bPer\b/g, 'Per');
  return s;
}

// "+25% Pollen", "x1.5 Capacity", "+250,000 Capacity", "-30% Blue Pollen"
function parseLine(text) {
  const t = String(text)
    .trim()
    .replace(/^[•*]\s*|^-\s+/, '')
    .replace(/\.$/, '');
  let m = t.match(/^x\s*([\d.]+)\s+(.+)$/i);
  if (m) return { stat: statName(m[2]), kind: 'mul', value: +m[1] };
  m = t.match(/^([+-])\s*([\d,]*\.?\d+)(%?)\s+([A-Za-z].*)$/);
  if (m)
    return {
      stat: statName(m[4]),
      kind: m[3] ? 'pct' : 'flat',
      value: (m[1] === '-' ? -1 : 1) * parseFloat(m[2].replace(/,/g, ''))
    };
  return null;
}

// "{HB} 2 Scp + 23 Red Gather Amount + Token Link" -> hive-wide lines, lines for the bee wearing it, and granted abilities.
function parseRoll(roll) {
  const out = { hive: [], own: [], grants: [] };
  const text = String(roll || '')
    .replace(/\{HB\}/g, '@')
    .replace(/\{[^}]*\}/g, '');
  for (const raw of text.split('+')) {
    const hive = raw.includes('@');
    const part = raw.replace(/@|[≤≥<]|\(Full Waxed\)/g, '').trim();
    if (!part) continue;
    const m = part.match(/^([\d.]+)(?:-([\d.]+))?\s+(.+)$/);
    if (!m) {
      out.grants.push(part);
      continue;
    }
    const value = m[2] ? (+m[1] + +m[2]) / 2 : +m[1];
    const stat = statName(ABBR[m[3].toLowerCase()] || m[3]);
    // "1.06 Pepper Patch Pollen" is a multiplier; the rest are flat amounts or percentages.
    const kind = FLAT.test(stat) ? 'flat' : /patch|field pollen/i.test(stat) && value < 2 ? 'mul' : 'pct';
    (hive ? out.hive : out.own).push({ stat, kind, value });
  }
  return out;
}

// Stats the beequip editor offers, as catalog tokens so the forecast reads saved rolls the same way.
const ROLL_STATS = [
  ...[
    'Scp',
    'Scc',
    'Ctp',
    'Bap',
    'Bar',
    'Bgp',
    'Atl',
    'Crah',
    'HaH',
    'Hft',
    'Hpg',
    'Convert Rate',
    'Cap',
    'Rfc',
    'Bfc',
    'Wfc',
    'Ptc',
    'Pollen',
    'Rp',
    'Blue Pollen',
    'Wp',
    'Ptp',
    'Pepper Patch Pollen',
    'Bp',
    'Blue Bomb Pollen',
    'Flame Pollen',
    'Goo',
    'Goo Conversion',
    'Md',
    'Bee Attack',
    'Red Bee Attack',
    'Blue Bee Attack',
    'Bms'
  ].map((token) => ({ token, hive: true })),
  ...[
    'Gbc',
    'Gbp',
    'Ar',
    'Md',
    'Atl',
    'Wfc',
    'Convert Amount',
    'Red Gather Amount',
    'White Gather Amount',
    'Blue Gather Amount',
    'Attack'
  ].map((token) => ({ token, hive: false }))
].map((s) => {
  const label = statName(ABBR[s.token.toLowerCase()] || s.token);
  return {
    ...s,
    id: (s.hive ? '{HB} ' : '') + s.token,
    label,
    unit: s.token === 'Pepper Patch Pollen' ? '×' : /Attack$|Amount$/.test(label) ? '' : '%'
  };
});
const ROLL_ABILITIES = [
  'Token Link',
  'Melody',
  'Haste',
  'Focus',
  'Honey Mark',
  'Baby Love',
  'Red Boost',
  'Blue Boost',
  'Buzz Bomb',
  'Blue Bomb',
  'Blue Bomb+'
];

// Split a roll into editable values. Anything unrecognized stays in `extra`, so joinRoll never loses text.
function splitRoll(roll, grants = []) {
  const values = {},
    abilities = new Set(grants),
    extra = [];
  for (const part of String(roll || '')
    .split(' + ')
    .filter((p) => p.trim())) {
    const { hive, own, grants: named } = parseRoll(part);
    const line = hive[0] || own[0];
    const stat = line && ROLL_STATS.find((s) => s.hive === Boolean(hive[0]) && s.label === line.stat);
    const text = part
      .replace(/\{[^}]*\}/g, '')
      .trim()
      .toLowerCase();
    const ability = named.length && ROLL_ABILITIES.find((a) => a.toLowerCase() === text);
    if (stat) values[stat.id] = +((values[stat.id] || 0) + line.value).toFixed(3);
    else if (ability) abilities.add(ability);
    else extra.push(part.trim());
  }
  return { values, abilities, extra: extra.join(' + ') };
}
// Some beequips always give an ability, like Haste on a Toy Drum, whether or not the user listed it.
function withOwnAbilities(g, items) {
  return { ...g, grants: [...new Set([...(items[g.item]?.grants || []), ...(g.grants || [])])] };
}
function joinRoll({ values, abilities, extra }) {
  const parts = [...abilities].map((a) => '{+Ability from wax} ' + a);
  for (const s of ROLL_STATS) if (values[s.id]) parts.push(s.id.replace(s.token, values[s.id] + ' ' + s.token));
  if (extra.trim()) parts.push(extra.trim());
  return parts.join(' + ');
}

// ctx: {layout, active, gear, amulets, accessories: [item], badges: {id: tier}, badgeData, bees, tool}
function ledger(ctx) {
  const lines = [],
    notes = [];
  const add = (text, source, from) => {
    for (const part of String(text || '').split(/\n|,\s+(?=[+x-])/)) {
      const l = parseLine(part);
      if (l) lines.push({ ...l, source, from });
      else if (part.trim()) notes.push({ text: part.trim().replace(/^\+\s*/, ''), source, from });
    }
  };
  const giftedTypes = [...new Set(ctx.layout.filter((b) => b.gifted !== false).map((b) => b.bee))];
  for (const bee of giftedTypes) add(ctx.bees[bee]?.gifted, 'Gifted', 'Gifted ' + bee);
  for (const c of ctx.active || []) add(c.effect, 'Combos', c.name);
  ctx.layout.forEach((b) => {
    const g = ctx.gear?.[b.gear];
    if (!g) return;
    const r = parseRoll(g.roll);
    for (const l of r.hive) lines.push({ ...l, source: 'Beequips', from: g.item + ' on ' + b.bee });
    for (const t of r.grants) notes.push({ text: t, source: 'Beequips', from: g.item + ' on ' + b.bee });
  });
  for (const a of ctx.amulets || []) {
    const from = (a.tier && a.tier !== 'Standard' ? a.tier + ' ' : '') + a.type + ' Amulet';
    if (a.type === 'Star' && STAR_TIER_CAP[a.tier])
      lines.push({ stat: 'Capacity', kind: 'mul', value: STAR_TIER_CAP[a.tier], source: 'Amulets', from });
    for (const [key, v] of Object.entries(a.stats || {})) {
      const [stat, kind] = AMULET[key] || [statName(key), 'pct'];
      if (v)
        lines.push(
          kind === 'mulpct'
            ? { stat, kind: 'mul', value: 1 + v / 100, source: 'Amulets', from }
            : { stat, kind, value: +v, source: 'Amulets', from }
        );
    }
    for (const p of a.passives || []) notes.push({ text: 'Passive: ' + p, source: 'Amulets', from });
  }
  for (const item of ctx.accessories || []) for (const s of item.stats || []) add(s, 'Accessories', item.name);
  for (const b of ctx.badgeData?.badges || []) {
    const tier = ctx.badgeData.tiers.indexOf(ctx.badges?.[b.id] ?? 'None');
    if (tier <= 0) continue;
    const v = b.values[tier],
      stat = statName(b.label);
    lines.push({
      stat,
      kind: b.mode === 'mult' ? 'mul' : b.mode === 'flat' ? 'flat' : 'pct',
      value: v,
      source: 'Badges',
      from: ctx.badges[b.id] + ' ' + b.name + ' Badge'
    });
  }
  return { lines, notes };
}

function stat(lines, name) {
  const own = lines.filter((l) => l.stat === name);
  const pct = own.filter((l) => l.kind === 'pct').reduce((s, l) => s + l.value, 0);
  const mul = own.filter((l) => l.kind === 'mul').reduce((s, l) => s * l.value, 1);
  const flat = own.filter((l) => l.kind === 'flat').reduce((s, l) => s + l.value, 0);
  return { name, pct, mul, flat, factor: (1 + pct / 100) * mul, lines: own };
}

function hiveStats(ctx) {
  const { lines, notes } = ledger(ctx);
  const f = (name) => stat(lines, name);
  const level = ctx.level || 20;
  const pollen = Object.fromEntries(COLORS.map((c) => [c, 0]));
  let convert = 0,
    attack = 0,
    attackers = 0;
  ctx.layout.forEach((b) => {
    const bee = ctx.bees[b.bee];
    if (!bee?.gather) return;
    const gifted = b.gifted !== false ? 1.5 : 1;
    const own = parseRoll(ctx.gear?.[b.gear]?.roll).own;
    const ownFlat = (name) => own.filter((l) => l.stat === name).reduce((s, l) => s + l.value, 0);
    for (const c of COLORS) {
      // Red and blue bees get +50% pollen from flowers of their own color (wiki: Flowers).
      const match = bee.color === c && c !== 'White' ? 1.5 : 1;
      const gather =
        (bee.pollen * (1 + 0.1 * (level - 1)) * gifted + ownFlat('Gather Amount') + ownFlat(c + ' Gather Amount')) *
        match;
      pollen[c] +=
        (gather / bee.gather) *
        f('Pollen').factor *
        f(c + ' Pollen').factor *
        f('Bee Gather Pollen').factor *
        (b.gifted !== false ? f('Gifted Bee Pollen').factor : 1) *
        f(bee.rarity + ' Bee Pollen').factor;
    }
    convert +=
      ((bee.honey * (1 + 0.1 * (level - 1)) + f('Convert Amount').flat + ownFlat('Convert Amount')) / bee.convert) *
      gifted *
      f('Convert Rate').factor;
    if (bee.attack > 0) {
      const colorAttack = f((bee.color === 'Colorless' ? 'Colorless' : bee.color) + ' Bee Attack').flat;
      attack +=
        (bee.attack + f('Bee Attack').flat + colorAttack + ownFlat('Bee Attack')) *
        gifted *
        (1 + f('Bee Attack').pct / 100) *
        f('Bee Attack').mul;
      attackers++;
    }
  });
  const tool = ctx.tool;
  const toolPollen = {};
  for (const c of COLORS) {
    toolPollen[c] = tool
      ? ((tool.collect * tool.patches) / tool.time) *
        (tool.colors?.[c.toLowerCase()] || 1) *
        f('Pollen').factor *
        f(c + ' Pollen').factor *
        f('Tool Pollen').factor
      : 0;
    pollen[c] += toolPollen[c];
  }
  const cap = f('Capacity');
  const bag = ctx.bagCapacity || 0;
  const capacity = (bag + cap.flat) * (1 + cap.pct / 100) * cap.mul;
  const field = Object.fromEntries(COLORS.map((c) => [c, capacity * f(c + ' Field Capacity').factor]));
  const stats = [...new Set(lines.map((l) => l.stat))]
    .map(f)
    .map((s) => ({ ...s, category: (CATEGORIES.find(([, re]) => re.test(s.name)) || ['Other'])[0] }));
  return {
    capacity,
    bag,
    capacityFlat: cap.flat,
    capacityFactor: (1 + cap.pct / 100) * cap.mul,
    field,
    pollen,
    toolPollen,
    convert,
    convertAtHive: convert * f('Convert Rate At Hive').factor,
    attack,
    attackPerBee: attackers ? attack / attackers : 0,
    stats,
    notes,
    categories: [...CATEGORIES.map((c) => c[0]), 'Other']
  };
}

export const HiveStats = {
  hiveStats,
  ledger,
  parseLine,
  parseRoll,
  splitRoll,
  joinRoll,
  withOwnAbilities,
  ROLL_STATS,
  ROLL_ABILITIES,
  SOURCES
};
