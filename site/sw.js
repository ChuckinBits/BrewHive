// brewhive.app's root service worker. The app used to live at brewhive.app/ with its own service
// worker here; it now lives at ./app/, with its service worker there. This one takes over from the
// old one in browsers that had it: it clears the old cache, and when an old installed copy opens
// brewhive.app/ offline, it sends it on to ./app/, which works offline. Online, the landing page
// does the same (site.js). It never touches ./app/: that has its own service worker.

const OLD_CACHE = 'brewhive-v1';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.delete(OLD_CACHE).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.mode !== 'navigate') return;
  const app = new URL('./app/', self.registration.scope);
  if (request.url.startsWith(app.href)) return;
  event.respondWith(fetch(request).catch(() => Response.redirect(app.href, 302)));
});
