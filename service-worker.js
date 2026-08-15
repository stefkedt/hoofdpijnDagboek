/* ============================================================
   service-worker.js — maakt de app offline bruikbaar
   ------------------------------------------------------------
   Strategie:
     - Bij installatie: alle vaste bestanden in de cache zet
       (HTML, CSS, JS, Chart.js, jsPDF, iconen).
     - Bij ophalen (fetch): eerst in de cache kijken ("cache-first").
       Zo werkt de app volledig zonder internet na het eerste bezoek.
     - Bij een nieuwe versie: verhoog CACHE_NAME hieronder; oude
       caches worden dan automatisch opgeruimd.
   ============================================================ */

const CACHE_NAME = 'hoofdpijndagboek-v4';

// Alle bestanden die offline beschikbaar moeten zijn.
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './storage.js',
  './charts.js',
  './pdf.js',
  './manifest.json',
  // Externe libraries (lokaal opgeslagen)
  './lib/chart.umd.min.js',
  './lib/jspdf.umd.min.js',
  './lib/jspdf.plugin.autotable.min.js',
  // Iconen
  './icons/icon-72.png',
  './icons/icon-96.png',
  './icons/icon-128.png',
  './icons/icon-144.png',
  './icons/icon-152.png',
  './icons/icon-192.png',
  './icons/icon-384.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png'
];

// --- Installeren: cache vullen ---
self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(ASSETS);
    }).then(function () {
      return self.skipWaiting(); // meteen de nieuwe versie activeren
    })
  );
});

// --- Activeren: oude caches opruimen ---
self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (k) { return k !== CACHE_NAME; })
            .map(function (k) { return caches.delete(k); })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

// --- Ophalen: cache-first ---
self.addEventListener('fetch', function (event) {
  const req = event.request;
  // Alleen GET-verzoeken cachen.
  if (req.method !== 'GET') return;

  event.respondWith(
    caches.match(req).then(function (cached) {
      if (cached) return cached;

      // Niet in cache: van het netwerk halen en (indien gelukt) bewaren.
      return fetch(req).then(function (resp) {
        // Alleen geldige, gelijk-origine antwoorden bewaren.
        if (resp && resp.status === 200 && resp.type === 'basic') {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then(function (cache) { cache.put(req, copy); });
        }
        return resp;
      }).catch(function () {
        // Offline en niet in cache: als het een navigatie is, toon index.html.
        if (req.mode === 'navigate') return caches.match('./index.html');
      });
    })
  );
});
