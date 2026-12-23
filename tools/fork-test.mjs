// Proves that the forks are fair. Runs in plain Node, like pattern-test.mjs.
//
//   1. Every tow of 60 courses, and tows at every speed up to 20 km, can be passed along its coins, also when the
//      deck heaves: the search needs 0.15 m of air over everything it jumps.
//   2. Standing still never works on a tow, in either lane, and no row blocks both lanes with containers.
//   3. Forks do not overlap each other or a set piece, and most runs meet one early.
//   4. The tow pays more than the same stretch of jetty usually does (about 4 coins a second), but within reason.
//
// Run:  node tools/fork-test.mjs
import { LANES, HIT, DIFFICULTY, speedAt } from '../src/config.js';
import { FORK, dealForks, planTow, towHeight, offsetAt } from '../src/forkplan.js';
import { dealRoute, pieceAt, tripAt } from '../src/route.js';
import { solve } from './solver.mjs';

const fails = [], fail = (m) => fails.push(m);
const HEAVE = 0.15;
let tows = 0;
function check(f, name) {
  tows++;
  const plan = planTow(f), lanes = f.side < 0 ? [0, 1] : [1, 2], start = f.a - 5;
  const obs = plan.items.filter((i) => i.type !== 'coin').map((i) => {
    const h = { ...HIT[i.type] };
    if (i.hd) h.hd = i.hd;
    if (h.y0 <= 0) h.y1 += HEAVE;
    return { t: i.type, x: LANES[i.lane], at: i.at - start, h };
  });
  const marks = plan.events.map((e) => ({ at: e.at - start, lane: e.lane })), end = f.b - start;
  if (!solve(obs, end, f.v, f.lane, marks, lanes)) fail(`${name}: no way along the coins at ${f.v.toFixed(0)} m/s`);
  // Heaving: the deck may not jump under the bot's feet, nor move more than the search allows for.
  for (let t = 0; t < 12; t += 0.7) for (let d = f.a; d < f.b; d += 1) {
    const y = towHeight(f, plan.barges, d, t);
    if (Math.abs(y) > 0.26) fail(`${name}: deck at ${y.toFixed(2)} m`);
  }
  for (const l of lanes) if (!obs.some((o) => o.x === LANES[l])) fail(`${name}: lane ${l} is free all the way`);
  for (const e of plan.events) if (plan.items.filter((i) => i.type === 'block' && i.at === e.at).length > 1) fail(`${name}: a wall of containers`);
  for (const i of plan.items) if (i.type === 'block' && !plan.barges.some((b) => i.at - 1.5 > b.from && i.at + 1.5 < b.to)) fail(`${name}: a container over the water`);
  return plan.items.filter((i) => i.type === 'coin').length / ((f.b - f.from) / f.v);
}

const dive = (d) => { const u = d - 2150; if (u < 0) return false; const k = Math.floor(u / 2200), x = u - k * 2200; return x < 420 || (k > 0 && x < 980); };
const busy = (d) => pieceAt('ride', d, 20) >= 0 || pieceAt('jet', d, 10) >= 0 || pieceAt('drone', d, 25, 5) >= 0 || dive(d) || dive(d + 30) || pieceAt('keeper', d, 40) >= 0 || tripAt(d);
const first = [], count = [], pay = [];
for (let seed = 1; seed <= 60; seed++) {
  dealRoute(seed * 7919);
  const forks = dealForks(seed * 7919, busy, 20000);
  forks.forEach((f, i) => {
    if (offsetAt(f, f.from) !== 0 || offsetAt(f, f.to) !== 0) fail(`course ${seed}: the ways do not meet`);
    if (i && f.clear0 < forks[i - 1].clear1) fail(`course ${seed}: two forks overlap at ${f.from | 0} m`);
    for (let d = f.clear0; d < f.clear1; d++) if (busy(d)) { fail(`course ${seed}: a fork at ${f.from | 0} m in a set piece`); break; }
    pay.push(check(f, `course ${seed}, fork at ${f.from | 0} m`));
  });
  first.push(forks[0]?.from ?? 1e9); count.push(forks.filter((f) => f.from < 9000).length);
}
for (const d of [300, 700, 1300, 2700, 5000, 9000, 14000, 20000]) for (let s = 1; s <= 25; s++) {
  const f = dealForks(s * 31, (x) => x < d - 200, d + 1500)[0], v = speedAt(DIFFICULTY.medium, f.from);
  if (Math.abs(f.v - v) > 1e-9) fail('speed');
  check(f, `tow ${s} from ${d} m`);
}
first.sort((a, b) => a - b); count.sort((a, b) => a - b);
const mean = pay.reduce((a, b) => a + b, 0) / pay.length;
if (first[45] > 900) fail(`only ${first.filter((d) => d < 900).length} of 60 courses have a fork before 900 m`);
if (mean < 9 || mean > 14) fail(`the tow pays ${mean.toFixed(1)} coins a second`);
for (const m of fails.slice(0, 20)) console.log('FAIL', m);
console.log(`${tows} tows. First fork: half the courses by ${first[30] | 0} m, ${first.filter((d) => d < 900).length} of 60 before 900 m. Forks in 9 km: ${count[3]} to ${count[56]}, usually ${count[30]}. ${mean.toFixed(1)} coins a second on a tow, and ${FORK.reward} at its end.`);
console.log(fails.length ? `${fails.length} problem(s)` : 'every tow can be passed along its coins');
process.exit(fails.length ? 1 : 0);
