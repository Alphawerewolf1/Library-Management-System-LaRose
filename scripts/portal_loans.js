// ============================================================================
// PORTAL LOANS: Self Borrow / Reserve, My Loans Table & Appeal / Incident Modal
// ============================================================================
let activeExtContext = null;
let loanModalTab = 'APPEAL';
let myRecordsFilter = 'ALL';

const myLibraryFilter = document.getElementById('myLibraryFilter');
const selfBorrowOverlay = document.getElementById('selfBorrowOverlay');
const selfBookInput = document.getElementById('selfBookInput');
const selfBookDatalist = document.getElementById('selfBookDatalist');
const selfActionType = document.getElementById('selfActionType');
const selfBorrowerField = document.getElementById('selfBorrowerField');
const selfBorrowerInput = document.getElementById('selfBorrowerInput');
const selfBorrowerDatalist = document.getElementById('selfBorrowerDatalist');
const selfQuantityInput = document.getElementById('selfQuantityInput');
const selfDueDate = document.getElementById('selfDueDate');
const confirmSelfBorrowBtn = document.getElementById('confirmSelfBorrowBtn');

function isStaffBorrowMode() {
  return typeof isStaffCirculator === 'function' && isStaffCirculator();
}

function resolveTargetBorrower() {
  if (!isStaffBorrowMode()) {
    return ACTIVE_USER;
  }
  const raw = String(selfBorrowerInput?.value || '').trim().toLowerCase();
  if (!raw) return null;

  return USERS_DB.find(u =>
    String(u.id || '').toLowerCase() === raw ||
    String(u.username || '').toLowerCase() === raw ||
    String(u.email || '').toLowerCase() === raw ||
    String(u.fullName || '').toLowerCase() === raw ||
    `${String(u.fullName || '')} (${String(u.id || '')})`.toLowerCase() === raw
  ) || null;
}

function syncSelfBorrowRoleUI() {
  if (!selfActionType) return;
  const staffMode = isStaffBorrowMode();
  const borrowOpt = selfActionType.querySelector('option[value="BORROW"]');
  const reserveOpt = selfActionType.querySelector('option[value="RESERVE"]');

  if (!staffMode) {
    if (borrowOpt) {
      borrowOpt.disabled = true;
      borrowOpt.hidden = true;
    }
    if (reserveOpt) {
      reserveOpt.disabled = false;
      reserveOpt.hidden = false;
    }
    selfActionType.value = 'RESERVE';
    if (selfBorrowerField) selfBorrowerField.style.display = 'none';
    if (selfBorrowerInput) {
      selfBorrowerInput.required = false;
      selfBorrowerInput.value = '';
    }
    return;
  }

  if (borrowOpt) {
    borrowOpt.disabled = false;
    borrowOpt.hidden = false;
  }
  if (reserveOpt) {
    reserveOpt.disabled = false;
    reserveOpt.hidden = false;
  }

  const isBorrow = selfActionType.value === 'BORROW';
  if (selfBorrowerField) {
    selfBorrowerField.style.display = isBorrow ? 'block' : 'none';
  }
  if (selfBorrowerInput) {
    selfBorrowerInput.required = isBorrow;
    if (!isBorrow) selfBorrowerInput.value = '';
  }
}

function populateBorrowerDatalist() {
  if (!selfBorrowerDatalist) return;
  const allowedOrgIds = typeof getAccessibleOrgIds === 'function' ? getAccessibleOrgIds() : [];
  const eligibleUsers = USERS_DB.filter(u =>
    !allowedOrgIds.length ||
    allowedOrgIds.includes(u.primaryOrgId) ||
    (u.memberships || []).some(m => allowedOrgIds.includes(m.orgId) && m.status === 'Active')
  );
  selfBorrowerDatalist.innerHTML = eligibleUsers.map(u =>
    `<option value="${esc(u.fullName)} (${esc(u.id)})">${esc(u.username || u.email || '')}</option>`
  ).join('');
}

function getEligibleBooks() {
  const actionType = selfActionType ? selfActionType.value : 'RESERVE';
  const accessibleIds = getAccessibleOrgIds();
  const selectedMyOrg = myLibraryFilter ? myLibraryFilter.value : '';
  const borrower = resolveTargetBorrower() || ACTIVE_USER;

  return BOOKS.filter(b => {
    if (!accessibleIds.includes(b.orgId)) return false;
    if (selectedMyOrg && b.orgId !== selectedMyOrg) return false;
    if (b.total <= 0 && getIncidentCount(b) > 0) return false;

    const hasActiveLoan = b.activeLoans.some(l => l.borrowerId === borrower.id);
    const hasOpenRes = b.reservations.some(r => r.userId === borrower.id && (r.status === 'Pending' || r.status === 'Approved'));
    if (hasActiveLoan || hasOpenRes) return false;
    if (actionType === 'BORROW' && b.available <= 0) return false;
    return true;
  });
}

function resolveSelectedBook() {
  if (!selfBookInput) return null;
  const raw = selfBookInput.value.trim().toLowerCase();
  if (!raw) return null;
  const eligible = getEligibleBooks();
  return eligible.find(b => b.title.toLowerCase() === raw)
    || eligible.find(b => b.title.toLowerCase().includes(raw));
}

function syncQuantityLimit() {
  if (!selfQuantityInput) return;
  const book = resolveSelectedBook();
  const actionType = selfActionType ? selfActionType.value : 'RESERVE';
  const maxAllowed = !book
    ? 1
    : actionType === 'BORROW'
      ? Math.max(1, book.available)
      : Math.max(1, book.total);

  selfQuantityInput.max = String(maxAllowed);
  if (Number(selfQuantityInput.value) > maxAllowed) selfQuantityInput.value = String(maxAllowed);
  if (Number(selfQuantityInput.value) < 1) selfQuantityInput.value = '1';
}

function updateDynamicBookOptions() {
  if (!selfBookDatalist) return;
  const eligible = getEligibleBooks();
  selfBookDatalist.innerHTML = eligible.map(b =>
    `<option value="${esc(b.title)}">${esc(getOrgName(b.orgId))} — ${b.available} of ${b.total} avail</option>`
  ).join('');
  if (confirmSelfBorrowBtn) confirmSelfBorrowBtn.disabled = eligible.length === 0;
  syncQuantityLimit();
}

function openSelfBorrowModal() {
  if (!getAccessibleOrgIds().length) {
    showToast('Join a library first in "Apply to Library" before borrowing or reserving.');
    return;
  }
  if (selfBookInput) selfBookInput.value = '';
  if (selfQuantityInput) selfQuantityInput.value = '1';
  if (selfDueDate) selfDueDate.value = defaultDueISO(7);
  populateBorrowerDatalist();
  syncSelfBorrowRoleUI();
  updateDynamicBookOptions();
  selfBorrowOverlay.classList.add('open');
  selfBorrowOverlay.setAttribute('aria-hidden', 'false');
  if (selfBookInput) setTimeout(() => selfBookInput.focus(), 40);
}

function closeSelfBorrowModal() {
  selfBorrowOverlay.classList.remove('open');
  selfBorrowOverlay.setAttribute('aria-hidden', 'true');
}

document.getElementById('openSelfBorrowBtn')?.addEventListener('click', openSelfBorrowModal);
document.getElementById('closeSelfBorrowBtn')?.addEventListener('click', closeSelfBorrowModal);
selfBorrowOverlay?.addEventListener('click', (e) => { if (e.target === selfBorrowOverlay) closeSelfBorrowModal(); });
selfBookInput?.addEventListener('input', syncQuantityLimit);
selfBookInput?.addEventListener('change', syncQuantityLimit);
selfBorrowerInput?.addEventListener('input', updateDynamicBookOptions);
selfBorrowerInput?.addEventListener('change', updateDynamicBookOptions);

selfActionType?.addEventListener('change', () => {
  if (selfBookInput) selfBookInput.value = '';
  if (selfQuantityInput) selfQuantityInput.value = '1';
  syncSelfBorrowRoleUI();
  updateDynamicBookOptions();
});

document.getElementById('selfBorrowForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const actionType = isStaffBorrowMode() ? selfActionType.value : 'RESERVE';
  const book = resolveSelectedBook();
  if (!book) {
    showToast('Please select a valid available book from your joined libraries.');
    return;
  }

  const targetDate = selfDueDate.value;
  const qty = Math.max(1, Number(selfQuantityInput?.value) || 1);

  if (actionType === 'BORROW') {
    if (!isStaffBorrowMode()) {
      showToast('Members can only submit reservation requests.');
      return;
    }
    const borrower = resolveTargetBorrower();
    if (!borrower) {
      showToast('Please select or enter a valid borrower account (name, username, or ID).');
      return;
    }
    if (qty > book.available) {
      showToast(`Only ${book.available} cop${book.available === 1 ? 'y' : 'ies'} available.`);
      return;
    }

    if (confirmSelfBorrowBtn) confirmSelfBorrowBtn.disabled = true;
    try {
      const res = await fetch('../api/portal_api.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          action: 'issue_borrow',
          bookCode: book.id,
          targetUserCode: borrower.id,
          qty,
          dueDate: targetDate
        })
      });
      const data = await res.json();
      if (!data.ok) {
        if (confirmSelfBorrowBtn) confirmSelfBorrowBtn.disabled = false;
        showToast(data.error || 'Failed to record borrow.');
        return;
      }
      closeSelfBorrowModal();
      if (typeof hydratePortalFromServer === 'function') await hydratePortalFromServer(true);
      if (typeof renderTable === 'function') renderTable();
      renderMyLoansView();
      showToast(data.message || `Borrowed ${qty} cop${qty === 1 ? 'y' : 'ies'} of "${book.title}".`);
    } catch (err) {
      if (confirmSelfBorrowBtn) confirmSelfBorrowBtn.disabled = false;
      showToast('Server error while saving borrow record.');
    }
  } else {
    if (confirmSelfBorrowBtn) confirmSelfBorrowBtn.disabled = true;
    try {
      const res = await fetch('../api/portal_api.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          action: 'reserve_book',
          bookCode: book.id,
          pickupDate: targetDate,
          qty
        })
      });
      const data = await res.json();
      if (!data.ok) {
        if (confirmSelfBorrowBtn) confirmSelfBorrowBtn.disabled = false;
        showToast(data.error || 'Failed to submit reservation.');
        return;
      }
      closeSelfBorrowModal();
      if (typeof hydratePortalFromServer === 'function') await hydratePortalFromServer(true);
      if (typeof renderTable === 'function') renderTable();
      renderMyLoansView();
      showToast(data.message || `Reservation submitted for "${book.title}".`);
    } catch (err) {
      if (confirmSelfBorrowBtn) confirmSelfBorrowBtn.disabled = false;
      showToast('Server error while submitting reservation.');
    }
  }
});

// My Loans & Reservations View
const mySearchInput = document.getElementById('mySearchInput');
const myStatusFilter = document.getElementById('myStatusFilter');
const mySortSelect = document.getElementById('mySortSelect');
const myResetBtn = document.getElementById('myResetBtn');

function getMyRecords() {
  const records = [];
  const accessibleIds = getAccessibleOrgIds();
  const selectedMyOrg = myLibraryFilter ? myLibraryFilter.value : '';

  BOOKS.forEach(b => {
    if (!accessibleIds.includes(b.orgId)) return;
    if (selectedMyOrg && b.orgId !== selectedMyOrg) return;

    b.activeLoans.forEach(l => {
      if (l.borrowerId === ACTIVE_USER.id) {
        records.push({
          kind: 'BORROWED',
          recordId: l.loanId,
          assetOrBookId: l.assetCode,
          bookId: b.id,
          orgId: b.orgId,
          title: b.title,
          qty: l.qty || 1,
          status: l.overdue ? 'OVERDUE' : 'ACTIVE LOAN',
          dateStart: l.borrowedAt,
          dateTarget: l.dueDate,
          overdue: l.overdue,
          extension: l.extension,
          incident: l.incident,
          note: ''
        });
      }
    });
    b.reservations.forEach(r => {
      if (r.userId === ACTIVE_USER.id && (r.status === 'Pending' || r.status === 'Approved')) {
        records.push({
          kind: 'RESERVED',
          recordId: r.resId,
          assetOrBookId: b.id,
          bookId: b.id,
          orgId: b.orgId,
          title: b.title,
          qty: r.qty || 1,
          status: String(r.status || 'Pending').toUpperCase(),
          dateStart: r.reservedAt,
          dateTarget: r.pickupDate,
          overdue: false,
          extension: null,
          incident: null,
          note: ''
        });
      }
    });
  });
  return records;
}

function renderMyLoansView() {
  const tableBody = document.getElementById('myLoansTableBody');
  if (!tableBody) return;
  const allRecords = getMyRecords();

  document.getElementById('myKpiTotal').textContent = allRecords.length;
  document.getElementById('myKpiBorrowed').textContent = allRecords.filter(r => r.kind === 'BORROWED').length;
  document.getElementById('myKpiReserved').textContent = allRecords.filter(r => r.kind === 'RESERVED').length;
  document.getElementById('myKpiOverdue').textContent = allRecords.filter(r => r.overdue).length;

  document.querySelectorAll('[data-my-kpi]').forEach(card => {
    card.classList.toggle('active', card.dataset.myKpi === myRecordsFilter);
  });

  const q = mySearchInput ? mySearchInput.value.trim().toLowerCase() : '';
  const st = myStatusFilter ? myStatusFilter.value : '';
  const sortMode = mySortSelect ? mySortSelect.value : 'DUE_SOONEST';

  const hasMyFilters = Boolean(q || st || (myLibraryFilter && myLibraryFilter.value) || myRecordsFilter !== 'ALL' || sortMode !== 'DUE_SOONEST');
  if (myResetBtn) myResetBtn.classList.toggle('has-filters', hasMyFilters);

  let visible = allRecords.filter(r => {
    if (myRecordsFilter === 'BORROWED' && r.kind !== 'BORROWED') return false;
    if (myRecordsFilter === 'RESERVED' && r.kind !== 'RESERVED') return false;
    if (myRecordsFilter === 'OVERDUE' && !r.overdue) return false;
    if (st && r.status !== st) return false;
    if (q) {
      const hay = `${r.recordId} ${r.assetOrBookId} ${r.title} ${getOrgName(r.orgId)} ${r.status} ${r.note}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  visible.sort((a, b) => {
    if (sortMode === 'DUE_SOONEST') return String(a.dateTarget).localeCompare(String(b.dateTarget));
    if (sortMode === 'DUE_LATEST') return String(b.dateTarget).localeCompare(String(a.dateTarget));
    if (sortMode === 'TITLE_ASC') return a.title.localeCompare(b.title);
    if (sortMode === 'TITLE_DESC') return b.title.localeCompare(a.title);
    return String(b.dateStart).localeCompare(String(a.dateStart));
  });

  if (!visible.length) {
    tableBody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:26px; color:#686270;">No matching loans or reservations found for the selected library.</td></tr>`;
    return;
  }

  tableBody.innerHTML = visible.map(r => {
    const pillClass = r.overdue
      ? 'st-out'
      : (r.kind === 'BORROWED' || r.status === 'APPROVED')
        ? 'st-available'
        : 'st-low';

    let actionCell = '';
    if (r.kind === 'BORROWED') {
      const extBadge = r.extension
        ? `<div class="loan-item-meta">Extension: <strong>${esc(r.extension.status)}</strong>${r.extension.status === 'Denied' && r.extension.denyReason ? ` — <span style="color:#dc3545;">${esc(r.extension.denyReason)}</span>` : ''}</div>`
        : '';
      const incBadge = r.incident
        ? `<div class="loan-item-meta" style="color:#b91c1c;">Report (${esc(r.incident.type)} &times;${r.incident.qty}): <strong>${esc(r.incident.status)}</strong></div>`
        : '';

      actionCell = `
        <button type="button" class="action-btn" data-open-ext-book="${esc(r.bookId)}" data-open-ext-loan="${esc(r.recordId)}">
          Appeal / Report
        </button>
        ${extBadge}
        ${incBadge}
      `;
    } else if (r.status === 'PENDING') {
      actionCell = `<button type="button" class="action-btn" data-cancel-res-book="${esc(r.bookId)}" data-cancel-res-id="${esc(r.recordId)}">Cancel Request</button>`;
    } else {
      actionCell = `
        <div style="display:flex; flex-direction:column; gap:4px; align-items:flex-start;">
          <span style="color:#1e5bb8; font-size:0.78rem; font-weight:600;">Ready for Pickup</span>
          <button type="button" class="action-btn" data-cancel-res-book="${esc(r.bookId)}" data-cancel-res-id="${esc(r.recordId)}">Cancel Reservation</button>
        </div>
      `;
    }

    return `
      <tr>
        <td>
          <span class="book-code">${esc(r.recordId)}</span>
          <span class="isbn-sub">${esc(r.assetOrBookId)}</span>
        </td>
        <td><strong>${r.kind === 'BORROWED' ? 'Loan' : 'Reservation'}</strong> (${r.qty} ${r.qty === 1 ? 'copy' : 'copies'})</td>
        <td><span class="pill ${pillClass}">${esc(r.status)}</span></td>
        <td>
          <strong>${esc(r.title)}</strong>
          <div style="font-size:0.74rem; color:#686270; margin-top:2px;">&#127970; ${esc(getOrgName(r.orgId))}</div>
        </td>
        <td>${esc(r.dateStart)}</td>
        <td><strong>${esc(r.dateTarget)}</strong></td>
        <td>${actionCell}</td>
      </tr>
    `;
  }).join('');
}

[mySearchInput, myLibraryFilter, myStatusFilter, mySortSelect].forEach(el => {
  if (!el) return;
  el.addEventListener('input', renderMyLoansView);
  el.addEventListener('change', renderMyLoansView);
});

myResetBtn?.addEventListener('click', () => {
  if (mySearchInput) mySearchInput.value = '';
  if (myLibraryFilter) myLibraryFilter.value = '';
  if (myStatusFilter) myStatusFilter.value = '';
  if (mySortSelect) mySortSelect.value = 'DUE_SOONEST';
  myRecordsFilter = 'ALL';
  renderMyLoansView();
});

// Combined Loan Appeal & Missing/Destroyed Report Modal
const extensionModalOverlay = document.getElementById('extensionModalOverlay');
const extensionModalBody = document.getElementById('extensionModalBody');

function applyApprovedIncident(book, loan, inc) {
  const affectedQty = Math.min(inc.qty || 1, loan.qty || 1);
  book.incidents = book.incidents || [];
  book.incidents.push({
    incId: 'INC-' + Math.floor(200 + Math.random() * 700),
    type: inc.type,
    qty: affectedQty,
    reportedBy: `${loan.borrowerName} (${loan.borrowerId})`,
    reportedAt: todayISO(),
    reason: inc.reason || ''
  });

  book.total = Math.max(0, book.total - affectedQty);
  loan.qty = (loan.qty || 1) - affectedQty;
  loan.incident = null;

  if (loan.qty <= 0) {
    const idx = book.activeLoans.findIndex(item => item.loanId === loan.loanId);
    if (idx !== -1) book.activeLoans.splice(idx, 1);
  }
}

function openExtensionModal(bookId, loanId, initialTab = null) {
  const book = BOOKS.find(b => b.id === bookId);
  if (!book) return;
  const loan = book.activeLoans.find(l => l.loanId === loanId);
  if (!loan) return;

  activeExtContext = { bookId, loanId };
  if (initialTab) loanModalTab = initialTab;

  const ext = loan.extension;
  const inc = loan.incident;
  const staffCanReview = canManageOrg(book.orgId);
  const maxLoanQty = loan.qty || 1;

  const appealTabHtml = `
    ${ext ? `<div class="ext-summary-box">
      <div><strong>Latest Appeal Status:</strong> <span class="due-tag ${ext.status === 'Denied' ? 'overdue' : ext.status === 'Approved' ? '' : 'reserved'}">${esc(ext.status)}</span></div>
      <div class="loan-item-meta">Requested New Due Date: <strong>${esc(ext.requestedDueDate)}</strong> &bull; Reason: ${esc(ext.reason || 'None')}</div>
      ${ext.status === 'Denied' ? `<div style="color:#dc3545; font-size:0.78rem; margin-top:4px;"><strong>Library Note:</strong> ${esc(ext.denyReason || 'No reason given')}</div>` : ''}
    </div>` : ''}

    <form id="submitExtensionForm">
      <div class="form-field">
        <label for="extNewDueDate">Requested New Due Date</label>
        <input type="date" id="extNewDueDate" class="modal-input" value="${esc(ext && ext.status === 'Pending' ? ext.requestedDueDate : defaultDueISO(7))}" required>
      </div>
      <div class="form-field">
        <label for="extReasonInput">Reason for Extension Appeal</label>
        <input type="text" id="extReasonInput" class="modal-input" value="${esc(ext && ext.status === 'Pending' ? ext.reason : '')}" placeholder="e.g. Ongoing project / training review" required>
      </div>
      <button type="submit" class="btn-submit-modal">SUBMIT EXTENSION APPEAL</button>
    </form>

    ${(staffCanReview && ext && ext.status === 'Pending') ? `
      <div class="ext-review-panel">
        <div class="section-heading">LIBRARY ADMIN EXTENSION REVIEW</div>
        <div class="form-field">
          <label for="extDenyReasonInput">Optional Reason if Denying</label>
          <input type="text" id="extDenyReasonInput" class="modal-input" placeholder="e.g. Reserved by another member">
        </div>
        <div class="ext-review-actions">
          <button type="button" class="btn-approve-ext" id="approveExtBtn">Approve Extension</button>
          <button type="button" class="btn-deny-ext" id="denyExtBtn">Deny Extension</button>
        </div>
      </div>
    ` : ''}
  `;

  const reportTabHtml = `
    ${inc ? `<div class="ext-summary-box" style="border-color:#fca5a5; background:#fff5f5;">
      <div><strong>Incident Report Status:</strong> <span class="due-tag overdue">${esc(inc.status)}</span> (${esc(inc.type)} &bull; ${inc.qty} ${inc.qty === 1 ? 'copy' : 'copies'})</div>
      <div class="loan-item-meta">Details: ${esc(inc.reason || 'None')}</div>
    </div>` : ''}

    <form id="submitIncidentForm">
      <div class="form-row-2">
        <div class="form-field">
          <label for="incTypeSelect">Incident Type</label>
          <select id="incTypeSelect" class="modal-select" required>
            <option value="Missing" ${inc && inc.type === 'Missing' ? 'selected' : ''}>Missing / Lost</option>
            <option value="Destroyed" ${inc && inc.type === 'Destroyed' ? 'selected' : ''}>Destroyed / Damaged Beyond Use</option>
          </select>
        </div>
        <div class="form-field">
          <label for="incQtyInput">Copies Affected (Max ${maxLoanQty})</label>
          <input type="number" id="incQtyInput" class="modal-input" min="1" max="${maxLoanQty}" value="${inc ? Math.min(inc.qty, maxLoanQty) : 1}" required>
        </div>
      </div>
      <div class="form-field">
        <label for="incReasonInput">What Happened?</label>
        <input type="text" id="incReasonInput" class="modal-input" value="${esc(inc ? inc.reason : '')}" placeholder="e.g. Water damage / misplaced at site" required>
      </div>
      <button type="submit" class="btn-submit-modal" style="background:#dc3545;">SUBMIT MISSING / DESTROYED REPORT</button>
    </form>

    ${(staffCanReview && inc && inc.status === 'Pending') ? `
      <div class="ext-review-panel">
        <div class="section-heading">LIBRARY ADMIN INCIDENT APPROVAL</div>
        <div class="form-field">
          <label for="incDenyReasonInput">Optional Note if Rejecting Report</label>
          <input type="text" id="incDenyReasonInput" class="modal-input" placeholder="e.g. Copy found at front desk">
        </div>
        <div class="ext-review-actions">
          <button type="button" class="btn-approve-ext" id="approveIncBtn">Accept &amp; Tag ${esc(inc.type)}</button>
          <button type="button" class="btn-deny-ext" id="denyIncBtn">Reject Report</button>
        </div>
      </div>
    ` : ''}
  `;

  extensionModalBody.innerHTML = `
    <div class="ext-summary-box">
      <div><strong>Book:</strong> ${esc(book.title)} (${esc(loan.assetCode)})</div>
      <div class="loan-item-meta">Library: <strong>${esc(getOrgName(book.orgId))}</strong> &bull; Borrower: <strong>${esc(loan.borrowerName)}</strong> &bull; Due: <strong>${esc(loan.dueDate)}</strong></div>
    </div>

    <div class="manage-tabs">
      <button type="button" class="manage-tab-btn ${loanModalTab === 'APPEAL' ? 'active' : ''}" data-loan-modal-tab="APPEAL">Appeal Extension</button>
      <button type="button" class="manage-tab-btn ${loanModalTab === 'REPORT' ? 'active' : ''}" data-loan-modal-tab="REPORT">Report Missing / Destroyed</button>
    </div>

    ${loanModalTab === 'APPEAL' ? appealTabHtml : reportTabHtml}
  `;

  extensionModalOverlay.classList.add('open');
  extensionModalOverlay.setAttribute('aria-hidden', 'false');
}

function closeExtensionModal() {
  if (!extensionModalOverlay) return;
  extensionModalOverlay.classList.remove('open');
  extensionModalOverlay.setAttribute('aria-hidden', 'true');
  activeExtContext = null;
}

document.getElementById('closeExtensionBtn')?.addEventListener('click', closeExtensionModal);
extensionModalOverlay?.addEventListener('click', (e) => { if (e.target === extensionModalOverlay) closeExtensionModal(); });

extensionModalBody?.addEventListener('submit', (e) => {
  if (!activeExtContext) return;
  const book = BOOKS.find(b => b.id === activeExtContext.bookId);
  const loan = book && book.activeLoans.find(l => l.loanId === activeExtContext.loanId);
  if (!loan) return;

  if (e.target.id === 'submitExtensionForm') {
    e.preventDefault();
    const newDue = document.getElementById('extNewDueDate').value;
    const reason = document.getElementById('extReasonInput').value.trim();

    loan.extension = { requestedDueDate: newDue, reason, status: 'Pending', denyReason: '' };
    recordAuditLog({
      orgId: book.orgId,
      category: 'LOAN',
      action: 'APPEALED_EXTENSION',
      targetId: `${loan.loanId} / ${book.id}`,
      details: `Requested due date extension to ${newDue} for "${book.title}".`
    });
    if (typeof renderTable === 'function') renderTable();
    renderMyLoansView();
    openExtensionModal(book.id, loan.loanId, 'APPEAL');
    showToast(`Extension appeal submitted for "${book.title}".`);
  } else if (e.target.id === 'submitIncidentForm') {
    e.preventDefault();
    const type = document.getElementById('incTypeSelect').value;
    const qty = Math.max(1, Math.min(loan.qty || 1, Number(document.getElementById('incQtyInput').value) || 1));
    const reason = document.getElementById('incReasonInput').value.trim();

    loan.incident = { type, qty, reason, status: 'Pending', denyReason: '' };
    recordAuditLog({
      orgId: book.orgId,
      category: 'INCIDENT',
      action: `REPORTED_${type.toUpperCase()}`,
      targetId: `${loan.loanId} / ${book.id}`,
      details: `Reported ${qty} ${qty === 1 ? 'copy' : 'copies'} of "${book.title}" as ${type}.`
    });
    if (typeof renderTable === 'function') renderTable();
    renderMyLoansView();
    openExtensionModal(book.id, loan.loanId, 'REPORT');
    showToast(`Submitted ${type.toLowerCase()} report for "${book.title}".`);
  }
});

extensionModalBody?.addEventListener('click', (e) => {
  if (!activeExtContext) return;
  const book = BOOKS.find(b => b.id === activeExtContext.bookId);
  const loan = book && book.activeLoans.find(l => l.loanId === activeExtContext.loanId);
  if (!loan) return;

  const tabBtn = e.target.closest('[data-loan-modal-tab]');
  if (tabBtn) {
    openExtensionModal(book.id, loan.loanId, tabBtn.dataset.loanModalTab);
    return;
  }

  if (!canManageOrg(book.orgId)) return;

  if (e.target.id === 'approveExtBtn' && loan.extension) {
    loan.dueDate = loan.extension.requestedDueDate;
    loan.overdue = false;
    loan.extension.status = 'Approved';
    loan.extension.denyReason = '';
    pushUserNotification({
      type: 'update',
      targetUserId: loan.borrowerId,
      targetOrgId: book.orgId,
      title: `Extension Approved: ${book.title}`,
      message: `Your loan extension in ${getOrgName(book.orgId)} was approved. New due date: ${loan.dueDate}.`
    });
    recordAuditLog({
      orgId: book.orgId,
      category: 'LOAN',
      action: 'APPROVED_EXTENSION',
      targetId: `${loan.loanId} / ${book.id}`,
      details: `Approved extension for ${loan.borrowerName} (New due: ${loan.dueDate}).`
    });
    if (typeof renderTable === 'function') renderTable();
    renderMyLoansView();
    openExtensionModal(book.id, loan.loanId, 'APPEAL');
    showToast(`Extension approved — due date updated to ${loan.dueDate}.`);
  } else if (e.target.id === 'denyExtBtn' && loan.extension) {
    const reasonEl = document.getElementById('extDenyReasonInput');
    loan.extension.status = 'Denied';
    loan.extension.denyReason = (reasonEl ? reasonEl.value.trim() : '') || 'No reason provided.';
    pushUserNotification({
      type: 'warning',
      targetUserId: loan.borrowerId,
      targetOrgId: book.orgId,
      title: `Extension Denied: ${book.title}`,
      message: `Your extension request in ${getOrgName(book.orgId)} was denied. Reason: ${loan.extension.denyReason}`
    });
    recordAuditLog({
      orgId: book.orgId,
      category: 'LOAN',
      action: 'DENIED_EXTENSION',
      targetId: `${loan.loanId} / ${book.id}`,
      details: `Denied extension for ${loan.borrowerName}: ${loan.extension.denyReason}`
    });
    if (typeof renderTable === 'function') renderTable();
    renderMyLoansView();
    openExtensionModal(book.id, loan.loanId, 'APPEAL');
    showToast(`Extension appeal denied.`);
  } else if (e.target.id === 'approveIncBtn' && loan.incident) {
    const incCopy = { ...loan.incident };
    applyApprovedIncident(book, loan, incCopy);
    pushUserNotification({
      type: 'warning',
      targetUserId: loan.borrowerId,
      targetOrgId: book.orgId,
      title: `${incCopy.type} Report Accepted: ${book.title}`,
      message: `Your report for ${incCopy.qty} ${incCopy.qty === 1 ? 'copy' : 'copies'} in ${getOrgName(book.orgId)} was accepted and recorded.`
    });
    recordAuditLog({
      orgId: book.orgId,
      category: 'INCIDENT',
      action: `CONFIRMED_${incCopy.type.toUpperCase()}`,
      targetId: `${loan.loanId} / ${book.id}`,
      details: `Accepted ${incCopy.type} report (${incCopy.qty} copies) from ${loan.borrowerName}.`
    });
    closeExtensionModal();
    if (typeof renderTable === 'function') renderTable();
    renderMyLoansView();
    showToast(`Accepted report: ${incCopy.qty} ${incCopy.qty === 1 ? 'copy' : 'copies'} tagged as ${incCopy.type}.`);
  } else if (e.target.id === 'denyIncBtn' && loan.incident) {
    const reasonEl = document.getElementById('incDenyReasonInput');
    loan.incident.status = 'Denied';
    loan.incident.denyReason = (reasonEl ? reasonEl.value.trim() : '') || 'No reason provided.';
    pushUserNotification({
      type: 'warning',
      targetUserId: loan.borrowerId,
      targetOrgId: book.orgId,
      title: `${loan.incident.type} Report Rejected: ${book.title}`,
      message: `Your report in ${getOrgName(book.orgId)} was rejected. Note: ${loan.incident.denyReason}`
    });
    recordAuditLog({
      orgId: book.orgId,
      category: 'INCIDENT',
      action: 'REJECTED_INCIDENT_REPORT',
      targetId: `${loan.loanId} / ${book.id}`,
      details: `Rejected ${loan.incident.type} report from ${loan.borrowerName}: ${loan.incident.denyReason}`
    });
    if (typeof renderTable === 'function') renderTable();
    renderMyLoansView();
    openExtensionModal(book.id, loan.loanId, 'REPORT');
    showToast(`Rejected incident report.`);
  }
});

document.getElementById('myloansView')?.addEventListener('click', (e) => {
  const kpiCard = e.target.closest('[data-my-kpi]');
  if (kpiCard) {
    myRecordsFilter = kpiCard.dataset.myKpi;
    renderMyLoansView();
    return;
  }

  const extBtn = e.target.closest('[data-open-ext-book]');
  if (extBtn) {
    openExtensionModal(extBtn.dataset.openExtBook, extBtn.dataset.openExtLoan, 'APPEAL');
    return;
  }

  const cancelBtn = e.target.closest('[data-cancel-res-book]');
  if (cancelBtn) {
    const book = BOOKS.find(b => b.id === cancelBtn.dataset.cancelResBook);
    const resCode = cancelBtn.dataset.cancelResId;
    if (!book || !resCode) return;

    cancelBtn.disabled = true;
    (async () => {
      try {
        const res = await fetch('../api/portal_api.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            action: 'cancel_reservation',
            resCode
          })
        });
        const data = await res.json();
        if (!data.ok) {
          cancelBtn.disabled = false;
          showToast(data.error || 'Failed to cancel reservation.');
          return;
        }
        if (typeof hydratePortalFromServer === 'function') await hydratePortalFromServer(true);
        if (typeof renderTable === 'function') renderTable();
        renderMyLoansView();
        showToast(data.message || `Cancelled reservation for "${book.title}".`);
      } catch (err) {
        cancelBtn.disabled = false;
        showToast('Server error while cancelling reservation.');
      }
    })();
  }
});

if (!window.__libraHubLiveSyncInterval) {
  window.__libraHubLiveSyncInterval = setInterval(async () => {
    if (document.hidden || typeof hydratePortalFromServer !== 'function') return;
    if (document.querySelector('.modal-backdrop.open, .modal-overlay.open, .overlay.open')) return;
    try {
      await hydratePortalFromServer(true);
      if (typeof renderTable === 'function') renderTable();
      if (typeof renderMyLoansView === 'function') renderMyLoansView();
      if (typeof renderNotifications === 'function') renderNotifications();
      if (typeof renderDashboardView === 'function') renderDashboardView();
    } catch (_) {}
  }, 8000);
}