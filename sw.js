const CACHE_NAME = 'kuis-sketch-v6-4-43-modular';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './css/01-variables.css',
  './css/02-layout-nav.css',
  './css/03-components.css',
  './css/04-quiz.css',
  './css/05-passage-types.css',
  './css/06-footer-responsive.css',
  './css/07-media-lightbox.css',
  './css/08-validator.css',
  './css/09-animations.css',
  './css/10-handdrawn.css',
  './js/theme-init.js',
  './js/01-config.js',
  './js/02-theme.js',
  './js/03-storage-utils.js',
  './js/04-state-dom.js',
  './js/05-navigation.js',
  './js/06-html-sanitizer.js',
  './js/07-html-dom-utils.js',
  './js/08-docx-rules.js',
  './js/09-docx-tokens.js',
  './js/10-docx-media-loader.js',
  './js/10b-file-converter.js',
  './js/11-docx-parser.js',
  './js/12-quiz-engine.js',
  './js/13-validator-core.js',
  './js/14-validator-ui.js',
  './js/15-validator-draft.js',
  './js/17-bank-soal.js',
  './js/18-auth-admin.js',
  './js/16-main.js'
];
const OPTIONAL_PRECACHE = [
  'https://cdn.jsdelivr.net/npm/mammoth@1/mammoth.browser.min.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.allSettled(
      APP_SHELL.map(async (url) => {
        const res = await fetch(url, { cache: 'no-cache' });
        if (res.ok) await cache.put(url, res);
      })
    );
    await Promise.allSettled(
      OPTIONAL_PRECACHE.map(async (url) => {
        const res = await fetch(url);
        if (res.ok || res.type === 'opaque') await cache.put(url, res);
      })
    );
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const reqUrl = new URL(request.url);
  if (reqUrl.protocol !== 'http:' && reqUrl.protocol !== 'https:') return;
  if (reqUrl.origin === self.location.origin && reqUrl.pathname.startsWith('/api/')) return;
  if (reqUrl.hostname.endsWith('.supabase.co')) return;

  // HTML, JS, dan CSS milik aplikasi: utamakan jaringan agar pembaruan kode langsung aktif,
  // fallback ke cache saat offline.
  const isSameOriginCode =
    reqUrl.origin === self.location.origin &&
    (request.mode === 'navigate' || /\.(?:html|js|css|json)$/i.test(reqUrl.pathname));

  if (isSameOriginCode) {
    event.respondWith((async () => {
      try {
        const netRes = await fetch(request, { cache: 'no-cache' });
        if (netRes.ok) {
          const cache = await caches.open(CACHE_NAME);
          const cacheKey = request.mode === 'navigate' ? './index.html' : request;
          cache.put(cacheKey, netRes.clone());
        }
        return netRes;
      } catch {
        return (
          (await caches.match(request)) ||
          (request.mode === 'navigate' ? await caches.match('./index.html') : Response.error())
        );
      }
    })());
    return;
  }

  // Aset statis, font, dan pustaka Mammoth: utamakan cache, simpan ke cache saat pertama diambil
  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;

    try {
      const netRes = await fetch(request);
      if (netRes && (netRes.ok || netRes.type === 'opaque')) {
        const cache = await caches.open(CACHE_NAME);
        cache.put(request, netRes.clone());
      }
      return netRes;
    } catch {
      return Response.error();
    }
  })());
});
