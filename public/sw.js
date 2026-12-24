// BrewHive service worker: makes the app work offline.
//
// Strategy: network first for the page itself (so updates arrive as soon as
// you are online), cache first for everything else (built files have hashed
// names, so a cached copy is always the right one). Your brew data never
// passes through here; it lives in IndexedDB on the device. What a server says not to
// keep (no-store) isn't kept: on your own server, sync and links share this address.

// Not 'brewhive-v1': on brewhive.app the root service worker clears that one, left from when
// the app lived at the root.
const CACHE = 'brewhive-app-v1';
const SHELL = ['./', './manifest.webmanifest', './favicon.svg'];

const scope = new URL('./', self.location.href).pathname;
const keepable = (response) => response.ok && !/no-store/.test(response.headers.get('cache-control') || '');

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    // Only the app's own page is kept as the app: your own server has pages for public recipes too.
    const isApp = [scope, scope + 'index.html'].includes(url.pathname);
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (isApp && keepable(response)) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put('./', copy));
          }
          return response;
        })
        .catch(() => caches.match('./')),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (keepable(response)) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    }),
  );
});
