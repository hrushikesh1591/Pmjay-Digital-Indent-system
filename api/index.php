<?php
/**
 * PM-JAY Digital Indent & Return-Reconciliation System
 * Hostinger PHP 8 REST API
 */

declare(strict_types=1);
require_once __DIR__ . '/config.php';

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

define('SUPPLIER_PIN', '5678');
define('PMJAY_ADMIN_PIN', '9999');
define('ADMIN_PIN', '1010');

function json_out(array $data, int $code = 200): void {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function json_in(): array {
    $raw = file_get_contents('php://input');
    if (!$raw) return [];
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function add_audit(PDO $pdo, ?int $indentId, string $role, string $name, string $action, string $details = ''): void {
    $stmt = $pdo->prepare('INSERT INTO audit_logs (indent_id, actor_role, actor_name, action, details) VALUES (?, ?, ?, ?, ?)');
    $stmt->execute([$indentId, $role, $name, $action, $details]);
}

function calc_patient_charge_rate(string $ptype, int $mou, ?float $rate): ?float {
    if ($ptype === 'PMJAY' && $mou === 1) return 0.0;
    return $rate;
}

function fetch_indent_full(PDO $pdo, int $indentId): ?array {
    $stmt = $pdo->prepare(
        'SELECT pi.*, d.name AS doctor_name, d.designation AS doctor_designation, d.reg_no AS doctor_reg_no,
                d.signature_with_bg, d.signature_no_bg
         FROM patient_indents pi
         JOIN doctors d ON d.id = pi.created_by_doctor_id
         WHERE pi.id = ?'
    );
    $stmt->execute([$indentId]);
    $indent = $stmt->fetch();
    if (!$indent) return null;

    $liStmt = $pdo->prepare(
        'SELECT li.*, d.name AS added_by_doctor_name, d.signature_no_bg AS added_by_signature_no_bg, d.signature_with_bg AS added_by_signature_with_bg
         FROM indent_line_items li
         JOIN doctors d ON d.id = li.doctor_id
         WHERE li.indent_id = ?
         ORDER BY li.id ASC'
    );
    $liStmt->execute([$indentId]);
    $indent['line_items'] = $liStmt->fetchAll();

    $logStmt = $pdo->prepare('SELECT * FROM audit_logs WHERE indent_id = ? ORDER BY id ASC');
    $logStmt->execute([$indentId]);
    $indent['audit_logs'] = $logStmt->fetchAll();

    return $indent;
}

$method = $_SERVER['REQUEST_METHOD'];
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$apiPos = strpos($path, '/api');
$route = $apiPos !== false ? substr($path, $apiPos + 4) : $path;
$route = '/' . trim($route, '/');

try {
    $pdo = get_pdo();

    if ($method === 'GET' && $route === '/bootstrap') {
        $doctors = $pdo->query('SELECT id, slug, name, designation, reg_no, signature_with_bg, signature_no_bg FROM doctors WHERE is_active = 1 ORDER BY id ASC')->fetchAll();
        $items = $pdo->query('SELECT id, item_name, category, unit, mrp, approx_rate, is_returnable, is_mou_covered, source FROM master_items WHERE is_active = 1 ORDER BY item_name ASC')->fetchAll();
        $kits = $pdo->query('SELECT id, kit_name, procedure_type, description FROM surgery_kits WHERE is_active = 1 ORDER BY id ASC')->fetchAll();
        $kiStmt = $pdo->prepare('SELECT ki.item_id, ki.default_qty, mi.item_name, mi.unit, mi.approx_rate, mi.is_returnable, mi.is_mou_covered FROM kit_items ki JOIN master_items mi ON mi.id = ki.item_id WHERE ki.kit_id = ?');
        foreach ($kits as &$kit) {
            $kiStmt->execute([$kit['id']]);
            $kit['items'] = $kiStmt->fetchAll();
        }
        json_out(['doctors' => $doctors, 'items' => $items, 'kits' => $kits]);
    }

    if ($method === 'POST' && $route === '/auth/verify-pin') {
        $in = json_in();
        $docId = (int)($in['doctor_id'] ?? 0);
        $pin = trim((string)($in['pin'] ?? ''));
        $stmt = $pdo->prepare('SELECT * FROM doctors WHERE id = ? AND is_active = 1');
        $stmt->execute([$docId]);
        $doc = $stmt->fetch();
        $pinOk = $doc && (
            $pin === ADMIN_PIN ||
            ($doc['pin_hash'] === 'DEFAULT_1234' ? $pin === '1234' : password_verify($pin, $doc['pin_hash']))
        );
        if (!$pinOk) {
            json_out(['ok' => false, 'error' => 'Invalid Resident PIN'], 401);
        }
        unset($doc['pin_hash']);
        json_out(['ok' => true, 'doctor' => $doc]);
    }

    if ($method === 'POST' && $route === '/auth/change-pin') {
        $in = json_in();
        $docId = (int)($in['doctor_id'] ?? 0);
        $oldPin = trim((string)($in['old_pin'] ?? ''));
        $newPin = trim((string)($in['new_pin'] ?? ''));
        if (strlen($newPin) < 4 || !ctype_digit($newPin)) {
            json_out(['ok' => false, 'error' => 'New PIN must be 4-6 digits'], 400);
        }
        $stmt = $pdo->prepare('SELECT * FROM doctors WHERE id = ? AND is_active = 1');
        $stmt->execute([$docId]);
        $doc = $stmt->fetch();
        $oldOk = ($doc['pin_hash'] === 'DEFAULT_1234') ? ($oldPin === '1234') : password_verify($oldPin, $doc['pin_hash']);
        if (!$doc || (!$oldOk && $oldPin !== ADMIN_PIN)) {
            json_out(['ok' => false, 'error' => 'Current PIN is incorrect'], 401);
        }
        $newHash = password_hash($newPin, PASSWORD_BCRYPT);
        $pdo->prepare('UPDATE doctors SET pin_hash = ? WHERE id = ?')->execute([$newHash, $docId]);
        json_out(['ok' => true]);
    }

    if ($method === 'POST' && $route === '/auth/verify-role') {
        $in = json_in();
        $role = strtolower((string)($in['role'] ?? ''));
        $pin = trim((string)($in['pin'] ?? ''));
        if ($role === 'admin' && $pin === ADMIN_PIN) json_out(['ok' => true, 'role' => 'admin']);
        if ($role === 'pmjay-admin' && ($pin === PMJAY_ADMIN_PIN || $pin === ADMIN_PIN)) json_out(['ok' => true, 'role' => 'pmjay-admin']);
        if ($role === 'supplier' && ($pin === SUPPLIER_PIN || $pin === ADMIN_PIN)) json_out(['ok' => true, 'role' => 'supplier']);
        json_out(['ok' => false, 'error' => 'Invalid PIN'], 401);
    }

    if ($method === 'POST' && $route === '/items') {
        $in = json_in();
        $name = trim((string)($in['item_name'] ?? ''));
        if ($name === '') json_out(['error' => 'item_name is required'], 400);
        $pendingSup = !empty($in['pending_supplier_naming']);
        $isActive = $pendingSup ? 0 : 1;
        $source = $pendingSup ? 'Resident Custom (Pending Supplier)' : 'Added via Portal';
        $stmt = $pdo->prepare('INSERT INTO master_items (item_name, category, unit, mrp, approx_rate, is_returnable, is_mou_covered, source, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
        $stmt->execute([
            $name,
            trim((string)($in['category'] ?? 'Surgical')),
            trim((string)($in['unit'] ?? 'Pc')),
            $in['mrp'] !== null && $in['mrp'] !== '' ? (float)$in['mrp'] : null,
            $in['approx_rate'] !== null && $in['approx_rate'] !== '' ? (float)$in['approx_rate'] : null,
            isset($in['is_returnable']) ? ((int)$in['is_returnable'] ? 1 : 0) : 1,
            isset($in['is_mou_covered']) ? ((int)$in['is_mou_covered'] ? 1 : 0) : 0,
            $source,
            $isActive,
        ]);
        $newId = (int)$pdo->lastInsertId();
        $row = $pdo->query("SELECT id, item_name, category, unit, mrp, approx_rate, is_returnable, is_mou_covered, source, is_active FROM master_items WHERE id = $newId")->fetch();
        json_out(['item' => $row], 201);
    }

    if ($method === 'GET' && $route === '/indents') {
        $month = trim((string)($_GET['month'] ?? ''));
        if ($month !== '') {
            $stmt = $pdo->prepare('SELECT id FROM patient_indents WHERE indent_month = ? ORDER BY id DESC');
            $stmt->execute([$month]);
            $rows = $stmt->fetchAll();
        } else {
            $rows = $pdo->query('SELECT id FROM patient_indents ORDER BY id DESC')->fetchAll();
        }
        $out = [];
        foreach ($rows as $r) $out[] = fetch_indent_full($pdo, (int)$r['id']);
        json_out(['indents' => $out]);
    }

    if ($method === 'POST' && $route === '/indents') {
        $in = json_in();
        $docId = (int)($in['doctor_id'] ?? 0);
        $uhid = trim((string)($in['uhid'] ?? ''));
        $patientName = trim((string)($in['patient_name'] ?? ''));
        $ptype = ($in['patient_type'] ?? 'PMJAY') === 'NON_PMJAY' ? 'NON_PMJAY' : 'PMJAY';
        $items = $in['items'] ?? [];
        if (!$docId || $uhid === '' || $patientName === '' || !is_array($items) || count($items) === 0) {
            json_out(['error' => 'doctor_id, uhid, patient_name, and items are required'], 400);
        }
        $doc = $pdo->query("SELECT id, name FROM doctors WHERE id = $docId")->fetch();
        if (!$doc) json_out(['error' => 'Doctor not found'], 404);

        $pdo->beginTransaction();
        $code = 'IND-' . date('Ymd') . '-' . strtoupper(substr(bin2hex(random_bytes(3)), 0, 4));
        $stmt = $pdo->prepare('INSERT INTO patient_indents (indent_code, uhid, patient_type, pmjay_id, patient_name, patient_age, patient_sex, allergies, ward_ot, procedure_name, indent_month, indent_date, status, created_by_doctor_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
        $stmt->execute([
            $code,
            $uhid,
            $ptype,
            $ptype === 'PMJAY' ? trim((string)($in['pmjay_id'] ?? '')) : '',
            $patientName,
            trim((string)($in['patient_age'] ?? '')),
            trim((string)($in['patient_sex'] ?? '')),
            trim((string)($in['allergies'] ?? '')),
            trim((string)($in['ward_ot'] ?? 'Ward')) ?: 'Ward',
            trim((string)($in['procedure_name'] ?? '')),
            date('Y-m'),
            date('Y-m-d'),
            'Pending',
            $docId,
        ]);
        $indentId = (int)$pdo->lastInsertId();

        $itemLookup = $pdo->prepare('SELECT id, item_name, unit, approx_rate, is_returnable, is_mou_covered, is_active FROM master_items WHERE id = ?');
        $liInsert = $pdo->prepare('INSERT INTO indent_line_items (indent_id, item_id, item_name_snapshot, unit_snapshot, rate_snapshot, patient_charge_rate, is_returnable, is_mou_covered, doctor_id, qty_requested, qty_issued, qty_returned, net_used, is_addon, needs_supplier_naming) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?)');
        foreach ($items as $it) {
            $itemId = (int)($it['item_id'] ?? 0);
            $qty = max(1, (int)($it['qty'] ?? 1));
            $itemLookup->execute([$itemId]);
            $m = $itemLookup->fetch();
            if ($m) {
                $pRate = calc_patient_charge_rate($ptype, (int)$m['is_mou_covered'], $m['approx_rate'] !== null ? (float)$m['approx_rate'] : null);
                $needsNaming = ((int)$m['is_active'] === 0) ? 1 : 0;
                $liInsert->execute([$indentId, $m['id'], $m['item_name'], $m['unit'], $m['approx_rate'], $pRate, $m['is_returnable'], $m['is_mou_covered'], $docId, $qty, $needsNaming]);
            }
        }
        add_audit($pdo, $indentId, 'Doctor', $doc['name'], 'INDENT_CREATED', "Created $ptype indent $code for UHID $uhid");
        $pdo->commit();
        json_out(['indent' => fetch_indent_full($pdo, $indentId)], 201);
    }

    if (preg_match('#^/indents/(\d+)(?:/(addon|issue|return|confirm-return|add-to-bill|close-bill|review-custom-item))?$#', $route, $m)) {
        $indentId = (int)$m[1];
        $action = $m[2] ?? '';
        $indent = fetch_indent_full($pdo, $indentId);
        if (!$indent) json_out(['error' => 'Indent not found'], 404);
        if ($method === 'GET' && $action === '') json_out(['indent' => $indent]);

        $in = json_in();
        if ($indent['status'] === 'Billed_Closed') {
            json_out(['error' => 'Indent folder is already Billed & Closed'], 400);
        }

        if ($method === 'POST' && $action === 'review-custom-item') {
            $lid = (int)($in['line_item_id'] ?? 0);
            $revAct = strtolower((string)($in['action'] ?? ''));
            $li = null;
            foreach ($indent['line_items'] as $x) {
                if ((int)$x['id'] === $lid) { $li = $x; break; }
            }
            if (!$li) json_out(['error' => 'Line item not found'], 404);
            $pdo->beginTransaction();
            if ($revAct === 'approve') {
                $oName = trim((string)($in['item_name'] ?? ''));
                if ($oName === '') json_out(['error' => 'Official Market Product Name is required'], 400);
                if (($in['approx_rate'] ?? '') === '') json_out(['error' => 'Rate is required when approving a custom item'], 400);
                $oRate = (float)$in['approx_rate'];
                $oMrp = ($in['mrp'] ?? '') !== '' ? (float)$in['mrp'] : $oRate;
                $oUnit = trim((string)($in['unit'] ?? '')) ?: $li['unit_snapshot'];
                $oCat = trim((string)($in['category'] ?? '')) ?: 'Surgical';
                $mou = isset($in['is_mou_covered']) ? ((int)$in['is_mou_covered'] ? 1 : 0) : (int)$li['is_mou_covered'];
                $pRate = calc_patient_charge_rate($indent['patient_type'], $mou, $oRate);
                $pdo->prepare("UPDATE master_items SET item_name = ?, category = ?, unit = ?, mrp = ?, approx_rate = ?, is_mou_covered = ?, is_active = 1, source = 'Supplier Verified' WHERE id = ?")->execute([$oName, $oCat, $oUnit, $oMrp, $oRate, $mou, (int)$li['item_id']]);
                $pdo->prepare('UPDATE indent_line_items SET item_name_snapshot = ?, unit_snapshot = ?, rate_snapshot = ?, is_mou_covered = ?, patient_charge_rate = ?, needs_supplier_naming = 0 WHERE id = ?')->execute([$oName, $oUnit, $oRate, $mou, $pRate, $lid]);
                add_audit($pdo, $indentId, 'Supplier', 'Ranchhodrai Medical Store', 'CUSTOM_ITEM_APPROVED', "Mapped '{$li['item_name_snapshot']}' -> '$oName'");
            } elseif ($revAct === 'disapprove') {
                $reason = trim((string)($in['reason'] ?? '')) ?: 'Not available with supplier';
                $chNo = $li['challan_no'] ?: ($indent['challan_no'] ?: null);
                $pdo->prepare('UPDATE indent_line_items SET qty_issued = 0, net_used = 0, needs_supplier_naming = 0, supplier_remark = ?, challan_no = COALESCE(challan_no, ?) WHERE id = ?')->execute([$reason, $chNo, $lid]);
                add_audit($pdo, $indentId, 'Supplier', 'Ranchhodrai Medical Store', 'CUSTOM_ITEM_DISAPPROVED', "Disapproved '{$li['item_name_snapshot']}': $reason");
            } else {
                $pdo->rollBack();
                json_out(['error' => 'Invalid review action'], 400);
            }
            $pdo->commit();
            json_out(['indent' => fetch_indent_full($pdo, $indentId)]);
        }

        if ($method === 'POST' && $action === 'addon') {
            $docId = (int)($in['doctor_id'] ?? $indent['created_by_doctor_id']);
            $doc = $pdo->query("SELECT id, name FROM doctors WHERE id = $docId")->fetch();
            $itemLookup = $pdo->prepare('SELECT id, item_name, unit, approx_rate, is_returnable, is_mou_covered, is_active FROM master_items WHERE id = ?');
            $liInsert = $pdo->prepare('INSERT INTO indent_line_items (indent_id, item_id, item_name_snapshot, unit_snapshot, rate_snapshot, patient_charge_rate, is_returnable, is_mou_covered, doctor_id, qty_requested, qty_issued, qty_returned, net_used, is_addon, needs_supplier_naming) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 1, ?)');
            $pdo->beginTransaction();
            foreach (($in['items'] ?? []) as $it) {
                $itemId = (int)($it['item_id'] ?? 0);
                $qty = max(1, (int)($it['qty'] ?? 1));
                $itemLookup->execute([$itemId]);
                $mi = $itemLookup->fetch();
                if ($mi) {
                    $pRate = calc_patient_charge_rate($indent['patient_type'], (int)$mi['is_mou_covered'], $mi['approx_rate'] !== null ? (float)$mi['approx_rate'] : null);
                    $needsNaming = ((int)$mi['is_active'] === 0) ? 1 : 0;
                    $liInsert->execute([$indentId, $mi['id'], $mi['item_name'], $mi['unit'], $mi['approx_rate'], $pRate, $mi['is_returnable'], $mi['is_mou_covered'], $docId, $qty, $needsNaming]);
                }
            }
            $pdo->prepare("UPDATE patient_indents SET status = 'Pending' WHERE id = ?")->execute([$indentId]);
            add_audit($pdo, $indentId, 'Doctor', $doc ? $doc['name'] : 'Resident', 'ADDON_ADDED', 'Added add-on items to folder');
            $pdo->commit();
            json_out(['indent' => fetch_indent_full($pdo, $indentId)]);
        }

        if ($method === 'POST' && $action === 'issue') {
            $issuedMap = $in['issued_qtys'] ?? [];
            $remarksMap = $in['remarks'] ?? [];
            $tradeNames = $in['trade_names'] ?? [];
            $existingPrimary = $indent['challan_no'] ?? '';
            $newChallan = 'CH-' . date('Ymd') . '-' . strtoupper(substr(bin2hex(random_bytes(2)), 0, 4));
            $primaryChallan = $existingPrimary ?: $newChallan;
            $unissued = array_values(array_filter($indent['line_items'], fn($li) => empty($li['challan_no']) && (int)$li['qty_issued'] === 0));
            $isAddonIssue = ($existingPrimary !== '');
            $targetItems = $isAddonIssue ? $unissued : $indent['line_items'];
            $issueChallanNo = ($isAddonIssue && count($unissued) > 0) ? $newChallan : $primaryChallan;

            $upd = $pdo->prepare('UPDATE indent_line_items SET qty_issued = ?, net_used = GREATEST(0, ? - qty_returned), supplier_remark = ?, challan_no = ? WHERE id = ? AND indent_id = ?');
            foreach ($targetItems as $li) {
                $lid = (string)$li['id'];
                $qIss = isset($issuedMap[$lid]) ? max(0, (int)$issuedMap[$lid]) : (int)$li['qty_requested'];
                $rem = trim((string)($remarksMap[$lid] ?? ''));
                if ($qIss < (int)$li['qty_requested'] && $rem === '') {
                    $rem = $qIss > 0 ? "$qIss only (partial)" : 'Out of stock';
                }
                if (!empty($tradeNames[$lid]) && !empty($li['needs_supplier_naming'])) {
                    $tn = $tradeNames[$lid];
                    $oName = trim((string)($tn['item_name'] ?? '')) ?: $li['item_name_snapshot'];
                    $oUnit = trim((string)($tn['unit'] ?? '')) ?: $li['unit_snapshot'];
                    $oRate = ($tn['approx_rate'] ?? '') !== '' ? (float)$tn['approx_rate'] : ($li['rate_snapshot'] !== null ? (float)$li['rate_snapshot'] : null);
                    $pRate = calc_patient_charge_rate($indent['patient_type'], (int)$li['is_mou_covered'], $oRate);
                    $pdo->prepare("UPDATE master_items SET item_name = ?, unit = ?, approx_rate = ?, is_active = 1, source = 'Supplier Verified' WHERE id = ?")->execute([$oName, $oUnit, $oRate, (int)$li['item_id']]);
                    $pdo->prepare('UPDATE indent_line_items SET item_name_snapshot = ?, unit_snapshot = ?, rate_snapshot = ?, patient_charge_rate = ?, needs_supplier_naming = 0 WHERE id = ?')->execute([$oName, $oUnit, $oRate, $pRate, (int)$li['id']]);
                }
                $upd->execute([$qIss, $qIss, $rem, $issueChallanNo, (int)$li['id'], $indentId]);
            }
            $pdo->prepare("UPDATE patient_indents SET status = 'Issued', challan_no = ?, issued_at = CURRENT_TIMESTAMP WHERE id = ?")->execute([$primaryChallan, $indentId]);
            $auditMsg = $isAddonIssue ? "Issued add-on via separate Challan $issueChallanNo" : "Issued via Challan $issueChallanNo";
            add_audit($pdo, $indentId, 'Supplier', 'Ranchhodrai Medical Store', 'CHALLAN_ISSUED', $auditMsg);
            json_out(['indent' => fetch_indent_full($pdo, $indentId), 'issued_challan_no' => $issueChallanNo]);
        }

        if ($method === 'POST' && $action === 'return') {
            $retMap = $in['returned_qtys'] ?? [];
            $actor = trim((string)($in['actor_name'] ?? 'Resident / OT Nurse'));
            $hasReturns = false;
            $hasUnissuedAddon = false;
            $upd = $pdo->prepare('UPDATE indent_line_items SET qty_returned = ?, net_used = GREATEST(0, qty_issued - ?) WHERE id = ? AND indent_id = ?');
            $pdo->beginTransaction();
            foreach ($indent['line_items'] as $li) {
                $lid = (string)$li['id'];
                $qIss = (int)$li['qty_issued'];
                if ($qIss === 0 && (int)$li['qty_requested'] > 0 && trim((string)($li['supplier_remark'] ?? '')) === '') {
                    $hasUnissuedAddon = true;
                }
                if (array_key_exists($lid, $retMap)) {
                    $qRet = max(0, min($qIss, (int)$retMap[$lid]));
                    $upd->execute([$qRet, $qRet, (int)$li['id'], $indentId]);
                } else {
                    $qRet = (int)$li['qty_returned'];
                }
                if ($qRet > 0) $hasReturns = true;
            }
            $retChallanNo = $indent['return_challan_no'] ?? null;
            if ($hasReturns && !$retChallanNo) {
                $retChallanNo = 'RET-' . date('Ymd') . '-' . strtoupper(substr(bin2hex(random_bytes(2)), 0, 4));
            }
            $nextStatus = ($indent['status'] === 'Pending' && $hasUnissuedAddon) ? 'Pending' : ($hasReturns ? 'Return_Pending' : 'Ready_To_Bill');
            $pdo->prepare('UPDATE patient_indents SET status = ?, return_challan_no = ?, returned_at = CURRENT_TIMESTAMP WHERE id = ?')->execute([$nextStatus, $retChallanNo, $indentId]);
            add_audit($pdo, $indentId, 'Doctor', $actor, 'RETURN_SUBMITTED', $hasReturns ? "Return Challan $retChallanNo logged" : 'All issued items consumed (0 returns)');
            $pdo->commit();
            json_out(['indent' => fetch_indent_full($pdo, $indentId)]);
        }

        if ($method === 'POST' && $action === 'confirm-return') {
            $pdo->prepare('UPDATE indent_line_items SET net_used = GREATEST(0, qty_issued - qty_returned), added_to_bill = CASE WHEN qty_issued > 0 THEN 1 ELSE added_to_bill END WHERE indent_id = ?')->execute([$indentId]);
            $pdo->prepare("UPDATE patient_indents SET status = 'Ready_To_Bill', return_confirmed_at = CURRENT_TIMESTAMP WHERE id = ?")->execute([$indentId]);
            add_audit($pdo, $indentId, 'Supplier', 'Ranchhodrai Medical Store', 'RETURN_CONFIRMED', 'Supplier confirmed returned stock received & updated cumulative bill');
            json_out(['indent' => fetch_indent_full($pdo, $indentId)]);
        }

        if ($method === 'POST' && $action === 'add-to-bill') {
            $pdo->prepare('UPDATE indent_line_items SET net_used = GREATEST(0, qty_issued - qty_returned), added_to_bill = CASE WHEN qty_issued > 0 THEN 1 ELSE added_to_bill END WHERE indent_id = ?')->execute([$indentId]);
            $pdo->prepare("UPDATE patient_indents SET status = 'Ready_To_Bill' WHERE id = ?")->execute([$indentId]);
            add_audit($pdo, $indentId, 'Supplier', 'Ranchhodrai Medical Store', 'ADDED_TO_BILL', 'Approved issued challan items into cumulative bill (returns omitted)');
            json_out(['indent' => fetch_indent_full($pdo, $indentId)]);
        }

        if ($method === 'POST' && $action === 'close-bill') {
            $note = trim((string)($in['supplier_note'] ?? 'Handed to supplier GST billing'));
            $pdo->prepare('UPDATE indent_line_items SET net_used = GREATEST(0, qty_issued - qty_returned), added_to_bill = CASE WHEN qty_issued > 0 THEN 1 ELSE added_to_bill END WHERE indent_id = ?')->execute([$indentId]);
            $pdo->prepare("UPDATE patient_indents SET status = 'Billed_Closed', supplier_note = ?, closed_at = CURRENT_TIMESTAMP WHERE id = ?")->execute([$note, $indentId]);
            add_audit($pdo, $indentId, 'Supplier', 'Ranchhodrai Medical Store', 'FOLDER_CLOSED', $note);
            json_out(['indent' => fetch_indent_full($pdo, $indentId)]);
        }
    }

    if ($method === 'GET' && $route === '/export/csv') {
        $month = trim((string)($_GET['month'] ?? ''));
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="gdch_indent_audit.csv"');
        $out = fopen('php://output', 'w');
        fputcsv($out, ['Month', 'Date', 'Indent Code', 'Challan No', 'UHID', 'Patient Type', 'PM-JAY ID', 'Patient Name', 'Ward/OPD/OT', 'Procedure', 'Doctor', 'Status', 'Item Name', 'Unit', 'MOU Covered', 'Req Qty', 'Issued Qty', 'Returned Qty', 'Net Used', 'Supplier Remark', 'Rate', 'Patient Charge Rate', 'Est. Patient Charge', 'Created At']);
        $where = $month !== '' ? 'WHERE pi.indent_month = ?' : '';
        $sql = "SELECT pi.indent_month, pi.indent_date, pi.indent_code, pi.challan_no, pi.uhid, pi.patient_type, pi.pmjay_id, pi.patient_name, pi.ward_ot, pi.procedure_name, d.name AS doctor_name, pi.status,
                       li.item_name_snapshot, li.unit_snapshot, li.is_mou_covered, li.qty_requested, li.qty_issued, li.qty_returned, li.net_used, li.supplier_remark, li.rate_snapshot, li.patient_charge_rate, pi.created_at
                FROM patient_indents pi
                JOIN doctors d ON d.id = pi.created_by_doctor_id
                JOIN indent_line_items li ON li.indent_id = pi.id
                $where
                ORDER BY pi.id DESC, li.id ASC";
        $stmt = $pdo->prepare($sql);
        $stmt->execute($month !== '' ? [$month] : []);
        foreach ($stmt as $r) {
            $est = ($r['patient_charge_rate'] !== null) ? round($r['net_used'] * (float)$r['patient_charge_rate'], 2) : '';
            fputcsv($out, [$r['indent_month'], $r['indent_date'], $r['indent_code'], $r['challan_no'], $r['uhid'], $r['patient_type'], $r['pmjay_id'], $r['patient_name'], $r['ward_ot'], $r['procedure_name'], $r['doctor_name'], $r['status'], $r['item_name_snapshot'], $r['unit_snapshot'], $r['is_mou_covered'] ? 'Yes' : 'No', $r['qty_requested'], $r['qty_issued'], $r['qty_returned'], $r['net_used'], $r['supplier_remark'], $r['rate_snapshot'], $r['patient_charge_rate'], $est, $r['created_at']]);
        }
        fclose($out);
        exit;
    }

    json_out(['error' => 'Not found'], 404);
} catch (Throwable $e) {
    json_out(['error' => $e->getMessage()], 500);
}
