/**
 * Official Black & White Prescription PDF & Printable Delivery Challan PDF
 * Government Dental College and Hospital, Ahmedabad — Dept. of Oral & Maxillofacial Surgery
 */

async function loadImageAsDataUrl(url) {
  const res = await fetch(url);
  const blob = await res.blob();
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function outputPdf(doc, filename, shareTitle, shareMode = false) {
  if (shareMode && navigator.share && navigator.canShare) {
    try {
      const blob = doc.output('blob');
      const file = new File([blob], filename, { type: 'application/pdf' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ title: shareTitle, files: [file] });
        return;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
  }
  doc.save(filename);
}

window.buildQrDataUrl = function buildQrDataUrl(text) {
  if (typeof window.qrcode !== 'function') return null;
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createDataURL(4, 2);
};

window.generatePrescriptionPDF = async function generatePrescriptionPDF(indent, opts = {}) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const isPmjay = indent.patient_type === 'PMJAY';

  // Strictly Black & White Official Header
  doc.setTextColor(0, 0, 0);
  doc.setFont('times', 'bold');
  doc.setFontSize(13.5);
  doc.text('THE GOVERNMENT DENTAL COLLEGE AND HOSPITAL, AHMEDABAD', 105, 16, { align: 'center' });

  doc.setFontSize(11);
  doc.text('Department of Oral and Maxillofacial Surgery', 105, 22, { align: 'center' });

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.5);
  doc.line(14, 26, 196, 26);

  // Patient Details (Clean B&W Clinical Format)
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const ageSex = [indent.patient_age, indent.patient_sex].filter(Boolean).join(' / ');
  doc.text(`Patient Name: ${indent.patient_name || ''}${ageSex ? '  (' + ageSex + ')' : ''}`, 14, 34);
  doc.text(`UHID: ${indent.uhid || ''}`, 14, 40);
  doc.text(`Location: ${indent.ward_ot || 'Ward'}`, 14, 46);

  doc.text(`Date & Time: ${indent.created_at || indent.indent_date || ''}`, 118, 34);
  doc.text(`Indent Ref: ${indent.indent_code || ''}`, 118, 40);
  if (isPmjay) {
    doc.text(`PM-JAY ID: ${indent.pmjay_id || 'PM-JAY Beneficiary'}`, 118, 46);
  } else {
    doc.text(`Category: Non-PMJAY (Regular)`, 118, 46);
  }

  let headerBottom = 50;
  if (indent.procedure_name) {
    doc.text(`Diagnosis / Procedure: ${indent.procedure_name}`, 14, 52);
    headerBottom = 55;
  }
  if (indent.allergies) {
    doc.text(`Allergies / Comorbidities: ${indent.allergies}`, 14, headerBottom + 3);
    headerBottom += 6;
  }

  doc.setLineWidth(0.25);
  doc.line(14, headerBottom + 2, 196, headerBottom + 2);

  // Rx Symbol
  doc.setFont('times', 'bolditalic');
  doc.setFontSize(18);
  doc.text('Rx', 14, headerBottom + 10);

  // Prescription / Requisition Table (Strictly B&W)
  let totalChargeable = 0;
  const rows = (indent.line_items || []).map((li, idx) => {
    const qty = Number(li.qty_requested || 0);
    const mouFree = isPmjay && Number(li.is_mou_covered) === 1;
    const rate = mouFree ? 0 : (li.rate_snapshot != null ? Number(li.rate_snapshot) : null);
    const est = rate != null ? qty * rate : null;
    if (est != null) totalChargeable += est;
    const statusLabel = mouFree ? 'MOU Free' : 'Chargeable';
    return [
      idx + 1,
      li.item_name_snapshot + (li.is_addon ? ' (Add-on)' : ''),
      li.unit_snapshot,
      qty,
      statusLabel,
      est != null ? est.toFixed(2) : '-',
    ];
  });

  doc.autoTable({
    startY: headerBottom + 14,
    head: [['#', 'Item / Medication', 'Unit', 'Qty', 'Billing Type', 'Est. Pt. Cost (Rs.)']],
    body: rows,
    theme: 'plain',
    styles: {
      fontSize: 9,
      textColor: [0, 0, 0],
      lineColor: [120, 120, 120],
      lineWidth: 0.15,
      cellPadding: 2,
    },
    headStyles: {
      fontStyle: 'bold',
      fillColor: [240, 240, 240],
      textColor: [0, 0, 0],
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      2: { halign: 'center', cellWidth: 18 },
      3: { halign: 'center', cellWidth: 14 },
      4: { halign: 'center', cellWidth: 26 },
      5: { halign: 'right', cellWidth: 28 },
    },
  });

  let y = doc.lastAutoTable.finalY + 8;
  if (y > 245) {
    doc.addPage();
    y = 20;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  if (isPmjay) {
    doc.text(`Patient Payable Estimate (Non-MOU Chargeable Items): Rs. ${totalChargeable.toFixed(2)}`, 14, y);
  } else {
    doc.text(`Estimated Item Total (Non-PMJAY): Rs. ${totalChargeable.toFixed(2)}`, 14, y);
  }

  // Compact Verification QR Code on bottom-left
  const sigY = Math.max(y + 12, 238);
  const qrUrl = `${window.location.origin}/?indent=${encodeURIComponent(indent.indent_code || '')}`;
  const qrData = window.buildQrDataUrl(qrUrl);
  if (qrData) {
    doc.addImage(qrData, 'GIF', 14, sigY + 1, 20, 20);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text(`Scan to Verify: ${indent.indent_code}`, 14, sigY + 24);
  }

  // Small, natural signature placed cleanly above doctor name on bottom-right
  try {
    const sigUrl = '/' + String(indent.signature_no_bg || indent.signature_with_bg).replace(/^\/+/, '');
    const sigData = await loadImageAsDataUrl(sigUrl);
    doc.addImage(sigData, 'PNG', 142, sigY, 26, 9.5);
  } catch (e) {
    // ignore if unavailable
  }
  doc.setLineWidth(0.2);
  doc.line(134, sigY + 11, 194, sigY + 11);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(String(indent.doctor_name || ''), 134, sigY + 15.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  if (indent.doctor_reg_no) {
    doc.setFont('helvetica', 'bold');
    doc.text(`Reg. No: ${indent.doctor_reg_no}`, 134, sigY + 19.5);
    doc.setFont('helvetica', 'normal');
    doc.text('Dept. of Oral & Maxillofacial Surgery, GDCH', 134, sigY + 23.5);
  } else {
    doc.text('Department of Oral & Maxillofacial Surgery', 134, sigY + 20);
    doc.text('GDCH, Ahmedabad', 134, sigY + 24);
  }

  await outputPdf(doc, `Rx_${indent.indent_code}_${indent.uhid}.pdf`, `Rx - ${indent.patient_name}`, Boolean(opts.share));
};

window.generateChallanPDF = async function generateChallanPDF(indent, opts = {}) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const isPmjay = indent.patient_type === 'PMJAY';

  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('DELIVERY CHALLAN / SUPPLY RECEIPT', 105, 16, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('Ranchhodrai Medical Store -> Dept. of Oral & Maxillofacial Surgery, GDCH Ahmedabad', 105, 22, { align: 'center' });
  doc.line(14, 26, 196, 26);

  doc.setFontSize(9);
  doc.text(`Challan No: ${indent.challan_no || 'PENDING'}`, 14, 33);
  doc.text(`Indent Ref: ${indent.indent_code}`, 14, 39);
  doc.text(`Patient: ${indent.patient_name} (UHID: ${indent.uhid})`, 14, 45);

  doc.text(`Location: ${indent.ward_ot}`, 132, 33);
  doc.text(`Category: ${isPmjay ? 'PM-JAY' : 'Non-PMJAY'}`, 132, 39);
  doc.text(`Issued At: ${indent.issued_at || indent.created_at || ''}`, 132, 45);

  const rows = (indent.line_items || []).map((li, idx) => [
    idx + 1,
    li.item_name_snapshot,
    li.unit_snapshot,
    li.qty_requested,
    li.qty_issued,
    li.qty_returned,
    li.net_used,
    li.supplier_remark || (li.qty_issued < li.qty_requested ? `${li.qty_issued} only` : 'Full'),
  ]);

  doc.autoTable({
    startY: 51,
    head: [['#', 'Item Name', 'Unit', 'Req', 'Issued', 'Ret', 'Net Used', 'Supplier Remark']],
    body: rows,
    theme: 'grid',
    styles: { fontSize: 8.5, textColor: [0, 0, 0], lineColor: [100, 100, 100], lineWidth: 0.15 },
    headStyles: { fillColor: [235, 235, 235], textColor: [0, 0, 0], fontStyle: 'bold' },
    columnStyles: {
      0: { halign: 'center', cellWidth: 9 },
      3: { halign: 'center', cellWidth: 12 },
      4: { halign: 'center', cellWidth: 14 },
      5: { halign: 'center', cellWidth: 12 },
      6: { halign: 'center', cellWidth: 16, fontStyle: 'bold' },
      7: { cellWidth: 34 },
    },
  });

  const y = Math.min(doc.lastAutoTable.finalY + 18, 250);
  const qrData = window.buildQrDataUrl(`${window.location.origin}/?indent=${encodeURIComponent(indent.indent_code || '')}`);
  if (qrData) {
    doc.addImage(qrData, 'GIF', 95, y - 8, 18, 18);
  }
  doc.line(14, y, 75, y);
  doc.text('Supplier / Delivery Personnel', 14, y + 5);
  doc.line(130, y, 194, y);
  doc.text('Received by Dept. / Resident', 130, y + 5);

  doc.setFontSize(8);
  doc.text('Note: This is a delivery challan only. Final GST invoice is generated separately in supplier billing software.', 14, 285);
  await outputPdf(doc, `Challan_${indent.challan_no || indent.indent_code}.pdf`, `Challan - ${indent.patient_name}`, Boolean(opts.share));
};
