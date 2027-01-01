// Heavy-rain areas on Synoptic overview: found on the forecast's rain at the step nearest the slider, outlined, and,
// when one is clicked, followed back and forward through the run (web/rain-track.js) in the same docked panel as a
// Heat stress area. Methods of the map's App (mixed in by map.js); HeatAreas and RainTrack are page globals.

// 5 mm/h as the mean over the 3 hours before a step (the precip layer is mm per 3 h). Chosen on the live run of
// 1 January 2027: at 10 mm/h the Indonesian region had no area on 42 of 48 steps, at 5 mm/h on 13.
export const RAIN_RATE = 5;
const LEVEL = RAIN_RATE * 3 - 0.01;      // the 8-bit field's nearest value to 15 mm sits a hair under it
const MAX_STEPS = 16;                    // how far a track is walked each way (48 h of IFS, 96 h of AIFS)
const BLUE = "#1f6fd1";
const EMPTY = { type: "FeatureCollection", features: [] };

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
        paint: { "line-color": "#fff", "line-width": 3.2, "line-opacity": 0.85 } });
      map.addLayer({ id: "rain-area-line", type: "line", source: "rain-areas", layout: { "line-join": "round" },
        paint: { "line-color": "#0b2a55", "line-width": 1.4 } });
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
        if (!this.rainOk() || this.meteoOn || this.placeAtPoint(e.point)) return;
        const f = e.features && e.features[0];
        if (f) this.rainSelect(f.id, true);
      });
      document.getElementById("hike-body").addEventListener("click", (e) => {
        if (!this.rainSel) return;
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
        p = this.valueGrid("precip", i).then((A) => {
          const { width: W, height: H } = this.manifest.grid;
          const { lab, areas } = HeatAreas.find(A, A, 0, { W, H, level: LEVEL, splitStep: 6, splitMaxRaise: 60 });
          return { lab, areas, W, H, res: 360 / W, A, index: i };
        });
        p.catch(() => this.rfCache.delete(key));
        this.rfCache.set(key, p);
        while (this.rfCache.size > 4) this.rfCache.delete(this.rfCache.keys().next().value);
      }
      return p;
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
      try { R = await this.rainFind(i); } catch (err) { console.warn("rain areas unavailable", err); return; }
      if (token !== this.rainToken) return;
      this.rainKey = key; this.rainNow = R;
      const fc = HeatAreas.toGeoJSON(R.lab, R.areas, R.W, R.H);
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

    rainSelect(id, pan) {
      const R = this.rainNow, a = R && R.areas[id - 1];
      if (!a) return;
      if (this.hikeSel) this.hikeClose(false);
      if (this.heatSel) this.heatClose(false);
      this.rainSel = { track: new Map([[R.index, { area: a }]]), lon: a.lon, lat: a.lat, done: false };
      const el = document.getElementById("hike");
      el.hidden = false; el.classList.add("heat");
      document.body.classList.add("hike-open");
      if (pan && window.innerWidth <= 700) this.map.easeTo({ center: [a.midLon, a.midLat], offset: [0, -window.innerHeight * 0.2], duration: 600 });
      else if (pan) requestAnimationFrame(() => {
        const map = this.map, c = map.getCanvas(), p = map.project([a.midLon, a.midLat]);
        if (p.x < c.clientWidth * 0.3 || p.x > c.clientWidth * 0.85 || p.y < c.clientHeight * 0.15 || p.y > c.clientHeight * 0.8) map.easeTo({ center: [a.midLon, a.midLat], duration: 600 });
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

    // Walks the chosen area forward and then back, one step at a time, until nothing matches.
    async rainFollow(sel, R0) {
      const last = this.steps.length - 1;
      for (const dir of [1, -1]) {
        let R = R0, id = sel.track.get(R0.index).area.id;
        for (let k = 0; k < MAX_STEPS; k++) {
          const j = R.index + dir;
          if (j < 0 || j > last) break;
          // The wind between the two steps: the mean of both.
          const [to, w0, w1] = await Promise.all([this.rainFind(j), this.rainWind(R.index), this.rainWind(j)]);
          if (this.rainSel !== sel) return;
          const wind = (cells) => { const a = w0(cells), b = w1(cells); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
          const m = RainTrack.step(R, id, to, this.steps[j] - this.steps[R.index], wind, R.W, R.H);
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
      if (el && !this.heatSel) { el.classList.remove("heat"); if (!this.hikeSel) { el.hidden = true; document.body.classList.remove("hike-open"); } }
      this.rainPaintSel();
      if (write) this.writeURL();
    },

    // Places inside the outline, the province or state for a large area, and the highest convective potential.
    async rainPanelData(e, R) {
      const a = e.area, out = {}, shape = this.rainShapes && this.rainShapes.get(a.id);
      const places = await this.searchPlaces().catch(() => []);
      const towns = [];
      for (const p of places) {
        const x = Math.round((p.lng + 180) / R.res), y = Math.round((90 - p.lat) / R.res);
        if (x < 0 || y < 0 || x >= R.W || y >= R.H) continue;
        if (shape ? !HeatAreas.inShape(shape.geometry.coordinates, p.lng, p.lat) : R.lab[y * R.W + x] !== a.id) continue;
        towns.push({ name: p.n, lng: p.lng, lat: p.lat, cls: p.cls || 0, pop: p.pop || 0, rank: p.rank ?? 99,
                     v: R.A[y * R.W + x] / 3, score: p.pop || [0, 1e3, 1e4, 5e4][p.cls || 0] || 0 });
      }
      towns.sort((p, q) => q.score - p.score || p.rank - q.rank || q.v - p.v);
      out.towns = towns;
      const odd = HeatAreas.misleading(places);
      out.titleTowns = towns.filter((t) => !odd(t));
      if (a.km2 >= HeatAreas.REGION_KM2) out.region = await this.heatRegion(a, R, `rain/${R.index}/${a.id}`).catch(() => null);
      if (this.manifest.layers.mucape) {
        const G = await this.valueGrid("mucape", R.index).catch(() => null);
        if (G) out.cape = a.cells.reduce((m, n) => Math.max(m, G[n]), 0);
      }
      if (!Array.isArray(this.countries)) await (this.countries === null ? this.countriesP : this.loadCountries());    // names the weather service for the warning line
      return out;
    },

    async rainPanel() {
      const s = this.rainSel, body = document.getElementById("hike-body");
      if (!s || !body) return;
      this.shareLabel();
      const token = this.rpToken = (this.rpToken || 0) + 1;
      const R = this.rainNow, e = this.rainEntry();
      if (e) { s.lat = e.area.lat; s.lon = e.area.lon; this.writeURL(); }   // the link follows the area
      this.rainPaintSel();
      const put = (x) => {
        const scroll = body.scrollTop, open = !!body.querySelector("details[open]");
        body.innerHTML = this.rainPanelHTML(e, x);
        if (open) { const d = body.querySelector("details"); if (d) d.open = true; }
        body.scrollTop = scroll;
      };
      const key = `${s.lat},${s.lon}/${this.rainKey}/${this.hikeLang}`;
      const cached = s.extra && s.extra.key === key ? s.extra.x : null;
      put(cached);
      if (!e || cached) return;
      const x = await this.rainPanelData(e, R).catch((err) => { console.warn("rain area details unavailable", err); return {}; });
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
      const title = places ? tt(`Around ${places}`, `Sekitar ${places}`) : region || tt(`Heavy rain area at ${ll}`, `Area hujan lebat di ${ll}`);
      const km2 = (v) => num(Math.round(v / 100) * 100);
      const attr = (v) => esc(v).replace(/"/g, "&quot;");
      const drops = Array.from({ length: 22 }, (_, k) => { const px = 12 + k * 18, py = 96 + ((k * 37) % 70); return `<path d="M${px} ${py}l-6 16"/>`; }).join("");
      const scene = `<svg class="hk-scene" viewBox="0 0 400 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true">` +
        `<path d="M262 70a26 26 0 0 1 4-52 36 36 0 0 1 66-4 28 28 0 0 1 14 56z" fill="${BLUE}" opacity=".3"/>` +
        `<g stroke="${BLUE}" stroke-width="3" stroke-linecap="round" opacity=".35">${drops}</g></svg>`;
      let html = `<div class="hk-hero" style="--c:${BLUE};--t:${BLUE}2e" data-slug="rain" data-model="ECMWF ${H === 3 ? "IFS" : "AIFS"}" ` +
        `data-explain="${attr(tt(`Heavy rain area: ${RAIN_RATE} mm/h or more, averaged over the ${H} hours before the time shown, on the model's grid of about 28 km.`, `Area hujan lebat: ${RAIN_RATE} mm/jam atau lebih, rata-rata selama ${H} jam sebelum waktu yang ditampilkan, pada grid model sekitar 28 km.`))}" ` +
        `data-days-head="${tt("THE AREA THROUGH TIME", "PERJALANAN AREA INI")}" ` +
        `data-invite="${tt("Follow the rain near you on the map at klimatikal.com", "Ikuti hujan di sekitar Anda di peta klimatikal.com")}">` +
        `${scene}<div class="hk-eyebrow">${tt("Heavy rain area", "Area hujan lebat")}</div><h2>${esc(title)}</h2>` +
        (places && region ? `<div class="hk-sub">${esc(region)}</div>` : "") +
        `<div class="hk-sub">${a ? `${tt("About", "Luas sekitar")} ${km2(a.km2)} km², ${tt("heaviest at", "paling lebat di")} ${num(Math.abs(a.lat), 1)}°${a.lat < 0 ? (id ? "LS" : "S") : (id ? "LU" : "N")} ${num(Math.abs(a.lon), 1)}°${a.lon < 0 ? (id ? "BB" : "W") : (id ? "BT" : "E")}` : ll}</div>` +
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
        if (x && x.cape !== undefined) tiles.push(tile(tt("Convective potential", "Potensi konvektif"), `${num(Math.round(x.cape / 10) * 10)} J/kg`, tt("highest CAPE", "CAPE tertinggi")));
        html += `<h3>${tt("In this area now", "Di area ini saat ini")}</h3><div class="hk-grid">${tiles.join("")}</div>`;
      }

      // The track: where it went, what happened to it, and each step as a button.
      if (keys.length) {
        const first = s.track.get(keys[0]).area, end = s.track.get(keys[keys.length - 1]).area;
        const hours = this.steps[keys[keys.length - 1]] - this.steps[keys[0]];
        let text;
        if (keys.length === 1) {
          text = s.done ? tt("It is found at this one time step only.", "Area ini hanya ditemukan pada satu langkah waktu.") : tt("Following the area…", "Mengikuti area…");
        } else {
          const l = RainTrack.leg([first.midLon, first.midLat], [end.midLon, end.midLat]);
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
          if (t.merges) events.push(tt(`${when(k)}: ${t.merges} areas join`, `${when(k)}: ${t.merges} area bergabung`));
          if (t.splits) events.push(tt(`${when(k)}: splits into ${t.splits} areas, the largest overlap is followed`, `${when(k)}: terbelah menjadi ${t.splits} area, bagian dengan tumpang tindih terbesar diikuti`));
        }
        const chips = keys.map((k) => {
          const t = s.track.get(k), on = k === this.rainNow.index;
          return `<button type="button" class="hk-d${on ? " now" : ""}" style="--c:${t.area.peak / 3 >= 10 ? "#7fb0ea" : "#c4dcf7"}" data-t="${this.rainTime(k).getTime()}" aria-pressed="${on}" aria-label="${tt("Show", "Tampilkan")} ${esc(when(k))}"><span>${esc(when(k))}</span><small>${num(t.area.peak / 3, 1)} ${unit}</small></button>`;
        }).join("");
        html += `<h3>${tt("The area through time", "Perjalanan area ini")}</h3><p class="hk-text">${esc(text)}</p><div class="hk-days">${chips}</div>` +
          `<div class="hk-key">${esc(tt("Peak rain rate at each time step; tap one to go there. The dashed line on the map joins the middle of the area at each step.", "Laju hujan puncak di tiap langkah waktu; ketuk untuk menuju waktu itu. Garis putus-putus di peta menghubungkan titik tengah area di tiap langkah."))}</div>` +
          (events.length ? `<p class="hk-text">${events.slice(0, 6).map(esc).join("<br>")}</p>` : "");
      }

      if (a && x) {
        const towns = x.towns || [];
        html += `<h3>${tt("Places in this area", "Tempat di area ini")}</h3>` + (towns.length
          ? `<ul class="hk-towns">${towns.slice(0, 10).map((t) => `<li><span>${esc(t.name)}</span><b style="--c:${BLUE}">${num(t.v, 1)}</b></li>`).join("")}</ul>` +
            `<div class="hk-key">${esc(tt(`${towns.length > 10 ? `The 10 largest of ${towns.length} places. ` : ""}Model rain rate in mm/h for the 28 km cell around each place.`, `${towns.length > 10 ? `10 tempat terbesar dari ${towns.length}. ` : ""}Laju hujan model dalam mm/jam untuk sel 28 km di sekitar tiap tempat.`))}</div>`
          : `<p class="hk-text">${tt("No town or village in our place list falls inside this area.", "Tidak ada kota atau desa dalam daftar tempat kami yang berada di area ini.")}</p>`);
      }

      // The heaviest cell can be at sea, so a place inside the area is asked next.
      if (x && x.towns && x.towns[0]) s.land = x.towns[0];
      const c = Array.isArray(this.countries) ? countryAt(this.countries, s.lon, s.lat) || (s.land && countryAt(this.countries, s.land.lng, s.land.lat)) : null;
      if (this.countries === undefined) this.loadCountries();
      const ag = c && WARNING_AGENCIES[c.a];
      const agency = ag ? `<a href="${ag[1]}" target="_blank" rel="noopener">${esc(ag[0].replace(/^the /, ""))}</a>` : tt("your national weather service", "layanan cuaca nasional Anda");
      html += `<details class="hk-bands"><summary>${tt("How the area is found and followed", "Cara area ditentukan dan diikuti")}</summary><p class="hk-ov">${esc(tt(
        `An area is a group of touching model grid cells (about 28 km) with at least ${RAIN_RATE} mm/h averaged over the ${H} hours before the time shown, at least two cells together. To follow it, each area is shifted by the wind at 850 hPa (about 1.5 km up) and matched to the area it overlaps most at the next time step, and the same backwards; a split or a join is noted. This is a simple overlap method on model rain, inspired by satellite storm tracking but not checked against radar, satellite or rain gauges. A forecast track can change from one model run to the next.`,
        `Sebuah area adalah kumpulan sel grid model yang bersinggungan (sekitar 28 km) dengan hujan minimal ${RAIN_RATE} mm/jam, rata-rata selama ${H} jam sebelum waktu yang ditampilkan, paling sedikit dua sel bersama. Untuk mengikutinya, setiap area digeser mengikuti angin pada 850 hPa (sekitar 1,5 km) lalu dicocokkan dengan area yang paling banyak tumpang tindih pada langkah waktu berikutnya, begitu juga ke belakang; pembelahan atau penggabungan dicatat. Ini metode tumpang tindih sederhana pada hujan model, terinspirasi dari pelacakan badai satelit, tetapi belum diperiksa terhadap radar, satelit atau penakar hujan. Jejak prakiraan bisa berubah dari satu run model ke run berikutnya.`))}</p></details>` +
        `<p class="hk-foot">${tt(`Forecast: ECMWF open data (CC BY 4.0), grid of about 28 km, ${esc(this.manifest.run)} run. Place names: OpenStreetMap contributors (ODbL) and Natural Earth.`, `Prakiraan: data terbuka ECMWF (CC BY 4.0), grid sekitar 28 km, run ${esc(this.manifest.run)}. Nama tempat: kontributor OpenStreetMap (ODbL) dan Natural Earth.`)}</p>` +
        `<p class="hk-foot">${tt(`<b>Guidance, not a warning.</b> For official heavy rain warnings, see ${agency}.`, `<b>Panduan, bukan peringatan.</b> Untuk peringatan hujan lebat resmi, lihat ${agency}.`)}</p>`;
      return html;
    },
  };
}
