import { detectHiveInBrowser } from '/js/detector.js';
import { readNatro } from './natro.js';

const KINDS = {
  hive: 'Hive',
  natro: 'Natro report',
  revolution: 'Revolution report',
  buffs: 'Buff bar',
  gear: 'Amulets and gear',
  stats: 'Stats page',
  other: 'Other'
};
const $ = (id) => document.getElementById(id);
const percent = (share) => Math.round(share * 100) + '%';
const bees = await (await fetch('/data/bees.json')).json();

let pictures = [];

function element(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
}

const load = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(Error('That picture could not be opened'));
    img.src = src;
  });

function pixels(img) {
  const canvas = element('canvas', { width: img.naturalWidth, height: img.naturalHeight });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(img, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

async function scanHive(img) {
  const { layout, low_confidence, mean_confidence } = await detectHiveInBrowser(img);
  return {
    layout: layout.map(({ bee, gifted }) => ({ bee, gifted })),
    unsure: low_confidence,
    confidence: mean_confidence
  };
}

// What is on a picture, in words, and what looks wrong with it.
function describe({ kind, width, height, reading }) {
  const lines = [`${width} x ${height}`],
    warnings = [];
  if (kind === 'natro' && reading) {
    const { time, backpack, uptime, marks } = reading;
    lines.push(`Gathering ${percent(time.gather)}, converting ${percent(time.convert)}, other ${percent(time.other)}`);
    lines.push(`Bag full ${percent(backpack.full)} of the hour`);
    lines.push(
      `Pop Star ${percent(uptime.popStar.hour)}, Melody ${percent(uptime.melody.hour)}, Bear Morph ${percent(uptime.bearMorph.hour)}, Baby Love ${percent(uptime.babyLove.hour)}`
    );
    lines.push(`Honey Mark x${marks.honeyMark.hour}, Pollen Mark x${marks.pollenMark.hour}`);
    if (width < 3000) warnings.push('This is a small copy. Open the picture in full in Discord before you copy it.');
  } else if (kind === 'natro')
    warnings.push('The graphs could not be read. The whole report has to be in the picture.');
  if (kind === 'hive' && reading) {
    const counts = {};
    for (const { bee } of reading.layout) counts[bee] = (counts[bee] || 0) + 1;
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    lines.push(`${reading.layout.length} bees: ` + sorted.map(([bee, n]) => (n > 1 ? `${n} ${bee}` : bee)).join(', '));
    const doubles = sorted.filter(([bee, n]) => n > 1 && bees[bee].rarity === 'Event').map(([bee]) => bee);
    if (doubles.length)
      warnings.push(`More than one ${doubles.join(' and ')}, which the game does not allow. One is misread.`);
    if (reading.unsure.length)
      warnings.push(
        'Check ' + reading.unsure.map((i) => `row ${Math.floor(i / 5) + 1} column ${(i % 5) + 1}`).join(', ') + '.'
      );
  }
  return { lines, warnings };
}

function pictureRow(picture, src, controls) {
  const { lines, warnings } = describe(picture);
  if (picture.error) warnings.push(picture.error);
  return element(
    'div',
    { className: 'picture' },
    element('a', { href: src, target: '_blank' }, element('img', { src, alt: KINDS[picture.kind] })),
    element(
      'div',
      {},
      ...controls,
      element('p', { textContent: lines.join('\n') }),
      ...warnings.map((textContent) => element('p', { className: 'warn', textContent }))
    )
  );
}

function drawPictures() {
  const rows = pictures.map((picture) => {
    const kind = element('select', { ariaLabel: 'Picture type', disabled: picture.busy });
    kind.append(
      ...Object.entries(KINDS).map(([value, text]) => new Option(text, value, false, value === picture.kind))
    );
    kind.onchange = () => read(picture, kind.value);
    const remove = element('button', { textContent: 'Remove' });
    remove.onclick = () => {
      pictures = pictures.filter((p) => p !== picture);
      drawPictures();
    };
    return pictureRow(picture, picture.image, [kind, ' ', remove]);
  });
  $('pictures').replaceChildren(...rows);
  $('save').disabled = !pictures.length || pictures.some((p) => p.busy);
}

// Without a kind, work it out: a Natro report has a fixed shape, and a hive scans with high confidence.
async function read(picture, kind) {
  Object.assign(picture, { kind: kind || 'other', reading: null, error: null, busy: true });
  drawPictures();
  try {
    const img = await load(picture.image);
    Object.assign(picture, { width: img.naturalWidth, height: img.naturalHeight });
    if (!kind || kind === 'natro') picture.reading = readNatro(pixels(img));
    if (!kind && picture.reading) picture.kind = 'natro';
    if (kind === 'hive' || (!kind && !picture.reading)) {
      const hive = await scanHive(img);
      if (kind || hive.confidence > 0.8) Object.assign(picture, { kind: 'hive', reading: hive });
    }
  } catch (err) {
    picture.error = err.message;
  }
  picture.busy = false;
  drawPictures();
}

function drawSaved(reports) {
  $('count').textContent = `Saved reports (${reports.length})`;
  const items = reports.map(({ id, message, pictures }) =>
    element(
      'li',
      {},
      element('h2', { textContent: id }),
      element(
        'div',
        { className: 'pictures' },
        ...pictures.map((p) => pictureRow(p, `/reports/${id}/${p.file}`, [KINDS[p.kind]]))
      ),
      element('p', { className: 'message', textContent: message })
    )
  );
  $('saved').replaceChildren(...items);
}

document.addEventListener('paste', (event) => {
  const files = [...event.clipboardData.files].filter((file) => /^image\/(png|jpeg|webp)$/.test(file.type));
  if (files.length) {
    event.preventDefault();
    for (const file of files) {
      const reader = new FileReader();
      reader.onload = () => {
        const picture = { image: reader.result };
        pictures.push(picture);
        read(picture);
      };
      reader.readAsDataURL(file);
    }
    return;
  }
  const text = event.clipboardData.getData('text/plain');
  if (!text || event.target === $('message')) return;
  event.preventDefault();
  $('message').value = [$('message').value, text].filter(Boolean).join('\n');
});

$('save').onclick = async () => {
  $('save').disabled = true;
  $('status').textContent = 'Saving';
  try {
    const response = await fetch('/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: $('message').value, pictures })
    });
    if (!response.ok) throw Error(await response.text());
    pictures = [];
    $('message').value = '';
    $('status').textContent = 'Saved';
    drawSaved(await response.json());
  } catch (err) {
    $('status').textContent = 'Not saved: ' + err.message;
  }
  drawPictures();
};

window.addEventListener('beforeunload', (event) => {
  if (pictures.length || $('message').value) event.preventDefault();
});

drawSaved(await (await fetch('/reports')).json());
