function renderValidatorView() {
  const draft = state.validatorDraft;
  const hasDraft = Boolean(draft);
  el.validatorWorkspace.classList.toggle('hidden', !hasDraft);

  if (!hasDraft) {
    el.validatorFileMeta.textContent = 'Unggah file .docx untuk memeriksa daftar soal, memperbaiki kunci/opsi, atau menghapus blok kop surat sebelum kuis dimulai.';
    clearValidatorStatus();
    el.validatorList.textContent = '';
    return;
  }

  el.validatorFileMeta.textContent = draft.fileName
    ? `Sumber pratinjau: "${draft.fileName}" — belum tersimpan sampai kamu menekan "Simpan ke Bank Soal".`
    : 'Pratinjau salinan kuis aktif — perubahan baru tersimpan setelah menekan "Simpan ke Bank Soal".';

  if (el.validatorTitleInput.value !== draft.title) {
    el.validatorTitleInput.value = draft.title;
  }

  updateValidatorSummary();
  renderValidatorList();
}

function updateValidatorSummary() {
  const draft = state.validatorDraft;
  if (!draft) return;

  const items = draft.items;
  const total = items.length;
  let readyCount = 0;
  let issueCount = 0;

  items.forEach((item) => {
    if (validateDraftQuestion(item).isValid) readyCount += 1;
    else issueCount += 1;
  });

  el.validatorStatTotal.textContent = `Total: ${total}`;
  el.validatorStatReady.textContent = `Siap: ${readyCount}`;
  el.validatorStatIssue.textContent = `Perlu diperbaiki: ${issueCount}`;

  const media = countQuizMedia(items);
  const passageCount = new Set(items.map((q) => q.passageHtml || q.passage || '').filter(Boolean)).size;
  const mediaParts = [];
  if (passageCount > 0) mediaParts.push(`${passageCount} bacaan`);
  if (media.images > 0) mediaParts.push(`${media.images} gambar`);
  if (media.tables > 0) mediaParts.push(`${media.tables} tabel`);
  el.validatorMediaSummary.textContent = mediaParts.length > 0 ? `Media terdeteksi: ${mediaParts.join(' • ')}` : '';
  el.validatorMediaSummary.classList.toggle('hidden', mediaParts.length === 0);

  el.validatorFilterBtns.forEach((btn) => {
    const key = btn.getAttribute('data-validator-filter');
    const active = key === state.validatorFilter;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
    if (key === 'all') btn.textContent = `Semua (${total})`;
    else if (key === 'issue') btn.textContent = `Perlu diperbaiki (${issueCount})`;
    else if (key === 'ready') btn.textContent = `Siap (${readyCount})`;
  });

  el.validatorSaveStartBtn.disabled = readyCount === 0;
  if (total === 0) {
    el.validatorSaveHint.textContent = 'Semua blok sudah dihapus. Unggah file .docx lain untuk melanjutkan.';
  } else if (readyCount === 0) {
    el.validatorSaveHint.textContent = 'Belum ada soal berstatus "Siap". Perbaiki minimal 1 soal agar tombol aktif.';
  } else if (issueCount > 0) {
    el.validatorSaveHint.textContent = `${readyCount} soal "Siap" akan diaktifkan. ${issueCount} blok "Perlu diperbaiki" akan dilewati.`;
  } else {
    el.validatorSaveHint.textContent = `Semua ${readyCount} soal berstatus "Siap" dan siap dimulai.`;
  }
}

function renderValidatorPreviewSection(previewContainer, item) {
  previewContainer.textContent = '';
  const qType = getQuestionType(item);

  if (item.passage || item.passageHtml) {
    const details = document.createElement('details');
    details.className = 'review-passage';
    const summary = document.createElement('summary');
    summary.textContent = item.passageLabel || 'Lihat teks bacaan';
    const body = document.createElement('div');
    body.className = 'review-passage-body';
    appendRichContent(body, getPassageDisplayHtml(item), { inlineWhenSimple: false });
    details.append(summary, body);
    previewContainer.appendChild(details);
  }

  const qHtml = item.questionHtml || plainTextToSafeHtml(item.question);
  const qBox = document.createElement('div');
  qBox.className = 'validator-preview-q';
  if (hasRenderableContent(qHtml)) {
    const qHasBlock = containsBlockTable(qHtml) || /<p\b/i.test(qHtml);
    setSafeHtml(qBox, qHtml, { inlineMode: !qHasBlock, paragraphBreak: 'double', enhanceMedia: true });
  } else {
    qBox.textContent = '(Teks pertanyaan masih kosong)';
  }
  previewContainer.appendChild(qBox);

  if (qType === 'short') {
    const p = document.createElement('p');
    p.className = 'validator-preview-meta';
    const ansList = (item.acceptedAnswers || []).filter(Boolean);
    p.textContent = ansList.length > 0 ? `Kunci isian: ${ansList.join(' / ')}` : 'Kunci isian: (belum diisi)';
    previewContainer.appendChild(p);
  } else if (Array.isArray(item.options) && item.options.length > 0) {
    const ul = document.createElement('ul');
    ul.className = 'validator-preview-opts';
    const keySet = new Set(
      qType === 'multiple'
        ? (item.answerIndices || [])
        : (Number.isInteger(item.answerIndex) ? [item.answerIndex] : [])
    );

    item.options.forEach((optText, idx) => {
      const oHtml = (Array.isArray(item.optionsHtml) && item.optionsHtml[idx]) || plainTextToSafeHtml(optText);
      const isKey = keySet.has(idx);
      const li = document.createElement('li');
      li.className = `validator-preview-opt${isKey ? ' is-key' : ''}`;

      const letter = document.createElement('span');
      letter.className = 'validator-preview-opt-letter';
      letter.textContent = qType === 'true_false'
        ? (idx === 0 ? 'B.' : 'S.')
        : `${CONFIG.OPTION_LABELS[idx] || (idx + 1)}.`;

      const body = document.createElement('span');
      body.className = 'validator-preview-opt-body';
      if (hasRenderableContent(oHtml)) {
        const hasBlock = containsBlockTable(oHtml) || /<p\b/i.test(oHtml);
        setSafeHtml(body, oHtml, { inlineMode: !hasBlock, paragraphBreak: 'single', enhanceMedia: true });
      } else {
        body.textContent = '(opsi kosong)';
      }

      li.append(letter, body);
      if (isKey) {
        const mark = document.createElement('span');
        mark.className = 'validator-preview-opt-mark';
        mark.textContent = '✓';
        li.appendChild(mark);
      }
      ul.appendChild(li);
    });
    previewContainer.appendChild(ul);
  } else {
    const p = document.createElement('p');
    p.className = 'validator-preview-meta';
    p.textContent = 'Belum ada opsi jawaban.';
    previewContainer.appendChild(p);
  }

  const expHtml = item.explanationHtml || plainTextToSafeHtml(item.explanation);
  if (hasRenderableContent(expHtml)) {
    const expEl = document.createElement('div');
    expEl.className = 'validator-preview-meta';
    appendRichContent(expEl, expHtml, { prefixText: 'Pembahasan: ' });
    previewContainer.appendChild(expEl);
  }
}

function updateValidatorCardStatus(card, item) {
  const result = validateDraftQuestion(item);
  card.classList.toggle('is-ready', result.isValid);
  card.classList.toggle('is-error', !result.isValid);

  const statusTag = card.querySelector('.validator-status-tag');
  if (statusTag) {
    statusTag.className = `mini-tag validator-status-tag ${result.isValid ? 'tag-mint' : 'tag-pink'}`;
    statusTag.textContent = result.isValid ? '✓ Siap' : '! Perlu diperbaiki';
  }

  const issueBox = card.querySelector('.validator-issue-box');
  if (issueBox) {
    issueBox.classList.toggle('hidden', result.isValid);
    issueBox.textContent = '';
    if (!result.isValid) {
      const strong = document.createElement('strong');
      strong.textContent = 'Hal yang perlu diperbaiki:';
      const ul = document.createElement('ul');
      result.issues.forEach((msg) => {
        const li = document.createElement('li');
        li.textContent = msg;
        ul.appendChild(li);
      });
      issueBox.append(strong, ul);
    }
  }

  const preview = card.querySelector('.validator-preview');
  if (preview) {
    renderValidatorPreviewSection(preview, item);
  }

  const deleteBtn = card.querySelector('.validator-delete-btn');
  if (deleteBtn) {
    deleteBtn.textContent = item.isSuspectBlock && !result.isValid ? 'Hapus Blok' : 'Hapus';
  }

  updateValidatorSummary();
}

function switchDraftItemType(item, newType) {
  const currentType = getQuestionType(item);
  if (currentType === newType) return;

  item.rawKeyHint = '';
  item.rawKeyPartial = false;

  if (newType === 'true_false') {
    const keepKey = isTrueFalseOptions(item.options) && (item.answerIndex === 0 || item.answerIndex === 1)
      ? item.answerIndex
      : null;
    item.options = ['Benar', 'Salah'];
    item.optionsHtml = ['Benar', 'Salah'];
    item.answerIndex = keepKey;
    item.answerIndices = [];
    item.acceptedAnswers = [];
  } else if (newType === 'short') {
    item.options = [];
    item.optionsHtml = [];
    item.answerIndex = null;
    item.answerIndices = [];
    item.acceptedAnswers = Array.isArray(item.acceptedAnswers) ? item.acceptedAnswers : [];
  } else if (newType === 'multiple') {
    if (!Array.isArray(item.options) || item.options.length === 0) {
      item.options = ['', ''];
      item.optionsHtml = ['', ''];
    }
    item.answerIndices = Number.isInteger(item.answerIndex) && item.answerIndex >= 0 && item.answerIndex < item.options.length
      ? [item.answerIndex]
      : [];
    item.answerIndex = null;
    item.acceptedAnswers = [];
  } else {
    if (!Array.isArray(item.options) || item.options.length === 0) {
      item.options = ['', ''];
      item.optionsHtml = ['', ''];
    }
    item.answerIndex = Array.isArray(item.answerIndices) && item.answerIndices.length > 0
      ? item.answerIndices[0]
      : (Number.isInteger(item.answerIndex) && item.answerIndex < item.options.length ? item.answerIndex : null);
    item.answerIndices = [];
    item.acceptedAnswers = [];
  }

  item.type = newType;
  state.hasUserMutatedDraft = true;
  saveValidatorDraftNow();
}

function buildValidatorEditForm(card, item, displayNumber) {
  const form = document.createElement('div');
  form.className = 'validator-edit-form';
  const draftId = item._draftId;
  const qType = getQuestionType(item);

  const typeWrap = document.createElement('div');
  typeWrap.className = 'validator-field';
  const typeLabel = document.createElement('label');
  typeLabel.className = 'validator-field-label';
  typeLabel.setAttribute('for', `v-type-${draftId}`);
  typeLabel.textContent = 'Tipe Soal';
  const typeSelect = document.createElement('select');
  typeSelect.id = `v-type-${draftId}`;
  typeSelect.className = 'validator-select';
  Object.entries(QUESTION_TYPE_LABELS).forEach(([val, text]) => {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = text;
    if (val === qType) opt.selected = true;
    typeSelect.appendChild(opt);
  });
  typeSelect.addEventListener('change', () => {
    switchDraftItemType(item, typeSelect.value);
    const replacement = buildValidatorItemCard(item, displayNumber);
    card.replaceWith(replacement);
    updateValidatorSummary();
  });
  typeWrap.append(typeLabel, typeSelect);
  form.appendChild(typeWrap);

  const qWrap = document.createElement('div');
  qWrap.className = 'validator-field';
  const qLabel = document.createElement('label');
  qLabel.className = 'validator-field-label';
  qLabel.setAttribute('for', `v-q-${draftId}`);
  qLabel.textContent = 'Teks Pertanyaan';
  const qTextarea = document.createElement('textarea');
  qTextarea.id = `v-q-${draftId}`;
  qTextarea.className = 'validator-textarea';
  qTextarea.rows = 3;
  qTextarea.placeholder = 'Tulis teks pertanyaan...';
  qTextarea.value = item.question || htmlToPlainText(item.questionHtml || '');
  qTextarea.addEventListener('input', () => {
    item.question = qTextarea.value;
    item.questionHtml = plainTextToSafeHtml(qTextarea.value);
    updateValidatorCardStatus(card, item);
    scheduleSaveValidatorDraft();
  });
  qWrap.append(qLabel, qTextarea);

  if (hasRichFormattingHtml(item.questionHtml)) {
    const hint = document.createElement('p');
    hint.className = 'validator-media-hint';
    hint.textContent = hasRichMediaHtml(item.questionHtml)
      ? 'Pertanyaan ini memuat gambar/tabel. Jika teks ini tidak diubah, gambar/tabel tetap utuh.'
      : 'Format teks (tebal/miring/pangkat) tetap utuh selama kolom ini tidak diubah.';
    qWrap.appendChild(hint);
  }
  form.appendChild(qWrap);

  const keySection = document.createElement('div');
  keySection.className = 'validator-field';
  const keyLabel = document.createElement('span');
  keyLabel.className = 'validator-field-label';

  if (qType === 'short') {
    keyLabel.textContent = 'Kunci Isian Singkat (pisahkan alternatif dengan | atau ;)';
    const shortInput = document.createElement('input');
    shortInput.type = 'text';
    shortInput.className = 'validator-input';
    shortInput.placeholder = 'Contoh: Soekarno | Ir. Soekarno | Sukarno';
    shortInput.value = (item.acceptedAnswers || []).join(' | ');
    shortInput.addEventListener('input', () => {
      item.acceptedAnswers = splitShortAnswers(shortInput.value);
      item.rawKeyHint = '';
      updateValidatorCardStatus(card, item);
      scheduleSaveValidatorDraft();
    });
    keySection.append(keyLabel, shortInput);
  } else if (qType === 'true_false') {
    keyLabel.textContent = 'Pilih Kunci Benar / Salah';
    const grid = document.createElement('div');
    grid.className = 'validator-tf-grid';
    ['Benar', 'Salah'].forEach((labelText, idx) => {
      const pill = document.createElement('label');
      pill.className = `validator-tf-pill${item.answerIndex === idx ? ' is-selected' : ''}`;
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.className = 'validator-key-input';
      radio.name = `v-key-${draftId}`;
      radio.checked = item.answerIndex === idx;
      radio.addEventListener('change', () => {
        item.answerIndex = idx;
        item.rawKeyHint = '';
        grid.querySelectorAll('.validator-tf-pill').forEach((p, pIdx) => {
          p.classList.toggle('is-selected', pIdx === idx);
        });
        updateValidatorCardStatus(card, item);
        state.hasUserMutatedDraft = true;
        saveValidatorDraftNow();
      });
      const txt = document.createElement('span');
      txt.textContent = labelText;
      pill.append(radio, txt);
      grid.appendChild(pill);
    });
    keySection.append(keyLabel, grid);
  } else {
    const isMulti = qType === 'multiple';
    keyLabel.textContent = isMulti
      ? 'Opsi & Kunci Jawaban (centang minimal 2 jawaban benar)'
      : 'Opsi & Kunci Jawaban (pilih 1 jawaban benar)';
    keySection.appendChild(keyLabel);

    const optEditor = document.createElement('div');
    optEditor.className = 'validator-options-editor';

    item.options.forEach((optText, optIdx) => {
      const optHtml = (Array.isArray(item.optionsHtml) && item.optionsHtml[optIdx]) || '';
      const row = document.createElement('div');
      row.className = 'validator-opt-row';

      const keyInput = document.createElement('input');
      keyInput.type = isMulti ? 'checkbox' : 'radio';
      keyInput.className = 'validator-key-input';
      if (!isMulti) keyInput.name = `v-key-${draftId}`;
      keyInput.checked = isMulti
        ? (item.answerIndices || []).includes(optIdx)
        : item.answerIndex === optIdx;
      const letter = CONFIG.OPTION_LABELS[optIdx] || String(optIdx + 1);
      keyInput.setAttribute('aria-label', `Tandai opsi ${letter} sebagai kunci`);
      keyInput.addEventListener('change', () => {
        item.rawKeyHint = '';
        item.rawKeyPartial = false;
        if (isMulti) {
          const next = new Set(item.answerIndices || []);
          if (keyInput.checked) next.add(optIdx);
          else next.delete(optIdx);
          item.answerIndices = Array.from(next).sort((a, b) => a - b);
        } else {
          item.answerIndex = optIdx;
        }
        updateValidatorCardStatus(card, item);
        state.hasUserMutatedDraft = true;
        saveValidatorDraftNow();
      });

      const badge = document.createElement('span');
      badge.className = 'option-badge';
      badge.textContent = letter;

      const inputWrap = document.createElement('div');
      inputWrap.className = 'validator-opt-input-wrap';
      const plainVal = optText || htmlToPlainText(optHtml);
      const isMultiline = plainVal.includes('\n');
      const optInput = document.createElement(isMultiline ? 'textarea' : 'input');
      if (isMultiline) {
        optInput.rows = 2;
        optInput.className = 'validator-textarea';
      } else {
        optInput.type = 'text';
        optInput.className = 'validator-input';
      }
      optInput.placeholder = `Teks opsi ${letter}...`;
      optInput.value = plainVal;
      optInput.addEventListener('input', () => {
        item.options[optIdx] = optInput.value;
        item.optionsHtml[optIdx] = plainTextToSafeHtml(optInput.value);
        updateValidatorCardStatus(card, item);
        scheduleSaveValidatorDraft();
      });
      inputWrap.appendChild(optInput);

      if (hasRichMediaHtml(optHtml)) {
        const mediaNote = document.createElement('p');
        mediaNote.className = 'validator-media-hint';
        mediaNote.textContent = 'Opsi ini memuat gambar/tabel (tetap utuh jika teks tidak diubah).';
        inputWrap.appendChild(mediaNote);
      }

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'sketch-btn btn-small btn-pink validator-opt-remove';
      removeBtn.textContent = '×';
      removeBtn.setAttribute('aria-label', `Hapus opsi ${letter}`);
      removeBtn.addEventListener('click', () => {
        item.options.splice(optIdx, 1);
        item.optionsHtml.splice(optIdx, 1);
        if (isMulti) {
          item.answerIndices = (item.answerIndices || [])
            .filter((i) => i !== optIdx)
            .map((i) => (i > optIdx ? i - 1 : i));
        } else if (item.answerIndex === optIdx) {
          item.answerIndex = null;
        } else if (Number.isInteger(item.answerIndex) && item.answerIndex > optIdx) {
          item.answerIndex -= 1;
        }
        item.rawKeyPartial = false;
        state.hasUserMutatedDraft = true;
        saveValidatorDraftNow();
        const replacement = buildValidatorItemCard(item, displayNumber);
        card.replaceWith(replacement);
        updateValidatorSummary();
      });

      row.append(keyInput, badge, inputWrap, removeBtn);
      optEditor.appendChild(row);
    });

    keySection.appendChild(optEditor);

    if (item.options.length < CONFIG.OPTION_LABELS.length) {
      const addOptBtn = document.createElement('button');
      addOptBtn.type = 'button';
      addOptBtn.className = 'sketch-btn btn-small btn-sky';
      addOptBtn.textContent = `+ Tambah Opsi (${CONFIG.OPTION_LABELS[item.options.length]})`;
      addOptBtn.addEventListener('click', () => {
        if (item.options.length >= CONFIG.OPTION_LABELS.length) return;
        item.options.push('');
        item.optionsHtml.push('');
        const newIdx = item.options.length - 1;
        state.hasUserMutatedDraft = true;
        saveValidatorDraftNow();
        const replacement = buildValidatorItemCard(item, displayNumber);
        card.replaceWith(replacement);
        updateValidatorSummary();
        const inputs = replacement.querySelectorAll('.validator-opt-input-wrap input, .validator-opt-input-wrap textarea');
        if (inputs[newIdx]) inputs[newIdx].focus();
      });
      const addRow = document.createElement('div');
      addRow.appendChild(addOptBtn);
      keySection.appendChild(addRow);
    }
  }
  form.appendChild(keySection);

  const expWrap = document.createElement('div');
  expWrap.className = 'validator-field';
  const expLabel = document.createElement('label');
  expLabel.className = 'validator-field-label';
  expLabel.setAttribute('for', `v-exp-${draftId}`);
  expLabel.textContent = 'Pembahasan (opsional)';
  const expTextarea = document.createElement('textarea');
  expTextarea.id = `v-exp-${draftId}`;
  expTextarea.className = 'validator-textarea';
  expTextarea.rows = 2;
  expTextarea.placeholder = 'Tambahkan pembahasan untuk ditampilkan setelah jawaban dikirim...';
  expTextarea.value = item.explanation || htmlToPlainText(item.explanationHtml || '');
  expTextarea.addEventListener('input', () => {
    item.explanation = expTextarea.value;
    item.explanationHtml = plainTextToSafeHtml(expTextarea.value);
    updateValidatorCardStatus(card, item);
    scheduleSaveValidatorDraft();
  });
  expWrap.append(expLabel, expTextarea);
  if (hasRichMediaHtml(item.explanationHtml)) {
    const expHint = document.createElement('p');
    expHint.className = 'validator-media-hint';
    expHint.textContent = 'Pembahasan ini memuat gambar/tabel (tetap utuh jika teks tidak diubah).';
    expWrap.appendChild(expHint);
  }
  form.appendChild(expWrap);

  const footer = document.createElement('div');
  footer.className = 'validator-form-footer';
  const doneBtn = document.createElement('button');
  doneBtn.type = 'button';
  doneBtn.className = 'sketch-btn btn-small btn-mint';
  doneBtn.textContent = 'Selesai Edit';
  doneBtn.addEventListener('click', () => {
    state.validatorExpandedIds.delete(draftId);
    saveValidatorDraftNow();
    const replacement = buildValidatorItemCard(item, displayNumber);
    card.replaceWith(replacement);
  });

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'sketch-btn btn-small btn-pink';
  delBtn.textContent = 'Hapus Blok Ini';
  delBtn.addEventListener('click', () => deleteValidatorItem(draftId));

  footer.append(doneBtn, delBtn);
  form.appendChild(footer);

  return form;
}

function buildValidatorItemCard(item, displayNumber) {
  const result = validateDraftQuestion(item);
  const isExpanded = state.validatorExpandedIds.has(item._draftId);
  const card = document.createElement('article');
  card.className = `validator-item ${result.isValid ? 'is-ready' : 'is-error'}`;
  card.setAttribute('data-draft-id', item._draftId);

  const head = document.createElement('div');
  head.className = 'validator-item-head';

  const badges = document.createElement('div');
  badges.className = 'validator-item-badges';

  const numTag = document.createElement('span');
  numTag.className = 'mini-tag tag-yellow';
  numTag.textContent = `#${displayNumber}`;

  const statusTag = document.createElement('span');
  statusTag.className = `mini-tag validator-status-tag ${result.isValid ? 'tag-mint' : 'tag-pink'}`;
  statusTag.textContent = result.isValid ? '✓ Siap' : '! Perlu diperbaiki';

  const typeTag = document.createElement('span');
  typeTag.className = 'mini-tag tag-lavender';
  typeTag.textContent = QUESTION_TYPE_LABELS[getQuestionType(item)];

  badges.append(numTag, statusTag, typeTag);

  const actions = document.createElement('div');
  actions.className = 'validator-item-actions';

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'sketch-btn btn-small btn-sky';
  toggleBtn.textContent = isExpanded ? 'Tutup Edit' : 'Edit Cepat';
  toggleBtn.setAttribute('aria-expanded', String(isExpanded));
  toggleBtn.addEventListener('click', () => {
    if (state.validatorExpandedIds.has(item._draftId)) {
      state.validatorExpandedIds.delete(item._draftId);
    } else {
      state.validatorExpandedIds.add(item._draftId);
    }
    saveValidatorDraftNow();
    const replacement = buildValidatorItemCard(item, displayNumber);
    card.replaceWith(replacement);
  });

  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.className = 'sketch-btn btn-small btn-pink validator-delete-btn';
  deleteBtn.textContent = item.isSuspectBlock && !result.isValid ? 'Hapus Blok' : 'Hapus';
  deleteBtn.addEventListener('click', () => deleteValidatorItem(item._draftId));

  actions.append(toggleBtn, deleteBtn);
  head.append(badges, actions);
  card.appendChild(head);

  const issueBox = document.createElement('div');
  issueBox.className = `validator-issue-box${result.isValid ? ' hidden' : ''}`;
  if (!result.isValid) {
    const strong = document.createElement('strong');
    strong.textContent = 'Hal yang perlu diperbaiki:';
    const ul = document.createElement('ul');
    result.issues.forEach((msg) => {
      const li = document.createElement('li');
      li.textContent = msg;
      ul.appendChild(li);
    });
    issueBox.append(strong, ul);
  }
  card.appendChild(issueBox);

  const preview = document.createElement('div');
  preview.className = 'validator-preview';
  renderValidatorPreviewSection(preview, item);
  card.appendChild(preview);

  if (isExpanded) {
    card.appendChild(buildValidatorEditForm(card, item, displayNumber));
  }

  return card;
}

function renderValidatorList() {
  const draft = state.validatorDraft;
  el.validatorList.textContent = '';
  if (!draft) return;

  const filter = state.validatorFilter;
  const visibleEntries = [];
  draft.items.forEach((item, idx) => {
    const valid = validateDraftQuestion(item).isValid;
    if (filter === 'ready' && !valid) return;
    if (filter === 'issue' && valid) return;
    visibleEntries.push({ item, displayNumber: idx + 1 });
  });

  if (visibleEntries.length === 0) {
    el.validatorEmptyFilter.classList.remove('hidden');
    if (draft.items.length === 0) {
      el.validatorEmptyFilter.textContent = 'Daftar pratinjau kosong. Unggah file .docx untuk mulai memeriksa soal.';
    } else if (filter === 'issue') {
      el.validatorEmptyFilter.textContent = 'Mantap! Tidak ada lagi blok yang perlu diperbaiki.';
    } else if (filter === 'ready') {
      el.validatorEmptyFilter.textContent = 'Belum ada soal berstatus "Siap". Perbaiki blok pada tab "Semua".';
    } else {
      el.validatorEmptyFilter.textContent = 'Tidak ada item pada filter ini.';
    }
    return;
  }

  el.validatorEmptyFilter.classList.add('hidden');
  visibleEntries.forEach(({ item, displayNumber }) => {
    el.validatorList.appendChild(buildValidatorItemCard(item, displayNumber));
  });
}

function deleteValidatorItem(draftId) {
  const draft = state.validatorDraft;
  if (!draft) return;
  const idx = draft.items.findIndex((item) => item._draftId === draftId);
  if (idx === -1) return;
  draft.items.splice(idx, 1);
  state.validatorExpandedIds.delete(draftId);
  state.hasUserMutatedDraft = true;
  saveValidatorDraftNow();
  updateValidatorSummary();
  renderValidatorList();
  showValidatorStatus(`Blok #${idx + 1} dihapus dari pratinjau.`, 'success');
}

async function commitValidatorDraftAndStart() {
  const draft = state.validatorDraft;
  if (!draft) return;

  const validItems = draft.items.filter((item) => validateDraftQuestion(item).isValid);
  const invalidCount = draft.items.length - validItems.length;

  if (validItems.length === 0) {
    showValidatorStatus('Belum ada soal berstatus "Siap" untuk disimpan.', 'error');
    return;
  }

  if (invalidCount > 0) {
    const ok = confirm(
      `Ada ${invalidCount} blok berstatus "Perlu diperbaiki" yang akan dilewati.\n\nSimpan ${validItems.length} soal yang "Siap" ke Bank Soal?`
    );
    if (!ok) return;
  }

  const cleanQuestions = validItems.map((item) => finalizeDraftQuestion(item));
  const nextTitle = (el.validatorTitleInput.value || '').trim() || draft.title || 'Kuis Impor DOCX';

  el.validatorSaveStartBtn.disabled = true;
  showValidatorStatus('Menyimpan kuis ke Bank Soal...', 'success');

  try {
    state.hasUserMutatedQuiz = true;
    state.hasUserMutatedDraft = true;
    state.quiz = {
      title: nextTitle,
      isCustom: true,
      questions: cleanQuestions
    };

    try {
      await saveQuiz(state.quiz);
    } catch (saveErr) {
      console.warn('saveQuiz gagal, tetap melanjutkan simpan ke Bank Soal:', saveErr);
    }

    let bankResult = null;
    if (typeof addQuizToBank === 'function') {
      bankResult = await addQuizToBank(state.quiz);
    } else {
      throw new Error('Modul Bank Soal (17-bank-soal.js) belum termuat. Silakan tekan Ctrl+Shift+R.');
    }

    try {
      await clearValidatorDraft();
    } catch (clrErr) {
      console.warn('clearValidatorDraft gagal:', clrErr);
    }

    state.validatorDraft = null;
    state.validatorExpandedIds = new Set();
    renderHomeInfo();
    renderValidatorView();

    let msg = `Kuis "${nextTitle}" (${cleanQuestions.length} soal valid) berhasil disimpan ke Bank Soal!`;
    if (invalidCount > 0) {
      msg += ` (${invalidCount} blok belum lengkap dilewati.)`;
    }
    if (bankResult && bankResult.storage && bankResult.storage.backend === 'memory') {
      msg += ' Catatan: browser membatasi penyimpanan lokal.';
    } else if (bankResult && bankResult.storage && bankResult.storage.backend === 'localStorage') {
      msg += ' Tersimpan di localStorage.';
    }
    showValidatorStatus(msg, 'success');
    if (el.validatorGoBankBtn) {
      el.validatorGoBankBtn.classList.remove('hidden');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) {
    console.error('Gagal menyimpan ke Bank Soal:', err);
    el.validatorSaveStartBtn.disabled = false;
    showValidatorStatus(
      `Gagal menyimpan ke Bank Soal: ${(err && err.message) || 'Terjadi kesalahan.'}`,
      'error'
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}
