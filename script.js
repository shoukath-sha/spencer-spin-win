(() => {
  'use strict';

  const CONFIG = window.SPENCER_CONFIG || {};
  const SUPABASE_URL = String(CONFIG.SUPABASE_URL || '').replace(/\/+$/, '');
  const SUPABASE_ANON_KEY = String(CONFIG.SUPABASE_ANON_KEY || '');
  const EDGE_FUNCTION_NAME = String(CONFIG.EDGE_FUNCTION_NAME || 'spin-wheel');
  const WHATSAPP_NUMBER = String(CONFIG.WHATSAPP_NUMBER || '918129804357').replace(/[^\d]/g, '');
  const DEFAULT_COUNTRY_CODE = String(CONFIG.DEFAULT_COUNTRY_CODE || '+91');
  const TURNSTILE_SITE_KEY = String(CONFIG.TURNSTILE_SITE_KEY || '').trim();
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

  const PRIZE_IMAGES = {
    'Phone Case': './assets/prizes/phone-case.png',
    AirPods: './assets/prizes/airpods.png',
    'Wired Headset': './assets/prizes/headset.png',
    'Screen Guard': './assets/prizes/screen-guard.png',
    'Purchase Voucher': './assets/prizes/voucher.png',
  };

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

  const registrationForm = document.getElementById('registration-form');
  const countryCodeSelect = document.getElementById('country-code');
  const phoneInput = document.getElementById('phone-input');
  const phoneError = document.getElementById('phone-error');
  const termsCheckbox = document.getElementById('terms-checkbox');
  const termsError = document.getElementById('terms-error');
  const openTermsBtn = document.getElementById('open-terms-btn');
  const registerSubmitBtn = document.getElementById('register-submit-btn');
  const changeNumberBtn = document.getElementById('change-number-btn');
  const registrationStatus = document.getElementById('registration-status');
  const turnstileContainer = document.getElementById('turnstile-container');

  const resultDialog = document.getElementById('result-dialog');
  const dialogForm = document.getElementById('dialog-card');
  const dialogVisual = document.getElementById('dialog-visual');
  const dialogBadge = document.getElementById('dialog-badge');
  const dialogHeading = document.getElementById('dialog-heading');
  const dialogMessage = document.getElementById('dialog-message');
  const dialogWhatsappBox = document.getElementById('dialog-whatsapp-box');
  const dialogWhatsappLink = document.getElementById('dialog-whatsapp-link');
  const confettiCanvas = document.getElementById('confetti-canvas');

  const termsDialog = document.getElementById('terms-dialog');

  let currentRotation = 0;
  let isSpinning = false;
  let isSubmittingRegistration = false;
  let hasCompletedSessionSpin = false;
  let pointerResetTimer = null;
  let confettiAnimId = null;
  let phoneEdited = false;

  let registeredParticipant = null; // { phoneNumber, countryCode, idempotencyKey }
  let confirmedWinResult = null; // { phoneNumber, spinNumber, prizeName }
  let turnstileToken = '';
  let turnstileWidgetId = null;

  if (countryCodeSelect && DEFAULT_COUNTRY_CODE) {
    countryCodeSelect.value = DEFAULT_COUNTRY_CODE;
  }

  function isSupabaseConfigured() {
    return Boolean(
      SUPABASE_URL &&
      SUPABASE_ANON_KEY &&
      !SUPABASE_URL.includes('YOUR_PROJECT_REF') &&
      !SUPABASE_ANON_KEY.includes('YOUR_SUPABASE_')
    );
  }

  function getEdgeFunctionUrl() {
    return `${SUPABASE_URL}/functions/v1/${EDGE_FUNCTION_NAME}`;
  }

  function createIdempotencyKey() {
    if (window.crypto?.randomUUID) {
      return window.crypto.randomUUID();
    }
    return `spin_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  }

  /**
   * Normalize mobile number into E.164 international format (+91 default).
   */
  function normalizePhoneNumber(rawPhone, rawCountryCode) {
    const raw = String(rawPhone || '').trim().replace(/[\s\-().]/g, '');
    if (!raw) {
      return { valid: false, normalized: '', error: 'Please enter your mobile number.' };
    }

    const code = /^\+[1-9]\d{0,3}$/.test(String(rawCountryCode || '').trim())
      ? String(rawCountryCode).trim()
      : '+91';

    let normalized = raw;
    if (normalized.startsWith('00')) {
      normalized = `+${normalized.slice(2)}`;
    }

    if (!normalized.startsWith('+')) {
      const digits = normalized.replace(/^0+/, '');
      if (code === '+91') {
        if (!/^[6-9]\d{9}$/.test(digits)) {
          return {
            valid: false,
            normalized: '',
            error: 'Enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.',
          };
        }
        normalized = `+91${digits}`;
      } else {
        if (!/^\d{6,14}$/.test(digits)) {
          return {
            valid: false,
            normalized: '',
            error: 'Enter a valid mobile number (6 to 14 digits).',
          };
        }
        normalized = `${code}${digits}`;
      }
    } else {
      const digits = normalized.slice(1);
      if (normalized.startsWith('+91')) {
        const local = digits.slice(2).replace(/^0+/, '');
        if (!/^[6-9]\d{9}$/.test(local)) {
          return {
            valid: false,
            normalized: '',
            error: 'Enter a valid 10-digit Indian mobile number (+91).',
          };
        }
        normalized = `+91${local}`;
      } else if (!/^[1-9]\d{6,14}$/.test(digits)) {
        return {
          valid: false,
          normalized: '',
          error: 'Enter a valid international mobile number.',
        };
      }
    }

    return { valid: true, normalized };
  }

  function showPhoneError(msg) {
    phoneInput.setAttribute('aria-invalid', 'true');
    phoneError.textContent = msg;
    phoneError.hidden = false;
  }

  function clearPhoneError() {
    phoneInput.removeAttribute('aria-invalid');
    phoneError.textContent = '';
    phoneError.hidden = true;
  }

  function showTermsError(msg) {
    termsCheckbox.setAttribute('aria-invalid', 'true');
    termsError.textContent = msg;
    termsError.hidden = false;
  }

  function clearTermsError() {
    termsCheckbox.removeAttribute('aria-invalid');
    termsError.textContent = '';
    termsError.hidden = true;
  }

  function setRegistrationStatus(message, variant = 'neutral') {
    if (!message) {
      registrationStatus.textContent = '';
      registrationStatus.hidden = true;
      registrationStatus.className = 'registration-status';
      return;
    }

    registrationStatus.textContent = message;
    registrationStatus.hidden = false;
    registrationStatus.className = variant === 'success'
      ? 'registration-status is-success'
      : variant === 'error'
        ? 'registration-status is-error'
        : 'registration-status';
  }

  function setSpinControlsEnabled(enabled, labelOverride = '') {
    wheelSpinBtn.disabled = !enabled;
    heroSpinCta.disabled = isSpinning || hasCompletedSessionSpin;
    wheelSpinBtn.classList.toggle('is-locked', hasCompletedSessionSpin);
    heroSpinCta.classList.toggle('is-locked', hasCompletedSessionSpin);

    const hubLabel = wheelSpinBtn.querySelector('.hub-label');
    if (hubLabel) {
      hubLabel.textContent = labelOverride || (hasCompletedSessionSpin ? 'USED' : 'SPIN');
    }

    const ctaText = heroSpinCta.querySelector('span');
    if (ctaText) {
      ctaText.textContent = hasCompletedSessionSpin ? 'ALREADY SPUN' : 'SPIN & WIN NOW';
    }
  }

  function lockAfterCompletedSpin(result) {
    hasCompletedSessionSpin = true;
    setSpinControlsEnabled(false, 'USED');
    wheelSpinBtn.setAttribute('aria-disabled', 'true');
    heroSpinCta.setAttribute('aria-disabled', 'true');

    if (registerSubmitBtn) registerSubmitBtn.disabled = true;
    if (changeNumberBtn) changeNumberBtn.hidden = true;

    const isWin = result && result.prizeName && result.prizeName !== 'Better Luck Next Time';
    if (isWin) {
      confirmedWinResult = result;
      wheelStatus.textContent =
        `Confirmed Spin #${result.spinNumber} (${result.phoneNumber}): Won ${result.prizeName}!`;
      if (viewWinCardBtn) {
        viewWinCardBtn.hidden = false;
      }
    } else if (result) {
      confirmedWinResult = null;
      wheelStatus.textContent =
        `Confirmed Spin #${result.spinNumber} (${result.phoneNumber}): Better Luck Next Time. Thank you for participating!`;
      if (viewWinCardBtn) {
        viewWinCardBtn.hidden = true;
      }
    }
  }

  async function callSpinEdgeFunction(payload) {
    if (!isSupabaseConfigured()) {
      return {
        ok: false,
        status: 500,
        data: {
          ok: false,
          code: 'NOT_CONFIGURED',
          message: 'Supabase project is not configured in config.js yet. Please add SUPABASE_URL and SUPABASE_ANON_KEY.',
        },
      };
    }

    try {
      const headers = {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        'x-client-info': 'spencer-spin-win-web/1.0',
      };
      // Send Bearer token when using a legacy JWT anon key (publishable keys use apikey header)
      if (SUPABASE_ANON_KEY.startsWith('eyJ')) {
        headers.Authorization = `Bearer ${SUPABASE_ANON_KEY}`;
      }

      const response = await fetch(getEdgeFunctionUrl(), {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        cache: 'no-store',
      });

      const data = await response.json().catch(() => ({}));
      return { ok: response.ok && Boolean(data.ok), status: response.status, data };
    } catch {
      return {
        ok: false,
        status: 0,
        data: {
          ok: false,
          code: 'NETWORK_ERROR',
          message: 'Network error while connecting to the contest server. Please check your internet connection and try again.',
        },
      };
    }
  }

  function initTurnstileIfConfigured() {
    if (!TURNSTILE_SITE_KEY || !turnstileContainer) return;
    turnstileContainer.hidden = false;

    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.turnstile && turnstileWidgetId === null) {
        turnstileWidgetId = window.turnstile.render(turnstileContainer, {
          sitekey: TURNSTILE_SITE_KEY,
          callback: (token) => {
            turnstileToken = token || '';
          },
          'expired-callback': () => {
            turnstileToken = '';
          },
        });
      }
    };
    document.head.appendChild(script);
  }

  async function checkContestStatusOnLoad() {
    if (!isSupabaseConfigured()) {
      wheelStatus.textContent = 'Register your mobile number to unlock SPIN (configure Supabase in config.js)';
      return;
    }

    const res = await callSpinEdgeFunction({ action: 'status' });
    if (res.ok && res.data.contestStatus !== 'active') {
      setRegistrationStatus('The Spencer Mobiles Spinning Wheel Contest is currently closed.', 'error');
      wheelStatus.textContent = 'Contest is currently closed.';
      if (registerSubmitBtn) registerSubmitBtn.disabled = true;
      setSpinControlsEnabled(false);
    }
  }

  function validateRegistrationInputs() {
    let firstInvalid = null;

    const phoneCheck = normalizePhoneNumber(phoneInput.value, countryCodeSelect.value);
    if (!phoneCheck.valid) {
      showPhoneError(phoneCheck.error);
      firstInvalid = phoneInput;
    } else {
      clearPhoneError();
    }

    if (!termsCheckbox.checked) {
      showTermsError('Please accept the Contest Terms & Conditions to continue.');
      if (!firstInvalid) firstInvalid = termsCheckbox;
    } else {
      clearTermsError();
    }

    if (firstInvalid) {
      firstInvalid.focus();
      return null;
    }

    return phoneCheck;
  }

  async function handleRegistrationSubmit(event) {
    event.preventDefault();
    if (isSpinning || isSubmittingRegistration || hasCompletedSessionSpin) return;

    const phoneCheck = validateRegistrationInputs();
    if (!phoneCheck) return;

    isSubmittingRegistration = true;
    registerSubmitBtn.disabled = true;
    registerSubmitBtn.textContent = 'Checking Eligibility...';
    setRegistrationStatus('Checking your mobile number with the contest database...', 'neutral');

    try {
      const res = await callSpinEdgeFunction({
        action: 'register',
        phoneNumber: phoneCheck.normalized,
        countryCode: countryCodeSelect.value,
        termsAccepted: true,
      });

      if (!res.ok) {
        const msg = res.data?.message || 'Unable to register your mobile number. Please try again.';
        setRegistrationStatus(msg, 'error');
        registeredParticipant = null;
        setSpinControlsEnabled(false);
        return;
      }

      registeredParticipant = {
        phoneNumber: res.data.phoneNumber || phoneCheck.normalized,
        countryCode: countryCodeSelect.value,
        idempotencyKey: createIdempotencyKey(),
      };

      registrationForm.classList.add('is-registered');
      phoneInput.disabled = true;
      countryCodeSelect.disabled = true;
      termsCheckbox.disabled = true;
      registerSubmitBtn.hidden = true;
      changeNumberBtn.hidden = false;

      setRegistrationStatus(
        res.data.message ||
          `Mobile number ${registeredParticipant.phoneNumber} registered (not OTP-verified). Press SPIN to try your luck once!`,
        'success'
      );

      setSpinControlsEnabled(true);
      wheelStatus.textContent = `Ready to spin for ${registeredParticipant.phoneNumber}. Press SPIN!`;
    } finally {
      isSubmittingRegistration = false;
      registerSubmitBtn.disabled = false;
      registerSubmitBtn.textContent = 'Register & Unlock Spin';
    }
  }

  function resetRegistrationFormToEditable() {
    if (isSpinning || hasCompletedSessionSpin) return;
    registeredParticipant = null;
    registrationForm.classList.remove('is-registered');
    phoneInput.disabled = false;
    countryCodeSelect.disabled = false;
    termsCheckbox.disabled = false;
    registerSubmitBtn.hidden = false;
    changeNumberBtn.hidden = true;
    setRegistrationStatus('', 'neutral');
    setSpinControlsEnabled(false);
    wheelStatus.textContent = 'Register your mobile number to unlock SPIN';
    phoneInput.focus();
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
   * Create crisp minimalist vector icon inside a segment group (centered around x=300, y=86).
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
   * Select target segment index matching the server-confirmed prize.
   */
  function pickTargetSegmentIndex(prizeName, spinNumber) {
    const matchingIndices = [];
    for (let i = 0; i < SEGMENTS.length; i += 1) {
      if (SEGMENTS[i].outcome === prizeName) {
        matchingIndices.push(i);
      }
    }
    if (matchingIndices.length === 0) {
      return 1; // Safe fallback to Better Luck Next Time slice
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
   * Request spin allocation from Supabase Edge Function, then animate to confirmed result.
   */
  async function handleSpinRequest() {
    if (isSpinning || hasCompletedSessionSpin || resultDialog.open) {
      return;
    }

    if (!registeredParticipant) {
      setRegistrationStatus('Please register your mobile number and accept Terms & Conditions before spinning.', 'error');
      registrationForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
      phoneInput.focus();
      return;
    }

    if (TURNSTILE_SITE_KEY && !turnstileToken) {
      setRegistrationStatus('Please complete the security verification check before spinning.', 'error');
      return;
    }

    isSpinning = true;
    setSpinControlsEnabled(false);
    if (changeNumberBtn) changeNumberBtn.disabled = true;
    wheelStatus.textContent = 'Securing your spin and allocating result...';

    const res = await callSpinEdgeFunction({
      action: 'spin',
      phoneNumber: registeredParticipant.phoneNumber,
      countryCode: registeredParticipant.countryCode,
      termsAccepted: true,
      idempotencyKey: registeredParticipant.idempotencyKey,
      captchaToken: turnstileToken,
    });

    if (!res.ok) {
      isSpinning = false;
      if (changeNumberBtn) changeNumberBtn.disabled = false;

      const code = res.data?.code || '';
      const message = res.data?.message || 'Unable to process spin right now. Please try again.';

      if (code === 'ALREADY_PARTICIPATED') {
        hasCompletedSessionSpin = true;
        setSpinControlsEnabled(false, 'USED');
        setRegistrationStatus(message, 'error');
        wheelStatus.textContent = message;
        return;
      }

      if (code === 'CONTEST_CLOSED') {
        setSpinControlsEnabled(false);
        setRegistrationStatus(message, 'error');
        wheelStatus.textContent = message;
        return;
      }

      // Allow retry with same idempotencyKey on transient network/DB errors
      setSpinControlsEnabled(true);
      setRegistrationStatus(message, 'error');
      wheelStatus.textContent = message;
      return;
    }

    const confirmed = {
      phoneNumber: res.data.phoneNumber || registeredParticipant.phoneNumber,
      spinNumber: Number(res.data.spinNumber),
      prizeName: String(res.data.prizeName || 'Better Luck Next Time'),
    };

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const wheelStage = document.querySelector('.wheel-stage');
    if (wheelStage && window.innerWidth < 960) {
      wheelStage.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'center' });
    }

    const targetIndex = pickTargetSegmentIndex(confirmed.prizeName, confirmed.spinNumber);
    const sliceCenterDeg = (targetIndex + 0.5) * SLICE_DEG;
    const safeOffsetDeg = ((confirmed.spinNumber * 7) % 15) - 7;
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

      isSpinning = false;
      lockAfterCompletedSpin(confirmed);
      openResultDialog(confirmed, { celebrate: true });
    }

    window.requestAnimationFrame(step);
  }

  /**
   * Build the required WhatsApp claim message and open official Spencer Mobiles WhatsApp link.
   */
  function buildWhatsAppClaimUrl(result) {
    const message = [
      'Hello Spencer Mobiles! I participated in your spinning wheel contest.',
      '',
      `Registered Mobile Number: ${result.phoneNumber}`,
      '',
      `Spin Number: ${result.spinNumber}`,
      '',
      `Prize Won: ${result.prizeName}`,
      '',
      'I am attaching my original winning screenshot for prize verification. Please verify my participation and guide me through the prize collection process.',
    ].join('\n');

    return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
  }

  /**
   * Populate and display the native <dialog> modal with the confirmed Supabase result.
   */
  function openResultDialog(result, options = {}) {
    const isWin = result.prizeName !== 'Better Luck Next Time';
    const celebrate = options.celebrate !== false;

    dialogVisual.replaceChildren();
    dialogVisual.className = isWin ? 'dialog-visual dialog-visual--win' : 'dialog-visual';
    dialogBadge.className = isWin ? 'dialog-badge dialog-badge--win' : 'dialog-badge';

    if (isWin) {
      const img = document.createElement('img');
      img.src = PRIZE_IMAGES[result.prizeName] || './assets/prizes/phone-case.png';
      img.alt = `Spencer Mobiles ${result.prizeName} prize`;
      img.width = 600;
      img.height = 600;
      dialogVisual.appendChild(img);

      dialogBadge.textContent = `PRIZE UNLOCKED • SPIN #${result.spinNumber}`;
      dialogHeading.textContent = "Congratulations! You've Won!";
      dialogMessage.textContent =
        `Registered Mobile: ${result.phoneNumber}. Your lucky spin (#${result.spinNumber}) has rewarded you with a ${result.prizeName} from Spencer Mobiles.`;

      dialogWhatsappLink.href = buildWhatsAppClaimUrl(result);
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

      dialogBadge.textContent = `SPIN #${result.spinNumber} COMPLETED`;
      dialogHeading.textContent = 'Better Luck Next Time!';
      dialogMessage.textContent =
        'Thank you for participating! Keep enjoying exciting offers from Spencer Mobiles.';
    }

    resultDialog.returnValue = '';
    resultDialog.showModal();
  }

  /**
   * Lightweight canvas confetti celebration for prize winners.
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

    for (const dialog of [resultDialog, termsDialog]) {
      if (!dialog) continue;
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (event) => {
        pressedOutside = isOutsideDialog(event, dialog);
      });
      dialog.addEventListener('pointerup', (event) => {
        if (pressedOutside && isOutsideDialog(event, dialog)) {
          closeTopLayer(dialog);
        }
        pressedOutside = false;
      });
    }
  }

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

  if (termsDialog) {
    termsDialog.addEventListener('close', () => {
      if (termsDialog.returnValue === 'accept' && termsCheckbox && !termsCheckbox.disabled) {
        termsCheckbox.checked = true;
        clearTermsError();
      }
      termsDialog.returnValue = '';
    });
  }

  // Accessible blur/input form validation
  phoneInput.addEventListener('input', () => {
    phoneEdited = true;
    clearPhoneError();
  });

  phoneInput.addEventListener('blur', () => {
    if (!phoneEdited || !phoneInput.value.trim()) return;
    const check = normalizePhoneNumber(phoneInput.value, countryCodeSelect.value);
    if (!check.valid) {
      showPhoneError(check.error);
    }
  });

  countryCodeSelect.addEventListener('change', () => {
    if (phoneEdited && phoneInput.value.trim()) {
      const check = normalizePhoneNumber(phoneInput.value, countryCodeSelect.value);
      if (!check.valid) showPhoneError(check.error);
      else clearPhoneError();
    }
  });

  termsCheckbox.addEventListener('change', () => {
    if (termsCheckbox.checked) {
      clearTermsError();
    }
  });

  if (openTermsBtn && termsDialog) {
    openTermsBtn.addEventListener('click', () => {
      termsDialog.returnValue = '';
      termsDialog.showModal();
    });
  }

  registrationForm.addEventListener('submit', handleRegistrationSubmit);
  changeNumberBtn.addEventListener('click', resetRegistrationFormToEditable);

  wheelSpinBtn.addEventListener('click', handleSpinRequest);
  heroSpinCta.addEventListener('click', () => {
    if (!registeredParticipant && !hasCompletedSessionSpin) {
      setRegistrationStatus('Register your mobile number and accept Terms & Conditions to spin.', 'neutral');
      registrationForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
      phoneInput.focus();
      return;
    }
    handleSpinRequest();
  });

  if (viewWinCardBtn) {
    viewWinCardBtn.addEventListener('click', () => {
      if (confirmedWinResult) {
        openResultDialog(confirmedWinResult, { celebrate: false });
      }
    });
  }

  // Initialize wheel & spin gate
  renderWheel();
  setSpinControlsEnabled(false);
  initTurnstileIfConfigured();
  checkContestStatusOnLoad();
})();
