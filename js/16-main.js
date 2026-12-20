function setupEvents() {
  // Tombol ganti tema terang / gelap
  el.themeToggleBtn.addEventListener('click', () => {
    const nextTheme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme(nextTheme, true);
  });

  // Ikuti perubahan tema perangkat jika pengguna belum pernah menyimpan pilihan manual
  if (window.matchMedia) {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleSystemThemeChange = (event) => {
      if (!getSavedTheme()) {
        applyTheme(event.matches ? 'dark' : 'light', false);
      }
    };
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleSystemThemeChange);
    } else if (typeof mediaQuery.addListener === 'function') {
      mediaQuery.addListener(handleSystemThemeChange);
    }
  }

  // Delegasi klik untuk semua tombol/tautan navigasi yang memakai atribut data-route
  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-route]');
    if (trigger) {
      const targetRoute = trigger.getAttribute('data-route');
      if (targetRoute) {
        navigateTo(targetRoute);
      }
    }

    // Tutup Mega Menu jika klik terjadi di luar tombol maupun panel Mega Menu
    const clickedInsideMega =
      el.megaMenu.contains(event.target) || el.megaToggleBtn.contains(event.target);
    if (!clickedInsideMega && !el.megaMenu.classList.contains('hidden')) {
      setMegaMenuOpen(false);
    }
  });

  // Toggle Mega Menu (Dropdown)
  el.megaToggleBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    const isHidden = el.megaMenu.classList.contains('hidden');
    setMegaMenuOpen(isHidden);
  });

  // Toggle Drawer Mobile (Hamburger & Bottom Bar)
  el.menuToggleBtn.addEventListener('click', () => {
    const willOpen = !el.sideNav.classList.contains('is-open');
    setDrawerOpen(willOpen);
  });

  if (el.bottomMenuBtn) {
    el.bottomMenuBtn.addEventListener('click', () => {
      const willOpen = !el.sideNav.classList.contains('is-open');
      setDrawerOpen(willOpen);
    });
  }

  el.sideNavCloseBtn.addEventListener('click', () => setDrawerOpen(false));
  el.drawerBackdrop.addEventListener('click', () => setDrawerOpen(false));

  // Klik gambar di luar tombol opsi aktif untuk membuka pratinjau lightbox
  document.addEventListener('click', (event) => {
    const imgEl = event.target.closest('.quiz-media-img');
    if (!imgEl || el.imgLightbox.contains(imgEl)) return;
    if (imgEl.closest('.option-btn')) return;
    openImageLightbox(imgEl.getAttribute('src'), imgEl.getAttribute('alt') || 'Gambar soal', imgEl);
  });

  // Dukungan keyboard (Enter/Space) untuk memperbesar gambar & focus trap lightbox
  document.addEventListener('keydown', (event) => {
    if (!el.imgLightbox.classList.contains('hidden')) {
      if (event.key === 'Escape') {
        closeImageLightbox();
        return;
      }
      if (event.key === 'Tab') {
        trapLightboxFocus(event);
        return;
      }
      return;
    }

    if ((event.key === 'Enter' || event.key === ' ') && document.activeElement) {
      const active = document.activeElement;
      if (active.classList && active.classList.contains('quiz-media-img') && !active.closest('.option-btn')) {
        event.preventDefault();
        openImageLightbox(active.getAttribute('src'), active.getAttribute('alt') || 'Gambar soal', active);
        return;
      }
    }

    if (event.key === 'Escape') {
      setMegaMenuOpen(false);
      setDrawerOpen(false);
    }
  });

  // Tutup lightbox melalui tombol atau backdrop
  el.imgLightboxClose.addEventListener('click', closeImageLightbox);
  el.imgLightboxBackdrop.addEventListener('click', closeImageLightbox);

  // Saat layar diperlebar ke desktop, tutup state drawer mobile
  window.addEventListener('resize', () => {
    if (window.innerWidth >= 960) {
      setDrawerOpen(false);
    }
  });

  // Form pencarian (Sticky Nav desktop & Drawer mobile) -> mengarah ke placeholder pencarian
  const handleSearchSubmit = (event, inputEl) => {
    event.preventDefault();
    const query = inputEl.value.trim();
    navigateTo('pencarian', { searchQuery: query });
    inputEl.blur();
  };
  el.navSearchForm.addEventListener('submit', (event) => handleSearchSubmit(event, el.navSearchInput));
  el.drawerSearchForm.addEventListener('submit', (event) => handleSearchSubmit(event, el.drawerSearchInput));

  // Tombol kembali di tampilan placeholder
  el.placeholderHomeBtn.addEventListener('click', () => navigateTo('home'));
  el.placeholderQuizBtn.addEventListener('click', () => startQuiz());

  // Pilih file via tombol
  el.docxInput.addEventListener('change', (event) => {
    const file = event.target.files[0];
    if (file) {
      handleDocxFile(file);
    }
    el.docxInput.value = '';
  });

  // Drag & drop file DOCX
  ['dragenter', 'dragover'].forEach((evtName) => {
    el.dropzone.addEventListener(evtName, (event) => {
      event.preventDefault();
      el.dropzone.classList.add('drag-over');
    });
  });

  ['dragleave', 'drop'].forEach((evtName) => {
    el.dropzone.addEventListener(evtName, (event) => {
      event.preventDefault();
      el.dropzone.classList.remove('drag-over');
    });
  });

  el.dropzone.addEventListener('drop', (event) => {
    const file = event.dataTransfer.files[0];
    if (file) {
      handleDocxFile(file);
    }
  });

  // Salin contoh format soal
  el.copySampleBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(el.sampleFormatText.textContent);
      showStatus('Contoh format disalin! Tempel ke Microsoft Word / Google Docs lalu simpan sebagai .docx.', 'success');
    } catch {
      showStatus('Browser membatasi salin otomatis. Silakan blok dan salin teks contoh secara manual.', 'error');
    }
  });

  // Sinkronkan aturan mode di Beranda: Navigasi Bebas pasti Koreksi di Akhir
  const syncHomeModeSelects = () => {
    if (!el.navModeSelect || !el.feedbackModeSelect) return;
    const isFree = el.navModeSelect.value === 'free';
    if (isFree) {
      el.feedbackModeSelect.value = 'deferred';
      el.feedbackModeSelect.disabled = true;
    } else {
      el.feedbackModeSelect.disabled = false;
    }
  };
  if (el.navModeSelect) {
    el.navModeSelect.addEventListener('change', syncHomeModeSelects);
    syncHomeModeSelects();
  }

  // Tombol menuju Bank Soal dari Validator & dari Bank Soal ke Impor
  if (el.validatorGoBankBtn) {
    el.validatorGoBankBtn.addEventListener('click', () => {
      el.validatorGoBankBtn.classList.add('hidden');
      navigateTo('bank-soal');
    });
  }
  if (el.bankImportBtn) {
    el.bankImportBtn.addEventListener('click', () => navigateTo('home'));
  }

  // Modal pengaturan sistem pengerjaan & waktu sebelum kuis dimulai dari Bank Soal
  if (el.quizLaunchClose) el.quizLaunchClose.addEventListener('click', closeQuizLaunchModal);
  if (el.quizLaunchBackdrop) el.quizLaunchBackdrop.addEventListener('click', closeQuizLaunchModal);
  if (el.launchCancelBtn) el.launchCancelBtn.addEventListener('click', closeQuizLaunchModal);
  if (el.launchNavModeSelect) el.launchNavModeSelect.addEventListener('change', syncLaunchModalRules);
  if (el.launchTimerSelect) el.launchTimerSelect.addEventListener('change', syncLaunchModalRules);
  if (el.launchStartBtn) el.launchStartBtn.addEventListener('click', startQuizFromLaunchModal);

  // Tombol aksi kuis utama
  el.startBtn.addEventListener('click', () => {
    if (typeof openQuizLaunchModal === 'function') {
      openQuizLaunchModal({ ...state.quiz, id: '__active__' });
    } else {
      startQuiz();
    }
  });
  el.resetBtn.addEventListener('click', resetToSample);
  if (el.flagBtn) el.flagBtn.addEventListener('click', toggleFlagCurrentQuestion);
  if (el.prevBtn) el.prevBtn.addEventListener('click', goPrevQuestion);
  if (el.checkAnswerBtn) el.checkAnswerBtn.addEventListener('click', checkCurrentAnswer);
  el.nextBtn.addEventListener('click', goNextQuestion);
  if (el.finishQuizBtn) el.finishQuizBtn.addEventListener('click', finishQuiz);
  el.quitBtn.addEventListener('click', () => navigateTo('home'));
  el.retryBtn.addEventListener('click', startQuiz);
  el.homeBtn.addEventListener('click', () => navigateTo('home', { force: true }));

  // Tombol instal PWA jika browser memunculkan prompt instalasi
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    state.deferredInstallPrompt = event;
    el.installBtn.classList.remove('hidden');
  });

  el.installBtn.addEventListener('click', async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    await state.deferredInstallPrompt.userChoice;
    state.deferredInstallPrompt = null;
    el.installBtn.classList.add('hidden');
  });

  // Unggah / drag & drop DOCX langsung dari halaman validator
  el.validatorDocxInput.addEventListener('change', (event) => {
    const file = event.target.files[0];
    if (file) {
      handleDocxFile(file, 'validator');
    }
    el.validatorDocxInput.value = '';
  });

  ['dragenter', 'dragover'].forEach((evtName) => {
    el.validatorDropzone.addEventListener(evtName, (event) => {
      event.preventDefault();
      el.validatorDropzone.classList.add('drag-over');
    });
  });

  ['dragleave', 'drop'].forEach((evtName) => {
    el.validatorDropzone.addEventListener(evtName, (event) => {
      event.preventDefault();
      el.validatorDropzone.classList.remove('drag-over');
    });
  });

  el.validatorDropzone.addEventListener('drop', (event) => {
    const file = event.dataTransfer.files[0];
    if (file) {
      handleDocxFile(file, 'validator');
    }
  });

  el.validatorLoadActiveBtn.addEventListener('click', loadActiveQuizIntoValidator);

  el.validatorTitleInput.addEventListener('input', () => {
    if (state.validatorDraft) {
      state.validatorDraft.title = el.validatorTitleInput.value;
      scheduleSaveValidatorDraft();
    }
  });

  el.validatorFilterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.validatorFilter = btn.getAttribute('data-validator-filter') || 'all';
      updateValidatorSummary();
      renderValidatorList();
      saveValidatorDraftNow();
    });
  });

  el.validatorHomeBtn.addEventListener('click', () => navigateTo('home'));
  el.validatorDownloadDocxBtn.addEventListener('click', downloadValidatorDraftAsDocx);
  el.validatorDiscardBtn.addEventListener('click', discardValidatorDraft);
  el.validatorSaveStartBtn.addEventListener('click', commitValidatorDraftAndStart);

  // Auth (Masuk / Daftar) & Panel Admin
  if (el.authTabLogin) el.authTabLogin.addEventListener('click', () => setAuthTab('login'));
  if (el.authTabRegister) el.authTabRegister.addEventListener('click', () => setAuthTab('register'));
  if (el.authForm) el.authForm.addEventListener('submit', handleAuthFormSubmit);
  if (el.authGoogleBtn) el.authGoogleBtn.addEventListener('click', handleGoogleLogin);
  if (el.profileLogoutBtn) el.profileLogoutBtn.addEventListener('click', handleLogout);
  if (el.profileOpenAdminBtn) el.profileOpenAdminBtn.addEventListener('click', () => navigateTo('admin'));
  if (el.adminRefreshBtn) el.adminRefreshBtn.addEventListener('click', loadAdminDashboard);
  if (el.adminSearchInput) el.adminSearchInput.addEventListener('input', renderAdminUsersList);

  window.addEventListener('pagehide', () => {
    if (validatorSaveTimer !== null && state.validatorDraft) {
      saveValidatorDraftNow();
    }
  });
}

/* =========================================================
   INISIALISASI & EVENT LISTENER
   ========================================================= */
applyTheme(state.theme, false);
renderHomeInfo();
navigateTo('home', { force: true });
registerServiceWorker();
setupEvents();
hydrateSavedQuiz();
hydrateQuizBank();
hydrateValidatorDraft();
if (typeof initSupabaseAuth === 'function') {
  initSupabaseAuth();
}
