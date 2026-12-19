/* =========================================================
   MANAJEMEN TEMA (LIGHT / DARK MODE)
   ========================================================= */
function getSavedTheme() {
  try {
    const saved = localStorage.getItem(CONFIG.THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Abaikan jika penyimpanan lokal dibatasi browser
  }
  return null;
}

function getInitialTheme() {
  const saved = getSavedTheme();
  if (saved) return saved;
  if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

function applyTheme(theme, persist = true) {
  const isDark = theme === 'dark';
  state.theme = isDark ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', state.theme);

  el.themeToggleBtn.setAttribute('aria-pressed', String(isDark));
  el.themeToggleBtn.setAttribute('aria-label', isDark ? 'Ganti ke mode terang' : 'Ganti ke mode gelap');
  el.themeToggleLabel.textContent = isDark ? 'Terang' : 'Gelap';
  el.themeIconMoon.classList.toggle('hidden', isDark);
  el.themeIconSun.classList.toggle('hidden', !isDark);

  if (el.themeMeta) {
    el.themeMeta.setAttribute('content', CONFIG.THEME_COLORS[state.theme]);
  }

  if (persist) {
    try {
      localStorage.setItem(CONFIG.THEME_STORAGE_KEY, state.theme);
    } catch {
      // Abaikan jika penyimpanan lokal penuh atau diblokir
    }
  }
}
