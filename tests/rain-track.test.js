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

test("pieces one empty cell apart become one system outside the tropics, with a bridge only in the drawn shape", () => {
  const blocks = [[100, 40, 3, 3], [104, 40, 2, 3], [110, 40, 3, 3]];
  const s = RainTrack.systems(find(blocks), find(blocks), W, H);
  assert.deepStrictEqual(s.areas.map((a) => [a.id, a.cells.length]), [[1, 15], [2, 9]]);
  const gap = 41 * W + 103;
  assert.strictEqual(s.lab[gap], 0);
  assert.strictEqual(s.draw.lab[gap], 1);
  assert.strictEqual(s.draw.areas[0].cells.length, 18);
  assert.strictEqual(s.wide.areas.length, 2);
  assert.deepStrictEqual([...new Set(s.areas[0].cells.map((n) => s.wide.lab[n]))], [1]);
});

test("a system keeps the summed size and the highest peak of its pieces", () => {
  const heavy = find([[100, 40, 3, 3], [104, 40, 2, 3]]);
  heavy.areas[1].peak = 40;
  const s = RainTrack.systems(heavy, heavy, W, H);
  assert.strictEqual(s.areas[0].peak, 40);
  assert.ok(Math.abs(s.areas[0].km2 - heavy.areas[0].km2 - heavy.areas[1].km2) < 1e-6);
});

test("in the tropics nearby pieces stay apart, unless they are on the same front or low", () => {
  const blocks = [[100, 90, 3, 3], [104, 90, 2, 3], [110, 90, 3, 3]];
  assert.strictEqual(RainTrack.systems(find(blocks), find(blocks), W, H).areas.length, 3);
  const front = { id: "front 0", km: 200, line: [[-80, -1], [-78, -1], [-76, -1]] };    // columns 100 to 104, 1° S
  const s = RainTrack.systems(find(blocks), find(blocks), W, H, [front]);
  assert.deepStrictEqual(s.areas.map((a) => a.cells.length), [15, 9]);
  assert.strictEqual(s.draw.areas[0].cells.length, 15);              // no bridge: the two pieces keep their own outlines
});

test("outside the tropics, pieces far apart on one low are one system", () => {
  const blocks = [[100, 40, 3, 3], [108, 40, 3, 3]];
  assert.strictEqual(RainTrack.systems(find(blocks), find(blocks), W, H).areas.length, 2);
  const low = { id: "low 7", km: 500, line: [[-75, 49]] };
  assert.strictEqual(RainTrack.systems(find(blocks), find(blocks), W, H, [low]).areas.length, 1);
});

test("3-hour steps need a tenth of the larger area, longer steps of the smaller", () => {
  // a 2-cell area grazing a 30-cell one: enough of the smaller, too little of the larger
  const a = find([[100, 90, 2, 1]]), b = find([[102, 90, 10, 3]]);
  assert.strictEqual(RainTrack.step(a, 1, b, 3, still, W, H), null);
  assert.strictEqual(RainTrack.step(a, 1, b, 6, still, W, H).id, 1);
});

test("gap gives the shortest distance from a line to some places, across the date line", () => {
  const g = RainTrack.gap([[179.5, 0], [175, 0]], [[-179.5, 0]]);
  assert.ok(Math.abs(g.km - 111.2) < 1);
  assert.deepStrictEqual(g.at, [179.5, 0]);
  assert.strictEqual(RainTrack.gap([], [[0, 0]]).km, Infinity);
});

// Two rain cores joined by lighter rain, 16 x 4 cells at 45 to 48° N, split because it is over the size limit.
const twoCores = (extra = []) => {
  const A = new Float32Array(W * H);
  const put = (x0, x1, y0, y1, v) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) A[y * W + x] = v; };
  put(100, 115, 42, 45, 5); put(101, 103, 42, 45, 20); put(112, 114, 42, 45, 20);
  for (const b of extra) put(...b, 5);
  return HeatAreas.find(A, A, 0, { W, H, level: 3, splitStep: 3, splitMaxRaise: 60, maxKm2: 300000 });
};

test("outside the tropics, the parts of an area split for its size stay apart", () => {
  const found = twoCores();
  assert.strictEqual(found.areas.length, 2);
  assert.strictEqual(RainTrack.systems(found, found, W, H).areas.length, 2);
});

test("a nearby piece joins one part of a split area, and never bridges two parts", () => {
  // one patch within reach of both halves, across one empty row
  const found = twoCores([[106, 109, 47, 48]]);
  assert.strictEqual(found.areas.length, 3);
  const s = RainTrack.systems(found, found, W, H);
  assert.strictEqual(s.areas.length, 2);
  assert.strictEqual(s.areas.reduce((n, a) => n + a.cells.length, 0), found.areas.reduce((n, a) => n + a.cells.length, 0));
  assert.strictEqual(s.wide.areas.length, 2);
});

test("parts of a split area on the same front are still one system", () => {
  const found = twoCores(), front = { id: "f", km: 200, line: [[-80, 47], [-75, 47], [-70, 47], [-65, 47]] };
  assert.strictEqual(RainTrack.systems(found, found, W, H, [front]).areas.length, 1);
});
