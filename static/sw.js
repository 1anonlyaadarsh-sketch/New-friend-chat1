const CACHE_NAME = 'friend-chat-v2';

const PRECACHE_URLS = [
  '/',
  '/static/style.css',
  '/static/app.js',
  'https://fonts.googleapis.com/css2?family=Share+Tech+Mono&family=Fira+Code:wght@400;500;600;700&display=swap'
];

// Install — precache core assets and skip waiting immediately
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(PRECACHE_URLS);
    })
  );
  self.skipWaiting();
});

// Activate — clean old caches and claim clients immediately
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      );
    })
  );
  self.clients.claim();
});

// Fetch — cache-first strategy: serve from cache, fall back to network
self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Skip non-GET requests and WebSocket upgrades
  if (request.method !== 'GET') return;
  if (request.url.includes('/ws')) return;
  if (request.url.includes('/api/')) return;

  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }

      return fetch(request).then((networkResponse) => {
        // Don't cache opaque responses or errors
        if (!networkResponse || networkResponse.status !== 200) {
          // For opaque responses (cross-origin like fonts), still cache them
          if (networkResponse && networkResponse.type === 'opaque') {
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(request, responseToCache);
            });
          }
          return networkResponse;
        }

        const responseToCache = networkResponse.clone();
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(request, responseToCache);
        });

        return networkResponse;
      }).catch(() => {
        // If both cache and network fail, return a basic offline response for HTML
        if (request.headers.get('accept') && request.headers.get('accept').includes('text/html')) {
          return caches.match('/');
        }
      });
    })
  );
});
