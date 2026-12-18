// Run with: node --test tests/hiking.test.js
const test = require("node:test");
const assert = require("node:assert");
const H = require("../web/hiking.js");

// Rinjani-like case: 3-hourly series from 2026-12-18 00 UTC (07:00 WIB... Makassar is UTC+8, so 08:00 WITA).
const mk = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const N = 16, T0 = Date.UTC(2026, 11, 18, 0);
const series = (over = {}) => ({
  times: mk(N, (i) => T0 + i * 3 * 3600e3),
  t: mk(N, () => 20), u: mk(N, () => 3), v: mk(N, () => 4),     // 5 m/s = 18 km/h
  p: mk(N, () => 0), c: mk(N, () => 20), uvi: mk(N, () => 0), ...over,
});
const rinjani = { elev: 3726, tz: "Asia/Makassar" };

test("lapse rate", () => {
  assert.ok(Math.abs(H.summitTemp(20, 1200, 3200) - (20 - 5.8 * 2)) < 1e-9);
  assert.ok(Math.abs(H.summitTemp(20, 1200, 1200) - 20) < 1e-9);
  assert.ok(H.summitTemp(20, 0, 9000) >= 20 - 5.8 * 3.5 - 1e-9);   // clamped
});

test("wind chill matches the published formula", () => {
  // 0 degC at 30 km/h is about -6.5 degC (Environment Canada table)
  assert.ok(Math.abs(H.windChill(0, 30) - -6.5) < 0.2);
  assert.strictEqual(H.windChill(15, 40), 15);       // above 10 degC: the index is not defined
  assert.strictEqual(H.windChill(5, 3), 5);          // calm
});

test("clear morning is low risk, cold and UV aside", () => {
  const a = H.assess(series({ uvi: mk(N, () => 6) }), 2, rinjani, 1500);   // 06 UTC = 14:00 WITA
  assert.strictEqual(a.hazards.storm.level, 0);
  assert.strictEqual(a.hazards.rain.level, 0);
  assert.strictEqual(a.hazards.fog.level, 0);
  assert.strictEqual(a.hazards.uv.level, 2);                       // 6 * 1.37 = 8.2 -> high band
  assert.ok(a.tSummit < 8 && a.tSummit > 4);                       // 20 - 5.8*2.226
});

test("afternoon rain raises storm, fog and rain; wet and cold raises cold", () => {
  const p = mk(N, () => 0); p[3] = 10; p[2] = 2; p[4] = 3;          // 09 UTC = 17:00 WITA is wet
  const c = mk(N, () => 30); c[3] = 99;
  const a = H.assess(series({ p, c }), 3, rinjani, 1500);
  assert.strictEqual(a.hazards.storm.level, 2);                    // 10 mm/3h in the storm window: [3,8,20] -> 2
  assert.strictEqual(a.hazards.fog.level, 2);
  assert.ok(a.hazards.cold.level >= 2);
  assert.ok(a.level >= 2);
  assert.match(a.headline, /overall/);
});

test("the same rain at night is held to a higher bar", () => {
  const p = mk(N, () => 0); p[6] = 6;                               // 18 UTC = 02:00 WITA
  const a = H.assess(series({ p }), 6, rinjani, 1500);
  assert.strictEqual(a.hazards.storm.level, 1);                    // [5,12,30] -> 1
});

test("24 hour rain wets the trail", () => {
  const p = mk(N, () => 7);                                         // 8 steps * 7 = 56 mm
  const a = H.assess(series({ p }), 10, rinjani, 1500);
  assert.strictEqual(a.hazards.rain.level, 2);
});

test("a run without UV or without model height degrades, it does not throw", () => {
  const s = series(); delete s.uvi;
  const a = H.assess(s, 2, rinjani, null);
  assert.strictEqual(a.hazards.uv.level, null);
  assert.strictEqual(a.hazards.cold.level, null);
  assert.ok(Number.isInteger(a.level));
});

test("day outlook finds the first wet step and names the hours in local time", () => {
  const p = mk(N, () => 0); p[3] = 4;                               // step 3 = 09 UTC = 17:00 WITA
  const o = H.dayOutlook(series({ p }), 2, rinjani, 1500);
  assert.match(o.text, /14:00 and 17:00 \(WITA\)/);
  assert.ok(o.slots.length > 5);                                   // the whole day, not only the hiking hours
  assert.ok(o.slots.some((s) => !s.hiking) && o.slots.some((s) => s.hiking));
  assert.deepStrictEqual(o.slots.map((s) => s.hour), [...o.slots.map((s) => s.hour)].sort((a, b) => a - b));   // clock order
});

test("daily overview drops partial days", () => {
  const d = H.dailyOverview(series(), rinjani, 1500);
  assert.ok(d.length >= 1 && d.every((x) => x.steps >= 6));
});

test("each day lists all its forecast times, for the time selector", () => {
  const d = H.dailyOverview(series(), rinjani, 1500);
  assert.ok(d.every((x) => x.times.length === x.steps && x.times.every((t) => t.hour >= 0 && t.hour <= 23 && Number.isFinite(t.t))));
});

test("the outlook is for the local day of the selected step, evening included", () => {
  const late = H.dayOutlook(series(), 5, rinjani, 1500);            // step 5 = 15 UTC = 23:00 WITA on the 18th
  assert.strictEqual(late.date, "2026-12-18");
  assert.match(late.label, /18 Dec/);
  assert.ok(late.slots.some((s) => s.index === 5));                 // the selected step is one of the buttons
  const next = H.dayOutlook(series(), 6, rinjani, 1500);            // 18 UTC = 02:00 WITA on the 19th
  assert.strictEqual(next.date, "2026-12-19");
  const morning = H.dayOutlook(series(), 1, rinjani, 1500);          // 03 UTC = 11:00 WITA: still the 18th
  assert.strictEqual(morning.date, "2026-12-18");
});

test("UV alone never takes the overall level above Moderate", () => {
  const a = H.assess(series({ uvi: mk(N, () => 14) }), 2, rinjani, 1500);   // a clear midday: UV 14 * 1.37 is extreme
  assert.strictEqual(a.hazards.uv.level, 3);
  const others = Math.max(...["storm", "cold", "fog", "rain"].map((k) => a.hazards[k].level ?? 0));
  assert.strictEqual(a.level, Math.max(others, 1));              // UV adds at most Moderate on its own
  assert.match(a.headline, /strong UV/);
});

test("the band table covers every hazard with four levels", () => {
  assert.deepStrictEqual(Object.keys(H.BANDS).sort(), Object.keys(H.HAZARDS).sort());
  for (const b of Object.values(H.BANDS)) { assert.strictEqual(b.levels.length, 4); assert.ok(b.note.length > 10); }
});

test("the eight cells around the summit's cell", () => {
  const pts = H.sidePoints(-7.25, 110.0);
  assert.strictEqual(pts.length, 8);
  const n = pts.find((p) => p.k === "N"), se = pts.find((p) => p.k === "SE");
  assert.ok(Math.abs(n.lat - -7.0) < 1e-9 && n.lon === 110.0);
  assert.ok(Math.abs(se.lat - -7.5) < 1e-9 && Math.abs(se.lon - 110.25) < 1e-9);
});

test("wind direction is where it comes from", () => {
  assert.ok(Math.abs(H.windFrom(5, 0) - 270) < 1e-9);   // blowing towards the east: from the west
  assert.ok(Math.abs(H.windFrom(0, -5) - 0) < 1e-9 || Math.abs(H.windFrom(0, -5) - 360) < 1e-9);   // towards the south: from the north
  assert.strictEqual(H.nearestDir(268), "W");
});

test("the windward side is the one the wind comes from, and the wettest side is named", () => {
  const mkSide = (k, bearing, rain) => ({ k, bearing, modelH: 1000, series: series({ p: mk(N, () => rain), u: mk(N, () => 6), v: mk(N, () => 0) }) });
  const ring = H.DIRS.map(([k, b]) => mkSide(k, b, k === "W" ? 8 : k === "E" ? 0 : 2));
  const s = H.sides({ series: series({ u: mk(N, () => 6), v: mk(N, () => 0) }), modelH: 1000 }, ring, 5, rinjani);   // 6 m/s towards the east
  assert.strictEqual(s.windward, "W");
  assert.strictEqual(s.leeward, "E");
  assert.strictEqual(s.wet, "W");
  assert.strictEqual(s.dry, "E");
  assert.match(s.text, /west/);
  assert.match(s.windText, /rule of thumb/);
});

test("light wind gives no windward side, equal sides say so", () => {
  const ring = H.DIRS.map(([k, b]) => ({ k, bearing: b, modelH: 1000, series: series() }));
  const s = H.sides({ series: series({ u: mk(N, () => 0.5), v: mk(N, () => 0.5) }), modelH: 1000 }, ring, 5, rinjani);
  assert.strictEqual(s.windward, null);
  assert.match(s.text, /little difference/);
});

test("volcano alert levels raise the overall level", () => {
  const base = H.assess(series(), 2, rinjani, 1500);
  const now = Date.parse("2026-12-18T00:00:00Z");
  assert.strictEqual(H.withVolcano(base, { level: 1, updated: "2026-12-17" }, "Slamet", now).level, base.level);
  assert.ok(H.withVolcano(base, { level: 2, updated: "2026-12-17" }, "Slamet", now).level >= 1);
  const siaga = H.withVolcano(base, { level: 3, updated: "2026-12-17" }, "Slamet", now);
  assert.strictEqual(siaga.level, 3);
  assert.match(siaga.headline, /Siaga/);
  assert.strictEqual(siaga.volcano.stale, false);
  assert.strictEqual(H.withVolcano(base, { level: 2, updated: "2026-11-04" }, "Slamet", now).volcano.stale, true);
  assert.strictEqual(H.withVolcano(base, undefined, "x", now), base);
});

test("the volcano status file only holds valid entries for volcanoes in the list", () => {
  const fs = require("node:fs"), path = require("node:path");
  const dir = path.join(__dirname, "..", "web", "hiking");
  const ms = JSON.parse(fs.readFileSync(path.join(dir, "mountains.json"), "utf8")).mountains;
  const st = JSON.parse(fs.readFileSync(path.join(dir, "volcano-status.json"), "utf8")).status;
  for (const [id, v] of Object.entries(st)) {
    const m = ms.find((x) => x.id === id);
    assert.ok(m && m.volcano, `${id} is not a volcano in mountains.json`);
    assert.ok([1, 2, 3, 4].includes(v.level), `${id}: level must be 1 to 4`);
    assert.match(v.updated, /^\d{4}-\d{2}-\d{2}$/, `${id}: updated must be YYYY-MM-DD`);
    assert.ok(Date.parse(v.updated) <= Date.now() + 864e5, `${id}: updated is in the future`);
  }
});

test("every level has a plain-language meaning", () => {
  assert.strictEqual(H.LEVEL_MEANING.length, H.LEVELS.length);
  assert.ok(H.LEVEL_MEANING.every((t) => t.length > 20));
  assert.match(H.LEVEL_NOTE, /not an official warning/);
});

test("fog needs thick cloud together with rain: cloud alone, which is near 100 % in the wet season, is not fog", () => {
  const dry = H.assess(series({ c: mk(N, () => 100) }), 2, rinjani, 1500);
  assert.strictEqual(dry.hazards.fog.level, 0);
  const p = mk(N, () => 0); p[2] = 2;
  assert.strictEqual(H.assess(series({ p, c: mk(N, () => 100) }), 2, rinjani, 1500).hazards.fog.level, 1);
  p[2] = 6;
  assert.strictEqual(H.assess(series({ p, c: mk(N, () => 100) }), 2, rinjani, 1500).hazards.fog.level, 2);
});

test("the header names the main concern and the lesser ones, with UV held at Moderate", () => {
  const p = mk(N, () => 0); p[3] = 10;                              // 17:00 WITA, storm at High
  const a = H.assess(series({ p, uvi: mk(N, () => 14), c: mk(N, () => 30) }), 3, rinjani, 1500);
  const c = H.concerns(a);
  assert.ok(c.main.length >= 1 && c.main.every((x) => x.level === a.level));
  assert.ok([...c.main, ...c.also].some((x) => x.k === "storm"));
  assert.ok(c.also.every((x) => x.level < a.level));
  const uv = [...c.main, ...c.also].find((x) => x.k === "uv");
  assert.ok(uv && uv.level <= 1);
});
