// Luma Fits PWA shell cache. Business records are never cached by the service
// worker; offline checkout uses the explicit IndexedDB queue in offline-store.js.
const CACHE_NAME = 'luma-fits-shell-v9';
const SHELL_FILES = [
  '/index.html',
  '/sales.html',
  '/owner.html',
  '/finance.html',
  '/habits.html',
  '/school.html',
  '/trading.html',
  '/owner-reports.html', '/goals.html', '/css/goals.css',
  '/css/habits.css',
  '/css/school.css',
  '/css/trading.css',
  '/css/owner-reports.css',
  '/css/finance.css',
  '/css/owner.css',
  '/css/style.css',
  '/js/api.js',
  '/js/offline-store.js',
  '/js/ui.js',
  '/js/firebase-config.js',
  '/manifest.json',
];
const OPTIONAL_EXTERNAL_ASSETS = [
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js',
  'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(SHELL_FILES).catch((err) => console.warn('[PWA] Some shell files could not be cached:', err));
    // Third-party libraries are optional during install: if a CDN is unavailable,
    // the install must still complete. Offline barcode-camera scanning may be
    // unavailable until the QR library has successfully been cached.
    await Promise.all(OPTIONAL_EXTERNAL_ASSETS.map(async (url) => {
      try { await cache.add(url); } catch (err) { console.warn('[PWA] Optional asset not cached:', url, err); }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith('luma-fits-shell-') && name !== CACHE_NAME).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Never intercept API requests: sales must be explicitly queued and synced.
  if (url.pathname.includes('/api/')) return;

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response && response.ok && (url.origin === self.location.origin || OPTIONAL_EXTERNAL_ASSETS.includes(url.href))) {
        const cache = await caches.open(CACHE_NAME);
        cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    } catch (err) {
      if (url.origin === self.location.origin) {
        const fallback = await caches.match('/sales.html');
        if (fallback && (url.pathname === '/' || url.pathname.endsWith('/sales.html'))) return fallback;
      }
      throw err;
    }
  })());
});
