// Offline support: keep a copy of the app on the device.
const VERSION = 'sheep-counter-v1.2.0';
const FILES = [
  './', 'index.html', 'style.css', 'manifest.json',
  'js/art.js', 'js/store.js', 'js/app.js',
  'patterns/sophie-scarf.json',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/backup.png', 'icons/restore.png'
];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // Online: always fetch the newest version (so updates show straight away). Offline or slow: use the saved copy.
  e.respondWith(caches.open(VERSION).then(function (cache) {
    const net = fetch(e.request, { cache: 'no-cache' }).then(function (res) {
      if (res && res.ok) cache.put(e.request, res.clone());
      return res;
    });
    const timeout = new Promise(function (resolve) { setTimeout(resolve, 3000); });
    return Promise.race([net, timeout]).then(function (res) {
      return res || cache.match(e.request, { ignoreSearch: true }).then(function (hit) { return hit || net; });
    }).catch(function () {
      return cache.match(e.request, { ignoreSearch: true });
    });
  }));
});
