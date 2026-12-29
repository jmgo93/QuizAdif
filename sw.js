// Service worker: app-shell offline y recordatorios. Sube CACHE al desplegar cambios.
importScripts('./js/reminder-core.js');
const CACHE = 'quizmaster-v25';
const SHELL = [
  './', './index.html', './manifest.webmanifest', './css/m3.css',
  './js/app.js', './js/db.js', './js/model.js', './js/quiz.js', './js/ui.js', './js/views.js', './js/visuals.js',
  './js/packs.js', './js/pack-crypto.js', './js/transfer.js', './js/views-packs.js', './js/profiles.js', './js/analytics.js', './js/ai-study.js', './js/charts.js', './js/views-stats.js', './js/views-ai.js', './js/views-profiles.js', './js/icons.js', './js/exam-config.js', './js/views-exam.js', './js/reminder-core.js', './js/reminders.js', './js/views-settings.js', './js/install.js', './packs/index.json', './vendor/tailwindcss.js', './vendor/roboto-flex.woff2',
  './icons/favicon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/badge-96.png',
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

// ---- Recordatorios: los guarda js/reminders.js, uno por perfil ----
const reminders = (mode, fn) => new Promise((res, rej) => {
  const r = indexedDB.open('quiz-recordatorios', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('r', { keyPath: 'id' });
  r.onerror = () => rej(r.error);
  r.onsuccess = () => {
    const t = r.result.transaction('r', mode), q = fn(t.objectStore('r'));
    t.oncomplete = () => { r.result.close(); res(q.result); };
    t.onerror = () => { r.result.close(); rej(t.error); };
  };
});
let checking = Promise.resolve(); // de uno en uno: dos avisos simultáneos no deben duplicar la notificación
const remind = () => (checking = checking.then(async () => {
  if (Notification.permission !== 'granted') return;
  for (const rec of await reminders('readonly', s => s.getAll())) {
    const now = Date.now();
    if (!self.Recordatorio.isDue(rec, now)) continue;
    await reminders('readwrite', s => s.put({ ...rec, shown: now }));
    const { title, body } = self.Recordatorio.message(rec, now);
    await self.registration.showNotification(title, { body, lang: 'es', tag: `recordatorio-${rec.id}`, icon: './icons/icon-192.png', badge: './icons/badge-96.png', data: { url: './index.html#/home' } });
  }
}).catch(e => console.warn('Recordatorio', e)));

self.addEventListener('periodicsync', e => { if (e.tag === 'recordatorio') e.waitUntil(remind()); });
self.addEventListener('message', e => { if (e.data === 'recordatorio') e.waitUntil(remind()); });
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' }); // una sesión a medias no se interrumpe: solo se trae al frente
    return open ? open.focus() : self.clients.openWindow(e.notification.data?.url ?? './index.html');
  })());
});
