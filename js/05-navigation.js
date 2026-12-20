/* =========================================================
   SISTEM NAVIGASI TERPADU (7 POLA NAVIGASI)
   ========================================================= */
function navigateTo(route, options = {}) {
  const targetRoute = ROUTE_META[route] ? route : 'home';

  // Minta konfirmasi jika pengguna sedang mengerjakan kuis lalu pindah ke halaman lain
  const leavingActiveQuiz =
    state.currentRoute === 'quiz' &&
    targetRoute !== 'quiz' &&
    targetRoute !== 'result' &&
    !options.force;

  if (leavingActiveQuiz) {
    if (!confirm('Keluar dari kuis? Progres saat ini tidak akan disimpan.')) {
      setMegaMenuOpen(false);
      setDrawerOpen(false);
      return;
    }
  }

  // Hentikan timer jika meninggalkan sesi kuis aktif
  if (state.currentRoute === 'quiz' && targetRoute !== 'quiz' && typeof stopQuizTimer === 'function') {
    stopQuizTimer();
  }

  // Jika user memilih menu 'quiz' dari navigasi saat belum ada sesi aktif, arahkan ke Bank Soal
  if (targetRoute === 'quiz' && state.sessionQuestions.length === 0) {
    navigateTo('bank-soal');
    return;
  }

  setMegaMenuOpen(false);
  setDrawerOpen(false);
  state.currentRoute = targetRoute;

  if (targetRoute === 'home' || targetRoute === 'quiz' || targetRoute === 'result') {
    switchView(targetRoute);
  } else if (targetRoute === 'bank-soal') {
    if (typeof renderBankView === 'function') renderBankView();
    switchView('bank');
  } else if (targetRoute === 'masuk') {
    if (typeof renderAuthView === 'function') renderAuthView();
    switchView('auth');
  } else if (targetRoute === 'admin') {
    if (typeof isUserAdmin === 'function' && !isUserAdmin()) {
      navigateTo('masuk');
      return;
    }
    if (typeof loadAdminDashboard === 'function') loadAdminDashboard();
    switchView('admin');
  } else if (targetRoute === 'alat-validator') {
    renderValidatorView();
    switchView('validator');
  } else {
    renderPlaceholderView(targetRoute, options.searchQuery || '');
    switchView('placeholder');
  }

  renderBreadcrumbs(targetRoute);
  updateActiveNavStates(targetRoute);
}

function renderPlaceholderView(route, searchQuery) {
  const meta = ROUTE_META[route];
  el.placeholderPattern.textContent = meta.pattern;
  el.placeholderTitle.textContent = meta.title;

  if (route === 'pencarian' && searchQuery) {
    el.placeholderDesc.textContent = `Kata kunci "${searchQuery}" diterima. Fitur pencarian isi soal belum diaktifkan karena masih tahap kerangka navigasi.`;
  } else {
    el.placeholderDesc.textContent = `${meta.desc} Halaman ini sengaja dibiarkan sebagai placeholder agar struktur navigasi bisa dicoba lebih dulu.`;
  }

  el.placeholderMeta.textContent = `route: "${route}" • status: placeholder (isi nanti)`;
}

function renderBreadcrumbs(route) {
  const meta = ROUTE_META[route] || ROUTE_META.home;
  el.breadcrumbsList.textContent = '';

  meta.breadcrumbs.forEach((crumb, idx) => {
    const li = document.createElement('li');
    li.className = 'breadcrumb-item';

    if (idx > 0) {
      const sep = document.createElement('span');
      sep.className = 'breadcrumb-sep';
      sep.setAttribute('aria-hidden', 'true');
      sep.textContent = '→';
      li.appendChild(sep);
    }

    const isLast = idx === meta.breadcrumbs.length - 1;
    if (isLast) {
      const current = document.createElement('span');
      current.className = 'breadcrumb-current';
      current.setAttribute('aria-current', 'page');
      current.textContent = crumb.label;
      li.appendChild(current);
    } else {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'breadcrumb-link';
      btn.setAttribute('data-route', crumb.route);
      btn.textContent = crumb.label;
      li.appendChild(btn);
    }

    el.breadcrumbsList.appendChild(li);
  });
}

function updateActiveNavStates(route) {
  const isCatalogRoute =
    route.startsWith('katalog-') || route.startsWith('mode-') || route.startsWith('alat-');

  document.querySelectorAll('[data-nav-match]').forEach((node) => {
    const matchKey = node.getAttribute('data-nav-match');
    const isActive =
      matchKey === route ||
      (matchKey === 'home' && route === 'home') ||
      (matchKey === 'quiz' && (route === 'quiz' || route === 'result')) ||
      (matchKey === 'katalog' && isCatalogRoute);

    node.classList.toggle('is-active', isActive);
    if (isActive) {
      node.setAttribute('aria-current', 'page');
    } else {
      node.removeAttribute('aria-current');
    }
  });
}

function setMegaMenuOpen(isOpen) {
  el.megaMenu.classList.toggle('hidden', !isOpen);
  el.megaToggleBtn.setAttribute('aria-expanded', String(isOpen));
}

function setDrawerOpen(isOpen) {
  el.sideNav.classList.toggle('is-open', isOpen);
  el.drawerBackdrop.classList.toggle('hidden', !isOpen);
  document.body.classList.toggle('drawer-open', isOpen);
  el.menuToggleBtn.setAttribute('aria-expanded', String(isOpen));
  if (el.bottomMenuBtn) el.bottomMenuBtn.setAttribute('aria-expanded', String(isOpen));
}
