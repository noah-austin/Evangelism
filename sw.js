// Offline support.
// Opens instantly from the saved copy (even on one bar of signal), then quietly
// fetches the latest files in the background for next time.
// Bump VERSION when adding or renaming files, or to push changes right away:
// a new version re-downloads everything and the page reloads once.
const VERSION = "v90";
const CACHE = "field-guide-" + VERSION;
const FILES = [
  "./",
  "index.html",
  "css/style.css",
  "js/search.js",
  "js/app.js",
  "data/verses.js",
  "data/paths.js",
  "data/talking.js",
  "data/objections.js",
  "data/skills.js",
  "data/claims.js",
  "data/evidence.js",
  "data/openers.js",
  "data/worldviews.js",
  "data/convictions.js",
  "data/books.js",
  "data/quiz.js",
  "manifest.webmanifest",
  "icons/icon.svg",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  e.respondWith(cacheFirst(req, e));
});

// Saved copy first; refresh it in the background. With no saved copy, use the network.
async function cacheFirst(req, e) {
  const cache = await caches.open(CACHE);
  const cached = (await cache.match(req, { ignoreSearch: true })) ||
    (req.mode === "navigate" ? await cache.match("index.html") : undefined);
  const refresh = fetch(req, { cache: "no-cache" })
    .then((res) => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    });
  if (cached) {
    e.waitUntil(refresh.catch(() => {}));
    return cached;
  }
  return refresh;
}
