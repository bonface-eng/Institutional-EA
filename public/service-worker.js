/* Cache only public static assets. Never cache navigations, authenticated data or API responses. */
const CACHE_PREFIX = "institutional-ea-static-";
const CACHE_NAME = CACHE_PREFIX + "v2";
const PRECACHE_URLS = ["/site.webmanifest", "/pwa-icon-192.svg", "/pwa-icon-512.svg", "/institutional-ea-logo.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
    .map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

function isPublicStaticAsset(url) {
  return url.origin === self.location.origin &&
    (/\.(?:css|js|svg|png|ico|woff2)$/.test(url.pathname) || url.pathname === "/site.webmanifest") &&
    url.pathname !== "/runtime-config.js";
}

async function fetchAndCache(request, cache) {
  const response = await fetch(request);
  if (response && response.ok && response.type === "basic") {
    await cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.mode === "navigate") return;
  const url = new URL(request.url);
  if (!isPublicStaticAsset(url)) return;

  // Register background refresh synchronously while the fetch event is active.
  const versioned = url.searchParams.has("v") ||
    /\/assets\/[^/]+-[a-f0-9]{8,}\.(?:css|js)$/.test(url.pathname);
  const refreshPromise = versioned
    ? caches.open(CACHE_NAME).then((cache) => fetchAndCache(request, cache)).then(
        (response) => ({ response }),
        (error) => ({ error })
      )
    : null;
  if (refreshPromise) event.waitUntil(refreshPromise.then(() => undefined));

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    // Fingerprinted/versioned URLs are immutable by contract: serve instantly from cache,
    // while refreshing in the background. New deployments use new URLs and cache keys.
    if (versioned && cached) return cached;
    if (versioned) {
      const refreshed = await refreshPromise;
      if (refreshed.response) return refreshed.response;
      if (cached) return cached;
      throw refreshed.error;
    }
    try {
      return await fetchAndCache(request, cache);
    } catch (error) {
      if (cached) return cached;
      throw error;
    }
  })());
});
