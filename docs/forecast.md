# Honey estimate

This is a rough model. It has not been checked against honey measured in game; use it to compare builds under the same assumptions.

Load `public/js/forecast.js` and call `predictHive(build, options)`. Run `npm test` to check it.

## How the simulation works

`predictHive` runs a 3,600-second (1-hour) simulation of gathering, ability token spawning and collection, Star Passives, bag filling, instant/on-field conversion, balloon conversion, and trips back to hive.

### Modeled Bee Swarm Simulator layers

- **Playstyle context (`boost` vs `ai` vs `macro`)**:
  - **Manual / Boost** models 4× Field Boost, Field Winds (default ×10), boost consumables (Super Smoothie, Extracts, Oil/Enzymes/Tropical Drink, Cloud Vials, Jelly Beans), 5× Nectars, Balloon Blessing, Sticker Stack, Bloom Petals, and active Star Passive growth (Scorching Star fed by Flames/Dark Flames, Gummy Star fed by Goo).
  - **AI Gather / Pattern Macro** omits expensive boost consumables (no Loaded Dice, Smoothie, Winds, or Stinger spam) while keeping sustainable buffs: Nectars, Balloon Blessing, Sticker Stack, Bubble Bloat (Blue), and playstyle-specific token pickup (AI targeting ≈ 0.77 vs Pattern Macro ≈ 0.42).
- **Additive vs Multiplicative Stat Buckets**:
  - General Pollen, Color Pollen, Bee Gather Pollen, Field Pollen, Flame/Bubble/Mark Pollen, and Honey From Tokens combine additively inside the pollen stat bucket (matching BSS mechanics) rather than stacking exponentially.
- **Full Beequip Roll Parsing**:
  - Parses actual BSSM roll text (`BAP`, `BAR`, `AR`, `BGP`, `RP`, `WP`, `BP`, `GBP`, `SCP`, `SCC`, `CTP`, `HaH`, `CRaH`, `Cap`, `BFC`, `WFC`, `PTP`, `PTC`, `Pepper Patch Pollen`, `HPG`, `HFT`, `MD`, `ATL`, `BMS`, `Bee Attack`, `Convert Amount`, `Convert Rate`).
- **All 7 Amulets & Guide Alt Roles**:
  - Accounts for SSA (including `x1.25` Convert Rate mult and dual passives), Ant, Stick Bug, Moon, King Beetle, Shell (Goo + Goo Conversion), and Cog (SCP, Flame/Bubble/Mark Pollen, Instant Color Conversion, `% Bee Attack`, Token Lifespan).
  - Models Fuzzy, Hybrid (Fuzzy + Guiding), Tadpole (Tad Sync bubbles + pollination), Gumdropper (Gummy Star + Goo Conversion), Guiding, Attack (Mondo Blessing), and Aura alts.
- **Endgame Mechanics**:
  - **Digital Bee Drives**: Scales field corruption and token duplication from applied Red, Blue, White, and Glitched drives.
  - **Super-Crits**: Precise Bee Precision stacks, Dark Scythe Dark Flames, and SCP/SCC rolls.
  - **Precise Bee 90-Attack Cap**: Caps flower-depletion efficiency around 90 boosted attack on pollinated flowers (`red-v5` lines 103–104).
  - **Diamond Bee Shimmering Honey**: Scales Blue Honey at Hive conversion (`+5% HaH` per level per Diamond Bee) and Balloon conversion.
  - **Test-Realm Combos & Flower Power**: Applies direct combo stat lines, Inspire-lobbing combos (Flower Power, Cat Nap, Teddy Toss, Happy Cat, Rock Star), and Rage/Focus/Color Boost cap increases.

The simulation rolls dice for ability tokens, so one hour can swing several percent. The site averages 8 simulated hours (`options.hours`).

## Reading the result

- `hourly` / `boost30`: Estimated honey over 60 minutes and 30 minutes (`Qd`, `T`, `B`, `M`, `K`).
- `low` / `high`: Sensitivity range varying gather/conversion ±35% and pickup −10%/+5%.
- `breakdown`: Per-layer multipliers (`fieldAndBoostMult`, `amuletMult`, `beequipMult`, `digitalDriveMult`, `preciseAttackEst`, `bagCapacity`, `convertPerSec`).
- **Custom override mode**: Passing an explicit `pollenPerSecond` in `options` disables endgame boost defaults for controlled unit experiments (such as isolating Flower Power).
