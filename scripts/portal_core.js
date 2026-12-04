// ============================================================================
// PORTAL CORE: Shared Data Stores, Role Guards, Audit Logger & Confirm Modal
// ============================================================================
window.CATEGORIES_DB = window.CATEGORIES_DB || [];  
const ORGANIZATIONS = [
  {
    orgId: 'ORG-LRN',
    name: 'LRN Main Building Library',
    siteCode: 'LRN-HQ',
    visibility: 'public',
    inviteCode: '',
    libAdminId: 'EMP-1002'
  },
  {
    orgId: 'ORG-TC',
    name: 'Tech Center Engineering Library',
    siteCode: 'TC-BLDG2',
    visibility: 'private',
    inviteCode: 'PRIV-TC-99',
    libAdminId: 'EMP-1005'
  },
  {
    orgId: 'ORG-FD',
    name: 'Finance & Operations Resource Hub',
    siteCode: 'FD-NORTH',
    visibility: 'public',
    inviteCode: '',
    libAdminId: 'EMP-1006'
  }
];

const USERS_DB = [
  {
    id: 'EMP-1001',
    fullName: 'Cruz, Marco',
    username: 'marco_itadmin',
    email: 'marco.cruz@company.com',
    role: 'it_admin',
    primaryOrgId: 'ORG-LRN',
    memberships: [
      { orgId: 'ORG-LRN', status: 'Active' },
      { orgId: 'ORG-TC', status: 'Active' },
      { orgId: 'ORG-FD', status: 'Active' }
    ]
  },
  {
    id: 'EMP-1002',
    fullName: 'Reyes, Sophia',
    username: 'sophia_libadmin',
    email: 'sophia.reyes@company.com',
    role: 'library_admin',
    primaryOrgId: 'ORG-LRN',
    memberships: [{ orgId: 'ORG-LRN', status: 'Active' }]
  },
  {
    id: 'EMP-1005',
    fullName: 'Tan, Adrian',
    username: 'adrian_tcadmin',
    email: 'adrian.tan@company.com',
    role: 'library_admin',
    primaryOrgId: 'ORG-TC',
    memberships: [{ orgId: 'ORG-TC', status: 'Active' }]
  },
  {
    id: 'EMP-1006',
    fullName: 'Lim, Clarissa',
    username: 'clarissa_fdadmin',
    email: 'clarissa.lim@company.com',
    role: 'library_admin',
    primaryOrgId: 'ORG-FD',
    memberships: [{ orgId: 'ORG-FD', status: 'Active' }]
  },
  {
    id: 'EMP-1003',
    fullName: 'Mendoza, Sofia',
    username: 'sofia_member',
    email: 'sofia.mendoza@company.com',
    role: 'member',
    primaryOrgId: 'ORG-LRN',
    memberships: [
      { orgId: 'ORG-LRN', status: 'Active' },
      { orgId: 'ORG-FD', status: 'Active' }
    ]
  },
  {
    id: 'EMP-1004',
    fullName: 'Gomez, Patricia',
    username: 'patricia_member',
    email: 'patricia.gomez@company.com',
    role: 'member',
    primaryOrgId: 'ORG-TC',
    memberships: [
      { orgId: 'ORG-TC', status: 'Active' },
      { orgId: 'ORG-LRN', status: 'Pending' }
    ]
  }
];

const SEED_USER = window.CURRENT_USER && window.CURRENT_USER.employee_id
  ? window.CURRENT_USER
  : {
      employee_id: 'EMP-1001',
      full_name: 'Cruz, Marco',
      role: 'it_admin'
    };

function resolveActiveUser(usersList, seed) {
  const targetId = String(seed?.employee_id || seed?.id || '').trim();
  const targetUsername = String(seed?.username || '').trim().toLowerCase();

  const matched = (usersList || []).find(u =>
    (targetId && String(u.id).trim() === targetId) ||
    (targetUsername && String(u.username || '').trim().toLowerCase() === targetUsername)
  );
  if (matched) return matched;

  if (targetId && targetId !== 'EMP-1001') {
    return {
      id: targetId,
      fullName: seed.full_name || seed.fullName || targetId,
      username: seed.username || targetId.toLowerCase(),
      email: seed.email || '',
      role: seed.role || 'member',
      primaryOrgId: seed.selected_org_code || seed.primaryOrgId || '',
      memberships: Array.isArray(seed.memberships) ? seed.memberships : []
    };
  }

  return (usersList || []).find(u => u.id === 'EMP-1001') || (usersList || [])[0];
}

let ACTIVE_USER = resolveActiveUser(USERS_DB, SEED_USER);
let SELECTED_PORTAL_ORG_ID = SEED_USER.selected_org_code || ACTIVE_USER.primaryOrgId || 'ORG-LRN';

const AUDIT_RETENTION_DAYS = 180;
const AUDIT_MAX_PER_ORG = 2000;
let auditCurrentPage = 1;
const AUDIT_PAGE_SIZE = 8;

const AUDIT_LOGS_DB = [
  {
    logId: 'AUD-1001',
    orgId: 'ORG-LRN',
    actorId: 'EMP-1002',
    actorName: 'Reyes, Sophia',
    actorRole: 'library_admin',
    category: 'LOAN',
    action: 'ISSUED_COPY',
    targetId: 'LN-301 / BK-101',
    details: 'Issued 1 copy (AST-CC-02) of "Clean Code" to Mendoza, Sofia (Due: 2026-12-04).',
    createdAt: '2026-11-20 14:12'
  },
  {
    logId: 'AUD-1002',
    orgId: 'ORG-TC',
    actorId: 'EMP-1004',
    actorName: 'Gomez, Patricia',
    actorRole: 'member',
    category: 'RESERVATION',
    action: 'REQUESTED_RESERVATION',
    targetId: 'RS-201 / BK-102',
    details: 'Requested reservation for 1 copy of "Designing Data-Intensive Applications" (Pickup: 2026-12-02).',
    createdAt: '2026-11-25 09:40'
  },
  {
    logId: 'AUD-1003',
    orgId: 'ORG-LRN',
    actorId: 'EMP-1004',
    actorName: 'Gomez, Patricia',
    actorRole: 'member',
    category: 'MEMBERSHIP',
    action: 'APPLIED_PUBLIC_LIBRARY',
    targetId: 'ORG-LRN',
    details: 'Submitted public library membership application to LRN Main Building Library.',
    createdAt: '2026-11-27 16:05'
  },
  {
    logId: 'AUD-1004',
    orgId: 'ORG-FD',
    actorId: 'EMP-1006',
    actorName: 'Lim, Clarissa',
    actorRole: 'library_admin',
    category: 'BOOK',
    action: 'ADDED_BOOK',
    targetId: 'BK-104',
    details: 'Added "Corporate Compliance & Procurement SOP Manual" (3 copies) to FD Rack A - Reference.',
    createdAt: '2026-11-28 08:30'
  }
];

const MAX_NOTIFICATIONS_PER_USER = 50;

const NOTIFICATIONS_DB = [
  {
    id: 'NTF-101',
    type: 'maintenance',
    scope: 'all_users',
    targetOrgId: null,
    targetUserId: null,
    title: 'Scheduled Site Maintenance',
    message: 'All library portals will undergo scheduled database backup tonight at 11:30 PM.',
    senderId: 'EMP-1001',
    senderName: 'Cruz, Marco (IT Admin)',
    createdAt: '2026-11-28 09:00',
    readBy: [],
    dismissedBy: []
  },
  {
    id: 'NTF-102',
    type: 'update',
    scope: 'all_org_admins',
    targetOrgId: null,
    targetUserId: null,
    title: 'Organization Admin Policy Update',
    message: 'Library Admins may now issue direct notices and warnings to members enrolled in their building library.',
    senderId: 'EMP-1001',
    senderName: 'Cruz, Marco (IT Admin)',
    createdAt: '2026-11-28 10:15',
    readBy: [],
    dismissedBy: []
  }
];

const BOOK_CATEGORIES = [
  'Software Engineering',
  'Networking & Security',
  'Database Systems',
  'IT Management & SOPs',
  'Hardware & Systems'
];

const CIRCULATION_HISTORY_DB = [];
const RESERVATION_HISTORY_DB = [];
const CATEGORIES_DB = [];
const PENDING_ORGS_DB = [];
window.PENDING_ORGS_DB = PENDING_ORGS_DB;
window.CATEGORIES_DB = CATEGORIES_DB;

const BOOKS = [
  {
    id: 'BK-101',
    orgId: 'ORG-LRN',
    isbn: '978-0132350884',
    title: 'Clean Code: A Handbook of Agile Software Craftsmanship',
    author: 'Robert C. Martin',
    category: 'Software Engineering',
    shelf: 'Rack A - Shelf 1',
    total: 3,
    available: 2,
    activeLoans: [
      { loanId: 'LN-301', assetCode: 'AST-CC-02', qty: 1, borrowerId: 'EMP-1003', borrowerName: 'Mendoza, Sofia', borrowedAt: '2026-11-20', dueDate: '2026-12-04', overdue: false, extension: null, incident: null }
    ],
    reservations: [],
    incidents: []
  },
  {
    id: 'BK-102',
    orgId: 'ORG-TC',
    isbn: '978-1491950357',
    title: 'Designing Data-Intensive Applications',
    author: 'Martin Kleppmann',
    category: 'Database Systems',
    shelf: 'TC Rack B - Shelf 2',
    total: 2,
    available: 1,
    activeLoans: [
      { loanId: 'LN-302', assetCode: 'AST-DDIA-01', qty: 1, borrowerId: 'EMP-1004', borrowerName: 'Gomez, Patricia', borrowedAt: '2026-11-18', dueDate: '2026-12-02', overdue: false, extension: null, incident: null }
    ],
    reservations: [
      { resId: 'RS-201', userId: 'EMP-1004', userName: 'Gomez, Patricia', qty: 1, reservedAt: '2026-11-25', pickupDate: '2026-12-02', status: 'Pending', declineReason: '' }
    ],
    incidents: []
  },
  {
    id: 'BK-103',
    orgId: 'ORG-LRN',
    isbn: '978-1587147029',
    title: 'CCNA 200-301 Official Cert Guide, Volume 1',
    author: 'Wendell Odom',
    category: 'Networking & Security',
    shelf: 'Rack C - Shelf 1',
    total: 2,
    available: 0,
    activeLoans: [
      { loanId: 'LN-303', assetCode: 'AST-CCNA-01', qty: 1, borrowerId: 'EMP-1003', borrowerName: 'Mendoza, Sofia', borrowedAt: '2026-11-01', dueDate: '2026-11-15', overdue: true, extension: null, incident: null },
      { loanId: 'LN-304', assetCode: 'AST-CCNA-02', qty: 1, borrowerId: 'EMP-1001', borrowerName: 'Cruz, Marco', borrowedAt: '2026-11-21', dueDate: '2026-12-05', overdue: false, extension: null, incident: null }
    ],
    reservations: [],
    incidents: []
  },
  {
    id: 'BK-104',
    orgId: 'ORG-FD',
    isbn: 'CORP-SOP-FD-001',
    title: 'Corporate Compliance & Procurement SOP Manual',
    author: 'Operations Department - FD',
    category: 'IT Management & SOPs',
    shelf: 'FD Rack A - Reference',
    total: 3,
    available: 3,
    activeLoans: [],
    reservations: [],
    incidents: []
  },
  {
    id: 'BK-105',
    orgId: 'ORG-TC',
    isbn: '978-1260463415',
    title: 'CompTIA A+ Certification All-in-One Exam Guide',
    author: 'Mike Meyers',
    category: 'Hardware & Systems',
    shelf: 'TC Rack C - Shelf 3',
    total: 2,
    available: 1,
    activeLoans: [
      { loanId: 'LN-305', assetCode: 'AST-APLUS-02', qty: 1, borrowerId: 'EMP-1005', borrowerName: 'Tan, Adrian', borrowedAt: '2026-11-19', dueDate: '2026-12-03', overdue: false, extension: null, incident: null }
    ],
    reservations: [],
    incidents: []
  }
];

const esc = (str) => String(str ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[ch]));

function nowTimestamp() {
  return new Date().toISOString().slice(0, 16).replace('T', ' ');
}

function todayISO() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function defaultDueISO(daysAhead = 7) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function getOrgById(orgId) {
  return ORGANIZATIONS.find(o => o.orgId === orgId) || null;
}

function getOrgName(orgId) {
  const org = getOrgById(orgId);
  return org ? org.name : orgId;
}

function isItAdmin() {
  return ACTIVE_USER.role === 'it_admin';
}

function isLibraryAdmin() {
  return ACTIVE_USER.role === 'library_admin';
}

function isStaffCirculator() {
  return ACTIVE_USER.role === 'it_admin' || ACTIVE_USER.role === 'library_admin';
}

function getAccessibleOrgIds() {
  if (isItAdmin()) return ORGANIZATIONS.map(o => o.orgId);
  const activeMemberships = ACTIVE_USER.memberships
    .filter(m => m.status === 'Active')
    .map(m => m.orgId);
  if (isLibraryAdmin() && ACTIVE_USER.primaryOrgId) {
    return Array.from(new Set([ACTIVE_USER.primaryOrgId, ...activeMemberships]));
  }
  return activeMemberships;
}

function canManageOrg(orgId) {
  if (isItAdmin()) return true;
  if (isLibraryAdmin()) return ACTIVE_USER.primaryOrgId === orgId;
  return false;
}

function getBookStatus(book) {
  if (book.available <= 0) return 'OUT OF STOCK';
  if (book.available === 1) return 'LOW STOCK';
  return 'AVAILABLE';
}

function getIncidentCount(book) {
  return (book.incidents || []).reduce((sum, inc) => sum + (inc.qty || 1), 0);
}

function showToast(msg) {
  const banner = document.getElementById('toastBanner');
  if (!banner) return;
  banner.textContent = msg;
  banner.classList.add('show');
  clearTimeout(banner._t);
  banner._t = setTimeout(() => banner.classList.remove('show'), 3600);
}

function pruneAuditLogsForOrg(orgId) {
  const cutoffMs = Date.now() - (AUDIT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  for (let i = AUDIT_LOGS_DB.length - 1; i >= 0; i--) {
    const entry = AUDIT_LOGS_DB[i];
    if (entry.orgId !== orgId) continue;
    const ts = Date.parse(entry.createdAt.replace(' ', 'T'));
    if (!Number.isNaN(ts) && ts < cutoffMs) {
      AUDIT_LOGS_DB.splice(i, 1);
    }
  }
  let orgCount = 0;
  for (let i = 0; i < AUDIT_LOGS_DB.length; i++) {
    if (AUDIT_LOGS_DB[i].orgId === orgId) {
      orgCount++;
      if (orgCount > AUDIT_MAX_PER_ORG) {
        AUDIT_LOGS_DB.splice(i, 1);
        i--;
      }
    }
  }
}

function recordAuditLog({ orgId, category, action, targetId, details }) {
  const scopedOrgId = orgId || SELECTED_PORTAL_ORG_ID || ACTIVE_USER.primaryOrgId || 'ORG-LRN';

  AUDIT_LOGS_DB.unshift({
    logId: 'AUD-' + Math.floor(1000 + Math.random() * 9000),
    orgId: scopedOrgId,
    actorId: ACTIVE_USER.id,
    actorName: ACTIVE_USER.fullName,
    actorRole: ACTIVE_USER.role,
    category,
    action,
    targetId: targetId || '—',
    details: details || '',
    createdAt: nowTimestamp()
  });

  pruneAuditLogsForOrg(scopedOrgId);
  if (document.getElementById('auditView')?.style.display === 'block' && typeof renderAuditLogView === 'function') {
    renderAuditLogView();
  }
  if (typeof renderDashboardView === 'function') {
    renderDashboardView();
  }
}

function getNotifStorageKey(userId) {
  return `librahub_notif_state_${String(userId || '')}`;
}

function loadSavedNotifState(userId) {
  if (!userId) return { readIds: [], dismissedIds: [] };
  try {
    const raw = localStorage.getItem(getNotifStorageKey(userId));
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      readIds: Array.isArray(parsed.readIds) ? parsed.readIds : [],
      dismissedIds: Array.isArray(parsed.dismissedIds) ? parsed.dismissedIds : []
    };
  } catch (err) {
    return { readIds: [], dismissedIds: [] };
  }
}

function syncNotifStateToServer(payload) {
  fetch('../api/portal_api.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ action: 'update_notification_state', ...payload })
  }).catch(err => console.error('Failed to sync notification state to server:', err));
}

function persistNotifStateForUser(userId, extraPayload = null) {
  if (!userId) return;
  const readIds = [];
  const dismissedIds = [];
  (NOTIFICATIONS_DB || []).forEach(n => {
    if ((n.readBy || []).includes(userId)) readIds.push(n.id);
    if ((n.dismissedBy || []).includes(userId)) dismissedIds.push(n.id);
  });
  try {
    localStorage.setItem(getNotifStorageKey(userId), JSON.stringify({ readIds, dismissedIds }));
  } catch (err) {
    console.error('Failed to save notification state:', err);
  }
  if (extraPayload) {
    syncNotifStateToServer(extraPayload);
  }
}

function dismissNotificationForCurrentUser(notifId) {
  if (!ACTIVE_USER?.id || !notifId) return;
  const item = (NOTIFICATIONS_DB || []).find(n => n.id === notifId);
  if (!item) return;
  item.dismissedBy = Array.isArray(item.dismissedBy) ? item.dismissedBy : [];
  if (!item.dismissedBy.includes(ACTIVE_USER.id)) {
    item.dismissedBy.push(ACTIVE_USER.id);
  }
  persistNotifStateForUser(ACTIVE_USER.id, { notif_code: notifId, mark_dismissed: true });
  if (typeof renderNotifications === 'function') renderNotifications();
}

function clearAllNotificationsForCurrentUser() {
  if (!ACTIVE_USER?.id) return;
  (NOTIFICATIONS_DB || []).forEach(n => {
    n.dismissedBy = Array.isArray(n.dismissedBy) ? n.dismissedBy : [];
    if (!n.dismissedBy.includes(ACTIVE_USER.id)) {
      n.dismissedBy.push(ACTIVE_USER.id);
    }
  });
  persistNotifStateForUser(ACTIVE_USER.id, { clear_all: true });
  if (typeof renderNotifications === 'function') renderNotifications();
}

function applySavedNotifState(userId) {
  if (!userId) return;
  const saved = loadSavedNotifState(userId);
  const readSet = new Set(saved.readIds);
  const dismissedSet = new Set(saved.dismissedIds);

  (NOTIFICATIONS_DB || []).forEach(n => {
    n.readBy = Array.isArray(n.readBy) ? [...n.readBy] : [];
    n.dismissedBy = Array.isArray(n.dismissedBy) ? [...n.dismissedBy] : [];
    // Server DB state is source of truth; only apply local dismissed state if already dismissed locally
    if (dismissedSet.has(n.id) && !n.dismissedBy.includes(userId)) {
      n.dismissedBy.push(userId);
    }
    if (readSet.has(n.id) && !n.readBy.includes(userId)) {
      n.readBy.push(userId);
    }
  });
}

function isNotificationTargetedToUser(n, user) {
  if (!user || !user.id) return false;
  if ((n.dismissedBy || []).includes(user.id)) return false;

  // If a specific recipient account is set, ONLY that exact account receives it
  if (n.targetUserId) {
    return n.targetUserId === user.id;
  }

  const activeOrgIds = (user.memberships || [])
    .filter(m => m.status === 'Active')
    .map(m => m.orgId);
  if (user.primaryOrgId && !activeOrgIds.includes(user.primaryOrgId)) {
    activeOrgIds.push(user.primaryOrgId);
  }

  if (n.scope === 'all_users') return true;
  if (n.scope === 'single_user') return n.targetUserId === user.id;

  if (n.scope === 'single_org_admin') {
    const org = getOrgById(n.targetOrgId);
    if (org && org.libAdminId) {
      return org.libAdminId === user.id;
    }
    return false;
  }

  if (n.scope === 'all_org_admins') {
    const adminIds = new Set(
      (ORGANIZATIONS || [])
        .filter(o => !n.targetOrgId || o.orgId === n.targetOrgId)
        .map(o => o.libAdminId)
        .filter(Boolean)
    );
    return adminIds.has(user.id);
  }

  if (n.scope === 'org_members') {
    return Boolean(n.targetOrgId) && activeOrgIds.includes(n.targetOrgId);
  }

  return false;
}

function pruneNotificationsForUser(userId) {
  const user = USERS_DB.find(u => u.id === userId);
  if (!user) return;
  const userVisible = NOTIFICATIONS_DB.filter(n => isNotificationTargetedToUser(n, user));
  if (userVisible.length <= MAX_NOTIFICATIONS_PER_USER) return;

  const excess = userVisible.slice(MAX_NOTIFICATIONS_PER_USER);
  excess.forEach(n => {
    n.dismissedBy = n.dismissedBy || [];
    if (!n.dismissedBy.includes(userId)) n.dismissedBy.push(userId);
  });
}

async function pushUserNotification({ type = 'update', scope = 'single_user', targetUserId = null, targetOrgId = null, title, message }) {
  try {
    const res = await fetch('../api/portal_api.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        action: 'send_notification',
        notice_type: type,
        scope,
        target_employee_id: targetUserId || '',
        target_org_code: targetOrgId || '',
        title,
        message
      })
    });
    const data = await res.json();
    if (!data.ok) {
      showToast(data.error || 'Failed to save notification.');
      return;
    }
    if (typeof hydratePortalFromServer === 'function') {
      await hydratePortalFromServer();
    }
    if (typeof renderNotifications === 'function') {
      renderNotifications();
    }
  } catch (err) {
    console.error('Failed to send notification to server:', err);
    showToast('Network error sending notification.');
  }
}

// Shared Confirmation Modal ("Are you sure?")
const confirmActionOverlay = document.getElementById('confirmActionOverlay');
let pendingConfirmCallback = null;

function openConfirmActionModal({ title, subtitle, detailsHtml, confirmLabel = 'Yes, Confirm', onConfirm }) {
  if (!confirmActionOverlay) return;
  document.getElementById('confirmActionTitle').textContent = title || 'Are you sure?';
  document.getElementById('confirmActionSubtitle').textContent = subtitle || 'Please verify the details below before proceeding:';
  document.getElementById('confirmActionDetails').innerHTML = detailsHtml || '';
  document.getElementById('proceedConfirmActionBtn').textContent = confirmLabel;
  pendingConfirmCallback = typeof onConfirm === 'function' ? onConfirm : null;

  confirmActionOverlay.classList.add('open');
  confirmActionOverlay.setAttribute('aria-hidden', 'false');
}

function closeConfirmActionModal() {
  if (!confirmActionOverlay) return;
  if (document.activeElement && confirmActionOverlay.contains(document.activeElement)) {
    document.activeElement.blur();
  }
  confirmActionOverlay.classList.remove('open');
  confirmActionOverlay.setAttribute('aria-hidden', 'true');
  pendingConfirmCallback = null;
}

document.getElementById('closeConfirmActionBtn')?.addEventListener('click', closeConfirmActionModal);
document.getElementById('cancelConfirmActionBtn')?.addEventListener('click', closeConfirmActionModal);
confirmActionOverlay?.addEventListener('click', (e) => {
  if (e.target === confirmActionOverlay) closeConfirmActionModal();
});
document.getElementById('proceedConfirmActionBtn')?.addEventListener('click', () => {
  const fn = pendingConfirmCallback;
  closeConfirmActionModal();
  if (fn) fn();
});

// ============================================================================
// HYDRATE FRONTEND ARRAYS FROM LIVE MSSQL SERVER (LRNPH_OJT)
// ============================================================================
let _activeHydrationPromise = null;

async function hydratePortalFromServer(force = false) {
  if (_activeHydrationPromise && !force) {
    return _activeHydrationPromise;
  }

  _activeHydrationPromise = (async () => {
    try {
      const res = await fetch('../api/portal_api.php?action=bootstrap', {
        credentials: 'same-origin',
        cache: 'no-store'
      });
      if (!res.ok) return;
      const data = await res.json();
      if (!data.ok) return;

      ORGANIZATIONS.splice(0, ORGANIZATIONS.length, ...(data.organizations || []));
      const normalizedUsers = (data.users || []).map(u => ({
        ...u,
        memberships: (u.memberships || []).map(m => {
          const s = String(m.status || '').toLowerCase();
          return {
            ...m,
            status: s === 'active' ? 'Active' : s === 'pending' ? 'Pending' : m.status
          };
        })
      }));
      USERS_DB.splice(0, USERS_DB.length, ...normalizedUsers);
      BOOKS.splice(0, BOOKS.length, ...(data.books || []));
      AUDIT_LOGS_DB.splice(0, AUDIT_LOGS_DB.length, ...(data.auditLogs || []));
      CIRCULATION_HISTORY_DB.splice(0, CIRCULATION_HISTORY_DB.length, ...(data.circulationHistory || []));
      RESERVATION_HISTORY_DB.splice(0, RESERVATION_HISTORY_DB.length, ...(data.reservationHistory || []));
      NOTIFICATIONS_DB.splice(0, NOTIFICATIONS_DB.length, ...(data.notifications || []));
      CATEGORIES_DB.splice(0, CATEGORIES_DB.length, ...(data.categories || []));
      PENDING_ORGS_DB.splice(0, PENDING_ORGS_DB.length, ...(data.pendingOrgs || []));
      if (Array.isArray(window.PENDING_APPEALS)) {
        window.PENDING_APPEALS.splice(0, window.PENDING_APPEALS.length, ...(data.pendingAppeals || []));
      }

      const currentSeed = window.CURRENT_USER && window.CURRENT_USER.employee_id
        ? window.CURRENT_USER
        : { employee_id: ACTIVE_USER?.id || 'EMP-1001', role: ACTIVE_USER?.role || 'member' };
      ACTIVE_USER = resolveActiveUser(USERS_DB, currentSeed);
      if (ACTIVE_USER && ACTIVE_USER.id) {
        applySavedNotifState(ACTIVE_USER.id);
      }
      if (typeof syncSessionUI === 'function') syncSessionUI();
      if (typeof refreshCategoryDropdowns === 'function') refreshCategoryDropdowns();
      if (typeof renderNotifications === 'function') renderNotifications();
      if (typeof renderDashboardView === 'function') renderDashboardView();
      if (typeof renderMyLoansView === 'function') renderMyLoansView();
      if (typeof renderTable === 'function') renderTable();
    } catch (err) {
      console.error('Failed to hydrate LibraHub from MSSQL:', err);
    } finally {
      _activeHydrationPromise = null;
    }
  })();

  return _activeHydrationPromise;
}

async function updateOwnUsername(newUsername) {
  const clean = String(newUsername || '').trim();
  if (!clean) {
    showToast('Please enter a new username.');
    return false;
  }

  try {
    const res = await fetch('../api/portal_api.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        action: 'update_own_username',
        username: clean
      })
    });
    const text = await res.text();
    const data = JSON.parse(text);
    if (!data.ok) {
      showToast(data.error || 'Failed to update username.');
      return false;
    }

    if (ACTIVE_USER) ACTIVE_USER.username = data.username || clean;
    if (window.CURRENT_USER) window.CURRENT_USER.username = data.username || clean;

    if (typeof hydratePortalFromServer === 'function') {
      await hydratePortalFromServer();
    }
    if (typeof renderMemberUserManagementView === 'function' && ACTIVE_USER?.role === 'member') {
      renderMemberUserManagementView();
    }
    showToast(data.message || 'Username updated.');
    return true;
  } catch (err) {
    console.error('Error updating username:', err);
    showToast('Error updating username. Check server response.');
    return false;
  }
}

function renderMemberUserManagementView(containerId = 'memberUserMgmtContainer') {
  const container = document.getElementById(containerId);
  if (!container || !ACTIVE_USER) return;

  container.innerHTML = `
    <div class="card" style="padding:20px;max-width:640px;">
      <h3 style="margin-top:0;">User Management</h3>
      <p style="margin-bottom:16px;">Signed in as <strong>${esc(ACTIVE_USER.fullName || ACTIVE_USER.id)}</strong> (${esc(ACTIVE_USER.id)})</p>

      <form id="memberChangeUsernameForm" style="margin-bottom:24px;">
        <label for="memberNewUsernameInput" style="display:block;margin-bottom:6px;font-weight:600;">Username</label>
        <div style="display:flex;gap:8px;align-items:center;">
          <input
            id="memberNewUsernameInput"
            type="text"
            value="${esc(ACTIVE_USER.username || '')}"
            required
            style="flex:1;padding:8px 10px;"
          />
          <button type="submit" class="btn-primary">Save Username</button>
        </div>
      </form>

      <hr style="margin:20px 0;" />

      <div>
        <h4 style="margin:0 0 8px 0;">Delete Account</h4>
        <p style="margin:0 0 12px 0;">Permanently deactivate your account and remove your library memberships.</p>
        <button type="button" id="memberDeleteAccountBtn" class="btn-danger">Delete My Account</button>
      </div>
    </div>
  `;

  document.getElementById('memberChangeUsernameForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('memberNewUsernameInput');
    await updateOwnUsername(input ? input.value : '');
  });

  document.getElementById('memberDeleteAccountBtn')?.addEventListener('click', () => {
    if (typeof openConfirmActionModal === 'function') {
      openConfirmActionModal({
        title: 'Delete Your Account?',
        subtitle: 'This will deactivate your account and sign you out.',
        detailsHtml: `<p>Account: <strong>${esc(ACTIVE_USER.fullName || ACTIVE_USER.id)}</strong> (${esc(ACTIVE_USER.username || '')})</p>`,
        confirmLabel: 'Yes, Delete Account',
        onConfirm: async () => {
          const res = await fetch('../api/portal_api.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({
              action: 'delete_own_account',
              target_user_id: ACTIVE_USER.user_id || null
            })
          });
          const data = await res.json();
          if (!data.ok) {
            showToast(data.error || 'Failed to delete account.');
            return;
          }
          window.location.href = '../auth/logout.php';
        }
      });
    }
  });
}

// Initial hydration is awaited on portal startup in scripts/it_admin.js