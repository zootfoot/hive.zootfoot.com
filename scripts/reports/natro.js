// Read the graphs of a Natro hourly report from its pixels. Natro draws every graph at a fixed place on a
// 6000 x 5800 picture: https://github.com/NatroTeam/NatroMacro/blob/main/submacros/StatMonitor.ahk
const X = 440; // left edge of every graph
const WIDTH = 3600; // one hour
const COLUMNS = 600; // Natro looks at the buffs every 6 seconds
const HONEY_BOTTOM = 1050;
const BACKPACK = { y: 1450, h: 400 };
const MARKS = { honeyMark: 4353, pollenMark: 4493 }; // 120 tall, one third per stack
const BUFFS = { popStar: 4773, melody: 4903, bearMorph: 5033, babyLove: 5163, jbShare: 5293, guiding: 5423 }; // 110 tall

// `image` is ImageData: { data, width, height }. Returns null when it is not a Natro report.
export function readNatro({ data, width, height }) {
  const scale = width / 6000;
  if (Math.abs(height / scale - 5800) > 60) return null;
  const pixel = (x, y) => {
    const o = (Math.floor(y * scale) * width + Math.floor(x * scale)) * 4;
    return [data[o], data[o + 1], data[o + 2]];
  };
  // Halfway between the background and a bar, so a blurry copy does not widen the bars. Bear Morph is darker.
  const bright = (x, y, level = 90) => Math.max(...pixel(x, y)) > level;
  const columns = Array.from({ length: COLUMNS }, (_, i) => X + ((i + 0.5) * WIDTH) / COLUMNS);
  const share = (list, test) => (list.length ? Number((list.filter(test).length / list.length).toFixed(3)) : 0);
  const mean = (list) => (list.length ? Number((list.reduce((a, b) => a + b, 0) / list.length).toFixed(3)) : 0);

  // The honey graph is green while gathering, yellow while converting and gray otherwise.
  const status = columns.map((x) => {
    const [r, g, b] = pixel(x, HONEY_BOTTOM - 2);
    if (Math.max(r, g, b) - Math.min(r, g, b) < 12) return null;
    return b > r && b > g ? 'other' : g > r ? 'gather' : 'convert';
  });
  if (share(status, Boolean) < 0.8) return null;

  const gathering = columns.filter((_, i) => status[i] === 'gather');
  const backpack = columns.map((x) => {
    for (let y = 0; y < BACKPACK.h; y += 2) if (bright(x, BACKPACK.y + y)) return 1 - y / BACKPACK.h;
    return 0;
  });
  const stacks = (y) => (x) => [20, 60, 100].filter((dy) => bright(x, y + dy)).length;
  return {
    time: Object.fromEntries(['gather', 'convert', 'other'].map((s) => [s, share(status, (v) => v === s)])),
    backpack: { average: mean(backpack), full: share(backpack, (v) => v >= 0.95) },
    // Share of the hour, and of the time spent gathering.
    uptime: Object.fromEntries(
      Object.entries(BUFFS).map(([name, y]) => {
        const on = (x) => bright(x, y + 55, name === 'bearMorph' ? 72 : 90);
        return [name, { hour: share(columns, on), gathering: share(gathering, on) }];
      })
    ),
    // Average stacks.
    marks: Object.fromEntries(
      Object.entries(MARKS).map(([name, y]) => [
        name,
        { hour: mean(columns.map(stacks(y))), gathering: mean(gathering.map(stacks(y))) }
      ])
    )
  };
}
