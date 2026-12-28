// Run with: node --test tests/quality.test.js
import assert from "node:assert";
import test from "node:test";
import { TIERS, firstTier, median, nextTier } from "../web/map/quality.js";

const now = 1e12;

test("a device that keeps up stays at full quality, battery saver's 30 frames a second included", () => {
  assert.equal(nextTier(0, 16.7), 0);
  assert.equal(nextTier(0, 33.4), 0);
});

test("a slow device steps down, a very slow one twice, and never past the last tier", () => {
  assert.equal(nextTier(0, 60), 1);
  assert.equal(nextTier(0, 200), 2);
  assert.equal(nextTier(TIERS.length - 1, 500), TIERS.length - 1);
});

test("a few slow frames do not move the median", () => {
  assert.equal(median([16, 16, 900, 16, 17, 16, 400]), 16);
});

test("touch devices reporting 4 GB or less start one step down; others, and browsers that do not say, at full quality", () => {
  assert.equal(firstTier({ memory: 4, touch: true, now }), 1);
  assert.equal(firstTier({ memory: 8, touch: true, now }), 0);
  assert.equal(firstTier({ memory: 4, touch: false, now }), 0);
  assert.equal(firstTier({ memory: undefined, touch: true, now }), 0);
});

test("an earlier result is used for a week, and nonsense in storage is ignored", () => {
  assert.equal(firstTier({ saved: { tier: 2, at: now - 864e5 }, memory: 8, touch: true, now }), 2);
  assert.equal(firstTier({ saved: { tier: 2, at: now - 8 * 864e5 }, memory: 8, touch: true, now }), 0);
  assert.equal(firstTier({ saved: { tier: 9, at: now }, memory: 8, touch: true, now }), 0);
});
