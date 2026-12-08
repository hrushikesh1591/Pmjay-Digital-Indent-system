# PM-JAY Digital Indent & Return-Reconciliation System
**Project Plan & Architecture Blueprint**

> **Context:** Departmental Medical & Surgical Requisition System under MOU with Medical/Surgical Supplier for PM-JAY (Ayushman Bharat) Patients  
> **Hosting:** Existing Departmental Hostinger Account (Zero additional hosting cost)  
> **Target Users:** Resident Doctors, OT/Ward Staff, Medical Store Supplier, Department HOD & College Accounts  

---

## 1. Executive Summary & Problem Statement

Under the hospital’s MOU with the medical and surgical supplier for **PM-JAY (PMJY)** patients:
- Patients do **not** pay out of pocket. Initially, the college/hospital pays the supplier based on **actual consumed items**, and the government reimburses under PM-JAY.
- Previously, resident doctors sent item requisitions via informal channels (e.g., WhatsApp). Under the new MOU directive, **every requisition must be a formal, signed prescription/indent** carrying the **Department & College letterhead** for audit and accounting compliance.

### Key Operational Pain Points Solved
1. **Busy Residents:** Doctors cannot spend time handwriting or typing long item lists.
2. **Printer & Paper Scarcity:** Printing hard copies for every requisition is unreliable and slow.
3. **Returns Management:** If 10 items are ordered, 7 are used, and 3 are returned, the 3 returned items must be **excluded** from the final bill.
4. **Single Final Bill Rule:** The supplier must **not** issue multiple partial bills per patient. Only **one final bill** should be generated after surgery/discharge for the **net consumed items**, using the supplier’s own GST billing software.
5. **Monthly Accounts Audit:** College Accounts needs a clear, verifiable trail linking: *Doctor’s Signed Indent → Supplier Dispatch → Returns → Net Consumed → Supplier’s Final Invoice*.

---

## 2. Core Solution: The "Patient Indent Folder" Lifecycle

Instead of treating each call as a separate bill, every patient’s **UHID / PM-JAY ID** opens a single digital **Indent Folder** that progresses through 4 controlled stages:

### Stage 1: Initial Requisition (Resident Doctor)
- Doctor opens the web app on mobile/tablet/desktop and selects their profile (secured by a quick 4-digit PIN).
- Enters **Patient Name**, **UHID / PM-JAY ID**, and **Ward/OT/Procedure**.
- Selects items via **Searchable Dropdown** or **1-Click Surgery/Procedure Kits** (e.g., *Lap Chole Kit*, *Ortho Trauma Pack*).
- Submits → System auto-generates an official **Signed Indent PDF** with:
  - College & Department Letterhead
  - Timestamp & Unique Indent ID
  - Doctor’s Name, Designation, Registration No., and **Pre-saved Digital Signature**
  - Return Policy Footer
- Supplier receives an instant notification/view on their portal. *(Paperless by default; printable anytime if needed.)*

### Stage 2: Dispatch (Medical Store Supplier)
- Supplier views the new indent on a simple, shopkeeper-friendly desktop dashboard.
- Packs and hands over the items, marking them as **Issued** in the portal.
- **No bill is generated at this stage** (acts as a Delivery Challan / Pending Consignment).

### Stage 3: Intra-Op Add-ons & Post-Op Returns
- **Add-on Calls:** If extra items are needed during surgery, the resident adds them to the **same UHID folder** (logged as an add-on indent with signature) rather than starting a separate bill.
- **Returns:** After surgery/treatment, the resident or OT nurse enters **Returned Quantities** (e.g., Ordered: 10, Returned: 3).
- System automatically calculates **Net Consumed = 7**, generates a **Return Note**, and after supplier confirmation of returned stock, marks the folder **Ready for Final Billing**.

### Stage 4: Single Final Bill & Monthly Reconciliation
- Supplier opens the **Ready for Final Billing** tab, sees the exact locked **Net Consumed** list, and creates **one final GST bill** in their own existing billing software.
- Supplier enters the **Final Invoice Number, Total Amount, and uploads a scan/PDF of the bill** into the portal to close the folder.
- At month-end, Department Admin / College Accounts exports a **1-click Excel/CSV + PDF Audit Bundle**.

---

## 3. Feature Specification

| Module | Key Features |
| :--- | :--- |
| **Doctor Requisition** | • 30-second mobile-friendly form<br>• 1-Click Surgery/Procedure Kits (pre-filled templates)<br>• Searchable master item dropdown (zero typos)<br>• Pre-saved digital signature + PIN verification<br>• Add-on indent support linked to same UHID |
| **PDF Engine** | • Official College & Department Header/Logo<br>• Auto-stamped Doctor Signature, Date & Time<br>• Clear table: Requested vs. Returned vs. Net Used<br>• Embedded Return Policy terms at footer |
| **Supplier Portal** | • Ultra-simple 3-tab desktop UI: *New Indents*, *Pending Returns*, *Ready to Bill*<br>• 1-click "Mark Issued" & "Confirm Return Received"<br>• Final Invoice Number + PDF upload box<br>• Does **not** replace supplier's own POS/GST software |
| **Admin & Accounts** | • Status tracker (`Pending` → `Issued` → `Returned` → `Billed & Closed`)<br>• Full timestamped audit log (who ordered, who returned, who confirmed)<br>• Month-end Excel/CSV export & PDF archive |

---

## 4. Technical Architecture (Hostinger Deployment)

Since the department already has a **Hostinger** account hosting an event website, this application can be deployed on a **subdomain** (e.g., `indent.yourdomain.com`) or a **subfolder** (e.g., `yourdomain.com/pmjay-indent`) at **₹0 additional hosting cost**.

### Recommended Tech Stack (Hostinger-Native)
- **Frontend:** React (or lightweight HTML5 + Tailwind CSS + Vanilla JS) — fast on mobile phones and basic shopkeeper desktops.
- **Backend API:** PHP 8.x REST API (natively supported on all Hostinger shared/cloud plans with zero Node.js process management overhead).
- **Database:** MySQL / MariaDB (included free with Hostinger hPanel).
- **PDF Generation:** Client-side PDF generation (e.g., `jsPDF` / `html2pdf`) or server-side PHP (`Dompdf` / `TCPDF`) for crisp, tamper-evident PDFs.

### Core Database Tables (MySQL)
1. `doctors` — `id`, `name`, `designation`, `reg_no`, `pin_hash`, `signature_image_path`, `is_active`
2. `master_items` — `id`, `item_name`, `category` (Med/Surgical), `unit`, `approx_rate`, `is_returnable`
3. `surgery_kits` & `kit_items` — Pre-configured procedure bundles
4. `patient_indents` — `id`, `uhid`, `pmjay_id`, `patient_name`, `department`, `status`, `final_invoice_no`, `final_invoice_amount`, `final_invoice_pdf`, `created_at`, `closed_at`
5. `indent_line_items` — `id`, `indent_id`, `item_id`, `doctor_id`, `qty_requested`, `qty_issued`, `qty_returned`, `net_used`, `is_addon`
6. `audit_logs` — `id`, `indent_id`, `actor_role`, `actor_name`, `action`, `timestamp`

---

## 5. Pre-Build Requirements Checklist

Before development begins, the department needs to gather:
- [ ] **Master Item Catalog (Excel/CSV):** Top 100–200 medications & surgical consumables from the supplier (Name, Unit, Category, Returnable Yes/No).
- [ ] **5–10 Surgery/Procedure Kits:** Common item bundles defined by senior residents.
- [ ] **Department & College Letterhead:** High-res logo, exact college/department header text, and MOU reference text.
- [ ] **Resident Roster & Signatures:** List of doctors, registration numbers, and clean signature images (signed on white paper).
- [ ] **Return Policy Agreement:** Agreed return window (e.g., 24–48 hours for unopened sterile items; non-returnable rules for cold-chain/opened items).
- [ ] **Hostinger Access:** Confirmation of hPanel access to create a subdomain/subfolder and MySQL database.

---

## 6. Implementation Plan, Cost & Training

### Rollout Timeline (3 Weeks)
- **Week 1 — Data & Design:** Collect item catalog, surgery kits, letterhead, and signatures. Confirm return policy with Supplier & Accounts. Set up Hostinger subdomain & MySQL database.
- **Week 2 — Build & Internal Testing:** Develop Doctor Portal, Supplier Portal, PDF Generator, and Accounts Export. Test end-to-end with sample UHIDs.
- **Week 3 — Pilot & Go-Live:** Run a 5-day pilot with 2 residents and the supplier on live patients, fix any UI friction, then roll out department-wide.

### Cost & Training Summary
- **Additional Hosting/Software Cost:** **₹0** (uses existing Hostinger plan + free MySQL/PHP/HTML stack).
- **Training Effort:**
  - *Resident Doctors:* **5 minutes** (mobile-first, kit-based ordering).
  - *Medical Supplier:* **15 minutes** (3-tab desktop workflow; keeps existing billing software).
  - *College Accounts:* **15 minutes** (monthly Excel/PDF download).
