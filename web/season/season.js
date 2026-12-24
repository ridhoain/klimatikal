/* Seasonal outlook, version 0 (preview). Java kabupaten and kota coloured by the rank of a month's rainfall
   against the same calendar month in 1991 to 2020 (CHIRPS v3). Reads the files written by
   klimatikal/cases/publish_regions.py (schema klimatikal-climate-regions/1). No inline script, no
   innerHTML: every string reaches the page through textContent. */
(() => {
  "use strict";

  const params = new URLSearchParams(location.search);
  const BASE = (params.get("data") || "/data/season/java-rain/v1/").replace(/\/?$/, "/");

  // ------------------------------------------------------------------ text
  // English is ours; Indonesian is a draft that still needs a native review.
  const T = {
    en: {
      navWeather: "Weather map", navAnalysis: "Analysis", pAgri: "Agriculture", pExtreme: "Extreme rain", soon: "soon",
      pExtremeTip: "Needs the daily rainfall record, which is not available yet",
      goalAgri: "Is this month wetter or drier than usual for this district?",
      previewTitle: "Preview.", previewText: "Observed rainfall from CHIRPS v3 (UCSB Climate Hazards Center), Java only. Not a forecast, not a risk score. The seasonal forecast (ECMWF SEAS5) is coming.",
      loading: "Loading rainfall data…", keyTitle: "Compared with the same month in 1991 to 2020",
      keyNote: "Colours show how many of the 30 baseline years were drier. 0 or 100 means outside all 30. It is not a return period.",
      figSeries: "Share of baseline years each month was wetter than (0 = driest, 100 = wettest)",
      figClim: "Usual rain by calendar month, 1991 to 2020 (bar = mean, line = 10th to 90th percentile)",
      sources: "Sources and limitations", methodsLink: "Methods and data",
      c0: "10 or below: among the driest", c1: "25 or below: drier than usual", c2: "Between 25 and 75: near usual",
      c3: "75 or above: wetter than usual", c4: "90 or above: among the wettest", noData: "No data for this month", few: "Dashed outline: 2 grid cells or fewer",
      noDataMonth: "No data (a dekad is missing in the source)", total: "Rain in the month", usual: "Usual (1991 to 2020 mean)", diff: "Difference", rank: "Rank",
      viewLabel: "Unit", viewGrid: "Grid cells", viewDistrict: "Districts",
      viewGridTip: "Each square is one CHIRPS cell (0.05 degrees, about 5.5 km) with its own value",
      viewDistrictTip: "The mean of the cells inside each kabupaten or kota",
      cellTitle: (lon, lat) => `Grid cell ${Math.abs(lon).toFixed(3)}°${lon >= 0 ? "E" : "W"} ${Math.abs(lat).toFixed(3)}°${lat >= 0 ? "N" : "S"}`,
      cellSub: "CHIRPS v3 · 0.05° · about 5.5 km", covers: "This cell covers", coversOutside: "Outside the district boundaries (sea or other land)",
      coverNote: "Shares are approximate (a 10 by 10 sample of points in the cell, whole percent).", searchPh: "Search a district, kecamatan or place", tipGrid: "Coordinate grid", roTitle: "Value under the pointer", roHint: "Point at the map (or tap it) to read a value.", roRank: "Wetter than", roOf: (m) => `of baseline ${m}s`, roDistrict: "District", roUsual: "usual", tipLabels: "Place names", keyLo: "Drier", keyHi: "Wetter", searchNone: "Nothing found on Java", typeCity: "Place", typeKecamatan: "Kecamatan", kecTitle: "Kecamatan in this cell", kecMore: (n) => `and ${n} more`, kecSource: "Kecamatan", gridKeyNote: "Each square is one 0.05° CHIRPS cell. A rank of 0 or 100 means outside all 30 baseline years.",
      hoverMostly: "mostly", dlMonthCsvGrid: "This month, all grid cells (CSV)", dlMonthGeoGrid: "This month, all grid cells (GeoJSON)", dlCellCsv: "this cell, all months (CSV)", dlPickCell: "Select a cell on the map for its full series",
      download: "Download", dlMonthCsv: "This month, all districts (CSV)", dlMonthGeo: "This month, all districts (GeoJSON)", dlRegionCsv: "all months (CSV)",
      dlNone: "No data for this month", dlNoteLine: "Files carry the source, the baseline and the rank definition. Boundaries are simplified.", dlPick: "Select a region on the map for its full series",
      mm: "mm", close: "Close", failTitle: "The rainfall data could not be loaded.", failHint: "Check the data address, or try again later.",
      fewWarn: (n) => `This region is only ${n} grid cell${n === 1 ? "" : "s"} wide (about 5 km each). The value describes ${n === 1 ? "that cell" : "those cells"}, not the whole district.`,
      rankText: (r, mon) => r <= 0 ? `Drier than every one of the 30 baseline ${mon}s (outside the range of 1991 to 2020).`
        : r >= 100 ? `Wetter than every one of the 30 baseline ${mon}s (outside the range of 1991 to 2020).`
        : `Wetter than about ${Math.round(r)} % of the 30 baseline ${mon}s (1991 to 2020).`,
      noValue: "No value for this region in this month.", province: "Province", kabupaten: "Kabupaten", kota: "Kota",
      cells: (n) => `${n} grid cell${n === 1 ? "" : "s"}`, runLabel: "Run", boundaries: "Boundaries", rainfall: "Rainfall",
    },
    id: {
      navWeather: "Peta cuaca", navAnalysis: "Analisis", pAgri: "Pertanian", pExtreme: "Hujan ekstrem", soon: "segera",
      pExtremeTip: "Butuh data hujan harian, yang belum tersedia",
      goalAgri: "Apakah bulan ini lebih basah atau lebih kering dari biasanya di wilayah ini?",
      previewTitle: "Pratinjau.", previewText: "Hujan teramati dari CHIRPS v3 (UCSB Climate Hazards Center), hanya Jawa. Bukan prakiraan, bukan skor risiko. Prakiraan musiman (ECMWF SEAS5) segera hadir.",
      loading: "Memuat data hujan…", keyTitle: "Dibandingkan bulan yang sama pada 1991 sampai 2020",
      keyNote: "Warna menunjukkan berapa dari 30 tahun acuan yang lebih kering. 0 atau 100 berarti di luar semua 30 tahun. Bukan periode ulang.",
      figSeries: "Persen tahun acuan yang lebih kering dari tiap bulan (0 = terkering, 100 = terbasah)",
      figClim: "Hujan biasa menurut bulan kalender, 1991 sampai 2020 (batang = rerata, garis = persentil ke-10 sampai ke-90)",
      sources: "Sumber dan keterbatasan", methodsLink: "Metode dan data",
      c0: "10 atau kurang: termasuk yang terkering", c1: "25 atau kurang: lebih kering dari biasanya", c2: "Antara 25 dan 75: mendekati biasanya",
      c3: "75 atau lebih: lebih basah dari biasanya", c4: "90 atau lebih: termasuk yang terbasah", noData: "Tidak ada data bulan ini", few: "Garis putus-putus: 2 sel grid atau kurang",
      noDataMonth: "Tidak ada data (ada dekade yang hilang di sumber)", total: "Hujan dalam bulan itu", usual: "Biasanya (rerata 1991 sampai 2020)", diff: "Selisih", rank: "Peringkat",
      viewLabel: "Satuan", viewGrid: "Sel grid", viewDistrict: "Wilayah",
      viewGridTip: "Tiap kotak adalah satu sel CHIRPS (0,05 derajat, sekitar 5,5 km) dengan nilainya sendiri",
      viewDistrictTip: "Rerata sel-sel di dalam tiap kabupaten atau kota",
      cellTitle: (lon, lat) => `Sel grid ${Math.abs(lon).toFixed(3)}° ${lon >= 0 ? "BT" : "BB"} ${Math.abs(lat).toFixed(3)}° ${lat >= 0 ? "LU" : "LS"}`,
      cellSub: "CHIRPS v3 · 0,05° · sekitar 5,5 km", covers: "Sel ini mencakup", coversOutside: "Di luar batas wilayah (laut atau daratan lain)",
      coverNote: "Persentase perkiraan (contoh 10 kali 10 titik dalam sel, dibulatkan ke persen).", searchPh: "Cari kabupaten, kecamatan atau tempat", tipGrid: "Garis koordinat", roTitle: "Nilai di bawah penunjuk", roHint: "Arahkan penunjuk ke peta (atau ketuk) untuk membaca nilai.", roRank: "Lebih basah dari", roOf: (m) => `dari ${m} acuan`, roDistrict: "Wilayah", roUsual: "biasanya", tipLabels: "Nama tempat", keyLo: "Lebih kering", keyHi: "Lebih basah", searchNone: "Tidak ditemukan di Jawa", typeCity: "Tempat", typeKecamatan: "Kecamatan", kecTitle: "Kecamatan dalam sel ini", kecMore: (n) => `dan ${n} lainnya`, kecSource: "Kecamatan", gridKeyNote: "Tiap kotak adalah satu sel CHIRPS 0,05°. Peringkat 0 atau 100 berarti di luar semua 30 tahun acuan.",
      hoverMostly: "terutama", dlMonthCsvGrid: "Bulan ini, semua sel grid (CSV)", dlMonthGeoGrid: "Bulan ini, semua sel grid (GeoJSON)", dlCellCsv: "sel ini, semua bulan (CSV)", dlPickCell: "Pilih sel di peta untuk deret lengkapnya",
      download: "Unduh", dlMonthCsv: "Bulan ini, semua wilayah (CSV)", dlMonthGeo: "Bulan ini, semua wilayah (GeoJSON)", dlRegionCsv: "semua bulan (CSV)",
      dlNone: "Tidak ada data bulan ini", dlNoteLine: "Berkas memuat sumber, periode acuan, dan definisi peringkat. Batas wilayah disederhanakan.", dlPick: "Pilih wilayah di peta untuk deret lengkapnya",
      mm: "mm", close: "Tutup", failTitle: "Data hujan tidak dapat dimuat.", failHint: "Periksa alamat data, atau coba lagi nanti.",
      fewWarn: (n) => `Wilayah ini hanya selebar ${n} sel grid (sekitar 5 km tiap sel). Nilainya menggambarkan ${n === 1 ? "sel itu" : "sel-sel itu"}, bukan seluruh wilayah.`,
      rankText: (r, mon) => r <= 0 ? `Lebih kering dari semua 30 ${mon} acuan (di luar rentang 1991 sampai 2020).`
        : r >= 100 ? `Lebih basah dari semua 30 ${mon} acuan (di luar rentang 1991 sampai 2020).`
        : `Lebih basah dari sekitar ${Math.round(r)} % dari 30 ${mon} acuan (1991 sampai 2020).`,
      noValue: "Tidak ada nilai untuk wilayah ini pada bulan ini.", province: "Provinsi", kabupaten: "Kabupaten", kota: "Kota",
      cells: (n) => `${n} sel grid`, runLabel: "Proses", boundaries: "Batas wilayah", rainfall: "Hujan",
    },
  };
  const MONTHS = {
    en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
    id: ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"],
  };
  let lang = "en";
  try { const l = localStorage.getItem("kl-lang"); if (l === "id" || l === "en") lang = l; else if ((navigator.language || "").toLowerCase().startsWith("id")) lang = "id"; } catch (e) { /* storage blocked */ }
  const t = (k) => T[lang][k];

  // ------------------------------------------------------------------ rank classes
  // Edges are ours (not a published scale). Symmetric: 10, 25 | 75, 90. Colours: a brown to teal diverging scale.
  const COLORS = ["#8c510a", "#d8b365", "#e6e6e6", "#7fb6e0", "#0a4a9e"];
  const NODATA = "#3b4256";
  const cls = (r) => (r == null ? -1 : r <= 10 ? 0 : r <= 25 ? 1 : r >= 90 ? 4 : r >= 75 ? 3 : 2);

  // ------------------------------------------------------------------ state
  let man = null, map = null, span = [], monthData = new Map(), idx = new Map();
  let boundsData = null;
  let cur = null, sel = null, regionCache = new Map();
  // grid view: cells manifest, district overlaps, month files and series bands, all loaded when first needed
  let labelsOn = true, gridOn = false;
  let view = "grid", cman = null, cover = null, kec = null, shape = null, selCell = null, paintToken = 0;
  const cmonth = new Map(), cband = new Map(), cellAt = new Map();
  const hasMonth = (m) => man.months.includes(m);
  const $ = (id) => document.getElementById(id);
  const el = (tag, props, ...kids) => {
    const n = document.createElement(tag);
    Object.assign(n, props || {});
    for (const k of kids) n.append(k);
    return n;
  };
  const svg = (tag, attrs, text) => {
    const n = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
    if (text != null) n.textContent = text;
    return n;
  };
  const num = (v, nd = 0) => (v == null ? "–" : v.toLocaleString(lang === "id" ? "id-ID" : "en-GB", { minimumFractionDigits: nd, maximumFractionDigits: nd }));
  const signed = (v) => (v == null ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + num(Math.abs(v), 0));
  const monthName = (m) => `${MONTHS[lang][+m.slice(5) - 1]} ${m.slice(0, 4)}`;

  async function getJSON(path) {
    const r = await fetch(BASE + path);
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return r.json();
  }

  // ------------------------------------------------------------------ boot
  async function boot() {
    applyLang();
    try {
      const hash = new URLSearchParams(location.hash.slice(1));
      if (hash.get("v") === "district") view = "district";
      labelsOn = hash.get("l") !== "0";
      gridOn = hash.get("g") === "1";
      let bounds;
      [man, cman, bounds, cover] = await Promise.all([getJSON("manifest.json"), getJSON("cells/manifest.json"), getJSON("boundaries.json"), getJSON("cells/cover.json")]);
      if (man.schema !== "klimatikal-climate-regions/1" || cman.schema !== "klimatikal-climate-cells/1") throw new Error("unknown schema");
      if (man.months.join() !== cman.months.join()) throw new Error("the district and cell files cover different months");
      man.regions.forEach((r, i) => idx.set(r.code, i));
      shape = cman.shape ? await getJSON(`cells/${cman.shape.file}`).catch(() => null) : null;
      kec = cman.kecamatan ? await getJSON(`cells/${cman.kecamatan.file}`).catch(() => null) : null;
      cman.lon.forEach((x, i) => cellAt.set(`${x.toFixed(3)}_${cman.lat[i].toFixed(3)}`, i));
      // the slider walks every month between first and latest, including the empty ones
      for (let y = +man.first.slice(0, 4), m = +man.first.slice(5); ; ) {
        const key = `${y}-${String(m).padStart(2, "0")}`;
        span.push(key);
        if (key === man.latest) break;
        if (++m === 13) { m = 1; y++; }
      }
      cur = span.includes(hash.get("m")) ? hash.get("m") : man.latest;
      boundsData = bounds;
      await (view === "grid" ? ensureCellMonth(cur) : ensureDistrictMonths());
      buildTime();
      wireMenu();
      wireViews();
      wireSearch();
      buildKey();
      startMap(bounds);
    } catch (e) {
      $("boot").hidden = true;
      const f = $("fail");
      f.hidden = false;
      f.replaceChildren(el("strong", { textContent: t("failTitle") }), el("p", { textContent: `${t("failHint")} (${e.message})` }));
    }
  }

  async function ensureCellMonth(m) {
    if (!hasMonth(m) || cmonth.has(m)) return;
    cmonth.set(m, await getJSON(`cells/months/${m}.json`));
  }
  let districtMonthsLoaded = false;
  async function ensureDistrictMonths() {
    if (districtMonthsLoaded) return;
    const all = await Promise.all(man.months.map((m) => getJSON(`months/${m}.json`)));
    all.forEach((d) => monthData.set(d.month, d));
    districtMonthsLoaded = true;
  }
  async function cellSeries(i) {
    const b = Math.floor(i / cman.band);
    if (!cband.has(b)) cband.set(b, await getJSON(`cells/series/${b}.json`));
    const f = cband.get(b), o = i - f.start;
    return { months: f.months, total: f.total[o], anom: f.anom[o], rank: f.rank[o], clim: { mean: f.clim.mean[o], p10: f.clim.p10[o], p90: f.clim.p90[o] } };
  }

  function cellGeoJSON() {
    const h = cman.cell_size_deg / 2;
    return { type: "FeatureCollection", features: cman.lon.map((x, i) => {
      const y = cman.lat[i];
      // edge cells are cut to the land outline (shape.json); inland cells stay squares
      const land = shape && shape.clip[i];
      return { type: "Feature", id: i, properties: {}, geometry: land ? { type: "MultiPolygon", coordinates: land.map((r) => [r]) }
        : { type: "Polygon", coordinates: [[[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h], [x - h, y - h]]] } };
    }) };
  }
  const CLS_EXPR = ["match", ["feature-state", "cls"], 0, COLORS[0], 1, COLORS[1], 2, COLORS[2], 3, COLORS[3], 4, COLORS[4], NODATA];

  function startMap(bounds) {
    const hash = new URLSearchParams(location.hash.slice(1));
    map = new maplibregl.Map({
      container: "map", center: [110.2, -7.3], zoom: 6, minZoom: 4.5, maxZoom: 11, dragRotate: false,
      style: { version: 8, sources: {}, glyphs: `${location.origin}/geo/fonts/{fontstack}/{range}.pbf`, layers: [{ id: "bg", type: "background", paint: { "background-color": "#0b1020" } }] },
      attributionControl: { compact: false, customAttribution: "Rainfall: CHIRPS v3 (CHC/UCSB). Boundaries: BPS, WFP, OCHA ROAP via geoBoundaries (CC BY 3.0 IGO)" },
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(toolsControl(), "top-right");
    map.touchZoomRotate.disableRotation();
    const mob = innerWidth <= 700;
    map.fitBounds([[104.4, -8.95], [116.3, -5.4]], { padding: { top: mob ? 190 : 150, bottom: mob ? 110 : 150, left: 20, right: 20 }, animate: false });
    map.on("movestart", (e) => { if (e.originalEvent) moved = true; });
    map.on("load", () => {
      map.addSource("cells", { type: "geojson", data: cellGeoJSON() });
      map.addSource("regions", { type: "geojson", data: bounds, promoteId: "code" });
      map.addLayer({ id: "cell-fill", type: "fill", source: "cells", paint: { "fill-color": CLS_EXPR, "fill-opacity": 1, "fill-antialias": false } });
      map.addLayer({ id: "fill", type: "fill", source: "regions", paint: { "fill-color": CLS_EXPR, "fill-opacity": 0.92 } });
      map.addLayer({ id: "edge", type: "line", source: "regions", paint: { "line-color": "#0b1020", "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.4, 9, 1.2], "line-opacity": 0.8 } });
      map.addLayer({ id: "few", type: "line", source: "regions", paint: {
        "line-color": "#ffffff", "line-width": 1.2, "line-dasharray": [2, 2],
        "line-opacity": ["case", ["==", ["feature-state", "few"], true], 0.85, 0] } });
      map.addLayer({ id: "sel", type: "line", source: "regions", paint: {
        "line-color": "#ffd23f", "line-width": 2.5, "line-opacity": ["case", ["==", ["feature-state", "sel"], true], 1, 0] } });
      map.addLayer({ id: "cell-sel", type: "line", source: "cells", paint: {
        "line-color": "#ffd23f", "line-width": 2.5, "line-opacity": ["case", ["==", ["feature-state", "sel"], true], 1, 0] } });
      addLabels();
      for (const r of man.regions) map.setFeatureState({ source: "regions", id: r.code }, { few: r.few_cells });
      applyView();
      paintMonth();
      $("boot").hidden = true;
      wireMap();
      if (view === "grid" && hash.get("c") && cellAt.has(hash.get("c"))) selectCell(cellAt.get(hash.get("c")));
      else if (view === "district" && hash.get("r") && idx.has(hash.get("r"))) select(hash.get("r"), false);
    });
  }

  // Place names: Natural Earth cities (public domain, the weather map's own file, same origin) on Java, and in the district
  // view the district names at the middle of each district's bounding box. Fonts are the bundled Open Sans Semibold.
  const TXT = { "text-font": ["Open Sans Semibold"], "text-allow-overlap": false, "text-padding": 3 };
  const HALO = { "text-color": "#eef2fb", "text-halo-color": "rgba(11,16,32,.95)", "text-halo-width": 1.6 };
  function bboxOf(geom) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    const walk = (c) => { if (typeof c[0] === "number") { x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0]); y0 = Math.min(y0, c[1]); y1 = Math.max(y1, c[1]); } else c.forEach(walk); };
    walk(geom.coordinates);
    return [[x0, y0], [x1, y1]];
  }
  let cityList = [];
  async function loadCities() {
    if (!loadCities.p) loadCities.p = fetch("/geo/labels-cities.json").then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then((fc) => fc.features.filter((f) => { const [x, y] = f.geometry.coordinates; return x > 104.3 && x < 116.4 && y > -9.1 && y < -5.3; }))
      .then((list) => (cityList = list))
      .catch(() => []);
    return loadCities.p;
  }
  // Coordinate grid: lines every 1 degree, every 0.5 from zoom 7.5 and every 0.25 from zoom 9.5, with the value written along each line.
  function graticule() {
    const feats = [], fmt = (v, pos, neg) => `${+Math.abs(v).toFixed(2)}°${v >= 0 ? pos : neg}`;
    const level = (v) => (Number.isInteger(v) ? 1 : Number.isInteger(v * 2) ? 2 : 3);
    for (let lon = 104; lon <= 117.001; lon += 0.25) feats.push({ type: "Feature", properties: { m: level(lon), t: fmt(lon, "E", "W") }, geometry: { type: "LineString", coordinates: [[lon, -10], [lon, -4.5]] } });
    for (let lat = -10; lat <= -4.499; lat += 0.25) feats.push({ type: "Feature", properties: { m: level(lat), t: fmt(lat, "N", "S") }, geometry: { type: "LineString", coordinates: [[104, lat], [117, lat]] } });
    return { type: "FeatureCollection", features: feats };
  }
  const GRID_FILTER = ["<=", ["get", "m"], ["step", ["zoom"], 1, 7.5, 2, 9.5, 3]];
  function toolsControl() {
    const box = el("div", { className: "maplibregl-ctrl maplibregl-ctrl-group" });
    const mk = (id, content, on, fn) => {
      const b = el("button", { type: "button", className: "tool", id });
      if (typeof content === "string") b.textContent = content; else b.innerHTML = content.svg;
      b.setAttribute("aria-pressed", String(on()));
      b.addEventListener("click", () => { fn(); b.setAttribute("aria-pressed", String(on())); applyOverlays(); writeHash(); });
      return b;
    };
    box.append(
      mk("tool-grid", { svg: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M5.5 1.5v13M10.5 1.5v13M1.5 5.5h13M1.5 10.5h13"/></svg>' }, () => gridOn, () => { gridOn = !gridOn; }),
      mk("tool-labels", "Aa", () => labelsOn, () => { labelsOn = !labelsOn; }));
    return { onAdd() { return box; }, onRemove() { box.remove(); } };
  }
  function refreshTools() {
    const g = $("tool-grid"), l = $("tool-labels");
    if (g) { g.title = t("tipGrid"); g.setAttribute("aria-label", t("tipGrid")); }
    if (l) { l.title = t("tipLabels"); l.setAttribute("aria-label", t("tipLabels")); }
  }
  function applyOverlays() {
    if (!map || !map.getLayer("city-label")) return;
    const vis = (id, on) => map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    vis("city-label", labelsOn); vis("district-label", labelsOn && view === "district");
    vis("grid-lines", gridOn); vis("grid-labels", gridOn);
  }
  function addLabels() {
    map.addSource("graticule", { type: "geojson", data: graticule() });
    map.addLayer({ id: "grid-lines", type: "line", source: "graticule", filter: GRID_FILTER, paint: { "line-color": "#c9d3ec", "line-opacity": ["case", ["==", ["get", "m"], 1], 0.35, 0.2], "line-width": 0.7 } });
    map.addLayer({ id: "grid-labels", type: "symbol", source: "graticule", filter: GRID_FILTER, minzoom: 5.5,
      layout: { ...TXT, "symbol-placement": "line", "text-field": ["get", "t"], "text-size": 10, "text-letter-spacing": 0.04, "symbol-spacing": 320, "text-padding": 6 },
      paint: { "text-color": "#aab6d6", "text-halo-color": "rgba(11,16,32,.9)", "text-halo-width": 1.4 } });
    map.addSource("cities", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addSource("district-names", { type: "geojson", data: { type: "FeatureCollection", features: boundsData.features.map((f) => {
      const [[x0, y0], [x1, y1]] = bboxOf(f.geometry);
      return { type: "Feature", properties: { n: f.properties.name }, geometry: { type: "Point", coordinates: [(x0 + x1) / 2, (y0 + y1) / 2] } };
    }) } });
    map.addLayer({ id: "district-label", type: "symbol", source: "district-names", minzoom: 7.2, layout: { ...TXT, "text-field": ["get", "n"], "text-size": 10 },
      paint: { ...HALO, "text-color": "#cfd8ee" } });
    map.addLayer({ id: "city-label", type: "symbol", source: "cities", filter: ["<=", ["get", "mz"], ["+", ["zoom"], 0.5]],
      layout: { ...TXT, "text-field": ["get", "n"], "text-size": ["interpolate", ["linear"], ["zoom"], 5, 10, 9, 13], "text-anchor": "top", "text-offset": [0, 0.3],
        "symbol-sort-key": ["-", 0, ["get", "pop"]] }, paint: HALO });
    loadCities().then((f) => map.getSource("cities").setData({ type: "FeatureCollection", features: f }));
    applyOverlays();
  }

  // Layers and controls follow the chosen unit. In the grid view the district lines stay as thin orientation lines.
  function applyView() {
    const grid = view === "grid", vis = (id, on) => map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    vis("cell-fill", grid); vis("cell-sel", grid); vis("fill", !grid); vis("few", !grid); vis("sel", !grid);
    map.setPaintProperty("edge", "line-color", grid ? "#ffffff" : "#0b1020");
    map.setPaintProperty("edge", "line-opacity", grid ? 0.35 : 0.8);
    map.setPaintProperty("edge", "line-width", grid ? ["interpolate", ["linear"], ["zoom"], 5, 0.3, 9, 0.9] : ["interpolate", ["linear"], ["zoom"], 5, 0.4, 9, 1.2]);
    applyOverlays();
    document.querySelectorAll("#views button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === view)));
    document.querySelectorAll("#views button").forEach((b) => b.classList.toggle("on", b.dataset.view === view));
  }

  // ---------------------------------------------------------------- search
  // Districts (119), kecamatan (from cover_kec.json, with a centre point) and Natural Earth cities on Java. Names only,
  // folded to lower case without accents; "kabupaten", "kota" and "kab." are ignored. Nothing is sent anywhere.
  const fold = (x) => x.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\b(kabupaten|kota|kab\.?)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
  let searchItems = null;
  async function searchIndex() {
    if (searchItems) return searchItems;
    const items = [];
    boundsData.features.forEach((f) => { const r = man.regions[idx.get(f.properties.code)]; items.push({ type: "district", name: distName(r.code), sub: r.province, key: fold(r.name), code: r.code, bbox: bboxOf(f.geometry), rank: 0 }); });
    if (kec) Object.entries(kec.names).forEach(([code, [name, d, lon, lat]]) => items.push({ type: "kecamatan", name, sub: `${t("typeKecamatan")} · ${distName(d)}`, key: fold(name), code, district: d, lon, lat, rank: 1 }));
    (await loadCities()).forEach((f) => items.push({ type: "city", name: f.properties.n, sub: t("typeCity"), key: fold(f.properties.n), lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], rank: 2, pop: f.properties.pop || 0 }));
    return (searchItems = items);
  }
  function searchFor(items, q) {
    const k = fold(q);
    if (!k) return [];
    const hit = [];
    for (const it of items) {
      const at = it.key.indexOf(k);
      if (at < 0) continue;
      const score = it.key === k ? 0 : at === 0 ? 1 : it.key[at - 1] === " " ? 2 : 3;
      hit.push({ it, score });
    }
    hit.sort((a, b) => a.score - b.score || a.it.rank - b.it.rank || (b.it.pop || 0) - (a.it.pop || 0) || a.it.name.localeCompare(b.it.name));
    return hit.slice(0, 8).map((h) => h.it);
  }
  const cellIdAt = (lon, lat) => `${(Math.round((lon - 0.025) / 0.05) * 0.05 + 0.025).toFixed(3)}_${(Math.round((lat - 0.025) / 0.05) * 0.05 + 0.025).toFixed(3)}`;
  function goTo(it) {
    moved = true;
    const grid = view === "grid";
    if (it.type === "district") {
      if (!grid) select(it.code);
      map.fitBounds(it.bbox, { padding: { top: 150, bottom: 130, left: 40, right: innerWidth > 700 ? 440 : 40 }, maxZoom: 10, duration: 600 });
      return;
    }
    if (grid) { const c = cellIdAt(it.lon, it.lat); if (cellAt.has(c)) selectCell(cellAt.get(c)); }
    else if (it.type === "kecamatan") select(it.district);
    map.flyTo({ center: [it.lon, it.lat], zoom: Math.max(map.getZoom(), 9.5), duration: 700 });
  }
  function wireSearch() {
    const input = $("search-in"), list = $("search-list");
    let shown = [], active = -1;
    const close = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); active = -1; input.removeAttribute("aria-activedescendant"); };
    const mark = () => { [...list.children].forEach((li, i) => { li.classList.toggle("on", i === active); li.setAttribute("aria-selected", String(i === active)); }); if (active >= 0) input.setAttribute("aria-activedescendant", `sr-${active}`); };
    const choose = (it) => { close(); input.value = it.name; input.blur(); goTo(it); };
    const render = async () => {
      const q = input.value;
      if (!fold(q)) { close(); return; }
      shown = searchFor(await searchIndex(), q);
      if (input.value !== q) return;
      list.replaceChildren(...(shown.length ? shown.map((it, i) => { const li = el("li", { role: "option", id: `sr-${i}` }, el("span", { textContent: it.name }), el("small", { textContent: it.sub })); li.addEventListener("mousedown", (e) => { e.preventDefault(); choose(it); }); return li; })
        : [el("li", { className: "none", textContent: t("searchNone") })]));
      list.hidden = false; input.setAttribute("aria-expanded", "true"); active = shown.length ? 0 : -1; mark();
    };
    input.addEventListener("input", render);
    input.addEventListener("focus", () => { searchIndex(); if (input.value) render(); });
    input.addEventListener("blur", close);
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { if (!shown.length) return; e.preventDefault(); active = (active + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length; mark(); }
      else if (e.key === "Enter" && active >= 0) { e.preventDefault(); choose(shown[active]); }
      else if (e.key === "Escape" && !list.hidden) { e.stopPropagation(); close(); }
    });
  }

  function wireViews() {
    document.querySelectorAll("#views button").forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.view === view) return;
      view = b.dataset.view;
      if (map && (sel || selCell != null)) closeSide();
      if (map) applyView();
      buildKey();
      if (map) paintMonth(); else writeHash();
    }));
  }

  // ------------------------------------------------------------------ month
  async function paintMonth() {
    const token = ++paintToken, m = cur;
    const lab = $("time-label");
    lab.replaceChildren(el("strong", { textContent: monthName(m) }));
    if (!hasMonth(m)) lab.append(" · ", el("span", { className: "nodata", textContent: t("noDataMonth") }));
    $("slider").value = String(span.indexOf(m));
    $("prev").disabled = span.indexOf(m) === 0;
    $("next").disabled = span.indexOf(m) === span.length - 1;
    writeHash();
    try { await (view === "grid" ? ensureCellMonth(m) : ensureDistrictMonths()); } catch (e) { /* a missing file leaves the map grey */ }
    if (token !== paintToken) return;                                   // the visitor has moved on
    if (view === "grid") {
      const d = cmonth.get(m);
      for (let i = 0; i < cman.count; i++) map.setFeatureState({ source: "cells", id: i }, { cls: d ? cls(d.rank[i]) : -1 });
      if (hasMonth(span[span.indexOf(m) + 1] || "")) ensureCellMonth(span[span.indexOf(m) + 1]).catch(() => {});
    } else {
      const d = monthData.get(m);
      man.regions.forEach((r, i) => map.setFeatureState({ source: "regions", id: r.code }, { cls: d ? cls(d.rank[i]) : -1 }));
    }
    if (sel || selCell != null) renderSide();
  }

  function buildTime() {
    const s = $("slider");
    s.max = String(span.length - 1);
    s.addEventListener("input", () => { cur = span[+s.value]; paintMonth(); });
    $("prev").addEventListener("click", () => step(-1));
    $("next").addEventListener("click", () => step(1));
    $("gaps").replaceChildren(...span.map((m) => el("i", { className: hasMonth(m) ? "" : "miss", title: monthName(m) })));
  }
  function step(dlt) { const i = span.indexOf(cur) + dlt; if (i >= 0 && i < span.length) { cur = span[i]; paintMonth(); } }

  // ------------------------------------------------------------------ key
  function buildKey() {
    const bar = $("key-bar");
    const sw = (c, text, cls) => { const x = el("span", { className: `sw ${cls || ""}`, title: text, role: "listitem" }); x.setAttribute("aria-label", text); if (c) x.style.background = c; return x; };
    bar.replaceChildren(
      ...[0, 1, 2, 3, 4].map((c) => sw(COLORS[c], t("c" + c))),
      sw(NODATA, t("noData"), "nodata"), ...(view === "district" ? [sw(null, t("few"), "dash")] : []));
    $("key-lo").textContent = t("keyLo");
    $("key-hi").textContent = t("keyHi");
    $("key").title = `${t("keyTitle")}. ${view === "grid" ? t("gridKeyNote") : t("keyNote")}`;
  }

  // ------------------------------------------------------------------ map events
  // "Semarang" is both a kabupaten and a city: the kabupaten gets its word, the city already has "Kota".
  const distName = (code) => { const r = man.regions[idx.get(code)]; return r.kind === "kabupaten" ? `${t("kabupaten")} ${r.name}` : r.name; };
  function topCover(i) {
    const c = cover.cover[i][0];
    return c ? distName(c[0]) : null;
  }
  // The readout box sits at the top right of the map and follows the pointer: rain, anomaly, rank, pointer position, nearest city and district.
  let held = null;                                                     // the last reading, redrawn when the language changes
  const fmtLL = (lon, lat) => `${num(Math.abs(lat), 3)}° ${lat < 0 ? "S" : "N"}, ${num(Math.abs(lon), 3)}° ${lon < 0 ? "W" : "E"}`;
  function readout(info) {
    const box = $("hover");
    box.classList.toggle("empty", !info);
    if (!info) { box.replaceChildren(el("p", { className: "ro-hint", textContent: t("roHint") })); return; }
    const { total, usual, anom, rank, district, lon, lat } = info;
    const row = (k, v) => [el("dt", { textContent: k }), el("dd", { textContent: v })];
    const big = total == null ? t("noData") : `${num(total, 0)} ${t("mm")}`;
    box.replaceChildren(
      el("div", { className: "ro-big" }, el("b", { textContent: big }), el("span", { textContent: total == null ? "" : `${t("roUsual")} ${num(usual, 0)} ${t("mm")}` })),
      el("div", { className: "ro-ll", textContent: fmtLL(lon, lat) }),
      el("dl", {}, ...row(t("diff"), anom == null ? "–" : `${signed(anom)} ${t("mm")}`), ...row(t("roRank"), rank == null ? "–" : `${num(rank, 0)} % ${t("roOf")(MONTHS[lang][+cur.slice(5) - 1])}`),
        ...row(t("roDistrict"), district || "–")));
  }
  function wireMap() {
    const show = (info) => { held = info; readout(info); };
    const onRegion = (e) => {
      const f = e.features && e.features[0];
      if (!f) return;
      map.getCanvas().style.cursor = "pointer";
      const code = f.id, i = idx.get(code), d = monthData.get(cur), r = man.regions[i];
      show({ total: d ? d.total[i] : null, usual: d ? d.usual[i] : null, anom: d ? d.anom[i] : null, rank: d ? d.rank[i] : null, district: distName(code), lon: e.lngLat.lng, lat: e.lngLat.lat });
    };
    const onCell = (e) => {
      const f = e.features && e.features[0];
      if (!f) return;
      map.getCanvas().style.cursor = "pointer";
      const i = f.id, d = cmonth.get(cur), top = topCover(i);
      show({ total: d ? d.total[i] : null, usual: d ? d.usual[i] : null, anom: d ? d.anom[i] : null, rank: d ? d.rank[i] : null, district: top, lon: e.lngLat.lng, lat: e.lngLat.lat });
    };
    map.on("mousemove", "fill", onRegion); map.on("click", "fill", onRegion);          // a tap on a touch screen reads the value too
    map.on("mousemove", "cell-fill", onCell); map.on("click", "cell-fill", onCell);
    for (const layer of ["fill", "cell-fill"]) map.on("mouseleave", layer, () => { map.getCanvas().style.cursor = ""; });
    readout(null);
    map.on("click", "fill", (e) => { const f = e.features && e.features[0]; if (f) select(f.id, true); });
    map.on("click", "cell-fill", (e) => { const f = e.features && e.features[0]; if (f != null) selectCell(f.id); });
  }

  // ------------------------------------------------------------------ side panel
  // Keeps Java in the part of the screen the side panel leaves free. Until the visitor has moved the map the
  // view is refitted; after that only the centre shifts, so a zoomed-in view is never thrown away.
  const JAVA = [[104.4, -8.95], [116.3, -5.4]];
  let moved = false;
  function setPad(open) {
    const mobile = innerWidth <= 700;
    const top = mobile ? 190 : 150, bottom = mobile ? (open ? Math.round(innerHeight * 0.46) + 20 : 110) : 150;
    const right = !mobile && open ? 430 : 20;
    if (!moved) map.fitBounds(JAVA, { padding: { top, bottom, left: 20, right }, duration: 300, maxZoom: 7.5 });
    else map.easeTo({ padding: { top: mobile ? 190 : 0, left: 0, right: !mobile && open ? 420 : 0, bottom: mobile ? (open ? Math.round(innerHeight * 0.46) + 90 : 90) : 0 }, duration: 300 });
  }

  function openSide() {
    const wasOpen = document.body.classList.contains("has-side");
    document.body.classList.add("has-side");
    $("side").hidden = false;
    if (!wasOpen) setPad(true);
  }
  function clearSelection() {
    if (sel) map.setFeatureState({ source: "regions", id: sel }, { sel: false });
    if (selCell != null) map.setFeatureState({ source: "cells", id: selCell }, { sel: false });
    sel = null; selCell = null;
  }

  async function select(code) {
    clearSelection();
    sel = code;
    map.setFeatureState({ source: "regions", id: code }, { sel: true });
    openSide();
    if (!regionCache.has(code)) {
      try { regionCache.set(code, await getJSON(`regions/${code}.json`)); } catch (e) { regionCache.set(code, null); }
    }
    if (sel === code) renderSide();
    writeHash();
  }

  const cellSeriesCache = new Map();
  async function selectCell(i) {
    clearSelection();
    selCell = i;
    map.setFeatureState({ source: "cells", id: i }, { sel: true });
    openSide();
    renderSide();
    if (!cellSeriesCache.has(i)) {
      try { cellSeriesCache.set(i, await cellSeries(i)); } catch (e) { cellSeriesCache.set(i, null); }
    }
    if (selCell === i) renderSide();
    writeHash();
  }

  function closeSide() {
    clearSelection();
    $("side").hidden = true;
    document.body.classList.remove("has-side");
    setPad(false);
    writeHash();
  }

  const cellId = (i) => `${cman.lon[i].toFixed(3)}_${cman.lat[i].toFixed(3)}`;

  function renderSide() {
    const grid = selCell != null;
    const i = grid ? selCell : idx.get(sel), r = grid ? null : man.regions[i];
    const d = grid ? cmonth.get(cur) : monthData.get(cur), rf = grid ? cellSeriesCache.get(i) : regionCache.get(sel);
    const mi = +cur.slice(5) - 1;
    $("r-name").textContent = grid ? t("cellTitle")(cman.lon[i], cman.lat[i]) : r.name;
    $("r-sub").textContent = grid ? t("cellSub") : `${t(r.kind)} · ${r.province} · ${t("cells")(r.cells)}`;
    const few = $("r-few");
    few.hidden = grid || !r.few_cells;
    few.textContent = !grid && r.few_cells ? t("fewWarn")(r.cells) : "";
    const cv = $("r-cover");
    cv.hidden = !grid;
    if (grid) {
      const rows = cover.cover[i].map(([c, p]) => el("li", {}, el("span", { textContent: distName(c) }), el("b", { textContent: `${p} %` })));
      if (cover.outside[i] > 0) rows.push(el("li", { className: "out" }, el("span", { textContent: t("coversOutside") }), el("b", { textContent: `${cover.outside[i]} %` })));
      const kids = [el("h3", { textContent: t("covers") }), el("ul", {}, ...rows)];
      if (kec) {
        const KMAX = 8, all = kec.cover[i], shown = all.slice(0, KMAX);
        const krows = shown.map(([c, p]) => el("li", {}, el("span", {}, kec.names[c][0], el("small", { textContent: ` · ${distName(kec.names[c][1])}` })), el("b", { textContent: `${p} %` })));
        if (all.length > KMAX) krows.push(el("li", { className: "out" }, el("span", { textContent: t("kecMore")(all.length - KMAX) }), el("b", { textContent: `${all.slice(KMAX).reduce((a, [, p]) => a + p, 0)} %` })));
        if (all.length) kids.push(el("h3", { textContent: t("kecTitle") }), el("ul", { className: "kec" }, ...krows));
      }
      cv.replaceChildren(...kids, el("p", { className: "note", textContent: t("coverNote") }));
    }
    $("r-month").textContent = monthName(cur);
    const total = d ? d.total[i] : null, anom = d ? d.anom[i] : null, rank = d ? d.rank[i] : null;
    const usual = grid ? (d ? d.usual[i] : null) : (rf ? rf.clim.mean[mi] : null);
    const rows = [[t("total"), total == null ? "–" : `${num(total, 0)} ${t("mm")}`], [t("usual"), usual == null ? "–" : `${num(usual, 0)} ${t("mm")}`],
      [t("diff"), anom == null ? "–" : `${signed(anom)} ${t("mm")}`]];
    $("r-facts").replaceChildren(...rows.flatMap(([k, v]) => [el("dt", { textContent: k }), el("dd", { textContent: v })]));
    $("r-rank").textContent = rank == null ? t("noValue") : t("rankText")(rank, MONTHS[lang][mi]);
    drawSeries(rf);
    drawClim(rf, mi, total);
    drawSources();
  }

  function drawSeries(rf) {
    const box = $("r-series");
    if (!rf) { box.replaceChildren(); return; }
    const W = 360, H = 70, n = span.length, bw = W / n;
    const s = svg("svg", { viewBox: `0 0 ${W} ${H + 14}`, width: "100%", role: "img", "aria-label": t("figSeries") });
    s.append(svg("line", { x1: 0, x2: W, y1: H / 2, y2: H / 2, stroke: "#39425c", "stroke-dasharray": "2 3" }));
    rf.months.forEach((m, k) => {
      const rk = rf.rank[k];
      if (rk == null) return;
      const x = span.indexOf(m) * bw, h = Math.max(1.5, rk / 100 * H);
      s.append(svg("rect", { x: x + 0.3, y: H - h, width: Math.max(1, bw - 0.6), height: h, fill: COLORS[cls(rk)], opacity: m === cur ? 1 : 0.75 }));
    });
    const cx = span.indexOf(cur) * bw + bw / 2;
    s.append(svg("line", { x1: cx, x2: cx, y1: 0, y2: H, stroke: "#ffd23f", "stroke-width": 1.2 }));
    s.append(svg("text", { x: 0, y: H + 11 }, span[0].slice(0, 4)), svg("text", { x: W, y: H + 11, "text-anchor": "end" }, span[span.length - 1].slice(0, 4)));
    box.replaceChildren(s);
  }

  function drawClim(rf, mi, total) {
    const box = $("r-clim");
    if (!rf) { box.replaceChildren(); return; }
    const W = 360, H = 80, c = rf.clim, top = Math.max(...c.p90, total || 0, 1) * 1.05, bw = W / 12;
    const y = (v) => H - (v / top) * H;
    const s = svg("svg", { viewBox: `0 0 ${W} ${H + 14}`, width: "100%", role: "img", "aria-label": t("figClim") });
    c.mean.forEach((v, k) => {
      if (v == null) return;
      s.append(svg("rect", { x: k * bw + 3, y: y(v), width: bw - 6, height: H - y(v), fill: k === mi ? "#4f6fb0" : "#33405f" }));
      s.append(svg("line", { x1: k * bw + bw / 2, x2: k * bw + bw / 2, y1: y(c.p90[k]), y2: y(c.p10[k]), stroke: "#9aa6c4", "stroke-width": 1.2 }));
      s.append(svg("text", { x: k * bw + bw / 2, y: H + 11, "text-anchor": "middle" }, MONTHS[lang][k].slice(0, 1)));
    });
    if (total != null) s.append(svg("circle", { cx: mi * bw + bw / 2, cy: y(total), r: 4, fill: "#ffd23f", stroke: "#0b1020" }));
    box.replaceChildren(s);
  }

  function drawSources() {
    const body = $("r-src-body");
    const m = view === "grid" ? cman : man;
    const ul = el("ul", {}, ...m.limitations.map((x) => el("li", { textContent: x })));
    body.replaceChildren(
      el("p", { textContent: `${t("rainfall")}: ${m.attribution.rainfall}. ${t("boundaries")}: ${m.attribution.boundaries}.${view === "grid" && kec ? ` ${t("kecSource")}: ${kec.source}.` : ""}` }),
      ul,
      el("p", {}, `${t("runLabel")}: `, el("code", { textContent: `${m.run.case_id} ${m.run.run_id} · ${m.publisher} · ${Object.entries(m.definitions).map(([k, v]) => `${k} ${v}`).join(", ")}` })),
      el("p", {}, el("a", { href: "methods/", textContent: t("methodsLink") })));
  }


  // ------------------------------------------------------------------ export
  // What is on screen: the chosen month for all regions (the map shows every region), or one region's whole series.
  // Numbers are the published, rounded values; nothing is recomputed here.
  const csvCell = (v) => (v == null ? "" : typeof v === "number" ? String(v) : /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const toCSV = (header, rows) => "\ufeff" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  const sourceLine = () => `Rainfall: ${man.attribution.rainfall}. Boundaries: ${man.attribution.boundaries}`;
  const rankDef = () => `monthly_percentile_rank ${man.definitions.monthly_percentile_rank}`;
  const baselineText = () => `${man.baseline.from}-${man.baseline.to}`;

  function save(name, mime, text) {
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    const a = el("a", { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function monthRows() {
    const d = monthData.get(cur);
    return man.regions.map((r, i) => [r.code, r.name, r.province, r.kind, cur, d.total[i], d.usual[i], d.anom[i], d.rank[i], r.cells, r.few_cells,
      sourceLine(), baselineText(), rankDef(), man.run.run_id]);
  }
  const MONTH_HEADER = ["code", "name", "province", "kind", "month", "total_mm", "usual_mm", "anomaly_mm", "rank", "grid_cells", "few_cells", "source", "baseline", "rank_definition", "run_id"];

  function exportMonthCsv() { save(`klimatikal-java-rain-${cur}.csv`, "text/csv;charset=utf-8", toCSV(MONTH_HEADER, monthRows())); }

  function exportMonthGeo() {
    const d = monthData.get(cur), idxOf = (c) => idx.get(c);
    const fc = {
      type: "FeatureCollection",
      metadata: { title: `Rainfall rank by kabupaten and kota, Java, ${cur}`, month: cur, source: sourceLine(), baseline: baselineText(), rank_definition: rankDef(),
        units: man.units, run: man.run, limitations: man.limitations, note: "Boundaries are simplified for the web (coordinates rounded to 4 decimals); not for survey or legal use." },
      features: boundsData.features.map((f) => {
        const i = idxOf(f.properties.code), r = man.regions[i];
        return { type: "Feature", geometry: f.geometry, properties: { code: r.code, name: r.name, province: r.province, kind: r.kind, month: cur,
          total_mm: d.total[i], usual_mm: d.usual[i], anomaly_mm: d.anom[i], rank: d.rank[i], grid_cells: r.cells, few_cells: r.few_cells } };
      }),
    };
    save(`klimatikal-java-rain-${cur}.geojson`, "application/geo+json", JSON.stringify(fc));
  }

  async function exportRegionCsv() {
    const code = sel, r = man.regions[idx.get(code)];
    if (!regionCache.get(code)) regionCache.set(code, await getJSON(`regions/${code}.json`));
    const rf = regionCache.get(code), at = new Map(rf.months.map((m, k) => [m, k]));
    const rows = span.map((m) => {
      const k = at.get(m), has = k != null && rf.total[k] != null;
      return [r.code, r.name, r.province, m, has ? rf.total[k] : null, rf.clim.mean[+m.slice(5) - 1], has ? rf.anom[k] : null, has ? rf.rank[k] : null,
        has ? "ok" : "no data", r.cells, r.few_cells, sourceLine(), baselineText(), rankDef(), man.run.run_id];
    });
    const head = ["code", "name", "province", "month", "total_mm", "usual_mm", "anomaly_mm", "rank", "status", "grid_cells", "few_cells", "source", "baseline", "rank_definition", "run_id"];
    save(`klimatikal-java-rain-${code}.csv`, "text/csv;charset=utf-8", toCSV(head, rows));
  }

  const kecText = (i) => (kec ? kec.cover[i].map(([c, p]) => `${kec.names[c][0]} (${distName(kec.names[c][1])}) ${p}%`).join("; ") : "");
  const coverText = (i) => [...cover.cover[i].map(([c, p]) => `${distName(c)} ${p}%`), ...(cover.outside[i] > 0 ? [`outside district boundaries ${cover.outside[i]}%`] : [])].join("; ");
  const cellSource = () => `Rainfall: ${cman.attribution.rainfall}. Boundaries: ${cman.attribution.boundaries}${kec ? `. Kecamatan: ${kec.source}` : ""}`;
  const cellRankDef = () => `monthly_percentile_rank ${cman.definitions.monthly_percentile_rank}`;
  const CELL_HEADER = ["cell_id", "lon", "lat", "month", "total_mm", "usual_mm", "anomaly_mm", "rank", "covers", "kecamatan", "source", "baseline", "rank_definition", "run_id"];

  function exportCellMonthCsv() {
    const d = cmonth.get(cur);
    const rows = cman.lon.map((x, i) => [cellId(i), x, cman.lat[i], cur, d.total[i], d.usual[i], d.anom[i], d.rank[i], coverText(i), kecText(i), cellSource(), `${cman.baseline.from}-${cman.baseline.to}`, cellRankDef(), cman.run.run_id]);
    save(`klimatikal-java-rain-cells-${cur}.csv`, "text/csv;charset=utf-8", toCSV(CELL_HEADER, rows));
  }

  function exportCellMonthGeo() {
    const d = cmonth.get(cur), h = cman.cell_size_deg / 2;
    const fc = {
      type: "FeatureCollection",
      metadata: { title: `CHIRPS v3 rainfall rank by 0.05 degree grid cell, Java, ${cur}`, month: cur, source: cellSource(), baseline: `${cman.baseline.from}-${cman.baseline.to}`, rank_definition: cellRankDef(),
        units: cman.units, run: cman.run, limitations: cman.limitations, overlap: cman.overlap, note: "Each feature is one grid cell with its own value; cells at the coast are cut to the land outline (the value belongs to the whole 0.05 degree cell). District shares are approximate." },
      features: cman.lon.map((x, i) => {
        const y = cman.lat[i];
        const land = shape && shape.clip[i];
        return { type: "Feature", geometry: land ? { type: "MultiPolygon", coordinates: land.map((r) => [r]) } : { type: "Polygon", coordinates: [[[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h], [x - h, y - h]]] },
          properties: { cell_id: cellId(i), lon: x, lat: y, month: cur, total_mm: d.total[i], usual_mm: d.usual[i], anomaly_mm: d.anom[i], rank: d.rank[i],
            covers: cover.cover[i].map(([c, p]) => ({ code: c, name: distName(c), percent: p })), outside_percent: cover.outside[i],
            ...(kec ? { kecamatan: kec.cover[i].map(([c, p]) => ({ code: c, name: kec.names[c][0], district: distName(kec.names[c][1]), percent: p })) } : {}) } };
      }),
    };
    save(`klimatikal-java-rain-cells-${cur}.geojson`, "application/geo+json", JSON.stringify(fc));
  }

  async function exportCellCsv() {
    const i = selCell;
    if (!cellSeriesCache.get(i)) cellSeriesCache.set(i, await cellSeries(i));
    const rf = cellSeriesCache.get(i), at = new Map(rf.months.map((m, k) => [m, k]));
    const rows = span.map((m) => {
      const k = at.get(m), has = k != null && rf.total[k] != null;
      return [cellId(i), cman.lon[i], cman.lat[i], m, has ? rf.total[k] : null, rf.clim.mean[+m.slice(5) - 1], has ? rf.anom[k] : null, has ? rf.rank[k] : null, has ? "ok" : "no data",
        coverText(i), kecText(i), cellSource(), `${cman.baseline.from}-${cman.baseline.to}`, cellRankDef(), cman.run.run_id];
    });
    const head = ["cell_id", "lon", "lat", "month", "total_mm", "usual_mm", "anomaly_mm", "rank", "status", "covers", "kecamatan", "source", "baseline", "rank_definition", "run_id"];
    save(`klimatikal-java-rain-cell-${cellId(i)}.csv`, "text/csv;charset=utf-8", toCSV(head, rows));
  }

  function buildMenu() {
    if (view === "grid") return buildGridMenu();
    const menu = $("dl-menu"), has = monthData.has(cur);
    const item = (label, sub, fn, off) => {
      const b = el("button", { type: "button", role: "menuitem", disabled: !!off }, el("span", { textContent: label }), ...(sub ? [el("small", { textContent: sub })] : []));
      b.addEventListener("click", () => { closeMenu(); fn(); });
      return b;
    };
    const none = has ? null : t("dlNone");
    menu.replaceChildren(
      item(t("dlMonthCsv"), none || monthName(cur), exportMonthCsv, !has),
      item(t("dlMonthGeo"), none || monthName(cur), exportMonthGeo, !has),
      item(sel ? `${man.regions[idx.get(sel)].name}: ${t("dlRegionCsv")}` : t("dlRegionCsv").replace(/^./, (c) => c.toUpperCase()), sel ? null : t("dlPick"), exportRegionCsv, !sel),
      el("p", { textContent: t("dlNoteLine") }));
  }
  function buildGridMenu() {
    const menu = $("dl-menu"), has = hasMonth(cur) && cmonth.has(cur);
    const item = (label, sub, fn, off) => {
      const b = el("button", { type: "button", role: "menuitem", disabled: !!off }, el("span", { textContent: label }), ...(sub ? [el("small", { textContent: sub })] : []));
      b.addEventListener("click", () => { closeMenu(); fn(); });
      return b;
    };
    const none = has ? null : t("dlNone");
    menu.replaceChildren(
      item(t("dlMonthCsvGrid"), none || monthName(cur), exportCellMonthCsv, !has),
      item(t("dlMonthGeoGrid"), none || monthName(cur), exportCellMonthGeo, !has),
      item(selCell != null ? `${cellId(selCell)}: ${t("dlCellCsv")}` : t("dlCellCsv").replace(/^./, (c) => c.toUpperCase()), selCell != null ? null : t("dlPickCell"), exportCellCsv, selCell == null),
      el("p", { textContent: t("dlNoteLine") }));
  }
  function closeMenu() { $("dl-menu").hidden = true; $("dl").setAttribute("aria-expanded", "false"); }
  function wireMenu() {
    $("dl").addEventListener("click", (e) => {
      e.stopPropagation();
      const open = $("dl-menu").hidden;
      if (open) buildMenu();
      $("dl-menu").hidden = !open;
      $("dl").setAttribute("aria-expanded", String(open));
      if (open) { const f = $("dl-menu").querySelector("button:not(:disabled)"); if (f) f.focus(); }
    });
    document.addEventListener("click", (e) => { if (!$("dl-wrap").contains(e.target)) closeMenu(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("dl-menu").hidden) { closeMenu(); $("dl").focus(); e.stopPropagation(); } }, true);
  }

  // ------------------------------------------------------------------ language, url
  function applyLang() {
    document.documentElement.lang = lang;
    document.documentElement.dataset.lang = lang;
    document.querySelectorAll("[data-i18n]").forEach((n) => { if (typeof T[lang][n.dataset.i18n] === "string") n.textContent = T[lang][n.dataset.i18n]; });
    document.querySelectorAll("[data-i18n-aria]").forEach((n) => n.setAttribute("aria-label", T[lang][n.dataset.i18nAria]));
    document.querySelectorAll("[data-i18n-ph]").forEach((n) => { n.placeholder = T[lang][n.dataset.i18nPh]; n.setAttribute("aria-label", T[lang][n.dataset.i18nPh]); });
    searchItems = null;
    refreshTools();
    if ($("hover")) readout(held);
    document.querySelectorAll("[data-i18n-title]").forEach((n) => { n.title = T[lang][n.dataset.i18nTitle]; });
    document.querySelectorAll("[data-page]").forEach((n) => { n.href = `/${lang}/${n.dataset.page}`; });
    $("close").setAttribute("aria-label", t("close"));
    document.querySelectorAll("#views button").forEach((b) => { b.title = t(b.dataset.view === "grid" ? "viewGridTip" : "viewDistrictTip"); });
    if (man) { buildKey(); if (map && cur) paintMonth(); }
  }
  function writeHash() {
    const p = new URLSearchParams();
    if (cur) p.set("m", cur);
    if (view === "district") p.set("v", "district");
    if (!labelsOn) p.set("l", "0");
    if (gridOn) p.set("g", "1");
    if (sel) p.set("r", sel);
    if (selCell != null) p.set("c", cellId(selCell));
    history.replaceState(null, "", "#" + p.toString());
  }

  $("close").addEventListener("click", closeSide);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && (sel || selCell != null)) closeSide(); });

  const timeBar = $("time");
  const syncTimeH = () => document.documentElement.style.setProperty("--time-h", `${Math.round(timeBar.getBoundingClientRect().height)}px`);
  if (window.ResizeObserver) new ResizeObserver(syncTimeH).observe(timeBar); else addEventListener("resize", syncTimeH);
  syncTimeH();

  boot();
})();
