(() => {
  'use strict';

  const STORAGE_KEY = 'spencer_spin_win_count';
  const HISTORY_KEY = 'spencer_spin_history';
  const USER_LOCK_KEY = 'spencer_user_has_spun';
  const USER_LOCK_COOKIE = 'spencer_user_spun';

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
  const deviceLockPill = document.getElementById('device-lock-pill');
  const giftBreakdownBody = document.getElementById('gift-breakdown-body');
  const spinHistoryBody = document.getElementById('spin-history-body');
  const refreshBtn = document.getElementById('refresh-report-btn');
  const exportCsvBtn = document.getElementById('export-csv-btn');
  const filterButtons = Array.from(document.querySelectorAll('.filter-btn'));

  let activeFilter = 'all';

  function readSpinCount() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      const parsed = raw === null ? 0 : Number.parseInt(raw, 10);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    } catch {
      return 0;
    }
  }

  function readHistory(totalCount) {
    try {
      const raw = window.localStorage.getItem(HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    } catch {
      // Fallback below if history is unavailable
    }

    // Reconstruct deterministic entries if spin count was incremented prior to history logging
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

  function renderReport() {
    const storedCount = readSpinCount();
    const history = readHistory(storedCount);
    const totalSpins = Math.max(storedCount, history.length);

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

  function exportCsv() {
    const history = readHistory(readSpinCount());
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
  window.addEventListener('storage', renderReport);

  renderReport();
})();
