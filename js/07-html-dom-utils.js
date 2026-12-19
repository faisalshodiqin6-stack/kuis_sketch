function htmlToPlainText(rawHtml) {
  const doc = parseHtmlToDoc(rawHtml);
  let out = '';

  function walk(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.nodeValue || '';
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const tag = node.tagName.toLowerCase();
    if (DROP_TAG_SET.has(tag)) return;
    if (tag === 'br') {
      out += '\n';
      return;
    }
    if (tag === 'img') {
      if (sanitizeDataImageSrc(node.getAttribute('src'))) {
        if (out && !/[\s\n]$/.test(out)) out += ' ';
        out += '[Gambar]';
      }
      return;
    }
    if (tag === 'tr') {
      if (out && !out.endsWith('\n')) out += '\n';
      const cells = [];
      Array.from(node.children).forEach((cell) => {
        if (cell.nodeType !== Node.ELEMENT_NODE) return;
        const ct = cell.tagName.toLowerCase();
        if (ct === 'td' || ct === 'th') {
          const prevOut = out;
          out = '';
          cell.childNodes.forEach(walk);
          const cellText = out.replace(/\s+/g, ' ').trim();
          out = prevOut;
          if (cellText) cells.push(cellText);
        }
      });
      if (cells.length > 0) out += cells.join(' | ');
      if (out && !out.endsWith('\n')) out += '\n';
      return;
    }
    const isBlock = tag === 'p' || tag === 'table' || BLOCK_UNWRAP_SET.has(tag);
    if (isBlock && out && !out.endsWith('\n')) out += '\n';
    node.childNodes.forEach(walk);
    if (isBlock && out && !out.endsWith('\n')) out += '\n';
  }

  walk(doc.body);
  return out
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function hasRenderableContent(rawHtml) {
  if (!rawHtml) return false;
  if (htmlToPlainText(rawHtml)) return true;
  const doc = parseHtmlToDoc(rawHtml);
  if (doc.body.querySelector('table')) return true;
  const imgs = doc.body.querySelectorAll('img');
  for (let i = 0; i < imgs.length; i += 1) {
    if (sanitizeDataImageSrc(imgs[i].getAttribute('src'))) return true;
  }
  return false;
}

/**
 * Mengambil teks datar dari node DOM agar indeks karakter sinkron 1:1 dengan sliceHtmlByRange.
 * Setiap <img> valid diwakili placeholder \uFFFC agar tidak hilang saat mengiris awalan opsi/soal.
 */
function getNodeFlatText(root) {
  let text = '';
  function walk(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.nodeValue || '';
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const tag = node.tagName.toLowerCase();
    if (DROP_TAG_SET.has(tag)) return;
    if (tag === 'br') {
      text += '\n';
      return;
    }
    if (tag === 'img') {
      if (sanitizeDataImageSrc(node.getAttribute('src'))) {
        text += IMG_PLACEHOLDER;
      }
      return;
    }
    node.childNodes.forEach(walk);
  }
  walk(root);
  return text;
}

/**
 * Mengiris HTML berdasarkan rentang [start, end) pada getNodeFlatText(sourceRoot),
 * sambil mempertahankan tag format aman & elemen <img> valid.
 */
function sliceHtmlByRange(sourceRoot, start, end) {
  let cursor = 0;
  const out = document.createDocumentFragment();

  function cloneSlice(node, targetParent) {
    if (node.nodeType === Node.TEXT_NODE) {
      const val = node.nodeValue || '';
      const nodeStart = cursor;
      const nodeEnd = cursor + val.length;
      cursor = nodeEnd;

      const overlapStart = Math.max(start, nodeStart);
      const overlapEnd = Math.min(end, nodeEnd);
      if (overlapStart < overlapEnd) {
        const sliced = val.slice(overlapStart - nodeStart, overlapEnd - nodeStart);
        targetParent.appendChild(document.createTextNode(sliced));
        return true;
      }
      return false;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return false;
    const tag = node.tagName.toLowerCase();
    if (DROP_TAG_SET.has(tag)) return false;

    if (tag === 'br') {
      const pos = cursor;
      cursor += 1;
      if (pos >= start && pos < end) {
        targetParent.appendChild(document.createElement('br'));
        return true;
      }
      return false;
    }

    if (tag === 'img') {
      const cleanSrc = sanitizeDataImageSrc(node.getAttribute('src'));
      if (!cleanSrc) return false;
      const pos = cursor;
      cursor += 1;
      if (pos >= start && pos < end) {
        const img = document.createElement('img');
        img.setAttribute('src', cleanSrc);
        img.setAttribute('alt', sanitizeAltText(node.getAttribute('alt')));
        targetParent.appendChild(img);
        return true;
      }
      return false;
    }

    const keepInlineTag = ALLOWED_TAG_SET.has(tag) && tag !== 'p' && !TABLE_TAG_SET.has(tag);
    const holder = keepInlineTag ? document.createElement(tag) : document.createDocumentFragment();
    let hasContent = false;

    node.childNodes.forEach((child) => {
      if (cloneSlice(child, holder)) hasContent = true;
    });

    if (hasContent) {
      targetParent.appendChild(holder);
      return true;
    }
    return false;
  }

  sourceRoot.childNodes.forEach((child) => cloneSlice(child, out));
  return serializeFragmentToHtml(out).trim();
}

/**
 * Memecah elemen HTML pada <br> (Shift+Enter di Word) menjadi daftar baris HTML aman.
 */
function splitElementByBr(element) {
  const flat = getNodeFlatText(element);
  if (!flat.includes('\n')) {
    const single = sliceHtmlByRange(element, 0, flat.length);
    return hasRenderableContent(single) ? [single] : [];
  }

  const lines = [];
  let start = 0;
  for (let i = 0; i <= flat.length; i += 1) {
    if (i === flat.length || flat[i] === '\n') {
      const chunk = sliceHtmlByRange(element, start, i);
      if (hasRenderableContent(chunk)) {
        lines.push(chunk);
      }
      start = i + 1;
    }
  }
  return lines;
}

/**
 * Membungkus fragmen HTML menjadi blok valid: teks/inline dibungkus <p>,
 * sedangkan <table> dibiarkan di tingkat atas agar tidak menghasilkan <p><table>.
 */
function wrapParagraphHtml(html) {
  const clean = sanitizeHtml(html);
  if (!clean) return '';
  const doc = parseHtmlToDoc(clean);
  const parts = [];
  let inlineBuf = [];

  function flushInline() {
    if (inlineBuf.length === 0) return;
    let bufHtml = '';
    inlineBuf.forEach((n) => {
      bufHtml += serializeNodeToHtml(n, false);
    });
    inlineBuf = [];
    if (hasRenderableContent(bufHtml)) {
      parts.push(`<p>${bufHtml.trim()}</p>`);
    }
  }

  Array.from(doc.body.childNodes).forEach((node) => {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const t = node.tagName.toLowerCase();
      if (t === 'p' || t === 'table') {
        flushInline();
        const blockHtml = serializeNodeToHtml(node, false);
        if (hasRenderableContent(blockHtml)) parts.push(blockHtml);
        return;
      }
    }
    inlineBuf.push(node);
  });
  flushInline();
  return parts.join('');
}

function joinHtmlBlocks(existingHtml, additionHtml) {
  const cleanAdd = sanitizeHtml(additionHtml);
  if (!cleanAdd) return existingHtml || '';
  if (!existingHtml) return cleanAdd;
  return `${wrapParagraphHtml(existingHtml)}${wrapParagraphHtml(cleanAdd)}`;
}

/* ---------- Analisis Format Tebal / Garis Bawah & Tanda Bintang ---------- */

function stripLastMatchingChar(root, targetChar) {
  let done = false;
  function walkReverse(node) {
    if (done) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const val = node.nodeValue || '';
      const trimmedEnd = val.trimEnd();
      if (!trimmedEnd) return;
      if (trimmedEnd.endsWith(targetChar)) {
        const idx = trimmedEnd.length - 1;
        node.nodeValue = val.slice(0, idx).trimEnd();
      }
      done = true;
      return;
    }
    if (node.childNodes) {
      for (let i = node.childNodes.length - 1; i >= 0; i -= 1) {
        walkReverse(node.childNodes[i]);
        if (done) return;
      }
    }
  }
  const prevSnapshot = getNodeFlatText(root);
  walkReverse(root);
  return getNodeFlatText(root) !== prevSnapshot;
}

function stripFirstMatchingChar(root, targetChar) {
  let done = false;
  function walkForward(node) {
    if (done) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const val = node.nodeValue || '';
      const trimmedStart = val.trimStart();
      if (!trimmedStart) return;
      if (trimmedStart.startsWith(targetChar)) {
        const offset = val.length - trimmedStart.length;
        node.nodeValue = val.slice(offset + 1).trimStart();
      }
      done = true;
      return;
    }
    if (node.childNodes) {
      for (let i = 0; i < node.childNodes.length; i += 1) {
        walkForward(node.childNodes[i]);
        if (done) return;
      }
    }
  }
  const prevSnapshot = getNodeFlatText(root);
  walkForward(root);
  return getNodeFlatText(root) !== prevSnapshot;
}

function isMeaningfulChar(ch) {
  try {
    return /[\p{L}\p{N}]/u.test(ch);
  } catch {
    return /[A-Za-z0-9]/.test(ch);
  }
}

/**
 * Mengecek apakah seluruh isi opsi (maupun label hurufnya) berformat tebal atau garis bawah.
 */
function analyzeOptionFormatting(rawHtml, labelPrefixLength) {
  const doc = parseHtmlToDoc(rawHtml);
  const stats = {
    labelTotal: 0,
    labelBold: 0,
    labelUnderline: 0,
    bodyAlphaTotal: 0,
    bodyAlphaBold: 0,
    bodyAlphaUnderline: 0,
    bodySymbolTotal: 0,
    bodySymbolBold: 0,
    bodySymbolUnderline: 0
  };
  let offset = 0;

  function walk(node, inBold, inUnderline) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.nodeValue || '';
      for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        const pos = offset + i;
        if (pos < labelPrefixLength) {
          if (/[A-Ea-e]/.test(ch)) {
            stats.labelTotal += 1;
            if (inBold) stats.labelBold += 1;
            if (inUnderline) stats.labelUnderline += 1;
          }
        } else if (isMeaningfulChar(ch)) {
          stats.bodyAlphaTotal += 1;
          if (inBold) stats.bodyAlphaBold += 1;
          if (inUnderline) stats.bodyAlphaUnderline += 1;
        } else if (!/[\s\u00a0.,;:!?*)\]}"'”’]/.test(ch)) {
          stats.bodySymbolTotal += 1;
          if (inBold) stats.bodySymbolBold += 1;
          if (inUnderline) stats.bodySymbolUnderline += 1;
        }
      }
      offset += text.length;
      return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const tag = node.tagName.toLowerCase();
    if (DROP_TAG_SET.has(tag)) return;
    if (tag === 'br') {
      offset += 1;
      return;
    }
    if (tag === 'img') {
      if (sanitizeDataImageSrc(node.getAttribute('src'))) {
        offset += 1;
      }
      return;
    }
    const nextBold = inBold || tag === 'b' || tag === 'strong';
    const nextUnderline = inUnderline || tag === 'u';
    node.childNodes.forEach((child) => walk(child, nextBold, nextUnderline));
  }

  walk(doc.body, false, false);

  const useAlpha = stats.bodyAlphaTotal > 0;
  const bodyTotal = useAlpha ? stats.bodyAlphaTotal : stats.bodySymbolTotal;
  const bodyBold = useAlpha ? stats.bodyAlphaBold : stats.bodySymbolBold;
  const bodyUnderline = useAlpha ? stats.bodyAlphaUnderline : stats.bodySymbolUnderline;

  return {
    bodyBoldFull: bodyTotal > 0 && bodyBold === bodyTotal,
    bodyUnderlineFull: bodyTotal > 0 && bodyUnderline === bodyTotal,
    labelBoldFull: stats.labelTotal > 0 && stats.labelBold === stats.labelTotal,
    labelUnderlineFull: stats.labelTotal > 0 && stats.labelUnderline === stats.labelTotal
  };
}

function letterToOptionIndex(letter) {
  return CONFIG.OPTION_LABELS.indexOf(String(letter || '').toUpperCase());
}
