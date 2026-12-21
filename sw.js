/* OpenInvoice — garde la page disponible hors ligne. */
var CACHE = 'openinvoice-1.0.0';
var FICHIERS = [
  './',
  'index.html',
  'style.css',
  'ariary-lettres.js',
  'openinvoice.js',
  'app.js',
  'icone.svg',
  'manifest.webmanifest',
  'icone-192.png',
  'icone-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FICHIERS); }).then(function () {
    return self.skipWaiting();
  }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (cles) {
    return Promise.all(cles.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// Réseau d'abord pour avoir la dernière version, cache si pas de connexion.
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(fetch(e.request).then(function (reponse) {
    var copie = reponse.clone();
    if (reponse.ok) caches.open(CACHE).then(function (c) { c.put(e.request, copie); });
    return reponse;
  }).catch(function () {
    return caches.match(e.request, { ignoreSearch: true }).then(function (r) { return r || caches.match('index.html'); });
  }));
});
