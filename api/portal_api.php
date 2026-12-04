<?php
declare(strict_types=1);

ob_start();
header('Content-Type: application/json; charset=utf-8');
require_once __DIR__ . '/../connection/db.php';
require_once __DIR__ . '/../auth/session_guard.php';

$currentUser = requireLogin($pdo);
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $_GET['action'] ?? ($_POST['action'] ?? '');

if ($method === 'POST' && empty($action)) {
    $rawBody = json_decode(file_get_contents('php://input') ?: '{}', true);
    if (is_array($rawBody)) {
        $_POST = array_merge($_POST, $rawBody);
        $action = $_POST['action'] ?? '';
    }
}

function jsonOut(array $payload, int $status = 200): void {
    $leakedOutput = '';
    if (ob_get_level() > 0) {
        $leakedOutput = trim((string)ob_get_clean());
    }
    if ($leakedOutput !== '' && !isset($payload['debug_output'])) {
        $payload['debug_output'] = $leakedOutput;
    }
    if (!headers_sent()) {
        header('Content-Type: application/json; charset=utf-8');
        http_response_code($status);
    }
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

function resolveActiveOrgId(PDO $pdo, array $post): int {
    $rawOrgId = trim((string)($post['org_id'] ?? ''));
    $orgCode  = trim((string)($post['org_code'] ?? ''));

    if ($orgCode === '' && $rawOrgId !== '' && !ctype_digit($rawOrgId)) {
        $orgCode = $rawOrgId;
    }

    if ($orgCode !== '') {
        $lookup = $pdo->prepare("SELECT TOP 1 org_id FROM dbo.librahub_organizations WHERE org_code = :c AND is_active = 1");
        $lookup->execute([':c' => $orgCode]);
        return (int)$lookup->fetchColumn();
    }

    return (int)$rawOrgId;
}

try {
    if ($action === 'bootstrap') {
        // 1. Automatically mark overdue loans
        $pdo->exec("
            UPDATE br
            SET br.status = N'overdue'
            FROM dbo.librahub_borrow_records br
            INNER JOIN dbo.librahub_borrow_transactions bt ON bt.transaction_id = br.transaction_id
            WHERE br.status = N'active' AND bt.due_date < SYSDATETIME()
        ");

        // 2. Organizations (include active orgs + current Library Admin's own pending/rejected org)
        $myPrimaryOrgId = (int)($currentUser['primary_org_id'] ?? 0);
        $orgQuery = $pdo->prepare("
            SELECT o.org_id, o.org_code AS orgId, o.name, o.site_code AS siteCode,
                   o.visibility, ISNULL(o.invite_code, N'') AS inviteCode,
                   ISNULL(u.employee_id, N'') AS libAdminId,
                   o.is_active AS isActive,
                   ISNULL(o.approval_status, CASE WHEN o.is_active = 1 THEN N'approved' ELSE N'pending' END) AS approvalStatus,
                   ISNULL(o.rejection_reason, N'') AS rejectionReason
            FROM dbo.librahub_organizations o
            LEFT JOIN dbo.librahub_users u ON u.user_id = o.lib_admin_id
            WHERE o.is_active = 1 OR (o.org_id = :myOrgId AND :myRole = N'library_admin')
            ORDER BY CASE WHEN o.org_code = N'ORG-IT-HQ' THEN 0 ELSE 1 END, o.org_id ASC
        ");
        $orgQuery->execute([
            ':myOrgId' => $myPrimaryOrgId,
            ':myRole'  => (string)($currentUser['role'] ?? 'member')
        ]);
        $orgs = $orgQuery->fetchAll();

        // 3. Users & Memberships
        $curUid = (int)($currentUser['user_id'] ?? 0);
        $usersStmt = $pdo->prepare("
            SELECT u.user_id, u.employee_id AS id, u.full_name AS fullName, u.username, u.email, u.role,
                   u.is_active AS isActive,
                   ISNULL(o.org_code, N'') AS primaryOrgId
            FROM dbo.librahub_users u
            LEFT JOIN dbo.librahub_organizations o ON o.org_id = u.primary_org_id
            WHERE u.is_active = 1 OR u.user_id = :curUid
            ORDER BY u.user_id ASC
        ");
        $usersStmt->execute([':curUid' => $curUid]);
        $usersRows = $usersStmt->fetchAll();

        $memStmt = $pdo->query("
            SELECT m.user_id, o.org_code AS orgId,
                   UPPER(LEFT(m.status, 1)) + LOWER(SUBSTRING(m.status, 2, 50)) AS status
            FROM dbo.librahub_organization_memberships m
            INNER JOIN dbo.librahub_organizations o ON o.org_id = m.org_id
            WHERE m.status IN (N'active', N'pending')
        ");
        $memByUser = [];
        foreach ($memStmt->fetchAll() as $m) {
            $memByUser[(int)$m['user_id']][] = ['orgId' => $m['orgId'], 'status' => $m['status']];
        }
        foreach ($usersRows as &$u) {
            $uid = (int)$u['user_id'];
            $u['memberships'] = $memByUser[$uid] ?? [];
            unset($u['user_id']);
        }
        unset($u);

        // 4. Books + Copy Counts + Active Loans + Reservations
        $booksRows = $pdo->query("
            SELECT b.book_id, b.book_code AS id, o.org_code AS orgId, b.isbn, b.title, b.author,
                   c.name AS category, b.shelf_location AS shelf,
                   (SELECT COUNT(*) FROM dbo.librahub_book_copies bc WHERE bc.book_id = b.book_id AND bc.status IN (N'available', N'borrowed', N'reserved')) AS total,
                   (SELECT COUNT(*) FROM dbo.librahub_book_copies bc WHERE bc.book_id = b.book_id AND bc.status = N'available') AS available
            FROM dbo.librahub_books b
            INNER JOIN dbo.librahub_organizations o ON o.org_id = b.org_id
            INNER JOIN dbo.librahub_categories c ON c.category_id = b.category_id
            WHERE b.is_archived = 0
            ORDER BY b.book_id DESC
        ")->fetchAll();

        foreach ($booksRows as &$bk) {
            $bid = (int)$bk['book_id'];
            $bk['total'] = (int)$bk['total'];
            $bk['available'] = (int)$bk['available'];

            $loanStmt = $pdo->prepare("
                SELECT bt.reference_code AS loanId,
                       STRING_AGG(bc.asset_code, N', ') AS assetCode,
                       COUNT(br.borrow_id) AS qty,
                       u.employee_id AS borrowerId,
                       u.full_name AS borrowerName,
                       CONVERT(VARCHAR(10), bt.borrowed_at, 23) AS borrowedAt,
                       CONVERT(VARCHAR(10), bt.due_date, 23) AS dueDate,
                       MAX(CASE WHEN br.status = N'overdue' THEN 1 ELSE 0 END) AS overdue
                FROM dbo.librahub_borrow_transactions bt
                INNER JOIN dbo.librahub_borrow_records br ON br.transaction_id = bt.transaction_id
                INNER JOIN dbo.librahub_book_copies bc ON bc.copy_id = br.copy_id
                INNER JOIN dbo.librahub_users u ON u.user_id = bt.borrower_id
                WHERE bc.book_id = :bid AND br.status IN (N'active', N'overdue')
                GROUP BY bt.reference_code, u.employee_id, u.full_name, bt.borrowed_at, bt.due_date
            ");
            $loanStmt->execute([':bid' => $bid]);
            $loans = $loanStmt->fetchAll();
            foreach ($loans as &$ln) {
                $ln['qty'] = (int)$ln['qty'];
                $ln['overdue'] = ((int)$ln['overdue']) === 1;
                $ln['extension'] = null;
                $ln['incident'] = null;
            }
            unset($ln);
            $bk['activeLoans'] = $loans;

            $resStmt = $pdo->prepare("
                SELECT CONCAT(N'RS-', r.reservation_id) AS resId,
                       u.employee_id AS userId, u.full_name AS userName, r.quantity AS qty,
                       CONVERT(VARCHAR(10), r.reserved_at, 23) AS reservedAt,
                       CONVERT(VARCHAR(10), r.pickup_date, 23) AS pickupDate,
                       UPPER(LEFT(r.status, 1)) + LOWER(SUBSTRING(r.status, 2, 30)) AS status,
                       ISNULL(r.decline_reason, N'') AS declineReason
                FROM dbo.librahub_reservations r
                INNER JOIN dbo.librahub_users u ON u.user_id = r.user_id
                WHERE r.book_id = :bid AND r.status IN (N'pending', N'approved')
            ");
            $resStmt->execute([':bid' => $bid]);
            $bk['reservations'] = $resStmt->fetchAll();
            $bk['incidents'] = [];
            unset($bk['book_id']);
        }
        unset($bk);

        // 5. Audit Logs
        $audits = $pdo->query("
            SELECT TOP 500 CONCAT(N'AUD-', a.log_id) AS logId,
                   o.org_code AS orgId,
                   ISNULL(u.employee_id, N'SYSTEM') AS actorId,
                   ISNULL(u.full_name, N'System') AS actorName,
                   ISNULL(u.role, N'system') AS actorRole,
                   a.category, a.action, ISNULL(a.target_id, N'—') AS targetId,
                   ISNULL(a.details, N'') AS details,
                   CONVERT(VARCHAR(16), a.created_at, 120) AS createdAt
            FROM dbo.librahub_audit_logs a
            INNER JOIN dbo.librahub_organizations o ON o.org_id = a.org_id
            LEFT JOIN dbo.librahub_users u ON u.user_id = a.user_id
            ORDER BY a.log_id DESC
        ")->fetchAll();

        // 5b. Live Circulation & Reservation History (for Member & Library Admin Dashboards)
        $circHistory = $pdo->query("
            SELECT bt.reference_code AS refId,
                   o.org_code AS orgId,
                   u.employee_id AS borrowerId,
                   u.full_name AS borrowerName,
                   ISNULL(iu.employee_id, N'') AS issuedById,
                   COUNT(br.borrow_id) AS qty,
                   CONVERT(VARCHAR(16), bt.borrowed_at, 120) AS borrowedAt,
                   CONVERT(VARCHAR(16), MAX(br.returned_at), 120) AS returnedAt,
                   MAX(CASE WHEN br.status = N'returned' THEN 1 ELSE 0 END) AS isReturned
            FROM dbo.librahub_borrow_transactions bt
            INNER JOIN dbo.librahub_borrow_records br ON br.transaction_id = bt.transaction_id
            INNER JOIN dbo.librahub_book_copies bc ON bc.copy_id = br.copy_id
            INNER JOIN dbo.librahub_books b ON b.book_id = bc.book_id
            INNER JOIN dbo.librahub_organizations o ON o.org_id = b.org_id
            INNER JOIN dbo.librahub_users u ON u.user_id = bt.borrower_id
            LEFT JOIN dbo.librahub_users iu ON iu.user_id = bt.issued_by_id
            GROUP BY bt.reference_code, o.org_code, u.employee_id, u.full_name, iu.employee_id, bt.borrowed_at
            ORDER BY bt.borrowed_at DESC
        ")->fetchAll();

        $resHistory = $pdo->query("
            SELECT CONCAT(N'RS-', r.reservation_id) AS resId,
                   o.org_code AS orgId,
                   u.employee_id AS userId,
                   u.full_name AS userName,
                   r.quantity AS qty,
                   r.status,
                   CONVERT(VARCHAR(16), r.reserved_at, 120) AS reservedAt
            FROM dbo.librahub_reservations r
            INNER JOIN dbo.librahub_books b ON b.book_id = r.book_id
            INNER JOIN dbo.librahub_organizations o ON o.org_id = b.org_id
            INNER JOIN dbo.librahub_users u ON u.user_id = r.user_id
            ORDER BY r.reserved_at DESC
        ")->fetchAll();

        // 6. Notifications + Persisted Per-User Read / Dismissed State
        $notifs = $pdo->query("
            SELECT n.notification_id,
                   CASE WHEN ISNULL(LTRIM(RTRIM(n.notif_code)), N'') = N''
                        THEN CONCAT(N'NTF-', n.notification_id)
                        ELSE n.notif_code END AS id,
                   n.notice_type AS type, n.scope,
                   o.org_code AS targetOrgId, tu.employee_id AS targetUserId,
                   n.title, n.message, su.employee_id AS senderId,
                   CONCAT(su.full_name, N' (', UPPER(REPLACE(su.role, N'_', N' ')), N')') AS senderName,
                   CONVERT(VARCHAR(16), n.created_at, 120) AS createdAt
            FROM dbo.librahub_notifications n
            INNER JOIN dbo.librahub_users su ON su.user_id = n.sender_id
            LEFT JOIN dbo.librahub_organizations o ON o.org_id = n.target_org_id
            LEFT JOIN dbo.librahub_users tu ON tu.user_id = n.target_user_id
            ORDER BY n.notification_id DESC
        ")->fetchAll();

        $stateByNotifId = [];
        $tblCheck = $pdo->prepare("
            SELECT COUNT(*)
            FROM INFORMATION_SCHEMA.TABLES
            WHERE TABLE_SCHEMA = N'dbo' AND TABLE_NAME = N'librahub_notification_user_state'
        ");
        $tblCheck->execute();
        if ((int)$tblCheck->fetchColumn() > 0) {
            $stateRows = $pdo->query("
                SELECT nus.notification_id, u.employee_id, nus.is_read, nus.is_dismissed
                FROM dbo.librahub_notification_user_state nus
                INNER JOIN dbo.librahub_users u ON u.user_id = nus.user_id
                WHERE nus.is_read = 1 OR nus.is_dismissed = 1
            ")->fetchAll();
            foreach ($stateRows as $sr) {
                $nid = (int)$sr['notification_id'];
                $eid = (string)$sr['employee_id'];
                if (!isset($stateByNotifId[$nid])) {
                    $stateByNotifId[$nid] = ['readBy' => [], 'dismissedBy' => []];
                }
                if ((int)$sr['is_read'] === 1) {
                    $stateByNotifId[$nid]['readBy'][] = $eid;
                }
                if ((int)$sr['is_dismissed'] === 1) {
                    $stateByNotifId[$nid]['dismissedBy'][] = $eid;
                }
            }
        }

        foreach ($notifs as &$nf) {
            $nid = (int)($nf['notification_id'] ?? 0);
            $nf['readBy'] = $stateByNotifId[$nid]['readBy'] ?? [];
            $nf['dismissedBy'] = $stateByNotifId[$nid]['dismissedBy'] ?? [];
            unset($nf['notification_id']);
        }
        unset($nf);

        // 7. Categories (Global defaults where org_id IS NULL + Org-specific categories)
        $categories = $pdo->query("
            SELECT c.category_id AS id,
                   ISNULL(o.org_code, N'GLOBAL') AS orgId,
                   c.name,
                   ISNULL(c.description, N'') AS description,
                   (SELECT COUNT(*) FROM dbo.librahub_books b WHERE b.category_id = c.category_id AND b.is_archived = 0) AS bookCount
            FROM dbo.librahub_categories c
            LEFT JOIN dbo.librahub_organizations o ON o.org_id = c.org_id
            ORDER BY c.name ASC
        ")->fetchAll();

        // 8. Pending Organization Registrations (Strictly IT Admin only)
        $pendingOrgs = [];
        if (($currentUser['role'] ?? '') === 'it_admin') {
            $pendingOrgs = $pdo->query("
                SELECT o.org_id, o.org_code AS orgId, o.name, o.site_code AS siteCode,
                       o.visibility, ISNULL(o.invite_code, N'') AS inviteCode,
                       CONVERT(VARCHAR(16), o.created_at, 120) AS createdAt,
                       u.user_id AS adminUserId, u.employee_id AS adminEmpId,
                       u.full_name AS adminName, u.username AS adminUsername, u.email AS adminEmail
                FROM dbo.librahub_organizations o
                LEFT JOIN dbo.librahub_users u ON u.user_id = o.lib_admin_id
                WHERE o.is_active = 0 AND ISNULL(o.approval_status, N'pending') = N'pending'
                ORDER BY o.org_id DESC
            ")->fetchAll();
        }

        // 8b. Active Organizations Under Appeal / Closure Review (IT Admin only)
        $pendingAppeals = [];
        if (($currentUser['role'] ?? '') === 'it_admin') {
            $pendingAppeals = $pdo->query("
                SELECT o.org_id, o.org_code AS orgId, o.name, o.site_code AS siteCode,
                       o.deletion_status AS deletionStatus,
                       ISNULL(o.deletion_reason, N'') AS deletionReason,
                       CONVERT(VARCHAR(16), o.appeal_deadline, 120) AS appealDeadline
                FROM dbo.librahub_organizations o
                WHERE o.is_active = 1
                  AND o.deletion_status IN (N'appeal_window', N'pending_it_approval')
                ORDER BY o.org_id DESC
            ")->fetchAll();
        }

        jsonOut([
            'ok'             => true,
            'organizations'  => $orgs,
            'users'          => $usersRows,
            'books'          => $booksRows,
            'auditLogs'          => $audits,
            'circulationHistory' => $circHistory,
            'reservationHistory' => $resHistory,
            'notifications'      => $notifs,
            'categories'     => $categories,
            'pendingOrgs'    => $pendingOrgs,
            'pendingAppeals' => $pendingAppeals,
        ]);
    }

    if ($action === 'add_book' && $method === 'POST') {
        $orgCode = trim((string)($_POST['orgId'] ?? ''));
        $isbn    = trim((string)($_POST['isbn'] ?? ''));
        $title   = trim((string)($_POST['title'] ?? ''));
        $author  = trim((string)($_POST['author'] ?? ''));
        $catName = trim((string)($_POST['category'] ?? 'Software Engineering'));
        $shelf   = trim((string)($_POST['shelf'] ?? ''));
        $copies  = max(1, (int)($_POST['copies'] ?? 1));

        $role = (string)($currentUser['role'] ?? 'member');
        if (!in_array($role, ['it_admin', 'library_admin'], true)) {
            jsonOut(['ok' => false, 'error' => 'Only IT Admin or Library Admin can add books.'], 403);
        }

        if ($title === '' || $author === '') {
            jsonOut(['ok' => false, 'error' => 'Book title and author are required.'], 400);
        }

        if ($role === 'library_admin') {
            $orgId = (int)($currentUser['primary_org_id'] ?? 0);
        } else {
            $orgStmt = $pdo->prepare("SELECT TOP 1 org_id FROM dbo.librahub_organizations WHERE org_code = :c");
            $orgStmt->execute([':c' => $orgCode]);
            $orgId = (int)$orgStmt->fetchColumn();
        }
        if (!$orgId) {
            jsonOut(['ok' => false, 'error' => 'Invalid or unassigned organization.'], 400);
        }

        $dupStmt = $pdo->prepare("
            SELECT TOP 1 book_id
            FROM dbo.librahub_books
            WHERE org_id = :oid AND LOWER(LTRIM(RTRIM(title))) = LOWER(:title) AND is_archived = 0
        ");
        $dupStmt->execute([':oid' => $orgId, ':title' => mb_strtolower($title)]);
        if ($dupStmt->fetchColumn()) {
            jsonOut(['ok' => false, 'error' => "A book titled \"{$title}\" already exists in this library."], 409);
        }

        $catStmt = $pdo->prepare("SELECT TOP 1 category_id FROM dbo.librahub_categories WHERE name = :n AND (org_id = :oid OR org_id IS NULL) ORDER BY org_id DESC");
        $catStmt->execute([':n' => $catName, ':oid' => $orgId]);
        $catId = (int)$catStmt->fetchColumn() ?: 1;

        $bookCode = 'BK-' . random_int(1000, 9999);
        $pdo->beginTransaction();

        try {
            $insBook = $pdo->prepare("
                INSERT INTO dbo.librahub_books (org_id, category_id, book_code, isbn, title, author, shelf_location)
                VALUES (:oid, :cid, :code, :isbn, :title, :author, :shelf)
            ");
            $insBook->execute([
                ':oid'    => $orgId,
                ':cid'    => $catId,
                ':code'   => $bookCode,
                ':isbn'   => $isbn,
                ':title'  => $title,
                ':author' => $author,
                ':shelf'  => $shelf,
            ]);
            $bookId = (int)$pdo->lastInsertId();

            $insCopy = $pdo->prepare("
                INSERT INTO dbo.librahub_book_copies (book_id, asset_code, status, [condition])
                VALUES (:bid, :asset, N'available', N'good')
            ");
            for ($i = 1; $i <= $copies; $i++) {
                $insCopy->execute([':bid' => $bookId, ':asset' => sprintf('%s-CP%02d', $bookCode, $i)]);
            }

            $insAudit = $pdo->prepare("
                INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
                VALUES (:uid, :oid, N'BOOK', N'ADDED_BOOK', N'librahub_books', :tid, :det, :ip)
            ");
            $insAudit->execute([
                ':uid' => (int)$currentUser['user_id'],
                ':oid' => $orgId,
                ':tid' => $bookCode,
                ':det' => "Added \"{$title}\" ({$copies} copies) at {$shelf}.",
                ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
            ]);

            $pdo->commit();
            jsonOut(['ok' => true, 'bookCode' => $bookCode]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            jsonOut(['ok' => false, 'error' => $e->getMessage()], 500);
        }
    }

    if ($action === 'save_category' && $method === 'POST') {
        $role = (string)($currentUser['role'] ?? 'member');
        if (!in_array($role, ['it_admin', 'library_admin'], true)) {
            jsonOut(['ok' => false, 'error' => 'Only IT Admin or Library Admin can manage categories.'], 403);
        }

        $catId   = (int)($_POST['categoryId'] ?? 0);
        $orgCode = trim((string)($_POST['orgId'] ?? ''));
        $name    = trim((string)($_POST['name'] ?? ''));
        $desc    = trim((string)($_POST['description'] ?? ''));

        if ($name === '') {
            jsonOut(['ok' => false, 'error' => 'Category name is required.'], 400);
        }

        $orgId = null;
        if ($orgCode !== '' && $orgCode !== 'GLOBAL') {
            $oStmt = $pdo->prepare("SELECT TOP 1 org_id FROM dbo.librahub_organizations WHERE org_code = :c");
            $oStmt->execute([':c' => $orgCode]);
            $orgId = (int)$oStmt->fetchColumn() ?: null;
        }

        if ($role === 'library_admin') {
            $orgId = (int)($currentUser['primary_org_id'] ?? 0) ?: null;
        }

        if ($catId > 0) {
            $upd = $pdo->prepare("
                UPDATE dbo.librahub_categories
                SET name = :name, description = :desc
                WHERE category_id = :id
            ");
            $upd->execute([':name' => $name, ':desc' => $desc, ':id' => $catId]);
        } else {
            $ins = $pdo->prepare("
                INSERT INTO dbo.librahub_categories (org_id, name, description)
                VALUES (:oid, :name, :desc)
            ");
            $ins->execute([':oid' => $orgId, ':name' => $name, ':desc' => $desc]);
            $catId = (int)$pdo->lastInsertId();
        }

        $auditOrgId = $orgId ?: (int)($currentUser['selected_org_id'] ?? $currentUser['primary_org_id'] ?? 1);
        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'BOOK', N'SAVED_CATEGORY', N'librahub_categories', :tid, :det, :ip)
        ")->execute([
            ':uid' => (int)$currentUser['user_id'],
            ':oid' => $auditOrgId ?: 1,
            ':tid' => 'CAT-' . $catId,
            ':det' => "Saved category \"{$name}\".",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        jsonOut(['ok' => true, 'categoryId' => $catId]);
    }

    if ($action === 'delete_category' && $method === 'POST') {
        $role = (string)($currentUser['role'] ?? 'member');
        if (!in_array($role, ['it_admin', 'library_admin'], true)) {
            jsonOut(['ok' => false, 'error' => 'Only IT Admin or Library Admin can delete categories.'], 403);
        }

        $catId = (int)($_POST['categoryId'] ?? 0);
        $cStmt = $pdo->prepare("SELECT TOP 1 category_id, org_id, name FROM dbo.librahub_categories WHERE category_id = :id");
        $cStmt->execute([':id' => $catId]);
        $catRow = $cStmt->fetch(PDO::FETCH_ASSOC);
        if (!$catRow) {
            jsonOut(['ok' => false, 'error' => 'Category not found.'], 404);
        }

        $inUse = $pdo->prepare("SELECT COUNT(*) FROM dbo.librahub_books WHERE category_id = :id AND is_archived = 0");
        $inUse->execute([':id' => $catId]);
        if ((int)$inUse->fetchColumn() > 0) {
            jsonOut(['ok' => false, 'error' => 'Cannot delete a category that still has active books assigned to it.'], 400);
        }

        $pdo->beginTransaction();

        $del = $pdo->prepare("DELETE FROM dbo.librahub_categories WHERE category_id = :id");
        $del->execute([':id' => $catId]);

        $auditOrgId = (int)($catRow['org_id'] ?? 0) ?: (int)($currentUser['selected_org_id'] ?? $currentUser['primary_org_id'] ?? 1);
        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'BOOK', N'DELETED_CATEGORY', N'librahub_categories', :tid, :det, :ip)
        ")->execute([
            ':uid' => (int)$currentUser['user_id'],
            ':oid' => $auditOrgId ?: 1,
            ':tid' => 'CAT-' . $catId,
            ':det' => "Deleted category \"{$catRow['name']}\".",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();
        jsonOut(['ok' => true]);
    }

    if ($action === 'review_org_registration' && $method === 'POST') {
        if (($currentUser['role'] ?? '') !== 'it_admin') {
            jsonOut(['ok' => false, 'error' => 'Unauthorized: Only IT Admins can approve or reject organization registrations.'], 403);
        }

        $targetOrgId = (int)($_POST['org_id'] ?? 0);
        $decision    = trim((string)($_POST['decision'] ?? '')); // 'approve' or 'deny'
        $reason      = trim((string)($_POST['reason'] ?? ''));

        $orgStmt = $pdo->prepare("
            SELECT TOP 1 o.org_id, o.org_code, o.name, o.site_code, o.lib_admin_id,
                   u.full_name AS admin_name, u.username AS admin_username
            FROM dbo.librahub_organizations o
            LEFT JOIN dbo.librahub_users u ON u.user_id = o.lib_admin_id
            WHERE o.org_id = :oid AND o.is_active = 0
        ");
        $orgStmt->execute([':oid' => $targetOrgId]);
        $org = $orgStmt->fetch(PDO::FETCH_ASSOC);

        if (!$org) {
            jsonOut(['ok' => false, 'error' => 'Pending organization registration not found.'], 404);
        }

        if ($decision === 'deny' && $reason === '') {
            jsonOut(['ok' => false, 'error' => 'A rejection reason is required before rejecting an organization.'], 400);
        }

        $pdo->beginTransaction();

        if ($decision === 'approve') {
            $pdo->prepare("
                UPDATE dbo.librahub_organizations
                SET is_active = 1, approval_status = N'approved', rejection_reason = NULL
                WHERE org_id = :oid
            ")->execute([':oid' => $targetOrgId]);

            if (!empty($org['lib_admin_id'])) {
                $pdo->prepare("UPDATE dbo.librahub_users SET is_active = 1 WHERE user_id = :uid")
                    ->execute([':uid' => (int)$org['lib_admin_id']]);

                $pdo->prepare("
                    UPDATE dbo.librahub_organization_memberships
                    SET status = N'active', approved_by_id = :approver, joined_at = SYSDATETIME()
                    WHERE org_id = :oid AND user_id = :uid
                ")->execute([
                    ':approver' => (int)$currentUser['user_id'],
                    ':oid'      => $targetOrgId,
                    ':uid'      => (int)$org['lib_admin_id'],
                ]);

                $notifCode = 'NTF-' . random_int(1000, 9999);
                $pdo->prepare("
                    INSERT INTO dbo.librahub_notifications (notif_code, sender_id, notice_type, scope, target_org_id, target_user_id, title, message)
                    VALUES (:code, :sid, N'update', N'single_user', :oid, :tuid, :title, :msg)
                ")->execute([
                    ':code'  => $notifCode,
                    ':sid'   => (int)$currentUser['user_id'],
                    ':oid'   => $targetOrgId,
                    ':tuid'  => (int)$org['lib_admin_id'],
                    ':title' => "Organization Approved: {$org['name']}",
                    ':msg'   => "Your organization \"{$org['name']}\" ({$org['site_code']}) has been approved by IT Admin. It is now visible and open for member onboarding.",
                ]);
            }

            $pdo->prepare("
                INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
                VALUES (:uid, :oid, N'MEMBERSHIP', N'APPROVED_ORG_REGISTRATION', N'librahub_organizations', :tid, :det, :ip)
            ")->execute([
                ':uid' => (int)$currentUser['user_id'],
                ':oid' => $targetOrgId,
                ':tid' => $org['org_code'],
                ':det' => "Approved organization \"{$org['name']}\" ({$org['site_code']}) and notified Library Admin {$org['admin_name']}.",
                ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
            ]);

            $pdo->commit();
            jsonOut(['ok' => true, 'message' => "Approved \"{$org['name']}\" and notified its Library Admin."]);
        } elseif ($decision === 'deny') {
            $pdo->prepare("
                UPDATE dbo.librahub_organizations
                SET is_active = 0, approval_status = N'rejected', rejection_reason = :reason
                WHERE org_id = :oid
            ")->execute([
                ':reason' => $reason,
                ':oid'    => $targetOrgId,
            ]);

            if (!empty($org['lib_admin_id'])) {
                $notifCode = 'NTF-' . random_int(1000, 9999);
                $pdo->prepare("
                    INSERT INTO dbo.librahub_notifications (notif_code, sender_id, notice_type, scope, target_org_id, target_user_id, title, message)
                    VALUES (:code, :sid, N'takedown', N'single_user', :oid, :tuid, :title, :msg)
                ")->execute([
                    ':code'  => $notifCode,
                    ':sid'   => (int)$currentUser['user_id'],
                    ':oid'   => $targetOrgId,
                    ':tuid'  => (int)$org['lib_admin_id'],
                    ':title' => "Organization Registration Rejected: {$org['name']}",
                    ':msg'   => "IT Admin rejected \"{$org['name']}\" ({$org['site_code']}). Reason: {$reason}. Once resolved, open Apply to Library and click Resubmit Company.",
                ]);
            }

            $pdo->prepare("
                INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
                VALUES (:uid, :oid, N'MEMBERSHIP', N'REJECTED_ORG_REGISTRATION', N'librahub_organizations', :tid, :det, :ip)
            ")->execute([
                ':uid' => (int)$currentUser['user_id'],
                ':oid' => $targetOrgId,
                ':tid' => $org['org_code'],
                ':det' => "Rejected organization registration \"{$org['name']}\" ({$org['site_code']}). Reason: {$reason}",
                ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
            ]);

            $pdo->commit();
            jsonOut(['ok' => true, 'message' => "Rejected \"{$org['name']}\" and sent rejection reason to its Library Admin."]);
        }

        $pdo->rollBack();
        jsonOut(['ok' => false, 'error' => 'Invalid decision'], 400);
    }

    if ($action === 'resubmit_org_registration' && $method === 'POST') {
        if (($currentUser['role'] ?? '') !== 'library_admin') {
            jsonOut(['ok' => false, 'error' => 'Only a Library Admin can resubmit their organization registration.'], 403);
        }

        $orgCode = strtoupper(trim((string)($_POST['org_code'] ?? '')));
        $uid     = (int)($currentUser['user_id'] ?? 0);

        $orgStmt = $pdo->prepare("
            SELECT TOP 1 org_id, org_code, name, site_code, is_active, approval_status
            FROM dbo.librahub_organizations
            WHERE org_code = :code AND lib_admin_id = :uid
        ");
        $orgStmt->execute([':code' => $orgCode, ':uid' => $uid]);
        $org = $orgStmt->fetch(PDO::FETCH_ASSOC);

        if (!$org) {
            jsonOut(['ok' => false, 'error' => 'Assigned organization not found.'], 404);
        }
        if ((int)$org['is_active'] === 1) {
            jsonOut(['ok' => false, 'error' => 'This organization is already approved and active.'], 400);
        }

        $pdo->beginTransaction();

        $pdo->prepare("
            UPDATE dbo.librahub_organizations
            SET is_active = 0, approval_status = N'pending', rejection_reason = NULL
            WHERE org_id = :oid
        ")->execute([':oid' => (int)$org['org_id']]);

        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'MEMBERSHIP', N'RESUBMITTED_ORG_REGISTRATION', N'librahub_organizations', :tid, :det, :ip)
        ")->execute([
            ':uid' => $uid,
            ':oid' => (int)$org['org_id'],
            ':tid' => $org['org_code'],
            ':det' => "Library Admin {$currentUser['full_name']} resubmitted \"{$org['name']}\" ({$org['site_code']}) for IT Admin approval.",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();
        jsonOut(['ok' => true, 'message' => "Resubmitted \"{$org['name']}\" for IT Admin approval."]);
    }

    if ($action === 'delete_own_account' && $method === 'POST') {
        $selfUserId = (int)($currentUser['user_id'] ?? 0);
        $selfEmpId  = (string)($currentUser['employee_id'] ?? '');
        $selfRole   = (string)($currentUser['role'] ?? 'member');
        $selfOrgId  = (int)($currentUser['primary_org_id'] ?? 0);

        if ($selfUserId <= 0) {
            jsonOut(['ok' => false, 'error' => 'Invalid session user.'], 401);
        }

        $requestedUserId = (int)($_POST['target_user_id'] ?? $selfUserId);
        if ($requestedUserId !== $selfUserId) {
            jsonOut(['ok' => false, 'error' => 'You can only delete your own account.'], 403);
        }

        $pdo->beginTransaction();

        $pdo->prepare("DELETE FROM dbo.librahub_organization_memberships WHERE user_id = :uid")
            ->execute([':uid' => $selfUserId]);

        $pdo->prepare("
            UPDATE dbo.librahub_users
            SET is_active = 0, primary_org_id = NULL
            WHERE user_id = :uid
        ")->execute([':uid' => $selfUserId]);

        $auditOrgId = $selfOrgId > 0 ? $selfOrgId : 1;
        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'MEMBERSHIP', N'DELETED_OWN_ACCOUNT', N'librahub_users', :tid, :det, :ip)
        ")->execute([
            ':uid' => $selfUserId,
            ':oid' => $auditOrgId,
            ':tid' => $selfEmpId,
            ':det' => "User {$selfEmpId} ({$selfRole}) deleted their own account.",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();
        jsonOut(['ok' => true, 'logout' => true, 'message' => 'Your account has been deleted.']);
    }

    if ($action === 'request_org_closure' && $method === 'POST') {
        if (($currentUser['role'] ?? '') !== 'library_admin') {
            jsonOut(['ok' => false, 'error' => 'Only Library Admins can request organization closure.'], 403);
        }

        $orgId  = (int)($currentUser['primary_org_id'] ?? 0);
        $reason = trim((string)($_POST['reason'] ?? ''));
        if ($orgId <= 0) {
            jsonOut(['ok' => false, 'error' => 'No organization assigned to this Library Admin.'], 400);
        }
        if (mb_strlen($reason) < 5) {
            jsonOut(['ok' => false, 'error' => 'Please provide a valid reason for deactivating/closing your organization.'], 400);
        }

        $oStmt = $pdo->prepare("SELECT TOP 1 org_id, org_code, name FROM dbo.librahub_organizations WHERE org_id = :oid AND is_active = 1");
        $oStmt->execute([':oid' => $orgId]);
        $org = $oStmt->fetch(PDO::FETCH_ASSOC);
        if (!$org) {
            jsonOut(['ok' => false, 'error' => 'Organization not found or already inactive.'], 404);
        }

        $pdo->beginTransaction();

        $pdo->prepare("
            UPDATE dbo.librahub_organizations
            SET deletion_status = N'pending_it_approval',
                deletion_reason = :reason,
                deletion_requested_by = :uid,
                deletion_requested_at = SYSDATETIME()
            WHERE org_id = :oid
        ")->execute([
            ':reason' => $reason,
            ':uid'    => (int)$currentUser['user_id'],
            ':oid'    => $orgId,
        ]);

        $notifCode = 'NTF-' . random_int(1000, 9999);
        $pdo->prepare("
            INSERT INTO dbo.librahub_notifications (notif_code, sender_id, notice_type, scope, target_org_id, title, message)
            VALUES (:code, :sid, N'takedown', N'all_org_admins', :oid, :title, :msg)
        ")->execute([
            ':code'  => $notifCode,
            ':sid'   => (int)$currentUser['user_id'],
            ':oid'   => $orgId,
            ':title' => "Org Closure Request: {$org['name']} ({$org['org_code']})",
            ':msg'   => "Library Admin {$currentUser['full_name']} ({$currentUser['employee_id']}) requested organization deletion. Reason: {$reason}",
        ]);

        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'MEMBERSHIP', N'REQUESTED_ORG_DELETION', N'librahub_organizations', :tid, :det, :ip)
        ")->execute([
            ':uid' => (int)$currentUser['user_id'],
            ':oid' => $orgId,
            ':tid' => (string)$currentUser['employee_id'],
            ':det' => "Requested deletion of \"{$org['name']}\" ({$org['org_code']}). Reason: {$reason}",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();
        jsonOut(['ok' => true, 'message' => 'Organization closure request sent to IT Admin for approval.']);
    }

    if ($action === 'initiate_org_removal' && $method === 'POST') {
        if (($currentUser['role'] ?? '') !== 'it_admin') {
            jsonOut(['ok' => false, 'error' => 'Only IT Admins can initiate organization removal.'], 403);
        }

        $orgId    = resolveActiveOrgId($pdo, $_POST);
        $reason   = trim((string)($_POST['reason'] ?? ''));
        $deadline = trim((string)($_POST['appeal_deadline'] ?? ''));

        if ($orgId <= 0) {
            jsonOut(['ok' => false, 'error' => 'Please select a valid organization.'], 400);
        }
        if (mb_strlen($reason) < 5) {
            jsonOut(['ok' => false, 'error' => 'IT Admin must provide a valid reason before removing an organization.'], 400);
        }
        if ($deadline === '') {
            jsonOut(['ok' => false, 'error' => 'Please set an appeal deadline before issuing removal notice.'], 400);
        }

        $oStmt = $pdo->prepare("SELECT TOP 1 org_id, org_code, name FROM dbo.librahub_organizations WHERE org_id = :oid AND is_active = 1");
        $oStmt->execute([':oid' => $orgId]);
        $org = $oStmt->fetch(PDO::FETCH_ASSOC);
        if (!$org) {
            jsonOut(['ok' => false, 'error' => 'Organization not found or already inactive.'], 404);
        }

        $pdo->beginTransaction();

        $pdo->prepare("
            UPDATE dbo.librahub_organizations
            SET deletion_status = N'appeal_window',
                deletion_reason = :reason,
                appeal_deadline = :deadline,
                deletion_requested_by = :uid,
                deletion_requested_at = SYSDATETIME()
            WHERE org_id = :oid
        ")->execute([
            ':reason'   => $reason,
            ':deadline' => $deadline,
            ':uid'      => (int)$currentUser['user_id'],
            ':oid'      => $orgId,
        ]);

        $adminStmt =$pdo->prepare("
            SELECT TOP 1 u.user_id
            FROM dbo.librahub_organizations o
            INNER JOIN dbo.librahub_users u ON u.user_id = o.lib_admin_id
            WHERE o.org_id = :oid AND u.is_active = 1
        ");
        $adminStmt->execute([':oid' =>$orgId]);
        $libAdminUserId = (int)$adminStmt->fetchColumn();

        if ($libAdminUserId > 0) {
            $notifCode = 'NTF-' . random_int(1000, 9999);
            $pdo->prepare("
                INSERT INTO dbo.librahub_notifications (notif_code, sender_id, notice_type, scope, target_org_id, target_user_id, title, message)
                VALUES (:code, :sid, N'takedown', N'single_user', :oid, :tuid, :title, :msg)
            ")->execute([
                ':code'  => $notifCode,
                ':sid'   => (int)$currentUser['user_id'],
                ':oid'   => $orgId,
                ':tuid'  => $libAdminUserId,
                ':title' => "Removal Notice & Appeal Deadline: {$org['name']}",
                ':msg'   => "IT Admin initiated removal for \"{$org['name']}\" ({$org['org_code']}). Reason: {$reason}. Appeal deadline: {$deadline}.",
            ]);
        }

        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'MEMBERSHIP', N'INITIATED_ORG_REMOVAL', N'librahub_organizations', :tid, :det, :ip)
        ")->execute([
            ':uid' => (int)$currentUser['user_id'],
            ':oid' => $orgId,
            ':tid' => (string)$currentUser['employee_id'],
            ':det' => "Issued removal notice for \"{$org['name']}\" ({$org['org_code']}) with appeal deadline {$deadline}. Reason: {$reason}",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();
        jsonOut(['ok' => true, 'message' => "Removal notice sent to {$org['name']} (Appeal deadline: {$deadline})."]);
    }

    if ($action === 'finalize_org_deletion' && $method === 'POST') {
        if (($currentUser['role'] ?? '') !== 'it_admin') {
            jsonOut(['ok' => false, 'error' => 'Only IT Admins can finalize organization deletion.'], 403);
        }

        $orgId  = resolveActiveOrgId($pdo, $_POST);
        $reason = trim((string)($_POST['reason'] ?? ''));

        if ($orgId <= 0) {
            jsonOut(['ok' => false, 'error' => 'Please select a valid organization.'], 400);
        }

        $oStmt = $pdo->prepare("
            SELECT TOP 1 org_id, org_code, name, deletion_reason, appeal_deadline
            FROM dbo.librahub_organizations
            WHERE org_id = :oid AND is_active = 1
        ");
        $oStmt->execute([':oid' => $orgId]);
        $org = $oStmt->fetch(PDO::FETCH_ASSOC);
        if (!$org) {
            jsonOut(['ok' => false, 'error' => 'Organization not found or already deleted.'], 404);
        }

        $finalReason = $reason !== '' ? $reason : (string)($org['deletion_reason'] ?? '');
        if (mb_strlen($finalReason) < 5) {
            jsonOut(['ok' => false, 'error' => 'A valid reason is required before deleting an organization.'], 400);
        }

        $pdo->beginTransaction();

        $pdo->prepare("
            UPDATE dbo.librahub_organizations
            SET is_active = 0,
                deletion_status = N'deleted',
                deletion_reason = :reason
            WHERE org_id = :oid
        ")->execute([
            ':reason' => $finalReason,
            ':oid'    => $orgId,
        ]);

        $pdo->prepare("DELETE FROM dbo.librahub_organization_memberships WHERE org_id = :oid")
            ->execute([':oid' => $orgId]);

        $pdo->prepare("UPDATE dbo.librahub_users SET primary_org_id = NULL WHERE primary_org_id = :oid")
            ->execute([':oid' => $orgId]);

        $pdo->prepare("
            DELETE r
            FROM dbo.librahub_reservations r
            INNER JOIN dbo.librahub_books b ON b.book_id = r.book_id
            WHERE b.org_id = :oid
        ")->execute([':oid' => $orgId]);

        $pdo->prepare("
            DELETE bc
            FROM dbo.librahub_book_copies bc
            INNER JOIN dbo.librahub_books b ON b.book_id = bc.book_id
            WHERE b.org_id = :oid AND bc.status = N'available'
        ")->execute([':oid' => $orgId]);

        $pdo->prepare("UPDATE dbo.librahub_books SET is_archived = 1 WHERE org_id = :oid")
            ->execute([':oid' => $orgId]);

        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'MEMBERSHIP', N'DELETED_ORGANIZATION', N'librahub_organizations', :tid, :det, :ip)
        ")->execute([
            ':uid' => (int)$currentUser['user_id'],
            ':oid' => $orgId,
            ':tid' => (string)$currentUser['employee_id'],
            ':det' => "Deleted organization \"{$org['name']}\" ({$org['org_code']}), removed all members, and removed its books. Reason: {$finalReason}",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();
        jsonOut(['ok' => true, 'message' => "Deleted \"{$org['name']}\", removed all members, and removed its books."]);
    }

    if ($action === 'cancel_org_deletion' && $method === 'POST') {
        if (($currentUser['role'] ?? '') !== 'it_admin') {
            jsonOut(['ok' => false, 'error' => 'Only IT Admins can cancel an organization deletion or appeal notice.'], 403);
        }

        $orgId  = resolveActiveOrgId($pdo, $_POST);
        $reason = trim((string)($_POST['reason'] ?? 'Appeal accepted / deletion cancelled by IT Admin.'));

        if ($orgId <= 0) {
            jsonOut(['ok' => false, 'error' => 'Please select a valid organization.'], 400);
        }

        $oStmt = $pdo->prepare("
            SELECT TOP 1 org_id, org_code, name, deletion_status
            FROM dbo.librahub_organizations
            WHERE org_id = :oid AND is_active = 1
        ");
        $oStmt->execute([':oid' => $orgId]);
        $org = $oStmt->fetch(PDO::FETCH_ASSOC);
        if (!$org) {
            jsonOut(['ok' => false, 'error' => 'Organization not found or already inactive.'], 404);
        }

        $pdo->beginTransaction();

        $pdo->prepare("
            UPDATE dbo.librahub_organizations
            SET deletion_status = NULL,
                deletion_reason = NULL,
                appeal_deadline = NULL,
                deletion_requested_by = NULL,
                deletion_requested_at = NULL
            WHERE org_id = :oid
        ")->execute([':oid' => $orgId]);

        $notifCode = 'NTF-' . random_int(1000, 9999);
        $pdo->prepare("
            INSERT INTO dbo.librahub_notifications (notif_code, sender_id, notice_type, scope, target_org_id, title, message)
            VALUES (:code, :sid, N'update', N'org_members', :oid, :title, :msg)
        ")->execute([
            ':code'  => $notifCode,
            ':sid'   => (int)$currentUser['user_id'],
            ':oid'   => $orgId,
            ':title' => "Deletion Cancelled: {$org['name']}",
            ':msg'   => "IT Admin cancelled the pending deletion/removal notice for \"{$org['name']}\" ({$org['org_code']}). Note: {$reason}",
        ]);

        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'MEMBERSHIP', N'CANCELLED_ORG_DELETION', N'librahub_organizations', :tid, :det, :ip)
        ")->execute([
            ':uid' => (int)$currentUser['user_id'],
            ':oid' => $orgId,
            ':tid' => (string)$currentUser['employee_id'],
            ':det' => "Cancelled pending deletion for \"{$org['name']}\" ({$org['org_code']}). Note: {$reason}",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();
        jsonOut(['ok' => true, 'message' => "Cancelled pending deletion for \"{$org['name']}\"."]);
    }

    if ($action === 'apply_library_membership' && $method === 'POST') {
        $orgCode = strtoupper(trim((string)($_POST['org_code'] ?? $_POST['orgId'] ?? '')));
        if ($orgCode === '') {
            jsonOut(['ok' => false, 'error' => 'Target organization is required.'], 400);
        }

        $orgStmt = $pdo->prepare("
            SELECT TOP 1 org_id, org_code, name
            FROM dbo.librahub_organizations
            WHERE org_code = :code AND is_active = 1
        ");
        $orgStmt->execute([':code' => $orgCode]);
        $org = $orgStmt->fetch(PDO::FETCH_ASSOC);
        if (!$org) {
            jsonOut(['ok' => false, 'error' => 'Organization not found or inactive.'], 404);
        }

        $userId = (int)($currentUser['user_id'] ?? 0);
        $orgId  = (int)$org['org_id'];

        $checkStmt = $pdo->prepare("
            SELECT TOP 1 status
            FROM dbo.librahub_organization_memberships
            WHERE user_id = :uid AND org_id = :oid
        ");
        $checkStmt->execute([':uid' => $userId, ':oid' => $orgId]);
        $existingStatus = $checkStmt->fetchColumn();

        $pdo->beginTransaction();

        if ($existingStatus !== false) {
            $statusLower = strtolower((string)$existingStatus);
            if ($statusLower === 'active') {
                $pdo->rollBack();
                jsonOut(['ok' => false, 'error' => 'You are already an active member of this library.'], 409);
            }
            if ($statusLower !== 'pending') {
                $pdo->prepare("
                    UPDATE dbo.librahub_organization_memberships
                    SET status = N'pending'
                    WHERE user_id = :uid AND org_id = :oid
                ")->execute([':uid' => $userId, ':oid' => $orgId]);
            }
        } else {
            $pdo->prepare("
                INSERT INTO dbo.librahub_organization_memberships (user_id, org_id, status)
                VALUES (:uid, :oid, N'pending')
            ")->execute([':uid' => $userId, ':oid' => $orgId]);
        }

        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'MEMBERSHIP', N'APPLIED_PUBLIC_LIBRARY', N'librahub_organization_memberships', :tid, :det, :ip)
        ")->execute([
            ':uid' => $userId,
            ':oid' => $orgId,
            ':tid' => $org['org_code'],
            ':det' => "{$currentUser['full_name']} ({$currentUser['employee_id']}) applied to join {$org['name']} as a member.",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();
        jsonOut([
            'ok'      => true,
            'message' => "Application submitted to \"{$org['name']}\". Awaiting Library Admin approval."
        ]);
    }

    if ($action === 'approve_member_application' && $method === 'POST') {
        $role = (string)($currentUser['role'] ?? 'member');
        if (!in_array($role, ['it_admin', 'library_admin'], true)) {
            jsonOut(['ok' => false, 'error' => 'Only IT Admin or Library Admin can approve member applications.'], 403);
        }

        $empId   = trim((string)($_POST['employee_id'] ?? $_POST['user_id'] ?? ''));
        $orgCode = strtoupper(trim((string)($_POST['org_code'] ?? $_POST['orgId'] ?? '')));

        if ($empId === '' || $orgCode === '') {
            jsonOut(['ok' => false, 'error' => 'Applicant employee ID and organization code are required.'], 400);
        }

        $orgStmt = $pdo->prepare("SELECT TOP 1 org_id, name FROM dbo.librahub_organizations WHERE org_code = :c AND is_active = 1");
        $orgStmt->execute([':c' => $orgCode]);
        $org = $orgStmt->fetch(PDO::FETCH_ASSOC);
        if (!$org) {
            jsonOut(['ok' => false, 'error' => 'Your organization must be approved by an IT Admin before adding or approving members.'], 403);
        }

        $orgId = (int)$org['org_id'];
        if ($role === 'library_admin' && (int)($currentUser['primary_org_id'] ?? 0) !== $orgId) {
            jsonOut(['ok' => false, 'error' => 'You can only approve applicants for your own assigned library.'], 403);
        }

        $uStmt = $pdo->prepare("SELECT TOP 1 user_id, full_name FROM dbo.librahub_users WHERE employee_id = :eid");
        $uStmt->execute([':eid' => $empId]);
        $targetUser = $uStmt->fetch(PDO::FETCH_ASSOC);
        if (!$targetUser) {
            jsonOut(['ok' => false, 'error' => 'Applicant account not found.'], 404);
        }

        $targetUserId = (int)$targetUser['user_id'];

        $pdo->beginTransaction();

        $pdo->prepare("
            UPDATE dbo.librahub_organization_memberships
            SET status = N'active', approved_by_id = :approver, joined_at = SYSDATETIME()
            WHERE user_id = :uid AND org_id = :oid
        ")->execute([
            ':approver' => (int)$currentUser['user_id'],
            ':uid'      => $targetUserId,
            ':oid'      => $orgId,
        ]);

        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'MEMBERSHIP', N'APPROVED_MEMBER', N'librahub_organization_memberships', :tid, :det, :ip)
        ")->execute([
            ':uid' => (int)$currentUser['user_id'],
            ':oid' => $orgId,
            ':tid' => $empId,
            ':det' => "Approved {$targetUser['full_name']} ({$empId}) as an Active Member of {$org['name']}.",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();
        jsonOut(['ok' => true, 'message' => "Approved {$targetUser['full_name']} ({$empId}) for \"{$org['name']}\"."]);
    }

    if ($action === 'send_notification' && $method === 'POST') {
        $role = (string)($currentUser['role'] ?? 'member');
        if (!in_array($role, ['it_admin', 'library_admin'], true)) {
            jsonOut(['ok' => false, 'error' => 'Only IT Admin or Library Admin can send notices.'], 403);
        }

        $noticeType = trim((string)($_POST['notice_type'] ?? $_POST['type'] ?? 'update'));
        if (!in_array($noticeType, ['update', 'maintenance', 'warning', 'takedown'], true)) {
            $noticeType = 'update';
        }

        $scope = trim((string)($_POST['scope'] ?? 'single_user'));
        $allowedScopes = ['all_users', 'all_org_admins', 'single_org_admin', 'org_members', 'single_user'];
        if (!in_array($scope, $allowedScopes, true)) {
            $scope = 'single_user';
        }

        $title   = trim((string)($_POST['title'] ?? ''));
        $message = trim((string)($_POST['message'] ?? ''));
        if ($title === '' || $message === '') {
            jsonOut(['ok' => false, 'error' => 'Notice title and message are required.'], 400);
        }

        $targetOrgId = null;
        $targetOrgCode = trim((string)($_POST['target_org_code'] ?? $_POST['targetOrgId'] ?? ''));
        if ($targetOrgCode !== '') {
            $oStmt = $pdo->prepare("SELECT TOP 1 org_id FROM dbo.librahub_organizations WHERE org_code = :c");
            $oStmt->execute([':c' => $targetOrgCode]);
            $foundOrgId = (int)$oStmt->fetchColumn();
            if ($foundOrgId > 0) {
                $targetOrgId = $foundOrgId;
            }
        } elseif ($role === 'library_admin' && !empty($currentUser['primary_org_id'])) {
            $targetOrgId = (int)$currentUser['primary_org_id'];
        }

        $targetUserId = null;
        $targetEmpId = trim((string)($_POST['target_employee_id'] ?? $_POST['targetUserId'] ?? ''));
        if ($targetEmpId !== '') {
            $uStmt = $pdo->prepare("SELECT TOP 1 user_id FROM dbo.librahub_users WHERE employee_id = :eid AND is_active = 1");
            $uStmt->execute([':eid' => $targetEmpId]);
            $foundUserId = (int)$uStmt->fetchColumn();
            if ($foundUserId <= 0) {
                jsonOut(['ok' => false, 'error' => 'Target recipient account not found.'], 404);
            }
            $targetUserId = $foundUserId;
        }

        if ($scope === 'single_user' && !$targetUserId) {
            jsonOut(['ok' => false, 'error' => 'Please select a target recipient for a single-user notice.'], 400);
        }

        $notifCode = 'NTF-' . random_int(1000, 9999);
        $senderId  = (int)($currentUser['user_id'] ?? 0);

        $pdo->beginTransaction();

        $ins = $pdo->prepare("
            INSERT INTO dbo.librahub_notifications
                (notif_code, sender_id, notice_type, scope, target_org_id, target_user_id, title, message)
            VALUES
                (:code, :sid, :type, :scope, :oid, :tuid, :title, :msg)
        ");
        $ins->execute([
            ':code'  => $notifCode,
            ':sid'   => $senderId,
            ':type'  => $noticeType,
            ':scope' => $scope,
            ':oid'   => $targetOrgId,
            ':tuid'  => $targetUserId,
            ':title' => $title,
            ':msg'   => $message,
        ]);

        $auditOrgId = $targetOrgId ?: (int)($currentUser['primary_org_id'] ?? 1);
        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'NOTICE', N'SENT_NOTICE', N'librahub_notifications', :tid, :det, :ip)
        ")->execute([
            ':uid' => $senderId,
            ':oid' => $auditOrgId ?: 1,
            ':tid' => $notifCode,
            ':det' => "Sent {$noticeType} notice \"{$title}\" (scope: {$scope}).",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();
        jsonOut(['ok' => true, 'notifCode' => $notifCode, 'message' => 'Notice sent.']);
    }

    if ($action === 'update_notification_state' && $method === 'POST') {
        $notifCode   = trim((string)($_POST['notif_code'] ?? $_POST['id'] ?? ''));
        $markRead    = !empty($_POST['mark_read']);
        $markDismiss = !empty($_POST['mark_dismissed']);
        $clearAll    = !empty($_POST['clear_all']);
        $markAllRead = !empty($_POST['mark_all_read']);
        $uid         = (int)($currentUser['user_id'] ?? 0);

        if ($uid <= 0) {
            jsonOut(['ok' => false, 'error' => 'Invalid session user.'], 401);
        }

        if ($clearAll) {
            $pdo->prepare("
                MERGE dbo.librahub_notification_user_state AS target
                USING (SELECT notification_id FROM dbo.librahub_notifications) AS src
                ON target.notification_id = src.notification_id AND target.user_id = :uid
                WHEN MATCHED THEN
                    UPDATE SET is_dismissed = 1, is_read = 1, updated_at = SYSDATETIME()
                WHEN NOT MATCHED THEN
                    INSERT (notification_id, user_id, is_read, is_dismissed, updated_at)
                    VALUES (src.notification_id, :uid, 1, 1, SYSDATETIME());
            ")->execute([':uid' => $uid]);
            jsonOut(['ok' => true]);
        }

        if ($markAllRead) {
            $pdo->prepare("
                MERGE dbo.librahub_notification_user_state AS target
                USING (SELECT notification_id FROM dbo.librahub_notifications) AS src
                ON target.notification_id = src.notification_id AND target.user_id = :uid
                WHEN MATCHED THEN
                    UPDATE SET is_read = 1, updated_at = SYSDATETIME()
                WHEN NOT MATCHED THEN
                    INSERT (notification_id, user_id, is_read, is_dismissed, updated_at)
                    VALUES (src.notification_id, :uid, 1, 0, SYSDATETIME());
            ")->execute([':uid' => $uid]);
            jsonOut(['ok' => true]);
        }

        if ($notifCode === '') {
            jsonOut(['ok' => false, 'error' => 'Notification ID is required.'], 400);
        }

        $nStmt = $pdo->prepare("SELECT TOP 1 notification_id FROM dbo.librahub_notifications WHERE notif_code = :code");
        $nStmt->execute([':code' => $notifCode]);
        $nid = (int)$nStmt->fetchColumn();
        if ($nid <= 0) {
            jsonOut(['ok' => false, 'error' => 'Notification not found.'], 404);
        }

        $rVal = $markRead ? 1 : 0;
        $dVal = $markDismiss ? 1 : 0;

        $pdo->prepare("
            MERGE dbo.librahub_notification_user_state AS target
            USING (SELECT :nid AS notification_id, :uid AS user_id) AS src
            ON target.notification_id = src.notification_id AND target.user_id = src.user_id
            WHEN MATCHED THEN
                UPDATE SET
                    is_read = CASE WHEN :r = 1 THEN 1 ELSE target.is_read END,
                    is_dismissed = CASE WHEN :d = 1 THEN 1 ELSE target.is_dismissed END,
                    updated_at = SYSDATETIME()
            WHEN NOT MATCHED THEN
                INSERT (notification_id, user_id, is_read, is_dismissed, updated_at)
                VALUES (:nid, :uid, :r, :d, SYSDATETIME());
        ")->execute([
            ':nid' => $nid,
            ':uid' => $uid,
            ':r'   => $rVal,
            ':d'   => $dVal,
        ]);

        jsonOut(['ok' => true]);
    }

    if ($action === 'update_profile' && $method === 'POST') {
        $selfUserId = (int)($currentUser['user_id'] ?? 0);
        $selfEmpId  = (string)($currentUser['employee_id'] ?? '');
        $selfOrgId  = (int)($currentUser['primary_org_id'] ?? 0);

        if ($selfUserId <= 0) {
            jsonOut(['ok' => false, 'error' => 'Invalid session user.'], 401);
        }

        $newFullName = trim((string)($_POST['full_name'] ?? $_POST['fullName'] ?? ''));
        $newUsername = trim((string)($_POST['username'] ?? $_POST['new_username'] ?? ''));

        if ($newFullName === '' || $newUsername === '') {
            jsonOut(['ok' => false, 'error' => 'Real Name and Username are required.'], 400);
        }
        if (mb_strlen($newFullName) > 120) {
            jsonOut(['ok' => false, 'error' => 'Real Name must be 120 characters or fewer.'], 400);
        }
        if (!preg_match('/^[A-Za-z0-9._-]{3,40}$/', $newUsername)) {
            jsonOut(['ok' => false, 'error' => 'Username must be 3-40 characters (letters, numbers, dot, underscore, or hyphen).'], 400);
        }

        $chk = $pdo->prepare("
            SELECT TOP 1 user_id
            FROM dbo.librahub_users
            WHERE LOWER(LTRIM(RTRIM(username))) = LOWER(:uname) AND user_id <> :uid
        ");
        $chk->execute([':uname' => $newUsername, ':uid' => $selfUserId]);
        if ($chk->fetchColumn()) {
            jsonOut(['ok' => false, 'error' => 'That username is already taken.'], 409);
        }

        $auditOrgId = $selfOrgId;
        if ($auditOrgId <= 0) {
            $mStmt = $pdo->prepare("SELECT TOP 1 org_id FROM dbo.librahub_organization_memberships WHERE user_id = :uid AND status = N'active' ORDER BY membership_id ASC");
            $mStmt->execute([':uid' => $selfUserId]);
            $auditOrgId = (int)$mStmt->fetchColumn();
        }
        if ($auditOrgId <= 0) {
            $auditOrgId = (int)$pdo->query("SELECT TOP 1 org_id FROM dbo.librahub_organizations WHERE is_active = 1 ORDER BY org_id ASC")->fetchColumn() ?: 1;
        }

        $pdo->beginTransaction();

        $upd = $pdo->prepare("
            UPDATE dbo.librahub_users
            SET full_name = :fname, username = :uname
            WHERE user_id = :uid
        ");
        $upd->execute([
            ':fname' => $newFullName,
            ':uname' => $newUsername,
            ':uid'   => $selfUserId,
        ]);

        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'MEMBERSHIP', N'UPDATED_PROFILE', N'librahub_users', :tid, :det, :ip)
        ")->execute([
            ':uid' => $selfUserId,
            ':oid' => $auditOrgId,
            ':tid' => $selfEmpId,
            ':det' => "User {$selfEmpId} updated profile to Real Name \"{$newFullName}\" and Username \"{$newUsername}\".",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();

        if (isset($_SESSION['user']) && is_array($_SESSION['user'])) {
            $_SESSION['user']['full_name'] = $newFullName;
            $_SESSION['user']['username']  = $newUsername;
        }

        jsonOut([
            'ok'        => true,
            'full_name' => $newFullName,
            'username'  => $newUsername,
            'message'   => 'Profile updated.',
        ]);
    }

    if ($action === 'update_own_username' && $method === 'POST') {
        $selfUserId = (int)($currentUser['user_id'] ?? 0);
        $selfEmpId  = (string)($currentUser['employee_id'] ?? '');
        $selfOrgId  = (int)($currentUser['primary_org_id'] ?? 1);

        if ($selfUserId <= 0) {
            jsonOut(['ok' => false, 'error' => 'Invalid session user.'], 401);
        }

        $newUsername = trim((string)($_POST['username'] ?? $_POST['new_username'] ?? ''));
        if ($newUsername === '' || !preg_match('/^[A-Za-z0-9._-]{3,40}$/', $newUsername)) {
            jsonOut(['ok' => false, 'error' => 'Username must be 3-40 characters (letters, numbers, dot, underscore, or hyphen).'], 400);
        }

        $chk = $pdo->prepare("
            SELECT TOP 1 user_id
            FROM dbo.librahub_users
            WHERE LOWER(LTRIM(RTRIM(username))) = LOWER(:uname) AND user_id <> :uid
        ");
        $chk->execute([':uname' => $newUsername, ':uid' => $selfUserId]);
        if ($chk->fetchColumn()) {
            jsonOut(['ok' => false, 'error' => 'That username is already taken.'], 409);
        }

        $pdo->beginTransaction();

        $upd = $pdo->prepare("
            UPDATE dbo.librahub_users
            SET username = :uname
            WHERE user_id = :uid
        ");
        $upd->execute([':uname' => $newUsername, ':uid' => $selfUserId]);

        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'MEMBERSHIP', N'UPDATED_OWN_USERNAME', N'librahub_users', :tid, :det, :ip)
        ")->execute([
            ':uid' => $selfUserId,
            ':oid' => $selfOrgId > 0 ? $selfOrgId : 1,
            ':tid' => $selfEmpId,
            ':det' => "User {$selfEmpId} updated their username to \"{$newUsername}\".",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();

        if (isset($_SESSION['user']) && is_array($_SESSION['user'])) {
            $_SESSION['user']['username'] = $newUsername;
        }

        jsonOut(['ok' => true, 'username' => $newUsername, 'message' => 'Username updated.']);
    }

    if ($action === 'adjust_book_copies' && $method === 'POST') {
        $role = (string)($currentUser['role'] ?? 'member');
        if (!in_array($role, ['it_admin', 'library_admin'], true)) {
            jsonOut(['ok' => false, 'error' => 'Only IT Admin or Library Admin can adjust book copies.'], 403);
        }

        $bookCode   = trim((string)($_POST['bookCode'] ?? $_POST['book_code'] ?? ''));
        $adjustType = strtoupper(trim((string)($_POST['adjustType'] ?? $_POST['adjust_type'] ?? '')));
        $amount     = max(1, (int)($_POST['amount'] ?? 0));

        if ($bookCode === '' || !in_array($adjustType, ['ADD', 'REMOVE'], true)) {
            jsonOut(['ok' => false, 'error' => 'Invalid book code or adjustment type.'], 400);
        }

        $bStmt = $pdo->prepare("
            SELECT TOP 1 book_id, org_id, book_code, title
            FROM dbo.librahub_books
            WHERE book_code = :code AND is_archived = 0
        ");
        $bStmt->execute([':code' => $bookCode]);
        $book = $bStmt->fetch(PDO::FETCH_ASSOC);

        if (!$book) {
            jsonOut(['ok' => false, 'error' => 'Book not found in database.'], 404);
        }

        $bookId = (int)$book['book_id'];
        $orgId  = (int)$book['org_id'];

        if ($role === 'library_admin' && (int)($currentUser['primary_org_id'] ?? 0) !== $orgId) {
            jsonOut(['ok' => false, 'error' => 'You can only adjust copies for books in your assigned library.'], 403);
        }

        $pdo->beginTransaction();

        if ($adjustType === 'ADD') {
            $prefix = $book['book_code'] . '-CP';
            $maxStmt = $pdo->prepare("
                SELECT asset_code
                FROM dbo.librahub_book_copies
                WHERE book_id = :bid AND asset_code LIKE :likePrefix
            ");
            $maxStmt->execute([
                ':bid'        => $bookId,
                ':likePrefix' => $prefix . '%',
            ]);
            $nextNum = 0;
            $prefixLen = strlen($prefix);
            foreach ($maxStmt->fetchAll(PDO::FETCH_COLUMN) as $code) {
                $num = (int)substr((string)$code, $prefixLen);
                if ($num > $nextNum) {
                    $nextNum = $num;
                }
            }

            $insCopy = $pdo->prepare("
                INSERT INTO dbo.librahub_book_copies (book_id, asset_code, status, [condition])
                VALUES (:bid, :asset, N'available', N'good')
            ");
            for ($i = 1; $i <= $amount; $i++) {
                $nextNum++;
                $insCopy->execute([
                    ':bid'   => $bookId,
                    ':asset' => sprintf('%s-CP%02d', $book['book_code'], $nextNum),
                ]);
            }

            $actualCount = $amount;
            $auditAction = 'ADDED_COPIES';
        } else {
            $availStmt = $pdo->prepare("
                SELECT copy_id
                FROM dbo.librahub_book_copies
                WHERE book_id = :bid AND status = N'available'
                ORDER BY copy_id DESC
            ");
            $availStmt->execute([':bid' => $bookId]);
            $allAvailIds = array_map('intval', $availStmt->fetchAll(PDO::FETCH_COLUMN));
            $copyIds = array_slice($allAvailIds, 0, $amount);

            if (empty($copyIds)) {
                $pdo->rollBack();
                jsonOut(['ok' => false, 'error' => 'No available shelf copies can be removed.'], 400);
            }

            $placeholders = implode(',', array_fill(0, count($copyIds), '?'));
            $delStmt = $pdo->prepare("DELETE FROM dbo.librahub_book_copies WHERE copy_id IN ($placeholders)");
            $delStmt->execute($copyIds);

            $actualCount = count($copyIds);
            $auditAction = 'REMOVED_COPIES';
        }

        $totStmt = $pdo->prepare("
            SELECT COUNT(*) FROM dbo.librahub_book_copies
            WHERE book_id = :bid AND status IN (N'available', N'borrowed', N'reserved')
        ");
        $totStmt->execute([':bid' => $bookId]);
        $newTotal = (int)$totStmt->fetchColumn();

        $verb = $adjustType === 'ADD' ? 'Added' : 'Removed';
        $prep = $adjustType === 'ADD' ? 'to' : 'from';
        $noun = $actualCount === 1 ? 'copy' : 'copies';

        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'BOOK', :act, N'librahub_book_copies', :tid, :det, :ip)
        ")->execute([
            ':uid' => (int)$currentUser['user_id'],
            ':oid' => $orgId,
            ':act' => $auditAction,
            ':tid' => $book['book_code'],
            ':det' => "{$verb} {$actualCount} {$noun} {$prep} \"{$book['title']}\" (New total: {$newTotal}).",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();
        jsonOut([
            'ok'       => true,
            'actual'   => $actualCount,
            'newTotal' => $newTotal,
            'message'  => "{$verb} {$actualCount} {$noun} {$prep} \"{$book['title']}\"."
        ]);
    }

    if ($action === 'delete_book' && $method === 'POST') {
        $role = (string)($currentUser['role'] ?? 'member');
        if (!in_array($role, ['it_admin', 'library_admin'], true)) {
            jsonOut(['ok' => false, 'error' => 'Only IT Admin or Library Admin can delete books.'], 403);
        }

        $bookCode = trim((string)($_POST['bookCode'] ?? $_POST['book_code'] ?? ''));
        if ($bookCode === '') {
            jsonOut(['ok' => false, 'error' => 'Book code is required.'], 400);
        }

        $bStmt = $pdo->prepare("
            SELECT TOP 1 book_id, org_id, book_code, title
            FROM dbo.librahub_books
            WHERE book_code = :code AND is_archived = 0
        ");
        $bStmt->execute([':code' => $bookCode]);
        $book = $bStmt->fetch(PDO::FETCH_ASSOC);

        if (!$book) {
            jsonOut(['ok' => false, 'error' => 'Book not found.'], 404);
        }

        $bookId = (int)$book['book_id'];
        $orgId  = (int)$book['org_id'];

        if ($role === 'library_admin' && (int)($currentUser['primary_org_id'] ?? 0) !== $orgId) {
            jsonOut(['ok' => false, 'error' => 'You can only delete books in your assigned library.'], 403);
        }

        $chkLoans = $pdo->prepare("
            SELECT COUNT(*)
            FROM dbo.librahub_borrow_records br
            INNER JOIN dbo.librahub_book_copies bc ON bc.copy_id = br.copy_id
            WHERE bc.book_id = :bid AND br.status IN (N'active', N'overdue')
        ");
        $chkLoans->execute([':bid' => $bookId]);
        if ((int)$chkLoans->fetchColumn() > 0) {
            jsonOut(['ok' => false, 'error' => 'Cannot delete book while copies are still checked out.'], 409);
        }

        $pdo->beginTransaction();

        $pdo->prepare("DELETE FROM dbo.librahub_reservations WHERE book_id = :bid AND status IN (N'pending', N'approved')")
            ->execute([':bid' => $bookId]);

        $pdo->prepare("DELETE FROM dbo.librahub_book_copies WHERE book_id = :bid AND status = N'available'")
            ->execute([':bid' => $bookId]);

        $pdo->prepare("UPDATE dbo.librahub_books SET is_archived = 1 WHERE book_id = :bid")
            ->execute([':bid' => $bookId]);

        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'BOOK', N'DELETED_BOOK', N'librahub_books', :tid, :det, :ip)
        ")->execute([
            ':uid' => (int)$currentUser['user_id'],
            ':oid' => $orgId,
            ':tid' => $book['book_code'],
            ':det' => "Deleted book entry \"{$book['title']}\" ({$book['book_code']}).",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();
        jsonOut(['ok' => true, 'message' => "Deleted \"{$book['title']}\"."]);
    }

    if ($action === 'reserve_book' && $method === 'POST') {
        $bookCode       = trim((string)($_POST['bookCode'] ?? $_POST['book_code'] ?? ''));
        $pickupDate     = trim((string)($_POST['pickupDate'] ?? $_POST['pickup_date'] ?? ''));
        $qty            = max(1, (int)($_POST['qty'] ?? 1));
        $targetUserCode = trim((string)($_POST['targetUserCode'] ?? ''));

        if ($bookCode === '') {
            jsonOut(['ok' => false, 'error' => 'Book code is required.'], 400);
        }

        $bStmt = $pdo->prepare("
            SELECT TOP 1 book_id, org_id, book_code, title
            FROM dbo.librahub_books
            WHERE book_code = :code AND is_archived = 0
        ");
        $bStmt->execute([':code' => $bookCode]);
        $book = $bStmt->fetch(PDO::FETCH_ASSOC);
        if (!$book) {
            jsonOut(['ok' => false, 'error' => 'Book not found.'], 404);
        }

        $bookId = (int)$book['book_id'];
        $orgId  = (int)$book['org_id'];
        $role   = (string)($currentUser['role'] ?? 'member');

        $reserverId   = (int)$currentUser['user_id'];
        $reserverName = (string)$currentUser['full_name'];

        if ($targetUserCode !== '' && in_array($role, ['it_admin', 'library_admin'], true)) {
            $uStmt = $pdo->prepare("SELECT TOP 1 user_id, full_name FROM dbo.librahub_users WHERE employee_id = :eid AND is_active = 1");
            $uStmt->execute([':eid' => $targetUserCode]);
            $uRow = $uStmt->fetch(PDO::FETCH_ASSOC);
            if (!$uRow) {
                jsonOut(['ok' => false, 'error' => 'Target user account not found.'], 404);
            }
            $reserverId   = (int)$uRow['user_id'];
            $reserverName = (string)$uRow['full_name'];
        }

        $dupStmt = $pdo->prepare("
            SELECT COUNT(*) FROM dbo.librahub_reservations
            WHERE book_id = :bid AND user_id = :uid AND status IN (N'pending', N'approved')
        ");
        $dupStmt->execute([':bid' => $bookId, ':uid' => $reserverId]);
        if ((int)$dupStmt->fetchColumn() > 0) {
            jsonOut(['ok' => false, 'error' => 'There is already an active reservation for this book on that account.'], 409);
        }

        $cleanPickup = preg_match('/^\d{4}-\d{2}-\d{2}$/', $pickupDate)
            ? $pickupDate
            : date('Y-m-d', strtotime('+3 days'));

        $pdo->beginTransaction();

        $insRes = $pdo->prepare("
            INSERT INTO dbo.librahub_reservations (book_id, user_id, quantity, reserved_at, pickup_date, status)
            VALUES (:bid, :uid, :qty, SYSDATETIME(), :pdate, N'pending')
        ");
        $insRes->execute([
            ':bid'   => $bookId,
            ':uid'   => $reserverId,
            ':qty'   => $qty,
            ':pdate' => $cleanPickup,
        ]);
        $newResId = (int)$pdo->lastInsertId();
        $resCode  = 'RS-' . $newResId;

        $adminLookup = $pdo->prepare("
            SELECT TOP 1 o.lib_admin_id
            FROM dbo.librahub_organizations o
            INNER JOIN dbo.librahub_users u ON u.user_id = o.lib_admin_id
            WHERE o.org_id = :oid AND u.is_active = 1
        ");
        $adminLookup->execute([':oid' => $orgId]);
        $targetAdminUserId = (int)$adminLookup->fetchColumn();

        if ($targetAdminUserId > 0) {
            $notifCode  = 'NTF-' . random_int(1000, 9999);
            $notifTitle = "New Book Reservation Request: {$book['title']}";
            $notifBody  = "{$reserverName} requested to reserve {$qty} " . ($qty === 1 ? 'copy' : 'copies') . " of \"{$book['title']}\" ({$book['book_code']}) for pickup on {$cleanPickup}.";

            $pdo->prepare("
                INSERT INTO dbo.librahub_notifications (notif_code, sender_id, notice_type, scope, target_org_id, target_user_id, title, message)
                VALUES (:code, :sid, N'update', N'single_user', :oid, :tuid, :title, :msg)
            ")->execute([
                ':code'  => $notifCode,
                ':sid'   => (int)$currentUser['user_id'],
                ':oid'   => $orgId,
                ':tuid'  => $targetAdminUserId,
                ':title' => $notifTitle,
                ':msg'   => $notifBody,
            ]);
        }

        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'RESERVATION', N'REQUESTED_RESERVATION', N'librahub_reservations', :tid, :det, :ip)
        ")->execute([
            ':uid' => (int)$currentUser['user_id'],
            ':oid' => $orgId,
            ':tid' => "{$resCode} / {$book['book_code']}",
            ':det' => $notifBody,
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();
        jsonOut([
            'ok'      => true,
            'resId'   => $resCode,
            'message' => "Reservation submitted for \"{$book['title']}\". The Library Admin has been notified."
        ]);
    }

    if ($action === 'issue_borrow' && $method === 'POST') {
        $role = (string)($currentUser['role'] ?? 'member');
        if (!in_array($role, ['it_admin', 'library_admin'], true)) {
            jsonOut(['ok' => false, 'error' => 'In-person borrowing can only be issued by a Library Admin.'], 403);
        }

        $bookCode       = trim((string)($_POST['bookCode'] ?? $_POST['book_code'] ?? ''));
        $targetUserCode = trim((string)($_POST['targetUserCode'] ?? ''));
        $qty            = max(1, (int)($_POST['qty'] ?? 1));
        $dueDate        = trim((string)($_POST['dueDate'] ?? $_POST['due_date'] ?? ''));

        if ($bookCode === '' || $targetUserCode === '' || $dueDate === '') {
            jsonOut(['ok' => false, 'error' => 'Book, borrower, and due date are required.'], 400);
        }

        $bStmt = $pdo->prepare("
            SELECT TOP 1 book_id, org_id, book_code, title
            FROM dbo.librahub_books
            WHERE book_code = :code AND is_archived = 0
        ");
        $bStmt->execute([':code' => $bookCode]);
        $book = $bStmt->fetch(PDO::FETCH_ASSOC);
        if (!$book) {
            jsonOut(['ok' => false, 'error' => 'Book not found.'], 404);
        }

        $bookId = (int)$book['book_id'];
        $orgId  = (int)$book['org_id'];

        $uStmt = $pdo->prepare("SELECT TOP 1 user_id, full_name FROM dbo.librahub_users WHERE employee_id = :eid AND is_active = 1");
        $uStmt->execute([':eid' => $targetUserCode]);
        $borrower = $uStmt->fetch(PDO::FETCH_ASSOC);
        if (!$borrower) {
            jsonOut(['ok' => false, 'error' => 'Borrower account not found.'], 404);
        }

        $availStmt = $pdo->prepare("
            SELECT copy_id, asset_code
            FROM dbo.librahub_book_copies
            WHERE book_id = :bid AND status = N'available'
            ORDER BY copy_id ASC
        ");
        $availStmt->execute([':bid' => $bookId]);
        $availCopies = $availStmt->fetchAll(PDO::FETCH_ASSOC);

        if (count($availCopies) < $qty) {
            jsonOut(['ok' => false, 'error' => 'Only ' . count($availCopies) . ' available copies on shelf.'], 409);
        }

        $selectedCopies = array_slice($availCopies, 0, $qty);
        $cleanDue = preg_match('/^\d{4}-\d{2}-\d{2}$/', $dueDate)
            ? ($dueDate . ' 17:00:00')
            : date('Y-m-d 17:00:00', strtotime('+7 days'));
        $refCode = 'LN-' . random_int(1000, 99999);

        $pdo->beginTransaction();

        $insTx = $pdo->prepare("
            INSERT INTO dbo.librahub_borrow_transactions (reference_code, borrower_id, issued_by_id, quantity, borrowed_at, due_date)
            VALUES (:ref, :buid, :iuid, :qty, SYSDATETIME(), :due)
        ");
        $insTx->execute([
            ':ref'  => $refCode,
            ':buid' => (int)$borrower['user_id'],
            ':iuid' => (int)$currentUser['user_id'],
            ':qty'  => $qty,
            ':due'  => $cleanDue,
        ]);
        $txId = (int)$pdo->lastInsertId();

        $updCopy = $pdo->prepare("UPDATE dbo.librahub_book_copies SET status = N'borrowed' WHERE copy_id = :cid");
        $insRec  = $pdo->prepare("
            INSERT INTO dbo.librahub_borrow_records (transaction_id, copy_id, status)
            VALUES (:txid, :cid, N'active')
        ");

        foreach ($selectedCopies as $cp) {
            $updCopy->execute([':cid' => (int)$cp['copy_id']]);
            $insRec->execute([
                ':txid' => $txId,
                ':cid'  => (int)$cp['copy_id'],
            ]);
        }

        $notifCode = 'NTF-' . random_int(1000, 9999);
        $pdo->prepare("
            INSERT INTO dbo.librahub_notifications (notif_code, sender_id, notice_type, scope, target_org_id, target_user_id, title, message)
            VALUES (:code, :sid, N'update', N'single_user', :oid, :tuid, :title, :msg)
        ")->execute([
            ':code'  => $notifCode,
            ':sid'   => (int)$currentUser['user_id'],
            ':oid'   => $orgId,
            ':tuid'  => (int)$borrower['user_id'],
            ':title' => "Book Issued: {$book['title']}",
            ':msg'   => "{$qty} " . ($qty === 1 ? 'copy' : 'copies') . " of \"{$book['title']}\" issued in-person ({$refCode}). Due on {$dueDate}.",
        ]);

        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'LOAN', N'ISSUED_COPY', N'librahub_borrow_transactions', :tid, :det, :ip)
        ")->execute([
            ':uid' => (int)$currentUser['user_id'],
            ':oid' => $orgId,
            ':tid' => "{$refCode} / {$book['book_code']}",
            ':det' => "Issued {$qty} " . ($qty === 1 ? 'copy' : 'copies') . " of \"{$book['title']}\" to {$borrower['full_name']} (Due: {$dueDate}).",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();
        jsonOut([
            'ok'      => true,
            'loanId'  => $refCode,
            'message' => "Issued {$qty} " . ($qty === 1 ? 'copy' : 'copies') . " of \"{$book['title']}\" to {$borrower['full_name']}."
        ]);
    }

    if ($action === 'return_borrow' && $method === 'POST') {
        $role = (string)($currentUser['role'] ?? 'member');
        if (!in_array($role, ['it_admin', 'library_admin'], true)) {
            jsonOut(['ok' => false, 'error' => 'Only Library Admin or IT Admin can mark copies as returned.'], 403);
        }

        $borrowCode = trim((string)($_POST['borrowCode'] ?? ''));
        if ($borrowCode === '') {
            jsonOut(['ok' => false, 'error' => 'Loan reference code is required.'], 400);
        }

        $lStmt = $pdo->prepare("
            SELECT bt.transaction_id, br.borrow_id, br.copy_id, b.org_id, b.book_code, b.title, u.full_name AS borrower_name
            FROM dbo.librahub_borrow_transactions bt
            INNER JOIN dbo.librahub_borrow_records br ON br.transaction_id = bt.transaction_id
            INNER JOIN dbo.librahub_book_copies bc ON bc.copy_id = br.copy_id
            INNER JOIN dbo.librahub_books b ON b.book_id = bc.book_id
            INNER JOIN dbo.librahub_users u ON u.user_id = bt.borrower_id
            WHERE bt.reference_code = :ref AND br.status IN (N'active', N'overdue')
        ");
        $lStmt->execute([':ref' => $borrowCode]);
        $rows = $lStmt->fetchAll(PDO::FETCH_ASSOC);
        if (empty($rows)) {
            jsonOut(['ok' => false, 'error' => 'Active borrow record not found.'], 404);
        }

        $pdo->beginTransaction();

        $updRec  = $pdo->prepare("UPDATE dbo.librahub_borrow_records SET status = N'returned', returned_at = SYSDATETIME() WHERE borrow_id = :bid");
        $updCopy = $pdo->prepare("UPDATE dbo.librahub_book_copies SET status = N'available' WHERE copy_id = :cid");
        foreach ($rows as $r) {
            $updRec->execute([':bid' => (int)$r['borrow_id']]);
            $updCopy->execute([':cid' => (int)$r['copy_id']]);
        }

        $first = $rows[0];
        $cnt   = count($rows);
        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'LOAN', N'RETURNED_COPY', N'librahub_borrow_transactions', :tid, :det, :ip)
        ")->execute([
            ':uid' => (int)$currentUser['user_id'],
            ':oid' => (int)$first['org_id'],
            ':tid' => "{$borrowCode} / {$first['book_code']}",
            ':det' => "Marked {$cnt} " . ($cnt === 1 ? 'copy' : 'copies') . " of \"{$first['title']}\" returned from {$first['borrower_name']}.",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();
        jsonOut(['ok' => true, 'message' => "Returned \"{$first['title']}\" from {$first['borrower_name']}."]);
    }

    if ($action === 'approve_reservation' && $method === 'POST') {
        $role = (string)($currentUser['role'] ?? 'member');
        if (!in_array($role, ['it_admin', 'library_admin'], true)) {
            jsonOut(['ok' => false, 'error' => 'Only Library Admin or IT Admin can approve reservations.'], 403);
        }

        $resCode = trim((string)($_POST['resCode'] ?? ''));
        $resId   = (int)preg_replace('/\D+/', '', $resCode);
        if ($resId <= 0) {
            jsonOut(['ok' => false, 'error' => 'Reservation ID is required.'], 400);
        }

        $rStmt = $pdo->prepare("
            SELECT TOP 1 r.reservation_id, r.book_id, r.user_id, r.quantity, r.pickup_date, b.org_id, b.book_code, b.title, u.full_name AS user_name
            FROM dbo.librahub_reservations r
            INNER JOIN dbo.librahub_books b ON b.book_id = r.book_id
            INNER JOIN dbo.librahub_users u ON u.user_id = r.user_id
            WHERE r.reservation_id = :rid AND r.status = N'pending'
        ");
        $rStmt->execute([':rid' => $resId]);
        $resv = $rStmt->fetch(PDO::FETCH_ASSOC);
        if (!$resv) {
            jsonOut(['ok' => false, 'error' => 'Pending reservation not found.'], 404);
        }

        $qty = max(1, (int)$resv['quantity']);
        $cpStmt = $pdo->prepare("
            SELECT copy_id
            FROM dbo.librahub_book_copies
            WHERE book_id = :bid AND status = N'available'
            ORDER BY copy_id ASC
        ");
        $cpStmt->execute([':bid' => (int)$resv['book_id']]);
        $availIds = array_map('intval', $cpStmt->fetchAll(PDO::FETCH_COLUMN));

        if (count($availIds) < $qty) {
            jsonOut(['ok' => false, 'error' => 'Only ' . count($availIds) . ' available shelf copies left to approve this reservation.'], 409);
        }

        $lockIds = array_slice($availIds, 0, $qty);
        $pdo->beginTransaction();

        $placeholders = implode(',', array_fill(0, count($lockIds), '?'));
        $pdo->prepare("UPDATE dbo.librahub_book_copies SET status = N'reserved' WHERE copy_id IN ($placeholders)")
            ->execute($lockIds);

        $pdo->prepare("UPDATE dbo.librahub_reservations SET status = N'approved', decline_reason = NULL WHERE reservation_id = :rid")
            ->execute([':rid' => $resId]);

        $pickupStr = !empty($resv['pickup_date']) ? substr((string)$resv['pickup_date'], 0, 10) : '';
        $notifCode = 'NTF-' . random_int(1000, 9999);
        $pdo->prepare("
            INSERT INTO dbo.librahub_notifications (notif_code, sender_id, notice_type, scope, target_org_id, target_user_id, title, message)
            VALUES (:code, :sid, N'update', N'single_user', :oid, :tuid, :title, :msg)
        ")->execute([
            ':code'  => $notifCode,
            ':sid'   => (int)$currentUser['user_id'],
            ':oid'   => (int)$resv['org_id'],
            ':tuid'  => (int)$resv['user_id'],
            ':title' => "Reservation Approved: {$resv['title']}",
            ':msg'   => "Your reservation (RS-{$resId}) for {$qty} " . ($qty === 1 ? 'copy' : 'copies') . " of \"{$resv['title']}\" was approved for pickup on {$pickupStr}.",
        ]);

        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'RESERVATION', N'APPROVED_RESERVATION', N'librahub_reservations', :tid, :det, :ip)
        ")->execute([
            ':uid' => (int)$currentUser['user_id'],
            ':oid' => (int)$resv['org_id'],
            ':tid' => "RS-{$resId} / {$resv['book_code']}",
            ':det' => "Approved reservation RS-{$resId} ({$qty} " . ($qty === 1 ? 'copy' : 'copies') . ") for {$resv['user_name']} on \"{$resv['title']}\".",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();
        jsonOut(['ok' => true, 'message' => "Approved reservation for {$resv['user_name']} ({$qty} " . ($qty === 1 ? 'copy' : 'copies') . " held)."]);
    }

    if ($action === 'convert_reservation_to_borrow' && $method === 'POST') {
        $role = (string)($currentUser['role'] ?? 'member');
        if (!in_array($role, ['it_admin', 'library_admin'], true)) {
            jsonOut(['ok' => false, 'error' => 'Only Library Admin or IT Admin can switch a reservation to borrowed.'], 403);
        }

        $resCode = trim((string)($_POST['resCode'] ?? ''));
        $resId   = (int)preg_replace('/\D+/', '', $resCode);
        $dueDate = trim((string)($_POST['dueDate'] ?? ''));

        if ($resId <= 0) {
            jsonOut(['ok' => false, 'error' => 'Reservation ID is required.'], 400);
        }

        $rStmt = $pdo->prepare("
            SELECT TOP 1 r.reservation_id, r.book_id, r.user_id, r.quantity, r.status, b.org_id, b.book_code, b.title, u.full_name AS user_name
            FROM dbo.librahub_reservations r
            INNER JOIN dbo.librahub_books b ON b.book_id = r.book_id
            INNER JOIN dbo.librahub_users u ON u.user_id = r.user_id
            WHERE r.reservation_id = :rid AND r.status = N'approved'
        ");
        $rStmt->execute([':rid' => $resId]);
        $resv = $rStmt->fetch(PDO::FETCH_ASSOC);
        if (!$resv) {
            jsonOut(['ok' => false, 'error' => 'Approved reservation not found.'], 404);
        }

        $qty = max(1, (int)$resv['quantity']);
        $bookId = (int)$resv['book_id'];
        $orgId  = (int)$resv['org_id'];

        // Prefer reserved copies first, fall back to available copies if needed
        $cpStmt = $pdo->prepare("
            SELECT copy_id
            FROM dbo.librahub_book_copies
            WHERE book_id = :bid AND status IN (N'reserved', N'available')
            ORDER BY CASE WHEN status = N'reserved' THEN 0 ELSE 1 END, copy_id ASC
        ");
        $cpStmt->execute([':bid' => $bookId]);
        $candidateIds = array_map('intval', $cpStmt->fetchAll(PDO::FETCH_COLUMN));

        if (count($candidateIds) < $qty) {
            jsonOut(['ok' => false, 'error' => 'Not enough copies available to fulfill this reservation.'], 409);
        }

        $selectedIds = array_slice($candidateIds, 0, $qty);
        $cleanDue = preg_match('/^\d{4}-\d{2}-\d{2}$/', $dueDate)
            ? ($dueDate . ' 17:00:00')
            : date('Y-m-d 17:00:00', strtotime('+7 days'));
        $dueLabel = substr($cleanDue, 0, 10);
        $refCode  = 'LN-' . random_int(1000, 99999);

        $pdo->beginTransaction();

        $insTx = $pdo->prepare("
            INSERT INTO dbo.librahub_borrow_transactions (reference_code, borrower_id, issued_by_id, quantity, borrowed_at, due_date)
            VALUES (:ref, :buid, :iuid, :qty, SYSDATETIME(), :due)
        ");
        $insTx->execute([
            ':ref'  => $refCode,
            ':buid' => (int)$resv['user_id'],
            ':iuid' => (int)$currentUser['user_id'],
            ':qty'  => $qty,
            ':due'  => $cleanDue,
        ]);
        $txId = (int)$pdo->lastInsertId();

        $updCopy = $pdo->prepare("UPDATE dbo.librahub_book_copies SET status = N'borrowed' WHERE copy_id = :cid");
        $insRec  = $pdo->prepare("
            INSERT INTO dbo.librahub_borrow_records (transaction_id, copy_id, status)
            VALUES (:txid, :cid, N'active')
        ");

        foreach ($selectedIds as $cid) {
            $updCopy->execute([':cid' => $cid]);
            $insRec->execute([':txid' => $txId, ':cid' => $cid]);
        }

        $pdo->prepare("UPDATE dbo.librahub_reservations SET status = N'fulfilled' WHERE reservation_id = :rid")
            ->execute([':rid' => $resId]);

        $notifCode = 'NTF-' . random_int(1000, 9999);
        $pdo->prepare("
            INSERT INTO dbo.librahub_notifications (notif_code, sender_id, notice_type, scope, target_org_id, target_user_id, title, message)
            VALUES (:code, :sid, N'update', N'single_user', :oid, :tuid, :title, :msg)
        ")->execute([
            ':code'  => $notifCode,
            ':sid'   => (int)$currentUser['user_id'],
            ':oid'   => $orgId,
            ':tuid'  => (int)$resv['user_id'],
            ':title' => "Reservation Picked Up & Borrowed: {$resv['title']}",
            ':msg'   => "Your approved reservation (RS-{$resId}) for {$qty} " . ($qty === 1 ? 'copy' : 'copies') . " of \"{$resv['title']}\" is now active under Borrowed ({$refCode}). Due on {$dueLabel}.",
        ]);

        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'LOAN', N'ISSUED_COPY', N'librahub_borrow_transactions', :tid, :det, :ip)
        ")->execute([
            ':uid' => (int)$resv['user_id'],
            ':oid' => $orgId,
            ':tid' => "{$refCode} / {$resv['book_code']}",
            ':det' => "Borrowed {$qty} " . ($qty === 1 ? 'copy' : 'copies') . " of \"{$resv['title']}\" from approved reservation RS-{$resId} (Issued by {$currentUser['full_name']}, Due: {$dueLabel}).",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();
        jsonOut([
            'ok'      => true,
            'loanId'  => $refCode,
            'message' => "Switched {$resv['user_name']}'s reservation to Borrowed (Due: {$dueLabel})."
        ]);
    }

    if ($action === 'decline_reservation' && $method === 'POST') {
        $role = (string)($currentUser['role'] ?? 'member');
        if (!in_array($role, ['it_admin', 'library_admin'], true)) {
            jsonOut(['ok' => false, 'error' => 'Only Library Admin or IT Admin can decline reservations.'], 403);
        }

        $resCode = trim((string)($_POST['resCode'] ?? ''));
        $resId   = (int)preg_replace('/\D+/', '', $resCode);
        $reason  = trim((string)($_POST['reason'] ?? 'Request declined by Library Admin.'));

        $rStmt = $pdo->prepare("
            SELECT TOP 1 r.reservation_id, r.user_id, b.org_id, b.book_code, b.title, u.full_name AS user_name
            FROM dbo.librahub_reservations r
            INNER JOIN dbo.librahub_books b ON b.book_id = r.book_id
            INNER JOIN dbo.librahub_users u ON u.user_id = r.user_id
            WHERE r.reservation_id = :rid AND r.status = N'pending'
        ");
        $rStmt->execute([':rid' => $resId]);
        $resv = $rStmt->fetch(PDO::FETCH_ASSOC);
        if (!$resv) {
            jsonOut(['ok' => false, 'error' => 'Pending reservation not found.'], 404);
        }

        $pdo->beginTransaction();

        $pdo->prepare("UPDATE dbo.librahub_reservations SET status = N'declined', decline_reason = :reason WHERE reservation_id = :rid")
            ->execute([':reason' => $reason, ':rid' => $resId]);

        $notifCode = 'NTF-' . random_int(1000, 9999);
        $pdo->prepare("
            INSERT INTO dbo.librahub_notifications (notif_code, sender_id, notice_type, scope, target_org_id, target_user_id, title, message)
            VALUES (:code, :sid, N'warning', N'single_user', :oid, :tuid, :title, :msg)
        ")->execute([
            ':code'  => $notifCode,
            ':sid'   => (int)$currentUser['user_id'],
            ':oid'   => (int)$resv['org_id'],
            ':tuid'  => (int)$resv['user_id'],
            ':title' => "Reservation Declined: {$resv['title']}",
            ':msg'   => "Your reservation (RS-{$resId}) for \"{$resv['title']}\" was declined. Reason: {$reason}",
        ]);

        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'RESERVATION', N'DECLINED_RESERVATION', N'librahub_reservations', :tid, :det, :ip)
        ")->execute([
            ':uid' => (int)$currentUser['user_id'],
            ':oid' => (int)$resv['org_id'],
            ':tid' => "RS-{$resId} / {$resv['book_code']}",
            ':det' => "Declined reservation RS-{$resId} for {$resv['user_name']}: {$reason}",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();
        jsonOut(['ok' => true, 'message' => "Declined reservation for {$resv['user_name']}."]);
    }

    if ($action === 'cancel_reservation' && $method === 'POST') {
        $resCode = trim((string)($_POST['resCode'] ?? ''));
        $resId   = (int)preg_replace('/\D+/', '', $resCode);
        if ($resId <= 0) {
            jsonOut(['ok' => false, 'error' => 'Reservation ID is required.'], 400);
        }

        $rStmt = $pdo->prepare("
            SELECT TOP 1 r.reservation_id, r.book_id, r.user_id, r.quantity, r.status, b.org_id, b.book_code, b.title, u.full_name AS user_name
            FROM dbo.librahub_reservations r
            INNER JOIN dbo.librahub_books b ON b.book_id = r.book_id
            INNER JOIN dbo.librahub_users u ON u.user_id = r.user_id
            WHERE r.reservation_id = :rid AND r.status IN (N'pending', N'approved')
        ");
        $rStmt->execute([':rid' => $resId]);
        $resv = $rStmt->fetch(PDO::FETCH_ASSOC);
        if (!$resv) {
            jsonOut(['ok' => false, 'error' => 'Active reservation not found.'], 404);
        }

        $role    = (string)($currentUser['role'] ?? 'member');
        $isAdmin = in_array($role, ['it_admin', 'library_admin'], true);
        if (!$isAdmin && (int)$resv['user_id'] !== (int)$currentUser['user_id']) {
            jsonOut(['ok' => false, 'error' => 'You can only cancel your own reservations.'], 403);
        }

        $wasApproved = (strtolower((string)$resv['status']) === 'approved');
        $qty = max(1, (int)$resv['quantity']);

        $pdo->beginTransaction();

        $pdo->prepare("UPDATE dbo.librahub_reservations SET status = N'cancelled' WHERE reservation_id = :rid")
            ->execute([':rid' => $resId]);

        if ($wasApproved) {
            // Release held reserved copies back to available
            $relStmt = $pdo->prepare("
                SELECT TOP ($qty) copy_id
                FROM dbo.librahub_book_copies
                WHERE book_id = :bid AND status = N'reserved'
                ORDER BY copy_id DESC
            ");
            $relStmt->execute([':bid' => (int)$resv['book_id']]);
            $relIds = array_map('intval', $relStmt->fetchAll(PDO::FETCH_COLUMN));
            if (!empty($relIds)) {
                $placeholders = implode(',', array_fill(0, count($relIds), '?'));
                $pdo->prepare("UPDATE dbo.librahub_book_copies SET status = N'available' WHERE copy_id IN ($placeholders)")
                    ->execute($relIds);
            }

            // Notify Library Admin only because the reservation had already been approved
            $notifCode = 'NTF-' . random_int(1000, 9999);
            $pdo->prepare("
                INSERT INTO dbo.librahub_notifications (notif_code, sender_id, notice_type, scope, target_org_id, title, message)
                VALUES (:code, :sid, N'warning', N'single_org_admin', :oid, :title, :msg)
            ")->execute([
                ':code'  => $notifCode,
                ':sid'   => (int)$currentUser['user_id'],
                ':oid'   => (int)$resv['org_id'],
                ':title' => "Approved Reservation Cancelled: {$resv['title']}",
                ':msg'   => "{$resv['user_name']} cancelled their approved reservation (RS-{$resId}) for {$qty} " . ($qty === 1 ? 'copy' : 'copies') . " of \"{$resv['title']}\" ({$resv['book_code']}). The held copies are back on shelf.",
            ]);
        } else {
            // Still pending (admin hasn't approved yet): delete the original pending reservation notification silently
            $delNotif = $pdo->prepare("
                DELETE FROM dbo.librahub_notifications
                WHERE sender_id = :uid
                  AND target_org_id = :oid
                  AND scope = N'single_org_admin'
                  AND title = :title
            ");
            $delNotif->execute([
                ':uid'   => (int)$resv['user_id'],
                ':oid'   => (int)$resv['org_id'],
                ':title' => "New Book Reservation Request: {$resv['title']}",
            ]);
        }

        $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'RESERVATION', N'CANCELLED_RESERVATION', N'librahub_reservations', :tid, :det, :ip)
        ")->execute([
            ':uid' => (int)$currentUser['user_id'],
            ':oid' => (int)$resv['org_id'],
            ':tid' => "RS-{$resId} / {$resv['book_code']}",
            ':det' => "Cancelled " . ($wasApproved ? 'approved' : 'pending') . " reservation RS-{$resId} for \"{$resv['title']}\".",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);

        $pdo->commit();
        jsonOut(['ok' => true, 'message' => "Cancelled reservation for \"{$resv['title']}\"."]);
    }

    jsonOut(['ok' => false, 'error' => 'Unknown action'], 400);

} catch (Throwable $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    jsonOut(['ok' => false, 'error' => $e->getMessage()], 500);
}