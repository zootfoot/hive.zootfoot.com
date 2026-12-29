# Honey estimate

This is a rough model. Use it to compare builds under the same assumptions, not to predict an exact number.

What has been checked against the game:

| Part                                  | Checked against                                                   | Result                                                                                                               |
| ------------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| How often tokens spawn                | The game's own ability table, from the wiki                       | Exact, plus 4 seconds per attempt for the bee to finish gathering (fitted)                                           |
| How long buffs last                   | Six blue macro reports, a red AI gather report and two red videos | Off by 5 to 8 points out of 100 on average, 14 for boosts. Pop Star comes 20 points too often                        |
| Honey, blue pattern macro             | Nine reports, levels 15 to 20, 0.04T to 2T an hour                | Usually within a factor 1.6 of the real number, 2.5 at worst, with amulets and nectar filled in                      |
| Time in the field                     | Six of those reports                                              | Right on average, up to 15 points out of 100 off for one hive                                                        |
| Honey, red AI gather                  | One 27 minute recording at 1.72T an hour                          | Fitted to it with the account it was made on, 3 of 5 nectars and Balloon Blessing 13. Not tested on another hive     |
| Where a red boost's pollen comes from | A breakdown in the red guide                                      | Targets, flames, smile tokens, triangles and mark surges fitted to it. Red bombs were 6% there and are under 1% here |
| Honey, everything else                | Nothing yet                                                       | Unchecked, including white hives and every boost                                                                     |

`SCALE` in `forecast.js` holds the levels that were fitted. Outside a boost each color has one number for both playstyles, because a macro and AI gather share the field and the bees. White has no reports and takes the middle of red and blue.

## Where the numbers come from

Pollen is added up per source: every bee's own gathering, the tool, flames, bubbles, bombs, Precise Bee's shots, triangles, mark surges, scratches, beams, tornados and Star Saw. So a bee is worth what its own abilities do. The page names are from the Bee Swarm Simulator wiki.

| Numbers                                                                                    | Source                               |
| ------------------------------------------------------------------------------------------ | ------------------------------------ |
| Cooldowns, chances, durations and stack limits of tokens (`abilities`)                     | Module:Ability Tokens/data           |
| Color, gather and convert of each bee (`BEES`)                                             | The page of each bee                 |
| What a gifted bee gives the hive (`HIVE_BONUS`)                                            | Gifted Bees and the page of each bee |
| +10% gather, convert and ability pollen per level, x1.5 for gifted, x1.5 for its own color | Stats                                |
| Flames, Dark Heat, Flame Heat, bubbles, Balloon Blessing, Precision, marks                 | Buffs & Debuffs, Ability Tokens      |
| Scorching, Pop, Gummy and Guiding Star, Star Saw, Star Shower                              | Passive Abilities                    |
| Super-crits, instant conversion, capacity                                                  | System Page                          |
| Badges and equipment                                                                       | The page of each item                |

These are guesses, marked `(guess)` in the code:

- seconds between two flowers for a bee, and how many flowers of the other colors count
- how many flowers a triangle, a beam and a smile token cover
- how many targets and marks you reach, and the share of Fuzzy and Tadpole tokens you catch
- that in a red boost you leave out one of the three targets when Red Boost runs low and Precision doesn't
- how far drives corrupt the field
- what a boost adds on top: winds, consumables, Bloom Petals and stingers
- the level of white hives and of every boost

Left out, because they are small or their size isn't known: Gummy Star's payout at the end, the pollen of Star Shower's falling stars, and the pollen a Balloon token adds to balloons already on the field.

`PAUSE` is the 4 seconds a bee needs to finish gathering before it tries for a token. The wiki's average leaves it out. With it, buffs last as long as in the reports and videos.

Load `public/js/forecast.js` and call `predictHive(build, options)`. Run `npm test` to check it.

## How the simulation works

`predictHive` runs a 3,600-second (1-hour) simulation of gathering, ability token spawning and collection, Star Passives, bag filling, instant/on-field conversion, balloon conversion, and trips back to hive.

### Modeled Bee Swarm Simulator layers

- **Playstyle context (`boost` vs `ai` vs `macro`)**:
  - **Manual / Boost** models 4× Field Boost (a fifth stack with Fertile Fields adds about 18%), Field Winds (default ×10), boost consumables (Super Smoothie, Extracts, Oil/Enzymes/Tropical Drink, Cloud Vials, Jelly Beans), 5× Nectars, Balloon Blessing, Sticker Stack, Bloom Petals, and active Star Passive growth (Scorching Star fed by Flames/Dark Flames, Gummy Star fed by Goo).
  - **AI Gather / Pattern Macro** omits expensive boost consumables (no Loaded Dice, Smoothie, Winds, or Stinger spam) while keeping sustainable buffs: Nectars, Balloon Blessing, Sticker Stack, Bubble Bloat (Blue), and playstyle-specific token pickup (AI targeting ≈ 0.6 vs Pattern Macro ≈ 0.7 for tokens that last 4 seconds, more for those that last 8).
- **Additive vs Multiplicative Stat Buckets**:
  - General Pollen, Color Pollen, Bee Gather Pollen, Field Pollen, and Flame/Bubble/Mark Pollen combine additively inside the pollen stat bucket (matching BSS mechanics) rather than stacking exponentially.
- **Full Beequip Roll Parsing**:
  - Parses actual BSSM roll text (`BAP`, `BAR`, `AR`, `BGP`, `RP`, `WP`, `BP`, `GBP`, `SCP`, `SCC`, `CTP`, `HaH`, `CRaH`, `Cap`, `BFC`, `WFC`, `PTP`, `PTC`, `Pepper Patch Pollen`, `HPG`, `HFT`, `MD`, `ATL`, `BMS`, `Bee Attack`, `Convert Amount`, `Convert Rate`).
- **All 7 Amulets & Guide Alt Roles**:
  - Accounts for SSA (including `x1.25` Convert Rate mult and dual passives), Ant, Stick Bug, Moon, King Beetle, Shell (Goo + Goo Conversion), and Cog (SCP, Flame/Bubble/Mark Pollen, Instant Color Conversion, `% Bee Attack`, Token Lifespan).
  - Models Fuzzy, Hybrid (Fuzzy + Guiding), Tadpole (Tad Sync bubbles + pollination), Gumdropper (Gummy Star + Goo Conversion), Guiding, Attack (Mondo Blessing), and Aura alts.
- **Endgame Mechanics**:
  - **Digital Bee Drives**: Scales field corruption and token duplication from applied Red, Blue, White, and Glitched drives.
  - **Super-Crits**: Precise Bee Precision stacks, Dark Scythe Dark Flames, and SCP/SCC rolls.
  - **Diamond Bee Shimmering Honey**: Scales Blue Honey at Hive conversion (+25% and +2.5% per level, twice that when gifted, for its share of the converting).
  - **Test-Realm Combos & Flower Power**: Applies direct combo stat lines, Inspire-lobbing combos (Flower Power, Cat Nap, Teddy Toss, Happy Cat, Rock Star), and Rage/Focus/Color Boost cap increases.
  - **Marks**: Pollen and Honey Marks stack up to 3 and each one runs out by itself. Combos that change the stack limit or duration, the gifted Vector bonus and Mark Duration beequips all count. You stand in about a third of them on a macro, half with AI gather and 80% in a boost (guess, `options.markCoverage`). A higher stack limit from a combo only counts for the marks themselves: triangles and mark surges get no more than 3.
  - **Falling stars**: Combos that drop shooting stars or Pentamarks count the stars you can run to: 40% in a boost, 10% otherwise, and less the more there are (guess). The Kindlers light 0.67 flames a second in a boost, from a guide video.
  - **Coconut Combo**: Off unless **Max Coconut Combo** is ticked under Tuning (`options.cocoCombo`, boosts only). It then stays at its maximum for the whole boost.
  - **Trips home**: A pattern macro goes home after 10 minutes in the field and AI gather after 30. Both lose a minute each way (`options.travelSeconds`). A full bag only sends blue home: red and white fill it within seconds and convert in the field.
  - **Converting**: Conversion links and Flame Fuel use the Convert Total on the System Page, 5.73M every 4 seconds for the red recording. The bag is then full a third of the time, against 41% in the recording. Converting at the hive is fitted to the blue reports.
  - **Nectar and Balloon Blessing**: When not filled in, a macro or AI gather gets what the reports and the recording had on average (`usual` in `forecast.js`), and a boost gets everything.
  - **Honey At Hive and Convert Rate At Hive**: Only count for what is converted at the hive, so they are worth nothing in a boost.

The simulation rolls dice for ability tokens, so one hour can swing several percent. The site averages 8 simulated hours (`options.hours`), and `noise` says how far luck still moves that average. When your hive and the plan differ by less than 5%, or less than two standard errors, the site says it's too close to call.

## Reading the result

- `hourly` / `boost30`: Estimated honey over 60 minutes and 30 minutes (`Qd`, `T`, `B`, `M`, `K`).
- `low` / `high`: Sensitivity range varying gather/conversion ±35% and pickup −10%/+5%.
- `breakdown`: Per-layer multipliers (`fieldAndBoostMult`, `amuletMult`, `beequipMult`, `digitalDriveMult`, `preciseAttackEst`, `bagCapacity`, `convertPerSec`).
- **Custom override mode**: Passing an explicit `pollenPerSecond` in `options` disables endgame boost defaults for controlled unit experiments (such as isolating Flower Power).
