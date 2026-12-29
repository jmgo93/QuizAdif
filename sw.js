// Service worker: app-shell offline. Sube CACHE al desplegar cambios.
const CACHE = 'quizmaster-v24';
const SHELL = [
  './', './index.html', './manifest.webmanifest',
  './js/app.js', './js/db.js', './js/model.js', './js/quiz.js', './js/ui.js', './js/views.js', './js/visuals.js',
  './js/packs.js', './js/pack-crypto.js', './js/transfer.js', './js/views-packs.js', './js/profiles.js', './js/analytics.js', './js/ai-study.js', './js/charts.js', './js/views-stats.js', './js/views-ai.js', './js/views-profiles.js', './packs/index.json', './vendor/tailwindcss.js',
  './icons/favicon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Navegación → network-first (para recibir actualizaciones), resto → stale-while-revalidate.
self.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET') return;

  if (request.mode === 'navigate') {
    e.respondWith(fetch(request).catch(() => caches.match('./index.html')));
    return;
  }
  // Paquetes → network-first: siempre la versión vigente; la copia permite desbloquear sin conexión si ya se descargó.
  if (new URL(request.url).pathname.includes('/packs/')) {
    e.respondWith(fetch(request).then(res => {
      if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(request, copy))); }
      return res;
    }).catch(async () => (await caches.match(request)) ?? Response.error()));
    return;
  }
  e.respondWith(
    caches.match(request).then(hit => {
      const net = fetch(request).then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(request, copy)); }
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
