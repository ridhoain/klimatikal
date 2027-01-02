// The weather map. An ES module (loaded with type="module"); its leaf parts live in web/map/.
import { ASTRO, PTYPE_CLASSES, PTYPE_ROW, RAMPS, dataOf, legendTickPos, ptypeSwatch } from "./map/ramps.js?v=6f7a15810e";
import { decodeOnCPU, texture } from "./map/gl.js?v=50bcbe271a";
import { findExtrema, smoothLine, traceContours } from "./map/contours.js?v=97e4b2f53a";
import { Quality } from "./map/quality.js?v=e5ea4aa632";
import { retryOnce } from "./map/net.js?v=5c41c70782";
import { desiredTileRect, fillColor, tileUrl, tilesIn } from "./map/tiles.js?v=3befdd17fe";
import { ISO_BLUR, WeatherLayer } from "./map/layers.js?v=31a623f3fe";
import { PLACE_CLASS, PLACE_CLASS_ID, editDistance, escapeHTML, fmtPop, normName } from "./map/text.js?v=238028f0cc";
import { HEAT_TIERS, HIKE_ICON_D, SEA_BLUE, PARK_COLOURS, TERRAIN_COLOURS, terrainColourExpression, PRESETS, CHI_ITEM, CHI_LABEL, CHI_LABEL_ID, chiTitle, WAVE_COLOUR, WAVE_EDGES, WAVE_PX, BAND_HINT, BAND_HINT_ID, WAVE_WIDTH_EXPR, WAVE_STRONG_ENOUGH, WAVE_EXPLAIN, WAVE_EXPLAIN_ID, WAVE_SHORT, WAVE_NAME, WAVE_NAMED, WAVE_TIMING, WAVE_TIMING_ID, WAVE_PHYSICS, WAVE_PHYSICS_ID, waveSketch } from "./map/presets.js?v=a169ada0c3";

import { initTour } from "./map/tour.js?v=57881b1d6d";
import { rainMethods, runTime } from "./map/rain-panel.js?v=efdbde5069";
import { frontMethods, FRONT_TEXT } from "./map/front-panel.js?v=0831e3d289";

// ---------------------------------------------------------------------------
// Where the data lives. Same-origin "/data" during Stage C so you can serve the
// pipeline's ./out directory next to this file; swap to the R2 custom domain in
// Stage D and nothing else changes.
// ---------------------------------------------------------------------------
// ?data=<url> overrides. Otherwise: local folder when served from localhost,
// the public R2 bucket in production.
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];
const DATA =
  new URLSearchParams(location.search).get("data") ||
  (LOCAL_HOSTS.includes(location.hostname) ? "./data" : "https://data.klimatikal.com");

// Which forecast model drives the weather layers: ECMWF IFS (default) or the
// data-driven AIFS, chosen with #model=aifs. AIFS files live under aifs/ beside
// the IFS ones, with the same layout, so only the base path differs. If the AIFS
// run is not published the page falls back to IFS (see boot).
let MODEL = new URLSearchParams(location.hash.slice(1)).get("model") === "aifs" ? "aifs" : "ifs";
let MODEL_BASE = MODEL === "aifs" ? `${DATA}/aifs` : DATA;

// Radar legend only: dBZ reflectivity colours for the key under "Radar ·
// demo". These paint nothing themselves — the colours already live baked
// into the placeholder station PNGs in web/radar/. Must match STOPS in
// pipeline/radar_demo_gen.py, the script that generates those PNGs; if one
// changes, change the other.
const RADAR_RAMP = { unitLabel: "dBZ", ticks: [5, 10, 20, 30, 40, 50, 60], stops: [
  [5,  [0, 0, 0, 0]],      [10, [100, 180, 230, 90]], [20, [60, 190, 90, 190]],
  [30, [235, 220, 70, 220]], [40, [240, 150, 40, 235]], [50, [220, 50, 50, 245]],
  [60, [190, 60, 190, 255]]] };

// Zoom at which the coast changes from the bundled Natural Earth line to the OpenStreetMap one.
const COAST_SWAP_ZOOM = 7;
// Where the pointer to official warnings (the caution line under the time bar) points. Keyed by the
// country under the map centre (Natural Earth ADM0_A3, from geo/countries.json). National weather
// services only, home pages only; each address answered on 23 December 2026 (BMKG's refuses scripts but
// was already linked). Anywhere not listed, or a view too wide to name one country, gets the generic line.
const WARNING_AGENCIES = {
  IDN: ["BMKG", "https://www.bmkg.go.id/"],
  USA: ["the National Weather Service", "https://www.weather.gov/"],
  GBR: ["the Met Office", "https://www.metoffice.gov.uk/"],
  AUS: ["the Bureau of Meteorology", "https://www.bom.gov.au/"],
  JPN: ["the Japan Meteorological Agency", "https://www.jma.go.jp/jma/index.html"],
  IND: ["the India Meteorological Department", "https://mausam.imd.gov.in/"],
  PHL: ["PAGASA", "https://www.pagasa.dost.gov.ph/"],
  SGP: ["the Meteorological Service Singapore", "https://www.weather.gov.sg/"],
  THA: ["the Thai Meteorological Department", "https://www.tmd.go.th/"],
  VNM: ["NCHMF", "https://www.nchmf.gov.vn/kttv/"],
  BRA: ["INMET", "https://portal.inmet.gov.br/"],
  DEU: ["the Deutscher Wetterdienst", "https://www.dwd.de/DE/Home/home_node.html"],
  FRA: ["Météo-France", "https://meteofrance.com/"],
  ESP: ["AEMET", "https://www.aemet.es/es/portada"],
  CAN: ["Environment Canada", "https://weather.gc.ca/"],
  NZL: ["MetService", "https://www.metservice.com/"],
};
// Below this zoom the view spans several countries, so none is named.
const WARNING_MIN_ZOOM = 3;
// Ray casting; rings are [lon, lat] pairs.
function ringHas(r, x, y) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// Distance (degrees, flat) from a point to a ring's edges.
function ringDist(r, x, y) {
  let best = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ax, ay] = r[j], [bx, by] = r[i];
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
  }
  return best;
}
// The country containing the point, or the nearest within `near` degrees (a view centred on a coast or a
// strait). Null in open sea.
function countryAt(list, lon, lat, near = 0.5) {
  lon = ((lon + 540) % 360) - 180;
  let nearest = null, nd = near;
  for (const c of list) {
    const [x0, y0, x1, y1] = c.b;
    if (lon < x0 - near || lon > x1 + near || lat < y0 - near || lat > y1 + near) continue;
    for (const r of c.p) if (ringHas(r, lon, lat)) return c;
    for (const r of c.p) { const d = ringDist(r, lon, lat); if (d < nd) { nd = d; nearest = c; } }
  }
  return nearest;
}
// Zoom from which place names also carry the main layer's value.
const PLACE_VALUE_ZOOM = 5.5;
// Name on the first line, the value under it: smaller, and amber (brown on the light map) so it reads as a number, not a name.
const placeValueField = (lightMap, hot) => ["format", ["get", "n"], {}, "\n", {}, ["get", "v"],
  { "font-scale": 0.85, "text-color": hot ? (lightMap ? "#b3150c" : "#ff9a8c") : (lightMap ? "#8a4300" : "#ffd27a") }];

// Below this zoom the coast is drawn from the thinned file (fjords and skerries smooth out).
const LOW_COAST_ZOOM = 4.5;

// Fields pale enough that white coastlines disappear on them.
const LIGHT_FIELDS = new Set(["cloud", "msl", "precip", "heatindex", "utci_sun", "utci_shade", "wetbulb", "uvi"]);
// A satellite manifest comes in two shapes: sat/global.json (frames split into
// longitude tiles) and the older sat/manifest.json (one image per frame). Make
// both look the same: every frame gets `tiles`, and `image` becomes a key that
// identifies the whole set (the rest of the code compares and blacklists by it).
function satNormalise(m) {
  for (const f of m.frames || []) {
    if (!f.tiles) f.tiles = [{ image: f.image, bounds: f.bounds || m.bounds }];
    f.image = f.tiles.map((t) => t.image).join("|");
    f.bounds = f.bounds || m.bounds;
  }
  return m;
}

// Layers whose colours come from a different (higher-precision) PNG than their own.
const FIELD_SOURCE = { wind: "windspeed" };
// Layers a run may also publish as tiles (see pipeline/wind_tiles.py, REVISION 20): when the manifest's layer
// block carries "tiles", sourceFor() fetches only what the view needs instead of one global picture per step.
const TILED_LAYERS = new Set(["wind", "windspeed"]);
// Shortest gap between two writes of the view to the address bar (see App.writeURL): 2.5 a second stays under
// Safari's limit of 100 history.replaceState() calls in 30 s.
const URL_WRITE_MS = 400;
// Height adjustment (see App.tcAmount): fades in between these map zooms; terrain tiles are the AWS
// Terrarium set (max zoom 12), at most this many composed per view.
const TC_ZOOM_FROM = 5, TC_ZOOM_FULL = 6.5, TC_TILE_MAXZOOM = 12, TC_TILE_BUDGET = 48;

// ---------------------------------------------------------------------------
// App: manifest, texture cache, time slider, URL state.
// ---------------------------------------------------------------------------
// Time display. Default is the browser's own time zone; the user can switch to
// UTC and the choice is remembered. Everything time-related goes through here.
const TZ_KEY = "klimatikal.tz";
const tzStore = {
  get() { try { return localStorage.getItem(TZ_KEY); } catch { return null; } },
  set(v) { try { localStorage.setItem(TZ_KEY, v); } catch { /* private mode */ } },
};
const INDONESIA_TZ = {
  "Asia/Jakarta": "WIB", "Asia/Pontianak": "WIB",
  "Asia/Makassar": "WITA", "Asia/Ujung_Pandang": "WITA", "Asia/Jayapura": "WIT",
};
function localTzName(d) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (INDONESIA_TZ[zone]) return INDONESIA_TZ[zone];
  const p = new Intl.DateTimeFormat("en-GB", { timeZoneName: "short" }).formatToParts(d)
    .find((x) => x.type === "timeZoneName");
  return p ? p.value : "local";
}
function tzParts(d, utc, lang) {
  const o = utc ? { timeZone: "UTC" } : {};
  const f = (opts) => d.toLocaleDateString(lang === "id" ? "id-ID" : "en-GB", { ...opts, ...o });
  const two = (v) => String(v).padStart(2, "0");
  const hr = utc ? d.getUTCHours() : d.getHours();
  const mn = utc ? d.getUTCMinutes() : d.getMinutes();
  return {
    hr, mn, hm: `${two(hr)}:${two(mn)}`,
    day: f({ weekday: "short", day: "numeric", month: "short" }),
    dayShort: f({ weekday: "short", day: "numeric" }),
    dayLong: f({ weekday: "long", day: "numeric", month: "long", year: "numeric" }),
    label: utc ? "UTC" : localTzName(d),
  };
}

// The Mountain hiking marker layers: thinned out below HIKE_ALL_FROM, every marker drawn from there up.
const HIKE_LAYERS = ["hike", "hike-all"];
const HIKE_USE_PHOTOS = false;      // the panel header is the illustrated scene for every mountain; true shows the Wikimedia photos where there are some
const HIKE_ALL_FROM = 6.5;

// One executive sentence per preset, shown on hover.
const PRESET_BRIEF = {
  heat: "How hot it feels outdoors, combining temperature, humidity, wind and sun.",
  heatlegacy: "Where working outdoors in the heat is dangerous.",
  synoptic: "The pressure systems, fronts and lows that steer the weather.",
  astro: "Where the sky will be dark and clear for stargazing: cloud, light pollution, Moon and aurora.",
  hike: "How the weather is on Indonesia's mountains: elevation as colour with the wind streaming over it, and a panel for each mountain you click.",
  basic: "The five basic forecast maps: 10 m wind, 2 m temperature, precipitation, total cloud cover and mean sea level pressure. Pick one with the buttons below.",
  convection: "Where deep convection is more or less active than usual, with the MJO and the Kelvin, Rossby and mixed Rossby-gravity waves. Caution: experimental. It uses ECMWF model OLR (ERA5 and IFS), not satellite data, and its anomalies are measured against a 1991 to 2020 ERA5 seasonal cycle. The newest days and the forecast are the least reliable.",
};
// Indonesian for the hover sentence above. Left in English where no Indonesian wording reads more clearly
// (the deeper per-preset explanations, below the legend's "i", stay English-only for now).
const PRESET_BRIEF_ID = {
  heat: "Seberapa panas terasa di luar ruangan, dari suhu, kelembapan, angin dan matahari.",
  synoptic: "Sistem tekanan, front dan pusat tekanan rendah yang mengendalikan cuaca.",
  astro: "Di mana langit akan gelap dan cerah untuk mengamati bintang: awan, polusi cahaya, Bulan dan aurora.",
  hike: "Cuaca di gunung-gunung Indonesia: ketinggian sebagai warna dengan angin mengalir di atasnya, dan panel untuk setiap gunung yang Anda klik.",
  basic: "Lima peta prakiraan dasar: angin 10 m, suhu 2 m, curah hujan, tutupan awan total dan tekanan permukaan laut. Pilih salah satu dengan tombol di bawah.",
  convection: "Di mana konveksi dalam lebih atau kurang aktif dari biasanya, dengan MJO dan gelombang Kelvin, Rossby serta Rossby-gravitasi campuran. Perhatian: eksperimental.",
};

// Symbols for the basic variable buttons; the full name shows on hover.
const LAYER_ICON = {
  wind: `<svg ${'viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"'}><path d="M1.5 5.5h7.2a2 2 0 1 0-2-2M1.5 8.5h10a2 2 0 1 1-2 2M1.5 11.5h4.5"/></svg>`,
  temp: `<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6.2 9.2V3.3a1.8 1.8 0 0 1 3.6 0v5.9a3.2 3.2 0 1 1-3.6 0z"/><path d="M8 6v5.2"/></svg>`,
  precip: `<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4.6 9.2a3 3 0 0 1-.3-6 3.8 3.8 0 0 1 7.2 1 2.6 2.6 0 0 1-.1 5"/><path d="M5.5 11.2l-.8 2.3M8.4 11.2l-.8 2.3M11.3 11.2l-.8 2.3"/></svg>`,
  cloud: `<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5a3.1 3.1 0 0 1-.4-6.2 4 4 0 0 1 7.6 1 2.6 2.6 0 0 1-.2 5.2z"/></svg>`,
  msl: `<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2.2 11.5a6 6 0 1 1 11.6 0"/><path d="M8 9.5L10.8 5.8"/><circle cx="8" cy="9.5" r=".6" fill="currentColor"/></svg>`,
};
// Indonesian names for the five basic layer buttons, by the manifest's own key (not its English label text).
const LAYER_NAME_ID = { wind: "Angin 10 m", temp: "Suhu 2 m", precip: "Curah hujan", cloud: "Tutupan awan", msl: "Tekanan permukaan laut",
  utci_sun: "UTCI, di bawah matahari langsung", utci_shade: "UTCI, di tempat teduh" };

// Small line icons for the Radar and Satellite buttons.
const SVG_ATTR = 'viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"';
const ICON_RADAR = `<svg ${SVG_ATTR}><circle cx="8" cy="8" r="6.2"/><circle cx="8" cy="8" r="3"/><path d="M8 8l4-4.2"/></svg>`;
const ICON_SAT = `<svg ${SVG_ATTR}><rect x="6.2" y="6.2" width="3.6" height="3.6" rx=".6" transform="rotate(45 8 8)"/><path d="M3.2 4.8l1.6-1.6 2 2-1.6 1.6zM9.2 10.8l1.6-1.6 2 2-1.6 1.6z"/><path d="M12.2 2.8c.9.9 1.4 2 1.5 3.2"/></svg>`;
// Tropical cyclone symbol, the one weather maps use: a filled centre with two tapering
// curved arms, turned the way the storm turns (anticlockwise north of the equator, clockwise
// south of it, so the arms are mirrored). A warned cyclone is that symbol in its intensity
// colour; a suspect area (an invest) is a dashed ring round a centre dot, as an area of
// interest is marked, in its development-chance colour.
// Points of one arm: outer edge out along a spiral, back along the inner edge, converging
// to a point. Angle runs the way the arms trail; `sense` is +1 or -1.
function stormArm(c, phase, sense, r0, k, span, w) {
  const outer = [], inner = [];
  for (let i = 0; i <= 24; i++) {
    const a = span * i / 24, th = phase + sense * a, ro = r0 + a * k;
    const ri = ro - w * Math.pow(1 - i / 24, 0.9);
    outer.push([c + ro * Math.cos(th), c + ro * Math.sin(th)]);
    inner.push([c + ri * Math.cos(th), c + ri * Math.sin(th)]);
  }
  return outer.concat(inner.reverse());
}
// `clockwise` is the southern hemisphere's sense of rotation. On a y-down canvas an angle that
// grows is clockwise on screen, so a northern (anticlockwise) storm has arms that trail with
// a growing angle.
function stormIcon(color, solid, clockwise) {
  const px = 56, c = px / 2, cv = document.createElement("canvas");
  cv.width = cv.height = px;
  const g = cv.getContext("2d", { willReadFrequently: true });
  g.lineJoin = "round"; g.lineCap = "round";
  const sense = clockwise ? -1 : 1;
  if (solid) {
    const arms = [stormArm(c, 0, sense, 6.5, 8.2, 2.6, 10), stormArm(c, Math.PI, sense, 6.5, 8.2, 2.6, 10)];
    const trace = () => { g.beginPath(); for (const arm of arms) { arm.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); } g.arc(c, c, 7, 0, Math.PI * 2); };
    trace(); g.lineWidth = 6; g.strokeStyle = "rgba(8,12,24,0.8)"; g.stroke();     // dark casing, so it reads on any basemap
    trace(); g.fillStyle = color; g.fill("nonzero");
    g.lineWidth = 1.6; g.strokeStyle = "#ffffff"; g.stroke();
    g.beginPath(); g.arc(c, c, 2.6, 0, Math.PI * 2); g.fillStyle = "#101a33"; g.fill();   // the eye
  } else {
    g.setLineDash([6, 5]);
    g.beginPath(); g.arc(c, c, 20, 0, Math.PI * 2); g.lineWidth = 7.5; g.strokeStyle = "rgba(8,12,24,0.75)"; g.stroke();
    g.beginPath(); g.arc(c, c, 20, 0, Math.PI * 2); g.lineWidth = 4; g.strokeStyle = color; g.stroke();
    g.setLineDash([]);
    g.beginPath(); g.arc(c, c, 6.5, 0, Math.PI * 2); g.fillStyle = "rgba(8,12,24,0.8)"; g.fill();
    g.beginPath(); g.arc(c, c, 4.6, 0, Math.PI * 2); g.fillStyle = color; g.fill();
  }
  return g.getImageData(0, 0, px, px);
}
// The same cyclone symbol as a small SVG for the toolbar button (northern sense).
// `south` mirrors the arms (southern hemisphere); `edge` adds a light outline, for use on a coloured chart.
function stormGlyphSVG(south = false, size = 16, fill = "currentColor", edge = "") {
  const c = 8, sense = south ? -1 : 1, arms = [stormArm(c, 0, sense, 1.9, 2.3, 2.6, 2.9), stormArm(c, Math.PI, sense, 1.9, 2.3, 2.6, 2.9)];
  const d = arms.map((arm) => "M" + arm.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join("L") + "Z").join("");
  const ring = edge ? ` stroke="${edge}" stroke-width=".7" stroke-linejoin="round"` : ' stroke="none"';
  return `<svg width="${size}" height="${size}" viewBox="0 0 16 16" aria-hidden="true" fill="${fill}"${ring}><path d="${d}"/><circle cx="8" cy="8" r="2.1"/></svg>`;
}
// The monitor's diagrams run from longitude 0 eastward round to 360 (the grids arrive starting at the
// date line): rotate each row to start at `left` degrees east of the Greenwich meridian = 0.
function rotateLon(rows, left, dlon) {
  const cols = rows[0].length, s = ((Math.round((0 - left) / dlon) % cols) + cols) % cols;
  return s ? rows.map((r) => r.slice(s).concat(r.slice(0, s))) : rows;
}
// "60°E", "180°", "120°W" for a longitude counted 0 to 360 eastward ("60°BT", "120°BB" in Indonesian).
function lonName(l, id) {
  l = ((Math.round(l) % 360) + 360) % 360;
  return l === 0 ? "0°" : l === 180 ? "180°" : l < 180 ? `${l}°${id ? "BT" : "E"}` : `${360 - l}°${id ? "BB" : "W"}`;
}
// The wave isolines end at +-30 degrees (the filter's band): they are drawn at full strength to WAVE_FADE_FROM and
// dissolve toward 30, in steps of a few opacity levels so a line is cut into only a few pieces.
const WAVE_FADE_FROM = 15, WAVE_FADE_TO = 30, WAVE_FADE_STEPS = 6;
function waveFadeLevel(lat) {
  const t = Math.min(1, Math.max(0, (WAVE_FADE_TO - Math.abs(lat)) / (WAVE_FADE_TO - WAVE_FADE_FROM)));
  return Math.round(t * t * (3 - 2 * t) * WAVE_FADE_STEPS);            // 0..STEPS, smoothstep
}
// Cut a line into runs of equal fade level: [{ level, coords }], neighbouring runs sharing their joint point.
function fadeRuns(coords) {
  const runs = [];
  let cur = null;
  for (let i = 0; i < coords.length - 1; i++) {
    const lvl = waveFadeLevel((coords[i][1] + coords[i + 1][1]) / 2);
    if (!cur || cur.level !== lvl) { cur = { level: lvl, coords: [coords[i]] }; runs.push(cur); }
    cur.coords.push(coords[i + 1]);
  }
  return runs.filter((r) => r.level > 0);
}
const CYCLONE_FILL = "#e11d48";   // the cyclone mark on the OLR monitor: a red that neither the blue/brown shading nor the black wave lines use
const CYCLONE_DAYS = 5;   // how many of the newest observed days get cyclone marks on the OLR monitor
const SAT_BLANK = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const RADAR_LABEL = ICON_RADAR + '<span class="lbl">Radar</span>';
const SAT_LABEL = ICON_SAT + '<span class="lbl">Satellite IR</span>';
const ICON_MJO = `<svg ${SVG_ATTR}><path d="M1.5 9.5c1.6-3.4 3.2-3.4 4.8 0s3.2 3.4 4.8 0 2.2-2.4 3.4-1.2"/><path d="M2 12.8h12" opacity=".5"/></svg>`;
const MJO_LABEL = ICON_MJO + "MJO";

class App {
  constructor() {
    this.textures = new Map();
    this.pending = new Map();
    this.layer = "wind";
    this.legendInfo = false;  // is the explanation under the legend open
    // Always starts closed: the explanation is long, so it only opens when asked for.
    this.preset = null;       // id in PRESETS, or null for the plain layer buttons
    this.stepIndex = 0;       // forecast-step units (may be fractional); what the weather layers read
    // The slider runs along `axis`: normally the forecast steps; with the
    // satellite on, the last few hours of satellite frames first (10-minute
    // steps), then the forecast steps after them. `pos` is the slider position
    // (float while playing); stepIndex is derived from it, so the weather field
    // always matches the time shown. See buildAxis().
    this.axis = null;
    this.pos = 0;
    this.stepFromURL = false;
    this.satShown = null;     // the frame currently in the map's image source
    this.satSwap = 0;         // latest-wins token for frame swaps while scrubbing
    this.satBad = new Set();  // images that failed to load; dropped from the axis
    this.playing = false;
    this.quality = new Quality();   // how much drawing this device can take (web/map/quality.js)
    this.terrainOn = false;   // relief shading (AWS Terrain Tiles); ?terrain=1
    this.tcOn = false;        // heat stress adjusted to the ground height under each pixel; always on in Heat stress (tcAlways), so no button
    this.uvOn = false;        // heat preset: UV index hatching off by default; uv=1 in the link or the UV button turns it on
    this.rainOn = true;       // synoptic overview: heavy-rain areas outlined and clickable; rain=0 hides them
    this.capeOn = false;      // synoptic overview: most-unstable CAPE shown as context over the rain, off by default; cape=1 in the link or the button turns it on
    this.ensOn = false;       // the meteogram's ensemble rain-chance strip (the Ensemble button in the panel; ens=1 in the link)
    this.so2On = false;       // Mountain hiking: the volcanic SO2 shading and its key: off by default; so2=1 in the link or the button turns them on (the panel tile stays)
    this.auroraOn = true;     // stargazing preset: aurora overlay; #aurora=0 turns it off
    this.lightsOn = true;     // stargazing preset: light-glow overlay; #lights=0 turns it off
    this.dayMaskOn = true;    // stargazing preset: always whites out the part of the map still in daylight or twilight (no toggle)
    this.shadeOn = false;     // heat preset: UTCI in shade instead of direct sun; ?shade=1
    this.frontsOn = true;     // fronts on Synoptic overview; ?fronts=0 hides them
    this.lowsOn = true;       // tracks of the model's low-pressure centres, on by default in Synoptic overview; ?lows=0 hides them
    this.tropicalOn = true;   // JTWC invests and warned cyclones; ?storms=0 hides them
    this.tropical = null;
    this.useUTC = tzStore.get() === "utc";
    this.gridOn = true;
    this.labelsOn = true;
    this.windOn = true;       // wind particles (the streaks), on or off
    this.nightOn = false;     // day/night lines (terminator, twilight, sun)
    this.globeOn = true;      // 3D globe view, the default; globe=0 in the link or the globe button gives the flat map
    this.labelLayerIds = [];
    // Radar overlay: BMKG radar frames built by pipeline/bmkg_radar.py and
    // served from ${DATA}/radar/. The browser never calls BMKG directly.
    this.radarOn = false;
    // Satellite (Himawari-9 infrared): real imagery built every ten minutes by
    // pipeline/himawari.py and published next to the forecast data, under sat/.
    this.satOn = false;
    // MJO monitor: observed OLR anomaly built daily by pipeline/olr_anom.py, under olr/.
    // The button stays hidden until olr/manifest.json exists.
    this.mjoOn = false;
    this.mjoLoaded = false;
    this.mjoLoading = false;
    this.mjoManifest = null;
    this.mjoDay = 0;
    this.mjoSwap = 0;
    this.waveOn = { mjo: true, kelvin: true, er: true, mrg: true };   // which wave isolines are drawn (#waves=)
    this.hovBand = null;                                               // latitude band of the monitor's diagram (#band=), null = the published default
    this.bandData = new Map();                                         // band id -> its published diagram file, once fetched
    this.cyclonesOn = true;                                            // cyclone marks on the monitor's diagram (#cy=0 hides them)
    this.chiOn = true;          // the MJO's divergent wind particles in Equatorial waves (#chi=0 turns them off)
    this.chiTex = new Map();    // day file -> texture; this.chiPending: files on their way
    this.chiPending = new Set();
    this.shadeWaves = false;   // the map shading: false = the total OLR anomaly, true = the four waves added together (#shade=waves)
    this.mjoShade = true;      // the OLR-anomaly shading: always on in the Convection preset (no switch)
    this.waveCache = new Map();
    this.waveSwap = 0;
    this.boxOn = false;       // the MJO monitor box (panel) in the Convection preset: off by default (#box=1 or the Monitor button shows it)
    this.satLoaded = false;
    this.satLoading = false;
    this.satManifest = null;
    this.satFrame = null;
    this.radarLoaded = false;
    this.radarLoading = false;
    this.radarLayerIds = [];
    this.radarManifest = null;
  }

  async boot() {
    let latest;
    try {
      latest = await this.fetchJSON(`${MODEL_BASE}/latest.json`);
    } catch (err) {
      if (MODEL !== "aifs") throw err;
      MODEL = "ifs"; MODEL_BASE = DATA;          // AIFS not published (yet): show IFS rather than nothing
      latest = await this.fetchJSON(`${MODEL_BASE}/latest.json`);
    }
    this.manifest = await this.fetchJSON(`${MODEL_BASE}/${latest.manifest}`);
    this.runPrefix = `${MODEL_BASE}/runs/${this.manifest.run}`;
    this.steps = this.manifest.steps;
    this.runStart = this.parseRun(this.manifest.run);

    this.loadGeoIndex();      // a few hundred bytes; settled long before the lines are added
    // Is there observed OLR (MJO monitor)? Asked before the URL is read and the presets are listed,
    // because the Convection preset and ?mjo=1 depend on the answer. A 404 means "not published".
    this.mjoProbe = this.probeMjo();
    const where = new URLSearchParams(location.hash.slice(1)).get("at") ? null : this.visitorView();   // asked beside the others, used only without a view in the link
    this.ensProbe = this.probeEns();          // only the meteogram uses it, and waits for it there (ensSeries)
    await this.mjoProbe;
    this.readURL();
    this.fetchFirstFrame();
    if (!this.view) this.view = await where;
    this.buildChrome();
    this.startMap();
    this.tour = initTour({
      lang: () => this.hikeLang,
      setLang: (id) => this.hikeSetLang(id),
      preset: () => this.preset,
      layersOpen: () => document.getElementById("vars").dataset.collapsed !== "true",
      setLayers: (open) => this.setVarsOpen(open),
      target: (preset, last) => this.tourTarget(preset, last),
      press: (t) => (t.el ? t.el.click() : t.far ? this.heatSelect(t.far, true)
        : this.map.fire("click", { point: this.map.project(t.lngLat), lngLat: t.lngLat, originalEvent: new MouseEvent("click") })),
      panel: (preset) => {
        const el = document.getElementById(preset === "convection" ? "mjo" : preset === "astro" ? "meteo" : "hike");
        return el && !el.hidden ? el : null;
      },
      onMove: (cb) => { this.map.on("move", cb); return () => this.map.off("move", cb); },
      // Whether the run and model have the switches a preset tip names.
      has: (key) => {
        const m = this.manifest;
        if (key === "synopticParts") return !!(m.fronts && m.layers.mucape);
        if (key === "sunShadeUv") return !!(m.layers.utci_shade && m.layers.uvi);
        return !!(this.astro && this.astro.aurora && this.astro.lights);
      },
    });
  }

  // Where to open the map for someone with no view in the link. Indonesia keeps
  // the national view; anywhere else opens on the visitor's region (about 1,000 km
  // across), from the location Cloudflare derives from the request (/api/where).
  // The answer is waited for only briefly: a slow or missing answer means the
  // default view, never a delayed map. `?geo=35.7,139.7,JP` previews another visitor.
  async visitorView() {
    try {
      const q = new URLSearchParams(location.search).get("geo");
      let w;
      if (q) {
        const [lat, lon, country] = q.split(",");
        w = { lat: +lat, lon: +lon, country };
      } else {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 800);
        const res = await fetch("/api/where", { signal: ctl.signal, cache: "no-store" });
        clearTimeout(timer);
        if (!res.ok || !/json/.test(res.headers.get("content-type") || "")) return null;
        w = await res.json();
      }
      if (!w || w.country === "ID" || !Number.isFinite(w.lat) || !Number.isFinite(w.lon)) return null;
      if (Math.abs(w.lat) > 85) return null;
      return [w.lon, w.lat, 5];
    } catch {
      return null;
    }
  }

  // Bahasa Indonesia for the chrome: buttons, tooltips, aria-labels and the short structural text (legends,
  // captions). `this.hikeLang` is the one language flag for the whole page (it already drove the Mountain
  // hiking and Heat stress panels); `tr` stays in English whenever no `id` text is given, per the house rule
  // that an unclear or needlessly technical Indonesian rendering is worse than the English term.
  tr(en, id) {
    return this.hikeLang === "id" && id ? id : en;
  }

  // Registers one element's text, aria-label, title or other attribute for translation, and applies it now.
  // `attr` is "text" for textContent, else the attribute name (title, aria-label, data-tip...). Elements built
  // once at boot (buildChrome) need this so a later language toggle can still find and relabel them; elements
  // repainted on every relevant change can just call `this.tr(en, id)` inline instead.
  label(el, attr, en, id) {
    if (!el) return;
    (this._i18nTargets || (this._i18nTargets = [])).push({ el, attr, en, id });
    this.relabel(el, attr, en, id);
  }

  relabel(el, attr, en, id) {
    const v = this.tr(en, id);
    if (attr === "text") el.textContent = v;
    else if (attr === "textnode") el.nodeValue = v;   // el is a plain Text node, not an Element
    else el.setAttribute(attr, v);
  }

  // Re-applies every registered chrome label, then repaints the pieces that build their own text on
  // every change anyway (so they pick up the new language too). Called at boot and on every toggle.
  applyChromeLang() {
    for (const t of this._i18nTargets || []) this.relabel(t.el, t.attr, t.en, t.id);
    document.documentElement.lang = this.hikeLang === "id" ? "id" : "en";
    this.paintLayerButtons();
    // The value box's name, which is otherwise only painted on a layer or preset change.
    if (this.manifest) {
      if (this.olrLabelOn) document.getElementById("readout-label").textContent = this.tr("OLR anomaly", "Anomali OLR");
      else this.paintReadoutLabel();
    }
    this.paintLegend && this.paintLegend();
    this.paintCredit && this.paintCredit();   // also repaints #runinfo (paintRunInfo)
    this.paintShadeButton && this.paintShadeButton();
    this.paintUvButton && this.paintUvButton();
    this.paintCapeButton && this.paintCapeButton();
    this.paintRainButton && this.paintRainButton();
    this.paintSo2Button && this.paintSo2Button();
    this.paintBoxButton && this.paintBoxButton();
    this.paintAstroButtons && this.paintAstroButtons();
    this.paintFrontButton && this.paintFrontButton();
    this.paintVarsTitle && this.paintVarsTitle();
    this.buildTicks && this.axis && this.buildTicks();
    this.onTimeChange && this.onTimeChange();
    if (this.meteoData) this.drawMeteo();
    if (this.mjoManifest && document.getElementById("mjo")) this.paintMjoPanel();   // also when closed, so it reopens in this language
    if (this.hikeSel) this.hikePanel();
    if (this.heatSel) this.heatPanel();
    if (this.rainSel) this.rainPanel();
    this.updateFrontPanel();
    if (this.explainShown) this.showExplain();
    if (this.tour) this.tour.relang();
  }

  locateMe(btn) {
    const fail = (why) => {
      console.warn("location unavailable:", why);
      btn.title = this.tr("Location unavailable (check the browser's permission for this site)", "Lokasi tidak tersedia (periksa izin peramban untuk situs ini)");
      btn.classList.add("err");
      setTimeout(() => { btn.classList.remove("err"); btn.title = this.tr("Zoom to my location", "Perbesar ke lokasi saya"); }, 3500);
    };
    if (!navigator.geolocation) return fail("not supported");
    btn.classList.add("busy");
    navigator.geolocation.getCurrentPosition((pos) => {
      btn.classList.remove("busy");
      const c = [pos.coords.longitude, pos.coords.latitude];
      this.map.flyTo({ center: c, zoom: Math.max(this.map.getZoom(), 7), duration: 1200 });
      // A dot on the spot, kept for the rest of the visit.
      if (!this.map.getSource("me")) {
        this.map.addSource("me", { type: "geojson", data: { type: "Point", coordinates: c } });
        this.map.addLayer({ id: "me-halo", type: "circle", source: "me", paint: { "circle-radius": 11, "circle-color": "#2d6cf6", "circle-opacity": 0.25 } });
        this.map.addLayer({ id: "me", type: "circle", source: "me", paint: { "circle-radius": 5.5, "circle-color": "#2d6cf6", "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
      } else this.map.getSource("me").setData({ type: "Point", coordinates: c });
    }, (err) => { btn.classList.remove("busy"); fail(err.message); }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 });
  }

  // Start the first forecast picture now, not when MapLibre has built the map and asks for it: on a slow phone
  // that is seconds later. textureFor then finds the same address already on its way or in the browser's cache.
  // Skipped for a tiled layer (TILED_LAYERS): the map, and so the view it will fetch tiles for, does not exist
  // yet here, so there is no "same address" for textureFor to find; fetching the old global picture anyway
  // would cost bytes tiling exists to avoid.
  fetchFirstFrame() {
    const item = this.renderStack().find((i) => i.kind !== "particles" && this.manifest.layers[dataOf(i)]);
    if (!item) return;
    const name = dataOf(item), src = this.fieldSource(name);
    const coarse = FIELD_SOURCE[name] === src ? name : src;                   // the coarse one first, as in shadeFrame
    if (TILED_LAYERS.has(coarse) && this.manifest.layers[coarse].tiles) return;
    const img = this.firstImage = new Image();
    img.crossOrigin = "anonymous";
    img.src = this.fieldUrl(coarse, this.steps[Math.floor(this.stepIndex)]);
  }

  // After the frame rate has shown the device to be slower than assumed.
  applyQuality() {
    if (this.map) this.map.setPixelRatio(this.quality.pixelRatio());
  }

  async fetchJSON(url) {
    const early = window.klimatikalEarly && window.klimatikalEarly.get(url);     // started in the page head (map-early.js)
    if (early) {
      window.klimatikalEarly.delete(url);
      try { return await early; } catch { /* ask again below */ }
    }
    return retryOnce(async () => {
      const res = await fetch(url, { cache: "no-cache" });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
      return res.json();
    });
  }

  parseRun(id) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2})Z$/.exec(id);
    if (!m) return new Date();
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4]));
  }

  validAt(index) {
    return new Date(this.runStart.getTime() + this.steps[index] * 3600e3);
  }

  // Which copies of the world are visible, so particles repeat when zoomed out.
  worldShifts() {
    if (!this.map) return [0];
    const b = this.map.getBounds();
    const west = Math.floor((b.getWest() + 180) / 360);
    const east = Math.floor((b.getEast() + 180) / 360);
    const out = [];
    for (let i = west; i <= east && out.length < 5; i++) out.push(i);
    return out.length ? out : [0];
  }

  textureFor(layer, index, quiet = false) {
    const step = this.steps[Math.max(0, Math.min(this.steps.length - 1, index))];
    const key = `${layer}/${step}`;
    if (this.textures.has(key)) {
      // Re-insert so the Map stays in order of last use (oldest first): trimTextures drops from the front.
      const t = this.textures.get(key);
      this.textures.delete(key); this.textures.set(key, t);
      return t;
    }
    // Only the frame on screen counts as loading: the ones fetched ahead for playing do not. That includes a frame
    // that was already on its way as a prefetch when the slider (or playback) reached it, so this runs before the
    // pending check; markLoading(key, false) clears it when that same request ends.
    // `quiet`: a refinement fetched while a coarser picture is already on screen (see shadeFrame) is not "loading".
    if (index === Math.floor(this.stepIndex) && !quiet) this.markLoading(key, true);
    if (!this.pending.has(key)) {
      const p = this.sourceFor(layer, step).then((loaded) => {
        if (this.gl) {
          const lspec = this.manifest.layers[layer], enc = lspec && lspec.encoding;
          // a layer with "terrain" carries two more values per cell in G and B: keep all four channels
          this.textures.set(key, texture(this.gl, loaded, this.gl.REPEAT, lspec && lspec.terrain ? 0 : enc === "scalar8" ? 1 : enc ? 2 : 0));
          this.trimTextures();
          this.map && this.map.triggerRepaint();
        }
        this.pending.delete(key); this.markLoading(key, false);
      }).catch((err) => {
        console.warn(err); this.pending.delete(key); this.markLoading(key, false);
        // Report the first failure of a visit: a browser that cannot decode the pictures (WebP needs Safari 14 or
        // newer) would otherwise show an empty map with nothing in the error table.
        if (!this.fieldFailReported) {
          this.fieldFailReported = true;
          window.klimatikalReport?.("report", err, `field picture failed (${this.manifest.format || "png"})`);
        }
      });
      this.pending.set(key, p);
    }
    return null;
  }

  // One field picture, or, for a tiled layer (TILED_LAYERS) in the common case (flat map, one world, a
  // regional view), a mosaic of only the tiles the view needs (docs/wind-tiling-plan.md): same bytes the
  // shader always decoded, built from fewer bytes over the network. Falls back to the single picture this
  // always fetched — the globe, a wide or wrapped view, an older run, or any other layer — so that case
  // cannot regress.
  sourceFor(layer, step) {
    const meta = this.manifest.layers[layer] && this.manifest.layers[layer].tiles;
    if (meta && TILED_LAYERS.has(layer)) return this.tiledMosaic(layer, step, meta);
    return this.fieldImage(layer, step);
  }

  // One field picture, as a browser Image: the old single-picture fetch, also tiledMosaic's fallback when
  // the view needs (almost) every tile anyway, so that case is one request instead of the whole grid.
  fieldImage(layer, step) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";          // required: the data is on another origin
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`failed to load ${layer}/${step}`));
      // ?v=: the files are cached for a year under a name that survives a forced rebuild of the same run, so the
      // pipeline revision is part of the address (the origin ignores it). Without it a stale copy pairs with a
      // newer manifest.
      img.src = this.fieldUrl(layer, step);
    });
  }

  // The tile rectangle the current view needs: desiredTileRect() (map/tiles.js) given this view's bounds,
  // globe state and world copies, or null for its fallback cases (the globe, a wide or wrapped view).
  currentTileRect(meta) {
    if (!this.map) return null;
    const b = this.map.getBounds();
    return desiredTileRect({
      bounds: { west: b.getWest(), east: b.getEast(), south: b.getSouth(), north: b.getNorth() },
      globeOn: this.globeOn,
      shifts: this.worldShifts(),
      meta,
    });
  }

  // One tile's picture, fetched once and kept (a few hundred KB over an Indonesia-sized view): a later call
  // for the same layer, step and tile is free, network or not.
  tileImage(layer, step, ty, tx) {
    if (!this.tileImages) this.tileImages = new Map();
    const key = `${layer}/${step}/${ty}-${tx}`;
    if (this.tileImages.has(key)) return this.tileImages.get(key);
    const p = new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`failed to load tile ${key}`));
      img.src = tileUrl(this.runPrefix, layer, step, ty, tx, this.manifest.revision);
    });
    p.catch(() => this.tileImages.delete(key));     // a failed tile is tried again next time, not remembered as failed
    this.tileImages.set(key, p);
    return p;
  }

  // A canvas the size of the global picture (so the shader's existing dataUV() needs no change), filled with
  // this layer's "no signal" colour (map/tiles.js#fillColor), with every needed tile drawn onto it at its own
  // place: everywhere not fetched reads as calm, not as whatever byte 0 happens to decode to. When the view
  // needs (almost) every tile anyway, currentTileRect() returns null and fieldImage() is used instead: one
  // request for the whole picture, not one per tile (fixes a bug where this fetched all 19 x 36 tiles there).
  async tiledMosaic(layer, step, meta) {
    const rect = this.currentTileRect(meta);
    if (!rect) return this.fieldImage(layer, step);
    const tiles = tilesIn(rect);
    const images = await Promise.all(tiles.map(([ty, tx]) => this.tileImage(layer, step, ty, tx)));
    const g = this.manifest.grid, cells = meta.tile_cells;
    const canvas = document.createElement("canvas");
    canvas.width = g.width; canvas.height = g.height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = fillColor(this.manifest.layers[layer].encoding);
    ctx.fillRect(0, 0, g.width, g.height);
    tiles.forEach(([ty, tx], i) => ctx.drawImage(images[i], tx * cells, ty * cells));
    return canvas;
  }

  // Called on moveend/zoomend: a cached texture for a tiled layer is a mosaic of whatever the view needed when
  // it was built. If the view now needs tiles outside that (or needs the globe/full fallback, or no longer
  // does), the cached texture is stale; drop it so textureFor rebuilds it, from the tile cache, not necessarily
  // the network. Evicts even a pure zoom-in, where the old mosaic was already enough: simpler, and tiles already
  // in tileImage's cache make the rebuild free.
  refreshTiledCoverage() {
    if (!this.manifest) return;
    this.tileRectSig = this.tileRectSig || {};
    for (const layer of TILED_LAYERS) {
      const meta = this.manifest.layers[layer] && this.manifest.layers[layer].tiles;
      if (!meta) continue;
      const rect = this.currentTileRect(meta);
      const sig = rect ? `${rect.ty0},${rect.ty1},${rect.tx0},${rect.tx1}` : "all";
      if (this.tileRectSig[layer] === sig) continue;
      this.tileRectSig[layer] = sig;
      for (const key of [...this.textures.keys()]) {
        if (!key.startsWith(`${layer}/`)) continue;
        if (this.gl) this.gl.deleteTexture(this.textures.get(key));
        this.textures.delete(key);
      }
    }
  }

  // A small "Loading" note while a frame the map is waiting for is on its way: switching layers left an empty
  // map for a few seconds, which looked broken. The note fades in only after a short delay (index.html), so a
  // frame from the cache does not flash it.
  markLoading(key, on) {
    if (!this.loadingKeys) this.loadingKeys = new Set();
    if (on === this.loadingKeys.has(key)) return;      // textureFor asks every frame it draws: do nothing when unchanged
    if (on) this.loadingKeys.add(key); else this.loadingKeys.delete(key);
    const el = document.getElementById("field-loading");
    if (el) el.hidden = this.loadingKeys.size === 0;
  }

  // Every forecast frame is a 1440 x 721 texture, about 4 MB of GPU memory, and there are 49 steps
  // by up to 15 layers. Keep only the most recently used ones: about ten steps for each layer that
  // is on screen (the frame being drawn, the one it blends with, a few ahead for playing), and
  // free the rest. A frame that is needed again is fetched from the browser's cache.
  neededLayers() {
    const names = new Set();
    for (const item of this.renderStack()) {
      const n = item.kind === "particles" ? item.layer : dataOf(item);
      names.add(this.fieldSource(n)); names.add(n);
      if (item.tint) names.add(item.tint.layer);
      if (item.ptype) names.add(this.typeSource());
    }
    return names;
  }

  // Where the precipitation type comes from: the run's own ptype layer, or, when the run has none (the
  // AIFS model does not publish it), the 2 m temperature, from which the shader estimates it.
  typeSource() { return this.manifest.layers.ptype ? "ptype" : "temp"; }
  // Shader mode for the type (see FIELD_FS): 1 ECMWF codes, 2 from temperature, 3 snow share from snowfall.
  typeMode() {
    const l = this.manifest.layers.ptype;
    return !l ? 2 : l.encoding === "scalar8" ? 1 : 3;
  }

  trimTextures() {
    const cap = Math.max(24, 10 * this.neededLayers().size);
    while (this.textures.size > cap) {
      const oldest = this.textures.keys().next().value;
      if (this.gl) this.gl.deleteTexture(this.textures.get(oldest));
      this.textures.delete(oldest);
    }
  }

  // What to draw: the chosen preset's stack, or (no preset) the selected layer
  // with wind particles over it, which is how the page always behaved.
  toggleOn(id) { return id === "uv" ? this.uvOn : id === "cape" ? this.capeOn : id === "aurora" ? this.auroraOn : id === "lights" ? this.lightsOn : true; }

  renderStack() {
    const preset = this.preset && PRESETS[this.preset];
    if (preset && preset.observed === "mjo" && this.chiOn && this.chiDay()) return [CHI_ITEM];
    // A toggle item's own layer may be missing (e.g. mucape on an AIFS run): checked here too, not just at the
    // button (paintCapeButton), so a stale toggle state or URL param from another run can never ask the GPU to
    // draw a layer the current manifest does not have.
    if (preset) return preset.stack.some((i) => i.toggle) ? preset.stack.filter((i) => !i.toggle || (this.toggleOn(i.toggle) && this.manifest.layers[dataOf(i)])) : preset.stack;
    // the same objects until the layer changes, so the drawing code can tell that nothing did
    if (!this.plainStack || this.plainStack[0].ramp !== this.layer) this.plainStack = [{ kind: "fill", ramp: this.layer }, { kind: "particles", layer: "wind" }];
    return this.plainStack;
  }

  // Contour spacing for the current zoom: the last [minZoom, interval] row reached.
  contourInterval(item) {
    const z = this.map ? this.map.getZoom() : 0;
    let v = item.intervalByZoom[0][1];
    for (const [minZoom, interval] of item.intervalByZoom) if (z >= minZoom) v = interval;
    return v;
  }

  // --- contour labels -------------------------------------------------------
  // The coloured lines are drawn by the GPU and have no geometry, so the
  // numbers on them come from tracing the same field on the CPU and handing the
  // polylines to a MapLibre symbol layer that writes along them. It follows the
  // preset (off when the preset has no labelled contour), the view, the zoom
  // (line spacing) and the time.
  contourLabelItem() {
    const p = this.preset && PRESETS[this.preset];
    return p && p.stack.find((i) => i.kind === "contour" && i.labelEvery);
  }

  scheduleContourLabels() {
    // While the slider plays this is called every frame, and a debounce would
    // never fire: the numbers, H / L and fronts would stay on the first frame
    // until you pause. Run at most every 300 ms instead, and always the fronts.
    if (this.playing) {
      this.updateFronts(); this.updateLows();
      const now = performance.now();
      if (!this.clLast || now - this.clLast > 300) {
        this.clLast = now;
        this.updateContourLabels(); this.updateHazard();
      }
      return;
    }
    clearTimeout(this.clTimer);
    this.clTimer = setTimeout(() => { this.updateContourLabels(); this.updateHazard(); this.updateFronts(); this.updateLows(); }, 150);
  }

  // The layer's values as a Float32Array on the PNG's own grid. Cached, newest
  // few only: a grid is 4 MB.
  async valueGrid(layer, index) {
    const step = this.steps[Math.max(0, Math.min(this.steps.length - 1, index))];
    const key = `${layer}/${step}`;
    this.gridCache = this.gridCache || new Map();
    if (this.gridCache.has(key)) return this.gridCache.get(key);
    const spec = this.manifest.layers[layer];
    const img = new Image();
    img.crossOrigin = "anonymous";
    await new Promise((resolve, reject) => {
      img.onload = resolve; img.onerror = () => reject(new Error(`failed to load ${key}`));
      img.src = this.fieldUrl(layer, step);
    });
    const cv = document.createElement("canvas");
    cv.width = img.naturalWidth; cv.height = img.naturalHeight;
    const cx = cv.getContext("2d", { willReadFrequently: true });
    cx.drawImage(img, 0, 0);
    const px = cx.getImageData(0, 0, cv.width, cv.height).data;
    const out = new Float32Array(cv.width * cv.height);
    const g = spec.gamma || 1, span = spec.max - spec.min, wide = spec.encoding === "scalar16";
    for (let n = 0; n < out.length; n++) {
      const unit = wide ? (px[n * 4] * 256 + px[n * 4 + 1]) / 65535 : px[n * 4] / 255;
      out[n] = Math.pow(unit, g) * span + spec.min;
    }
    let grid = out;
    if (wide) {                                   // same smoothing as the contour shader: the cell and four around it, ISO_BLUR away
      const w = cv.width, h = cv.height, R = ISO_BLUR;
      grid = new Float32Array(out.length);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        grid[y * w + x] = 0.2 * (out[y * w + x]
          + out[y * w + Math.max(0, x - R)] + out[y * w + Math.min(w - 1, x + R)]
          + out[Math.max(0, y - R) * w + x] + out[Math.min(h - 1, y + R) * w + x]);
      }
    }
    this.gridCache.set(key, grid);
    while (this.gridCache.size > 6) this.gridCache.delete(this.gridCache.keys().next().value);
    return grid;
  }

  async updateContourLabels() {
    const map = this.map, src = map && map.getSource("contour-labels");
    if (!src) return;
    const item = this.contourLabelItem();
    const empty = { type: "FeatureCollection", features: [] };
    if (!item) {
      if (this.clKey) { this.clKey = null; src.setData(empty); const ex = map.getSource("contour-extrema"); if (ex) ex.setData(empty); }
      return;
    }

    const g = this.manifest.grid, res = 360 / g.width;
    const step = Math.max(this.contourInterval(item), item.labelEvery);
    const b = map.getBounds(), pad = 6;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const x0 = clamp(Math.floor((b.getWest() - pad + 180) / res), 0, g.width - 2);
    const x1 = clamp(Math.ceil((b.getEast() + pad + 180) / res), x0 + 1, g.width - 1);
    const y0 = clamp(Math.floor((90 - (b.getNorth() + pad)) / res), 0, g.height - 2);
    const y1 = clamp(Math.ceil((90 - (b.getSouth() - pad)) / res), y0 + 1, g.height - 1);
    const key = [item.layer, step, Math.round(this.stepIndex * 4), x0, x1, y0, y1].join();
    if (key === this.clKey) return;
    const token = this.clToken = (this.clToken || 0) + 1;

    const i = Math.floor(this.stepIndex), blend = this.stepIndex - i;
    let A, B;
    try { [A, B] = await Promise.all([this.valueGrid(item.layer, i), this.valueGrid(item.layer, i + 1)]); }
    catch (err) { console.warn("contour labels unavailable", err); return; }
    if (token !== this.clToken) return;                // a newer request superseded this one

    const ww = x1 - x0 + 1, wh = y1 - y0 + 1, vals = new Float32Array(ww * wh);
    for (let y = 0; y < wh; y++) for (let x = 0; x < ww; x++) {
      const n = (y0 + y) * g.width + x0 + x;
      vals[y * ww + x] = A[n] + (B[n] - A[n]) * blend;
    }
    const features = [];
    for (const [level, lines] of traceContours(vals, ww, wh, step)) {
      for (const line of lines) {
        if (line.length < 8) continue;                 // a speck: no room for a number
        features.push({ type: "Feature", properties: { t: String(level), v: level }, geometry: { type: "LineString",
          coordinates: smoothLine(line).map(([x, y]) => [-180 + (x0 + x) * res, 90 - (y0 + y) * res]) } });
      }
    }
    const points = [];
    if (item.extrema) {
      for (const e of findExtrema(vals, ww, wh, item.extrema.radius, item.extrema.depth)) {
        points.push({ type: "Feature", properties: { k: e.kind, v: String(Math.round(e.v)), d: e.depth },
          geometry: { type: "Point", coordinates: [-180 + (x0 + e.x) * res, 90 - (y0 + e.y) * res] } });
      }
    }
    this.clKey = key;
    src.setData({ type: "FeatureCollection", features });
    const ex = map.getSource("contour-extrema");
    if (ex) ex.setData({ type: "FeatureCollection", features: points });
  }

  // The label layer sits under the place names, so a town always wins a collision.
  addContourLabels() {
    const map = this.map;
    const ci = Object.values(PRESETS).flatMap((p) => p.stack).find((i) => i.kind === "contour" && i.labelEvery);
    const ramp = RAMPS[ci.ramp];
    map.addSource("contour-labels", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({
      id: "contour-labels", type: "symbol", source: "contour-labels",
      layout: {
        "symbol-placement": "line", "symbol-spacing": 260, "text-field": ["get", "t"],
        "text-font": ["Open Sans Semibold"], "text-max-angle": 45, "text-padding": 3,
        // Town names are 11.5 px (13 for capitals) at every zoom. These are a
        // step smaller and grow a little with zoom, topping out at 83% of a town.
        "text-size": ["interpolate", ["linear"], ["zoom"], 2, 8, 6, 9.5],
      },
      paint: { "text-color": ["interpolate", ["linear"], ["get", "v"],
                 ...ramp.stops.flatMap(([v, c]) => [v, `rgb(${c[0]},${c[1]},${c[2]})`])],
               "text-halo-color": "rgba(8,12,24,0.9)",
               "text-halo-width": 1.3, "text-halo-blur": 0.3 },
    });
    // H and L at the centres of high and low, in the ends of the contour colour
    // ramp (red high, blue low), with the height under the letter. Deeper
    // centres win a collision.
    const end = (i) => { const c = ramp.stops[i][1]; return `rgb(${c[0]},${c[1]},${c[2]})`; };
    map.addSource("contour-extrema", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({
      id: "contour-extrema", type: "symbol", source: "contour-extrema",
      layout: {
        "text-field": ["format", ["get", "k"], { "font-scale": 1 }, "\n", {}, ["get", "v"], { "font-scale": 0.5 }],
        "text-font": ["Open Sans Semibold"], "text-size": ["interpolate", ["linear"], ["zoom"], 2, 10.5, 6, 15],
        "text-line-height": 1, "text-padding": 5, "symbol-sort-key": ["-", 0, ["get", "d"]],
      },
      paint: { "text-color": ["case", ["==", ["get", "k"], "H"], end(ramp.stops.length - 1), end(0)],
               "text-halo-color": "rgba(8,12,24,0.92)", "text-halo-width": 1.6, "text-halo-blur": 0.3 },
    });
    // An L opens the low's panel, like a dot on a low track (which takes the click when both are there).
    map.on("click", "contour-extrema", (e) => {
      const f = e.features && e.features[0], hit = this.frontAt(e.point);
      if (this.meteoOn || this.preset !== "synoptic" || !f || f.properties.k !== "L" || (hit && hit.layer.id !== "contour-extrema")) return;
      const [lon, lat] = f.geometry.coordinates;
      this.frontSelect({ kind: "low", id: null, lon, lat, hpa: Number(f.properties.v), step: Math.round(this.stepIndex) });
    });
  }

  // The ramp that names the colours of the value the readout and place labels show: the preset's own when it has
  // one (Mountain hiking draws UTCI with cold classes on the same data), otherwise the layer's.
  rampKey() {
    const p = this.preset && PRESETS[this.preset];
    return (p && p.labelRamp) || this.layer;
  }

  hazardSpec() {
    const p = this.preset && PRESETS[this.preset];
    return p && p.hazard;
  }

  // Warning symbols over the areas at or above the hazard level. The visible
  // cells are binned into blocks of about blockPx screen pixels (a block is hot
  // if any cell in it reaches the level), hot blocks within one block of each
  // other are joined, and each joined area gets one symbol at the hot block
  // nearest its centre of mass, labelled with its peak. The block size follows
  // the zoom, which is what makes the grouping dynamic.
  async updateHazard() {
    this.updateHeatAreas();
    this.updateRainAreas();
    const map = this.map, src = map && map.getSource("hazard"), ssrc = map && map.getSource("sweat");
    if (!src) return;
    const h = this.hazardSpec(), sw = this.sweatSpec();
    const empty = { type: "FeatureCollection", features: [] };
    const ok = (s) => s && this.manifest.layers[s.layer];
    if (!ok(h) && !ok(sw)) {
      if (this.hzKey) { this.hzKey = null; src.setData(empty); if (ssrc) ssrc.setData(empty); }
      return;
    }
    const marks = RAMPS[PRESETS[this.preset].main].marks || [];
    const level = ok(h) ? (marks.find(([, name]) => name === h.level) || [Infinity])[0] : Infinity;
    const extreme = (marks[marks.length - 1] || [Infinity])[0];

    const g = this.manifest.grid, res = 360 / g.width;
    const pxPerCell = 512 * Math.pow(2, map.getZoom()) / 360 * res;
    // With the height adjustment drawing, hot spots are smaller than a 0.25 degree cell, so the heat blocks keep their
    // true screen size (a fraction of a cell when zoomed in) instead of being at least one cell. Sweat drops stay raw.
    const useTc = !!ok(h) && this.tcActive(this.fieldSource(h.layer));
    const kBase = Math.max(1, Math.round(((h || sw).blockPx) / pxPerCell));
    const kH = useTc ? Math.max(0.02, h.blockPx / pxPerCell) : kBase;
    const b = map.getBounds(), pad = 2;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const x0 = clamp(Math.floor((b.getWest() - pad + 180) / res), 0, g.width - 1);
    const x1 = clamp(Math.ceil((b.getEast() + pad + 180) / res), x0, g.width - 1);
    const y0 = clamp(Math.floor((90 - (b.getNorth() + pad)) / res), 0, g.height - 1);
    const y1 = clamp(Math.ceil((90 - (b.getSouth() - pad)) / res), y0, g.height - 1);
    const key = [this.fieldSource((h || sw).layer), level, sw ? sw.level : 0, kBase, kH.toFixed(3), Math.round(this.stepIndex * 4), x0, x1, y0, y1,
                 useTc ? `${this.tcKey}/${Math.round(this.tcAmount() * 10)}` : "raw"].join();
    if (key === this.hzKey) return;
    const token = this.hzToken = (this.hzToken || 0) + 1;

    const i = Math.floor(this.stepIndex), blend = this.stepIndex - i;
    const area = async (spec, lvl, ext, layer, kk, tc) => {
      const [A, B] = await Promise.all([this.valueGrid(layer, i), this.valueGrid(layer, i + 1)]);
      let GA, GB;
      if (tc) [GA, GB] = await Promise.all([this.terrainGrids(layer, i), this.terrainGrids(layer, i + 1)]);
      return this.areaMarkers(A, B, blend, { x0, x1, y0, y1, k: kk, g, res, level: lvl, extreme: ext, useTc: tc, GA, GB });
    };
    let hf = [], sf = [];
    try {
      if (ok(h)) hf = await area(h, level, extreme, this.fieldSource(h.layer), kH, useTc);
      if (ok(sw)) sf = await area(sw, sw.level, Infinity, this.fieldSource(sw.layer), kBase, false);
    } catch (err) { console.warn("hazard symbols unavailable", err); return; }
    if (token !== this.hzToken || (useTc && h && !this.tcActive(this.fieldSource(h.layer)))) return;
    this.hzKey = key;
    src.setData({ type: "FeatureCollection", features: hf });
    if (ssrc) ssrc.setData({ type: "FeatureCollection", features: sf });
  }

  sweatSpec() {
    const p = this.preset && PRESETS[this.preset];
    return p && p.sweat;
  }

  // The grouping behind the warning symbols: cells at or above `level` (blended between two steps) are
  // binned into k-cell blocks, hot blocks within one block of each other are joined, and each joined area
  // gets one point at the hot block nearest its centre of mass, with its peak value.
  areaMarkers(A, B, blend, o) {
    const { x0, x1, y0, y1, k, g, res, level, extreme, useTc, GA, GB } = o;
    const map = this.map;
    const bw = Math.ceil((x1 - x0 + 1) / k), bh = Math.ceil((y1 - y0 + 1) / k);
    const peak = new Float32Array(bw * bh).fill(-Infinity), px = new Float32Array(bw * bh), py = new Float32Array(bw * bh);
    // a candidate is a value at a position given in grid-cell units (cell centres at whole numbers)
    const visit = (v, fx, fy) => {
      if (v < level) return;
      const bx = Math.floor((fx - x0) / k), by = Math.floor((fy - y0) / k);
      if (bx < 0 || by < 0 || bx >= bw || by >= bh) return;
      const bi = by * bw + bx;
      if (v > peak[bi]) { peak[bi] = v; px[bi] = fx; py[bi] = fy; }
    };
    const d = useTc ? this.tcDem : null;
    const inDem = (x, y) => {                                       // is this cell's centre inside the composed terrain tiles?
      if (!d) return false;
      const lng = -180 + (x + 0.5) * res, lat = 90 - (y + 0.5) * res;
      const mx = (lng + 180) / 360, my = 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
      return mx >= d.x0 && mx < d.x0 + d.w && my >= d.y0 && my < d.y0 + d.h;
    };
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (inDem(x, y)) continue;                                    // the terrain samples below cover it
      const n = y * g.width + x;
      visit(A[n] + (B[n] - A[n]) * blend, x, y);
    }
    if (d) {
      // Samples on the terrain pixels (about 6 screen pixels apart), each moved to its own ground height.
      // Sea and missing tiles keep the raw value, as on the map.
      const screenPerDem = Math.pow(2, map.getZoom() + 1 - d.z), stride = Math.max(1, Math.round(6 / screenPerDem));
      const mercLng = (mx) => mx * 360 - 180;
      const mercLat = (my) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * my))) * 180) / Math.PI;
      const west = -180 + x0 * res, east = -180 + (x1 + 1) * res, north = 90 - y0 * res, south = 90 - (y1 + 1) * res;
      for (let qy = 0; qy < d.ph; qy += stride) {
        const lat = mercLat(d.y0 + ((qy + 0.5) / d.ph) * d.h);
        if (lat > north || lat < south) continue;
        for (let qx = 0; qx < d.pw; qx += stride) {
          const lng = mercLng(d.x0 + ((qx + 0.5) / d.pw) * d.w);
          if (lng < west || lng > east) continue;
          const ground = d.heights[qy * d.pw + qx];
          const r = this.tcValue(GA, GB, blend, lng, lat, Number.isNaN(ground) ? null : ground);
          visit(r.value, (lng + 180) / res - 0.5, (90 - lat) / res - 0.5);
        }
      }
    }
    const seen = new Uint8Array(bw * bh), features = [];
    for (let s0 = 0; s0 < peak.length; s0++) {
      if (seen[s0] || peak[s0] < level) continue;
      let top = -Infinity, sx = 0, sy = 0, sw = 0, members = [];
      const stack = [s0]; seen[s0] = 1;
      while (stack.length) {
        const c = stack.pop(); members.push(c);
        const w = peak[c] - level + 0.1;
        sx += px[c] * w; sy += py[c] * w; sw += w; top = Math.max(top, peak[c]);
        const cx = c % bw, cy = (c - cx) / bw;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {   // within one empty block of each other
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue;
          const m = ny * bw + nx;
          if (!seen[m] && peak[m] >= level) { seen[m] = 1; stack.push(m); }
        }
      }
      sx /= sw; sy /= sw;
      let best = members[0], bd = Infinity;
      for (const m of members) { const d = (px[m] - sx) ** 2 + (py[m] - sy) ** 2; if (d < bd) { bd = d; best = m; } }
      features.push({ type: "Feature", properties: { peak: Math.round(top), x: top >= extreme ? 1 : 0, n: members.length },
        geometry: { type: "Point", coordinates: [-180 + (px[best] + 0.5) * res, 90 - (py[best] + 0.5) * res] } });
    }
    return features;
  }

  // ---- Fronts ------------------------------------------------------------------
  // Detected in the pipeline (fronts.py) from the model's 850 hPa wet-bulb
  // temperature, one GeoJSON per forecast step. Every line is oriented with the
  // side the front moves towards on its left, so a symbol that stands "up" from the
  // line (icon anchored at its base, rotated with the line) points the right way:
  // cold = triangles, warm = semicircles, occluded = both, alternating.
  async updateFronts() {
    const map = this.map, src = map && map.getSource("fronts");
    if (!src) return;
    const want = this.frontsOn && this.preset && PRESETS[this.preset].fronts && this.manifest.fronts;
    const i = Math.max(0, Math.min(this.steps.length - 1, Math.round(this.stepIndex)));
    const key = want ? this.steps[i] : null;
    if (key === this.frontKey) return;
    this.frontKey = key;
    const empty = { type: "FeatureCollection", features: [] };
    if (key === null) { src.setData(empty); return; }
    // Fetch the next few steps ahead so playing does not wait on the network.
    for (let a = 1; a <= 3 && i + a < this.steps.length; a++) this.loadFronts(this.steps[i + a]);
    const data = await this.loadFronts(key);
    if (this.frontKey === key) src.setData(data);
  }

  // --- low-pressure tracks -------------------------------------------------
  // pipeline/lows.py finds the lows in the forecast sea-level pressure and joins
  // them step to step into tracks (lows.json, one file per run). Each track is
  // drawn only while it exists: a dot with the central pressure at the current
  // step, the path so far solid, the forecast path dashed. These are the model's
  // lows, not named storms.
  async updateLows(force) {
    const map = this.map, src = map && map.getSource("lows");
    if (!src) return;
    const want = this.lowsOn && this.preset && PRESETS[this.preset].lows && this.manifest.lows;
    const i = Math.max(0, Math.min(this.steps.length - 1, Math.round(this.stepIndex)));
    const key = want ? this.steps[i] : null;
    const stamp = `${key}|${this.runPrefix}`;
    if (!force && stamp === this.lowKey) return;
    this.lowKey = stamp;
    const empty = { type: "FeatureCollection", features: [] };
    if (key === null) { src.setData(empty); return; }
    await this.loadLows();
    if (this.lowKey !== stamp || !this.lows || !this.lows.data) return;
    const features = [];
    for (const t of this.lows.data.tracks) {
      // Longitudes made continuous, so a track crossing the dateline is one line.
      let prev = null;
      const pts = t.pts.map(([step, lon, lat, hpa]) => {
        if (prev !== null) { while (lon - prev > 180) lon -= 360; while (lon - prev < -180) lon += 360; }
        prev = lon;
        return { step, lon, lat, hpa };
      });
      const now = pts.filter((p) => p.step <= key).pop();
      if (!now || key - now.step > 3 || pts[pts.length - 1].step < key) continue;
      const past = pts.filter((p) => p.step <= now.step).map((p) => [p.lon, p.lat]);
      const fut = [[now.lon, now.lat], ...pts.filter((p) => p.step > now.step).map((p) => [p.lon, p.lat])];
      if (past.length > 1) features.push({ type: "Feature", properties: { k: "past" }, geometry: { type: "LineString", coordinates: past } });
      if (fut.length > 1) features.push({ type: "Feature", properties: { k: "fut" }, geometry: { type: "LineString", coordinates: fut } });
      const nm = (this.lows.names || {})[t.id];
      features.push({ type: "Feature", properties: { k: "pt", id: t.id, hpa: Math.round(now.hpa), min: t.min_hpa, minStep: t.min_step,
        ...(nm ? { n: nm.name, by: nm.by } : {}) },
        geometry: { type: "Point", coordinates: [now.lon, now.lat] } });
    }
    src.setData({ type: "FeatureCollection", features });
  }

  // Names come from named-storms.json, kept by hand: each entry says where a named
  // storm's centre was at some time. A track takes the name of the entry it passes
  // closest to, in units of how far a low could have travelled since then.
  async matchStormNames(data) {
    const file = await fetch("named-storms.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const names = {};
    if (!file || !Array.isArray(file.storms) || !(this.runStart instanceof Date)) return names;
    const km = (lo1, la1, lo2, la2) => {
      const r = Math.PI / 180, a = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2;
      return 12742 * Math.asin(Math.min(1, Math.sqrt(a)));
    };
    const taken = new Set();
    for (const e of file.storms) {
      const t = Date.parse(e.time);
      if (!e.name || isNaN(t) || typeof e.lon !== "number" || typeof e.lat !== "number") continue;
      let best = null;
      for (const tr of data.tracks) {
        if (taken.has(tr.id)) continue;
        for (const [step, lon, lat] of tr.pts) {
          const dh = Math.abs(this.runStart.getTime() + step * 3600e3 - t) / 3600e3;
          if (dh > 72) continue;
          const ratio = km(e.lon, e.lat, lon, lat) / (110 * dh + 300);
          if (ratio <= 1 && (!best || ratio < best.ratio)) best = { ratio, id: tr.id };
        }
      }
      if (best) { taken.add(best.id); names[best.id] = { name: e.name, by: e.by || "" }; }
    }
    return names;
  }

  addLowLayers() {
    const map = this.map;
    map.addSource("lows", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    const line = (id, k, paint) => map.addLayer({ id, type: "line", source: "lows", filter: ["==", ["get", "k"], k],
      layout: { "line-cap": "round", "line-join": "round" }, paint });
    line("lows-past-casing", "past", { "line-color": "#fff", "line-width": 3.4, "line-opacity": 0.8 });
    line("lows-fut-casing", "fut", { "line-color": "#fff", "line-width": 3.4, "line-opacity": 0.8 });
    line("lows-past", "past", { "line-color": "#1d1d24", "line-width": 1.6 });
    line("lows-fut", "fut", { "line-color": "#1d1d24", "line-width": 1.6, "line-dasharray": [2, 1.6] });
    const depth = ["interpolate", ["linear"], ["get", "hpa"], 950, "#6d0a2a", 975, "#c0392b", 1000, "#e8892b"];
    map.addLayer({ id: "lows-pt", type: "circle", source: "lows", filter: ["==", ["get", "k"], "pt"],
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 4, 6, 7], "circle-color": depth,
        "circle-stroke-color": "#fff", "circle-stroke-width": 1.4 } });
    map.addLayer({ id: "lows-lbl", type: "symbol", source: "lows", filter: ["==", ["get", "k"], "pt"],
      layout: { "text-field": ["case", ["has", "n"], ["concat", "Storm ", ["get", "n"], "\n", ["to-string", ["get", "hpa"]]], ["to-string", ["get", "hpa"]]],
        "text-font": ["Open Sans Semibold"], "text-size": 11,
        "text-anchor": "top", "text-offset": [0, 0.9], "text-allow-overlap": true },
      paint: { "text-color": "#1d1d24", "text-halo-color": "#fff", "text-halo-width": 1.6 } });
    for (const id of ["lows-pt", "lows-lbl"]) map.on("click", id, (e) => {
      if (this.meteoOn) return;
      this.frontSelect({ kind: "low", id: Number(e.features[0].properties.id) });
    });
    map.on("mouseenter", "lows-pt", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "lows-pt", () => { map.getCanvas().style.cursor = ""; });
  }

  addFrontLayers() {
    const map = this.map;
    const COLD = "#1b4fd8", WARM = "#d8231b", OCC = "#7a2fb5";
    // Symbols are drawn pointing up from a flat base on the line, with a little
    // clear space either side so they do not touch.
    const draw = (w, parts, fill) => {
      const H = 16, cv = document.createElement("canvas"); cv.width = w; cv.height = H;
      const c = cv.getContext("2d", { willReadFrequently: true });
      c.fillStyle = fill;
      let x = 0;
      for (const kind of parts) {
        c.beginPath();
        if (kind === "tri") { c.moveTo(x + 3, H); c.lineTo(x + 19, H); c.lineTo(x + 11, 2); }
        else c.arc(x + 11, H, 8, Math.PI, 0);
        c.closePath(); c.fill();
        x += 22;
      }
      return c.getImageData(0, 0, w, H);
    };
    map.addImage("front-cold", draw(22, ["tri"], COLD), { pixelRatio: 2 });
    map.addImage("front-warm", draw(22, ["semi"], WARM), { pixelRatio: 2 });
    map.addImage("front-occ", draw(44, ["semi", "tri"], OCC), { pixelRatio: 2 });
    map.addSource("fronts", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    const colour = ["match", ["get", "t"], "c", COLD, "w", WARM, OCC];
    // Troughs: plain black lines, no symbols. Both dashed: long dashes, fainter, for the monsoon trough; short dashes for a pressure trough.
    map.addLayer({ id: "trough-m", type: "line", source: "fronts", filter: ["==", ["get", "t"], "m"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#111", "line-width": ["interpolate", ["linear"], ["zoom"], 1, 1.4, 6, 2.2], "line-dasharray": [6, 3], "line-opacity": 0.5 } });
    map.addLayer({ id: "trough-p", type: "line", source: "fronts", filter: ["==", ["get", "t"], "p"],
      layout: { "line-join": "round" },
      paint: { "line-color": "#111", "line-width": ["interpolate", ["linear"], ["zoom"], 1, 1.1, 6, 1.7], "line-dasharray": [3, 2], "line-opacity": 0.9 } });
    map.addLayer({ id: "fronts-line", type: "line", source: "fronts", filter: ["in", ["get", "t"], ["literal", ["c", "w", "o"]]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": colour, "line-width": ["interpolate", ["linear"], ["zoom"], 1, 0.9, 6, 1.3], "line-opacity": 0.95 } });
    // A wide, almost invisible copy of the line to hover over; the tip explains the front.
    map.addLayer({ id: "fronts-hit", type: "line", source: "fronts", paint: { "line-color": "#000", "line-width": 14, "line-opacity": 0.01 } });
    // The chosen front, marked under the front lines.
    map.addSource("front-sel", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({ id: "front-sel", type: "line", source: "front-sel", layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#ffd24d", "line-width": 9, "line-opacity": 0.75 } }, "trough-m");
    const tip = () => this.frontTip || (this.frontTip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, anchor: "left",
      offset: 14, maxWidth: "none", className: "front-tip" }));
    const show = (e) => {
      const id = this.hikeLang === "id", [name, text] = (FRONT_TEXT[e.features[0].properties.t] || FRONT_TEXT.c)[id ? "id" : "en"];
      map.getCanvas().style.cursor = "pointer";
      tip().setLngLat(e.lngLat).setHTML(`<div style="font:11px/1.4 ui-sans-serif,system-ui,sans-serif;color:#e9edf7;width:210px;white-space:normal">` +
        `<b>${name}</b><br>${text}<br><span style="color:#a9b5d0">${this.tr("Detected from the model's own fields, so approximate. Click for more.", "Terdeteksi dari medan model sendiri, jadi perkiraan. Klik untuk selengkapnya.")}</span></div>`).addTo(map);
    };
    map.on("mouseenter", "fronts-hit", show);
    map.on("mousemove", "fronts-hit", show);
    // A click (or a tap) opens the front's panel; a low or a place name at the same spot keeps the click.
    map.on("click", "fronts-hit", (e) => {
      const hit = this.frontAt(e.point);
      if (this.meteoOn || this.placeAtPoint(e.point) || !hit || hit.layer.id !== "fronts-hit") return;
      this.frontSelect({ kind: "front", t: hit.properties.t, lon: e.lngLat.lng, lat: e.lngLat.lat });
    });
    map.on("mouseleave", "fronts-hit", () => { map.getCanvas().style.cursor = ""; if (this.frontTip) this.frontTip.remove(); });
    for (const [id, t, icon, spacing] of [["fronts-cold", "c", "front-cold", 22], ["fronts-warm", "w", "front-warm", 22], ["fronts-occ", "o", "front-occ", 22]]) {
      map.addLayer({ id, type: "symbol", source: "fronts", filter: ["==", ["get", "t"], t],
        layout: { "symbol-placement": "line", "symbol-spacing": spacing, "icon-image": icon, "icon-anchor": "bottom",
                  "icon-rotation-alignment": "map", "icon-keep-upright": false,
                  "icon-allow-overlap": true, "icon-ignore-placement": true,
                  "icon-size": 1 } });
    }
  }

  // ---------------------------------------------------------------------------
  // Mountain hiking preset: the markers and the side panel. The rules are in hiking.js (tested in Node); this
  // part loads each mountain's point series (the tiles the meteogram reads), asks hiking.js for the hazards at the
  // time on the slider, colours the markers and writes the panel. Nothing is requested until the preset is chosen.
  // ---------------------------------------------------------------------------
  hikeActive() { const p = this.preset && PRESETS[this.preset]; return !!(p && p.hike); }

  addHikeLayer() {
    const map = this.map;
    this.hikeReady = new Map();      // mountain id -> { series, modelH }
    this.hikeBusy = new Set();
    this.hikeFailed = new Set();
    this.hikeSides = new Map();      // mountain id -> the cells around it, for the "around the mountain" section
    this.hikeSidesBusy = new Set();
    // One peak, as a volcano cone with a pale cap, one colour per level; grey while the forecast is on its way.
    const glyph = (colour) => {
      const S = 64, cv = document.createElement("canvas"); cv.width = cv.height = S;
      const c = cv.getContext("2d", { willReadFrequently: true });
      c.lineJoin = "round"; c.lineWidth = 5;
      c.beginPath(); c.moveTo(5, 56); c.lineTo(25, 15); c.lineTo(39, 15); c.lineTo(59, 56); c.closePath();
      c.fillStyle = colour; c.strokeStyle = "#fff"; c.stroke(); c.fill();
      c.fillStyle = "rgba(255,255,255,.92)";
      c.beginPath(); c.moveTo(25, 15); c.lineTo(20.5, 25); c.lineTo(26.5, 22.5); c.lineTo(32, 27); c.lineTo(37.5, 22.5); c.lineTo(43.5, 25); c.lineTo(39, 15); c.closePath(); c.fill();
      return c.getImageData(0, 0, S, S);
    };
    Hiking.LEVELS.forEach((l, i) => map.addImage(`hike-${i}`, glyph(l.colour), { pixelRatio: 2 }));
    map.addImage("hike-na", glyph("#96a0b4"), { pixelRatio: 2 });
    map.addSource("hike", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({ id: "hike-sel", type: "circle", source: "hike", filter: ["==", ["get", "id"], ""], layout: { visibility: "none" },
      paint: { "circle-radius": 21, "circle-color": "rgba(255,255,255,0.14)", "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
    // Two layers on one source. Zoomed out, crowded markers thin out (the highest mountain wins). From HIKE_ALL_FROM on, every
    // mountain is always drawn: with collision on, neighbouring peaks (the Arjuno-Welirang massif, Dieng, the Bali volcanoes)
    // hid each other even at the highest zoom, so some markers came and went.
    const hikeLayout = (all) => ({
      visibility: "none",
      "icon-image": ["get", "icon"], "icon-size": ["interpolate", ["linear"], ["zoom"], 2, 0.5, 8, 0.85],
      "icon-allow-overlap": all, "icon-ignore-placement": all, "icon-padding": 3,
      // thin out: highest first. Overlapping: lowest first, so the highest is drawn on top of its neighbours
      "symbol-sort-key": all ? ["get", "elev"] : ["-", 0, ["get", "elev"]],
      "text-field": ["step", ["zoom"], ["get", "short"], 7, ["concat", ["get", "short"], "\n", ["get", "elevTxt"]]],
      "text-font": ["Open Sans Semibold"], "text-size": 11, "text-anchor": "top", "text-offset": [0, 0.7],
      "text-allow-overlap": true, "text-ignore-placement": all,      // the names are the point of this preset: they draw over the places with values
    });
    const hikePaint = { "text-color": "#fff", "text-halo-color": "rgba(8,14,30,0.95)", "text-halo-width": 1.5 };
    map.addLayer({ id: "hike", type: "symbol", source: "hike", maxzoom: HIKE_ALL_FROM, layout: hikeLayout(false), paint: hikePaint });
    map.addLayer({ id: "hike-all", type: "symbol", source: "hike", minzoom: HIKE_ALL_FROM, layout: hikeLayout(true), paint: hikePaint });
    for (const id of HIKE_LAYERS) {
      map.on("click", id, (e) => { const f = e.features && e.features[0]; if (f) this.hikeSelect(f.properties.id, true); });
      map.on("mouseenter", id, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; });
    }
    document.getElementById("hike-close").onclick = () => (this.frontSel ? this.frontClose() : this.rainSel ? this.rainClose(true) : this.heatSel ? this.heatClose(true) : this.hikeClose(true));
    const hl = document.getElementById("hike-lang"), hs = document.getElementById("hike-share");
    if (hl) hl.onclick = () => this.hikeSetLang(Hiking.lang === "id" ? "en" : "id");
    if (hs) hs.onclick = () => (this.heatSel || this.rainSel ? this.heatShare() : this.hikeShare());
    const hc = document.getElementById("hike-copy");
    if (hc) hc.onclick = () => (this.heatSel || this.rainSel ? this.heatCopyLink() : this.hikeCopyLink());
    this.hikeSetLang(this.hikeLang || "en", true);
    // the panel is redrawn as the time changes: remember whether the bands are open ("toggle" does not bubble, so capture it)
    document.getElementById("hike-body").addEventListener("toggle", (e) => { if (e.target.classList && e.target.classList.contains("hk-bands")) this.hikeBandsOpen = e.target.open; }, true);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && this.hikeSel) this.hikeClose(true); });
    this.hikeSync();
  }

  // Is there a mountain marker under this screen point? (The general map click must then leave it alone.)
  hikeHit(point) {
    return this.hikeActive() && !!this.map.getLayer("hike") && this.map.queryRenderedFeatures(point, { layers: HIKE_LAYERS }).length > 0;
  }

  // Shows or hides the markers and the panel to match the preset.
  hikeSync() {
    const map = this.map;
    if (!map || !map.getLayer("hike")) return;
    const on = this.hikeActive();
    for (const id of [...HIKE_LAYERS, "hike-sel"]) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    if (map.getLayer("so2")) map.setLayoutProperty("so2", "visibility", on && this.so2On ? "visible" : "none");
    if (!on) { this.hikeClose(false); return; }
    this.so2Ensure();
    this.fireEnsure();
    this.hikeEnsureList().then(() => {
      this.hikeRefresh();
      this.hikeLoadVisible();
      if (this.hikeSel) this.hikeSelect(this.hikeSel, false);
    }).catch(() => {});
  }

  // Volcanic SO2 (CAMS forecast, pipeline/so2_cams.py): so2/manifest.json lists one image per step and so2/points.json
  // the largest column near each summit. Both are optional: without them the preset runs as before and the panel says so.
  // Fire danger (pipeline/fire_gwis.py): fire/gwis.json holds the Fire Weather Index class (0 Low to 5 Very extreme) per mountain per day,
  // from Copernicus GWIS. Optional: without it the panel falls back to its own fire guide and says so. The class is put on each
  // mountain's series (series.fwi, one entry per forecast step, by the mountain's local date) for Hiking.assess to read.
  fireEnsure() {
    if (!this.fireP) {
      this.fireP = this.fetchJSON(`${DATA}/fire/gwis.json`).then((doc) => {
        this.fire = doc && doc.dates && doc.points ? doc : null;
        if (!this.fire) return;
        for (const [id, d] of this.hikeReady || []) this.hikeAttachFire(this.hikeById.get(id), d);
        this.hikeRefreshSoon && this.hikeRefreshSoon();
        if (this.hikeSel) this.hikePanel();
      }).catch((e) => { this.fire = null; console.info("no fire danger published", e && e.message); });
    }
    return this.fireP;
  }

  hikeAttachFire(m, d) {
    if (!m || !d || !d.series) return;
    const row = this.fire && this.fire.points[m.id];
    if (!row) { d.series.fwi = null; return; }
    const at = new Map(this.fire.dates.map((x, k) => [x, k]));
    d.series.fwi = d.series.times.map((t) => { const k = at.get(Hiking.parts(t, m.tz).date); const v = k === undefined ? -1 : row[k]; return Number.isInteger(v) && v >= 0 ? v : NaN; });
  }

  so2Ensure() {
    if (!this.so2P) {
      this.so2P = Promise.all([
        this.fetchJSON(`${DATA}/so2/manifest.json`),
        this.fetchJSON(`${DATA}/so2/points.json`).catch(() => null),
      ]).then(([m, pts]) => {
        this.so2 = { m, pts, times: m.steps.map((x) => Date.parse(x.valid)) };
        this.so2Draw();
        this.paintLegend && this.paintLegend();
        this.paintCredit && this.paintCredit();
        this.paintSo2Button && this.paintSo2Button();
        if (this.hikeSel) this.hikePanel();
      }).catch((e) => { this.so2 = null; console.info("no SO2 forecast published", e && e.message); });
    }
    return this.so2P;
  }

  // The step nearest the time on the slider, within 3 hours (the steps are 3-hourly), or -1.
  so2StepAt(t) {
    if (!this.so2) return -1;
    let best = -1, bd = Infinity;
    this.so2.times.forEach((v, k) => { const d = Math.abs(v - t); if (d < bd) { bd = d; best = k; } });
    return bd <= 3 * 3600e3 ? best : -1;
  }

  so2Draw() {
    const map = this.map;
    if (!map || !this.so2 || !this.hikeActive()) return;
    if (!this.so2On) { if (map.getLayer("so2")) map.setLayoutProperty("so2", "visibility", "none"); return; }
    const entry = this.axis && this.axis[Math.round(this.pos)];
    const k = entry ? this.so2StepAt(entry.t.getTime()) : -1;
    const m = this.so2.m;
    if (k < 0) { if (map.getLayer("so2")) map.setLayoutProperty("so2", "visibility", "none"); return; }
    const url = `${DATA}/so2/${m.steps[k].image}`;
    if (!map.getSource("so2")) {
      map.addSource("so2", { type: "image", url, coordinates: m.coordinates });
      map.addLayer({ id: "so2", type: "raster", source: "so2",
        paint: { "raster-opacity": 1, "raster-fade-duration": 0, "raster-resampling": "linear" } },
        map.getLayer("weather") ? "weather" : "coast-casing");
      this.so2Url = url;
    } else if (this.so2Url !== url) {
      map.getSource("so2").updateImage({ url, coordinates: m.coordinates });
      this.so2Url = url;
    }
    map.setLayoutProperty("so2", "visibility", "visible");
  }

  // The volcanic SO2 tile of the hazards grid: the largest column within one grid cell of the summit at the time on the
  // slider. Same layout as the weather tiles, but it is not part of the overall level (a model plume, not a rating).
  so2Tile(m, atMs, icon) {
    const head = (col, value, meter, level, note) => `<div class="hk-tile" style="--c:${col}"><div class="hk-th"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg>${Hiking.tr("Volcanic SO₂", "SO₂ gunung api")}</div>` +
      `<div class="hk-v">${value}</div><div class="hk-meter" aria-hidden="true">${meter}</div><div class="hk-lv">${level}</div><p>${note}</p></div>`;
    const off = (txt) => head("#96a0b4", "n/a", "<i></i><i></i><i></i><i></i>", Hiking.tr("Not available", "Tidak tersedia"), txt);
    const tt = Hiking.tr;
    if (!this.so2 || !this.so2.pts) return off(tt("No volcanic SO₂ forecast is available yet.", "Belum ada prakiraan SO₂ gunung api."));
    const k = this.so2StepAt(atMs), row = this.so2.pts.points[m.id];
    if (k < 0 || !row || !Number.isFinite(row[k])) return off(tt("This time is beyond the five-day volcanic SO₂ forecast.", "Waktu ini melewati prakiraan SO₂ gunung api yang mencakup lima hari."));
    const v = row[k], levels = this.so2.m.levels;
    const n = levels.filter(([lo]) => v >= lo).length;          // 0 none, 1 detected, 2 elevated, 3 high
    const word = n ? tt(levels[n - 1][1], { Detected: "Terdeteksi", Elevated: "Meningkat", High: "Tinggi" }[levels[n - 1][1]] || levels[n - 1][1]) : tt("None", "Tidak ada");
    const colour = ["#96a0b4", "#8a4bbf", "#6a2aa6", "#3a0f78"][n];
    const meter = [0, 1, 2, 3].map((q) => `<i${q <= n ? " class=\"on\"" : ""}></i>`).join("");
    const notes = [tt("No volcanic SO₂ is forecast near the summit.", "Tidak ada SO₂ gunung api yang diprakirakan di dekat puncak."),
      tt("A little volcanic SO₂ is forecast nearby and can irritate your throat, so move upwind if you notice it.", "Sedikit SO₂ gunung api diprakirakan di sekitar dan bisa mengiritasi tenggorokan, jadi menjauhlah dari arah angin bila mencium baunya."),
      tt("A clear plume is forecast nearby and can irritate the eyes, nose and lungs, especially with asthma, so move away from it and avoid exertion nearby.", "Kepulan yang jelas diprakirakan di sekitar dan dapat mengiritasi mata, hidung dan paru-paru, terutama bagi penderita asma, jadi menjauhlah dari kepulan dan hindari aktivitas berat di sekitarnya."),
      tt("A strong plume is forecast nearby, so keep away from it and check the official volcano status.", "Kepulan kuat diprakirakan di sekitar, jadi jauhi dan periksa status resmi gunung api.")];
    return head(colour, `${v < 1 ? "&lt;1" : v < 10 ? v.toFixed(1) : Math.round(v)} DU`, meter, escapeHTML(word), escapeHTML(notes[n]));
  }

  hikeEnsureList() {
    if (!this.hikeListP) {
      this.hikeListP = fetch("/hiking/mountains.json").then((r) => { if (!r.ok) throw new Error(`mountains ${r.status}`); return r.json(); })
        .then(async (d) => {
          this.hikeDoc = d; this.hikeList = d.mountains; this.hikeById = new Map(d.mountains.map((m) => [m.id, m]));
          // volcano alert levels, kept by hand from the official source; no file or an empty one just means no level is shown
          try {
            const r = await fetch("/hiking/volcano-status.json", { cache: "no-cache" });
            const v = r.ok ? await r.json() : null;
            this.hikeVolc = (v && v.status) || {};
          } catch { this.hikeVolc = {}; }
          // Photos (Wikimedia Commons, each with its own credit) are not used: every mountain gets the illustrated scene, so the
          // panel and the share picture look the same for all of them. Set HIKE_USE_PHOTOS to bring the photos back.
          try {
            if (!HIKE_USE_PHOTOS) throw new Error("photos off");
            const r = await fetch("/hiking/photos.json");
            const v = r.ok ? await r.json() : null;
            this.hikePhotos = new Map(Object.entries((v && v.photos) || {}));
          } catch { this.hikePhotos = new Map(); }
        })
        .catch((e) => { this.hikeListP = null; console.warn("mountain list unavailable", e); throw e; });
    }
    return this.hikeListP;
  }

  // The model's own height for every cell (the static image the height-adjusted heat stress also uses), decoded to metres.
  // Without it the summit temperature cannot be estimated and the cold hazard says so.
  hikeOro() {
    if (!this.hikeOroP) this.hikeOroP = (async () => {
      if (this.tcOro) return this.tcOro;
      const res = await fetch(`${DATA}/static/orography-ifs-0p25.png`);
      if (!res.ok) throw new Error(`orography ${res.status}`);
      const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
      const cv = document.createElement("canvas");
      cv.width = bmp.width; cv.height = bmp.height;
      const g = cv.getContext("2d", { willReadFrequently: true });
      g.drawImage(bmp, 0, 0);
      const px = g.getImageData(0, 0, cv.width, cv.height).data;
      const heights = new Float32Array(cv.width * cv.height);
      for (let n = 0; n < heights.length; n++) heights[n] = px[n * 4] * 256 + px[n * 4 + 1] + px[n * 4 + 2] / 256 - 32768;
      return { w: cv.width, h: cv.height, heights };
    })().catch((e) => { console.warn("mountain cold hazard unavailable: no model orography", e); return null; });
    return this.hikeOroP;
  }

  hikeFetch(m) { return this.hikeFetchAt(m.lat, m.lon); }

  async hikeFetchAt(lat, lon) {
    const [d, oro] = await Promise.all([this.loadMeteoSeries({ lat, lon }), this.hikeOro()]);
    const series = { times: this.meteoTimes(), t: d.t, u: d.u, v: d.v, p: d.p, c: d.c, uvi: d.uvi || null, rh: d.rh || null, sm: d.sm || null, g: d.g || null };
    let modelH = null;
    if (oro && MODEL === "ifs" && oro.w === this.manifest.points.nlon) {
      const h = oro.heights[d.row * oro.w + d.col];
      if (Number.isFinite(h)) modelH = h;
    }
    return { series, modelH, lat: d.lat, lon: d.lon };     // lat, lon: the centre of the grid cell
  }

  // The eight cells around the summit's own cell: the weather around the mountain (see Hiking.sides).
  async hikeLoadSides(m) {
    const c = this.hikeReady.get(m.id);
    if (!c || this.hikeSides.has(m.id) || this.hikeSidesBusy.has(m.id)) return;
    this.hikeSidesBusy.add(m.id);
    const pts = Hiking.sidePoints(c.lat, c.lon);
    const got = await Promise.allSettled(pts.map((p) => this.hikeFetchAt(p.lat, p.lon)));
    this.hikeSides.set(m.id, got.map((g, k) => (g.status === "fulfilled" ? { k: pts[k].k, bearing: pts[k].bearing, series: g.value.series, modelH: g.value.modelH } : null)).filter(Boolean));
    this.hikeSidesBusy.delete(m.id);
    if (this.hikeSel === m.id) this.hikePanel();
  }

  async hikeLoadOne(m) {
    if (this.hikeBusy.has(m.id) || this.hikeReady.has(m.id)) return;
    this.hikeBusy.add(m.id); this.hikeFailed.delete(m.id);
    try { const d = await this.hikeFetch(m); this.hikeAttachFire(m, d); this.hikeReady.set(m.id, d); } catch { this.hikeFailed.add(m.id); }
    this.hikeBusy.delete(m.id);
    this.hikeRefreshSoon();
    if (this.hikeSel === m.id) this.hikeLoadSides(m);
  }

  // The mountains in view (and a degree around), three at a time, tile by tile so a tile is read once.
  hikeLoadVisible() {
    if (!this.hikeActive() || !this.hikeList || !this.manifest.points) return;
    const [[w, s], [e, n]] = this.map.getBounds().toArray(), pad = 1;
    const tile = (m) => `${Math.floor((90 - m.lat) / 10)}-${Math.floor((m.lon + 180) / 10)}`;
    const queue = this.hikeList.filter((m) => m.lat >= s - pad && m.lat <= n + pad && (e - w >= 360 || (m.lon >= w - pad && m.lon <= e + pad))
      && !this.hikeReady.has(m.id) && !this.hikeBusy.has(m.id) && !this.hikeFailed.has(m.id))
      .sort((a, b) => tile(a).localeCompare(tile(b)));
    const work = async () => { for (let m; (m = queue.shift()); ) await this.hikeLoadOne(m); };
    for (let k = 0; k < 3; k++) work();
  }

  // The forecast step nearest to the time on the slider.
  hikeIndex(series) {
    const entry = this.axis && this.axis[Math.round(this.pos)];
    const t = entry ? entry.t.getTime() : series.times[0];
    let best = 0, bd = Infinity;
    for (let k = 0; k < series.times.length; k++) {
      const d = Math.abs(series.times[k] - t);
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  }

  // The forecast assessment with the volcano's alert level folded in, when there is one.
  hikeAssess(m, d) {
    const a = Hiking.assess(d.series, this.hikeIndex(d.series), m, d.modelH);
    return m.volcano ? Hiking.withVolcano(a, this.hikeVolc && this.hikeVolc[m.id], m.volcano, Date.now()) : a;
  }

  hikeRefreshSoon() {
    if (!this.hikeReady || this.hikeTimer) return;
    this.hikeTimer = setTimeout(() => { this.hikeTimer = null; if (this.hikeActive()) this.hikeRefresh(); }, 80);
  }

  hikeRefresh() {
    const src = this.map && this.map.getSource("hike");
    if (!src || !this.hikeList) return;
    const features = this.hikeList.map((m) => {
      const d = this.hikeReady.get(m.id);
      const level = d ? this.hikeAssess(m, d).level : -1;
      return { type: "Feature", geometry: { type: "Point", coordinates: [m.lon, m.lat] },
        properties: { id: m.id, short: m.short, elev: m.elev, elevTxt: `${m.elev.toLocaleString("en")} m`, icon: level < 0 ? "hike-na" : `hike-${level}` } };
    });
    src.setData({ type: "FeatureCollection", features });
    if (this.hikeSel) this.hikePanel();
  }

  hikeSelect(id, fly) {
    const m = this.hikeById && this.hikeById.get(id);
    if (!m) return;
    this.hikeSel = id;
    document.getElementById("hike").hidden = false;
    document.body.classList.add("hike-open");
    this.map.setFilter("hike-sel", ["==", ["get", "id"], id]);
    // On a phone the panel is a sheet over the lower part, so the mountain goes above the middle; elsewhere the map narrows.
    const offset = window.innerWidth <= 700 ? [0, -window.innerHeight * 0.2] : [0, 0];
    if (fly) this.map.easeTo({ center: [m.lon, m.lat], zoom: Math.max(this.map.getZoom(), 7), offset, duration: 700 });
    this.hikePanel();
    if (!this.hikeReady.has(id)) this.hikeLoadOne(m); else this.hikeLoadSides(m);
    this.writeURL();
  }

  hikeClose(write) {
    if (this.heatSel || this.rainSel || this.frontSel) {     // the panel is showing a heat or rain area: leave it open
      this.hikeSel = null;
      if (this.map && this.map.getLayer("hike-sel")) this.map.setFilter("hike-sel", ["==", ["get", "id"], ""]);
      return;
    }
    const panel = document.getElementById("hike");
    if (panel) panel.hidden = true;
    document.body.classList.remove("hike-open");
    this.hikeSel = null;
    if (this.map && this.map.getLayer("hike-sel")) this.map.setFilter("hike-sel", ["==", ["get", "id"], ""]);
    if (write) this.writeURL();
  }

  // The eight cells around the mountain as a compass: wedges coloured by level, rain in each, the windward side outlined.
  hikeCompass(sd, L) {
    const cx = 85, cy = 85, r0 = 21, r1 = 58, rl = 71, gap = 2.2, P = (r, deg) => [cx + r * Math.sin(deg * Math.PI / 180), cy - r * Math.cos(deg * Math.PI / 180)];
    const f = (n) => n.toFixed(1);
    const wedges = sd.list.map((s) => {
      const a0 = s.bearing - 22.5 + gap, a1 = s.bearing + 22.5 - gap, [x0, y0] = P(r1, a0), [x1, y1] = P(r1, a1), [x2, y2] = P(r0, a1), [x3, y3] = P(r0, a0), [tx, ty] = P((r0 + r1) / 2, s.bearing), [lx, ly] = P(rl, s.bearing);
      const col = L[s.level].colour, wind = s.k === sd.windward;
      return `<path d="M${f(x0)} ${f(y0)}A${r1} ${r1} 0 0 1 ${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}A${r0} ${r0} 0 0 0 ${f(x3)} ${f(y3)}Z" fill="${col}"${wind ? ' stroke="#0f172a" stroke-width="2.4"' : ""}/>` +
        `<text x="${f(tx)}" y="${f(ty + 3.5)}" text-anchor="middle" font-size="11" font-weight="700" fill="${s.level === 3 ? "#fff" : "#10162a"}">${s.rain3 < 0.05 ? "0" : s.rain3 < 10 ? s.rain3.toFixed(1) : Math.round(s.rain3)}</text>` +
        `<text x="${f(lx)}" y="${f(ly + 3.2)}" text-anchor="middle" font-size="9.5" font-weight="600" fill="#6b7893">${Hiking.lang === "id" ? ({ N: "U", NE: "TL", E: "T", SE: "TG", S: "S", SW: "BD", W: "B", NW: "BL" })[s.k] : s.k}</text>`;
    }).join("");
    return `<svg class="hk-compass" viewBox="0 0 170 170" role="img" aria-label="${Hiking.tr("Weather in the eight areas around the mountain", "Cuaca di delapan area di sekitar gunung")}">${wedges}` +
      `<circle cx="${cx}" cy="${cy}" r="${r0 - 3.5}" fill="${L[sd.centreLevel].colour}"/><path d="M${cx - 8} ${cy + 6}L${cx} ${cy - 7}L${cx + 8} ${cy + 6}Z" fill="#fff" fill-opacity=".92"/></svg>`;
  }

  // The panel: what the weather is on this mountain at the time on the slider. A hero with the overall level, one tile per
  // hazard (icon, value, a four-step meter, a sentence), the hours of the day as a small bar chart, and the days ahead.
  // Panel language: English by default, Bahasa Indonesia on request. The choice is kept in the link (hl=id) so a shared link opens in
  // the same language, and in this browser's storage for the next visit.
  hikeSetLang(lang, quiet) {
    lang = lang === "id" ? "id" : "en";
    this.hikeLang = lang;
    Hiking.setLang(lang);
    try { localStorage.setItem("klimatikal-hike-lang", lang); } catch { /* private mode: the link still carries it */ }
    const b = document.getElementById("hike-lang");
    if (b) {
      b.innerHTML = `<span class="${lang === "en" ? "on" : ""}">EN</span><span class="${lang === "id" ? "on" : ""}">ID</span>`;
      b.setAttribute("aria-label", lang === "id" ? "Bahasa: Indonesia. Ketuk untuk beralih ke English" : "Language: English. Tap to switch to Bahasa Indonesia");
      b.title = lang === "id" ? "Ganti ke English" : "Ganti ke Bahasa Indonesia";
    }
    // The same toggle, for the rest of the page's chrome (above the 3D globe button).
    const g = document.getElementById("lang-toggle");
    if (g) {
      g.textContent = lang === "id" ? "ID" : "EN";
      g.setAttribute("aria-label", lang === "id" ? "Bahasa: Indonesia. Ketuk untuk beralih ke English" : "Language: English. Tap to switch to Bahasa Indonesia");
      g.title = lang === "id" ? "Ganti ke English" : "Ganti ke Bahasa Indonesia";
    }
    this.shareLabel(lang);                         // the share and copy buttons, for a mountain or a heat area
    this.applyChromeLang && this.applyChromeLang();
    if (!quiet) { this.writeURL && this.writeURL(); if (this.hikeSel) this.hikePanel(); if (this.heatSel) this.heatPanel(); if (this.rainSel) this.rainPanel(); }
  }

  // The words that go with the link: the mountain, the time (in the mountain's own time zone, as the panel shows it), the overall
  // level, a line that says what Klimatikal is, and the link.
  hikeShareText(m, a, url) {
    const tt = Hiking.tr, id = Hiking.lang === "id";
    const when = new Date(a.time).toLocaleString(id ? "id-ID" : "en-GB", { timeZone: m.tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const zone = INDONESIA_TZ[m.tz] || "";
    return `${m.name} · ${when}${zone ? " " + zone : ""}\n` +
      `${tt("Risk for mountain hiking", "Risiko mendaki gunung")}: ${Hiking.LEVELS[a.level].name}\n` +
      `${tt(`Check the mountain weather before you climb: forecasts for ${this.hikeById.size} Indonesian mountains, free at klimatikal.com`, `Cek cuaca gunung sebelum mendaki: prakiraan untuk ${this.hikeById.size} gunung di Indonesia, gratis di klimatikal.com`)}\n${url}`;
  }

  // Copy link: the mountain, time and level with a line about Klimatikal and the address that opens the panel at this mountain and time
  async hikeCopyLink() {
    const btn = document.getElementById("hike-copy"), tt = Hiking.tr;
    if (!btn || !this.hikeSel) return;
    const m = this.hikeById && this.hikeById.get(this.hikeSel), d = m && this.hikeReady.get(m.id);
    const flash = (ok, txt) => { btn.classList.toggle("ok", ok); btn.classList.toggle("bad", !ok); btn.dataset.msg = txt; clearTimeout(this._copyT); this._copyT = setTimeout(() => { btn.classList.remove("ok", "bad"); delete btn.dataset.msg; }, 2200); };
    this.flushURL();
    const url = location.href;
    const text = d ? this.hikeShareText(m, this.hikeAssess(m, d), url) : url;
    let done = false;
    try { await navigator.clipboard.writeText(text); done = true; } catch { /* fall through to the old way */ }
    if (!done) {
      try {
        const ta = document.createElement("textarea"); ta.value = text; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;top:-100px;opacity:0";
        document.body.appendChild(ta); ta.select(); done = document.execCommand("copy"); ta.remove();
      } catch { done = false; }
    }
    flash(done, done ? tt("Link copied", "Tautan disalin") : tt("Could not copy", "Gagal menyalin"));
  }

  // Share: a square (1:1) picture of the panel's headline, drawn here from the same numbers as the panel, and the link that opens the
  // panel at this mountain and time. Both go to the clipboard together; where the browser will not take an image, the picture is
  // saved as a file and the link is copied.
  async hikeShare() {
    const m = this.hikeById && this.hikeById.get(this.hikeSel), d = m && this.hikeReady.get(m.id), btn = document.getElementById("hike-share");
    if (!m || !d) return;
    const flash = (ok, txt) => { btn.classList.toggle("ok", ok); btn.dataset.msg = txt; clearTimeout(this._shareT); this._shareT = setTimeout(() => { btn.classList.remove("ok", "bad"); delete btn.dataset.msg; }, 2200); if (!ok) btn.classList.add("bad"); };
    this.flushURL();
    const url = location.href, tt = Hiking.tr;
    const a = this.hikeAssess(m, d);
    const text = this.hikeShareText(m, a, url);
    try {
      const cv = await this.hikeShareCanvas(m, d, a);
      const blob = await new Promise((ok) => cv.toBlob(ok, "image/png"));
      if (!blob) throw new Error("no image");
      let done = false;
      try {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob, "text/plain": new Blob([text], { type: "text/plain" }) })]);
        done = true;
      } catch { /* fall through: the image alone, then the file */ }
      if (!done) {
        try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); done = true; await navigator.clipboard.writeText(text).catch(() => {}); } catch { /* fall through */ }
      }
      if (done) { flash(true, tt("Copied picture and link", "Gambar dan tautan disalin")); return; }
      const a2 = document.createElement("a");
      a2.href = URL.createObjectURL(blob); a2.download = `${m.id}-klimatikal.png`; document.body.appendChild(a2); a2.click(); a2.remove();
      setTimeout(() => URL.revokeObjectURL(a2.href), 4000);
      await navigator.clipboard.writeText(text).catch(() => {});
      flash(true, tt("Picture saved, link copied", "Gambar disimpan, tautan disalin"));
    } catch (e) {
      console.warn("share failed", e);
      flash(false, tt("Could not copy", "Gagal menyalin"));
    }
  }

  // The share picture: 1080 x 1080, in the panel's language. Top: the mountain's photo (when it has one) with the name, the time and the
  // overall level. Middle: the volcano alert first, then the eight hazards at the chosen time. Bottom: the whole forecast, one column
  // per day, each hazard's worst level in the hiking hours, and the day's rain.
  async hikeShareCanvas(m, d, a) {
    const S = 1080, cv = document.createElement("canvas"); cv.width = cv.height = S;
    const c = cv.getContext("2d"), L = Hiking.LEVELS, tt = Hiking.tr, id = Hiking.lang === "id", loc = id ? "id-ID" : "en-GB";
    const col = L[a.level].colour, FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', INK = "#0f172a", MUTE = "#5b6882", GREY = "#c9d1e2";
    const rr = (x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };
    const icon = (k, cx, cy, size, colour, width) => {
      c.save(); c.translate(cx - size / 2, cy - size / 2); c.scale(size / 24, size / 24);
      c.strokeStyle = colour; c.lineWidth = width || 1.8; c.lineCap = "round"; c.lineJoin = "round";
      for (const dd of HIKE_ICON_D[k]) c.stroke(new Path2D(dd));
      c.restore();
    };
    const fit = (txt, maxW, size, weight) => { let z = size; c.font = `${weight} ${z}px ${FONT}`; while (c.measureText(txt).width > maxW && z > 14) { z -= 1; c.font = `${weight} ${z}px ${FONT}`; } };
    const wrap = (txt, x, y, w, lh, max) => {
      let line = "", n = 0;
      for (const wd of String(txt).split(" ")) {
        const t = line ? line + " " + wd : wd;
        if (c.measureText(t).width > w && line) { c.fillText(line, x, y); y += lh; line = wd; if (++n >= max) return y; } else line = t;
      }
      if (line) { c.fillText(line, x, y); y += lh; }
      return y;
    };
    c.fillStyle = "#ffffff"; c.fillRect(0, 0, S, S);

    // --- top: photo or a tinted silhouette -------------------------------------------------------------------------------------
    const HEAD = 320, ph = this.hikePhotos && this.hikePhotos.get(m.id);
    let photoOk = false;
    if (ph && ph.url) {
      photoOk = await new Promise((ok) => {
        const im = new Image(); im.crossOrigin = "anonymous";
        const t = setTimeout(() => ok(false), 6000);
        im.onload = () => {
          clearTimeout(t);
          try {
            const r = Math.max(S / im.naturalWidth, HEAD / im.naturalHeight), w = im.naturalWidth * r, h = im.naturalHeight * r;
            c.save(); c.beginPath(); c.rect(0, 0, S, HEAD); c.clip(); c.drawImage(im, (S - w) / 2, (HEAD - h) * 0.4, w, h); c.restore();
            ok(true);
          } catch { ok(false); }
        };
        im.onerror = () => { clearTimeout(t); ok(false); };
        im.src = ph.url;
      });
    }
    // No photo: the same illustrated scene as the panel header (a still, wide version of it), else a tinted silhouette
    let sceneOk = false;
    if (!photoOk) {
      const svg = Hiking.sceneSvg(Hiking.sceneKeys(a), { elev: m.elev, volcano: !!m.volcano, hill: m.kind === "hill", tod: Hiking.sceneTod(a.time, m), time: a.time, lat: m.lat, width: 810, top: 60, still: true, px: 2 });
      sceneOk = await new Promise((ok) => {
        const im = new Image(), t = setTimeout(() => ok(false), 4000);
        im.onload = () => { clearTimeout(t); try { c.drawImage(im, 0, 0, S, HEAD); ok(true); } catch { ok(false); } };
        im.onerror = () => { clearTimeout(t); ok(false); };
        im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
      });
    }
    const halo = (txt, x, y) => { if (photoOk) return; c.save(); c.lineJoin = "round"; c.lineWidth = 8; c.strokeStyle = dark ? "rgba(8,14,34,.7)" : "rgba(255,255,255,.88)"; c.strokeText(txt, x, y); c.restore(); };      // keeps the text readable over the picture
    if (!photoOk && !sceneOk) {
      const g = c.createLinearGradient(0, 0, 0, HEAD); g.addColorStop(0, col + "66"); g.addColorStop(1, col + "14");
      c.fillStyle = g; c.fillRect(0, 0, S, HEAD);
      c.fillStyle = col + "55"; c.beginPath(); c.moveTo(0, HEAD); c.lineTo(250, 120); c.lineTo(420, 250); c.lineTo(590, 150); c.lineTo(S, HEAD); c.closePath(); c.fill();
    }
    const shade = c.createLinearGradient(0, 0, 0, HEAD);
    shade.addColorStop(0, photoOk ? "rgba(8,14,30,.55)" : "rgba(255,255,255,0)"); shade.addColorStop(0.55, photoOk ? "rgba(8,14,30,.25)" : "rgba(255,255,255,0)"); shade.addColorStop(1, photoOk ? "rgba(8,14,30,.78)" : "rgba(255,255,255,0)");
    c.fillStyle = shade; c.fillRect(0, 0, S, HEAD);
    const dark = !photoOk && sceneOk && Hiking.sceneTod(a.time, m) === "night";      // a night scene: light text
    const onPhoto = photoOk || dark ? "#ffffff" : INK, onPhotoMute = photoOk || dark ? "rgba(255,255,255,.88)" : MUTE;
    c.textBaseline = "alphabetic";
    c.fillStyle = onPhotoMute; c.font = `700 24px ${FONT}`;
    halo(tt("RISK FOR MOUNTAIN HIKING", "RISIKO MENDAKI GUNUNG"), 56, 66); c.fillText(tt("RISK FOR MOUNTAIN HIKING", "RISIKO MENDAKI GUNUNG"), 56, 66);
    c.fillStyle = onPhoto; fit(m.name, S - 112, 78, 800); halo(m.name, 56, 150); c.fillText(m.name, 56, 150);
    c.fillStyle = onPhotoMute; c.font = `500 28px ${FONT}`;
    const when = new Date(a.time).toLocaleString(loc, { timeZone: m.tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    halo(`${m.elev.toLocaleString(id ? "id-ID" : "en")} m · ${m.region}`, 56, 194); c.fillText(`${m.elev.toLocaleString(id ? "id-ID" : "en")} m · ${m.region}`, 56, 194);
    // the overall level, as a coloured pill on the lower left of the header
    c.font = `800 52px ${FONT}`; const lw = c.measureText(L[a.level].name).width;
    rr(56, HEAD - 108, lw + 96, 76, 38); c.fillStyle = col; c.fill();
    c.fillStyle = a.level === 1 ? INK : "#ffffff"; c.fillText(L[a.level].name, 56 + 48, HEAD - 54);
    c.fillStyle = onPhoto; c.font = `700 28px ${FONT}`; c.textAlign = "right";
    c.textAlign = "right"; halo(`${when} ${Hiking.zoneLabel(m.tz)}`, S - 56, HEAD - 62); c.fillText(`${when} ${Hiking.zoneLabel(m.tz)}`, S - 56, HEAD - 62); c.textAlign = "left";
    if (photoOk) { c.fillStyle = "rgba(255,255,255,.75)"; c.font = `500 14px ${FONT}`; c.textAlign = "right"; c.fillText(`${tt("Photo", "Foto")}: ${ph.author} · ${ph.licence} · Wikimedia Commons`, S - 56, HEAD - 22); c.textAlign = "left"; }
    c.fillStyle = "#3a465f"; c.font = `500 24px ${FONT}`;
    wrap(Hiking.LEVEL_MEANING[a.level], 56, HEAD + 38, S - 112, 32, 2);

    // --- middle: the volcano alert first, then the hazards at this time ----------------------------------------------------------
    const vl = m.volcano && a.volcano;
    const items = [];
    if (vl) items.push({ k: "volcano", name: tt("Volcano alert", "Status gunung api"), value: `Level ${vl.n}`, word: vl.name, level: vl.n - 1 });
    for (const k of Object.keys(Hiking.HAZARDS)) { const h = a.hazards[k]; items.push({ k, name: Hiking.HAZARDS[k], value: h.value, word: h.level === null ? "n/a" : L[h.level].name, level: h.level }); }
    const cols = 4, gap = 14, tw = (S - 112 - gap * (cols - 1)) / cols, th = 116, top = HEAD + 104;
    items.forEach((it, n) => {
      const x = 56 + (n % cols) * (tw + gap), y = top + Math.floor(n / cols) * (th + gap), cc = it.level === null ? "#96a0b4" : L[it.level].colour;
      rr(x, y, tw, th, 22); c.fillStyle = it.k === "volcano" ? cc + "26" : "#f3f6fb"; c.fill();
      if (it.k === "volcano") { rr(x, y, tw, th, 22); c.strokeStyle = cc; c.lineWidth = 3; c.stroke(); }
      c.beginPath(); c.arc(x + 34, y + 36, 21, 0, Math.PI * 2); c.fillStyle = cc; c.fill();
      icon(it.k, x + 34, y + 36, 26, it.level === 1 || it.level === null ? INK : "#fff", 2);
      c.fillStyle = MUTE; fit(it.name, tw - 76, 17, 700); c.fillText(it.name, x + 66, y + 42);
      c.fillStyle = INK; fit(String(it.value), tw - 28, 27, 800); c.fillText(String(it.value), x + 18, y + 84);
      c.fillStyle = cc; c.font = `700 17px ${FONT}`; c.fillText(it.word, x + 18, y + 106);
      for (let q = 0; q < 4; q++) { rr(x + tw - 18 - (4 - q) * 14, y + th - 22, 10, 8, 4); c.fillStyle = it.level !== null && q <= it.level ? cc : GREY; c.fill(); }
    });
    const rows = Math.ceil(items.length / cols);

    // --- bottom: the whole forecast, a column per day ----------------------------------------------------------------------------
    const days = Hiking.dailyOverview(d.series, m, d.modelH), by = top + rows * (th + gap) + 14;
    c.fillStyle = INK; c.font = `800 22px ${FONT}`;
    c.fillText(tt("Whole forecast: worst level in the hiking hours", "Seluruh prakiraan: tingkat terburuk pada jam pendakian"), 56, by + 8);
    if (days.length) {
      const keys = Object.keys(Hiking.HAZARDS), lw2 = 64, gx = 56 + lw2, cw = Math.min(150, (S - 56 - gx) / days.length), rh = 30, y0 = by + 54;
      const worst = days.map((day) => {
        const r = {}; keys.forEach((k) => { r[k] = -1; });
        for (let k = 0; k < d.series.times.length; k++) {
          const pt = Hiking.parts(d.series.times[k], m.tz);
          if (pt.date !== day.date || pt.hour < 5 || pt.hour > 20) continue;
          const as = Hiking.assess(d.series, k, m, d.modelH);
          keys.forEach((q) => { const lv = as.hazards[q].level; if (lv !== null && lv > r[q]) r[q] = lv; });
        }
        return r;
      });
      days.forEach((day, j) => {
        const x = gx + j * cw, [yy, mo, dd] = day.date.split("-").map(Number);
        const lab = new Date(Date.UTC(yy, mo - 1, dd)).toLocaleDateString(loc, { timeZone: "UTC", weekday: "short" });
        if (day.date === a.date) { rr(x + 1, y0 - 30, cw - 2, rows * 0 + 30 + keys.length * rh + rh + 6, 12); c.fillStyle = "#eef3fb"; c.fill(); }
        c.fillStyle = day.date === a.date ? INK : MUTE; c.font = `700 17px ${FONT}`; c.textAlign = "center";
        c.fillText(`${lab} ${dd}`, x + cw / 2, y0 - 8);
        keys.forEach((k, q) => {
          const lv = worst[j][k], cy = y0 + q * rh + rh / 2;
          rr(x + 8, cy - 11, cw - 16, 22, 8); c.fillStyle = lv < 0 ? "#e6ebf3" : L[lv].colour; c.fill();
        });
        c.fillStyle = "#1b6fb8"; c.font = `700 16px ${FONT}`;
        c.fillText(`${Math.round(day.rain)} mm`, x + cw / 2, y0 + keys.length * rh + 22);
        c.textAlign = "left";
      });
      keys.forEach((k, q) => { icon(k, 56 + 14, y0 + q * rh + rh / 2, 22, MUTE, 2); });
      icon("rain", 56 + 14, y0 + keys.length * rh + 16, 22, "#1b6fb8", 2);
    }
    // legend
    let lx = 56; c.font = `600 16px ${FONT}`;
    L.forEach((lv) => { rr(lx, S - 70, 22, 14, 5); c.fillStyle = lv.colour; c.fill(); c.fillStyle = MUTE; c.fillText(lv.name, lx + 28, S - 58); lx += 28 + c.measureText(lv.name).width + 22; });
    c.fillStyle = MUTE; c.font = `500 18px ${FONT}`;
    c.fillText(tt("ECMWF IFS forecast · not a go or no-go", "Prakiraan ECMWF IFS · bukan keputusan boleh atau tidak mendaki"), 56, S - 28);
    c.fillStyle = INK; c.font = `800 24px ${FONT}`; c.textAlign = "right"; c.fillText("klimatikal.com", S - 56, S - 26); c.textAlign = "left";
    return cv;
  }

  hikePanel() {
    const m = this.hikeById && this.hikeById.get(this.hikeSel), body = document.getElementById("hike-body");
    if (!m || !body) return;
    this.shareLabel();
    const scroll = body.scrollTop;
    const esc = escapeHTML, L = Hiking.LEVELS, tt = Hiking.tr, id = Hiking.lang === "id", loc = id ? "id-ID" : "en-GB";
    const WD = { Mon: "Sen", Tue: "Sel", Wed: "Rab", Thu: "Kam", Fri: "Jum", Sat: "Sab", Sun: "Min" }, wd = (w) => (id ? WD[w] || w : w);
    // No photo: a generic mountain scene, with an animation for each main concern once the forecast is in (just the mountain while it loads)
    let tod = "day";      // the sun's height at the chosen time (day, dawn, dusk, night) once the forecast is in
    let a = null;         // the assessment, once the forecast is in
    const scene = (keys) => Hiking.sceneSvg(keys, { elev: m.elev, volcano: !!m.volcano, hill: m.kind === "hill", tod, time: a ? a.time : undefined, lat: m.lat });
    const ph = this.hikePhotos && !(this.hikePhotoBad && this.hikePhotoBad.has(m.id)) ? this.hikePhotos.get(m.id) : null;      // a photo that would not load counts as none: the scene shows instead
    // A real photo of the mountain when there is one, with its credit behind a small (i); otherwise the silhouette
    const photo = ph ? `<div class="hk-photo"><img src="${esc(ph.url)}" alt="${esc(m.name)}" loading="lazy" decoding="async">` +
      `<button type="button" class="hk-i" aria-label="${tt("Photo credit", "Kredit foto")}" aria-expanded="false">i</button>` +
      `<div class="hk-credit" role="note" hidden>${tt("Photo", "Foto")}: ${esc(ph.author)}<br><a href="${esc(ph.licenceUrl || ph.page)}" target="_blank" rel="noopener">${esc(ph.licence)}</a> · ` +
      `<a href="${esc(ph.page)}" target="_blank" rel="noopener">Wikimedia Commons</a></div></div>` : "";
    if (!body.dataset.wired) {
      body.dataset.wired = "1";
      body.addEventListener("click", (e) => {
        const tb = e.target.closest && e.target.closest(".hk-sl[data-t], .hk-d[data-t]");
        if (tb) { this.meteoSeek(+tb.dataset.t); return; }        // the time selector: moves the map's time slider
        const b = e.target.closest && e.target.closest(".hk-i");
        const box = body.querySelector(".hk-credit");
        if (!box) return;
        if (b) { box.hidden = !box.hidden; b.setAttribute("aria-expanded", String(!box.hidden)); }
        else if (!e.target.closest(".hk-credit")) { box.hidden = true; const i = body.querySelector(".hk-i"); if (i) i.setAttribute("aria-expanded", "false"); }
      });
      body.addEventListener("error", (e) => { if (e.target.tagName === "IMG" && e.target.closest(".hk-photo")) { (this.hikePhotoBad = this.hikePhotoBad || new Set()).add(this.hikeSel); this.hikePanel(); } }, true);
    }
    const d = this.hikeReady.get(m.id);
    const sub = `${m.elev.toLocaleString(id ? "id-ID" : "en")} m · ${esc(m.region)}`;
    const eyebrow = `<div class="hk-eyebrow">${tt("Risk for mountain hiking", "Risiko mendaki gunung")}</div>`;
    if (!d) {
      body.innerHTML = `<div class="hk-hero${ph ? " has-photo" : ""}" style="--c:#96a0b4;--t:#eef1f7">${ph ? photo : scene([])}${eyebrow}<h2>${esc(m.name)}</h2><div class="hk-sub">${sub}</div></div>` +
        `<p class="hk-msg">${this.hikeFailed.has(m.id) ? tt("We could not load the forecast for this mountain. Please try again in a moment.", "Prakiraan untuk gunung ini tidak dapat dimuat. Silakan coba lagi sebentar lagi.") : tt("Loading the forecast…", "Memuat prakiraan…")}</p>`;
      return;
    }
    const i = this.hikeIndex(d.series);
    a = this.hikeAssess(m, d);
    tod = Hiking.sceneTod(a.time, m);
    const day = Hiking.dayOutlook(d.series, i, m, d.modelH), days = Hiking.dailyOverview(d.series, m, d.modelH);
    const zone = Hiking.zoneLabel(m.tz);
    const when = new Date(a.time).toLocaleString(loc, { timeZone: m.tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const ICON = Object.fromEntries(Object.entries(HIKE_ICON_D).map(([k, ds]) => [k, ds.map((d) => `<path d="${d}"/>`).join("")]));
    const tiles = Object.keys(Hiking.HAZARDS).map((k, n) => {
      const h = a.hazards[k], col = h.level === null ? "#96a0b4" : L[h.level].colour;
      const meter = [0, 1, 2, 3].map((s) => `<i${h.level !== null && s <= h.level ? " class=\"on\"" : ""}></i>`).join("");
      return `<div class="hk-tile" style="--c:${col}"><div class="hk-th"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>${esc(Hiking.HAZARDS[k])}</div>` +
        `<div class="hk-v">${esc(h.value)}</div><div class="hk-meter" aria-hidden="true">${meter}</div><div class="hk-lv">${h.level === null ? tt("Not available", "Tidak tersedia") : esc(L[h.level].name)}</div><p>${esc(h.note)}</p></div>`;
    }).join("") + (m.volcano ? this.so2Tile(m, new Date(a.time).getTime(),
      `<path d="M7 18a4 4 0 0 1-.6-7.9A5.5 5.5 0 0 1 17 8.5a3.7 3.7 0 0 1 .5 7.4"/><path d="M8 21l2-3 2 3 2-3 2 3"/>`) : "");
    const slots = day.slots.map((s) => {
      const rain = s.rain3 < 0.05 ? "0" : s.rain3.toFixed(1), bar = s.rain3 < 0.05 ? 0 : Math.max(5, Math.min(100, s.rain3 / 15 * 100));
      return `<button type="button" class="hk-sl${s.index === i ? " now" : ""}${s.hiking ? "" : " night"}" data-t="${d.series.times[s.index]}" aria-pressed="${s.index === i}" aria-label="${tt("Show", "Tampilkan")} ${Hiking.hh(s.hour)}"><b>${Hiking.hh(s.hour).slice(0, 2)}</b><span class="lv" style="background:${L[s.level].colour}">${tt(["Low", "Mod", "High", "Ext"], ["Rdh", "Sdg", "Tgi", "Eks"])[s.level]}</span>` +
        `<div class="bars"><i style="height:${bar}%"></i></div><small>${rain}</small><em>${Math.round(s.cloud)}%</em></button>`;
    }).join("");
    // A link to the Atlas Cuaca entry for the weather this mountain is known for, when there is one.
    const atlas = m.atlas ? `<a class="hk-atlas" href="/${id ? "id" : "en"}/atlas-cuaca/${encodeURIComponent(m.atlas.id)}/"><span>Atlas Cuaca</span><b>${esc(id && m.atlas.title_id ? m.atlas.title_id : m.atlas.title)}</b><small>${esc(id && m.atlas.blurb_id ? m.atlas.blurb_id : m.atlas.blurb)}</small><em aria-hidden="true">→</em></a>` : "";
    // Volcano alert level (PVMBG): an official status read from a file, with its date; never guessed. Always links to the official page.
    let volcano = "";
    if (m.volcano) {
      const vl = a.volcano, link = `<a href="https://magma.esdm.go.id/" target="_blank" rel="noopener">MAGMA Indonesia (PVMBG)</a>`;
      // PVMBG's wording (Permen ESDM No. 15 Tahun 2011, from MAGMA Indonesia), in Indonesian as published: the observation, the hazard and what is advised in hazard zones KRB I to III.
      const lvlText = (x) => `<dl class="hk-vd"><dt>${tt("Observations", "Hasil pengamatan")}</dt><dd>${esc(x.obs)}</dd><dt>${tt("Hazard", "Ancaman bahaya")}</dt><dd>${esc(x.threat)}</dd>` +
        x.krb.map((t, k) => `<dt>${tt("Zone", "KRB")} ${["I", "II", "III"][k]}</dt><dd>${esc(t)}</dd>`).join("") + `</dl>`;
      const key = Hiking.VOLCANO_LEVELS.map((x) => `<div><i style="background:${L[[0, 1, 2, 3][x.n - 1]].colour}"></i><span><u>Level ${x.n} · ${esc(x.name)}${a.volcano && a.volcano.n === x.n ? ` (${tt("now", "saat ini")})` : ""}</u>${lvlText(x)}</span></div>`).join("");
      const when2 = vl && vl.updated ? new Date(vl.updated + "T00:00:00Z").toLocaleDateString(loc, { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }) : "";
      volcano = `<h3>${tt("Volcano status", "Status gunung api")}</h3><div class="hk-volc" style="--c:${vl ? L[vl.n - 1].colour : "#96a0b4"}"><div class="hk-vh"><span class="hk-vbadge">${vl ? `Level ${vl.n}` : "–"}</span><div><b>${esc(m.volcano)}${vl ? `: ${esc(vl.name)}` : ""}</b>` +
        `<small>${vl ? `${tt("Updated", "Diperbarui")} ${esc(when2)}${vl.days !== null ? ` (${vl.days <= 0 ? tt("today", "hari ini") : id ? vl.days + " hari lalu" : vl.days + " day" + (vl.days === 1 ? "" : "s") + " ago"})` : ""}` : tt("No alert level is recorded here yet", "Belum ada level status yang tercatat di sini")}</small></div></div>` +
        (vl ? `<p class="hk-vsum">${esc(vl.sum)}</p>` : "") +
        `<p>${vl ? (vl.stale ? tt("This level may be out of date: alert levels can change at short notice. ", "Level ini mungkin sudah usang: status gunung api bisa berubah sewaktu-waktu. ") : "") : tt("Alert levels can change within hours, and this map does not read them live.", "Status gunung api bisa berubah dalam hitungan jam, dan peta ini tidak membacanya secara langsung.")} ${tt(`Check ${link} for the current level and the restricted radius around the crater before any climb.`, `Periksa ${link} untuk level terkini dan radius terlarang di sekitar kawah sebelum mendaki.`)}</p>` +
        `<details><summary>${tt("Official wording and all four levels", "Bunyi resmi dan keempat level")}</summary>${key}<p class="hk-ov">${tt("These are the four official levels of the volcano agency PVMBG (Permen ESDM No. 15 Tahun 2011). The official wording is in Indonesian; the English here is our translation, and the one-line summary above the box is ours. KRB (Kawasan Rawan Bencana) are the hazard zones around a volcano. The official page lists any restricted radius.", "Ini adalah empat level resmi PVMBG (Permen ESDM No. 15 Tahun 2011); ringkasan satu kalimat di atas adalah buatan kami. KRB (Kawasan Rawan Bencana) adalah zona rawan bencana di sekitar gunung api. Halaman resmi memuat radius terlarang bila ada.")}</p></details></div>`;
    }
    // Around the mountain: the cells next door, since a mountain is not a point (see Hiking.sides).
    let around = "";
    const ring = this.hikeSides.get(m.id);
    if (ring && ring.length) {
      const sd = Hiking.sides(d, ring, i, m);
      around = `<h3>${tt("Around the mountain", "Di sekitar gunung")}</h3><div class="hk-around">${this.hikeCompass(sd, L)}<div class="hk-at"><p>${esc(sd.text)}</p><p>${esc(sd.windText)}</p></div></div>` +
        `<div class="hk-key">${tt("Each wedge shows the neighbouring area in that direction, coloured by the worst of storm, fog and rain risk there, with its rain in mm per 3 hours. The outlined wedge faces the wind. Each area is about 28 km across, so this shows the weather around the mountain, not on its slopes.", "Setiap irisan menunjukkan area di sebelahnya pada arah itu, diberi warna sesuai risiko badai, kabut dan hujan terburuk di sana, dengan curah hujannya dalam mm per 3 jam. Irisan yang diberi garis tepi menghadap angin. Tiap area selebar sekitar 28 km, jadi ini menunjukkan cuaca di sekitar gunung, bukan di lerengnya.")}</div>`;
    } else if (this.hikeSidesBusy.has(m.id)) around = `<h3>${tt("Around the mountain", "Di sekitar gunung")}</h3><p class="hk-text">${tt("Loading the surrounding areas…", "Memuat area di sekitarnya…")}</p>`;
    const bands = Object.keys(Hiking.HAZARDS).map((k) => `<div class="hk-b"><b>${esc(Hiking.HAZARDS[k])}</b>` +
      Hiking.BANDS[k].levels.map((t, n) => (t === "not used" || t === "tidak dipakai" ? "" : `<div><i style="background:${L[n].colour}"></i><span><u>${esc(L[n].name)}</u> ${esc(t)}</span></div>`)).join("") +
      `<p>${esc(Hiking.BANDS[k].note)}</p></div>`).join("");
    // The time the panel is for, in the mountain's own time zone, above the level.
    const stamp = `${new Date(a.time).toLocaleString(loc, { timeZone: m.tz, weekday: "short", day: "numeric", month: "short" })} · ${new Date(a.time).toLocaleString(loc, { timeZone: m.tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })} ${zone}`;
    const curHour = +new Date(a.time).toLocaleString("en-GB", { timeZone: m.tz, hour: "2-digit", hourCycle: "h23" });
    const chips = days.map((x) => {
      const pick = x.times.length ? x.times.reduce((b, c) => (Math.abs(c.hour - curHour) < Math.abs(b.hour - curHour) ? c : b)) : null;
      return `<button type="button" class="hk-d${x.date === a.date ? " now" : ""}" style="--c:${L[x.level].colour}"${pick ? ` data-t="${pick.t}"` : " disabled"} aria-pressed="${x.date === a.date}" aria-label="${tt("Show", "Tampilkan")} ${esc(wd(x.weekday))}"><span>${esc(wd(x.weekday))}</span><small>${Math.round(x.rain)} mm</small></button>`;
    }).join("");
    const cn = Hiking.concerns(a);
    const chip = (list, cls) => list.map((x) => `<span class="hk-chip ${cls}"><i style="background:${L[x.level].colour}"></i>${esc(x.name)}</span>`).join("");
    body.innerHTML =
      `<div class="hk-hero${ph ? " has-photo" : tod === "night" ? " night" : ""}" style="--c:${L[a.level].colour};--t:${L[a.level].colour}2e">${ph ? photo : scene(Hiking.sceneKeys(a))}${eyebrow}<h2>${esc(m.name)}</h2><div class="hk-sub">${sub}</div>` +
      `<div class="hk-when">${esc(stamp)}</div>` +
      `<div class="hk-lvl"><i></i><b>${esc(L[a.level].name)}</b></div>` +
      `<p class="hk-mean">${esc(Hiking.LEVEL_MEANING[a.level])}</p>` +
      (cn.main.length
        ? `<div class="hk-why"><div class="hk-row"><span class="hk-wl">${tt("Main concern", "Perhatian utama")}</span>${chip(cn.main, "main")}</div>` + (cn.also.length ? `<div class="hk-row"><span class="hk-wl">${tt("Also", "Juga")}</span>${chip(cn.also, "also")}</div>` : "") + `</div>`
        : cn.note.length
          // Nothing here raises the overall level (no storm or heavy rain to unlock it), but a baseline hazard reading
          // Moderate or worse is still worth knowing, so it is named here on its own, apart from "Main concern"/"Also".
          ? `<div class="hk-why"><div class="hk-row"><span class="hk-wl">${tt("Worth noting", "Perlu diperhatikan")}</span>${chip(cn.note, "note")}</div></div>`
          : `<p class="hk-mean">${tt("No hazard stands out in the forecast at this time.", "Tidak ada bahaya yang menonjol dalam prakiraan pada waktu ini.")}</p>`) +
      `<p class="hk-note">${esc(Hiking.LEVEL_NOTE)}</p></div>` +
      atlas + volcano +
      `<h3>${tt("Choose a day and time", "Pilih hari dan jam")}</h3>` +
      (days.length > 1 ? `<div class="hk-days">${chips}</div><div class="hk-key">${tt("Tap a day to jump to it. The colour is the worst level in the hiking hours, and the number is the day's total rain.", "Ketuk hari untuk berpindah. Warna menunjukkan tingkat terburuk pada jam pendakian, dan angka adalah total hujan hari itu.")}</div>` : "") +
      `<p class="hk-text hk-daytext"><b>${esc(day.label)}.</b> ${esc(day.text)}</p>` +
      (slots ? `<div class="hk-tl">${slots}</div><div class="hk-key">${tt(`Tap an hour (${esc(zone)} time, every 3 hours; paler hours fall outside hiking time). The colour is the worst hazard, the bar is rain in mm per 3 hours, and the grey figure is cloud cover.`, `Ketuk jam (waktu ${esc(zone)}, setiap 3 jam; jam yang lebih pucat di luar waktu pendakian). Warna adalah bahaya terburuk, batang adalah hujan dalam mm per 3 jam, dan angka abu-abu adalah tutupan awan.`)}</div>` : "") +
      `<h3>${tt("Hazards at", "Bahaya pada")} ${esc(when)} ${esc(zone)}</h3><div class="hk-grid">${tiles}</div>` + around +
      `<details class="hk-bands"${this.hikeBandsOpen ? " open" : ""}><summary>${tt("How the levels are set", "Cara tingkat ditentukan")}</summary>${bands}<p class="hk-ov">${esc(Hiking.OVERALL_NOTE)}</p>` +
      `<p class="hk-ov">${tt("These thresholds are our own, set from the forecast model's values. They are not official warnings and have not been checked against observations.", "Ambang batas ini kami tetapkan sendiri dari nilai model prakiraan. Ini bukan peringatan resmi dan belum diuji terhadap pengamatan.")}</p></details>` +
      `<p class="hk-foot">${tt(`Forecast: ECMWF IFS open data (CC BY 4.0), on a grid of about 28 km, from the ${esc(this.manifest.run)} run. The summit temperature is the model's air temperature moved from its own ${a.modelH === null ? "(unknown)" : Math.round(a.modelH)} m ground level to the summit's ${m.elev.toLocaleString("en")} m at ${Hiking.LAPSE_K_PER_KM} °C per km; wind is the model's wind at 10 m; UV rises ${Math.round(Hiking.UV_PER_KM * 100)} % per 1,000 m. The forecast has no lightning or fog, so storms and fog are estimated from rain and cloud.`,
        `Prakiraan: data terbuka ECMWF IFS (CC BY 4.0), pada grid sekitar 28 km, dari run ${esc(this.manifest.run)}. Suhu puncak adalah suhu udara model yang dipindahkan dari ketinggian tanah model ${a.modelH === null ? "(tidak diketahui)" : Math.round(a.modelH)} m ke ketinggian puncak ${m.elev.toLocaleString("id-ID")} m dengan laju ${Hiking.LAPSE_K_PER_KM} °C per km; angin adalah angin model pada 10 m; UV naik ${Math.round(Hiking.UV_PER_KM * 100)} % tiap 1.000 m. Prakiraan tidak memuat petir atau kabut, jadi badai dan kabut diperkirakan dari hujan dan awan.`)}</p>` +
      (a.hazards.fire && a.hazards.fire.official && this.fire ? `<p class="hk-foot">${esc(this.fire.attribution)}.</p>` : "") +
      `<p class="hk-foot">${tt("<b>Not a go or no-go.</b> Check the park authority for trail status, permits and closures. Mountain names, positions and heights: kegunung.id.", "<b>Bukan keputusan boleh atau tidak mendaki.</b> Periksa pengelola taman untuk status jalur, izin dan penutupan. Nama, posisi dan ketinggian gunung: kegunung.id.")}</p>`;
    body.scrollTop = scroll;
  }

  // The heat stress areas (updateHeatAreas): a faint fill that takes clicks, a little deeper under the pointer, and only the
  // area whose panel is open drawn strongly, with a deeper fill and a solid white outline. Under the sweat drops and the
  // warning triangles.
  addHeatAreaLayer() {
    const map = this.map;
    map.addSource("heat-areas", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    const colour = ["case", ["==", ["get", "x"], 1], "#9a1a5c", "#d8343a"];
    map.addLayer({ id: "heat-area-fill", type: "fill", source: "heat-areas",
      paint: { "fill-color": colour, "fill-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 0.2, 0.1] } });
    map.addLayer({ id: "heat-area-sel-fill", type: "fill", source: "heat-areas", filter: ["==", ["id"], -1],
      paint: { "fill-color": colour, "fill-opacity": 0.32 } });
    map.addLayer({ id: "heat-area-sel", type: "line", source: "heat-areas", filter: ["==", ["id"], -1], layout: { "line-join": "round" },
      paint: { "line-color": "#fff", "line-width": ["interpolate", ["linear"], ["zoom"], 3, 2, 8, 3.2] } });
    let hover = null;
    const setHover = (id) => {
      if (hover === id) return;
      if (hover !== null) map.setFeatureState({ source: "heat-areas", id: hover }, { hover: false });
      hover = id;
      if (id !== null) map.setFeatureState({ source: "heat-areas", id }, { hover: true });
    };
    map.on("mousemove", "heat-area-fill", (e) => {
      if (this.meteoOn) return;
      const f = e.features && e.features[0];
      setHover(f ? f.id : null);
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", "heat-area-fill", () => { setHover(null); if (!this.meteoOn) map.getCanvas().style.cursor = ""; });
    // A click inside an area opens its panel, unless it lands on a place name (its meteogram), a warning symbol (handled
    // there) or the Meteogram tool is picking points.
    map.on("click", "heat-area-fill", (e) => {
      if (this.preset !== "heat" || this.meteoOn || this.placeAtPoint(e.point)) return;
      if (map.queryRenderedFeatures(e.point, { layers: ["hazard", "sweat"].filter((l) => map.getLayer(l)) }).length) return;
      const f = e.features && e.features[0];
      if (f) this.heatSelect(f.id, true);
    });
    const body = document.getElementById("hike-body");
    body.addEventListener("click", (e) => {
      if (!this.heatSel || this.hikeSel) return;
      const tb = e.target.closest && e.target.closest(".hk-d[data-t]");
      if (tb) { e.stopImmediatePropagation(); this.meteoSeek(+tb.dataset.t); }
    }, true);
    document.getElementById("hike-close").onclick = () => (this.frontSel ? this.frontClose() : this.rainSel ? this.rainClose(true) : this.heatSel ? this.heatClose(true) : this.hikeClose(true));
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && this.heatSel) this.heatClose(true); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && this.frontSel) this.frontClose(); });
    body.addEventListener("click", (e) => {             // the buttons of a front or low panel
      if (!this.frontSel || !e.target.closest) return;
      const go = e.target.closest("[data-front],[data-low]"), rain = e.target.closest("[data-rain]"), t = e.target.closest(".hk-d[data-t]");
      if (!go && !rain && !t) return;
      e.stopImmediatePropagation();
      if (go) this.frontOpenFrom(go.dataset);
      else if (rain) { this.rainFind(Math.round(this.stepIndex)).then((R) => { this.rainNow = R; this.rainSelect(Number(rain.dataset.rain), true); }); }
      else this.meteoSeek(+t.dataset.t);
    }, true);
  }

  addHazardLayer() {
    const map = this.map;
    this.addHeatAreaLayer();
    this.addRainLayers();
    // Warning triangle, drawn once: rounded, white edge, "!" cut in white.
    const tri = (fill) => {
      const S = 64, cv = document.createElement("canvas"); cv.width = cv.height = S;
      const c = cv.getContext("2d", { willReadFrequently: true });
      c.lineJoin = "round"; c.lineWidth = 6;
      c.beginPath(); c.moveTo(S / 2, 7); c.lineTo(S - 7, S - 10); c.lineTo(7, S - 10); c.closePath();
      c.fillStyle = fill; c.strokeStyle = "#fff"; c.fill(); c.stroke();
      c.fillStyle = "#fff"; c.fillRect(S / 2 - 3.5, 24, 7, 17);
      c.beginPath(); c.arc(S / 2, 48, 4.2, 0, Math.PI * 2); c.fill();
      return c.getImageData(0, 0, S, S);
    };
    map.addImage("hazard-danger", tri("#bd2128"), { pixelRatio: 2 });
    map.addImage("hazard-extreme", tri("#7a0c42"), { pixelRatio: 2 });
    // Sweat drop for wet-bulb at or above 31 degC: a blue drop with a white edge and a highlight.
    const drop = () => {
      const S = 64, cv = document.createElement("canvas"); cv.width = cv.height = S;
      const c = cv.getContext("2d", { willReadFrequently: true });
      c.lineJoin = "round"; c.lineWidth = 6;
      c.beginPath(); c.moveTo(S / 2, 5);
      c.bezierCurveTo(S / 2 + 6, 20, S - 12, 33, S - 12, 41);
      c.arc(S / 2, 41, S / 2 - 12, 0, Math.PI, false);
      c.bezierCurveTo(12, 33, S / 2 - 6, 20, S / 2, 5); c.closePath();
      c.fillStyle = "#1e88e5"; c.strokeStyle = "#fff"; c.stroke(); c.fill();
      c.fillStyle = "rgba(255,255,255,0.85)";
      c.beginPath(); c.ellipse(S / 2 - 8, 42, 3.5, 7, 0.35, 0, Math.PI * 2); c.fill();
      return c.getImageData(0, 0, S, S);
    };
    map.addImage("sweat-drop", drop(), { pixelRatio: 2 });
    map.addSource("sweat", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({
      id: "sweat", type: "symbol", source: "sweat",
      layout: {
        "icon-image": "sweat-drop",
        "icon-size": ["interpolate", ["linear"], ["zoom"], 2, 0.5, 7, 0.75],
        "icon-allow-overlap": true, "icon-ignore-placement": true,
        "icon-offset": [18, 0],
        "text-field": ["concat", ["to-string", ["get", "peak"]], "°"], "text-font": ["Open Sans Semibold"],
        "text-size": 10, "text-anchor": "top", "text-offset": [1.6, 0.75], "text-optional": true,
        "symbol-sort-key": ["-", 0, ["get", "peak"]],
      },
      paint: { "text-color": "#fff", "text-halo-color": "rgba(6,30,70,0.95)", "text-halo-width": 1.5 },
    });
    map.addSource("hazard", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({
      id: "hazard", type: "symbol", source: "hazard",
      layout: {
        "icon-image": ["case", ["==", ["get", "x"], 1], "hazard-extreme", "hazard-danger"],
        "icon-size": ["interpolate", ["linear"], ["zoom"], 2, 0.55, 7, 0.8],
        "icon-allow-overlap": false, "icon-padding": 4,
        "text-field": ["concat", ["to-string", ["get", "peak"]], "°"],
        "text-font": ["Open Sans Semibold"], "text-size": 10, "text-anchor": "top", "text-offset": [0, 0.75],
        "text-optional": true, "symbol-sort-key": ["-", 0, ["get", "peak"]],
      },
      paint: { "text-color": "#fff", "text-halo-color": "rgba(60,8,8,0.95)", "text-halo-width": 1.5 },
    });
    // The triangles pulse (about 1.4 s a beat) so they catch the eye. Updated at
    // ~12 fps and only while there are triangles to draw; people who ask their
    // system for reduced motion get steady ones.
    const still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!still) this.hazardPulse = setInterval(() => {
      const on = map.getSource("hazard") && this.hzKey && !document.hidden;
      if (!on) return;
      if (this.quality.tier) {                       // a slow device: steady, since each step redraws the whole map
        if (!this.hazardSteady) for (const id of ["hazard", "sweat"]) for (const k of ["icon-opacity", "text-opacity"]) map.setPaintProperty(id, k, 1);
        this.hazardSteady = true;
        return;
      }
      const o = 0.65 + 0.35 * Math.cos((performance.now() / 1400) * 2 * Math.PI);   // 0.3 .. 1
      map.setPaintProperty("hazard", "icon-opacity", o);
      map.setPaintProperty("hazard", "text-opacity", Math.max(o, 0.6));
      const o2 = 0.65 - 0.35 * Math.cos((performance.now() / 1400) * 2 * Math.PI);   // the other half of the beat
      map.setPaintProperty("sweat", "icon-opacity", o2);
      map.setPaintProperty("sweat", "text-opacity", Math.max(o2, 0.6));
    }, 80);
    // The first pass can run before the map has its final size; redo it once settled.
    map.once("idle", () => { this.hzKey = null; this.scheduleContourLabels(); });

    // Hover (or tap) a triangle: the readings at its hottest cell and why they matter.
    const tip = () => this.hazardTip || (this.hazardTip = new maplibregl.Popup({ closeButton: false, closeOnClick: false,
      offset: 18, maxWidth: "none", className: "front-tip" }));
    const show = async (e) => {
      if (this.preset !== "heat" || !e.features.length) return;
      map.getCanvas().style.cursor = "pointer";
      const f = e.features[0], [lon, lat] = f.geometry.coordinates, token = this.hazardToken = (this.hazardToken || 0) + 1;
      const html = await this.hazardExplain(lon, lat);
      if (token !== this.hazardToken || !html) return;
      tip().setLngLat([lon, lat]).setHTML(html).addTo(map);
    };
    for (const id of ["hazard", "sweat"]) {
      map.on("mouseenter", id, show);
      map.on("click", id, (e) => {            // a click opens the area's panel; touch screens have no hover, so the popup is the fallback
        const f = e.features && e.features[0];
        if (f && this.preset === "heat" && this.heatSelectAt(f.geometry.coordinates[0], f.geometry.coordinates[1], true)) { if (this.hazardTip) this.hazardTip.remove(); return; }
        show(e);
      });
      map.on("mouseleave", id, () => {
        map.getCanvas().style.cursor = ""; this.hazardToken = (this.hazardToken || 0) + 1;
        if (this.hazardTip) this.hazardTip.remove();
      });
    }
  }

  // The popup over a heat warning triangle: UTCI (sun and shade), wet-bulb and UV
  // at the triangle's cell, each with its level, and a plain reason it is dangerous.
  async hazardExplain(lon, lat) {
    const g = this.manifest.grid, res = 360 / g.width;
    const n = Math.floor((90 - lat) / res) * g.width + Math.floor((lon + 180) / res);
    const i = Math.floor(this.stepIndex), blend = this.stepIndex - i;
    const at = async (layer) => {
      if (!this.manifest.layers[layer]) return null;
      try {
        const [A, B] = await Promise.all([this.valueGrid(layer, i), this.valueGrid(layer, i + 1)]);
        return A[n] + (B[n] - A[n]) * blend;
      } catch { return null; }
    };
    let [sun, shade, wb, uv] = await Promise.all([at("utci_sun"), at("utci_shade"), at("wetbulb"), at("uvi")]);
    if (sun === null && shade === null) return "";
    // With the height adjustment drawing, the feels-like readings are the adjusted ones at this very point.
    let heights = null;
    if (this.tcActive("utci_sun") && this.tcActive("utci_shade")) {
      try {
        const ground = this.demAt(lon, lat);
        const adj = async (layer) => {
          const [a, b] = await Promise.all([this.terrainGrids(layer, i), this.terrainGrids(layer, i + 1)]);
          return this.tcValue(a, b, blend, lon, lat, ground);
        };
        const [rs, rh] = await Promise.all([adj("utci_sun"), adj("utci_shade")]);
        if (rs.ground !== null) { sun = rs.value; shade = rh.value; heights = { ground: rs.ground, model: rs.model }; }
      } catch (err) { console.warn("adjusted readings unavailable", err); }
    }
    const lvl = (v, tiers) => tiers.find(([lo]) => v >= lo) || tiers[tiers.length - 1];
    const UTCI = HEAT_TIERS.utci, WB = HEAT_TIERS.wb, UVL = HEAT_TIERS.uv;
    const row = (name, v, unit, tiers, extra) => {
      if (v === null) return "";
      const [, label, col, why] = lvl(v, tiers);
      return `<div style="margin-top:6px"><div style="color:#a9b5d0">${name}</div>` +
        `<div><b style="font-size:13px">${v.toFixed(v < 10 ? 1 : 0)}${unit}</b> <span style="color:${col};font-weight:600;filter:brightness(1.35)">${label}</span>${extra || ""}</div>` +
        (why ? `<div style="color:#cfd6e8">${why}</div>` : "") + `</div>`;
    };
    const main = this.shadeOn ? shade : sun;
    const extraSh = (this.shadeOn ? sun : shade) === null ? "" :
      `<span style="color:#a9b5d0"> · ${this.shadeOn ? "in sun" : "in shade"} ${(this.shadeOn ? sun : shade).toFixed(0)}°</span>`;
    const compound = (wb !== null && wb >= 31 && main !== null && main >= 38)
      ? `<div style="margin-top:7px;padding-top:6px;border-top:1px solid rgba(255,255,255,.18);color:#ffb3a8">Heat and humidity together: the body loses its main way of cooling, so the risk is higher than either number suggests.</div>` : "";
    return `<div style="font:11px/1.4 ui-sans-serif,system-ui,sans-serif;color:#e9edf7;width:250px;white-space:normal">` +
      `<b style="font-size:12px">Heat warning · ${Math.abs(lat).toFixed(1)}°${lat < 0 ? "S" : "N"} ${Math.abs(lon).toFixed(1)}°${lon < 0 ? "W" : "E"}</b>` +
      row(`Feels like (UTCI, ${this.shadeOn ? "shade" : "direct sun"})`, main, "°C", UTCI, extraSh) +
      row("Wet-bulb temperature", wb, "°C", WB) + row("UV index", uv, "", UVL) + compound +
      `<div style="margin-top:6px;color:#a9b5d0">${heights
        ? `Feels-like values adjusted from the model's ${Math.round(heights.model)} m to the ground height here, ${Math.round(heights.ground)} m (about 5.8 °C per km; wind and sun not adjusted). Wet-bulb and UV are unadjusted model values for the 0.25° cell.`
        : "Model values for one 0.25° cell at the hottest point; street level can differ."}</div></div>`;
  }

  // ---- Heat stress areas -----------------------------------------------------
  // The areas at or above the hazard level (Heat stress: Very strong UTCI, 38 °C) as groups of touching 0.25° cells
  // (eight neighbours) on the model's own grid at the time shown. Unlike the warning triangles, which are grouped by
  // screen size, an area keeps its cells at every zoom, so it can be counted, clicked and followed through time. What is
  // drawn (and takes clicks) is traced more finely from the value the map shows: height-adjusted where the terrain is
  // loaded, so hot valleys are in and cooled ridges out, and smoothly interpolated elsewhere (heatAreaShapes).
  heatAreaSpec() {
    const h = this.hazardSpec();
    if (this.preset !== "heat" || !h || !this.manifest.layers[h.layer]) return null;
    const marks = RAMPS[PRESETS[this.preset].main].marks || [];
    const lv = marks.find(([, name]) => name === h.level);
    return lv ? { level: lv[0], extreme: marks[marks.length - 1][0], layer: this.fieldSource(h.layer) } : null;
  }

  async updateHeatAreas() {
    const map = this.map, src = map && map.getSource("heat-areas");
    if (!src) return;
    const spec = this.heatAreaSpec();
    if (!spec) {
      if (this.haKey) { this.haKey = null; this.heatAreas = null; src.setData({ type: "FeatureCollection", features: [] }); }
      if (this.heatSel) this.heatClose(false);
      return;
    }
    const key = `${spec.layer}/${Math.round(this.stepIndex * 4)}/${this.manifest.run}`;
    const tc = this.tcActive(spec.layer);
    const shapeKey = `${key}/${tc ? `${this.tcKey}/${Math.round(this.tcAmount() * 10)}` : "raw"}/${this.heatFine()}`;
    if (key === this.haKey && shapeKey === this.haShapeKey) return;
    const token = this.haToken = (this.haToken || 0) + 1;
    const i = Math.floor(this.stepIndex), blend = this.stepIndex - i;
    let R = this.heatAreas;
    if (key !== this.haKey) {
      let A, B;
      try { [A, B] = await Promise.all([this.valueGrid(spec.layer, i), this.valueGrid(spec.layer, i + 1)]); }
      catch (err) { console.warn("heat areas unavailable", err); return; }
      if (token !== this.haToken) return;
      R = this.heatAreaFind(A, B, blend, spec);
    }
    let fc;
    try { fc = await this.heatAreaShapes(R, i, blend, tc); }
    catch (err) { console.warn("fine heat area outlines unavailable", err); fc = this.heatAreaGeoJSON(R); }
    if (token !== this.haToken) return;
    const fresh = key !== this.haKey;
    this.haKey = key; this.haShapeKey = shapeKey; this.heatAreas = R;
    src.setData(fc);
    this.heatShapes = new Map(fc.features.map((f) => [f.id, f]));
    if (!fresh) { if (this.heatSel && !this.heatSel.gone) this.heatPanel(); return; }   // the outline moved: its places may have changed
    if (this.heatWant) { const w = this.heatWant; this.heatWant = null; this.heatSelectAt(w.lon, w.lat, true); }
    else if (this.heatSel) this.heatTrack();
  }

  // Points per model cell for the traced outlines: about 3.5 km at zoom 5, 1.7 km from zoom 6, coarser zoomed out.
  heatFine() {
    const z = this.map ? this.map.getZoom() : 0;
    return Math.max(4, Math.min(16, 2 ** Math.round(z - 2)));
  }

  // The areas as drawn: each traced on a finer grid (HeatAreas.fineRings) from the value the map shows. Areas off
  // screen, and any area too large for the budget, are traced more coarsely. An area that the height adjustment cools
  // below the level everywhere is left undrawn, as the shading shows no heat there; it is still followed in time.
  async heatAreaShapes(R, i, blend, tc) {
    const { lab, areas, W, H, spec } = R, res = 360 / W;
    const layerSpec = this.manifest.layers[spec.layer];
    let GA = null, GB = null;
    if (layerSpec && layerSpec.terrain) [GA, GB] = await Promise.all([this.terrainGrids(spec.layer, i), this.terrainGrids(spec.layer, i + 1)]);
    const bilinear = (lng, lat) => {
      const a = this.gridAt(R.A, W, H, lng, lat), b = this.gridAt(R.B, W, H, lng, lat);
      return a + (b - a) * blend;
    };
    const sample = (lng, lat) => {
      if (GA && tc) { const ground = this.demAt(lng, lat); if (ground !== null) return this.tcValue(GA, GB, blend, lng, lat, ground).value - spec.level; }
      return bilinear(lng, lat) - spec.level;
    };
    const b = this.map.getBounds(), fHi = this.heatFine();
    const BUDGET = 1.2e6;
    let used = 0;
    const features = [];
    for (const a of areas) {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const n of a.cells) { const x = n % W, y = (n - x) / W; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const west = x0 * res - 180, east = x1 * res - 180, north = 90 - y0 * res, south = 90 - y1 * res;
      const onScreen = east >= b.getWest() - 1 && west <= b.getEast() + 1 && south <= b.getNorth() + 1 && north >= b.getSouth() - 1;
      const cells = (x1 - x0 + 5) * (y1 - y0 + 5);
      let f = onScreen ? fHi : 4;
      while (f > 2 && used + cells * f * f > BUDGET) f /= 2;
      used += cells * f * f;
      const coords = HeatAreas.fineRings(lab, W, H, a, sample, f);
      if (!coords.length) continue;
      features.push({ type: "Feature", id: a.id, geometry: { type: "MultiPolygon", coordinates: coords },
                      properties: { id: a.id, x: a.peak >= spec.extreme ? 1 : 0, peak: Math.round(a.peak) } });
    }
    return { type: "FeatureCollection", features };
  }

  // The panel buttons' names: for a mountain (square picture, link) or for a heat area (Story picture, link).
  shareLabel(lang = this.hikeLang) {
    const sh = document.getElementById("hike-share"), id = lang === "id";
    if (!sh) return;
    const area = this.heatSel || this.rainSel;
    const [aria, tip] = area
      ? (id ? ["Bagikan: gambar Story (9:16) area ini", "Bagikan gambar Story"] : ["Share: a Story picture (9:16) of this area", "Share a Story picture"])
      : (id ? ["Bagikan: salin gambar dan tautan", "Salin gambar dan tautan"] : ["Share: copy the picture and the link", "Copy the picture and the link"]);
    sh.setAttribute("aria-label", aria); sh.title = tip;
    const cp = document.getElementById("hike-copy");
    if (cp) {
      cp.setAttribute("aria-label", area ? (id ? "Salin tautan ke area dan waktu ini" : "Copy the link to this area and time")
        : (id ? "Salin tautan ke gunung dan waktu ini" : "Copy the link to this mountain and time"));
      cp.title = id ? "Salin tautan" : "Copy the link";
    }
    const x = document.getElementById("hike-close");
    if (x) x.setAttribute("aria-label", area ? (id ? "Tutup panel area" : "Close area panel") : (id ? "Tutup panel gunung" : "Close mountain panel"));
  }

  // ---- Heat stress area: story picture ---------------------------------------------------------------------------
  // Share: a 1080 x 1920 (9:16, Instagram Story) picture of the open area: the map around it with its outline, the area
  // name, the panel's sun scene (still), the level, and the date and time, in the panel's language. On a phone it goes to
  // the share sheet with the link; elsewhere the picture is saved and the link copied.
  async heatShare() {
    const btn = document.getElementById("hike-share"), s = this.heatSel || this.rainSel, body = document.getElementById("hike-body");
    if (!btn || !s || !body || btn.dataset.busy) return;
    const id = this.hikeLang === "id", tt = (en, ind) => (id ? ind : en);
    const flash = (ok, txt) => {
      btn.classList.toggle("ok", ok); btn.classList.toggle("bad", !ok); btn.dataset.msg = txt;
      clearTimeout(this._shareT); this._shareT = setTimeout(() => { btn.classList.remove("ok", "bad"); delete btn.dataset.msg; }, 2600);
    };
    btn.dataset.busy = "1"; btn.dataset.msg = tt("Making the picture…", "Membuat gambar…");
    try {
      const q = (sel) => { const e = body.querySelector(sel); return e ? e.textContent.trim() : ""; };
      const subs = [...body.querySelectorAll(".hk-hero .hk-sub")].map((e) => e.textContent.trim());
      const lvl = body.querySelector(".hk-hero .hk-lvl");
      const info = {
        eyebrow: q(".hk-hero .hk-eyebrow"), title: q(".hk-hero h2"), region: subs.length > 1 ? subs[0] : "", size: subs[subs.length - 1] || "",
        when: q(".hk-hero .hk-when"), level: q(".hk-hero .hk-lvl b"), colour: lvl ? getComputedStyle(body.querySelector(".hk-hero")).getPropertyValue("--c").trim() : "#d4473b",
        mean: q(".hk-hero .hk-mean"), note: q(".hk-hero .hk-note"), agency: q(".hk-foot a"),
        scene: (body.querySelector(".hk-scene") || {}).outerHTML || "", id, run: this.manifest.run,
        tiles: [...body.querySelectorAll(".hk-grid .hk-tile")].map((t) => ({
          label: (t.querySelector(".hk-th") || {}).textContent?.trim() || "", value: (t.querySelector(".hk-v") || {}).textContent?.trim() || "",
          level: (t.querySelector(".hk-lv") || {}).textContent?.trim() || "", colour: t.style.getPropertyValue("--c").trim(),
          on: t.querySelectorAll(".hk-meter i.on").length,
        })),
        days: [...body.querySelectorAll(".hk-days .hk-d")].map((b) => ({
          day: (b.querySelector("span") || {}).textContent?.trim() || "", temp: (b.querySelector("small") || {}).textContent?.trim() || "",
          colour: b.style.getPropertyValue("--c").trim(), now: b.classList.contains("now"), t: b.dataset.t || "",
        })),
        utc: this.useUTC,
        ...(body.querySelector(".hk-hero")?.dataset || {}),           // a rain area names its own picture texts
      };
      if (info.slug) {                                                  // the strip around the time shown, not from its start
        const at = info.days.findIndex((d) => d.now);
        info.days = info.days.slice(Math.max(0, Math.min(at - 3, info.days.length - 8)));
      }
      const e = this.rainSel && this.rainEntry();
      const shape = this.rainSel ? e && this.rainShapes.get(e.area.id) : this.heatShapes && this.heatShapes.get(s.id);
      const mapCv = shape ? await this.heatCaptureMap(shape).catch((err) => { console.warn("map capture failed", err); return null; }) : null;
      const cv = await this.heatStoryCanvas(info, mapCv);
      const blob = await new Promise((ok) => cv.toBlob(ok, "image/png"));
      if (!blob) throw new Error("no image");
      this.flushURL();
      const url = location.href, name = `klimatikal-${info.slug || "heat"}-${(info.title || "area").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40)}.png`;
      const file = new File([blob], name, { type: "image/png" });
      const text = `${info.title}, ${info.when}\n${info.level}\n${url}`;
      const coarse = window.matchMedia && matchMedia("(pointer: coarse)").matches;
      if (coarse && navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], text, title: info.title }); flash(true, tt("Shared", "Dibagikan")); return; }
        catch (err) { if (err && err.name === "AbortError") { delete btn.dataset.msg; return; } }
      }
      const a2 = document.createElement("a");
      a2.href = URL.createObjectURL(blob); a2.download = name; document.body.appendChild(a2); a2.click(); a2.remove();
      setTimeout(() => URL.revokeObjectURL(a2.href), 4000);
      await navigator.clipboard.writeText(text).catch(() => {});
      flash(true, tt("Picture saved, link copied", "Gambar disimpan, tautan disalin"));
    } catch (err) {
      console.warn("heat share failed", err);
      flash(false, tt("Could not make the picture", "Gagal membuat gambar"));
    } finally { delete btn.dataset.busy; }
  }

  // The map around an area, as the map draws it (shading, outline, place names): the view is fitted to the area clear of
  // the panel, drawn once it has settled, copied inside a render pass (the WebGL canvas keeps no copy), then put back.
  async heatCaptureMap(shape) {
    const m = this.map, cvs = m.getCanvas();
    const prev = { center: m.getCenter(), zoom: m.getZoom(), bearing: m.getBearing(), pitch: m.getPitch() };
    let w = Infinity, so = Infinity, e = -Infinity, n = -Infinity;
    for (const poly of shape.geometry.coordinates) for (const [x, y] of poly[0]) { w = Math.min(w, x); e = Math.max(e, x); so = Math.min(so, y); n = Math.max(n, y); }
    const cr = cvs.getBoundingClientRect(), pr = document.getElementById("hike").getBoundingClientRect();
    const pad = { top: 70, left: 40, right: 40, bottom: 70 };
    if (pr.width && pr.left > cr.left + cr.width / 2) pad.right += Math.max(0, cr.right - pr.left);            // docked on the right
    else if (pr.height && pr.top > cr.top + cr.height / 3) pad.bottom += Math.max(0, cr.bottom - pr.top);       // a sheet at the bottom
    // the part left free gets the shape of the picture's map (1080 x 590), so the whole area fits the crop
    const ASP = 1080 / 590, fw = cr.width - pad.left - pad.right, fh = cr.height - pad.top - pad.bottom;
    if (fw > fh * ASP) { const x = (fw - fh * ASP) / 2; pad.left += x; pad.right += x; }
    else { const x = (fh - fw / ASP) / 2; pad.top += x; pad.bottom += x; }
    const settle = () => new Promise((ok) => { const t = setTimeout(ok, 9000); m.once("idle", () => { clearTimeout(t); ok(); }); });
    try {
      m.fitBounds([[w, so], [e, n]], { padding: pad, maxZoom: 9, animate: false, bearing: 0, pitch: 0 });
      await settle();
      await new Promise((ok) => setTimeout(ok, 700));                                     // the terrain view and the outline follow the move
      await settle();
      const out = await new Promise((ok) => {
        m.once("render", () => {
          const k = cvs.width / cr.width, cv = document.createElement("canvas");
          cv.width = cvs.width; cv.height = cvs.height;
          cv.getContext("2d").drawImage(cvs, 0, 0);
          ok({ cv, free: [pad.left * k, pad.top * k, cvs.width - pad.right * k, cvs.height - pad.bottom * k] });
        });
        m.triggerRepaint();
      });
      return out;
    } finally { m.jumpTo(prev); }
  }

  // Copy link: the area's name, time and level, and the address that opens this area at this time.
  async heatCopyLink() {
    const btn = document.getElementById("hike-copy"), body = document.getElementById("hike-body"), id = this.hikeLang === "id";
    if (!btn || !(this.heatSel || this.rainSel) || !body) return;
    const q = (sel) => { const e = body.querySelector(sel); return e ? e.textContent.trim() : ""; };
    this.flushURL();
    const text = [[q(".hk-hero h2"), q(".hk-hero .hk-when")].filter(Boolean).join(", "), q(".hk-hero .hk-lvl b"), location.href].filter(Boolean).join("\n");
    let done = false;
    try { await navigator.clipboard.writeText(text); done = true; } catch { /* the old way below */ }
    if (!done) {
      try {
        const ta = document.createElement("textarea"); ta.value = text; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;top:-100px;opacity:0";
        document.body.appendChild(ta); ta.select(); done = document.execCommand("copy"); ta.remove();
      } catch { done = false; }
    }
    btn.classList.toggle("ok", done); btn.classList.toggle("bad", !done);
    btn.dataset.msg = done ? (id ? "Tautan disalin" : "Link copied") : (id ? "Gagal menyalin" : "Could not copy");
    clearTimeout(this._copyT); this._copyT = setTimeout(() => { btn.classList.remove("ok", "bad"); delete btn.dataset.msg; }, 2200);
  }

  // The picture itself. Top: the map, cropped around the area. Bottom: a card in the panel's colours with the sun scene,
  // the name, the region, the date and time, the level and what it means. Credits for the map and the forecast at the foot.
  async heatStoryCanvas(info, shot) {
    const W = 1080, H = 1920, cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const c = cv.getContext("2d"), FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', INK = "#0f172a", MUTE = "#4a5875";
    const col = /^#[0-9a-f]{6}$/i.test(info.colour) ? info.colour : "#d4473b", tt = (en, ind) => (info.id ? ind : en);
    const wrap = (txt, x, y, w, lh, max) => {
      let line = "", k = 0;
      for (const wd of String(txt).split(" ")) {
        const t = line ? `${line} ${wd}` : wd;
        if (c.measureText(t).width > w && line) { if (k === max - 1) { while (line && c.measureText(`${line}…`).width > w) line = line.slice(0, -1); c.fillText(`${line}…`, x, y); return y + lh; } c.fillText(line, x, y); y += lh; k++; line = wd; } else line = t;
      }
      if (line) { c.fillText(line, x, y); y += lh; }
      return y;
    };
    const fit = (txt, maxW, size, weight) => { let z = size; c.font = `${weight} ${z}px ${FONT}`; while (c.measureText(txt).width > maxW && z > 30) { z -= 2; c.font = `${weight} ${z}px ${FONT}`; } return z; };
    const rr = (x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };
    c.fillStyle = "#0b1220"; c.fillRect(0, 0, W, H);

    // --- the map: cropped to 1080 x 1160 around the area, inside the part of the view that was clear of the panel ---
    const MAPH = 660, SHOWN = 590;                                        // the card covers the lowest 70 px of the map
    if (shot) {
      // the free part of the view, which heatCaptureMap shaped to the picture's map with the area fitted inside, plus a margin
      const [fx0, fy0, fx1, fy1] = shot.free, mx = (fx1 - fx0) * 0.06, my = (fy1 - fy0) * 0.06;
      const sx = Math.max(0, fx0 - mx), sy = Math.max(0, fy0 - my), sw = Math.min(shot.cv.width, fx1 + mx) - sx, sh = Math.min(shot.cv.height, fy1 + my) - sy;
      const k = Math.max(W / sw, SHOWN / sh), dw = sw * k, dh = sh * k;
      c.drawImage(shot.cv, sx, sy, sw, sh, (W - dw) / 2, (SHOWN - dh) / 2, dw, dh);
    }
    let g = c.createLinearGradient(0, 0, 0, 250); g.addColorStop(0, "rgba(8,12,24,.8)"); g.addColorStop(1, "rgba(8,12,24,0)");
    c.fillStyle = g; c.fillRect(0, 0, W, 250);
    g = c.createLinearGradient(0, MAPH - 260, 0, MAPH); g.addColorStop(0, "rgba(8,12,24,0)"); g.addColorStop(1, "rgba(8,12,24,.7)");
    c.fillStyle = g; c.fillRect(0, MAPH - 260, W, 260);
    // brand mark and the kind of picture, over the map
    // the Klimatikal mark and wordmark (the site header's file for dark backgrounds), else the name as text
    c.textBaseline = "alphabetic";
    const logo = await new Promise((ok) => {
      const im = new Image(), t = setTimeout(() => { im.onload = null; ok(null); }, 3000);
      im.onload = () => { clearTimeout(t); ok(im); };
      im.onerror = () => { clearTimeout(t); ok(null); };
      im.src = new URL("brand/klimatikal-wordmark-on-dark.svg", location.href).href;
    });
    if (logo) c.drawImage(logo, 44, 40, 300, 300 * 120 / 485);
    else { c.fillStyle = "#ffffff"; c.font = `800 42px ${FONT}`; c.fillText("klimatikal", 56, 96); }
    c.fillStyle = "rgba(255,255,255,.85)"; c.font = `700 22px ${FONT}`; c.fillText((info.eyebrow || tt("Heat stress area", "Area tekanan panas")).toUpperCase(), 56, 148);
    c.textAlign = "right"; c.fillStyle = "rgba(255,255,255,.8)"; c.font = `500 17px ${FONT}`;
    c.fillText(tt("Map: © OpenStreetMap contributors, OpenFreeMap, Natural Earth", "Peta: © kontributor OpenStreetMap, OpenFreeMap, Natural Earth"), W - 36, MAPH - 92);
    c.textAlign = "left";

    // --- the card ---
    const TOP = MAPH - 70, X = 56, CW = W - 2 * X;
    rr(0, TOP, W, H - TOP + 60, 48); c.fillStyle = "#fff5f5"; c.fill();
    g = c.createLinearGradient(0, TOP, 0, TOP + 460); g.addColorStop(0, `${col}33`); g.addColorStop(1, `${col}00`);
    rr(0, TOP, W, 460, 48); c.fillStyle = g; c.fill();
    if (info.scene) {                                                    // the panel's sun and skyline, still
      const svg = info.scene.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="540" ');
      await new Promise((ok) => {
        const im = new Image();
        const t = setTimeout(() => { im.onload = null; ok(); }, 3000);   // late: left out, never drawn over the text
        im.onload = () => { clearTimeout(t); try { c.save(); c.beginPath(); c.rect(0, TOP, W, 470); c.clip(); c.drawImage(im, 0, TOP - 40, W, W / 2); c.restore(); } catch { /* left out */ } ok(); };
        im.onerror = () => { clearTimeout(t); ok(); };
        im.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      });
    }
    // at most two lines beside the sun: the size comes down until the words wrap into two
    const lines = (txt, w) => { let n = 1, line = ""; for (const wd of String(txt).split(" ")) { const t = line ? `${line} ${wd}` : wd; if (c.measureText(t).width > w && line) { n++; line = wd; } else line = t; } return n; };
    const TW = CW - 250;
    let tz = 58;
    c.font = `800 ${tz}px ${FONT}`;
    while (tz > 38 && lines(info.title, TW) > 2) { tz -= 2; c.font = `800 ${tz}px ${FONT}`; }
    let y = TOP + 92;
    c.fillStyle = INK; y = wrap(info.title, X, y, TW, tz * 1.12, 2);
    c.fillStyle = MUTE; c.font = `600 28px ${FONT}`;
    if (info.region) y = wrap(info.region, X, y + 2, CW, 38, 1);
    c.font = `500 24px ${FONT}`; y = wrap(info.size, X, y, CW, 34, 1);
    if (info.when) {                                                    // the date and time, as the panel's pill
      c.font = `800 26px ${FONT}`; const when = info.when.toUpperCase(), tw = c.measureText(when).width;
      rr(X, y + 4, tw + 44, 52, 26); c.fillStyle = "rgba(255,255,255,.92)"; c.fill();
      c.fillStyle = INK; c.fillText(when, X + 22, y + 39); y += 84;
    }
    if (info.level) {
      c.fillStyle = INK; const lz = fit(info.level, CW - 56, 50, 800);
      c.beginPath(); c.arc(X + 16, y + lz * 0.4, 14, 0, Math.PI * 2); c.fillStyle = col; c.fill();
      c.fillStyle = INK; c.font = `800 ${lz}px ${FONT}`; y = wrap(info.level, X + 46, y + lz * 0.78, CW - 46, lz * 1.1, 1);
    }
    c.fillStyle = "#1b2438"; c.font = `500 25px ${FONT}`; y = wrap(info.mean, X, y + 8, CW, 34, 3);
    c.fillStyle = MUTE; c.font = `italic 500 21px ${FONT}`;
    y = wrap(info.explain || tt("Feels-like temperature (UTCI): how hot it feels outdoors, from air temperature, humidity, wind and sunshine.",
      "Suhu terasa (UTCI): seberapa panas yang dirasakan di luar ruang, dari suhu udara, kelembapan, angin dan sinar matahari."), X, y + 4, CW, 28, 2);

    // --- the readings, as the panel's tiles: two by two ---
    const tiles = (info.tiles || []).filter((t) => t.value);
    if (tiles.length) {
      c.fillStyle = MUTE; c.font = `800 20px ${FONT}`;
      c.fillText((info.id ? "TERTINGGI DI AREA INI" : "HIGHEST IN THIS AREA"), X, y + 28);
      const GAP = 12, TWD = (CW - GAP) / 2, TH = 126, ty0 = y + 40;
      tiles.slice(0, 4).forEach((t, k) => {
        const tx = X + (k % 2) * (TWD + GAP), ty = ty0 + Math.floor(k / 2) * (TH + GAP), tc = /^#[0-9a-f]{6}$/i.test(t.colour) ? t.colour : col;
        rr(tx, ty, TWD, TH, 22); c.fillStyle = "#ffffff"; c.fill();
        c.fillStyle = MUTE; fit(t.label, TWD - 40, 20, 700); c.fillText(t.label, tx + 20, ty + 32);
        c.fillStyle = INK; c.font = `800 42px ${FONT}`; c.fillText(t.value, tx + 20, ty + 78);
        for (let q = 0; q < (info.slug ? 0 : 4); q++) { rr(tx + 20 + q * ((TWD - 40 - 18) / 4 + 6), ty + 90, (TWD - 40 - 18) / 4, 8, 4); c.fillStyle = q < t.on ? tc : "#dde3ee"; c.fill(); }
        c.fillStyle = INK; fit(t.level.toUpperCase(), TWD - 40, 17, 800); c.fillText(t.level.toUpperCase(), tx + 20, ty + 115);
      });
      y = ty0 + Math.ceil(Math.min(4, tiles.length) / 2) * (TH + GAP);
    }

    // --- the days ahead at the hottest point, as the panel's strip: each day's highest feels-like, today outlined ---
    const days = (info.days || []).filter((d) => d.day).slice(0, 8);
    if (days.length > 1) {
      c.fillStyle = MUTE; c.font = `800 20px ${FONT}`;
      c.fillText(info.daysHead || (info.id ? "BEBERAPA HARI KE DEPAN DI TITIK TERPANAS" : "DAYS AHEAD AT THE HOTTEST POINT"), X, y + 26);
      const G = 10, DW = (CW - G * (days.length - 1)) / days.length, DH = 110, dy = y + 40;
      const loc = info.id ? "id-ID" : "en-GB";
      days.forEach((d, k) => {
        const dx = X + k * (DW + G), dc = /^#[0-9a-f]{6}$/i.test(d.colour) ? d.colour : "#c9d1e2";
        // the date of the day's hottest hour, in the time zone the panel shows
        const when = d.t ? new Date(Number(d.t)) : null;          // data-t is milliseconds since 1970
        const date = when && !Number.isNaN(when.getTime()) ? when.toLocaleDateString(loc, { day: "numeric", month: "short", timeZone: info.utc ? "UTC" : undefined }) : "";
        rr(dx, dy, DW, DH, 18); c.fillStyle = dc; c.fill();
        if (d.now) { rr(dx + 2, dy + 2, DW - 4, DH - 4, 16); c.strokeStyle = INK; c.lineWidth = 4; c.stroke(); }
        c.textAlign = "center"; c.fillStyle = "#10162a";
        c.font = `800 21px ${FONT}`; c.fillText(d.day, dx + DW / 2, dy + 30);
        if (date) { c.font = `600 17px ${FONT}`; fit(date, DW - 12, 17, 600); c.fillText(date, dx + DW / 2, dy + 53); }
        c.font = `800 28px ${FONT}`; c.fillText(d.temp, dx + DW / 2, dy + 92);
        c.textAlign = "left";
      });
      y = dy + DH;
    }

    // --- the invitation to the map ---
    const invite = info.invite || tt("Check heat stress where you are on the map at klimatikal.com", "Cek tekanan panas di daerah Anda di peta klimatikal.com");
    c.font = `800 27px ${FONT}`;
    const iy = y + 22;
    rr(X, iy, CW, 66, 33); c.fillStyle = col; c.fill();
    c.fillStyle = "#ffffff"; c.textAlign = "center"; fit(invite, CW - 60, 27, 800); c.fillText(invite, W / 2, iy + 43); c.textAlign = "left";
    y = iy + 66;

    // --- foot: the warning line, the forecast credit and the address, held to the bottom ---
    c.fillStyle = col; c.fillRect(0, H - 12, W, 12);
    c.fillStyle = INK; c.font = `800 34px ${FONT}`; c.fillText("klimatikal.com", X, H - 44);
    c.fillStyle = MUTE; c.font = `500 17px ${FONT}`; c.textAlign = "right";
    c.fillText(tt(`${info.model || "ECMWF IFS"} open data (CC BY 4.0), ${info.run} run`, `Data terbuka ${info.model || "ECMWF IFS"} (CC BY 4.0), run ${info.run}`), W - X, H - 48); c.textAlign = "left";
    const warn = info.agency ? tt(`Guidance from a forecast model, not a warning. Official warnings: ${info.agency}.`, `Panduan dari model prakiraan, bukan peringatan. Peringatan resmi: ${info.agency}.`) : (info.note || "");
    c.font = `500 21px ${FONT}`; wrap(warn, X, Math.max(y + 36, H - 96), CW, 28, 1);
    return cv;
  }

  // The grouping and the outlines are in heat-areas.js (tested in tests/heat-areas.test.js).
  heatAreaFind(A, B, blend, spec) {
    const g = this.manifest.grid, W = g.width, H = g.height;
    const { lab, areas } = HeatAreas.find(A, B, blend, { W, H, level: spec.level, extreme: spec.extreme });
    return { lab, areas, W, H, res: 360 / W, spec, A, B, blend };
  }

  heatAreaGeoJSON({ lab, areas, W, H, spec }) {
    return HeatAreas.toGeoJSON(lab, areas, W, H, spec.extreme);
  }

  // Is there a heat area under this screen point?
  // A spot for a preset guide to point at: something on screen that opens the preset's panel when clicked, with
  // no control over it. The last spot is kept while it still works, so the ring does not jump about.
  tourTarget(preset, last) {
    if (preset === "convection") {
      const el = document.querySelector('[data-tour="monitor"]');
      return el && !el.hidden && el.getClientRects().length ? { el } : null;
    }
    const map = this.map;
    if (!map) return null;
    const canvas = map.getCanvas(), box = canvas.getBoundingClientRect();
    const hit = {
      heat: (p) => this.heatHit(p) && !this.placeAtPoint(p),
      synoptic: (p) => !!(this.rainHit(p) || this.frontAt(p)) && !this.placeAtPoint(p),
      hike: (p) => this.hikeHit(p),
      astro: (p) => !!this.placeAtPoint(p),
    }[preset];
    if (!hit) return null;
    const at = (lngLat) => {
      const point = map.project(lngLat), x = box.left + point.x, y = box.top + point.y;
      if (point.x < 30 || point.y < 30 || point.x > box.width - 30 || point.y > box.height - 30) return null;
      return document.elementFromPoint(x, y) === canvas && hit(point) ? { x, y, point, lngLat } : null;
    };
    const kept = last && last.lngLat && at(last.lngLat);
    if (kept) return kept;
    const cx = box.width / 2, cy = box.height / 2;
    if (preset === "hike") {       // the markers' own positions, nearest the middle first
      const near = [...(this.hikeById ? this.hikeById.values() : [])]
        .map((m) => ({ m, p: map.project([m.lon, m.lat]) }))
        .sort((a, b) => Math.hypot(a.p.x - cx, a.p.y - cy) - Math.hypot(b.p.x - cx, b.p.y - cy));
      for (const { m } of near) { const found = at(new maplibregl.LngLat(m.lon, m.lat)); if (found) return found; }
      return null;
    }
    const spots = [];
    for (let x = 30; x <= box.width - 30; x += 32) for (let y = 30; y <= box.height - 30; y += 32) spots.push([x, y]);
    spots.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy));
    for (const [x, y] of spots) {
      // A heat area is ringed inside, not on its edge, where one of the sides still hits.
      if (preset === "heat" && !(hit({ x: x - 10, y }) && hit({ x: x + 10, y }) && hit({ x, y: y - 10 }) && hit({ x, y: y + 10 }))) continue;
      const found = at(map.unproject([x, y]));
      if (found) return found;
    }
    // At night there is often no heat area in view: offer the nearest drawn one, which "Show me" opens and moves to.
    if (preset === "heat" && this.heatAreas && this.heatShapes && this.heatShapes.size) {
      const here = map.getCenter(), far = (id) => { const a = this.heatAreas.areas[id - 1]; return here.distanceTo(new maplibregl.LngLat(a.midLon, a.midLat)); };
      return { far: [...this.heatShapes.keys()].reduce((best, id) => (far(id) < far(best) ? id : best)) };
    }
    return null;
  }

  heatHit(point) {
    return this.preset === "heat" && !!this.map.getLayer("heat-area-fill") && this.map.queryRenderedFeatures(point, { layers: ["heat-area-fill"] }).length > 0;
  }

  // Opens the area at (or within two cells of) a point, such as a warning triangle, whose position can sit just outside
  // the raw cells when the height adjustment moved it. Returns false when there is none.
  heatSelectAt(lon, lat, pan) {
    const R = this.heatAreas;
    if (!R) return false;
    const best = HeatAreas.areaNear(R.lab, R.W, R.H, lon, lat, 2);
    if (!best) return false;
    this.heatSelect(best, pan);
    return true;
  }

  heatSelect(id, pan) {
    const R = this.heatAreas, a = R && R.areas[id - 1];
    if (!a) return;
    if (this.hikeSel) this.hikeClose(false);
    this.heatSel = { id, cells: new Set(a.cells), lon: a.lon, lat: a.lat, gone: false };
    const el = document.getElementById("hike");
    el.hidden = false; el.classList.add("heat");
    document.body.classList.add("hike-open");
    // On a phone the panel is a sheet over the lower part, so the area goes above the middle.
    if (pan && window.innerWidth <= 700) this.map.easeTo({ center: [a.midLon, a.midLat], offset: [0, -window.innerHeight * 0.2], duration: 600 });
    else if (pan) requestAnimationFrame(() => {    // after the map has narrowed: bring the area in if it now sits near an edge or under the layer list
      const map = this.map, c = map.getCanvas(), p = map.project([a.midLon, a.midLat]);
      if (p.x < c.clientWidth * 0.3 || p.x > c.clientWidth * 0.85 || p.y < c.clientHeight * 0.15 || p.y > c.clientHeight * 0.8) map.easeTo({ center: [a.midLon, a.midLat], duration: 600 });
    });
    this.heatPaintSel();
    this.heatPanel();
    this.writeURL();
  }

  // After the time changes: the area now is the one that shares the most cells with the one chosen. When none does (at
  // night, or once the heat has eased), the panel says so and keeps the old cells, so the area is found again when the
  // heat returns to the same place.
  heatTrack() {
    const s = this.heatSel, R = this.heatAreas;
    if (!s || !R) return;
    const best = HeatAreas.follow(R.lab, s.cells);
    if (best) { const a = R.areas[best - 1]; Object.assign(s, { id: best, cells: new Set(a.cells), lon: a.lon, lat: a.lat, gone: false }); }
    else Object.assign(s, { id: 0, gone: true });
    this.heatPaintSel();
    this.heatPanel();
  }

  heatPaintSel() {
    const map = this.map;
    const f = ["==", ["id"], this.heatSel && !this.heatSel.gone ? this.heatSel.id : -1];
    for (const id of ["heat-area-sel-fill", "heat-area-sel"]) if (map && map.getLayer(id)) map.setFilter(id, f);
  }

  heatClose(write) {
    if (!this.heatSel) return;
    this.heatSel = null;
    this.hpToken = (this.hpToken || 0) + 1;
    const el = document.getElementById("hike");
    if (el) { el.classList.remove("heat"); if (!this.hikeSel) { el.hidden = true; document.body.classList.remove("hike-open"); } }
    this.heatPaintSel();
    if (write) this.writeURL();
  }

  // Everything the panel shows beyond the area itself: the highest feels-like (sun and shade), wet-bulb and UV over the
  // area's cells, the towns inside it with their value, and the forecast at the hottest cell (the meteogram's point tiles).
  async heatPanelData(a, s) {
    const R = this.heatAreas, out = {};
    const i = Math.floor(this.stepIndex), blend = this.stepIndex - i;
    if (a && R) {
      const maxOver = async (layer) => {
        if (!this.manifest.layers[layer]) return null;
        const [A, B] = await Promise.all([this.valueGrid(layer, i), this.valueGrid(layer, i + 1)]);
        let m = -Infinity;
        for (const n of a.cells) { const v = A[n] + (B[n] - A[n]) * blend; if (v > m) m = v; }
        return Number.isFinite(m) ? m : null;
      };
      const [sun, shade, wb, uv] = await Promise.all(["utci_sun", "utci_shade", "wetbulb", "uvi"].map((l) => maxOver(l).catch(() => null)));
      Object.assign(out, { sun, shade, wb, uv });
      // The places inside the drawn outline (heatAreaShapes), with the value the map shows at each: the feels-like
      // temperature moved to the ground height where the terrain is loaded, else the model value between cells. An area
      // with no drawn outline (cooled below the level everywhere) falls back to the places in its model cells.
      const places = await this.searchPlaces().catch(() => []);
      const spec = R.spec, ls = this.manifest.layers[spec.layer];
      let GA = null, GB = null;
      if (ls && ls.terrain) [GA, GB] = await Promise.all([this.terrainGrids(spec.layer, i), this.terrainGrids(spec.layer, i + 1)]).catch(() => [null, null]);
      const tc = GA && this.tcActive(spec.layer);
      const valueAt = (lng, lat) => GA ? this.tcValue(GA, GB, blend, lng, lat, tc ? this.demAt(lng, lat) : null).value
        : R.A[Math.round((90 - lat) / R.res) * R.W + Math.round((lng + 180) / R.res)];
      const shape = this.heatShapes && this.heatShapes.get(a.id);
      let bb = null;
      if (shape) {
        bb = [Infinity, Infinity, -Infinity, -Infinity];
        for (const poly of shape.geometry.coordinates) for (const [lng, lat] of poly[0]) {
          bb[0] = Math.min(bb[0], lng); bb[1] = Math.min(bb[1], lat); bb[2] = Math.max(bb[2], lng); bb[3] = Math.max(bb[3], lat);
        }
      }
      const towns = [];
      for (const p of places) {
        if (shape) {
          if (p.lng < bb[0] || p.lng > bb[2] || p.lat < bb[1] || p.lat > bb[3] || !HeatAreas.inShape(shape.geometry.coordinates, p.lng, p.lat)) continue;
        } else {
          const x = Math.round((p.lng + 180) / R.res), y = Math.round((90 - p.lat) / R.res);
          if (x < 0 || y < 0 || x >= R.W || y >= R.H || R.lab[y * R.W + x] !== a.id) continue;
        }
        // Importance: the population where Natural Earth gives one, else a small stand-in by OpenStreetMap class (many
        // regency towns are tagged city), so a known city of 150,000 comes before them; ties by OpenStreetMap's rank.
        towns.push({ name: p.n, lng: p.lng, lat: p.lat, cls: p.cls || 0, pop: p.pop || 0, rank: p.rank ?? 99,
                     v: valueAt(p.lng, p.lat), score: p.pop || [0, 1e3, 1e4, 5e4][p.cls || 0] || 0 });
      }
      towns.sort((p, q) => q.score - p.score || p.rank - q.rank || q.v - p.v);
      out.towns = towns;
      // The title leaves out a village or town named like a city elsewhere ("Bandung" near Brebes).
      const odd = HeatAreas.misleading(places);
      out.titleTowns = towns.filter((t) => !odd(t));
      if (a.km2 >= HeatAreas.REGION_KM2) out.region = await this.heatRegion(a).catch((err) => { console.warn("region name unavailable", err); return null; });
    }
    if (this.manifest.points) {
      const key = `${s.lat},${s.lon}`;
      this.hpSeries = this.hpSeries || new Map();
      if (!this.hpSeries.has(key)) this.hpSeries.set(key, this.loadMeteoSeries({ lat: s.lat, lon: s.lon }).catch(() => null));
      out.series = await this.hpSeries.get(key);
    }
    return out;
  }

  // Which provinces or states a large area covers (HeatAreas.describeRegion), from geo/regions.json (Natural Earth
  // admin-1, pipeline/make_regions.py), fetched the first time a large area is opened. Cached per area and time.
  async heatRegion(a, R = this.heatAreas, key = `${this.haKey}/${a.id}`) {
    this.hrCache = this.hrCache || new Map();
    if (this.hrCache.has(key)) return this.hrCache.get(key);
    this.regionsP = this.regionsP || fetch(new URL("geo/regions.json", location.href).href)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status} for regions.json`))))
      .then((d) => d.regions)
      .catch((err) => { this.regionsP = null; throw err; });
    const regions = await this.regionsP;
    const hits = a.cells.map((n) => {
      const x = n % R.W, y = (n - x) / R.W, lng = x * R.res - 180, lat = 90 - y * R.res;
      return { r: countryAt(regions, lng, lat, 0.15), lng, lat };
    });
    const d = HeatAreas.describeRegion(hits, a.km2);
    this.hrCache.set(key, d);
    if (this.hrCache.size > 40) this.hrCache.delete(this.hrCache.keys().next().value);
    return d;
  }

  async heatPanel() {
    const s = this.heatSel, body = document.getElementById("hike-body");
    if (!s || !body) return;
    this.shareLabel();
    const token = this.hpToken = (this.hpToken || 0) + 1;
    const R = this.heatAreas, a = !s.gone && R ? R.areas[s.id - 1] : null;
    const key = `${s.id}/${s.lat},${s.lon}/${this.haKey}/${this.hikeLang}/${this.shadeOn}`;
    if (this.hpLast !== key) {                     // a quick first draw while the rest loads
      const scroll = body.scrollTop;
      body.innerHTML = this.heatPanelHTML(a, s, null);
      body.scrollTop = scroll;
    }
    const extra = await this.heatPanelData(a, s).catch((err) => { console.warn("heat area details unavailable", err); return {}; });
    if (token !== this.hpToken) return;
    this.hpLast = key;
    const scroll = body.scrollTop;
    // redrawn when the outline moves as well, so a section the reader opened stays open
    const open = [...body.querySelectorAll("details[open]")].map((d) => d.className);
    body.innerHTML = this.heatPanelHTML(a, s, extra);
    for (const c of open) { const d = c && body.querySelector(`details.${c.split(" ")[0]}`); if (d) d.open = true; }
    body.scrollTop = scroll;
  }

  heatPanelHTML(a, s, x) {
    const id = this.hikeLang === "id", tt = (en, ind) => (id ? ind : en), esc = escapeHTML, loc = id ? "id-ID" : "en-GB";
    const tier = (v, list) => list.find(([lo]) => v >= lo) || list[list.length - 1];
    const name = (t) => (id ? t[4] : t[1]), why = (t) => (id ? t[5] : t[3]);
    const num = (v, d = 0) => v.toLocaleString(loc, { maximumFractionDigits: d, minimumFractionDigits: d });
    // Temperatures are cut to the whole degree below, not rounded: the class edges are whole degrees, so 37.6 °C shows as 37,
    // in the colour of Strong, and never as a "38" in the colour of the class below.
    const deg = (v) => num(Math.floor(v));
    const ll = `${num(Math.abs(s.lat), 1)}°${s.lat < 0 ? (id ? "LS" : "S") : (id ? "LU" : "N")} ${num(Math.abs(s.lon), 1)}°${s.lon < 0 ? (id ? "BB" : "W") : (id ? "BT" : "E")}`;
    const entry = this.axis && this.axis[Math.round(this.pos)], now = entry ? entry.t : null;
    const fmt = (d, o) => d.toLocaleString(loc, { timeZone: this.useUTC ? "UTC" : undefined, ...o });
    const stamp = now ? `${fmt(now, { weekday: "short", day: "numeric", month: "short" })}, ${fmt(now, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })} ${this.useUTC ? "UTC" : localTzName(now)}` : "";
    const mainName = this.shadeOn ? tt("in shade", "di tempat teduh") : tt("in direct sun", "di bawah matahari langsung");
    const towns = x && x.towns ? x.towns : [];
    // Named after up to three of the places inside the drawn outline; for a large area
    // its province or state (and where in it) goes on the line below. With no place inside, the province or state is the
    // title. Both are kept for the times the area has faded.
    // places at least a third of the area's width apart (about 13 km for 1,500 km², at most 0.25° or 28 km)
    if (x && x.titleTowns && a) s.names = HeatAreas.namePlaces(x.titleTowns, 3, Math.min(0.25, Math.max(0.05, (Math.sqrt(a.km2) / 111) * 0.35)));
    if (x && a) s.region = x.region || null;
    const list = (n) => (n.length < 3 ? n.join(tt(" and ", " dan ")) : `${n.slice(0, -1).join(", ")}${tt(" and ", ", dan ")}${n[n.length - 1]}`);
    const places = s.names && s.names.length ? list(s.names) : "";
    const region = s.region ? HeatAreas.regionTitle(s.region, id ? "id" : "en") : "";
    const title = places ? tt(`Around ${places}`, `Sekitar ${places}`) : region || tt(`Heat stress area at ${ll}`, `Area tekanan panas di ${ll}`);
    const includes = places && region ? `<div class="hk-sub">${esc(region)}</div>` : "";
    const peak = a ? a.peak : null;
    const T = peak !== null ? tier(peak, HEAT_TIERS.utci) : HEAT_TIERS.utci[HEAT_TIERS.utci.length - 1];
    const col = T[2];
    const scene = `<svg class="hk-scene" viewBox="0 0 400 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true">` +
      `<g class="hk-glow" style="transform-origin:330px 52px"><circle cx="330" cy="52" r="34" fill="${col}" opacity=".18"/></g>` +
      `<g class="hk-spin" style="transform-origin:330px 52px" stroke="${col}" stroke-width="3" stroke-linecap="round" opacity=".55">` +
      Array.from({ length: 12 }, (_, k) => { const t = k * Math.PI / 6; return `<line x1="${330 + 28 * Math.cos(t)}" y1="${52 + 28 * Math.sin(t)}" x2="${330 + 38 * Math.cos(t)}" y2="${52 + 38 * Math.sin(t)}"/>`; }).join("") + `</g>` +
      `<circle cx="330" cy="52" r="20" fill="${col}" opacity=".85"/>` +
      `<g class="hk-fog" style="animation-duration:4s" fill="none" stroke="${col}" stroke-width="2" opacity=".35"><path d="M150 150q15-8 30 0t30 0 30 0 30 0"/><path d="M230 166q15-8 30 0t30 0 30 0 30 0"/></g>` +
      `<path d="M0 200V182h30v-14h22v14h16v-24h26v24h20v-10h24v10h40v-18h18v18h34v-30h24v30h20v-12h26v12h30v-20h22v20h48v18z" fill="${col}" opacity=".22"/></svg>`;
    let html = `<div class="hk-hero" style="--c:${col};--t:${col}2e">${scene}<div class="hk-eyebrow">${tt("Heat stress area", "Area tekanan panas")}</div><h2>${esc(title)}</h2>` +
      includes + `<div class="hk-sub">${a ? `${tt("About", "Luas sekitar")} ${num(Math.round(a.km2 / 100) * 100)} km², ${tt("hottest at", "terpanas di")} ${ll}` : ll}</div>` +
      (stamp ? `<div class="hk-when">${esc(stamp)}</div>` : "");
    if (a) {
      html += `<div class="hk-lvl"><i></i><b>${esc(name(T))}</b></div>` +
        `<p class="hk-mean">${esc(tt(`Feels like up to ${deg(peak)} °C ${mainName}.`, `Terasa hingga ${deg(peak)} °C ${mainName}.`))} ${esc(why(T))}</p>`;
    } else {
      html += `<p class="hk-mean">${esc(tt("At this time no part of this area reaches Very strong heat stress. The outline returns if the heat does: choose another time, or a day below.",
        "Pada waktu ini tidak ada bagian area ini yang mencapai tekanan panas sangat kuat. Garis batasnya muncul lagi bila panasnya kembali: pilih waktu lain, atau salah satu hari di bawah."))}</p>`;
    }
    html += `<p class="hk-note">${esc(tt("Guidance from a forecast model, not a warning.", "Panduan dari model prakiraan, bukan peringatan."))}</p></div>`;

    if (a) {
      const meter = (v, list, edges) => [0, 1, 2, 3].map((k) => `<i${v !== null && v >= edges[k] ? " class=\"on\"" : ""}></i>`).join("");
      const tile = (icon, label, v, unit, list, edges, note) => {
        if (v === null || v === undefined) return "";
        const t = tier(v, list);
        return `<div class="hk-tile" style="--c:${t[2]}"><div class="hk-th"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg>${esc(label)}</div>` +
          `<div class="hk-v">${unit ? deg(v) : num(v, 1)}${unit}</div><div class="hk-meter" aria-hidden="true">${meter(v, list, edges)}</div><div class="hk-lv">${esc(name(t))}</div><p>${esc(note || why(t))}</p></div>`;
      };
      const SUN = `<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>`;
      const SHADE = `<path d="M3 12a9 9 0 0 1 18 0z"/><path d="M12 12v7a2 2 0 0 0 4 0"/>`;
      const DROP = `<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>`;
      const UVI = `<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/><path d="M6 6l1.5 1.5M16.5 16.5 18 18M6 18l1.5-1.5M16.5 7.5 18 6"/>`;
      const UE = [26, 32, 38, 46];
      const tiles = (x ? [
        tile(SUN, tt("Feels like, sun", "Terasa di bawah matahari"), x.sun, " °C", HEAT_TIERS.utci, UE),
        tile(SHADE, tt("Feels like, shade", "Terasa di tempat teduh"), x.shade, " °C", HEAT_TIERS.utci, UE),
        tile(DROP, tt("Wet-bulb", "Suhu bola basah"), x.wb, " °C", HEAT_TIERS.wb, [24, 28, 31, 35]),
        tile(UVI, tt("UV index", "Indeks UV"), x.uv, "", HEAT_TIERS.uv, [3, 6, 8, 11]),
      ].join("") : "");
      html += `<h3>${tt("Highest in this area", "Tertinggi di area ini")}</h3>` +
        (x ? `<div class="hk-grid">${tiles}</div>` : `<p class="hk-text">${tt("Loading…", "Memuat…")}</p>`);
      // What the feels-like numbers are, said once, where the numbers are
      html += `<div class="hk-utci"><b>${tt("What is the feels-like temperature?", "Apa itu suhu terasa?")}</b><p>${esc(tt(
        "It is the UTCI (Universal Thermal Climate Index): how hot it feels to a person outdoors, combining air temperature, humidity, wind and sunshine. In direct sun it can be well above the air temperature; in the shade it is lower. Its heat stress classes are an international standard: moderate from 26 °C, strong from 32 °C, very strong from 38 °C and extreme from 46 °C.",
        "Suhu terasa di sini adalah UTCI (Universal Thermal Climate Index): seberapa panas yang dirasakan orang di luar ruang, dari gabungan suhu udara, kelembapan, angin dan sinar matahari. Di bawah matahari langsung angkanya bisa jauh di atas suhu udara; di tempat teduh lebih rendah. Kelas tekanan panasnya baku secara internasional: sedang mulai 26 °C, kuat mulai 32 °C, sangat kuat mulai 38 °C dan ekstrem mulai 46 °C."))}` +
        (this.manifest && this.manifest.utci_correction ? ` ${esc(this.manifest.utci_correction.tmrt_shade ? tt(
          "The forecast is corrected for known errors: air temperature, humidity and wind against weather stations (in Indonesia, mainland Southeast Asia and northern Australia), and the radiant heat in sun and in shade against the ERA5-HEAT method.",
          "Prakiraan ini dikoreksi untuk kesalahan model yang sudah diketahui: suhu udara, kelembapan dan angin terhadap stasiun cuaca (di Indonesia, daratan Asia Tenggara dan Australia utara), serta panas radiasi di bawah matahari dan di tempat teduh terhadap metode ERA5-HEAT.") : tt(
          "The forecast is corrected for known errors: air temperature, humidity and wind against weather stations (in Indonesia, mainland Southeast Asia and northern Australia), and the sun's heat against the ERA5-HEAT reference.",
          "Prakiraan ini dikoreksi untuk kesalahan model yang sudah diketahui: suhu udara, kelembapan dan angin terhadap stasiun cuaca (di Indonesia, daratan Asia Tenggara dan Australia utara), serta panas matahari terhadap rujukan ERA5-HEAT."))}` : "") +
        `</p></div>`;
      if (x && x.sun !== null && x.wb !== null && x.wb >= 31 && Math.max(x.sun, x.shade ?? -99) >= 38) {
        html += `<p class="hk-text hk-compound">${esc(tt("Heat and humidity together: where both are high, sweat barely cools the body, so the risk is higher than either number suggests.",
          "Panas dan lembap sekaligus: bila keduanya tinggi, keringat hampir tidak mendinginkan tubuh, sehingga risikonya lebih besar daripada yang ditunjukkan tiap angka."))}</p>`;
      }
      const ext = a.extKm2 > 0 ? tt(` Of this, about ${num(Math.max(100, Math.round(a.extKm2 / 100) * 100))} km² reaches Extreme heat stress.`, ` Dari luas ini, sekitar ${num(Math.max(100, Math.round(a.extKm2 / 100) * 100))} km² mencapai tekanan panas ekstrem.`) : "";
      html += `<p class="hk-text">${esc(tt(`The area covers ${a.cells.length} model grid ${a.cells.length === 1 ? "cell" : "cells"} of about 28 km, roughly ${num(Math.round(a.km2 / 100) * 100)} km², at or above Very strong heat stress (38 °C) ${mainName}.`,
        `Area ini mencakup ${a.cells.length} sel grid model berukuran sekitar 28 km, kira-kira ${num(Math.round(a.km2 / 100) * 100)} km², dengan tekanan panas sangat kuat (38 °C) atau lebih ${mainName}.`))}${esc(ext)}</p>`;
      if (x) {
        if (towns.length) {
          const shown = towns.slice(0, 10);
          html += `<h3>${tt("Places in this area", "Tempat di area ini")}</h3><ul class="hk-towns">` +
            shown.map((t) => { const tc = tier(t.v, HEAT_TIERS.utci); return `<li><span>${esc(t.name)}</span><b style="--c:${tc[2]}">${deg(t.v)}°</b></li>`; }).join("") + `</ul>` +
            `<div class="hk-key">${esc(tt(`${towns.length > shown.length ? `The ${shown.length} largest of ${towns.length} places. ` : ""}Feels-like temperature ${mainName} at each place as the map shows it (moved to the ground height from zoom 5), not the street.`,
              `${towns.length > shown.length ? `${shown.length} tempat terbesar dari ${towns.length}. ` : ""}Suhu terasa ${mainName} di tiap tempat seperti yang ditampilkan peta (disesuaikan ke ketinggian tanah mulai zoom 5), bukan di jalan.`))}</div>`;
        } else html += `<h3>${tt("Places in this area", "Tempat di area ini")}</h3><p class="hk-text">${tt("No town or village in our place list falls inside this area.", "Tidak ada kota atau desa dalam daftar tempat kami yang berada di area ini.")}</p>`;
      }
    }

    // The days ahead at the hottest cell: each day's highest feels-like, as a strip of day buttons (tap to go to that day's peak).
    const d = x && x.series;
    if (d && d.utci && d.utcis) {
      const T = this.meteoTimes(), vals = this.shadeOn ? d.utcis : d.utci, off = Math.round(s.lon / 15) * 3600e3;
      const days = [];
      T.forEach((t, k) => {
        const day = new Date(t + off).toISOString().slice(0, 10);
        let e = days[days.length - 1];
        if (!e || e.day !== day) days.push(e = { day, max: -Infinity, t, k });
        if (vals[k] > e.max) { e.max = vals[k]; e.t = t; }
      });
      const today = now ? new Date(now.getTime() + off).toISOString().slice(0, 10) : "";
      const hot = days.filter((e) => e.max >= 38).length;
      const chips = days.map((e) => {
        const tc = tier(e.max, HEAT_TIERS.utci), w = new Date(e.day + "T12:00:00Z").toLocaleDateString(loc, { timeZone: "UTC", weekday: "short" });
        return `<button type="button" class="hk-d${e.day === today ? " now" : ""}" style="--c:${tc[2]}" data-t="${e.t}" aria-pressed="${e.day === today}" aria-label="${tt("Show", "Tampilkan")} ${esc(w)}"><span>${esc(w)}</span><small>${deg(e.max)}°</small></button>`;
      }).join("");
      html += `<h3>${tt("Days ahead at the hottest point", "Beberapa hari ke depan di titik terpanas")}</h3><div class="hk-days">${chips}</div>` +
        `<div class="hk-key">${esc(tt(`Each day's highest feels-like temperature ${mainName} at the hottest 28 km cell of the area. ${hot} of ${days.length} forecast days reach Very strong heat stress there. Tap a day to go to its hottest hour.`,
          `Suhu terasa tertinggi tiap hari ${mainName} di sel 28 km terpanas area ini. ${hot} dari ${days.length} hari prakiraan mencapai tekanan panas sangat kuat di sana. Ketuk hari untuk menuju jam terpanasnya.`))}</div>`;
    }

    // Where to find official warnings: the weather service of the country the area lies in, when we list it.
    const c = Array.isArray(this.countries) ? countryAt(this.countries, s.lon, s.lat) : null;
    if (this.countries === undefined) this.loadCountries();
    const ag = c && WARNING_AGENCIES[c.a];
    const agency = ag ? `<a href="${ag[1]}" target="_blank" rel="noopener">${esc(ag[0].replace(/^the /, ""))}</a>` : tt("your national weather service", "layanan cuaca nasional Anda");
    const bands = HEAT_TIERS.utci.slice(0, 4).map((t) => `<div><i style="background:${t[2]}"></i><span><u>${esc(name(t))}</u> ${id ? "dari" : "from"} ${t[0]} °C. ${esc(why(t))}</span></div>`).join("");
    html += `<details class="hk-bands"><summary>${tt("How the area is found", "Cara area ditentukan")}</summary><div class="hk-b"><b>${tt("UTCI heat stress classes", "Kelas tekanan panas UTCI")}</b>${bands}` +
      `</div>` +
      `<p class="hk-ov">${esc(tt("An area is a group of touching model grid cells (0.25°, about 28 km) at or above Very strong heat stress at the time shown, at least two cells together (about 1,500 km² in the tropics); a single hot cell keeps only its triangle mark. An area larger than about 150,000 km² (roughly the size of Java) is split around its separate hottest cores, the cells in between going to the nearest core along the warmest ground. As the time changes, the panel follows the area that overlaps the one you chose most. The outline follows the shading: from zoom 5 it is traced from the feels-like temperature moved to the real ground height, so hot valleys just outside the cells are included and cooler high ground inside is left out. The numbers in this panel are for the model cells.",
        "Sebuah area adalah kumpulan sel grid model yang bersinggungan (0,25°, sekitar 28 km) dengan tekanan panas sangat kuat atau lebih pada waktu yang ditampilkan, paling sedikit dua sel bersama (sekitar 1.500 km² di daerah tropis); satu sel panas saja hanya diberi tanda segitiga. Area yang lebih luas dari sekitar 150.000 km² (kira-kira seluas Pulau Jawa) dibagi menurut inti-inti terpanasnya, dan sel di antaranya masuk ke inti terdekat melalui daerah yang paling panas. Saat waktu berubah, panel mengikuti area yang paling banyak bertumpang tindih dengan area yang Anda pilih. Garis batas mengikuti warna peta: mulai zoom 5, garis ditarik dari suhu terasa yang disesuaikan ke ketinggian tanah sebenarnya, sehingga lembah panas di tepi sel ikut masuk dan dataran tinggi yang lebih sejuk di dalamnya tidak. Angka di panel ini berlaku untuk sel grid model."))}</p></details>` +
      `<p class="hk-foot">${tt(`Forecast: ECMWF IFS open data (CC BY 4.0), grid of about 28 km, ${esc(this.manifest.run)} run. Place names: OpenStreetMap contributors (ODbL) and Natural Earth; province and state names: Natural Earth (public domain).`,
        `Prakiraan: data terbuka ECMWF IFS (CC BY 4.0), grid sekitar 28 km, run ${esc(this.manifest.run)}. Nama tempat: kontributor OpenStreetMap (ODbL) dan Natural Earth; nama provinsi dan negara bagian: Natural Earth (domain publik).`)}</p>` +
      this.paperLinkHTML("heat") +
      `<p class="hk-foot">${tt(`<b>Guidance, not a warning.</b> For official heat warnings, see ${agency}.`, `<b>Panduan, bukan peringatan.</b> Untuk peringatan panas resmi, lihat ${agency}.`)}</p>`;
    return html;
  }

  // ---- Day and night ---------------------------------------------------------
  // The sun's position from the date alone (low-precision almanac formulas,
  // good to a fraction of a degree): its declination, and the longitude where
  // it is overhead. Elevation anywhere follows from those two numbers.
  sunAt(date) {
    const rad = Math.PI / 180;
    const n = date.getTime() / 86400000 - 10957.5;               // days since J2000.0
    const L = 280.460 + 0.9856474 * n, gm = (357.528 + 0.9856003 * n) * rad;
    const lam = (L + 1.915 * Math.sin(gm) + 0.020 * Math.sin(2 * gm)) * rad;
    const eps = (23.439 - 0.0000004 * n) * rad;
    const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
    const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)) / rad;
    const gmst = (18.697374558 + 24.06570982441908 * n) * 15;      // degrees
    let lng = (ra - gmst) % 360;
    if (lng > 180) lng -= 360; if (lng < -180) lng += 360;
    return { dec, lng };
  }

  sunElevation(sun, lat, lng) {
    const rad = Math.PI / 180;
    return Math.asin(Math.sin(lat * rad) * Math.sin(sun.dec)
      + Math.cos(lat * rad) * Math.cos(sun.dec) * Math.cos((lng - sun.lng) * rad)) / rad;
  }

  // The line where the sun is at `elev` degrees, as two polylines (the evening
  // side east of the sun and the morning side west of it), found latitude by
  // latitude from cos(H) = (sin h - sin lat sin dec) / (cos lat cos dec).
  // Longitudes are left unwrapped and drawn three times (-360, 0, +360), which
  // covers the world copies. `ticks` adds short marks pointing into the dark.
  sunLine(sun, elev, latStep, tickDeg) {
    const rad = Math.PI / 180, sinH = Math.sin(elev * rad), sd = Math.sin(sun.dec), cd = Math.cos(sun.dec);
    const east = [], west = [], ticks = [];
    for (let lat = -85; lat <= 85.001; lat += latStep) {
      const c = (sinH - Math.sin(lat * rad) * sd) / (Math.cos(lat * rad) * cd);
      if (Math.abs(c) > 1) { east.push(null); west.push(null); continue; }    // sun never reaches this height here
      const H = Math.acos(c) / rad;
      east.push([sun.lng + H, lat]); west.push([sun.lng - H, lat]);
      if (tickDeg) { ticks.push([[sun.lng + H, lat], [sun.lng + H + tickDeg, lat]]); ticks.push([[sun.lng - H, lat], [sun.lng - H - tickDeg, lat]]); }
    }
    const runs = [];
    for (const side of [east, west]) {
      let cur = [];
      for (const pt of side) { if (pt) cur.push(pt); else { if (cur.length > 1) runs.push(cur); cur = []; } }
      if (cur.length > 1) runs.push(cur);
    }
    return { runs, ticks };
  }

  // The region where the sun is higher than `elev`, as one polygon ring with unwrapped longitudes (drawn
  // three times, like the lines). Per latitude that is the band of longitudes within H of the sun's, where
  // cos(H) = (sin h - sin lat sin dec) / (cos lat cos dec): H is 180 where the sun is always above h (polar
  // day) and 0 where it never is, so the ring stays one simple shape.
  sunPolygon(sun, elev, step) {
    const rad = Math.PI / 180, sinH = Math.sin(elev * rad), sd = Math.sin(sun.dec), cd = Math.cos(sun.dec);
    const west = [], east = [];
    for (let lat = -85; lat <= 85.001; lat += step) {
      const c = (sinH - Math.sin(lat * rad) * sd) / (Math.cos(lat * rad) * cd);
      const H = Math.acos(Math.max(-1, Math.min(1, c))) / rad;
      west.push([sun.lng - H, lat]); east.push([sun.lng + H, lat]);
    }
    return [...west, ...east.reverse(), west[0]];
  }

  dayNightText(lat, lng) {
    const astro = this.astroActive();
    if (!this.nightOn && !astro) return "";
    const t = this.axis[Math.round(this.pos)].t;
    const el = this.sunElevation(this.sunAt(t), lat, lng);
    if (!astro) return this.tr((el >= 0 ? "Day" : el >= -18 ? "Twilight" : "Night") + ` · sun ${el.toFixed(0)}°`,
      (el >= 0 ? "Siang" : el >= -18 ? "Senja" : "Malam") + ` · matahari ${el.toFixed(0)}°`);
    // Stargazing: the four stages, then the Moon, then what the overlays say here.
    const stage = this.tr(el >= 0 ? "Day" : el >= -6 ? "Civil twilight" : el >= -12 ? "Nautical twilight" : el >= -18 ? "Astronomical twilight" : "Astronomical night",
      el >= 0 ? "Siang" : el >= -6 ? "Senja sipil" : el >= -12 ? "Senja nautika" : el >= -18 ? "Senja astronomis" : "Malam astronomis");
    const mo = this.moonAt(t), mel = this.sunElevation(mo, lat, lng);
    return this.tr(`${stage} · sun ${el.toFixed(0)}° · Moon ${mel >= 0 ? mel.toFixed(0) + "° up" : "down"}, ${Math.round(mo.illum * 100)}% lit`,
      `${stage} · matahari ${el.toFixed(0)}° · Bulan ${mel >= 0 ? mel.toFixed(0) + "° di atas ufuk" : "di bawah ufuk"}, ${Math.round(mo.illum * 100)}% tersinari`) + this.astroValuesText(lat, lng);
  }

  // ---- Stargazing (the "astro" preset) --------------------------------------
  astroActive() { const p = this.preset && PRESETS[this.preset]; return !!(p && p.astro); }
  nightShown() { return this.nightOn || this.astroActive(); }

  // The Moon from the date alone (Meeus' abbreviated series, good to about half a degree, plenty for
  // a rise and set line and a phase): {dec, lng} like sunAt, so sunElevation and sunLine work on it,
  // plus `elong` (degrees east of the sun, 0 new, 180 full) and `illum` (lit fraction, 0..1).
  moonAt(date) {
    const rad = Math.PI / 180;
    const n = date.getTime() / 86400000 - 10957.5;
    const L = 218.316 + 13.176396 * n, M = (134.963 + 13.064993 * n) * rad, F = (93.272 + 13.229350 * n) * rad;
    const lon = (L + 6.289 * Math.sin(M)) * rad, lat = 5.128 * Math.sin(F) * rad;
    const eps = (23.439 - 0.0000004 * n) * rad;
    const dec = Math.asin(Math.sin(lat) * Math.cos(eps) + Math.cos(lat) * Math.sin(eps) * Math.sin(lon));
    const ra = Math.atan2(Math.sin(lon) * Math.cos(eps) - Math.tan(lat) * Math.sin(eps), Math.cos(lon)) / rad;
    const gmst = (18.697374558 + 24.06570982441908 * n) * 15;
    let lng = (ra - gmst) % 360;
    if (lng > 180) lng -= 360; if (lng < -180) lng += 360;
    const sl = ((280.460 + 0.9856474 * n) + 1.915 * Math.sin((357.528 + 0.9856003 * n) * rad)) % 360;   // sun's ecliptic longitude
    const elong = (((lon / rad - sl) % 360) + 360) % 360;
    return { dec, lng, elong, illum: (1 - Math.cos(elong * rad)) / 2 };
  }

  // 16 Moon phases as small icons (0 new, 4 first quarter, 8 full, 12 last quarter).
  moonImages() {
    const out = [], S = 44, r = 14;
    for (let i = 0; i < 16; i++) {
      const cv = document.createElement("canvas"); cv.width = cv.height = S;
      const c = cv.getContext("2d", { willReadFrequently: true }); c.translate(S / 2, S / 2);
      const e = (i / 16) * 2 * Math.PI, waning = e > Math.PI, ee = waning ? 2 * Math.PI - e : e;
      if (waning) c.scale(-1, 1);
      c.beginPath(); c.arc(0, 0, r, 0, 2 * Math.PI); c.fillStyle = "#46537a"; c.fill();
      // The lit part: the right half-disc, then back up the terminator ellipse (x radius r cos e).
      const a = r * Math.cos(ee);
      c.beginPath();
      for (let t = 0; t <= Math.PI + 1e-6; t += Math.PI / 24) c.lineTo(r * Math.sin(t), -r * Math.cos(t));
      for (let t = Math.PI; t >= -1e-6; t -= Math.PI / 24) c.lineTo(a * Math.sin(t), -r * Math.cos(t));
      c.closePath(); c.fillStyle = "#f4efd8"; c.fill();
      c.beginPath(); c.arc(0, 0, r, 0, 2 * Math.PI); c.lineWidth = 2; c.strokeStyle = "rgba(225,232,250,0.85)"; c.stroke();
      out.push(c.getImageData(0, 0, S, S));
    }
    return out;
  }

  updateNight() {
    const map = this.map, src = map && map.getSource("night-lines");
    this.updateAstro();
    if (!src || !this.axis) return;
    const astro = this.astroActive();
    const show = this.nightShown() ? "visible" : "none";
    for (const id of ["night-casing", "night-line", "night-twilight-casing", "night-twilight", "night-ticks", "night-sun"])
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", show);
    for (const id of ["night-moon-casing", "night-moon-line", "night-moon"])
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", astro ? "visible" : "none");
    for (const id of ["night-mask-twi", "night-mask-day"])
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", astro && this.dayMaskOn ? "visible" : "none");
    if (!this.nightShown()) { this.nightKey = null; return; }
    const t = this.axis[Math.round(this.pos)].t;
    const pxPerDeg = 512 * Math.pow(2, map.getZoom()) / 360;
    const key = `${Math.floor(t.getTime() / 60000)}|${Math.round(map.getZoom() * 2)}|${astro ? "a" : ""}${this.dayMaskOn ? "m" : ""}`;   // once a minute of map time, per half zoom level
    if (key === this.nightKey) return;
    this.nightKey = key;
    const sun = this.sunAt(t);
    const shifts = [-360, 0, 360];
    const line = (runs, props) => runs.flatMap((r) => shifts.map((d) => ({ type: "Feature", properties: props,
      geometry: { type: "LineString", coordinates: r.map(([x, y]) => [x + d, y]) } })));
    const latStep = Math.max(0.5, 14 / pxPerDeg);
    const horizon = this.sunLine(sun, 0, Math.max(0.5, 22 / pxPerDeg), 7 / pxPerDeg);     // ticks every ~22 px, 7 px long
    const features = [
      ...line(this.sunLine(sun, 0, latStep).runs, { k: "horizon" }),
      ...line(this.sunLine(sun, -6, latStep).runs, { k: "civil" }),
      ...line(this.sunLine(sun, -12, latStep).runs, { k: "nautical" }),
      ...(astro ? line(this.sunLine(sun, -18, latStep).runs, { k: "astro" }) : []),
      ...horizon.ticks.flatMap((seg) => shifts.map((d) => ({ type: "Feature", properties: { k: "tick" },
        geometry: { type: "LineString", coordinates: seg.map(([x, y]) => [x + d, y]) } }))),
    ];
    const maskSrc = map.getSource("night-mask");
    if (maskSrc) maskSrc.setData({ type: "FeatureCollection", features: astro && this.dayMaskOn ? [-18, 0].flatMap((elev) =>
      shifts.map((d) => ({ type: "Feature", properties: { k: elev === 0 ? "day" : "twi" },
        geometry: { type: "Polygon", coordinates: [this.sunPolygon(sun, elev, 1).map(([x, y]) => [x + d, y])] } }))) : [] });
    const moon = this.moonAt(t), moonSrc = map.getSource("night-moon-lines"), moonPt = map.getSource("night-moon");
    if (moonSrc) {       // the Moon's rise and set line (geocentric 0.1 degrees is about the topocentric rim on the horizon), ticks on the side where it is down
      const ml = this.sunLine(moon, 0.1, Math.max(0.5, 22 / pxPerDeg), 7 / pxPerDeg);
      moonSrc.setData({ type: "FeatureCollection", features: astro ? [
        ...line(this.sunLine(moon, 0.1, latStep).runs, { k: "moon" }),
        ...ml.ticks.flatMap((seg) => shifts.map((d) => ({ type: "Feature", properties: { k: "mtick" },
          geometry: { type: "LineString", coordinates: seg.map(([x, y]) => [x + d, y]) } }))),
      ] : [] });
    }
    if (moonPt) moonPt.setData({ type: "FeatureCollection", features: astro ? shifts.map((d) => ({ type: "Feature",
      properties: { ph: Math.round(moon.elong / 360 * 16) % 16 }, geometry: { type: "Point", coordinates: [moon.lng + d, moon.dec * 180 / Math.PI] } })) : [] });
    src.setData({ type: "FeatureCollection", features });
    const sunPt = map.getSource("night-sun");
    if (sunPt) sunPt.setData({ type: "FeatureCollection", features: shifts.map((d) => ({ type: "Feature", properties: {},
      geometry: { type: "Point", coordinates: [sun.lng + d, sun.dec * 180 / Math.PI] } })) });
  }

  addNightLayers() {
    const map = this.map;
    const before = map.getLayer("coast-casing") ? "coast-casing" : undefined;
    const sunImg = () => {
      const S = 48, cv = document.createElement("canvas"); cv.width = cv.height = S;
      const c = cv.getContext("2d", { willReadFrequently: true }); c.translate(S / 2, S / 2);
      c.strokeStyle = "#ffd24a"; c.lineWidth = 3; c.lineCap = "round";
      for (let i = 0; i < 8; i++) { c.rotate(Math.PI / 4); c.beginPath(); c.moveTo(0, 11); c.lineTo(0, 18); c.stroke(); }
      c.beginPath(); c.arc(0, 0, 8, 0, Math.PI * 2); c.fillStyle = "#ffd24a"; c.fill();
      c.lineWidth = 2; c.strokeStyle = "rgba(60,40,0,0.8)"; c.stroke();
      return c.getImageData(0, 0, S, S);
    };
    map.addImage("sun", sunImg(), { pixelRatio: 2 });
    const empty = { type: "FeatureCollection", features: [] };
    map.addSource("night-lines", { type: "geojson", data: empty });
    map.addSource("night-sun", { type: "geojson", data: empty });
    const vis = { visibility: this.nightShown() ? "visible" : "none" };
    const on = (k) => ["==", ["get", "k"], k];
    this.moonImages().forEach((img, i) => map.addImage(`moon${i}`, img, { pixelRatio: 2 }));
    // Stargazing's daylight mask: twilight (sun above -18 degrees) a light white veil, daylight (above 0) on top of
    // it as bright white, so the dark map that is left is the sky you can actually use. Added first so the night
    // lines and the coast draw over it, above the weather and overlays.
    map.addSource("night-mask", { type: "geojson", data: empty });
    const maskVis = { visibility: this.astroActive() && this.dayMaskOn ? "visible" : "none" };
    map.addLayer({ id: "night-mask-twi", type: "fill", source: "night-mask", filter: ["==", ["get", "k"], "twi"], layout: maskVis,
      paint: { "fill-color": "#ffffff", "fill-opacity": 0.3, "fill-antialias": false } }, before);
    map.addLayer({ id: "night-mask-day", type: "fill", source: "night-mask", filter: ["==", ["get", "k"], "day"], layout: maskVis,
      paint: { "fill-color": "#ffffff", "fill-opacity": 0.72, "fill-antialias": false } }, before);
    map.addSource("night-moon-lines", { type: "geojson", data: empty });
    map.addSource("night-moon", { type: "geojson", data: empty });
    // Dark casing under the light lines so they read on pale and dark fields alike.
    map.addLayer({ id: "night-casing", type: "line", source: "night-lines", filter: ["any", on("horizon"), on("tick")],
      layout: { ...vis, "line-cap": "round" }, paint: { "line-color": "rgba(8,12,24,0.5)", "line-width": 3.4 } }, before);
    // The twilight lines get their own dark casing too: the white daylight mask would swallow a bare white line.
    map.addLayer({ id: "night-twilight-casing", type: "line", source: "night-lines", filter: ["any", on("civil"), on("nautical"), on("astro")],
      layout: vis, paint: { "line-color": "rgba(8,12,24,0.45)", "line-width": 2.6 } }, before);
    map.addLayer({ id: "night-twilight", type: "line", source: "night-lines", filter: ["any", on("civil"), on("nautical"), on("astro")],
      layout: vis, paint: { "line-color": ["case", on("astro"), "rgba(176,150,255,0.95)", "rgba(255,255,255,0.75)"],
        "line-width": ["case", on("astro"), 1.4, 1], "line-dasharray": [2, 3],
        "line-opacity": ["case", on("nautical"), 0.55, 1] } }, before);
    // The Moon's rise and set line: pale blue, ticks on the side where the Moon is down. Shown only in Stargazing.
    const mvis = { visibility: this.astroActive() ? "visible" : "none" };
    map.addLayer({ id: "night-moon-casing", type: "line", source: "night-moon-lines",
      layout: { ...mvis, "line-cap": "round" }, paint: { "line-color": "rgba(8,12,24,0.5)", "line-width": 3.4 } }, before);
    map.addLayer({ id: "night-moon-line", type: "line", source: "night-moon-lines",
      layout: { ...mvis, "line-cap": "round" }, paint: { "line-color": "rgba(150,205,255,0.95)", "line-width": 1.4 } }, before);
    map.addLayer({ id: "night-line", type: "line", source: "night-lines", filter: ["any", on("horizon"), on("tick")],
      layout: { ...vis, "line-cap": "round" }, paint: { "line-color": "rgba(255,255,255,0.95)", "line-width": 1.5 } }, before);
    map.addLayer({ id: "night-sun", type: "symbol", source: "night-sun",
      layout: { ...vis, "icon-image": "sun", "icon-size": 0.6, "icon-allow-overlap": true } });
    map.addLayer({ id: "night-moon", type: "symbol", source: "night-moon",
      layout: { ...mvis, "icon-image": ["concat", "moon", ["to-string", ["get", "ph"]]], "icon-size": 0.85, "icon-allow-overlap": true } });
    this.updateNight();
  }

  // ---- Stargazing overlays: aurora and light glow ---------------------------
  // Each is a small grid image published next to the forecast (aurora/, darksky/). The page decodes the
  // value from the red channel (like the forecast PNGs), colours it, projects it to Web Mercator on a
  // canvas and hands MapLibre the canvas, under the weather layer so that cloud veils it. Both are
  // optional: a file that is not published leaves its button hidden.
  async astroFetch(path) {
    const meta = await fetch(`${DATA}/${path}`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!meta || !meta.image) return null;
    const img = new Image();
    img.crossOrigin = "anonymous";            // required: the data is on another origin
    try {
      await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = `${DATA}/${meta.image}?v=${encodeURIComponent(meta.updated || meta.year || "")}`; });
    } catch (err) { console.warn("stargazing overlay image unavailable", path, err); return null; }
    const cv = document.createElement("canvas");
    cv.width = img.width; cv.height = img.height;
    const cx = cv.getContext("2d", { willReadFrequently: true });
    cx.drawImage(img, 0, 0);
    const px = cx.getImageData(0, 0, img.width, img.height).data;
    const v = new Uint8Array(img.width * img.height);
    for (let i = 0; i < v.length; i++) v[i] = px[i * 4];
    return { meta, w: img.width, h: img.height, v };
  }

  // A 256-entry colour table from [value, r, g, b, a] stops (value 0..vmax in table steps of vmax/255).
  astroLut(stops, vmax) {
    const lut = new Uint8ClampedArray(256 * 4);
    for (let i = 0; i < 256; i++) {
      const x = i / 255 * vmax;
      let a = stops[0], b = stops[stops.length - 1];
      for (let k = 0; k < stops.length - 1; k++) if (x >= stops[k][0] && x <= stops[k + 1][0]) { a = stops[k]; b = stops[k + 1]; break; }
      const f = x <= a[0] ? 0 : x >= b[0] ? 1 : (x - a[0]) / (b[0] - a[0]);
      for (let c = 0; c < 4; c++) lut[i * 4 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * f;
    }
    return lut;
  }

  // Colour a grid (equirectangular, north first, 180 W first) into a square Web Mercator canvas.
  // `cells` is true when a value stands for a cell (the 0.1 degree light image) and false when it stands
  // for a point (the 1 degree aurora grid, row 0 at exactly 90 N). Bilinear, wrapping in longitude.
  astroCanvas(g, name) {
    const S = name === "lights" ? 2048 : 1024, cells = name === "lights";
    let lut;
    if (name === "lights") {
      // The stored code is log radiance, so the table is built over codes: code -> radiance -> stops.
      const dn = g.meta.units === "dn", lo = g.meta.lo_nw, hi = g.meta.hi_nw, st = (dn ? ASTRO.lightsDN : ASTRO.lights).stops;
      lut = new Uint8ClampedArray(256 * 4);
      for (let i = 0; i < 256; i++) {
        const rad = dn ? i / 255 * g.meta.dn_max : i === 0 ? 0 : lo * Math.pow(hi / lo, i / 255);
        let a = st[0], b = st[st.length - 1];
        for (let k = 0; k < st.length - 1; k++) if (rad >= st[k][0] && rad <= st[k + 1][0]) { a = st[k]; b = st[k + 1]; break; }
        const f = rad <= a[0] ? 0 : rad >= b[0] ? 1 : dn ? (rad - a[0]) / (b[0] - a[0]) : Math.log(rad / a[0]) / Math.log(b[0] / a[0]);
        for (let c = 0; c < 4; c++) lut[i * 4 + c] = (rad <= st[0][0] ? st[0][c + 1] : a[c + 1] + (b[c + 1] - a[c + 1]) * f);
      }
    } else lut = this.astroLut(ASTRO.aurora.stops, 255);     // aurora values are 0..100; the table is over 0..255 so index = value
    const cv = document.createElement("canvas");
    cv.width = cv.height = S;
    const cx = cv.getContext("2d");
    const out = cx.createImageData(S, S), o = out.data;
    const fx = new Float32Array(S);
    for (let x = 0; x < S; x++) fx[x] = (x + 0.5) / S * g.w - (cells ? 0.5 : 0);     // point grids sit on whole degrees, cell grids half a cell in
    for (let y = 0; y < S; y++) {
      const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 0.5) / S))) * 180 / Math.PI;
      let fy = cells ? (90 - lat) / 180 * g.h - 0.5 : (90 - lat) / 180 * (g.h - 1);
      fy = Math.max(0, Math.min(g.h - 1, fy));
      const y0 = Math.floor(fy), y1 = Math.min(g.h - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < S; x++) {
        const px = fx[x], x0f = Math.floor(px), tx = px - x0f;
        const x0 = ((x0f % g.w) + g.w) % g.w, x1 = (x0 + 1) % g.w;
        const v = (g.v[y0 * g.w + x0] * (1 - tx) + g.v[y0 * g.w + x1] * tx) * (1 - ty)
                + (g.v[y1 * g.w + x0] * (1 - tx) + g.v[y1 * g.w + x1] * tx) * ty;
        const i4 = Math.max(0, Math.min(255, Math.round(v))) * 4, k = (y * S + x) * 4;
        o[k] = lut[i4]; o[k + 1] = lut[i4 + 1]; o[k + 2] = lut[i4 + 2]; o[k + 3] = lut[i4 + 3];
      }
    }
    cx.putImageData(out, 0, 0);
    return cv;
  }

  async astroLoad(name) {
    const g = await this.astroFetch(name === "lights" ? "darksky/darksky.json" : "aurora/aurora.json");
    const map = this.map;
    this.astro = this.astro || {};
    if (!g) { this.astro[name] = this.astro[name] || null; this.paintAstroButtons && this.paintAstroButtons(); return; }
    const old = this.astro[name];
    if (old && old.meta.updated === g.meta.updated && old.meta.year === g.meta.year) return;   // nothing new
    this.astro[name] = g;
    const id = `astro-${name}`;
    if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource(id)) map.removeSource(id);
    const top = 85.0511287798, cv = this.astroCanvas(g, name);
    // An image source from a PNG blob URL, not a canvas source (which lost the transparency). MapLibre
    // fetches it, so connect-src in _headers must allow blob:. The previous URL (an aurora refresh) is freed.
    const blob = await new Promise((ok) => cv.toBlob(ok, "image/png"));
    this.astroUrls = this.astroUrls || {};
    if (this.astroUrls[name]) URL.revokeObjectURL(this.astroUrls[name]);
    this.astroUrls[name] = URL.createObjectURL(blob);
    map.addSource(id, { type: "image", url: this.astroUrls[name], coordinates: [[-180, top], [180, top], [180, -top], [-180, -top]] });
    // Light glow under the aurora, both under the weather layer.
    const before = name === "lights" && map.getLayer("astro-aurora") ? "astro-aurora" : "weather";
    map.addLayer({ id, type: "raster", source: id, layout: { visibility: "none" },
      paint: { "raster-opacity": 1, "raster-fade-duration": 0, "raster-resampling": "linear" } }, before);
    this.paintAstroButtons && this.paintAstroButtons();
    this.updateAstro();
    this.paintLegend(); this.paintCredit();
    map.triggerRepaint();
  }

  // The OVATION nowcast says nothing about the hours the slider can reach beyond its time.
  auroraValid() {
    const a = this.astro && this.astro.aurora;
    if (!a || !this.axis) return false;
    const t = this.axis[Math.round(this.pos)].t.getTime(), ref = Date.parse(a.meta.forecast_time);
    return Math.abs(t - ref) <= ASTRO.auroraWindowH * 3600e3;
  }

  updateAstro() {
    const map = this.map;
    if (!map || !map.getLayer("weather")) return;
    const on = this.astroActive();
    if (on && !this.astro) {
      this.astro = {};
      this.astroLoad("lights"); this.astroLoad("aurora");
      this.astroTimer = setInterval(() => this.astroActive() && this.astroLoad("aurora"), 10 * 60e3);
    }
    if (!this.astro) return;
    const show = (name, want) => { const id = `astro-${name}`; if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", want ? "visible" : "none"); };
    show("lights", on && this.lightsOn);
    show("aurora", on && this.auroraOn && this.auroraValid());
    this.paintAstroButtons && this.paintAstroButtons();
  }

  astroSample(g, lat, lng, cells) {
    const x = cells ? Math.floor((lng + 180) / 360 * g.w) : Math.round((lng + 180) / 360 * g.w);
    const y = cells ? Math.min(g.h - 1, Math.floor((90 - lat) / 180 * g.h)) : Math.round((90 - lat) / 180 * (g.h - 1));
    return g.v[Math.max(0, Math.min(g.h - 1, y)) * g.w + (((x % g.w) + g.w) % g.w)];
  }

  // What the two overlays say at a point, for the hover box (leading " · " included, or "").
  astroValuesText(lat, lng) {
    const bits = [];
    const A = this.astro;
    if (A && A.aurora && this.auroraOn && this.auroraValid()) {
      const p = this.astroSample(A.aurora, lat, lng, false);
      if (p >= 2) bits.push(`aurora ${p} %`);
    }
    if (A && A.lights && this.lightsOn) {
      const m = A.lights.meta, code = this.astroSample(A.lights, lat, lng, true);
      const dn = m.units === "dn";
      const rad = dn ? code / 255 * m.dn_max : code === 0 ? 0 : m.lo_nw * Math.pow(m.hi_nw / m.lo_nw, code / 255);
      const src = dn ? ASTRO.lightsDN : ASTRO.lights;
      const cls = this.tr([...src.classes].reverse().find(([th]) => rad >= th)[1], src.classesID && [...src.classesID].reverse().find(([th]) => rad >= th)[1]);
      // The index has no physical unit, so only the radiance version quotes a number.
      bits.push(`${this.tr("light glow", "cahaya pendar")}: ${cls.toLowerCase()}${!dn && code ? ` (${rad < 10 ? rad.toFixed(1) : Math.round(rad)} nW)` : ""}`);
    }
    return bits.length ? " · " + bits.join(" · ") : "";
  }

  // A pop-up beside the cursor while it is over visible aurora: the chance, what it means, Kp, where to look.
  auroraPop(e) {
    let el = document.getElementById("aurora-pop");
    const A = this.astro && this.astro.aurora;
    const p = e && A && this.astroActive() && this.auroraOn && this.auroraValid() ? this.astroSample(A, e.lngLat.lat, e.lngLat.lng, false) : 0;
    if (p < ASTRO.aurora.classes[ASTRO.aurora.classes.length - 1][0]) { if (el) el.hidden = true; return; }
    if (!el) { el = document.createElement("div"); el.id = "aurora-pop"; document.body.appendChild(el); }
    const cls = this.tr(ASTRO.aurora.classes.find(([th]) => p >= th)[1], ASTRO.aurora.classesID.find(([th]) => p >= th)[1]);
    const m = A.meta, lat = e.lngLat.lat;
    const when = tzParts(new Date(m.forecast_time), this.useUTC, this.hikeLang);
    const kp = this.kpText();
    el.innerHTML = `<b>Aurora · ${p} %</b>${this.tr(`${cls} chance of visible aurora here`, `Peluang aurora terlihat di sini: ${cls}`)}` +
      `<small>${this.tr(`Look toward the ${lat >= 0 ? "north" : "south"} horizon, from a dark place under clear sky.`, `Lihat ke arah cakrawala ${lat >= 0 ? "utara" : "selatan"}, dari tempat gelap dengan langit cerah.`)}</small>` +
      `<small>${this.tr(`NOAA OVATION nowcast for ${when.hm} ${when.label}`, `Prakiraan singkat OVATION NOAA untuk ${when.hm} ${when.label}`)}${kp ? " · " + escapeHTML(kp) : ""}</small>`;
    el.hidden = false;
    const oe = e.originalEvent, w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, oe.clientX + 16))}px`;
    el.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, oe.clientY + 16))}px`;
  }

  // A short explanation while the cursor is on a day/night, twilight or Moon line. Returns true when it shows one.
  linePop(e) {
    let el = document.getElementById("line-pop");
    const hide = () => { if (el) el.hidden = true; return false; };
    if (!e || !this.nightShown()) return hide();
    const layers = ["night-line", "night-twilight", "night-moon-line"].filter((id) => this.map.getLayer(id));
    const r = 5, { x, y } = e.point;
    const f = this.map.queryRenderedFeatures([[x - r, y - r], [x + r, y + r]], { layers })[0];
    const k = f && f.properties.k;
    const T = this.hikeLang === "id" ? {
      horizon: ["Garis matahari terbit dan terbenam", "Matahari berada di cakrawala. Siang ada di satu sisi; tanda mengarah ke sisi gelap."],
      tick: ["Garis matahari terbit dan terbenam", "Matahari berada di cakrawala. Siang ada di satu sisi; tanda mengarah ke sisi gelap."],
      civil: ["Senja sipil · Matahari 6° di bawah", "Langit masih terang; hanya planet dan bintang paling terang yang tampak."],
      nautical: ["Senja nautika · Matahari 12° di bawah", "Cakrawala mulai memudar; sebagian besar bintang sudah tampak."],
      astro: ["Malam astronomis dimulai · Matahari 18° di bawah", "Langit sudah gelap sepenuhnya. Melewati garis ini adalah waktu terbaik untuk mengamati."],
      moon: ["Garis Bulan terbit dan terbenam", "Bulan berada di cakrawala. Tanda berada di sisi tempat Bulan di bawah cakrawala."],
    }[k] : {
      horizon: ["Sunrise and sunset line", "The Sun is on the horizon. Day is on one side; the ticks point into the dark."],
      tick: ["Sunrise and sunset line", "The Sun is on the horizon. Day is on one side; the ticks point into the dark."],
      civil: ["Civil twilight · Sun 6° below", "The sky is still bright; only the brightest planets and stars show."],
      nautical: ["Nautical twilight · Sun 12° below", "The horizon is fading; most stars are out."],
      astro: ["Astronomical night starts · Sun 18° below", "The sky is fully dark. Beyond this line is the best time to observe."],
      moon: ["Moonrise and moonset line", "The Moon is on the horizon. The ticks are on the side where it is down."],
    }[k];
    if (!T) return hide();
    if (!el) { el = document.createElement("div"); el.id = "line-pop"; document.body.appendChild(el); }
    el.innerHTML = `<b>${T[0]}</b>${T[1]}`;
    el.hidden = false;
    const oe = e.originalEvent, w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, oe.clientX + 16))}px`;
    el.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, oe.clientY + 16))}px`;
    return true;
  }

  kpText() {
    const m = this.astro && this.astro.aurora && this.astro.aurora.meta;
    if (!m || m.kp_now == null) return "";
    return this.tr(`Kp now ${m.kp_now.toFixed(1)}` + (m.kp_max_24h != null ? `, up to ${m.kp_max_24h.toFixed(1)} in the next 24 hours.` : "."),
      `Kp saat ini ${m.kp_now.toFixed(1)}` + (m.kp_max_24h != null ? `, hingga ${m.kp_max_24h.toFixed(1)} dalam 24 jam ke depan.` : "."));
  }

  // Where the type comes from: "model" (the run's own ptype codes, every category as ECMWF gives it), "sf" (a ptype
  // layer made from the model's snowfall, so only the snow share), or "temp" (no layer: estimated from 2 m temperature).
  ptypeSourceKind() {
    const l = this.manifest && this.manifest.layers.ptype;
    return !l ? "temp" : l.encoding === "scalar8" ? "model" : "sf";
  }
  ptypeNote() {
    const k = this.ptypeSourceKind();
    return k === "model" ? ""
      : k === "sf" ? this.tr(" This model does not give the type, so the share of snow comes from its snowfall forecast; sleet and freezing rain are not told apart.",
          " Model ini tidak memberikan jenisnya, sehingga porsi salju diambil dari prakiraan curah saljunya; hujan es dan hujan beku tidak dibedakan.")
      : this.tr(" This model does not give the type, so it is estimated from the 2 m temperature (snow below about 0 °C, rain above about 3 °C); freezing rain is not shown.",
          " Model ini tidak memberikan jenisnya, sehingga diperkirakan dari suhu 2 m (salju di bawah sekitar 0 °C, hujan di atas sekitar 3 °C); hujan beku tidak ditampilkan.");
  }

  // Key of precipitation types, beside the rate bar: every category the model gives, or the three estimated ones.
  ptypeLegendHTML() {
    const preset = this.preset && PRESETS[this.preset];
    if (!preset || !preset.ptypeKey) return "";
    const k = this.ptypeSourceKind();
    const keys = k === "model" ? PTYPE_CLASSES.map((c) => c.key) : ["rain", "mix", "snow"];
    const rows = keys.map((key) => ({ name: key === "mix" && k !== "model" ? this.tr("Sleet or mix", "Hujan es atau campuran") : this.tr(PTYPE_CLASSES[PTYPE_ROW[key]].name, PTYPE_CLASSES[PTYPE_ROW[key]].nameID),
      colour: `rgb(${ptypeSwatch(key).join(",")})` })).reverse();
    return this.legendBands(this.tr("Type", "Jenis"), "", rows,
      k === "model" ? "" : k === "sf" ? this.tr("From forecast snowfall", "Dari prakiraan curah salju") : this.tr("Estimated from temperature", "Diperkirakan dari suhu"), rows.length > 4);
  }

  contourIntervalText() {
    const c = this.renderStack().find((i) => i.kind === "contour");
    return c ? String(this.contourInterval(c)) : "";
  }

  // A preset is offered only when the run has every layer it needs, and
  // isobars only from a 16-bit field (older runs have 8-bit pressure, which
  // draws as thick wandering bands).
  presetAvailable(id) {
    if (PRESETS[id].observed === "mjo" && !this.mjoManifest) return false;   // needs the published OLR data
    if (PRESETS[id].needsPoints && !this.manifest.points) return false;       // needs the point tiles the meteogram reads
    return PRESETS[id].stack.every((i) => {
      if (i.toggle) return true;   // optional: off by default, its own button checks the manifest itself (see paintCapeButton)
      const spec = this.manifest.layers[i.kind === "particles" ? i.layer : dataOf(i)];
      return spec && (i.kind !== "contour" || i.allow8bit || spec.encoding === "scalar16");
    });
  }

  setPreset(id) {
    const prev = this.preset ? PRESETS[this.preset] : null;
    this.preset = id;
    if (id) this.layer = PRESETS[id].main;
    this.ensureTerrain();
    // An observed preset brings its data with it, and takes it away again when it is left.
    if (id && PRESETS[id].observed === "mjo" && this.mjoManifest && !this.mjoOn) this.setMjo(true);
    else if (!(id && PRESETS[id].observed) && prev && prev.observed === "mjo" && this.mjoOn) this.setMjo(false);
    this.paintLayerButtons();
    this.paintShadeButton && this.paintShadeButton();
    this.paintUvButton && this.paintUvButton();
    this.paintCapeButton && this.paintCapeButton();
    this.paintRainButton && this.paintRainButton();
    this.paintHeatGroup && this.paintHeatGroup();
    this.meteoData && this.drawMeteo();                 // the meteogram follows the preset (Heat stress plots UTCI and UV)
    this.nightKey = null; this.updateNight();           // the Stargazing preset brings its own night lines and overlays
    this.hikeSync();                                    // Mountain hiking: markers and panel only while it is the preset
    this.writeURL(); this.paintReadoutLabel(); this.paintLegend(); this.paintBoundaryStyle();
    this.scheduleContourLabels();
    this.refreshAxis();
    this.map && this.map.triggerRepaint();
  }

  paintLayerButtons() {
    document.querySelectorAll("#layers button[data-layer], #presets button[data-layer]").forEach((c) =>
      c.setAttribute("aria-pressed", String(!this.preset && c.dataset.layer === this.layer)));
    document.querySelectorAll("#presets button[data-basic]").forEach((c) =>
      c.setAttribute("aria-pressed", String(!this.preset)));
    const bg = this.presetGroups && this.presetGroups.basic;
    if (bg) bg.classList.toggle("open", !this.preset);
    document.querySelectorAll("#presets button[data-preset]").forEach((c) =>
      c.setAttribute("aria-pressed", String(c.dataset.preset === this.preset)));
    if (this.tour) this.tour.preset();
  }

  // Address of one field picture. Runs from pipeline revision 19 are lossless WebP ("format": "webp" in the
  // manifest), older ones PNG; the bytes the page decodes are the same either way.
  // ?v=: the files are cached for a year under a name that survives a forced rebuild of the same run, so the
  // pipeline revision is part of the address (the origin ignores it). Without it a stale copy pairs with a newer manifest.
  fieldUrl(layer, step) {
    const ext = this.manifest.format === "webp" ? "webp" : "png";
    return `${this.runPrefix}/${layer}/f${String(step).padStart(3, "0")}.${ext}?v=${this.manifest.revision ?? 0}`;
  }

  // The layer whose PNG colours the map and feeds the hover value. Wind is
  // drawn from the 16-bit speed layer when the run has one (the u/v pair is
  // only 8-bit and bands in light wind); the particles still use u/v. Runs
  // published before that layer existed fall back to u/v.
  fieldSource(name) {
    if (name === "utci_sun") return this.shadeOn && this.manifest.layers.utci_shade ? "utci_shade" : "utci_sun";
    const src = FIELD_SOURCE[name];
    return src && this.manifest.layers[src] ? src : name;
  }

  // The frame to draw: two steps and how far between them we are.
  // The day of the OLR monitor on screen, when it has a divergent-wind picture.
  chiDay() {
    const m = this.mjoManifest;
    if (!this.mjoTime() || !m || !m.chi) return null;
    const day = m.days[this.mjoDay];
    return day && day.chi ? day : null;
  }

  // The divergent-wind frame for the day on screen: one picture a day, no blending between days.
  chiFrame() {
    const day = this.chiDay();
    if (!day || !this.gl) return null;
    const key = day.chi, r = this.mjoManifest.chi.range ? this.mjoManifest.chi.range[1] : 4;
    if (this.chiTex.has(key)) {
      const t = this.chiTex.get(key);
      this.chiTex.delete(key); this.chiTex.set(key, t);             // keep in order of last use
      return { name: "chiwind", spec: { encoding: "vector8", min: -r, max: r }, now: t, next: t, blend: 0 };
    }
    if (!this.chiPending.has(key)) {
      this.chiPending.add(key);
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        if (this.gl) {
          this.chiTex.set(key, texture(this.gl, img, this.gl.REPEAT, 2));
          while (this.chiTex.size > 8) { const old = this.chiTex.keys().next().value; this.gl.deleteTexture(this.chiTex.get(old)); this.chiTex.delete(old); }
          this.map && this.map.triggerRepaint();
        }
        this.chiPending.delete(key);
      };
      img.onerror = () => { console.warn("divergent wind picture failed to load", key); this.chiPending.delete(key); };
      img.src = `${DATA}/olr/${key}`;
    }
    return null;
  }

  currentFrame(layerName, quiet = false) {
    if (layerName === "chiwind") return this.chiFrame();
    const name = layerName || this.layer;
    const spec = this.manifest.layers[name];
    if (!spec) return null;
    const i = Math.floor(this.stepIndex);
    const now = this.textureFor(name, i, quiet);
    if (!now) return null;
    const blend = this.stepIndex - i;
    // Standing on a forecast step, the next one is only wanted ahead of time: let whatever is still on its way
    // for the picture on screen finish first.
    const next = blend === 0 && !this.playing && this.pending.size ? now : this.textureFor(name, i + 1, quiet) || now;
    return { name, spec, now, next, blend };
  }

  // The frame that colours a layer right now, and which PNG it came from. For wind the 16-bit speed
  // picture (FIELD_SOURCE) is 2.3 times the bytes of the u/v pair the particles need anyway: on a slow
  // phone connection the first view waited about 23 s for both. So the u/v frame is drawn first (the
  // shader takes the speed from it), the 16-bit picture is fetched only once u/v is on screen, quietly,
  // and takes over when it arrives (no light-wind banding). The hover value and place values read the
  // 16-bit picture on their own (probeSurface), so for those first seconds the colour and the number
  // can differ by up to about 0.3 m/s.
  shadeFrame(name) {
    const src = this.fieldSource(name);
    if (src === name || FIELD_SOURCE[name] !== src) {
      const fr = this.currentFrame(src);
      return fr && { src, fr };
    }
    const coarse = this.currentFrame(name);
    if (!coarse) return null;
    if (!this.quality.spec.fine) return { src: name, fr: coarse };      // a slow device keeps the 8-bit colours
    const fine = this.currentFrame(src, true);
    return fine ? { src, fr: fine } : { src: name, fr: coarse };
  }

  buildChrome() {
    const box = document.getElementById("layers");
    const presetBox = document.getElementById("presets");
    const available = Object.keys(PRESETS).filter((id) => this.presetAvailable(id) && !(PRESETS[id].legacy && this.presetAvailable("heat"))).sort((a, b) => PRESETS[a].order - PRESETS[b].order);
    for (const id of available) {
      const b = document.createElement("button");
      b.className = "preset";
      const thumb = document.createElement("img");
      thumb.className = "pthumb"; thumb.alt = "";
      thumb.src = `brand/preset-${id === "heatlegacy" ? "heat" : id}.jpg`;
      thumb.addEventListener("error", () => thumb.remove());      // no inline onerror: the CSP forbids it
      b.append(thumb, document.createElement("span"));
      this.label(b.lastChild, "text", PRESETS[id].label, PRESETS[id].labelID);
      this.label(b, "data-tip", PRESET_BRIEF[id] || PRESETS[id].goal, (PRESET_BRIEF_ID[id] || PRESETS[id].goalID));
      b.dataset.preset = id;
      b.onclick = () => this.setPreset(this.preset === id ? null : id);
      if (id === "heat" || id === "synoptic" || id === "astro" || id === "convection" || id === "hike") {
        // A preset button and its own switches form one group: Heat stress with Sun / Shade and UV,
        // Synoptic overview with Fronts, Mountain hiking with Volcanic SO2. The group is outlined while that preset is selected.
        const grp = document.createElement("span");
        grp.className = "grp";
        grp.dataset.preset = id;
        grp.appendChild(b);
        presetBox.appendChild(grp);
        (this.presetGroups = this.presetGroups || {})[id] = grp;
      } else presetBox.appendChild(b);
    }
    // "Basic weather": a preset-like group that holds the five original layers (10 m wind, 2 m temperature,
    // precipitation, total cloud cover, mean sea level pressure). It is not an entry of PRESETS: choosing it
    // (or any of its layers) means no preset, the plain layer view, so links and the layer= address work as before.
    const BASIC_LAYERS = ["wind", "temp", "precip", "cloud", "msl"];
    let basicGrp = null;
    if (BASIC_LAYERS.some((n) => this.manifest.layers[n] && !this.manifest.layers[n].hidden)) {
      basicGrp = document.createElement("span");
      basicGrp.className = "grp basic";
      const hb = document.createElement("button");
      hb.className = "preset";
      hb.dataset.basic = "1";
      const ico = document.createElement("span");
      ico.className = "pthumb pico";
      ico.innerHTML = LAYER_ICON.cloud;
      const nm = document.createElement("span");
      this.label(nm, "text", "Basic weather", "Cuaca dasar");
      hb.append(ico, nm);
      this.label(hb, "data-tip", PRESET_BRIEF.basic, PRESET_BRIEF_ID.basic);
      hb.onclick = () => {
        // Leaving a preset keeps its main layer (UTCI, OLR...): go back to the last basic layer instead.
        if (!BASIC_LAYERS.includes(this.layer)) {
          const back = [this.lastBasic, ...BASIC_LAYERS].find((n) => n && this.manifest.layers[n] && !this.manifest.layers[n].hidden);
          if (back) this.layer = back;
        }
        this.setPreset(null);
      };
      basicGrp.appendChild(hb);
      presetBox.prepend(basicGrp);
      (this.presetGroups = this.presetGroups || {}).basic = basicGrp;
    }
    presetBox.hidden = !available.length && !basicGrp;
    for (const name of Object.keys(this.manifest.layers)) {
      if (this.manifest.layers[name].hidden) continue;   // data-only layers, e.g. windspeed
      const b = document.createElement("button");
      const full = this.manifest.layers[name].label || name;
      const label = full.charAt(0).toUpperCase() + full.slice(1);
      const labelID = LAYER_NAME_ID[name];
      if (LAYER_ICON[name]) { b.innerHTML = LAYER_ICON[name]; b.classList.add("ico"); }
      else this.label(b, "text", label, labelID);
      this.label(b, "aria-label", label, labelID);
      this.label(b, "data-tip", label, labelID);
      b.dataset.layer = name;
      b.onclick = () => {
        this.layer = name;
        if (BASIC_LAYERS.includes(name)) this.lastBasic = name;
        this.preset = null;
        this.paintLayerButtons();
        this.paintAstroButtons && this.paintAstroButtons();
        this.nightKey = null; this.updateNight();      // leaving Stargazing takes its lines and overlays with it
        this.writeURL();
        this.scheduleContourLabels(); this.paintReadoutLabel(); this.paintLegend(); this.paintBoundaryStyle();
        this.map && this.map.triggerRepaint();
      };
      (basicGrp && BASIC_LAYERS.includes(name) ? basicGrp : box).appendChild(b);
    }

    // Model switch: IFS (ECMWF's physics model) or AIFS (its machine-learning model), in its own
    // box beside the time bar. The two runs have different steps, so the choice reloads the page and
    // drops the step from the link; everything else in the link (layer, view, overlays) is kept.
    const modelBox = document.getElementById("modelbox");
    const MODEL_TIP = {
      ifs: "IFS: ECMWF's physics-based forecast model, run on a 0.25° grid (about 28 km). Steps every 3 hours, every layer and preset. Shows one run, not an ensemble.",
      aifs: "AIFS: ECMWF's machine-learning forecast model, trained on past weather, also on a 0.25° grid (about 28 km). Steps every 6 hours, fewer layers (no UTCI, UV or fronts). It can differ from IFS, most often in rain and in extremes.",
    };
    const MODEL_TIP_ID = {
      ifs: "IFS: model prakiraan berbasis fisika dari ECMWF, dijalankan pada grid 0,25° (sekitar 28 km). Melangkah setiap 3 jam, untuk setiap lapisan dan preset. Menampilkan satu run, bukan ansambel.",
      aifs: "AIFS: model prakiraan machine learning dari ECMWF, dilatih dari cuaca masa lalu, juga pada grid 0,25° (sekitar 28 km). Melangkah setiap 6 jam, lebih sedikit lapisan (tanpa UTCI, UV atau front). Bisa berbeda dari IFS, paling sering pada hujan dan nilai ekstrem.",
    };
    const modelTip = document.getElementById("ttip");
    const showModelTip = (b) => {
      const text = b.getAttribute("aria-label");
      const r = b.getBoundingClientRect();
      modelTip.textContent = text; modelTip.classList.add("wrap"); modelTip.hidden = false;
      const half = modelTip.offsetWidth / 2 + 6;
      modelTip.style.left = `${Math.max(half, Math.min(innerWidth - half, r.left + r.width / 2))}px`;
      modelTip.style.top = `${r.top - 8}px`; modelTip.style.transform = "";
    };
    const hideModelTip = () => { modelTip.hidden = true; modelTip.classList.remove("wrap"); };
    // One button that shows the model on screen and switches to the other on click. The mark is a
    // small model-grid-and-cloud, so the box reads as "forecast model" before it is read.
    const other = MODEL === "aifs" ? "ifs" : "aifs";
    const NAME = { ifs: "IFS", aifs: "AIFS" };
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.model = MODEL;
    b.innerHTML = '<svg class="mark" width="17" height="17" viewBox="0 0 17 17" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="1.5" y="1.5" width="14" height="14" rx="2.5"/><path d="M1.5 6.2h14M1.5 10.8h14M6.2 1.5v14M10.8 1.5v14" opacity=".45"/>' +
      '<path d="M5.4 12.2a2 2 0 0 1 .3-3.97 2.9 2.9 0 0 1 5.5.6 1.7 1.7 0 0 1 .1 3.37z" fill="#0f1730" stroke-width="1.15"/></svg>' +
      `<span>${NAME[MODEL]}</span>` +
      '<svg class="swap" width="11" height="11" viewBox="0 0 11 11" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 3.5h7.5M7 1.5l2 2-2 2M9.5 7.5H2M4 5.5l-2 2 2 2"/></svg>';
    const tipText = `${MODEL_TIP[MODEL]} Click to switch to ${NAME[other]}.`;
    const tipTextID = `${MODEL_TIP_ID[MODEL]} Klik untuk beralih ke ${NAME[other]}.`;
    this.label(b, "aria-label", tipText, tipTextID);
    b.onclick = () => {
      hideModelTip();
      this.flushURL();                    // the view of the last 400 ms may not be in the address yet
      const h = new URLSearchParams(location.hash.slice(1));
      h.delete("step");
      if (other === "aifs") h.set("model", "aifs"); else h.delete("model");
      location.hash = h.toString();
      location.reload();
    };
    b.addEventListener("mouseenter", () => showModelTip(b));
    b.addEventListener("focus", () => showModelTip(b));
    for (const ev of ["mouseleave", "blur"]) b.addEventListener(ev, hideModelTip);
    modelBox.appendChild(b);

    this.paintLayerButtons();
    // The reading of the map: a pop-up while the pointer is over the (i) (or it has focus);
    // a click pins it open, which is how a touch screen gets it.
    const legendEl = document.getElementById("legend");
    legendEl.addEventListener("mouseover", (e) => { if (e.target.closest(".info")) this.showExplain(); });
    legendEl.addEventListener("mouseout", (e) => { if (e.target.closest(".info") && !this.legendInfo) this.hideExplain(); });
    legendEl.addEventListener("focusin", (e) => { if (e.target.closest(".info")) this.showExplain(); });
    legendEl.addEventListener("focusout", (e) => { if (e.target.closest(".info") && !this.legendInfo) this.hideExplain(); });
    legendEl.addEventListener("click", (e) => {
      if (!e.target.closest(".info")) return;
      this.legendInfo = !this.legendInfo;
      this.paintLegend();
      if (this.legendInfo) this.showExplain(); else this.hideExplain();
    });
    // A tap or click elsewhere, or Esc, closes it. Esc stops here, so a panel underneath stays open.
    const closeExplain = () => {
      const pinned = this.legendInfo;
      this.legendInfo = false;
      this.hideExplain();
      if (pinned) this.paintLegend();
    };
    document.addEventListener("pointerdown", (e) => {
      if (this.explainShown && !e.target.closest("#explain-pop, #legend .info")) closeExplain();
    }, true);
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && this.explainShown) { e.stopPropagation(); closeExplain(); }
    }, true);

    // Hide / show the variable bar; remembers the last choice. With no saved choice it starts expanded,
    // except on a phone, where the open list covered the lower half of the map (Java, on the default view).
    const vars = document.getElementById("vars");
    const varsBtn = document.getElementById("vars-toggle");
    this.label(varsBtn.querySelector("span"), "text", "Layers", "Lapisan");
    this.label(presetBox, "aria-label", "Presets", "Preset");
    this.label(box, "aria-label", "Weather layer", "Lapisan cuaca");
    const setVars = (open, save) => {
      vars.dataset.collapsed = String(!open);
      varsBtn.setAttribute("aria-expanded", String(open));
      varsBtn.title = this.tr(open ? "Hide the presets and layers" : "Show the presets and layers", open ? "Sembunyikan preset dan lapisan" : "Tampilkan preset dan lapisan");
      if (save) { try { localStorage.setItem("klimatikal.vars", open ? "1" : "0"); } catch { /* ignore */ } }
    };
    let savedOpen = !matchMedia("(max-width: 720px)").matches;
    try { const v = localStorage.getItem("klimatikal.vars"); if (v !== null) savedOpen = v !== "0"; } catch { /* ignore */ }
    setVars(savedOpen, false);
    varsBtn.onclick = () => setVars(vars.dataset.collapsed === "true", true);
    this.setVarsOpen = (open) => setVars(open, false);   // the guide opens the list without changing the saved choice
    this.paintVarsTitle = () => setVars(vars.dataset.collapsed !== "true", false);
    new ResizeObserver(() =>
      document.documentElement.style.setProperty("--vars-h", `${vars.offsetHeight + 12}px`)).observe(vars);

    // The grid and label toggles: icon buttons, moved into the Weather layer box (with Terrain, Wind streaks, Tropical systems).
    const tools = document.getElementById("maptools");
    const grid = document.createElement("button");
    grid.className = "toggle";
    this.label(grid, "title", "Coordinate grid", "Garis koordinat");
    this.label(grid, "aria-label", "Coordinate grid", "Garis koordinat");
    grid.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M5.5 1.5v13M10.5 1.5v13M1.5 5.5h13M1.5 10.5h13"/></svg>';
    grid.setAttribute("aria-pressed", String(this.gridOn));
    grid.onclick = () => {
      this.gridOn = !this.gridOn;
      grid.setAttribute("aria-pressed", String(this.gridOn));
      this.drawGrid(); this.writeURL();
    };
    this.gridBtn = grid;   // placed after the Tropical systems button, in the Weather layer box (below)

    const labels = document.createElement("button");
    labels.className = "toggle";
    labels.innerHTML = '<span class="aa" aria-hidden="true">Aa</span>';
    this.label(labels, "aria-label", "Place labels", "Nama tempat");
    this.label(labels, "title", "City, country, sea and lake names", "Nama kota, negara, laut dan danau");
    labels.setAttribute("aria-pressed", String(this.labelsOn));
    labels.onclick = () => {
      this.labelsOn = !this.labelsOn;
      labels.setAttribute("aria-pressed", String(this.labelsOn));
      this.showLabels(this.labelsOn); this.writeURL();
    };
    this.labelsBtn = labels;

    // Meteogram: while on, a click on the map picks a point and opens its forecast chart.
    // Offered only when the run holds the per-point tiles (older runs do not).
    const meteo = document.createElement("button");
    meteo.className = "toggle";
    this.label(meteo, "title", "Meteogram: click the map to see the forecast for a point", "Meteogram: klik peta untuk melihat prakiraan di satu titik");
    meteo.setAttribute("aria-label", "Meteogram");
    meteo.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 1.5v13h13"/><path d="M4 10.5l2.8-3.6 2.4 2.1 3.8-5"/></svg>';
    meteo.hidden = !this.manifest.points;
    meteo.setAttribute("aria-pressed", String(!!this.meteoOn));
    meteo.onclick = () => this.setMeteo(!this.meteoOn);
    tools.appendChild(meteo);
    meteo.dataset.tour = "meteo";
    this.meteoBtn = meteo;
    document.getElementById("meteo-close").onclick = () => this.closeMeteoPanel();
    // The ensemble rain-chance strip under the chart is off until asked for.
    document.getElementById("mg-ens").onclick = () => { this.ensOn = !this.ensOn; this.meteoData && this.drawMeteo(); this.paintCredit(); this.writeURL(); };
    // The docked panel pushes the bottom boxes up by its height, and is redrawn to its width.
    const mgEl = document.getElementById("meteo");
    let mgW = 0;
    new ResizeObserver(() => {
      document.documentElement.style.setProperty("--mg", mgEl.hidden ? "0px" : `${mgEl.offsetHeight}px`);
      const w = document.getElementById("meteo-body").clientWidth;
      if (w && Math.abs(w - mgW) > 2 && this.meteoData) { mgW = w; this.drawMeteo(); }
    }).observe(mgEl);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && (this.meteoOn || this.meteoPt)) { if (this.meteoPt) this.closeMeteoPanel(); else this.setMeteo(false); } });

    // Locate me: asks the browser for the exact position only when clicked, so
    // nobody gets a permission prompt just for opening the page.
    const locate = document.createElement("button");
    this.label(locate, "title", "Zoom to my location", "Perbesar ke lokasi saya");
    this.label(locate, "aria-label", "Zoom to my location", "Perbesar ke lokasi saya");
    locate.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><circle cx="8" cy="8" r="3.2"/><path d="M8 1v2.6M8 12.4V15M1 8h2.6M12.4 8H15"/></svg>';
    locate.onclick = () => this.locateMe(locate);
    tools.appendChild(locate);
    this.initSearch();

    // Day and night (lines only, so no weather colour is tinted): a button in
    // the time bar, next to Local / UTC, since it follows the shown time.
    const night = document.getElementById("night");
    this.label(night, "aria-label", "Day and night", "Siang dan malam");
    this.label(night, "title", "Day and night: terminator, twilight and the sun", "Siang dan malam: garis batas, senja dan posisi matahari");
    night.setAttribute("aria-pressed", String(this.nightOn));
    night.onclick = () => {
      this.nightOn = !this.nightOn;
      night.setAttribute("aria-pressed", String(this.nightOn));
      this.nightKey = null; this.updateNight(); this.writeURL();
    };

    // 3D globe: MapLibre's own globe projection. The weather layer's shaders
    // are flat-map only, so it is skipped while the globe is on (see render()).
    const globe = document.getElementById("globe");
    this.label(globe, "aria-label", "3D globe", "Globe 3D");
    this.label(globe, "title", "3D globe: switch between the globe and the flat map", "Globe 3D: beralih antara globe dan peta datar");
    globe.setAttribute("aria-pressed", String(this.globeOn));
    globe.onclick = () => this.setGlobe(!this.globeOn);
    this.label(document.getElementById("globebox"), "aria-label", "Map view", "Tampilan peta");
    this.label(document.getElementById("maptools"), "aria-label", "Map overlays", "Overlay peta");

    // English / Bahasa Indonesia for the whole page, right above the globe button. The same flag already
    // drives the Mountain hiking and Heat stress panels (hikeSetLang); clicking here just flips it for everyone.
    const langBtn = document.getElementById("lang-toggle");
    if (langBtn) langBtn.onclick = () => this.hikeSetLang(this.hikeLang === "id" ? "en" : "id");

    // Radar and Satellite IR (with the satellite opacity slider) share one group in the presets list. The heading
    // is a button that switches both on, or both off when either is on; each overlay keeps its own button.
    const obsGrp = document.createElement("span");
    obsGrp.className = "grp obs";
    const obsHead = document.createElement("button");
    obsHead.type = "button";
    obsHead.className = "grphead";
    this.label(obsHead, "aria-label", "Radar and satellite", "Radar dan satelit");
    this.label(obsHead, "data-tip", "Switch radar and satellite IR on together, or both off", "Nyalakan radar dan satelit IR bersamaan, atau matikan keduanya");
    const obsIco = document.createElement("span");
    obsIco.className = "pthumb pico";
    obsIco.innerHTML = ICON_SAT;
    const obsName = document.createElement("span");
    this.label(obsName, "text", "Radar and satellite", "Radar dan satelit");
    obsHead.append(obsIco, obsName);
    obsGrp.appendChild(obsHead);
    if (this.presetGroups && this.presetGroups.basic) this.presetGroups.basic.after(obsGrp); else presetBox.prepend(obsGrp);
    presetBox.hidden = false;
    const radar = document.createElement("button");
    radar.className = "toggle";
    radar.innerHTML = RADAR_LABEL;
    this.label(radar, "aria-label", "Radar", "Radar");
    this.label(radar, "data-tip", "Radar (BMKG, latest composite per station)", "Radar (BMKG, komposit terbaru per stasiun)");
    radar.setAttribute("aria-pressed", String(this.radarOn));
    radar.onclick = () => this.setRadar(!this.radarOn);
    obsGrp.appendChild(radar);
    this.radarBtn = radar;

    const sat = document.createElement("button");
    sat.className = "toggle";
    sat.innerHTML = SAT_LABEL;
    this.label(sat, "aria-label", "Satellite IR", "Satelit IR");
    this.label(sat, "data-tip", "Satellite IR (Himawari-9, newest image)", "Satelit IR (Himawari-9, gambar terbaru)");
    sat.setAttribute("aria-pressed", String(this.satOn));
    sat.onclick = () => this.setSatellite(!this.satOn);
    obsGrp.appendChild(sat);
    this.satBtn = sat;
    const satOp = document.createElement("input");
    satOp.type = "range"; satOp.className = "op"; satOp.min = "15"; satOp.max = "100"; satOp.value = "100";
    this.label(satOp, "aria-label", "Satellite opacity", "Transparansi satelit");
    this.label(satOp, "title", "Satellite opacity", "Transparansi satelit");
    satOp.hidden = !this.satOn;
    satOp.oninput = () => {
      if (this.map) for (const id of this.satLayerIds || [])
        if (this.map.getLayer(id)) this.map.setPaintProperty(id, "raster-opacity", +satOp.value / 100);
    };
    obsGrp.appendChild(satOp);
    this.satOpacity = satOp;
    // The heading is pressed while either overlay is on. Watching the two buttons keeps it right on every path
    // (the link, a failed load, the buttons themselves).
    const paintObsHead = () => obsHead.setAttribute("aria-pressed", String(this.radarOn || this.satOn));
    obsHead.onclick = () => {
      const turnOn = !(this.radarOn || this.satOn);
      this.setRadar(turnOn); this.setSatellite(turnOn);
    };
    const obsWatch = new MutationObserver(paintObsHead);
    for (const b2 of [radar, sat]) obsWatch.observe(b2, { attributes: true, attributeFilter: ["aria-pressed"] });
    paintObsHead();

    // MJO monitor (observed OLR anomaly and its Hovmoeller). Hidden until the data exists.
    const mjoSep = document.createElement("span");
    mjoSep.className = "sep";
    mjoSep.hidden = !this.mjoManifest;
    // The MJO toggle is not offered in the variable-layer box; the MJO preset still switches the monitor on.
    // The button stays out of the page, so the code that updates it keeps working.
    const mjo = document.createElement("button");
    mjo.className = "toggle";
    mjo.innerHTML = MJO_LABEL;
    mjo.hidden = !this.mjoManifest;
    this.label(mjo, "title", "Where deep convection is more or less active than usual: the MJO (observed OLR anomaly)", "Di mana konveksi dalam lebih atau kurang aktif dari biasanya: MJO (anomali OLR teramati)");
    mjo.setAttribute("aria-pressed", String(this.mjoOn));
    mjo.onclick = () => this.setMjo(!this.mjoOn);
    this.mjoBtn = mjo;
    this.mjoSep = mjoSep;

    // Wind streaks on or off, for any layer or preset that has them.
    const windSep = document.createElement("span");
    windSep.className = "sep";
    box.appendChild(windSep);
    // Terrain: relief shading under the coastlines, off by default. Elevation
    // tiles come from AWS Open Data (Terrain Tiles) only once it is switched on.
    const terrain = document.createElement("button");
    terrain.className = "toggle";
    terrain.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M1.2 13.2 5.8 4.6l3 5.2 1.6-2.6 4.4 6z"/><path d="M4.4 7.2 5.8 8.6 7 7.4"/></svg>';
    this.label(terrain, "aria-label", "Terrain", "Medan");
    this.label(terrain, "title", "Terrain relief shading", "Bayangan relief medan");
    terrain.setAttribute("aria-pressed", String(this.terrainOn));
    terrain.onclick = () => this.setTerrain(!this.terrainOn);
    box.appendChild(terrain);
    this.terrainBtn = terrain;
    const wind = document.createElement("button");
    wind.className = "toggle";
    wind.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 6h8a2.2 2.2 0 1 0-2.2-2.2"/><path d="M1.5 10h10.5a2.2 2.2 0 1 1-2.2 2.2"/><path d="M1.5 8h5"/></svg>';
    this.label(wind, "aria-label", "Wind streaks", "Garis angin");
    this.label(wind, "title", "Show or hide the moving wind streaks", "Tampilkan atau sembunyikan garis angin yang bergerak");
    wind.setAttribute("aria-pressed", String(this.windOn));
    wind.onclick = () => {
      this.windOn = !this.windOn;
      wind.setAttribute("aria-pressed", String(this.windOn));
      this.writeURL();
      this.map && this.map.triggerRepaint();
    };
    box.appendChild(wind);

    // Tropical systems (JTWC invests and cyclones), icon only like the wind toggle.
    const storm = document.createElement("button");
    storm.className = "toggle";
    storm.innerHTML = stormGlyphSVG();
    this.label(storm, "aria-label", "Tropical systems", "Sistem tropis");
    this.label(storm, "title", "Tropical cyclones and disturbances (Joint Typhoon Warning Center)", "Siklon dan gangguan tropis (Joint Typhoon Warning Center)");
    storm.setAttribute("aria-pressed", String(this.tropicalOn));
    storm.onclick = () => this.setTropical(!this.tropicalOn);
    box.appendChild(this.gridBtn);
    box.appendChild(this.labelsBtn);
    box.appendChild(storm);   // Tropical systems last, at the right
    this.tropicalBtn = storm;

    // Fronts and lows (Synoptic overview): one button for the front and trough lines and the low-pressure tracks.
    // An older link can still hide only one of them (fronts=0 or lows=0); a press then hides both.
    const weather = document.createElement("button");
    weather.className = "toggle";
    weather.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor" stroke="none"><rect x="1" y="9.6" width="14" height="1.5" rx=".7"/><path d="M2.6 9.6 L5.6 9.6 L4.1 5.6Z"/><path d="M8.6 9.6 A2.1 2.1 0 0 1 12.8 9.6Z"/></svg><span>Fronts and lows</span>';
    weather.hidden = true;
    this.label(weather.querySelector("span"), "text", "Fronts and lows", "Front dan tekanan rendah");
    this.label(weather, "aria-label", "Weather fronts and low-pressure tracks", "Front cuaca dan jejak tekanan rendah");
    this.label(weather, "title", "Fronts and troughs (cold, warm, occluded, monsoon and pressure troughs) and the tracks of the model's low-pressure centres: path so far solid, forecast path dashed", "Front dan palung (dingin, hangat, oklusi, palung monsun dan palung tekanan) serta jejak pusat tekanan rendah model: lintasan sejauh ini garis utuh, lintasan prakiraan garis putus-putus");
    const paintWeather = () => weather.setAttribute("aria-pressed", String(this.frontsOn || this.lowsOn));
    weather.onclick = () => {
      this.frontsOn = this.lowsOn = !(this.frontsOn || this.lowsOn);
      paintWeather();
      this.frontKey = -1;               // force the redraw
      this.updateFronts(); this.updateLows(true); this.writeURL();
    };
    // In the Synoptic overview group, shown only while that preset (the one with fronts and lows) is selected.
    const synGrp = this.presetGroups && this.presetGroups.synoptic;
    if (synGrp) synGrp.appendChild(weather); else box.appendChild(weather);
    this.paintFrontButton = () => {
      const p = this.preset && PRESETS[this.preset];
      weather.hidden = !(p && ((p.fronts && this.manifest.fronts) || (p.lows && this.manifest.lows)));
      paintWeather();
      if (this.updateLows) this.updateLows(true);
    };
    this.paintFrontButton();

    // Sun / shade (Heat stress): UTCI for a person in direct sun or in shade.
    const shade = document.createElement("button");
    shade.className = "toggle";
    shade.hidden = true;
    const paintShade = () => {
      shade.textContent = this.tr(this.shadeOn ? "Shade" : "Sun", this.shadeOn ? "Teduh" : "Matahari");
      shade.setAttribute("aria-label", this.tr(this.shadeOn ? "Feels like in shade" : "Feels like in direct sun", this.shadeOn ? "Rasa suhu di tempat teduh" : "Rasa suhu di bawah sinar matahari langsung"));
      shade.title = this.tr(this.shadeOn ? "Showing UTCI in shade. Press for direct sun." : "Showing UTCI in direct sun. Press for shade.", this.shadeOn ? "Menampilkan UTCI di tempat teduh. Tekan untuk sinar matahari langsung." : "Menampilkan UTCI di bawah sinar matahari langsung. Tekan untuk tempat teduh.");
      shade.setAttribute("aria-pressed", String(this.shadeOn));
    };
    shade.onclick = () => {
      this.shadeOn = !this.shadeOn;
      paintShade();
      this.hzKey = null;
      this.writeURL(); this.paintLegend(); this.paintReadoutLabel(); this.updateHazard && this.updateHazard();
      this.map && this.map.triggerRepaint();
    };
    paintShade();
    box.appendChild(shade);
    this.shadeBtn = shade;
    // Height adjustment (Heat stress): UTCI moved to the real ground height under each pixel.
    const tc = document.createElement("button");
    tc.className = "toggle";
    tc.hidden = true;
    this.label(tc, "text", "Height adj.", "Sesuaikan ketinggian");
    this.label(tc, "aria-label", "Adjust feels-like temperature to ground height", "Sesuaikan suhu rasa ke ketinggian tanah");
    this.label(tc, "title", "Adjust the feels-like temperature to the real ground height under each pixel (about 5.8 °C per km) instead of the forecast model's smoothed height. From zoom 5. An approximation: wind and sun are not adjusted.", "Sesuaikan suhu yang terasa ke ketinggian tanah sebenarnya di tiap piksel (sekitar 5,8 °C per km) daripada ketinggian model prakiraan yang dihaluskan. Mulai zoom 5. Ini perkiraan: angin dan matahari tidak disesuaikan.");
    tc.setAttribute("aria-pressed", String(this.tcOn));
    tc.onclick = () => this.setTc(!this.tcOn);
    box.appendChild(tc);
    this.tcBtn = tc;
    this.paintTcButton = () => {
      const l = this.manifest.layers.utci_sun;
      tc.hidden = !(this.preset && PRESETS[this.preset].sunShade && l && l.terrain) || !!PRESETS[this.preset].tcAlways;
      tc.setAttribute("aria-pressed", String(this.tcOn));
      if (this.terrainBtn) {                                    // relief is fixed on in Mountain hiking
        const fixed = !!(this.preset && PRESETS[this.preset].terrainAlways);
        this.terrainBtn.disabled = fixed;
        this.terrainBtn.setAttribute("aria-pressed", String(this.terrainShown()));
        this.terrainBtn.title = this.tr(fixed ? "Terrain relief is always shown in Mountain hiking" : "Terrain relief shading", fixed ? "Bayangan relief medan selalu tampil pada Pendakian gunung" : "Bayangan relief medan");
      }
    };
    this.paintShadeButton = () => { shade.hidden = !(this.preset && PRESETS[this.preset].sunShade && this.manifest.layers.utci_shade); paintShade(); this.paintTcButton && this.paintTcButton(); };
    this.paintShadeButton();
    this.paintHeatGroup = () => {
      for (const [id, grp] of Object.entries(this.presetGroups || {})) grp.classList.toggle("open", id === "basic" ? !this.preset : this.preset === id);
      if (this.paintFrontButton) this.paintFrontButton();
      if (this.paintBoxButton) this.paintBoxButton();
      if (this.paintSo2Button) this.paintSo2Button();
    };

    // UV index layer (Heat stress): on or off, next to Sun / Shade in the layer bar.
    const uvBtn = document.createElement("button");
    uvBtn.className = "toggle";
    uvBtn.textContent = "UV";   // the same term in Indonesian
    uvBtn.hidden = true;
    uvBtn.onclick = () => {
      this.uvOn = !this.uvOn;
      this.paintUvButton();
      this.writeURL(); this.paintLegend();
      this.map && this.map.triggerRepaint();
    };
    // Both heat switches sit right after the Heat stress button, where they are
    // easy to find (the end of the bar can be off screen).
    const heatGrp = this.presetGroups && this.presetGroups.heat;
    if (heatGrp) heatGrp.append(shade, uvBtn); else box.append(shade, uvBtn);
    this.paintUvButton = () => {
      const p = this.preset && PRESETS[this.preset];
      uvBtn.hidden = !(p && p.stack.some((i) => i.toggle === "uv") && this.manifest.layers.uvi);
      uvBtn.setAttribute("aria-pressed", String(this.uvOn));
      uvBtn.setAttribute("aria-label", this.tr(this.uvOn ? "UV index layer shown" : "UV index layer hidden", this.uvOn ? "Lapisan indeks UV tampil" : "Lapisan indeks UV tersembunyi"));
      uvBtn.title = this.tr(this.uvOn ? "UV index layer is on. Press to hide it." : "UV index layer is off. Press to show it.", this.uvOn ? "Lapisan indeks UV sedang aktif. Tekan untuk menyembunyikannya." : "Lapisan indeks UV sedang tersembunyi. Tekan untuk menampilkannya.");
    };
    this.paintUvButton();

    // Convective potential (most-unstable CAPE, Synoptic overview): off by default, drawn as a translucent
    // colour layer over the rain so a developing area of instability stands out beside the rain that is
    // already falling; never a combined layer, never the only colour. Same pattern as the UV button above.
    const capeBtn = document.createElement("button");
    capeBtn.className = "toggle";
    this.label(capeBtn, "text", "Storm energy (CAPE)", "Energi badai (CAPE)");
    capeBtn.hidden = true;
    capeBtn.onclick = () => {
      this.capeOn = !this.capeOn;
      this.paintCapeButton();
      this.writeURL(); this.paintLegend();
      this.map && this.map.triggerRepaint();
    };
    // Lives beside the Synoptic overview button, where it applies, not beside Heat stress's own switches.
    const synGrpForCape = this.presetGroups && this.presetGroups.synoptic;
    if (synGrpForCape) synGrpForCape.append(capeBtn); else box.append(capeBtn);
    this.paintCapeButton = () => {
      const p = this.preset && PRESETS[this.preset];
      capeBtn.hidden = !(p && p.stack.some((i) => i.toggle === "cape") && this.manifest.layers.mucape);
      capeBtn.setAttribute("aria-pressed", String(this.capeOn));
      capeBtn.setAttribute("aria-label", this.tr(this.capeOn ? "Storm energy layer shown" : "Storm energy layer hidden", this.capeOn ? "Lapisan energi badai tampil" : "Lapisan energi badai tersembunyi"));
      capeBtn.title = this.tr(this.capeOn ? "Storm energy (most-unstable CAPE) is on. Press to hide it." : "Storm energy (most-unstable CAPE) is off. Press to show it.", this.capeOn ? "Energi badai (CAPE paling tidak stabil) sedang aktif. Tekan untuk menyembunyikannya." : "Energi badai (CAPE paling tidak stabil) sedang tersembunyi. Tekan untuk menampilkannya.");
    };
    this.paintCapeButton();

    // Heavy-rain areas (Synoptic overview): on by default.
    const rainBtn = document.createElement("button");
    rainBtn.className = "toggle";
    this.label(rainBtn, "text", "Rain systems", "Sistem hujan");
    rainBtn.hidden = true;
    rainBtn.onclick = () => {
      this.rainOn = !this.rainOn;
      this.paintRainButton();
      this.updateRainAreas();
      this.writeURL();
    };
    if (synGrpForCape) synGrpForCape.append(rainBtn); else box.append(rainBtn);
    this.paintRainButton = () => {
      rainBtn.hidden = !(this.preset === "synoptic" && this.manifest.layers.precip);
      rainBtn.setAttribute("aria-pressed", String(this.rainOn));
      rainBtn.title = this.tr(this.rainOn ? `Heavy-rain systems are outlined: press to hide them. Click an area to follow it.` : "Press to outline heavy-rain systems.",
        this.rainOn ? "Sistem hujan lebat diberi garis batas: tekan untuk menyembunyikan. Klik sebuah area untuk mengikutinya." : "Tekan untuk memberi garis batas pada sistem hujan lebat.");
    };
    this.paintRainButton();

    // Stargazing: Aurora and Light pollution overlays, right after the Stargazing button. Each button appears
    // only when its data file has loaded, and Aurora says when it is out of its time window.
    const astroBtns = {};
    for (const [key, label, labelID, flag] of [["aurora", "Aurora", null, "auroraOn"], ["lights", "Light pollution", "Polusi cahaya", "lightsOn"]]) {
      const b = document.createElement("button");
      b.className = "toggle"; this.label(b, "text", label, labelID); b.hidden = true;
      b.onclick = () => { this[flag] = !this[flag]; this.nightKey = null; this.updateNight(); this.writeURL(); this.paintLegend(); this.paintCredit(); this.map && this.map.triggerRepaint(); };
      astroBtns[key] = b;
    }
    const astroGrp = this.presetGroups && this.presetGroups.astro;
    if (astroGrp) astroGrp.append(astroBtns.lights, astroBtns.aurora); else box.append(astroBtns.lights, astroBtns.aurora);
    this.paintAstroButtons = () => {
      const have = (k) => !!(this.astro && this.astro[k]);
      const show = this.astroActive();
      for (const [k, flag] of [["aurora", "auroraOn"], ["lights", "lightsOn"]]) {
        const b = astroBtns[k];
        b.hidden = !(show && have(k));
        b.setAttribute("aria-pressed", String(this[flag]));
        const stale = k === "aurora" && have(k) && !this.auroraValid();
        b.style.opacity = stale ? "0.55" : "";
        b.title = k === "lights"
          ? this.tr(this[flag] ? "Light glow is shown. Press to hide it." : "Light glow is hidden. Press to show it.", this[flag] ? "Cahaya pendar sedang tampil. Tekan untuk menyembunyikannya." : "Cahaya pendar sedang tersembunyi. Tekan untuk menampilkannya.")
          : stale ? this.tr(`Aurora is a nowcast: set the time near now (within ${ASTRO.auroraWindowH} h) to see it.`,
              `Aurora adalah prakiraan singkat (nowcast): atur waktu mendekati sekarang (dalam ${ASTRO.auroraWindowH} jam) untuk melihatnya.`)
          : this.tr(this[flag] ? "Aurora chance is shown. Press to hide it." : "Aurora chance is hidden. Press to show it.", this[flag] ? "Peluang aurora sedang tampil. Tekan untuk menyembunyikannya." : "Peluang aurora sedang tersembunyi. Tekan untuk menampilkannya.");
      }
    };
    this.paintAstroButtons();

    // Mountain hiking: the volcanic SO2 shading on or off, right after the Mountain hiking button. It appears only
    // once the SO2 forecast has loaded. It switches the map shading and its key; the SO2 tile in a mountain's panel stays.
    const so2Btn = document.createElement("button");
    so2Btn.className = "toggle";
    this.label(so2Btn, "text", "Volcanic SO₂", "SO₂ vulkanik");
    so2Btn.hidden = true;
    so2Btn.onclick = () => {
      this.so2On = !this.so2On;
      this.paintSo2Button();
      this.so2Draw();
      this.writeURL(); this.paintLegend(); this.paintCredit();
      this.map && this.map.triggerRepaint();
    };
    const hikeGrp = this.presetGroups && this.presetGroups.hike;
    if (hikeGrp) hikeGrp.appendChild(so2Btn); else box.appendChild(so2Btn);
    this.paintSo2Button = () => {
      so2Btn.hidden = !(this.hikeActive() && this.so2);
      so2Btn.setAttribute("aria-pressed", String(this.so2On));
      so2Btn.title = this.tr(this.so2On ? "Volcanic SO₂ shading is on. Press to hide it from the map." : "Volcanic SO₂ shading is off. Press to show it on the map.", this.so2On ? "Bayangan SO₂ vulkanik sedang aktif. Tekan untuk menyembunyikannya dari peta." : "Bayangan SO₂ vulkanik sedang tidak aktif. Tekan untuk menampilkannya di peta.");
    };
    this.paintSo2Button();

    // Convection: show or hide the MJO monitor box (diagram, key), right after the Convection button.
    const boxBtn = document.createElement("button");
    boxBtn.className = "toggle";
    boxBtn.dataset.tour = "monitor";
    this.label(boxBtn, "text", "Monitor", "Pemantau");
    boxBtn.hidden = true;
    boxBtn.onclick = () => {
      this.boxOn = !this.boxOn;
      try { localStorage.setItem("klimatikal.mjobox", this.boxOn ? "1" : "0"); } catch { /* ignore */ }
      this.paintBoxButton();
      this.writeURL();
    };
    const convGrp = this.presetGroups && this.presetGroups.convection;
    // Wave switches: the isolines of each wave (the line sample is the colour it is drawn in). The shading has no switch.
    const waveBtns = {};
    const wm = this.mjoManifest && this.mjoManifest.waves;
    if (wm) for (const k of wm.order) {
      const b = document.createElement("button");
      b.className = "toggle";
      b.innerHTML = `<i style="display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px;background:${WAVE_COLOUR[k]};box-shadow:0 0 0 1.5px rgba(255,255,255,.55)"></i>${escapeHTML(WAVE_SHORT[k] || k)}`;
      b.onclick = () => { this.waveOn[k] = !this.waveOn[k]; this.applyWaves(); this.paintBoxButton(); this.writeURL(); };
      waveBtns[k] = b;
      (convGrp || box).appendChild(b);
    }
    const shadeBtn = document.createElement("button");
    shadeBtn.className = "toggle";
    this.label(shadeBtn, "text", "Waves only", "Hanya gelombang");
    shadeBtn.onclick = () => this.setShadeWaves(!this.shadeWaves);
    (convGrp || box).appendChild(shadeBtn);
    const chiBtn = document.createElement("button");
    chiBtn.className = "toggle";
    this.label(chiBtn, "text", CHI_LABEL, CHI_LABEL_ID);
    chiBtn.onclick = () => { this.chiOn = !this.chiOn; this.paintBoxButton(); this.paintWaveKey && this.paintWaveKey(); this.writeURL(); this.map && this.map.triggerRepaint(); this.paintCredit && this.paintCredit(); };
    (convGrp || box).appendChild(chiBtn);
    (convGrp || box).appendChild(boxBtn);
    this.paintBoxButton = () => {
      const hasW = !!(this.mjoManifest && this.mjoManifest.days && this.mjoManifest.days.some((d) => d.wimage));
      shadeBtn.hidden = !(this.preset && PRESETS[this.preset].observed === "mjo") || !hasW;
      shadeBtn.setAttribute("aria-pressed", String(this.shadeIsWaves()));
      shadeBtn.title = this.tr(this.shadeIsWaves() ? "Map shading: the four waves added together. Press for the total OLR anomaly."
                                           : "Map shading: the total OLR anomaly. Press to shade only the four waves added together, the same fields as the lines.",
        this.shadeIsWaves() ? "Bayangan peta: keempat gelombang dijumlahkan. Tekan untuk anomali OLR total." : "Bayangan peta: anomali OLR total. Tekan untuk hanya menampilkan jumlah keempat gelombang, medan yang sama dengan garisnya.");
      const obs = !!(this.preset && PRESETS[this.preset].observed === "mjo");
      for (const [k, b] of Object.entries(waveBtns)) {
        b.hidden = !obs;
        b.setAttribute("aria-pressed", String(this.waveOn[k]));
        b.title = this.tr(`${wm.labels[k]} wave isolines ${this.waveOn[k] ? "shown. Press to hide them." : "hidden. Press to show them."}`,
          `Garis gelombang ${wm.labels[k]} ${this.waveOn[k] ? "tampil. Tekan untuk menyembunyikannya." : "tersembunyi. Tekan untuk menampilkannya."}`);
      }
      const hasChi = !!(this.mjoManifest && this.mjoManifest.chi);
      chiBtn.hidden = !obs || !hasChi;
      chiBtn.setAttribute("aria-pressed", String(this.chiOn));
      chiBtn.title = chiTitle(this.chiOn, this.hikeLang === "id");
      boxBtn.hidden = !obs;
      boxBtn.setAttribute("aria-pressed", String(this.boxOn));
      boxBtn.setAttribute("aria-label", this.tr(this.boxOn ? "MJO monitor box shown" : "MJO monitor box hidden", this.boxOn ? "Kotak pemantau MJO tampil" : "Kotak pemantau MJO tersembunyi"));
      boxBtn.title = this.tr(this.boxOn ? "The MJO monitor box (diagram, colour key, notes) is shown. Press to hide it; the map keeps the overlay."
                                : "The MJO monitor box is hidden. Press to show it.",
        this.boxOn ? "Kotak pemantau MJO (diagram, kunci warna, catatan) sedang tampil. Tekan untuk menyembunyikannya; peta tetap menampilkan overlainya." : "Kotak pemantau MJO sedang tersembunyi. Tekan untuk menampilkannya.");
      this.applyMjoBox();
    };
    this.paintBoxButton();
    this.paintHeatGroup();

    // Icon-only buttons get a name tag on hover or keyboard focus.
    const tip = document.createElement("div");
    tip.id = "tip"; tip.hidden = true;
    document.body.appendChild(tip);
    // The globe icon is the top-right control, with no room above it: its tag goes below.
    const globeBtn = document.getElementById("globe");
    for (const [btn, name, nameID, below] of [[terrain, "Terrain", "Medan"], [wind, "Wind streaks", "Garis angin"], [storm, "Tropical cyclones", "Siklon tropis"], [weather, "Fronts and lows", "Front dan tekanan rendah"], [this.gridBtn, "Coordinate grid", "Garis koordinat"], [this.labelsBtn, "Place labels", "Nama tempat"], [globeBtn, "3D globe", "Globe 3D", true]]) {
      this.label(btn, "data-tip", name, nameID);
      btn.removeAttribute("title");              // the native tooltip would double it
      const showTip = () => {
        const r = btn.getBoundingClientRect();
        tip.textContent = btn.dataset.tip;
        tip.hidden = false;
        const half = tip.offsetWidth / 2 + 6;                     // stay inside the window
        tip.style.left = `${Math.max(half, Math.min(innerWidth - half, r.left + r.width / 2))}px`;
        tip.style.top = `${below ? r.bottom + 6 : r.top - 6}px`;
        tip.style.transform = below ? "translate(-50%, 0)" : "";
      };
      btn.addEventListener("mouseenter", showTip);
      // A tap leaves the button focused, which would keep the tag up: drop it on click.
      if (below) btn.addEventListener("click", () => { tip.hidden = true; });
      btn.addEventListener("focus", showTip);
      for (const ev of ["mouseleave", "blur"]) btn.addEventListener(ev, () => { tip.hidden = true; });
    }

    const layersBox = document.getElementById("layers");
    const tipFor = (b) => {
      const r = b.getBoundingClientRect();
      tip.textContent = b.dataset.tip; tip.hidden = false;
      const half = tip.offsetWidth / 2 + 6;
      tip.style.left = `${Math.max(half, Math.min(innerWidth - half, r.left + r.width / 2))}px`;
      tip.style.top = `${r.top - 6}px`; tip.style.transform = "";
    };
    layersBox.addEventListener("mouseover", (e) => { const b = e.target.closest("button[data-tip]"); if (b) tipFor(b); });
    layersBox.addEventListener("focusin", (e) => { const b = e.target.closest("button[data-tip]"); if (b) tipFor(b); });
    for (const ev of ["mouseleave", "focusout"]) layersBox.addEventListener(ev, () => { tip.hidden = true; });
    layersBox.addEventListener("click", () => { tip.hidden = true; });

    // Preset tiles: a one-sentence explanation beside the tile, to its right.
    // Not on a touch screen: a tap fires mouseover and focus too, and the sentence was left over the map, cut off at the edge.
    const noHover = matchMedia("(hover: none)");
    const tipSide = (b) => {
      if (noHover.matches) return;
      const r = b.getBoundingClientRect();
      tip.textContent = b.dataset.tip; tip.hidden = false; tip.classList.add("side");
      tip.style.left = `${Math.max(8, Math.min(r.right + 8, innerWidth - tip.offsetWidth - 8))}px`; tip.style.top = `${r.top + r.height / 2}px`;
    };
    const hideSide = () => { tip.hidden = true; tip.classList.remove("side"); };
    // The five basic layers inside the Basic weather group are icon buttons: name tag above, as in the layer bar.
    presetBox.addEventListener("mouseover", (e) => { const b = e.target.closest("button[data-layer], .obs button"); if (b) { tip.classList.remove("side"); tipFor(b); } });
    presetBox.addEventListener("focusin", (e) => { const b = e.target.closest("button[data-layer], .obs button"); if (b) { tip.classList.remove("side"); tipFor(b); } });
    presetBox.addEventListener("mouseout", (e) => { if (e.target.closest("button[data-layer], .obs button")) tip.hidden = true; });
    presetBox.addEventListener("mouseover", (e) => { const b = e.target.closest("button.preset"); if (b) tipSide(b); });
    presetBox.addEventListener("focusin", (e) => { const b = e.target.closest("button.preset"); if (b) tipSide(b); });
    presetBox.addEventListener("mouseout", (e) => { if (e.target.closest("button.preset")) hideSide(); });
    presetBox.addEventListener("focusout", hideSide);
    presetBox.addEventListener("click", hideSide);

    // Exact date and hour for the point under the pointer on the time bar.
    const track = document.getElementById("track");
    const ttip = document.getElementById("ttip");
    const showTime = (clientX) => {
      const r = track.getBoundingClientRect();
      const n = this.axis.length;
      const x = Math.max(0, Math.min(1, (clientX - r.left - 8) / Math.max(1, r.width - 16)));
      const e = this.axis[Math.round(x * (n - 1))];
      if (e.kind === "mjo") {
        const i = Math.round(x * (n - 1)), note = this.mjoDayNote(i);
        ttip.innerHTML = `<b>${this.mjoDateLabel(e.day.date)}</b><small class="${note === "observed" ? "obs" : ""}">${this.tr("OLR anomaly", "Anomali OLR")} · ${note}</small>`;
        ttip.hidden = false;
        const hf = ttip.offsetWidth / 2 + 6;
        ttip.style.left = `${Math.max(hf, Math.min(innerWidth - hf, clientX))}px`;
        ttip.style.top = `${r.top - 4}px`;
        return;
      }
      const a = tzParts(e.t, this.useUTC, this.hikeLang), o = tzParts(e.t, !this.useUTC, this.hikeLang);
      ttip.innerHTML = `<b>${a.day} ${a.hm} ${a.label}</b><small>${o.hm} ${o.label}</small>` +
        `<small class="${e.kind === "sat" ? "obs" : ""}">${this.tr(e.kind === "sat" ? "Satellite observation" : "Forecast", e.kind === "sat" ? "Pengamatan satelit" : "Prakiraan")}</small>`;
      ttip.hidden = false;
      const half = ttip.offsetWidth / 2 + 6;
      ttip.style.left = `${Math.max(half, Math.min(innerWidth - half, clientX))}px`;
      ttip.style.top = `${r.top - 4}px`;
    };
    track.addEventListener("pointermove", (e) => showTime(e.clientX));
    track.addEventListener("pointerleave", () => { ttip.hidden = true; });
    track.addEventListener("pointerdown", (e) => showTime(e.clientX));

    const slider = document.getElementById("slider");
    this.axis = this.buildAxis();
    slider.max = String(this.axis.length - 1);
    slider.oninput = () => { this.setPos(+slider.value); this.onTimeChange(); };
    this.setPos(Math.round(this.stepIndex));

    this.buildTicks();
    const tzBtns = document.querySelectorAll("#tz button");
    const paintTz = () => tzBtns.forEach((b) =>
      b.setAttribute("aria-pressed", String((b.dataset.tz === "utc") === this.useUTC)));
    paintTz();
    tzBtns.forEach((b) => b.onclick = () => {
      const utc = b.dataset.tz === "utc";
      if (utc === this.useUTC) return;
      this.useUTC = utc; tzStore.set(utc ? "utc" : "local");
      paintTz(); this.buildTicks(); this.onTimeChange(); this.paintLegend();
    });
    setInterval(() => this.placeNow(), 60000);
    const timeBox = document.getElementById("time");
    new ResizeObserver(() =>
      document.documentElement.style.setProperty("--time-h", `${timeBox.offsetHeight}px`)).observe(timeBox);
    // The model box can be taller than the time bar (its text wraps); the time bar then grows to match.
    // The box's own height follows the time bar, so its natural height is read with that lifted.
    const modelBoxEl = document.getElementById("modelbox");
    new ResizeObserver(() => {
      const keep = modelBoxEl.style.minHeight;
      modelBoxEl.style.minHeight = "0px";
      const natural = modelBoxEl.offsetHeight;
      modelBoxEl.style.minHeight = keep;
      document.documentElement.style.setProperty("--model-h", `${natural}px`);
    }).observe(modelBoxEl);
    // The colour keys' height, so the layer boxes can stack above them on a phone.
    const keysBox = document.getElementById("legends");
    new ResizeObserver(() => this.fitKeyLabels()).observe(document.getElementById("legend"));
    new ResizeObserver(() =>
      document.documentElement.style.setProperty("--legends-h", keysBox.offsetHeight ? `${keysBox.offsetHeight + 8}px` : "0px")).observe(keysBox);
    // The bar's width changes with the stamp text beside it, not just the window.
    new ResizeObserver(() => this.layoutTickLabels()).observe(document.getElementById("ticks"));

    const play = document.getElementById("play");
    play.onclick = () => {
      this.playing = !this.playing;
      play.textContent = this.playing ? "❚❚" : "▶";
      if (!this.playing) delete play.dataset.wait;
      if (this.playing) this.tick();
    };

    // The rest of the static chrome (markup already in index.html, never otherwise touched by JS):
    // time controls, boxes' aria-labels, the search box, the boot and loading messages, the site nav.
    this.label(document.getElementById("play"), "aria-label", "Play or pause", "Putar atau jeda");
    this.label(document.getElementById("slider"), "aria-label", "Forecast time", "Waktu prakiraan");
    this.label(document.getElementById("tz"), "aria-label", "Time zone", "Zona waktu");
    this.label(document.querySelector('#tz button[data-tz="local"]'), "text", "Local", "Lokal");
    this.label(document.querySelector('#tz button[data-tz="local"]'), "title", "Show times in your browser's time zone", "Tampilkan waktu pada zona waktu peramban Anda");
    this.label(document.querySelector('#tz button[data-tz="utc"]'), "title", "Show times in UTC", "Tampilkan waktu dalam UTC");
    this.label(document.getElementById("dn"), "aria-label", "Day and night", "Siang dan malam");
    this.label(document.getElementById("modelbox"), "aria-label", "Forecast model", "Model prakiraan");
    this.label(document.getElementById("meteo-close"), "aria-label", "Close meteogram", "Tutup meteogram");
    this.label(document.getElementById("meteo-close"), "title", "Close", "Tutup");
    this.label(document.getElementById("mg-ens"), "title", "Ensemble rain, per 24 h window, from 50 ECMWF members: the bar is the share of members at 10 mm or more; the line is the 10th to 90th percentile of the window total and the dot the median. One cell. Over Indonesia the first two days are adjusted to satellite rain; the rest is not calibrated.",
      "Hujan ansambel, per jendela 24 jam, dari 50 anggota ECMWF: bar adalah proporsi anggota pada 10 mm atau lebih; garis adalah persentil ke-10 hingga ke-90 dari total jendela dan titik adalah mediannya. Satu sel. Di wilayah Indonesia dua hari pertama disesuaikan dengan hujan satelit; selebihnya belum dikalibrasi.");
    this.label(document.getElementById("hike"), "aria-label", "Mountain weather brief", "Ringkasan cuaca gunung");
    this.label(document.getElementById("mjo"), "aria-label", "OLR anomaly and tropical waves monitor", "Pemantau anomali OLR dan gelombang tropis");
    this.label(document.getElementById("legend2"), "aria-label", "Cloud level key", "Kunci tingkat awan");
    this.label(document.getElementById("legend"), "aria-label", "Colour scale", "Skala warna");
    this.label(document.getElementById("search-in"), "placeholder", "Search a place  ( / )", "Cari tempat  ( / )");
    this.label(document.getElementById("search-in"), "aria-label", "Search a place", "Cari tempat");
    this.label(document.getElementById("search-list"), "aria-label", "Places", "Tempat");
    this.label(document.getElementById("boot-msg"), "text", "Loading the latest forecast…", "Memuat prakiraan terbaru…");
    // The map-loading note is a plain text node after the <i> spinner, not an element of its own.
    const flIcon = document.querySelector("#field-loading i");
    if (flIcon && flIcon.nextSibling) {
      (this._i18nTargets || (this._i18nTargets = [])).push({ el: flIcon.nextSibling, attr: "textnode", en: "Loading the map data…", id: "Memuat data peta…" });
      this.relabel(flIcon.nextSibling, "textnode", "Loading the map data…", "Memuat data peta…");
    }
    this.labelNav();

    this.paintCredit();
    this.paintReadoutLabel();
    this.paintLegend();
    this.onTimeChange();
    // Every label registered above (this.label calls) is in English by default: apply the real
    // start-up language now that it is all built (hikeSetLang also keeps the two toggle buttons in step).
    this.hikeSetLang(this.hikeLang || "en", true);
  }

  // The header's links, apart from the rest of buildChrome: the failure screen needs them even when the map never got that far.
  labelNav() {
    // Site navigation: text and the /en/ -> /id/ links together, so a shared link still opens in English.
    const navLinks = [
      [".site-nav a[href*='/atlas-cuaca/']", null, null],   // "Atlas Cuaca" is the same in both languages
      [".site-nav a[href*='/analysis/']", "Analysis", "Analisis"],
      [".navdd button", "Services", "Layanan"],
      [".navdd a[href*='/product/'][href$='/product/']", "Start here", "Mulai di sini"],
      [".navdd a[href*='/forecast-services/']", "Forecast approach finder", "Pencari pendekatan prakiraan"],
      [".navdd a[href*='/forecast-evaluation/']", "Forecast skill map", "Peta keandalan prakiraan"],
      [".site-nav a[href*='/about-us/']", "About us", "Tentang kami"],
      [".site-nav a[href*='/contact-us/']", "Contact us", "Kontak"],
    ];
    for (const [sel, en, id] of navLinks) {
      const a = document.querySelector(sel);
      if (a && en) this.label(a, "text", en, id);
      if (a && a.tagName === "A") {
        const href = a.getAttribute("href").replace("/id/", "/en/");
        this.label(a, "href", href, href.replace("/en/", "/id/"));
      }
    }
    this.label(document.querySelector(".logo"), "aria-label", "Klimatikal home", "Beranda Klimatikal");
  }

  // The loading screen turned into the failure message. Language: the link's, else Indonesian if it was chosen before or the
  // browser is set to it. A stored "en" says nothing, since every visit stores it.
  bootFailed(gl) {
    let lang = new URLSearchParams(location.hash.slice(1)).get("hl");
    if (lang !== "id" && lang !== "en") {
      let stored = null;
      try { stored = localStorage.getItem("klimatikal-hike-lang"); } catch { /* private mode */ }
      lang = stored === "id" || /^id\b/i.test(navigator.language) ? "id" : "en";
    }
    this.hikeLang = lang;
    document.documentElement.lang = lang;
    this.labelNav();
    const el = document.getElementById("boot-msg");
    // A later language change must not put the loading text back over the message.
    this._i18nTargets = this._i18nTargets.filter((t) => t.el !== el);
    el.className = "err";
    document.body.classList.add("boot-failed");
    // Nothing is loading any more, so the mark stops turning.
    document.querySelector("#boot img").src = "brand/klimatikal-mark-on-dark.svg";
    // The technical detail stays in the console; the page says what a visitor can do.
    el.innerHTML = gl
      ? this.tr(`The forecast could not be loaded right now.<br><small>Check your connection and reload the page. If it keeps happening, <a href="/en/contact-us/">tell us</a>.</small>`,
        `Prakiraan belum dapat dimuat saat ini.<br><small>Periksa koneksi Anda, lalu muat ulang halaman. Jika terus terjadi, <a href="/id/contact-us/">beri tahu kami</a>.</small>`)
      : this.tr(`This map needs WebGL, and your browser has it switched off or does not support it.<br><small>Turn on hardware acceleration in the browser settings, or try another browser or device. Meanwhile, the <a href="/en/atlas-cuaca/">Atlas Cuaca</a> pages work without it.</small>`,
        `Peta ini memerlukan WebGL, tetapi WebGL di peramban Anda dimatikan atau tidak didukung.<br><small>Aktifkan akselerasi perangkat keras di pengaturan peramban, atau coba peramban atau perangkat lain. Sementara itu, halaman <a href="/id/atlas-cuaca/">Atlas Cuaca</a> tetap bisa dibuka tanpa WebGL.</small>`);
  }

  // One line under the time slider: which model and grid, how old the run is, the step gap, and (past day 3)
  // that this is a single run. Beside it, for the presets people may act on, a pointer to the official warnings.
  paintRunInfo() {
    const el = document.getElementById("runinfo");
    if (!el || !this.manifest || !(this.runStart instanceof Date)) return;
    const id = this.hikeLang === "id";
    if (this.axisMjo && this.mjoManifest) {
      // The OLR monitor has its own data, not the forecast run: say what it is instead of the run's age.
      const m = this.mjoManifest;
      const parts = [this.tr("OLR anomaly, one image a day", "Anomali OLR, satu gambar sehari"),
        m.model_olr ? this.tr("model OLR (ERA5 and IFS), not a satellite measurement", "OLR model (ERA5 dan IFS), bukan pengukuran satelit") : this.tr("satellite OLR", "OLR satelit")];
      // In the model box each part is one unclipped line, so the satellite caveat gets a line of its own.
      const lines = m.model_olr
        ? [this.tr("Daily OLR anomaly", "Anomali OLR harian"), this.tr("Model OLR (ERA5, IFS),", "OLR model (ERA5, IFS),"), this.tr("not satellite-measured", "bukan pengukuran satelit")]
        : [this.tr("Daily OLR anomaly", "Anomali OLR harian"), this.tr("Satellite OLR", "OLR satelit")];
      const mih = lines.map((t) => `<span>${t}</span>`).join("");
      const mi = document.getElementById("modelinfo");
      if (mi && mi.dataset.html !== mih) { mi.dataset.html = mih; mi.innerHTML = mih; mi.title = parts.join(" · "); }
      const html = `<span class="ri-line">${parts.join(" · ")}</span>` + this.warningPointer();
      if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
      return;
    }
    const mf = this.manifest, steps = this.steps || [];
    const res = mf.grid && mf.grid.width ? 360 / mf.grid.width : null;
    const gap = steps.length > 1 ? steps[1] - steps[0] : null;
    const ageH = Math.max(0, (Date.now() - this.runStart.getTime()) / 3600e3);
    const age = ageH < 1 ? this.tr("under 1 h", "kurang dari 1 j") : ageH < 48 ? `${Math.round(ageH)} ${this.tr("h", "j")}` : `${Math.round(ageH / 24)} ${this.tr("days", "hari")}`;
    const monthNames = id ? ["Jan","Feb","Mar","Apr","Mei","Jun","Jul","Agu","Sep","Okt","Nov","Des"] : ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    const run = `${this.runStart.getUTCDate()} ${monthNames[this.runStart.getUTCMonth()]} ${String(this.runStart.getUTCHours()).padStart(2, "0")} UTC`;
    const parts = [`${mf.model_id === "aifs" ? "AIFS" : "IFS"}${res ? ` ${res}${this.tr("° grid (about", "° grid (sekitar")} ${Math.round(res * 111)} km)` : ""}`];
    if (gap) parts.push(this.tr(`${gap}-hourly steps`, `langkah tiap ${gap} jam`));
    parts.push(this.tr(`run of ${run}, ${age} old`, `run ${run}, usia ${age}`));
    const lineTip = `${gap ? this.tr(`Frames are ${gap} hours apart: a short storm, a gust or the afternoon heat peak between two frames can be missed. `, `Jarak antarbingkai ${gap} jam: badai singkat, embusan angin atau puncak panas sore bisa terlewat di antara dua bingkai. `) : ""}${mf.generated ? this.tr(`Files built ${escapeHTML(mf.generated)}.`, `Berkas dibuat ${escapeHTML(mf.generated)}.`) : ""}`;
    // The model line sits under the model switch (#modelinfo); on a phone, where the switch is inside the
    // time bar, it stays under the slider (.ri-line, shown by CSS only there).
    // Short forms: the model box is narrow (its switch already names the model) and the phone line should fit one row.
    // The full wording stays in the hover text.
    const grid = res ? `${res}${this.tr("° grid, about", "° grid, sekitar")} ${Math.round(res * 111)} km` : "";
    const boxLines = [grid, this.tr(`Run ${run}`, `Run ${run}`), `${age} ${this.tr("old", "lalu")}${gap ? ` · ${this.tr(`${gap}-hourly steps`, `langkah tiap ${gap} jam`)}` : ""}`].filter(Boolean);
    const full = id ? parts.join(" · ") : parts.map((t) => t.charAt(0).toUpperCase() + t.slice(1)).join(" · ");
    const mi = document.getElementById("modelinfo");
    if (mi) {
      const mih = boxLines.map((t) => `<span>${t}</span>`).join("");
      const tip = `${full}. ${lineTip}`;
      if (mi.dataset.html !== mih || mi.title !== tip) { mi.dataset.html = mih; mi.innerHTML = mih; mi.title = tip; }
    }
    const short = [`${mf.model_id === "aifs" ? "AIFS" : "IFS"}${res ? ` ${res}° (~${Math.round(res * 111)} km)` : ""}`, gap ? this.tr(`${gap}-hourly`, `tiap ${gap} jam`) : "", this.tr(`run of ${run}, ${age} old`, `run ${run}, usia ${age}`)].filter(Boolean).join(" · ");
    let html = `<span class="ri-line" title="${full}. ${lineTip}">${short}</span>`;
    const entry = this.axis && this.axis[Math.round(this.pos)];
    const lead = entry && entry.kind === "fc" ? (entry.t.getTime() - this.runStart.getTime()) / 3600e3 : 0;
    if (lead > 72) {
      html += this.ens
        // One short line each (index.html #runinfo); the full sentence is the hover text.
        ? `<span class="ri-warn" title="${this.tr("Beyond day 3 the map shows one forecast run. Open the meteogram of a point (the chart button) and press Ensemble for the rain chance from 50 ensemble members.", "Melewati hari ke-3, peta menampilkan satu run prakiraan saja. Buka meteogram suatu titik (tombol bagan) dan tekan Ensemble untuk peluang hujan dari 50 anggota ansambel.")}">${this.tr("Beyond day 3: one run only · Ensemble in the meteogram gives rain chances", "Melewati hari ke-3: hanya satu run · Ensemble pada meteogram memberi peluang hujan")}</span>`
        : `<span class="ri-warn" title="${this.tr("Beyond day 3: one forecast run, shown without ensemble spread. Uncertainty grows with lead time; treat it as a guide.", "Melewati hari ke-3: satu run prakiraan, ditampilkan tanpa sebaran ansambel. Ketidakpastian bertambah seiring jangka waktu prakiraan; anggap ini sebagai panduan saja.")}">${this.tr("Beyond day 3: one run, no ensemble spread · treat it as a guide", "Melewati hari ke-3: satu run, tanpa sebaran ansambel · anggap sebagai panduan")}</span>`;
    }
    if (["heat", "heatlegacy", "hike", "convection"].includes(this.preset)) html += this.warningPointer();
    if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
  }

  // "Guidance, not a warning" plus where to find the real ones for the place on screen: the national
  // weather service of the country under the map centre, else a generic line. Mountain hiking covers only
  // Indonesian mountains, so it always names BMKG.
  warningPointer() {
    // Short enough for one line on a phone; the full sentence is the hover text.
    const lead = this.tr("Guidance, not a warning · official warnings", "Panduan, bukan peringatan · peringatan resmi");
    const full = this.tr("Guidance, not a warning. For official warnings and nowcasts", "Panduan, bukan peringatan. Untuk peringatan dan prakiraan singkat resmi");
    const generic = `<span class="ri-warn ri-agency" title="${full}${this.tr(", see your national meteorological service.", ", lihat layanan meteorologi nasional Anda.")}">${lead}: ${this.tr("your national weather service", "layanan cuaca nasional Anda")}</span>`;
    let code = null, name = null;
    if (this.preset === "hike") { code = "IDN"; name = this.tr("Indonesia", "Indonesia"); }
    else if (this.map && this.map.getZoom() >= WARNING_MIN_ZOOM) {
      if (this.countries === undefined) this.loadCountries();     // fetched once, then this line repaints
      const c = Array.isArray(this.countries) ? countryAt(this.countries, this.map.getCenter().lng, this.map.getCenter().lat) : null;
      if (c) { code = c.a; name = c.n; }
    }
    const ag = code && WARNING_AGENCIES[code];
    if (!ag) return generic;
    return `<span class="ri-warn ri-agency" title="${full}${this.tr(` in ${escapeHTML(name)}, see `, ` di ${escapeHTML(name)}, lihat `)}${escapeHTML(ag[0])}.">${lead}: <a href="${ag[1]}" target="_blank" rel="noopener">${ag[0].replace(/^the /, "")}</a></span>`;
  }

  loadCountries() {
    this.countries = null;                                     // asked for
    return this.countriesP = fetch(new URL("geo/countries.json", location.href).href)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
      .then((d) => { this.countries = d; this.paintRunInfo(); })
      .catch(() => { this.countries = false; });               // the generic line stays
  }

  paintCredit() {
    this.paintRunInfo();
    const sat = this.satOn && this.satManifest ? ` · ${escapeHTML(this.satManifest.attribution)}` : "";
    // Radar credit comes from the radar manifest, so it appears only while the
    // layer is on and the manifest names a source. The demo manifest has none.
    const rm = this.radarManifest;
    const radar = this.radarOn && rm && !rm.demo && rm.attribution ? ` · ${escapeHTML(rm.attribution)}` : "";
    const mjoCredit = this.mjoOn && this.mjoManifest
      ? ` · ${escapeHTML(this.mjoManifest.attribution)}${this.ibtracs && this.ibtracs.attribution ? ` · ${escapeHTML(this.ibtracs.attribution)}` : ""}` : "";
    // The search box's place list (geo/places-osm.json) is OpenStreetMap too, so the credit is always there.
    const osm = this.osmReady ? " · Coast, lakes, place names and search: © OpenStreetMap contributors (ODbL) via OpenFreeMap"
      : " · Place search: © OpenStreetMap contributors (ODbL) via OpenFreeMap";
    const terr = this.terrainShown() || (this.tcWanted() && this.tcDem)
      ? " · Terrain: AWS Open Data Terrain Tiles (NASA SRTM, USGS, ETOPO1 and others)" : "";
    const oro = this.tcWanted() && this.tcOro ? " · Model orography: ECMWF IFS open data, CC BY 4.0" : "";
    const ensc = this.ensOn && this.ens && this.meteoData && this.meteoData.ens ? ` · ${escapeHTML(this.ens.attribution)}` : "";
    const so2c = this.so2 && this.so2On && this.hikeActive() ? ` · ${escapeHTML(this.so2.m.attribution)}` : "";
    const storms = this.tropicalOn && this.tropical && this.tropical.attribution ? ` · ${escapeHTML(this.tropical.attribution)}` : "";
    const ap = this.astroActive() && this.astro;
    const astro = ap ? [this.lightsOn && ap.lights && ap.lights.meta.attribution, this.auroraOn && ap.aurora && ap.aurora.meta.attribution]
      .filter(Boolean).map((t) => ` · ${escapeHTML(t)}`).join("") : "";
    const el = document.getElementById("credit");
    // The data credits are one click away rather than always on screen.
    if (!el.dataset.wired) {
      el.dataset.wired = "1";
      el.addEventListener("click", (e) => {
        if (!e.target.closest("#credit-btn")) return;
        this.creditOpen = !this.creditOpen;
        this.paintCredit();
      });
      // The credits are a small panel over the map: a click elsewhere or Escape puts them away.
      const closeCredit = () => { if (this.creditOpen) { this.creditOpen = false; this.paintCredit(); } };
      // The path is read at dispatch, so it still names #credit after the repaint replaced the button.
      document.addEventListener("click", (e) => { if (!e.composedPath().some((n) => n.id === "credit")) closeCredit(); });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeCredit(); });
    }
    const open = !!this.creditOpen;
    el.innerHTML =
      `<button type="button" id="credit-btn" aria-expanded="${open}" aria-controls="credit-more" title="${this.tr(open ? "Hide data credits" : "Show data credits", open ? "Sembunyikan kredit data" : "Tampilkan kredit data")}">© 2026 Klimatikal</button>` +
      `<span id="credit-more"${open ? "" : " hidden"}>${escapeHTML(this.manifest.attribution)} · run ${escapeHTML(this.manifest.run)}${sat}${mjoCredit}${radar}${ensc}${storms}${astro}${so2c}${terr}${oro}${osm} · <a href="/privacy/">${this.tr("Privacy", "Privasi")}</a></span>`;
  }

  // Colour key for the active layer, built from the same RAMPS table the
  // shader's colour texture is built from.
  paintLegend() {
    const preset = this.preset && PRESETS[this.preset];
    // The key follows what is drawn: a preset whose main layer is shown as lines
    // names the ramp those lines use.
    const keyLayer = (preset && preset.keyRamp) || this.layer;
    const r = RAMPS[keyLayer];
    const keySource = keyLayer === "utci_sun" ? this.fieldSource(keyLayer) : keyLayer;
    const spec = this.manifest.layers[keySource];
    if (!r) return;
    const [lo, hi] = r.display;
    const n = r.stops.length;
    const at = (i) => (r.evenLegend ? i / (n - 1) : (r.stops[i][0] - lo) / (hi - lo));
    // The key shows the minimum end as solid white, matching the map where
    // there is no precipitation (or no value).
    const gradient = r.stops.map(([, c], i) =>
      (i === 0 && r.legendMinWhite)
        ? `rgb(255,255,255) ${(at(i) * 100).toFixed(1)}%`
        : `rgba(${c[0]},${c[1]},${c[2]},${(c[3] / 255 * r.opacity).toFixed(3)}) ${(at(i) * 100).toFixed(1)}%`
    ).join(", ");
    // A stop-spaced legend labels every stop, unless the ramp names its own ticks (legendTickPos).
    const ticks = r.evenLegend
      ? (r.ticks ? r.ticks.map((v) => ({ v, p: legendTickPos(r.stops, v) }))
        : r.stops.map(([v], i) => ({ v: Number((v * (r.showScale || 1)).toFixed(2)), p: at(i) })))
      : r.ticks.map((v) => ({ v, p: (v - lo) / (hi - lo) }));
    // A ramp with `marks` names its thresholds (heat danger levels): each gets a
    // line across the bar and its name beside it.
    const markNames = this.hikeLang === "id" && r.marksID ? r.marksID : r.marks;
    const named = markNames && markNames.map(([v, name]) => ({ v, text: `${name} ${v}`, p: (v - lo) / (hi - lo) }));
    const keyTitle = this.tr(spec ? spec.label : keyLayer, LAYER_NAME_ID[keySource]);
    let html = r.discrete
      ? this.legendClasses(keyTitle, r.unitLabel, r)
      : this.legendColumn(r.label ? this.tr(r.label, r.labelID) : keyTitle, r.unitLabel, gradient, named || ticks, "", !!named);
    if (preset && preset.hike) html = this.hikeLegendHTML();
    if (preset && preset.observed) html = this.mjoLegendHTML();     // the forecast cloud key would be wrong here: the key is the OLR anomaly's own
    if (!(preset && preset.observed)) html += this.ptypeLegendHTML();
    html += this.capeLegendHTML();
    html += this.uvLegendHTML();
    html += this.astroLegendHTML();
    if (this.radarOn) html += this.radarLegendHTML();
    if (this.satOn && this.satManifest) html += this.satLegendHTML();
    // "i" shows the plain-language reading of the map; hidden until asked for.
    if (preset && preset.explain) {
      const infoLabel = escapeHTML(this.tr("What does this map show?", "Apa yang ditampilkan peta ini?"));
      html = `<button type="button" class="info" aria-pressed="${this.legendInfo}" aria-label="${infoLabel}" ` +
        `title="${infoLabel}">i</button>` + html;
    }
    document.getElementById("legend").innerHTML = html;
    this.fitKeyLabels();
    // The reading of the map (and the overlay key) is a pop-up beside the (i), not part of the box.
    const keys = document.getElementById("legend2");
    keys.hidden = true; keys.innerHTML = "";
    if (!preset || !preset.explain) this.hideExplain();
    else if (this.legendInfo) this.showExplain();
    else if (this.explainShown) this.showExplain();      // refresh the text in place while it is up
  }

  // The Convection key: the colour bar of the OLR anomaly shading, drawn from the colour table that travels
  // in olr/manifest.json (so key and map cannot disagree), laid over white as the map is. Empty while the
  // shading is switched off or the data has not loaded.
  // True when the waves-only picture is the one on the map (it needs the day files to carry one).
  shadeIsWaves() {
    const m = this.mjoManifest;
    return !!(this.shadeWaves && m && m.days && m.days.some((d) => d.wimage));
  }

  setShadeWaves(on) {
    this.shadeWaves = !!on;
    if (this.paintBoxButton) this.paintBoxButton();
    this.paintWaveKey();
    this.paintLegend();
    this.selectMjoDay(this.mjoDay);
    this.writeURL();
  }

  mjoLegendHTML() {
    const m = this.mjoManifest;
    if (!m || !m.colormap || !this.mjoShade) return "";
    const lo = m.colormap[0][0], hi = m.colormap[m.colormap.length - 1][0];
    const vals = []; for (let v = lo; v <= hi + 1e-6; v += 5) vals.push(v);
    const gradient = vals.map((v) => `rgb(${this.mjoColour(v).join(",")}) ${(100 * (v - lo) / (hi - lo)).toFixed(1)}%`).join(", ");
    const ticks = (m.ticks || [lo, 0, hi]).map((v) => ({ v, text: v > 0 ? `+${v}` : v < 0 ? `−${-v}` : "0", p: (v - lo) / (hi - lo) }));
    const w = this.shadeIsWaves();
    return this.legendColumn(this.tr(w ? "OLR, four waves" : "OLR anomaly", w ? "OLR, empat gelombang" : "Anomali OLR"), m.unit === "W m-2" ? "W m⁻²" : (m.unit || ""), gradient, ticks,
      this.tr("Blue: more cloud and rain than usual. Brown: less. White: near normal. " +
      (w ? "Shading is the four waves added together (to 30°); the lines are each wave on its own."
         : "Shading is the total anomaly; the lines are single waves, so they match it only where one wave dominates."),
      "Biru: awan dan hujan lebih banyak dari biasanya. Cokelat: lebih sedikit. Putih: mendekati normal. " +
      (w ? "Bayangan adalah jumlah keempat gelombang (hingga 30°); garis-garisnya adalah tiap gelombang sendiri-sendiri."
         : "Bayangan adalah anomali total; garis-garisnya adalah gelombang tunggal, sehingga hanya cocok dengan bayangan di tempat satu gelombang mendominasi.")));
  }

  // The Mountain hiking key, in the one-line style of the other keys: "Elevation", one bar of the height bands with the
  // band edges (km) written inside it and the unit in its end segment; the band name and its group are in the hover text.
  // The SO2 key, where it is drawn, is a second line of the same kind.
  hikeLegendHTML() {
    const n = TERRAIN_COLOURS.length;
    const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const lum = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
    const id = this.hikeLang === "id";
    const group = (lo) => (lo < 500 ? this.tr("lowland", "dataran rendah") : lo < 2500 ? this.tr("hills and highlands", "perbukitan dan dataran tinggi") : this.tr("high mountains", "pegunungan tinggi"));
    const km = (m) => (m / 1000).toLocaleString(id ? "id-ID" : "en", { maximumFractionDigits: 1 });
    const segs = TERRAIN_COLOURS.map(([lo, col, name, nameID]) =>
      `<i class="seg" style="background:${col}" title="${escapeHTML(`${this.tr(name, nameID)}, ${group(lo)}`)}"></i>`).join("");
    // a value sits on the edge between two bands: dark text when both sides are light
    const edges = [{ k: 0, text: "0" }].concat(TERRAIN_COLOURS.slice(1)
      .map(([lo], i) => ({ k: i + 1, lo })).filter((e) => e.lo === 200 || e.lo === 500 || e.lo >= 1000).map((e) => ({ k: e.k, text: km(e.lo) })));
    const ticks = edges.map((e, i) => {
      const l = e.k === 0 ? lum(rgb(TERRAIN_COLOURS[0][1])) : Math.min(lum(rgb(TERRAIN_COLOURS[e.k - 1][1])), lum(rgb(TERRAIN_COLOURS[e.k][1])));
      return `<span class="${i === 0 ? "first" : ""}${l > 0.55 ? " dark" : ""}" style="left:${(100 * e.k / n).toFixed(2)}%">${e.text}</span>`;
    }).join("");
    let html = `<div class="col inl hk-leg"><div class="title"><span>${this.tr("Elevation", "Ketinggian")}</span></div>` +
      `<div class="body"><div class="bar"><div class="ramp segs hk-bands">${segs}<div class="ticks">${ticks}</div></div>` +
      `<span class="unit">km</span></div></div></div>`;
    if (this.so2 && this.so2On) {
      const so2 = "rgba(118,52,168,.35) 0%, rgba(84,22,138,.8) 45%, rgba(32,4,76,.98) 100%";
      html += this.legendColumn(this.tr("Volcanic SO₂ (model)", "SO₂ gunung api (model)"), "DU", so2,
        [{ v: 1, p: 0 }, { v: 5, p: 1 / 3 }, { v: 10, p: 2 / 3 }, { v: "20+", p: 1 }],
        this.tr("Only higher values are drawn. Below 1 DU the air is clear.", "Hanya nilai yang lebih tinggi yang digambar. Di bawah 1 DU udaranya bersih."));
    }
    return html;
  }

  // The CAPE key, shown while the Convective potential layer is on: the same colours laid over white as the map is.
  capeLegendHTML() {
    const p = this.preset && PRESETS[this.preset];
    const item = p && p.stack.find((i) => i.toggle === "cape");
    if (!item || !this.capeOn || !this.manifest.layers.mucape) return "";
    const r = RAMPS[item.ramp], n = r.stops.length;
    const gradient = r.stops.map(([, c], i) => `rgba(${c[0]},${c[1]},${c[2]},${(c[3] / 255 * r.opacity).toFixed(3)}) ${(100 * i / (n - 1)).toFixed(1)}%`).join(", ");
    return this.legendColumn(this.tr("Storm energy (CAPE)", "Energi badai (CAPE)"), r.unitLabel, gradient,
      r.stops.map(([v], i) => ({ v, p: i / (n - 1) })), this.tr("Higher CAPE means storms are possible, not that they will happen.", "CAPE lebih tinggi berarti badai mungkin terjadi, bukan pasti terjadi."));
  }

  // The UV key, laid out like the UTCI one (a bar per class, name and range under it), but each bar
  // carries a sample of the line the map draws for that class: heavier as the class rises.
  uvLegendHTML() {
    const p = this.preset && PRESETS[this.preset];
    const item = p && p.stack.find((i) => i.toggle === "uv" && i.pattern);
    if (!item || !this.uvOn || !this.manifest.layers.uvi) return "";
    const r = RAMPS.uvi, id = this.hikeLang === "id", e = id && r.marksID ? r.marksID : r.marks;
    const cells = [{ name: id && r.marksBelowID ? r.marksBelowID : r.marksBelow, range: `<${e[0][0]}`, sp: 0 }].concat(e.map(([lo, name], i) => ({
      name, range: i === e.length - 1 ? `${lo}+` : `${lo}–${e[i + 1][0] - 1}`, sp: item.pattern.spacing[i], col: item.pattern.colors[i] })));
    return this.legendCells(this.tr("UV index", "Indeks UV"), r.unitLabel, cells.map((c) => ({ name: c.name, range: c.range, ink: " dark",   // hatching over a pale base
      bg: c.sp ? `repeating-linear-gradient(135deg, rgb(${c.col.join(",")}) 0 1.5px, transparent 1.5px ${c.sp}px), rgb(233,237,247)` : "rgb(255,255,255)" })));
  }

  // Keys for the Stargazing overlays, one band per class like the heat classes: only the ones that are
  // loaded and switched on. The colours are what the layer shows over the dark map.
  astroLegendHTML() {
    if (!this.astroActive() || !this.astro) return "";
    const over = (c) => { const a = c[3] / 255, bg = [11, 16, 32];
      return `rgb(${[0, 1, 2].map((i) => Math.round(c[i] * a + bg[i] * (1 - a))).join(",")})`; };
    // The colour a layer shows at value v, interpolated between its stops like the map does.
    const at = (stops, v) => {
      if (v <= stops[0][0]) return stops[0].slice(1);
      for (let k = 0; k < stops.length - 1; k++) if (v <= stops[k + 1][0]) {
        const f = (v - stops[k][0]) / (stops[k + 1][0] - stops[k][0]);
        return [1, 2, 3, 4].map((c) => stops[k][c] + (stops[k + 1][c] - stops[k][c]) * f);
      }
      return stops[stops.length - 1].slice(1);
    };
    let html = "";
    if (this.lightsOn && this.astro.lights) {
      const dn = this.astro.lights.meta.units === "dn", L = dn ? ASTRO.lightsDN : ASTRO.lights;
      const names = this.hikeLang === "id" && L.classesID ? L.classesID : L.classes;
      // Each band is drawn in the colour at the middle of its range (the top one at 1.6 times its lower edge).
      const rows = names.map(([th, name], i, all) => ({ name,
        colour: th === 0 ? "rgb(11,16,32)" : over(at(L.stops, i + 1 < all.length ? Math.sqrt(th * all[i + 1][0]) : th * 1.6)) })).reverse();
      html += this.legendBands(this.tr("Light glow", "Cahaya pendar"), "", rows, this.tr("Where it is dark, there is no glow", "Tempat yang gelap berarti tidak ada cahaya pendar"));
    }
    if (this.auroraOn && this.astro.aurora && this.auroraValid()) {
      const names = this.hikeLang === "id" ? ASTRO.aurora.classesID : ASTRO.aurora.classes;
      const rows = names.map(([th, name]) => ({ name, range: `${th}%+`, colour: over(at(ASTRO.aurora.stops, th * 1.4)) }));
      html += this.legendBands("Aurora", this.tr("chance", "peluang"), rows);
    }
    return html;
  }

  // A key of flat bands, top to bottom, each with its name (and range) beside it.
  legendBands(title, unit, rows, note = "") {
    return this.legendCells(title, unit, [...rows].reverse().map((x) => ({ bg: x.colour, name: x.name, range: x.range })), note);
  }

  // Whether this run's UTCI comes from corrected inputs (pipeline/utci_correction.py), read from the manifest,
  // so the text never claims a correction an older run does not carry.
  utciCorrNote() {
    const c = this.manifest && this.manifest.utci_correction;
    if (!c) return this.tr("Raw forecast values, without the correction for known forecast errors.", "Nilai prakiraan mentah, tanpa koreksi untuk kesalahan prakiraan yang sudah diketahui.");
    return this.tr(
      "Corrected for known forecast errors: over land in Indonesia, mainland Southeast Asia and northern Australia, the air temperature, humidity and wind are adjusted by time of day to match weather stations; everywhere, " +
      (c.tmrt_shade ? "the radiant heat in sun and in shade is adjusted to match the ERA5-HEAT method" : "the sun's radiant heat is adjusted to match the ERA5-HEAT reference") +
      ". Checked on six days not used to fit it. A guide, not a measurement.",
      "Dikoreksi untuk kesalahan prakiraan yang sudah diketahui: di daratan Indonesia, daratan Asia Tenggara dan Australia utara, suhu udara, kelembapan dan angin disesuaikan menurut waktu harinya agar sesuai dengan stasiun cuaca; di semua tempat, " +
      (c.tmrt_shade ? "panas radiasi di bawah sinar matahari dan di tempat teduh disesuaikan agar sesuai dengan metode ERA5-HEAT" : "panas radiasi matahari disesuaikan agar sesuai dengan acuan ERA5-HEAT") +
      ". Diperiksa pada enam hari yang tidak dipakai untuk menyesuaikannya. Ini panduan, bukan pengukuran.");
  }

  paperHref(id) {
    return `/${this.hikeLang === "id" ? "id" : "en"}/analysis/${PRESETS[id].paper}/`;
  }

  // The button's face: a page icon, the words, and an arrow that moves on hover.
  paperFace(text) {
    return `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 1.5h5.5L13 5v9.5H4zM9.5 1.5V5H13M6 8h5M6 11h5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/></svg><span>${text}</span><b aria-hidden="true">→</b>`;
  }

  // A link from a preset's panel to its analysis page, in a new tab so the map stays as it is.
  paperLinkHTML(id) {
    return `<p class="paperfoot"><a class="paper" href="${this.paperHref(id)}" target="_blank" rel="noopener">${this.paperFace(this.tr("How it works", "Cara kerjanya"))}</a></p>`;
  }

  explainHTML() {
    const preset = this.preset && PRESETS[this.preset];
    if (!preset || !preset.explain) return "";
    const src = this.hikeLang === "id" && preset.explainID ? preset.explainID : preset.explain;
    let html = src.map((n) =>
      `<p>${escapeHTML(n.replace("{interval}", this.contourIntervalText()).replace("{auroraH}", ASTRO.auroraWindowH).replace("{kp}", this.kpText()).replace("{ptypeNote}", this.ptypeNote()).replace("{utciCorr}", this.utciCorrNote()))}</p>`).join("");
    if (preset.keys) html += preset.keys.map((k) =>
      `<div class="ekey"><div class="etitle">${escapeHTML(this.tr(k.title, k.titleID))}</div>` +
      k.rows.filter((r2) => !r2.toggle || this.toggleOn(r2.toggle)).map((r2) =>
        `<div class="row"><i class="sw${r2.pattern ? " " + r2.pattern : ""}${r2.icon ? " " + r2.icon : ""}"${r2.swatch ? ` style="background:rgb(${r2.swatch.join(",")})"` : ""}></i>${escapeHTML(this.tr(r2.text, r2.textID))}</div>`).join("") +
      `</div>`).join("");
    return html;
  }

  showExplain() {
    const btn = document.querySelector("#legend .info");
    let pop = document.getElementById("explain-pop");
    if (!btn) return;
    if (!pop) { pop = document.createElement("div"); pop.id = "explain-pop"; pop.setAttribute("role", "tooltip"); document.body.appendChild(pop); }
    pop.innerHTML = this.explainHTML();
    pop.hidden = false;
    this.explainShown = true;
    const r = btn.getBoundingClientRect();
    // Above the (i), since the keys sit along the bottom edge. It never covers the (i): a long text scrolls.
    pop.style.right = "auto"; pop.style.top = "auto";
    pop.style.left = `${Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8))}px`;
    pop.style.maxHeight = `${Math.max(120, r.top - 16)}px`;
    pop.style.bottom = `${innerHeight - r.top + 8}px`;
    pop.scrollTop = 0;
  }

  hideExplain() {
    const pop = document.getElementById("explain-pop");
    if (pop) pop.hidden = true;
    this.explainShown = false;
  }

  // A key made of one block per class (UTCI heat-stress classes): the hottest at
  // the top, the colour the map shows for that class, the class name and its range.
  legendClasses(title, unit, r) {
    const over = (c) => {                       // the map colour over a white map
      const a = c[3] / 255 * r.opacity;
      return `rgb(${c.slice(0, 3).map((v) => Math.round(255 + (v - 255) * a)).join(",")})`;
    };
    const colourAt = (v) => { let c = r.stops[0][1]; for (const [sv, sc] of r.stops) if (v >= sv) c = sc; return c; };
    const edges = this.hikeLang === "id" && r.marksID ? r.marksID : r.marks;            // [[26,"Moderate"],...] lower edges, rising
    // the distinct colours inside a class, coolest first; a two-tone class is drawn as a split swatch
    const tones = (lo, hi) => {
      const out = [over(colourAt(lo + 0.05))];
      for (const [sv, sc] of r.stops) if (sv > lo && sv < hi) { const c = over(sc); if (c !== out[out.length - 1]) out.push(c); }
      return out;
    };
    // one hard-edged step per band, light (cooler) on the left to dark (hotter) on the right
    const swatch = (t) => (t.length > 1
      ? `linear-gradient(to right, ${t.map((c, n) => `${c} ${(100 * n / t.length).toFixed(1)}% ${(100 * (n + 1) / t.length).toFixed(1)}%`).join(", ")})`
      : t[0]);
    const rows = edges.map(([lo, name], i) => ({
      name, range: i === edges.length - 1 ? `${lo}+` : `${lo}–${edges[i + 1][0]}`,
      colour: swatch(tones(lo, i === edges.length - 1 ? r.display[1] : edges[i + 1][0])),
    })).reverse();
    rows.push({ name: this.hikeLang === "id" && r.marksBelowID ? r.marksBelowID : r.marksBelow, range: `<${edges[0][0]}`, colour: "rgb(255,255,255)" });
    // One thin bar of flat bands (hottest on top), equal heights, each band's name and
    // range beside it, centred on the band.
    return this.legendCells(title, unit, [...rows].reverse().map((x) => ({ bg: x.colour, name: x.name, range: x.range })));
  }

  // One-line class key: the name, then one bar of flat cells, each with its range written inside it (or its name, when the
  // classes have no ranges) and its full name in the hover text, then the unit in the bar's end segment.
  legendCells(title, unit, cells, note = "") {
    const ranged = cells.some((c) => c.range);
    const two = ranged && cells.every((c) => c.name && c.range);    // each cell shows its name over its range
    const ink = (bg) => {
      const m = /rgba?\(([^)]+)\)/.exec(bg || "");
      if (!m) return "";
      const c = m[1].split(",").map(Number);
      return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255 > 0.55 ? " dark" : "";
    };
    return `<div class="col inl cells">` +
      `<div class="title"><span>${escapeHTML(title)}</span></div>` +
      `<div class="body"><div class="bar"><div class="ramp segs${ranged ? (two ? " two" : "") : " named"}">` +
      cells.map((c) => {
        const tip = c.range ? `${c.name} (${c.range}${unit ? ` ${unit}` : ""})` : c.name;
        return `<i class="seg${c.ink || ink(c.bg)}" style="background:${c.bg}" title="${escapeHTML(tip)}" aria-label="${escapeHTML(tip)}">${two ? `<b>${escapeHTML(c.name)}</b>` : ""}<span>${escapeHTML(c.range || c.name)}</span></i>`;
      }).join("") +
      `</div>${unit ? `<span class="unit">${escapeHTML(unit)}</span>` : ""}</div></div>` +
      (note ? `<div class="note">${escapeHTML(note)}</div>` : "") + `</div>`;
  }

  // One-line keys: a value that would touch the one before it (or the last one) is hidden; the ends always show.
  fitKeyLabels() {
    for (const row of document.querySelectorAll("#legend .col.inl .ticks")) {
      const spans = [...row.children];
      spans.forEach((sp) => { sp.style.visibility = ""; });
      if (spans.length < 3) continue;
      const end = spans[spans.length - 1].getBoundingClientRect();
      let prev = spans[0].getBoundingClientRect();
      for (const sp of spans.slice(1, -1)) {
        const r = sp.getBoundingClientRect();
        if (r.left < prev.right + 4 || r.right > end.left - 4) sp.style.visibility = "hidden";
        else prev = r;
      }
    }
  }

  // One vertical key: low values at the bottom, high at the top. `ticks` are
  // {v, p} with p in 0..1 along the bar.
  legendColumn(title, unit, gradient, ticks, note = "", named = false) {
    const last = ticks.length - 1;
    if (!named) {
      // One line: the name, then the bar with its values written inside it and the unit after the last value.
      // Each value is dark or light by the colour under it (the bar is drawn over the page's dark blue).
      const stops = [...gradient.matchAll(/rgba?\(([^)]+)\)\s+([\d.]+)%/g)].map((m) => {
        const c = m[1].split(",").map(Number);
        return [Number(m[2]) / 100, c[0], c[1], c[2], c.length > 3 ? c[3] : 1];
      });
      const ink = (q) => {
        if (!stops.length) return "";
        let k = 0; while (k < stops.length - 2 && stops[k + 1][0] < q) k++;
        const a = stops[k], b = stops[Math.min(k + 1, stops.length - 1)];
        const f = b[0] > a[0] ? Math.min(1, Math.max(0, (q - a[0]) / (b[0] - a[0]))) : 0;
        const mix = [1, 2, 3, 4].map((i) => a[i] + (b[i] - a[i]) * f);
        const bg = [11, 16, 32].map((v, i) => v + (mix[i] - v) * mix[3]);
        const lum = (0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2]) / 255;
        return lum > 0.55 ? " dark" : "";
      };
      return `<div class="col inl">` +
        `<div class="title"><span>${escapeHTML(title)}</span></div>` +
        `<div class="body"><div class="bar"><div class="ramp" style="background-image:linear-gradient(to right, ${gradient})"><div class="ticks">` +
        ticks.map((t, i) =>
          `<span class="${i === 0 ? "first" : i === last ? "last" : ""}${ink(i === 0 ? Math.max(t.p, 0.03) : i === last ? Math.min(t.p, 0.97) : t.p)}" ` +
          `style="left:${(t.p * 100).toFixed(1)}%">${escapeHTML(String(t.text || t.v))}</span>`).join("") +
        `</div></div>${unit ? `<span class="unit">${escapeHTML(unit)}</span>` : ""}</div></div>` +
        (note ? `<div class="note">${escapeHTML(note)}</div>` : "") + `</div>`;
    }
    return `<div class="col">` +
      `<div class="title"><span>${escapeHTML(title)}</span><span>${escapeHTML(unit)}</span></div>` +
      `<div class="body"><div class="bar" style="background-image:linear-gradient(to right, ${gradient})">` +
      (named ? ticks.map((t) => `<i class="mk" style="left:${(t.p * 100).toFixed(1)}%"></i>`).join("") : "") + `</div>` +
      `<div class="ticks${named ? " named" : ""}">` + ticks.map((t, i) =>
        `<span class="${named ? (i % 2 ? "r2" : "") + (i === last ? " last" : "") : i === 0 ? "first" : i === last ? "last" : ""}" ` +
        `style="left:${(t.p * 100).toFixed(1)}%">${escapeHTML(String(t.text || t.v))}</span>`).join("") + `</div></div>` +
      (note ? `<div class="note">${escapeHTML(note)}</div>` : "") + `</div>`;
  }

  // Satellite key, drawn from the colour table the pipeline coloured the image
  // with (it travels in sat/manifest.json), so key and image cannot disagree.
  // How old the newest satellite frame is, so an old frame is never read as live.
  satAgeText(t) {
    const newest = (this.satManifest.frames || []).map((f) => new Date(f.t).getTime()).filter(Number.isFinite).sort((a, b) => b - a)[0];
    if (!newest) return "";
    const mins = Math.max(0, Math.round((Date.now() - newest) / 60e3));
    const ago = mins < 90 ? `${mins} min` : `${Math.round(mins / 60)} h`;
    return `newest frame ${ago} ago${mins > 120 ? " (not live)" : ""}`;
  }

  satLegendHTML() {
    const m = this.satManifest;
    const lo = m.colormap[0][0], hi = m.colormap[m.colormap.length - 1][0];
    const at = (v) => (v - lo) / (hi - lo);
    const gradient = m.colormap.map(([v, c]) => `rgb(${c[0]},${c[1]},${c[2]}) ${(at(v) * 100).toFixed(1)}%`).join(", ");
    const t = this.satFrame ? new Date(this.satFrame.t) : null;
    const fmt = (u) => { const p = tzParts(t, u, this.hikeLang); return `${p.hm} ${p.label}`; };
    const note = !t ? "No satellite image for this time"
      : `Observed ${fmt(this.useUTC)} (${fmt(!this.useUTC)}), ${this.satAgeText(t)}`;
    return this.legendColumn(m.label, m.unit, gradient,
      m.legend_ticks.map((v) => ({ v, p: at(v) })), note);
  }

  // A second key beside the main one while the radar overlay is on. Separate
  // block, not a sixth RAMPS entry: radar is a toggle over whatever parameter
  // is selected, not one of the five fields.
  radarLegendHTML() {
    const rr = RADAR_RAMP;
    const lo = rr.ticks[0], hi = rr.ticks[rr.ticks.length - 1];
    const at = (v) => (v - lo) / (hi - lo);
    const gradient = rr.stops.map(([v, c]) =>
      `rgba(${c[0]},${c[1]},${c[2]},${(c[3] / 255).toFixed(3)}) ${(at(v) * 100).toFixed(1)}%`
    ).join(", ");
    return this.legendColumn("Radar", rr.unitLabel, gradient,
      rr.ticks.map((v) => ({ v, p: at(v) })), "Synthetic placeholder for a few cities, not from BMKG.");
  }

  // Latitude/longitude grid on a canvas laid over the map. Spacing is chosen
  // from the zoom so lines stay about 90px apart, and it is redrawn on every
  // move, so it stays "dynamic" as you pan and zoom.
  // Latitude and longitude lines for the globe, as map layers. Spacing follows
  // the zoom like the flat grid; the data is rebuilt only when that spacing or
  // the base colour changes, so calling this on every move is cheap.
  syncGlobeGrid() {
    const m = this.map;
    // Wait for the weather layer: layers added before it would sit underneath it.
    if (!m || !m.getStyle() || !m.getLayer("weather")) return;
    const show = this.globeOn && this.gridOn;
    const has = !!m.getLayer("globe-grid");
    if (!show) {
      if (has) m.setLayoutProperty("globe-grid", "visibility", "none");
      return;
    }
    const lb = this.lightBase();
    const arcPx = 112 * Math.pow(2, m.getZoom()) * Math.PI / 360;   // pixels per degree at the centre of the globe
    const STEPS = [1, 2, 5, 10, 15, 30, 45, 90];
    const step = STEPS.find((v) => v * arcPx >= 70) || 90;
    this.globeGridStep = step;   // the canvas labels (drawGlobeLabels) use the same spacing
    const key = `${step}|${lb}`;
    if (has && this.globeGridKey === key) {
      if (m.getLayoutProperty("globe-grid", "visibility") !== "visible") m.setLayoutProperty("globe-grid", "visibility", "visible");
      return;
    }
    const num = (v) => String(+v.toFixed(2));
    const feats = [];
    for (let lng = -180; lng < 180; lng += step) {
      const a = Math.abs(lng);
      feats.push({ type: "Feature", properties: { t: `${num(a)}°${a === 0 || a === 180 ? "" : lng < 0 ? "W" : "E"}` },
        geometry: { type: "LineString", coordinates: Array.from({ length: 17 }, (_, i) => [lng, -80 + i * 10]) } });
    }
    for (let lat = Math.ceil(-80 / step) * step; lat <= 80; lat += step) {
      feats.push({ type: "Feature", properties: { t: `${num(Math.abs(lat))}°${lat === 0 ? "" : lat < 0 ? "S" : "N"}` },
        geometry: { type: "LineString", coordinates: Array.from({ length: 37 }, (_, i) => [-180 + i * 10, lat]) } });
    }
    const data = { type: "FeatureCollection", features: feats };
    const line = lb ? "rgba(0,0,0,0.32)" : "rgba(255,255,255,0.38)";
    if (!has) {
      m.addSource("globe-grid", { type: "geojson", data });
      m.addLayer({ id: "globe-grid", type: "line", source: "globe-grid", paint: { "line-color": line, "line-width": 1.2 } });
    } else {
      m.getSource("globe-grid").setData(data);
      m.setPaintProperty("globe-grid", "line-color", line);
      m.setLayoutProperty("globe-grid", "visibility", "visible");
    }
    this.globeGridKey = key;
  }

  // Degree labels for the globe grid, kept to the borders like the flat map's:
  // longitudes along the top, latitudes down the left. Where a line meets the
  // screen edge the label sits there; where the whole globe is in view (so the
  // line ends at the globe's own edge) it sits just inside that edge. Never in
  // the middle of the field. Labels that would overlap are dropped.
  drawGlobeLabels(w, h, labelTop, halo, num) {
    const map = this.map, step = this.globeGridStep || 30;
    const c = map.getCenter(), p0 = c.lat * Math.PI / 180, l0 = c.lng * Math.PI / 180;
    // On the near side of the planet (a little inside the horizon).
    const vis = (lng, lat) => {
      const p = lat * Math.PI / 180, l = lng * Math.PI / 180;
      return Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l - l0) > 0.05;
    };
    const sample = (at) => at.map(([lng, lat]) => { const q = map.project([lng, lat]); return { x: q.x, y: q.y, v: vis(lng, lat) }; });
    const taken = [];
    const free = (x, y, text, align) => {
      const tw = text.length * 6.6 + 6;
      const x0 = align === "center" ? x - tw / 2 : x, box = [x0, y - 8, x0 + tw, y + 8];
      if (taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) return false;
      taken.push(box); return true;
    };
    const yMax = h - 70;
    for (let lng = -180; lng < 180; lng += step) {
      const a = Math.abs(lng);
      const text = `${num(a)}°${a === 0 || a === 180 ? "" : lng < 0 ? "W" : "E"}`;
      const pts = sample(Array.from({ length: 79 }, (_, i) => [lng, -78 + i * 2]));
      let pos = null;
      for (let i = 1; i < pts.length && !pos; i++) {   // where it crosses the top strip
        const p = pts[i - 1], q = pts[i];
        if (p.v && q.v && (p.y - labelTop) * (q.y - labelTop) <= 0 && p.y !== q.y) {
          const x = p.x + (q.x - p.x) * (labelTop - p.y) / (q.y - p.y);
          if (x > 24 && x < w - 24) pos = [x, labelTop];
        }
      }
      if (!pos) {                                       // else just inside the globe's own top edge
        let top = null;
        for (const p of pts) if (p.v && p.x > 24 && p.x < w - 24 && p.y > labelTop && p.y < yMax && (!top || p.y < top.y)) top = p;
        if (top) pos = [top.x, top.y + 10];
      }
      if (pos && free(pos[0], pos[1], text, "center")) halo(text, pos[0], pos[1], "center");
    }
    for (let lat = Math.ceil(-80 / step) * step; lat <= 80; lat += step) {
      const text = `${num(Math.abs(lat))}°${lat === 0 ? "" : lat < 0 ? "S" : "N"}`;
      const pts = sample(Array.from({ length: 121 }, (_, i) => [-180 + i * 3, lat]));
      let pos = null;
      for (let i = 1; i < pts.length && !pos; i++) {   // where it crosses the left edge
        const p = pts[i - 1], q = pts[i];
        if (p.v && q.v && (p.x - 8) * (q.x - 8) <= 0 && p.x !== q.x) {
          const y = p.y + (q.y - p.y) * (8 - p.x) / (q.x - p.x);
          if (y > labelTop + 20 && y < yMax) pos = [8, y - 8];
        }
      }
      if (!pos) {                                       // else just inside the globe's own left edge
        let left = null;
        for (const p of pts) if (p.v && p.x > 8 && p.y > labelTop + 20 && p.y < yMax && (!left || p.x < left.x)) left = p;
        if (left) pos = [left.x + 8, left.y - 8];
      }
      if (pos && free(pos[0], pos[1], text, "left")) halo(text, pos[0], pos[1], "left");
    }
  }

  drawGrid() {
    const cv = document.getElementById("grid");
    const map = this.map;
    if (!cv || !map) return;
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    }
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    // The canvas graticule is flat, so on the globe the grid is drawn by MapLibre
    // itself (line and label layers), which follows the sphere.
    this.syncGlobeGrid();
    if (!this.gridOn) return;

    const pxPerDeg = 512 * Math.pow(2, map.getZoom()) / 360;
    const STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 45, 90];
    const step = STEPS.find((s) => s * pxPerDeg >= 90) || 90;
    const num = (v) => String(+v.toFixed(2));
    const b = map.getBounds();
    const south = Math.max(-85, b.getSouth()), north = Math.min(85, b.getNorth());
    // Keep the longitude labels clear of the layer panel, which grows to two
    // rows on a narrow screen.
    const labelTop = document.getElementById("chrome").getBoundingClientRect().bottom + 10;

    // Kept quiet on purpose: the grid is a reference, and the weather and the
    // coastline are what the eye should land on.
    const lb = this.lightBase();
    const GRID_LINE = lb ? "rgba(0,0,0,0.13)" : "rgba(255,255,255,0.11)";
    ctx.lineWidth = 1;
    ctx.strokeStyle = GRID_LINE;
    ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
    ctx.textBaseline = "middle";
    const halo = (text, x, y, align) => {
      ctx.textAlign = align;
      ctx.lineWidth = 3; ctx.strokeStyle = lb ? "rgba(255,255,255,0.85)" : "rgba(8,12,24,0.7)"; ctx.strokeText(text, x, y);
      ctx.fillStyle = lb ? "rgba(25,32,50,0.8)" : "rgba(225,232,248,0.72)"; ctx.fillText(text, x, y);
      ctx.lineWidth = 1; ctx.strokeStyle = GRID_LINE;
    };

    if (this.globeOn) { this.drawGlobeLabels(w, h, labelTop, halo, num); return; }

    const k0 = Math.ceil(b.getWest() / step), k1 = Math.floor(b.getEast() / step);
    for (let k = k0; k <= k1 && k - k0 < 400; k++) {
      const lng = k * step;
      const x = Math.round(map.project([lng, 0]).x) + 0.5;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
      const wrapped = ((((lng + 180) % 360) + 360) % 360) - 180;
      const abs = Math.abs(wrapped);
      const hemi = abs === 0 || abs === 180 ? "" : wrapped < 0 ? "W" : "E";
      if (x > 24 && x < w - 24) halo(`${num(abs)}°${hemi}`, x, labelTop, "center");
    }
    const j0 = Math.ceil(south / step), j1 = Math.floor(north / step);
    for (let j = j0; j <= j1 && j - j0 < 400; j++) {
      const lat = j * step;
      const y = Math.round(map.project([0, lat]).y) + 0.5;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      const hemi = lat === 0 ? "" : lat < 0 ? "S" : "N";
      if (y > labelTop + 20 && y < h - 70) halo(`${num(Math.abs(lat))}°${hemi}`, 8, y - 8, "left");
    }
  }

  tick() {
    if (!this.playing) return;
    let p = this.pos + (this.axisMjo ? 0.03 : 0.08);
    if (p > this.axis.length - 1) p = 0;
    // Hold the slider where it is until the next picture has arrived, then
    // carry on; a short look-ahead keeps slow connections from stalling often.
    const play = document.getElementById("play");
    if (!this.readyAt(p)) {
      play.dataset.wait = "1";
    } else {
      delete play.dataset.wait;
      for (let k = 1; k <= 3; k++) this.readyAt(Math.min(this.axis.length - 1, Math.round(p) + k));
      this.setPos(p);
      this.onTimeChange();
    }
    requestAnimationFrame(() => this.tick());
  }

  // --- the time axis ------------------------------------------------------
  // forecast-step index (fractional) for a clock time, by the manifest's steps
  siAt(date) {
    const hours = (date.getTime() - this.runStart.getTime()) / 3600e3;
    const st = this.steps, last = st.length - 1;
    if (hours <= st[0]) return 0;
    if (hours >= st[last]) return last;
    let k = 0;
    while (st[k + 1] <= hours) k++;
    return k + (hours - st[k]) / (st[k + 1] - st[k]);
  }

  // Entries {kind, t, si, frame?}. Without satellite: the forecast steps, as
  // always. With it: the satellite frames (observed, past), then only the
  // forecast steps that come after the newest frame, so the slider reads as one
  // timeline "last few hours as observed, then what is forecast". Forecast
  // hours older than the window are left out while the satellite is on.
  // In the Equatorial waves preset the time bar is the day picker of the OLR monitor: one entry for each day the
  // monitor has (observed days, then forecast days when the pipeline has them), not the forecast steps, which the map ignores there.
  mjoTime() {
    return !!(this.mjoOn && this.mjoLoaded && this.mjoManifest && this.preset && PRESETS[this.preset].observed === "mjo");
  }

  // Switch the bar between forecast steps and OLR days when the preset, or the OLR data, comes or goes.
  refreshAxis() {
    const mj = this.mjoTime();
    if (mj === !!this.axisMjo || !this.axis) return;
    this.axisMjo = mj;
    if (mj) this.stepSaved = this.stepIndex;
    this.axis = this.buildAxis();
    document.getElementById("slider").max = String(this.axis.length - 1);
    document.body.classList.toggle("mjo-time", mj);
    document.getElementById("slider").setAttribute("aria-label", this.tr(mj ? "Day shown on the map" : "Forecast time", mj ? "Hari yang ditampilkan di peta" : "Waktu prakiraan"));
    let target = 0;
    if (mj) target = this.mjoDay;
    else {
      let best = Infinity;
      this.axis.forEach((e, i) => { const d = Math.abs(e.si - (this.stepSaved ?? this.stepIndex)); if (d < best) { best = d; target = i; } });
    }
    this.buildTicks();
    this.setPos(target);
    this.onTimeChange();
  }

  // What the day is: observed, provisional or forecast, for the bar's stamp and the tooltip.
  mjoDayNote(i) {
    const m = this.mjoManifest, n = m.days.length, w = m.waves, day = m.days[i];
    const prov = w ? w.order.filter((k) => this.waveOn[k] && i >= n - (w.provisional_days[k] || 0)) : [];
    return day.forecast ? (prov.length ? this.tr("forecast, least reliable", "prakiraan, paling tidak dapat diandalkan") : this.tr("forecast", "prakiraan"))
      : prov.length ? this.tr(`${prov.map((k) => WAVE_SHORT[k]).join(", ")} provisional`, `${prov.map((k) => WAVE_SHORT[k]).join(", ")} sementara`)
      : (!m.forecast_days && i >= n - 2) ? this.tr("provisional", "sementara") : this.tr("observed", "teramati");
  }

  paintMjoStamp() {
    const m = this.mjoManifest, i = this.mjoDay, day = m.days[i], note = this.mjoDayNote(i);
    const stampEl = document.getElementById("stamp");
    stampEl.innerHTML = `<span>${this.mjoDateLabel(day.date)}</span><span class="${note === this.tr("observed", "teramati") ? "obs" : ""}">${note}</span>`;
    stampEl.title = this.tr(`OLR anomaly for ${this.mjoDateLabel(day.date)} · ${note}`, `Anomali OLR untuk ${this.mjoDateLabel(day.date)} · ${note}`);
  }

  buildAxis() {
    if (this.mjoTime()) {
      const si = this.stepSaved ?? this.stepIndex;
      return this.mjoManifest.days.map((day) => ({ kind: "mjo", day, si, t: new Date(`${day.date}T00:00:00Z`) }));
    }
    const fc = this.steps.map((h, i) => ({ kind: "fc", si: i, t: this.validAt(i) }));
    if (!(this.satOn && this.satLoaded && this.satManifest)) return fc;
    const maxT = this.validAt(this.steps.length - 1).getTime();
    const sat = this.satManifest.frames
      .filter((f) => f.bounds && !this.satBad.has(f.image))
      .map((f) => { const t = new Date(f.t); return { kind: "sat", frame: f, t, si: this.siAt(t) }; })
      .filter((e) => !isNaN(e.t) && e.t.getTime() >= this.runStart.getTime() && e.t.getTime() <= maxT)
      .sort((a, b) => a.t - b.t);
    if (!sat.length) return fc;
    const after = sat[sat.length - 1].t.getTime() + 15 * 60e3;
    return sat.concat(fc.filter((e) => e.t.getTime() > after));
  }

  setPos(p) {
    const n = this.axis.length;
    p = Math.max(0, Math.min(n - 1, p));
    this.pos = p;
    const i = Math.floor(p), j = Math.min(i + 1, n - 1);
    this.stepIndex = this.axis[i].si + (this.axis[j].si - this.axis[i].si) * (p - i);
    document.getElementById("slider").value = String(Math.round(p));
  }

  // Rebuild after the satellite is switched, loaded, refreshed or loses a frame.
  // Keeps the same clock time (nearest entry) unless told to jump to the newest
  // satellite frame, which is what you want on switching it on.
  rebuildAxis({ toLatestSat = false } = {}) {
    if (this.axisMjo) return;         // the bar shows OLR days: satellite frames are not on it
    const cur = this.axis && this.axis[Math.round(this.pos)];
    const when = cur ? cur.t.getTime() : this.validAt(Math.round(this.stepIndex)).getTime();
    this.axis = this.buildAxis();
    document.getElementById("slider").max = String(this.axis.length - 1);
    let target = 0, best = Infinity;
    this.axis.forEach((e, i) => { const d = Math.abs(e.t.getTime() - when); if (d < best) { best = d; target = i; } });
    if (toLatestSat) {
      for (let i = this.axis.length - 1; i >= 0; i--) if (this.axis[i].kind === "sat") { target = i; break; }
    }
    this.buildTicks();
    this.setPos(target);
    this.onTimeChange();
  }

  // A tick for every entry of the axis (satellite ones in blue), taller at
  // 12:00 and 00:00 UTC, and a date label at each 00:00 UTC plus the first
  // entry. Labels are dropped, not squeezed, when there is no room (see
  // layoutTickLabels); every label is also a button that jumps to that time.
  buildTicks() {
    const box = document.getElementById("ticks");
    const n = this.axis.length;
    box.textContent = "";
    this.tickLabels = [];
    const frac = (i) => (n > 1 ? i / (n - 1) : 0);
    const utc = this.useUTC;
    const two = (v) => String(v).padStart(2, "0");
    let prevDay = null;
    if (this.axisMjo) {
      // One tick for every day, forecast days fainter; a date label each week, counted back from the newest observed day.
      const m = this.mjoManifest, lastObs = this.mjoLastObserved(m);
      for (let i = 0; i < n; i++) {
        const day = m.days[i], t = document.createElement("i");
        t.className = day.forecast ? "fcd" : (lastObs - i) % 7 === 0 ? "day" : "";
        t.style.left = `${frac(i) * 100}%`;
        box.appendChild(t);
        if ((lastObs - i) % 7 === 0 || i === 0) {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = this.mjoDateLabel(day.date).replace(/ \d{4}$/, "");
          b.title = `${this.mjoDateLabel(day.date)} · ${this.mjoDayNote(i)}`;
          b.style.left = `${frac(i) * 100}%`;
          b.onclick = () => { this.setPos(i); this.onTimeChange(); };
          box.appendChild(b);
          this.tickLabels.push({ el: b, x: frac(i) });
        }
      }
      this.layoutTickLabels();
      return;
    }
    for (let i = 0; i < n; i++) {
      const e = this.axis[i], d = e.t, p = tzParts(d, utc, this.hikeLang), hr = p.hr;
      // A "day" tick is the first entry of each calendar day in the chosen zone.
      // In local time midnight may fall between entries (Jakarta midnight is
      // 17:00 UTC), so compare dates rather than testing for hour 0.
      const dayStart = prevDay !== null && p.dayLong !== prevDay;
      prevDay = p.dayLong;
      const t = document.createElement("i");
      if (e.kind === "sat") t.className = "sat";
      else if (dayStart) t.className = "day"; else if (hr === 12) t.className = "half";
      t.style.left = `${frac(i) * 100}%`;
      box.appendChild(t);
      if ((e.kind === "fc" && dayStart) || i === 0) {
        const b = document.createElement("button");
        b.type = "button";
        if (e.kind === "sat") {
          b.className = "sat";
          b.textContent = `Satellite ${p.hm}${utc ? "Z" : ""}`;
        } else {
          b.textContent = p.dayShort + (dayStart && hr === 0 ? "" : ` ${two(hr)}${utc ? "Z" : ":00"}`);
        }
        b.title = `${p.dayLong} ${p.hm} ${p.label}`;
        b.style.left = `${frac(i) * 100}%`;
        b.onclick = () => { this.setPos(i); this.onTimeChange(); };
        box.appendChild(b);
        this.tickLabels.push({ el: b, x: frac(i) });
      }
    }
    this.layoutTickLabels();
    this.placeNow();
  }

  // A marker at the current clock time, if the slider's range reaches it.
  placeNow() {
    const box = document.getElementById("ticks");
    if (this.axisMjo) { const old = box.querySelector("i.now"); if (old) old.remove(); return; }
    let m = box.querySelector("i.now");
    const n = this.axis.length, now = Date.now();
    let x = null;
    for (let i = 0; i < n - 1 && x === null; i++) {
      const a = this.axis[i].t.getTime(), b = this.axis[i + 1].t.getTime();
      if (now >= a && now <= b) x = (i + (b > a ? (now - a) / (b - a) : 0)) / (n - 1);
    }
    if (x === null) { if (m) m.remove(); return; }
    if (!m) { m = document.createElement("i"); m.className = "now"; m.title = "Now"; box.appendChild(m); }
    m.style.left = `${x * 100}%`;
  }

  layoutTickLabels() {
    const box = document.getElementById("ticks");
    const w = box.clientWidth;
    if (!w || !this.tickLabels) return;
    let lastRight = -Infinity;
    for (const { el, x } of this.tickLabels) {
      el.hidden = false;
      const half = el.offsetWidth / 2;
      // Slide edge labels inwards so they stay inside the bar, and keep a label
      // only if it clears the previous one.
      const centre = Math.min(Math.max(x * w, half - 8), w + 8 - half);
      const ok = centre - half >= lastRight + 6;
      el.hidden = !ok;
      if (ok) { el.style.left = `${centre}px`; lastRight = centre + half; }
    }
  }

  onTimeChange() {
    const entry = this.axis[Math.round(this.pos)];
    if (entry.kind === "mjo") {
      const i = Math.round(this.pos);
      if (i !== this.mjoDay) this.selectMjoDay(i);
      this.paintMjoStamp();
      this.paintRunInfo();
      this.writeURL();
      return;
    }
    const d = entry.t;
    // Main line in the chosen zone (browser-local by default); the other zone
    // sits underneath, with its date only when it differs.
    const main = tzParts(d, this.useUTC, this.hikeLang), other = tzParts(d, !this.useUTC, this.hikeLang);
    const hasSat = this.axis.some((e) => e.kind === "sat");
    const stampEl = document.getElementById("stamp");
    stampEl.innerHTML = `<span>${main.day}</span><span class="${entry.kind === "sat" ? "obs" : ""}">${main.hm} ${main.label}</span>`;
    stampEl.title = `${other.day} ${other.hm} ${other.label}` + (hasSat ? ` · ${this.tr(entry.kind === "sat" ? "Satellite observation" : "Forecast", entry.kind === "sat" ? "Pengamatan satelit" : "Prakiraan")}` : "");
    this.applySatelliteTime(entry);
    this.paintRunInfo();
    this.meteoData && (this.meteoUtc === this.useUTC ? this.meteoMark() : (this.meteoUtc = this.useUTC, this.drawMeteo()));
    this.updateNight();
    this.hikeActive() && this.hikeRefreshSoon();
    this.hikeActive() && this.so2Draw();
    // Prefetch the next step, but only once the frame on screen is in: on a slow connection a prefetch that
    // starts first halves the bandwidth of the frame the map is waiting for. (currentFrame asks for the next
    // step itself as soon as the current one has arrived.) For wind the frame on screen is the u/v one first
    // (see shadeFrame).
    const pre = this.fieldSource(this.layer), here = this.steps[Math.floor(this.stepIndex)];
    const first = FIELD_SOURCE[this.layer] === pre ? this.layer : pre;
    if (this.textures.has(`${first}/${here}`)) this.textureFor(pre, Math.floor(this.stepIndex) + 1);
    if (this.contourLabelItem() || this.hazardSpec()) this.scheduleContourLabels();
    this.writeURL();
    this.map && this.map.triggerRepaint();
  }

  // Synoptic overview reads out the rain rate and what is falling, not the pressure its isobars already label.
  readsRain() {
    const p = this.preset && PRESETS[this.preset];
    return !!(p && p.ptypeKey && this.manifest.layers.precip);
  }

  rainReadoutName() { return this.tr("Rain rate", "Laju hujan"); }

  // What is falling at a grid point: the model's ECMWF type code, or where the run has none, its snow share (AIFS) or
  // an estimate from the 2 m temperature, as the map's colours do.
  ptypeName(raw) {
    const name = (k) => this.tr(PTYPE_CLASSES[PTYPE_ROW[k]].name, PTYPE_CLASSES[PTYPE_ROW[k]].nameID);
    const kind = this.ptypeSourceKind();
    if (kind === "model") {
      const code = Math.round(raw);
      if (!code) return name("rain");               // falling with no type code: drawn as rain on the map too
      const c = PTYPE_CLASSES.find((p) => p.codes.includes(code));
      return name(c ? c.key : code === 4 || code === 9 ? "pellets" : "rain");
    }
    const frozen = kind === "sf" ? raw : raw <= 0.5 ? 1 : raw >= 2.5 ? 0 : 0.5;
    return name(frozen >= 0.75 ? "snow" : frozen > 0.25 ? "mix" : "rain");
  }

  rainReadout(lngLat) {
    const el = document.getElementById("readout"), type = document.getElementById("readout-uv");
    const token = this.uvToken = (this.uvToken || 0) + 1;      // shares the second line with the UV reading
    const i = Math.round(this.stepIndex);
    Promise.all([this.valueGrid("precip", i), this.valueGrid(this.typeSource(), i)]).then(([rain, kind]) => {
      if (token !== this.uvToken || !this.readsRain()) return;
      const g = this.manifest.grid;
      const x = ((Math.round(((lngLat.lng + 180) / 360) * g.width) % g.width) + g.width) % g.width;
      const y = Math.max(0, Math.min(g.height - 1, Math.round(((90 - lngLat.lat) / 180) * (g.height - 1))));
      const mm = rain[y * g.width + x], rate = mm * RAMPS.precip.showScale, dry = rate < 0.1;
      const vEl = document.getElementById("readout-value");
      document.getElementById("readout-label").textContent = this.rainReadoutName();
      vEl.textContent = `${dry ? 0 : rate.toFixed(rate < 10 ? 1 : 0)} ${RAMPS.precip.unitLabel}`;
      this.paintReadoutChip(vEl, "precip", dry ? 0 : mm);
      type.textContent = dry ? this.tr("No rain or snow", "Tidak ada hujan atau salju") : this.ptypeName(kind[y * g.width + x]);
      type.hidden = false;
      const dn = this.dayNightText(lngLat.lat, lngLat.lng);
      document.getElementById("readout-pos").textContent = `${lngLat.lat.toFixed(2)}, ${lngLat.lng.toFixed(2)}` + (dn ? ` · ${dn}` : "");
      el.hidden = false;
    }).catch((err) => console.warn(err));
  }

  paintReadoutLabel() {
    this.uvToken = (this.uvToken || 0) + 1;                       // a second line still loading belongs to what was shown before
    document.getElementById("readout-uv").hidden = true;
    if (this.readsRain()) {
      document.getElementById("readout-label").textContent = this.rainReadoutName();
      document.getElementById("readout-value").textContent = "—";
      this.paintReadoutChip(document.getElementById("readout-value"), null, NaN);
      return;
    }
    const source = this.fieldSource(this.layer), spec = this.manifest.layers[source];
    document.getElementById("readout-label").textContent = spec ? this.tr(spec.label, LAYER_NAME_ID[source]) : "";
  }

  readURL() {
    const h = new URLSearchParams(location.hash.slice(1));
    if (h.get("layer") && this.manifest.layers[h.get("layer")] && !this.manifest.layers[h.get("layer")].hidden) this.layer = h.get("layer");
    const pid = h.get("preset");
    if (pid && PRESETS[pid] && this.presetAvailable(pid)) {
      this.preset = pid; this.layer = PRESETS[pid].main;
      if (PRESETS[pid].observed === "mjo") this.mjoOn = true;
    }
    if (h.get("step")) {
      this.stepIndex = Math.max(0, Math.min(this.steps.length - 1, +h.get("step")));
      this.stepFromURL = true;
    } else {
      // First visit: open on the forecast step nearest to now, not on the start of the
      // run, so a run that is hours old (the next one is still being built) still
      // shows the present. Past the end of the run this is its last step.
      this.stepIndex = Math.round(this.siAt(new Date()));
    }
    this.view = h.get("at") ? h.get("at").split(",").map(Number) : null;
    if (h.get("grid") !== null) this.gridOn = h.get("grid") !== "0";
    if (h.get("radar") === "1") this.radarOn = true;
    if (h.get("sat") === "1") this.satOn = true;
    if (h.get("mjo") === "1") this.mjoOn = true;
    if (h.get("waves") !== null) {
      const want = h.get("waves").split(",");
      for (const k of Object.keys(this.waveOn)) this.waveOn[k] = want.includes(k);
    }
    if (h.get("cy") === "0") this.cyclonesOn = false;
    if (h.get("shade") === "waves") this.shadeWaves = true;
    if (h.get("chi") === "0") this.chiOn = false;
    if (h.get("band")) this.hovBand = h.get("band");
    if (h.get("box") !== null) this.boxOn = h.get("box") !== "0";
    else { try { this.boxOn = localStorage.getItem("klimatikal.mjobox") === "1"; } catch { /* ignore */ } }
    if (h.get("labels") !== null) this.labelsOn = h.get("labels") !== "0";
    if (h.get("night") === "1") this.nightOn = true;
    if (h.get("meteo") && this.manifest.points) {
      const [la, lo] = h.get("meteo").split(",").map(Number);
      const name = (h.get("mname") || "").slice(0, 80);
      // a point picked from a place name (mname) opens its panel only; the tool itself is on for the other links
      this.meteoOn = !(name && Number.isFinite(la) && Number.isFinite(lo));
      if (Number.isFinite(la) && Number.isFinite(lo)) this.meteoPt = { lat: la, lon: lo, ...(name ? { name } : {}) };
    }
    if (h.get("globe") !== null) this.globeOn = h.get("globe") !== "0";
    if (h.get("wind") === "0") this.windOn = false;
    if (h.get("storms") === "0") this.tropicalOn = false;
    if (h.get("fronts") === "0") this.frontsOn = false;
    if (h.get("lows") !== null) this.lowsOn = h.get("lows") !== "0";
    if (h.get("shade") === "1") this.shadeOn = true;
    if (h.get("uv") !== null) this.uvOn = h.get("uv") !== "0";
    if (h.get("cape") !== null) this.capeOn = h.get("cape") !== "0";
    if (h.get("rain") === "0") this.rainOn = false;
    if (this.preset === "synoptic" && h.get("ra")) {
      const [la, lo] = h.get("ra").split(",").map(Number);
      if (Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180) this.rainWant = { lat: la, lon: lo };
    }
    if (h.get("so2") === "1") this.so2On = true;
    if (h.get("ens") === "1") this.ensOn = true;
    if (h.get("aurora") === "0") this.auroraOn = false;
    if (h.get("lights") === "0") this.lightsOn = false;
    if (h.get("terrain") === "1") this.terrainOn = true;
    if (h.get("tc") === "1") this.tcOn = true;
    if (this.preset === "hike" && h.get("mt")) this.hikeSel = h.get("mt").slice(0, 60);
    if (this.preset === "heat" && h.get("ha")) {
      const [la, lo] = h.get("ha").split(",").map(Number);
      if (Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180) this.heatWant = { lat: la, lon: lo };
    }
    if (h.get("hl") === "id" || h.get("hl") === "en") this.hikeLang = h.get("hl");
    else { try { const v = localStorage.getItem("klimatikal-hike-lang"); if (v === "id" || v === "en") this.hikeLang = v; } catch { /* default English */ } }
  }

  // The zoom at which the whole globe just fills the viewport. The globe's
  // on-screen diameter is about 112 px * 2^zoom (measured in MapLibre 5.8, which
  // includes its perspective), and the top bar and bottom panels cover part of
  // the height, so only 60% of it counts.
  globeFitZoom() {
    const el = this.map.getContainer();
    const room = Math.min(el.clientWidth, el.clientHeight * 0.6);
    return Math.max(1, Math.log2(0.86 * room / 112));
  }

  setGlobe(on) {
    this.globeOn = on;
    const g = document.getElementById("globe");
    if (g) g.setAttribute("aria-pressed", String(on));
    const m = this.map;
    if (!m) return;
    m.setProjection({ type: on ? "globe" : "mercator" });
    // Zooming out past the whole globe only shrinks it into the dark; keep it
    // filling the screen. (setMinZoom also lifts the current zoom to the floor.)
    m.setMinZoom(on ? Math.min(this.globeFitZoom(), m.getMaxZoom()) : 1);
    m.fire("zoom");   // the +/- buttons only re-check their enabled state on a zoom event
    // Flat map is north-up (the weather layer is not rotatable); the globe
    // is turned by dragging, so allow rotation there.
    if (on) { m.dragRotate.enable(); m.touchZoomRotate.enableRotation(); }
    else {
      m.dragRotate.disable(); m.touchZoomRotate.disableRotation();
      m.easeTo({ bearing: 0, pitch: 0, duration: 300 });
    }
    m.triggerRepaint();
    this.drawGrid();
    this.writeURL();
  }

  // ---------------------------------------------------------------------------
  // Meteogram: with the Meteogram tool on, a click on the map picks a point and a
  // panel draws that point's whole forecast (temperature, rain, wind, cloud,
  // pressure). The values come from pts/ tiles written by the pipeline
  // (pipeline/pointseries.py): one small file per 10 x 10 degrees holding every
  // step, so a click costs one file, not every frame of every layer.
  // ---------------------------------------------------------------------------
  setMeteo(on) {
    this.meteoOn = on;
    document.body.classList.toggle("meteo-on", on);
    if (this.meteoBtn) this.meteoBtn.setAttribute("aria-pressed", String(on));
    if (on) { if (this.meteoPt) this.showMeteo(); } else { this.meteoPt = null; this.hideMeteo(); }
    this.writeURL();
  }

  // The panel's own close button: the chart goes, the tool stays on for the next click.
  closeMeteoPanel() {
    this.meteoPt = null;
    this.hideMeteo();
    this.writeURL();
  }

  pickMeteo(lngLat, name) {
    const lon = ((lngLat.lng + 540) % 360) - 180;
    this.meteoPt = { lat: Math.max(-90, Math.min(90, lngLat.lat)), lon, ...(name ? { name } : {}) };
    this.showMeteo();
    this.writeURL();
  }

  // The place name under a screen point: the name labels and the names with values, when shown and the
  // run has point series. Returns { name, lng, lat } of the place itself, so the meteogram is for the place
  // and not for wherever on the label the click landed.
  placeAtPoint(point) {
    const m = this.map;
    if (!m || !this.manifest || !this.manifest.points || !this.labelsOn) return null;
    const layers = ["label-city-values-hot", "label-city-values", ...Array.from({ length: 9 }, (_, k) => `label-city-${k}`)]
      .filter((id) => m.getLayer(id));
    if (!layers.length) return null;
    const r = 8, hits = m.queryRenderedFeatures([[point.x - r, point.y - r], [point.x + r, point.y + r]], { layers });
    const f = hits.find((h) => h.geometry && h.geometry.type === "Point" && h.properties && h.properties.n);
    return f ? { name: f.properties.n, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] } : null;
  }

  // The name of the place at a point (a shared link or a reload has only the coordinates): the bundled
  // places, within about 500 m.
  async placeNameAt(lat, lon) {
    const near = (await this.cityList()).find((c) => Math.abs(c.lat - lat) < 0.005 && Math.abs(c.lng - lon) < 0.005);
    return near ? near.n : null;
  }

  hideMeteo() {
    this.meteoSeq = (this.meteoSeq || 0) + 1;      // a tile still on its way is ignored
    document.getElementById("meteo").hidden = true;
    if (this.meteoMarker) { this.meteoMarker.remove(); this.meteoMarker = null; }
    this.meteoData = null;
  }

  async showMeteo() {
    const pt = this.meteoPt, panel = document.getElementById("meteo");
    if (!pt || !this.manifest.points) return;
    if (this.map) {
      if (!this.meteoMarker) {
        const el = document.createElement("div");
        el.className = "meteo-pin";
        this.meteoMarker = new maplibregl.Marker({ element: el }).setLngLat([pt.lon, pt.lat]).addTo(this.map);
      } else this.meteoMarker.setLngLat([pt.lon, pt.lat]);
    }
    const ns = (v, p, n) => `${Math.abs(v).toFixed(2)}°${v < 0 ? p : n}`;
    const coords = `${ns(pt.lat, "S", "N")} ${ns(pt.lon, "W", "E")}`;
    const title = document.getElementById("meteo-title");
    title.textContent = pt.name || coords;               // the place's name, or the coordinates for a spot on the map
    this.meteoCoords = pt.name ? coords : "";
    if (!pt.name) this.placeNameAt(pt.lat, pt.lon).then((n) => {
      if (n && this.meteoPt === pt) { pt.name = n; this.meteoCoords = coords; title.textContent = n; this.meteoData && this.drawMeteo(); }
    }).catch(() => {});
    const body = document.getElementById("meteo-body");
    panel.hidden = false;
    body.innerHTML = '<p class="meteo-msg">Loading…</p>';
    const seq = this.meteoSeq = (this.meteoSeq || 0) + 1;
    try {
      const [data, ens] = await Promise.all([this.loadMeteoSeries(pt), this.ensSeries(pt).catch(() => null)]);
      if (seq !== this.meteoSeq) return;
      data.ens = ens;
      this.meteoData = data;
      this.drawMeteo();
      this.paintCredit();
    } catch {
      if (seq !== this.meteoSeq) return;
      this.meteoData = null;
      body.innerHTML = '<p class="meteo-msg">No meteogram data for this point.</p>';
    }
  }

  // One point tile, unzipped, cached for the visit (the last dozen).
  async tileBuf(url) {
    this.tileCache = this.tileCache || new Map();
    if (!this.tileCache.has(url)) {
      this.tileCache.set(url, (async () => {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`tile ${res.status}`);
        let buf = await res.arrayBuffer();
        const head = new Uint8Array(buf, 0, 2);
        // On R2 the browser unzips it (Content-Encoding); a plain static server sends the gzip as it is.
        if (head[0] === 0x1f && head[1] === 0x8b) {
          buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
        }
        return buf;
      })());
      if (this.tileCache.size > 12) this.tileCache.delete(this.tileCache.keys().next().value);
    }
    try { return await this.tileCache.get(url); } catch (e) { this.tileCache.delete(url); throw e; }
  }

  // Ensemble rain chances (pipeline/ens_rain.py, published under ens/): used only for the IFS run they were
  // computed from, so a run without them, or a different one, shows no ensemble figures and says so.
  // `ensAny` also accepts a run up to 18 h from the map's: the ensemble runs at 00 and 12 UTC only, and the rain system
  // panel names the run and picks its windows by clock time, so it does not need the two to be the same run.
  async probeEns() {
    this.ens = this.ensAny = null;
    if (MODEL !== "ifs") return;
    try {
      const latest = await this.fetchJSON(`${DATA}/ens/latest.json`);
      const meta = await this.fetchJSON(`${DATA}/ens/${latest.meta}`);
      if (meta.run !== latest.run || !meta.points || !Array.isArray(meta.ends)) return;
      if (Math.abs(runTime(meta.run) - runTime(this.manifest.run)) <= 18 * 3600e3) this.ensAny = meta;
      if (meta.run === this.manifest.run) this.ens = meta;
    } catch { /* not published: no ensemble figures */ }
  }

  // The point's ensemble rain figures: one value per 24 h window, in real units, or null.
  async ensSeries(pt, any = false) {
    await this.ensProbe;
    const E = any ? this.ensAny : this.ens;
    if (!E) return null;
    const P = E.points, n = P.steps.length, TC = P.tile_cells, res = 360 / P.nlon;
    const row = Math.max(0, Math.min(P.nlat - 1, Math.round((90 - pt.lat) / res)));
    const col = ((Math.round((pt.lon + 180) / res) % P.nlon) + P.nlon) % P.nlon;
    const ty = Math.floor(row / TC), tx = Math.floor(col / TC);
    const buf = await this.tileBuf(`${DATA}/ens/runs/${E.run}/${P.path}/${ty}-${tx}.bin`);
    const rows = Math.min(TC, P.nlat - ty * TC), r = row - ty * TC, c = col - tx * TC, block = n * rows * TC;
    const out = { ends: P.steps };
    let k = 0;
    for (const [name, spec] of Object.entries(P.vars)) {
      const raw = new Int16Array(buf, k * block * 2, block);
      let acc = 0;
      out[name] = Array.from({ length: n }, (_, s) => { acc += raw[(s * rows + r) * TC + c]; return acc / spec.scale + spec.offset; });
      k++;
    }
    return out;
  }

  // The tile holding the point, as one series per variable in real units.
  async loadMeteoSeries(pt) {
    const P = this.manifest.points, n = P.steps.length, TC = P.tile_cells;
    const res = 360 / P.nlon;
    const row = Math.max(0, Math.min(P.nlat - 1, Math.round((90 - pt.lat) / res)));
    const col = ((Math.round((pt.lon + 180) / res) % P.nlon) + P.nlon) % P.nlon;
    const ty = Math.floor(row / TC), tx = Math.floor(col / TC);
    const url = `${this.runPrefix}/${P.path}/${ty}-${tx}.bin?v=${this.manifest.revision ?? 0}`;   // versioned like the images: see the note at the layer images
    const buf = await this.tileBuf(url);
    const rows = Math.min(TC, P.nlat - ty * TC), r = row - ty * TC, c = col - tx * TC;
    const block = n * rows * TC;
    const out = { row, col, lat: 90 - row * res, lon: col * res - 180 };
    let k = 0;
    for (const [name, spec] of Object.entries(P.vars)) {
      const raw = new Int16Array(buf, k * block * 2, block);
      const vals = new Array(n);
      let acc = 0;
      for (let s = 0; s < n; s++) {
        acc += raw[(s * rows + r) * TC + c];                 // undo the delta along steps
        vals[s] = acc / spec.scale + spec.offset;
      }
      out[name] = vals; k++;
    }
    out.wind = out.u.map((u, i) => Math.hypot(u, out.v[i]));
    out.bearing = out.u.map((u, i) => (Math.atan2(u, out.v[i]) * 180 / Math.PI + 360) % 360);   // direction it blows towards
    return out;
  }

  meteoTimes() {
    const P = this.manifest.points;
    return P.steps.map((s) => this.runStart.getTime() + s * 3600e3);
  }

  // The whole chart as one SVG, every variable in one plot: temperature (left axis) as a line, rain bars
  // from the bottom (blue axis, right), cloud as a pale area, pressure as a dashed line (purple axis,
  // right), and a strip above with a wind arrow and speed per step. Redrawn when the point, the zone, the
  // run or the window width changes; the time marker and hover readout are updated in place.
  // Heat stress plots only UTCI (sun and shade, left axis, over the class bands) and the UV index (bars from
  // the bottom, right axis). Only when the run's point tiles carry them; older runs get the usual chart.
  heatMeteo(d) {
    const p = this.preset && PRESETS[this.preset];
    return !!(p && p.meteogram === "heat" && d && d.utci && d.utcis && d.uvi);
  }

  drawMeteo() {
    const d = this.meteoData, body = document.getElementById("meteo-body");
    if (!d) return;
    const heat = this.heatMeteo(d);
    const T = this.meteoTimes(), n = T.length, utc = this.useUTC;
    this.meteoUtc = utc;
    const W = Math.max(320, Math.round(body.clientWidth || 800));
    const L = 40, R = heat ? 44 : 84, dayH = 13, strip = heat ? 4 : 26, ph = 70, foot = 14;
    const ens = !heat && this.ensOn && d.ens && this.ens ? d.ens : null;          // the ensemble rain strip, under the main plot
    // The ensemble strip: a label row, a bar row (chance of 10 mm or more in the 24 h window) and a range row (10th to 90th percentile of the 24 h total).
    const enGap = 8, enHead = 12, enBar = 24, enRng = 24, enH = enHead + enBar + enRng;
    const pyTop = dayH + strip, py1 = pyTop + ph, enTop = py1 + foot + enGap, H = ens ? enTop + enH + 2 : py1 + foot;
    const t0 = T[0], t1 = T[n - 1], px = (t) => L + (W - L - R) * (t - t0) / (t1 - t0);
    const lo = (a) => Math.min(...a), hi = (a) => Math.max(...a);
    const tsrc = heat ? [...d.utci, ...d.utcis] : d.t;
    const tmin = Math.floor(lo(tsrc) - 1), tmax = Math.max(Math.ceil(hi(tsrc) + 1), tmin + (heat ? 8 : 4));
    const rmax = Math.max(2, Math.ceil(hi(d.p) * 1.1));
    const pmin = Math.floor(lo(d.msl) - 1), pmax = Math.max(Math.ceil(hi(d.msl) + 1), pmin + 4);
    const uvmax = heat ? Math.max(11, Math.ceil(hi(d.uvi))) : 0;
    const ty = (v) => py1 - ph * (v - tmin) / (tmax - tmin);
    const py = (v) => py1 - ph * (v - pmin) / (pmax - pmin);
    const f = (v) => v.toFixed(1);
    const C = { t: "#ff9f43", p: "#4aa3ff", w: "#7be0b3", c: "#b7c3e0", msl: "#d2a8ff" };
    const svg = [`<svg id="meteo-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Meteogram">`];
    svg.push(`<rect x="${L}" y="${pyTop}" width="${W - L - R}" height="${ph}" class="mg-box"/>`);

    // Day boundaries, found to the half hour in the chosen zone, and the day names above.
    const dayKey = (t) => tzParts(new Date(t), utc, this.hikeLang).day;
    const bounds = [];
    for (let i = 1; i < n; i++) {
      if (dayKey(T[i]) === dayKey(T[i - 1])) continue;
      let t = T[i - 1];
      while (t < T[i] && dayKey(t) === dayKey(T[i - 1])) t += 1800e3;
      bounds.push(t);
    }
    const edges = [t0, ...bounds, t1];
    for (const b of bounds) svg.push(`<line x1="${f(px(b))}" x2="${f(px(b))}" y1="${dayH}" y2="${py1}" class="mg-day"/>`);
    for (let i = 0; i < edges.length - 1; i++) {
      const a = px(edges[i]), b = px(edges[i + 1]);
      if (b - a < 56) continue;
      svg.push(`<text x="${f((a + b) / 2)}" y="10" text-anchor="middle" class="mg-dayl">${escapeHTML(dayKey(edges[i] + 1800e3 < t1 ? edges[i] + 1800e3 : edges[i]))}</text>`);
    }
    // Hour ticks every 6 h (every 12 h when the window is narrow).
    const every = (W - L - R) / ((t1 - t0) / 36e5) * 6 < 22 ? 12 : 6;
    for (let t = Math.ceil(t0 / 18e5) * 18e5; t <= t1; t += 18e5) {
      const hr = tzParts(new Date(t), utc, this.hikeLang);
      if (hr.mn !== 0 || hr.hr % every) continue;
      svg.push(`<line x1="${f(px(t))}" x2="${f(px(t))}" y1="${py1}" y2="${py1 + 3}" stroke="rgba(255,255,255,.35)"/>` +
               `<text x="${f(px(t))}" y="${py1 + 12}" text-anchor="middle" class="mg-hr">${String(hr.hr).padStart(2, "0")}</text>`);
    }

    if (heat) {
      // UTCI class bands behind everything, the UV bars (one colour per WHO class) from the foot, then the two lines.
      const bands = [[26, 32, "251,228,172"], [32, 38, "249,123,43"], [38, 46, "189,33,40"], [46, 99, "122,12,66"]];
      for (const [a, b, rgb] of bands) {
        const y0 = Math.max(pyTop, ty(Math.min(b, tmax))), y1 = Math.min(py1, ty(Math.max(a, tmin)));
        if (y1 > y0) svg.push(`<rect x="${L}" y="${f(y0)}" width="${W - L - R}" height="${f(y1 - y0)}" fill="rgba(${rgb},.16)"/>`);
      }
      for (const c of [26, 32, 38, 46]) if (c > tmin && c < tmax) {
        svg.push(`<line x1="${L}" x2="${W - R}" y1="${f(ty(c))}" y2="${f(ty(c))}" stroke="rgba(255,255,255,.28)" stroke-dasharray="2 3"/>` +
                 `<text x="${W - R + 3}" y="${f(ty(c) + 3)}" class="mg-ax" fill="#9fb0d4">${c}</text>`);
      }
      const uvCol = (v) => (v >= 11 ? "#be3ce6" : v >= 8 ? "#eb2828" : v >= 6 ? "#ff8c14" : v >= 3 ? "#ffd60a" : "#9fb0d4");
      for (let i = 1; i < n; i++) {
        if (d.uvi[i] <= 0.05) continue;
        const a = px(T[i - 1]), b = px(T[i]), h = 0.5 * ph * Math.min(d.uvi[i], uvmax) / uvmax;
        svg.push(`<rect x="${f(a + 0.5)}" y="${f(py1 - h)}" width="${f(Math.max(1, b - a - 1))}" height="${f(h)}" fill="${uvCol(d.uvi[i])}" opacity=".7"/>`);
      }
      svg.push(`<polyline points="${d.utcis.map((v, i) => `${f(px(T[i]))},${f(ty(v))}`).join(" ")}" fill="none" stroke="#6ec1ff" stroke-width="2" stroke-linejoin="round"/>`);
      svg.push(`<polyline points="${d.utci.map((v, i) => `${f(px(T[i]))},${f(ty(v))}`).join(" ")}" fill="none" stroke="#f97b2b" stroke-width="2" stroke-linejoin="round"/>`);
    }
    // Cloud, rain, pressure, temperature: back to front.
    if (!heat) {
    const cl = d.c.map((v, i) => `${f(px(T[i]))},${f(py1 - ph * v / 100)}`);
    svg.push(`<path d="M${f(px(t0))},${py1} L${cl.join(" L")} L${f(px(t1))},${py1}Z" fill="${C.c}" opacity=".22"/>`);
    for (let i = 1; i < n; i++) {
      if (d.p[i] <= 0.005) continue;
      const a = px(T[i - 1]), b = px(T[i]), h = 0.5 * ph * Math.min(d.p[i], rmax) / rmax;
      svg.push(`<rect x="${f(a + 0.5)}" y="${f(py1 - h)}" width="${f(Math.max(1, b - a - 1))}" height="${f(h)}" fill="${C.p}" opacity=".85"/>`);
    }
    svg.push(`<polyline points="${d.msl.map((v, i) => `${f(px(T[i]))},${f(py(v))}`).join(" ")}" fill="none" stroke="${C.msl}" stroke-width="1.3" stroke-dasharray="4 3"/>`);
    svg.push(`<polyline points="${d.t.map((v, i) => `${f(px(T[i]))},${f(ty(v))}`).join(" ")}" fill="none" stroke="${C.t}" stroke-width="2" stroke-linejoin="round"/>`);
    }

    // Wind strip: an arrow pointing where the wind blows, and its speed under it.
    const gapPx = (W - L - R) / (n - 1), skip = Math.max(1, Math.round(30 / gapPx));
    for (let i = 0; i < n && !heat; i += skip) {
      const x = f(px(T[i]));
      svg.push(`<path d="M0,-7 L3.6,3 L0,1 L-3.6,3Z" fill="${C.w}" transform="translate(${x} ${dayH + 10}) rotate(${d.bearing[i].toFixed(0)})"/>` +
               `<text x="${x}" y="${dayH + 26}" text-anchor="middle" class="mg-ax" fill="${C.w}">${Math.round(d.wind[i])}</text>`);
    }

    // Axes: temperature left; rain and pressure right, each in its colour.
    const ax = (x, y, txt, col, anchor) => svg.push(`<text x="${x}" y="${y}" text-anchor="${anchor}" class="mg-ax" fill="${col}">${txt}</text>`);
    ax(L - 4, pyTop + 8, `${tmax}°`, C.t, "end"); ax(L - 4, py1, `${tmin}°`, C.t, "end");
    ax(L - 4, pyTop + ph / 2 + 3, "°C", C.t, "end");
    const xr = W - R + 5;
    if (heat) {
      // UV: 0 at the foot, uvmax at half height (the bars use the lower half)
      ax(xr + 14, py1, "0", "#ffd60a", "start"); ax(xr + 14, py1 - 0.5 * ph + 8, `${uvmax}`, "#ffd60a", "start");
      ax(xr + 14, py1 - 0.25 * ph + 4, "UV", "#ffd60a", "start");
    } else {
    // rain: 0 at the foot, rmax at half height (the bars use the lower half); pressure: its own scale, full height
    ax(xr, py1, "0", C.p, "start"); ax(xr, py1 - 0.5 * ph + 8, `${rmax}`, C.p, "start"); ax(xr, py1 - 0.25 * ph + 4, "mm/3h", C.p, "start");
    ax(xr + 44, pyTop + 8, `${pmax}`, C.msl, "start"); ax(xr + 44, py1, `${pmin}`, C.msl, "start");
    ax(xr + 44, pyTop + ph * 0.5 + 4, "hPa", C.msl, "start");
    ax(L - 4, dayH + 14, "m/s", C.w, "end");
    }

    if (ens) {
      // Ensemble rain, one block per 24 h window (the windows end 24, 48, ... hours after the run starts, so they do not
      // follow calendar days): a bar for the share of the 50 members at or above 10 mm in the window, and under it a line
      // for the 10th to 90th percentile of the window's total with a dot at the median, on one mm scale for all windows.
      const T0 = this.runStart.getTime(), barTop = enTop + enHead, rngTop = barTop + enBar;
      const mmax = [10, 20, 30, 40, 50, 75, 100, 150, 200, 300].find((v) => v >= Math.max(...ens.q90)) || Math.ceil(Math.max(...ens.q90) / 100) * 100;
      const mm = (v) => (v < 10 && v % 1 ? v.toFixed(1) : String(Math.round(v)));
      svg.push(`<rect x="${L}" y="${enTop}" width="${W - L - R}" height="${enH}" class="mg-box"/>`);
      ens.ends.forEach((end, j) => {
        const a = px(Math.max(t0, T0 + (end - this.ens.window_hours) * 3600e3)), b = px(Math.min(t1, T0 + end * 3600e3));
        if (!(b > a)) return;
        const x0 = a + 4, x1 = b - 4, w = x1 - x0, mid = (a + b) / 2, pc = Math.round(ens.p10[j]);
        if (w < 12) return;
        if (b - a >= 80) {
          const e = tzParts(new Date(T0 + end * 3600e3), utc, this.hikeLang);
          svg.push(`<text x="${f(mid)}" y="${enTop + 9}" text-anchor="middle" class="mg-hr">24 h to ${e.dayShort} ${e.hm}</text>`);
        }
        svg.push(`<rect x="${f(x0)}" y="${barTop + 2}" width="${f(w)}" height="${enBar - 4}" rx="2" fill="rgba(255,255,255,.08)"/>`);
        if (pc > 0) svg.push(`<rect x="${f(x0)}" y="${barTop + 2}" width="${f(Math.max(2, w * Math.min(100, ens.p10[j]) / 100))}" height="${enBar - 4}" rx="2" fill="${C.p}" opacity=".9"/>`);
        if (w >= 36) svg.push(`<text x="${f(x0 + 5)}" y="${barTop + enBar / 2 + 4}" class="mg-ax" fill="#fff" style="font-size:12px;font-weight:700">${pc} %</text>`);
        const ry = rngTop + 15, xm = (v) => x0 + w * Math.min(v, mmax) / mmax;
        svg.push(`<line x1="${f(x0)}" x2="${f(x1)}" y1="${ry}" y2="${ry}" stroke="rgba(255,255,255,.15)"/>`);
        svg.push(`<line x1="${f(xm(ens.q10[j]))}" x2="${f(Math.max(xm(ens.q90[j]), xm(ens.q10[j]) + 1))}" y1="${ry}" y2="${ry}" stroke="#9bd0ff" stroke-width="2.5" stroke-linecap="round"/>`);
        svg.push(`<circle cx="${f(xm(ens.q50[j]))}" cy="${ry}" r="2.8" fill="#fff"/>`);
        svg.push(`<text x="${f(mid)}" y="${rngTop + 9}" text-anchor="middle" class="mg-hr">${mm(ens.q10[j])}–${mm(ens.q90[j])} mm</text>`);
        svg.push(`<line x1="${f(b)}" x2="${f(b)}" y1="${enTop}" y2="${enTop + enH}" class="mg-day"/>`);
      });
      ax(L - 4, barTop + 9, "100%", C.p, "end"); ax(L - 4, barTop + enBar - 2, "0", C.p, "end");
      ax(L - 4, rngTop + 18, "mm", "#8e9ab8", "end");
      ax(xr, barTop + 9, "chance of", C.p, "start"); ax(xr, barTop + 19, "≥10 mm / 24 h", C.p, "start");
      ax(xr, rngTop + 9, "24 h total,", "#8e9ab8", "start"); ax(xr, rngTop + 19, `0–${mmax} mm`, "#8e9ab8", "start");
    }
    svg.push(`<line id="mg-now" y1="${dayH}" y2="${ens ? enTop + enH : py1}" class="mg-now" visibility="hidden"/>`);
    svg.push(`<line id="mg-hov" y1="${dayH}" y2="${ens ? enTop + enH : py1}" class="mg-hov" visibility="hidden"/>`);
    svg.push("</svg>");
    body.innerHTML = svg.join("");
    this.meteoGeom = { L, R, W, t0, t1 };
    const el = document.getElementById("meteo-svg");
    const at = (e) => {
      const b = el.getBoundingClientRect(), x = e.clientX - b.left;
      if (x < L || x > W - R) return null;
      const t = t0 + ((x - L) / (W - L - R)) * (t1 - t0);
      let best = 0;
      for (let i = 1; i < n; i++) if (Math.abs(T[i] - t) < Math.abs(T[best] - t)) best = i;
      return best;
    };
    el.addEventListener("mousemove", (e) => this.meteoHover(at(e)));
    el.addEventListener("mouseleave", () => this.meteoHover(null));
    el.addEventListener("click", (e) => { const i = at(e); if (i !== null) this.meteoSeek(T[i]); });
    document.getElementById("meteo-sub").textContent =
      `${this.meteoCoords ? `${this.meteoCoords} · ` : ""}${this.manifest.model_id === "aifs" ? "AIFS" : "IFS"} run ${this.manifest.run} · nearest grid cell ${Math.abs(d.lat).toFixed(2)}°${d.lat < 0 ? "S" : "N"} ${Math.abs(d.lon).toFixed(2)}°${d.lon < 0 ? "W" : "E"}` +
      (heat ? " · UTCI and UV for the whole cell, not height-adjusted" : "") +
      (ens ? " · Ensemble: 50 ECMWF members, one cell" : "");
    const eb = document.getElementById("mg-ens");
    eb.hidden = !(!heat && d.ens && this.ens);
    eb.setAttribute("aria-pressed", String(this.ensOn));
    this.meteoHover(null);
    this.meteoMark();
  }

  // Clicking the chart moves the time slider to the nearest forecast step on the axis.
  meteoSeek(t) {
    let best = -1, bd = Infinity;
    this.axis.forEach((e, i) => { const dd = Math.abs(e.t.getTime() - t); if (e.kind !== "sat" && dd < bd) { bd = dd; best = i; } });
    if (best >= 0) { this.setPos(best); this.onTimeChange(); }
  }

  meteoHover(i) {
    const d = this.meteoData, g = this.meteoGeom;
    if (!d || !g) return;
    const T = this.meteoTimes();
    let k = i;
    const hov = document.getElementById("mg-hov");
    if (k === null) {
      hov.setAttribute("visibility", "hidden");
      const entry = this.axis && this.axis[Math.round(this.pos)];
      const t = entry ? entry.t.getTime() : T[0];
      k = 0;
      for (let s = 1; s < T.length; s++) if (Math.abs(T[s] - t) < Math.abs(T[k] - t)) k = s;
    } else {
      const x = (g.L + (g.W - g.L - g.R) * (T[k] - g.t0) / (g.t1 - g.t0)).toFixed(1);
      hov.setAttribute("x1", x); hov.setAttribute("x2", x); hov.setAttribute("visibility", "visible");
    }
    const p = tzParts(new Date(T[k]), this.useUTC, this.hikeLang);
    const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    const from = (d.bearing[k] + 180) % 360;
    if (this.heatMeteo(d)) {
      document.getElementById("mg-read").innerHTML =
        `<b>${p.day} ${p.hm} ${p.label}</b>` +
        `<span style="color:#f97b2b">sun ${d.utci[k].toFixed(1)} °C</span>` +
        `<span style="color:#6ec1ff">shade ${d.utcis[k].toFixed(1)} °C</span>` +
        `<span style="color:#ffd60a">UV ${d.uvi[k].toFixed(1)}</span>`;
      return;
    }
    let chance = "";
    if (this.ensOn && d.ens && this.ens) {
      const hrs = (T[k] - this.runStart.getTime()) / 3600e3, j = d.ens.ends.findIndex((e) => hrs > e - this.ens.window_hours && hrs <= e);
      if (j >= 0) chance = `<span style="color:#9bd0ff">24 h rain, to +${d.ens.ends[j]} h: ≥1 mm ${Math.round(d.ens.p1[j])}%, ≥10 mm ${Math.round(d.ens.p10[j])}%, ≥50 mm ${Math.round(d.ens.p50[j])}%</span>`;
    }
    document.getElementById("mg-read").innerHTML =
      `<b>${p.day} ${p.hm} ${p.label}</b>` +
      `<span style="color:#ff9f43">${d.t[k].toFixed(1)} °C</span>` +
      `<span style="color:#4aa3ff">rain ${d.p[k].toFixed(1)} mm/3h</span>` +
      `<span style="color:#7be0b3">wind ${d.wind[k].toFixed(1)} m/s from ${dirs[Math.round(from / 45) % 8]}</span>` +
      `<span style="color:#b7c3e0">cloud ${Math.round(d.c[k])}%</span>` +
      `<span style="color:#d2a8ff">${Math.round(d.msl[k])} hPa</span>` + chance;
  }

  // The vertical line for the time the map is showing.
  meteoMark() {
    const g = this.meteoGeom, line = document.getElementById("mg-now");
    if (!g || !line || !this.axis) return;
    const entry = this.axis[Math.round(this.pos)];
    const t = entry ? entry.t.getTime() : NaN;
    if (!(t >= g.t0 && t <= g.t1)) { line.setAttribute("visibility", "hidden"); return; }
    const x = (g.L + (g.W - g.L - g.R) * (t - g.t0) / (g.t1 - g.t0)).toFixed(1);
    line.setAttribute("x1", x); line.setAttribute("x2", x); line.setAttribute("visibility", "visible");
  }

  // Browsers refuse history.replaceState() after 100 calls in 10 s (Chrome) or 30 s (Safari) and throw a
  // SecurityError, which the error reporter caught on 27 December 2026. Dragging the time slider calls this on
  // every input event, so writes are coalesced: at most one every URL_WRITE_MS, and the last state of a burst is
  // always written. flushURL() writes a pending state at once, before anything reads location.href.
  writeURL() {
    if (this.urlTimer) { this.urlDirty = true; return; }
    const since = performance.now() - (this.urlLast ?? -Infinity);
    if (since >= URL_WRITE_MS) { this.writeURLNow(); return; }
    this.urlDirty = true;
    this.urlTimer = setTimeout(() => { this.urlTimer = null; this.flushURL(); }, URL_WRITE_MS - since);
  }

  flushURL() {
    if (this.urlTimer) { clearTimeout(this.urlTimer); this.urlTimer = null; }
    if (this.urlDirty) this.writeURLNow();
  }

  writeURLNow() {
    this.urlDirty = false;
    this.urlLast = performance.now();
    if (!this.map) return;
    const c = this.map.getCenter();
    const at = `${c.lng.toFixed(2)},${c.lat.toFixed(2)},${this.map.getZoom().toFixed(1)}`;
    const h = new URLSearchParams({
      ...(MODEL === "aifs" ? { model: "aifs" } : {}),
      layer: this.layer, ...(this.preset ? { preset: this.preset } : {}), step: String(Math.round(this.stepIndex * 100) / 100), at,
      grid: this.gridOn ? "1" : "0", radar: this.radarOn ? "1" : "0",
      sat: this.satOn ? "1" : "0",
      ...(this.mjoOn ? { mjo: "1" } : {}),
      ...(this.mjoOn && !this.boxVisible() ? { box: "0" } : {}),
      ...(this.mjoOn && Object.values(this.waveOn).some((v) => !v)
        ? { waves: Object.keys(this.waveOn).filter((k) => this.waveOn[k]).join(",") } : {}),
      ...(this.mjoOn && !this.cyclonesOn ? { cy: "0" } : {}),
      ...(this.mjoOn && this.hovBand ? { band: this.hovBand } : {}),
      ...(this.mjoOn && this.shadeWaves ? { shade: "waves" } : {}),
      labels: this.labelsOn ? "1" : "0",
      ...(this.nightOn ? { night: "1" } : {}),
      ...(this.meteoOn || this.meteoPt ? { meteo: this.meteoPt ? `${this.meteoPt.lat.toFixed(3)},${this.meteoPt.lon.toFixed(3)}` : "1" } : {}),
      ...(this.meteoPt && this.meteoPt.name && !this.meteoOn ? { mname: this.meteoPt.name } : {}),
      ...(this.globeOn ? {} : { globe: "0" }),
      ...(this.windOn ? {} : { wind: "0" }),
      ...(this.chiOn ? {} : { chi: "0" }),
      ...(this.tropicalOn ? {} : { storms: "0" }),
      ...(this.frontsOn ? {} : { fronts: "0" }),
      ...(this.lowsOn ? {} : { lows: "0" }),
      ...(this.shadeOn ? { shade: "1" } : {}),
      ...(this.uvOn ? { uv: "1" } : {}),
      ...(this.capeOn ? { cape: "1" } : {}),
      ...(this.rainOn ? {} : { rain: "0" }),
      ...(this.rainSel && this.preset === "synoptic" ? { ra: `${this.rainSel.lat.toFixed(2)},${this.rainSel.lon.toFixed(2)}`, ...(this.hikeLang === "id" ? { hl: "id" } : {}) } : {}),
      ...(this.so2On ? { so2: "1" } : {}),
      ...(this.ensOn ? { ens: "1" } : {}),
      ...(this.auroraOn ? {} : { aurora: "0" }),
      ...(this.lightsOn ? {} : { lights: "0" }),
      ...(this.terrainOn ? { terrain: "1" } : {}),
      ...(this.tcOn ? { tc: "1" } : {}),
      ...(this.hikeSel && this.hikeActive() ? { mt: this.hikeSel } : {}),
      ...(this.hikeSel && this.hikeActive() && this.hikeLang === "id" ? { hl: "id" } : {}),
      ...(this.heatSel && this.preset === "heat" ? { ha: `${this.heatSel.lat.toFixed(2)},${this.heatSel.lon.toFixed(2)}`, ...(this.hikeLang === "id" ? { hl: "id" } : {}) } : {}),
    });
    if (location.hash !== `#${h}`) history.replaceState(null, "", `#${h}`);
    this.placeValuesSoon();                       // writeURL runs on every change of layer, step, view or labels
  }

  startMap() {
    const [lng, lat, zoom] = this.view && this.view.length === 3 ? this.view : [118, -2, 3.2];
    // The basemap is lines only: coastlines and administrative boundaries,
    // bundled in ./geo (Natural Earth, public domain, simplified). No filled
    // polygons, no labels, no equator or tropic lines. A flat background is the
    // only thing under the weather field.
    // The boundary sources are added after the map has loaded, not in the
    // style: a map "load" waits for every source in the style, and the
    // province lines alone are 45,000 segments. The weather should not wait.
    const style = {
      version: 8,
      // Glyphs for the place and water names, self-hosted (Latin ranges only,
      // so geo/labels-*.json is built with Latin names; see pipeline/build_labels.py).
      glyphs: `${new URL("geo/fonts/", location.href).href}{fontstack}/{range}.pbf`,
      sources: {},
      layers: [{ id: "bg", type: "background", paint: { "background-color": "#0b1020" } }],
    };
    this.map = new maplibregl.Map({
      container: "map",
      style,
      // Raised from 9 (24 December 2026): still only as deep as the terrain tiles already fetched for height
      // adjustment and wind bending (TC_TILE_MAXZOOM), so nothing past this needs new data. Past here the
      // forecast's own 0.25° grid is the limit, not the map: cells blow up smoothly (bilinear) rather than sharpen.
      center: [lng, lat], zoom, minZoom: 1, maxZoom: 12,
      pixelRatio: this.quality.pixelRatio(),
      attributionControl: { compact: false, customAttribution: "Boundaries: Natural Earth" },
    });
    // No view in the link and no visitor location: open on Indonesia fitted to the
    // screen (it fills a desktop window; on a phone it never goes below the old
    // zoom 3.2), instead of one fixed zoom for every screen size.
    if (!(this.view && this.view.length === 3)) {
      const m = this.map;
      m.fitBounds([[94.5, -11.5], [141.5, 6.5]], { padding: { top: 80, bottom: 180, left: 20, right: 60 }, animate: false, maxZoom: 5 });
      if (m.getZoom() < 3.2) m.jumpTo({ center: [lng, lat], zoom: 3.2 });
    }
    this.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    // The weather layer and the grid are north-up. Rotating would skew both.
    this.map.dragRotate.disable();
    this.map.touchZoomRotate.disableRotation();
    this.map.on("resize", () => { if (this.globeOn) { this.map.setMinZoom(this.globeFitZoom()); this.map.fire("zoom"); } });
    this.map.on("style.load", () => { if (this.globeOn) this.setGlobe(true); });
    this.map.on("load", () => {
      this.map.addLayer(new WeatherLayer(this));   // sets this.gl via onAdd
      this.updateAstro();                          // a link opened on Stargazing
      this.paintLegend();   // first painted before the map existed, so the zoom-dependent key was wrong
      const boot = document.getElementById("boot");
      if (boot) boot.remove();
      this.drawGrid();
      // The boundaries are added once the first weather frame has drawn (see
      // WeatherLayer.render), so the forecast is never queued behind line work.
      this.boundariesPending = true;
      // Write the hash once on load. Without this a view is only shareable
      // after the user happens to pan, which is a confusing way to fail.
      this.writeURL();
    });
    this.map.on("move", () => this.drawGrid());
    this.map.on("resize", () => this.drawGrid());
    this.map.on("moveend", () => {
      this.writeURL(); this.scheduleContourLabels(); this.updateNight(); this.geoSync();
      this.paintRunInfo();                                  // the caution line names the country under the centre
      this.hikeLoadVisible();
      if (this.map.getZoom() >= 5) this.ensureOsmCoast();
      if (this.tcWanted()) this.ensureTerrainView();       // the terrain texture follows the view
      this.refreshTiledCoverage();                          // a tiled layer's cached texture may now be short a tile
      // Tiles that came into view need this frame's image (a no-op when none did).
      if (this.axis && this.satOn && this.satLoaded) this.applySatelliteTime(this.axis[Math.round(this.pos)]);
    });
    // The isobar spacing follows zoom, and the key quotes it.
    this.map.on("zoomend", () => { if (this.preset) this.paintLegend(); });
    // A click on a place name opens that place's meteogram, whether or not the Meteogram tool is on; with the
    // tool on, a click anywhere else still picks that spot.
    this.map.on("click", (e) => {
      if (this.hikeHit(e.point)) return;                 // a mountain marker opens its own panel
      const place = this.placeAtPoint(e.point);
      if (place) this.pickMeteo({ lng: place.lng, lat: place.lat }, place.name);
      else if (this.meteoOn) this.pickMeteo(e.lngLat);
    });
    this.map.on("mousemove", (e) => {
      if (this.meteoOn) return;                          // the tool's own crosshair is showing
      this.map.getCanvas().style.cursor = this.placeAtPoint(e.point) || this.hikeHit(e.point) || this.heatHit(e.point) || this.rainHit(e.point) || this.frontAt(e.point) ? "pointer" : "";
    });
    if (this.meteoOn) document.body.classList.add("meteo-on");
    if (this.meteoPt) this.showMeteo();
    this.map.on("mousemove", (e) => { this.probe(e.lngLat); this.auroraPop(this.linePop(e) ? null : e); });
    this.map.on("click", (e) => { if (this.readsRain() && !this.mjoTime()) this.probe(e.lngLat); });   // a tap on a phone moves no mouse
    this.map.on("mouseout", () => { document.getElementById("readout").hidden = true; this.auroraPop(null); this.linePop(null); });
  }

  // Coastline and administrative boundaries, drawn above the weather field so
  // the coast stays readable, each with a dark casing so it also reads over
  // pale cloud. Added after the weather layer, so they sit above it. Coast
  // first: it matters most, and the largest file (provinces) goes last.
  // --- detailed coastline --------------------------------------------------
  // The bundled coast is Natural Earth 10m: right to about 4 km, so it turns
  // angular when you zoom in. From zoom 6 the coast is drawn from OpenStreetMap
  // instead (the ocean polygons of OpenFreeMap's vector tiles) and the 10m line
  // fades out; lakes are outlined from zoom 5. Nothing is requested from that
  // service until a visitor zooms in to zoom 5, and if it cannot be reached the
  // 10m coast stays.
  // Hover (or tap) a protected area: its name and kind.
  parkEvents() {
    const map = this.map;
    const tip = () => this.parkTip || (this.parkTip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 8, maxWidth: "none", className: "front-tip" }));
    const show = (e) => {
      if (!this.terrainColourShown() || !e.features || !e.features.length) return;
      if (map.queryRenderedFeatures(e.point, { layers: HIKE_LAYERS }).length) { if (this.parkTip) this.parkTip.remove(); return; }
      const pr = e.features[0].properties;
      const kind = pr.class === "national_park" ? "National park (taman nasional)" : pr.class === "nature_reserve" ? "Nature reserve (cagar alam or similar)" : "Protected area";
      const name = pr["name:latin"] || pr.name || "";
      tip().setLngLat(e.lngLat).setHTML(`<div style="font:11px/1.4 ui-sans-serif,system-ui,sans-serif;color:#e9edf7;max-width:220px;white-space:normal">` +
        `<b>${escapeHTML(name || kind)}</b>${name ? `<br>${kind}` : ""}<br><span style="color:#a9b5d0">Boundary from OpenStreetMap; check the park authority for rules and permits.</span></div>`).addTo(map);
    };
    map.on("mousemove", "park-fill", show);
    map.on("click", "park-fill", show);
    map.on("mouseleave", "park-fill", () => { if (this.parkTip) this.parkTip.remove(); });
  }

  updateWaterFill() {
    const m = this.map;
    if (m && m.getLayer("water-fill")) m.setLayoutProperty("water-fill", "visibility", this.terrainColourShown() ? "visible" : "none");
    if (m && m.getLayer("waterway-line")) m.setLayoutProperty("waterway-line", "visibility", this.terrainColourShown() ? "visible" : "none");
    for (const id of ["park-fill", "park-line"]) if (m && m.getLayer(id)) m.setLayoutProperty(id, "visibility", this.terrainColourShown() ? "visible" : "none");
  }

  ensureOsmCoast() {
    const m = this.map;
    if (this.osmAdded || !m || !m.getLayer("coast-casing")) return;
    this.osmAdded = true;
    m.addSource("osm", { type: "vector", url: "https://tiles.openfreemap.org/planet" });
    const only = ["==", ["get", "class"], "ocean"];
    // The two coasts are the same line drawn from different data, a few km apart, so cross-fading
    // them shows both at once (a doubled coast). Swap instead: one is fully on, the other off.
    const fadeIn = ["step", ["zoom"], 0, COAST_SWAP_ZOOM, 1];
    const layer = (id, color, width) => m.addLayer({
      id, type: "line", source: "osm", "source-layer": "water", filter: only, minzoom: 6,
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": color, "line-width": width, "line-opacity": fadeIn },
    }, "admin0-casing");
    layer("coast-hi-casing", "rgba(8,12,24,0.5)", 2.2);
    layer("coast-hi", "rgba(255,255,255,0.92)", 1.1);
    // Lakes: their outline, from zoom 5 (large lakes first; the tiles hold the
    // smaller ones as you zoom in). Drawn thinner than the sea coast.
    const lake = (id, color, width) => m.addLayer({
      id, type: "line", source: "osm", "source-layer": "water", filter: ["==", ["get", "class"], "lake"], minzoom: 5,
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": color, "line-width": width },
    }, "admin0-casing");
    // Mountain hiking: lakes and large rivers are filled with the sea blue, under the weather layer.
    m.addLayer({
      id: "water-fill", type: "fill", source: "osm", "source-layer": "water", layout: { visibility: "none" },
      filter: ["in", ["get", "class"], ["literal", ["lake", "river"]]],
      paint: { "fill-color": SEA_BLUE, "fill-antialias": true },
    }, m.getLayer("weather") ? "weather" : "admin0-casing");
    // Streams and canals as thin lines (OpenMapTiles "waterway"), from zoom 8; rivers are wider.
    m.addLayer({
      id: "waterway-line", type: "line", source: "osm", "source-layer": "waterway", minzoom: 8, layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
      filter: ["in", ["get", "class"], ["literal", ["river", "stream", "canal"]]],
      paint: { "line-color": SEA_BLUE, "line-width": ["interpolate", ["linear"], ["zoom"], 8, ["match", ["get", "class"], "river", 1, 0.5], 14, ["match", ["get", "class"], "river", 4, 1.6]] },
    }, m.getLayer("weather") ? "weather" : "admin0-casing");
    // Mountain hiking: national parks (taman nasional) and nature reserves / protected areas (cagar alam, suaka margasatwa,
    // etc.) from the same tiles: a tinted area and an outline; hover names it. Class names are OpenMapTiles' "park" classes.
    const parkBefore = m.getLayer("weather") ? "weather" : "admin0-casing";
    m.addLayer({ id: "park-fill", type: "fill", source: "osm", "source-layer": "park", minzoom: 4, layout: { visibility: "none" },
      filter: ["in", ["get", "class"], ["literal", ["national_park", "nature_reserve", "protected_area"]]],
      paint: { "fill-color": ["match", ["get", "class"], "national_park", PARK_COLOURS.national_park, PARK_COLOURS.reserve], "fill-opacity": 0.28 } }, parkBefore);
    m.addLayer({ id: "park-line", type: "line", source: "osm", "source-layer": "park", minzoom: 4, layout: { visibility: "none", "line-join": "round" },
      filter: ["in", ["get", "class"], ["literal", ["national_park", "nature_reserve", "protected_area"]]],
      paint: { "line-color": ["match", ["get", "class"], "national_park", PARK_COLOURS.national_park, PARK_COLOURS.reserve],
        "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1, 10, 2.6], "line-opacity": 1,
        "line-dasharray": [3, 2] } }, parkBefore);
    this.parkEvents();
    this.updateWaterFill();
    lake("lake-hi-casing", "rgba(8,12,24,0.45)", 1.1);
    lake("lake-hi", "rgba(255,255,255,0.85)", 0.5);
    // Borders from the same tiles, from the swap zoom in: the Natural Earth lines are generalised and drift
    // off the detailed coast when zoomed in. Land borders only (the sea limits are left out), countries
    // (level 2) and provinces (levels 3 and 4); same swap as the coast, drawn under the coast.
    const land = ["!=", ["get", "maritime"], 1];
    const border = (id, levels, color, width) => m.addLayer({
      id, type: "line", source: "osm", "source-layer": "boundary", minzoom: COAST_SWAP_ZOOM,
      filter: ["all", land, ["in", ["get", "admin_level"], ["literal", levels]]],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": color, "line-width": width },
    }, "coast-hi-casing");
    border("admin1-hi-casing", [3, 4], "rgba(8,12,24,0.35)", 1);
    border("admin1-hi", [3, 4], "rgba(255,255,255,0.35)", 1);
    border("admin0-hi-casing", [2], "rgba(8,12,24,0.45)", 1);
    border("admin0-hi", [2], "rgba(255,255,255,0.7)", 1);
    this.paintBoundaryStyle();
    // Fade the 10m coast out only once the detailed tiles are really there.
    const onData = (e) => {
      if (e.sourceId !== "osm" || !e.isSourceLoaded) return;
      m.off("sourcedata", onData);
      const fadeOut = ["step", ["zoom"], 1, COAST_SWAP_ZOOM, 0];
      for (const id of ["coast", "coast-casing"]) m.setPaintProperty(id, "line-opacity", fadeOut);
      for (const id of ["admin0", "admin0-casing", "admin1", "admin1-casing"]) m.setLayerZoomRange(id, id.startsWith("admin1") ? 2 : 0, COAST_SWAP_ZOOM);
      this.osmReady = true;
      this.paintCredit();
    };
    m.on("sourcedata", onData);
  }

  // --- terrain ---------------------------------------------------------------
  // Hillshade from the AWS Terrain Tiles (Terrarium encoding), drawn above the
  // weather and satellite and below the coastlines. The sea floor is left out (the
  // data includes bathymetry, which registerLandTerrain flattens).
  setTerrain(on) {
    this.terrainOn = on;
    if (this.terrainBtn) this.terrainBtn.setAttribute("aria-pressed", String(on));
    this.ensureTerrain();
    this.writeURL();
    this.paintCredit();
  }

  // The elevation tiles include the sea floor. MapLibre shades whatever it is
  // given, so the tiles pass through here first: every negative elevation becomes
  // exactly 0 (Terrarium stores metres as R*256 + G + B/256 - 32768, so R < 128
  // means below sea level). A flat sea shades to nothing; only land shows relief.
  registerLandTerrain() {
    if (this.landTerrainRegistered) return;
    this.landTerrainRegistered = true;
    maplibregl.addProtocol("landterrain", async (params, abort) => {
      const res = await fetch("https://" + params.url.slice("landterrain://".length), { signal: abort.signal });
      if (!res.ok) throw new Error(`terrain tile ${res.status}`);
      const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
      const cv = document.createElement("canvas");
      cv.width = bmp.width; cv.height = bmp.height;
      const g = cv.getContext("2d", { willReadFrequently: true });
      g.drawImage(bmp, 0, 0);
      const img = g.getImageData(0, 0, cv.width, cv.height), d = img.data;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 128) { d[i] = 128; d[i + 1] = 0; d[i + 2] = 0; }
      g.putImageData(img, 0, 0);
      const blob = await new Promise((ok) => cv.toBlob(ok, "image/png"));
      return { data: await blob.arrayBuffer() };
    });
  }

  ensureTerrain() {
    const m = this.map;
    if (!m || !m.getLayer("coast-casing")) return;          // added once the boundaries exist
    if (this.terrainShown() && !m.getSource("terrain")) {
      this.registerLandTerrain();
      m.addSource("terrain", {
        type: "raster-dem", encoding: "terrarium", tileSize: 256, maxzoom: 12,
        tiles: ["landterrain://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
      });
      m.addLayer({
        id: "terrain-shade", type: "hillshade", source: "terrain",
        paint: { "hillshade-exaggeration": 0.5, "hillshade-illumination-direction": 315,
                 "hillshade-shadow-color": "#10172c", "hillshade-highlight-color": "#ffffff",
                 "hillshade-accent-color": "#10172c" },
      }, "coast-casing");
    }
    // Mountain hiking draws the height as colour: under the weather layer, so the wind streaks run over it.
    if (m.getSource("terrain") && !m.getLayer("terrain-colour") && this.terrainColourShown()) {
      m.addLayer({
        id: "terrain-colour", type: "color-relief", source: "terrain", layout: { visibility: "none" },
        paint: { "color-relief-color": terrainColourExpression(), "color-relief-opacity": 1 },
      }, m.getLayer("weather") ? "weather" : "coast-casing");
    }
    if (m.getLayer("terrain-shade")) m.setLayoutProperty("terrain-shade", "visibility", this.terrainShown() ? "visible" : "none");
    if (m.getLayer("terrain-colour")) m.setLayoutProperty("terrain-colour", "visibility", this.terrainColourShown() ? "visible" : "none");
    if (this.terrainColourShown()) this.ensureOsmCoast();   // the lake fill needs the OSM source before zoom 5
    this.updateWaterFill();
  }

  // Relief shading is on when the person switched it on, or when the preset always shows it (Mountain hiking).
  terrainColourShown() {
    return !!(this.preset && PRESETS[this.preset].terrainColour);
  }

  terrainShown() {
    return this.terrainOn || !!(this.preset && PRESETS[this.preset].terrainAlways);
  }

  // --- height adjustment of the heat-stress layer ---------------------------------
  // Per pixel, in the browser: the colour field's shader moves each pixel's UTCI from the model's cell
  // height to the real ground height under it (see FIELD_FS). It needs the model orography (a static
  // image, loaded once) and the terrain tiles for the current view, composed into one texture (rebuilt
  // after each move). Off by default; ?tc=1. Only layers whose manifest block has "terrain" are changed.
  tcAmount() {
    const z = this.map ? this.map.getZoom() : 0;
    const t = Math.min(1, Math.max(0, (z - TC_ZOOM_FROM) / (TC_ZOOM_FULL - TC_ZOOM_FROM)));
    return t * t * (3 - 2 * t);            // fades in, so the map does not jump at one zoom level
  }

  // How far from the model's own height the adjustment is applied, in metres. The pipeline stores the value 1000 m up and
  // 1000 m down and the page extends that straight line, so the default stops at 1500 m. Mountain hiking asks for more
  // (tcMax), because Indonesian summits stand 2000 to 3000 m above the model's smoothed cell height; the longer the
  // extension, the less certain the value (UTCI is close to linear in height here, but it is not validated).
  tcMaxM() {
    const p = this.preset && PRESETS[this.preset];
    return (p && p.tcMax) || 1500;
  }

  tcWanted() {
    const m = this.manifest && this.manifest.layers && this.manifest.layers.utci_sun;
    return !!((this.tcOn || (this.preset && PRESETS[this.preset].tcAlways)) && this.preset && PRESETS[this.preset].sunShade && m && m.terrain);
  }

  // Called while drawing each fill: sets the uniforms, or switches the correction off for this item.
  bindTerrainCorrection(gl, loc, spec) {
    const ready = spec.terrain && this.tcWanted() && this.tcDem && this.tcOro && this.tcAmount() > 0;
    if (spec.terrain && this.tcWanted()) this.ensureTerrainView();
    gl.uniform1f(loc.u_tc, ready ? this.tcAmount() : 0);
    gl.uniform1f(loc.u_tcMax, this.tcMaxM());
    gl.uniform1i(loc.u_dem, 6);
    gl.uniform1i(loc.u_oro, 7);
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, ready ? this.tcDem.tex : this.tcBlank());
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, ready ? this.tcOro.tex : this.tcBlank());
    if (!ready) return;
    const d = this.tcDem;
    gl.uniform4f(loc.u_demRect, d.x0, d.y0, d.w, d.h);
    gl.uniform2f(loc.u_demSize, d.pw, d.ph);
    gl.uniform2f(loc.u_oroSize, this.tcOro.w, this.tcOro.h);
  }

  tcBlank() {
    if (!this.tcBlankTex) this.tcBlankTex = this.dataTexture(1, 1, new Uint8Array([128, 0, 0, 255]));
    return this.tcBlankTex;
  }

  // Unfiltered RGBA bytes: the heights are decoded and blended in the shader.
  dataTexture(w, h, pixels) {
    const gl = this.gl, t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return t;
  }

  // The model orography, once. A failure leaves the correction off and the map as it was.
  async loadOrography() {
    if (this.tcOroLoading || this.tcOro || this.tcOroFailed) return;
    this.tcOroLoading = true;
    try {
      const res = await fetch(`${DATA}/static/orography-ifs-0p25.png`);
      if (!res.ok) throw new Error(`orography ${res.status}`);
      const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
      const cv = document.createElement("canvas");
      cv.width = bmp.width; cv.height = bmp.height;
      const g = cv.getContext("2d", { willReadFrequently: true });
      g.drawImage(bmp, 0, 0);
      const px = g.getImageData(0, 0, cv.width, cv.height).data;
      const heights = new Float32Array(cv.width * cv.height);
      for (let n = 0; n < heights.length; n++) heights[n] = px[n * 4] * 256 + px[n * 4 + 1] + px[n * 4 + 2] / 256 - 32768;
      this.tcOro = { tex: this.dataTexture(cv.width, cv.height, px), w: cv.width, h: cv.height, heights };
      this.map.triggerRepaint();
    } catch (err) {
      this.tcOroFailed = true;
      console.warn("height adjustment unavailable: no model orography", err);
    }
    this.tcOroLoading = false;
  }

  ensureTerrainView() {
    if (!this.tcOro) { if (this.gl) this.loadOrography(); return; }
    if (this.tcAmount() <= 0) return;
    const key = this.tcViewKey();
    if (key === this.tcKey || key === this.tcBuilding) return;
    // Not pushed back by later draws: anything that repaints every frame (the blinking marks do) would otherwise keep
    // restarting the wait and the terrain would never be built. The view is read again when the timer fires.
    if (this.tcTimer) return;
    this.tcTimer = setTimeout(() => { this.tcTimer = null; this.buildTerrainView(this.tcViewKey()); }, 120);
  }

  // The elevation texture the Mountain hiking wind streaks are bent by: the AWS Terrarium tiles over the view,
  // rebuilt (after a short wait) when the view moves. Used from zoom 4.5, fully from 6; the streaks are
  // unbent before that and until it has loaded. Returns the texture record for the draw, or null.
  flowDemFor() {
    const z = this.map ? this.map.getZoom() : 0;
    if (z < 4.5 || !this.gl) return null;
    this.ensureFlowDem();
    const d = this.flowDem;
    if (!d) return null;
    d.amount = Math.min(1, (z - 4.5) / 1.5);
    return d;
  }

  ensureFlowDem() {
    const key = this.tcViewKey();
    if (key === this.flowKey || key === this.flowBuilding || this.flowTimer) return;
    this.flowTimer = setTimeout(() => { this.flowTimer = null; this.buildFlowDem(this.tcViewKey()); }, 150);
  }

  async buildFlowDem(key) {
    const m = this.map;
    if (!m || !this.gl || key === this.flowKey) return;
    this.flowBuilding = key;
    try {
      const b = m.getBounds(), z = m.getZoom();
      let west = b.getWest(), east = b.getEast();
      if (east - west > 120 || east < west) return;
      const padLon = (east - west) * 0.3, padLat = (b.getNorth() - b.getSouth()) * 0.3;
      west = Math.max(-180, west - padLon); east = Math.min(180, east + padLon);
      const north = Math.min(85.05, b.getNorth() + padLat), south = Math.max(-85.05, b.getSouth() - padLat);
      const mercY = (lat) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
      // about one elevation pixel per two screen pixels is plenty for a slope read over kilometres
      let Z = Math.min(10, Math.max(5, Math.round(z)));
      let x0, x1, y0, y1;
      for (;;) {
        const n = Math.pow(2, Z);
        x0 = Math.floor(((west + 180) / 360) * n); x1 = Math.floor(((east + 180) / 360) * n);
        y0 = Math.floor(mercY(north) * n); y1 = Math.floor(mercY(south) * n);
        if ((x1 - x0 + 1) * (y1 - y0 + 1) <= 36 || Z <= 4) break;
        Z--;
      }
      const nx = x1 - x0 + 1, ny = y1 - y0 + 1, cv = document.createElement("canvas");
      cv.width = nx * 256; cv.height = ny * 256;
      const g = cv.getContext("2d", { willReadFrequently: true });
      await Promise.all(Array.from({ length: nx * ny }, async (_, k) => {
        const tx = x0 + (k % nx), ty = y0 + Math.floor(k / nx);
        try {
          const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${tx}/${ty}.png`);
          if (!res.ok) return;
          const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
          g.drawImage(bmp, (tx - x0) * 256, (ty - y0) * 256);
        } catch (err) { console.warn("wind terrain tile", Z, tx, ty, err); }
      }));
      const d = g.getImageData(0, 0, cv.width, cv.height).data;
      const old = this.flowDem, n = Math.pow(2, Z), lat = m.getCenter().lat;
      this.flowDem = { tex: this.dataTexture(cv.width, cv.height, d), pw: cv.width, ph: cv.height,
                       x0: x0 / n, y0: y0 / n, w: nx / n, h: ny / n, z: Z, amount: 1,
                       pxM: 40075016 * Math.cos(lat * Math.PI / 180) / (256 * n) };
      if (old) this.gl.deleteTexture(old.tex);
      this.flowKey = key;
      m.triggerRepaint();
    } catch (err) {
      console.warn("wind terrain view failed", err);
    } finally {
      if (this.flowBuilding === key) this.flowBuilding = null;
    }
  }

  // The view, rounded, so small movements inside the margin do not rebuild.
  tcViewKey() {
    const m = this.map, c = m.getCenter(), z = m.getZoom();
    const step = 360 / Math.pow(2, Math.round(z) + 2);
    return [Math.round(z * 2) / 2, Math.round(c.lng / step), Math.round(c.lat / step), m.getCanvas().width >> 6, m.getCanvas().height >> 6].join(",");
  }

  async buildTerrainView(key) {
    const m = this.map, gl = this.gl;
    if (!m || !gl || !this.tcWanted() || this.tcAmount() <= 0) return;
    this.tcBuilding = key;
    const seq = this.tcSeq = (this.tcSeq || 0) + 1;
    try {
      const b = m.getBounds(), z = m.getZoom();
      let west = b.getWest(), east = b.getEast();
      if (east - west > 120 || east < west) return;      // the whole world, or across the antimeridian: not composed
      const padLon = (east - west) * 0.3, padLat = (b.getNorth() - b.getSouth()) * 0.3;
      west = Math.max(-180, west - padLon); east = Math.min(180, east + padLon);
      const north = Math.min(85.05, b.getNorth() + padLat), south = Math.max(-85.05, b.getSouth() - padLat);
      const mercY = (lat) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
      let Z = Math.min(TC_TILE_MAXZOOM, Math.max(4, Math.round(z) + 1)), x0, x1, y0, y1;
      for (;;) {                                           // one DEM pixel about one screen pixel, within a tile budget
        const n = Math.pow(2, Z);
        x0 = Math.floor(((west + 180) / 360) * n); x1 = Math.floor(((east + 180) / 360) * n);
        y0 = Math.floor(mercY(north) * n); y1 = Math.floor(mercY(south) * n);
        if ((x1 - x0 + 1) * (y1 - y0 + 1) <= TC_TILE_BUDGET || Z <= 4) break;
        Z--;
      }
      const nx = x1 - x0 + 1, ny = y1 - y0 + 1, cv = document.createElement("canvas");
      cv.width = nx * 256; cv.height = ny * 256;
      const g = cv.getContext("2d", { willReadFrequently: true });
      await Promise.all(Array.from({ length: nx * ny }, async (_, k) => {
        const tx = x0 + (k % nx), ty = y0 + Math.floor(k / nx);
        try {
          const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${tx}/${ty}.png`);
          if (!res.ok) return;
          const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
          g.drawImage(bmp, (tx - x0) * 256, (ty - y0) * 256);
        } catch (err) { console.warn("terrain tile", Z, tx, ty, err); }   // a missing tile stays flat (0 m, R = 0 here)
      }));
      if (seq !== this.tcSeq) return;                     // a newer view has started
      const img = g.getImageData(0, 0, cv.width, cv.height), d = img.data;
      const heights = new Float32Array(d.length / 4);
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0 || d[i] < 128) {                       // sea floor and gaps: R = 0, no correction
          d[i] = 0; d[i + 1] = 0; d[i + 2] = 0; d[i + 3] = 255; heights[i >> 2] = NaN;
        } else heights[i >> 2] = d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;
      }
      const old = this.tcDem;
      const n = Math.pow(2, Z);
      this.tcDem = { tex: this.dataTexture(cv.width, cv.height, d), pw: cv.width, ph: cv.height,
                     x0: x0 / n, y0: y0 / n, w: nx / n, h: ny / n, z: Z, heights };
      if (old) gl.deleteTexture(old.tex);
      this.tcKey = key;
      this.hzKey = null; this.updateHazard();                    // the warning symbols follow the new heights
      this.paintCredit();
      m.triggerRepaint();
    } catch (err) {
      console.warn("height adjustment: terrain view failed", err);
    } finally {
      if (this.tcBuilding === key) this.tcBuilding = null;
    }
  }

  // The three images of a height-adjustable layer at one step (raw, +1000 m, -1000 m) as values, cached.
  async terrainGrids(layer, index) {
    const step = this.steps[Math.max(0, Math.min(this.steps.length - 1, index))];
    const key = `${layer}/${step}`;
    this.tcGrids = this.tcGrids || new Map();
    if (this.tcGrids.has(key)) return this.tcGrids.get(key);
    const spec = this.manifest.layers[layer];
    const img = new Image();
    img.crossOrigin = "anonymous";
    await new Promise((resolve, reject) => {
      img.onload = resolve; img.onerror = () => reject(new Error(`failed to load ${key}`));
      img.src = this.fieldUrl(layer, step);
    });
    const cv = document.createElement("canvas");
    cv.width = img.naturalWidth; cv.height = img.naturalHeight;
    const cx = cv.getContext("2d", { willReadFrequently: true });
    cx.drawImage(img, 0, 0);
    const px = cx.getImageData(0, 0, cv.width, cv.height).data;
    const g = spec.gamma || 1, span = spec.max - spec.min, n = cv.width * cv.height;
    const grids = { w: cv.width, h: cv.height, r: new Float32Array(n), up: new Float32Array(n), down: new Float32Array(n) };
    for (let k = 0; k < n; k++) {
      grids.r[k] = Math.pow(px[k * 4] / 255, g) * span + spec.min;
      grids.up[k] = Math.pow(px[k * 4 + 1] / 255, g) * span + spec.min;
      grids.down[k] = Math.pow(px[k * 4 + 2] / 255, g) * span + spec.min;
    }
    this.tcGrids.set(key, grids);
    while (this.tcGrids.size > 6) this.tcGrids.delete(this.tcGrids.keys().next().value);
    return grids;
  }

  // Is the adjustment drawing right now (so the warnings and readings must follow it)?
  tcActive(layer) {
    const spec = this.manifest.layers[layer];
    return !!(spec && spec.terrain && this.tcWanted() && this.tcDem && this.tcOro && this.tcAmount() > 0);
  }

  // Bilinear value of a grid at a longitude and latitude, as the shader reads the layer image.
  gridAt(grid, w, h, lng, lat) {
    // exactly the shader's mapping (dataUV, then texel centres at +0.5): the image is w x h cells over 360 x 180 degrees
    const fx = (((lng + 180) / 360) % 1 + 1) % 1 * w - 0.5, fy = ((90 - lat) / 180) * h - 0.5;
    const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const x0 = ((ix % w) + w) % w, x1 = (x0 + 1) % w;
    const y0 = Math.max(0, Math.min(h - 1, iy)), y1 = Math.max(0, Math.min(h - 1, iy + 1));
    return (1 - ty) * ((1 - tx) * grid[y0 * w + x0] + tx * grid[y0 * w + x1])
         + ty * ((1 - tx) * grid[y1 * w + x0] + tx * grid[y1 * w + x1]);
  }

  // The terrain height at a point: bilinear in the composed tiles, null over sea, missing tiles or outside them.
  demAt(lng, lat) {
    const d = this.tcDem;
    if (!d) return null;
    const mx = (lng + 180) / 360, my = 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
    const px = (mx - d.x0) / d.w * d.pw, py = (my - d.y0) / d.h * d.ph;
    if (px < 0 || py < 0 || px >= d.pw || py >= d.ph) return null;
    if (Number.isNaN(d.heights[Math.floor(py) * d.pw + Math.floor(px)])) return null;
    const qx = px - 0.5, qy = py - 0.5, ix = Math.floor(qx), iy = Math.floor(qy), tx = qx - ix, ty = qy - iy;
    const at = (x, y) => { const v = d.heights[Math.max(0, Math.min(d.ph - 1, y)) * d.pw + Math.max(0, Math.min(d.pw - 1, x))]; return Number.isNaN(v) ? 0 : v; };
    return (1 - ty) * ((1 - tx) * at(ix, iy) + tx * at(ix + 1, iy)) + ty * ((1 - tx) * at(ix, iy + 1) + tx * at(ix + 1, iy + 1));
  }

  // The same adjustment as the shader (FIELD_FS), for one point: the value the map shows there. `gA` and `gB`
  // are the grids of the two steps around now; `ground` the terrain height there (null: sea, leave raw).
  // Differs from the shader only in the filter of the layer image (bilinear here, cubic B-spline there).
  tcValue(gA, gB, blend, lng, lat, ground) {
    const at = (k) => {
      const a = this.gridAt(gA[k], gA.w, gA.h, lng, lat), b = this.gridAt(gB[k], gB.w, gB.h, lng, lat);
      return a + (b - a) * blend;
    };
    const raw = at("r");
    if (ground === null) return { value: raw, raw, ground: null, model: null };
    const model = this.gridAt(this.tcOro.heights, this.tcOro.w, this.tcOro.h, lng, lat);
    const lim = this.tcMaxM(), x = Math.max(-lim, Math.min(lim, ground - model)) / 1000;
    const shift = x >= 0 ? (at("up") - raw) * x : (raw - at("down")) * x;
    return { value: raw + this.tcAmount() * shift, raw, ground, model };
  }

  setTc(on) {
    this.tcOn = on;
    if (this.tcBtn) this.tcBtn.setAttribute("aria-pressed", String(on));
    this.hzKey = null;
    this.writeURL(); this.paintCredit(); this.paintLegend && this.paintLegend();
    this.updateHazard && this.updateHazard();
    this.map && this.map.triggerRepaint();
  }

  // --- boundary lines, loaded by cell -------------------------------------
  // geo/tiles/<layer>/<cx>-<cy>.json are 30-degree cells (pipeline/split_geo.py).
  // Cells under the view, plus a margin of 25% of it, are fetched once and kept;
  // each source is then rebuilt from the cells loaded so far.
  async loadGeoIndex() {
    try {
      const res = await fetch(new URL("geo/tiles/index.json", location.href), { cache: "no-cache" });
      if (res.ok) this.geoIndex = await res.json();
    } catch { /* whole files, as before */ }
  }

  geoSync() {
    if (!this.geoIndex || !this.geoCells || !this.map) return;
    // Zoomed out the coast source is fed from the thinned coast (coastlow, see
    // pipeline/split_geo.py); from LOW_COAST_ZOOM in, from the full 10m one.
    const low = this.map.getZoom() < LOW_COAST_ZOOM && !!(this.geoIndex.layers.coastlow || []).length;
    if (low !== this.coastLow) { this.coastLow = low; this.geoDirty.add("coast"); this.geoFlushSoon(); }
    const cell = this.geoIndex.cell, cols = 360 / cell, rows = 180 / cell;
    const b = this.map.getBounds(), z = this.map.getZoom(), pad = 0.25;
    const spanLon = b.getEast() - b.getWest(), spanLat = b.getNorth() - b.getSouth();
    const cxs = new Set();
    if (spanLon * (1 + 2 * pad) >= 360) for (let x = 0; x < cols; x++) cxs.add(x);
    else {
      const w = b.getWest() - spanLon * pad, e = b.getEast() + spanLon * pad;
      for (let x = Math.floor((w + 180) / cell); x <= Math.floor((e + 180) / cell); x++) cxs.add(((x % cols) + cols) % cols);
    }
    const y0 = Math.max(0, Math.floor((b.getSouth() - spanLat * pad + 90) / cell));
    const y1 = Math.min(rows - 1, Math.floor((b.getNorth() + spanLat * pad + 90) / cell));
    for (const layer of Object.keys(this.geoCells)) {
      if (layer === "admin1" && z < 2) continue;            // province lines only draw from zoom 2
      if (layer === "coast" && this.coastLow) continue;     // the thinned coast is loaded instead
      if (layer === "coastlow" && !this.coastLow) continue;
      const have = new Set(this.geoIndex.layers[layer] || []);
      for (const cx of cxs) for (let cy = y0; cy <= y1; cy++) {
        const key = `${cx}-${cy}`;
        if (!have.has(key) || this.geoCells[layer].has(key)) continue;
        this.geoCells[layer].set(key, null);                  // requested
        fetch(new URL(`geo/tiles/${layer}/${key}.json`, location.href))
          .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
          .then((f) => { this.geoCells[layer].set(key, f.geometry.coordinates); this.geoDirty.add(layer === "coastlow" ? "coast" : layer); this.geoFlushSoon(); })
          .catch(() => this.geoCells[layer].delete(key));     // tried again on the next move
      }
    }
  }

  geoFlushSoon() {
    if (this.geoTimer) return;
    this.geoTimer = setTimeout(() => {
      this.geoTimer = null;
      for (const layer of this.geoDirty) {
        const src = this.map.getSource(layer);
        if (!src) continue;
        const lines = [];
        const cells = this.geoCells[layer === "coast" && this.coastLow ? "coastlow" : layer];
        for (const c of cells.values()) if (c) for (const l of c) lines.push(l);
        src.setData({ type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: lines } });
      }
      this.geoDirty.clear();
    }, 60);
  }

  // --- tropical systems (JTWC) -------------------------------------------
  // pipeline/jtwc.py publishes tropical/tropical.json every half hour: invests
  // (hollow rings, coloured by development chance) and warned tropical cyclones
  // (filled by intensity, with past track and forecast track). Drawn above the
  // coastlines; a click opens the details.
  async loadTropical() {
    try {
      // JTWC (Pacific, Indian Ocean) and NHC (Atlantic, eastern Pacific) publish
      // separate files; either may be missing and the other still shows.
      const get = (name) => fetch(`${DATA}/tropical/${name}`, { cache: "no-cache" })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null);
      const [jt, nh] = await Promise.all([get("tropical.json"), get("nhc.json")]);
      this.tropical = jt || nh ? {
        updated: (jt || nh).updated,
        attribution: [jt, nh].filter((d) => d && d.attribution).map((d) => d.attribution).join("; "),
        systems: [...((jt && jt.systems) || []), ...((nh && nh.systems) || [])] } : null;
    } catch (err) {
      console.warn("tropical systems unavailable", err);
      this.tropical = null;
    }
    this.drawTropical();
    this.paintCredit();
    if (this.mjoLoaded) this.paintMjoCyclones();
  }

  tropicalData() {
    const pts = [], past = [], fc = [], fcPts = [];
    // Keep longitudes continuous along a track so it does not wrap the globe
    // when it crosses the date line.
    const unwrap = (lons) => lons.reduce((acc, lo, i) => {
      if (i) { while (lo - acc[i - 1] > 180) lo -= 360; while (lo - acc[i - 1] < -180) lo += 360; }
      acc.push(lo); return acc;
    }, []);
    for (const s of (this.tropical && this.tropical.systems) || []) {
      const props = { id: s.id, kind: s.kind, name: s.name, kt: s.wind_kt_max ?? s.wind_kt ?? 0, hemi: s.lat < 0 ? "s" : "n",
                      potential: s.potential || "", tcfa: !!s.tcfa,
                      label: s.kind === "tc" ? `${s.name} · ${s.wind_kt_max ?? "?"} kt` : s.id };
      const trackPts = [...(s.past || []).map((p) => [p[1], p[0]]), [s.lon, s.lat]];
      const lons = unwrap(trackPts.map((p) => p[0]));
      const track = trackPts.map((p, i) => [lons[i], p[1]]);
      const here = track[track.length - 1];
      pts.push({ type: "Feature", properties: props, geometry: { type: "Point", coordinates: here } });
      if (track.length > 1) past.push({ type: "Feature", properties: { id: s.id }, geometry: { type: "LineString", coordinates: track } });
      if (s.forecast && s.forecast.length) {
        const flons = unwrap([here[0], ...s.forecast.map((f) => f.lon)]);
        const line = [here, ...s.forecast.map((f, i) => [flons[i + 1], f.lat])];
        fc.push({ type: "Feature", properties: { id: s.id }, geometry: { type: "LineString", coordinates: line } });
        s.forecast.forEach((f, i) => fcPts.push({
          type: "Feature", properties: { id: s.id, kt: f.kt, h: `+${f.h}h`, hh: f.h, t: f.t, big: f.h % 24 === 0 },
          geometry: { type: "Point", coordinates: line[i + 1] } }));
      }
    }
    const fcol = (features) => ({ type: "FeatureCollection", features });
    return { pts: fcol(pts), past: fcol(past), fc: fcol(fc), fcPts: fcol(fcPts) };
  }

  drawTropical() {
    if (!this.map || !this.map.getLayer("coast-casing")) return;   // boundaries (and so the style) not built yet
    const d = this.tropicalData();
    const map = this.map;
    const names = { "trop-pts": d.pts, "trop-past": d.past, "trop-fc": d.fc, "trop-fcpts": d.fcPts };
    if (!map.getSource("trop-pts")) {
      for (const [id, data] of Object.entries(names)) map.addSource(id, { type: "geojson", data });
      // Intensity colours for warned cyclones (one-minute wind, kt).
      const ktColor = ["step", ["get", "kt"], "#6ec6ff", 34, "#3fcf8e", 64, "#f2e23b", 83, "#f5a623", 96, "#f0533a", 113, "#d6249f"];
      const FONT = ["Open Sans Semibold"];
      const text = { "text-font": FONT, "text-size": 11, "text-anchor": "top", "text-offset": [0, 1.1],
                     "text-allow-overlap": true, "text-optional": true };
      const halo = { "text-color": "#101a33", "text-halo-color": "rgba(255,255,255,0.92)", "text-halo-width": 1.6 };
      const L = (l) => map.addLayer(l);
      // Tracks are drawn only for the system that was clicked (setTropicalSel).
      const none = ["==", ["get", "id"], ""];
      L({ id: "trop-past-casing", type: "line", source: "trop-past", filter: none, layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "rgba(8,12,24,0.55)", "line-width": 4 } });
      L({ id: "trop-past", type: "line", source: "trop-past", filter: none, layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#ffffff", "line-width": 2 } });
      L({ id: "trop-fc-casing", type: "line", source: "trop-fc", filter: none, paint: { "line-color": "rgba(8,12,24,0.55)", "line-width": 4 } });
      L({ id: "trop-fc", type: "line", source: "trop-fc", filter: none, paint: { "line-color": "#ffffff", "line-width": 2, "line-dasharray": [2, 2] } });
      L({ id: "trop-fcpts", type: "circle", source: "trop-fcpts", filter: none,
          paint: { "circle-radius": ["case", ["get", "big"], 5, 3.5], "circle-color": ktColor,
                   "circle-stroke-color": "#fff", "circle-stroke-width": 1.2 } });
      L({ id: "trop-fclabel", type: "symbol", source: "trop-fcpts", minzoom: 3.5,
          filter: ["all", ["get", "big"], none], layout: { ...text, "text-field": ["get", "h"], "text-size": 10 }, paint: halo });
      // Invests: hollow ring. Warned cyclones: filled disc.
      // The cyclone symbol: a filled centre with two tapering arms (see stormIcon). Drawn once
      // per intensity colour and hemisphere (it turns clockwise south of the equator,
      // anticlockwise north of it). Warned cyclones are that symbol in the intensity colour;
      // invests are a dashed ring with a centre dot.
      const KT_COLORS = ["#6ec6ff", "#3fcf8e", "#f2e23b", "#f5a623", "#f0533a", "#d6249f"];
      const POT_COLORS = { low: "#f2d03b", med: "#f39c33", high: "#e5484d" };
      for (const hemi of ["n", "s"]) {
        KT_COLORS.forEach((c, i) => map.addImage(`tc-${i}-${hemi}`, stormIcon(c, true, hemi === "s"), { pixelRatio: 2 }));
        for (const [k, c] of Object.entries(POT_COLORS)) map.addImage(`iv-${k}-${hemi}`, stormIcon(c, false, hemi === "s"), { pixelRatio: 2 });
      }
      const iconBase = { "icon-allow-overlap": true, "icon-ignore-placement": true, "icon-size": 0.8 };
      const step = { "icon-opacity-transition": { duration: 0 } };      // the pulse below sets each step itself; a fade between them would never end
      const hemi = ["get", "hemi"];
      L({ id: "trop-invest", type: "symbol", source: "trop-pts", filter: ["==", ["get", "kind"], "invest"],
          layout: { ...iconBase, "icon-image": ["concat", "iv-", ["match", ["get", "potential"], "high", "high", "medium", "med", "low"], "-", hemi] }, paint: step });
      L({ id: "trop-tc", type: "symbol", source: "trop-pts", filter: ["==", ["get", "kind"], "tc"],
          layout: { ...iconBase, "icon-image": ["concat", "tc-", ["to-string", ["step", ["get", "kt"], 0, 34, 1, 64, 2, 83, 3, 96, 4, 113, 5]], "-", hemi] }, paint: step });
      L({ id: "trop-label", type: "symbol", source: "trop-pts", layout: { ...text, "text-field": ["get", "label"], "text-offset": [0, 1.45] }, paint: halo });
      this.tropicalTrackIds = ["trop-past-casing", "trop-past", "trop-fc-casing", "trop-fc", "trop-fcpts", "trop-fclabel"];
      this.tropicalIds = ["trop-past-casing", "trop-past", "trop-fc-casing", "trop-fc", "trop-fcpts", "trop-fclabel",
                          "trop-invest", "trop-tc", "trop-label"];
      // The symbols pulse (slow, so it draws the eye without nagging), unless the
      // visitor has asked their system for less motion.
      if (!this.tropicalBlink && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const t0 = performance.now();
        this.tropicalBlink = setInterval(() => {
          if (!this.tropicalOn || document.hidden) return;
          // Each step makes MapLibre redraw the whole map, so only while a storm is on screen, and not on a slow device.
          const b = map.getBounds(), beat = !this.quality.tier && this.tropicalPts.some((f) => b.contains(f.geometry.coordinates));
          if (!beat && this.tropicalSteady) return;
          this.tropicalSteady = !beat;
          const o = beat ? 0.65 + 0.35 * Math.cos(((performance.now() - t0) / 1600) * 2 * Math.PI) : 1;   // 0.3 to 1, every 1.6 s
          for (const id of ["trop-invest", "trop-tc"]) if (map.getLayer(id)) map.setPaintProperty(id, "icon-opacity", o);
        }, 100);
      }
      map.on("mouseenter", "trop-fcpts", (e) => { map.getCanvas().style.cursor = "pointer"; this.forecastTip(e); });
      map.on("mousemove", "trop-fcpts", (e) => this.forecastTip(e));
      map.on("mouseleave", "trop-fcpts", () => { map.getCanvas().style.cursor = ""; if (this.fcTip) this.fcTip.remove(); });
      map.on("click", "trop-fcpts", (e) => this.forecastTip(e));   // touch screens have no hover
      map.on("click", (e) => {
        if (this.tropicalSel && !map.queryRenderedFeatures(e.point, { layers: ["trop-invest", "trop-tc", "trop-fcpts"] }).length) this.clearTropicalSel();
      });
      for (const id of ["trop-invest", "trop-tc"]) {
        map.on("click", id, (e) => this.tropicalPopup(e));
        map.on("mouseenter", id, () => { map.getCanvas().style.cursor = "pointer"; });
        map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; });
      }
    } else {
      for (const [id, data] of Object.entries(names)) map.getSource(id).setData(data);
    }
    this.tropicalPts = names["trop-pts"].features;
    this.showTropical(this.tropicalOn);
  }

  // Show the past and forecast track of one system, or none (id = "").
  setTropicalSel(id) {
    this.tropicalSel = id;
    if (!this.map) return;
    const only = ["==", ["get", "id"], id];
    for (const layer of this.tropicalTrackIds || []) {
      if (!this.map.getLayer(layer)) continue;
      this.map.setFilter(layer, layer === "trop-fclabel" ? ["all", ["get", "big"], only] : only);
    }
  }

  showTropical(on) {
    for (const id of this.tropicalIds || []) {
      if (this.map.getLayer(id)) this.map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    }
  }

  setTropical(on) {
    this.tropicalOn = on;
    if (this.tropicalBtn) this.tropicalBtn.setAttribute("aria-pressed", String(on));
    if (on && !this.tropical) this.loadTropical(); else this.showTropical(on);
    if (!on) this.clearTropicalSel();
    this.writeURL();
    this.paintCredit();
  }

  tropicalPopup(e) {
    const id = e.features[0].properties.id;
    const s = ((this.tropical && this.tropical.systems) || []).find((x) => x.id === id);
    if (!s) return;
    const when = (iso) => { const p = tzParts(new Date(iso), this.useUTC, this.hikeLang); return `${p.day} ${p.hm} ${p.label}`; };
    const kmh = (kt) => Math.round(kt * 1.852);
    const row = (k, v) => `<div style="display:flex;justify-content:space-between;gap:14px"><span style="color:#a9b5d0">${k}</span><span>${v}</span></div>`;
    const wind = s.wind_kt == null ? "—"
      : s.wind_kt === s.wind_kt_max ? `${s.wind_kt} kt (${kmh(s.wind_kt)} km/h)`
      : `${s.wind_kt}–${s.wind_kt_max} kt (${kmh(s.wind_kt)}–${kmh(s.wind_kt_max)} km/h)`;
    const rows = [row(this.tr("Position", "Posisi"), `${Math.abs(s.lat).toFixed(1)}°${s.lat < 0 ? "S" : "N"} ${Math.abs(s.lon).toFixed(1)}°${s.lon < 0 ? "W" : "E"}`),
                  row(this.tr(s.kind === "tc" ? "Max wind (1 min)" : "Est. wind", s.kind === "tc" ? "Angin maks (1 menit)" : "Perkiraan angin"), escapeHTML(wind))];
    if (s.mslp) rows.push(row(this.tr("Est. pressure", "Perkiraan tekanan"), escapeHTML(`${s.mslp} hPa`)));
    if (s.move) rows.push(row(this.tr("Moving", "Bergerak"), escapeHTML(`${s.move.deg}° at ${s.move.kt} kt`)));
    if (s.potential) rows.push(row(this.tr("Chance of becoming a cyclone (24 h)", "Peluang menjadi siklon (24 j)"), escapeHTML(s.potential)));
    if (s.tcfa) rows.push(`<div style="color:#ff9a8f;margin-top:3px">${this.tr("Formation alert issued by JTWC", "Peringatan pembentukan dikeluarkan oleh JTWC")}</div>`);
    const box = document.getElementById("storm");
    box.innerHTML = `<button class="x" aria-label="${this.tr("Close", "Tutup")}">×</button>` +
      `<div style="font-weight:600;font-size:13px;padding-right:18px">${escapeHTML(s.name)}</div>` +
      `<div style="color:#a9b5d0;margin-bottom:4px">${escapeHTML(s.class)}${s.basin ? " · " + escapeHTML(s.basin) : ""}</div>` +
      rows.join("") +
      `<div style="margin-top:5px;color:#a9b5d0">${this.tr("As of", "Per")} ${when(s.t)} · <a href="${s.url && /^https?:\/\//i.test(s.url) ? escapeHTML(s.url) : s.src === "NHC" ? "https://www.nhc.noaa.gov/" : "https://www.metoc.navy.mil/jtwc/jtwc.html"}" target="_blank" rel="noopener">${s.src === "NHC" ? "NHC" : "JTWC"}</a></div>` +
      (s.pt ? `<div style="margin-top:3px;color:#a9b5d0">${this.tr("Post-tropical: it has become a low with fronts, still followed by NHC. The Lows layer shows the model's track for it.", "Pasca-tropis: telah menjadi sistem tekanan rendah dengan front, masih dipantau oleh NHC. Lapisan Tekanan rendah menampilkan jejak model untuknya.")}</div>` : "");
    box.hidden = false;
    box.querySelector(".x").onclick = () => this.clearTropicalSel();
    // Forecast lines are not shown together: each forecast point shows its own
    // line while hovered or tapped (see forecastTip).
    if (this.tropicalPop) { this.tropicalPop.remove(); this.tropicalPop = null; }
    this.setTropicalSel(id);
  }

  // One forecast point's line, in a small glass box beside the point.
  forecastTip(e) {
    const f = e.features[0], p = f.properties;
    const tp = tzParts(new Date(p.t), this.useUTC, this.hikeLang);
    const html = `<div style="font:11px/1.4 ui-sans-serif,system-ui,sans-serif;color:#e9edf7;white-space:nowrap">` +
      `<span style="color:#a9b5d0">+${p.hh} h</span> &nbsp;${tp.day} ${tp.hm} ${tp.label} &nbsp;<b>${p.kt} kt</b></div>`;
    if (!this.fcTip) this.fcTip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, anchor: "left", offset: 10,
                                                         maxWidth: "none", className: "storm-fc" });
    this.fcTip.setLngLat(f.geometry.coordinates).setHTML(html).addTo(this.map);
  }

  clearTropicalSel() {
    if (this.fcTip) this.fcTip.remove();
    if (this.tropicalPop) { this.tropicalPop.remove(); this.tropicalPop = null; }
    const box = document.getElementById("storm");
    if (box) box.hidden = true;
    this.setTropicalSel("");
  }

  addBoundaries() {
    const geo = (name) => new URL(`geo/${name}.json`, location.href).href;
    const line = (id, source, color, width, { opacity, ...extra } = {}) => this.map.addLayer({
      id, source, type: "line",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": color, "line-width": width,
               ...(opacity ? { "line-opacity": opacity } : {}) },
      ...extra,
    });
    const w = (a, b) => ["interpolate", ["linear"], ["zoom"], 2, a, 8, b];
    // With the cell index (pipeline/split_geo.py) the sources start empty and
    // geoSync fills them with the cells under the view; without it, as before,
    // each file is loaded whole.
    const EMPTY = { type: "FeatureCollection", features: [] };
    const add = (name, layers) => {
      this.map.addSource(name, { type: "geojson", data: this.geoIndex ? EMPTY : geo(name) });
      layers();
    };
    add("coast", () => {
      line("coast-casing", "coast", "rgba(8,12,24,0.5)", w(1.6, 2.6));
      line("coast", "coast", "rgba(255,255,255,0.92)", w(0.8, 1.4));
    });
    add("admin0", () => {
      line("admin0-casing", "admin0", "rgba(8,12,24,0.45)", w(1.4, 2.4));
      line("admin0", "admin0", "rgba(255,255,255,0.7)", w(0.7, 1.3));
    });
    add("admin1", () => {
      // Province lines from zoom 2, fading in so the world view stays clean.
      const fade = ["interpolate", ["linear"], ["zoom"], 2, 0.3, 4, 1];
      line("admin1-casing", "admin1", "rgba(8,12,24,0.35)", w(0.8, 1.6), { minzoom: 2, opacity: fade });
      line("admin1", "admin1", "rgba(255,255,255,0.35)", w(0.4, 0.9), { minzoom: 2, opacity: fade });
    });
    this.paintBoundaryStyle();
    this.addLabels();
    this.ensureTerrain();      // ?terrain=1 in the link
    if (this.map.getZoom() >= 5) this.ensureOsmCoast();
    if (this.geoIndex) {
      this.geoCells = { coast: new Map(), coastlow: new Map(), admin0: new Map(), admin1: new Map() };
      this.geoDirty = new Set();
      this.geoSync();
    }
    // Storm markers go last so they sit above the coastlines and place names.
    this.loadTropical();
    if (!this.tropicalTimer) this.tropicalTimer = setInterval(() => this.tropicalOn && this.loadTropical(), 15 * 60e3);
  }

  // Coastline and border colours follow the field underneath: white lines
  // vanish on the pale fields (cloud is white, pressure is near-white around
  // 1013 hPa), so those get dark lines with a light casing instead.
  // A preset with `lightBase` draws on a white map: black coast with a soft
  // shadow, dark place names with white outlines, dark wind streaks (the
  // clouds are greys). Everything else is the dark map.
  lightBase() {
    const p = this.preset && PRESETS[this.preset];
    return !!(p && p.lightBase);
  }

  paintBoundaryStyle() {
    const m = this.map;
    if (!m) return;
    const lb = this.lightBase();
    const ap = this.preset && PRESETS[this.preset];
    const light = lb || (LIGHT_FIELDS.has(this.layer) && !(ap && ap.darkBase));
    // The see-through panels go darker over a pale map, or their pale text turns grey on grey (index.html, body.light-map).
    // Mountain hiking draws its own pale terrain colours over the wind layer, so its panels go darker too (its lines stay as they are).
    document.body.classList.toggle("light-map", light || !!(ap && ap.hike));
    const dark = "rgba(0,0,0,", pale = "rgba(255,255,255,";
    const set = (id, color) => { if (m.getLayer(id)) m.setPaintProperty(id, "line-color", color); };
    // The coast is styled the same on the white map as on any other pale field (black line, thin pale halo).
    // A wide translucent dark casing is not used: on the detailed OpenStreetMap coast it overlaps itself at
    // every join and builds up into black spikes.
    const pf = lb || light;
    const coastColor = pf ? dark + "0.95)" : pale + "0.92)";
    const casingColor = pf ? pale + "0.6)" : dark + "0.5)";
    set("coast", coastColor); set("coast-hi", coastColor);
    set("coast-casing", casingColor); set("coast-hi-casing", casingColor);
    // The detailed (OpenStreetMap) coast, from zoom 6: same look, a little heavier as you zoom in.
    const zw = (a, b) => ["interpolate", ["linear"], ["zoom"], 6, a, 9, b];
    const lw = (a, b) => ["interpolate", ["linear"], ["zoom"], 5, a, 9, b];
    set("lake-hi", pf ? dark + "0.85)" : pale + "0.85)");
    set("lake-hi-casing", pf ? pale + "0.55)" : dark + "0.45)");
    if (m.getLayer("lake-hi")) m.setPaintProperty("lake-hi", "line-width", lw(0.45, 0.85));
    if (m.getLayer("lake-hi-casing")) {
      m.setPaintProperty("lake-hi-casing", "line-width", lw(1.1, 1.8));
      m.setPaintProperty("lake-hi-casing", "line-blur", 0);
    }
    if (m.getLayer("coast-hi")) m.setPaintProperty("coast-hi", "line-width", zw(1.1, 1.8));
    if (m.getLayer("coast-hi-casing")) {
      m.setPaintProperty("coast-hi-casing", "line-width", zw(2.2, 3.4));
      m.setPaintProperty("coast-hi-casing", "line-blur", 0);
    }
    // On the white Synoptic map the borders are quiet: thin, mid-grey, no casing,
    // so the coast (black) and the isobars lead and the borders only give context.
    set("admin0", lb ? "rgba(90,98,115,0.4)" : light ? dark + "0.7)" : pale + "0.7)");
    set("admin0-casing", lb ? pale + "0)" : light ? pale + "0.45)" : dark + "0.45)");
    set("admin1", lb ? "rgba(90,98,115,0.22)" : light ? dark + "0.5)" : pale + "0.35)");
    set("admin1-casing", lb ? pale + "0)" : light ? pale + "0.35)" : dark + "0.35)");
    // The detailed (OpenStreetMap) borders, same colours; widths grow with zoom from the swap zoom.
    const hw = (a, b) => ["interpolate", ["linear"], ["zoom"], COAST_SWAP_ZOOM, a, 11, b];
    for (const [id, src] of [["admin0-hi", "admin0"], ["admin0-hi-casing", "admin0-casing"], ["admin1-hi", "admin1"], ["admin1-hi-casing", "admin1-casing"]]) {
      if (!m.getLayer(id)) continue;
      m.setPaintProperty(id, "line-color", m.getPaintProperty(src, "line-color"));
    }
    const hiW = { "admin0-hi": hw(1.3, 2.0), "admin0-hi-casing": hw(2.4, 3.4), "admin1-hi": hw(0.9, 1.4), "admin1-hi-casing": hw(1.6, 2.4) };
    for (const [id, w0] of Object.entries(hiW)) {
      if (!m.getLayer(id)) continue;
      const q = lb ? (id.endsWith("casing") ? hw(0, 0) : id.startsWith("admin0") ? hw(0.6, 0.9) : hw(0.45, 0.7)) : w0;
      m.setPaintProperty(id, "line-width", q);
    }
    const bw = (a, b) => ["interpolate", ["linear"], ["zoom"], 2, a, 8, b];
    if (m.getLayer("admin0")) {
      this.admin0Width = this.admin0Width || m.getPaintProperty("admin0", "line-width");
      m.setPaintProperty("admin0", "line-width", lb ? bw(0.3, 0.6) : this.admin0Width);
    }
    if (m.getLayer("admin1")) {
      this.admin1Width = this.admin1Width || m.getPaintProperty("admin1", "line-width");
      m.setPaintProperty("admin1", "line-width", lb ? bw(0.2, 0.45) : this.admin1Width);
    }
    if (m.getLayer("bg")) m.setPaintProperty("bg", "background-color", lb ? "#ffffff" : "#0b1020");
    const text = (ids, color, halo) => ids.forEach((id) => {
      if (!m.getLayer(id)) return;
      m.setPaintProperty(id, "text-color", color);
      m.setPaintProperty(id, "text-halo-color", halo);
    });
    const ids = (re) => (this.labelLayerIds || []).filter((id) => re.test(id));
    text(ids(/^label-(water|ocean)/), lb ? "rgba(35,70,125,0.95)" : "rgba(170,205,255,0.95)", lb ? "rgba(255,255,255,0.95)" : "rgba(8,14,34,0.9)");
    text(ids(/^label-city/), lb ? "#10131c" : "#fff", lb ? "rgba(255,255,255,0.95)" : "rgba(8,12,24,0.9)");
    for (const [id, hot] of [["label-city-values", false], ["label-city-values-hot", true]])
      if (m.getLayer(id)) m.setLayoutProperty(id, "text-field", placeValueField(lb, hot));
    text(ids(/^label-countries/), lb ? "rgba(40,46,62,0.9)" : "rgba(235,240,252,0.85)", lb ? "rgba(255,255,255,0.9)" : "rgba(8,12,24,0.85)");
    for (const id of ["contour-labels", "contour-extrema"])      // pressure numbers and H / L: white outline on the white map
      if (m.getLayer(id)) m.setPaintProperty(id, "text-halo-color", lb ? "rgba(255,255,255,0.95)" : id === "contour-labels" ? "rgba(8,12,24,0.9)" : "rgba(8,12,24,0.92)");
    this.drawGrid();
  }

  // Text labels: oceans/seas/lakes, countries and cities. They are symbol
  // layers on small GeoJSON point files (./geo/labels-*.json), so MapLibre
  // does the "dynamic" part itself: collision detection drops whatever does
  // not fit, and what is kept changes as you zoom and pan. Natural Earth
  // gives each feature a "show from this zoom" rank (mz, in 256px-tile zoom;
  // this map's zoom is one lower). Zoom cannot be used inside a filter, so
  // features are bucketed by whole mz into one layer each, with that layer's
  // minzoom set. Layers added later win collisions, so buckets go least
  // important first; within a bucket the biggest city wins (sort key).
  addLabels() {
    const map = this.map;
    const geo = (name) => new URL(`geo/${name}.json`, location.href).href;
    // A small dot marks the exact place; it collides together with its name.
    const c = document.createElement("canvas");
    c.width = c.height = 16;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.beginPath(); g.arc(8, 8, 4.5, 0, 7);
    g.fillStyle = "#fff"; g.fill();
    g.lineWidth = 1.8; g.strokeStyle = "rgba(8,12,24,0.85)"; g.stroke();
    map.addImage("city-dot", g.getImageData(0, 0, 16, 16), { pixelRatio: 2 });

    this.addContourLabels();
    this.addHazardLayer();
    this.addHikeLayer();
    this.addFrontLayers();
    this.addLowLayers();
    this.addNightLayers();
    this.scheduleContourLabels();
    const vis = this.labelsOn ? "visible" : "none";
    const halo = (color) => ({ "text-halo-color": color, "text-halo-width": 1.4, "text-halo-blur": 0.4 });
    const add = (layer) => { map.addLayer({ ...layer, layout: { ...layer.layout, visibility: vis } }); this.labelLayerIds.push(layer.id); };
    const bucketZoom = (k) => Math.max(0, k - 1.5);
    const bucket = (k) => ["all", [">=", ["get", "mz"], k], ["<", ["get", "mz"], k + 1]];
    const FONT = ["Open Sans Semibold"];
    // Near full zoom-out the map is a crowd of names: city and sea names fade out
    // from zoom 3 to 2 (oceans too; country names stay, they are what you read at that scale).
    const fadeNear = ["interpolate", ["linear"], ["zoom"], 2, 0, 3, 1];

    // Water first, so cities and countries sit on top of it.
    map.addSource("labels-water", { type: "geojson", data: geo("labels-water") });
    const waterSize = ["match", ["get", "k"],
      "ocean", 15, "sea", 12.5, "gulf", 11, "bay", 11, "strait", 8.5, "lake", 8.5, 10.5];
    for (let k = 9; k >= 1; k--) {
      add({
        id: `label-water-${k}`, type: "symbol", source: "labels-water",
        filter: ["all", ["!=", ["get", "k"], "ocean"], bucket(k)], minzoom: bucketZoom(k),
        layout: {
          "text-field": ["get", "n"], "text-font": FONT, "text-size": waterSize,
          "text-letter-spacing": 0.14, "text-max-width": 6, "text-padding": 4,
          "symbol-sort-key": ["get", "mz"],
        },
        paint: { "text-color": "rgba(170,205,255,0.95)", ...halo("rgba(8,14,34,0.9)"), "text-opacity": fadeNear },
      });
    }
    // Oceans are huge: letter-spaced capitals that fade out once you are in close.
    add({
      id: "label-ocean", type: "symbol", source: "labels-water", filter: ["==", ["get", "k"], "ocean"],
      maxzoom: 5.5,
      layout: { "text-field": ["upcase", ["get", "n"]], "text-font": FONT, "text-size": 11,
                "text-letter-spacing": 0.25, "text-max-width": 8 },
      paint: { "text-color": "rgba(150,190,250,0.85)", ...halo("rgba(8,14,34,0.9)"),
               "text-opacity": ["interpolate", ["linear"], ["zoom"], 2, 0, 3, 1, 4.5, 1, 5.5, 0] },
    });

    map.addSource("labels-cities", { type: "geojson", data: geo("labels-cities") });
    for (let k = 8; k >= 0; k--) {
      add({
        id: `label-city-${k}`, type: "symbol", source: "labels-cities",
        filter: bucket(k), minzoom: bucketZoom(k),
        layout: {
          "icon-image": "city-dot",
          "icon-size": ["case", ["==", ["get", "cap"], 1], 0.8, 0.65],
          "text-field": ["get", "n"], "text-font": FONT,
          "text-size": ["case", ["==", ["get", "cap"], 1], 11, 10],
          "text-variable-anchor": ["right", "left", "top", "bottom"],
          "text-radial-offset": 0.5, "text-max-width": 8, "text-padding": 2,
          "symbol-sort-key": ["-", 0, ["get", "pop"]],
        },
        paint: { "text-color": "#fff", ...halo("rgba(8,12,24,0.9)"), "text-opacity": fadeNear, "icon-opacity": fadeNear },
      });
    }
    // Names with the main layer's value, from PLACE_VALUE_ZOOM. Added after the plain
    // names, so where both want the same spot this one wins. Filled by updatePlaceValues.
    map.addSource("place-values", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    // Places at the preset's hazard level (Heat stress: Very strong UTCI and above) get the warning
    // triangle in place of the dot, and blink. They are a layer of their own so that only they blink.
    const valueLayer = (id, hot) => add({
      id, type: "symbol", source: "place-values", minzoom: PLACE_VALUE_ZOOM,
      filter: hot ? ["==", ["get", "hot"], 1] : ["!=", ["get", "hot"], 1],
      layout: {
        "icon-image": hot ? ["case", ["==", ["get", "x"], 1], "hazard-extreme", "hazard-danger"] : "city-dot",
        "icon-size": hot ? 0.5 : 0.7, "icon-allow-overlap": !!hot,
        "text-field": placeValueField(false, hot),
        "text-font": FONT, "text-size": 10.5, "text-line-height": 1.15,
        "text-variable-anchor": ["right", "left", "top", "bottom"], "text-justify": "auto",
        "text-radial-offset": hot ? 0.95 : 0.55, "text-max-width": 9, "text-padding": 3,
        "symbol-sort-key": ["-", 0, ["get", "pop"]],
      },
      paint: { "text-color": "#fff", ...halo("rgba(8,12,24,0.92)") },
    });
    valueLayer("label-city-values", false);
    valueLayer("label-city-values-hot", true);
    // Blink: on for 0.6 s, dim for 0.4 s. Paint only, so no re-layout; reduced motion gets steady marks.
    if (!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) {
      let lit = true;
      this.placeBlink = setInterval(() => {
        if (!this.pvHot || document.hidden || !map.getLayer("label-city-values-hot")) return;
        const on = (performance.now() % 1000) < 600;
        if (on === lit) return;
        lit = on;
        map.setPaintProperty("label-city-values-hot", "icon-opacity", on ? 1 : 0.15);
        map.setPaintProperty("label-city-values-hot", "text-opacity", on ? 1 : 0.35);
      }, 100);
    }
    // Countries sit above cities (added last, so they win collisions) and fade
    // out by zoom 7. Small states only appear once there is room for them.
    map.addSource("labels-countries", { type: "geojson", data: geo("labels-countries") });
    for (const [id, filter, minzoom] of [
      ["label-countries-minor", [">=", ["get", "r"], 4], 4],
      ["label-countries", ["<", ["get", "r"], 4], 2.2],
    ]) {
      add({
        id, type: "symbol", source: "labels-countries", filter, minzoom, maxzoom: 7,
        layout: {
          "text-field": ["upcase", ["get", "n"]], "text-font": FONT, "text-letter-spacing": 0.1,
          "text-size": ["interpolate", ["linear"], ["zoom"], 2, 10, 6, 14], "text-max-width": 7,
          "symbol-sort-key": ["get", "r"],
        },
        paint: { "text-color": "rgba(235,240,252,0.85)", ...halo("rgba(8,12,24,0.85)"),
                 "text-opacity": ["interpolate", ["linear"], ["zoom"], minzoom, 0, minzoom + 0.8, 1, 6, 1, 7, 0] },
      });
    }
    this.paintBoundaryStyle();               // the labels were just created: give them the current theme
  }

  showLabels(visible) {
    this.placeValuesSoon();
    const v = visible ? "visible" : "none";
    for (const id of this.labelLayerIds) {
      if (this.map.getLayer(id)) this.map.setLayoutProperty(id, "visibility", v);
    }
  }

  // --- radar overlay ------------------------------------------------------
  // Toggled by the "Radar" button, or by ?radar=1 / #radar=1 in the
  // URL (handled from WeatherLayer.render, the same way boundariesPending is,
  // since sources can only be added once the map's style has loaded).
  // Everything this fetches is under ${DATA}/radar/: it never calls BMKG
  // directly. See pipeline/bmkg_radar.py.
  setRadar(on) {
    this.radarOn = on;
    if (this.radarBtn) this.radarBtn.setAttribute("aria-pressed", String(on));
    if (on) {
      if (this.radarLoaded) this.showRadar(true);
      else if (!this.radarLoading) this.loadRadarLayers();
    } else if (this.radarLoaded) {
      this.showRadar(false);
    }
    this.writeURL();
    this.paintLegend();
    this.paintCredit();
  }

  // --- satellite overlay (Himawari-9 infrared) ------------------------------
  // The image is Web Mercator, so MapLibre can place it from four lon/lat
  // corners with no distortion. It sits above the weather field, below the
  // radar demo and the coastline, so the coast stays readable on top of it.
  setSatellite(on) {
    this.satOn = on;
    if (this.satBtn) this.satBtn.setAttribute("aria-pressed", String(on));
    if (this.satOpacity) this.satOpacity.hidden = !on;
    if (on) {
      if (this.satLoaded) this.rebuildAxis({ toLatestSat: true });   // jump to "now"
      else if (!this.satLoading) this.loadSatellite({ toLatestSat: true });
    } else if (this.satLoaded) {
      this.showSatellite(false);
      this.rebuildAxis();                                          // back to the forecast axis
    }
    this.writeURL();
    this.paintLegend();
    this.paintCredit();
  }

  showSatellite(visible) {
    for (const id of this.satLayerIds || [])
      if (this.map.getLayer(id)) this.map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
  }

  satCoordinates(bounds) {
    const { west, south, east, north } = bounds;
    return [[west, north], [east, north], [east, south], [west, south]];
  }

  // Newest manifest: the global mosaic when it is published, else the
  // Himawari-only one.
  async fetchSatManifest() {
    let m;
    try { m = await this.fetchJSON(`${DATA}/sat/global.json`); }
    catch { m = await this.fetchJSON(`${DATA}/sat/manifest.json`); }
    return satNormalise(m);
  }

  // Show the satellite frame that belongs to this slider entry, or hide the
  // layer when the slider is on a forecast time (there is no image for the
  // future). Frames are fetched and decoded off-screen first and the latest
  // request wins, so dragging the slider does not queue up a stack of 4 MB
  // downloads and never shows a half-loaded picture.
  // Which tiles of a frame the current view needs: those that overlap the map
  // (plus a margin of 15% of its width), so a visitor to Indonesia fetches one or
  // two of the four longitude tiles, not all. The others are fetched when the
  // view moves or zooms out (see the moveend handler).
  satWanted(frame) {
    const all = frame.tiles.map((_, i) => i);
    if (!this.map) return all;
    const b = this.map.getBounds();
    const span = b.getEast() - b.getWest();
    if (span >= 300) return all;
    const pad = Math.max(2, span * 0.15);
    const w = b.getWest() - pad, e = b.getEast() + pad;
    // The view may sit on another copy of the world: test it shifted by whole turns.
    const hit = (t) => {
      for (let k = -2; k <= 2; k++) if (t.bounds.east > w + 360 * k && t.bounds.west < e + 360 * k) return true;
      return false;
    };
    return all.filter((i) => hit(frame.tiles[i]));
  }

  // Fetch and decode one tile once; the promise is kept so the slider, the play
  // loop and the prefetch share a download. satReady holds the tiles that are in
  // the browser cache.
  satTile(t) {
    if (!this.satFetched) { this.satFetched = new Map(); this.satReady = new Set(); }
    let p = this.satFetched.get(t.image);
    if (!p) {
      p = new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve(`${DATA}/sat/${t.image}`);
        img.onerror = () => reject(new Error(`failed to load ${t.image}`));
        img.src = `${DATA}/sat/${t.image}`;
      });
      p.then(() => this.satReady.add(t.image), () => this.satFetched.delete(t.image));
      this.satFetched.set(t.image, p);
    }
    return p;
  }

  // The wanted tiles of a frame: resolves to [{i, url}].
  satFetch(frame) {
    return Promise.all(this.satWanted(frame).map((i) => this.satTile(frame.tiles[i]).then((url) => ({ i, url }))));
  }

  satFrameReady(frame) {
    return this.satWanted(frame).every((i) => this.satReady && this.satReady.has(frame.tiles[i].image));
  }

  // Is everything needed to draw slider position p already loaded? Starts the
  // missing downloads as a side effect. Forecast fields need the step below and
  // the step above (they are blended); a satellite entry needs its whole frame.
  readyAt(p) {
    if (this.axisMjo) return true;
    const n = this.axis.length;
    const entry = this.axis[Math.max(0, Math.min(n - 1, Math.round(p)))];
    let ok = true;
    if (entry.kind === "sat" && this.satOn && this.satLoaded) {
      this.satFetch(entry.frame).catch(() => {
        if (this.satBad.has(entry.frame.image)) return;
        this.satBad.add(entry.frame.image);
        this.rebuildAxis();
      });
      if (!this.satFrameReady(entry.frame)) ok = false;
    }
    const i = Math.floor(p), j = Math.min(i + 1, n - 1);
    const si = this.axis[i].si + (this.axis[j].si - this.axis[i].si) * (p - i);
    const lo = Math.floor(si);
    const names = new Set();
    for (const item of this.renderStack()) {
      const n = item.kind === "particles" ? item.layer : dataOf(item);
      names.add(this.fieldSource(n)); names.add(n);
      if (item.ptype) names.add(this.typeSource());
    }
    for (const name of names) {
      if (!this.manifest.layers[name]) continue;
      if (!this.textureFor(name, lo)) ok = false;
      if (!this.textureFor(name, lo + 1)) ok = false;
    }
    return ok;
  }

  applySatelliteTime(entry) {
    if (!this.satOn || !this.satLoaded || !this.map) return;
    const frame = entry && entry.kind === "sat" ? entry.frame : null;
    if (!frame) {
      this.showSatellite(false);
      if (this.satFrame) { this.satFrame = null; this.paintLegend(); }
      return;
    }
    // What each tile layer is showing, so a tile that is not on this frame's
    // image (not yet fetched, or left over from another time) stays hidden
    // instead of showing a different time next to the rest of the mosaic.
    const shown = this.satTileShown || (this.satTileShown = []);
    const sync = () => {
      frame.tiles.forEach((t, i) => {
        const id = `sat-${i}`;
        if (this.map.getLayer(id))
          this.map.setLayoutProperty(id, "visibility", shown[i] === t.image ? "visible" : "none");
      });
    };
    const wanted = this.satWanted(frame);
    if (wanted.every((i) => shown[i] === frame.tiles[i].image)) {
      sync();
      if (this.satFrame !== frame) { this.satFrame = frame; this.paintLegend(); }
      return;
    }
    sync();
    const token = ++this.satSwap;
    // The wanted tiles are fetched first and swapped in together, so the part
    // of the mosaic in view never shows two different times.
    this.satFetch(frame).then((tiles) => {
      if (token !== this.satSwap) return;                // a newer request superseded this one
      for (const { i, url } of tiles) {
        const src = this.map.getSource(`sat-${i}`);
        if (src) src.updateImage({ url, coordinates: this.satCoordinates(frame.tiles[i].bounds) });
        shown[i] = frame.tiles[i].image;
      }
      sync();
      this.satShown = frame;
      this.satFrame = frame;
      this.paintLegend();
    }).catch(() => {
      if (token !== this.satSwap) return;
      console.warn("satellite frame failed to load, dropping it from the slider", frame.image);
      this.satBad.add(frame.image);
      this.rebuildAxis();
    });
  }

  async loadSatellite({ toLatestSat = false } = {}) {
    this.satLoading = true;
    try {
      const m = await this.fetchSatManifest();
      if (!m.frames || !m.frames.length) throw new Error("no satellite frames published yet");
      this.satManifest = m;
      const latest = m.frames[m.frames.length - 1];
      this.satTileShown = [];
      const before = this.radarLayerIds.length && this.map.getLayer(this.radarLayerIds[0])
        ? this.radarLayerIds[0]
        : (this.map.getLayer("coast-casing") ? "coast-casing" : undefined);
      // One image source and layer per tile; a single-image manifest has one.
      const tileCount = Math.max(...m.frames.map((f) => f.tiles.length));
      this.satLayerIds = [];
      for (let i = 0; i < tileCount; i++) {
        const t = latest.tiles[Math.min(i, latest.tiles.length - 1)];
        // A 1x1 transparent placeholder: the real image is fetched only when the
        // view needs this tile (applySatelliteTime).
        this.map.addSource(`sat-${i}`, {
          type: "image", url: SAT_BLANK, coordinates: this.satCoordinates(t.bounds),
        });
        this.map.addLayer({
          id: `sat-${i}`, type: "raster", source: `sat-${i}`,
          paint: { "raster-opacity": this.satOpacity ? +this.satOpacity.value / 100 : 1, "raster-fade-duration": 0 },
          layout: { visibility: "none" },     // applySatelliteTime shows it on a satellite entry
        }, before);
        this.satLayerIds.push(`sat-${i}`);
      }
      this.satLoaded = true;
      // On a plain page load (no time in the URL) start at the newest image.
      this.rebuildAxis({ toLatestSat: toLatestSat || !this.stepFromURL });
      // New frame every ten minutes: look again every few.
      setInterval(() => this.refreshSatellite(), 5 * 60e3);
    } catch (err) {
      console.warn("satellite layer unavailable", err);
      this.satOn = false;
      if (this.satBtn) {
        this.satBtn.setAttribute("aria-pressed", "false");
        this.satBtn.dataset.tip = "Satellite IR: not available right now";
      }
      if (this.satOpacity) this.satOpacity.hidden = true;
      this.writeURL();
    } finally {
      this.satLoading = false;
      this.paintLegend();
      this.paintCredit();
    }
  }

  async refreshSatellite() {
    if (!this.satOn || !this.satLoaded) return;
    try {
      const m = await this.fetchSatManifest();
      const last = (x) => x.frames && x.frames[x.frames.length - 1];
      const before = last(this.satManifest), after = last(m);
      if (!after || (before && after.t === before.t)) return;
      // If the slider was sitting on the newest frame, follow it to the new one.
      const cur = this.axis[Math.round(this.pos)];
      const following = cur.kind === "sat" && before && cur.frame.t === before.t;
      this.satManifest = m;
      this.rebuildAxis({ toLatestSat: following });
    } catch (err) {
      console.warn("satellite refresh failed; keeping the current frames", err);
    }
  }

  // --- MJO monitor (observed OLR anomaly) -----------------------------------
  // pipeline/olr_anom.py publishes olr/manifest.json: one coloured Web Mercator
  // image per day (the OLR anomaly), the colour table, and a Hovmoeller (time x
  // longitude, 15S-15N) as plain numbers. The panel draws the Hovmoeller itself
  // from those numbers and the same colour table; a click on it picks the day
  // the map shows. Nothing here touches the forecast time axis: these are past
  // observations, a day at a time.
  async probeMjo() {
    try {
      const m = await this.fetchJSON(`${DATA}/olr/manifest.json`);
      if (!m.days || !m.days.length || !m.hovmoeller || !m.bounds) throw new Error("empty OLR manifest");
      this.mjoManifest = m;
      this.mjoDay = this.mjoLastObserved(m);
      if (this.mjoBtn) { this.mjoBtn.hidden = false; this.mjoSep.hidden = false; }
    } catch {
      // Not published (yet): the button stays hidden and ?mjo=1 is ignored.
      this.mjoManifest = null;
      if (this.mjoOn) { this.mjoOn = false; this.writeURL(); }
    }
  }

  // Index of the newest observed day: the forecast days (a forecast of the next two weeks, when the pipeline
  // has one) come after it and are not where the monitor opens.
  mjoLastObserved(m) {
    let i = m.days.length - 1;
    while (i > 0 && m.days[i].forecast) i--;
    return i;
  }

  setMjo(on) {
    this.mjoOn = on;
    if (this.mjoBtn) this.mjoBtn.setAttribute("aria-pressed", String(on));
    this.applyMjoBox();
    if (on) {
      if (this.mjoLoaded) { this.showMjo(true); this.paintMjoPanel(); }
      else if (!this.mjoLoading) this.loadMjo();
    } else if (this.mjoLoaded) {
      this.showMjo(false);
    }
    // Turning the data off by its own button also leaves the preset that is built on it.
    if (!on && this.preset && PRESETS[this.preset].observed === "mjo") this.setPreset(null);
    this.refreshAxis();
    this.writeURL();
    this.paintCredit();
  }

  showMjo(visible) {
    if (!this.map) return;
    if (this.map.getLayer("mjo")) this.map.setLayoutProperty("mjo", "visibility", visible && this.mjoShade ? "visible" : "none");
    for (const id of ["mjo-waves-neg", "mjo-waves-pos", "mjo-waves-name"])
      if (this.map.getLayer(id)) this.map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
    if (visible) this.applyWaves();
  }

  // Only the waves that are switched on are drawn.
  applyWaves() {
    if (!this.map) return;
    const on = Object.keys(this.waveOn).filter((k) => this.waveOn[k]);
    for (const [id, sign] of [["mjo-waves-neg", "neg"], ["mjo-waves-pos", "pos"]])
      if (this.map.getLayer(id)) this.map.setFilter(id, ["all", ["==", ["get", "sign"], sign], ["in", ["get", "wave"], ["literal", on]], WAVE_STRONG_ENOUGH]);
    if (this.map.getLayer("mjo-waves-name"))
      this.map.setFilter("mjo-waves-name", ["all", ["in", ["get", "wave"], ["literal", on]], WAVE_NAMED]);
    this.mjoMarker();
    this.paintWaveKey();
    this.paintMjoContours();
  }

  // Isolines for day i: one small JSON file a day, fetched when that day is picked and kept.
  async showWaveLines(i) {
    const m = this.mjoManifest;
    const src = this.map && this.map.getSource("mjo-waves");
    if (!m || !m.waves || !src) return;
    const day = m.days[i];
    if (!day.waves) { src.setData({ type: "FeatureCollection", features: [] }); return; }
    const token = ++this.waveSwap;
    try {
      let d = this.waveCache.get(day.waves);
      if (!d) { d = await this.fetchJSON(`${DATA}/olr/${day.waves}`); this.waveCache.set(day.waves, d); }
      if (token !== this.waveSwap) return;
      const features = [];
      for (const [wave, set] of Object.entries(d.waves)) {
        const prov = i >= m.days.length - (m.waves.provisional_days[wave] || 0);
        for (const l of set.lines)
          for (const run of fadeRuns(l.c))
            features.push({ type: "Feature", properties: { wave, v: l.v, sign: l.v < 0 ? "neg" : "pos", prov, fc: !!day.forecast, a: run.level / WAVE_FADE_STEPS },
                            geometry: { type: "LineString", coordinates: run.coords } });
      }
      src.setData({ type: "FeatureCollection", features });
    } catch (err) {
      console.warn("wave isolines unavailable for", day.date, err);
    }
  }

  // Under the diagram: one on/off button for each wave (its line sample in the colour it is drawn in, solid or
  // dashed as on the map) and one for the cyclone marks, then what solid and dashed mean.
  paintWaveKey() {
    const m = this.mjoManifest, el = document.querySelector("#mjo [data-wavekey]");
    if (!el || !m) return;
    const t = (en, idText) => this.tr(en, idText);
    const sample = (c, dash) => `<svg width="22" height="8" aria-hidden="true"><line x1="1" y1="4" x2="21" y2="4" stroke="${c}" stroke-width="2" stroke-linecap="round"${dash ? ' stroke-dasharray="4 3"' : ""}/></svg>`;
    const waves = m.waves ? m.waves.order : [];
    el.innerHTML = waves.map((k) =>
      `<button type="button" data-wave="${k}" aria-pressed="${this.waveOn[k]}" title="${escapeHTML(t(`${m.waves.labels[k]} wave isolines: press to ${this.waveOn[k] ? "hide" : "show"}. Thin from ${WAVE_EDGES[k][0]}, medium from ${WAVE_EDGES[k][1]}, thick from ${WAVE_EDGES[k][2]} W m⁻²; weaker lines are not drawn.`,
        `Garis gelombang ${m.waves.labels[k]}: tekan untuk ${this.waveOn[k] ? "menyembunyikan" : "menampilkan"}. Tipis dari ${WAVE_EDGES[k][0]}, sedang dari ${WAVE_EDGES[k][1]}, tebal dari ${WAVE_EDGES[k][2]} W m⁻²; garis yang lebih lemah tidak digambar.`))}">${sample(WAVE_COLOUR[k], false)}${escapeHTML(m.waves.labels[k])} <small>${escapeHTML(m.waves.interval[k])}</small></button>`).join("") +
      (m.days.some((d) => d.wimage) ? `<button type="button" data-shade aria-pressed="${this.shadeIsWaves()}" title="${escapeHTML(t(`Map shading: ${this.shadeIsWaves() ? "the four waves added together. Press for the total OLR anomaly." : "the total OLR anomaly. Press to shade only the four waves added together."}`,
        `Bayangan peta: ${this.shadeIsWaves() ? "keempat gelombang dijumlahkan. Tekan untuk anomali OLR total." : "anomali OLR total. Tekan untuk hanya menampilkan jumlah keempat gelombang."}`))}">${t("Waves only", "Hanya gelombang")}</button>` : "") +
      (m.chi ? `<button type="button" data-chi aria-pressed="${this.chiOn}" title="${escapeHTML(chiTitle(this.chiOn, this.hikeLang === "id"))}">${t(CHI_LABEL, CHI_LABEL_ID)}</button>` : "") +
      `<button type="button" data-cyclones aria-pressed="${this.cyclonesOn}" title="${escapeHTML(t(`Tropical cyclone marks: press to ${this.cyclonesOn ? "hide" : "show"}`, `Tanda siklon tropis: tekan untuk ${this.cyclonesOn ? "menyembunyikan" : "menampilkan"}`))}">${stormGlyphSVG(false, 14, CYCLONE_FILL, "#fff")}${t("Cyclones", "Siklon")}</button>` +
      (waves.length ? `<span class="sd">${sample("#46526e", false)}${t("more convection", "konveksi lebih banyak")} ${sample("#46526e", true)}${t("less", "lebih sedikit")}</span><span class="sd" style="flex-wrap:wrap;white-space:normal;gap:3px 8px">${t("Thicker = stronger for that wave:", "Lebih tebal = lebih kuat untuk gelombang itu:")} ${WAVE_PX.map((px) => `<svg width="18" height="8" aria-hidden="true"><line x1="1" y1="4" x2="17" y2="4" stroke="#46526e" stroke-width="${px}" stroke-linecap="round"/></svg>`).join(" ")} · ${t("weakest lines hidden (limits in the button tooltips)", "garis terlemah disembunyikan (batasnya ada di tooltip tombol)")}</span>` : "") +
      (m.chi && this.chiOn ? `<span class="sd" style="flex-wrap:wrap;white-space:normal">${t("Particles: the MJO's own wind at 200 hPa (about 12 km), air flowing out of the convective centre and back in elsewhere, from the velocity potential χ of ERA5 and IFS winds. A model diagnostic of a few m/s, not an observation or a forecast to plan by.",
        "Partikel: angin MJO sendiri pada 200 hPa (sekitar 12 km), udara mengalir keluar dari pusat konveksi dan masuk kembali di tempat lain, dari potensial kecepatan χ angin ERA5 dan IFS. Diagnostik model beberapa m/detik, bukan pengamatan atau prakiraan untuk dijadikan acuan.")}</span>` : "");
    el.onclick = (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.shade !== undefined) {
        this.setShadeWaves(!this.shadeWaves);
        return;
      }
      if (b.dataset.chi !== undefined) {
        this.chiOn = !this.chiOn;
        if (this.paintBoxButton) this.paintBoxButton();
        this.paintWaveKey();
        this.writeURL();
        this.map && this.map.triggerRepaint();
        return;
      }
      if (b.dataset.wave) {
        const k = b.dataset.wave;
        this.waveOn[k] = !this.waveOn[k];
        this.applyWaves();
        if (this.paintBoxButton) this.paintBoxButton();
      } else {
        this.cyclonesOn = !this.cyclonesOn;
        this.paintMjoCyclones();
        this.paintWaveKey();
      }
      this.writeURL();
    };
  }

  async loadMjo() {
    this.mjoLoading = true;
    try {
      await this.mjoProbe;
      const m = this.mjoManifest;
      if (!m) throw new Error("no OLR data published");
      const b = m.bounds;
      if (!this.map.getSource("mjo")) {
        this.map.addSource("mjo", {
          type: "image", url: SAT_BLANK,
          coordinates: [[b.west, b.north], [b.east, b.north], [b.east, b.south], [b.west, b.south]],
        });
        this.map.addLayer({
          id: "mjo", type: "raster", source: "mjo",
          paint: { "raster-opacity": 0.9, "raster-fade-duration": 0 },
          layout: { visibility: "none" },
        }, this.map.getLayer("coast-casing") ? "coast-casing" : undefined);
      }
      if (m.waves && !this.map.getSource("mjo-waves")) {
        this.map.addSource("mjo-waves", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        const colour = ["match", ["get", "wave"], ...Object.entries(WAVE_COLOUR).flat(), "#000"];
        const width = WAVE_WIDTH_EXPR;
        const opacity = ["*", ["case", ["get", "prov"], 0.4, ["get", "fc"], 0.7, 0.95], ["get", "a"]];   // forecast days fainter, the edge of the forecast faintest
        const before = this.map.getLayer("coast-casing") ? "coast-casing" : undefined;
        // Solid where convection is enhanced (negative OLR), dashed where it is suppressed.
        this.map.addLayer({ id: "mjo-waves-neg", type: "line", source: "mjo-waves", filter: ["all", ["==", ["get", "sign"], "neg"], WAVE_STRONG_ENOUGH],
          layout: { "line-join": "round", "line-cap": "round", visibility: "none" },
          paint: { "line-color": colour, "line-width": width, "line-opacity": opacity } }, before);
        this.map.addLayer({ id: "mjo-waves-pos", type: "line", source: "mjo-waves", filter: ["all", ["==", ["get", "sign"], "pos"], WAVE_STRONG_ENOUGH],
          layout: { "line-join": "round", visibility: "none" },
          paint: { "line-color": colour, "line-width": width, "line-opacity": opacity, "line-dasharray": [2.2, 2.2] } }, before);
        // The wave's name written along its medium and thick lines, above the line, in the line's colour: a text mark
        // so the colours need not be matched against the buttons. Far apart (symbol-spacing), faded as the lines are.
        this.map.addLayer({ id: "mjo-waves-name", type: "symbol", source: "mjo-waves", filter: WAVE_NAMED,
          layout: { "symbol-placement": "line", "symbol-spacing": 380, "text-field": ["match", ["get", "wave"], ...Object.entries(WAVE_NAME).flat(), ""],
            "text-font": ["Open Sans Semibold"], "text-size": 12, "text-offset": [0, -0.7], "text-max-angle": 40, "text-padding": 4,
            "text-letter-spacing": 0.04, visibility: "none" },
          paint: { "text-color": colour, "text-halo-color": "rgba(255,255,255,.9)", "text-halo-width": 1.6, "text-opacity": opacity } });
      }
      this.mjoLoaded = true;
      // Best-track cyclone positions for the whole window (optional; the diagram works without them).
      this.fetchJSON(`${DATA}/olr/cyclones.json`).then((d) => { this.ibtracs = d; this.paintMjoCyclones(); this.paintCredit(); }).catch(() => {});
      if (m.waves && m.waves.hovmoeller) {            // the waves' own diagram; the anomaly's contours show until it arrives
        this.fetchJSON(`${DATA}/olr/${m.waves.hovmoeller}`).then((d) => { this.waveHov = d; this.paintMjoContours(); })
          .catch((err) => console.warn("wave diagram unavailable", err));
      }
      this.mjoDay = Math.min(this.mjoDay, m.days.length - 1);
      this.applyMjoBox();
      this.paintMjoPanel();
      if (this.hovBand) this.selectHovBand(this.hovBand);          // a #band= link
      if (this.paintBoxButton) this.paintBoxButton();
      this.paintLegend();
      this.selectMjoDay(this.mjoDay);
      this.showMjo(this.mjoOn);
      this.refreshAxis();
    } catch (err) {
      console.warn("MJO layer unavailable", err);
      this.mjoOn = false;
      if (this.mjoBtn) { this.mjoBtn.setAttribute("aria-pressed", "false"); this.mjoBtn.hidden = true; this.mjoSep.hidden = true; }
      document.getElementById("mjo").hidden = true;
      this.writeURL();
    } finally {
      this.mjoLoading = false;
      this.paintCredit();
    }
  }

  // Show day i on the map and move the marker and slider in the panel.
  selectMjoDay(i) {
    const m = this.mjoManifest;
    if (!m || !this.map) return;
    this.mjoDay = Math.max(0, Math.min(m.days.length - 1, i));
    const day = m.days[this.mjoDay];
    const b = m.bounds;
    const src = this.map.getSource("mjo");
    // Same pattern as the satellite tiles: the newest request wins.
    const token = ++this.mjoSwap;
    const img = new Image();
    img.onload = () => {
      if (token !== this.mjoSwap || !src) return;
      src.updateImage({
        url: img.src, coordinates: [[b.west, b.north], [b.east, b.north], [b.east, b.south], [b.west, b.south]],
      });
    };
    img.onerror = () => console.warn("OLR image failed to load", day.image);
    img.src = `${DATA}/olr/${this.shadeIsWaves() && day.wimage ? day.wimage : day.image}`;
    this.showWaveLines(this.mjoDay);
    this.mjoMarker();
  }

  // The whole MJO monitor box (diagram, day slider, colour key, notes) can be switched off with the Monitor
  // button of the Convection preset; the map overlay stays. The MJO button on its own always shows the box:
  // there is no switch there, so a choice made in the preset must not hide it for good.
  boxVisible() {
    return this.boxOn || !(this.preset && PRESETS[this.preset].observed === "mjo");
  }

  applyMjoBox() {
    const panel = document.getElementById("mjo");
    if (!panel) return;
    const show = this.mjoOn && this.boxVisible();
    panel.hidden = !show;
    // On wide screens the box is its own column at the left and the map takes the rest (see body.mjo-col).
    document.body.classList.toggle("mjo-col", show);
    if (this.map) requestAnimationFrame(() => this.map.resize());
  }

  // The latitude band now shown: null for the published default (the manifest's own diagram), else a band whose file has
  // been fetched. A band id the manifest does not list, or whose file has not arrived, counts as the default.
  mjoBand() {
    const m = this.mjoManifest;
    if (!m || !this.hovBand || this.hovBand === m.hov_default) return null;
    const b = (m.hov_bands || []).find((x) => x.id === this.hovBand);
    return b && this.bandData.has(b.id) ? { ...b, data: this.bandData.get(b.id) } : null;
  }

  // The diagrams with longitude 0 at the left edge (cached; the published grids start at the date line).
  mjoHov() {
    const m = this.mjoManifest;
    if (!m) return null;
    const band = this.mjoBand();
    const h = band ? { ...m.hovmoeller, lat_band: band.data.lat_band, values: band.data.values, _band: band.id } : m.hovmoeller;
    const key = band ? band.data : m.hovmoeller;
    if (!this.hovRot || this.hovRot.src !== key) {
      this.hovRot = { src: key, h: { ...h, values: rotateLon(h.values, h.lon0 - h.dlon / 2, h.dlon), lon0: h.dlon / 2 } };
    }
    return this.hovRot.h;
  }

  mjoWaveHov() {
    let wh = this.waveHov;
    if (!wh) return null;
    const band = this.mjoBand();
    if (band && band.data.waves) wh = band.data.waves.view || (band.data.waves.view = { ...wh, lat_band: band.data.lat_band, values: band.data.waves.values });
    if (!this.waveRot || this.waveRot.src !== wh) {
      const values = {};
      for (const [k, rows] of Object.entries(wh.values)) values[k] = rotateLon(rows, wh.lon0 - wh.dlon / 2, wh.dlon);
      this.waveRot = { src: wh, h: { ...wh, values, lon0: wh.dlon / 2 } };
    }
    return this.waveRot.h;
  }

  // Pick the latitude band of the diagram: fetch its file the first time, then redraw the shading, the lines and the notes.
  async selectHovBand(id) {
    const m = this.mjoManifest;
    if (!m) return;
    if (!(m.hov_bands || []).some((b) => b.id === id)) { this.hovBand = null; return; }
    const b = m.hov_bands.find((x) => x.id === id);
    const panel = document.getElementById("mjo");
    if (b.file && !this.bandData.has(id)) {
      if (panel) panel.classList.add("band-loading");
      try { this.bandData.set(id, await this.fetchJSON(`${DATA}/olr/${b.file}`)); }
      catch (err) { console.warn("latitude band unavailable", id, err); if (panel) panel.classList.remove("band-loading"); return; }
      if (panel) panel.classList.remove("band-loading");
    }
    this.hovBand = id === m.hov_default ? null : id;
    this.paintBandView();
    this.writeURL();
  }

  // What changes with the band: the buttons, the diagram's label, the shading, the lines and the latitude note.
  paintBandView() {
    const m = this.mjoManifest, panel = document.getElementById("mjo");
    if (!m || !panel || !m.hov_bands) return;
    const h = this.mjoHov(), id = this.hovBand || m.hov_default, b = m.hov_bands.find((x) => x.id === id);
    panel.querySelectorAll(".bandsel button").forEach((el) => el.setAttribute("aria-pressed", String(el.dataset.band === id)));
    const cv = panel.querySelector("canvas");
    if (cv) cv.setAttribute("aria-label", this.tr(`Time-longitude diagram of the OLR anomaly, ${b.label}, time running downward`, `Diagram waktu-bujur anomali OLR, ${this.bandLabel(b)}, waktu berjalan ke bawah`));
    const note = panel.querySelector(".lat");
    if (note) note.innerHTML = this.bandNote(b);
    this.paintMjoShading(h);
    this.paintMjoContours();
  }

  bandLabel(b) {
    return this.hikeLang === "id" ? b.label.replace(/ to /, " hingga ").replace(/S\b/g, "LS").replace(/N\b/g, "LU") : b.label;
  }

  bandNote(b) {
    const straddles = b.lat_band[0] < 0 && b.lat_band[1] > 0;
    if (this.hikeLang === "id") {
      return `Lintang: diagram ini adalah anomali OLR dirata-rata di <b>${escapeHTML(this.bandLabel(b))}</b>, satu pita untuk seluruh diagram, bukan satu lintang tunggal. ` +
        `${escapeHTML(BAND_HINT_ID[b.id] || "")} Gelombang Rossby-gravitasi campuran ${straddles ? "dirata-rata hanya pada separuh utara pita, karena utara dan selatan saling meniadakan" : "dirata-rata pada seluruh pita sesuai penyaringnya (tandanya berlawanan di utara dan selatan ekuator)"}. Peta sendiri menampilkan setiap lintang.`;
    }
    return `Latitude: the diagram is the OLR anomaly averaged over <b>${escapeHTML(b.label)}</b>, one band for the whole chart, not a single latitude. ` +
      `${escapeHTML(BAND_HINT[b.id] || "")} Mixed Rossby-gravity waves are ${straddles ? "averaged over the northern half of the band only, because north and south cancel" : "averaged over the whole band as filtered (their sign is opposite north and south of the equator)"}. The map shows every latitude.`;
  }

  // Tropical cyclones as marks for the diagram: one a day for each storm. Warned storms from the positions the
  // map keeps (JTWC and NHC: the last few days, today, and the forecast), plus, for the days before them,
  // the best-track positions in olr/cyclones.json (NOAA IBTrACS, if published); an IBTrACS position within
  // 12 degrees of a JTWC/NHC one on the same day is left out, so a storm is not marked twice.
  mjoCyclones() {
    const m = this.mjoManifest;
    if (!m) return [];
    // Only storms of the last few days (the newest 5 observed days, and the forecast days after them) are marked:
    // the monitor is about now, not a record of the season.
    const lastObs = m.days.length - 1 - (m.forecast_days || 0);
    const idx = new Map(m.days.map((d, i) => [d.date, i]).filter(([, i]) => i > lastObs - CYCLONE_DAYS));
    const out = [];
    for (const s of (this.tropical && this.tropical.systems) || []) {
      if (s.kind !== "tc") continue;
      const pts = [...(s.past || []).map((p) => ({ lat: p[0], lon: p[1], t: p[2], kt: p[3] })),
        { lat: s.lat, lon: s.lon, t: s.t, kt: s.wind_kt_max ?? s.wind_kt },
        ...(s.forecast || []).map((f) => ({ lat: f.lat, lon: f.lon, t: f.t, kt: f.kt, fc: true }))];
      const perDay = new Map();
      for (const p of pts) if (p.t && idx.has(p.t.slice(0, 10))) perDay.set(p.t.slice(0, 10), p);
      for (const [date, p] of perDay) out.push({ i: idx.get(date), lon: ((p.lon % 360) + 360) % 360, lat: p.lat, name: s.name || s.id, kt: p.kt, fc: !!p.fc, src: "jtwc" });
    }
    const near = (a, b) => Math.abs(((a.lon - b.lon + 540) % 360) - 180) < 12 && Math.abs(a.lat - b.lat) < 12;
    const warned = out.slice();
    for (const e of (this.ibtracs && this.ibtracs.events) || []) {
      if (!idx.has(e.d)) continue;
      const c = { i: idx.get(e.d), lon: ((e.lon % 360) + 360) % 360, lat: e.lat, name: e.name || e.sid, kt: e.kt, fc: false, src: "ibtracs" };
      if (!warned.some((w) => w.i === c.i && near(w, c))) out.push(c);
    }
    return out;
  }

  paintMjoCyclones() {
    const layer = document.querySelector("#mjo .cyl"), key = document.querySelector("#mjo [data-cyk]");
    const m = this.mjoManifest;
    if (!layer || !m) return;
    const n = m.days.length, list = this.cyclonesOn ? this.mjoCyclones() : [];
    this.mjoCy = list;
    if (key) key.hidden = !this.cyclonesOn;
    // The newest observed mark of each named storm also carries its name.
    const newest = new Map();
    for (const c of list) if (!c.fc && !/^\d{7}[NS]/.test(c.name) && (!newest.has(c.name) || c.i > newest.get(c.name).i)) newest.set(c.name, c);
    const labels = [...newest.values()].map((c) => `<span class="cn${c.lon > 270 ? " l" : ""}" style="left:${(c.lon / 360) * 100}%;top:${((c.i + 0.5) / n) * 100}%">${escapeHTML(c.name)}</span>`).join("");
    layer.innerHTML = labels + list.map((c) => `<span class="cy${c.fc ? " fc" : ""}" style="left:${(c.lon / 360) * 100}%;top:${((c.i + 0.5) / n) * 100}%">${stormGlyphSVG(c.lat < 0, 28, CYCLONE_FILL, "#fff")}</span>`).join("");
    if (key) {
      let credit = [list.some((c) => c.src === "jtwc") || !this.ibtracs ? ((this.tropical && this.tropical.attribution) || this.tr("JTWC and NHC warnings", "Peringatan JTWC dan NHC")) : "",
        list.some((c) => c.src === "ibtracs") ? this.ibtracs.attribution : ""].filter(Boolean).join(". ");
      credit = credit && `${credit}.`;
      if (this.hikeLang === "id") credit = credit.replaceAll("Tropical cyclone data:", "Data siklon tropis:").replaceAll("Tropical cyclone tracks:", "Lintasan siklon tropis:").replaceAll("recent days provisional", "hari-hari terakhir masih sementara");
      key.innerHTML = `${stormGlyphSVG(false, 13, CYCLONE_FILL, "#fff")} <span>${list.length
        ? this.tr(`Tropical cyclone, one mark a day (paler: forecast position). ${escapeHTML(credit)} Only storms of the last few days are marked.`,
          `Siklon tropis, satu tanda per hari (lebih pudar: posisi prakiraan). ${escapeHTML(credit)} Hanya badai beberapa hari terakhir yang ditandai.`)
        : this.tr(`No tropical cyclone in the last few days. ${escapeHTML(credit)}`, `Tidak ada siklon tropis dalam beberapa hari terakhir. ${escapeHTML(credit)}`)}</span>`;
    }
  }

  mjoDateLabel(iso) {
    return new Date(`${iso}T00:00:00Z`).toLocaleDateString(this.hikeLang === "id" ? "id-ID" : "en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  }

  // The manifest's method sentence is English; the Indonesian one is built from the same flags.
  mjoMethod(m) {
    if (this.hikeLang !== "id") return m.method;
    const base = m.climatology === false
      ? "Rata-rata 5 hari dikurangi 120 hari hingga hari itu, TANPA klimatologi musiman: perubahan musiman terbawa ke anomali"
      : "Rata-rata 5 hari anomali OLR terhadap siklus musiman, dikurangi rata-ratanya selama 120 hari hingga hari itu";
    return base + (m.forecast_days
      ? "; hari bertanda prakiraan berasal dari prakiraan ECMWF IFS, dikoreksi biasnya terhadap rekaman pengamatan, dan makin jauh ke depan makin kurang andal"
      : "; 2 hari terakhir masih sementara");
  }

  // Colour from the manifest's table, laid over white (the diagram's, and the Convection map's, background),
  // so "no anomaly" is white, the same as on the map.
  mjoColour(v) {
    const stops = this.mjoManifest.colormap;
    let lo = stops[0], hi = stops[stops.length - 1];
    if (v <= lo[0]) hi = lo; else if (v >= hi[0]) lo = hi;
    else for (let k = 1; k < stops.length; k++) if (v <= stops[k][0]) { lo = stops[k - 1]; hi = stops[k]; break; }
    const t = hi[0] === lo[0] ? 0 : (v - lo[0]) / (hi[0] - lo[0]);
    const c = [0, 1, 2, 3].map((k) => lo[1][k] + (hi[1][k] - lo[1][k]) * t);
    const a = c[3] / 255, bg = [255, 255, 255];
    return [0, 1, 2].map((k) => Math.round(c[k] * a + bg[k] * (1 - a)));
  }

  mjoMarker() {
    const m = this.mjoManifest, panel = document.getElementById("mjo");
    if (!m || !panel || panel.hidden && !this.mjoOn) return;
    const n = m.days.length;
    const cur = panel.querySelector(".cur");
    if (cur) cur.style.top = `${((this.mjoDay + 0.5) / n) * 100}%`;
    // The day is on the time bar: move it and its stamp to the day picked here (a click on the diagram).
    if (this.axisMjo) { this.setPos(this.mjoDay); this.paintMjoStamp(); }
  }

  // The diagram's lines as SVG paths in the anomaly grid's units (x: degrees from the left edge, y: days from the
  // top): light grid lines at the date and longitude ticks, then contours. With waves switched on (and their
  // diagram published) the contours are the waves', in the map's colours, solid where convection is stronger
  // than usual and dashed where it is weaker; otherwise they are the anomaly's own, every 20 W m-2.
  mjoContourSvg(h, cols, n, dateTicks) {
    const m = this.mjoManifest, wh = this.mjoWaveHov();
    let out = "";
    for (const i of dateTicks) out += `<line x1="0" x2="${cols}" y1="${i + 0.5}" y2="${i + 0.5}" stroke="#000" stroke-opacity=".09" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
    for (const l of [60, 120, 180, 240, 300]) out += `<line x1="${l}" x2="${l}" y1="0" y2="${n}" stroke="#000" stroke-opacity=".09" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
    const chaikin = (pts) => {
      for (let it = 0; it < 2; it++) {
        const q = [pts[0]];
        for (let k = 0; k < pts.length - 1; k++) {
          const [x0, y0] = pts[k], [x1, y1] = pts[k + 1];
          q.push([0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1], [0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1]);
        }
        q.push(pts[pts.length - 1]);
        pts = q;
      }
      return pts;
    };
    // One path per level and sign. `sx` is the width of a column in anomaly-grid units, `step` the interval.
    const paths = (v, w, step, sx, colour, widthOf, minAbs = 0) => {
      let svg = "";
      for (const [L, lines] of [...traceContours(v, w, n, step)].sort((a, b) => a[0] - b[0])) {
        if (L === 0 || Math.abs(L) < minAbs) continue;
        const d = lines.filter((p) => p.length > 2).map((p) => "M" + chaikin(p).map(([x, y]) => `${((x + 0.5) * sx).toFixed(2)} ${(y + 0.5).toFixed(2)}`).join("L")).join("");
        if (d) svg += `<path d="${d}" fill="none" stroke="${colour(L)}" stroke-width="${widthOf(L)}"${L < 0 ? "" : ' stroke-dasharray="4 3"'} stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
      }
      return svg;
    };
    const on = wh && m.waves ? m.waves.order.filter((k) => this.waveOn[k] && wh.values[k]) : [];
    if (on.length) {
      const sx = wh.dlon;                            // the waves' columns are wider than the anomaly's
      for (const k of on) {
        const rows = wh.values[k], w = rows[0].length, v = new Float32Array(n * w);
        for (let r = 0; r < n; r++) for (let x = 0; x < w; x++) v[r * w + x] = rows[r][x] === null ? 0 : rows[r][x];
        // The diagram's lines are band means, much weaker than the map's, and drawn at their own spacing: the tier is the
        // line's number of steps from zero (1: thin, 2: medium, 3 or more: thick) and none is left out.
        const step = (wh.interval && wh.interval[k]) || m.waves.interval[k];
        out += paths(v, w, step, sx, () => WAVE_COLOUR[k], (L) => WAVE_PX[Math.min(WAVE_PX.length, Math.max(1, Math.round(Math.abs(L) / step))) - 1] * 0.55);
      }
      return out;
    }
    // A light 3 x 3 smoothing for the lines only (the shading keeps the data as it is); gaps count as zero.
    const v = new Float32Array(n * cols), sm = new Float32Array(n * cols);
    for (let r = 0; r < n; r++) for (let x = 0; x < cols; x++) v[r * cols + x] = h.values[r][x] === null ? 0 : h.values[r][x];
    const K = [1, 2, 1];
    for (let r = 0; r < n; r++) for (let x = 0; x < cols; x++) {
      let sum = 0, wt = 0;
      for (let dr = -1; dr <= 1; dr++) { const rr = r + dr; if (rr < 0 || rr >= n) continue;
        for (let dx = -1; dx <= 1; dx++) { const k = K[dr + 1] * K[dx + 1]; sum += k * v[rr * cols + (x + dx + cols) % cols]; wt += k; } }
      sm[r * cols + x] = sum / wt;
    }
    return out + paths(sm, cols, 20, 1, (L) => (L < 0 ? "#1c4f94" : "#8a5416"), (L) => (Math.abs(L) >= 40 ? 1.3 : 0.9));
  }

  // Redraw the diagram's lines, e.g. when a wave is switched on or off.
  paintMjoContours() {
    const m = this.mjoManifest, svg = document.querySelector("#mjo svg.ct"), g = this.mjoGeom;
    if (m && svg && g) svg.innerHTML = this.mjoContourSvg(this.mjoHov(), g.cols, g.n, g.dateTicks);
  }

  // The diagram's shading: bilinear between the grid's days and degrees, so it is smooth, not blocky.
  paintMjoShading(h) {
    const m = this.mjoManifest, canvas = document.querySelector("#mjo canvas");
    if (!m || !canvas) return;
    const n = m.days.length, cols = h.values[0].length, ctx = canvas.getContext("2d");
    const CW = cols * 2, CH = n * 6;
    canvas.width = CW; canvas.height = CH;
    const img = ctx.createImageData(CW, CH);
    for (let py = 0; py < CH; py++) {
      const gy = Math.min(n - 1, Math.max(0, ((py + 0.5) / CH) * n - 0.5)), y0 = Math.floor(gy), y1 = Math.min(n - 1, y0 + 1), fy = gy - y0;
      for (let px = 0; px < CW; px++) {
        const gx = ((px + 0.5) / CW) * cols - 0.5, x0 = Math.floor(gx), fx = gx - x0;
        const xa = (x0 + cols) % cols, xb = (x0 + 1 + cols) % cols;
        const a = h.values[y0][xa], b = h.values[y0][xb], c = h.values[y1][xa], d = h.values[y1][xb];
        const o = (py * CW + px) * 4;
        let col;
        if (a === null || b === null || c === null || d === null) col = [236, 239, 245];
        else col = this.mjoColour((a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy);
        img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  paintMjoPanel() {
    const m = this.mjoManifest, panel = document.getElementById("mjo");
    if (!m || !panel) return;
    const n = m.days.length, h = this.mjoHov(), cols = h.values[0].length;
    const ticks = m.ticks || [-60, -40, -20, 0, 20, 40, 60];
    const lo = ticks[0], hi = ticks[ticks.length - 1];
    const gradient = m.colormap.map(([v, c]) => `rgba(${c[0]},${c[1]},${c[2]},${(c[3] / 255).toFixed(2)}) ${(((v - lo) / (hi - lo)) * 100).toFixed(1)}%`).join(",");
    // One date label a week, counted back from the newest observed day so that day is always labelled.
    const lastObs = n - 1 - (m.forecast_days || 0), dateTicks = [];
    for (let i = lastObs % 7; i < n; i += 7) dateTicks.push(i);
    this.mjoGeom = { cols, n, dateTicks };
    const id = this.hikeLang === "id", t = (en, idText) => this.tr(en, idText);
    const lonTicks = [0, 60, 120, 180, 240, 300, 360].map((l) => `<span style="left:${(l / 360) * 100}%">${lonName(l, id)}</span>`).join("");
    panel.innerHTML =
      `<div class="mjo-xw"><button type="button" class="mjo-x" aria-label="${t("Close the monitor panel", "Tutup panel pemantau")}" title="${t("Close the panel (the Monitor button shows it again)", "Tutup panel (tombol Pemantau menampilkannya lagi)")}">✕</button></div>` +
      `<div class="head"><b>${t("OLR anomaly and tropical waves monitor", "Pemantau anomali OLR dan gelombang tropis")}</b></div>` +
      (m.hov_bands && m.hov_bands.length > 1 ? `<div class="bandsel" role="group" aria-label="${t("Latitude band of the diagram", "Pita lintang diagram")}"><span>${t("Averaged over", "Dirata-rata di")}</span>${m.hov_bands.map((b) => `<button type="button" data-band="${b.id}" aria-pressed="${b.id === (this.hovBand || m.hov_default)}" title="${escapeHTML(t(BAND_HINT[b.id], BAND_HINT_ID[b.id]) || "")}">${escapeHTML(this.bandLabel(b))}</button>`).join("")}</div>` : "") +
      `<div class="plot"><div class="yt" aria-hidden="true">${dateTicks.map((i) => `<span style="top:${((i + 0.5) / n) * 100}%">${this.mjoDateLabel(m.days[i].date)}</span>`).join("")}</div>` +
      `<div class="hov"><canvas aria-label="${t(`Time-longitude diagram of the OLR anomaly, ${Math.abs(h.lat_band[0])}°${h.lat_band[0] < 0 ? "S" : "N"} to ${h.lat_band[1]}°${h.lat_band[1] < 0 ? "S" : "N"}, time running downward`, `Diagram waktu-bujur anomali OLR, ${Math.abs(h.lat_band[0])}°${h.lat_band[0] < 0 ? "LS" : "LU"} hingga ${h.lat_band[1]}°${h.lat_band[1] < 0 ? "LS" : "LU"}, waktu berjalan ke bawah`)}"></canvas>` +
      `<svg class="ct" viewBox="0 0 ${cols} ${n}" preserveAspectRatio="none" aria-hidden="true">${this.mjoContourSvg(h, cols, n, dateTicks)}</svg>` +
      `<div class="cyl" aria-hidden="true"></div><div class="cur"></div>${m.forecast_days ? `<div class="fc" style="top:${((n - m.forecast_days) / n) * 100}%"><span>${t("forecast", "prakiraan")}</span></div>` : ""}</div></div>` +
      `<div class="xt" aria-hidden="true">${lonTicks}</div>` +
      `<div class="bar" style="background-image:linear-gradient(90deg,${gradient})"></div>` +
      `<div class="ticks">${ticks.map((t2) => `<span style="left:${((t2 - lo) / (hi - lo)) * 100}%">${t2 > 0 ? "+" : ""}${t2}</span>`).join("")}</div>` +
      `<div class="unit">${t("OLR anomaly, W m⁻² (blue: more cloud and rain than usual; brown: clearer)", "Anomali OLR, W m⁻² (biru: awan dan hujan lebih banyak dari biasanya; cokelat: lebih cerah)")}</div>` +
      `<div class="wk" data-wavekey></div>` +
      `<div class="cyk" data-cyk></div>` +
      `<p class="lat">${m.hov_bands ? this.bandNote(m.hov_bands.find((x) => x.id === (this.hovBand || m.hov_default)) || m.hov_bands[0]) : t(
        `Latitude: the diagram is the OLR anomaly averaged over ${Math.abs(h.lat_band[0])}°${h.lat_band[0] < 0 ? "S" : "N"} to ${h.lat_band[1]}°N, one band for the whole chart, not a single latitude (mixed Rossby-gravity waves: 0 to ${h.lat_band[1]}°N). The map shows every latitude.`,
        `Lintang: diagram ini adalah anomali OLR dirata-rata di ${Math.abs(h.lat_band[0])}°${h.lat_band[0] < 0 ? "LS" : "LU"} hingga ${h.lat_band[1]}°LU, satu pita untuk seluruh diagram, bukan satu lintang tunggal (gelombang Rossby-gravitasi campuran: 0 hingga ${h.lat_band[1]}°LU). Peta sendiri menampilkan setiap lintang.`)}</p>` +
      `<div class="read" aria-live="polite"></div>` +
      (m.climatology === false ? `<p class="warn">${t("No seasonal climatology: seasonal change shows up in the anomaly.", "Tanpa klimatologi musiman: perubahan musiman masih tampak dalam anomalinya.")}</p>` : "") +
      (m.model_olr ? `<p class="warn">${t("Model data: OLR from ECMWF's ERA5 reanalysis and IFS forecasts, not a satellite measurement.", "Data model: OLR dari reanalisis ERA5 dan prakiraan IFS milik ECMWF, bukan pengukuran satelit.")}</p>` : "") +
      (m.synthetic ? `<p class="warn">${t("Synthetic data for development, not observations.", "Data sintetis untuk pengembangan, bukan data pengamatan.")}</p>` : "") +
      `<details open class="wex"><summary>${t("About equatorial waves", "Tentang gelombang ekuatorial")}</summary>` +
      `<p class="wintro">${t("Close to the equator the Coriolis force fades away and changes sign, which lets the atmosphere carry waves that stay near the equator instead of spreading toward the poles. Cloud and rain ride on them: where a wave lifts the air, cloud builds, and where it sinks, the sky clears. Because tall cloud sends little heat to space, these waves appear on the map as patches of blue and brown that move.",
        "Dekat ekuator, gaya Coriolis memudar dan berganti tanda, sehingga atmosfer dapat membawa gelombang yang tetap berada dekat ekuator alih-alih menyebar ke arah kutub. Awan dan hujan menumpang pada gelombang-gelombang ini: tempat gelombang mengangkat udara, awan terbentuk, dan tempat ia turun, langit cerah. Karena awan tinggi hanya memancarkan sedikit panas ke angkasa, gelombang-gelombang ini tampak di peta sebagai bercak biru dan cokelat yang bergerak.")}</p>` +
      `<p class="wintro">${t("Four kinds matter most. They differ in how fast they travel, which way, and how big they are, and they often arrive together: a wet week is frequently several waves overlapping. The map separates them by sorting the OLR anomaly by speed and period (Wheeler and Kiladis 1999). Indonesia sits in the middle of their path, so they help decide when the rain comes.",
        "Empat jenis yang paling penting. Mereka berbeda dalam kecepatan, arah dan ukurannya, dan sering datang bersamaan: seminggu basah biasanya terjadi karena beberapa gelombang yang saling tumpang tindih. Peta ini memisahkan mereka dengan menyaring anomali OLR berdasarkan kecepatan dan periode (Wheeler and Kiladis 1999). Indonesia berada di tengah jalur mereka, sehingga mereka membantu menentukan kapan hujan datang.")}</p><dl>` +
      WAVE_EXPLAIN.map(([k, what]) => `<dt><svg width="22" height="8" aria-hidden="true"><line x1="1" y1="4" x2="21" y2="4" stroke="${WAVE_COLOUR[k]}" stroke-width="2.4" stroke-linecap="round"/></svg>${escapeHTML((m.waves && m.waves.labels[k]) || WAVE_SHORT[k])}</dt><dd>${t(what, WAVE_EXPLAIN_ID[k])}</dd><dd class="wsk-d">${waveSketch(k, id)}</dd><dd class="wphy"><b>${t("Physics.", "Fisika.")}</b> ${t(WAVE_PHYSICS[k], WAVE_PHYSICS_ID[k])}</dd><dd class="wtim"><b>${t("Typical timing", "Waktu umum")}</b><ul><li><i>${t("Rhythm:", "Ritme:")}</i> ${t(WAVE_TIMING[k][0], WAVE_TIMING_ID[k][0])}</li><li><i>${t("Travel:", "Pergerakan:")}</i> ${t(WAVE_TIMING[k][1], WAVE_TIMING_ID[k][1])}</li><li><i>${t("Where and when:", "Tempat dan waktu:")}</i> ${t(WAVE_TIMING[k][2], WAVE_TIMING_ID[k][2])}</li></ul></dd>`).join("") +
      `</dl><p class="wsk-key"><b>${t("The sketches", "Sketsa-sketsa ini")}</b> ${t("are idealised maps of the tropics, east to the right: not data, not to scale.", "adalah peta ideal wilayah tropis, timur di sebelah kanan: bukan data, tidak berskala.")} ` +
      `<i style="background:#6fa8e6"></i> ${t("Cloud and rain; flowing dashes, the wind; turning arrows, a circulation; L and H, low and high pressure; the coloured arrow, the way the pattern travels; the dashed line, the equator. The motion is a loop, not a forecast.",
        "Awan dan hujan; garis putus-putus yang mengalir, angin; panah berputar, sebuah sirkulasi; L dan H, tekanan rendah dan tinggi; panah berwarna, arah pergerakan pola; garis putus-putus, ekuator. Gerakannya berulang (loop), bukan prakiraan.")} ` +
      `${t("Timings are rounded textbook ranges, not this map's filter bands. After Matsuno (1966), Gill (1980), Wheeler and Kiladis (1999), Kiladis et al. (2009) and Zhang (2005).",
        "Waktunya adalah rentang pustaka yang dibulatkan, bukan pita penyaring peta ini. Berdasarkan Matsuno (1966), Gill (1980), Wheeler and Kiladis (1999), Kiladis et al. (2009) dan Zhang (2005).")}</p></details>` +
      `<details${window.innerWidth > 700 ? " open" : ""}><summary>${t("How to read this", "Cara membacanya")}</summary>` +
      `<p>${t(
        `Shading: W m⁻² against the recent past. <b style="color:#1c5aa8">Blue</b>: more cloud and rain than usual; <b style="color:#8a5416">brown</b>: clearer. Lines: the part of it carried by each wave. In the diagram (the latitude band you pick above it, 15°S to 15°N at first; time runs down) an MJO is a blue band slanting right, moving east about 4 to 6° a day. Lines on the diagram: the waves you have switched on, in their colours (averaged over the same band; at wider spacing than on the map), solid for more convection and dashed for less; with none on, the anomaly itself every 20 W m⁻². Click or drag on it to pick a day.`,
        `Bayangan warna: W m⁻² terhadap masa lalu terkini. <b style="color:#1c5aa8">Biru</b>: awan dan hujan lebih banyak dari biasanya; <b style="color:#8a5416">cokelat</b>: lebih cerah. Garis: bagian yang dibawa oleh tiap gelombang. Pada diagram (pita lintang yang Anda pilih di atasnya, 15°LS hingga 15°LU pada awalnya; waktu berjalan ke bawah) MJO tampak sebagai pita biru yang miring ke kanan, bergerak ke timur sekitar 4 hingga 6° per hari. Garis pada diagram: gelombang yang Anda nyalakan, dengan warnanya masing-masing (dirata-rata pada pita yang sama; jarak lebih lebar dari di peta), garis utuh untuk konveksi lebih banyak dan garis putus-putus untuk lebih sedikit; bila tidak ada yang menyala, anomali itu sendiri setiap 20 W m⁻². Klik atau seret untuk memilih hari.`)}</p>` +
      `<p>${escapeHTML(this.mjoMethod(m))}.</p></details>` + this.paperLinkHTML("convection");
    this.paintMjoShading(h);
    panel.querySelector(".mjo-x").onclick = () => {
      if (this.preset && PRESETS[this.preset].observed === "mjo") {
        // In the Equatorial waves preset: the same as pressing Monitor off (the map keeps the overlay).
        this.boxOn = false;
        try { localStorage.setItem("klimatikal.mjobox", "0"); } catch { /* ignore */ }
        this.paintBoxButton();
        this.writeURL();
      } else this.setMjo(false);                         // opened with the MJO button on its own: closing it turns the MJO off
    };
    const bsel = panel.querySelector(".bandsel");
    if (bsel) bsel.onclick = (e) => { const b = e.target.closest("button"); if (b) this.selectHovBand(b.dataset.band); };
    const hov = panel.querySelector(".hov"), read = panel.querySelector(".read");
    const at = (e) => {
      const r = hov.getBoundingClientRect();
      return { x: Math.max(0, Math.min(cols - 1, Math.floor(((e.clientX - r.left) / r.width) * cols))),
               y: Math.max(0, Math.min(n - 1, Math.floor(((e.clientY - r.top) / r.height) * n))) };
    };
    const describe = (p) => {
      const hh = this.mjoHov(), v = hh.values[p.y][p.x], lon = hh.lon0 + p.x * hh.dlon;
      const cy = (this.mjoCy || []).filter((c) => c.i === p.y && Math.abs(c.lon - lon) < 8).map((c) => ` · ${this.tr("cyclone", "siklon")} ${c.name}${c.kt ? ` ${c.kt} kt` : ""}${c.fc ? ` (${this.tr("forecast", "prakiraan")})` : ""} [${c.src === "ibtracs" ? "IBTrACS" : "JTWC/NHC"}]`).join("");
      read.textContent = `${this.mjoDateLabel(m.days[p.y].date)} · ${lonName(lon, this.hikeLang === "id")} · ${v === null ? this.tr("no data", "tidak ada data") : (v > 0 ? "+" : "") + v + " W m⁻²"}${cy}`;
    };
    let down = false;
    hov.onpointerdown = (e) => { down = true; hov.setPointerCapture(e.pointerId); const p = at(e); describe(p); this.selectMjoDay(p.y); };
    hov.onpointermove = (e) => { const p = at(e); describe(p); if (down) this.selectMjoDay(p.y); };
    hov.onpointerup = () => { down = false; };
    hov.onpointerleave = () => { if (!down) read.textContent = ""; };

    this.paintWaveKey();
    this.paintMjoCyclones();
    this.mjoMarker();
  }

  showRadar(visible) {
    const v = visible ? "visible" : "none";
    for (const id of this.radarLayerIds) this.map.setLayoutProperty(id, "visibility", v);
  }

  // Shown on the button itself for a few seconds, then it goes back to
  // "Radar" so the user can try again.
  flashRadarUnavailable() {
    const btn = this.radarBtn;
    if (!btn) return;
    btn.innerHTML = ICON_RADAR + `<span class="lbl show">${this.tr("Radar unavailable", "Radar tidak tersedia")}</span>`;
    btn.dataset.tip = this.tr("Radar data could not be loaded right now. Try again later.", "Data radar tidak dapat dimuat saat ini. Coba lagi nanti.");
    clearTimeout(this.radarMsgTimer);
    this.radarMsgTimer = setTimeout(() => {
      btn.innerHTML = RADAR_LABEL;
      btn.dataset.tip = this.tr("Radar (BMKG, latest composite per station)", "Radar (BMKG, komposit terbaru per stasiun)");
    }, 4000);
  }

  async loadRadarLayers() {
    this.radarLoading = true;
    try {
      const manifest = await this.fetchJSON(`${DATA}/radar/manifest.json`);
      if (!manifest.stations || !manifest.stations.length) throw new Error("radar manifest has no stations");
      this.radarManifest = manifest;
      // Above the colour field, below the coastline, same reasoning as the
      // boundary layers: addBoundaries() usually runs first, but if the user
      // toggles radar before it has, there is nothing to insert before yet,
      // and the layers just land on top for a moment until it catches up.
      const before = this.map.getLayer("coast-casing") ? "coast-casing" : undefined;
      for (const st of manifest.stations) {
        const { south, north, west, east } = st.bounds;
        const srcId = `radar-${st.id}`, layerId = `radar-layer-${st.id}`;
        this.map.addSource(srcId, {
          type: "image",
          url: `${DATA}/radar/${st.image}`,
          coordinates: [[west, north], [east, north], [east, south], [west, south]],
        });
        this.map.addLayer({
          id: layerId, type: "raster", source: srcId,
          paint: { "raster-opacity": 0.75, "raster-fade-duration": 0 },
          layout: { visibility: this.radarOn ? "visible" : "none" },
        }, before);
        this.radarLayerIds.push(layerId);
      }
      this.radarLoaded = true;
    } catch (err) {
      console.warn("radar layer failed to load", err);
      this.radarOn = false;
      if (this.radarBtn) this.radarBtn.setAttribute("aria-pressed", "false");
      this.flashRadarUnavailable();
    } finally {
      this.radarLoading = false;
      this.paintLegend();
      this.paintCredit();
    }
  }

  // Read the value under the cursor from the PNG itself, on a 2D canvas.
  // Same bytes the shader sees, so the number and the colour cannot disagree.
  // The field's PNG for the shown step, drawn on a 2D canvas, or null while it
  // is still loading (`onLoad` runs once it has). Shared by the hover readout and
  // the place values, so they always read the same bytes.
  probeSurface(onLoad) {
    const source = this.fieldSource(this.layer);
    const step = this.steps[Math.round(this.stepIndex)];
    const key = `${source}/${step}`;
    const img = this.probeCache && this.probeCache.key === key ? this.probeCache.img : null;
    if (!img) {
      if (!this.probePending || this.probePending.key !== key) {
        this.probePending = {
          key,
          p: this.sourceFor(source, step)
            .then((loaded) => { this.probeCache = { key, img: loaded }; if (onLoad) onLoad(); })
            .catch((err) => console.warn(err)),
        };
      }
      return null;
    }
    const g = this.manifest.grid;
    if (!this.probeCanvas) {
      this.probeCanvas = document.createElement("canvas");
      this.probeCanvas.width = g.width; this.probeCanvas.height = g.height;
      this.probeCtx = this.probeCanvas.getContext("2d", { willReadFrequently: true });
    }
    if (this.probeCache.drawn !== key) {
      this.probeCtx.drawImage(img, 0, 0);
      this.probeCache.drawn = key;
    }
    return this.probeCtx;
  }

  // The main layer's value at a point, in the units the key shows.
  fieldValueAt(ctx, lng, lat) {
    const spec = this.manifest.layers[this.fieldSource(this.layer)];
    const g = this.manifest.grid;
    const x = Math.round(((lng + 180) / 360) * (g.width - 1));
    const y = Math.round(((90 - lat) / 180) * (g.height - 1));
    const px = ctx.getImageData(Math.max(0, x), Math.max(0, y), 1, 1).data;
    return decodeOnCPU(spec, px) * (RAMPS[this.rampKey()].showScale || 1);
  }

  // --- places: search, and names with the main layer's value -----------------
  // The gazetteer is geo/labels-cities.json (Natural Earth populated places,
  // public domain), the same file the name labels draw from. It is fetched on
  // first use: when the search box is focused, or when you zoom in far enough
  // for values. Nothing is sent to a third-party service.
  cityList() {
    return this.citiesP || (this.citiesP = fetch(new URL("geo/labels-cities.json", location.href).href)
      .then((r) => { if (!r.ok) throw new Error(`${r.status} for labels-cities.json`); return r.json(); })
      .then((fc) => fc.features.map((f) => ({
        n: f.properties.n, mz: f.properties.mz, pop: f.properties.pop || 0, cap: f.properties.cap,
        lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], key: normName(f.properties.n),
      })))
      .catch((err) => { this.citiesP = null; console.warn("place list failed to load", err); return []; }));
  }

  // The search box's place list, so that what it finds is what the map draws. geo/places-osm.json holds every city,
  // town and village in the OpenFreeMap zoom-9 tiles over Indonesia and its neighbours (pipeline/build_places.py):
  // the same OpenStreetMap points, with the same names, as the place labels with values (osmPlaces), and zoom 9 is
  // the map's deepest zoom, so each of them can appear on screen. A Natural Earth city with an OpenStreetMap twin (same
  // name within about 30 km, or a city of nearly the same name within about 10 km, such as "Pakalongan" for
  // Pekalongan) is dropped and lends its population to the twin; the rest of Natural Earth covers the world outside.
  searchPlaces() {
    return this.searchP || (this.searchP = Promise.all([
      this.cityList(),
      fetch(new URL("geo/places-osm.json", location.href).href)
        .then((r) => { if (!r.ok) throw new Error(`${r.status} for places-osm.json`); return r.json(); })
        .then((d) => d.places.map(([n, lng, lat, cls, rank]) => ({ n, lng, lat, cls, rank, pop: 0, key: normName(n) })))
        .catch((err) => { console.warn("OpenStreetMap place list failed to load", err); return []; }),
    ]).then(([ne, osm]) => {
      if (!osm.length) this.searchP = null;            // try again on the next search
      const cell = (lng, lat) => `${Math.floor(lng * 2)},${Math.floor(lat * 2)}`;   // half-degree buckets
      const grid = new Map();
      for (const o of osm) { const k = cell(o.lng, o.lat); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(o); }
      const near = (c, deg) => {
        const out = [];
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
          for (const o of grid.get(`${Math.floor(c.lng * 2) + dx},${Math.floor(c.lat * 2) + dy}`) || []) {
            if (Math.abs(o.lng - c.lng) <= deg && Math.abs(o.lat - c.lat) <= deg) out.push(o);
          }
        }
        return out;
      };
      const kept = [];
      for (const c of ne) {
        const twin = near(c, 0.3).find((o) => o.key === c.key)
          || near(c, 0.1).find((o) => o.cls === 3 && editDistance(o.key, c.key) <= 2);
        if (twin) { twin.pop = Math.max(twin.pop, c.pop); continue; }
        kept.push(c);
      }
      return kept.concat(osm);
    }));
  }

  // The mountains of the Mountain hiking preset (hiking/mountains.json), for the search box: the full name and the short one
  // ("Gunung Rinjani", "Rinjani"), folded to lower case without accents. Fetched with the first search; [] if it fails.
  mountainList() {
    return this.hikeEnsureList().then(() => this.hikeList.map((m) => ({ ...m, keys: [...new Set([normName(m.name), normName(m.short || m.name)])] })))
      .catch(() => []);
  }

  // Places from OpenStreetMap (the `place` layer of the OpenFreeMap tiles the coast
  // already uses), read from the tiles in memory, so this costs no extra request.
  // `pop` is a sort score: bigger places first, then by OSM's own rank.
  osmPlaces() {
    const m = this.map;
    if (!this.osmAdded || !m.getSource("osm")) return [];
    const WEIGHT = { city: 3e6, town: 2e6, village: 1e6, hamlet: 0 };
    const seen = new Map();
    for (const f of m.querySourceFeatures("osm", { sourceLayer: "place", filter: ["in", ["get", "class"], ["literal", Object.keys(WEIGHT)]] })) {
      const p = f.properties, name = p["name:latin"] || p.name_en || p.name;
      if (!name || /[^\u0000-\u024F]/.test(name) || f.geometry.type !== "Point") continue;   // the bundled glyphs are Latin only
      const [lng, lat] = f.geometry.coordinates;
      const key = `${name}|${lng.toFixed(3)}|${lat.toFixed(3)}`;       // a point on a tile edge comes once per tile
      if (!seen.has(key)) seen.set(key, { n: name, lng, lat, pop: WEIGHT[p.class] - (p.rank || 99), cls: PLACE_CLASS_ID[p.class] || 0, rank: p.rank || 99 });
    }
    return [...seen.values()];
  }

  // From this zoom the names carry the main layer's value ("Semarang 28 °C").
  // Which places show is MapLibre's collision handling, as for the plain names.
  placeValuesSoon() {
    if (this.pvTimer) return;                       // throttle, so playback still updates
    this.pvTimer = setTimeout(() => { this.pvTimer = 0; this.updatePlaceValues(); }, 150);
  }

  async updatePlaceValues() {
    const m = this.map, src = m && m.getSource("place-values");
    if (!src) return;
    if (m.getZoom() >= PLACE_VALUE_ZOOM) this.ensureOsmCoast();   // adds the OSM source (a no-op once added)
    if (this.osmAdded && !this.osmPlacesWatch) {
      this.osmPlacesWatch = true;                   // places arrive as tiles load: refresh then
      m.on("sourcedata", (ev) => { if (ev.sourceId === "osm" && ev.isSourceLoaded) this.placeValuesSoon(); });
    }
    const clear = () => { if (this.pvShown) { src.setData({ type: "FeatureCollection", features: [] }); this.pvShown = false; this.pvHot = false; } };
    if (!this.labelsOn || m.getZoom() < PLACE_VALUE_ZOOM || !this.manifest || !RAMPS[this.rampKey()]
        || !this.manifest.layers[this.fieldSource(this.layer)]) return clear();
    const ctx = this.probeSurface(() => this.placeValuesSoon());
    if (!ctx) return;
    const b = m.getBounds(), padX = (b.getEast() - b.getWest()) * 0.1, padY = (b.getNorth() - b.getSouth()) * 0.1;
    const w = b.getWest() - padX, e = b.getEast() + padX, s = b.getSouth() - padY, n = b.getNorth() + padY;
    // OpenStreetMap places (every city, town and village in the tiles already loaded)
    // when they are there; otherwise the bundled Natural Earth cities.
    let pool = this.osmPlaces();
    if (!pool.length) {
      const z = m.getZoom();
      pool = (await this.cityList()).filter((c) => Math.floor(c.mz) - 1.5 <= z)
        .map((c) => ({ n: c.n, lng: c.lng, lat: c.lat, pop: c.pop }));
    }
    const inView = pool.filter((c) => c.lat >= s && c.lat <= n && c.lng >= w && c.lng <= e)
      .sort((a, c) => c.pop - a.pop).slice(0, 300);
    const unit = RAMPS[this.rampKey()].unitLabel;
    // The preset's hazard level (Heat stress: Very strong), as the warning triangles use it.
    const hz = this.hazardSpec(), marks = RAMPS[this.rampKey()].marks || [];
    const hotAt = hz && hz.layer === this.layer ? (marks.find(([, name]) => name === hz.level) || [Infinity])[0] : Infinity;
    const extremeAt = marks.length ? marks[marks.length - 1][0] : Infinity;
    const features = [];
    let hot = 0;
    for (const c of inView) {
      const v = this.fieldValueAt(ctx, c.lng, c.lat);
      if (!Number.isFinite(v)) continue;
      const isHot = v >= hotAt;
      if (isHot) hot++;
      features.push({ type: "Feature", geometry: { type: "Point", coordinates: [c.lng, c.lat] },
        properties: { n: c.n, v: `${v.toFixed(v < 10 ? 1 : 0)} ${unit}`, pop: c.pop, hot: isHot ? 1 : 0, x: v >= extremeAt ? 1 : 0 } });
    }
    src.setData({ type: "FeatureCollection", features });
    this.pvShown = true;
    this.pvHot = hot > 0;
  }

  // Search box: type a place name (or "lat, lon"), pick a result, the map flies there.
  initSearch() {
    const input = document.getElementById("search-in"), list = document.getElementById("search-list");
    if (!input || !list) return;
    let hits = [], active = -1, token = 0;
    const close = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); active = -1; };
    const mark = () => {
      [...list.children].forEach((li, i) => li.classList.toggle("on", i === active));
      if (active >= 0) input.setAttribute("aria-activedescendant", `sr-${active}`); else input.removeAttribute("aria-activedescendant");
    };
    const render = (note) => {
      list.replaceChildren();
      hits.forEach((h, i) => {
        const li = document.createElement("li");
        li.id = `sr-${i}`; li.setAttribute("role", "option");
        const nm = document.createElement("b"); nm.textContent = h.n;
        const sub = document.createElement("span");
        const placeClassID = { City: "Kota", Town: "Kota kecil", Village: "Desa" };
        sub.textContent = h.coord ? this.tr("coordinates", "koordinat") : h.mt ? `${this.tr("Mountain", "Gunung")} · ${h.mt.elev.toLocaleString("en")} m · ${h.mt.region}`
          : `${h.cls ? `${this.tr(PLACE_CLASS[h.cls], placeClassID[PLACE_CLASS[h.cls]])} · ` : ""}${h.lat.toFixed(2)}, ${h.lng.toFixed(2)}${h.pop ? ` · ${this.tr("pop.", "penduduk")} ${fmtPop(h.pop)}` : ""}`;
        li.append(nm, sub);
        li.onmousedown = (e) => { e.preventDefault(); choose(h); };
        list.appendChild(li);
      });
      if (!hits.length && note) { const li = document.createElement("li"); li.className = "none"; li.textContent = note; list.appendChild(li); }
      list.hidden = !list.children.length;
      input.setAttribute("aria-expanded", String(!list.hidden));
      active = -1; mark();
    };
    const choose = (h) => {
      close(); input.value = h.coord ? h.n : h.n; input.blur();
      const lng = h.lng, lat = h.lat;
      if (h.mt && this.presetAvailable("hike")) {
        // A mountain opens its panel in Mountain hiking (the preset is switched on if it is not), which also flies to it.
        const go = () => this.hikeEnsureList().then(() => this.hikeSelect(h.mt.id, true)).catch(() => {});
        if (!this.hikeActive()) { this.setPreset("hike"); this.writeURL(); }
        return go();
      }
      // Towns and villages are in the zoom-9 tiles only, so go all the way in for them.
      const want = h.cls && h.cls < 3 ? 9 : 4;
      this.map.flyTo({ center: [lng, lat], zoom: Math.min(this.map.getMaxZoom(), Math.max(this.map.getZoom(), want)), duration: 1400 });
    };
    const run = async () => {
      const q = input.value.trim();
      const mine = ++token;
      if (q.length < 2) { hits = []; return close(); }
      const ll = q.match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
      if (ll) {
        const lat = +ll[1], lng = +ll[2];
        hits = Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [{ n: `${lat.toFixed(3)}, ${lng.toFixed(3)}`, lat, lng, coord: true }] : [];
        return render("Not a valid latitude, longitude");
      }
      const [places, mountains] = await Promise.all([this.searchPlaces(), this.mountainList()]);
      if (mine !== token) return;
      const k = normName(q);
      // Places in the OpenStreetMap tiles already loaded on the map and not in the index (outside its area):
      // the names on screen are always findable.
      const have = new Set(places.filter((c) => c.cls).map((c) => `${c.key}|${c.lng.toFixed(2)}|${c.lat.toFixed(2)}`));
      const live = this.osmPlaces().map((o) => ({ n: o.n, lng: o.lng, lat: o.lat, cls: o.cls, rank: o.rank, pop: 0, key: normName(o.n) }))
        .filter((o) => !have.has(`${o.key}|${o.lng.toFixed(2)}|${o.lat.toFixed(2)}`));
      const cities = live.length ? places.concat(live) : places;
      const scored = [];
      for (const c of cities) {
        const i = c.key.indexOf(k);
        if (i < 0) continue;
        scored.push({ c, s: i === 0 ? 0 : (c.key[i - 1] === " " || c.key[i - 1] === "-") ? 1 : 2 });
      }
      // Mountains (the Mountain hiking list): "Rinjani", "Gunung Rinjani" and "Mt Rinjani" all find it.
      const mk = k.replace(/^(?:mount |mt\.? |gunung |gn\.? |g\. )/, "");
      for (const m of mountains) {
        const at = m.keys.map((key) => key.indexOf(mk)).filter((i) => i >= 0);
        if (mk.length < 2 || !at.length) continue;
        const i = Math.min(...at);
        const wordStart = m.keys.some((key) => { const j = key.indexOf(mk); return j === 0 || key[j - 1] === " " || key[j - 1] === "-"; });
        scored.push({ c: { n: m.name, lat: m.lat, lng: m.lon, mt: m, pop: 0 }, s: i === 0 ? 0 : wordStart ? 1 : 2, mtn: m.elev });
      }
      // Best match first; among equals a mountain comes before a place of the same name, the higher mountain first.
      const weight = (c) => (c.cls ? c.cls * 1e6 - (c.rank || 99) * 1e3 : 0) + (c.pop || 0);
      scored.sort((a, b) => a.s - b.s || (b.mtn ? 1 : 0) - (a.mtn ? 1 : 0) || (b.mtn || 0) - (a.mtn || 0) || weight(b.c) - weight(a.c));
      hits = scored.slice(0, 8).map((x) => x.c);
      render("No place found. Try the nearest large town, or type latitude, longitude.");
    };
    input.addEventListener("focus", () => { this.searchPlaces(); this.mountainList(); if (hits.length) { list.hidden = false; input.setAttribute("aria-expanded", "true"); } });
    input.addEventListener("input", run);
    input.addEventListener("blur", () => setTimeout(close, 120));
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!hits.length) return;
        e.preventDefault();
        active = (active + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length; mark();
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (hits.length) choose(hits[Math.max(0, active)]);
      } else if (e.key === "Escape") {
        if (!list.hidden) close();
        else { input.value = ""; hits = []; input.blur(); }
        e.stopPropagation();
      }
    });
    // "/" focuses the search, as on most sites with a search box.
    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName)) {
        e.preventDefault(); input.focus(); input.select();
      }
    });
  }

  // The UV index under the cursor, as a second line of the readout, in a preset that draws UV lines.
  uvReadout(lngLat) {
    const el = document.getElementById("readout-uv"), p = this.preset && PRESETS[this.preset];
    if (!el) return;
    if (!(p && p.stack.some((i) => i.toggle === "uv") && this.uvOn && this.manifest.layers.uvi)) { el.hidden = true; return; }
    const token = this.uvToken = (this.uvToken || 0) + 1;
    this.valueGrid("uvi", Math.round(this.stepIndex)).then((grid) => {
      if (token !== this.uvToken) return;
      const g = this.manifest.grid;
      const x = Math.max(0, Math.min(g.width - 1, Math.round(((lngLat.lng + 180) / 360) * (g.width - 1))));
      const y = Math.max(0, Math.min(g.height - 1, Math.round(((90 - lngLat.lat) / 180) * (g.height - 1))));
      const id = this.hikeLang === "id";
      const raw = grid[y * g.width + x], marks = id && RAMPS.uvi.marksID ? RAMPS.uvi.marksID : RAMPS.uvi.marks;
      const shown = raw.toFixed(raw < 10 ? 1 : 0);              // the class follows the number shown, so "UV 11" is never "Very high"
      const cls = ([...marks].reverse().find(([lo]) => +shown >= lo) || [0, id && RAMPS.uvi.marksBelowID ? RAMPS.uvi.marksBelowID : RAMPS.uvi.marksBelow])[1];
      el.textContent = `UV ${shown} · ${cls}`;
      el.hidden = false;
    }).catch(() => { el.hidden = true; });
  }

  // Equatorial waves preset: the hover readout reads the OLR anomaly image the map shows, not the forecast field.
  // The image is colour-coded, so the number is decoded from it: the sign from the colour (blue is negative), the size
  // from the alpha, which the colour table sets exactly (alpha 0 inside plus or minus 5 W m-2). Accurate to about 1 W m-2;
  // beyond plus or minus 60 it reads the end of the scale.
  olrDecode(px) {
    const a = px[3];
    if (a < 12) return 0;                 // alpha 0 inside plus or minus 5; just outside it the colour no longer tells the sign
    const neg = px[2] > px[0];
    const pts = this.mjoManifest.colormap.map(([v, c]) => [neg ? -v : v, c[3]]).filter(([v]) => v >= 0 && v >= 5 - 1e-9).sort((x, y) => x[0] - y[0]);
    if (a >= pts[pts.length - 1][1]) return (neg ? -1 : 1) * pts[pts.length - 1][0];
    for (let k = 1; k < pts.length; k++) {
      const [v0, a0] = pts[k - 1], [v1, a1] = pts[k];
      if (a <= a1) return (neg ? -1 : 1) * (v0 + ((a - a0) / (a1 - a0 || 1)) * (v1 - v0));
    }
    return 0;
  }

  // The convective indicator: what the anomaly means for cloud and rain. The class edges follow the colour key (5, 20, 40
  // W m-2) and are ours, not a published scale; OLR is a proxy for cloud-top height, not a measure of rain.
  olrLevel(v) {
    const m = Math.abs(v);
    if (m < 5) return this.tr("near normal", "mendekati normal");
    if (this.hikeLang === "id") {
      const modifier = m >= 40 ? " kuat" : m < 20 ? " lemah" : "";
      return `konveksi ${v < 0 ? "meningkat" : "tertekan"}${modifier}`;
    }
    const size = m >= 40 ? "strongly " : m < 20 ? "weakly " : "";
    return `${size}${v < 0 ? "enhanced" : "suppressed"} convection`;
  }

  // The readout's value chip takes the map colour at that value (the ramp over the dark map), with dark or light text to suit.
  paintReadoutChip(el, key, value) {
    const r = RAMPS[key];
    if (!r || !Number.isFinite(value)) { el.style.removeProperty("--sw"); el.classList.remove("dark"); return; }
    const st = r.stops;
    let c;
    if (value <= st[0][0]) c = (r.legendMinWhite ? [255, 255, 255, 255] : st[0][1]);
    else if (value >= st[st.length - 1][0]) c = st[st.length - 1][1];
    else {
      let k = 0; while (st[k + 1][0] < value) k++;
      const f = r.discrete ? 0 : (value - st[k][0]) / (st[k + 1][0] - st[k][0]);
      c = [0, 1, 2, 3].map((i) => st[k][1][i] + (st[k + 1][1][i] - st[k][1][i]) * f);
    }
    const a = (c[3] / 255) * (r.opacity == null ? 1 : r.opacity);
    const rgb = [11, 16, 32].map((v, i) => Math.round(v + (c[i] - v) * a));
    el.style.setProperty("--sw", `rgb(${rgb.join(",")})`);
    el.classList.toggle("dark", (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255 > 0.55);
  }

  probeOlr(lngLat) {
    const el = document.getElementById("readout"), m = this.mjoManifest, day = m.days[this.mjoDay], b = m.bounds;
    this.paintReadoutChip(document.getElementById("readout-value"), null, NaN);   // the OLR value has its own colours, not a forecast ramp
    document.getElementById("readout-label").textContent = this.tr("OLR anomaly", "Anomali OLR");
    this.olrLabelOn = true;
    el.hidden = false;
    const mer = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
    const val = document.getElementById("readout-value"), note = document.getElementById("readout-uv");
    const pos = document.getElementById("readout-pos");
    pos.textContent = `${lngLat.lat.toFixed(2)}, ${lngLat.lng.toFixed(2)}`;
    note.hidden = false;
    note.textContent = `${this.mjoDateLabel(day.date)} · ${this.mjoDayNote(this.mjoDay)}`;
    if (lngLat.lat > b.north || lngLat.lat < b.south) { val.textContent = this.tr(`no data beyond ${b.north}°`, `tidak ada data melewati ${b.north}°`); return; }
    if (!this.olrProbe || this.olrProbe.src !== day.image) {
      const img = new Image(), src = day.image;
      this.olrProbe = { src, img: null, ctx: null };
      img.crossOrigin = "anonymous";
      img.onload = () => {
        if (!this.olrProbe || this.olrProbe.src !== src) return;
        const c = document.createElement("canvas");
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        const ctx = c.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        this.olrProbe.ctx = ctx;
        if (this.lastProbe) this.probe(this.lastProbe);
      };
      img.src = `${DATA}/olr/${src}`;
    }
    const ctx = this.olrProbe.ctx;
    if (!ctx) { val.textContent = "…"; return; }
    const w = ctx.canvas.width, h = ctx.canvas.height;
    const x = Math.max(0, Math.min(w - 1, Math.floor(((lngLat.lng + 180) / 360) * w)));
    const y = Math.max(0, Math.min(h - 1, Math.floor(((mer(b.north) - mer(lngLat.lat)) / (mer(b.north) - mer(b.south))) * h)));
    const v = this.olrDecode(ctx.getImageData(x, y, 1, 1).data);
    const level = this.olrLevel(v);
    const text = Math.abs(v) < 5 ? this.tr("within ±5", "dalam ±5") : Math.abs(v) >= 60 ? (v < 0 ? this.tr("−60 or lower", "−60 atau lebih rendah") : this.tr("+60 or higher", "+60 atau lebih tinggi")) : `${v < 0 ? "−" : "+"}${Math.round(Math.abs(v))}`;
    val.textContent = `${text} W m⁻² · ${level}`;
  }

  probe(lngLat) {
    this.lastProbe = lngLat;
    if (this.mjoTime()) { this.probeOlr(lngLat); return; }
    if (this.olrLabelOn) { this.olrLabelOn = false; this.paintReadoutLabel(); }
    if (this.readsRain()) { this.rainReadout(lngLat); return; }
    const ctx = this.probeSurface();
    if (!ctx) return;
    const value = this.fieldValueAt(ctx, lngLat.lng, lngLat.lat);
    const unit = RAMPS[this.rampKey()].unitLabel;
    const el = document.getElementById("readout");
    el.hidden = false;
    // A ramp that names its thresholds (heat index) also names the level here.
    const id = this.hikeLang === "id", rk = RAMPS[this.rampKey()];
    const marks = id && rk.marksID ? rk.marksID : rk.marks;
    const level = marks ? ([...marks].reverse().find(([v]) => value >= v) || [0, id && rk.marksBelowID ? rk.marksBelowID : rk.marksBelow])[1] : "";
    const vEl = document.getElementById("readout-value");
    vEl.textContent = `${value.toFixed(value < 10 ? 1 : 0)} ${unit}` + (level ? ` · ${level}` : "");
    this.paintReadoutChip(vEl, this.rampKey(), value);
    this.uvReadout(lngLat);
    const dn = this.dayNightText(lngLat.lat, lngLat.lng);
    document.getElementById("readout-pos").textContent =
      `${lngLat.lat.toFixed(2)}, ${lngLat.lng.toFixed(2)}` + (dn ? ` · ${dn}` : "");
  }
}

Object.assign(App.prototype, rainMethods({ countryAt, WARNING_AGENCIES, localTzName, escapeHTML }), frontMethods({ localTzName, escapeHTML }));

const app = new App();
app.boot().catch((err) => {
  let gl = null;
  try { const c = document.createElement("canvas"); gl = c.getContext("webgl2") || c.getContext("webgl"); } catch { /* none */ }
  app.bootFailed(gl);
  console.error(`Klimatikal boot failed (data: ${DATA}; override with ?data=<url>):`, err);
  window.klimatikalReport?.("boot", err, gl ? "boot failed" : "no WebGL");
});
