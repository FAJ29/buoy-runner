// Obstacle patterns: short designed phrases instead of rows rolled one by one. tools/pattern-test.mjs
// proves that each one can be passed from every lane, along its coin line, at every speed.
//
// A pattern is a list of rows. A row is three cells (left, middle, right), then the lane its coins are
// in (:0 to :2), then the distance to the next row in beats (@0.8; one beat is the normal row spacing).
//   .  free    b  barrier: jump    g  gate: slide    o  hole: jump    u  gulls: slide    X  container: dodge
// Rules: no lane is free all the way through (standing still never works), and where the coins lead
// over an obstacle beside a free lane, there are more of them: safe or rich is the player's choice.
import { STAGES } from './config.js';

const SOURCE = {
  1: {
    firststeps: '.X.:0 b..:0 ..b:2',
    tour: 'b..:0 .b.:1 ..X:0',
    sidestep: 'X..:1 .X.:0 b..:0 ..X:1',
    stairs: 'X..:1 .X.:2 ..X:1',
    hurdles: 'b.b:0 .b.:1 b.b:2',
    duck: 'g.g:0 .g.:1 g.g:2',
    corridor: 'X.X:1 X.X:1 .X.:0',
    puddles: 'o..:0 .oo:1 o.o:2',
    updown: 'b.X:0 g.X:0 .bX:1 X..:1',
    gulls: 'u.u:0 .uX:1 X.u:2',
    zigzag: '.XX:0 X.X:1 XX.:2',
    pickaside: 'X.b:2 X.b:2 .X.:0',
    lowroad: '.gX:1 .gX:1 X..:2',
  },
  2: {
    snake: 'XX.:2 X.X:1@.85 .XX:0@.85 X.X:1@.85 .X.:0',
    hopduck: 'bXb:0 gXg:0@.9 bXb:2 .gX:1',
    twohurdles: 'bbX:0 bbX:1@.9 X.b:2',
    pitrun: 'oXo:0 o.X:0 Xoo:1',
    choice: 'gXb:2 bXg:0 .bX:1',
    funnel: 'X.b:1 XbX:1 X.X:1 bgb:1',
    feint: '.XX:0 b.X:0 XX.:2',
    squeeze: 'XgX:1 X.X:1@.85 XbX:1 ..X:0',
    mixedwall: 'bgb:1 X..:2 gbg:1 ..X:0',
    gullgap: 'uou:1 X.u:1 .ob:0',
    ladder: 'bX.:0 .bX:1 X.b:2 gX.:0',
    offbeat: 'X..:1 ..X:1@.8 .X.:2@1.2 b.g:0',
  },
  3: {
    overunder: 'bbb:1 ggg:1@.9 bXb:0 X.X:1',
    weave: 'XX.:2@.9 .XX:0@.9 XX.:2@.9 X.X:1',
    needle: 'XbX:1@.85 XgX:1@.85 XoX:1@.85 .X.:2',
    drumroll: 'bbb:0@.9 bbb:1@.9 bbb:2 gXg:0',
    limbo: 'ggg:1 gXg:0@.85 ugu:1 X.X:1',
    crossfire: 'Xgb:2@.85 bXg:0@.85 gbX:1@.85 .X.:0',
    pitfall: 'ooo:1 XoX:1@.9 oXo:0@.9 X.g:2',
    gauntlet: 'XgX:1@.85 bXX:0@.9 XXg:2@.9 XbX:1',
    switchback: '.XX:0@.85 XX.:2@.9 XbX:1@.85 gXX:0',
    staircase: 'bXX:0@.85 XbX:1@.85 XXb:2@.85 XgX:1',
    gullstorm: 'uuu:0 bXu:0@.85 uXb:2@.9 .uX:1',
    squall: 'gbg:1@.85 bgb:1@.85 gbg:0@.9 X.X:1',
  },
};
const TYPE = { b: 'barrier', g: 'gate', o: 'gap', u: 'gull', X: 'block' };
const NEEDS = { gate: 'gate', gap: 'gap', gull: 'gull' };          // the stage that opens each type (config.js)

export const PATTERNS = [];
for (const [level, set] of Object.entries(SOURCE)) for (const [name, text] of Object.entries(set)) {
  const rows = text.split(' ').map((t) => {
    const [, cells, coin, beat] = t.match(/^([.bgouX]{3}):([0-2])(?:@([\d.]+))?$/);
    return { cells: [...cells].map((c) => TYPE[c] || null), coin: Number(coin), beat: Number(beat || 1) };
  });
  const needs = new Set();
  for (const r of rows) {
    const n = r.cells.filter(Boolean).length;
    if (n > 1) needs.add('double');
    if (n > 2) needs.add('triple');
    for (const c of r.cells) if (NEEDS[c]) needs.add(NEEDS[c]);
  }
  PATTERNS.push({ name, level: Number(level), rows, needs: [...needs] });
}
const LEVEL2 = STAGES.find((s) => s.feature === 'double').at;

// Share of easy, medium and hard patterns. It shifts with distance; an easy one always stays in as a breather.
// Between two entries the shares slide, so no single metre makes the game harder.
const MIX = [[0, [100, 0, 0]], [LEVEL2, [80, 20, 0]], [600, [55, 45, 0]], [1200, [35, 60, 5]], [2200, [28, 54, 18]], [3500, [20, 48, 32]], [6000, [12, 38, 50]], [9000, [10, 30, 60]]];
const mixAt = (d) => {
  let i = MIX.length - 1;
  while (i > 0 && d < MIX[i][0]) i--;
  const [at, a] = MIX[i], [to, b] = MIX[i + 1] || [at + 1, a], k = Math.min(1, (d - at) / (to - at));
  return a.map((x, n) => x + (b[n] - x) * k);
};

// The time between two rows never falls below this, whatever the speed. A jump lasts 0.63 s; at 0.70 s the search
// found long courses above 35 m/s where the coin line could not be followed all the way.
export const MIN_ROW_TIME = 0.78;
// It starts roomier and closes in slowly, so the game keeps getting harder after the speed curve flattens.
export const minRowTime = (d) => MIN_ROW_TIME + 0.07 * Math.max(0, Math.min(1, (7000 - d) / 4000));

// Deals the next pattern. R: the course's seeded random numbers. F: stages open so far. u: how far through
// the stages this mode is (the tutorial opens them sooner). recent: names dealt lately, changed in place.
export function dealPattern(R, d, F, u, recent) {
  const mix = recent.hard ? [100, 0, 0] : mixAt(d / (u || 1));      // a breather after a hard one
  let roll = R() * 100, level = 1;
  while (level < 3 && (roll -= mix[level - 1]) >= 0) level++;
  let pool = [];
  for (; level > 0 && !pool.length; level--) pool = PATTERNS.filter((p) => p.level === level && !recent.includes(p.name) && p.needs.every((n) => F.has(n)));
  if (!pool.length) pool = PATTERNS.filter((p) => p.needs.every((n) => F.has(n)));
  const p = pool[(R() * pool.length) | 0], flip = R() < 0.5;
  recent.push(p.name);
  if (recent.length > 6) recent.shift();
  recent.hard = p.level === 3;
  return { p, flip, i: 0 };
}
