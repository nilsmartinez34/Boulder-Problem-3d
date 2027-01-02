// Service worker : le jeu reste jouable hors ligne après la première visite.
const CACHE = 'bloc3d-v1';
const SHELL = ['./', './manifest.webmanifest', './icon.svg', './icon-192.png', './version.json'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL);
    // Les fichiers compilés ont un nom haché : on les lit dans la page puis dans le script principal.
    const found = new Set();
    const collect = (text) => {
      for (const [, file] of text.matchAll(/assets\/([\w.-]+\.(?:js|css))/g)) found.add(`./assets/${file}`);
    };
    collect(await (await cache.match('./')).text());
    for (const url of [...found].filter((u) => u.endsWith('.js'))) collect(await (await fetch(url)).text());
    await cache.addAll([...found]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('bloc3d-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const immutable = url.pathname.includes('/assets/');
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // ignoreVary : le serveur peut varier sur Origin, absent des requêtes du préchargement.
    const cached = await cache.match(request, { ignoreVary: true, ignoreSearch: request.mode === 'navigate' });
    if (immutable && cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    } catch (error) {
      if (cached) return cached;
      throw error;
    }
  })());
});
