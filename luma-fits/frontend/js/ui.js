// frontend/js/ui.js

// --- PWA: register service worker for installability ---
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js')
      .then((reg) => console.log('[PWA] Service worker registered:', reg.scope))
      .catch((err) => console.error('[PWA] Service worker registration FAILED:', err));
  });
}

var deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
});
window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  const btn = document.getElementById('installAppBtn');
  if (btn) btn.style.display = 'none';
});

function isRunningStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

async function triggerInstall() {
  if (deferredInstallPrompt) {
    // Chrome/Edge/Android: real native prompt is available — use it.
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    return;
  }
  // No native prompt available yet (common on a fresh visit — Chrome sometimes
  // waits for more engagement before offering it automatically) or on a
  // browser that doesn't support one at all (iOS Safari, Firefox). Show
  // platform-appropriate manual steps instead, so the button always works.
  showManualInstallInstructions();
}

function detectPlatform() {
  const ua = window.navigator.userAgent;
  if (/iPad|iPhone|iPod/.test(ua) && !window.MSStream) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'desktop';
}

function showManualInstallInstructions() {
  const platform = detectPlatform();
  const steps = {
    ios: `Tap the <strong>Share</strong> button
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:-3px; margin:0 2px;"><path d="M12 3v13M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>
      in Safari, then choose <strong>"Add to Home Screen"</strong>.`,
    android: `Tap the <strong>⋮ menu</strong> (top right of Chrome), then choose <strong>"Install app"</strong> or <strong>"Add to Home screen"</strong>. If you don't see that option yet, browse the site a little more and check again — Chrome sometimes needs a moment before offering it.`,
    desktop: `Look for an <strong>install icon</strong> in your browser's address bar (usually on the right side), or open the browser menu and choose <strong>"Install Luma Fits"</strong> / <strong>"Add to Home screen"</strong>.`,
  };

  const el = document.createElement('div');
  el.className = 'modal-backdrop';
  el.onclick = (e) => { if (e.target === el) el.remove(); };
  el.innerHTML = `
    <div class="modal" style="max-width:340px; text-align:center;">
      <h3 style="margin-bottom:14px;">Install Luma Fits</h3>
      <p style="font-size:13px; color:var(--text-muted); line-height:1.6; margin-bottom:16px;">
        ${steps[platform]}
      </p>
      <button class="btn btn-gold btn-full" onclick="this.closest('.modal-backdrop').remove()">Got it</button>
    </div>`;
  document.body.appendChild(el);
}

function showInstallButtonIfNeeded() {
  const btn = document.getElementById('installAppBtn');
  if (!btn) return;
  if (isRunningStandalone()) { btn.style.display = 'none'; return; }
  btn.style.display = 'flex';
}

function toast(message, type = 'success') {
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'error' : ''}`;
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

function formatCurrency(amount) {
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(amount || 0);
}

function formatDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function initials(name = '') {
  return name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase() || 'U';
}

// --- Dark mode ---
function initTheme() {
  const saved = localStorage.getItem('luma-theme') || 'light';
  document.documentElement.setAttribute('data-theme', saved);
}
function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme');
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('luma-theme', next);
}

// --- Sidebar nav definition, filtered by role ---
var NAV_ITEMS = [
  { href: 'dashboard.html', label: 'Dashboard', roles: ['super_admin', 'manager', 'accountant', 'salesperson'], icon: 'grid' },
  { href: 'sales.html', label: 'Sales / POS', roles: ['super_admin', 'manager', 'salesperson'], icon: 'cart' },
  { href: 'sales-history.html', label: 'Sales History', roles: ['super_admin', 'manager', 'accountant', 'salesperson'], icon: 'receipt' },
  { href: 'inventory.html', label: 'Inventory', roles: ['super_admin', 'manager'], icon: 'box' },
  { href: 'customers.html', label: 'Customers', roles: ['super_admin', 'manager', 'salesperson'], icon: 'users' },
  { href: 'commissions.html', label: 'My Commission', roles: ['salesperson'], icon: 'coin' },
  { href: 'withdrawals.html', label: 'Withdrawals', roles: ['super_admin', 'accountant'], icon: 'send' },
  { href: 'expenses.html', label: 'Expenses', roles: ['super_admin', 'manager', 'accountant'], icon: 'receipt' },
  { href: 'reports.html', label: 'Reports', roles: ['super_admin', 'manager', 'accountant'], icon: 'chart' },
  { href: 'staff.html', label: 'Staff', roles: ['super_admin', 'manager'], icon: 'badge' },
  { href: 'settings.html', label: 'Settings', roles: ['super_admin', 'accountant', 'manager'], icon: 'settings' },
  { href: 'owner.html', label: '2027 Control Centre', ownerOnly: true, icon: 'private' },
  { href: 'school.html', label: 'School & Programming', ownerOnly: true, icon: 'badge' },
  { href: 'trading.html', label: 'Trading Journal', ownerOnly: true, icon: 'chart' },
  { href: 'owner-reports.html', label: 'Personal Analytics', ownerOnly: true, icon: 'chart' },
  { href: 'goals.html', label: '2027 Goals & Milestones', ownerOnly: true, icon: 'badge' },
];

var ICONS = {
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
  cart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/></svg>',
  box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  coin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 7v10M9 9.5c0-1 1-1.8 3-1.8s3 .9 3 1.8-1 1.5-3 1.9-3 1-3 2 1 1.9 3 1.9 3-.8 3-1.9"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/></svg>',
  receipt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 2h16v20l-3-2-3 2-3-2-3 2-3-2-1 2z"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-4"/></svg>',
  badge: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="5"/><path d="M6.5 12.5L4 22l8-3 8 3-2.5-9.5"/></svg>',
  private: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15" r="1"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
};

function renderSidebar(activeHref, role, isOwner = false) {
  const items = NAV_ITEMS.filter((i) => i.ownerOnly ? isOwner : i.roles.includes(role));
  const grouped = items.map((i) => `
    <a class="nav-item ${i.href === activeHref ? 'active' : ''}" href="${i.href}">
      ${ICONS[i.icon]}<span>${i.label}</span>
    </a>`).join('');

  return `
    <div class="sidebar-overlay" id="sidebarOverlay" onclick="closeSidebar()"></div>
    <aside class="sidebar" id="sidebar">
      <div class="brand">
        <div class="brand-text"><span class="dot">◆</span> Luma Fits<small>Boutique OS</small></div>
        <button class="sidebar-close" onclick="closeSidebar()" aria-label="Close menu">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 6L6 18M6 6l12 12"/></svg>
        </button>
      </div>
      <div class="nav-group">${grouped}</div>
      <div class="sidebar-footer">
        <hr class="seam" style="margin:0 0 14px;">
        <a class="nav-item" href="#" onclick="handleLogout(event)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>
          <span>Log out</span>
        </a>
      </div>
    </aside>`;
}

function openSidebar() {
  document.getElementById('sidebar').classList.add('open');
  document.getElementById('sidebarOverlay').classList.add('open');
}
function closeSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarOverlay').classList.remove('open');
}
function toggleSidebar() {
  const isOpen = document.getElementById('sidebar').classList.contains('open');
  if (isOpen) closeSidebar(); else openSidebar();
}

function renderTopbar(user) {
  return `
    <header class="topbar">
      <div style="display:flex; align-items:center; gap:14px;">
        <button class="icon-btn mobile-toggle" onclick="toggleSidebar()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18M3 12h18M3 18h18"/></svg>
        </button>
        <div class="search">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.3-4.3"/></svg>
          <input placeholder="Search products, customers, receipts…" id="globalSearch">
        </div>
      </div>
      <div class="topbar-actions">
        <button class="btn btn-gold btn-sm" id="installAppBtn" onclick="triggerInstall()" style="gap:6px;">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>
          Install App
        </button>
        <button class="icon-btn" onclick="toggleTheme()" title="Toggle dark mode">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>
        </button>
        <button class="icon-btn" id="notifBellBtn" title="Notifications" onclick="window.location.href='notifications.html'">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>
          <span class="badge-dot" id="notifDot" style="display:none;"></span>
        </button>
        <div class="avatar">${initials(user.fullName)}</div>
      </div>
    </header>`;
}

// --- Auth guard: run at top of every protected page ---
var CURRENT_USER = null;

function guardPage(activeHref, callback) {
  initTheme();
  fbAuth.onAuthStateChanged(async (fbUser) => {
    if (!fbUser) {
      window.location.href = 'index.html';
      return;
    }
    try {
      const profile = await api.get('/auth/me');
      CURRENT_USER = profile;
      if (['owner.html', 'finance.html', 'habits.html', 'school.html', 'trading.html', 'owner-reports.html', 'goals.html'].includes(activeHref) && profile.isOwner !== true) {
        window.location.replace('dashboard.html');
        return;
      }
      document.getElementById('sidebarSlot').innerHTML = renderSidebar(activeHref, profile.role, profile.isOwner === true);
      document.getElementById('topbarSlot').innerHTML = renderTopbar(profile);
      showInstallButtonIfNeeded();

      if (profile.mustChangePassword) {
        showForcedPasswordChange();
        return; // block the rest of the page until password is changed
      }

      updateNotifBadge();
      if (callback) callback(profile);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

async function updateNotifBadge() {
  try {
    const list = await api.get('/notifications');
    const hasUnread = list.some((n) => !n.read);
    const dot = document.getElementById('notifDot');
    const bell = document.getElementById('notifBellBtn');
    if (dot) dot.style.display = hasUnread ? 'block' : 'none';
    if (bell) bell.classList.toggle('has-notif', hasUnread);
  } catch (err) { /* non-fatal */ }
}

function showForcedPasswordChange() {
  const el = document.createElement('div');
  el.className = 'modal-backdrop';
  el.style.zIndex = '500';
  el.innerHTML = `
    <div class="modal">
      <h3 style="margin-bottom:6px;">Set a new password</h3>
      <p style="font-size:13px; color:var(--text-muted); margin-bottom:18px;">
        You're signing in with a temporary password. Please set your own before continuing.
      </p>
      <div id="fpcAlert"></div>
      <form id="forcedPasswordForm">
        <div class="field"><label>New password</label><input type="password" id="fpc_new" minlength="8" maxlength="128" required></div>
        <div class="field"><label>Confirm new password</label><input type="password" id="fpc_confirm" minlength="8" maxlength="128" required></div>
        <button type="submit" class="btn btn-gold btn-full" id="fpcSubmitBtn">Set Password &amp; Continue</button>
      </form>
    </div>`;
  document.body.appendChild(el);

  document.getElementById('forcedPasswordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const newPass = document.getElementById('fpc_new').value;
    const confirmPass = document.getElementById('fpc_confirm').value;
    const alertBox = document.getElementById('fpcAlert');
    alertBox.innerHTML = '';

    if (newPass !== confirmPass) {
      alertBox.innerHTML = `<div style="color:var(--danger); font-size:12.5px; margin-bottom:12px;">Passwords do not match.</div>`;
      return;
    }
    const btn = document.getElementById('fpcSubmitBtn');
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
      if (newPass.length < 8 || newPass.length > 128) {
        throw new Error('Password must be between 8 and 128 characters.');
      }
      await api.patch('/auth/complete-password-change', { password: newPass });
      el.remove();
      toast('Password updated');
      window.location.reload();
    } catch (err) {
      alertBox.innerHTML = `<div style="color:var(--danger); font-size:12.5px; margin-bottom:12px;">${err.message.includes('recent') ? 'For security, please log out and log back in, then try again.' : err.message}</div>`;
      btn.disabled = false; btn.textContent = 'Set Password & Continue';
    }
  });
}

function handleLogout(e) {
  e.preventDefault();
  fbAuth.signOut().then(() => { window.location.href = 'index.html'; });
}
