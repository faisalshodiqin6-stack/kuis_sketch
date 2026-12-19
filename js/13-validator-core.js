/* =========================================================
   HALAMAN VALIDATOR / PRATINJAU IMPOR DOCX (alat-validator)
   ========================================================= */
function plainTextToSafeHtml(text) {
  const clean = String(text || '').replace(/\r\n?/g, '\n');
  if (!clean.trim()) return '';
  return escapeHtmlText(clean).replace(/\n/g, '<br>');
}

function hasRichMediaHtml(html) {
  return containsImageTag(html) || containsBlockTable(html);
}

function hasRichFormattingHtml(html) {
  return /<(?:img|table|sup|sub|strong|b|em|i|u)\b/i.test(String(html || ''));
}

function createDraftItem(q) {
  validatorIdSeq += 1;
  const rawType = getQuestionType(q);
  const options = Array.isArray(q.options) ? q.options.slice() : [];
  const optionsHtml = Array.isArray(q.optionsHtml)
    ? q.optionsHtml.map((h) => sanitizeHtml(h))
    : options.map((o) => escapeHtmlText(o));

  while (optionsHtml.length < options.length) {
    optionsHtml.push(escapeHtmlText(options[optionsHtml.length] || ''));
  }

  return {
    _draftId: `draft_${validatorIdSeq}`,
    type: rawType,
    passage: q.passage || '',
    passageHtml: q.passageHtml ? sanitizeHtml(q.passageHtml) : '',
    passageLabel: q.passageLabel || '',
    question: q.question || htmlToPlainText(q.questionHtml || ''),
    questionHtml: q.questionHtml ? sanitizeHtml(q.questionHtml) : plainTextToSafeHtml(q.question || ''),
    options,
    optionsHtml,
    answerIndex: Number.isInteger(q.answerIndex) ? q.answerIndex : null,
    answerIndices: Array.isArray(q.answerIndices)
      ? Array.from(new Set(q.answerIndices.filter((i) => Number.isInteger(i)))).sort((a, b) => a - b)
      : [],
    acceptedAnswers: Array.isArray(q.acceptedAnswers) ? q.acceptedAnswers.slice() : [],
    explanation: q.explanation || htmlToPlainText(q.explanationHtml || ''),
    explanationHtml: q.explanationHtml ? sanitizeHtml(q.explanationHtml) : plainTextToSafeHtml(q.explanation || ''),
    rawKeyHint: q.rawKeyHint || '',
    rawKeyPartial: Boolean(q.rawKeyPartial),
    isSuspectBlock: Boolean(q.isSuspectBlock)
  };
}

function validateDraftQuestion(item) {
  const issues = [];
  const qType = getQuestionType(item);
  const qHasContent = hasRenderableContent(item.questionHtml || item.question || '');

  if (!qHasContent) {
    issues.push('Teks pertanyaan masih kosong.');
  }

  if (qType === 'short') {
    const validAnswers = Array.isArray(item.acceptedAnswers)
      ? item.acceptedAnswers.map((a) => String(a || '').trim()).filter(Boolean)
      : [];
    if (validAnswers.length === 0) {
      issues.push('Kunci jawaban isian singkat belum diisi.');
    }
  } else if (qType === 'true_false') {
    if (!Array.isArray(item.options) || item.options.length !== 2) {
      issues.push('Opsi Benar/Salah harus berjumlah 2.');
    }
    if (!Number.isInteger(item.answerIndex) || item.answerIndex < 0 || item.answerIndex > 1) {
      issues.push('Kunci Benar/Salah belum dipilih.');
    }
  } else if (qType === 'multiple') {
    const opts = Array.isArray(item.options) ? item.options : [];
    const optsHtml = Array.isArray(item.optionsHtml) ? item.optionsHtml : [];
    const filledCount = opts.filter((_, i) => hasRenderableContent(optsHtml[i] || opts[i] || '')).length;
    if (opts.length < 2 || filledCount < 2) {
      issues.push('Opsi jawaban kurang dari 2.');
    }
    const validKeys = Array.isArray(item.answerIndices)
      ? item.answerIndices.filter((idx) => (
          Number.isInteger(idx) &&
          idx >= 0 &&
          idx < opts.length &&
          hasRenderableContent(optsHtml[idx] || opts[idx] || '')
        ))
      : [];
    if (item.rawKeyPartial) {
      issues.push(`Sebagian kunci tidak cocok dengan opsi (terbaca: "${item.rawKeyHint}"). Periksa kembali centang kunci.`);
    } else if (validKeys.length < 2) {
      issues.push('PG Kompleks membutuhkan minimal 2 kunci jawaban pada opsi yang terisi.');
    }
  } else {
    const opts = Array.isArray(item.options) ? item.options : [];
    const optsHtml = Array.isArray(item.optionsHtml) ? item.optionsHtml : [];
    const filledCount = opts.filter((_, i) => hasRenderableContent(optsHtml[i] || opts[i] || '')).length;
    if (opts.length < 2 || filledCount < 2) {
      issues.push('Opsi jawaban kurang dari 2.');
    }
    const hasValidKey =
      Number.isInteger(item.answerIndex) &&
      item.answerIndex >= 0 &&
      item.answerIndex < opts.length &&
      hasRenderableContent(optsHtml[item.answerIndex] || opts[item.answerIndex] || '');
    if (!hasValidKey) {
      if (item.rawKeyHint) {
        issues.push(`Kunci jawaban belum valid (terbaca: "${item.rawKeyHint}").`);
      } else {
        issues.push('Kunci jawaban belum dipilih.');
      }
    }
  }

  if (item.isSuspectBlock && issues.length > 0) {
    issues.push('Terdeteksi tanpa opsi/kunci (mungkin kop surat, alamat, atau catatan). Hapus jika bukan soal.');
  }

  return { isValid: issues.length === 0, issues };
}

function finalizeDraftQuestion(item) {
  const qType = getQuestionType(item);
  const qHtml = sanitizeHtml(item.questionHtml || plainTextToSafeHtml(item.question));
  const qPlain = htmlToPlainText(qHtml);
  const expHtml = sanitizeHtml(item.explanationHtml || plainTextToSafeHtml(item.explanation));
  const expPlain = htmlToPlainText(expHtml);

  const base = {
    type: qType,
    question: qPlain,
    questionHtml: qHtml,
    explanation: expPlain,
    explanationHtml: expHtml
  };

  if (item.passage || item.passageHtml) {
    base.passage = item.passage || htmlToPlainText(item.passageHtml);
    base.passageHtml = sanitizeHtml(item.passageHtml || plainTextToSafeHtml(item.passage));
    base.passageLabel = item.passageLabel || 'Teks Bacaan';
  }

  if (qType === 'short') {
    const cleaned = (item.acceptedAnswers || [])
      .map((s) => String(s || '').trim().replace(/\s+/g, ' '))
      .filter(Boolean);
    return { ...base, options: [], optionsHtml: [], acceptedAnswers: cleaned };
  }

  if (qType === 'true_false') {
    return {
      ...base,
      options: ['Benar', 'Salah'],
      optionsHtml: ['Benar', 'Salah'],
      answerIndex: item.answerIndex === 1 ? 1 : 0
    };
  }

  const rawOpts = Array.isArray(item.options) ? item.options : [];
  const rawOptsHtml = Array.isArray(item.optionsHtml) ? item.optionsHtml : [];
  const keptOptions = [];
  const keptOptionsHtml = [];
  const indexMap = new Map();

  for (let i = 0; i < rawOpts.length; i += 1) {
    const oHtml = sanitizeHtml(rawOptsHtml[i] || plainTextToSafeHtml(rawOpts[i]));
    if (hasRenderableContent(oHtml)) {
      indexMap.set(i, keptOptions.length);
      keptOptions.push(htmlToPlainText(oHtml));
      keptOptionsHtml.push(oHtml);
    }
  }

  if (qType === 'multiple') {
    const mappedIndices = Array.from(
      new Set(
        (item.answerIndices || [])
          .filter((idx) => indexMap.has(idx))
          .map((idx) => indexMap.get(idx))
      )
    ).sort((a, b) => a - b);
    return { ...base, options: keptOptions, optionsHtml: keptOptionsHtml, answerIndices: mappedIndices };
  }

  return {
    ...base,
    options: keptOptions,
    optionsHtml: keptOptionsHtml,
    answerIndex: indexMap.has(item.answerIndex) ? indexMap.get(item.answerIndex) : 0
  };
}

function showValidatorStatus(message, type) {
  el.validatorStatus.textContent = message;
  let variant = 'status-warning';
  if (type === 'success') variant = 'status-success';
  else if (type === 'error') variant = 'status-error';
  el.validatorStatus.className = `status-box ${variant}`;
}

function clearValidatorStatus() {
  el.validatorStatus.textContent = '';
  el.validatorStatus.className = 'status-box hidden';
}

function clearHomeDraftNotice() {
  if (el.statusMessage && el.statusMessage.textContent.includes('Draf pratinjau terakhir dipulihkan')) {
    el.statusMessage.textContent = '';
    el.statusMessage.className = 'status-box hidden';
  }
}

function setValidatorDraft(title, fileName, rawItems, imageStats = null, source = 'docx') {
  state.hasUserMutatedDraft = true;
  const items = rawItems.map((q) => createDraftItem(q));
  const expanded = new Set();
  items.forEach((item) => {
    if (!validateDraftQuestion(item).isValid) {
      expanded.add(item._draftId);
    }
  });

  state.validatorDraft = {
    title: title || 'Kuis Impor DOCX',
    fileName: fileName || '',
    source,
    imageStats,
    items
  };
  state.validatorFilter = 'all';
  state.validatorExpandedIds = expanded;
}

function loadActiveQuizIntoValidator() {
  if (!state.quiz || !Array.isArray(state.quiz.questions) || state.quiz.questions.length === 0) {
    showValidatorStatus('Belum ada soal di kuis aktif untuk diperiksa.', 'error');
    return;
  }
  setValidatorDraft(state.quiz.title, '', state.quiz.questions, null, 'active');
  saveValidatorDraftNow();
  renderValidatorView();
  showValidatorStatus(
    `Memuat ${state.validatorDraft.items.length} soal dari kuis aktif ke pratinjau. Perubahan baru berlaku setelah kamu menekan "Simpan & Mulai Kuis".`,
    'success'
  );
}
