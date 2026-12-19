/**
 * Parser inti untuk HTML hasil window.mammoth.convertToHtml.
 */
function parseDocxHtml(rawHtml, options = {}) {
  const includeInvalid = Boolean(options && options.includeInvalid);
  const doc = parseHtmlToDoc(rawHtml);
  const tokens = extractDocTokens(doc.body);

  const rawQuestions = [];
  const hasRealQuestion = () => rawQuestions.some((item) => !item.isSuspectBlock);
  let skippedCount = 0;
  const recapKeyMap = new Map();
  const passageRegistry = [];

  let current = null;
  let activeField = null; // 'question' | 'option' | 'answer' | 'explanation' | null
  let pendingStem = null;
  let activePassage = null;
  let capturingPassage = false;
  let inAnswerKeySection = false;
  let lastRecapNumber = null;
  let autoQuestionCounter = 0;

  function saveCurrentQuestion() {
    if (!current) return;
    const hasStem = hasRenderableContent(current.questionHtml);
    const hasAnyContent = hasStem || current.options.length > 0 || Boolean(current.explicitAnswerRaw);
    if (
      current.options.length >= 2 ||
      Boolean(current.explicitAnswerRaw) ||
      (current.explicitNumber !== null && hasStem)
    ) {
      rawQuestions.push(current);
    } else if (current.options.length > 0) {
      if (includeInvalid) {
        rawQuestions.push(current);
      } else {
        skippedCount += 1;
      }
    } else if (includeInvalid && hasAnyContent) {
      rawQuestions.push({ ...current, isSuspectBlock: true });
    }
    current = null;
    activeField = null;
  }

  function pushPendingStemAsSuspect() {
    if (!includeInvalid || !pendingStem || !hasRenderableContent(pendingStem)) return;
    rawQuestions.push({
      explicitNumber: null,
      availablePassageCount: passageRegistry.length,
      questionHtml: sanitizeHtml(pendingStem),
      optionsHtml: [],
      options: [],
      optionLetters: [],
      optionMeta: [],
      explicitAnswerRaw: '',
      explicitForcedShort: false,
      starAnswerIndices: [],
      explanationHtml: '',
      explanationSubStep: 0,
      questionSubStep: 0,
      isSuspectBlock: true
    });
  }

  function startQuestion(explicitNumber, stemHtml, fromPendingPromotion = false) {
    saveCurrentQuestion();
    if (!fromPendingPromotion) {
      pushPendingStemAsSuspect();
    }
    capturingPassage = false;
    pendingStem = null;
    const cleanStem = sanitizeHtml(stemHtml || '');
    current = {
      explicitNumber: Number.isFinite(explicitNumber) ? explicitNumber : null,
      availablePassageCount: passageRegistry.length,
      questionHtml: cleanStem,
      optionsHtml: [],
      options: [],
      optionLetters: [],
      optionMeta: [],
      explicitAnswerRaw: '',
      explicitForcedShort: false,
      starAnswerIndices: [],
      explanationHtml: '',
      explanationSubStep: 0,
      questionSubStep: 0
    };
    activeField = 'question';
  }

  function promotePendingStemIfNeeded() {
    if (!current && pendingStem) {
      startQuestion(null, pendingStem, true);
    }
  }

  function appendOptionData(letter, bodyHtml, isCorrectMarked, fmt) {
    if (!current || current.options.length >= CONFIG.OPTION_LABELS.length) return;
    const cleanHtml = sanitizeHtml(bodyHtml);
    const plain = htmlToPlainText(cleanHtml);
    const idx = current.options.length;
    current.optionsHtml.push(cleanHtml);
    current.options.push(plain);
    current.optionLetters.push(letter ? letter.toUpperCase() : (CONFIG.OPTION_LABELS[idx] || ''));
    current.optionMeta.push(fmt || {
      bodyBoldFull: false,
      bodyUnderlineFull: false,
      labelBoldFull: false,
      labelUnderlineFull: false
    });
    if (isCorrectMarked && !current.starAnswerIndices.includes(idx)) {
      current.starAnswerIndices.push(idx);
    }
    activeField = 'option';
  }

  function addOptionFromPrefixedHtml(optHtml) {
    const cb = stripLeadingCheckboxFromHtml(optHtml);
    const parsed = matchOptionPrefix(cb.html);
    if (!parsed) return false;
    appendOptionData(
      parsed.letter,
      parsed.bodyHtml,
      parsed.isCorrectMarked || cb.checked,
      parsed.fmt
    );
    return true;
  }

  function appendToLastOption(contHtml) {
    if (!current || current.options.length === 0) return;
    const lastIdx = current.options.length - 1;
    const mergedHtml = joinHtmlBlocks(current.optionsHtml[lastIdx], contHtml);
    current.optionsHtml[lastIdx] = mergedHtml;
    current.options[lastIdx] = htmlToPlainText(mergedHtml);
    const prevMeta = current.optionMeta[lastIdx];
    const newFmt = analyzeOptionFormatting(mergedHtml, 0);
    current.optionMeta[lastIdx] = {
      bodyBoldFull: prevMeta.bodyBoldFull && newFmt.bodyBoldFull,
      bodyUnderlineFull: prevMeta.bodyUnderlineFull && newFmt.bodyUnderlineFull,
      labelBoldFull: prevMeta.labelBoldFull,
      labelUnderlineFull: prevMeta.labelUnderlineFull
    };
  }

  function resolveAnswerLetter(questionObj, letter) {
    if (!letter) return -1;
    const upper = letter.toUpperCase();
    const byExplicit = questionObj.optionLetters.indexOf(upper);
    if (byExplicit !== -1) return byExplicit;
    const byLabelPos = letterToOptionIndex(upper);
    return byLabelPos < questionObj.options.length ? byLabelPos : -1;
  }

  function listHasNestedLists(listToken) {
    return listToken.items.some((item) => item.blocks.some((b) => b.kind === 'list' || b.kind === 'table'));
  }

  function listLooksLikeQuestions(listToken) {
    return listToken.items.every((item) => {
      const firstLine = item.blocks.find((b) => b.kind === 'line');
      const txt = firstLine ? htmlToPlainText(firstLine.html) : '';
      return txt.endsWith('?') || QUESTION_PREFIX_RE.test(txt);
    });
  }

  function combineItemLinesHtml(item) {
    let combined = '';
    item.blocks.forEach((blk) => {
      if (blk.kind === 'line') combined = joinHtmlBlocks(combined, blk.html);
    });
    return combined;
  }

  function processRecapLine(plainText) {
    if (RECAP_HEADING_RE.test(plainText)) return;

    // Tangani baris tunggal PG Kompleks (mis. "2. A, C" atau "2. A dan C") sebelum parseRecapPairsFromText
    const singleMulti = plainText.match(/^(\d{1,3})\s*[.)\-–—:]\s*([A-Ea-e](?:\s*(?:,|;|&|\/|\bdan\b|\band\b)\s*[A-Ea-e])+)\s*$/i);
    if (singleMulti) {
      const num = Number(singleMulti[1]);
      const val = singleMulti[2].trim();
      const existing = recapKeyMap.get(num) || { letter: '', rawValue: val, explanationHtml: '' };
      existing.letter = '';
      existing.rawValue = val;
      recapKeyMap.set(num, existing);
      lastRecapNumber = num;
      return;
    }

    // Tangani baris tunggal Benar/Salah (mis. "3. Benar" atau "3. Salah")
    const singleTF = plainText.match(/^(\d{1,3})\s*[.)\-–—:]\s*(benar|salah|true|false)\.?$/i);
    if (singleTF) {
      const num = Number(singleTF[1]);
      const val = singleTF[2].trim();
      const existing = recapKeyMap.get(num) || { letter: '', rawValue: val, explanationHtml: '' };
      existing.letter = '';
      existing.rawValue = val;
      recapKeyMap.set(num, existing);
      lastRecapNumber = num;
      return;
    }

    const pairs = parseRecapPairsFromText(plainText, false);
    const looksLikeMultiTail = pairs.length === 1 && /^\d{1,3}\s*[.)\-–—:]\s*[A-Ea-e]\s*(?:,|;|&|\/|\bdan\b|\band\b)\s*[A-Ea-e]/i.test(plainText);
    if (pairs.length > 0 && !looksLikeMultiTail) {
      pairs.forEach((p) => {
        const existing = recapKeyMap.get(p.number) || { letter: p.letter, rawValue: p.letter, explanationHtml: '' };
        existing.letter = p.letter;
        existing.rawValue = p.rawValue || p.letter;
        if (p.noteText && !existing.explanationHtml) {
          existing.explanationHtml = escapeHtmlText(p.noteText);
        }
        recapKeyMap.set(p.number, existing);
        lastRecapNumber = p.number;
      });
      return;
    }

    // Dukung rekap per baris untuk Isian Singkat atau format lainnya (mis. "4. Soekarno | Sukarno")
    const genericRecap = plainText.match(/^(\d{1,3})\s*[.)\-–—:]\s*(.+)$/);
    if (genericRecap) {
      const num = Number(genericRecap[1]);
      const val = genericRecap[2].trim();
      const existing = recapKeyMap.get(num);
      if (!existing || (!existing.letter && !existing.rawValue)) {
        recapKeyMap.set(num, {
          letter: '',
          rawValue: val,
          explanationHtml: existing ? existing.explanationHtml : ''
        });
        lastRecapNumber = num;
      } else if (existing) {
        const cleanNote = val.replace(EXPLANATION_START_RE, '').trim();
        if (cleanNote) {
          existing.explanationHtml = joinHtmlBlocks(existing.explanationHtml, escapeHtmlText(cleanNote));
        }
      }
      return;
    }

    if (lastRecapNumber !== null && !isHeaderOrInstruction(plainText, false)) {
      const entry = recapKeyMap.get(lastRecapNumber);
      if (entry) {
        const cleanNote = plainText.replace(EXPLANATION_START_RE, '').trim();
        if (cleanNote) {
          entry.explanationHtml = joinHtmlBlocks(entry.explanationHtml, escapeHtmlText(cleanNote));
        }
      }
    }
  }

  function looksLikeNewSectionAfterRecap(cleanHtml, plainText) {
    if (STRONG_MID_HEADER_RE.test(plainText) || matchPassageIntro(plainText)) return true;
    const qStart = matchQuestionStart(cleanHtml);
    if (qStart && (qStart.bodyText.endsWith('?') || qStart.bodyText.length > 20)) {
      const recapOnly = parseRecapPairsFromText(plainText, false);
      if (recapOnly.length === 0 || qStart.bodyText.endsWith('?')) return true;
    }
    return false;
  }

  function processLine(rawLineHtml, isHeading = false, allowUnnumberedStem = true) {
    const cleanHtml = sanitizeHtml(rawLineHtml);
    const plain = htmlToPlainText(cleanHtml);
    if (!hasRenderableContent(cleanHtml)) return;

    // 1. Judul blok rekap "Kunci Jawaban"
    if (RECAP_HEADING_RE.test(plain) && (hasRealQuestion() || (current && (current.options.length >= 2 || current.explicitAnswerRaw || current.explicitNumber !== null)))) {
      saveCurrentQuestion();
      capturingPassage = false;
      pendingStem = null;
      inAnswerKeySection = true;
      return;
    }

    // 2. Isi blok rekap "Kunci Jawaban"
    if (inAnswerKeySection) {
      if (looksLikeNewSectionAfterRecap(cleanHtml, plain)) {
        inAnswerKeySection = false;
        lastRecapNumber = null;
      } else {
        processRecapLine(plain);
        return;
      }
    }

    // 3. Baris rekap kunci langsung tanpa judul
    if (
      activeField !== 'explanation' &&
      !capturingPassage &&
      (hasRealQuestion() || (current && current.options.length >= 2))
    ) {
      const inlinePairs = parseRecapPairsFromText(plain, true);
      if (inlinePairs.length >= 2) {
        saveCurrentQuestion();
        pendingStem = null;
        inAnswerKeySection = true;
        inlinePairs.forEach((p) => {
          recapKeyMap.set(p.number, { letter: p.letter, rawValue: p.letter, explanationHtml: '' });
          lastRecapNumber = p.number;
        });
        return;
      }
    }

    // 4. Baris kunci jawaban per soal (single, multiple, true_false, short)
    const ansMatch = matchAnswerLine(plain);
    if (ansMatch && current) {
      current.explicitAnswerRaw = ansMatch.rawValue;
      current.explicitForcedShort = ansMatch.forcedShort;
      activeField = 'answer';
      return;
    }

    // 5. Awal blok pembahasan ("Pembahasan: ...")
    const expStart = matchExplanationStart(cleanHtml);
    if (expStart && current) {
      activeField = 'explanation';
      current.explanationSubStep = 0;
      if (expStart.bodyHtml) {
        current.explanationHtml = joinHtmlBlocks(current.explanationHtml, expStart.bodyHtml);
      }
      return;
    }

    // 5b. Pengantar teks bacaan bersama ("Bacalah teks berikut untuk soal nomor 1–3")
    const passageIntro = matchPassageIntro(plain);
    if (passageIntro) {
      saveCurrentQuestion();
      pushPendingStemAsSuspect();
      pendingStem = null;
      const passageObj = {
        label: passageIntro.label,
        numbers: new Set(passageIntro.numbers),
        html: passageIntro.inlineBody ? escapeHtmlText(passageIntro.inlineBody) : ''
      };
      passageRegistry.push(passageObj);
      activePassage = passageObj;
      capturingPassage = true;
      return;
    }

    // 6. Abaikan header/petunjuk (kecuali sedang membaca isi passage)
    if (!capturingPassage) {
      if (!current && !hasRealQuestion() && isHeaderOrInstruction(plain, isHeading)) {
        pendingStem = null;
        return;
      }
      if (isHeaderOrInstruction(plain, isHeading, true)) {
        if (current && activeField === 'answer') saveCurrentQuestion();
        return;
      }
    }

    // 7. Opsi jawaban horizontal dalam satu baris
    const expectedOptIdx = current ? current.options.length : 0;
    const horizontalChunks = splitHorizontalOptions(cleanHtml, expectedOptIdx);
    if (horizontalChunks && activeField !== 'explanation' && !capturingPassage) {
      if (!current && pendingStem) promotePendingStemIfNeeded();
      if (current) {
        horizontalChunks.forEach((chunk) => addOptionFromPrefixedHtml(chunk));
        return;
      }
    }

    // 8. Opsi jawaban tunggal (mendukung awalan checkbox ☐ / [ ] / [x])
    const cbStripped = stripLeadingCheckboxFromHtml(cleanHtml);
    const optMatch = matchOptionPrefix(cbStripped.html);
    if (optMatch && activeField !== 'explanation' && !capturingPassage) {
      if (!current && optMatch.optionIndex === 0 && pendingStem) promotePendingStemIfNeeded();
      if (current) {
        appendOptionData(
          optMatch.letter,
          optMatch.bodyHtml,
          optMatch.isCorrectMarked || cbStripped.checked,
          optMatch.fmt
        );
        return;
      }
    }

    // 9. Penomoran manual soal ("1.", "1)", "Soal 1:", "No. 1")
    const qStart = matchQuestionStart(cleanHtml);
    if (qStart && !isHeading) {
      if (activeField === 'question' && current && current.options.length === 0 && !current.explicitAnswerRaw && !qStart.explicitPrefixWord) {
        const usesParenStyle = /^\s*\d{1,3}\s*\)/.test(plain);
        const stemPlain = htmlToPlainText(current.questionHtml);
        const stemExpectsStatements = STATEMENT_INTRO_RE.test(stemPlain) || /:\s*$/.test(stemPlain.trim());
        const expectedNextQ = current.explicitNumber !== null ? current.explicitNumber + 1 : null;

        if (
          qStart.number === 1 &&
          (stemExpectsStatements || usesParenStyle || (expectedNextQ !== null && expectedNextQ !== 1))
        ) {
          current.questionSubStep = 1;
          current.questionHtml = joinHtmlBlocks(current.questionHtml, cleanHtml);
          return;
        }
        if (current.questionSubStep > 0 && qStart.number === current.questionSubStep + 1) {
          current.questionSubStep = qStart.number;
          current.questionHtml = joinHtmlBlocks(current.questionHtml, cleanHtml);
          return;
        }
        if (usesParenStyle && expectedNextQ !== null && qStart.number !== expectedNextQ) {
          current.questionHtml = joinHtmlBlocks(current.questionHtml, cleanHtml);
          return;
        }
      }
      if (activeField === 'explanation' && current && !qStart.explicitPrefixWord) {
        if (qStart.number === 1) {
          current.explanationSubStep = 1;
          current.explanationHtml = joinHtmlBlocks(current.explanationHtml, cleanHtml);
          return;
        }
        if (current.explanationSubStep > 0 && qStart.number === current.explanationSubStep + 1) {
          current.explanationSubStep = qStart.number;
          current.explanationHtml = joinHtmlBlocks(current.explanationHtml, cleanHtml);
          return;
        }
        const expectedNext = current.explicitNumber !== null ? current.explicitNumber + 1 : null;
        if (expectedNext !== null && qStart.number !== expectedNext) {
          current.explanationHtml = joinHtmlBlocks(current.explanationHtml, cleanHtml);
          return;
        }
      }
      if (isHeaderOrInstruction(qStart.bodyText, false)) return;
      startQuestion(qStart.number, qStart.bodyHtml);
      return;
    }

    // 10. Baris teks lanjutan
    if (capturingPassage && activePassage) {
      activePassage.html = joinHtmlBlocks(activePassage.html, cleanHtml);
      return;
    }
    if (!current) {
      if (allowUnnumberedStem && !isHeading && (pendingStem || !looksLikeAllCapsTitle(plain))) {
        pendingStem = joinHtmlBlocks(pendingStem || '', cleanHtml);
      }
      return;
    }
    if (activeField === 'explanation') {
      current.explanationHtml = joinHtmlBlocks(current.explanationHtml, cleanHtml);
      return;
    }
    if (activeField === 'option' && current.options.length > 0) {
      appendToLastOption(cleanHtml);
      return;
    }
    if (activeField === 'question' && current.options.length === 0) {
      current.questionHtml = joinHtmlBlocks(current.questionHtml, cleanHtml);
      return;
    }
    if (activeField === 'answer' && !isHeading && !looksLikeAllCapsTitle(plain)) {
      saveCurrentQuestion();
      pendingStem = joinHtmlBlocks(pendingStem || '', cleanHtml);
    }
  }

  function processOptionsListToken(listToken) {
    listToken.items.forEach((item, idx) => {
      const combinedHtml = combineItemLinesHtml(item);
      if (!hasRenderableContent(combinedHtml)) return;
      if (addOptionFromPrefixedHtml(combinedHtml)) return;

      const cb = stripLeadingCheckboxFromHtml(combinedHtml);
      const root = parseHtmlToDoc(cb.html).body;
      const isCorrectMarked = stripOptionStars(root) || cb.checked;
      const cleanBody = sanitizeHtml(serializeFragmentToHtml(root));
      const fmt = analyzeOptionFormatting(cleanBody, 0);
      appendOptionData(CONFIG.OPTION_LABELS[idx] || '', cleanBody, isCorrectMarked, fmt);
    });
  }

  function tokenStartsWithAnswer(tok) {
    if (!tok || tok.type !== 'paragraph' || !tok.lines || tok.lines.length === 0) return false;
    return matchAnswerLine(htmlToPlainText(tok.lines[0])) !== null;
  }

  function hasUpcomingOptionList(tokenList, startIdx) {
    for (let i = startIdx; i < tokenList.length && i < startIdx + 5; i += 1) {
      const t = tokenList[i];
      if (!t) continue;
      if (t.type === 'paragraph' && t.lines && t.lines.length > 0) {
        const firstPlain = htmlToPlainText(t.lines[0]);
        if (matchAnswerLine(firstPlain) !== null) return false;
        if (RECAP_HEADING_RE.test(firstPlain)) return false;
        if (matchQuestionStart(t.lines[0])) return false;
        if (matchOptionPrefix(stripLeadingCheckboxFromHtml(t.lines[0]).html)) return true;
        if (splitHorizontalOptions(t.lines[0], 0)) return true;
        continue;
      }
      if (t.type === 'list') {
        return !listHasNestedLists(t) &&
          t.items.length >= 2 &&
          t.items.length <= CONFIG.OPTION_LABELS.length &&
          !listLooksLikeQuestions(t);
      }
      if (t.type === 'table') {
        if (hasOptionLayoutSignals(t, false)) return true;
        continue;
      }
      break;
    }
    return false;
  }

  function hasUpcomingOptionListInBlocks(blocks, startIdx) {
    for (let i = startIdx; i < blocks.length && i < startIdx + 5; i += 1) {
      const b = blocks[i];
      if (!b) continue;
      if (b.kind === 'line') {
        const plain = htmlToPlainText(b.html);
        if (matchAnswerLine(plain) !== null) return false;
        if (matchOptionPrefix(stripLeadingCheckboxFromHtml(b.html).html)) return true;
        if (splitHorizontalOptions(b.html, 0)) return true;
        continue;
      }
      if (b.kind === 'list') {
        return !listHasNestedLists(b.token) &&
          b.token.items.length >= 2 &&
          b.token.items.length <= CONFIG.OPTION_LABELS.length &&
          !listLooksLikeQuestions(b.token);
      }
      if (b.kind === 'table' && hasOptionLayoutSignals(b.token, false)) return true;
    }
    return false;
  }

  function listLooksLikeStatements(listToken, nextToken, hasFollowingOptionList = false) {
    if (!current || !listToken || !listToken.items.length) return false;
    if (tokenStartsWithAnswer(nextToken)) return false;
    if (hasFollowingOptionList) return true;
    const stemPlain = htmlToPlainText(current.questionHtml);
    if (STATEMENT_INTRO_RE.test(stemPlain)) return true;

    if (nextToken && (nextToken.type === 'paragraph' || nextToken.type === 'table')) {
      let nextFirstPlain = '';
      let nextFirstHtml = '';
      if (nextToken.type === 'paragraph' && nextToken.lines.length > 0) {
        nextFirstHtml = nextToken.lines[0];
        nextFirstPlain = htmlToPlainText(nextFirstHtml);
      } else if (nextToken.type === 'table' && nextToken.rows.length > 0 && nextToken.rows[0].length > 0) {
        nextFirstHtml = nextToken.rows[0][0].html;
        nextFirstPlain = nextToken.rows[0][0].text;
      }
      if (nextFirstPlain && !matchQuestionStart(nextFirstHtml)) {
        if (FOLLOWUP_QUESTION_RE.test(nextFirstPlain)) return true;
        const firstOpt = matchOptionPrefix(nextFirstHtml);
        if (firstOpt && firstOpt.optionIndex === 0) return true;
        if (splitHorizontalOptions(nextFirstHtml, 0)) return true;
      }
    }
    return false;
  }

  function processListToken(listToken, depth = 0, nextToken = null, hasFollowingOptionList = false) {
    if (inAnswerKeySection) {
      listToken.items.forEach((item, idx) => {
        const plain = htmlToPlainText(combineItemLinesHtml(item));
        const onlyLetter = plain.trim().match(/^\*?\s*([A-Ea-e])[.)]?$/);
        if (onlyLetter) {
          const num = idx + 1;
          recapKeyMap.set(num, { letter: onlyLetter[1].toUpperCase(), rawValue: onlyLetter[1].toUpperCase(), explanationHtml: '' });
          lastRecapNumber = num;
        } else {
          processRecapLine(plain);
        }
      });
      return;
    }

    if (capturingPassage && activePassage && !current && !listHasNestedLists(listToken) && !listLooksLikeQuestions(listToken)) {
      listToken.items.forEach((item, idx) => {
        const itemHtml = combineItemLinesHtml(item);
        if (!hasRenderableContent(itemHtml)) return;
        const marker = listToken.ordered ? `${idx + 1}. ` : '• ';
        activePassage.html = joinHtmlBlocks(activePassage.html, `${marker}${itemHtml}`);
      });
      return;
    }

    if (current && activeField === 'explanation' && !listHasNestedLists(listToken)) {
      listToken.items.forEach((item, idx) => {
        const itemHtml = combineItemLinesHtml(item);
        if (!hasRenderableContent(itemHtml)) return;
        const marker = listToken.ordered ? `${idx + 1}. ` : '• ';
        current.explanationHtml = joinHtmlBlocks(current.explanationHtml, `${marker}${itemHtml}`);
      });
      return;
    }

    // Tangani kasus baris kunci ("ANS: ...") ikut masuk sebagai <li> terakhir di dalam daftar opsi
    if (
      !listHasNestedLists(listToken) &&
      listToken.items.length >= 3 &&
      listToken.items.length <= CONFIG.OPTION_LABELS.length + 1 &&
      (!current || current.options.length === 0 || activeField === 'answer')
    ) {
      const lastItem = listToken.items[listToken.items.length - 1];
      const lastItemHtml = combineItemLinesHtml(lastItem);
      const lastItemPlain = htmlToPlainText(lastItemHtml);
      if (matchAnswerLine(lastItemPlain) !== null) {
        if (activeField === 'answer' && pendingStem) {
          saveCurrentQuestion();
        }
        if (!current && pendingStem) {
          promotePendingStemIfNeeded();
        }
        const optItems = listToken.items.slice(0, -1);
        if (current && current.options.length === 0 && optItems.length >= 2 && optItems.length <= CONFIG.OPTION_LABELS.length) {
          processOptionsListToken({ ...listToken, items: optItems });
          processLine(lastItemHtml, false, false);
          return;
        }
      }
    }

    // Tangani kasus Mammoth menggabungkan [pengantar soal, pernyataan 1, pernyataan 2, ...]
    // menjadi 1 <ol> datar (karena berbeda numId tetapi sama ilvl=0) yang diikuti paragraf
    // pertanyaan lanjutan dan daftar opsi jawaban.
    if (
      listToken.ordered &&
      !listHasNestedLists(listToken) &&
      listToken.items.length >= 2 &&
      !tokenStartsWithAnswer(nextToken) &&
      hasFollowingOptionList &&
      (!current || activeField === 'answer')
    ) {
      const firstItemHtml = combineItemLinesHtml(listToken.items[0]);
      const firstItemPlain = htmlToPlainText(firstItemHtml);
      if (hasRenderableContent(firstItemHtml) && STATEMENT_INTRO_RE.test(firstItemPlain)) {
        if (activeField === 'answer') saveCurrentQuestion();
        startQuestion(null, firstItemHtml, true);
        listToken.items.slice(1).forEach((item, idx) => {
          const itemHtml = combineItemLinesHtml(item);
          if (!hasRenderableContent(itemHtml)) return;
          current.questionHtml = joinHtmlBlocks(current.questionHtml, `${idx + 1}. ${itemHtml}`);
        });
        return;
      }
    }

    // Tangani kasus 1 <ol> datar berisi [pertanyaan, opsi A, opsi B, ..., opsi E] diikuti baris "ANS: ..."
    if (
      !listHasNestedLists(listToken) &&
      listToken.items.length >= 3 &&
      listToken.items.length <= CONFIG.OPTION_LABELS.length + 1 &&
      tokenStartsWithAnswer(nextToken) &&
      (!current || activeField === 'answer' || (current.options.length === 0 && !hasRenderableContent(current.questionHtml)))
    ) {
      const firstItemHtml = combineItemLinesHtml(listToken.items[0]);
      const restItems = listToken.items.slice(1);
      const restLookLikeOptions = restItems.every((item) => {
        const txt = htmlToPlainText(combineItemLinesHtml(item));
        return !QUESTION_PREFIX_RE.test(txt);
      });
      if (hasRenderableContent(firstItemHtml) && restLookLikeOptions && restItems.length >= 2 && restItems.length <= CONFIG.OPTION_LABELS.length) {
        if (activeField === 'answer') saveCurrentQuestion();
        startQuestion(null, firstItemHtml, true);
        processOptionsListToken({ ...listToken, items: restItems });
        return;
      }
    }

    // Jika stem sebelumnya masih berada di pendingStem (soal tanpa nomor / diputus oleh ANS:),
    // promosikan menjadi soal aktif sebelum memeriksa apakah list ini pernyataan atau opsi A–E.
    if (
      !current &&
      pendingStem &&
      !listHasNestedLists(listToken) &&
      !listLooksLikeQuestions(listToken) &&
      (
        hasFollowingOptionList ||
        tokenStartsWithAnswer(nextToken) ||
        STATEMENT_INTRO_RE.test(htmlToPlainText(pendingStem)) ||
        (listToken.items.length >= 2 && listToken.items.length <= CONFIG.OPTION_LABELS.length)
      )
    ) {
      promotePendingStemIfNeeded();
    }

    // Daftar berbutir/bernomor berisi 1 item yang berada di dalam stem pertanyaan (mis. terpotong page break)
    // harus digabung ke teks pertanyaan, bukan dijadikan soal baru.
    if (
      current &&
      current.options.length === 0 &&
      activeField === 'question' &&
      !listHasNestedLists(listToken) &&
      listToken.items.length === 1 &&
      !listLooksLikeQuestions(listToken)
    ) {
      const onlyHtml = combineItemLinesHtml(listToken.items[0]);
      if (hasRenderableContent(onlyHtml) && !matchOptionPrefix(stripLeadingCheckboxFromHtml(onlyHtml).html)) {
        const marker = listToken.ordered ? '1. ' : '• ';
        current.questionHtml = joinHtmlBlocks(current.questionHtml, `${marker}${onlyHtml}`);
        return;
      }
    }

    if (
      current &&
      current.options.length === 0 &&
      activeField === 'question' &&
      !listHasNestedLists(listToken) &&
      listLooksLikeStatements(listToken, nextToken, hasFollowingOptionList)
    ) {
      listToken.items.forEach((item, idx) => {
        const itemHtml = combineItemLinesHtml(item);
        if (!hasRenderableContent(itemHtml)) return;
        const marker = listToken.ordered ? `${idx + 1}. ` : '• ';
        current.questionHtml = joinHtmlBlocks(current.questionHtml, `${marker}${itemHtml}`);
      });
      return;
    }

    const isCandidateOptionList =
      !listHasNestedLists(listToken) &&
      listToken.items.length >= 2 &&
      listToken.items.length <= CONFIG.OPTION_LABELS.length &&
      current &&
      current.options.length === 0 &&
      activeField === 'question' &&
      (depth > 0 || tokenStartsWithAnswer(nextToken) || !listLooksLikeQuestions(listToken));

    if (isCandidateOptionList) {
      processOptionsListToken(listToken);
      return;
    }

    if (!listToken.ordered && depth === 0) {
      listToken.items.forEach((item) => {
        item.blocks.forEach((blk) => {
          if (blk.kind === 'line') processLine(blk.html);
          else if (blk.kind === 'list') processListToken(blk.token, depth + 1);
          else if (blk.kind === 'table') processTableToken(blk.token);
        });
      });
      return;
    }

    listToken.items.forEach((item) => {
      const firstLineBlk = item.blocks.find((b) => b.kind === 'line');
      const firstPlain = firstLineBlk ? htmlToPlainText(firstLineBlk.html) : '';
      const hasSubBlocks = item.blocks.some((b) => b.kind === 'list' || b.kind === 'table');
      if (!hasSubBlocks && isHeaderOrInstruction(firstPlain, false)) return;

      const qStart = firstLineBlk ? matchQuestionStart(firstLineBlk.html) : null;
      const num = qStart && qStart.number ? qStart.number : (autoQuestionCounter + 1);
      autoQuestionCounter = num;
      startQuestion(num, '');

      item.blocks.forEach((blk, bIdx) => {
        const nextBlk = bIdx + 1 < item.blocks.length ? item.blocks[bIdx + 1] : null;
        const pseudoNext = nextBlk
          ? (nextBlk.kind === 'line'
              ? { type: 'paragraph', lines: [nextBlk.html] }
              : (nextBlk.kind === 'table' ? nextBlk.token : null))
          : null;
        if (blk.kind === 'line') {
          if (blk === firstLineBlk && qStart) {
            if (qStart.bodyHtml) current.questionHtml = qStart.bodyHtml;
          } else {
            processLine(blk.html, false, false);
          }
        } else if (blk.kind === 'list') {
          processListToken(blk.token, depth + 1, pseudoNext, hasUpcomingOptionListInBlocks(item.blocks, bIdx + 1));
        } else if (blk.kind === 'table') {
          processTableToken(blk.token);
        }
      });
    });
  }

  function firstRowLooksLikeDataHeader(tableToken) {
    if (!tableToken.rows || tableToken.rows.length < 2) return false;
    const headerRow = tableToken.rows[0].filter((c) => hasRenderableContent(c.html));
    if (headerRow.length < 2) return false;

    let keywordHits = 0;
    let shortTextCells = 0;
    headerRow.forEach((c) => {
      const t = c.text.replace(/\s+/g, ' ').trim();
      if (!t || t.length > 35 || containsImageTag(c.html)) return;
      if (DATA_TABLE_HEADER_RE.test(t)) keywordHits += 1;
      if (!/^\d+(?:[.,]\d+)?$/.test(t) && t.length <= 25 && !t.endsWith('?')) {
        shortTextCells += 1;
      }
    });

    if (keywordHits >= 2) return true;
    if (keywordHits >= 1 && shortTextCells === headerRow.length) return true;

    // Baris 0 berupa label teks singkat & baris data berisi angka
    if (shortTextCells === headerRow.length) {
      const hasNumericBodyCell = tableToken.rows.slice(1).some((row) =>
        row.some((c) => /^[-+]?\d+(?:[.,]\d+)?\s*%?$/.test(c.text.trim()))
      );
      if (hasNumericBodyCell) return true;
    }
    return false;
  }

  function looksLikeQuestionBankTable(tableToken) {
    let qRows = 0;
    tableToken.rows.forEach((row) => {
      const nonEmpty = row.filter((c) => hasRenderableContent(c.html));
      if (
        nonEmpty.length >= 2 &&
        /^\d{1,3}[.)]?$/.test(nonEmpty[0].text.trim()) &&
        (nonEmpty[1].text.trim().endsWith('?') || /\bA\s*[.)]\s+/.test(nonEmpty[1].text))
      ) {
        qRows += 1;
      }
    });
    return qRows > 0;
  }

  function hasOptionLayoutSignals(tableToken, strictPunctuation) {
    const labelRe = strictPunctuation
      ? /^(\*?)\s*([A-Ea-e])\s*[.)]\s*$/
      : OPTION_LABEL_ONLY_RE;

    return tableToken.rows.some((row) => {
      const nonEmpty = row.filter((c) => hasRenderableContent(c.html));
      if (nonEmpty.length === 0) return false;

      // Sel berisi opsi berawalan A./B) atau opsi horizontal
      if (nonEmpty.some((cell) => cell.lines.some((line) => (
        Boolean(matchOptionPrefix(stripLeadingCheckboxFromHtml(line).html)) || Boolean(splitHorizontalOptions(line, 0))
      )))) {
        return true;
      }

      // Pasangan sel | A. | isi | (atau | A. | isi | B. | isi |)
      if (nonEmpty.length >= 2 && nonEmpty.length % 2 === 0) {
        let allPairs = true;
        for (let i = 0; i < nonEmpty.length; i += 2) {
          const lm = nonEmpty[i].text.trim().match(labelRe);
          const nextIsLabel = labelRe.test(nonEmpty[i + 1].text.trim());
          if (!lm || nextIsLabel) {
            allPairs = false;
            break;
          }
          // Pada tabel 2 kolom tanpa tanda baca, cegah salah deteksi baris data "| A | 10 |"
          if (!strictPunctuation && !/[.)*]/.test(nonEmpty[i].text) && lm[2].toUpperCase() !== 'A' && i === 0) {
            const firstNum = nonEmpty[i + 1].text.trim();
            if (/^[-+]?\d+(?:[.,]\d+)?$/.test(firstNum)) {
              allPairs = false;
              break;
            }
          }
        }
        if (allPairs) return true;
      }
      return false;
    });
  }

  function looksLikeDataTable(tableToken) {
    if (!tableToken.rawHtml || !tableToken.rows || tableToken.rows.length === 0) return false;
    if (capturingPassage && activePassage && !hasOptionLayoutSignals(tableToken, true)) return true;
    const stemPlain = current
      ? htmlToPlainText(current.questionHtml)
      : (pendingStem ? htmlToPlainText(pendingStem) : '');
    const stemSuggestsTable = TABLE_INTRO_RE.test(stemPlain);
    const hasHeader = tableToken.hasThHeader || firstRowLooksLikeDataHeader(tableToken);
    if (hasOptionLayoutSignals(tableToken, hasHeader || stemSuggestsTable)) return false;
    if (hasHeader) return true;
    if (current && activeField === 'explanation') return true;
    if (current && activeField === 'option') return true;
    if (current && activeField === 'question' && current.options.length === 0 && !looksLikeQuestionBankTable(tableToken)) return true;
    if (!current && pendingStem && stemSuggestsTable) return true;
    if (tableToken.hasImages && !looksLikeQuestionBankTable(tableToken)) return true;
    return false;
  }

  function processTableToken(tableToken) {
    const parsedRecap = tryParseRecapTable(tableToken.rows, inAnswerKeySection);
    if (parsedRecap && parsedRecap.size > 0) {
      saveCurrentQuestion();
      capturingPassage = false;
      pendingStem = null;
      inAnswerKeySection = true;
      parsedRecap.forEach((val, num) => {
        const existing = recapKeyMap.get(num) || { letter: val.letter, rawValue: val.rawValue || val.letter, explanationHtml: '' };
        existing.letter = val.letter;
        existing.rawValue = val.rawValue || val.letter;
        if (val.explanationHtml && !existing.explanationHtml) {
          existing.explanationHtml = val.explanationHtml;
        }
        recapKeyMap.set(num, existing);
        lastRecapNumber = num;
      });
      return;
    }

    if (inAnswerKeySection) return;

    if (looksLikeDataTable(tableToken)) {
      if (capturingPassage && activePassage) {
        activePassage.html = joinHtmlBlocks(activePassage.html, tableToken.rawHtml);
        return;
      }
      if (current) {
        if (activeField === 'explanation') {
          current.explanationHtml = joinHtmlBlocks(current.explanationHtml, tableToken.rawHtml);
        } else if (activeField === 'option' && current.options.length > 0) {
          appendToLastOption(tableToken.rawHtml);
        } else if (activeField === 'question' && current.options.length === 0) {
          current.questionHtml = joinHtmlBlocks(current.questionHtml, tableToken.rawHtml);
        } else {
          saveCurrentQuestion();
          pendingStem = joinHtmlBlocks(pendingStem || '', tableToken.rawHtml);
        }
      } else {
        pendingStem = joinHtmlBlocks(pendingStem || '', tableToken.rawHtml);
      }
      return;
    }

    tableToken.rows.forEach((row) => {
      const nonEmpty = row.filter((c) => hasRenderableContent(c.html));
      if (nonEmpty.length === 0) return;

      if (
        nonEmpty.length >= 2 &&
        /^\d{1,3}[.)]?$/.test(nonEmpty[0].text.trim()) &&
        nonEmpty[1].text.trim().length > 1 &&
        !OPTION_LABEL_ONLY_RE.test(nonEmpty[1].text.trim())
      ) {
        const qNum = Number(nonEmpty[0].text.trim().replace(/[.)]/g, ''));
        if (!OPTION_LABEL_ONLY_RE.test(nonEmpty[0].text.trim())) {
          startQuestion(qNum, nonEmpty[1].html);
          return;
        }
      }

      let handledAsPairs = false;
      if (nonEmpty.length >= 2 && nonEmpty.length % 2 === 0) {
        const allValidPairs = [];
        let ok = true;
        for (let i = 0; i < nonEmpty.length; i += 2) {
          const lm = nonEmpty[i].text.trim().match(OPTION_LABEL_ONLY_RE);
          const nextIsLabel = OPTION_LABEL_ONLY_RE.test(nonEmpty[i + 1].text.trim());
          if (lm && !nextIsLabel) {
            allValidPairs.push({ labelMatch: lm, labelCell: nonEmpty[i], bodyCell: nonEmpty[i + 1] });
          } else {
            ok = false;
            break;
          }
        }
        if (ok && allValidPairs.length > 0 && current) {
          handledAsPairs = true;
          allValidPairs.forEach(({ labelMatch, labelCell, bodyCell }) => {
            const cb = stripLeadingCheckboxFromHtml(bodyCell.html);
            const bodyRoot = parseHtmlToDoc(cb.html).body;
            const bodyStar = stripOptionStars(bodyRoot);
            const cleanBody = sanitizeHtml(serializeFragmentToHtml(bodyRoot));
            const labelFlatLen = getNodeFlatText(parseHtmlToDoc(labelCell.html).body).length;
            const labelFmt = analyzeOptionFormatting(labelCell.html, labelFlatLen);
            const bodyFmt = analyzeOptionFormatting(cleanBody, 0);
            appendOptionData(
              labelMatch[2].toUpperCase(),
              cleanBody,
              labelMatch[1] === '*' || bodyStar || cb.checked,
              {
                bodyBoldFull: bodyFmt.bodyBoldFull,
                bodyUnderlineFull: bodyFmt.bodyUnderlineFull,
                labelBoldFull: labelFmt.labelBoldFull,
                labelUnderlineFull: labelFmt.labelUnderlineFull
              }
            );
          });
        }
      }

      if (handledAsPairs) return;

      nonEmpty.forEach((cell) => {
        if (cell.lines.length > 1) {
          const firstIsOpt = Boolean(matchOptionPrefix(stripLeadingCheckboxFromHtml(cell.lines[0]).html));
          const restHasMarker = cell.lines.slice(1).some((l) => (
            matchOptionPrefix(stripLeadingCheckboxFromHtml(l).html) ||
            splitHorizontalOptions(l, 0) ||
            matchAnswerLine(htmlToPlainText(l)) !== null ||
            matchExplanationStart(l)
          ));
          if (firstIsOpt && !restHasMarker && current) {
            addOptionFromPrefixedHtml(cell.lines[0]);
            cell.lines.slice(1).forEach((contLine) => appendToLastOption(contLine));
            return;
          }
        }
        cell.lines.forEach((lineHtml) => processLine(lineHtml, false, true));
      });
    });
  }

  tokens.forEach((token, idx) => {
    const nextToken = idx + 1 < tokens.length ? tokens[idx + 1] : null;
    if (token.type === 'heading') {
      token.lines.forEach((lineHtml) => processLine(lineHtml, true, false));
    } else if (token.type === 'paragraph') {
      token.lines.forEach((lineHtml) => processLine(lineHtml, false, true));
    } else if (token.type === 'list') {
      processListToken(token, 0, nextToken, hasUpcomingOptionList(tokens, idx + 1));
    } else if (token.type === 'table') {
      processTableToken(token);
    }
  });

  saveCurrentQuestion();
  pushPendingStemAsSuspect();

  // Finalisasi: tempelkan passage + tentukan tipe soal & kunci jawaban
  const questions = [];
  const draftQuestions = [];
  let nonSuspectCounter = 0;

  rawQuestions.forEach((q) => {
    const isSuspectBlock = Boolean(q.isSuspectBlock);
    if (!isSuspectBlock) {
      nonSuspectCounter += 1;
    }

    const questionHtml = sanitizeHtml(q.questionHtml);
    const questionPlain = htmlToPlainText(questionHtml);
    const lookupNumber = q.explicitNumber !== null
      ? q.explicitNumber
      : (isSuspectBlock ? null : nonSuspectCounter);
    const recapEntry = lookupNumber !== null ? recapKeyMap.get(lookupNumber) : undefined;
    const rawKey = q.explicitAnswerRaw || (recapEntry ? (recapEntry.rawValue || recapEntry.letter || '') : '');
    const explanationHtml = q.explanationHtml || (recapEntry ? recapEntry.explanationHtml : '');
    const expPlain = htmlToPlainText(explanationHtml);
    const expCleanHtml = sanitizeHtml(explanationHtml);

    let matchedPassage = null;
    if (lookupNumber !== null) {
      for (let p = q.availablePassageCount - 1; p >= 0; p -= 1) {
        const cand = passageRegistry[p];
        if (cand.numbers.has(lookupNumber) && hasRenderableContent(cand.html)) {
          matchedPassage = cand;
          break;
        }
      }
    }
    const passageFields = matchedPassage
      ? {
          passage: htmlToPlainText(matchedPassage.html),
          passageHtml: sanitizeHtml(matchedPassage.html),
          passageLabel: matchedPassage.label
        }
      : {};

    const cleanOptions = q.options.slice();
    const cleanOptionsHtml = q.optionsHtml.map((h) => sanitizeHtml(h));

    // Kasus 0: teks pertanyaan kosong
    if (!hasRenderableContent(questionHtml)) {
      skippedCount += 1;
      if (includeInvalid) {
        const tfOpts = isTrueFalseOptions(cleanOptions);
        draftQuestions.push({
          type: q.explicitForcedShort ? 'short' : (tfOpts ? 'true_false' : 'single'),
          ...passageFields,
          question: '',
          questionHtml: '',
          options: cleanOptions,
          optionsHtml: cleanOptionsHtml,
          answerIndex: null,
          answerIndices: [],
          acceptedAnswers: q.explicitForcedShort ? splitShortAnswers(rawKey) : [],
          explanation: expPlain,
          explanationHtml: expCleanHtml,
          rawKeyHint: rawKey,
          isSuspectBlock
        });
      }
      return;
    }

    // Kasus 1: soal tanpa opsi -> true_false, short, atau belum lengkap / suspect kop surat
    if (q.options.length === 0) {
      if (!rawKey) {
        if (includeInvalid) {
          draftQuestions.push({
            type: q.explicitForcedShort ? 'short' : 'single',
            ...passageFields,
            question: questionPlain,
            questionHtml,
            options: [],
            optionsHtml: [],
            answerIndex: null,
            answerIndices: [],
            acceptedAnswers: [],
            explanation: expPlain,
            explanationHtml: expCleanHtml,
            rawKeyHint: '',
            isSuspectBlock
          });
        }
        return;
      }

      if (q.explicitForcedShort) {
        const acceptedAnswers = splitShortAnswers(rawKey);
        if (acceptedAnswers.length > 0) {
          const item = {
            type: 'short',
            ...passageFields,
            question: questionPlain,
            questionHtml,
            options: [],
            optionsHtml: [],
            acceptedAnswers,
            explanation: expPlain,
            explanationHtml: expCleanHtml
          };
          questions.push(item);
          if (includeInvalid) draftQuestions.push({ ...item, isSuspectBlock: false });
        } else {
          skippedCount += 1;
          if (includeInvalid) {
            draftQuestions.push({
              type: 'short',
              ...passageFields,
              question: questionPlain,
              questionHtml,
              options: [],
              optionsHtml: [],
              acceptedAnswers: [],
              explanation: expPlain,
              explanationHtml: expCleanHtml,
              rawKeyHint: rawKey,
              isSuspectBlock
            });
          }
        }
        return;
      }

      const tfBool = matchTrueFalseWord(rawKey);
      if (tfBool !== null) {
        const item = {
          type: 'true_false',
          ...passageFields,
          question: questionPlain,
          questionHtml,
          options: ['Benar', 'Salah'],
          optionsHtml: ['Benar', 'Salah'],
          answerIndex: tfBool ? 0 : 1,
          explanation: expPlain,
          explanationHtml: expCleanHtml
        };
        questions.push(item);
        if (includeInvalid) draftQuestions.push({ ...item, isSuspectBlock: false });
        return;
      }

      if (/^[A-Ea-e][.)]?$/i.test(rawKey.trim())) {
        skippedCount += 1;
        if (includeInvalid) {
          draftQuestions.push({
            type: 'single',
            ...passageFields,
            question: questionPlain,
            questionHtml,
            options: [],
            optionsHtml: [],
            answerIndex: null,
            answerIndices: [],
            acceptedAnswers: [],
            explanation: expPlain,
            explanationHtml: expCleanHtml,
            rawKeyHint: rawKey,
            isSuspectBlock
          });
        }
        return;
      }

      const acceptedAnswers = splitShortAnswers(rawKey);
      if (acceptedAnswers.length > 0) {
        const item = {
          type: 'short',
          ...passageFields,
          question: questionPlain,
          questionHtml,
          options: [],
          optionsHtml: [],
          acceptedAnswers,
          explanation: expPlain,
          explanationHtml: expCleanHtml
        };
        questions.push(item);
        if (includeInvalid) draftQuestions.push({ ...item, isSuspectBlock: false });
      } else {
        skippedCount += 1;
        if (includeInvalid) {
          draftQuestions.push({
            type: 'short',
            ...passageFields,
            question: questionPlain,
            questionHtml,
            options: [],
            optionsHtml: [],
            acceptedAnswers: [],
            explanation: expPlain,
            explanationHtml: expCleanHtml,
            rawKeyHint: rawKey,
            isSuspectBlock
          });
        }
      }
      return;
    }

    // Kasus 2: opsi kurang dari 2
    if (q.options.length < 2) {
      skippedCount += 1;
      if (includeInvalid) {
        const guessIdx = rawKey
          ? resolveAnswerLetter(q, parseSingleLetter(rawKey))
          : (q.starAnswerIndices.length > 0 ? q.starAnswerIndices[0] : -1);
        draftQuestions.push({
          type: 'single',
          ...passageFields,
          question: questionPlain,
          questionHtml,
          options: cleanOptions,
          optionsHtml: cleanOptionsHtml,
          answerIndex: guessIdx >= 0 && guessIdx < cleanOptions.length ? guessIdx : null,
          answerIndices: [],
          acceptedAnswers: [],
          explanation: expPlain,
          explanationHtml: expCleanHtml,
          rawKeyHint: rawKey,
          isSuspectBlock
        });
      }
      return;
    }

    // Kasus 3: >= 2 opsi
    const tfOpts = isTrueFalseOptions(q.options);
    let resolvedIndices = [];
    let multiKeyPartial = false;

    if (rawKey) {
      if (tfOpts) {
        const tfBool = matchTrueFalseWord(rawKey);
        if (tfBool !== null) resolvedIndices = [resolveTrueFalseIndex(q.options, tfBool)];
      }
      if (resolvedIndices.length === 0) {
        const multiLetters = parseMultipleLetters(rawKey);
        if (multiLetters) {
          resolvedIndices = multiLetters
            .map((ltr) => resolveAnswerLetter(q, ltr))
            .filter((i) => i >= 0 && i < q.options.length);
          if (resolvedIndices.length < multiLetters.length) {
            multiKeyPartial = true;
          }
        } else {
          const singleLetter = parseSingleLetter(rawKey);
          if (singleLetter) {
            const foundIdx = resolveAnswerLetter(q, singleLetter);
            if (foundIdx >= 0) resolvedIndices = [foundIdx];
          }
        }
      }
    }

    if (resolvedIndices.length === 0 && q.starAnswerIndices.length > 0) {
      resolvedIndices = q.starAnswerIndices.filter((i) => i >= 0 && i < q.options.length);
    }
    if (resolvedIndices.length === 0) {
      const underlined = q.optionMeta.map((m, i) => (m.bodyUnderlineFull ? i : -1)).filter((i) => i !== -1);
      if (underlined.length >= 1 && underlined.length < q.options.length) resolvedIndices = underlined;
    }
    if (resolvedIndices.length === 0) {
      const bolded = q.optionMeta.map((m, i) => (m.bodyBoldFull ? i : -1)).filter((i) => i !== -1);
      if (bolded.length >= 1 && bolded.length < q.options.length) resolvedIndices = bolded;
    }
    if (resolvedIndices.length === 0) {
      const uLabel = q.optionMeta.map((m, i) => (m.labelUnderlineFull ? i : -1)).filter((i) => i !== -1);
      const bLabel = q.optionMeta.map((m, i) => (m.labelBoldFull ? i : -1)).filter((i) => i !== -1);
      if (uLabel.length >= 1 && uLabel.length < q.options.length) resolvedIndices = uLabel;
      else if (bLabel.length >= 1 && bLabel.length < q.options.length) resolvedIndices = bLabel;
    }

    const uniqueIndices = Array.from(new Set(resolvedIndices)).sort((a, b) => a - b);
    const baseItem = {
      ...passageFields,
      question: questionPlain,
      questionHtml,
      options: cleanOptions,
      optionsHtml: cleanOptionsHtml,
      explanation: expPlain,
      explanationHtml: expCleanHtml
    };

    if (uniqueIndices.length === 0 || (includeInvalid && multiKeyPartial)) {
      skippedCount += 1;
      if (includeInvalid) {
        draftQuestions.push({
          ...baseItem,
          type: multiKeyPartial ? 'multiple' : (tfOpts ? 'true_false' : 'single'),
          answerIndex: null,
          answerIndices: multiKeyPartial ? uniqueIndices : [],
          acceptedAnswers: [],
          rawKeyHint: rawKey,
          rawKeyPartial: multiKeyPartial,
          isSuspectBlock: false
        });
      }
      return;
    }

    if (uniqueIndices.length >= 2) {
      const item = { ...baseItem, type: 'multiple', answerIndices: uniqueIndices };
      questions.push(item);
      if (includeInvalid) draftQuestions.push({ ...item, isSuspectBlock: false });
    } else if (tfOpts) {
      const item = { ...baseItem, type: 'true_false', answerIndex: uniqueIndices[0] };
      questions.push(item);
      if (includeInvalid) draftQuestions.push({ ...item, isSuspectBlock: false });
    } else {
      const item = { ...baseItem, type: 'single', answerIndex: uniqueIndices[0] };
      questions.push(item);
      if (includeInvalid) draftQuestions.push({ ...item, isSuspectBlock: false });
    }
  });

  return includeInvalid
    ? { questions, skippedCount, draftQuestions }
    : { questions, skippedCount };
}

/* ---------- Helper Pengambilan HTML Aman untuk Data Baru & Data Lama ---------- */

function getQuestionDisplayHtml(item) {
  return item.questionHtml ? sanitizeHtml(item.questionHtml) : escapeHtmlText(item.question);
}

function getOptionDisplayHtml(item, index) {
  const htmlVal = Array.isArray(item.optionsHtml) ? item.optionsHtml[index] : '';
  return htmlVal ? sanitizeHtml(htmlVal) : escapeHtmlText(item.options[index] || '');
}

function getExplanationDisplayHtml(item) {
  return item.explanationHtml ? sanitizeHtml(item.explanationHtml) : escapeHtmlText(item.explanation || '');
}

function normalizeQuizQuestions(questions) {
  return questions.map((q) => {
    const type = getQuestionType(q);
    const questionHtml = q.questionHtml ? sanitizeHtml(q.questionHtml) : '';
    const passageHtml = q.passageHtml ? sanitizeHtml(q.passageHtml) : '';
    const optionsHtml = Array.isArray(q.optionsHtml)
      ? q.optionsHtml.map((h) => sanitizeHtml(h))
      : null;
    const explanationHtml = q.explanationHtml ? sanitizeHtml(q.explanationHtml) : '';
    const normalized = {
      ...q,
      type,
      questionHtml: questionHtml || undefined,
      passageHtml: passageHtml || undefined,
      optionsHtml: optionsHtml || undefined,
      explanationHtml: explanationHtml || undefined
    };
    if (type === 'multiple') {
      normalized.answerIndices = Array.from(new Set(q.answerIndices || [])).sort((a, b) => a - b);
    } else if (type === 'short') {
      normalized.acceptedAnswers = Array.isArray(q.acceptedAnswers)
        ? q.acceptedAnswers.map((s) => String(s).trim()).filter(Boolean)
        : [];
    }
    return normalized;
  });
}
