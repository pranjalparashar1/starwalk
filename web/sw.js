// The deploy puts the commit in place of the build, so that installed copies see there is a new version.
// Scale and StandBy live at the same address: every name here starts with "starwalk-", and only those are deleted.
const BUILD = '__BUILD__', PREFIX = 'starwalk-app-', NAME = PREFIX + BUILD;
const FILES = ['./', './index.html', './app.css', './app.js', './core.js', './sky.js', './store.js', './recorder.js', './report.js', './route.js', './streets.js', './example.js',
  './manifest.webmanifest', './icons/icon.svg', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(NAME)
  .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((all) => Promise.all(all.filter((n) => n.startsWith(PREFIX) && n !== NAME).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
// From the phone first, so that it opens without a connection
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(NAME), hit = await cache.match(e.request.mode === 'navigate' ? './index.html' : e.request);
    return hit || fetch(e.request);
  })());
});
