import test from 'node:test';
import assert from 'node:assert/strict';
import { detectHiveInBrowser } from '../public/js/detector.js';

for (const current of [false, true]) {
  test(
    current ? 'detail predictions survive the browser scan' : 'old predictions keep empty detail defaults',
    async (t) => {
      const context = { drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(480 * 989 * 4) }) };
      const previous = globalThis.document;
      globalThis.document = { createElement: () => ({ getContext: () => context }) };
      t.after(() => {
        if (previous === undefined) delete globalThis.document;
        else globalThis.document = previous;
      });
      const details = current
        ? {
            level: 19,
            mutation: 'Ability Rate',
            beequip: null,
            radioactive: true,
            unsure: ['beequip'],
            fieldConfidence: { beequip: 0.4 }
          }
        : {};
      const request = t.mock.method(globalThis, 'fetch', async (url, options) => {
        assert.equal(url, '/api/classify');
        assert.equal(options.body.byteLength, 3 * 50 * 64 * 64 * 3 + 50 * 112 * 112 * 3);
        return Response.json({
          preds: Array.from({ length: 50 }, () => ({
            bee: 'Basic',
            giftedProb: 0.9,
            confidence: 0.92,
            top3: [],
            ...details
          }))
        });
      });
      const result = await detectHiveInBrowser(
        { width: 480, height: 989 },
        {
          corners: [
            [40, 40],
            [440, 40],
            [440, 949],
            [40, 949]
          ]
        }
      );
      assert.equal(request.mock.callCount(), 1);
      assert.equal(result.layout.length, 50);
      assert.deepEqual(result.low_confidence, []);
      const row = result.layout[49];
      assert.equal(row.gifted, true);
      assert.equal(row.level, current ? 19 : null);
      assert.equal(row.mutation, current ? 'Ability Rate' : null);
      assert.equal(row.beequip, null);
      assert.equal(row.radioactive, current);
      assert.deepEqual(row.unsure, current ? ['beequip'] : []);
      assert.equal(row.fieldConfidence.beequip, current ? 0.4 : 0);
    }
  );
}
