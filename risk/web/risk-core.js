// risk-core.js: the parts of the page that are pure functions, with no DOM access.
// risk.js imports them for the page; test_core.mjs imports them under Node and checks
// them against files written by risk/pipeline/build_site_data.py. Anything that must
// agree with the Python builder (the field encoding, the change rule) lives here once.

export const NODATA = 65535;

// ---- colour ramps -----------------------------------------------------------------
// Sequential: one hue, light to dark (magnitude). Derived in OKLCH from the palette's own
// hues by pipeline/make_ramps.py; blue is the palette's published ramp. In dark mode the
// order is reversed so the low end recedes into the dark surface instead of glaring.
export const RAMPS = {
  orange: ["#f3e9e5", "#e7cabf", "#e0a48e", "#dd7853", "#bb5a35", "#973f1b", "#6e2a0e"],
  blue: ["#cde2fb", "#9ec5f4", "#6da7ec", "#3987e5", "#256abf", "#184f95", "#0d366b"],
  ochre: ["#f3eade", "#e7cdaa", "#d6ac72", "#ba9054", "#9a7236", "#7a561c", "#583c0f"],
};
// Diverging: two hues and a grey midpoint, four equal steps per arm, listed from the
// midpoint outward. Dark mode has its own steps (brighter outward), not an inversion.
export const DIVERGING = {
  light: { neutral: "#f0efec", warm: ["#e7c9c6", "#e09d97", "#dd635e", "#bf3637"], cool: ["#c4d2e6", "#94b4de", "#5791dc", "#2c6ec0"] },
  dark: { neutral: "#383835", warm: ["#961c21", "#b73032", "#d14e4b", "#df746d"], cool: ["#155198", "#2768b8", "#3d81d6", "#699bdc"] },
};

const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const delin = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

export function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toOklab([r8, g8, b8]) {
  const r = lin(r8 / 255), g = lin(g8 / 255), b = lin(b8 / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function fromOklab([L, a, b]) {
  const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
  const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
  const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
  const c = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return c.map((v) => Math.round(255 * Math.min(1, Math.max(0, delin(Math.min(1, Math.max(0, v)))))));
}

/** 256-entry lookup table (Uint32, little-endian RGBA) interpolated in OKLab between hex stops. */
export function buildLut(stops, n = 256) {
  const lab = stops.map((h) => toOklab(hexToRgb(h)));
  const lut = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * (lab.length - 1);
    const k = Math.min(lab.length - 2, Math.floor(t)), f = t - k;
    const [r, g, b] = fromOklab(lab[k].map((v, j) => v + (lab[k + 1][j] - v) * f));
    lut[i] = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
  }
  return lut;
}

export function lutHex(lut, i) {
  const v = lut[i];
  return "#" + [v & 255, (v >> 8) & 255, (v >> 16) & 255].map((c) => c.toString(16).padStart(2, "0")).join("");
}

/** Stops for a value map of one index: one-hue ramp, anchor flipped in dark. */
export function sequentialStops(index, theme) {
  const r = RAMPS[index.ramp];
  return theme === "dark" ? r.slice().reverse() : r.slice();
}

/** Stops for a change map, left (decrease) to right (increase). An increase is drawn warm
 *  (red) when index.warm > 0 and cool (blue) when index.warm < 0. */
export function divergingStops(index, theme) {
  const d = DIVERGING[theme === "dark" ? "dark" : "light"];
  const left = index.warm > 0 ? d.cool : d.warm, right = index.warm > 0 ? d.warm : d.cool;
  return [...left.slice().reverse(), d.neutral, ...right];
}

// ---- field decoding ---------------------------------------------------------------
// Inverse of build_site_data.encode_field: uint16 little-endian, each row delta-coded
// (every sample after the first holds its difference from the left neighbour, mod 65536).
export function decodeField(raw, ny, nx) {
  if (raw.byteLength !== ny * nx * 2) throw new Error(`field is ${raw.byteLength} bytes, expected ${ny * nx * 2}`);
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const q = new Uint16Array(ny * nx);
  for (let y = 0, i = 0; y < ny; y++) {
    let acc = 0;
    for (let x = 0; x < nx; x++, i++) {
      acc = (acc + dv.getUint16(i * 2, true)) & 0xffff;
      q[i] = acc;
    }
  }
  return q;
}

/** value = vmin + q * step; NODATA becomes NaN. */
export function dequantize(q, vmin, step) {
  const v = new Float32Array(q.length);
  for (let i = 0; i < q.length; i++) v[i] = q[i] === NODATA ? NaN : vmin + q[i] * step;
  return v;
}

// ---- change -----------------------------------------------------------------------
/** Median of the finite values (same rule as numpy.nanmedian in the builder). */
export function medianFinite(a) {
  const f = [];
  for (let i = 0; i < a.length; i++) if (Number.isFinite(a[i])) f.push(a[i]);
  if (!f.length) return NaN;
  f.sort((x, y) => x - y);
  const m = f.length >> 1;
  return f.length % 2 ? f[m] : (f[m - 1] + f[m]) / 2;
}

/** Floor under which a baseline is too small for a percentage to mean anything. */
export const pctFloor = (baseMedian) => 0.05 * baseMedian;

/** Change of one value against its baseline, in the unit the map shows. Same rule as
 *  build_site_data.change_field: 'abs' is the difference, 'pct' is percent of the
 *  baseline and is empty (NaN) where the baseline is at or below pctFloor. */
export function changeValue(f, b, mode, floor) {
  if (!Number.isFinite(f) || !Number.isFinite(b)) return NaN;
  if (mode === "abs") return f - b;
  return b > floor ? (100 * (f - b)) / b : NaN;
}

export function changeArray(fut, base, mode, baseMedian) {
  const out = new Float32Array(fut.length), floor = pctFloor(baseMedian);
  for (let i = 0; i < fut.length; i++) out[i] = changeValue(fut[i], base[i], mode, floor);
  return out;
}

// ---- grid and drawing -------------------------------------------------------------
const D2R = Math.PI / 180;
export const mercY = (lat) => Math.atanh(Math.sin(lat * D2R));           // radians, equator 0
export const invMercY = (y) => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) / D2R;

/** Cell under a longitude/latitude, or null outside the grid. */
export function cellAt(grid, lng, lat) {
  const col = Math.floor((lng - grid.west) / grid.dx), row = Math.floor((grid.north - lat) / grid.dy);
  return col < 0 || row < 0 || col >= grid.nx || row >= grid.ny ? null : { col, row };
}

export function cellCentre(grid, col, row) {
  return { lng: grid.west + (col + 0.5) * grid.dx, lat: grid.north - (row + 0.5) * grid.dy };
}

/** For a W-pixel-wide image laid over the grid in Web Mercator (the map stretches an image
 *  linearly in Mercator between its corners): image height, and for every image column and
 *  row the grid column and row to read. Nearest cell, so every drawn pixel is one real cell. */
export function pixelMaps(grid, W) {
  const yN = mercY(grid.north), yS = mercY(grid.south);
  const H = Math.max(1, Math.round((W * (yN - yS)) / ((grid.east - grid.west) * D2R)));
  const cols = new Int32Array(W), rows = new Int32Array(H);
  for (let x = 0; x < W; x++) cols[x] = Math.min(grid.nx - 1, Math.floor(((x + 0.5) / W) * grid.nx));
  for (let y = 0; y < H; y++) {
    const lat = invMercY(yN - ((y + 0.5) / H) * (yN - yS));
    rows[y] = Math.min(grid.ny - 1, Math.max(0, Math.floor((grid.north - lat) / grid.dy)));
  }
  return { W, H, cols, rows };
}

/** Fill `out` (Uint32Array of W*H, from ImageData) with LUT colours; transparent where no data. */
export function paint(values, nx, maps, lut, lo, hi, out) {
  const { W, H, cols, rows } = maps, n = lut.length - 1, k = hi > lo ? n / (hi - lo) : 0;
  for (let y = 0, o = 0; y < H; y++) {
    const base = rows[y] * nx;
    for (let x = 0; x < W; x++, o++) {
      const v = values[base + cols[x]];
      if (v !== v) { out[o] = 0; continue; }             // NaN: no data
      const i = Math.round((v - lo) * k);
      out[o] = lut[i < 0 ? 0 : i > n ? n : i];
    }
  }
}

// ---- text -------------------------------------------------------------------------
export function fmt(v, decimals, lang, signed = false) {
  if (!Number.isFinite(v)) return "–";
  const s = v.toLocaleString(lang === "id" ? "id-ID" : "en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return signed && v > 0 ? "+" + s : s;
}

/** Round, evenly spaced tick values covering [lo, hi]. */
export function niceTicks(lo, hi, target = 5) {
  const span = hi - lo;
  if (!(span > 0)) return [lo];
  const pow = Math.pow(10, Math.floor(Math.log10(span / target)));
  let best = null;
  for (const m of [1, 2, 5, 10]) {                       // the step whose tick count is closest to the target (never fewer than 3)
    const step = m * pow, first = Math.ceil(lo / step - 1e-9) * step;
    const n = Math.floor((hi - first) / step + 1e-9) + 1, score = Math.abs(n - target) + (n < 3 ? 10 : 0);
    if (!best || score < best.score) best = { step, first, n, score };
  }
  return Array.from({ length: best.n }, (_, i) => +(best.first + i * best.step).toPrecision(12));
}
