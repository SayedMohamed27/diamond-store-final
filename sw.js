// Diamond Store — service worker for the installable app.
// Keeps the shell (pages, styles, scripts, icons) available offline and serves
// it from the cache instantly, while product data still comes live from Supabase.
const CACHE = 'diamond-app-v49';
const SHELL = [
  './',
  './index.html',
  './product.html',
  './category.html',
  './returns.html',
  './refund.html',
  './shipping.html',
  './warranty.html',
  './privacy.html',
  './terms.html',
  './styles.css',
  './legal.css',
  './login.html',
  './login.css',
  './login.js',
  './app.js',
  './products.js',
  './local-media-map.js',
  './store-data.js',
  './supabase-config.js',
  './manifest.webmanifest',
  './assets/logo.webp',
  './assets/watermark-diamond.webp',
  './assets/product-backdrop.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.allSettled(SHELL.map((url) => cache.add(new Request(url, { cache: 'reload' })))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Product data and admin traffic stay live; only the app shell is cached.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/admin-app/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          return response;
        })
        .catch(() => caches.match(request).then((hit) => hit || caches.match('./index.html')))
    );
    return;
  }

  // Network-first for the shell, scripts and local images: an updated file or
  // product photo appears on the next visit instead of being served stale from
  // the cache. The cache stays as an offline fallback.
  event.respondWith(
    fetch(request, { cache: 'no-cache' })
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          return response;
        }
        return caches.match(request).then((hit) => hit || response);
      })
      .catch(() => caches.match(request).then((hit) => hit))
  );
});
