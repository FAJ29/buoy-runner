// The route: which set piece stands where. The dive (and from the second one on, the kraken's inside)
// always comes at the same distance; the jet ski, wave ride, cross wind and drone are dealt into the
// free water between two dives, in a new order each run. A seed always deals the same route, so a
// challenge link still replays a friend's exact course.
import { rng } from './meta.js';

const LAP = 2200, FIRST_DIVE = 2150, DIVE_LEN = 420, GUT_LEN = 560;
const LAPS = 24;                       // more than 50 km: nobody runs out of route
const START = 430;                     // the first set piece never comes before this
const GAP = 100;                       // normal running between two set pieces, at least
const TYPES = ['jet', 'ride', 'wind', 'drone'];
const LENGTH = { jet: (lap) => Math.min(260, 160 + 40 * lap), ride: () => 280, wind: () => 300, drone: () => 620 };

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
  let left = [];                       // what the last lap did not have comes in this one
  for (let lap = 0; lap < LAPS; lap++) {
    const inGut = lap >= 2 ? GUT_LEN : 0;
    const from = lap === 0 ? START : FIRST_DIVE + (lap - 1) * LAP + DIVE_LEN + inGut + 60;
    const to = FIRST_DIVE + lap * LAP - 60;
    if (keeperLap(lap)) { pieces.keeper.push({ from: from + 60, len: Math.min(to - from - 160, KEEPER.len + KEEPER.more * (lap - KEEPER.from)), lap }); continue; }
    const n = lap < 2 ? 3 : 2;
    let hand;
    do hand = shuffled().slice(0, n);
    while (softPair(hand) || (lap === 0 && hand[0] === 'drone') || (n === 3 && !left.every((t) => hand.includes(t))));
    left = TYPES.filter((t) => !hand.includes(t));
    const lens = hand.map((t) => LENGTH[t](lap));
    let spare = to - from - lens.reduce((a, b) => a + b, 0) - GAP * (n - 1), d = from;
    hand.forEach((t, i) => {
      const slip = spare * R() * (lap === 0 && i === 0 ? 0.3 : 0.6);
      spare -= slip; d += slip;
      pieces[t].push({ from: Math.round(d), len: lens[i], lap });
      d += lens[i] + GAP;
    });
  }
}

// Index of the piece of this type at distance d, or -1. before and after widen the stretch.
export function pieceAt(type, d, before = 0, after = before) {
  const l = pieces[type];
  for (let i = 0; i < l.length && l[i].from - before <= d; i++) if (d < l[i].from + l[i].len + after) return i;
  return -1;
}
export const piece = (type, i) => pieces[type][i];
export const routePieces = () => pieces;
dealRoute(1);
