// Run by test_build.py (or by hand: node test_core.mjs <build-dir-with-expected.json>).
// Checks that risk/web/risk-core.js reads the fields build_site_data.py wrote and applies
// the same change rule, and sanity-checks the pure helpers. Needs Node 22.7+ (ES module detection).
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  RAMPS, buildLut, lutHex, decodeField, dequantize, medianFinite, changeArray, pixelMaps,
  cellAt, cellCentre, mercY, invMercY, niceTicks, divergingStops, sequentialStops, fmt, paint,
} from "../web/risk-core.js";

const dir = process.argv[2];
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.error("FAIL:", msg); } };
const near = (a, b, tol) => (a === null || b === null || Number.isNaN(a) || Number.isNaN(b) ? (a === null || Number.isNaN(a)) === (b === null || Number.isNaN(b)) : Math.abs(a - b) <= tol);

// ---- decoding and change, against Python ----
const exp = JSON.parse(readFileSync(`${dir}/expected.json`, "utf8"));
const { nx, ny } = exp.grid;
for (const [id, e] of Object.entries(exp.indices)) {
  const { vmin, step, change } = e.meta;
  let base = null;
  for (const [key, want] of Object.entries(e.values)) {
    const raw = new Uint8Array(gunzipSync(readFileSync(`${dir}/fields/${id}/${key}.bin.gz`)));
    const v = dequantize(decodeField(raw, ny, nx), vmin, step);
    if (key === "baseline") base = v;
    let bad = 0;
    for (let i = 0; i < v.length; i++) if (!near(v[i], want[i], 1e-4 * Math.max(1, Math.abs(want[i] ?? 0)))) bad++;
    check(bad === 0, `${id}/${key}: ${bad} of ${v.length} cells differ from Python`);
  }
  const med = medianFinite(base);
  for (const [key, want] of Object.entries(e.change)) {
    const raw = new Uint8Array(gunzipSync(readFileSync(`${dir}/fields/${id}/${key}.bin.gz`)));
    const c = changeArray(dequantize(decodeField(raw, ny, nx), vmin, step), base, change, med);
    let bad = 0;
    for (let i = 0; i < c.length; i++) if (!near(c[i], want[i], 2e-3 * Math.max(1, Math.abs(want[i] ?? 0)))) bad++;
    check(bad === 0, `${id}/${key} change (${change}): ${bad} of ${c.length} cells differ from Python`);
  }
}

// ---- helpers ----
for (const [name, stops] of Object.entries(RAMPS)) {
  const lut = buildLut(stops);
  check(lutHex(lut, 0) === stops[0] && lutHex(lut, 255) === stops[stops.length - 1], `LUT ends of ${name} are not its first and last stop`);
  let prev = 1e9, mono = true;                       // lightness (sum of channels is enough for monotone ramps) should fall
  for (let i = 0; i < 256; i += 8) { const v = lut[i]; const s = (v & 255) + ((v >> 8) & 255) + ((v >> 16) & 255); if (s > prev + 6) mono = false; prev = s; }
  check(mono, `LUT of ${name} is not light to dark`);
}
const warm = { warm: 1 }, cool = { warm: -1 };
check(divergingStops(warm, "light").length === 9 && divergingStops(cool, "dark").length === 9, "diverging ramp should have 4 + 1 + 4 stops");
check(divergingStops(warm, "light")[8] === "#bf3637" && divergingStops(cool, "light")[8] === "#2c6ec0", "increase must be red when warm>0 and blue when warm<0");
check(divergingStops(warm, "light")[4] === "#f0efec" && divergingStops(warm, "dark")[4] === "#383835", "neutral midpoint");
check(sequentialStops({ ramp: "blue" }, "dark")[0] === "#0d366b", "dark mode flips the sequential anchor");

check(Math.abs(invMercY(mercY(-12.34)) + 12.34) < 1e-9, "mercator round trip");
const g = { nx: 100, ny: 80, dx: 0.5, dy: 0.5, west: 90, east: 140, north: 25, south: -15 };
const c = cellAt(g, 90.2, 24.9);
check(c && c.col === 0 && c.row === 0, "cellAt top-left");
check(cellAt(g, 89.9, 0) === null && cellAt(g, 100, 25.1) === null && cellAt(g, 139.99, -14.99) !== null, "cellAt bounds");
const cc = cellCentre(g, 3, 7);
const back = cellAt(g, cc.lng, cc.lat);
check(back.col === 3 && back.row === 7, "cellCentre round trip");
const maps = pixelMaps(g, 400);
check(maps.cols[0] === 0 && maps.cols[399] === 99 && maps.rows[0] === 0 && maps.rows[maps.H - 1] === 79, "pixelMaps corners");
let mono = true;
for (let y = 1; y < maps.H; y++) if (maps.rows[y] < maps.rows[y - 1]) mono = false;
check(mono, "pixelMaps rows must run north to south");
const rowsUsed = new Set(maps.rows).size;
check(rowsUsed === 80, `every grid row should be drawn at W=400 (drew ${rowsUsed})`);

const vals = new Float32Array(g.nx * g.ny).fill(NaN); vals[0] = 5;
const out = new Uint32Array(maps.W * maps.H);
paint(vals, g.nx, maps, buildLut(RAMPS.blue), 0, 10, out);
check(out[0] !== 0 && out[maps.W * maps.H - 1] === 0, "paint: data drawn, NaN transparent");

const t = niceTicks(28.42, 39.51);
check(t[0] >= 28.42 && t[t.length - 1] <= 39.51 && t.length >= 3, `niceTicks ${t}`);
check(fmt(1234.5, 1, "en") === "1,234.5" && fmt(1234.5, 1, "id") === "1.234,5" && fmt(2, 1, "en", true) === "+2.0" && fmt(NaN, 1, "en") === "–", "number formatting");

if (failures) { console.error(`${failures} check(s) failed`); process.exit(1); }
console.log("risk-core ok");
