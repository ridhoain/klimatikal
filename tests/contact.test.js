// Run with: node --test "tests/*.test.js"
import assert from "node:assert/strict";
import { test } from "node:test";
import { LIMIT, onRequestPost, rateLimit, WINDOW_S } from "../functions/api/contact.js";

// A Cache API stand-in: stores the body text per URL and ignores max-age.
function fakeCache() {
  const store = new Map();
  return {
    store,
    async match(req) {
      const body = store.get(req.url);
      return body === undefined ? undefined : new Response(body);
    },
    async put(req, res) {
      store.set(req.url, await res.text());
    },
  };
}

const T0 = 1_700_000_000_000;

test("the first attempts go ahead and the one after the limit is told how long to wait", async () => {
  const cache = fakeCache();
  for (let i = 0; i < LIMIT; i++) assert.equal(await rateLimit(cache, "1.2.3.4", T0 + i * 1000), 0);
  const wait = await rateLimit(cache, "1.2.3.4", T0 + 5000);
  assert.equal(wait, WINDOW_S - 5);
});

test("each visitor has their own count", async () => {
  const cache = fakeCache();
  for (let i = 0; i < LIMIT; i++) await rateLimit(cache, "1.2.3.4", T0);
  assert.ok((await rateLimit(cache, "1.2.3.4", T0)) > 0);
  assert.equal(await rateLimit(cache, "5.6.7.8", T0), 0);
});

test("the count starts again once the window has passed", async () => {
  const cache = fakeCache();
  for (let i = 0; i < LIMIT; i++) await rateLimit(cache, "1.2.3.4", T0);
  assert.ok((await rateLimit(cache, "1.2.3.4", T0 + 1000)) > 0);
  assert.equal(await rateLimit(cache, "1.2.3.4", T0 + WINDOW_S * 1000 + 1), 0);
});

test("a cache that fails never blocks a visitor", async () => {
  const broken = {
    match: async () => {
      throw new Error("down");
    },
    put: async () => {
      throw new Error("down");
    },
  };
  assert.equal(await rateLimit(broken, "1.2.3.4", T0), 0);
});

// --- through the real handler ---------------------------------------------

const env = { RESEND_API_KEY: "r", TURNSTILE_SECRET: "t", CONTACT_TO: "to@example.test", CONTACT_FROM: "from@example.test" };
const form = { email: "a@example.test", subject: "Hello", message: "A real message here.", turnstile: "tok" };

function post(body, ip = "9.9.9.9") {
  return new Request("https://klimatikal.test/api/contact", {
    method: "POST",
    headers: { "content-type": "application/json", ...(ip ? { "CF-Connecting-IP": ip } : {}) },
    body: JSON.stringify(body),
  });
}

async function withFakes(fn) {
  const realFetch = globalThis.fetch;
  const sent = { turnstile: 0, resend: 0 };
  globalThis.fetch = async (url) => {
    if (String(url).includes("turnstile")) {
      sent.turnstile++;
      return Response.json({ success: true });
    }
    sent.resend++;
    return Response.json({ id: "x" });
  };
  Object.defineProperty(globalThis, "caches", { value: { default: fakeCache() }, configurable: true });
  try {
    await fn(sent);
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.caches;
  }
}

test("a normal first submission is sent", () =>
  withFakes(async (sent) => {
    const res = await onRequestPost({ request: post(form), env });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.equal(sent.resend, 1);
  }));

test("repeated submissions from one visitor are refused with a clear message, and nothing more is sent", () =>
  withFakes(async (sent) => {
    for (let i = 0; i < LIMIT; i++) assert.equal((await onRequestPost({ request: post(form), env })).status, 200);
    const res = await onRequestPost({ request: post(form), env });
    assert.equal(res.status, 429);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.match(body.error, /Too many messages.*wait \d+ minutes? and try again/);
    assert.ok(Number(res.headers.get("retry-after")) > 0);
    assert.equal(sent.resend, LIMIT);
    assert.equal(sent.turnstile, LIMIT);                       // the refused one never reached Turnstile
    assert.equal((await onRequestPost({ request: post(form, "8.8.8.8"), env })).status, 200);   // someone else is fine
  }));

test("invalid forms and honeypot hits are not counted against the visitor", () =>
  withFakes(async () => {
    for (let i = 0; i < LIMIT + 2; i++) {
      assert.equal((await onRequestPost({ request: post({ ...form, email: "nope" }), env })).status, 400);
      assert.equal((await onRequestPost({ request: post({ ...form, website: "http://spam" }), env })).status, 200);
    }
    assert.equal((await onRequestPost({ request: post(form), env })).status, 200);
  }));

test("without an IP (local development) nothing is limited", () =>
  withFakes(async () => {
    for (let i = 0; i < LIMIT + 2; i++) assert.equal((await onRequestPost({ request: post(form, null), env })).status, 200);
  }));
