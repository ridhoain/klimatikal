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

test("strong UV alone keeps the overall level Low; with another concern it can add up to Moderate", () => {
  const warm = { elev: 1200, tz: "Asia/Jakarta" };
  const calm = (over = {}) => ({ times: mk(N, (i) => T0 + i * 3 * 3600e3), t: mk(N, () => 28), u: mk(N, () => 2), v: mk(N, () => 2),
    p: mk(N, () => 0), c: mk(N, () => 20), uvi: mk(N, () => 0), ...over });
  const alone = H.assess(calm({ uvi: mk(N, () => 14) }), 2, warm, 1200);   // a clear midday: UV 14 * 1.37 is extreme; nothing else wrong
  assert.strictEqual(alone.hazards.uv.level, 3);                 // the tile itself still says Extreme
  assert.strictEqual(alone.level, 0);                            // but UV by itself never raises the overall level
  assert.match(alone.headline, /Worth noting: strong UV/);       // still named, just not as a driver of the overall level
  assert.deepStrictEqual(H.concerns(alone).main, []);
  assert.strictEqual(H.concerns(alone).note[0].k, "uv");
  const withStorm = H.assess(calm({ uvi: mk(N, () => 14), p: mk(N, (i) => (i === 2 ? 10 : 0)) }), 2, warm, 1200);
  assert.ok(withStorm.hazards.storm.level >= 1);                 // a real concern alongside UV
  assert.strictEqual(withStorm.level, withStorm.hazards.storm.level);   // UV adds up to Moderate once something else is wrong
  assert.match(withStorm.headline, /strong UV/);
});

test("strong UV stacked with wet ground alone still keeps the overall level Low (Bukit Tangkiling report, 30 December 2026)", () => {
  // Reported by the user: a real panel showed "Moderate overall, main concern: Strong UV" with only UV and wet
  // ground elevated, nothing else. Ground's own raw level had been counted as "another real concern" for UV even
  // though ground itself never raises the overall level alone; two baseline hazards should not unlock each other.
  const m = { elev: 200, tz: "Asia/Jakarta" };
  const a = H.assess(series({ uvi: mk(N, () => 12), sm: mk(N, () => 0.3) }), 2, m, 200);
  assert.strictEqual(a.hazards.uv.level, 3);
  assert.strictEqual(a.hazards.ground.level, 1);
  assert.strictEqual(a.level, 0);
  assert.match(a.headline, /Worth noting: strong UV, wet, slippery ground/);   // named, but not raising the overall level
  assert.deepStrictEqual(H.concerns(a).main, []);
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

test("ground: soil water sets wet, damp or soaked; rain alone still works without soil data", () => {
  const base = mk(24, () => 0);
  const ser = (sm, p = base) => ({ times: mk(24, (i) => Date.UTC(2026, 11, 1, i * 3)), t: mk(24, () => 24), u: base, v: base, p, c: mk(24, () => 50), uvi: base, rh: mk(24, () => 80), sm });
  const m = { elev: 1500, tz: "Asia/Jakarta" };
  const lv = (s) => H.assess(s, 10, m, 1000).hazards.ground;
  assert.strictEqual(lv(ser(mk(24, () => 0.1))).level, 0);
  assert.match(lv(ser(mk(24, () => 0.1))).value, /^Dry/);
  assert.strictEqual(lv(ser(mk(24, () => 0.3))).level, 1);          // wet
  assert.strictEqual(lv(ser(mk(24, () => 0.4))).level, 2);          // soaked
  assert.strictEqual(lv(ser(null)).level, null);                    // no soil data and no rain: nothing to judge from
  assert.strictEqual(lv(ser(null, mk(24, () => 0.2))).level, 0);    // light rain, no soil data: not waterlogged, no claim about dryness
  const wet = mk(24, (k) => (k > 2 && k <= 10 ? 8 : 0));            // 80 mm over the last 24 h
  assert.strictEqual(lv(ser(null, wet)).level, 1);                  // rain alone: wet
  assert.strictEqual(lv(ser(mk(24, () => NaN))).level, null);       // a missing value is not zero
});

test("wet, slippery ground alone never raises the overall level; with another concern it counts in full", () => {
  const base = mk(24, () => 0);
  const ser = (sm, p = base) => ({ times: mk(24, (i) => Date.UTC(2026, 11, 1, i * 3)), t: mk(24, () => 24), u: base, v: base, p, c: mk(24, () => 50), uvi: base, rh: mk(24, () => 80), sm });
  const m = { elev: 1500, tz: "Asia/Jakarta" };
  const alone = H.assess(ser(mk(24, () => 0.4)), 10, m, 1000);       // soaked soil, nothing else wrong
  assert.strictEqual(alone.hazards.ground.level, 2);                 // the tile itself still says High
  assert.strictEqual(alone.level, 0);                                // but footing alone never raises the overall level
  assert.match(alone.headline, /Worth noting: wet, slippery ground/);
  const rain = mk(24, (k) => (k > 2 && k <= 10 ? 8 : 0));            // 80 mm over the last 24 h: also raises the rain hazard
  const added = H.assess(ser(mk(24, () => 0.4), rain), 10, m, 1000);
  assert.ok(added.hazards.rain.level >= 1);
  assert.strictEqual(added.level, 2);                                // ground and rain together reach High
});

test("wind gusts: the forecast's own gust field sets the level; a run without it is not a concern; alone it never raises the overall level", () => {
  const m = { elev: 2500, tz: "Asia/Jakarta" };
  const ser = (g, over = {}) => series({ g, ...over });
  assert.strictEqual(H.assess(series(), 2, m, 1500).hazards.wind.level, null);      // no series.g at all
  assert.strictEqual(H.assess(ser(null), 2, m, 1500).hazards.wind.level, null);
  const calm = H.assess(ser(mk(N, () => 5)), 2, m, 1500);            // 5 m/s = 18 km/h
  assert.strictEqual(calm.hazards.wind.level, 0);
  const strong = H.assess(ser(mk(N, () => 20)), 2, m, 1500);         // 20 m/s = 72 km/h
  assert.strictEqual(strong.hazards.wind.level, 2);                  // the tile itself still says High
  assert.strictEqual(strong.level, 0);                               // but gusts alone never raise the overall level
  assert.match(strong.hazards.wind.value, /km\/h gusts/);
  const withRain = H.assess(ser(mk(N, () => 20), { p: mk(N, (i) => (i === 2 ? 10 : 0)) }), 2, m, 1500);
  assert.ok(withRain.hazards.storm.level >= 1);                      // a real concern alongside the gusts
  assert.strictEqual(withRain.level, Math.max(withRain.hazards.storm.level, withRain.hazards.wind.level));
});

test("a chilly summit alone never raises the overall level, not even stacked with another baseline hazard; only a storm or rain unlocks it", () => {
  const cool = { elev: 3400, tz: "Asia/Jakarta" };
  const alone = H.assess(series(), 2, cool, 1500);
  assert.strictEqual(alone.hazards.cold.level, 1);                   // the tile itself still says Moderate
  assert.strictEqual(alone.level, 0);
  assert.match(alone.headline, /Worth noting: cold and wind/);
  const withGust = H.assess(series({ g: mk(N, () => 20) }), 2, cool, 1500);   // 20 m/s gusts: still just another baseline hazard
  assert.ok(withGust.hazards.wind.level >= 1);
  assert.strictEqual(withGust.level, 0);                             // two ordinary conditions at once is still an ordinary day
  assert.match(withGust.headline, /Worth noting:.*strong gusts.*cold and wind/);   // both named (worse first), neither raises the overall level
  const withStorm = H.assess(series({ p: mk(N, (i) => (i === 1 ? 8 : 0)) }), 2, cool, 1500);   // rain the step before: a real concern
  assert.strictEqual(withStorm.hazards.cold.level, 1);               // the chill itself is unchanged
  assert.ok(withStorm.hazards.storm.level >= 1);
  assert.strictEqual(withStorm.level, Math.max(withStorm.hazards.cold.level, withStorm.hazards.storm.level));
});

test("thick cloud alone never raises the overall level, not even stacked with another baseline hazard; only a storm or rain unlocks it", () => {
  const m = { elev: 1500, tz: "Asia/Jakarta" };
  const alone = H.assess(series({ c: mk(N, () => 99), p: mk(N, (i) => (i === 2 ? 1 : 0)) }), 2, m, 1500);
  assert.strictEqual(alone.hazards.fog.level, 1);                    // the tile itself still says Moderate
  assert.strictEqual(alone.level, 0);
  const withGust = H.assess(series({ c: mk(N, () => 99), p: mk(N, (i) => (i === 2 ? 1 : 0)), g: mk(N, () => 20) }), 2, m, 1500);
  assert.ok(withGust.hazards.wind.level >= 1);                       // still just another baseline hazard
  assert.strictEqual(withGust.level, 0);                             // two ordinary conditions at once is still an ordinary day
  const withStorm = H.assess(series({ c: mk(N, () => 99), p: mk(N, (i) => (i === 1 ? 8 : (i === 2 ? 1 : 0))) }), 2, m, 1500);
  assert.strictEqual(withStorm.hazards.fog.level, 1);                // the cloud itself is unchanged
  assert.ok(withStorm.hazards.storm.level >= 1);                     // a real concern alongside the cloud
  assert.strictEqual(withStorm.level, Math.max(withStorm.hazards.fog.level, withStorm.hazards.storm.level));
});

test("wind gusts: a missing step decodes to the point-tile sentinel (32767 raw -> 327.67 m/s), not a reading", () => {
  // pointseries.py stores NaN as RAW_MAX (32767); offset 0, scale 100 for "g" decodes that to 327.67 m/s,
  // which map.js's loadMeteoSeries returns as-is (it undoes the delta coding but never re-checks for RAW_MAX).
  // Real reports: the Mountain hiking panel showing 1180 km/h gusts (327.67 * 3.6 = 1179.6 -> rounds to 1180).
  const m = { elev: 2500, tz: "Asia/Jakarta" };
  const missing = H.assess(series({ g: mk(N, () => 327.67) }), 2, m, 1500);
  assert.strictEqual(missing.hazards.wind.level, null);
  assert.strictEqual(missing.hazards.wind.value, "n/a");
});

test("fire risk: dry, warm, windy and dry soil add up; rain puts it out; no humidity gives no reading", () => {
  const z = mk(24, () => 0);
  const ser = (rh, t, wind, sm, p = z) => ({ times: mk(24, (i) => Date.UTC(2026, 7, 1, i * 3)), t: mk(24, () => t), u: mk(24, () => wind / 3.6), v: z, p, c: z, uvi: z, rh: rh === null ? null : mk(24, () => rh), sm: mk(24, () => sm) });
  const m = { elev: 1200, tz: "Asia/Jakarta" };
  const f = (s) => H.assess(s, 10, m, 1200).hazards.fire;
  assert.strictEqual(f(ser(90, 22, 5, 0.35)).level, 0);            // humid, still, wet soil
  assert.ok(f(ser(35, 30, 20, 0.12)).level >= 2);                  // dry air, warm, windy, dry soil
  assert.strictEqual(f(ser(35, 30, 20, 0.12, mk(24, () => 3))).level, 0);   // rain cancels it
  assert.strictEqual(f(ser(null, 30, 20, 0.12)).level, null);
  // fire alone never raises the overall level; with another real concern it counts up to High, never Extreme
  const alone = H.assess(ser(20, 34, 40, 0.05), 10, m, 1200);
  assert.strictEqual(alone.hazards.fire.level, 3);                 // the tile itself still says Extreme
  assert.strictEqual(alone.level, 0);
  const rainNearby = mk(24, (i) => (i === 9 ? 8 : 0));              // rain the step before: a real concern, but not this step's own rain3
  const withStorm = H.assess(ser(20, 34, 40, 0.05, rainNearby), 10, m, 1200);
  assert.strictEqual(withStorm.hazards.fire.level, 3);
  assert.ok(withStorm.hazards.storm.level >= 1);
  assert.strictEqual(withStorm.level, 2);
});

test("an Atlas Cuaca link points at a page that exists, and its mountain is near the place the entry describes", () => {
  const fs = require("node:fs"), path = require("node:path");
  const dir = path.join(__dirname, "..", "web");
  const list = JSON.parse(fs.readFileSync(path.join(dir, "hiking", "mountains.json"), "utf8")).mountains.filter((m) => m.atlas);
  assert.ok(list.length >= 1);
  for (const m of list) {
    assert.ok(m.atlas.title && m.atlas.blurb, `${m.id}: the link needs a title and a line of text`);
    assert.ok(fs.existsSync(path.join(dir, "en", "atlas-cuaca", m.atlas.id, "index.html")), `${m.id}: no Atlas Cuaca page ${m.atlas.id}`);
    const entry = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "atlas", "phenomena", `${m.atlas.id}.json`), "utf8"));
    const km = Math.hypot((entry.lat - m.lat) * 111, (entry.lon - m.lon) * 111 * Math.cos(m.lat * Math.PI / 180));
    assert.ok(km < 15, `${m.id} is ${Math.round(km)} km from the ${m.atlas.id} entry`);
  }
});

test("language: English by default, every table and hazard note switches to Indonesian and back", () => {
  assert.strictEqual(H.lang, "en");
  const z = mk(24, () => 0);
  const ser = { times: mk(24, (i) => Date.UTC(2026, 11, 1, i * 3)), t: mk(24, () => 24), u: z, v: z, p: z, c: z, uvi: z, rh: mk(24, () => 80), sm: mk(24, () => 0.2) };
  const m = { elev: 1500, tz: "Asia/Jakarta" };
  const en = H.assess(ser, 10, m, 1000);
  H.setLang("id");
  try {
    const id = H.assess(ser, 10, m, 1000);
    assert.strictEqual(id.level, en.level, "the language never changes the level");
    assert.strictEqual(H.LEVELS[2].name, "Tinggi");
    assert.strictEqual(H.LEVELS.length, 4);
    for (const k of Object.keys(H.HAZARDS)) {
      assert.notStrictEqual(id.hazards[k].note, en.hazards[k].note, `${k} note is translated`);
      assert.strictEqual(H.BANDS[k].levels.length, 4);
    }
    assert.match(H.VOLCANO_LEVELS[1].obs, /^Hasil pengamatan/);
    assert.strictEqual(H.VOLCANO_LEVELS[1].name, "Waspada");
  } finally { H.setLang("en"); }
  assert.match(H.VOLCANO_LEVELS[1].obs, /^Visual and instrument/);
  assert.strictEqual(H.VOLCANO_LEVELS[1].name, "Waspada", "the official level names stay as published");
  assert.strictEqual(H.LEVELS[2].name, "High");
});

test("fire: the official Fire Weather Index class wins when the series has it, the guide is the fallback and says so", () => {
  const z = mk(24, () => 0);
  const base = { times: mk(24, (i) => Date.UTC(2026, 11, 1, i * 3)), t: mk(24, () => 24), u: z, v: z, p: z, c: z, uvi: z, rh: mk(24, () => 80), sm: mk(24, () => 0.2) };
  const m = { elev: 1500, tz: "Asia/Jakarta" };
  const f = (fwi) => H.assess({ ...base, fwi }, 10, m, 1000).hazards.fire;
  const low = f(mk(24, () => 0)), mod = f(mk(24, () => 1)), vh = f(mk(24, () => 3)), vx = f(mk(24, () => 5));
  assert.strictEqual(low.level, 0); assert.strictEqual(low.value, "Low"); assert.ok(low.official);
  assert.strictEqual(mod.level, 1);
  assert.strictEqual(vh.level, 3); assert.strictEqual(vh.value, "Very high");
  assert.strictEqual(vx.level, 3); assert.strictEqual(vx.value, "Very extreme");
  // the official note is one sentence of risk and action; sourcing is in BANDS.fire.note and the panel's attribution line, not repeated here
  assert.doesNotMatch(vx.note, /^Our guide/);
  // no class for this step: the guide, labelled as ours
  const g = f(mk(24, () => NaN));
  assert.ok(g.guide && !g.official); assert.match(g.note, /^Our guide, not an official rating/);
  assert.strictEqual(f(undefined).guide, true);
  // the official class alone never raises the overall level (fire is capped the same as UV, up to High combined)
  const a = H.assess({ ...base, fwi: mk(24, () => 5) }, 10, m, 1000);
  assert.strictEqual(a.hazards.fire.level, 3);
  assert.strictEqual(a.level, 0);
  // and reads in Indonesian
  H.setLang("id");
  try { assert.strictEqual(f(mk(24, () => 3)).value, "Sangat tinggi"); } finally { H.setLang("en"); }
});

test("header scene: picks the main concerns (at most two), calm when none, and draws a svg for each", () => {
  const calm = H.assess(series({ t: mk(N, () => 26) }), 4, { elev: 900, tz: "Asia/Jakarta" }, 900);
  assert.deepStrictEqual(H.sceneKeys(calm), ["calm"]);
  const wet = H.assess(series({ p: mk(N, () => 12) }), 4, rinjani, 1000);
  const ks = H.sceneKeys(wet);
  assert.ok(ks.length >= 1 && ks.length <= 2 && !ks.includes("calm"));
  // a storm already rains: no separate rain layer
  assert.ok(!(H.sceneKeys({ ...wet, hazards: { storm: { level: 3 }, rain: { level: 3 } }, level: 3 }).includes("rain")));
  for (const k of ["calm", "storm", "rain", "cold", "fog", "ground", "fire", "uv", "volcano"]) {
    const s = H.sceneSvg([k], { elev: 3000, volcano: k === "volcano" });
    assert.ok(s.startsWith("<svg") && s.endsWith("</svg>") && s.includes('aria-hidden="true"'), k);
    assert.ok(!/NaN|undefined/.test(s), k);
  }
  assert.ok(H.sceneSvg(["rain"]).includes("hk-fall") && !H.sceneSvg([]).includes("hk-fall"));
  assert.ok(!H.sceneSvg(["cold"], { elev: 3700 }).includes("hk-cap") && !H.sceneSvg(["cold"], { elev: 3700 }).includes("hk-snow"));      // no snow in the tropics...
  assert.ok(H.sceneSvg([], { elev: 4884 }).includes("hk-cap"));                                                                     // ...except Puncak Carstensz
  assert.strictEqual(H.sceneSvg(["fog"]), H.sceneSvg(["fog"]));      // deterministic: a re-render does not reshuffle the picture
  // nothing unlocks the overall level, but strong UV is still worth noting, and the scene draws it rather than "calm"
  const uvOnly = H.assess(series({ uvi: mk(N, () => 14), t: mk(N, () => 28) }), 4, { elev: 1200, tz: "Asia/Jakarta" }, 1200);
  assert.strictEqual(uvOnly.level, 0);
  assert.deepStrictEqual(H.sceneKeys(uvOnly), ["uv"]);
});

test("header scene: a hill (Bukit Tangkiling) gets a lower, rounded silhouette, not the mountain cone", () => {
  for (const k of ["calm", "storm", "rain", "cold", "fog", "ground", "fire", "uv"]) {
    const s = H.sceneSvg([k], { elev: 197, hill: true });
    assert.ok(s.startsWith("<svg") && s.endsWith("</svg>") && s.includes('aria-hidden="true"'), k);
    assert.ok(!/NaN|undefined/.test(s), k);
  }
  const hillSvg = H.sceneSvg(["calm"], { elev: 197, hill: true }), mtSvg = H.sceneSvg(["calm"], { elev: 197 });
  assert.notStrictEqual(hillSvg, mtSvg);
  assert.ok(hillSvg.includes("M296 209") && !mtSvg.includes("M296 209"));      // the hill's own low, rounded apex, not the mountain's
  assert.ok(mtSvg.includes("Q290 152 294 154") && !hillSvg.includes("Q290 152 294 154"));      // and no trace of the mountain's sharp peak
  // a real volcano is never a low hill, so the volcano shape wins if both flags were somehow passed together
  assert.ok(!H.sceneSvg(["calm"], { hill: true, volcano: true }).includes("M296 209"));
  assert.strictEqual(H.sceneSvg(["calm"], { hill: true }), H.sceneSvg(["calm"], { hill: true }));      // deterministic, like the mountain
});

test("sun height and the look of the sky: day, dawn, dusk, night; stars and a moon only at night", () => {
  const m = { lat: -7.94, lon: 112.95 };                           // Bromo, local noon is about 05:00 UTC
  const at = (h) => Date.UTC(2026, 11, 19, h);
  assert.ok(H.sunElevation(at(5), m.lat, m.lon) > 70);              // near the zenith in the December wet season at 8 S
  assert.ok(H.sunElevation(at(17), m.lat, m.lon) < -30);
  assert.strictEqual(H.sceneTod(at(5), m), "day");
  assert.strictEqual(H.sceneTod(at(17), m), "night");
  assert.strictEqual(H.sceneTod(at(22.4), m), "dawn");              // about 05:55 local solar time, just before sunrise
  assert.strictEqual(H.sceneTod(at(10.5), m), "dusk");              // about 18:00, at sunset
  const night = H.sceneSvg(["calm"], { tod: "night" }), day = H.sceneSvg(["calm"], { tod: "day" });
  assert.ok(night.includes("hk-star") && !day.includes("hk-star"));
  assert.ok(!H.sceneSvg(["rain"], { tod: "night" }).includes("hk-star"));       // a rain deck hides the stars
  for (const t of ["day", "dawn", "dusk", "night"]) for (const k of ["calm", "uv", "storm", "fire", "volcano"]) assert.ok(!/NaN|undefined/.test(H.sceneSvg([k], { tod: t })), `${t} ${k}`);
});

test("moon phase: new, full, and the crescent mirrors in the southern hemisphere", () => {
  const near = (a, b) => Math.min(Math.abs(a - b), 1 - Math.abs(a - b));
  assert.ok(near(H.moonPhase(Date.UTC(2000, 0, 6, 18, 14)), 0) < 0.001);
  assert.ok(near(H.moonPhase(Date.UTC(2026, 11, 24, 1, 28)), 0.5) < 0.04);      // full moon on 24 December 2026
  assert.ok(near(H.moonPhase(Date.UTC(2026, 11, 9, 23, 52)), 0) < 0.04);        // new moon on 9 December 2026
  const waxing = Date.UTC(2026, 11, 13), moon = (o) => H.sceneSvg([], { tod: "night", ...o });
  assert.ok(!moon({ time: waxing, lat: 5 }).includes("scale(-1 1)") && moon({ time: waxing, lat: -7 }).includes("scale(-1 1)"));
  assert.ok(!moon({ time: Date.UTC(2026, 11, 9, 23, 52), lat: -7 }).includes("#f3efd9"));      // new moon: no lit part
  assert.ok(!/NaN/.test(moon({ time: Date.UTC(2026, 11, 17), lat: -7 })));
});
