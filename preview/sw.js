/* service worker للنسخة التجريبية — نطاقه /preview/ بس.
   بيخدم ملفات /preview/ من نفس المسار، وأي حاجة تانية بيجيبها من أصل الريبو
   (الملف الأصلي) من غير ما ياخد نسخة تانية منه. */
const BASE = new URL('./', self.location).pathname;      // /quran-app/preview/ أو /preview/
const PARENT = BASE.replace(/preview\/$/, '');           // /quran-app/ أو /
const CACHE = 'preview-v21';

const SHELL = [
  'index.html',
  'asr-ui.js',
  'asr-worker.js',
  'vendor/sherpaw/index.js',
  'vendor/sherpaw/preloader.js',
  'vendor/sherpaw/tokens-wFJ0vjND.js',
  'vendor/sherpaw/prebuilt/asr.wasm'
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.all(SHELL.map((f) =>
      c.add(new Request(BASE + f, { cache: 'reload' })).catch(() => {})));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => /^preview-/.test(k) && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(BASE)) return;

  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    const rest = url.pathname.slice(BASE.length) + url.search;
    let res = await fetch(BASE + rest, { credentials: 'same-origin' });
    if (!res || res.status === 404) res = await fetch(PARENT + rest, { credentials: 'same-origin' });
    if (res && res.ok && res.status === 200) {
      try { c.put(e.request, res.clone()); } catch (_) {}
    }
    return res;
  })());
});
