// Proves that the obstacle patterns are fair. Runs in plain Node, no browser: it plays the game's own
// jump, slide, lane-change and hitbox numbers (src/config.js) and searches for a way through.
//
//   1. Every pattern, both ways round, from each lane, at every speed: there is a way through that
//      follows the coin line, with at least REACT seconds between two inputs.
//   2. No lane of a pattern is free from start to end, so standing still never works.
//   3. Long random courses of patterns dealt as in the game: there is a way through.
//
// Run:  node tools/pattern-test.mjs
import { LANES, PHYS, HIT, STAGES, DIFFICULTY, speedAt } from '../src/config.js';
import { PATTERNS, MIN_ROW_TIME, dealPattern } from '../src/patterns.js';
import { rng } from '../src/meta.js';

const DT = 1 / 60, EVERY = 4, REACT = 0.2, GULL = 3;       // an input can come every 4th frame; gulls fly 3 m/s toward the bot
const diff = DIFFICULTY.medium, fails = [];
const rowGap = (d, beat, v) => Math.max(beat * (Math.max(13, 23 - d / 200) + v * 0.35), MIN_ROW_TIME * v);      // gapFor() in spawner.js

// rows: [{ at (m), cells, coin }]. Returns true if a way exists. follow: be in the coin lane at each row.
function solve(rows, v, lane0, follow) {
  const obs = [];
  rows.forEach((r) => r.cells.forEach((t, l) => { if (t) obs.push({ t, x: LANES[l], at: r.at, h: HIT[t] }); }));
  const end = rows[rows.length - 1].at + 4, seen = new Set(), clampV = PHYS.jumpV * 1.2;
  const clear = (s) => {
    const h = s.slide > 0 && s.y <= 0 ? PHYS.slideH : PHYS.standH;
    for (const o of obs) {
      const near = o.t === 'gull' ? Math.min(3 * 40 / v, Math.max(0, 40 - (o.at - s.z)) * GULL / (v + GULL)) : 0, dz = o.at - near - s.z;
      if (Math.abs(dz) >= o.h.hd + PHYS.halfD || Math.abs(o.x - s.x) >= o.h.hw + PHYS.halfW) continue;
      if (s.y + h > o.h.y0 && s.y < o.h.y1) return false;
    }
    return true;
  };
  const stack = [{ z: 0, x: LANES[lane0], y: 0, vy: 0, slide: 0, lane: lane0, cool: 0, f: 0 }];
  while (stack.length) {
    const s = stack.pop();
    if (s.z > end) return true;
    const key = [s.f, s.lane, Math.round(s.x * 5), Math.round(s.y * 8), Math.round(s.vy), Math.round(s.slide * 15), Math.round(s.cool * 15)].join();
    if (seen.has(key)) continue;
    seen.add(key);
    for (const a of s.cool > 0 ? ['-'] : ['D', 'U', 'L', 'R', '-']) {
      const n = { ...s };
      if (a === 'L') { if (n.lane === 0) continue; n.lane--; }
      if (a === 'R') { if (n.lane === 2) continue; n.lane++; }
      if (a === 'U') { if (n.y > 0) continue; n.vy = PHYS.jumpV; n.y = 1e-4; n.slide = 0; }
      if (a === 'D') { if (n.y > 0) n.vy = Math.min(n.vy, -clampV); n.slide = PHYS.slideTime; }
      if (a !== '-') n.cool = REACT;
      let ok = true;
      for (let i = 0; i < EVERY && ok; i++) {
        const z0 = n.z;
        n.z += v * DT; n.f++; n.cool -= DT;
        n.x += (LANES[n.lane] - n.x) * (1 - Math.exp(-PHYS.laneSnap * DT));
        if (n.y > 0) { n.vy -= PHYS.gravity * DT; n.y += n.vy * DT; if (n.y <= 0) { n.y = 0; n.vy = 0; } }
        if (n.y <= 0) n.slide = Math.max(0, n.slide - DT);
        ok = clear(n);
        if (follow) for (const r of rows) if (r.at > z0 && r.at <= n.z && Math.abs(LANES[r.coin] - n.x) > 0.8) ok = false;
      }
      if (ok) stack.push(n);
    }
  }
  return false;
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
