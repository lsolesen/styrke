// sw.js — Offline-First PWA Service Worker til Styrke & VBT Lab (v1.9)
const APP_VERSION = "v2.4.3";
const CACHE_NAME = "styrke-vbt-lab-cache-v19";
const PRECACHE_ASSETS = [
  "./", "./index.html", "./manifest.json", "./assets/pwa-icon.svg", "./assets/logo.svg",
  "./css/base.css?v=19", "./css/layout.css?v=19", "./css/components.css?v=19",
  "./css/charts.css?v=19", "./css/feedback-print.css?v=19", "./css/program-print.css?v=19",
  "./js/app.js?v=19", "./js/storage.js?v=19", "./js/strength-vbt-engine.js?v=19",
  "./js/roster-importer.js?v=19", "./js/charts-svg.js?v=19", "./js/cloud-sync.js?v=19",
  "./js/ipad-helper.js?v=19", "./js/focus-guard.js?v=19", "./js/qr-svg.js?v=19",
  "./js/dnd-sortable.js?v=19", "./js/tester-combo.js?v=19", "./js/tag-picker.js?v=19",
  "./js/views/data-view.js?v=19", "./js/views/profile-view.js?v=19",
  "./js/views/overview-report-view.js?v=19", "./js/views/teams-floor-view.js?v=19",
  "./js/views/lab-analytics-view.js?v=19", "./js/views/tests-hub-view.js?v=19",
  "./js/views/users-view.js?v=19", "./js/program-engine.js?v=19", "./js/views/program-view.js?v=19"
];

function isCacheableStaticCdn(url) {
  if (url.protocol !== "https:") return false;
  if (url.hostname === "cdn.sheetjs.com" && url.pathname.endsWith(".js")) return true;
  if (url.hostname === "cdn.jsdelivr.net" && url.pathname.includes("html2canvas")) return true;
  if (url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/") && url.pathname.endsWith(".js")) return true;
  return false;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => Promise.all(
      ["./", "./index.html"].map((url) =>
        fetch(new Request(url, { cache: "reload" })).then((resp) => (resp.ok ? cache.put(url, resp) : null)).catch(() => {})
      )
    ).then(() => {
      PRECACHE_ASSETS.slice(2).forEach((url) => {
        fetch(new Request(url, { cache: "reload" })).then((resp) => (resp.ok ? cache.put(url, resp) : null)).catch(() => {});
      });
    })).catch(() => {})
  );
});

self.addEventListener("message", (event) => {
  if (!event.data) return;
  if (event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  } else if (event.data.type === "GET_VERSION" && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: APP_VERSION, cacheName: CACHE_NAME });
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((k) => k.startsWith("styrke-vbt-lab-cache-") && k !== CACHE_NAME).map((k) => caches.delete(k))
    )).then(() => self.clients.claim()).then(async () => {
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of clients) client.postMessage({ type: "SW_ACTIVATED", version: APP_VERSION });
    })
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (!req || req.method !== "GET") return;
  let url;
  try { url = new URL(req.url); } catch { return; }
  if (!/^https?:$/.test(url.protocol)) return;
  if (req.cache === "only-if-cached" && req.mode !== "same-origin") return;
  if (url.origin !== self.location.origin) {
    if (!isCacheableStaticCdn(url)) return;
    event.respondWith(
      caches.match(req).then((cachedResp) => cachedResp || fetch(req).then((netResp) => {
        if (netResp && (netResp.ok || netResp.type === "opaque")) {
          const copy = netResp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return netResp;
      }))
    );
    return;
  }
  const isHtmlNav = req.mode === "navigate" || url.pathname.endsWith(".html") || url.pathname.endsWith("/");
  const isAppAsset = url.pathname.endsWith(".js") || url.pathname.endsWith(".css");
  const networkPromise = (isHtmlNav || isAppAsset)
    ? fetch(req.url, { cache: "no-cache", credentials: "same-origin" })
    : fetch(req);
  event.respondWith(
    networkPromise.then((networkResp) => {
      if (networkResp && networkResp.ok && networkResp.type === "basic") {
        const copy = networkResp.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
      }
      return networkResp;
    }).catch(async () => {
      const exact = await caches.match(req);
      if (exact) return exact;
      const ignored = await caches.match(req, { ignoreSearch: true });
      if (ignored) return ignored;
      if (req.mode === "navigate") {
        const fallback = await caches.match("./index.html", { ignoreSearch: true });
        if (fallback) return fallback;
      }
      return new Response("Offline — ressource ikke fundet i lokal PWA-cache.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    })
  );
});
