const CACHE_PREFIX = "uniud-cybersecurity-notes-";
const CACHE_NAME = CACHE_PREFIX + "v1";
const BASE_PATH = "/uniud-ai-cybersecurity-notes/";
const START_URL = BASE_PATH;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.add(new Request(START_URL, { cache: "reload" }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function cacheSite() {
  const cache = await caches.open(CACHE_NAME);
  const sitemapResponse = await fetch(BASE_PATH + "sitemap.xml", { cache: "no-store" });
  if (!sitemapResponse.ok) throw new Error("sitemap.xml non disponibile");
  const xml = await sitemapResponse.text();
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const urls = [...doc.querySelectorAll("loc")].map((n) => n.textContent.trim())
    .filter((u) => u.startsWith(self.location.origin + BASE_PATH));

  for (const url of urls) {
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) continue;
      await cache.put(url, response.clone());
      const page = new DOMParser().parseFromString(await response.text(), "text/html");
      const assets = [...page.querySelectorAll("[src],link[href]")]
        .map((el) => el.getAttribute("src") || el.getAttribute("href"))
        .filter(Boolean)
        .map((p) => new URL(p, url))
        .filter((u) => u.origin === self.location.origin && u.pathname.startsWith(BASE_PATH));
      for (const asset of assets) {
        try {
          const r = await fetch(asset.href, { cache: "no-store" });
          if (r.ok) await cache.put(asset.href, r);
        } catch (_) {}
      }
    } catch (_) {}
  }
}

self.addEventListener("message", (event) => {
  if (event.data === "CHECK_FOR_UPDATES") {
    event.waitUntil(cacheSite().catch((e) => console.warn("Cache offline:", e)));
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || !url.pathname.startsWith(BASE_PATH)) return;

  if (req.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(req);
        if (response.ok) (await caches.open(CACHE_NAME)).put(req, response.clone());
        return response;
      } catch (_) {
        return (await caches.match(req)) || (await caches.match(START_URL)) || Response.error();
      }
    })());
  } else {
    event.respondWith((async () => {
      const cached = await caches.match(req);
      if (cached) return cached;
      try {
        const response = await fetch(req);
        if (response.ok) (await caches.open(CACHE_NAME)).put(req, response.clone());
        return response;
      } catch (_) {
        return Response.error();
      }
    })());
  }
});
