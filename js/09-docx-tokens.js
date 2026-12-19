function extractCellInfo(cellEl) {
  const lines = [];
  const hasDirectBlock = Array.from(cellEl.children).some((c) => {
    const t = c.tagName.toLowerCase();
    return t === 'p' || t === 'div';
  });

  if (hasDirectBlock) {
    Array.from(cellEl.childNodes).forEach((child) => {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const tag = child.tagName.toLowerCase();
        if (tag === 'p' || tag === 'div') {
          lines.push(...splitElementByBr(child));
        } else if (tag !== 'br') {
          const h = serializeNodeToHtml(child);
          if (htmlToPlainText(h)) lines.push(h);
        }
      } else if (child.nodeType === Node.TEXT_NODE && (child.nodeValue || '').trim()) {
        lines.push(escapeHtmlText(child.nodeValue.trim()));
      }
    });
  } else {
    lines.push(...splitElementByBr(cellEl));
  }

  const cleanLines = lines.map((h) => sanitizeHtml(h)).filter((h) => hasRenderableContent(h));
  let html = '';
  if (cleanLines.length === 1) {
    html = cleanLines[0];
  } else if (cleanLines.length > 1) {
    html = cleanLines.map((l) => wrapParagraphHtml(l)).join('');
  }
  const text = htmlToPlainText(html);
  const fmt = analyzeOptionFormatting(html, 0);

  return { html, text, lines: cleanLines, fmt };
}

function extractTableToken(tableEl) {
  const rows = [];
  let hasThHeader = false;
  let hasImages = false;
  let hasSpan = false;

  const trList = tableEl.querySelectorAll('tr');
  trList.forEach((tr) => {
    if (tr.closest('table') !== tableEl) return;
    const cells = [];
    Array.from(tr.children).forEach((cell) => {
      const tag = cell.tagName.toLowerCase();
      if (tag === 'td' || tag === 'th') {
        const info = extractCellInfo(cell);
        const isHeader = tag === 'th';
        if (isHeader) hasThHeader = true;
        if (containsImageTag(info.html)) hasImages = true;
        if (sanitizeTableSpan(cell.getAttribute('colspan')) || sanitizeTableSpan(cell.getAttribute('rowspan'))) {
          hasSpan = true;
        }
        cells.push({
          ...info,
          isHeader
        });
      }
    });
    if (cells.length > 0) rows.push(cells);
  });

  const rawHtml = serializeTableCleanHtml(tableEl);
  return { type: 'table', rows, hasThHeader, hasImages, hasSpan, rawHtml };
}

function extractListItemBlocks(liEl) {
  const blocks = [];
  let inlineBuffer = [];

  function flushInlineBuffer() {
    if (inlineBuffer.length === 0) return;
    const temp = document.createElement('div');
    inlineBuffer.forEach((n) => temp.appendChild(n.cloneNode(true)));
    inlineBuffer = [];
    const lines = splitElementByBr(temp);
    lines.forEach((lineHtml) => {
      if (hasRenderableContent(lineHtml)) {
        blocks.push({ kind: 'line', html: sanitizeHtml(lineHtml) });
      }
    });
  }

  liEl.childNodes.forEach((child) => {
    if (child.nodeType === Node.ELEMENT_NODE) {
      const tag = child.tagName.toLowerCase();
      if (DROP_TAG_SET.has(tag)) return;
      if (tag === 'ol' || tag === 'ul') {
        flushInlineBuffer();
        blocks.push({ kind: 'list', token: extractListToken(child) });
        return;
      }
      if (tag === 'table') {
        flushInlineBuffer();
        blocks.push({ kind: 'table', token: extractTableToken(child) });
        return;
      }
      if (tag === 'p' || BLOCK_UNWRAP_SET.has(tag)) {
        flushInlineBuffer();
        const lines = splitElementByBr(child);
        lines.forEach((lineHtml) => {
          if (hasRenderableContent(lineHtml)) {
            blocks.push({ kind: 'line', html: sanitizeHtml(lineHtml) });
          }
        });
        return;
      }
    }
    inlineBuffer.push(child);
  });

  flushInlineBuffer();
  return blocks;
}

function extractListToken(listEl) {
  const items = [];
  Array.from(listEl.children).forEach((child) => {
    if (child.tagName.toLowerCase() === 'li') {
      items.push({ blocks: extractListItemBlocks(child) });
    }
  });
  return {
    type: 'list',
    ordered: listEl.tagName.toLowerCase() === 'ol',
    items
  };
}

function extractDocTokens(rootEl) {
  const tokens = [];

  function walk(container) {
    container.childNodes.forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        const txt = (child.nodeValue || '').trim();
        if (txt) {
          tokens.push({ type: 'paragraph', lines: [escapeHtmlText(txt)], isHeading: false });
        }
        return;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) return;
      const tag = child.tagName.toLowerCase();
      if (DROP_TAG_SET.has(tag)) return;

      if (tag === 'ol' || tag === 'ul') {
        tokens.push(extractListToken(child));
      } else if (tag === 'table') {
        tokens.push(extractTableToken(child));
      } else if (/^h[1-6]$/.test(tag)) {
        const lines = splitElementByBr(child);
        if (lines.length > 0) {
          tokens.push({ type: 'heading', lines, isHeading: true });
        }
      } else if (tag === 'p') {
        const lines = splitElementByBr(child);
        if (lines.length > 0) {
          tokens.push({ type: 'paragraph', lines, isHeading: false });
        }
      } else if (BLOCK_UNWRAP_SET.has(tag)) {
        walk(child);
      } else {
        const h = sanitizeHtml(serializeNodeToHtml(child));
        if (hasRenderableContent(h)) {
          tokens.push({ type: 'paragraph', lines: [h], isHeading: false });
        }
      }
    });
  }

  walk(rootEl);
  return tokens;
}

/* ---------- Helper Tabel Rekap Kunci Jawaban ---------- */

function tryParseRecapTable(rows, forceRecapMode) {
  if (!rows || rows.length === 0) return null;

  const map = new Map();
  let hasExplicitHeader = false;
  let validPairRows = 0;

  const firstRowJoined = rows[0].map((c) => c.text.toLowerCase()).join(' ');
  if (/(?:kunci|jawaban)/.test(firstRowJoined) && /(?:no|nomor|soal)/.test(firstRowJoined)) {
    hasExplicitHeader = true;
  }

  // Pola 1: Horizontal (baris nomor 1..N diikuti baris huruf A..E)
  for (let r = 0; r < rows.length - 1; r += 1) {
    const rowA = rows[r];
    const rowB = rows[r + 1];
    if (rowA.length < 2 || rowA.length !== rowB.length) continue;

    let startCol = 0;
    if (/^(?:no\.?|nomor|soal)$/i.test(rowA[0].text.trim())) {
      startCol = 1;
    }
    const colsToCheck = rowA.length - startCol;
    if (colsToCheck < 2) continue;

    let matches = 0;
    const temp = [];
    for (let c = startCol; c < rowA.length; c += 1) {
      const numMatch = rowA[c].text.trim().match(/^(\d{1,3})[.)]?$/);
      const ansMatch = rowB[c].text.trim().match(/^\*?\s*([A-Ea-e])[.)]?$/);
      if (numMatch && ansMatch) {
        matches += 1;
        temp.push({ number: Number(numMatch[1]), letter: ansMatch[1].toUpperCase() });
      }
    }

    if (matches >= 2 && matches / colsToCheck >= 0.8) {
      temp.forEach((entry) => map.set(entry.number, { letter: entry.letter, explanationHtml: '' }));
      r += 1;
      validPairRows += 2;
    }
  }

  if (map.size >= 2) return map;

  // Pola 2: Vertikal (2 kolom, multi-pasangan kolom, 3 kolom + pembahasan, atau sel "1. B")
  const startRow = hasExplicitHeader ? 1 : 0;
  let inspectedRows = 0;

  for (let r = startRow; r < rows.length; r += 1) {
    const cells = rows[r];
    const nonEmpty = cells.filter((c) => c.text.trim() !== '');
    if (nonEmpty.length === 0) continue;
    inspectedRows += 1;

    let rowMatched = false;

    // 3 kolom: No | Kunci | Pembahasan
    if (cells.length === 3) {
      const nMatch = cells[0].text.trim().match(/^(\d{1,3})[.)]?$/);
      const ansText = cells[1].text.trim();
      const aMatch = ansText.match(/^\*?\s*([A-Ea-e])[.)]?$/);
      if (nMatch && aMatch) {
        map.set(Number(nMatch[1]), {
          letter: aMatch[1].toUpperCase(),
          rawValue: aMatch[1].toUpperCase(),
          explanationHtml: cells[2].text.trim() ? cells[2].html : ''
        });
        rowMatched = true;
      } else if (nMatch && ansText && (forceRecapMode || hasExplicitHeader)) {
        map.set(Number(nMatch[1]), {
          letter: '',
          rawValue: ansText,
          explanationHtml: cells[2].text.trim() ? cells[2].html : ''
        });
        rowMatched = true;
      }
    }

    // Kelipatan 2 kolom: No | Kunci | No | Kunci | ...
    if (!rowMatched && cells.length >= 2 && cells.length % 2 === 0) {
      let pairsFound = 0;
      for (let c = 0; c < cells.length; c += 2) {
        const nMatch = cells[c].text.trim().match(/^(\d{1,3})[.)]?$/);
        const ansText = cells[c + 1].text.trim();
        const aMatch = ansText.match(/^\*?\s*([A-Ea-e])[.)]?$/);
        if (nMatch && aMatch) {
          map.set(Number(nMatch[1]), {
            letter: aMatch[1].toUpperCase(),
            rawValue: aMatch[1].toUpperCase(),
            explanationHtml: ''
          });
          pairsFound += 1;
        } else if (nMatch && ansText && (forceRecapMode || hasExplicitHeader)) {
          map.set(Number(nMatch[1]), {
            letter: '',
            rawValue: ansText,
            explanationHtml: ''
          });
          pairsFound += 1;
        }
      }
      if (pairsFound > 0) rowMatched = true;
    }

    // Sel berisi pasangan langsung: "1. B" / "2-C"
    if (!rowMatched) {
      const cellPairs = [];
      cells.forEach((cell) => {
        const found = parseRecapPairsFromText(cell.text, false);
        if (found.length > 0 && cell.text.length <= 24) {
          cellPairs.push(...found);
        }
      });
      if (cellPairs.length > 0) {
        cellPairs.forEach((p) => {
          map.set(p.number, { letter: p.letter, explanationHtml: '' });
        });
        rowMatched = true;
      }
    }

    if (rowMatched) validPairRows += 1;
  }

  if (map.size === 0) return null;
  if (forceRecapMode || hasExplicitHeader) return map;
  if (map.size >= 2 && inspectedRows > 0 && validPairRows / inspectedRows >= 0.6) {
    return map;
  }
  return null;
}

/* ---------- Kompresi Gambar & Konversi DOCX (Tahap 2) ---------- */
