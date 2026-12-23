// Headless performance test. It cannot measure milliseconds on a phone; it counts the things that cause
// hitches there. Plays a 6.4 km run (through the second dive, the inside of the kraken and the Keeper) on a fixed seed with rain, snow and speed boosts forced on, and fails if,
// after Play: a shader is compiled, a pool builds a new obstacle, a geometry or texture (render targets
// included) is created, draw calls or triangles pass their budget, or the game makes too much garbage.
//
// Run:  python3 -m http.server 8123   (in the repo root, in another terminal)
//       node tools/perf-test.mjs [http://localhost:8123]
// Needs Playwright (npm i playwright; npx playwright install chromium). CHROME=/path/to/chrome to use another.
import { chromium } from 'playwright';

const BASE = (process.argv[2] || 'http://localhost:8123').replace(/\/$/, '');
const BUDGET = { calls: 160, triangles: 200000, garbageKBs: 1024, distance: 6400 };
const fails = [];
const fail = (m) => { fails.push(m); console.log('FAIL', m); };

const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'],
});
const ctx = await browser.newContext({ viewport: { width: 200, height: 432 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const warnings = [];
page.on('pageerror', (e) => fail('page error: ' + e.message));
page.on('console', (m) => { if (m.type() === 'warning' && m.text().includes('[buoy]')) warnings.push(m.text()); });
// SEASON=winter tests the seasonal game, SEASON=none the plain one. Unset: whatever season it is today.
await page.goto(BASE + '/?debug&nosw&tod=0&seed=12345&diff=medium' + (process.env.SEASON ? '&season=' + process.env.SEASON : ''));
await page.waitForFunction(() => window.__buoy && window.__buoy.player && window.__buoy.g.state === 'menu', null, { timeout: 180000 });

// 1. The run: counts after Play, checked every 6th step.
const run = await page.evaluate((B) => {
  const b = window.__buoy, r = b.renderer;
  b.freeze = true;                                     // the page's own loop draws but does not step
  b.startMode('challenge'); b.skipIntro();         // the ?seed link makes it the same course every time
  b.spawner.weatherAt = (d) => (d % 1000 < 300 ? 'rain' : d % 1000 < 600 ? 'snow' : null);
  const at = { programs: r.info.programs.length, obstacles: b.spawner.obstacles.length,
    geometries: r.info.memory.geometries, textures: r.info.memory.textures };
  r.info.autoReset = false;
  let maxCalls = 0, maxTris = 0, sum = 0, n = 0, i = 0, tripCalls = 0, keeperCalls = 0, keeperTris = 0;
  const grew = [];
  while (b.g.distance < B.distance && i < 40000) {
    b.g.powers.shield = 5;                           // never crash; obstacles fly off instead
    if (b.g.distance % 700 < 60) b.g.powers.speed = 1;
    const f = b.fork.forks[b.fork.k];                // every other fork: over the tow
    if (f && b.fork.k % 2 === 0 && b.g.distance < f.from && b.g.distance > f.from - 12) b.player.lane = f.lane;
    if (i % 900 === 450) b.post.scale = 0.8;         // the heavy-moment resolution must not build anything
    // Take every way down under the jetty, and swipe up at the light (every third time too late).
    const way = b.spawner.obstacles.find((o) => o.on && o.door && o.live && b.player.z - o.z > 0 && b.player.z - o.z < b.g.speed);
    if (way && !b.trip.state) { b.player.lane = way.lane; if (b.player.z - way.z < b.g.speed * 0.3 && !(b.player.sliding > 0)) b.input('down'); }
    if (b.trip.window && b.trip.at - b.g.distance < b.trip.v * 0.4 && b.g.unders % 3) b.input('up');
    const flare = b.keeper.flares.find((f) => f.on);  // fight the Keeper: fire its flares at it
    if (flare) b.player.lane = flare.lane;
    b.step(1 / 60);
    if (b.g.state !== 'playing') b.g.state = 'playing';
    if (i % 6 === 0) {
      r.info.reset();
      b.post.render(b.scene, b.camera);
      maxCalls = Math.max(maxCalls, r.info.render.calls); maxTris = Math.max(maxTris, r.info.render.triangles);
      if (b.keeper.active) { keeperCalls = Math.max(keeperCalls, r.info.render.calls); keeperTris = Math.max(keeperTris, r.info.render.triangles); }
      if (b.trip.state) tripCalls = Math.max(tripCalls, r.info.render.calls);
      sum += r.info.render.calls; n++;
      const d = Math.round(b.g.distance);
      if (r.info.programs.length > at.programs) { grew.push(`shader compiled at ${d} m`); at.programs = r.info.programs.length; }
      if (b.spawner.obstacles.length > at.obstacles) { grew.push(`obstacle built at ${d} m`); at.obstacles = b.spawner.obstacles.length; }
      if (r.info.memory.geometries > at.geometries) { grew.push(`geometry created at ${d} m`); at.geometries = r.info.memory.geometries; }
      if (r.info.memory.textures > at.textures) { grew.push(`texture or render target created at ${d} m`); at.textures = r.info.memory.textures; }
    }
    i++;
  }
  return { grew, maxCalls, maxTris, avgCalls: Math.round(sum / n), programs: r.info.programs.length, distance: Math.round(b.g.distance), bosses: b.g.bosses, unders: b.g.unders, roofs: b.g.roofs, tripCalls, tows: b.g.tally.tows, keepers: b.g.tally.keepers, keeperCalls, keeperTris };
}, BUDGET);
console.log('run', JSON.stringify(run));
for (const m of run.grew) fail(m);
if (run.distance < BUDGET.distance) fail(`run stopped at ${run.distance} m`);
if (!run.unders || !run.roofs) fail('no trip under the jetty in the run');
if (!run.tows) fail('no tow was crossed');
if (!run.keepers) fail('the Keeper was not met and beaten in the run');
if (run.maxCalls > BUDGET.calls) fail(`draw calls ${run.maxCalls} > ${BUDGET.calls}`);
if (run.maxTris > BUDGET.triangles) fail(`triangles ${run.maxTris} > ${BUDGET.triangles}`);

// 2. Garbage: everything allocated (collected or not) over 20 s of a rainy run, game logic only.
const cdp = await ctx.newCDPSession(page);
await cdp.send('HeapProfiler.enable');
await cdp.send('HeapProfiler.startSampling', { samplingInterval: 512, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
await page.evaluate(() => {
  const b = window.__buoy;
  b.spawner.weatherAt = () => 'rain';
  for (let i = 0; i < 1200; i++) { b.g.powers.shield = 5; b.step(1 / 60); if (b.g.state !== 'playing') b.g.state = 'playing'; }
});
const { profile } = await cdp.send('HeapProfiler.stopSampling');
const sites = {};
let total = 0;
const walk = (node) => {
  const f = node.callFrame;
  if (node.selfSize) { const k = `${f.functionName || '(anonymous)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}`; sites[k] = (sites[k] || 0) + node.selfSize; total += node.selfSize; }
  node.children.forEach(walk);
};
walk(profile.head);
const kbs = total / 1024 / 20;
console.log(`garbage ${kbs.toFixed(0)} KB/s; top sites:`);
for (const [k, v] of Object.entries(sites).sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`  ${(v / 1024 / 20).toFixed(1)} KB/s  ${k}`);
if (kbs > BUDGET.garbageKBs) fail(`garbage ${kbs.toFixed(0)} KB/s > ${BUDGET.garbageKBs}`);

for (const w of warnings) fail('warning: ' + w);
await browser.close();

// 3. The two version numbers must match (the service worker only updates phones when VERSION changes).
const fs = await import('node:fs');
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8').match(/VERSION\s*=\s*'buoy-runner-(v\d+)'/)?.[1];
const app = fs.readFileSync(new URL('../src/config.js', import.meta.url), 'utf8').match(/APP_VERSION\s*=\s*'(v\d+)'/)?.[1];
if (!sw || sw !== app) fail(`version mismatch: sw.js ${sw}, config.js ${app}`);

console.log(fails.length ? `\n${fails.length} problem(s)` : '\nall checks passed');
process.exit(fails.length ? 1 : 0);
