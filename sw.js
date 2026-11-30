/* Service worker de Aguacates. Se genera con tools/build.mjs (no editar publicar/sw.js a mano). */
const CACHE = 'aguacates-c9d016f71c';
const FILES = [
  "./",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./index.html",
  "./js/core/backup.js",
  "./js/core/csv.js",
  "./js/core/migrate.js",
  "./js/core/repo.js",
  "./js/core/types.js",
  "./js/domain/dates.js",
  "./js/domain/money.js",
  "./js/domain/status.js",
  "./js/domain/text.js",
  "./js/main.js",
  "./js/storage/idb.js",
  "./js/storage/memory.js",
  "./js/ui/app.js",
  "./js/ui/dom.js",
  "./js/ui/env.js",
  "./js/ui/screens.js",
  "./manifest.webmanifest",
  "./styles.css"
];

self.addEventListener('install', (event) => {
  // Guarda TODA la app en la caché para que funcione sin conexión.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('aguacates-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// La app avisa al usuario de que hay versión nueva y, al aceptar, pide activarla.
self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      if (req.mode === 'navigate') return caches.match('./index.html');
      return fetch(req);
    }),
  );
});
