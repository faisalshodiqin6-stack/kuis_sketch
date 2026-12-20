/* =========================================================
   KONFIGURASI UTAMA (Silakan ubah sesuai kebutuhan)
   ========================================================= */
const CONFIG = {
  SUPABASE_URL: 'https://ohiwkpdhsjufecrrwldc.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_tke-2k1Cq7OEarhv-XQGxg_7wRW7YdN',
  STORAGE_KEY: 'kuis_sketch_data_v1',
  THEME_STORAGE_KEY: 'kuis_sketch_theme_v1',
  IDB_NAME: 'kuis_sketch_db_v1',
  IDB_VERSION: 1,
  IDB_STORE: 'quizzes',
  IDB_KEY: 'active_quiz',
  IDB_BANK_KEY: 'quiz_bank',
  IDB_DRAFT_KEY: 'validator_draft',
  BANK_STORAGE_KEY: 'kuis_sketch_bank_v1',
  DRAFT_STORAGE_KEY: 'kuis_sketch_validator_draft_v1',
  IMAGE_MAX_DIM: 960,
  IMAGE_JPEG_QUALITY: 0.78,
  IMAGE_MAX_DATA_URL_LEN: 1500000,
  IMAGE_GIF_KEEP_MAX_LEN: 300000,
  IMAGE_DECODE_TIMEOUT_MS: 6000,
  TABLE_SPAN_MIN: 2,
  TABLE_SPAN_MAX: 20,
  THEME_COLORS: {
    light: '#FFD166',
    dark: '#1B1D2B'
  },
  OPTION_LABELS: ['A', 'B', 'C', 'D', 'E'],

  // Opsi konversi Mammoth v1:
  // 'u => u' wajib didaftarkan karena garis bawah diabaikan secara default oleh Mammoth.
  // sup, sub, <ol>/<li>, dan <table> sudah dikonversi bawaan dari XML Word.
  MAMMOTH_OPTIONS: {
    styleMap: [
      'u => u',
      'b => strong',
      'i => em'
    ]
  },

  // Daftar tag HTML aman (semua atribut akan dihapus saat sanitasi)
  ALLOWED_HTML_TAGS: [
    'b', 'strong', 'i', 'em', 'u', 'sub', 'sup', 'br', 'p',
    'img', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td'
  ],

  // Tag berbahaya yang dibuang beserta seluruh isinya
  DROP_CONTENT_TAGS: [
    'script', 'style', 'iframe', 'object', 'embed',
    'svg', 'math', 'noscript', 'template', 'textarea',
    'title', 'head', 'applet', 'frame', 'frameset'
  ],

  // Pola judul/kop ujian & petunjuk pengerjaan yang diabaikan sebelum soal #1
  HEADER_IGNORE_PATTERNS: [
    /^(?:pilihlah|pilih)\s+(?:satu|salah\s+satu|jawaban)/i,
    /^berilah\s+tanda\s+(?:silang|lingkar|ceklis)/i,
    /^(?:petunjuk(?:\s+umum|\s+pengerjaan|\s+soal)?|aturan\s+pengerjaan)\b/i,
    /^(?:kerjakan(?:lah)?|jawablah)\s+(?:soal|pertanyaan)/i,
    /^(?:nama|kelas|no\.?\s*absen|nomor\s*peserta|nisn?|nim|npm|jurusan|prodi|guru|dosen|pengampu|tanggal|hari\s*\/?\s*tanggal|mata\s+pelajaran|mapel|mata\s+kuliah|waktu|alokasi\s+waktu|durasi|tahun\s+(?:ajaran|pelajaran)|semester|skor|nilai)\s*[:=\t_]/i,
    /^(?:mata\s+pelajaran|mapel|mata\s+kuliah)\s+[A-Za-z]/i,
    /^(?:ulangan(?:\s+harian|\s+tengah|\s+akhir)?|penilaian\s+(?:harian|tengah|akhir)|asesmen|sumatif|formatif|ujian\s+(?:sekolah|nasional|tengah|akhir|semester)|uts|uas|pts|pas|pat|sas|sat|soal\s+(?:latihan|evaluasi|ujian|ulangan)|lembar\s+soal|bank\s+soal|latihan\s+soal|paket\s+soal|naskah\s+soal)\b/i,
    /^(?:kementerian|dinas\s+pendidikan|pemerintah\s+(?:provinsi|kabupaten|kota)|yayasan|universitas|institut|politeknik|sekolah\s+menengah|sekolah\s+dasar|madrasah|(?:sdn|smpn?|sman?|smkn?|mtsn?|man)\s+(?:negeri|swasta|\d+))\b/i,
    /^(?:bagian|section|bab)\s+[ivx\d]+\b/i,
    /^(?:i|ii|iii|iv|v)\.\s*(?:pilihan\s+ganda|soal\s+pilihan|uraian|essay|esai)/i,
    /^(?:soal\s+)?pilihan\s+ganda\b/i,
    /^(?:multiple\s+choice|true\s*\/?\s*false|short\s+answer|essay)\s*$/i,
    /^[_\-=*~.]{4,}$/
  ]
};

// Dideklarasikan di sini (sebelum state = { quiz: loadSavedQuiz() }) agar tidak terkena TDZ
const ALLOWED_TAG_SET = new Set(CONFIG.ALLOWED_HTML_TAGS);
const DROP_TAG_SET = new Set(CONFIG.DROP_CONTENT_TAGS);
const BLOCK_UNWRAP_SET = new Set([
  'div', 'section', 'article', 'header', 'footer', 'main',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'li', 'tr', 'td', 'th'
]);
const TABLE_TAG_SET = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td']);
const TABLE_SECTION_SET = new Set(['thead', 'tbody', 'tfoot']);
const IMG_PLACEHOLDER = '\uFFFC';
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;

/* Peta rute untuk seluruh menu navigasi.
   - Rute aktif nyata: 'home', 'quiz', 'result'
   - Rute placeholder ("nanti dulu"): langsung tampil di kartu placeholder-view */
const ROUTE_META = {
  home: {
    title: 'Beranda Kuis',
    pattern: 'Beranda Utama',
    breadcrumbs: [{ label: 'Beranda', route: 'home' }]
  },
  quiz: {
    title: 'Sesi Kuis',
    pattern: 'Halaman Kuis',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Sesi Kuis', route: 'quiz' }
    ]
  },
  result: {
    title: 'Hasil Kuis',
    pattern: 'Ringkasan Nilai',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Sesi Kuis', route: 'quiz' },
      { label: 'Hasil', route: 'result' }
    ]
  },
  'bank-soal': {
    title: 'Bank Soal',
    pattern: 'Navigasi Samping',
    desc: 'Tempat menyimpan dan mengelola kumpulan paket soal yang sudah kamu impor. Isinya bisa kita tambahkan nanti.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Bank Soal', route: 'bank-soal' }
    ]
  },
  riwayat: {
    title: 'Riwayat Nilai',
    pattern: 'Navigasi Samping',
    desc: 'Halaman untuk melihat skor kuis sebelumnya dan perkembangan belajarmu dari waktu ke waktu.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Riwayat Nilai', route: 'riwayat' }
    ]
  },
  peringkat: {
    title: 'Papan Peringkat',
    pattern: 'Navigasi Samping',
    desc: 'Ringkasan pencapaian dan target skor tertinggi untuk memotivasi latihan.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Papan Peringkat', route: 'peringkat' }
    ]
  },
  panduan: {
    title: 'Panduan & Format DOCX',
    pattern: 'Navigasi Atas',
    desc: 'Dokumentasi lengkap cara menulis soal di Word/Google Docs, aturan tanda bintang, dan tips pembuatan kuis.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Panduan', route: 'panduan' }
    ]
  },
  'katalog-semua': {
    title: 'Semua Paket Katalog',
    pattern: 'Dropdown & Mega Menu',
    desc: 'Indeks seluruh kategori soal agar pengunjung mudah memilih topik tanpa hierarki menu yang terlalu dalam.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Katalog', route: 'katalog-semua' }
    ]
  },
  'katalog-umum': {
    title: 'Pengetahuan Umum',
    pattern: 'Dropdown & Mega Menu',
    desc: 'Slot kategori untuk paket kuis pengetahuan umum.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Katalog', route: 'katalog-semua' },
      { label: 'Pengetahuan Umum', route: 'katalog-umum' }
    ]
  },
  'katalog-matematika': {
    title: 'Matematika Dasar',
    pattern: 'Dropdown & Mega Menu',
    desc: 'Slot kategori untuk paket latihan berhitung dan logika.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Katalog', route: 'katalog-semua' },
      { label: 'Matematika', route: 'katalog-matematika' }
    ]
  },
  'katalog-sains': {
    title: 'Sains & Teknologi',
    pattern: 'Dropdown & Mega Menu',
    desc: 'Slot kategori untuk soal IPA, astronomi, dan pemrograman dasar.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Katalog', route: 'katalog-semua' },
      { label: 'Sains & Teknologi', route: 'katalog-sains' }
    ]
  },
  'mode-latihan': {
    title: 'Mode Latihan Santai',
    pattern: 'Dropdown & Mega Menu',
    desc: 'Slot untuk mode belajar tanpa batas waktu dengan pembahasan langsung.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Katalog', route: 'katalog-semua' },
      { label: 'Mode Latihan', route: 'mode-latihan' }
    ]
  },
  'mode-ujian': {
    title: 'Mode Ujian (Timer)',
    pattern: 'Dropdown & Mega Menu',
    desc: 'Slot untuk mode ujian lengkap dengan hitung mundur waktu.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Katalog', route: 'katalog-semua' },
      { label: 'Mode Ujian', route: 'mode-ujian' }
    ]
  },
  'mode-flashcard': {
    title: 'Kartu Hafalan',
    pattern: 'Dropdown & Mega Menu',
    desc: 'Slot untuk fitur kartu bolak-balik (flashcard) dari soal yang diimpor.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Katalog', route: 'katalog-semua' },
      { label: 'Kartu Hafalan', route: 'mode-flashcard' }
    ]
  },
  'alat-template': {
    title: 'Template DOCX',
    pattern: 'Dropdown & Mega Menu',
    desc: 'Slot untuk mengunduh berbagai template soal siap pakai.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Katalog', route: 'katalog-semua' },
      { label: 'Template DOCX', route: 'alat-template' }
    ]
  },
  'alat-validator': {
    title: 'Cek Format Soal',
    pattern: 'Pratinjau & Validasi DOCX',
    desc: 'Periksa, perbaiki, atau hapus blok hasil impor DOCX sebelum mengaktifkannya sebagai kuis.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Katalog', route: 'katalog-semua' },
      { label: 'Cek Format Soal', route: 'alat-validator' }
    ]
  },
  'alat-ekspor': {
    title: 'Ekspor Nilai',
    pattern: 'Dropdown & Mega Menu',
    desc: 'Slot untuk mengekspor rekap skor ke CSV atau PDF.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Katalog', route: 'katalog-semua' },
      { label: 'Ekspor Nilai', route: 'alat-ekspor' }
    ]
  },
  pencarian: {
    title: 'Pencarian Kuis',
    pattern: 'Utility / Sticky Nav',
    desc: 'Kolom pencarian cepat di bilah atas sudah terhubung ke rute ini. Logika filter soal bisa ditambahkan nanti.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Pencarian', route: 'pencarian' }
    ]
  },
  masuk: {
    title: 'Masuk / Daftar',
    pattern: 'Akun Pengguna',
    desc: 'Masuk dengan Google atau Email untuk mengelola profil dan akses khusus.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Masuk / Daftar', route: 'masuk' }
    ]
  },
  admin: {
    title: 'Panel Admin',
    pattern: 'Khusus Admin',
    desc: 'Kelola daftar pengguna terdaftar, statistik, dan hak akses admin.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Panel Admin', route: 'admin' }
    ]
  },
  pengaturan: {
    title: 'Pengaturan Aplikasi',
    pattern: 'Navigasi Samping',
    desc: 'Slot untuk pengaturan suara, ukuran teks, reset cache, dan preferensi kuis lainnya.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Pengaturan', route: 'pengaturan' }
    ]
  },
  bantuan: {
    title: 'Pusat Bantuan',
    pattern: 'Navigasi Footer',
    desc: 'Slot halaman tanya jawab (FAQ) dan panduan mengatasi masalah impor DOCX.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Bantuan', route: 'bantuan' }
    ]
  },
  privasi: {
    title: 'Kebijakan Privasi',
    pattern: 'Navigasi Footer',
    desc: 'Slot informasi privasi dan penjelasan bahwa data kuis sementara ini disimpan lokal di browser.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Kebijakan Privasi', route: 'privasi' }
    ]
  },
  syarat: {
    title: 'Syarat Penggunaan',
    pattern: 'Navigasi Footer',
    desc: 'Slot aturan dan ketentuan penggunaan aplikasi.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Syarat Penggunaan', route: 'syarat' }
    ]
  },
  karier: {
    title: 'Karier & Kolaborasi',
    pattern: 'Navigasi Footer',
    desc: 'Slot informasi kontribusi proyek atau peluang kolaborasi.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Karier', route: 'karier' }
    ]
  },
  kontak: {
    title: 'Hubungi Kami',
    pattern: 'Navigasi Footer',
    desc: 'Slot formulir kontak atau tautan kanal komunikasi proyek.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Kontak', route: 'kontak' }
    ]
  },
  peta: {
    title: 'Peta Situs',
    pattern: 'Navigasi Footer',
    desc: 'Ringkasan seluruh struktur navigasi Kuis Note agar mudah ditinjau.',
    breadcrumbs: [
      { label: 'Beranda', route: 'home' },
      { label: 'Peta Situs', route: 'peta' }
    ]
  }
};

/* Contoh soal bawaan agar aplikasi langsung bisa diuji */
const SAMPLE_QUIZ = {
  title: 'Contoh Kuis Multi-Tipe (4 Tipe + Bacaan)',
  isCustom: false,
  questions: [
    {
      type: 'single',
      passageLabel: 'Bacalah teks berikut untuk soal nomor 1–2',
      passage: 'Fotosintesis berlangsung di kloroplas daun dengan bantuan cahaya matahari, air, dan karbon dioksida untuk menghasilkan glukosa serta oksigen.',
      question: 'Organel tempat berlangsungnya fotosintesis adalah...',
      options: ['Mitokondria', 'Kloroplas', 'Ribosom', 'Lisosom'],
      answerIndex: 1,
      explanation: 'Kloroplas mengandung klorofil yang menyerap energi cahaya.'
    },
    {
      type: 'multiple',
      passageLabel: 'Bacalah teks berikut untuk soal nomor 1–2',
      passage: 'Fotosintesis berlangsung di kloroplas daun dengan bantuan cahaya matahari, air, dan karbon dioksida untuk menghasilkan glukosa serta oksigen.',
      question: 'Manakah yang merupakan HASIL dari fotosintesis? (Pilih lebih dari satu)',
      options: ['Glukosa', 'Karbon dioksida', 'Oksigen', 'Air'],
      answerIndices: [0, 2],
      explanation: 'Fotosintesis menghasilkan glukosa dan oksigen.'
    },
    {
      type: 'true_false',
      question: 'Air merupakan salah satu bahan yang dibutuhkan dalam fotosintesis.',
      options: ['Benar', 'Salah'],
      answerIndex: 0,
      explanation: 'Tumbuhan menyerap air dari tanah melalui akar untuk proses fotosintesis.'
    },
    {
      type: 'short',
      question: 'Siapakah presiden pertama Republik Indonesia?',
      options: [],
      acceptedAnswers: ['Soekarno', 'Ir. Soekarno', 'Sukarno'],
      explanation: 'Ir. Soekarno menjabat sebagai presiden pertama RI sejak 1945.'
    }
  ]
};
