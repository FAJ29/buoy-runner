// Buoy Runner service worker: precaches the game so it runs offline.
// Bump VERSION whenever any precached file changes, or players keep the old copy.
const VERSION = 'buoy-runner-v41';

const PRECACHE = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './src/main.js',
  './src/audio.js',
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
  './src/post.js',
  './src/water.js',
  './src/atmosphere.js',
  './src/scenery.js',
  './src/boss.js', './src/taps.js',
  './src/board.js',
  './vendor/three.module.js',
  './vendor/three.core.js',
  './vendor/addons/loaders/GLTFLoader.js',
  './vendor/addons/utils/BufferGeometryUtils.js',
  './vendor/addons/utils/SkeletonUtils.js',
  './assets/models/buoy_bot.glb',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/icons/apple-touch-icon.png',
  './assets/icons/apple-touch-icon-180.png',
  './assets/thumbs/skin_engineer.png',
  './assets/thumbs/skin_racer.png',
  './assets/thumbs/skin_astronaut.png',
  './assets/thumbs/skin_explorer.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      // Normal HTTP caching, so files the page has just loaded are not downloaded twice.
      // cache: 'reload' skips the browser's HTTP cache. Without it, a file the browser fetched in
      // the last 10 minutes (GitHub Pages caches for 600 s) could be stored here in its OLD version.
      .then((cache) => cache.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' }))))
      // Copies from v10 or older have no "Update now" button, so for them switch over straight away.
      .then(() => caches.keys())
      .then((keys) => {
        const old = keys.some((k) => { const m = /^buoy-runner-v(\d+)$/.exec(k); return m && Number(m[1]) <= 10; });
        if (old) return self.skipWaiting();
      }),
      // No skipWaiting here: the new version waits until the player taps "Update now"
      // or the app is closed, so a run in progress is never swapped out from under them.
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
  if (event.data === 'version') event.source?.postMessage({ type: 'version', version: VERSION });
  // The page reports which day's Daily Run was played; kept for the background badge check.
  if (event.data && event.data.type === 'daily') {
    event.waitUntil(caches.open('buoyrunner-state').then((c) =>
      c.put('./__daily', new Response(JSON.stringify({ date: event.data.date, played: event.data.played })))));
  }
});

// Android, installed app: about twice a day, put the "1" badge back if today's Daily Run is unplayed.
self.addEventListener('periodicsync', (event) => {
  if (event.tag !== 'daily-badge' || !self.navigator.setAppBadge) return;
  event.waitUntil((async () => {
    const res = await (await caches.open('buoyrunner-state')).match('./__daily');
    const st = res ? await res.json() : null;
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (!st || st.date !== today || !st.played) await self.navigator.setAppBadge(1);
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('buoy-runner-') && k !== VERSION)
        .map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Cache first; anything not precached is fetched and kept for next time.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    } catch (err) {
      if (req.mode === 'navigate') {
        const page = await cache.match('./index.html');
        if (page) return page;
      }
      throw err;
    }
  })());
});
