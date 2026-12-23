// How long a trip under the jetty is, and where its roofs lie. Only numbers here, no pictures (those are in
// under.js), so that route.js and the tests in tools/ can use them in plain Node.
import { HIT, PHYS } from './config.js';

// Times are in seconds at the course's speed where the hole is, so a trip lasts the same at any speed.
export const UNDER = {
  floor: -5,                    // seabed level; the deck is 0
  time: 4.2,                    // from the hole to the next opening: one breath
  rows: [1.1, 2.0, 2.9],        // when the rows of piles come
  arm: 0.95,                    // a swipe up counts from this long before the opening
  peak: 5.5, pop: 1.6,          // how high it shoots out: with the swipe, and without
  coinStep: 0.12,               // time between two coins (at least 2.2 m)
};
export const ROOF = HIT.stack.y1 + 0.05, BOX = 2 * HIT.stack.hd;
export const RISE = Math.sqrt(2 * PHYS.gravity * (UNDER.peak - UNDER.floor));
export const FLIGHT = RISE / PHYS.gravity + Math.sqrt(2 * (UNDER.peak - ROOF) / PHYS.gravity);      // from the launch to the roofs
export const LEAD = 0.19;              // the launch starts this long before the opening, to pass the deck in its middle
export const LATE = 0.12;              // no swipe by this long after it: it floats up by itself

// The roofs, in metres after the launch, at speed v: three lanes to land on, then one side lane, then the middle again.
// Whoever stays on a roof that ends drops to the deck, in a lane that has a way on.
export function roofPlan(v) {
  const land = FLIGHT * v, pad = land - 0.35 * v, n = Math.ceil(1.1 * v / BOX), m = Math.max(1, Math.round(1.3 * v / BOX));
  const side = pad + n * BOX, mid = side + m * BOX - 0.45 * v;
  return { land, pad, n, side, m, mid, end: mid + m * BOX };
}
export const OUT = 0.8;                // clear deck after the last roof
// Metres from the hole to where the normal course goes on.
export const tripLength = (v) => (UNDER.time - LEAD + OUT) * v + roofPlan(v).end;
