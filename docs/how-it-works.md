# How it works

## Planner

The planner starts with an empty 50-slot hive. Pick a goal and playstyle and press **Optimize** to get a target build, or upload a screenshot (or import JSON) to plan from your own hive. The hive grid is found in your browser. Small crops of the 50 slots are then sent to the server, which names the bees and does not store the crops. Uploads suggest a goal from the bees they find.

Slot-Swappers default to 25 and max replacements to 0. Blank rarity limits mean no limit within the total. A new mutation on a bee you keep doesn't count as a replacement, because you can roll for the one you want, but gifting a bee does. Apply the listed replacements first, then the swaps in order. Edits you make on a result board carry into the next Optimize, so a bee you swapped in by hand stays put. The list always goes from the hive you uploaded to the plan on screen, edits included, and the limits count from the uploaded hive too.

Meta builds are precomputed for every goal, playstyle, beequip slot count and sign budget. The bees in the red, blue and white ones are then picked again by the honey estimate for a standard account, keeping every combo and at least 90% of the points (95% for goals that haven't been checked against real hives). Without a hive, or with an empty one, Optimize tries every build for the goal with your account and settings, then improves the two best. The browser scores the result with tables the pipeline exports to `public/data/scores.json`, and `test/scoring.test.js` checks that both score every precomputed build the same. Points assume a standard account; your amulets and badges only change the honey estimate.

For your own hive, Optimize builds plans that use anywhere from none to all of the replacements you allow, and drops replacements that don't help. For red, blue and white it keeps the plan with the highest honey estimate for your account; attack and RBC use points. Leaving your hive as it is counts as a plan too, so the result is never worse than what you have, and raising a limit never makes it worse. It may use fewer replacements than you allow. Every plan is also tried with the beequips from your account, points decide between plans with the same honey estimate, and the best plan is then improved one bee at a time, giving up the bee your hive loses the least without. Combos that need several new bees are tried too, all their bees at once. The honey estimate doesn't see what every bee does, so the points have to agree with each of those changes, and an Event bee is only given up for a bee worth more than twice its points. The browser fills as many beequip slots as your budget allows from `public/data/beequips.json`, respecting item limits, bee level, gifted status and mutations. Signs left over go to better numbers for the beequips it picked, so some can stay unspent when no better roll fits. **Buy new beequips** is off once you list your own: the plan then only uses those, for free. With it on, the padlock on a beequip keeps that one in the plan, and the planner also tries keeping all of yours and only buying for the empty slots. The **Always / Auto / Never** switch on a combo card tells Optimize to work that combo into every plan or keep it out. That comes before honey, so a plan that breaks a rule only wins when none within your limits follows them all, and the card then says so. The switches are kept per saved hive and only count in Advanced. A bee can be locked too, in the editor of its slot: **Keep this bee** lets it move, **Keep it in this slot** doesn't. **Prettify** shows the combos at the top and the same bees together without changing any combo, whatever number of Slot-Swappers that takes. It is a switch: off gives back the order with fewer swaps, and Optimize never counts it against the limits. This runs in a few workers side by side (`public/js/optimize-worker.js`), one starting from the ready-made build and one from your hive as it is, so the page keeps responding. With every bee replaceable, it also plans as if the hive were empty.

## Swap planner

A Slot-Swapper swaps two bees, so the planner only rearranges bees you already have. It looks at every place each combo could fit, tries the ones that need the fewest swaps for the most value first, and keeps the best few partial plans at each step (a beam search). Combos are matched the way the game lists them: in order, and each bee counts toward one combo.

## Account

Equipment, amulets and alts follow the selected hive color until you edit them; edits are kept per slot. Badges, Digital Bee, blooms and tuning always stay as you set them.

## Saves

Everything saves in the browser as you go. Each save in the menu at the top of the sidebar has its own hive, account, goal, limits and plan. Ticking a step of a plan does it to the uploaded hive, and the steps that are left are worked out again from there. Screenshots are not kept. Each save is one `localStorage` entry, and the format is described at the top of `public/js/saves.js`.

**Export JSON** writes the open save to a file, and importing that file adds a new save. A file with only bees (a layout list, `{"layout": [...]}` or counts like `{"Spicy": 12}`) replaces the hive in the open save instead.

Starter amulet rolls are hand-set in `public/js/account/presets.js`. Changing an amulet's tier rescales its rolls using the [wiki's amulet stat ranges](https://bee-swarm-simulator.fandom.com/wiki/Module:Amulet_Stats/data), keeping each roll's relative position in its range.

## Hive stats

Each bee's gather, convert and attack come from the wiki, with +10% gather and conversion per level above 1, x1.5 for gifted, and +50% when a red or blue bee gathers its own color. Bonuses from gifted bees, combos, beequips, amulets, accessories and badges go into one ledger: flat amounts add, percentages add, multipliers multiply. Abilities, tokens, boosts and field effects are not counted, so this is a steady state, not honey per hour.

## Honey estimate

Treat it as rough. Bag capacity follows the wiki's formulas. Honey per hour comes from a simulation that adds up what each bee and its abilities collect. Blue macros and red AI gather are fitted to real reports; boosts and white hives are unchecked. It's good for comparing two builds, not for predicting what you'll make. Details in [forecast.md](forecast.md).
