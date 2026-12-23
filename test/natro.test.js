import test from 'node:test';
import assert from 'node:assert/strict';
import { readNatro } from '../scripts/reports/natro.js';

// A report at a quarter of its real size, drawn with the places and colors Natro uses.
function report() {
  const width = 1500,
    height = 1450,
    data = new Uint8ClampedArray(width * height * 4);
  const fill = (x, y, w, h, color) => {
    for (let py = Math.round(y / 4); py < Math.round((y + h) / 4); py++)
      for (let px = Math.round(x / 4); px < Math.round((x + w) / 4); px++)
        data.set([...color, 255], (py * width + px) * 4);
  };
  fill(0, 0, 6000, 5800, [26, 25, 26]);
  return { image: { data, width, height }, fill };
}

test('a Natro report is read from its graphs', () => {
  const { image, fill } = report();
  fill(440, 900, 2160, 150, [96, 140, 75]); // gathers for 36 minutes
  fill(2600, 900, 1080, 150, [140, 113, 45]); // converts for 18
  fill(3680, 900, 360, 150, [79, 89, 99]);
  fill(440, 1650, 1800, 200, [65, 255, 128]); // half full, then full
  fill(2240, 1450, 1800, 400, [255, 0, 0]);
  fill(440, 4903, 1080, 110, [158, 158, 158]); // Melody
  fill(440, 4353 + 40, 1800, 80, [168, 139, 25]); // 2 Honey Marks

  const { time, backpack, uptime, marks } = readNatro(image);
  assert.deepEqual(time, { gather: 0.6, convert: 0.3, other: 0.1 });
  assert.equal(backpack.full, 0.5);
  assert.ok(Math.abs(backpack.average - 0.75) < 0.01);
  assert.deepEqual(uptime.melody, { hour: 0.3, gathering: 0.5 });
  assert.equal(uptime.popStar.hour, 0);
  assert.equal(marks.honeyMark.hour, 1);
});

test('a picture that is not a Natro report is refused', () => {
  assert.equal(readNatro(report().image), null);
  assert.equal(readNatro({ data: new Uint8ClampedArray(400), width: 10, height: 10 }), null);
});
