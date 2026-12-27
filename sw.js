// Changer VERSION à chaque mise à jour publiée.
const VERSION = 'vocab-3';
const FILES = ['./', 'app.css', 'manifest.webmanifest', 'js/app.js', 'js/db.js', 'js/importer.js', 'js/schedule.js', 'js/text.js',
  'vendor/ts-fsrs.js', 'vendor/sql-wasm.js', 'vendor/sql-wasm.wasm', 'data/freq.json', 'icons/180.png', 'icons/512.png'];
self.addEventListener('install', (e) => e.waitUntil(
  caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('vocab-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method === 'GET') e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request)));
});
