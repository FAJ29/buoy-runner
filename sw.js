// Buoy Runner service worker: precaches the game so it runs offline.
// For every release run `node tools/stamp.mjs vNN`: it sets VERSION here, APP_VERSION in src/config.js and
// the fingerprints at the bottom. Without a new VERSION players keep the old copy.
//
// How an update stays safe:
// - Install: every file is checked against its fingerprint. A mix of old and new files is thrown away
//   and the phone keeps the version it has. The next check tries again.
// - "Update now": the worker that runs starts to serve the new version's files ('use' below) and the page loads
//   again. The new worker itself takes over when the game is closed. Swapping workers under an open page can
//   stall in Chrome, and then every page stays blank.
// - The version that was running stays on the phone until the new one has reached its menu under its own
//   worker. Until then the loading card can offer to go back to it.
// - Fetch: always answers. A stuck cache falls through to the network, and a page that cannot be found
//   at all becomes RESCUE below, never a white screen.
const VERSION = 'buoy-runner-v73';

const PRECACHE = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './src/main.js',
  './src/match.js',
  './src/audio.js',
  './src/music.js',
  './src/bend.js',
  './src/fx.js',
  './src/config.js',
  './src/geo.js',
  './src/input.js',
  './src/player.js',
  './src/spawner.js',
  './src/world.js',
  './src/meta.js',
  './src/weather.js',
  './src/pwa.js',
  './src/update.js',
  './src/post.js',
  './src/pace.js',
  './src/water.js',
  './src/atmosphere.js',
  './src/scenery.js',
  './src/boss.js', './src/keeper.js', './src/taps.js', './src/ride.js', './src/route.js', './src/forkplan.js', './src/fork.js', './src/patterns.js', './src/under.js', './src/underplan.js', './src/botmodel.js', './src/bots.js', './src/botgear.js',
  './src/board.js',
  './src/ghost.js', './src/ghosttrace.js',
  './src/season.js', './src/winter.js',
  './vendor/three.module.js',
  './vendor/three.core.js',
  './vendor/addons/loaders/GLTFLoader.js',
  './vendor/addons/utils/BufferGeometryUtils.js',
  './vendor/addons/utils/SkeletonUtils.js',
  './assets/models/buoy_bot.glb',
  './assets/fonts/bricolage-grotesque.woff2',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/icons/apple-touch-icon.png',
  './assets/icons/apple-touch-icon-180.png',
  './assets/thumbs/skin_engineer.png',
  './assets/thumbs/skin_racer.png',
  './assets/thumbs/skin_astronaut.png',
  './assets/thumbs/skin_explorer.png',
  './assets/thumbs/skin_diver.png',
  './assets/thumbs/skin_skipper.png',
  './assets/thumbs/skin_watchman.png',
];

// Written by tools/stamp.mjs: the SHA-256 (first 16 hex digits) of each file in this version.
// Used only when `version` is VERSION, so an unstamped copy installs without the check.
// stamp:start
const STAMP = { version: 'buoy-runner-v73', files: {
  './index.html': '1646494582dd8ad4',
  './styles.css': '2dcffb91171425b6',
  './manifest.webmanifest': '55a83d9ab1bd3a55',
  './src/main.js': 'f04d0c7b44eaf960',
  './src/match.js': 'e18861912ddf42a1',
  './src/audio.js': 'df6d4d3f2a22b22f',
  './src/music.js': '08039f39f7fc984f',
  './src/bend.js': 'f2592fca250cc2fe',
  './src/fx.js': 'e3ce6286eecdd8a7',
  './src/config.js': '7b652c058daef72d',
  './src/geo.js': '217727ebe9f5dff4',
  './src/input.js': '94794f2e802e35a8',
  './src/player.js': 'b538bf6e1facd81b',
  './src/spawner.js': '14ec727a178350a1',
  './src/world.js': '25c6cf372d8e4867',
  './src/meta.js': 'e643885fa13fde00',
  './src/weather.js': '99f3ca11df509da4',
  './src/pwa.js': 'ad58b8328f72149b',
  './src/update.js': 'bd9ad0f14bfc5e95',
  './src/post.js': '3b6139393f1a3eca',
  './src/pace.js': '6c4207919c6c769b',
  './src/water.js': '5e9e1ecd156f9178',
  './src/atmosphere.js': 'e80ee7e77468929f',
  './src/scenery.js': 'd26ddc04b30607e8',
  './src/boss.js': '47e95367e11213df',
  './src/keeper.js': '119beffb708d0594',
  './src/taps.js': 'cf8166455d3f32ae',
  './src/ride.js': '58ca8b2bbcc56eb7',
  './src/route.js': 'fea17abe2664a0f1',
  './src/forkplan.js': '186d11331d397323',
  './src/fork.js': '3dd34e689a9fb289',
  './src/patterns.js': 'a05e57524d0b4453',
  './src/under.js': 'e460019ca3394e61',
  './src/underplan.js': 'd1e54dbc5970aa92',
  './src/botmodel.js': 'f076596cb53a3438',
  './src/bots.js': 'd9780525b61b3ddd',
  './src/botgear.js': 'ef298881e5519c58',
  './src/board.js': 'a5ac1a3f2d67929c',
  './src/ghost.js': '1333e2c613525a3c',
  './src/ghosttrace.js': '2f861b13246b5da0',
  './src/season.js': '5acce8b32589fe31',
  './src/winter.js': 'fa474a8c6dd5d1bb',
  './vendor/three.module.js': '104f561458997220',
  './vendor/three.core.js': '613e370f76638fde',
  './vendor/addons/loaders/GLTFLoader.js': '532ac726e120039a',
  './vendor/addons/utils/BufferGeometryUtils.js': '7bda2a8ba836b2bc',
  './vendor/addons/utils/SkeletonUtils.js': 'b1632a703206c3d8',
  './assets/models/buoy_bot.glb': '0cbd0de5fae1b94a',
  './assets/fonts/bricolage-grotesque.woff2': '9fee080fcc2d2e0e',
  './assets/icons/icon-192.png': '371565dffb695e9a',
  './assets/icons/icon-512.png': '903c58efe3def394',
  './assets/icons/icon-maskable-512.png': 'd5db1b97136a78f2',
  './assets/icons/apple-touch-icon.png': '3dde91c9cafad071',
  './assets/icons/apple-touch-icon-180.png': '3dde91c9cafad071',
  './assets/thumbs/skin_engineer.png': '0f99ff938f057e9e',
  './assets/thumbs/skin_racer.png': '3508d88032c946b5',
  './assets/thumbs/skin_astronaut.png': 'b53623dea149de41',
  './assets/thumbs/skin_explorer.png': 'c14d7e54090b7d33',
  './assets/thumbs/skin_diver.png': 'de38891e454945b1',
  './assets/thumbs/skin_skipper.png': '2adada889415aeb0',
  './assets/thumbs/skin_watchman.png': '04a24b365e3e5737',
} };
// stamp:end

const num = (name) => Number(/^buoy-runner-v(\d+)$/.exec(name)?.[1] || 0);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// The promise's own result, or undefined if it takes longer than ms.
const within = (promise, ms) => Promise.race([promise, wait(ms)]);

// ---------- install ----------
async function fingerprint(body) {
  const d = await crypto.subtle.digest('SHA-256', body);
  return Array.from(new Uint8Array(d).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}
async function fetchChecked(url) {
  const want = STAMP.version === VERSION ? STAMP.files[url === './' ? './index.html' : url] : null;
  // cache: 'reload' skips the browser's HTTP cache (GitHub Pages caches for 600 s). The second try adds
  // a query, because a server in between can also still hold the old file.
  for (const u of [url, `${url}?${VERSION}`]) {
    const res = await fetch(new Request(u, { cache: 'reload' }));
    if (!res.ok) continue;
    const body = await res.arrayBuffer();
    if (want && await fingerprint(body) !== want) continue;
    // 'no-cache': the browser asks this worker for the file on every load. With the server's own header
    // it reuses files from its memory for 10 minutes, and "go back" would run the version it left.
    return new Response(body, { headers: { 'Content-Type': res.headers.get('Content-Type') || '', 'Cache-Control': 'no-cache' } });
  }
  throw new Error(`${url} does not belong to ${VERSION}`);
}
async function install() {
  try {
    const cache = await caches.open(VERSION);
    await Promise.all(PRECACHE.map(async (url) => cache.put(url, await fetchChecked(url))));
  } catch (err) {
    await caches.delete(VERSION);
    throw err;
  }
}
// No skipWaiting here: the new version waits until the player taps "Update now" or the app is closed,
// so a run in progress is never swapped out from under them.
self.addEventListener('install', (event) => event.waitUntil(install()));

// Old copies are deleted later, by booted(), when this version has proved that it starts.
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// ---------- which version to serve ----------
// GOOD: this copy has reached its menu. SERVE: the name of another copy that the worker serves instead of its
// own, a newer one after "Update now" or an older one after "Go back".
// FROM: what it served before the last "Update now".
const GOOD = './__good', SERVE = './__back', FROM = './__from';      // notes kept inside a version's own cache
let serving = null;                               // promise of the cache name to serve from
async function whichCache() {
  const note = await (await caches.open(VERSION)).match(SERVE);
  const name = note && await note.text();
  return name && await caches.has(name) ? name : VERSION;
}
const current = () => (serving = serving || whichCache());
async function serve(name) {
  await (await caches.open(VERSION)).put(SERVE, new Response(name));
  serving = Promise.resolve(name);
}
async function use(name) {
  if (!(num(name) > num(VERSION)) || !await caches.has(name)) return false;
  await (await caches.open(VERSION)).put(FROM, new Response(await current()));
  await serve(name);
  return true;
}
// What a waiting worker has to offer: its name, or '' if the player has gone back from it.
async function offer() { return await whichCache() === VERSION ? VERSION : ''; }

// The version to go back to: the one that ran before a "use"; else the newest older one that reached its menu.
// Copies from before v68 have no note, so then the newest.
async function previous() {
  if (num(await current()) > num(VERSION)) {
    const note = await (await caches.open(VERSION)).match(FROM), name = note && await note.text();
    return name && await caches.has(name) ? name : VERSION;
  }
  const old = (await caches.keys()).filter((k) => num(k) && num(k) < num(VERSION)).sort((a, b) => num(b) - num(a));
  for (const k of old) if (await (await caches.open(k)).match(GOOD)) return k;
  return old[0] || null;
}
async function goBack() {
  const name = await previous(), from = await current();
  if (!name) return null;
  // The newer version's worker still waits. This note keeps it from serving that version when it takes over.
  if (num(from) > num(VERSION)) await (await caches.open(from)).put(SERVE, new Response(name));
  await serve(name);
  return name;
}
async function booted(version) {
  const name = `buoy-runner-${version}`;
  if (num(name) < num(VERSION) || !await caches.has(name)) return;       // the older version is running: keep everything
  await (await caches.open(name)).put(GOOD, new Response('1'));
  if (name !== VERSION) return;                         // still under the older worker: keep the way back
  for (const k of await caches.keys()) if (num(k) && num(k) < num(VERSION)) await caches.delete(k);
}
async function complete() {
  const cache = await caches.open(VERSION);
  const hits = await Promise.all(PRECACHE.map((u) => cache.match(u)));
  return hits.every(Boolean);
}

// Pages up to v72 ask the new worker to take over at once. Chrome asks for the page's icon within about 0.1 s of the tap on "Update now". If that request arrives just
// as the browser stops the old worker, the old worker starts again, the switch stalls, and a reload in that
// state can stay blank. So let it pass first. `node tools/update-test.mjs --stress 200` counts the stalls.
const SWITCH_PAUSE = 1000;

// ---------- messages from the page ----------
// Plain strings are what pages up to v66 send. Newer pages send { type } and a port for the answer.
self.addEventListener('message', (event) => {
  const type = event.data?.type || event.data;
  const answer = (value) => event.ports[0]?.postMessage(value);
  if (type === 'skipWaiting') event.waitUntil(wait(SWITCH_PAUSE).then(() => self.skipWaiting()));
  const job = {
    worker: async () => VERSION, ready: complete, offer, previous, goBack, serves: current, use: () => use(event.data.name), booted: () => booted(event.data.version),
    version: async () => event.source?.postMessage({ type: 'version', version: await current() }),
  }[type];
  if (job) event.waitUntil(job().then(answer, () => answer(null)));
});

// The Daily Run is gone (v42). A background check left over from older copies clears its badge.
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'daily-badge' && self.navigator.clearAppBadge) event.waitUntil(self.navigator.clearAppBadge().catch(() => {}));
});

// ---------- fetch: cache first, and always an answer ----------
// After one lookup that did not answer, the next ones get less time: the game's files load in several layers,
// and each layer would wait the full time again.
const CACHE_WAIT = 5000, STUCK_WAIT = 1000, PAGE_WAIT = 10000;
let stuck = false;
const OWN = new Set(PRECACHE.map((u) => new URL(u, self.location.href).pathname));

async function fromCache(req) {
  const cache = await caches.open(await current());
  return cache.match(req, { ignoreSearch: true });
}
async function respond(req) {
  const page = req.mode === 'navigate';
  const lookup = fromCache(req).then((r) => r || null, () => null);
  const hit = await within(lookup, stuck ? STUCK_WAIT : CACHE_WAIT);
  stuck = hit === undefined;
  if (hit) return hit;
  try {
    const res = await (page ? within(fetch(req), PAGE_WAIT) : fetch(req));
    if (!res) throw new Error('timeout');
    // A game file is stored only by install, which checks it. Storing it here could mix two versions.
    if (res.ok && res.type === 'basic' && !OWN.has(new URL(req.url).pathname)) {
      const copy = res.clone();
      caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => { /* storage full */ });
    }
    return res;
  } catch (err) {
    // No network: the slow copy is all there is. Keep waiting for the same lookup, a new one would start over.
    const late = await within(lookup.then((r) => r || (page ? fromCache('./index.html') : null)).catch(() => null), CACHE_WAIT);
    if (late) return late;
    if (!page) throw err;
    return new Response(RESCUE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(respond(req));
});

const RESCUE = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Buoy Runner</title>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;gap:14px;padding:24px;box-sizing:border-box;
background:#06172b;color:#f3f9fb;font:500 17px/1.4 system-ui,sans-serif;text-align:center}h1,p{margin:0}
button{font:inherit;font-weight:700;padding:13px;border:0;border-radius:14px;background:#ff6a00;color:#06172b}
button+button{background:#24364a;color:#f3f9fb}</style></head><body>
<h1>Buoy Runner</h1><p>The game could not be opened. Your coins and scores are safe.</p>
<button id="again">Try again</button><button id="repair">Repair (needs internet)</button>
<script>
again.onclick = function () { location.reload(); };
repair.onclick = function () {
  repair.disabled = true; repair.textContent = 'Repairing…';
  var done = function () { location.reload(); };
  setTimeout(done, 4000);
  navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister(); })); })
    .then(function () { return caches.keys(); })
    .then(function (ks) { return Promise.all(ks.map(function (k) { return k.indexOf('buoy-runner-') === 0 && caches.delete(k); })); }).then(done, done);
};
</script></body></html>`;
