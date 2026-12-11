/* Filmes para Assistir — Service Worker
   App shell em cache (abre offline). Código do app: rede primeiro (atualiza
   sozinho a cada deploy). Pôsteres e bibliotecas: cache. APIs: sempre rede. */
const VERSION = 'filmes-v34';
const SHELL = [
  './', './index.html', './style.css', './animations.js', './config.js',
  './js/app.js', './js/cloud.js', './js/tmdb.js', './js/merge.js', './js/recap.js', './js/achievements.js', './js/playlist.js',
  './manifest.json', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// banco, login, IA e catálogo nunca passam pelo cache
const isApi = (url) => /(googleapis\.com|firebaseio\.com|firebaseapp\.com|api\.themoviedb\.org|recaptcha)/.test(url.hostname);
const isStatic = (url) => /(cdnjs\.cloudflare\.com|unpkg\.com|fonts\.(googleapis|gstatic)\.com|www\.gstatic\.com|image\.tmdb\.org)/.test(url.hostname);

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (isApi(url) && !/fonts\.googleapis/.test(url.hostname)) return;

  // função de episódios (leva usuário e senha da playlist): nunca guarda em cache
  if (url.origin === self.location.origin && url.pathname.includes('/api/')) return;

  // código do próprio site: rede primeiro, cache se offline
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => caches.match(req).then((r) => r || caches.match('./index.html')))
    );
    return;
  }

  if (!isStatic(url)) return;
  event.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const cached = await cache.match(req);
      if (cached) return cached;
      const res = await fetch(req);
      if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
      return res;
    })
  );
});
