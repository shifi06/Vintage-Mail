// ============================================================
// Vintage Mail — Service Worker
// ------------------------------------------------------------
// Cache-first untuk aset statis aplikasi (shell), network-only untuk
// Supabase (jangan pernah cache respons API/auth).
// Naikkan CACHE_VERSION saat deploy untuk membuang cache lama.
// ============================================================

const CACHE_VERSION = 'vm-v2';
const CACHE_NAME = 'vintage-mail-' + CACHE_VERSION;

const SHELL = [
  './',
  'index.html',
  'read.html',
  'css/styles.css',
  'js/config.js',
  'js/validate.js',
  'js/ui.js',
  'js/supabaseClient.js',
  'js/auth.js',
  'js/api.js',
  'js/app.js',
  'favicon.svg',
  'manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(SHELL.map((url) => cache.add(new Request(url, { cache: 'reload' }))))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Jangan pernah cache API Supabase / Edge Functions / CDN pihak ketiga.
  if (url.origin !== self.location.origin) return;

  // Navigasi: network-first, fallback ke cache shell.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match('index.html'))
    );
    return;
  }

  // Aset statis: cache-first + update di background.
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
