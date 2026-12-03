// Service Worker for the branded panel PWA
const CACHE_NAME = 'reteia-panel-v1';

// Default shell and assets; actual PWA icons come from /manifest.json dynamically.
// '/admin' se excluye a propósito: es dinámica y requiere sesión; precachearla
// rompe el flujo de login (el SW servía la página de login cacheada tras el
// POST de autenticación) y fallaba navegaciones en Chromium.
const PRECACHE_ASSETS = [
  '/manifest.json',
];

const API_PREFIXES = ['/admin/api/', '/health', '/api/v1/'];

function isApiRequest(url) {
  return API_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
}

function isStaticAsset(url) {
  return url.pathname.startsWith('/static/') || url.pathname.startsWith('/icons/');
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name !== CACHE_NAME)
            .map((name) => caches.delete(name))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function getBrandFromCache() {
  try {
    const cached = await caches.match('/api/v1/instance-info');
    if (cached) {
      const data = await cached.json();
      return data.brand || {};
    }
  } catch {
    // fallthrough
  }
  return {};
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Only cache same-origin GET requests.
  if (request.method !== 'GET' || url.origin !== self.location.origin) {
    return;
  }

  // Cache instance-info so the SW can read brand data offline.
  if (url.pathname === '/api/v1/instance-info') {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return networkResponse;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Dynamic APIs: always network.
  if (isApiRequest(url)) {
    return;
  }

  // Static assets: cache-first with background revalidation.
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const fetchPromise = fetch(request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.ok) {
              const clone = networkResponse.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
            }
            return networkResponse;
          })
          .catch(() => cached);
        return cached || fetchPromise;
      })
    );
    return;
  }

  // Rutas del panel: siempre red (son dinámicas y dependen de la sesión).
  // El SW nunca debe servir ni cachear HTML del panel para no interferir
  // con login/logout ni servir contenido de otro usuario/estado.
  if (request.mode === 'navigate' && url.pathname.startsWith('/admin')) {
    return;
  }

  // Navigation / shell: stale-while-revalidate with fallback to cache.
  event.respondWith(
    caches.match(request).then((cached) => {
      const fetchPromise = fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return networkResponse;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })
  );
});

// Basic push notification support using brand data when available.
self.addEventListener('push', (event) => {
  if (!event.data) return;

  event.waitUntil(
    getBrandFromCache().then((brand) => {
      const panelTitle = brand.panel_title || brand.company_name || 'Panel';
      const icon = brand.logo_path ? brand.logo_path.replace(/^public\//, '/static/') : '/icons/reteia-192x192.png';
      const badge = brand.favicon_path ? brand.favicon_path.replace(/^public\//, '/static/') : '/icons/reteia-maskable-192x192.png';

      let payload;
      try {
        payload = event.data.json();
      } catch {
        payload = { title: panelTitle, body: event.data.text() };
      }

      const title = payload.title || panelTitle;
      const options = {
        body: payload.body || 'Nueva notificación del panel',
        icon,
        badge,
        data: payload.data || { url: '/admin' },
      };
      return self.registration.showNotification(title, options);
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/admin';
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url === url && 'focus' in client) {
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(url);
        }
      })
  );
});
