# Data pipeline

Everything in `public/data` comes from the Python code in `pipeline/`. You only need it to refresh data after a game update or to change how builds are scored. Run every command from `pipeline/`.

```sh
cd pipeline
python -m pip install -r requirements.txt
```

## Layout

```
sources/     fetch raw data: wiki, guides, combos, prices, art, item icons
research/    build the SQLite research database and the offline browser
optimizer/   score bees and combos, search builds, precompute meta builds
scanner/     train and export the screenshot model
data/        snapshots the scripts read and write
```

## Steps

| Step                                | Command                                                                          | Reads                                  | Writes                                                                         |
| ----------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------ |
| Wiki snapshot                       | `python -m sources.wiki`                                                         | Bee Swarm Simulator Wiki API           | `data/wiki/` (committed)                                                       |
| Guide text                          | `python -m sources.guides`                                                       | guide links in `sources/guides.txt`    | `data/guides/` (not committed); images to `data/guide-images/` (not committed) |
| Combos, bees, beequips              | `python -m sources.combos <source_url>`                                          | a combo list URL you pass              | `data/combos.json` (committed)                                                 |
| Beequip prices                      | `python -m sources.market`                                                       | bssmvalues.com                         | `data/prices.json` (committed)                                                 |
| Bee and beequip art                 | `python -m sources.art`                                                          | image URLs in `data/combos.json`       | `../public/data/art.json`, `../public/img/art/`                                |
| Research database                   | `python -m research.build`                                                       | everything above                       | `data/hive.sqlite`, `data/tables/`, `data/browse.html`                         |
| Items and bee stats                 | `python -m sources.items`                                                        | `data/wiki/`, `data/hive.sqlite`       | `../public/data/items.json`, `bees.json`, `../public/img/items/`               |
| Meta builds                         | `python -m optimizer.sweep`                                                      | `data/hive.sqlite`, `data/prices.json` | `../public/data/builds.json`, `scores.json`                                    |
| Red, blue and white builds by honey | `node scripts/polish-builds.mjs` from the repo root, once after a sweep          | `../public/data/`                      | `../public/data/builds.json`                                                   |
| Scores only, after changing weights | `python -m optimizer.sweep scores`                                               | `data/hive.sqlite`                     | `../public/data/scores.json`                                                   |
| Beequip rolls for browser plans     | `python -m optimizer.export_beequips`                                            | `data/hive.sqlite`, `data/prices.json` | `../public/data/beequips.json`                                                 |
| Scanner model                       | `python -m scanner.train_detector`, then `python -m scanner.export_static_model` | `data/hive_cnn.pt`, your screenshots   | `../models/hive_cnn.onnx`, `hive_cnn_meta.json` (not committed)                |

For a combo update alone, `node scripts/refresh-combos.mjs <source_url>` from the repo root is enough.

`npm run reports` starts a local page for collecting macro reports to check the honey estimate against. Paste the pictures and the message; they are saved to `data/reports/` (not committed).

Recordings of the game can be checked the same way. `python -m scanner.read_video boost.mp4` reads the honey counter and the buff icons once a second, and prints honey an hour and how much of the time each buff was on. It needs [Tesseract](https://github.com/tesseract-ocr/tesseract) and `data/buff_icons.npz`, which is not in the repo.

Training screenshots are not in the repo. Put labelled hive screenshots in a folder and set `HIVE_SCREENSHOTS` to it before running the scanner training. The export step trains on fake hives that look like the game's hive view, drawn by `scanner/hive_view.py`, and on `data/labelled_cells.npz` when it exists: cells cut from real screenshots, with the right bee for each.

The v6 scanner keeps the original bee crops and appends one 112 by 112 RGB detail crop per slot. A full request is 3,724,800 bytes. The server also accepts earlier requests with one to three bee batches. Deploy the matched ONNX and metadata pair together. Python additionally needs the local `details.pt` and the original `data/hive_cnn.pt`.

For local evaluation, install Python Playwright and psutil and use Chrome. From the repository root, set `MODEL_DIR` to a candidate directory and run `python pipeline/scanner/score_views.py validation <tag>`. This uses the site detector and local server on port 43186. Private files under `pipeline/data/hive-views/` include `split.json`, `labels.json`, the source-checked `archive-train.json` and the original model pair in `backup/`. Missing keys are unreadable and null means known absence. Scores report unflagged errors, unsure counts and mismatches among unsure reads.

To train with the same private inputs, set `SAVE_CROPS=1` and run `python pipeline/scanner/score_views.py train cache` from the repository root, then unset it. The following commands run from `pipeline/`. Check free CUDA memory before training. The two cached pools use 20 synthetic hives per shard. The second pool varies gear position by row, dims radioactive faces and includes extra visually similar bees.

```sh
python -m scanner.train_details prepare
python -m scanner.train_details render 48
python -m scanner.train_details train 48 14 detail
python -m scanner.train_details render 28 angled
python -m scanner.train_details train 28 10 high detail14
python -m scanner.train_details export high10 agree
```

Candidates are under `data/hive-views/runs/`. Review held-out scores and abstentions before promotion. The color reader uses ten single-digit (`0`–`9`) outline templates built from real training digits (with Verdana Bold for digits absent from training) to sample level 1–25 ink pixels and blends cast-corrected CIELAB color evidence with the neural color head. A flat-area Laplacian noise gate withholds detail fields on noisy phone photos without tripping on sharp screenshots. `gifted-border.mjs` clears false gifted calls on plain cells without a yellow border and flags combo-frame-covered rims as unsure instead of confidently plain.

Scoring rules live in Python only. After changing weights in `model.py`, `scenario.py` or `support.py`, run the full sweep and `polish-builds.mjs` so the builds and scores stay in step; `npm test` fails if they don't.

Tests: `python -m unittest optimizer.test_scenario`, and `python -m optimizer.test_optimizer` after a sweep.

## Custom searches

```powershell
python -m optimizer.optimize red --mode ai --slots 15 --budget 175 --pickup 0.72 --out red-ai.json
python -m optimizer.optimize blue --mode macro --slots 13 --budget 60 --exclude Bear Digital --out blue.json
python -m optimizer.optimize open --mode boost --combo-weight 1.5 --out discovery.json
python -m optimizer.optimize red --red-drives 300 --glitched-drives 240 --slots 13 --budget 3200 --out driven.json
python -m optimizer.optimize blue --no-digital --out no-digi.json
python -m optimizer.optimize early --stage developing --size 30 --level 8 --slots 5 --budget 4 --out early.json
python -m optimizer.optimize red --current-hive my-hive.json --max-slot-changes 6 --max-new-mythics 2 --max-moved-events 0 --slots 13 --budget 1000 --out upgrade.json
```

Profiles are red, blue, white, mixed, open, rbc (blue), rbc-red, attack and early. Use boost for manual play. Macro and ai differ by assumed token pickup. Adjust --pickup from 0 to 1. [Revolution AI Studio](https://revolutionmacro.com/docs/ai-studio/what-ai-studio-is/) supports token prioritization. No measured Revolution performance or movement policy is embedded.

Use --roster for exact species counts or an exported build. This overrides color and support minimums and fixes hive size to the roster total by default. It does not lock levels, individual gear, positions or mutations. Standard runs use 50 level-20 gifted bees with mutations available. Early defaults to 35 level-9 bees without events, mythics, gifting or mutations. Partial grids fill bottom rows left to right. Level gates equipment only.

## Evidence and scoring

1. [Wiki data](https://bee-swarm-simulator.fandom.com/wiki/Bees) from hive.sqlite provides base attack, gather and conversion rates, ability keywords, rarity, color and gifted bonuses. Rates use logarithms to limit the influence of raw gather. Event bees are unique. The first copy receives applicable gifted credit.
2. optimizer/model.py defines manual weights and diminishing returns. Red, blue and red RBC composition tables come from guide_lines. White has no composition table. Other guide lines informed Diamond counts, Baby Love support and RBC trade-offs. See references in each build. The remaining subjects are searchable context. No image OCR, automated reconciliation of historical prose or learning from measured runs has taken place.
3. Mixed has color minimums. Open omits color quotas, composition targets and historical priors. At size 30+ non-progression automatic honey and RBC builds require two Baby Love producers. Strong historical priors favor familiar cores. Utility scales differ by goal and mode. Comparing scores across them cannot establish the best color.
4. SciPy mixed-integer optimization chooses bee counts, combo requirements by species and market rolls with host constraints. The second stage packs patterns on a staggered grid, assigns gear by matching, and replays fan priority and cell consumption. Failed placements can exclude that combo set and trigger a retry. Controls disable combos. Active cell and gear indices are zero-based offsets into JSON arrays. c and r start at one. Null mutation means unspecified.
5. All 204 combos participate in activation checks. 184 have utility estimates. Nectar, planter, seasonal snowflake and loot effects get zero points. Some triggers are assumed. Blue assumes Pine Tree and Tide Popper. The search is a utility model. The separate forecast estimates timing, overflow, selected star passives and helper effects. Neither simulates exact movement, field depletion, enemy damage or RBC rounds. RBC covers starting rosters. solver_gap applies only to the aggregate search before packing. --seconds limits each solve. The sweep retains feasible lower-cap alternatives if they outperform a higher-cap run. Global optimality is unproven.
6. The [BSSM snapshot](../pipeline/data/prices.json) has 841 listings across 41 item names. [Beequip prices](https://bssmvalues.com/values/beequips) use [star sign units](https://bssmvalues.com/values/stickers?group=Star+Signs). Count the upper quoted bound per copy in integer hundredths. Use fully waxed numeric ranges and the separately listed Pepper Patch Pollen group with matching item names and recognized utility. Exclude symbolic, floor-only, zero, explicitly outdated (Poinsettia) and unsupported quotes. Unpriced gear is never free. Gear utility uses recognized roll text. Actual availability, secondary rolls, host performance and additional game requirements can change results. Every beequip on the wiki can be listed as owned, but only ones with a current price are ever bought. `ABILITY_TAGS` in `optimizer/support.py` holds the bees for beequips that ask for an ability (Poinsettia, Camo Bandana, Icicles).

## Checking the model against the game

Pair control and proposed builds on the same patch, field, level, account, buffs, equipment quality and playstyle. Alternate order and log repeated runs. Record active combos, time, net honey including conversion, time at hive, overflow and mark uptime. For RBC record rounds and quest failures. For attack record target and defeat time. Validate activation first, then calibrate utility against observations.
