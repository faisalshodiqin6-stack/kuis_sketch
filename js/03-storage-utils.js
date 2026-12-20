/* =========================================================
   UTILITAS UI, PENYIMPANAN LOKAL & SERVICE WORKER
   ========================================================= */
function switchView(viewName) {
  el.homeView.classList.toggle('hidden', viewName !== 'home');
  el.quizView.classList.toggle('hidden', viewName !== 'quiz');
  el.resultView.classList.toggle('hidden', viewName !== 'result');
  el.placeholderView.classList.toggle('hidden', viewName !== 'placeholder');
  el.validatorView.classList.toggle('hidden', viewName !== 'validator');
  if (el.bankView) el.bankView.classList.toggle('hidden', viewName !== 'bank');
  if (el.authView) el.authView.classList.toggle('hidden', viewName !== 'auth');
  if (el.adminView) el.adminView.classList.toggle('hidden', viewName !== 'admin');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function getSampleQuiz() {
  return { ...SAMPLE_QUIZ, questions: [...SAMPLE_QUIZ.questions] };
}

function renderHomeInfo() {
  el.quizTitle.textContent = state.quiz.title;
  const media = countQuizMedia(state.quiz.questions);
  const passageCount = new Set(
    state.quiz.questions.map((q) => q.passageHtml || q.passage || '').filter(Boolean)
  ).size;
  const parts = [`${state.quiz.questions.length} soal siap dimainkan`];
  if (passageCount > 0) parts.push(`${passageCount} bacaan`);
  if (media.images > 0) parts.push(`${media.images} gambar`);
  if (media.tables > 0) parts.push(`${media.tables} tabel`);
  el.quizMeta.textContent = parts.join(' • ');
  el.resetBtn.classList.toggle('hidden', !state.quiz.isCustom);
}

function showStatus(message, type) {
  el.statusMessage.textContent = message;
  let variant = 'status-error';
  if (type === 'success') variant = 'status-success';
  else if (type === 'warning') variant = 'status-warning';
  el.statusMessage.className = `status-box ${variant}`;
}

function openQuizDb() {
  return new Promise((resolve, reject) => {
    if (typeof window.indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia'));
      return;
    }
    const req = window.indexedDB.open(CONFIG.IDB_NAME, CONFIG.IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(CONFIG.IDB_STORE)) {
        db.createObjectStore(CONFIG.IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Gagal membuka IndexedDB'));
    req.onblocked = () => reject(new Error('IndexedDB sedang diblokir tab lain'));
  });
}

async function idbGetQuiz() {
  const db = await openQuizDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CONFIG.IDB_STORE, 'readonly');
    const req = tx.objectStore(CONFIG.IDB_STORE).get(CONFIG.IDB_KEY);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

async function idbPutQuiz(quizObj) {
  const db = await openQuizDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CONFIG.IDB_STORE, 'readwrite');
    tx.objectStore(CONFIG.IDB_STORE).put(quizObj, CONFIG.IDB_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Gagal menulis ke IndexedDB'));
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error || new Error('Transaksi IndexedDB dibatalkan'));
    };
  });
}

async function idbDeleteQuiz() {
  const db = await openQuizDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CONFIG.IDB_STORE, 'readwrite');
    tx.objectStore(CONFIG.IDB_STORE).delete(CONFIG.IDB_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

async function resetToSample() {
  state.hasUserMutatedQuiz = true;
  try {
    await idbDeleteQuiz();
  } catch {
    // Abaikan jika IndexedDB tidak tersedia
  }
  try {
    localStorage.removeItem(CONFIG.STORAGE_KEY);
  } catch {
    // Abaikan jika localStorage diblokir browser
  }
  state.quiz = getSampleQuiz();
  renderHomeInfo();
  showStatus('Berhasil kembali ke contoh kuis bawaan.', 'success');
}

async function saveQuiz(quizObj) {
  try {
    await idbPutQuiz(quizObj);
    try {
      localStorage.removeItem(CONFIG.STORAGE_KEY);
    } catch {
      // Abaikan
    }
    return { backend: 'idb' };
  } catch (idbErr) {
    console.warn('IndexedDB gagal menyimpan, mencoba localStorage:', idbErr);
  }

  try {
    localStorage.setItem(CONFIG.STORAGE_KEY, JSON.stringify(quizObj));
    return { backend: 'localStorage' };
  } catch {
    return { backend: 'memory' };
  }
}

async function hydrateSavedQuiz() {
  try {
    const fromIdb = await idbGetQuiz();
    if (state.hasUserMutatedQuiz) return;
    if (fromIdb && Array.isArray(fromIdb.questions) && fromIdb.questions.length > 0) {
      state.quiz = {
        ...fromIdb,
        questions: normalizeQuizQuestions(fromIdb.questions)
      };
      renderHomeInfo();
      return;
    }
  } catch (err) {
    console.warn('IndexedDB belum dapat dibaca, memeriksa migrasi localStorage:', err);
  }

  // Migrasi satu kali otomatis dari localStorage (versi v1–v5) ke IndexedDB
  try {
    const legacyRaw = localStorage.getItem(CONFIG.STORAGE_KEY);
    if (!legacyRaw) return;
    const legacyParsed = JSON.parse(legacyRaw);
    if (legacyParsed && Array.isArray(legacyParsed.questions) && legacyParsed.questions.length > 0) {
      const normalized = {
        ...legacyParsed,
        questions: normalizeQuizQuestions(legacyParsed.questions)
      };
      if (!state.hasUserMutatedQuiz) {
        state.quiz = normalized;
        renderHomeInfo();
      }
      try {
        await idbPutQuiz(normalized);
        localStorage.removeItem(CONFIG.STORAGE_KEY);
      } catch {
        // Biarkan data tetap di localStorage bila IndexedDB tidak tersedia
      }
    }
  } catch {
    // Abaikan bila data lama rusak
  }
}

function shuffleArray(array) {
  for (let i = array.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

function registerServiceWorker() {
  const isHttp = location.protocol === 'http:' || location.protocol === 'https:';
  if (!isHttp) return;

  window.addEventListener('load', async () => {
    try {
      const manifestCheck = await fetch('./manifest.json', { method: 'HEAD' });
      if (manifestCheck.ok && !document.querySelector('link[rel="manifest"]')) {
        const link = document.createElement('link');
        link.rel = 'manifest';
        link.href = './manifest.json';
        document.head.appendChild(link);
      }
    } catch {
      // Abaikan saat berjalan sebagai file HTML tunggal
    }

    if ('serviceWorker' in navigator) {
      try {
        const swCheck = await fetch('./sw.js', { method: 'HEAD' });
        if (swCheck.ok) {
          await navigator.serviceWorker.register('./sw.js');
        }
      } catch (err) {
        console.warn('Pendaftaran Service Worker dilewati:', err);
      }
    }
  });
}
