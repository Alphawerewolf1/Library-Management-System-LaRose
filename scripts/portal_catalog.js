// ============================================================================
// PORTAL CATALOG: Catalog Table, KPIs, Add Book & Manage Circulation Modal
// ============================================================================
const PAGE_SIZE = 5;
let currentPage = 1;
let activeKpiFilter = '';
let activeBookId = null;
let manageActionMode = 'ISSUE';
let pendingStockConfirm = null;
let pendingDeleteBookConfirm = false;
let reviewedResIdsThisSession = new Set();

const libraryFilter = document.getElementById('libraryFilter');
const categoryFilter = document.getElementById('categoryFilter');
const bookCategorySelect = document.getElementById('bookCategory');
const statusFilter = document.getElementById('statusFilter');
const searchInput = document.getElementById('searchInput');
const resetBtn = document.getElementById('resetBtn');
const bookBody = document.getElementById('bookBody');
const paginationBar = document.getElementById('paginationBar');

BOOK_CATEGORIES.forEach(cat => {
  categoryFilter?.insertAdjacentHTML('beforeend', `<option value="${esc(cat)}">${esc(cat)}</option>`);
  bookCategorySelect?.insertAdjacentHTML('beforeend', `<option value="${esc(cat)}">${esc(cat)}</option>`);
});

function getVisibleLibraryBooks() {
  const accessibleIds = getAccessibleOrgIds();
  const selectedOrg = libraryFilter ? libraryFilter.value : '';
  return BOOKS.filter(b => {
    if (!accessibleIds.includes(b.orgId)) return false;
    if (selectedOrg && b.orgId !== selectedOrg) return false;
    return true;
  });
}

function updateKpis() {
  const scopedBooks = getVisibleLibraryBooks().filter(b => !(b.total <= 0 && getIncidentCount(b) > 0));
  const totalTitles = scopedBooks.length;
  const availableCopies = scopedBooks.reduce((sum, b) => sum + b.available, 0);
  const borrowedCopies = scopedBooks.reduce((sum, b) => sum + b.activeLoans.reduce((s, l) => s + (l.qty || 1), 0), 0);
  const outOfStock = scopedBooks.filter(b => b.available === 0).length;
  const overdueLoans = scopedBooks.reduce((sum, b) => sum + b.activeLoans.filter(l => l.overdue).length, 0);

  document.getElementById('kpiTotalTitles').textContent = totalTitles;
  document.getElementById('kpiAvailableCopies').textContent = availableCopies;
  document.getElementById('kpiBorrowedCopies').textContent = borrowedCopies;
  document.getElementById('kpiOutOfStock').textContent = outOfStock;
  document.getElementById('kpiOverdueCount').textContent = overdueLoans;
}

function getFilteredBooks() {
  const q = searchInput.value.trim().toLowerCase();
  const cat = categoryFilter.value;
  const st = statusFilter.value;

  return getVisibleLibraryBooks().filter(b => {
    const incidentTotal = getIncidentCount(b);

    if (st === 'DESTROYED_MISSING') {
      if (incidentTotal <= 0) return false;
    } else if (st === 'HAS_RESERVE') {
      if (!(b.reservations || []).some(r => r.status === 'Pending' || r.status === 'Approved')) return false;
    } else {
      if (b.total <= 0 && incidentTotal > 0) return false;
      const status = getBookStatus(b);
      if (st && status !== st) return false;
    }

    if (cat && b.category !== cat) return false;
    if (activeKpiFilter === 'BORROWED' && b.activeLoans.length === 0) return false;
    if (activeKpiFilter === 'OVERDUE' && !b.activeLoans.some(l => l.overdue)) return false;

    if (q) {
      const borrowersText = b.activeLoans.map(l => `${l.borrowerName} ${l.borrowerId} ${l.dueDate}`).join(' ');
      const incidentsText = (b.incidents || []).map(i => `${i.type} ${i.reportedBy} ${i.reason}`).join(' ');
      const hay = `${b.id} ${b.isbn} ${b.title} ${b.author} ${b.category} ${b.shelf} ${getOrgName(b.orgId)} ${borrowersText} ${incidentsText}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderPagination(totalPages) {
  if (totalPages <= 1) {
    paginationBar.innerHTML = '';
    return;
  }

  let middleHtml = '';
  if (totalPages <= 5) {
    for (let p = 1; p <= totalPages; p++) {
      middleHtml += `<button type="button" class="page-btn ${p === currentPage ? 'active' : ''}" data-page="${p}">${p}</button>`;
    }
  } else {
    [1, 2].forEach(p => {
      middleHtml += `<button type="button" class="page-btn ${p === currentPage ? 'active' : ''}" data-page="${p}">${p}</button>`;
    });

    const isMiddlePage = currentPage > 2 && currentPage < totalPages - 1;
    middleHtml += `
      <span class="page-jump-wrap">
        <input
          type="number"
          id="pageJumpInput"
          class="page-jump-input ${isMiddlePage ? 'active' : ''}"
          min="1"
          max="${totalPages}"
          value="${isMiddlePage ? currentPage : ''}"
          placeholder="Jump to"
          title="Enter page 1 to ${totalPages} and press Enter"
        >
        <span class="page-jump-hint" id="pageJumpHint"></span>
      </span>
    `;

    [totalPages - 1, totalPages].forEach(p => {
      middleHtml += `<button type="button" class="page-btn ${p === currentPage ? 'active' : ''}" data-page="${p}">${p}</button>`;
    });
  }

  paginationBar.innerHTML = `
    <button type="button" class="page-btn" data-page="first" title="First Page" ${currentPage === 1 ? 'disabled' : ''}>&laquo;</button>
    <button type="button" class="page-btn" data-page="prev" title="Previous Page" ${currentPage === 1 ? 'disabled' : ''}>&lsaquo;</button>
    ${middleHtml}
    <button type="button" class="page-btn" data-page="next" title="Next Page" ${currentPage === totalPages ? 'disabled' : ''}>&rsaquo;</button>
    <button type="button" class="page-btn" data-page="last" title="Last Page" ${currentPage === totalPages ? 'disabled' : ''}>&raquo;</button>
  `;
}

function renderTable() {
  updateKpis();
  const accessibleIds = getAccessibleOrgIds();
  if (!accessibleIds.length) {
    bookBody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:28px; color:#686270;">You are not enrolled in any library yet. Open <strong>Apply to Library</strong> to join a library.</td></tr>`;
    paginationBar.innerHTML = '';
    return;
  }

  const filtered = getFilteredBooks();
  const isIncidentFilter = statusFilter.value === 'DESTROYED_MISSING';
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (currentPage > totalPages) currentPage = totalPages;

  const hasFilters = Boolean(searchInput.value.trim() || categoryFilter.value || statusFilter.value || activeKpiFilter);
  resetBtn.classList.toggle('has-filters', hasFilters);

  const start = (currentPage - 1) * PAGE_SIZE;
  const items = filtered.slice(start, start + PAGE_SIZE);

  document.getElementById('activeReserveAlertBanner')?.remove();
  if (statusFilter && !statusFilter.querySelector('option[value="HAS_RESERVE"]')) {
    const opt = document.createElement('option');
    opt.value = 'HAS_RESERVE';
    opt.textContent = 'Has Reserve Request';
    statusFilter.appendChild(opt);
  }

  if (!items.length) {
    bookBody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:26px; color:#686270;">No matching books found in the selected library.</td></tr>`;
    paginationBar.innerHTML = '';
    return;
  }

  bookBody.innerHTML = items.map(b => {
    const incidentTotal = getIncidentCount(b);
    const status = isIncidentFilter ? 'DESTROYED / MISSING' : getBookStatus(b);
    const pillClass = isIncidentFilter
      ? 'st-out'
      : status === 'AVAILABLE'
        ? 'st-available'
        : status === 'LOW STOCK'
          ? 'st-low'
          : 'st-out';

    const pendingResCount = b.reservations.filter(r => r.status === 'Pending').length;
    const pendingExtCount = b.activeLoans.filter(l => l.extension && l.extension.status === 'Pending').length;
    const pendingIncCount = b.activeLoans.filter(l => l.incident && l.incident.status === 'Pending').length;

    const copyMeterHtml = isIncidentFilter
      ? `<span class="copy-meter" style="color:#dc3545;">${incidentTotal} <span>of ${incidentTotal} affected</span></span>`
      : `<span class="copy-meter">${b.available} <span>of ${b.total} available</span></span>`;

    const rightColHtml = isIncidentFilter
      ? `<div class="borrower-mini-list">
          ${(b.incidents || []).map(inc => `
            <div>
              <span class="due-tag overdue">${esc(inc.type.toUpperCase())}</span>
              <strong>${inc.qty} ${inc.qty === 1 ? 'copy' : 'copies'}</strong> &bull; ${esc(inc.reportedBy)}
            </div>
          `).join('')}
        </div>`
      : b.activeLoans.length
        ? `<div class="borrower-mini-list">
            ${b.activeLoans.map(l => {
              const qtyTag = (l.qty || 1) > 1 ? ` (${l.qty} copies)` : '';
              return `
                <div>
                  <strong>${esc(l.borrowerName)}</strong>${qtyTag}
                  <span class="due-tag ${l.overdue ? 'overdue' : ''}">${l.overdue ? 'OVERDUE' : 'Due'} ${esc(l.dueDate)}</span>
                </div>
              `;
            }).join('')}
          </div>`
        : `<span style="color:#8c8594; font-size:0.78rem;">None</span>`;

    const isStaffRow = canManageOrg(b.orgId);
    const myResOnBook = !isStaffRow
      ? (b.reservations || []).find(r => r.userId === ACTIVE_USER.id && (r.status === 'Pending' || r.status === 'Approved'))
      : null;

    const actionLabel = isStaffRow
      ? (pendingResCount > 0 ? `Manage (${pendingResCount} Reserve)` : 'Manage')
      : 'Details';

    const resBadgeHtml = isStaffRow
      ? (pendingResCount ? `<div style="margin-top:3px;"><span class="due-tag reserved">${pendingResCount} Pending Reservation</span></div>` : '')
      : (myResOnBook ? `<div style="margin-top:3px;"><span class="due-tag reserved">Your Reservation: ${esc(myResOnBook.status)}</span></div>` : '');

    return `
      <tr style="${isStaffRow && pendingResCount > 0 ? 'background:#fffbeb;' : ''}">
        <td>
          <span class="book-code">${esc(b.id)}</span>
          <span class="isbn-sub">${esc(b.isbn)}</span>
        </td>
        <td><span class="pill ${pillClass}">${status}</span></td>
        <td>
          <strong>${esc(b.title)}</strong>
          <div style="font-size:0.74rem; color:#686270; margin-top:2px;">&#127970; ${esc(getOrgName(b.orgId))}</div>
          ${resBadgeHtml}
          ${pendingExtCount ? `<div style="margin-top:3px;"><span class="due-tag reserved">${pendingExtCount} Extension Appeal</span></div>` : ''}
          ${pendingIncCount ? `<div style="margin-top:3px;"><span class="due-tag overdue">${pendingIncCount} Missing/Destroyed Report</span></div>` : ''}
        </td>
        <td>${esc(b.author)}</td>
        <td>${esc(b.category)}</td>
        <td>${esc(b.shelf)}</td>
        <td>${copyMeterHtml}</td>
        <td>${rightColHtml}</td>
        <td><button type="button" class="action-btn" data-book-id="${esc(b.id)}">${actionLabel}</button></td>
      </tr>
    `;
  }).join('');

  renderPagination(totalPages);
}

function applyPageJump(inputEl) {
  const filtered = getFilteredBooks();
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const raw = inputEl.value.trim();
  if (!raw) return;

  const target = Number(raw);
  const hintEl = document.getElementById('pageJumpHint');

  if (!Number.isInteger(target) || target < 1 || target > totalPages) {
    inputEl.classList.add('invalid');
    if (hintEl) hintEl.textContent = `Max: ${totalPages}`;
    showToast(`Page out of range. Enter a page between 1 and ${totalPages}.`);
    return;
  }

  inputEl.classList.remove('invalid');
  if (hintEl) hintEl.textContent = '';
  currentPage = target;
  renderTable();
}

paginationBar.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-page]');
  if (!btn || btn.disabled) return;

  const filtered = getFilteredBooks();
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const val = btn.dataset.page;

  if (val === 'first') currentPage = 1;
  else if (val === 'prev') currentPage = Math.max(1, currentPage - 1);
  else if (val === 'next') currentPage = Math.min(totalPages, currentPage + 1);
  else if (val === 'last') currentPage = totalPages;
  else currentPage = Number(val);

  renderTable();
});

paginationBar.addEventListener('keydown', (e) => {
  if (e.target && e.target.id === 'pageJumpInput' && e.key === 'Enter') {
    e.preventDefault();
    applyPageJump(e.target);
  }
});

paginationBar.addEventListener('input', (e) => {
  if (e.target && e.target.id === 'pageJumpInput') {
    e.target.classList.remove('invalid');
    const hintEl = document.getElementById('pageJumpHint');
    if (hintEl) hintEl.textContent = '';
  }
});

[searchInput, libraryFilter, categoryFilter, statusFilter].forEach(el => {
  if (!el) return;
  el.addEventListener('input', () => { currentPage = 1; renderTable(); });
  el.addEventListener('change', () => {
    if (el === libraryFilter && isItAdmin() && libraryFilter.value) {
      SELECTED_PORTAL_ORG_ID = libraryFilter.value;
    }
    currentPage = 1;
    renderTable();
  });
});

document.querySelectorAll('.kpi-card').forEach(card => {
  card.addEventListener('click', () => {
    const kpi = card.dataset.kpi;
    if (!kpi) return;
    document.querySelectorAll('.kpi-card').forEach(c => c.classList.remove('active'));
    activeKpiFilter = '';
    statusFilter.value = '';

    if (kpi === 'AVAILABLE' || kpi === 'OUT OF STOCK') {
      statusFilter.value = kpi;
      card.classList.add('active');
    } else if (kpi === 'BORROWED' || kpi === 'OVERDUE') {
      activeKpiFilter = kpi;
      card.classList.add('active');
    }
    currentPage = 1;
    renderTable();
  });
});

resetBtn.addEventListener('click', () => {
  searchInput.value = '';
  categoryFilter.value = '';
  statusFilter.value = '';
  activeKpiFilter = '';
  document.querySelectorAll('.kpi-card').forEach(c => c.classList.remove('active'));
  currentPage = 1;
  renderTable();
});

// Add Book Modal
const newBookOverlay = document.getElementById('newBookOverlay');
const bookTargetOrgSelect = document.getElementById('bookTargetOrgSelect');
const bookTitleInput = document.getElementById('bookTitle');
const bookDuplicateWarning = document.getElementById('bookDuplicateWarning');
const saveBookBtn = document.getElementById('saveBookBtn');

function normalizeTitle(str) {
  return String(str || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function findDuplicateBook(title, orgId) {
  const norm = normalizeTitle(title);
  if (!norm) return null;
  return BOOKS.find(b => b.orgId === orgId && normalizeTitle(b.title) === norm) || null;
}

function checkDuplicateBookTitle() {
  if (!bookTitleInput || !bookDuplicateWarning || !saveBookBtn) return null;
  const targetOrg = bookTargetOrgSelect ? bookTargetOrgSelect.value : SELECTED_PORTAL_ORG_ID;
  const dup = findDuplicateBook(bookTitleInput.value, targetOrg);

  if (dup) {
    bookDuplicateWarning.style.display = 'block';
    bookDuplicateWarning.innerHTML = `"${esc(dup.title)}" already exists in ${esc(getOrgName(targetOrg))} (${esc(dup.id)}). Use <strong>Manage</strong> on that book to add more copies.`;
    bookTitleInput.style.borderColor = '#dc3545';
    saveBookBtn.disabled = true;
  } else {
    bookDuplicateWarning.style.display = 'none';
    bookDuplicateWarning.innerHTML = '';
    bookTitleInput.style.borderColor = '';
    saveBookBtn.disabled = false;
  }
  return dup;
}

function openNewBookModal() {
  if (!isStaffCirculator()) {
    showToast('Only IT Admins or Library Admins can add books.');
    return;
  }
  document.getElementById('newBookForm')?.reset();
  const allowedOrgs = isItAdmin() ? ORGANIZATIONS : ORGANIZATIONS.filter(o => o.orgId === ACTIVE_USER.primaryOrgId);
  if (bookTargetOrgSelect) {
    bookTargetOrgSelect.innerHTML = allowedOrgs.map(o => `<option value="${esc(o.orgId)}" ${o.orgId === SELECTED_PORTAL_ORG_ID ? 'selected' : ''}>${esc(o.name)}</option>`).join('');
  }
  checkDuplicateBookTitle();
  newBookOverlay.classList.add('open');
  newBookOverlay.setAttribute('aria-hidden', 'false');
}

function closeNewBookModal() {
  newBookOverlay.classList.remove('open');
  newBookOverlay.setAttribute('aria-hidden', 'true');
}

bookTitleInput?.addEventListener('input', checkDuplicateBookTitle);
bookTargetOrgSelect?.addEventListener('change', checkDuplicateBookTitle);
document.getElementById('openNewBookBtn')?.addEventListener('click', openNewBookModal);
document.getElementById('closeNewBookBtn')?.addEventListener('click', closeNewBookModal);
newBookOverlay?.addEventListener('click', (e) => { if (e.target === newBookOverlay) closeNewBookModal(); });

document.getElementById('newBookForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const targetOrg = bookTargetOrgSelect.value;
  const dup = checkDuplicateBookTitle();
  if (dup) return;

  const payload = {
    action: 'add_book',
    orgId: targetOrg,
    isbn: document.getElementById('bookIsbn').value.trim(),
    title: bookTitleInput.value.trim(),
    author: document.getElementById('bookAuthor').value.trim(),
    category: bookCategorySelect.value,
    shelf: document.getElementById('bookShelf').value.trim(),
    copies: Math.max(1, Number(document.getElementById('bookCopies').value) || 1)
  };

  try {
    const res = await fetch('../api/portal_api.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!data.ok) {
      showToast(data.error || 'Failed to save book to database.');
      return;
    }

    e.target.reset();
    closeNewBookModal();
    if (typeof hydratePortalFromServer === 'function') await hydratePortalFromServer();
    showToast(`Saved ${data.bookCode} to ${getOrgName(targetOrg)} in LRNPH_OJT.`);
  } catch (err) {
    showToast('Server error while saving book.');
  }
});

// Manage Book Modal (Scoped to Organization Members & Staff)
const bookDetailsOverlay = document.getElementById('bookDetailsOverlay');
const bookDetailsBody = document.getElementById('bookDetailsBody');

function openBookDetails(bookId) {
  const b = BOOKS.find(item => item.id === bookId);
  if (!b) return;
  activeBookId = bookId;

  const staffCanCirculate = canManageOrg(b.orgId);
  const checkedOutCount = b.activeLoans.reduce((sum, l) => sum + (l.qty || 1), 0);
  const incidentTotal = getIncidentCount(b);
  const canDeleteBook = checkedOutCount === 0;

  const orgMembers = USERS_DB.filter(u =>
    u.role === 'it_admin' || u.memberships.some(m => m.orgId === b.orgId && m.status === 'Active')
  );
  const memberOptionsHtml = orgMembers.map(m =>
    `<option value="${esc(m.id)}">${esc(m.fullName)} (${esc(m.id)})</option>`
  ).join('');

  let actionFormHtml = '';
  if (!staffCanCirculate) {
    actionFormHtml = `<div class="meta-box" style="color:#686270; font-size:0.83rem;">You are viewing <strong>${esc(getOrgName(b.orgId))}</strong> as a Member. Use <strong>My Loans &amp; Reserve</strong> to borrow or reserve available copies.</div>`;
  } else if (manageActionMode === 'ISSUE') {
    actionFormHtml = `
      <div class="circ-form-grid" style="grid-template-columns: 1.5fr 0.7fr 1fr auto;">
        <div class="field-group">
          <label for="manageEmpSelect">Issue Copy To (Org Member)</label>
          <select id="manageEmpSelect" class="ctrl">${memberOptionsHtml}</select>
        </div>
        <div class="field-group">
          <label for="manageIssueQty">Copies</label>
          <input type="number" id="manageIssueQty" class="ctrl" min="1" max="${Math.max(1, b.available)}" value="1">
        </div>
        <div class="field-group">
          <label for="manageDueDate">Due Date</label>
          <input type="date" id="manageDueDate" class="ctrl" value="${defaultDueISO(14)}">
        </div>
        <button type="button" class="btn-issue" style="height:40px;" id="confirmIssueBtn" ${b.available <= 0 ? 'disabled' : ''}>Issue</button>
      </div>
    `;
  } else if (manageActionMode === 'RESERVE') {
    actionFormHtml = `
      <div class="circ-form-grid" style="grid-template-columns: 1.5fr 0.7fr 1fr auto;">
        <div class="field-group">
          <label for="manageResEmpSelect">Reserve Title For</label>
          <select id="manageResEmpSelect" class="ctrl">${memberOptionsHtml}</select>
        </div>
        <div class="field-group">
          <label for="manageResQty">Copies</label>
          <input type="number" id="manageResQty" class="ctrl" min="1" max="${Math.max(1, b.total)}" value="1">
        </div>
        <div class="field-group">
          <label for="managePickupDate">Pickup Date</label>
          <input type="date" id="managePickupDate" class="ctrl" value="${defaultDueISO(3)}">
        </div>
        <button type="button" class="btn-reserve" id="confirmReserveBtn">Reserve</button>
      </div>
    `;
  } else if (manageActionMode === 'STOCK') {
    const confirmBoxHtml = pendingStockConfirm
      ? `<div style="margin-top:12px; padding:12px 14px; border-radius:9px; background:#fff8eb; border:1px solid #f59e0b; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px;">
          <div style="font-size:0.84rem; color:#78350f;">
            Are you sure you want to <strong>${pendingStockConfirm.action === 'ADD' ? 'add' : 'remove'} ${pendingStockConfirm.amount} ${pendingStockConfirm.amount === 1 ? 'copy' : 'copies'}</strong>
            ${pendingStockConfirm.action === 'ADD' ? 'to' : 'from'} <strong>"${esc(b.title)}"</strong>?
          </div>
          <div style="display:flex; gap:8px;">
            <button type="button" class="btn-reset" style="height:34px; padding:0 12px;" id="cancelStockConfirmBtn">Cancel</button>
            <button type="button" class="${pendingStockConfirm.action === 'ADD' ? 'btn-issue' : 'btn-return'}" style="height:34px; padding:0 14px;" id="executeStockConfirmBtn">
              Yes, ${pendingStockConfirm.action === 'ADD' ? 'Add' : 'Remove'} ${pendingStockConfirm.amount}
            </button>
          </div>
        </div>`
      : '';

    const incidentsRestoreHtml = (b.incidents || []).length
      ? `<div style="margin-top:14px; padding-top:12px; border-top:1px dashed #d8ccd3;">
          <div class="section-heading">DESTROYED / MISSING COPIES (${incidentTotal}) &mdash; RESTORE OR REPLACE</div>
          ${b.incidents.map((inc, idx) => `
            <div class="borrower-pill-row" style="align-items:center;">
              <div>
                <span class="due-tag overdue">${esc(inc.type.toUpperCase())}</span>
                <strong>${inc.qty} ${inc.qty === 1 ? 'copy' : 'copies'}</strong> &bull; ${esc(inc.reportedBy)} (${esc(inc.reportedAt)})
                ${inc.reason ? `<div class="loan-item-meta">${esc(inc.reason)}</div>` : ''}
              </div>
              <div style="display:flex; align-items:center; gap:6px;">
                <input type="number" class="ctrl" style="width:68px; height:32px; text-align:center;" min="1" max="${inc.qty}" value="1" data-restore-qty-idx="${idx}">
                <button type="button" class="btn-issue" style="height:32px; padding:0 11px; font-size:0.76rem;" data-restore-inc-idx="${idx}">Restore Copy</button>
              </div>
            </div>
          `).join('')}
        </div>`
      : '';

    const deleteConfirmHtml = pendingDeleteBookConfirm
      ? `<div style="margin-top:10px; padding:12px 14px; border-radius:9px; background:#fff1f2; border:1px solid #f43f5e; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px;">
          <div style="font-size:0.84rem; color:#9f1239;">
            Are you sure you want to permanently delete <strong>"${esc(b.title)}"</strong> (${esc(b.id)})?
          </div>
          <div style="display:flex; gap:8px;">
            <button type="button" class="btn-reset" style="height:34px; padding:0 12px;" id="cancelDeleteBookBtn">Cancel</button>
            <button type="button" class="btn-return" style="height:34px; padding:0 14px;" id="confirmDeleteBookBtn">Yes, Delete Book</button>
          </div>
        </div>`
      : '';

    actionFormHtml = `
      <div class="meta-box">
        <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:12px;">
          <div>
            <div class="meta-lbl">Quick Single-Copy Adjustment</div>
            <div style="font-size:0.84rem; color:#2b2730; margin-top:2px;">
              Available on Shelf: <strong>${b.available}</strong> &bull; Active Total: <strong>${b.total}</strong> &bull; Checked Out: <strong>${checkedOutCount}</strong>
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <button type="button" class="btn-return" style="height:36px; padding:0 14px;" id="quickMinusOneBtn" ${b.available <= 0 ? 'disabled' : ''}>&minus; 1</button>
            <button type="button" class="btn-issue" style="height:36px; padding:0 14px;" id="quickPlusOneBtn">+ 1</button>
          </div>
        </div>

        <form id="stockBatchForm" style="margin-top:14px; padding-top:12px; border-top:1px dashed #d8ccd3; display:flex; flex-wrap:wrap; align-items:flex-end; gap:10px;">
          <div class="field-group" style="flex:1; min-width:160px;">
            <label for="stockAdjustAmount">Or Type Custom Amount (Press Enter to Add)</label>
            <input type="number" id="stockAdjustAmount" class="ctrl" style="height:38px;" min="1" max="500" placeholder="e.g. 20" value="${pendingStockConfirm ? pendingStockConfirm.amount : ''}" required>
          </div>
          <button type="submit" class="btn-issue" style="height:38px; padding:0 14px;" id="askAddBatchBtn">Add Amount</button>
          <button type="button" class="btn-return" style="height:38px; padding:0 14px;" id="askRemoveBatchBtn" ${b.available <= 0 ? 'disabled' : ''}>Remove Amount</button>
        </form>

        ${confirmBoxHtml}

        <div style="margin-top:14px; padding-top:12px; border-top:1px dashed #d8ccd3; display:flex; flex-wrap:wrap; align-items:flex-end; gap:8px;">
          <div class="field-group" style="min-width:130px;">
            <label for="staffIncType">Tag Shelf Copy As</label>
            <select id="staffIncType" class="ctrl" style="height:36px;">
              <option value="Destroyed">Destroyed</option>
              <option value="Missing">Missing</option>
            </select>
          </div>
          <div class="field-group" style="width:76px;">
            <label for="staffIncQty">Qty</label>
            <input type="number" id="staffIncQty" class="ctrl" style="height:36px;" min="1" max="${Math.max(1, b.available)}" value="1">
          </div>
          <div class="field-group" style="flex:1; min-width:150px;">
            <label for="staffIncReason">Reason / Note</label>
            <input type="text" id="staffIncReason" class="ctrl" style="height:36px;" placeholder="e.g. Damaged on shelf">
          </div>
          <button type="button" class="btn-return" style="height:36px; padding:0 12px;" id="staffLogIncidentBtn" ${b.available <= 0 ? 'disabled' : ''}>Tag Incident</button>
        </div>

        ${incidentsRestoreHtml}

        <div style="margin-top:16px; padding-top:12px; border-top:1px solid #e7dfe4; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px;">
          <div style="font-size:0.79rem; color:#686270;">
            ${canDeleteBook
              ? 'All copies are accounted for. You may delete this book entry.'
              : `Cannot delete while <strong>${checkedOutCount} ${checkedOutCount === 1 ? 'copy is' : 'copies are'}</strong> still checked out.`}
          </div>
          <button type="button" class="btn-return" style="height:36px; padding:0 14px;" id="askDeleteBookBtn" ${canDeleteBook ? '' : 'disabled'}>Delete Book Entry</button>
        </div>
        ${deleteConfirmHtml}
      </div>
    `;
  } else {
    actionFormHtml = b.activeLoans.length
      ? `<div>
          ${b.activeLoans.map(l => `
            <div class="borrower-pill-row">
              <div>
                <strong>${esc(l.borrowerName)}</strong> (${esc(l.borrowerId)}) &bull; Qty: <strong>${l.qty || 1}</strong> &bull; Asset: <strong>${esc(l.assetCode)}</strong>
                <div class="loan-item-meta">Borrowed: ${esc(l.borrowedAt)} &bull; Due: <strong>${esc(l.dueDate)}</strong></div>
              </div>
              <button type="button" class="btn-return" data-return-loan-id="${esc(l.loanId)}">Mark Returned</button>
            </div>
          `).join('')}
        </div>`
      : `<div class="meta-box" style="color:#686270; font-size:0.83rem;">All copies are currently on the shelf.</div>`;
  }

  const activeLoansListHtml = b.activeLoans.length
    ? b.activeLoans.map(l => {
        const extBadge = (staffCanCirculate && l.extension && l.extension.status === 'Pending')
          ? `<button type="button" class="action-btn" data-review-ext-loan="${esc(l.loanId)}" data-review-tab="APPEAL">Review Extension</button>`
          : '';
        const incBadge = (staffCanCirculate && l.incident && l.incident.status === 'Pending')
          ? `<button type="button" class="btn-return" style="height:30px; padding:0 10px; font-size:0.75rem;" data-review-ext-loan="${esc(l.loanId)}" data-review-tab="REPORT">Review ${esc(l.incident.type)} Report</button>`
          : '';
        const statusTag = (!extBadge && !incBadge)
          ? `<span class="due-tag ${l.overdue ? 'overdue' : ''}">${l.overdue ? 'OVERDUE' : 'ACTIVE'}</span>`
          : '';

        return `
          <div class="borrower-pill-row">
            <div>
              <strong>${esc(l.borrowerName)}</strong> (${esc(l.borrowerId)}) &bull; <strong>${l.qty || 1} ${(l.qty || 1) === 1 ? 'copy' : 'copies'}</strong> &mdash; <span style="color:#686270;">${esc(l.assetCode)}</span>
              <div class="loan-item-meta">Borrowed: ${esc(l.borrowedAt)} &bull; Due Date: <strong>${esc(l.dueDate)}</strong></div>
              ${l.extension ? `<div class="loan-item-meta">Extension: <strong>${esc(l.extension.status)}</strong> (New due: ${esc(l.extension.requestedDueDate)})</div>` : ''}
              ${l.incident ? `<div class="loan-item-meta" style="color:#dc3545;">Reported ${esc(l.incident.type)} (&times;${l.incident.qty}): <strong>${esc(l.incident.status)}</strong></div>` : ''}
            </div>
            <div style="display:flex; gap:6px; align-items:center;">${extBadge}${incBadge}${statusTag}</div>
          </div>
        `;
      }).join('')
    : `<div style="font-size:0.82rem; color:#686270;">No copies currently checked out.</div>`;

  const visibleModalReservations = b.reservations.filter(
    r => r.status === 'Pending' || r.status === 'Approved' || reviewedResIdsThisSession.has(r.resId)
  );

  const reservationsListHtml = visibleModalReservations.length
    ? visibleModalReservations.map(r => {
        const isPending = r.status === 'Pending';
        const isApproved = r.status === 'Approved';
        const staffControls = (staffCanCirculate && isPending)
          ? `
            <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin-top:8px;">
              <button type="button" class="action-btn" data-approve-res-id="${esc(r.resId)}" ${b.available < (r.qty || 1) ? 'disabled' : ''}>Approve</button>
              <input type="text" class="ctrl" style="height:32px; width:210px; font-size:0.78rem;" data-decline-reason-input="${esc(r.resId)}" placeholder="Decline reason (optional)">
              <button type="button" class="btn-return" style="height:32px; padding:0 11px; font-size:0.76rem;" data-decline-res-id="${esc(r.resId)}">Decline</button>
            </div>
          `
          : (staffCanCirculate && isApproved)
            ? `
              <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:flex-end; margin-top:10px; padding-top:8px; border-top:1px dashed #e2e8f0;">
                <div style="display:flex; flex-direction:column; gap:3px;">
                  <label style="font-size:0.7rem; font-weight:700; color:#475569; text-transform:uppercase; letter-spacing:0.03em;">Return Due Date</label>
                  <input type="date" class="ctrl" style="height:34px; width:165px; font-size:0.8rem;" data-convert-due-input="${esc(r.resId)}" value="${defaultDueISO(14)}" title="Select the return due date before switching to borrowed">
                </div>
                <button type="button" class="btn-issue" style="height:34px; padding:0 14px; font-size:0.78rem;" data-convert-res-id="${esc(r.resId)}">Switch to Borrowed</button>
              </div>
            `
            : '';

        return `
          <div class="borrower-pill-row" style="align-items:flex-start;">
            <div style="flex:1;">
              <strong>${esc(r.userName)}</strong> (${esc(r.userId)}) &bull; <strong>${r.qty || 1} ${(r.qty || 1) === 1 ? 'copy' : 'copies'}</strong>
              <div class="loan-item-meta">Requested: ${esc(r.reservedAt)} &bull; Pickup Date: <strong>${esc(r.pickupDate)}</strong></div>
              ${r.declineReason ? `<div style="color:#dc3545; font-size:0.76rem; margin-top:4px;"><strong>Reason:</strong> ${esc(r.declineReason)}</div>` : ''}
              ${staffControls}
            </div>
            <span class="due-tag ${r.status === 'Declined' ? 'overdue' : 'reserved'}">${esc(r.status)}</span>
          </div>
        `;
      }).join('')
    : `<div style="font-size:0.82rem; color:#686270;">No reservations on this title.</div>`;

  const bottomSectionsHtml = manageActionMode === 'STOCK'
    ? ''
    : `
      <div style="margin-top:16px;">
        <div class="section-heading">CURRENT BORROWERS &amp; DUE DATES (${b.activeLoans.length})</div>
        ${activeLoansListHtml}
      </div>

      <div style="margin-top:14px;">
        <div class="section-heading">RESERVATION REQUESTS &amp; APPROVALS (${visibleModalReservations.length})</div>
        ${reservationsListHtml}
      </div>
    `;

  bookDetailsBody.innerHTML = `
    <div class="detail-grid">
      <div class="meta-box"><div class="meta-lbl">Book ID &amp; Library</div><div class="meta-val">${esc(b.id)} &bull; ${esc(getOrgName(b.orgId))}</div></div>
      <div class="meta-box"><div class="meta-lbl">ISBN / Code</div><div class="meta-val">${esc(b.isbn)}</div></div>
      <div class="meta-box"><div class="meta-lbl">Active Stock</div><div class="meta-val">${b.available} of ${b.total} Available${incidentTotal ? ` <span style="color:#dc3545; font-size:0.78rem;">(${incidentTotal} Destroyed/Missing)</span>` : ''}</div></div>
    </div>

    <div class="meta-box" style="margin-bottom:12px;">
      <div class="meta-lbl">Title, Author &amp; Shelf</div>
      <div class="meta-val">${esc(b.title)} &mdash; <span style="font-weight:500; color:#686270;">${esc(b.author)} &bull; ${esc(b.shelf)}</span></div>
    </div>

    ${staffCanCirculate ? `
      <div class="manage-tabs">
        <button type="button" class="manage-tab-btn ${manageActionMode === 'ISSUE' ? 'active' : ''}" data-manage-mode="ISSUE">Issue Copy</button>
        <button type="button" class="manage-tab-btn ${manageActionMode === 'RESERVE' ? 'active' : ''}" data-manage-mode="RESERVE">Reserve Title</button>
        <button type="button" class="manage-tab-btn ${manageActionMode === 'RETURN' ? 'active' : ''}" data-manage-mode="RETURN">Mark Returned (${b.activeLoans.length})</button>
        <button type="button" class="manage-tab-btn ${manageActionMode === 'STOCK' ? 'active' : ''}" data-manage-mode="STOCK">Adjust Copies</button>
      </div>
    ` : ''}

    ${actionFormHtml}
    ${bottomSectionsHtml}
  `;

  bookDetailsOverlay.classList.add('open');
  bookDetailsOverlay.setAttribute('aria-hidden', 'false');
}

function closeBookDetails() {
  if (activeBookId && reviewedResIdsThisSession.size > 0) {
    const b = BOOKS.find(item => item.id === activeBookId);
    if (b) {
      b.reservations = b.reservations.filter(r => !reviewedResIdsThisSession.has(r.resId));
    }
    reviewedResIdsThisSession.clear();
  }
  bookDetailsOverlay.classList.remove('open');
  bookDetailsOverlay.setAttribute('aria-hidden', 'true');
  activeBookId = null;
  pendingStockConfirm = null;
  pendingDeleteBookConfirm = false;
}

bookBody?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-book-id]');
  if (btn) {
    manageActionMode = 'ISSUE';
    pendingStockConfirm = null;
    pendingDeleteBookConfirm = false;
    openBookDetails(btn.dataset.bookId);
  }
});

bookDetailsBody?.addEventListener('submit', (e) => {
  if (e.target.id !== 'stockBatchForm') return;
  e.preventDefault();
  const b = BOOKS.find(item => item.id === activeBookId);
  if (!b || !canManageOrg(b.orgId)) return;

  const amt = Math.max(1, Number(document.getElementById('stockAdjustAmount')?.value) || 0);
  if (!amt) return;
  pendingStockConfirm = { action: 'ADD', amount: amt };
  openBookDetails(b.id);
});

bookDetailsBody?.addEventListener('click', (e) => {
  const b = BOOKS.find(item => item.id === activeBookId);
  if (!b) return;

  const modeBtn = e.target.closest('[data-manage-mode]');
  if (modeBtn) {
    manageActionMode = modeBtn.dataset.manageMode;
    pendingStockConfirm = null;
    pendingDeleteBookConfirm = false;
    openBookDetails(b.id);
    return;
  }

  const reviewExtBtn = e.target.closest('[data-review-ext-loan]');
  if (reviewExtBtn) {
    const loanId = reviewExtBtn.dataset.reviewExtLoan;
    const tab = reviewExtBtn.dataset.reviewTab || 'APPEAL';
    const bookId = b.id;
    closeBookDetails();
    if (typeof openExtensionModal === 'function') openExtensionModal(bookId, loanId, tab);
    return;
  }

  if (!canManageOrg(b.orgId)) return;

  if (e.target.id === 'quickPlusOneBtn') {
    pendingStockConfirm = { action: 'ADD', amount: 1 };
    openBookDetails(b.id);
    return;
  }

  if (e.target.id === 'quickMinusOneBtn') {
    if (b.available <= 0) {
      showToast('No available copies on the shelf to remove.');
      return;
    }
    pendingStockConfirm = { action: 'REMOVE', amount: 1 };
    openBookDetails(b.id);
    return;
  }

  if (e.target.id === 'askRemoveBatchBtn') {
    const amt = Math.max(1, Number(document.getElementById('stockAdjustAmount')?.value) || 0);
    if (!amt) {
      showToast('Enter how many copies to remove first.');
      return;
    }
    if (amt > b.available) {
      showToast(`Only ${b.available} available ${b.available === 1 ? 'copy' : 'copies'} on the shelf can be removed.`);
      return;
    }
    pendingStockConfirm = { action: 'REMOVE', amount: amt };
    openBookDetails(b.id);
    return;
  }

  if (e.target.id === 'cancelStockConfirmBtn') {
    pendingStockConfirm = null;
    openBookDetails(b.id);
    return;
  }

  if (e.target.id === 'executeStockConfirmBtn' && pendingStockConfirm) {
    const { action, amount } = pendingStockConfirm;
    const confirmBtn = e.target;
    confirmBtn.disabled = true;

    (async () => {
      try {
        const res = await fetch('../api/portal_api.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            action: 'adjust_book_copies',
            bookCode: b.id,
            adjustType: action,
            amount
          })
        });
        const data = await res.json();
        if (!data.ok) {
          confirmBtn.disabled = false;
          showToast(data.error || 'Failed to update copies in database.');
          return;
        }

        pendingStockConfirm = null;
        if (typeof hydratePortalFromServer === 'function') {
          await hydratePortalFromServer(true);
        }
        renderTable();
        openBookDetails(b.id);
        showToast(data.message || 'Book copies updated.');
      } catch (err) {
        confirmBtn.disabled = false;
        showToast('Server error while updating copies.');
      }
    })();
    return;
  }

  if (e.target.id === 'staffLogIncidentBtn') {
    const type = document.getElementById('staffIncType')?.value || 'Destroyed';
    const qty = Math.max(1, Math.min(b.available, Number(document.getElementById('staffIncQty')?.value) || 1));
    const reason = document.getElementById('staffIncReason')?.value.trim() || 'Logged during library inspection';
    if (b.available <= 0) return;

    b.available -= qty;
    b.total = Math.max(0, b.total - qty);
    b.incidents = b.incidents || [];
    b.incidents.push({
      incId: 'INC-' + Math.floor(200 + Math.random() * 700),
      type,
      qty,
      reportedBy: `${ACTIVE_USER.fullName} (Staff)`,
      reportedAt: todayISO(),
      reason
    });

    recordAuditLog({
      orgId: b.orgId,
      category: 'INCIDENT',
      action: `STAFF_TAGGED_${type.toUpperCase()}`,
      targetId: b.id,
      details: `Tagged ${qty} shelf ${qty === 1 ? 'copy' : 'copies'} of "${b.title}" as ${type}: ${reason}`
    });

    renderTable();
    openBookDetails(b.id);
    showToast(`Tagged ${qty} ${qty === 1 ? 'copy' : 'copies'} of "${b.title}" as ${type}.`);
    return;
  }

  const restoreBtn = e.target.closest('[data-restore-inc-idx]');
  if (restoreBtn) {
    const idx = Number(restoreBtn.dataset.restoreIncIdx);
    const inc = (b.incidents || [])[idx];
    if (!inc) return;
    const qtyInput = bookDetailsBody.querySelector(`[data-restore-qty-idx="${idx}"]`);
    const restoreQty = Math.max(1, Math.min(inc.qty, Number(qtyInput?.value) || 1));

    inc.qty -= restoreQty;
    if (inc.qty <= 0) b.incidents.splice(idx, 1);

    b.total += restoreQty;
    b.available += restoreQty;

    recordAuditLog({
      orgId: b.orgId,
      category: 'BOOK',
      action: 'RESTORED_COPIES',
      targetId: b.id,
      details: `Restored ${restoreQty} ${restoreQty === 1 ? 'copy' : 'copies'} back to "${b.title}".`
    });

    renderTable();
    openBookDetails(b.id);
    showToast(`Restored ${restoreQty} ${restoreQty === 1 ? 'copy' : 'copies'} back to "${b.title}".`);
    return;
  }

  if (e.target.id === 'askDeleteBookBtn') {
    const checkedOut = b.activeLoans.reduce((s, l) => s + (l.qty || 1), 0);
    if (checkedOut > 0) {
      showToast('Cannot delete book while copies are still borrowed.');
      return;
    }
    pendingDeleteBookConfirm = true;
    openBookDetails(b.id);
    return;
  }

  if (e.target.id === 'cancelDeleteBookBtn') {
    pendingDeleteBookConfirm = false;
    openBookDetails(b.id);
    return;
  }

  if (e.target.id === 'confirmDeleteBookBtn') {
    const checkedOut = b.activeLoans.reduce((s, l) => s + (l.qty || 1), 0);
    if (checkedOut > 0) return;
    const delBtn = e.target;
    delBtn.disabled = true;

    (async () => {
      try {
        const res = await fetch('../api/portal_api.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            action: 'delete_book',
            bookCode: b.id
          })
        });
        const data = await res.json();
        if (!data.ok) {
          delBtn.disabled = false;
          showToast(data.error || 'Failed to delete book from database.');
          return;
        }

        closeBookDetails();
        if (typeof hydratePortalFromServer === 'function') {
          await hydratePortalFromServer(true);
        }
        renderTable();
        showToast(data.message || `Deleted "${b.title}".`);
      } catch (err) {
        delBtn.disabled = false;
        showToast('Server error while deleting book.');
      }
    })();
    return;
  }

  if (e.target.id === 'confirmIssueBtn' && b.available > 0) {
    const empId = document.getElementById('manageEmpSelect').value;
    const dueDate = document.getElementById('manageDueDate').value || defaultDueISO(14);
    const qty = Math.max(1, Number(document.getElementById('manageIssueQty')?.value) || 1);
    if (qty > b.available) {
      showToast(`Only ${b.available} cop${b.available === 1 ? 'y' : 'ies'} available.`);
      return;
    }

    const issueBtn = e.target;
    issueBtn.disabled = true;

    (async () => {
      try {
        const res = await fetch('../api/portal_api.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            action: 'issue_borrow',
            bookCode: b.id,
            targetUserCode: empId,
            qty,
            dueDate
          })
        });
        const data = await res.json();
        if (!data.ok) {
          issueBtn.disabled = false;
          showToast(data.error || 'Failed to issue book copy.');
          return;
        }
        if (typeof hydratePortalFromServer === 'function') await hydratePortalFromServer(true);
        if (typeof renderDashboardView === 'function') renderDashboardView();
        renderTable();
        openBookDetails(b.id);
        showToast(data.message || `Issued "${b.title}".`);
      } catch (err) {
        issueBtn.disabled = false;
        showToast('Server error while issuing copy.');
      }
    })();
    return;
  }

  if (e.target.id === 'confirmReserveBtn') {
    const empId = document.getElementById('manageResEmpSelect').value;
    const pickupDate = document.getElementById('managePickupDate').value || defaultDueISO(3);
    const qty = Math.max(1, Math.min(b.total, Number(document.getElementById('manageResQty')?.value) || 1));

    const resBtn = e.target;
    resBtn.disabled = true;

    (async () => {
      try {
        const res = await fetch('../api/portal_api.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            action: 'reserve_book',
            bookCode: b.id,
            targetUserCode: empId,
            pickupDate,
            qty
          })
        });
        const data = await res.json();
        if (!data.ok) {
          resBtn.disabled = false;
          showToast(data.error || 'Failed to create reservation.');
          return;
        }
        if (typeof hydratePortalFromServer === 'function') await hydratePortalFromServer(true);
        if (typeof renderDashboardView === 'function') renderDashboardView();
        renderTable();
        openBookDetails(b.id);
        showToast(data.message || `Reservation created.`);
      } catch (err) {
        resBtn.disabled = false;
        showToast('Server error while creating reservation.');
      }
    })();
    return;
  }

  const convertBtn = e.target.closest('[data-convert-res-id]');
  if (convertBtn) {
    const resCode = convertBtn.dataset.convertResId;
    const dueInput = bookDetailsBody.querySelector(`[data-convert-due-input="${resCode}"]`);
    const dueDate = dueInput?.value || defaultDueISO(14);
    convertBtn.disabled = true;

    (async () => {
      try {
        const res = await fetch('../api/portal_api.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            action: 'convert_reservation_to_borrow',
            resCode,
            dueDate
          })
        });
        const data = await res.json();
        if (!data.ok) {
          convertBtn.disabled = false;
          showToast(data.error || 'Failed to switch reservation to borrowed.');
          return;
        }
        if (typeof hydratePortalFromServer === 'function') await hydratePortalFromServer(true);
        if (typeof renderDashboardView === 'function') renderDashboardView();
        renderTable();
        if (typeof renderMyLoansView === 'function') renderMyLoansView();
        openBookDetails(b.id);
        showToast(data.message || 'Switched reservation to Borrowed.');
      } catch (err) {
        convertBtn.disabled = false;
        showToast('Server error while switching reservation to borrowed.');
      }
    })();
    return;
  }

  const approveBtn = e.target.closest('[data-approve-res-id]');
  if (approveBtn) {
    const resCode = approveBtn.dataset.approveResId;
    approveBtn.disabled = true;

    (async () => {
      try {
        const res = await fetch('../api/portal_api.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            action: 'approve_reservation',
            resCode
          })
        });
        const data = await res.json();
        if (!data.ok) {
          approveBtn.disabled = false;
          showToast(data.error || 'Failed to approve reservation.');
          return;
        }
        if (typeof hydratePortalFromServer === 'function') await hydratePortalFromServer(true); 
        if (typeof renderDashboardView === 'function') renderDashboardView();
        renderTable();
        if (typeof renderMyLoansView === 'function') renderMyLoansView();
        openBookDetails(b.id);
        showToast(data.message || 'Reservation approved.');
      } catch (err) {
        approveBtn.disabled = false;
        showToast('Server error while approving reservation.');
      }
    })();
    return;
  }

  const declineBtn = e.target.closest('[data-decline-res-id]');
  if (declineBtn) {
    const resCode = declineBtn.dataset.declineResId;
    const reasonInput = bookDetailsBody.querySelector(`[data-decline-reason-input="${resCode}"]`);
    const reasonText = (reasonInput ? reasonInput.value.trim() : '') || 'Request declined by Library Admin.';
    declineBtn.disabled = true;

    (async () => {
      try {
        const res = await fetch('../api/portal_api.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            action: 'decline_reservation',
            resCode,
            reason: reasonText
          })
        });
        const data = await res.json();
        if (!data.ok) {
          declineBtn.disabled = false;
          showToast(data.error || 'Failed to decline reservation.');
          return;
        }
        if (typeof hydratePortalFromServer === 'function') await hydratePortalFromServer(true);
        if (typeof renderDashboardView === 'function') renderDashboardView();
        renderTable();
        if (typeof renderMyLoansView === 'function') renderMyLoansView();
        openBookDetails(b.id);
        showToast(data.message || 'Reservation declined.');
      } catch (err) {
        declineBtn.disabled = false;
        showToast('Server error while declining reservation.');
      }
    })();
    return;
  }

  const returnBtn = e.target.closest('[data-return-loan-id]');
  if (returnBtn) {
    const borrowCode = returnBtn.dataset.returnLoanId;
    returnBtn.disabled = true;

    (async () => {
      try {
        const res = await fetch('../api/portal_api.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            action: 'return_borrow',
            borrowCode
          })
        });
        const data = await res.json();
        if (!data.ok) {
          returnBtn.disabled = false;
          showToast(data.error || 'Failed to return book copy.');
          return;
        }
        if (typeof hydratePortalFromServer === 'function') await hydratePortalFromServer(true);
        if (typeof renderDashboardView === 'function') renderDashboardView();
        renderTable();
        openBookDetails(b.id);
        showToast(data.message || 'Marked copy as returned.');
      } catch (err) {
        returnBtn.disabled = false;
        showToast('Server error while returning copy.');
      }
    })();
  }
});

document.getElementById('closeDetailsBtn')?.addEventListener('click', closeBookDetails);
bookDetailsOverlay?.addEventListener('click', (e) => { if (e.target === bookDetailsOverlay) closeBookDetails(); });

const escapeHtml = typeof escHtml === 'function'
  ? escHtml
  : (str) => String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

window.CATEGORIES_DB = window.CATEGORIES_DB || [];

function getScopedCategoriesForOrg(orgCode) {
  return window.CATEGORIES_DB.filter(c => c.orgId === 'GLOBAL' || !orgCode || c.orgId === orgCode);
}   
function refreshCategoryDropdowns() {
  const filterSel = document.getElementById('categoryFilter');
  const bookCatSel = document.getElementById('bookCategory');
  const activeLib = document.getElementById('libraryFilter')?.value || '';
  const bookOrg = document.getElementById('bookTargetOrgSelect')?.value || activeLib;

  if (filterSel) {
    const prev = filterSel.value;
    const list = getScopedCategoriesForOrg(activeLib);
    filterSel.innerHTML = '<option value="">All Categories</option>' +
      list.map(c => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`).join('');
    filterSel.value = prev;
  }

  if (bookCatSel) {
    const prev = bookCatSel.value;
    const list = getScopedCategoriesForOrg(bookOrg);
    bookCatSel.innerHTML = '<option value="" disabled selected>Select Category</option>' +
      list.map(c => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`).join('');
    if (prev) bookCatSel.value = prev;
  }
}

function renderCategoriesModalTable() {
  const tbody = document.getElementById('categoriesTableBody');
  const orgSel = document.getElementById('catTargetOrgSelect');
  if (!tbody || !orgSel) return;

  if (isItAdmin()) {
    orgSel.innerHTML = `<option value="GLOBAL">All Libraries (Global Default)</option>` +
      ORGANIZATIONS.map(o => `<option value="${escapeHtml(o.orgId)}">${escapeHtml(o.name)}</option>`).join('');
  } else {
    const myOrg = ORGANIZATIONS.find(o => o.orgId === ACTIVE_USER.primaryOrgId);
    orgSel.innerHTML = myOrg ? `<option value="${escapeHtml(myOrg.orgId)}">${escapeHtml(myOrg.name)}</option>` : '';
  }

  const visibleCats = isItAdmin()
    ? CATEGORIES_DB
    : CATEGORIES_DB.filter(c => c.orgId === 'GLOBAL' || c.orgId === ACTIVE_USER.primaryOrgId);

  tbody.innerHTML = visibleCats.map(c => {
    const canEdit = isItAdmin() || c.orgId === ACTIVE_USER.primaryOrgId;
    const scopeLabel = c.orgId === 'GLOBAL' ? 'Global' : getOrgName(c.orgId);
    return `
      <tr>
        <td><strong>${escapeHtml(c.name)}</strong><div style="font-size:0.74rem; color:#686270;">${escapeHtml(c.description || '')}</div></td>
        <td>${escapeHtml(scopeLabel)}</td>
        <td>${c.bookCount || 0}</td>
        <td style="white-space:nowrap;">
          ${canEdit ? `
            <button type="button" class="btn-reset" style="height:28px; padding:0 8px; font-size:0.74rem;" onclick="startEditCategory(${c.id})">Edit</button>
            <button type="button" class="btn-reset" style="height:28px; padding:0 8px; font-size:0.74rem; color:#dc2626;" onclick="deleteCategoryItem(${c.id}, '${escapeHtml(c.name)}')">Delete</button>
          ` : '<span style="font-size:0.74rem; color:#686270;">Default</span>'}
        </td>
      </tr>
    `;
  }).join('');
}

window.startEditCategory = function (catId) {
  const cat = CATEGORIES_DB.find(c => Number(c.id) === Number(catId));
  if (!cat) return;
  document.getElementById('editCategoryId').value = cat.id;
  document.getElementById('catNameInput').value = cat.name;
  document.getElementById('catDescInput').value = cat.description || '';
  document.getElementById('catTargetOrgSelect').value = cat.orgId;
  document.getElementById('saveCategoryBtn').textContent = 'UPDATE CATEGORY';
  document.getElementById('cancelEditCategoryBtn').style.display = 'inline-block';
};

window.deleteCategoryItem = async function (catId, catName) {
  if (!confirm(`Delete category "${catName}"?`)) return;
  const res = await fetch('../api/portal_api.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ action: 'delete_category', categoryId: catId })
  });
  const data = await res.json();
  if (!data.ok) {
    showToast(data.error || 'Could not delete category.');
    return;
  }
  await hydratePortalFromServer();
  refreshCategoryDropdowns();
  renderCategoriesModalTable();
  showToast(`Deleted category "${catName}".`);
};

document.getElementById('openManageCategoriesBtn')?.addEventListener('click', () => {
  renderCategoriesModalTable();
  document.getElementById('manageCategoriesOverlay').classList.add('open');
});

document.getElementById('closeManageCategoriesBtn')?.addEventListener('click', () => {
  document.getElementById('manageCategoriesOverlay').classList.remove('open');
});

document.getElementById('cancelEditCategoryBtn')?.addEventListener('click', () => {
  document.getElementById('categoryForm').reset();
  document.getElementById('editCategoryId').value = '0';
  document.getElementById('saveCategoryBtn').textContent = '+ ADD CATEGORY';
  document.getElementById('cancelEditCategoryBtn').style.display = 'none';
});

document.getElementById('categoryForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    action: 'save_category',
    categoryId: Number(document.getElementById('editCategoryId').value) || 0,
    orgId: document.getElementById('catTargetOrgSelect').value,
    name: document.getElementById('catNameInput').value.trim(),
    description: document.getElementById('catDescInput').value.trim()
  };

  const res = await fetch('../api/portal_api.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!data.ok) {
    showToast(data.error || 'Failed to save category.');
    return;
  }

  document.getElementById('cancelEditCategoryBtn').click();
  await hydratePortalFromServer();
  refreshCategoryDropdowns();
  renderCategoriesModalTable();
  showToast(`Saved category "${payload.name}".`);
});

document.getElementById('libraryFilter')?.addEventListener('change', refreshCategoryDropdowns);
document.getElementById('bookTargetOrgSelect')?.addEventListener('change', refreshCategoryDropdowns);