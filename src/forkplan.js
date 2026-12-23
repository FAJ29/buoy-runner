// Where the jetty forks, and what stands on the other way: a string of loose barges under tow, which runs
// beside the jetty and joins it again. Only numbers here, no pictures (those are in fork.js), so that
// tools/fork-test.mjs can prove in plain Node that every tow can be passed.
//
// The jetty itself does not change: its course is dealt as always and runs on in full view. The tow is
// two lanes wide instead of three, with water between the barges, loose cargo, and far more coins.
import { LANES, DIFFICULTY, MILESTONE_EVERY, speedAt } from './config.js';
import { rng } from './meta.js';

export const FORK = {
  off: 8.6,                     // how far the tow lies to the side of the jetty, metres
  time: 6.2,                    // seconds on the barges, at the course's speed there
  ramp: 0.95, rampMin: 24,      // the gangway out and the one back: seconds, and metres at least
  calm: 1.0,                    // seconds without obstacles before the fork, to read the sign and choose
  after: 0.6,                   // the same after the two ways have joined
  first: 300,                   // no fork before this distance
  every: [300, 300],            // normal running between two forks: at least, and up to this much more
  reward: 20,
};
const smooth = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
const speed = (d) => speedAt(DIFFICULTY.medium, d);

// from: the fork. a to b: the barges. to: where the ways have joined.
function lengths(from) {
  const v = speed(from), ramp = Math.max(FORK.rampMin, FORK.ramp * v);
  const a = from + ramp, b = a + FORK.time * v;
  return { from, v, ramp, a, b, to: b + ramp, clear0: from - FORK.calm * v, clear1: b + ramp + FORK.after * v };
}

// Every fork of a course. busy(d): something else stands there. Same seed and same busy, same forks.
export function dealForks(seed, busy, until = 50000) {
  const R = rng((seed ^ 0x70f4) >>> 0 || 1), out = [], STEP = 10;
  // The camera swoop has its own empty stretch every second milestone.
  const swoop = (d) => { const m = Math.round(d / (2 * MILESTONE_EVERY)) * 2 * MILESTONE_EVERY; return m > 0 && d > m - 20 && d < m + 2.2 * speed(m) + 10; };
  const fits = (f) => { for (let d = f.clear0; d <= f.clear1 + STEP; d += STEP) if (busy(d) || swoop(d)) return false; return true; };
  let at = FORK.first;
  while (at < until) {
    // The first place with room, or one up to 200 m after it.
    const spots = [];
    for (let d = at; d < until && (!spots.length || d < spots[0].from + 200); d += STEP) { const f = lengths(d); if (fits(f)) spots.push(f); }
    if (!spots.length) break;
    const f = spots[(R() * spots.length) | 0];
    f.side = R() < 0.5 ? -1 : 1;
    f.lane = f.side < 0 ? 0 : 2;                    // be in this lane at the fork to take the tow
    f.seed = (R() * 0xffffffff) >>> 0;
    out.push(f);
    at = f.clear1 + FORK.every[0] + R() * FORK.every[1];
  }
  return out;
}

// How far to the side the way over the tow lies at distance d (signed, metres).
export function offsetAt(f, d) {
  if (d <= f.from || d >= f.to) return 0;
  return f.side * FORK.off * smooth(Math.min(d - f.from, f.to - d) / f.ramp);
}

// What two lanes can hold in one row, outer lane first. X container, b barrier, g gate, . free.
// S is a loose container: it stands in the other lane until the barge heels, then slides into this one.
const EASY = ['X.', '.X', 'bb', 'gg', 'bX', 'Xb', 'S.', '.S'], HARD = ['bb', 'gg', 'bX', 'Xb', 'gX', 'Xg', 'bg', 'gb', 'S.', '.S', 'S.', '.S'];
const TYPE = { X: 'block', S: 'block', b: 'barrier', g: 'gate' };
// The loose container slides between these times before the bot reaches it (seconds): time enough to change lane.
export const SLIDE = { from: 1.3, to: 0.75 };

// Builds one tow: { barges: [{ from, to }], planks: [{ lane, from, to }], items: obstacles and coins in the order
// they come, prize: { lane, at } }. A 'link' is the open water between two barges.
export function planTow(f) {
  const R = rng(f.seed || 1), v = f.v, inner = 1, outer = f.lane;
  const beat = Math.max(0.78, Math.min(0.95, 14 / v)) * v, hole = Math.max(2, 0.1 * v);
  const events = [], obstacles = [], planks = [], cuts = [];
  let last = '', lane = outer, n = 0, rows = 0;
  for (let at = f.a + 0.55 * v; at < f.b - 0.45 * v; at += beat, n++) {
    // Water first, then never more than two rows before the next water.
    const link = n === 0 || rows >= 2 || (last !== 'link' && R() < 0.5);
    if (link) {
      rows = 0; last = 'link';
      cuts.push(at);
      // Some have a plank across in one lane. The coins mostly go over the open water.
      const plank = n > 0 && R() < 0.3 ? (R() < 0.5 ? outer : inner) : -1;
      if (plank >= 0) planks.push({ lane: plank, from: at - hole / 2, to: at + hole / 2 });
      const wet = [outer, inner].filter((l) => l !== plank);
      for (const l of wet) obstacles.push({ type: 'link', lane: l, at, hd: hole / 2 });
      if (plank < 0) { if (R() < 0.4) lane = lane === outer ? inner : outer; } else if (R() < 0.7) lane = wet[0]; else lane = plank;
      events.push({ at, lane, how: lane === plank ? '' : 'up' });
    } else {
      rows++; last = 'row';
      const set = f.from < 1200 ? EASY : HARD, cells = set[(R() * set.length) | 0], on = { [outer]: cells[0], [inner]: cells[1] };
      for (const l of [outer, inner]) if (TYPE[on[l]]) obstacles.push({ type: TYPE[on[l]], lane: l, at, ...(on[l] === 'S' && { slide: l === outer ? inner : outer }) });
      if (on[lane] === 'X' || on[lane] === 'S') lane = lane === outer ? inner : outer;
      events.push({ at, lane, how: on[lane] === 'b' ? 'up' : on[lane] === 'g' ? 'down' : '' });
    }
  }
  const barges = [];
  let from = f.a;
  for (const c of cuts) { barges.push({ from, to: c - hole / 2 }); from = c + hole / 2; }
  barges.push({ from, to: f.b });

  // Coins: from before the fork, up the gangway and along the whole tow, over and under what is in the way.
  const items = obstacles.map((o) => ({ ...o, x: LANES[o.lane] + offsetAt(f, o.at), ...(o.slide !== undefined && { x0: LANES[o.slide] + offsetAt(f, o.at) }) })), step = Math.max(1.4, 0.08 * v);
  let i = 0;
  for (let at = f.from - 0.8 * v; at < f.b; at += step) {
    while (i < events.length && at > events[i].at + 0.35 * beat) i++;
    const e = events[i], l = at < f.a ? outer : e ? e.lane : lane;
    let y = 0.9;
    if (e && at >= f.a) {
      const t = (at - e.at) / v;
      if (e.how === 'up' && Math.abs(t) < 0.3) y += 1 - (t / 0.3) ** 2;
      if (e.how === 'down' && Math.abs(t) < 0.25) y = 0.55;
    }
    items.push({ type: 'coin', lane: l, at, x: LANES[l] + offsetAt(f, at), y });
  }
  items.sort((p, q) => p.at - q.at);
  return { barges, planks, items, events, prize: { lane, at: f.b - 0.12 * v } };
}

// Height of barge k's deck at distance d and time t, if it floated alone: it heaves and pitches.
function bargeHeight(b, k, d, t) {
  const u = (d - (b.from + b.to) / 2) / Math.max(1, (b.to - b.from) / 2);
  return 0.11 * Math.sin(t * 1.25 + k * 1.9) + 0.13 * Math.sin(t * 0.95 + k * 2.6) * u;
}
// Height of the deck under the bot. Calm at both gangways; over open water, from the edge of one barge to the next.
export function towHeight(f, barges, d, t) {
  if (d <= f.a || d >= f.b) return 0;
  const env = smooth(Math.min(d - f.a, f.b - d) / 25);
  let k = 0;
  while (k < barges.length - 1 && d > barges[k].to) k++;
  const q = barges[k];
  if (d >= q.from || k === 0) return env * bargeHeight(q, k, d, t);
  const p = barges[k - 1], u = (d - p.to) / (q.from - p.to);
  return env * (bargeHeight(p, k - 1, p.to, t) * (1 - u) + bargeHeight(q, k, q.from, t) * u);
}
