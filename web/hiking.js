// Mountain hiking preset: the hazard rules, as plain functions (no page, no map) so Node can test them.
// map.js draws the markers and the panel; every number in the panel comes from here.
//
// What goes in: one grid cell's forecast series (the same point tiles the meteogram reads: 2 m temperature,
// 10 m wind, 3-hour rain, total cloud, UV index) for the cell the summit falls in, the model's own height
// for that cell, and the summit's elevation. What comes out: five hazards, each Low / Moderate / High /
// Extreme, with the value behind it and a sentence.
//
// What this is not: a go / no-go. The model grid is 0.25 degree (about 28 km), so it cannot see a single
// storm cell, a valley fog or the wind on one ridge, and it has no lightning, fog or cloud-base field. Rain
// and cloud stand in for storms and fog, and the thresholds are ours (docs/presets.md lists them).
// Calculations stay in this file: nothing here is free-form arithmetic by a language model.
(function (root) {
  "use strict";

  const LAPSE_K_PER_KM = 5.8;   // same as LAPSE_T in pipeline/terrain_adjust.py (CHELSA over Java, Sumatra, Sulawesi: 5.1 to 6.3)
  const UV_PER_KM = 0.10;       // UV rises roughly 10 % per 1000 m of height
  const MAX_DZ_M = 3500;        // never adjust further than this from the model's height
  const STORM_FROM = 11, STORM_TO = 21;   // local hours of the usual afternoon and evening storm window
  const DAY_FROM = 5, DAY_TO = 20;        // local hours listed in the day outlook

  const LEVELS = [
    { name: "Low", colour: "#3fb37f" },
    { name: "Moderate", colour: "#f2c14e" },
    { name: "High", colour: "#f08a3c" },
    { name: "Extreme", colour: "#c2255c" },
  ];
  // What the bold level word means for someone on the mountain. It is a hazard level (how severe the forecast conditions are),
  // not a probability and not an official warning.
  const LEVEL_MEANING = [
    "Conditions look fine for a normal hike. Normal kit and care.",
    "Conditions can be uncomfortable or tiring. Plan your kit and timing, and keep an eye on the weather.",
    "Conditions are hard or risky. Only for experienced, well-equipped hikers; consider changing the plan or the time.",
    "Conditions are dangerous, with a serious risk of harm. Avoid exposed ground and think hard before going.",
  ];
  const LEVEL_NOTE = "The level rates how severe the forecast conditions are for a hiker at this time: the worst of the five hazards below. It is a hazard level, not the chance that something will happen and not an official warning. Use it as one more input to your decision on whether to go, not as the decision.";
  const HAZARDS = {
    storm: "Storms and lightning",
    cold: "Cold and wind chill",
    fog: "Fog and visibility",
    rain: "Heavy rain and trails",
    uv: "UV radiation",
  };

  // What each level means, hazard by hazard, for the panel's "How the levels are set". The same edges as assess() below:
  // change one and change the other (tests/hiking.test.js checks the table's shape, the rules' own tests check the edges).
  const BANDS = {
    storm: { levels: ["under 3 mm in 3 h", "3 to 8 mm", "8 to 20 mm", "20 mm or more"],
      note: "Rain in the 3 hours either side, from 11:00 to 21:00 local. Outside those hours the bars are higher: 5, 12 and 30 mm." },
    cold: { levels: ["feels above 10 °C", "feels 4 to 10 °C", "feels -2 to 4 °C", "feels below -2 °C"],
      note: "Feels-like at the summit: air temperature moved up the mountain, then wind chill. One level higher when it is raining and feels below 15 °C." },
    fog: { levels: ["not thick cloud with rain", "cloud 98 % or more with 1 to 5 mm of rain in 3 h", "cloud 98 % or more with 5 mm or more of rain in 3 h", "not used"],
      note: "Total cloud cover stands in for fog. In the wet season the model's cloud cover is 100 % most of the time, so only thick cloud together with rain is read as poor visibility. This hazard stops at High." },
    rain: { levels: ["under 5 mm in 3 h and under 30 mm in 24 h", "5 to 15 mm in 3 h, or 30 to 50 mm in 24 h", "15 to 30 mm in 3 h, or 50 to 100 mm in 24 h", "30 mm or more in 3 h, or 100 mm or more in 24 h"],
      note: "The worse of the two. 50 and 100 mm a day are where BMKG's heavy and very heavy classes begin." },
    uv: { levels: ["UV index under 3", "3 to 6", "6 to 11", "11 or more"],
      note: "UV index at the summit (about 10 % more per 1000 m of height). WHO's classes: moderate from 3, high from 6, extreme from 11." },
  };
  const OVERALL_NOTE = "The overall level is the worst of the five, except that UV counts at most as Moderate: at height in the tropics UV is 6 or more on almost every sunny midday, which would colour most days High, and it is the one hazard you can fully prepare for (sunscreen, cover). Its own row still shows its true level.";

  // how many of the edges the value has reached: 0 below the first edge
  const band = (v, edges) => edges.reduce((n, e) => n + (v >= e ? 1 : 0), 0);
  const r0 = (v) => Math.round(v);
  const r1 = (v) => Math.round(v * 10) / 10;

  // Temperature at the summit from the model's 2 m air temperature at its own cell height, along a fixed lapse rate.
  function summitTemp(t2m, modelH, summitH) {
    const dz = Math.max(-MAX_DZ_M, Math.min(MAX_DZ_M, summitH - modelH));
    return t2m - LAPSE_K_PER_KM * dz / 1000;
  }

  // North American / UK wind chill index (Environment Canada, NWS): valid at 10 degC or below and wind over 4.8 km/h.
  function windChill(tC, kmh) {
    if (tC > 10 || kmh <= 4.8) return tC;
    const v = Math.pow(kmh, 0.16);
    return 13.12 + 0.6215 * tC - 11.37 * v + 0.3965 * tC * v;
  }

  function uvClass(uv) {
    return uv >= 11 ? "extreme" : uv >= 8 ? "very high" : uv >= 6 ? "high" : uv >= 3 ? "moderate" : "low";
  }

  const formatters = {};      // one per zone: building an Intl formatter is the slow part
  const parts = (ms, tz) => {
    const f = formatters[tz] || (formatters[tz] = new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit",
      day: "2-digit", hour: "2-digit", hourCycle: "h23", weekday: "short" }));
    const o = {};
    for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
    return { hour: +o.hour, date: `${o.year}-${o.month}-${o.day}`, weekday: o.weekday };
  };
  const zoneLabel = (tz) => (tz === "Asia/Jakarta" ? "WIB" : tz === "Asia/Makassar" ? "WITA" : tz === "Asia/Jayapura" ? "WIT" : tz);
  const hh = (h) => `${String(((h % 24) + 24) % 24).padStart(2, "0")}:00`;

  // series: { times: [ms], t, u, v, p, c, uvi? } as the meteogram reads them (p is mm in the 3 h ending at that time).
  // m: { elev, tz }. modelH: the model's height for the cell, in metres, or null when its orography is not available.
  function assess(series, i, m, modelH) {
    const n = series.times.length;
    i = Math.max(0, Math.min(n - 1, i));
    const time = series.times[i], lt = parts(time, m.tz);
    const at = (a, k) => a[Math.max(0, Math.min(n - 1, k))];
    const rain3 = series.p[i];
    const rainNear = Math.max(at(series.p, i - 1), rain3, at(series.p, i + 1));    // the 3 h either side: storms move
    let rain24 = 0;
    for (let k = Math.max(0, i - 7); k <= i; k++) rain24 += series.p[k];           // 8 steps of 3 h
    const cloud = series.c[i];
    const kmh = Math.hypot(series.u[i], series.v[i]) * 3.6;
    const elevKm = m.elev / 1000;
    const haveH = Number.isFinite(modelH);
    const exposed = m.elev >= 2000;
    const out = { time, hour: lt.hour, date: lt.date, rain3, rain24, cloud, kmh, modelH: haveH ? modelH : null, hazards: {} };

    // Storms: rain at the cell is the only signal the model gives. In the usual afternoon window it counts at a lower bar.
    const inWindow = lt.hour >= STORM_FROM && lt.hour < STORM_TO;
    const storm = band(rainNear, inWindow ? [3, 8, 20] : [5, 12, 30]);
    out.hazards.storm = {
      level: storm, value: `${r1(rainNear)} mm / 3 h`,
      note: storm === 0
        ? "No significant rain in the forecast within 3 hours of this time. Afternoon storms are still the main risk on tropical mountains: look at the day outlook below."
        : `Rain of about ${r1(rainNear)} mm in 3 hours is forecast around this time${inWindow ? ", in the usual afternoon storm hours" : ""}. If thunderclouds build, ${exposed ? "exposed ridges and the summit are the most dangerous place: be below the treeline." : "keep away from open ground and tall isolated trees."}`,
    };

    // Cold: the summit's air temperature along the lapse rate, then the wind chill; rain makes it worse.
    if (haveH) {
      const ts = summitTemp(series.t[i], modelH, m.elev);
      const feels = windChill(ts, kmh);
      const wet = rain3 >= 1 && feels < 15;
      const cold = Math.min(3, band(-feels, [-10, -4, 2]) + (wet ? 1 : 0));   // feels-like at or below 10, 4, -2 degC
      out.tSummit = ts; out.feels = feels;
      out.hazards.cold = {
        level: cold, value: `feels ${r0(feels)} °C`,
        note: `About ${r0(ts)} °C on the summit (the model has ${r0(series.t[i])} °C at ${r0(modelH)} m), ${r0(kmh)} km/h wind, so it feels like ${r0(feels)} °C.`
          + (wet ? " Rain on top of that is how hypothermia starts: wet clothing loses heat fast, so keep a dry layer." : "")
          + (cold === 0 && m.elev < 2000 ? " Not cold at this height." : ""),
      };
    } else {
      out.hazards.cold = { level: null, value: "no height", note: "The model height for this cell could not be loaded, so the summit temperature is not estimated." };
    }

    // Fog: only total cloud cover is available; rain and thick cloud together are the worst for visibility.
    const fog = cloud >= 98 && rain3 >= 5 ? 2 : cloud >= 98 && rain3 >= 1 ? 1 : 0;
    out.hazards.fog = {
      level: fog, value: `${r0(cloud)} % cloud`,
      note: fog === 0 ? `Cloud cover ${r0(cloud)} %: mostly open sky, good for navigation.`
        : `Cloud cover ${r0(cloud)} %${rain3 >= 1 ? " with rain" : ""}. The upper slopes are likely in cloud, where visibility can drop to a few metres: carry a GPS track, and do not rely on trail markers.`,
    };

    // Rain on the trail: the last 24 h wets the slope, the 3 h rate says how fast the gullies rise.
    const rainL = Math.max(band(rain3, [5, 15, 30]), band(rain24, [30, 50, 100]));
    out.hazards.rain = {
      level: rainL, value: `${r0(rain24)} mm / 24 h`,
      note: `${r1(rain3)} mm in the 3 hours to this time and ${r0(rain24)} mm in the last 24 hours.`
        + (rainL >= 2 ? " Dry gullies and river crossings can turn into torrents, and wet clay, volcanic ash and roots are slippery. Steep, saturated slopes can slide." : "")
        + (rainL === 1 ? " Expect slippery ground." : ""),
    };

    // UV: the pipeline's UV index is for the model surface at sea-level optics; thinner air adds about 10 % per 1000 m.
    const uvi = series.uvi ? series.uvi[i] : null;
    if (uvi === null) {
      out.hazards.uv = { level: null, value: "n/a", note: "This run has no UV index." };
    } else {
      const uv = uvi * (1 + UV_PER_KM * elevKm);
      out.uv = uv;
      out.hazards.uv = {
        level: band(uv, [3, 6, 11]), value: `UV ${r0(uv)}`,
        note: uv < 0.5 ? "The sun is down."
          : `UV index about ${r0(uv)} on the summit (${uvClass(uv)}). Thin air filters little, and cloud does not stop all of it: sunburn comes quickly even on cool, overcast days.`,
      };
    }

    // The overall level is the worst hazard, except that UV counts at most as High: at height in the tropics the UV index is
    // 11 or more at almost every sunny midday, so letting it set the colour would bury the other four, and it is the one hazard
    // the hiker can fully prepare for. Its own row still shows its true level.
    const levels = Object.entries(out.hazards).map(([k, h]) => (h.level === null ? null : k === "uv" ? Math.min(h.level, 1) : h.level)).filter((l) => l !== null);
    out.level = levels.length ? Math.max(...levels) : 0;
    out.headline = headline(out);
    return out;
  }

  // What the header names as the concern: the hazards at the overall level ("main") and the ones below it ("also"), by name.
  // UV counts at most as Moderate (as in assess), and a volcano alert that sets the level is a main concern of its own.
  const CONCERN = { storm: "Storms", cold: "Cold and wind", fog: "Poor visibility", rain: "Heavy rain on the trail", uv: "Strong UV" };
  function concerns(a) {
    const eff = (k, h) => (k === "uv" ? Math.min(h.level, 1) : h.level);
    const hs = Object.entries(a.hazards).filter(([, h]) => h.level).map(([k, h]) => [k, eff(k, h)]).filter(([, l]) => l).sort((x, y) => y[1] - x[1]);
    const main = hs.filter(([, l]) => l === a.level).map(([k]) => ({ k, name: CONCERN[k], level: a.level }));
    const also = hs.filter(([, l]) => l < a.level).map(([k, l]) => ({ k, name: CONCERN[k], level: l }));
    if (a.volcano && a.volcano.n >= 2 && VOLCANO_FLOOR[a.volcano.n] === a.level) main.unshift({ k: "volcano", name: `Volcano alert level ${a.volcano.n} (${a.volcano.name})`, level: a.level });
    return { main, also };
  }

  function headline(a) {
    const eff = (k, h) => (k === "uv" ? Math.min(h.level, 1) : h.level);          // as in assess: UV counts at most as Moderate
    const hs = Object.entries(a.hazards).filter(([k, h]) => h.level && eff(k, h)).sort((x, y) => eff(y[0], y[1]) - eff(x[0], x[1]));
    if (!hs.length) return "No hazard stands out in the forecast at this time.";
    const names = { storm: "storms", cold: "cold and wind", fog: "poor visibility", rain: "heavy rain on the trail", uv: "strong UV" };
    const top = hs.filter(([k, h]) => eff(k, h) === a.level).map(([k]) => names[k]);
    const rest = hs.filter(([k, h]) => eff(k, h) < a.level).map(([k]) => names[k]);
    return `${LEVELS[a.level].name} overall. Main concern: ${top.join(", ")}${rest.length ? `; also ${rest.join(", ")}` : ""}.`;
  }

  // The hiking hours of the local day around step i: one entry per step between DAY_FROM and DAY_TO.
  // After the last hiking hours of the day it is the next day that matters, so that day is shown instead.
  function dayOutlook(series, i, m, modelH) {
    const sel = parts(series.times[i], m.tz);
    let day = sel.date, slots = [];
    if (sel.hour > DAY_TO) {            // only after the last listed hour; the last hour itself is still this day (it is a button in the panel)
      const next = series.times.map((t) => parts(t, m.tz).date).find((d) => d > sel.date);
      if (next) day = next;
    }
    for (let k = 0; k < series.times.length; k++) {
      const lt = parts(series.times[k], m.tz);
      if (lt.date !== day || lt.hour < DAY_FROM || lt.hour > DAY_TO) continue;
      const a = assess(series, k, m, modelH);
      slots.push({ index: k, hour: lt.hour, level: a.level, storm: a.hazards.storm.level, rain3: a.rain3, cloud: a.cloud, uv: a.uv ?? null });
    }
    const [y, mo, dd] = day.split("-").map(Number);
    const label = new Date(Date.UTC(y, mo - 1, dd)).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
    const wet = slots.find((s) => s.rain3 >= 1);       // the step's own rain, not the +-3 h look the storm level takes
    let text;
    if (!slots.length) text = "No daylight hours of this day are in the forecast.";
    else if (!wet) text = "No significant rain in the forecast during the hiking hours of this day.";
    else {
      // p[k] is the rain of the 3 h that END at the step, so the wet spell starts up to 3 h before the step's time
      text = wet.hour - 3 <= DAY_FROM
        ? `Rain is already in the forecast in the early hours of this day (by ${hh(wet.hour)}).`
        : `The model brings rain between ${hh(wet.hour - 3)} and ${hh(wet.hour)} (${zoneLabel(m.tz)}). Plan to be off the ridge and below the treeline before then.`;
    }
    const peakUv = slots.reduce((mx, s) => (s.uv !== null && s.uv > mx ? s.uv : mx), 0);
    return { slots, text, peakUv, date: day, label };
  }

  // One entry per local day in the series: the worst level in its hiking hours and its rain.
  function dailyOverview(series, m, modelH) {
    const days = new Map();
    for (let k = 0; k < series.times.length; k++) {
      const lt = parts(series.times[k], m.tz);
      let d = days.get(lt.date);
      if (!d) days.set(lt.date, d = { date: lt.date, weekday: lt.weekday, level: 0, rain: 0, steps: 0, first: k, times: [] });
      d.rain += series.p[k]; d.steps++;
      if (lt.hour >= DAY_FROM && lt.hour <= DAY_TO) { d.level = Math.max(d.level, assess(series, k, m, modelH).level); d.times.push({ t: series.times[k], hour: lt.hour }); }
    }
    return [...days.values()].filter((d) => d.steps >= 6);     // a day with only a step or two in the forecast says nothing
  }

  // --- the sides of a mountain ---------------------------------------------------------------------------------------------
  // A mountain is not a point, and its flanks get different weather (the windward side is wetter, the lee drier). The model's
  // grid is 0.25 degree, about 28 km, so it cannot see the flanks themselves; the nearest it can tell apart is the cell next
  // door. sidePoints() gives the centres of the eight cells around the summit's own cell, and sides() reads them as the
  // weather around the mountain, with the windward side from the wind at the summit's cell (a rule of thumb, not a model of
  // the slope).
  const DIRS = [["N", 0, 1, 0], ["NE", 45, 1, 1], ["E", 90, 0, 1], ["SE", 135, -1, 1], ["S", 180, -1, 0], ["SW", 225, -1, -1], ["W", 270, 0, -1], ["NW", 315, 1, -1]];
  const DIR_NAME = { N: "north", NE: "north-east", E: "east", SE: "south-east", S: "south", SW: "south-west", W: "west", NW: "north-west" };
  const GRID_DEG = 0.25;

  // cellLat, cellLon: the centre of the summit's own grid cell.
  function sidePoints(cellLat, cellLon) {
    return DIRS.map(([k, b, dlat, dlon]) => ({ k, bearing: b, lat: cellLat + dlat * GRID_DEG, lon: cellLon + dlon * GRID_DEG }));
  }

  const nearestDir = (deg) => DIRS.reduce((best, d) => {
    const diff = Math.abs(((deg - d[1] + 540) % 360) - 180), bd = Math.abs(((deg - best[1] + 540) % 360) - 180);
    return diff < bd ? d : best;
  }, DIRS[0])[0];

  // degrees the wind comes FROM, from the u (east) and v (north) components
  const windFrom = (u, v) => (Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360;

  // centre: { series, modelH }. ring: [{ k, bearing, series, modelH }] for the sides that loaded.
  function sides(centre, ring, i, m) {
    const c = assess(centre.series, i, m, centre.modelH);
    const list = ring.map((r) => {
      const a = assess(r.series, i, m, r.modelH);
      const wx = Math.max(a.hazards.storm.level, a.hazards.fog.level, a.hazards.rain.level);   // the hazards that differ from side to side
      return { k: r.k, bearing: r.bearing, rain3: a.rain3, rain24: a.rain24, cloud: a.cloud, level: wx };
    });
    const centreLevel = Math.max(c.hazards.storm.level, c.hazards.fog.level, c.hazards.rain.level);
    const from = windFrom(centre.series.u[i], centre.series.v[i]);
    const kmh = c.kmh, windy = kmh >= 10;
    const windward = windy ? nearestDir(from) : null;
    const leeward = windy ? nearestDir((from + 180) % 360) : null;
    const out = { list, centreLevel, from, kmh, windward, leeward, text: "", windText: "" };
    if (list.length >= 5) {
      const rank = (x) => x.rain3 * 1000 + x.rain24 + x.cloud / 100;
      const sorted = [...list].sort((a, b) => rank(b) - rank(a)), wet = sorted[0], dry = sorted[sorted.length - 1];
      const spread = wet.rain3 - dry.rain3, cloudSpread = Math.max(...list.map((x) => x.cloud)) - Math.min(...list.map((x) => x.cloud));
      out.wet = wet.k; out.dry = dry.k;
      out.text = spread < 0.5 && cloudSpread < 20
        ? "The model shows little difference between the sides at this time."
        : `Wettest around the mountain in the model: ${DIR_NAME[wet.k]} (${r1(wet.rain3)} mm in 3 h). Driest: ${DIR_NAME[dry.k]} (${r1(dry.rain3)} mm).`;
    } else out.text = "Not all the surrounding cells could be loaded.";
    if (windy) {
      out.windText = `Wind from the ${DIR_NAME[nearestDir(from)]} at ${r0(kmh)} km/h, so the ${DIR_NAME[windward]} side faces it, where rising air tends to bring more cloud and rain, and the ${DIR_NAME[leeward]} side is sheltered and usually drier. A rule of thumb: the model does not resolve the slopes.`;
    } else out.windText = "The wind is light, so no side is clearly windward.";
    return out;
  }

  // --- volcano alert levels (PVMBG) -----------------------------------------------------------------------------------------
  // The level is an official alert, not a forecast: it is read from a status file somebody keeps (web/hiking/volcano-status.json),
  // never worked out here. It raises the marker: Waspada to at least Moderate, Siaga and Awas to Extreme.
  const VOLCANO_LEVELS = [
    { n: 1, name: "Normal", meaning: "Background activity. Visits are allowed, within any radius the observatory has set around the crater." },
    { n: 2, name: "Waspada", meaning: "Activity above normal. Keep out of the stated radius around the crater; climbs are often restricted." },
    { n: 3, name: "Siaga", meaning: "Activity rising, an eruption may follow. Climbing is normally closed." },
    { n: 4, name: "Awas", meaning: "An eruption is imminent or under way. Stay away and follow the evacuation orders." },
  ];
  const VOLCANO_FLOOR = { 1: 0, 2: 1, 3: 3, 4: 3 };
  const STALE_DAYS = 3;

  // vs: { level: 1..4, updated: "YYYY-MM-DD" } or undefined. Returns a copy of the assessment with the volcano folded in.
  function withVolcano(a, vs, volcanoName, nowMs) {
    if (!vs || !VOLCANO_LEVELS[vs.level - 1]) return a;
    const lv = VOLCANO_LEVELS[vs.level - 1];
    const days = vs.updated && Number.isFinite(nowMs) ? Math.floor((nowMs - Date.parse(vs.updated)) / 86400e3) : null;
    const level = Math.max(a.level, VOLCANO_FLOOR[vs.level]);
    const lead = vs.level >= 2 ? `${volcanoName || "The volcano"} is on alert level ${vs.level} (${lv.name}). ` : "";
    return { ...a, level, volcano: { ...vs, ...lv, days, stale: days !== null && days > STALE_DAYS },
      headline: vs.level >= 2 ? `${LEVELS[level].name} overall. ${lead}${a.headline.replace(/^\w+ overall\. /, "")}` : a.headline };
  }

  const api = { LEVELS, LEVEL_MEANING, LEVEL_NOTE, HAZARDS, BANDS, OVERALL_NOTE, DIRS, DIR_NAME, sidePoints, windFrom, nearestDir, sides, VOLCANO_LEVELS, withVolcano, LAPSE_K_PER_KM, UV_PER_KM, STORM_FROM, STORM_TO, band, summitTemp, windChill, uvClass,
    zoneLabel, hh, parts, assess, dayOutlook, dailyOverview, concerns };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Hiking = api;
})(typeof self !== "undefined" ? self : this);
