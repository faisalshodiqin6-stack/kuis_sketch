/* =========================================================
   BANK SOAL, MODAL PENGATURAN PENGERJAAN & TIMER KUIS
   ========================================================= */

let quizTimerInterval = null;
let quizPendingLaunch = null;

async function idbGetBank() {
  const db = await openQuizDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CONFIG.IDB_STORE, 'readonly');
    const req = tx.objectStore(CONFIG.IDB_STORE).get(CONFIG.IDB_BANK_KEY);
    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

async function idbPutBank(bankList) {
  const db = await openQuizDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CONFIG.IDB_STORE, 'readwrite');
    tx.objectStore(CONFIG.IDB_STORE).put(bankList, CONFIG.IDB_BANK_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Gagal menyimpan bank soal ke IndexedDB'));
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error || new Error('Transaksi IndexedDB dibatalkan'));
    };
  });
}

async function saveQuizBank(bankList) {
  try {
    await idbPutBank(bankList);
    try {
      localStorage.removeItem(CONFIG.BANK_STORAGE_KEY);
    } catch {
      // Abaikan
    }
    return { backend: 'idb' };
  } catch (err) {
    console.warn('IndexedDB bank gagal disimpan, mencoba localStorage:', err);
  }
  try {
    localStorage.setItem(CONFIG.BANK_STORAGE_KEY, JSON.stringify(bankList));
    return { backend: 'localStorage' };
  } catch {
    return { backend: 'memory' };
  }
}

async function hydrateQuizBank() {
  try {
    const list = await idbGetBank();
    if (Array.isArray(list) && list.length > 0) {
      state.quizBank = list;
      if (state.currentRoute === 'bank-soal') renderBankView();
      return;
    }
  } catch (err) {
    console.warn('Bank soal IndexedDB belum dapat dibaca:', err);
  }
  try {
    const raw = localStorage.getItem(CONFIG.BANK_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        state.quizBank = parsed;
        if (state.currentRoute === 'bank-soal') renderBankView();
      }
    }
  } catch {
    // Abaikan jika rusak
  }
}

async function addQuizToBank(quizObj) {
  const newEntry = {
    id: `quiz_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: quizObj.title || 'Kuis Tanpa Judul',
    isCustom: true,
    createdAt: Date.now(),
    questions: normalizeQuizQuestions(quizObj.questions || [])
  };
  const current = Array.isArray(state.quizBank) ? state.quizBank.slice() : [];
  current.unshift(newEntry);
  state.quizBank = current;
  state.newlyAddedQuizId = newEntry.id;
  const result = await saveQuizBank(current);
  return { entry: newEntry, storage: result };
}

async function deleteQuizFromBank(id) {
  const target = (state.quizBank || []).find((q) => q.id === id);
  if (!target) return;
  const ok = confirm(`Hapus kuis "${target.title}" dari Bank Soal?`);
  if (!ok) return;

  state.quizBank = state.quizBank.filter((q) => q.id !== id);
  if (state.newlyAddedQuizId === id) state.newlyAddedQuizId = '';
  await saveQuizBank(state.quizBank);
  renderBankView();
}

function formatBankDate(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '';
  }
}

function buildBankCardElement(entry, isSample = false) {
  const card = document.createElement('article');
  card.className = 'bank-card';
  if (!isSample && entry.id === state.newlyAddedQuizId) {
    card.classList.add('is-newly-added');
  }
  card.setAttribute('tabindex', '0');
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', `Atur dan mulai kuis ${entry.title}`);

  const topRow = document.createElement('div');
  topRow.className = 'bank-card-top';

  const badges = document.createElement('div');
  badges.className = 'bank-card-badges';

  if (!isSample && entry.id === state.newlyAddedQuizId) {
    const newBadge = document.createElement('span');
    newBadge.className = 'mini-tag tag-mint bank-new-badge';
    newBadge.textContent = '★ Baru Ditambahkan';
    badges.appendChild(newBadge);
  }
  const typeBadge = document.createElement('span');
  typeBadge.className = `mini-tag ${isSample ? 'tag-lavender' : 'tag-yellow'}`;
  typeBadge.textContent = isSample ? 'Contoh Bawaan' : 'Tersimpan';
  badges.appendChild(typeBadge);
  topRow.appendChild(badges);

  if (!isSample) {
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'sketch-btn btn-small btn-pink bank-del-btn';
    delBtn.textContent = 'Hapus';
    delBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      deleteQuizFromBank(entry.id);
    });
    topRow.appendChild(delBtn);
  }

  const titleEl = document.createElement('h3');
  titleEl.className = 'bank-card-title';
  titleEl.textContent = entry.title || 'Kuis Tanpa Judul';

  const questions = Array.isArray(entry.questions) ? entry.questions : [];
  const media = countQuizMedia(questions);
  const metaParts = [`${questions.length} soal`];
  if (media.images > 0) metaParts.push(`${media.images} gambar`);
  if (media.tables > 0) metaParts.push(`${media.tables} tabel`);
  const dateStr = formatBankDate(entry.createdAt);
  if (dateStr) metaParts.push(`Disimpan ${dateStr}`);

  const metaEl = document.createElement('p');
  metaEl.className = 'bank-card-meta';
  metaEl.textContent = metaParts.join(' • ');

  const hintEl = document.createElement('p');
  hintEl.className = 'bank-card-cta';
  hintEl.textContent = 'Klik untuk mengatur waktu & sistem pengerjaan →';

  card.append(topRow, titleEl, metaEl, hintEl);

  const openModal = () => openQuizLaunchModal(entry);
  card.addEventListener('click', openModal);
  card.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openModal();
    }
  });

  return card;
}

function renderBankView() {
  if (!el.bankList) return;
  el.bankList.textContent = '';

  const bank = Array.isArray(state.quizBank) ? state.quizBank : [];
  if (el.bankCountBadge) {
    el.bankCountBadge.textContent = `${bank.length} kuis tersimpan`;
  }

  if (el.bankEmptyMsg) {
    el.bankEmptyMsg.classList.toggle('hidden', bank.length > 0);
  }

  bank.forEach((entry) => {
    el.bankList.appendChild(buildBankCardElement(entry, false));
  });

  // Selalu tampilkan contoh bawaan di paling bawah agar mudah diuji
  const sample = getSampleQuiz();
  sample.id = '__sample__';
  el.bankList.appendChild(buildBankCardElement(sample, true));
}

/* ---------- Modal Pengaturan Sistem Pengerjaan & Waktu ---------- */

function syncLaunchModalRules() {
  if (!el.launchNavModeSelect) return;
  const navMode = el.launchNavModeSelect.value;
  const isFree = navMode === 'free';

  if (el.launchFeedbackGroup) {
    el.launchFeedbackGroup.classList.toggle('hidden', isFree);
  }
  if (el.launchModeRuleNote) {
    el.launchModeRuleNote.textContent = isFree
      ? 'Navigasi Bebas: tombol ⚑ Tandai aktif dan koreksi otomatis dilakukan di akhir (setelah Kumpulkan & Selesai).'
      : 'Navigasi Berurutan: tanpa tombol ⚑ Tandai dan tanpa kembali ke soal sebelumnya. Anda dapat memilih Koreksi Langsung atau Koreksi di Akhir.';
  }
  if (el.launchTimerSelect && el.launchTimerCustomWrap) {
    el.launchTimerCustomWrap.classList.toggle('hidden', el.launchTimerSelect.value !== 'custom');
  }
}

function openQuizLaunchModal(entry) {
  if (!el.quizLaunchModal || !entry) return;
  quizPendingLaunch = entry;

  if (el.launchQuizTitle) el.launchQuizTitle.textContent = entry.title || 'Kuis';
  if (el.launchQuizMeta) {
    const qCount = Array.isArray(entry.questions) ? entry.questions.length : 0;
    el.launchQuizMeta.textContent = `${qCount} soal siap dikerjakan`;
  }
  if (el.launchShuffleToggle) el.launchShuffleToggle.checked = Boolean(el.shuffleToggle && el.shuffleToggle.checked);
  if (el.launchShuffleOptionsToggle) el.launchShuffleOptionsToggle.checked = Boolean(el.shuffleOptionsToggle && el.shuffleOptionsToggle.checked);

  syncLaunchModalRules();
  el.quizLaunchModal.classList.remove('hidden');
  document.body.classList.add('modal-open');
}

function closeQuizLaunchModal() {
  if (!el.quizLaunchModal) return;
  el.quizLaunchModal.classList.add('hidden');
  document.body.classList.remove('modal-open');
  quizPendingLaunch = null;
}

function startQuizFromLaunchModal() {
  if (!quizPendingLaunch) return;
  const chosenQuiz = quizPendingLaunch;

  const navMode = el.launchNavModeSelect ? el.launchNavModeSelect.value : 'free';
  // Aturan wajib: Navigasi Bebas pasti koreksi di akhir; Berurutan boleh langsung / akhir
  const feedbackMode = navMode === 'free'
    ? 'deferred'
    : (el.launchFeedbackModeSelect ? el.launchFeedbackModeSelect.value : 'immediate');

  let timerMinutes = 0;
  if (el.launchTimerSelect) {
    if (el.launchTimerSelect.value === 'custom') {
      const customVal = Number(el.launchTimerCustomInput ? el.launchTimerCustomInput.value : 0);
      timerMinutes = Number.isFinite(customVal) && customVal > 0 ? Math.min(300, Math.round(customVal)) : 0;
    } else {
      timerMinutes = Math.max(0, Number(el.launchTimerSelect.value) || 0);
    }
  }

  const shuffleQuestions = Boolean(el.launchShuffleToggle && el.launchShuffleToggle.checked);
  const shuffleOptions = Boolean(el.launchShuffleOptionsToggle && el.launchShuffleOptionsToggle.checked);

  // Perbarui kuis aktif agar sesuai pilihan
  state.quiz = {
    title: chosenQuiz.title,
    isCustom: Boolean(chosenQuiz.isCustom),
    questions: normalizeQuizQuestions(chosenQuiz.questions || [])
  };
  renderHomeInfo();

  closeQuizLaunchModal();
  startQuiz({
    navMode,
    feedbackMode,
    timerMinutes,
    shuffleQuestions,
    shuffleOptions
  });
}

/* ---------- Pengatur Waktu (Countdown Timer) ---------- */

function formatTimerClock(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(rem).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

function stopQuizTimer() {
  if (quizTimerInterval !== null) {
    clearInterval(quizTimerInterval);
    quizTimerInterval = null;
  }
  state.remainingSeconds = 0;
  if (el.timerBadge) {
    el.timerBadge.classList.add('hidden');
    el.timerBadge.classList.remove('is-warning');
  }
}

function startQuizTimer(minutes) {
  stopQuizTimer();
  const totalSec = Math.max(0, Math.round(Number(minutes || 0) * 60));
  if (totalSec <= 0 || !el.timerBadge) return;

  state.remainingSeconds = totalSec;
  el.timerBadge.classList.remove('hidden');
  el.timerBadge.textContent = `⏱ ${formatTimerClock(state.remainingSeconds)}`;

  quizTimerInterval = setInterval(() => {
    if (state.currentRoute !== 'quiz') {
      stopQuizTimer();
      return;
    }
    state.remainingSeconds -= 1;
    el.timerBadge.textContent = `⏱ ${formatTimerClock(state.remainingSeconds)}`;
    el.timerBadge.classList.toggle('is-warning', state.remainingSeconds <= 60);

    if (state.remainingSeconds <= 0) {
      stopQuizTimer();
      finishQuiz(true);
    }
  }, 1000);
}
