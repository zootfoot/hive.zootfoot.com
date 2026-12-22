# How it works

## Planner

The planner starts with an empty 50-slot hive. Pick a goal and playstyle and press **Optimize** to get a target build, or upload a screenshot (or import JSON) to plan from your own hive. The hive grid is found in your browser. Small crops of the 50 slots are then sent to the server, which names the bees and does not store the crops. Uploads suggest a goal from the bees they find.

Slot-Swappers default to 25 and max replacements to 0. Blank rarity limits mean no limit within the total. Apply the listed replacements first, then the swaps in order. Edits you make on a result board carry into the next Optimize, so a bee you swapped in by hand stays put. The list always goes from the hive you uploaded to the plan on screen, edits included, and the limits count from the uploaded hive too.

Meta builds are precomputed for every goal, playstyle, beequip slot count and sign budget. Other settings adapt the nearest one. The browser scores the result with tables the pipeline exports to `public/data/scores.json`, and `test/scoring.test.js` checks that both score every precomputed build the same. Points assume a standard account; your amulets and badges only change the honey estimate.

For your own hive, Optimize builds plans that use anywhere from none to all of the replacements you allow, and drops replacements that don't help. For red, blue and white it keeps the plan with the highest honey estimate for your account; attack and RBC use points. Leaving your hive as it is counts as a plan too, so the result is never worse than what you have, and raising a limit never makes it worse. It may use fewer replacements than you allow. The browser fills as many beequip slots as your budget allows from `public/data/beequips.json`, respecting item limits, bee level, gifted status and mutations. It does not assume you own the items.

## Swap planner

A Slot-Swapper swaps two bees, so the planner only rearranges bees you already have. It looks at every place each combo could fit, tries the ones that need the fewest swaps for the most value first, and keeps the best few partial plans at each step (a beam search). Combos are matched the way the game lists them: in order, and each bee counts toward one combo.

## Account

Equipment, amulets and alts follow the selected hive color until you edit them; edits are kept per slot. Badges, Digital Bee, blooms and tuning always stay as you set them.

## Saves

Everything saves in the browser as you go. Each save in the menu at the top of the sidebar has its own hive, account, goal, limits and plan, including the steps you ticked. Screenshots are not kept. Each save is one `localStorage` entry, and the format is described at the top of `public/js/saves.js`.

**Export JSON** writes the open save to a file, and importing that file adds a new save. A file with only bees (a layout list, `{"layout": [...]}` or counts like `{"Spicy": 12}`) replaces the hive in the open save instead.

Starter amulet rolls are hand-set in `public/js/account/presets.js`. Changing an amulet's tier rescales its rolls using the [wiki's amulet stat ranges](https://bee-swarm-simulator.fandom.com/wiki/Module:Amulet_Stats/data), keeping each roll's relative position in its range.

## Hive stats

Each bee's gather, convert and attack come from the wiki, with +5% gather and +10% conversion per level above 1, x1.5 for gifted, and +50% when a red or blue bee gathers its own color. Bonuses from gifted bees, combos, beequips, amulets, accessories and badges go into one ledger: flat amounts add, percentages add, multipliers multiply. Abilities, tokens, boosts and field effects are not counted, so this is a steady state, not honey per hour.

## Honey estimate

Treat it as rough. Bag capacity follows the wiki's formulas. Honey per hour comes from a simplified simulation whose boost, nectar, wind and amulet multipliers are estimates, and it has never been checked against in-game honey. It's good for comparing two builds, not for predicting what you'll make. Details in [forecast.md](forecast.md).
