<?php
/**
 * PM-JAY Digital Indent & Return-Reconciliation System
 * Hostinger MySQL Configuration
 */

define('DB_HOST', getenv('PMJAY_DB_HOST') ?: 'localhost');
define('DB_NAME', getenv('PMJAY_DB_NAME') ?: 'pmjay_indent');
define('DB_USER', getenv('PMJAY_DB_USER') ?: 'root');
define('DB_PASS', getenv('PMJAY_DB_PASS') ?: '');
define('UPLOAD_DIR', __DIR__ . '/../uploads/invoices');

function get_pdo(): PDO {
    static $pdo = null;
    if ($pdo !== null) {
        return $pdo;
    }
    $dsn = 'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4';
    $pdo = new PDO($dsn, DB_USER, DB_PASS, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    return $pdo;
}
