// Service worker: оболонка застосунку працює без мережі. Дані лежать в IndexedDB, тут – лише статика.
const VERSION = '__VERSION__';
const SHELL = `shell-${VERSION}`;
// Кеш рушія прив'язано до вмісту його файлів: новий рушій – нове ім'я, старий кеш прибирається в activate.
const ENGINE = 'engine-__ENGINE__';
const PRECACHE = "__PRECACHE__";

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(Array.isArray(PRECACHE) ? PRECACHE : ['/'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== ENGINE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // API Chess.com не кешуємо
  if (url.pathname.startsWith('/engine/')) {
    e.respondWith(caches.open(ENGINE).then(async (c) => {
      const hit = await c.match(req, { ignoreVary: true });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    }));
    return;
  }
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) caches.open(SHELL).then((c) => c.put('/', res.clone()));
      return res;
    }).catch(() => caches.match('/', { cacheName: SHELL }).then((r) => r || Response.error())));
    return;
  }
  e.respondWith(caches.match(req, { ignoreVary: true }).then((hit) => hit || fetch(req).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(SHELL).then((c) => c.put(req, copy));
    }
    return res;
  })));
});
