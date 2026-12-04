// ============================================================================
// PORTAL ORGS & USERS: Apply to Library, User Management, Promotions & Notices
// ============================================================================
const dirSearchInput = document.getElementById('dirSearchInput');
const dirVisibilityFilter = document.getElementById('dirVisibilityFilter');

function renderLibraryDirectory() {
  const tbody = document.getElementById('libraryDirTableBody');
  if (!tbody) return;

  const q = dirSearchInput ? dirSearchInput.value.trim().toLowerCase() : '';
  const vis = dirVisibilityFilter ? dirVisibilityFilter.value : '';

  const listedOrgs = ORGANIZATIONS.filter(org => {
    if (org.orgId === 'ORG-IT-HQ' && !isItAdmin()) return false;

    const isOwnerAdmin = org.libAdminId === ACTIVE_USER.id || ACTIVE_USER.primaryOrgId === org.orgId;
    const isApproved = isOrgApprovedForOnboarding(org);

    if (!isApproved && !isOwnerAdmin && !isItAdmin()) return false;

    const membership = ACTIVE_USER.memberships.find(m => m.orgId === org.orgId);
    const isJoined = Boolean(membership && membership.status === 'Active');

    if (org.visibility === 'private' && !isJoined && !isItAdmin() && !isOwnerAdmin) return false;
    if (vis === 'public' && org.visibility !== 'public') return false;
    if (vis === 'JOINED' && !isJoined) return false;

    if (q) {
      const hay = `${org.orgId} ${org.name} ${org.siteCode} ${org.visibility}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (!listedOrgs.length) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:26px; color:#686270;">No matching public libraries found. If your company library is Private, enter its Access Code above.</td></tr>`;
    return;
  }

  tbody.innerHTML = listedOrgs.map(org => {
    const admin = USERS_DB.find(u => u.id === org.libAdminId);
    const bookCount = BOOKS.filter(b => b.orgId === org.orgId && !(b.total <= 0 && getIncidentCount(b) > 0)).length;
    const membership = ACTIVE_USER.memberships.find(m => m.orgId === org.orgId);

    let statusActionHtml = '';
    const isAssignedHeadAdmin = org.libAdminId === ACTIVE_USER.id;
    const approvalStatus = String(org.approvalStatus || (isOrgApprovedForOnboarding(org) ? 'approved' : 'pending')).toLowerCase();

    if (isAssignedHeadAdmin && approvalStatus === 'rejected') {
      statusActionHtml = `
        <div style="display:flex; flex-direction:column; gap:6px;">
          <div style="display:flex; flex-wrap:wrap; align-items:center; gap:6px;">
            <span class="pill st-overdue">REJECTED</span>
            <button type="button" class="action-btn" data-resubmit-org-id="${esc(org.orgId)}">Resubmit Company</button>
          </div>
          ${org.rejectionReason ? `<span class="isbn-sub" style="color:#b42318;">Reason: ${esc(org.rejectionReason)}</span>` : ''}
        </div>
      `;
    } else if (isAssignedHeadAdmin && approvalStatus === 'pending') {
      statusActionHtml = `
        <div style="display:flex; flex-wrap:wrap; align-items:center; gap:6px;">
          <span class="pill st-low">PENDING IT ADMIN APPROVAL</span>
          <span class="isbn-sub">Hidden from public directory until approved</span>
        </div>
      `;
    } else if (membership && membership.status === 'Active') {
      statusActionHtml = `
        <div style="display:flex; flex-wrap:wrap; align-items:center; gap:6px;">
          <span class="pill st-available">ACTIVE MEMBER</span>
          ${isAssignedHeadAdmin
            ? `<span class="isbn-sub">Assigned Library Admin</span>`
            : `<button type="button" class="btn-reset" style="height:28px; padding:0 10px; font-size:0.74rem; color:#dc3545; border-color:#f18c96;" data-leave-org-id="${esc(org.orgId)}">Leave Library</button>`
          }
        </div>
      `;
    } else if (isItAdmin()) {
      statusActionHtml = `<span class="pill st-available">GLOBAL IT ADMIN</span>`;
    } else if (membership && membership.status === 'Pending') {
      statusActionHtml = `
        <div style="display:flex; flex-wrap:wrap; align-items:center; gap:6px;">
          <span class="pill st-low">PENDING APPROVAL</span>
          <button type="button" class="btn-reset" style="height:28px; padding:0 10px; font-size:0.74rem;" data-cancel-apply-org-id="${esc(org.orgId)}">Cancel Request</button>
        </div>
      `;
    } else {
      statusActionHtml = `<button type="button" class="action-btn" data-apply-org-id="${esc(org.orgId)}">Apply to Library</button>`;
    }

    return `
      <tr>
        <td><span class="book-code">${esc(org.orgId)}</span></td>
        <td><span class="pill ${org.visibility === 'public' ? 'st-available' : 'st-low'}">${esc(org.visibility.toUpperCase())}</span></td>
        <td><strong>${esc(org.name)}</strong></td>
        <td>${esc(org.siteCode)}</td>
        <td>${admin ? esc(admin.fullName) : 'Assigned Admin'}</td>
        <td>${bookCount} ${bookCount === 1 ? 'Title' : 'Titles'}</td>
        <td>${statusActionHtml}</td>
      </tr>
    `;
  }).join('');
}

[dirSearchInput, dirVisibilityFilter].forEach(el => {
  if (!el) return;
  el.addEventListener('input', renderLibraryDirectory);
  el.addEventListener('change', renderLibraryDirectory);
});

document.getElementById('libraryDirTableBody')?.addEventListener('click', (e) => {
  const resubmitBtn = e.target.closest('[data-resubmit-org-id]');
  if (resubmitBtn) {
    const org = getOrgById(resubmitBtn.dataset.resubmitOrgId);
    if (!org) return;

    openConfirmActionModal({
      title: 'Resubmit Company / Library for Approval?',
      subtitle: 'Confirm that you have addressed the rejection reason and want IT Admin to review your organization again:',
      confirmLabel: 'Yes, Resubmit Company',
      detailsHtml: `
        <div><strong>Organization:</strong> ${esc(org.name)} (${esc(org.orgId)})</div>
        <div><strong>Site / Building Code:</strong> ${esc(org.siteCode)}</div>
        <div><strong>Visibility:</strong> ${esc(org.visibility.toUpperCase())}</div>
        ${org.rejectionReason ? `<div style="margin-top:6px; color:#b42318;"><strong>Rejection Reason:</strong> ${esc(org.rejectionReason)}</div>` : ''}
      `,
      onConfirm: async () => {
        try {
          const res = await fetch('../api/portal_api.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({
              action: 'resubmit_org_registration',
              org_code: org.orgId
            })
          });
          const data = await res.json();
          if (!data.ok) {
            showToast(data.error || 'Failed to resubmit organization.');
            return;
          }
          if (typeof hydratePortalFromServer === 'function') await hydratePortalFromServer(true);
          renderLibraryDirectory();
          showToast(data.message || `Resubmitted "${org.name}" for IT Admin approval.`);
        } catch (err) {
          showToast('Network error resubmitting organization.');
        }
      }
    });
    return;
  }

  const leaveBtn = e.target.closest('[data-leave-org-id]');
  if (leaveBtn) {
    const org = getOrgById(leaveBtn.dataset.leaveOrgId);
    if (!org) return;

    if (org.libAdminId === ACTIVE_USER.id) {
      showToast(`You are the assigned Library Admin of "${org.name}". Transfer admin ownership before leaving.`);
      return;
    }

    const orgBooks = BOOKS.filter(b => b.orgId === org.orgId);
    const unreturnedLoans = orgBooks.flatMap(b => b.activeLoans.filter(l => l.borrowerId === ACTIVE_USER.id));
    const openReservations = orgBooks.flatMap(b => b.reservations.filter(r => r.userId === ACTIVE_USER.id && (r.status === 'Pending' || r.status === 'Approved')));

    if (unreturnedLoans.length > 0 || openReservations.length > 0) {
      const blockers = [];
      if (unreturnedLoans.length > 0) blockers.push(`${unreturnedLoans.length} unreturned book loan(s)`);
      if (openReservations.length > 0) blockers.push(`${openReservations.length} active reservation(s)`);
      showToast(`Cannot leave "${org.name}": you still have ${blockers.join(' and ')} to return or resolve first.`);
      return;
    }

    openConfirmActionModal({
      title: 'Leave Library?',
      subtitle: 'Are you sure you want to leave this library? You will lose borrowing access until you re-apply:',
      confirmLabel: 'Yes, Leave Library',
      detailsHtml: `
        <div><strong>Library to Leave:</strong> ${esc(org.name)} (${esc(org.orgId)})</div>
        <div><strong>Site / Building Code:</strong> ${esc(org.siteCode)}</div>
        <div><strong>Visibility:</strong> ${esc(org.visibility.toUpperCase())}</div>
        <hr style="border:none; border-top:1px dashed #d8ccd3; margin:8px 0;">
        <div><strong>Member:</strong> ${esc(ACTIVE_USER.fullName)} (${esc(ACTIVE_USER.id)})</div>
        <div><strong>Pending Returns:</strong> 0 (Cleared)</div>
        <div><strong>Open Reservations:</strong> 0 (Cleared)</div>
      `,
      onConfirm: () => {
        const idx = ACTIVE_USER.memberships.findIndex(m => m.orgId === org.orgId);
        if (idx !== -1) {
          ACTIVE_USER.memberships.splice(idx, 1);
          if (ACTIVE_USER.primaryOrgId === org.orgId) ACTIVE_USER.primaryOrgId = ACTIVE_USER.memberships[0]?.orgId || '';
          if (SELECTED_PORTAL_ORG_ID === org.orgId) SELECTED_PORTAL_ORG_ID = '';
          recordAuditLog({
            orgId: org.orgId,
            category: 'MEMBERSHIP',
            action: 'LEFT_LIBRARY',
            targetId: org.orgId,
            details: `${ACTIVE_USER.fullName} (${ACTIVE_USER.id}) voluntarily left ${org.name} (verified 0 pending returns).`
          });
          if (typeof syncSessionUI === 'function') syncSessionUI();
          showToast(`You have left "${org.name}".`);
        }
      }
    });
    return;
  }

  const cancelReqBtn = e.target.closest('[data-cancel-apply-org-id]');
  if (cancelReqBtn) {
    const org = getOrgById(cancelReqBtn.dataset.cancelApplyOrgId);
    if (!org) return;

    openConfirmActionModal({
      title: 'Cancel Membership Application?',
      subtitle: 'Are you sure you want to withdraw your pending application to this library?',
      confirmLabel: 'Yes, Cancel Application',
      detailsHtml: `
        <div><strong>Target Library:</strong> ${esc(org.name)} (${esc(org.orgId)})</div>
        <div><strong>Applicant:</strong> ${esc(ACTIVE_USER.fullName)} (${esc(ACTIVE_USER.id)})</div>
        <div><strong>Status:</strong> PENDING APPROVAL &rarr; <strong>WITHDRAWN</strong></div>
      `,
      onConfirm: () => {
        const idx = ACTIVE_USER.memberships.findIndex(m => m.orgId === org.orgId && m.status === 'Pending');
        if (idx !== -1) {
          ACTIVE_USER.memberships.splice(idx, 1);
          recordAuditLog({
            orgId: org.orgId,
            category: 'MEMBERSHIP',
            action: 'CANCELLED_APPLICATION',
            targetId: org.orgId,
            details: `${ACTIVE_USER.fullName} (${ACTIVE_USER.id}) cancelled their pending application for ${org.name}.`
          });
          if (typeof syncSessionUI === 'function') syncSessionUI();
          showToast(`Cancelled pending application for "${org.name}".`);
        }
      }
    });
    return;
  }

  const btn = e.target.closest('[data-apply-org-id]');
  if (!btn) return;
  const org = getOrgById(btn.dataset.applyOrgId);
  if (!org) return;

  if (ACTIVE_USER.memberships.some(m => m.orgId === org.orgId)) {
    showToast(`You already have a membership or pending request for "${org.name}".`);
    return;
  }

  openConfirmActionModal({
    title: 'Apply to Library?',
    subtitle: 'Are you sure you want to apply for membership in this library? Double-check the details below:',
    confirmLabel: 'Yes, Submit Application',
    detailsHtml: `
      <div><strong>Target Library:</strong> ${esc(org.name)} (${esc(org.orgId)})</div>
      <div><strong>Site / Building Code:</strong> ${esc(org.siteCode)}</div>
      <div><strong>Visibility:</strong> ${esc(org.visibility.toUpperCase())}</div>
      <hr style="border:none; border-top:1px dashed #d8ccd3; margin:8px 0;">
      <div><strong>Applicant:</strong> ${esc(ACTIVE_USER.fullName)} (${esc(ACTIVE_USER.id)})</div>
      <div><strong>Email:</strong> ${esc(ACTIVE_USER.email)}</div>
      <div><strong>Initial Status:</strong> PENDING APPROVAL (Library Admin review required)</div>
    `,
    onConfirm: async () => {
          const targetCode = String(org.orgId || org.org_code || '').trim();
          if (!targetCode) {
            showToast('Invalid library code.');
            return;
          }

          try {
            const res = await fetch('../api/portal_api.php', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify({
                action: 'apply_library_membership',
                org_code: targetCode,
                orgId: targetCode
              })
            });
            const data = await res.json();
            if (!data.ok) {
              showToast(data.error || 'Failed to submit membership application.');
              return;
            }
          } catch (err) {
            showToast('Network error submitting membership application.');
            return;
          }

          ACTIVE_USER.memberships = Array.isArray(ACTIVE_USER.memberships) ? ACTIVE_USER.memberships : [];
          const existingMem = ACTIVE_USER.memberships.find(m => m.orgId === targetCode);
          if (existingMem) {
            existingMem.status = 'Pending';
          } else {
            ACTIVE_USER.memberships.push({ orgId: targetCode, status: 'Pending' });
          }

          renderLibraryDirectory();
          if (typeof hydratePortalFromServer === 'function') await hydratePortalFromServer();
          const refreshedMem = ACTIVE_USER.memberships.find(m => m.orgId === targetCode);
          if (refreshedMem && String(refreshedMem.status).toLowerCase() === 'pending') {
            refreshedMem.status = 'Pending';
          } else if (!refreshedMem) {
            ACTIVE_USER.memberships.push({ orgId: targetCode, status: 'Pending' });
          }
          renderLibraryDirectory();
          showToast(`Application submitted to "${org.name}". Awaiting Library Admin approval.`);
        }
  });
});

document.getElementById('joinPrivateCodeBtn')?.addEventListener('click', () => {
  const code = document.getElementById('privateCodeInput')?.value.trim().toUpperCase();
  if (!code) {
    showToast('Enter a Private Library Access Code first.');
    return;
  }
  const org = ORGANIZATIONS.find(o => o.visibility === 'private' && o.inviteCode.toUpperCase() === code);
  if (!org) {
    showToast('Invalid Private Library Access Code.');
    return;
  }
  const existing = ACTIVE_USER.memberships.find(m => m.orgId === org.orgId);
  if (existing && existing.status === 'Active') {
    showToast(`You are already a member of "${org.name}".`);
    return;
  }
  if (existing) {
    existing.status = 'Active';
  } else {
    ACTIVE_USER.memberships.push({ orgId: org.orgId, status: 'Active' });
  }
  recordAuditLog({
    orgId: org.orgId,
    category: 'MEMBERSHIP',
    action: 'JOINED_PRIVATE_LIBRARY',
    targetId: org.orgId,
    details: `${ACTIVE_USER.fullName} (${ACTIVE_USER.id}) joined private library ${org.name} via access code.`
  });
  document.getElementById('privateCodeInput').value = '';
  if (typeof syncSessionUI === 'function') syncSessionUI();
  showToast(`Joined Private Library "${org.name}" as a Member!`);
});

// Scoped User Management & Searchable Organization Combobox
const userSearchInput = document.getElementById('userSearchInput');
const userOrgFilter = document.getElementById('userOrgFilter');
const userStatusFilter = document.getElementById('userStatusFilter');
const userOrgComboWrap = document.getElementById('userOrgComboWrap');
const userOrgSearchInput = document.getElementById('userOrgSearchInput');
const userOrgDropdownList = document.getElementById('userOrgDropdownList');

function renderUserOrgDropdownOptions(filterText = '') {
  if (!userOrgDropdownList || !userOrgFilter) return;
  const allowedOrgs = isItAdmin() ? ORGANIZATIONS : ORGANIZATIONS.filter(o => o.orgId === ACTIVE_USER.primaryOrgId);
  const q = filterText.trim().toLowerCase();
  const selectedVal = userOrgFilter.value;

  const items = [];
  if (allowedOrgs.length > 1 && (!q || 'all organizations'.includes(q))) {
    items.push({ value: '', label: 'All Organizations', sub: 'Show members across all organizations' });
  }

  allowedOrgs.forEach(org => {
    const hay = `${org.name} ${org.orgId} ${org.siteCode} ${org.visibility}`.toLowerCase();
    if (!q || hay.includes(q)) {
      items.push({
        value: org.orgId,
        label: org.name,
        sub: `${org.orgId} • ${org.siteCode} • ${org.visibility.toUpperCase()}`
      });
    }
  });

  if (!items.length) {
    userOrgDropdownList.innerHTML = `<div class="searchable-select-empty">No matching organization found</div>`;
    return;
  }

  userOrgDropdownList.innerHTML = items.map(item => `
    <button
      type="button"
      class="searchable-select-option ${item.value === selectedVal ? 'selected' : ''}"
      data-user-org-val="${esc(item.value)}"
      data-user-org-label="${esc(item.label)}"
    >
      <span>${esc(item.label)}</span>
      <small>${esc(item.sub)}</small>
    </button>
  `).join('');
}

function openUserOrgDropdown() {
  if (!userOrgDropdownList || !userOrgSearchInput || userOrgSearchInput.readOnly) return;
  renderUserOrgDropdownOptions('');
  userOrgDropdownList.classList.add('open');
  userOrgSearchInput.setAttribute('aria-expanded', 'true');
}

function closeUserOrgDropdown() {
  if (!userOrgDropdownList || !userOrgSearchInput || !userOrgFilter) return;
  userOrgDropdownList.classList.remove('open');
  userOrgSearchInput.setAttribute('aria-expanded', 'false');
  const allowedOrgs = isItAdmin() ? ORGANIZATIONS : ORGANIZATIONS.filter(o => o.orgId === ACTIVE_USER.primaryOrgId);
  userOrgSearchInput.value = userOrgFilter.value
    ? getOrgName(userOrgFilter.value)
    : allowedOrgs.length === 1
      ? allowedOrgs[0].name
      : 'All Organizations';
}

function renderMyAccountPanel() {
  const summaryEl = document.getElementById('umAccountSummary');
  const panelEl = document.getElementById('umMyAccountPanel');
  if (!summaryEl || !panelEl) return;

  const currentRealName = ACTIVE_USER.fullName || ACTIVE_USER.full_name || '';
  const currentUsername = ACTIVE_USER.username || '';
  const currentEmpId = ACTIVE_USER.id || ACTIVE_USER.employee_id || '';
  const currentRole = String(ACTIVE_USER.role || 'member').replace('_', ' ').toUpperCase();

  summaryEl.innerHTML = `
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:10px; margin-bottom:14px;">
      <div class="meta-box" style="margin:0;">
        <div class="meta-lbl">Real Name</div>
        <div class="meta-val" id="myAccountRealNameDisplay">${esc(currentRealName)}</div>
      </div>
      <div class="meta-box" style="margin:0;">
        <div class="meta-lbl">Username</div>
        <div class="meta-val" id="myAccountUsernameDisplay">${esc(currentUsername)}</div>
      </div>
      <div class="meta-box" style="margin:0;">
        <div class="meta-lbl">Employee ID</div>
        <div class="meta-val">${esc(currentEmpId)}</div>
      </div>
      <div class="meta-box" style="margin:0;">
        <div class="meta-lbl">Role</div>
        <div class="meta-val">${esc(currentRole)}</div>
      </div>
    </div>
  `;

  const inputs = Array.from(panelEl.querySelectorAll('input[type="text"]'));
  const realNameInput = panelEl.querySelector('#editProfileRealName') || inputs[0] || null;
  const usernameInput = panelEl.querySelector('#editProfileUsername') || inputs[1] || null;
  const saveBtn = panelEl.querySelector('#saveAccountDetailsBtn') || panelEl.querySelector('#saveProfileDetailsBtn') || panelEl.querySelector('button.btn-primary');
  const deleteBtn = panelEl.querySelector('#deleteOwnAccountBtn');

  if (deleteBtn) {
    let footerRow = panelEl.querySelector('#myAccountActionsRow');
    if (!footerRow) {
      footerRow = document.createElement('div');
      footerRow.id = 'myAccountActionsRow';
      footerRow.style.display = 'flex';
      footerRow.style.justifyContent = 'flex-end';
      footerRow.style.alignItems = 'center';
      footerRow.style.marginTop = '14px';
      panelEl.appendChild(footerRow);
    }
    if (deleteBtn.parentElement !== footerRow) {
      footerRow.appendChild(deleteBtn);
    }
  }

  if (realNameInput) {
    realNameInput.id = 'editProfileRealName';
    if (document.activeElement !== realNameInput) {
      realNameInput.value = currentRealName;
    }
  }

  if (usernameInput) {
    usernameInput.id = 'editProfileUsername';
    if (document.activeElement !== usernameInput) {
      usernameInput.value = currentUsername;
    }
  }

  if (saveBtn && !saveBtn.dataset.profileBound) {
    saveBtn.dataset.profileBound = '1';
    saveBtn.type = 'button';
    saveBtn.addEventListener('click', async () => {
      const nextRealName = realNameInput ? realNameInput.value.trim() : '';
      const nextUsername = usernameInput ? usernameInput.value.trim() : '';

      if (!nextRealName || !nextUsername) {
        showToast('Both Real Name and Username are required.');
        return;
      }

      const dupUser = USERS_DB.find(
        u => u.id !== ACTIVE_USER.id && String(u.username || '').toLowerCase() === nextUsername.toLowerCase()
      );
      if (dupUser) {
        showToast('That username is already taken by another account.');
        return;
      }

      try {
        const res = await fetch('../api/portal_api.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            action: 'update_profile',
            full_name: nextRealName,
            username: nextUsername
          })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          showToast(data.error || 'Could not save profile changes to database.');
          return;
        }
      } catch (err) {
        showToast('Network error saving profile changes.');
        return;
      }

      ACTIVE_USER.fullName = nextRealName;
      ACTIVE_USER.full_name = nextRealName;
      ACTIVE_USER.username = nextUsername;

      const dbEntry = USERS_DB.find(u => u.id === ACTIVE_USER.id);
      if (dbEntry) {
        dbEntry.fullName = nextRealName;
        dbEntry.full_name = nextRealName;
        dbEntry.username = nextUsername;
      }

      if (window.CURRENT_USER) {
        window.CURRENT_USER.full_name = nextRealName;
        window.CURRENT_USER.username = nextUsername;
      }

      const sidebarNameEl = document.getElementById('sidebarUserName');
      if (sidebarNameEl) sidebarNameEl.textContent = nextRealName;

      if (typeof hydratePortalFromServer === 'function') {
        await hydratePortalFromServer(true);
      }

      renderMyAccountPanel();
      if (typeof syncSessionUI === 'function') syncSessionUI();
      showToast('Saved Real Name and Username to database.');
    });
  }
}

function renderUsersManagement() {
  const tbody = document.getElementById('usersMgmtTableBody');
  if (!tbody) return;

  const isMemberOnly = !isStaffCirculator();
  const headingEl = document.getElementById('usersViewHeading');
  const toolbarEl = document.getElementById('userMgmtToolbar');
  const regMemberBtn = document.getElementById('openRegisterMemberBtn');
  const annBtn = document.getElementById('openAnnouncementModalBtn');
  const membersTabBtn = document.querySelector('#usersSubTabs [data-um-tab="UM_MEMBERS"]');
  const myAccountTabBtn = document.querySelector('#usersSubTabs [data-um-tab="UM_MY_ACCOUNT"]');
  const orgClosureTabBtn = document.getElementById('umOrgClosureTabBtn');
  const membersPanel = document.getElementById('umMembersPanel');
  const myAccountPanel = document.getElementById('umMyAccountPanel');
  const orgClosurePanel = document.getElementById('umOrgClosurePanel');

  if (headingEl) {
    headingEl.textContent = isItAdmin()
      ? 'User Management (All Organizations)'
      : isLibraryAdmin()
        ? `User Management — ${getOrgName(ACTIVE_USER.primaryOrgId)}`
        : 'User Management — My Account';
  }

  if (isMemberOnly) {
    if (regMemberBtn) regMemberBtn.style.display = 'none';
    if (annBtn) annBtn.style.display = 'none';
    if (membersTabBtn) {
      membersTabBtn.style.display = 'none';
      membersTabBtn.classList.remove('active');
    }
    if (myAccountTabBtn) {
      myAccountTabBtn.style.display = '';
      myAccountTabBtn.classList.add('active');
    }
    if (orgClosureTabBtn) {
      orgClosureTabBtn.style.display = 'none';
      orgClosureTabBtn.classList.remove('active');
    }
    if (toolbarEl) toolbarEl.style.display = 'none';
    if (membersPanel) membersPanel.style.display = 'none';
    if (orgClosurePanel) orgClosurePanel.style.display = 'none';
    if (myAccountPanel) myAccountPanel.style.display = 'block';

    renderMyAccountPanel();
    tbody.innerHTML = '';
    return;
  }

  if (regMemberBtn) regMemberBtn.style.display = '';
  if (annBtn) annBtn.style.display = '';
  if (membersTabBtn) membersTabBtn.style.display = '';
  if (myAccountTabBtn) myAccountTabBtn.style.display = '';
  if (orgClosureTabBtn) orgClosureTabBtn.style.display = '';
  if (toolbarEl) toolbarEl.style.display = '';

  const activeTab = document.querySelector('#usersSubTabs .manage-tab-btn.active')?.dataset.umTab || 'UM_MEMBERS';
  if (activeTab === 'UM_MY_ACCOUNT') {
    if (membersPanel) membersPanel.style.display = 'none';
    if (orgClosurePanel) orgClosurePanel.style.display = 'none';
    if (myAccountPanel) myAccountPanel.style.display = 'block';
    renderMyAccountPanel();
  } else if (activeTab === 'UM_ORG_CLOSURE') {
    if (membersPanel) membersPanel.style.display = 'none';
    if (myAccountPanel) myAccountPanel.style.display = 'none';
    if (orgClosurePanel) orgClosurePanel.style.display = 'block';
  } else {
    if (membersPanel) membersPanel.style.display = 'block';
    if (myAccountPanel) myAccountPanel.style.display = 'none';
    if (orgClosurePanel) orgClosurePanel.style.display = 'none';
  }

  if (userOrgFilter && userOrgSearchInput) {
    const allowedOrgs = isItAdmin() ? ORGANIZATIONS : ORGANIZATIONS.filter(o => o.orgId === ACTIVE_USER.primaryOrgId);
    if (allowedOrgs.length === 1) {
      userOrgFilter.value = allowedOrgs[0].orgId;
      userOrgSearchInput.value = allowedOrgs[0].name;
      userOrgSearchInput.readOnly = true;
    } else {
      userOrgSearchInput.readOnly = false;
      if (userOrgFilter.value && !allowedOrgs.some(o => o.orgId === userOrgFilter.value)) {
        userOrgFilter.value = '';
      }
      if (document.activeElement !== userOrgSearchInput) {
        userOrgSearchInput.value = userOrgFilter.value ? getOrgName(userOrgFilter.value) : 'All Organizations';
      }
    }
    renderUserOrgDropdownOptions(document.activeElement === userOrgSearchInput ? userOrgSearchInput.value : '');
  }

  const q = userSearchInput ? userSearchInput.value.trim().toLowerCase() : '';
  const selectedOrg = userOrgFilter ? userOrgFilter.value : '';
  const stFilter = userStatusFilter ? userStatusFilter.value : '';

  const rows = [];
  USERS_DB.forEach(user => {
    user.memberships.forEach(mem => {
      if (isLibraryAdmin() && mem.orgId !== ACTIVE_USER.primaryOrgId) return;
      if (selectedOrg && mem.orgId !== selectedOrg) return;
      if (stFilter && mem.status !== stFilter) return;

      const org = getOrgById(mem.orgId);
      if (!org) return;

      if (q) {
        const hay = `${user.id} ${user.fullName} ${user.username || ''} ${user.email} ${user.role} ${org.name} ${mem.status}`.toLowerCase();
        if (!hay.includes(q)) return;
      }

      rows.push({ user, mem, org });
    });
  });

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:26px; color:#686270;">No members or applicants found for this organization.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map(({ user, mem, org }) => {
    const isPending = mem.status === 'Pending';
    const hasAnyActiveOrg = user.memberships.some(m => m.status === 'Active');
    const isAlreadyThisOrgLibAdmin = user.role === 'library_admin' && (org.libAdminId === user.id || user.primaryOrgId === org.orgId);
    const effectiveOrgRoleLabel = user.role === 'it_admin'
      ? 'IT ADMIN'
      : isAlreadyThisOrgLibAdmin
        ? 'LIBRARY ADMIN'
        : 'MEMBER';

    const canPromoteToLibAdmin =
      !isPending &&
      user.id !== ACTIVE_USER.id &&
      user.role !== 'it_admin' &&
      !isAlreadyThisOrgLibAdmin &&
      (isItAdmin() || (isLibraryAdmin() && org.orgId === ACTIVE_USER.primaryOrgId));

    const canPromoteToItAdmin =
      !isPending &&
      user.id !== ACTIVE_USER.id &&
      isItAdmin() &&
      user.role !== 'it_admin' &&
      hasAnyActiveOrg;

    const actionHtml = isPending
      ? `<div style="display:flex; flex-wrap:wrap; gap:6px;">
          <button type="button" class="action-btn" data-approve-member-user="${esc(user.id)}" data-approve-member-org="${esc(org.orgId)}">Approve</button>
          <button type="button" class="btn-return" style="height:30px; padding:0 10px; font-size:0.75rem;" data-remove-member-user="${esc(user.id)}" data-remove-member-org="${esc(org.orgId)}">Decline</button>
        </div>`
      : user.id === ACTIVE_USER.id
        ? `<span style="font-size:0.78rem; color:#686270;">Current Account</span>`
        : `<div style="display:flex; flex-wrap:wrap; gap:6px;">
            ${canPromoteToLibAdmin ? `<button type="button" class="action-btn" style="border-color:#7c3aed; color:#5b21b6;" data-promote-libadmin-user="${esc(user.id)}" data-promote-libadmin-org="${esc(org.orgId)}">Make Library Admin</button>` : ''}
            ${canPromoteToItAdmin ? `<button type="button" class="action-btn" style="border-color:#2563eb; color:#1d4ed8;" data-promote-itadmin-user="${esc(user.id)}" data-promote-itadmin-org="${esc(org.orgId)}">Make IT Admin</button>` : ''}
            <button type="button" class="btn-return" style="height:30px; padding:0 10px; font-size:0.75rem;" data-remove-member-user="${esc(user.id)}" data-remove-member-org="${esc(org.orgId)}">Remove</button>
          </div>`;

    return `
      <tr>
        <td><span class="book-code">${esc(user.id)}</span></td>
        <td><span class="pill st-available">${esc(effectiveOrgRoleLabel)}</span></td>
        <td>
          <strong>${esc(user.fullName)}</strong>
          <span class="isbn-sub">${esc(user.username ? `@${user.username} • ` : '')}${esc(user.email)}</span>
        </td>
        <td>${esc(org.name)}</td>
        <td><span class="pill ${org.visibility === 'public' ? 'st-available' : 'st-low'}">${esc(org.visibility.toUpperCase())}</span></td>
        <td><span class="pill ${isPending ? 'st-low' : 'st-available'}">${esc(mem.status.toUpperCase())}</span></td>
        <td>${actionHtml}</td>
      </tr>
    `;
  }).join('');
}

[userSearchInput, userStatusFilter].forEach(el => {
  if (!el) return;
  el.addEventListener('input', renderUsersManagement);
  el.addEventListener('change', renderUsersManagement);
});

userOrgSearchInput?.addEventListener('click', () => {
  if (userOrgSearchInput.readOnly) return;
  if (userOrgDropdownList?.classList.contains('open')) closeUserOrgDropdown();
  else { userOrgSearchInput.select(); openUserOrgDropdown(); }
});

userOrgSearchInput?.addEventListener('focus', () => {
  if (userOrgSearchInput.readOnly) return;
  userOrgSearchInput.select();
  openUserOrgDropdown();
});

userOrgSearchInput?.addEventListener('input', () => {
  if (userOrgSearchInput.readOnly) return;
  if (!userOrgDropdownList.classList.contains('open')) {
    userOrgDropdownList.classList.add('open');
    userOrgSearchInput.setAttribute('aria-expanded', 'true');
  }
  renderUserOrgDropdownOptions(userOrgSearchInput.value);
});

userOrgDropdownList?.addEventListener('click', (e) => {
  const opt = e.target.closest('[data-user-org-val]');
  if (!opt || !userOrgFilter || !userOrgSearchInput) return;
  userOrgFilter.value = opt.dataset.userOrgVal;
  userOrgSearchInput.value = opt.dataset.userOrgLabel;
  userOrgDropdownList.classList.remove('open');
  userOrgSearchInput.setAttribute('aria-expanded', 'false');
  renderUsersManagement();
});

document.getElementById('usersMgmtTableBody')?.addEventListener('click', (e) => {
  const appBtn = e.target.closest('[data-approve-member-user]');
  if (appBtn) {
    const user = USERS_DB.find(u => u.id === appBtn.dataset.approveMemberUser);
    const org = getOrgById(appBtn.dataset.approveMemberOrg);
    const mem = user && user.memberships.find(m => m.orgId === appBtn.dataset.approveMemberOrg);
    if (mem && org) {
      openConfirmActionModal({
        title: 'Approve Member Application?',
        subtitle: 'Are you sure you want to grant this user borrowing access? Double-check the applicant details:',
        confirmLabel: 'Yes, Approve Member',
        detailsHtml: `
          <div><strong>Applicant Name:</strong> ${esc(user.fullName)} (${esc(user.id)})</div>
          <div><strong>Username / Email:</strong> ${esc(user.username)} &bull; ${esc(user.email)}</div>
          <div><strong>Account Role:</strong> ${esc(user.role.replace('_', ' ').toUpperCase())}</div>
          <hr style="border:none; border-top:1px dashed #d8ccd3; margin:8px 0;">
          <div><strong>Target Library:</strong> ${esc(org.name)} (${esc(org.siteCode)})</div>
          <div><strong>Current Status:</strong> ${esc(mem.status.toUpperCase())} &rarr; <strong>ACTIVE MEMBER</strong></div>
          <div><strong>Approved By:</strong> ${esc(ACTIVE_USER.fullName)} (${esc(ACTIVE_USER.id)})</div>
        `,
        onConfirm: async () => {
          try {
            const res = await fetch('../api/portal_api.php', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify({
                action: 'approve_member_application',
                employee_id: user.id,
                org_code: org.orgId
              })
            });
            const data = await res.json();
            if (!data.ok) {
              showToast(data.error || 'Failed to approve member application.');
              return;
            }
          } catch (err) {
            showToast('Network error approving member application.');
            return;
          }

          mem.status = 'Active';
          renderUsersManagement();
          await pushUserNotification({
            type: 'update',
            targetUserId: user.id,
            targetOrgId: org.orgId,
            title: `Membership Approved: ${org.name}`,
            message: `Your membership application to ${org.name} has been approved. You can now borrow and reserve books.`
          });
          if (typeof hydratePortalFromServer === 'function') await hydratePortalFromServer();
          renderUsersManagement();
          showToast(`Approved ${user.fullName} as an active Member of ${org.name}.`);
        }
      });
    }
    return;
  }

  const libAdminBtn = e.target.closest('[data-promote-libadmin-user]');
  if (libAdminBtn) {
    const user = USERS_DB.find(u => u.id === libAdminBtn.dataset.promoteLibadminUser);
    const org = getOrgById(libAdminBtn.dataset.promoteLibadminOrg);
    const mem = user && org && user.memberships.find(m => m.orgId === org.orgId && m.status === 'Active');

    if (!user || !org || !mem) {
      showToast('User must be an Active member of that library first.');
      return;
    }
    if (!isItAdmin() && !(isLibraryAdmin() && org.orgId === ACTIVE_USER.primaryOrgId)) {
      showToast('You can only assign Library Admins for your own assigned library.');
      return;
    }
    if (user.role === 'it_admin') {
      showToast('Global IT Admins already have full access to all libraries.');
      return;
    }

    const previousAdmin = USERS_DB.find(u => u.id === org.libAdminId && u.id !== user.id);

    openConfirmActionModal({
      title: 'Promote to Library Admin?',
      subtitle: 'Confirm assigning this active member as a Library Admin for this library:',
      confirmLabel: 'Yes, Make Library Admin',
      detailsHtml: `
        <div><strong>Full Name:</strong> ${esc(user.fullName)} (${esc(user.id)})</div>
        <div><strong>Username:</strong> ${esc(user.username)}</div>
        <div><strong>Email:</strong> ${esc(user.email)}</div>
        <hr style="border:none; border-top:1px dashed #d8ccd3; margin:8px 0;">
        <div><strong>Assigned Library:</strong> ${esc(org.name)} (${esc(org.siteCode)})</div>
        <div><strong>Role Change:</strong> ${esc(user.role.replace('_', ' ').toUpperCase())} &rarr; <strong>LIBRARY ADMIN</strong></div>
        <div><strong>Authorized By:</strong> ${esc(ACTIVE_USER.fullName)} (${esc(ACTIVE_USER.id)})</div>
        ${previousAdmin ? `<div style="margin-top:6px; color:#686270;"><strong>Note:</strong> ${esc(previousAdmin.fullName)} will remain an active member/staff of ${esc(org.name)}.</div>` : ''}
      `,
      onConfirm: () => {
        user.role = 'library_admin';
        if (!user.primaryOrgId) user.primaryOrgId = org.orgId;
        org.libAdminId = user.id;

        pushUserNotification({
          type: 'update',
          targetUserId: user.id,
          targetOrgId: org.orgId,
          title: `Promoted to Library Admin: ${org.name}`,
          message: `You have been promoted to Library Admin for ${org.name} by ${ACTIVE_USER.fullName}.`
        });

        recordAuditLog({
          orgId: org.orgId,
          category: 'MEMBERSHIP',
          action: 'PROMOTED_LIBRARY_ADMIN',
          targetId: user.id,
          details: `Promoted ${user.fullName} (${user.id}) to Library Admin for ${org.name}.`
        });

        renderUsersManagement();
        renderLibraryDirectory();
        showToast(`${user.fullName} is now a Library Admin of ${org.name}.`);
      }
    });
    return;
  }

  const itAdminBtn = e.target.closest('[data-promote-itadmin-user]');
  if (itAdminBtn) {
    if (!isItAdmin()) {
      showToast('Only an IT Admin can promote another user to IT Admin.');
      return;
    }
    const user = USERS_DB.find(u => u.id === itAdminBtn.dataset.promoteItadminUser);
    const sourceOrg = getOrgById(itAdminBtn.dataset.promoteItadminOrg);
    const hasActiveMembership = user && user.memberships.some(m => m.status === 'Active');

    if (!user || !hasActiveMembership) {
      showToast('User must have an Active membership in at least one library first.');
      return;
    }

    openConfirmActionModal({
      title: 'Promote to Global IT Admin?',
      subtitle: 'Confirm granting full multi-organization IT Admin privileges to this user:',
      confirmLabel: 'Yes, Make IT Admin',
      detailsHtml: `
        <div><strong>Full Name:</strong> ${esc(user.fullName)} (${esc(user.id)})</div>
        <div><strong>Username:</strong> ${esc(user.username)}</div>
        <div><strong>Email:</strong> ${esc(user.email)}</div>
        <hr style="border:none; border-top:1px dashed #d8ccd3; margin:8px 0;">
        <div><strong>Active Libraries:</strong> ${esc(user.memberships.filter(m => m.status === 'Active').map(m => getOrgName(m.orgId)).join(', '))}</div>
        <div><strong>Role Change:</strong> ${esc(user.role.replace('_', ' ').toUpperCase())} &rarr; <strong>IT ADMIN (GLOBAL)</strong></div>
        <div><strong>Authorized By:</strong> ${esc(ACTIVE_USER.fullName)} (${esc(ACTIVE_USER.id)})</div>
        <div style="margin-top:6px; color:#686270;">Grants full administrative access across all registered building libraries.</div>
      `,
      onConfirm: () => {
        user.role = 'it_admin';
        if (!user.primaryOrgId && sourceOrg) user.primaryOrgId = sourceOrg.orgId;
        ORGANIZATIONS.forEach(o => {
          const existing = user.memberships.find(m => m.orgId === o.orgId);
          if (existing) existing.status = 'Active';
          else user.memberships.push({ orgId: o.orgId, status: 'Active' });
        });

        pushUserNotification({
          type: 'update',
          targetUserId: user.id,
          targetOrgId: sourceOrg ? sourceOrg.orgId : null,
          title: 'Promoted to Global IT Admin',
          message: `You have been promoted to Global IT Admin by ${ACTIVE_USER.fullName}. You now have access to all organization portals.`
        });

        recordAuditLog({
          orgId: sourceOrg ? sourceOrg.orgId : (ACTIVE_USER.primaryOrgId || 'ORG-LRN'),
          category: 'MEMBERSHIP',
          action: 'PROMOTED_IT_ADMIN',
          targetId: user.id,
          details: `Promoted ${user.fullName} (${user.id}) to Global IT Admin.`
        });

        renderUsersManagement();
        renderLibraryDirectory();
        showToast(`${user.fullName} is now a Global IT Admin.`);
      }
    });
    return;
  }

  const remBtn = e.target.closest('[data-remove-member-user]');
  if (remBtn) {
    const user = USERS_DB.find(u => u.id === remBtn.dataset.removeMemberUser);
    if (!user) return;
    const idx = user.memberships.findIndex(m => m.orgId === remBtn.dataset.removeMemberOrg);
    if (idx !== -1) {
      const targetOrgId = user.memberships[idx].orgId;
      const wasPending = user.memberships[idx].status === 'Pending';
      const removedOrg = getOrgName(targetOrgId);
      user.memberships.splice(idx, 1);
      recordAuditLog({
        orgId: targetOrgId,
        category: 'MEMBERSHIP',
        action: wasPending ? 'DECLINED_APPLICANT' : 'REMOVED_MEMBER',
        targetId: user.id,
        details: `${wasPending ? 'Declined application of' : 'Removed'} ${user.fullName} (${user.id}) from ${removedOrg}.`
      });
      renderUsersManagement();
      showToast(`Removed ${user.fullName} from ${removedOrg}.`);
    }
  }
});

// Register Member Directly Modal
const registerMemberOverlay = document.getElementById('registerMemberOverlay');

function isOrgApprovedForOnboarding(org) {
  if (!org) return false;
  if (org.isActive === undefined || org.isActive === null) return true;
  return Number(org.isActive) === 1 || org.isActive === true;
}

function openRegisterMemberModal() {
  if (!isStaffCirculator()) return;
  const orgSelect = document.getElementById('regMemberOrgSelect');
  const allowedOrgs = (isItAdmin() ? ORGANIZATIONS : ORGANIZATIONS.filter(o => o.orgId === ACTIVE_USER.primaryOrgId))
    .filter(o => isOrgApprovedForOnboarding(o));

  if (!allowedOrgs.length) {
    showToast('Your organization is still pending IT Admin approval. You cannot add users until it is approved.');
    return;
  }

  orgSelect.innerHTML = allowedOrgs.map(o => `<option value="${esc(o.orgId)}">${esc(o.name)} (${o.visibility.toUpperCase()})</option>`).join('');
  registerMemberOverlay.classList.add('open');
  registerMemberOverlay.setAttribute('aria-hidden', 'false');
}

function closeRegisterMemberModal() {
  registerMemberOverlay.classList.remove('open');
  registerMemberOverlay.setAttribute('aria-hidden', 'true');
}

document.getElementById('openRegisterMemberBtn')?.addEventListener('click', openRegisterMemberModal);
document.getElementById('closeRegisterMemberBtn')?.addEventListener('click', closeRegisterMemberModal);
registerMemberOverlay?.addEventListener('click', (e) => { if (e.target === registerMemberOverlay) closeRegisterMemberModal(); });

document.getElementById('registerMemberForm')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const orgId = document.getElementById('regMemberOrgSelect').value;
  const targetOrg = getOrgById(orgId);
  if (!isOrgApprovedForOnboarding(targetOrg)) {
    showToast('This organization is still pending IT Admin approval. Users cannot be added yet.');
    return;
  }
  const fullName = document.getElementById('regMemberNameInput').value.trim();
  const email = document.getElementById('regMemberEmailInput').value.trim();
  const username = document.getElementById('regMemberUsernameInput').value.trim();

  let user = USERS_DB.find(u => u.email.toLowerCase() === email.toLowerCase());
  if (!user) {
    user = {
      id: 'EMP-' + (1001 + USERS_DB.length),
      fullName,
      username,
      email,
      role: 'member',
      primaryOrgId: orgId,
      memberships: []
    };
    USERS_DB.push(user);
  }

  const existingMem = user.memberships.find(m => m.orgId === orgId);
  if (existingMem) existingMem.status = 'Active';
  else user.memberships.push({ orgId, status: 'Active' });

  recordAuditLog({
    orgId,
    category: 'MEMBERSHIP',
    action: 'REGISTERED_MEMBER',
    targetId: user.id,
    details: `Registered ${user.fullName} (${user.id}) directly into ${getOrgName(orgId)}.`
  });

  e.target.reset();
  closeRegisterMemberModal();
  renderUsersManagement();
  showToast(`Registered ${user.fullName} as a Member of ${getOrgName(orgId)}.`);
});

// Notifications & Role-Scoped Announcements
function getVisibleNotificationsForActiveUser() {
  pruneNotificationsForUser(ACTIVE_USER.id);
  return NOTIFICATIONS_DB.filter(n => isNotificationTargetedToUser(n, ACTIVE_USER));
}

function renderNotifications() {
  const badge = document.getElementById('notifUnreadBadge');
  const container = document.getElementById('notifListContainer');
  if (!badge || !container) return;

  const list = getVisibleNotificationsForActiveUser();
  const unreadCount = list.filter(n => !n.readBy.includes(ACTIVE_USER.id)).length;

  if (unreadCount > 0) {
    badge.style.display = 'inline-flex';
    badge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
  } else {
    badge.style.display = 'none';
  }

  if (!list.length) {
    container.innerHTML = `<div class="notif-empty">No announcements or official notices for this account.</div>`;
    return;
  }

  container.innerHTML = list.map(n => {
    const isUnread = !n.readBy.includes(ACTIVE_USER.id);
    return `
      <div class="notif-item ${isUnread ? 'unread' : ''} ${n.type === 'takedown' ? 'takedown' : ''}" data-notif-id="${esc(n.id)}">
        <div class="notif-item-top">
          <span class="notif-tag ${esc(n.type)}">${esc(n.type)}</span>
          <span class="notif-time">${esc(n.createdAt)}</span>
        </div>
        <div class="notif-item-title">${esc(n.title)}</div>
        <div class="notif-item-body">${esc(n.message)}</div>
        <div class="notif-item-sender">From: ${esc(n.senderName)}</div>
      </div>
    `;
  }).join('');
}

const notifBellBtn = document.getElementById('notifBellBtn');
const notifPopover = document.getElementById('notifPopover');

notifBellBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  const isOpen = notifPopover.style.display === 'block';
  notifPopover.style.display = isOpen ? 'none' : 'block';
  if (!isOpen) renderNotifications();
});

document.getElementById('notifListContainer')?.addEventListener('click', (e) => {
  const item = e.target.closest('[data-notif-id]');
  if (!item) return;
  const n = NOTIFICATIONS_DB.find(x => x.id === item.dataset.notifId);
  if (n) {
    n.readBy = n.readBy || [];
    if (!n.readBy.includes(ACTIVE_USER.id)) {
      n.readBy.push(ACTIVE_USER.id);
    }
    if (typeof persistNotifStateForUser === 'function') {
      persistNotifStateForUser(ACTIVE_USER.id);
    }
    renderNotifications();
  }
});

document.getElementById('notifMarkAllReadBtn')?.addEventListener('click', () => {
  getVisibleNotificationsForActiveUser().forEach(n => {
    n.readBy = n.readBy || [];
    if (!n.readBy.includes(ACTIVE_USER.id)) n.readBy.push(ACTIVE_USER.id);
  });
  if (typeof persistNotifStateForUser === 'function') {
    persistNotifStateForUser(ACTIVE_USER.id);
  }
  renderNotifications();
  showToast('All notifications marked as read.');
});

document.getElementById('notifClearAllBtn')?.addEventListener('click', async () => {
  const visible = getVisibleNotificationsForActiveUser();
  const ids = visible.map(n => n.id);
  visible.forEach(n => {
    n.dismissedBy = n.dismissedBy || [];
    if (!n.dismissedBy.includes(ACTIVE_USER.id)) n.dismissedBy.push(ACTIVE_USER.id);
  });
  if (typeof persistNotifStateForUser === 'function') {
    persistNotifStateForUser(ACTIVE_USER.id);
  }
  renderNotifications();
  showToast('Cleared all notifications.');

  try {
    await fetch('../api/portal_api.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ action: 'clear_notifications', notif_ids: ids })
    });
  } catch (err) {
    console.error('Failed to sync cleared notifications to server:', err);
  }
});

const THEME_STORAGE_KEY = 'librahub_dark_mode';

function applyDarkMode(enabled, persist = true) {
  const isDark = Boolean(enabled);
  document.documentElement.classList.toggle('dark-mode', isDark);

  const btn = document.getElementById('darkModeToggleBtn');
  const label = document.getElementById('darkModeToggleLabel');
  if (btn) btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
  if (label) label.textContent = isDark ? 'Light Mode' : 'Dark Mode';

  if (persist) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? '1' : '0');
    } catch (e) {}
  }
}

document.addEventListener('DOMContentLoaded', () => {
  let savedPref = false;
  try {
    savedPref = localStorage.getItem(THEME_STORAGE_KEY) === '1';
  } catch (e) {}
  applyDarkMode(savedPref, false);

  document.getElementById('darkModeToggleBtn')?.addEventListener('click', () => {
    const currentlyDark = document.documentElement.classList.contains('dark-mode');
    applyDarkMode(!currentlyDark, true);
  });
});

// Portal Settings Modal, Color Themes & Dark Mode (All Roles)
const PORTAL_THEME_KEY = 'librahub_dark_mode';
const PORTAL_COLOR_THEME_KEY = 'librahub_color_theme';
const PORTAL_ANIM_BG_KEY = 'librahub_anim_bg';
const ALLOWED_COLOR_THEMES = ['plum', 'ocean', 'emerald', 'amber'];

function getSavedDarkPref() {
  try {
    return localStorage.getItem(PORTAL_THEME_KEY) === '1';
  } catch (err) {
    return false;
  }
}

function getSavedColorTheme() {
  try {
    const val = (localStorage.getItem(PORTAL_COLOR_THEME_KEY) || 'plum').toLowerCase();
    return ALLOWED_COLOR_THEMES.includes(val) ? val : 'plum';
  } catch (err) {
    return 'plum';
  }
}

function getSavedAnimBgPref() {
  try {
    const val = localStorage.getItem(PORTAL_ANIM_BG_KEY);
    return val === null ? true : val === '1';
  } catch (err) {
    return true;
  }
}

function applyPortalAppearance(darkEnabled, colorTheme, animBgEnabled = getSavedAnimBgPref(), persist = true) {
  const isDark = Boolean(darkEnabled);
  const themeName = ALLOWED_COLOR_THEMES.includes(colorTheme) ? colorTheme : 'plum';
  const isAnim = Boolean(animBgEnabled);

  document.documentElement.classList.toggle('dark-mode', isDark);
  document.documentElement.classList.toggle('static-bg', !isAnim);
  document.documentElement.setAttribute('data-theme', themeName);

  const toggleEl = document.getElementById('settingsDarkModeToggle');
  if (toggleEl) toggleEl.checked = isDark;

  const animToggleEl = document.getElementById('settingsAnimBgToggle');
  if (animToggleEl) animToggleEl.checked = isAnim;

  document.querySelectorAll('#themeSwatchGrid [data-color-theme]').forEach((btn) => {
    const isSelected = btn.getAttribute('data-color-theme') === themeName;
    btn.classList.toggle('active', isSelected);
    btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
  });

  if (persist) {
    try {
      localStorage.setItem(PORTAL_THEME_KEY, isDark ? '1' : '0');
      localStorage.setItem(PORTAL_COLOR_THEME_KEY, themeName);
      localStorage.setItem(PORTAL_ANIM_BG_KEY, isAnim ? '1' : '0');
    } catch (err) {}
  }
}

function openPortalSettingsModal() {
  const overlay = document.getElementById('portalSettingsOverlay');
  if (!overlay) return;
  const isDark = document.documentElement.classList.contains('dark-mode') || getSavedDarkPref();
  const themeName = document.documentElement.getAttribute('data-theme') || getSavedColorTheme();
  const isAnim = !document.documentElement.classList.contains('static-bg');
  applyPortalAppearance(isDark, themeName, isAnim, false);
  overlay.classList.add('open');
  overlay.setAttribute('aria-hidden', 'false');
}

function closePortalSettingsModal() {
  const overlay = document.getElementById('portalSettingsOverlay');
  if (!overlay) return;
  if (document.activeElement && overlay.contains(document.activeElement)) {
    document.activeElement.blur();
  }
  overlay.classList.remove('open');
  overlay.setAttribute('aria-hidden', 'true');
}

function bindSettingsTriggers() {
  const explicitBtn = document.getElementById('openSettingsModalBtn');
  if (explicitBtn && !explicitBtn.dataset.settingsBound) {
    explicitBtn.dataset.settingsBound = '1';
    explicitBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openPortalSettingsModal();
    });
  }

  document.querySelectorAll('.topbar .nav-action').forEach((btn) => {
    if (btn.dataset.settingsBound) return;
    const labelText = (btn.textContent || '').trim().toLowerCase();
    if (labelText === 'settings') {
      btn.dataset.settingsBound = '1';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openPortalSettingsModal();
      });
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  applyPortalAppearance(getSavedDarkPref(), getSavedColorTheme(), getSavedAnimBgPref(), false);
  (() => {
  const shapes = [
    { el: document.getElementById('dvdBookShape'), x: 90, y: 120, vx: 1.15, vy: 0.9 },
    { el: document.getElementById('dvdBookmarkShape'), x: 520, y: 260, vx: -1.0, vy: 1.05 },
    { el: document.getElementById('dvdStackShape'), x: 260, y: 420, vx: 0.95, vy: -1.1 },
    { el: document.getElementById('dvdLensShape'), x: 760, y: 160, vx: -1.1, vy: -0.85 }
  ].filter((item) => item.el);

  if (!shapes.length) return;

  function renderPositions() {
    shapes.forEach((s) => {
      s.el.style.transform = `translate3d(${Math.round(s.x)}px, ${Math.round(s.y)}px, 0)`;
    });
  }

  renderPositions();

  function step() {
    const isStatic = document.documentElement.classList.contains('static-bg');
    if (!isStatic) {
      const vw = document.documentElement.clientWidth || window.innerWidth;
      const vh = document.documentElement.clientHeight || window.innerHeight;
      const topOffset = 68;
      const bottomMargin = 12;

      shapes.forEach((s) => {
        const w = s.el.offsetWidth || 124;
        const h = s.el.offsetHeight || 124;
        const minX = 8;
        const maxX = Math.max(minX, vw - w - 12);
        const maxY = Math.max(topOffset, vh - h - bottomMargin);

        s.x += s.vx;
        s.y += s.vy;

        if (s.x < minX) {
          s.x = minX;
          s.vx = Math.abs(s.vx);
        } else if (s.x > maxX) {
          s.x = maxX;
          s.vx = -Math.abs(s.vx);
        }

        if (s.y < topOffset) {
          s.y = topOffset;
          s.vy = Math.abs(s.vy);
        } else if (s.y > maxY) {
          s.y = maxY;
          s.vy = -Math.abs(s.vy);
        }
      });

      renderPositions();
    }

    requestAnimationFrame(step);
  }

  requestAnimationFrame(step);
})();

  bindSettingsTriggers();
  setTimeout(bindSettingsTriggers, 250);

  document.getElementById('closeSettingsModalBtn')?.addEventListener('click', closePortalSettingsModal);
  document.getElementById('doneSettingsModalBtn')?.addEventListener('click', closePortalSettingsModal);

  document.getElementById('portalSettingsOverlay')?.addEventListener('click', (e) => {
    if (e.target.id === 'portalSettingsOverlay') closePortalSettingsModal();
  });

  document.getElementById('settingsDarkModeToggle')?.addEventListener('change', (e) => {
    const activeTheme = document.documentElement.getAttribute('data-theme') || getSavedColorTheme();
    const isAnim = !document.documentElement.classList.contains('static-bg');
    applyPortalAppearance(e.target.checked, activeTheme, isAnim, true);
  });

  document.getElementById('settingsAnimBgToggle')?.addEventListener('change', (e) => {
    const isDark = document.documentElement.classList.contains('dark-mode');
    const activeTheme = document.documentElement.getAttribute('data-theme') || getSavedColorTheme();
    applyPortalAppearance(isDark, activeTheme, e.target.checked, true);
  });

  document.getElementById('themeSwatchGrid')?.addEventListener('click', (e) => {
    const swatchBtn = e.target.closest('[data-color-theme]');
    if (!swatchBtn) return;
    const nextTheme = swatchBtn.getAttribute('data-color-theme');
    const isDark = document.documentElement.classList.contains('dark-mode');
    const isAnim = !document.documentElement.classList.contains('static-bg');
    applyPortalAppearance(isDark, nextTheme, isAnim, true);
  });
});

document.addEventListener('click', (e) => {
  if (userOrgComboWrap && !userOrgComboWrap.contains(e.target) && userOrgDropdownList?.classList.contains('open')) {
    closeUserOrgDropdown();
  }
  if (notifPopover && !notifPopover.contains(e.target) && !notifBellBtn?.contains(e.target)) {
    notifPopover.style.display = 'none';
  }
});

// Announcement / Notice Composer Modal
const announcementModalOverlay = document.getElementById('announcementModalOverlay');
const annAudienceSelect = document.getElementById('annAudience');
const annTargetOrgGroup = document.getElementById('annTargetOrgGroup');
const annTargetOrgSelect = document.getElementById('annTargetOrg');
const annTargetUserGroup = document.getElementById('annTargetUserGroup');
const annTargetUserSelect = document.getElementById('annTargetUser');

function syncAnnouncementTargetInputs() {
  const mode = annAudienceSelect.value;

  if (isItAdmin()) {
    annTargetOrgGroup.style.display = (mode === 'single_org_admin' || mode === 'single_user') ? 'flex' : 'none';
    annTargetUserGroup.style.display = mode === 'single_user' ? 'flex' : 'none';

    const chosenOrgId = annTargetOrgSelect.value;
    const matchedOrgUsers = USERS_DB.filter(u =>
      u.id !== ACTIVE_USER.id && (
        u.primaryOrgId === chosenOrgId ||
        (u.memberships || []).some(m => m.orgId === chosenOrgId && String(m.status || '').toLowerCase() === 'active')
      )
    );
    const fallbackAllUsers = USERS_DB.filter(u => u.id !== ACTIVE_USER.id);
    const candidateUsers = matchedOrgUsers.length ? matchedOrgUsers : fallbackAllUsers;

    annTargetUserSelect.innerHTML = candidateUsers.length
      ? candidateUsers.map(u => `<option value="${esc(u.id)}">${esc(u.fullName)} (${esc(u.username || u.id)}) — [${esc(u.role.replace('_', ' ').toUpperCase())}]</option>`).join('')
      : `<option value="">No users found</option>`;
  } else if (isLibraryAdmin()) {
    const myOrgId = ACTIVE_USER.primaryOrgId;
    annTargetOrgGroup.style.display = 'none';
    annTargetUserGroup.style.display = mode === 'single_user' ? 'flex' : 'none';

    const myMembers = USERS_DB.filter(u =>
      u.id !== ACTIVE_USER.id && (
        u.primaryOrgId === myOrgId ||
        (u.memberships || []).some(m => m.orgId === myOrgId && String(m.status || '').toLowerCase() === 'active')
      )
    );
    const pool = myMembers.length ? myMembers : USERS_DB.filter(u => u.id !== ACTIVE_USER.id && u.role === 'member');
    annTargetUserSelect.innerHTML = pool.length
      ? pool.map(u => `<option value="${esc(u.id)}">${esc(u.fullName)} (${esc(u.username || u.id)})</option>`).join('')
      : `<option value="">No users available</option>`;
  }
}

async function openAnnouncementModal() {
  if (!isStaffCirculator()) return;
  if (typeof hydratePortalFromServer === 'function') {
    await hydratePortalFromServer(true);
  }

  if (isItAdmin()) {
    annAudienceSelect.innerHTML = `
      <option value="all_org_admins">All Companies / Organizations (Library Admins)</option>
      <option value="single_org_admin">One Specific Company (Company Library Admin)</option>
      <option value="single_user">One Specific User (From a Company)</option>
      <option value="all_users">All Users on the Site (Site Maintenance / Global)</option>
    `;
  } else {
    annAudienceSelect.innerHTML = `
      <option value="org_members">All Users Signed Up to My Library (${esc(getOrgName(ACTIVE_USER.primaryOrgId))})</option>
      <option value="single_user">One Specific User in My Library</option>
    `;
  }

  annTargetOrgSelect.innerHTML = ORGANIZATIONS.map(o =>
    `<option value="${esc(o.orgId)}" ${o.orgId === SELECTED_PORTAL_ORG_ID ? 'selected' : ''}>${esc(o.name)} (${esc(o.siteCode)})</option>`
  ).join('');

  syncAnnouncementTargetInputs();
  announcementModalOverlay.classList.add('open');
  announcementModalOverlay.setAttribute('aria-hidden', 'false');
}

function closeAnnouncementModal() {
  if (!announcementModalOverlay) return;
  if (document.activeElement && announcementModalOverlay.contains(document.activeElement)) {
    document.activeElement.blur();
  }
  announcementModalOverlay.classList.remove('open');
  announcementModalOverlay.setAttribute('aria-hidden', 'true');
}

document.getElementById('openAnnouncementModalBtn')?.addEventListener('click', openAnnouncementModal);
document.getElementById('closeAnnouncementModalBtn')?.addEventListener('click', closeAnnouncementModal);
announcementModalOverlay?.addEventListener('click', (e) => { if (e.target === announcementModalOverlay) closeAnnouncementModal(); });
annAudienceSelect?.addEventListener('change', syncAnnouncementTargetInputs);
annTargetOrgSelect?.addEventListener('change', syncAnnouncementTargetInputs);

let isSendingNotice = false;

document.getElementById('announcementForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (isSendingNotice) return;

  const submitBtn = e.target.querySelector('button[type="submit"]');
  const type = document.getElementById('annNoticeType').value;
  const scope = annAudienceSelect.value;
  const title = document.getElementById('annTitle').value.trim();
  const message = document.getElementById('annMessage').value.trim();
  if (!title || !message) return;

  const targetOrgCode = isItAdmin()
    ? ((scope === 'single_org_admin' || scope === 'single_user') ? annTargetOrgSelect.value : '')
    : (ACTIVE_USER.primaryOrgId || '');

  const targetEmployeeId = scope === 'single_user' ? annTargetUserSelect.value : '';
  if (scope === 'single_user' && !targetEmployeeId) {
    showToast('Select a valid recipient user first.');
    return;
  }

  isSendingNotice = true;
  if (submitBtn) submitBtn.disabled = true;

  try {
    const res = await fetch('../api/portal_api.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        action: 'send_notification',
        notice_type: type,
        scope,
        target_org_code: targetOrgCode,
        target_employee_id: targetEmployeeId,
        title,
        message
      })
    });
    const data = await res.json();
    if (!data.ok) {
      showToast(data.error || 'Failed to send notice.');
      return;
    }

    e.target.reset();
    closeAnnouncementModal();
    if (typeof hydratePortalFromServer === 'function') await hydratePortalFromServer(true);
    renderNotifications();
    showToast(`Sent "${title}" (${type.toUpperCase()}) notice.`);
  } catch (err) {
    showToast('Network error sending notice.');
  } finally {
    isSendingNotice = false;
    if (submitBtn) submitBtn.disabled = false;
  }
});

// ============================================================================
// IT ADMIN ONLY: ORGANIZATION / COMPANY REGISTRATION APPROVALS
// ============================================================================
function renderPendingOrgsView() {
  const navBtn = document.getElementById('navOrgApprovalsBtn');
  const badge = document.getElementById('pendingOrgsBadge');
  const tbody = document.getElementById('pendingOrgsTableBody');

  // Strictly hide from Library Admins and Members
  if (!isItAdmin()) {
    if (navBtn) navBtn.style.display = 'none';
    const view = document.getElementById('orgapprovalsView');
    if (view) view.style.display = 'none';
    return;
  }

  if (navBtn) navBtn.style.display = 'inline-flex';
  const list = window.PENDING_ORGS_DB || [];

  if (badge) {
    badge.textContent = String(list.length);
    badge.style.display = list.length > 0 ? 'inline-flex' : 'none';
  }

  if (!tbody) return;
  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:26px; color:#686270;">No pending company or library registrations awaiting approval.</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map(o => `
    <tr>
      <td>
        <span class="book-code">${esc(o.orgId)}</span>
        <span class="isbn-sub">${esc(o.createdAt || '')}</span>
      </td>
      <td><span class="pill ${o.visibility === 'private' ? 'st-low' : 'st-available'}">${esc(String(o.visibility || '').toUpperCase())}</span></td>
      <td><strong>${esc(o.name)}</strong></td>
      <td>${esc(o.siteCode)}</td>
      <td>
        <strong>${esc(o.adminName)}</strong> (${esc(o.adminUsername)})
        <div class="isbn-sub">${esc(o.adminEmail)}</div>
      </td>
      <td style="white-space:nowrap;">
        <button type="button" class="btn-issue" style="height:32px; padding:0 12px; font-size:0.76rem;" onclick="reviewPendingOrg(${o.org_id}, 'approve', '${esc(o.name)}')">Approve</button>
        <button type="button" class="btn-return" style="height:32px; padding:0 12px; font-size:0.76rem; margin-left:6px;" onclick="reviewPendingOrg(${o.org_id}, 'deny', '${esc(o.name)}')">Deny</button>
      </td>
    </tr>
  `).join('');
}

window.reviewPendingOrg = function (orgDbId, decision, orgName) {
  if (!isItAdmin()) return;

  if (decision === 'approve') {
    openConfirmActionModal({
      title: 'Approve Company / Library Registration?',
      subtitle: 'This will activate the organization and allow its Library Admin to sign in immediately.',
      detailsHtml: `<strong>Organization:</strong> ${esc(orgName)}<br><strong>Action:</strong> Approve &amp; Activate Portal`,
      confirmLabel: 'Yes, Approve Library',
      onConfirm: async () => {
        const res = await fetch('../api/portal_api.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ action: 'review_org_registration', org_id: orgDbId, decision: 'approve' })
        });
        const data = await res.json();
        if (!data.ok) {
          showToast(data.error || 'Failed to approve organization.');
          return;
        }
        await hydratePortalFromServer();
        showToast(data.message || `Approved ${orgName}.`);
      }
    });
  } else {
    const reason = prompt(`Enter denial reason for "${orgName}" (optional):`, 'Incomplete organization details') ?? '';
    openConfirmActionModal({
      title: 'Deny & Remove Registration?',
      subtitle: 'This will reject the application and remove the pending organization and admin account.',
      detailsHtml: `<strong>Organization:</strong> ${esc(orgName)}<br><strong>Reason:</strong> ${esc(reason || 'Registration denied by IT Admin.')}`,
      confirmLabel: 'Yes, Deny Registration',
      onConfirm: async () => {
        const res = await fetch('../api/portal_api.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ action: 'review_org_registration', org_id: orgDbId, decision: 'deny', reason })
        });
        const data = await res.json();
        if (!data.ok) {
          showToast(data.error || 'Failed to deny organization.');
          return;
        }
        await hydratePortalFromServer();
        showToast(data.message || `Denied ${orgName}.`);
      }
    });
  }
};