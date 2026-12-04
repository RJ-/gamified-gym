// Service worker: lets a member check in with no data.
//
// When a page can't load (no data, or the gym Wi-Fi hangs), show
// /offline.html instead. When that page was opened from the TV's QR link
// (/c#<code>), it saves the scan on the phone; the app sends it the next time
// it opens online. Nothing else is cached: member data is never stored here.
const CACHE = "gg-offline-v1";
const OFFLINE_URL = "/offline.html";
// Gym Wi-Fi can hang instead of failing; don't keep a member waiting.
const CHECK_IN_TIMEOUT_MS = 6000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.add(new Request(OFFLINE_URL, { cache: "reload" }))),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.mode !== "navigate") return;
  const isCheckIn = new URL(req.url).pathname === "/c";

  event.respondWith(
    (async () => {
      const network = fetch(req);
      try {
        if (!isCheckIn) return await network;
        return await Promise.race([
          network,
          new Promise((_, reject) => setTimeout(() => reject(new Error("slow")), CHECK_IN_TIMEOUT_MS)),
        ]);
      } catch {
        const offline = await caches.match(OFFLINE_URL);
        return offline || Response.error();
      }
    })(),
  );
});
