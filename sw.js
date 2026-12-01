// 앱 화면 파일을 저장해 두어 빠르게 열리게 해요. 영상 연결·AI는 인터넷이 필요해요.
const CACHE = 'studyroom-v11';
const SHELL = ['./', './index.html', './css/style.css', './js/app.js', './js/planner.js', './js/schedule-data.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // 다른 사이트(영상 연결, AI, 음악)는 건드리지 않음
  // 먼저 인터넷에서 새 파일을 받고, 안 되면 저장해 둔 파일을 보여줘요.
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request).then((r) => r || caches.match('./index.html'))));
});
