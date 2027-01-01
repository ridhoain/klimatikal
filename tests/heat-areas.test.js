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

// ---- traced outlines (contour, fineRings) ----

const polyArea = (ring) => {                       // shoelace in degrees², sign ignored
  let s = 0;
  for (let j = 0; j < ring.length - 1; j++) s += ring[j][0] * ring[j + 1][1] - ring[j + 1][0] * ring[j][1];
  return Math.abs(s / 2);
};

test("contour: a disc closes into one ring of the right size; a ring shape gives an outer ring and a hole", () => {
  const fw = 21, fh = 21, F = new Float32Array(fw * fh);
  const fill = (fn) => { for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) F[y * fw + x] = (x === 0 || y === 0 || x === fw - 1 || y === fh - 1) ? -1 : fn(Math.hypot(x - 10, y - 10)); };
  fill((d) => 16 - d * d);
  const r = HA.contour(F, fw, fh);
  assert.strictEqual(r.length, 1);
  assert.ok(Math.abs(HA.signedArea(r[0]) - Math.PI * 16) < 2, `area ${HA.signedArea(r[0])}`);
  fill((d) => Math.min(d - 3, 8 - d));
  const r2 = HA.contour(F, fw, fh).map((q) => HA.signedArea(q)).sort((a, b) => a - b);
  assert.strictEqual(r2.length, 2);
  assert.ok(r2[0] < 0 && r2[1] > 0);
});

test("contour: diagonal inside corners join only when the cell centre is inside", () => {
  const F = Float32Array.from([-1, -1, -1, -1, -1, 1, -1, -1, -1, -1, 1, -1, -1, -1, -1, -1]);   // 4x4, (1,1) and (2,2) in
  assert.strictEqual(HA.contour(F, 4, 4).length, 1);                // the shared cell's centre averages 0: inside, joined
  F[6] = -3;                                                       // pull that centre below 0
  assert.strictEqual(HA.contour(F, 4, 4).length, 2);
});

test("fineRings follows the sampled value: a cooled ridge inside is cut out, a hot valley next to the cells is added", () => {
  const g = grid([[100, 90, 40], [101, 90, 40], [102, 90, 40]]);
  const { lab, areas } = HA.find(g, g, 0, { W, H, level: 38, minKm2: 0, maxKm2: Infinity });
  const a = areas[0], lonOf = (x) => x - 180;
  // flat: the area's own cells hot, everything else cold
  const flat = (lon, lat) => (lon >= lonOf(100) - 0.5 && lon <= lonOf(102) + 0.5 && Math.abs(lat) <= 0.5 ? 2 : -2);
  const base = HA.fineRings(lab, W, H, a, flat, 8);
  assert.strictEqual(base.length, 1);
  const baseA = polyArea(base[0][0]);
  assert.ok(Math.abs(baseA - 3) < 0.6, `flat area ${baseA}`);   // the cells, give or take an eighth of a cell per side
  // a hot valley in the empty cell to the east: the outline grows into it
  const valley = (lon, lat) => (lon > lonOf(102) && lon <= lonOf(103) + 0.4 && Math.abs(lat) <= 0.3 ? 2 : flat(lon, lat));
  assert.ok(polyArea(HA.fineRings(lab, W, H, a, valley, 8)[0][0]) > baseA + 0.3);
  // a cold ridge across the middle cell: the outline splits into two parts
  const ridge = (lon, lat) => (Math.abs(lon - lonOf(101)) < 0.2 ? -2 : flat(lon, lat));
  assert.strictEqual(HA.fineRings(lab, W, H, a, ridge, 8).length, 2);
  // cooled everywhere: nothing drawn
  assert.strictEqual(HA.fineRings(lab, W, H, a, () => -1, 8).length, 0);
});

test("fineRings: where two areas touch, neither outline reaches into the other's cells", () => {
  const lab = new Int32Array(W * H);
  lab[90 * W + 100] = 1; lab[90 * W + 101] = 1; lab[90 * W + 102] = 2; lab[90 * W + 103] = 2;
  const a1 = { id: 1, cells: [90 * W + 100, 90 * W + 101] };
  const hot = (lon, lat) => (lon >= 99.5 - 180 && lon <= 103.5 - 180 && Math.abs(lat) <= 0.5 ? 3 : -3);
  const ring = HA.fineRings(lab, W, H, a1, hot, 8)[0][0];
  const maxLon = Math.max(...ring.map((p) => p[0]));
  assert.ok(maxLon <= 101 - 180 + 0.5 + 0.125, `reaches ${maxLon}`);   // within one fine step of the shared edge
});

test("namePlaces: up to three places, villages included, spread out over the area", () => {
  const towns = [
    { name: "Big City", lng: 110, lat: -7 },
    { name: "Suburb", lng: 110.1, lat: -7.05 },        // under 0.25° from Big City
    { name: "Village", lng: 111, lat: -7 },
    { name: "Far Town", lng: 111.2, lat: -7.3 },
    { name: "Other Town", lng: 109, lat: -6.8 },
  ];
  assert.deepStrictEqual(HA.namePlaces(towns), ["Big City", "Village", "Far Town"]);
  assert.deepStrictEqual(HA.namePlaces(towns.slice(0, 2)), ["Big City"]);
  assert.deepStrictEqual(HA.namePlaces([...towns, { name: "Big City", lng: 120, lat: 0 }], 9), ["Big City", "Village", "Far Town", "Other Town"]);   // a repeated name is skipped
  assert.deepStrictEqual(HA.namePlaces([]), []);
});

test("describeRegion and regionTitle: part, much of, two regions, sea only", () => {
  const wa = { n: "Western Australia", i: "Australia Barat", a: 2.5e6, m: [122, -25], b: [113, -35, 129, -14] };
  const nt = { n: "Northern Territory", i: "Wilayah Utara", a: 1.35e6, m: [133, -19], b: [129, -26, 138, -11] };
  const cj = { n: "Central Java", i: "Jawa Tengah", a: 33000, m: [110, -7.3], b: [108.5, -8.2, 111.7, -6.4] };
  const cells = (r, lng, lat, k) => Array.from({ length: k }, () => ({ r, lng, lat }));
  // Pilbara: north-west of WA's centre
  const pil = HA.describeRegion(cells(wa, 118, -21, 80), 60000);
  assert.deepStrictEqual([pil.kind, pil.dir], ["part", "north-west"]);
  assert.strictEqual(HA.regionTitle(pil), "North-western part of Western Australia");   // the name starts with a direction already
  assert.strictEqual(HA.regionTitle({ kind: "part", r: { n: "Rajasthan" }, dir: "north" }), "Northern Rajasthan");
  assert.strictEqual(HA.regionTitle(pil, "id"), "Bagian barat laut Australia Barat");
  // near the centre
  assert.strictEqual(HA.describeRegion(cells(wa, 122.5, -24, 50), 50000).dir, "centre");
  // a name that already starts with a direction
  const cjN = HA.describeRegion(cells(cj, 110, -6.6, 60), 45000);
  assert.strictEqual(cjN.kind, "much");
  assert.strictEqual(HA.regionTitle(cjN), "Much of Central Java");
  assert.strictEqual(HA.regionTitle({ kind: "part", r: cj, dir: "north" }), "Northern part of Central Java");
  assert.strictEqual(HA.regionTitle({ kind: "part", r: cj, dir: "centre" }, "id"), "Bagian tengah Jawa Tengah");
  // across a border
  const two = HA.describeRegion([...cells(wa, 128, -18, 60), ...cells(nt, 130, -18, 40)], 70000);
  assert.strictEqual(HA.regionTitle(two), "Western Australia and Northern Territory");
  // a small share elsewhere does not count, and sea cells are ignored
  assert.strictEqual(HA.describeRegion([...cells(wa, 118, -21, 80), ...cells(nt, 130, -18, 10), ...cells(null, 0, 0, 30)], 60000).kind, "part");
  assert.strictEqual(HA.describeRegion(cells(null, 0, 0, 5), 60000), null);
});

test("inShape and misleading: places inside a drawn outline, and village names that read as a city elsewhere", () => {
  const sq = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
  const shape = [[sq(108, -8, 110, -6), sq(108.5, -7.5, 109, -7)]];       // one polygon with a hole
  assert.strictEqual(HA.inShape(shape, 109.5, -7), true);
  assert.strictEqual(HA.inShape(shape, 108.7, -7.2), false);               // in the hole
  assert.strictEqual(HA.inShape(shape, 111, -7), false);
  const all = [
    { n: "Bandung", lng: 107.6, lat: -6.9, cls: 3, pop: 2.4e6 },
    { n: "Bandung", lng: 108.9, lat: -7.0, cls: 1 },
    { n: "Kersana", lng: 108.86, lat: -6.98, cls: 1 },
    { n: "Pekalongan", lng: 109.67, lat: -6.89, cls: 3 },
  ];
  const odd = HA.misleading(all);
  assert.strictEqual(odd({ name: "Bandung", lng: 108.9, lat: -7.0, cls: 1 }), true);
  assert.strictEqual(odd({ name: "Bandung", lng: 107.6, lat: -6.9, cls: 3, pop: 2.4e6 }), false);   // the city itself
  assert.strictEqual(odd({ name: "Kersana", lng: 108.86, lat: -6.98, cls: 1 }), false);
});

test("isoRings follows the field between cell centres, and keeps width where the area barely reaches the level", () => {
  const W = 36, H = 19, values = new Float32Array(W * H), lab = new Int32Array(W * H);
  const cells = [5 * W + 5, 5 * W + 6];
  for (const n of cells) { values[n] = 3; lab[n] = 1; }
  const [poly, ...rest] = HA.isoRings(lab, W, H, { id: 1, cells }, values, 2.99);
  assert.strictEqual(rest.length, 0);
  const xs = poly[0].map((p) => p[0]), res = 360 / W;
  assert.ok(Math.max(...xs) - Math.min(...xs) > res);          // wider than the step between the two centres
  assert.ok(HA.inShape([poly], 5.5 * res - 180, 90 - 5 * res));
});

test("the size limit can depend on the latitude", () => {
  // two hot cores joined by a cooler neck, once near the equator and once at 50° N, on a 1° grid
  const W = 360, H = 181, f = new Float32Array(W * H);
  for (const y0 of [40, 90]) for (let y = y0; y < y0 + 3; y++) for (let x = 100; x < 111; x++) f[y * W + x] = x >= 104 && x < 107 ? 16 : 20;
  const out = HA.find(f, f, 0, { W, H, level: 15, maxKm2: (lat) => (Math.abs(lat) <= 23.5 ? 150000 : 1e9) });
  assert.deepStrictEqual(out.areas.map((a) => Math.round(a.midLat)).sort((a, b) => a - b), [-1, -1, 49]);
});
