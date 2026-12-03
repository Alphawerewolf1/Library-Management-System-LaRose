<?php
declare(strict_types=1);

if (session_status() === PHP_SESSION_NONE) {
    session_start();
}

function requireLogin(PDO $pdo, array $allowedRoles = []): array
{
    if (empty($_SESSION['user']['user_id'])) {
        header('Location: ../index.php');
        exit;
    }

    $stmt = $pdo->prepare("
        SELECT TOP 1 user_id, primary_org_id, employee_id, full_name, username, email, role, is_active
        FROM dbo.librahub_users
        WHERE user_id = :uid
    ");
    $stmt->execute([':uid' => (int)$_SESSION['user']['user_id']]);
    $dbUser = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$dbUser || (int)$dbUser['is_active'] !== 1) {
        $_SESSION = [];
        session_destroy();
        header('Location: ../index.php');
        exit;
    }

    $pdo->prepare("UPDATE dbo.librahub_users SET last_activity_at = SYSDATETIME() WHERE user_id = :uid")
        ->execute([':uid' => (int)$dbUser['user_id']]);

    $_SESSION['user']['role'] = $dbUser['role'];
    $_SESSION['user']['primary_org_id'] = $dbUser['primary_org_id'] ? (int)$dbUser['primary_org_id'] : null;

    if (!empty($allowedRoles) && !in_array($dbUser['role'], $allowedRoles, true)) {
        http_response_code(403);
        die('Access Denied: Insufficient permissions for this portal section.');
    }

    return $_SESSION['user'];
}