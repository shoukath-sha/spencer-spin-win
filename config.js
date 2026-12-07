/**
 * Central configuration for Spencer Mobiles Spinning Wheel Contest.
 *
 * SECURITY:
 * - Only put your Supabase Project URL and Publishable / Anon key here.
 * - NEVER place your Supabase service_role key or admin passwords in frontend files.
 */
window.SPENCER_CONFIG = Object.freeze({
  SUPABASE_URL: 'https://vhpzchfuoticdkoznspx.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_xXKceHQ0KGWNgxLIhaAwFQ_b_lfTK_g',
  EDGE_FUNCTION_NAME: 'spin-wheel',
  WHATSAPP_NUMBER: '918129804357',
  DEFAULT_COUNTRY_CODE: '+91',
  CONTEST_NAME: 'Spencer Mobiles Spinning Wheel Contest',
  // Optional Cloudflare Turnstile site key (leave empty if Turnstile is not enabled)
  TURNSTILE_SITE_KEY: '',
});
