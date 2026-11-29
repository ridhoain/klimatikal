// risk.klimatikal.com: a static map of climate extreme indices on the model grid.
// Everything the page shows about the data (indices, units, scenarios, periods, ranges,
// attribution, whether it is synthetic) comes from data/manifest.json, written by
// risk/pipeline/build_site_data.py. The decoding and colour code is in risk-core.js.
import {
  buildLut, sequentialStops, divergingStops, decodeField, dequantize, medianFinite, changeArray, changeValue,
  pctFloor, pixelMaps, paint, cellAt, cellCentre, fmt, niceTicks,
} from "./risk-core.js";

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
// ?data=<folder or URL> points the page at another build (the CSP decides which hosts are allowed).
const dataBase = new URL((params.get("data") || "./data").replace(/\/?$/, "/"), location.href).href;
const geoBase = new URL("geo/", location.href).href;
const safe = (fn, fallback = null) => { try { return fn(); } catch { return fallback; } };

// ------------------------------------------------------------------ text
const STR = {
  en: {
    other: "Bahasa Indonesia", themeToDark: "Dark mode", themeToLight: "Light mode",
    title: "Climate extremes in Southeast Asia",
    lede: "Yearly climate extreme indices, averaged over 20 years, for every cell of a regional climate model grid.",
    index: "Index", scenario: "Scenario", period: "Period", show: "Show", value: "Value", change: "Change",
    baseline: "Baseline", groups: { temperature: "Temperature", rainfall: "Rainfall" },
    legendValue: (n, u, w) => `${n} (${u}), ${w}`,
    legendChange: (n, u, b) => `Change in ${n} (${u}) from ${b}`,
    legendNote: "The scale is the same for every scenario and period of this index. The most extreme 2% at each end share the end colours.",
    banner: "TEST DATA. These numbers are synthetic and exist only to build this page. They are not climate projections.",
    aboutTitle: "About these maps",
    about: (km) => [
      `Each square is one cell of the regional climate model grid, about ${km} km wide. The colour is the 20-year mean of the yearly index in that cell. Choose Change to see the difference from the 1995–2014 baseline.`,
      "The indices are the ETCCDI climate extreme indices. They describe hazards: how hot, wet or dry the extremes get. They say nothing about who or what is exposed or vulnerable, so they are not risk by themselves.",
      "The scenarios (SSP1-2.6, SSP2-4.5, SSP5-8.5) are assumptions about future emissions, not predictions of which will happen. Results also depend on the climate model and on natural variability, and this page does not show that spread.",
    ],
    data: "Data",
    loading: "Loading…", loadingN: (n, m) => `Loading ${n} of ${m}…`,
    errManifest: "Could not load the data. Check the data address.", errField: "Could not load this map.",
    errBrowser: "This browser is too old for this page (it needs DecompressionStream).", errLib: "The map library did not load.",
    noData: "No data in this cell (sea or outside the model domain).",
    baselineWord: "baseline", vs: "from baseline",
    cellTitle: (n, id) => `${id} · ${n}`, cellSub: (lat, lng) => `Cell centred at ${lat}, ${lng}. 20-year means; change from the baseline under each value.`,
    close: "Close", srcMap: "Boundaries: Natural Earth",
  },
  id: {
    other: "English", themeToDark: "Mode gelap", themeToLight: "Mode terang",
    title: "Ekstrem iklim di Asia Tenggara",
    lede: "Indeks ekstrem iklim tahunan, dirata-rata selama 20 tahun, untuk setiap sel pada grid model iklim regional.",
    index: "Indeks", scenario: "Skenario", period: "Periode", show: "Tampilkan", value: "Nilai", change: "Perubahan",
    baseline: "Baseline", groups: { temperature: "Suhu", rainfall: "Curah hujan" },
    legendValue: (n, u, w) => `${n} (${u}), ${w}`,
    legendChange: (n, u, b) => `Perubahan ${n} (${u}) dari ${b}`,
    legendNote: "Skala sama untuk setiap skenario dan periode indeks ini. 2% nilai paling ekstrem di tiap ujung memakai warna ujung.",
    banner: "DATA UJI. Angka ini sintetis dan hanya dibuat untuk membangun halaman ini. Bukan proyeksi iklim.",
    aboutTitle: "Tentang peta ini",
    about: (km) => [
      `Setiap kotak adalah satu sel pada grid model iklim regional, lebar sekitar ${km} km. Warna menunjukkan rata-rata 20 tahun dari indeks tahunan pada sel itu. Pilih Perubahan untuk melihat selisih terhadap baseline 1995–2014.`,
      "Indeks yang dipakai adalah indeks ekstrem iklim ETCCDI. Indeks ini menggambarkan bahaya: seberapa ekstrem panas, hujan, atau kering. Indeks ini tidak menunjukkan siapa atau apa yang terpapar maupun rentan, sehingga bukan risiko dengan sendirinya.",
      "Skenario (SSP1-2.6, SSP2-4.5, SSP5-8.5) adalah asumsi tentang emisi di masa depan, bukan prediksi mana yang akan terjadi. Hasil juga bergantung pada model iklim dan variabilitas alami, dan halaman ini tidak menampilkan sebaran tersebut.",
    ],
    data: "Data",
    loading: "Memuat…", loadingN: (n, m) => `Memuat ${n} dari ${m}…`,
    errManifest: "Data tidak dapat dimuat. Periksa alamat data.", errField: "Peta ini tidak dapat dimuat.",
    errBrowser: "Peramban ini terlalu lama untuk halaman ini (membutuhkan DecompressionStream).", errLib: "Pustaka peta tidak termuat.",
    noData: "Tidak ada data pada sel ini (laut atau di luar domain model).",
    baselineWord: "baseline", vs: "dari baseline",
    cellTitle: (n, id) => `${id} · ${n}`, cellSub: (lat, lng) => `Sel berpusat di ${lat}, ${lng}. Rata-rata 20 tahun; perubahan dari baseline di bawah setiap nilai.`,
    close: "Tutup", srcMap: "Batas wilayah: Natural Earth",
  },
};

// ------------------------------------------------------------------ state
let manifest = null, grid = null, map = null, mapReady = null, pixmaps = null, ctx = null, canvas = null;
let current = null;                 // what is drawn: {idx, mode, values, base, fut, lo, hi, lut}
let token = 0, pinned = null, marker = null, urlTimer = 0;
const state = { i: "TXx", s: "ssp245", p: "2041-2060", m: "change", lang: "en", theme: null };

const t = (k, ...a) => { const v = STR[state.lang][k]; return typeof v === "function" ? v(...a) : v; };
const idxOf = (id) => manifest.indices.find((e) => e.id === id);
const idx = () => idxOf(state.i);
const effMode = () => (state.s === "baseline" ? "value" : state.m);
const keyOf = () => (state.s === "baseline" ? "baseline" : `${state.s}_${state.p}`);
const perLabel = (p) => p.replace("-", "–");
const scnLabel = (s) => (s === "baseline" ? t("baseline") : manifest.scenarios.find((x) => x.id === s).label);
const baseLabel = () => perLabel(manifest.baseline.id);
const changeUnit = (e) => (e.change === "pct" ? "%" : e.unit);

function readHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  return { i: h.get("i"), s: h.get("s"), p: h.get("p"), m: h.get("m"), l: h.get("l"), v: h.get("v"), c: h.get("c"), th: h.get("t") };
}
function writeHash() {
  clearTimeout(urlTimer);
  urlTimer = setTimeout(() => {
    const h = new URLSearchParams({ i: state.i, s: state.s, p: state.p, m: state.m, l: state.lang });
    if (state.theme) h.set("t", state.theme);
    if (map) { const c = map.getCenter(); h.set("v", `${c.lng.toFixed(2)},${c.lat.toFixed(2)},${map.getZoom().toFixed(1)}`); }
    if (pinned) h.set("c", `${pinned.lat.toFixed(3)},${pinned.lng.toFixed(3)}`);
    safe(() => history.replaceState(null, "", `#${h}`));
  }, 150);
}

// ------------------------------------------------------------------ theme
const prefersDark = () => matchMedia("(prefers-color-scheme: dark)").matches;
const theme = () => state.theme || (prefersDark() ? "dark" : "light");
function applyTheme() {
  if (state.theme) document.documentElement.dataset.theme = state.theme; else delete document.documentElement.dataset.theme;
  $("#theme").textContent = theme() === "dark" ? t("themeToLight") : t("themeToDark");
  if (map && map.getLayer("labels")) paintMapColors();      // the lines and labels are added once the style has loaded
}
const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
function paintMapColors() {
  map.setPaintProperty("bg", "background-color", cssVar("--surface"));
  map.setPaintProperty("coast", "line-color", cssVar("--coast"));
  map.setPaintProperty("borders", "line-color", cssVar("--border"));
  map.setPaintProperty("labels", "text-color", cssVar("--ink2"));
  map.setPaintProperty("labels", "text-halo-color", cssVar("--surface"));
}

// ------------------------------------------------------------------ data
const cache = new Map();            // "INDEX/key" -> Promise<Float32Array>
const medians = new Map();          // INDEX -> median of its baseline
function loadField(e, key) {
  const id = `${e.id}/${key}`;
  if (cache.has(id)) return cache.get(id);
  const url = dataBase + manifest.fields_path.replace("{index}", e.id).replace("{key}", key);
  const p = (async () => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    const raw = new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
    const v = dequantize(decodeField(raw, grid.ny, grid.nx), e.vmin, e.step);
    if (key === "baseline") medians.set(e.id, medianFinite(v));
    return v;
  })();
  cache.set(id, p);
  p.catch(() => cache.delete(id));
  while (cache.size > 40) cache.delete(cache.keys().next().value);      // oldest first
  return p;
}

// ------------------------------------------------------------------ drawing
function lutFor(e, mode) {
  return buildLut(mode === "change" ? divergingStops(e, theme()) : sequentialStops(e, theme()));
}

// With ?debug in the address, print how long each step of a redraw takes.
const lap = (() => {
  let last = 0;
  return (name) => { if (!params.has("debug")) return; const now = performance.now(); if (name) console.debug(`[risk] ${name}: ${Math.round(now - last)} ms`); last = now; };
})();

async function refresh() {
  const me = ++token, e = idx(), mode = effMode();
  setStatus(t("loading"));
  lap();
  try {
    const [fut, base] = await Promise.all([loadField(e, keyOf()), mode === "change" ? loadField(e, "baseline") : null]);
    await mapReady;
    lap("fields");
    if (me !== token) return;
    let values = fut, lo, hi;
    if (mode === "change") {
      values = changeArray(fut, base, e.change, medians.get(e.id));
      hi = e.change_range; lo = -hi;
    } else { [lo, hi] = e.range; }
    const lut = lutFor(e, mode);
    current = { idx: e, mode, values, base, fut, lo, hi, lut };
    lap("change+lut");
    const img = ctx.createImageData(pixmaps.W, pixmaps.H);
    paint(values, grid.nx, pixmaps, lut, lo, hi, new Uint32Array(img.data.buffer));
    ctx.putImageData(img, 0, 0);
    lap("paint");
    const blob = await new Promise((res) => canvas.toBlob(res, "image/png"));
    lap(`png ${(blob.size / 1e3).toFixed(0)} kB`);
    if (me !== token) return;
    const url = URL.createObjectURL(blob);
    const coords = [[grid.west, grid.north], [grid.east, grid.north], [grid.east, grid.south], [grid.west, grid.south]];
    const src = map.getSource("field");
    if (src) src.updateImage({ url, coordinates: coords });
    else {
      map.addSource("field", { type: "image", url, coordinates: coords });
      map.addLayer({ id: "field", type: "raster", source: "field", paint: { "raster-resampling": "nearest", "raster-fade-duration": 0 } }, "borders");
    }
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    renderLegend();
    setStatus("");
    if (params.has("debug")) { lap("handed to map"); map.once("idle", () => lap("map idle")); }
  } catch (err) {
    console.error(err);
    if (me === token) setStatus(t("errField"), true);
  }
}

function setStatus(text, error = false) {
  const s = $("#status");
  s.textContent = text;
  s.classList.toggle("error", error);
}

function renderLegend() {
  const c = current, e = c.idx;
  const when = state.s === "baseline" ? baseLabel() : `${scnLabel(state.s)} ${perLabel(state.p)}`;
  $("#legend-title").textContent = c.mode === "change"
    ? t("legendChange", e.name[state.lang], changeUnit(e), baseLabel()) + ` · ${when}`
    : t("legendValue", e.name[state.lang], e.unit, when);
  const bar = $("#legend-bar"), g = bar.getContext("2d"), img = g.createImageData(256, 1);
  new Uint32Array(img.data.buffer).set(c.lut);
  g.putImageData(img, 0, 0);
  const ticks = niceTicks(c.lo, c.hi, 5), step = ticks.length > 1 ? ticks[1] - ticks[0] : 1;
  const dec = step >= 1 ? 0 : Math.min(3, Math.ceil(-Math.log10(step)));
  const box = $("#legend-ticks");
  box.replaceChildren(...ticks.map((v) => {
    const s = document.createElement("span"), pct = ((v - c.lo) / (c.hi - c.lo)) * 100;
    s.style.left = `${pct}%`;
    if (pct < 6) s.className = "l"; else if (pct > 94) s.className = "r";
    s.textContent = fmt(v, dec, state.lang, c.mode === "change");
    return s;
  }));
}

// ------------------------------------------------------------------ hover and pinned cell
function valueText(v, e, signed = false, pct = false) {
  return `${fmt(v, pct ? Math.min(e.decimals + 1, 1) : e.decimals, state.lang, signed)} ${pct ? "%" : e.unit}`;
}
function tipHtml(cell) {
  const c = current, e = c.idx, i = cell.row * grid.nx + cell.col, v = c.values[i];
  if (!Number.isFinite(v)) return null;
  const box = document.createElement("div");
  if (c.mode === "change") {
    box.textContent = valueText(v, e, true, e.change === "pct");
    const s = document.createElement("small");
    s.textContent = `${valueText(c.fut[i], e)} · ${t("baselineWord")} ${valueText(c.base[i], e)}`;
    box.append(s);
  } else box.textContent = valueText(v, e);
  return box;
}
function showTip(ev) {
  const tip = $("#tip");
  if (!current || ev.originalEvent?.pointerType === "touch") return tip.setAttribute("hidden", "");
  const cell = cellAt(grid, ev.lngLat.lng, ev.lngLat.lat), body = cell && tipHtml(cell);
  if (!body) return tip.setAttribute("hidden", "");
  tip.replaceChildren(body);
  tip.removeAttribute("hidden");
  const box = $("#map").getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = `${Math.min(ev.point.x + 14, box.width - w - 6)}px`;
  tip.style.top = `${ev.point.y + 14 + h > box.height ? ev.point.y - h - 10 : ev.point.y + 14}px`;
}

async function pinCell(lng, lat) {
  $("#tip").setAttribute("hidden", "");
  const cell = cellAt(grid, lng, lat);
  if (!cell) return;
  const e = idx(), i = cell.row * grid.nx + cell.col;
  const c = cellCentre(grid, cell.col, cell.row);
  const first = await loadField(e, "baseline");
  if (!Number.isFinite(first[i])) { setStatus(t("noData")); setTimeout(() => $("#status").textContent === t("noData") && setStatus(""), 3000); return; }
  pinned = { ...c, col: cell.col, row: cell.row };
  if (!marker) {
    const el = document.createElement("div");
    el.className = "cellmark";
    marker = new maplibregl.Marker({ element: el, anchor: "center" });
  }
  marker.setLngLat([c.lng, c.lat]).addTo(map);
  await renderCell();
  writeHash();
}

async function renderCell() {
  if (!pinned) return;
  const e = idx(), i = pinned.row * grid.nx + pinned.col, panel = $("#cell");
  panel.removeAttribute("hidden");
  $("#cell-title").textContent = t("cellTitle", e.name[state.lang], e.id);
  const ns = pinned.lat < 0 ? "S" : "N", ew = pinned.lng < 0 ? "W" : "E";
  $("#cell-sub").textContent = t("cellSub", `${Math.abs(pinned.lat).toFixed(2)}°${ns}`, `${Math.abs(pinned.lng).toFixed(2)}°${ew}`);
  const my = pinned, keys = e.keys, tableBox = $("#cell-table");
  let n = 0;
  tableBox.textContent = t("loadingN", 0, keys.length);
  const arrays = await Promise.all(keys.map((k) => loadField(e, k).then((a) => {
    n++;
    if (pinned === my) tableBox.textContent = t("loadingN", n, keys.length);
    return a;
  })));
  if (pinned !== my || e !== idx()) return;
  const byKey = Object.fromEntries(keys.map((k, j) => [k, arrays[j]]));
  const base = byKey.baseline, floor = pctFloor(medians.get(e.id));
  const tbl = document.createElement("table");
  const head = tbl.createTHead().insertRow();
  ["", manifest.baseline.id, ...manifest.periods.map((p) => p.id)].forEach((id) => {
    const th = document.createElement("th"); th.scope = "col"; th.textContent = id && perLabel(id); head.append(th);
  });
  const body = tbl.createTBody();
  const row = (label, cells) => {
    const r = body.insertRow(), th = document.createElement("th");
    th.scope = "row"; th.textContent = label; r.append(th);
    cells.forEach((c) => { const td = r.insertCell(); if (c === null) { td.textContent = "–"; td.className = "none"; } else td.append(...c); });
  };
  const val = (arr) => [document.createTextNode(valueText(arr[i], e))];
  row(t("baseline"), [val(base), ...manifest.periods.map(() => null)]);
  for (const s of manifest.scenarios) {
    row(s.label, [null, ...manifest.periods.map((p) => {
      const arr = byKey[`${s.id}_${p.id}`], d = changeValue(arr[i], base[i], e.change, floor), sm = document.createElement("small");
      sm.textContent = Number.isFinite(d) ? valueText(d, e, true, e.change === "pct") : "–";
      return [document.createTextNode(valueText(arr[i], e)), sm];
    })]);
  }
  $("#cell-table").replaceChildren(tbl);
}

function closeCell() {
  pinned = null;
  $("#cell").setAttribute("hidden", "");
  if (marker) marker.remove();
  writeHash();
}

// ------------------------------------------------------------------ controls
function seg(el, items, value, onPick) {
  el.replaceChildren(...items.map((it) => {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = it.label; b.disabled = !!it.disabled;
    b.setAttribute("aria-pressed", String(it.v === value));
    b.addEventListener("click", () => onPick(it.v));
    return b;
  }));
}

function renderControls() {
  const base = state.s === "baseline";
  seg($("#scn"), [{ v: "baseline", label: t("baseline") }, ...manifest.scenarios.map((s) => ({ v: s.id, label: s.label }))], state.s,
    (v) => { state.s = v; changed(); });
  seg($("#per"), manifest.periods.map((p) => ({ v: p.id, label: perLabel(p.id), disabled: base })), base ? null : state.p,
    (v) => { state.p = v; changed(); });
  seg($("#mode"), [{ v: "value", label: t("value") }, { v: "change", label: t("change"), disabled: base }], effMode(),
    (v) => { state.m = v; changed(); });
  $("#desc").textContent = idx().desc[state.lang];
}

function renderText() {
  document.documentElement.lang = state.lang;
  $("#lang").textContent = t("other");
  $("#title").textContent = t("title");
  $("#lede").textContent = t("lede");
  $("#lbl-index").textContent = t("index");
  $("#lbl-scn").textContent = t("scenario");
  $("#lbl-per").textContent = t("period");
  $("#lbl-mode").textContent = t("show");
  $("#legend-note").textContent = t("legendNote");
  $("#about-title").textContent = t("aboutTitle");
  const km = Math.max(1, Math.round(grid.dx * 111));
  $("#about-body").replaceChildren(...t("about", km).map((x) => { const p = document.createElement("p"); p.textContent = x; return p; }));
  $("#source").textContent = `${t("data")}: ${manifest.attribution[state.lang]}`;
  $("#cell-close").setAttribute("aria-label", t("close"));
  const sel = $("#index");
  sel.replaceChildren(...["temperature", "rainfall"].map((g) => {
    const items = manifest.indices.filter((e) => e.group === g);
    if (!items.length) return document.createDocumentFragment();
    const og = document.createElement("optgroup");
    og.label = t("groups")[g];
    items.forEach((e) => { const o = document.createElement("option"); o.value = e.id; o.textContent = `${e.id} · ${e.name[state.lang]}`; og.append(o); });
    return og;
  }));
  sel.value = state.i;
  if (manifest.synthetic) {
    const b = $("#banner");
    b.textContent = t("banner"); b.removeAttribute("hidden");
    document.title = `[TEST DATA] ${document.title.replace(/^\[TEST DATA\] /, "")}`;
  }
  applyTheme();
}

function changed() {
  renderControls();
  renderLegendIfReady();
  refresh();
  writeHash();
}
function renderLegendIfReady() { if (current) renderLegend(); }

// ------------------------------------------------------------------ map
function startMap(view) {
  const style = {
    version: 8,
    glyphs: `${geoBase}fonts/{fontstack}/{range}.pbf`,
    sources: {},
    layers: [{ id: "bg", type: "background", paint: { "background-color": cssVar("--surface") } }],
  };
  const b = [[grid.west, grid.south], [grid.east, grid.north]];
  map = new maplibregl.Map({
    container: "map", style, minZoom: 2, maxZoom: 10, renderWorldCopies: false,
    maxBounds: [[grid.west - 15, grid.south - 12], [grid.east + 15, grid.north + 12]],
    bounds: view ? undefined : b, fitBoundsOptions: { padding: 24 },
    center: view ? [view[0], view[1]] : undefined, zoom: view ? view[2] : undefined,
    attributionControl: { compact: true, customAttribution: STR[state.lang].srcMap },
  });
  map.dragRotate.disable();
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
  mapReady = new Promise((resolve) => map.on("load", () => {
    map.addSource("borders", { type: "geojson", data: `${geoBase}borders.json` });
    map.addSource("coast", { type: "geojson", data: `${geoBase}coast.json` });
    map.addSource("labels", { type: "geojson", data: `${geoBase}labels.json` });
    map.addLayer({ id: "borders", type: "line", source: "borders", paint: { "line-width": 0.7, "line-color": cssVar("--border") } });
    map.addLayer({ id: "coast", type: "line", source: "coast", paint: { "line-width": 0.8, "line-color": cssVar("--coast") } });
    map.addLayer({
      id: "labels", type: "symbol", source: "labels",
      layout: { "text-field": ["get", "n"], "text-font": ["Open Sans Semibold"], "text-size": 11, "text-padding": 6 },
      paint: { "text-color": cssVar("--ink2"), "text-halo-color": cssVar("--surface"), "text-halo-width": 1.4 },
    });
    resolve();
  }));
  if (params.has("debug")) {
    const at = (m) => console.debug(`[risk] ${m} at ${Math.round(performance.now())} ms`);
    map.on("sourcedata", (ev) => { if (ev.isSourceLoaded && ev.sourceId !== "field") at(`source ${ev.sourceId} loaded`); });
    map.on("load", () => at("map load"));
  }
  map.getCanvas().style.cursor = "crosshair";
  map.on("mousemove", showTip);
  map.on("mouseout", () => $("#tip").setAttribute("hidden", ""));
  map.on("movestart", () => $("#tip").setAttribute("hidden", ""));
  map.on("moveend", writeHash);
  map.on("click", (ev) => pinCell(ev.lngLat.lng, ev.lngLat.lat));
}

// ------------------------------------------------------------------ boot
async function boot() {
  const h = readHash();
  const storedLang = safe(() => localStorage.getItem("risk-lang"));
  state.lang = ["en", "id"].includes(h.l) ? h.l
    : ["en", "id"].includes(storedLang) ? storedLang
    : (navigator.language || "").toLowerCase().startsWith("id") ? "id" : "en";
  state.theme = h.th === "dark" || h.th === "light" ? h.th : safe(() => localStorage.getItem("risk-theme"));
  if (state.theme !== "dark" && state.theme !== "light") state.theme = null;
  document.documentElement.lang = state.lang;
  applyTheme();
  if (typeof DecompressionStream === "undefined") return setStatus(t("errBrowser"), true);
  if (typeof maplibregl === "undefined") return setStatus(t("errLib"), true);
  setStatus(t("loading"));
  try {
    const r = await fetch(`${dataBase}manifest.json`, { cache: "no-cache" });
    if (!r.ok) throw new Error(String(r.status));
    manifest = await r.json();
    if (manifest.schema !== "risk-data/1") throw new Error(`unknown data schema ${manifest.schema}`);
  } catch (err) {
    console.error(err);
    return setStatus(t("errManifest"), true);
  }
  grid = manifest.grid;
  const first = manifest.indices[0];
  state.i = idxOf(h.i) ? h.i : (idxOf("TXx") ? "TXx" : first.id);
  state.s = h.s === "baseline" || manifest.scenarios.some((s) => s.id === h.s) ? h.s : "ssp245";
  state.p = manifest.periods.some((p) => p.id === h.p) ? h.p : manifest.periods[1]?.id || manifest.periods[0].id;
  state.m = h.m === "value" ? "value" : "change";
  const view = h.v && h.v.split(",").length === 3 ? h.v.split(",").map(Number) : null;

  // The image is drawn at twice the grid width, so a cell is at least 2x2 pixels.
  canvas = document.createElement("canvas");
  pixmaps = pixelMaps(grid, Math.min(2 * grid.nx, 2600));
  canvas.width = pixmaps.W; canvas.height = pixmaps.H;
  ctx = canvas.getContext("2d");

  if (manifest.synthetic) $("#watermark").removeAttribute("hidden");
  renderText();
  renderControls();
  startMap(view && view.every(Number.isFinite) ? view : null);
  refresh().then(() => { if (h.c) { const [la, lo] = h.c.split(",").map(Number); if (Number.isFinite(la) && Number.isFinite(lo)) pinCell(lo, la); } });

  $("#index").addEventListener("change", (ev) => { state.i = ev.target.value; changed(); renderCell(); });
  $("#lang").addEventListener("click", () => {
    state.lang = state.lang === "en" ? "id" : "en";
    safe(() => localStorage.setItem("risk-lang", state.lang));
    renderText(); renderControls(); renderLegendIfReady(); renderCell(); writeHash();
  });
  $("#theme").addEventListener("click", () => {
    state.theme = theme() === "dark" ? "light" : "dark";
    safe(() => localStorage.setItem("risk-theme", state.theme));
    applyTheme(); refresh(); writeHash();
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (!state.theme) { applyTheme(); refresh(); } });
  $("#cell-close").addEventListener("click", closeCell);
  addEventListener("keydown", (ev) => { if (ev.key === "Escape" && pinned) closeCell(); });
  if (params.has("debug")) window.__risk = { state, get map() { return map; }, get current() { return current; }, get manifest() { return manifest; } };
}

boot();
