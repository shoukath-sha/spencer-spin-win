import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const CONFIG = window.SPENCER_CONFIG || {};
const SUPABASE_URL = String(CONFIG.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_ANON_KEY = String(CONFIG.SUPABASE_ANON_KEY || '');

const PRIZE_CATALOG = [
  { name: 'Phone Case', category: 'Protection' },
  { name: 'AirPods', category: 'Audio' },
  { name: 'Wired Headset', category: 'Audio' },
  { name: 'Screen Guard', category: 'Display Care' },
  { name: 'Purchase Voucher', category: 'Store Credit' },
  { name: 'Better Luck Next Time', category: 'Non-Winning' },
];

const CLAIM_STATUS_OPTIONS = [
  'Pending',
  'Screenshot Received',
  'Verified',
  'Rejected',
  'Delivered',
  'Not Applicable',
];

const VERIFICATION_OPTIONS = ['Unverified', 'Pending', 'Verified', 'Rejected'];
const DELIVERY_OPTIONS = ['Not Applicable', 'Pending', 'Delivered'];

// DOM references
const authSection = document.getElementById('admin-auth-section');
const adminDashboard = document.getElementById('admin-dashboard');
const headerActions = document.getElementById('admin-header-actions');
const adminUserPill = document.getElementById('admin-user-pill');
const loginForm = document.getElementById('admin-login-form');
const emailInput = document.getElementById('admin-email');
const passwordInput = document.getElementById('admin-password');
const togglePasswordBtn = document.getElementById('toggle-password-btn');
const loginBtn = document.getElementById('admin-login-btn');
const authErrorMsg = document.getElementById('auth-error-msg');
const signoutBtn = document.getElementById('signout-btn');
const refreshBtn = document.getElementById('refresh-report-btn');
const exportCsvBtn = document.getElementById('export-csv-btn');
const adminStatusMsg = document.getElementById('admin-status-msg');

const contestStatusSelect = document.getElementById('contest-status-select');
const saveContestStatusBtn = document.getElementById('save-contest-status-btn');

const kpiTotalParticipants = document.getElementById('kpi-total-participants');
const kpiTotalSpins = document.getElementById('kpi-total-spins');
const kpiWinningSpins = document.getElementById('kpi-winning-spins');
const kpiLosingSpins = document.getElementById('kpi-losing-spins');
const kpiAirpods = document.getElementById('kpi-airpods');
const kpiHeadsets = document.getElementById('kpi-headsets');
const kpiPhoneCases = document.getElementById('kpi-phone-cases');
const kpiScreenGuards = document.getElementById('kpi-screen-guards');
const kpiVouchers = document.getElementById('kpi-vouchers');

const inventoryBody = document.getElementById('inventory-body');
const recordsBody = document.getElementById('participant-records-body');

const filterPhone = document.getElementById('filter-phone');
const filterPrize = document.getElementById('filter-prize');
const filterDate = document.getElementById('filter-date');
const filterClaimStatus = document.getElementById('filter-claim-status');
const clearFiltersBtn = document.getElementById('clear-filters-btn');

const detailDialog = document.getElementById('participant-detail-dialog');
const detailList = document.getElementById('participant-detail-list');

let allSpinRecords = [];
let allParticipants = [];
let contestSettings = null;
let statusTimer = null;

const isConfigured = Boolean(
  SUPABASE_URL &&
  SUPABASE_ANON_KEY &&
  !SUPABASE_URL.includes('YOUR_PROJECT_REF') &&
  !SUPABASE_ANON_KEY.includes('YOUR_SUPABASE_')
);

const supabase = isConfigured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

function showAuthError(message) {
  if (!message) {
    authErrorMsg.textContent = '';
    authErrorMsg.hidden = true;
    return;
  }
  authErrorMsg.textContent = message;
  authErrorMsg.hidden = false;
}

function showDashboardStatus(message, isError = false) {
  if (!adminStatusMsg) return;
  adminStatusMsg.textContent = message;
  adminStatusMsg.className = isError ? 'admin-status is-error' : 'admin-status';
  adminStatusMsg.hidden = false;
  window.clearTimeout(statusTimer);
  statusTimer = window.setTimeout(() => {
    adminStatusMsg.hidden = true;
  }, 5000);
}

function formatDateTime(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function toLocalDateKey(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function createSelect(options, currentValue, ariaLabel) {
  const select = document.createElement('select');
  select.className = 'table-select';
  select.setAttribute('aria-label', ariaLabel);
  for (const opt of options) {
    const optionEl = document.createElement('option');
    optionEl.value = opt;
    optionEl.textContent = opt;
    if (opt === currentValue) {
      optionEl.selected = true;
    }
    select.appendChild(optionEl);
  }
  return select;
}

function getFilteredRecords() {
  const query = filterPhone.value.trim().toLowerCase();
  const prizeFilter = filterPrize.value;
  const dateFilter = filterDate.value;
  const claimFilter = filterClaimStatus.value;

  return allSpinRecords.filter((rec) => {
    const name = String(rec.participant_name || '').toLowerCase();
    const phone = String(rec.participant_phone || '').toLowerCase();
    if (query && !name.includes(query) && !phone.includes(query)) return false;
    if (prizeFilter !== 'all' && rec.prize_name !== prizeFilter) return false;
    if (claimFilter !== 'all' && rec.prize_claim_status !== claimFilter) return false;
    if (dateFilter && toLocalDateKey(rec.created_at) !== dateFilter) return false;
    return true;
  });
}

function renderSummaryAndInventory() {
  const totalParticipants = allParticipants.length;
  const totalSpins = allSpinRecords.length;

  const counts = new Map();
  for (const item of PRIZE_CATALOG) {
    counts.set(item.name, 0);
  }

  let winningSpins = 0;
  let losingSpins = 0;

  for (const rec of allSpinRecords) {
    const name = rec.prize_name || 'Better Luck Next Time';
    counts.set(name, (counts.get(name) || 0) + 1);
    if (name === 'Better Luck Next Time') {
      losingSpins += 1;
    } else {
      winningSpins += 1;
    }
  }

  kpiTotalParticipants.textContent = String(totalParticipants);
  kpiTotalSpins.textContent = String(totalSpins);
  kpiWinningSpins.textContent = String(winningSpins);
  kpiLosingSpins.textContent = String(losingSpins);

  kpiAirpods.textContent = String(counts.get('AirPods') || 0);
  kpiHeadsets.textContent = String(counts.get('Wired Headset') || 0);
  kpiPhoneCases.textContent = String(counts.get('Phone Case') || 0);
  kpiScreenGuards.textContent = String(counts.get('Screen Guard') || 0);
  kpiVouchers.textContent = String(counts.get('Purchase Voucher') || 0);

  if (contestSettings && contestStatusSelect) {
    contestStatusSelect.value = contestSettings.contest_status || 'active';
  }

  const inventory = (contestSettings && contestSettings.remaining_prize_inventory) || {};
  inventoryBody.replaceChildren();

  for (const item of PRIZE_CATALOG) {
    const wonCount = counts.get(item.name) || 0;
    const share = totalSpins > 0 ? `${((wonCount / totalSpins) * 100).toFixed(1)}%` : '0.0%';
    const remainingVal = item.name === 'Better Luck Next Time'
      ? 'Unlimited'
      : Object.prototype.hasOwnProperty.call(inventory, item.name)
        ? String(inventory[item.name])
        : '0';

    const tr = document.createElement('tr');
    const tdName = document.createElement('td');
    tdName.textContent = item.name;
    const tdCat = document.createElement('td');
    tdCat.textContent = item.category;
    const tdWon = document.createElement('td');
    tdWon.textContent = String(wonCount);
    const tdShare = document.createElement('td');
    tdShare.textContent = share;
    const tdRem = document.createElement('td');
    tdRem.textContent = remainingVal;

    tr.append(tdName, tdCat, tdWon, tdShare, tdRem);
    inventoryBody.appendChild(tr);
  }
}

function openParticipantDetail(record) {
  detailList.replaceChildren();
  const fields = [
    ['Participant Name', record.participant_name || '—'],
    ['Mobile Number', record.participant_phone || '—'],
    ['Participant ID', record.participant_id || '—'],
    ['Spin Number', `#${record.spin_number}`],
    ['Prize Won', record.prize_name],
    ['Category', record.prize_category],
    ['Participated At', formatDateTime(record.created_at)],
    ['Terms Accepted', record.terms_accepted ? `Yes (${formatDateTime(record.terms_accepted_at)})` : 'No'],
    ['Claim Status', record.prize_claim_status],
    ['Verification Status', record.verification_status],
    ['Delivery Status', record.delivery_status],
  ];

  for (const [label, value] of fields) {
    const row = document.createElement('div');
    row.className = 'detail-row';
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = String(value);
    row.append(dt, dd);
    detailList.appendChild(row);
  }

  detailDialog.returnValue = '';
  detailDialog.showModal();
}

function renderRecordsTable() {
  const filtered = getFilteredRecords();
  recordsBody.replaceChildren();

  if (filtered.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 10;
    td.className = 'empty-cell';
    td.textContent = 'No participant records match your filters.';
    tr.appendChild(td);
    recordsBody.appendChild(tr);
    return;
  }

  for (const rec of filtered) {
    const tr = document.createElement('tr');

    const tdSpin = document.createElement('td');
    tdSpin.textContent = `#${rec.spin_number}`;

    const tdName = document.createElement('td');
    tdName.textContent = rec.participant_name || '—';

    const tdPhone = document.createElement('td');
    tdPhone.textContent = rec.participant_phone || '—';

    const tdPid = document.createElement('td');
    tdPid.className = 'mono-cell';
    tdPid.title = rec.participant_id;
    tdPid.textContent = `${String(rec.participant_id).slice(0, 8)}…`;

    const tdPrize = document.createElement('td');
    tdPrize.textContent = rec.prize_name;

    const tdTime = document.createElement('td');
    tdTime.textContent = formatDateTime(rec.created_at);

    const claimSelect = createSelect(
      CLAIM_STATUS_OPTIONS,
      rec.prize_claim_status,
      `Claim status for spin ${rec.spin_number}`
    );
    const tdClaim = document.createElement('td');
    tdClaim.appendChild(claimSelect);

    const verifSelect = createSelect(
      VERIFICATION_OPTIONS,
      rec.verification_status,
      `Verification status for spin ${rec.spin_number}`
    );
    const tdVerif = document.createElement('td');
    tdVerif.appendChild(verifSelect);

    const delivSelect = createSelect(
      DELIVERY_OPTIONS,
      rec.delivery_status,
      `Delivery status for spin ${rec.spin_number}`
    );
    const tdDeliv = document.createElement('td');
    tdDeliv.appendChild(delivSelect);

    const tdActions = document.createElement('td');
    const actionWrap = document.createElement('div');
    actionWrap.className = 'row-actions';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'btn-save-row';
    saveBtn.textContent = 'Save';
    saveBtn.addEventListener('click', async () => {
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving…';
      try {
        const { error } = await supabase
          .from('spin_records')
          .update({
            prize_claim_status: claimSelect.value,
            verification_status: verifSelect.value,
            delivery_status: delivSelect.value,
          })
          .eq('id', rec.id);

        if (error) {
          showDashboardStatus(`Failed to update Spin #${rec.spin_number}: ${error.message}`, true);
          return;
        }

        rec.prize_claim_status = claimSelect.value;
        rec.verification_status = verifSelect.value;
        rec.delivery_status = delivSelect.value;
        showDashboardStatus(`Updated claim & verification status for Spin #${rec.spin_number}.`);
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save';
      }
    });

    const viewBtn = document.createElement('button');
    viewBtn.type = 'button';
    viewBtn.className = 'btn-outline';
    viewBtn.style.minBlockSize = '2.15rem';
    viewBtn.style.padding = '0.3rem 0.75rem';
    viewBtn.style.fontSize = '0.8rem';
    viewBtn.textContent = 'View';
    viewBtn.addEventListener('click', () => openParticipantDetail(rec));

    actionWrap.append(saveBtn, viewBtn);
    tdActions.appendChild(actionWrap);

    tr.append(
      tdSpin,
      tdName,
      tdPhone,
      tdPid,
      tdPrize,
      tdTime,
      tdClaim,
      tdVerif,
      tdDeliv,
      tdActions
    );
    recordsBody.appendChild(tr);
  }
}

async function loadDashboardData() {
  if (!supabase) return;

  refreshBtn.disabled = true;
  try {
    const [settingsRes, participantsRes, spinsRes] = await Promise.all([
      supabase.from('contest_settings').select('*').eq('id', 1).single(),
      supabase
        .from('participants')
        .select('id, full_name, phone_number, created_at, terms_accepted, terms_accepted_at, participation_status')
        .order('created_at', { ascending: false }),
      supabase
        .from('spin_records')
        .select('id, participant_id, spin_number, prize_name, prize_category, created_at, prize_claim_status, verification_status, delivery_status')
        .order('spin_number', { ascending: false }),
    ]);

    if (settingsRes.error || participantsRes.error || spinsRes.error) {
      const err = settingsRes.error || participantsRes.error || spinsRes.error;
      showDashboardStatus(`Error loading data: ${err.message}`, true);
      return;
    }

    contestSettings = settingsRes.data;
    allParticipants = participantsRes.data || [];

    const participantById = new Map(allParticipants.map((p) => [p.id, p]));
    allSpinRecords = (spinsRes.data || []).map((sr) => {
      const p = participantById.get(sr.participant_id);
      return {
        ...sr,
        participant_name: p && p.full_name ? p.full_name : '—',
        participant_phone: p ? p.phone_number : 'Unknown',
        terms_accepted: p ? p.terms_accepted : false,
        terms_accepted_at: p ? p.terms_accepted_at : null,
      };
    });

    renderSummaryAndInventory();
    renderRecordsTable();
  } finally {
    refreshBtn.disabled = false;
  }
}

async function verifyAdminSession(session) {
  if (!supabase || !session?.user) {
    authSection.hidden = false;
    adminDashboard.hidden = true;
    headerActions.hidden = true;
    return false;
  }

  const { data: adminRow, error } = await supabase
    .from('admin_users')
    .select('id, admin_role')
    .eq('id', session.user.id)
    .maybeSingle();

  if (error) {
    await supabase.auth.signOut();
    authSection.hidden = false;
    adminDashboard.hidden = true;
    headerActions.hidden = true;
    showAuthError(`Authorization check failed: ${error.message}${error.code ? ` (${error.code})` : ''}.`);
    return false;
  }

  if (!adminRow) {
    await supabase.auth.signOut();
    authSection.hidden = false;
    adminDashboard.hidden = true;
    headerActions.hidden = true;
    showAuthError('Access denied: this user is not authorized in admin_users.');
    return false;
  }

  showAuthError('');
  authSection.hidden = true;
  adminDashboard.hidden = false;
  headerActions.hidden = false;
  adminUserPill.textContent = `${session.user.email} (${adminRow.admin_role})`;

  await loadDashboardData();
  return true;
}

function exportFilteredCsv() {
  const rows = getFilteredRecords();
  const header = [
    'Spin Number',
    'Participant Name',
    'Mobile Number',
    'Participant ID',
    'Prize Won',
    'Category',
    'Participated At',
    'Prize Claim Status',
    'Verification Status',
    'Delivery Status',
  ];

  const lines = [header.join(',')];
  const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;

  for (const r of rows) {
    lines.push([
      r.spin_number,
      escapeCsv(r.participant_name),
      escapeCsv(r.participant_phone),
      escapeCsv(r.participant_id),
      escapeCsv(r.prize_name),
      escapeCsv(r.prize_category),
      escapeCsv(r.created_at),
      escapeCsv(r.prize_claim_status),
      escapeCsv(r.verification_status),
      escapeCsv(r.delivery_status),
    ].join(','));
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `spencer-spin-contest-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

// Password visibility toggle
if (togglePasswordBtn && passwordInput) {
  togglePasswordBtn.addEventListener('click', () => {
    const isHidden = passwordInput.type === 'password';
    passwordInput.type = isHidden ? 'text' : 'password';
    togglePasswordBtn.setAttribute('aria-pressed', String(isHidden));
    togglePasswordBtn.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
    togglePasswordBtn.textContent = isHidden ? 'Hide' : 'Show';
  });
}

// Login submit
loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  showAuthError('');

  if (!supabase) {
    showAuthError('Supabase is not configured in config.js yet. Add SUPABASE_URL and SUPABASE_ANON_KEY.');
    return;
  }

  const email = emailInput.value.trim();
  const password = passwordInput.value;

  if (!email) {
    showAuthError('Please enter your administrator email.');
    emailInput.focus();
    return;
  }
  if (!password) {
    showAuthError('Please enter your password.');
    passwordInput.focus();
    return;
  }

  loginBtn.disabled = true;
  loginBtn.textContent = 'Signing In…';

  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      showAuthError(error.message || 'Invalid email or password.');
      return;
    }
    await verifyAdminSession(data.session);
  } finally {
    loginBtn.disabled = false;
    loginBtn.textContent = 'Sign In to Dashboard';
  }
});

signoutBtn.addEventListener('click', async () => {
  if (!supabase) return;
  await supabase.auth.signOut();
  allSpinRecords = [];
  allParticipants = [];
  await verifyAdminSession(null);
});

refreshBtn.addEventListener('click', loadDashboardData);
exportCsvBtn.addEventListener('click', exportFilteredCsv);

saveContestStatusBtn.addEventListener('click', async () => {
  if (!supabase) return;
  saveContestStatusBtn.disabled = true;
  try {
    const nextStatus = contestStatusSelect.value;
    const { error } = await supabase
      .from('contest_settings')
      .update({ contest_status: nextStatus, updated_at: new Date().toISOString() })
      .eq('id', 1);

    if (error) {
      showDashboardStatus(`Failed to update contest status: ${error.message}`, true);
      return;
    }
    if (contestSettings) {
      contestSettings.contest_status = nextStatus;
    }
    showDashboardStatus(`Contest status updated to "${nextStatus}".`);
  } finally {
    saveContestStatusBtn.disabled = false;
  }
});

for (const el of [filterPhone, filterPrize, filterDate, filterClaimStatus]) {
  el.addEventListener('input', renderRecordsTable);
  el.addEventListener('change', renderRecordsTable);
}

clearFiltersBtn.addEventListener('click', () => {
  filterPhone.value = '';
  filterPrize.value = 'all';
  filterDate.value = '';
  filterClaimStatus.value = 'all';
  renderRecordsTable();
});

// Initialize auth session on page load
if (!supabase) {
  showAuthError('Supabase is not configured in config.js yet. Add SUPABASE_URL and SUPABASE_ANON_KEY.');
} else {
  const { data } = await supabase.auth.getSession();
  await verifyAdminSession(data.session);
}
