<?php
declare(strict_types=1);

require_once __DIR__ . '/../connection/db.php';
require_once __DIR__ . '/../auth/session_guard.php';

$currentUser = requireLogin($pdo);

$primaryOrgCode = '';
$selectedOrgCode = '';
$selectedOrgName = $currentUser['department'] ?? 'Public Member';

$primaryOrgId = (int)($currentUser['primary_org_id'] ?? 0);
if ($primaryOrgId > 0) {
    $pStmt = $pdo->prepare("SELECT TOP 1 org_code FROM dbo.librahub_organizations WHERE org_id = :oid");
    $pStmt->execute([':oid' => $primaryOrgId]);
    $pRow = $pStmt->fetch(PDO::FETCH_ASSOC);
    if ($pRow) {
        $primaryOrgCode = $pRow['org_code'];
    }
}

$targetOrgId = (int)($currentUser['selected_org_id'] ?? $primaryOrgId);
if ($targetOrgId > 0) {
    $orgStmt = $pdo->prepare("SELECT TOP 1 org_code, name FROM dbo.librahub_organizations WHERE org_id = :oid");
    $orgStmt->execute([':oid' => $targetOrgId]);
    $orgRow = $orgStmt->fetch(PDO::FETCH_ASSOC);
    if ($orgRow) {
        $selectedOrgCode = $orgRow['org_code'];
        $selectedOrgName = $orgRow['name'];
    }
}
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>LibraHub | Inventory &amp; Circulation Portal</title>
  <link rel="stylesheet" href="../styles/admin.css?v=3">
</head>
<body>

  <!-- Top Navigation Ribbon -->
  <header class="topbar">
    <div class="brand" id="brandTitle">LibraHub</div>

    <div class="top-actions" id="topActions">
      <button type="button" class="nav-action active" data-nav="dashboard">
        <svg viewBox="0 0 24 24"><path d="M12 3v9h9a9 9 0 1 1-9-9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15V3.5z"/></svg>
        <span>Dashboard</span>
      </button>
      <button type="button" class="nav-action" data-nav="library">
        <svg viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
        <span>Library</span>
      </button>
      <button type="button" class="nav-action" data-nav="myloans">
        <svg viewBox="0 0 24 24"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/></svg>
        <span>My Loans &amp; Reserve</span>
      </button>
      <button type="button" class="nav-action" data-nav="applylib">
        <svg viewBox="0 0 24 24"><path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/></svg>
        <span>Apply to Library</span>
      </button>
      <button type="button" class="nav-action" data-nav="audit">
        <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>
        <span>Audit Log</span>
      </button>
      <button type="button" class="nav-action" data-nav="users" id="navUsersBtn">
        <svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3"/><path d="M3 19c0-3 2.7-5 6-5s6 2 6 5"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14c2.5 0 4.5 2 4.5 4.5"/></svg>
        <span>Users</span>
      </button>
      <button type="button" class="nav-action" data-nav="orgapprovals" id="navOrgApprovalsBtn" style="display:none;">
        <svg viewBox="0 0 24 24"><path d="M9 12l2 2 4-4"/><rect x="3" y="4" width="18" height="16" rx="2"/></svg>
        <span>Org Approvals</span>
        <span class="notif-badge" id="pendingOrgsBadge" style="position:static; margin-left:4px; display:none;">0</span>
      </button>
      <button type="button" class="nav-action" id="toggleSidebarBtn" aria-pressed="false" title="Hide Profile & Quick Actions">
        <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="15" y1="4" x2="15" y2="20"/></svg>
        <span id="toggleSidebarLabel">Hide Panel</span>
      </button>

      <!-- Notification Bell & Popover -->
      <button type="button" class="nav-action" id="openSettingsModalBtn" title="Portal Settings">
        <span>Settings</span>
      </button>

      <div class="notif-wrapper" id="notifWrapper">
        <button type="button" class="nav-action notif-bell-btn" id="notifBellBtn" title="Announcements & Official Notices" aria-label="Notifications">
          <svg viewBox="0 0 24 24">
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
            <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
          </svg>
          <span class="notif-badge" id="notifUnreadBadge" style="display:none;">0</span>
        </button>

        <div class="notif-popover" id="notifPopover" style="display:none;">
          <div class="notif-popover-head">
            <span>Notices &amp; Announcements</span>
            <div style="display:flex; align-items:center; gap:10px;">
              <button type="button" class="notif-mark-read" id="notifMarkAllReadBtn">Mark all read</button>
              <button type="button" class="notif-mark-read" id="notifClearAllBtn" style="color:#dc3545;">Clear all</button>
            </div>
          </div>
          <div class="notif-list" id="notifListContainer"></div>
        </div>
      </div>
    </div>
  </header>

  <!-- Main Workspace -->
  <div class="workspace">
    <main class="main-card">

      <!-- 1. Library Catalog Home View -->
      <div id="libraryView" style="display:none;">
        <div class="overview-header">
          <h1>Library Catalog</h1>
          <span class="info-dot" title="Switch between joined libraries, manage books, view active borrowers, and issue or reserve copies">i</span>
        </div>

        <!-- 5 KPI Summary Cards -->
        <div class="kpi-row">
          <div class="kpi-card kpi-total" data-kpi="ALL">
            <div class="kpi-icon">
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 4h6l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg>
            </div>
            <div>
              <div class="kpi-num" id="kpiTotalTitles">0</div>
              <div class="kpi-lbl">Total Titles</div>
            </div>
          </div>

          <div class="kpi-card kpi-available" data-kpi="AVAILABLE">
            <div class="kpi-icon">
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm-1.2 14.2L6.8 12.2l1.4-1.4 2.6 2.6 5-5 1.4 1.4z"/></svg>
            </div>
            <div>
              <div class="kpi-num" id="kpiAvailableCopies">0</div>
              <div class="kpi-lbl">Available Copies</div>
            </div>
          </div>

          <div class="kpi-card kpi-borrowed" data-kpi="BORROWED">
            <div class="kpi-icon">
              <svg viewBox="0 0 24 24" fill="currentColor"><circle cx="10" cy="8" r="4"/><path d="M3 20c0-3.8 3.1-6.5 7-6.5s7 2.7 7 6.5z"/><circle cx="18.5" cy="11.5" r="2.5"/></svg>
            </div>
            <div>
              <div class="kpi-num" id="kpiBorrowedCopies">0</div>
              <div class="kpi-lbl">Borrowed</div>
            </div>
          </div>

          <div class="kpi-card kpi-out" data-kpi="OUT OF STOCK">
            <div class="kpi-icon">
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2c3 4 6 6.8 6 11a6 6 0 0 1-12 0c0-2.5 1.2-4.6 3-6.5 0 1.8 1.2 3 3 3 0-2.5-.6-4.8 0-7.5z"/></svg>
            </div>
            <div>
              <div class="kpi-num" id="kpiOutOfStock">0</div>
              <div class="kpi-lbl">Out of Stock</div>
            </div>
          </div>

          <div class="kpi-card kpi-overdue" data-kpi="OVERDUE">
            <div class="kpi-icon">
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M17 9h-1V7a4 4 0 0 0-8 0v2H7a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2zm-7-2a2 2 0 0 1 4 0v2h-4V7z"/></svg>
            </div>
            <div>
              <div class="kpi-num" id="kpiOverdueCount">0</div>
              <div class="kpi-lbl">Overdue Loans</div>
            </div>
          </div>
        </div>

        <!-- Filter & Action Toolbar -->
        <div class="filter-bar">
          <button type="button" class="btn-primary" id="openNewBookBtn">+ Add Book</button>
          <button type="button" class="btn-reset" id="openManageCategoriesBtn" style="height:40px; font-weight:700;">&#9881; Categories</button>
          <input type="text" id="searchInput" class="ctrl ctrl-search" placeholder="Search ISBN, title, author, borrower...">

          <div class="field-group">
            <label for="libraryFilter">Library / Org</label>
            <select id="libraryFilter" class="ctrl ctrl-select"></select>
          </div>

          <div class="field-group">
            <label for="categoryFilter">Category</label>
            <select id="categoryFilter" class="ctrl ctrl-select">
              <option value="">All Categories</option>
            </select>
          </div>

          <div class="field-group">
            <label for="statusFilter">Availability</label>
            <select id="statusFilter" class="ctrl ctrl-select">
              <option value="">Active Catalog (All)</option>
              <option value="AVAILABLE">Available</option>
              <option value="LOW STOCK">Low Stock</option>
              <option value="OUT OF STOCK">Out of Stock</option>
              <option value="DESTROYED_MISSING">Destroyed / Missing Only</option>
            </select>
          </div>

          <button type="button" id="resetBtn" class="btn-reset">&#8634; Reset Filter</button>
        </div>

        <!-- Books Catalog Table -->
        <div class="table-wrap" id="tableWrap">
          <table>
            <thead>
              <tr>
                <th>Book ID / ISBN</th>
                <th>Status</th>
                <th>Title &amp; Library</th>
                <th>Author</th>
                <th>Category</th>
                <th>Shelf</th>
                <th>Copies</th>
                <th>Active Borrowers / Incidents</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody id="bookBody"></tbody>
          </table>
        </div>

        <div class="table-footer">
          <div class="pagination" id="paginationBar"></div>
          <div class="copyright">
           &copy; 2026 LibraHub &bull; Multi-Organization Library Management System
          </div>
        </div>
      </div>

      <!-- 2. Self Borrow & Reserve Area -->
      <div id="myloansView" style="display:none;">
        <div class="overview-header">
          <h1>My Loans &amp; Reservations</h1>
          <span class="info-dot" title="Filter your loans and reservations by joined library, appeal extensions, or report incidents">i</span>
        </div>

        <!-- KPI Summary Cards -->
        <div class="kpi-row" style="grid-template-columns: repeat(4, 1fr);">
          <div class="kpi-card kpi-total" data-my-kpi="ALL">
            <div class="kpi-icon">
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 4h6l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg>
            </div>
            <div>
              <div class="kpi-num" id="myKpiTotal">0</div>
              <div class="kpi-lbl">All My Records</div>
            </div>
          </div>

          <div class="kpi-card kpi-available" data-my-kpi="BORROWED">
            <div class="kpi-icon">
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm-1.2 14.2L6.8 12.2l1.4-1.4 2.6 2.6 5-5 1.4 1.4z"/></svg>
            </div>
            <div>
              <div class="kpi-num" id="myKpiBorrowed">0</div>
              <div class="kpi-lbl">Active Loans</div>
            </div>
          </div>

          <div class="kpi-card kpi-borrowed" data-my-kpi="RESERVED">
            <div class="kpi-icon">
              <svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14" stroke="#fff" stroke-width="2" fill="none"/></svg>
            </div>
            <div>
              <div class="kpi-num" id="myKpiReserved">0</div>
              <div class="kpi-lbl">Reservations</div>
            </div>
          </div>

          <div class="kpi-card kpi-out" data-my-kpi="OVERDUE">
            <div class="kpi-icon">
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2c3 4 6 6.8 6 11a6 6 0 0 1-12 0c0-2.5 1.2-4.6 3-6.5 0 1.8 1.2 3 3 3 0-2.5-.6-4.8 0-7.5z"/></svg>
            </div>
            <div>
              <div class="kpi-num" id="myKpiOverdue">0</div>
              <div class="kpi-lbl">Overdue</div>
            </div>
          </div>
        </div>

        <!-- Filter & Sort Toolbar -->
        <div class="filter-bar">
          <button type="button" class="btn-primary" id="openSelfBorrowBtn">+ Borrow / Reserve Book</button>
          <input type="text" id="mySearchInput" class="ctrl ctrl-search" placeholder="Search title, record ID, library...">

          <div class="field-group">
            <label for="myLibraryFilter">Library / Org</label>
            <select id="myLibraryFilter" class="ctrl ctrl-select"></select>
          </div>

          <div class="field-group">
            <label for="myStatusFilter">Status</label>
            <select id="myStatusFilter" class="ctrl ctrl-select">
              <option value="">All Statuses</option>
              <option value="ACTIVE LOAN">Active Loan</option>
              <option value="OVERDUE">Overdue</option>
              <option value="PENDING">Pending Reservation</option>
              <option value="APPROVED">Approved Reservation</option>
              <option value="DECLINED">Declined Reservation</option>
            </select>
          </div>

          <div class="field-group">
            <label for="mySortSelect">Sort By</label>
            <select id="mySortSelect" class="ctrl ctrl-select">
              <option value="DUE_SOONEST" selected>Due / Pickup: Soonest First</option>
              <option value="DUE_LATEST">Due / Pickup: Latest First</option>
              <option value="TITLE_ASC">Book Title (A–Z)</option>
              <option value="TITLE_DESC">Book Title (Z–A)</option>
              <option value="NEWEST">Date Requested (Newest)</option>
            </select>
          </div>

          <button type="button" id="myResetBtn" class="btn-reset">&#8634; Reset</button>
        </div>

        <!-- My Loans & Reservations Table -->
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Record / Asset</th>
                <th>Type &amp; Qty</th>
                <th>Status</th>
                <th>Book Title &amp; Library</th>
                <th>Date Requested</th>
                <th>Due / Pickup Date</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody id="myLoansTableBody"></tbody>
          </table>
        </div>

        <div class="table-footer">
          <div class="copyright" id="myLoansFooterUser">
            Signed in as <strong><?= htmlspecialchars($currentUser['full_name'], ENT_QUOTES, 'UTF-8') ?></strong> (<?= htmlspecialchars($currentUser['employee_id'], ENT_QUOTES, 'UTF-8') ?>)
          </div>
        </div>
      </div>

      <!-- 3. Apply to Library Directory View (Schoology-style Org/Building Enrollment) -->
      <div id="applylibView" style="display:none;">
        <div class="overview-header">
          <h1>Apply to a Library / Building</h1>
          <span class="info-dot" title="Browse Public libraries to join as a Member, or enter an invite code for a Private library">i</span>
        </div>

        <div class="filter-bar">
          <input type="text" id="dirSearchInput" class="ctrl ctrl-search" placeholder="Search building, company, site code...">

          <div class="field-group">
            <label for="dirVisibilityFilter">Listing Type</label>
            <select id="dirVisibilityFilter" class="ctrl ctrl-select">
              <option value="">All Public Listings</option>
              <option value="public">Public Libraries</option>
              <option value="JOINED">My Joined Libraries</option>
            </select>
          </div>

          <div class="field-group" style="flex:1; min-width:220px;">
            <label for="privateCodeInput">Have a Private Library Access Code?</label>
            <div style="display:flex; gap:6px;">
              <input type="text" id="privateCodeInput" class="ctrl" style="height:40px;" placeholder="e.g. PRIV-TC-99">
              <button type="button" class="btn-issue" style="height:40px; padding:0 14px;" id="joinPrivateCodeBtn">Join Private</button>
            </div>
          </div>
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Library / Org ID</th>
                <th>Visibility</th>
                <th>Organization / Building Name</th>
                <th>Site Code</th>
                <th>Library Admin</th>
                <th>Catalog Size</th>
                <th>Membership Status</th>
              </tr>
            </thead>
            <tbody id="libraryDirTableBody"></tbody>
          </table>
        </div>
      </div>

      <!-- 4. Dashboard View -->
      <section id="dashboardView">
        <div class="view-header-row" style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:12px; margin-bottom:14px;">
          <div>
            <h2 id="dashViewHeading" style="margin:0; font-size:1.18rem; color:#2b2730;">Library Analytics &amp; Live Activity Dashboard</h2>
            <div id="dashScopeCaption" style="font-size:0.8rem; color:#686270; margin-top:2px;">Live operational metrics &bull; Updates automatically on every action</div>
          </div>

          <div style="display:flex; flex-wrap:wrap; align-items:center; gap:8px;">
            <div class="searchable-select-wrap" id="dashOrgComboWrap" style="position:relative; width:240px; flex:0 0 240px;">
              <div style="position:relative; display:flex; align-items:center;">
                <input
                  type="text"
                  id="dashOrgSearchInput"
                  class="modal-input"
                  style="height:36px; padding-right:28px; margin:0;"
                  placeholder="Search or select library..."
                  autocomplete="off"
                  aria-expanded="false"
                  aria-label="Filter dashboard by library"
                >
                <button
                  type="button"
                  id="dashOrgToggleBtn"
                  aria-label="Toggle library list"
                  style="position:absolute; right:6px; background:none; border:none; cursor:pointer; color:#686270; font-size:0.75rem; padding:2px 4px;"
                >&#9662;</button>
              </div>
              <input type="hidden" id="dashOrgFilter" value="">
              <div
                id="dashOrgDropdownList"
                role="listbox"
                style="display:none; position:absolute; top:calc(100% + 4px); left:0; right:0; z-index:250; background:#fff; border:1px solid #d5cddb; border-radius:8px; box-shadow:0 8px 20px rgba(0,0,0,0.12); max-height:220px; overflow-y:auto;"
              ></div>
            </div>
            <div class="manage-tabs" id="dashTimeframeTabs" style="margin:0;">
              <button type="button" class="manage-tab-btn active" data-dash-tf="DAILY">Daily</button>
              <button type="button" class="manage-tab-btn" data-dash-tf="WEEKLY">Weekly</button>
              <button type="button" class="manage-tab-btn" data-dash-tf="MONTHLY">Monthly</button>
              <button type="button" class="manage-tab-btn" data-dash-tf="YEARLY">Yearly</button>
            </div>
          </div>
        </div>

        <!-- Stat Filter Chips (Click to isolate or view All) -->
        <div id="dashStatFilterBar" style="display:flex; flex-wrap:wrap; gap:8px; margin-bottom:14px;">
          <button type="button" class="dash-stat-chip active" data-dash-stat="ALL">
            <span class="dash-dot" style="background:#9e2a63;"></span> All Activity (<strong id="dashCountALL">0</strong>)
          </button>
          <button type="button" class="dash-stat-chip" data-dash-stat="BORROWS">
            <span class="dash-dot" style="background:#2563eb;"></span> Borrows (<strong id="dashCountBORROWS">0</strong>)
          </button>
          <button type="button" class="dash-stat-chip" data-dash-stat="RETURNS">
            <span class="dash-dot" style="background:#16a34a;"></span> Returns (<strong id="dashCountRETURNS">0</strong>)
          </button>
          <button type="button" class="dash-stat-chip" data-dash-stat="RESERVATIONS">
            <span class="dash-dot" style="background:#0891b2;"></span>
            Reservations ( <span id="dashCountRESERVATIONS">0</span> )
          </button>
          <button type="button" class="dash-stat-chip" data-dash-stat="INCIDENTS">
            <span class="dash-dot" style="background:#dc2626;"></span> Incident Reports (<strong id="dashCountINCIDENTS">0</strong>)
          </button>
          <button type="button" class="dash-stat-chip" data-dash-stat="EXTENSIONS">
            <span class="dash-dot" style="background:#d97706;"></span> Extensions (<strong id="dashCountEXTENSIONS">0</strong>)
          </button>
          <button type="button" class="dash-stat-chip" data-dash-stat="SIGNUPS">
            <span class="dash-dot" style="background:#7c3aed;"></span> New User Sign-Ups (<strong id="dashCountSIGNUPS">0</strong>)
          </button>
          <button type="button" class="dash-stat-chip" data-dash-stat="LEAVES">
            <span class="dash-dot" style="background:#475569;"></span> User Leaves (<strong id="dashCountLEAVES">0</strong>)
          </button>
        </div>

        <!-- Charts Grid: Trend Bar Chart + Pie Wheel -->
        <div class="dash-charts-grid">
          <div class="meta-box" style="padding:16px; display:flex; flex-direction:column; justify-content:space-between;">
            <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px;">
              <div>
                <div class="section-heading" id="dashBarTitle" style="margin:0;">DAILY ACTIVITY TREND</div>
                <div style="font-size:0.76rem; color:#686270;" id="dashBarSubtitle">Volume across recent days</div>
              </div>
              <span class="pill st-available" style="font-size:0.7rem;">&#9679; LIVE SYNC</span>
            </div>
            <div id="dashBarChartContainer" style="width:100%; min-height:250px; display:flex; align-items:center; justify-content:center;"></div>
          </div>

          <div class="meta-box" style="padding:16px; display:flex; flex-direction:column; justify-content:space-between;">
            <div style="margin-bottom:10px;">
              <div class="section-heading" id="dashPieTitle" style="margin:0;">DISTRIBUTION PIE WHEEL</div>
              <div style="font-size:0.76rem; color:#686270;" id="dashPieSubtitle">Share by activity category</div>
            </div>
            <div id="dashPieChartContainer" style="display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:18px; min-height:250px;"></div>
          </div>
        </div>
      </section>

      <!-- 5. Audit Log View (Strictly Scoped per Library, 180-Day / 2,000-Entry Rolling Retention) -->
      <div id="auditView" style="display:none;">
        <div class="overview-header">
          <h1 id="auditViewHeading">Library Audit Log</h1>
          <span class="info-dot" title="Displays activity strictly scoped to the selected library. Records older than 180 days or beyond 2,000 entries per library are automatically pruned.">i</span>
        </div>

        <div class="filter-bar">
          <input type="text" id="auditSearchInput" class="ctrl ctrl-search" placeholder="Search actor, action, book, record ID, details...">

          <div class="field-group">
            <label for="auditOrgFilter">Library / Organization</label>
            <select id="auditOrgFilter" class="ctrl ctrl-select"></select>
          </div>

          <div class="field-group">
            <label for="auditActionFilter">Action Category</label>
            <select id="auditActionFilter" class="ctrl ctrl-select">
              <option value="">All Actions</option>
              <option value="BOOK">Catalog &amp; Stock</option>
              <option value="LOAN">Loans &amp; Returns</option>
              <option value="RESERVATION">Reservations</option>
              <option value="EXTENSION">Extension Appeals</option>
              <option value="INCIDENT">Missing / Destroyed</option>
              <option value="MEMBERSHIP">Membership &amp; Roles</option>
              <option value="NOTICE">Notices &amp; Announcements</option>
              <option value="AUTH">Sign In / Session</option>
            </select>
          </div>

          <button type="button" id="auditResetBtn" class="btn-reset">&#8634; Reset</button>
        </div>

        <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px; font-size:0.78rem; color:#686270;">
          <span id="auditScopeCaption">Showing activity for selected library</span>
          <span>Retention Policy: <strong>180 days</strong> or <strong>2,000 entries max</strong> per library (oldest auto-deleted)</span>
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Log ID &amp; Timestamp</th>
                <th>Library / Org</th>
                <th>Actor &amp; Role</th>
                <th>Category</th>
                <th>Action &amp; Target</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody id="auditTableBody"></tbody>
          </table>
        </div>

        <div class="table-footer">
          <div class="pagination" id="auditPaginationBar"></div>
        </div>
      </div>

      <!-- 6. User Management View (Tabbed Sub-Views) -->
      <div id="usersView" style="display:none;">
        <div class="overview-header">
          <h1 id="usersViewHeading">User Management</h1>
          <span class="info-dot" title="Manage organization members, your own account, or organization closure/removal">i</span>
        </div>

        <div class="manage-tabs" id="usersSubTabs" style="margin-bottom:14px;">
          <button type="button" class="manage-tab-btn active" data-um-tab="UM_MEMBERS">Members</button>
          <button type="button" class="manage-tab-btn" data-um-tab="UM_MY_ACCOUNT">My Account</button>
          <button type="button" class="manage-tab-btn" data-um-tab="UM_ORG_CLOSURE" id="umOrgClosureTabBtn">Org &amp; Closure</button>
        </div>

        <div id="umMembersPanel">
          <div class="filter-bar" id="userMgmtToolbar">
            <button type="button" class="btn-primary" id="openRegisterMemberBtn">+ Register Member to Library</button>
            <button type="button" class="btn-primary" id="openAnnouncementModalBtn" style="background:#4f46e5;">+ Send Notice / Announcement</button>
            <input type="text" id="userSearchInput" class="ctrl ctrl-search" placeholder="Search member name, ID, email...">

            <div class="field-group" style="position:relative;">
              <label for="userOrgSearchInput">Organization / Library</label>
              <input type="hidden" id="userOrgFilter" value="">
              <div class="searchable-select-wrap" id="userOrgComboWrap">
                <input
                  type="text"
                  id="userOrgSearchInput"
                  class="ctrl ctrl-select searchable-select-input"
                  placeholder="All Organizations"
                  value="All Organizations"
                  autocomplete="off"
                  aria-expanded="false"
                  aria-controls="userOrgDropdownList"
                >
                <div class="searchable-select-menu" id="userOrgDropdownList" role="listbox"></div>
              </div>
            </div>

            <div class="field-group">
              <label for="userStatusFilter">Membership Status</label>
              <select id="userStatusFilter" class="ctrl ctrl-select">
                <option value="">All Statuses</option>
                <option value="Active">Active Member</option>
                <option value="Pending">Pending Application</option>
              </select>
            </div>
          </div>

          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>User / Employee ID</th>
                  <th>Role</th>
                  <th>Full Name &amp; Email</th>
                  <th>Organization / Library</th>
                  <th>Library Visibility</th>
                  <th>Membership Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody id="usersMgmtTableBody"></tbody>
            </table>
          </div>
        </div>

        <div id="umMyAccountPanel" style="display:none;">
          <div class="meta-box" style="padding:16px;">
            <div class="section-heading">MY ACCOUNT SETTINGS</div>
            <p style="font-size:0.84rem; color:#686270; margin-bottom:12px;">
              View or update your real name and username below. Deleting your account deactivates your login and removes your library memberships.
            </p>
            <div id="umAccountSummary" style="font-size:0.84rem; line-height:1.55; margin-bottom:16px;"></div>

            <form id="myAccountProfileForm" style="max-width:460px; margin-bottom:18px; padding-top:12px; border-top:1px dashed #e5dce8;">
              <div class="form-row-2">
                <div class="form-field">
                  <label for="myAccountRealNameInput">Real Name</label>
                  <input type="text" id="myAccountRealNameInput" class="modal-input" required>
                </div>
                <div class="form-field">
                  <label for="myAccountUsernameInput">Username</label>
                  <input type="text" id="myAccountUsernameInput" class="modal-input" required>
                </div>
              </div>
              <button type="submit" class="btn-primary" id="saveMyAccountProfileBtn">Save Account Details</button>
            </form>

            <button type="button" class="btn-return" id="deleteOwnAccountBtn">Delete My Account</button>
          </div>
        </div>

        <div id="umOrgClosurePanel" style="display:none;">
          <div class="meta-box" style="padding:16px;" id="umOrgClosureContent"></div>
        </div>
      </div>

      <!-- 7. IT Admin Only: Organization / Company Registration Approvals -->
      <div id="orgapprovalsView" style="display:none;">
        <div class="overview-header">
          <h1>Organization &amp; Company Approvals</h1>
          <span class="info-dot" title="IT Admin Only: Review, approve, or deny new company/building library registrations before their Library Admin can sign in">i</span>
        </div>

        <div style="font-size:0.82rem; color:#686270; margin-bottom:14px;">
          New companies and building libraries submitted via <strong>Register Library</strong> remain inactive until approved by an IT Admin.
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Org Code &amp; Submitted</th>
                <th>Visibility</th>
                <th>Company / Building Name</th>
                <th>Site Code</th>
                <th>Applicant Library Admin</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody id="pendingOrgsTableBody"></tbody>
          </table>
        </div>
      </div>
    </main>

    <!-- Right Sidebar -->
    <aside class="sidebar">
      <div class="side-card profile-card">
        <div class="avatar-circle">
          <svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8z"/></svg>
        </div>
        <div class="user-name" id="sidebarUserName"><?= htmlspecialchars($currentUser['full_name'], ENT_QUOTES, 'UTF-8') ?></div>
        <div class="user-role-badge" id="sidebarUserRole"><?= htmlspecialchars(strtoupper($currentUser['role']), ENT_QUOTES, 'UTF-8') ?></div>
        <div class="user-dept" id="sidebarUserDept"><?= htmlspecialchars($currentUser['department'], ENT_QUOTES, 'UTF-8') ?></div>
      </div>

      <div class="side-card">
        <div class="quick-title">Quick Actions</div>
        <div class="quick-list" id="quickList"></div>
        <div class="side-divider"></div>
        <a href="../auth/logout.php" class="btn-primary btn-logout" style="text-decoration:none;">&#10162; Logout</a>
      </div>

      <div class="it-watermark">
        <strong>MULTI-LIBRARY</strong>
        <span>PORTAL</span>
      </div>
    </aside>
  </div>

  <!-- Public Entry / Sign In / Create Member Account / Register Organization & Library Admin Modal -->
  <div class="modal-backdrop" id="authPortalOverlay" aria-hidden="true">
    <div class="book-modal" style="max-width:540px;" role="dialog" aria-modal="true" aria-labelledby="authPortalTitle">
      <button type="button" class="modal-close" id="closeAuthPortalBtn" aria-label="Close modal">&times;</button>
      <h2 class="modal-title" id="authPortalTitle">Company Library Portal</h2>

      <div class="manage-tabs" style="margin-bottom:14px;">
        <button type="button" class="manage-tab-btn active" data-auth-tab="LOGIN">Sign In</button>
        <button type="button" class="manage-tab-btn" data-auth-tab="SIGNUP">Create Account</button>
        <button type="button" class="manage-tab-btn" data-auth-tab="REGISTER_ORG">Register Company / Library</button>
      </div>

      <!-- Tab 1: Sign In (IT Admin picks org; Library Admin & Member auto-load their orgs) -->
      <form id="portalLoginForm">
        <div class="form-field">
          <label for="loginAccountSelect">Select Account (Demo / Credentials)</label>
          <select id="loginAccountSelect" class="modal-select" required></select>
        </div>

        <div class="form-field" id="itAdminOrgPickerGroup" style="display:none;">
          <label for="loginItAdminOrgSelect">Select Organization / Building Portal to Enter (IT Admin)</label>
          <select id="loginItAdminOrgSelect" class="modal-select"></select>
        </div>

        <button type="submit" class="btn-submit-modal">ENTER LIBRARY PORTAL</button>
      </form>

      <!-- Tab 2: Public Sign Up (New Accounts Are Members by Default) -->
      <form id="portalSignupForm" style="display:none;">
        <div class="form-row-2">
          <div class="form-field">
            <label for="signupFullName">Full Name</label>
            <input type="text" id="signupFullName" class="modal-input" placeholder="e.g. Dela Cruz, Juan" required>
          </div>
          <div class="form-field">
            <label for="signupEmail">Email Address</label>
            <input type="email" id="signupEmail" class="modal-input" placeholder="juan@email.com" required>
          </div>
        </div>
        <div class="form-row-2">
          <div class="form-field">
            <label for="signupUsername">Username</label>
            <input type="text" id="signupUsername" class="modal-input" placeholder="juandelacruz" required>
          </div>
          <div class="form-field">
            <label for="signupPassword">Password</label>
            <input type="password" id="signupPassword" class="modal-input" placeholder="Create password" required>
          </div>
        </div>
        <div style="font-size:0.78rem; color:#686270; margin-bottom:12px;">
          New accounts are created with the <strong>Member</strong> role by default. After signing in, open <strong>Apply to Library</strong> to join any Public library or enter a Private library code.
        </div>
        <button type="submit" class="btn-submit-modal">CREATE MEMBER ACCOUNT</button>
      </form>

      <!-- Tab 3: Company / Building Library Application + Default Library Admin Account -->
      <form id="portalRegisterOrgForm" style="display:none;">
        <div class="form-row-2">
          <div class="form-field">
            <label for="orgNameInput">Company / Building Name</label>
            <input type="text" id="orgNameInput" class="modal-input" placeholder="e.g. Apex Tower - Makati" required>
          </div>
          <div class="form-field">
            <label for="orgSiteCodeInput">Site / Building Code</label>
            <input type="text" id="orgSiteCodeInput" class="modal-input" placeholder="e.g. APX-MKT" required>
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="orgVisibilitySelect">Library Listing Visibility</label>
            <select id="orgVisibilitySelect" class="modal-select" required>
              <option value="public">Public (Listed in Directory — Users Can Apply)</option>
              <option value="private">Private (Hidden — Library Admin Registers Members)</option>
            </select>
          </div>
          <div class="form-field">
            <label for="orgInviteCodeInput">Private Access Code (If Private)</label>
            <input type="text" id="orgInviteCodeInput" class="modal-input" placeholder="e.g. PRIV-APX-2026">
          </div>
        </div>

        <div class="section-heading" style="margin:10px 0 8px;">DEFAULT LIBRARY ADMIN ACCOUNT CREDENTIALS</div>
        <div class="form-row-2">
          <div class="form-field">
            <label for="libAdminNameInput">Library Admin Full Name</label>
            <input type="text" id="libAdminNameInput" class="modal-input" placeholder="e.g. Santos, Elena" required>
          </div>
          <div class="form-field">
            <label for="libAdminEmailInput">Library Admin Email</label>
            <input type="email" id="libAdminEmailInput" class="modal-input" placeholder="elena.lib@company.com" required>
          </div>
        </div>
        <div class="form-row-2">
          <div class="form-field">
            <label for="libAdminUsernameInput">Library Admin Username</label>
            <input type="text" id="libAdminUsernameInput" class="modal-input" placeholder="elena_libadmin" required>
          </div>
          <div class="form-field">
            <label for="libAdminPasswordInput">Library Admin Password</label>
            <input type="password" id="libAdminPasswordInput" class="modal-input" placeholder="Set admin password" required>
          </div>
        </div>

        <button type="submit" class="btn-submit-modal">REGISTER LIBRARY &amp; ADMIN ACCOUNT</button>
      </form>
    </div>
  </div>

  <!-- Portal Settings Modal (All Roles) -->
  <div class="modal-backdrop" id="portalSettingsOverlay" aria-hidden="true">
    <div class="book-modal" style="max-width:460px;" role="dialog" aria-modal="true" aria-labelledby="portalSettingsTitle">
      <button type="button" class="modal-close" id="closeSettingsModalBtn" aria-label="Close modal">&times;</button>
      <h2 class="modal-title" id="portalSettingsTitle">Portal Settings</h2>

      <div class="form-field">
        <label for="settingsDarkModeToggle">Appearance Mode</label>
        <label for="settingsDarkModeToggle" style="display:flex; align-items:center; justify-content:space-between; gap:12px; padding:12px 14px; border:1px solid var(--border); border-radius:10px; cursor:pointer; font-weight:600; color:var(--text-main);">
          <span>Dark Mode</span>
          <input type="checkbox" id="settingsDarkModeToggle" style="width:18px; height:18px; cursor:pointer;">
        </label>
        <label for="settingsAnimBgToggle" style="display:flex; align-items:center; justify-content:space-between; gap:12px; padding:12px 14px; margin-top:8px; border:1px solid var(--border); border-radius:10px; cursor:pointer; font-weight:600; color:var(--text-main);">
          <span>Animated Background</span>
          <input type="checkbox" id="settingsAnimBgToggle" checked style="width:18px; height:18px; cursor:pointer;">
        </label>
      </div>

      <div class="form-field">
        <label>Color Theme (Light &amp; Dark Variants)</label>
        <div class="theme-swatch-grid" id="themeSwatchGrid">
          <button type="button" class="theme-swatch-btn active" data-color-theme="plum" aria-pressed="true">
            <span class="theme-dual-circle" style="--c1:#6d28d9; --c2:#a78bfa;" aria-hidden="true"></span>
            <span>Plum</span>
          </button>
          <button type="button" class="theme-swatch-btn" data-color-theme="ocean" aria-pressed="false">
            <span class="theme-dual-circle" style="--c1:#0284c7; --c2:#38bdf8;" aria-hidden="true"></span>
            <span>Ocean</span>
          </button>
          <button type="button" class="theme-swatch-btn" data-color-theme="emerald" aria-pressed="false">
            <span class="theme-dual-circle" style="--c1:#059669; --c2:#34d399;" aria-hidden="true"></span>
            <span>Emerald</span>
          </button>
          <button type="button" class="theme-swatch-btn" data-color-theme="amber" aria-pressed="false">
            <span class="theme-dual-circle" style="--c1:#d97706; --c2:#fbbf24;" aria-hidden="true"></span>
            <span>Amber</span>
          </button>
        </div>
      </div>

      <button type="button" class="btn-submit-modal" id="doneSettingsModalBtn">DONE</button>
    </div>
  </div>

  <!-- Library Admin: Register Member Directly Modal (For Private / Org Members) -->
  <div class="modal-backdrop" id="registerMemberOverlay" aria-hidden="true">
    <div class="book-modal" role="dialog" aria-modal="true" aria-labelledby="registerMemberTitle">
      <button type="button" class="modal-close" id="closeRegisterMemberBtn" aria-label="Close modal">&times;</button>
      <h2 class="modal-title" id="registerMemberTitle">Register Member to Library</h2>

      <form id="registerMemberForm">
        <div class="form-field">
          <label for="regMemberOrgSelect">Target Organization / Library</label>
          <select id="regMemberOrgSelect" class="modal-select" required></select>
        </div>
        <div class="form-row-2">
          <div class="form-field">
            <label for="regMemberNameInput">Member Full Name</label>
            <input type="text" id="regMemberNameInput" class="modal-input" placeholder="e.g. Rivera, Carlo" required>
          </div>
          <div class="form-field">
            <label for="regMemberEmailInput">Member Email</label>
            <input type="email" id="regMemberEmailInput" class="modal-input" placeholder="carlo@company.com" required>
          </div>
        </div>
        <div class="form-row-2">
          <div class="form-field">
            <label for="regMemberUsernameInput">Username</label>
            <input type="text" id="regMemberUsernameInput" class="modal-input" placeholder="carlo_r" required>
          </div>
          <div class="form-field">
            <label for="regMemberTempPassInput">Temporary Password</label>
            <input type="text" id="regMemberTempPassInput" class="modal-input" value="Welcome@2026" required>
          </div>
        </div>
        <button type="submit" class="btn-submit-modal">REGISTER &amp; ENROLL MEMBER</button>
      </form>
    </div>
  </div>

  <!-- Add New Book Modal -->
  <div class="modal-backdrop" id="newBookOverlay" aria-hidden="true">
    <div class="book-modal" role="dialog" aria-modal="true" aria-labelledby="newBookTitle">
      <button type="button" class="modal-close" id="closeNewBookBtn" aria-label="Close modal">&times;</button>
      <h2 class="modal-title" id="newBookTitle">Add New Book</h2>

      <form id="newBookForm">
        <div class="form-field">
          <label for="bookTargetOrgSelect">Organization / Library</label>
          <select id="bookTargetOrgSelect" class="modal-select" required></select>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="bookIsbn">ISBN / Asset Code</label>
            <input type="text" id="bookIsbn" class="modal-input" placeholder="e.g. 978-0132350884" required>
          </div>
          <div class="form-field">
            <label for="bookCategory">Category</label>
            <select id="bookCategory" class="modal-select" required>
              <option value="" disabled selected>Select Category</option>
            </select>
          </div>
        </div>

        <div class="form-field">
          <label for="bookTitle">Book Title</label>
          <input type="text" id="bookTitle" class="modal-input" placeholder="e.g. Clean Code" autocomplete="off" required>
          <div id="bookDuplicateWarning" style="display:none; margin-top:6px; padding:8px 10px; border-radius:7px; background:#fff1f2; border:1px solid #f43f5e; color:#be123c; font-size:0.78rem; font-weight:600;"></div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="bookAuthor">Author</label>
            <input type="text" id="bookAuthor" class="modal-input" placeholder="e.g. Robert C. Martin" required>
          </div>
          <div class="form-field">
            <label for="bookShelf">Shelf Location</label>
            <input type="text" id="bookShelf" class="modal-input" placeholder="e.g. Rack A - Shelf 2" required>
          </div>
        </div>

        <div class="form-field">
          <label for="bookCopies">Total Physical Copies</label>
          <input type="number" id="bookCopies" class="modal-input" min="1" max="100" value="1" required>
        </div>

        <button type="submit" class="btn-submit-modal" id="saveBookBtn">SAVE BOOK</button>
      </form>
    </div>
  </div>

  <!-- Manage Book Circulation, Issue / Reserve / Return & Borrower Details Modal -->
  <div class="modal-backdrop" id="bookDetailsOverlay" aria-hidden="true">
    <div class="details-modal" role="dialog" aria-modal="true" aria-labelledby="detailsModalTitle">
      <div class="details-header">
        <h2 class="details-title" id="detailsModalTitle">Manage Book &amp; Circulation</h2>
        <button type="button" class="modal-close" id="closeDetailsBtn" aria-label="Close modal" style="position:static;">&times;</button>
      </div>
      <div id="bookDetailsBody"></div>
    </div>
  </div>

  <!-- Dedicated Borrow / Reserve Popup -->
  <div class="modal-backdrop" id="selfBorrowOverlay" aria-hidden="true">
    <div class="book-modal" role="dialog" aria-modal="true" aria-labelledby="selfBorrowTitle">
      <button type="button" class="modal-close" id="closeSelfBorrowBtn" aria-label="Close modal">&times;</button>
      <h2 class="modal-title" id="selfBorrowTitle">Borrow or Reserve a Book</h2>

      <form id="selfBorrowForm">
        <div class="form-field">
          <label for="selfActionType">Request Type</label>
          <select id="selfActionType" class="modal-select" required>
            <option value="BORROW">Borrow Now (Available Copies Only)</option>
            <option value="RESERVE">Reserve Title (Set Pickup Date for Approval)</option>
          </select>
        </div>

        <div class="form-field">
          <label for="selfBookInput">Book Title (From Your Joined Libraries)</label>
          <input
            type="text"
            id="selfBookInput"
            list="selfBookDatalist"
            class="modal-input"
            placeholder="Type or select a book title..."
            autocomplete="off"
            required
          >
          <datalist id="selfBookDatalist"></datalist>
        </div>

        <div class="form-field" id="selfBorrowerField" style="display:none;">
          <label for="selfBorrowerInput">Borrower Account (Name, Username, or ID)</label>
          <input
            type="text"
            id="selfBorrowerInput"
            list="selfBorrowerDatalist"
            class="modal-input"
            placeholder="e.g. Mendoza, Sofia or EMP-1003"
            autocomplete="off"
          >
          <datalist id="selfBorrowerDatalist"></datalist>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="selfQuantityInput">Number of Copies</label>
            <input type="number" id="selfQuantityInput" class="modal-input" min="1" max="1" value="1" required>
          </div>
          <div class="form-field">
            <label for="selfDueDate">Due / Pickup Date</label>
            <input type="date" id="selfDueDate" class="modal-input" required>
          </div>
        </div>

        <button type="submit" class="btn-submit-modal" id="confirmSelfBorrowBtn">CONFIRM REQUEST</button>
      </form>
    </div>
  </div>

  <!-- Reusable "Are You Sure?" Confirmation Modal (Library Application & Admin Approval) -->
  <div class="modal-backdrop" id="confirmActionOverlay" aria-hidden="true">
    <div class="book-modal" style="max-width:460px;" role="dialog" aria-modal="true" aria-labelledby="confirmActionTitle">
      <button type="button" class="modal-close" id="closeConfirmActionBtn" aria-label="Close modal">&times;</button>
      <h2 class="modal-title" id="confirmActionTitle">Are you sure?</h2>
      <p id="confirmActionSubtitle" style="font-size:0.84rem; color:#5a5463; margin-bottom:12px;"></p>

      <div id="confirmActionDetails" style="background:#f8f5fc; border:1px solid #e2d7de; border-radius:10px; padding:12px 14px; font-size:0.83rem; line-height:1.5; color:#2d2a32; margin-bottom:16px;"></div>

      <div style="display:flex; gap:10px; justify-content:flex-end;">
        <button type="button" class="btn-reset" id="cancelConfirmActionBtn" style="height:40px; padding:0 16px;">Cancel</button>
        <button type="button" class="btn-primary" id="proceedConfirmActionBtn" style="height:40px; padding:0 18px;">Yes, Confirm</button>
      </div>
    </div>
  </div>

  

  <!-- Send Announcement / Official Notice Modal (IT Admin & Library Admin) -->
  <div class="modal-backdrop" id="announcementModalOverlay" aria-hidden="true">
    <div class="book-modal" style="max-width:540px;" role="dialog" aria-modal="true" aria-labelledby="announcementModalTitle">
      <button type="button" class="modal-close" id="closeAnnouncementModalBtn" aria-label="Close modal">&times;</button>
      <h2 class="modal-title" id="announcementModalTitle">Send Notice / Announcement</h2>

      <form id="announcementForm">
        <div class="form-row-2">
          <div class="form-field">
            <label for="annNoticeType">Notice Category</label>
            <select id="annNoticeType" class="modal-select" required>
              <option value="update">System / Library Update</option>
              <option value="maintenance">Site Maintenance Alert</option>
              <option value="warning">Policy / Account Warning</option>
              <option value="takedown">Account / Organization Takedown Notice</option>
            </select>
          </div>

          <div class="form-field">
            <label for="annAudience">Target Audience</label>
            <select id="annAudience" class="modal-select" required></select>
          </div>
        </div>

        <div class="form-field" id="annTargetOrgGroup" style="display:none;">
          <label for="annTargetOrg">Select Company / Building Library</label>
          <select id="annTargetOrg" class="modal-select"></select>
        </div>

        <div class="form-field" id="annTargetUserGroup" style="display:none;">
          <label for="annTargetUser">Select Recipient User</label>
          <select id="annTargetUser" class="modal-select"></select>
        </div>

        <div class="form-field">
          <label for="annTitle">Subject / Notice Title</label>
          <input type="text" id="annTitle" class="modal-input" placeholder="e.g. Scheduled Maintenance or Account Takedown Notice" required>
        </div>

        <div class="form-field">
          <label for="annMessage">Notice Details</label>
          <textarea id="annMessage" class="modal-input" style="height:96px; padding:10px 12px; resize:vertical;" placeholder="Enter full announcement or takedown details..." required></textarea>
        </div>

        <button type="submit" class="btn-submit-modal">SEND OFFICIAL NOTICE</button>
      </form>
    </div>
  </div>

  <!-- Manage Categories Modal (IT Admin & Library Admin) -->
  <div class="modal-backdrop" id="manageCategoriesOverlay" aria-hidden="true">
    <div class="book-modal" style="max-width:560px;" role="dialog" aria-modal="true" aria-labelledby="manageCategoriesTitle">
      <button type="button" class="modal-close" id="closeManageCategoriesBtn" aria-label="Close modal">&times;</button>
      <h2 class="modal-title" id="manageCategoriesTitle">Manage Library Categories</h2>

      <form id="categoryForm" style="margin-bottom:16px;">
        <input type="hidden" id="editCategoryId" value="0">
        <div class="form-row-2">
          <div class="form-field">
            <label for="catTargetOrgSelect">Applies To Library</label>
            <select id="catTargetOrgSelect" class="modal-select" required></select>
          </div>
          <div class="form-field">
            <label for="catNameInput">Category Name</label>
            <input type="text" id="catNameInput" class="modal-input" placeholder="e.g. Legal & Compliance" required>
          </div>
        </div>
        <div class="form-field">
          <label for="catDescInput">Description (Optional)</label>
          <input type="text" id="catDescInput" class="modal-input" placeholder="Short note on what books belong here">
        </div>
        <div style="display:flex; gap:8px;">
          <button type="submit" class="btn-submit-modal" id="saveCategoryBtn" style="margin-top:0;">+ ADD CATEGORY</button>
          <button type="button" class="btn-reset" id="cancelEditCategoryBtn" style="display:none; height:42px; padding:0 14px;">Cancel Edit</button>
        </div>
      </form>

      <div class="table-wrap" style="max-height:240px; overflow-y:auto;">
        <table>
          <thead>
            <tr>
              <th>Category</th>
              <th>Scope</th>
              <th>Books</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody id="categoriesTableBody"></tbody>
        </table>
      </div>
    </div>
  </div>

  <div class="toast-banner" id="toastBanner" role="status"></div>

 <script>
    window.CURRENT_USER = {
      employee_id: <?= json_encode($currentUser['employee_id']) ?>,
      full_name: <?= json_encode($currentUser['full_name']) ?>,
      username: <?= json_encode($currentUser['username'] ?? $_SESSION['user']['username'] ?? '') ?>,
      role: <?= json_encode($currentUser['role']) ?>,
      primary_org_code: <?= json_encode($primaryOrgCode) ?>,
      selected_org_code: <?= json_encode($selectedOrgCode) ?>
    };

    document.addEventListener('DOMContentLoaded', () => {
      const profileNavBtn = document.querySelector('.nav-action[data-nav="users"]');
      if (profileNavBtn && <?= json_encode($currentUser['role']) ?> === 'member') {
        const span = profileNavBtn.querySelector('span');
        if (span) span.textContent = 'My Profile';
      }

      document.getElementById('usersSubTabs')?.addEventListener('click', (e) => {
        const tabBtn = e.target.closest('[data-um-tab]');
        if (!tabBtn) return;
        document.querySelectorAll('#usersSubTabs [data-um-tab]').forEach(b => {
          b.classList.toggle('active', b === tabBtn);
        });
        if (typeof renderUsersManagement === 'function') {
          renderUsersManagement();
        }
      });
    });
  </script>
  <script src="../scripts/portal_core.js?v=5"></script>
  <script src="../scripts/portal_catalog.js?v=8"></script>
  <script src="../scripts/portal_loans.js?v=5"></script>
  <script src="../scripts/portal_orgs_users.js?v=1"></script>
  <script src="../scripts/portal_analytics.js?v=4"></script>
  <script src="../scripts/it_admin.js?v=9"></script>
  <script>
    (function () {
      const IDLE_LIMIT_MS = 900000; // 15 minutes
      let idleTimerId = null;

      function triggerIdleLogout() {
        window.location.href = '../auth/logout.php';
      }

      function resetIdleTimer() {
        clearTimeout(idleTimerId);
        idleTimerId = setTimeout(triggerIdleLogout, IDLE_LIMIT_MS);
      }

      ['mousemove', 'keydown', 'click', 'scroll'].forEach((evt) => {
        window.addEventListener(evt, resetIdleTimer, { passive: true });
      });

      resetIdleTimer();
    })();
  </script>

  <div id="dvdBookShape" class="dvd-shape dvd-shape-book" aria-hidden="true"></div>
  <div id="dvdBookmarkShape" class="dvd-shape dvd-shape-bookmark" aria-hidden="true"></div>
  <div id="dvdStackShape" class="dvd-shape dvd-shape-stack" aria-hidden="true"></div>
  <div id="dvdLensShape" class="dvd-shape dvd-shape-lens" aria-hidden="true"></div>

</body>
</html>