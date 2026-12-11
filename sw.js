/* غيث الرحمن — Service Worker
   Shell: cache-first. Data + fonts: cache-first (immutable per version).
   quran.com API: network-first with cache fallback.
   verses.quran.com audio: cache-first (streamed once, kept for offline).
   verses.quran.foundation fonts: cache-first (page fonts, streamed once, kept). */

const VERSION = 'v158';
const SHELL_CACHE = `shell-${VERSION}`;
const RUNTIME_CACHE = `runtime-${VERSION}`;
// اللي المستخدم نزّله (بيانات، خطوط المصحف، صوت) في كاش ثابت من غير رقم نسخة: تحديث التطبيق
// ما بيمسحوش أبدًا. المستخدم هو الوحيد اللي يمسحه (مسح بيانات الموقع من المتصفح أو التطبيق).
const DATA_CACHE = 'data-persist';
const isUserData = (url) => (url.origin === self.location.origin && /\/(data|fonts)\//.test(url.pathname)) ||
  url.hostname === 'verses.quran.com' || url.hostname === 'verses.quran.foundation' ||
  url.hostname === 'mirrors.quranicaudio.com';

const SHELL_URLS = [
  './',
  './index.html',
  './assets/ex1-36fd28f2.js',
  './assets/exam-e71b62dd.js',
  './teacher.html',
  './tasmee.html',
  './manifest.webmanifest',
  './icons/mark.svg',
  './icons/mark-192.png',
  './icons/mark-512.png',
  './data/meta.json',
  './data/credits.json',
  './data/glyphs.json',
  './licenses/OFL-AmiriQuran.txt',
  './licenses/OFL-IBMPlexSansArabic.txt'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_URLS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(async (keys) => {
      const stale = keys.filter((k) => /^(shell|runtime)-/.test(k) && !k.endsWith(VERSION));
      // نقل اللي اتنزّل قبل كده في الكاش القديم للكاش الثابت قبل ما القديم يتمسح
      const keep = await caches.open(DATA_CACHE);
      for (const k of stale) {
        const old = await caches.open(k);
        for (const req of await old.keys()) {
          if (!isUserData(new URL(req.url)) || await keep.match(req)) continue;
          const res = await old.match(req);
          if (res) await keep.put(req, res);
        }
      }
      await Promise.all(stale.map((k) => caches.delete(k)));
    }).then(() => self.clients.claim())
  );
});

function cacheFirst(request) {
  const target = isUserData(new URL(request.url)) ? DATA_CACHE : RUNTIME_CACHE;
  return caches.match(request, { ignoreSearch: false }).then((hit) => {
    if (hit) return hit;
    return fetch(request).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(target).then((c) => c.put(request, copy));
      }
      return res;
    });
  });
}

// ملفات البيانات: بنرجّع النسخة المحفوظة فورًا (تشتغل أوفلاين)، ونحدّثها في الخلفية لو السيرفر عنده أحدث،
// عشان الكاش الثابت ما يفضلش على بيانات قديمة بعد أي نشر جديد.
function staleWhileRevalidate(request) {
  return caches.open(DATA_CACHE).then((cache) =>
    cache.match(request).then((hit) => {
      const net = fetch(request, { cache: 'no-cache' }).then((res) => {
        if (res && res.ok) cache.put(request, res.clone());
        return res;
      });
      if (hit) { net.catch(() => {}); return hit; }
      return net;
    })
  );
}

function networkFirst(request) {
  return fetch(request)
    .then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(RUNTIME_CACHE).then((c) => c.put(request, copy));
      }
      return res;
    })
    .catch(() => caches.match(request));
}

// الصفحة تبعتلنا أسماء أصول البناء (JS/CSS بالأسماء المولّدة) بعد ما نسجّل،
// عشان الأوفلاين يشتغل من أول زيارة مش من تاني زيارة.
self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'CACHE_URLS' && Array.isArray(data.urls) && data.urls.length) {
    event.waitUntil(
      Promise.all([caches.open(RUNTIME_CACHE), caches.open(DATA_CACHE)]).then(([run, keep]) =>
        Promise.all(data.urls.map((u) => (isUserData(new URL(u, self.location.origin)) ? keep : run).add(u).catch(() => null)))
      )
    );
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    // فتح التطبيق نفسه: الشبكة الأول عشان أي نشر جديد يبان فورًا، والكاش لو مفيش نت.
    // قبل كده كان كاش-فرست، فأي زيارة بعد نشر جديد كانت بتجيب index.html قديم
    // بيشاور على ملفات JS/CSS اتمسحت من السيرفر = شاشة بيضا.
    if (request.mode === 'navigate') {
      event.respondWith(
        fetch(request)
          .then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(SHELL_CACHE).then((c) => c.put('./index.html', copy).catch(() => {}));
            }
            return res;
          })
          .catch(() => caches.match('./index.html').then((hit) => hit || caches.match('./')))
      );
      return;
    }
    // Vite hashed assets, data files, fonts, icons: cache-first
    event.respondWith(/\/data\//.test(url.pathname) ? staleWhileRevalidate(request) : cacheFirst(request));
    return;
  }
  if (url.hostname === 'api.quran.com') {
    event.respondWith(networkFirst(request));
    return;
  }
  if (url.hostname === 'verses.quran.com' || url.hostname === 'verses.quran.foundation' || url.hostname === 'mirrors.quranicaudio.com') {
    event.respondWith(cacheFirst(request));
    return;
  }
});
