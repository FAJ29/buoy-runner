// Checks the economy in the real game, headless:
//   1. The same run gives the same score, coins and distance with every bot, and each ability pays (bots.js).
//   2. A save from before the new prices keeps its coins, bots, colours, trails and upgrade levels.
//   3. Buying takes the right price once; the jet ski hull takes as many containers as its level.
//
// Run:  python3 -m http.server 8123   (in the repo root, in another terminal)
//       node tools/economy-test.mjs [http://localhost:8123]
// Needs Playwright, as perf-test.mjs does. CHROME=/path/to/chrome to use another browser.
import { chromium } from 'playwright';

const BASE = (process.argv[2] || 'http://localhost:8123').replace(/\/$/, '');
const fails = [];
const check = (ok, m) => { if (!ok) fails.push(m); console.log(ok ? 'ok  ' : 'FAIL', m); };
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'],
});
async function open(save = {}) {
  const ctx = await browser.newContext({ viewport: { width: 200, height: 432 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript((s) => {
    for (const k in s) if (localStorage.getItem('buoyRunner.' + k) === null) localStorage.setItem('buoyRunner.' + k, s[k]);
    let a = 9;                                         // the same "random" numbers in every run
    Math.random = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
  }, save);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => check(false, 'page error: ' + e.message));
  // No season: its snowflakes draw from Math.random too, a different number of times in each load.
  await page.goto(BASE + '/?debug&nosw&tod=0&seed=2&season=none');
  await page.waitForFunction(() => window.__buoy && window.__buoy.player && window.__buoy.g.state === 'menu', null, { timeout: 120000 });
  return page;
}

// 1. One run per bot: the same course, the same swipes, a shield except on the jet ski.
const NAMES = ['Engineer', 'Racer', 'Astronaut', 'Explorer', 'Diver', 'Skipper', 'Watchman'];
async function runWith(name) {
  const page = await open({ owned: JSON.stringify(NAMES.map((n) => 'skin:' + n)), skin: name });
  const r = await page.evaluate(() => {
    const B = window.__buoy, g = B.g;
    B.freeze = true;
    let a = 9; Math.random = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
    let q = 77; const R = () => { q = (q * 48271) % 2147483647; return q / 2147483647; };
    g.t = g.real = 0;
    B.player.reset();
    B.startMode('challenge'); B.skipIntro();
    B.spawner.weatherAt = (d) => (d > 600 && d < 900 ? 'rain' : null);
    for (let i = 0; g.distance < 2700 && i < 20000; i++) {
      g.powers.shield = g.jetK >= 0 ? 0 : 5;           // on the jet ski a hit is a ramp
      if (i % 23 === 0) B.input(['left', 'right', 'up', 'down'][(R() * 4) | 0]);
      B.step(1 / 60);
    }
    return { state: g.state, score: g.score, coins: g.coins, dist: g.distance, skin: g.skin, pay: B.botPay.coins, near: g.nearMisses, smash: g.smashes, ramps: g.tally.ramps };
  });
  await page.context().close();
  return r;
}
const runs = [];
for (let i = 0; i < NAMES.length; i += 3) runs.push(...await Promise.all(NAMES.slice(i, i + 3).map(runWith)));
const key = (r) => [r.score, r.coins, r.dist].join();
runs.forEach((r, i) => {
  check(r.skin === NAMES[i] && r.state === 'playing' && key(r) === key(runs[0]), `${NAMES[i]}: score ${Math.floor(r.score)}, coins ${r.coins}, same as the Engineer`);
});
// Every ability pays for its own event, what its label says, and for nothing else.
const { BOTS, BotPay } = await import('../src/bots.js');
for (const name of NAMES) {
  const p = new BotPay();
  p.start(name);
  for (const e of ['smash', 'near', 'air', 'mark']) p.event(e);
  p.coin(false, false, false); p.coin(true, false, false); p.coin(false, true, false); p.coin(false, false, true);
  const label = Number(/\+(\d+)/.exec(BOTS[name].text)?.[1] || 1);
  check(p.coins === label, `${name}: pays ${p.coins} for "${BOTS[name].text}"`);
}
check(runs[0].pay === 10 * runs[0].smash && runs[1].pay === 10 * runs[1].near && runs[2].pay === 15 * runs[2].ramps && runs[3].pay === 125, 'in a run, abilities pay for each event counted');

// 2. An old save.
const old = { bank: '7345', owned: '["skin:Racer","skin:Explorer","beacon:gold","trail:rainbow"]', equip: '{"beacon":"gold","trail":"rainbow"}',
  upgrades: '{"magnet":5,"speed":3}', skin: 'Explorer', missions: '{"level":2,"done":7,"active":[{"type":0,"target":120,"progress":10,"reward":70},{"type":1,"target":900,"progress":0,"reward":70},{"type":9,"target":8,"progress":3,"reward":55}]}',
  trophies: '{"skins":"2026-12-12"}' };
const page = await open(old);
const s = await page.evaluate(async () => {
  const m = await import('./src/meta.js'), B = window.__buoy;
  return { bank: m.bank.get(), owned: [...m.shop.owned()], skin: B.g.skin, beacon: m.shop.equipped().beacon.id, trail: m.shop.equipped().trail.id,
    levels: [m.upgrades.level('magnet'), m.upgrades.level('speed'), m.upgrades.level('jet')], maxed: m.upgrades.price('magnet'), next: m.upgrades.price('speed'), mission: m.missions.state().active[2].progress };
});
check(s.bank === 7345 && s.owned.length === 4 && s.skin === 'Explorer' && s.beacon === 'gold' && s.trail === 'rainbow', 'old save: coins, bots, colour and trail are kept');
check(s.levels.join() === '5,3,0' && s.maxed === null && s.next === 9000 && s.mission === 3, 'old save: upgrade levels and mission progress are kept');

// 3. Buying, the hull, and the bank at the end of a run.
const b = await page.evaluate(async () => {
  const m = await import('./src/meta.js'), B = window.__buoy, g = B.g, out = {};
  out.buy = [m.skins.buy('Diver'), m.upgrades.buy('jet'), m.bank.get(), m.upgrades.level('jet')];
  localStorage.setItem('buoyRunner.bank', '99999'); m.upgrades.buy('jet');
  B.freeze = true; B.startMode('normal'); B.skipIntro();
  const jet = B.routePieces.jet || B.routePieces().jet, at = jet[0];
  for (let i = 0; g.distance < at.from + 2 && i < 20000; i++) { g.powers.shield = 5; B.step(1 / 60); }
  g.powers.shield = 0;
  out.held = [];
  for (let i = 0; i < 3; i++) {
    const o = B.spawner.obstacles.find((x) => x.type === 'block' && !x.on);
    Object.assign(o, { cx: 0, z: B.player.z, flying: false });
    B.events.hit(o);
    out.held.push(g.jetK >= 0);
  }
  out.price = []; for (const [c, r] of [[100, 0], [3000, 0], [100, 1], [3000, 1]]) { g.coins = c; g.revives = r; out.price.push(B.revivePrice()); }
  return out;
});
check(b.buy.join() === 'false,bought,4345,1', 'too dear a bot is refused; the hull costs 3000 once');
check(b.held.join() === 'true,true,false', 'hull level 2 takes two containers, the third ends the ride');
check(b.price.join() === '250,1000,600,3000', 'revive price follows the run: ' + b.price.join(', '));
await browser.close();
console.log(fails.length ? `\n${fails.length} problem(s)` : '\nall checks passed');
process.exit(fails.length ? 1 : 0);
