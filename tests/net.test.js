// Run with: node --test tests/net.test.js
import assert from "node:assert/strict";
import test from "node:test";
import { retryOnce } from "../web/map/net.js";

// A stand-in for a request that fails with each of `errors` in turn, then answers.
function flaky(...errors) {
  const f = async () => {
    f.calls += 1;
    if (errors.length) throw errors.shift();
    return "answer";
  };
  f.calls = 0;
  return f;
}
const dropped = () => new TypeError("Failed to fetch");

test("a dropped connection is tried once more", async () => {
  const request = flaky(dropped());
  assert.equal(await retryOnce(request, 0), "answer");
  assert.equal(request.calls, 2);
});

test("a second drop is given up on", async () => {
  const request = flaky(dropped(), dropped());
  await assert.rejects(retryOnce(request, 0), /Failed to fetch/);
  assert.equal(request.calls, 2);
});

test("an answer the server did give, such as a 404, is not asked for again", async () => {
  const request = flaky(new Error("404 Not Found"));
  await assert.rejects(retryOnce(request, 0), /404/);
  assert.equal(request.calls, 1);
});
