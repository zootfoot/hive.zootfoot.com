import assert from 'node:assert/strict';
import { data } from './data.js';
import { predictHive as run, setBadgeData } from '../public/js/forecast.js';
setBadgeData(data('badges'));
const b = { size: 50, active: [{ id: 'HC356' }], blooms: { perMinute: 50, burst: 50, collection: 1 } };
const field = { pollenPerSecond: 1, capacity: 1e10, amulets: [{ type: 'Star', stats: { instantConversion: 100 } }] };
const r = run(b, field);
assert.equal(r.peakPollen, 51);
assert.equal(r.bloomInspires, 3000);
assert.equal(r.uptime.Inspire, 5 / 60);
assert.equal(r.meanPollen, 1 + (50 * 5) / 60);
assert.ok(Math.abs(r.hourly - 1.05 * (3600 + 300 * 50)) < 1e-6);
assert.ok(Math.abs(r.boost30 - r.hourly / 2) < 1e-6);
for (const build of [{ ...b, active: [] }, { ...b, blooms: { ...b.blooms, collection: 0 } }, {}])
  assert.equal(run(build, field).peakPollen, 1);
assert.equal(run(b, { ...field, blooms: { burst: 100 } }).peakPollen, 51);
assert.ok(run({ ...b, alts: { fuzzy: 1 } }, field).hourly > r.hourly);
assert.equal(run({}, { capacity: 1, pollenPerSecond: 100, convertPerSecond: 0 }).hourly, 10.5);
const music = { counts: { Music: 3 } };
assert.equal(run({ ...music, pickup: 0 }).uptime.Melody, 0);
const m = run({ ...music, pickup: 1 });
assert.ok(m.linksPerMinute > 0 && m.uptime.Melody > 0);
assert.ok(!('Token Link' in m.uptime));
const candidates = data('builds');
for (const profile of ['red', 'blue', 'white']) {
  const build = candidates.find((c) => c.profile === profile);
  const x = run(build);
  assert.deepEqual(x, run({ ...build, points: 1e9 }));
  assert.ok(x.hourly > 0 && x.low <= x.hourly && x.hourly <= x.high);
  assert.ok(Object.values(x.uptime).every((y) => y >= 0 && y <= 1));
}
const stars = ['Scorching Star', 'Pop Star', 'Gummy Star', 'Star Saw'];
const geared = run(
  {
    counts: { Spicy: 10, Tadpole: 10 },
    gear: [{ grants: ['Melody'] }],
    pickup: 1,
    alts: { gumdrop: 2 },
    amulets: [{ type: 'Star', passives: stars }]
  },
  { capacity: 1e15 }
);
for (const key of [...stars, 'Melody']) assert.ok(geared.uptime[key] > 0, key);
assert.equal(
  run({}, { ...field, amulets: [{ type: 'Moon', stats: { instantConversion: 100, honeyPerPollen: 100 } }] }).hourly,
  run({}, field).hourly * 2
);
console.log('Forecast tests passed');
