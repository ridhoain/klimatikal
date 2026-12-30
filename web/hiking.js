// Mountain hiking preset: the hazard rules, as plain functions (no page, no map) so Node can test them.
// map.js draws the markers and the panel; every number in the panel comes from here.
//
// What goes in: one grid cell's forecast series (the same point tiles the meteogram reads: 2 m temperature,
// 10 m wind, 3-hour rain, total cloud, UV index, and where the run has them 2 m relative humidity, top-layer
// soil water and the 10 m wind gust) for the cell the summit falls in, the model's own height for that cell,
// and the summit's elevation.
// What comes out: eight hazards, each Low / Moderate / High / Extreme, with the value behind it and a sentence.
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

  // Language: "en" (default) or "id". Everything a visitor reads comes in both; setLang() switches it for the whole module. The
  // tables below are wrapped so that the same name (HAZARDS, BANDS ...) always reads in the current language.
  let LANG = "en";
  const tr = (en, id) => (LANG === "id" ? id : en);
  const pick = (en, id) => new Proxy(en, { get: (t, k) => Reflect.get(LANG === "id" ? id : en, k) });

  const LEVELS = pick([
    { name: "Low", colour: "#3fb37f" },
    { name: "Moderate", colour: "#f2c14e" },
    { name: "High", colour: "#f08a3c" },
    { name: "Extreme", colour: "#c2255c" },
  ], [
    { name: "Rendah", colour: "#3fb37f" },
    { name: "Sedang", colour: "#f2c14e" },
    { name: "Tinggi", colour: "#f08a3c" },
    { name: "Ekstrem", colour: "#c2255c" },
  ]);
  // What the bold level word means for someone on the mountain. It is a hazard level (how severe the forecast conditions are),
  // not a probability and not an official warning.
  const LEVEL_MEANING = pick([
    "Good conditions for a normal hike. Pack the usual essentials and enjoy it.",
    "Manageable, but it may be uncomfortable or tiring. Pack with care and keep an eye on the sky.",
    "Hard going, with real risks. Best left to experienced, well-equipped hikers, and worth considering another day or an earlier start.",
    "Dangerous conditions, with a serious risk of harm. Stay off exposed ground and think hard before setting out.",
  ], [
    "Kondisi baik untuk pendakian biasa. Bawa perlengkapan seperlunya dan nikmati perjalanannya.",
    "Masih bisa dijalani, tetapi mungkin tidak nyaman atau melelahkan. Siapkan bekal dengan cermat dan pantau langit.",
    "Medan berat dan berisiko nyata. Sebaiknya hanya untuk pendaki berpengalaman dengan perlengkapan memadai; pertimbangkan hari lain atau berangkat lebih pagi.",
    "Kondisi berbahaya dengan risiko cedera serius. Hindari area terbuka dan pikirkan matang-matang sebelum berangkat.",
  ]);
  const LEVEL_NOTE_EN = "This level shows how demanding the forecast conditions are for a hiker. It follows the worst of the hazards below. It is not an official warning, and not a prediction of what will happen, so treat it as one input to your decision, alongside the park's own advice.";
  const LEVEL_NOTE_ID = "Tingkat ini menunjukkan seberapa berat kondisi prakiraan bagi pendaki. Nilainya mengikuti bahaya terburuk di daftar bawah. Ini bukan peringatan resmi dan bukan ramalan pasti tentang apa yang akan terjadi, jadi anggap sebagai salah satu bahan pertimbangan, bersama imbauan pengelola taman.";
  // Order here sets the panel's tile order (map.js reads Object.keys(HAZARDS)). Storms and lightning is last: the
  // model has no lightning or CAPE field, so this hazard is only ever inferred from rain, the least direct of the set.
  const HAZARDS = pick({
    cold: "Cold and wind chill",
    wind: "Wind gusts",
    fog: "Fog and visibility",
    rain: "Heavy rain",
    ground: "Ground and footing",
    fire: "Fire risk",
    uv: "UV radiation",
    storm: "Storms and lightning",
  }, {
    cold: "Dingin dan angin dingin",
    wind: "Hembusan angin",
    fog: "Kabut dan jarak pandang",
    rain: "Hujan lebat",
    ground: "Tanah dan pijakan",
    fire: "Risiko kebakaran",
    uv: "Radiasi UV",
    storm: "Badai dan petir",
  });

  // What each level means, hazard by hazard, for the panel's "How the levels are set". The same edges as assess() below:
  // change one and change the other (tests/hiking.test.js checks the table's shape, the rules' own tests check the edges).
  const BANDS = pick({
    storm: { levels: ["under 3 mm in 3 h", "3 to 8 mm", "8 to 20 mm", "20 mm or more"],
      note: "Based on the rain forecast for the three hours either side of this time. Between 11:00 and 21:00 local time, when afternoon storms are most likely, the levels start lower. At other hours they are 5, 12 and 30 mm." },
    cold: { levels: ["feels above 10 °C", "feels 4 to 10 °C", "feels -2 to 4 °C", "feels below -2 °C"],
      note: "How it feels at the summit: the air temperature adjusted for height, then lowered by wind chill. It goes up one level when it is raining and feels below 15 °C." },
    wind: { levels: ["gusts under 40 km/h", "40 to 60 km/h", "60 to 90 km/h", "90 km/h or more"],
      note: "The forecast's own peak gust for this step, separate from the steady wind used for wind chill. A strong gust can take your footing on an exposed ridge or summit, so it stays its own hazard rather than only colouring the cold tile." },
    fog: { levels: ["no thick cloud with rain", "thick cloud (98 % or more) with 1 to 5 mm of rain in 3 h", "thick cloud with 5 mm or more of rain in 3 h", "not used"],
      note: "The forecast has no fog data, so thick cloud together with rain stands in for it. Cloud alone is not enough: in the wet season the model shows 100 % cloud most of the time. This hazard stops at High." },
    rain: { levels: ["under 5 mm in 3 h and under 30 mm in 24 h", "5 to 15 mm in 3 h, or 30 to 50 mm in 24 h", "15 to 30 mm in 3 h, or 50 to 100 mm in 24 h", "30 mm or more in 3 h, or 100 mm or more in 24 h"],
      note: "Whichever measure is worse applies. In a day, 50 and 100 mm are where BMKG's heavy and very heavy rain classes begin." },
    ground: { levels: ["dry, or only slightly damp", "wet", "soaked", "not used"],
      note: "How wet the top few centimetres of soil are in the forecast model, with heavy recent rain counted too. Dry ground is below 15 % soil water, damp up to 27 %, wet up to 36 %, soaked above that. Without soil data, only rain is used. This hazard stops at High on its own tile; wet, slippery ground by itself counts at most as Moderate overall (see the overall note), and for flash floods and landslides, see heavy rain." },
    fire: { levels: ["Low", "Moderate", "High", "Very high, Extreme or Very extreme"],
      note: "The Fire Weather Index class for the day from the Copernicus Global Wildfire Information System (GWIS), based on ECMWF's forecast for an area of about 8 km. It combines recent rain, humidity, temperature and wind into six classes, the same everywhere. Where the class is not available (days beyond the GWIS forecast), our own simple guide from humidity, heat, wind and dry soil is shown instead and is not the official rating. Fire counts at most as High in the overall level." },
    uv: { levels: ["UV index under 3", "3 to 6", "6 to 11", "11 or more"],
      note: "The UV index at the summit, which is about 10 % higher for every 1,000 m of height. The levels follow the World Health Organization: moderate from 3, high from 6, extreme from 11." },
  }, {
    storm: { levels: ["di bawah 3 mm per 3 jam", "3 sampai 8 mm", "8 sampai 20 mm", "20 mm atau lebih"],
      note: "Berdasarkan prakiraan hujan selama tiga jam di sekitar waktu ini. Pukul 11.00 sampai 21.00 waktu setempat, saat badai sore paling sering terjadi, tingkatnya dimulai lebih rendah. Di jam lain batasnya 5, 12 dan 30 mm." },
    cold: { levels: ["terasa di atas 10 °C", "terasa 4 sampai 10 °C", "terasa -2 sampai 4 °C", "terasa di bawah -2 °C"],
      note: "Suhu yang terasa di puncak: suhu udara yang disesuaikan dengan ketinggian, lalu dikurangi efek angin dingin. Naik satu tingkat bila hujan dan terasa di bawah 15 °C." },
    wind: { levels: ["hembusan di bawah 40 km/jam", "40 sampai 60 km/jam", "60 sampai 90 km/jam", "90 km/jam atau lebih"],
      note: "Hembusan angin puncak dari prakiraan pada jam ini, terpisah dari angin stabil yang dipakai untuk menghitung angin dingin. Hembusan kencang bisa membuat Anda kehilangan keseimbangan di punggungan atau puncak yang terbuka, jadi ini bahaya tersendiri, bukan hanya mewarnai kotak dingin." },
    fog: { levels: ["tidak ada awan tebal disertai hujan", "awan tebal (98 % atau lebih) dengan hujan 1 sampai 5 mm per 3 jam", "awan tebal dengan hujan 5 mm atau lebih per 3 jam", "tidak dipakai"],
      note: "Prakiraan tidak memuat data kabut, jadi awan tebal yang disertai hujan dipakai sebagai pengganti. Awan saja tidak cukup: di musim hujan model menunjukkan awan 100 % hampir sepanjang waktu. Bahaya ini berhenti di tingkat Tinggi." },
    rain: { levels: ["di bawah 5 mm per 3 jam dan di bawah 30 mm per 24 jam", "5 sampai 15 mm per 3 jam, atau 30 sampai 50 mm per 24 jam", "15 sampai 30 mm per 3 jam, atau 50 sampai 100 mm per 24 jam", "30 mm atau lebih per 3 jam, atau 100 mm atau lebih per 24 jam"],
      note: "Ukuran yang lebih buruk yang berlaku. Untuk sehari, 50 dan 100 mm adalah awal kelas hujan lebat dan sangat lebat BMKG." },
    ground: { levels: ["kering, atau hanya agak lembap", "basah", "sangat basah", "tidak dipakai"],
      note: "Seberapa basah tanah beberapa sentimeter teratas dalam model prakiraan, ditambah hujan deras baru-baru ini. Tanah kering bila kadar air di bawah 15 %, lembap sampai 27 %, basah sampai 36 %, dan sangat basah di atasnya. Tanpa data tanah, hanya hujan yang dipakai. Bahaya ini berhenti di tingkat Tinggi pada kotaknya sendiri; tanah basah dan licin saja paling tinggi dihitung Sedang secara keseluruhan (lihat catatan keseluruhan), dan untuk banjir bandang dan longsor, lihat hujan lebat." },
    fire: { levels: ["Rendah", "Sedang", "Tinggi", "Sangat tinggi, Ekstrem atau Sangat ekstrem"],
      note: "Kelas Indeks Cuaca Kebakaran harian dari Sistem Informasi Kebakaran Hutan Global Copernicus (GWIS), berdasarkan prakiraan ECMWF untuk area sekitar 8 km. Indeks ini menggabungkan hujan terakhir, kelembapan, suhu dan angin menjadi enam kelas yang sama di mana pun. Bila kelas tidak tersedia (hari di luar prakiraan GWIS), yang ditampilkan adalah panduan sederhana kami dari kelembapan, panas, angin dan tanah kering, dan itu bukan peringkat resmi. Kebakaran paling tinggi dihitung Tinggi dalam tingkat keseluruhan." },
    uv: { levels: ["indeks UV di bawah 3", "3 sampai 6", "6 sampai 11", "11 atau lebih"],
      note: "Indeks UV di puncak, sekitar 10 % lebih tinggi untuk setiap 1.000 m ketinggian. Tingkatnya mengikuti WHO: sedang mulai 3, tinggi mulai 6, ekstrem mulai 11." },
  });
  const OVERALL_NOTE_ID = "Tingkat keseluruhan adalah bahaya terburuk dalam daftar, dibaca terhadap risiko dasar aktivitas luar ruang biasa. UV yang kuat, dingin yang terasa, awan tebal, hembusan angin, risiko kebakaran dan tanah basah dan licin tidak menaikkan tingkat keseluruhan satu sama lain, karena masing-masing umum dan bisa diatasi dengan persiapan biasa, dan beberapa hal biasa sekaligus tetaplah hari yang biasa. Hanya hujan lebat atau badai, yang bukan risiko dasar, yang membuatnya baru ikut dihitung (UV dan kebakaran paling tinggi menambah Sedang dan Tinggi).";
  const OVERALL_NOTE_EN = "The overall level is the worst hazard on the list, read against the baseline risk of ordinary outdoor activity. Strong UV, a chilly summit, thick cloud, wind gusts, fire risk and wet, slippery ground never raise the overall level by combining with each other, because each is common and manageable with the usual preparation, and several ordinary things at once is still an ordinary day. Only heavy rain or storms, which are never this baseline, unlock them (UV and fire add at most Moderate and High).";
  // The six classes of the Fire Weather Index as GWIS maps them (Low, Moderate, High, Very high, Extreme, Very extreme), and the hazard
  // level each stands for here: the top three share the highest level. Fire counts at most as High overall (effLevel).
  const FIRE_LEVEL = [0, 1, 2, 3, 3, 3];
  const FIRE_CLASSES = pick([
    { name: "Low", note: "Fire danger is low, so normal care with any flame is enough." },
    { name: "Moderate", note: "Dry grass and scrub can catch if a fire starts, so never leave a campfire unattended." },
    { name: "High", note: "Fires start easily and spread fast, so do not light fires or smoke on the trail." },
    { name: "Very high", note: "Fires start very easily and spread fast, so do not light fires or smoke, and tell the park if you see any." },
    { name: "Extreme", note: "Fires spread fast and are hard to control, so avoid dry grass and scrub and do not use fire at all." },
    { name: "Very extreme", note: "This is the most dangerous class, with fires that burn intensely and cannot be stopped, so avoid vegetated slopes and do not use fire at all." },
  ], [
    { name: "Rendah", note: "Bahaya kebakaran rendah, jadi kehati-hatian biasa dengan api sudah cukup." },
    { name: "Sedang", note: "Rumput dan semak kering bisa terbakar bila ada api, jadi jangan tinggalkan api unggun tanpa pengawasan." },
    { name: "Tinggi", note: "Api mudah menyala dan menyebar cepat, jadi jangan menyalakan api atau merokok di jalur." },
    { name: "Sangat tinggi", note: "Api sangat mudah menyala dan menyebar cepat, jadi jangan menyalakan api atau merokok, dan laporkan ke pengelola taman bila melihat asap." },
    { name: "Ekstrem", note: "Api menyebar cepat dan sulit dikendalikan, jadi hindari rumput dan semak kering dan jangan menggunakan api sama sekali." },
    { name: "Sangat ekstrem", note: "Ini kelas paling berbahaya, dengan api yang membakar hebat dan tidak bisa dihentikan, jadi hindari lereng bervegetasi dan jangan menggunakan api sama sekali." },
  ]);
  // The level a hazard contributes to the overall level, read against the baseline risk of ordinary outdoor
  // activity: a hazard that is common and manageable on its own (sun, a chilly summit, cloud, a stiff breeze, wet
  // footing, a dry day) should not by itself paint the overall level as risky, and none of them raise each other
  // either, because stacking several ordinary conditions (windy and a bit chilly, say) is still an ordinary day,
  // not a real escalation. Only storms and heavy rain, which are never this baseline, unlock them: stacked with
  // one of those two, a baseline hazard counts in full (UV and fire capped further, at Moderate and High, because
  // both are near-universal (sun) or already a guide rather than an official rating (fire), not because they stop
  // mattering once something else is wrong).
  const hasRealConcern = (hazards) => ["storm", "rain"].some((k) => hazards[k] && hazards[k].level >= 1);
  function effLevel(k, level, hazards) {
    if (k === "uv") return hasRealConcern(hazards) ? Math.min(level, 1) : 0;
    if (k === "fire") return hasRealConcern(hazards) ? Math.min(level, 2) : 0;
    if ((k === "cold" || k === "fog" || k === "wind" || k === "ground") && !hasRealConcern(hazards)) return 0;
    return level;
  }

  // how many of the edges the value has reached: 0 below the first edge
  const band = (v, edges) => edges.reduce((n, e) => n + (v >= e ? 1 : 0), 0);
  const r0 = (v) => Math.round(v);
  // soil water, humidity and gust from the point tiles: a missing value arrives as NaN, null or an impossible
  // number (pointseries.py stores "no value for this step" as its raw sentinel, which decodes to 32.767 m3/m3,
  // 327.67 % or 327.67 m/s here, all well outside anything physical).
  const validSm = (v) => (Number.isFinite(v) && v >= 0 && v <= 1 ? v : null);
  const validRh = (v) => (Number.isFinite(v) && v >= 0 && v <= 100 ? v : null);
  const validGust = (v) => (Number.isFinite(v) && v >= 0 && v < 100 ? v : null);   // 100 m/s = 360 km/h, past any forecast gust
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
    return uv >= 11 ? tr("extreme", "ekstrem") : uv >= 8 ? tr("very high", "sangat tinggi") : uv >= 6 ? tr("high", "tinggi") : uv >= 3 ? tr("moderate", "sedang") : tr("low", "rendah");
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
      level: storm, value: tr(`${r1(rainNear)} mm / 3 h`, `${r1(rainNear)} mm / 3 jam`),
      note: storm === 0
        ? tr("Thunderstorms are still the main danger here, so keep checking the hours above as the day goes on.", "Badai petir tetap menjadi bahaya utama di sini, jadi terus pantau jam-jam hari ini di atas.")
        : exposed
          ? tr("Thunderstorms are likely to build, and the ridge and summit are the most dangerous places to be caught in one, so get below the treeline early.", "Badai petir kemungkinan akan menebal, dan punggungan serta puncak adalah tempat paling berbahaya bila terjebak di dalamnya, jadi turunlah ke bawah batas pepohonan lebih awal.")
          : tr("Thunderstorms are likely to build, so stay off open ground and away from tall, lone trees.", "Badai petir kemungkinan akan menebal, jadi jauhi area terbuka dan pohon tinggi yang berdiri sendiri."),
    };

    // Cold: the summit's air temperature along the lapse rate, then the wind chill; rain makes it worse.
    if (haveH) {
      const ts = summitTemp(series.t[i], modelH, m.elev);
      const feels = windChill(ts, kmh);
      const wet = rain3 >= 1 && feels < 15;
      const cold = Math.min(3, band(-feels, [-10, -4, 2]) + (wet ? 1 : 0));   // feels-like at or below 10, 4, -2 degC
      out.tSummit = ts; out.feels = feels;
      out.hazards.cold = {
        level: cold, value: tr(`feels ${r0(feels)} °C`, `terasa ${r0(feels)} °C`),
        note: wet
          ? tr("Wet clothes in this cold are how hypothermia starts, so keep a dry layer in your pack and change out of wet clothes quickly.", "Pakaian basah dalam cuaca dingin ini adalah awal hipotermia, jadi simpan satu lapis pakaian kering di tas dan segera ganti pakaian yang basah.")
          : cold === 0
            ? tr("Conditions are mild enough that cold is not a concern here.", "Kondisi cukup hangat sehingga dingin bukan masalah di sini.")
            : cold === 1
              ? tr("It is cool enough to notice, so bring a warm layer for the summit.", "Udara cukup dingin untuk terasa, jadi bawa satu lapis pakaian hangat untuk puncak.")
              : cold === 2
                ? tr("This is cold enough to risk hypothermia without the right gear, so wear a windproof, insulating layer.", "Dingin ini cukup untuk berisiko hipotermia tanpa perlengkapan yang tepat, jadi kenakan lapisan penahan angin dan penghangat.")
                : tr("This is dangerously cold, so do not go without a windproof shell, insulating layers, gloves and a hat.", "Dingin ini berbahaya, jadi jangan berangkat tanpa jaket penahan angin, lapisan penghangat, sarung tangan dan topi."),
      };
    } else {
      out.hazards.cold = { level: null, value: tr("no height", "tanpa tinggi"), note: tr("The model's ground height for this area could not be loaded, so the summit temperature cannot be estimated.", "Ketinggian tanah model untuk area ini tidak dapat dimuat, sehingga suhu puncak tidak dapat diperkirakan.") };
    }

    // Fog: only total cloud cover is available; rain and thick cloud together are the worst for visibility.
    const fog = cloud >= 98 && rain3 >= 5 ? 2 : cloud >= 98 && rain3 >= 1 ? 1 : 0;
    out.hazards.fog = {
      level: fog, value: tr(`${r0(cloud)} % cloud`, `awan ${r0(cloud)} %`),
      note: fog === 0 ? tr("Visibility should be fine for finding the way.", "Jarak pandang seharusnya cukup untuk mencari jalan.")
        : tr("Visibility on the upper slopes can fall to a few metres, so carry a GPS track and do not rely on trail markers alone.",
            "Jarak pandang di lereng atas bisa turun hingga beberapa meter, jadi bawa jejak GPS dan jangan hanya mengandalkan penanda jalur."),
    };

    // Heavy rain: the risk of the downpour itself (sudden runoff, flash floods), not footing, which the ground
    // hazard covers on its own. The last 24 h wets the catchment, the 3 h rate says how fast gullies and rivers rise.
    const rainL = Math.max(band(rain3, [5, 15, 30]), band(rain24, [30, 50, 100]));
    out.hazards.rain = {
      level: rainL, value: tr(`${r0(rain24)} mm / 24 h`, `${r0(rain24)} mm / 24 jam`),
      note: rainL === 0
        ? tr("No heavy rain is forecast.", "Tidak ada hujan lebat yang diprakirakan.")
        : rainL === 1
          ? tr("Showers could turn heavy for a time, enough to raise stream levels quickly, so check the water before crossing.", "Hujan bisa menjadi lebat sesaat, cukup untuk menaikkan muka air sungai dengan cepat, jadi periksa air sebelum menyeberang.")
          : rainL === 2
            ? tr("Downpours this heavy can flood gullies and raise rivers fast, so stay clear of stream crossings and low ground until it passes.", "Hujan selebat ini bisa membanjiri parit dan menaikkan sungai dengan cepat, jadi jauhi penyeberangan sungai dan tanah rendah sampai reda.")
            : tr("Rain this intense brings a real flash-flood risk and can come with hail, so stay well away from gullies, river crossings and low ground until levels drop.", "Hujan sederas ini membawa risiko nyata banjir bandang dan bisa disertai hujan es, jadi jauhi parit, penyeberangan sungai dan tanah rendah sampai muka air turun."),
    };

    // UV: the pipeline's UV index is for the model surface at sea-level optics; thinner air adds about 10 % per 1000 m.
    const uvi = series.uvi ? series.uvi[i] : null;
    if (uvi === null) {
      out.hazards.uv = { level: null, value: "n/a", note: tr("This forecast run has no UV data.", "Prakiraan kali ini tidak memuat data UV.") };
    } else {
      const uv = uvi * (1 + UV_PER_KM * elevKm);
      out.uv = uv;
      out.hazards.uv = {
        level: band(uv, [3, 6, 11]), value: `UV ${r0(uv)}`,
        note: uv < 0.5 ? tr("The sun is down, so there is no UV risk now.", "Matahari sudah terbenam, jadi tidak ada risiko UV saat ini.")
          : tr("Even cool, overcast days burn skin quickly at this altitude, so wear sunscreen and a hat.",
              "Bahkan di hari yang sejuk dan mendung, kulit bisa cepat terbakar di ketinggian ini, jadi kenakan tabir surya dan topi."),
      };
    }

    // Ground: how wet the soil is. The model's top soil layer (0 to 7 cm) says it directly when the run carries it; heavy rain
    // counts too, so a downpour that the soil field has not caught up with still shows. Without soil data, rain alone decides.
    const sm = validSm(series.sm ? series.sm[i] : null);
    const gSoil = sm === null ? 0 : band(sm, [0.15, 0.27, 0.36]);          // dry, damp, wet, soaked
    const gRain = rain24 >= 100 ? 3 : rain24 >= 50 || rain3 >= 15 ? 2 : rain24 >= 20 || rain3 >= 5 ? 1 : 0;
    const gFinal = Math.max(gSoil, gRain);                                  // 0 dry, 1 damp, 2 wet, 3 soaked
    const gLevel = Math.min(2, Math.max(0, gFinal - 1));                    // dry and damp are Low, wet Moderate, soaked High
    const GROUND = [
      [tr("Dry", "Kering"), tr("Footing is firm, but take care on dusty, loose ground on steep descents.", "Pijakan kokoh, tetapi berhati-hatilah di tanah berdebu dan lepas pada turunan curam.")],
      [tr("Damp", "Lembap"), tr("The ground is only slightly damp, so footing should stay reliable.", "Tanah hanya agak lembap, jadi pijakan seharusnya tetap aman.")],
      [tr("Wet", "Basah"), tr("Clay, roots and volcanic soil turn slippery when wet, so take extra care on steep or shaded sections.", "Tanah liat, akar dan tanah vulkanik menjadi licin saat basah, jadi ekstra berhati-hatilah di bagian yang curam atau teduh.")],
      [tr("Soaked", "Sangat basah"), tr("Expect mud and slippery rock on steep slopes, so avoid gullies and crumbling banks.", "Bersiaplah menghadapi lumpur dan batu licin di lereng curam, jadi hindari parit dan tebing yang mudah runtuh.")],
    ];
    if (sm === null && !(rain24 > 0 || rain3 > 0)) {
      out.hazards.ground = { level: null, value: "n/a", note: tr("Soil moisture is not available for this forecast run, and no rain is forecast to judge from.", "Kelembapan tanah tidak tersedia pada prakiraan kali ini, dan tidak ada hujan yang bisa dijadikan acuan.") };
    } else if (sm === null && gFinal === 0) {
      out.hazards.ground = { level: 0, value: tr("No heavy rain", "Tanpa hujan lebat"),
        note: tr("No heavy rain is forecast, so the ground is probably not waterlogged.", "Tidak ada hujan lebat yang diprakirakan, jadi tanah kemungkinan tidak tergenang.") };
    } else {
      out.hazards.ground = { level: gLevel, value: sm === null ? GROUND[gFinal][0] : `${GROUND[gFinal][0]} · ${r0(sm * 100)} %`,
        note: GROUND[gFinal][1] };
    }
    out.soil = sm;

    // Fire: dry air, warmth, wind and dry fuel add up; rain in the last 3 hours puts it out. A guide to how easily vegetation
    // could burn on the lower slopes (savanna, grass, scrub, peat), not an official fire danger rating.
    const rh = validRh(series.rh ? series.rh[i] : null);
    // The official rating when the run has it: the Fire Weather Index class of the day, from Copernicus GWIS (series.fwi, class 0 to 5
    // per step, attached by the page). Our own guide below is only the fallback for days or places it does not cover.
    const fwi = series.fwi ? series.fwi[i] : undefined;
    if (Number.isInteger(fwi) && fwi >= 0 && fwi < FIRE_CLASSES.length) {
      const fc = FIRE_CLASSES[fwi];
      out.fire = { fwi, official: true };
      out.hazards.fire = { level: FIRE_LEVEL[fwi], value: fc.name, official: true, note: fc.note };
    } else if (rh === null) {
      out.hazards.fire = { level: null, value: "n/a", note: tr("No humidity data is available for this forecast run, so fire risk cannot be judged.", "Data kelembapan udara tidak tersedia pada prakiraan kali ini, sehingga risiko kebakaran tidak dapat dinilai.") };
    } else {
      const tAir = series.t[i];
      const pts = (rh < 30 ? 4 : rh < 40 ? 3 : rh < 50 ? 2 : rh < 65 ? 1 : 0) + (tAir >= 32 ? 2 : tAir >= 27 ? 1 : 0)
        + (kmh >= 25 ? 2 : kmh >= 15 ? 1 : 0) + (sm === null ? (rain24 < 1 ? 1 : 0) : sm < 0.15 ? 3 : sm < 0.22 ? 2 : sm < 0.28 ? 1 : 0);
      const fire = rain3 >= 1 ? 0 : pts >= 9 ? 3 : pts >= 6 ? 2 : pts >= 3 ? 1 : 0;
      out.fire = { points: pts, rh };
      out.hazards.fire = {
        level: fire, value: tr(`${r0(rh)} % humidity`, `kelembapan ${r0(rh)} %`), guide: true,
        note: rain3 >= 1
          ? tr("Our guide, not an official rating, finds low fire risk: rain keeps plants and soil too wet to burn easily.", "Panduan kami, bukan peringkat resmi, menilai risiko kebakaran rendah: hujan membuat tumbuhan dan tanah terlalu basah untuk mudah terbakar.")
          : fire === 0
            ? tr("Our guide, not an official rating, finds low fire risk: the air is not dry enough for fires to spread easily.", "Panduan kami, bukan peringkat resmi, menilai risiko kebakaran rendah: udara tidak cukup kering untuk membuat kebakaran mudah menyebar.")
            : fire === 1
              ? tr("Our guide, not an official rating, finds a rising fire risk: dry grass and scrub below could catch, so never leave a campfire or cigarette unattended.", "Panduan kami, bukan peringkat resmi, menilai risiko kebakaran meningkat: rumput dan semak kering di bawah bisa terbakar, jadi jangan tinggalkan api unggun atau puntung rokok tanpa pengawasan.")
              : tr("Our guide, not an official rating, finds high fire risk: dry grass, scrub and leaf litter can catch and spread fast, so do not light fires or smoke, and tell the park if you see smoke.", "Panduan kami, bukan peringkat resmi, menilai risiko kebakaran tinggi: rumput, semak dan serasah kering bisa terbakar dan menyebar cepat, jadi jangan menyalakan api atau merokok, dan laporkan ke pengelola taman bila melihat asap."),
      };
    }

    // Wind gusts: the forecast's own peak gust for the step, separate from the steady 10 m wind used for wind chill above.
    // A strong gust can take a hiker's footing on an exposed ridge or summit even when the steady wind is unremarkable, so it
    // is its own hazard. Not every run publishes a gust field (see pointseries.py), so an older run shows no reading.
    const gust = validGust(series.g ? series.g[i] : null);
    if (gust === null) {
      out.hazards.wind = { level: null, value: "n/a", note: tr("This forecast run has no gust data.", "Prakiraan kali ini tidak memuat data hembusan angin.") };
    } else {
      const gkmh = gust * 3.6;
      const windLv = band(gkmh, [40, 60, 90]);
      out.gust = gkmh;
      out.hazards.wind = {
        level: windLv, value: tr(`${r0(gkmh)} km/h gusts`, `hembusan ${r0(gkmh)} km/jam`),
        note: windLv === 0
          ? tr("Gusts are not strong enough to be a concern on their own.", "Hembusan angin belum cukup kuat untuk menjadi perhatian tersendiri.")
          : windLv >= 2
            ? tr(`A gust this strong can take your footing on ${exposed ? "the ridge or summit" : "open ground"}, so keep a low stance, use trekking poles and be ready to crouch.`,
                `Hembusan sekuat itu bisa membuat Anda kehilangan keseimbangan di ${exposed ? "punggungan atau puncak" : "tanah terbuka"}, jadi jaga posisi tubuh rendah, gunakan tongkat trekking dan bersiaplah merunduk.`)
            : tr(`A sudden gust could still catch you off guard on ${exposed ? "the exposed ridge and summit" : "open ground"}, so hold onto your hat, pack cover and anything loose.`,
                `Hembusan mendadak masih bisa mengejutkan Anda di ${exposed ? "punggungan dan puncak yang terbuka" : "tanah terbuka"}, jadi pegang topi, penutup tas dan barang lain yang mudah terbang.`),
      };
    }

    // The overall level is the worst hazard, read against the baseline risk of ordinary outdoor activity (effLevel):
    // strong UV, a chilly summit, thick cloud, wind gusts, fire risk and wet, slippery footing never raise it by
    // stacking with each other, because each is common at altitude and manageable with the usual preparation, and
    // several ordinary things at once is still an ordinary day; only heavy rain or storms unlock them, and then
    // each counts in full (UV and fire capped further, at Moderate and High, for the same baseline reason). A tile
    // still shows its own true level.
    const levels = Object.entries(out.hazards).map(([k, h]) => (h.level === null ? null : effLevel(k, h.level, out.hazards))).filter((l) => l !== null);
    out.level = levels.length ? Math.max(...levels) : 0;
    out.headline = headline(out);
    return out;
  }

  // What the header names as the concern: the hazards at the overall level ("main") and the ones below it ("also"), by name.
  // UV, cold, fog, wind, fire and ground never raise the level by stacking with each other, only alongside heavy rain or a storm (as in assess), and a volcano alert that sets the level is a main concern of its own.
  const CONCERN = pick({ storm: "Storms", cold: "Cold and wind", wind: "Strong gusts", fog: "Poor visibility", rain: "Heavy rain", ground: "Wet, slippery ground", fire: "Fire risk", uv: "Strong UV" },
    { storm: "Badai", cold: "Dingin dan angin", wind: "Hembusan angin kencang", fog: "Jarak pandang buruk", rain: "Hujan lebat", ground: "Tanah basah dan licin", fire: "Risiko kebakaran", uv: "UV kuat" });
  function concerns(a) {
    const eff = (k, h) => effLevel(k, h.level, a.hazards);
    const entries = Object.entries(a.hazards).filter(([, h]) => h.level !== null).map(([k, h]) => ({ k, raw: h.level, eff: eff(k, h) }));
    const hs = entries.filter((x) => x.eff > 0).sort((x, y) => y.eff - x.eff);
    const main = hs.filter((x) => x.eff === a.level).map((x) => ({ k: x.k, name: CONCERN[x.k], level: a.level }));
    const also = hs.filter((x) => x.eff < a.level).map((x) => ({ k: x.k, name: CONCERN[x.k], level: x.eff }));
    // A baseline hazard (UV, fire, cold, fog, wind, ground) that reads Moderate or worse but never unlocked, because
    // no storm or heavy rain is around to unlock it: still worth knowing about, even though it never raises the
    // overall level, so it is named here on its own, never mixed into main or also.
    const note = entries.filter((x) => x.eff === 0 && x.raw >= 1).sort((x, y) => y.raw - x.raw).map((x) => ({ k: x.k, name: CONCERN[x.k], level: x.raw }));
    if (a.volcano && a.volcano.n >= 2 && VOLCANO_FLOOR[a.volcano.n] === a.level) main.unshift({ k: "volcano", name: tr(`Volcano alert level ${a.volcano.n} (${a.volcano.name})`, `Gunung api Level ${a.volcano.n} (${a.volcano.name})`), level: a.level });
    return { main, also, note };
  }

  function headline(a) {
    const eff = (k, h) => effLevel(k, h.level, a.hazards);    // as in assess: UV, cold, fog, wind, fire and ground never raise it by stacking with each other, only with rain or a storm (UV at most Moderate, fire at most High)
    const names = pick({ storm: "storms", cold: "cold and wind", wind: "strong gusts", fog: "poor visibility", rain: "heavy rain", ground: "wet, slippery ground", fire: "fire risk", uv: "strong UV" },
      { storm: "badai", cold: "dingin dan angin", wind: "hembusan angin kencang", fog: "jarak pandang buruk", rain: "hujan lebat", ground: "tanah basah dan licin", fire: "risiko kebakaran", uv: "UV kuat" });
    const hs = Object.entries(a.hazards).filter(([k, h]) => h.level && eff(k, h)).sort((x, y) => eff(y[0], y[1]) - eff(x[0], x[1]));
    if (!hs.length) {
      // Nothing unlocked the overall level, but a baseline hazard reading Moderate or worse is still worth knowing.
      const note = Object.entries(a.hazards).filter(([k, h]) => h.level >= 1 && eff(k, h) === 0).sort((x, y) => y[1].level - x[1].level).map(([k]) => names[k]);
      return note.length
        ? tr(`${LEVELS[0].name} overall. Worth noting: ${note.join(", ")}.`, `Secara keseluruhan ${LEVELS[0].name}. Perlu diperhatikan: ${note.join(", ")}.`)
        : tr("No hazard stands out in the forecast at this time.", "Tidak ada bahaya yang menonjol dalam prakiraan pada waktu ini.");
    }
    const top = hs.filter(([k, h]) => eff(k, h) === a.level).map(([k]) => names[k]);
    const rest = hs.filter(([k, h]) => eff(k, h) < a.level).map(([k]) => names[k]);
    return tr(`${LEVELS[a.level].name} overall. Main concern: ${top.join(", ")}${rest.length ? `; also ${rest.join(", ")}` : ""}.`,
      `Secara keseluruhan ${LEVELS[a.level].name}. Perhatian utama: ${top.join(", ")}${rest.length ? `; juga ${rest.join(", ")}` : ""}.`);
  }

  // The whole local day around step i: one entry per forecast step of that day (every 3 hours, night included), in clock
  // order. `hiking` marks the steps between DAY_FROM and DAY_TO; the day's rain sentence and peak UV read those only.
  function dayOutlook(series, i, m, modelH) {
    const day = parts(series.times[i], m.tz).date, slots = [];
    for (let k = 0; k < series.times.length; k++) {
      const lt = parts(series.times[k], m.tz);
      if (lt.date !== day) continue;
      const a = assess(series, k, m, modelH);
      slots.push({ index: k, hour: lt.hour, hiking: lt.hour >= DAY_FROM && lt.hour <= DAY_TO, level: a.level, storm: a.hazards.storm.level, rain3: a.rain3, cloud: a.cloud, uv: a.uv ?? null });
    }
    slots.sort((x, y) => x.hour - y.hour);
    const [y, mo, dd] = day.split("-").map(Number);
    const label = new Date(Date.UTC(y, mo - 1, dd)).toLocaleDateString(tr("en-GB", "id-ID"), { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
    const hikingSlots = slots.filter((s) => s.hiking);
    const wet = hikingSlots.find((s) => s.rain3 >= 1);       // the step's own rain, not the +-3 h look the storm level takes
    let text;
    if (!hikingSlots.length) text = tr("None of this day's daylight hours are covered by the forecast.", "Jam siang hari ini tidak tercakup dalam prakiraan.");
    else if (!wet) text = tr("No significant rain is forecast during the hiking hours of this day.", "Tidak ada hujan berarti yang diprakirakan pada jam pendakian hari ini.");
    else {
      // p[k] is the rain of the 3 h that END at the step, so the wet spell starts up to 3 h before the step's time
      text = wet.hour - 3 <= DAY_FROM
        ? tr(`Rain is already forecast in the early hours of this day (by ${hh(wet.hour)}).`, `Hujan sudah diprakirakan sejak pagi hari ini (sampai pukul ${hh(wet.hour)}).`)
        : tr(`The model brings rain between ${hh(wet.hour - 3)} and ${hh(wet.hour)} (${zoneLabel(m.tz)}). Plan to be off the ridge and below the treeline before then.`,
            `Model memprakirakan hujan antara pukul ${hh(wet.hour - 3)} dan ${hh(wet.hour)} (${zoneLabel(m.tz)}). Rencanakan sudah turun dari punggungan dan berada di bawah batas pepohonan sebelum itu.`);
    }
    const peakUv = hikingSlots.reduce((mx, s) => (s.uv !== null && s.uv > mx ? s.uv : mx), 0);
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
      d.times.push({ t: series.times[k], hour: lt.hour });         // every step: the day buttons keep the clock hour you are on
      if (lt.hour >= DAY_FROM && lt.hour <= DAY_TO) d.level = Math.max(d.level, assess(series, k, m, modelH).level);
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
  const DIR_NAME = pick({ N: "north", NE: "north-east", E: "east", SE: "south-east", S: "south", SW: "south-west", W: "west", NW: "north-west" },
    { N: "utara", NE: "timur laut", E: "timur", SE: "tenggara", S: "selatan", SW: "barat daya", W: "barat", NW: "barat laut" });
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
        ? tr("The model shows little difference between the sides at this time.", "Model menunjukkan sedikit perbedaan antarsisi pada waktu ini.")
        : tr(`The wettest side in the model is the ${DIR_NAME[wet.k]} (${r1(wet.rain3)} mm in 3 hours) and the driest is the ${DIR_NAME[dry.k]} (${r1(dry.rain3)} mm).`,
            `Sisi paling basah dalam model adalah sisi ${DIR_NAME[wet.k]} (${r1(wet.rain3)} mm dalam 3 jam) dan yang paling kering sisi ${DIR_NAME[dry.k]} (${r1(dry.rain3)} mm).`);
    } else out.text = tr("Some of the surrounding areas could not be loaded.", "Sebagian area di sekitarnya tidak dapat dimuat.");
    if (windy) {
      out.windText = tr(`The wind blows from the ${DIR_NAME[nearestDir(from)]} at ${r0(kmh)} km/h, so the ${DIR_NAME[windward]} side faces it, where rising air tends to bring more cloud and rain. The ${DIR_NAME[leeward]} side is sheltered and usually drier. This is a rule of thumb: the model cannot see the slopes themselves.`,
        `Angin bertiup dari ${DIR_NAME[nearestDir(from)]} dengan kecepatan ${r0(kmh)} km/jam, sehingga sisi ${DIR_NAME[windward]} menghadapnya, tempat udara yang naik cenderung membawa lebih banyak awan dan hujan. Sisi ${DIR_NAME[leeward]} terlindung dan biasanya lebih kering. Ini kaidah praktis: model tidak dapat melihat lereng itu sendiri.`);
    } else out.windText = tr("The wind is light, so neither side is clearly windward.", "Angin lemah, jadi tidak ada sisi yang jelas menghadap angin.");
    return out;
  }

  // --- volcano alert levels (PVMBG) -----------------------------------------------------------------------------------------
  // The level is an official alert, not a forecast: it is read from a status file somebody keeps (web/hiking/volcano-status.json),
  // never worked out here. It raises the marker: Waspada to at least Moderate, Siaga and Awas to Extreme.
  // The wording is PVMBG's (Permen ESDM No. 15 Tahun 2011, as shown on MAGMA Indonesia), kept in Indonesian: obs = what the
  // observations show, threat = the hazard, krb = what is advised in each hazard zone (Kawasan Rawan Bencana I, II, III).
  const VOLCANO_LEVELS_ID = [
    { n: 1, sum: "Aktivitas tidak meningkat berarti. Di beberapa gunung api ada gas beracun di sekitar kawah.", name: "Normal",
      obs: "Hasil pengamatan visual dan instrumental fluktuatif, tetapi tidak memperlihatkan peningkatan aktivitas yang signifikan.",
      threat: "Ancaman bahaya berupa gas beracun di sekitar kawah (pada gunung api tertentu).",
      krb: ["Masyarakat dapat melakukan kegiatan sehari-hari.", "Masyarakat dapat melakukan kegiatan sehari-hari.",
        "Masyarakat dapat melakukan kegiatan sehari-hari dengan tetap mematuhi ketentuan aturan dari pemerintah daerah setempat sesuai rekomendasi teknis dari KESDM."] },
    { n: 2, sum: "Aktivitas mulai meningkat dan bahayanya ada di sekitar kawah. Jangan mendekati kawah.", name: "Waspada",
      obs: "Hasil pengamatan visual dan instrumental mulai memperlihatkan peningkatan aktivitas. Pada beberapa gunung api dapat terjadi erupsi.",
      threat: "Ancaman bahaya berada di sekitar kawah.",
      krb: ["Masyarakat masih dapat melakukan kegiatannya dengan meningkatkan kewaspadaan.", "Masyarakat masih dapat melakukan kegiatannya dengan meningkatkan kewaspadaan terhadap ancaman bahaya.",
        "Masyarakat direkomendasikan untuk tidak melakukan aktivitas di sekitar kawah."] },
    { n: 3, sum: "Aktivitas jelas meningkat atau gunung api sedang erupsi. Bahaya bisa meluas tetapi belum mengancam permukiman. Jauhi lembah sungai yang berhulu di puncak dan area sekitar kawah.", name: "Siaga",
      obs: "Hasil pengamatan visual dan instrumental memperlihatkan peningkatan aktivitas yang semakin nyata atau gunung api mengalami erupsi.",
      threat: "Ancaman bahaya erupsi bisa meluas tapi tidak mengancam pemukiman penduduk.",
      krb: ["Masyarakat meningkatkan kewaspadaan dengan tidak melakukan aktivitas di sekitar lembah sungai yang berhulu di daerah puncak.",
        "Masyarakat mulai menyiapkan diri untuk mengungsi sambil menunggu perintah dari pemerintah daerah sesuai rekomendasi teknis KESDM.",
        "Masyarakat di wilayah yang terancam tidak diperbolehkan melakukan aktivitas dan mulai menyiapkan diri untuk mengungsi."] },
    { n: 4, sum: "Erupsi atau peningkatan aktivitas yang mengancam permukiman, dan warga diminta mengungsi. Bukan saatnya mendaki.", name: "Awas",
      obs: "Hasil pengamatan visual dan instrumental teramati mengalami peningkatan aktivitas yang semakin nyata atau gunung api mengalami erupsi.",
      threat: "Ancaman bahaya erupsi bisa meluas tapi dan mengancam pemukiman penduduk.",
      krb: ["Masyarakat segera mengungsi berdasarkan perintah dari pemerintah daerah setempat sesuai rekomendasi teknis dari KESDM.",
        "Masyarakat segera mengungsi berdasarkan perintah dari pemerintah daerah setempat sesuai rekomendasi teknis dari KESDM.",
        "Masyarakat di wilayah yang terancam tidak diperbolehkan melakukan aktivitas dan segera mengungsi."] },
  ];
  // English: our translation of the Indonesian text above, which is the official wording. The panel says so.
  const VOLCANO_EN = [
    { sum: "No significant rise in activity. At some volcanoes there is toxic gas around the crater.", obs: "Visual and instrument readings fluctuate, but show no significant rise in activity.",
      threat: "The hazard is toxic gas around the crater (at some volcanoes).",
      krb: ["People can go about their daily activities.", "People can go about their daily activities.",
        "People can go about their daily activities, while following the rules of the local government in line with the technical recommendations of the Ministry of Energy and Mineral Resources (KESDM)."] },
    { sum: "Activity is starting to rise and the hazard is around the crater. Keep away from the crater.", obs: "Visual and instrument readings begin to show rising activity. Some volcanoes may erupt.",
      threat: "The hazard is around the crater.",
      krb: ["People can still carry on with their activities, with greater vigilance.", "People can still carry on with their activities, with greater vigilance toward the hazard.",
        "People are advised not to do any activity around the crater."] },
    { sum: "Activity is clearly rising, or the volcano is erupting. The hazard can widen but does not yet threaten villages. Stay out of river valleys that start near the summit, and away from the crater area.", obs: "Visual and instrument readings show clearly rising activity, or the volcano is erupting.",
      threat: "The eruption hazard may widen but does not threaten settlements.",
      krb: ["People should stay vigilant and stay out of river valleys that start near the summit.",
        "People should start preparing to evacuate while waiting for orders from the local government, following KESDM's technical recommendations.",
        "People in the threatened area may not carry out any activity and should start preparing to evacuate."] },
    { sum: "An eruption or a rise in activity that threatens settlements, and people are told to evacuate. Not a time to climb.", obs: "Visual and instrument readings show clearly rising activity, or the volcano is erupting.",
      threat: "The eruption hazard may widen and threatens settlements.",
      krb: ["People should evacuate at once on the orders of the local government, following KESDM's technical recommendations.",
        "People should evacuate at once on the orders of the local government, following KESDM's technical recommendations.",
        "People in the threatened area may not carry out any activity and should evacuate at once."] },
  ];
  const VOLCANO_LEVELS = new Proxy(VOLCANO_LEVELS_ID, { get: (t, k) => {
    const v = Reflect.get(t, k);
    return LANG === "id" || !/^\d+$/.test(String(k)) ? v : { ...v, ...VOLCANO_EN[+k] };
  } });
  const VOLCANO_FLOOR = { 1: 0, 2: 1, 3: 3, 4: 3 };
  const STALE_DAYS = 3;

  // vs: { level: 1..4, updated: "YYYY-MM-DD" } or undefined. Returns a copy of the assessment with the volcano folded in.
  function withVolcano(a, vs, volcanoName, nowMs) {
    if (!vs || !VOLCANO_LEVELS[vs.level - 1]) return a;
    const lv = VOLCANO_LEVELS[vs.level - 1];
    const days = vs.updated && Number.isFinite(nowMs) ? Math.floor((nowMs - Date.parse(vs.updated)) / 86400e3) : null;
    const level = Math.max(a.level, VOLCANO_FLOOR[vs.level]);
    const lead = vs.level >= 2 ? tr(`${volcanoName || "The volcano"} is on alert level ${vs.level} (${lv.name}). `, `${volcanoName ? "Gunung " + volcanoName : "Gunung api ini"} berstatus Level ${vs.level} (${lv.name}). `) : "";
    return { ...a, level, volcano: { ...vs, ...lv, days, stale: days !== null && days > STALE_DAYS },
      headline: vs.level >= 2 ? tr(`${LEVELS[level].name} overall. ${lead}${a.headline.replace(/^\w+ overall\. /, "")}`, `Secara keseluruhan ${LEVELS[level].name}. ${lead}${a.headline.replace(/^Secara keseluruhan \w+\. /, "")}`) : a.headline };
  }

  // --- the header picture for a mountain without a photo ---------------------------------------------------------------------------
  // A generic mountain scene (viewBox 400 x 300, anchored bottom right) plus one small animation for each main concern. Pure strings, so
  // it is tested here; the CSS (keyframes, reduced motion) lives in index.html. Nothing here is data: it only echoes the concerns.
  // Sun height above the horizon in degrees (NOAA's simple formula, equation of time included: good to a few tenths of a degree), and
  // the look of the sky at that moment: "day", "dawn", "dusk" (the golden hour and twilight) or "night".
  function sunElevation(ms, lat, lon) {
    const d = new Date(ms), n = Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5);
    const rad = Math.PI / 180, dec = -23.44 * rad * Math.cos(2 * Math.PI / 365 * (n + 10)), b = 2 * Math.PI * (n - 81) / 364;
    const eot = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);                    // minutes
    const solar = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600 + lon / 15 + eot / 60, h = (solar - 12) * 15 * rad;
    return Math.asin(Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(h)) / rad;
  }
  // Moon phase as a fraction of the synodic month: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter (mean month from the new moon of
  // 2000-01-06 18:14 UTC: within about half a day of the real one, plenty for a picture).
  function moonPhase(ms) {
    const syn = 29.530588853 * 864e5, p = ((ms - Date.UTC(2000, 0, 6, 18, 14)) / syn) % 1;
    return p < 0 ? p + 1 : p;
  }
  function sceneTod(ms, m) {
    const el = sunElevation(ms, m.lat, m.lon);
    if (el >= 10) return "day";
    if (el < -4) return "night";
    const d = new Date(ms), solar = d.getUTCHours() + d.getUTCMinutes() / 60 + m.lon / 15;
    return ((solar % 24) + 24) % 24 < 12 ? "dawn" : "dusk";
  }
  function sceneKeys(a) {
    const cn = concerns(a);
    const source = cn.main.length ? cn.main : cn.note;   // nothing unlocked the level: still draw what is worth noting
    const all = source.map((x) => x.k).filter((k) => SCENE_FX.includes(k));
    const ks = all.includes("storm") ? all.filter((k) => k !== "rain") : all;      // a storm already rains
    return ks.length ? ks.slice(0, 2) : ["calm"];
  }
  const SCENE_FX = ["storm", "rain", "cold", "wind", "fog", "ground", "fire", "uv", "volcano"];
  function sceneSvg(keys, o) {
    keys = keys || [];
    const W = (o && o.width) || 400, X0 = 400 - W, Y0 = (o && o.top) || 0, still = !!(o && o.still), PX = (o && o.px) || 2;      // wide / still: the share picture
    const has = (k) => keys.includes(k), r = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
    const f1 = (n) => Math.round(n * 10) / 10;
    const volc = !!(o && o.volcano), hill = !volc && !!(o && o.hill), snow = !!(o && o.elev >= 4400);      // snow only on Puncak Carstensz: no other Indonesian summit keeps it
    const lines = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join("");
    const tod = (o && o.tod) || "day", night = tod === "night", low = tod === "dawn" || tod === "dusk";
    const mix = (c1, c2, t) => { const q = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); const a = q(c1), b = q(c2); return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, "0")).join(""); };
    const sky0 = has("storm") ? ["#98a3b8", "#d3d9e4"] : has("rain") ? ["#b4c0d3", "#e3e9f1"] : has("fog") ? ["#dde4ee", "#f1f4f8"] : has("fire") ? ["#f3c8a2", "#fbe8d6"]
      : has("volcano") ? ["#bdb4bf", "#e8e0e3"] : has("cold") ? ["#c4d8f1", "#eef4fc"] : has("wind") ? ["#c9d6ea", "#eef2f8"] : has("ground") ? ["#b9c6d9", "#e6ecf3"] : has("uv") ? ["#b9ddff", "#fff1cf"] : ["#c9e3fa", "#f4faff"];
    const warm = tod === "dawn" ? ["#8fa8d9", "#f9cfa6"] : ["#7a8cc2", "#f2a272"], navy = ["#0f1b3a", "#27375f"];
    const sky = night ? [mix(sky0[0], navy[0], 0.88), mix(sky0[1], navy[1], 0.8)] : low ? [mix(sky0[0], warm[0], 0.72), mix(sky0[1], warm[1], 0.78)] : sky0;
    // ridge lines the forests stand on, and one pine row along any of them
    const ry = (x) => 266 + 6 * Math.sin(x / 41 + 1) + 3 * Math.sin(x / 17), fy = (x) => 287 + 5 * Math.sin(x / 29 + 2);
    const area = (fn) => { let d = `M${X0} 300 L${X0} ${f1(fn(X0))}`; for (let x = X0 + 10; x <= 410; x += 10) d += ` L${x} ${f1(fn(x))}`; return d + " L410 300Z"; };
    const pines = (fn, step, hMin, hMax, seed, fill, from) => { let d = ""; for (let x = from; x <= 404; x += step) { const i = x / step, h = hMin + r(i, seed) * (hMax - hMin), w = h * 0.34, y = fn(x) + 3; d += `M${f1(x - w)} ${f1(y)} L${f1(x)} ${f1(y - h)} L${f1(x + w)} ${f1(y)}Z`; } return `<path d="${d}" fill="${fill}"/>`; };
    const cloud = (cx, cy, sc, fill, cls) => `<g transform="translate(${cx} ${cy}) scale(${sc})" filter="url(#hksoft)"><g${cls ? ` class="${cls}"` : ""} fill="url(#${fill})"><circle cx="-34" cy="6" r="16"/><circle cx="-12" cy="-6" r="23"/><circle cx="16" cy="-12" r="27"/><circle cx="42" cy="-2" r="20"/><circle cx="58" cy="8" r="13"/><ellipse cx="12" cy="10" rx="66" ry="15"/></g></g>`;
    let s = `<svg xmlns="http://www.w3.org/2000/svg" class="hk-scene" viewBox="${X0} ${Y0} ${W} ${300 - Y0}"${still ? ` width="${Math.round(W * PX)}" height="${Math.round((300 - Y0) * PX)}"` : ""} preserveAspectRatio="xMaxYMax slice" aria-hidden="true" focusable="false"><defs>` +
      `<filter id="hkblur" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="5"/></filter><filter id="hkblur2" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="3.2"/></filter><filter id="hksoft" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="1.4"/></filter>` +
      `<linearGradient id="hksky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient>` +
      `<linearGradient id="hkfar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c5d0e3"/><stop offset="1" stop-color="#e4eaf4"/></linearGradient>` +
      `<linearGradient id="hklit" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9c4d6"/><stop offset=".38" stop-color="#9aabae"/><stop offset=".7" stop-color="#6f9082"/><stop offset="1" stop-color="#587a6c"/></linearGradient>` +
      `<linearGradient id="hkfor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7c978d"/><stop offset="1" stop-color="#587670"/></linearGradient>` +
      `<linearGradient id="hkcw" x1="0" y1="-1" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#dfe6f1"/></linearGradient>` +
      `<linearGradient id="hkcg" x1="0" y1="-1" x2="0" y2="1"><stop offset="0" stop-color="#a3adc0"/><stop offset="1" stop-color="#6d788e"/></linearGradient>` +
      `<linearGradient id="hkcs" x1="0" y1="-1" x2="0" y2="1"><stop offset="0" stop-color="#69738a"/><stop offset="1" stop-color="#343b4e"/></linearGradient>` +
      `<radialGradient id="hksun"><stop offset="0" stop-color="#fff7c9" stop-opacity=".95"/><stop offset=".45" stop-color="#ffe586" stop-opacity=".45"/><stop offset="1" stop-color="#ffe586" stop-opacity="0"/></radialGradient>` +
      `<radialGradient id="hkdawn"><stop offset="0" stop-color="#ffd9a0" stop-opacity=".95"/><stop offset=".4" stop-color="#ff9a5c" stop-opacity=".5"/><stop offset="1" stop-color="#ff9a5c" stop-opacity="0"/></radialGradient>` +
      `<radialGradient id="hkmoon"><stop offset="0" stop-color="#e6eeff" stop-opacity=".8"/><stop offset=".4" stop-color="#b9cdf5" stop-opacity=".3"/><stop offset="1" stop-color="#b9cdf5" stop-opacity="0"/></radialGradient>` +
      `<radialGradient id="hkglow"><stop offset="0" stop-color="#ff9a3c" stop-opacity=".75"/><stop offset="1" stop-color="#ff9a3c" stop-opacity="0"/></radialGradient>` +
      `<linearGradient id="hkfire" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff7a1a" stop-opacity=".5"/><stop offset=".7" stop-color="#ff7a1a" stop-opacity="0"/></linearGradient>` +
      `<linearGradient id="hkhaze" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eef2f7" stop-opacity="0"/><stop offset=".35" stop-color="#eef2f7" stop-opacity=".55"/><stop offset="1" stop-color="#eef2f7" stop-opacity=".5"/></linearGradient>` +
      `<radialGradient id="hkflash" cx=".72" cy=".7" r=".6"><stop offset="0" stop-color="#fff" stop-opacity=".7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>` +
      `<linearGradient id="hkfade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff"/></linearGradient></defs>` +
      `<rect x="${X0}" width="${W}" height="300" fill="url(#hksky)" opacity="${night ? 1 : low ? 0.95 : 0.85}"/>`;
    if (has("cold")) s += `<rect x="${X0}" width="${W}" height="300" fill="#bcd2f5" opacity=".2"/>`;
    if (has("fire")) s += `<rect x="${X0}" width="${W}" height="300" fill="url(#hkfire)"/>`;
    // the sun (clear or strong UV) sits behind the mountains; low and orange at dawn and dusk (behind the far ridge), a moon at night
    if (!night && (has("calm") || has("uv") || low)) {
      const strong = has("uv") && !low, sx = tod === "dusk" ? 110 : 345, sy = low ? 198 : 104;
      s += `<g class="${strong ? "hk-sunpulse" : "hk-sunsoft"}"><circle cx="${sx}" cy="${sy}" r="${strong ? 74 : low ? 90 : 56}" fill="url(#${low ? "hkdawn" : "hksun"})"/></g><circle cx="${sx}" cy="${sy}" r="${strong ? 17 : 15}" fill="${low ? "#ffe3b0" : "#fff3b0"}"/><circle cx="${sx}" cy="${sy}" r="${strong ? 13 : 11}" fill="${low ? "#ff9a3c" : "#ffd23f"}"/>`;
      if (strong) s += `<g class="hk-spin" style="transform-origin:345px 104px">${lines(16, (i) => { const t = i * Math.PI / 8, a = i % 2 ? 24 : 22, b = i % 2 ? 36 : 46; return `<line x1="${f1(345 + Math.cos(t) * a)}" y1="${f1(104 + Math.sin(t) * a)}" x2="${f1(345 + Math.cos(t) * b)}" y2="${f1(104 + Math.sin(t) * b)}" stroke="#ffc21a" stroke-width="${i % 2 ? 1.6 : 2.6}" stroke-linecap="round" opacity=".85"/>`; })}</g>`;
    }
    // far range, then the mountain itself: a lit face on the left, a shadow face on the right, gullies, and snow when it is high or cold
    const fr = (x) => 212 + 20 * Math.sin(x / 46 + 0.5) + 12 * Math.sin(x / 17 + 2) + 9 * Math.sin(x / 90);
    let farD = `M${X0} 300`; for (let x = X0; x <= 410; x += 8) farD += ` L${x} ${f1(fr(x))}`;
    s += `<path d="${farD} L410 300Z" fill="url(#hkfar)" opacity=".92"/>`;
    // slopes are the gentle, concave flanks of a tropical stratovolcano (about 30 to 40 degrees), forested below the bare summit;
    // a hill (Bukit Tangkiling) is a single low, rounded, fully grassy mound instead, with none of that steep-slope language
    const mt = volc ? "M-40 300 C10 298 36 294 60 286 C90 277 106 271 130 262 C156 252 170 244 190 232 C208 222 222 210 236 198 C248 188 258 178 268 172 L312 172 C322 178 332 188 344 198 C358 210 372 222 390 232 C412 244 430 254 450 262 C476 272 498 280 520 286 C540 292 560 298 580 300Z"
      : hill ? "M-40 300 C30 298 80 291 125 279 C165 268 198 256 222 244 C242 234 258 225 272 217 C280 212 288 209 296 209 C304 209 312 212 320 217 C336 225 354 235 376 247 C402 260 432 271 468 281 C504 290 544 297 580 300Z"
      : "M-40 300 C0 299 36 292 70 282 C100 272 118 266 140 254 C164 241 180 232 200 220 C216 210 232 196 248 182 C262 170 274 158 286 154 Q290 152 294 154 C306 158 316 170 328 182 C344 196 360 208 376 220 C396 234 414 244 436 254 C462 266 484 274 506 282 C520 288 540 296 560 300Z";
    s += `<clipPath id="hkmt"><path d="${mt}"/></clipPath><path d="${mt}" fill="url(#hklit)"/>`;
    s += `<g clip-path="url(#hkmt)">` + (volc
      ? `<path d="M300 172 L312 172 C322 178 332 188 344 198 C358 210 372 222 390 232 C412 244 430 254 450 262 C476 272 498 280 520 286 C540 292 560 298 580 300 L430 300 C380 270 336 238 306 198Z" fill="#3f5568" opacity=".38"/>`
      : hill ? `<path d="M296 209 C294 230 300 248 312 264 C326 280 344 292 368 300 L580 300 C544 297 504 290 468 281 C432 271 402 260 376 247 C354 235 336 225 320 217 C312 212 304 209 296 209Z" fill="#3f5568" opacity=".38"/>`
      : `<path d="M291 154 C290 190 296 214 312 238 C324 256 340 276 372 300 L580 300 C560 296 540 288 520 282 C500 274 484 266 462 262 C436 254 414 244 396 234 C376 220 360 208 344 196 C328 182 316 170 306 158 C300 154 294 153 291 154Z" fill="#3f5568" opacity=".38"/>`) +
      pines((x) => 232 + 9 * Math.sin(x / 23), 8, 7, 11, 13, "#58796b", 110).replace('fill="#58796b"', 'fill="#58796b" opacity=".7"') +
      pines((x) => 250 + 8 * Math.sin(x / 19), 7, 8, 12, 17, "#4c6c60", 100).replace('fill="#4c6c60"', 'fill="#4c6c60" opacity=".75"') +
      (hill ? "" : `<path d="M280 168 C268 194 250 224 222 262 M288 162 C284 198 276 234 262 288 M300 172 C312 206 330 240 356 282" stroke="#5e7280" stroke-width="1.2" fill="none" opacity=".3"/>`) + `</g>`;
    if (volc) s += `<ellipse cx="290" cy="172" rx="24" ry="5.5" fill="#6d7d8f"/><ellipse cx="290" cy="171.5" rx="19" ry="3.5" fill="#475569"/>`;
    if (snow) s += `<path class="hk-cap" d="M270 170 Q280 156 288 152 Q298 157 308 170 L303 168 L299 176 L293 167 L287 178 L281 167 L276 174Z" fill="#fff"/>`;
    // forest: a pale mid ridge with small pines, then a darker foreground hill with larger ones (kept in the text-free strip at the bottom)
    s += `<path d="${area(ry)}" fill="url(#hkfor)"/>${pines(ry, 9, 8, 14, 5, "#4f6c65", 120)}<path d="${area(fy)}" fill="#3b5651"/>${pines(fy, 11, 12, 21, 9, "#2c4540", 160)}`;
    s += `<g filter="url(#hkblur)"><ellipse cx="250" cy="262" rx="170" ry="9" fill="${night ? "#8aa0d0" : "#fff"}" opacity=".4"/></g>`;
    if (low) s += `<rect x="${X0}" width="${W}" height="300" fill="${tod === "dawn" ? "#ff9a5c" : "#e8743c"}" opacity=".1"/>`;
    if (night) {
      s += `<rect x="${X0}" width="${W}" height="300" fill="#0a1535" opacity=".5"/>`;       // the ground goes dark; the moon and stars are drawn over it
      if (!has("rain") && !has("storm")) {
        s += lines(Math.round(46 * W / 400), (i) => `<circle class="hk-star" cx="${f1(X0 + r(i, 1) * W)}" cy="${f1(Y0 + 6 + r(i, 2) * 118)}" r="${f1(0.5 + r(i, 3) * 0.9)}" fill="#fff"${still ? ` opacity="${f1(0.45 + r(i, 6) * 0.5)}"` : ` style="animation-duration:${f1(2 + r(i, 4) * 3)}s;animation-delay:-${f1(r(i, 5) * 4)}s"`}/>`);
        // the moon with the phase of that date; seen from the southern hemisphere (most of Indonesia) the lit side is the mirror image
        const ph = moonPhase(o && o.time != null ? o.time : Date.UTC(2026, 11, 24)), k = Math.cos(2 * Math.PI * ph), il = (1 - k) / 2, R = 14;
        const litRight = (ph < 0.5) !== !!(o && o.lat < 0);
        s += `<g class="hk-sunsoft"><circle cx="345" cy="100" r="${f1(46 * (0.3 + 0.7 * il))}" fill="url(#hkmoon)" opacity="${f1(0.3 + 0.7 * il)}"/></g><circle cx="345" cy="100" r="${R}" fill="#1d2a4d" opacity=".75"/>`;
        if (il > 0.02) s += `<path d="M345 ${100 - R} A${R} ${R} 0 0 1 345 ${100 + R} A${f1(R * Math.abs(k))} ${R} 0 0 ${k < 0 ? 1 : 0} 345 ${100 - R}Z" fill="#f3efd9"${litRight ? "" : ` transform="translate(690 0) scale(-1 1)"`}/>`;
      }
    }
    if (volc || has("volcano")) {
      const n = has("volcano") ? 7 : 3;
      if (has("volcano")) s += `<ellipse class="hk-glow" cx="290" cy="172" rx="19" ry="4.5" fill="#ff8a2a"/>`;
      s += `<g filter="url(#hksoft)">${lines(n, (i) => { const up = still ? r(i, 6) * 45 : 0;
        return `<circle class="hk-plume" cx="${f1(284 + r(i, 1) * 10 + up * 0.15)}" cy="${f1(168 - up)}" r="${f1((6 + r(i, 2) * 4) * (1 + up / 40))}" fill="${has("volcano") ? "#585c69" : "#a4abba"}"${still ? ` opacity=".4"` : ` style="animation-duration:${f1(5 + r(i, 3) * 3)}s;animation-delay:-${f1(r(i, 4) * 8)}s"`}/>`; })}</g>`;
    }
    if (has("fog")) s += `<rect x="${X0}" y="70" width="${W}" height="230" fill="url(#hkhaze)"/><g filter="url(#hkblur)">${lines(4, (i) => `<rect class="hk-fog" x="${X0 - 130 + i * 30}" y="${150 + i * 38}" width="${W + 100}" height="30" rx="15" fill="#e9eef7" opacity=".8" style="animation-duration:${14 + i * 4}s;animation-delay:-${i * 5}s"/>`)}</g>`;
    if (has("rain") || has("storm") || has("ground")) {
      const n = Math.round((has("storm") ? 74 : has("rain") ? 42 : 12) * W / 400), fast = has("storm") ? 0.55 : 0.8, soft = has("ground") && !has("rain") && !has("storm");
      s += lines(n, (i) => { const x = f1(X0 - 20 + r(i, 1) * (W + 40)), y0 = still ? f1(r(i, 7) * 300) : 0, z = r(i, 5), len = f1(7 + z * 12), d = f1(fast + (1 - z) * 0.45);      // z: nearer drops are longer, darker and faster
        return `<line class="hk-fall" x1="${x}" y1="${y0}" x2="${f1(x - 1.5)}" y2="${f1(y0 + len)}" stroke="${has("storm") ? "#4d6590" : "#5b7fb0"}" stroke-width="${f1(0.8 + z * 0.9)}" stroke-linecap="round" opacity="${f1((soft ? 0.25 : 0.3) + z * 0.4)}"${still ? "" : ` style="animation-duration:${d}s;animation-delay:-${f1(r(i, 4) * d)}s"`}/>`; });
    }
    if (has("ground")) s += lines(3, (i) => `<ellipse cx="${70 + i * 95}" cy="${290 + (i % 2) * 4}" rx="24" ry="4.5" fill="#a9c0dc" opacity=".55"/><ellipse class="hk-ripple" cx="${70 + i * 95}" cy="${290 + (i % 2) * 4}" rx="16" ry="3.5" fill="none" stroke="#4f6f9c" stroke-width="1.4" style="animation-delay:-${f1(i * 0.9)}s"/>`);
    if (has("rain") || has("storm")) {
      // an overcast deck over the whole width (not one cloud): a pale back layer, a darker middle one and a ragged base, all drifting slowly
      const st = has("storm"), cb = st ? ["#8590a7", "#5d6882", "#3f475d"] : ["#b5bfcd", "#939eb2", "#7a869c"];
      const sh = (n, y0, dy, rx0, drx, ry0, dry, seed) => lines(Math.round(n * W / 400), (i) => `<ellipse cx="${f1(X0 - 30 + i * ((W + 60) / Math.round(n * W / 400)) + r(i, seed) * 26)}" cy="${f1(y0 + r(i, seed + 1) * dy)}" rx="${f1(rx0 + r(i, seed + 2) * drx)}" ry="${f1(ry0 + r(i, seed + 3) * dry)}"/>`);
      s += lines(Math.round((st ? 5 : 3) * W / 400), (i) => `<rect class="hk-drift" x="${f1(X0 + 40 + i * 72 + r(i, 8) * 30)}" y="96" width="24" height="180" fill="#8aa0c0" opacity=".2" filter="url(#hkblur)"/>`);      // rain shafts under the deck
      s += `<g filter="url(#hkblur2)"><rect x="${X0 - 30}" y="-60" width="${W + 60}" height="130" fill="${cb[0]}"/>` +
        `<g class="hk-drift" fill="${cb[0]}">${sh(11, 30, 28, 44, 26, 20, 12, 21)}</g>` +
        `<g class="hk-drift2" fill="${cb[1]}">${sh(10, 58, 24, 40, 30, 16, 10, 31)}</g>` +
        `<g class="hk-drift" fill="${cb[2]}" opacity=".8">${sh(8, 86, 22, 26, 30, 8, 9, 41)}</g></g>`;
    }
    if (has("storm")) s += `${still ? "" : `<rect class="hk-flash" x="${X0}" width="${W}" height="160" fill="url(#hkflash)"/>`}<g class="hk-bolt"><path d="M300 100 L292 118 L301 120 L289 138 L297 140 L286 164 M292 118 L279 130" fill="none" stroke="#cfe0ff" stroke-width="5" stroke-linejoin="round" opacity=".55" filter="url(#hksoft)"/><path d="M300 100 L292 118 L301 120 L289 138 L297 140 L286 164 M292 118 L279 130" fill="none" stroke="#fff8d0" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"/></g>`;
    if (has("cold")) {
      s += lines(Math.round(18 * W / 400), (i) => { const x = f1(X0 + 20 + r(i, 1) * (W - 40)), y = f1(30 + r(i, 2) * 220), z = f1(1.6 + r(i, 3) * 1.8);      // frost glints (embun upas), not snow
        return `<path class="hk-frost" d="M${x} ${f1(y - z * 2)} L${f1(x + z * 0.5)} ${f1(y - z * 0.5)} L${f1(x + z * 2)} ${y} L${f1(x + z * 0.5)} ${f1(y + z * 0.5)} L${x} ${f1(y + z * 2)} L${f1(x - z * 0.5)} ${f1(y + z * 0.5)} L${f1(x - z * 2)} ${y} L${f1(x - z * 0.5)} ${f1(y - z * 0.5)}Z" fill="#fff" stroke="#9db4d8" stroke-width=".5"${still ? ` opacity=".8"` : ` style="animation-duration:${f1(2.4 + r(i, 4) * 2.6)}s;animation-delay:-${f1(r(i, 5) * 4)}s"`}/>`; });
    }
    if (has("cold") || has("wind")) {
      const n = has("wind") ? 8 : 5;      // gusts draw more lines, faster, than the lighter breeze with cold
      s += lines(n, (i) => `<path class="hk-gust" d="M0 ${60 + i * 34} q20 -7 40 0 t40 0 t40 0" fill="none" stroke="#6f8bb8" stroke-width="${has("wind") ? 2 : 1.6}" stroke-linecap="round" opacity=".45"${still ? ` transform="translate(${f1(X0 + r(i, 4) * (W - 100))} 0)"` : ` style="animation-duration:${f1((has("wind") ? 1.8 : 3.2) + r(i, 3) * 2)}s;animation-delay:-${f1(r(i, 4) * 4)}s"`}/>`);
    }
    if (has("fire")) {
      // a vegetation fire seen from a distance: a dull red sun, a glowing fire line on the slope, and smoke leaning with the wind
      if (!night) s += `<circle cx="345" cy="108" r="46" fill="url(#hkglow)" opacity=".55"/><circle cx="345" cy="108" r="13" fill="#d9531b" opacity=".85"/>`;
      s += `<ellipse class="hk-glow" cx="284" cy="262" rx="104" ry="20" fill="url(#hkglow)"/>`;
      s += `<g filter="url(#hksoft)">${lines(26, (i) => { const x = 206 + r(i, 1) * 150, y = 236 + (x - 206) * 0.1 + r(i, 2) * 26;
        return `<ellipse class="hk-flick" cx="${f1(x)}" cy="${f1(y)}" rx="${f1(2.5 + r(i, 3) * 4)}" ry="${f1(1.1 + r(i, 4) * 1.6)}" fill="#ff8a1f" style="animation-duration:${f1(0.6 + r(i, 5) * 0.9)}s;animation-delay:-${f1(r(i, 6))}s"/>`; })}</g>`;
      s += lines(14, (i) => { const x = 206 + r(i, 1) * 150, y = 240 + (x - 206) * 0.1 + r(i, 2) * 24;
        return `<circle class="hk-flick" cx="${f1(x)}" cy="${f1(y)}" r="${f1(0.9 + r(i, 3) * 0.9)}" fill="#ffd27a" style="animation-duration:${f1(0.5 + r(i, 5))}s;animation-delay:-${f1(r(i, 6))}s"/>`; });
      s += lines(10, (i) => `<circle class="hk-ember" cx="${f1(220 + r(i, 1) * 130)}" cy="${f1(252 - (still ? r(i, 6) * 90 : 0))}" r="1.2" fill="#ffb347"${still ? ` opacity=".7"` : ` style="animation-duration:${f1(3 + r(i, 3) * 2.5)}s;animation-delay:-${f1(r(i, 4) * 5)}s"`}/>`);
      s += `<g filter="url(#hkblur2)">${lines(15, (i) => { const c = i % 3, up = still ? r(i, 6) * 150 : 0;
        return `<circle class="hk-smoke" cx="${f1(236 + c * 46 + r(i, 1) * 10 + up * 0.28)}" cy="${f1(248 - up)}" r="${f1((8 + r(i, 2) * 6) * (1 + up / 55))}" fill="${c === 1 ? "#5f5852" : "#766d66"}"${still ? ` opacity=".4"` : ` style="animation-duration:${f1(7 + r(i, 3) * 4)}s;animation-delay:-${f1(r(i, 4) * 11)}s"`}/>`; })}</g>`;
    }
    if (has("calm") && !night) s += cloud(120, 112, 0.55, "hkcw", "hk-drift") + cloud(190, 150, 0.4, "hkcw", "hk-drift2");
    if (night && (has("rain") || has("storm") || has("fog"))) s += `<rect x="${X0}" width="${W}" height="300" fill="#0a1535" opacity=".32"/>`;        // the weather is darker at night too
    return s + `<rect x="${X0}" y="272" width="${W}" height="28" fill="url(#hkfade)"/></svg>`;
  }


  const api = { sunElevation, moonPhase, sceneTod, LEVELS, LEVEL_MEANING, FIRE_CLASSES, get LEVEL_NOTE() { return tr(LEVEL_NOTE_EN, LEVEL_NOTE_ID); }, HAZARDS, BANDS, get OVERALL_NOTE() { return tr(OVERALL_NOTE_EN, OVERALL_NOTE_ID); },
    setLang(l) { LANG = l === "id" ? "id" : "en"; }, get lang() { return LANG; }, tr, DIRS, DIR_NAME, sidePoints, windFrom, nearestDir, sides, VOLCANO_LEVELS, withVolcano, LAPSE_K_PER_KM, UV_PER_KM, STORM_FROM, STORM_TO, band, summitTemp, windChill, uvClass,
    zoneLabel, hh, parts, assess, dayOutlook, dailyOverview, concerns, sceneKeys, sceneSvg };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Hiking = api;
})(typeof self !== "undefined" ? self : this);
