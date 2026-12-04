// ============================================================================
// IT_ADMIN ENTRY CONTROLLER: Navigation Shell, Session UI & Auth Portal Modal
// ============================================================================
function syncSessionUI() {
  const accessibleIds = getAccessibleOrgIds();
  const activePortalOrg = getOrgById(SELECTED_PORTAL_ORG_ID) || getOrgById(accessibleIds[0]);

  document.getElementById('brandTitle').textContent = isItAdmin() && activePortalOrg
    ? `LibraHub — ${activePortalOrg.siteCode}`
    : isLibraryAdmin() && activePortalOrg
      ? `LibraHub • ${activePortalOrg.name}`
      : 'LibraHub Portal';

  document.getElementById('sidebarUserName').textContent = ACTIVE_USER.fullName;
  document.getElementById('sidebarUserRole').textContent = ACTIVE_USER.role.replace('_', ' ').toUpperCase();
  document.getElementById('sidebarUserDept').textContent = isItAdmin()
    ? `Global IT Admin • Active: ${activePortalOrg ? activePortalOrg.name : 'All'}`
    : isLibraryAdmin()
      ? `${getOrgName(ACTIVE_USER.primaryOrgId)} (Library Admin)`
      : `Member • ${accessibleIds.length} Joined ${accessibleIds.length === 1 ? 'Library' : 'Libraries'}`;

  const addBookBtn = document.getElementById('openNewBookBtn');
  if (addBookBtn) addBookBtn.style.display = isStaffCirculator() ? '' : 'none';

  const catBtn = document.getElementById('openManageCategoriesBtn');
  if (catBtn) catBtn.style.display = isStaffCirculator() ? '' : 'none';

  const navUsersBtn = document.getElementById('navUsersBtn');
  if (navUsersBtn) {
    navUsersBtn.style.display = '';
    navUsersBtn.textContent = isStaffCirculator() ? 'Users' : 'My Profile';
  }

  const canViewAudit = ACTIVE_USER && (ACTIVE_USER.role === 'it_admin' || ACTIVE_USER.role === 'library_admin');
  document.querySelectorAll('.nav-action[data-nav="audit"]').forEach(btn => {
    btn.style.display = canViewAudit ? 'inline-flex' : 'none';
    btn.hidden = !canViewAudit;
    btn.setAttribute('aria-hidden', canViewAudit ? 'false' : 'true');
  });

  const navOrgApprovalsBtn = document.getElementById('navOrgApprovalsBtn');
  if (navOrgApprovalsBtn) navOrgApprovalsBtn.style.display = isItAdmin() ? 'inline-flex' : 'none';

  const closureBar = document.getElementById('libAdminOrgClosureBar');
  if (closureBar) {
    closureBar.style.display = isLibraryAdmin() ? 'flex' : 'none';
  }

  renderNotifications();

  const libOptions = accessibleIds.map(id => `<option value="${esc(id)}">${esc(getOrgName(id))}</option>`).join('');

  if (libraryFilter) {
    libraryFilter.innerHTML = (accessibleIds.length > 1 ? `<option value="">All Joined Libraries (${accessibleIds.length})</option>` : '') + libOptions;
    if (isItAdmin() && SELECTED_PORTAL_ORG_ID) libraryFilter.value = SELECTED_PORTAL_ORG_ID;
    else if (accessibleIds.length === 1) libraryFilter.value = accessibleIds[0];
    else libraryFilter.value = '';
  }

  if (myLibraryFilter) {
    myLibraryFilter.innerHTML = `<option value="">All My Libraries</option>` + libOptions;
    if (isItAdmin() && SELECTED_PORTAL_ORG_ID) myLibraryFilter.value = SELECTED_PORTAL_ORG_ID;
    else myLibraryFilter.value = '';
  }

  const quickListEl = document.getElementById('quickList');
  quickListEl.innerHTML = `
    <button type="button" class="quick-link" data-quick="my-loans">
      <svg viewBox="0 0 24 24"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/></svg>
      My Loans &amp; Reservations
    </button>
    <button type="button" class="quick-link" data-quick="apply-lib">
      <svg viewBox="0 0 24 24"><path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/></svg>
      Apply to Library
    </button>
    ${isStaffCirculator() ? `
      <button type="button" class="quick-link" data-quick="add-book">
        <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
        Add New Book
      </button>
      <button type="button" class="quick-link" data-quick="manage-users">
        <svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3"/><path d="M3 19c0-3 2.7-5 6-5s6 2 6 5"/></svg>
        Manage Org Members
      </button>
    ` : ''}
  `;

  const footerEl = document.getElementById('myLoansFooterUser');
  if (footerEl) {
    footerEl.innerHTML = `Signed in as <strong>${esc(ACTIVE_USER.fullName)}</strong> (${esc(ACTIVE_USER.id)}) &bull; Role: <strong>${esc(ACTIVE_USER.role.toUpperCase())}</strong>`;
  }

  renderTable();
  renderMyLoansView();
  renderLibraryDirectory();
  renderUsersManagement();
  renderAuditLogView();
  renderDashboardView();
  if (typeof renderPendingOrgsView === 'function') renderPendingOrgsView();
}

// Top Ribbon Navigation & Sidebar Collapse
const sidebar = document.querySelector('.sidebar');
const toggleSidebarBtn = document.getElementById('toggleSidebarBtn');
const toggleSidebarLabel = document.getElementById('toggleSidebarLabel');

toggleSidebarBtn?.addEventListener('click', () => {
  const hidden = sidebar.classList.toggle('collapsed');
  toggleSidebarBtn.setAttribute('aria-pressed', hidden);
  toggleSidebarBtn.classList.toggle('active', hidden);
  toggleSidebarLabel.textContent = hidden ? 'Show Panel' : 'Hide Panel';
});

const VIEW_MAP = {
  dashboard: document.getElementById('dashboardView'),
  library: document.getElementById('libraryView'),
  myloans: document.getElementById('myloansView'),
  applylib: document.getElementById('applylibView'),
  audit: document.getElementById('auditView'),
  users: document.getElementById('usersView'),
  orgapprovals: document.getElementById('orgapprovalsView')
};

function switchTab(tabKey) {
  if (tabKey === 'users' && !isStaffCirculator()) {
    activeUserMgmtTab = 'UM_MY_ACCOUNT';
  }
  if (tabKey === 'audit' && !(ACTIVE_USER?.role === 'it_admin' || ACTIVE_USER?.role === 'library_admin')) {
    showToast('Audit Log is only accessible to IT Admins and Library Admins.');
    return;
  }
  if (tabKey === 'orgapprovals' && !isItAdmin()) {
    showToast('Organization Approvals are restricted to IT Admins only.');
    return;
  }
  document.querySelectorAll('.nav-action[data-nav]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.nav === tabKey);
  });
  Object.entries(VIEW_MAP).forEach(([key, el]) => {
    if (el) el.style.display = key === tabKey ? 'block' : 'none';
  });
  if (tabKey === 'dashboard' && typeof renderDashboardView === 'function') {
    renderDashboardView();
  }
  if (tabKey === 'library') renderTable();
  if (tabKey === 'myloans') renderMyLoansView();
  if (tabKey === 'applylib') renderLibraryDirectory();
  if (tabKey === 'users') renderUsersManagement();
  if (tabKey === 'audit') renderAuditLogView();
  if (tabKey === 'orgapprovals' && typeof renderPendingOrgsView === 'function') renderPendingOrgsView();
}

let PENDING_APPEALS = Array.isArray(window.PENDING_APPEALS) ? window.PENDING_APPEALS : [];

function renderAppealListHtml() {
  if (!Array.isArray(PENDING_APPEALS) || PENDING_APPEALS.length === 0) {
    return `
      <div style="margin-top:16px; padding-top:14px; border-top:1px solid #e5e7eb;">
        <div class="section-heading">CURRENTLY UNDER APPEAL / CLOSURE REVIEW</div>
        <div style="font-size:0.8rem; color:#686270;">No organizations currently have an active appeal window or pending closure request.</div>
      </div>
    `;
  }

  const rows = PENDING_APPEALS.map(item => {
    const statusLabel = item.deletionStatus === 'pending_it_approval' ? 'Pending IT Approval' : 'Appeal Window';
    const deadlineText = item.appealDeadline ? esc(item.appealDeadline) : '—';
    return `
      <tr>
        <td><strong>${esc(item.name)}</strong> (${esc(item.orgId)})</td>
        <td>${esc(statusLabel)}</td>
        <td>${deadlineText}</td>
        <td>${esc(item.deletionReason || '—')}</td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn-reset" data-appeal-action="cancel" data-org-code="${esc(item.orgId)}" style="height:32px; padding:0 10px; font-size:0.75rem;">Cancel Termination</button>
          <button type="button" class="btn-return" data-appeal-action="finalize" data-org-code="${esc(item.orgId)}" style="height:32px; padding:0 10px; font-size:0.75rem; margin-left:6px;">Finalize</button>
        </td>
      </tr>
    `;
  }).join('');

  return `
    <div style="margin-top:16px; padding-top:14px; border-top:1px solid #e5e7eb;">
      <div class="section-heading">CURRENTLY UNDER APPEAL / CLOSURE REVIEW</div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Organization</th>
              <th>Status</th>
              <th>Appeal Deadline</th>
              <th>Reason</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>
  `;
}

let activeUserMgmtTab = 'UM_MEMBERS';
window.PENDING_APPEALS = Array.isArray(window.PENDING_APPEALS) ? window.PENDING_APPEALS : [];

function renderAppealListHtml() {
  const list = Array.isArray(window.PENDING_APPEALS) ? window.PENDING_APPEALS : [];
  if (list.length === 0) {
    return `
      <div style="margin-top:16px; padding-top:14px; border-top:1px solid #e5e7eb;">
        <div class="section-heading">CURRENTLY UNDER APPEAL / CLOSURE REVIEW</div>
        <div style="font-size:0.8rem; color:#686270;">No organizations currently have an active appeal window or pending closure request.</div>
      </div>
    `;
  }

  const rows = list.map(item => {
    const statusLabel = item.deletionStatus === 'pending_it_approval' ? 'Pending IT Approval' : 'Appeal Window';
    const deadlineText = item.appealDeadline ? esc(item.appealDeadline) : '—';
    return `
      <tr>
        <td><strong>${esc(item.name)}</strong> (${esc(item.orgId)})</td>
        <td>${esc(statusLabel)}</td>
        <td>${deadlineText}</td>
        <td>${esc(item.deletionReason || '—')}</td>
        <td style="white-space:nowrap; text-align:right;">
          <button type="button" class="btn-reset" data-appeal-action="cancel" data-org-code="${esc(item.orgId)}" style="height:32px; padding:0 10px; font-size:0.75rem;">Cancel Termination</button>
          <button type="button" class="btn-return" data-appeal-action="finalize" data-org-code="${esc(item.orgId)}" style="height:32px; padding:0 10px; font-size:0.75rem; margin-left:6px;">Finalize</button>
        </td>
      </tr>
    `;
  }).join('');

  return `
    <div style="margin-top:16px; padding-top:14px; border-top:1px solid #e5e7eb;">
      <div class="section-heading">CURRENTLY UNDER APPEAL / CLOSURE REVIEW</div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Organization</th>
              <th>Status</th>
              <th>Appeal Deadline</th>
              <th>Reason</th>
              <th style="text-align:right;">Actions</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderUserMgmtSubTabs() {
  const isStaff = isStaffCirculator();
  const membersTabBtn = document.querySelector('#usersSubTabs [data-um-tab="UM_MEMBERS"]');
  if (membersTabBtn) {
    membersTabBtn.style.display = isStaff ? 'inline-flex' : 'none';
  }

  const closureTabBtn = document.getElementById('umOrgClosureTabBtn');
  const canSeeClosureTab = isLibraryAdmin() || isItAdmin();
  if (closureTabBtn) {
    closureTabBtn.style.display = canSeeClosureTab ? 'inline-flex' : 'none';
  }

  if (!isStaff && activeUserMgmtTab === 'UM_MEMBERS') {
    activeUserMgmtTab = 'UM_MY_ACCOUNT';
  }
  if (!canSeeClosureTab && activeUserMgmtTab === 'UM_ORG_CLOSURE') {
    activeUserMgmtTab = isStaff ? 'UM_MEMBERS' : 'UM_MY_ACCOUNT';
  }

  document.querySelectorAll('#usersSubTabs [data-um-tab]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.umTab === activeUserMgmtTab);
  });

  const membersPanel = document.getElementById('umMembersPanel');
  const accountPanel = document.getElementById('umMyAccountPanel');
  const closurePanel = document.getElementById('umOrgClosurePanel');

  if (membersPanel) membersPanel.style.display = activeUserMgmtTab === 'UM_MEMBERS' ? 'block' : 'none';
  if (accountPanel) accountPanel.style.display = activeUserMgmtTab === 'UM_MY_ACCOUNT' ? 'block' : 'none';
  if (closurePanel) closurePanel.style.display = activeUserMgmtTab === 'UM_ORG_CLOSURE' ? 'block' : 'none';

  const acctSummary = document.getElementById('umAccountSummary');
  if (acctSummary) {
    acctSummary.innerHTML = `
      <div><strong>Name:</strong> ${esc(ACTIVE_USER.fullName)}</div>
      <div><strong>Employee ID:</strong> ${esc(ACTIVE_USER.id)}</div>
      <div><strong>Role:</strong> ${esc(ACTIVE_USER.role.replace('_', ' ').toUpperCase())}</div>
    `;
  }

  const closureBox = document.getElementById('umOrgClosureContent');
  if (closureBox && canSeeClosureTab) {
    if (isLibraryAdmin()) {
      closureBox.innerHTML = `
        <div class="section-heading">REQUEST ORGANIZATION DEACTIVATION / CLOSURE</div>
        <p style="font-size:0.82rem; color:#5a5463; margin-bottom:10px;">
          Library Admins can only delete their own account and may request closure of their assigned library with a valid reason for IT Admin review.
        </p>
        <button type="button" class="btn-return" id="requestOrgClosureBtn">Request Org Closure</button>
      `;
    } else if (isItAdmin()) {
      const prevOrgVal = document.getElementById('itRemoveOrgSelect')?.value || '';
      const prevDeadlineVal = document.getElementById('itAppealDeadlineInput')?.value || defaultDueISO(7);
      const prevReasonVal = document.getElementById('itRemoveReasonInput')?.value || '';
      const orgOptions = ORGANIZATIONS.map(o =>
        `<option value="${esc(o.orgId)}" ${o.orgId === prevOrgVal ? 'selected' : ''}>${esc(o.name)} (${esc(o.siteCode)})</option>`
      ).join('');
      closureBox.innerHTML = `
        <div class="section-heading">IT ADMIN ORGANIZATION REMOVAL &amp; APPEAL DEADLINE</div>
        <p style="font-size:0.82rem; color:#5a5463; margin-bottom:12px;">
          Provide a valid reason and appeal deadline to send a removal notice to the organization's Library Admin. Manage active appeals or closure requests from each entry below.
        </p>
        <div class="form-row-2" style="margin-bottom:10px;">
          <div class="form-field">
            <label for="itRemoveOrgSelect">Target Organization</label>
            <select id="itRemoveOrgSelect" class="modal-select">${orgOptions}</select>
          </div>
          <div class="form-field">
            <label for="itAppealDeadlineInput">Appeal Deadline</label>
            <input type="date" id="itAppealDeadlineInput" class="modal-input" value="${esc(prevDeadlineVal)}">
          </div>
        </div>
        <div class="form-field" style="margin-bottom:12px;">
          <label for="itRemoveReasonInput">Valid Reason for Closure / Violation Removal</label>
          <input type="text" id="itRemoveReasonInput" class="modal-input" value="${esc(prevReasonVal)}" placeholder="e.g. Company closed / policy violation">
        </div>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <button type="button" class="btn-reset" id="sendOrgRemovalNoticeBtn" style="height:38px; padding:0 14px;">Send Notice &amp; Set Appeal Deadline</button>
        </div>
        ${renderAppealListHtml()}
      `;
    }
  }
}

document.getElementById('umOrgClosureContent')?.addEventListener('click', async (e) => {
  if (!isItAdmin()) return;

  const rowBtn = e.target.closest('[data-appeal-action]');
  const defaultOrgCode = document.getElementById('itRemoveOrgSelect')?.value || '';
  const orgCode = rowBtn ? (rowBtn.dataset.orgCode || '') : defaultOrgCode;
  const reason = (document.getElementById('itRemoveReasonInput')?.value || '').trim();
  const appealDeadline = document.getElementById('itAppealDeadlineInput')?.value || '';

  const postClosureAction = async (payload, optimisticUpdateFn = null) => {
    const res = await fetch('../api/portal_api.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!data.ok) {
      showToast(data.error || 'Action failed.');
      return;
    }
    if (typeof optimisticUpdateFn === 'function') {
      optimisticUpdateFn();
      renderUserMgmtSubTabs();
    }
    if (typeof hydratePortalFromServer === 'function') {
      await hydratePortalFromServer();
    }
    renderUserMgmtSubTabs();
    showToast(data.message || 'Updated organization status.');
  };

  if (rowBtn?.dataset.appealAction === 'cancel') {
    await postClosureAction(
      {
        action: 'cancel_org_deletion',
        org_code: orgCode,
        reason: reason || 'Appeal accepted / deletion cancelled by IT Admin.'
      },
      () => {
        window.PENDING_APPEALS = (window.PENDING_APPEALS || []).filter(item => item.orgId !== orgCode);
      }
    );
    return;
  }

  if (rowBtn?.dataset.appealAction === 'finalize') {
    await postClosureAction(
      {
        action: 'finalize_org_deletion',
        org_code: orgCode,
        reason
      },
      () => {
        window.PENDING_APPEALS = (window.PENDING_APPEALS || []).filter(item => item.orgId !== orgCode);
      }
    );
    return;
  }

  if (e.target.id === 'sendOrgRemovalNoticeBtn') {
    const targetOrgObj = ORGANIZATIONS.find(o => o.orgId === orgCode);
    await postClosureAction(
      {
        action: 'initiate_org_removal',
        org_code: orgCode,
        reason,
        appeal_deadline: appealDeadline
      },
      () => {
        if (targetOrgObj) {
          const existingIdx = (window.PENDING_APPEALS || []).findIndex(item => item.orgId === orgCode);
          const entry = {
            org_id: targetOrgObj.org_id || 0,
            orgId: targetOrgObj.orgId,
            name: targetOrgObj.name,
            siteCode: targetOrgObj.siteCode,
            deletionStatus: 'appeal_window',
            deletionReason: reason,
            appealDeadline
          };
          if (existingIdx >= 0) window.PENDING_APPEALS[existingIdx] = entry;
          else window.PENDING_APPEALS.unshift(entry);
        }
      }
    );
  }
});

document.addEventListener('click', (e) => {
  const notifItem = e.target.closest('.notif-item, .notification-item, [data-notif-id]');
  if (!notifItem || notifItem.closest('.modal-overlay')) return;

  const titleText = notifItem.querySelector('.notif-title, strong, h4')?.textContent?.trim() || 'Notification Details';
  const bodyText = notifItem.querySelector('.notif-body, .notif-message, p')?.textContent?.trim() || notifItem.textContent.trim();
  const metaText = notifItem.querySelector('.notif-meta, .notif-time, small, span:last-child')?.textContent?.trim() || '';

  

  openConfirmActionModal({
    title: titleText,
    subtitle: metaText || 'Notification Detail',
    detailsHtml: `<div style="font-size:0.9rem; line-height:1.5; white-space:pre-wrap;">${esc(bodyText)}</div>`,
    confirmLabel: 'Close',
    onConfirm: () => {}
  });
});

document.getElementById('usersSubTabs')?.addEventListener('click', (e) => {
  const tabBtn = e.target.closest('[data-um-tab]');
  if (!tabBtn) return;
  activeUserMgmtTab = tabBtn.dataset.umTab;
  renderUserMgmtSubTabs();
});

document.getElementById('topActions')?.addEventListener('click', (e) => {
  const navBtn = e.target.closest('.nav-action[data-nav]');
  if (navBtn) switchTab(navBtn.dataset.nav);
});

document.getElementById('quickList')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-quick]');
  if (!btn) return;
  const act = btn.dataset.quick;
  if (act === 'my-loans') switchTab('myloans');
  if (act === 'apply-lib') switchTab('applylib');
  if (act === 'add-book') openNewBookModal();
  if (act === 'manage-users') switchTab('users');
});

// Public account switcher removed: switch accounts via Sign Out -> Login (../index.php)

// Initialize Portal after server session hydration completes
(async () => {
  if (typeof hydratePortalFromServer === 'function') {
    await hydratePortalFromServer(true);
  }
  syncSessionUI();
  switchTab('dashboard');
})();

document.getElementById('deleteOwnAccountBtn')?.addEventListener('click', () => {
  openConfirmActionModal({
    title: 'Delete Your Own Account?',
    subtitle: 'This deactivates your account and removes your library memberships. You can only delete your own account.',
    detailsHtml: `<strong>Account:</strong> ${esc(ACTIVE_USER.fullName)} (${esc(ACTIVE_USER.id)})<br><strong>Role:</strong> ${esc(ACTIVE_USER.role.toUpperCase())}`,
    confirmLabel: 'Yes, Delete My Account',
    onConfirm: async () => {
      const res = await fetch('../api/portal_api.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'delete_own_account', target_user_id: ACTIVE_USER.id })
      });
      const data = await res.json();
      if (!data.ok) {
        showToast(data.error || 'Failed to delete account.');
        return;
      }
      window.location.href = '../auth/logout.php';
    }
  });
});

document.getElementById('requestOrgClosureBtn')?.addEventListener('click', () => {
  if (!isLibraryAdmin()) return;
  const reason = prompt('Enter a valid reason to deactivate/close your organization (sent to IT Admin):', '');
  if (reason === null) return;
  if (reason.trim().length < 5) {
    showToast('Please enter a valid reason (at least 5 characters).');
    return;
  }

  fetch('../api/portal_api.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ action: 'request_org_closure', reason: reason.trim() })
  })
    .then(r => r.json())
    .then(async (data) => {
      if (!data.ok) {
        showToast(data.error || 'Failed to submit closure request.');
        return;
      }
      if (typeof hydratePortalFromServer === 'function') await hydratePortalFromServer();
      showToast(data.message || 'Closure request sent to IT Admin.');
    })
    .catch(() => showToast('Network error submitting org closure request.'));
});