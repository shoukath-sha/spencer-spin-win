import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const BASE_DEV_ORIGINS = new Set([
  'http://localhost:5500',
  'http://127.0.0.1:5500',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

const BASE_PROD_ORIGINS = new Set([
  'https://shoukath-sha.github.io',
  'https://spencermobile.com',
  'https://www.spencermobile.com',
]);

const BASE_ALLOWED_HEADERS = [
  'authorization',
  'x-client-info',
  'apikey',
  'content-type',
  'x-idempotency-key',
];

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, '');
}

function getConfiguredOrigins(): string[] {
  const raw = Deno.env.get('ALLOWED_ORIGINS') || '';
  return raw
    .split(',')
    .map((item) => normalizeOrigin(item))
    .filter(Boolean);
}

function isAllowedOrigin(originHeader: string): boolean {
  const origin = normalizeOrigin(originHeader);
  if (!origin) return false;

  if (BASE_DEV_ORIGINS.has(origin) || BASE_PROD_ORIGINS.has(origin)) {
    return true;
  }

  const configured = getConfiguredOrigins();
  if (configured.includes('*') || configured.includes(origin)) {
    return true;
  }

  // When ALLOWED_ORIGINS is not explicitly pinned, allow standard HTTPS Vercel / GitHub Pages / Netlify deployments
  if (configured.length === 0) {
    return (
      /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin) ||
      /^https:\/\/[a-z0-9-]+\.github\.io$/i.test(origin) ||
      /^https:\/\/[a-z0-9-]+\.netlify\.app$/i.test(origin)
    );
  }

  return false;
}

function buildAllowHeaders(req: Request): string {
  const headerSet = new Set(BASE_ALLOWED_HEADERS);
  const requested = req.headers.get('access-control-request-headers') || '';
  for (const part of requested.split(',')) {
    const clean = part.trim().toLowerCase();
    if (/^[a-z0-9-]+$/.test(clean)) {
      headerSet.add(clean);
    }
  }
  return Array.from(headerSet).join(', ');
}

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': buildAllowHeaders(req),
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };

  if (origin && isAllowedOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = normalizeOrigin(origin);
  }

  return headers;
}

function jsonResponse(
  payload: Record<string, unknown>,
  status = 200,
  extraHeaders: Record<string, string> = {}
) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...extraHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function normalizePhoneNumber(rawPhone: unknown, rawCountryCode: unknown): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  if (typeof rawPhone !== 'string') {
    return { valid: false, normalized: '', error: 'Mobile number is required.' };
  }

  let cleaned = rawPhone.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) {
    return { valid: false, normalized: '', error: 'Please enter your mobile number.' };
  }

  const defaultCountry = typeof rawCountryCode === 'string' && /^\+[1-9]\d{0,3}$/.test(rawCountryCode.trim())
    ? rawCountryCode.trim()
    : '+91';

  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  }

  if (!cleaned.startsWith('+')) {
    const digitsOnly = cleaned.replace(/^0+/, '');
    if (defaultCountry === '+91') {
      if (!/^[6-9]\d{9}$/.test(digitsOnly)) {
        return {
          valid: false,
          normalized: '',
          error: 'Please enter a valid 10-digit Indian mobile number (starting with 6, 7, 8, or 9).',
        };
      }
      cleaned = `+91${digitsOnly}`;
    } else {
      if (!/^\d{6,14}$/.test(digitsOnly)) {
        return {
          valid: false,
          normalized: '',
          error: 'Please enter a valid mobile number.',
        };
      }
      cleaned = `${defaultCountry}${digitsOnly}`;
    }
  } else {
    const digits = cleaned.slice(1);
    if (cleaned.startsWith('+91')) {
      const local = digits.slice(2).replace(/^0+/, '');
      if (!/^[6-9]\d{9}$/.test(local)) {
        return {
          valid: false,
          normalized: '',
          error: 'Please enter a valid 10-digit Indian mobile number (+91).',
        };
      }
      cleaned = `+91${local}`;
    } else if (!/^[1-9]\d{6,14}$/.test(digits)) {
      return {
        valid: false,
        normalized: '',
        error: 'Please enter a valid international mobile number.',
      };
    }
  }

  return { valid: true, normalized: cleaned };
}

function normalizeFullName(rawName: unknown): {
  valid: boolean;
  normalized: string;
  firstName: string;
  error?: string;
} {
  if (typeof rawName !== 'string') {
    return { valid: false, normalized: '', firstName: '', error: 'Please enter your full name.' };
  }

  const normalized = rawName.trim().replace(/\s+/g, ' ');
  if (normalized.length < 2) {
    return {
      valid: false,
      normalized: '',
      firstName: '',
      error: 'Please enter your full name (at least 2 characters).',
    };
  }

  if (normalized.length > 80) {
    return {
      valid: false,
      normalized: '',
      firstName: '',
      error: 'Full name must be 80 characters or fewer.',
    };
  }

  if (!/^[\p{L}\p{M} .'-]+$/u.test(normalized)) {
    return {
      valid: false,
      normalized: '',
      firstName: '',
      error: 'Please enter a valid full name using letters and spaces.',
    };
  }

  const firstName = normalized.split(' ')[0] || normalized;
  return { valid: true, normalized, firstName };
}

function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for') || '';
  const firstIp = forwarded.split(',')[0]?.trim();
  return firstIp || req.headers.get('cf-connecting-ip') || 'unknown';
}

async function verifyTurnstileToken(token: unknown, ip: string): Promise<boolean> {
  const secret = Deno.env.get('TURNSTILE_SECRET_KEY');
  if (!secret) {
    return true;
  }
  if (typeof token !== 'string' || !token.trim()) {
    return false;
  }

  const form = new URLSearchParams();
  form.set('secret', secret);
  form.set('response', token.trim());
  if (ip !== 'unknown') {
    form.set('remoteip', ip);
  }

  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) return false;
  const data = await res.json();
  return Boolean(data?.success);
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin') || '';
  const originAllowed = !origin || isAllowedOrigin(origin);
  const corsHeaders = buildCorsHeaders(req);
  const respond = (payload: Record<string, unknown>, status = 200) =>
    jsonResponse(payload, status, corsHeaders);

  // Handle CORS preflight immediately before any auth or body parsing
  if (req.method === 'OPTIONS') {
    if (!originAllowed) {
      return new Response(null, { status: 403, headers: { Vary: 'Origin' } });
    }
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (origin && !originAllowed) {
    return jsonResponse(
      { ok: false, code: 'ORIGIN_NOT_ALLOWED', message: 'Request origin is not permitted.' },
      403,
      { Vary: 'Origin' }
    );
  }

  if (req.method !== 'POST') {
    return respond({ ok: false, code: 'METHOD_NOT_ALLOWED', message: 'Use POST.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !serviceRoleKey) {
    return respond(
      { ok: false, code: 'SERVER_MISCONFIGURED', message: 'Supabase server environment is missing.' },
      500
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return respond({ ok: false, code: 'INVALID_REQUEST', message: 'Invalid JSON request body.' }, 400);
  }

  const action = typeof body.action === 'string' ? body.action.trim() : 'spin';
  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const clientIp = getClientIp(req);

  // Public status check so frontend knows if contest is open without exposing records
  if (action === 'status') {
    const { data: settings, error } = await supabaseAdmin
      .from('contest_settings')
      .select('contest_status')
      .order('id', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (error) {
      console.error('contest_settings status error:', error.code, error.message);
      return respond({ ok: false, code: 'DB_ERROR', message: 'Unable to load contest status.' }, 500);
    }

    if (!settings) {
      return respond({ ok: false, code: 'CONTEST_CONFIG_MISSING', message: 'Contest settings row is missing.' }, 500);
    }

    return respond({ ok: true, contestStatus: settings.contest_status });
  }

  const phoneCheck = normalizePhoneNumber(body.phoneNumber, body.countryCode);
  if (!phoneCheck.valid) {
    return respond({ ok: false, code: 'INVALID_PHONE', message: phoneCheck.error }, 400);
  }

  const normalizedPhone = phoneCheck.normalized;

  // Rate limit by client IP (30 req/min) and by phone number (12 req/min)
  const [{ data: ipAllowed }, { data: phoneAllowed }] = await Promise.all([
    supabaseAdmin.rpc('check_spin_rate_limit', {
      p_rate_key: `ip:${clientIp}`,
      p_max_requests: 30,
      p_window_seconds: 60,
    }),
    supabaseAdmin.rpc('check_spin_rate_limit', {
      p_rate_key: `phone:${normalizedPhone}`,
      p_max_requests: 12,
      p_window_seconds: 60,
    }),
  ]);

  if (ipAllowed === false || phoneAllowed === false) {
    return respond(
      {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Too many requests. Please wait a minute and try again.',
      },
      429
    );
  }

  // Check contest status before proceeding
  const { data: contestRow, error: settingsError } = await supabaseAdmin
    .from('contest_settings')
    .select('contest_status')
    .order('id', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (settingsError) {
    console.error('contest_settings verify error:', settingsError.code, settingsError.message);
    return respond(
      { ok: false, code: 'DB_ERROR', message: 'Unable to verify contest status. Please try again.' },
      500
    );
  }

  if (!contestRow) {
    return respond(
      { ok: false, code: 'CONTEST_CONFIG_MISSING', message: 'Contest settings have not been initialized in contest_settings.' },
      500
    );
  }

  if (contestRow.contest_status !== 'active') {
    return respond(
      {
        ok: false,
        code: 'CONTEST_CLOSED',
        message: 'The Spencer Mobiles Spinning Wheel Contest is currently closed.',
      },
      403
    );
  }

  // Action 1: Register full name + mobile number (without OTP) & check eligibility
  if (action === 'check' || action === 'register') {
    const nameCheck = normalizeFullName(body.full_name ?? body.fullName);
    if (!nameCheck.valid) {
      return respond(
        {
          ok: false,
          code: 'INVALID_NAME',
          message: nameCheck.error,
        },
        400
      );
    }

    if (body.termsAccepted !== true) {
      return respond(
        {
          ok: false,
          code: 'TERMS_REQUIRED',
          message: 'Please accept the contest terms and conditions before continuing.',
        },
        400
      );
    }

    const { data: existing, error: lookupError } = await supabaseAdmin
      .from('participants')
      .select('id, full_name, participation_status')
      .eq('phone_number', normalizedPhone)
      .maybeSingle();

    if (lookupError) {
      return respond(
        { ok: false, code: 'DB_ERROR', message: 'Could not check participation status. Please try again.' },
        500
      );
    }

    if (existing && existing.participation_status !== 'registered') {
      return respond(
        {
          ok: false,
          eligible: false,
          code: 'ALREADY_PARTICIPATED',
          phoneNumber: normalizedPhone,
          message: 'You have already participated in this contest. Thank you for participating!',
        },
        409
      );
    }

    let storedFullName = nameCheck.normalized;

    if (!existing) {
      const nowIso = new Date().toISOString();
      const { error: insertError } = await supabaseAdmin
        .from('participants')
        .insert({
          full_name: nameCheck.normalized,
          phone_number: normalizedPhone,
          terms_accepted: true,
          terms_accepted_at: nowIso,
          participation_status: 'registered',
        });

      if (insertError && insertError.code !== '23505') {
        return respond(
          { ok: false, code: 'DB_ERROR', message: 'Could not save registration right now. Please try again.' },
          500
        );
      }

      if (insertError && insertError.code === '23505') {
        const { data: raced } = await supabaseAdmin
          .from('participants')
          .select('full_name, participation_status')
          .eq('phone_number', normalizedPhone)
          .maybeSingle();
        if (raced && raced.participation_status !== 'registered') {
          return respond(
            {
              ok: false,
              eligible: false,
              code: 'ALREADY_PARTICIPATED',
              phoneNumber: normalizedPhone,
              message: 'You have already participated in this contest. Thank you for participating!',
            },
            409
          );
        }
        if (raced && typeof raced.full_name === 'string' && raced.full_name.trim()) {
          storedFullName = raced.full_name.trim();
        }
      }
    } else {
      const existingName = typeof existing.full_name === 'string' ? existing.full_name.trim() : '';
      if (existingName) {
        // Preserve existing participant's registered name; never overwrite it
        storedFullName = existingName;
      } else {
        await supabaseAdmin
          .from('participants')
          .update({ full_name: nameCheck.normalized })
          .eq('id', existing.id)
          .eq('participation_status', 'registered')
          .is('full_name', null);
      }
    }

    const storedFirstName = storedFullName.split(' ')[0] || storedFullName;

    return respond({
      ok: true,
      eligible: true,
      full_name: storedFullName,
      fullName: storedFullName,
      firstName: storedFirstName,
      phoneNumber: normalizedPhone,
      message: `Welcome ${storedFirstName}! Mobile number ${normalizedPhone} is registered (not OTP-verified). Ready to spin!`,
    });
  }

  // Action 2: Execute atomic spin allocation
  if (action === 'spin') {
    const nameCheck = normalizeFullName(body.full_name ?? body.fullName);
    if (!nameCheck.valid) {
      return respond(
        {
          ok: false,
          code: 'INVALID_NAME',
          message: nameCheck.error,
        },
        400
      );
    }

    if (body.termsAccepted !== true) {
      return respond(
        {
          ok: false,
          code: 'TERMS_REQUIRED',
          message: 'You must accept the contest terms and conditions before spinning.',
        },
        400
      );
    }

    const captchaPassed = await verifyTurnstileToken(body.captchaToken, clientIp);
    if (!captchaPassed) {
      return respond(
        {
          ok: false,
          code: 'CAPTCHA_FAILED',
          message: 'Security verification failed. Please complete the challenge and try again.',
        },
        403
      );
    }

    const idempotencyKey = typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim().length <= 128
      ? body.idempotencyKey.trim()
      : null;

    const { data: rpcResult, error: rpcError } = await supabaseAdmin.rpc('process_spin_attempt', {
      p_phone_number: normalizedPhone,
      p_terms_accepted: true,
      p_idempotency_key: idempotencyKey,
      p_full_name: nameCheck.normalized,
    });

    if (rpcError || !rpcResult) {
      console.error('process_spin_attempt error:', rpcError?.code, rpcError?.message);
      return respond(
        {
          ok: false,
          code: 'ALLOCATION_FAILED',
          message: 'Could not allocate spin right now. Please try again.',
        },
        500
      );
    }

    if (!rpcResult.ok) {
      const status =
        rpcResult.code === 'ALREADY_PARTICIPATED' || rpcResult.code === 'DUPLICATE_REQUEST'
          ? 409
          : rpcResult.code === 'CONTEST_CLOSED'
            ? 403
            : 400;
      return respond(rpcResult, status);
    }

    const storedFullName = typeof rpcResult.full_name === 'string' && rpcResult.full_name.trim()
      ? rpcResult.full_name.trim()
      : nameCheck.normalized;
    const storedFirstName = storedFullName.split(' ')[0] || storedFullName;

    return respond({
      ok: true,
      idempotentReplay: Boolean(rpcResult.idempotent_replay),
      participantId: rpcResult.participant_id,
      full_name: storedFullName,
      fullName: storedFullName,
      firstName: storedFirstName,
      phoneNumber: rpcResult.phone_number,
      spinNumber: rpcResult.spin_number,
      prizeName: rpcResult.prize_name,
      prizeCategory: rpcResult.prize_category,
      createdAt: rpcResult.created_at,
    });
  }

  return respond({ ok: false, code: 'INVALID_REQUEST', message: 'Unsupported action.' }, 400);
});
