// v6: halaman diambil dari jaringan dulu (supaya update aplikasi langsung sampai, tidak nyangkut di versi lama),
// cache hanya cadangan saat offline. Data/API (/sb/...) tidak pernah di-cache.
// Ditambah: notifikasi push (chat grup) yang bisa membangunkan HP / tab walau aplikasi tertutup.
const CACHE_NAME = 'gc-barber-v6';

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(['/', '/index.html']).catch(() => {})));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/sb/')) return;
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(res => { const copy = res.clone(); caches.open(CACHE_NAME).then(c => c.put('/index.html', copy)); return res; })
        .catch(() => caches.match('/index.html'))
    );
  }
});

// ---- Notifikasi push ----
self.addEventListener('push', event => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { body: event.data ? event.data.text() : '' }; }
  const title = d.title || 'Chat GC Barber';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: d.body || 'Ada pesan baru',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: d.tag || 'gc-chat',
      renotify: true,          // pesan baru dengan tag sama tetap berbunyi / bergetar
      vibrate: [200, 100, 200],
      requireInteraction: false,
      data: { url: d.url || '/' },
    })
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const c of list) {
        if ('focus' in c) return c.focus();
      }
      return self.clients.openWindow(target);
    })
  );
});
