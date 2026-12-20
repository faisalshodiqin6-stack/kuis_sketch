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

function cropCanvasBandToJpeg(srcCanvas, yTopPx, yBottomPx, xLeftPx = 0, xRightPx = srcCanvas.width, opts = {}) {
  const padY = Number.isFinite(opts.padY) ? opts.padY : 4;
  const padX = Number.isFinite(opts.padX) ? opts.padX : 4;
  const trimPad = Number.isFinite(opts.trimPad) ? opts.trimPad : 6;
  const sy = Math.max(0, Math.floor(yTopPx - padY));
  const ey = Math.min(srcCanvas.height, Math.ceil(yBottomPx + padY));
  const sx = Math.max(0, Math.floor(xLeftPx - padX));
  const ex = Math.min(srcCanvas.width, Math.ceil(xRightPx + padX));
  const sw = ex - sx;
  const sh = ey - sy;
  if (sw < 12 || sh < 12) return '';

  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  const imgData = srcCtx.getImageData(sx, sy, sw, sh);
  const d = imgData.data;

  // Cari batas non-putih agar potongan gambar rapat & rapi (bebas margin kosong berlebih)
  let minX = sw;
  let minY = sh;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < sh; y += 1) {
    const rowOff = y * sw * 4;
    for (let x = 0; x < sw; x += 1) {
      const idx = rowOff + x * 4;
      // Anggap bukan putih jika salah satu channel < 238
      if (d[idx] < 238 || d[idx + 1] < 238 || d[idx + 2] < 238) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX === -1 || maxY === -1) return '';

  const tx = Math.max(0, minX - trimPad);
  const ty = Math.max(0, minY - trimPad);
  const tw = Math.min(sw - tx, (maxX - minX + 1) + trimPad * 2);
  const th = Math.min(sh - ty, (maxY - minY + 1) + trimPad * 2);
  if (tw < 8 || th < 8) return '';

  // Batasi lebar maksimum sesuai konfigurasi gambar agar ringan di IndexedDB
  const maxW = (typeof CONFIG !== 'undefined' && CONFIG.IMAGE_MAX_DIM) ? CONFIG.IMAGE_MAX_DIM : 960;
  const scale = tw > maxW ? maxW / tw : 1;
  const outW = Math.max(1, Math.round(tw * scale));
  const outH = Math.max(1, Math.round(th * scale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d');
  outCtx.fillStyle = '#FFFFFF';
  outCtx.fillRect(0, 0, outW, outH);
  outCtx.drawImage(srcCanvas, sx + tx, sy + ty, tw, th, 0, 0, outW, outH);

  const quality = (typeof CONFIG !== 'undefined' && CONFIG.IMAGE_JPEG_QUALITY) ? CONFIG.IMAGE_JPEG_QUALITY : 0.78;
  return outCanvas.toDataURL('image/jpeg', quality);
}

function hasNonWhiteInkInBand(srcCanvas, yTopPx, yBottomPx, xLeftPx = 0, xRightPx = srcCanvas.width) {
  const sy = Math.max(0, Math.floor(yTopPx));
  const ey = Math.min(srcCanvas.height, Math.ceil(yBottomPx));
  const sx = Math.max(0, Math.floor(xLeftPx));
  const ex = Math.min(srcCanvas.width, Math.ceil(xRightPx));
  const sw = ex - sx;
  const sh = ey - sy;
  if (sw < 20 || sh < 18) return false;

  const ctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  const data = ctx.getImageData(sx, sy, sw, sh).data;
  let darkPixels = 0;
  // Sampling langkah 2 piksel agar cepat
  for (let y = 0; y < sh; y += 2) {
    const rowOff = y * sw * 4;
    for (let x = 0; x < sw; x += 2) {
      const idx = rowOff + x * 4;
      if (data[idx] < 225 || data[idx + 1] < 225 || data[idx + 2] < 225) {
        darkPixels += 1;
        if (darkPixels >= 35) return true;
      }
    }
  }
  return false;
}

function stripPdfPtsSuffix(text) {
  return String(text || '')
    .replace(/\s+\bPTS\s*[:=]\s*\d+(?:[.,]\d+)?\s*$/i, '')
    .trim();
}

function parsePdfBareOptionLine(text) {
  const clean = String(text || '').trim();
  // Format ber-tanda baca (A. ... / A) ...)
  const punct = clean.match(/^(\*?)\s*([A-Ea-e])\s*[.)]\s*(.*)$/);
  if (punct) {
    return { letter: punct[2].toUpperCase(), body: punct[3].trim(), hasPunct: true };
  }
  // Format ExamView / Word tanpa titik: "A", "A  15°", "A Sisi PQ..."
  const bare = clean.match(/^([A-E])(?:\s+(.*))?$/);
  if (bare) {
    return { letter: bare[1].toUpperCase(), body: (bare[2] || '').trim(), hasPunct: false };
  }
  return null;
}

function lineLooksLikeMissingMath(text) {
  const t = String(text || '').trim();
  if (!t) return false;
  // Hanya cocokkan baris yang benar-benar kehilangan rumus (celah kosong / "sama dengan" tanpa rumus),
  // hindari false positive seperti "240° jika dinyatakan dalam radian sama dengan ...".
  return (
    /^\d{1,3}[.)]\s+jika\b/i.test(t) ||
    /\bdengan\s+(?:[.,;]|$)/i.test(t) && !/\bsama\s+dengan\b/i.test(t) ||
    /\b(?:nilai|hasil|besar|panjang)\s+dari\s*(?:adalah|sama\s+dengan|[.,;:]|$)/i.test(t) ||
    /\b(?:hasil|nilai)\s+dari\s+(?:operasi|bentuk|persamaan)\b[^=]{0,25}\badalah\b/i.test(t) ||
    /^\s*adalah\s*(?:\.{2,}|…)/i.test(t) ||
    /=\s*(?:[.,;]|dan\b|maka\b|$)/i.test(t) ||
    /\bdiketahui\s+siku/i.test(t) ||
    /\bsudut\s*\(/i.test(t)
  );
}

async function extractHtmlFromPdf(file) {
  const ok = await ensurePdfJsLoaded();
  if (!ok) {
    throw new Error('Pustaka pembaca PDF (pdf.js) gagal dimuat. Sambungkan ke internet lalu coba lagi.');
  }
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const htmlBlocks = [];
  const renderScale = 1.6;
  const expectedOptLetters = ['A', 'B', 'C', 'D', 'E'];
  let inOptionBlock = false;
  let nextExpectedOptIdx = 0;

  for (let p = 1; p <= pdf.numPages; p += 1) {
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: renderScale });

    // Render halaman ke canvas agar rumus & gambar diagram bisa dipotong otomatis
    const pageCanvas = document.createElement('canvas');
    pageCanvas.width = Math.ceil(viewport.width);
    pageCanvas.height = Math.ceil(viewport.height);
    const pageCtx = pageCanvas.getContext('2d');
    pageCtx.fillStyle = '#FFFFFF';
    pageCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
    await page.render({ canvasContext: pageCtx, viewport }).promise;

    const textContent = await page.getTextContent();
    // Kelompokkan item teks menjadi baris berdasarkan koordinat Y
    const rawLines = [];
    for (const item of textContent.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const tx = viewport.transform;
      // Konversi titik PDF ke koordinat piksel viewport
      const pdfX = item.transform[4];
      const pdfY = item.transform[5];
      const ptH = Math.abs(item.height || item.transform[3] || 11);
      const vx = tx[0] * pdfX + tx[2] * pdfY + tx[4];
      const vy = tx[1] * pdfX + tx[3] * pdfY + tx[5];
      const topPx = vy - ptH * renderScale;
      const botPx = vy + 3 * renderScale;
      const rightPx = vx + Math.max(0, (item.width || 0) * renderScale);

      let line = rawLines.find((l) => Math.abs(l.vy - vy) <= 6 * renderScale);
      if (!line) {
        line = { vy, topPx, botPx, minX: vx, maxX: rightPx, items: [] };
        rawLines.push(line);
      }
      line.items.push({ x: vx, rightX: rightPx, str: item.str });
      line.topPx = Math.min(line.topPx, topPx);
      line.botPx = Math.max(line.botPx, botPx);
      line.minX = Math.min(line.minX, vx);
      line.maxX = Math.max(line.maxX, rightPx);
    }

    rawLines.sort((a, b) => a.vy - b.vy);
    const lines = rawLines.map((l) => {
      l.items.sort((a, b) => a.x - b.x);
      let text = '';
      for (let i = 0; i < l.items.length; i += 1) {
        const cur = l.items[i];
        if (i > 0) {
          const prev = l.items[i - 1];
          const gap = cur.x - prev.rightX;
          if (gap > 2 && !text.endsWith(' ') && !cur.str.startsWith(' ')) {
            text += ' ';
          }
        }
        text += cur.str;
      }
      return {
        text: text.replace(/\s+/g, ' ').trim(),
        topPx: l.topPx,
        botPx: l.botPx,
        minX: l.minX,
        maxX: l.maxX
      };
    }).filter((l) => l.text);

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const prevLine = i > 0 ? lines[i - 1] : null;
      const nextLine = i + 1 < lines.length ? lines[i + 1] : null;
      const cleanNoPts = stripPdfPtsSuffix(line.text);

      // Deteksi baris kunci jawaban (ANS: B   PTS: 1)
      if (/^(?:kunci\s*jawaban|jawaban(?:\s*yang\s*benar)?|kunci|answer|ans)\s*[:=\-–—]/i.test(cleanNoPts)) {
        inOptionBlock = false;
        nextExpectedOptIdx = 0;
        htmlBlocks.push(`<p>${escapeHtmlText(cleanNoPts)}</p>`);
        continue;
      }

      // Deteksi awal soal bernomor baru (reset urutan opsi)
      if (/^\d{1,3}\s*[.)]\s+/.test(cleanNoPts) && !/^[A-E]/.test(cleanNoPts)) {
        inOptionBlock = false;
        nextExpectedOptIdx = 0;
        const missingMath = lineLooksLikeMissingMath(cleanNoPts);
        if (missingMath) {
          const cropEndY = nextLine ? Math.min(nextLine.topPx - 2, line.botPx + 42) : line.botPx + 42;
          const cropUrl = cropCanvasBandToJpeg(pageCanvas, line.topPx - 14, cropEndY, 0, pageCanvas.width);
          htmlBlocks.push(`<p>${escapeHtmlText(cleanNoPts)}</p>`);
          if (cropUrl) htmlBlocks.push(`<p><img src="${cropUrl}" alt="Persamaan soal" /></p>`);
        } else {
          htmlBlocks.push(`<p>${escapeHtmlText(cleanNoPts)}</p>`);
        }
        // Cek apakah tepat di bawah baris soal terdapat gambar diagram/segitiga
        if (nextLine && nextLine.topPx - line.botPx > 55) {
          if (hasNonWhiteInkInBand(pageCanvas, line.botPx + 8, nextLine.topPx - 6, 0, pageCanvas.width)) {
            const figUrl = cropCanvasBandToJpeg(pageCanvas, line.botPx + 4, nextLine.topPx - 4, 0, pageCanvas.width);
            if (figUrl) htmlBlocks.push(`<p><img src="${figUrl}" alt="Gambar soal" /></p>`);
          }
        }
        continue;
      }

      // Deteksi opsi A–E (mendukung ExamView tanpa titik/kurung maupun nilai berupa gambar rumus)
      const opt = parsePdfBareOptionLine(cleanNoPts);
      const isExpectedBareOpt =
        opt &&
        (opt.hasPunct ||
          (opt.letter === 'A' && !inOptionBlock && (!opt.body || /^[\d\-+(]|sisi\b/i.test(opt.body) || (nextLine && /^B(?:\s|$|[.)])/.test(nextLine.text)))) ||
          (inOptionBlock && opt.letter === expectedOptLetters[nextExpectedOptIdx]));

      if (isExpectedBareOpt) {
        inOptionBlock = true;
        const optIdx = expectedOptLetters.indexOf(opt.letter);
        nextExpectedOptIdx = optIdx >= 0 ? optIdx + 1 : nextExpectedOptIdx + 1;

        if (opt.body) {
          htmlBlocks.push(`<p>${escapeHtmlText(`${opt.letter}. ${opt.body}`)}</p>`);
        } else {
          // Nilai opsi tidak terbaca sebagai teks (biasanya gambar pecahan/akar/sudut!).
          // Potong area ketat di sebelah kanan huruf opsi hingga tepat di atas baris opsi berikutnya
          // agar tidak ikut memotong huruf opsi atau pecahan dari baris di atasnya.
          const isPrevAnotherOpt = prevLine && parsePdfBareOptionLine(stripPdfPtsSuffix(prevLine.text)) !== null;
          const safeTopFloor = prevLine ? prevLine.botPx + (isPrevAnotherOpt ? 18 : 6) : 0;
          const cropTop = Math.max(safeTopFloor, line.topPx - 2);
          const cropBot = nextLine
            ? Math.max(cropTop + 18, nextLine.topPx - 2)
            : Math.min(pageCanvas.height, line.botPx + 56);
          const optXStart = Math.min(pageCanvas.width - 20, line.maxX + 8);
          const imgUrl = cropCanvasBandToJpeg(pageCanvas, cropTop, cropBot, optXStart, pageCanvas.width, {
            padX: 0,
            padY: 0,
            trimPad: 4
          });
          if (imgUrl) {
            htmlBlocks.push(`<p>${opt.letter}. <img src="${imgUrl}" alt="Opsi ${opt.letter}" /></p>`);
          } else {
            htmlBlocks.push(`<p>${opt.letter}. </p>`);
          }
        }
        continue;
      }

      // Abaikan header/footer pendek yang bukan opsi
      if (/^(?:multiple\s+choice|pilihan\s+ganda)$/i.test(cleanNoPts)) {
        continue;
      }

      // Baris teks biasa (lanjutan soal) + cek apakah ada diagram di bawahnya
      const missingMath = lineLooksLikeMissingMath(cleanNoPts);
      htmlBlocks.push(`<p>${escapeHtmlText(cleanNoPts)}</p>`);
      if (missingMath) {
        const cropEndY = nextLine ? Math.min(nextLine.topPx - 2, line.botPx + 36) : line.botPx + 36;
        const cropUrl = cropCanvasBandToJpeg(pageCanvas, line.topPx - 12, cropEndY, 0, pageCanvas.width);
        if (cropUrl) htmlBlocks.push(`<p><img src="${cropUrl}" alt="Persamaan soal" /></p>`);
      }
      if (nextLine && nextLine.topPx - line.botPx > 55) {
        if (hasNonWhiteInkInBand(pageCanvas, line.botPx + 8, nextLine.topPx - 6, 0, pageCanvas.width)) {
          const figUrl = cropCanvasBandToJpeg(pageCanvas, line.botPx + 4, nextLine.topPx - 4, 0, pageCanvas.width);
          if (figUrl) htmlBlocks.push(`<p><img src="${figUrl}" alt="Gambar soal" /></p>`);
        }
      }
    }

    // Cek sisa gambar di bagian bawah halaman (mis. soal berakhir di akhir halaman lalu diagram di bawahnya)
    if (lines.length > 0) {
      const last = lines[lines.length - 1];
      if (pageCanvas.height - last.botPx > 60) {
        if (hasNonWhiteInkInBand(pageCanvas, last.botPx + 8, pageCanvas.height - 8, 0, pageCanvas.width)) {
          const tailFig = cropCanvasBandToJpeg(pageCanvas, last.botPx + 4, pageCanvas.height - 4, 0, pageCanvas.width);
          if (tailFig) htmlBlocks.push(`<p><img src="${tailFig}" alt="Gambar soal" /></p>`);
        }
      }
    }
  }

  return htmlBlocks.join('');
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

/* ---------- Pindai Gambar Rumus → Teks Lambang via Vercel AI Vision ---------- */

async function ocrMathImageViaApi(dataUrl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  let res;
  try {
    res = await fetch('/api/ocr-math', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageDataUrl: dataUrl }),
      signal: controller.signal
    });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      const timeoutErr = new Error('Waktu tunggu pemindaian habis (timeout 30 detik).');
      timeoutErr.status = 504;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (!res.ok) {
    const errMsg = (payload && payload.error) || `Endpoint /api/ocr-math merespons status ${res.status}.`;
    const err = new Error(errMsg);
    err.status = res.status;
    throw err;
  }
  return payload || { isDiagram: true, text: '' };
}

function collectDataImagesFromHtml(html) {
  const doc = parseHtmlToDoc(html || '');
  return Array.from(doc.body.querySelectorAll('img'))
    .map((img) => img.getAttribute('src') || '')
    .filter((src) => /^data:image\/(?:jpeg|jpg|png|webp);base64,/i.test(src));
}

function replaceImageSrcWithTextInHtml(html, targetSrc, text) {
  const doc = parseHtmlToDoc(html || '');
  let replaced = false;
  doc.body.querySelectorAll('img').forEach((img) => {
    if (!replaced && img.getAttribute('src') === targetSrc) {
      const textNode = doc.createTextNode(` ${text} `);
      img.replaceWith(textNode);
      replaced = true;
    }
  });
  return sanitizeHtml(serializeFragmentToHtml(doc.body));
}

async function scanDraftMathImagesWithAI() {
  if (!state.validatorDraft || !Array.isArray(state.validatorDraft.items) || state.validatorDraft.items.length === 0) {
    showValidatorStatus('Belum ada soal di pratinjau untuk dipindai rumusnya.', 'error');
    return;
  }

  // Kumpulkan semua tugas gambar dari teks soal & opsi
  const tasks = [];
  state.validatorDraft.items.forEach((item, itemIdx) => {
    collectDataImagesFromHtml(item.questionHtml).forEach((src) => {
      tasks.push({ itemIdx, field: 'question', optIdx: -1, src });
    });
    if (Array.isArray(item.optionsHtml)) {
      item.optionsHtml.forEach((optHtml, optIdx) => {
        collectDataImagesFromHtml(optHtml).forEach((src) => {
          tasks.push({ itemIdx, field: 'option', optIdx, src });
        });
      });
    }
  });

  if (tasks.length === 0) {
    showValidatorStatus('Tidak ada gambar rumus yang perlu dipindai di draf ini.', 'warning');
    return;
  }

  const btn = el.validatorOcrMathBtn;
  if (btn) {
    btn.disabled = true;
    btn.dataset.origLabel = btn.textContent;
    btn.textContent = 'Memindai...';
  }

  let done = 0;
  let converted = 0;
  let diagrams = 0;
  let failed = 0;
  let fatalErrorMsg = '';
  let aborted = false;
  const CONCURRENCY = 4;

  try {
    let cursor = 0;
    async function worker() {
      while (!aborted && cursor < tasks.length) {
        const myIdx = cursor;
        cursor += 1;
        const task = tasks[myIdx];
        try {
          const result = await ocrMathImageViaApi(task.src);
          if (result && !result.isDiagram && result.text) {
            const item = state.validatorDraft.items[task.itemIdx];
            if (item) {
              if (task.field === 'question') {
                item.questionHtml = replaceImageSrcWithTextInHtml(item.questionHtml, task.src, result.text);
                item.question = htmlToPlainText(item.questionHtml);
              } else if (task.field === 'option' && task.optIdx >= 0) {
                item.optionsHtml[task.optIdx] = replaceImageSrcWithTextInHtml(item.optionsHtml[task.optIdx], task.src, result.text);
                item.options[task.optIdx] = htmlToPlainText(item.optionsHtml[task.optIdx]);
              }
              converted += 1;
            }
          } else {
            diagrams += 1;
          }
        } catch (err) {
          // Jangan batalkan seluruh batch jika hanya 503/504 sementara — coba ulang 1 kali setelah jeda singkat
          if (err && (err.status === 503 || err.status === 504)) {
            try {
              await new Promise((r) => setTimeout(r, 1200));
              const retryResult = await ocrMathImageViaApi(task.src);
              if (retryResult && !retryResult.isDiagram && retryResult.text) {
                const item = state.validatorDraft.items[task.itemIdx];
                if (item) {
                  if (task.field === 'question') {
                    item.questionHtml = replaceImageSrcWithTextInHtml(item.questionHtml, task.src, retryResult.text);
                    item.question = htmlToPlainText(item.questionHtml);
                  } else if (task.field === 'option' && task.optIdx >= 0) {
                    item.optionsHtml[task.optIdx] = replaceImageSrcWithTextInHtml(item.optionsHtml[task.optIdx], task.src, retryResult.text);
                    item.options[task.optIdx] = htmlToPlainText(item.optionsHtml[task.optIdx]);
                  }
                  converted += 1;
                }
              } else {
                diagrams += 1;
              }
              continue;
            } catch (retryErr) {
              err = retryErr;
            }
          }
          failed += 1;
          if (err && [400, 401, 403, 404, 429, 502].includes(err.status)) {
            aborted = true;
            fatalErrorMsg = err.status === 404
              ? 'Fitur Pindai Rumus (AI) membutuhkan endpoint /api/ocr-math di Vercel (tidak tersedia di server statis lokal python -m http.server).'
              : err.message;
            break;
          }
          if (!fatalErrorMsg && err && err.message) {
            fatalErrorMsg = err.message;
          }
        } finally {
          done += 1;
          if (!aborted) {
            showValidatorStatus(`Memindai rumus dengan AI (${done} / ${tasks.length})...`, 'success');
          }
        }
      }
    }

    showValidatorStatus(`Memindai rumus dengan AI (0 / ${tasks.length})...`, 'success');
    const workers = [];
    for (let w = 0; w < Math.min(CONCURRENCY, tasks.length); w += 1) {
      workers.push(worker());
    }
    await Promise.all(workers);

    if (converted > 0) {
      state.hasUserMutatedDraft = true;
      saveValidatorDraftNow();
      renderValidatorView();
    }

    if (fatalErrorMsg) {
      showValidatorStatus(fatalErrorMsg, 'error');
    } else {
      const parts = [`${converted} rumus diubah ke teks`];
      if (diagrams > 0) parts.push(`${diagrams} gambar/diagram dipertahankan`);
      if (failed > 0) parts.push(`${failed} gagal dipindai`);
      showValidatorStatus(`Selesai memindai: ${parts.join(' • ')}.`, failed > 0 ? 'warning' : 'success');
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = btn.dataset.origLabel || '✨ Pindai Rumus (AI)';
    }
  }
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
      const pdfHtml = await extractHtmlFromPdf(file);
      parsed = parseDocxText(pdfHtml, { includeInvalid: true });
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
