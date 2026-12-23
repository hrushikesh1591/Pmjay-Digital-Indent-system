/**
 * GDCH Ahmedabad — Oral & Maxillofacial Surgery Digital Indent App
 */

const state = {
  role: 'gate', // 'gate' | 'resident' | 'supplier' | 'pmjay-admin' | 'admin'
  isAdmin: false,
  doctors: [],
  items: [],
  kits: [],
  indents: [],
  activeDoctor: null,
  patientType: 'PMJAY', // 'PMJAY' | 'NON_PMJAY'
  draftItems: [], // { item_id, item_name, unit, approx_rate, is_mou_covered, qty }
  supplierTab: 'Pending',
  supplierSearch: '',
  supplierExpanded: new Set(),
  pmjayAdminTab: 'Final_Bills',
  sigMode: 'with_bg',
  selectedMonth: '',
  folderView: 'calendar', // 'calendar' | 'list'
  calYear: new Date().getFullYear(),
  calMonth: new Date().getMonth(), // 0-indexed
  selectedDate: new Date().toISOString().slice(0, 10),
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

window.printIndentDoc = function printIndentDoc(indentId, docType, arg1, arg2) {
  const ind = state.indents.find((i) => i.id === indentId);
  if (!ind) return;
  if (docType === 'rx') return window.generatePrescriptionPDF(ind, arg1);
  if (docType === 'challan') return window.generateChallanPDF(ind, arg1);
  if (docType === 'return') return window.generateReturnChallanPDF(ind, arg1);
  if (docType === 'bill') return window.generateSplitBillPDF(ind, arg1, arg2);
};

function capitalizeFirst(str) {
  const s = String(str || '').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

function capitalizeWords(str) {
  return String(str || '')
    .trim()
    .replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

function formatDateTime(ts) {
  if (!ts) return '';
  const s = String(ts).trim().replace(' ', 'T');
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function renderTimestampsStrip(ind) {
  const parts = [];
  if (ind.created_at) parts.push(`<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">Ordered: <strong>${formatDateTime(ind.created_at)}</strong></span>`);
  if (ind.issued_at) parts.push(`<span class="px-1.5 py-0.5 rounded bg-sky-50 text-sky-800">Issued: <strong>${formatDateTime(ind.issued_at)}</strong></span>`);
  if (ind.returned_at) parts.push(`<span class="px-1.5 py-0.5 rounded bg-purple-50 text-purple-800">Returned: <strong>${formatDateTime(ind.returned_at)}</strong></span>`);
  if (ind.return_confirmed_at) parts.push(`<span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800">Ret. Confirmed: <strong>${formatDateTime(ind.return_confirmed_at)}</strong></span>`);
  if (ind.closed_at) parts.push(`<span class="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800">Final Sent: <strong>${formatDateTime(ind.closed_at)}</strong></span>`);
  return parts.length ? `<div class="flex flex-wrap gap-1 text-[10px] leading-tight">${parts.join('')}</div>` : '';
}

function splitBillsForIndent(ind) {
  const isPmjay = ind.patient_type === 'PMJAY';
  const netItems = (ind.line_items || []).filter((li) => Number(li.net_used || 0) > 0);
  const pmjayFreeItems = netItems.filter((li) => isPmjay && Number(li.is_mou_covered) === 1);
  const paidItems = netItems.filter((li) => !(isPmjay && Number(li.is_mou_covered) === 1));
  const sumItems = (items) => items.reduce((acc, li) => {
    const r = li.rate_snapshot != null ? Number(li.rate_snapshot) : 0;
    return acc + Number(li.net_used || 0) * r;
  }, 0);
  return {
    pmjayFreeItems,
    paidItems,
    pmjayTotal: sumItems(pmjayFreeItems),
    paidTotal: sumItems(paidItems),
  };
}

function showToast(msg, isError = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `fixed bottom-20 md:bottom-4 right-4 z-50 px-4 py-2.5 rounded-xl shadow-lg text-sm font-medium text-white ${isError ? 'bg-rose-600' : 'bg-slate-900'}`;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 3000);
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function statusBadge(status) {
  const map = {
    Pending: 'bg-amber-100 text-amber-800',
    Issued: 'bg-sky-100 text-sky-800',
    Return_Pending: 'bg-purple-100 text-purple-800',
    Ready_To_Bill: 'bg-emerald-100 text-emerald-800',
    Billed_Closed: 'bg-slate-200 text-slate-800',
  };
  return `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${map[status] || 'bg-slate-100'}">${status.replace(/_/g, ' ')}</span>`;
}

function showTab(tabName) {
  $$('.tab-section').forEach((s) => s.classList.add('hidden'));
  $(`#tab-${tabName}`).classList.remove('hidden');
  $$('.nav-btn').forEach((b) => {
    b.className = b.dataset.tab === tabName
      ? 'nav-btn px-3 py-1 rounded text-xs font-semibold bg-teal-500 text-slate-950'
      : 'nav-btn px-3 py-1 rounded text-xs font-semibold bg-slate-700 text-slate-200';
  });
  const bnav = $('#mobile-bottom-nav');
  if (tabName === 'gate') bnav.classList.add('hidden');
  else bnav.classList.remove('hidden');
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// ==================== PORTAL GATE & ROLE PINS ====================
$('#gate-choose-resident').addEventListener('click', () => {
  state.role = 'resident';
  $('#header-role-label').textContent = 'Resident Doctor Portal';
  $('#btn-switch-portal').classList.remove('hidden');
  syncBottomNavLabels();
  setBottomNavActive(1);
  showTab('doctor');
});

$('#gate-choose-supplier').addEventListener('click', () => {
  if (state.isAdmin) {
    state.role = 'supplier';
    $('#header-role-label').textContent = 'Supplier Portal (Admin View)';
    $('#btn-switch-portal').classList.remove('hidden');
    syncBottomNavLabels();
    setBottomNavActive(1);
    renderSupplierPortal();
    showTab('supplier');
    return;
  }
  openModal('Supplier Portal Access', `
    <div class="space-y-3">
      <p class="text-xs text-slate-500">Enter Ranchhodrai Medical Store PIN</p>
      <input id="role-pin-inp" type="password" inputmode="numeric" placeholder="Enter Supplier PIN" autofocus class="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
      <button id="btn-verify-sup-pin" class="w-full py-2.5 rounded-xl bg-amber-600 text-white font-bold text-sm">Open Supplier Portal</button>
    </div>
  `);
  $('#btn-verify-sup-pin').addEventListener('click', async () => {
    try {
      await api('/api/auth/verify-role', {
        method: 'POST',
        body: JSON.stringify({ role: 'supplier', pin: $('#role-pin-inp').value.trim() }),
      });
      closeModal();
      state.role = 'supplier';
      $('#header-role-label').textContent = 'Supplier Portal — Ranchhodrai Medical Store';
      $('#btn-switch-portal').classList.remove('hidden');
      syncBottomNavLabels();
      setBottomNavActive(1);
      renderSupplierPortal();
      showTab('supplier');
    } catch (e) {
      showToast(e.message, true);
    }
  });
});

$('#gate-choose-pmjay-admin').addEventListener('click', () => {
  if (state.isAdmin) {
    state.role = 'pmjay-admin';
    $('#header-role-label').textContent = 'PM-JAY Admin Portal (Read-Only Records)';
    $('#btn-switch-portal').classList.remove('hidden');
    syncBottomNavLabels();
    setBottomNavActive(1);
    showTab('pmjay-admin');
    renderPmjayAdminPortal();
    return;
  }
  openModal('PM-JAY Admin Portal Access', `
    <div class="space-y-3">
      <p class="text-xs text-slate-500">Enter PM-JAY Admin PIN</p>
      <input id="pmjay-admin-pin-inp" type="password" inputmode="numeric" placeholder="Enter Admin PIN" autofocus class="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
      <button id="btn-verify-pmjay-admin-pin" class="w-full py-2.5 rounded-xl bg-indigo-600 text-white font-bold text-sm">Open PM-JAY Admin Portal</button>
    </div>
  `);
  $('#btn-verify-pmjay-admin-pin').addEventListener('click', async () => {
    try {
      await api('/api/auth/verify-role', {
        method: 'POST',
        body: JSON.stringify({ role: 'pmjay-admin', pin: $('#pmjay-admin-pin-inp').value.trim() }),
      });
      closeModal();
      state.role = 'pmjay-admin';
      $('#admin-nav-bar').classList.add('hidden');
      $('#header-role-label').textContent = 'PM-JAY Admin Portal (Read-Only Records)';
      $('#btn-switch-portal').classList.remove('hidden');
      syncBottomNavLabels();
      setBottomNavActive(1);
      showTab('pmjay-admin');
      renderPmjayAdminPortal();
      showToast('PM-JAY Admin Portal unlocked');
    } catch (e) {
      showToast(e.message, true);
    }
  });
});

$('#btn-switch-portal').addEventListener('click', () => {
  state.role = 'gate';
  $('#header-role-label').textContent = 'Select Portal to Begin';
  $('#btn-switch-portal').classList.add('hidden');
  showTab('gate');
});

$('#btn-admin-unlock').addEventListener('click', () => {
  if (state.isAdmin) {
    showTab('accounts');
    return;
  }
  openModal('Admin Debug & Audit Access', `
    <div class="space-y-3">
      <p class="text-xs text-slate-500">Enter Admin PIN to inspect Resident, Supplier &amp; Monthly Audit portals</p>
      <input id="admin-pin-inp" type="password" inputmode="numeric" placeholder="Enter Admin PIN" autofocus class="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
      <button id="btn-verify-admin-pin" class="w-full py-2.5 rounded-xl bg-slate-900 text-white font-bold text-sm">Unlock Admin Mode</button>
    </div>
  `);
  $('#btn-verify-admin-pin').addEventListener('click', async () => {
    try {
      await api('/api/auth/verify-role', {
        method: 'POST',
        body: JSON.stringify({ role: 'admin', pin: $('#admin-pin-inp').value.trim() }),
      });
      closeModal();
      state.isAdmin = true;
      $('#admin-nav-bar').classList.remove('hidden');
      $('#signatures-admin-card').classList.remove('hidden');
      $('#btn-admin-unlock').textContent = 'Admin Active';
      $('#header-role-label').textContent = 'Admin Mode (All Portals Unlocked)';
      showTab('doctor');
      showToast('Admin mode unlocked');
    } catch (e) {
      showToast(e.message, true);
    }
  });
});

$$('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    if (tab === 'supplier') {
      state.role = 'supplier';
      syncBottomNavLabels();
      setBottomNavActive(1);
      renderSupplierPortal();
    } else if (tab === 'pmjay-admin') {
      state.role = 'pmjay-admin';
      syncBottomNavLabels();
      setBottomNavActive(1);
      renderPmjayAdminPortal();
    } else if (tab === 'doctor') {
      state.role = 'resident';
      syncBottomNavLabels();
      setBottomNavActive(1);
      renderDoctorFolders();
    } else if (tab === 'accounts') {
      state.role = 'admin';
      renderAccountsPortal();
    } else if (tab === 'assets') {
      state.role = 'resident';
      syncBottomNavLabels();
      setBottomNavActive(3);
    }
    showTab(tab);
  });
});

// Mobile Bottom Nav (Resident: New Rx / Folders / Catalog; Supplier: To Issue / Returns / Net Summary)
function setBottomNavActive(activeIdx) {
  [1, 2, 3].forEach((i) => {
    const el = $(`#bnav-${i}`);
    el.className = i === activeIdx
      ? 'py-2.5 flex flex-col items-center gap-0.5 text-[11px] font-bold text-teal-700'
      : 'py-2.5 flex flex-col items-center gap-0.5 text-[11px] font-semibold text-slate-500';
  });
}

$('#bnav-1').addEventListener('click', () => {
  setBottomNavActive(1);
  if (state.role === 'supplier') {
    state.supplierTab = 'Pending';
    renderSupplierPortal();
    showTab('supplier');
  } else if (state.role === 'pmjay-admin') {
    state.pmjayAdminTab = 'Final_Bills';
    renderPmjayAdminPortal();
    showTab('pmjay-admin');
  } else {
    showTab('doctor');
    $('#doc-panel-new').classList.remove('hidden');
    $('#doc-panel-folders').classList.add('hidden');
  }
});

$('#bnav-2').addEventListener('click', () => {
  setBottomNavActive(2);
  if (state.role === 'supplier') {
    state.supplierTab = 'Return_Pending';
    renderSupplierPortal();
    showTab('supplier');
  } else if (state.role === 'pmjay-admin') {
    state.pmjayAdminTab = 'Sent_Rx';
    renderPmjayAdminPortal();
    showTab('pmjay-admin');
  } else {
    showTab('doctor');
    $('#doc-panel-new').classList.add('hidden');
    $('#doc-panel-folders').classList.remove('hidden');
  }
});

$('#bnav-3').addEventListener('click', () => {
  setBottomNavActive(3);
  if (state.role === 'supplier') {
    state.supplierTab = 'Ready_To_Bill';
    renderSupplierPortal();
    showTab('supplier');
  } else if (state.role === 'pmjay-admin') {
    state.pmjayAdminTab = 'Return_Challans';
    renderPmjayAdminPortal();
    showTab('pmjay-admin');
  } else {
    showTab('assets');
  }
});

function syncBottomNavLabels() {
  if (state.role === 'supplier') {
    $('#bnav-1-lbl').textContent = 'To Issue';
    $('#bnav-2-lbl').textContent = 'Returns';
    $('#bnav-3-lbl').textContent = 'Net Summary';
  } else if (state.role === 'pmjay-admin') {
    $('#bnav-1-lbl').textContent = 'Final Bills';
    $('#bnav-2-lbl').textContent = 'Sent Rx';
    $('#bnav-3-lbl').textContent = 'Ret. Challans';
  } else {
    $('#bnav-1-lbl').textContent = 'New Rx';
    $('#bnav-2-lbl').innerHTML = `Folders (<span id="mob-folder-cnt">${state.indents.length}</span>)`;
    $('#bnav-3-lbl').textContent = 'Catalog';
  }
}

// ==================== BOOTSTRAP ====================
async function bootstrap() {
  const data = await api('/api/bootstrap');
  state.doctors = data.doctors;
  state.items = data.items;
  state.kits = data.kits;

  renderDoctorSelect();
  renderKits();
  renderSignaturesGrid();
  renderCatalogTable();
  const savedDoc = localStorage.getItem('gdch_active_doctor');
  if (savedDoc) {
    try { applyActiveDoctor(JSON.parse(savedDoc)); } catch (_) {}
  }
  await loadIndents();
  const qrCodeParam = new URLSearchParams(window.location.search).get('indent');
  if (qrCodeParam) {
    const found = state.indents.find((i) => i.indent_code === qrCodeParam);
    if (found) {
      if (found.challan_no) viewChallanAndReturns(found.id);
      else viewPrescription(found.id);
    }
  }
}

async function loadIndents() {
  const url = state.selectedMonth ? `/api/indents?month=${encodeURIComponent(state.selectedMonth)}` : '/api/indents';
  const data = await api(url);
  state.indents = data.indents;
  renderMonthFilters();
  renderDoctorFolders();
  renderSupplierPortal();
  renderPmjayAdminPortal();
  renderAccountsPortal();
}

function renderMonthFilters() {
  const months = Array.from(new Set(state.indents.map((i) => i.indent_month).filter(Boolean))).sort().reverse();
  const curMonth = new Date().toISOString().slice(0, 7);
  if (!months.includes(curMonth)) months.unshift(curMonth);
  const options = `<option value="">All Months</option>` + months.map((m) => `<option value="${m}" ${state.selectedMonth === m ? 'selected' : ''}>${m}</option>`).join('');
  $('#doc-month-filter').innerHTML = options;
  $('#audit-month-filter').innerHTML = options;
  const supFilter = $('#supplier-month-filter');
  if (supFilter) supFilter.innerHTML = options;
  const paFilter = $('#pmjay-admin-month-filter');
  if (paFilter) paFilter.innerHTML = options;
  $('#btn-export-csv').href = state.selectedMonth ? `/api/export/csv?month=${encodeURIComponent(state.selectedMonth)}` : '/api/export/csv';
}

$('#doc-month-filter').addEventListener('change', (e) => {
  state.selectedMonth = e.target.value;
  loadIndents();
});
$('#audit-month-filter').addEventListener('change', (e) => {
  state.selectedMonth = e.target.value;
  loadIndents();
});
$('#supplier-month-filter').addEventListener('change', (e) => {
  state.selectedMonth = e.target.value;
  loadIndents();
});
$('#btn-refresh-supplier').addEventListener('click', loadIndents);
$('#supplier-search').addEventListener('input', (e) => {
  state.supplierSearch = e.target.value.trim().toLowerCase();
  renderSupplierPortal();
});
$('#pmjay-admin-month-filter').addEventListener('change', (e) => {
  state.selectedMonth = e.target.value;
  loadIndents();
});
$('#btn-refresh-pmjay-admin').addEventListener('click', loadIndents);

// ==================== DOCTOR PORTAL ====================
function renderDoctorSelect() {
  $('#login-doctor-select').innerHTML = state.doctors.map((d) => `<option value="${d.id}">${d.name}</option>`).join('');
}

function applyActiveDoctor(doc) {
  state.activeDoctor = doc;
  if (doc) {
    localStorage.setItem('gdch_active_doctor', JSON.stringify(doc));
    $('#doctor-logged-out').classList.add('hidden');
    $('#doctor-logged-in').classList.remove('hidden');
    $('#active-doc-sig').src = '/' + doc.signature_with_bg;
    $('#active-doc-name').textContent = doc.name;
    $('#active-doc-meta').textContent = `${doc.designation} • OMFS, GDCH Ahmedabad`;
  } else {
    localStorage.removeItem('gdch_active_doctor');
    $('#doctor-logged-in').classList.add('hidden');
    $('#doctor-logged-out').classList.remove('hidden');
  }
}

$('#btn-doctor-login').addEventListener('click', async () => {
  try {
    const res = await api('/api/auth/verify-pin', {
      method: 'POST',
      body: JSON.stringify({
        doctor_id: Number($('#login-doctor-select').value),
        pin: $('#login-pin').value.trim(),
      }),
    });
    applyActiveDoctor(res.doctor);
    showToast(`Signed in as ${res.doctor.name}`);
  } catch (e) {
    showToast(e.message, true);
  }
});

$('#btn-doctor-logout').addEventListener('click', () => {
  applyActiveDoctor(null);
});

$('#btn-change-pin').addEventListener('click', () => {
  if (!state.activeDoctor) return;
  openModal(`Change PIN — ${state.activeDoctor.name}`, `
    <div class="space-y-3">
      <div>
        <label class="block text-xs font-semibold text-slate-600 mb-1">Current PIN (or Admin PIN)</label>
        <input id="cp-old-pin" type="password" inputmode="numeric" maxlength="6" placeholder="Current PIN" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
      </div>
      <div>
        <label class="block text-xs font-semibold text-slate-600 mb-1">New 4-6 Digit PIN</label>
        <input id="cp-new-pin" type="password" inputmode="numeric" maxlength="6" placeholder="Enter new PIN" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
      </div>
      <button id="btn-save-new-pin" class="w-full py-2.5 rounded-xl bg-teal-600 text-white font-bold text-sm">Update My PIN</button>
    </div>
  `);
  $('#btn-save-new-pin').addEventListener('click', async () => {
    try {
      await api('/api/auth/change-pin', {
        method: 'POST',
        body: JSON.stringify({
          doctor_id: state.activeDoctor.id,
          old_pin: $('#cp-old-pin').value.trim(),
          new_pin: $('#cp-new-pin').value.trim(),
        }),
      });
      closeModal();
      showToast('PIN updated! Use your new PIN next time.');
    } catch (e) {
      showToast(e.message, true);
    }
  });
});

// PM-JAY vs Non-PMJAY Tab Toggle
$('#ptype-pmjay').addEventListener('click', () => {
  state.patientType = 'PMJAY';
  $('#ptype-pmjay').className = 'py-2 rounded-lg text-xs sm:text-sm font-bold bg-emerald-600 text-white shadow-sm';
  $('#ptype-nonpmjay').className = 'py-2 rounded-lg text-xs sm:text-sm font-bold text-slate-600';
  $('#pmjay-id-wrap').classList.remove('hidden');
  renderDraftTable();
});

$('#ptype-nonpmjay').addEventListener('click', () => {
  state.patientType = 'NON_PMJAY';
  $('#ptype-nonpmjay').className = 'py-2 rounded-lg text-xs sm:text-sm font-bold bg-amber-600 text-white shadow-sm';
  $('#ptype-pmjay').className = 'py-2 rounded-lg text-xs sm:text-sm font-bold text-slate-600';
  $('#pmjay-id-wrap').classList.add('hidden');
  renderDraftTable();
});

function renderKits() {
  $('#kit-buttons').innerHTML = state.kits.map((k) => `
    <button type="button" data-kit-id="${k.id}" class="kit-btn px-2.5 py-1.5 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-semibold">
      + ${k.kit_name}
    </button>
  `).join('');

  $$('.kit-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kit = state.kits.find((k) => k.id === Number(btn.dataset.kitId));
      if (!kit) return;
      kit.items.forEach((ki) => addItemToDraft({
        id: ki.item_id,
        item_name: ki.item_name,
        unit: ki.unit,
        approx_rate: ki.approx_rate,
        is_mou_covered: ki.is_mou_covered,
      }, ki.default_qty));
      showToast(`Added ${kit.kit_name}`);
    });
  });
}

function renderItemDatalist() {
  $('#master-items-datalist').innerHTML = state.items.map((it) => `<option value="${it.item_name}"></option>`).join('');
}

function addItemToDraft(item, qty) {
  const existing = state.draftItems.find((d) => d.item_id === item.id);
  if (existing) {
    existing.qty += qty;
  } else {
    state.draftItems.push({
      item_id: item.id,
      item_name: item.item_name,
      unit: item.unit,
      approx_rate: item.approx_rate,
      is_mou_covered: Number(item.is_mou_covered ?? 1),
      qty,
    });
  }
  renderDraftTable();
}

// Repeat-Patient UHID Auto-Fill
let matchedFolderId = null;
$('#ind-uhid').addEventListener('input', () => {
  const uhid = $('#ind-uhid').value.trim().toLowerCase();
  const banner = $('#uhid-match-banner');
  if (uhid.length < 3) {
    banner.classList.add('hidden');
    matchedFolderId = null;
    return;
  }
  const match = state.indents.find((i) => (i.uhid || '').toLowerCase() === uhid);
  if (match) {
    matchedFolderId = match.id;
    if (!$('#ind-patient-name').value.trim()) $('#ind-patient-name').value = match.patient_name || '';
    if (match.patient_type === 'PMJAY' && match.pmjay_id && !$('#ind-pmjay').value.trim()) {
      $('#ind-pmjay').value = match.pmjay_id;
    }
    $('#uhid-match-text').textContent = `Existing folder found: ${match.patient_name} (${match.indent_code})`;
    banner.classList.remove('hidden');
  } else {
    matchedFolderId = null;
    banner.classList.add('hidden');
  }
});

$('#btn-uhid-open-addon').addEventListener('click', () => {
  if (matchedFolderId) openAddonModal(matchedFolderId);
});

// Instant Tap-Card Item Search
function renderInstantSearchResults() {
  const q = ($('#item-search-input').value || '').trim().toLowerCase();
  const box = $('#item-search-results');
  if (q.length < 2) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }
  const matches = state.items.filter((i) => i.item_name.toLowerCase().includes(q)).slice(0, 12);
  if (matches.length === 0) {
    box.innerHTML = '<div class="p-3 text-xs text-slate-400">No match — tap "+ Add New Item" above</div>';
    box.classList.remove('hidden');
    return;
  }
  const isPmjay = state.patientType === 'PMJAY';
  box.innerHTML = matches.map((it) => {
    const isFree = isPmjay && Number(it.is_mou_covered) === 1;
    const badge = isFree
      ? '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">MOU Free</span>'
      : `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">${it.approx_rate != null ? '₹' + Number(it.approx_rate).toFixed(2) : 'Chargeable'}</span>`;
    return `
      <button type="button" data-item-id="${it.id}" class="tap-add-item w-full text-left px-3 py-2 hover:bg-teal-50 flex items-center justify-between gap-2">
        <div class="min-w-0">
          <div class="text-sm font-semibold text-slate-900 truncate">${it.item_name}</div>
          <div class="text-[11px] text-slate-500">${it.unit} • ${badge}</div>
        </div>
        <span class="px-2.5 py-1 rounded-lg bg-teal-600 text-white text-xs font-bold shrink-0">+ Add</span>
      </button>
    `;
  }).join('');
  box.classList.remove('hidden');

  $$('.tap-add-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = state.items.find((i) => i.id === Number(btn.dataset.itemId));
      const qty = Math.max(1, Number($('#item-qty-input').value) || 1);
      if (item) {
        addItemToDraft(item, qty);
        showToast(`Added ${item.item_name} (x${qty})`);
      }
      $('#item-search-input').value = '';
      $('#item-qty-input').value = 1;
      box.classList.add('hidden');
    });
  });
}

$('#item-search-input').addEventListener('input', renderInstantSearchResults);
$('#item-search-input').addEventListener('focus', renderInstantSearchResults);

$('#btn-clear-draft').addEventListener('click', () => {
  state.draftItems = [];
  renderDraftTable();
});

function renderDraftTable() {
  $('#draft-count').textContent = state.draftItems.length;
  const listEl = $('#draft-items-list');
  const totalsBar = $('#draft-totals-bar');
  if (state.draftItems.length === 0) {
    listEl.innerHTML = '<div class="text-center py-4 text-slate-400 text-xs border border-dashed border-slate-200 rounded-xl">Tap a Surgery Kit or search items above</div>';
    totalsBar.classList.add('hidden');
    return;
  }

  let mouCount = 0;
  let chargeableTotal = 0;
  const isPmjay = state.patientType === 'PMJAY';

  listEl.innerHTML = state.draftItems.map((d, idx) => {
    const isFree = isPmjay && d.is_mou_covered === 1;
    const rate = d.approx_rate != null ? Number(d.approx_rate) : null;
    const lineCost = isFree ? 0 : (rate != null ? rate * d.qty : 0);
    if (isFree) mouCount++;
    else chargeableTotal += lineCost;

    const cardCls = isFree
      ? 'bg-emerald-50/70 border-emerald-200'
      : 'bg-amber-50/70 border-amber-200';
    const badge = isFree
      ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">PM-JAY MOU Free • ₹0</span>'
      : `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">Chargeable • ${rate != null ? '₹' + lineCost.toFixed(2) : 'Rate TBD'}</span>`;

    return `
      <div class="border rounded-xl p-2.5 flex items-center justify-between gap-2 ${cardCls}">
        <div class="min-w-0 flex-1">
          <div class="text-sm font-semibold text-slate-900 truncate">${d.item_name}</div>
          <div class="flex flex-wrap items-center gap-1.5 mt-0.5">
            <span class="text-[11px] text-slate-500">${d.unit}</span>
            ${badge}
          </div>
        </div>
        <div class="flex items-center gap-1.5">
          <button type="button" onclick="stepDraftQty(${idx}, -1)" class="w-7 h-7 rounded-lg bg-white border border-slate-300 font-bold text-sm">-</button>
          <span class="w-7 text-center text-sm font-bold">${d.qty}</span>
          <button type="button" onclick="stepDraftQty(${idx}, 1)" class="w-7 h-7 rounded-lg bg-white border border-slate-300 font-bold text-sm">+</button>
          <button type="button" onclick="removeDraftItem(${idx})" class="ml-1 text-rose-500 font-bold px-1.5">&times;</button>
        </div>
      </div>
    `;
  }).join('');

  totalsBar.classList.remove('hidden');
  totalsBar.innerHTML = isPmjay
    ? `<span class="font-semibold text-emerald-800">MOU Free Items: ${mouCount} (₹0.00)</span><span class="font-bold text-amber-900">Patient Payable Est.: ₹${chargeableTotal.toFixed(2)}</span>`
    : `<span class="font-semibold text-slate-600">Non-PMJAY Regular Billing</span><span class="font-bold text-amber-900">Est. Total: ₹${chargeableTotal.toFixed(2)}</span>`;
}

window.stepDraftQty = function stepDraftQty(idx, delta) {
  const item = state.draftItems[idx];
  if (!item) return;
  item.qty = Math.max(1, item.qty + delta);
  renderDraftTable();
};
window.removeDraftItem = function removeDraftItem(idx) {
  state.draftItems.splice(idx, 1);
  renderDraftTable();
};

$('#btn-submit-indent').addEventListener('click', async () => {
  if (!state.activeDoctor) return showToast('Unlock your Resident Doctor profile first', true);
  const patient_name = capitalizeWords($('#ind-patient-name').value);
  const uhid = $('#ind-uhid').value.trim().toUpperCase();
  if (!patient_name || !uhid) return showToast('Patient Name and UHID are required', true);
  if (state.draftItems.length === 0) return showToast('Add at least one item', true);

  try {
    const res = await api('/api/indents', {
      method: 'POST',
      body: JSON.stringify({
        doctor_id: state.activeDoctor.id,
        patient_type: state.patientType,
        patient_name,
        patient_age: $('#ind-age').value.trim(),
        patient_sex: $('#ind-sex').value,
        allergies: capitalizeFirst($('#ind-allergies').value),
        uhid,
        pmjay_id: state.patientType === 'PMJAY' ? $('#ind-pmjay').value.trim().toUpperCase() : '',
        ward_ot: $('#ind-ward').value,
        procedure_name: capitalizeFirst($('#ind-procedure').value),
        items: state.draftItems.map((d) => ({ item_id: d.item_id, qty: d.qty })),
      }),
    });
    state.draftItems = [];
    renderDraftTable();
    $('#ind-patient-name').value = '';
    $('#ind-age').value = '';
    $('#ind-sex').value = '';
    $('#ind-allergies').value = '';
    $('#ind-uhid').value = '';
    $('#ind-pmjay').value = '';
    $('#ind-procedure').value = '';
    await loadIndents();
    showToast(`Rx Indent ${res.indent.indent_code} submitted!`);
  } catch (e) {
    showToast(e.message, true);
  }
});

$('#btn-refresh-doc').addEventListener('click', loadIndents);

function renderTimeline(status) {
  const step1 = true;
  const step2 = ['Issued', 'Return_Pending', 'Ready_To_Bill', 'Billed_Closed'].includes(status);
  const step3 = ['Ready_To_Bill', 'Billed_Closed'].includes(status);
  const dot = (on) => `<span class="w-2.5 h-2.5 rounded-full ${on ? 'bg-teal-600' : 'bg-slate-300'}"></span>`;
  const bar = (on) => `<span class="flex-1 h-0.5 ${on ? 'bg-teal-600' : 'bg-slate-200'}"></span>`;
  return `
    <div class="flex items-center gap-1.5 pt-1 text-[10px] font-semibold text-slate-500">
      ${dot(step1)}<span class="${step1 ? 'text-teal-800' : ''}">Ordered</span>
      ${bar(step2)}
      ${dot(step2)}<span class="${step2 ? 'text-teal-800' : ''}">Issued</span>
      ${bar(step3)}
      ${dot(step3)}<span class="${step3 ? 'text-teal-800' : ''}">Net Ready</span>
    </div>
  `;
}

$('#btn-view-cal').addEventListener('click', () => {
  state.folderView = 'calendar';
  $('#btn-view-cal').className = 'px-2 py-1 rounded-md bg-white text-slate-900 shadow-sm';
  $('#btn-view-list').className = 'px-2 py-1 rounded-md text-slate-500';
  $('#folders-calendar-wrap').classList.remove('hidden');
  renderDoctorFolders();
});

$('#btn-view-list').addEventListener('click', () => {
  state.folderView = 'list';
  state.selectedDate = '';
  $('#btn-view-list').className = 'px-2 py-1 rounded-md bg-white text-slate-900 shadow-sm';
  $('#btn-view-cal').className = 'px-2 py-1 rounded-md text-slate-500';
  $('#folders-calendar-wrap').classList.add('hidden');
  renderDoctorFolders();
});

$('#cal-prev-month').addEventListener('click', () => {
  if (state.calMonth === 0) { state.calMonth = 11; state.calYear -= 1; }
  else state.calMonth -= 1;
  renderCalendar();
});

$('#cal-next-month').addEventListener('click', () => {
  if (state.calMonth === 11) { state.calMonth = 0; state.calYear += 1; }
  else state.calMonth += 1;
  renderCalendar();
});

$('#cal-clear-date').addEventListener('click', () => {
  state.selectedDate = '';
  renderCalendar();
  renderDoctorFolders();
});

function renderCalendar() {
  const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  $('#cal-month-label').textContent = `${monthNames[state.calMonth]} ${state.calYear}`;
  $('#cal-clear-date').classList.toggle('hidden', !state.selectedDate);

  const countsByDate = {};
  state.indents.forEach((ind) => {
    const d = ind.indent_date || (ind.created_at || '').slice(0, 10);
    if (d) countsByDate[d] = (countsByDate[d] || 0) + 1;
  });

  const firstDay = new Date(state.calYear, state.calMonth, 1).getDay();
  const daysInMonth = new Date(state.calYear, state.calMonth + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < firstDay; i++) cells.push('<div></div>');

  for (let day = 1; day <= daysInMonth; day++) {
    const mm = String(state.calMonth + 1).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    const iso = `${state.calYear}-${mm}-${dd}`;
    const cnt = countsByDate[iso] || 0;
    const isSel = state.selectedDate === iso;
    const cls = isSel
      ? 'bg-teal-600 text-white border-teal-700 font-bold'
      : cnt > 0
        ? 'bg-white border-teal-300 text-slate-900 font-semibold hover:bg-teal-50'
        : 'bg-white/60 border-slate-200 text-slate-400';
    cells.push(`
      <button type="button" onclick="selectCalendarDate('${iso}')" class="border rounded-lg py-1.5 flex flex-col items-center justify-center text-xs ${cls}">
        <span>${day}</span>
        ${cnt > 0 ? `<span class="text-[9px] leading-none mt-0.5 px-1 rounded-full ${isSel ? 'bg-white text-teal-800' : 'bg-teal-100 text-teal-800'}">${cnt}</span>` : '<span class="h-2.5"></span>'}
      </button>
    `);
  }
  $('#cal-grid').innerHTML = cells.join('');
}

window.selectCalendarDate = function selectCalendarDate(iso) {
  state.selectedDate = state.selectedDate === iso ? '' : iso;
  renderCalendar();
  renderDoctorFolders();
};

function renderDoctorFolders() {
  renderCalendar();
  const mobCnt = $('#mob-folder-cnt');
  if (mobCnt) mobCnt.textContent = state.indents.length;
  const container = $('#doctor-folders-list');
  const visible = (state.folderView === 'calendar' && state.selectedDate)
    ? state.indents.filter((i) => (i.indent_date || (i.created_at || '').slice(0, 10)) === state.selectedDate)
    : state.indents;

  if (visible.length === 0) {
    container.innerHTML = `<div class="text-center py-6 text-slate-400 text-xs">${state.selectedDate ? `No patient folders on ${state.selectedDate}. Tap "Show All" or another date.` : 'No patient folders for this month.'}</div>`;
    return;
  }
  container.innerHTML = visible.map((ind) => {
    const isPmjay = ind.patient_type === 'PMJAY';
    const typePill = isPmjay
      ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">PM-JAY</span>'
      : '<span class="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800">Non-PMJAY</span>';
    const hasIssued = (ind.line_items || []).some((li) => Number(li.qty_issued || 0) > 0);
    const hasReturns = Boolean(ind.return_challan_no) || (ind.line_items || []).some((li) => Number(li.qty_returned || 0) > 0);
    return `
      <div class="border border-slate-200 rounded-xl p-3 space-y-2">
        <div class="flex items-start justify-between gap-2">
          <div class="space-y-0.5">
            <div class="font-bold text-sm text-slate-900">${ind.patient_name} ${typePill}</div>
            <div class="text-[11px] text-slate-500">UHID: ${ind.uhid} • ${ind.ward_ot} • <span class="font-semibold text-teal-800">${ind.doctor_name || ''}</span></div>
            ${ind.challan_no ? `<div class="text-[11px] font-semibold text-sky-700">Challan: ${ind.challan_no}${ind.return_challan_no ? ` • Ret: ${ind.return_challan_no}` : ''}</div>` : ''}
          </div>
          ${statusBadge(ind.status)}
        </div>
        ${renderTimestampsStrip(ind)}
        ${renderTimeline(ind.status)}
        <div class="flex flex-wrap gap-1.5 pt-1">
          <button onclick="viewPrescription(${ind.id})" class="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold">View Rx</button>
          ${ind.challan_no ? `<button onclick="viewChallanAndReturns(${ind.id})" class="px-2.5 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold">View Challan</button>` : ''}
          ${ind.status !== 'Billed_Closed' ? `<button onclick="openAddonModal(${ind.id})" class="px-2.5 py-1.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 text-xs font-semibold">+ Add-on</button>` : ''}
          ${ind.status !== 'Billed_Closed' && hasIssued ? `
            <button onclick="quickAllUsed(${ind.id})" class="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold">All Used (0 Ret)</button>
            <button onclick="openReturnModal(${ind.id})" class="px-2.5 py-1.5 rounded-lg bg-purple-600 text-white text-xs font-semibold">Log Returns</button>
          ` : ''}
          ${hasReturns ? `<button onclick="viewReturnChallan(${ind.id})" class="px-2.5 py-1.5 rounded-lg bg-purple-50 border border-purple-200 text-purple-800 text-xs font-semibold">Return Challan</button>` : ''}
          ${ind.status === 'Billed_Closed' ? `<button onclick="viewFinalBills(${ind.id})" class="px-2.5 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold">Final 2 Bills</button>` : ''}
        </div>
      </div>
    `;
  }).join('');
}

window.quickAllUsed = async function quickAllUsed(indentId) {
  const ind = state.indents.find((i) => i.id === indentId);
  const returned_qtys = {};
  if (ind) {
    (ind.line_items || []).forEach((li) => {
      if (Number(li.qty_issued || 0) > 0 && Number(li.qty_returned || 0) === 0) {
        returned_qtys[String(li.id)] = 0;
      }
    });
  }
  await api(`/api/indents/${indentId}/return`, {
    method: 'POST',
    body: JSON.stringify({
      actor_name: state.activeDoctor ? state.activeDoctor.name : 'Resident',
      returned_qtys,
    }),
  });
  await loadIndents();
  showToast('Marked remaining issued items as consumed (0 new returns)');
};

// ==================== MODALS (Native <dialog>) ====================
const appModal = $('#app-modal');
if (appModal) {
  appModal.addEventListener('close', () => {
    appModal.returnValue = '';
  });
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e) => {
      const r = appModal.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    appModal.addEventListener('pointerdown', (e) => { pressedOutside = outside(e); });
    appModal.addEventListener('pointerup', (e) => { if (pressedOutside && outside(e)) appModal.close(); });
  }
}

function openModal(title, html) {
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = html;
  if (appModal && !appModal.open) appModal.showModal();
}
function closeModal() {
  if (appModal && appModal.open) appModal.close();
}
$('#modal-close').addEventListener('click', closeModal);

$('#btn-open-quick-item').addEventListener('click', () => {
  openModal('Add New Item (Sent to Supplier for Trade Name)', `
    <div class="space-y-3">
      <p class="text-xs text-slate-500 bg-sky-50 border border-sky-200 rounded-xl p-2.5">
        Enter the item description &amp; qty. It is added to your current indent right away—the Supplier will set the exact trade name &amp; rate on the Challan and save it to the Master List.
      </p>
      <div>
        <label class="block text-xs font-semibold text-slate-600 mb-1">Item Description / Generic Name *</label>
        <input id="new-item-name" type="text" autocapitalize="words" placeholder="e.g. Titanium Miniplate 4-hole" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm capitalize" />
      </div>
      <div class="grid grid-cols-3 gap-2">
        <div>
          <label class="block text-xs font-semibold text-slate-600 mb-1">Qty</label>
          <input id="new-item-qty" type="number" min="1" value="1" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-center" />
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-600 mb-1">Category</label>
          <select id="new-item-cat" class="w-full rounded-xl border border-slate-300 px-2 py-2 text-sm bg-white">
            <option value="Surgical">Surgical</option>
            <option value="Suture">Suture</option>
            <option value="Medication">Medication</option>
            <option value="Implant">Implant</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-600 mb-1">Unit</label>
          <input id="new-item-unit" type="text" value="Pc" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        </div>
      </div>
      <label class="flex items-center gap-2 text-xs font-semibold text-slate-700">
        <input id="new-item-ret" type="checkbox" checked /> Returnable if unused
      </label>
      <button id="btn-save-new-item" class="w-full py-2.5 rounded-xl bg-teal-600 text-white font-bold text-sm">Add to Current Indent</button>
    </div>
  `);
  $('#btn-save-new-item').addEventListener('click', async () => {
    try {
      const res = await api('/api/items', {
        method: 'POST',
        body: JSON.stringify({
          item_name: capitalizeFirst($('#new-item-name').value),
          category: $('#new-item-cat').value,
          unit: capitalizeFirst($('#new-item-unit').value || 'Pc'),
          is_returnable: $('#new-item-ret').checked,
          is_mou_covered: false,
          pending_supplier_naming: true,
        }),
      });
      const qty = Math.max(1, Number($('#new-item-qty').value) || 1);
      addItemToDraft(res.item, qty);
      closeModal();
      showToast(`Added "${res.item.item_name}" (Supplier will verify trade name)`);
    } catch (e) {
      showToast(e.message, true);
    }
  });
});

window.openAddonModal = function openAddonModal(indentId) {
  const ind = state.indents.find((i) => i.id === indentId);
  if (!ind) return;
  const addonDraft = [];
  const isPmjay = ind.patient_type === 'PMJAY';

  openModal(`Add-on Items — ${ind.patient_name}`, `
    <div class="space-y-3">
      <div class="text-xs text-slate-500">UHID: ${ind.uhid} • ${ind.ward_ot} • Concerned Resident: <strong>${ind.doctor_name || ''}</strong></div>
      <div>
        <div class="text-[11px] font-semibold text-slate-500 uppercase mb-1">Quick Kits</div>
        <div class="flex flex-wrap gap-1.5">
          ${state.kits.map((k) => `<button type="button" data-kit-id="${k.id}" class="addon-kit-btn px-2 py-1 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 text-[11px] font-semibold">+ ${k.kit_name}</button>`).join('')}
        </div>
      </div>
      <div class="bg-slate-50 rounded-xl p-2.5 border border-slate-200 space-y-2">
        <div class="flex gap-2">
          <input id="addon-item-search" type="text" autocomplete="off" autofocus placeholder="Search item (2+ letters)..." class="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white" />
          <input id="addon-item-qty" type="number" min="1" value="1" class="w-16 rounded-xl border border-slate-300 px-2 py-2 text-sm text-center bg-white" />
        </div>
        <div id="addon-search-results" class="hidden max-h-44 overflow-y-auto divide-y divide-slate-100 bg-white border border-slate-200 rounded-xl shadow-sm"></div>
      </div>
      <div class="space-y-1.5">
        <div class="flex items-center justify-between">
          <span class="text-xs font-semibold text-slate-600 uppercase">Items to Add (<span id="addon-draft-cnt">0</span>)</span>
          <button type="button" id="btn-clear-addon-draft" class="text-xs text-rose-600 font-semibold">Clear</button>
        </div>
        <div id="addon-draft-list" class="space-y-1.5 max-h-48 overflow-y-auto"></div>
      </div>
      <button id="btn-save-addon" type="button" disabled class="w-full py-2.5 rounded-xl bg-teal-600 disabled:bg-slate-300 text-white font-bold text-sm">Submit All Add-ons (0)</button>
    </div>
  `);

  function addToAddonDraft(item, qty) {
    const existing = addonDraft.find((d) => d.item_id === item.id);
    if (existing) existing.qty += qty;
    else {
      addonDraft.push({
        item_id: item.id,
        item_name: item.item_name,
        unit: item.unit,
        approx_rate: item.approx_rate,
        is_mou_covered: Number(item.is_mou_covered ?? 1),
        qty,
      });
    }
    renderAddonDraft();
  }

  function renderAddonDraft() {
    $('#addon-draft-cnt').textContent = addonDraft.length;
    const btn = $('#btn-save-addon');
    btn.disabled = addonDraft.length === 0;
    btn.textContent = `Submit All Add-ons (${addonDraft.length})`;
    const listEl = $('#addon-draft-list');
    if (addonDraft.length === 0) {
      listEl.innerHTML = '<div class="text-center py-3 text-slate-400 text-xs border border-dashed border-slate-200 rounded-xl">Search or tap a kit above to build your add-on list</div>';
      return;
    }
    listEl.innerHTML = addonDraft.map((d, idx) => {
      const isFree = isPmjay && d.is_mou_covered === 1;
      const badge = isFree
        ? '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">MOU Free</span>'
        : `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">${d.approx_rate != null ? '₹' + Number(d.approx_rate).toFixed(2) : 'Chargeable'}</span>`;
      return `
        <div class="border border-slate-200 rounded-xl p-2 flex items-center justify-between gap-2 bg-white">
          <div class="min-w-0 flex-1">
            <div class="text-xs font-semibold text-slate-900 truncate">${d.item_name}</div>
            <div class="text-[10px] text-slate-500">${d.unit} • ${badge}</div>
          </div>
          <div class="flex items-center gap-1">
            <button type="button" data-idx="${idx}" data-delta="-1" class="addon-step w-6 h-6 rounded bg-slate-100 font-bold text-xs">-</button>
            <span class="w-6 text-center text-xs font-bold">${d.qty}</span>
            <button type="button" data-idx="${idx}" data-delta="1" class="addon-step w-6 h-6 rounded bg-slate-100 font-bold text-xs">+</button>
            <button type="button" data-idx="${idx}" class="addon-rm ml-1 text-rose-500 font-bold px-1">&times;</button>
          </div>
        </div>
      `;
    }).join('');
    $$('.addon-step').forEach((b) => {
      b.addEventListener('click', () => {
        const it = addonDraft[Number(b.dataset.idx)];
        if (it) {
          it.qty = Math.max(1, it.qty + Number(b.dataset.delta));
          renderAddonDraft();
        }
      });
    });
    $$('.addon-rm').forEach((b) => {
      b.addEventListener('click', () => {
        addonDraft.splice(Number(b.dataset.idx), 1);
        renderAddonDraft();
      });
    });
  }

  function renderAddonSearch() {
    const q = ($('#addon-item-search').value || '').trim().toLowerCase();
    const box = $('#addon-search-results');
    if (q.length < 2) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    const matches = state.items.filter((i) => i.item_name.toLowerCase().includes(q)).slice(0, 10);
    if (matches.length === 0) {
      box.innerHTML = '<div class="p-2.5 text-xs text-slate-400">No matching items</div>';
      box.classList.remove('hidden');
      return;
    }
    box.innerHTML = matches.map((it) => {
      const isFree = isPmjay && Number(it.is_mou_covered) === 1;
      const badge = isFree
        ? '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">MOU Free</span>'
        : `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">${it.approx_rate != null ? '₹' + Number(it.approx_rate).toFixed(2) : 'Chargeable'}</span>`;
      return `
        <button type="button" data-item-id="${it.id}" class="addon-tap-item w-full text-left px-3 py-2 hover:bg-teal-50 flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="text-xs font-semibold text-slate-900 truncate">${it.item_name}</div>
            <div class="text-[10px] text-slate-500">${it.unit} • ${badge}</div>
          </div>
          <span class="px-2 py-0.5 rounded bg-teal-600 text-white text-[11px] font-bold shrink-0">+ Add</span>
        </button>
      `;
    }).join('');
    box.classList.remove('hidden');
    $$('.addon-tap-item').forEach((b) => {
      b.addEventListener('click', () => {
        const item = state.items.find((i) => i.id === Number(b.dataset.itemId));
        const qty = Math.max(1, Number($('#addon-item-qty').value) || 1);
        if (item) addToAddonDraft(item, qty);
        $('#addon-item-search').value = '';
        $('#addon-item-qty').value = 1;
        box.classList.add('hidden');
        $('#addon-item-search').focus();
      });
    });
  }

  $$('.addon-kit-btn').forEach((b) => {
    b.addEventListener('click', () => {
      const kit = state.kits.find((k) => k.id === Number(b.dataset.kitId));
      if (!kit) return;
      kit.items.forEach((ki) => addToAddonDraft({
        id: ki.item_id,
        item_name: ki.item_name,
        unit: ki.unit,
        approx_rate: ki.approx_rate,
        is_mou_covered: ki.is_mou_covered,
      }, ki.default_qty));
      showToast(`Added ${kit.kit_name} to list`);
    });
  });

  $('#addon-item-search').addEventListener('input', renderAddonSearch);
  $('#btn-clear-addon-draft').addEventListener('click', () => {
    addonDraft.length = 0;
    renderAddonDraft();
  });

  $('#btn-save-addon').addEventListener('click', async () => {
    if (addonDraft.length === 0) return showToast('Add at least one item to the list', true);
    await api(`/api/indents/${indentId}/addon`, {
      method: 'POST',
      body: JSON.stringify({
        doctor_id: state.activeDoctor ? state.activeDoctor.id : ind.created_by_doctor_id,
        items: addonDraft.map((d) => ({ item_id: d.item_id, qty: d.qty })),
      }),
    });
    closeModal();
    await loadIndents();
    showToast(`Submitted ${addonDraft.length} add-on item(s)`);
  });

  renderAddonDraft();
};

window.openReturnModal = function openReturnModal(indentId) {
  const ind = state.indents.find((i) => i.id === indentId);
  if (!ind) return;
  openModal(`Return Unused Items — ${ind.patient_name}`, `
    <div class="space-y-2.5">
      ${ind.line_items.map((li) => `
        <div class="flex items-center justify-between border border-slate-200 rounded-xl p-2.5">
          <div>
            <div class="text-sm font-semibold">${li.item_name_snapshot}</div>
            <div class="text-xs text-slate-500">Issued: ${li.qty_issued} ${li.unit_snapshot}</div>
          </div>
          ${li.is_returnable ? `
            <div class="flex items-center gap-1.5">
              <button type="button" onclick="stepRet(${li.id}, -1, ${li.qty_issued})" class="w-8 h-8 rounded-lg bg-slate-100 font-bold">-</button>
              <input id="ret-inp-${li.id}" type="number" min="0" max="${li.qty_issued}" value="${li.qty_returned}" data-lid="${li.id}" class="ret-qty-inp w-12 text-center border border-slate-300 rounded-lg py-1 text-sm font-bold" />
              <button type="button" onclick="stepRet(${li.id}, 1, ${li.qty_issued})" class="w-8 h-8 rounded-lg bg-slate-100 font-bold">+</button>
            </div>
          ` : '<span class="text-xs text-slate-400">Non-returnable</span>'}
        </div>
      `).join('')}
      <button id="btn-submit-returns" class="w-full py-2.5 rounded-xl bg-purple-600 text-white font-bold text-sm">Submit Returns</button>
    </div>
  `);
  $('#btn-submit-returns').addEventListener('click', async () => {
    const returned_qtys = {};
    $$('.ret-qty-inp').forEach((inp) => { returned_qtys[inp.dataset.lid] = Number(inp.value) || 0; });
    await api(`/api/indents/${indentId}/return`, {
      method: 'POST',
      body: JSON.stringify({
        actor_name: state.activeDoctor ? state.activeDoctor.name : 'Resident',
        returned_qtys,
      }),
    });
    closeModal();
    await loadIndents();
    showToast('Returns logged');
  });
};

window.stepRet = function stepRet(lid, delta, maxQ) {
  const inp = $(`#ret-inp-${lid}`);
  if (!inp) return;
  inp.value = Math.max(0, Math.min(maxQ, (Number(inp.value) || 0) + delta));
};

// ==================== IN-APP VIEWERS (Rx, CHALLAN & RETURNS) ====================
window.viewPrescription = function viewPrescription(indentId) {
  const ind = state.indents.find((i) => i.id === indentId);
  if (!ind) return;
  const isPmjay = ind.patient_type === 'PMJAY';
  let totalChargeable = 0;
  const rowsHtml = (ind.line_items || []).map((li, idx) => {
    const qty = Number(li.qty_requested || 0);
    const mouFree = isPmjay && Number(li.is_mou_covered) === 1;
    const rate = mouFree ? 0 : (li.rate_snapshot != null ? Number(li.rate_snapshot) : null);
    const est = rate != null ? qty * rate : null;
    if (est != null) totalChargeable += est;
    return `
      <tr class="border-b border-slate-200">
        <td class="py-1.5 px-2 text-center">${idx + 1}</td>
        <td class="py-1.5 px-2">${li.item_name_snapshot}${li.is_addon ? ' (Add-on)' : ''}</td>
        <td class="py-1.5 px-2 text-center">${li.unit_snapshot}</td>
        <td class="py-1.5 px-2 text-center font-semibold">${qty}</td>
        <td class="py-1.5 px-2 text-center text-[11px]">${mouFree ? 'MOU Free' : 'Chargeable'}</td>
        <td class="py-1.5 px-2 text-right">${est != null ? '₹' + est.toFixed(2) : '-'}</td>
      </tr>
    `;
  }).join('');

  const indJson = JSON.stringify(ind).replace(/'/g, '&#39;');
  const ageSex = [ind.patient_age, ind.patient_sex].filter(Boolean).join(' / ');
  const qrData = window.buildQrDataUrl ? window.buildQrDataUrl(`${window.location.origin}/?indent=${encodeURIComponent(ind.indent_code || '')}`) : null;
  openModal('Prescription Preview', `
    <div class="border border-slate-300 rounded-xl p-4 bg-white text-black space-y-3">
      <div class="text-center border-b border-black pb-2">
        <div class="font-bold text-xs sm:text-sm tracking-wide">THE GOVERNMENT DENTAL COLLEGE AND HOSPITAL, AHMEDABAD</div>
        <div class="font-semibold text-xs">Department of Oral and Maxillofacial Surgery</div>
      </div>
      <div class="grid grid-cols-2 gap-1 text-xs border-b border-slate-300 pb-2">
        <div><strong>Patient:</strong> ${ind.patient_name}${ageSex ? ` (${ageSex})` : ''}</div>
        <div><strong>Date &amp; Time:</strong> ${ind.created_at || ind.indent_date}</div>
        <div><strong>UHID:</strong> ${ind.uhid}</div>
        <div><strong>Location:</strong> ${ind.ward_ot}</div>
        ${isPmjay ? `<div><strong>PM-JAY ID:</strong> ${ind.pmjay_id || 'Beneficiary'}</div>` : '<div><strong>Category:</strong> Non-PMJAY</div>'}
        <div><strong>Ref:</strong> ${ind.indent_code}</div>
        ${ind.allergies ? `<div class="col-span-2"><strong>Allergies / Comorbidities:</strong> ${ind.allergies}</div>` : ''}
      </div>
      <div class="font-serif font-bold italic text-xl leading-none">Rx</div>
      <div class="overflow-x-auto">
        <table class="w-full text-xs border border-slate-300">
          <thead class="bg-slate-100 border-b border-slate-300">
            <tr><th class="py-1 px-2">#</th><th class="text-left py-1 px-2">Item</th><th class="py-1 px-2">Unit</th><th class="py-1 px-2">Qty</th><th class="py-1 px-2">Type</th><th class="text-right py-1 px-2">Est.</th></tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
      <div class="text-xs font-bold">Patient Payable Estimate: ₹${totalChargeable.toFixed(2)}</div>
      <div class="flex items-end justify-between pt-2">
        ${qrData ? `<div class="text-center"><img src="${qrData}" alt="QR" class="w-14 h-14 border border-slate-200" /><div class="text-[9px] text-slate-500">Verify QR</div></div>` : '<div></div>'}
        <div class="text-left">
          <img src="/${ind.signature_no_bg || ind.signature_with_bg}" alt="Sig" class="h-7 object-contain mb-0.5" />
          <div class="border-t border-black pt-1 text-xs font-bold">${ind.doctor_name}</div>
          ${ind.doctor_reg_no ? `<div class="text-[10px] font-bold">Reg. No: ${ind.doctor_reg_no}</div>` : ''}
          <div class="text-[10px] text-slate-600">Dept. of OMFS, GDCH Ahmedabad</div>
        </div>
      </div>
    </div>
    <div class="grid grid-cols-2 gap-2">
      <button onclick="printIndentDoc(${ind.id}, 'rx')" class="py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">Download Rx PDF</button>
      <button onclick="printIndentDoc(${ind.id}, 'rx', {share:true})" class="py-2 rounded-xl bg-teal-600 text-white text-xs font-bold">Share Rx PDF</button>
    </div>
  `);
};

window.viewChallanAndReturns = function viewChallanAndReturns(indentId) {
  const ind = state.indents.find((i) => i.id === indentId);
  if (!ind) return;
  const allChallans = Array.from(new Set([ind.challan_no, ...(ind.line_items || []).map((li) => li.challan_no)].filter(Boolean)));
  const rowsHtml = (ind.line_items || []).map((li, idx) => `
    <tr class="border-b border-slate-200">
      <td class="py-1.5 px-2 text-center">${idx + 1}</td>
      <td class="py-1.5 px-2 font-medium">${li.item_name_snapshot}${li.is_addon ? ' <span class="text-[10px] font-bold px-1 py-0.5 rounded bg-teal-100 text-teal-800">Add-on</span>' : ''}${li.challan_no ? `<div class="text-[10px] text-sky-700 font-semibold">${li.challan_no}</div>` : ''}</td>
      <td class="py-1.5 px-2 text-center">${li.qty_requested}</td>
      <td class="py-1.5 px-2 text-center font-semibold text-sky-700">${li.qty_issued}</td>
      <td class="py-1.5 px-2 text-center font-semibold text-purple-700">${li.qty_returned}</td>
      <td class="py-1.5 px-2 text-center font-bold">${li.net_used}</td>
      <td class="py-1.5 px-2 text-xs text-amber-800">${li.supplier_remark || (li.qty_issued < li.qty_requested ? `${li.qty_issued} only` : 'Full')}</td>
    </tr>
  `).join('');

  openModal(`Delivery Challan & Return Summary`, `
    <div class="border border-slate-300 rounded-xl p-4 bg-white space-y-3">
      <div class="flex items-center justify-between border-b border-slate-200 pb-2">
        <div>
          <div class="font-bold text-sm text-slate-900">Challan(s): ${allChallans.length ? allChallans.join(' • ') : 'Pending'}</div>
          <div class="text-xs text-slate-500">${ind.patient_name} (${ind.uhid}) • ${ind.ward_ot} • ${ind.doctor_name || ''}</div>
        </div>
        ${statusBadge(ind.status)}
      </div>
      ${renderTimestampsStrip(ind)}
      <div class="overflow-x-auto">
        <table class="w-full text-xs border border-slate-200">
          <thead class="bg-slate-100 border-b border-slate-200">
            <tr><th class="py-1 px-2">#</th><th class="text-left py-1 px-2">Item</th><th class="py-1 px-2">Req</th><th class="py-1 px-2">Iss</th><th class="py-1 px-2">Ret</th><th class="py-1 px-2">Net</th><th class="text-left py-1 px-2">Remark</th></tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </div>
    <div class="grid grid-cols-2 gap-2">
      <button onclick="printIndentDoc(${ind.id}, 'challan')" class="py-2 rounded-xl bg-sky-600 text-white text-xs font-bold">Download Challan PDF</button>
      <button onclick="printIndentDoc(${ind.id}, 'challan', {share:true})" class="py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">Share Challan PDF</button>
    </div>
  `);
};

window.viewReturnChallan = function viewReturnChallan(indentId) {
  const ind = state.indents.find((i) => i.id === indentId);
  if (!ind) return;
  const retItems = (ind.line_items || []).filter((li) => Number(li.qty_returned || 0) > 0);
  const displayItems = retItems.length > 0 ? retItems : (ind.line_items || []);
  const rowsHtml = displayItems.map((li, idx) => `
    <tr class="border-b border-slate-200">
      <td class="py-1.5 px-2 text-center">${idx + 1}</td>
      <td class="py-1.5 px-2 font-medium">${li.item_name_snapshot}${li.is_addon ? ' (Add-on)' : ''}</td>
      <td class="py-1.5 px-2 text-center">${li.qty_issued}</td>
      <td class="py-1.5 px-2 text-center font-bold text-purple-700">${li.qty_returned}</td>
      <td class="py-1.5 px-2 text-center font-semibold">${li.net_used}</td>
    </tr>
  `).join('');

  openModal('Return Challan', `
    <div class="border border-purple-200 rounded-xl p-4 bg-white space-y-3">
      <div class="flex items-center justify-between border-b border-slate-200 pb-2">
        <div>
          <div class="font-bold text-sm text-purple-950">Return Challan: ${ind.return_challan_no || ('RET-' + (ind.challan_no || ind.indent_code))}</div>
          <div class="text-xs text-slate-500">${ind.patient_name} (${ind.uhid}) • ${ind.ward_ot} • ${ind.doctor_name || ''}</div>
          <div class="text-[11px] text-slate-500">Delivery Challan: ${ind.challan_no || '-'}</div>
        </div>
        ${statusBadge(ind.status)}
      </div>
      ${renderTimestampsStrip(ind)}
      <div class="overflow-x-auto">
        <table class="w-full text-xs border border-slate-200">
          <thead class="bg-purple-50 border-b border-slate-200">
            <tr><th class="py-1 px-2">#</th><th class="text-left py-1 px-2">Item</th><th class="py-1 px-2">Issued</th><th class="py-1 px-2">Returned</th><th class="py-1 px-2">Net Used</th></tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </div>
    <div class="grid grid-cols-2 gap-2">
      <button onclick="printIndentDoc(${ind.id}, 'return')" class="py-2 rounded-xl bg-purple-600 text-white text-xs font-bold">Download Return Challan PDF</button>
      <button onclick="printIndentDoc(${ind.id}, 'return', {share:true})" class="py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">Share Return Challan</button>
    </div>
  `);
};

window.viewFinalBills = function viewFinalBills(indentId) {
  const ind = state.indents.find((i) => i.id === indentId);
  if (!ind) return;
  const { pmjayFreeItems, paidItems, pmjayTotal, paidTotal } = splitBillsForIndent(ind);

  const freeRows = pmjayFreeItems.map((li, idx) => {
    const r = li.rate_snapshot != null ? Number(li.rate_snapshot) : 0;
    const amt = Number(li.net_used || 0) * r;
    return `
      <tr class="border-b border-emerald-100">
        <td class="py-1 px-2 text-center">${idx + 1}</td>
        <td class="py-1 px-2">${li.item_name_snapshot}${li.is_addon ? ' <span class="text-[10px] font-bold text-teal-700">(Add-on)</span>' : ''}${li.challan_no ? `<div class="text-[10px] text-slate-400">${li.challan_no}</div>` : ''}</td>
        <td class="py-1 px-2 text-center font-bold">${li.net_used}</td>
        <td class="py-1 px-2 text-right">${li.rate_snapshot != null ? '₹' + r.toFixed(2) : '-'}</td>
        <td class="py-1 px-2 text-right font-bold">₹${amt.toFixed(2)}</td>
      </tr>
    `;
  }).join('') || '<tr><td colspan="5" class="py-2 text-center text-slate-400">No PM-JAY MOU items</td></tr>';

  const paidRows = paidItems.map((li, idx) => {
    const r = li.rate_snapshot != null ? Number(li.rate_snapshot) : 0;
    const amt = Number(li.net_used || 0) * r;
    return `
      <tr class="border-b border-amber-100">
        <td class="py-1 px-2 text-center">${idx + 1}</td>
        <td class="py-1 px-2">${li.item_name_snapshot}${li.is_addon ? ' <span class="text-[10px] font-bold text-teal-700">(Add-on)</span>' : ''}${li.challan_no ? `<div class="text-[10px] text-slate-400">${li.challan_no}</div>` : ''}</td>
        <td class="py-1 px-2 text-center font-bold">${li.net_used}</td>
        <td class="py-1 px-2 text-right">${li.rate_snapshot != null ? '₹' + r.toFixed(2) : '-'}</td>
        <td class="py-1 px-2 text-right font-bold">₹${amt.toFixed(2)}</td>
      </tr>
    `;
  }).join('') || '<tr><td colspan="5" class="py-2 text-center text-slate-400">No Paid / Non-PMJAY items</td></tr>';

  openModal('Final Cumulative Net Summary — 2 Split Bills', `
    <div class="space-y-3">
      <div class="text-xs text-slate-600">
        <strong>${ind.patient_name}</strong> (${ind.uhid}) • <span class="font-bold ${ind.patient_type === 'PMJAY' ? 'text-emerald-700' : 'text-amber-700'}">${ind.patient_type === 'PMJAY' ? 'PM-JAY' : 'Non-PMJAY'}</span> • Resident: <strong>${ind.doctor_name || ''}</strong>
        <div class="text-[11px] text-slate-500 mt-0.5">Cumulative across all approved Challans; returned items/quantities are omitted.</div>
      </div>
      ${renderTimestampsStrip(ind)}
      <div class="border border-emerald-200 rounded-xl p-3 bg-emerald-50/40 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-1">
          <div>
            <div class="text-xs font-bold text-emerald-900">Bill 1: PM-JAY Items (Claimable from PM-JAY Funds)</div>
            <div class="text-[10px] text-emerald-700">Patient Payable: ₹0.00 (MOU Covered) • Supplier Claim Rate Applied</div>
          </div>
          <span class="text-xs font-bold text-emerald-900">₹${pmjayTotal.toFixed(2)}</span>
        </div>
        <table class="w-full text-xs bg-white rounded border border-emerald-200">
          <thead class="bg-emerald-100/70"><tr><th class="py-1 px-2">#</th><th class="text-left py-1 px-2">Item</th><th class="py-1 px-2">Net</th><th class="text-right py-1 px-2">Rate</th><th class="text-right py-1 px-2">Amt</th></tr></thead>
          <tbody>${freeRows}</tbody>
        </table>
        <button onclick="printIndentDoc(${ind.id}, 'bill', 'PMJAY_FREE')" class="w-full py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold">Download Bill 1 (PM-JAY Fund Claim PDF)</button>
      </div>
      <div class="border border-amber-200 rounded-xl p-3 bg-amber-50/40 space-y-2">
        <div class="flex items-center justify-between">
          <div class="text-xs font-bold text-amber-900">Bill 2: Paid / Non-PMJAY Items (Patient / Regular)</div>
          <span class="text-xs font-bold text-amber-900">₹${paidTotal.toFixed(2)}</span>
        </div>
        <table class="w-full text-xs bg-white rounded border border-amber-200">
          <thead class="bg-amber-100/70"><tr><th class="py-1 px-2">#</th><th class="text-left py-1 px-2">Item</th><th class="py-1 px-2">Net</th><th class="text-right py-1 px-2">Rate</th><th class="text-right py-1 px-2">Amt</th></tr></thead>
          <tbody>${paidRows}</tbody>
        </table>
        <button onclick="printIndentDoc(${ind.id}, 'bill', 'PAID')" class="w-full py-1.5 rounded-lg bg-amber-600 text-white text-xs font-bold">Download Bill 2 (Paid Items PDF)</button>
      </div>
      <button onclick="printIndentDoc(${ind.id}, 'bill', 'BOTH')" class="w-full py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold">Download Combined 2-Bill Final PDF</button>
    </div>
  `);
};

// ==================== SUPPLIER PORTAL ====================
function setSupplierTab(tabName) {
  state.supplierTab = tabName;
  $$('.stab-btn').forEach((b) => {
    b.className = b.dataset.stab === tabName
      ? 'stab-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-100 text-amber-900'
      : 'stab-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-700';
  });
  renderSupplierPortal();
}

$$('.stab-btn').forEach((btn) => {
  btn.addEventListener('click', () => setSupplierTab(btn.dataset.stab));
});

window.setSupplierTab = setSupplierTab;

window.toggleSupplierCard = function toggleSupplierCard(indentId) {
  if (state.supplierExpanded.has(indentId)) state.supplierExpanded.delete(indentId);
  else state.supplierExpanded.add(indentId);
  renderSupplierPortal();
};

function supplierPatientTag(ind) {
  if (ind.status === 'Pending') {
    return ind.challan_no
      ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">NEW ADD-ON</span>'
      : '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500 text-white">NEW PATIENT</span>';
  }
  if (ind.status === 'Billed_Closed') {
    return '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-700 text-white">CLOSED</span>';
  }
  return '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-100 text-teal-900 border border-teal-300">ACTIVE PATIENT</span>';
}

function renderSupplierPortal() {
  const pending = state.indents.filter((i) => i.status === 'Pending');
  const issued = state.indents.filter((i) => i.status === 'Issued');
  const retPend = state.indents.filter((i) => i.status === 'Return_Pending');
  const ready = state.indents.filter((i) => i.status === 'Ready_To_Bill');
  const active = state.indents.filter((i) => ['Issued', 'Return_Pending', 'Ready_To_Bill'].includes(i.status));
  const closed = state.indents.filter((i) => i.status === 'Billed_Closed');

  $('#cnt-pending').textContent = pending.length;
  const cntActive = $('#cnt-active');
  if (cntActive) cntActive.textContent = active.length;
  $('#cnt-return').textContent = retPend.length;
  $('#cnt-ready').textContent = ready.length;
  const cntClosed = $('#cnt-closed');
  if (cntClosed) cntClosed.textContent = closed.length;

  const kpiEl = $('#supplier-kpis');
  if (kpiEl) {
    const isPend = state.supplierTab === 'Pending';
    const isAct = ['Active', 'Return_Pending', 'Ready_To_Bill'].includes(state.supplierTab);
    const isClos = state.supplierTab === 'Billed_Closed';
    kpiEl.innerHTML = `
      <button type="button" onclick="setSupplierTab('Pending')" class="text-left rounded-xl border p-3 transition ${isPend ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-200' : 'bg-white border-slate-200 hover:border-amber-300'}">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold text-amber-800 uppercase">New / To Issue</span>
          <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500 text-white">NEW</span>
        </div>
        <div class="text-2xl font-bold text-slate-900 mt-1">${pending.length}</div>
        <div class="text-[11px] text-slate-500">Awaiting Challan issue</div>
      </button>
      <button type="button" onclick="setSupplierTab('Active')" class="text-left rounded-xl border p-3 transition ${isAct ? 'bg-teal-50 border-teal-400 ring-2 ring-teal-200' : 'bg-white border-slate-200 hover:border-teal-300'}">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold text-teal-800 uppercase">Active Patients</span>
          <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-teal-600 text-white">ACTIVE</span>
        </div>
        <div class="text-2xl font-bold text-slate-900 mt-1">${active.length}</div>
        <div class="text-[11px] text-slate-500">Issued: ${issued.length} • Returns: ${retPend.length} • Net Ready: ${ready.length}</div>
      </button>
      <button type="button" onclick="setSupplierTab('Billed_Closed')" class="text-left rounded-xl border p-3 transition ${isClos ? 'bg-slate-100 border-slate-500 ring-2 ring-slate-200' : 'bg-white border-slate-200 hover:border-slate-400'}">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold text-slate-700 uppercase">Closed Patients</span>
          <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-700 text-white">CLOSED</span>
        </div>
        <div class="text-2xl font-bold text-slate-900 mt-1">${closed.length}</div>
        <div class="text-[11px] text-slate-500">Final 2 bills sent to Admin</div>
      </button>
    `;
  }

  let list = state.supplierTab === 'Pending'
    ? pending
    : state.supplierTab === 'Active'
      ? active
      : state.supplierTab === 'Return_Pending'
        ? retPend
        : state.supplierTab === 'Ready_To_Bill'
          ? ready
          : closed;

  if (state.supplierSearch) {
    const q = state.supplierSearch;
    list = list.filter((i) =>
      (i.patient_name || '').toLowerCase().includes(q) ||
      (i.uhid || '').toLowerCase().includes(q) ||
      (i.indent_code || '').toLowerCase().includes(q) ||
      (i.challan_no || '').toLowerCase().includes(q) ||
      (i.doctor_name || '').toLowerCase().includes(q)
    );
  }

  const customPanel = $('#supplier-custom-items-panel');
  if (customPanel) {
    const pendingCustom = [];
    state.indents.filter((i) => i.status !== 'Billed_Closed').forEach((ind) => {
      (ind.line_items || []).forEach((li) => {
        if (li.needs_supplier_naming) pendingCustom.push({ ind, li });
      });
    });
    if (pendingCustom.length > 0) {
      customPanel.classList.remove('hidden');
      customPanel.innerHTML = `
        <div class="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 shadow-sm space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="text-xs font-bold text-amber-950 uppercase tracking-wide">New Custom Items Requested by Residents (${pendingCustom.length})</div>
              <div class="text-[11px] text-amber-800">Map each generic/common name to your official Market Product Name &amp; Rate (or disapprove as Not Available) before issuing on Challan.</div>
            </div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            ${pendingCustom.map(({ ind, li }) => `
              <div class="bg-white border border-amber-200 rounded-xl p-3 flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="text-sm font-bold text-slate-900 truncate">${escapeHtml(li.item_name_snapshot)} <span class="text-xs font-normal text-slate-500">(${li.qty_requested} ${escapeHtml(li.unit_snapshot)})</span></div>
                  <div class="text-[11px] text-slate-500 truncate">${escapeHtml(ind.patient_name)} (${escapeHtml(ind.uhid)}) • Dr: ${escapeHtml(ind.doctor_name || '')}</div>
                </div>
                <button type="button" onclick="openCustomItemReviewModal(${ind.id}, ${li.id})" class="shrink-0 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold">Review Item</button>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    } else {
      customPanel.classList.add('hidden');
      customPanel.innerHTML = '';
    }
  }

  const container = $('#supplier-list');
  if (list.length === 0) {
    container.innerHTML = `<div class="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-400 text-sm">${state.supplierSearch ? 'No matching patients found' : 'No patient folders in this section'}</div>`;
    return;
  }

  container.innerHTML = list.map((ind) => {
    const isPmjay = ind.patient_type === 'PMJAY';
    const typePill = isPmjay
      ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">PM-JAY</span>'
      : '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">Non-PMJAY</span>';
    const hasReturns = Boolean(ind.return_challan_no) || (ind.line_items || []).some((li) => Number(li.qty_returned || 0) > 0);
    const { pmjayFreeItems, paidItems, pmjayTotal, paidTotal } = splitBillsForIndent(ind);
    const isExpanded = ind.status === 'Pending' ? !state.supplierExpanded.has(-ind.id) : state.supplierExpanded.has(ind.id);
    const totalItems = (ind.line_items || []).length;
    const isAddonPending = ind.status === 'Pending' && Boolean(ind.challan_no);
    const allChallans = Array.from(new Set([ind.challan_no, ...(ind.line_items || []).map((li) => li.challan_no)].filter(Boolean)));

    return `
    <div class="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
      <div onclick="toggleSupplierCard(${ind.status === 'Pending' ? -ind.id : ind.id})" class="cursor-pointer select-none flex flex-wrap items-start justify-between gap-2 ${isExpanded ? 'border-b border-slate-100 pb-2.5' : ''}">
        <div class="space-y-1 flex-1 min-w-[220px]">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-slate-400 text-xs font-bold">${isExpanded ? '▾' : '▸'}</span>
            <span class="font-bold text-slate-900">${ind.patient_name} (${ind.uhid})</span>
            ${typePill}
            ${supplierPatientTag(ind)}
            ${statusBadge(ind.status)}
          </div>
          <div class="text-xs text-slate-500">${ind.indent_code} • ${ind.ward_ot} • <span class="font-semibold text-teal-800">Resident: ${ind.doctor_name || ''}</span> • ${totalItems} item(s)${allChallans.length ? ` • Challan: <span class="font-semibold text-sky-700">${allChallans.join(', ')}</span>` : ''}</div>
          ${renderTimestampsStrip(ind)}
        </div>
        <div class="flex flex-wrap items-center gap-1.5" onclick="event.stopPropagation()">
          <button onclick="viewPrescription(${ind.id})" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold">View Rx</button>
          ${ind.challan_no ? `<button onclick="viewChallanAndReturns(${ind.id})" class="px-2.5 py-1 rounded-lg bg-sky-100 hover:bg-sky-200 text-sky-900 text-xs font-semibold">View Challan</button>` : ''}
          ${hasReturns ? `<button onclick="viewReturnChallan(${ind.id})" class="px-2.5 py-1 rounded-lg bg-purple-100 hover:bg-purple-200 text-purple-900 text-xs font-semibold">Return Challan</button>` : ''}
        </div>
      </div>

      ${isExpanded ? `
      <div class="space-y-2">
        ${ind.line_items.map((li) => {
          const isUnissuedItem = ind.status === 'Pending' && (!li.challan_no && Number(li.qty_issued || 0) === 0 || !isAddonPending);
          return `
          <div class="flex flex-col gap-2 border ${li.needs_supplier_naming ? 'border-amber-300 bg-amber-50/60' : 'border-slate-100 bg-slate-50/50'} rounded-xl p-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="min-w-[180px] flex-1">
                <div class="text-sm font-semibold text-slate-900">
                  ${li.item_name_snapshot} <span class="text-xs font-normal text-slate-400">(${li.unit_snapshot})</span>
                  ${li.is_addon ? '<span class="ml-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-teal-100 text-teal-800">Add-on</span>' : ''}
                  ${li.challan_no ? `<span class="ml-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-100 text-sky-800">${li.challan_no}</span>` : ''}
                  ${li.needs_supplier_naming ? '<span class="ml-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-200 text-amber-950">New Item — Set Trade Name</span>' : ''}
                </div>
                <div class="text-xs text-slate-500">Req: <strong>${li.qty_requested}</strong> • Issued: <strong>${li.qty_issued}</strong> • Ret: <strong>${li.qty_returned}</strong> • Net: <strong>${li.net_used}</strong>${li.created_at ? ` • <span class="text-[10px] text-slate-400">${formatDateTime(li.created_at)}</span>` : ''}</div>
              </div>
              ${isUnissuedItem ? `
                <div class="flex flex-wrap items-center gap-2">
                  <input type="number" min="0" max="${li.qty_requested}" value="${li.qty_issued || li.qty_requested}" data-ind="${ind.id}" data-lid="${li.id}" class="sup-iss-inp w-16 text-center border border-slate-300 rounded-lg py-1 text-sm font-bold bg-white" />
                  <input type="text" placeholder="Remark (e.g. 1 only)" value="${li.supplier_remark || ''}" data-ind="${ind.id}" data-lid="${li.id}" class="sup-rem-inp w-36 border border-slate-300 rounded-lg px-2 py-1 text-xs bg-white" />
                </div>
              ` : `<span class="text-xs text-slate-600">${li.supplier_remark || ''}</span>`}
            </div>
            ${isUnissuedItem && li.needs_supplier_naming ? `
              <div class="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-amber-200">
                <span class="text-[11px] font-semibold text-amber-900">Generic/common name requested — map Market Product Name or Disapprove before Challan:</span>
                <button type="button" onclick="openCustomItemReviewModal(${ind.id}, ${li.id})" class="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold">Set Market Name / Approve or Disapprove</button>
              </div>
            ` : ''}
          </div>
        `;
        }).join('')}
      </div>
      ` : ''}

      ${ind.status === 'Pending' ? `
        <button onclick="supplierIssue(${ind.id})" class="w-full sm:w-auto px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-bold">${isAddonPending ? 'Issue Add-on as Separate Challan' : 'Issue &amp; Generate Delivery Challan'}</button>
      ` : ''}

      ${ind.status === 'Issued' ? `
        <div class="bg-sky-50 border border-sky-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
          <div class="text-xs text-sky-950">
            <strong>Challan Issued:</strong> ${allChallans.join(', ')}. Approve &amp; add to cumulative bill (returns, if any, will be omitted).
          </div>
          <div class="flex flex-wrap gap-2">
            <button onclick="printIndentDoc(${ind.id}, 'challan')" class="px-3 py-1.5 rounded-xl bg-white border border-sky-300 text-sky-900 text-xs font-bold">Print Challan</button>
            <button onclick="supplierAddToBill(${ind.id})" class="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">Approve &amp; Add to Bill</button>
          </div>
        </div>
      ` : ''}

      ${ind.status === 'Return_Pending' ? `
        <div class="bg-purple-50 border border-purple-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
          <div class="text-xs text-purple-950">Returned stock logged (${ind.return_challan_no || 'Return Challan'}). Confirm receipt to omit returns from cumulative bill.</div>
          <button onclick="supplierConfirmReturn(${ind.id})" class="w-full sm:w-auto px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold">Confirm Return &amp; Add to Bill</button>
        </div>
      ` : ''}

      ${ind.status === 'Ready_To_Bill' ? `
        <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-3 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="text-xs text-emerald-900">
              <strong>Cumulative Net Summary Ready:</strong>
              Bill 1 (PM-JAY Fund): <strong>${pmjayFreeItems.length} items (₹${pmjayTotal.toFixed(2)})</strong> •
              Bill 2 (Paid / Non-PMJAY): <strong>${paidItems.length} items (₹${paidTotal.toFixed(2)})</strong>
            </div>
            <div class="flex flex-wrap gap-2">
              <button onclick="viewFinalBills(${ind.id})" class="px-3 py-2 rounded-xl bg-white border border-emerald-300 text-emerald-900 text-xs font-bold">Preview 2 Bills</button>
              <button onclick="printIndentDoc(${ind.id}, 'challan')" class="px-3 py-2 rounded-xl bg-white border border-emerald-300 text-emerald-900 text-xs font-bold">Print Net Challan</button>
              <button onclick="supplierCloseFolder(${ind.id})" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">Confirm Final Bill &amp; Send to Admin</button>
            </div>
          </div>
        </div>
      ` : ''}

      ${ind.status === 'Billed_Closed' ? `
        <div class="bg-indigo-50 border border-indigo-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
          <div class="text-xs text-indigo-950">Final 2 Bills sent to PM-JAY Admin • Bill 1 PM-JAY (${pmjayFreeItems.length} items, ₹${pmjayTotal.toFixed(2)}) • Bill 2 Paid (${paidItems.length} items, ₹${paidTotal.toFixed(2)})</div>
          <button onclick="viewFinalBills(${ind.id})" class="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold">View / Print 2 Bills</button>
        </div>
      ` : ''}
    </div>
  `;
  }).join('');
}

window.openCustomItemReviewModal = function openCustomItemReviewModal(indentId, lineItemId) {
  const ind = state.indents.find((i) => i.id === indentId);
  if (!ind) return;
  const li = (ind.line_items || []).find((x) => x.id === lineItemId);
  if (!li) return;
  openModal('New Custom Item — Supplier Review', `
    <div class="space-y-3">
      <div class="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs space-y-1">
        <div class="font-bold text-amber-950">Resident's Generic / Common Name:</div>
        <div class="text-sm font-bold text-slate-900">${escapeHtml(li.item_name_snapshot)} (${li.qty_requested} ${escapeHtml(li.unit_snapshot)})</div>
        <div class="text-slate-600">Patient: ${escapeHtml(ind.patient_name)} (${escapeHtml(ind.uhid)}) • Resident: ${escapeHtml(ind.doctor_name || '')}</div>
      </div>
      <div>
        <label class="block text-xs font-semibold text-slate-700 mb-1">Official Market / Brand Product Name (for Master List &amp; Challan) *</label>
        <input id="ci-market-name" type="text" value="${escapeHtml(li.item_name_snapshot)}" placeholder="Enter exact marketed product name" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold" />
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1">Category</label>
          <select id="ci-cat" class="w-full rounded-xl border border-slate-300 px-2 py-2 text-xs bg-white">
            <option value="Surgical">Surgical</option>
            <option value="Suture">Suture</option>
            <option value="Medication">Medication</option>
            <option value="Implant">Implant</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1">Unit</label>
          <input id="ci-unit" type="text" value="${escapeHtml(li.unit_snapshot || 'Pc')}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1">Rate / Cost (₹) *</label>
          <input id="ci-rate" type="number" step="0.01" min="0" value="${li.rate_snapshot ?? ''}" placeholder="0.00" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1">MRP (₹)</label>
          <input id="ci-mrp" type="number" step="0.01" min="0" value="" placeholder="Optional" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        </div>
      </div>
      <label class="flex items-center gap-2 text-xs font-semibold text-slate-700">
        <input id="ci-mou" type="checkbox" ${li.is_mou_covered ? 'checked' : ''} /> PM-JAY MOU Covered (Free to PM-JAY Patient; Claimed from PM-JAY Funds)
      </label>
      <div class="border-t border-slate-200 pt-3 space-y-2">
        <button id="btn-ci-approve" type="button" class="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm">Approve &amp; Save Market Name to Master List</button>
        <div class="flex gap-2">
          <input id="ci-disapprove-reason" type="text" value="Not available with supplier" placeholder="Reason if unavailable" class="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs" />
          <button id="btn-ci-disapprove" type="button" class="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs">Disapprove (Not Available)</button>
        </div>
      </div>
    </div>
  `);

  $('#btn-ci-approve').addEventListener('click', async () => {
    try {
      const item_name = capitalizeFirst($('#ci-market-name').value);
      const unit = capitalizeFirst($('#ci-unit').value || 'Pc');
      const category = $('#ci-cat').value || 'Surgical';
      const approx_rate = $('#ci-rate').value;
      const mrp = $('#ci-mrp').value;
      if (!item_name) return showToast('Enter Official Market Product Name', true);
      if (approx_rate === '') return showToast('Enter Rate / Cost (₹)', true);
      await api(`/api/indents/${indentId}/review-custom-item`, {
        method: 'POST',
        body: JSON.stringify({
          line_item_id: lineItemId,
          action: 'approve',
          item_name,
          category,
          unit,
          approx_rate: Number(approx_rate),
          mrp: mrp !== '' ? Number(mrp) : null,
          is_mou_covered: $('#ci-mou').checked,
        }),
      });
      closeModal();
      await bootstrap();
      showToast(`Saved "${item_name}" to Master List & updated Challan item`);
    } catch (e) {
      showToast(e.message, true);
    }
  });

  $('#btn-ci-disapprove').addEventListener('click', async () => {
    try {
      const reason = $('#ci-disapprove-reason').value.trim() || 'Not available with supplier';
      await api(`/api/indents/${indentId}/review-custom-item`, {
        method: 'POST',
        body: JSON.stringify({
          line_item_id: lineItemId,
          action: 'disapprove',
          reason,
        }),
      });
      closeModal();
      await loadIndents();
      showToast('Marked item as Not Available on Challan');
    } catch (e) {
      showToast(e.message, true);
    }
  });
};

window.supplierIssue = async function supplierIssue(indentId) {
  const ind = state.indents.find((i) => i.id === indentId);
  const unreviewed = (ind?.line_items || []).find((li) => li.needs_supplier_naming);
  if (unreviewed) {
    showToast('Please review & map the Market Product Name (or Disapprove) first', true);
    window.openCustomItemReviewModal(indentId, unreviewed.id);
    return;
  }
  const issued_qtys = {};
  const remarks = {};
  $$(`.sup-iss-inp[data-ind="${indentId}"]`).forEach((inp) => { issued_qtys[inp.dataset.lid] = Number(inp.value) || 0; });
  $$(`.sup-rem-inp[data-ind="${indentId}"]`).forEach((inp) => { remarks[inp.dataset.lid] = inp.value.trim(); });
  try {
    const res = await api(`/api/indents/${indentId}/issue`, {
      method: 'POST',
      body: JSON.stringify({ issued_qtys, remarks }),
    });
    await loadIndents();
    showToast(`Issued via Challan ${res.issued_challan_no || res.indent.challan_no}`);
  } catch (e) {
    showToast(e.message, true);
  }
};

window.supplierAddToBill = async function supplierAddToBill(indentId) {
  try {
    await api(`/api/indents/${indentId}/add-to-bill`, { method: 'POST', body: '{}' });
    await loadIndents();
    showToast('Approved & added to cumulative bill');
  } catch (e) {
    showToast(e.message, true);
  }
};

window.supplierConfirmReturn = async function supplierConfirmReturn(indentId) {
  try {
    await api(`/api/indents/${indentId}/confirm-return`, { method: 'POST', body: '{}' });
    await loadIndents();
    showToast('Returns confirmed & omitted from bill');
  } catch (e) {
    showToast(e.message, true);
  }
};

window.supplierCloseFolder = async function supplierCloseFolder(indentId) {
  try {
    await api(`/api/indents/${indentId}/close-bill`, {
      method: 'POST',
      body: JSON.stringify({ supplier_note: 'Net consumed summary handed to supplier GST billing' }),
    });
    await loadIndents();
    showToast('Folder closed');
  } catch (e) {
    showToast(e.message, true);
  }
};

// ==================== PM-JAY ADMIN PORTAL ====================
$$('.patab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.pmjayAdminTab = btn.dataset.patab;
    $$('.patab-btn').forEach((b) => {
      b.className = b === btn
        ? 'patab-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-100 text-indigo-900'
        : 'patab-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-700';
    });
    renderPmjayAdminPortal();
  });
});

function renderPmjayAdminPortal() {
  const kpiEl = $('#pmjay-admin-kpis');
  const listEl = $('#pmjay-admin-list');
  if (!kpiEl || !listEl) return;

  const finalBills = state.indents.filter((i) => i.status === 'Billed_Closed');
  const sentRx = state.indents;
  const returnChallans = state.indents.filter((i) => Boolean(i.return_challan_no) || (i.line_items || []).some((li) => Number(li.qty_returned || 0) > 0));
  const netReady = state.indents.filter((i) => i.status === 'Ready_To_Bill' || i.status === 'Billed_Closed');

  $('#pa-cnt-bills').textContent = finalBills.length;
  $('#pa-cnt-rx').textContent = sentRx.length;
  $('#pa-cnt-ret').textContent = returnChallans.length;
  $('#pa-cnt-net').textContent = netReady.length;

  let totalPmjayBillsAmt = 0;
  let totalPaidBillsAmt = 0;
  finalBills.forEach((ind) => {
    const s = splitBillsForIndent(ind);
    totalPmjayBillsAmt += s.pmjayTotal;
    totalPaidBillsAmt += s.paidTotal;
  });

  kpiEl.innerHTML = [
    ['Final Bills Sent', finalBills.length, 'bg-indigo-50 border-indigo-200'],
    ['PM-JAY Fund Claims', `₹${totalPmjayBillsAmt.toFixed(2)}`, 'bg-emerald-50 border-emerald-200'],
    ['Paid Bills Total', `₹${totalPaidBillsAmt.toFixed(2)}`, 'bg-amber-50 border-amber-200'],
    ['Return Challans', returnChallans.length, 'bg-purple-50 border-purple-200'],
  ].map(([lbl, val, cls]) => `
    <div class="rounded-xl border p-3 ${cls}">
      <div class="text-[11px] font-bold text-slate-500 uppercase">${lbl}</div>
      <div class="text-lg sm:text-xl font-bold text-slate-900">${val}</div>
    </div>
  `).join('');

  const list = state.pmjayAdminTab === 'Final_Bills'
    ? finalBills
    : state.pmjayAdminTab === 'Sent_Rx'
      ? sentRx
      : state.pmjayAdminTab === 'Return_Challans'
        ? returnChallans
        : netReady;

  if (list.length === 0) {
    listEl.innerHTML = '<div class="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-400 text-sm">No records in this section</div>';
    return;
  }

  listEl.innerHTML = list.map((ind) => {
    const isPmjay = ind.patient_type === 'PMJAY';
    const hasReturns = Boolean(ind.return_challan_no) || (ind.line_items || []).some((li) => Number(li.qty_returned || 0) > 0);
    const { pmjayFreeItems, paidItems, pmjayTotal, paidTotal } = splitBillsForIndent(ind);
    const retCount = (ind.line_items || []).reduce((acc, li) => acc + Number(li.qty_returned || 0), 0);

    return `
      <div class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3">
        <div class="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
          <div class="space-y-1">
            <div class="font-bold text-slate-900">
              ${ind.patient_name} (${ind.uhid})
              <span class="ml-1 text-[10px] font-bold px-2 py-0.5 rounded ${isPmjay ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">${isPmjay ? 'PM-JAY' : 'Non-PMJAY'}</span>
            </div>
            <div class="text-xs text-slate-500">${ind.indent_code} • ${ind.ward_ot} • <span class="font-semibold text-teal-800">Resident: ${ind.doctor_name || ''}</span></div>
            ${renderTimestampsStrip(ind)}
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            ${statusBadge(ind.status)}
            <button onclick="viewPrescription(${ind.id})" class="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-semibold">View Rx</button>
            ${ind.challan_no ? `<button onclick="viewChallanAndReturns(${ind.id})" class="px-2.5 py-1 rounded-lg bg-sky-600 text-white text-xs font-semibold">Delivery Challan</button>` : ''}
            ${hasReturns ? `<button onclick="viewReturnChallan(${ind.id})" class="px-2.5 py-1 rounded-lg bg-purple-600 text-white text-xs font-semibold">Return Challan</button>` : ''}
            ${ind.status === 'Billed_Closed' ? `<button onclick="viewFinalBills(${ind.id})" class="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-semibold">Final 2 Bills</button>` : ''}
          </div>
        </div>

        ${state.pmjayAdminTab === 'Return_Challans' ? `
          <div class="bg-purple-50/70 border border-purple-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <strong>Return Challan:</strong> ${ind.return_challan_no || ('RET-' + (ind.challan_no || ind.indent_code))} •
              Total Units Returned: <strong>${retCount}</strong> •
              Confirmed: <strong>${ind.return_confirmed_at ? formatDateTime(ind.return_confirmed_at) : 'Pending Supplier Confirmation'}</strong>
            </div>
            <button onclick="printIndentDoc(${ind.id}, 'return')" class="px-3 py-1.5 rounded-lg bg-purple-600 text-white font-bold">Download Return Challan PDF</button>
          </div>
        ` : ''}

        ${(state.pmjayAdminTab === 'Final_Bills' || state.pmjayAdminTab === 'Net_Summary') ? `
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div class="border border-emerald-200 rounded-xl p-3 bg-emerald-50/50 space-y-1.5">
              <div class="flex items-center justify-between">
                <span class="text-xs font-bold text-emerald-900">Bill 1: PM-JAY Items (Fund Claim)</span>
                <span class="text-xs font-bold text-emerald-800">₹${pmjayTotal.toFixed(2)}</span>
              </div>
              <div class="text-[11px] text-emerald-800">${pmjayFreeItems.length} item(s) • Patient ₹0.00 (Claimable from PM-JAY Funds)</div>
              <button onclick="printIndentDoc(${ind.id}, 'bill', 'PMJAY_FREE')" class="w-full py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold">Download Bill 1 PDF</button>
            </div>
            <div class="border border-amber-200 rounded-xl p-3 bg-amber-50/50 space-y-1.5">
              <div class="flex items-center justify-between">
                <span class="text-xs font-bold text-amber-900">Bill 2: Paid / Non-PMJAY Items</span>
                <span class="text-xs font-bold text-amber-900">₹${paidTotal.toFixed(2)}</span>
              </div>
              <div class="text-[11px] text-amber-900">${paidItems.length} chargeable item(s) net consumed</div>
              <button onclick="printIndentDoc(${ind.id}, 'bill', 'PAID')" class="w-full py-1.5 rounded-lg bg-amber-600 text-white text-xs font-bold">Download Bill 2 PDF</button>
            </div>
          </div>
          <div class="flex flex-wrap justify-end gap-2">
            <button onclick="viewFinalBills(${ind.id})" class="px-3 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs font-bold">Inspect Both Bills</button>
            <button onclick="printIndentDoc(${ind.id}, 'bill', 'BOTH')" class="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold">Download Combined 2-Bill PDF</button>
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
}

// ==================== ADMIN MONTHLY AUDIT ====================
function renderAccountsPortal() {
  const counts = {
    Total: state.indents.length,
    Pending: state.indents.filter((i) => i.status === 'Pending').length,
    Issued: state.indents.filter((i) => i.status === 'Issued' || i.status === 'Return_Pending').length,
    Ready: state.indents.filter((i) => i.status === 'Ready_To_Bill').length,
    Closed: state.indents.filter((i) => i.status === 'Billed_Closed').length,
  };
  $('#accounts-kpis').innerHTML = [
    ['Folders', counts.Total, 'bg-white border-slate-200'],
    ['Pending', counts.Pending, 'bg-amber-50 border-amber-200'],
    ['Issued', counts.Issued, 'bg-sky-50 border-sky-200'],
    ['Net Ready', counts.Ready, 'bg-emerald-50 border-emerald-200'],
    ['Closed', counts.Closed, 'bg-slate-100 border-slate-300'],
  ].map(([lbl, val, cls]) => `
    <div class="rounded-xl border p-3 ${cls}">
      <div class="text-[11px] font-bold text-slate-500 uppercase">${lbl}</div>
      <div class="text-xl font-bold text-slate-900">${val}</div>
    </div>
  `).join('');

  $('#accounts-table-body').innerHTML = state.indents.map((ind) => {
    const ptCost = (ind.line_items || []).reduce((acc, li) => {
      const q = ind.status === 'Pending' ? Number(li.qty_requested || 0) : Number(li.net_used || 0);
      const r = li.patient_charge_rate != null ? Number(li.patient_charge_rate) : 0;
      return acc + q * r;
    }, 0);
    return `
      <tr>
        <td class="px-3 py-2">
          <div class="font-semibold">${ind.indent_date}</div>
          <div class="text-[11px] text-slate-400">${ind.indent_code}</div>
        </td>
        <td class="px-3 py-2">
          <div class="font-semibold">${ind.patient_name} (${ind.uhid})</div>
          <div class="text-[11px] text-slate-500">${ind.patient_type === 'PMJAY' ? 'PM-JAY' : 'Non-PMJAY'} • ${ind.ward_ot} • ${ind.doctor_name || ''}</div>
        </td>
        <td class="px-3 py-2 text-xs">${ind.challan_no || '-'}</td>
        <td class="px-3 py-2">${statusBadge(ind.status)}</td>
        <td class="px-3 py-2 text-right font-semibold">₹${ptCost.toFixed(2)}</td>
        <td class="px-3 py-2 text-right space-x-1">
          <button onclick="viewPrescription(${ind.id})" class="px-2 py-1 rounded bg-slate-900 text-white text-xs">Rx</button>
          ${ind.challan_no ? `<button onclick="viewChallanAndReturns(${ind.id})" class="px-2 py-1 rounded bg-sky-600 text-white text-xs">Challan</button>` : ''}
          ${ind.return_challan_no ? `<button onclick="viewReturnChallan(${ind.id})" class="px-2 py-1 rounded bg-purple-600 text-white text-xs">Ret</button>` : ''}
        </td>
      </tr>
    `;
  }).join('') || '<tr><td colspan="6" class="text-center py-6 text-slate-400">No records</td></tr>';
}

// ==================== SIGNATURES & CATALOG ====================
$('#sig-mode-with').addEventListener('click', () => {
  state.sigMode = 'with_bg';
  $('#sig-mode-with').className = 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white';
  $('#sig-mode-no').className = 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-200 text-slate-700';
  renderSignaturesGrid();
});
$('#sig-mode-no').addEventListener('click', () => {
  state.sigMode = 'no_bg';
  $('#sig-mode-no').className = 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white';
  $('#sig-mode-with').className = 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-200 text-slate-700';
  renderSignaturesGrid();
});

function renderSignaturesGrid() {
  $('#signatures-grid').innerHTML = state.doctors.map((d) => {
    const src = state.sigMode === 'with_bg' ? '/' + d.signature_with_bg : '/' + d.signature_no_bg;
    const bgCls = state.sigMode === 'with_bg' ? 'bg-white' : 'checker-bg';
    return `
      <div class="border border-slate-200 rounded-xl p-2.5 space-y-1.5">
        <div class="h-16 flex items-center justify-center rounded border border-slate-100 p-1.5 ${bgCls}">
          <img src="${src}" alt="${d.name}" class="max-h-12 object-contain" />
        </div>
        <div class="text-xs font-semibold text-slate-900 truncate">${d.name}</div>
      </div>
    `;
  }).join('');
}

$('#catalog-filter').addEventListener('input', renderCatalogTable);
$('#catalog-category-filter').addEventListener('change', renderCatalogTable);
function renderCatalogTable() {
  const catSel = $('#catalog-category-filter');
  if (catSel && catSel.options.length === 0 && state.items.length > 0) {
    const cats = Array.from(new Set(state.items.map((i) => i.category).filter(Boolean)));
    catSel.innerHTML = '<option value="">All Categories</option>' + cats.map((c) => `<option value="${c}">${c}</option>`).join('');
  }
  const catQ = catSel ? catSel.value : '';
  const q = ($('#catalog-filter').value || '').trim().toLowerCase();
  const filtered = state.items.filter((it) =>
    (!catQ || it.category === catQ) &&
    (!q || it.item_name.toLowerCase().includes(q) || (it.category || '').toLowerCase().includes(q))
  );
  $('#catalog-count').textContent = filtered.length;
  $('#catalog-table-body').innerHTML = filtered.map((it) => `
    <tr>
      <td class="px-3 py-1.5 font-medium">${it.item_name}</td>
      <td class="px-3 py-1.5 text-[11px] text-slate-600">${it.category || '-'}</td>
      <td class="px-3 py-1.5 text-xs">${it.unit}</td>
      <td class="px-3 py-1.5 text-right text-xs">${it.approx_rate != null ? '₹' + Number(it.approx_rate).toFixed(2) : '-'}</td>
      <td class="px-3 py-1.5 text-center text-xs">${Number(it.is_mou_covered) === 1 ? '<span class="text-emerald-700 font-bold">MOU Free</span>' : '<span class="text-amber-700">Chargeable</span>'}</td>
    </tr>
  `).join('');
}

bootstrap().catch((err) => showToast(err.message, true));
