// Kata umum sebelum huruf tunggal agar tidak salah memotong kalimat sebagai opsi horizontal
const NON_OPTION_PREV_WORDS = new Set([
  'vitamin', 'golongan', 'tipe', 'kelas', 'huruf', 'bagian',
  'lampiran', 'bab', 'opsi', 'pilihan', 'kelompok', 'blok',
  'kode', 'seri', 'poin', 'tahap', 'fase', 'jenis', 'jalur'
]);

const OPTION_PREFIX_RE = /^(\*?)\s*([A-Ea-e])\s*[.)](?:\s+|\u00a0+|$)/;
const OPTION_LABEL_ONLY_RE = /^(\*?)\s*([A-Ea-e])\s*[.)]?\s*$/;
const QUESTION_PREFIX_RE = /^(?:(soal(?:\s+(?:no\.?|nomor))?|no\.?|nomor|pertanyaan)\s*(\d{1,3})\s*[:.)\-–—]?\s+|(\d{1,3})\s*[.)]\s+)/i;
const SINGLE_ANSWER_RE = /^(?:kunci\s*jawaban|jawaban(?:\s*yang\s*benar)?|kunci|answer|ans)\s*[:=\-–—]\s*\*?\s*([A-Ea-e])(?=$|[\s.)\-–—:,])/i;
const ANSWER_LINE_RE = /^(?:kunci\s*jawaban|jawaban(?:\s*yang\s*benar)?|kunci|answer|ans)\s*[:=\-–—]\s*(.+)$/i;
const EXPLICIT_SHORT_ANSWER_RE = /^(?:kunci\s+)?(?:isian(?:\s+singkat)?|jawaban\s+singkat|short\s+answer)\s*[:=\-–—]\s*(.+)$/i;
const PASSAGE_RANGE_PART_RE = /(?:soal|pertanyaan)(?:\s+(?:no\.?|nomor))?\s*(\d{1,3}(?:\s*(?:[-–—]|s\.?d\.?|sampai(?:\s+dengan)?|hingga|,|&|\bdan\b)\s*\d{1,3})+)/i;
const PASSAGE_VERB_RE = /\b(?:bacalah|baca|cermati(?:lah)?|simak(?:lah)?|perhatikan(?:lah)?|amatilah)\s+(?:teks|bacaan|paragraf|wacana|kutipan|cerita|puisi|dialog|percakapan|artikel|penggalan|surat|tabel|data|grafik|infografis)\b|\b(?:teks|bacaan|wacana|kutipan|paragraf)\s+(?:berikut|di\s+bawah(?:\s+ini)?)\b/i;
const LEADING_CHECKBOX_RE = /^(?:([☐□☑✓])|(\[\s*([xX✓]?)\s*\]))\s+/;

const QUESTION_TYPE_LABELS = {
  single: 'Pilihan Ganda',
  multiple: 'PG Kompleks',
  true_false: 'Benar / Salah',
  short: 'Isian Singkat'
};
const EXPLANATION_START_RE = /^(?:pembahasan|penjelasan|bahasan|solusi|explanation|keterangan)\s*[:=\-–—]\s*/i;
const RECAP_HEADING_RE = /^(?:daftar\s+)?(?:kunci(?:\s+jawaban)?|jawaban(?:\s+soal)?|pembahasan\s+(?:dan|&)\s+kunci(?:\s+jawaban)?|kunci\s+(?:dan|&)\s+pembahasan)\s*[:.\-–—]*$/i;
const STRONG_MID_HEADER_RE = /^(?:pilihlah\b|berilah\s+tanda\s+silang\b|petunjuk(?:\s+umum|\s+pengerjaan)?\b|bagian\s+[ivx\d]+\b|paket\s+(?:soal\s+)?(?:[a-d]|i{1,3}|iv|v|\d+)\s*(?:$|[:.\-–—])|soal\s+nomor\s+\d+\s*(?:s\.?d\.?|sampai|[-–—])\s*\d+)/i;
const STATEMENT_INTRO_RE = /(?:perhatikan|amatilah|bacalah|cermati|simaklah)\s+(?:pernyataan|data|langkah|ciri|hal|daftar|urutan|kalimat|gejala|informasi|fakta|peristiwa|manfaat|jenis(?:-jenis)?|contoh|faktor|unsur|komponen|peta|hasil\s+interpretasi|interpretasi|poin|aspek|tahap(?:an)?|prosedur|ketentuan|kriteria|karakteristik|dampak)(?:\s+[\w()/-]+){0,5}\s*(?:berikut|di\s+bawah|ini)\b|(?:menampilkan|menggabungkan|sebagai\s+berikut|adalah\s+sebagai\s+berikut|peta\s+tematik\s+seperti|manfaat\s+[^:]{0,40}:)\s*[:.]?\s*$/i;
const TABLE_INTRO_RE = /(?:perhatikan|amatilah|bacalah|cermati|simaklah|lihat(?:lah)?|berdasarkan|sesuai|dari)\s+(?:tabel|data|daftar|matriks|jadwal|rekap|hasil\s+pengamatan|informasi)|tabel\s+(?:berikut|di\s+bawah|ini)/i;
const DATA_TABLE_HEADER_RE = /^(?:no\.?|nomor|nama|nilai|data|frekuensi|jumlah|besaran|satuan|pernyataan|ciri(?:-ciri)?|tahun|bulan|hari|kelas|kelompok|jenis|suhu|waktu|jarak|kecepatan|massa|volume|skor|hasil|unsur|senyawa|rumus|kode|negara|kota|pasangan|kolom|baris|variabel|indikator|komponen|faktor|sumber|keterangan|objek|benda|zat|organ|fungsi|proses|tahap|percobaan|pengamatan|hewan|tumbuhan|planet|tokoh|peristiwa|dampak|manfaat|sifat|x|y|f|fi|xi)$/i;
const FOLLOWUP_QUESTION_RE = /^(?:(?:pernyataan|data|langkah|ciri|pasangan|nomor|urutan|kalimat|hal|objek|manfaat|kegiatan|ilustrasi|narasi)\s+(?:yang|di\s+atas|tersebut|sesuai)|dari\s+(?:pernyataan|data|ciri|langkah|tabel|gambar|ilustrasi|narasi)\s+(?:di\s+atas|tersebut)|berdasarkan\s+(?:stimulus|ilustrasi|narasi|kegiatan|tabel|data|gambar|pernyataan|hasil|interpretasi|peta|citra)\b|yang\s+(?:benar|tepat|salah|sesuai)\s+(?:adalah|ditunjukkan)|keduanya\s+menggambarkan\b|dalam\s+proses\s+desain\b|seorang\s+\w+\s+ingin\b)/i;

/* ---------- Pencocokan Pola Baris & Rekap ---------- */

function isHeaderOrInstruction(plainText, isHeading, strongOnly = false) {
  const clean = String(plainText || '').replace(/\s+/g, ' ').trim();
  if (!clean) return true;
  if (strongOnly) return STRONG_MID_HEADER_RE.test(clean);
  if (clean.endsWith('?')) return false;
  if (isHeading && !QUESTION_PREFIX_RE.test(clean)) return true;
  return CONFIG.HEADER_IGNORE_PATTERNS.some((re) => re.test(clean));
}

function looksLikeAllCapsTitle(plainText) {
  const clean = String(plainText || '').trim();
  if (!clean || clean.length > 70 || clean.endsWith('?')) return false;
  const letters = clean.replace(/[^A-Za-z]/g, '');
  return letters.length >= 4 && letters === letters.toUpperCase();
}

function getQuestionType(item) {
  if (item && QUESTION_TYPE_LABELS[item.type]) return item.type;
  if (item && Array.isArray(item.answerIndices) && item.answerIndices.length > 0) return 'multiple';
  if (item && Array.isArray(item.acceptedAnswers) && item.acceptedAnswers.length > 0) return 'short';
  return 'single';
}

function normalizeShortAnswer(value) {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function splitShortAnswers(rawText) {
  const seen = new Set();
  const result = [];
  String(rawText || '')
    .split(/[|;]/)
    .forEach((part) => {
      const cleaned = part.trim().replace(/\s+/g, ' ');
      const norm = cleaned.toLowerCase();
      if (cleaned && !seen.has(norm)) {
        seen.add(norm);
        result.push(cleaned);
      }
    });
  return result;
}

function matchTrueFalseWord(rawText) {
  const cleaned = String(rawText || '').trim().replace(/[.)!]+$/g, '').toLowerCase();
  if (cleaned === 'benar' || cleaned === 'true') return true;
  if (cleaned === 'salah' || cleaned === 'false') return false;
  return null;
}

function isTrueFalseOptions(options) {
  if (!Array.isArray(options) || options.length !== 2) return false;
  const set = new Set(options.map((o) => normalizeShortAnswer(o).replace(/[.)!]+$/g, '')));
  return (set.has('benar') && set.has('salah')) || (set.has('true') && set.has('false'));
}

function resolveTrueFalseIndex(options, boolVal) {
  if (Array.isArray(options) && options.length === 2) {
    const idx = options.findIndex((o) => matchTrueFalseWord(o) === boolVal);
    if (idx !== -1) return idx;
  }
  return boolVal ? 0 : 1;
}

function parseMultipleLetters(rawText) {
  const text = String(rawText || '').trim().replace(/[.\s]+$/g, '');
  if (!text) return null;

  let parts = null;
  if (/[,;&/]|\b(?:dan|and)\b/i.test(text)) {
    parts = text.split(/\s*(?:,|;|&|\/|\bdan\b|\band\b)\s*/i).filter(Boolean);
  } else if (/^\*?\s*[A-Ea-e]\s*[.)]?(?:\s+\*?\s*[A-Ea-e]\s*[.)]?)+$/.test(text)) {
    parts = text.split(/\s+/).filter(Boolean);
  }
  if (!parts || parts.length < 2) return null;

  const letters = [];
  for (const p of parts) {
    const m = p.trim().match(/^\*?\s*([A-Ea-e])\s*[.)]?$/);
    if (!m) return null;
    const upper = m[1].toUpperCase();
    if (!letters.includes(upper)) letters.push(upper);
  }
  return letters.length >= 2 ? letters : null;
}

function parseSingleLetter(rawText) {
  const m = String(rawText || '').trim().match(/^\*?\s*([A-Ea-e])(?=$|[\s.)\-–—:,])/i);
  return m ? m[1].toUpperCase() : '';
}

function matchSingleAnswerLine(plainText) {
  const clean = String(plainText || '').trim();
  if (/\d+\s*[.):\-=–—]\s*[A-Ea-e]/.test(clean)) return null;
  const match = clean.match(SINGLE_ANSWER_RE);
  return match ? match[1].toUpperCase() : null;
}

function matchAnswerLine(plainText) {
  const clean = String(plainText || '').trim();
  const shortMatch = clean.match(EXPLICIT_SHORT_ANSWER_RE);
  if (shortMatch) {
    return { forcedShort: true, rawValue: shortMatch[1].trim() };
  }
  // Cegah baris rekap "Kunci Jawaban: 1. B, 2. C" terbaca sebagai kunci satu soal
  if (/\d+\s*[.):\-=–—]\s*[A-Ea-e]/.test(clean)) return null;
  const match = clean.match(ANSWER_LINE_RE);
  if (!match) return null;
  return { forcedShort: false, rawValue: match[1].trim() };
}

function parsePassageNumbers(rangeStr) {
  const nums = new Set();
  String(rangeStr || '')
    .split(/\s*(?:,|&|\bdan\b)\s*/i)
    .forEach((seg) => {
      const rangeMatch = seg.trim().match(/^(\d{1,3})\s*(?:[-–—]|s\.?d\.?|sampai(?:\s+dengan)?|hingga)\s*(\d{1,3})$/i);
      if (rangeMatch) {
        const a = Number(rangeMatch[1]);
        const b = Number(rangeMatch[2]);
        if (a >= 1 && b >= a && (b - a) <= 50) {
          for (let n = a; n <= b; n += 1) nums.add(n);
        }
        return;
      }
      const single = seg.trim().match(/^(\d{1,3})$/);
      if (single) nums.add(Number(single[1]));
    });
  return Array.from(nums).sort((a, b) => a - b);
}

function matchPassageIntro(plainText) {
  const trimmed = String(plainText || '').trim();
  if (!trimmed || trimmed.length > 500) return null;
  if (QUESTION_PREFIX_RE.test(trimmed)) return null;

  const rangeMatch = trimmed.match(PASSAGE_RANGE_PART_RE);
  if (!rangeMatch) return null;

  const hasVerb = PASSAGE_VERB_RE.test(trimmed)
    || /^(?:teks|bacaan|wacana|kutipan|paragraf)\s+untuk\s+/i.test(trimmed)
    || /^untuk\s+(?:menjawab\s+)?(?:soal|pertanyaan)/i.test(trimmed);
  if (!hasVerb) return null;

  const numbers = parsePassageNumbers(rangeMatch[1]);
  if (numbers.length === 0) return null;

  let label = trimmed;
  let inlineBody = '';
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx !== -1 && colonIdx >= rangeMatch.index) {
    label = trimmed.slice(0, colonIdx).trim();
    inlineBody = trimmed.slice(colonIdx + 1).trim();
  }
  label = label.replace(/[:.\s]+$/, '').trim();
  return { label, numbers, inlineBody };
}

function stripLeadingCheckboxFromHtml(rawHtml) {
  const plain = htmlToPlainText(rawHtml);
  const cbMatch = plain.match(LEADING_CHECKBOX_RE);
  if (!cbMatch) return { html: rawHtml, checked: false };

  const checked = cbMatch[1] === '☑' || cbMatch[1] === '✓' || Boolean(cbMatch[3]);
  const doc = parseHtmlToDoc(rawHtml);
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  let remaining = cbMatch[0].length;
  while (remaining > 0) {
    const node = walker.nextNode();
    if (!node) break;
    const len = node.nodeValue.length;
    if (len <= remaining) {
      node.nodeValue = '';
      remaining -= len;
    } else {
      node.nodeValue = node.nodeValue.slice(remaining);
      remaining = 0;
    }
  }
  return { html: sanitizeHtml(serializeFragmentToHtml(doc.body)), checked };
}

function getPassageDisplayHtml(item) {
  return item.passageHtml ? sanitizeHtml(item.passageHtml) : escapeHtmlText(item.passage || '');
}

function matchExplanationStart(rawHtml) {
  const root = parseHtmlToDoc(rawHtml).body;
  const flat = getNodeFlatText(root);
  const leadingWs = flat.length - flat.trimStart().length;
  const match = flat.trimStart().match(EXPLANATION_START_RE);
  if (!match) return null;
  const bodyHtml = sliceHtmlByRange(root, leadingWs + match[0].length, flat.length);
  return {
    bodyHtml: sanitizeHtml(bodyHtml),
    bodyText: htmlToPlainText(bodyHtml)
  };
}

function matchQuestionStart(rawHtml) {
  const root = parseHtmlToDoc(rawHtml).body;
  const flat = getNodeFlatText(root);
  const leadingWs = flat.length - flat.trimStart().length;
  const match = flat.trimStart().match(QUESTION_PREFIX_RE);
  if (!match) return null;

  const explicitPrefixWord = Boolean(match[1]);
  const num = Number(match[2] || match[3]);
  const bodyHtml = sliceHtmlByRange(root, leadingWs + match[0].length, flat.length);
  return {
    number: Number.isFinite(num) ? num : null,
    explicitPrefixWord,
    bodyHtml: sanitizeHtml(bodyHtml),
    bodyText: htmlToPlainText(bodyHtml)
  };
}

function stripOptionStars(bodyRoot) {
  let hasStar = false;
  let flatTrim = getNodeFlatText(bodyRoot).trim();

  // Dukungan bintang di awal isi opsi (mis. "B. *Mars")
  if (flatTrim.length > 1 && /^\*\s*\S/.test(flatTrim)) {
    if (stripFirstMatchingChar(bodyRoot, '*')) {
      hasStar = true;
      flatTrim = getNodeFlatText(bodyRoot).trim();
    }
  }

  // Dukungan bintang di akhir isi opsi (mis. "C. JavaScript *"), hindari ekspresi "12 *"
  if (flatTrim.length > 1 && flatTrim.endsWith('*') && !/\d\s+\*$/.test(flatTrim)) {
    if (stripLastMatchingChar(bodyRoot, '*')) {
      hasStar = true;
    }
  }

  return hasStar;
}

function matchOptionPrefix(rawHtml) {
  const root = parseHtmlToDoc(rawHtml).body;
  const flat = getNodeFlatText(root);
  const leadingWs = flat.length - flat.trimStart().length;
  const match = flat.trimStart().match(OPTION_PREFIX_RE);
  if (!match) return null;

  const prefixEnd = leadingWs + match[0].length;
  const hasStartStar = match[1] === '*';
  const letter = match[2].toUpperCase();
  const optionIndex = letterToOptionIndex(letter);
  if (optionIndex === -1) return null;

  const fmt = analyzeOptionFormatting(rawHtml, prefixEnd);
  const bodyHtmlRaw = sliceHtmlByRange(root, prefixEnd, flat.length);
  const bodyRoot = parseHtmlToDoc(bodyHtmlRaw).body;
  const hasBodyStar = stripOptionStars(bodyRoot);

  const bodyHtml = sanitizeHtml(serializeFragmentToHtml(bodyRoot));
  return {
    letter,
    optionIndex,
    isCorrectMarked: hasStartStar || hasBodyStar,
    bodyHtml,
    bodyText: htmlToPlainText(bodyHtml),
    fmt
  };
}

/**
 * Memecah opsi horizontal dalam satu baris, mis.:
 * "A. Bandung   B. Jakarta   C. Surabaya   D. Medan"
 * sambil menjaga tag format inline (strong, u, sub, sup, em) tetap utuh.
 */
function splitHorizontalOptions(rawHtml, expectedStartIdx) {
  const root = parseHtmlToDoc(rawHtml).body;
  const flat = getNodeFlatText(root);
  const markerRe = /(^|[\s\u00a0;|])(\*?\s*([A-Ea-e])\s*[.)](?=[\s\u00a0]|$))/g;
  const candidates = [];
  let match;

  while ((match = markerRe.exec(flat)) !== null) {
    const sep = match[1] || '';
    const start = match.index + sep.length;
    const optionIndex = letterToOptionIndex(match[3]);
    if (optionIndex !== -1) {
      candidates.push({
        start,
        end: match.index + match[0].length,
        optionIndex,
        sep
      });
    }
  }

  if (candidates.length < 2) return null;
  if (flat.slice(0, candidates[0].start).trim() !== '') return null;

  const firstIdx = candidates[0].optionIndex;
  if (firstIdx !== 0 && firstIdx !== expectedStartIdx) return null;

  // Bentuk rantai huruf berurutan menaik (mis. A -> B -> C -> D)
  const chain = [candidates[0]];
  for (let i = 1; i < candidates.length; i += 1) {
    const prev = chain[chain.length - 1];
    if (candidates[i].optionIndex === prev.optionIndex + 1) {
      chain.push(candidates[i]);
    }
  }

  if (chain.length < 2) return null;

  // Cegah salah potong untuk kalimat biasa dengan 2 huruf tunggal (mis. "A. Vitamin B. baik")
  if (chain.length === 2) {
    const betweenRaw = flat.slice(chain[0].end, chain[1].start);
    const secondSepArea = flat.slice(Math.max(chain[0].end, chain[1].start - 4), chain[1].start);
    const hasWideSeparator = /(?: {2,}|\t|\u00a0{2,}|;|\|)/.test(secondSepArea);
    if (!hasWideSeparator) {
      const wordsBefore = betweenRaw.trim().split(/\s+/).filter(Boolean);
      const lastWord = (wordsBefore[wordsBefore.length - 1] || '').toLowerCase().replace(/[^a-z]/g, '');
      const tailText = flat.slice(chain[1].end).trim();
      if (NON_OPTION_PREV_WORDS.has(lastWord) || betweenRaw.length > 50 || tailText.length > 50) {
        return null;
      }
    }
  }

  const slices = [];
  for (let i = 0; i < chain.length; i += 1) {
    const segStart = chain[i].start;
    const segEnd = i + 1 < chain.length ? chain[i + 1].start : flat.length;
    const segHtml = sliceHtmlByRange(root, segStart, segEnd);
    if (segHtml) slices.push(segHtml);
  }
  return slices.length >= 2 ? slices : null;
}

/**
 * Mengurai pasangan rekap kunci jawaban, mis. "1. B, 2. C, 3-A, 4: D".
 */
function parseRecapPairsFromText(plainText, strictMode) {
  const clean = String(plainText || '').trim();
  if (!clean) return [];

  const body = clean.replace(/^(?:daftar\s+)?(?:kunci\s*jawaban|kunci|jawaban(?:\s*soal)?)\s*[:\-–—]\s*/i, '');
  const punctuatedRe = /(?:^|[\s,;|\t])(?:soal|no\.?)?\s*(\d{1,3})\s*[.):\-=–—]+\s*\*?\s*([A-Ea-e])(?=$|[\s,;|\t.,\-–—])/gi;
  const isPureSpacePairs = /^(?:(?:soal|no\.?)?\s*\d{1,3}\s+\*?[A-Ea-e](?:[\s,;|\t]+|$))+$/i.test(body);
  const pairRe = (strictMode || isPureSpacePairs)
    ? /(?:^|[\s,;|\t])(?:soal|no\.?)?\s*(\d{1,3})\s*(?:[.):\-=–—]+|\s+)\s*\*?\s*([A-Ea-e])(?=$|[\s,;|\t.,\-–—])/gi
    : punctuatedRe;
  const pairs = [];
  const consumedRanges = [];
  let m;

  while ((m = pairRe.exec(body)) !== null) {
    const num = Number(m[1]);
    const letter = m[2].toUpperCase();
    if (Number.isFinite(num) && num > 0 && letterToOptionIndex(letter) !== -1) {
      pairs.push({ number: num, letter, endPos: m.index + m[0].length });
      consumedRanges.push([m.index, m.index + m[0].length]);
    }
  }

  if (pairs.length === 0) return [];

  if (strictMode) {
    if (pairs.length < 2) return [];
    let consumedLen = 0;
    consumedRanges.forEach(([s, e]) => {
      consumedLen += e - s;
    });
    const strippedNoise = body.replace(/[\s,;|\t.]+/g, '');
    const matchRatio = strippedNoise.length > 0 ? consumedLen / body.length : 0;
    if (matchRatio < 0.72) return [];
  } else if (pairs.length === 1) {
    const rest = body.slice(pairs[0].endPos).replace(/^[\s\-–—:.)]+/, '').trim();
    if (rest && rest.length > 3) {
      pairs[0].noteText = rest;
    }
  }

  return pairs;
}

/* ---------- Ekstraksi Token Terstruktur dari HTML Mammoth ---------- */
