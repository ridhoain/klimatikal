const test = require("node:test");
const assert = require("node:assert");
const HeatAreas = require("../web/heat-areas.js");
const RainTrack = require("../web/rain-track.js");

// A 1° global grid with rain (mm/3h) in the listed blocks [x, y, width, height].
const W = 360, H = 181;
function find(blocks) {
  const f = new Float32Array(W * H);
  for (const [x0, y0, w, h] of blocks) for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) f[y * W + (x % W)] = 20;
  return HeatAreas.find(f, f, 0, { W, H, level: 15 });
}
const still = () => [0, 0];
// About one 1° cell per 3 h westward at the equator.
const westward = () => [-10.3, 0];

test("advect moves cells with the wind and wraps at the date line", () => {
  const n = 90 * W;
  assert.deepStrictEqual(RainTrack.advect([n], -10.3, 0, 3, W, H), [n + W - 1]);
  assert.deepStrictEqual(RainTrack.advect([n], 0, 10.3, 3, W, H), [n - W]);
  assert.deepStrictEqual(RainTrack.advect([n + 5], -10.3, 0, -3, W, H), [n + 6]);
});

test("a fast area is only followed once the wind shift is applied", () => {
  const a = find([[100, 90, 3, 3]]), b = find([[94, 90, 3, 3]]);
  assert.strictEqual(RainTrack.step(a, 1, b, 3, still, W, H), null);
  const fast = () => [-61.8, 0];
  assert.deepStrictEqual(RainTrack.step(a, 1, b, 3, fast, W, H), { id: 1, branches: 1, joined: 0 });
});

test("a split is counted and the larger part is followed", () => {
  const a = find([[100, 90, 8, 3]]), b = find([[99, 90, 5, 3], [105, 90, 2, 3]]);
  const r = RainTrack.step(a, 1, b, 3, westward, W, H);
  assert.strictEqual(r.branches, 2);
  assert.strictEqual(b.areas[r.id - 1].cells.length, 15);
});

test("areas that become one are counted as joining", () => {
  const a = find([[100, 90, 4, 3], [106, 90, 3, 3]]), b = find([[99, 90, 10, 3]]);
  const r = RainTrack.step(a, 1, b, 3, westward, W, H);
  assert.deepStrictEqual(r, { id: 1, branches: 1, joined: 1 });
});

test("leg gives distance and compass bearing", () => {
  const l = RainTrack.leg([110, 0], [109, 0]);
  assert.ok(Math.abs(l.km - 111.2) < 0.5);
  assert.ok(Math.abs(l.bearing - 270) < 0.5);
});

test("a heavy area's wider area is found, and the heavy areas inside it are ordered", () => {
  const wide = find([[100, 90, 12, 3], [130, 90, 3, 3]]);
  const heavy = { ...find([[100, 90, 4, 3], [108, 90, 2, 3]]), W, H };
  const id = RainTrack.holder(heavy.areas[0].cells, wide.lab);
  assert.strictEqual(wide.areas[id - 1].cells.length, 36);
  assert.deepStrictEqual(RainTrack.inside(id, wide.lab, heavy).map((a) => a.cells.length), [12, 6]);
  const east = heavy.areas.find((a) => a.cells.length === 6);
  assert.strictEqual(RainTrack.inside(id, wide.lab, heavy, east.cells)[0], east);
  assert.deepStrictEqual(RainTrack.inside(RainTrack.holder(wide.areas.find((a) => a.cells.length === 9).cells, wide.lab), wide.lab, heavy), []);
});
