/**
 * Sirkula Shared Frontend Helper
 * Mengelola autentikasi JWT, pemanggilan REST API, ikon SVG inline, dan navbar dinamis.
 */
(function (global) {
  const TOKEN_KEY = 'sirkula_token';
  const USER_KEY = 'sirkula_user';

  const ICONS = {
    recycling: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 19H4.815a1.83 1.83 0 0 1-1.57-.881 1.785 1.785 0 0 1-.004-1.784L7.196 9.5"/><path d="M11 19h8.203a1.83 1.83 0 0 0 1.556-.89 1.784 1.784 0 0 0 0-1.775l-1.226-2.12"/><path d="m14 16-3 3 3 3"/><path d="M8.293 13.596 7.196 9.5 3.1 10.598"/><path d="m9.344 5.811 1.093-1.892A1.83 1.83 0 0 1 11.985 3a1.784 1.784 0 0 1 1.546.888l3.943 6.843"/><path d="m13.378 9.633 4.096 1.098 1.097-4.096"/></svg>',
    plus: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5v14"/></svg>',
    minus: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/></svg>',
    search: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>',
    location: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>',
    calendar: '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/></svg>',
    arrowRight: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>',
    arrowLeft: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg>',
    menu: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="18" y2="18"/></svg>',
    check: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    close: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
    verified: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/><path d="m9 12 2 2 4-4"/></svg>',
    upload: '<svg class="icon-svg icon-svg-lg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/></svg>',
    send: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>',
    box: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
    heart: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>',
    logout: '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/></svg>',
    bell: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
    chat: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg>',
  };

  function getToken() {
    return localStorage.getItem(TOKEN_KEY);
  }

  function getUser() {
    try {
      const raw = localStorage.getItem(USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function setAuth(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  }

  function clearAuth() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }

  async function apiFetch(url, options = {}) {
    const token = getToken();
    const headers = Object.assign({}, options.headers || {});
    const isFormData = options.body instanceof FormData;

    if (!isFormData && !headers['Content-Type'] && options.body) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const res = await fetch(url, Object.assign({}, options, { headers }));
    const data = await res.json().catch(() => ({ success: false, message: 'Respons server tidak valid.' }));

    if (res.status === 401 && token) {
      clearAuth();
    }

    if (!res.ok) {
      const err = new Error(data.message || 'Permintaan gagal diproses.');
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatCondition(cond) {
    if (cond === 'BARU') return 'Baru';
    if (cond === 'LAYAK_PAKAI_90') return 'Layak Pakai 90%';
    if (cond === 'LAYAK_PAKAI_80') return 'Layak Pakai 80%';
    return cond || 'Layak Pakai';
  }

  function formatDate(dateStr) {
    if (!dateStr) return '-';
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return String(dateStr);
    return d.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }

  function getInitials(name) {
    const parts = String(name || 'U').trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return parts[0].slice(0, 2).toUpperCase();
  }

  function getAvatarUrl(user) {
    if (user && user.profile_photo) {
      return user.profile_photo;
    }
    return '/images/default-avatar.svg';
  }

  async function refreshUserProfile() {
    if (!getToken()) return null;
    try {
      const res = await apiFetch('/api/auth/me');
      if (res && res.user) {
        setAuth(getToken(), res.user);
        return res.user;
      }
    } catch (_) {
      return getUser();
    }
    return getUser();
  }

  function renderNavbar(activeKey) {
    const headerEl = document.querySelector('.site-header');
    if (!headerEl) return;

    const user = getUser();
    const navItems = [
      { key: 'home', label: 'Beranda', href: '/index.html' },
      { key: 'dashboard', label: 'Aktivitas Saya', href: '/dashboard.html' },
      { key: 'about', label: 'Tentang', href: '/tentang.html' },
    ];

    const navLinksHtml = navItems
      .map((item) => {
        const cls = item.key === activeKey ? 'nav-link nav-link-active' : 'nav-link';
        return `<a href="${item.href}" class="${cls}">${item.label}</a>`;
      })
      .join('');

    const mobileLinksHtml = navItems
      .map((item) => {
        const cls = item.key === activeKey ? 'mobile-nav-link mobile-nav-link-active' : 'mobile-nav-link';
        return `<a href="${item.href}" class="${cls}">${item.label}</a>`;
      })
      .join('');

    const authSection = user
      ? `
        <a href="/chat.html" class="icon-action-btn" title="Pesan Chat" aria-label="Pesan Chat">
          ${ICONS.chat}
        </a>
        <div class="notif-wrap js-notif-wrap">
          <button type="button" class="icon-action-btn js-notif-toggle" title="Notifikasi" aria-label="Notifikasi" aria-expanded="false">
            ${ICONS.bell}
            <span class="notif-count-dot is-hidden js-notif-badge">0</span>
          </button>
          <div class="notif-dropdown is-hidden js-notif-dropdown">
            <div class="notif-header">
              <span class="text-title-md">Notifikasi</span>
              <button type="button" class="text-label-md js-notif-read-all" style="background:none;border:0;color:var(--color-primary);">Tandai dibaca</button>
            </div>
            <div class="notif-list js-notif-list">
              <p class="text-body-md text-muted" style="padding:14px 16px;">Memuat notifikasi...</p>
            </div>
          </div>
        </div>
        <a href="/dashboard.html#profil" class="user-pill" title="Profil ${escapeHtml(user.name)}">
          <span class="user-avatar-badge">
            <img src="${escapeHtml(getAvatarUrl(user))}" alt="${escapeHtml(user.name)}" class="user-avatar-img">
          </span>
          <span>${escapeHtml(user.name)}</span>
        </a>
        <button type="button" class="btn btn-outline btn-sm js-logout-btn" title="Keluar">
          ${ICONS.logout}
          <span>Keluar</span>
        </button>
      `
      : `
        <a href="/auth.html" class="btn btn-outline btn-sm">Masuk / Daftar</a>
      `;

    headerEl.innerHTML = `
      <div class="container header-inner">
        <a href="/index.html" class="brand-link">
          <span class="brand-mark">${ICONS.recycling}</span>
          <span class="text-headline-md">Sirkula</span>
        </a>
        <nav aria-label="Navigasi utama" class="main-nav">
          ${navLinksHtml}
        </nav>
        <div class="header-actions">
          <a href="/create.html" class="btn btn-primary">
            ${ICONS.plus}
            <span>Buat Postingan</span>
          </a>
          <div class="header-auth-desktop">${authSection}</div>
          <button type="button" class="mobile-menu-btn js-mobile-toggle" aria-label="Buka menu navigasi" aria-expanded="false">
            ${ICONS.menu}
          </button>
        </div>
      </div>
      <div class="mobile-nav-drawer is-hidden js-mobile-drawer">
        ${mobileLinksHtml}
        ${user
          ? `<a href="/chat.html" class="mobile-nav-link">Pesan Chat</a>
             <a href="/dashboard.html#profil" class="mobile-nav-link">Profil Saya</a>
             <button type="button" class="btn btn-outline btn-sm js-logout-btn" style="margin-top:6px;">Keluar (${escapeHtml(user.name)})</button>`
          : `<a href="/auth.html" class="btn btn-outline btn-sm" style="margin-top:6px;">Masuk / Daftar</a>`}
      </div>
    `;

    headerEl.querySelectorAll('.js-logout-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        clearAuth();
        window.location.href = '/index.html';
      });
    });

    const toggleBtn = headerEl.querySelector('.js-mobile-toggle');
    const drawer = headerEl.querySelector('.js-mobile-drawer');
    if (toggleBtn && drawer) {
      toggleBtn.addEventListener('click', () => {
        const isHidden = drawer.classList.toggle('is-hidden');
        toggleBtn.setAttribute('aria-expanded', String(!isHidden));
      });
    }

    if (user) {
      initNotificationsWidget(headerEl);
    }
  }

  let sharedSocket = null;
  let sharedSocketToken = null;

  function getSocket() {
    if (typeof global.io !== 'function') return null;
    const token = getToken();
    if (sharedSocket && sharedSocketToken !== token) {
      sharedSocket.disconnect();
      sharedSocket = null;
    }
    if (!sharedSocket) {
      sharedSocketToken = token;
      sharedSocket = global.io(token ? { auth: { token } } : {});
    }
    return sharedSocket;
  }

  function ensureSocketClient(cb) {
    if (typeof global.io === 'function') {
      cb(getSocket());
      return;
    }
    const existing = document.querySelector('script[data-sirkula-socket="1"]');
    if (existing) {
      existing.addEventListener('load', () => cb(getSocket()));
      return;
    }
    const script = document.createElement('script');
    script.src = '/socket.io/socket.io.js';
    script.setAttribute('data-sirkula-socket', '1');
    script.onload = () => cb(getSocket());
    document.head.appendChild(script);
  }

  async function initNotificationsWidget(headerEl) {
    const toggle = headerEl.querySelector('.js-notif-toggle');
    const dropdown = headerEl.querySelector('.js-notif-dropdown');
    const badge = headerEl.querySelector('.js-notif-badge');
    const listEl = headerEl.querySelector('.js-notif-list');
    const readAllBtn = headerEl.querySelector('.js-notif-read-all');
    if (!toggle || !dropdown || !badge || !listEl) return;

    async function loadNotifications() {
      try {
        const res = await apiFetch('/api/notifications');
        const items = res.data || [];
        const unread = Number(res.unread_count || 0);
        badge.textContent = unread > 99 ? '99+' : String(unread);
        badge.classList.toggle('is-hidden', unread <= 0);

        if (items.length === 0) {
          listEl.innerHTML = '<p class="text-body-md text-muted" style="padding:16px;">Belum ada notifikasi.</p>';
          return;
        }

        listEl.innerHTML = items
          .map((n) => `
            <a href="${escapeHtml(n.link_url || '/dashboard.html')}" class="notif-item ${n.is_read ? '' : 'notif-item-unread'} js-notif-item" data-id="${n.notification_id}">
              <span class="text-label-lg">${escapeHtml(n.title)}</span>
              <span class="text-body-md text-muted">${escapeHtml(n.message)}</span>
              <span class="text-label-md text-muted">${formatDate(n.created_at)}</span>
            </a>
          `)
          .join('');
      } catch (_) {
        // silent if offline
      }
    }

    toggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const hidden = dropdown.classList.toggle('is-hidden');
      toggle.setAttribute('aria-expanded', String(!hidden));
      if (!hidden) loadNotifications();
    });

    document.addEventListener('click', (e) => {
      if (!headerEl.contains(e.target)) {
        dropdown.classList.add('is-hidden');
        toggle.setAttribute('aria-expanded', 'false');
      }
    });

    listEl.addEventListener('click', async (e) => {
      const item = e.target.closest('.js-notif-item');
      if (!item) return;
      const id = item.getAttribute('data-id');
      try {
        await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
      } catch (_) {}
    });

    if (readAllBtn) {
      readAllBtn.addEventListener('click', async () => {
        try {
          await apiFetch('/api/notifications/read-all', { method: 'PATCH' });
          await loadNotifications();
        } catch (_) {}
      });
    }

    loadNotifications();
    ensureSocketClient((socket) => {
      if (!socket) return;
      socket.off('notification:new');
      socket.on('notification:new', () => {
        loadNotifications();
      });
    });
  }

  function requireAuth(redirectBack = true) {
    if (!getToken() || !getUser()) {
      const next = redirectBack ? `?next=${encodeURIComponent(window.location.pathname + window.location.search)}` : '';
      window.location.href = `/auth.html${next}`;
      return false;
    }
    return true;
  }

  global.Sirkula = {
    ICONS,
    getToken,
    getUser,
    setAuth,
    clearAuth,
    apiFetch,
    escapeHtml,
    formatCondition,
    formatDate,
    getInitials,
    getAvatarUrl,
    refreshUserProfile,
    ensureSocketClient,
    renderNavbar,
    requireAuth,
  };
})(window);
