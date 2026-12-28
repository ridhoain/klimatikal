// Run with: node --test tests/tiles.test.js
import assert from "node:assert";
import test from "node:test";
import { allTiles, desiredTileRect, fillColor, tileUrl, tilesIn } from "../web/map/tiles.js";

// The real grid (pointseries.py / wind_tiles.py): 10 degree tiles, 19 rows (18 full plus the one-cell pole
// row), 36 columns.
const META = { tile_deg: 10, tile_cells: 40, tiles: [19, 36] };
const JAVA = { west: 105, east: 115, south: -9, north: -5 };          // roughly the default view

test("a regional view gets a small rectangle, not the whole grid", () => {
  const rect = desiredTileRect({ bounds: JAVA, globeOn: false, shifts: [0], meta: META });
  assert.ok(rect);
  assert.ok(rect.tx1 - rect.tx0 < META.tiles[1]);
  assert.ok(rect.ty1 - rect.ty0 < META.tiles[0]);
  // 105..115 E, tiles 10 degree wide from -180: tile 28 is 100..110 E, tile 29 is 110..120 E; with a
  // one-tile margin on each side that is columns 27..31 (half-open).
  assert.deepEqual([rect.tx0, rect.tx1], [27, 31]);
});

test("the globe falls back to every tile: no flat lon/lat rectangle to speak of", () => {
  assert.equal(desiredTileRect({ bounds: JAVA, globeOn: true, shifts: [0], meta: META }), null);
});

test("more than one world copy on screen falls back: dataUV()'s wrap, not a rectangle, is what is on screen", () => {
  assert.equal(desiredTileRect({ bounds: JAVA, globeOn: false, shifts: [-1, 0, 1], meta: META }), null);
  assert.equal(desiredTileRect({ bounds: JAVA, globeOn: false, shifts: [1], meta: META }), null);
});

test("a view that already wraps the whole world falls back", () => {
  assert.equal(desiredTileRect({ bounds: { west: -200, east: 200, south: -10, north: 10 }, globeOn: false, shifts: [0], meta: META }), null);
});

test("a view wide enough to need almost every column falls back to all of them", () => {
  const wide = desiredTileRect({ bounds: { west: -170, east: 170, south: -10, north: 10 }, globeOn: false, shifts: [0], meta: META });
  assert.equal(wide, null);
});

test("latitude clamps at the poles instead of running off the grid", () => {
  const rect = desiredTileRect({ bounds: { west: 0, east: 10, south: -89, north: 89 }, globeOn: false, shifts: [0], meta: META });
  assert.equal(rect.ty0, 0);
  assert.equal(rect.ty1, META.tiles[0]);
});

test("tilesIn covers the rectangle with no duplicate and wraps longitude across the antimeridian", () => {
  const rect = { ty0: 0, ty1: 2, tx0: -1, tx1: 1, nty: 19, ntx: 36 };   // tx wraps: -1 -> column 35
  const tiles = tilesIn(rect);
  const keys = tiles.map(([ty, tx]) => `${ty}-${tx}`);
  assert.equal(new Set(keys).size, keys.length);                        // no duplicate
  assert.ok(keys.includes("0-35"));                                     // wrapped, not dropped
  assert.equal(tiles.length, 2 /* ty */ * 2 /* tx: 35 and 0 */);
});

test("tilesIn clamps a latitude row that runs past the pole to the last row, not off the grid", () => {
  const rect = { ty0: 17, ty1: 21, tx0: 0, tx1: 1, nty: 19, ntx: 36 };
  const tiles = tilesIn(rect);
  assert.ok(tiles.every(([ty]) => ty >= 0 && ty < 19));
  assert.ok(tiles.some(([ty]) => ty === 18));                           // the pole row itself is reached
});

test("allTiles lists the whole grid, row-major, once each", () => {
  const tiles = allTiles(META);
  assert.equal(tiles.length, META.tiles[0] * META.tiles[1]);
  assert.deepEqual(tiles[0], [0, 0]);
  assert.deepEqual(tiles[tiles.length - 1], [META.tiles[0] - 1, META.tiles[1] - 1]);
});

test("fillColor is the layer's zero, not byte 0: a vector layer's range is signed about its midpoint", () => {
  assert.equal(fillColor("vector8"), "rgb(128,128,255)");     // wind: -50..50 m/s, so zero wind is the midpoint byte
  assert.equal(fillColor("scalar16"), "rgb(0,0,0)");          // windspeed: 0..70 m/s, zero is already byte 0
  assert.equal(fillColor("scalar8"), "rgb(0,0,0)");
});

test("tileUrl matches the path wind_tiles.py writes, versioned like fieldUrl()", () => {
  assert.equal(
    tileUrl("https://data.klimatikal.com/runs/2026-12-28T00Z", "wind", 6, 2, 17, 20),
    "https://data.klimatikal.com/runs/2026-12-28T00Z/tiles/wind/f006/2-17.webp?v=20",
  );
});

test("tileUrl defaults a missing revision to 0, as fieldUrl() does", () => {
  assert.ok(tileUrl("base", "windspeed", 0, 0, 0, undefined).endsWith("?v=0"));
});
