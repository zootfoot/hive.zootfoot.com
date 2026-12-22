// Ranges for the planner's supported stats from the bundled Bee Swarm Simulator
// Wiki snapshot, Module:Amulet Stats/data (pipeline/data/wiki/828, CC BY-SA).
// Values are in editor units. A null tier means that roll is unavailable.

const tiers = ['Bronze', 'Silver', 'Gold', 'Diamond', 'Supreme'];
const star = (lo, hi, top) => [
  [lo, hi],
  [lo, hi],
  [lo, hi],
  [lo, hi],
  [lo, top]
];
const cogColor = [
  [5, 10],
  [10, 15],
  [15, 20],
  [20, 25],
  [25, 30]
];
const cogAbility = [
  [4, 8],
  [10, 15],
  [15, 20],
  [20, 25],
  [25, 30]
];
const ranges = {
  Star: {
    pollen: star(5, 15, 20),
    colorPollen: star(15, 50, 70),
    beeGatherPollen: star(15, 50, 70),
    convertRateMult: star(5, 15, 25),
    beeAbilityRate: star(1, 5, 7),
    criticalChance: star(1, 5, 7),
    instantConversion: star(3, 10, 12)
  },
  Ant: {
    convertRate: [
      [15, 35],
      [40, 60],
      [60, 80],
      [80, 90],
      [90, 110]
    ],
    colorPollen: [
      [1, 5],
      [5, 10],
      [10, 15],
      [15, 20],
      [20, 30]
    ],
    criticalPower: [null, [5, 10], [10, 25], [25, 40], [35, 50]],
    criticalChance: [null, [1, 1], [1, 2], [1, 2], [2, 3]],
    playerMovespeed: [null, [1, 1], [1, 2], [2, 2], [2, 3]],
    beeAttack: [null, null, [0, 1], null, [1, 1]],
    pollen: [null, null, null, null, [1, 5]]
  },
  Shell: {
    goo: [
      [1, 2],
      [2, 4],
      [5, 8],
      [8, 10],
      [11, 15]
    ],
    gooConversion: [
      [2, 3],
      [3, 4],
      [4, 6],
      [6, 8],
      [8, 10]
    ],
    pollen: [
      [1, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5]
    ],
    whitePollen: [
      [8, 14],
      [15, 20],
      [21, 25],
      [26, 30],
      [32, 40]
    ],
    honeyFromTokens: [
      [10, 15],
      [15, 25],
      [25, 35],
      [35, 40],
      [41, 50]
    ]
  },
  'Stick Bug': {
    flatCapacity: [
      [25000, 100000, 25000],
      [100000, 150000, 25000],
      [150000, 200000, 25000],
      [200000, 300000, 25000]
    ],
    convertRateMult: [
      [5, 10],
      [10, 15],
      [15, 20],
      [20, 25]
    ],
    colorPollen: [
      [10, 15],
      [15, 20],
      [20, 25],
      [25, 30]
    ],
    pollen: [
      [1, 3],
      [3, 5],
      [5, 8],
      [8, 10]
    ],
    beeAttackPct: [
      [3, 5],
      [5, 7],
      [7, 9],
      [9, 10]
    ],
    colorAttack: [
      [1, 1],
      [1, 1],
      [1, 2],
      [1, 2]
    ],
    beeAttack: [null, null, [1, 1], [1, 1]],
    honeyFromTokens: [
      [20, 40],
      [41, 60],
      [61, 80],
      [81, 100]
    ]
  },
  Cog: {
    flatCapacity: [
      [22500, 27500, 500],
      [45000, 55000, 500],
      [90000, 110000, 1000],
      [125000, 175000, 2500],
      [200000, 250000, 5000]
    ],
    beeAttackPct: [
      [3, 6],
      [5, 8],
      [8, 10],
      [9, 12],
      [10, 15]
    ],
    colorAttack: [null, null, [1, 1], [1, 1], [1, 2]],
    colorPollen: cogColor,
    pollen: [null, [1, 2], [2, 3], [3, 5], [6, 10]],
    flamePollen: cogAbility,
    bubblePollen: cogAbility,
    beeGatherPollen: cogAbility,
    markPollen: [null, null, [8, 10], [10, 15], [15, 20]],
    superCritPower: [null, null, null, [10, 15], [15, 25]],
    abilityLifespan: [null, null, null, [5, 5], [5, 10]],
    honeyFromTokens: [null, null, null, [25, 50], [50, 75]],
    instantColor: [
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
      [4, 5]
    ]
  }
};
function rule(type, key) {
  const table = ranges[type];
  if (!table) return;
  if (table[key]) return table[key];
  if (/^(red|blue|white)Pollen$/.test(key)) return table.colorPollen;
  if (/^(red|blue)BeeAttack$/.test(key)) return table.colorAttack;
  if (/^instant(Red|Blue|White)Conversion$/.test(key)) return table.instantColor;
}
function changeTier(a, tier) {
  if (a.tier === tier) return;
  const from = tiers.indexOf(a.tier),
    to = tiers.indexOf(tier);
  if (from < 0 || to < 0 || !ranges[a.type]) return;
  // Preserve relative roll quality, not absolute values. This is an estimate
  // for switching tiers, not a prediction of the actual in-game roll.
  for (const [key, value] of Object.entries(a.stats)) {
    const limits = rule(a.type, key);
    if (!limits) continue;
    if (!limits[to]) {
      delete a.stats[key];
      continue;
    }
    if (!value) continue;
    const [low, high, step = 1] = limits[to];
    const [min, max] = limits[from] || [low, high];
    const fraction = max === min ? 1 : Math.min(1, Math.max(0, (value - min) / (max - min)));
    a.stats[key] = low + Math.round(((high - low) * fraction) / step) * step;
  }
  if (a.type === 'Star') {
    const capacity = [2, 3, 4, 5, 5][to];
    for (const k of Object.keys(a.stats)
      .filter((k) => rule('Star', k))
      .slice(capacity))
      delete a.stats[k];
    if (to < 4)
      a.passives = to === 3 ? a.passives.filter((p) => ['Guiding Star', 'Star Shower'].includes(p)).slice(0, 1) : [];
  }
  a.tier = tier;
}
export { changeTier };
