/* =========================================================
   PENYIMPANAN DRAF VALIDATOR (IndexedDB + fallback lokal)
   ========================================================= */
function idbGetByKey(key) {
  return openQuizDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(CONFIG.IDB_STORE, 'readonly');
    const req = tx.objectStore(CONFIG.IDB_STORE).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  }));
}

function idbPutByKey(key, value) {
  return openQuizDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(CONFIG.IDB_STORE, 'readwrite');
    tx.objectStore(CONFIG.IDB_STORE).put(value, key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Gagal menulis draf ke IndexedDB'));
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error || new Error('Transaksi draf IndexedDB dibatalkan'));
    };
  }));
}

function idbDeleteByKey(key) {
  return openQuizDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(CONFIG.IDB_STORE, 'readwrite');
    tx.objectStore(CONFIG.IDB_STORE).delete(key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error);
    };
  }));
}

function cancelPendingValidatorSave() {
  if (validatorSaveTimer !== null) {
    clearTimeout(validatorSaveTimer);
    validatorSaveTimer = null;
  }
}

function syncValidatorIdSeq(items) {
  items.forEach((item) => {
    const match = typeof item._draftId === 'string' && item._draftId.match(/^draft_(\d+)$/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (Number.isFinite(num) && num > validatorIdSeq) {
        validatorIdSeq = num;
      }
    }
  });
}

function formatDraftTime(timestamp) {
  if (!Number.isFinite(timestamp)) return '';
  try {
    return new Date(timestamp).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '';
  }
}

function serializeValidatorDraft(draft) {
  return {
    version: 1,
    savedAt: Date.now(),
    title: draft.title || 'Kuis Impor DOCX',
    fileName: draft.fileName || '',
    source: draft.source || 'docx',
    imageStats: draft.imageStats || null,
    filter: state.validatorFilter || 'all',
    expandedIds: Array.from(state.validatorExpandedIds || []),
    items: (draft.items || []).map((item) => ({
      ...item,
      options: Array.isArray(item.options) ? item.options.slice() : [],
      optionsHtml: Array.isArray(item.optionsHtml) ? item.optionsHtml.slice() : [],
      answerIndices: Array.isArray(item.answerIndices) ? item.answerIndices.slice() : [],
      acceptedAnswers: Array.isArray(item.acceptedAnswers) ? item.acceptedAnswers.slice() : []
    }))
  };
}

async function saveValidatorDraftNow() {
  cancelPendingValidatorSave();
  if (!state.validatorDraft || !Array.isArray(state.validatorDraft.items)) {
    return { backend: 'none' };
  }

  const payload = serializeValidatorDraft(state.validatorDraft);

  try {
    await idbPutByKey(CONFIG.IDB_DRAFT_KEY, payload);
    try {
      localStorage.removeItem(CONFIG.DRAFT_STORAGE_KEY);
    } catch {
      // Abaikan
    }
    return { backend: 'idb', savedAt: payload.savedAt };
  } catch (err) {
    console.warn('Gagal menyimpan draf validator ke IndexedDB, mencoba localStorage:', err);
  }

  try {
    localStorage.setItem(CONFIG.DRAFT_STORAGE_KEY, JSON.stringify(payload));
    return { backend: 'localStorage', savedAt: payload.savedAt };
  } catch {
    return { backend: 'memory', savedAt: payload.savedAt };
  }
}

function scheduleSaveValidatorDraft(delayMs = 350) {
  if (!state.validatorDraft) return;
  state.hasUserMutatedDraft = true;
  cancelPendingValidatorSave();
  validatorSaveTimer = setTimeout(() => {
    validatorSaveTimer = null;
    saveValidatorDraftNow();
  }, delayMs);
}

async function clearValidatorDraft() {
  cancelPendingValidatorSave();
  try {
    await idbDeleteByKey(CONFIG.IDB_DRAFT_KEY);
  } catch {
    // Abaikan jika IndexedDB tidak tersedia
  }
  try {
    localStorage.removeItem(CONFIG.DRAFT_STORAGE_KEY);
  } catch {
    // Abaikan
  }
}

async function hydrateValidatorDraft() {
  let raw = null;
  let fromLegacyStorage = false;

  try {
    raw = await idbGetByKey(CONFIG.IDB_DRAFT_KEY);
  } catch (err) {
    console.warn('Draf validator IndexedDB tidak terbaca, mencoba localStorage:', err);
  }

  if (!raw) {
    try {
      const fallbackRaw = localStorage.getItem(CONFIG.DRAFT_STORAGE_KEY);
      if (fallbackRaw) {
        raw = JSON.parse(fallbackRaw);
        fromLegacyStorage = true;
      }
    } catch {
      raw = null;
    }
  }

  if (state.hasUserMutatedDraft) return;
  if (!raw || !Array.isArray(raw.items) || raw.items.length === 0) return;

  const seenIds = new Set();
  const items = raw.items.map((rawItem) => {
    const normalized = createDraftItem(rawItem);
    if (
      typeof rawItem._draftId === 'string' &&
      /^draft_\d+$/.test(rawItem._draftId) &&
      !seenIds.has(rawItem._draftId)
    ) {
      normalized._draftId = rawItem._draftId;
    }
    seenIds.add(normalized._draftId);
    return normalized;
  });
  syncValidatorIdSeq(items);

  const validFilters = new Set(['all', 'issue', 'ready']);
  const expanded = new Set(
    Array.isArray(raw.expandedIds)
      ? raw.expandedIds.filter((id) => seenIds.has(id))
      : []
  );

  state.validatorDraft = {
    title: raw.title || 'Kuis Impor DOCX',
    fileName: raw.fileName || '',
    source: raw.source || 'docx',
    imageStats: raw.imageStats || null,
    items
  };
  state.validatorFilter = validFilters.has(raw.filter) ? raw.filter : 'all';
  state.validatorExpandedIds = expanded;

  if (fromLegacyStorage) {
    saveValidatorDraftNow();
  }

  const timeLabel = formatDraftTime(raw.savedAt);
  const note = timeLabel
    ? `Draf pratinjau terakhir dipulihkan (${items.length} blok, tersimpan ${timeLabel}).`
    : `Draf pratinjau terakhir dipulihkan (${items.length} blok).`;

  showValidatorStatus(note, 'warning');
  if (state.currentRoute === 'alat-validator') {
    renderValidatorView();
  } else if (el.statusMessage && el.statusMessage.classList.contains('hidden')) {
    showStatus(`${note} Buka menu "Cek Format Soal" untuk melanjutkan edit.`, 'warning');
  }
}

async function discardValidatorDraft() {
  if (!state.validatorDraft) return;
  if (!confirm('Hapus draf pratinjau yang tersimpan? Kuis aktif tidak akan terpengaruh.')) {
    return;
  }
  state.hasUserMutatedDraft = true;
  await clearValidatorDraft();
  state.validatorDraft = null;
  state.validatorExpandedIds = new Set();
  clearHomeDraftNotice();
  renderValidatorView();
  showValidatorStatus('Draf pratinjau dihapus. Kuis aktif tetap aman.', 'success');
}
