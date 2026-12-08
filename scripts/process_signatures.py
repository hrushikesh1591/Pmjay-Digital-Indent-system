"""Extract and normalize resident doctor blue-ink signatures into uniform black-ink PNGs.

Produces two versions per doctor:
- assets/signatures/with_bg/<slug>.png  (pure white #FFFFFF background, black ink)
- assets/signatures/no_bg/<slug>.png    (transparent RGBA background, black ink)
Plus assets/signatures/preview_sheet.png for visual verification.
"""

import json
from pathlib import Path
import cv2
import numpy as np
from PIL import Image, ImageOps
import pymupdf

ROOT = Path(__file__).resolve().parent.parent
OUT_WITH_BG = ROOT / "assets" / "signatures" / "with_bg"
OUT_NO_BG = ROOT / "assets" / "signatures" / "no_bg"
OUT_WITH_BG.mkdir(parents=True, exist_ok=True)
OUT_NO_BG.mkdir(parents=True, exist_ok=True)


def load_image_exif(img_path: Path) -> np.ndarray:
    with Image.open(img_path) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        return cv2.cvtColor(np.array(im), cv2.COLOR_RGB2BGR)


def load_pdf_page(pdf_path: Path, page_idx: int = 0, dpi: int = 300) -> np.ndarray:
    doc = pymupdf.open(str(pdf_path))
    page = doc[page_idx]
    zoom = dpi / 72.0
    pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
    img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, 3)
    return cv2.cvtColor(img, cv2.COLOR_RGB2BGR)


def crop_rel(img: np.ndarray, y1: float, y2: float, x1: float, x2: float) -> np.ndarray:
    h, w = img.shape[:2]
    return img[int(h * y1):int(h * y2), int(w * x1):int(w * x2)]


def normalize_signature(
    bgr: np.ndarray,
    bg_cutoff: float = 212.0,
    ink_cutoff: float = 135.0,
    min_component_area: int = 15,
    target_height: int = 220,
    pad: int = 20,
) -> tuple[np.ndarray, np.ndarray]:
    """Normalize blue-ink signature on paper to uniform black ink (with_bg, no_bg)."""
    # Red channel gives strongest contrast for blue ink on white/gray paper
    red = bgr[:, :, 2].astype(np.float32)
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY).astype(np.float32)
    ch = 0.65 * red + 0.35 * gray

    # Estimate uneven paper illumination using large morphological closing
    k = max(51, (min(ch.shape) // 8) | 1)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    bg = cv2.morphologyEx(ch, cv2.MORPH_CLOSE, kernel)
    bg = cv2.GaussianBlur(bg, (31, 31), 0)

    # Flatten illumination
    flat = np.clip((ch / np.maximum(bg, 1.0)) * 255.0, 0, 255)

    # Soft anti-aliased alpha mask: 0 = paper, 1 = ink (higher power keeps strokes thin & crisp)
    alpha = np.clip((bg_cutoff - flat) / (bg_cutoff - ink_cutoff), 0.0, 1.0)
    alpha = np.power(alpha, 1.35)

    # Remove tiny isolated dust specks
    binary = (alpha > 0.18).astype(np.uint8)
    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(binary, connectivity=8)
    clean_mask = np.zeros_like(binary, dtype=np.float32)
    for lbl in range(1, num_labels):
        if stats[lbl, cv2.CC_STAT_AREA] >= min_component_area:
            clean_mask[labels == lbl] = 1.0

    alpha = alpha * clean_mask
    alpha[alpha < 0.08] = 0.0

    # Tight bounding box around ink
    ys, xs = np.where(alpha > 0.1)
    if len(ys) == 0:
        raise ValueError("No ink strokes detected in cropped signature region")
    y0, y1 = max(0, ys.min() - 4), min(alpha.shape[0], ys.max() + 5)
    x0, x1 = max(0, xs.min() - 4), min(alpha.shape[1], xs.max() + 5)
    alpha_crop = alpha[y0:y1, x0:x1]

    # Resize proportionally to uniform ink height
    ink_h = target_height - 2 * pad
    ch_h, ch_w = alpha_crop.shape
    scale = ink_h / float(ch_h)
    new_w = max(1, int(round(ch_w * scale)))
    alpha_resized = cv2.resize(alpha_crop, (new_w, ink_h), interpolation=cv2.INTER_AREA)

    # Pad uniformly
    alpha_padded = np.pad(alpha_resized, ((pad, pad), (pad, pad)), mode="constant", constant_values=0.0)

    # Build with_bg (BGR, white background, rich black ink #0B0F19 -> near pure black)
    ink_val = np.clip((1.0 - alpha_padded) * 255.0, 0, 255).astype(np.uint8)
    with_bg = np.stack([ink_val, ink_val, ink_val], axis=-1)

    # Build no_bg (BGRA, pure black RGB=(0,0,0), alpha=ink opacity)
    h_out, w_out = alpha_padded.shape
    no_bg = np.zeros((h_out, w_out, 4), dtype=np.uint8)
    no_bg[:, :, 3] = np.clip(alpha_padded * 255.0, 0, 255).astype(np.uint8)

    return with_bg, no_bg


def main():
    scan_sheet = load_image_exif(ROOT / "Scan_20261207_105433.jpg")
    img_bhavesh = load_image_exif(ROOT / "20261207_170804 (1).jpg")
    img_shlok = load_image_exif(ROOT / "20261207_170809.jpg")
    img_hari = load_image_exif(ROOT / "Scan_20261207_110536.jpg")
    img_dhruvi = load_image_exif(ROOT / "20261207_105844.jpg")
    img_nagmani = load_pdf_page(ROOT / "signature.pdf", 0, dpi=300)

    # Define exact ROIs for each of the 11 resident doctors
    # (slug, display_name, roi, bg_cutoff, ink_cutoff, min_area)
    roi_bhavesh = cv2.rotate(crop_rel(img_bhavesh, 0.25, 0.65, 0.35, 0.72), cv2.ROTATE_90_COUNTERCLOCKWISE)
    roi_shlok = cv2.rotate(crop_rel(img_shlok, 0.36, 0.62, 0.35, 0.68), cv2.ROTATE_90_COUNTERCLOCKWISE)
    specs = [
        ("bhavesh", "Dr. Bhavesh", roi_bhavesh, 192.0, 125.0, 45),
        ("shameen_anwar", "Dr. Shameen Anwar", crop_rel(scan_sheet, 0.10, 0.185, 0.33, 0.60), 212.0, 135.0, 15),
        ("khushbu_makwana", "Dr. Khushbu Makwana", crop_rel(scan_sheet, 0.19, 0.26, 0.35, 0.60), 212.0, 135.0, 15),
        ("shlok_batra", "Dr. Shlok Batra", roi_shlok, 195.0, 125.0, 45),
        ("ovesh_shekh", "Dr. Ovesh Shekh", crop_rel(scan_sheet, 0.33, 0.40, 0.36, 0.58), 212.0, 135.0, 15),
        ("sudharshan_vp", "Dr. Sudharshan VP", crop_rel(scan_sheet, 0.50, 0.59, 0.36, 0.60), 212.0, 135.0, 15),
        ("aalek_kharvad", "Dr. Aalek Kharvad", crop_rel(scan_sheet, 0.62, 0.71, 0.36, 0.65), 212.0, 135.0, 15),
        ("parul_garnayak", "Dr. Parul Garnayak", crop_rel(scan_sheet, 0.79, 0.89, 0.33, 0.62), 212.0, 135.0, 15),
        ("hariprasath", "Dr. Hariprasath", crop_rel(img_hari, 0.15, 0.82, 0.05, 0.92), 212.0, 135.0, 15),
        ("dhruvi_panchal", "Dr. Dhruvi Panchal", crop_rel(img_dhruvi, 0.08, 0.86, 0.05, 0.90), 185.0, 120.0, 50),
        ("nagmani_kumar", "Dr. Nagmani Kumar", crop_rel(img_nagmani, 0.25, 0.55, 0.35, 0.86), 205.0, 130.0, 20),
    ]

    manifest = []
    preview_tiles = []

    for slug, display_name, roi, bg_cut, ink_cut, min_area in specs:
        with_bg, no_bg = normalize_signature(roi, bg_cutoff=bg_cut, ink_cutoff=ink_cut, min_component_area=min_area)
        p_with = OUT_WITH_BG / f"{slug}.png"
        p_no = OUT_NO_BG / f"{slug}.png"
        cv2.imwrite(str(p_with), with_bg)
        cv2.imwrite(str(p_no), no_bg)
        manifest.append({
            "slug": slug,
            "name": display_name,
            "with_bg": f"assets/signatures/with_bg/{slug}.png",
            "no_bg": f"assets/signatures/no_bg/{slug}.png",
            "width": int(with_bg.shape[1]),
            "height": int(with_bg.shape[0]),
        })

        # Create labeled tile for preview sheet
        tile_w = 520
        tile_h = 260
        tile = np.full((tile_h, tile_w, 3), 245, dtype=np.uint8)
        # Paste with_bg centered
        sh, sw = with_bg.shape[:2]
        if sw > tile_w - 20:
            scale = (tile_w - 20) / sw
            resized = cv2.resize(with_bg, (tile_w - 20, int(sh * scale)), interpolation=cv2.INTER_AREA)
        else:
            resized = with_bg
        rh, rw = resized.shape[:2]
        y_off = 36 + max(0, (tile_h - 44 - rh) // 2)
        x_off = (tile_w - rw) // 2
        tile[y_off:y_off + rh, x_off:x_off + rw] = resized
        cv2.rectangle(tile, (0, 0), (tile_w - 1, tile_h - 1), (200, 200, 200), 1)
        cv2.putText(tile, display_name, (12, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (30, 41, 59), 2)
        preview_tiles.append(tile)

    # Arrange preview tiles in 4 columns x 3 rows
    cols = 4
    rows = (len(preview_tiles) + cols - 1) // cols
    while len(preview_tiles) < rows * cols:
        preview_tiles.append(np.full((260, 520, 3), 255, dtype=np.uint8))
    grid_rows = [np.hstack(preview_tiles[r * cols:(r + 1) * cols]) for r in range(rows)]
    sheet = np.vstack(grid_rows)
    cv2.imwrite(str(ROOT / "assets" / "signatures" / "preview_sheet.png"), sheet)

    with open(ROOT / "assets" / "signatures" / "signatures_manifest.json", "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    print(f"Processed {len(manifest)} signatures successfully.")


if __name__ == "__main__":
    main()
