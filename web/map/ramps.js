// Display ranges and colour ramps for the weather layers, and the legend helpers that read them.
// Moved out of web/map.js unchanged (27 December 2026); map.js imports it.

// Display ranges and colour ramps. These are presentation, not encoding: the
// encoding range in the manifest is deliberately wider so nothing clips, and
// these narrower ranges are what make the map readable.
// Each parameter has its own colour map, chosen for what it measures:
//   wind      speed, sequential, white when calm, then blue -> green -> red -> purple
//   temp      diverging around freezing: purple/blue cold, green mild, yellow -> red -> purple hot (most stops warm)
//   precip    white when dry or missing, then pale green -> green -> yellow -> red -> purple -> blue
//   cloud     white with rising opacity, so clear sky stays clear
//   msl       diverging around the standard 1013 hPa: purple low, orange high
// stops are [value, [r, g, b, alpha 0..255]]; `opacity` multiplies the alpha
// when drawn. The legend is built from this same table, so the key cannot
// drift from the colours on the map. `evenLegend` spaces the legend by stop
// instead of by value, for fields (precipitation) where most of the interest
// is crowded near zero.
// Stops for flat one-degree bands from `lo` to `hi`, colour stepping evenly from `from` (the band starting at
// lo) to `to` (the last band). Each band holds its colour up to 0.1 below the next edge.
export function degreeBands(lo, hi, from, to) {
  const n = hi - lo, out = [];
  for (let j = 0; j < n; j++) {
    const t = n === 1 ? 1 : j / (n - 1), c = from.map((v, k) => Math.round(v + (to[k] - v) * t));
    out.push([lo + j, c], [lo + j + (j === n - 1 ? 1 : 0.9), c]);
  }
  return out;
}
// Where a value sits on a stop-spaced legend bar (0 to 1): the stops are equally far apart, so a value between
// two stops is placed by how far it is between them. Used for the ticks a ramp names itself (`ticks` with
// `evenLegend`); tested in tests/legend.test.js, which reads this function out of this file, so keep it a
// top-level `function` that ends with a "}" in column 0.
export function legendTickPos(stops, v) {
  const n = stops.length;
  const k = Math.max(0, stops.findIndex(([s], i) => i === n - 1 || stops[i + 1][0] >= v));
  if (k >= n - 1) return 1;
  const [a, b] = [stops[k][0], stops[k + 1][0]];
  return (k + Math.min(1, Math.max(0, (v - a) / (b - a)))) / (n - 1);
}

export const RAMPS = {
  // Winds above 25 m/s are rare, so the colours run out at 25 (purple, and
  // anything stronger stays purple) and the common 10-20 m/s range gets more of them.
  wind: { display: [0, 25], unitLabel: "m/s", opacity: 0.7, ticks: [0, 5, 10, 15, 20, 25],
    stops: [
      [0,  [22, 38, 112, 200]], [1.5, [30, 62, 140, 185]],
      [3.5, [43, 105, 178, 185]], [5.5, [43, 163, 181, 215]], [7.5, [58, 190, 140, 225]],
      [9.5, [111, 208, 106, 235]], [11.5, [188, 222, 88, 240]], [13.5, [242, 224, 74, 245]],
      [17, [245, 154, 58, 250]], [21, [229, 71, 63, 255]], [25, [184, 35, 154, 255]]] },
  // Most of the people using the map live where it is 22-34 °C all year, so the warm end gets most of the
  // stops (a new hue every 3 °C from 22 up) and the legend is spaced by stop: on a linear ramp that whole
  // range was two shades of orange. The cold end keeps its four stops so the rest of the world still reads.
  temp: { display: [-40, 45], unitLabel: "°C", opacity: 0.72, evenLegend: true, ticks: [-40, 0, 10, 20, 25, 30, 35, 40],
    stops: [
      [-40, [42, 10, 94, 255]],  [-25, [63, 75, 184, 255]], [-10, [61, 143, 224, 255]],
      [0,   [159, 216, 238, 255]], [10, [127, 207, 138, 255]], [18, [206, 228, 112, 255]],
      [22,  [250, 224, 92, 255]],  [25, [250, 184, 62, 255]],  [28, [240, 134, 46, 255]],
      [31,  [224, 78, 50, 255]],   [34, [188, 30, 46, 255]],   [37, [138, 14, 70, 255]],
      [40,  [100, 10, 92, 255]],   [45, [62, 6, 64, 255]]] },
  // The data is the 3-hour accumulation (mm/3h); `showScale` turns it into the
  // mm/h that the key and the hover value show, so the stops are 3 x the rate.
  precip: { display: [0, 90], unitLabel: "mm/h", showScale: 1 / 3, opacity: 0.9, evenLegend: true, legendMinWhite: true,
    stops: [
      [0,   [255, 255, 255, 235]], [0.3, [214, 240, 220, 235]], [1.5, [155, 231, 164, 215]],
      [3,   [31, 158, 79, 210]], [7.5, [243, 227, 71, 235]], [15,  [245, 154, 43, 245]],
      [30,  [226, 54, 46, 250]], [60,  [176, 18, 154, 255]], [90, [38, 58, 200, 255]]] },
  cloud: { display: [0, 100], unitLabel: "%", opacity: 0.9, ticks: [0, 25, 50, 75, 100],
    stops: [
      [0,   [255, 255, 255, 0]],   [20, [235, 240, 250, 40]], [50, [235, 240, 250, 120]],
      [80,  [150, 215, 165, 190]], [100, [255, 255, 255, 235]]] },
  msl: { display: [960, 1045], unitLabel: "hPa", opacity: 0.72, ticks: [960, 980, 1000, 1013, 1030, 1045],
    stops: [
      [960,  [91, 58, 156, 255]],  [985,  [63, 127, 212, 255]], [1000, [143, 208, 232, 255]],
      [1013, [242, 242, 242, 255]], [1025, [245, 199, 106, 255]], [1040, [224, 112, 58, 255]],
      [1045, [212, 72, 47, 255]]] },
};

// Colours for the presets' own fields. heatindex follows the NWS risk bands
// (27 caution, 32 extreme caution, 41 danger, 54 extreme danger, all degC) with
// a soft ramp between them; below 27 it fades to white, because the index says
// nothing useful for cool air. cloudveil is cloud as a translucent white haze,
// light enough to sit under other fields; `source` names the data layer.
// What the precipitation is, for the Synoptic overview. ECMWF's `ptype` says one of these per grid cell and
// the map draws that category as it is, in its own colour that strengthens with the rain rate (the same
// 3-hour scale as precip, so the stops match). `rows` is the order of the ramp texture (one row each);
// `codes` are the ECMWF ptype values that draw in that row. Codes outside the table (2 thunderstorm, 10 hail,
// 11 drizzle) draw as rain; 4 (mixed/ice) and 9 (graupel) as ice pellets.
export const PTYPE_CLASSES = [
  { key: "rain", name: "Rain", nameID: "Hujan", codes: [1], stops: null },       // the precip ramp itself
  { key: "freezing", name: "Freezing rain", nameID: "Hujan beku", codes: [3],
    stops: [[0, [255, 255, 255, 235]], [0.3, [253, 228, 226, 235]], [1.5, [248, 170, 172, 220]],
            [3, [238, 96, 114, 215]], [7.5, [214, 44, 84, 235]], [15, [178, 22, 64, 245]],
            [30, [142, 12, 52, 250]], [60, [110, 8, 44, 255]], [90, [84, 6, 38, 255]]] },
  { key: "snow", name: "Snow", nameID: "Salju", codes: [5],
    stops: [[0, [255, 255, 255, 235]], [0.3, [219, 234, 252, 235]], [1.5, [150, 196, 246, 220]],
            [3, [74, 144, 226, 215]], [7.5, [52, 96, 200, 235]], [15, [60, 60, 190, 245]],
            [30, [88, 40, 170, 250]], [60, [110, 30, 150, 255]], [90, [130, 20, 130, 255]]] },
  { key: "wetsnow", name: "Wet snow", nameID: "Salju basah", codes: [6],
    stops: [[0, [255, 255, 255, 235]], [0.3, [221, 244, 248, 235]], [1.5, [150, 224, 236, 220]],
            [3, [64, 190, 214, 215]], [7.5, [30, 150, 186, 235]], [15, [20, 112, 160, 245]],
            [30, [16, 80, 130, 250]], [60, [12, 56, 100, 255]], [90, [8, 40, 80, 255]]] },
  { key: "mix", name: "Rain/snow mix", nameID: "Campuran hujan/salju", codes: [7],
    stops: [[0, [255, 255, 255, 235]], [0.3, [244, 224, 242, 235]], [1.5, [232, 172, 224, 220]],
            [3, [206, 112, 198, 215]], [7.5, [176, 72, 172, 235]], [15, [150, 42, 152, 245]],
            [30, [122, 22, 132, 250]], [60, [100, 14, 112, 255]], [90, [80, 10, 96, 255]]] },
  { key: "pellets", name: "Ice pellets", nameID: "Butiran es", codes: [8],
    stops: [[0, [255, 255, 255, 235]], [0.3, [250, 240, 224, 235]], [1.5, [240, 214, 170, 220]],
            [3, [222, 178, 110, 215]], [7.5, [196, 138, 64, 235]], [15, [160, 100, 40, 245]],
            [30, [120, 70, 28, 250]], [60, [90, 50, 20, 255]], [90, [64, 36, 14, 255]]] },
  { key: "frzdrizzle", name: "Freezing drizzle", nameID: "Gerimis beku", codes: [12],
    stops: [[0, [255, 255, 255, 235]], [0.3, [253, 232, 243, 235]], [1.5, [248, 190, 224, 220]],
            [3, [240, 140, 200, 215]], [7.5, [226, 90, 176, 235]], [15, [200, 50, 150, 245]],
            [30, [160, 30, 120, 250]], [60, [124, 20, 96, 255]], [90, [96, 14, 76, 255]]] },
];
export const PTYPE_ROW = Object.fromEntries(PTYPE_CLASSES.map((c, i) => [c.key, i]));
// The colour of a category at a moderate rate (3 mm / 3 h), for the keys.
export const ptypeSwatch = (key) => {
  const st = key === "rain" ? RAMPS.precip.stops : PTYPE_CLASSES[PTYPE_ROW[key]].stops;
  return st.find(([v]) => v === 3)[1];
};

Object.assign(RAMPS, {
  heatindex: { display: [24, 56], unitLabel: "°C", opacity: 0.78, legendMinWhite: true, ticks: [27, 32, 41, 54],
    // NWS danger levels, marked on the key at the value where each begins.
    marks: [[27, "Caution"], [32, "Extreme caution"], [41, "Danger"], [54, "Extreme danger"]],
    marksBelow: "Below caution",
    marksID: [[27, "Hati-hati"], [32, "Sangat hati-hati"], [41, "Bahaya"], [54, "Bahaya ekstrem"]],
    marksBelowID: "Di bawah hati-hati",
    stops: [
      [24, [255, 255, 255, 235]], [27, [250, 232, 96, 190]],
      [32, [246, 162, 52, 230]], [41, [224, 62, 50, 245]], [54, [150, 26, 150, 255]],
      [56, [110, 14, 120, 255]]] },
  // UTCI, the feels-like temperature for a standing person. Category edges are
  // the standard UTCI heat-stress classes: 26 moderate, 32 strong, 38 very
  // strong, 46 extreme (all degC). Below 26 there is no heat stress and the
  // field fades to white. utci_shade draws the same colours from the shade layer;
  // the sun / shade toggle picks which data layer the page reads (fieldSource).
  // Drawn as flat bands, one per degree, and keyed as four blocks over "no heat stress" (discrete: true).
  // The colours are the scheme chosen for Heat stress (9 December 2026): inside each class the bands go
  // from light at its lower edge to dark at its upper edge, ending on the scheme's own colour
  // (Moderate: cream to yellow; Strong: light orange to orange; Very strong: light red to red;
  // Extreme: plum to dark maroon, up to 52 degC). The key shows each class as its steps, light to dark.
  utci_sun: { display: [20, 52], unitLabel: "°C", opacity: 0.78, legendMinWhite: true, ticks: [26, 32, 38, 46],
    discrete: true,
    marks: [[26, "Moderate"], [32, "Strong"], [38, "Very strong"], [46, "Extreme"]],
    marksBelow: "No heat stress",
    marksID: [[26, "Sedang"], [32, "Kuat"], [38, "Sangat kuat"], [46, "Ekstrem"]],
    marksBelowID: "Tanpa tekanan panas",
    stops: [
      [20, [255, 255, 255, 235]], [25.9, [255, 255, 255, 235]],
      ...degreeBands(26, 32, [251, 228, 172, 225], [252, 208, 96, 235]),
      ...degreeBands(32, 38, [253, 190, 130, 240], [249, 123, 43, 245]),
      ...degreeBands(38, 46, [226, 110, 100, 245], [189, 33, 40, 250]),
      ...degreeBands(46, 52, [122, 12, 66, 255], [74, 10, 48, 255])] },
  wetbulb: { display: [20, 34], unitLabel: "°C", opacity: 0.78, legendMinWhite: true, ticks: [24, 26, 28, 30, 31],
    stops: [
      [20, [255, 255, 255, 235]], [22, [214, 238, 228, 170]], [24, [196, 226, 128, 190]],
      [26, [250, 226, 92, 205]], [28, [246, 162, 52, 230]], [30, [224, 62, 50, 245]],
      [31, [190, 30, 80, 250]], [34, [110, 14, 120, 255]]] },
  // Estimated UV index, WHO classes: low below 3, moderate 3, high 6, very high 8, extreme 11.
  // Hard steps at the class edges; near-zero (night) is transparent.
  uvi: { display: [0, 13], unitLabel: "UVI", opacity: 0.78, legendMinWhite: true, ticks: [3, 6, 8, 11],
    marks: [[3, "Moderate"], [6, "High"], [8, "Very high"], [11, "Extreme"]], marksBelow: "Low",
    marksID: [[3, "Sedang"], [6, "Tinggi"], [8, "Sangat tinggi"], [11, "Ekstrem"]], marksBelowID: "Rendah",
    stops: [
      [0, [88, 180, 96, 0]], [2.9, [88, 180, 96, 0]],
      [3, [250, 214, 40, 255]], [5.9, [250, 214, 40, 255]], [6, [246, 140, 40, 255]], [7.9, [246, 140, 40, 255]],
      [8, [226, 50, 46, 255]], [10.9, [226, 50, 46, 255]], [11, [160, 60, 190, 255]], [13, [160, 60, 190, 255]]] },
  // Cloud by level, all black on the white map: each level is a black veil whose
  // strength follows its cover, and the veils stack, so where low, middle and
  // high cloud overlap the map is darkest. Thin cloud already starts at a mid
  // grey (not near-white), and clear sky, below 10 to 20% cover, stays white.
  lowcloud:  { source: "lcc", display: [0, 100], unitLabel: "%", opacity: 0.32,
    stops: [[0, [8, 10, 16, 0]], [10, [8, 10, 16, 0]], [20, [8, 10, 16, 190]], [100, [8, 10, 16, 255]]] },
  midcloud:  { source: "mcc", display: [0, 100], unitLabel: "%", opacity: 0.32,
    stops: [[0, [8, 10, 16, 0]], [10, [8, 10, 16, 0]], [20, [8, 10, 16, 190]], [100, [8, 10, 16, 255]]] },
  highcloud: { source: "hcc", display: [0, 100], unitLabel: "%", opacity: 0.32,
    stops: [[0, [8, 10, 16, 0]], [10, [8, 10, 16, 0]], [20, [8, 10, 16, 190]], [100, [8, 10, 16, 255]]] },
  // Colours of the sea-level pressure isobars (lines only, never filled):
  // blue low, red high. 995 to 1030 hPa spans deep lows to strong highs; values
  // outside keep the end colours.
  mslline: { display: [995, 1030], unitLabel: "hPa", opacity: 1, ticks: [1000, 1010, 1020, 1030],
    // Saturated and dark enough to read on the white map (pale cyan and yellow vanish there).
    stops: [[995, [24, 62, 220, 255]], [1004, [0, 138, 186, 255]], [1012, [186, 126, 0, 255]],
            [1021, [224, 82, 22, 255]], [1030, [196, 24, 42, 255]]] },
  // Local storms preset (step 1, docs/local-storms-plan.md): most-unstable CAPE. White at 0 (common outside the
  // wet tropics) through green, yellow, orange to red at the top of the encoding range (4,000 J/kg); same
  // white-at-zero, stop-spaced legend style as precip, since most of the interest is in the 1,000-2,500 J/kg
  // band the Java feasibility check found, not the rare top of the scale.
  mucape: { display: [0, 4000], unitLabel: "J/kg", opacity: 0.85, evenLegend: true, legendMinWhite: true,
    stops: [
      [0,    [255, 255, 255, 235]], [300,  [214, 240, 220, 230]], [800,  [160, 221, 140, 225]],
      [1500, [243, 214, 70, 235]],  [2200, [240, 140, 40, 245]],  [3000, [214, 40, 46, 250]],
      [4000, [130, 20, 90, 255]]] },
  // Precipitable water as contour lines only (never filled), over the CAPE colour: a single muted teal so it
  // reads as secondary information, not a second competing colour field.
  tcwvline: { display: [20, 90], unitLabel: "kg/m²", opacity: 1,
    stops: [[20, [20, 130, 140, 255]], [90, [20, 130, 140, 255]]] },
  cloudveil: { source: "cloud", display: [0, 100], unitLabel: "%", opacity: 1,
    stops: [[0, [255, 255, 255, 0]], [25, [235, 240, 250, 0]], [60, [240, 245, 255, 70]],
            [100, [255, 255, 255, 150]]] },
  // Mountain hiking: only cloud cover of 100 % (full overcast) is drawn, as a translucent cartoon-white cloud; nothing below it.
  cloudcartoon: { source: "cloud", label: "Cloud cover", display: [0, 100], unitLabel: "%", opacity: 1, ticks: [0, 100],
    stops: [[0, [255, 255, 255, 0]], [98.5, [255, 255, 255, 0]], [99.7, [255, 255, 255, 115]], [100, [255, 255, 255, 115]]] },
  // Stargazing: cloud is the colour. Same two colours as before, inverted: overcast is the strong sky blue (not
  // green, which is the aurora's colour), partly cloudy fades out around 45 %, and clear sky goes to black at 0 %. Note real total cloud cover averages about 63 %, so blue covers much of the Earth.
  astrocloud: { source: "cloud", label: "Cloud cover", display: [0, 100], unitLabel: "%", opacity: 1, ticks: [0, 25, 50, 75, 100],
    stops: [[0, [0, 0, 0, 150]], [25, [0, 0, 0, 80]], [45, [70, 150, 255, 0]],
            [65, [70, 150, 255, 80]], [85, [70, 150, 255, 165]], [100, [70, 150, 255, 190]]] },
});

// Stargazing overlays that are not forecast layers. Both are small static or near-real-time images
// (pipeline/aurora.py, pipeline/darksky.py) that the page colours itself and lays under the cloud.
// aurora: OVATION probability of visible aurora, 0 to 100 %, [value, r, g, b, alpha] stops.
// lights: light-pollution proxy (coloured like city light seen in the sky: warm amber at the edges, yellow, then warm white), VIIRS radiance in nW/cm2/sr, spread to the glow around towns; the stops
// are on radiance, and `classes` names the bands for the hover text and the key. Dark is left clear
// on purpose: the places to go are the ones with no glow on them.
export const ASTRO = {
  aurora: { stops: [[3, 60, 255, 140, 0], [6, 60, 255, 140, 120], [12, 50, 255, 120, 200], [25, 90, 255, 110, 240],
                    [50, 190, 255, 90, 252], [75, 255, 120, 230, 255], [100, 255, 70, 170, 255]],
            // bands for the key and the hover text: [lower edge %, name]
            classes: [[75, "Very likely"], [50, "Likely"], [25, "Possible"], [12, "Faint"], [6, "Slight"]],
            classesID: [[75, "Sangat mungkin"], [50, "Mungkin"], [25, "Bisa jadi"], [12, "Samar"], [6, "Sedikit"]] },
  lights: { stops: [[0.25, 255, 170, 40, 0], [0.5, 255, 165, 40, 70], [1, 255, 175, 50, 125],
                    [3, 255, 195, 70, 180], [10, 255, 218, 110, 220], [30, 255, 235, 160, 242], [100, 255, 248, 215, 252]],
            classes: [[0, "Dark"], [0.25, "Faint glow"], [1, "Moderate glow"], [3, "Bright glow"], [10, "Very bright"], [30, "City centre"]],
            classesID: [[0, "Gelap"], [0.25, "Pendar samar"], [1, "Pendar sedang"], [3, "Pendar terang"], [10, "Sangat terang"], [30, "Pusat kota"]] },
  // The harmonized DMSP + VIIRS index (units "dn", 0 to 63, linear, city cores saturate at 63): same colours,
  // thresholds from its spread values (about 17 % of the globe is above 0.2, a village is around 1 to 2,
  // Jakarta 40).
  lightsDN: { stops: [[0.2, 255, 170, 40, 0], [0.5, 255, 165, 40, 70], [1.5, 255, 175, 50, 125],
                      [4, 255, 195, 70, 180], [12, 255, 218, 110, 220], [30, 255, 235, 160, 242], [63, 255, 248, 215, 252]],
              classes: [[0, "Dark"], [0.25, "Faint glow"], [1, "Moderate glow"], [4, "Bright glow"], [12, "Very bright"], [30, "City centre"]],
              classesID: [[0, "Gelap"], [0.25, "Pendar samar"], [1, "Pendar sedang"], [4, "Pendar terang"], [12, "Sangat terang"], [30, "Pusat kota"]] },
  auroraWindowH: 3,        // the OVATION nowcast is only meaningful this many hours either side of its time
};

export const dataOf = (item) => item.kind === "fill" ? (RAMPS[item.ramp].source || item.ramp) : item.layer;
