// Offline-Unterstützung (wie bei Pflanzpate).
// Normal gilt: erst das Netz, damit neue Versionen sofort ankommen. Antwortet das Netz beim Start
// nicht schnell genug, startet die App aus dem Zwischenspeicher, komplett aus einem Stand.
const CACHE = 'karten-2.20.3';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/boot.js',
  './js/app.js',
  './js/ai.js',
  './js/backup.js',
  './js/charts.js',
  './js/crypto.js',
  './js/db.js',
  './js/firebase-config.js',
  './js/friends-net.js',
  './js/friends-ui.js',
  './js/games.js',
  './js/icons.js',
  './js/images.js',
  './js/offers.js',
  './ablesen/cultor-preise.js',
  './js/sealed.js',
  './js/sales.js',
  './js/badges.js',
  './js/cm-prices.js',
  './js/deals.js',
  './js/tcg.js',
  './js/trade.js',
  './js/ui.js',
  './js/welcome.js',
  './js/vendor/firebase.mjs',
  './js/vendor/qrcode.mjs',
  './fonts/bricolage.woff2',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './img/badges/first-scan.png',
  './img/badges/100-cards.png',
  './img/badges/fair-trade.png',
  './img/badges/set-master.png',
  './img/badges/sealed-vault.png',
  './img/badges/diamond-hands.png',
];

const START_TIMEOUT = 2500;
const FILE_TIMEOUT = 6000;
const CACHE_WINDOW = 60000;
let startedFromCache = 0;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('karten-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const withTimeout = (promise, ms) => Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);
const fromCache = (req) => caches.match(req, { ignoreSearch: true });

function fromNet(req, key) {
  return fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(key || req, copy));
    }
    return res;
  });
}

async function navigate(req) {
  const url = new URL(req.url);
  const update = url.searchParams.has('update');
  url.search = '';
  const net = fromNet(req, new Request(url.href)).catch(() => null);
  const res = update ? await net : await withTimeout(net, START_TIMEOUT);
  if (res && res.ok) {
    startedFromCache = 0;
    return res;
  }
  const hit = (await fromCache(req)) || (await caches.match('./index.html'));
  if (hit) {
    startedFromCache = Date.now();
    return hit;
  }
  return (await net) || Response.error();
}

async function asset(req) {
  if (startedFromCache && Date.now() - startedFromCache < CACHE_WINDOW) {
    const hit = await fromCache(req);
    if (hit) return hit;
  }
  const net = fromNet(req).catch(() => null);
  const res = await withTimeout(net, FILE_TIMEOUT);
  if (res && res.ok) return res;
  const hit = await fromCache(req);
  if (hit) return hit;
  return (await net) || res || Response.error();
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Kartendatenbank, Bilder und KI gehen direkt ans Netz
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/version.json')) return;
  event.respondWith(req.mode === 'navigate' ? navigate(req) : asset(req));
});
