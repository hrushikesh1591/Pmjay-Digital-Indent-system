# GDCH Ahmedabad — OMFS PM-JAY Digital Indent System
**Official User Manual**  
**Live App URL:** `https://gdch-omfs-indent.onrender.com`

---

## 1. Overview & Installing on Mobile (PWA)

The **OMFS Digital Indent System** replaces paper surgical indents, delivery challans, and return reconciliation between the **Department of Oral & Maxillofacial Surgery (GDCH Ahmedabad)**, **Ranchhodrai Medical Store (Supplier)**, and **PM-JAY Admin**.

### Install as a Mobile App (Recommended)
1. Open `https://gdch-omfs-indent.onrender.com` in **Chrome** (Android) or **Safari** (iPhone).
2. Tap the browser menu (`⋮` on Android / Share icon `↑` on iPhone) → **Add to Home Screen** / **Install App**.
3. Open it directly from your home screen like a native app.

> **First-Load Note:** If the app has been idle for 15+ minutes, the server takes ~30–50 seconds to wake up on the first open. Subsequent taps are instant.

---

## 2. The 3 Portals & Access

On the home screen, choose your designated portal:
1. **Resident Doctor Portal** — For OMFS Resident Doctors to create indents, add items mid/post-OT, view challans, and log returns.
2. **Supplier Portal** — For Ranchhodrai Medical Store to issue stock, print Delivery Challans, confirm returns, and send final 2-part bills.
3. **PM-JAY Admin Portal** — Read-only verification portal for PM-JAY Admin to review Sent Prescriptions, Delivery/Return Challans, and Final Split Bills.

*(PINs are distributed individually by the department coordinator.)*

---

## 3. Resident Doctor Portal — Step-by-Step Guide

### A. Unlocking Your Profile & Changing Your PIN
1. Open **Resident Doctor Portal**.
2. Select your name from the **Resident Doctor** dropdown, enter your **PIN**, and tap **Unlock**.
3. Your digital signature and Registration Number load automatically.
4. **Change PIN (Recommended on first login):** Tap **Change PIN**, enter your current PIN and a new 4–6 digit PIN, and save.

### B. Creating a New Requisition (Rx Indent)
1. **Select Patient Category:**
   - **PM-JAY Patient (MOU):** Items covered under the PM-JAY MOU are automatically marked **MOU Free (₹0)** in green. Non-MOU items are marked **Chargeable** in amber.
   - **Non-PMJAY / Paying:** All items are billed at regular rates.
2. **Enter Patient Details:**
   - **UHID \*** and **Patient Name \*** (required).
   - *Repeat Patient Auto-Fill:* Typing an existing UHID automatically detects the patient's existing folder and offers **Add to Existing Folder** so you don't create duplicate folders.
   - **Location:** `Ward` (default) or `OPD`.
   - **PM-JAY ID** (for PM-JAY patients), **Age**, **Sex**, **Allergies / Comorbidities**, and **Diagnosis / Procedure**.
3. **Add Items (3 Ways):**
   - **1-Click Procedure Kits:** Tap any surgical-tier kit (`Minor Surgery Pack (LA)`, `Major Surgery Pack (GA)`, `Supramajor / Flap & Oncology Pack (GA)`, `GA Airway & Intubation Pack`, `Ward Dressing & Debridement Kit`, `Post-Op Pain & Recovery Pack`, `Mucormycosis & Orbital Care Pack`).
   - **Instant Item Search:** Type 2+ letters (e.g., `Vicryl`, `Surgicel`, `Dynapar`), set quantity, and tap **+ Add**.
   - **+ Add New Item:** If an item is not in the 144-item master list, tap **+ Add New Item**, enter its generic description/unit/quantity, and add it. The Supplier will assign the official trade name & rate when issuing.
4. Review the **Selected Items** cart (adjust quantities with `-` / `+` or remove with `×`) and tap **Submit Signed Indent**.

### C. Managing Patient Folders (Calendar & List Views)
- Switch between **Calendar** (tap any date to see that day's folders) and **List** (all folders in the selected month).
- Every folder card displays:
  - Patient Name, UHID, Location, **Concerned Resident Doctor**, **Challan / Return Challan numbers**, and **Chronological Timestamps** (`Ordered`, `Issued`, `Returned`, `Ret. Confirmed`, `Final Sent`).
  - Live progress bar: `Ordered → Issued → Net Ready`.
- **Available Actions on Each Folder:**
  - **View Rx:** Preview the official Black & White Prescription with QR code and digital signature, then **Download Rx PDF** or **Share Rx PDF** (WhatsApp/Email).
  - **View Challan:** View/Download/Share the **Delivery Challan PDF** once the supplier issues items.
  - **+ Add-on:** Opens a multi-item Add-on dialog. Search or tap quick kits to build a list of multiple add-on items one by one, adjust quantities, and tap **Submit All Add-ons** at the end.
  - **All Used (0 Ret):** One-tap confirmation when all issued items were consumed with zero returns.
  - **Log Returns:** Enter exact returned quantities for returnable items (`-` / `+` steppers) and tap **Submit Returns**. Generates an official **Return Challan (`RET-...`)**.
  - **Return Challan:** View/Download/Share the **Return Challan PDF** to tally returned stock.
  - **Final 2 Bills:** Once the supplier closes the folder, view/download the split final bills.

> **Note:** **+ Add-on** and **Log Returns / All Used** remain active at all times until the folder is closed by the supplier, so residents can add post-OT items and log returns in any order.

---

## 4. Supplier Portal (Ranchhodrai Medical Store) — Step-by-Step Guide

1. Open **Supplier Portal** and enter the Supplier PIN.
2. **Dashboard Overview:**
   - **New / To Issue (`NEW`):** New indents or new add-ons (`NEW ADD-ON`) waiting to be issued.
   - **Active Patients (`ACTIVE`):** Open folders currently in Ward/OT (shows breakdown: `Issued • Returns • Net Ready`).
   - **Closed Patients (`CLOSED`):** Completed folders whose Final 2 Bills have been sent to PM-JAY Admin.
   - Use the **Search bar** (Patient Name, UHID, Indent Code, Challan No, or Doctor Name) and **Month filter** to locate any patient quickly.
   - Click **Show Items / Hide Items** on Active or Closed cards to expand or collapse item details.

### Supplier Workflow
1. **Issue Items (`New / To Issue` tab):**
   - Adjust issued quantities if partial stock is supplied (e.g., `1` instead of `2`) and add a **Remark** (e.g., `1 only`, `Out of stock`).
   - For any resident custom item marked **New Item — Set Trade Name**, enter the official trade name, unit, and patient rate.
   - Tap **Issue & Generate Delivery Challan** (generates `CH-YYYYMMDD-XXXX` and timestamps `Issued`).
2. **Confirm Returns (`Returns` tab):**
   - Review items logged for return by the resident/OT (and tap **Return Challan** to view/print the Return Challan PDF).
   - Tap **Confirm Returned Stock Received** once physical stock is verified.
3. **Final Net Summary & 2-Bill Submission (`Net Summary` tab):**
   - Review the net consumed summary showing the automatic 2-bill split:
     - **Bill 1:** PM-JAY Free Items (MOU Covered — ₹0.00)
     - **Bill 2:** Paid / Non-PMJAY Items (Chargeable total in ₹)
   - Tap **Preview 2 Bills** or **Print Net Challan** as needed.
   - Tap **Confirm Final Bill & Send to Admin** to lock the folder and send both final bills to the PM-JAY Admin Portal.

---

## 5. PM-JAY Admin Portal — Step-by-Step Guide

1. Open **PM-JAY Admin Portal** and enter the Admin PIN. *(This portal is strictly read-only and isolated from the Resident and Supplier portals.)*
2. **4 Admin Tabs:**
   - **Final 2-Bill Summary:** All folders confirmed & closed by the supplier, showing **Bill 1 (PM-JAY Free PDF)**, **Bill 2 (Paid Items PDF)**, **Inspect Both Bills**, and **Download Combined 2-Bill PDF**.
   - **Sent Prescriptions:** Complete list of all submitted Rx indents with **View Rx**, **Delivery Challan**, **Return Challan**, and **Final 2 Bills** (when closed).
   - **Return Challans:** All folders with returned stock, showing Return Challan number, total units returned, supplier confirmation timestamp, and **Download Return Challan PDF**.
   - **All Net Ready:** Combined view of `Ready To Bill` and `Billed Closed` folders.
3. Use the **Month filter** and **↻ Refresh** button at the top right to audit any month.

---

## 6. End-to-End Lifecycle Summary

```
Resident submits Rx (Ordered)
        │
        ▼
Supplier issues stock (Issued • Challan CH-...)
        │
        ├──► Resident can [+ Add-on] multiple items anytime
        ├──► Resident logs [Log Returns] or [All Used (0 Ret)] (Return Challan RET-...)
        │
        ▼
Supplier confirms returns (Net Ready)
        │
        ▼
Supplier clicks [Confirm Final Bill & Send to Admin]
        │
        ▼
PM-JAY Admin receives:
  • Sent Rx + Delivery Challan + Return Challan
  • Bill 1: PM-JAY MOU Free Items (₹0.00)
  • Bill 2: Paid / Non-PMJAY Items (Chargeable ₹)
```
