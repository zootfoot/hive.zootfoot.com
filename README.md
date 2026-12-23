# hive.zootfoot.com

A hive planner for Bee Swarm Simulator. Upload a screenshot of your hive, set how many Slot-Swappers and bee replacements you're willing to spend, and it tells you which bees to swap or replace to get the most out of the combo system.

The larger goal of this optimizer is to assist with creating new metas to experiment with, rather than blindly copying guides from people who already did the hard work.

- Reads your hive from a screenshot (processed on the server)
- Plans Slot-Swapper moves and bee replacements within your limits
- Picks beequips for your slot count and sign budget
- Meta builds for red, blue, white, attack and RBC hives, by playstyle
- Account editor for equipment, amulets, badges, alts and Digital Bee, with a stat breakdown
- Drag-and-drop editing on the hive

## Running it locally

Needs [Node.js](https://nodejs.org) 22.

```sh
npm install
npm run build
npm start
```

Then open http://localhost:3000.

To work on it, run `npm run dev` in a second terminal to rebuild the styles as you edit, `npm test` for the tests and `npm run format` before you commit.

### Screenshot model

The model that reads screenshots is private and not in this repository. Without it everything else works, and you can load a hive with **Import JSON** instead. If you have access to the model, either put `hive_cnn.onnx` and `hive_cnn_meta.json` in `models/`, or let the server download them from a private GitHub release:

| Variable       | Value                                                       |
| -------------- | ----------------------------------------------------------- |
| `MODEL_REPO`   | the private repository, as `owner/name`                     |
| `GITHUB_TOKEN` | a token with read-only access to that repository's contents |
| `MODEL_TAG`    | release to use (optional, defaults to the latest)           |
| `MODEL_DIR`    | where to keep the files (optional, defaults to `models/`)   |

## Project layout

```
server.mjs   serves the site and names the bees in screenshots
public/      the site (HTML, JS, data, icons)
src/app.css  stylesheet source, compiled by Tailwind into public/app.css
test/        tests for the site
scripts/     refresh-combos.mjs and polish-builds.mjs, for game updates, and reports/, a local page for collecting macro reports
pipeline/    Python that generates public/data
docs/        how the planner and pipeline work
```

The page starts at `public/js/main.js`:

```
skeleton.js     lays out the open save before the data has loaded
your-hive.js    the uploaded hive: scanning, reviewing, editing
plan.js         goal settings and the optimized hive
hive-editor.js  dragging bees and the bee palette
estimate.js     honey estimate panel
stats-view.js   stat breakdown panel
account/        account editor
save-menu.js    autosave and the menu for switching saves
state.js        data and state the files above share

saves.js        named saves and the import/export format
solver.js       optimizes a hive
swaps.js        combo matching and the swap planner
forecast.js     honey simulation
stats.js        stat calculations
detector.js     finds the hive grid in a screenshot
hive.js         draws hives
```

## More

- [How the planner works](docs/how-it-works.md)
- [Honey estimate](docs/forecast.md)
- [Data pipeline](docs/pipeline.md)

## Credits

Bee stats, item data and icons from the [Bee Swarm Simulator Wiki](https://bee-swarm-simulator.fandom.com/) under CC BY-SA. Beequip prices are made up by the people at [BSSM Values](https://bssmvalues.com). Not affiliated with Onett or Roblox.
