// Run with: node --test "tests/*.test.js"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { cleanSource, cleanup, DAILY_NEW_LIMIT, handle, normalise, rateLimited, sameOrigin, store } from "../ops/error-worker/worker.js";

// A D1 stand-in over node:sqlite: prepare(...).bind(...).run() / .first().
function fakeD1() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../ops/error-worker/schema.sql", import.meta.url), "utf8"));
  return {
    db,
    prepare(sql) {
      const st = db.prepare(sql);
      let args = [];
      const api = {
        bind: (...a) => {
          args = a;
          return api;
        },
        run: async () => ({ meta: { changes: Number(st.run(...args).changes) } }),
        first: async () => st.get(...args),
      };
      return api;
    },
  };
}

function fakeCache() {
  const store = new Map();
  return {
    async match(req) {
      const b = store.get(req.url);
      return b === undefined ? undefined : new Response(b);
    },
    async put(req, res) {
      store.set(req.url, await res.text());
    },
  };
}

const post = (body, headers = {}) =>
  new Request("https://klimatikal.com/api/err", {
    method: "POST",
    headers: { origin: "https://klimatikal.com", "content-type": "application/json", "user-agent": "TestBrowser/1", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const report = { kind: "error", message: "x is not defined", source: "https://klimatikal.com/map.js?v=1", line: 10, col: 5, stack: "at f", page: "/?a=1#layer=wind", release: "abc" };
const noLimit = { rateLimited: async () => false };

test("same-origin check uses Origin, then Referer", () => {
  const r = (h) => new Request("https://klimatikal.com/api/err", { method: "POST", headers: h });
  assert.equal(sameOrigin(r({ origin: "https://klimatikal.com" })), true);
  assert.equal(sameOrigin(r({ origin: "https://www.klimatikal.com" })), true);
  assert.equal(sameOrigin(r({ referer: "https://klimatikal.com/en/" })), true);
  assert.equal(sameOrigin(r({ origin: "https://evil.example" })), false);
  assert.equal(sameOrigin(r({})), false);
});

test("normalise keeps the path only, clips long fields and rejects non-reports", () => {
  const n = normalise({ ...report, message: "m".repeat(900), stack: "s".repeat(5000) }, post(report));
  assert.equal(n.page, "/");
  assert.equal(n.message.length, 500);
  assert.equal(n.stack.length, 2000);
  assert.equal(n.ua, "TestBrowser/1");
  assert.equal(normalise({ kind: "other", message: "x" }, post(report)), null);
  assert.equal(normalise({ kind: "error" }, post(report)), null);
  assert.equal(normalise(null, post(report)), null);
});

test("a report is stored once per day and fingerprint, repeats are counted", async () => {
  const env = { DB: fakeD1() };
  assert.equal((await handle(post(report), env, noLimit)).status, 204);
  assert.equal((await handle(post({ ...report, col: 9, page: "/other" }), env, noLimit)).status, 204);
  assert.equal((await handle(post({ ...report, line: 11 }), env, noLimit)).status, 204);
  const rows = env.DB.db.prepare("SELECT line, count, page FROM errors ORDER BY line").all();
  assert.deepEqual(rows.map((r) => [r.line, r.count, r.page]), [[10, 2, "/"], [11, 1, "/"]]);
});

test("requests that are not reports are refused and store nothing", async () => {
  const env = { DB: fakeD1() };
  const get = new Request("https://klimatikal.com/api/err", { headers: { origin: "https://klimatikal.com" } });
  assert.equal((await handle(get, env, noLimit)).status, 405);
  assert.equal((await handle(post(report, { origin: "https://evil.example" }), env, noLimit)).status, 403);
  assert.equal((await handle(post("not json"), env, noLimit)).status, 400);
  assert.equal((await handle(post({ ...report, message: "x".repeat(9000) }), env, noLimit)).status, 413);
  assert.equal((await handle(post(report), env, { rateLimited: async () => true })).status, 429);
  assert.equal(env.DB.db.prepare("SELECT COUNT(*) AS n FROM errors").get().n, 0);
});

test("the per-IP limit allows 20 an hour, then resets", async () => {
  const cache = fakeCache();
  const t0 = Date.parse("2026-12-27T00:00:00Z");
  for (let i = 0; i < 20; i++) assert.equal(await rateLimited(cache, "1.2.3.4", t0), false);
  assert.equal(await rateLimited(cache, "1.2.3.4", t0), true);
  assert.equal(await rateLimited(cache, "5.6.7.8", t0), false);
  assert.equal(await rateLimited(cache, "1.2.3.4", t0 + 3601 * 1000), false);
});

test("past the daily cap new fingerprints are dropped, known ones still counted", async () => {
  const db = fakeD1();
  const now = new Date("2026-12-27T10:00:00Z");
  const ins = db.db.prepare("INSERT INTO errors (day, fp, first_seen, last_seen, count, kind, message) VALUES ('2026-12-27', ?, 't', 't', 1, 'error', 'm')");
  for (let i = 0; i < DAILY_NEW_LIMIT; i++) ins.run(`fp${i}`);
  const r = normalise(report, post(report));
  assert.equal(await store(db, r, "new-one", now), "capped");
  assert.equal(await store(db, r, "fp7", now), "counted");
});

test("cleanup deletes rows older than 90 days", async () => {
  const db = fakeD1();
  const ins = db.db.prepare("INSERT INTO errors (day, fp, first_seen, last_seen, count, kind, message) VALUES (?, 'f', 't', 't', 1, 'error', 'm')");
  ins.run("2026-09-01");
  ins.run("2026-12-01");
  await cleanup(db, new Date("2026-12-27T00:00:00Z"));
  assert.deepEqual(db.db.prepare("SELECT day FROM errors").all().map((r) => r.day), ["2026-12-01"]);
});

test("sources lose the hash, and the query unless they are scripts; empty numbers stay empty", () => {
  assert.equal(cleanSource("https://klimatikal.com/?nc=1#layer=wind&at=1,2"), "https://klimatikal.com/");
  assert.equal(cleanSource("https://klimatikal.com/map.js?v=abc#x"), "https://klimatikal.com/map.js?v=abc");
  assert.equal(cleanSource("not a url?with=query"), "not a url");
  assert.equal(cleanSource(null), null);
  const n = normalise({ kind: "report", message: "m", line: null, col: undefined }, post(report));
  assert.equal(n.line, null);
  assert.equal(n.col, null);
  assert.equal(normalise({ ...report, line: 0 }, post(report)).line, 0);
});

test("a row first written by a crawler takes the browser of the first real visitor, not the reverse", async () => {
  const env = { DB: fakeD1() };
  const bot = "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)";
  const ua = () => env.DB.db.prepare("SELECT ua, count FROM errors").get();
  await handle(post(report, { "user-agent": bot }), env, noLimit);
  await handle(post(report, { "user-agent": "Phone/1" }), env, noLimit);
  assert.deepEqual({ ...ua() }, { ua: "Phone/1", count: 2 });
  await handle(post(report, { "user-agent": bot }), env, noLimit);
  await handle(post(report, { "user-agent": "Laptop/1" }), env, noLimit);
  assert.deepEqual({ ...ua() }, { ua: "Phone/1", count: 4 });
});
