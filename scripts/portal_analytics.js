// ============================================================================
// PORTAL ANALYTICS: Live Dashboard (Bar Chart & Pie Wheel) + Scoped Audit Log
// ============================================================================
const auditSearchInput = document.getElementById('auditSearchInput');
const auditOrgFilter = document.getElementById('auditOrgFilter');
const auditActionFilter = document.getElementById('auditActionFilter');
const auditResetBtn = document.getElementById('auditResetBtn');
const auditPaginationBar = document.getElementById('auditPaginationBar');

function getScopedAuditLogs() {
  const accessibleIds = getAccessibleOrgIds();
  const selectedOrg = auditOrgFilter ? auditOrgFilter.value : '';
  const catFilter = auditActionFilter ? auditActionFilter.value : '';
  const q = auditSearchInput ? auditSearchInput.value.trim().toLowerCase() : '';

  return AUDIT_LOGS_DB.filter(entry => {
    if (!accessibleIds.includes(entry.orgId)) return false;
    if (isLibraryAdmin() && entry.orgId !== ACTIVE_USER.primaryOrgId) return false;
    if (selectedOrg && entry.orgId !== selectedOrg) return false;
    if (!isStaffCirculator() && entry.actorId !== ACTIVE_USER.id) return false;
    if (entry.action === 'ORG_REGISTRATION_PENDING' && !isItAdmin() && entry.actorId !== ACTIVE_USER.id) {
      return false;
    }
    if (catFilter && entry.category !== catFilter) return false;

    if (q) {
      const hay = `${entry.logId} ${entry.createdAt} ${getOrgName(entry.orgId)} ${entry.actorName} ${entry.actorId} ${entry.category} ${entry.action} ${entry.targetId} ${entry.details}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderAuditLogView() {
  const tbody = document.getElementById('auditTableBody');
  if (!tbody) return;

  const accessibleIds = getAccessibleOrgIds();
  if (auditOrgFilter) {
    const prevVal = auditOrgFilter.value;
    auditOrgFilter.innerHTML = (accessibleIds.length > 1 ? `<option value="">All My Libraries (${accessibleIds.length})</option>` : '') +
      accessibleIds.map(id => `<option value="${esc(id)}">${esc(getOrgName(id))}</option>`).join('');

    if (accessibleIds.length === 1) {
      auditOrgFilter.value = accessibleIds[0];
    } else if (prevVal && accessibleIds.includes(prevVal)) {
      auditOrgFilter.value = prevVal;
    } else if (isItAdmin() && SELECTED_PORTAL_ORG_ID) {
      auditOrgFilter.value = SELECTED_PORTAL_ORG_ID;
    }
  }

  const activeScopeLabel = auditOrgFilter && auditOrgFilter.value
    ? getOrgName(auditOrgFilter.value)
    : isLibraryAdmin()
      ? getOrgName(ACTIVE_USER.primaryOrgId)
      : 'All Accessible Libraries';

  const headingEl = document.getElementById('auditViewHeading');
  if (headingEl) headingEl.textContent = `Audit Log — ${activeScopeLabel}`;

  const captionEl = document.getElementById('auditScopeCaption');
  if (captionEl) {
    captionEl.innerHTML = isStaffCirculator()
      ? `Showing all recorded events strictly inside <strong>${esc(activeScopeLabel)}</strong>`
      : `Showing your personal activity log inside <strong>${esc(activeScopeLabel)}</strong>`;
  }

  const filtered = getScopedAuditLogs();
  const totalPages = Math.max(1, Math.ceil(filtered.length / AUDIT_PAGE_SIZE));
  if (auditCurrentPage > totalPages) auditCurrentPage = totalPages;

  const start = (auditCurrentPage - 1) * AUDIT_PAGE_SIZE;
  const pageRows = filtered.slice(start, start + AUDIT_PAGE_SIZE);

  if (!pageRows.length) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:26px; color:#686270;">No audit log entries recorded for ${esc(activeScopeLabel)} yet.</td></tr>`;
    if (auditPaginationBar) auditPaginationBar.innerHTML = '';
    return;
  }

  tbody.innerHTML = pageRows.map(entry => `
    <tr>
      <td>
        <span class="book-code">${esc(entry.logId)}</span>
        <span class="isbn-sub">${esc(entry.createdAt)}</span>
      </td>
      <td><strong>${esc(getOrgName(entry.orgId))}</strong></td>
      <td>
        <strong>${esc(entry.actorName)}</strong>
        <span class="isbn-sub">${esc(entry.actorId)} &bull; ${esc(entry.actorRole.replace('_', ' ').toUpperCase())}</span>
      </td>
      <td><span class="pill st-available">${esc(entry.category)}</span></td>
      <td>
        <strong>${esc(entry.action.replace(/_/g, ' '))}</strong>
        <span class="isbn-sub">${esc(entry.targetId)}</span>
      </td>
      <td style="max-width:320px;">${esc(entry.details)}</td>
    </tr>
  `).join('');

  if (auditPaginationBar) {
    if (totalPages <= 1) {
      auditPaginationBar.innerHTML = '';
    } else {
      let btns = '';
      for (let p = 1; p <= totalPages; p++) {
        btns += `<button type="button" class="page-btn ${p === auditCurrentPage ? 'active' : ''}" data-audit-page="${p}">${p}</button>`;
      }
      auditPaginationBar.innerHTML = btns;
    }
  }
}

[auditSearchInput, auditOrgFilter, auditActionFilter].forEach(el => {
  if (!el) return;
  el.addEventListener('input', () => { auditCurrentPage = 1; renderAuditLogView(); });
  el.addEventListener('change', () => { auditCurrentPage = 1; renderAuditLogView(); });
});

auditResetBtn?.addEventListener('click', () => {
  if (auditSearchInput) auditSearchInput.value = '';
  if (auditActionFilter) auditActionFilter.value = '';
  auditCurrentPage = 1;
  renderAuditLogView();
});

auditPaginationBar?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-audit-page]');
  if (!btn) return;
  auditCurrentPage = Number(btn.dataset.auditPage);
  renderAuditLogView();
});

// Live Interactive Analytics Dashboard (Daily / Weekly / Monthly / Yearly)
const ALL_DASH_METRICS = [
  { key: 'BORROWS',      label: 'Borrows',           color: '#2563eb' },
  { key: 'RETURNS',      label: 'Returns',           color: '#16a34a' },
  { key: 'RESERVATIONS', label: 'Reservations',      color: '#0891b2' },
  { key: 'INCIDENTS',    label: 'Incident Reports',  color: '#dc2626' },
  { key: 'EXTENSIONS',   label: 'Extensions',        color: '#d97706' },
  { key: 'SIGNUPS',      label: 'New User Sign-Ups', color: '#7c3aed' },
  { key: 'LEAVES',       label: 'User Leaves',       color: '#475569' }
];

const MEMBER_METRIC_KEYS = ['BORROWS', 'RETURNS', 'RESERVATIONS', 'INCIDENTS', 'EXTENSIONS'];

function getVisibleDashMetrics() {
  if (typeof isStaffCirculator === 'function' && isStaffCirculator()) {
    return ALL_DASH_METRICS;
  }
  return ALL_DASH_METRICS.filter(m => MEMBER_METRIC_KEYS.includes(m.key));
}

let dashTimeframe = 'DAILY';
let dashStatFilter = 'ALL';

const BASELINE_DASH_EVENTS = [
  { orgId: 'ORG-LRN', metric: 'BORROWS',    date: '2026-01-14', qty: 6 },
  { orgId: 'ORG-LRN', metric: 'RETURNS',    date: '2026-01-22', qty: 5 },
  { orgId: 'ORG-TC',  metric: 'SIGNUPS',    date: '2026-02-10', qty: 3 },
  { orgId: 'ORG-LRN', metric: 'BORROWS',    date: '2026-03-18', qty: 8 },
  { orgId: 'ORG-FD',  metric: 'RETURNS',    date: '2026-04-09', qty: 4 },
  { orgId: 'ORG-LRN', metric: 'EXTENSIONS', date: '2026-05-15', qty: 2 },
  { orgId: 'ORG-TC',  metric: 'INCIDENTS',  date: '2026-06-20', qty: 1 },
  { orgId: 'ORG-LRN', metric: 'BORROWS',    date: '2026-07-12', qty: 7 },
  { orgId: 'ORG-FD',  metric: 'SIGNUPS',    date: '2026-08-19', qty: 4 },
  { orgId: 'ORG-LRN', metric: 'LEAVES',     date: '2026-09-05', qty: 1 },
  { orgId: 'ORG-TC',  metric: 'BORROWS',    date: '2026-10-11', qty: 9 },
  { orgId: 'ORG-LRN', metric: 'RETURNS',    date: '2026-10-25', qty: 7 },
  { orgId: 'ORG-LRN', metric: 'BORROWS',    date: '2026-11-28', qty: 4 },
  { orgId: 'ORG-LRN', metric: 'RETURNS',    date: '2026-11-28', qty: 3 },
  { orgId: 'ORG-TC',  metric: 'SIGNUPS',    date: '2026-11-29', qty: 2 },
  { orgId: 'ORG-LRN', metric: 'EXTENSIONS', date: '2026-11-30', qty: 2 },
  { orgId: 'ORG-FD',  metric: 'BORROWS',    date: '2026-12-01', qty: 5 },
  { orgId: 'ORG-LRN', metric: 'RETURNS',    date: '2026-12-01', qty: 4 },
  { orgId: 'ORG-TC',  metric: 'INCIDENTS',  date: '2026-12-02', qty: 1 },
  { orgId: 'ORG-LRN', metric: 'LEAVES',     date: '2026-12-02', qty: 1 },
  { orgId: 'ORG-LRN', metric: 'BORROWS',    date: '2026-12-03', qty: 3 },
  { orgId: 'ORG-LRN', metric: 'SIGNUPS',    date: '2026-12-03', qty: 2 },
  { orgId: 'ORG-LRN', metric: 'BORROWS',    date: '2024-06-15', qty: 42 },
  { orgId: 'ORG-LRN', metric: 'RETURNS',    date: '2024-08-10', qty: 39 },
  { orgId: 'ORG-TC',  metric: 'SIGNUPS',    date: '2024-09-01', qty: 14 },
  { orgId: 'ORG-LRN', metric: 'INCIDENTS',  date: '2024-11-04', qty: 3 },
  { orgId: 'ORG-LRN', metric: 'BORROWS',    date: '2025-05-12', qty: 68 },
  { orgId: 'ORG-LRN', metric: 'RETURNS',    date: '2025-07-19', qty: 64 },
  { orgId: 'ORG-TC',  metric: 'EXTENSIONS', date: '2025-09-22', qty: 11 },
  { orgId: 'ORG-FD',  metric: 'SIGNUPS',    date: '2025-10-14', qty: 21 },
  { orgId: 'ORG-LRN', metric: 'LEAVES',     date: '2025-11-30', qty: 4 }
];

function mapAuditEntryToDashMetric(entry) {
  const act = String(entry?.action || '').toUpperCase();
  const cat = String(entry?.category || '').toUpperCase();
  const det = String(entry?.details || '').toUpperCase();

  if (act === 'ISSUED_COPY' || act === 'SELF_BORROWED' || act.includes('BORROW') || cat === 'BORROW') return 'BORROWS';
  if (act === 'RETURNED_COPY' || act.includes('RETURN') || cat === 'RETURN') return 'RETURNS';
  if (act.startsWith('REPORTED_') || act.startsWith('CONFIRMED_') || act.startsWith('STAFF_TAGGED_') || act.includes('INCIDENT') || cat.includes('INCIDENT') || det.includes('INCIDENT')) return 'INCIDENTS';
  if (act === 'APPEALED_EXTENSION' || act === 'APPROVED_EXTENSION' || act.includes('EXTENSION') || cat.includes('EXTENSION') || det.includes('EXTENSION')) return 'EXTENSIONS';
  if (act === 'NEW_USER_SIGNUP' || act === 'REGISTERED_MEMBER' || act === 'APPROVED_MEMBER' || act === 'JOINED_PRIVATE_LIBRARY') return 'SIGNUPS';
  if (act === 'LEFT_LIBRARY' || act === 'REMOVED_MEMBER') return 'LEAVES';
  return null;
}

function getAllowedDashOrgs() {
  if (typeof isItAdmin === 'function' && isItAdmin()) {
    return ORGANIZATIONS || [];
  }
  const activeOrgIds = new Set(
    (ACTIVE_USER?.memberships || [])
      .filter(m => String(m.status || '').toLowerCase() === 'active')
      .map(m => m.orgId)
  );
  if (typeof isLibraryAdmin === 'function' && isLibraryAdmin() && ACTIVE_USER?.primaryOrgId) {
    activeOrgIds.add(ACTIVE_USER.primaryOrgId);
  }
  const matched = (ORGANIZATIONS || []).filter(o => activeOrgIds.has(o.orgId));
  if (matched.length) return matched;
  return ORGANIZATIONS && ORGANIZATIONS.length ? [ORGANIZATIONS[0]] : [];
}

function formatLocalDateISO(dateObj) {
  const yyyy = dateObj.getFullYear();
  const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
  const dd = String(dateObj.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function openDashOrgDropdown(queryText = '') {
  const dropdown = document.getElementById('dashOrgDropdownList');
  const hiddenFilter = document.getElementById('dashOrgFilter');
  if (!dropdown || !hiddenFilter) return;

  const q = String(queryText || '').trim().toLowerCase();
  const orgs = getAllowedDashOrgs();
  const matches = orgs.filter(o => {
    const text = `${o.orgId} ${o.name} ${o.siteCode}`.toLowerCase();
    return !q || text.includes(q);
  });

  if (!matches.length) {
    dropdown.innerHTML = `<div style="padding:8px 12px; font-size:0.8rem; color:#686270;">No matching library</div>`;
    dropdown.style.display = 'block';
    return;
  }

  dropdown.innerHTML = matches.map(o => {
    const selected = o.orgId === hiddenFilter.value;
    return `
      <div
        role="option"
        aria-selected="${selected ? 'true' : 'false'}"
        data-dash-org-code="${esc(o.orgId)}"
        data-dash-org-text="${esc(`${o.name} (${o.siteCode})`)}"
        style="padding:8px 12px; cursor:pointer; font-size:0.82rem; display:flex; justify-content:space-between; align-items:center; background:${selected ? '#f5eef2' : '#fff'}; font-weight:${selected ? '700' : '400'};"
      >
        <span>${esc(o.name)}</span>
        <span style="font-size:0.72rem; color:#686270;">${esc(o.siteCode)}</span>
      </div>
    `;
  }).join('');

  dropdown.style.display = 'block';
}

function closeDashOrgDropdown(restoreSelectedLabel = true) {
  const dropdown = document.getElementById('dashOrgDropdownList');
  const input = document.getElementById('dashOrgSearchInput');
  const hiddenFilter = document.getElementById('dashOrgFilter');
  if (dropdown) dropdown.style.display = 'none';
  if (input) input.setAttribute('aria-expanded', 'false');

  if (restoreSelectedLabel && input && hiddenFilter) {
    const orgs = getAllowedDashOrgs();
    const chosen = orgs.find(o => o.orgId === hiddenFilter.value) || orgs[0] || null;
    if (chosen) {
      hiddenFilter.value = chosen.orgId;
      input.value = `${chosen.name} (${chosen.siteCode})`;
    }
  }
}

function initDashOrgCombobox() {
  const wrap = document.getElementById('dashOrgComboWrap');
  const input = document.getElementById('dashOrgSearchInput');
  const toggleBtn = document.getElementById('dashOrgToggleBtn');
  const dropdown = document.getElementById('dashOrgDropdownList');
  const hiddenFilter = document.getElementById('dashOrgFilter');

  if (!wrap || !input || !dropdown || !hiddenFilter || wrap.dataset.bound === '1') return;
  wrap.dataset.bound = '1';

  input.addEventListener('focus', () => {
    input.select();
    input.setAttribute('aria-expanded', 'true');
    openDashOrgDropdown('');
  });

  input.addEventListener('input', () => {
    input.setAttribute('aria-expanded', 'true');
    openDashOrgDropdown(input.value);
  });

  toggleBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const isOpen = dropdown.style.display === 'block';
    if (isOpen) {
      closeDashOrgDropdown(true);
    } else {
      input.focus();
      openDashOrgDropdown('');
    }
  });

  dropdown.addEventListener('mousedown', (e) => {
    e.preventDefault();
    const item = e.target.closest('[data-dash-org-code]');
    if (!item) return;
    hiddenFilter.value = item.dataset.dashOrgCode;
    input.value = item.dataset.dashOrgText;
    closeDashOrgDropdown(false);
    renderDashboardView();
  });

  document.addEventListener('click', (e) => {
    if (!wrap.contains(e.target)) {
      closeDashOrgDropdown(true);
    }
  });
}

function getAllNormalizedDashEvents(selectedOrgId) {
  const accessibleIds = getAccessibleOrgIds();
  const isStaff = typeof isStaffCirculator === 'function' ? isStaffCirculator() : false;
  const visibleKeys = new Set(getVisibleDashMetrics().map(m => m.key));
  const events = [];

  const inScope = (orgId) => {
    if (!accessibleIds.includes(orgId)) return false;
    if (isLibraryAdmin() && orgId !== ACTIVE_USER.primaryOrgId) return false;
    if (selectedOrgId && orgId !== selectedOrgId) return false;
    return true;
  };

  // 1. Live Borrows & Returns (includes direct borrows AND reservations converted to borrow)
  const hasCircHistory = typeof CIRCULATION_HISTORY_DB !== 'undefined' && Array.isArray(CIRCULATION_HISTORY_DB) && CIRCULATION_HISTORY_DB.length > 0;

  if (hasCircHistory) {
    CIRCULATION_HISTORY_DB.forEach(tx => {
      if (!inScope(tx.orgId)) return;
      if (!isStaff && tx.borrowerId !== ACTIVE_USER?.id) return;

      const qty = Math.max(1, Number(tx.qty) || 1);
      if (visibleKeys.has('BORROWS') && tx.borrowedAt) {
        events.push({
          orgId: tx.orgId,
          metric: 'BORROWS',
          date: String(tx.borrowedAt).slice(0, 10),
          qty
        });
      }
      if (Number(tx.isReturned) === 1 && visibleKeys.has('RETURNS') && tx.returnedAt) {
        events.push({
          orgId: tx.orgId,
          metric: 'RETURNS',
          date: String(tx.returnedAt).slice(0, 10),
          qty
        });
      }
    });
  } else if (Array.isArray(BOOKS) && visibleKeys.has('BORROWS')) {
    BOOKS.forEach(b => {
      if (!inScope(b.orgId)) return;
      (b.activeLoans || []).forEach(ln => {
        if (!isStaff && ln.borrowerId !== ACTIVE_USER?.id) return;
        events.push({
          orgId: b.orgId,
          metric: 'BORROWS',
          date: String(ln.borrowedAt || todayISO()).slice(0, 10),
          qty: Math.max(1, Number(ln.qty) || 1)
        });
      });
    });
  }

  // 2. Live Reservations (pending, approved, and converted/fulfilled — excludes cancelled/declined)
  const hasResHistory = typeof RESERVATION_HISTORY_DB !== 'undefined' && Array.isArray(RESERVATION_HISTORY_DB) && RESERVATION_HISTORY_DB.length > 0;

  if (visibleKeys.has('RESERVATIONS')) {
    if (hasResHistory) {
      RESERVATION_HISTORY_DB.forEach(resv => {
        if (!inScope(resv.orgId)) return;
        if (!isStaff && resv.userId !== ACTIVE_USER?.id) return;
        const st = String(resv.status || '').toLowerCase();
        if (st === 'cancelled' || st === 'declined' || !resv.reservedAt) return;

        events.push({
          orgId: resv.orgId,
          metric: 'RESERVATIONS',
          date: String(resv.reservedAt).slice(0, 10),
          qty: Math.max(1, Number(resv.qty) || 1)
        });
      });
    } else if (Array.isArray(BOOKS)) {
      BOOKS.forEach(b => {
        if (!inScope(b.orgId)) return;
        (b.reservations || []).forEach(r => {
          if (!isStaff && r.userId !== ACTIVE_USER?.id) return;
          const st = String(r.status || '').toLowerCase();
          if (st === 'cancelled' || st === 'declined') return;
          events.push({
            orgId: b.orgId,
            metric: 'RESERVATIONS',
            date: String(r.reservedAt || todayISO()).slice(0, 10),
            qty: Math.max(1, Number(r.qty) || 1)
          });
        });
      });
    }
  }

  // 3. Remaining Audit Events (Incidents, Extensions, Sign-Ups, Leaves)
  (AUDIT_LOGS_DB || []).forEach(entry => {
    if (!inScope(entry.orgId)) return;
    if (!isStaff && entry.actorId !== ACTIVE_USER?.id) return;
    const metric = mapAuditEntryToDashMetric(entry);
    if (!metric || metric === 'BORROWS' || metric === 'RETURNS' || metric === 'RESERVATIONS' || !visibleKeys.has(metric)) return;
    const dateStr = String(entry.createdAt || todayISO()).slice(0, 10);
    events.push({ orgId: entry.orgId, metric, date: dateStr, qty: 1 });
  });

  return events;
}

function getTimeBuckets(timeframe) {
  const now = new Date();
  const ref = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
  const buckets = [];

  if (timeframe === 'DAILY') {
    for (let i = 6; i >= 0; i--) {
      const d = new Date(ref);
      d.setDate(ref.getDate() - i);
      const iso = formatLocalDateISO(d);
      const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      buckets.push({ key: iso, label, match: (dateStr) => dateStr === iso });
    }
  } else if (timeframe === 'WEEKLY') {
    for (let w = 5; w >= 0; w--) {
      const end = new Date(ref);
      end.setDate(ref.getDate() - w * 7);
      const start = new Date(end);
      start.setDate(end.getDate() - 6);
      const startIso = formatLocalDateISO(start);
      const endIso = formatLocalDateISO(end);
      const label = `${start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
      buckets.push({ key: startIso, label, match: (dateStr) => dateStr >= startIso && dateStr <= endIso });
    }
  } else if (timeframe === 'MONTHLY') {
    const year = ref.getFullYear();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    months.forEach((mLabel, idx) => {
      const prefix = `${year}-${String(idx + 1).padStart(2, '0')}`;
      buckets.push({ key: prefix, label: mLabel, match: (dateStr) => dateStr.startsWith(prefix) });
    });
  } else {
    const curYear = ref.getFullYear();
    for (let y = curYear - 3; y <= curYear; y++) {
      const yStr = String(y);
      buckets.push({ key: yStr, label: yStr, match: (dateStr) => dateStr.startsWith(yStr) });
    }
  }

  return buckets;
}

function renderDashboardBarChart(buckets, events, activeStat, visibleMetrics) {
  const container = document.getElementById('dashBarChartContainer');
  if (!container) return;

  const activeMetrics = activeStat === 'ALL'
    ? visibleMetrics
    : visibleMetrics.filter(m => m.key === activeStat);

  const bucketData = buckets.map(b => {
    const counts = {};
    let total = 0;
    activeMetrics.forEach(m => { counts[m.key] = 0; });

    events.forEach(ev => {
      if (b.match(ev.date) && counts[ev.metric] !== undefined) {
        counts[ev.metric] += ev.qty;
        total += ev.qty;
      }
    });
    return { label: b.label, counts, total };
  });

  const maxVal = Math.max(4, ...bucketData.map(d => d.total));
  const svgW = 620;
  const svgH = 250;
  const padL = 38;
  const padR = 14;
  const padT = 18;
  const padB = 34;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const slotW = plotW / bucketData.length;
  const barW = Math.min(34, slotW * 0.56);

  let gridHtml = '';
  for (let step = 0; step <= 4; step++) {
    const val = Math.round((maxVal / 4) * step);
    const y = padT + plotH - (plotH * (step / 4));
    gridHtml += `
      <line x1="${padL}" y1="${y}" x2="${svgW - padR}" y2="${y}" stroke="#ece4e9" stroke-dasharray="3,3" />
      <text x="${padL - 7}" y="${y + 4}" text-anchor="end" font-size="10.5" fill="#7c7584">${val}</text>
    `;
  }

  let barsHtml = '';
  bucketData.forEach((d, idx) => {
    const x = padL + idx * slotW + (slotW - barW) / 2;
    let curY = padT + plotH;

    activeMetrics.forEach(m => {
      const val = d.counts[m.key] || 0;
      if (val <= 0) return;
      const segH = (val / maxVal) * plotH;
      curY -= segH;
      barsHtml += `
        <rect x="${x}" y="${curY}" width="${barW}" height="${segH}" fill="${m.color}" rx="2">
          <title>${esc(d.label)} — ${esc(m.label)}: ${val}</title>
        </rect>
      `;
    });

    if (d.total > 0) {
      barsHtml += `
        <text x="${x + barW / 2}" y="${curY - 5}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#2b2730">${d.total}</text>
      `;
    }

    barsHtml += `
      <text x="${x + barW / 2}" y="${padT + plotH + 18}" text-anchor="middle" font-size="10.5" fill="#595260">${esc(d.label)}</text>
    `;
  });

  container.innerHTML = `
    <svg viewBox="0 0 ${svgW} ${svgH}" style="width:100%; height:auto; max-height:265px; overflow:visible;">
      ${gridHtml}
      <line x1="${padL}" y1="${padT + plotH}" x2="${svgW - padR}" y2="${padT + plotH}" stroke="#cfc4cb" />
      ${barsHtml}
    </svg>
  `;
}

function renderDashboardPieWheel(totalsByMetric, activeStat, visibleMetrics) {
  const container = document.getElementById('dashPieChartContainer');
  if (!container) return;

  const items = visibleMetrics.map(m => ({ ...m, value: totalsByMetric[m.key] || 0 }));
  const grandTotal = items.reduce((s, it) => s + it.value, 0);
  const size = 190;
  const cx = size / 2;
  const cy = size / 2;
  const r = 68;
  const circumference = 2 * Math.PI * r;

  let offset = 0;
  let slicesSvg = '';

  if (grandTotal === 0) {
    slicesSvg = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#e5dce2" stroke-width="26" />`;
  } else {
    items.forEach(it => {
      if (it.value <= 0) return;
      const fraction = it.value / grandTotal;
      const dash = fraction * circumference;
      const dimmed = activeStat !== 'ALL' && activeStat !== it.key;
      slicesSvg += `
        <circle
          cx="${cx}"
          cy="${cy}"
          r="${r}"
          fill="none"
          stroke="${it.color}"
          stroke-width="${dimmed ? 22 : 28}"
          stroke-opacity="${dimmed ? 0.25 : 1}"
          stroke-dasharray="${dash} ${circumference - dash}"
          stroke-dashoffset="${-offset}"
          transform="rotate(-90 ${cx} ${cy})"
          style="transition: all 0.25s ease; cursor:pointer;"
          data-dash-pie-slice="${it.key}"
        >
          <title>${esc(it.label)}: ${it.value} (${Math.round(fraction * 100)}%)</title>
        </circle>
      `;
      offset += dash;
    });
  }

  const focusedItem = activeStat !== 'ALL' ? items.find(i => i.key === activeStat) : null;
  const centerCount = focusedItem ? focusedItem.value : grandTotal;
  const centerSub = focusedItem ? focusedItem.label.split(' ')[0] : 'Total Events';

  const legendHtml = items.map(it => {
    const pct = grandTotal > 0 ? Math.round((it.value / grandTotal) * 100) : 0;
    const isSelected = activeStat === it.key;
    return `
      <div class="dash-legend-row" data-dash-pie-slice="${it.key}" style="${isSelected ? 'outline:1.5px solid #9e2a63; background:#fdf4f8;' : ''}">
        <span style="display:inline-flex; align-items:center; gap:7px; color:#2b2730;">
          <span class="dash-dot" style="background:${it.color};"></span>
          ${esc(it.label)}
        </span>
        <strong>${it.value} <span style="color:#7c7584; font-weight:400;">(${pct}%)</span></strong>
      </div>
    `;
  }).join('');

  container.innerHTML = `
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="flex-shrink:0;">
      ${slicesSvg}
      <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="20" font-weight="700" fill="#2b2730">${centerCount}</text>
      <text x="${cx}" y="${cy + 15}" text-anchor="middle" font-size="10.5" fill="#686270">${esc(centerSub)}</text>
    </svg>
    <div class="dash-pie-legend">${legendHtml}</div>
  `;
}

function renderDashboardView() {
  const dashView = document.getElementById('dashboardView');
  if (!dashView) return;

  initDashOrgCombobox();

  const allowedOrgs = getAllowedDashOrgs();
  const hiddenFilter = document.getElementById('dashOrgFilter');
  const searchInput = document.getElementById('dashOrgSearchInput');

  if (hiddenFilter && (!hiddenFilter.value || !allowedOrgs.some(o => o.orgId === hiddenFilter.value))) {
    hiddenFilter.value = allowedOrgs[0]?.orgId || '';
  }
  const selectedOrgId = hiddenFilter?.value || allowedOrgs[0]?.orgId || '';
  if (hiddenFilter) hiddenFilter.value = selectedOrgId;

  if (searchInput && document.activeElement !== searchInput) {
    const selectedOrg = allowedOrgs.find(o => o.orgId === selectedOrgId) || allowedOrgs[0] || null;
    searchInput.value = selectedOrg ? `${selectedOrg.name} (${selectedOrg.siteCode})` : '';
  }
  const isStaff = typeof isStaffCirculator === 'function' ? isStaffCirculator() : false;
  const visibleMetrics = getVisibleDashMetrics();
  const visibleKeys = new Set(visibleMetrics.map(m => m.key));

  // Hide New User Sign-Ups and User Leaves chips for Member accounts
  ['SIGNUPS', 'LEAVES'].forEach(hiddenKey => {
    const chip = dashView.querySelector(`[data-dash-stat="${hiddenKey}"]`);
    if (chip) chip.style.display = isStaff ? '' : 'none';
  });

  if (dashStatFilter !== 'ALL' && !visibleKeys.has(dashStatFilter)) {
    dashStatFilter = 'ALL';
  }

  document.querySelectorAll('#dashTimeframeTabs [data-dash-tf]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.dashTf === dashTimeframe);
  });

  document.querySelectorAll('#dashStatFilterBar [data-dash-stat]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.dashStat === dashStatFilter);
  });

  const allEvents = getAllNormalizedDashEvents(selectedOrgId);
  const buckets = getTimeBuckets(dashTimeframe);
  const timeframeEvents = allEvents.filter(ev => buckets.some(b => b.match(ev.date)));

  const totalsByMetric = {};
  visibleMetrics.forEach(m => { totalsByMetric[m.key] = 0; });
  timeframeEvents.forEach(ev => {
    if (totalsByMetric[ev.metric] !== undefined) {
      totalsByMetric[ev.metric] += ev.qty;
    }
  });

  ALL_DASH_METRICS.forEach(m => {
    const countEl = document.getElementById(`dashCount${m.key}`);
    if (countEl) countEl.textContent = String(totalsByMetric[m.key] || 0);
  });

  const grandTotal = visibleMetrics.reduce((sum, m) => sum + (totalsByMetric[m.key] || 0), 0);
  const allCountEl = document.getElementById('dashCountALL');
  if (allCountEl) allCountEl.textContent = String(grandTotal);

  const selectedOrgObj = allowedOrgs.find(o => o.orgId === selectedOrgId);
  const orgLabel = selectedOrgObj ? `${selectedOrgObj.name} (${selectedOrgObj.siteCode})` : 'All Accessible Libraries';

  const headingEl = document.getElementById('dashViewHeading');
  if (headingEl) {
    headingEl.textContent = isStaff
      ? 'Library Analytics & Live Activity Dashboard'
      : 'My Activity & Circulation Dashboard';
  }

  const captionEl = document.getElementById('dashScopeCaption');
  if (captionEl) {
    captionEl.textContent = isStaff
      ? `Scope: ${orgLabel} • Updates automatically on every action`
      : `Your activity in ${orgLabel} (Borrows, Returns, Reservations, Incident Reports, Extensions)`;
  }

  const tfLabels = {
    DAILY: { title: 'DAILY (LAST 7 DAYS)', sub: 'Volume across recent days' },
    WEEKLY: { title: 'WEEKLY (LAST 6 WEEKS)', sub: 'Volume across recent weeks' },
    MONTHLY: { title: 'MONTHLY (THIS YEAR)', sub: 'Volume across months' },
    YEARLY: { title: 'YEARLY (4-YEAR TREND)', sub: 'Volume across years' }
  };
  const tfMeta = tfLabels[dashTimeframe] || tfLabels.DAILY;

  const barTitleEl = document.getElementById('dashBarTitle');
  if (barTitleEl) barTitleEl.textContent = `${tfMeta.title} — ${dashStatFilter === 'ALL' ? 'ALL METRICS' : dashStatFilter}`;

  const barSubEl = document.getElementById('dashBarSubtitle');
  if (barSubEl) barSubEl.textContent = tfMeta.sub;

  renderDashboardBarChart(buckets, timeframeEvents, dashStatFilter, visibleMetrics);
  renderDashboardPieWheel(totalsByMetric, dashStatFilter, visibleMetrics);
}

document.getElementById('dashboardView')?.addEventListener('click', (e) => {
  const tfBtn = e.target.closest('[data-dash-tf]');
  if (tfBtn) {
    dashTimeframe = tfBtn.dataset.dashTf;
    renderDashboardView();
    return;
  }

  const statChip = e.target.closest('[data-dash-stat]');
  if (statChip) {
    dashStatFilter = statChip.dataset.dashStat;
    renderDashboardView();
    return;
  }

  const sliceEl = e.target.closest('[data-dash-pie-slice]');
  if (sliceEl) {
    const clickedKey = sliceEl.dataset.dashPieSlice;
    dashStatFilter = dashStatFilter === clickedKey ? 'ALL' : clickedKey;
    renderDashboardView();
  }
});

document.getElementById('dashOrgFilter')?.addEventListener('change', renderDashboardView);