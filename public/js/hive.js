// Draws hives and combo shapes as SVG. Slot i sits at column i % 5 + 1, row floor(i / 5) + 1, counted from the bottom left.

const NS = 'http://www.w3.org/2000/svg';
const R = 50,
  PITCH = Math.sqrt(3) * R,
  PAD = 10;
const FILL = {
  Common: '#9e7446',
  Rare: '#d4d8de',
  Epic: '#deb744',
  Legendary: '#5ebcc9',
  Mythic: '#b096d6',
  Event: '#84c26b'
};
// The colors the game gives the level number of a mutated bee.
const MUTATION = {
  'Gather Amount': '#ceff80',
  Movespeed: '#4fb8f0',
  'Convert Rate': '#feca41',
  Energy: '#ac8c58',
  Attack: '#e83a36',
  'Ability Rate': '#b8a5ed',
  'Critical Chance': '#47cf72',
  'Instant Conversion': '#f3fe1e'
};
const UNTINTED = new Set(['Carpenter', 'Looker', 'Shy']);
let art = {},
  bees = {};

function node(parent, tag, attrs = {}, text) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (text !== undefined) n.textContent = text;
  parent.append(n);
  return n;
}
const hex = (r) =>
  Array.from({ length: 6 }, (_, k) =>
    [r * Math.cos((k * Math.PI) / 3), r * Math.sin((k * Math.PI) / 3)].join(',')
  ).join(' ');
const pos = (c, r, rows) => [PAD + R + 1.5 * R * (c - 1), PAD + PITCH * (rows + 0.5 - r + (c % 2 ? 0.5 : 0))];
const cell = (i) => ({ c: (i % 5) + 1, r: Math.floor(i / 5) + 1 });
const where = (i) => {
  const { c, r } = cell(i);
  return 'C' + c + ' R' + r;
};

// Outer boundary of a group of hexes: keep the edges that only one hex owns, then chain them into loops.
function outline(centers, r) {
  const key = (x, y) => Math.round(x * 10) + ',' + Math.round(y * 10);
  const edges = new Map(),
    coords = new Map();
  for (const [cx, cy] of centers) {
    const vs = [];
    for (let k = 0; k < 6; k++) {
      const x = cx + r * Math.cos((k * Math.PI) / 3),
        y = cy + r * Math.sin((k * Math.PI) / 3);
      coords.set(key(x, y), [x, y]);
      vs.push(key(x, y));
    }
    for (let k = 0; k < 6; k++) {
      const u = vs[k],
        v = vs[(k + 1) % 6];
      if (edges.has(v + '|' + u)) edges.delete(v + '|' + u);
      else edges.set(u + '|' + v, [u, v]);
    }
  }
  const next = new Map();
  for (const [u, v] of edges.values()) (next.get(u) || next.set(u, []).get(u)).push(v);
  const paths = [];
  while (next.size) {
    const start = next.keys().next().value;
    const loop = [coords.get(start)];
    for (let cur = start, guard = 0; guard++ < 300;) {
      const list = next.get(cur);
      if (!list) break;
      const n = list.pop();
      if (!list.length) next.delete(cur);
      if (n === start) break;
      loop.push(coords.get(n));
      cur = n;
    }
    if (loop.length > 2) paths.push('M' + loop.map((p) => p.map((v) => v.toFixed(1)).join(',')).join('L') + 'Z');
  }
  return paths;
}

const emptySlot = (parent, attrs) =>
  node(parent, 'polygon', { class: 'empty', points: hex(R * 0.95), 'stroke-width': 2, ...attrs });

function drawBee(parent, b, scale, level) {
  if (!b.bee) return emptySlot(parent);
  const meta = bees[b.bee] || { rarity: 'Common', color: 'Colorless' };
  const gifted = b.gifted !== false;
  node(parent, 'polygon', {
    points: hex(R * scale),
    class: 'rim',
    fill: gifted ? '#c4952d' : '#2a2a2e',
    stroke: '#0e0e10',
    'stroke-width': 2.2 * scale
  });
  node(parent, 'polygon', {
    points: hex(R * scale * 0.88),
    fill: FILL[meta.rarity],
    stroke: gifted ? '#e5ba4e' : '#1c1c1f',
    'stroke-width': 1.8 * scale
  });
  if (art[b.bee]) {
    const s = 54 * scale;
    node(parent, 'image', {
      x: -s / 2,
      y: -s / 2,
      width: s,
      height: s,
      href: art[b.bee],
      filter: UNTINTED.has(b.bee) ? 'none' : 'url(#ink-' + meta.color + ')'
    });
  }
  if (gifted)
    node(parent, 'path', {
      d: 'M23,-25 L25,-19 L31,-17 L25,-15 L23,-9 L21,-15 L15,-17 L21,-19 Z',
      transform: 'scale(' + scale + ')',
      fill: '#ffe169',
      stroke: '#523904',
      'stroke-width': 1.1
    });
  if (level)
    node(
      parent,
      'text',
      {
        x: -44,
        y: 8,
        'font-size': 23,
        'font-weight': 700,
        fill: MUTATION[b.mutation] || '#fff',
        stroke: '#0f0f10',
        'stroke-width': 4.5,
        'stroke-linejoin': 'round',
        'paint-order': 'stroke'
      },
      level
    );
  else if (b.mutation)
    node(parent, 'circle', {
      cx: 28 * scale,
      cy: -4 * scale,
      r: 5.5 * scale,
      fill: MUTATION[b.mutation] || '#fff',
      stroke: '#0f0f10',
      'stroke-width': 1.6
    });
}

function drawOutline(parent, paths, color, width) {
  for (const d of paths) {
    node(parent, 'path', {
      d,
      fill: 'none',
      stroke: '#0f0f10',
      'stroke-width': width * 1.8,
      'stroke-linejoin': 'round'
    });
    node(parent, 'path', {
      d,
      fill: 'none',
      stroke: color || '#e5a93c',
      'stroke-width': width,
      'stroke-linejoin': 'round'
    });
  }
}

// marks: slot index -> short label drawn in a corner badge ('?' for slots to check, swap step numbers). gear: optional beequip list indexed by layout[i].gear.
// level: drawn on bees that have no level of their own. locked: slots drawn with a padlock. outlines / showGear: toggles.
function renderHive(
  svg,
  layout,
  { active = [], marks = {}, locked = new Set(), gear = [], level, outlines = true, showGear = true, onPick } = {}
) {
  svg.replaceChildren();
  svg.classList.add('hive');
  svg.classList.remove('focused');
  const rows = Math.ceil(layout.length / 5);
  svg.setAttribute('viewBox', '0 0 ' + (8 * R + 2 * PAD) + ' ' + (PITCH * (rows + 0.5) + 2 * PAD));
  layout.forEach((b, i) => {
    const { c, r } = cell(i);
    const [x, y] = pos(c, r, rows);
    const g = node(svg, 'g', {
      class: 'slot',
      'data-i': i,
      transform: 'translate(' + x + ' ' + y + ')',
      tabindex: 0,
      role: 'button',
      'aria-label':
        (b.bee ? (b.gifted !== false ? 'Gifted ' : '') + b.bee + ' Bee, ' : 'Empty slot, ') +
        (b.bee && b.mutation ? b.mutation + ' mutation, ' : '') +
        where(i) +
        (locked.has(i) ? ', locked' : '')
    });
    node(g, 'title', {}, [b.bee || 'Empty', b.bee && b.mutation, where(i)].filter(Boolean).join(' · '));
    drawBee(g, b, 1, b.level || level);
    const item = gear[b.gear];
    if (showGear && item && art[item.item])
      node(g, 'image', { href: art[item.item], x: 8, y: 6, width: 27, height: 27 });
    if (locked.has(i)) {
      const lock = node(g, 'g', { transform: 'translate(-22 26)', stroke: '#0f0f10', 'stroke-width': 1.6 });
      node(lock, 'path', { d: 'M-5,-2 v-3 a5,5 0 0 1 10,0 v3 h-3 v-3 a2,2 0 0 0 -4,0 v3 Z', fill: '#ededed' });
      node(lock, 'rect', { x: -8, y: -2, width: 16, height: 12, rx: 2.5, fill: '#e5a93c' });
    }
    if (marks[i] != null) {
      const label = String(marks[i]);
      node(g, 'rect', {
        x: -36,
        y: -33,
        width: 10 + 9 * label.length,
        height: 22,
        rx: 11,
        fill: label === '?' ? '#fbbf24' : '#fafaf9',
        stroke: '#141415',
        'stroke-width': 1.6
      });
      node(
        g,
        'text',
        {
          x: -31 + 4.5 * label.length,
          y: -17,
          'font-size': 15,
          'font-weight': 700,
          'text-anchor': 'middle',
          fill: '#141415'
        },
        label
      );
    }
    if (onPick) {
      g.onclick = (e) => onPick(i, e);
      g.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPick(i, e);
        }
      };
    }
  });
  for (const a of outlines ? active : []) {
    const g = node(svg, 'g', { class: 'combo', 'data-id': a.id, 'pointer-events': 'none' });
    drawOutline(
      g,
      outline(
        a.cells.map((i) => pos(cell(i).c, cell(i).r, rows)),
        R
      ),
      a.color,
      6.5
    );
  }
}

// Highlight slots (and combos whose id is given); empty list clears.
function focus(svg, cells = [], comboIds = []) {
  const on = new Set(cells);
  svg.classList.toggle('focused', on.size > 0);
  svg.querySelectorAll('.slot').forEach((g) => g.classList.toggle('lit', on.has(+g.dataset.i)));
  svg.querySelectorAll('.combo').forEach((g) => g.classList.toggle('lit', comboIds.includes(g.dataset.id)));
}

function comboThumb(pattern) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  const s = 0.5,
    r = R * s,
    pitch = PITCH * s;
  const pts = pattern.slots.map((slot) => [1.5 * r * (slot.c - 1), -pitch * (slot.r - (slot.c % 2 ? 0.5 : 0))]);
  const xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs) - r - 6,
    y0 = Math.min(...ys) - pitch / 2 - 6;
  const w = Math.max(...xs) - Math.min(...xs) + 2 * r + 12,
    h = Math.max(...ys) - Math.min(...ys) + pitch + 12;
  const side = Math.max(w, h);
  svg.setAttribute(
    'viewBox',
    [x0 - (side - w) / 2, y0 - (side - h) / 2, side, side].map((v) => v.toFixed(1)).join(' ')
  );
  pattern.slots.forEach((slot, j) =>
    drawBee(
      node(svg, 'g', { transform: 'translate(' + pts[j].join(' ') + ')' }),
      { bee: slot.bee, gifted: slot.gifted, mutation: pattern.mutation },
      s
    )
  );
  drawOutline(svg, outline(pts, r), pattern.color, 4);
  return svg;
}

// Square bee face in the hive's own colors, for lists and the palette.
function tile(parent, bee, cls) {
  const meta = bees[bee] || { rarity: 'Common', color: 'Colorless' };
  const svg = node(parent, 'svg', { viewBox: '0 0 54 54', class: cls, role: 'img', 'aria-label': bee + ' Bee' });
  node(svg, 'rect', { width: 54, height: 54, fill: FILL[meta.rarity] });
  if (art[bee])
    node(svg, 'image', {
      width: 54,
      height: 54,
      href: art[bee],
      filter: UNTINTED.has(bee) ? 'none' : 'url(#ink-' + meta.color + ')'
    });
  return svg;
}

function init(data) {
  art = data.art;
  bees = data.bees;
  // Shared color filters that tint the black bee art to the bee's color.
  const defs = document.body.appendChild(document.createElementNS(NS, 'svg'));
  defs.setAttribute('class', 'absolute size-0');
  defs.setAttribute('aria-hidden', 'true');
  const d = node(defs, 'defs');
  for (const [id, [r, g, b]] of Object.entries({
    Red: [0.92, 0.24, 0.2],
    Blue: [0.2, 0.56, 0.88],
    Colorless: [0.1, 0.12, 0.16]
  })) {
    const f = node(d, 'filter', { id: 'ink-' + id, 'color-interpolation-filters': 'sRGB' });
    node(f, 'feColorMatrix', { type: 'matrix', values: `${r} 0 0 0 0 0 ${g} 0 0 0 0 0 ${b} 0 0 0 0 0 1 0` });
  }
}

function empty(svg, size) {
  svg.replaceChildren();
  const rows = Math.ceil(Math.min(50, size) / 5);
  svg.setAttribute('viewBox', '0 0 ' + (8 * R + 2 * PAD) + ' ' + (PITCH * (rows + 0.5) + 2 * PAD));
  for (let i = 0; i < Math.min(50, size); i++) {
    const { c, r } = cell(i);
    const [x, y] = pos(c, r, rows);
    emptySlot(svg, { transform: 'translate(' + x + ' ' + y + ')' });
  }
}
export const Hive = { empty, init, tile, renderHive, focus, comboThumb, where };
