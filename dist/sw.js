// 오프라인용 캐시: 한 번 연 파일은 저장해 두고, 인터넷이 없으면 저장본을 써요.
const CACHE = 'usual-saviors-v4';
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
      // 코드·데이터(html·js·css·json)는 브라우저 캐시를 그냥 쓰지 말고 서버에 바뀌었는지 물어봐요.
      // 안 그러면 배포 직후 10분 동안 예전 코드가 나와서 새 기능이 안 보여요.
      const code = req.mode === 'navigate' || /\.(html|js|css|json|webmanifest)$/.test(new URL(req.url).pathname);
      const res = await fetch(req, code ? { cache: 'no-cache' } : undefined);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
