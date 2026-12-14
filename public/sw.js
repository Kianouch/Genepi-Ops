// Service worker : appli utilisable hors ligne + notifications push (iPhone).
const CACHE = 'genepi-v2';
const TILES = 'genepi-tiles';
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.webmanifest', '/icon-192.png'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Tuiles de carte : cache d'abord (utile sur les pistes sans réseau).
  if (/opentopomap|opensnowmap/.test(url.hostname)) {
    e.respondWith(caches.open(TILES).then(async (c) => (await c.match(e.request)) || fetch(e.request).then((r) => { if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; })));
    return;
  }
  if (url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws')) return;
  // Appli : réseau d'abord, cache en secours.
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(async () => (await caches.match(e.request)) || (e.request.mode === 'navigate' ? caches.match('/') : Response.error())));
});
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { d = { title: 'Génépi Ops', body: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Génépi Ops', { body: d.body || '', icon: '/icon-192.png', badge: '/icon-192.png', tag: d.urgent ? 'urgent-' + Date.now() : undefined, requireInteraction: !!d.urgent, data: { url: d.url || '/' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  // La notif peut viser un onglet (ex. bulletin du matin -> /?tab=webcam).
  const url = e.notification.data?.url || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((list) => {
    const c = list[0];
    if (!c) return self.clients.openWindow(url);
    if (url !== '/') c.postMessage({ type: 'open', url });
    return c.focus();
  }));
});
