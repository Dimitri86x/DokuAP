// DokuAP Service Worker: the app also starts without network (construction site without signal).
// - The app page (index.html): network first, so a new version arrives on the next start;
//   without network (or after 4 s without an answer) the last stored version is used.
// - Libraries from the CDNs (fixed versions): stored once, then served from the cache.
// - Firebase sync, Google login and Google Drive are never cached (they need the network anyway).
// Raise the number in CACHE when a library version in index.html changes.
const CACHE = 'dokuap-v1';
const APP_FILES = ['./', './index.html', './manifest.json', './icons/icon-192.png', './icons/icon-512.png'];
const LIBS = [
    'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
    'https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js',
    'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth-compat.js',
    'https://www.gstatic.com/firebasejs/10.12.0/firebase-database-compat.js',
    'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'
];
const isLib = url => url.hostname === 'cdnjs.cloudflare.com' || (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/'));

self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE);
        await cache.addAll(APP_FILES);
        // a library that cannot be loaded right now must not stop the installation
        await Promise.allSettled(LIBS.map(async u => {
            const res = await fetch(u, { mode: 'cors' });
            if (res.ok) await cache.put(u, res);
        }));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
        await self.clients.claim();
    })());
});

async function appPage(request) {
    const cache = await caches.open(CACHE);
    try {
        const res = await Promise.race([
            fetch(request),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000))
        ]);
        if (res.ok) await cache.put('./index.html', res.clone());
        return res;
    } catch (e) {
        return (await cache.match('./index.html')) || (await cache.match('./')) || Response.error();
    }
}

async function cacheFirst(request) {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(request, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(request);
    if (res.ok || res.type === 'opaque') await cache.put(request, res.clone());
    return res;
}

self.addEventListener('fetch', event => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin === self.location.origin) {
        if (req.mode === 'navigate' || url.pathname.endsWith('/index.html')) { event.respondWith(appPage(req)); return; }
        if (url.pathname.endsWith('/sw.js')) return;
        event.respondWith(cacheFirst(req));
        return;
    }
    if (isLib(url)) event.respondWith(cacheFirst(req));
    // everything else (Firebase, Google APIs, maps links) goes straight to the network
});
