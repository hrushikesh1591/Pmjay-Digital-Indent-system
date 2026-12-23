"""Local SQLite + HTTP server for PM-JAY Digital Indent System.

Supports:
- PM-JAY (MOU Free = Rs. 0, Non-MOU = Chargeable) vs Non-PMJAY (OPD / Paying = Chargeable)
- Ward (default) / OPD / OT locations
- Supplier partial issue ("1 only") + Printable Delivery Challan visible to Residents
- Month-wise & Day-wise audit grouping
- Role PIN gates (Doctor PIN, Supplier PIN 5678, PM-JAY Admin PIN 9999, Master Admin PIN 1010)
"""

import base64
import csv
import hashlib
import hmac
import io
import json
import mimetypes
import os
import re
import secrets
import sqlite3
import time
from datetime import datetime
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
PUBLIC_DIR = ROOT / "public"
DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
IS_POSTGRES = DATABASE_URL.startswith("postgres")
DB_PATH = Path(os.environ.get("PMJAY_DB_PATH", str(DATA_DIR / "pmjay_indent.sqlite")))
if not IS_POSTGRES:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)

SUPPLIER_PIN = os.environ.get("PMJAY_SUPPLIER_PIN", "5678")
PMJAY_ADMIN_PIN = os.environ.get("PMJAY_ADMIN_PIN", "9999")
ADMIN_PIN = os.environ.get("MASTER_ADMIN_PIN", "1010")
SESSION_SECRET = os.environ.get("PMJAY_SESSION_SECRET", "").strip() or secrets.token_hex(32)
SESSION_TTL_SECONDS = 86400


def _b64u_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64u_decode(val: str) -> bytes:
    pad = "=" * (-len(val) % 4)
    return base64.urlsafe_b64decode(val + pad)


def make_session_token(role: str, doctor_id=None) -> str:
    payload = {"role": role, "doctor_id": doctor_id, "exp": int(time.time()) + SESSION_TTL_SECONDS}
    body = _b64u_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(SESSION_SECRET.encode("utf-8"), body.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{body}.{sig}"


def verify_session_token(token: str):
    if not token or "." not in token:
        return None
    try:
        body, sig = token.split(".", 1)
        expected = hmac.new(SESSION_SECRET.encode("utf-8"), body.encode("ascii"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected):
            return None
        payload = json.loads(_b64u_decode(body).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload
    except Exception:
        return None


class DBConn:
    """Unified thin wrapper over SQLite3 and PostgreSQL (psycopg)."""

    def __init__(self):
        if IS_POSTGRES:
            import psycopg
            from psycopg.rows import dict_row
            self._conn = psycopg.connect(DATABASE_URL, row_factory=dict_row)
        else:
            self._conn = sqlite3.connect(str(DB_PATH))
            self._conn.row_factory = sqlite3.Row
            self._conn.execute("PRAGMA foreign_keys = ON;")

    def _adapt(self, sql: str) -> str:
        if not IS_POSTGRES:
            return sql
        sql = sql.replace("datetime('now', 'localtime')", "TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS')")
        return sql.replace("?", "%s")

    def execute(self, sql: str, params=()):
        return self._conn.execute(self._adapt(sql), params)

    def insert_id(self, sql: str, params=()) -> int:
        if IS_POSTGRES:
            cur = self._conn.execute(self._adapt(sql) + " RETURNING id", params)
            row = cur.fetchone()
            return int(row["id"])
        cur = self._conn.execute(sql, params)
        return int(cur.lastrowid)

    def commit(self):
        self._conn.commit()

    def close(self):
        self._conn.close()


def get_db() -> DBConn:
    return DBConn()


def ensure_column(conn: DBConn, table: str, col: str, col_def: str):
    if IS_POSTGRES:
        pg_def = col_def.replace("REAL", "DOUBLE PRECISION")
        conn.execute(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {col} {pg_def}")
        return
    cols = [r["name"] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()]
    if col not in cols:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {col_def}")


def init_db():
    conn = get_db()
    if IS_POSTGRES:
        stmts = [
            """CREATE TABLE IF NOT EXISTS doctors (
                id SERIAL PRIMARY KEY,
                slug TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL,
                designation TEXT NOT NULL DEFAULT 'Resident Doctor',
                reg_no TEXT NOT NULL DEFAULT '',
                pin TEXT NOT NULL DEFAULT '1234',
                signature_with_bg TEXT NOT NULL,
                signature_no_bg TEXT NOT NULL,
                is_active INTEGER NOT NULL DEFAULT 1
            )""",
            """CREATE TABLE IF NOT EXISTS master_items (
                id SERIAL PRIMARY KEY,
                item_name TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'Surgical',
                unit TEXT NOT NULL DEFAULT 'Pc',
                mrp DOUBLE PRECISION NULL,
                approx_rate DOUBLE PRECISION NULL,
                is_returnable INTEGER NOT NULL DEFAULT 1,
                is_mou_covered INTEGER NOT NULL DEFAULT 1,
                source TEXT NULL,
                is_active INTEGER NOT NULL DEFAULT 1
            )""",
            """CREATE TABLE IF NOT EXISTS surgery_kits (
                id SERIAL PRIMARY KEY,
                kit_name TEXT NOT NULL,
                procedure_type TEXT NOT NULL DEFAULT 'General',
                description TEXT NULL,
                is_active INTEGER NOT NULL DEFAULT 1
            )""",
            """CREATE TABLE IF NOT EXISTS kit_items (
                id SERIAL PRIMARY KEY,
                kit_id INTEGER NOT NULL REFERENCES surgery_kits(id) ON DELETE CASCADE,
                item_id INTEGER NOT NULL REFERENCES master_items(id) ON DELETE CASCADE,
                default_qty INTEGER NOT NULL DEFAULT 1
            )""",
            """CREATE TABLE IF NOT EXISTS patient_indents (
                id SERIAL PRIMARY KEY,
                indent_code TEXT NOT NULL UNIQUE,
                challan_no TEXT NULL,
                uhid TEXT NOT NULL,
                patient_type TEXT NOT NULL DEFAULT 'PMJAY',
                pmjay_id TEXT NULL,
                patient_name TEXT NOT NULL,
                patient_age TEXT NULL,
                patient_sex TEXT NULL,
                allergies TEXT NULL,
                ward_ot TEXT NOT NULL DEFAULT 'Ward',
                procedure_name TEXT NULL,
                indent_month TEXT NOT NULL DEFAULT '',
                indent_date TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'Pending',
                supplier_note TEXT NULL,
                created_by_doctor_id INTEGER NOT NULL REFERENCES doctors(id),
                created_at TEXT NOT NULL DEFAULT TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS'),
                issued_at TEXT NULL,
                returned_at TEXT NULL,
                return_challan_no TEXT NULL,
                return_confirmed_at TEXT NULL,
                closed_at TEXT NULL
            )""",
            """CREATE TABLE IF NOT EXISTS indent_line_items (
                id SERIAL PRIMARY KEY,
                indent_id INTEGER NOT NULL REFERENCES patient_indents(id) ON DELETE CASCADE,
                item_id INTEGER NOT NULL REFERENCES master_items(id),
                item_name_snapshot TEXT NOT NULL,
                unit_snapshot TEXT NOT NULL,
                rate_snapshot DOUBLE PRECISION NULL,
                patient_charge_rate DOUBLE PRECISION NULL,
                is_returnable INTEGER NOT NULL DEFAULT 1,
                is_mou_covered INTEGER NOT NULL DEFAULT 1,
                doctor_id INTEGER NOT NULL REFERENCES doctors(id),
                qty_requested INTEGER NOT NULL DEFAULT 1,
                qty_issued INTEGER NOT NULL DEFAULT 0,
                qty_returned INTEGER NOT NULL DEFAULT 0,
                net_used INTEGER NOT NULL DEFAULT 0,
                is_addon INTEGER NOT NULL DEFAULT 0,
                needs_supplier_naming INTEGER NOT NULL DEFAULT 0,
                supplier_remark TEXT NULL,
                challan_no TEXT NULL,
                added_to_bill INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS')
            )""",
            """CREATE TABLE IF NOT EXISTS audit_logs (
                id SERIAL PRIMARY KEY,
                indent_id INTEGER NULL,
                actor_role TEXT NOT NULL,
                actor_name TEXT NOT NULL,
                action TEXT NOT NULL,
                details TEXT NULL,
                created_at TEXT NOT NULL DEFAULT TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS')
            )""",
        ]
        for s in stmts:
            conn.execute(s)
    else:
        conn._conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS doctors (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            slug TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            designation TEXT NOT NULL DEFAULT 'Resident Doctor',
            reg_no TEXT NOT NULL DEFAULT '',
            pin TEXT NOT NULL DEFAULT '1234',
            signature_with_bg TEXT NOT NULL,
            signature_no_bg TEXT NOT NULL,
            is_active INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS master_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            item_name TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'Surgical',
            unit TEXT NOT NULL DEFAULT 'Pc',
            mrp REAL NULL,
            approx_rate REAL NULL,
            is_returnable INTEGER NOT NULL DEFAULT 1,
            is_mou_covered INTEGER NOT NULL DEFAULT 1,
            source TEXT NULL,
            is_active INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS surgery_kits (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            kit_name TEXT NOT NULL,
            procedure_type TEXT NOT NULL DEFAULT 'General',
            description TEXT NULL,
            is_active INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS kit_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            kit_id INTEGER NOT NULL,
            item_id INTEGER NOT NULL,
            default_qty INTEGER NOT NULL DEFAULT 1,
            FOREIGN KEY (kit_id) REFERENCES surgery_kits(id) ON DELETE CASCADE,
            FOREIGN KEY (item_id) REFERENCES master_items(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS patient_indents (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            indent_code TEXT NOT NULL UNIQUE,
            challan_no TEXT NULL,
            uhid TEXT NOT NULL,
            patient_type TEXT NOT NULL DEFAULT 'PMJAY',
            pmjay_id TEXT NULL,
            patient_name TEXT NOT NULL,
            patient_age TEXT NULL,
            patient_sex TEXT NULL,
            allergies TEXT NULL,
            ward_ot TEXT NOT NULL DEFAULT 'Ward',
            procedure_name TEXT NULL,
            indent_month TEXT NOT NULL DEFAULT '',
            indent_date TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'Pending',
            supplier_note TEXT NULL,
            created_by_doctor_id INTEGER NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            issued_at TEXT NULL,
            returned_at TEXT NULL,
            return_challan_no TEXT NULL,
            return_confirmed_at TEXT NULL,
            closed_at TEXT NULL,
            FOREIGN KEY (created_by_doctor_id) REFERENCES doctors(id)
        );

        CREATE TABLE IF NOT EXISTS indent_line_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            indent_id INTEGER NOT NULL,
            item_id INTEGER NOT NULL,
            item_name_snapshot TEXT NOT NULL,
            unit_snapshot TEXT NOT NULL,
            rate_snapshot REAL NULL,
            patient_charge_rate REAL NULL,
            is_returnable INTEGER NOT NULL DEFAULT 1,
            is_mou_covered INTEGER NOT NULL DEFAULT 1,
            doctor_id INTEGER NOT NULL,
            qty_requested INTEGER NOT NULL DEFAULT 1,
            qty_issued INTEGER NOT NULL DEFAULT 0,
            qty_returned INTEGER NOT NULL DEFAULT 0,
            net_used INTEGER NOT NULL DEFAULT 0,
            is_addon INTEGER NOT NULL DEFAULT 0,
            needs_supplier_naming INTEGER NOT NULL DEFAULT 0,
            supplier_remark TEXT NULL,
            challan_no TEXT NULL,
            added_to_bill INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            FOREIGN KEY (indent_id) REFERENCES patient_indents(id) ON DELETE CASCADE,
            FOREIGN KEY (item_id) REFERENCES master_items(id),
            FOREIGN KEY (doctor_id) REFERENCES doctors(id)
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            indent_id INTEGER NULL,
            actor_role TEXT NOT NULL,
            actor_name TEXT NOT NULL,
            action TEXT NOT NULL,
            details TEXT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );
        """
    )

    # Migrate older local DBs if needed
    ensure_column(conn, "master_items", "is_mou_covered", "INTEGER NOT NULL DEFAULT 1")
    ensure_column(conn, "patient_indents", "challan_no", "TEXT NULL")
    ensure_column(conn, "patient_indents", "patient_type", "TEXT NOT NULL DEFAULT 'PMJAY'")
    ensure_column(conn, "patient_indents", "indent_month", "TEXT NOT NULL DEFAULT ''")
    ensure_column(conn, "patient_indents", "indent_date", "TEXT NOT NULL DEFAULT ''")
    ensure_column(conn, "patient_indents", "supplier_note", "TEXT NULL")
    ensure_column(conn, "patient_indents", "patient_age", "TEXT NULL")
    ensure_column(conn, "patient_indents", "patient_sex", "TEXT NULL")
    ensure_column(conn, "patient_indents", "allergies", "TEXT NULL")
    ensure_column(conn, "patient_indents", "return_challan_no", "TEXT NULL")
    ensure_column(conn, "patient_indents", "return_confirmed_at", "TEXT NULL")
    ensure_column(conn, "indent_line_items", "patient_charge_rate", "REAL NULL")
    ensure_column(conn, "indent_line_items", "is_mou_covered", "INTEGER NOT NULL DEFAULT 1")
    ensure_column(conn, "indent_line_items", "needs_supplier_naming", "INTEGER NOT NULL DEFAULT 0")
    ensure_column(conn, "indent_line_items", "supplier_remark", "TEXT NULL")
    ensure_column(conn, "indent_line_items", "challan_no", "TEXT NULL")
    ensure_column(conn, "indent_line_items", "added_to_bill", "INTEGER NOT NULL DEFAULT 0")

    if conn.execute("SELECT COUNT(*) AS c FROM doctors").fetchone()["c"] == 0:
        doctors = json.loads((DATA_DIR / "doctors.json").read_text(encoding="utf-8"))
        for d in doctors:
            conn.execute(
                "INSERT INTO doctors (id, slug, name, designation, reg_no, pin, signature_with_bg, signature_no_bg) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (d["id"], d["slug"], d["name"], d["designation"], d["reg_no"], d.get("default_pin", "1234"), d["signature_with_bg"], d["signature_no_bg"]),
            )

    items = json.loads((DATA_DIR / "master_items.json").read_text(encoding="utf-8"))
    if conn.execute("SELECT COUNT(*) AS c FROM master_items").fetchone()["c"] == 0:
        for it in items:
            conn.execute(
                "INSERT INTO master_items (id, item_name, category, unit, mrp, approx_rate, is_returnable, is_mou_covered, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (it["id"], it["item_name"], it["category"], it["unit"], it["mrp"], it["approx_rate"], 1 if it["is_returnable"] else 0, 1 if it.get("is_mou_covered") else 0, it["source"]),
            )
    else:
        for it in items:
            conn.execute(
                "UPDATE master_items SET category = ? WHERE id = ?",
                (it["category"], it["id"]),
            )

    kits = json.loads((DATA_DIR / "surgery_kits.json").read_text(encoding="utf-8"))
    has_new_kits = conn.execute("SELECT COUNT(*) AS c FROM surgery_kits WHERE kit_name = ?", ("Minor Surgery Pack (LA)",)).fetchone()["c"] > 0
    if not has_new_kits:
        conn.execute("DELETE FROM kit_items")
        conn.execute("DELETE FROM surgery_kits")
        item_map = {r["item_name"].lower(): r["id"] for r in conn.execute("SELECT id, item_name FROM master_items").fetchall()}
        for k in kits:
            conn.execute(
                "INSERT INTO surgery_kits (id, kit_name, procedure_type, description) VALUES (?, ?, ?, ?)",
                (k["id"], k["kit_name"], k["procedure_type"], k["description"]),
            )
            for ki in k["items"]:
                iid = item_map.get(ki["item_name"].lower())
                if iid:
                    conn.execute(
                        "INSERT INTO kit_items (kit_id, item_id, default_qty) VALUES (?, ?, ?)",
                        (k["id"], iid, ki["qty"]),
                    )

    if IS_POSTGRES:
        for tbl in ("doctors", "master_items", "surgery_kits", "kit_items", "patient_indents", "indent_line_items", "audit_logs"):
            conn.execute(f"SELECT setval(pg_get_serial_sequence('{tbl}', 'id'), COALESCE((SELECT MAX(id) FROM {tbl}), 1))")

    conn.commit()
    conn.close()


def sync_item_to_master_json(item_row: dict):
    """Persist supplier-approved market item into data/master_items.json as well as DB."""
    master_file = DATA_DIR / "master_items.json"
    if not master_file.exists():
        return
    try:
        items = json.loads(master_file.read_text(encoding="utf-8"))
        entry = {
            "id": int(item_row["id"]),
            "item_name": item_row["item_name"],
            "category": item_row.get("category") or "Surgical",
            "unit": item_row.get("unit") or "Pc",
            "mrp": float(item_row["mrp"]) if item_row.get("mrp") is not None else None,
            "approx_rate": float(item_row["approx_rate"]) if item_row.get("approx_rate") is not None else None,
            "is_returnable": bool(item_row.get("is_returnable", 1)),
            "is_mou_covered": bool(item_row.get("is_mou_covered", 0)),
            "source": item_row.get("source") or "Supplier Verified",
        }
        idx = next((i for i, x in enumerate(items) if int(x.get("id", -1)) == entry["id"]), None)
        if idx is not None:
            items[idx] = entry
        else:
            items.append(entry)
        master_file.write_text(json.dumps(items, indent=2, ensure_ascii=False), encoding="utf-8")
    except Exception:
        pass


def calc_patient_charge_rate(patient_type: str, is_mou_covered: int, approx_rate):
    if patient_type == "PMJAY" and int(is_mou_covered) == 1:
        return 0.0
    return approx_rate


def fetch_indent_full(conn: DBConn, indent_id: int):
    row = conn.execute(
        """SELECT pi.*, d.name AS doctor_name, d.designation AS doctor_designation,
                  d.reg_no AS doctor_reg_no, d.signature_with_bg, d.signature_no_bg
           FROM patient_indents pi
           JOIN doctors d ON d.id = pi.created_by_doctor_id
           WHERE pi.id = ?""",
        (indent_id,),
    ).fetchone()
    if not row:
        return None
    indent = dict(row)
    if not indent.get("indent_month") and indent.get("created_at"):
        indent["indent_month"] = indent["created_at"][:7]
    if not indent.get("indent_date") and indent.get("created_at"):
        indent["indent_date"] = indent["created_at"][:10]
    li_rows = conn.execute(
        """SELECT li.*, d.name AS added_by_doctor_name,
                  d.signature_no_bg AS added_by_signature_no_bg,
                  d.signature_with_bg AS added_by_signature_with_bg
           FROM indent_line_items li
           JOIN doctors d ON d.id = li.doctor_id
           WHERE li.indent_id = ?
           ORDER BY li.id ASC""",
        (indent_id,),
    ).fetchall()
    indent["line_items"] = [dict(r) for r in li_rows]
    log_rows = conn.execute(
        "SELECT * FROM audit_logs WHERE indent_id = ? ORDER BY id ASC",
        (indent_id,),
    ).fetchall()
    indent["audit_logs"] = [dict(r) for r in log_rows]
    return indent


def add_audit(conn: DBConn, indent_id: int, role: str, name: str, action: str, details: str = ""):
    conn.execute(
        "INSERT INTO audit_logs (indent_id, actor_role, actor_name, action, details) VALUES (?, ?, ?, ?, ?)",
        (indent_id, role, name, action, details),
    )


class IndentHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def _send_json(self, data, code=200, set_cookie=None):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        if set_cookie is not None:
            self.send_header("Set-Cookie", set_cookie)
        self.end_headers()
        self.wfile.write(body)

    def _get_session(self):
        raw_cookie = self.headers.get("Cookie", "")
        if raw_cookie:
            c = SimpleCookie()
            c.load(raw_cookie)
            if "pmjay_session" in c:
                sess = verify_session_token(c["pmjay_session"].value)
                if sess:
                    return sess
        auth = self.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            return verify_session_token(auth[7:].strip())
        return None

    def _require_roles(self, allowed_roles):
        sess = self._get_session()
        if not sess:
            self._send_json({"error": "Authentication required. Please sign in or unlock your portal PIN."}, 401)
            return None
        role = sess.get("role")
        if role != "admin" and role not in allowed_roles:
            self._send_json({"error": "Insufficient permissions for this action."}, 403)
            return None
        return sess

    def _read_json(self):
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        raw = self.rfile.read(length).decode("utf-8")
        return json.loads(raw) if raw else {}

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)

        if path == "/api/bootstrap":
            conn = get_db()
            doctors = [dict(r) for r in conn.execute("SELECT id, slug, name, designation, reg_no, signature_with_bg, signature_no_bg FROM doctors WHERE is_active = 1 ORDER BY id ASC").fetchall()]
            items = [dict(r) for r in conn.execute("SELECT id, item_name, category, unit, mrp, approx_rate, is_returnable, is_mou_covered, source FROM master_items WHERE is_active = 1 ORDER BY item_name ASC").fetchall()]
            kits = [dict(r) for r in conn.execute("SELECT id, kit_name, procedure_type, description FROM surgery_kits WHERE is_active = 1 ORDER BY id ASC").fetchall()]
            for k in kits:
                k["items"] = [dict(r) for r in conn.execute(
                    "SELECT ki.item_id, ki.default_qty, mi.item_name, mi.unit, mi.approx_rate, mi.is_returnable, mi.is_mou_covered FROM kit_items ki JOIN master_items mi ON mi.id = ki.item_id WHERE ki.kit_id = ?",
                    (k["id"],),
                ).fetchall()]
            conn.close()
            return self._send_json({"doctors": doctors, "items": items, "kits": kits})

        if path == "/api/indents":
            conn = get_db()
            month = (qs.get("month") or [""])[0].strip()
            if month:
                rows = conn.execute("SELECT id FROM patient_indents WHERE indent_month = ? ORDER BY id DESC", (month,)).fetchall()
            else:
                rows = conn.execute("SELECT id FROM patient_indents ORDER BY id DESC").fetchall()
            out = [fetch_indent_full(conn, r["id"]) for r in rows]
            conn.close()
            return self._send_json({"indents": out})

        m = re.match(r"^/api/indents/(\d+)$", path)
        if m:
            conn = get_db()
            ind = fetch_indent_full(conn, int(m.group(1)))
            conn.close()
            if not ind:
                return self._send_json({"error": "Not found"}, 404)
            return self._send_json({"indent": ind})

        if path == "/api/export/csv":
            if not self._require_roles(("doctor", "supplier", "pmjay-admin")):
                return
            conn = get_db()
            month = (qs.get("month") or [""])[0].strip()
            where = "WHERE pi.indent_month = ?" if month else ""
            params = (month,) if month else ()
            rows = conn.execute(
                f"""SELECT pi.indent_month, pi.indent_date, pi.indent_code, pi.challan_no, pi.uhid,
                           pi.patient_type, pi.pmjay_id, pi.patient_name, pi.ward_ot, pi.procedure_name,
                           d.name AS doctor_name, pi.status, li.item_name_snapshot, li.unit_snapshot,
                           li.is_mou_covered, li.qty_requested, li.qty_issued, li.qty_returned, li.net_used,
                           li.rate_snapshot, li.patient_charge_rate, li.supplier_remark, pi.created_at
                    FROM patient_indents pi
                    JOIN doctors d ON d.id = pi.created_by_doctor_id
                    JOIN indent_line_items li ON li.indent_id = pi.id
                    {where}
                    ORDER BY pi.id DESC, li.id ASC""",
                params,
            ).fetchall()
            conn.close()
            buf = io.StringIO()
            w = csv.writer(buf)
            w.writerow(["Month", "Date", "Indent Code", "Challan No", "UHID", "Patient Type", "PM-JAY ID", "Patient Name", "Ward/OPD/OT", "Procedure", "Doctor", "Status", "Item Name", "Unit", "MOU Covered", "Req Qty", "Issued Qty", "Returned Qty", "Net Used", "Supplier Remark", "Rate", "Patient Charge Rate", "Est. Patient Charge", "Created At"])
            for r in rows:
                charge = round(r["net_used"] * r["patient_charge_rate"], 2) if r["patient_charge_rate"] is not None else ""
                w.writerow([r["indent_month"], r["indent_date"], r["indent_code"], r["challan_no"] or "", r["uhid"], r["patient_type"], r["pmjay_id"] or "", r["patient_name"], r["ward_ot"], r["procedure_name"] or "", r["doctor_name"], r["status"], r["item_name_snapshot"], r["unit_snapshot"], "Yes" if r["is_mou_covered"] else "No", r["qty_requested"], r["qty_issued"], r["qty_returned"], r["net_used"], r["supplier_remark"] or "", r["rate_snapshot"], r["patient_charge_rate"], charge, r["created_at"]])
            data = buf.getvalue().encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/csv; charset=utf-8")
            self.send_header("Content-Disposition", 'attachment; filename="gdch_indent_audit.csv"')
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        rel = path.lstrip("/")
        if rel == "" or rel == "index.html":
            target = PUBLIC_DIR / "index.html"
        elif rel.startswith("assets/"):
            target = ROOT / rel
        else:
            target = PUBLIC_DIR / rel

        target = target.resolve()
        if not (str(target).startswith(str(PUBLIC_DIR.resolve())) or str(target).startswith(str((ROOT / "assets").resolve()))):
            self.send_error(403)
            return
        if not target.exists() or not target.is_file():
            self.send_error(404)
            return
        ctype, _ = mimetypes.guess_type(str(target))
        content = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", ctype or "application/octet-stream")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_POST(self):
        path = urlparse(self.path).path
        data = self._read_json()
        conn = get_db()

        try:
            if path == "/api/auth/verify-pin":
                doc = conn.execute("SELECT * FROM doctors WHERE id = ? AND is_active = 1", (int(data.get("doctor_id", 0)),)).fetchone()
                pin = str(data.get("pin", "")).strip()
                if not doc or pin not in (doc["pin"], ADMIN_PIN):
                    return self._send_json({"ok": False, "error": "Invalid Resident PIN"}, 401)
                d = dict(doc)
                d.pop("pin", None)
                role = "admin" if pin == ADMIN_PIN else "doctor"
                tok = make_session_token(role, d["id"])
                cookie = f"pmjay_session={tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age={SESSION_TTL_SECONDS}"
                return self._send_json({"ok": True, "doctor": d}, set_cookie=cookie)

            if path == "/api/auth/change-pin":
                sess = self._require_roles(("doctor",))
                if not sess:
                    return
                doc_id = int(data.get("doctor_id", 0))
                if sess.get("role") != "admin" and sess.get("doctor_id") != doc_id:
                    return self._send_json({"ok": False, "error": "Cannot change another doctor's PIN"}, 403)
                old_pin = str(data.get("old_pin", "")).strip()
                new_pin = str(data.get("new_pin", "")).strip()
                if len(new_pin) < 4 or not new_pin.isdigit():
                    return self._send_json({"ok": False, "error": "New PIN must be 4-6 digits"}, 400)
                doc = conn.execute("SELECT * FROM doctors WHERE id = ? AND is_active = 1", (doc_id,)).fetchone()
                if not doc or (old_pin != doc["pin"] and old_pin != ADMIN_PIN):
                    return self._send_json({"ok": False, "error": "Current PIN is incorrect"}, 401)
                conn.execute("UPDATE doctors SET pin = ? WHERE id = ?", (new_pin, doc_id))
                conn.commit()
                return self._send_json({"ok": True})

            if path == "/api/auth/verify-role":
                role = str(data.get("role", "")).lower()
                pin = str(data.get("pin", "")).strip()
                granted_role = None
                if role == "admin" and pin == ADMIN_PIN:
                    granted_role = "admin"
                elif role == "pmjay-admin" and pin in (PMJAY_ADMIN_PIN, ADMIN_PIN):
                    granted_role = "pmjay-admin" if pin == PMJAY_ADMIN_PIN else "admin"
                elif role == "supplier" and pin in (SUPPLIER_PIN, ADMIN_PIN):
                    granted_role = "supplier" if pin == SUPPLIER_PIN else "admin"
                if granted_role:
                    tok = make_session_token(granted_role)
                    cookie = f"pmjay_session={tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age={SESSION_TTL_SECONDS}"
                    return self._send_json({"ok": True, "role": role}, set_cookie=cookie)
                return self._send_json({"ok": False, "error": "Invalid PIN"}, 401)

            if path == "/api/auth/logout":
                return self._send_json({"ok": True}, set_cookie="pmjay_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0")

            if path == "/api/items":
                if not self._require_roles(("doctor", "supplier")):
                    return
                name = str(data.get("item_name", "")).strip()
                if not name:
                    return self._send_json({"error": "item_name is required"}, 400)
                mrp = float(data["mrp"]) if data.get("mrp") not in (None, "") else None
                rate = float(data["approx_rate"]) if data.get("approx_rate") not in (None, "") else None
                ret = 1 if data.get("is_returnable", True) else 0
                mou = 1 if data.get("is_mou_covered", False) else 0
                pending_sup = bool(data.get("pending_supplier_naming", False))
                is_active = 0 if pending_sup else 1
                source = "Resident Custom (Pending Supplier)" if pending_sup else "Added via Portal"
                new_id = conn.insert_id(
                    "INSERT INTO master_items (item_name, category, unit, mrp, approx_rate, is_returnable, is_mou_covered, source, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    (name, str(data.get("category", "Surgical")).strip(), str(data.get("unit", "Pc")).strip(), mrp, rate, ret, mou, source, is_active),
                )
                conn.commit()
                row = dict(conn.execute("SELECT id, item_name, category, unit, mrp, approx_rate, is_returnable, is_mou_covered, source, is_active FROM master_items WHERE id = ?", (new_id,)).fetchone())
                return self._send_json({"item": row}, 201)

            if path == "/api/indents":
                if not self._require_roles(("doctor",)):
                    return
                doc_id = int(data.get("doctor_id", 0))
                uhid = str(data.get("uhid", "")).strip()
                pname = str(data.get("patient_name", "")).strip()
                ptype = str(data.get("patient_type", "PMJAY")).strip()
                if ptype not in ("PMJAY", "NON_PMJAY"):
                    ptype = "PMJAY"
                items = data.get("items", [])
                if not doc_id or not uhid or not pname or not items:
                    return self._send_json({"error": "doctor_id, uhid, patient_name, and items are required"}, 400)
                doc = conn.execute("SELECT id, name FROM doctors WHERE id = ?", (doc_id,)).fetchone()
                if not doc:
                    return self._send_json({"error": "Doctor not found"}, 404)
                now = datetime.now()
                code = f"IND-{now.strftime('%Y%m%d')}-{secrets.token_hex(2).upper()}"
                indent_id = conn.insert_id(
                    """INSERT INTO patient_indents
                       (indent_code, uhid, patient_type, pmjay_id, patient_name, patient_age, patient_sex, allergies, ward_ot, procedure_name, indent_month, indent_date, status, created_by_doctor_id)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?)""",
                    (
                        code,
                        uhid,
                        ptype,
                        str(data.get("pmjay_id", "")).strip() if ptype == "PMJAY" else "",
                        pname,
                        str(data.get("patient_age", "")).strip(),
                        str(data.get("patient_sex", "")).strip(),
                        str(data.get("allergies", "")).strip(),
                        str(data.get("ward_ot", "Ward")).strip() or "Ward",
                        str(data.get("procedure_name", "")).strip(),
                        now.strftime("%Y-%m"),
                        now.strftime("%Y-%m-%d"),
                        doc_id,
                    ),
                )
                for it in items:
                    m = conn.execute("SELECT id, item_name, unit, approx_rate, is_returnable, is_mou_covered, is_active FROM master_items WHERE id = ?", (int(it.get("item_id", 0)),)).fetchone()
                    if m:
                        p_rate = calc_patient_charge_rate(ptype, m["is_mou_covered"], m["approx_rate"])
                        needs_naming = 1 if m["is_active"] == 0 else 0
                        conn.execute(
                            """INSERT INTO indent_line_items
                               (indent_id, item_id, item_name_snapshot, unit_snapshot, rate_snapshot, patient_charge_rate, is_returnable, is_mou_covered, doctor_id, qty_requested, qty_issued, qty_returned, net_used, is_addon, needs_supplier_naming)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?)""",
                            (indent_id, m["id"], m["item_name"], m["unit"], m["approx_rate"], p_rate, m["is_returnable"], m["is_mou_covered"], doc_id, max(1, int(it.get("qty", 1))), needs_naming),
                        )
                add_audit(conn, indent_id, "Doctor", doc["name"], "INDENT_CREATED", f"Created {ptype} indent {code} for UHID {uhid}")
                conn.commit()
                return self._send_json({"indent": fetch_indent_full(conn, indent_id)}, 201)

            m = re.match(r"^/api/indents/(\d+)/(addon|issue|return|confirm-return|add-to-bill|close-bill|review-custom-item)$", path)
            if m:
                indent_id = int(m.group(1))
                action = m.group(2)
                doctor_actions = ("addon", "return")
                supplier_actions = ("issue", "confirm-return", "add-to-bill", "close-bill", "review-custom-item")
                if action in doctor_actions and not self._require_roles(("doctor",)):
                    return
                if action in supplier_actions and not self._require_roles(("supplier",)):
                    return
                indent = fetch_indent_full(conn, indent_id)
                if not indent:
                    return self._send_json({"error": "Indent not found"}, 404)
                if indent["status"] == "Billed_Closed":
                    return self._send_json({"error": "Indent folder is already Billed & Closed"}, 400)

                if action == "review-custom-item":
                    lid = int(data.get("line_item_id", 0))
                    review_act = str(data.get("action", "")).lower()
                    li = next((x for x in indent["line_items"] if int(x["id"]) == lid), None)
                    if not li:
                        return self._send_json({"error": "Line item not found"}, 404)
                    if review_act == "approve":
                        official_name = str(data.get("item_name", "")).strip()
                        if not official_name:
                            return self._send_json({"error": "Official Market Product Name is required"}, 400)
                        if data.get("approx_rate") in (None, ""):
                            return self._send_json({"error": "Rate is required when approving a custom item"}, 400)
                        official_rate = float(data["approx_rate"])
                        official_mrp = float(data["mrp"]) if data.get("mrp") not in (None, "") else official_rate
                        official_unit = str(data.get("unit", "")).strip() or li["unit_snapshot"]
                        official_cat = str(data.get("category", "")).strip() or "Surgical"
                        mou = 1 if data.get("is_mou_covered", li["is_mou_covered"]) else 0
                        p_rate = calc_patient_charge_rate(indent["patient_type"], mou, official_rate)
                        conn.execute(
                            "UPDATE master_items SET item_name = ?, category = ?, unit = ?, mrp = ?, approx_rate = ?, is_mou_covered = ?, is_active = 1, source = 'Supplier Verified' WHERE id = ?",
                            (official_name, official_cat, official_unit, official_mrp, official_rate, mou, li["item_id"]),
                        )
                        conn.execute(
                            "UPDATE indent_line_items SET item_name_snapshot = ?, unit_snapshot = ?, rate_snapshot = ?, is_mou_covered = ?, patient_charge_rate = ?, needs_supplier_naming = 0 WHERE id = ?",
                            (official_name, official_unit, official_rate, mou, p_rate, lid),
                        )
                        approved_row = dict(conn.execute("SELECT * FROM master_items WHERE id = ?", (li["item_id"],)).fetchone())
                        sync_item_to_master_json(approved_row)
                        add_audit(conn, indent_id, "Supplier", "Ranchhodrai Medical Store", "CUSTOM_ITEM_APPROVED", f"Mapped '{li['item_name_snapshot']}' -> '{official_name}' (Rs. {official_rate:.2f}) & added to Master List")
                    elif review_act == "disapprove":
                        reason = str(data.get("reason", "")).strip() or "Not available with supplier"
                        ch_no = li.get("challan_no") or indent.get("challan_no")
                        conn.execute(
                            "UPDATE indent_line_items SET qty_issued = 0, net_used = 0, needs_supplier_naming = 0, supplier_remark = ?, challan_no = COALESCE(challan_no, ?) WHERE id = ?",
                            (reason, ch_no, lid),
                        )
                        add_audit(conn, indent_id, "Supplier", "Ranchhodrai Medical Store", "CUSTOM_ITEM_DISAPPROVED", f"Disapproved '{li['item_name_snapshot']}': {reason}")
                    else:
                        return self._send_json({"error": "Invalid review action"}, 400)
                    conn.commit()
                    return self._send_json({"indent": fetch_indent_full(conn, indent_id)})

                if action == "addon":
                    doc_id = int(data.get("doctor_id", indent["created_by_doctor_id"]))
                    doc = conn.execute("SELECT id, name FROM doctors WHERE id = ?", (doc_id,)).fetchone()
                    added_names = []
                    for it in data.get("items", []):
                        mi = conn.execute("SELECT id, item_name, unit, approx_rate, is_returnable, is_mou_covered, is_active FROM master_items WHERE id = ?", (int(it.get("item_id", 0)),)).fetchone()
                        if mi:
                            p_rate = calc_patient_charge_rate(indent["patient_type"], mi["is_mou_covered"], mi["approx_rate"])
                            needs_naming = 1 if mi["is_active"] == 0 else 0
                            qty = max(1, int(it.get("qty", 1)))
                            conn.execute(
                                """INSERT INTO indent_line_items
                                   (indent_id, item_id, item_name_snapshot, unit_snapshot, rate_snapshot, patient_charge_rate, is_returnable, is_mou_covered, doctor_id, qty_requested, qty_issued, qty_returned, net_used, is_addon, needs_supplier_naming)
                                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 1, ?)""",
                                (indent_id, mi["id"], mi["item_name"], mi["unit"], mi["approx_rate"], p_rate, mi["is_returnable"], mi["is_mou_covered"], doc_id, qty, needs_naming),
                            )
                            added_names.append(f"{mi['item_name']} x{qty}")
                    conn.execute("UPDATE patient_indents SET status = 'Pending' WHERE id = ?", (indent_id,))
                    add_audit(conn, indent_id, "Doctor", doc["name"] if doc else "Resident", "ADDON_ADDED", "Added add-on items: " + (", ".join(added_names) or "items"))
                    conn.commit()
                    return self._send_json({"indent": fetch_indent_full(conn, indent_id)})

                if action == "issue":
                    issued_map = data.get("issued_qtys", {})
                    remarks_map = data.get("remarks", {})
                    trade_names = data.get("trade_names", {})
                    existing_primary = indent.get("challan_no")
                    new_challan = f"CH-{datetime.now().strftime('%Y%m%d')}-{secrets.token_hex(2).upper()}"
                    primary_challan = existing_primary or new_challan
                    unissued_items = [li for li in indent["line_items"] if not li.get("challan_no") and int(li.get("qty_issued") or 0) == 0]
                    is_addon_issue = bool(existing_primary)
                    target_items = unissued_items if is_addon_issue else indent["line_items"]
                    issue_challan_no = new_challan if (is_addon_issue and unissued_items) else primary_challan

                    for li in target_items:
                        lid = str(li["id"])
                        q_iss = max(0, int(issued_map.get(lid, li["qty_requested"])))
                        rem = str(remarks_map.get(lid, "")).strip()
                        if q_iss < li["qty_requested"] and not rem:
                            rem = f"{q_iss} only (partial)" if q_iss > 0 else "Out of stock"
                        net = max(0, q_iss - li["qty_returned"])

                        # If supplier provided official trade name for a custom resident item, promote it to master_items
                        tn = trade_names.get(lid)
                        if tn and li.get("needs_supplier_naming"):
                            official_name = str(tn.get("item_name", "")).strip() or li["item_name_snapshot"]
                            official_unit = str(tn.get("unit", "")).strip() or li["unit_snapshot"]
                            official_rate = float(tn["approx_rate"]) if tn.get("approx_rate") not in (None, "") else li["rate_snapshot"]
                            p_rate = calc_patient_charge_rate(indent["patient_type"], li["is_mou_covered"], official_rate)
                            conn.execute(
                                "UPDATE master_items SET item_name = ?, unit = ?, approx_rate = ?, is_active = 1, source = 'Supplier Verified' WHERE id = ?",
                                (official_name, official_unit, official_rate, li["item_id"]),
                            )
                            conn.execute(
                                "UPDATE indent_line_items SET item_name_snapshot = ?, unit_snapshot = ?, rate_snapshot = ?, patient_charge_rate = ?, needs_supplier_naming = 0 WHERE id = ?",
                                (official_name, official_unit, official_rate, p_rate, li["id"]),
                            )

                        conn.execute(
                            "UPDATE indent_line_items SET qty_issued = ?, net_used = ?, supplier_remark = ?, challan_no = ? WHERE id = ?",
                            (q_iss, net, rem, issue_challan_no, li["id"]),
                        )
                    has_unconfirmed_returns = any(int(li.get("qty_returned") or 0) > 0 for li in indent["line_items"]) and not indent.get("return_confirmed_at")
                    next_status = "Return_Pending" if has_unconfirmed_returns else "Issued"
                    conn.execute(
                        "UPDATE patient_indents SET status = ?, challan_no = ?, issued_at = datetime('now', 'localtime') WHERE id = ?",
                        (next_status, primary_challan, indent_id),
                    )
                    audit_msg = f"Issued add-on via separate Challan {issue_challan_no}" if (existing_primary and unissued_items) else f"Issued via Challan {issue_challan_no}"
                    add_audit(conn, indent_id, "Supplier", "Ranchhodrai Medical Store", "CHALLAN_ISSUED", audit_msg)
                    conn.commit()
                    return self._send_json({"indent": fetch_indent_full(conn, indent_id), "issued_challan_no": issue_challan_no})

                if action == "return":
                    ret_map = data.get("returned_qtys", {})
                    actor = str(data.get("actor_name", "Resident / OT Nurse")).strip()
                    has_ret = False
                    has_unissued_addon = False
                    for li in indent["line_items"]:
                        q_iss = int(li["qty_issued"])
                        if q_iss == 0 and int(li["qty_requested"]) > 0 and not (li.get("supplier_remark") or "").strip():
                            has_unissued_addon = True
                        lid_str = str(li["id"])
                        if lid_str in ret_map:
                            q_ret = max(0, min(q_iss, int(ret_map[lid_str])))
                            net = max(0, q_iss - q_ret)
                            conn.execute("UPDATE indent_line_items SET qty_returned = ?, net_used = ? WHERE id = ?", (q_ret, net, li["id"]))
                        else:
                            q_ret = int(li["qty_returned"] or 0)
                        if q_ret > 0:
                            has_ret = True
                    ret_challan_no = indent.get("return_challan_no")
                    if has_ret and not ret_challan_no:
                        ret_challan_no = f"RET-{datetime.now().strftime('%Y%m%d')}-{secrets.token_hex(2).upper()}"
                    if indent["status"] == "Pending" and has_unissued_addon:
                        nxt = "Pending"
                    else:
                        nxt = "Return_Pending" if has_ret else "Ready_To_Bill"
                    conn.execute(
                        "UPDATE patient_indents SET status = ?, return_challan_no = ?, returned_at = datetime('now', 'localtime') WHERE id = ?",
                        (nxt, ret_challan_no, indent_id),
                    )
                    add_audit(conn, indent_id, "Doctor", actor, "RETURN_SUBMITTED", f"Return Challan {ret_challan_no} logged" if has_ret else "All issued items consumed (0 returns)")
                    conn.commit()
                    return self._send_json({"indent": fetch_indent_full(conn, indent_id)})

                if action == "confirm-return":
                    for li in indent["line_items"]:
                        net = max(0, int(li["qty_issued"]) - int(li["qty_returned"]))
                        conn.execute(
                            "UPDATE indent_line_items SET net_used = ?, added_to_bill = CASE WHEN qty_issued > 0 THEN 1 ELSE added_to_bill END WHERE id = ?",
                            (net, li["id"]),
                        )
                    conn.execute("UPDATE patient_indents SET status = 'Ready_To_Bill', return_confirmed_at = datetime('now', 'localtime') WHERE id = ?", (indent_id,))
                    add_audit(conn, indent_id, "Supplier", "Ranchhodrai Medical Store", "RETURN_CONFIRMED", "Supplier confirmed returned stock received & updated cumulative bill")
                    conn.commit()
                    return self._send_json({"indent": fetch_indent_full(conn, indent_id)})

                if action == "add-to-bill":
                    if indent["status"] == "Pending":
                        return self._send_json({"error": "Issue the pending challan items before adding to bill"}, 400)
                    missing_rate = [
                        li["item_name_snapshot"]
                        for li in indent["line_items"]
                        if int(li.get("qty_issued") or 0) > 0 and max(0, int(li["qty_issued"]) - int(li["qty_returned"])) > 0 and (li.get("needs_supplier_naming") or li.get("rate_snapshot") is None)
                    ]
                    if missing_rate:
                        return self._send_json({"error": f"Set Market Name & Rate first for: {', '.join(missing_rate)}"}, 400)
                    for li in indent["line_items"]:
                        net = max(0, int(li["qty_issued"]) - int(li["qty_returned"]))
                        conn.execute(
                            "UPDATE indent_line_items SET net_used = ?, added_to_bill = CASE WHEN qty_issued > 0 THEN 1 ELSE added_to_bill END WHERE id = ?",
                            (net, li["id"]),
                        )
                    conn.execute("UPDATE patient_indents SET status = 'Ready_To_Bill' WHERE id = ?", (indent_id,))
                    add_audit(conn, indent_id, "Supplier", "Ranchhodrai Medical Store", "ADDED_TO_BILL", "Approved issued challan items into cumulative bill (returns omitted)")
                    conn.commit()
                    return self._send_json({"indent": fetch_indent_full(conn, indent_id)})

                if action == "close-bill":
                    if indent["status"] != "Ready_To_Bill":
                        return self._send_json({"error": "Approve & add to bill (Ready_To_Bill) before closing final bill"}, 400)
                    missing_rate = [
                        li["item_name_snapshot"]
                        for li in indent["line_items"]
                        if int(li.get("qty_issued") or 0) > 0 and max(0, int(li["qty_issued"]) - int(li["qty_returned"])) > 0 and (li.get("needs_supplier_naming") or li.get("rate_snapshot") is None)
                    ]
                    if missing_rate:
                        return self._send_json({"error": f"Set Market Name & Rate first for: {', '.join(missing_rate)}"}, 400)
                    note = str(data.get("supplier_note", "Handed to supplier GST billing")).strip()
                    for li in indent["line_items"]:
                        net = max(0, int(li["qty_issued"]) - int(li["qty_returned"]))
                        conn.execute(
                            "UPDATE indent_line_items SET net_used = ?, added_to_bill = CASE WHEN qty_issued > 0 THEN 1 ELSE added_to_bill END WHERE id = ?",
                            (net, li["id"]),
                        )
                    conn.execute(
                        "UPDATE patient_indents SET status = 'Billed_Closed', supplier_note = ?, closed_at = datetime('now', 'localtime') WHERE id = ?",
                        (note, indent_id),
                    )
                    add_audit(conn, indent_id, "Supplier", "Ranchhodrai Medical Store", "FOLDER_CLOSED", note)
                    conn.commit()
                    return self._send_json({"indent": fetch_indent_full(conn, indent_id)})

            return self._send_json({"error": "Not found"}, 404)
        finally:
            conn.close()


def main():
    init_db()
    host = "0.0.0.0" if os.environ.get("PORT") else "127.0.0.1"
    port = int(os.environ.get("PORT", "8080"))
    print(f"GDCH Digital Indent System running at http://{host}:{port} (DB: {DB_PATH})")
    ThreadingHTTPServer((host, port), IndentHandler).serve_forever()


if __name__ == "__main__":
    main()
