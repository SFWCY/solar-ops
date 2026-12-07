"use strict";
const cacheName = "rixun-core-10";
const files = [
  "./", "index.html", "mobile.html", "style.css", "solar.jpg", "data.js", "views.js", "map.js", "actions.js", "lifecycle-data.js", "construction.js", "warehouse.js", "locale-dictionary.js", "i18n.js", "app.js", "prd.md", "prd.en.md", "prd.th.md",
  "fonts/type.css", "fonts/instrument-sans.woff2", "fonts/noto-sans-sc-ui.woff2", "fonts/noto-sans-thai.woff2",
  "vendor/leaflet.js", "vendor/leaflet.css", "vendor/lucide.js", "vendor/marked.js", "vendor/xlsx.js",
];
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(files)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("rixun-core-") &&
    key !== cacheName).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(event.request).catch(async () =>
    (await caches.match(event.request)) || (event.request.mode === "navigate" ? await caches.match("./") : undefined) ||
    new Response("离线资源不可用", { status: 503 })));
});
