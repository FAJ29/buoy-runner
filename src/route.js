// The route: which set piece stands where. The dive (and from the second one on, the kraken's inside)
// always comes at the same distance; the jet ski, wave ride, cross wind and drone are dealt into the
// free water between two dives, in a new order each run. A seed always deals the same route, so a
// challenge link still replays a friend's exact course.
import { rng } from './meta.js';
import { DIFFICULTY, MILESTONE_EVERY, speedAt } from './config.js';
import { tripLength } from './underplan.js';

const LAP = 2200, FIRST_DIVE = 2150, DIVE_LEN = 420, GUT_LEN = 560;
const LAPS = 24;                       // more than 50 km: nobody runs out of route
const START = 430;                     // the first set piece never comes before this
const GAP = 100;                       // normal running between two set pieces, at least
const TYPES = ['jet', 'ride', 'wind', 'drone'];
const LENGTH = { jet: (lap) => Math.min(260, 160 + 40 * lap), ride: () => 280, wind: () => 300, drone: () => 620 };

const speed = (d) => speedAt(DIFFICULTY.medium, d);
// Room a trip under the jetty needs from distance d: the trip, and a row's spacing before it.
const room = (d) => tripLength(speed(d)) + 45;
let doors = [];                        // distances from which the next row is a hole that leads under the jetty
let needed = [];                       // those of them that a fork leaves room for (fork.js); it may take the place of the others

// The Keeper (keeper.js): a boss with a lap to itself, first after the kraken has spat you out, then every second lap.
const KEEPER = { from: 2, every: 2, len: 860, more: 20 };
const keeperLap = (lap) => lap >= KEEPER.from && (lap - KEEPER.from) % KEEPER.every === 0;

const pieces = { jet: [], ride: [], wind: [], drone: [], keeper: [] };      // each: [{ from, len, lap }], in order

// True if the jet ski and the wave ride stand next to each other: too long without real obstacles.
const softPair = (l) => l.some((t, i) => i && ((t === 'jet' && l[i - 1] === 'ride') || (t === 'ride' && l[i - 1] === 'jet')));

export function dealRoute(seed) {
  const R = rng((seed ^ 0x5e7a) >>> 0 || 1);
  const shuffled = () => { const a = [...TYPES]; for (let i = 3; i > 0; i--) { const j = (R() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
  for (const t in pieces) pieces[t].length = 0;
  doors = []; needed = [];
  let left = [];                       // what the last lap did not have comes in this one
  for (let lap = 0; lap < LAPS; lap++) {
    const inGut = lap >= 2 ? GUT_LEN : 0;
    const from = lap === 0 ? START : FIRST_DIVE + (lap - 1) * LAP + DIVE_LEN + inGut + 60;
    const to = FIRST_DIVE + lap * LAP - 60;
    if (keeperLap(lap)) { pieces.keeper.push({ from: from + 60, len: Math.min(to - from - 160, KEEPER.len + KEEPER.more * (lap - KEEPER.from)), lap }); continue; }
    // A trip under the jetty counts as a set piece too: one in the first lap, two in the second, one after that.
    // Hands and the room between their pieces are dealt until the trips fit; the best deal of the tries counts.
    const n = lap === 0 ? 3 : 2, want = lap === 1 ? 2 : 1;
    let best = null;
    for (let go = 0; go < 60 && !(best && best.score >= want); go++) {
      const hand = shuffled().slice(0, n);
      if (softPair(hand) || (lap === 0 && hand[0] === 'drone') || (lap === 1 && !left.every((t) => hand.includes(t)))) continue;
      const lens = hand.map((t) => LENGTH[t](lap));
      let spare = to - from - lens.reduce((a, b) => a + b, 0) - GAP * (n - 1), d = from;
      const at = hand.map((t, i) => {
        const slip = spare * R() * (lap === 0 && i === 0 ? 0.3 : 0.6);
        spare -= slip; d += slip;
        const x = Math.round(d);
        d += lens[i] + GAP;
        return x;
      });
      const ways = findDoors(hand, at, lens, from, to);
      // In the first lap a trip counts only if it comes early: a new player should get to see one.
      const score = lap === 0 ? (ways[0] < 900 ? 1 : 0) : ways.length;
      if (!best || score > best.score) best = { hand, at, lens, ways, score };
    }
    const { hand, at, lens } = best;
    left = TYPES.filter((t) => !hand.includes(t));
    hand.forEach((t, i) => pieces[t].push({ from: at[i], len: lens[i], lap }));
    doors.push(...best.ways);
    needed.push(...best.ways.slice(0, 1));
  }
}

// Where a trip under the jetty fits: a stretch with no jet ski, wave or drone. The wind may blow; it stops for the trip.
function findDoors(hand, at, lens, from, to) {
  const busy = hand.map((t, i) => ({ t, from: at[i] - (t === 'drone' ? 20 : 0), to: at[i] + lens[i] + 20 })).filter((x) => x.t !== 'wind');
  busy.push({ from: to + 60, to: to + 60 });
  const out = [];
  let d = from;
  for (const b of busy) {
    // Not in the empty stretch of a camera swoop, and with some normal running after each trip.
    while (d < b.from) {
      const k = Math.round(d / (2 * MILESTONE_EVERY)) * 2 * MILESTONE_EVERY;
      if (k && d > k - 30 && d < k + 2.2 * speed(k) + 8) d = k + 2.2 * speed(k) + 8;
      if (d + room(d) > b.from) break;
      out.push(Math.round(d));
      d += room(d) + 250;
    }
    d = b.to;
  }
  return out;
}
export const doorsAt = () => doors;
// Is distance d in the stretch of a trip under the jetty that has to stay?
export const tripAt = (d) => needed.some((w) => d >= w && d < w + room(w));

// Index of the piece of this type at distance d, or -1. before and after widen the stretch.
export function pieceAt(type, d, before = 0, after = before) {
  const l = pieces[type];
  for (let i = 0; i < l.length && l[i].from - before <= d; i++) if (d < l[i].from + l[i].len + after) return i;
  return -1;
}
export const piece = (type, i) => pieces[type][i];
export const routePieces = () => pieces;
dealRoute(1);
