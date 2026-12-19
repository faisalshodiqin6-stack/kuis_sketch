/* =========================================================
   PEMBACAAN & PARSING FILE DOCX (MAMMOTH HTML + ANTI-XSS)
   ========================================================= */

/* ---------- Utilitas Sanitasi & Rendering DOM Aman (Nol innerHTML) ---------- */

function escapeHtmlText(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlAttr(text) {
  return escapeHtmlText(text)
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeDataImageSrc(rawSrc) {
  const src = String(rawSrc || '').trim();
  if (!src) return '';
  const compact = src.replace(/\s+/g, '');
  if (compact.length > CONFIG.IMAGE_MAX_DATA_URL_LEN) return '';
  return SAFE_DATA_IMAGE_RE.test(compact) ? compact : '';
}

function sanitizeAltText(rawAlt) {
  const clean = String(rawAlt || '').replace(/\s+/g, ' ').trim();
  return clean ? clean.slice(0, 200) : 'Gambar soal';
}

function sanitizeTableSpan(val) {
  const raw = String(val || '').trim();
  if (!/^\d+$/.test(raw)) return '';
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < CONFIG.TABLE_SPAN_MIN || n > CONFIG.TABLE_SPAN_MAX) return '';
  return String(n);
}

function containsBlockTable(rawHtml) {
  return /<table\b/i.test(String(rawHtml || ''));
}

function containsImageTag(rawHtml) {
  return /<img\b/i.test(String(rawHtml || ''));
}

function parseHtmlToDoc(rawHtml) {
  const parser = new DOMParser();
  return parser.parseFromString(String(rawHtml || ''), 'text/html');
}

/**
 * Membangun elemen <table> aman dari node sumber (menghapus atribut berbahaya,
 * hanya meloloskan colspan/rowspan 2..20, serta menyaring isi sel).
 */
function buildCleanTableElement(sourceTable, options = {}) {
  const { enhanceMedia = false } = options;
  const cleanTable = document.createElement('table');
  if (enhanceMedia) {
    cleanTable.className = 'quiz-table';
  }
  let validCellCount = 0;

  function appendBreak(parent, count) {
    for (let i = 0; i < count; i += 1) {
      parent.appendChild(document.createElement('br'));
    }
  }

  function appendIfNotTrailingBreak(parent, count) {
    if (parent.childNodes.length === 0) return;
    let trailingBrs = 0;
    let cursor = parent.lastChild;
    while (cursor && cursor.nodeType === Node.ELEMENT_NODE && cursor.tagName === 'BR') {
      trailingBrs += 1;
      cursor = cursor.previousSibling;
    }
    if (trailingBrs < count) {
      appendBreak(parent, count - trailingBrs);
    }
  }

  function walkCellContent(sourceNode, targetParent) {
    sourceNode.childNodes.forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        if (node.nodeValue) {
          targetParent.appendChild(document.createTextNode(node.nodeValue));
        }
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const tag = node.tagName.toLowerCase();
      if (DROP_TAG_SET.has(tag)) return;

      if (tag === 'br') {
        targetParent.appendChild(document.createElement('br'));
        return;
      }

      if (tag === 'img') {
        const cleanSrc = sanitizeDataImageSrc(node.getAttribute('src'));
        if (!cleanSrc) return;
        const img = document.createElement('img');
        img.setAttribute('src', cleanSrc);
        const alt = sanitizeAltText(node.getAttribute('alt'));
        img.setAttribute('alt', alt);
        if (enhanceMedia) {
          img.className = 'quiz-media-img';
          img.setAttribute('loading', 'lazy');
          img.setAttribute('decoding', 'async');
          img.setAttribute('title', 'Klik untuk memperbesar');
          img.setAttribute('tabindex', '0');
          img.setAttribute('role', 'button');
        }
        targetParent.appendChild(img);
        return;
      }

      if (tag === 'p' || BLOCK_UNWRAP_SET.has(tag)) {
        const temp = document.createDocumentFragment();
        walkCellContent(node, temp);
        if (temp.childNodes.length > 0) {
          appendIfNotTrailingBreak(targetParent, 1);
          targetParent.appendChild(temp);
        }
        return;
      }

      if (ALLOWED_TAG_SET.has(tag) && !TABLE_TAG_SET.has(tag)) {
        const cleanEl = document.createElement(tag);
        walkCellContent(node, cleanEl);
        if (cleanEl.childNodes.length > 0) {
          targetParent.appendChild(cleanEl);
        }
        return;
      }

      // Hindari tabel bersarang liar: uraikan isi selnya ke teks berbaris
      walkCellContent(node, targetParent);
    });
  }

  function buildRow(sourceTr, rowParent) {
    const cleanTr = document.createElement('tr');
    let hasCells = false;
    Array.from(sourceTr.children).forEach((child) => {
      if (child.nodeType !== Node.ELEMENT_NODE) return;
      const cellTag = child.tagName.toLowerCase();
      if (cellTag !== 'td' && cellTag !== 'th') return;
      const cleanCell = document.createElement(cellTag);
      const colspan = sanitizeTableSpan(child.getAttribute('colspan'));
      const rowspan = sanitizeTableSpan(child.getAttribute('rowspan'));
      if (colspan) cleanCell.setAttribute('colspan', colspan);
      if (rowspan) cleanCell.setAttribute('rowspan', rowspan);

      walkCellContent(child, cleanCell);
      while (
        cleanCell.lastChild &&
        cleanCell.lastChild.nodeType === Node.ELEMENT_NODE &&
        cleanCell.lastChild.tagName === 'BR'
      ) {
        cleanCell.removeChild(cleanCell.lastChild);
      }

      if (cleanCell.childNodes.length > 0 || (cleanCell.textContent || '').trim() !== '') {
        validCellCount += 1;
      }
      cleanTr.appendChild(cleanCell);
      hasCells = true;
    });
    if (hasCells) {
      rowParent.appendChild(cleanTr);
    }
  }

  let directTbody = null;
  Array.from(sourceTable.children).forEach((child) => {
    if (child.nodeType !== Node.ELEMENT_NODE) return;
    const tag = child.tagName.toLowerCase();
    if (TABLE_SECTION_SET.has(tag)) {
      directTbody = null;
      const cleanSec = document.createElement(tag);
      Array.from(child.children).forEach((tr) => {
        if (tr.nodeType === Node.ELEMENT_NODE && tr.tagName.toLowerCase() === 'tr') {
          buildRow(tr, cleanSec);
        }
      });
      if (cleanSec.children.length > 0) {
        cleanTable.appendChild(cleanSec);
      }
    } else if (tag === 'tr') {
      if (!directTbody) {
        directTbody = document.createElement('tbody');
        cleanTable.appendChild(directTbody);
      }
      buildRow(child, directTbody);
    }
  });

  if (cleanTable.children.length === 0 || validCellCount === 0) return null;
  promoteFirstRowToHeaderIfNeeded(cleanTable);
  return cleanTable;
}

function isCellFullyBold(cell) {
  let hasMeaningful = false;
  let allBold = true;

  function walkBold(node, inBold) {
    if (!allBold) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.nodeValue || '';
      for (let i = 0; i < text.length; i += 1) {
        if (isMeaningfulChar(text[i])) {
          hasMeaningful = true;
          if (!inBold) {
            allBold = false;
            return;
          }
        }
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const tag = node.tagName.toLowerCase();
    const nextBold = inBold || tag === 'b' || tag === 'strong';
    node.childNodes.forEach((child) => walkBold(child, nextBold));
  }

  walkBold(cell, false);
  return hasMeaningful && allBold;
}

function promoteFirstRowToHeaderIfNeeded(cleanTable) {
  if (cleanTable.querySelector('thead') || cleanTable.querySelector('th')) return;
  const tbody = cleanTable.querySelector('tbody');
  if (!tbody) return;

  const rows = Array.from(tbody.children).filter((n) => n.tagName === 'TR');
  if (rows.length < 2) return;

  const firstRow = rows[0];
  const bodyRows = rows.slice(1);
  if (firstRow.querySelector('img')) return;

  const firstRowCells = Array.from(firstRow.children).filter((n) => n.tagName === 'TD');
  if (firstRowCells.length < 2) return;
  if (firstRowCells.some((c) => Number(c.getAttribute('rowspan') || 0) >= 2)) return;

  const nonEmptyCells = firstRowCells.filter((c) => (c.textContent || '').trim() !== '');
  if (nonEmptyCells.length < 2) return;

  let keywordHits = 0;
  let shortNonNumeric = 0;
  for (let i = 0; i < nonEmptyCells.length; i += 1) {
    const t = (nonEmptyCells[i].textContent || '').replace(/\s+/g, ' ').trim();
    if (t.length > 40 || t.endsWith('?')) return;
    if (DATA_TABLE_HEADER_RE.test(t)) keywordHits += 1;
    if (!/^\d+(?:[.,]\d+)?$/.test(t) && t.length <= 25) shortNonNumeric += 1;
  }

  const bodyRow0NonEmpty = Array.from(bodyRows[0].children).filter(
    (c) => c.tagName === 'TD' && (c.textContent || '').trim() !== ''
  );
  const allHeaderBold = nonEmptyCells.every(isCellFullyBold) &&
    bodyRow0NonEmpty.length > 0 &&
    !bodyRow0NonEmpty.every(isCellFullyBold);

  const hasNumericBodyCell = bodyRows.some((row) =>
    Array.from(row.children).some((c) => /^[-+]?\d+(?:[.,]\d+)?\s*%?$/.test((c.textContent || '').trim()))
  );

  const shouldPromote =
    keywordHits >= 2 ||
    (keywordHits >= 1 && shortNonNumeric === nonEmptyCells.length) ||
    allHeaderBold ||
    (shortNonNumeric === nonEmptyCells.length && hasNumericBodyCell);

  if (!shouldPromote) return;

  const thead = document.createElement('thead');
  const promotedTr = document.createElement('tr');
  firstRowCells.forEach((td) => {
    const th = document.createElement('th');
    const colspan = td.getAttribute('colspan');
    if (colspan) th.setAttribute('colspan', colspan);
    while (td.firstChild) {
      th.appendChild(td.firstChild);
    }
    promotedTr.appendChild(th);
  });
  thead.appendChild(promotedTr);
  tbody.removeChild(firstRow);
  cleanTable.insertBefore(thead, tbody);
}

/**
 * Mengubah HTML mentah menjadi DocumentFragment yang sudah disanitasi.
 * - Hanya meloloskan tag di CONFIG.ALLOWED_HTML_TAGS dengan atribut whitelist ketat.
 * - inlineMode=true mengubah <p> menjadi pemisah <br>, namun tetap menjaga <table> sebagai blok utuh.
 * - enhanceMedia=true membungkus <table> dengan .quiz-table-wrap & menambah atribut tampilan <img>.
 */
function sanitizeHtmlToFragment(rawHtml, options = {}) {
  const { inlineMode = false, paragraphBreak = 'double', enhanceMedia = false } = options;
  const doc = parseHtmlToDoc(rawHtml);
  const fragment = document.createDocumentFragment();

  function appendBreak(parent, count) {
    for (let i = 0; i < count; i += 1) {
      parent.appendChild(document.createElement('br'));
    }
  }

  function appendIfNotTrailingBreak(parent, count) {
    if (parent.childNodes.length === 0) return;
    let trailingBrs = 0;
    let cursor = parent.lastChild;
    while (cursor && cursor.nodeType === Node.ELEMENT_NODE && cursor.tagName === 'BR') {
      trailingBrs += 1;
      cursor = cursor.previousSibling;
    }
    if (trailingBrs < count) {
      appendBreak(parent, count - trailingBrs);
    }
  }

  function walk(sourceNode, targetParent) {
    sourceNode.childNodes.forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        if (node.nodeValue) {
          targetParent.appendChild(document.createTextNode(node.nodeValue));
        }
        return;
      }

      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const tag = node.tagName.toLowerCase();

      if (DROP_TAG_SET.has(tag)) return;

      if (tag === 'br') {
        targetParent.appendChild(document.createElement('br'));
        return;
      }

      if (tag === 'img') {
        const cleanSrc = sanitizeDataImageSrc(node.getAttribute('src'));
        if (!cleanSrc) return;
        const img = document.createElement('img');
        img.setAttribute('src', cleanSrc);
        const alt = sanitizeAltText(node.getAttribute('alt'));
        img.setAttribute('alt', alt);
        if (enhanceMedia) {
          img.className = 'quiz-media-img';
          img.setAttribute('loading', 'lazy');
          img.setAttribute('decoding', 'async');
          if (!options.insideOptionBtn) {
            img.setAttribute('title', 'Klik untuk memperbesar');
            img.setAttribute('tabindex', '0');
            img.setAttribute('role', 'button');
          }
        }
        targetParent.appendChild(img);
        return;
      }

      if (tag === 'table') {
        const cleanTable = buildCleanTableElement(node, { enhanceMedia });
        if (!cleanTable) return;
        if (enhanceMedia) {
          const wrap = document.createElement('div');
          wrap.className = 'quiz-table-wrap';
          wrap.appendChild(cleanTable);
          targetParent.appendChild(wrap);
        } else {
          targetParent.appendChild(cleanTable);
        }
        return;
      }

      // Abaikan tag bagian tabel liar yang muncul di luar <table>
      if (TABLE_TAG_SET.has(tag)) {
        const temp = document.createDocumentFragment();
        walk(node, temp);
        if (temp.childNodes.length > 0) {
          if (tag === 'tr') appendIfNotTrailingBreak(targetParent, 1);
          targetParent.appendChild(temp);
        }
        return;
      }

      if (tag === 'p') {
        if (inlineMode) {
          const temp = document.createDocumentFragment();
          walk(node, temp);
          if (temp.childNodes.length > 0) {
            appendIfNotTrailingBreak(targetParent, paragraphBreak === 'single' ? 1 : 2);
            targetParent.appendChild(temp);
          }
          return;
        }
        const cleanP = document.createElement('p');
        walk(node, cleanP);
        if (cleanP.childNodes.length > 0) {
          targetParent.appendChild(cleanP);
        }
        return;
      }

      if (ALLOWED_TAG_SET.has(tag)) {
        const cleanEl = document.createElement(tag);
        walk(node, cleanEl);
        if (cleanEl.childNodes.length > 0) {
          targetParent.appendChild(cleanEl);
        }
        return;
      }

      if (BLOCK_UNWRAP_SET.has(tag)) {
        const temp = document.createDocumentFragment();
        walk(node, temp);
        if (temp.childNodes.length > 0) {
          appendIfNotTrailingBreak(targetParent, 1);
          targetParent.appendChild(temp);
        }
      } else {
        walk(node, targetParent);
      }
    });
  }

  walk(doc.body, fragment);

  if (inlineMode) {
    while (
      fragment.lastChild &&
      fragment.lastChild.nodeType === Node.ELEMENT_NODE &&
      fragment.lastChild.tagName === 'BR'
    ) {
      fragment.removeChild(fragment.lastChild);
    }
  }

  return fragment;
}

/**
 * Serializer manual dari node DOM ke string HTML aman (tanpa innerHTML).
 */
function serializeNodeToHtml(node, inTable = false) {
  if (node.nodeType === Node.TEXT_NODE) {
    return escapeHtmlText(node.nodeValue || '');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return '';
  }
  const tag = node.tagName.toLowerCase();
  if (DROP_TAG_SET.has(tag)) return '';
  if (tag === 'br') return '<br>';

  if (tag === 'img') {
    const cleanSrc = sanitizeDataImageSrc(node.getAttribute('src'));
    if (!cleanSrc) return '';
    const alt = sanitizeAltText(node.getAttribute('alt'));
    return `<img src="${escapeHtmlAttr(cleanSrc)}" alt="${escapeHtmlAttr(alt)}">`;
  }

  if (tag === 'table') {
    const cleanTable = buildCleanTableElement(node, { enhanceMedia: false });
    if (!cleanTable) return '';
    let innerTable = '';
    cleanTable.childNodes.forEach((child) => {
      innerTable += serializeNodeToHtml(child, true);
    });
    return innerTable ? `<table>${innerTable}</table>` : '';
  }

  if (TABLE_TAG_SET.has(tag)) {
    if (!inTable) {
      let unwrapped = '';
      node.childNodes.forEach((child) => {
        unwrapped += serializeNodeToHtml(child, false);
      });
      return unwrapped;
    }
    let attrs = '';
    if (tag === 'td' || tag === 'th') {
      const colspan = sanitizeTableSpan(node.getAttribute('colspan'));
      const rowspan = sanitizeTableSpan(node.getAttribute('rowspan'));
      if (colspan) attrs += ` colspan="${colspan}"`;
      if (rowspan) attrs += ` rowspan="${rowspan}"`;
    }
    let cellInner = '';
    node.childNodes.forEach((child) => {
      cellInner += serializeNodeToHtml(child, true);
    });
    return `<${tag}${attrs}>${cellInner}</${tag}>`;
  }

  let inner = '';
  node.childNodes.forEach((child) => {
    inner += serializeNodeToHtml(child, inTable);
  });

  if (ALLOWED_TAG_SET.has(tag)) {
    return inner ? `<${tag}>${inner}</${tag}>` : '';
  }
  return inner;
}

function serializeFragmentToHtml(fragment) {
  let out = '';
  fragment.childNodes.forEach((child) => {
    out += serializeNodeToHtml(child, false);
  });
  return out;
}

function serializeTableCleanHtml(tableEl) {
  const cleanTable = buildCleanTableElement(tableEl, { enhanceMedia: false });
  if (!cleanTable) return '';
  return serializeNodeToHtml(cleanTable, false);
}

function sanitizeHtml(rawHtml) {
  const frag = sanitizeHtmlToFragment(rawHtml, { inlineMode: false, enhanceMedia: false });
  return serializeFragmentToHtml(frag).trim();
}

function setSafeHtml(container, htmlOrText, options = {}) {
  container.textContent = '';
  container.appendChild(
    sanitizeHtmlToFragment(htmlOrText, { enhanceMedia: true, ...options })
  );
}
