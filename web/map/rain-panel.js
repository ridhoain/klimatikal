// Heavy-rain areas on Synoptic overview: found on the forecast's rain at the step nearest the slider, outlined, and,
// when one is clicked, followed back and forward through the run (web/rain-track.js) in the same docked panel as a
// Heat stress area. Methods of the map's App (mixed in by map.js); HeatAreas and RainTrack are page globals.

import { RAMPS } from "./ramps.js?v=6f7a15810e";
import { NEAR_FRONT_KM, NEAR_LOW_KM, linesOf } from "./front-panel.js?v=0831e3d289";

// 1 mm/h as the mean over the 3 hours before a step (the precip layer is mm per 3 h): the user's choice of 2 January
// 2027, for both drawing and following. Before that the areas were drawn at 5 mm/h and followed at 2.5. The linking
// rule was tested at 5 and 2.5 mm/h, not at this level (klimatikal-docs, docs/rain-link-test).
export const RAIN_RATE = 1;
const FRONT_TO_LOW_KM = 300;             // a front line this close to a tracked low is part of that low's system
const LEVEL = RAIN_RATE * 3 - 0.01;      // the 8-bit field's nearest value to 3 mm can sit a hair under it
// An area larger than this is split around its separate rain cores: in the tropics about the size of East Java,
// elsewhere about the size of Java and its neighbours (the limit used everywhere before).
const MAX_KM2_TROPICS = 50000, MAX_KM2 = 150000;
const MAX_STEPS = 16;                    // how far a track is walked each way (48 h of IFS, 96 h of AIFS)
const BLUE = "#1f6fd1";
const AROUND_KM = 50;                    // "around a place" in the places chart
const EMPTY = { type: "FeatureCollection", features: [] };

// The map's own rain colours, for a rate in mm/h (the ramp is in mm per 3 h). The palest end is lifted off white
// so a light-rain mark still shows on the panel.
export function rainColour(rate) {
  const st = RAMPS.precip.stops.slice(1), v = Math.min(st[st.length - 1][0], Math.max(st[0][0], rate * 3));
  const k = st.findIndex((s) => s[0] >= v), [a, ca] = st[Math.max(0, k - 1)], [b, cb] = st[k], t = b > a ? (v - a) / (b - a) : 0;
  const c = [0, 1, 2].map((n) => Math.round(ca[n] + t * (cb[n] - ca[n])));
  if (v < 1.5) return "#8fd3a3";
  return `rgb(${c.join(",")})`;
}

// Where a rate sits on the intensity scale, 0 to 1: the classes of the map's key, evenly spaced.
export const SCALE = [0, 0.5, 1, 2.5, 5, 10, 20];
export function scalePos(rate) {
  const n = SCALE.length - 1;
  if (rate >= SCALE[n]) return 1;
  const k = SCALE.findIndex((s) => s > rate) - 1;
  return k < 0 ? 0 : (k + (rate - SCALE[k]) / (SCALE[k + 1] - SCALE[k])) / n;
}

// How much of the surroundings of a place get rain: the share of model cells with their centre within `km` that
// reach the rain-system rate, and the mean rate (mm/h) over those cells.
export function rainAround(A, W, H, lat, lng, km = AROUND_KM) {
  const res = 360 / W, y0 = (90 - lat) / res, x0 = (lng + 180) / res, dy = res * 111.2, dx = dy * Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  let cells = 0, wet = 0, sum = 0;
  for (let y = Math.ceil(y0 - km / dy); y <= y0 + km / dy; y++) {
    if (y < 0 || y >= H) continue;
    for (let x = Math.ceil(x0 - km / dx); x <= x0 + km / dx; x++) {
      if (Math.hypot((y - y0) * dy, (x - x0) * dx) > km) continue;
      const v = A[y * W + (((x % W) + W) % W)];
      cells++;
      if (v >= LEVEL) { wet++; sum += v / 3; }
    }
  }
  return { share: cells ? wet / cells : 0, rate: wet ? sum / wet : 0 };
}

// A place's circle: its area grows with the share of the surroundings that get rain, its blue deepens with how hard
// it rains there, by the classes of the map's key (the same in every rain area).
export function rainCircle(share, rate) {
  const size = Math.max(12, Math.round(54 * Math.sqrt(Math.min(1, Math.max(0, share))))), t = scalePos(rate);
  // one hue, pale to navy, with a strong middle blue so neighbouring values read apart
  const [lo, hi, u] = t < 0.45 ? [[219, 234, 252], [76, 141, 218], t / 0.45] : [[76, 141, 218], [7, 36, 92], (t - 0.45) / 0.4];
  const c = lo.map((v, n) => Math.round(v + Math.min(1, u) * (hi[n] - v)));
  return { size, fill: `rgb(${c.join(",")})`, ink: t > 0.3 ? "#fff" : "#0f172a" };
}

export function runTime(run) {
  return Date.parse(run.replace(/T(\d\d)Z$/, "T$1:00:00Z"));
}

// The ensemble's rain totals cover fixed windows counted from its own run. The index of the window holding a time,
// or -1: before the run's first window starts or after its last one ends.
export function ensWindow(ends, windowHours, run, time) {
  const h = (time - runTime(run)) / 3600e3;
  return ends.findIndex((end) => h > end - windowHours && h <= end);
}

// The rain of the map's own forecast over the window ending at `end`: its 3-hour amounts added up, or null when the
// run does not cover every step of the window.
export function windowSum(times, per3h, end, hours) {
  let sum = 0, covered = 0;
  for (let k = 1; k < times.length; k++) {
    if (times[k] <= end - hours * 3600e3 || times[k] > end) continue;
    const h = (times[k] - times[k - 1]) / 3600e3;
    sum += (per3h[k] * h) / 3; covered += h;
  }
  return covered === hours ? sum : null;
}

// A box per window, as an ensemble meteogram draws them. Without the quartiles and extremes (an ensemble run
// published before ens_rain v2) the box is the 10th to 90th percentile alone.
export function ensChart(boxes, { num, tt, esc }) {
  const W = 364, H = 216, L = 28, R = 4, T = 22, B = 34, ph = H - T - B, slot = (W - L - R) / boxes.length;
  const hi = Math.max(10, ...boxes.map((w) => Math.max(w.q100 ?? w.q90, w.own || 0)));
  const top = [15, 20, 30, 40, 60, 80, 100, 150, 200, 300].find((v) => v >= hi) || Math.ceil(hi / 100) * 100;
  const y = (v) => +(T + ph - (v / top) * ph).toFixed(1), mm = (v) => num(v, v < 10 && v % 1 ? 1 : 0);
  const rect = (x, w, lo, up, cls) => `<rect class="${cls}" x="${x - w / 2}" y="${y(up)}" width="${w}" height="${Math.max(1, y(lo) - y(up)).toFixed(1)}"/>`;
  let g = "";
  for (const v of [0, top / 2, top]) g += `<line class="g" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${L - 4}" y="${y(v) + 3}" text-anchor="end">${mm(v)}</text>`;
  g += `<line class="ten" x1="${L}" x2="${W - R}" y1="${y(10)}" y2="${y(10)}"/><text class="ax" x="2" y="10">mm</text>`;
  const own = [];
  boxes.forEach((w, j) => {
    const x = +(L + slot * (j + 0.5)).toFixed(1), full = w.q25 !== undefined;
    const tip = `${w.day} ${w.time}${w.raw ? ` (${tt("not calibrated", "belum dikalibrasi")})` : ""}: ` + tt("median", "median") + ` ${mm(w.q50)} mm, 10–90 % ${mm(w.q10)}–${mm(w.q90)} mm` +
      (full ? `, 25–75 % ${mm(w.q25)}–${mm(w.q75)} mm, ${tt("range", "rentang")} ${mm(w.q0)}–${mm(w.q100)} mm` : "") +
      `, ≥10 mm ${num(w.p10)} %` + (w.own == null ? "" : `, ${tt("this map", "peta ini")} ${mm(w.own)} mm`);
    g += `<g${w.raw ? ' class="raw"' : ""}><title>${esc(tip)}</title><rect class="${w.held ? "hit held" : "hit"}" x="${x - slot / 2 + 1}" y="2" width="${(slot - 2).toFixed(1)}" height="${H - 4}" rx="6"/>`;
    if (full) g += `<line class="wh" x1="${x}" x2="${x}" y1="${y(w.q100)}" y2="${y(w.q0)}"/>` + rect(x, 12, w.q10, w.q90, "b1") + rect(x, 24, w.q25, w.q75, "b2");
    else g += rect(x, 22, w.q10, w.q90, "b1");
    g += `<line class="med" x1="${x - (full ? 12 : 11)}" x2="${x + (full ? 12 : 11)}" y1="${y(w.q50)}" y2="${y(w.q50)}"/>` +
      `<text class="pc" x="${x}" y="14" text-anchor="middle">${num(w.p10)} %</text>` +
      `<text class="dy" x="${x}" y="${H - 18}" text-anchor="middle">${esc(w.day)}</text><text class="ax" x="${x}" y="${H - 7}" text-anchor="middle">${esc(w.time)}</text></g>`;
    if (w.own != null) own.push([x, y(Math.min(w.own, top))]);
  });
  if (own.length) g += `<polyline class="own" points="${own.map((p) => p.join(",")).join(" ")}"/>` + own.map((p) => `<circle class="own" cx="${p[0]}" cy="${p[1]}" r="2.5"/>`).join("");
  return `<svg class="re-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${tt("Ensemble rain, one box per day", "Hujan ensemble, satu kotak per hari")}">${g}</svg>`;
}

export function rainMethods({ countryAt, WARNING_AGENCIES, localTzName, escapeHTML }) {
  return {
    rainOk() {
      return this.preset === "synoptic" && this.rainOn && !!this.manifest.layers.precip;
    },

    addRainLayers() {
      const map = this.map;
      map.addSource("rain-areas", { type: "geojson", data: EMPTY });
      map.addSource("rain-track", { type: "geojson", data: EMPTY });
      map.addLayer({ id: "rain-area-fill", type: "fill", source: "rain-areas",
        paint: { "fill-color": BLUE, "fill-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 0.18, 0] } });
      map.addLayer({ id: "rain-area-casing", type: "line", source: "rain-areas", layout: { "line-join": "round" },
        paint: { "line-color": "#fff", "line-width": ["interpolate", ["linear"], ["zoom"], 2, 1.6, 6, 3.2], "line-opacity": 0.85 } });
      map.addLayer({ id: "rain-area-line", type: "line", source: "rain-areas", layout: { "line-join": "round" },
        paint: { "line-color": "#0b2a55", "line-width": ["interpolate", ["linear"], ["zoom"], 2, 0.7, 6, 1.4] } });
      map.addLayer({ id: "rain-track-line", type: "line", source: "rain-track", filter: ["==", ["geometry-type"], "LineString"],
        paint: { "line-color": "#0b2a55", "line-width": 2, "line-dasharray": [2, 2] } });
      map.addLayer({ id: "rain-track-point", type: "circle", source: "rain-track", filter: ["==", ["geometry-type"], "Point"],
        paint: { "circle-radius": ["case", ["==", ["get", "now"], 1], 6, 3], "circle-color": "#0b2a55", "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } });
      map.addLayer({ id: "rain-area-sel", type: "line", source: "rain-areas", filter: ["==", ["id"], -1], layout: { "line-join": "round" },
        paint: { "line-color": "#0b2a55", "line-width": 3.6 } });
      let hover = null;
      const setHover = (id) => {
        if (hover === id) return;
        if (hover !== null) map.setFeatureState({ source: "rain-areas", id: hover }, { hover: false });
        hover = id;
        if (id !== null) map.setFeatureState({ source: "rain-areas", id }, { hover: true });
      };
      map.on("mousemove", "rain-area-fill", (e) => {
        if (this.meteoOn) return;
        const f = e.features && e.features[0];
        setHover(f ? f.id : null);
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "rain-area-fill", () => { setHover(null); if (!this.meteoOn) map.getCanvas().style.cursor = ""; });
      map.on("click", "rain-area-fill", (e) => {
        if (!this.rainOk() || this.meteoOn || this.placeAtPoint(e.point) || this.frontAt(e.point)) return;
        const f = e.features && e.features[0];
        if (f) this.rainSelect(f.id, true);
      });
      document.getElementById("hike-body").addEventListener("click", (e) => {
        if (!this.rainSel) return;
        const tab = e.target.closest && e.target.closest("[data-ens]");
        if (tab) { e.stopImmediatePropagation(); this.rainSel.ensAt = +tab.dataset.ens; this.rainPanel(); return; }
        const f = e.target.closest && e.target.closest("[data-front],[data-low]");
        if (f) { e.stopImmediatePropagation(); this.frontOpenFrom(f.dataset); return; }
        const b = e.target.closest && e.target.closest(".hk-d[data-t]");
        if (b) { e.stopImmediatePropagation(); this.meteoSeek(+b.dataset.t); }
      }, true);
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && this.rainSel) this.rainClose(true); });
    },

    rainHit(point) {
      return this.rainOk() && !!this.map.getLayer("rain-area-fill") && this.map.queryRenderedFeatures(point, { layers: ["rain-area-fill"] }).length > 0;
    },

    rainTime(i) {
      return new Date(this.runStart.getTime() + this.steps[i] * 3600e3);
    },

    // The areas of one step, kept for the last few steps asked for (each holds a grid of area numbers).
    rainFind(i) {
      const key = `${this.manifest.run}/${i}`;
      this.rfCache = this.rfCache || new Map();
      let p = this.rfCache.get(key);
      if (!p) {
        p = Promise.all([this.valueGrid("precip", i), this.rainDrivers(i)]).then(([A, drivers]) => {
          const { width: W, height: H } = this.manifest.grid;
          const found = HeatAreas.find(A, A, 0, { W, H, level: LEVEL, splitStep: 3, splitMaxRaise: 60,
            maxKm2: (lat) => (Math.abs(lat) <= RainTrack.TROPICS_LAT ? MAX_KM2_TROPICS : MAX_KM2) });
          // which pieces are one system, drawn with one outline (web/rain-track.js)
          const { lab, areas, draw } = RainTrack.systems(found, found, W, H, drivers);
          return { lab, areas, draw, W, H, res: 360 / W, A, index: i };
        });
        p.catch(() => this.rfCache.delete(key));
        this.rfCache.set(key, p);
        while (this.rfCache.size > 4) this.rfCache.delete(this.rfCache.keys().next().value);
      }
      return p;
    },

    // What can make separate rain areas one system at a step: cold, warm and occluded fronts and the tracked lows.
    // Monsoon and pressure troughs run for thousands of km across separate showers, so they group nothing. A front that
    // reaches a low belongs to that low's system.
    async rainDrivers(i) {
      const step = this.steps[i], [fc, lows] = await Promise.all([this.loadFronts(step), this.loadLows()]).catch(() => [null, null]);
      if (!fc) return [];
      const centres = this.lowsAt(lows, step).map((l) => ({ id: `low ${l.id}`, line: [[l.lon, l.lat]], km: NEAR_LOW_KM }));
      const fronts = [...linesOf(fc)].filter(([t]) => "cwo".includes(t)).map(([, line], k) => {
        const at = centres.find((c) => RainTrack.gap(line, c.line).km <= FRONT_TO_LOW_KM);
        return { id: at ? at.id : `front ${k}`, line, km: NEAR_FRONT_KM };
      });
      return [...fronts, ...centres];
    },

    // The 850 hPa wind of one step, as a function giving the mean [u, v] (m/s) over a set of cells. A run without the
    // layer tracks by overlap alone.
    rainWind(i) {
      const spec = this.manifest.layers.wind850;
      if (!spec) return Promise.resolve(() => [0, 0]);
      const key = `${this.manifest.run}/${i}`;
      this.rwCache = this.rwCache || new Map();
      let p = this.rwCache.get(key);
      if (!p) {
        p = new Promise((ok, fail) => {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.onload = () => {
            const cv = document.createElement("canvas");
            cv.width = img.naturalWidth; cv.height = img.naturalHeight;
            const cx = cv.getContext("2d", { willReadFrequently: true });
            cx.drawImage(img, 0, 0);
            const px = cx.getImageData(0, 0, cv.width, cv.height).data;
            const uv = new Uint8Array(cv.width * cv.height * 2), span = spec.max - spec.min;
            for (let n = 0; n < cv.width * cv.height; n++) { uv[2 * n] = px[4 * n]; uv[2 * n + 1] = px[4 * n + 1]; }
            ok((cells) => {
              let u = 0, v = 0;
              for (const n of cells) { u += uv[2 * n]; v += uv[2 * n + 1]; }
              return [spec.min + (u / cells.length / 255) * span, spec.min + (v / cells.length / 255) * span];
            });
          };
          img.onerror = () => fail(new Error(`no 850 hPa wind for step ${i}`));
          img.src = this.fieldUrl("wind850", this.steps[i]);
        });
        p.catch(() => this.rwCache.delete(key));
        this.rwCache.set(key, p);
        while (this.rwCache.size > 40) this.rwCache.delete(this.rwCache.keys().next().value);
      }
      return p;
    },

    async updateRainAreas() {
      const map = this.map, src = map && map.getSource("rain-areas");
      if (!src) return;
      this.updateFrontPanel();
      if (!this.rainOk()) {
        this.rainToken = (this.rainToken || 0) + 1;
        if (this.rainKey) { this.rainKey = null; this.rainNow = null; src.setData(EMPTY); }
        if (this.rainSel) this.rainClose(false);
        return;
      }
      const i = Math.round(this.stepIndex), key = `${this.manifest.run}/${i}`;
      if (key === this.rainKey) return;
      const token = this.rainToken = (this.rainToken || 0) + 1;
      let R;
      try { R = await this.rainFind(i); } catch (err) { console.warn("rain systems unavailable", err); return; }
      if (token !== this.rainToken) return;
      this.rainKey = key; this.rainNow = R;
      // Outlines follow the rain field between cell centres; a bridge cell between two pieces counts as rain there.
      const fc = { type: "FeatureCollection", features: R.draw.areas.map((a) => ({ type: "Feature", id: a.id, properties: { id: a.id },
        geometry: { type: "MultiPolygon", coordinates: HeatAreas.isoRings(R.draw.lab, R.W, R.H, a, R.A, LEVEL) } })) };
      this.rainShapes = new Map(fc.features.map((f) => [f.id, f]));
      src.setData(fc);
      if (this.rainWant) {
        const w = this.rainWant; this.rainWant = null;
        const id = HeatAreas.areaNear(R.lab, R.W, R.H, w.lon, w.lat, 2);
        if (id) this.rainSelect(id, true);
      } else if (this.rainSel) { this.rainPaintSel(); this.rainPanel(); }
    },

    // The selected track's area at the step on the map, if it exists then.
    rainEntry() {
      const s = this.rainSel;
      return s && this.rainNow ? s.track.get(this.rainNow.index) || null : null;
    },

    // `id` is an area at the step on the map.
    rainSelect(id, pan) {
      const R = this.rainNow, at = R && R.areas[id - 1];
      if (!at) return;
      this.frontClose();
      if (this.hikeSel) this.hikeClose(false);
      if (this.heatSel) this.heatClose(false);
      this.rainSel = { track: new Map([[R.index, { area: at }]]), lon: at.lon, lat: at.lat, done: false };
      const el = document.getElementById("hike");
      el.hidden = false; el.classList.add("heat");
      document.body.classList.add("hike-open");
      if (pan && window.innerWidth <= 700) this.map.easeTo({ center: [at.midLon, at.midLat], offset: [0, -window.innerHeight * 0.2], duration: 600 });
      else if (pan) requestAnimationFrame(() => {
        const map = this.map, c = map.getCanvas(), p = map.project([at.midLon, at.midLat]);
        if (p.x < c.clientWidth * 0.3 || p.x > c.clientWidth * 0.85 || p.y < c.clientHeight * 0.15 || p.y > c.clientHeight * 0.8) map.easeTo({ center: [at.midLon, at.midLat], duration: 600 });
      });
      document.getElementById("hike-body").scrollTop = 0;
      this.rainPaintSel();
      this.rainPanel();
      this.writeURL();
      this.rainFollow(this.rainSel, R).catch((err) => {
        console.warn("rain tracking stopped", err);
        if (this.rainSel) { this.rainSel.done = true; this.rainPanel(); }
      });
    },

    // Walks the area forward and then back, one step at a time, until nothing matches.
    async rainFollow(sel, R0) {
      const last = this.steps.length - 1, start = sel.track.get(R0.index);
      for (const dir of [1, -1]) {
        let R = R0, id = start.area.id;
        for (let k = 0; k < MAX_STEPS; k++) {
          const j = R.index + dir;
          if (j < 0 || j > last) break;
          const hours = this.steps[j] - this.steps[R.index];
          // Longer steps shift the area by the wind between the two steps, the mean of both; 3-hour steps do not.
          const still = RainTrack.strict(hours), calm = () => [0, 0];
          const [to, w0, w1] = await Promise.all([this.rainFind(j), still ? calm : this.rainWind(R.index), still ? calm : this.rainWind(j)]);
          if (this.rainSel !== sel) return;
          const wind = (cells) => { const a = w0(cells), b = w1(cells); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
          const m = RainTrack.step(R, id, to, hours, wind, R.W, R.H);
          if (!m) break;
          const entry = { area: to.areas[m.id - 1] };
          sel.track.set(j, entry);
          // Going back, "several matches" means it formed from several, and "others share it" means it split off.
          const later = dir > 0 ? entry : sel.track.get(R.index);
          if (dir > 0) { if (m.branches > 1) later.splits = m.branches; if (m.joined) later.merges = m.joined + 1; }
          else { if (m.branches > 1) later.merges = m.branches; if (m.joined) later.splits = m.joined + 1; }
          R = to; id = m.id;
          if (k % 4 === 3) this.rainPanel();
        }
      }
      sel.done = true;
      this.rainPanel();
    },

    rainPaintSel() {
      const map = this.map;
      if (!map || !map.getLayer("rain-area-sel")) return;
      const e = this.rainEntry();
      map.setFilter("rain-area-sel", ["==", ["id"], e ? e.area.id : -1]);
      const s = this.rainSel, src = map.getSource("rain-track");
      if (!s) { src.setData(EMPTY); return; }
      const keys = [...s.track.keys()].sort((a, b) => a - b), now = this.rainNow ? this.rainNow.index : -1;
      let prev = null;
      const pts = keys.map((k) => {
        const a = s.track.get(k).area;
        let lon = a.midLon;
        if (prev !== null) lon += Math.round((prev - lon) / 360) * 360;     // no line round the world at the date line
        prev = lon;
        return { k, c: [lon, a.midLat] };
      });
      const features = pts.map((p) => ({ type: "Feature", properties: { now: p.k === now ? 1 : 0 }, geometry: { type: "Point", coordinates: p.c } }));
      if (pts.length > 1) features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: pts.map((p) => p.c) } });
      src.setData({ type: "FeatureCollection", features });
    },

    rainClose(write) {
      if (!this.rainSel) return;
      this.rainSel = null;
      this.rpToken = (this.rpToken || 0) + 1;
      const el = document.getElementById("hike");
      if (el && !this.heatSel) { el.classList.remove("heat"); if (!this.hikeSel && !this.frontSel) { el.hidden = true; document.body.classList.remove("hike-open"); } }
      this.rainPaintSel();
      if (write) this.writeURL();
    },

    // Places inside the outline, the province or state for a large area, and the highest convective potential.
    async rainPanelData(e, R) {
      const a = e.area, out = {};
      const shape = this.rainShapes && this.rainShapes.get(a.id);
      const places = await this.searchPlaces().catch(() => []);
      const towns = [];
      for (const p of places) {
        const x = Math.round((p.lng + 180) / R.res), y = Math.round((90 - p.lat) / R.res);
        if (x < 0 || y < 0 || x >= R.W || y >= R.H) continue;
        if (shape ? !HeatAreas.inShape(shape.geometry.coordinates, p.lng, p.lat) : R.lab[y * R.W + x] !== a.id) continue;
        towns.push({ name: p.n, lng: p.lng, lat: p.lat, cls: p.cls || 0, pop: p.pop || 0, rank: p.rank ?? 99,
                     v: R.A[y * R.W + x] / 3, ...rainAround(R.A, R.W, R.H, p.lat, p.lng), score: p.pop || [0, 1e3, 1e4, 5e4][p.cls || 0] || 0 });
      }
      towns.sort((p, q) => q.score - p.score || p.rank - q.rank || q.v - p.v);
      out.towns = towns;
      const odd = HeatAreas.misleading(places);
      out.titleTowns = towns.filter((t) => !odd(t));
      if (a.km2 >= HeatAreas.REGION_KM2) out.region = await this.heatRegion(a, R, `rain/${R.index}/${a.id}`).catch(() => null);
      out.fronts = await this.frontsNear(a, R).catch(() => null);
      if (this.manifest.layers.mucape) {
        const G = await this.valueGrid("mucape", R.index).catch(() => null);
        if (G) out.cape = a.cells.reduce((m, n) => Math.max(m, G[n]), 0);
      }
      out.ens = await this.rainEnsData(a, out.titleTowns).catch(() => null);
      if (!Array.isArray(this.countries)) await (this.countries === null ? this.countriesP : this.loadCountries());    // names the weather service for the warning line
      return out;
    },

    // The 50-member spread of 24 h rain at the heaviest cell and the largest places in the area, for every window of
    // the latest ensemble run, with the map's own single forecast summed over the same hours. Null without a run.
    async rainEnsData(a, towns) {
      await this.ensProbe;
      const E = this.ensAny;
      if (!E) return null;
      const points = [{ name: null, lat: a.lat, lng: a.lon }, ...towns.slice(0, 5)];
      const T = this.meteoTimes(), start = runTime(E.run);
      const rows = await Promise.all(points.map(async (p) => {
        const pt = { lat: p.lat, lon: p.lng };
        const [s, own] = await Promise.all([this.ensSeries(pt, true), this.loadMeteoSeries(pt).catch(() => null)]);
        const windows = E.ends.map((end, j) => {
          const w = { end: new Date(start + end * 3600e3) };
          for (const k of Object.keys(s)) if (k !== "ends") w[k] = s[k][j];
          w.own = own && windowSum(T, own.p, w.end.getTime(), E.window_hours);
          return w;
        });
        const C = E.calibration, inside = C && p.lat >= C.lat[0] && p.lat <= C.lat[1] && p.lng >= C.lon[0] && p.lng <= C.lon[1];
        windows.forEach((w, j) => { w.cal = !!inside && C.ends.includes(E.ends[j]); });
        return { name: p.name, windows };
      }));
      return { rows, run: E.run, hours: E.window_hours, ends: E.ends, attribution: E.attribution };
    },

    async rainPanel() {
      const s = this.rainSel, body = document.getElementById("hike-body");
      if (!s || !body) return;
      this.shareLabel();
      const token = this.rpToken = (this.rpToken || 0) + 1;
      const R = this.rainNow, e = this.rainEntry();
      if (e) { const at = e.area; s.lat = at.lat; s.lon = at.lon; this.writeURL(); }   // the link follows the area
      this.rainPaintSel();
      const put = (x) => {
        const scroll = body.scrollTop, open = !!body.querySelector("details[open]");
        body.innerHTML = this.rainPanelHTML(e, x);
        if (open) { const d = body.querySelector("details"); if (d) d.open = true; }
        body.scrollTop = scroll;
        const strip = body.querySelector(".rt-strip"), now = strip && strip.querySelector(".now");
        if (now) strip.scrollLeft = now.offsetLeft - strip.clientWidth / 2 + now.offsetWidth / 2;
      };
      const key = `${s.lat},${s.lon}/${this.rainKey}/${this.hikeLang}`;
      const cached = s.extra && s.extra.key === key ? s.extra.x : null;
      put(cached);
      if (!e || cached) return;
      const x = await this.rainPanelData(e, R).catch((err) => { console.warn("rain system details unavailable", err); return {}; });
      if (token !== this.rpToken) return;
      s.extra = { key, x };
      put(x);
    },

    rainPanelHTML(e, x) {
      const s = this.rainSel, id = this.hikeLang === "id", tt = (en, ind) => (id ? ind : en), esc = escapeHTML, loc = id ? "id-ID" : "en-GB";
      const num = (v, d = 0) => v.toLocaleString(loc, { maximumFractionDigits: d, minimumFractionDigits: d });
      const zone = this.useUTC ? "UTC" : undefined;
      const fmt = (d, o) => d.toLocaleString(loc, { timeZone: zone, ...o });
      const hm = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
      const unit = tt("mm/h", "mm/jam");
      const H = this.steps[1] - this.steps[0];          // the rain is a mean over this long: 3 h (IFS), 6 h (AIFS)
      const now = this.rainTime(this.rainNow.index), a = e ? e.area : null;
      const stamp = `${fmt(now, { weekday: "short", day: "numeric", month: "short" })}, ${fmt(now, hm)} ${this.useUTC ? "UTC" : localTzName(now)}`;
      const ll = `${num(Math.abs(s.lat), 1)}°${s.lat < 0 ? (id ? "LS" : "S") : (id ? "LU" : "N")} ${num(Math.abs(s.lon), 1)}°${s.lon < 0 ? (id ? "BB" : "W") : (id ? "BT" : "E")}`;
      if (x && x.titleTowns && a) s.names = HeatAreas.namePlaces(x.titleTowns, 3, Math.min(0.25, Math.max(0.05, (Math.sqrt(a.km2) / 111) * 0.35)));
      if (x && a) s.region = x.region || null;
      const list = (n) => (n.length < 3 ? n.join(tt(" and ", " dan ")) : `${n.slice(0, -1).join(", ")}${tt(" and ", ", dan ")}${n[n.length - 1]}`);
      const places = s.names && s.names.length ? list(s.names) : "";
      const region = s.region ? HeatAreas.regionTitle(s.region, id ? "id" : "en") : "";
      const title = places ? tt(`Around ${places}`, `Sekitar ${places}`) : region || tt(`Rain system at ${ll}`, `Sistem hujan di ${ll}`);
      const km2 = (v) => num(Math.round(v / 100) * 100);
      const attr = (v) => esc(v).replace(/"/g, "&quot;");
      const drops = Array.from({ length: 22 }, (_, k) => { const px = 12 + k * 18, py = 96 + ((k * 37) % 70); return `<path d="M${px} ${py}l-6 16"/>`; }).join("");
      const scene = `<svg class="hk-scene" viewBox="0 0 400 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true">` +
        `<path d="M262 70a26 26 0 0 1 4-52 36 36 0 0 1 66-4 28 28 0 0 1 14 56z" fill="${BLUE}" opacity=".3"/>` +
        `<g stroke="${BLUE}" stroke-width="3" stroke-linecap="round" opacity=".35">${drops}</g></svg>`;
      let html = `<div class="hk-hero" style="--c:${BLUE};--t:${BLUE}2e" data-slug="rain" data-model="ECMWF ${H === 3 ? "IFS" : "AIFS"}" ` +
        `data-explain="${attr(tt(`Rain system: ${RAIN_RATE} mm/h or more, averaged over the ${H} hours before the time shown, on the model's grid of about 28 km. In the tropics each patch is its own area; rain on the same front or low is one.`, `Sistem hujan: ${RAIN_RATE} mm/jam atau lebih, rata-rata selama ${H} jam sebelum waktu yang ditampilkan, pada grid model sekitar 28 km. Di daerah tropis tiap gugus adalah area sendiri; hujan pada front atau tekanan rendah yang sama dihitung satu.`))}" ` +
        `data-days-head="${tt("THE AREA THROUGH TIME", "PERJALANAN AREA INI")}" ` +
        `data-invite="${tt("Follow the rain near you on the map at klimatikal.com", "Ikuti hujan di sekitar Anda di peta klimatikal.com")}">` +
        `${scene}<div class="hk-eyebrow">${tt("Rain system", "Sistem hujan")}</div><h2>${esc(title)}</h2>` +
        (places && region ? `<div class="hk-sub">${esc(region)}</div>` : "") +
        `<div class="hk-sub">${a ? `${tt("About", "Luas sekitar")} ${km2(a.km2)} km², ${tt("heaviest at", "paling lebat di")} ${num(Math.abs(a.lat), 1)}°${a.lat < 0 ? (id ? "LS" : "S") : (id ? "LU" : "N")} ${num(Math.abs(a.lon), 1)}°${a.lon < 0 ? (id ? "BB" : "W") : (id ? "BT" : "E")}`
          : ll}</div>` +
        `<div class="hk-when">${esc(stamp)}</div>`;
      if (a) {
        const peak = a.peak / 3;
        html += `<div class="hk-lvl"><i></i><b>${esc(tt(`Up to ${num(peak, 1)} mm/h`, `Hingga ${num(peak, 1)} mm/jam`))}</b></div>` +
          `<p class="hk-mean">${esc(tt(`Mean rain rate over the ${H} hours to this time at the heaviest 28 km cell. Local bursts can be much heavier than this average.`,
            `Laju hujan rata-rata selama ${H} jam hingga waktu ini di sel 28 km terlebat. Hujan setempat bisa jauh lebih lebat daripada rata-rata ini.`))}</p>`;
      } else {
        html += `<p class="hk-mean">${esc(s.done ? tt(`This area is not present at this time: nothing that follows it reaches ${RAIN_RATE} mm/h. Choose a time below.`, `Area ini tidak ada pada waktu ini: tidak ada lanjutannya yang mencapai ${RAIN_RATE} mm/jam. Pilih waktu di bawah.`)
          : tt("Following the area…", "Mengikuti area…"))}</p>`;
      }
      html += `<p class="hk-note">${esc(tt("Guidance from a forecast model, not a warning.", "Panduan dari model prakiraan, bukan peringatan."))}</p></div>`;

      const keys = [...s.track.keys()].sort((p, q) => p - q);
      if (a) {
        const rate = a.cells.reduce((m, n) => m + this.rainNow.A[n], 0) / a.cells.length / 3;
        const tile = (label, value, level) => `<div class="hk-tile" style="--c:${BLUE}"><div class="hk-th">${esc(label)}</div><div class="hk-v">${esc(value)}</div><div class="hk-lv">${esc(level)}</div></div>`;
        const tiles = [
          tile(tt("Peak rain rate", "Laju hujan puncak"), `${num(a.peak / 3, 1)} ${unit}`, tt(`${H}-hour mean`, `rata-rata ${H} jam`)),
          tile(tt("Average in area", "Rata-rata di area"), `${num(rate, 1)} ${unit}`, tt(`${H}-hour mean`, `rata-rata ${H} jam`)),
          tile(tt("Area", "Luas"), `${km2(a.km2)} km²`, tt(`${a.cells.length} grid cells`, `${a.cells.length} sel grid`)),
        ];
        if (x && x.cape !== undefined) tiles.push(tile(tt("Storm energy (CAPE)", "Energi badai (CAPE)"), `${num(Math.round(x.cape / 10) * 10)} J/kg`, tt("highest CAPE", "CAPE tertinggi")));
        const peak = a.peak / 3, at = (v) => (scalePos(v) * 100).toFixed(1);
        const stops = SCALE.map((v, k) => `${rainColour(v)} ${((k / (SCALE.length - 1)) * 100).toFixed(1)}%`).join(",");
        const mark = (v, label, cls) => `<div class="rn-mark ${cls}" style="left:${at(v)}%;--a:${at(v)}" title="${esc(label)}: ${num(v, 1)} ${unit}"><span>${esc(label)} <b>${num(v, 1)}</b></span><i></i></div>`;
        const stat = (value, label) => `<div><b>${esc(value)}</b><span>${esc(label)}</span></div>`;
        html += `<h3>${tt("In this area now", "Di area ini saat ini")}</h3>` +
          `<div class="rn" role="img" aria-label="${attr(tt(`Average ${num(rate, 1)} and peak ${num(peak, 1)} mm/h`, `Rata-rata ${num(rate, 1)} dan puncak ${num(peak, 1)} mm/jam`))}">` +
          mark(peak, tt("Peak", "Puncak"), "up") + `<div class="rn-bar" style="background:linear-gradient(90deg,${stops})"></div>` + mark(rate, tt("Average", "Rata-rata"), "down") +
          `<div class="rn-ticks">${SCALE.map((v, k) => `<span style="left:${((k / (SCALE.length - 1)) * 100).toFixed(1)}%">${num(v, v % 1 ? 1 : 0)}${k === SCALE.length - 1 ? "+" : ""}</span>`).join("")}</div></div>` +
          `<div class="hk-key">${esc(tt(`Rain rate in mm/h, ${H}-hour mean.`, `Laju hujan dalam mm/jam, rata-rata ${H} jam.`))}</div>` +
          `<div class="rn-stats">${stat(`${km2(a.km2)} km²`, tt("area", "luas"))}${x && x.cape !== undefined ? stat(`${num(Math.round(x.cape / 10) * 10)} J/kg`, tt("storm energy (highest CAPE)", "energi badai (CAPE tertinggi)")) : ""}</div>` +
          `<div class="hk-grid" style="display:none">${tiles.join("")}</div>`;
        html += this.frontSectionHTML(x && x.fronts);
      }

      // The track: where it went, what happened to it, and each step as a button.
      if (keys.length) {
        const mid = (k) => { const a = s.track.get(k).area; return [a.midLon, a.midLat]; };
        const hours = this.steps[keys[keys.length - 1]] - this.steps[keys[0]];
        let text;
        if (keys.length === 1) {
          text = s.done ? tt("It is found at this one time step only.", "Area ini hanya ditemukan pada satu langkah waktu.") : tt("Following the area…", "Mengikuti area…");
        } else {
          const l = RainTrack.leg(mid(keys[0]), mid(keys[keys.length - 1]));
          const dirs = id ? ["utara", "timur laut", "timur", "tenggara", "selatan", "barat daya", "barat", "barat laut"] : ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
          const moved = l.km < 60 ? tt("Its middle stays about where it is.", "Titik tengahnya hampir tetap.")
            : tt(`Its middle shifts about ${num(Math.round(l.km / 10) * 10)} km ${dirs[Math.round(l.bearing / 45) % 8]}, around ${num(Math.round(l.km / hours))} km/h.`,
              `Titik tengahnya bergeser sekitar ${num(Math.round(l.km / 10) * 10)} km ke arah ${dirs[Math.round(l.bearing / 45) % 8]}, kira-kira ${num(Math.round(l.km / hours))} km/jam.`);
          text = tt(`Followed for ${num(hours)} hours. `, `Diikuti selama ${num(hours)} jam. `) + moved;
        }
        const when = (k) => `${fmt(this.rainTime(k), { weekday: "short" })} ${fmt(this.rainTime(k), hm)}`;
        const events = [];
        for (const k of keys) {
          const t = s.track.get(k);
          if (t.merges) events.push(tt(`${when(k)}: ${t.merges} rain systems join`, `${when(k)}: ${t.merges} sistem hujan bergabung`));
          if (t.splits) events.push(tt(`${when(k)}: the rain system splits into ${t.splits}, the largest overlap is followed`, `${when(k)}: sistem hujan terbelah menjadi ${t.splits}, bagian dengan tumpang tindih terbesar diikuti`));
        }
        const peaks = keys.map((k) => s.track.get(k).area.peak / 3), top = Math.max(2, ...peaks), big = Math.max(...keys.map((k) => s.track.get(k).area.km2));
        const chips = keys.map((k, n) => {
          const on = k === this.rainNow.index, peak = peaks[n], size = s.track.get(k).area.km2, d = this.rainTime(k);
          const day = n === 0 || fmt(d, { day: "numeric" }) !== fmt(this.rainTime(keys[n - 1]), { day: "numeric" });
          const tip = `${when(k)}: ${num(peak, 1)} ${unit}, ${km2(size)} km²`;
          return `<button type="button" class="hk-d rt${on ? " now" : ""}" style="--c:${peak >= 10 ? "#7fb0ea" : peak >= 5 ? "#a6c8f1" : "#d6e6fa"}" data-t="${d.getTime()}" aria-pressed="${on}" title="${attr(tip)}" aria-label="${tt("Show", "Tampilkan")} ${esc(tip)}">` +
            `<em>${num(peak, 1)}</em><i class="rt-rain"><u style="height:${Math.max(4, (peak / top) * 100).toFixed(0)}%;background:${rainColour(peak)}"></u></i>` +
            `<i class="rt-size"><u style="height:${Math.max(6, (size / big) * 100).toFixed(0)}%"></u></i>` +
            `<b class="rt-h">${esc(fmt(d, hm).slice(0, 2))}</b><b class="rt-d">${day ? esc(fmt(d, { weekday: "short" })) : "&nbsp;"}</b>` +
            // hidden: the share picture reads each step's name and value from these
            `<span style="display:none">${esc(when(k))}</span><small style="display:none">${num(peak, 1)} ${unit}</small></button>`;
        }).join("");
        html += `<h3>${tt("The area through time", "Perjalanan area ini")}</h3><p class="hk-text">${esc(text)}</p>` +
          `<div class="rt-lab"><span>${esc(tt(`Peak rain, ${unit}`, `Hujan puncak, ${unit}`))}</span><span class="rt-k">${esc(tt("Grey: area size", "Abu-abu: luas area"))}</span></div>` +
          `<div class="hk-days rt-strip">${chips}</div>` +
          `<div class="hk-key">${esc(tt("Tap a column to go to that time. The dashed line on the map joins the middle of the area at each step.", "Ketuk kolom untuk menuju waktu itu. Garis putus-putus di peta menghubungkan titik tengah area di tiap langkah."))}</div>` +
          (events.length ? `<p class="hk-text">${events.slice(0, 6).map(esc).join("<br>")}</p>` : "");
      }

      if (a && x) {
        const towns = x.towns || [];
        const shown = towns.slice(0, 10).slice().sort((p, q) => q.share - p.share || q.rate - p.rate);
        const pct = (t) => `${num(Math.round(t.share * 100))} %`;
        const item = (t) => {
          const c = rainCircle(t.share, t.rate), inside = c.size >= 34, rate = t.share ? `${num(t.rate, 1)} ${unit}` : tt("no rain", "tanpa hujan");
          const tip = tt(`${t.name}: rain over ${pct(t)} of the area within ${AROUND_KM} km, ${rate}`, `${t.name}: hujan di ${pct(t)} wilayah dalam ${AROUND_KM} km, ${rate}`);
          return `<li title="${attr(tip)}" aria-label="${attr(tip)}"><div><i${t.share ? "" : ' class="dry"'} style="width:${c.size}px;height:${c.size}px;background:${t.share ? c.fill : "#fff"};color:${c.ink}">${inside ? pct(t) : ""}</i></div>` +
            `<span>${esc(t.name)}</span>${inside ? "" : `<b>${pct(t)}</b>`}<small>${esc(rate)}</small></li>`;
        };
        html += `<h3>${tt("Places in this area", "Tempat di area ini")}</h3>` + (towns.length
          ? `<ul class="rp">${shown.map(item).join("")}</ul>` +
            `<div class="hk-key">${esc(tt(`Circle size: how much of the area within ${AROUND_KM} km of the place has rain of ${RAIN_RATE} mm/h or more. Depth of blue: the average rate where it rains. ${towns.length > 10 ? `The 10 largest of ${towns.length} places. ` : ""}From model cells of about 28 km.`,
              `Ukuran lingkaran: seberapa luas wilayah dalam ${AROUND_KM} km dari tempat itu yang hujan ${RAIN_RATE} mm/jam atau lebih. Pekatnya biru: laju rata-rata di bagian yang hujan. ${towns.length > 10 ? `10 tempat terbesar dari ${towns.length}. ` : ""}Dari sel model sekitar 28 km.`))}</div>`
          : `<p class="hk-text">${tt("No town or village in our place list falls inside this area.", "Tidak ada kota atau desa dalam daftar tempat kami yang berada di area ini.")}</p>`);
      }

      if (a && x && x.ens) {
        const E = x.ens, at = Math.min(s.ensAt || 0, E.rows.length - 1), held = ensWindow(E.ends, E.hours, E.run, now.getTime());
        const name = (r) => r.name || tt("Heaviest cell now", "Sel terlebat saat ini");
        const tabs = E.rows.map((r, k) => `<button type="button" data-ens="${k}" aria-pressed="${k === at}">${esc(name(r))}</button>`).join("");
        const boxes = E.rows[at].windows.map((w, j) => ({ ...w, day: fmt(w.end, { weekday: "short", day: "numeric" }), time: fmt(w.end, hm), held: j === held }));
        const full = boxes[0].q25 !== undefined, cal = boxes.filter((w) => w.cal).length;
        boxes.forEach((w) => { w.raw = cal > 0 && !w.cal; });                 // greyed only beside calibrated days
        html += `<h3>${tt("Ensemble spread, day by day", "Sebaran ensemble, per hari")}</h3>` +
          `<div class="re-tabs">${tabs}</div>` + ensChart(boxes, { num, tt, esc }) +
          `<div class="re-leg"><span class="box">${esc(full ? tt("Thin box: 10th to 90th percentile; wide box: 25th to 75th; whisker: driest to wettest", "Kotak tipis: persentil 10 sampai 90; kotak lebar: 25 sampai 75; garis: terkering sampai terbasah")
            : tt("Box: middle 80 % of forecasts", "Kotak: 80 % prakiraan di tengah"))}</span><span class="med">${tt("Median", "Median")}</span>` +
          (cal && cal < boxes.length ? `<span class="raw">${tt("Grey: not calibrated", "Abu-abu: belum dikalibrasi")}</span>` : "") +
          `<span class="own">${tt("This map's forecast, not calibrated", "Prakiraan di peta ini, belum dikalibrasi")}</span></div>` +
          `<div class="hk-key">${esc(tt(`Rain in the ${E.hours} hours to each time, in mm. On top, the share of forecasts reaching 10 mm. 50 ECMWF ensemble forecasts, ${E.run} run, one 28 km cell. `,
            `Hujan dalam ${E.hours} jam hingga tiap waktu, dalam mm. Di atas, bagian prakiraan yang mencapai 10 mm. 50 prakiraan ensemble ECMWF, run ${E.run}, satu sel 28 km. `) +
            (cal ? tt("Blue days are adjusted to match satellite rain estimates over June to November 2026; they are not checked against rain gauges.",
              "Hari berwarna biru disesuaikan agar cocok dengan perkiraan hujan satelit Juni sampai November 2026; belum diperiksa terhadap penakar hujan.")
              : tt("Not calibrated and not checked here against observed rain.", "Belum dikalibrasi dan belum kami periksa terhadap hujan teramati.")))}</div>`;
      }

      // The heaviest cell can be at sea, so a place inside the area is asked next.
      if (x && x.towns && x.towns[0]) s.land = x.towns[0];
      const c = Array.isArray(this.countries) ? countryAt(this.countries, s.lon, s.lat) || (s.land && countryAt(this.countries, s.land.lng, s.land.lat)) : null;
      if (this.countries === undefined) this.loadCountries();
      const ag = c && WARNING_AGENCIES[c.a];
      const agency = ag ? `<a href="${ag[1]}" target="_blank" rel="noopener">${esc(ag[0].replace(/^the /, ""))}</a>` : tt("your national weather service", "layanan cuaca nasional Anda");
      html += `<details class="hk-bands"><summary>${tt("How the area is found and followed", "Cara area ditentukan dan diikuti")}</summary><p class="hk-ov">${esc(tt(
        `An area is a group of touching model grid cells (about 28 km) with at least ${RAIN_RATE} mm/h averaged over the ${H} hours before the time shown, at least two cells together. In the tropics (within 23.5° of the equator) each patch stays on its own, and one larger than about 50,000 km² is split around its separate rain cores. Farther from the equator, pieces with no more than one empty cell between them count as one area, and areas over about 150,000 km² are split. Anywhere, rain on the same cold, warm or occluded front or tracked low counts as one area; monsoon and pressure troughs do not group it. These limits are our choice, not a meteorological standard. The outline is the ${RAIN_RATE} mm/h line read between cell centres; size and rain rates come from the rain cells only. To follow it, the area ${H === 3 ? "is matched to the area at the next time step that shares at least a tenth of the larger of the two" : "is shifted by the wind at 850 hPa (about 1.5 km up) and matched to the area it overlaps most at the next time step"}, and the same backwards; a split or a join is noted. This is a simple overlap method on model rain, inspired by satellite storm tracking. ${H === 3 ? "We compared the 3-hour ECMWF IFS areas with satellite rain estimates (GPM IMERG, December 2026, up to 48 hours ahead). Observed rain of 1 mm/h or more lay within 110 km of 87 % of forecast areas, but it would for 75 % by chance, because rain of this strength is common; within 28 km the figures were 64 % and 49 %. An area was linked to one 3 hours later 60 % of the time, and 43 % of the time when that later step came from an unrelated day. The check gave no sign that a track follows how the rain really moves. The areas have not been checked against radar or rain gauges." : "These 6-hour areas have not been checked against satellite, radar or rain gauges, and links over 6-hour steps have not been tested."} A forecast track can change from one model run to the next.`,
        `Sebuah area adalah kumpulan sel grid model yang bersinggungan (sekitar 28 km) dengan hujan minimal ${RAIN_RATE} mm/jam, rata-rata selama ${H} jam sebelum waktu yang ditampilkan, paling sedikit dua sel bersama. Di daerah tropis (dalam 23,5° dari khatulistiwa) tiap gugus berdiri sendiri, dan yang lebih luas dari sekitar 50.000 km² dibagi menurut inti hujannya yang terpisah. Lebih jauh dari khatulistiwa, bagian yang hanya terpisah paling banyak satu sel kosong dihitung sebagai satu area, dan area di atas sekitar 150.000 km² dibagi. Di mana pun, hujan pada front dingin, hangat atau oklusi yang sama, atau pada pusat tekanan rendah yang sama, dihitung sebagai satu area; palung monsun dan palung tekanan tidak menyatukannya. Batas ini pilihan kami, bukan standar meteorologi. Garis batas adalah garis ${RAIN_RATE} mm/jam yang dibaca di antara pusat sel; luas dan laju hujan hanya dihitung dari sel hujan. Untuk mengikutinya, area ${H === 3 ? "dicocokkan dengan area pada langkah waktu berikutnya yang berbagi setidaknya sepersepuluh dari area yang lebih besar di antara keduanya" : "digeser mengikuti angin pada 850 hPa (sekitar 1,5 km) lalu dicocokkan dengan area yang paling banyak tumpang tindih pada langkah waktu berikutnya"}, begitu juga ke belakang; pembelahan atau penggabungan dicatat. Ini metode tumpang tindih sederhana pada hujan model, terinspirasi dari pelacakan badai satelit. ${H === 3 ? "Kami membandingkan area 3 jam ECMWF IFS dengan perkiraan hujan dari satelit (GPM IMERG, Desember 2026, hingga 48 jam ke depan). Hujan 1 mm/jam atau lebih yang teramati ada dalam jarak 110 km dari 87 % area prakiraan, tetapi secara kebetulan pun 75 %, karena hujan sekuat ini sering terjadi; dalam jarak 28 km angkanya 64 % dan 49 %. Sebuah area terkait dengan area 3 jam kemudian pada 60 % kasus, dan pada 43 % kasus ketika langkah berikutnya diambil dari hari yang tidak berhubungan. Uji ini tidak menunjukkan bahwa jejak mengikuti pergerakan hujan yang sebenarnya. Area ini belum diperiksa terhadap radar atau penakar hujan." : "Area 6 jam ini belum diperiksa terhadap satelit, radar atau penakar hujan, dan kaitan pada langkah 6 jam belum diuji."} Jejak prakiraan bisa berubah dari satu run model ke run berikutnya.`))}</p></details>` +
        `<p class="hk-foot">${tt(`Forecast: ECMWF open data (CC BY 4.0), grid of about 28 km, ${esc(this.manifest.run)} run. Place names: OpenStreetMap contributors (ODbL) and Natural Earth.`, `Prakiraan: data terbuka ECMWF (CC BY 4.0), grid sekitar 28 km, run ${esc(this.manifest.run)}. Nama tempat: kontributor OpenStreetMap (ODbL) dan Natural Earth.`)}</p>` +
        (a && x && x.ens ? `<p class="hk-foot">${esc(x.ens.attribution)}</p>` : "") +
        this.paperLinkHTML("synoptic") +
        `<p class="hk-foot">${tt(`<b>Guidance, not a warning.</b> For official heavy rain warnings, see ${agency}.`, `<b>Panduan, bukan peringatan.</b> Untuk peringatan hujan lebat resmi, lihat ${agency}.`)}</p>`;
      return html;
    },
  };
}
