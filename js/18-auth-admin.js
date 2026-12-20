/* =========================================================
   AUTENTIKASI SUPABASE (Email + Google) & PANEL ADMIN
   ========================================================= */

let supabaseClient = null;
let authTabMode = 'login'; // 'login' | 'register'
let adminProfilesCache = [];

function getSupabaseClient() {
  if (supabaseClient) return supabaseClient;
  if (typeof window.supabase === 'undefined' || !CONFIG.SUPABASE_URL || !CONFIG.SUPABASE_PUBLISHABLE_KEY) {
    return null;
  }
  supabaseClient = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  });
  return supabaseClient;
}

function showAuthStatus(message, type = 'success') {
  if (!el.authStatus) return;
  el.authStatus.textContent = message;
  const variant = type === 'error' ? 'status-error' : (type === 'warning' ? 'status-warning' : 'status-success');
  el.authStatus.className = `status-box ${variant}`;
}

function clearAuthStatus() {
  if (!el.authStatus) return;
  el.authStatus.textContent = '';
  el.authStatus.className = 'status-box hidden';
}

function showAdminStatus(message, type = 'success') {
  if (!el.adminStatus) return;
  el.adminStatus.textContent = message;
  const variant = type === 'error' ? 'status-error' : (type === 'warning' ? 'status-warning' : 'status-success');
  el.adminStatus.className = `status-box ${variant}`;
}

function setAuthTab(mode) {
  authTabMode = mode === 'register' ? 'register' : 'login';
  clearAuthStatus();
  if (el.authTabLogin) el.authTabLogin.classList.toggle('is-active', authTabMode === 'login');
  if (el.authTabRegister) el.authTabRegister.classList.toggle('is-active', authTabMode === 'register');
  if (el.authNameGroup) el.authNameGroup.classList.toggle('hidden', authTabMode !== 'register');
  if (el.authConfirmGroup) el.authConfirmGroup.classList.toggle('hidden', authTabMode !== 'register');
  if (el.authSubmitBtn) {
    el.authSubmitBtn.textContent = authTabMode === 'register' ? 'Daftar Sekarang' : 'Masuk';
  }
}

function isUserAdmin() {
  return Boolean(state.profile && state.profile.role === 'admin');
}

function getDisplayUserName() {
  if (state.profile && state.profile.full_name) return state.profile.full_name;
  if (state.user && state.user.user_metadata && state.user.user_metadata.full_name) {
    return state.user.user_metadata.full_name;
  }
  if (state.user && state.user.email) return state.user.email.split('@')[0];
  return 'Pengguna';
}

function updateAuthUiButtons() {
  const loggedIn = Boolean(state.user);
  const admin = isUserAdmin();

  if (el.headerLoginBtn) {
    if (loggedIn) {
      const shortName = getDisplayUserName().split(' ')[0];
      el.headerLoginBtn.textContent = admin ? `★ ${shortName}` : shortName;
      el.headerLoginBtn.classList.toggle('btn-yellow', admin);
      el.headerLoginBtn.classList.toggle('btn-sky', !admin);
    } else {
      el.headerLoginBtn.textContent = 'Masuk';
      el.headerLoginBtn.classList.remove('btn-yellow');
      el.headerLoginBtn.classList.add('btn-sky');
    }
  }

  if (el.drawerLoginBtn) {
    el.drawerLoginBtn.textContent = loggedIn
      ? `Akun: ${getDisplayUserName()}${admin ? ' (Admin)' : ''}`
      : 'Masuk / Daftar';
  }

  if (el.sideAdminItem) {
    el.sideAdminItem.classList.toggle('hidden', !admin);
  }
}

function renderAuthView() {
  const loggedIn = Boolean(state.user);
  if (el.authFormWrap) el.authFormWrap.classList.toggle('hidden', loggedIn);
  if (el.authProfileWrap) el.authProfileWrap.classList.toggle('hidden', !loggedIn);

  if (loggedIn) {
    const name = getDisplayUserName();
    const email = (state.profile && state.profile.email) || (state.user && state.user.email) || '';
    const admin = isUserAdmin();
    if (el.profileName) el.profileName.textContent = name;
    if (el.profileEmail) el.profileEmail.textContent = email;
    if (el.profileRoleBadge) {
      el.profileRoleBadge.textContent = admin ? 'Admin' : 'Peserta';
      el.profileRoleBadge.className = `mini-tag ${admin ? 'tag-yellow' : 'tag-mint'}`;
    }
    if (el.profileOpenAdminBtn) {
      el.profileOpenAdminBtn.classList.toggle('hidden', !admin);
    }
  } else {
    setAuthTab(authTabMode);
  }
  updateAuthUiButtons();
}

async function loadCurrentProfile() {
  const client = getSupabaseClient();
  if (!client || !state.user) {
    state.profile = null;
    updateAuthUiButtons();
    return null;
  }

  try {
    const { data, error } = await client
      .from('profiles')
      .select('id, email, full_name, avatar_url, provider, role, created_at, last_sign_in_at')
      .eq('id', state.user.id)
      .maybeSingle();

    if (error) {
      console.warn('Gagal memuat profil:', error);
      state.profile = null;
    } else if (data) {
      state.profile = data;
    } else {
      // Fallback bila trigger belum sempat membuat profil (mis. schema belum dijalankan)
      state.profile = {
        id: state.user.id,
        email: state.user.email || '',
        full_name: getDisplayUserName(),
        role: 'user'
      };
    }
  } catch (err) {
    console.warn('Error loadCurrentProfile:', err);
    state.profile = null;
  }

  updateAuthUiButtons();
  if (state.currentRoute === 'masuk') renderAuthView();
  return state.profile;
}

async function initSupabaseAuth() {
  const client = getSupabaseClient();
  if (!client) {
    updateAuthUiButtons();
    return;
  }

  try {
    const { data } = await client.auth.getSession();
    state.user = data && data.session ? data.session.user : null;
    if (state.user) {
      await loadCurrentProfile();
    }
  } catch (err) {
    console.warn('Gagal membaca sesi Supabase:', err);
  }

  client.auth.onAuthStateChange(async (_event, session) => {
    state.user = session ? session.user : null;
    if (state.user) {
      await loadCurrentProfile();
    } else {
      state.profile = null;
      adminProfilesCache = [];
    }
    updateAuthUiButtons();
    if (state.currentRoute === 'masuk') renderAuthView();
    if (state.currentRoute === 'admin') {
      if (isUserAdmin()) loadAdminDashboard();
      else navigateTo('masuk');
    }
  });
}

async function handleAuthFormSubmit(event) {
  event.preventDefault();
  const client = getSupabaseClient();
  if (!client) {
    showAuthStatus('Pustaka Supabase belum termuat. Periksa koneksi internet lalu tekan F5.', 'error');
    return;
  }

  const email = (el.authEmailInput ? el.authEmailInput.value : '').trim();
  const password = el.authPasswordInput ? el.authPasswordInput.value : '';

  if (!email || !email.includes('@')) {
    showAuthStatus('Masukkan alamat email yang valid.', 'error');
    return;
  }
  if (!password || password.length < 6) {
    showAuthStatus('Password minimal 6 karakter.', 'error');
    return;
  }

  if (el.authSubmitBtn) el.authSubmitBtn.disabled = true;
  clearAuthStatus();

  try {
    if (authTabMode === 'register') {
      const fullName = (el.authNameInput ? el.authNameInput.value : '').trim();
      const confirmPw = el.authConfirmInput ? el.authConfirmInput.value : '';
      if (!fullName) {
        showAuthStatus('Masukkan nama lengkap Anda.', 'error');
        return;
      }
      if (password !== confirmPw) {
        showAuthStatus('Konfirmasi password tidak cocok.', 'error');
        return;
      }

      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName }
        }
      });

      if (error) {
        showAuthStatus(error.message || 'Gagal mendaftar.', 'error');
        return;
      }

      if (data && data.session) {
        state.user = data.session.user;
        await loadCurrentProfile();
        showAuthStatus('Akun berhasil dibuat dan Anda sudah masuk!', 'success');
        renderAuthView();
      } else {
        showAuthStatus('Pendaftaran berhasil! Cek email Anda untuk verifikasi lalu masuk.', 'success');
        setAuthTab('login');
      }
    } else {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) {
        showAuthStatus(error.message || 'Email atau password salah.', 'error');
        return;
      }
      state.user = data && data.user ? data.user : null;
      await loadCurrentProfile();
      showAuthStatus(`Selamat datang, ${getDisplayUserName()}!`, 'success');
      renderAuthView();
    }
  } catch (err) {
    showAuthStatus((err && err.message) || 'Terjadi kendala saat autentikasi.', 'error');
  } finally {
    if (el.authSubmitBtn) el.authSubmitBtn.disabled = false;
  }
}

async function handleGoogleLogin() {
  const client = getSupabaseClient();
  if (!client) {
    showAuthStatus('Pustaka Supabase belum termuat. Periksa koneksi internet lalu tekan F5.', 'error');
    return;
  }
  clearAuthStatus();
  try {
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}${window.location.pathname}`
      }
    });
    if (error) {
      showAuthStatus(`Login Google gagal: ${error.message}`, 'error');
    }
  } catch (err) {
    showAuthStatus(`Login Google gagal: ${(err && err.message) || 'Cek konfigurasi Google OAuth di Supabase.'}`, 'error');
  }
}

async function handleLogout() {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.auth.signOut();
    state.user = null;
    state.profile = null;
    adminProfilesCache = [];
    updateAuthUiButtons();
    renderAuthView();
    showAuthStatus('Anda berhasil keluar dari akun.', 'success');
  } catch (err) {
    showAuthStatus(`Gagal keluar: ${(err && err.message) || ''}`, 'error');
  }
}

/* ---------- Panel Admin: Daftar Pengguna, Statistik & Kelola Role ---------- */

function formatAdminDate(isoStr) {
  if (!isoStr) return '-';
  try {
    return new Date(isoStr).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '-';
  }
}

function renderAdminStats(list) {
  const total = list.length;
  const admins = list.filter((p) => p.role === 'admin').length;
  const googleCount = list.filter((p) => String(p.provider || '').toLowerCase() === 'google').length;
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const recent = list.filter((p) => p.created_at && new Date(p.created_at).getTime() >= weekAgo).length;

  if (el.adminStatTotal) el.adminStatTotal.textContent = String(total);
  if (el.adminStatAdmins) el.adminStatAdmins.textContent = String(admins);
  if (el.adminStatGoogle) el.adminStatGoogle.textContent = String(googleCount);
  if (el.adminStatRecent) el.adminStatRecent.textContent = String(recent);
}

function renderAdminUsersList() {
  if (!el.adminUsersList) return;
  const query = (el.adminSearchInput ? el.adminSearchInput.value : '').trim().toLowerCase();
  const filtered = adminProfilesCache.filter((p) => {
    if (!query) return true;
    return (
      String(p.full_name || '').toLowerCase().includes(query) ||
      String(p.email || '').toLowerCase().includes(query) ||
      String(p.role || '').toLowerCase().includes(query)
    );
  });

  el.adminUsersList.textContent = '';
  if (filtered.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'bank-empty-msg';
    empty.textContent = query ? `Tidak ada pengguna yang cocok dengan "${query}".` : 'Belum ada pengguna terdaftar.';
    el.adminUsersList.appendChild(empty);
    return;
  }

  const selfId = state.user ? state.user.id : '';
  filtered.forEach((p) => {
    const row = document.createElement('article');
    row.className = 'admin-user-card';

    const info = document.createElement('div');
    info.className = 'admin-user-info';

    const nameRow = document.createElement('div');
    nameRow.className = 'admin-user-name-row';
    const nameEl = document.createElement('strong');
    nameEl.textContent = p.full_name || '(Tanpa nama)';
    const roleTag = document.createElement('span');
    roleTag.className = `mini-tag ${p.role === 'admin' ? 'tag-yellow' : 'tag-mint'}`;
    roleTag.textContent = p.role === 'admin' ? 'Admin' : 'User';
    const provTag = document.createElement('span');
    provTag.className = 'mini-tag tag-sky';
    provTag.textContent = String(p.provider || 'email').toLowerCase() === 'google' ? 'Google' : 'Email';
    nameRow.append(nameEl, roleTag, provTag);

    const emailEl = document.createElement('p');
    emailEl.className = 'bank-card-meta';
    emailEl.textContent = p.email || '-';

    const dateEl = document.createElement('p');
    dateEl.className = 'bank-card-meta';
    dateEl.textContent = `Daftar: ${formatAdminDate(p.created_at)}`;

    info.append(nameRow, emailEl, dateEl);

    const actionBtn = document.createElement('button');
    actionBtn.type = 'button';
    const isSelf = p.id === selfId;
    const willPromote = p.role !== 'admin';
    actionBtn.className = `sketch-btn btn-small ${willPromote ? 'btn-yellow' : 'btn-pink'}`;
    actionBtn.textContent = isSelf ? 'Akun Anda' : (willPromote ? 'Jadikan Admin' : 'Turunkan ke User');
    actionBtn.disabled = isSelf;
    if (!isSelf) {
      actionBtn.addEventListener('click', () => updateUserRole(p, willPromote ? 'admin' : 'user'));
    }

    row.append(info, actionBtn);
    el.adminUsersList.appendChild(row);
  });
}

async function updateUserRole(profile, nextRole) {
  const client = getSupabaseClient();
  if (!client || !isUserAdmin()) return;
  const label = nextRole === 'admin' ? 'Admin' : 'User';
  const ok = confirm(`Ubah role "${profile.full_name || profile.email}" menjadi ${label}?`);
  if (!ok) return;

  try {
    const { error } = await client
      .from('profiles')
      .update({ role: nextRole })
      .eq('id', profile.id);
    if (error) {
      showAdminStatus(`Gagal mengubah role: ${error.message}`, 'error');
      return;
    }
    showAdminStatus(`Role "${profile.email}" berhasil diubah menjadi ${label}.`, 'success');
    await loadAdminDashboard();
  } catch (err) {
    showAdminStatus(`Gagal mengubah role: ${(err && err.message) || ''}`, 'error');
  }
}

async function loadAdminDashboard() {
  if (!isUserAdmin()) {
    showAdminStatus('Akses ditolak. Halaman ini khusus untuk Admin.', 'error');
    return;
  }
  const client = getSupabaseClient();
  if (!client) {
    showAdminStatus('Pustaka Supabase belum termuat.', 'error');
    return;
  }

  showAdminStatus('Memuat daftar pengguna...', 'success');
  try {
    const { data, error } = await client
      .from('profiles')
      .select('id, email, full_name, avatar_url, provider, role, created_at, last_sign_in_at')
      .order('created_at', { ascending: false });

    if (error) {
      showAdminStatus(`Gagal memuat daftar pengguna: ${error.message}`, 'error');
      return;
    }

    adminProfilesCache = Array.isArray(data) ? data : [];
    renderAdminStats(adminProfilesCache);
    renderAdminUsersList();
    if (el.adminStatus) el.adminStatus.className = 'status-box hidden';
  } catch (err) {
    showAdminStatus(`Gagal memuat daftar pengguna: ${(err && err.message) || ''}`, 'error');
  }
}
