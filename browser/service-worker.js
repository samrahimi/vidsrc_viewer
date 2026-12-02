const CACHE_NAME = 'vlix-cache-v11';
const urlsToCache = [
    './',
    './index.html',
    './style.css',
    './app.js',
    './bookmarks.js',
    './icons/bookmark.svg',
    './config.js',
    './guide/panel.css',
    './guide/panel.js',
    './guide/thread.js',
    './guide/verification.js',
    './guide/catalog.js',
    './manifest.json'
];

self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE_NAME);
        const assets = urlsToCache.map(path => new Request(path, {cache: 'reload'}));
        await cache.addAll(assets);
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const names = await caches.keys();
        const obsolete = names.filter(name => name.startsWith('vlix-cache-') && name !== CACHE_NAME);
        await Promise.all(obsolete.map(name => caches.delete(name)));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET' || new URL(event.request.url).pathname.startsWith('/api/')) return;
    event.respondWith(
        caches.match(event.request, {cacheName: CACHE_NAME})
            .then(response => {
                if (response) {
                    return response;
                }
                return fetch(event.request);
            })
    );
});
