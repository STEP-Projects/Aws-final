// Minimal service worker so the app is installable. It caches nothing: pages and API data are per-user and must stay live.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
