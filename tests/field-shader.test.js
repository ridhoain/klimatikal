// Run with: node --test tests/field-shader.test.js
import assert from "node:assert";
import test from "node:test";

// layers.js reads tuning values from the address and the pointer type when it loads
globalThis.location = { search: "" };
globalThis.matchMedia = () => ({ matches: false });
const { FIELD_FS, fieldFlags, polesInView } = await import("../web/map/layers.js");

test("a plain colour layer needs none of the optional shader parts", () => {
  assert.deepEqual(fieldFlags({}), []);
  assert.deepEqual(fieldFlags({ type: true, lines: [1], cap: true }), ["F_TYPE", "F_LINES", "F_CAP"]);
});

test("every optional part of the colour shader is opened, closed and known to fieldFlags", () => {
  const opened = [...FIELD_FS.matchAll(/^#ifdef (\w+)$/gm)].map((m) => m[1]);
  assert.equal(opened.length, [...FIELD_FS.matchAll(/^#endif$/gm)].length);
  const known = fieldFlags({ type: 1, terrain: 1, lines: 1, pattern: 1, cap: 1 });
  assert.deepEqual([...new Set(opened)].sort(), [...known].sort());
});

test("the pole is drawn when it can be seen and skipped over Indonesia on a phone", () => {
  assert.equal(polesInView(-2, 3.2, 870), false);
  assert.equal(polesInView(75, 3.2, 870), true);
  assert.equal(polesInView(0, 0, 870), true);
});
