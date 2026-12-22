// Refresh public/data/combos.json from a combo source URL after a game update.
// Usage: node scripts/refresh-combos.mjs <source_url> (or set COMBOS_SOURCE_URL)
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const SOURCE = process.argv[2] || process.env.COMBOS_SOURCE_URL || '';
const dataDir = new URL('../public/data/', import.meta.url);

// Read the array literal assigned to `const NAME =` in the page source.
function readConst(html, name) {
  const start = html.search(new RegExp('const\\s+' + name + '\\s*=\\s*\\['));
  if (start < 0) throw Error(name + ' not found in ' + SOURCE);
  let i = html.indexOf('[', start),
    depth = 0,
    quote = null;
  for (let j = i; j < html.length; j++) {
    const ch = html[j];
    if (quote) {
      if (ch === '\\') j++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch;
    else if (ch === '[' || ch === '{') depth++;
    else if ((ch === ']' || ch === '}') && --depth === 0) return JSON.parse(html.slice(i, j + 1));
  }
  throw Error(name + ' is not closed');
}

// Every position a combo shape fits in a 5 x 10 hive, without rotating or mirroring.
// Columns alternate half a row, so rows are compared in doubled units.
export function places(slots) {
  const y = (c, r) => 2 * r + (c % 2 === 0 ? 1 : 0);
  const first = slots[0],
    out = [];
  for (let a = 1; a <= 5; a++) {
    for (let b = 1; b <= 10; b++) {
      const cells = [];
      for (const s of slots) {
        const c = s.c + a - first.c;
        const u = y(s.c, s.r) + y(a, b) - y(first.c, first.r) - y(c, 0);
        if (u % 2 || c < 1 || c > 5 || u < 2 || u > 20) break;
        cells.push((u / 2 - 1) * 5 + c - 1);
      }
      if (cells.length === slots.length) out.push(cells);
    }
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!SOURCE) {
    console.error('Usage: node scripts/refresh-combos.mjs <source_url> (or set COMBOS_SOURCE_URL)');
    process.exit(1);
  }
  const res = await fetch(SOURCE);
  if (!res.ok) throw Error(SOURCE + ' returned ' + res.status);
  const combos = readConst(await res.text(), 'COMBOS').map((c) => ({
    id: c.id,
    name: String(c.name).replace(/^"|"$/g, ''),
    color: c.color,
    effect: c.effect,
    mutation: c.mutation ?? null,
    slots: c.slots,
    places: places(c.slots)
  }));
  const combosUrl = new URL('combos.json', dataDir);
  const known = new Set(JSON.parse(readFileSync(combosUrl, 'utf8')).map((c) => c.id));
  writeFileSync(combosUrl, JSON.stringify(combos));

  // New combos have no score yet; give them a neutral 1 so the planner still looks for them.
  const scoresUrl = new URL('scores.json', dataDir);
  const scores = JSON.parse(readFileSync(scoresUrl, 'utf8'));
  const added = combos.filter((c) => !known.has(c.id));
  for (const table of Object.values(scores.comboScores)) for (const c of added) table[c.id] = 1;
  writeFileSync(scoresUrl, JSON.stringify(scores));

  console.log(
    `${combos.length} combos saved.` +
      (added.length
        ? ` New: ${added.map((c) => c.name).join(', ')} (score 1, edit public/data/scores.json to tune).`
        : '')
  );
}
