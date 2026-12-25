/* /product/forecast-evaluation/ : forecast skill map. Regions tested by published verification studies, and their findings.
   Data: atlas.json (cases/publish_skill_atlas.py). No libraries (CSP: script-src 'self').
   No score is computed or drawn: colour shows the type of region only. */
(function () {
  "use strict";
  var LANG = document.documentElement.lang === "en" ? "en" : "id";
  var BASE = "/product/skill-map/";
  var NS = "http://www.w3.org/2000/svg";
  var T = {
    id: {
      err: "Data peta tidak dapat dimuat.", place: "Tempat", here: "Temuan yang mencakup tempat ini, dari wilayah terkecil",
      none: "Tidak ada temuan untuk skala waktu ini di tempat ini.", approx: "batas perkiraan", ctx: "latar, bukan keandalan regional",
      vs: "dibandingkan dengan", ts: "Skala waktu", lead: "Lead", variable: "Variabel", metric: "Ukuran", value: "Nilai",
      result: "Hasil menurut penulis", notes: "Catatan pembaca",
      unchk: "Belum diperiksa oleh orang", readFrom: "Dibaca dari", chooseReg: "— pilih wilayah —",
      nFind: function (n) { return n + " temuan"; },
      counts: function (c) { return c.findings + " temuan dari " + c.studies + " studi pada " + c.regions_used + " wilayah. " + c.full_text + " dibaca melampaui abstrak (oleh agen AI); " + c.checked_by_person + " sudah diperiksa oleh orang."; },
      enOnly: "Teks temuan dalam bahasa Inggris.", trNote: "Teks temuan diterjemahkan dari bahasa Inggris oleh AI dan belum diperiksa oleh orang; makalah aslinya yang berlaku.", view: "Tampilan", viewAll: "Seluruh area", viewId: "Indonesia",
      tropics: "Tropis", global: "Global atau ekstratropis",
      cols: ["ID", "Wilayah", "Produk", "Skala waktu", "Diverifikasi", "Dibandingkan dengan", "Putusan", "Temuan", "Studi", "Jenis", "Dibaca dari"],
      met: {
        acc: ["Korelasi anomali (ACC, TCC)", "korelasi anomali prakiraan dan pengamatan; 1 sempurna, 0 tanpa keandalan"],
        pcc: ["Korelasi pola", "kemiripan pola spasial; 1 sempurna"], corr: ["Korelasi", "seberapa seiring prakiraan dan pengamatan naik-turun; 1 sempurna, 0 tidak ada hubungan"],
        r2: ["Varians terjelaskan (R²)", "bagian variasi yang dijelaskan; 100% sempurna"],
        rmse: ["RMSE", "galat akar kuadrat rata-rata, dalam satuan variabel; makin kecil makin baik"], mae: ["MAE", "galat mutlak rata-rata, dalam satuan variabel; makin kecil makin baik"],
        mape: ["MAPE", "galat mutlak rata-rata dalam persen; makin kecil makin baik"], me: ["Galat rata-rata", "selisih rata-rata prakiraan dan pengamatan; 0 tanpa bias"],
        bias: ["Bias", "prakiraan rata-rata terlalu basah (+) atau terlalu kering (−); 0 tanpa bias"],
        msss: ["MSSS", "skor keandalan galat kuadrat terhadap klimatologi; di atas 0 lebih baik dari klimatologi"], rmsess: ["Skor keandalan RMSE", "di atas 0 lebih baik dari klimatologi"],
        maess: ["Skor keandalan MAE", "di atas 0 lebih baik dari klimatologi"],
        crps: ["CRPS", "galat prakiraan probabilistik, dalam satuan variabel; makin kecil makin baik"], crpss: ["CRPSS", "di atas 0 lebih baik dari acuan"],
        bs: ["Skor Brier", "galat peluang suatu kejadian; 0 sempurna, makin kecil makin baik"], bss: ["Skor keandalan Brier", "di atas 0 lebih baik dari acuan"],
        rps: ["RPS", "galat peluang beberapa kategori; makin kecil makin baik"], rpss: ["RPSS", "di atas 0 lebih baik dari klimatologi"],
        rocss: ["Skor keandalan ROC", "kemampuan membedakan kejadian dari bukan kejadian; di atas 0 lebih baik dari tebakan"],
        reliability: ["Reliabilitas", "apakah peluang yang diprakirakan sesuai dengan frekuensi kejadian"],
        pc: ["Proporsi benar", "bagian prakiraan ya/tidak yang benar; tanpa pembanding tidak menunjukkan keandalan"], pod: ["Peluang deteksi (POD)", "bagian kejadian yang terprakirakan; 1 sempurna"],
        far: ["Rasio alarm palsu (FAR)", "bagian prakiraan hujan yang tidak terjadi; makin kecil makin baik"], fbi: ["Bias frekuensi (FBI)", "berapa kali lebih sering hujan diprakirakan daripada terjadi; 1 tanpa bias"],
        csi: ["Indeks keberhasilan kritis (CSI, TS)", "kecocokan kejadian yang diprakirakan dan terjadi; 1 sempurna"], seeps: ["SEEPS", "skor kategori hujan yang adil terhadap iklim setempat; makin kecil makin baik"],
        categorical: ["Skor kategori (tidak dirinci)", ""], fss: ["Fractions skill score (FSS)", "kecocokan pola hujan pada suatu skala; 1 sempurna"],
        other: ["Ukuran lain", "misalnya fase diurnal, waktu awal, nilai peringatan"], unstated: ["Tidak disebutkan", "studi atau bagian yang dibaca tidak menyebut skornya"]
      },
      fam: { correlation: "Korelasi", error: "Galat (dalam satuan variabel)", error_skill: "Skor keandalan galat (terhadap acuan)", probabilistic: "Probabilistik", categorical: "Kategori (hujan atau tidak, ambang)", spatial: "Spasial", other: "Lainnya atau tidak disebutkan" },
      mCols: ["Skor", "Harian sampai 15 hari", "Submusiman", "Musiman", "Studi", "Nilai"], mPick: "Pilih skor",
      mValue: "Nilai", mNoVal: "angka tidak diberikan", mScale: "Pada skala 0–1", mStudy: "Studi", mProd: "Produk", mRegion: "Wilayah", mTs: "Skala waktu",
      mUsedBy: function (n, k) { return n + " temuan dari " + k + " studi memakai skor ini."; }, mOwn: "Evaluasi standar kami sendiri juga memakai skor ini: lihat kisi di bawah.",
      mClose: "Tutup", refFind: "Temuan", refMet: "Skor", refRegions: "Wilayah",
      execMapAria: "Peta putusan per wilayah untuk skala waktu yang dipilih", viewSea: "Asia Tenggara dan India", widerOnly: "hanya dari studi area yang lebih luas",
      groupName: { indonesia: "Indonesia", southeast_asia: "Asia Tenggara", south_asia: "Asia Selatan" }, vName: { useful: "Berguna", limited: "Terbatas", not_useful: "Tidak berguna", compare: "Hanya perbandingan", none: "Belum ada bukti" },
      gName: { strong: "Bukti kuat", moderate: "Bukti sedang", weak: "Bukti lemah", none: "" },
      evFacts: function (e) { return e.studies + " studi, " + e.peer + " bertelaah, " + e.obs + " terhadap penakar atau data gabungan" + (e.newest ? ", terbaru " + e.newest : ""); },
      parts: function (n) { return "+" + n + " pada bagian wilayah"; }, sumNote: "Ringkasan di atas hanya menghitung temuan pada wilayah ini dan area Indonesia atau Benua Maritim yang mencakupnya, tanpa perbandingan antarproduk. Di sini juga tampil studi tropis dan global sebagai latar serta perbandingan antarproduk, sehingga jumlahnya bisa lebih besar.", region: "Wilayah", noUse: "Belum ada cara pakai yang terbukti",
      beats: "lebih baik daripada klimatologi", atLead: "pada lead", starts: "untuk bulan awal", inAll: "di semua bulan", useful: "andal sampai", open: "Buka bukti",
      tsLabel: { short: ["Harian sampai 15 hari", "prakiraan cuaca, beberapa jam sampai dua minggu"], subseasonal: ["Submusiman", "minggu 1 sampai 6"], seasonal: ["Musiman", "beberapa bulan ke depan"] },
      nOwn: function (n) { return n + " kisi Klimatikal"; }, pickTs: "Mulai dengan memilih skala waktu.", allVars: "Semua variabel", startOver: "Mulai lagi",
      wider: "area lebih luas, latar", evidence: "Bukti", evid: function (n, k, o) { return n + " temuan dari " + k + " studi" + (o ? ", ditambah " + o + " kisi evaluasi Klimatikal" : ""); },
      noneStated: "tidak disebutkan", upTo: "andal sampai", bestLead: "Lead terbaik", bestMonths: "Bulan terbaik", better: "Bekerja lebih baik", weaker: "Lebih lemah atau tidak terbukti",
      glance: "Sekilas", glanceNote: "Setiap butir menunjuk ke studinya [n] atau ke evaluasi kami [K]. Butir dari studi yang berbeda tidak digabung atau diberi peringkat.",
      cases: "Kasus: temuan di baliknya", onlyOwn: "Belum ada studi terbit di daftar ini untuk pilihan ini; hanya evaluasi kami sendiri.", condRow: "Kondisi",
      cond: { near_equator: "dekat ekuator", tropics: "daerah tropis", boreal_summer: "musim panas boreal (Mei–Okt)", boreal_winter: "musim dingin boreal (Nov–Apr)", dry_season: "musim kemarau", wet_season: "musim hujan", season_transition: "peralihan musim", enso_affected: "periode yang dipengaruhi ENSO", mjo_active: "saat konveksi MJO aktif di atas Benua Maritim", mjo_onset: "awal kejadian MJO", light_rain: "hujan ringan", moderate_rain: "hujan sedang", heavy_rain: "hujan lebat", frequent_rain: "tempat yang sering hujan", area_mean: "rata-rata wilayah", grid_point: "titik grid tunggal", local_scale: "skala lokal (kabupaten)", high_elevation: "dataran tinggi (di atas 500 m)", windward_slopes: "lereng menghadap angin", diurnal_timing: "waktu hujan dalam sehari", bias_corrected: "setelah koreksi bias", uncorrected: "tanpa koreksi bias", convection_permitting: "resolusi konveksi eksplisit", monsoonal_type: "stasiun tipe monsunal" },
      std: "Ringkasan standar", sVar: "Diverifikasi", sScore: "Jenis skor", sBase: "Dibandingkan dengan", sVerdict: "Putusan penulis",
      sLeads: "Lead yang diuji", sSkillTo: "Andal sampai", sMonths: "Bulan", notStated: "tidak disebutkan", allYear: "sepanjang tahun",
      mTested: "diuji", mSkill: "andal menurut penulis",
      mon: ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"],
      unit: { hour: "jam", day: "hari", week: "minggu", month: "bulan" }, from: "mulai",
      var: { rain_6h: "hujan 6 jam", rain_day: "hujan harian", rain_week: "hujan mingguan", rain_month: "hujan bulanan", rain_season: "hujan musiman", rain_event: "total hujan per kejadian", rain_diurnal: "siklus harian hujan (waktu)", rain_10day: "hujan dasarian (10 hari)", water_balance: "neraca air (hujan dikurangi evaporasi)", solar_radiation: "radiasi matahari", several: "beberapa variabel", other: "ukuran hujan lain" },
      score: { correlation: "korelasi", error: "galat atau skor galat", categorical: "kategori (hujan/tidak)", probabilistic: "probabilistik", spatial: "pola spasial", bias: "bias", other: "lainnya" },
      base: { climatology: "klimatologi", persistence: "persistensi", other_models: "model lain", uncorrected_model: "model tanpa koreksi", other_method: "metode koreksi lain", none: "tidak ada prakiraan pembanding" },
      verdict: { better: "lebih baik", similar: "setara", worse: "lebih buruk", mixed: "beragam", skilful: "andal", limited: "terbatas", not_skilful: "tidak andal", unclear: "tidak dapat dinilai (tanpa pembanding)" },
      own: "Evaluasi standar Klimatikal", ownLead: "Lead", ownRow: { start_month: "Bulan awal", season: "Musim" },
      season: { all: "semua bulan", wet: "hujan (Des–Mar)", dry: "kemarau (Jun–Sep)", DJF: "Des–Feb", MAM: "Mar–Mei", JJA: "Jun–Agu", SON: "Sep–Nov" },
      vsClim: "terhadap klimatologi", period: "Periode", reference: "Data pembanding", range: "Rentang", caveats: "Keterbatasan",
      clearAt: "Seluruh rentang di atas 0 pada", nowhere: "tidak ada sel dengan seluruh rentang di atas 0", years: "tahun", periods: "dasarian",
      hit: "tingkat ketepatan", corr: "korelasi", acc: "korelasi anomali", bias: "bias", bss50: "BSS untuk 50 mm atau lebih", spread: "rasio sebaran terhadap galat", tapCell: "Arahkan atau ketuk sel untuk melihat angkanya.",
      to: "sampai",
      mapAria: "Peta wilayah yang diuji oleh studi verifikasi prakiraan hujan",
      tsName: { "short-range": "jangka pendek", "short- to medium-range": "jangka pendek sampai menengah", "medium-range": "jangka menengah", "subseasonal": "submusiman", "seasonal": "musiman", "short-range to seasonal": "jangka pendek sampai musiman" },
      status: { "peer-reviewed": "jurnal bertelaah", "conference": "makalah konferensi", "preprint": "pracetak, belum ditelaah", "conference slides": "slide konferensi", "agency report": "laporan lembaga", "thesis": "skripsi atau tesis" },
      read: { "full text": "teks lengkap", "abstract": "abstrak saja", "slides (full text)": "slide (seluruhnya)", "newsletter page (full)": "halaman buletin (seluruhnya)" }
    },
    en: {
      err: "Could not load the map data.", place: "Place", here: "Findings that cover this place, smallest region first",
      none: "No findings for this timescale at this place.", approx: "approximate boundary", ctx: "background, not regional skill",
      vs: "compared with", ts: "Timescale", lead: "Lead", variable: "Variable", metric: "Measure", value: "Value",
      result: "Result as the authors state it", notes: "Reader's notes",
      unchk: "Not checked by a person", readFrom: "Read from", chooseReg: "— choose a region —",
      nFind: function (n) { return n + (n === 1 ? " finding" : " findings"); },
      counts: function (c) { return c.findings + " findings from " + c.studies + " studies over " + c.regions_used + " regions. " + c.full_text + " read beyond the abstract (by an AI agent); " + c.checked_by_person + " checked by a person."; },
      enOnly: "", trNote: "", view: "View", viewAll: "Whole area", viewId: "Indonesia",
      tropics: "Tropics", global: "Global or extratropical",
      cols: ["ID", "Region", "Product", "Timescale", "Verified", "Compared with", "Verdict", "Finding", "Study", "Type", "Read from"],
      met: {
        acc: ["Anomaly correlation (ACC, TCC)", "correlation of forecast and observed anomalies; 1 is perfect, 0 no skill"],
        pcc: ["Pattern correlation", "how alike the spatial patterns are; 1 is perfect"], corr: ["Correlation", "how well forecast and observation rise and fall together; 1 is perfect, 0 no relation"],
        r2: ["Explained variance (R²)", "share of the variation explained; 100% is perfect"],
        rmse: ["RMSE", "root mean square error, in the variable's units; lower is better"], mae: ["MAE", "mean absolute error, in the variable's units; lower is better"],
        mape: ["MAPE", "mean absolute percentage error; lower is better"], me: ["Mean error", "average forecast minus observation; 0 is unbiased"],
        bias: ["Bias", "forecast too wet (+) or too dry (−) on average; 0 is unbiased"],
        msss: ["MSSS", "mean square skill score against climatology; above 0 beats climatology"], rmsess: ["RMSE skill score", "above 0 beats climatology"],
        maess: ["MAE skill score", "above 0 beats climatology"],
        crps: ["CRPS", "error of a probabilistic forecast, in the variable's units; lower is better"], crpss: ["CRPSS", "above 0 beats the reference"],
        bs: ["Brier score", "error of the forecast probability of an event; 0 is perfect, lower is better"], bss: ["Brier skill score", "above 0 beats the reference"],
        rps: ["RPS", "error of probabilities over several categories; lower is better"], rpss: ["RPSS", "above 0 beats climatology"],
        rocss: ["ROC skill score", "how well events are told apart from non-events; above 0 beats guessing"],
        reliability: ["Reliability", "whether forecast probabilities match how often events happen"],
        pc: ["Proportion correct", "share of yes/no forecasts that were right; without a baseline it does not show skill"], pod: ["Probability of detection (POD)", "share of events that were forecast; 1 is perfect"],
        far: ["False alarm ratio (FAR)", "share of rain forecasts that did not happen; lower is better"], fbi: ["Frequency bias (FBI)", "how many times more often rain was forecast than seen; 1 is unbiased"],
        csi: ["Critical success index (CSI, TS)", "overlap of forecast and observed events; 1 is perfect"], seeps: ["SEEPS", "rain category score that is fair to the local climate; lower is better"],
        categorical: ["Categorical scores (not specified)", ""], fss: ["Fractions skill score (FSS)", "match of rain patterns at a given scale; 1 is perfect"],
        other: ["Other measure", "for example diurnal phase, onset timing, warning value"], unstated: ["Not stated", "the study, or the part read, does not name its score"]
      },
      fam: { correlation: "Correlation", error: "Error (in the variable's units)", error_skill: "Error skill scores (against a reference)", probabilistic: "Probabilistic", categorical: "Categorical (rain or not, thresholds)", spatial: "Spatial", other: "Other or not stated" },
      mCols: ["Score", "Daily to 15 days", "Sub-seasonal", "Seasonal", "Studies", "Values"], mPick: "Choose a score",
      mValue: "Value", mNoVal: "no number given", mScale: "On a 0–1 scale", mStudy: "Study", mProd: "Product", mRegion: "Region", mTs: "Timescale",
      mUsedBy: function (n, k) { return n + (n === 1 ? " finding" : " findings") + " from " + k + (k === 1 ? " study" : " studies") + " use this score."; }, mOwn: "Our own standard evaluation also uses this score: see the grids below.",
      mClose: "Close", refFind: "Findings", refMet: "Scores", refRegions: "Regions",
      execMapAria: "Map of the verdict per region for the chosen timescale", viewSea: "Southeast Asia and India", widerOnly: "from wider-area studies only",
      groupName: { indonesia: "Indonesia", southeast_asia: "Southeast Asia", south_asia: "South Asia" }, vName: { useful: "Useful", limited: "Limited", not_useful: "Not useful", compare: "Only comparisons", none: "No evidence yet" },
      gName: { strong: "Strong evidence", moderate: "Moderate evidence", weak: "Weak evidence", none: "" },
      evFacts: function (e) { return e.studies + (e.studies === 1 ? " study, " : " studies, ") + e.peer + " peer-reviewed, " + e.obs + " against gauges or merged data" + (e.newest ? ", newest " + e.newest : ""); },
      parts: function (n) { return "+" + n + " on parts of the region"; }, sumNote: "The summary above counts only findings on this region and on Indonesian or Maritime Continent areas that contain it, and leaves out comparisons between products. Here, tropical and global studies also show as background, and comparisons are listed, so the counts can be larger.", region: "Region", noUse: "No use shown yet",
      beats: "beats climatology", atLead: "at lead", starts: "for starts in", inAll: "in all months", useful: "useful up to", open: "Open the evidence",
      tsLabel: { short: ["Daily to 15 days", "weather forecasts, hours to two weeks ahead"], subseasonal: ["Sub-seasonal", "weeks 1 to 6"], seasonal: ["Seasonal", "months ahead"] },
      nOwn: function (n) { return n + (n === 1 ? " Klimatikal grid" : " Klimatikal grids"); }, pickTs: "Start by choosing a timescale.", allVars: "All variables", startOver: "Start over",
      wider: "wider area, background", evidence: "Evidence", evid: function (n, k, o) { return n + (n === 1 ? " finding" : " findings") + " from " + k + (k === 1 ? " study" : " studies") + (o ? ", plus " + o + " Klimatikal evaluation grid" + (o === 1 ? "" : "s") : ""); },
      noneStated: "none stated", upTo: "useful up to", bestLead: "Best lead time", bestMonths: "Best months", better: "Works better", weaker: "Weaker or not shown",
      glance: "At a glance", glanceNote: "Each item points to its study [n] or to our own evaluation [K]. Items from different studies are not combined or ranked.",
      cases: "Cases: the findings behind this", onlyOwn: "No published study in this list covers this choice yet; only our own evaluation.", condRow: "Conditions",
      cond: { near_equator: "near the Equator", tropics: "the tropics", boreal_summer: "boreal summer (May–Oct)", boreal_winter: "boreal winter (Nov–Apr)", dry_season: "dry season", wet_season: "wet season", season_transition: "season transitions", enso_affected: "ENSO-affected periods", mjo_active: "when MJO convection is over the Maritime Continent", mjo_onset: "MJO onset", light_rain: "light rain", moderate_rain: "moderate rain", heavy_rain: "heavy rain", frequent_rain: "places where rain is frequent", area_mean: "area averages", grid_point: "single grid points", local_scale: "local (district) scale", high_elevation: "high ground (above 500 m)", windward_slopes: "windward slopes", diurnal_timing: "time of day of rain", bias_corrected: "after bias correction", uncorrected: "without bias correction", convection_permitting: "convection-permitting resolution", monsoonal_type: "monsoonal-type stations" },
      std: "Standard summary", sVar: "Verified", sScore: "Score type", sBase: "Compared with", sVerdict: "Authors' verdict",
      sLeads: "Leads tested", sSkillTo: "Useful up to", sMonths: "Months", notStated: "not stated", allYear: "all year",
      mTested: "tested", mSkill: "skill found by the authors",
      mon: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
      unit: { hour: "hour", day: "day", week: "week", month: "month" }, from: "from",
      var: { rain_6h: "6-hour rainfall", rain_day: "daily rainfall", rain_week: "weekly rainfall", rain_month: "monthly rainfall", rain_season: "seasonal rainfall", rain_event: "storm or event rain total", rain_diurnal: "daily cycle of rain (timing)", rain_10day: "ten-day rainfall", water_balance: "water balance (rain minus evaporation)", solar_radiation: "solar radiation", several: "several variables", other: "other rainfall measure" },
      score: { correlation: "correlation", error: "error or error skill", categorical: "categories (rain or not)", probabilistic: "probabilistic", spatial: "spatial pattern", bias: "bias", other: "other" },
      base: { climatology: "climatology", persistence: "persistence", other_models: "other models", uncorrected_model: "the uncorrected model", other_method: "another correction method", none: "no reference forecast" },
      verdict: { better: "better", similar: "similar", worse: "worse", mixed: "mixed", skilful: "skilful", limited: "limited", not_skilful: "not skilful", unclear: "cannot be judged (no baseline)" },
      own: "Klimatikal standard evaluation", ownLead: "Lead", ownRow: { start_month: "Start month", season: "Season" },
      season: { all: "all months", wet: "wet (Dec–Mar)", dry: "dry (Jun–Sep)", DJF: "Dec–Feb", MAM: "Mar–May", JJA: "Jun–Aug", SON: "Sep–Nov" },
      vsClim: "against climatology", period: "Period", reference: "Reference data", range: "Range", caveats: "Limits",
      clearAt: "Whole range above 0 at", nowhere: "no cell has its whole range above 0", years: "years", periods: "ten-day periods",
      hit: "hit rate", corr: "correlation", acc: "anomaly correlation", bias: "bias", bss50: "BSS for 50 mm or more", spread: "spread-to-error ratio", tapCell: "Point at or tap a cell to read its numbers.",
      to: "to",
      mapAria: "Map of regions tested by rainfall forecast verification studies",
      tsName: {}, status: {}, read: {}
    }
  }[LANG];
  var tr = function (dict, k) { return dict[k] || k; };
  // Indonesian text of a finding field or region, falling back to English when the data has none.
  function tx(f, k) { return LANG === "id" && f.id && f.id[k] ? f.id[k] : f[k]; }
  function lab(r) { return LANG === "id" && r.label_id ? r.label_id : r.label; }
  function ot(o, k) { return LANG === "id" && o.id_text && o.id_text[k] ? o.id_text[k] : o[k]; }
  function num(v, d) { var t = v.toFixed(d == null ? 2 : d); return LANG === "id" ? t.replace(".", ",") : t; }
  function unitName(u, n) { var w = T.unit[u] || u; return LANG === "en" && n !== 1 ? w + "s" : w; }
  function fmtLead(u, a, b) {
    if (!u) return "";
    if (a == null && b == null) return "";
    if (b == null) return T.from + " " + unitName(u, 1) + " " + a;
    if (a === b) return unitName(u, 1) + " " + a;
    return unitName(u, 2) + " " + a + "–" + b;
  }
  function fmtMonths(ms) {
    if (!ms.length) return "";
    if (ms.length === 12) return T.allYear;
    var runs = [], start = ms[0], prev = ms[0];
    for (var i = 1; i <= ms.length; i++) {
      var m = ms[i];
      if (m === prev % 12 + 1) { prev = m; continue; }
      runs.push(start === prev ? T.mon[start - 1] : T.mon[start - 1] + "–" + T.mon[prev - 1]);
      start = prev = m;
    }
    return runs.join(", ");
  }

  /* ---------- small DOM helpers ---------- */
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) { if (k === "text") e.textContent = attrs[k]; else e.setAttribute(k, attrs[k]); }
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function sv(tag, attrs) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  /* ---------- geometry ---------- */
  var D, X0, Y1, K = 1000 / 110;   // set from bbox
  function px(lon) { return ((lon - X0) * K).toFixed(1); }
  function py(lat) { return ((Y1 - lat) * K).toFixed(1); }
  function ringPath(ring) {
    var s = "";
    for (var i = 0; i < ring.length; i++) s += (i ? "L" : "M") + px(ring[i][0]) + " " + py(ring[i][1]);
    return s + "Z";
  }
  function ringArea(ring) {
    var a = 0;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
    return Math.abs(a / 2);
  }
  function inRing(x, y, ring) {
    var c = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  function inShape(x, y, shape) {
    for (var p = 0; p < shape.length; p++) {
      if (!inRing(x, y, shape[p][0])) continue;
      var hole = false;
      for (var h = 1; h < shape[p].length; h++) if (inRing(x, y, shape[p][h])) { hole = true; break; }
      if (!hole) return true;
    }
    return false;
  }

  /* ---------- state ---------- */
  var svg, gReg;
  var VIEWS = { all: null, id: [92, 9, 144, -13], sea: [66, 35, 142, -12] };      // lon0, lat1, lon1, lat0

  /* ---------- cards ---------- */
  function card(f) {
    var dl = el("dl");
    [[T.ts, tr(T.tsName, f.timescale)], [T.lead, tx(f, "lead")], [T.variable, tx(f, "variable")], [T.metric, tx(f, "metric")],
     [T.value, tx(f, "value")], [T.period, tx(f, "period")], [T.reference, tx(f, "reference")], [T.result, tx(f, "result")]].forEach(function (r) {
      if (!r[1]) return;
      dl.appendChild(el("dt", { text: r[0] })); dl.appendChild(el("dd", { text: r[1] }));
    });
    var head = el("p", { "class": "prod" }, [el("b", { text: tx(f, "product") })]);
    if (f.comparator) head.appendChild(el("span", { "class": "vs", text: " " + T.vs + " " + tx(f, "comparator") }));
    var cite = el("p", { "class": "study" }, [refLink(f.ref), " " + f.authors + " (" + f.year + "). " + f.title + ". " + f.venue + ". "]);
    if (f.doi) {
      var href = /^https?:/.test(f.doi) ? f.doi : "https://doi.org/" + f.doi;
      cite.appendChild(el("a", { href: href, rel: "noopener", target: "_blank", text: f.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//, "") }));
    }
    var tags = el("p", { "class": "tags" }, [
      el("span", { "class": "tag st-" + f.status.replace(/\W+/g, "-"), text: tr(T.status, f.status) }),
      el("span", { "class": "tag", text: T.readFrom + ": " + tr(T.read, f.read_from) }),
      f.checked === "yes" ? null : el("span", { "class": "tag unchk", text: T.unchk }),
      el("span", { "class": "tag id", text: f.finding_id })
    ]);
    var kids = [head, el("p", { "class": "find", text: tx(f, "finding") }), dl, stdBlock(f), cite, tags];
    if (f.notes) kids.push(el("details", null, [el("summary", { text: T.notes }), el("p", { text: tx(f, "notes") })]));
    return el("article", { "class": "fcard" }, kids);
  }

  function metName(m) { return (T.met[m] || [m])[0]; }
  function refLink(n) { return n ? el("a", { "class": "ref", href: "#ref-" + n, text: "[" + n + "]" }) : ""; }
  function ctxT(c) {
    if (LANG !== "id" || !c) return c;
    var w = { "weeks": "minggu", "week": "minggu", "days": "hari", "day": "hari", "leads": "lead", "lead": "lead", "summer": "musim panas boreal",
      "winter": "musim dingin boreal", "both seasons": "kedua musim", "zone mean": "rata-rata zona", "grid point": "titik grid", "before": "sebelum",
      "after correction": "setelah koreksi", "after": "sesudah", "raw": "mentah", "abstract": "abstrak", "body": "isi", "most regions": "sebagian besar wilayah",
      "rainy season": "musim hujan" };
    return c.replace(/both seasons|zone mean|grid point|after correction|most regions|rainy season|weeks|week|days|day|leads|lead|summer|winter|before|after|raw|abstract|body/g, function (k) { return w[k]; });
  }
  function valText(v) {
    var t = v.text.replace("..", "–");
    if (LANG === "id") t = t.replace(/(\d)\.(\d)/g, "$1,$2");
    return t;
  }

  /* ---------- scores across studies ---------- */
  var FAMS = ["correlation", "error", "error_skill", "probabilistic", "categorical", "spatial", "other"];
  function usesOf(m) {
    return D.findings.filter(function (f) { return f.std && f.std.metrics.indexOf(m) >= 0; });
  }
  function drawMetrics() {
    var box = document.getElementById("metrics");
    if (!box) return;
    var t = el("table", { "class": "mettable" });
    t.appendChild(el("thead", null, [el("tr", null, T.mCols.map(function (c) { return el("th", { scope: "col", text: c }); }))]));
    var tb = el("tbody");
    FAMS.forEach(function (fam) {
      var ms = Object.keys(D.metrics).filter(function (m) { return D.metrics[m].family === fam && usesOf(m).length; });
      if (!ms.length) return;
      tb.appendChild(el("tr", { "class": "famrow" }, [el("th", { scope: "colgroup", colspan: "6", text: T.fam[fam] })]));
      ms.sort(function (a, b) { return usesOf(b).length - usesOf(a).length; }).forEach(function (m) {
        var fs = usesOf(m);
        var cnt = function (g) { var n = fs.filter(function (f) { return f.groups.indexOf(g) >= 0; }).length; return n ? String(n) : "·"; };
        var nst = {}; fs.forEach(function (f) { nst[f.study_id] = 1; });
        var nv = fs.reduce(function (a, f) { return a + f.std.values.filter(function (v) { return v.metric === m; }).length; }, 0);
        var b = el("button", { type: "button", "class": "metbtn", "data-m": m, "aria-pressed": "false", text: metName(m) });
        b.addEventListener("click", function () { showMetric(m); });
        tb.appendChild(el("tr", null, [el("th", { scope: "row" }, [b]), el("td", { text: cnt("short") }), el("td", { text: cnt("subseasonal") }),
          el("td", { text: cnt("seasonal") }), el("td", { text: String(Object.keys(nst).length) }), el("td", { text: nv ? String(nv) : "·" })]));
      });
    });
    t.appendChild(tb);
    box.textContent = "";
    box.appendChild(t);
    showMetric("corr");
  }

  function scaleBar(v, lo0) {
    var w = 150, h = 14, x = function (u) { return ((u - lo0) / (1 - lo0)) * (w - 8) + 4; };
    var svgEl = sv("svg", { width: w, height: h, viewBox: "0 0 " + w + " " + h, "class": "bar", "aria-hidden": "true" });
    svgEl.appendChild(sv("line", { x1: 4, x2: w - 4, y1: h / 2, y2: h / 2, "class": "axis" }));
    if (lo0 < 0) svgEl.appendChild(sv("line", { x1: x(0), x2: x(0), y1: 2, y2: h - 2, "class": "zero" }));
    var k = v.pct ? 0.01 : 1, a = Math.max(lo0, Math.min(1, v.lo * k)), b = Math.max(lo0, Math.min(1, v.hi * k));
    if (v.op === "<" || v.op === "<=") a = lo0 < 0 ? 0 : lo0;
    if (v.op === ">" || v.op === ">=") b = 1;
    if (b > a) svgEl.appendChild(sv("line", { x1: x(a), x2: x(b), y1: h / 2, y2: h / 2, "class": "rng" + (v.op ? " open" : "") }));
    if (!v.op || v.op === "~") svgEl.appendChild(sv("circle", { cx: x((a + b) / 2), cy: h / 2, r: 3.5, "class": "dot" }));
    return svgEl;
  }

  function showMetric(m) {
    Array.prototype.forEach.call(document.querySelectorAll(".metbtn"), function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-m") === m ? "true" : "false"); });
    var box = document.getElementById("metric-detail");
    box.textContent = "";
    var fs = usesOf(m), info = T.met[m] || [m, ""], unit = D.metrics[m] && D.metrics[m].unit;
    var nst = {}; fs.forEach(function (f) { nst[f.study_id] = 1; });
    var kids = [el("h3", { text: info[0] }), el("p", { "class": "note", text: (info[1] ? info[1] + ". " : "") + T.mUsedBy(fs.length, Object.keys(nst).length) })];
    if (m === "rpss" || m === "maess") kids.push(el("p", { "class": "note" }, [el("a", { href: "#h-own", text: T.mOwn })]));
    var rows = [];
    fs.forEach(function (f) {
      var vs = f.std.values.filter(function (v) { return v.metric === m; });
      (vs.length ? vs : [null]).forEach(function (v) { rows.push([f, v]); });
    });
    var allv = rows.filter(function (r) { return r[1]; }).map(function (r) { return r[1].lo * (r[1].pct ? 0.01 : 1); });
    var lo0 = allv.some(function (x) { return x < 0; }) ? -1 : 0;
    var cols = [T.mValue].concat(unit ? [T.mScale] : []).concat([T.mProd, T.mRegion, T.mTs, T.sBase, T.sVerdict, T.mStudy]);
    var t = el("table", { "class": "metdetail" }, [el("thead", null, [el("tr", null, cols.map(function (c) { return el("th", { scope: "col", text: c }); }))])]);
    var tb = el("tbody");
    rows.forEach(function (r) {
      var f = r[0], v = r[1];
      var cells = [el("td", { "class": "val" }, v ? [el("b", { text: valText(v) }), v.ctx ? el("span", { "class": "ctx", text: " " + ctxT(v.ctx) }) : null] : [el("span", { "class": "ctx", text: T.mNoVal })])];
      if (unit) cells.push(el("td", null, [v ? scaleBar(v, lo0) : null]));
      var lead = fmtLead(f.std.lead.unit, f.std.lead.from, f.std.lead.to);
      cells = cells.concat([el("td", { text: tx(f, "product") }),
        el("td", { text: f.regions.map(function (rid) { return lab(D.regions[rid]); }).join("; ") }),
        el("td", { text: tr(T.tsName, f.timescale) + (lead ? ", " + lead : "") }),
        el("td", { text: tr(T.base, f.std.baseline) }),
        el("td", { "class": "vd vd-" + f.std.verdict, text: tr(T.verdict, f.std.verdict) }),
        el("td", null, [refLink(f.ref), " " + f.authors.split(",")[0] + " (" + f.year + ")"])]);
      tb.appendChild(el("tr", null, cells));
    });
    t.appendChild(tb);
    kids.push(el("div", { "class": "tablewrap metwrap" }, [t]));
    kids.forEach(function (k) { box.appendChild(k); });
  }

  /* ---------- studies cited ---------- */
  function drawRefs() {
    var ol = document.getElementById("refs");
    if (!ol || !D.studies) return;
    D.studies.forEach(function (st) {
      var li = el("li", { id: "ref-" + st.n, value: String(st.n) }, [st.authors + " (" + st.year + "). ", el("i", { text: st.title }), ". " + st.venue + ". "]);
      if (st.doi) {
        var href = /^https?:/.test(st.doi) ? st.doi : "https://doi.org/" + st.doi;
        li.appendChild(el("a", { href: href, rel: "noopener", target: "_blank", text: st.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//, "") }));
      }
      var fs = D.findings.filter(function (f) { return f.study_id === st.study_id; });
      var mets = {}; fs.forEach(function (f) { f.std.metrics.forEach(function (m) { if (m !== "other" && m !== "unstated") mets[m] = 1; }); });
      li.appendChild(el("p", { "class": "tags" }, [
        el("span", { "class": "tag st-" + st.status.replace(/\W+/g, "-"), text: tr(T.status, st.status) }),
        el("span", { "class": "tag", text: T.readFrom + ": " + st.read_from.map(function (r) { return tr(T.read, r); }).join(", ") })]));
      li.appendChild(el("p", { "class": "refmeta", text: T.refRegions + ": " + st.regions.map(function (r) { return lab(D.regions[r]); }).join("; ") +
        (Object.keys(mets).length ? " · " + T.refMet + ": " + Object.keys(mets).map(metName).join(", ") : "") + " · " + T.refFind + ": " + st.findings.join(", ") }));
      ol.appendChild(li);
    });
  }

  function stdBlock(f) {
    var s = f.std;
    if (!s) return null;
    var dl = el("dl");
    var lead = fmtLead(s.lead.unit, s.lead.from, s.lead.to);
    var skillTo = s.lead.skill_to == null ? "" : unitName(s.lead.unit, 1) + " " + s.lead.skill_to;
    [[T.sVar, tr(T.var, s.var)], [T.sScore, s.scores.map(function (x) { return tr(T.score, x); }).join(", ")],
     [T.sBase, tr(T.base, s.baseline)], [T.sVerdict, tr(T.verdict, s.verdict)],
     [T.sLeads, lead || T.notStated], [T.sSkillTo, skillTo || T.notStated],
     [T.refMet, (s.metrics || []).map(function (m) { return metName(m); }).join(", ")],
     [T.condRow, (s.conditions || []).map(function (c) { return (c.sign === "+" ? "+ " : "− ") + tr(T.cond, c.tag); }).join("; ")]].forEach(function (r) {
      if (!r[1]) return;
      dl.appendChild(el("dt", { text: r[0] }));
      dl.appendChild(el("dd", { "class": r[0] === T.sVerdict ? "vd vd-" + s.verdict : null, text: r[1] }));
    });
    dl.appendChild(el("dt", { text: T.sMonths }));
    dl.appendChild(el("dd", null, [monthStrip(s.months_tested, s.skill_months)]));
    return el("div", { "class": "std" }, [el("p", { "class": "std-h", text: T.std }), dl]);
  }

  function monthStrip(tested, skill) {
    if (!tested.length) return document.createTextNode(T.notStated);
    var wrap = el("span", { "class": "mstrip" });
    var label = T.mTested + ": " + fmtMonths(tested) + (skill.length ? "; " + T.mSkill + ": " + fmtMonths(skill) : "");
    wrap.setAttribute("title", label);
    wrap.setAttribute("aria-label", label);
    for (var m = 1; m <= 12; m++) {
      var c = "m" + (tested.indexOf(m) >= 0 ? " t" : "") + (skill.indexOf(m) >= 0 ? " s" : "");
      wrap.appendChild(el("i", { "class": c, text: T.mon[m - 1].charAt(0) }));
    }
    wrap.appendChild(el("span", { "class": "mtext", text: label }));
    return wrap;
  }

  /* ---------- own standard scores ---------- */
  function rowLabel(o, k) { return o.rows.kind === "start_month" ? T.mon[k - 1] : tr(T.season, k); }

  function cellText(o, rk, ck, c) {
    var t = o.score + " " + num(c.v) + " (" + T.range.toLowerCase() + " " + num(c.lo) + " " + T.to + " " + num(c.hi) + "), " +
      c.n + " " + (o.cols.unit === "month" ? T.years : T.periods);
    var m = c.more || {};
    if (m.hit_rate != null) t += "; " + T.hit + " " + num(m.hit_rate * 100, 0) + "%";
    if (m.corr != null) t += "; " + T.corr + " " + num(m.corr);
    if (m.acc != null) t += "; " + T.acc + " " + num(m.acc);
    if (m.bias_mm != null) t += "; " + T.bias + " " + num(m.bias_mm, 1) + " mm";
    if (m.bss50 != null) t += "; " + T.bss50 + " " + num(m.bss50);
    if (m.rpss != null) t += "; RPSS " + num(m.rpss);
    if (m.spread != null) t += "; " + T.spread + " " + num(m.spread);
    return rowLabel(o, rk) + ", " + T.ownLead.toLowerCase() + " " + ck + ": " + t;
  }

  function ownBlock(o) {
    var head = el("h3", null, [ot(o, "product") + " · " + ot(o, "variable")]);
    var meta = el("p", { "class": "note" }, [ot(o, "area") + ". " + T.reference + ": " + ot(o, "reference") + ". " + T.period + ": " + o.period +
      ". " + o.score + " " + T.vsClim + "; " + T.range.toLowerCase() + ": " + ot(o, "range") + "."]);
    var tbl = el("table", { "class": "owgrid" }, [el("caption", { text: T.ownLead + " (" + unitName(o.cols.unit, 2) + ") →" })]);
    var hr = el("tr", null, [el("th", { scope: "col", text: tr(T.ownRow, o.rows.kind) })]);
    o.cols.keys.forEach(function (ck) { hr.appendChild(el("th", { scope: "col", text: String(ck) })); });
    tbl.appendChild(el("thead", null, [hr]));
    var tb = el("tbody"), readout = el("p", { "class": "readout", "aria-live": "polite", text: T.tapCell });
    o.rows.keys.forEach(function (rk) {
      var tr_ = el("tr", null, [el("th", { scope: "row", text: rowLabel(o, rk) })]);
      o.cols.keys.forEach(function (ck) {
        var c = o.cells[rk + "-" + ck];
        if (!c) { tr_.appendChild(el("td", { "class": "ow-na", text: "" })); return; }
        var txt = cellText(o, rk, ck, c);
        var td = el("td", { "class": "ow-" + c.cls, title: txt, tabindex: "0", text: num(c.v) });
        var show = function () { readout.textContent = txt; };
        td.addEventListener("mouseenter", show); td.addEventListener("focus", show); td.addEventListener("click", show);
        tr_.appendChild(td);
      });
      tb.appendChild(tr_);
    });
    tbl.appendChild(tb);
    // where the whole range is above 0, column by column (read off the cells, nothing combined)
    var parts = [];
    o.cols.keys.forEach(function (ck) {
      var rows = o.rows.keys.filter(function (rk) { var c = o.cells[rk + "-" + ck]; return c && c.cls === "clear"; });
      if (!rows.length) return;
      var names = o.rows.kind === "start_month" ? fmtMonths(rows) : rows.map(function (rk) { return tr(T.season, rk); }).join(", ");
      parts.push(T.ownLead.toLowerCase() + " " + ck + ": " + names);
    });
    var best = el("p", { "class": "best" }, [el("b", { text: T.clearAt + ": " }), parts.length ? parts.join("; ") : T.nowhere]);
    var cav = el("details", null, [el("summary", { text: T.caveats })].concat(
      (ot(o, "caveats") || []).map(function (c) { return el("p", { text: c }); })
      .concat([el("p", { "class": "note", text: ot(o, "note") + " · " + o.source })])));
    return el("article", { "class": "ownblock", "data-own": o.id }, [head, meta, el("div", { "class": "owwrap" }, [tbl]), readout, best, cav]);
  }

  function regionHead(rid, n, ctx) {
    var r = D.regions[rid];
    var h = el("h4", null, [lab(r) + " "]);
    h.appendChild(el("span", { "class": "n", text: T.nFind(n) }));
    if (r.approximate) h.appendChild(el("span", { "class": "tag approx", text: T.approx }));
    if (ctx) h.appendChild(el("span", { "class": "tag ctx", text: T.wider }));
    return h;
  }

  /* ---------- guide: timescale > region > variable > results ---------- */
  var G = { ts: null, rid: null, v: null }, hasId = false;
  var TS_KEYS = ["short", "subseasonal", "seasonal"];
  function atTs(x) { return !!G.ts && (x.groups || []).indexOf(G.ts) >= 0; }
  function chain(rid) {              // the region, then every wider area that contains it, nearest first
    var out = [rid], i = 0;
    while (i < out.length) {
      (D.regions[out[i]].parents || []).forEach(function (q) { if (out.indexOf(q) < 0) out.push(q); });
      i++;
    }
    var first = out.shift();        // then smallest first, so national station sets come before the big boxes
    out.sort(function (a, b) { return D.regions[a].area - D.regions[b].area; });
    return [first].concat(out);
  }
  function kidsOf(rid) {
    return Object.keys(D.regions).filter(function (k) { return (D.regions[k].parents || [])[0] === rid; })
      .sort(function (a, b) {
        var ia = a.indexOf("ID") === 0 ? 0 : 1, ib = b.indexOf("ID") === 0 ? 0 : 1;
        return ia - ib || lab(D.regions[a]).localeCompare(lab(D.regions[b]));
      });
  }
  function nDirect(rid) {
    return D.findings.filter(function (f) { return atTs(f) && f.regions.indexOf(rid) >= 0; }).length +
      (D.own || []).filter(function (o) { return atTs(o) && o.region_id === rid; }).length;
  }
  function subtreeHas(rid) { return nDirect(rid) > 0 || kidsOf(rid).some(subtreeHas); }
  function varOf(x) { return x.std ? x.std.var : x.var_std; }
  function pool() {
    var ch = chain(G.rid);
    return {
      ch: ch,
      f: D.findings.filter(function (f) { return atTs(f) && f.regions.some(function (r) { return ch.indexOf(r) >= 0; }); }),
      o: (D.own || []).filter(function (o) { return atTs(o) && ch.indexOf(o.region_id) >= 0; })
    };
  }
  function reveal(node) {
    var r = node.getBoundingClientRect();
    if (r.top > window.innerHeight - 140) node.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function choice(label, sub, small, on, fn) {
    var b = el("button", { type: "button", "class": "choice", "aria-pressed": on ? "true" : "false" },
      [el("b", { text: label }), sub ? el("span", { text: sub }) : null, small ? el("small", { text: small }) : null]);
    b.addEventListener("click", fn);
    return b;
  }

  function update(focus) {
    drawCrumbs();
    drawTs();
    var sr = document.getElementById("step-region"), svr = document.getElementById("step-var"), sres = document.getElementById("step-result");
    sr.hidden = !G.ts;
    if (G.ts) { drawTree(); shadeMap(); }
    svr.hidden = !(G.ts && G.rid);
    if (!svr.hidden) drawVars();
    sres.hidden = svr.hidden || G.v === null;
    if (!sres.hidden) drawResult();
    if (focus) reveal(document.getElementById(focus));
  }

  function drawCrumbs() {
    var c = document.getElementById("crumbs");
    c.textContent = "";
    var parts = [];
    if (G.ts) parts.push([T.tsLabel[G.ts][0], function () { G.rid = null; G.v = null; update("step-region"); }]);
    if (G.rid) parts.push([lab(D.regions[G.rid]), function () { G.v = null; update("step-var"); }]);
    if (G.v !== null) parts.push([G.v === "*" ? T.allVars : tr(T.var, G.v), null]);
    if (!parts.length) { c.appendChild(document.createTextNode(T.pickTs)); return; }
    parts.forEach(function (p, i) {
      if (i) c.appendChild(el("span", { "class": "sep", text: " › " }));
      if (p[1] && i < parts.length - 1) { var a = el("button", { type: "button", "class": "crumb", text: p[0] }); a.addEventListener("click", p[1]); c.appendChild(a); }
      else c.appendChild(el("b", { text: p[0] }));
    });
    var reset = el("button", { type: "button", "class": "crumb reset", text: T.startOver });
    reset.addEventListener("click", function () { G = { ts: null, rid: null, v: null }; update("step-ts"); });
    c.appendChild(document.createTextNode("  "));
    c.appendChild(reset);
  }

  function drawTs() {
    var box = document.getElementById("ts-list");
    box.textContent = "";
    TS_KEYS.forEach(function (k) {
      var nf = D.findings.filter(function (f) { return f.groups.indexOf(k) >= 0; }).length;
      var no = (D.own || []).filter(function (o) { return (o.groups || []).indexOf(k) >= 0; }).length;
      box.appendChild(choice(T.tsLabel[k][0], T.tsLabel[k][1], T.nFind(nf) + (no ? " · " + T.nOwn(no) : ""), G.ts === k, function () {
        G.ts = k; G.rid = null; G.v = null; update("step-region");
      }));
    });
  }

  function pickRegion(rid) {
    G.rid = rid; G.v = null;
    var vs = {};
    var p = pool();
    p.f.forEach(function (f) { vs[varOf(f)] = 1; }); p.o.forEach(function (o) { vs[varOf(o)] = 1; });
    if (Object.keys(vs).length === 1) G.v = Object.keys(vs)[0];
    update(G.v === null ? "step-var" : "step-result");
  }

  function drawTree() {
    var nav = document.getElementById("region-tree");
    nav.textContent = "";
    function node(rid) {
      if (!subtreeHas(rid)) return null;
      var n = nDirect(rid);
      var b = el("button", { type: "button", "class": "rnode" + (n ? "" : " empty"), "aria-pressed": G.rid === rid ? "true" : "false" },
        [lab(D.regions[rid]) + " ", el("span", { "class": "n", text: n ? "(" + n + ")" : "" })]);
      b.addEventListener("click", function () { pickRegion(rid); });
      var ks = kidsOf(rid).map(node).filter(Boolean);
      return el("li", null, [b].concat(ks.length ? [el("ul", null, ks)] : []));
    }
    var root = node("GLOBAL");
    nav.appendChild(root ? el("ul", { "class": "tree" }, [root]) : el("p", { "class": "note", text: T.none }));
  }

  function shadeMap() {
    var ch = G.rid ? chain(G.rid) : [];
    Array.prototype.forEach.call(gReg.children, function (pth) {
      var rid = pth.getAttribute("data-rid");
      pth.classList.toggle("off", nDirect(rid) === 0);
      pth.classList.toggle("sel", rid === G.rid);
      pth.classList.toggle("anc", rid !== G.rid && ch.indexOf(rid) >= 0);
    });
  }

  function drawVars() {
    var box = document.getElementById("var-list");
    box.textContent = "";
    var p = pool(), counts = {}, own = {};
    p.f.forEach(function (f) { counts[varOf(f)] = (counts[varOf(f)] || 0) + 1; });
    p.o.forEach(function (o) { own[varOf(o)] = (own[varOf(o)] || 0) + 1; });
    var keys = Object.keys(counts).concat(Object.keys(own).filter(function (k) { return !counts[k]; }));
    if (!keys.length) { box.appendChild(el("p", { "class": "note", text: T.none })); return; }
    if (keys.length > 1) {
      box.appendChild(choice(T.allVars, null, T.nFind(p.f.length) + (p.o.length ? " · " + T.nOwn(p.o.length) : ""), G.v === "*", function () { G.v = "*"; update("step-result"); }));
    }
    keys.forEach(function (k) {
      box.appendChild(choice(cap(tr(T.var, k)), null, (counts[k] ? T.nFind(counts[k]) : "") + (own[k] ? (counts[k] ? " · " : "") + T.nOwn(own[k]) : ""),
        G.v === k, function () { G.v = k; update("step-result"); }));
    });
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  function refs(fs) {
    var seen = {}, span = el("span", { "class": "refs-inline" });
    fs.forEach(function (f) { if (!seen[f.ref]) { seen[f.ref] = 1; span.appendChild(refLink(f.ref)); } });
    return span;
  }
  function ownTag() { return el("a", { "class": "ref own", href: "#h-own", text: "[K]", title: T.own }); }

  function ownBest(o) {          // where the whole range is above 0, column by column (read off the cells)
    var parts = [];
    o.cols.keys.forEach(function (ck) {
      var rows = o.rows.keys.filter(function (rk) { var c = o.cells[rk + "-" + ck]; return c && c.cls === "clear"; });
      if (!rows.length) return;
      var names = o.rows.kind === "start_month" ? fmtMonths(rows) : rows.map(function (rk) { return tr(T.season, rk); }).join(", ");
      parts.push(T.ownLead.toLowerCase() + " " + ck + ": " + names);
    });
    return parts.length ? parts.join("; ") : T.nowhere;
  }

  function drawResult() {
    var box = document.getElementById("result");
    box.textContent = "";
    var p = pool();
    var fs = p.f.filter(function (f) { return G.v === "*" || varOf(f) === G.v; });
    var os = p.o.filter(function (o) { return G.v === "*" || varOf(o) === G.v; });
    if (T.trNote && hasId) box.appendChild(el("p", { "class": "note", text: T.trNote }));

    // at a glance
    var dl = el("dl", { "class": "glance" });
    function row(label, content) { dl.appendChild(el("dt", { text: label })); dl.appendChild(el("dd", null, content)); }
    var nst = {}; fs.forEach(function (f) { nst[f.study_id] = 1; });
    row(T.evidence, [T.evid(fs.length, Object.keys(nst).length, os.length)]);

    var vd = {};
    fs.forEach(function (f) { (vd[f.std.verdict] = vd[f.std.verdict] || []).push(f); });
    row(T.sVerdict, Object.keys(vd).length ? Object.keys(vd).map(function (k) {
      return el("span", { "class": "item" }, [el("span", { "class": "vd vd-" + k, text: tr(T.verdict, k) }), " ", refs(vd[k])]);
    }) : [T.noneStated]);

    var mets = {};
    fs.forEach(function (f) { f.std.metrics.forEach(function (m) { if (m !== "other" && m !== "unstated") (mets[m] = mets[m] || []).push(f); }); });
    var metItems = Object.keys(mets).map(function (m) {
      var vals = [];
      mets[m].forEach(function (f) {
        f.std.values.filter(function (v) { return v.metric === m; }).forEach(function (v) {
          vals.push(el("span", { "class": "val" }, [valText(v) + (v.ctx ? " (" + ctxT(v.ctx) + ")" : "") + " ", refLink(f.ref)]));
        });
      });
      var b = el("button", { type: "button", "class": "metlink", text: metName(m) });
      b.addEventListener("click", function () { showMetric(m); document.getElementById("h-metrics").scrollIntoView({ behavior: "smooth" }); });
      return el("span", { "class": "item met" }, [b, ": "].concat(vals.length ? vals : [el("span", { "class": "ctx", text: T.mNoVal + " " }), refs(mets[m])]));
    });
    os.forEach(function (o) { metItems.push(el("span", { "class": "item met" }, [o.score + " " + T.vsClim + " ", ownTag(), " (" + ot(o, "variable") + ")"])); });
    row(T.refMet, metItems.length ? metItems : [T.noneStated]);

    var leads = fs.filter(function (f) { return f.std.lead.skill_to != null; }).map(function (f) {
      return el("span", { "class": "item" }, [T.upTo + " " + unitName(f.std.lead.unit, 1) + " " + f.std.lead.skill_to + " ", refLink(f.ref)]);
    });
    var months = fs.filter(function (f) { return f.std.skill_months.length; }).map(function (f) {
      return el("span", { "class": "item" }, [fmtMonths(f.std.skill_months) + " ", refLink(f.ref)]);
    });
    os.forEach(function (o) {
      var item = el("span", { "class": "item" }, [ot(o, "variable") + ", " + T.clearAt.toLowerCase() + ": " + ownBest(o) + " ", ownTag()]);
      (o.rows.kind === "start_month" ? months : leads).push(item);
    });
    row(T.bestLead, leads.length ? leads : [T.noneStated]);
    row(T.bestMonths, months.length ? months : [T.noneStated]);

    function conds(sign) {
      var by = {}, ownBy = {};
      fs.forEach(function (f) { f.std.conditions.forEach(function (c) { if (c.sign === sign) (by[c.tag] = by[c.tag] || []).push(f); }); });
      os.forEach(function (o) { (o.conditions || []).forEach(function (c) { if (c.sign === sign) ownBy[c.tag] = 1; }); });
      var tags = Object.keys(by).concat(Object.keys(ownBy).filter(function (t) { return !by[t]; }));
      return tags.length ? tags.map(function (t) {
        return el("span", { "class": "item" }, [tr(T.cond, t) + " ", by[t] ? refs(by[t]) : null, ownBy[t] ? ownTag() : null]);
      }) : [T.noneStated];
    }
    row(T.better, conds("+"));
    row(T.weaker, conds("-"));
    box.appendChild(el("h4", { text: T.glance }));
    if (TS_KEYS.indexOf(G.ts) >= 0 && D.summary && D.summary.rows.indexOf(G.rid) >= 0) box.appendChild(el("p", { "class": "note", text: T.sumNote }));
    box.appendChild(dl);
    box.appendChild(el("p", { "class": "note", text: T.glanceNote }));

    if (os.length) {
      box.appendChild(el("h4", { text: T.own }));
      var ow = el("div", { "class": "owngrid-list" });
      os.forEach(function (o) { ow.appendChild(ownBlock(o)); });
      box.appendChild(ow);
    }

    box.appendChild(el("h4", { text: T.cases }));
    var shown = {};
    var any = false;
    p.ch.forEach(function (rid, i) {
      var here = fs.filter(function (f) { return !shown[f.finding_id] && f.regions.indexOf(rid) >= 0; });
      if (!here.length) return;
      any = true;
      here.forEach(function (f) { shown[f.finding_id] = 1; });
      box.appendChild(el("section", { "class": "rgroup" + (i ? " ctxg" : "") }, [regionHead(rid, here.length, i > 0)].concat(here.map(card))));
    });
    if (!any) box.appendChild(el("p", { "class": "note", text: os.length ? T.onlyOwn : T.none }));
  }

  /* ---------- executive summary ---------- */
  function shortName(name) { return name.split(" (")[0]; }      // keeps a correction method ("SEAS5, quantile mapping")
  function bestText(b) {
    if (!b) return [el("span", { "class": "ctx", text: T.noUse })];
    if (b.kind === "own") {
      var o = (D.own || []).filter(function (x) { return x.id === b.id; })[0] || b;
      var where = b.rows_kind === "start_month" ? T.starts + " " + fmtMonths(b.rows)
        : (b.rows.length === 1 && b.rows[0] === "all" ? T.inAll : b.rows.map(function (r) { return tr(T.season, r); }).join(", "));
      return [el("b", { text: shortName(ot(o, "product")) }), ", " + ot(o, "variable").toLowerCase() + ": " + T.beats + " " + T.atLead + " " + b.lead +
        " " + unitName(b.unit, b.lead === 1 ? 1 : 2) + " " + where + ". " + (LANG === "id" ? b.area_id : b.area) + " ", ownTag()];
    }
    var f = D.findings.filter(function (x) { return x.finding_id === b.finding_id; })[0];
    var bits = [];
    if (b.lead && b.lead.skill_to != null) bits.push(T.useful + " " + unitName(b.lead.unit, 1) + " " + b.lead.skill_to);
    if (b.months && b.months.length) bits.push(fmtMonths(b.months));
    if (!bits.length) bits.push(tr(T.verdict, f.std.verdict));
    return [el("b", { text: shortName(tx(f, "product")) }), ", " + tr(T.var, b["var"]) + ": " + bits.join(", ") + " ", refLink(b.ref)];
  }

  var execTs = "short";
  function openCell(rid, g) {
    G = { ts: g, rid: rid, v: "*" };
    update();
    document.getElementById("step-result").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function drawExecMap() {
    var box = document.getElementById("exec-mapbox");
    if (!box || !D.summary) return;
    var sm = D.summary, b = VIEWS.sea;
    var vb = [(b[0] - X0) * K, (Y1 - b[1]) * K, (b[2] - b[0]) * K, (b[1] - b[3]) * K];
    var m = sv("svg", { role: "img", "aria-label": T.execMapAria, preserveAspectRatio: "xMidYMid meet",
      viewBox: vb.map(function (x) { return x.toFixed(1); }).join(" ") });
    m.style.setProperty("--sw", (vb[2] / 1000).toFixed(3));
    m.appendChild(sv("rect", { x: -5000, y: -5000, width: 20000, height: 20000, "class": "sea" }));
    m.appendChild(sv("path", { "class": "land", d: D.land.map(ringPath).join("") }));
    var g = sv("g", { "class": "eregs" });
    // Indonesia first, the six regions on top (largest first)
    sm.rows.slice().sort(function (a, c) { return D.regions[c].area - D.regions[a].area; }).forEach(function (rid) {
      var r = D.regions[rid];
      if (!r.shape.length) return;
      var pth = sv("path", { d: r.shape.map(function (poly) { return poly.map(ringPath).join(""); }).join(""),
        "fill-rule": "evenodd", "data-rid": rid, "class": "ereg", tabindex: "0", role: "button" });
      pth.addEventListener("click", function () { openCell(rid, execTs); });
      pth.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openCell(rid, execTs); } });
      var show = function () {
        var c = sm.cells[rid + "|" + execTs];
        document.getElementById("exec-hover").textContent = lab(r) + ": " + T.vName[c.verdict] + (c.evidence.grade !== "none" ? " · " + T.gName[c.evidence.grade] : "") +
          (c.scope.local === 0 && c.n_findings + c.n_own ? " · " + T.widerOnly : "");
      };
      pth.addEventListener("mouseenter", show); pth.addEventListener("focus", show);
      g.appendChild(pth);
    });
    m.appendChild(g);
    m.addEventListener("mouseleave", function () { document.getElementById("exec-hover").textContent = ""; });
    box.textContent = "";
    box.appendChild(m);
    box.style.aspectRatio = (vb[2] / vb[3]).toFixed(3);
    var ctl = document.getElementById("exec-ts");
    ctl.textContent = "";
    ctl.appendChild(el("span", { "class": "ctl-lab", text: T.ts }));
    sm.cols.forEach(function (k) {
      var btn = el("button", { type: "button", "aria-pressed": k === execTs ? "true" : "false", text: T.tsLabel[k][0] });
      btn.addEventListener("click", function () { execTs = k; shadeExec(); });
      ctl.appendChild(btn);
    });
    shadeExec();
  }

  function shadeExec() {
    var sm = D.summary;
    Array.prototype.forEach.call(document.querySelectorAll("#exec-mapbox .ereg"), function (pth) {
      var c = sm.cells[pth.getAttribute("data-rid") + "|" + execTs];
      pth.setAttribute("class", "ereg v-" + c.verdict);
      pth.setAttribute("aria-label", lab(D.regions[pth.getAttribute("data-rid")]) + ": " + T.vName[c.verdict] + ". " + T.open);
    });
    Array.prototype.forEach.call(document.querySelectorAll("#exec-ts button"), function (btn, i) {
      btn.setAttribute("aria-pressed", sm.cols[i] === execTs ? "true" : "false");
    });
    Array.prototype.forEach.call(document.querySelectorAll(".exectable"), function (t) {
      Array.prototype.forEach.call(t.querySelectorAll("td"), function (td, i) { td.classList.toggle("colsel", sm.cols[i % sm.cols.length] === execTs); });
    });
  }

  function drawExec() {
    var box = document.getElementById("exec");
    if (!box || !D.summary) return;
    var sm = D.summary;
    var t = el("table", { "class": "exectable" });
    t.appendChild(el("thead", null, [el("tr", null, [el("th", { scope: "col", text: T.region })].concat(sm.cols.map(function (g) {
      return el("th", { scope: "col" }, [el("b", { text: T.tsLabel[g][0] }), el("span", { text: T.tsLabel[g][1] })]);
    })))]));
    var tb = el("tbody");
    (sm.groups || [{ key: "", rows: sm.rows }]).forEach(function (grp) {
     if (grp.key) tb.appendChild(el("tr", { "class": "grouprow" }, [el("th", { scope: "colgroup", colspan: String(sm.cols.length + 1), text: T.groupName[grp.key] || grp.key })]));
     grp.rows.forEach(function (rid) {
      var tr_ = el("tr", null, [el("th", { scope: "row", text: lab(D.regions[rid]) })]);
      sm.cols.forEach(function (g) {
        var c = sm.cells[rid + "|" + g];
        var btn = el("button", { type: "button", "class": "execcell", "aria-label": lab(D.regions[rid]) + ", " + T.tsLabel[g][0] + ": " + T.vName[c.verdict] + ". " + T.open }, [
          el("span", { "class": "vpill v-" + c.verdict, text: T.vName[c.verdict] }),
          c.evidence.grade !== "none" ? el("span", { "class": "grade g-" + c.evidence.grade, text: T.gName[c.evidence.grade] }) : null,
          c.evidence.studies ? el("span", { "class": "facts", text: T.evFacts(c.evidence) }) : null
        ]);
        btn.addEventListener("click", function () { openCell(rid, g); });
        var td = el("td", { "class": "v-" + c.verdict, "data-ts": T.tsLabel[g][0] }, [btn, el("p", { "class": "best" }, bestText(c.best)),
          c.scope.local === 0 && c.n_findings + c.n_own ? el("p", { "class": "parts wideronly", text: T.widerOnly }) : null,
          c.n_parts ? el("p", { "class": "parts", text: T.parts(c.n_parts) }) : null]);
        tr_.appendChild(td);
      });
      tb.appendChild(tr_);
     });
    });
    t.appendChild(tb);
    box.textContent = "";
    box.appendChild(t);
  }

  /* ---------- map ---------- */
  function setView(v) {
    var w = 1000, h = (Y1 - D.bbox[1]) * K, vb = [0, 0, w, h];
    if (VIEWS[v]) {
      var b = VIEWS[v];
      vb = [(b[0] - X0) * K, (Y1 - b[1]) * K, (b[2] - b[0]) * K, (b[1] - b[3]) * K];
    }
    svg.setAttribute("viewBox", vb.map(function (x) { return x.toFixed(1); }).join(" "));
    svg.parentNode.style.aspectRatio = (vb[2] / vb[3]).toFixed(3);
    svg.style.setProperty("--sw", (vb[2] / 1000).toFixed(3));
  }

  function toLonLat(evt) {
    var pt = svg.createSVGPoint();
    pt.x = evt.clientX; pt.y = evt.clientY;
    var p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return [X0 + p.x / K, Y1 - p.y / K];
  }

  function hitsAt(ll) {
    return Object.keys(D.regions).filter(function (rid) {
      var r = D.regions[rid];
      return r.shape.length && inShape(ll[0], ll[1], r.shape);
    }).sort(function (a, b) { return D.regions[a].area - D.regions[b].area; });
  }

  function drawMap(box) {
    X0 = D.bbox[0]; Y1 = D.bbox[3]; K = 1000 / (D.bbox[2] - D.bbox[0]);
    svg = sv("svg", { role: "img", "aria-label": T.mapAria, preserveAspectRatio: "xMidYMid meet" });
    svg.appendChild(sv("rect", { x: -5000, y: -5000, width: 20000, height: 20000, "class": "sea" }));
    svg.appendChild(sv("path", { "class": "land", d: D.land.map(ringPath).join("") }));
    var grid = "";
    for (var lo = Math.ceil(X0 / 10) * 10; lo <= D.bbox[2]; lo += 10) grid += "M" + px(lo) + " " + py(D.bbox[3]) + "V" + py(D.bbox[1]);
    for (var la = Math.ceil(D.bbox[1] / 10) * 10; la <= D.bbox[3]; la += 10) grid += "M" + px(X0) + " " + py(la) + "H" + px(D.bbox[2]);
    svg.appendChild(sv("path", { "class": "grid", d: grid }));
    gReg = sv("g", { "class": "regions" });
    Object.keys(D.regions).filter(function (rid) { return D.regions[rid].shape.length; })
      .sort(function (a, b) { return D.regions[b].area - D.regions[a].area; })
      .forEach(function (rid) {
        var r = D.regions[rid];
        var isBox = r.kind === "box" || r.kind === "band";
        var d = r.shape.map(function (poly) { return poly.map(ringPath).join(""); }).join("");
        gReg.appendChild(sv("path", { d: d, "data-rid": rid, "fill-rule": "evenodd",
          "class": "reg " + (isBox ? "box" : "admin") + (r.approximate ? " approx" : "") }));
      });
    svg.appendChild(gReg);
    box.textContent = "";
    box.appendChild(svg);

    var hover = document.getElementById("map-hover");
    svg.addEventListener("mousemove", function (e) {
      var names = hitsAt(toLonLat(e)).filter(function (rid) { return nDirect(rid); })
        .map(function (rid) { return lab(D.regions[rid]) + " (" + nDirect(rid) + ")"; });
      hover.textContent = names.slice(0, 4).join(" · ") + (names.length > 4 ? " …" : "");
    });
    svg.addEventListener("mouseleave", function () { hover.textContent = ""; });
    svg.addEventListener("click", function (e) {
      var hits = hitsAt(toLonLat(e));
      if (!hits.length) return;
      var withData = hits.filter(function (rid) { return nDirect(rid); });
      pickRegion(withData.length ? withData[0] : hits[0]);
    });

    var vctl = el("div", { "class": "ctl views", role: "group", "aria-label": T.view }, [el("span", { "class": "ctl-lab", text: T.view })]);
    [["id", T.viewId], ["sea", T.viewSea], ["all", T.viewAll]].forEach(function (v, i) {
      var b = el("button", { type: "button", "aria-pressed": i === 0 ? "true" : "false", text: v[1] });
      b.addEventListener("click", function () {
        Array.prototype.forEach.call(vctl.querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
        setView(v[0]);
      });
      vctl.appendChild(b);
    });
    box.parentNode.insertBefore(vctl, box);
    setView("id");
  }

  function drawOwn() {
    var box = document.getElementById("own");
    if (!box) return;
    box.textContent = "";
    (D.own || []).forEach(function (o) { box.appendChild(ownBlock(o)); });
  }

  /* ---------- table ---------- */
  function drawTable() {
    var t = el("table");
    t.appendChild(el("thead", null, [el("tr", null, T.cols.map(function (c) { return el("th", { scope: "col", text: c }); }))]));
    var tb = el("tbody");
    D.findings.forEach(function (f) {
      tb.appendChild(el("tr", null, [
        el("td", { text: f.finding_id }),
        el("td", { text: f.regions.map(function (r) { return lab(D.regions[r]); }).join("; ") }),
        el("td", { text: tx(f, "product") }),
        el("td", { text: tr(T.tsName, f.timescale) }),
        el("td", { text: f.std ? tr(T.var, f.std.var) : "" }),
        el("td", { text: f.std ? tr(T.base, f.std.baseline) : "" }),
        el("td", { text: f.std ? tr(T.verdict, f.std.verdict) : "" }),
        el("td", { text: tx(f, "finding") }),
        el("td", null, [refLink(f.ref), " " + f.authors + " (" + f.year + ")"]),
        el("td", { text: tr(T.status, f.status) }),
        el("td", { text: tr(T.read, f.read_from) })
      ]));
    });
    t.appendChild(tb);
    document.getElementById("table").appendChild(t);
  }

  /* ---------- boot ---------- */
  function boot() {
    var box = document.getElementById("mapbox");
    fetch(BASE + "atlas.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
      D = d;
      if (D.mode === "own_only") { drawOwn(); return; }      // our own scores only: no literature on the page
      hasId = D.findings.every(function (f) { return f.id; });
      Object.keys(D.regions).forEach(function (rid) {
        var r = D.regions[rid];
        r.area = r.shape.reduce(function (s, poly) { return s + ringArea(poly[0]); }, 0) || (rid === "TROP" ? 1e6 : 1e7);
      });
      drawMap(box);
      drawOwn();
      drawTable();
      drawMetrics();
      drawRefs();
      drawExec();
      drawExecMap();
      document.getElementById("counts").textContent = T.counts(D.counts);
      update();
    }).catch(function (e) {
      var eb = document.getElementById("ts-list") || document.getElementById("own");
      if (eb) eb.textContent = T.err;
      if (window.console) console.error(e);
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
