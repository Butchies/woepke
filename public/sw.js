// Kleiner Service Worker: Oberfläche offline verfügbar, Daten (/api) immer frisch vom Server.
const V = 'woepke-v2';
const SHELL = ['/', '/app.css', '/app.js', '/fonts.css', '/favicon.svg', '/vendor/qrcode.js', '/icons/icon-192.png', '/ausgabe', '/admin.js', '/admin.css', '/vendor/jsQR.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname.startsWith('/downloads/')) return;
  e.respondWith(fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(V).then(c => c.put(r, cp)); } return res; }).catch(() => caches.match(r)));
});
