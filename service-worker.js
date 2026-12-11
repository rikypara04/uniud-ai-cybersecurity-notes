const CACHE_PREFIX = "uniud-cybersecurity-notes-";
const CACHE_NAME = CACHE_PREFIX + "v7";
const BASE_PATH = "/uniud-ai-cybersecurity-notes/";
const START_URL = BASE_PATH;
const COMPLETED_MARKER = new URL("__offline_download_v8_complete__", self.location.origin + BASE_PATH).href;
const SITEMAP_KEY = new URL("__offline_sitemap_snapshot_v8__", self.location.origin + BASE_PATH).href;
const UPDATE_THROTTLE_MS = 2 * 60 * 1000;
const MAX_FETCH_ATTEMPTS = 3;
const RETRY_DELAY_MS = 500;
let cacheJob = null;
let updateJob = null;
let lastUpdateCheck = 0;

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
    await Promise.all(
      keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
    );
    await self.clients.claim();
    await cacheSite();
  })());
});

async function reportProgress(done, total, status = "downloading", detail = "") {
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of clients) {
    client.postMessage({ type: "OFFLINE_PROGRESS", done, total, status, detail });
  }
}

function isMathJaxAsset(url) {
  try {
    const u = new URL(url);
    const allowed = ["cdn.jsdelivr.net", "cdnjs.cloudflare.com", "unpkg.com"];
    return allowed.includes(u.hostname) && /mathjax/i.test(u.href);
  } catch (_) { return false; }
}

function resourceUrl(raw, base) {
  try {
    const value = raw.replace(/&amp;/g, "&");
    const u = new URL(value, base);
    if (u.origin === self.location.origin && u.pathname.startsWith(BASE_PATH)) {
      u.hash = "";
      return u.href;
    }
    u.hash = "";
    return isMathJaxAsset(u.href) ? u.href : null;
  } catch (_) { return null; }
}

function extractSitemapEntries(xml) {
  const entries = [];
  const re = /<url\b[^>]*>([\s\S]*?)<\/url>/gi;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const loc = m[1].match(/<loc\b[^>]*>\s*([\s\S]*?)\s*<\/loc>/i);
    if (!loc) continue;
    const url = resourceUrl(loc[1].trim(), self.location.origin + BASE_PATH);
    if (!url || !url.startsWith(self.location.origin + BASE_PATH)) continue;
    const lm = m[1].match(/<lastmod\b[^>]*>\s*([\s\S]*?)\s*<\/lastmod>/i);
    entries.push({ url, lastmod: lm ? lm[1].trim() : "" });
  }
  return entries;
}

function extractHtmlUrls(html, base) {
  const found = [];
  const tagRe = /<(?:a|link|script|img|source|iframe|video|audio|object|embed)\b[^>]*>/gi;
  let tag;
  while ((tag = tagRe.exec(html)) !== null) {
    const attrRe = /\b(?:href|src|poster|data)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
    let attr;
    while ((attr = attrRe.exec(tag[0])) !== null) {
      const raw = attr[1] ?? attr[2] ?? attr[3] ?? "";
      const url = resourceUrl(raw.trim(), base);
      if (url) found.push(url);
    }
  }
  return [...new Set(found)];
}

function extractCssUrls(css, base) {
  const found = [];
  const re = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;
  let match;
  while ((match = re.exec(css)) !== null) {
    const raw = match[2].trim();
    if (raw && !raw.startsWith("data:")) {
      const url = resourceUrl(raw, base);
      if (url) found.push(url);
    }
  }
  return found;
}

async function fetchAndCache(url, cache) {
  for (let attempt = 1; attempt <= MAX_FETCH_ATTEMPTS; attempt++) {
    const response = await fetch(url, { cache: "no-store" });
    if (response.ok) {
      await cache.put(url, response.clone());
      return response;
    }
    if (attempt === MAX_FETCH_ATTEMPTS ||
        (response.status !== 429 && response.status < 500)) {
      throw new Error("HTTP " + response.status);
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * attempt));
  }
  throw new Error("Download failed");
}

function summarizeFailures(failed) {
  const counts = new Map();
  const examples = [];
  for (const failure of failed) {
    const status = (failure.match(/HTTP \d{3}/) || ["rete"])[0];
    counts.set(status, (counts.get(status) || 0) + 1);
    if (examples.length < 3) {
      const location = failure.replace(/\s*\(.*$/, "");
      let label = location;
      try {
        const path = new URL(location).pathname;
        label = decodeURIComponent(path.slice(path.lastIndexOf("/") + 1) || path);
      } catch (_) {}
      if (label.length > 48) label = label.slice(0, 45) + "...";
      examples.push(label + " (" + status + ")");
    }
  }
  const summary = [...counts].map(([status, count]) => status + ": " + count).join(", ");
  const count = failed.length === 1 ? "1 risorsa non scaricata" :
    failed.length + " risorse non scaricate";
  return count + " (" + summary + "). Esempi: " +
    examples.join("; ");
}

async function mathJaxPackageUrls(scriptUrl) {
  const match = scriptUrl.match(/^https:\/\/cdn\.jsdelivr\.net\/npm\/mathjax@([^/]+)\/es5\//i);
  if (!match) return [];
  const spec = match[1];
  const manifestUrl = "https://data.jsdelivr.com/v1/package/npm/mathjax@" + spec + "/flat";
  const packageBase = "https://cdn.jsdelivr.net/npm/mathjax@" + spec;
  const response = await fetch(manifestUrl, { mode: "cors", cache: "no-store" });
  if (!response.ok) throw new Error("MathJax manifest HTTP " + response.status);
  const manifest = await response.json();
  return (Array.isArray(manifest.files) ? manifest.files : [])
    .map((f) => f.name)
    .filter((name) => name.startsWith("/es5/") &&
      /\.(?:js|css|woff2?|ttf|otf|json)$/i.test(name))
    .map((name) => packageBase + name);
}

async function cacheResourcesFromPages(pageEntries, cache, alreadyCached = new Set()) {
  const resources = new Set();
  const failed = [];
  for (const entry of pageEntries) {
    try {
      const response = await fetchAndCache(entry.url, cache);
      const html = await response.text();
      for (const url of extractHtmlUrls(html, entry.url)) resources.add(url);
    } catch (e) {
      failed.push(entry.url + " (" + e.message + ")");
    }
  }

  const mathScript = [...resources].find((u) =>
    /^https:\/\/cdn\.jsdelivr\.net\/npm\/mathjax@[^/]+\/es5\//i.test(u));
  if (mathScript) {
    try {
      for (const u of await mathJaxPackageUrls(mathScript)) resources.add(u);
    } catch (e) {
      failed.push("MathJax (" + e.message + ")");
    }
  }

  const queue = [...resources];
  const attempted = new Set();
  while (queue.length) {
    const url = queue.shift();
    if (attempted.has(url)) continue;
    attempted.add(url);
    try {
      // Durante gli aggiornamenti non riscarica le risorse già presenti.
      if (!alreadyCached.has(url) || isMathJaxAsset(url)) {
        const response = await fetchAndCache(url, cache);
        const type = response.headers.get("content-type") || "";
        if (type.includes("text/css")) {
          for (const nested of extractCssUrls(await response.text(), url)) {
            if (!attempted.has(nested)) queue.push(nested);
          }
        }
      } else {
        const cached = await cache.match(url);
        if (cached && (cached.headers.get("content-type") || "").includes("text/css")) {
          for (const nested of extractCssUrls(await cached.text(), url)) {
            if (!attempted.has(nested)) queue.push(nested);
          }
        }
      }
    } catch (e) {
      failed.push(url + " (" + e.message + ")");
    }
  }
  return { resources: resources.size, failed };
}

async function getSitemapEntries() {
  const sitemapUrl = new URL("sitemap.xml", self.location.origin + BASE_PATH).href;
  const response = await fetch(sitemapUrl, { cache: "no-store" });
  if (!response.ok) throw new Error("Sitemap HTTP " + response.status);
  return { sitemapUrl, response, entries: extractSitemapEntries(await response.clone().text()) };
}

async function saveSnapshot(cache, entries) {
  await cache.put(SITEMAP_KEY, new Response(JSON.stringify(entries), {
    headers: { "Content-Type": "application/json" }
  }));
}

async function readSnapshot(cache) {
  const response = await cache.match(SITEMAP_KEY);
  if (!response) return [];
  try { return await response.json(); } catch (_) { return []; }
}

async function runInitialDownload() {
  const cache = await caches.open(CACHE_NAME);
  const { sitemapUrl, response, entries } = await getSitemapEntries();
  if (!entries.length) throw new Error("Nessuna pagina trovata nella sitemap");
  await cache.put(sitemapUrl, response.clone());
  const result = await cacheResourcesFromPages(entries, cache);
  await saveSnapshot(cache, entries);
  if (!result.failed.length) {
    await cache.put(COMPLETED_MARKER, new Response(JSON.stringify({
      completedAt: new Date().toISOString(), pages: entries.length
    }), { headers: { "Content-Type": "application/json" } }));
  }
  await reportProgress(entries.length + result.resources, entries.length + result.resources,
    result.failed.length ? "partial" : "complete",
    result.failed.length ? summarizeFailures(result.failed) : "");
  return result.failed.length === 0;
}

async function cacheSite() {
  if (!cacheJob) {
    cacheJob = (async () => {
      const cache = await caches.open(CACHE_NAME);
      if (await cache.match(COMPLETED_MARKER)) {
        await reportProgress(0, 0, "already-complete");
        return true;
      }
      return await runInitialDownload();
    })().catch(async (e) => {
      await reportProgress(0, 0, "error", e.message || String(e));
      throw e;
    }).finally(() => { cacheJob = null; });
  }
  return cacheJob;
}

async function checkForUpdates() {
  if (updateJob) return updateJob;
  if (Date.now() - lastUpdateCheck < UPDATE_THROTTLE_MS) return;
  updateJob = (async () => {
    if (!self.navigator.onLine) return;
    const cache = await caches.open(CACHE_NAME);
    if (!(await cache.match(COMPLETED_MARKER))) {
      try {
        if (await cacheSite()) lastUpdateCheck = Date.now();
      } catch (_) {
        // cacheSite reports initial-download failures to clients.
      }
      return;
    }
    const { sitemapUrl, response, entries } = await getSitemapEntries();
    if (!entries.length) return;
    const previous = await readSnapshot(cache);
    const oldByUrl = new Map(previous.map((x) => [x.url, x]));
    const changed = [];
    for (const entry of entries) {
      const old = oldByUrl.get(entry.url);
      const pageCached = await cache.match(entry.url);
      if (!old || (entry.lastmod && entry.lastmod !== old.lastmod) || !pageCached) {
        changed.push(entry);
      }
    }

    await cache.put(sitemapUrl, response.clone());
    if (!changed.length) {
      await saveSnapshot(cache, entries);
      await reportProgress(0, 0, "up-to-date");
      lastUpdateCheck = Date.now();
      return;
    }

    await reportProgress(0, changed.length, "updating");
    const cachedKeys = await cache.keys();
    const cachedUrls = new Set(cachedKeys.map((r) => r.url));
    const result = await cacheResourcesFromPages(changed, cache, cachedUrls);
    if (!result.failed.length) {
      await saveSnapshot(cache, entries);
      lastUpdateCheck = Date.now();
    }
    await reportProgress(changed.length + result.resources,
      changed.length + result.resources,
      result.failed.length ? "partial-update" : "updated",
      result.failed.length ? summarizeFailures(result.failed) : "");
  })().catch(async (e) => {
    await reportProgress(0, 0, "update-error", e.message || String(e));
  }).finally(() => { updateJob = null; });
  return updateJob;
}

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "CHECK_FOR_UPDATES") {
    event.waitUntil(checkForUpdates());
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  const local = url.origin === self.location.origin && url.pathname.startsWith(BASE_PATH);
  const math = isMathJaxAsset(url.href);
  if (req.method !== "GET" || (!local && !math)) return;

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
