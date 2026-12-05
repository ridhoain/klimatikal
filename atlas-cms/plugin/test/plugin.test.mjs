import test from "node:test";
import assert from "node:assert/strict";
import { missingForPublish, hash, rejectionReason, issueFor } from "../logic.mjs";
import { createPlugin } from "../index.mjs";

const complete = { scientific_id: "a", scientific_en: "b" };

test("missingForPublish: scientific text needed in both languages", () => {
  assert.deepEqual(missingForPublish({}), ["Scientific text (Indonesian)", "Scientific text (English)"]);
  assert.deepEqual(missingForPublish(complete), []);
});
test("missingForPublish: optional pairs need both languages or neither", () => {
  assert.equal(missingForPublish({ ...complete, summary_id: "x" }).length, 1);
  assert.deepEqual(missingForPublish({ ...complete, summary_id: "x", summary_en: "y" }), []);
});
test("missingForPublish: a photo needs alt, credit and citation", () => {
  const m = missingForPublish({ ...complete, photo: { src: "/x.jpg" } });
  assert.equal(m.length, 3);
  assert.deepEqual(missingForPublish({ ...complete, photo: { src: "/x.jpg" }, photo_alt: "a", photo_credit: "b", photo_licence: "c" }), []);
  assert.deepEqual(missingForPublish({ ...complete, photo_credit: "" }), []); // no photo, nothing to credit
});
test("rejectionReason stays within 500 characters", () => {
  assert.ok(rejectionReason(Array(100).fill("a long missing item")).length <= 500);
});
test("hash changes with the text", () => {
  assert.notEqual(hash("a"), hash("b"));
  assert.equal(hash("same"), hash("same"));
});
test("issueFor quotes the request and carries the triage label", () => {
  const i = issueFor({ name: "N", slug: "s", request: "line1\nline2", adminUrl: "u", who: "w" });
  assert.deepEqual(i.labels, ["needs-triage"]);
  assert.match(i.body, /> line1\n> line2/);
});

// ---- hooks with a mocked plugin context -------------------------------------------------
function harness({ fetchImpl } = {}) {
  const kv = new Map();
  const sent = [];
  const calls = [];
  const logs = [];
  const ctx = {
    kv: { get: async (k) => kv.get(k) ?? null, set: async (k, v) => void kv.set(k, v), delete: async (k) => kv.delete(k) },
    email: { send: async (m) => void sent.push(m) },
    users: { get: async () => ({ name: "Ainur", email: "ainur@x" }) },
    content: { get: async () => ({ id: "E1", slug: "mangkoso", data: { name_en: "Lightning Mangkoso", ...complete } }) },
    http: { fetch: async (url, init) => { calls.push({ url, init }); return fetchImpl ? fetchImpl(url, init) : { ok: true, status: 200, json: async () => ({ number: 7 }) }; } },
    log: { info: (...a) => logs.push(["info", ...a]), warn: (...a) => logs.push(["warn", ...a]), error: (...a) => logs.push(["error", ...a]) },
  };
  const hooks = createPlugin().hooks;
  const run = (name, event) => (hooks[name].handler ?? hooks[name])(event, ctx);
  return { run, kv, sent, calls, logs };
}
process.env.GITHUB_TOKEN = "t";
process.env.PAGES_DEPLOY_HOOK_URL = "https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/x";

test("beforePublish: an Editor is refused, an admin with complete text is allowed", async () => {
  const h = harness();
  const ev = (role, data) => ({ actor: { id: "u", role }, content: { data } });
  assert.equal((await h.run("content:beforePublish", ev(40, complete))).cancel, true);
  assert.equal(await h.run("content:beforePublish", ev(50, complete)), undefined);
  const r = await h.run("content:beforePublish", ev(50, {}));
  assert.equal(r.cancel, true);
  assert.match(r.reason, /Scientific text/);
  assert.equal(await h.run("content:beforePublish", { content: { data: complete } }), undefined); // system/scheduler
});
test("beforeUnpublish: only admins", async () => {
  const h = harness();
  assert.equal((await h.run("content:beforeUnpublish", { actor: { role: 40 } })).cancel, true);
  assert.equal(await h.run("content:beforeUnpublish", { actor: { role: 50 } }), undefined);
});
test("afterSave: ready tick sends one email, until unticked", async () => {
  const h = harness();
  const ev = (flag) => ({ id: "E1", collection: "phenomena", actor: { id: "u", role: 40 }, content: { id: "E1", data: { ready_for_review: flag } } });
  await h.run("content:afterSave", ev(true));
  await h.run("content:afterSave", ev(true)); // autosave repeats the same value
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].to, "atlas@klimatikal.com");
  assert.match(h.sent[0].subject, /Ready for review: Lightning Mangkoso/);
  await h.run("content:afterSave", ev(false));
  await h.run("content:afterSave", ev(true));
  assert.equal(h.sent.length, 2);
});
test("afterSave: saves without the field send nothing", async () => {
  const h = harness();
  await h.run("content:afterSave", { id: "E1", collection: "phenomena", content: { id: "E1", data: { name_en: "x" } } });
  assert.equal(h.sent.length, 0);
  assert.equal(h.calls.length, 0);
});
test("afterSave: animation request opens one issue, edits comment on it", async () => {
  const h = harness();
  const ev = (text) => ({ id: "E1", collection: "phenomena", actor: { id: "u", role: 40 }, content: { id: "E1", data: { animation_request: text } } });
  await h.run("content:afterSave", ev("make it move"));
  await h.run("content:afterSave", ev("make it move")); // unchanged
  assert.equal(h.calls.length, 1);
  assert.match(h.calls[0].url, /repos\/ridhoain\/klimatikal\/issues$/);
  assert.equal(JSON.parse(h.calls[0].init.body).labels[0], "needs-triage");
  assert.equal(h.calls[0].init.headers.Authorization, "Bearer t");
  await h.run("content:afterSave", ev("make it move, slower"));
  assert.equal(h.calls.length, 2);
  assert.match(h.calls[1].url, /issues\/7\/comments$/);
});
test("afterSave: a failing mail or GitHub never throws", async () => {
  const h = harness({ fetchImpl: async () => ({ ok: false, status: 500 }) });
  await h.run("content:afterSave", { id: "E1", collection: "phenomena", content: { id: "E1", data: { animation_request: "x" } } });
  assert.ok(h.logs.some((l) => l[0] === "error"));
});
test("afterPublish and afterUnpublish ask Pages to rebuild", async () => {
  const h = harness();
  await h.run("content:afterPublish", {});
  await h.run("content:afterUnpublish", {});
  assert.equal(h.calls.length, 2);
  assert.equal(h.calls[0].init.method, "POST");
});
