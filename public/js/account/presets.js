// The stats, slots and starter accounts the account editor offers.
const METALS = ['Bronze', 'Silver', 'Gold', 'Diamond'];
export const AMULETS = {
  Star: [...METALS, 'Supreme'],
  Moon: ['Standard'],
  Ant: [...METALS, 'Supreme'],
  'Stick Bug': METALS,
  'King Beetle': ['Standard'],
  Shell: [...METALS, 'Supreme'],
  Cog: [...METALS, 'Supreme']
};
export const STAR_TIER_CAP = { Bronze: 1.25, Silver: 1.5, Gold: 1.75, Diamond: 2, Supreme: 2.5 };
export const PASSIVES = ['Scorching Star', 'Star Saw', 'Gummy Star', 'Pop Star', 'Guiding Star', 'Star Shower'];
export const STATS = {
  pollen: '% Pollen',
  redPollen: '% Red Pollen',
  bluePollen: '% Blue Pollen',
  whitePollen: '% White Pollen',
  beeAbilityRate: '% Bee Ability Rate',
  capacity: '% Capacity',
  flatCapacity: 'Capacity',
  convertRate: '% Convert Rate',
  convertRateMult: '% Convert Rate (multiplier)',
  criticalChance: '% Critical Chance',
  criticalPower: '% Critical Power',
  superCritPower: '% Super-Crit Power',
  instantConversion: '% Instant Conversion',
  instantRedConversion: '% Instant Red Conversion',
  instantBlueConversion: '% Instant Blue Conversion',
  instantWhiteConversion: '% Instant White Conversion',
  honeyPerPollen: '% Honey Per Pollen',
  beeGatherPollen: '% Bee Gather Pollen',
  flamePollen: '% Flame Pollen',
  bubblePollen: '% Bubble Pollen',
  markPollen: '% Mark Pollen',
  goo: '% Goo',
  gooConversion: '% Goo Conversion',
  honeyFromTokens: '% Honey From Tokens',
  beeAttack: 'Bee Attack',
  beeAttackPct: '% Bee Attack',
  redBeeAttack: 'Red Bee Attack',
  blueBeeAttack: 'Blue Bee Attack',
  abilityLifespan: '% Ability Token Lifespan',
  fieldPollen: '% Field Pollen',
  playerMovespeed: 'Player Movespeed'
};
export const ALTS = { fuzzy: 'Fuzzy', tadpole: 'Tadpole', guiding: 'Guiding', hybrid: 'Hybrid', attack: 'Attack' };
export const SLOTS = [
  ['bag', 'Bag', 'bags'],
  ['hat', 'Hat', 'hat'],
  ['belt', 'Belt', 'belt'],
  ['boots', 'Boots', 'boots'],
  ['guardLeft', 'Left guard', 'guard'],
  ['guardRight', 'Right guard', 'guard']
];
const noAlts = Object.fromEntries(Object.keys(ALTS).map((k) => [k, 0]));
export const PRESETS = {
  red: {
    label: 'Red',
    tool: 'Dark Scythe',
    gear: {
      bag: 'Coconut Canister',
      hat: 'Demon Mask',
      belt: 'Coconut Belt',
      boots: 'Gummy Boots',
      guardLeft: 'Crimson Guard',
      guardRight: 'Cobalt Guard'
    },
    amulets: [
      {
        type: 'Star',
        tier: 'Supreme',
        passives: ['Scorching Star', 'Star Saw'],
        stats: { redPollen: 70, pollen: 20, criticalChance: 7, instantConversion: 12, beeGatherPollen: 70 }
      },
      {
        type: 'Ant',
        tier: 'Supreme',
        passives: [],
        stats: { criticalPower: 50, criticalChance: 3, redPollen: 30, beeAttack: 1 }
      },
      {
        type: 'Stick Bug',
        tier: 'Diamond',
        passives: [],
        stats: { redPollen: 30, beeAttackPct: 10, redBeeAttack: 2, beeAttack: 1 }
      },
      { type: 'Moon', tier: 'Standard', passives: [], stats: { flatCapacity: 250000, honeyPerPollen: 8 } },
      { type: 'King Beetle', tier: 'Standard', passives: [], stats: { convertRate: 100, beeAttack: 1 } },
      { type: 'Shell', tier: 'Supreme', passives: [], stats: { goo: 15, gooConversion: 10, pollen: 5 } },
      {
        type: 'Cog',
        tier: 'Supreme',
        passives: [],
        stats: { redPollen: 30, flamePollen: 30, superCritPower: 25, instantRedConversion: 5, beeAttackPct: 15 }
      }
    ],
    alts: { ...noAlts, fuzzy: 2 }
  },
  blue: {
    label: 'Blue',
    tool: 'Tide Popper',
    gear: {
      bag: 'Coconut Canister',
      hat: 'Diamond Mask',
      belt: 'Coconut Belt',
      boots: 'Gummy Boots',
      guardLeft: 'Cobalt Guard',
      guardRight: 'Crimson Guard'
    },
    amulets: [
      {
        type: 'Star',
        tier: 'Supreme',
        passives: ['Pop Star', 'Star Shower'],
        stats: { bluePollen: 70, convertRateMult: 25, beeAbilityRate: 7, pollen: 20, criticalChance: 7 }
      },
      {
        type: 'Ant',
        tier: 'Supreme',
        passives: [],
        stats: { criticalPower: 50, criticalChance: 3, bluePollen: 30, playerMovespeed: 3 }
      },
      {
        type: 'Stick Bug',
        tier: 'Diamond',
        passives: [],
        stats: { bluePollen: 30, blueBeeAttack: 2, beeAttack: 1 }
      },
      { type: 'Moon', tier: 'Standard', passives: [], stats: { flatCapacity: 250000, honeyPerPollen: 8 } },
      { type: 'King Beetle', tier: 'Standard', passives: [], stats: { convertRate: 100, beeAttack: 1 } },
      {
        type: 'Cog',
        tier: 'Supreme',
        passives: [],
        stats: {
          bluePollen: 30,
          bubblePollen: 30,
          abilityLifespan: 10,
          instantBlueConversion: 5,
          beeAttackPct: 15
        }
      }
    ],
    alts: { ...noAlts, tadpole: 2, guiding: 1 }
  },
  white: {
    label: 'White',
    tool: 'Gummyballer',
    gear: {
      bag: 'Coconut Canister',
      hat: 'Gummy Mask',
      belt: 'Coconut Belt',
      boots: 'Gummy Boots',
      guardLeft: 'Crimson Guard',
      guardRight: 'Cobalt Guard'
    },
    amulets: [
      {
        type: 'Star',
        tier: 'Supreme',
        passives: ['Gummy Star', 'Star Saw'],
        stats: { whitePollen: 70, pollen: 20, criticalChance: 7, beeAbilityRate: 7, beeGatherPollen: 70 }
      },
      {
        type: 'Ant',
        tier: 'Supreme',
        passives: [],
        stats: { criticalPower: 50, criticalChance: 3, whitePollen: 30, playerMovespeed: 3 }
      },
      {
        type: 'Stick Bug',
        tier: 'Diamond',
        passives: [],
        stats: { whitePollen: 30, honeyFromTokens: 100, redBeeAttack: 2, beeAttack: 1 }
      },
      {
        type: 'Moon',
        tier: 'Standard',
        passives: [],
        stats: { flatCapacity: 250000, whitePollen: 50, beeGatherPollen: 25 }
      },
      { type: 'King Beetle', tier: 'Standard', passives: [], stats: { convertRate: 100, beeAttack: 1 } },
      {
        type: 'Shell',
        tier: 'Supreme',
        passives: [],
        stats: { goo: 15, gooConversion: 10, whitePollen: 30, honeyFromTokens: 50 }
      },
      {
        type: 'Cog',
        tier: 'Supreme',
        passives: [],
        stats: {
          whitePollen: 30,
          markPollen: 20,
          superCritPower: 25,
          honeyFromTokens: 75,
          instantWhiteConversion: 5,
          beeAttackPct: 15
        }
      }
    ],
    alts: { ...noAlts, hybrid: 2 }
  }
};
