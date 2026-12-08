"""Generate database/seed.sql for Hostinger MySQL from JSON data files."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
OUT = ROOT / "database" / "seed.sql"


def sql_str(val) -> str:
    if val is None:
        return "NULL"
    s = str(val).replace("\\", "\\\\").replace("'", "''")
    return f"'{s}'"


def main():
    doctors = json.loads((DATA / "doctors.json").read_text(encoding="utf-8"))
    items = json.loads((DATA / "master_items.json").read_text(encoding="utf-8"))
    kits = json.loads((DATA / "surgery_kits.json").read_text(encoding="utf-8"))

    # Standard bcrypt-compatible or SHA256-free placeholder; PHP password_hash('1234', PASSWORD_BCRYPT)
    # Precomputed bcrypt hash for '1234'
    default_hash = "DEFAULT_1234"

    lines = [
        "-- Seed Data for PM-JAY Digital Indent System",
        "-- Default PIN for all resident doctors: 1234",
        "",
    ]

    for d in doctors:
        lines.append(
            f"INSERT INTO doctors (id, slug, name, designation, reg_no, pin_hash, signature_with_bg, signature_no_bg) VALUES ("
            f"{d['id']}, {sql_str(d['slug'])}, {sql_str(d['name'])}, {sql_str(d['designation'])}, {sql_str(d['reg_no'])}, "
            f"{sql_str(default_hash)}, {sql_str(d['signature_with_bg'])}, {sql_str(d['signature_no_bg'])}) "
            f"ON DUPLICATE KEY UPDATE name=VALUES(name), signature_with_bg=VALUES(signature_with_bg), signature_no_bg=VALUES(signature_no_bg);"
        )

    lines.append("")
    item_id_by_name = {}
    for it in items:
        item_id_by_name[it["item_name"].lower()] = it["id"]
        mrp = "NULL" if it["mrp"] is None else str(it["mrp"])
        rate = "NULL" if it["approx_rate"] is None else str(it["approx_rate"])
        ret = 1 if it["is_returnable"] else 0
        mou = 1 if it.get("is_mou_covered") else 0
        lines.append(
            f"INSERT INTO master_items (id, item_name, category, unit, mrp, approx_rate, is_returnable, is_mou_covered, source) VALUES ("
            f"{it['id']}, {sql_str(it['item_name'])}, {sql_str(it['category'])}, {sql_str(it['unit'])}, {mrp}, {rate}, {ret}, {mou}, {sql_str(it['source'])}) "
            f"ON DUPLICATE KEY UPDATE approx_rate=VALUES(approx_rate), mrp=VALUES(mrp), is_mou_covered=VALUES(is_mou_covered);"
        )

    lines.append("")
    for kit in kits:
        lines.append(
            f"INSERT INTO surgery_kits (id, kit_name, procedure_type, description) VALUES ("
            f"{kit['id']}, {sql_str(kit['kit_name'])}, {sql_str(kit['procedure_type'])}, {sql_str(kit['description'])}) "
            f"ON DUPLICATE KEY UPDATE kit_name=VALUES(kit_name);"
        )
        for ki in kit["items"]:
            iid = item_id_by_name.get(ki["item_name"].lower())
            if iid:
                lines.append(
                    f"INSERT INTO kit_items (kit_id, item_id, default_qty) VALUES ({kit['id']}, {iid}, {ki['qty']});"
                )

    OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Generated {OUT} ({len(doctors)} doctors, {len(items)} items, {len(kits)} kits)")


if __name__ == "__main__":
    main()
