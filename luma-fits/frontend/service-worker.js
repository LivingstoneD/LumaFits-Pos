// Minimal service worker: makes the app installable and lets the shell
// (HTML/CSS/JS) load even with a flaky connection. API calls always go to
// the network — we never want to serve stale sales/inventory data.

const CACHE_NAME = 'luma-fits-shell-v1';
const SHELL_FILES = [
  '/index.html',
  '/css/style.css',
  '/js/api.js',
  '/js/ui.js',
  '/js/firebase-config.js',
  '/manifest.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_FILES).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Never cache API calls — always hit the network so data is live.
  if (url.pathname.includes('/api/')) {
    return;
  }

  // Cache-first for the app shell; fall back to network, then cache on success.
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((response) => {
        if (response.ok && event.request.method === 'GET') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      }).catch(() => cached);
    })
  );
});
