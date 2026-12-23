// Proves that the obstacle patterns are fair. Runs in plain Node, no browser: it plays the game's own
// jump, slide, lane-change and hitbox numbers (src/config.js) and searches for a way through.
//
//   1. Every pattern, both ways round, from each lane, at every speed: there is a way through that
//      follows the coin line, with at least 0.2 seconds between two inputs.
//   2. No lane of a pattern is free from start to end, so standing still never works.
//   3. Long random courses of patterns dealt as in the game: there is a way through.
//
// Run:  node tools/pattern-test.mjs
import { LANES, HIT, STAGES, DIFFICULTY, speedAt } from '../src/config.js';
import { PATTERNS, MIN_ROW_TIME, dealPattern } from '../src/patterns.js';
import { rng } from '../src/meta.js';
import { solve as search } from './solver.mjs';

const diff = DIFFICULTY.medium, fails = [];
const rowGap = (d, beat, v) => Math.max(beat * (Math.max(13, 23 - d / 200) + v * 0.35), MIN_ROW_TIME * v);      // gapFor() in spawner.js

// rows: [{ at (m), cells, coin }]. Returns true if a way exists. follow: be in the coin lane at each row.
function solve(rows, v, lane0, follow) {
  const obs = [];
  rows.forEach((r) => r.cells.forEach((t, l) => { if (t) obs.push({ t, x: LANES[l], at: r.at, h: HIT[t] }); }));
  return search(obs, rows[rows.length - 1].at + 4, v, lane0, follow ? rows.map((r) => ({ at: r.at, lane: r.coin })) : []);
}
const mirrored = (r) => ({ ...r, cells: [...r.cells].reverse(), coin: 2 - r.coin });

// Distances a pattern can come at: from the last stage it needs, out to 20 km.
let checks = 0;
for (const p of PATTERNS) {
  for (let l = 0; l < 3; l++) if (p.rows.every((r) => !r.cells[l])) fails.push(`${p.name}: lane ${l} is free all the way`);
  if (p.rows.some((r) => r.cells.every((c) => c === 'block'))) fails.push(`${p.name}: a wall of three containers`);
  const from = Math.max(0, ...p.needs.map((n) => STAGES.find((s) => s.feature === n).at));
  for (const d of [from, 1000, 2000, 3500, 6000, 10000, 20000]) {
    if (d < from) continue;
    const v = speedAt(diff, d);
    for (const flip of [false, true]) {
      let at = rowGap(d, 1, v);
      const rows = p.rows.map((r) => { const o = { ...(flip ? mirrored(r) : r), at }; at += rowGap(d, r.beat, v); return o; });
      for (let l = 0; l < 3; l++) { checks++; if (!solve(rows, v, l, true)) fails.push(`${p.name}${flip ? ' (mirrored)' : ''}: no way along the coins from lane ${l} at ${v.toFixed(0)} m/s`); }
    }
  }
}
const seenNames = new Set();
for (let seed = 1; seed <= 40; seed++) {
  const R = rng(seed), start = [200, 1200, 3000, 6000, 12000][seed % 5], v = speedAt(diff, start), rows = [], recent = [];
  const F = new Set(STAGES.filter((s) => s.at <= start).map((s) => s.feature));
  let at = 30;
  for (let i = 0; i < 12; i++) {
    const { p, flip } = dealPattern(R, start, F, 1, recent);
    seenNames.add(p.name);
    for (const r of p.rows) { rows.push({ ...(flip ? mirrored(r) : r), at }); at += rowGap(start, r.beat, v); }
  }
  checks++;
  if (!solve(rows, v, 1, true)) fails.push(`course ${seed} from ${start} m: no way through`);
}
for (const f of fails) console.log('FAIL', f);
console.log(`${PATTERNS.length} patterns, ${checks} searches, ${fails.length ? fails.length + ' problem(s)' : 'all can be passed along the coins'}`);
process.exit(fails.length ? 1 : 0);
