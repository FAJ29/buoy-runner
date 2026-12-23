// Tests season.js without a browser: dates, missions, rewards and where the lanterns stand.
// Run: node tools/season-test.mjs
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
const { SEASONS, seasonOn, seasonKey, SeasonMissions, items, lanternAt, lanternSide } = await import('../src/season.js');
const W = SEASONS[0];

// Dates: December to February, and one winter keeps its name over New Year.
assert.equal(seasonOn(new Date(2026, 11, 1)), W);
assert.equal(seasonOn(new Date(2027, 1, 28)), W);
assert.equal(seasonOn(new Date(2027, 2, 1)), null);
assert.equal(seasonOn(new Date(2026, 10, 30)), null);
assert.equal(seasonKey(W, new Date(2026, 11, 31)), 'winter-2026');
assert.equal(seasonKey(W, new Date(2027, 0, 1)), 'winter-2026');

for (const s of SEASONS) for (const [zone, t] of Object.entries(s.odds)) assert.equal(Object.values(t).reduce((a, b) => a + b, 0), 100, `${s.id} ${zone} adds up to 100`);

let paid = 0, now = new Date(2026, 11, 23);
const bank = { add: (n) => { paid += n; } };
let m = new SeasonMissions(W, bank, () => now);
const zero = { lanterns: 0, snowballs: 0, snows: 0, dist: 0, night: 0 };

// A one-run mission needs one run: 7 and then 5 lanterns do not finish "8 in one run", but both count for the total.
m.update({ ...zero, lanterns: 7 }, { lanterns: 7 });
m.update({ ...zero, lanterns: 5 }, { lanterns: 5 });
assert.equal(m.done(), 0);
assert.equal(m.list().find((x) => x.id === 'lan8').progress, 7);
assert.equal(m.list().find((x) => x.id === 'lan120').progress, 12);
// It pays once.
assert.equal(m.update({ ...zero, lanterns: 8 }, { lanterns: 8 }).length, 1);
assert.equal(m.update({ ...zero, lanterns: 9 }, { lanterns: 1 }).length, 0);
assert.equal(paid, 60);
// It survives a restart.
m.flush(); m = new SeasonMissions(W, bank, () => now);
assert.equal(m.done(), 1);
// Days: once a day.
assert.equal(m.day(), 1); assert.equal(m.day(), 0);
now = new Date(2026, 11, 24); assert.equal(m.day(), 1);
// The scarf comes with the fifth mission, and is worn at once.
let r = m.update({ ...zero, lanterns: 20, dist: 1500, night: 300 }, { snows: 3 });
assert.equal(m.done(), 5);
assert.equal(r.item.id, 'scarf');
assert.ok(items.worn('scarf'));
items.wear('scarf', false); assert.ok(items.has('scarf') && !items.worn('scarf'));
// Next winter the missions start again; the scarf stays.
m.flush(); now = new Date(2027, 11, 1); m = new SeasonMissions(W, bank, () => now);
assert.equal(m.done(), 0); assert.ok(items.has('scarf'));

let run = 0;
for (let n = 0; n < 2000; n++) {
  const gap = lanternAt(n + 1) - lanternAt(n);
  assert.ok(gap > 35 && gap < 90, `gap ${gap}`);
  run = n && lanternSide(n) === lanternSide(n - 1) ? run + 1 : 1;
  assert.ok(run <= 2, `lanterns on one side in a row: ${run}`);
}
console.log('season: all checks passed');
