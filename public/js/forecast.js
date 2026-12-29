// BSS-grounded exact Capacity calculator and 60-minute honey simulation.
// Exact Capacity follows Bee Swarm Simulator wiki formulas (static base * additive % * multiplicative factors).
// Honey forecast models additive vs multiplicative BSS stat buckets, all 25 badges, equipment,
// endgame collectors, boost vs macro/AI, beequips, all 7 amulets, alt roles, Digital Bee drives,
// Super-Crits, Star Passives, and test-realm combos.

const clamp = (x, max = 1) => Math.max(0, Math.min(max, x));
const num = (x, fallback = 0) => (Number.isFinite(x) ? x : fallback);

// Embedded wiki-verified fallback badge & equipment tables (setBadgeData replaces them).
const DEFAULT_TIERS = ['None', 'Cadet', 'Hotshot', 'Ace', 'Master', 'Grandmaster'];
const DEFAULT_BADGES = [
  { id: 'honey', name: 'Honey', stat: 'convertRateMultBadge', mode: 'mult', values: [1, 1.3, 1.6, 1.9, 2.2, 2.5] },
  { id: 'quest', name: 'Quest', stat: 'capacityMultBadge', mode: 'mult', values: [1, 1.25, 1.5, 1.75, 2.0, 2.25] },
  { id: 'battle', name: 'Battle', stat: 'criticalPower', mode: 'pct', values: [0, 10, 20, 40, 70, 100] },
  {
    id: 'ability',
    name: 'Ability',
    stat: 'flatCapacity',
    mode: 'flat',
    values: [0, 25000, 50000, 100000, 150000, 250000]
  },
  { id: 'goo', name: 'Goo', stat: 'honeyPerPollen', mode: 'pct', values: [0, 2, 4, 6, 8, 10] },
  { id: 'playtime', name: 'Playtime', stat: 'beeMovespeed', mode: 'pct', values: [0, 1, 2, 3, 4, 5] },
  { id: 'stickerStack', name: 'Sticker Stack', stat: 'beeGatherPollen', mode: 'pct', values: [0, 5, 10, 15, 20, 25] },
  { id: 'sunflower', name: 'Sunflower', stat: 'capacity', mode: 'pct', values: [0, 10, 20, 30, 40, 50] },
  { id: 'dandelion', name: 'Dandelion', stat: 'honeyAtHive', mode: 'pct', values: [0, 3, 6, 9, 12, 15] },
  { id: 'mushroom', name: 'Mushroom', stat: 'instantRedConversion', mode: 'pct', values: [0, 3, 6, 9, 12, 15] },
  { id: 'blueFlower', name: 'Blue Flower', stat: 'instantBlueConversion', mode: 'pct', values: [0, 3, 6, 9, 12, 15] },
  { id: 'clover', name: 'Clover', stat: 'lootLuck', mode: 'pct', values: [0, 10, 20, 30, 40, 50] },
  { id: 'spider', name: 'Spider', stat: 'whitePollen', mode: 'pct', values: [0, 10, 15, 20, 25, 30] },
  { id: 'strawberry', name: 'Strawberry', stat: 'redPollen', mode: 'pct', values: [0, 5, 10, 15, 20, 25] },
  { id: 'bamboo', name: 'Bamboo', stat: 'bluePollen', mode: 'pct', values: [0, 5, 10, 15, 20, 25] },
  { id: 'pineapple', name: 'Pineapple', stat: 'instantWhiteConversion', mode: 'pct', values: [0, 3, 6, 9, 12, 15] },
  {
    id: 'pumpkin',
    name: 'Pumpkin',
    stat: 'convertRateAtHiveMultBadge',
    mode: 'mult',
    values: [1, 1.2, 1.4, 1.6, 1.8, 2.0]
  },
  { id: 'cactus', name: 'Cactus', stat: 'instantConversion', mode: 'pct', values: [0, 1, 2, 3, 4, 5] },
  { id: 'rose', name: 'Rose', stat: 'redFieldCapacity', mode: 'pct', values: [0, 5, 10, 15, 20, 25] },
  { id: 'pineTree', name: 'Pine Tree', stat: 'blueFieldCapacity', mode: 'pct', values: [0, 5, 10, 15, 20, 25] },
  { id: 'stump', name: 'Stump', stat: 'toolPollen', mode: 'pct', values: [0, 5, 10, 15, 20, 25] },
  {
    id: 'coconut',
    name: 'Coconut',
    stat: 'whitePollenMultBadge',
    mode: 'mult',
    values: [1, 1.04, 1.08, 1.12, 1.16, 1.2]
  },
  { id: 'pepper', name: 'Pepper', stat: 'flamePollen', mode: 'pct', values: [0, 5, 10, 15, 20, 25] },
  { id: 'hiveHub', name: 'Hive Hub', stat: 'instantGiftedConversion', mode: 'pct', values: [0, 2, 4, 6, 8, 10] },
  { id: 'mountainTop', name: 'Mountain Top', stat: 'giftedBeePollen', mode: 'pct', values: [0, 1, 2, 3, 4, 5] }
];
const DEFAULT_EQUIP = {
  bag: {
    'Coconut Canister': { flatCap: 1000000 },
    'Porcelain Port-O-Hive': { flatCap: 600000 },
    'Red / Blue Port-O-Hive': { flatCap: 400000 },
    'Port-O-Hive': { flatCap: 250000 }
  },
  belt: {
    'Coconut Belt': { flatCap: 350000, pctCap: 75 },
    'Petal Belt': { flatCap: 250000, pctCap: 50 },
    'Honeycomb Belt': { flatCap: 150000, pctCap: 25 },
    'Mondo Belt Bag': { flatCap: 100000, pctCap: 0 }
  },
  guards: {
    'Crimson + Cobalt Guards': { flatCap: 500000 },
    'Riley + Bucko Guards': { flatCap: 300000 },
    'Elite Red + Blue Guards': { flatCap: 150000 },
    None: { flatCap: 0 }
  },
  mask: {
    'Auto (by hive color)': { auto: true },
    'Demon Mask': { capMult: 1.5, redFieldCapMult: 1.5 },
    'Diamond Mask': { capMult: 3.0 },
    'Gummy Mask': { capMult: 1.5, whiteFieldCapMult: 1.5 },
    'Honey / Fire Mask': { capMult: 1.25 },
    'Bubble Mask': { capMult: 1.5 },
    'Mondo B.B.M. Mask': { flatCap: 250000, capMult: 1.0 }
  }
};
const STAR_TIER_CAP = { None: 1, Bronze: 1.25, Silver: 1.5, Gold: 1.75, Diamond: 2.0, Supreme: 2.5 };

// Turns the pollen of the bees into the level players report. Outside a boost it is one number for each color, because
// a macro and AI gather share the field and the bees: blue is fitted to nine macro reports and red to one 28 minute
// recording at 1.72T an hour, with the account it was made on. White has no reports, so it takes the middle of the two.
// The boost levels are guesses.
const SCALE = {
  red: { boost: 60, rest: 8.3 },
  blue: { boost: 230, rest: 72 },
  white: { boost: 92, rest: 24 }
};

// How much these collect in a red boost, next to what their descriptions add up to. Fitted to the share of the pollen each
// had in a boost the red guide measured. The hard hitters get less, because a flower holds 90 pollen at most.
const RED_BOOST = { shots: 0.27, triangles: 0.13, surges: 0.39, flames: 0.65, smiles: 40 };
const AS_DESCRIBED = { shots: 1, triangles: 1, surges: 1, flames: 1, smiles: 1 };

// Bees with the ability, use cooldown, attempt cooldown and success chance of an attempt, then how long the buff lasts
// and its stack limit. From the game's own table, copied on the wiki at Module:Ability Tokens/data. Spicy Bee's Rage is
// left out because it only spawns while fighting. (guess) marks what isn't in the table.
const abilities = {
  'Token Link': ['Exhausted Music Rage Shocked', 5, 5, 1 / 3, 0, 0],
  Haste: ['Hasty Ninja Photon Shocked', 4.5, 4.5, 1 / 3, 20, 10],
  Melody: ['Music', 45, 15, 1 / 3, 30, 1],
  'Baby Love': ['Baby Tadpole', 60, 5, 1 / 9, 30, 1],
  'Honey Mark': ['Festive Honey Carpenter', 20, 5, 1 / 4, 7, 3],
  Focus: ['Commander Looker Music', 4.5, 4.5, 1 / 3, 20, 10],
  'Blue Boost': ['Bucko Cool Diamond Frosty Tadpole', 4.5, 4.5, 1 / 3, 15, 10],
  'Red Boost': ['Rad Riley Shy', 4.5, 4.5, 1 / 3, 15, 10],
  Inferno: ['Spicy', 30, 5, 1 / 6, 15, 15], // and 1s per level, the life of its Fire Bees. The limit is a guess.
  'Flame Fuel': ['Spicy', 45, 15, 1 / 3, 15, 1],
  'Target Practice': ['Precise', 24, 6, 1 / 4, 0, 0],
  Balloon: ['Buoyant', 28, 8, 1 / 4, 20, 10], // and 2s per level
  'Pollen Mark': ['Carpenter Vector Stubborn', 20, 5, 1 / 4, 7, 3],
  'Mark Surge': ['Vector', 24, 6, 1 / 4, 0, 0],
  'Pollen Haze': ['Fuzzy', 75, 15, 1 / 6, 30, 1],
  'Bear Morph': ['Bear', 45, 15, 1 / 2, 30, 1],
  Goo: ['Gummy', 9, 4, 1 / 4, 6, 1], // the duration is a guess
  'White Boost': ['Windy', 4.5, 4.5, 1 / 3, 15, 10],
  'Red Bomb Sync': ['Crimson', 30, 15, 1 / 3, 30, 1],
  'Blue Bomb Sync': ['Cobalt', 30, 15, 1 / 3, 30, 1],
  Glitch: ['Digital', 60, 10, 1 / 3, 20, 1] // and 1s per level
};
// Only gifted bees have these.
const GIFTED_ABILITIES = {
  'Baby Love': 'Tadpole',
  'Pollen Haze': 'Fuzzy',
  'Flame Fuel': 'Spicy',
  'Mark Surge': 'Vector'
};
// These tokens lie on the ground for 8 seconds instead of 4, so you miss fewer of them. (Bear Morph's is a guess.)
const LONG_TOKENS = new Set([
  'Melody',
  'Baby Love',
  'Honey Mark',
  'Pollen Mark',
  'Flame Fuel',
  'Target Practice',
  'Pollen Haze',
  'Bear Morph'
]);
// This bee's marks are larger and last 1.05 seconds longer, plus 0.05 per level.
const BIG_MARKS = { 'Honey Mark': 'Carpenter', 'Pollen Mark': 'Vector' };
const LEVEL_SECONDS = { 'Honey Mark': 0.2, 'Pollen Mark': 0.2, Inferno: 1, Balloon: 2, Glitch: 1 };

// A bee only tries for a token when it pauses, so each attempt also waits for it to finish gathering, about 4 seconds.
const PAUSE = 4;
// Average seconds between a bee's tokens. Ability rate shortens both cooldowns and raises the chance.
export const tokenInterval = ([, use, attempt, chance], rate) =>
  use / rate + PAUSE + (attempt / rate + PAUSE) * Math.max(0, 1 / Math.min(1, chance * rate) - 1);

// Color, base gather amount, seconds to gather, and honey a second when converting. From each bee's wiki page.
const BEES = {
  Bubble: ['blue', 10, 4, 40],
  Bucko: ['blue', 17, 4, 27],
  Bumble: ['blue', 18, 4, 20],
  Buoyant: ['blue', 15, 5, 50],
  Cobalt: ['blue', 10, 4, 47],
  Cool: ['blue', 10, 3, 30],
  Diamond: ['blue', 10, 4, 250],
  Frosty: ['blue', 10, 4, 20],
  Ninja: ['blue', 10, 2, 40],
  Tadpole: ['blue', 10, 6, 30],
  Vicious: ['blue', 10, 4, 20],
  Baby: ['', 10, 5, 16],
  Basic: ['', 10, 4, 20],
  Bear: ['', 15, 2, 100],
  Bomber: ['', 10, 4, 30],
  Brave: ['', 10, 4, 50],
  Carpenter: ['', 10, 3, 30],
  Commander: ['', 15, 4, 20],
  Demo: ['', 10, 4, 82],
  Digital: ['', 10, 4, 20],
  Exhausted: ['', 10, 4.6, 60],
  Fuzzy: ['', 100, 6, 7],
  Gummy: ['', 10, 4, 175],
  Hasty: ['', 10, 3, 27],
  Honey: ['', 10, 4, 180],
  Lion: ['', 20, 4, 80],
  Looker: ['', 13, 4, 40],
  Music: ['', 16, 4, 60],
  Photon: ['', 20, 2, 120],
  Puppy: ['', 25, 4, 70],
  Shocked: ['', 10, 4, 40],
  Stubborn: ['', 10, 4, 27],
  Tabby: ['', 10, 4, 53],
  Vector: ['', 18, 4, 53],
  Windy: ['', 10, 3, 90],
  Crimson: ['red', 10, 4, 47],
  Demon: ['red', 35, 4, 15],
  Festive: ['red', 40, 4, 150],
  Fire: ['red', 10, 4, 20],
  Precise: ['red', 20, 4, 20],
  Rad: ['red', 13, 4, 27],
  Rage: ['red', 10, 4, 20],
  Rascal: ['red', 10, 4, 20],
  Riley: ['red', 10, 2, 35],
  Shy: ['red', 10, 2, 80],
  Spicy: ['red', 14, 4, 150]
};
// Bees with each bomb token: small bombs reach 13 flowers and big ones 29.
const BOMBS = {
  red: ['Demon Rascal Shy', 'Demon Fire Festive'],
  blue: ['Bumble Bubble Buoyant', 'Frosty Ninja Vicious'],
  buzz: ['Bomber Commander Exhausted', 'Demo Fuzzy Lion']
};
// What one gifted bee of a kind gives the whole hive, in percent. The ones ending in Mult multiply everything else.
// The capacity ones are in calculateCapacity and Vector's is with the marks.
const HIVE_BONUS = {
  Basic: { pollenMult: 20 },
  Bear: { pollen: 10 },
  Bomber: { bombMult: 10 },
  Brave: { beeAttack: 1 },
  Bubble: { bubbleMult: 25 },
  Carpenter: { toolMult: 25 },
  Cobalt: { instantBlueConversion: 15 },
  Commander: { criticalChance: 3 },
  Cool: { bluePollenMult: 10 },
  Crimson: { instantRedConversion: 15 },
  Demo: { buzzBombMult: 25 },
  Demon: { bombConversion: 20 },
  Diamond: { convertRateMult: 20 },
  Festive: { convertAtHiveMult: 25 },
  Fire: { flameMult: 25 },
  Frosty: { blueBombMult: 25 },
  Fuzzy: { bombMult: 10 },
  Gummy: { honeyPerPollen: 5 },
  Lion: { giftedBeePollen: 5 },
  Looker: { criticalPower: 25 },
  Music: { beeGatherPollen: 25 },
  Photon: { instantConversion: 5 },
  Precise: { superCritChance: 3 },
  Rad: { redPollenMult: 10 },
  Rage: { beeAttackPct: 10 },
  Rascal: { redBombMult: 25 },
  Shocked: { whitePollenMult: 10 },
  Shy: { abilityPollen: 5 },
  Spicy: { flameTimeMult: 25 },
  Stubborn: { abilityLifespan: 15 },
  Tabby: { criticalPower: 50 },
  Windy: { instantWhiteConversion: 15 }
};
// The best field of each color has 85% flowers of that color. The rest add little, because the boosts miss them (guess).
const FLOWER = { own: 0.85, rest: 0.03 };
const FLIGHT = 2; // (guess) seconds between two flowers for a bee
// Pollen a second of the best tool of each color: pollen x flowers / seconds, times what it adds for its own color.
const TOOL = { red: 858, blue: 275, white: 652 }; // Dark Scythe, Tide Popper, Gummyballer

// Nectar (of all five) and Balloon Blessing when nothing is filled in. Outside a boost they are what nine blue reports
// and one red recording had. For a boost you prepare everything (guess), and white is taken to be like red.
export const usual = (color, boost) => ({
  nectars: boost ? 1 : color === 'blue' ? 0.5 : 0.6,
  blessing: boost ? (color === 'blue' ? 75 : 60) : color === 'blue' ? 45 : 13
});

let badgeData = null;
export function setBadgeData(data) {
  badgeData = data;
}
function getBadgeDefs() {
  const src = badgeData;
  return {
    tiers: src?.tiers || DEFAULT_TIERS,
    badges: src?.badges || DEFAULT_BADGES,
    equipment: src?.equipment || DEFAULT_EQUIP
  };
}

function resolveBadges(rawBadges, isEarly) {
  const { tiers, badges } = getBadgeDefs();
  const out = {
    flatCapacity: 0,
    capacity: 0,
    capacityMultBadge: 1,
    redFieldCapacity: 0,
    blueFieldCapacity: 0,
    convertRateMultBadge: 1,
    convertRateAtHiveMultBadge: 1,
    honeyAtHive: 0,
    criticalPower: 0,
    honeyPerPollen: 0,
    beeMovespeed: 0,
    beeGatherPollen: 0,
    redPollen: 0,
    bluePollen: 0,
    whitePollen: 0,
    whitePollenMultBadge: 1,
    flamePollen: 0,
    toolPollen: 0,
    giftedBeePollen: 0,
    lootLuck: 0,
    instantConversion: 0,
    instantRedConversion: 0,
    instantBlueConversion: 0,
    instantWhiteConversion: 0,
    instantGiftedConversion: 0,
    tiers: {}
  };
  const defaultTierIdx = isEarly ? 2 : 5; // Hotshot for early progression, Grandmaster default for endgame
  const hasExplicit = rawBadges && Object.keys(rawBadges).length > 0;
  for (const b of badges) {
    let idx = defaultTierIdx;
    if (hasExplicit && Object.prototype.hasOwnProperty.call(rawBadges, b.id)) {
      const v = rawBadges[b.id];
      if (typeof v === 'number') idx = Math.max(0, Math.min(5, Math.round(v)));
      else {
        const found = tiers.indexOf(String(v));
        if (found >= 0) idx = found;
      }
    }
    out.tiers[b.id] = idx;
    const val = b.values[idx];
    if (b.mode === 'mult') out[b.stat] *= val;
    else out[b.stat] += val;
  }
  return out;
}

function parseGearStats(gearList, color) {
  const g = {
    bap: 0,
    bar: 0,
    ar: 0,
    bgp: 0,
    rp: 0,
    wp: 0,
    bp: 0,
    gbp: 0,
    gbc: 0,
    scp: 0,
    scc: 0,
    ctp: 0,
    hah: 0,
    crah: 0,
    cap: 0,
    flatCap: 0,
    rfc: 0,
    bfc: 0,
    wfc: 0,
    ptp: 0,
    ptc: 0,
    pepperMult: 1,
    hpg: 0,
    md: 0,
    atl: 0,
    bms: 0,
    beeAttack: 0,
    redBeeAttack: 0,
    beeAttackMult: 1,
    convertAmount: 0,
    convertRate: 0,
    convertRateMult: 1,
    redGather: 0,
    whiteGather: 0
  };
  const stat = (text, pat) => {
    const m = text.match(new RegExp('(\\d+(?:\\.\\d+)?)(?:-\\d+(?:\\.\\d+)?)?\\s+(?:' + pat + ')\\b'));
    return m ? parseFloat(m[1]) : 0;
  };
  for (const item of gearList || []) {
    const raw = String(item.roll || '')
      .replace(/\{[^}]+\}/g, ' ')
      .toLowerCase();
    const text = raw.replace(/[<≤]\s*\d+(?:\.\d+)?/g, '0');
    const name = String(item.item || '');
    g.bap += stat(text, 'bap|bee ability pollen');
    g.bar += stat(text, 'bar');
    g.ar += stat(text, 'ar');
    g.bgp += stat(text, 'bgp|bee gather pollen');
    g.rp += stat(text, 'rp|red pollen');
    g.wp += stat(text, 'wp|white pollen');
    g.bp += stat(text, 'bp');
    g.gbp += stat(text, 'gbp');
    g.gbc += stat(text, 'gbc');
    g.scp += stat(text, 'scp');
    g.scc += stat(text, 'scc');
    g.ctp += stat(text, 'ctp|critical power');
    g.hah += stat(text, 'hah');
    g.crah += stat(text, 'crah');
    g.cap += stat(text, 'cap|capacity');
    g.rfc += stat(text, 'rfc');
    g.bfc += stat(text, 'bfc');
    g.wfc += stat(text, 'wfc');
    g.ptp += stat(text, 'ptp');
    g.ptc += stat(text, 'ptc');
    g.hpg += stat(text, 'hpg');
    g.md += stat(text, 'md');
    g.atl += stat(text, 'atl');
    g.bms += stat(text, 'bms|bee movespeed');
    g.beeAttack += stat(text, 'bee attack');
    g.redBeeAttack += stat(text, 'red bee attack');
    g.convertAmount += stat(text, 'convert amount');
    g.convertRate += stat(text, 'convert rate');
    g.redGather += stat(text, 'red gather amount');
    g.whiteGather += stat(text, 'white gather amount');
    if (text.includes('1.01x bee attack')) g.beeAttackMult *= 1.01;
    if (text.includes('1.01x convert rate')) g.convertRateMult *= 1.01;
    const pep = text.match(/(1\.\d+)\s*pepper patch pollen/);
    if (pep && color === 'red') g.pepperMult *= parseFloat(pep[1]);
    // Wiki static flat capacity from specific beequips (midpoint of base roll if equipped)
    if (name === 'Beret') g.flatCap += 10000;
    else if (name === 'Single Mitten') g.flatCap += 10000;
    else if (name === 'Beesmas Tree Hat') g.flatCap += 25000;
    else if (name === 'Festive Wreath') g.flatCap += 50000;
  }
  return g;
}

/**
 * Exact deterministic Bee Swarm Simulator Bag Capacity formula (wiki-verified).
 * Returns baseCapacity (outside color field), fieldCapacity (inside color field),
 * boostFieldCapacity (with active boost buffs / Bubble Bloat), and exact audit lines.
 */
export function calculateCapacity(build = {}, options = {}) {
  const layout = (build.layout || []).filter((b) => b?.bee);
  const level = build.level || 20;
  const profile = build.profile || '';
  const mode = build.mode || '';
  const isBoost = mode === 'boost';
  const isEarly = profile === 'early' || level < 12;
  const color = ['red', 'blue', 'white'].find((c) => profile.includes(c)) || '';
  const { equipment: eqTable } = getBadgeDefs();

  const eqInput = { ...build.equipment, ...options.equipment };
  const bagName = eqInput.bag || (isEarly ? 'Porcelain Port-O-Hive' : 'Coconut Canister');
  const beltName = eqInput.belt || (isEarly ? 'Honeycomb Belt' : 'Coconut Belt');
  const guardsName = eqInput.guards || (isEarly ? 'Riley + Bucko Guards' : 'Crimson + Cobalt Guards');
  let maskName = eqInput.mask || 'Auto (by hive color)';
  if (maskName === 'Auto (by hive color)') {
    maskName = isEarly
      ? 'Honey / Fire Mask'
      : color === 'red'
        ? 'Demon Mask'
        : color === 'blue'
          ? 'Diamond Mask'
          : 'Gummy Mask';
  }
  const bag = eqTable.bag[bagName] || { flatCap: 1000000 };
  const belt = eqTable.belt[beltName] || { flatCap: 350000, pctCap: 75 };
  const guards = eqTable.guards[guardsName] || { flatCap: 500000 };
  const mask = eqTable.mask[maskName] || { capMult: 1.5 };

  const badgeStats = resolveBadges(options.badges || build.badges, isEarly);
  const gearStats = parseGearStats(build.gear, color);

  // Amulets: flat capacity (Moon/Stick/Cog), % capacity, Star Amulet tier mult, Star Passives
  const amuletList = options.amulets || build.amulets || [];
  const seen = new Set();
  let amuletFlatCap = 0;
  let amuletPctCap = 0;
  let starTier = null;
  const stars = new Set();
  for (const a of amuletList) {
    const key = String(a.type || '').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (key === 'star') starTier = a.tier || 'Supreme';
    for (const p of a.passives || []) {
      stars.add(p.toLowerCase().replace(/\b[a-z]/g, (ch) => ch.toUpperCase()));
    }
    amuletPctCap += num(a.stats?.capacity);
    if (num(a.stats?.flatCapacity) > 0) {
      amuletFlatCap += num(a.stats.flatCapacity);
    } else if (key === 'moon') {
      amuletFlatCap += 250000; // Max upgraded Moon Amulet gives +250k base capacity
    }
  }
  const assumedAmulets = !isEarly && amuletList.length === 0;
  if (assumedAmulets) {
    starTier = 'Supreme';
    amuletFlatCap += 250000; // Standard max Moon Amulet
    if (color === 'red') stars.add('Scorching Star');
    if (color === 'blue') stars.add('Pop Star').add('Star Shower');
    if (color === 'white') stars.add('Gummy Star');
  } else if (!starTier) {
    starTier = isEarly ? 'Bronze' : 'None';
  }
  const starTierMult = STAR_TIER_CAP[starTier] || 1.0;

  // Gifted hive bonuses from actual hive slots (exact wiki rules: Bumble x1.1, Buoyant x1.2, Riley/Bucko/Exhausted +20% field cap)
  const hasGifted = (bee) => {
    if (layout.length) return layout.some((s) => s.bee === bee && s.gifted !== false);
    return !isEarly && num(build.counts?.[bee]) > 0;
  };
  const hasGiftedBumble = hasGifted('Bumble');
  const hasGiftedBuoyant = hasGifted('Buoyant');
  const hasGiftedRiley = hasGifted('Riley');
  const hasGiftedBucko = hasGifted('Bucko');
  const hasGiftedExhausted = hasGifted('Exhausted');

  // Active test-realm combo capacity bonuses
  const active = Array.isArray(build.active) ? build.active : [];
  let comboPctCap = 0,
    comboFieldPctCap = 0,
    comboMultCap = 1;
  for (const c of active) {
    for (const line of String(c.effect || '').split('\n')) {
      const m = line.match(/([+-]\d+)%\s+(Red Field |Blue Field |White Field )?Capacity\b/i);
      if (m) {
        const val = +m[1];
        const scope = (m[2] || '').trim().toLowerCase();
        if (!scope) comboPctCap += val;
        else if (
          (scope.startsWith('red') && color === 'red') ||
          (scope.startsWith('blue') && color === 'blue') ||
          (scope.startsWith('white') && color === 'white')
        ) {
          comboFieldPctCap += val;
        }
      }
      const xm = line.match(/x(1\.\d+)\s+(Red Field |Blue Field |White Field )?Capacity\b/i);
      if (xm) {
        const scope = (xm[2] || '').trim().toLowerCase();
        if (
          !scope ||
          (scope.startsWith('red') && color === 'red') ||
          (scope.startsWith('blue') && color === 'blue') ||
          (scope.startsWith('white') && color === 'white')
        ) {
          comboMultCap *= parseFloat(xm[1]);
        }
      }
    }
  }

  // Balloon Blessing exact wiki formula: x(1 + 0.03 * stacks), capped at 100 stacks (x4.0)
  const defaultBlessing = isEarly ? 0 : usual(color, isBoost).blessing;
  const balloonBlessing = Math.max(0, Math.min(100, num(options.balloonBlessing, defaultBlessing)));
  const blessingMult = 1 + 0.03 * balloonBlessing;

  // 1. Static flat capacity
  const flatLines = [
    { label: bagName, value: bag.flatCap || 0 },
    { label: beltName, value: belt.flatCap || 0 },
    { label: guardsName, value: guards.flatCap || 0 }
  ];
  if (mask.flatCap) flatLines.push({ label: maskName, value: mask.flatCap });
  if (badgeStats.flatCapacity) flatLines.push({ label: 'Ability Badge', value: badgeStats.flatCapacity });
  if (amuletFlatCap)
    flatLines.push({ label: assumedAmulets ? 'Moon Amulet (max)' : 'Amulets (flat)', value: amuletFlatCap });
  if (gearStats.flatCap) flatLines.push({ label: 'Beequips (flat)', value: gearStats.flatCap });
  const flatTotal = flatLines.reduce((s, x) => s + x.value, 0);

  // 2. Additive % capacity pool
  const addLines = [];
  if (belt.pctCap) addLines.push({ label: beltName, value: belt.pctCap });
  if (badgeStats.capacity) addLines.push({ label: 'Sunflower Badge', value: badgeStats.capacity });
  if (amuletPctCap) addLines.push({ label: 'Amulets', value: amuletPctCap });
  if (gearStats.cap) addLines.push({ label: 'Beequips', value: gearStats.cap });
  if (comboPctCap) addLines.push({ label: 'Active combos', value: comboPctCap });
  const additivePct = addLines.reduce((s, x) => s + x.value, 0);
  const additiveMult = 1 + additivePct / 100;

  // 3. Multiplicative global capacity multipliers
  const multLines = [];
  if ((mask.capMult || 1) !== 1) multLines.push({ label: maskName, value: mask.capMult });
  if (starTierMult !== 1) multLines.push({ label: starTier + ' Star Amulet', value: starTierMult });
  if (stars.has('Guiding Star')) multLines.push({ label: 'Guiding Star passive', value: 1.25 });
  if (stars.has('Star Shower')) multLines.push({ label: 'Star Shower passive', value: 1.25 });
  if (badgeStats.capacityMultBadge !== 1) multLines.push({ label: 'Quest Badge', value: badgeStats.capacityMultBadge });
  if (hasGiftedBumble) multLines.push({ label: 'Gifted Bumble Bee', value: 1.1 });
  if (hasGiftedBuoyant) multLines.push({ label: 'Gifted Buoyant Bee', value: 1.2 });
  if (blessingMult !== 1) multLines.push({ label: 'Balloon Blessing ×' + balloonBlessing, value: blessingMult });
  if (comboMultCap !== 1) multLines.push({ label: 'Active combos', value: comboMultCap });
  const globalMult = multLines.reduce((p, x) => p * x.value, 1);

  const baseCapacity = Math.round(flatTotal * additiveMult * globalMult);

  // 4. In-field color capacity (exact wiki rules)
  const fieldAddLines = [];
  const fieldMultLines = [];
  if (color === 'red') {
    if (hasGiftedRiley) fieldAddLines.push({ label: 'Gifted Riley Bee', value: 20 });
    if (badgeStats.redFieldCapacity) fieldAddLines.push({ label: 'Rose Badge', value: badgeStats.redFieldCapacity });
    if (gearStats.rfc) fieldAddLines.push({ label: 'Beequips (Red Field)', value: gearStats.rfc });
    if (stars.has('Scorching Star')) fieldMultLines.push({ label: 'Scorching Star passive', value: 1.25 });
    if (mask.redFieldCapMult) fieldMultLines.push({ label: maskName + ' (Red Field)', value: mask.redFieldCapMult });
  } else if (color === 'blue') {
    if (hasGiftedBucko) fieldAddLines.push({ label: 'Gifted Bucko Bee', value: 20 });
    if (badgeStats.blueFieldCapacity)
      fieldAddLines.push({ label: 'Pine Tree Badge', value: badgeStats.blueFieldCapacity });
    if (gearStats.bfc + gearStats.ptc)
      fieldAddLines.push({ label: 'Beequips (Blue/Pine)', value: gearStats.bfc + gearStats.ptc });
    if (stars.has('Pop Star')) fieldMultLines.push({ label: 'Pop Star passive', value: 1.25 });
  } else if (color === 'white') {
    if (stars.has('Gummy Star')) fieldMultLines.push({ label: 'Gummy Star passive', value: 1.25 });
    if (hasGiftedExhausted) fieldAddLines.push({ label: 'Gifted Exhausted Bee', value: 20 });
    if (gearStats.wfc) fieldAddLines.push({ label: 'Beequips (White Field)', value: gearStats.wfc });
    if (mask.whiteFieldCapMult)
      fieldMultLines.push({ label: maskName + ' (White Field)', value: mask.whiteFieldCapMult });
  }
  if (comboFieldPctCap) fieldAddLines.push({ label: 'Active combos (Field)', value: comboFieldPctCap });

  const fieldAdditivePct = fieldAddLines.reduce((s, x) => s + x.value, 0);
  const fieldAdditiveMult = 1 + fieldAdditivePct / 100;
  const fieldMult = fieldMultLines.reduce((p, x) => p * x.value, 1);
  // Flowers of another color get none of it.
  const fieldCapacity = Math.round(baseCapacity * (1 + (fieldAdditiveMult * fieldMult - 1) * (color ? FLOWER.own : 1)));

  // Active buff capacity (Super Smoothie x1.5 in boost; Bubble Bloat x6 for Blue Pop Star)
  let buffMult = 1;
  const buffLines = [];
  if (isBoost && !isEarly) {
    buffMult *= 1.5;
    buffLines.push({ label: 'Super Smoothie (boost)', value: 1.5 });
  }
  if (color === 'blue' && !isEarly && (stars.has('Pop Star') || assumedAmulets)) {
    buffMult *= 6.0;
    buffLines.push({ label: 'Bubble Bloat (max ×6)', value: 6.0 });
  }
  const boostFieldCapacity = Math.round(fieldCapacity * buffMult);

  return {
    baseCapacity,
    fieldCapacity,
    boostFieldCapacity,
    color: color || 'neutral',
    maskName,
    bagName,
    beltName,
    guardsName,
    flatTotal,
    additivePct,
    globalMult: Number(globalMult.toFixed(3)),
    fieldAdditivePct,
    fieldMult: Number((fieldAdditiveMult * fieldMult).toFixed(3)),
    buffMult: Number(buffMult.toFixed(2)),
    flatLines,
    addLines,
    multLines,
    fieldAddLines,
    fieldMultLines,
    buffLines
  };
}

export function predictHive(build = {}, options = {}) {
  const layout = (build.layout || []).filter((b) => b?.bee);
  const counts = { ...build.counts };
  if (!Object.keys(counts).length) {
    for (const b of layout) counts[b.bee] = (counts[b.bee] || 0) + 1;
  }
  const n = (name) => num(counts[name]);
  const size = Object.values(counts).reduce((a, b) => a + b, 0) || build.size || 50;
  const explicitGifted = layout.length ? layout.filter((b) => b.gifted !== false).length : 0;
  const level = build.level || 20;
  const profile = build.profile || '';
  const mode = build.mode || '';
  const isBoost = mode === 'boost';
  const isEarly = profile === 'early' || level < 12;
  const color = ['red', 'blue', 'white'].find((c) => profile.includes(c)) || '';

  // Controlled override mode: honors exact caller-supplied base pollenPerSecond for unit tests / custom measurements.
  const rawOverride = Number.isFinite(options.pollenPerSecond);

  const exactCap = calculateCapacity(build, options);
  const badgeStats = resolveBadges(options.badges || build.badges, isEarly);

  const blooms = { ...build.blooms, ...options.blooms };
  const alts = { ...build.alts, ...options.alts };
  const alt = (key) => clamp(num(alts[key]), 100);
  const combos = build.active || build.combo || [];
  const active = Array.isArray(combos) ? combos : [combos];
  const flower = active.some((c) => c === 'HC356' || c.id === 'HC356' || c.name === 'Flower Power');
  const effects = active.map((c) => c.effect || '').join('\n');

  // Collect equipped amulets & passives
  const stats = Object.create(null);
  const stars = new Set();
  const seen = new Set();
  const amuletList = options.amulets || build.amulets || [];
  for (const a of amuletList) {
    const key = String(a.type).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    for (const p of a.passives || []) {
      stars.add(p.toLowerCase().replace(/\b[a-z]/g, (ch) => ch.toUpperCase()));
    }
    for (const [k, v] of Object.entries(a.stats || {})) {
      stats[k] = (stats[k] || 0) + num(v);
    }
  }
  const addStat = (k, v) => {
    stats[k] = (stats[k] || 0) + v;
  };

  // Add all 25 BSS Badge additive stats when not in raw unit-test override mode
  if (!rawOverride) {
    addStat('criticalPower', badgeStats.criticalPower);
    addStat('honeyPerPollen', badgeStats.honeyPerPollen);
    addStat('beeGatherPollen', badgeStats.beeGatherPollen);
    addStat('redPollen', badgeStats.redPollen);
    addStat('bluePollen', badgeStats.bluePollen);
    addStat('whitePollen', badgeStats.whitePollen);
    addStat('flamePollen', badgeStats.flamePollen);
    addStat('toolPollen', badgeStats.toolPollen);
    addStat('giftedBeePollen', badgeStats.giftedBeePollen);
    addStat('instantConversion', badgeStats.instantConversion);
    addStat('instantRedConversion', badgeStats.instantRedConversion);
    addStat('instantBlueConversion', badgeStats.instantBlueConversion);
    addStat('instantWhiteConversion', badgeStats.instantWhiteConversion);
  }

  // What the gifted bees give the whole hive
  const hasGifted = (bee) =>
    !rawOverride && (layout.length ? layout.some((b) => b.bee === bee && b.gifted !== false) : !isEarly && n(bee) > 0);
  const times = (k) => 1 + num(bonusMult[k]) / 100;
  const bonusMult = {};
  for (const [bee, bonus] of Object.entries(HIVE_BONUS)) {
    if (!hasGifted(bee)) continue;
    for (const [k, v] of Object.entries(bonus)) {
      if (k.endsWith('Mult')) bonusMult[k] = 100 * (times(k) * (1 + v / 100) - 1);
      else addStat(k, v);
    }
  }

  // A coconut combo of 100 that never runs out, which takes friends or alts. From the wiki's update log.
  const cocoCombo = isBoost && !rawOverride && Boolean(options.cocoCombo);
  if (cocoCombo) for (const k of ['pollen', color + 'Pollen', 'beeAttackPct']) addStat(k, 50);

  // Parse active combo direct stat lines
  let comboConvertMult = 1;
  let comboPollenMult = 1;
  let uniqueLeft = cocoCombo ? 0.25 : 1; // what each Unique Instant Conversion leaves for the next one
  let comboHpg = 0;
  let comboBalloonConvert = 0;
  for (const line of effects.split('\n')) {
    const m = line.match(
      /^[^\w+-]*([+-]\d+)% (Red |Blue |White )?(Pollen|Unique Instant Conversion|Unique Instant Red Conversion|Critical Power|Honey Per Goo|Hive Balloon Convert Rate|Mythic Bee Pollen|Flame Pollen|Dark Flame Pollen|Bubble Pollen|Mark Ability Pollen)/
    );
    if (m) {
      const val = +m[1];
      const col = (m[2] || '').trim().toLowerCase();
      const kind = m[3];
      if (!col || col === color) {
        if (kind === 'Pollen' || kind === 'Mythic Bee Pollen') addStat('pollen', val);
        else if (kind.includes('Instant')) uniqueLeft *= 1 - val / 100;
        else if (kind === 'Critical Power') addStat('criticalPower', val);
        else if (kind === 'Honey Per Goo') comboHpg += val;
        else if (kind.endsWith('Flame Pollen')) addStat('flamePollen', val);
        else if (kind === 'Bubble Pollen') addStat('bubblePollen', val);
        else if (kind === 'Mark Ability Pollen') addStat('markPollen', val);
        else if (kind === 'Hive Balloon Convert Rate') comboBalloonConvert += val;
      }
    }
    const xconv = line.match(/x(1\.\d+) Convert Rate/);
    if (xconv) comboConvertMult *= parseFloat(xconv[1]);
    const xbal = line.match(/x(1\.\d+) Hive Balloon Convert Rate/);
    if (xbal) comboBalloonConvert += Math.round((parseFloat(xbal[1]) - 1) * 100);
    const xpollen = line.match(/^x([\d.]+) (Red |Blue |White )?Pollen$/);
    if (xpollen && (!xpollen[2] || xpollen[2].trim().toLowerCase() === color)) comboPollenMult *= +xpollen[1];
  }
  // Combos that add to a buff, as in "Rage grants +10% Flame Pollen per stack".
  const grants = [
    ...effects.matchAll(
      /(Haste|Rage|Melody|Baby Love|Bear Morph|Blue Boost|Color Boost)s? grants? (?:an additional )?(?:\+|x1\.)?(\d+)%? (.+?)(?: per stack)?$/gim
    )
  ].map(([, buff, value, what]) => ({ buff, value: value / 100, what }));
  const granted = (b, ...what) => {
    let sum = 0;
    for (const g of grants) {
      if (!what.includes(g.what)) continue;
      sum += g.value * (g.buff === 'Color Boost' ? b['Red Boost'] + b['Blue Boost'] + b['White Boost'] : b[g.buff]);
    }
    return sum;
  };

  const pct = (k) => (stats[k] || 0) / 100;
  const gearStats = parseGearStats(build.gear, color);

  // Digital Bee & Drives (real BSS Field Corruption & Token Duplication)
  const hasDigital = n('Digital') > 0;
  const d = hasDigital ? build.drives || {} : {};
  const dc = d.counts || d;
  const redDrives = hasDigital ? num(dc.red) : 0;
  const blueDrives = hasDigital ? num(dc.blue) : 0;
  const whiteDrives = hasDigital ? num(dc.white) : 0;
  const glitchedDrives = hasDigital ? num(dc.glitched) : 0;
  const totalDrives = redDrives + blueDrives + whiteDrives + glitchedDrives;
  const maxDrivesBonus = totalDrives >= 2000 ? 0.5 : 0;
  const dupChance = hasDigital ? num(d.duplication, Math.floor(glitchedDrives / 10) * 0.03 + maxDrivesBonus) : 0;
  const colorDrives =
    color === 'red'
      ? redDrives
      : color === 'blue'
        ? blueDrives
        : color === 'white'
          ? whiteDrives
          : (redDrives + blueDrives + whiteDrives) / 3;
  // How far Digital Bee corrupts the field, from 0 to 1. (guess) Drives of the field's color and glitched ones count alike.
  const corruption = hasDigital ? 0.1 + (0.9 * (colorDrives + glitchedDrives)) / 1000 : 0;
  // Chance that an ability token is duplicated, and what a duplicate's pollen is worth, in a corrupted field and outside.
  const hiveDupes = rawOverride ? 0 : dupChance / 100 + (hasGifted('Digital') ? 0.01 : 0);
  const fieldDupes = hiveDupes + 0.08 + 0.12 * corruption;
  const dupedPollen = 1.1 + 1.9 * corruption;

  const nectarLevel = num(options.nectars, isEarly ? 0.2 : usual(color, isBoost).nectars);
  const balloonBlessing = num(options.balloonBlessing, isEarly ? 0 : usual(color, isBoost).blessing);
  const winds = num(options.winds, isBoost && !isEarly ? 10 : 0);
  const stickerStack = num(options.stickerStack, isEarly ? 0 : 1);

  const fuzzyEff = alt('fuzzy') + 0.85 * alt('hybrid') + 0.45 * alt('tadpole');
  const tadEff = alt('tadpole');
  const gumdropEff = alt('gumdrop') + 0.55 * alt('hybrid') + 0.35 * alt('fuzzy');
  const guidingEff = alt('guiding') + 0.85 * alt('hybrid');
  const auraEff = alt('aura') + 0.3 * alt('tadpole');
  const attackAltEff = alt('attack');

  const assumedEndgamePassives = !rawOverride && !isEarly && amuletList.length === 0;
  const effStars = new Set(stars);
  if (assumedEndgamePassives) {
    if (color === 'red') {
      effStars.add('Scorching Star');
      effStars.add('Star Saw');
    } else if (color === 'blue') {
      effStars.add('Pop Star');
      effStars.add('Star Shower');
    } else if (color === 'white') {
      effStars.add('Gummy Star');
      effStars.add('Star Saw');
    }
  }

  if (assumedEndgamePassives) {
    // About half of what the best amulets give
    addStat('pollen', 10);
    if (color) addStat(color + 'Pollen', 65);
    addStat('beeGatherPollen', 35);
  }

  const rate = Math.max(
    0.05,
    1 +
      pct('beeAbilityRate') +
      gearStats.bar / 100 +
      gearStats.ar / 100 / Math.max(1, size) +
      (hasDigital ? (glitchedDrives * 0.05) / 100 / Math.max(1, size) : 0) +
      (rawOverride ? 0 : 0.07 * nectarLevel + badgeStats.beeMovespeed / 400)
  );

  const sources = Object.entries(abilities).map(([name, ability]) => {
    const names = ability[0];
    let max = ability[5];
    let duration = ability[4] + (LEVEL_SECONDS[name] || 0) * level;
    const gearGrants = (build.gear || []).filter((g) => (g.grants || []).includes(name)).length;
    let count = names.split(' ').reduce((a, b) => a + n(b), 0) + gearGrants;
    if (layout.length && GIFTED_ABILITIES[name]) {
      count -= layout.filter((b) => b.gifted === false && b.bee === GIFTED_ABILITIES[name]).length;
    }
    const buff = name.endsWith(' Boost') ? `(?:${name}|Color Boost)` : name;
    for (const [, more] of effects.matchAll(new RegExp(`\\+(\\d+) Max ${buff}`, 'g'))) max += +more;
    let durMult = 1;
    for (const [, percent, times] of effects.matchAll(new RegExp(`(?:([+-]\\d+)%|x([\\d.]+)) ${buff} Duration`, 'gi')))
      durMult *= times ? +times : 1 + percent / 100;
    const mark = name === 'Pollen Mark' || name === 'Honey Mark';
    let markDur = 1;
    if (mark) {
      const giftedVector = layout.some((b) => b.bee === 'Vector' && b.gifted !== false) ? 0.15 : 0;
      markDur = (1 + gearStats.md / 100 + giftedVector) * durMult;
      if (count) duration += ((1 + 0.05 * level) * Math.min(count, n(BIG_MARKS[name]))) / count;
    }
    return {
      name,
      interval: tokenInterval(ability, rate),
      duration: mark ? duration * markDur : Math.round(duration * durMult),
      max,
      mark,
      count: Math.max(0, count)
    };
  });

  const giftedOf = (bee) => (layout.length ? layout.filter((b) => b.bee === bee && b.gifted !== false).length : n(bee));
  const giftedShare = layout.length ? explicitGifted / layout.length : 1;
  const love = clamp((level - 10) / 10); // (guess) how close Tabby is to 1,000 stacks of Tabby Love
  // What all bees of a kind convert a second, before their level.
  const converts = (bee) =>
    ((BEES[bee]?.[3] ?? 40) * (bee === 'Tabby' ? 1 + 10 * love : 1) + (bee === 'Digital' ? blueDrives / 2 : 0)) *
    (n(bee) + 0.5 * giftedOf(bee));
  const allConvert = Object.keys(counts).reduce((sum, bee) => sum + converts(bee), 0);

  // Base Rates & BSS Additive/Multiplicative Stat Buckets
  let base, capacity, convert, fieldMult, boostContextMult, nectarPollenMult, nectarConvertMult;
  let fieldShare = 1; // how fast a bee converts through a link in the field, next to at the hive
  let gearPollenMult = 1;
  let gearConvertMult = 1;
  let effectiveAmuletMult = 1;
  let badgePollenMult = 1;

  if (rawOverride) {
    fieldMult = num(options.fieldMultiplier, isBoost ? 4 : 1);
    base = options.pollenPerSecond;
    capacity = num(options.capacity, 2e8 * (size / 50) * (level / 20) ** 2);
    convert = num(options.convertPerSecond, 2e5 * size * (level / 20) ** 2);
    boostContextMult = 1;
    nectarPollenMult = 1;
    nectarConvertMult = 1;
    effectiveAmuletMult = (1 + pct('pollen')) * (1 + (color ? pct(color + 'Pollen') : 0));
  } else {
    // Blue hives without a boost are fitted to nine macro reports, levels 15 to 20, making 0.04T to 2T an hour.
    // Low-level hives also have weaker gear, so level counts for much more there than in the game's own formula.
    const fitted = color === 'blue' && !isBoost && !isEarly;
    const scale = isEarly ? 14 : (SCALE[color]?.[isBoost ? 'boost' : 'rest'] ?? 110);
    // Bees also collect and convert more at a higher level, which flow and the bees' own numbers already count.
    const levelScale = (level / 20) ** 2.55;
    const sizeScale = size / 50;
    base = scale * (level / 20) ** (fitted ? 5.7 : 1.9);

    // The red guide counts field pollen as 400% for a full boost, 5.5% for each wind and 10% for stamps, all added up.
    const extraBoost = isBoost ? Number(effects.match(/\+(\d+) Max Field Boost Stacks/)?.[1] ?? 0) : 0;
    const boosted = 4 * (1 + extraBoost / (5.1 + 0.055 * winds));
    fieldMult = num(options.fieldMultiplier, isBoost ? boosted : color === 'blue' && tadEff >= 2 ? 1.45 : 1);
    const windMult = 1 + winds * 0.045;
    const consumableMult = isBoost && !isEarly ? 1.65 : 1.0;
    const stickerPollenMult = 1 + 0.25 * stickerStack;
    const guidingMult = 1 + 0.3 * (guidingEff / (1 + guidingEff)) + (effStars.has('Guiding Star') ? 0.15 : 0);
    const mondoMult = 1 + 0.12 * (attackAltEff / (1 + attackAltEff));
    boostContextMult = windMult * consumableMult * stickerPollenMult * guidingMult * mondoMult;

    nectarPollenMult = 1 + 0.95 * nectarLevel;
    nectarConvertMult = 1 + 0.85 * nectarLevel;

    const colorPollen = color ? pct(color + 'Pollen') : 0;
    const colorGear =
      color === 'red' ? gearStats.rp : color === 'white' ? gearStats.wp : color === 'blue' ? gearStats.ptp : 0;
    badgePollenMult = color === 'white' ? badgeStats.whitePollenMultBadge : 1;
    effectiveAmuletMult = (1 + pct('pollen') + pct('fieldPollen')) * (1 + colorPollen);
    gearPollenMult = ((1 + colorPollen + colorGear / 100) / (1 + colorPollen)) * gearStats.pepperMult;
    gearConvertMult = (1 + gearStats.convertAmount / 350 + gearStats.convertRate / 100) * gearStats.convertRateMult;

    // Exact wiki bag capacity (unless caller explicitly overrides capacity)
    capacity = num(options.capacity, exactCap.boostFieldCapacity);
    const badgeConvMult = (badgeStats.convertRateMultBadge / 2.5) * (badgeStats.convertRateAtHiveMultBadge / 2.0);
    // Bees at the hive convert as fast as the blue reports show, which includes emptying the balloons.
    const baseConv = isEarly ? 1.8e6 : isBoost ? 1e10 : 8e7;
    // In the field it is what the System Page shows. 7.4e5 gives the hive of the red recording its 5.73M every 4 seconds,
    // and then the bag is full about as often as in the recording.
    if (!Number.isFinite(options.convertPerSecond)) fieldShare = Math.min(1, 7.4e5 / baseConv);
    const hiveConvert = allConvert / (90 * Math.max(1, size));
    convert = num(
      options.convertPerSecond,
      baseConv *
        sizeScale *
        levelScale *
        nectarConvertMult *
        gearConvertMult *
        comboConvertMult *
        hiveConvert *
        Math.max(0.25, badgeConvMult)
    );
  }

  // In the same reports a macro loses about a minute each way, and goes home after about ten even if the bag has room.
  const isMacro = mode === 'macro' && !rawOverride;
  const isAi = mode === 'ai' && !rawOverride;
  const travel = Math.ceil(num(options.travelSeconds, isMacro || isAi ? 60 : 8));
  const tripSeconds = isMacro ? 600 : isAi ? 1800 : Infinity; // four Revolution reports leave the field every 10 to 45 minutes
  // Red and white fill the bag within seconds and convert in the field, so they don't go home because it is full: a red
  // recording stays out for 28 minutes with a full bag 41% of the time. Blue fills balloons, which convert at the hive.
  const staysOut = !rawOverride && !isEarly && color !== 'blue';
  const burst = Math.max(1, Math.round(num(blooms.burst, 1)));
  const bloomRate = flower ? clamp(num(blooms.perMinute), 100000) : 0;
  const collection = clamp(num(blooms.collection, 0.8));

  // When using exact wiki capacity, do not re-multiply by amulet capacity/buoyant (already included exactly!).
  const bagLimit = rawOverride
    ? Math.max(1, capacity * (1 + pct('capacity')) * (1 + 0.04 * n('Buoyant')))
    : Math.max(1, capacity);

  // Honey Per Pollen + Honey At Hive (Dandelion Badge + Diamond Shimmering Honey + HaH gear + Nectars)
  // Diamond Bee adds 25% to the honey it converts at the hive, and 2.5% per level, twice that when gifted.
  const diamondHaH = allConvert
    ? (BEES.Diamond[3] * (n('Diamond') + 2 * giftedOf('Diamond')) * (0.25 + 0.025 * level)) / allConvert
    : 0;
  const blessingHaH = 1 + 0.015 * balloonBlessing;
  const badgeHaH = rawOverride ? 0 : badgeStats.honeyAtHive / 100;
  const nectarHpp = rawOverride ? 0 : 0.4 * nectarLevel;
  const honeyRate = Math.max(0, 1 + pct('honeyPerPollen') + nectarHpp);
  // These only count for pollen and balloons converted at the hive, never in the field.
  const hiveHoneyRate = rawOverride
    ? honeyRate
    : honeyRate * blessingHaH * (1 + diamondHaH) * (1 + gearStats.hah / 100 + badgeHaH);
  const hiveConvertMult = rawOverride ? 1 : (1 + gearStats.crah / 100) * times('convertAtHiveMult');

  const pollen =
    base *
    fieldMult *
    boostContextMult *
    nectarPollenMult *
    effectiveAmuletMult *
    badgePollenMult *
    gearPollenMult *
    comboPollenMult *
    (cocoCombo ? 1.5 : 1) *
    times('pollenMult') *
    times(color + 'PollenMult');

  const flatAtk = (stats.beeAttack || 0) + (stats.redBeeAttack || 0) + gearStats.redBeeAttack + gearStats.beeAttack;
  const pctAtk = pct('beeAttackPct');
  const stingerMult = isBoost && !rawOverride && (effStars.has('Star Saw') || color === 'red') ? 1.5 : 1.0;
  const preciseAttack =
    (8 + flatAtk) *
    (1 + pctAtk) *
    (n('Precise') ? 1 + (0.5 * giftedOf('Precise')) / n('Precise') : 1.5) *
    gearStats.beeAttackMult *
    stingerMult;
  const attackEfficiency = Math.max(
    0,
    1 + ((stats.beeAttack || 0) + (hasDigital ? (redDrives * 0.03) / Math.max(1, size) : 0)) / 10
  );

  const melodyCapacity = effects.includes('Melody grants +25% Capacity');
  const bearInspire = effects.includes('Bear Morph lobs Inspire');
  const melodyInspire = effects.includes('Melody lobs Inspire');
  const tabbyInspire = /Tabby Love lobs \d* ?Inspire/.test(effects) || effects.includes('Scratch lobs Inspire');

  const hasBloomPetals =
    !rawOverride && isBoost && !isEarly && (num(blooms.perMinute) > 0 || options.bloomPetals !== false);
  const bloomPetalPollenMult = hasBloomPetals ? (num(blooms.perMinute) > 0 ? 1.55 : 1.2) : 1.0;
  const bloomPetalUic = hasBloomPetals ? (num(blooms.perMinute) > 0 ? 0.45 : 0.25) : 0.0;

  const colorIc =
    color === 'red'
      ? pct('instantRedConversion')
      : color === 'blue'
        ? pct('instantBlueConversion')
        : color === 'white'
          ? pct('instantWhiteConversion')
          : 0;
  const giftedIc = rawOverride ? 0 : (badgeStats.instantGiftedConversion / 100) * giftedShare;
  const gooConvRate =
    pct('gooConversion') + (assumedEndgamePassives && (color === 'red' || color === 'white') ? 0.08 : 0);
  const baseGooBonus =
    pct('goo') + (gearStats.hpg + comboHpg) / 100 + (assumedEndgamePassives && color === 'white' ? 0.15 : 0);

  // Pollen a second from each source, before boosts and without anything you have to pick up or run to. A token's
  // average is its pollen over the time between two of them.
  const strong = 1 + 0.1 * level; // abilities collect 10% more each level
  const bigger = 1 + 0.1 * (level - 1); // and so does a bee, above level 1
  const own = color ? FLOWER.own : 0.4;
  const any = own + FLOWER.rest;
  const flowersOf = (c) => (c === color ? own : !color ? 0.3 : color === 'white' ? FLOWER.rest : 0);
  const every = (use, attempt, chance) => 1 / tokenInterval([, use, attempt, chance], rate);
  // Bees gather, and some light a flame or blow a bubble while they do.
  const visits = (bee) => 1 / ((BEES[bee]?.[2] ?? 4) + FLIGHT);
  const oneGathers = (bee) => {
    const [c, amount] = BEES[bee] || ['', 10];
    const extra = bee === 'Digital' ? 0.25 * whiteDrives : 0;
    return (
      (amount + extra) *
      bigger *
      (c && c === color ? 1.5 : 1) *
      (bee === 'Tabby' ? 1 + 10 * love : 1) *
      any *
      visits(bee)
    );
  };
  let gathered = ((gearStats.redGather + gearStats.whiteGather) * any) / 6;
  for (const bee of Object.keys(counts)) gathered += oneGathers(bee) * (n(bee) + 0.5 * giftedOf(bee));
  gathered *= 1 + pct('beeGatherPollen') + gearStats.bgp / 100 + pct('giftedBeePollen') * giftedShare;
  const { collect, patches, time, colors } = options.tool || {};
  const measured = (collect * patches) / time;
  const tool = Number.isFinite(measured)
    ? measured * (colors?.[color] || 1)
    : isEarly
      ? 242 // Golden Rake
      : (TOOL[color] ?? 500);
  const steady = gathered + tool * any * (1 + pct('toolPollen')) * times('toolMult');

  const lights = (bee, plain, gifted) => visits(bee) * (plain * n(bee) + (gifted - plain) * giftedOf(bee));
  const darkScythe =
    !rawOverride && color === 'red' && (options.tool?.name ? options.tool.name === 'Dark Scythe' : !isEarly);
  const flame = // lasts 4 seconds, and reaches 13 flowers instead of 9 once a Dark Scythe turns it dark
    { red: 5, blue: 2, white: 3 }[color || 'white'] *
    strong *
    4 *
    (darkScythe ? 13 : 9) *
    any *
    (1 + pct('flamePollen')) *
    times('flameMult') *
    times('flameTimeMult');
  const flames = lights('Fire', 0.35, 0.5) + lights('Demon', 0.65, 0.85);
  const infernos = n('Spicy') * every(30, 5, 1 / 6); // 6 flames, and 2 Fire Bees for a while
  // They are two levels lower, and a gifted Spicy Bee's can be gifted.
  const giftedFire = (n('Spicy') ? giftedOf('Spicy') / n('Spicy') : 0) * (0.1 + 0.01 * level);
  const infernoFlames = 6 + 2 * (15 + level) * visits('Fire') * (0.35 + 0.15 * giftedFire);
  const infernoGathers = 2 * (15 + level) * oneGathers('Fire') * (1 + 0.5 * giftedFire) * (1 - 0.2 / bigger);

  const blueTypes = Object.keys(BEES).filter((bee) => BEES[bee][0] === 'blue' && giftedOf(bee)).length;
  const bubble =
    { red: 4, blue: 8, white: 6 }[color || 'white'] *
    (1 + 0.05 * level) *
    (1 + 0.15 * blueTypes) *
    29 *
    any *
    (1 + pct('bubblePollen') + gearStats.bp / 100) *
    times('bubbleMult');
  const blown = lights('Tadpole', 0.65, 0.85) + lights('Bubble', 0.35, 0.5);
  const frogBubbles = n('Tadpole') * every(50, 10, 1 / 4) * (20 + 2 * level) * 0.5; // (guess) one every 2 seconds

  let bombs = 0,
    bombPollen = 0;
  const bombSync = { red: 0, blue: 0 }; // what a Bomb Sync adds: the white flowers
  for (const [kind, sizes] of Object.entries(BOMBS))
    sizes.forEach((names, big) => {
      const tokens = names.split(' ').reduce((sum, bee) => sum + n(bee), 0) * every(8, 4, 1 / 4);
      const flowers = kind === 'buzz' ? any : flowersOf(kind);
      bombs += tokens;
      const each = tokens * (kind === 'buzz' ? 7 : 10) * strong * (big ? 29 : 13) * times(kind + 'BombMult');
      bombPollen += each * flowers;
      if (kind in bombSync) bombSync[kind] += each * times('bombMult') * (color === 'white' ? own : FLOWER.rest);
    });
  // Fuzz bombs count as buzz bombs, and you catch about half of them (guess).
  const fuzz = n('Fuzzy') * every(20, 10, 1 / 3) * (2 + Math.floor(level / 5)) * 0.5;
  bombs += fuzz;
  bombPollen += fuzz * 7 * strong * 29 * any * times('buzzBombMult');
  bombPollen *= times('bombMult');

  const matching = (c) => Object.keys(BEES).reduce((sum, bee) => sum + (BEES[bee][0] === c ? n(bee) : 0), 0);
  const hops = (c) => matching(c) + (0.1 * matching(c) * (matching(c) - 1)) / 2; // (guess) 10% stronger every hop

  // With both bees in the hive, a token of either sends out both pulses.
  const [crimson, cobalt] = [n('Crimson'), n('Cobalt')];
  const pulses =
    crimson && cobalt
      ? (crimson + cobalt) * (hops('red') + hops('blue'))
      : crimson * hops('red') + cobalt * hops('blue');

  function simulate(scale, hour = 0) {
    // Every token and every kind of luck has a sequence of its own. With one for all, changing a single bee would change
    // the luck of the whole hour, and comparing two hives would mostly compare that.
    const luck = (name) => {
      let seed = num(options.seed, 356) + hour * 7919;
      for (let i = 0; i < name.length; i++) seed = Math.imul(seed ^ name.charCodeAt(i), 16777619);
      // The nth number, for things that happen at a set second.
      return (n) => {
        let x = (seed + Math.imul(n, 1831565813)) | 0;
        x = Math.imul(x ^ (x >>> 15), x | 1);
        x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
        return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
      };
    };
    const series = (name) => {
      const at = luck(name);
      let n = 0;
      return () => at(++n);
    };
    const basePickup = num(build.pickup, isBoost ? 0.9 : mode === 'ai' ? 0.6 : 0.7);
    // How well you run to targets and marks. AI gather is measured from red Revolution reports, the others are guesses.
    const targetHits = isBoost ? 0.95 : mode === 'ai' ? 0.9 : 0.3;
    const inMark = Math.max(0.05, clamp(num(options.markCoverage, isBoost ? 0.8 : mode === 'ai' ? 0.5 : 0.35)));
    const atlBonus = rawOverride ? 1 : 1 + (gearStats.atl + (stats.abilityLifespan || 0)) / 180;
    const lying = effects.includes('x0.5 Ability Token Lifespan') ? 0.5 : 1; // how long tokens stay
    const pickup = 1 - (1 - clamp(basePickup * atlBonus * (scale === 1 ? 1 : scale < 1 ? 0.9 : 1.05))) ** lying;
    // Fitted to how long buffs last in two videos and six macro reports. Twice the time on the ground is two chances.
    const longPickup = 1 - (1 - pickup) ** 2;
    const convMult = (1 + pct('convertRate')) * (1 + pct('convertRateMult')) * times('convertRateMult');
    const throughput = Math.max(0, convert * convMult * scale);

    // The same sources with the tokens you pick up. What depends on a buff is added up every second.
    const abilityPollen = 1 + pct('abilityPollen') + gearStats.bap / 100;
    // The Kindlers light about 1,700 flames in a boost of 42 minutes, by a guide video.
    const kindled = hasBloomPetals && effects.includes('chance to spawn a Flame on the field') ? 0.67 : 0;
    const burning = flames + pickup * infernos * infernoFlames + kindled;
    const popped = pickup * (blown + pickup * frogBubbles);
    // A stack a bomb, gone 5 seconds after the last one.
    const bombCombo = 1 + 0.25 * Math.min(10, Math.exp(5 * pickup * bombs) - 1);
    const bombed = abilityPollen * pickup * bombCombo;
    const base =
      steady +
      popped * bubble +
      abilityPollen *
        pickup *
        (infernos * infernoGathers + bombPollen * bombCombo + pulses * every(12, 6, 1 / 4) * 27 * strong * any);
    // (guess) A beam takes the 45 pollen or so that a flower has left, twice.
    const beams = abilityPollen * pickup * n('Photon') * every(20, 10, 1 / 3) * (25 + 2 * level) * 90 * any;
    const scratches =
      abilityPollen * pickup * n('Tabby') * every(12, 6, 1 / 4) * (7 + level) * 12 * (1 + 10 * love) * any;
    const yields = isBoost && color === 'red' ? RED_BOOST : AS_DESCRIBED;
    const shots =
      yields.shots *
      abilityPollen *
      longPickup *
      n('Precise') *
      every(24, 6, 1 / 4) *
      3 *
      targetHits *
      29 *
      2 *
      preciseAttack *
      strong *
      any;
    // (guess) flowers in a triangle: you can stretch it by standing far from the bee
    const triangle = isBoost ? 80 : mode === 'ai' ? 60 : 40;
    const triangles =
      yields.triangles *
      abilityPollen *
      pickup *
      n('Vector') *
      every(20, 10, 1 / 3) *
      (10 + 2 * level) *
      triangle *
      any;
    // A mark covers about 60 flowers. The marks you miss surge as well.
    const surges =
      yields.surges *
      ((abilityPollen * pickup * giftedOf('Vector') * every(24, 6, 1 / 4) * 7 * strong * 60 * any) / inMark) *
      (1 + pct('markPollen'));
    const windy = 1 + 0.1 * ((level - 1) / 19) ** 2;
    const tornados =
      abilityPollen * longPickup * n('Windy') * every(80, 10, 1 / 3) * Math.floor(3.5 + level / 3) * windy * 49 * any;
    // (guess) A smile token stamps about 15 flowers, and comes every 22 seconds in a corrupted field.
    const smiles =
      (yields.smiles * pickup * 0.5 * n('Digital') * (10 + 0.25 * whiteDrives) * bigger * 1.5 * 15 * any) / 22;
    // Star Saw collects 3 pollen, and half one more per 100 total attack, from 5 flowers 10 times a second. It converts
    // that and as much again from the bag. (guess) The average bee has half of Precise Bee's attack.
    const sawPollen = 50 * (3 + (0.5 * preciseAttack * 0.5 * size) / 100) * any;
    // These stay the same all hour, and looking them up every second is slow.
    const photonGifted = giftedOf('Photon') > 0;
    const tabbyGifted = giftedOf('Tabby') > 0;
    const bombConversion = pct('bombConversion');
    const tornadoSeconds = Array.from({ length: 11 }, (_, haste) =>
      Math.round((haste ? 12 + 0.4 * haste + haste ** 1.4 / 3.2 : 10) * windy)
    );
    const flameHeat = Array.from({ length: 16 }, (_, stacks) => 1 - Math.exp(-0.27 * stacks));
    // What all sources collect this second. Also sets the part of it that converts by itself, and Star Saw's part.
    let converted = 0,
      shotShare = 1, // of the usual number of targets, at the last Target Practice
      sawPart = 0;
    function flow(b, honeySurges, pollenSurges, heat, alwaysCrit, scorching, sawing) {
      if (rawOverride) return 1;
      // More stacks for you don't put more marks in a triangle.
      const marksHere = Math.min(3, b['Pollen Mark']) + Math.min(3, b['Honey Mark']);
      const triangulated = triangles * (1 + 0.5 * marksHere) * (color === 'white' && b['Pollen Mark'] ? 2 : 1);
      const duped = b.Glitch ? fieldDupes * dupedPollen : hiveDupes;
      const beamed = beams * (color === 'white' && photonGifted ? 1.5 : 1);
      const red = shots * shotShare * (1 + 3 * heat);
      const abilities =
        beamed +
        scratches * (tabbyGifted ? alwaysCrit : 1) +
        red +
        triangulated +
        surges * (pollenSurges + honeySurges) +
        tornados * tornadoSeconds[b.Haste];
      const burned =
        yields.flames *
        burning *
        flame *
        (b['Flame Fuel'] ? 1.5 : 1) *
        (1 + granted(b, 'Flame Pollen') / (1 + pct('flamePollen')));
      const sawed = sawing ? sawPollen : 0;
      const stamped = b.Glitch ? smiles : 0;
      const bombsHere =
        bombed * (bombPollen + (b['Red Bomb Sync'] && bombSync.red) + (b['Blue Bomb Sync'] && bombSync.blue));
      const total = base - bombed * bombPollen + bombsHere + burned + abilities * (1 + duped) + stamped + sawed;
      const dark = darkHeat ? Math.min(1, 0.09 + 0.01 * darkHeat) : 0; // converts what red abilities collect
      const direct = (photonGifted ? beamed : 0) + (b['Honey Mark'] ? 0.5 * triangulated : 0) + surges * honeySurges;
      const instantly =
        (direct + dark * red) * (1 + duped) +
        (scorching ? 0.5 * burned : 0) +
        bombConversion * bombsHere +
        stamped / 2 +
        sawed;
      converted = total ? Math.min(1, instantly / total) : 0;
      sawPart = total ? sawed / total : 0;
      return total;
    }

    const events = [];
    const buffs = {};
    const covered = { Inspire: 0 };
    const expires = {};
    const limits = {};
    const marks = {}; // the marks you stand in: when each ends, and how many surges it has had
    for (const [name, max] of [
      ['Precision', 10],
      ['Rage', effects.includes('+1 Max Rage') ? 5 : 4]
    ]) {
      limits[name] = max;
      buffs[name] = covered[name] = 0;
    }
    for (const s of sources) {
      if (s.mark) marks[s.name] = [];
      buffs[s.name] = 0;
      limits[s.name] = s.max;
      if (s.duration) covered[s.name] = 0;
      const { name, interval, duration, mark } = s;
      const long = LONG_TOKENS.has(name);
      const boost = name.endsWith(' Boost');
      for (let i = 0; i < s.count; i++) {
        const at = luck(name + i);
        events.push({ name, interval, duration, mark, long, boost, at, turn: 0, next: at(0) * interval });
      }
    }
    const lasts = Object.fromEntries(sources.map((s) => [s.name, s.duration]));
    const buffNames = Object.keys(buffs);
    // Only the buffs this hive can get are worth following. Target Practice gives three without a bee of their own.
    const canGet = new Set(['Precision', 'Rage', 'Focus', 'Red Boost', 'Haste', ...events.map((e) => e.name)]);
    const followed = buffNames.filter((k) => canGet.has(k));
    const counted = followed.filter((k) => k in covered);
    const lasting = followed.filter((k) => !marks[k]);
    const wait = (random) =>
      (5 / rate + PAUSE) * (1 + Math.floor(Math.log(1 - random()) / Math.log(1 - Math.min(0.5, 0.01 * rate))));
    const gifts = Array.from({ length: explicitGifted }, (_, i) => series('gift' + i));
    const natural = gifts.map(wait);

    let bag = 0,
      balloon = 0,
      honey = 0,
      lost = 0,
      links = 0,
      away = 0,
      home = false,
      onTrip = 0;
    let peak = 1,
      total = 0,
      inspire = 0,
      until = 0,
      boost30 = 0,
      fieldTime = 0,
      groups = 0,
      lobbed = 0;
    let microCd = 0;
    let caught = 0; // shooting stars
    const bloomLuck = series('bloom');
    const [tabbyLuck, coconutLuck, starLuck, youngLuck, inspireLuck, flowerLuck, showerLuck] = [
      'tabby',
      'coconut',
      'star',
      'young',
      'inspire',
      'flower',
      'shower'
    ].map(luck);
    let nextBloom = bloomRate ? (30 * burst) / bloomRate : Infinity;
    const starEnd = {},
      charge = {},
      starTime = {},
      starSize = {};
    const stacked = followed.map(() => 0); // stacks added up over the time in the field
    const grant = (k, end, n = 1) => {
      buffs[k] = Math.min(limits[k], buffs[k] + n);
      expires[k] = end;
    };
    const surging = (k) => {
      let count = 0;
      for (const mark of marks[k]) if (mark.surges < 5) count++;
      return Math.min(3, count);
    };
    // Shooting stars a second, and how many you get to. (guess) They fall fast and anywhere, so most are missed.
    const reach = isBoost ? 0.4 : 0.1;
    const wishes = darkScythe && effects.includes('Dark Flames have a 5% chance') ? 0.05 * burning : 0;
    const triangleStars = effects.includes('in a Triangulate spawns a Shooting Star')
      ? pickup * n('Vector') * every(20, 10, 1 / 3)
      : 0;
    const lionStars = effects.includes('Lion Bees have a 10%') ? 0.1 * n('Lion') * visits('Lion') : 0;
    // (guess) coconuts you catch a second
    const coconuts = cocoCombo ? 0.5 : isBoost && !rawOverride ? 0.05 : 0;
    const coconutStars = effects.includes('Catching a Coconut has a 50%') ? 0.5 * coconuts : 0;
    const melodyStars = +(effects.match(/Melody has a (\d+)% chance to spawn a Shooting Star/)?.[1] ?? 0) / 100;
    const inspireStars = effects.includes('Inspire has a 25% chance to spawn') ? 0.25 : 0;
    // You catch an Inspire in one of four gathers of a Basic Bee, by a video where 25 of them brought 40 in 40 seconds.
    // That was before the lobs became smaller.
    const young = effects.includes('Gifted Basic Bees with Ability Rate Mutations lob Inspire')
      ? 0.19 * visits('Basic') * layout.filter((b) => b.bee === 'Basic' && b.mutation === 'Ability Rate').length
      : 0;
    const inspireSeconds = effects.includes('x0.75 Inspire Duration') ? 3.75 : 5;

    // The parts of each second that don't depend on a buff.
    const lit = rawOverride ? 0 : burning * 4 * times('flameTimeMult');
    const altBubbles = tadEff * 2.2;
    const baseCrit = 0.05 + pct('criticalChance');
    const basePower = 2 + pct('criticalPower') + gearStats.ctp / 100;
    const [superChance, superPower] = [pct('superCritChance'), 2 + pct('superCritPower') + gearStats.scp / 100];
    const altPollination = rawOverride ? 0.45 * (1 - Math.exp(-alt('fuzzy'))) : 1.15 * (1 - Math.exp(-0.9 * fuzzyEff));
    const altBlue = 1.05 * (1 - Math.exp(-0.85 * tadEff));
    const boostName = { red: 'Red Boost', blue: 'Blue Boost', white: 'White Boost' }[color];
    const instantConversion = pct('instantConversion');
    const buoyants = n('Buoyant');
    let darkHeat = 0,
      wasScorching = false;

    // Boost tokens keep counting while a star is out, but the next one waits for the cooldown. Gummy Star only starts
    // counting gumdrops after it.
    // The size of a star, or 0 when it isn't out.
    function star(name, amount, threshold, duration, cooldown, t, growAmount = 0) {
      if (!effStars.has(name)) return 0;
      const ready = !(starEnd[name] - duration + cooldown > t);
      if (ready || name !== 'Gummy Star') charge[name] = (charge[name] || 0) + amount;
      if (ready && charge[name] >= threshold) {
        starEnd[name] = t + duration;
        charge[name] = 0;
        starSize[name] = 1;
      }
      if (!(starEnd[name] > t)) return 0;
      starTime[name] = (starTime[name] || 0) + 1;
      starSize[name] = (starSize[name] || 1) + growAmount;
      return starSize[name];
    }

    for (let t = 0; t < 3600; t++) {
      if (t === 1800) boost30 = honey;
      if (microCd > 0) microCd--;
      const gathering = !home && !away;
      if (t >= until) inspire = 0;
      let gain = 0,
        linked = false,
        boosts = 0,
        marked = 0;
      for (const k of lasting) if (expires[k] <= t) buffs[k] = 0;
      // Every mark runs out by itself, unlike the buffs, where a new token refreshes the whole stack.
      for (const k in marks) {
        if (marks[k].length) marks[k] = marks[k].filter((mark) => mark.end > t);
        buffs[k] = Math.min(limits[k], marks[k].length);
      }
      for (const e of events) {
        if (e.next >= t + 1) continue;
        const turn = ++e.turn * 8; // up to eight numbers a turn
        e.next += e.interval * (0.6 + 0.8 * e.at(turn));
        const roll = e.at(turn + 1);
        if (!gathering || roll >= (linked ? 1 : e.long ? longPickup : pickup)) continue;
        const k = e.name;
        if (k === 'Token Link') {
          links++;
          linked = true;
          continue;
        }
        if (k === 'Target Practice') {
          // Each of the 3 targets you run over gives Focus, the others Red Boost, and all 3 a stack of Precision.
          let hits = 0;
          // The red guide leaves out 1 or 2 targets to refresh Red Boost. (guess) One, when it runs low and Precision doesn't.
          const spare = buffs.Precision === 10 && expires.Precision - t > 10;
          const low = buffs['Red Boost'] < limits['Red Boost'] || expires['Red Boost'] - t < 5;
          const aim = isBoost && color === 'red' && spare && low ? 2 : 3;
          for (let i = 0; i < aim; i++) if (e.at(turn + 2 + i) < targetHits) hits++;
          shotShare = hits / 3 / targetHits;
          if (hits) grant('Focus', t + lasts.Focus, hits);
          if (hits < 3) grant('Red Boost', t + lasts['Red Boost'], 3 - hits);
          else grant('Precision', t + 60);
          boosts += 3 - hits;
          continue;
        }
        if (k === 'Mark Surge') {
          for (const k in marks) for (const mark of marks[k]) if (mark.surges++ < 5) mark.end += 1 + 0.1 * level;
          continue;
        }
        if (e.mark) {
          marked++;
          // It lands anywhere on the field, so you have to be in it.
          if (e.at(turn + 2) < inMark) marks[k].push({ end: t + e.duration, surges: 0 });
          continue;
        }
        grant(k, t + e.duration);
        if (e.boost) boosts++;
        if (k === 'Inferno' && effects.includes('Inferno lobs Rage')) grant('Rage', t + 45);
        if (k === 'Bear Morph' && bearInspire) gain++;
        if (k === 'Melody' && melodyInspire) gain++;
        if (k === 'Melody' && melodyStars && e.at(turn + 2) < melodyStars * reach) caught++;
      }
      if (tabbyInspire && gathering && n('Tabby') && t % 45 === 15 && tabbyLuck(t) < pickup) gain++;

      for (let i = 0; i < natural.length; i++) {
        if (natural[i] < t + 1) {
          natural[i] += 60 / rate + PAUSE + wait(gifts[i]);
          const roll = gifts[i]();
          if (gathering && (linked || roll < pickup)) gain++;
        }
      }
      while (nextBloom < t + 1) {
        nextBloom += (60 * burst) / bloomRate;
        if (gathering) {
          groups++;
          let hits = 0;
          if (burst <= 200) {
            for (let i = 0; i < burst; i++) {
              if (bloomLuck() < collection) hits++;
            }
          } else {
            hits = Math.round(burst * collection);
          }
          gain += hits;
          lobbed += hits;
        }
      }
      gain += caught;
      caught = 0;
      if (gathering && coconuts && coconutLuck(t) < coconuts) grant('Haste', t + lasts.Haste);
      const inTriangles = (marks['Pollen Mark'].length + marks['Honey Mark'].length) / inMark >= 5 ? triangleStars : 0;
      const falling = reach * (wishes + inTriangles + lionStars + coconutStars);
      // (guess) Running to a star takes 5 seconds, in which you miss the others.
      if (gathering && falling && starLuck(t) < falling / (1 + 5 * falling)) caught++;
      if (gathering && young && youngLuck(t) < young) gain++;
      if (gain) {
        inspire = Math.min(50, inspire + gain);
        until = t + inspireSeconds;
        if (inspireStars) for (let i = 0; i < gain; i++) if (inspireLuck(t * 60 + i) < inspireStars * reach) caught++;
      }
      peak = Math.max(peak, 1 + inspire);
      total += 1 + inspire;
      if (inspire) covered.Inspire++;
      for (const k of counted) if (buffs[k]) covered[k]++;

      if (away) {
        away--;
        continue;
      }
      if (home) {
        const atHive = throughput * hiveConvertMult;
        const amount = Math.min(bag, atHive);
        bag -= amount;
        honey += amount * hiveHoneyRate;
        // Bees start on the balloon when the bag is empty.
        const drained = Math.min(balloon, (atHive - amount) * (1 + comboBalloonConvert / 100));
        balloon -= drained;
        const balloonMult = rawOverride ? 1.15 : 1.25;
        honey += drained * hiveHoneyRate * balloonMult;
        if (!bag && !balloon) {
          home = false;
          away = travel;
        }
        continue;
      }

      fieldTime++;
      for (let i = 0; i < stacked.length; i++) stacked[i] += buffs[followed[i]];
      onTrip++;
      const b = buffs;
      // Flowers drop boost tokens too. How many is fitted to how often reports and a video show Scorching Star.
      if (color === 'red' && flowerLuck(t) < 0.08) boosts++;
      // Scorching Star grows while you stand near flames, one stack a second for each flame (guess).
      const scorch = star('Scorching Star', boosts, 30, 45, 60, t, lit);
      const pop = star('Pop Star', boosts, 30, 45, 60, t, rawOverride ? 0 : popped + altBubbles);
      const goo =
        !!b.Goo ||
        scheduledGoo(t, gumdropEff) ||
        (isBoost && !rawOverride && !isEarly && (color === 'white' || color === 'red'));
      const gummy = star(
        'Gummy Star',
        isBoost || gumdropEff ? 1 : 0, // 2% for each gumdrop and always at the 75th: 39 on average, at one a second
        39,
        45,
        60,
        t,
        goo && isBoost ? 1.3 + gumdropEff * 1.2 : goo ? 0.15 : 0
      );
      // Every third stinger. (guess) One every 18 seconds, and only while boosting.
      const saw = star('Star Saw', isBoost || rawOverride ? 1 : 0, 55, 30, 0, t);
      // Its stars fall for a few seconds, and each one you catch is an Inspire.
      const shower = star('Star Shower', boosts + marked, 40, 5, 30, t);
      if (shower && showerLuck(t) < pickup) caught += 2;

      // Every flame a Dark Scythe turns dark adds a stack. Swinging at one keeps it burning, so you only lose them by leaving.
      if (darkScythe) darkHeat = Math.min(100, darkHeat + burning);

      const crit = clamp(baseCrit + 0.03 * b.Focus + (assumedEndgamePassives ? 0.08 : 0));
      const power = Math.max(
        1,
        basePower + b.Melody + granted(b, 'Critical Power') + (assumedEndgamePassives ? 0.5 : 0)
      );
      const hasSuperCrit = !rawOverride;
      const superCritChance = hasSuperCrit
        ? clamp(
            0.02 * b.Precision +
              superChance +
              gearStats.scc / 100 +
              granted(b, 'Super Crit Chance') +
              (isBoost ? 0.06 : 0)
          )
        : 0;
      const superCritPower = hasSuperCrit
        ? Math.max(1.5, (superPower + granted(b, 'Super-Crit Power')) * (1 + 0.05 * darkHeat))
        : 1;
      const critMult = 1 + crit * (power - 1) + crit * superCritChance * (power * superCritPower - power);

      const superPart = 1 + superCritChance * (superCritPower - 1);
      const boostStacks = b[boostName] || 0;
      const synced =
        !rawOverride && (color === 'red' ? b['Red Bomb Sync'] : color === 'blue' ? b['Blue Bomb Sync'] : 0);
      const pollination = rawOverride
        ? 1 + 0.35 * b['Pollen Haze'] + altPollination
        : 1 + 0.45 * b['Pollen Haze'] + altPollination + (isBoost && !isEarly ? 0.3 : 0);

      // Scorching Star goes from x2 to x5 over 250 stacks, and Pop Star from x2 to x4.5 with 1% a bubble.
      const scorchMult = scorch ? (rawOverride ? 0.8 : 1 + 3 * Math.min(1, scorch / 250)) : 0;
      const popMult = pop ? (rawOverride ? 0.8 : 1 + Math.min(2.5, pop / 100)) : 0;
      const gummyMult = gummy
        ? rawOverride
          ? 0.6
          : Math.min(1, gummy / 60) // up to x2
        : 0;

      // Flame Heat doubles red pollen when full. Reports show it at 80 to 84% with ten Spicy Bees.
      const heat = flameHeat[b.Inferno];
      const redMult = rawOverride
        ? 1 + (color === 'red' ? 1 : 0.15) * (heat * attackEfficiency + scorchMult)
        : color === 'red'
          ? (1 + heat) * (1 + scorchMult)
          : 1;
      const blueMult = rawOverride
        ? 1 + (color === 'blue' ? 1 : 0.15) * (altBlue + popMult)
        : color === 'blue'
          ? (1 + altBlue + 0.35 * (auraEff / (1 + auraEff))) * (1 + popMult)
          : 1;
      // A mark surges five times at most.
      const [honeySurges, pollenSurges] = [surging('Honey Mark'), surging('Pollen Mark')];
      const marksMult = 1 + (rawOverride ? 0.12 : 0.5) * b['Pollen Mark'];
      const collected = flow(b, honeySurges, pollenSurges, heat, (power * superPart) / critMult, scorch, saw);

      const raw = Math.max(
        0,
        pollen *
          collected *
          scale *
          (1 + inspire) *
          (1 + b['Baby Love']) *
          (1 + b['Bear Morph']) *
          critMult *
          (1 + 0.2 * boostStacks + (granted(b, 'Pollen of their color') && 0.1 * boostStacks)) *
          (1 + granted(b, 'Pollen')) *
          (1 + (synced ? 0.1 : 0)) *
          (1 + 0.015 * b.Haste) *
          pollination *
          redMult *
          blueMult *
          marksMult *
          (gummy && color === 'white' ? 1 + gummyMult : 1) *
          bloomPetalPollenMult
      );

      const unique = 1 - uniqueLeft * (1 - granted(b, 'Unique Instant Conversion')) * (1 - bloomPetalUic);
      const ordinary = clamp(
        0.1 +
          instantConversion +
          colorIc +
          giftedIc +
          (rawOverride ? 0.04 * n('Photon') + 0.025 * b.Precision : 0) +
          (synced ? 0.1 : 0) +
          (popMult || (gummyMult && color === 'white') ? 0.1 : 0) +
          (goo ? (gooConvRate + (gummyMult ? 0.1 : 0)) * (color === 'white' ? 2.5 : 1.4) : 0),
        1.0
      );
      const instant = ordinary + unique * (1 - ordinary);
      // Super-crits convert by themselves too.
      const superCrits = rawOverride ? 0 : (crit * superCritChance * power * superCritPower) / critMult;
      const direct = raw * (instant + (1 - instant) * (converted + superCrits - converted * superCrits));
      const gooBonusHoney = goo
        ? raw *
          ((color === 'white' ? (isBoost ? 0.5 : 0.22) : 0.13) + baseGooBonus) *
          (gummy ? (rawOverride ? 2 : isBoost ? 2.0 : 1.2) : 1)
        : 0;
      honey += honeyRate * (direct + gooBonusHoney);

      const limit = bagLimit * (melodyCapacity && b.Melody ? 1.25 : 1);
      const balloonShare =
        color === 'blue'
          ? b.Balloon
            ? clamp(0.1 * b.Balloon + 0.02 * buoyants, 0.88)
            : 0
          : clamp(0.06 * b.Balloon, 0.75);
      const floated = Math.min(
        Math.max(0, bagLimit * (color === 'blue' ? 14 : 5) - balloon),
        (raw - direct) * balloonShare
      );
      balloon += floated;
      bag += raw - direct - floated;

      // A conversion link lets one bee convert from the field: 2 for each Honey Mark, and 5 to 30 from Scorching Star. Both
      // speed up converting too. Flame Fuel converts a tenth of what all bees do in one go, about 4 seconds, per flame.
      const sawDrain = rawOverride && saw ? 0.65 * attackEfficiency : 0;
      const fieldLinks = 2 * b['Honey Mark'] + (scorchMult && 5 + Math.min(25, scorch / 10));
      const linkRate = (fieldLinks / Math.max(1, size)) * (1 + 0.25 * b['Honey Mark']) * (1 + scorchMult);
      const fueled = b['Flame Fuel'] ? burning * 4 * 0.1 * (1 + 0.5 * boostStacks) : 0;
      let onField = Math.min(bag, throughput * (sawDrain + fieldShare * (linkRate + fueled)) + raw * sawPart);
      if (wasScorching && !scorch) onField = bag; // the star converts the whole bag when it ends
      wasScorching = scorch > 0;
      bag -= onField;
      honey += onField * honeyRate;

      // During endgame manual boosts, Micro-Converters / Honey Wreath instantly empty a full bag without losing field time
      if (bag >= limit) {
        if (!rawOverride && isBoost && !isEarly && microCd === 0) {
          honey += Math.min(bag, limit) * honeyRate;
          lost += Math.max(0, bag - limit);
          bag = 0;
          microCd = 12;
        } else {
          lost += bag - limit;
          bag = limit;
          if (!staysOut) {
            home = true;
            away = travel;
          }
        }
      } else if (onTrip >= tripSeconds) {
        home = true;
        away = travel;
      }
      if (home) onTrip = darkHeat = 0;
    }

    for (const key of Object.keys(covered)) covered[key] /= 3600;
    for (const key of effStars) {
      if (['Scorching Star', 'Star Saw', 'Gummy Star', 'Pop Star', 'Star Shower'].includes(key)) {
        covered[key] = (starTime[key] || 0) / 3600;
      }
    }
    return {
      hourly: honey,
      boost30,
      uptime: covered,
      stacks: Object.fromEntries(
        buffNames.map((k) => [k, (stacked[followed.indexOf(k)] || 0) / Math.max(1, fieldTime)])
      ),
      linksPerMinute: links / 60,
      peakPollen: peak,
      meanPollen: total / 3600,
      fieldFraction: fieldTime / 3600,
      overflow: lost,
      pendingPollen: bag + balloon,
      bloomGroups: groups,
      bloomInspires: lobbed
    };
  }

  function scheduledGoo(t, helpers) {
    return helpers > 0 && t % 30 < 30 * (1 - Math.exp(-helpers * 0.7));
  }

  // One simulated hour swings several percent on luck, so average options.hours of them.
  function average(scale) {
    const hours = [];
    for (let hour = 0; hour < Math.max(1, num(options.hours, 1)); hour++) hours.push(simulate(scale, hour));
    const mean = (pick) => hours.reduce((sum, h) => sum + pick(h), 0) / hours.length;
    const out = Object.fromEntries(
      Object.keys(hours[0])
        .filter((k) => k !== 'uptime' && k !== 'stacks')
        .map((k) => [k, mean((h) => h[k])])
    );
    for (const kind of ['uptime', 'stacks'])
      out[kind] = Object.fromEntries(Object.keys(hours[0][kind]).map((k) => [k, mean((h) => h[kind][k])]));
    // How far luck moves this average, as a fraction of it: one standard error.
    const variance = mean((h) => (h.hourly - out.hourly) ** 2) / Math.max(1, hours.length - 1);
    out.noise = out.hourly ? Math.sqrt(variance) / out.hourly : 0;
    return out;
  }

  const mid = average(1);
  const scenarios = options.range === false ? [mid.hourly] : [average(0.65).hourly, mid.hourly, average(1.35).hourly];

  const breakdown = {
    mode: isBoost
      ? 'Full boost (4× field, winds, smoothie, extracts, stingers, blooms)'
      : mode === 'ai'
        ? 'AI gather (nectars, blessing, token targeting)'
        : 'Pattern macro (nectars, blessing, bubble bloat)',
    fieldAndBoostMult: Number((fieldMult * boostContextMult * nectarPollenMult).toFixed(2)),
    amuletMult: Number(effectiveAmuletMult.toFixed(2)),
    assumedEndgameAmulets: assumedEndgamePassives,
    beequipMult: Number(gearPollenMult.toFixed(2)),
    beequipConvertMult: Number(gearConvertMult.toFixed(2)),
    digitalDriveMult: Number((1 + fieldDupes * dupedPollen * (hasDigital ? 1 : 0)).toFixed(2)),
    preciseAttackEst: Number(preciseAttack.toFixed(1)),
    honeyPerPollenMult: Number(honeyRate.toFixed(2)),
    bagCapacity: exactCap.fieldCapacity,
    baseCapacity: exactCap.baseCapacity,
    boostFieldCapacity: exactCap.boostFieldCapacity,
    convertPerSec: Math.round(convert)
  };

  return {
    ...mid,
    low: Math.min(...scenarios),
    high: Math.max(...scenarios),
    flowerPower: flower,
    capacityDetail: exactCap,
    breakdown,
    assumptions: [
      rawOverride
        ? 'Custom base override: pollen/s ' +
          base +
          ', field ×' +
          fieldMult +
          ', capacity ' +
          capacity +
          ', convert/s ' +
          convert
        : breakdown.mode +
          ' · Balloon Blessing ×' +
          balloonBlessing +
          ' · Nectars ' +
          Math.round(nectarLevel * 100) +
          '% · Winds ×' +
          winds,
      'Exact bag capacity: ' +
        exactCap.baseCapacity.toLocaleString('en-US') +
        ' base · ' +
        exactCap.fieldCapacity.toLocaleString('en-US') +
        ' in field' +
        (exactCap.buffMult > 1
          ? ' · ' + exactCap.boostFieldCapacity.toLocaleString('en-US') + ' with boost buffs'
          : ''),
      'Beequips ×' +
        breakdown.beequipMult +
        ' pollen · Digital Drives (' +
        totalDrives +
        '/2,000) ×' +
        breakdown.digitalDriveMult,
      assumedEndgamePassives
        ? 'Using baseline endgame passives (' +
          [...effStars].join(' + ') +
          '); add your exact amulets in Account to personalize'
        : 'Using equipped amulets (' +
          amuletList.length +
          ') and passives (' +
          ([...effStars].join(' + ') || 'none') +
          ')',
      flower ? 'Flower Power active at ' + bloomRate + ' blooms/min' : 'Flower Power inactive'
    ]
  };
}
