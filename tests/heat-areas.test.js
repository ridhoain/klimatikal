// Run with: node --test tests/heat-areas.test.js
const test = require("node:test");
const assert = require("node:assert");
const HA = require("../web/heat-areas.js");

// A small 1° grid (W = 360 cells round the globe, so res = 1°) with hot cells painted in; everything else is 20 °C.
const W = 360, H = 181;
const grid = (hot) => {
  const g = new Float32Array(W * H).fill(20);
  for (const [x, y, v] of hot) g[y * W + x] = v;
  return g;
};
// On this coarse grid one cell is about 12,000 km², so the size rules are set here and tested on their own below.
const findIn = (hot, o = {}) => { const g = grid(hot); return HA.find(g, g, 0, { W, H, level: 38, extreme: 46, minKm2: 0, maxKm2: Infinity, ...o }); };

test("touching cells, diagonals included, make one area; a gap of one cell makes two", () => {
  const { areas } = findIn([[100, 90, 40], [101, 91, 41], [105, 90, 39], [106, 90, 39]]);
  assert.strictEqual(areas.length, 2);
  assert.deepStrictEqual(areas.map((a) => a.cells.length).sort(), [2, 2]);
});

test("a lone hot cell is not an area and is marked -1", () => {
  const { lab, areas } = findIn([[50, 60, 44]]);
  assert.strictEqual(areas.length, 0);
  assert.strictEqual(lab[60 * W + 50], -1);
  assert.strictEqual(findIn([[50, 60, 44]], { minCells: 1 }).areas.length, 1);
});

test("level is inclusive, and the two steps are blended", () => {
  assert.strictEqual(findIn([[10, 10, 38], [11, 10, 38]]).areas.length, 1);
  assert.strictEqual(findIn([[10, 10, 37.99], [11, 10, 37.99]]).areas.length, 0);
  const A = grid([[10, 10, 36], [11, 10, 36]]), B = grid([[10, 10, 40], [11, 10, 40]]);
  assert.strictEqual(HA.find(A, B, 0.25, { W, H, level: 38, minKm2: 0 }).areas.length, 0);   // 37
  assert.strictEqual(HA.find(A, B, 0.5, { W, H, level: 38, minKm2: 0 }).areas.length, 1);    // 38
});

test("peak, position, size and extreme part", () => {
  // two cells on the equator (row 90 is 0°), one of them at 47
  const { areas } = findIn([[200, 90, 40], [201, 90, 47]]);
  const a = areas[0];
  assert.strictEqual(a.peak, 47);
  assert.strictEqual(a.lon, 201 - 180);
  assert.strictEqual(a.lat, 0);
  const cell = 111.32 ** 2;                         // 1° by 1° at the equator, km²
  assert.ok(Math.abs(a.km2 - 2 * cell) < 1);
  assert.ok(Math.abs(a.extKm2 - cell) < 1);
  // cells shrink towards the poles
  const b = findIn([[200, 30, 40], [201, 30, 40]]).areas[0];     // 60° N
  assert.ok(Math.abs(b.km2 - 2 * cell * 0.5) < 1);
});

test("the outline of a block is one closed outer ring, a ring of cells also has its hole", () => {
  const hot = [];
  for (let x = 10; x < 13; x++) for (let y = 20; y < 23; y++) hot.push([x, y, 40]);
  let { lab, areas } = findIn(hot);
  let polys = HA.rings(lab, W, H, areas[0], 0);       // no smoothing: the raw cell edges
  assert.strictEqual(polys.length, 1);
  assert.strictEqual(polys[0].length, 1);
  assert.strictEqual(HA.signedArea(polys[0][0]), 9);  // 3 by 3 cells, clockwise on screen

  ({ lab, areas } = findIn(hot.filter(([x, y]) => !(x === 11 && y === 21))));   // punch out the middle
  polys = HA.rings(lab, W, H, areas[0], 0);
  assert.strictEqual(polys.length, 1);
  assert.strictEqual(polys[0].length, 2);
  assert.strictEqual(HA.signedArea(polys[0][0]) + HA.signedArea(polys[0][1]), 8);
});

test("cells touching only at a corner still give closed rings that cover both", () => {
  const { lab, areas } = findIn([[30, 40, 40], [31, 41, 40]]);
  const polys = HA.rings(lab, W, H, areas[0], 0);
  const total = polys.reduce((s, p) => s + p.reduce((t, r) => t + HA.signedArea(r), 0), 0);
  assert.strictEqual(total, 2);
});

test("smoothing keeps the outline close to the cells", () => {
  const { lab, areas } = findIn([[30, 40, 40], [31, 40, 40]]);
  const r = HA.rings(lab, W, H, areas[0])[0][0];
  assert.ok(r.length > 6);
  const a = HA.signedArea(r);
  assert.ok(a > 1.4 && a < 2, `smoothed area ${a}`);  // corners cut, but most of the two cells kept
});

test("GeoJSON: one MultiPolygon per area in lon/lat, closed rings, outer ring anticlockwise", () => {
  const { lab, areas } = findIn([[200, 90, 40], [201, 90, 47]]);
  const fc = HA.toGeoJSON(lab, areas, W, H, 46);
  assert.strictEqual(fc.features.length, 1);
  const f = fc.features[0];
  assert.strictEqual(f.id, 1);
  assert.strictEqual(f.properties.x, 1);
  assert.strictEqual(f.properties.peak, 47);
  const ring = f.geometry.coordinates[0][0];
  assert.deepStrictEqual(ring[0], ring[ring.length - 1]);
  for (const [lon, lat] of ring) { assert.ok(lon >= 19.5 && lon <= 21.5); assert.ok(lat >= -0.5 && lat <= 0.5); }
  let s = 0;
  for (let j = 0; j < ring.length - 1; j++) s += ring[j][0] * ring[j + 1][1] - ring[j + 1][0] * ring[j][1];
  assert.ok(s > 0, "RFC 7946 outer rings run anticlockwise");
});

test("areaNear finds the area at a point or within reach, and nothing beyond", () => {
  const { lab } = findIn([[200, 90, 40], [201, 90, 40]]);
  assert.strictEqual(HA.areaNear(lab, W, H, 20, 0), 1);
  assert.strictEqual(HA.areaNear(lab, W, H, 23, 0), 1);       // two cells east of the area
  assert.strictEqual(HA.areaNear(lab, W, H, 24, 0), 0);
  const solo = findIn([[100, 90, 45]]);                       // a lone cell (-1) is not an area
  assert.strictEqual(HA.areaNear(solo.lab, W, H, -80, 0), 0);
});

test("follow picks the area that shares the most cells, or 0 when the heat has gone", () => {
  const before = findIn([[50, 50, 40], [51, 50, 40], [52, 50, 40]]).areas[0].cells;
  // later: the area has shifted one cell east and a second area sits next to its old west edge
  let now = findIn([[51, 50, 40], [52, 50, 40], [53, 50, 40], [48, 50, 40], [48, 51, 40]]);
  const id = HA.follow(now.lab, before);
  assert.ok(id > 0);
  assert.ok(now.areas[id - 1].cells.includes(53 + 50 * W));
  now = findIn([]);
  assert.strictEqual(HA.follow(now.lab, before), 0);
});

test("minimum size: on the 0.25 degree grid two touching cells count up to about 50 degrees, not nearer the pole", () => {
  const W4 = 1440, H4 = 721, g = new Float32Array(W4 * H4).fill(20);
  const at = (x, y, v) => { g[y * W4 + x] = v; };
  at(400, 360, 40); at(401, 360, 40);                         // 2 cells on the equator: about 1,540 km²
  at(500, 388, 40); at(501, 388, 40);                         // 2 cells at 7° S (Java): about 1,530 km²
  at(600, 160, 40); at(601, 160, 40);                         // 2 cells at 50° N: about 990 km²
  at(700, 360, 45);                                           // a lone cell never counts
  const { lab, areas } = HA.find(g, g, 0, { W: W4, H: H4, level: 38 });
  assert.strictEqual(areas.length, 2);
  assert.strictEqual(lab[160 * W4 + 600], -1);
  assert.strictEqual(lab[360 * W4 + 700], -1);
});

test("a large area splits around two separate hot cores, and every cell goes to one part", () => {
  // a 12 by 3 block at 39 with two hotter cores, 43 at the west end and 45 at the east end
  const hot = [];
  for (let x = 100; x < 112; x++) for (let y = 89; y < 92; y++) hot.push([x, y, x < 103 ? 43 : x > 108 ? 45 : 39]);
  const whole = findIn(hot);
  assert.strictEqual(whole.areas.length, 1);
  const cell = 111.32 ** 2;
  const s = findIn(hot, { maxKm2: 20 * cell });               // the block is 36 cells, so too large
  assert.strictEqual(s.areas.length, 2);
  assert.strictEqual(s.areas.reduce((n, a) => n + a.cells.length, 0), 36);
  assert.deepStrictEqual(s.areas.map((a) => Math.round(a.peak)).sort(), [43, 45]);
  for (const a of s.areas) for (const n of a.cells) assert.strictEqual(s.lab[n], a.id);
  // a cell midway goes to the nearer core
  const west = s.areas.find((a) => a.peak < 44);
  assert.ok(west.cells.includes(90 * W + 104));
  assert.ok(!west.cells.includes(90 * W + 107));
});

test("a large area with a single core stays whole", () => {
  const hot = [];
  for (let x = 100; x < 112; x++) for (let y = 89; y < 92; y++) hot.push([x, y, x === 105 ? 44 : 39]);
  assert.strictEqual(findIn(hot, { maxKm2: 5 * 111.32 ** 2 }).areas.length, 1);
});

test("cores smaller than the minimum size do not split an area", () => {
  const hot = [];
  for (let x = 100; x < 112; x++) for (let y = 89; y < 92; y++) hot.push([x, y, 39]);
  hot.push([100, 90, 45], [111, 90, 45]);                     // two lone hot cells
  const cell = 111.32 ** 2;
  assert.strictEqual(findIn(hot, { maxKm2: 5 * cell, minKm2: 1.5 * cell }).areas.length, 1);
});

test("the split follows the heat: a cell joins the core it is connected to through warmer cells, not the nearest one", () => {
  // two cores (45 west, 44 east) in a 39 block; a warm 42 tongue runs from the west core along the north edge to x = 108,
  // so its far end is nearer the east core but joins the west one
  const hot = [];
  for (let x = 100; x < 112; x++) for (let y = 89; y < 92; y++) hot.push([x, y, x < 103 ? 45 : x > 109 ? 44 : 39]);
  for (let x = 103; x <= 108; x++) hot.push([x, 89, 42]);
  const s = findIn(hot, { maxKm2: 20 * 111.32 ** 2 });
  assert.strictEqual(s.areas.length, 2);
  const west = s.areas.find((a) => a.peak === 45);
  assert.ok(west.cells.includes(89 * W + 108), "the tongue's end goes with the west core");
  assert.ok(Math.abs(west.midLon - west.cells.reduce((m, n) => m + (n % W) - 180, 0) / west.cells.length) < 1e-9);
});
