/* =========================================================
   KONVERTER OTOMATIS MULTI-FORMAT → DOCX (CLIENT-SIDE)
   Mendukung: .txt, .md, .html/.htm, .rtf, .pdf, .csv, .tsv, .json
   Termasuk pembangun file .docx murni JS (tanpa pustaka luar).
   ========================================================= */

const CONVERTER_SUPPORTED_EXTS = [
  '.docx', '.txt', '.md', '.html', '.htm', '.rtf', '.pdf', '.csv', '.tsv', '.json'
];

const PDFJS_CDN_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFJS_WORKER_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
let pdfJsLoadPromise = null;

function getFileExtension(fileName) {
  const name = String(fileName || '').toLowerCase().trim();
  const dotIdx = name.lastIndexOf('.');
  return dotIdx !== -1 ? name.slice(dotIdx) : '';
}

function getBaseFileName(fileName) {
  const ext = getFileExtension(fileName);
  const raw = ext ? String(fileName).slice(0, -ext.length) : String(fileName || 'kuis');
  return raw.replace(/[_-]+/g, ' ').trim() || 'Kuis Impor';
}

/* ---------- Lazy loader PDF.js ---------- */
function ensurePdfJsLoaded() {
  if (typeof window.pdfjsLib !== 'undefined') return Promise.resolve(true);
  if (pdfJsLoadPromise) return pdfJsLoadPromise;

  pdfJsLoadPromise = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = PDFJS_CDN_URL;
    script.async = true;
    script.onload = () => {
      if (typeof window.pdfjsLib !== 'undefined') {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
        resolve(true);
      } else {
        resolve(false);
      }
    };
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  }).finally(() => {
    if (typeof window.pdfjsLib === 'undefined') {
      pdfJsLoadPromise = null;
    }
  });

  return pdfJsLoadPromise;
}

/* ---------- Ekstraktor tiap format ---------- */

async function extractTextFromPdf(file) {
  const ok = await ensurePdfJsLoaded();
  if (!ok) {
    throw new Error('Pustaka pembaca PDF (pdf.js) gagal dimuat. Sambungkan ke internet lalu coba lagi.');
  }
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const pageLines = [];

  for (let p = 1; p <= pdf.numPages; p += 1) {
    const page = await pdf.getPage(p);
    const textContent = await page.getTextContent();
    const lines = [];
    let currentLine = '';
    let lastY = null;

    for (const item of textContent.items) {
      if (!('str' in item)) continue;
      const y = Array.isArray(item.transform) ? Math.round(item.transform[5]) : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = item.str;
      } else {
        currentLine += (currentLine && !currentLine.endsWith(' ') && !item.str.startsWith(' ') ? ' ' : '') + item.str;
      }
      if (item.hasEOL) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = '';
        lastY = null;
      } else {
        lastY = y;
      }
    }
    if (currentLine.trim()) lines.push(currentLine.trim());
    if (lines.length > 0) pageLines.push(...lines);
  }

  return pageLines.join('\n');
}

function rtfToPlainText(rtfRaw) {
  let text = String(rtfRaw || '');
  // Hapus grup header/font/color/stylesheet yang bukan isi teks
  text = text.replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object|header|footer|generator)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/gi, ' ');
  // Decode karakter Unicode \uN?
  text = text.replace(/\\u(-?\d+)\??/g, (_, codeStr) => {
    let code = Number(codeStr);
    if (code < 0) code += 65536;
    return String.fromCharCode(code);
  });
  // Decode hex \'xx (Windows-1252 / Latin-1)
  text = text.replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  // Kontrol baris & spasi
  text = text.replace(/\\(?:par|line)\b\s?/g, '\n');
  text = text.replace(/\\tab\b\s?/g, '\t');
  text = text.replace(/\\~/g, ' ');
  text = text.replace(/\\-/g, '');
  text = text.replace(/\\([\\{}])/g, '$1');
  // Buang kontrol word & kurung kurawal tersisa
  text = text.replace(/\\[a-zA-Z]+-?\d*\s?/g, '');
  text = text.replace(/[{}]/g, '');
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

function parseDelimitedRows(text, delimiter) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function rowsToQuizTextLines(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const header = rows[0].map((h) => h.toLowerCase().trim());
  const looksLikeHeader = header.some((h) => /(?:pertanyaan|soal|question|kunci|jawaban|answer|opsi|option)/i.test(h));
  const dataRows = looksLikeHeader ? rows.slice(1) : rows;
  const lines = [];

  dataRows.forEach((cols, idx) => {
    const qText = (cols[0] || '').trim();
    if (!qText) return;
    lines.push(`${idx + 1}. ${qText}`);

    // Jika format 2 kolom: Soal | Kunci
    if (cols.length === 2) {
      if (cols[1]) lines.push(`Kunci: ${cols[1]}`);
      return;
    }

    // Asumsi umum: Soal | A | B | C | D | (E) | Kunci | (Pembahasan)
    // Deteksi kolom dengan header jika tersedia
    let optCols = [];
    let keyVal = '';
    let expVal = '';

    if (looksLikeHeader) {
      header.forEach((h, ci) => {
        const val = (cols[ci] || '').trim();
        if (!val) return;
        if (/^(?:opsi\s*)?[a-e]$/i.test(h) || /^option\s*[a-e]$/i.test(h)) {
          optCols.push(val);
        } else if (/kunci|jawaban|answer|key/i.test(h)) {
          keyVal = val;
        } else if (/pembahasan|penjelasan|explanation|note/i.test(h)) {
          expVal = val;
        }
      });
    } else {
      const rest = cols.slice(1);
      // Cari dari belakang apakah ada kolom kunci (A-E / Benar / Salah)
      let keyIdx = -1;
      for (let i = rest.length - 1; i >= 0; i -= 1) {
        const v = rest[i].trim();
        if (v && (/^[A-Ea-e](?:\s*[,;&/dan\s]\s*[A-Ea-e])*$/i.test(v) || /^(?:benar|salah|true|false)$/i.test(v))) {
          keyIdx = i;
          break;
        }
      }
      if (keyIdx !== -1) {
        optCols = rest.slice(0, keyIdx).filter(Boolean);
        keyVal = rest[keyIdx];
        expVal = rest.slice(keyIdx + 1).filter(Boolean).join(' ');
      } else {
        optCols = rest.filter(Boolean);
      }
    }

    optCols.slice(0, CONFIG.OPTION_LABELS.length).forEach((opt, oi) => {
      lines.push(`${CONFIG.OPTION_LABELS[oi]}. ${opt}`);
    });
    if (keyVal) lines.push(`Kunci: ${keyVal}`);
    if (expVal) lines.push(`Pembahasan: ${expVal}`);
    lines.push('');
  });

  return lines;
}

function normalizeJsonToDraftQuestions(parsedJson) {
  const list = Array.isArray(parsedJson)
    ? parsedJson
    : (parsedJson && Array.isArray(parsedJson.questions) ? parsedJson.questions : null);
  if (!list || list.length === 0) return { title: '', questions: [] };
  const title = parsedJson && typeof parsedJson.title === 'string' ? parsedJson.title.trim() : '';
  return { title, questions: list };
}

function draftQuestionsToPlainLines(items) {
  const lines = [];
  (items || []).forEach((item, idx) => {
    const qType = getQuestionType(item);
    const num = idx + 1;
    const passage = htmlToPlainText(item.passageHtml || item.passage || '').trim();
    if (passage) {
      lines.push(item.passageLabel || `Bacalah teks berikut untuk soal nomor ${num}`);
      lines.push(passage);
    }

    const qText = htmlToPlainText(item.questionHtml || item.question || '').replace(/\n+/g, ' ').trim();
    lines.push(`${num}. ${qText}`);

    if (qType === 'short') {
      const ans = Array.isArray(item.acceptedAnswers) ? item.acceptedAnswers.join(' | ') : '';
      lines.push(`Isian: ${ans}`);
    } else if (qType === 'true_false') {
      const ansLabel = item.answerIndex === 1 ? 'Salah' : 'Benar';
      lines.push(`Kunci: ${ansLabel}`);
    } else {
      const opts = Array.isArray(item.options) ? item.options : [];
      const optsHtml = Array.isArray(item.optionsHtml) ? item.optionsHtml : [];
      opts.forEach((opt, oi) => {
        const label = CONFIG.OPTION_LABELS[oi] || String(oi + 1);
        const optText = htmlToPlainText(optsHtml[oi] || opt || '').replace(/\n+/g, ' ').trim();
        lines.push(`${label}. ${optText}`);
      });

      if (qType === 'multiple' && Array.isArray(item.answerIndices) && item.answerIndices.length > 0) {
        const letters = item.answerIndices
          .filter((i) => Number.isInteger(i) && i >= 0 && i < CONFIG.OPTION_LABELS.length)
          .map((i) => CONFIG.OPTION_LABELS[i]);
        if (letters.length > 0) lines.push(`Kunci: ${letters.join(', ')}`);
      } else if (Number.isInteger(item.answerIndex) && item.answerIndex >= 0 && item.answerIndex < CONFIG.OPTION_LABELS.length) {
        lines.push(`Kunci: ${CONFIG.OPTION_LABELS[item.answerIndex]}`);
      }
    }

    const exp = htmlToPlainText(item.explanationHtml || item.explanation || '').replace(/\n+/g, ' ').trim();
    if (exp) lines.push(`Pembahasan: ${exp}`);
    lines.push('');
  });
  return lines;
}

/* ---------- Pembangun File .docx Murni JS (ZIP Store tanpa dependensi) ---------- */

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    // Buang karakter kontrol XML ilegal (selain tab, LF, CR)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Bytes(bytes) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function buildStoredZipBlob(entries) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  entries.forEach(({ name, content }) => {
    const nameBytes = encoder.encode(name);
    const dataBytes = content instanceof Uint8Array ? content : encoder.encode(content);
    const crc = crc32Bytes(dataBytes);
    const size = dataBytes.length;

    // Local file header (30 bytes + name)
    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true); // store (tanpa kompresi)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);

    localParts.push(lh, dataBytes);

    // Central directory header (46 bytes + name)
    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);

    centralParts.push(ch);
    offset += lh.length + dataBytes.length;
  });

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...localParts, ...centralParts, eocd], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  });
}

function buildDocxBlobFromLines(lines, docTitle = '') {
  const paragraphs = [];
  if (docTitle) {
    paragraphs.push(
      `<w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${escapeXml(docTitle)}</w:t></w:r></w:p>`
    );
  }
  (lines || []).forEach((line) => {
    const clean = String(line ?? '').replace(/\r/g, '');
    if (!clean.trim()) {
      paragraphs.push('<w:p/>');
    } else {
      paragraphs.push(
        `<w:p><w:r><w:t xml:space="preserve">${escapeXml(clean)}</w:t></w:r></w:p>`
      );
    }
  });

  const documentXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:body>${paragraphs.join('')}<w:sectPr/></w:body></w:document>`;

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '</Types>';

  const relsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>';

  return buildStoredZipBlob([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: relsXml },
    { name: 'word/document.xml', content: documentXml }
  ]);
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadValidatorDraftAsDocx() {
  if (!state.validatorDraft || !Array.isArray(state.validatorDraft.items) || state.validatorDraft.items.length === 0) {
    showValidatorStatus('Belum ada soal di pratinjau untuk diekspor ke .docx.', 'error');
    return;
  }
  const title = (state.validatorDraft.title || 'Kuis Sketch').trim();
  const lines = draftQuestionsToPlainLines(state.validatorDraft.items);
  const blob = buildDocxBlobFromLines(lines, title);
  const safeName = title.toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'kuis-sketch';
  downloadBlob(blob, `${safeName}.docx`);
  showValidatorStatus(`File "${safeName}.docx" berhasil dibuat dan diunduh.`, 'success');
}

/* ---------- Router Konversi Otomatis untuk File Non-DOCX ---------- */

async function handleNonDocxFile(file, source = 'home') {
  const showMsg = source === 'validator' ? showValidatorStatus : showStatus;
  const ext = getFileExtension(file.name);

  if (ext === '.doc') {
    showMsg(
      'Format .doc lama (Word 97–2003) tidak dapat dibaca langsung di browser. Simpan ulang sebagai .docx di Word/Google Docs, atau unggah versi .pdf / .txt / .rtf.',
      'error'
    );
    return;
  }

  if (!CONVERTER_SUPPORTED_EXTS.includes(ext)) {
    showMsg(
      `Format "${ext || 'tanpa ekstensi'}" belum didukung. Gunakan .docx, .pdf, .txt, .md, .html, .rtf, .csv, .tsv, atau .json.`,
      'error'
    );
    return;
  }

  showMsg(`Mengonversi otomatis "${file.name}" ke format DOCX...`, 'success');

  try {
    let cleanTitle = getBaseFileName(file.name);
    let parsed = null;
    let directDraftQuestions = null;

    if (ext === '.json') {
      const rawJson = JSON.parse(await file.text());
      const normalized = normalizeJsonToDraftQuestions(rawJson);
      if (normalized.title) cleanTitle = normalized.title;
      directDraftQuestions = normalized.questions;
    } else if (ext === '.csv' || ext === '.tsv') {
      const rawText = await file.text();
      const delimiter = ext === '.tsv' ? '\t' : (rawText.includes(';') && !rawText.includes(',') ? ';' : ',');
      const rows = parseDelimitedRows(rawText, delimiter);
      const lines = rowsToQuizTextLines(rows);
      parsed = parseDocxText(lines.join('\n'), { includeInvalid: true });
    } else if (ext === '.html' || ext === '.htm') {
      const rawHtml = await file.text();
      parsed = parseDocxText(rawHtml, { includeInvalid: true });
    } else if (ext === '.rtf') {
      const plain = rtfToPlainText(await file.text());
      parsed = parseDocxText(plain, { includeInvalid: true });
    } else if (ext === '.pdf') {
      const plain = await extractTextFromPdf(file);
      parsed = parseDocxText(plain, { includeInvalid: true });
    } else {
      // .txt / .md
      const plain = await file.text();
      parsed = parseDocxText(plain, { includeInvalid: true });
    }

    const draftItems = directDraftQuestions || (parsed && parsed.draftQuestions) || [];
    if (draftItems.length === 0) {
      showMsg(
        `File "${file.name}" berhasil dibaca, tetapi belum ada blok soal yang terdeteksi. Pastikan formatnya memuat pertanyaan, opsi A–E, dan baris Kunci/ANS.`,
        'error'
      );
      return;
    }

    const convertedFileName = `${cleanTitle}.docx`;
    setValidatorDraft(cleanTitle || 'Kuis Hasil Konversi', convertedFileName, draftItems, null, 'converted');
    saveValidatorDraftNow();

    const total = state.validatorDraft.items.length;
    const readyCount = state.validatorDraft.items.filter((item) => validateDraftQuestion(item).isValid).length;
    const issueCount = total - readyCount;

    navigateTo('alat-validator');

    let message = `Otomatis dikonversi dari "${file.name}" (${ext.toUpperCase()} → DOCX): ${total} blok terbaca (${readyCount} soal siap`;
    if (issueCount > 0) {
      message += `, ${issueCount} perlu diperbaiki`;
    }
    message += '). Klik "Unduh .docx" bila ingin menyimpan file hasilnya.';
    showValidatorStatus(message, issueCount > 0 ? 'warning' : 'success');
  } catch (error) {
    console.error('Gagal mengonversi file:', error);
    showMsg(
      error && error.message
        ? error.message
        : `Terjadi kendala saat mengonversi "${file.name}". Pastikan file tidak rusak.`,
      'error'
    );
  }
}
