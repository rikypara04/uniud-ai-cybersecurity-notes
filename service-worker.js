const CACHE_PREFIX = "uniud-cybersecurity-notes-";
const CACHE_NAME = CACHE_PREFIX + "v2";
const BASE_PATH = "/uniud-ai-cybersecurity-notes/";
const START_URL = BASE_PATH;
let cacheJob = null;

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

async function reportProgress(done, total, status = "downloading") {
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of clients) client.postMessage({ type: "OFFLINE_PROGRESS", done, total, status });
}

function localUrl(raw, base) {
  try {
    const u = new URL(raw, base);
    if (u.origin !== self.location.origin || !u.pathname.startsWith(BASE_PATH)) return null;
    u.hash = "";
    return u.href;
  } catch (_) { return null; }
}

function extractCssUrls(css, base) {
  const found = [];
  const re = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;
  let m;
  while ((m = re.exec(css)) !== null) {
    const value = m[2].trim();
    if (value && !value.startsWith("data:")) {
      const url = localUrl(value, base);
      if (url) found.push(url);
    }
  }
  return found;
}

async function runCacheSite() {
  const cache = await caches.open(CACHE_NAME);
  const sitemapResponse = await fetch(BASE_PATH + "sitemap.xml", { cache: "no-store" });
  if (!sitemapResponse.ok) throw new Error("Impossibile leggere sitemap.xml");
  const xml = await sitemapResponse.text();
  const sitemap = new DOMParser().parseFromString(xml, "application/xml");
  const pages = [...sitemap.querySelectorAll("loc")]
    .map((n) => localUrl(n.textContent.trim(), self.location.origin + BASE_PATH))
    .filter(Boolean);

  const resources = new Set(pages);
  resources.add(new URL("sitemap.xml", self.location.origin + BASE_PATH).href);

  // Raccoglie link a PDF/documenti e risorse incorporate da tutte le pagine.
  for (const pageUrl of pages) {
    try {
      const response = await fetch(pageUrl, { cache: "no-store" });
      if (!response.ok) continue;
      await cache.put(pageUrl, response.clone());
      const doc = new DOMParser().parseFromString(await response.text(), "text/html");
      for (const el of doc.querySelectorAll("[src], [poster], link[href], a[href], iframe[src], source[src]")) {
        const raw = el.getAttribute("src") || el.getAttribute("href") || el.getAttribute("poster");
        const url = raw && localUrl(raw, pageUrl);
        if (url) resources.add(url);
      }
    } catch (_) {}
  }

  const queue = [...resources];
  const attempted = new Set();
  let done = 0;
  let failures = 0;
  while (queue.length) {
    const url = queue.shift();
    if (attempted.has(url)) continue;
    attempted.add(url);
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const type = response.headers.get("content-type") || "";
      await cache.put(url, response.clone());
      if (type.includes("text/css")) {
        const css = await response.text();
        for (const nested of extractCssUrls(css, url)) {
          if (!attempted.has(nested)) queue.push(nested);
        }
      }
    } catch (_) { failures++; }
    done++;
    await reportProgress(done, done + queue.length, "downloading");
  }
  await reportProgress(done, done, failures ? "partial" : "complete");
}

async function cacheSite() {
  if (!cacheJob) {
    cacheJob = runCacheSite().catch(async (error) => {
      await reportProgress(0, 0, "error");
      throw error;
    }).finally(() => { cacheJob = null; });
  }
  return cacheJob;
}

self.addEventListener("message", (event) => {
  if (event.data === "CHECK_FOR_UPDATES") event.waitUntil(cacheSite());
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
      } catch (_) { return Response.error(); }
    })());
  }
});
