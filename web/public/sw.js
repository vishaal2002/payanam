/*
 * Payanam's offline shell. Plain service worker, no build step:
 *
 *  - The page: network first, so a deploy shows up at once; the last copy when offline.
 *  - Built assets (hashed file names never change): cache first.
 *  - The stops index tiles: stale while revalidate.
 *  - The basemap (OpenFreeMap styles, fonts, sprites and vector tiles): stale while revalidate,
 *    capped. Tiles already looked at are kept, and so is the corridor of a trip saved with
 *    "Offline": the page fetches it only on that save. It stays under the cap, and it is not a
 *    download of the map.
 *  - Wikimedia photo thumbnails: cache first, capped. A thumbnail's bytes never change for its URL,
 *    and the servers send no cache lifetime for them, so without this every plan downloads its
 *    photos again. Kept without their `?utm_…` query, so one image is stored once.
 *
 * Forecasts and routes are never cached here: a saved trip keeps its own copy (src/lib/offline.ts),
 * labelled with when it was read, so stale weather can't pass for fresh.
 */
/*
 * Cache generations. Each cache has its own, so adding the photo cache left the others as they
 * were: renaming the map cache would throw away the corridors of trips saved offline. Bump one only
 * when what that cache holds changes shape. (Any change to this file installs the new worker.)
 */
const VERSION = 'v1';
const PHOTOS_VERSION = 'v1';
const SHELL = `payanam-shell-${VERSION}`;
const MAP = `payanam-map-${VERSION}`;
const MAP_MAX = 2200;
const PHOTOS = `payanam-photos-${PHOTOS_VERSION}`;
/** About 150 thumbnails, mostly 330 to 960 px wide: roughly 10 to 20 MB. */
const PHOTOS_MAX = 150;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (![SHELL, MAP, PHOTOS].includes(key)) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k);
}

async function networkFirst(request) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(request);
    if (res.ok) await cache.put(request, res.clone());
    return res;
  } catch (err) {
    const hit = (await cache.match(request)) ?? (await cache.match(new URL(self.registration.scope).href));
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}

async function staleWhileRevalidate(request, cacheName, max) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  const fresh = fetch(request)
    .then(async (res) => {
      if (res.ok) {
        await cache.put(request, res.clone());
        if (max) await trim(cacheName, max);
      }
      return res;
    })
    .catch(() => hit);
  return hit ?? fresh;
}

/**
 * Photos: the stored copy if there is one, else the network, keyed without tracking parameters.
 * Only CORS responses are kept (Payanam's <Photo> asks with crossorigin="anonymous"): an opaque
 * response can't be checked for errors and costs browsers megabytes of quota each.
 */
async function photoCacheFirst(request, url) {
  const key = `${url.origin}${url.pathname}`;
  const cache = await caches.open(PHOTOS);
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.type === 'cors') {
    await cache.put(key, res.clone());
    await trim(PHOTOS, PHOTOS_MAX);
  }
  return res;
}

const isPhotoThumb = (url) =>
  (url.host === 'thumb.wikimedia.org' || url.host === 'upload.wikimedia.org') && url.pathname.includes('/thumb/');

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);

  if (url.origin === scope.origin) {
    if (request.mode === 'navigate') event.respondWith(networkFirst(request));
    else if (url.pathname.includes('/assets/')) event.respondWith(cacheFirst(request));
    else if (url.pathname.includes('/stops/')) event.respondWith(staleWhileRevalidate(request, SHELL));
    // The installed app's icons and manifest, so it still opens with its own face offline.
    else if (url.pathname.startsWith('/icons/') || url.pathname.endsWith('.webmanifest') || url.pathname.endsWith('favicon.svg'))
      event.respondWith(staleWhileRevalidate(request, SHELL));
    return;
  }
  if (url.host === 'tiles.openfreemap.org') event.respondWith(staleWhileRevalidate(request, MAP, MAP_MAX));
  else if (isPhotoThumb(url)) event.respondWith(photoCacheFirst(request, url));
});
