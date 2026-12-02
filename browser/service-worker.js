const CACHE_NAME = 'vlix-cache-v10';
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
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => {
                return cache.addAll(urlsToCache);
            })
    );
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(names => Promise.all(
            names.filter(name => name !== CACHE_NAME).map(name => caches.delete(name))
        ))
    );
});

self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET' || new URL(event.request.url).pathname.startsWith('/api/')) return;
    event.respondWith(
        caches.match(event.request)
            .then(response => {
                if (response) {
                    return response;
                }
                return fetch(event.request);
            })
    );
});
