// Fronts and low-pressure centres on Synoptic overview, in the same docked panel as a rain area: click a front, a
// trough or a low to open it, and a rain area's panel names what is near it. Fronts come one file per step with no
// identity from step to step, so the panel keeps the nearest line of the same kind; lows are tracked by the pipeline.
// Methods of the map's App (mixed in by map.js); HeatAreas and RainTrack are page globals.

export const NEAR_FRONT_KM = 200, NEAR_LOW_KM = 500;
const FOLLOW_KM = 600;
const EMPTY = { type: "FeatureCollection", features: [] };
const COLOUR = { c: "#1b4fd8", w: "#d8231b", o: "#7a2fb5", m: "#334155", p: "#334155", low: "#8a3a2a" };

// [name, what it does] by feature type, English and Indonesian.
export const FRONT_TEXT = {
  c: { en: ["Cold front", "Colder air pushes in under warmer air. Expect a band of showers or storms and gusts, then a drop in temperature and clearer air behind."],
       id: ["Front dingin", "Udara yang lebih dingin menyusup di bawah udara yang lebih hangat. Bisa ada deret hujan atau badai dan angin kencang, lalu suhu turun dan udara lebih cerah di belakangnya."] },
  w: { en: ["Warm front", "Warmer air rises over colder air. Cloud thickens and lowers with steady rain ahead of it, then milder, more humid air behind."],
       id: ["Front hangat", "Udara yang lebih hangat naik di atas udara yang lebih dingin. Awan menebal dan merendah dengan hujan merata di depannya, lalu udara lebih hangat dan lembap di belakangnya."] },
  o: { en: ["Occluded front", "A cold front has caught up with a warm front and lifted the warm air off the ground. Cloud and rain, often near a deep low, and cooler after."],
       id: ["Front oklusi", "Front dingin telah menyusul front hangat dan mengangkat udara hangat dari permukaan. Ada awan dan hujan, sering di dekat pusat tekanan rendah yang dalam, lalu lebih sejuk."] },
  m: { en: ["Monsoon trough", "The line where westerly winds on the equator side meet easterlies. Cloud and heavy showers gather along it, and tropical cyclones often form on it."],
       id: ["Palung monsun", "Garis pertemuan angin baratan di sisi ekuator dengan angin timuran. Awan dan hujan lebat berkumpul di sepanjangnya, dan siklon tropis sering terbentuk di sana."] },
  p: { en: ["Pressure trough", "An elongated band of low pressure. Winds turn and converge along it, so expect cloud, showers and a change in wind direction as it passes."],
       id: ["Palung tekanan", "Jalur memanjang bertekanan rendah. Angin berbelok dan berkumpul di sepanjangnya, sehingga bisa ada awan, hujan dan perubahan arah angin saat melintas."] },
};

export const linesOf = (fc) => (fc && fc.features ? fc.features : []).flatMap((f) => (f.geometry.type === "LineString" ? [[f.properties.t, f.geometry.coordinates]]
  : f.geometry.type === "MultiLineString" ? f.geometry.coordinates.map((c) => [f.properties.t, c]) : []));

export function frontMethods({ localTzName, escapeHTML }) {
  return {
    loadFronts(step) {
      this.frontCache = this.frontCache || new Map();
      const key = `${this.runPrefix}/${step}`;
      if (!this.manifest.fronts) return Promise.resolve(EMPTY);
      if (!this.frontCache.has(key)) {
        this.frontCache.set(key, fetch(`${this.runPrefix}/fronts/f${String(step).padStart(3, "0")}.json`)
          .then((r) => (r.ok ? r.json() : EMPTY)).catch(() => EMPTY));
        if (this.frontCache.size > 16) this.frontCache.delete(this.frontCache.keys().next().value);
      }
      return this.frontCache.get(key);
    },

    loadLows() {
      if (!this.manifest.lows) return Promise.resolve(null);
      if (!this.lowsP || this.lowsP.prefix !== this.runPrefix) {
        const prefix = this.runPrefix;
        const p = fetch(`${prefix}/lows.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
          .then(async (data) => { this.lows = { prefix, data, names: data ? await this.matchStormNames(data) : {} }; return this.lows; });
        this.lowsP = { prefix, p };
      }
      return this.lowsP.p;
    },

    // The lows that exist at a step: [{ id, lon, lat, hpa, min, minStep, name, track }].
    lowsAt(lows, step) {
      const out = [];
      for (const t of (lows && lows.data ? lows.data.tracks : [])) {
        const now = t.pts.filter((p) => p[0] <= step).pop();
        if (!now || step - now[0] > 3 || t.pts[t.pts.length - 1][0] < step) continue;
        const nm = (lows.names || {})[t.id];
        out.push({ id: t.id, lon: now[1], lat: now[2], hpa: Math.round(now[3]), min: Math.round(t.min_hpa), minStep: t.min_step, name: nm ? nm.name : "", track: t.pts });
      }
      return out;
    },

    // What is near a rain area at its step: each front kind within 200 km (0 when it crosses the outline) and each low
    // within 500 km, nearest first. Distances are from the area's grid cells.
    async frontsNear(area, R) {
      const step = this.steps[R.index], [fc, lows] = await Promise.all([this.loadFronts(step), this.loadLows()]);
      const cells = area.cells.map((n) => [(n % R.W) * R.res - 180, 90 - Math.floor(n / R.W) * R.res]);
      const shape = this.rainShapes && this.rainShapes.get(area.id);
      const box = cells.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [180, 90, -180, -90]);
      const kinds = new Map();
      for (const [t, line] of linesOf(fc)) {
        const close = line.filter((p) => p[1] > box[1] - 3 && p[1] < box[3] + 3 && p[0] > box[0] - 6 && p[0] < box[2] + 6);
        if (!close.length) continue;
        const inside = shape && close.find((p) => HeatAreas.inShape(shape.geometry.coordinates, p[0], p[1]));
        const g = inside ? { km: 0, at: inside } : RainTrack.gap(close, cells);
        if (g.km <= NEAR_FRONT_KM && (!kinds.has(t) || g.km < kinds.get(t).km)) kinds.set(t, { t, km: g.km, at: g.at });
      }
      const near = this.lowsAt(lows, step).map((l) => ({ ...l, km: RainTrack.gap([[l.lon, l.lat]], cells).km }))
        .filter((l) => l.km <= NEAR_LOW_KM).sort((a, b) => a.km - b.km).slice(0, 3);
      return { fronts: [...kinds.values()].sort((a, b) => a.km - b.km), lows: near };
    },

    // The section of the rain panel.
    frontSectionHTML(n) {
      if (!n || !this.manifest.fronts) return "";
      const id = this.hikeLang === "id", tt = (en, ind) => (id ? ind : en), esc = escapeHTML, loc = id ? "id-ID" : "en-GB";
      const km = (v) => (Math.round(v / 10) * 10).toLocaleString(loc);
      let html = `<h3>${tt("Fronts and lows nearby", "Front dan tekanan rendah di sekitar")}</h3>`;
      if (!n.fronts.length && !n.lows.length) {
        return html + `<p class="hk-text">${esc(tt(`No detected front or trough within ${NEAR_FRONT_KM} km and no low-pressure centre within ${NEAR_LOW_KM} km of this area now.`,
          `Tidak ada front atau palung terdeteksi dalam ${NEAR_FRONT_KM} km dan tidak ada pusat tekanan rendah dalam ${NEAR_LOW_KM} km dari area ini saat ini.`))}</p>`;
      }
      for (const f of n.fronts) {
        const [name, text] = FRONT_TEXT[f.t][id ? "id" : "en"];
        const where = f.km === 0 ? tt("crosses this area", "melintasi area ini") : tt(`about ${km(f.km)} km away`, `sekitar ${km(f.km)} km dari area`);
        html += `<p class="hk-text"><b>${esc(name)}</b>, ${esc(where)}. ${esc(text)}</p>` +
          `<div class="hk-days"><button type="button" class="hk-d" style="--c:#dbe4f5" data-front="${f.t},${f.at[0]},${f.at[1]}"><span>${esc(tt("Open", "Buka"))}</span><small>${esc(name)}</small></button></div>`;
      }
      if (n.lows.length) {
        html += `<div class="hk-days">${n.lows.map((l) => `<button type="button" class="hk-d" style="--c:#f3d9c9" data-low="${l.id}"><span>${esc(l.name || tt("Low", "Tekanan rendah"))} ${l.hpa} hPa</span><small>${km(l.km)} km</small></button>`).join("")}</div>`;
      }
      return html + `<div class="hk-key">${esc(tt("Detected from the model's own fields, so approximate. Being near a front or a low does not show that it causes this rain.",
        "Terdeteksi dari medan model sendiri, jadi perkiraan. Dekat dengan front atau tekanan rendah tidak membuktikan bahwa itu penyebab hujan ini."))}</div>`;
    },

    // A front or low under a screen point, so a rain area below it does not take the click. Lows win over fronts.
    frontAt(point) {
      const layers = ["lows-pt", "lows-lbl", "contour-extrema", "fronts-hit"].filter((l) => this.map.getLayer(l));
      const hits = (layers.length ? this.map.queryRenderedFeatures(point, { layers }) : [])
        .filter((f) => f.layer.id !== "contour-extrema" || f.properties.k === "L");
      return hits.find((f) => f.layer.id !== "fronts-hit") || hits[0] || null;
    },

    // From a button in a rain panel.
    frontOpenFrom(data) {
      if (data.low !== undefined) { this.frontSelect({ kind: "low", id: Number(data.low) }); return; }
      const [t, lon, lat] = data.front.split(",");
      this.frontSelect({ kind: "front", t, lon: +lon, lat: +lat });
    },

    frontSelect(sel) {
      if (this.rainSel) this.rainClose(false);
      if (this.hikeSel) this.hikeClose(false);
      if (this.heatSel) this.heatClose(false);
      this.frontSel = sel;
      if (this.lowTip) this.lowTip.remove();
      if (this.frontTip) this.frontTip.remove();
      const el = document.getElementById("hike");
      el.hidden = false; el.classList.add("heat", "front");
      document.body.classList.add("hike-open");
      for (const b of ["hike-share", "hike-copy"]) { const e = document.getElementById(b); if (e) e.style.display = "none"; }
      document.getElementById("hike-body").scrollTop = 0;
      this.writeURL();
      this.frontPanel();
    },

    frontClose() {
      if (!this.frontSel) return;
      this.frontSel = null;
      this.fpToken = (this.fpToken || 0) + 1;
      const el = document.getElementById("hike");
      if (el) { el.classList.remove("front"); if (!this.rainSel && !this.heatSel && !this.hikeSel) { el.classList.remove("heat"); el.hidden = true; document.body.classList.remove("hike-open"); } }
      for (const b of ["hike-share", "hike-copy"]) { const e = document.getElementById(b); if (e) e.style.display = ""; }
      const src = this.map && this.map.getSource("front-sel");
      if (src) src.setData(EMPTY);
    },

    // Called as the time or the preset changes.
    updateFrontPanel() {
      if (!this.frontSel) return;
      if (this.preset !== "synoptic") { this.frontClose(); return; }
      const key = `${this.manifest.run}/${Math.round(this.stepIndex)}/${this.hikeLang}`;
      if (key !== this.frontPanelKey) this.frontPanel();
    },

    async frontPanel() {
      const s = this.frontSel, body = document.getElementById("hike-body");
      if (!s || !body) return;
      const token = this.fpToken = (this.fpToken || 0) + 1;
      const i = Math.round(this.stepIndex), step = this.steps[i];
      this.frontPanelKey = `${this.manifest.run}/${i}/${this.hikeLang}`;
      const [fc, lows, R] = await Promise.all([this.loadFronts(step), this.loadLows(), this.rainFind(i).catch(() => null)]);
      if (token !== this.fpToken || this.frontSel !== s) return;
      const scroll = body.scrollTop;
      body.innerHTML = this.frontPanelHTML(s, i, fc, lows, R);
      body.scrollTop = scroll;
    },

    frontPanelHTML(s, i, fc, lows, R) {
      const id = this.hikeLang === "id", tt = (en, ind) => (id ? ind : en), esc = escapeHTML, loc = id ? "id-ID" : "en-GB";
      const zone = this.useUTC ? "UTC" : undefined, hm = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
      const fmt = (d, o) => d.toLocaleString(loc, { timeZone: zone, ...o });
      const num = (v, d = 0) => v.toLocaleString(loc, { maximumFractionDigits: d, minimumFractionDigits: d });
      const when = (k) => { const t = this.rainTime(k); return `${fmt(t, { weekday: "short" })} ${fmt(t, hm)}`; };
      const now = this.rainTime(i);
      const stamp = `${fmt(now, { weekday: "short", day: "numeric", month: "short" })}, ${fmt(now, hm)} ${this.useUTC ? "UTC" : localTzName(now)}`;
      const ll = (lon, lat) => `${num(Math.abs(lat), 1)}°${lat < 0 ? (id ? "LS" : "S") : (id ? "LU" : "N")} ${num(Math.abs(((lon + 540) % 360) - 180), 1)}°${((lon + 540) % 360) - 180 < 0 ? (id ? "BB" : "W") : (id ? "BT" : "E")}`;
      const km = (v) => num(Math.round(v / 10) * 10);
      const src = this.map.getSource("front-sel");
      let eyebrow, title, sub = "", colour, mean = "", points = [], extra = "";

      if (s.kind === "front") {
        const [name, text] = FRONT_TEXT[s.t][id ? "id" : "en"];
        let best = null;
        for (const [t, line] of linesOf(fc)) {
          if (t !== s.t) continue;
          const g = RainTrack.gap(line, [[s.lon, s.lat]]);
          if (g.km <= FOLLOW_KM && (!best || g.km < best.km)) best = { ...g, line };
        }
        if (src) src.setData(best ? { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: best.line } } : EMPTY);
        eyebrow = tt("Weather front", "Front cuaca"); title = name; colour = COLOUR[s.t];
        if (best) { s.lon = best.at[0]; s.lat = best.at[1]; points = best.line; sub = tt(`Near ${ll(s.lon, s.lat)}`, `Di sekitar ${ll(s.lon, s.lat)}`); mean = text; }
        else mean = tt(`No ${name.toLowerCase()} is detected near this spot at this time. Move the time back to see it.`, `Tidak ada ${name.toLowerCase()} yang terdeteksi di dekat titik ini pada waktu ini. Geser waktu kembali untuk melihatnya.`);
        const near = this.lowsAt(lows, this.steps[i]).map((l) => ({ ...l, km: points.length ? RainTrack.gap(points, [[l.lon, l.lat]]).km : Infinity }))
          .filter((l) => l.km <= NEAR_LOW_KM).sort((a, b) => a.km - b.km).slice(0, 3);
        if (near.length) extra += `<h3>${tt("Lows near this line", "Tekanan rendah di dekat garis ini")}</h3><div class="hk-days">${near.map((l) => `<button type="button" class="hk-d" style="--c:#f3d9c9" data-low="${l.id}"><span>${esc(l.name || tt("Low", "Tekanan rendah"))} ${l.hpa} hPa</span><small>${km(l.km)} km</small></button>`).join("")}</div>`;
      } else {
        if (src) src.setData(EMPTY);
        if (s.id === null) {                             // from an L on the map: its tracked low, if one is close
          const t = this.lowsAt(lows, this.steps[i]).map((l) => ({ ...l, km: RainTrack.gap([[l.lon, l.lat]], [[s.lon, s.lat]]).km }))
            .sort((a, b) => a.km - b.km)[0];
          if (t && t.km <= 300 && i === s.step) s.id = t.id;
        }
        const track = lows && lows.data ? lows.data.tracks.find((t) => t.id === s.id) : null;
        const here = s.id !== null ? this.lowsAt(lows, this.steps[i]).find((l) => l.id === s.id)
          : i === s.step ? { lon: s.lon, lat: s.lat, hpa: s.hpa } : null;
        const nm = lows && lows.names ? lows.names[s.id] : null;
        eyebrow = tt("Low-pressure centre", "Pusat tekanan rendah"); colour = COLOUR.low;
        title = nm ? tt(`Storm ${nm.name}`, `Badai ${nm.name}`) : here ? tt(`Low, ${here.hpa} hPa`, `Tekanan rendah, ${here.hpa} hPa`) : tt("Low", "Tekanan rendah");
        if (here) {
          points = [[here.lon, here.lat]];
          sub = `${ll(here.lon, here.lat)}, ${here.hpa} hPa`;
          mean = nm ? tt(`Named by ${nm.by || "the weather services"}; the track is the model's own low.`, `Dinamai oleh ${nm.by || "layanan cuaca"}; jejaknya adalah pusat tekanan rendah dari model.`)
            : tt("Air converges towards a low and rises, which favours cloud and rain around it. This is the model's own low, not a named storm.", "Udara berkumpul menuju tekanan rendah lalu naik, sehingga mendukung awan dan hujan di sekitarnya. Ini pusat tekanan rendah dari model, bukan badai bernama.");
        } else {
          mean = s.id === null ? tt("This low is marked only at the time you clicked it and is not followed. Click an L on the map again.", "Tekanan rendah ini hanya ditandai pada waktu Anda mengkliknya dan tidak diikuti. Klik lagi sebuah L di peta.")
            : tt("This low is not present at this time. Choose a time below.", "Tekanan rendah ini tidak ada pada waktu ini. Pilih waktu di bawah.");
        }
        if (track) {
          const chips = track.pts.map(([step, , , hpa]) => {
            const k = this.steps.indexOf(step);
            if (k < 0) return "";
            return `<button type="button" class="hk-d${k === i ? " now" : ""}" style="--c:#f3d9c9" data-t="${this.rainTime(k).getTime()}" aria-pressed="${k === i}" aria-label="${tt("Show", "Tampilkan")} ${esc(when(k))}"><span>${esc(when(k))}</span><small>${Math.round(hpa)} hPa</small></button>`;
          }).join("");
          const deep = this.steps.indexOf(track.min_step);
          extra += `<h3>${tt("The low through time", "Perjalanan tekanan rendah")}</h3>` +
            (deep >= 0 ? `<p class="hk-text">${esc(tt(`Deepest ${Math.round(track.min_hpa)} hPa, ${when(deep)}.`, `Terdalam ${Math.round(track.min_hpa)} hPa, ${when(deep)}.`))}</p>` : "") +
            `<div class="hk-days">${chips}</div>`;
        }
        if (here) {
          const near = [];
          for (const [t, line] of linesOf(fc)) {
            const g = RainTrack.gap(line, points);
            if (g.km <= NEAR_LOW_KM) near.push({ t, ...g });
          }
          near.sort((a, b) => a.km - b.km);
          const once = near.filter((f, k) => near.findIndex((g) => g.t === f.t) === k);   // one button per kind: the nearest
          near.length = 0; near.push(...once);
          if (near.length) extra += `<h3>${tt("Fronts and troughs around it", "Front dan palung di sekitarnya")}</h3><div class="hk-days">${near.slice(0, 4).map((f) => `<button type="button" class="hk-d" style="--c:#dbe4f5" data-front="${f.t},${f.at[0]},${f.at[1]}"><span>${esc(FRONT_TEXT[f.t][id ? "id" : "en"][0])}</span><small>${km(f.km)} km</small></button>`).join("")}</div>`;
        }
      }

      if (points.length && R) {
        const limit = s.kind === "front" ? NEAR_FRONT_KM : NEAR_LOW_KM;
        const rain = R.areas.map((a) => {
          if (!points.some((p) => Math.abs(p[1] - a.midLat) < 25 && Math.abs(((p[0] - a.midLon + 540) % 360) - 180) < 40)) return null;
          const g = RainTrack.gap(points, a.cells.map((n) => [(n % R.W) * R.res - 180, 90 - Math.floor(n / R.W) * R.res]));
          return g.km <= limit ? { a, km: g.km } : null;
        }).filter(Boolean).sort((p, q) => q.a.km2 - p.a.km2).slice(0, 6);
        extra += `<h3>${tt("Rain systems near it", "Sistem hujan di dekatnya")}</h3>` + (rain.length
          ? `<div class="hk-days">${rain.map(({ a }) => `<button type="button" class="hk-d" style="--c:#c4dcf7" data-rain="${a.id}"><span>${esc(ll(a.midLon, a.midLat))}</span><small>${num(a.peak / 3, 1)} ${tt("mm/h", "mm/jam")}</small></button>`).join("")}</div>`
          : `<p class="hk-text">${esc(tt(`No rain system of 1 mm/h or more within ${limit} km at this time.`, `Tidak ada sistem hujan 1 mm/jam atau lebih dalam ${limit} km pada waktu ini.`))}</p>`);
      }

      return `<div class="hk-hero" style="--c:${colour};--t:${colour}2e"><div class="hk-eyebrow">${eyebrow}</div><h2>${esc(title)}</h2>` +
        (sub ? `<div class="hk-sub">${esc(sub)}</div>` : "") + `<div class="hk-when">${esc(stamp)}</div><p class="hk-mean">${esc(mean)}</p>` +
        `<p class="hk-note">${esc(tt("Guidance from a forecast model, not a warning.", "Panduan dari model prakiraan, bukan peringatan."))}</p></div>` + extra +
        `<p class="hk-foot">${tt(`Detected from ECMWF open data (CC BY 4.0), ${esc(this.manifest.run)} run, so approximate; not a weather-office analysis.`, `Terdeteksi dari data terbuka ECMWF (CC BY 4.0), run ${esc(this.manifest.run)}, jadi perkiraan; bukan analisis kantor cuaca.`)}</p>`;
    },
  };
}
