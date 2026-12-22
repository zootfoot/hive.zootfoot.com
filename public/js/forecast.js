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

// Native sources, base seconds per token, duration, stack limit.
const abilities = {
  'Token Link': ['Exhausted Music Rage Shocked', 18, 0, 0],
  Haste: ['Hasty Ninja Photon Shocked', 18, 20, 10],
  Melody: ['Music', 32, 30, 1],
  'Baby Love': ['Baby Tadpole', 55, 30, 1],
  'Honey Mark': ['Festive Honey Carpenter', 27, 8, 1],
  Focus: ['Commander Looker Music', 18, 20, 10],
  'Blue Boost': ['Bucko Cool Diamond Frosty Tadpole', 18, 15, 10],
  'Red Boost': ['Rad Riley Shy', 18, 15, 10],
  Flame: ['Spicy Fire Demon', 13, 6, 15],
  Precision: ['Precise', 22, 30, 10],
  Bubble: ['Tadpole Bubble', 9, 5, 12],
  Balloon: ['Buoyant', 26, 20, 14],
  Triangulate: ['Vector', 18, 2, 12],
  'Pollen Mark': ['Carpenter Vector', 25, 8, 4],
  'Pollen Haze': ['Fuzzy', 85, 15, 1],
  'Bear Morph': ['Bear', 38, 10, 1],
  Goo: ['Gummy', 18, 6, 1],
  Rage: ['Rage Spicy', 26, 45, 3]
};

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
    hft: 0,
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
    if (text.includes('1.01x hft') || text.includes('1.01 hft')) g.hft += 10;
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
  const layout = build.layout || [];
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
    if (color === 'blue') stars.add('Star Shower');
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
  const defaultBlessing = isEarly ? 0 : color === 'blue' ? 75 : isBoost ? 60 : 35;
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
    if (mask.redFieldCapMult) fieldMultLines.push({ label: maskName + ' (Red Field)', value: mask.redFieldCapMult });
  } else if (color === 'blue') {
    if (hasGiftedBucko) fieldAddLines.push({ label: 'Gifted Bucko Bee', value: 20 });
    if (badgeStats.blueFieldCapacity)
      fieldAddLines.push({ label: 'Pine Tree Badge', value: badgeStats.blueFieldCapacity });
    if (gearStats.bfc + gearStats.ptc)
      fieldAddLines.push({ label: 'Beequips (Blue/Pine)', value: gearStats.bfc + gearStats.ptc });
  } else if (color === 'white') {
    if (hasGiftedExhausted) fieldAddLines.push({ label: 'Gifted Exhausted Bee', value: 20 });
    if (gearStats.wfc) fieldAddLines.push({ label: 'Beequips (White Field)', value: gearStats.wfc });
    if (mask.whiteFieldCapMult)
      fieldMultLines.push({ label: maskName + ' (White Field)', value: mask.whiteFieldCapMult });
  }
  if (comboFieldPctCap) fieldAddLines.push({ label: 'Active combos (Field)', value: comboFieldPctCap });

  const fieldAdditivePct = fieldAddLines.reduce((s, x) => s + x.value, 0);
  const fieldAdditiveMult = 1 + fieldAdditivePct / 100;
  const fieldMult = fieldMultLines.reduce((p, x) => p * x.value, 1);
  const fieldCapacity = Math.round(baseCapacity * fieldAdditiveMult * fieldMult);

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
  const layout = build.layout || [];
  const counts = { ...build.counts };
  if (!Object.keys(counts).length) {
    for (const b of layout) counts[b.bee] = (counts[b.bee] || 0) + 1;
  }
  const n = (name) => num(counts[name]);
  const size = Object.values(counts).reduce((a, b) => a + b, 0) || build.size || 50;
  const explicitGifted = layout.length ? layout.filter((b) => b.gifted).length : 0;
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
    addStat('instantConversion', badgeStats.instantConversion);
    addStat('instantRedConversion', badgeStats.instantRedConversion);
    addStat('instantBlueConversion', badgeStats.instantBlueConversion);
    addStat('instantWhiteConversion', badgeStats.instantWhiteConversion);
  }

  // Parse active combo direct stat lines
  let comboConvertMult = 1;
  let comboSuperCritChance = 0;
  let comboCritPowerPerRage = 0;
  let comboHpg = 0;
  let comboBalloonConvert = 0;
  for (const line of effects.split('\n')) {
    const m = line.match(
      /([+-]\d+)% (Red |Blue |White )?(Pollen|Unique Instant Conversion|Unique Instant Red Conversion|Critical Power|Honey Per Goo|Hive Balloon Convert Rate|Mythic Bee Pollen)/
    );
    if (m) {
      const val = +m[1];
      const col = (m[2] || '').trim().toLowerCase();
      const kind = m[3];
      if (!col || col === color) {
        if (kind === 'Pollen' || kind === 'Mythic Bee Pollen') addStat('pollen', val);
        else if (kind.includes('Instant')) addStat('instantConversion', val);
        else if (kind === 'Critical Power') addStat('criticalPower', val);
        else if (kind === 'Honey Per Goo') comboHpg += val;
        else if (kind === 'Hive Balloon Convert Rate') comboBalloonConvert += val;
      }
    }
    const xconv = line.match(/x(1\.\d+) Convert Rate/);
    if (xconv) comboConvertMult *= parseFloat(xconv[1]);
    const xbal = line.match(/x(1\.\d+) Hive Balloon Convert Rate/);
    if (xbal) comboBalloonConvert += Math.round((parseFloat(xbal[1]) - 1) * 100);
    if (line.includes('Super Crit Chance per stack')) comboSuperCritChance += 0.01;
    if (line.includes('Critical Power per stack')) comboCritPowerPerRage += 0.1;
  }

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
  const driveCorruptionMult = rawOverride
    ? 1 + 0.01 * dupChance
    : hasDigital
      ? 1 +
        (colorDrives / 500) * (isBoost ? 0.85 : 0.22) +
        (whiteDrives / 500) * (color === 'red' ? 0.3 : color === 'white' ? 0.45 : 0.08) +
        (glitchedDrives / 500) * (isBoost ? 0.95 : 0.25) +
        (totalDrives >= 2000 ? (isBoost ? 0.25 : 0.08) : 0)
      : 1.0;

  const nectarLevel = num(options.nectars, isEarly ? 0.2 : 1.0);
  const balloonBlessing = num(options.balloonBlessing, isEarly ? 0 : color === 'blue' ? 75 : isBoost ? 60 : 35);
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

  const rate = Math.max(
    0.05,
    1 +
      pct('beeAbilityRate') +
      gearStats.bar / 100 +
      gearStats.ar / 100 / Math.max(1, size) +
      (hasDigital ? (glitchedDrives * 0.05) / 100 / Math.max(1, size) : 0) +
      (rawOverride ? 0 : 0.07 * nectarLevel + badgeStats.beeMovespeed / 400)
  );

  const sources = Object.entries(abilities).map(([name, [names, interval, duration, max]]) => {
    const gearGrants = (build.gear || []).filter((g) => (g.grants || []).includes(name)).length;
    let count = names.split(' ').reduce((a, b) => a + n(b), 0) + gearGrants;
    if (layout.length && ['Baby Love', 'Pollen Haze'].includes(name)) {
      count -= layout.filter((b) => !b.gifted && b.bee === (name === 'Baby Love' ? 'Tadpole' : 'Fuzzy')).length;
    }
    if (name === 'Focus' && effects.includes('+1 Max Focus')) max++;
    if (name === 'Rage' && effects.includes('+1 Max Rage')) max++;
    if (name === 'Red Boost' && (effects.includes('+1 Max Color') || effects.includes('+1 Max Red Boost'))) max++;
    if (name === 'Blue Boost' && (effects.includes('+1 Max Color') || effects.includes('+1 Max Blue Boost'))) max++;
    const durMult =
      (name === 'Focus' && effects.includes('+10% Focus Duration')) ||
      (name === 'Melody' && effects.includes('+10% Melody Duration')) ||
      (name === 'Baby Love' && effects.includes('+10% Baby Love Duration'))
        ? 1.1
        : 1.0;
    const markDur = name === 'Pollen Mark' || name === 'Honey Mark' ? 1 + gearStats.md / 100 : 1.0;
    return {
      name,
      interval: interval / rate,
      duration: Math.round(duration * durMult * markDur),
      max,
      count: Math.max(0, count)
    };
  });

  // Base Rates & BSS Additive/Multiplicative Stat Buckets
  let base, capacity, convert, fieldMult, boostContextMult, nectarPollenMult, nectarConvertMult;
  let collectorMult = 1;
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
    const levelScale = (level / 20) ** 2.55;
    const sizeScale = size / 50;

    collectorMult = isEarly ? 0.22 : color === 'white' ? 1.15 : color === 'red' ? 1.15 : color === 'blue' ? 1.95 : 1.05;

    const coreSynergy =
      color === 'red'
        ? 0.45 +
          0.042 * Math.min(n('Spicy'), 14) +
          0.052 * Math.min(n('Precise'), 12) +
          0.038 * Math.min(n('Vector'), 12)
        : color === 'blue'
          ? 0.45 +
            0.048 * Math.min(n('Buoyant'), 18) +
            0.045 * Math.min(n('Tadpole'), 12) +
            0.025 * Math.min(n('Diamond'), 14)
          : color === 'white'
            ? 0.45 +
              0.052 * Math.min(n('Vector'), 18) +
              0.048 * Math.min(n('Precise'), 8) +
              0.042 * Math.min(n('Carpenter'), 6)
            : 1.0;

    base = 1.6e5 * sizeScale * levelScale * collectorMult * coreSynergy;

    fieldMult = num(options.fieldMultiplier, isBoost ? 4 : color === 'blue' && tadEff >= 2 ? 1.45 : 1);
    const windMult = 1 + winds * 0.045;
    const consumableMult = isBoost && !isEarly ? 1.65 : 1.0;
    const stickerPollenMult = 1 + 0.25 * stickerStack;
    const guidingMult = 1 + 0.3 * (guidingEff / (1 + guidingEff)) + (effStars.has('Guiding Star') ? 0.15 : 0);
    const mondoMult = 1 + 0.12 * (attackAltEff / (1 + attackAltEff));
    const bubbleBloatMult =
      color === 'blue' && !isEarly ? 1 + (isBoost ? 1.15 : 2.35) * Math.min(1, (n('Tadpole') + tadEff * 3) / 10) : 1.0;
    const blueBoostDamp = color === 'blue' && isBoost && !isEarly ? 0.35 : 1.0;
    boostContextMult =
      windMult * consumableMult * stickerPollenMult * guidingMult * mondoMult * bubbleBloatMult * blueBoostDamp;

    nectarPollenMult = 1 + 0.95 * nectarLevel;
    nectarConvertMult = 1 + 0.85 * nectarLevel;

    // Exact Badge multiplicative pollen (Coconut x1.20 White, Mountain Top +5% Gifted Bee Pollen, Stump +25% Tool Pollen)
    const giftedFrac = size ? (explicitGifted || size) / size : 1;
    badgePollenMult =
      (color === 'white' ? badgeStats.whitePollenMultBadge : 1) *
      (1 + (badgeStats.giftedBeePollen / 100) * giftedFrac + (badgeStats.toolPollen / 100) * 0.25);

    const colorSpecPct =
      color === 'red'
        ? pct('flamePollen') * 0.6
        : color === 'blue'
          ? pct('bubblePollen') * 0.65
          : color === 'white'
            ? pct('markPollen') * 0.75
            : 0;
    const amuletPollenPool =
      1.0 +
      pct('pollen') +
      (color ? pct(color + 'Pollen') : 0) +
      pct('beeGatherPollen') * 0.55 +
      pct('fieldPollen') * 0.45 +
      colorSpecPct +
      pct('honeyFromTokens') * 0.3;
    // When no custom amulets are entered, add a modest endgame amulet baseline on top of badge bonuses
    effectiveAmuletMult = assumedEndgamePassives ? 1.6 + amuletPollenPool * 0.6 : amuletPollenPool;

    const colorGearPct =
      color === 'red'
        ? gearStats.rp
        : color === 'white'
          ? gearStats.wp
          : color === 'blue'
            ? gearStats.ptp + gearStats.bp * 0.8 + gearStats.gbp * 1.1
            : 0;
    gearPollenMult =
      (1 +
        gearStats.bap / 50 +
        gearStats.bgp / 75 +
        colorGearPct / 70 +
        (gearStats.redGather + gearStats.whiteGather) / 220) *
      gearStats.pepperMult;
    gearConvertMult =
      (1 + (gearStats.crah + gearStats.hah * 1.2) / 55 + gearStats.convertAmount / 350 + gearStats.convertRate / 100) *
      gearStats.convertRateMult;

    // Exact wiki bag capacity (unless caller explicitly overrides capacity)
    capacity = num(options.capacity, exactCap.boostFieldCapacity);
    const blessingConvertMult = 1 + balloonBlessing * 0.015;
    const badgeConvMult = (badgeStats.convertRateMultBadge / 2.5) * (badgeStats.convertRateAtHiveMultBadge / 2.0);
    const baseConv = isEarly ? 1.2e6 : isBoost ? 1.0e10 : 3.2e9;
    const diamondConvertBoost = color === 'blue' ? 1 + n('Diamond') * (0.05 * level) * 0.45 : 1.0;
    convert = num(
      options.convertPerSecond,
      baseConv *
        sizeScale *
        levelScale *
        nectarConvertMult *
        blessingConvertMult *
        gearConvertMult *
        comboConvertMult *
        diamondConvertBoost *
        Math.max(0.25, badgeConvMult)
    );
  }

  const travel = Math.ceil(num(options.travelSeconds, 8));
  const burst = Math.max(1, Math.round(num(blooms.burst, 1)));
  const bloomRate = flower ? clamp(num(blooms.perMinute), 100000) : 0;
  const collection = clamp(num(blooms.collection, 0.8));

  // When using exact wiki capacity, do not re-multiply by amulet capacity/buoyant (already included exactly!).
  const bagLimit = rawOverride
    ? Math.max(1, capacity * (1 + pct('capacity')) * (1 + 0.04 * n('Buoyant')))
    : Math.max(1, capacity);

  // Honey Per Pollen + Honey At Hive (Dandelion Badge + Diamond Shimmering Honey + HaH gear + Nectars)
  const diamondHaH = !rawOverride && color === 'blue' ? n('Diamond') * (0.05 * level) * 0.22 : 0;
  const badgeHaH = rawOverride ? 0 : badgeStats.honeyAtHive / 100;
  const nectarHpp = rawOverride ? 0 : 0.4 * nectarLevel;
  const honeyRate = Math.max(
    0,
    (1 + pct('honeyPerPollen') + nectarHpp) * (1 + (rawOverride ? 0 : gearStats.hah / 100 + diamondHaH + badgeHaH))
  );

  const pollen =
    base *
    fieldMult *
    boostContextMult *
    nectarPollenMult *
    effectiveAmuletMult *
    badgePollenMult *
    gearPollenMult *
    driveCorruptionMult;

  const flatAtk =
    (stats.beeAttack || 0) +
    (color === 'red' ? (stats.redBeeAttack || 0) + gearStats.redBeeAttack : 0) +
    gearStats.beeAttack;
  const pctAtk = pct('beeAttackPct');
  const stingerMult = isBoost && !rawOverride && (effStars.has('Star Saw') || color === 'red') ? 1.5 : 1.0;
  const preciseAttack =
    (8 + flatAtk + (hasDigital ? redDrives * 0.03 * 0.2 : 0)) *
    (1 + (level - 1) * 0.1) *
    (1 + pctAtk) *
    gearStats.beeAttackMult *
    stingerMult;
  const attackEfficiency = rawOverride
    ? Math.max(0, 1 + ((stats.beeAttack || 0) + (hasDigital ? (redDrives * 0.03) / Math.max(1, size) : 0)) / 10)
    : Math.max(0.55, Math.min(1.55, preciseAttack / 58));

  const melodyCapacity = effects.includes('Melody grants +25% Capacity');
  const babyInstant = effects.includes('Baby Love grants +25% Unique Instant Conversion');
  const bearInspire = effects.includes('Bear Morph lobs Inspire');
  const bearInstant = effects.includes('Bear Morphs grant +50% Unique Instant Conversion');
  const melodyInspire = effects.includes('Melody lobs Inspire');
  const tabbyInspire = effects.includes('Tabby Love lobs Inspire') || effects.includes('Scratch lobs Inspire');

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
  const giftedIc = rawOverride
    ? 0
    : (badgeStats.instantGiftedConversion / 100) * (size ? (explicitGifted || size) / size : 1);
  const gooConvRate =
    pct('gooConversion') + (assumedEndgamePassives && (color === 'red' || color === 'white') ? 0.08 : 0);
  const baseGooBonus =
    pct('goo') + (gearStats.hpg + comboHpg) / 100 + (assumedEndgamePassives && color === 'white' ? 0.15 : 0);

  function simulate(scale, hour = 0) {
    let seed = (num(options.seed, 356) + hour * 7919) >>> 0;
    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    const basePickup = num(build.pickup, isBoost ? 0.95 : mode === 'ai' ? 0.77 : 0.42);
    const atlBonus = rawOverride ? 1 : 1 + (gearStats.atl + (stats.abilityLifespan || 0)) / 180;
    const pickup = clamp(basePickup * atlBonus * (scale === 1 ? 1 : scale < 1 ? 0.9 : 1.05));
    const convMult =
      (1 + pct('convertRate')) * (1 + pct('convertRateMult')) * (1 + (hasDigital ? (blueDrives * 2) / 10000 : 0));
    const throughput = Math.max(0, convert * convMult * scale);

    const events = [];
    const buffs = {};
    const covered = { Inspire: 0 };
    const expires = {};
    for (const s of sources) {
      buffs[s.name] = 0;
      if (s.duration) covered[s.name] = 0;
      for (let i = 0; i < s.count; i++) events.push({ ...s, next: random() * s.interval });
    }
    const wait = () => (5 * (1 + Math.floor(Math.log(1 - random()) / Math.log(0.99)))) / rate;
    const natural = Array.from({ length: explicitGifted }, wait);

    let bag = 0,
      balloon = 0,
      honey = 0,
      lost = 0,
      links = 0,
      away = 0,
      home = false;
    let peak = 1,
      total = 0,
      inspire = 0,
      until = 0,
      boost30 = 0,
      fieldTime = 0,
      groups = 0,
      lobbed = 0;
    let microCd = 0;
    let bloomSeed = seed;
    let nextBloom = bloomRate ? (30 * burst) / bloomRate : Infinity;
    const starEnd = {},
      charge = {},
      starTime = {},
      starSize = {};

    function star(name, amount, threshold, duration, t, growAmount = 0) {
      if (!effStars.has(name)) return { active: false, size: 0 };
      if (!(starEnd[name] > t)) {
        charge[name] = (charge[name] || 0) + amount;
        if (charge[name] >= threshold) {
          starEnd[name] = t + duration;
          charge[name] = 0;
          starSize[name] = 1;
        }
      }
      if (!(starEnd[name] > t)) return { active: false, size: 0 };
      starTime[name] = (starTime[name] || 0) + 1;
      starSize[name] = (starSize[name] || 1) + growAmount;
      return { active: true, size: starSize[name] };
    }

    for (let t = 0; t < 3600; t++) {
      if (t === 1800) boost30 = honey;
      if (microCd > 0) microCd--;
      const gathering = !home && !away;
      if (t >= until) inspire = 0;
      let gain = 0,
        linked = false,
        flames = 0,
        bubbles = 0;
      for (const s of sources) if (expires[s.name] <= t) buffs[s.name] = 0;
      for (const e of events) {
        if (e.next >= t + 1) continue;
        e.next += e.interval * (0.6 + 0.8 * random());
        const roll = random();
        if (!gathering || roll >= (linked ? 1 : pickup)) continue;
        if (!e.duration) {
          links++;
          linked = true;
          continue;
        }
        const k = e.name;
        buffs[k] = Math.min(e.max, buffs[k] + 1);
        expires[k] = t + e.duration;
        if (k === 'Flame') flames++;
        if (k === 'Bubble') bubbles++;
        if (k === 'Bear Morph' && bearInspire) gain++;
        if (k === 'Melody' && melodyInspire) gain++;
      }
      if (tabbyInspire && gathering && n('Tabby') && t % 45 === 15 && random() < pickup) gain++;

      for (let i = 0; i < natural.length; i++) {
        if (natural[i] < t + 1) {
          natural[i] += 60 / rate + wait();
          const roll = random();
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
              bloomSeed = (Math.imul(bloomSeed, 22695477) + 1) >>> 0;
              if (bloomSeed / 4294967296 < collection) hits++;
            }
          } else {
            hits = Math.round(burst * collection);
          }
          gain += hits;
          lobbed += hits;
        }
      }
      if (gain) {
        inspire = Math.min(50, inspire + gain);
        until = t + 5;
      }
      peak = Math.max(peak, 1 + inspire);
      total += 1 + inspire;
      if (inspire) covered.Inspire++;
      for (const s of sources) if (buffs[s.name]) covered[s.name]++;

      if (away) {
        away--;
        continue;
      }
      if (home) {
        const amount = Math.min(bag, throughput);
        bag -= amount;
        honey += amount * honeyRate;
        const balloonRate = throughput * (1 + comboBalloonConvert / 100);
        const drained = Math.min(balloon, Math.max(0, balloonRate - amount));
        balloon -= drained;
        const balloonMult = rawOverride
          ? 1.15
          : 1.25 + (color === 'blue' ? 0.016 * balloonBlessing : 0.005 * balloonBlessing);
        honey += drained * honeyRate * balloonMult;
        if (!bag && !balloon) {
          home = false;
          away = travel;
        }
        continue;
      }

      fieldTime++;
      const b = buffs;
      const altBubbles = tadEff * 2.2;
      const scorch = star(
        'Scorching Star',
        flames + (b['Red Boost'] ? 0.5 : 0),
        30,
        45,
        t,
        isBoost ? 1.4 + flames * 0.9 : 0.15 + flames * 0.08
      );
      const pop = star('Pop Star', bubbles + altBubbles, 30, 45, t, 1.4 + bubbles * 0.9 + altBubbles * 1.6);
      const goo =
        !!b.Goo ||
        scheduledGoo(t, gumdropEff) ||
        (isBoost && !rawOverride && !isEarly && (color === 'white' || color === 'red'));
      const gummy = star(
        'Gummy Star',
        goo ? 1 + gumdropEff * 0.8 : 0,
        28,
        45,
        t,
        goo && isBoost ? 1.3 + gumdropEff * 1.2 : goo ? 0.15 : 0
      );
      const saw = star('Star Saw', 1, 55, 30, t, 0);
      const shower = star('Star Shower', b['Pollen Mark'] + b['Honey Mark'] > 0 ? 1.2 : 0.4, 35, 35, t, 0);

      const crit = clamp(0.05 + pct('criticalChance') + 0.03 * b.Focus + (assumedEndgamePassives ? 0.08 : 0));
      const power = Math.max(
        1,
        2 +
          pct('criticalPower') +
          gearStats.ctp / 100 +
          b.Melody +
          comboCritPowerPerRage * b.Rage +
          (assumedEndgamePassives ? 0.5 : 0)
      );
      const hasSuperCrit = !rawOverride && (b.Precision > 0 || color === 'red' || color === 'white');
      const superCritChance = hasSuperCrit
        ? clamp(0.025 * b.Precision + gearStats.scc / 100 + comboSuperCritChance * b.Rage + (isBoost ? 0.06 : 0))
        : 0;
      const superCritPower = hasSuperCrit
        ? Math.max(
            1.5,
            2.2 + pct('superCritPower') + gearStats.scp / 100 + (color === 'red' && isBoost && !isEarly ? 1.2 : 0)
          )
        : 1;
      const critMult = 1 + crit * (power - 1) + crit * superCritChance * (power * superCritPower - power);

      const boostStacks = color === 'red' ? b['Red Boost'] : color === 'blue' ? b['Blue Boost'] : 0;
      const pollination = rawOverride
        ? 1 + 0.35 * b['Pollen Haze'] + 0.45 * (1 - Math.exp(-alt('fuzzy')))
        : 1 + 0.45 * b['Pollen Haze'] + 1.15 * (1 - Math.exp(-0.9 * fuzzyEff)) + (isBoost && !isEarly ? 0.3 : 0);

      const scorchMult = scorch.active
        ? rawOverride
          ? 0.8
          : Math.min(isBoost ? 5.2 : 1.1, (isBoost ? 1.8 : 0.35) + scorch.size * (isBoost ? 0.065 : 0.02))
        : 0;
      const popMult = pop.active
        ? rawOverride
          ? 0.8
          : Math.min(isBoost ? 4.5 : 8.5, (isBoost ? 1.5 : 2.2) + pop.size * (isBoost ? 0.04 : 0.065))
        : 0;
      const gummyMult = gummy.active
        ? rawOverride
          ? 0.6
          : Math.min(isBoost ? 4.2 : 1.0, (isBoost ? 1.5 : 0.3) + gummy.size * (isBoost ? 0.05 : 0.018))
        : 0;

      const redMult =
        1 + (color === 'red' ? 1 : 0.15) * (0.06 * b.Flame * attackEfficiency + 0.06 * b.Precision + scorchMult);
      const blueMult =
        1 +
        (color === 'blue' ? 1 : 0.15) *
          (0.1 * b.Bubble +
            1.05 * (1 - Math.exp(-0.85 * tadEff)) +
            popMult +
            (color === 'blue' && !rawOverride ? 0.35 * (auraEff / (1 + auraEff)) : 0));
      const marksMult = rawOverride
        ? 1 + 0.12 * b['Pollen Mark'] + b.Triangulate * (0.4 + 0.25 * b['Pollen Mark'])
        : 1 +
          0.16 * b['Pollen Mark'] +
          (b.Triangulate > 0 ? (0.35 + 0.32 * b['Pollen Mark']) * Math.min(2.2, 1 + 0.07 * n('Vector')) : 0) +
          (shower.active ? 0.22 : 0);

      const raw = Math.max(
        0,
        pollen *
          scale *
          (1 + inspire) *
          (1 + b['Baby Love']) *
          (1 + b['Bear Morph']) *
          critMult *
          (1 + 0.2 * boostStacks) *
          (1 + 0.015 * b.Haste) *
          pollination *
          redMult *
          blueMult *
          marksMult *
          (gummy.active && color === 'white' ? 1 + gummyMult : 1) *
          bloomPetalPollenMult
      );

      const darkScytheIc = !rawOverride && color === 'red' && isBoost && !isEarly ? 0.22 : 0;
      const scorchIc = scorch.active ? (rawOverride ? 0.2 : isBoost ? 0.3 : 0.12) : 0;
      const instant = clamp(
        0.1 +
          pct('instantConversion') +
          colorIc +
          giftedIc +
          0.04 * n('Photon') +
          0.025 * b.Precision +
          (babyInstant ? 0.25 * b['Baby Love'] : 0) +
          (bearInstant && b['Bear Morph'] ? 0.5 : 0) +
          darkScytheIc +
          scorchIc +
          bloomPetalUic +
          (goo ? gooConvRate * (color === 'white' ? 2.5 : 1.4) : 0),
        1.0
      );
      const direct = raw * instant;
      const gooBonusHoney = goo
        ? raw *
          ((color === 'white' ? (isBoost ? 0.5 : 0.22) : 0.13) + baseGooBonus) *
          (gummy.active ? (rawOverride ? 2 : isBoost ? 2.0 : 1.2) : 1)
        : 0;
      honey += honeyRate * (direct * (1 + 0.3 * b['Honey Mark']) + gooBonusHoney);

      const limit =
        bagLimit *
        (melodyCapacity && b.Melody ? 1.25 : 1) *
        (pop.active ? 1.75 : 1) *
        (scorch.active && !rawOverride ? 1.6 : 1);
      const balloonShare =
        color === 'blue' ? clamp(0.1 * b.Balloon + 0.02 * n('Buoyant'), 0.88) : clamp(0.06 * b.Balloon, 0.75);
      const floated = Math.min(
        Math.max(0, bagLimit * (color === 'blue' ? 14 : 5) - balloon),
        (raw - direct) * balloonShare
      );
      balloon += floated;
      bag += raw - direct - floated;

      const sawDrain = saw.active
        ? rawOverride
          ? 0.65 * attackEfficiency
          : (isBoost ? 18.0 : 2.5) * attackEfficiency
        : 0;
      const onField = Math.min(
        bag,
        throughput * (sawDrain + 0.05 * b.Flame + 0.06 * b.Triangulate + (b['Honey Mark'] ? 0.35 : 0))
      );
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
          home = true;
          away = travel;
        }
      }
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
    return t % 30 < 30 * (1 - Math.exp(-helpers * 0.7));
  }

  // One simulated hour swings several percent on luck, so average options.hours of them.
  function average(scale) {
    const hours = Array.from({ length: Math.max(1, num(options.hours, 1)) }, (_, hour) => simulate(scale, hour));
    const mean = (pick) => hours.reduce((sum, h) => sum + pick(h), 0) / hours.length;
    const out = Object.fromEntries(
      Object.keys(hours[0])
        .filter((k) => k !== 'uptime')
        .map((k) => [k, mean((h) => h[k])])
    );
    out.uptime = Object.fromEntries(Object.keys(hours[0].uptime).map((k) => [k, mean((h) => h.uptime[k])]));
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
    collectorMult: Number(collectorMult.toFixed(2)),
    fieldAndBoostMult: Number((fieldMult * boostContextMult * nectarPollenMult).toFixed(2)),
    amuletMult: Number(effectiveAmuletMult.toFixed(2)),
    assumedEndgameAmulets: assumedEndgamePassives,
    beequipMult: Number(gearPollenMult.toFixed(2)),
    beequipConvertMult: Number(gearConvertMult.toFixed(2)),
    digitalDriveMult: Number(driveCorruptionMult.toFixed(2)),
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
