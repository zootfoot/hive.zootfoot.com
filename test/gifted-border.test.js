import test from 'node:test';
import assert from 'node:assert/strict';
import { framedBorders, giftedFloor, goldBorders } from '../gifted-border.mjs';

const S = 64;

// 50 cells of comb around a pale face. Even cells also have the yellow border of a gifted bee.
function hive(brightness, framed = false) {
  const out = new Uint8Array(50 * S * S * 3);
  for (let i = 0; i < 50; i++) {
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const far = Math.hypot(x - 31.5, y - 31.5);
        let color = far < 18 ? [225, 205, 250] : far < 22 && i % 2 === 0 ? [255, 250, 10] : [250, 165, 5];
        if (framed && i % 5 === 0) {
          if (far >= 19 && far < 22) color = [30, 32, 40];
          else if (far >= 22 && far < 26) color = [235, 110, 175];
          else if (far >= 26 && far < 29) color = [30, 32, 40];
        }
        out.set(
          color.map((v) => v * brightness),
          (i * S * S + y * S + x) * 3
        );
      }
    }
  }
  return out;
}

test('only bees with the yellow border can be gifted, in a dark screenshot too', () => {
  const expected = Array.from({ length: 50 }, (_, i) => i % 2 === 0);
  for (const brightness of [1, 0.4]) assert.deepEqual(goldBorders(hive(brightness)), expected);
});

test('a clear yellow border makes a bee gifted, but an Epic bee only one to check', () => {
  const epic = Array.from({ length: 50 }, (_, i) => i < 10);
  const expected = epic.map((e, i) => (i % 2 ? 0 : e ? 0.5 : 0.95));
  assert.deepEqual(giftedFloor(hive(1), epic), expected);
});

test('combo frames covering the rim are flagged as framed', () => {
  assert.deepEqual(framedBorders(hive(1, false)), Array(50).fill(false));
  assert.deepEqual(
    framedBorders(hive(1, true)),
    Array.from({ length: 50 }, (_, i) => i % 5 === 0)
  );
});
