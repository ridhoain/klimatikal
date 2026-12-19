// Mountain hiking preset: the hazard rules, as plain functions (no page, no map) so Node can test them.
// map.js draws the markers and the panel; every number in the panel comes from here.
//
// What goes in: one grid cell's forecast series (the same point tiles the meteogram reads: 2 m temperature,
// 10 m wind, 3-hour rain, total cloud, UV index, and where the run has them 2 m relative humidity and top-layer
// soil water) for the cell the summit falls in, the model's own height for that cell, and the summit's elevation.
// What comes out: seven hazards, each Low / Moderate / High / Extreme, with the value behind it and a sentence.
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
  const HAZARDS = pick({
    storm: "Storms and lightning",
    cold: "Cold and wind chill",
    fog: "Fog and visibility",
    rain: "Heavy rain and trails",
    ground: "Ground and footing",
    fire: "Fire risk",
    uv: "UV radiation",
  }, {
    storm: "Badai dan petir",
    cold: "Dingin dan angin dingin",
    fog: "Kabut dan jarak pandang",
    rain: "Hujan lebat dan jalur",
    ground: "Tanah dan pijakan",
    fire: "Risiko kebakaran",
    uv: "Radiasi UV",
  });

  // What each level means, hazard by hazard, for the panel's "How the levels are set". The same edges as assess() below:
  // change one and change the other (tests/hiking.test.js checks the table's shape, the rules' own tests check the edges).
  const BANDS = pick({
    storm: { levels: ["under 3 mm in 3 h", "3 to 8 mm", "8 to 20 mm", "20 mm or more"],
      note: "Based on the rain forecast for the three hours either side of this time. Between 11:00 and 21:00 local time, when afternoon storms are most likely, the levels start lower. At other hours they are 5, 12 and 30 mm." },
    cold: { levels: ["feels above 10 °C", "feels 4 to 10 °C", "feels -2 to 4 °C", "feels below -2 °C"],
      note: "How it feels at the summit: the air temperature adjusted for height, then lowered by wind chill. It goes up one level when it is raining and feels below 15 °C." },
    fog: { levels: ["no thick cloud with rain", "thick cloud (98 % or more) with 1 to 5 mm of rain in 3 h", "thick cloud with 5 mm or more of rain in 3 h", "not used"],
      note: "The forecast has no fog data, so thick cloud together with rain stands in for it. Cloud alone is not enough: in the wet season the model shows 100 % cloud most of the time. This hazard stops at High." },
    rain: { levels: ["under 5 mm in 3 h and under 30 mm in 24 h", "5 to 15 mm in 3 h, or 30 to 50 mm in 24 h", "15 to 30 mm in 3 h, or 50 to 100 mm in 24 h", "30 mm or more in 3 h, or 100 mm or more in 24 h"],
      note: "Whichever measure is worse applies. In a day, 50 and 100 mm are where BMKG's heavy and very heavy rain classes begin." },
    ground: { levels: ["dry, or only slightly damp", "wet", "soaked", "not used"],
      note: "How wet the top few centimetres of soil are in the forecast model, with heavy recent rain counted too. Dry ground is below 15 % soil water, damp up to 27 %, wet up to 36 %, soaked above that. Without soil data, only rain is used. This hazard stops at High; for flash floods and landslides, see heavy rain." },
    fire: { levels: ["Low", "Moderate", "High", "Very high, Extreme or Very extreme"],
      note: "The Fire Weather Index class for the day from the Copernicus Global Wildfire Information System (GWIS), based on ECMWF's forecast for an area of about 8 km. It combines recent rain, humidity, temperature and wind into six classes, the same everywhere. Where the class is not available (days beyond the GWIS forecast), our own simple guide from humidity, heat, wind and dry soil is shown instead and is not the official rating. Fire counts at most as High in the overall level." },
    uv: { levels: ["UV index under 3", "3 to 6", "6 to 11", "11 or more"],
      note: "The UV index at the summit, which is about 10 % higher for every 1,000 m of height. The levels follow the World Health Organization: moderate from 3, high from 6, extreme from 11." },
  }, {
    storm: { levels: ["di bawah 3 mm per 3 jam", "3 sampai 8 mm", "8 sampai 20 mm", "20 mm atau lebih"],
      note: "Berdasarkan prakiraan hujan selama tiga jam di sekitar waktu ini. Pukul 11.00 sampai 21.00 waktu setempat, saat badai sore paling sering terjadi, tingkatnya dimulai lebih rendah. Di jam lain batasnya 5, 12 dan 30 mm." },
    cold: { levels: ["terasa di atas 10 °C", "terasa 4 sampai 10 °C", "terasa -2 sampai 4 °C", "terasa di bawah -2 °C"],
      note: "Suhu yang terasa di puncak: suhu udara yang disesuaikan dengan ketinggian, lalu dikurangi efek angin dingin. Naik satu tingkat bila hujan dan terasa di bawah 15 °C." },
    fog: { levels: ["tidak ada awan tebal disertai hujan", "awan tebal (98 % atau lebih) dengan hujan 1 sampai 5 mm per 3 jam", "awan tebal dengan hujan 5 mm atau lebih per 3 jam", "tidak dipakai"],
      note: "Prakiraan tidak memuat data kabut, jadi awan tebal yang disertai hujan dipakai sebagai pengganti. Awan saja tidak cukup: di musim hujan model menunjukkan awan 100 % hampir sepanjang waktu. Bahaya ini berhenti di tingkat Tinggi." },
    rain: { levels: ["di bawah 5 mm per 3 jam dan di bawah 30 mm per 24 jam", "5 sampai 15 mm per 3 jam, atau 30 sampai 50 mm per 24 jam", "15 sampai 30 mm per 3 jam, atau 50 sampai 100 mm per 24 jam", "30 mm atau lebih per 3 jam, atau 100 mm atau lebih per 24 jam"],
      note: "Ukuran yang lebih buruk yang berlaku. Untuk sehari, 50 dan 100 mm adalah awal kelas hujan lebat dan sangat lebat BMKG." },
    ground: { levels: ["kering, atau hanya agak lembap", "basah", "sangat basah", "tidak dipakai"],
      note: "Seberapa basah tanah beberapa sentimeter teratas dalam model prakiraan, ditambah hujan deras baru-baru ini. Tanah kering bila kadar air di bawah 15 %, lembap sampai 27 %, basah sampai 36 %, dan sangat basah di atasnya. Tanpa data tanah, hanya hujan yang dipakai. Bahaya ini berhenti di tingkat Tinggi; untuk banjir bandang dan longsor, lihat hujan lebat." },
    fire: { levels: ["Rendah", "Sedang", "Tinggi", "Sangat tinggi, Ekstrem atau Sangat ekstrem"],
      note: "Kelas Indeks Cuaca Kebakaran harian dari Sistem Informasi Kebakaran Hutan Global Copernicus (GWIS), berdasarkan prakiraan ECMWF untuk area sekitar 8 km. Indeks ini menggabungkan hujan terakhir, kelembapan, suhu dan angin menjadi enam kelas yang sama di mana pun. Bila kelas tidak tersedia (hari di luar prakiraan GWIS), yang ditampilkan adalah panduan sederhana kami dari kelembapan, panas, angin dan tanah kering, dan itu bukan peringkat resmi. Kebakaran paling tinggi dihitung Tinggi dalam tingkat keseluruhan." },
    uv: { levels: ["indeks UV di bawah 3", "3 sampai 6", "6 sampai 11", "11 atau lebih"],
      note: "Indeks UV di puncak, sekitar 10 % lebih tinggi untuk setiap 1.000 m ketinggian. Tingkatnya mengikuti WHO: sedang mulai 3, tinggi mulai 6, ekstrem mulai 11." },
  });
  const OVERALL_NOTE_ID = "Tingkat keseluruhan adalah bahaya terburuk dalam daftar, dengan dua batas. UV paling tinggi dihitung Sedang, karena di ketinggian tropis hampir setiap siang yang cerah UV tinggi dan Anda bisa bersiap dengan tabir surya dan topi. Risiko kebakaran paling tinggi dihitung Tinggi.";
  const OVERALL_NOTE_EN = "The overall level is the worst hazard on the list, with two limits. UV counts at most as Moderate, because at altitude in the tropics it is high on almost every sunny midday and you can prepare for it with sunscreen and a hat. Fire risk counts at most as High.";
  // The six classes of the Fire Weather Index as GWIS maps them (Low, Moderate, High, Very high, Extreme, Very extreme), and the hazard
  // level each stands for here: the top three share the highest level. Fire counts at most as High overall (effLevel).
  const FIRE_LEVEL = [0, 1, 2, 3, 3, 3];
  const FIRE_CLASSES = pick([
    { name: "Low", note: "Fire danger is low: vegetation fires start and spread with difficulty." },
    { name: "Moderate", note: "Fire danger is moderate: dry grass and scrub can burn if a fire starts. Do not leave campfires unattended." },
    { name: "High", note: "Fire danger is high: fires start easily and spread. Do not light fires or smoke on the trail." },
    { name: "Very high", note: "Fire danger is very high: fires start very easily and spread fast. Do not light fires or smoke, and tell the park if you see smoke." },
    { name: "Extreme", note: "Fire danger is extreme: fires spread fast and are hard to control. Avoid dry grass and scrub areas and do not use fire at all." },
    { name: "Very extreme", note: "Fire danger is very extreme: the most dangerous class. Fires would burn intensely and could not be stopped. Avoid vegetated slopes and do not use fire at all." },
  ], [
    { name: "Rendah", note: "Bahaya kebakaran rendah: kebakaran vegetasi sulit terjadi dan menyebar." },
    { name: "Sedang", note: "Bahaya kebakaran sedang: rumput dan semak kering bisa terbakar bila ada api. Jangan tinggalkan api unggun tanpa pengawasan." },
    { name: "Tinggi", note: "Bahaya kebakaran tinggi: api mudah menyala dan menyebar. Jangan menyalakan api atau merokok di jalur." },
    { name: "Sangat tinggi", note: "Bahaya kebakaran sangat tinggi: api sangat mudah menyala dan menyebar cepat. Jangan menyalakan api atau merokok, dan laporkan ke pengelola taman bila melihat asap." },
    { name: "Ekstrem", note: "Bahaya kebakaran ekstrem: api menyebar cepat dan sulit dikendalikan. Hindari area rumput dan semak kering, dan jangan menggunakan api sama sekali." },
    { name: "Sangat ekstrem", note: "Bahaya kebakaran sangat ekstrem: kelas paling berbahaya. Api akan membakar hebat dan tidak bisa dihentikan. Hindari lereng bervegetasi dan jangan menggunakan api sama sekali." },
  ]);
  // the level a hazard contributes to the overall level
  const effLevel = (k, level) => (k === "uv" ? Math.min(level, 1) : k === "fire" ? Math.min(level, 2) : level);

  // how many of the edges the value has reached: 0 below the first edge
  const band = (v, edges) => edges.reduce((n, e) => n + (v >= e ? 1 : 0), 0);
  const r0 = (v) => Math.round(v);
  // soil water and humidity from the point tiles: a missing value arrives as NaN, null or an impossible number
  const validSm = (v) => (Number.isFinite(v) && v >= 0 && v <= 1 ? v : null);
  const validRh = (v) => (Number.isFinite(v) && v >= 0 && v <= 100 ? v : null);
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
        ? (rainNear < 1 ? tr("No significant rain is forecast within three hours of this time. ", "Tidak ada hujan berarti yang diprakirakan dalam tiga jam di sekitar waktu ini. ")
            : tr(`Only light rain is forecast around this time (${r1(rainNear)} mm in 3 hours), not enough to signal a storm. `, `Hanya hujan ringan yang diprakirakan di sekitar waktu ini (${r1(rainNear)} mm dalam 3 jam), belum cukup menandakan badai. `))
          + tr("Afternoon thunderstorms are still the main danger on tropical mountains, so check the hours of the day above.", "Badai petir sore tetap menjadi bahaya utama di gunung tropis, jadi lihat jam-jam hari ini di atas.")
        : tr(`About ${r1(rainNear)} mm of rain is forecast around this time${inWindow ? ", in the hours when afternoon storms are most common" : ""}. If thunderclouds build, ${exposed ? "the ridge and summit are the most dangerous places, so get below the treeline early." : "keep away from open ground and tall, lone trees."}`,
            `Sekitar ${r1(rainNear)} mm hujan diprakirakan di sekitar waktu ini${inWindow ? ", pada jam ketika badai sore paling sering terjadi" : ""}. Jika awan petir menebal, ${exposed ? "punggungan dan puncak adalah tempat paling berbahaya, jadi turunlah ke bawah batas pepohonan lebih awal." : "jauhi area terbuka dan pohon tinggi yang berdiri sendiri."}`),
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
        note: tr(`About ${r0(ts)} °C on the summit (${r0(series.t[i])} °C at the model's ${r0(modelH)} m level), with ${r0(kmh)} km/h wind, so it feels like ${r0(feels)} °C.`,
            `Sekitar ${r0(ts)} °C di puncak (${r0(series.t[i])} °C pada ketinggian ${r0(modelH)} m menurut model), dengan angin ${r0(kmh)} km/jam, sehingga terasa seperti ${r0(feels)} °C.`)
          + (wet ? tr(" Rain on top of that is how hypothermia starts: wet clothes lose heat fast, so keep a dry layer in your pack.", " Ditambah hujan, inilah awal hipotermia: pakaian basah cepat menyerap panas tubuh, jadi simpan satu lapis pakaian kering di tas.") : "")
          + (cold === 0 && m.elev < 2000 ? tr(" It is not cold at this height.", " Di ketinggian ini udara tidak dingin.") : ""),
      };
    } else {
      out.hazards.cold = { level: null, value: tr("no height", "tanpa tinggi"), note: tr("The model's ground height for this area could not be loaded, so the summit temperature cannot be estimated.", "Ketinggian tanah model untuk area ini tidak dapat dimuat, sehingga suhu puncak tidak dapat diperkirakan.") };
    }

    // Fog: only total cloud cover is available; rain and thick cloud together are the worst for visibility.
    const fog = cloud >= 98 && rain3 >= 5 ? 2 : cloud >= 98 && rain3 >= 1 ? 1 : 0;
    out.hazards.fog = {
      level: fog, value: tr(`${r0(cloud)} % cloud`, `awan ${r0(cloud)} %`),
      note: fog === 0 ? tr(`Cloud cover is ${r0(cloud)} %, with no heavy rain: visibility should be fine for finding the way.`, `Tutupan awan ${r0(cloud)} % tanpa hujan lebat: jarak pandang seharusnya cukup untuk mencari jalan.`)
        : tr(`Cloud cover is ${r0(cloud)} %${rain3 >= 1 ? " with rain" : ""}. The upper slopes are probably in cloud, where visibility can fall to a few metres. Carry a GPS track and do not rely on trail markers alone.`,
            `Tutupan awan ${r0(cloud)} %${rain3 >= 1 ? " disertai hujan" : ""}. Lereng atas kemungkinan berada dalam awan, tempat jarak pandang bisa turun hingga beberapa meter. Bawa jejak GPS dan jangan hanya mengandalkan penanda jalur.`),
    };

    // Rain on the trail: the last 24 h wets the slope, the 3 h rate says how fast the gullies rise.
    const rainL = Math.max(band(rain3, [5, 15, 30]), band(rain24, [30, 50, 100]));
    out.hazards.rain = {
      level: rainL, value: tr(`${r0(rain24)} mm / 24 h`, `${r0(rain24)} mm / 24 jam`),
      note: tr(`${r1(rain3)} mm in the 3 hours to this time, and ${r0(rain24)} mm over the last 24 hours.`, `${r1(rain3)} mm dalam 3 jam sampai waktu ini, dan ${r0(rain24)} mm dalam 24 jam terakhir.`)
        + (rainL >= 2 ? tr(" Dry gullies and river crossings can turn into torrents, and wet clay, volcanic ash and roots are slippery. Steep, saturated slopes can slide.", " Parit kering dan penyeberangan sungai bisa berubah menjadi arus deras, sedangkan tanah liat basah, abu vulkanik dan akar sangat licin. Lereng curam yang jenuh air bisa longsor.") : "")
        + (rainL === 1 ? tr(" Expect slippery ground.", " Bersiaplah menghadapi tanah licin.") : ""),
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
        note: uv < 0.5 ? tr("The sun is down.", "Matahari sudah terbenam.")
          : tr(`The UV index is about ${r0(uv)} on the summit (${uvClass(uv)}). The thin air at altitude filters little, and cloud does not block it all, so sunburn comes quickly even on cool, overcast days.`,
              `Indeks UV sekitar ${r0(uv)} di puncak (${uvClass(uv)}). Udara tipis di ketinggian menyaring sedikit, dan awan tidak menahan semuanya, jadi kulit cepat terbakar meski udara sejuk dan mendung.`),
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
      [tr("Dry", "Kering"), tr("The ground is dry. Footing is firm, though dust and loose soil can still make steep descents slippery.", "Tanah kering. Pijakan kokoh, meski debu dan tanah lepas tetap bisa membuat turunan curam licin.")],
      [tr("Damp", "Lembap"), tr("The ground is only slightly damp. Footing should be reliable.", "Tanah hanya agak lembap. Pijakan seharusnya aman.")],
      [tr("Wet", "Basah"), tr("The ground is wet. Clay, roots and volcanic soil turn slippery, so take care on steep or shaded sections.", "Tanah basah. Tanah liat, akar dan tanah vulkanik menjadi licin, jadi berhati-hatilah di bagian yang curam atau teduh.")],
      [tr("Soaked", "Sangat basah"), tr("The ground is soaked. Expect mud, slippery rock and a real chance of slipping on steep slopes. Avoid gullies and crumbling banks.", "Tanah sangat basah. Bersiaplah menghadapi lumpur, batu licin dan risiko tergelincir di lereng curam. Hindari parit dan tebing yang mudah runtuh.")],
    ];
    if (sm === null && !(rain24 > 0 || rain3 > 0)) {
      out.hazards.ground = { level: null, value: "n/a", note: tr("Soil moisture is not available for this forecast run, and no rain is forecast to judge from.", "Kelembapan tanah tidak tersedia pada prakiraan kali ini, dan tidak ada hujan yang bisa dijadikan acuan.") };
    } else if (sm === null && gFinal === 0) {
      out.hazards.ground = { level: 0, value: tr("No heavy rain", "Tanpa hujan lebat"),
        note: tr("No heavy rain is forecast, so the ground is probably not waterlogged. Soil moisture is not available for this forecast run, so we cannot say how dry it is.", "Tidak ada hujan lebat yang diprakirakan, jadi tanah kemungkinan tidak tergenang. Kelembapan tanah tidak tersedia pada prakiraan kali ini, sehingga kami tidak bisa menyebut seberapa kering tanahnya.") };
    } else {
      out.hazards.ground = { level: gLevel, value: sm === null ? GROUND[gFinal][0] : `${GROUND[gFinal][0]} · ${r0(sm * 100)} %`,
        note: GROUND[gFinal][1] + (sm === null ? tr(" This is judged from forecast rain only, as soil moisture is not available for this run.", " Ini dinilai hanya dari prakiraan hujan, karena kelembapan tanah tidak tersedia pada prakiraan kali ini.") : "") };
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
      out.hazards.fire = { level: FIRE_LEVEL[fwi], value: fc.name, official: true,
        note: fc.note + tr(" This is the Fire Weather Index for the day from the Copernicus Global Wildfire Information System, worked out from ECMWF's forecast for an area of about 8 km. It describes dry vegetation at lower altitudes, and the forest and bare rock near a high summit burn far less easily.",
          " Ini adalah Indeks Cuaca Kebakaran harian dari Sistem Informasi Kebakaran Hutan Global Copernicus (GWIS), dihitung dari prakiraan ECMWF untuk area sekitar 8 km. Indeks ini menggambarkan vegetasi kering di ketinggian rendah; hutan dan batuan di dekat puncak tinggi jauh lebih sulit terbakar.") };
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
        note: tr("Our own guide, not the official fire danger rating. ", "Panduan kami sendiri, bukan peringkat bahaya kebakaran resmi. ") + (rain3 >= 1 ? tr(`Rain is forecast (${r1(rain3)} mm in 3 hours), which keeps plants and soil too wet to burn easily.`, `Hujan diprakirakan (${r1(rain3)} mm dalam 3 jam), sehingga tumbuhan dan tanah terlalu basah untuk mudah terbakar.`)
          : fire === 0 ? tr(`Humidity is ${r0(rh)} %, so the air is not dry enough for vegetation fires to spread easily.`, `Kelembapan udara ${r0(rh)} %, jadi udara tidak cukup kering untuk membuat kebakaran vegetasi mudah menyebar.`)
          : tr(`Humidity is ${r0(rh)} %${tAir >= 27 ? ", it is warm" : ""}${kmh >= 15 ? ", the wind is up" : ""}${sm !== null && sm < 0.22 ? " and the soil is dry" : ""}. `,
              `Kelembapan udara ${r0(rh)} %${tAir >= 27 ? ", udara hangat" : ""}${kmh >= 15 ? ", angin kencang" : ""}${sm !== null && sm < 0.22 ? " dan tanah kering" : ""}. `)
            + (fire === 1 ? tr("Dry grass and scrub on the lower slopes could catch if a spark lands: never leave a campfire or throw a cigarette.", "Rumput kering dan semak di lereng bawah bisa terbakar bila terkena percikan api: jangan tinggalkan api unggun atau membuang puntung rokok.")
              : tr("Dry grass, scrub and leaf litter on the slopes can catch and spread quickly. Do not light fires or smoke on the trail, and tell the park if you see smoke.", "Rumput kering, semak dan serasah di lereng bisa terbakar dan menyebar cepat. Jangan menyalakan api atau merokok di jalur, dan laporkan ke pengelola taman bila melihat asap."))),
      };
    }

    // The overall level is the worst hazard, except that UV counts at most as Moderate and fire at most as High (effLevel): at
    // height in the tropics the UV index is 11 or more at almost every sunny midday, so letting it set the colour would bury the
    // other hazards, and it is the one the hiker can fully prepare for. A tile still shows its own true level.
    const levels = Object.entries(out.hazards).map(([k, h]) => (h.level === null ? null : effLevel(k, h.level))).filter((l) => l !== null);
    out.level = levels.length ? Math.max(...levels) : 0;
    out.headline = headline(out);
    return out;
  }

  // What the header names as the concern: the hazards at the overall level ("main") and the ones below it ("also"), by name.
  // UV counts at most as Moderate (as in assess), and a volcano alert that sets the level is a main concern of its own.
  const CONCERN = pick({ storm: "Storms", cold: "Cold and wind", fog: "Poor visibility", rain: "Heavy rain on the trail", ground: "Wet, slippery ground", fire: "Fire risk", uv: "Strong UV" },
    { storm: "Badai", cold: "Dingin dan angin", fog: "Jarak pandang buruk", rain: "Hujan lebat di jalur", ground: "Tanah basah dan licin", fire: "Risiko kebakaran", uv: "UV kuat" });
  function concerns(a) {
    const eff = (k, h) => effLevel(k, h.level);
    const hs = Object.entries(a.hazards).filter(([, h]) => h.level).map(([k, h]) => [k, eff(k, h)]).filter(([, l]) => l).sort((x, y) => y[1] - x[1]);
    const main = hs.filter(([, l]) => l === a.level).map(([k]) => ({ k, name: CONCERN[k], level: a.level }));
    const also = hs.filter(([, l]) => l < a.level).map(([k, l]) => ({ k, name: CONCERN[k], level: l }));
    if (a.volcano && a.volcano.n >= 2 && VOLCANO_FLOOR[a.volcano.n] === a.level) main.unshift({ k: "volcano", name: tr(`Volcano alert level ${a.volcano.n} (${a.volcano.name})`, `Gunung api Level ${a.volcano.n} (${a.volcano.name})`), level: a.level });
    return { main, also };
  }

  function headline(a) {
    const eff = (k, h) => effLevel(k, h.level);          // as in assess: UV counts at most as Moderate, fire at most as High
    const hs = Object.entries(a.hazards).filter(([k, h]) => h.level && eff(k, h)).sort((x, y) => eff(y[0], y[1]) - eff(x[0], x[1]));
    if (!hs.length) return tr("No hazard stands out in the forecast at this time.", "Tidak ada bahaya yang menonjol dalam prakiraan pada waktu ini.");
    const names = pick({ storm: "storms", cold: "cold and wind", fog: "poor visibility", rain: "heavy rain on the trail", ground: "wet, slippery ground", fire: "fire risk", uv: "strong UV" },
      { storm: "badai", cold: "dingin dan angin", fog: "jarak pandang buruk", rain: "hujan lebat di jalur", ground: "tanah basah dan licin", fire: "risiko kebakaran", uv: "UV kuat" });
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
    { n: 1, name: "Normal",
      obs: "Hasil pengamatan visual dan instrumental fluktuatif, tetapi tidak memperlihatkan peningkatan aktivitas yang signifikan.",
      threat: "Ancaman bahaya berupa gas beracun di sekitar kawah (pada gunung api tertentu).",
      krb: ["Masyarakat dapat melakukan kegiatan sehari-hari.", "Masyarakat dapat melakukan kegiatan sehari-hari.",
        "Masyarakat dapat melakukan kegiatan sehari-hari dengan tetap mematuhi ketentuan aturan dari pemerintah daerah setempat sesuai rekomendasi teknis dari KESDM."] },
    { n: 2, name: "Waspada",
      obs: "Hasil pengamatan visual dan instrumental mulai memperlihatkan peningkatan aktivitas. Pada beberapa gunung api dapat terjadi erupsi.",
      threat: "Ancaman bahaya berada di sekitar kawah.",
      krb: ["Masyarakat masih dapat melakukan kegiatannya dengan meningkatkan kewaspadaan.", "Masyarakat masih dapat melakukan kegiatannya dengan meningkatkan kewaspadaan terhadap ancaman bahaya.",
        "Masyarakat direkomendasikan untuk tidak melakukan aktivitas di sekitar kawah."] },
    { n: 3, name: "Siaga",
      obs: "Hasil pengamatan visual dan instrumental memperlihatkan peningkatan aktivitas yang semakin nyata atau gunung api mengalami erupsi.",
      threat: "Ancaman bahaya erupsi bisa meluas tapi tidak mengancam pemukiman penduduk.",
      krb: ["Masyarakat meningkatkan kewaspadaan dengan tidak melakukan aktivitas di sekitar lembah sungai yang berhulu di daerah puncak.",
        "Masyarakat mulai menyiapkan diri untuk mengungsi sambil menunggu perintah dari pemerintah daerah sesuai rekomendasi teknis KESDM.",
        "Masyarakat di wilayah yang terancam tidak diperbolehkan melakukan aktivitas dan mulai menyiapkan diri untuk mengungsi."] },
    { n: 4, name: "Awas",
      obs: "Hasil pengamatan visual dan instrumental teramati mengalami peningkatan aktivitas yang semakin nyata atau gunung api mengalami erupsi.",
      threat: "Ancaman bahaya erupsi bisa meluas tapi dan mengancam pemukiman penduduk.",
      krb: ["Masyarakat segera mengungsi berdasarkan perintah dari pemerintah daerah setempat sesuai rekomendasi teknis dari KESDM.",
        "Masyarakat segera mengungsi berdasarkan perintah dari pemerintah daerah setempat sesuai rekomendasi teknis dari KESDM.",
        "Masyarakat di wilayah yang terancam tidak diperbolehkan melakukan aktivitas dan segera mengungsi."] },
  ];
  // English: our translation of the Indonesian text above, which is the official wording. The panel says so.
  const VOLCANO_EN = [
    { obs: "Visual and instrument readings fluctuate, but show no significant rise in activity.",
      threat: "The hazard is toxic gas around the crater (at some volcanoes).",
      krb: ["People can go about their daily activities.", "People can go about their daily activities.",
        "People can go about their daily activities, while following the rules of the local government in line with the technical recommendations of the Ministry of Energy and Mineral Resources (KESDM)."] },
    { obs: "Visual and instrument readings begin to show rising activity. Some volcanoes may erupt.",
      threat: "The hazard is around the crater.",
      krb: ["People can still carry on with their activities, with greater vigilance.", "People can still carry on with their activities, with greater vigilance toward the hazard.",
        "People are advised not to do any activity around the crater."] },
    { obs: "Visual and instrument readings show clearly rising activity, or the volcano is erupting.",
      threat: "The eruption hazard may widen but does not threaten settlements.",
      krb: ["People should stay vigilant and stay out of river valleys that start near the summit.",
        "People should start preparing to evacuate while waiting for orders from the local government, following KESDM's technical recommendations.",
        "People in the threatened area may not carry out any activity and should start preparing to evacuate."] },
    { obs: "Visual and instrument readings show clearly rising activity, or the volcano is erupting.",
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

  const api = { LEVELS, LEVEL_MEANING, FIRE_CLASSES, get LEVEL_NOTE() { return tr(LEVEL_NOTE_EN, LEVEL_NOTE_ID); }, HAZARDS, BANDS, get OVERALL_NOTE() { return tr(OVERALL_NOTE_EN, OVERALL_NOTE_ID); },
    setLang(l) { LANG = l === "id" ? "id" : "en"; }, get lang() { return LANG; }, tr, DIRS, DIR_NAME, sidePoints, windFrom, nearestDir, sides, VOLCANO_LEVELS, withVolcano, LAPSE_K_PER_KM, UV_PER_KM, STORM_FROM, STORM_TO, band, summitTemp, windChill, uvClass,
    zoneLabel, hh, parts, assess, dayOutlook, dailyOverview, concerns };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Hiking = api;
})(typeof self !== "undefined" ? self : this);
