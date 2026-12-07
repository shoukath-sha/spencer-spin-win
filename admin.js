(() => {
  'use strict';

  const STORAGE_KEY = 'spencer_spin_win_count';
  const HISTORY_KEY = 'spencer_spin_history';
  const USER_LOCK_KEY = 'spencer_user_has_spun';
  const USER_RECORD_KEY = 'spencer_user_spin_record';
  const CAMPAIGN_ID_KEY = 'spencer_campaign_id';
  const USER_LOCK_COOKIE = 'spencer_user_spun';
  const SYNC_CHANNEL_NAME = 'spencer_spin_sync';
  const IDB_NAME = 'spencer_spin_win_db';
  const IDB_STORE = 'lock_state';

  const PRIZE_CATALOG = [
    { name: 'Phone Case', category: 'Protection' },
    { name: 'AirPods', category: 'Audio' },
    { name: 'Wired Headset', category: 'Audio' },
    { name: 'Screen Guard', category: 'Display Care' },
    { name: 'Purchase Voucher', category: 'Store Credit' },
    { name: 'Better Luck Next Time', category: 'Non-Winning' },
  ];

  const kpiTotalSpins = document.getElementById('kpi-total-spins');
  const kpiGiftsWon = document.getElementById('kpi-gifts-won');
  const kpiBetterLuck = document.getElementById('kpi-better-luck');
  const kpiNextGift = document.getElementById('kpi-next-gift');
  const kpiNextNote = document.getElementById('kpi-next-note');
  const storageModePill = document.getElementById('storage-mode-pill');
  const deviceLockPill = document.getElementById('device-lock-pill');
  const adminStatusMsg = document.getElementById('admin-status-msg');
  const giftBreakdownBody = document.getElementById('gift-breakdown-body');
  const spinHistoryBody = document.getElementById('spin-history-body');
  const refreshBtn = document.getElementById('refresh-report-btn');
  const exportCsvBtn = document.getElementById('export-csv-btn');
  const resetDataBtn = document.getElementById('reset-data-btn');
  const resetConfirmDialog = document.getElementById('reset-confirm-dialog');
  const filterButtons = Array.from(document.querySelectorAll('.filter-btn'));

  const syncChannel = typeof window.BroadcastChannel === 'function'
    ? new window.BroadcastChannel(SYNC_CHANNEL_NAME)
    : null;

  let activeFilter = 'all';
  let currentHistory = [];
  let statusHideTimer = null;

  function showStatusMessage(text) {
    if (!adminStatusMsg) return;
    adminStatusMsg.textContent = text;
    adminStatusMsg.hidden = false;
    window.clearTimeout(statusHideTimer);
    statusHideTimer = window.setTimeout(() => {
      adminStatusMsg.hidden = true;
    }, 5000);
  }

  function readLocalSpinCount() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      const parsed = raw === null ? 0 : Number.parseInt(raw, 10);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    } catch {
      return 0;
    }
  }

  function readLocalHistory(totalCount) {
    try {
      const raw = window.localStorage.getItem(HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    } catch {
      // Fallback below if history is unavailable
    }

    const fallback = [];
    for (let i = 1; i <= totalCount; i += 1) {
      fallback.push({
        spinNumber: i,
        prize: i % 10 === 0 ? 'Phone Case' : 'Better Luck Next Time',
        timestamp: '',
      });
    }
    return fallback;
  }

  function isDeviceLocked() {
    try {
      if (window.localStorage.getItem(USER_LOCK_KEY) === 'true') {
        return true;
      }
    } catch {
      // Ignore storage error
    }
    return document.cookie
      .split(';')
      .some((part) => part.trim() === `${USER_LOCK_COOKIE}=1`);
  }

  function clearIndexedDbLock() {
    return new Promise((resolve) => {
      if (!window.indexedDB) {
        resolve();
        return;
      }
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => {
        try {
          const db = req.result;
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).delete('user_lock');
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            resolve();
          };
        } catch {
          resolve();
        }
      };
      req.onerror = () => resolve();
    });
  }

  async function fetchReportData() {
    try {
      const response = await fetch('/api/admin/report', { cache: 'no-store' });
      if (response.ok) {
        const data = await response.json();
        if (data && data.storageMode === 'server') {
          return {
            mode: 'server',
            totalSpins: Number.isFinite(data.totalSpins) ? data.totalSpins : 0,
            history: Array.isArray(data.spins) ? data.spins : [],
          };
        }
      }
    } catch {
      // Fall back to localStorage when static
    }

    const storedCount = readLocalSpinCount();
    const localHistory = readLocalHistory(storedCount);
    return {
      mode: 'local',
      totalSpins: Math.max(storedCount, localHistory.length),
      history: localHistory,
    };
  }

  function formatTimestamp(iso) {
    if (!iso) return 'Recorded prior to timestamp log';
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

  async function renderReport() {
    const report = await fetchReportData();
    const history = report.history;
    const totalSpins = Math.max(report.totalSpins, history.length);
    currentHistory = history;

    if (storageModePill) {
      if (report.mode === 'server') {
        storageModePill.textContent = 'Storage: Shared Server Database';
        storageModePill.className = 'storage-pill storage-pill--server';
      } else {
        storageModePill.textContent = 'Storage: Browser Local Storage';
        storageModePill.className = 'storage-pill';
      }
    }

    const counts = new Map();
    for (const item of PRIZE_CATALOG) {
      counts.set(item.name, 0);
    }

    let giftsWon = 0;
    let betterLuckCount = 0;

    for (const entry of history) {
      const name = entry.prize || 'Better Luck Next Time';
      counts.set(name, (counts.get(name) || 0) + 1);
      if (name === 'Better Luck Next Time') {
        betterLuckCount += 1;
      } else {
        giftsWon += 1;
      }
    }

    const remainder = totalSpins % 10;
    const spinsUntilNextGift = remainder === 0 ? 10 : 10 - remainder;
    const nextGiftSpinNumber = totalSpins + spinsUntilNextGift;

    kpiTotalSpins.textContent = String(totalSpins);
    kpiGiftsWon.textContent = String(giftsWon);
    kpiBetterLuck.textContent = String(betterLuckCount);
    kpiNextGift.textContent = `Spin #${nextGiftSpinNumber}`;
    kpiNextNote.textContent =
      spinsUntilNextGift === 1
        ? '1 spin remaining (next spin wins!)'
        : `${spinsUntilNextGift} spins remaining`;

    const locked = isDeviceLocked();
    deviceLockPill.textContent = locked
      ? 'This Browser: Locked (1 spin used)'
      : 'This Browser: Ready (0 spins used)';
    deviceLockPill.className = locked ? 'lock-pill lock-pill--locked' : 'lock-pill';

    // Gift breakdown table
    giftBreakdownBody.replaceChildren();
    for (const item of PRIZE_CATALOG) {
      const count = counts.get(item.name) || 0;
      const share = totalSpins > 0 ? `${((count / totalSpins) * 100).toFixed(1)}%` : '0.0%';

      const tr = document.createElement('tr');

      const tdName = document.createElement('td');
      tdName.textContent = item.name;

      const tdCat = document.createElement('td');
      tdCat.textContent = item.category;

      const tdCount = document.createElement('td');
      tdCount.textContent = String(count);

      const tdShare = document.createElement('td');
      tdShare.textContent = share;

      tr.append(tdName, tdCat, tdCount, tdShare);
      giftBreakdownBody.appendChild(tr);
    }

    // Spin history table (newest first)
    const filtered = history
      .slice()
      .reverse()
      .filter((entry) => {
        if (activeFilter === 'wins') return entry.prize !== 'Better Luck Next Time';
        if (activeFilter === 'losses') return entry.prize === 'Better Luck Next Time';
        return true;
      });

    spinHistoryBody.replaceChildren();
    if (filtered.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 4;
      td.className = 'empty-cell';
      td.textContent = 'No spin records match the selected view yet.';
      tr.appendChild(td);
      spinHistoryBody.appendChild(tr);
      return;
    }

    for (const entry of filtered) {
      const tr = document.createElement('tr');
      const isWin = entry.prize !== 'Better Luck Next Time';

      const tdNum = document.createElement('td');
      tdNum.textContent = `#${entry.spinNumber}`;

      const tdPrize = document.createElement('td');
      tdPrize.textContent = entry.prize;

      const tdStatus = document.createElement('td');
      const pill = document.createElement('span');
      pill.className = isWin ? 'status-pill status-pill--win' : 'status-pill status-pill--loss';
      pill.textContent = isWin ? 'Gift Won' : 'No Gift';
      tdStatus.appendChild(pill);

      const tdTime = document.createElement('td');
      tdTime.textContent = formatTimestamp(entry.timestamp);

      tr.append(tdNum, tdPrize, tdStatus, tdTime);
      spinHistoryBody.appendChild(tr);
    }
  }

  async function resetDatabase() {
    if (resetDataBtn) resetDataBtn.disabled = true;
    let nextCampaignId = '';

    try {
      try {
        const res = await fetch('/api/reset', { method: 'POST', cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          nextCampaignId = data.campaignId || '';
        }
      } catch {
        // Static mode: continue clearing local browser storage
      }

      try {
        window.localStorage.removeItem(STORAGE_KEY);
        window.localStorage.removeItem(HISTORY_KEY);
        window.localStorage.removeItem(USER_LOCK_KEY);
        window.localStorage.removeItem(USER_RECORD_KEY);
        if (nextCampaignId) {
          window.localStorage.setItem(CAMPAIGN_ID_KEY, nextCampaignId);
        } else {
          window.localStorage.removeItem(CAMPAIGN_ID_KEY);
        }
      } catch {
        // Ignore storage errors
      }

      document.cookie = `${USER_LOCK_COOKIE}=; max-age=0; path=/; SameSite=Lax`;
      await clearIndexedDbLock();

      if (syncChannel) {
        syncChannel.postMessage({ type: 'database-reset', campaignId: nextCampaignId });
      }

      await renderReport();
      showStatusMessage('Database reset complete. Spin counts, gift logs, and browser locks have been cleared.');
    } finally {
      if (resetDataBtn) resetDataBtn.disabled = false;
    }
  }

  function exportCsv() {
    const history = currentHistory;
    const lines = ['Spin Number,Gift / Outcome,Status,Timestamp'];
    for (const entry of history) {
      const status = entry.prize !== 'Better Luck Next Time' ? 'Gift Won' : 'No Gift';
      const safePrize = `"${String(entry.prize || '').replace(/"/g, '""')}"`;
      const safeTime = `"${String(entry.timestamp || '').replace(/"/g, '""')}"`;
      lines.push(`${entry.spinNumber},${safePrize},${status},${safeTime}`);
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'spencer-spin-report.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  }

  for (const btn of filterButtons) {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter || 'all';
      for (const b of filterButtons) {
        b.classList.toggle('is-active', b === btn);
      }
      renderReport();
    });
  }

  refreshBtn.addEventListener('click', renderReport);
  exportCsvBtn.addEventListener('click', exportCsv);

  if (resetDataBtn && resetConfirmDialog) {
    resetDataBtn.addEventListener('click', () => {
      resetConfirmDialog.returnValue = '';
      resetConfirmDialog.showModal();
    });

    resetConfirmDialog.addEventListener('close', () => {
      const action = resetConfirmDialog.returnValue;
      resetConfirmDialog.returnValue = '';
      if (action === 'confirm') {
        resetDatabase();
      }
    });
  }

  if (syncChannel) {
    syncChannel.addEventListener('message', () => {
      renderReport();
    });
  }

  window.addEventListener('storage', renderReport);

  renderReport();
})();
