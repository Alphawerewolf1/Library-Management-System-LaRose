<?php
declare(strict_types=1);

session_start();
require_once __DIR__ . '/../connection/db.php';

if (!empty($_SESSION['user']) && is_array($_SESSION['user'])) {
    $uid   = (int)($_SESSION['user']['user_id'] ?? 0);
    $empId = (string)($_SESSION['user']['employee_id'] ?? ($uid ?: 'unknown'));
    $orgId = (int)($_SESSION['user']['selected_org_id'] ?? $_SESSION['user']['primary_org_id'] ?? 1);
    $uname = (string)($_SESSION['user']['username'] ?? 'unknown');

    try {
        $stmt = $pdo->prepare("
            INSERT INTO dbo.librahub_audit_logs (user_id, org_id, category, action, target_table, target_id, details, ip_address)
            VALUES (:uid, :oid, N'AUTH', N'LOGOUT', N'librahub_users', :tid, :det, :ip)
        ");
        $stmt->execute([
            ':uid' => $uid ?: null,
            ':oid' => $orgId ?: 1,
            ':tid' => $empId,
            ':det' => "User {$uname} signed out",
            ':ip'  => $_SERVER['REMOTE_ADDR'] ?? null,
        ]);
    } catch (Throwable $e) {
        // Ignore if audit log fails during sign-out
    }
}

$_SESSION = [];
if (ini_get('session.use_cookies')) {
    $params = session_get_cookie_params();
    setcookie(session_name(), '', time() - 42000, $params['path'], $params['domain'], $params['secure'], $params['httponly']);
}
session_destroy();

header('Location: ../index.php');
exit;