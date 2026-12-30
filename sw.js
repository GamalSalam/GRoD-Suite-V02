/* GRoD Suite Service Worker — Offline Shell & Static Asset Cache */
const CACHE_VERSION = 'grod-suite-v4';

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/grod/',
  '/grod/index.html',
  '/grod/handbook.html',
  '/grod/report-guide.html',
  '/gsdyno/',
  '/gsdyno/index.html',
  // Shared styles, database & scripts
  '/css/suite-design.css',
  '/js/suite-motion.js',
  '/js/suite-brand.js',
  '/js/suite-pwa.js',
  '/js/hardware-profiles.js',
  '/js/hardware-profiles-ui.js',
  '/db/suite-db.js',
  '/db/cbal-model.js',
  // GRoD 2.0 styles & scripts
  '/grod/css/style.css',
  '/grod/js/engine/apiTables.js',
  '/grod/js/engine/units.js',
  '/grod/js/engine/gsrodData.js',
  '/grod/js/engine/catalog.js',
  '/grod/js/engine/deviation.js',
  '/grod/js/engine/kinematics.js',
  '/grod/js/engine/fluidAndIpr.js',
  '/grod/js/engine/rodAndApi.js',
  '/grod/js/engine/waveSolver.js',
  '/grod/js/engine/engine.js',
  '/grod/js/engine/expertSystem.js',
  '/grod/js/ui/gsdiagParsers.js',
  '/grod/js/offline/local-engine.js',
  '/grod/js/ui/charts.js',
  '/grod/js/ui/report.js',
  '/grod/js/ui/app.js',
  '/grod/js/ui/wizard.js',
  // GSDyno styles & active scripts
  '/gsdyno/styles.css',
  '/gsdyno/js/parsers.js',
  '/gsdyno/js/wave_solver.js',
  '/gsdyno/js/deviated_solver.js',
  '/gsdyno/js/diagnostics.js',
  '/gsdyno/js/gb_database.js',
  '/gsdyno/js/gb_solver.js',
  '/gsdyno/js/gb_charts.js',
  '/gsdyno/js/quick_access.js',
  '/gsdyno/js/ui.js',
  // Icons & brand assets
  '/newIcon/pwa-192x192.png',
  '/newIcon/pwa-512x512.png',
  '/newIcon/pwa-maskable-512x512.png',
  '/newIcon/apple-touch-icon.png',
  '/newIcon/GRoD_Suite.jpeg',
  '/newIcon/GRoD.png',
  '/newIcon/GSDyno.jpeg',
  '/newIcon/GRod_Suite.ico',
  '/newIcon/GSDyno.ico',
  '/newIcon/about-avatar.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(async (cache) => {
      await Promise.allSettled(
        PRECACHE_URLS.map((url) =>
          fetch(url, { cache: 'reload', credentials: 'same-origin' })
            .then((res) => {
              if (!res || !res.ok || res.redirected) return;
              const ct = res.headers.get('content-type') || '';
              if (!url.endsWith('/') && !url.endsWith('.html') && ct.includes('text/html')) return;
              return cache.put(url, res);
            })
            .catch(() => {})
        )
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('grod-suite-') && key !== CACHE_VERSION)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Navigation requests: network-first so updates land immediately, with full offline fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          if (url.pathname.startsWith('/grod')) {
            return (await caches.match('/grod/index.html')) || caches.match('/index.html');
          }
          if (url.pathname.startsWith('/gsdyno')) {
            return (await caches.match('/gsdyno/index.html')) || caches.match('/index.html');
          }
          return caches.match('/index.html');
        })
    );
    return;
  }

  // Static assets: cache-first with background refresh (stale-while-revalidate)
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.ok && !response.redirected && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
