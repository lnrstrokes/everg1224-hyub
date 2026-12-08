/* Evergreen Intel Engine — service worker
 *
 * Strategy summary (deliberate, not default):
 *   - App shell (index.html, manifest, icons)  -> precached at install, cache-first.
 *   - Hashed build assets (/assets/*)          -> stale-while-revalidate.
 *   - Navigations                              -> network-first, fall back to the
 *                                                 cached shell, then /offline.html.
 *   - /api/*                                   -> NEVER cached. Admin-authenticated
 *                                                 intelligence data must not be
 *                                                 served stale or to another session.
 *   - Everything else same-origin              -> stale-while-revalidate.
 *
 * Bump CACHE_VERSION on every release; the activate handler deletes older caches.
 */

const CACHE_VERSION = 'v3';
const SHELL_CACHE = `evergreen-shell-${CACHE_VERSION}`;
const ASSET_CACHE = `evergreen-assets-${CACHE_VERSION}`;

const SHELL_URLS = [
  '/',
  '/index.html',
  '/offline.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-192.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/icons/favicon-32.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      // addAll is atomic: one 404 aborts the whole install. Add individually so a
      // single missing optional asset cannot block the service worker from installing.
      await Promise.all(
        SHELL_URLS.map(async (url) => {
          try {
            const res = await fetch(new Request(url, { cache: 'reload' }));
            if (res.ok) await cache.put(url, res);
          } catch {
            /* offline during install — retried on next update */
          }
        })
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith('evergreen-') && k !== SHELL_CACHE && k !== ASSET_CACHE)
          .map((k) => caches.delete(k))
      );
      if (self.registration.navigationPreload) {
        try {
          await self.registration.navigationPreload.disable();
        } catch {
          /* not supported */
        }
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function isApiRequest(url) {
  return url.pathname.startsWith('/api/');
}

function isHashedAsset(url) {
  return url.pathname.startsWith('/assets/');
}

async function networkFirstNavigation(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const fresh = await fetch(request);
    if (fresh && fresh.ok) {
      cache.put('/index.html', fresh.clone());
    }
    return fresh;
  } catch {
    const cachedShell = (await cache.match('/index.html')) || (await cache.match('/'));
    if (cachedShell) return cachedShell;
    const offline = await cache.match('/offline.html');
    if (offline) return offline;
    return new Response(
      '<!doctype html><meta charset="utf-8"><title>Offline</title><body style="font-family:system-ui;background:#020617;color:#e2e8f0;padding:2rem"><h1>Offline</h1><p>Evergreen Intel Engine needs a connection for this page. Reopen the app once you are back online.</p></body>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((res) => {
      if (res && res.ok && res.type !== 'opaque') {
        cache.put(request, res.clone());
      }
      return res;
    })
    .catch(() => null);
  return cached || (await network) || Response.error();
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Only GET is cacheable; let POST/PUT/DELETE (all the intelligence calls) pass through.
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Cross-origin (YouTube thumbnails, fonts) — do not intercept.
  if (url.origin !== self.location.origin) return;

  // Authenticated intelligence data: always live, never cached.
  if (isApiRequest(url)) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (isHashedAsset(url)) {
    event.respondWith(staleWhileRevalidate(request, ASSET_CACHE));
    return;
  }

  event.respondWith(staleWhileRevalidate(request, ASSET_CACHE));
});
