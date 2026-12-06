/* Kata-kata Indonesia untuk kuis massa udara. Skor ada di quiz.js: urutan pilihan tiap pertanyaan
 * harus sama dengan SCORES di sana, dan jumlah pilihannya sama. Terjemahan awal, perlu dibaca ulang. */
window.QUIZ_TEXT = window.QUIZ_TEXT || {};
window.QUIZ_TEXT.id = {
  ui: {
    questionOf: "Pertanyaan {n} dari {total}",
    airMassSuffix: "Massa udara {name}",
    strengths: "Kekuatan", watch: "Perlu diwaspadai", scores: "Skormu",
    atmosphere: "Di atmosfer", neighbour: "Tetangga terdekat",
    neighbourText: "Skormu juga dekat dengan {code}, massa udara {name} ({title}).",
    copy: "Salin hasilku", again: "Ulangi kuis",
    disclaimer: "Hanya untuk seru-seruan: permainan kepribadian yang memakai klasifikasi nyata, bukan prakiraan cuaca dan bukan penilaian tentang dirimu.",
    shareText: "Aku {code} (massa udara {name}): {title}. {tag}",
    copied: "Tersalin ke papan klip.",
    copyFailed: "Penyalinan gagal di sini. Pilih hasilnya lalu salin sendiri."
  },
  axes: [
    { k: "W", label: "Kehangatan", lo: "Dingin", hi: "Panas" },
    { k: "H", label: "Kelembapan", lo: "Kering", hi: "Lembap" },
    { k: "V", label: "Kelabilan", lo: "Stabil", hi: "Labil" }
  ],
  questions: [
    { t: "Sabtu pagi dan tidak ada rencana apa pun. Seperti apa harimu?", o: [
      "Bangun jam 5, rumah sunyi, secangkir kopi, fokus penuh. Tolong jangan kirim pesan.",
      "Santai dan mendung. Ke toko buku, jalan kaki panjang, mungkin hujan ringan yang pas dengan suasana hati.",
      "Bersepeda atau mendaki habis-habisan di bawah terik matahari. Jarang ngobrol, tenaga terkuras.",
      "Brunch panjang bersama teman yang pelan-pelan berubah jadi makan siang."] },
    { t: "Rencana kelompok batal di menit terakhir. Apa yang kamu lakukan?", o: [
      "Diam saja. Coret dari daftar dan nikmati sepinya. Aku jarang mengumumkan rencana juga.",
      "Sedikit murung, lalu menikmati malam tenang di rumah.",
      "Pergi dan melakukannya sendirian. Aku memang ingin, jadi kulakukan.",
      "Berimprovisasi. Dua puluh menit kemudian aku sudah dapat kelompok lain dan rencana yang lebih seru."] },
    { t: "Seseorang mengkritik pekerjaanmu di rapat. Bagaimana reaksimu?", o: [
      "Diam. Mendingin, memperbaikinya dengan sempurna, mengirimnya kembali tanpa sepatah kata.",
      "Perih sepanjang sore, lalu reda setelah jalan kaki.",
      "Berterima kasih dengan hangat dan bertanya bagaimana perasaannya tentang proyek ini.",
      "Langsung bereaksi, lantang dan jujur. Sorenya sudah terlupakan."] },
    { t: "Gambarkan mejamu, atau tempat kamu bekerja.", o: [
      "Kosong. Satu buku catatan. Sisanya disimpan.",
      "Folder tertata, kabel berlabel, ada sistemnya.",
      "Semuanya ditata di sekitar satu proyek yang sedang kutekuni minggu ini.",
      "Kekacauan terkendali. Aku tahu di mana semuanya, sampai tiba-tiba tidak tahu."] },
    { t: "Pilih liburan.", o: [
      "Pondok terpencil, tanpa sinyal, salju di luar.",
      "Perjalanan lintas gurun: jalan raya kosong, langit yang luas sekali.",
      "Resor pantai dengan makan malam panjang dan matahari terbenam. Semua diajak.",
      "Keliling pulau tanpa jadwal, jajan kaki lima, satu kali hujan petir."] },
    { t: "Bagaimana sahabat dekat menggambarkan energimu?", o: [
      "Jernih dan lugas. Agak tertutup sampai kamu mengenalku.",
      "Penuh pertimbangan, suasana hatinya mudah berubah, dengan kedalaman di baliknya.",
      "Berani dan lambat memulai, tapi sulit diabaikan begitu aku bergerak.",
      "Menular. Akulah alasan ruangan jadi ramai."] },
    { t: "Pilih musik latar untuk minggumu.", o: [
      "Nyaris hening dan satu alat musik.",
      "Daftar putar instrumental untuk fokus.",
      "Indie dan lo-fi. Campuran untuk hari hujan.",
      "Soul yang hangat dan lagu lama yang bisa kunyanyikan bersama."] },
    { t: "Rencana tiba-tiba berubah. Apa yang kamu rasakan?", o: [
      "Kesal semenit, lalu menyusun ulang jadwal.",
      "Tidak apa-apa, tapi aku akan melakukannya dengan caraku.",
      "Angkat bahu. Aku memang tidak pernah memberi tahu siapa pun rencanaku.",
      "Bagus. Kekacauan itulah serunya."] },
    { t: "Bagaimana kamu menghadapi stres?", o: [
      "Menarik diri sepenuhnya sampai selesai.",
      "Menuliskan masalahnya, memecahnya jadi bagian-bagian, menyelesaikannya satu per satu.",
      "Memikirkannya berlebihan, lalu menenangkan diri dengan berjalan kaki.",
      "Membicarakannya dengan seseorang, sebaiknya sambil makan."] }
  ],
  types: {
    cA: { code: "cA", name: "Kontinental Arktik", short: "Arktik", title: "Si Pertapa Beku",
      sceneAlt: "Ilustrasi bergerak: matahari rendah di atas hamparan es Arktik, dengan salju tertiup angin dan es berkilau.",
      tag: "Tenang, intens, dan sangat jernih.",
      desc: "Kamu dingin dan kering, dan kamu suka begitu. Kamu berpikir paling baik sendirian, sedikit bicara, dan sungguh-sungguh dengan semua yang kamu katakan. Orang mungkin sulit membacamu, tapi kamu sosok paling stabil di ruangan mana pun: tak ada yang menggoyahkanmu, dan tak ada yang lolos dari pengamatanmu.",
      strengths: ["Fokus dalam dan tanpa drama", "Komunikasi jujur dan ringkas"],
      watch: ["Bisa membuat orang membeku tanpa sadar", "Butuh waktu lama untuk menghangat"],
      atmos: "Terbentuk di atas lapisan es Arktik, Greenland, dan Antartika. Ini udara terdingin dan terkering di Bumi, dan sangat stabil: udara dingin berada dekat permukaan di bawah lapisan inversi yang kuat.",
      front: "Kebalikanmu adalah mE. Pertemuan kalian berdua membentuk front yang tajam dan cuaca yang ramai." },
    cP: { code: "cP", name: "Kontinental Kutub", short: "Kutub", title: "Si Perencana Berkepala Dingin",
      sceneAlt: "Ilustrasi bergerak: hutan Siberia yang membeku di bawah langit cerah dan dingin, dengan asap naik lurus dari sebuah pondok.",
      tag: "Dingin, kering, dan sangat teratur.",
      desc: "Kamu tenang, teliti, dan agak tertutup. Kamu suka daftar yang rapi, informasi yang jelas, dan rencana yang bertahan saat bertemu kenyataan. Kamu bisa terkesan jauh, tapi ketika sesuatu harus bergerak, kamu bergerak cepat dan tajam.",
      strengths: ["Analitis dan bisa diandalkan", "Tetap tenang di bawah tekanan"],
      watch: ["Bisa terasa dingin bagi orang yang butuh kehangatan", "Kurang suka rencana dadakan"],
      atmos: "Terbentuk di atas daratan dingin, seperti Siberia dan Kanada utara. Udaranya dingin, kering, dan stabil, dengan langit cerah. Ketika tekanan tinggi Siberia (Siberian High) mendorongnya ke selatan, seruak dingin (cold surge) dapat mencapai Asia Tenggara dan ikut memicu hujan lebat di sekitar Benua Maritim.",
      front: "Kontras tertajammu adalah mT. Di tempat kalian bertemu, udara dingin mengangkat udara hangat lembap dan badai menyusul." },
    mP: { code: "mP", name: "Maritim Kutub", short: "Kutub", title: "Si Filsuf Gerimis",
      sceneAlt: "Ilustrasi bergerak: langit kelabu berawan rendah dan gerimis di atas laut sejuk, dengan mercusuar di tanjung berbatu.",
      tag: "Sejuk, reflektif, dan agak berawan.",
      desc: "Kamu penuh pertimbangan dan merasakan banyak hal dengan dalam. Kamu berpikir paling baik di hari mendung sambil berjalan jauh. Suasana hatimu datang sebagai hujan ringan, bukan badai: datang, berlalu, lalu kamu merasa lebih baik.",
      strengths: ["Empati dan kedalaman", "Piawai merenung dan menulis"],
      watch: ["Bisa berlarut pada momen yang buruk", "Perlu sedikit sinar matahari untuk mengisi ulang"],
      atmos: "Terbentuk di atas samudra dingin seperti Pasifik Utara dan Atlantik Utara. Udaranya sejuk dan lembap. Saat bergerak di atas air yang lebih hangat, udara menjadi labil dan menghasilkan hujan singkat (shower) serta awan rendah.",
      front: "Kebalikanmu adalah cT. Antara pemikir yang lembap dan pelaku yang kering, cuacanya lebih sering salah paham." },
    cT: { code: "cT", name: "Kontinental Tropis", short: "Tropis", title: "Si Matahari Gurun",
      sceneAlt: "Ilustrasi bergerak: bukit pasir gurun di bawah matahari putih membara, dengan udara bergetar panas dan pusaran debu kecil.",
      tag: "Panas, mandiri, dan sulit diabaikan.",
      desc: "Kamu berani dan punya dorongan sendiri. Kamu berkomitmen pada tujuan dan mengejarnya dengan intens, biasanya tanpa perlu bantuan siapa pun. Kamu menghangat pelan-pelan, tapi begitu bergerak, seisi ruangan merasakannya.",
      strengths: ["Mandiri dan bersemangat", "Tahan panas, tekanan, dan perjalanan panjang"],
      watch: ["Bisa terlalu intens atau terlalu blak-blakan", "Mungkin melewatkan kelembapan: istirahat dan teman"],
      atmos: "Terbentuk di atas gurun panas dan daerah pedalaman kering seperti Sahara dan Australia tengah. Udaranya panas dan sangat kering, sering tertutup udara stabil di atasnya. Udara kering dari pedalaman Australia ikut membawa musim kemarau ke Indonesia bagian selatan.",
      front: "Kebalikanmu adalah mP. Panas kering bertemu udara sejuk lembap membentuk front, dan sering berupa badai debu atau sore yang sangat aneh." },
    mT: { code: "mT", name: "Maritim Tropis", short: "Tropis", title: "Si Pencerita Hangat",
      sceneAlt: "Ilustrasi bergerak: laut tropis yang hangat dengan awan kumulus melayang, perahu layar, dan pohon kelapa di pantai.",
      tag: "Hangat, murah hati, dan penuh teman.",
      desc: "Kamu suka bergaul dan penuh perhatian. Kamu membuat meja tetap ramai, cerita tetap mengalir, dan suasana tetap hangat. Kamu biasanya stabil, tapi ketika sesuatu mengangkatmu dengan keras, kamu bisa membesar menjadi badai sungguhan.",
      strengths: ["Kehangatan dan keramahan", "Membuat semua orang merasa diterima"],
      watch: ["Bisa menyerap terlalu banyak suasana hati orang lain", "Bertahan terlalu lama saat seharusnya pergi"],
      atmos: "Terbentuk di atas samudra subtropis yang hangat. Udaranya hangat dan lembap. Di atas permukaan yang lebih dingin udara ini stabil dan membawa kabut serta awan rendah. Bila terangkat oleh front atau perbukitan, ia memberi makan badai petir.",
      front: "Kontras tertajammu adalah cP. Ketika udara dingin kering menyusup di bawahmu, badai pecah." },
    mE: { code: "mE", name: "Maritim Ekuator", short: "Ekuator", title: "Si Hati Konvektif",
      sceneAlt: "Ilustrasi bergerak: awan badai menjulang dengan tirai hujan dan kilat di atas pulau dan laut tropis.",
      tag: "Panas, lembap, dan siap meluap.",
      desc: "Kamu ekspresif, spontan, dan penuh energi. Rencana hanyalah saran. Suasana hatimu menumpuk sepanjang hari, meledak jadi sesuatu yang riuh dan terang, lalu cerah kembali. Kebanyakan orang lebih mudah menikmatinya daripada menjelaskannya.",
      strengths: ["Energi yang menular", "Cepat pulih dan memaafkan"],
      watch: ["Mudah kebanyakan janji karena terlalu bersemangat", "Perlu penyaluran sebelum tekanan menumpuk"],
      atmos: "Terbentuk di atas samudra ekuator yang hangat. Udaranya panas, sangat lembap, dan labil sampai ke atas. Inilah udara di balik tumbuhnya awan cumulonimbus setiap hari dan hujan petir siang hari di atas Indonesia.",
      front: "Kebalikanmu adalah cA. Kalian jarang bertemu, dan ketika bertemu, dramatis." }
  }
};
