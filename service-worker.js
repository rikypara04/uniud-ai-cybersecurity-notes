const CACHE_PREFIX = "uniud-cybersecurity-notes-";
const CACHE_NAME = CACHE_PREFIX + "v6";
const BASE_PATH = "/uniud-ai-cybersecurity-notes/";
const START_URL = BASE_PATH;
const COMPLETED_MARKER = new URL("__offline_download_v6_complete__", self.location.origin + BASE_PATH).href;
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
    await Promise.all(
      keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
    );
    await self.clients.claim();

    // Il download parte una sola volta all'attivazione di questa versione.
    // Non viene più avviato dai caricamenti o dai cambi pagina.
    await cacheSite();
  })());
});

async function reportProgress(done, total, status = "downloading", detail = "") {
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of clients) {
    client.postMessage({ type: "OFFLINE_PROGRESS", done, total, status, detail });
  }
}

function localUrl(raw, base) {
  try {
    const value = raw.replace(/&amp;/g, "&");
    const u = new URL(value, base);
    if (u.origin !== self.location.origin || !u.pathname.startsWith(BASE_PATH)) return null;
    u.hash = "";
    return u.href;
  } catch (_) {
    return null;
  }
}

// MathJax viene distribuito da CDN esterni: deve essere incluso nella cache
// offline e le sue richieste devono essere intercettate anche fuori da BASE_PATH.
function isMathJaxAsset(url) {
  try {
    const u = new URL(url);
    const hostAllowed =
      u.hostname === "cdn.jsdelivr.net" ||
      u.hostname === "cdnjs.cloudflare.com" ||
      u.hostname === "unpkg.com";
    return hostAllowed && /mathjax/i.test(u.href);
  } catch (_) {
    return false;
  }
}

function resourceUrl(raw, base) {
  const local = localUrl(raw, base);
  if (local) return local;
  try {
    const u = new URL(raw.replace(/&amp;/g, "&"), base);
    u.hash = "";
    return isMathJaxAsset(u.href) ? u.href : null;
  } catch (_) {
    return null;
  }
}

async function mathJaxPackageUrls(scriptUrl) {
  // Mantiene lo stesso identificatore di versione/alias usato dalla pagina
  // (ad es. @3), altrimenti le richieste del browser non corrisponderebbero
  // alle chiavi presenti nella Cache API.
  const match = scriptUrl.match(/^https:\/\/cdn\.jsdelivr\.net\/npm\/mathjax@([^/]+)\/es5\//i);
  if (!match) throw new Error("URL MathJax non riconosciuto su jsDelivr");
  const packageSpec = match[1];
  const manifestUrl =
    "https://data.jsdelivr.com/v1/package/npm/mathjax@" + packageSpec + "/flat";
  const packageBase =
    "https://cdn.jsdelivr.net/npm/mathjax@" + packageSpec;
  const response = await fetch(manifestUrl, { mode: "cors", cache: "no-store" });
  if (!response.ok) throw new Error("MathJax manifest HTTP " + response.status);
  const manifest = await response.json();
  const files = Array.isArray(manifest.files) ? manifest.files : [];
  return files
    .map((file) => file.name)
    .filter((name) =>
      name.startsWith("/es5/") &&
      /\.(?:js|css|woff2?|ttf|otf|json)$/i.test(name)
    )
    .map((name) => packageBase + name);
}

function extractSitemapUrls(xml) {
  const found = [];
  const re = /<loc\b[^>]*>\s*([\s\S]*?)\s*<\/loc>/gi;
  let match;
  while ((match = re.exec(xml)) !== null) {
    const url = localUrl(match[1].trim(), self.location.origin + BASE_PATH);
    if (url) found.push(url);
  }
  return [...new Set(found)];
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
  return found;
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
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error("HTTP " + response.status);
  await cache.put(url, response.clone());
  return response;
}

async function runCacheSite() {
  const cache = await caches.open(CACHE_NAME);
  const markerRequest = new Request(COMPLETED_MARKER);

  // Un marker persistente impedisce ogni ripetizione durante la navigazione.
  if (await cache.match(markerRequest)) {
    await reportProgress(0, 0, "already-complete");
    return;
  }

  const sitemapUrl = new URL("sitemap.xml", self.location.origin + BASE_PATH).href;
  const sitemapResponse = await fetch(sitemapUrl, { cache: "no-store" });
  if (!sitemapResponse.ok) throw new Error("Sitemap HTTP " + sitemapResponse.status);

  const pages = extractSitemapUrls(await sitemapResponse.text());
  if (!pages.length) throw new Error("Nessuna pagina trovata nella sitemap");

  const resources = new Set([sitemapUrl, ...pages]);
  let failures = 0;
  let done = 0;
  const failedUrls = [];

  for (const pageUrl of pages) {
    try {
      const response = await fetchAndCache(pageUrl, cache);
      const html = await response.text();
      for (const url of extractHtmlUrls(html, pageUrl)) resources.add(url);
    } catch (error) {
      failures++;
      failedUrls.push(pageUrl + " (" + error.message + ")");
    }
    done++;
    await reportProgress(done, resources.size, "downloading");
  }

  // Quarto usa normalmente MathJax 3 via CDN. Scarica anche il pacchetto ES5
  // (componenti, CSS e font CHTML/woff) così le formule funzionano offline.
  const mathJaxScript = [...resources].find((url) =>
    /^https:\/\/cdn\.jsdelivr\.net\/npm\/mathjax@[^/]+\/es5\//i.test(url)
  );
  if (mathJaxScript) {
    try {
      for (const url of await mathJaxPackageUrls(mathJaxScript)) resources.add(url);
    } catch (error) {
      failures++;
      failedUrls.push("MathJax package (" + error.message + ")");
    }
  }

  const queue = [...resources].filter((url) => !pages.includes(url));
  const attempted = new Set(pages);
  while (queue.length) {
    const url = queue.shift();
    if (attempted.has(url)) continue;
    attempted.add(url);
    try {
      const response = await fetchAndCache(url, cache);
      const type = response.headers.get("content-type") || "";
      if (type.includes("text/css")) {
        for (const nested of extractCssUrls(await response.text(), url)) {
          if (!attempted.has(nested)) queue.push(nested);
        }
      }
    } catch (error) {
      failures++;
      failedUrls.push(url + " (" + error.message + ")");
    }
    done++;
    await reportProgress(done, done + queue.length, "downloading");
  }

  // Salva il marker anche in caso di errori parziali: non riprova al cambio pagina.
  await cache.put(markerRequest, new Response(JSON.stringify({
    done, failures, completedAt: new Date().toISOString()
  }), { headers: { "Content-Type": "application/json" } }));

  await reportProgress(done, done, failures ? "partial" : "complete",
    failedUrls.slice(0, 4).join("; "));
}

async function cacheSite() {
  if (!cacheJob) {
    cacheJob = runCacheSite()
      .catch(async (error) => {
        await reportProgress(0, 0, "error", error.message || String(error));
        throw error;
      })
      .finally(() => { cacheJob = null; });
  }
  return cacheJob;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  const isLocalSiteRequest =
    url.origin === self.location.origin && url.pathname.startsWith(BASE_PATH);
  const isMathJaxRequest = isMathJaxAsset(url.href);
  if (req.method !== "GET" || (!isLocalSiteRequest && !isMathJaxRequest)) return;

  if (req.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(req);
        if (response.ok) (await caches.open(CACHE_NAME)).put(req, response.clone());
        return response;
      } catch (_) {
        return (await caches.match(req)) ||
               (await caches.match(START_URL)) ||
               Response.error();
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
