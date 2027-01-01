// 全ファイルを最初に保存し、以後は保存したものから開く。
// ファイルを差し替えたら VERSION を必ず変える。
const VERSION = '2027-01-01b';
const PREFIX = 'tabimado-';
const CACHE = PREFIX + VERSION;
const FILES = ['./index.html', './app.css', './app.js', './sync.js', './photo.js', './kiroku.js', './tori.js', './gazo.js', './joei.js', './shashin.json', './data.json', './hon.json', './michi.json', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('message', e => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(e.request.mode === 'navigate' ? './index.html' : e.request, { ignoreSearch: true });
    return hit || fetch(e.request);
  })());
});
