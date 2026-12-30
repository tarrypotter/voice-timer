/* 보이스 타이머 — 서비스워커
   - 앱 셸·모듈·아이콘은 설치할 때 미리 캐시
   - HTML은 네트워크 우선(새 버전 유지), 실패하면 캐시
   - 나머지 같은 출처 파일은 캐시 우선
   - LLM API(다른 출처) 요청은 건드리지 않고 그대로 통과
   버전 키를 올리면 이전 캐시는 activate에서 지운다. */
const VERSION = 'voice-timer-v17b';
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@600;700&display=swap';
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];
const SHELL = [
  './',
  './index.html',
  './nlu.js?v=2.3.0b',
  './llm.js?v=2.3.0b',
  './ear/ear.js?v=2.3.0b',
  './ear/worker.js?v=2.3.0b',
  './ear/core.js?v=2.3.0b',
  './ear/words.js?v=2.3.0b',
  './ear/ort.mjs?v=2.3.0b',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon-180.png',
  './icons/favicon-32.png',
  FONT_CSS
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await Promise.all(SHELL.map(url =>
      cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
    ));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(k => k.startsWith('voice-timer-') && k !== VERSION)
      .map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

async function putSafe(cache, request, response) {
  try { await cache.put(request, response.clone()); } catch (e) { /* no-store 등 */ }
}

async function handle(request) {
  const cache = await caches.open(VERSION);
  const url = new URL(request.url);

  /* 웹폰트(Chakra Petch): 같은 출처가 아니어도 캐시 우선으로 오프라인에서도 각진 숫자 유지 */
  if (FONT_HOSTS.indexOf(url.hostname) >= 0) {
    const fhit = await cache.match(request);
    if (fhit) return fhit;
    try {
      const res = await fetch(request);
      if (res && (res.ok || res.type === 'opaque')) await putSafe(cache, request, res);
      return res;
    } catch (e) {
      return fhit || Response.error();
    }
  }

  if (url.origin !== self.location.origin) return fetch(request);

  /* 듣기 파일(91MB)은 앱이 따로 저장하고 관리한다: 버전이 올라도 다시 받지 않게 여기서는 담지 않는다 */
  if (url.pathname.indexOf('/ear/m1/') >= 0) return fetch(request);

  const isDoc = request.mode === 'navigate' ||
    (request.headers.get('accept') || '').includes('text/html');

  if (isDoc) {
    try {
      /* HTML은 HTTP 캐시를 건너뛰고 항상 최신을 받아 둔다(배포 직후 갱신) */
      const fresh = await fetch(request, { cache: 'no-store' });
      if (fresh && fresh.ok) await putSafe(cache, request, fresh);
      return fresh;
    } catch (e) {
      return (await cache.match(request)) || (await cache.match('./index.html')) || Response.error();
    }
  }

  const hit = await cache.match(request, { ignoreSearch: false });
  if (hit) return hit;
  try {
    const res = await fetch(request);
    if (res && res.ok) await putSafe(cache, request, res);
    return res;
  } catch (e) {
    return Response.error();
  }
}

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  event.respondWith(handle(event.request));
});

/* 알림을 누르면 열려 있는 앱으로 이동 */
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url.indexOf(self.registration.scope) === 0) {
        await c.focus();
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
