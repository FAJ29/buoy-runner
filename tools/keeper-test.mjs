// Proves that the Keeper (src/keeper.js) is fair. A test player that only knows what is on the screen,
// and that acts REACT seconds late, plays its stretch on many seeds. It must nearly always live and
// win; a player that does nothing must not.
//
// Run:  python3 -m http.server 8123   (in the repo root, in another terminal)
//       node tools/keeper-test.mjs [http://localhost:8123]
import { chromium } from 'playwright';

const BASE = (process.argv[2] || 'http://localhost:8123').replace(/\/$/, ''), RUNS = Number(process.env.RUNS) || 30;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'warning' && m.text().includes('[buoy]')) errors.push(m.text()); });
await page.route(/supabase/, (r) => r.abort());            // no run of this test may reach the leaderboard
await page.goto(BASE + '/?debug&nosw&seed=7');
await page.waitForFunction(() => window.__buoy?.player && window.__buoy.g.state === 'menu', null, { timeout: 180000 });

await page.evaluate(() => {
  const b = window.__buoy;
  b.freeze = true;
  b.post.render = () => {};                               // no drawing while the bouts are played
  // One bout. mode: 'play' acts on what it sees, `react` seconds late; 'idle' does nothing.
  window.bout = (seed, lap, mode, react) => {
    b.challenge.seed = seed;
    b.startMode('challenge'); b.skipIntro();
    const K = b.routePieces().keeper[lap], k = b.keeper, g = b.g, p = b.player;
    b.startAt(K.from - 60);
    g.lives = 0;
    const seen = new Map(), log = { moves: 0 };
    let i = 0, cool = 0;
    const known = (key) => { if (!seen.has(key)) seen.set(key, i); return (i - seen.get(key)) / 60 >= react; };
    while (g.state === 'playing' && g.distance < K.from + K.len && i < 6000) {
      if (mode === 'play' && k.state === 'fight' && (cool -= 1 / 60) <= 0) {
        // Lanes that burn soon or now, as far as the player has had time to notice them.
        const burn = [0, 1, 2].map((l) => { const x = k.lanes[l]; const id = 'b' + l + (x.on ? '' : 'x'); if (!x.on) { seen.delete('b' + l); return 9; } return known(id) ? Math.max(0, x.t) : 9; });
        const bad = (l) => burn[l] < 0.5;
        let act = null;
        const wall = b.spawner.obstacles.find((o) => o.on && o.live && (o.type === 'ridge' || o.type === 'hawser') && p.z - o.z > -0.5 && p.z - o.z < g.speed * (o.type === 'ridge' ? 0.24 : 0.3));
        if (wall && p.grounded && !(p.sliding > 0)) act = wall.type === 'ridge' ? 'up' : 'down';
        else if (bad(p.lane)) {
          const to = [p.lane - 1, p.lane + 1].filter((l) => l >= 0 && l < 3).sort((x, y) => burn[y] - burn[x])[0];
          if (burn[to] > burn[p.lane]) act = to < p.lane ? 'left' : 'right';
        } else {
          const f = k.flares.find((x) => x.on && p.z - x.z > 0 && p.z - x.z < g.speed * 1.0);
          if (f && f.lane !== p.lane) { const to = p.lane + Math.sign(f.lane - p.lane); if (burn[to] > 0.45) act = to < p.lane ? 'left' : 'right'; }
        }
        if (act) { b.input(act); cool = 0.15; log.moves++; }
      }
      b.step(1 / 60); i++;
      if (g.tally.keepers && !log.won) log.won = Math.round(g.distance - K.from);
      if (g.hitstop > 0) g.hitstop = 0;
    }
    const r = { seed, lap, alive: g.state === 'playing', hits: k.hits, won: log.won || 0, at: Math.round(g.distance - K.from), of: K.len, coins: g.coins, moves: log.moves, speed: Math.round(g.speed), secs: +(i / 60).toFixed(1) };
    b.toMenu();
    return r;
  };
});
const fails = [];
const say = (name, rs) => {
  const n = rs.length, alive = rs.filter((r) => r.alive).length, won = rs.filter((r) => r.won).length, avg = (k) => (rs.reduce((a, r) => a + r[k], 0) / n).toFixed(1);
  console.log(`${name}: lived ${alive}/${n}, won ${won}/${n}, hits ${avg('hits')}, moves ${avg('moves')}, coins ${avg('coins')}, seconds ${avg('secs')}`);
  for (const r of rs.filter((x) => !x.alive).slice(0, 4)) console.log('   lost', JSON.stringify(r));
  if (won) console.log(`   beaten after ${Math.min(...rs.filter((r) => r.won).map((r) => r.won))} to ${Math.max(...rs.map((r) => r.won))} m of ${rs[0].of} m`);
  return { alive: alive / n, won: won / n };
};
const play = (lap, mode, react, n = RUNS) => page.evaluate(([l, m, r, c]) => Array.from({ length: c }, (_, s) => window.bout(1000 + s * 17, l, m, r)), [lap, mode, react, n]);
for (const lap of [0, 1, 2]) {
  const r = say(`bout ${lap + 1}, reacts in 0.30 s`, await play(lap, 'play', 0.3));
  if (r.alive < 0.9 || r.won < 0.8) fails.push(`bout ${lap + 1} is not fair enough`);
}
for (const t of [0.45, 0.6]) say(`bout 1, reacts in ${t} s`, await play(0, 'play', t));
const idle = say('bout 1, does nothing', await play(0, 'idle', 0, 10));
if (idle.alive > 0) fails.push('standing still survives');
if (errors.length) fails.push(...new Set(errors));
await browser.close();
for (const f of fails) console.log('FAIL', f);
console.log(fails.length ? `${fails.length} problem(s)` : 'all checks passed');
process.exit(fails.length ? 1 : 0);
