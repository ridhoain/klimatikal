// Run with: node --test "tests/*.test.js"
import assert from "node:assert/strict";
import { test } from "node:test";
import { allowedOrigin, cacheable, handle } from "../ops/data-worker/worker.js";

const BASE = "https://data.klimatikal.com";

// A Cache API stand-in that keeps the whole response per URL.
function fakeCache() {
  const store = new Map();
  return {
    store,
    async match(req) {
      const r = store.get(req.url);
      return r ? r.clone() : undefined;
    },
    async put(req, res) {
      store.set(req.url, res);
    },
  };
}

// An R2 stand-in that behaves like the real bucket's CORS rule: the header only for an
// allowed Origin, always Vary: Origin. Records the requests it saw.
function fakeR2(objects) {
  const seen = [];
  const fn = async (req) => {
    seen.push(req);
    const path = new URL(req.url).pathname;
    const o = objects[path];
    const origin = req.headers.get("origin");
    const h = new Headers({ vary: "Origin" });
    if (origin === "https://klimatikal.com") h.set("access-control-allow-origin", origin);
    if (!o) return new Response("not found", { status: 404, headers: h });
    for (const [k, v] of Object.entries(o.headers || {})) h.set(k, v);
    return new Response(o.body, { status: 200, headers: h });
  };
  fn.seen = seen;
  return fn;
}

function ctx() {
  const pending = [];
  return { pending, waitUntil: (p) => pending.push(p), done: () => Promise.all(pending) };
}

const OBJECTS = {
  "/latest.json": { body: '{"run":"x"}', headers: { "cache-control": "public, max-age=60" } },
  "/runs/x/wind/000.png": { body: "png", headers: { "cache-control": "public, max-age=31536000, immutable" } },
  "/olr/record/20261226.npz": { body: "npz", headers: { "cache-control": "public, max-age=31536000, immutable" } },
  "/nocache.json": { body: "{}", headers: {} },
};

const get = (path, headers = {}) => new Request(BASE + path, { headers });

test("cacheable: only 200 with a positive max-age, not private or no-store, not records", () => {
  const r = (status, cc) => new Response("", { status, headers: cc ? { "cache-control": cc } : {} });
  assert.equal(cacheable(r(200, "public, max-age=60"), `${BASE}/a`), true);
  assert.equal(cacheable(r(200, "public, s-maxage=30"), `${BASE}/a`), true);
  assert.equal(cacheable(r(200, "public, max-age=0"), `${BASE}/a`), false);
  assert.equal(cacheable(r(200, "private, max-age=60"), `${BASE}/a`), false);
  assert.equal(cacheable(r(200, "no-store"), `${BASE}/a`), false);
  assert.equal(cacheable(r(200, "no-cache, max-age=60"), `${BASE}/a`), false);
  assert.equal(cacheable(r(200, null), `${BASE}/a`), false);
  assert.equal(cacheable(r(404, "public, max-age=60"), `${BASE}/a`), false);
  assert.equal(cacheable(r(200, "public, max-age=60"), `${BASE}/olr/record/1.npz`), false);
});

test("a miss is fetched without Origin, cached without CORS, then served as a hit", async () => {
  const r2 = fakeR2(OBJECTS);
  const cache = fakeCache();
  const c = ctx();
  const first = await handle(get("/runs/x/wind/000.png", { origin: "https://klimatikal.com" }), c, { fetch: r2, cache });
  await c.done();
  assert.equal(first.headers.get("x-data-cache"), "MISS");
  assert.equal(first.headers.get("access-control-allow-origin"), "https://klimatikal.com");
  assert.equal(await first.text(), "png");
  assert.equal(r2.seen[0].headers.get("origin"), null);
  const stored = cache.store.get(`${BASE}/runs/x/wind/000.png`);
  assert.equal(stored.headers.get("access-control-allow-origin"), null);
  assert.equal(stored.headers.get("vary"), null);

  const second = await handle(get("/runs/x/wind/000.png", { origin: "https://www.klimatikal.com" }), ctx(), { fetch: r2, cache });
  assert.equal(second.headers.get("x-data-cache"), "HIT");
  assert.equal(second.headers.get("access-control-allow-origin"), "https://www.klimatikal.com");
  assert.equal(second.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.equal(await second.text(), "png");
  assert.equal(r2.seen.length, 1);
});

test("a copy cached from a request without Origin still gets CORS for the map", async () => {
  const r2 = fakeR2(OBJECTS);
  const cache = fakeCache();
  const c = ctx();
  await handle(get("/latest.json"), c, { fetch: r2, cache });
  await c.done();
  const res = await handle(get("/latest.json", { origin: "https://klimatikal.com" }), ctx(), { fetch: r2, cache });
  assert.equal(res.headers.get("x-data-cache"), "HIT");
  assert.equal(res.headers.get("access-control-allow-origin"), "https://klimatikal.com");
  assert.equal(res.headers.get("vary"), "Origin");
});

test("other origins get no CORS header, from cache or not", async () => {
  const r2 = fakeR2(OBJECTS);
  const cache = fakeCache();
  const c = ctx();
  const a = await handle(get("/latest.json", { origin: "https://evil.example" }), c, { fetch: r2, cache });
  await c.done();
  const b = await handle(get("/latest.json", { origin: "https://evil.example" }), ctx(), { fetch: r2, cache });
  assert.equal(a.headers.get("access-control-allow-origin"), null);
  assert.equal(b.headers.get("access-control-allow-origin"), null);
});

test("objects without a max-age and record archives are not cached", async () => {
  const r2 = fakeR2(OBJECTS);
  const cache = fakeCache();
  for (const p of ["/nocache.json", "/olr/record/20261226.npz"]) {
    const res = await handle(get(p, { origin: "https://klimatikal.com" }), ctx(), { fetch: r2, cache });
    assert.equal(res.headers.get("x-data-cache"), "BYPASS");
    assert.equal(res.headers.get("access-control-allow-origin"), "https://klimatikal.com");
  }
  assert.equal(cache.store.size, 0);
});

test("a missing file gives the branded page to a browser and a plain 404 to the map", async () => {
  const r2 = fakeR2(OBJECTS);
  const page = await handle(get("/nothing", { accept: "text/html" }), ctx(), { fetch: r2, cache: fakeCache() });
  assert.equal(page.status, 404);
  assert.match(await page.text(), /Nothing here but open air/);
  const plain = await handle(get("/nothing.png", { origin: "https://klimatikal.com" }), ctx(), { fetch: r2, cache: fakeCache() });
  assert.equal(plain.status, 404);
  assert.equal(plain.headers.get("access-control-allow-origin"), "https://klimatikal.com");
});

test("HEAD and Range requests pass straight through with the visitor's Origin", async () => {
  const r2 = fakeR2(OBJECTS);
  const cache = fakeCache();
  await handle(new Request(`${BASE}/latest.json`, { method: "HEAD", headers: { origin: "https://klimatikal.com" } }), ctx(), { fetch: r2, cache });
  await handle(get("/latest.json", { range: "bytes=0-3", origin: "https://klimatikal.com" }), ctx(), { fetch: r2, cache });
  assert.equal(r2.seen.length, 2);
  assert.equal(r2.seen[0].headers.get("origin"), "https://klimatikal.com");
  assert.equal(cache.store.size, 0);
});

test("a cache failure falls back to R2", async () => {
  const r2 = fakeR2(OBJECTS);
  const broken = { match: async () => { throw new Error("boom"); }, put: async () => {} };
  const orig = console.error;
  console.error = () => {};
  try {
    const res = await handle(get("/latest.json", { origin: "https://klimatikal.com" }), ctx(), { fetch: r2, cache: broken });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("access-control-allow-origin"), "https://klimatikal.com");
  } finally {
    console.error = orig;
  }
});

test("origins: the site, www and Pages previews, as in the R2 CORS rule", () => {
  assert.equal(allowedOrigin("https://klimatikal.com"), true);
  assert.equal(allowedOrigin("https://www.klimatikal.com"), true);
  assert.equal(allowedOrigin("https://3f2a9c1d.klimatikal.pages.dev"), true);
  assert.equal(allowedOrigin("https://branch-name.klimatikal.pages.dev"), true);
  assert.equal(allowedOrigin("https://klimatikal.pages.dev.evil.example"), false);
  assert.equal(allowedOrigin("https://evilklimatikal.pages.dev"), false);
  assert.equal(allowedOrigin("http://3f2a9c1d.klimatikal.pages.dev"), false);
  assert.equal(allowedOrigin(null), false);
});
