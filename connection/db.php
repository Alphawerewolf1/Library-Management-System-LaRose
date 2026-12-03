<?php
declare(strict_types=1);

$cfg = require __DIR__ . '/config.local.php';

$dsn = sprintf(
    'sqlsrv:Server=%s;Database=%s;TrustServerCertificate=yes',
    $cfg['server'],
    $cfg['database']
);

try {
    $pdo = new PDO($dsn, $cfg['username'], $cfg['password'], [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
} catch (PDOException $e) {
    http_response_code(500);
    die('MSSQL Connection Failed: ' . htmlspecialchars($e->getMessage()));
}