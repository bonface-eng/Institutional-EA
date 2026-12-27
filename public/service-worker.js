/* Public static assets only. Never cache navigations, authenticated data or API responses. */
const CACHE_PREFIX = "institutional-ea-static-";
const CACHE_NAME = CACHE_PREFIX + "v1";
const PRECACHE_URLS = ["/site.webmanifest", "/pwa-icon-192.svg", "/pwa-icon-512.svg", "/institutional-ea-logo.png"];
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
    .map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.mode === "navigate") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if ((!/\.(?:css|js|svg|png|ico|woff2)$/.test(url.pathname) && url.pathname !== "/site.webmanifest") || url.pathname === "/runtime-config.js") return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    try {
      const response = await fetch(request);
      if (response && response.ok && response.type === "basic") await cache.put(request, response.clone());
      return response;
    } catch (error) {
      if (cached) return cached;
      throw error;
    }
  })());
});
