// Ghost test: records a run played by a small autopilot, then races it, and fails if
//  - a seed does not build the same course whatever the player does (the kraken beaten early or not at all),
//  - the course has changed but COURSE in src/config.js has not (old ghosts would run through obstacles),
//  - the ghost is not where the recorded bot was, or a damaged recording is accepted,
//  - racing a ghost compiles, builds or uploads anything mid-run, or passes the draw-call budget.
//
// Run:  python3 -m http.server 8123   (in the repo root)       node tools/ghost-test.mjs [http://localhost:8123]
import { chromium } from 'playwright';

const BASE = (process.argv[2] || 'http://localhost:8123').replace(/\/$/, '');
let bad = 0;
const check = (ok, m) => { console.log(ok ? 'ok   ' : 'FAIL ', m); if (!ok) bad++; };
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] });
const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await ctx.route(/supabase\.co/, (r) => r.abort());       // the test never touches the real leaderboard
const open = async (url) => {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => check(false, 'page error: ' + e.message));
  await page.goto(url);
  await page.waitForFunction(() => window.__buoy?.player && window.__buoy.g.state === 'menu', null, { timeout: 60000 });
  await page.evaluate(() => { window.__buoy.freeze = true; });
  return page;
};

// 1. The course of a seed, with the kraken beaten at once and never beaten.
const page = await open(BASE + '/?debug&nosw&tod=0&seed=12345&score=500&by=Maya');
const course = (beat) => page.evaluate(async (beat) => {
  const b = window.__buoy, S = b.spawner, out = [];
  b.startMode('challenge'); b.skipIntro();
  const make = S._obstacle, drop = S.drop;
  let dropping = false;
  S.drop = function (...a) { dropping = true; try { return drop.apply(this, a); } finally { dropping = false; } };
  S._obstacle = function (type, lane, z) { if (!dropping) out.push(`${type},${lane},${z.toFixed(2)}`); return make.call(this, type, lane, z); };
  for (let i = 0; i < 60000 && b.g.distance < 7000; i++) {
    b.g.powers.shield = 5;
    if (beat && b.g.diveK >= 0) S.calm = true;
    b.step(1 / 60);
    if (b.g.state !== 'playing') b.g.state = 'playing';
  }
  delete S._obstacle; delete S.drop;
  // The arms a beaten kraken no longer swings are left out: they are the one thing that may differ.
  const list = out.filter((l) => !l.startsWith('tentacle') && -Number(l.split(',')[2]) < 7000);
  const text = list.join(';') + JSON.stringify(b.routePieces());
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return { n: list.length, fp: [...hash.slice(0, 3)].map((x) => x.toString(16).padStart(2, '0')).join('') };
}, beat);
const a = await course(false), c = await course(true);
check(a.fp === c.fp, `same course whether or not the kraken is beaten (${a.n} and ${c.n} obstacles)`);
const { COURSE } = await import(new URL('../src/config.js', import.meta.url).href);
check(a.fp === COURSE, a.fp === COURSE ? `COURSE is up to date (${COURSE})` : `the course has changed: set COURSE in src/config.js to '${a.fp}'`);

// 2. Record a run. The autopilot moves at random; the shield keeps it alive; frames have uneven lengths.
const rec = await page.evaluate(async () => {
  const b = window.__buoy, log = [];
  const { SKINS, COURSE } = await import('./src/config.js');
  b.startMode('challenge'); b.skipIntro();
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  while (b.g.distance < 5600) {
    b.g.powers.shield = 5;
    if (b.g.distance % 900 < 40) b.g.powers.speed = 2;
    if (rnd() < 0.03) b.input(['left', 'right', 'up', 'down', 'up', 'down'][(rnd() * 6) | 0]);
    b.step(0.012 + rnd() * 0.012);
    if (b.g.state !== 'playing') b.g.state = 'playing';
    log.push([b.recorder.t, b.g.distance, b.player.x, b.player.y]);
  }
  const text = b.recorder.encode(COURSE, SKINS.indexOf('Racer')), at = (m) => log.find((l) => l[1] >= m)[0];
  return { text, log, secs: b.recorder.t, events: b.recorder.ev, at2k: at(2000) };
});
console.log(`      ${rec.secs.toFixed(0)} s, ${rec.events} moves, ${rec.text.length} characters (${(rec.text.length / rec.secs).toFixed(1)} a second)`);
check(rec.text.length > 0 && rec.text.length < 8000, 'the recording fits in a link');

// 3. Damaged recordings are refused.
const refused = await page.evaluate(async (text) => {
  const { decode } = await import('./src/ghosttrace.js');
  let took = 0;
  for (let i = 0; i < text.length; i += 5) { const ch = text[i] === 'A' ? 'B' : 'A'; if (decode(text.slice(0, i) + ch + text.slice(i + 1))) took++; }
  for (const t of ['', 'x', text.slice(0, -1), text.slice(0, 40), text + 'AA', 'A'.repeat(5000), null, '<b>' + text]) if (decode(t)) took++;
  return { took, good: !!decode(text) };
}, rec.text);
check(refused.good && refused.took === 0, `damaged recordings are refused (${refused.took} accepted)`);

// 4. Race it from a link: the ghost must be where the recorded bot was, and cost no building mid-run.
const race = await open(`${BASE}/?debug&nosw&tod=0&seed=12345&diff=medium&score=500&by=Maya#g=${rec.text}x`);
const r = await race.evaluate((log) => {
  const b = window.__buoy, R = b.renderer;
  const text = document.getElementById('challengeText').textContent, hash = location.hash;
  b.startMode('challenge'); b.skipIntro();
  const count = () => [R.info.programs.length, b.spawner.obstacles.length, R.info.memory.geometries, R.info.memory.textures].join();
  const before = count();
  R.info.autoReset = false;
  let k = 0, maxD = 0, sumX = 0, sumY = 0, n = 0, offX = 0, offY = 0, calls = 0, seen = 0;
  for (let i = 0; i < 40000 && b.g.distance < 5600; i++) {
    b.g.powers.shield = 5;
    b.step(1 / 60);
    if (b.g.state !== 'playing') b.g.state = 'playing';
    const gh = b.ghost;
    while (k < log.length - 1 && log[k][0] < gh.t) k++;
    if (!gh.down) {
      maxD = Math.max(maxD, Math.abs(log[k][1] - gh.d));
      // Sideways and height are compared at the same place on the course, not at the same moment.
      let j = k; while (j > 0 && log[j][1] > gh.d) j--; while (j < log.length - 1 && log[j][1] < gh.d) j++;
      const ex = Math.abs(log[j][2] - gh.bot.x), ey = Math.abs(log[j][3] - gh.bot.y);
      sumX += ex; sumY += ey; n++; if (ex > 0.9) offX++; if (ey > 0.6) offY++;
    }
    if (gh.bot.root.visible) seen++;
    if (i % 6 === 0) { R.info.reset(); b.post.render(b.scene, b.camera); calls = Math.max(calls, R.info.render.calls); }
  }
  return { text, hash, before, after: count(), maxD, x: sumX / n, y: sumY / n, offX: offX / n, offY: offY / n, calls, seen, n };
}, rec.log);
check(/Maya's ghost/.test(r.text) && r.hash === '', `the link offers the race ("${r.text}")`);
check(r.maxD < 4, `never more than ${r.maxD.toFixed(1)} m from where the recorded bot was`);
check(r.offX < 0.01 && r.offY < 0.02, `in the right lane and height (off ${(100 * r.offX).toFixed(1)}% and ${(100 * r.offY).toFixed(1)}% of the time)`);
check(r.before === r.after, `nothing built mid-run (${r.before} then ${r.after})`);
check(r.calls <= 160, `draw calls ${r.calls} of 160, ghost visible in ${r.seen} of ${r.n} frames`);

await browser.close();
console.log(bad ? `\n${bad} problem(s)` : '\nall checks passed');
process.exit(bad ? 1 : 0);
