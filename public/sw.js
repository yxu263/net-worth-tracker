// Offline support. Pages are network-first (so a new deploy shows up immediately) with the
// cached copy as fallback; hashed build files are cache-first. Cross-origin requests such as
// GitHub sync and price quotes are never intercepted.
const CACHE = "nwt-v1";
const STATIC_LIMIT = 80;
const PAGE_TIMEOUT_MS = 4000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

const scopePath = () => new URL(self.registration.scope).pathname;

async function pageRequest(request) {
  const cache = await caches.open(CACHE);
  // Every page is the same single-page app, so one cached shell serves any URL in scope.
  const shellKey = scopePath();
  const network = fetch(request).then(response => {
    if (response.ok) void cache.put(shellKey, response.clone());
    return response;
  });
  const timeout = new Promise(resolve => setTimeout(resolve, PAGE_TIMEOUT_MS));
  try {
    const first = await Promise.race([network, timeout]);
    if (first) return first;
  } catch { /* offline: fall through to the cache */ }
  return (await cache.match(shellKey)) || network;
}

async function staticRequest(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
    const keys = (await cache.keys()).filter(key => new URL(key.url).pathname.includes("/_next/static/"));
    for (const old of keys.slice(0, Math.max(0, keys.length - STATIC_LIMIT))) await cache.delete(old);
  }
  return response;
}

async function assetRequest(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  const refresh = fetch(request).then(response => { if (response.ok) void cache.put(request, response.clone()); return response; }).catch(() => hit);
  return hit || refresh;
}

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(scopePath())) return;
  if (request.mode === "navigate") event.respondWith(pageRequest(request));
  else if (url.pathname.includes("/_next/static/")) event.respondWith(staticRequest(request));
  else event.respondWith(assetRequest(request));
});
