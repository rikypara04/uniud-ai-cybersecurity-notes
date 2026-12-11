const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const BASE_PATH = "/uniud-ai-cybersecurity-notes/";
const ORIGIN = "https://example.test";
const BASE_URL = ORIGIN + BASE_PATH;
const serviceWorkerSource = fs.readFileSync(
  path.join(__dirname, "..", "service-worker.js"),
  "utf8"
);

function createWorker(fetcher) {
  const handlers = new Map();
  const responses = new Map();
  const messages = [];
  const toUrl = (value) => new URL(
    typeof value === "string" ? value : value.url,
    BASE_URL
  ).href;
  class WorkerRequest {
    constructor(value) {
      this.url = toUrl(value);
    }
  }
  const cache = {
    async add(request) {
      responses.set(toUrl(request), new Response("start"));
    },
    async match(request) {
      const response = responses.get(toUrl(request));
      return response && response.clone();
    },
    async put(request, response) {
      responses.set(toUrl(request), response.clone());
    },
    async keys() {
      return [...responses.keys()].map((url) => new WorkerRequest(url));
    }
  };
  const client = { postMessage: (message) => messages.push(message) };
  const self = {
    location: { origin: ORIGIN },
    navigator: { onLine: true },
    clients: {
      async matchAll() { return [client]; },
      async claim() {}
    },
    async skipWaiting() {},
    addEventListener(name, handler) { handlers.set(name, handler); }
  };
  const caches = {
    async open() { return cache; },
    async keys() { return []; },
    async match(request) { return cache.match(request); }
  };
  vm.runInNewContext(serviceWorkerSource, {
    self,
    caches,
    fetch: fetcher,
    Request: WorkerRequest,
    URL,
    Response,
    setTimeout,
    clearTimeout
  }, { filename: "service-worker.js" });

  return { handlers, cache, messages };
}

async function dispatch(worker, name, event = {}) {
  let pending;
  worker.handlers.get(name)({
    ...event,
    waitUntil(promise) { pending = promise; }
  });
  if (pending) await pending;
}

async function activate(worker) {
  await dispatch(worker, "install");
  await dispatch(worker, "activate");
}

test("retries transient 503 responses for pages and their assets", async () => {
  let pageAttempts = 0;
  let assetAttempts = 0;
  const pageUrl = BASE_URL + "notes/example.html";
  const assetUrl = BASE_URL + "assets/example.js";
  const worker = createWorker(async (input) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.endsWith("/sitemap.xml")) {
      return new Response(`<urlset><url><loc>${pageUrl}</loc></url></urlset>`);
    }
    if (url === pageUrl && ++pageAttempts === 1) {
      return new Response("temporarily unavailable", { status: 503 });
    }
    if (url === pageUrl) {
      return new Response(`<script src="${assetUrl}"></script>`, {
        headers: { "Content-Type": "text/html" }
      });
    }
    if (url === assetUrl && ++assetAttempts === 1) {
      return new Response("temporarily unavailable", { status: 503 });
    }
    if (url === assetUrl) return new Response("ok");
    throw new Error("Unexpected request: " + url);
  });

  await activate(worker);

  assert.equal(pageAttempts, 2);
  assert.equal(assetAttempts, 2);
  assert.ok(await worker.cache.match(new URL("__offline_download_v8_complete__", BASE_URL).href));
  assert.ok(worker.messages.some((message) => message.status === "complete"));
});

test("reports missing resources concisely and does not retry permanent 404s", async () => {
  const pageUrl = BASE_URL + "notes/example.html";
  const missingUrl = BASE_URL + "exercises/missing-sheet.pdf";
  let missingAttempts = 0;
  const worker = createWorker(async (input) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.endsWith("/sitemap.xml")) {
      return new Response(`<urlset><url><loc>${pageUrl}</loc></url></urlset>`);
    }
    if (url === pageUrl) {
      return new Response(`<a href="${missingUrl}">exercise</a>`, {
        headers: { "Content-Type": "text/html" }
      });
    }
    if (url === missingUrl) {
      missingAttempts++;
      return new Response("not found", { status: 404 });
    }
    throw new Error("Unexpected request: " + url);
  });

  await activate(worker);

  assert.equal(missingAttempts, 1);
  assert.equal(await worker.cache.match(new URL("__offline_download_v8_complete__", BASE_URL).href), undefined);
  const partial = worker.messages.find((message) => message.status === "partial");
  assert.ok(partial);
  assert.match(partial.detail, /1 risorsa non scaricata \(HTTP 404: 1\)/);
  assert.match(partial.detail, /missing-sheet\.pdf \(HTTP 404\)/);
  assert.doesNotMatch(partial.detail, /https:\/\/example\.test/);
});

test("linked PDF handouts in affected pages must exist in the repository", () => {
  const documents = [
    path.join(__dirname, "..", "04-deep-learning", "exercises", "index.qmd"),
    path.join(__dirname, "..", "02-automated-reasoning", "notes", "20-asp-laboratory-combinatorial-models.qmd")
  ];
  for (const document of documents) {
    const source = fs.readFileSync(document, "utf8");
    for (const [, target] of source.matchAll(/\]\(([^)]+\.pdf)(?:#[^)]*)?\)/g)) {
      assert.ok(
        fs.existsSync(path.resolve(path.dirname(document), target)),
        `${path.relative(path.join(__dirname, ".."), document)} links to missing ${target}`
      );
    }
  }
});
