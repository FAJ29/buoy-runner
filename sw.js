// Buoy Runner service worker: precaches the game so it runs offline.
// Bump VERSION whenever any precached file changes, or players keep the old copy.
const VERSION = 'buoy-runner-v11';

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
  './assets/thumbs/skin_engineer.png',
  './assets/thumbs/skin_racer.png',
  './assets/thumbs/skin_astronaut.png',
  './assets/thumbs/skin_explorer.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      // Normal HTTP caching, so files the page has just loaded are not downloaded twice.
      .then((cache) => cache.addAll(PRECACHE)),
      // No skipWaiting here: the new version waits until the player taps "Update now"
      // or the app is closed, so a run in progress is never swapped out from under them.
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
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
