(() => {
  'use strict';

  const STORAGE_KEY = 'spencer_spin_win_count';
  const HISTORY_KEY = 'spencer_spin_history';
  const USER_LOCK_KEY = 'spencer_user_has_spun';
  const USER_RECORD_KEY = 'spencer_user_spin_record';
  const VISITOR_ID_KEY = 'spencer_visitor_id';
  const CAMPAIGN_ID_KEY = 'spencer_campaign_id';
  const USER_LOCK_COOKIE = 'spencer_user_spun';
  const VISITOR_COOKIE = 'spencer_visitor_id';
  const SYNC_CHANNEL_NAME = 'spencer_spin_sync';
  const IDB_NAME = 'spencer_spin_win_db';
  const IDB_STORE = 'lock_state';
  const WHATSAPP_NUMBER = '918129804357';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  /**
   * Exact 7 wheel segments matching campaign specification:
   * 1. AirPods
   * 2. Wired Headset
   * 3. Phone Case
   * 4. Screen Guard
   * 5. Better Luck Next Time (x2)
   * 6. Purchase Voucher
   */
  const SEGMENTS = [
    {
      id: 'airpods',
      labelLines: ['AirPods'],
      outcome: 'AirPods',
      fill: '#F4F2ED',
      textFill: '#161618',
      iconFill: '#161618',
      icon: 'airpods',
    },
    {
      id: 'better-luck-1',
      labelLines: ['Better Luck', 'Next Time'],
      outcome: 'Better Luck Next Time',
      fill: '#27272A',
      textFill: '#FFFFFF',
      iconFill: '#E5A91A',
      icon: 'retry',
    },
    {
      id: 'headset',
      labelLines: ['Wired', 'Headset'],
      outcome: 'Wired Headset',
      fill: '#005C8C',
      textFill: '#FFFFFF',
      iconFill: '#FFFFFF',
      icon: 'headset',
    },
    {
      id: 'phone-case',
      labelLines: ['Phone', 'Case'],
      outcome: 'Phone Case',
      fill: '#D61A21',
      textFill: '#FFFFFF',
      iconFill: '#FFFFFF',
      icon: 'phone-case',
    },
    {
      id: 'screen-guard',
      labelLines: ['Screen', 'Guard'],
      outcome: 'Screen Guard',
      fill: '#E5A91A',
      textFill: '#161618',
      iconFill: '#161618',
      icon: 'screen-guard',
    },
    {
      id: 'better-luck-2',
      labelLines: ['Better Luck', 'Next Time'],
      outcome: 'Better Luck Next Time',
      fill: '#3F3F46',
      textFill: '#FFFFFF',
      iconFill: '#E5A91A',
      icon: 'retry',
    },
    {
      id: 'voucher',
      labelLines: ['Purchase', 'Voucher'],
      outcome: 'Purchase Voucher',
      fill: '#0F4C5C',
      textFill: '#FFFFFF',
      iconFill: '#FFFFFF',
      icon: 'voucher',
    },
  ];

  const SLICE_DEG = 360 / SEGMENTS.length;
  const CX = 300;
  const CY = 300;
  const OUTER_R = 274;
  const INNER_R = 64;

  // DOM References
  const wheelSvg = document.getElementById('prize-wheel-svg');
  const wheelRotor = document.querySelector('.wheel-rotor-wrap');
  const wheelPointer = document.getElementById('wheel-pointer');
  const wheelSpinBtn = document.getElementById('wheel-spin-btn');
  const heroSpinCta = document.getElementById('hero-spin-cta');
  const wheelStatus = document.getElementById('wheel-status');
  const viewWinCardBtn = document.getElementById('view-win-card-btn');
  const resultDialog = document.getElementById('result-dialog');
  const dialogForm = document.getElementById('dialog-card');
  const dialogVisual = document.getElementById('dialog-visual');
  const dialogBadge = document.getElementById('dialog-badge');
  const dialogHeading = document.getElementById('dialog-heading');
  const dialogMessage = document.getElementById('dialog-message');
  const dialogWhatsappBox = document.getElementById('dialog-whatsapp-box');
  const dialogWhatsappLink = document.getElementById('dialog-whatsapp-link');
  const dialogShareScreenshotBtn = document.getElementById('dialog-share-screenshot-btn');
  const dialogScreenshotStatus = document.getElementById('dialog-screenshot-status');
  const confettiCanvas = document.getElementById('confetti-canvas');

  let completedSpins = loadSpinCount();
  let currentRotation = 0;
  let isSpinning = false;
  let pointerResetTimer = null;
  let confettiAnimId = null;
  let activeWinRecord = null;
  let serverAvailable = null;

  const syncChannel = typeof window.BroadcastChannel === 'function'
    ? new window.BroadcastChannel(SYNC_CHANNEL_NAME)
    : null;

  /**
   * Fixed 10-spin repeating prize distribution.
   * Every 10th completed spin rewards "Phone Case"; all other spins return "Better Luck Next Time".
   *
   * @param {number} spinNumber - 1-based spin attempt number
   * @returns {"Phone Case" | "Better Luck Next Time"}
   */
  function getPrize(spinNumber) {
    if (spinNumber % 10 === 0) {
      return 'Phone Case';
    }

    return 'Better Luck Next Time';
  }

  /**
   * Read persisted spin count from localStorage safely.
   * @returns {number}
   */
  function loadSpinCount() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw === null) return 0;
      const parsed = Number.parseInt(raw, 10);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    } catch {
      return 0;
    }
  }

  /**
   * Persist completed spin count in localStorage.
   * @param {number} count
   */
  function saveSpinCount(count) {
    try {
      window.localStorage.setItem(STORAGE_KEY, String(count));
    } catch {
      // Ignore storage errors in restricted browsing contexts
    }
  }

  function readCookie(name) {
    const prefix = `${name}=`;
    for (const part of document.cookie.split(';')) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        return decodeURIComponent(trimmed.slice(prefix.length));
      }
    }
    return '';
  }

  function generateVisitorId() {
    if (window.crypto?.randomUUID) {
      return window.crypto.randomUUID();
    }
    return `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  }

  function getOrCreateVisitorId() {
    let visitorId = '';
    try {
      visitorId = window.localStorage.getItem(VISITOR_ID_KEY) || '';
    } catch {
      visitorId = '';
    }
    if (!visitorId) {
      visitorId = readCookie(VISITOR_COOKIE);
    }
    if (!visitorId) {
      visitorId = generateVisitorId();
    }
    try {
      window.localStorage.setItem(VISITOR_ID_KEY, visitorId);
    } catch {
      // Ignore storage errors
    }
    document.cookie = `${VISITOR_COOKIE}=${encodeURIComponent(visitorId)}; max-age=31536000; path=/; SameSite=Lax`;
    return visitorId;
  }

  function openLockDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGetLock() {
    try {
      const db = await openLockDb();
      return await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get('user_lock');
        req.onsuccess = () => {
          db.close();
          resolve(req.result || null);
        };
        req.onerror = () => {
          db.close();
          resolve(null);
        };
      });
    } catch {
      return null;
    }
  }

  async function idbSetLock(payload) {
    try {
      const db = await openLockDb();
      await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(payload, 'user_lock');
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
      });
    } catch {
      // Ignore IndexedDB failures
    }
  }

  async function idbClearLock() {
    try {
      const db = await openLockDb();
      await new Promise((resolve) => {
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
      });
    } catch {
      // Ignore IndexedDB failures
    }
  }

  /**
   * Clear local spin state when the admin resets the campaign database.
   */
  async function clearLocalCampaignData(nextCampaignId) {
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
    await idbClearLock();
    completedSpins = 0;
    activeWinRecord = null;
  }

  /**
   * Check whether this user/browser has already used their single spin.
   * Checks both localStorage and persistent cookie so quitting and re-entering stays locked.
   * @returns {boolean}
   */
  function hasUserAlreadySpun() {
    try {
      if (window.localStorage.getItem(USER_LOCK_KEY) === 'true') {
        return true;
      }
    } catch {
      // Ignore storage errors
    }

    return readCookie(USER_LOCK_COOKIE) === '1';
  }

  /**
   * Load the user's recorded spin details if present.
   * @returns {{ spinNumber: number, prize: string, timestamp: string } | null}
   */
  function loadUserSpinRecord() {
    try {
      const raw = window.localStorage.getItem(USER_RECORD_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.prize === 'string') {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Lock the user permanently from spinning again (survives tab close / browser restart).
   * @param {{ spinNumber: number, prize: string, timestamp: string } | null} record
   */
  function markUserAsSpun(record) {
    try {
      window.localStorage.setItem(USER_LOCK_KEY, 'true');
      if (record) {
        window.localStorage.setItem(USER_RECORD_KEY, JSON.stringify(record));
      }
    } catch {
      // Ignore storage errors
    }

    document.cookie = `${USER_LOCK_COOKIE}=1; max-age=31536000; path=/; SameSite=Lax`;
    idbSetLock({ locked: true, record: record || null });
  }

  /**
   * Append a completed spin entry to campaign history for the hidden report page.
   * @param {{ spinNumber: number, prize: string, timestamp: string }} entry
   */
  function appendSpinHistory(entry) {
    try {
      const raw = window.localStorage.getItem(HISTORY_KEY);
      const list = raw ? JSON.parse(raw) : [];
      const history = Array.isArray(list) ? list : [];
      const exists = history.some((item) => item && item.spinNumber === entry.spinNumber);
      if (!exists) {
        history.push(entry);
        window.localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
      }
    } catch {
      // Ignore storage errors
    }
  }

  /**
   * Restore unlocked UI state (used after admin database reset).
   */
  function applyUnlockedState() {
    activeWinRecord = null;
    wheelSpinBtn.disabled = false;
    wheelSpinBtn.removeAttribute('aria-disabled');
    wheelSpinBtn.classList.remove('is-locked');
    const hubLabel = wheelSpinBtn.querySelector('.hub-label');
    if (hubLabel) {
      hubLabel.textContent = 'SPIN';
    }

    heroSpinCta.disabled = false;
    heroSpinCta.removeAttribute('aria-disabled');
    heroSpinCta.classList.remove('is-locked');
    const ctaText = heroSpinCta.querySelector('span');
    if (ctaText) {
      ctaText.textContent = 'SPIN & WIN NOW';
    }

    wheelStatus.textContent = 'Press SPIN to try your luck';
    if (viewWinCardBtn) {
      viewWinCardBtn.hidden = true;
    }
  }

  /**
   * Lock both spin triggers and update status copy when the user has already spun.
   * @param {{ spinNumber: number, prize: string, timestamp: string } | null} record
   */
  function applyLockedState(record) {
    wheelSpinBtn.disabled = true;
    wheelSpinBtn.setAttribute('aria-disabled', 'true');
    wheelSpinBtn.classList.add('is-locked');
    const hubLabel = wheelSpinBtn.querySelector('.hub-label');
    if (hubLabel) {
      hubLabel.textContent = 'USED';
    }

    heroSpinCta.disabled = true;
    heroSpinCta.setAttribute('aria-disabled', 'true');
    heroSpinCta.classList.add('is-locked');
    const ctaText = heroSpinCta.querySelector('span');
    if (ctaText) {
      ctaText.textContent = 'ALREADY SPUN';
    }

    if (record && record.prize === 'Phone Case') {
      activeWinRecord = record;
      wheelStatus.textContent =
        'You have already used your 1 spin (Won: Phone Case). Thank you for participating!';
      if (viewWinCardBtn) {
        viewWinCardBtn.hidden = false;
      }
    } else if (record && record.prize) {
      activeWinRecord = null;
      wheelStatus.textContent =
        `You have already used your 1 spin (Result: ${record.prize}). Thank you for participating!`;
      if (viewWinCardBtn) {
        viewWinCardBtn.hidden = true;
      }
    } else {
      activeWinRecord = null;
      wheelStatus.textContent =
        'You have already used your one-time spin for this campaign.';
      if (viewWinCardBtn) {
        viewWinCardBtn.hidden = true;
      }
    }
  }

  /**
   * Position the wheel cleanly on the user's already-spun segment without animation.
   */
  function alignWheelToRecord(record) {
    if (!record || !record.prize) return;
    const idx = pickTargetSegmentIndex(record.prize, record.spinNumber || 1);
    const sliceCenterDeg = (idx + 0.5) * SLICE_DEG;
    currentRotation = (((360 - (sliceCenterDeg % 360)) % 360) + 360) % 360;
    wheelRotor.style.transform = `rotate(${currentRotation.toFixed(4)}deg)`;
  }

  /**
   * Sync local state with the Node server database when available.
   */
  async function syncWithServer() {
    const visitorId = getOrCreateVisitorId();
    try {
      const response = await fetch(`/api/state?visitorId=${encodeURIComponent(visitorId)}`, {
        cache: 'no-store',
      });
      if (!response.ok) {
        serverAvailable = false;
        return;
      }
      const data = await response.json();
      if (!data || data.storageMode !== 'server') {
        serverAvailable = false;
        return;
      }
      serverAvailable = true;
      if (isSpinning) return;

      let storedCampaignId = '';
      try {
        storedCampaignId = window.localStorage.getItem(CAMPAIGN_ID_KEY) || '';
      } catch {
        storedCampaignId = '';
      }

      if (storedCampaignId && data.campaignId && storedCampaignId !== data.campaignId) {
        await clearLocalCampaignData(data.campaignId);
        applyUnlockedState();
      } else if (data.campaignId) {
        try {
          window.localStorage.setItem(CAMPAIGN_ID_KEY, data.campaignId);
        } catch {
          // Ignore storage errors
        }
      }

      if (Number.isFinite(data.totalSpins)) {
        completedSpins = data.totalSpins;
        saveSpinCount(completedSpins);
      }

      if (data.hasSpun && data.visitorRecord) {
        markUserAsSpun(data.visitorRecord);
        appendSpinHistory(data.visitorRecord);
        alignWheelToRecord(data.visitorRecord);
        applyLockedState(data.visitorRecord);
      } else if (data.totalSpins === 0 && !data.hasSpun && hasUserAlreadySpun()) {
        // Server database was reset before this browser stored campaignId
        await clearLocalCampaignData(data.campaignId);
        applyUnlockedState();
      }
    } catch {
      serverAvailable = false;
    }
  }

  /**
   * Allocate the next spin atomically on the server (or fall back to localStorage when static).
   */
  async function allocateSpinRecord() {
    const visitorId = getOrCreateVisitorId();
    if (serverAvailable !== false) {
      try {
        const response = await fetch('/api/spin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ visitorId }),
          cache: 'no-store',
        });

        if (response.status === 409) {
          const conflict = await response.json();
          serverAvailable = true;
          if (Number.isFinite(conflict.totalSpins)) {
            completedSpins = conflict.totalSpins;
            saveSpinCount(completedSpins);
          }
          if (conflict.record) {
            markUserAsSpun(conflict.record);
            appendSpinHistory(conflict.record);
          }
          return { locked: true, record: conflict.record || null };
        }

        if (response.ok) {
          const data = await response.json();
          serverAvailable = true;
          if (data.campaignId) {
            try {
              window.localStorage.setItem(CAMPAIGN_ID_KEY, data.campaignId);
            } catch {
              // Ignore storage errors
            }
          }
          if (Number.isFinite(data.totalSpins)) {
            completedSpins = data.totalSpins;
            saveSpinCount(completedSpins);
          }
          if (data.record) {
            markUserAsSpun(data.record);
            appendSpinHistory(data.record);
            return { locked: false, record: data.record };
          }
        }
      } catch {
        serverAvailable = false;
      }
    }

    // Static fallback when no backend server is attached
    const nextSpinNumber = loadSpinCount() + 1;
    const prize = getPrize(nextSpinNumber);
    const localRecord = {
      spinNumber: nextSpinNumber,
      prize,
      timestamp: new Date().toISOString(),
    };
    completedSpins = nextSpinNumber;
    saveSpinCount(completedSpins);
    markUserAsSpun(localRecord);
    appendSpinHistory(localRecord);
    return { locked: false, record: localRecord };
  }

  /**
   * Helper to create an SVG element with attributes.
   */
  function svgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [key, val] of Object.entries(attrs)) {
      el.setAttribute(key, String(val));
    }
    return el;
  }

  /**
   * Convert clockwise angle from 12 o'clock (degrees) to Cartesian SVG coordinates.
   */
  function polarToCartesian(cx, cy, radius, clockwiseDeg) {
    const rad = ((clockwiseDeg - 90) * Math.PI) / 180;
    return {
      x: cx + radius * Math.cos(rad),
      y: cy + radius * Math.sin(rad),
    };
  }

  /**
   * Build an annular wedge path between startDeg and endDeg.
   */
  function describeWedge(cx, cy, innerR, outerR, startDeg, endDeg) {
    const outerStart = polarToCartesian(cx, cy, outerR, startDeg);
    const outerEnd = polarToCartesian(cx, cy, outerR, endDeg);
    const innerEnd = polarToCartesian(cx, cy, innerR, endDeg);
    const innerStart = polarToCartesian(cx, cy, innerR, startDeg);
    const largeArc = endDeg - startDeg > 180 ? 1 : 0;

    return [
      `M ${outerStart.x.toFixed(3)} ${outerStart.y.toFixed(3)}`,
      `A ${outerR} ${outerR} 0 ${largeArc} 1 ${outerEnd.x.toFixed(3)} ${outerEnd.y.toFixed(3)}`,
      `L ${innerEnd.x.toFixed(3)} ${innerEnd.y.toFixed(3)}`,
      `A ${innerR} ${innerR} 0 ${largeArc} 0 ${innerStart.x.toFixed(3)} ${innerStart.y.toFixed(3)}`,
      'Z',
    ].join(' ');
  }

  /**
   * Create crisp minimalist vector icon inside a segment group (centered around x=300, y=88).
   */
  function createSegmentIcon(iconType, color) {
    const g = svgEl('g', {
      transform: 'translate(300, 86)',
      fill: 'none',
      stroke: color,
      'stroke-width': '2.4',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });

    switch (iconType) {
      case 'airpods': {
        g.appendChild(svgEl('rect', { x: -16, y: -11, width: 32, height: 24, rx: 7 }));
        g.appendChild(svgEl('path', { d: 'M-16 -2H16' }));
        g.appendChild(svgEl('circle', { cx: -6, cy: -5.5, r: 2.5, fill: color, stroke: 'none' }));
        g.appendChild(svgEl('circle', { cx: 6, cy: -5.5, r: 2.5, fill: color, stroke: 'none' }));
        g.appendChild(svgEl('circle', { cx: 0, cy: 5, r: 1.5, fill: color, stroke: 'none' }));
        break;
      }
      case 'headset': {
        g.appendChild(svgEl('path', { d: 'M-14 4V-1a14 14 0 0 1 28 0V4' }));
        g.appendChild(svgEl('rect', { x: -17, y: 2, width: 7, height: 12, rx: 3.5, fill: color, stroke: 'none' }));
        g.appendChild(svgEl('rect', { x: 10, y: 2, width: 7, height: 12, rx: 3.5, fill: color, stroke: 'none' }));
        g.appendChild(svgEl('path', { d: 'M-7 13c0 5 14 5 14 0' }));
        break;
      }
      case 'phone-case': {
        g.appendChild(svgEl('rect', { x: -11, y: -16, width: 22, height: 32, rx: 4.5 }));
        g.appendChild(svgEl('rect', { x: -7, y: -12, width: 7, height: 8, rx: 2, fill: color, stroke: 'none' }));
        g.appendChild(svgEl('circle', { cx: 0, cy: 4, r: 4.5 }));
        break;
      }
      case 'screen-guard': {
        g.appendChild(svgEl('rect', { x: -11, y: -16, width: 22, height: 32, rx: 4 }));
        g.appendChild(svgEl('path', { d: 'M-5 -6L5 -13M-5 3L6 -5' }));
        break;
      }
      case 'voucher': {
        g.appendChild(svgEl('path', {
          d: 'M-17 -10H17v6a4 4 0 0 0 0 8v6H-17v-6a4 4 0 0 0 0-8z',
        }));
        g.appendChild(svgEl('path', { d: 'M-4 -10V10', 'stroke-dasharray': '3 3' }));
        g.appendChild(svgEl('path', { d: 'M4 -3L7 0L12 -5' }));
        break;
      }
      case 'retry':
      default: {
        g.appendChild(svgEl('path', { d: 'M0 -13L3.2 -4.2L12.5 -4L5 1.7L7.8 10.6L0 5.3L-7.8 10.6L-5 1.7L-12.5 -4L-3.2 -4.2Z' }));
        break;
      }
    }

    return g;
  }

  /**
   * Build the 7-segment SVG wheel once at startup.
   */
  function renderWheel() {
    wheelSvg.replaceChildren();

    // Outer metallic track ring
    wheelSvg.appendChild(
      svgEl('circle', {
        cx: CX,
        cy: CY,
        r: 294,
        fill: '#1D1D21',
        stroke: '#36363D',
        'stroke-width': 4,
      })
    );

    const segmentsLayer = svgEl('g');

    SEGMENTS.forEach((segment, index) => {
      const startDeg = index * SLICE_DEG;
      const endDeg = (index + 1) * SLICE_DEG;
      const centerDeg = startDeg + SLICE_DEG / 2;

      const sliceGroup = svgEl('g');

      sliceGroup.appendChild(
        svgEl('path', {
          d: describeWedge(CX, CY, INNER_R, OUTER_R, startDeg, endDeg),
          fill: segment.fill,
          stroke: '#FFFFFF',
          'stroke-width': 2.5,
        })
      );

      // Rotate content upright along the wedge centerline
      const contentGroup = svgEl('g', {
        transform: `rotate(${centerDeg} ${CX} ${CY})`,
      });

      contentGroup.appendChild(createSegmentIcon(segment.icon, segment.iconFill));

      const textEl = svgEl('text', {
        x: CX,
        y: segment.labelLines.length > 1 ? 136 : 144,
        fill: segment.textFill,
        'text-anchor': 'middle',
        'font-family': 'Jost, system-ui, sans-serif',
        'font-size': segment.labelLines.length > 1 ? '17' : '19.5',
        'font-weight': '700',
        'letter-spacing': '0.02em',
      });

      segment.labelLines.forEach((line, lineIdx) => {
        const tspan = svgEl('tspan', {
          x: CX,
          dy: lineIdx === 0 ? '0' : '21',
        });
        tspan.textContent = line;
        textEl.appendChild(tspan);
      });

      contentGroup.appendChild(textEl);
      sliceGroup.appendChild(contentGroup);
      segmentsLayer.appendChild(sliceGroup);
    });

    wheelSvg.appendChild(segmentsLayer);

    // Inner subtle ring border around the center hub
    wheelSvg.appendChild(
      svgEl('circle', {
        cx: CX,
        cy: CY,
        r: INNER_R,
        fill: 'none',
        stroke: '#FFFFFF',
        'stroke-width': 3,
      })
    );

    // Outer rim ring and perimeter pegs
    wheelSvg.appendChild(
      svgEl('circle', {
        cx: CX,
        cy: CY,
        r: OUTER_R,
        fill: 'none',
        stroke: '#FFFFFF',
        'stroke-width': 3,
      })
    );

    const pegCount = SEGMENTS.length * 2;
    for (let i = 0; i < pegCount; i += 1) {
      const pegAngle = (i * 360) / pegCount;
      const pos = polarToCartesian(CX, CY, 285, pegAngle);
      wheelSvg.appendChild(
        svgEl('circle', {
          cx: pos.x.toFixed(2),
          cy: pos.y.toFixed(2),
          r: i % 2 === 0 ? 4.4 : 3,
          fill: i % 2 === 0 ? '#E5A91A' : '#D4D4D8',
        })
      );
    }
  }

  /**
   * Determine which segment is directly under the 12 o'clock pointer at a given rotation angle.
   */
  function getLandedSegment(rotationDeg) {
    const localAngleUnderPointer = (((360 - (rotationDeg % 360)) % 360) + 360) % 360;
    const index = Math.floor(localAngleUnderPointer / SLICE_DEG) % SEGMENTS.length;
    return SEGMENTS[index];
  }

  /**
   * Select target segment index matching the predetermined prize.
   */
  function pickTargetSegmentIndex(prize, spinNumber) {
    const matchingIndices = [];
    for (let i = 0; i < SEGMENTS.length; i += 1) {
      if (SEGMENTS[i].outcome === prize) {
        matchingIndices.push(i);
      }
    }
    return matchingIndices[spinNumber % matchingIndices.length];
  }

  /**
   * Pulse the top pointer slightly whenever a segment boundary passes 12 o'clock.
   */
  function triggerPointerTick() {
    if (!wheelPointer) return;
    wheelPointer.classList.add('is-ticking');
    window.clearTimeout(pointerResetTimer);
    pointerResetTimer = window.setTimeout(() => {
      wheelPointer.classList.remove('is-ticking');
    }, 80);
  }

  /**
   * Execute a single wheel spin using requestAnimationFrame with realistic deceleration.
   */
  async function handleSpinRequest() {
    if (isSpinning || hasUserAlreadySpun() || resultDialog.open) {
      if (hasUserAlreadySpun()) {
        applyLockedState(loadUserSpinRecord());
      }
      return;
    }

    isSpinning = true;
    wheelSpinBtn.disabled = true;
    heroSpinCta.disabled = true;
    wheelStatus.textContent = 'Locking your spin...';

    const allocation = await allocateSpinRecord();
    if (allocation.locked) {
      isSpinning = false;
      alignWheelToRecord(allocation.record);
      applyLockedState(allocation.record);
      return;
    }

    const spinRecord = allocation.record;
    const nextSpinNumber = spinRecord.spinNumber;
    const predeterminedPrize = spinRecord.prize;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const wheelStage = document.querySelector('.wheel-stage');
    if (wheelStage && window.innerWidth < 960) {
      wheelStage.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'center' });
    }

    const targetIndex = pickTargetSegmentIndex(predeterminedPrize, nextSpinNumber);

    // Stay comfortably inside the chosen wedge (never close to a divider line)
    const sliceCenterDeg = (targetIndex + 0.5) * SLICE_DEG;
    const safeOffsetDeg = ((nextSpinNumber * 7) % 15) - 7; // deterministic -7..+7 deg inside 51.4deg slice
    const targetLocalDeg = sliceCenterDeg + safeOffsetDeg;

    const targetMod = (((360 - (targetLocalDeg % 360)) % 360) + 360) % 360;
    const currentMod = ((currentRotation % 360) + 360) % 360;
    let deltaMod = (targetMod - currentMod + 360) % 360;
    if (deltaMod < 35) {
      deltaMod += 360;
    }

    const extraTurns = prefersReducedMotion ? 1 : 6;
    const durationMs = prefersReducedMotion ? 900 : 4600;
    const startRotation = currentRotation;
    const finalRotation = startRotation + extraTurns * 360 + deltaMod;

    wheelStatus.textContent = 'Spinning the wheel...';

    let lastBoundaryStep = Math.floor(startRotation / SLICE_DEG);
    const startTime = performance.now();

    function step(now) {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / durationMs, 1);
      // Quintic ease-out for crisp initial velocity and long suspenseful deceleration
      const eased = 1 - Math.pow(1 - progress, 5);
      const angle = startRotation + (finalRotation - startRotation) * eased;

      wheelRotor.style.transform = `rotate(${angle.toFixed(4)}deg)`;

      if (!prefersReducedMotion) {
        const boundaryStep = Math.floor(angle / SLICE_DEG);
        if (boundaryStep !== lastBoundaryStep) {
          lastBoundaryStep = boundaryStep;
          triggerPointerTick();
        }
      }

      if (progress < 1) {
        window.requestAnimationFrame(step);
        return;
      }

      currentRotation = finalRotation;
      wheelRotor.style.transform = `rotate(${currentRotation.toFixed(4)}deg)`;

      const landedSegment = getLandedSegment(currentRotation);
      const displayOutcome = landedSegment.outcome === predeterminedPrize
        ? predeterminedPrize
        : predeterminedPrize;

      isSpinning = false;
      applyLockedState(spinRecord);

      if (syncChannel) {
        syncChannel.postMessage({ type: 'spin-completed', record: spinRecord });
      }

      openResultDialog(displayOutcome, nextSpinNumber, {
        timestamp: spinRecord.timestamp,
        celebrate: true,
      });
    }

    window.requestAnimationFrame(step);
  }

  function loadImageAsset(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /**
   * Render a crisp PNG gift card screenshot for WhatsApp sharing or download.
   */
  async function generateWinCardBlob(prize, spinNumber, timestamp) {
    const canvas = document.createElement('canvas');
    const width = 800;
    const height = 1000;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Outer gallery background
    ctx.fillStyle = '#FAF9F7';
    ctx.fillRect(0, 0, width, height);

    // Card frame
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, 44, 44, width - 88, height - 88, 32);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#E5E4DF';
    ctx.stroke();

    // Dark top banner
    ctx.save();
    drawRoundedRect(ctx, 44, 44, width - 88, 176, 32);
    ctx.clip();
    ctx.fillStyle = '#161618';
    ctx.fillRect(44, 44, width - 88, 176);
    ctx.fillStyle = '#D61A21';
    ctx.fillRect(44, 212, width - 88, 8);
    ctx.restore();

    const [logoImg, prizeImg] = await Promise.all([
      loadImageAsset('./assets/logo-white.png'),
      loadImageAsset('./assets/prizes/phone-case.png'),
    ]);

    if (logoImg) {
      const targetW = 240;
      const targetH = (logoImg.height / logoImg.width) * targetW;
      ctx.drawImage(logoImg, (width - targetW) / 2, 84, targetW, targetH);
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 32px Jost, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SPENCER MOBILES', width / 2, 128);
    }

    ctx.fillStyle = '#E5A91A';
    ctx.font = '700 18px Jost, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SPIN & WIN  •  OFFICIAL GIFT CARD', width / 2, 178);

    // Prize spotlight circle
    ctx.fillStyle = '#F6F7F9';
    ctx.beginPath();
    ctx.arc(width / 2, 395, 132, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(214, 26, 33, 0.3)';
    ctx.stroke();

    if (prizeImg) {
      ctx.drawImage(prizeImg, width / 2 - 102, 293, 204, 204);
    }

    // Pill badge
    ctx.fillStyle = 'rgba(214, 26, 33, 0.1)';
    drawRoundedRect(ctx, width / 2 - 165, 558, 330, 44, 22);
    ctx.fill();
    ctx.fillStyle = '#D61A21';
    ctx.font = '700 18px Jost, system-ui, sans-serif';
    ctx.fillText(`PRIZE UNLOCKED • SPIN #${spinNumber}`, width / 2, 586);

    // Heading & prize
    ctx.fillStyle = '#161618';
    ctx.font = '700 42px Jost, system-ui, sans-serif';
    ctx.fillText("Congratulations! You've Won!", width / 2, 654);

    ctx.fillStyle = '#D61A21';
    ctx.font = '700 36px Jost, system-ui, sans-serif';
    ctx.fillText(prize, width / 2, 708);

    // Timestamp
    const formattedDate = timestamp
      ? new Date(timestamp).toLocaleString(undefined, {
          year: 'numeric',
          month: 'short',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        })
      : new Date().toLocaleDateString();

    ctx.fillStyle = '#52525B';
    ctx.font = '500 22px Jost, system-ui, sans-serif';
    ctx.fillText(`Won on ${formattedDate}`, width / 2, 760);

    // WhatsApp footer box
    ctx.fillStyle = '#ECFDF5';
    drawRoundedRect(ctx, 96, 804, width - 192, 92, 18);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#86EFAC';
    ctx.stroke();

    ctx.fillStyle = '#166534';
    ctx.font = '700 22px Jost, system-ui, sans-serif';
    ctx.fillText('Claim via WhatsApp: +91 81298 04357', width / 2, 845);
    ctx.fillStyle = '#15803D';
    ctx.font = '500 18px Jost, system-ui, sans-serif';
    ctx.fillText('spencermobile.com/IN/', width / 2, 876);

    return await new Promise((resolve) => {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    });
  }

  async function handleShareScreenshot() {
    if (!activeWinRecord || !dialogShareScreenshotBtn) return;
    const { prize, spinNumber, timestamp } = activeWinRecord;
    const labelSpan = dialogShareScreenshotBtn.querySelector('span');
    const originalLabel = labelSpan ? labelSpan.textContent : 'Save / Share Gift Screenshot';

    dialogShareScreenshotBtn.disabled = true;
    if (labelSpan) labelSpan.textContent = 'Preparing Screenshot...';

    try {
      const blob = await generateWinCardBlob(prize, spinNumber, timestamp);
      if (!blob) {
        if (dialogScreenshotStatus) {
          dialogScreenshotStatus.textContent =
            'Could not generate image automatically. Please take a screenshot and send it to +91 81298 04357.';
        }
        return;
      }

      const fileName = `spencer-win-card-spin-${spinNumber}.png`;
      const file = new File([blob], fileName, { type: 'image/png' });
      const shareText =
        `Hi Spencer Mobiles! I won a ${prize} on Spin #${spinNumber} of the Spin & Win contest.`;

      if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
        try {
          await navigator.share({
            title: 'Spencer Mobiles Spin & Win Gift',
            text: shareText,
            files: [file],
          });
          if (dialogScreenshotStatus) {
            dialogScreenshotStatus.textContent =
              'Gift card shared! You can also message +91 81298 04357 directly on WhatsApp.';
          }
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') {
            return;
          }
          // Fall through to download
        }
      }

      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

      if (dialogScreenshotStatus) {
        dialogScreenshotStatus.textContent =
          `Saved ${fileName}! Click "Send Screenshot on WhatsApp" above to attach and send it to +91 81298 04357.`;
      }
    } finally {
      dialogShareScreenshotBtn.disabled = false;
      if (labelSpan) labelSpan.textContent = originalLabel;
    }
  }

  /**
   * Populate and display the native <dialog> modal with exact campaign messaging.
   */
  function openResultDialog(prize, spinNumber, options = {}) {
    const isWin = prize === 'Phone Case';
    const celebrate = options.celebrate !== false;

    dialogVisual.replaceChildren();
    dialogVisual.className = isWin ? 'dialog-visual dialog-visual--win' : 'dialog-visual';
    dialogBadge.className = isWin ? 'dialog-badge dialog-badge--win' : 'dialog-badge';

    if (isWin) {
      activeWinRecord = {
        prize,
        spinNumber,
        timestamp: options.timestamp || new Date().toISOString(),
      };

      const img = document.createElement('img');
      img.src = './assets/prizes/phone-case.png';
      img.alt = 'Spencer Mobiles Phone Case prize';
      img.width = 600;
      img.height = 600;
      dialogVisual.appendChild(img);

      dialogBadge.textContent = `PRIZE UNLOCKED • SPIN #${spinNumber}`;
      dialogHeading.textContent = "Congratulations! You've Won!";
      dialogMessage.textContent =
        'Your lucky spin has rewarded you with a Phone Case from Spencer Mobiles.';

      const waText =
        `Hi Spencer Mobiles! I won a ${prize} on Spin #${spinNumber} of the Spin & Win contest. Here is my winning screenshot.`;
      dialogWhatsappLink.href =
        `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(waText)}`;
      if (dialogScreenshotStatus) {
        dialogScreenshotStatus.textContent =
          'Save or share your gift card screenshot & send it to +91 81298 04357 on WhatsApp.';
      }
      dialogWhatsappBox.hidden = false;

      if (celebrate) {
        launchConfetti();
      }
    } else {
      dialogWhatsappBox.hidden = true;

      const svg = svgEl('svg', {
        viewBox: '0 0 48 48',
        width: 48,
        height: 48,
        fill: 'none',
        stroke: '#005C8C',
        'stroke-width': 2.5,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true',
      });
      svg.appendChild(svgEl('circle', { cx: 24, cy: 24, r: 17 }));
      svg.appendChild(svgEl('path', { d: 'M17 26.5c1.8 3.2 4.3 4.5 7 4.5s5.2-1.3 7-4.5' }));
      svg.appendChild(svgEl('circle', { cx: 18.5, cy: 19.5, r: 1.5, fill: '#005C8C', stroke: 'none' }));
      svg.appendChild(svgEl('circle', { cx: 29.5, cy: 19.5, r: 1.5, fill: '#005C8C', stroke: 'none' }));
      dialogVisual.appendChild(svg);

      dialogBadge.textContent = 'THANK YOU FOR SPINNING';
      dialogHeading.textContent = 'Better Luck Next Time!';
      dialogMessage.textContent =
        'Thank you for participating! Keep enjoying exciting offers from Spencer Mobiles.';
    }

    resultDialog.returnValue = '';
    resultDialog.showModal();
  }

  /**
   * Lightweight canvas confetti celebration for Phone Case winners.
   */
  function launchConfetti() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const ctx = confettiCanvas.getContext('2d');
    if (!ctx) return;

    if (confettiAnimId !== null) {
      window.cancelAnimationFrame(confettiAnimId);
      confettiAnimId = null;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    confettiCanvas.width = width * dpr;
    confettiCanvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const colors = ['#D61A21', '#005C8C', '#E5A91A', '#161618', '#FFFFFF'];
    const particles = Array.from({ length: 110 }, () => {
      const angle = (Math.random() * Math.PI) / 1.4 - Math.PI / 2.8;
      const speed = 5 + Math.random() * 9;
      return {
        x: width * (0.2 + Math.random() * 0.6),
        y: height * 0.15 + Math.random() * 40,
        vx: Math.sin(angle) * speed + (Math.random() - 0.5) * 4,
        vy: -Math.cos(angle) * speed * 0.55 - Math.random() * 3,
        size: 6 + Math.random() * 6,
        tilt: Math.random() * Math.PI * 2,
        tiltSpeed: (Math.random() - 0.5) * 0.18,
        color: colors[Math.floor(Math.random() * colors.length)],
        alpha: 1,
      };
    });

    const start = performance.now();
    const maxDuration = 3200;

    function tick(now) {
      const elapsed = now - start;
      ctx.clearRect(0, 0, width, height);

      let alive = false;
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.24;
        p.vx *= 0.99;
        p.tilt += p.tiltSpeed;
        if (elapsed > 2000) {
          p.alpha = Math.max(0, 1 - (elapsed - 2000) / 1200);
        }

        if (p.y < height + 30 && p.alpha > 0.02) {
          alive = true;
          ctx.save();
          ctx.globalAlpha = p.alpha;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.tilt);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
          ctx.restore();
        }
      }

      if (alive && elapsed < maxDuration) {
        confettiAnimId = window.requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, width, height);
        confettiAnimId = null;
      }
    }

    confettiAnimId = window.requestAnimationFrame(tick);
  }

  /* ==========================================================================
     Top-Layer Dialog Exit & Light-Dismiss Fallbacks (Modern Web Guidance)
     ========================================================================== */

  let supportsDisplayTransition;
  function canTransitionDisplay() {
    if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
    if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
      return false;
    }
    const probe = document.createElement('div');
    probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
    document.body.appendChild(probe);
    window.getComputedStyle(probe).display;
    probe.style.display = 'none';
    supportsDisplayTransition = window.getComputedStyle(probe).display === 'block';
    probe.remove();
    return supportsDisplayTransition;
  }

  function supportsTopLayerExit() {
    return window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay();
  }

  async function closeTopLayer(dialog) {
    if (!dialog.open) return;
    if (!supportsTopLayerExit()) {
      dialog.setAttribute('data-closing', '');
      const animations = dialog.getAnimations({ subtree: true });
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((resolve) => window.setTimeout(resolve, 600)),
        ]);
      }
      if (!dialog.hasAttribute('data-closing')) return;
      dialog.removeAttribute('data-closing');
    }
    dialog.close();
  }

  // Fallback light-dismiss for browsers without <dialog closedby="any">
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const isOutsideDialog = (event, dialog) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    resultDialog.addEventListener('pointerdown', (event) => {
      pressedOutside = isOutsideDialog(event, resultDialog);
    });
    resultDialog.addEventListener('pointerup', (event) => {
      if (pressedOutside && isOutsideDialog(event, resultDialog)) {
        closeTopLayer(resultDialog);
      }
      pressedOutside = false;
    });
  }

  // Smooth exit on Esc / cancel and form submit where discrete top-layer transitions lack support
  resultDialog.addEventListener('cancel', (event) => {
    if (!supportsTopLayerExit()) {
      event.preventDefault();
      closeTopLayer(resultDialog);
    }
  });

  dialogForm.addEventListener('submit', (event) => {
    if (!supportsTopLayerExit()) {
      event.preventDefault();
      closeTopLayer(resultDialog);
    }
  });

  resultDialog.addEventListener('close', () => {
    resultDialog.returnValue = '';
    if (confettiAnimId !== null) {
      window.cancelAnimationFrame(confettiAnimId);
      confettiAnimId = null;
      const ctx = confettiCanvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
      }
    }
  });

  // Event listeners
  wheelSpinBtn.addEventListener('click', handleSpinRequest);
  heroSpinCta.addEventListener('click', handleSpinRequest);
  if (dialogShareScreenshotBtn) {
    dialogShareScreenshotBtn.addEventListener('click', handleShareScreenshot);
  }
  if (viewWinCardBtn) {
    viewWinCardBtn.addEventListener('click', () => {
      if (activeWinRecord) {
        openResultDialog(activeWinRecord.prize, activeWinRecord.spinNumber, {
          timestamp: activeWinRecord.timestamp,
          celebrate: false,
        });
      }
    });
  }

  if (syncChannel) {
    syncChannel.addEventListener('message', async (event) => {
      if (event.data && event.data.type === 'database-reset') {
        await clearLocalCampaignData(event.data.campaignId || '');
        applyUnlockedState();
      }
    });
  }

  // Initialize wheel graphics & enforce one-spin-per-user lock on load
  renderWheel();

  async function initLockAndStorage() {
    if (hasUserAlreadySpun()) {
      const existingRecord = loadUserSpinRecord();
      alignWheelToRecord(existingRecord);
      applyLockedState(existingRecord);
    } else {
      const idbState = await idbGetLock();
      if (idbState && idbState.locked) {
        markUserAsSpun(idbState.record || null);
        alignWheelToRecord(idbState.record || null);
        applyLockedState(idbState.record || null);
      }
    }

    await syncWithServer();
  }

  initLockAndStorage();
})();
