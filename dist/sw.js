// 오프라인용 캐시: 한 번 연 파일은 저장해 두고, 인터넷이 없으면 저장본을 써요.
const CACHE = 'usual-saviors-v2';
self.addEventListener('install', e => self.skipWaiting());
// 이름이 다른(예전 버전) 캐시는 지우고 지금 캐시만 남겨요
self.addEventListener('activate', e => e.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || !req.url.startsWith(self.location.origin)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
