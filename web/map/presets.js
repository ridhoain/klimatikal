// The presets: one information goal each, as a stack of layers drawn bottom to top (PRESETS, with astro,
// convection and hike added below it), and what they need: heat-stress tiers, hiking and terrain colours,
// the divergent-wind particles and the equatorial-wave definitions and diagrams.
// Moved out of web/map.js unchanged (27 December 2026); map.js imports it.

// ---------------------------------------------------------------------------
// Presets: one information goal each, as a stack of layers drawn bottom to top.
//   fill      a colour field; `ramp` names the colours, the data is
//             RAMPS[ramp].source or the ramp's own name
//   contour   isolines of `layer` every `interval` units, every `major`-th one
//             heavier
//   particles the wind streaks (`layer` is the vector layer)
// `main` is the layer the hover value and the coast colours follow, and whose
// colour bar is the legend. `explain` is the plain-language reading of the map,
// hidden until the "i" on the legend is pressed; `keys` are colour keys for
// layers with no bar of their own, drawn in a box of their own. A preset is only
// offered when the run has every layer it needs, so an older run still loads.
// With no preset chosen the page behaves as before: the selected layer plus
// wind particles.
// ---------------------------------------------------------------------------
// Mountain hiking: the colour of the map is the height of the ground, in flat bands (a cartoon-style colour map).
// [lower edge in metres, colour, name]. The sea is SEA_BLUE: the terrain source is flattened to 0 m below sea level.
// Heat stress classes for the warning popup and the heat area panel: [lower edge, English name, colour, English reason,
// Indonesian name, Indonesian reason]. UTCI classes are the standard ones; wet-bulb and UV bands as on the map's keys.
export const HEAT_TIERS = {
  utci: [[46, "Extreme heat stress", "#9a1a5c", "Heatstroke is a real risk within minutes to an hour of outdoor activity. The body cannot shed heat fast enough.",
          "Tekanan panas ekstrem", "Sengatan panas bisa terjadi dalam hitungan menit hingga satu jam aktivitas luar ruang. Tubuh tidak mampu membuang panas cukup cepat."],
         [38, "Very strong heat stress", "#d8343a", "Heat exhaustion and heatstroke are likely with any exertion or long exposure. Limit time outdoors to short spells.",
          "Tekanan panas sangat kuat", "Kelelahan panas dan sengatan panas kemungkinan besar terjadi saat aktivitas fisik atau paparan panas yang lama. Batasi aktivitas luar ruang, cukup sebentar-sebentar."],
         [32, "Strong heat stress", "#f97b2b", "Heat exhaustion is possible with exertion. Drink often and rest in the shade.",
          "Tekanan panas kuat", "Kelelahan panas bisa terjadi saat aktivitas fisik. Minum lebih sering dan beristirahat di tempat teduh."],
         [26, "Moderate heat stress", "#e0b020", "Tiring in the open, mainly with activity.",
          "Tekanan panas sedang", "Melelahkan di tempat terbuka, terutama saat aktivitas fisik."],
         [-99, "No heat stress", "#8a93a8", "", "Tanpa tekanan panas", ""]],
  wb: [[35, "At the limit of human tolerance", "#a02aa8", "Hours at this level can kill even fit people resting in the shade.",
        "Di batas toleransi manusia", "Beberapa jam pada tingkat ini bisa berakibat fatal, bahkan bagi orang sehat yang beristirahat di tempat teduh."],
       [31, "Dangerous", "#be1e50", "Sweat barely cools the body (sweat drop on the map). Hours outdoors can overheat people even at rest; older people, children and people with heart or lung disease are most at risk.",
        "Berbahaya", "Keringat hampir tidak mendinginkan tubuh (tetes keringat di peta). Berjam-jam di luar ruang bisa membuat tubuh kepanasan meski beristirahat; lansia, anak-anak dan penderita penyakit jantung atau paru paling berisiko."],
       [28, "Oppressive", "#e0603a", "Sweat evaporates poorly; hard work outdoors becomes risky.",
        "Gerah", "Keringat sulit menguap; aktivitas fisik berat di luar ruang menjadi berisiko."],
       [24, "Humid", "#9a8a2a", "Sweat still cools you, but more slowly.", "Lembap", "Keringat masih mendinginkan, tetapi lebih lambat."],
       [-99, "Comfortable air", "#8a93a8", "", "Udara nyaman", ""]],
  uv: [[11, "Extreme", "#a03cbe", "Unprotected skin burns in minutes; stay out of the midday sun.", "Ekstrem", "Kulit tanpa pelindung terbakar dalam hitungan menit; hindari matahari tengah hari."],
       [8, "Very high", "#e2322e", "Unprotected skin burns in a few minutes. Cover up and use sunscreen.", "Sangat tinggi", "Kulit tanpa pelindung terbakar dalam beberapa menit. Tutupi kulit dan pakai tabir surya."],
       [6, "High", "#f68c28", "Skin burns in about 15 to 20 minutes unprotected.", "Tinggi", "Kulit tanpa pelindung terbakar dalam sekitar 15 sampai 20 menit."],
       [3, "Moderate", "#c9a800", "Burns are possible in under an hour; protect if outside long.", "Sedang", "Kulit bisa terbakar dalam kurang dari satu jam; lindungi kulit bila lama di luar ruang."],
       [-99, "Low", "#8a93a8", "", "Rendah", ""]],
};
// Icons of the hiking hazards as SVG path data (24 x 24, stroked): the panel draws them as SVG, the share picture as canvas paths.
export const HIKE_ICON_D = {
  storm: ["M13 2 5 14h6l-1 8 8-12h-6z"],
  cold: ["M10 14.5V5a2 2 0 1 1 4 0v9.5a4 4 0 1 1-4 0z", "M12 9v7"],
  wind: ["M3 8c3 0 4-3 7-3s3 3 6 3h4", "M3 13h13c3 0 3 3 6 3", "M3 18c3 0 4-2 7-2"],
  fog: ["M3 7h12M6 12h15M3 17h12M9 21h8"],
  rain: ["M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"],
  ground: ["M3 20h18", "M5 20c1-4 3-6 7-6s6 2 7 6", "M9 11c0-1.5 1-2.2 1-3.5M14 11c0-1.5 1-2.2 1-3.5"],
  fire: ["M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5.3 1.5 1 2.3 2 2.5C11 8.5 11 5.5 12 3z"],
  uv: ["M8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0", "M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"],
  volcano: ["M3 21 9.5 9h5L21 21z", "M10 5.5c.8-1 .2-2 1-3M14 5c.8-1 .2-2 1-3"],
};
export const SEA_BLUE = "#8ed3f0";      // the sea: a calm cartoon blue (the terrain source is flattened to 0 m below sea level)
export const PARK_COLOURS = { national_park: "#0a7a3c", reserve: "#8a4b12" };   // national parks: dark green; cagar alam and other reserves: brown
export const TERRAIN_COLOURS = [
  // Below 500 m the bands are 50 to 100 m wide: a greener-to-yellower run of cartoon greens, so the lowlands read apart.
  // Fourth element: the Indonesian name, read by App.hikeLegendHTML via this.tr.
  [1, "#4fcf8a", "Under 50 m", "Di bawah 50 m"],
  [50, "#6fd77a", "50 to 100 m", "50 hingga 100 m"],
  [100, "#8fdc68", "100 to 200 m", "100 hingga 200 m"],
  [200, "#aee163", "200 to 300 m", "200 hingga 300 m"],
  [300, "#c9e65f", "300 to 400 m", "300 hingga 400 m"],
  [400, "#e0e95c", "400 to 500 m", "400 hingga 500 m"],
  [500, "#f6e45c", "500 to 1,000 m", "500 hingga 1.000 m"],
  [1000, "#f9b94f", "1,000 to 1,500 m", "1.000 hingga 1.500 m"],
  [1500, "#f58b4c", "1,500 to 2,000 m", "1.500 hingga 2.000 m"],
  [2000, "#ea5f4f", "2,000 to 2,500 m", "2.000 hingga 2.500 m"],
  [2500, "#d4508f", "2,500 to 3,000 m", "2.500 hingga 3.000 m"],
  [3000, "#a35fcf", "3,000 to 3,500 m", "3.000 hingga 3.500 m"],
  [3500, "#6f7ce6", "3,500 to 4,000 m", "3.500 hingga 4.000 m"],
  [4000, "#f4f7ff", "Above 4,000 m", "Di atas 4.000 m"],
];
// The MapLibre colour-relief expression for it: hard steps (each band's colour is held up to just under the next edge).
export function terrainColourExpression() {
  const out = ["interpolate", ["linear"], ["elevation"], -500, SEA_BLUE, 0.5, SEA_BLUE];
  TERRAIN_COLOURS.forEach(([lo, col], i) => {
    out.push(i === 0 ? 1 : lo, col);
    const next = TERRAIN_COLOURS[i + 1];
    if (next) out.push(next[0] - 0.01, col);
  });
  out.push(9000, TERRAIN_COLOURS[TERRAIN_COLOURS.length - 1][1]);
  return out;
}

export const PRESETS = {
  heat: {
    order: 1,
    label: "Heat stress",
    labelID: "Tekanan panas",
    goal: "How hot does it feel outdoors?",
    main: "utci_sun",
    sunShade: true,      // shows the sun / shade toggle; the data layer follows it (fieldSource)
    tcAlways: true,      // UTCI always moved to the real ground height (from zoom 5); no Height adj. button
    meteogram: "heat",   // the meteogram plots UTCI (sun and shade) and the UV index instead of the usual five variables
    hazard: { layer: "utci_sun", level: "Very strong", blockPx: 44 },
    sweat: { layer: "wetbulb", level: 31, blockPx: 44 },       // blinking sweat drop where wet-bulb reaches 31 degC
    stack: [
      { kind: "fill", ramp: "utci_sun", lines: [32, 38, 46] },   // thin lines at the class edges, in the colour ending the class below (drawn after the height adjustment)
      // UV index (the UV button): coloured hatching where the estimated UV index reaches 3, 6, 8 and 11
      // (moderate, high, very high, extreme), the lines closer together for each higher class. No colour
      // fill, so the UTCI colours stay readable underneath (UTCI already uses yellow to violet). `toggle`
      // ties the item to the button. Wet-bulb 31 degC is not drawn as a fill: see `sweat`.
      { kind: "fill", toggle: "uv", ramp: "uvi", opacity: 0.9,
        pattern: { type: "classes", threshold: 3, levels: [3, 6, 8, 11], spacing: [11, 7.5, 5, 3.4],
          colors: [[255, 214, 10], [255, 140, 20], [235, 40, 40], [190, 60, 230]] } },
      { kind: "fill", ramp: "cloudveil", opacity: 0.55 },
      { kind: "particles", layer: "wind", opacity: 0.45 },
    ],
    toggles: [{ id: "uv", label: "UV" }],
    keys: [{ title: "Overlays", titleID: "Overlay", rows: [
      { icon: "sweat", text: "Blinking sweat drop: wet-bulb 31 °C or more", textID: "Tetes keringat berkedip: suhu bola basah 31 °C atau lebih" },
    ] }],
    explain: [
      "UTCI: the temperature it feels like for a person standing outdoors, from air temperature, humidity, wind and radiation. The Sun / Shade button switches between direct sun and shade.",
      "{utciCorr}",
      "Blinking sweat drop: an area where the wet-bulb temperature is 31 °C or more, with its peak. Sweat can barely cool the body there. It does not depend on sun or wind. Hover it (tap on a phone) for the readings.",
      "Coloured hatching (off by default; switch it on with the UV button): the estimated UV index at 3 (moderate, yellow), 6 (high, orange), 8 (very high, red) and 11 (extreme, purple), the lines closer together for each higher class. From the sun's height, a fixed ozone column and the forecast cloud; smoke and aerosols are not modelled.",
      "Pale haze: cloud cover (less sun).",
      "Streaks: 10 m wind.",
      "Warning triangle: an area at or above Very strong heat stress, with its peak. Nearby areas merge into one as you zoom out. Hover it (tap on a phone) for the full readings and why they are dangerous.",
      "Height: from zoom 5 the feels-like temperature is moved from the forecast model's smoothed ground height to the real height under each pixel (about 5.8 °C cooler per km up), so valleys and peaks show. An approximation, not checked against stations: wind and sun are not adjusted, and the meteogram shows the whole cell.",
      "Grid of 0.25°; street-level conditions in dense cities can differ, especially wind.",
    ],
    explainID: [
      "UTCI: suhu yang terasa bagi seseorang yang berdiri di luar ruang, dihitung dari suhu udara, kelembapan, angin dan radiasi. Tombol Matahari / Teduh beralih antara sinar matahari langsung dan tempat teduh.",
      "{utciCorr}",
      "Tetes keringat berkedip: area dengan suhu bola basah 31 °C atau lebih, beserta titik puncaknya. Keringat hampir tidak mampu mendinginkan tubuh di sana. Tidak bergantung pada matahari atau angin. Arahkan kursor (atau ketuk di ponsel) untuk melihat pembacaannya.",
      "Arsiran berwarna (mati secara default; nyalakan dengan tombol UV): perkiraan indeks UV pada 3 (sedang, kuning), 6 (tinggi, oranye), 8 (sangat tinggi, merah) dan 11 (ekstrem, ungu), garis semakin rapat untuk setiap kelas yang lebih tinggi. Dihitung dari ketinggian matahari, kolom ozon tetap dan tutupan awan prakiraan; asap dan aerosol tidak dimodelkan.",
      "Kabut pucat: tutupan awan (matahari berkurang).",
      "Garis: angin 10 m.",
      "Tanda segitiga: area dengan tekanan panas sangat kuat atau lebih, beserta titik puncaknya. Area yang berdekatan menyatu menjadi satu saat diperkecil (zoom out). Arahkan kursor (atau ketuk di ponsel) untuk pembacaan lengkap dan alasan bahayanya.",
      "Ketinggian: mulai zoom 5, suhu yang terasa disesuaikan dari ketinggian tanah model prakiraan yang dihaluskan ke ketinggian sebenarnya di tiap piksel (sekitar 5,8 °C lebih dingin per km naik), sehingga lembah dan puncak tampak berbeda. Ini perkiraan, belum diuji terhadap stasiun: angin dan matahari tidak disesuaikan, dan meteogram menampilkan nilai untuk seluruh sel.",
      "Grid 0,25°; kondisi di tingkat jalan pada kota padat bisa berbeda, terutama angin.",
    ],
  },
  // The earlier heat index version, offered only by a run published before UTCI existed.
  heatlegacy: {
    legacy: true,
    order: 1,
    label: "Heat stress",
    labelID: "Tekanan panas",
    goal: "Is it dangerous to work outdoors?",
    main: "heatindex",
    // Warning symbols where the index reaches the named level of its ramp's
    // marks. Cells are grouped in blocks of about blockPx screen pixels, so
    // areas merge into one symbol zoomed out and split apart zoomed in.
    hazard: { layer: "heatindex", level: "Danger", blockPx: 44 },
    stack: [
      { kind: "fill", ramp: "heatindex" },
      { kind: "fill", ramp: "cloudveil", opacity: 0.55 },
      { kind: "particles", layer: "wind", opacity: 0.45 },
    ],
    explain: [
      "Heat index: temperature and humidity together, as for a person in shade and light wind. Full sun adds several °C.",
      "Pale haze: cloud cover (less sun).",
      "Streaks: 10 m wind.",
      "Warning triangle: an area at or above the Danger level, with its peak. Nearby areas merge into one as you zoom out.",
    ],
    explainID: [
      "Indeks panas: suhu dan kelembapan digabungkan, seperti untuk seseorang di tempat teduh dengan angin ringan. Sinar matahari penuh menambah beberapa °C.",
      "Kabut pucat: tutupan awan (matahari berkurang).",
      "Garis: angin 10 m.",
      "Tanda segitiga: area dengan tingkat Bahaya atau lebih, beserta titik puncaknya. Area yang berdekatan menyatu menjadi satu saat diperkecil (zoom out).",
    ],
  },
  synoptic: {
    order: 0,                 // leftmost in the layer bar
    label: "Synoptic overview",
    labelID: "Tinjauan sinoptik",
    goal: "What is the big-picture pattern?",
    main: "msl",
    keyRamp: "precip",    // the colour bar is the rain scale; the isobars carry their own values
    lightBase: true,      // white map with black clouds, black coast; see paintBoundaryStyle
    fronts: true,         // detected fronts (cold, warm, occluded) from the run's fronts/ files
    lows: true,           // tracked low-pressure centres from the run's lows.json
    ptypeKey: true,       // the colour key also names the precipitation types
    stack: [
      // Rain rate on the Precipitation layer's scale, in the colour of what is falling: see PTYPE_CLASSES.
      { kind: "fill", ramp: "precip", ptype: true },
      // Isobars of mean sea-level pressure, blue low to red high. Spacing follows
      // zoom (the tropics are nearly flat); heavy every 10 hPa. The number goes on
      // the line every `labelEvery` hPa, and H / L mark the centres: the biggest or
      // smallest value within 4 degrees and 1.5 hPa clear of the ring around it.
      { kind: "contour", layer: "msl", ramp: "mslline", heavy: 10,
        intervalByZoom: [[0, 5], [3.5, 2], [5, 1]], alpha: 0.95, majorAlpha: 1, width: 0.2, majorWidth: 0.4, shadow: 0.3,
        labelEvery: 4, extrema: { radius: 16, depth: 1.5 } },
      { kind: "particles", layer: "wind850", opacity: 1.0, tint: { layer: "msl", ramp: "mslline" } },
    ],
    explain: [
      "Colour: precipitation rate, averaged over the previous 3 hours (bar at right), the same scale as the Precipitation layer. The hue is the type ECMWF's model gives for each grid cell: green to red rain, blue to violet snow, teal wet snow, pink to purple rain and snow mixed, rose to dark red freezing rain (liquid falling on frozen ground), brown ice pellets, and pink-magenta freezing drizzle.{ptypeNote}",
      "Lines: sea-level pressure every {interval} hPa, bold every 10. Blue is low, red is high.",
      "H and L: centres of high and low pressure. The Lows button adds each low's track: a dot with its central pressure, the path so far solid, the forecast path dashed.",
      "Fronts: blue triangles cold, red semicircles warm, purple both occluded; the symbols point the way the front moves. Black lines: the monsoon trough (long faint dashes) and pressure troughs (short dashes). All detected from the model's own fields, so approximations.",
      "Streaks: 850 hPa wind, coloured by the sea-level pressure under them (the same colours as the lines).",
    ],
    explainID: [
      "Warna: laju curah hujan, dirata-rata selama 3 jam sebelumnya (bar di kanan), skala yang sama dengan lapisan Curah hujan. Corak warnanya mengikuti jenis presipitasi dari model ECMWF untuk tiap sel grid: hijau ke merah hujan, biru ke ungu salju, toska salju basah, merah muda ke ungu campuran hujan dan salju, merah muda ke merah tua hujan beku (cairan jatuh di tanah beku), cokelat butiran es, dan merah muda-magenta gerimis beku.{ptypeNote}",
      "Garis: tekanan permukaan laut setiap {interval} hPa, tebal setiap 10. Biru rendah, merah tinggi.",
      "H dan L: pusat tekanan tinggi dan rendah. Tombol Tekanan rendah menambahkan jejak tiap pusat tekanan rendah: titik dengan tekanan sentralnya, lintasan sejauh ini garis utuh, lintasan prakiraan garis putus-putus.",
      "Front: segitiga biru dingin, setengah lingkaran merah hangat, ungu keduanya oklusi; simbol menunjuk arah pergerakan front. Garis hitam: palung monsun (putus-putus panjang samar) dan palung tekanan (putus-putus pendek). Semua dideteksi dari medan model itu sendiri, jadi berupa perkiraan.",
      "Garis: angin 850 hPa, diwarnai oleh tekanan permukaan laut di bawahnya (warna yang sama dengan garis).",
    ],
  },
};
// Stargazing, appended here so the table above reads as it did. Cloud decides whether the sky is open,
// the light glow how dark the ground is, aurora is a bonus at high latitude, and the Day/Night lines
// (with an 18 degree astronomical-night line and the Moon) say when it is dark. The cloud forecast is the
// only layer it needs from the run; aurora and light pollution are optional files that are simply absent
// when not published.
PRESETS.astro = {
  order: 3,
  label: "Stargazing",
  labelID: "Pengamatan bintang",
  goal: "Where is the sky good tonight?",
  main: "cloud",
  keyRamp: "astrocloud",
  astro: true,           // night lines with the 18 degree line and the Moon, whatever the Day/Night button says
  darkBase: true,        // keep the dark map and white coast even though the main layer is a pale field
  overlays: true,        // Aurora and Light pollution buttons
  stack: [
    { kind: "fill", ramp: "astrocloud" },
  ],
  keys: [{ title: "Overlays", titleID: "Overlay", rows: [
    { swatch: [90, 255, 110], text: "Aurora: chance of visible aurora, 25 % or more", textID: "Aurora: peluang aurora terlihat, 25 % atau lebih", toggle: "aurora" },
    { swatch: [255, 120, 230], text: "Aurora: 75 % or more", textID: "Aurora: 75 % atau lebih", toggle: "aurora" },
    { swatch: [255, 190, 60], text: "Light glow, moderate (a village or small town)", textID: "Cahaya pendar, sedang (desa atau kota kecil)", toggle: "lights" },
    { swatch: [255, 90, 50], text: "Light glow, very bright (a large city)", textID: "Cahaya pendar, sangat terang (kota besar)", toggle: "lights" },
  ] }],
  explain: [
    "Cloud cover is the colour, blue where it is overcast, fading out through partly cloudy, and darkening to black where the sky is clear. Cloud covers more than half the globe at any time, so much of the map is blue; look for the dark places.",
    "Light glow (Light pollution button): amber to warm white where artificial light spreads into the sky, from a yearly satellite night-lights composite (harmonized DMSP and VIIRS, a relative index, not radiance) spread out by about 25 km. Places with no colour are dark. It is a proxy, not a Bortle class or sky brightness in mag/arcsec²: the glow of a big city far away is understated, and it does not extend north of 75° or south of 65°.",
    "Aurora (Aurora button): NOAA's OVATION nowcast, the chance of visible aurora for the next hour; hover the glow for the details. It is a nowcast, so it is shown only within {auroraH} hours of its time. It needs a dark sky and a clear view of the poleward horizon. {kp}",
    "Lines: the solid line is sunset or sunrise, the dashed ones civil (6°) and nautical (12°) twilight, and the outermost, in violet, is 18°: past it, on the dark side, it is astronomical night. The Moon line is where it rises and sets, with ticks on the side where the Moon is down. Dark sky for deep-sky work is beyond the violet line and on the ticked side of the Moon line, or when the Moon is a thin crescent.",
    "White: the part of the map still in daylight (bright) or twilight (lighter), where nothing can be seen yet. The dark part is where the sky is usable.",
    "The Moon icon is where the Moon is overhead, drawn with its phase. Hover for the sun and Moon height at a point.",
    "Cloud is a forecast at 0.25°: a clear 3-hour average can hide a gap or a passing band, and low fog and valleys are not resolved.",
  ],
  explainID: [
    "Tutupan awan adalah warnanya, biru saat mendung, memudar melalui berawan sebagian, dan menggelap ke hitam saat langit cerah. Awan menutupi lebih dari separuh bumi pada saat mana pun, jadi sebagian besar peta berwarna biru; carilah tempat yang gelap.",
    "Cahaya pendar (tombol Polusi cahaya): dari oranye kekuningan hingga putih hangat di tempat cahaya buatan menyebar ke langit, dari komposit tahunan citra satelit malam hari (DMSP dan VIIRS yang diselaraskan, indeks relatif, bukan radians) yang disebarkan sekitar 25 km. Tempat tanpa warna berarti gelap. Ini proksi, bukan kelas Bortle atau kecerahan langit dalam mag/arcsec²: cahaya kota besar yang jauh cenderung terlihat lebih redup dari sebenarnya, dan datanya tidak mencakup utara 75° atau selatan 65°.",
    "Aurora (tombol Aurora): prakiraan singkat (nowcast) OVATION dari NOAA, peluang aurora terlihat pada jam berikutnya; arahkan kursor ke cahayanya untuk detail. Karena ini nowcast, hanya ditampilkan dalam {auroraH} jam dari waktunya. Membutuhkan langit gelap dan pandangan bebas ke cakrawala arah kutub. {kp}",
    "Garis: garis utuh adalah matahari terbenam atau terbit, garis putus-putus adalah senja sipil (6°) dan nautika (12°), dan yang terluar, berwarna ungu, adalah 18°: melewatinya, di sisi gelap, sudah malam astronomis. Garis Bulan menandai tempat terbit dan tenggelamnya, dengan tanda di sisi tempat Bulan berada di bawah cakrawala. Langit gelap untuk pengamatan objek langit dalam berada melewati garis ungu dan di sisi bertanda garis Bulan, atau saat Bulan berupa sabit tipis.",
    "Putih: bagian peta yang masih siang hari (terang) atau senja (lebih terang), tempat belum ada yang bisa terlihat. Bagian gelap adalah tempat langitnya bisa digunakan.",
    "Ikon Bulan menandai tempat Bulan berada tepat di atas, digambar sesuai fasenya. Arahkan kursor untuk melihat ketinggian matahari dan Bulan di suatu titik.",
    "Awan adalah prakiraan pada 0,25°: rata-rata 3 jam yang cerah bisa menyembunyikan celah atau pita awan yang lewat, dan kabut rendah serta lembah tidak terlihat jelas.",
  ],
};
// Convection: where deep convection is more or less active than usual, and so where the MJO and other
// slow convective envelopes are. The colour is OBSERVED, not forecast: the daily outgoing-longwave-radiation
// anomaly from the MJO monitor (olr/, see setMjo), with its Hovmoeller panel and day picker. `observed`
// ties the preset to that data: it is offered only when olr/manifest.json exists, and choosing it turns the
// MJO view on. The forecast stack under it is context only: cloud haze and 850 hPa wind streaks (westerly
// wind bursts go with an active MJO).
PRESETS.convection = {
  order: 4,
  label: "Equatorial waves",
  labelID: "Gelombang ekuatorial",
  goal: "Where is deep convection more or less active than usual?",
  main: "cloud",
  observed: "mjo",
  lightBase: true,       // a clean white map: the shading is the anomaly, the lines are the waves
  stack: [],             // nothing from the forecast run: everything here is observed (the MJO monitor, see setMjo)
  explain: [
    "Shading: the outgoing longwave radiation (OLR) anomaly for the day picked on the time bar (the panel says whether it is satellite data or ECMWF model data). Blue: more cloud and rain than usual; brown: clearer than usual. Past days are not a forecast, and the map's forecast time does not apply: the time bar shows the days of this monitor instead.",
    "Lines: the part of that anomaly carried by each tropical wave, found by filtering it in wavenumber and frequency (Wheeler and Kiladis 1999). One line every few W m⁻²; solid where the wave brings more convection, dashed where it brings less. The buttons switch each wave on or off.",
    "MJO: eastward, 30 to 96 days, wavenumber 1 to 5. Kelvin: eastward, 2.5 to 30 days, moving about 10 to 25 m/s. Equatorial Rossby (ER): westward and slower, 10 to 48 days. Mixed Rossby-gravity (MRG): westward, 3 to 10 days, strongest just off the equator.",
    "Particles (Upper winds button): the MJO's own wind at about 12 km (200 hPa), the part of the wind that flows out of the convective centre and back in elsewhere, found from the velocity potential of ERA5 and ECMWF IFS winds with the same filter as the MJO line. A few metres a second, so the streaks are stretched; a model diagnostic, not an observation or a wind forecast, and not the full wind. Faded out beyond 20° latitude.",
    "The diagram in the panel is the anomaly along 15°S to 15°N, time running down: an MJO is a blue band slanting right. Click or drag on it to change the day.",
    "Forecast days (below the dashed line in the diagram, labelled on the date): the same shading and waves for the next two weeks, from the ECMWF forecast. They are a forecast, not an observation, and become less reliable the further ahead; the last two are the least reliable. Without a forecast the newest observed days are provisional instead, since a filter has no data past today to work with.",
  ],
  explainID: [
    "Bayangan warna: anomali radiasi gelombang panjang keluar (OLR) untuk hari yang dipilih pada bar waktu (panel menyebutkan apakah ini data satelit atau data model ECMWF). Biru: awan dan hujan lebih banyak dari biasanya; cokelat: lebih cerah dari biasanya. Hari lampau bukan prakiraan, dan waktu prakiraan peta tidak berlaku: bar waktu menampilkan hari-hari pemantau ini sebagai gantinya.",
    "Garis: bagian anomali tersebut yang dibawa oleh tiap gelombang tropis, ditemukan dengan menyaringnya berdasarkan bilangan gelombang dan frekuensi (Wheeler and Kiladis 1999). Satu garis setiap beberapa W/m²; garis utuh saat gelombang membawa konveksi lebih banyak, garis putus-putus saat membawa lebih sedikit. Tombol-tombol menyalakan atau mematikan tiap gelombang.",
    "MJO: bergerak ke timur, 30 hingga 96 hari, bilangan gelombang 1 hingga 5. Kelvin: bergerak ke timur, 2,5 hingga 30 hari, dengan kecepatan sekitar 10 hingga 25 m/s. Rossby ekuatorial (ER): bergerak ke barat dan lebih lambat, 10 hingga 48 hari. Rossby-gravitasi campuran (MRG): bergerak ke barat, 3 hingga 10 hari, terkuat tepat di dekat ekuator.",
    "Partikel (tombol Angin atas): angin MJO itu sendiri pada ketinggian sekitar 12 km (200 hPa), bagian angin yang mengalir keluar dari pusat konveksi dan kembali masuk di tempat lain, ditemukan dari potensial kecepatan angin ERA5 dan ECMWF IFS dengan penyaring yang sama seperti garis MJO. Kecepatannya hanya beberapa meter per detik, sehingga garisnya diregangkan; ini diagnostik model, bukan pengamatan atau prakiraan angin, dan bukan angin penuh. Memudar di luar lintang 20°.",
    "Diagram pada panel menunjukkan anomali di sepanjang 15°LS hingga 15°LU, waktu berjalan ke bawah: MJO tampak sebagai pita biru yang miring ke kanan. Klik atau seret diagram untuk mengubah hari.",
    "Hari prakiraan (di bawah garis putus-putus pada diagram, ditandai pada tanggalnya): bayangan warna dan gelombang yang sama untuk dua minggu ke depan, dari prakiraan ECMWF. Ini prakiraan, bukan pengamatan, dan semakin tidak dapat diandalkan semakin jauh ke depan; dua hari terakhir paling tidak dapat diandalkan. Tanpa prakiraan, hari-hari teramati terbaru bersifat sementara, karena penyaring tidak memiliki data melewati hari ini untuk diproses.",
  ],
};
// The MJO's divergent wind at 200 hPa (velocity potential of the MJO band, olr/chi/ pictures, see pipeline/chi_wind.py),
// drawn as particles in Equatorial waves. Not a forecast layer: its frames come from the OLR monitor's days (chiFrame), so it
// is added to the stack by renderStack() and not listed in the preset. Winds are 1 to 3 m/s, so the streaks are lengthened.
export const CHI_ITEM = { kind: "particles", layer: "chiwind", opacity: 0.9, ink: [0.07, 0.1, 0.2], halo: true, haloInk: [1, 1, 1], haloAlpha: 0.6, strong: true, length: 6, flow: true, noTerrain: true, dense: 8, pxPerMs: 11, minPx: 3, dropScale: 0.2, speedUp: 2.5 };

export const CHI_LABEL = "200-hPa χ upper wind";
export const CHI_LABEL_ID = "Angin atas χ 200-hPa";
export const chiTitle = (on, id) => id
  ? `${CHI_LABEL_ID}: partikel untuk angin tingkat atas MJO itu sendiri (sekitar 12 km), udara yang mengalir keluar dari pusat konveksi dan kembali masuk di tempat lain, ditemukan dari potensial kecepatan χ angin ERA5 dan IFS. Diagnostik model, beberapa m/s, bukan prakiraan untuk perencanaan. ${on ? "Tekan untuk menyembunyikannya." : "Tekan untuk menampilkannya."}`
  : `${CHI_LABEL}: particles for the MJO's own upper-level wind (about 12 km up), the air flowing out of the convective centre and back in elsewhere, found from the velocity potential χ of ERA5 and IFS winds. Model diagnostic, a few m/s, not a forecast to plan by. ${on ? "Press to hide it." : "Press to show it."}`;

// Mountain hiking: how the weather is on the Indonesian mountains of kegunung.id, at the time on the slider. The map
// shows rain, cloud and wind; each mountain is a marker coloured by its worst hazard (storms, cold and wind chill,
// fog, heavy rain on the trail, UV), and a click opens a panel with the reading for that mountain. The hazards are
// worked out in the browser from the same point tiles as the meteogram (hiking.js, tested in tests/hiking.test.js),
// with the summit's temperature moved from the model's own height by a lapse rate. Needs the run's point tiles.
PRESETS.hike = {
  order: 2,
  label: "Mountain hiking",
  labelID: "Pendakian gunung",
  goal: "How is the weather on the mountains?",
  main: "wind",              // the wind speed: place values and the readout follow it; the map itself is the terrain height with white wind streaks over it
  terrainAlways: true,       // the terrain tiles are always loaded and the hillshade always shown
  terrainColour: true,       // and the terrain height is the colour of the map (TERRAIN_COLOURS): a cartoon-bright colour map, no weather fill and no hatching
  needsPoints: true,
  hike: true,
  // Only the wind streaks are drawn by the weather layer: white with a dark edge, so they stay visible over every colour of the map.
  stack: [
    { kind: "fill", ramp: "cloudcartoon" },
    { kind: "particles", layer: "wind", opacity: 1.0, ink: [1, 1, 1], halo: true, haloInk: [0.04, 0.06, 0.14], haloAlpha: 0.55, strong: true, length: 5, flow: true, pxPerMs: 3, minPx: 6 },
  ],
  explain: [
    "The ground colour shows height above sea level, in bands from green lowlands through yellow, orange, red and purple to white above 4,000 m. Below 500 m the bands are narrower, so gentle lowland relief shows. The sea, lakes, rivers and streams are blue, and the shading is only relief, not weather.",
    "Green and brown outlines mark national parks (taman nasional) and nature reserves such as cagar alam. Hover over one, or tap it, to see its name. The boundaries come from OpenStreetMap volunteers and may be simplified or out of date: the park authority decides what is protected and what needs a permit.",
    "White cloud shapes show where the forecast has complete (100 %) cloud cover. In the wet season that covers much of Indonesia, so large areas can be white. It is the forecast model's cloud, not a satellite image.",
    "White streaks show the wind 10 m above the ground, moving with the time slider. Longer streaks mean stronger wind. The forecast wind is an average over a 28 km area, so it understates the wind on an exposed ridge; from about zoom 5 the streaks are bent round mountains and slowed in their lee using real ground heights, a simple guess and not a wind model.",
    "Each marker is a mountain, coloured by its worst hazard at the chosen time: storms, cold and wind chill, fog, heavy rain, wet ground, fire risk or UV. Tap a marker for its full forecast, the volcano alert level where there is one, and the hours and days ahead.",
    "This is not a go or no-go. The forecast model works on areas of about 28 km, so it cannot see a single storm cell, valley fog or the wind on one ridge, and it has no direct fog or cloud-base data. Trail status, permits and closures come from the park authority.",
  ],
  explainID: [
    "Warna tanah menunjukkan ketinggian di atas permukaan laut, dalam pita dari dataran rendah hijau melalui kuning, oranye, merah dan ungu hingga putih di atas 4.000 m. Di bawah 500 m pitanya lebih sempit, sehingga relief dataran rendah yang landai tetap tampak. Laut, danau, sungai dan anak sungai berwarna biru, dan bayangan warnanya hanya relief, bukan cuaca.",
    "Garis luar hijau dan cokelat menandai taman nasional dan kawasan konservasi seperti cagar alam. Arahkan kursor atau ketuk untuk melihat namanya. Batasnya berasal dari sukarelawan OpenStreetMap dan bisa disederhanakan atau sudah usang: otoritas tamanlah yang menentukan apa yang dilindungi dan apa yang membutuhkan izin.",
    "Bentuk awan putih menunjukkan tempat prakiraan memiliki tutupan awan penuh (100 %). Pada musim hujan ini mencakup sebagian besar Indonesia, sehingga area luas bisa tampak putih. Ini awan dari model prakiraan, bukan citra satelit.",
    "Garis putih menunjukkan angin 10 m di atas tanah, bergerak mengikuti penggeser waktu. Garis yang lebih panjang berarti angin lebih kencang. Angin prakiraan adalah rata-rata di area 28 km, sehingga meremehkan angin di punggungan terbuka; mulai sekitar zoom 5, garisnya dibelokkan mengitari gunung dan diperlambat di sisi terlindungnya menggunakan ketinggian tanah sebenarnya, ini dugaan sederhana dan bukan model angin.",
    "Setiap penanda adalah satu gunung, diwarnai menurut bahaya terburuknya pada waktu yang dipilih: badai, dingin dan rasa dingin akibat angin, kabut, hujan lebat, tanah basah, risiko kebakaran atau UV. Ketuk penanda untuk prakiraan lengkapnya, tingkat siaga gunung berapi jika ada, serta jam dan hari ke depan.",
    "Ini bukan keputusan jadi atau tidaknya mendaki. Model prakiraan bekerja pada area sekitar 28 km, sehingga tidak dapat melihat satu sel badai, kabut lembah atau angin di satu punggungan, dan tidak memiliki data kabut atau ketinggian dasar awan secara langsung. Status jalur, izin dan penutupan berasal dari otoritas taman.",
  ],
  keys: [{ title: "Mountain markers: worst hazard", titleID: "Penanda gunung: bahaya terburuk", rows: [
    { swatch: [63, 179, 127], text: "Low", textID: "Rendah" },
    { swatch: [242, 193, 78], text: "Moderate", textID: "Sedang" },
    { swatch: [240, 138, 60], text: "High", textID: "Tinggi" },
    { swatch: [194, 37, 92], text: "Extreme", textID: "Ekstrem" },
    { swatch: [150, 160, 180], text: "Grey: still loading, or no data", textID: "Abu-abu: masih memuat, atau tidak ada data" },
  ] }],
};
// Local storms: convective potential from ECMWF IFS (step 1 of docs/local-storms-plan.md). CAPE as the colour,
// precipitable water as contour lines over it, the forecast's own rain rate as the existing hatching underneath.
// Wording stays "convective potential", never "storm forecast" or "warning": high CAPE is common in the
// Indonesian wet season and is not, on its own, a sign that a storm will actually form (see the feasibility
// note). IFS only (no known AIFS mucape field): the preset is offered only when the run's manifest carries
// "mucape" and "tcwv", so an older or AIFS run still loads without it.
PRESETS.storms = {
  order: 5,
  label: "Local storms",
  labelID: "Badai lokal",
  goal: "Where does the atmosphere favour storms, if something lifts the air?",
  goalID: "Di mana atmosfer mendukung badai, jika ada yang mengangkat udaranya?",
  main: "mucape",
  stack: [
    { kind: "fill", ramp: "mucape" },
    // Precipitable water: how much moisture the column holds, a second, independent ingredient from CAPE's
    // energy. A flat interval reads fine in the tropics, where this field moves gently.
    // allow8bit: unlike msl's isobars (needs scalar16, see presetAvailable), 10 kg/m² lines are far coarser
    // than the ~0.35 kg/m² step an 8-bit 0-90 range gives, so the field's own scalar8 encoding is fine here.
    { kind: "contour", layer: "tcwv", ramp: "tcwvline", heavy: 1000, intervalByZoom: [[0, 10]], allow8bit: true,
      alpha: 0.75, majorAlpha: 0.75, width: 0.16, majorWidth: 0.16, shadow: 0.2 },
    // The model's own rain, so a storm already under way (not just favoured) still shows.
    { kind: "fill", ramp: "precip", opacity: 0.6 },
    { kind: "particles", layer: "wind", opacity: 0.45 },
  ],
  explain: [
    "Colour: most-unstable CAPE (convective available potential energy), the energy a rising air parcel could gain if something lifted it. High CAPE (orange to red) means storms are possible, not that they will happen: in the Indonesian wet season CAPE is high on most days, with or without a storm. It says nothing about the trigger (a sea breeze, a mountain, converging wind) or the timing.",
    "Lines: precipitable water, how much moisture the column holds, every 10 kg/m² (≈ mm of liquid water). A second, independent ingredient: CAPE can be high in a dry column too.",
    "Faint colour: the model's own rain rate, the same scale as the Precipitation layer, so a storm already under way still shows through the CAPE shading.",
    "Streaks: 10 m wind.",
    "Grid of 0.25° (about 28 km), 3-hourly: the model parameterises convection rather than resolving individual storm cells, so this shows where the environment favours storms, not their exact place or moment. Forecast, not observation.",
    "This map is not yet checked against lightning, radar or station reports; treat it as a research display, not a warning.",
  ],
  explainID: [
    "Warna: CAPE paling tidak stabil (energi potensial konvektif yang tersedia), energi yang bisa diperoleh parsel udara yang naik jika ada sesuatu yang mengangkatnya. CAPE tinggi (oranye ke merah) berarti badai mungkin terjadi, bukan berarti akan terjadi: pada musim hujan di Indonesia CAPE sering tinggi hampir setiap hari, baik ada badai maupun tidak. Ini tidak menjelaskan pemicunya (angin laut, gunung, pertemuan angin) atau waktunya.",
    "Garis: air yang dapat diendapkan (precipitable water), seberapa banyak uap air yang dikandung kolom udara, setiap 10 kg/m² (≈ mm air cair). Bahan kedua yang berdiri sendiri: CAPE bisa tinggi meski kolom udaranya kering.",
    "Warna samar: laju hujan dari model itu sendiri, skala yang sama dengan lapisan Curah hujan, sehingga badai yang sedang berlangsung tetap terlihat di balik bayangan CAPE.",
    "Garis: angin 10 m.",
    "Grid 0,25° (sekitar 28 km), tiap 3 jam: model memparameterisasi konveksi, bukan menghitung sel badai satu per satu, sehingga peta ini menunjukkan tempat yang mendukung badai, bukan tempat atau waktu pastinya. Prakiraan, bukan pengamatan.",
    "Peta ini belum diverifikasi terhadap petir, radar atau laporan stasiun; anggap ini sebagai tampilan riset, bukan peringatan.",
  ],
};
// Wave isolines of the Convection preset: colours that read on the white map beside the blue and brown shading.
export const WAVE_COLOUR = { mjo: "#16181d", kelvin: "#d1246b", er: "#0b8a4a", mrg: "#7a3bd1" };
// Line width by the size of the wave's OLR anomaly (W m-2, either sign), judged against that wave's own typical
// strength: the MJO and Kelvin waves reach 30 to 40 W m-2, the mixed Rossby-gravity wave seldom 10. Three edges per
// wave, from its first one up; anomalies under the first edge are not drawn. The edges are ours, set on 6 Oct to
// 16 Dec 2026 of the test OLR record (75 days) so that about half of each wave's line length (the lowest levels) is
// left out and the rest splits into roughly 60 / 25 / 15 percent for thin, medium and thick. Not a published scale.
export const WAVE_EDGES = { mjo: [8, 12, 20], kelvin: [8, 16, 24], er: [6, 9, 12], mrg: [6, 9, 12] };
export const WAVE_PX = [1.4, 2.4, 3.6];
// One line on what each latitude band of the diagram is good for (ours, from the wave theory, not from this record).
export const BAND_HINT = {
  eq5: "Close to the equator: best for Kelvin waves and the MJO; the equatorial Rossby wave's two lobes lie further out and are mostly missed.",
  eq10: "Wider: takes in the inner part of the Rossby wave's lobes beside the equatorial waves.",
  eq15: "The default: wide enough for all four waves, but the north and south lobes of a wave can blur together.",
  n: "North of the equator only: where the northern lobe of the equatorial Rossby wave and the mixed Rossby-gravity wave peak.",
  s: "South of the equator only: the southern lobe of the equatorial Rossby wave, and the mixed Rossby-gravity wave with its sign reversed.",
};
export const BAND_HINT_ID = {
  eq5: "Dekat ekuator: terbaik untuk gelombang Kelvin dan MJO; kedua lobus gelombang Rossby ekuatorial berada lebih jauh dan sebagian besar terlewat.",
  eq10: "Lebih lebar: mencakup bagian dalam lobus gelombang Rossby di samping gelombang-gelombang ekuatorial.",
  eq15: "Default: cukup lebar untuk keempat gelombang, tetapi lobus utara dan selatan satu gelombang bisa menyatu.",
  n: "Hanya utara ekuator: tempat lobus utara gelombang Rossby ekuatorial dan gelombang Rossby-gravitasi campuran mencapai puncaknya.",
  s: "Hanya selatan ekuator: lobus selatan gelombang Rossby ekuatorial, dan gelombang Rossby-gravitasi campuran dengan tanda terbalik.",
};
export const waveMin = (k) => WAVE_EDGES[k][0];
// Map expressions: width by tier, and the filter that leaves out the faint lines, both per wave.
export const WAVE_WIDTH_EXPR = ["match", ["get", "wave"], ...Object.entries(WAVE_EDGES).flatMap(([k, e]) =>
  [k, ["step", ["abs", ["get", "v"]], WAVE_PX[0], ...e.slice(1).flatMap((x, i) => [x, WAVE_PX[i + 1]])]]), WAVE_PX[0]];
export const WAVE_STRONG_ENOUGH = ["any", ...Object.keys(WAVE_EDGES).map((k) => ["all", ["==", ["get", "wave"], k], [">=", ["abs", ["get", "v"]], waveMin(k)]])];
// One plain sentence or two for each wave type, shown in the monitor's lower panel. Kept qualitative: the band
// limits behind the wave filter have not yet been checked against the papers (see docs/mjo-olr-monitor.md).
export const WAVE_EXPLAIN = [
  ["mjo", "The Madden-Julian Oscillation is the tropics' slow heartbeat: a vast patch of cloud and rain that forms over the Indian Ocean and creeps east for weeks, trailed by a clear, dry spell. It can set the tone for Indonesia's rainfall for a month or more."],
  ["kelvin", "A swift wave that runs east along the equator and passes in a few days. Cloud and showers gather as it arrives and thin out behind it. It often rides inside an active MJO."],
  ["er", "A slow wave that drifts west, with its cloud on either side of the equator rather than on it. It can bring a spell of unsettled weather lasting a week or more."],
  ["mrg", "A quick wave that travels west, its cloud alternating between the two hemispheres as its winds swing across the equator. It passes in a few days."],
];
export const WAVE_EXPLAIN_ID = {
  mjo: "Osilasi Madden-Julian adalah detak jantung lambat wilayah tropis: hamparan awan dan hujan yang luas, terbentuk di Samudra Hindia dan merayap ke timur selama berminggu-minggu, diikuti oleh periode cerah dan kering. Ia bisa menentukan corak curah hujan Indonesia selama sebulan atau lebih.",
  kelvin: "Gelombang cepat yang bergerak ke timur di sepanjang ekuator dan lewat dalam beberapa hari. Awan dan hujan berkumpul saat tiba dan menipis setelah lewat. Sering menumpang di dalam MJO yang sedang aktif.",
  er: "Gelombang lambat yang bergeser ke barat, dengan awannya berada di kedua sisi ekuator, bukan tepat di atasnya. Bisa membawa cuaca yang tidak menentu selama seminggu atau lebih.",
  mrg: "Gelombang cepat yang bergerak ke barat, awannya berpindah bergantian antara kedua belahan bumi saat anginnya menyeberangi ekuator. Lewat dalam beberapa hari.",
};
export const WAVE_SHORT = { mjo: "MJO", kelvin: "Kelvin", er: "ER", mrg: "MRG" };
// The name written along a wave's lines on the map. Only the medium and thick lines carry it, so it is rare.
export const WAVE_NAME = { mjo: "MJO", kelvin: "Kelvin", er: "ER", mrg: "MRG" };      // as on the buttons: long names do not fit along short lines
export const WAVE_NAMED = ["any", ...Object.keys(WAVE_EDGES).map((k) => ["all", ["==", ["get", "wave"], k], [">=", ["abs", ["get", "v"]], WAVE_EDGES[k][1]]])];
// A little physics for each wave, in plain words and qualitative (speeds and periods are in WAVE_TIMING, kept apart). Sources: Matsuno (1966) for the free waves, Gill (1980) for the heating response, Kiladis et al. (2009) for
// the convectively coupled waves, Zhang (2005) for the MJO, whose mechanism is still debated.
// Typical timing of each wave, rounded, from the literature (Wheeler and Kiladis 1999; Kiladis et al. 2009; Zhang 2005). These
// are textbook ranges for the waves in general, not the band limits of the map's filter (still unchecked, issue 18) and not a
// forecast; an individual wave can be faster, slower or weaker. Travel times across Indonesia (about 4,500 km, 95 to 141 degrees E)
// are our own rough division of distance by speed. Where and when each is most active is the least certain part: checked for none
// of the four against this site's own record.
export const WAVE_TIMING = {
  mjo: ["30 to 90 days between active spells", "East at about 5 m/s: one to two weeks over Indonesia, 40 to 50 days round the globe, slowing over the Maritime Continent", "Indian Ocean and western Pacific; clearest from about November to April, shifting north of the equator in summer"],
  kelvin: ["A passage every 2.5 to 20 days, typically about a week", "East at 10 to 25 m/s: three to five days over Indonesia", "Year-round; stronger when an MJO is active in the same region"],
  er: ["10 to 40 days per cycle", "West at a few m/s: one to two weeks over Indonesia", "Western Pacific and the monsoon regions; one spell can last a week or more"],
  mrg: ["3 to 10 days per cycle", "West, faster than the ER wave: a few days over Indonesia", "Mostly western Pacific; strongest in northern summer and autumn"],
};
export const WAVE_TIMING_ID = {
  mjo: ["30 hingga 90 hari antarperiode aktif", "Bergerak ke timur dengan kecepatan sekitar 5 m/s: satu hingga dua minggu melintasi Indonesia, 40 hingga 50 hari mengelilingi dunia, melambat di Benua Maritim", "Samudra Hindia dan Pasifik barat; paling jelas sekitar November hingga April, bergeser ke utara ekuator saat musim panas"],
  kelvin: ["Lewat setiap 2,5 hingga 20 hari, biasanya sekitar seminggu", "Bergerak ke timur dengan kecepatan 10 hingga 25 m/s: tiga hingga lima hari melintasi Indonesia", "Sepanjang tahun; lebih kuat saat MJO aktif di wilayah yang sama"],
  er: ["10 hingga 40 hari per siklus", "Bergerak ke barat dengan kecepatan beberapa m/s: satu hingga dua minggu melintasi Indonesia", "Pasifik barat dan wilayah monsun; satu periode bisa berlangsung seminggu atau lebih"],
  mrg: ["3 hingga 10 hari per siklus", "Bergerak ke barat, lebih cepat dari gelombang ER: beberapa hari melintasi Indonesia", "Sebagian besar di Pasifik barat; terkuat pada musim panas dan gugur belahan bumi utara"],
};
export const WAVE_PHYSICS = {
  mjo: "Not a free wave but a self-sustaining pattern. Heating in the cloud drives a Kelvin-type response to its east and a Rossby-type response to its west (Gill 1980), and the winds feed moisture in ahead of the cloud, so new cloud grows where the pattern is heading. Exactly how this feedback holds together is still debated.",
  kelvin: "Earth's rotation traps it at the equator. The Coriolis force changes sign there, so the wave cannot spread north or south and can only travel east, its wind blowing along the equator and never across it. The latent heat released in its cloud slows it well below the speed it would have in dry air.",
  er: "A Rossby wave. Its restoring force is the growth of the Coriolis force with latitude: air pushed north or south is turned back, and the pattern drifts west. Near the equator it appears as a pair of circulations, anticlockwise to the north and clockwise to the south, with cloud where the air converges.",
  mrg: "Part gravity wave, part Rossby wave, and the only one of the four whose wind crosses the equator. Its pattern is antisymmetric: a low-pressure circulation with cloud in one hemisphere, then, half a wavelength on, its counterpart in the other, with wind sweeping across the equator between them. It runs west faster than the Rossby wave.",
};
export const WAVE_PHYSICS_ID = {
  mjo: "Bukan gelombang bebas, melainkan pola yang mempertahankan dirinya sendiri. Pemanasan di dalam awan memicu respons bertipe Kelvin di sisi timurnya dan respons bertipe Rossby di sisi baratnya (Gill 1980), dan anginnya membawa kelembapan masuk di depan awan, sehingga awan baru tumbuh ke arah pola itu bergerak. Bagaimana persisnya umpan balik ini saling menopang masih diperdebatkan.",
  kelvin: "Rotasi Bumi menjebaknya di ekuator. Gaya Coriolis berganti tanda di sana, sehingga gelombang ini tidak bisa menyebar ke utara atau selatan dan hanya bisa bergerak ke timur, dengan anginnya bertiup di sepanjang ekuator dan tidak pernah menyeberanginya. Panas laten yang dilepaskan di awannya memperlambatnya jauh di bawah kecepatan yang seharusnya di udara kering.",
  er: "Sebuah gelombang Rossby. Gaya pemulihnya adalah peningkatan gaya Coriolis seiring lintang: udara yang terdorong ke utara atau selatan akan dibelokkan kembali, dan polanya bergeser ke barat. Dekat ekuator, pola ini tampak sebagai sepasang sirkulasi, berlawanan arah jarum jam di utara dan searah jarum jam di selatan, dengan awan di tempat udaranya bertemu.",
  mrg: "Sebagian gelombang gravitasi, sebagian gelombang Rossby, dan satu-satunya dari keempat gelombang yang anginnya menyeberangi ekuator. Polanya antisimetris: sirkulasi tekanan rendah dengan awan di satu belahan bumi, lalu, setengah panjang gelombang kemudian, pasangannya di belahan bumi yang lain, dengan angin yang menyapu melintasi ekuator di antara keduanya. Ia bergerak ke barat lebih cepat daripada gelombang Rossby.",
};
// A small sketch for each wave, drawn as a map of the tropics (east to the right, the equator dashed): blue is more cloud and
// rain, brown is clearer, thin arrows are the wind, the coloured arrow is the way the pattern travels. Idealised and qualitative,
// after the pictures in Matsuno (1966) and Wheeler and Kiladis (1999); not real data, not to scale, and no speeds on purpose
// (the wave bands behind the map's filter have not been checked against the papers, see docs/mjo-olr-monitor.md).
export function waveSketch(k, id) {
  const t2 = (en, idText) => (id && idText ? idText : en);
  const EQ = 50, ink = "#1d2540", col = WAVE_COLOUR[k];
  const east = k === "mjo" || k === "kelvin";
  const H = east ? 164 : 100;                       // MJO and Kelvin also get a side view of the rising air
  const f = (n) => n.toFixed(1);
  const blob = (cx, cy, rx, ry, fill) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}" opacity=".85"/>`;
  const wet = (cx, cy, rx, ry) => blob(cx, cy, rx, ry, "#6fa8e6");
  // Wind: dashes that flow along the arrow.
  const flow = (x1, y1, x2, y2) => `<line class="fl" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${ink}" stroke-width="1.7" stroke-dasharray="5 4" marker-end="url(#wa-${k})"/>`;
  // A circulation: an arc with an arrowhead that turns round its centre; ccw = anticlockwise on the screen.
  const gyre = (cx, cy, r, ccw) => {
    const a0 = Math.PI / 6, a1 = (300 * Math.PI) / 180;
    const x0 = r * Math.cos(a0), y0 = r * Math.sin(a0), x1 = r * Math.cos(a1), y1 = r * Math.sin(a1);
    const tx = -Math.sin(a1), ty = Math.cos(a1), nx = Math.cos(a1), ny = Math.sin(a1);
    const pts = [[x1 + tx * 4.6, y1 + ty * 4.6], [x1 - tx * 1.4 + nx * 3.3, y1 - ty * 1.4 + ny * 3.3], [x1 - tx * 1.4 - nx * 3.3, y1 - ty * 1.4 - ny * 3.3]].map((p) => `${f(p[0])},${f(p[1])}`).join(" ");
    return `<g transform="translate(${cx} ${cy})"><g class="spin ${ccw ? "ccw" : "cw"}"><g${ccw ? ' transform="scale(-1 1)"' : ""}>` +
      `<path d="M${f(x0)} ${f(y0)} A${r} ${r} 0 1 1 ${f(x1)} ${f(y1)}" fill="none" stroke="${ink}" stroke-width="1.7"/><polygon points="${pts}" fill="${ink}"/></g></g></g>`;
  };
  const tag = (x, y, t, c = ink, sz = 10) => `<text x="${x}" y="${y}" text-anchor="middle" font-size="${sz}" font-weight="700" fill="${c}">${t}</text>`;
  const small = (x, y, t, anchor = "middle") => `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="7.5" fill="#5a6684">${t}</text>`;
  const note = t2({ mjo: "moves east, slowly", kelvin: "moves east, fast", er: "moves west, slowly", mrg: "moves west, fast" }[k],
    { mjo: "bergerak ke timur, perlahan", kelvin: "bergerak ke timur, cepat", er: "bergerak ke barat, perlahan", mrg: "bergerak ke barat, cepat" }[k]);
  const alt = t2({
    mjo: "Animated sketch: one large cloud patch on the equator moving east. Wind blows in toward it along the equator from both sides, with a pair of circling winds to its west and a Kelvin-type easterly to its east. A side view shows air flowing in low down, rising in the cloud and flowing out aloft.",
    kelvin: "Animated sketch: a narrow cloud patch on the equator moving east, with high pressure behind it and low pressure ahead. Wind blows along the equator toward the cloud from both sides. A side view shows air flowing in low down, rising in the cloud and flowing out aloft.",
    er: "Animated sketch: a pair of low-pressure circulations, anticlockwise north of the equator and clockwise south of it, each with cloud, and westerly wind along the equator between them. The pair moves west.",
    mrg: "Animated sketch: a low-pressure circulation with cloud north of the equator, turning anticlockwise, and another south of the equator, turning clockwise, half a wavelength to the east. Wind crosses the equator between them. The pattern moves west.",
  }[k], {
    mjo: "Sketsa animasi: satu hamparan awan besar di ekuator bergerak ke timur. Angin bertiup masuk ke arahnya di sepanjang ekuator dari kedua sisi, dengan sepasang angin berputar di sisi baratnya dan angin timuran bertipe Kelvin di sisi timurnya. Tampak samping menunjukkan udara mengalir masuk di bawah, naik di dalam awan dan mengalir keluar di atas.",
    kelvin: "Sketsa animasi: hamparan awan sempit di ekuator bergerak ke timur, dengan tekanan tinggi di belakangnya dan tekanan rendah di depannya. Angin bertiup di sepanjang ekuator menuju awan dari kedua sisi. Tampak samping menunjukkan udara mengalir masuk di bawah, naik di dalam awan dan mengalir keluar di atas.",
    er: "Sketsa animasi: sepasang sirkulasi tekanan rendah, berlawanan arah jarum jam di utara ekuator dan searah jarum jam di selatannya, masing-masing dengan awan, dan angin baratan di sepanjang ekuator di antara keduanya. Pasangan ini bergerak ke barat.",
    mrg: "Sketsa animasi: sirkulasi tekanan rendah dengan awan di utara ekuator, berputar berlawanan arah jarum jam, dan satu lagi di selatan ekuator, berputar searah jarum jam, setengah panjang gelombang ke arah timur. Angin menyeberangi ekuator di antara keduanya. Pola ini bergerak ke barat.",
  }[k]);
  let art = "", side = "";
  if (k === "mjo") {
    art = wet(140, EQ, 36, 24) + flow(88, EQ, 106, EQ) + flow(214, EQ, 178, EQ) +
      gyre(70, EQ - 20, 9, true) + gyre(70, EQ + 20, 9, false) +
      small(70, EQ + 38, t2("Rossby-type", "tipe Rossby")) + small(204, EQ + 14, t2("Kelvin-type", "tipe Kelvin"));
  } else if (k === "kelvin") {
    art = wet(130, EQ, 40, 11) + flow(60, EQ - 10, 96, EQ - 10) + flow(60, EQ + 10, 96, EQ + 10) + flow(200, EQ - 10, 164, EQ - 10) + flow(200, EQ + 10, 164, EQ + 10) +
      tag(76, EQ - 22, "H", "#b02a2a") + tag(184, EQ - 22, "L", "#1b5fb0") + small(130, EQ + 34, t2("wind and pressure rise and fall together", "angin dan tekanan naik turun bersamaan"));
  } else if (k === "er") {
    art = wet(130, EQ - 26, 24, 11) + wet(130, EQ + 26, 24, 11) + gyre(130, EQ - 26, 14, true) + gyre(130, EQ + 26, 14, false) +
      tag(130, EQ - 22, "L", "#1b5fb0", 9) + tag(130, EQ + 30, "L", "#1b5fb0", 9) + flow(86, EQ, 118, EQ) + flow(142, EQ, 174, EQ);
  } else {
    art = wet(92, EQ - 26, 24, 11) + wet(168, EQ + 26, 24, 11) + gyre(92, EQ - 26, 14, true) + gyre(168, EQ + 26, 14, false) +
      tag(92, EQ - 22, "L", "#1b5fb0", 9) + tag(168, EQ + 30, "L", "#1b5fb0", 9) + flow(112, EQ + 14, 148, EQ - 14);
  }
  if (east) {
    side = `<rect x=".5" y="104.5" width="259" height="59" rx="6" fill="#f6f8fc" stroke="rgba(0,0,0,.18)"/>` +
      `<line x1="6" x2="254" y1="150" y2="150" stroke="#8a96b2"/>` +
      wet(130, 135, 22, 14) +
      flow(54, 146, 106, 146) + flow(206, 146, 154, 146) + flow(130, 148, 130, 124) + flow(112, 123, 64, 123) + flow(148, 123, 196, 123) +
      small(8, 114, t2("high up: flows out", "di atas: mengalir keluar"), "start") + small(8, 160, t2("low down: flows in", "di bawah: mengalir masuk"), "start") +
      small(252, 114, t2("side view", "tampak samping"), "end") + small(252, 160, t2("air rises in the cloud", "udara naik di dalam awan"), "end");
  }
  const lon = [65, 130, 195].map((x) => `<line x1="${x}" x2="${x}" y1="22" y2="${H === 100 ? 90 : 90}" stroke="#b9c2d6" stroke-dasharray="1 3"/>`).join("");
  const dir = east ? "e" : "w", arrowX = east ? [168, 250] : [250, 168];
  return `<svg class="wsk" viewBox="0 0 260 ${H}" role="img" aria-label="${alt}">` +
    `<defs><marker id="wa-${k}" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 L6 3 L0 6z" fill="${ink}"/></marker>` +
    `<marker id="wm-${k}" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 L6 3 L0 6z" fill="${col}"/></marker>` +
    `<clipPath id="wc-${k}"><rect x="1" y="1" width="258" height="98"/></clipPath></defs>` +
    `<rect x=".5" y=".5" width="259" height="99" rx="6" fill="#f6f8fc" stroke="rgba(0,0,0,.18)"/>` + lon +
    `<line x1="6" x2="254" y1="${EQ}" y2="${EQ}" stroke="#8a96b2" stroke-dasharray="3 3"/>` +
    `<g clip-path="url(#wc-${k})"><g class="mv ${dir}">${art}</g></g>` +
    `<text x="8" y="12" font-size="8.5" fill="#5a6684">${t2("north", "utara")}</text><text x="8" y="96" font-size="8.5" fill="#5a6684">${t2("south", "selatan")}</text>` +
    `<text x="252" y="12" text-anchor="end" font-size="9" font-weight="600" fill="${col}">${note}</text>` +
    `<line x1="${arrowX[0]}" x2="${arrowX[1]}" y1="19" y2="19" stroke="${col}" stroke-width="2.4" stroke-linecap="round" marker-end="url(#wm-${k})"/>` +
    side + `</svg>`;
}
