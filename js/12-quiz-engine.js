/* =========================================================
   LOGIKA PERMAINAN KUIS
   ========================================================= */
function shuffleQuestionOptions(item) {
  const type = getQuestionType(item);
  if (type === 'true_false' || type === 'short' || !Array.isArray(item.options) || item.options.length < 2) {
    return item;
  }

  const hasOptionsHtml = Array.isArray(item.optionsHtml);
  const correctSet = new Set(type === 'multiple' ? (item.answerIndices || []) : [item.answerIndex]);
  const entries = item.options.map((text, idx) => ({
    text,
    html: hasOptionsHtml ? item.optionsHtml[idx] : undefined,
    isCorrect: correctSet.has(idx)
  }));
  shuffleArray(entries);

  const nextItem = {
    ...item,
    options: entries.map((entry) => entry.text)
  };
  if (type === 'multiple') {
    nextItem.answerIndices = entries
      .map((entry, idx) => (entry.isCorrect ? idx : -1))
      .filter((idx) => idx !== -1)
      .sort((a, b) => a - b);
  } else {
    nextItem.answerIndex = entries.findIndex((entry) => entry.isCorrect);
  }
  if (hasOptionsHtml) {
    nextItem.optionsHtml = entries.map((entry) => entry.html);
  }
  return nextItem;
}

function createEmptyQuestionState() {
  return {
    chosenIndex: null,
    chosenIndices: [],
    chosenText: '',
    isAnswered: false,
    isChecked: false,
    isCorrect: false
  };
}

function isQuestionAnswered(idx) {
  const qs = state.questionStates[idx];
  return Boolean(qs && qs.isAnswered);
}

function countAnsweredQuestions() {
  return state.questionStates.filter((qs) => qs && qs.isAnswered).length;
}

function evaluateQuestionCorrectness(item, qs) {
  const qType = getQuestionType(item);
  if (!qs || !qs.isAnswered) return false;
  if (qType === 'short') {
    const normUser = normalizeShortAnswer(qs.chosenText || '');
    const acceptedNorm = (item.acceptedAnswers || []).map(normalizeShortAnswer).filter(Boolean);
    return Boolean(normUser) && acceptedNorm.includes(normUser);
  }
  if (qType === 'multiple') {
    const chosenSet = new Set(qs.chosenIndices || []);
    const correctIndices = Array.from(new Set(item.answerIndices || [])).sort((a, b) => a - b);
    const correctSet = new Set(correctIndices);
    return chosenSet.size === correctSet.size && correctIndices.every((i) => chosenSet.has(i));
  }
  return qs.chosenIndex === item.answerIndex;
}

function updateTopBadges() {
  const total = state.sessionQuestions.length;
  const answeredCount = countAnsweredQuestions();
  el.progressText.textContent = `Soal ${state.currentIndex + 1} / ${total}`;
  if (state.feedbackMode === 'deferred') {
    el.scoreBadge.textContent = `Terjawab: ${answeredCount} / ${total}`;
  } else {
    const correctSoFar = state.questionStates.filter((qs) => qs && qs.isChecked && qs.isCorrect).length;
    state.correctCount = correctSoFar;
    el.scoreBadge.textContent = `Benar: ${correctSoFar}`;
  }
  const pct = total > 0 ? (answeredCount / total) * 100 : 0;
  el.progressFill.style.width = `${pct}%`;

  if (el.flagBtn) {
    const isFlagged = state.flaggedIndices.has(state.currentIndex);
    el.flagBtn.classList.toggle('is-flagged', isFlagged);
    el.flagBtn.setAttribute('aria-pressed', String(isFlagged));
    el.flagBtn.textContent = isFlagged ? '⚑ Ditandai' : '⚑ Tandai';
    el.flagBtn.classList.toggle('hidden', state.navMode === 'sequential');
  }
}

function renderQuestionNavigator() {
  if (!el.questionNavPanel || !el.questionNavGrid) return;
  const isFree = state.navMode === 'free';
  el.questionNavPanel.classList.toggle('hidden', !isFree);
  if (!isFree) return;

  el.questionNavGrid.textContent = '';
  state.sessionQuestions.forEach((_, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nav-num-btn';
    btn.textContent = String(idx + 1);
    if (isQuestionAnswered(idx)) btn.classList.add('is-answered');
    if (state.flaggedIndices.has(idx)) btn.classList.add('is-flagged');
    if (idx === state.currentIndex) {
      btn.classList.add('is-current');
      btn.setAttribute('aria-current', 'step');
    }
    btn.setAttribute('aria-label', `Soal nomor ${idx + 1}${state.flaggedIndices.has(idx) ? ' (ditandai ragu)' : isQuestionAnswered(idx) ? ' (terjawab)' : ' (belum dijawab)'}`);
    btn.addEventListener('click', () => {
      jumpToQuestion(idx);
    });
    el.questionNavGrid.appendChild(btn);
  });
}

function updateNavigationButtons() {
  const total = state.sessionQuestions.length;
  const isFree = state.navMode === 'free';
  const isDeferred = state.feedbackMode === 'deferred';
  const isLast = state.currentIndex === total - 1;
  const qs = state.questionStates[state.currentIndex] || createEmptyQuestionState();
  const item = state.sessionQuestions[state.currentIndex];
  const qType = getQuestionType(item);

  // Tombol Sebelumnya (hanya di Navigasi Bebas)
  if (el.prevBtn) {
    el.prevBtn.classList.toggle('hidden', !isFree);
    el.prevBtn.disabled = state.currentIndex === 0;
  }

  // Tombol Cek Jawaban (hanya untuk Koreksi Langsung pada tipe single / true_false)
  if (el.checkAnswerBtn) {
    const showCheck = !isDeferred && (qType === 'single' || qType === 'true_false') && !qs.isChecked;
    el.checkAnswerBtn.classList.toggle('hidden', !showCheck);
    el.checkAnswerBtn.disabled = !qs.isAnswered;
  }

  // Tombol Berikutnya
  if (el.nextBtn) {
    const canAdvance = isFree || (isDeferred ? qs.isAnswered : qs.isChecked);
    const showNext = !isLast;
    el.nextBtn.classList.toggle('hidden', !showNext);
    el.nextBtn.disabled = !canAdvance;
    el.nextBtn.textContent = 'Soal Berikutnya →';
  }

  // Tombol Kumpulkan & Selesai
  if (el.finishQuizBtn) {
    const showFinish = isFree || isLast;
    const canFinish = isFree || (isDeferred ? qs.isAnswered : qs.isChecked);
    el.finishQuizBtn.classList.toggle('hidden', !showFinish);
    el.finishQuizBtn.disabled = !canFinish;
  }
}

function toggleFlagCurrentQuestion() {
  if (state.navMode === 'sequential') return;
  if (state.flaggedIndices.has(state.currentIndex)) {
    state.flaggedIndices.delete(state.currentIndex);
  } else {
    state.flaggedIndices.add(state.currentIndex);
  }
  updateTopBadges();
  renderQuestionNavigator();
}

function jumpToQuestion(idx) {
  if (state.navMode !== 'free') return;
  if (idx < 0 || idx >= state.sessionQuestions.length) return;
  state.currentIndex = idx;
  renderCurrentQuestion();
}

function startQuiz(opts = {}) {
  const shouldShuffleQuestions = typeof opts.shuffleQuestions === 'boolean'
    ? opts.shuffleQuestions
    : Boolean(el.shuffleToggle && el.shuffleToggle.checked);
  const shouldShuffleOptions = typeof opts.shuffleOptions === 'boolean'
    ? opts.shuffleOptions
    : Boolean(el.shuffleOptionsToggle && el.shuffleOptionsToggle.checked);

  const chosenNav = opts.navMode || (el.navModeSelect ? el.navModeSelect.value : 'free');
  state.navMode = chosenNav === 'sequential' ? 'sequential' : 'free';
  // Aturan wajib: Navigasi Bebas (dengan Tandai) PASTI Koreksi di Akhir;
  // Navigasi Berurutan (tanpa Tandai) boleh Koreksi Langsung ataupun di Akhir.
  state.feedbackMode = state.navMode === 'free'
    ? 'deferred'
    : (opts.feedbackMode || (el.feedbackModeSelect ? el.feedbackModeSelect.value : 'immediate'));

  let list = state.quiz.questions.map((item) => ({ ...item }));
  if (shouldShuffleQuestions) {
    list = shuffleArray(list);
  }
  if (shouldShuffleOptions) {
    list = list.map((item) => shuffleQuestionOptions(item));
  }

  state.sessionQuestions = list;
  state.currentIndex = 0;
  state.correctCount = 0;
  state.answers = [];
  state.answered = false;
  state.selectedIndices = new Set();
  state.questionStates = list.map(() => createEmptyQuestionState());
  state.flaggedIndices = new Set();
  state.currentRoute = 'quiz';

  setMegaMenuOpen(false);
  setDrawerOpen(false);
  switchView('quiz');
  renderBreadcrumbs('quiz');
  updateActiveNavStates('quiz');
  renderCurrentQuestion();
  if (typeof startQuizTimer === 'function') {
    startQuizTimer(Number(opts.timerMinutes) || 0);
  }
}

function appendRichContent(container, htmlStr, options = {}) {
  const { prefixText = '', inlineWhenSimple = true } = options;
  const hasBlock = containsBlockTable(htmlStr) || /<p\b/i.test(String(htmlStr || ''));
  if (prefixText) {
    container.appendChild(document.createTextNode(prefixText));
  }
  container.appendChild(
    sanitizeHtmlToFragment(htmlStr, {
      inlineMode: inlineWhenSimple && !hasBlock,
      paragraphBreak: hasBlock ? 'double' : 'single',
      enhanceMedia: true
    })
  );
}

function trapLightboxFocus(event) {
  if (event.key !== 'Tab' || el.imgLightbox.classList.contains('hidden')) return;
  const dialog = el.imgLightbox.querySelector('.img-lightbox-dialog');
  if (!dialog) return;

  const selector = [
    'button:not([disabled])',
    '[href]',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])'
  ].join(', ');

  const focusables = Array.from(dialog.querySelectorAll(selector)).filter((node) => (
    node.getClientRects().length > 0 && !node.classList.contains('hidden')
  ));

  if (focusables.length === 0) {
    event.preventDefault();
    el.imgLightboxClose.focus();
    return;
  }

  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement;

  if (event.shiftKey) {
    if (active === first || !dialog.contains(active)) {
      event.preventDefault();
      last.focus();
    }
  } else if (active === last || !dialog.contains(active)) {
    event.preventDefault();
    first.focus();
  }
}

function openImageLightbox(src, altText, triggerEl) {
  const cleanSrc = sanitizeDataImageSrc(src);
  if (!cleanSrc) return;
  state.lastLightboxTrigger = triggerEl || document.activeElement;
  state.prevBodyOverflow = document.body.style.overflow;
  el.imgLightboxImg.setAttribute('src', cleanSrc);
  const safeAlt = sanitizeAltText(altText);
  el.imgLightboxImg.setAttribute('alt', safeAlt);
  el.imgLightboxCaption.textContent = safeAlt === 'Gambar soal' ? '' : safeAlt;
  el.imgLightboxCaption.classList.toggle('hidden', safeAlt === 'Gambar soal');
  el.imgLightbox.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  el.imgLightboxClose.focus();
}

function closeImageLightbox() {
  if (el.imgLightbox.classList.contains('hidden')) return;
  el.imgLightbox.classList.add('hidden');
  el.imgLightboxImg.removeAttribute('src');
  document.body.style.overflow = state.prevBodyOverflow || '';
  if (state.lastLightboxTrigger && typeof state.lastLightboxTrigger.focus === 'function') {
    state.lastLightboxTrigger.focus();
  }
  state.lastLightboxTrigger = null;
}

function createZoomIconSvg() {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');

  const circle = document.createElementNS(svgNS, 'circle');
  circle.setAttribute('cx', '11');
  circle.setAttribute('cy', '11');
  circle.setAttribute('r', '7');
  circle.setAttribute('stroke', 'currentColor');
  circle.setAttribute('stroke-width', '2.4');

  const line = document.createElementNS(svgNS, 'path');
  line.setAttribute('d', 'M16.2 16.2L21 21M11 8v6M8 11h6');
  line.setAttribute('stroke', 'currentColor');
  line.setAttribute('stroke-width', '2.4');
  line.setAttribute('stroke-linecap', 'round');

  svg.append(circle, line);
  return svg;
}

function renderPassageBox(item) {
  if (!el.passageBox) return;
  const hasPassage = Boolean(item.passage || item.passageHtml);
  el.passageBox.classList.toggle('hidden', !hasPassage);
  el.passageBox.textContent = '';
  if (!hasPassage) return;

  const badge = document.createElement('div');
  badge.className = 'passage-label';
  badge.textContent = item.passageLabel || 'Teks Bacaan';

  const body = document.createElement('div');
  body.className = 'passage-content';
  const pHtml = getPassageDisplayHtml(item);
  const pHasBlock = containsBlockTable(pHtml) || /<p\b/i.test(pHtml);
  setSafeHtml(body, pHtml, {
    inlineMode: !pHasBlock,
    paragraphBreak: 'double',
    enhanceMedia: true
  });

  el.passageBox.append(badge, body);
}

function appendOptionListToElement(parentEl, item, indices, prefixText) {
  const titleEl = document.createElement('strong');
  titleEl.textContent = prefixText;
  parentEl.appendChild(titleEl);

  const list = document.createElement('ul');
  list.className = 'multi-feedback-list';
  indices.forEach((idx) => {
    const li = document.createElement('li');
    const letter = CONFIG.OPTION_LABELS[idx] || String(idx + 1);
    appendRichContent(li, getOptionDisplayHtml(item, idx), { prefixText: `${letter}. ` });
    list.appendChild(li);
  });
  parentEl.appendChild(list);
}

function renderFeedbackForChecked(item, qs) {
  const qType = getQuestionType(item);
  const isCorrect = qs.isCorrect;

  el.feedbackBox.className = `feedback-box ${isCorrect ? 'feedback-correct' : 'feedback-wrong'}`;
  el.feedbackBox.textContent = '';

  if (qType === 'short') {
    const titleEl = document.createElement('strong');
    titleEl.textContent = isCorrect
      ? 'Keren! Jawabanmu benar.'
      : `Kurang tepat. Jawaban yang benar: ${(item.acceptedAnswers || []).join(' / ')}.`;
    el.feedbackBox.appendChild(titleEl);
  } else if (qType === 'multiple') {
    if (isCorrect) {
      const titleEl = document.createElement('strong');
      titleEl.textContent = 'Keren! Semua pilihan benar berhasil kamu pilih.';
      el.feedbackBox.appendChild(titleEl);
    } else {
      const correctIndices = Array.from(new Set(item.answerIndices || [])).sort((a, b) => a - b);
      appendOptionListToElement(el.feedbackBox, item, correctIndices, 'Kurang tepat. Jawaban yang benar:');
    }
  } else if (isCorrect) {
    const titleEl = document.createElement('strong');
    titleEl.textContent = 'Keren! Jawabanmu benar.';
    el.feedbackBox.appendChild(titleEl);
  } else {
    const correctHtml = getOptionDisplayHtml(item, item.answerIndex);
    const hasBlock = containsBlockTable(correctHtml) || /<p\b/i.test(correctHtml);
    const labelPrefix = qType === 'true_false'
      ? 'Kurang tepat. Jawaban yang benar: '
      : `Kurang tepat. Jawaban yang benar: ${CONFIG.OPTION_LABELS[item.answerIndex] || ''}. `;
    if (hasBlock) {
      const titleEl = document.createElement('strong');
      titleEl.textContent = labelPrefix.trim();
      const blockEl = document.createElement('div');
      blockEl.className = 'rich-block';
      appendRichContent(blockEl, correctHtml);
      el.feedbackBox.append(titleEl, blockEl);
    } else {
      const titleEl = document.createElement('strong');
      appendRichContent(titleEl, correctHtml, { prefixText: labelPrefix });
      el.feedbackBox.appendChild(titleEl);
    }
  }

  if (item.explanation || item.explanationHtml) {
    const expHtml = getExplanationDisplayHtml(item);
    const expHasBlock = containsBlockTable(expHtml) || /<p\b/i.test(expHtml);
    const expEl = document.createElement(expHasBlock ? 'div' : 'p');
    expEl.className = expHasBlock ? 'feedback-explanation rich-block' : 'feedback-explanation';
    appendRichContent(expEl, expHtml, { prefixText: 'Pembahasan: ' });
    el.feedbackBox.appendChild(expEl);
  }
}

function applyOptionVisuals(item, qs) {
  const qType = getQuestionType(item);
  const isDeferred = state.feedbackMode === 'deferred';

  if (qType === 'short') {
    const input = el.optionsContainer.querySelector('#short-answer-input');
    const submitBtn = el.optionsContainer.querySelector('#submit-answer-btn');
    if (input) {
      input.value = qs.chosenText || '';
      input.classList.remove('short-input-correct', 'short-input-wrong');
      if (qs.isChecked && !isDeferred) {
        input.disabled = true;
        input.classList.add(qs.isCorrect ? 'short-input-correct' : 'short-input-wrong');
      } else {
        input.disabled = false;
      }
    }
    if (submitBtn) submitBtn.disabled = qs.isChecked && !isDeferred;
    return;
  }

  if (qType === 'multiple') {
    const chosenSet = new Set(qs.chosenIndices || []);
    const correctSet = new Set(Array.from(new Set(item.answerIndices || [])));
    el.optionsContainer.querySelectorAll('.option-btn').forEach((card) => {
      const idx = Number(card.getAttribute('data-option-index'));
      const cb = card.querySelector('.option-checkbox');
      const mark = card.querySelector('.option-mark');
      card.classList.remove('option-selected', 'option-correct', 'option-wrong', 'option-missed', 'option-muted', 'is-disabled');
      if (mark) mark.textContent = '';
      if (cb) {
        cb.checked = chosenSet.has(idx);
        cb.disabled = qs.isChecked && !isDeferred;
      }

      if (qs.isChecked && !isDeferred) {
        card.classList.add('is-disabled');
        const inChosen = chosenSet.has(idx);
        const inCorrect = correctSet.has(idx);
        if (inCorrect && inChosen) {
          card.classList.add('option-correct');
          if (mark) mark.textContent = '✓';
        } else if (inCorrect && !inChosen) {
          card.classList.add('option-missed');
          if (mark) mark.textContent = '!';
        } else if (!inCorrect && inChosen) {
          card.classList.add('option-wrong');
          if (mark) mark.textContent = '✗';
        } else {
          card.classList.add('option-muted');
        }
      } else if (chosenSet.has(idx)) {
        card.classList.add('option-selected');
      }
    });
    const submitBtn = el.optionsContainer.querySelector('#submit-answer-btn');
    if (submitBtn) {
      submitBtn.disabled = (qs.isChecked && !isDeferred) || chosenSet.size === 0;
    }
    return;
  }

  // single / true_false
  el.optionsContainer.querySelectorAll('.option-btn').forEach((btn) => {
    const idx = Number(btn.getAttribute('data-option-index'));
    const mark = btn.querySelector('.option-mark');
    btn.classList.remove('option-selected', 'option-correct', 'option-wrong', 'option-muted');
    if (mark) mark.textContent = '';
    btn.disabled = qs.isChecked && !isDeferred;

    if (qs.isChecked && !isDeferred) {
      if (idx === item.answerIndex) {
        btn.classList.add('option-correct');
        if (mark) mark.textContent = '✓';
      } else if (idx === qs.chosenIndex && !qs.isCorrect) {
        btn.classList.add('option-wrong');
        if (mark) mark.textContent = '✗';
      } else {
        btn.classList.add('option-muted');
      }
    } else if (qs.isAnswered && idx === qs.chosenIndex) {
      btn.classList.add('option-selected');
    }
  });
}

function checkCurrentAnswer() {
  const item = state.sessionQuestions[state.currentIndex];
  const qs = state.questionStates[state.currentIndex];
  if (!item || !qs || qs.isChecked) return;

  const qType = getQuestionType(item);
  if (qType === 'short') {
    const input = el.optionsContainer.querySelector('#short-answer-input');
    const note = el.optionsContainer.querySelector('#short-answer-note');
    const rawText = input ? input.value.trim() : (qs.chosenText || '').trim();
    if (!rawText) {
      if (note) {
        note.textContent = 'Ketik jawaban terlebih dahulu sebelum memeriksa.';
        note.classList.remove('hidden');
      }
      if (input) input.focus();
      return;
    }
    qs.chosenText = rawText;
    qs.isAnswered = true;
  } else if (qType === 'multiple') {
    if (!qs.chosenIndices || qs.chosenIndices.length === 0) return;
    qs.isAnswered = true;
  } else if (!qs.isAnswered || qs.chosenIndex === null) {
    return;
  }

  qs.isCorrect = evaluateQuestionCorrectness(item, qs);
  qs.isChecked = true;
  state.answered = true;

  applyOptionVisuals(item, qs);
  renderFeedbackForChecked(item, qs);
  updateTopBadges();
  renderQuestionNavigator();
  updateNavigationButtons();
}

function renderCurrentQuestion() {
  const item = state.sessionQuestions[state.currentIndex];
  const qType = getQuestionType(item);
  const qs = state.questionStates[state.currentIndex] || createEmptyQuestionState();
  state.questionStates[state.currentIndex] = qs;

  const isDeferred = state.feedbackMode === 'deferred';
  state.answered = qs.isChecked && !isDeferred;
  state.selectedIndices = new Set(qs.chosenIndices || []);

  el.questionNumber.textContent = `Pertanyaan #${state.currentIndex + 1}`;

  if (el.questionTypeBadge) {
    el.questionTypeBadge.textContent = QUESTION_TYPE_LABELS[qType];
    el.questionTypeBadge.classList.remove('hidden');
  }

  renderPassageBox(item);

  const qHtml = getQuestionDisplayHtml(item);
  const qHasBlock = containsBlockTable(qHtml) || /<p\b/i.test(qHtml);
  setSafeHtml(el.questionText, qHtml, {
    inlineMode: !qHasBlock,
    paragraphBreak: 'double',
    enhanceMedia: true
  });

  el.feedbackBox.classList.add('hidden');
  el.feedbackBox.textContent = '';
  el.optionsContainer.textContent = '';
  el.optionsContainer.classList.toggle('options-tf', qType === 'true_false');

  // 1. Isian Singkat
  if (qType === 'short') {
    const wrap = document.createElement('div');
    wrap.className = 'short-answer-wrap';

    const label = document.createElement('label');
    label.className = 'short-answer-label';
    label.setAttribute('for', 'short-answer-input');
    label.textContent = 'Tulis jawaban singkatmu:';

    const input = document.createElement('input');
    input.id = 'short-answer-input';
    input.type = 'text';
    input.className = 'short-answer-input';
    input.autocomplete = 'off';
    input.placeholder = 'Ketik jawaban di sini...';
    input.value = qs.chosenText || '';

    const note = document.createElement('p');
    note.id = 'short-answer-note';
    note.className = 'short-answer-note hidden';

    const submitRow = document.createElement('div');
    submitRow.className = 'submit-answer-row';
    const submitBtn = document.createElement('button');
    submitBtn.id = 'submit-answer-btn';
    submitBtn.type = 'button';
    submitBtn.className = 'sketch-btn btn-mint btn-lg';
    submitBtn.textContent = isDeferred ? 'Simpan Jawaban' : 'Cek Jawaban';

    const handleSubmit = () => {
      if (isDeferred) {
        qs.chosenText = input.value.trim();
        qs.isAnswered = Boolean(qs.chosenText);
        updateTopBadges();
        renderQuestionNavigator();
        updateNavigationButtons();
      } else {
        checkCurrentAnswer();
      }
    };
    submitBtn.addEventListener('click', handleSubmit);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !state.answered) {
        event.preventDefault();
        handleSubmit();
      }
    });
    input.addEventListener('input', () => {
      note.classList.add('hidden');
      if (isDeferred) {
        qs.chosenText = input.value.trim();
        qs.isAnswered = Boolean(qs.chosenText);
        updateTopBadges();
        renderQuestionNavigator();
        updateNavigationButtons();
      }
    });

    submitRow.appendChild(submitBtn);
    wrap.append(label, input, note, submitRow);
    el.optionsContainer.appendChild(wrap);
    if (!qs.isChecked) input.focus();
  } else if (qType === 'multiple') {
    // 2. PG Kompleks (Checkbox + Cek / Simpan)
    const hint = document.createElement('p');
    hint.className = 'multi-hint';
    hint.textContent = isDeferred
      ? 'Pilih lebih dari satu jawaban yang benar. Jawaban tersimpan otomatis.'
      : 'Pilih lebih dari satu jawaban yang benar, lalu klik Cek Jawaban.';
    el.optionsContainer.appendChild(hint);

    const submitRow = document.createElement('div');
    submitRow.className = 'submit-answer-row';
    const submitBtn = document.createElement('button');
    submitBtn.id = 'submit-answer-btn';
    submitBtn.type = 'button';
    submitBtn.className = 'sketch-btn btn-mint btn-lg';
    submitBtn.textContent = 'Cek Jawaban';
    submitBtn.disabled = state.selectedIndices.size === 0;
    if (isDeferred) submitRow.classList.add('hidden');

    item.options.forEach((optionText, index) => {
      const optHtml = getOptionDisplayHtml(item, index);
      const optHasImg = containsImageTag(optHtml);
      const optHasBlock = containsBlockTable(optHtml) || /<p\b/i.test(optHtml);
      const letter = CONFIG.OPTION_LABELS[index] || String(index + 1);

      const card = document.createElement('label');
      card.className = 'option-btn option-multi';
      card.setAttribute('data-option-index', String(index));

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'option-checkbox';
      checkbox.value = String(index);

      const badge = document.createElement('span');
      badge.className = 'option-badge';
      badge.textContent = letter;

      const labelEl = document.createElement('span');
      labelEl.className = 'option-label';
      setSafeHtml(labelEl, optHtml, {
        inlineMode: !optHasBlock,
        paragraphBreak: 'single',
        enhanceMedia: true,
        insideOptionBtn: true
      });

      const mark = document.createElement('span');
      mark.className = 'option-mark';
      mark.setAttribute('aria-hidden', 'true');

      checkbox.addEventListener('change', () => {
        if (state.answered) return;
        if (checkbox.checked) state.selectedIndices.add(index);
        else state.selectedIndices.delete(index);
        qs.chosenIndices = Array.from(state.selectedIndices).sort((a, b) => a - b);
        qs.isAnswered = qs.chosenIndices.length > 0;
        card.classList.toggle('option-selected', checkbox.checked);
        submitBtn.disabled = state.selectedIndices.size === 0;
        updateTopBadges();
        renderQuestionNavigator();
        updateNavigationButtons();
      });

      card.append(checkbox, badge, labelEl, mark);

      if (optHasImg) {
        const row = document.createElement('div');
        row.className = 'option-row';
        const zoomBtn = document.createElement('button');
        zoomBtn.type = 'button';
        zoomBtn.className = 'option-zoom-btn';
        zoomBtn.setAttribute('title', `Perbesar gambar opsi ${letter}`);
        zoomBtn.setAttribute('aria-label', `Perbesar gambar opsi ${letter}`);
        zoomBtn.appendChild(createZoomIconSvg());
        zoomBtn.addEventListener('click', () => {
          const firstImg = labelEl.querySelector('.quiz-media-img');
          if (firstImg) {
            openImageLightbox(firstImg.getAttribute('src'), firstImg.getAttribute('alt') || `Gambar opsi ${letter}`, zoomBtn);
          }
        });
        row.append(card, zoomBtn);
        el.optionsContainer.appendChild(row);
      } else {
        el.optionsContainer.appendChild(card);
      }
    });

    submitBtn.addEventListener('click', checkCurrentAnswer);
    submitRow.appendChild(submitBtn);
    el.optionsContainer.appendChild(submitRow);
  } else {
    // 3. Single & True/False
    item.options.forEach((optionText, index) => {
      const optHtml = getOptionDisplayHtml(item, index);
      const optHasImg = containsImageTag(optHtml);
      const optHasBlock = containsBlockTable(optHtml) || /<p\b/i.test(optHtml);
      const letter = qType === 'true_false'
        ? (matchTrueFalseWord(optionText) === true ? 'B' : (matchTrueFalseWord(optionText) === false ? 'S' : String(index + 1)))
        : (CONFIG.OPTION_LABELS[index] || String(index + 1));

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = qType === 'true_false' ? 'option-btn option-tf' : 'option-btn';
      btn.setAttribute('data-option-index', String(index));

      const badge = document.createElement('span');
      badge.className = 'option-badge';
      badge.textContent = letter;

      const label = document.createElement('span');
      label.className = 'option-label';
      setSafeHtml(label, optHtml, {
        inlineMode: !optHasBlock,
        paragraphBreak: 'single',
        enhanceMedia: true,
        insideOptionBtn: true
      });

      const mark = document.createElement('span');
      mark.className = 'option-mark';
      mark.setAttribute('aria-hidden', 'true');

      btn.append(badge, label, mark);
      btn.addEventListener('click', () => {
        if (state.answered) return;
        qs.chosenIndex = index;
        qs.isAnswered = true;
        applyOptionVisuals(item, qs);
        updateTopBadges();
        renderQuestionNavigator();
        updateNavigationButtons();
      });

      if (optHasImg) {
        const row = document.createElement('div');
        row.className = 'option-row';
        const zoomBtn = document.createElement('button');
        zoomBtn.type = 'button';
        zoomBtn.className = 'option-zoom-btn';
        zoomBtn.setAttribute('title', `Perbesar gambar opsi ${letter}`);
        zoomBtn.setAttribute('aria-label', `Perbesar gambar opsi ${letter}`);
        zoomBtn.appendChild(createZoomIconSvg());
        zoomBtn.addEventListener('click', () => {
          const firstImg = label.querySelector('.quiz-media-img');
          if (firstImg) {
            openImageLightbox(firstImg.getAttribute('src'), firstImg.getAttribute('alt') || `Gambar opsi ${letter}`, zoomBtn);
          }
        });
        row.append(btn, zoomBtn);
        el.optionsContainer.appendChild(row);
      } else {
        el.optionsContainer.appendChild(btn);
      }
    });
  }

  applyOptionVisuals(item, qs);
  if (qs.isChecked && !isDeferred) {
    renderFeedbackForChecked(item, qs);
  }
  updateTopBadges();
  renderQuestionNavigator();
  updateNavigationButtons();
}

function selectOption(payload) {
  if (state.answered) return;

  const item = state.sessionQuestions[state.currentIndex];
  const qType = getQuestionType(item);
  let isCorrect = false;

  const answerRecord = {
    type: qType,
    question: item.question,
    questionHtml: item.questionHtml,
    passage: item.passage,
    passageHtml: item.passageHtml,
    passageLabel: item.passageLabel,
    options: item.options,
    optionsHtml: item.optionsHtml,
    answerIndex: item.answerIndex,
    answerIndices: item.answerIndices,
    acceptedAnswers: item.acceptedAnswers,
    explanation: item.explanation,
    explanationHtml: item.explanationHtml
  };

  if (qType === 'short') {
    const rawText = String(payload ?? '').trim();
    const input = el.optionsContainer.querySelector('#short-answer-input');
    const note = el.optionsContainer.querySelector('#short-answer-note');
    const submitBtn = el.optionsContainer.querySelector('#submit-answer-btn');

    if (!rawText) {
      if (note) {
        note.textContent = 'Ketik jawaban terlebih dahulu sebelum mengirim.';
        note.classList.remove('hidden');
      }
      if (input) input.focus();
      return;
    }

    state.answered = true;
    const normUser = normalizeShortAnswer(rawText);
    const acceptedNorm = (item.acceptedAnswers || []).map(normalizeShortAnswer).filter(Boolean);
    isCorrect = acceptedNorm.includes(normUser);
    answerRecord.chosenText = rawText;

    if (input) {
      input.disabled = true;
      input.classList.add(isCorrect ? 'short-input-correct' : 'short-input-wrong');
    }
    if (submitBtn) submitBtn.disabled = true;

    el.feedbackBox.className = `feedback-box ${isCorrect ? 'feedback-correct' : 'feedback-wrong'}`;
    el.feedbackBox.textContent = '';
    const titleEl = document.createElement('strong');
    titleEl.textContent = isCorrect
      ? 'Keren! Jawabanmu benar.'
      : `Kurang tepat. Jawaban yang benar: ${(item.acceptedAnswers || []).join(' / ')}.`;
    el.feedbackBox.appendChild(titleEl);
  } else if (qType === 'multiple') {
    const chosenIndices = Array.from(
      new Set(Array.isArray(payload) ? payload : Array.from(state.selectedIndices))
    ).sort((a, b) => a - b);
    if (chosenIndices.length === 0) return;

    state.answered = true;
    const correctIndices = Array.from(new Set(item.answerIndices || [])).sort((a, b) => a - b);
    const chosenSet = new Set(chosenIndices);
    const correctSet = new Set(correctIndices);

    isCorrect = chosenSet.size === correctSet.size
      && correctIndices.every((idx) => chosenSet.has(idx));
    answerRecord.chosenIndices = chosenIndices;

    el.optionsContainer.querySelectorAll('.option-btn').forEach((card) => {
      const idx = Number(card.getAttribute('data-option-index'));
      const cb = card.querySelector('.option-checkbox');
      const mark = card.querySelector('.option-mark');
      if (cb) cb.disabled = true;
      card.classList.add('is-disabled');
      card.classList.remove('option-selected');

      const inChosen = chosenSet.has(idx);
      const inCorrect = correctSet.has(idx);
      if (inCorrect && inChosen) {
        card.classList.add('option-correct');
        if (mark) mark.textContent = '✓';
      } else if (inCorrect && !inChosen) {
        card.classList.add('option-missed');
        if (mark) mark.textContent = '!';
      } else if (!inCorrect && inChosen) {
        card.classList.add('option-wrong');
        if (mark) mark.textContent = '✗';
      } else {
        card.classList.add('option-muted');
      }
    });

    const submitBtn = el.optionsContainer.querySelector('#submit-answer-btn');
    if (submitBtn) submitBtn.disabled = true;

    el.feedbackBox.className = `feedback-box ${isCorrect ? 'feedback-correct' : 'feedback-wrong'}`;
    el.feedbackBox.textContent = '';
    if (isCorrect) {
      const titleEl = document.createElement('strong');
      titleEl.textContent = 'Keren! Semua pilihan benar berhasil kamu pilih.';
      el.feedbackBox.appendChild(titleEl);
    } else {
      appendOptionListToElement(el.feedbackBox, item, correctIndices, 'Kurang tepat. Jawaban yang benar:');
    }
  } else {
    const chosenIndex = Number(payload);
    if (!Number.isFinite(chosenIndex) || chosenIndex < 0 || chosenIndex >= item.options.length) return;
    state.answered = true;

    isCorrect = chosenIndex === item.answerIndex;
    answerRecord.chosenIndex = chosenIndex;

    el.optionsContainer.querySelectorAll('.option-btn').forEach((btn) => {
      const idx = Number(btn.getAttribute('data-option-index'));
      btn.disabled = true;
      const mark = btn.querySelector('.option-mark');
      if (idx === item.answerIndex) {
        btn.classList.add('option-correct');
        if (mark) mark.textContent = '✓';
      } else if (idx === chosenIndex && !isCorrect) {
        btn.classList.add('option-wrong');
        if (mark) mark.textContent = '✗';
      } else {
        btn.classList.add('option-muted');
      }
    });

    el.feedbackBox.className = `feedback-box ${isCorrect ? 'feedback-correct' : 'feedback-wrong'}`;
    el.feedbackBox.textContent = '';
    if (isCorrect) {
      const titleEl = document.createElement('strong');
      titleEl.textContent = 'Keren! Jawabanmu benar.';
      el.feedbackBox.appendChild(titleEl);
    } else {
      const correctHtml = getOptionDisplayHtml(item, item.answerIndex);
      const hasBlock = containsBlockTable(correctHtml) || /<p\b/i.test(correctHtml);
      const labelPrefix = qType === 'true_false'
        ? 'Kurang tepat. Jawaban yang benar: '
        : `Kurang tepat. Jawaban yang benar: ${CONFIG.OPTION_LABELS[item.answerIndex] || ''}. `;

      if (hasBlock) {
        const titleEl = document.createElement('strong');
        titleEl.textContent = labelPrefix.trim();
        const blockEl = document.createElement('div');
        blockEl.className = 'rich-block';
        appendRichContent(blockEl, correctHtml);
        el.feedbackBox.append(titleEl, blockEl);
      } else {
        const titleEl = document.createElement('strong');
        appendRichContent(titleEl, correctHtml, { prefixText: labelPrefix });
        el.feedbackBox.appendChild(titleEl);
      }
    }
  }

  if (isCorrect) state.correctCount += 1;
  answerRecord.isCorrect = isCorrect;
  state.answers.push(answerRecord);

  el.scoreBadge.textContent = `Benar: ${state.correctCount}`;
  el.progressFill.style.width = `${((state.currentIndex + 1) / state.sessionQuestions.length) * 100}%`;

  if (item.explanation || item.explanationHtml) {
    const expHtml = getExplanationDisplayHtml(item);
    const expHasBlock = containsBlockTable(expHtml) || /<p\b/i.test(expHtml);
    const expEl = document.createElement(expHasBlock ? 'div' : 'p');
    expEl.className = expHasBlock ? 'feedback-explanation rich-block' : 'feedback-explanation';
    appendRichContent(expEl, expHtml, { prefixText: 'Pembahasan: ' });
    el.feedbackBox.appendChild(expEl);
  }

  const isLast = state.currentIndex === state.sessionQuestions.length - 1;
  el.nextBtn.textContent = isLast ? 'Lihat Hasil Akhir →' : 'Soal Berikutnya →';
  el.nextBtn.classList.remove('hidden');
}

function goPrevQuestion() {
  if (state.navMode !== 'free') return;
  if (state.currentIndex > 0) {
    state.currentIndex -= 1;
    renderCurrentQuestion();
  }
}

function goNextQuestion() {
  if (state.currentIndex < state.sessionQuestions.length - 1) {
    state.currentIndex += 1;
    renderCurrentQuestion();
  } else {
    finishQuiz();
  }
}

function finishQuiz(autoSubmit = false) {
  if (typeof stopQuizTimer === 'function') {
    stopQuizTimer();
  }
  const unansweredCount = state.questionStates.filter((qs) => !qs || !qs.isAnswered).length;
  const flaggedCount = state.flaggedIndices.size;

  if (!autoSubmit && state.navMode === 'free' && (unansweredCount > 0 || flaggedCount > 0)) {
    const notes = [];
    if (unansweredCount > 0) notes.push(`${unansweredCount} soal belum dijawab`);
    if (flaggedCount > 0) notes.push(`${flaggedCount} soal masih ditandai ragu-ragu`);
    const ok = window.confirm(`Masih ada ${notes.join(' dan ')}. Yakin ingin mengumpulkan dan melihat hasil sekarang?`);
    if (!ok) return;
  }

  state.correctCount = 0;
  state.answers = state.sessionQuestions.map((item, idx) => {
    const qs = state.questionStates[idx] || createEmptyQuestionState();
    const qType = getQuestionType(item);
    const isCorrect = evaluateQuestionCorrectness(item, qs);
    if (isCorrect) state.correctCount += 1;

    const record = {
      type: qType,
      question: item.question,
      questionHtml: item.questionHtml,
      passage: item.passage,
      passageHtml: item.passageHtml,
      passageLabel: item.passageLabel,
      options: item.options,
      optionsHtml: item.optionsHtml,
      answerIndex: item.answerIndex,
      answerIndices: item.answerIndices,
      acceptedAnswers: item.acceptedAnswers,
      explanation: item.explanation,
      explanationHtml: item.explanationHtml,
      isCorrect
    };
    if (qType === 'short') {
      record.chosenText = qs.chosenText || '';
    } else if (qType === 'multiple') {
      record.chosenIndices = qs.chosenIndices || [];
    } else {
      record.chosenIndex = qs.chosenIndex !== null && qs.chosenIndex !== undefined ? qs.chosenIndex : -1;
    }
    return record;
  });

  showResults();
}

function showResults() {
  const total = state.sessionQuestions.length;
  const wrongCount = total - state.correctCount;
  const score = total > 0 ? Math.round((state.correctCount / total) * 100) : 0;

  el.finalScore.textContent = String(score);
  el.statCorrect.textContent = `Benar: ${state.correctCount}`;
  el.statWrong.textContent = `Salah: ${wrongCount}`;

  if (score === 100) {
    el.finalSubtitle.textContent = 'Sempurna! Semua soal berhasil dijawab tepat.';
  } else if (score >= 80) {
    el.finalSubtitle.textContent = 'Hebat! Pemahamanmu sudah sangat baik.';
  } else if (score >= 60) {
    el.finalSubtitle.textContent = 'Bagus! Coba ulangi sekali lagi supaya makin lancar.';
  } else {
    el.finalSubtitle.textContent = 'Tetap semangat! Cek ringkasan di bawah untuk belajar lagi.';
  }

  el.reviewList.textContent = '';
  state.answers.forEach((ans, idx) => {
    const qType = getQuestionType(ans);
    const card = document.createElement('article');
    card.className = `review-item ${ans.isCorrect ? 'review-correct' : 'review-wrong'}`;

    const typeBadge = document.createElement('span');
    typeBadge.className = 'review-type-badge';
    typeBadge.textContent = QUESTION_TYPE_LABELS[qType];
    card.appendChild(typeBadge);

    if (ans.passage || ans.passageHtml) {
      const details = document.createElement('details');
      details.className = 'review-passage';
      const summary = document.createElement('summary');
      summary.textContent = ans.passageLabel || 'Lihat teks bacaan';
      const body = document.createElement('div');
      body.className = 'review-passage-body';
      appendRichContent(body, getPassageDisplayHtml(ans), { inlineWhenSimple: false });
      details.append(summary, body);
      card.appendChild(details);
    }

    const qHtml = getQuestionDisplayHtml(ans);
    const qHasBlock = containsBlockTable(qHtml) || /<p\b/i.test(qHtml);
    const qText = document.createElement(qHasBlock ? 'div' : 'p');
    qText.className = qHasBlock ? 'review-question rich-block' : 'review-question';
    appendRichContent(qText, qHtml, { prefixText: `${idx + 1}. ` });
    card.appendChild(qText);

    const statusSuffix = ` (${ans.isCorrect ? 'Benar' : 'Salah'})`;

    if (qType === 'short') {
      const yourAns = document.createElement('p');
      yourAns.textContent = `Jawabanmu: ${ans.chosenText || '-'}${statusSuffix}`;
      card.appendChild(yourAns);

      if (!ans.isCorrect) {
        const correctAns = document.createElement('p');
        correctAns.textContent = `Kunci: ${(ans.acceptedAnswers || []).join(' / ')}`;
        card.appendChild(correctAns);
      }
    } else if (qType === 'multiple') {
      const chosenBox = document.createElement('div');
      appendOptionListToElement(chosenBox, ans, ans.chosenIndices || [], `Jawabanmu:${statusSuffix}`);
      card.appendChild(chosenBox);

      if (!ans.isCorrect) {
        const keyBox = document.createElement('div');
        appendOptionListToElement(keyBox, ans, ans.answerIndices || [], 'Kunci:');
        card.appendChild(keyBox);
      }
    } else {
      if (!Number.isInteger(ans.chosenIndex) || ans.chosenIndex < 0) {
        const yourAns = document.createElement('p');
        yourAns.textContent = `Jawabanmu: (Tidak dijawab)${statusSuffix}`;
        card.appendChild(yourAns);
      } else {
        const chosenHtml = getOptionDisplayHtml(ans, ans.chosenIndex);
        const chosenHasBlock = containsBlockTable(chosenHtml) || /<p\b/i.test(chosenHtml);
        const yourAns = document.createElement(chosenHasBlock ? 'div' : 'p');
        if (chosenHasBlock) yourAns.className = 'rich-block';
        const chosenPrefix = qType === 'true_false'
          ? 'Jawabanmu: '
          : `Jawabanmu: ${CONFIG.OPTION_LABELS[ans.chosenIndex] || ''}. `;
        appendRichContent(yourAns, chosenHtml, { prefixText: chosenPrefix });
        yourAns.appendChild(document.createTextNode(statusSuffix));
        card.appendChild(yourAns);
      }

      if (!ans.isCorrect) {
        const correctHtml = getOptionDisplayHtml(ans, ans.answerIndex);
        const correctHasBlock = containsBlockTable(correctHtml) || /<p\b/i.test(correctHtml);
        const correctAns = document.createElement(correctHasBlock ? 'div' : 'p');
        if (correctHasBlock) correctAns.className = 'rich-block';
        const keyPrefix = qType === 'true_false'
          ? 'Kunci: '
          : `Kunci: ${CONFIG.OPTION_LABELS[ans.answerIndex] || ''}. `;
        appendRichContent(correctAns, correctHtml, { prefixText: keyPrefix });
        card.appendChild(correctAns);
      }
    }

    if (ans.explanation || ans.explanationHtml) {
      const expHtml = getExplanationDisplayHtml(ans);
      const expHasBlock = containsBlockTable(expHtml) || /<p\b/i.test(expHtml);
      const exp = document.createElement(expHasBlock ? 'div' : 'p');
      if (expHasBlock) exp.className = 'rich-block';
      appendRichContent(exp, expHtml, { prefixText: 'Pembahasan: ' });
      card.appendChild(exp);
    }

    el.reviewList.appendChild(card);
  });

  state.currentRoute = 'result';
  switchView('result');
  renderBreadcrumbs('result');
  updateActiveNavStates('result');
}
