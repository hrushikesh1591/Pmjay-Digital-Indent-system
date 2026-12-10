"""Combine Ranchhodrai Rate Quotation (Excel 01.07.2026) and Photographed Rate List (05.12.2025)
into a single deduplicated master item catalog:
- data/master_items.json
- data/master_items.csv
"""

import csv
import json
from pathlib import Path
import openpyxl

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)

# 54 items transcribed from WhatsApp Image 2026-12-03 at 12.36.57 PM.jpeg & 12.36.58 PM.jpeg
PHOTO_ITEMS = [
    ("Yankauer suction set", "Surgical", "Pc", 584.0, 323.0, True),
    ("Cautery pencil", "Surgical", "Pc", 1260.0, 297.0, True),
    ("Cautery tip cleaning pad", "Surgical", "Pc", None, None, True),
    ("Dynaplast", "Surgical", "Roll", 1620.0, 552.0, True),
    ("Crepe bandage", "Surgical", "Roll", 200.0, 102.0, True),
    ("Micropore 1 inch", "Surgical", "Roll", 135.0, 68.0, True),
    ("Micropore 3 inch", "Surgical", "Roll", 369.0, 153.0, True),
    ("Transpore 1 inch", "Surgical", "Roll", 213.0, 72.0, True),
    ("Tegaderm", "Surgical", "Pc", 272.0, 231.0, True),
    ("2304 Vicryl suture", "Suture", "Foil", 628.0, 533.8, True),
    ("2437 Vicryl suture", "Suture", "Foil", 708.0, 601.8, True),
    ("2328 Vicryl suture", "Suture", "Foil", 1002.0, 851.7, True),
    ("2382 Vicryl suture", "Suture", "Foil", 1020.0, 867.0, True),
    ("2465 Vicryl suture", "Suture", "Foil", 592.0, 465.0, True),
    ("2-0 Ethilon", "Suture", "Foil", 302.0, 256.7, True),
    ("3-0 Ethilon", "Suture", "Foil", 222.0, 188.7, True),
    ("4-0 Ethilon", "Suture", "Foil", 433.0, 368.05, True),
    ("5-0 Ethilon", "Suture", "Foil", 356.0, 301.0, True),
    ("6-0 Ethilon", "Suture", "Foil", None, None, True),
    ("2-0 Prolene", "Suture", "Foil", 427.0, 362.95, True),
    ("3-0 Prolene", "Suture", "Foil", 470.0, 380.0, True),
    ("4-0 Prolene", "Suture", "Foil", 470.0, 399.5, True),
    ("5-0 Prolene", "Suture", "Foil", 603.0, 510.0, True),
    ("6-0 Prolene", "Suture", "Foil", 603.0, 485.0, True),
    ("2-0 Silk suture", "Suture", "Foil", 915.0, None, True),
    ("Surgicel", "Surgical", "Pc", 1944.0, 1652.4, True),
    ("Bone wax", "Surgical", "Pc", 221.0, 187.85, True),
    ("Collagen membrane", "Surgical", "Pc", None, None, True),
    ("Tab Flammar 3D", "Medication", "Strip", None, None, True),
    ("Tab Chymoral Forte", "Medication", "Strip", 467.8, 410.0, True),
    ("Tab Neurek M", "Medication", "Strip", None, None, True),
    ("Inj Dynapar 75mg", "Medication", "Amp", 43.56, 35.66, True),
    ("Inj Dexona 8mg", "Medication", "Vial", 11.59, 9.85, True),
    ("Inj Triamcinolone 40mg", "Medication", "Vial", 205.64, 169.0, True),
    ("Inj Scoline (Succinylcholine)", "Medication", "Vial", 54.7, 46.45, False),
    ("Inj Neostigmine", "Medication", "Amp", 28.0, 23.8, True),
    ("Kenacort gel", "Medication", "Tube", 170.34, 144.0, True),
    ("Placentrex gel", "Medication", "Tube", 202.22, 170.0, True),
    ("Amphotericin gel", "Medication", "Tube", 433.0, 368.45, True),
    ("Ciprofloxacin eye ointment", "Medication", "Tube", 14.4, 12.24, True),
    ("Medimop", "Surgical", "Pack", 145.0, 123.25, True),
    ("Gamjee roll", "Surgical", "Roll", 450.0, 382.5, True),
    ("Epidural catheter", "Surgical", "Pc", 511.0, 434.0, True),
    ("No. 12 suction drain", "Surgical", "Pc", 629.0, 395.0, True),
    ("No. 8 suction drain", "Surgical", "Pc", 629.0, 323.0, True),
    ("IOBAN", "Surgical", "Pc", 1870.0, 1590.0, True),
    ("Ligature clips", "Surgical", "Pack", None, None, True),
    ("Surgical scale and marker", "Surgical", "Pc", 356.0, 212.5, True),
    ("50ml Luer lock syringe", "Surgical", "Pc", 199.0, 169.15, True),
    ("20ml Luer lock syringe", "Surgical", "Pc", 52.0, 27.2, True),
    ("10ml Luer lock syringe", "Surgical", "Pc", 47.0, 39.95, True),
    ("5ml Luer lock syringe", "Surgical", "Pc", 26.0, 24.22, True),
    ("Inj Viscosafe (Sodium hyaluronate)", "Medication", "Syringe", 919.8, 785.0, False),
    ("Haemlock (Themiseal - 1% Feracryllium)", "Medication", "Bottle", 541.42, 475.0, True),
    # Added from Ranchhodrai supplier invoices (08.12.2026) — duplicates excluded
    ("8-0 Prolene (W8703)", "Suture", "Foil", 1630.0, None, True),
    ("RAE North 6.5mm Cuffed ET Tube", "Surgical", "Pc", 2108.0, None, True),
    ("RAE North 7.0mm Cuffed ET Tube", "Surgical", "Pc", 2108.0, None, True),
    ("RAE North 7.5mm Cuffed ET Tube", "Surgical", "Pc", 2108.0, None, True),
    ("Reinforced ET Tube 5.0mm Cuffed", "Surgical", "Pc", 2209.0, None, True),
    ("Reinforced ET Tube 5.5mm Cuffed", "Surgical", "Pc", 2209.0, None, True),
    ("Reinforced ET Tube 6.5mm Cuffed", "Surgical", "Pc", 2300.0, None, True),
    ("Reinforced ET Tube 7.0mm Cuffed", "Surgical", "Pc", 2300.0, None, True),
    ("Reinforced ET Tube 7.5mm Cuffed", "Surgical", "Pc", 2300.0, None, True),
    ("Reinforced ET Tube 8.0mm Cuffed", "Surgical", "Pc", 2300.0, None, True),
    ("Tracheostomy Tube 6.0mm Cuffed", "Surgical", "Pc", 1898.0, None, True),
    ("Tracheostomy Tube 6.5mm Cuffed", "Surgical", "Pc", 1898.0, None, True),
    ("Tracheostomy Tube 7.5mm Cuffed", "Surgical", "Pc", 1898.0, None, True),
    ("Flexi Mask Adult (RMS)", "Surgical", "Pc", 368.0, None, True),
    ("Disposable Needle 18G x 1.5\"", "Surgical", "Box", 338.0, None, True),
    ("Power Drool / Suction Tubing (RMS)", "Surgical", "Pc", 322.0, None, True),
    ("Micro Guard Filter (RMS)", "Surgical", "Pc", 1427.0, None, True),
    ("Scalp Vein Set 22G (Unolock)", "Surgical", "Pc", 21.99, None, True),
    ("Romolene Suction Catheter 14FG", "Surgical", "Pc", 79.5, None, True),
    # Added from dealer Excel & note photos (10.12.2026) — duplicates excluded
    ("Oncomil Protein Powder", "Medication", "Pack", None, None, True),
    ("Budecort 0.5mg Respule", "Medication", "Resp", None, None, True),
    ("Flexi Mask Child (RMS)", "Surgical", "Pc", 336.0, None, True),
    ("Reinforced ET Tube 6.0mm Cuffed", "Surgical", "Pc", 2300.0, None, True),
    ("Corrugated Drainage Sheet (RMS)", "Surgical", "Pc", 73.0, None, True),
    ("Micropore 2 inch", "Surgical", "Roll", None, None, True),
    ("RAE North 5.0mm Cuffed ET Tube", "Surgical", "Pc", 2108.0, None, True),
    ("RAE North 5.5mm Cuffed ET Tube", "Surgical", "Pc", 2108.0, None, True),
    ("RAE North 6.0mm Cuffed ET Tube", "Surgical", "Pc", 2108.0, None, True),
    ("RAE North 8.0mm Cuffed ET Tube", "Surgical", "Pc", 2108.0, None, True),
    ("Endotracheal Tube Cuffed 6.0mm", "Surgical", "Pc", 437.0, None, True),
    ("Endotracheal Tube Cuffed 6.5mm", "Surgical", "Pc", 437.0, None, True),
    ("Endotracheal Tube Cuffed 7.0mm", "Surgical", "Pc", 437.0, None, True),
    ("Endotracheal Tube Cuffed 7.5mm", "Surgical", "Pc", 437.0, None, True),
    ("Endotracheal Tube Cuffed 8.0mm", "Surgical", "Pc", 437.0, None, True),
    ("Endotracheal Tube Cuffed 8.5mm", "Surgical", "Pc", 437.0, None, True),
    ("Trachea Tee Plus Oxygen Recovery Kit", "Surgical", "Pc", 446.0, None, True),
    ("Tracheostomy Tube 7.0mm Cuffed", "Surgical", "Pc", 1953.0, None, True),
    ("Tracheostomy Tube 8.0mm Cuffed", "Surgical", "Pc", 1953.0, None, True),
    ("Romovac Suction Drain No. 10", "Surgical", "Pc", 1169.0, None, True),
    ("Romovac Suction Drain No. 14", "Surgical", "Pc", 1169.0, None, True),
    ("Romovac Suction Drain No. 16", "Surgical", "Pc", 1169.0, None, True),
    ("Romolene Ryles Tube 16FG", "Surgical", "Pc", 86.0, None, True),
    ("Extension Tube 100cm", "Surgical", "Pc", 560.0, None, True),
    ("Merocel Nasal Dressing 8cm", "Surgical", "Pc", None, None, True),
    ("Inj Pyrolate 10ml (Glycopyrrolate)", "Medication", "Vial", 144.8, None, True),
    ("5-0 Vicryl Rapide (W9915)", "Suture", "Foil", 938.0, None, True),
    ("2-0 PDS II (W9133)", "Suture", "Foil", 1110.0, None, True),
    ("5-0 PDS II (Z1013)", "Suture", "Foil", 881.0, None, True),
    ("6-0 PDS II (W9093)", "Suture", "Foil", 1121.0, None, True),
    ("6-0 Vicryl (2670)", "Suture", "Foil", 1302.0, None, True),
    ("8-0 Ethilon (3708)", "Suture", "Foil", 880.0, None, True),
    ("7-0 Prolene (8704)", "Suture", "Foil", 1303.0, None, True),
    ("3-0 Mersilk (5028P)", "Suture", "Foil", 228.0, None, True),
    ("Turbocort Oral Paste", "Medication", "Tube", 151.5, None, True),
    ("Inj Levera (Levetiracetam)", "Medication", "Vial", 123.74, None, True),
    ("Arch Bar 30cm", "Surgical", "Pc", None, None, True),
    ("Inj Heparin 5000 IU", "Medication", "Vial", 113.0, None, True),
    ("Inj Heparin 25000 IU", "Medication", "Vial", 322.0, None, True),
    ("Inj Loxicard (Lignocaine)", "Medication", "Vial", 55.48, None, True),
    ("Inj Paparin (Papaverine)", "Medication", "Amp", 29.0, None, True),
]

# Map equivalent names between Dec 2025 photo and July 2026 Excel to avoid duplicates
ALIAS_MAP = {
    "chymoral fort tab 20 pack": "Tab Chymoral Forte",
    "flamar 3d tab": "Tab Flammar 3D",
    "inj triamcinolone 40mg": "Inj Triamcinolone 40mg",
    "inj neostigmine 5ml": "Inj Neostigmine",
    "ciplox eye ointment": "Ciprofloxacin eye ointment",
}


def infer_category_and_unit(name: str) -> tuple[str, str, bool]:
    low = name.lower()
    if any(k in low for k in ["syrup", "drop", "ointment", "gel", "powder", "glycerine", "saline", "alkalizer", "peta", "pet safa"]):
        unit = "Bottle" if ("syrup" in low or "drop" in low or "saline" in low or "alkalizer" in low) else "Tube"
        if "powder" in low or "pet safa" in low:
            unit = "Pack"
        return "Medication", unit, True
    if "inj" in low or "amphotericin" in low or "lmwx" in low:
        return "Medication", "Vial", ("amphotericin" not in low)
    if "tab" in low:
        return "Medication", "Strip", True
    if "nebulizer" in low:
        return "Medication", "Pack", True
    return "Medication", "Pc", True


def main():
    items_by_key: dict[str, dict] = {}

    for name, cat, unit, mrp, rate, ret in PHOTO_ITEMS:
        key = name.lower().strip()
        items_by_key[key] = {
            "item_name": name,
            "category": cat,
            "unit": unit,
            "mrp": mrp,
            "approx_rate": rate,
            "is_returnable": ret,
            "is_mou_covered": False,
            "source": "Rate Quotation Photo (05.12.2025)",
        }

    wb = openpyxl.load_workbook(ROOT / "Ranchhodrai Rate Quotation 01.07.2026 - Three all.xlsx", data_only=True)
    ws = wb["RMS"]
    for r in range(18, ws.max_row + 1):
        sr = ws.cell(r, 1).value
        name = ws.cell(r, 2).value
        if not name:
            continue
        name = str(name).strip()
        mrp = ws.cell(r, 3).value
        rms_rate = ws.cell(r, 4).value
        mrp_val = round(float(mrp), 2) if isinstance(mrp, (int, float)) else None
        rate_val = round(float(rms_rate), 2) if isinstance(rms_rate, (int, float)) else None

        canonical = ALIAS_MAP.get(name.lower(), name)
        key = canonical.lower()
        if key in items_by_key:
            # Update with newer 01.07.2026 Excel rates if present
            if mrp_val is not None:
                items_by_key[key]["mrp"] = mrp_val
            if rate_val is not None:
                items_by_key[key]["approx_rate"] = rate_val
            items_by_key[key]["source"] += " + Excel (01.07.2026)"
            items_by_key[key]["is_mou_covered"] = True
        else:
            cat, unit, ret = infer_category_and_unit(name)
            items_by_key[key] = {
                "item_name": canonical,
                "category": cat,
                "unit": unit,
                "mrp": mrp_val,
                "approx_rate": rate_val,
                "is_returnable": ret,
                "is_mou_covered": True,
                "source": "Excel Quotation (01.07.2026)",
            }

    catalog = []
    for idx, item in enumerate(items_by_key.values(), start=1):
        item_rec = {"id": idx, **item}
        catalog.append(item_rec)

    with open(DATA_DIR / "master_items.json", "w", encoding="utf-8") as f:
        json.dump(catalog, f, indent=2)

    with open(DATA_DIR / "master_items.csv", "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=["id", "item_name", "category", "unit", "mrp", "approx_rate", "is_returnable", "is_mou_covered", "source"],
        )
        writer.writeheader()
        writer.writerows(catalog)

    print(f"Combined {len(catalog)} unique items into data/master_items.json and data/master_items.csv")


if __name__ == "__main__":
    main()
