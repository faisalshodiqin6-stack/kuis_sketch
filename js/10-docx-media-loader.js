function decodeAndCompressImage(dataUrl, contentType) {
  return new Promise((resolve) => {
    const ct = String(contentType || '').toLowerCase();
    // Pertahankan GIF kecil agar animasi tetap utuh
    if (ct === 'image/gif' && dataUrl.length <= CONFIG.IMAGE_GIF_KEEP_MAX_LEN) {
      const safe = sanitizeDataImageSrc(dataUrl);
      resolve({ src: safe || null, reason: safe ? undefined : 'decode_failed' });
      return;
    }

    let settled = false;
    const img = new Image();
    const finish = (src, reason) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve({ src: src || null, reason });
    };

    const timer = setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      img.src = '';
      // BMP mentah tidak diizinkan oleh SAFE_DATA_IMAGE_RE sehingga wajib gagal bersih
      if (ct === 'image/bmp') {
        finish(null, 'decode_failed');
        return;
      }
      const safeFallback = sanitizeDataImageSrc(dataUrl);
      finish(safeFallback || null, safeFallback ? undefined : 'decode_failed');
    }, CONFIG.IMAGE_DECODE_TIMEOUT_MS);

    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          finish(null, 'decode_failed');
          return;
        }

        const renderScaled = (maxDim) => {
          const scale = Math.min(1, maxDim / Math.max(w, h));
          const targetW = Math.max(1, Math.round(w * scale));
          const targetH = Math.max(1, Math.round(h * scale));
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) return null;
          ctx.drawImage(img, 0, 0, targetW, targetH);
          return { canvas, ctx, targetW, targetH };
        };

        const encodeLossy = (source, flattenWhite, quality) => {
          let srcCanvas = source.canvas;
          if (flattenWhite) {
            const flat = document.createElement('canvas');
            flat.width = source.targetW;
            flat.height = source.targetH;
            const fctx = flat.getContext('2d');
            if (fctx) {
              fctx.fillStyle = '#FFFFFF';
              fctx.fillRect(0, 0, source.targetW, source.targetH);
              fctx.drawImage(source.canvas, 0, 0);
              srcCanvas = flat;
            }
          }
          let out = srcCanvas.toDataURL('image/webp', quality);
          // Fallback JPEG jika browser tidak mendukung ekspor WebP
          if (!out.startsWith('data:image/webp')) {
            out = srcCanvas.toDataURL('image/jpeg', quality);
          }
          return out;
        };

        const primary = renderScaled(CONFIG.IMAGE_MAX_DIM);
        if (!primary) {
          const safeFallback = ct === 'image/bmp' ? '' : sanitizeDataImageSrc(dataUrl);
          finish(safeFallback || null, safeFallback ? undefined : 'decode_failed');
          return;
        }

        // Deteksi transparansi untuk menjaga kejernihan diagram/rumus PNG
        let hasAlpha = false;
        if (
          (ct === 'image/png' || ct === 'image/webp' || ct === 'image/gif') &&
          primary.targetW * primary.targetH <= 1000000
        ) {
          try {
            const px = primary.ctx.getImageData(0, 0, primary.targetW, primary.targetH).data;
            for (let i = 3; i < px.length; i += 16) {
              if (px[i] < 250) {
                hasAlpha = true;
                break;
              }
            }
          } catch {
            hasAlpha = false;
          }
        }

        const origSafe = sanitizeDataImageSrc(dataUrl);
        let chosen = '';
        if (hasAlpha) {
          const pngUrl = primary.canvas.toDataURL('image/png');
          chosen = origSafe && origSafe.length < pngUrl.length ? origSafe : pngUrl;
          // Jika PNG transparan masih melampaui batas ukuran, ratakan di atas latar putih & kompres
          if (chosen.length > CONFIG.IMAGE_MAX_DATA_URL_LEN) {
            chosen = encodeLossy(primary, true, CONFIG.IMAGE_JPEG_QUALITY);
          }
        } else {
          const lossy = encodeLossy(primary, ct === 'image/bmp', CONFIG.IMAGE_JPEG_QUALITY);
          chosen = origSafe && origSafe.length < lossy.length ? origSafe : lossy;
        }

        // Kompresi tahap kedua jika masih melebihi batas ukuran
        if (chosen.length > CONFIG.IMAGE_MAX_DATA_URL_LEN) {
          const smaller = renderScaled(640);
          if (smaller) {
            chosen = encodeLossy(smaller, true, 0.55);
          }
        }

        const finalSafe = sanitizeDataImageSrc(chosen);
        if (!finalSafe) {
          finish(null, chosen.length > CONFIG.IMAGE_MAX_DATA_URL_LEN ? 'too_large' : 'decode_failed');
          return;
        }
        finish(finalSafe);
      } catch {
        const safeFallback = ct === 'image/bmp' ? '' : sanitizeDataImageSrc(dataUrl);
        finish(safeFallback || null, safeFallback ? undefined : 'decode_failed');
      }
    };
    img.onerror = () => finish(null, 'decode_failed');
    img.src = dataUrl;
  });
}

function createMammothOptions(imageStats) {
  const opts = {
    styleMap: CONFIG.MAMMOTH_OPTIONS.styleMap
  };

  if (window.mammoth && window.mammoth.images && typeof window.mammoth.images.imgElement === 'function') {
    opts.convertImage = window.mammoth.images.imgElement(async (image) => {
      let ct = String(image.contentType || '').toLowerCase();
      if (ct === 'image/jpg') ct = 'image/jpeg';
      // Tolak SVG (keamanan XSS) dan format lama Windows (WMF/EMF/TIFF) yang tidak didekode browser
      if (!/^image\/(?:png|jpeg|webp|gif|bmp)$/.test(ct)) {
        imageStats.skippedUnsupported += 1;
        return { src: '' };
      }

      try {
        const base64 = await image.read('base64');
        const rawUrl = `data:${ct};base64,${base64}`;
        const res = await decodeAndCompressImage(rawUrl, ct);
        if (!res.src) {
          if (res.reason === 'too_large') imageStats.skippedTooLarge += 1;
          else imageStats.skippedDecode += 1;
          return { src: '' };
        }
        imageStats.ok += 1;
        return {
          src: res.src,
          alt: sanitizeAltText(image.altText || 'Gambar soal')
        };
      } catch {
        imageStats.skippedDecode += 1;
        return { src: '' };
      }
    });
  }

  return opts;
}

function countQuizMedia(questions) {
  let images = 0;
  let tables = 0;
  const seenPassages = new Set();
  if (!Array.isArray(questions)) return { images, tables };

  const scan = (rawHtml) => {
    if (!rawHtml) return;
    const imgMatches = String(rawHtml).match(/<img\b/gi);
    const tblMatches = String(rawHtml).match(/<table\b/gi);
    if (imgMatches) images += imgMatches.length;
    if (tblMatches) tables += tblMatches.length;
  };

  questions.forEach((q) => {
    if (q.passageHtml && !seenPassages.has(q.passageHtml)) {
      seenPassages.add(q.passageHtml);
      scan(q.passageHtml);
    }
    scan(q.questionHtml);
    if (Array.isArray(q.optionsHtml)) q.optionsHtml.forEach(scan);
    scan(q.explanationHtml);
  });

  return { images, tables };
}

/* ---------- Loader Otomatis Pustaka Mammoth & Pembaca DOCX ---------- */

let mammothLoadPromise = null;
const MAMMOTH_CDN_URL = 'https://cdn.jsdelivr.net/npm/mammoth@1/mammoth.browser.min.js';

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error(`Gagal memuat skrip: ${src}`));
    };
    document.head.appendChild(script);
  });
}

async function ensureMammothLoaded() {
  if (typeof window.mammoth !== 'undefined') return true;
  if (mammothLoadPromise) return mammothLoadPromise;

  mammothLoadPromise = (async () => {
    const isHttp = location.protocol === 'http:' || location.protocol === 'https:';
    if (isHttp) {
      try {
        const res = await fetch('./mammoth.browser.min.js', { method: 'HEAD' });
        if (res.ok) {
          await loadScriptOnce('./mammoth.browser.min.js');
          if (typeof window.mammoth !== 'undefined') return true;
        }
      } catch {
        // Lanjutkan ke fallback CDN
      }
    }

    try {
      await loadScriptOnce(MAMMOTH_CDN_URL);
      return typeof window.mammoth !== 'undefined';
    } catch {
      return false;
    }
  })().finally(() => {
    if (typeof window.mammoth === 'undefined') {
      mammothLoadPromise = null;
    }
  });

  return mammothLoadPromise;
}

async function handleDocxFile(file, source = 'home') {
  const showMsg = source === 'validator' ? showValidatorStatus : showStatus;

  if (!file.name.toLowerCase().endsWith('.docx')) {
    if (typeof handleNonDocxFile === 'function') {
      await handleNonDocxFile(file, source);
      return;
    }
    showMsg('File harus berformat .docx (bukan .doc atau .pdf).', 'error');
    return;
  }

  if (typeof window.mammoth === 'undefined') {
    showMsg('Menyiapkan pustaka pembaca DOCX...', 'success');
    const loaded = await ensureMammothLoaded();
    if (!loaded) {
      showMsg(
        'Pustaka pembaca DOCX gagal dimuat. Sambungkan ke internet lalu coba lagi, atau simpan salinan mammoth.browser.min.js di folder yang sama dengan aplikasi.',
        'error'
      );
      return;
    }
  }

  const imageStats = { ok: 0, skippedUnsupported: 0, skippedDecode: 0, skippedTooLarge: 0 };
  showMsg('Membaca file dan menyiapkan pratinjau...', 'success');

  try {
    const arrayBuffer = await file.arrayBuffer();
    const result = await window.mammoth.convertToHtml(
      { arrayBuffer },
      createMammothOptions(imageStats)
    );

    if (Array.isArray(result.messages) && result.messages.length > 0) {
      console.warn('Peringatan konversi Mammoth:', result.messages);
    }

    const parsed = parseDocxText(result.value, { includeInvalid: true });

    if (!parsed.draftQuestions || parsed.draftQuestions.length === 0) {
      showMsg(
        'Belum ada blok soal yang terbaca. Pastikan file berisi pertanyaan berformat Pilihan Ganda (A–E), PG Kompleks, Benar/Salah, atau Isian Singkat.',
        'error'
      );
      return;
    }

    const cleanTitle = file.name.replace(/\.docx$/i, '').replace(/[_-]+/g, ' ').trim();
    setValidatorDraft(cleanTitle || 'Kuis Impor DOCX', file.name, parsed.draftQuestions, imageStats, 'docx');
    saveValidatorDraftNow();

    const total = state.validatorDraft.items.length;
    const readyCount = state.validatorDraft.items.filter((item) => validateDraftQuestion(item).isValid).length;
    const issueCount = total - readyCount;

    navigateTo('alat-validator');

    let message = `Berhasil membaca ${total} blok dari "${file.name}": ${readyCount} soal siap`;
    if (issueCount > 0) {
      message += `, ${issueCount} blok perlu diperbaiki (form editnya otomatis dibuka)`;
    }
    message += '.';

    const skipNotes = [];
    if (imageStats.skippedUnsupported > 0) {
      skipNotes.push(`${imageStats.skippedUnsupported} format tidak didukung (WMF/EMF/SVG/TIFF)`);
    }
    if (imageStats.skippedDecode > 0) {
      skipNotes.push(`${imageStats.skippedDecode} gagal dikonversi/timeout (mis. BMP rusak)`);
    }
    if (imageStats.skippedTooLarge > 0) {
      skipNotes.push(`${imageStats.skippedTooLarge} melebihi batas ukuran`);
    }
    if (skipNotes.length > 0) {
      message += ` Gambar dilewati: ${skipNotes.join(', ')}.`;
    }

    showValidatorStatus(message, issueCount > 0 ? 'warning' : 'success');
  } catch (error) {
    console.error('Gagal membaca DOCX:', error);
    showMsg('Terjadi kendala saat membaca file .docx. Pastikan file tidak rusak atau terkunci kata sandi.', 'error');
  }
}

/**
 * Wrapper utama: menerima HTML dari window.mammoth.convertToHtml maupun teks polos biasa.
 * Mengembalikan { questions, skippedCount }.
 */
function parseDocxText(rawInput, options = {}) {
  const input = String(rawInput || '');
  const looksLikeHtml = /<(?:p|ol|ul|li|table|tr|td|th|h[1-6]|br|strong|b|em|i|u|sup|sub)\b/i.test(input);
  if (looksLikeHtml) {
    return parseDocxHtml(input, options);
  }
  const wrapped = input
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => (line.trim() ? `<p>${escapeHtmlText(line.trim())}</p>` : ''))
    .join('');
  return parseDocxHtml(wrapped, options);
}
